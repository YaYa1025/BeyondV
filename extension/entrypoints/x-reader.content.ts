import {supported} from '../lib/access';
import {createReaderWire, type ReaderWire} from '../lib/reader-wire';
import {
  createTransactionKeys,
  generateTransactionId,
  parseTransactionShell,
  type TransactionKeys,
} from '../lib/x-client-transaction';
import {
  mergeUsers,
  parseAccountSettings,
  parseHomeTimeline,
  parseInitialStateOwner,
  parseInteractionPage,
  parseProfile,
  parseRestUsers,
  parseRosterPage,
  queryIds,
  searchTimelineFeatures,
  userByScreenNameFeatures,
  userListFeatures,
  userListKey,
  type PageResult,
  type ProfileActionResult,
  type ProfileSummary,
  type ScanProgress,
  type ScanResult,
  type InteractionSource,
  type ObservedTimelineRequest,
  type XUser,
} from '../lib/x-api';

// This is the only page-world adapter. Credentials stay in this closure and are
// never put in events, DOM, storage, logs, or returned to the extension page.
type Json = Record<string, unknown>;
type Captured = { auth: string; csrf: string };
type SessionOwner = {
  handle: string;
  id?: string;
  revision: number;
  source: 'inline' | 'settings';
};
type RequestCapture = { routeEpoch: number; sessionRevision: number; timelineEpoch: number };
type ReplayItem = {
  json: unknown;
  url: string;
  at: number;
  epoch: number;
  revision: number;
  account: string;
};
type ScanContext = {
  account: string;
  session: Captured;
  revision: number;
  controller: AbortController;
};

const trustedApiOrigins = new Set(['https://api.x.com', 'https://api.twitter.com']);

function isXApi(url: string) {
  try {
    const parsed = new URL(url, location.origin);
    if (parsed.origin === location.origin) {
      return parsed.pathname.startsWith('/i/api/') || parsed.pathname.startsWith('/graphql/');
    }
    return trustedApiOrigins.has(parsed.origin) &&
      parsed.pathname === '/1.1/account/settings.json';
  } catch {
    return false;
  }
}

function cleanProgress(phase: string, count: number, total?: number): ScanProgress {
  return {
    phase: phase.slice(0, 40),
    count: Number.isSafeInteger(count) && count >= 0 ? count : 0,
    ...(typeof total === 'number' && Number.isSafeInteger(total) && total >= 0 ? {total} : {}),
  };
}

let wire: ReaderWire | null = null;
let transportInstalled = false;
let routeSupported = false;
let captureEpoch = 0;
let sessionRevision = 0;
let capturedSessionReady = false;
let sessionOwner: SessionOwner | null = null;
let inlineOwnerEligible = true;
let ownerLookupTimer = 0;
let ownerLookupAttempts = 0;
let ownerLookupRevision = 0;
const ownerLookupDelays = [0, 120, 350, 900, 2000, 4000];
const pendingEvents: Array<{name: string; payload: string}> = [];
const portCommands = new Map<string, (payload: string) => void>();

function hooksActive() {
  const enabled = supported(location.href);
  if (enabled !== routeSupported) syncPageRoute();
  return routeSupported && enabled;
}

function emit(name: string, detail: unknown) {
  const payload = JSON.stringify(detail);
  if (wire) {
    wire.send({kind: 'event', name, payload});
  } else if (pendingEvents.length < 64) {
    pendingEvents.push({name, payload});
  }
}

function installTransport() {
  if (transportInstalled) return;
  transportInstalled = true;
  wire = createReaderWire();
  wire.onMessage(message => {
    if (message.kind !== 'command' || message.payload.length > 8_000_000) return;
    portCommands.get(message.name)?.(message.payload);
  });
  for (const item of pendingEvents) wire.send({kind: 'event', ...item});
  pendingEvents.length = 0;
}

function sessionReady() {
  if (!hooksActive() || capturedSessionReady || !captured.auth || !captured.csrf) return;
  const ct0 = cookieValue('ct0');
  if (!ct0 || ct0 !== captured.csrf) return;
  capturedSessionReady = true;
  sessionRevision++;
  emit('session', {revision: sessionRevision});
  scheduleOwnerLookup(sessionRevision);
}

function capturedHeaders(auth: string, csrf: string, contentType?: string): Record<string, string> {
  return {
    Authorization: auth,
    'X-Csrf-Token': csrf,
    'X-Twitter-Auth-Type': 'OAuth2Session',
    'X-Twitter-Active-User': 'yes',
    'X-Twitter-Client-Language': document.documentElement.lang || 'zh-cn',
    ...(contentType ? {'Content-Type': contentType} : {}),
  };
}

let transactionKeys: TransactionKeys | null = null;
let transactionKeysTask: Promise<TransactionKeys | null> | null = null;

function resetTransactionKeys() {
  transactionKeys = null;
  transactionKeysTask = null;
}

async function loadTransactionKeys(scan: ScanContext): Promise<TransactionKeys | null> {
  if (transactionKeys) return transactionKeys;
  if (transactionKeysTask) return transactionKeysTask;
  transactionKeysTask = (async () => {
    const response = await nativeFetch!('/i/jf/', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      signal: scan.controller.signal,
    });
    if (!response.ok) return null;
    const shell = parseTransactionShell(await response.text());
    const onDemand = await nativeFetch!(
      'https://abs.twimg.com/responsive-web/client-web/ondemand.s.' + shell.onDemandHash + 'a.js',
      {method: 'GET', credentials: 'omit', cache: 'no-store', signal: scan.controller.signal},
    );
    if (!onDemand.ok) return null;
    transactionKeys = createTransactionKeys(shell, await onDemand.text());
    return transactionKeys;
  })().catch(() => null).finally(() => { transactionKeysTask = null; });
  return transactionKeysTask;
}

async function searchHeaders(scan: ScanContext, path: string): Promise<Record<string, string> | undefined> {
  const keys = await loadTransactionKeys(scan);
  if (!keys) return undefined;
  const transactionId = await generateTransactionId(keys, 'GET', path);
  return {
    ...capturedHeaders(scan.session.auth, scan.session.csrf),
    'X-Client-Transaction-Id': transactionId,
  };
}

function cookieValue(name: string) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const hit = document.cookie.match(new RegExp('(?:^|;\\s*)' + escaped + '=([^;]+)'));
  return hit ? decodeURIComponent(hit[1]!) : '';
}

function readHeader(headers: HeadersInit | undefined) {
  const out = {auth: '', csrf: '', conflict: false};
  if (!headers) return out;
  const rows: Iterable<[string, string]> =
    headers instanceof Headers ? headers.entries() :
    Array.isArray(headers) ? headers :
    Object.entries(headers);
  for (const [key, value] of rows) {
    const name = String(key).toLowerCase();
    if (name === 'authorization' && String(value).startsWith('Bearer ')) {
      if (out.auth && out.auth !== String(value)) out.conflict = true;
      out.auth = String(value);
    }
    if (name === 'x-csrf-token' && String(value)) {
      if (out.csrf && out.csrf !== String(value)) out.conflict = true;
      out.csrf = String(value);
    }
  }
  return out;
}

function parseMaybeJson(text: string): unknown {
  try { return JSON.parse(text); } catch { return null; }
}

let nativeFetch: typeof fetch | undefined;
let hooksInstalled = false;
let captured: Captured = { auth: '', csrf: '' };
let replay: ReplayItem[] = [];
let timelineEpoch = 0;
let timelineAccount = '';
let activeScan: ScanContext | null = null;
const observedProfileRequests = new Map<string, { queryId: string; features?: string; fieldToggles?: string }>();
const observedListRequests = new Map<'followers' | 'following', { queryId: string; features?: string; variables?: string }>();
const observedInteractionRequests = new Map<InteractionSource, ObservedTimelineRequest>();

function abortScan() {
  return new DOMException('scan-cancelled', 'AbortError');
}

function clearOwnerTimer() {
  if (ownerLookupTimer) window.clearTimeout(ownerLookupTimer);
  ownerLookupTimer = 0;
}

function resetOwnerLookup() {
  clearOwnerTimer();
  ownerLookupAttempts = 0;
  ownerLookupRevision = 0;
}

function invalidateSession() {
  const hadSession = capturedSessionReady || sessionOwner !== null;
  activeScan?.controller.abort();
  captured = {auth: '', csrf: ''};
  resetTransactionKeys();
  capturedSessionReady = false;
  sessionOwner = null;
  inlineOwnerEligible = false;
  resetOwnerLookup();
  sessionRevision++;
  timelineEpoch++;
  timelineAccount = '';
  replay = [];
  if (hadSession) emit('session-reset', {revision: sessionRevision});
}

function observeCredentials(auth: string, csrf: string) {
  if (!hooksActive() || !auth || !csrf) return;
  const ct0 = cookieValue('ct0');
  if ((captured.auth && captured.auth !== auth) ||
      (captured.csrf && captured.csrf !== csrf) ||
      (capturedSessionReady && (!ct0 || ct0 !== csrf))) {
    invalidateSession();
  }
  captured = {auth, csrf};
  if (activeScan &&
      (activeScan.session.auth !== auth || activeScan.session.csrf !== csrf)) {
    activeScan.controller.abort();
  }
  sessionReady();
}

function observeHeaderValues(values: {auth: string; csrf: string}) {
  if (values.auth && values.csrf) {
    observeCredentials(values.auth, values.csrf);
  } else if (capturedSessionReady &&
      ((values.auth && values.auth !== captured.auth) ||
       (values.csrf && values.csrf !== captured.csrf))) {
    invalidateSession();
  }
}

function sessionValid(capture: RequestCapture) {
  return hooksActive() && capture.routeEpoch === captureEpoch &&
    capturedSessionReady && capture.sessionRevision === sessionRevision &&
    !!captured.auth && cookieValue('ct0') === captured.csrf;
}

function assertScan(scan: ScanContext) {
  const owner = sessionOwner?.revision === scan.revision ? sessionOwner : null;
  if (scan.controller.signal.aborted || !hooksActive() ||
      !capturedSessionReady || scan.revision !== sessionRevision ||
      captured.auth !== scan.session.auth ||
      captured.csrf !== scan.session.csrf ||
      cookieValue('ct0') !== scan.session.csrf ||
      (owner !== null && owner.handle !== scan.account.toLowerCase())) {
    scan.controller.abort();
    throw abortScan();
  }
}

function waitForScan(scan: ScanContext, ms: number) {
  assertScan(scan);
  return new Promise<void>((resolve, reject) => {
    const signal = scan.controller.signal;
    const cancel = () => {
      window.clearTimeout(timer);
      reject(signal.reason ?? abortScan());
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', cancel);
      resolve();
    }, ms);
    signal.addEventListener('abort', cancel, {once: true});
  });
}

async function requestJson(
  scan: ScanContext,
  url: string,
  method = 'GET',
  body?: string,
  contentType?: string,
  cache?: RequestCache,
  headers?: Record<string, string>,
): Promise<{ status: number; json: unknown; text: string; reset?: number }> {
  if (!nativeFetch) throw Error('X 页面网络接口尚未就绪');
  const retries = method === 'GET' ? 2 : 0;
  for (let attempt = 0; ; attempt++) {
    assertScan(scan);
    try {
      const response = await nativeFetch(url, {
        method,
        credentials: 'include',
        headers: headers ?? capturedHeaders(scan.session.auth, scan.session.csrf, contentType),
        signal: scan.controller.signal,
        ...(cache ? {cache} : {}),
        ...(body ? {body} : {}),
      });
      assertScan(scan);
      const raw = await response.text();
      assertScan(scan);
      return {
        status: response.status,
        json: parseMaybeJson(raw),
        text: raw,
        reset: Number(response.headers.get('x-rate-limit-reset') ?? 0) * 1000,
      };
    } catch (error) {
      if (scan.controller.signal.aborted || attempt >= retries) throw error;
      await waitForScan(scan, 300 * (attempt + 1));
    }
  }
}

function replayTimeline(json: unknown, url: string, capture: RequestCapture) {
  if (!sessionValid(capture) || capture.timelineEpoch !== timelineEpoch) return;
  const verified = sessionOwner?.revision === sessionRevision ? sessionOwner.handle : '';
  const account = verified && timelineAccount === verified ? timelineAccount : '';
  const item: ReplayItem = {
    json,
    url,
    at: Date.now(),
    epoch: capture.timelineEpoch,
    revision: capture.sessionRevision,
    account,
  };
  if (!replay.length || replay[replay.length - 1]!.at !== item.at) replay.push(item);
  while (replay.length > 3) replay.shift();
  if (account && document.readyState !== 'loading') emit('timeline', item);
}

function timelineUrl(url: string) {
  return /\/(?:HomeTimeline|HomeLatestTimeline|Following)(?:\?|$)/.test(url);
}

function profileUrl(url: string) {
  return /\/UserByScreenName(?:\?|$)/.test(url);
}

function accountSettingsUrl(url: string) {
  try {
    const parsed = new URL(url, location.origin);
    if (parsed.origin === location.origin) {
      return parsed.pathname === '/i/api/1.1/account/settings.json';
    }
    return trustedApiOrigins.has(parsed.origin) &&
      parsed.pathname === '/1.1/account/settings.json';
  } catch {
    return false;
  }
}

function acceptSessionOwner(
  owner: {handle: string; id?: string},
  revision: number,
  source: 'inline' | 'settings',
): boolean {
  if (!hooksActive() || !capturedSessionReady || revision !== sessionRevision) return false;
  const handle = owner.handle.toLowerCase();
  if (!/^[a-z0-9_]{1,15}$/.test(handle) || (owner.id && !/^[1-9]\d{0,19}$/.test(owner.id))) return false;
  const next: SessionOwner = {
    handle,
    ...(owner.id ? {id: owner.id} : {}),
    revision,
    source,
  };
  if (sessionOwner?.revision === revision) {
    if (sessionOwner.handle === handle) {
      if (sessionOwner.id && next.id && sessionOwner.id !== next.id) {
        invalidateSession();
        return false;
      }
      if (sessionOwner.id || !next.id) return false;
      sessionOwner = {...sessionOwner, id: next.id, source: next.source};
    } else if (source === 'settings' && sessionOwner.source === 'inline') {
      sessionOwner = next;
      timelineEpoch++;
      timelineAccount = '';
      replay = [];
    } else {
      invalidateSession();
      return false;
    }
  } else {
    sessionOwner = next;
  }
  if (source === 'inline') inlineOwnerEligible = false;
  resetOwnerLookup();
  emit('session-owner', {
    account: sessionOwner.handle,
    ...(sessionOwner.id ? {id: sessionOwner.id} : {}),
    revision,
  });
  return true;
}

function attemptInlineOwner(revision: number) {
  if (!hooksActive() || !capturedSessionReady || revision !== sessionRevision ||
      !inlineOwnerEligible || sessionOwner?.revision === revision) return false;
  for (const script of document.scripts) {
    const source = script.textContent ?? '';
    if (source.length > 2_000_000 || !source.includes('window.__INITIAL_STATE__')) continue;
    const owner = parseInitialStateOwner(source);
    if (owner) return acceptSessionOwner(owner, revision, 'inline');
  }
  return false;
}

function scheduleOwnerLookup(revision: number) {
  if (!hooksActive() || !capturedSessionReady || revision !== sessionRevision ||
      !inlineOwnerEligible || sessionOwner?.revision === revision) return;
  if (ownerLookupRevision !== revision) {
    clearOwnerTimer();
    ownerLookupAttempts = 0;
    ownerLookupRevision = revision;
  }
  if (ownerLookupTimer || ownerLookupAttempts >= ownerLookupDelays.length) return;
  const delay = ownerLookupDelays[ownerLookupAttempts++]!;
  ownerLookupTimer = window.setTimeout(() => {
    ownerLookupTimer = 0;
    if (!hooksActive() || !capturedSessionReady || revision !== sessionRevision ||
        !inlineOwnerEligible || sessionOwner?.revision === revision) return;
    if (attemptInlineOwner(revision)) return;
    scheduleOwnerLookup(revision);
  }, delay);
}

function observeOperation(url: string) {
  try {
    const parsed = new URL(url, location.origin);
    if (parsed.origin !== location.origin) return;
    const match = parsed.pathname.match(/\/graphql\/([^/]+)\/([^/?]+)/);
    if (!match) return;
    const operation = match[2];
    const features = parsed.searchParams.get('features') ?? undefined;
    const variablesRaw = parsed.searchParams.get('variables') ?? undefined;
    if (operation === 'UserByScreenName') {
      const variables = JSON.parse(variablesRaw ?? '{}') as {screen_name?: string};
      const account = typeof variables.screen_name === 'string' ? variables.screen_name.toLowerCase() : '';
      if (account && match[1]) observedProfileRequests.set(account, {
        queryId: match[1],
        features,
        fieldToggles: parsed.searchParams.get('fieldToggles') ?? undefined,
      });
    } else if (operation === 'Followers' || operation === 'Following') {
      const side = operation === 'Followers' ? 'followers' : 'following';
      if (match[1]) observedListRequests.set(side, {queryId: match[1], features, variables: variablesRaw});
    } else if (operation === 'UserRepliesTimeline' && match[1]) {
      observedInteractionRequests.set('replies', {queryId: match[1], features, variables: variablesRaw});
    } else if (operation === 'UserOriginalsTimeline' && match[1]) {
      observedInteractionRequests.set('originals', {queryId: match[1], features, variables: variablesRaw});
    } else if (operation === 'NotificationsTimeline' && match[1]) {
      observedInteractionRequests.set('mentions', {queryId: match[1], features, variables: variablesRaw});
    } else if (operation === 'SearchTimeline' && match[1]) {
      observedInteractionRequests.set('search', {queryId: match[1], features, variables: variablesRaw});
    }
  } catch {}
}

function installHooks() {
  if (hooksInstalled) return;
  hooksInstalled = true;
  const rawFetch = window.fetch.bind(window);
  nativeFetch = rawFetch;
  window.fetch = function (...args: Parameters<typeof fetch>) {
    if (!hooksActive()) return rawFetch(...args);
    const epoch = captureEpoch;
    // Snapshot page fetch before our wrapper so reader requests never hit
    // the observation wrapper recursively.
    nativeFetch = rawFetch;
    return (async () => {
      const first = args[0];
      const init = args[1];
      let url = '';
      let capture: RequestCapture | null = null;
      try {
        url = typeof first === 'string' ? first : first instanceof URL ? first.href : first.url;
        if (isXApi(url)) {
          const requestHeaders = first instanceof Request
            ? readHeader(first.headers)
            : {auth: '', csrf: '', conflict: false};
          const initHeaders = readHeader(init?.headers);
          const conflict = requestHeaders.conflict || initHeaders.conflict ||
            (!!requestHeaders.auth && !!initHeaders.auth && requestHeaders.auth !== initHeaders.auth) ||
            (!!requestHeaders.csrf && !!initHeaders.csrf && requestHeaders.csrf !== initHeaders.csrf);
          if (conflict) {
            if (capturedSessionReady || captured.auth || captured.csrf) invalidateSession();
          } else {
            observeHeaderValues({
              auth: initHeaders.auth || requestHeaders.auth,
              csrf: initHeaders.csrf || requestHeaders.csrf,
            });
          }
          observeOperation(url);
          if (capturedSessionReady) {
            capture = {routeEpoch: epoch, sessionRevision, timelineEpoch};
          }
        }
        const response = await rawFetch(...args);
        if (!hooksActive() || epoch !== captureEpoch) return response;
        const activeCapture = capture;
        if (isXApi(url) && activeCapture && response.ok && sessionValid(activeCapture)) {
          if (timelineUrl(url)) {
            if (activeCapture.timelineEpoch !== timelineEpoch) return response;
            void response.clone().json().then(json => {
              if (sessionValid(activeCapture) && activeCapture.timelineEpoch === timelineEpoch) {
                replayTimeline(json, url, activeCapture);
              }
            }).catch(() => undefined);
          } else if (accountSettingsUrl(url)) {
            void response.clone().json().then(json => {
              if (!sessionValid(activeCapture)) return;
              const owner = parseAccountSettings(json);
              if (owner) acceptSessionOwner(owner, activeCapture.sessionRevision, 'settings');
            }).catch(() => undefined);
          } else if (profileUrl(url)) {
            void response.clone().json().then(json => {
              if (!sessionValid(activeCapture)) return;
              const profile = parseProfile(json);
              if (profile) emit('profile', profile);
            }).catch(() => undefined);
          }
        }
        return response;
      } catch (error) {
        throw error;
      }
    })();
  };

  const open = XMLHttpRequest.prototype.open;
  const setHeader = XMLHttpRequest.prototype.setRequestHeader;
  const send = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method: string, url: string | URL, ...rest: unknown[]) {
    const xhr = this as XMLHttpRequest & {
      __beyondvUrl?: string;
      __beyondvEpoch?: number;
      __beyondvAuth?: string;
      __beyondvCsrf?: string;
      __beyondvHeaders?: Record<string, string>;
      __beyondvConflict?: boolean;
    };
    if (!hooksActive() || !isXApi(String(url))) {
      xhr.__beyondvUrl = undefined;
      xhr.__beyondvEpoch = undefined;
      xhr.__beyondvAuth = undefined;
      xhr.__beyondvCsrf = undefined;
      xhr.__beyondvHeaders = undefined;
      xhr.__beyondvConflict = undefined;
      return (open as (...args: unknown[]) => void).call(this, method, url, ...rest);
    }
    xhr.__beyondvUrl = String(url);
    xhr.__beyondvEpoch = captureEpoch;
    xhr.__beyondvAuth = '';
    xhr.__beyondvCsrf = '';
    xhr.__beyondvHeaders = {};
    xhr.__beyondvConflict = false;
    return (open as (...args: unknown[]) => void).call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.setRequestHeader = function (key: string, value: string) {
    const xhr = this as XMLHttpRequest & {
      __beyondvEpoch?: number;
      __beyondvAuth?: string;
      __beyondvCsrf?: string;
      __beyondvHeaders?: Record<string, string>;
      __beyondvConflict?: boolean;
    };
    if (!hooksActive() || xhr.__beyondvEpoch !== captureEpoch) return setHeader.call(this, key, value);
    const name = String(key).toLowerCase();
    if (!xhr.__beyondvHeaders) xhr.__beyondvHeaders = {};
    xhr.__beyondvHeaders[name] = String(value);
    if (name === 'authorization' && String(value).startsWith('Bearer ')) {
      if (xhr.__beyondvAuth && xhr.__beyondvAuth !== String(value)) xhr.__beyondvConflict = true;
      xhr.__beyondvAuth = String(value);
    }
    if (name === 'x-csrf-token' && String(value)) {
      if (xhr.__beyondvCsrf && xhr.__beyondvCsrf !== String(value)) xhr.__beyondvConflict = true;
      xhr.__beyondvCsrf = String(value);
    }
    return setHeader.call(this, key, value);
  };
  XMLHttpRequest.prototype.send = function (...args: unknown[]) {
    const xhr = this as XMLHttpRequest & {
      __beyondvUrl?: string;
      __beyondvEpoch?: number;
      __beyondvAuth?: string;
      __beyondvCsrf?: string;
      __beyondvHeaders?: Record<string, string>;
      __beyondvConflict?: boolean;
    };
    const url = xhr.__beyondvUrl ?? '';
    const epoch = xhr.__beyondvEpoch;
    let capture: RequestCapture | null = null;
    if (hooksActive() && epoch === captureEpoch && isXApi(url)) {
      if (xhr.__beyondvConflict) {
        if (capturedSessionReady || captured.auth || captured.csrf) invalidateSession();
      } else {
        observeHeaderValues({auth: xhr.__beyondvAuth ?? '', csrf: xhr.__beyondvCsrf ?? ''});
      }
      if (capturedSessionReady) {
        capture = {routeEpoch: epoch, sessionRevision, timelineEpoch};
      }
    }
    if (capture) {
      const current = capture;
      this.addEventListener('load', () => {
        try {
          if (!sessionValid(current) || this.status < 200 || this.status >= 300) return;
          const json = this.responseType === 'json' ? this.response : parseMaybeJson(this.responseText);
          if (!json) return;
          if (timelineUrl(url)) {
            if (current.timelineEpoch === timelineEpoch) replayTimeline(json, url, current);
          } else if (accountSettingsUrl(url)) {
            const owner = parseAccountSettings(json);
            if (owner) acceptSessionOwner(owner, current.sessionRevision, 'settings');
          } else if (profileUrl(url)) {
            const profile = parseProfile(json);
            if (profile) emit('profile', profile);
          }
        } catch {}
      }, {once: true});
    }
    return (send as (...args: unknown[]) => void).apply(this, args);
  };
}

function sameUser(user: {handle: string}, account: string) {
  return user.handle.toLowerCase() === account.toLowerCase();
}

async function graphqlProfile(
  scan: ScanContext,
  account: string,
  cache?: RequestCache,
): Promise<ProfileSummary | null> {
  const observed = observedProfileRequests.get(account.toLowerCase());
  const attempts: Array<{queryId: string; features: string; fieldToggles?: string}> = [];
  if (observed) attempts.push({
    queryId: observed.queryId,
    features: observed.features ?? JSON.stringify(userByScreenNameFeatures),
    ...(observed.fieldToggles ? {fieldToggles: observed.fieldToggles} : {}),
  });
  const liveFallback = JSON.stringify(userByScreenNameFeatures);
  for (const queryId of [queryIds.userByScreenName, queryIds.userByScreenNameFallback]) {
    if (attempts.some(item => item.queryId === queryId)) continue;
    attempts.push({
      queryId,
      features: liveFallback,
      fieldToggles: JSON.stringify({withPayments: false, withAuxiliaryUserLabels: true}),
    });
  }
  for (const attempt of attempts) {
    const params = new URLSearchParams({
      variables: JSON.stringify({screen_name: account, withGrokTranslatedBio: true}),
      features: attempt.features,
      ...(attempt.fieldToggles ? {fieldToggles: attempt.fieldToggles} : {}),
    });
    const response = await requestJson(
      scan,
      '/i/api/graphql/' + attempt.queryId + '/UserByScreenName?' + params.toString(),
      'GET',
      undefined,
      undefined,
      cache,
    );
    if (response.status >= 200 && response.status < 300) {
      const profile = parseProfile(response.json);
      if (profile) return profile;
    }
  }
  return null;
}

async function fetchRestPage(scan: ScanContext, side: 'followers' | 'following', userId: string, cursor: string, endpoint?: string): Promise<PageResult<XUser>> {
  const query = new URLSearchParams({
    user_id: userId,
    count: '200',
    cursor,
    skip_status: 'true',
    include_user_entities: 'false',
    include_ext_is_blue_verified: '1',
    include_ext_verified_type: '1',
    include_profile_interstitial_type: '1',
  });
  const endpoints = endpoint
    ? [endpoint]
    : side === 'followers'
      ? ['followers/list.json']
      : ['friends/following/list.json', 'friends/list.json'];
  let response = await requestJson(scan, '/i/api/1.1/' + endpoints[0]! + '?' + query.toString());
  for (let index = 1; index < endpoints.length && (response.status < 200 || response.status >= 300); index++) {
    response = await requestJson(scan, '/i/api/1.1/' + endpoints[index]! + '?' + query.toString());
  }
  if (response.status === 429) {
    const reset = response.reset ?? 0;
    return {items: [], next: cursor, complete: false, reason: reset > Date.now() ? `rate-limit:${reset}` : 'rate-limit'};
  }
  if (response.status < 200 || response.status >= 300) {
    return {items: [], next: cursor, complete: false, reason: `http-${response.status}`};
  }
  return parseRestUsers(response.json);
}

async function fetchGraphqlPage(scan: ScanContext, side: 'followers' | 'following', userId: string, cursor: string): Promise<PageResult<XUser>> {
  const op = userListKey(side);
  const observed = observedListRequests.get(side);
  const id = observed?.queryId || (side === 'followers' ? queryIds.followers : queryIds.following);
  const variables: Json = {userId, count: 100, includePromotedContent: false, withGrokTranslatedBio: true};
  if (cursor && cursor !== '-1') variables.cursor = cursor;
  const query = new URLSearchParams({
    variables: JSON.stringify(variables),
    features: observed?.features || JSON.stringify(userListFeatures),
  });
  const response = await requestJson(scan, '/i/api/graphql/' + id + '/' + op + '?' + query.toString());
  if (response.status === 429) {
    const reset = response.reset ?? 0;
    return {items: [], next: cursor, complete: false, reason: reset > Date.now() ? `rate-limit:${reset}` : 'rate-limit'};
  }
  if (response.status < 200 || response.status >= 300) {
    return {items: [], next: cursor, complete: false, reason: `http-${response.status}`};
  }
  return parseRosterPage(response.json);
}

type InteractionFetch = {
  events: import('../lib/interactions').InteractionEvent[];
  complete: boolean;
  error?: string;
};

async function readInteractions(
  scan: ScanContext,
  self: { id: string; handle: string },
): Promise<InteractionFetch & { sources: string[]; error?: string }> {
  const events: import('../lib/interactions').InteractionEvent[] = [];
  const sources: string[] = [];
  const errors: string[] = [];
  const cutoff = Date.now() - 30 * 86_400_000;
  const maxPages = 40;
  const maxEvents = 6000;

  const readSource = async (
    source: InteractionSource,
    operation: string,
    fallbackId: string,
    variables: Json,
    fallbackFeatures: Record<string, boolean | string | number>,
    observedSource: InteractionSource = source,
  ) => {
    const observed = observedInteractionRequests.get(observedSource);
    const queryId = observed?.queryId || fallbackId;
    const before = events.length;
    let cursor = '';
    let lastCursor = '';
    let pages = 0;
    let ok = false;
    let eventLimitReached = false;
    while (pages < maxPages) {
      assertScan(scan);
      emit('progress', cleanProgress(
        source === 'replies' ? '读取回复互动'
          : source === 'originals' ? '读取发帖互动'
            : source === 'mentions' ? '读取提及互动'
              : '读取搜索互动',
        events.length,
      ));
      const vars: Json = { ...variables };
      if (cursor) vars.cursor = cursor;
      const query = new URLSearchParams({
        variables: JSON.stringify(vars),
        features: observed?.features || JSON.stringify(fallbackFeatures),
      });
      const requestUrl = '/i/api/graphql/' + queryId + '/' + operation + '?' + query.toString();
      let response: {status: number; json: unknown; text: string; reset?: number};
      if (source === 'search') {
        const requestPath = requestUrl.split('?')[0]!;
        const searchAuth = await searchHeaders(scan, requestPath);
        if (!searchAuth || !nativeFetch) {
          errors.push('search:signature-unavailable');
          break;
        }
        try {
          const rawResponse = await nativeFetch(requestUrl, {
            method: 'GET',
            credentials: 'include',
            headers: searchAuth,
            signal: scan.controller.signal,
            cache: 'no-store',
          });
          assertScan(scan);
          const raw = await rawResponse.text();
          assertScan(scan);
          response = {
            status: rawResponse.status,
            json: parseMaybeJson(raw),
            text: raw,
            reset: Number(rawResponse.headers.get('x-rate-limit-reset') ?? 0) * 1000,
          };
        } catch (error) {
          if (scan.controller.signal.aborted || !hooksActive()) throw error;
          errors.push('search:network');
          break;
        }
      } else {
        response = await requestJson(
          scan,
          requestUrl,
          'GET',
          undefined,
          undefined,
          undefined,
        );
      }
      assertScan(scan);
      if (response.status === 429 || response.status < 200 || response.status >= 300) {
        errors.push(source + ':http-' + response.status);
        break;
      }
      if (response.json === null) {
        errors.push(source + ':invalid-json');
        break;
      }
      const page = parseInteractionPage(response.json, self);
      if (!page.valid) {
        errors.push(source + ':invalid-response');
        break;
      }
      ok = true;
      let fresh = 0;
      let expired = false;
      for (const event of page.events) {
        if (event.createdAt && event.createdAt < cutoff) {
          expired = true;
          continue;
        }
        if (events.length >= maxEvents) {
          eventLimitReached = true;
          break;
        }
        events.push(event);
        fresh++;
      }
      if (eventLimitReached) {
        errors.push(source + ':truncated');
        break;
      }
      if (!page.next || page.next === '0' || page.next === lastCursor ||
          (fresh === 0 && pages > 0) || expired) {
        break;
      }
      if (pages + 1 >= maxPages) {
        errors.push(source + ':truncated');
        break;
      }
      lastCursor = page.next;
      cursor = page.next;
      pages++;
      await waitForScan(scan, 160);
    }
    if (ok) {
      sources.push(source);
    }
    return events.length - before;
  };

  await readSource('replies', 'UserRepliesTimeline', queryIds.userReplies, {
    userId: self.id,
    count: 20,
    includePromotedContent: true,
    withCommunity: true,
    withVoice: true,
  }, userListFeatures);
  await readSource('originals', 'UserOriginalsTimeline', queryIds.userOriginals, {
    userId: self.id,
    screenName: self.handle,
    count: 60,
    includePromotedContent: true,
    withQuickPromoteEligibilityTweetFields: true,
    withVoice: true,
  }, userListFeatures);
  await readSource('mentions', 'NotificationsTimeline', queryIds.notifications, {
    timeline_type: 'Mentions',
    count: 20,
  }, userListFeatures);
  await readSource('search', 'SearchTimeline', queryIds.search, {
    rawQuery: '(to:' + self.handle + ' OR @' + self.handle + ') -from:' + self.handle,
    count: 20,
    querySource: 'typed_query',
    product: 'Latest',
    withGrokTranslatedBio: false,
    withQuickPromoteEligibilityTweetFields: false,
  }, searchTimelineFeatures);
  const uniqueSources = [...new Set(sources)];
  const complete = uniqueSources.length === 4 && errors.length === 0;
  const rawError = errors.length ? errors.join('; ') : '';
  const error = complete
    ? ''
    : rawError.includes('search:signature-unavailable')
      ? '\u4e92\u52a8\u641c\u7d22\u6765\u6e90\u4e0d\u53ef\u7528\uff0c\u4e92\u52a8\u6570\u636e\u4e0d\u5b8c\u6574'
      : rawError.includes(':truncated')
        ? '\u4e92\u52a8\u8bb0\u5f55\u8d85\u8fc7\u8bfb\u53d6\u4e0a\u9650\uff0c\u4e92\u52a8\u6570\u636e\u4e0d\u5b8c\u6574'
        : rawError.includes(':invalid-json')
          ? '\u4e92\u52a8\u6765\u6e90\u8fd4\u56de\u5f02\u5e38\u5185\u5bb9\uff0c\u4e92\u52a8\u6570\u636e\u4e0d\u5b8c\u6574'
          : rawError.includes(':invalid-response')
            ? '\u4e92\u52a8\u6765\u6e90\u8fd4\u56de\u5f02\u5e38\u5185\u5bb9\uff0c\u4e92\u52a8\u6570\u636e\u4e0d\u5b8c\u6574'
          : rawError.includes(':http-')
            ? '\u90e8\u5206\u4e92\u52a8\u6765\u6e90\u8bfb\u53d6\u5931\u8d25\uff0c\u4e92\u52a8\u6570\u636e\u4e0d\u5b8c\u6574'
            : rawError || '\u4e92\u52a8\u6765\u6e90\u672a\u5168\u90e8\u8bfb\u53d6\uff0c\u4e92\u52a8\u6570\u636e\u4e0d\u5b8c\u6574';
  return {
    events,
    complete,
    sources: uniqueSources,
    ...(error ? { error: error.slice(0, 160) } : {}),
  };
}

async function readSide(
  scan: ScanContext,
  side: 'followers' | 'following',
  userId: string,
  target: number,
  mode: 'rest' | 'graphql',
  endpoint?: string,
): Promise<{items: XUser[]; complete: boolean; error?: string}> {
  const users = new Map<string, XUser>();
  let cursor = mode === 'rest' ? '-1' : '';
  let pages = 0;
  let rateLimitRetries = 0;
  const seen = new Set<string>();
  const label = side === 'followers' ? '读取粉丝' : '读取关注';
  while (pages < 80) {
    assertScan(scan);
    emit('progress', cleanProgress(label, users.size, target));
    const page = mode === 'rest'
      ? await fetchRestPage(scan, side, userId, cursor, endpoint)
      : await fetchGraphqlPage(scan, side, userId, cursor);
    assertScan(scan);
    const reason = String(page.reason ?? '');
    if (reason.startsWith('rate-limit')) {
      const reset = Number(reason.split(':')[1] ?? 0);
      if (rateLimitRetries < 2) {
        rateLimitRetries++;
        if (reset > Date.now()) {
          emit('progress', cleanProgress(label + ' · X 限流，稍后继续', users.size, target));
          await waitForScan(scan, Math.min(20_000, Math.max(1_000, reset - Date.now() + 500)));
        } else {
          await waitForScan(scan, 1200 * rateLimitRetries);
        }
        assertScan(scan);
        continue;
      }
      return {items: [...users.values()], complete: false, error: 'X 限流，重试后仍未恢复'};
    }
    const before = users.size;
    for (const user of page.items) {
      const old = users.get(user.id);
      users.set(user.id, old ? mergeUsers([old], [user])[0]! : user);
    }
    const added = users.size - before;
    if (reason === 'malformed' || reason === 'malformed-user' || reason.startsWith('http-')) {
      return {items: [...users.values()], complete: false, error: reason};
    }
    emit('progress', cleanProgress(label, users.size, target));
    if (page.complete || !page.next || page.next === cursor || seen.has(page.next) || !added) {
      const exactEnd = page.next === '0' && users.size === target;
      const explicitEnd = page.complete && users.size === target && !page.reason &&
        (!page.next || page.next === '0');
      const emptyTerminal = !page.items.length && !exactEnd && !explicitEnd;
      const complete = !emptyTerminal && (!!page.complete || exactEnd || explicitEnd);
      return {
        items: [...users.values()],
        complete,
        ...(!complete ? {error: emptyTerminal ? 'empty-terminal' : reason || 'incomplete'} : {}),
      };
    }
    seen.add(page.next);
    cursor = page.next;
    rateLimitRetries = 0;
    pages++;
    await waitForScan(scan, 250);
  }
  return {items: [...users.values()], complete: false, error: '分页过多'};
}

function verifyScanIdentity(
  scan: ScanContext,
  account: string,
): {ok: true; id?: string} | {ok: false; error: string} {
  assertScan(scan);
  if (!sessionOwner || sessionOwner.revision !== scan.revision) attemptInlineOwner(scan.revision);
  const known = sessionOwner?.revision === scan.revision ? sessionOwner : null;
  if (known) {
    if (known.handle !== account.toLowerCase()) {
      return {ok: false, error: '当前登录账号与页面账号不一致，已中止扫描'};
    }
    return {ok: true, ...(known.id ? {id: known.id} : {})};
  }
  return {ok: false, error: '无法确认当前登录账号，请刷新 X 页面后重试'};
}

async function runScan(account: string, revision: number): Promise<ScanResult> {
  if (!/^[A-Za-z0-9_]{1,15}$/.test(account)) return {ok: false, error: '账号无效'};
  const auth = captured.auth;
  const csrf = captured.csrf;
  if (!hooksActive() || !capturedSessionReady || revision !== sessionRevision ||
      !auth || !csrf || cookieValue('ct0') !== csrf) {
    return {ok: false, error: '尚未捕获 X 登录态，请刷新 X 页面后重试'};
  }
  activeScan?.controller.abort();
  const scan: ScanContext = {
    account,
    session: {auth, csrf},
    revision,
    controller: new AbortController(),
  };
  activeScan = scan;
  try {
    assertScan(scan);
    const identity = verifyScanIdentity(scan, account);
    assertScan(scan);
    if (!identity.ok) return {ok: false, error: identity.error};
    const profile = await graphqlProfile(scan, account);
    assertScan(scan);
    if (!profile) return {ok: false, error: '无法读取本人主页'};
    if (!sameUser(profile, account) || (identity.id && profile.id !== identity.id)) {
      return {ok: false, error: '账号校验不一致，已中止扫描'};
    }
    emit('progress', cleanProgress('读取粉丝', 0, profile.followers));
    let followers = await readSide(scan, 'followers', profile.id, profile.followers, 'rest');
    assertScan(scan);
    if (!followers.complete) {
      emit('progress', cleanProgress('粉丝 REST 未完成，改用 GraphQL', followers.items.length, profile.followers));
      const graphql = await readSide(scan, 'followers', profile.id, profile.followers, 'graphql');
      assertScan(scan);
      const items = mergeUsers(followers.items, graphql.items);
      const complete = graphql.complete && (graphql.items.length > 0 || profile.followers === items.length);
      followers = {items, complete, ...(!complete ? {error: graphql.error ?? followers.error ?? 'fallback-incomplete'} : {})};
    }
    emit('progress', cleanProgress('读取关注', 0, profile.following));
    let following = await readSide(scan, 'following', profile.id, profile.following, 'rest', 'friends/list.json');
    assertScan(scan);
    if (!following.complete) {
      emit('progress', cleanProgress('关注 REST 未完成，改用 GraphQL', following.items.length, profile.following));
      const legacy = await readSide(scan, 'following', profile.id, profile.following, 'rest', 'friends/following/list.json');
      assertScan(scan);
      const legacyItems = mergeUsers(following.items, legacy.items);
      const legacyComplete = legacy.complete && (legacy.items.length > 0 || profile.following === legacyItems.length);
      following = {items: legacyItems, complete: legacyComplete, ...(!legacyComplete ? {error: legacy.error ?? following.error ?? 'fallback-incomplete'} : {})};
      if (!following.complete) {
        const graphql = await readSide(scan, 'following', profile.id, profile.following, 'graphql');
        assertScan(scan);
        const items = mergeUsers(following.items, graphql.items);
        const complete = graphql.complete && (graphql.items.length > 0 || profile.following === items.length);
        following = {items, complete, ...(!complete ? {error: graphql.error ?? following.error ?? 'fallback-incomplete'} : {})};
      }
    }
    const cleanFollowers = followers.items.filter(user => !sameUser(user, account));
    const cleanFollowing = following.items.filter(user => !sameUser(user, account));
    const complete = followers.complete && following.complete;
    assertScan(scan);
    let interactions: InteractionFetch & { sources?: string[] } | null = null;
    try {
      interactions = await readInteractions(scan, {
        id: profile.id,
        handle: profile.handle.toLowerCase(),
      });
    } catch (error) {
      if (scan.controller.signal.aborted || !hooksActive()) throw error;
      interactions = {
        events: [],
        complete: false,
        sources: [],
        error: error instanceof Error ? error.message.slice(0, 160) : '互动记录读取失败',
      };
    }
    assertScan(scan);
    return {
      ok: true,
      profile,
      followers: cleanFollowers,
      following: cleanFollowing,
      followersComplete: followers.complete,
      followingComplete: following.complete,
      ...(interactions ? {
        interactions: interactions.events,
        interactionsComplete: interactions.complete,
        interactionSources: interactions.sources,
        ...(interactions.error ? {interactionError: interactions.error} : {}),
      } : {}),
      mode: 'REST + GraphQL',
      ...(complete ? {} : {error: [followers.error, following.error].filter(Boolean).join('；') || '名单未核全'}),
    };
  } catch (error) {
    if (scan.controller.signal.aborted || !hooksActive()) return {ok: false, error: '扫描已中止'};
    return {ok: false, error: error instanceof Error ? error.message.slice(0, 160) : '读取中断'};
  } finally {
    if (activeScan === scan) activeScan = null;
  }
}

async function runAction(
  account: string,
  revision: number,
  kind: 'follow' | 'unfollow',
  target: string,
  targetId?: string,
): Promise<ProfileActionResult> {
  const viewer = account.toLowerCase();
  const targetHandle = target.toLowerCase();
  if (!/^[a-z0-9_]{1,15}$/.test(viewer) || !/^[a-z0-9_]{1,15}$/.test(targetHandle) ||
      viewer === targetHandle || (targetId && !/^[1-9]\d{0,19}$/.test(targetId))) {
    return {ok: false, error: '账号信息无效'};
  }
  if (activeScan) return {ok: false, error: '扫描或关系操作正在进行'};
  const auth = captured.auth;
  const csrf = captured.csrf;
  if (!hooksActive() || !capturedSessionReady || revision !== sessionRevision ||
      !auth || !csrf || cookieValue('ct0') !== csrf) {
    return {ok: false, error: '尚未捕获 X 登录态，请刷新 X 页面后重试'};
  }
  const action: ScanContext = {
    account: viewer,
    session: {auth, csrf},
    revision,
    controller: new AbortController(),
  };
  activeScan = action;
  try {
    assertScan(action);
    const identity = verifyScanIdentity(action, viewer);
    assertScan(action);
    if (!identity.ok) return {ok: false, error: identity.error};

    const readTarget = async () => {
      const profile = await graphqlProfile(action, targetHandle);
      assertScan(action);
      if (!profile || !sameUser(profile, targetHandle) ||
          (targetId && profile.id !== targetId)) return null;
      return profile;
    };
    let profile = await readTarget();
    if (!profile) return {ok: false, error: '无法核对目标账号'};
    if (profile.viewerFollows === null) {
      return {
        ok: false, error: 'X 未返回当前关注状态',
        targetId: profile.id, viewerFollows: null, followsViewer: profile.followsViewer,
      };
    }
    const desired = kind === 'follow';
    if (profile.viewerFollows !== desired) {
      const endpoint = desired
        ? '/i/api/1.1/friendships/create.json'
        : '/i/api/1.1/friendships/destroy.json';
      const body = new URLSearchParams({user_id: profile.id}).toString();
      const response = await requestJson(
        action,
        endpoint,
        'POST',
        body,
        'application/x-www-form-urlencoded;charset=UTF-8',
      );
      assertScan(action);
      if (response.status < 200 || response.status >= 300) {
        return {
          ok: false, error: `X 返回 ${response.status}`,
          targetId: profile.id, viewerFollows: profile.viewerFollows,
          followsViewer: profile.followsViewer,
        };
      }
      let confirmed: ProfileSummary | null = null;
      const delays = [250, 500, 1000];
      for (let attempt = 0; attempt <= delays.length; attempt++) {
        if (attempt) await waitForScan(action, delays[attempt - 1]!);
        const next = await graphqlProfile(action, targetHandle, 'no-store');
        assertScan(action);
        if (!next || !sameUser(next, targetHandle) || next.id !== profile.id) {
          return {ok: false, error: '目标账号校验不一致', targetId: profile.id};
        }
        confirmed = next;
        if (next.viewerFollows === desired) break;
      }
      if (!confirmed || confirmed.viewerFollows !== desired) {
        return {
          ok: false,
          error: desired ? 'X 尚未确认关注成功' : 'X 尚未确认取关成功',
          targetId: profile.id,
          viewerFollows: confirmed?.viewerFollows ?? null,
          followsViewer: confirmed?.followsViewer ?? profile.followsViewer,
        };
      }
      profile = confirmed;
    }
    assertScan(action);
    return {
      ok: true,
      targetId: profile.id,
      viewerFollows: profile.viewerFollows,
      followsViewer: profile.followsViewer,
    };
  } catch (error) {
    if (action.controller.signal.aborted || !hooksActive()) return {ok: false, error: '操作已中止'};
    return {ok: false, error: error instanceof Error ? error.message.slice(0, 160) : '操作中断'};
  } finally {
    if (activeScan === action) activeScan = null;
  }
}

function installBridge() {
  portCommands.set('api', raw => {
    if (raw.length > 500) return;
    let data: {
      type?: string; account?: string; reqId?: string; revision?: number;
      target?: string; targetId?: string; kind?: string;
    };
    try { data = JSON.parse(raw); } catch { return; }
    if (!data?.reqId) return;
    if (data.type === 'session-check') {
      const valid = hooksActive() && capturedSessionReady &&
        !!captured.auth && !!captured.csrf && cookieValue('ct0') === captured.csrf;
      if (!valid && (capturedSessionReady || captured.auth || captured.csrf || sessionOwner)) {
        invalidateSession();
      }
      emit('api-result', {
        reqId: data.reqId,
        valid,
        revision: sessionRevision,
      });
      return;
    }
    if (!hooksActive()) return;
    if (data.type === 'stop') {
      activeScan?.controller.abort();
      return;
    }
    if (data.type === 'scan' && typeof data.account === 'string') {
      const account = data.account.toLowerCase();
      if (!capturedSessionReady || data.revision !== sessionRevision) {
        emit('api-result', {reqId: data.reqId, ok: false, error: 'X 登录态已变化，请刷新页面后重试'});
        return;
      }
      if ((timelineAccount && timelineAccount !== account) ||
          (sessionOwner?.revision === sessionRevision && sessionOwner.handle !== account)) {
        emit('api-result', {reqId: data.reqId, ok: false, error: '账号已切换，扫描已中止'});
        return;
      }
      void runScan(account, data.revision).then(result => emit('api-result', {reqId: data.reqId, ...result}));
      return;
    }
    if (data.type === 'action' && typeof data.account === 'string' &&
        typeof data.target === 'string' && (data.kind === 'follow' || data.kind === 'unfollow')) {
      const account = data.account.toLowerCase();
      if (!capturedSessionReady || data.revision !== sessionRevision) {
        emit('api-result', {reqId: data.reqId, ok: false, error: 'X 登录态已变化，请刷新页面后重试'});
        return;
      }
      if ((timelineAccount && timelineAccount !== account) ||
          (sessionOwner?.revision === sessionRevision && sessionOwner.handle !== account)) {
        emit('api-result', {reqId: data.reqId, ok: false, error: '账号已切换，操作已中止'});
        return;
      }
      void runAction(
        account,
        data.revision,
        data.kind,
        data.target,
        typeof data.targetId === 'string' ? data.targetId : undefined,
      ).then(result => emit('api-result', {reqId: data.reqId, ...result}));
    }
  });
  portCommands.set('stop', () => { activeScan?.controller.abort(); });
  portCommands.set('replay-timeline', raw => {
    if (!hooksActive() || raw.length > 200) return;
    let data: {revision?: number};
    try { data = JSON.parse(raw); } catch { return; }
    if (!capturedSessionReady || data.revision !== sessionRevision) return;
    if (!sessionOwner || sessionOwner.revision !== sessionRevision) {
      attemptInlineOwner(sessionRevision);
      scheduleOwnerLookup(sessionRevision);
      return;
    }
    const account = timelineAccount === sessionOwner.handle ? timelineAccount : '';
    if (!account) return;
    for (const item of replay) {
      if (item.revision !== sessionRevision) continue;
      item.account = account;
      emit('timeline', item);
    }
  });
  portCommands.set('clear-timeline', () => {
    activeScan?.controller.abort();
    timelineEpoch++;
    timelineAccount = '';
    replay = [];
  });
  portCommands.set('bind-timeline', raw => {
    if (raw.length > 200) return;
    let data: {account?: string; revision?: number};
    try { data = JSON.parse(raw); } catch { return; }
    if (typeof data.account !== 'string' || !/^[A-Za-z0-9_]{1,15}$/.test(data.account)) return;
    const account = data.account.toLowerCase();
    if (!capturedSessionReady || data.revision !== sessionRevision) return;
    if (!sessionOwner || sessionOwner.revision !== sessionRevision) {
      attemptInlineOwner(sessionRevision);
      scheduleOwnerLookup(sessionRevision);
      return;
    }
    if (sessionOwner.handle !== account) {
      activeScan?.controller.abort();
      return;
    }
    timelineAccount = account;
    for (const item of replay) {
      if (item.revision === sessionRevision) item.account = timelineAccount;
    }
  });
}

function attachPage() {
  installHooks();
  installBridge();
  installRenderedBridge();
  installTransport();
}

let lifecycleInstalled = false;
function syncPageRoute() {
  const enabled = supported(location.href);
  if (enabled === routeSupported) {
    if (!enabled) inlineOwnerEligible = false;
    return;
  }
  routeSupported = enabled;
  captureEpoch++;
  if (enabled) {
    inlineOwnerEligible = true;
    attachPage();
    return;
  }
  invalidateSession();
  observedProfileRequests.clear();
  observedListRequests.clear();
  observedInteractionRequests.clear();
  pendingEvents.length = 0;
}

function installRouteLifecycle() {
  if (lifecycleInstalled) return;
  lifecycleInstalled = true;
  installTransport();
  const sync = () => syncPageRoute();
  (window as Window & {navigation?: EventTarget}).navigation?.addEventListener('currententrychange', sync);
  window.addEventListener('popstate', sync);
  window.addEventListener('hashchange', sync);
  syncPageRoute();
}


// Preserve the existing page-world bridge used by the rendered-card path.
// The API reader above handles list scans; this small listener only exposes
// already-rendered counts and DOM facts to the isolated script.
type Fiber = {
  return?: Fiber;
  memoizedProps?: {
    items?: unknown;
    value?: unknown;
    liveCounts?: { viewCount?: unknown };
    tweet?: {
      in_reply_to_status_id_str?: string;
      legacy?: { in_reply_to_status_id_str?: string };
      id_str?: string; rest_id?: string;
      views?: { count?: unknown }; view_count?: { count?: unknown };
      user?: {
        screen_name?: string; core?: { screen_name?: string };
        relationship_counts?: { followers?: unknown };
        legacy?: { screen_name?: string; followers_count?: unknown };
        followers_count?: unknown;
      };
      core?: { user_results?: { result?: { screen_name?: string; core?: { screen_name?: string }; relationship_counts?: { followers?: unknown }; legacy?: { screen_name?: string; followers_count?: unknown }; followers_count?: unknown } } };
    };
  };
};
type AnyFiber = { return?: AnyFiber; memoizedProps?: Json };
function fiber(node: Element) {
  const key = Object.keys(node).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
  return key ? (node as unknown as Record<string, Fiber>)[key] : undefined;
}
function anyFiber(node: Element) {
  const key = Object.keys(node).find(k => k.startsWith('__reactFiber$') || k.startsWith('__reactInternalInstance$'));
  return key ? (node as unknown as Record<string, AnyFiber>)[key] : undefined;
}
function numericCount(value: unknown) {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
}
function asObject(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : null;
}
function asText(value: unknown): string {
  return typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
}
function entityState(value: unknown): Json | null {
  const box = asObject(value);
  if (!box) return null;
  const store = asObject(box.store) ?? box;
  const getState = store?.getState;
  if (typeof getState === 'function') {
    try {
      const state = asObject((getState as () => unknown).call(store));
      if (state) return state;
    } catch {}
  }
  return asObject(store?.state) ?? asObject(box.state) ?? store;
}
function storeUser(tweet: Json, users: Json | null): Json | null {
  const raw = tweet.user;
  let user = typeof raw === 'string' || typeof raw === 'number' ? asObject(users?.[String(raw)]) : asObject(raw);
  if (!user) user = asObject(tweet.author);
  if (!user) user = asObject(asObject(asObject(tweet.core)?.user_results)?.result);
  return user;
}
function storeBadge(user: Json): 'blue' | 'none' | 'business' | 'government' | 'unknown' {
  const verification = asObject(user.verification);
  const legacy = asObject(user.legacy);
  const declared = asText(verification?.verified_type) || asText(legacy?.verified_type) ||
    asText(user.verified_type) || asText(user.ext_verified_type);
  if (declared === 'blue' || declared === 'business' || declared === 'government') return declared;
  if (user.is_blue_verified === true || user.ext_is_blue_verified === true || legacy?.is_blue_verified === true ||
      verification?.blue === true) return 'blue';
  if (user.is_blue_verified === false || user.ext_is_blue_verified === false || legacy?.verified === false ||
      user.verified === false) return 'none';
  return 'unknown';
}
function storeRestricted(user: Json, legacy: Json) {
  const interstitial = asText(user.profile_interstitial_type) ||
    asText(asObject(user.profile_metadata)?.profile_interstitial_type) ||
    asText(legacy.profile_interstitial_type);
  return user.restricted === true || user.suspended === true || legacy.restricted === true ||
    interstitial === 'fake_account' || interstitial === 'timeout';
}
function storeTweetRow(tweet: Json, users: Json | null, id: string): Record<string, unknown> | null {
  const legacy = asObject(tweet.legacy) ?? {};
  const user = storeUser(tweet, users);
  if (!user) return null;
  const core = asObject(user.core) ?? {};
  const handle = asText(core.screen_name) || asText(user.screen_name) || asText(legacy.screen_name);
  if (!/^\w{1,15}$/.test(handle)) return null;
  const views = numericCount(asObject(tweet.views)?.count) ??
    numericCount(asObject(tweet.view_count)?.count) ?? numericCount(asObject(tweet.counts)?.views) ??
    numericCount(legacy.impression_count);
  if (views === null) return null;
  const createdRaw = asText(legacy.created_at) || asText(tweet.created_at) ||
    asText(asObject(tweet.details)?.created_at_ms);
  const createdMs = /^\d{10,16}$/.test(createdRaw) ? Number(createdRaw) < 1e12 ? Number(createdRaw) * 1000 : Number(createdRaw) : Date.parse(createdRaw);
  if (!Number.isFinite(createdMs)) return null;
  const relation = asObject(user.relationship_counts) ?? {};
  const perspective = asObject(user.relationship_perspectives) ?? {};
  const authorId = asText(user.rest_id) || asText(user.id_str) || asText(user.id);
  const avatarBox = asObject(user.avatar);
  const avatar = asText(avatarBox?.image_url) || asText(legacy.profile_image_url_https) ||
    asText(user.profile_image_url_https);
  const counts = asObject(tweet.counts) ?? {};
  return {
    id,
    ...( /^[1-9]\d{0,19}$/.test(authorId) ? {authorId} : {} ),
    handle,
    name: asText(core.name) || asText(user.name) || asText(legacy.name) || handle,
    ...(avatar ? {avatar} : {}),
    badge: storeBadge(user),
    following: typeof perspective.following === 'boolean' ? perspective.following :
      typeof legacy.following === 'boolean' ? legacy.following : typeof user.following === 'boolean' ? user.following : undefined,
    fan: typeof perspective.followed_by === 'boolean' ? perspective.followed_by :
      typeof legacy.followed_by === 'boolean' ? legacy.followed_by : typeof user.followed_by === 'boolean' ? user.followed_by : undefined,
    restricted: storeRestricted(user,legacy),
    zero: numericCount(relation.friends_count) === 0 || numericCount(legacy.friends_count) === 0,
    created: new Date(createdMs).toISOString(),
    excerpt: (asText(tweet.full_text) || asText(legacy.full_text)).slice(0, 180),
    views,
    followers: numericCount(relation.followers) ?? numericCount(legacy.followers_count) ?? numericCount(user.followers_count),
    likes: numericCount(tweet.favorite_count) ?? numericCount(legacy.favorite_count) ?? numericCount(counts.favorite_count),
    retweets: numericCount(tweet.retweet_count) ?? numericCount(legacy.retweet_count) ?? numericCount(counts.retweet_count),
    replies: numericCount(tweet.reply_count) ?? numericCount(legacy.reply_count) ?? numericCount(counts.reply_count),
  };
}
function storeUserRow(user: Json): Record<string, unknown> | null {
  const core = asObject(user.core) ?? {};
  const legacy = asObject(user.legacy) ?? {};
  const id = asText(user.rest_id) || asText(user.id_str) || asText(user.id);
  const handle = asText(core.screen_name) || asText(user.screen_name) || asText(legacy.screen_name);
  if (!/^\d{1,20}$/.test(id) || !/^\w{1,15}$/.test(handle)) return null;
  const perspective = asObject(user.relationship_perspectives) ?? {};
  const avatarBox = asObject(user.avatar);
  const avatar = asText(avatarBox?.image_url) || asText(legacy.profile_image_url_https) ||
    asText(user.profile_image_url_https);
  return {
    id,
    handle,
    name: asText(core.name) || asText(user.name) || asText(legacy.name) || handle,
    ...(avatar ? {avatar} : {}),
    badge: storeBadge(user),
    following: typeof perspective.following === 'boolean' ? perspective.following :
      typeof legacy.following === 'boolean' ? legacy.following : typeof user.following === 'boolean' ? user.following : undefined,
    fan: typeof perspective.followed_by === 'boolean' ? perspective.followed_by :
      typeof legacy.followed_by === 'boolean' ? legacy.followed_by : typeof user.followed_by === 'boolean' ? user.followed_by : undefined,
    restricted: storeRestricted(user,legacy),
    zero: numericCount(asObject(user.relationship_counts)?.friends_count) === 0 || numericCount(legacy.friends_count) === 0,
  };
}
function storeTweetFromContent(content: Json | null, id: string, users: Json | null): Record<string, unknown> | null {
  if (!content) return null;
  const item = asObject(content.itemContent);
  if (content.itemType === 'TimelineTimelineModule' || item?.itemType === 'TimelineTimelineModule' ||
      item?.promotedMetadata || content.promotedMetadata) return null;
  const tweet = asObject(asObject(content.tweet_results)?.result) ??
    asObject(asObject(item?.tweet_results)?.result) ?? asObject(content.tweet);
  if (!tweet) return null;
  const nested = tweet.__typename === 'TweetWithVisibilityResults' ? asObject(tweet.tweet) : null;
  const row = storeTweetRow(nested ?? tweet, users, id);
  if (row) row.id = id;
  return row;
}
function storeUserFromContent(content: Json | null, id: string): Record<string, unknown> | null {
  if (!content) return null;
  const item = asObject(content.itemContent) ?? asObject(content.content);
  const user = asObject(asObject(item?.user_results)?.result) ??
    asObject(asObject(content.user_results)?.result) ??
    asObject(asObject(asObject(item?.user_results)?.result)?.user);
  if (!user) return null;
  const row = storeUserRow(user);
  if (row) row.id = id;
  return row;
}
function storeRows(node: Element): Array<Record<string, unknown>> {
  let cursor = anyFiber(node);
  let items: unknown[] | null = null;
  let value: unknown = null;
  for (let depth = 0; cursor && depth < 140; depth++, cursor = cursor.return) {
    const props = asObject(cursor.memoizedProps);
    if (!props) continue;
    if (!items && Array.isArray(props.items)) items = props.items;
    if (!value && props.value) value = props.value;
  }
  const state = entityState(value);
  const entities = asObject(state?.entities);
  const tweetBox = asObject(entities?.tweets);
  const userBox = asObject(entities?.users);
  const tweets = asObject(tweetBox?.entities);
  const users = asObject(userBox?.entities);
  if (!items || (!tweets && !users)) return [];
  const rows: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  for (const rawItem of items) {
    const item = asObject(rawItem);
    const content = asObject(item?.content);
    let entryId = asText(item?.entryId) || asText(item?.entry_id);
    if (!entryId && content) {
      const nestedId = asText(content.id) || asText(asObject(content.itemContent)?.id);
      if (/^\d{1,20}$/.test(nestedId)) {
        const isUser = asObject(asObject(content.itemContent)?.user_results) ||
          asObject(content.user_results) || asObject(content.user) || asObject(content.legacy)?.screen_name;
        entryId = (isUser ? 'user-' : 'tweet-') + nestedId;
      }
    }
    if (entryId.startsWith('tweet-') && (tweets || content)) {
      const id = asText(content?.id) || entryId.slice(6);
      if (!/^\d{1,20}$/.test(id) || seen.has(id)) continue;
      const tweet = asObject(tweets?.[id]) ?? asObject(asObject(content?.tweet_results)?.result);
      const row = tweet ? storeTweetRow(tweet, users, id) : storeTweetFromContent(content, id, users);
      if (!row) continue;
      seen.add(id);
      rows.push(row);
    } else if (entryId.startsWith('user-') && (users || content)) {
      const id = asText(content?.id) || entryId.slice(5);
      if (!/^\d{1,20}$/.test(id) || seen.has(id)) continue;
      const user = asObject(users?.[id]);
      const row = user ? storeUserRow(user) : storeUserFromContent(content, id);
      if (!row) continue;
      seen.add(id);
      rows.push(row);
    }
    if (rows.length >= 250) break;
  }
  // Some X builds expose the entity map but not the original item list.
  if (!rows.length) {
    for (const [id, rawTweet] of Object.entries(tweets ?? {})) {
      if (!/^\d{1,20}$/.test(id) || seen.has(id)) continue;
      const tweet = asObject(rawTweet);
      if (!tweet) continue;
      const row = storeTweetRow(tweet, users, id);
      if (!row) continue;
      seen.add(id);
      rows.push(row);
      if (rows.length >= 250) break;
    }
    if (!rows.length) {
      for (const [id, rawUser] of Object.entries(users ?? {})) {
        if (!/^\d{1,20}$/.test(id) || seen.has(id)) continue;
        const user = asObject(rawUser);
        if (!user) continue;
        const row = storeUserRow(user);
        if (!row) continue;
        seen.add(id);
        rows.push(row);
        if (rows.length >= 250) break;
      }
    }
  }
  return rows;
}
function stateCandidates(node: Element): Json[] {
  const out: Json[] = [];
  const seen = new Set<unknown>();
  let cursor = anyFiber(node);
  for (let depth = 0; cursor && depth < 48; depth++, cursor = cursor.return) {
    let hook: unknown = (cursor as {memoizedState?: unknown}).memoizedState;
    for (let index = 0; hook && index < 16; index++) {
      if (typeof hook !== 'object' || hook === null || seen.has(hook)) break;
      seen.add(hook);
      const box = asObject(hook);
      if (!box) break;
      const nested = asObject(box.memoizedState);
      const snapshot = asObject(box.snapshot) ?? asObject(nested?.snapshot);
      const data = asObject(snapshot?.data) ?? asObject(box.data) ?? asObject(nested?.data);
      if (data) out.push(data);
      const next = box.next ?? nested?.next;
      if (!next || typeof next !== 'object') break;
      hook = next;
    }
  }
  return out;
}
function snapshotDetails(data: Json) {
  const views = numericCount(asObject(data.views)?.count) ?? numericCount(asObject(data.view_count)?.count);
  let user = asObject(data.user) ?? asObject(asObject(data.user_results)?.result);
  const coreUser = asObject(asObject(asObject(data.core)?.user_results)?.result);
  if (coreUser) user = asObject(coreUser.user) ?? coreUser;
  if (!user) return null;
  const userCore = asObject(user.core);
  const legacy = asObject(user.legacy);
  const tweetLegacy = asObject(data.legacy);
  const id = asText(data.rest_id) || asText(data.id_str);
  const userId = asText(user.rest_id) || asText(user.id_str) || asText(user.id);
  const name = asText(userCore?.screen_name) || asText(user.screen_name) || asText(legacy?.screen_name);
  const followers = numericCount(asObject(user.relationship_counts)?.followers) ??
    numericCount(legacy?.followers_count) ?? numericCount(user.followers_count);
  const parent = asText(data.in_reply_to_status_id_str) || asText(tweetLegacy?.in_reply_to_status_id_str);
  const parentId = /^\d{1,20}$/.test(parent) ? parent : '';
  return {views, postId: /^\d{1,20}$/.test(id) ? id : '', userId: /^\d{1,20}$/.test(userId) ? userId : '',
    name: /^\w{1,15}$/.test(name) ? name : '', followers, parentId};
}
function renderedSnapshot(node: Element) {
  let cursor = fiber(node);
  let live: number | null = null;
  let storeItems: unknown[] | null = null;
  let storeValue: unknown = null;
  const snapshots = stateCandidates(node);
  for (let depth = 0; cursor && depth < 140; depth++, cursor = cursor.return) {
    const props = cursor.memoizedProps;
    live ??= numericCount(props?.liveCounts?.viewCount);
    const items = (props as {items?: unknown} | undefined)?.items;
    if (!storeItems && Array.isArray(items)) storeItems = items;
    const value = (props as {value?: unknown} | undefined)?.value;
    if (!storeValue && value) storeValue = value;
    const tweet = asObject(props?.tweet);
    const id = tweet?.rest_id ?? tweet?.id_str;
    if (!tweet || !id) continue;
    const user = asObject(tweet.user) ??
      asObject(asObject(asObject(tweet.core)?.user_results)?.result);
    const userCore = asObject(user?.core);
    const legacy = asObject(user?.legacy);
    const tweetLegacy = asObject(tweet.legacy);
    const name = userCore?.screen_name ?? user?.screen_name ?? legacy?.screen_name;
    if (typeof id !== 'string' || !/^\d{1,20}$/.test(id) || typeof name !== 'string' || !/^\w{1,15}$/.test(name)) return null;
    const userId = user?.rest_id ?? user?.id_str ?? legacy?.id_str ?? user?.id;
    const followers = numericCount(asObject(user?.relationship_counts)?.followers ??
      legacy?.followers_count ?? user?.followers_count);
    const parent = tweet.in_reply_to_status_id_str ?? tweetLegacy?.in_reply_to_status_id_str;
    const parentId = typeof parent === 'string' && /^\d{1,20}$/.test(parent) ? parent : undefined;
    return {id, name, ...(typeof userId === 'string' && /^[1-9]\d{0,19}$/.test(userId) ? {userId} : {}),
      followers, parentId, views: live ??
        numericCount(asObject(tweet.views)?.count ?? asObject(tweet.view_count)?.count)};
  }
  const details = snapshots.flatMap(data => {
    const item = snapshotDetails(data);
    return item ? [item] : [];
  });
  const renderedLink = node.matches('article,[data-testid="tweet"],[role="article"]')
    ? node : node.closest('article,[data-testid="tweet"],[role="article"]');
  const link = renderedLink?.querySelector<HTMLAnchorElement>('a[href*="/status/"]') ??
    node.querySelector<HTMLAnchorElement>('a[href*="/status/"]');
  const renderedId = link?.pathname.match(/^\/(?:\w{1,15})\/status\/(\d{1,20})/)?.[1] ?? '';
  const authors = details.filter(item => item.name && (!renderedId || !item.postId || item.postId === renderedId));
  const viewCandidates = details.filter(item => item.views !== null);
  for (const view of viewCandidates) {
    const author = authors.find(item => item !== view && item.name &&
      (!view.userId || !item.userId || view.userId === item.userId) &&
      (!renderedId || !item.postId || item.postId === renderedId));
    if (!author) continue;
    const id = renderedId || author.postId || view.postId;
    if (!/^\d{1,20}$/.test(id)) continue;
    const userId = author.userId || view.userId;
    const parentId = view.parentId || author.parentId;
    return {id, name: author.name, ...(userId ? {userId} : {}), ...(parentId ? {parentId} : {}),
      followers: author.followers, views: view.views};
  }
  if (live !== null) {
    const author = authors[0];
    if (author) {
      const id = renderedId || author.postId;
      if (/^\d{1,20}$/.test(id)) return {id, name: author.name,
        ...(author.userId ? {userId: author.userId} : {}),
        ...(author.parentId ? {parentId: author.parentId} : {}),
        followers: author.followers, views: live};
    }
  }
  const list = storeItems as Array<{entryId?: string; content?: {id?: string}}> | null;
  const store = storeValue as {getState?: () => {entities?: {tweets?: {entities?: Record<string, unknown>}; users?: {entities?: Record<string, unknown>}}}} | null;
  const state = store?.getState?.();
  const tweets = state?.entities?.tweets?.entities;
  const users = state?.entities?.users?.entities;
  if (list && tweets) {
    const link = node.querySelector<HTMLAnchorElement>('a[href*="/status/"]') ??
      node.closest('article,[data-testid="tweet"],[role="article"]')?.querySelector<HTMLAnchorElement>('a[href*="/status/"]');
    const match = link?.pathname.match(/^\/\w{1,15}\/status\/(\d{1,20})/);
    const renderedId = match?.[1] ?? '';
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      if (!entry || !String(entry.entryId ?? '').startsWith('tweet-')) continue;
      const id = String(entry.content?.id ?? entry.entryId?.replace(/^tweet-/, '') ?? '');
      if (renderedId && id !== renderedId) continue;
      const tweet = asObject(tweets[id]);
      if (!id || !tweet) continue;
    const rawUser = tweet.user;
    const user = typeof rawUser === 'string' || typeof rawUser === 'number'
      ? asObject(users?.[String(rawUser)]) : asObject(rawUser);
      const name = asText(asObject(user?.core)?.screen_name) || asText(user?.screen_name) ||
        asText(asObject(user?.legacy)?.screen_name);
      if (!name) continue;
      const userId = asText(user?.rest_id) || asText(user?.id_str) || asText(user?.id);
      const views = numericCount(asObject(tweet.views)?.count) ?? numericCount(asObject(tweet.view_count)?.count);
      if (views === null) continue;
      return {
        id,
        name,
        ...( /^[1-9]\d{0,19}$/.test(userId) ? {userId} : {} ),
        followers: numericCount(asObject(user?.relationship_counts)?.followers) ??
          numericCount(asObject(user?.legacy)?.followers_count) ?? numericCount(user?.followers_count),
        views,
      };
    }
  }
  return null;
}
function installRenderedBridge() {
  portCommands.set('read-counts', raw => {
    if (!hooksActive() || raw.length > 500) return;
    let payload: {reqId?: string; selector?: string};
    try { payload = JSON.parse(raw); } catch { return; }
    const node = payload.selector ? document.querySelector(payload.selector) : null;
    if (!node || !payload.reqId) return;
    const target = node.matches('article,[data-testid="tweet"],[role="group"]')
      ? node : node.querySelector('article,[data-testid="tweet"],[role="group"]') ?? node;
    const data = renderedSnapshot(target);
    emit('counts', {...(data ?? {}), reqId: payload.reqId});
  });
  portCommands.set('read-list', raw => {
    if (!hooksActive() || raw.length > 500) return;
    let payload: {reqId?: string; selector?: string; offset?: number};
    try { payload = JSON.parse(raw); } catch { return; }
    const node = payload.selector ? document.querySelector(payload.selector) : null;
    if (!node || !payload.reqId) return;
    const domRows = [...node.querySelectorAll('[data-testid="UserCell"],li>[role="link"]')].flatMap(cell => {
      const links = [...cell.querySelectorAll<HTMLAnchorElement>('a[href]')];
      const profile = links.find(a => /^\/\w{1,15}\/?$/.test(a.pathname));
      const handle = profile?.pathname.split('/')[1]?.toLowerCase();
      const id = cell.querySelector('[data-testid$="-unfollow"],[data-testid$="-follow"]')?.getAttribute('data-testid')?.match(/^(\d{1,20})-/)?.[1];
      if (!handle || !id) return [];
      return [{id, handle, name: profile?.textContent?.trim().slice(0,48) || handle}];
    });
    const byId = new Map<string, Record<string, unknown>>();
    for (const row of [...storeRows(node), ...domRows]) {
      const id = asText(row.id);
      if (id && !byId.has(id)) byId.set(id, row);
    }
    const rows = [...byId.values()];
    emit('list', {reqId: payload.reqId, rows, end: rows.length, more: false});
  });
}

export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*'],
  world: 'MAIN',
  runAt: 'document_start',
  main() {
    installRouteLifecycle();
  },
});
