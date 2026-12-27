import { panel as isPanel, topPage } from '../lib/access';
import { createSessionStore, supportsSidePanel } from '../lib/browser-support';
import { parseBackupFile } from '../lib/backup';
import { listLimit, type Lists } from '../lib/relations';
import { officialAvatar, type Person } from '../lib/followers';
import { createWriter } from '../lib/records';
import type { ProfileActionResult } from '../lib/x-api';
import {
  compactCheckReport,
  type CheckProgress,
  type HistoryCheckReport,
  type PostCheckReport,
} from '../lib/post-check.ts';

type ActionIntent = 'followBack' | 'follow' | 'unfollow';
type XUser = {
  id: string;
  handle: string;
  name: string;
  avatar?: string;
  badge: 'blue' | 'none' | 'unknown' | 'business' | 'government';
  following: boolean | null;
  followedBy?: boolean | null;
  restricted?: boolean;
  zero?: boolean;
};
type CheckKind = 'post' | 'history';
type CheckResult =
  | {ok: true; kind: 'post'; account: string; saved: true; report: PostCheckReport; truncated: boolean; notice?: string}
  | {ok: true; kind: 'history'; account: string; saved: true; report: HistoryCheckReport; stopped: boolean}
  | {ok: false; kind: CheckKind; account: string; status: string; error: string};
type CheckJob = {
  id: number;
  busy: boolean;
  stopping: boolean;
  kind: CheckKind;
  account: string;
  tabId: number;
  readerSession: number;
  progress: CheckProgress | null;
  message: string;
  result: CheckResult | null;
};

export default defineBackground(() => {
  const session = createSessionStore(browser);

  async function applyLayout(panel: boolean) {
    let actual = panel && supportsSidePanel(browser);
    if (actual && browser.sidePanel) {
      try {
        await browser.action.setPopup({ popup: '' });
        await browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
        return true;
      } catch {
        actual = false;
      }
    }
    await browser.action.setPopup({ popup: 'popup.html' }).catch(() => undefined);
    if (supportsSidePanel(browser) && browser.sidePanel) {
      await browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => undefined);
    }
    return actual;
  }
  void browser.storage.local.get('panel').then(async state => {
    const actual = await applyLayout(state.panel === true);
    if ((state.panel === true) !== actual) await browser.storage.local.set({ panel: actual });
  }).catch(error => console.error('布局初始化失败', error));

  const write = createWriter(browser.storage.local);
  const prune = () => write({ type: 'prune' }).catch(error => console.error('过期清理失败', error));
  void prune();

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) void prune();
  });

  let actionGeneration = 0;
  let stopGeneration = 0;
  const pendingActions = new Set<string>();
  const startingChecks = new Set<string>();
  let checkJobSerial = 0;
  const scans = new Map<string, { busy: boolean; message: string }>();
  const checks = new Map<string, CheckJob>();

  function clearChecks() {
    for (const job of checks.values()) job.busy = false;
    checks.clear();
  }

  async function stopXWork() {
    const generation = ++stopGeneration;
    // Content-script matches do not expose tab URLs to tabs.query without the
    // tabs permission. Query tab IDs only and let the X content script ignore
    // every other page; sending to all tabs works with the existing permissions.
    const tabs = await browser.tabs.query({}).catch(() => []);
    const pauseState = await browser.storage.local.get('paused')
      .catch(() => ({} as Record<string, unknown>));
    if (generation !== stopGeneration || pauseState.paused !== true) return;
    for (const tab of tabs) {
      if (generation !== stopGeneration) return;
      if (tab.id) void browser.tabs.sendMessage(tab.id, { type: 'xStopScan' }).catch(() => undefined);
    }
  }

  async function clearFollowStatuses() {
    const state = await session.get(null).catch(() => ({}));
    const keys = Object.keys(state).filter(key => key.startsWith('follow:'));
    if (keys.length) await session.remove(keys).catch(() => undefined);
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.paused) {
      if (changes.paused.newValue === true) {
        actionGeneration++;
        for (const job of scans.values()) job.busy = false;
        scans.clear();
        clearChecks();
        void stopXWork();
        void clearFollowStatuses();
      } else {
        stopGeneration++;
      }
    }
  });

  async function checkTab(tabId: number, account: string) {
    const status = await browser.tabs.sendMessage(tabId, { type: 'status', verifySession: true }).catch(() => null);
    if (!status || status.conflict === true || status.account !== account ||
        (status.origin !== 'https://x.com' && status.origin !== 'https://twitter.com')) {
      return null;
    }
    return status;
  }

  async function activeXTab(account: string) {
    const [active] = await browser.tabs.query({ active: true, currentWindow: true });
    if (!active?.id || typeof active.windowId !== 'number') return null;
    const status = await checkTab(active.id, account);
    return status
      ? {
          id: active.id,
          windowId: active.windowId,
          readerSession: Number.isSafeInteger(status.readerSession) ? status.readerSession as number : 0,
        }
      : null;
  }

  async function followAction(
    account: string,
    target: string,
    targetId: string | undefined,
    intent: ActionIntent,
  ) {
    if (pendingActions.has(account) || scans.get(account)?.busy || checks.get(account)?.busy ||
        startingChecks.has(account)) return false;
    pendingActions.add(account);
    const generation = actionGeneration;
    const statusKey = 'follow:' + account;
    let ok = false;
    let stopped = false;
    let stopWatching = () => undefined;
    try {
      if ((await browser.storage.local.get('paused')).paused === true) {
        stopped = true;
        return false;
      }
      const active = await activeXTab(account);
      if (!active || active.readerSession <= 0 || generation !== actionGeneration) return false;

      let leftContext = false;
      const onActivated = (info: { tabId: number; windowId: number }) => {
        if (info.tabId !== active.id || info.windowId !== active.windowId) leftContext = true;
      };
      const onRemoved = (tabId: number) => {
        if (tabId === active.id) leftContext = true;
      };
      const onFocusChanged = (windowId: number) => {
        if (windowId !== active.windowId) leftContext = true;
      };
      browser.tabs.onActivated.addListener(onActivated);
      browser.tabs.onRemoved.addListener(onRemoved);
      browser.windows.onFocusChanged.addListener(onFocusChanged);
      stopWatching = () => {
        browser.tabs.onActivated.removeListener(onActivated);
        browser.tabs.onRemoved.removeListener(onRemoved);
        browser.windows.onFocusChanged.removeListener(onFocusChanged);
      };

      await session.set({
        [statusKey]: { target, intent, busy: true, at: Date.now() },
      });

      const stillActive = async () => {
        if (generation !== actionGeneration ||
            leftContext ||
            (await browser.storage.local.get(['paused'])).paused === true) return false;
        const [current] = await browser.tabs.query({
          active: true,
          windowId: active.windowId,
        }).catch(() => []);
        if (!current || current.id !== active.id) return false;
        const status = await checkTab(active.id, account);
        return !!status && status.readerSession === active.readerSession;
      };
      const desired = intent !== 'unfollow';
      const kind = desired ? 'follow' : 'unfollow';
      const result = await browser.tabs.sendMessage(active.id, {
        type: 'xAction',
        account,
        target,
        kind,
        ...(targetId ? { targetId } : {}),
      }).catch(() => null) as ProfileActionResult | null;

      if (generation !== actionGeneration ||
          (await browser.storage.local.get('paused')).paused === true) {
        stopped = true;
        return false;
      }
      if (!result?.ok || result.viewerFollows !== desired) return false;
      if (!await stillActive()) return false;

      const id = typeof result.targetId === 'string' && /^[1-9]\d{0,19}$/.test(result.targetId)
        ? result.targetId
        : targetId;
      let saved = false;
      if (intent === 'unfollow') {
        saved = await write({
          type: 'unfollow',
          account,
          handle: target,
          ...(id ? { id } : {}),
          guard: stillActive,
        });
      } else if (result.followsViewer === true) {
        saved = await write({
          type: 'mutual',
          account,
          handle: target,
          ...(id ? { id } : {}),
          guard: stillActive,
        });
      } else {
        saved = await write({
          type: 'follow',
          account,
          handle: target,
          mutual: false,
          ...(id ? { id } : {}),
          guard: stillActive,
        });
      }
      if (!saved) {
        stopped = true;
        return false;
      }
      ok = true;
      return true;
    } catch (error) {
      stopped = generation !== actionGeneration;
      console.error('X 关系操作失败', error);
      return false;
    } finally {
      stopWatching();
      if (generation === actionGeneration && !stopped) {
        const state = await session.get(statusKey).catch(() => ({} as Record<string, unknown>));
        if (generation === actionGeneration && state[statusKey]) {
          await session.set({
            [statusKey]: { target, intent, busy: false, ok, at: Date.now() },
          }).catch(() => undefined);
        }
      } else {
        await session.remove(statusKey).catch(() => undefined);
      }
      pendingActions.delete(account);
    }
  }

  async function scanLists(account: string, job: { busy: boolean; message: string }) {
    if ((await browser.storage.local.get('paused')).paused === true) return '采集已暂停';
    if (checks.get(account)?.busy || startingChecks.has(account)) return '帖子检测正在进行';
    const active = await activeXTab(account);
    if (!active) {
      // A live conflict has its own reason; do not mask it as a pause.
      const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
      const status = tab?.id
        ? await browser.tabs.sendMessage(tab.id, { type: 'status' }).catch(() => null)
        : null;
      if (status?.conflict === true) {
        return status.conflictReason || '当前登录账号与页面账号不一致，已中止扫描';
      }
      return '采集已暂停';
    }
    if (pendingActions.has(account)) return '关系操作正在进行';

    const parentId = active.id;
    const stillScanning = async () =>
      job.busy &&
      (await browser.storage.local.get(['paused'])).paused !== true &&
      !!(await checkTab(parentId, account));
    job.message = '读取主页和名单';
    const progressTimer = setInterval(async () => {
      if (!job.busy) return;
      const progress = await browser.tabs.sendMessage(parentId, { type: 'xScanProgress' }).catch(() => null);
      if (!progress?.phase) return;
      job.message = progress.phase + (
        progress.count ? ' ' + progress.count + (progress.total ? ' / ' + progress.total : ' 人') : ''
      );
    }, 350);

    const result = await browser.tabs.sendMessage(parentId, { type: 'xScanLists', account }).catch(error => ({
      ok: false,
      error: error instanceof Error ? error.message : '读取中断',
    })).finally(() => clearInterval(progressTimer));
    if (!job.busy) return '';
    if (!result?.ok) {
      const progress = await browser.tabs.sendMessage(parentId, { type: 'xScanProgress' }).catch(() => null);
      return (result?.error || '读取中断') + (progress?.count ? ' · 已读到 ' + progress.count + ' 人' : '');
    }
    const interactionEvents = Array.isArray(result.interactions) ? result.interactions : [];
    if (result.interactionsComplete === true || interactionEvents.length || result.interactionError) {
      const savedInteractions = await write({
        type: 'interactions',
        account,
        events: interactionEvents,
        complete: result.interactionsComplete === true,
        ...(result.interactionError ? { error: result.interactionError } : {}),
        guard: stillScanning,
      });
      if (!savedInteractions) return '';
    }

    const profile = result.profile as {
      followers?: number;
      following?: number;
    } | undefined;
    const rawFollowers = (result.followers ?? []) as XUser[];
    const rawFollowing = (result.following ?? []) as XUser[];
    const keptFollowers = rawFollowers.slice(0, listLimit);
    const keptFollowing = rawFollowing.slice(0, listLimit);
    const complete = result.followersComplete === true && result.followingComplete === true &&
      keptFollowers.length === rawFollowers.length && keptFollowing.length === rawFollowing.length &&
      (keptFollowers.length > 0 || (profile?.followers ?? 0) === 0) &&
      (keptFollowing.length > 0 || (profile?.following ?? 0) === 0);

    const member = (user: XUser) => {
      const avatar = officialAvatar(user.avatar);
      const badge = user.badge === 'business' || user.badge === 'government'
        ? 'other' as const
        : user.badge;
      return {
        id: user.id,
        handle: user.handle.toLowerCase(),
        name: (user.name || user.handle).slice(0, 100),
        ...(avatar ? { avatar } : {}),
        badge,
        restricted: user.restricted === true,
        zero: user.zero === true,
      };
    };

    const followerIds = new Set(keptFollowers.map(user => user.id));
    const followingIds = new Set(keptFollowing.map(user => user.id));
    const payloadFollowers = keptFollowers.map(user => ({
      ...member(user),
      mutual: complete ? followingIds.has(user.id) : user.following ?? null,
    }));
    const payloadFollowing = keptFollowing.map(user => ({
      ...member(user),
      mutual: complete ? followerIds.has(user.id) : user.followedBy ?? null,
    }));
    const people = keptFollowers.map(user => ({
      id: user.id,
      handle: user.handle.toLowerCase(),
      name: user.name,
      ...(user.avatar ? { avatar: user.avatar } : {}),
      badge: user.badge === 'business' || user.badge === 'government'
        ? 'other' as const
        : user.badge,
      mutual: complete
        ? followingIds.has(user.id)
        : user.following ?? (followingIds.has(user.id) ? true : null),
      discovered: Date.now(),
      followed: null,
      read: false,
    })) as Person[];

    if (!complete) {
      if (keptFollowers.length || keptFollowing.length) {
        if (!await write({
          type: 'partial', account, followers: payloadFollowers, following: payloadFollowing,
          guard: stillScanning,
        })) return '';
      }
      if (keptFollowers.length && !await write({
        type: 'people', account, items: people, guard: stillScanning,
      })) return '';
      if (typeof profile?.followers === 'number') {
        if (!await write({
          type: 'total', account, count: profile.followers, approx: false, guard: stillScanning,
        })) return '';
      }
      return '名单不完整 · ' + (result.error || 'X 分页未结束') + ' · 未更新关注变化';
    }

    job.message = '保存名单';
    if (!await write({
      type: 'relations',
      account,
      followers: payloadFollowers,
      following: payloadFollowing,
      people,
      ...(typeof profile?.followers === 'number' ? { reportedFollowers: profile.followers } : {}),
      ...(typeof profile?.following === 'number' ? { reportedFollowing: profile.following } : {}),
      guard: stillScanning,
    })) return '';
    return '';
  }

  function checkSnapshot(job: CheckJob) {
    return {
      id: job.id,
      busy: job.busy,
      stopping: job.stopping,
      kind: job.kind,
      account: job.account,
      progress: job.progress,
      message: job.message,
      ...(job.result ? { result: job.result } : {}),
    };
  }

  async function activeCheckTab(account: string) {
    if ((await browser.storage.local.get('paused').catch(() => ({ paused: true }))).paused === true) {
      return { error: '采集已暂停' } as const;
    }
    const [tab] = await browser.tabs.query({ active: true, currentWindow: true }).catch(() => []);
    if (!tab?.id) return { error: '未找到当前 X 页面' } as const;
    const raw = await browser.tabs.sendMessage(tab.id, { type: 'status' }).catch(() => null) as {
      conflict?: boolean;
      conflictReason?: string;
      account?: string;
      origin?: string;
    } | null;
    if (!raw) return { error: '请先打开已登录的 X 页面' } as const;
    if (raw.conflict === true) {
      return { error: raw.conflictReason || '当前登录账号与页面账号不一致，检测已中止' } as const;
    }
    if (raw.origin !== 'https://x.com' && raw.origin !== 'https://twitter.com') {
      return { error: '请先打开 X 页面' } as const;
    }
    if (raw.account !== account) return { error: '账号已切换，请刷新面板后重试' } as const;
    const verified = await checkTab(tab.id, account);
    const readerSession = verified && Number.isSafeInteger(verified.readerSession)
      ? verified.readerSession as number
      : 0;
    if (!verified || readerSession <= 0) {
      return { error: '尚未捕获 X 登录态，请刷新 X 页面后重试' } as const;
    }
    return { tabId: tab.id, readerSession } as const;
  }

  async function liveTabProblem(tabId: number, account: string) {
    const status = await browser.tabs.sendMessage(tabId, { type: 'status' }).catch(() => null) as {
      conflict?: boolean;
      conflictReason?: string;
      account?: string;
      origin?: string;
    } | null;
    if (!status) return 'X 页面已关闭或未响应';
    if (status.conflict === true) {
      return status.conflictReason || '当前登录账号与页面账号不一致，检测已中止';
    }
    if (status.account !== account) return '账号已切换，检测已中止';
    if (status.origin !== 'https://x.com' && status.origin !== 'https://twitter.com') {
      return '当前页面不是 X 页面';
    }
    return '';
  }

  async function checkStillValid(job: CheckJob) {
    if (!job.busy || checks.get(job.account) !== job) return false;
    const state = await browser.storage.local.get('paused').catch(() => ({ paused: true }));
    if (state.paused === true) return false;
    const status = await checkTab(job.tabId, job.account);
    return !!status && status.readerSession === job.readerSession;
  }

  async function runCheckJob(job: CheckJob, request: Record<string, unknown>) {
    const progressTimer = setInterval(async () => {
      if (!job.busy || checks.get(job.account) !== job) return;
      const progress = await browser.tabs.sendMessage(job.tabId, { type: 'xCheckProgress' })
        .catch(() => null) as CheckProgress | null;
      if (!job.busy || checks.get(job.account) !== job) return;
      if (progress && typeof progress.phase === 'string') {
        job.progress = progress;
        job.message = progress.phase;
      }
    }, 350);

    let raw: Record<string, unknown> | null = null;
    try {
      raw = await browser.tabs.sendMessage(job.tabId, request) as Record<string, unknown> | null;
    } catch (error) {
      raw = {
        ok: false,
        status: 'unavailable',
        error: error instanceof Error ? error.message.slice(0, 160) : '检测连接中断',
      };
    } finally {
      clearInterval(progressTimer);
    }
    if (!job.busy || checks.get(job.account) !== job) return;
    const pauseState = await browser.storage.local.get('paused').catch(() => ({ paused: true }));
    if (pauseState.paused === true) {
      job.busy = false;
      job.stopping = false;
      job.message = '检测已停止';
      job.result = { ok: false, kind: job.kind, account: job.account, status: 'aborted', error: '采集已暂停' };
      return;
    }
    if (!raw || raw.ok !== true) {
      const problem = await liveTabProblem(job.tabId, job.account);
      const rawError = typeof raw?.error === 'string' ? raw.error.trim().slice(0, 240) : '';
      const status = typeof raw?.status === 'string' && raw.status ? raw.status.slice(0, 32) : 'unavailable';
      const conflict = /不一致|冲突|多个登录账号/.test(problem);
      const error = conflict ? problem : rawError || problem || '检测未完成';
      job.busy = false;
      job.stopping = false;
      job.message = '检测未完成';
      job.result = { ok: false, kind: job.kind, account: job.account, status, error };
      return;
    }
    if (!await checkStillValid(job)) {
      const problem = await liveTabProblem(job.tabId, job.account);
      if (checks.get(job.account) !== job) return;
      job.busy = false;
      job.stopping = false;
      job.message = '检测未完成';
      job.result = {
        ok: false,
        kind: job.kind,
        account: job.account,
        status: 'aborted',
        error: problem || '账号已切换、采集已暂停或登录态已变化，检测已中止',
      };
      return;
    }
    const report = raw.report;
    if (!report || typeof report !== 'object') {
      job.busy = false;
      job.stopping = false;
      job.message = '检测未完成';
      job.result = { ok: false, kind: job.kind, account: job.account, status: 'unavailable', error: '检测报告无效' };
      return;
    }
    let compact;
    try {
      compact = compactCheckReport(report as PostCheckReport | HistoryCheckReport, job.account);
    } catch {
      job.busy = false;
      job.stopping = false;
      job.message = '检测未完成';
      job.result = { ok: false, kind: job.kind, account: job.account, status: 'unavailable', error: '检测报告无效' };
      return;
    }
    let saved = false;
    try {
      saved = await write({
        type: 'checkReport',
        account: job.account,
        report: compact,
        guard: () => checkStillValid(job),
      });
    } catch (error) {
      if (checks.get(job.account) !== job) return;
      job.busy = false;
      job.stopping = false;
      job.message = '检测未完成';
      job.result = {
        ok: false,
        kind: job.kind,
        account: job.account,
        status: 'save',
        error: /quota/i.test(String(error)) ? '本地空间不足' : '检测报告保存失败',
      };
      return;
    }
    if (checks.get(job.account) !== job) return;
    if (!saved) {
      const problem = await liveTabProblem(job.tabId, job.account);
      if (checks.get(job.account) !== job) return;
      job.busy = false;
      job.stopping = false;
      job.message = '检测未完成';
      job.result = {
        ok: false,
        kind: job.kind,
        account: job.account,
        status: 'aborted',
        error: problem || '账号已切换、采集已暂停或登录态已变化，检测已中止',
      };
      return;
    }
    job.busy = false;
    job.stopping = false;
    job.message = job.kind === 'history' && raw.stopped === true ? '已停止，保留已完成结果' : '检测完成';
    if (job.kind === 'post') {
      job.result = {
        ok: true,
        kind: 'post',
        account: job.account,
        saved: true,
        report: report as PostCheckReport,
        truncated: raw.truncated === true,
        ...(typeof raw.notice === 'string' && raw.notice ? { notice: raw.notice.slice(0, 240) } : {}),
      };
      job.progress = { phase: job.message };
    } else {
      const history = report as HistoryCheckReport;
      job.result = {
        ok: true,
        kind: 'history',
        account: job.account,
        saved: true,
        report: history,
        stopped: raw.stopped === true,
      };
      job.progress = { phase: job.message, ...history.stats };
    }
  }

  async function startCheckJob(kind: CheckKind, account: string, request: Record<string, unknown>) {
    if (checks.get(account)?.busy || startingChecks.has(account)) {
      return { error: '当前账号已有检测正在进行' } as const;
    }
    if (pendingActions.has(account) || scans.get(account)?.busy) {
      return { error: '请等待扫描或关系操作结束再开始检测' } as const;
    }
    startingChecks.add(account);
    try {
      const target = await activeCheckTab(account);
      if ('error' in target) return target;
      const pausedState = await browser.storage.local.get('paused')
        .catch(() => ({ paused: true }));
      if (pausedState.paused === true) return { error: '采集已暂停' } as const;
      const job: CheckJob = {
        id: ++checkJobSerial,
        busy: true,
        stopping: false,
        kind,
        account,
        tabId: target.tabId,
        readerSession: target.readerSession,
        progress: null,
        message: kind === 'post' ? '准备读取帖子' : '准备读取历史帖',
        result: null,
      };
      checks.set(account, job);
      void runCheckJob(job, request).catch(error => {
        if (checks.get(account) !== job) return;
        job.busy = false;
        job.stopping = false;
        job.message = '检测未完成';
        job.result = {
          ok: false,
          kind,
          account,
          status: 'unavailable',
          error: error instanceof Error ? error.message.slice(0, 160) : '检测失败',
        };
      });
      return { job } as const;
    } finally {
      startingChecks.delete(account);
    }
  }

  browser.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.id !== browser.runtime.id) return;
    const tab = sender.tab;
    const popup = browser.runtime.getURL('/popup.html');
    const internal = isPanel(sender.url, popup) && (!sender.tab || sender.frameId === 0);
    if (!internal && !topPage(sender)) return;

    const internalTypes = [
      'layout', 'scanLists', 'scanStatus', 'followBack', 'follow', 'unfollow', 'importBackup',
      'followStatus', 'postCheck', 'historyCheck', 'stopCheck', 'checkStatus',
      'meta', 'pause', 'clear', 'clearAll', 'read',
    ];
    if (internal !== internalTypes.includes(msg?.type)) return;

    if (internal && msg.type === 'importBackup') {
      const raw = typeof msg.raw === 'string' ? msg.raw : '';
      const account = typeof msg.account === 'string' ? msg.account : '';
      const viewerId = typeof msg.viewerId === 'string' ? msg.viewerId : '';
      if (!raw.trim() || raw.length > 25 * 1024 * 1024 ||
          (account && !/^[a-z0-9_]{1,15}$/.test(account)) ||
          (viewerId && !/^[1-9]\d{0,19}$/.test(viewerId))) {
        respond({ ok: false, error: '备份文件无效' });
        return true;
      }
      if (pendingActions.size || [...scans.values()].some(job => job.busy) ||
          [...checks.values()].some(job => job.busy) || startingChecks.size) {
        respond({ ok: false, error: '请等待扫描或关系操作结束再导入备份。' });
        return true;
      }
      void write.exclusive(async () => {
        const all = await browser.storage.local.get(null);
        let parsed;
        try {
          parsed = parseBackupFile(raw, account, all, { viewerId });
        } catch (error) {
          if (!account && error instanceof Error && error.message === '当前账号 handle 无效') {
            throw Error('请先打开 X 页面识别当前账号，再导入参考插件备份。');
          }
          throw error;
        }
        if (parsed.kind === 'reference' && !account) {
          throw Error('请先打开 X 页面识别当前账号，再导入参考插件备份。');
        }
        if (parsed.kind === 'reference' && parsed.summary.accounts === 0) {
          throw Error(parsed.summary.excludedAccounts > 0
            ? `参考插件备份里没有当前账号 @${account}。`
            : '参考插件备份里没有可用的完整扫描记录。');
        }
        if (!Object.keys(parsed.data).length) throw Error('备份里没有可导入的本地数据。');
        if (Object.keys(parsed.data).length) await browser.storage.local.set(parsed.data);
        if (parsed.remove.length) await browser.storage.local.remove(parsed.remove);
        return { kind: parsed.kind, summary: parsed.summary };
      }).then(
        result => respond({ ok: true, ...result }),
        error => respond({
          ok: false,
          error: error instanceof Error ? error.message : '备份操作失败，请检查文件是否完整。',
        }),
      );
      return true;
    }

    if (internal && msg.type === 'followStatus') {
      const account = msg.account;
      if (typeof account !== 'string' || !/^[a-z0-9_]{1,15}$/.test(account)) {
        respond(null);
        return true;
      }
      const key = 'follow:' + account;
      void session.get(key).then(async state => {
        const entry = state[key] as { at?: unknown; busy?: unknown } | undefined;
        const fresh = !!entry && typeof entry === 'object' &&
          typeof entry.at === 'number' && Number.isFinite(entry.at) &&
          Date.now() - entry.at <= 60000;
        if (!fresh) {
          if (entry) await session.remove(key).catch(() => undefined);
          respond(null);
          return;
        }
        respond(entry);
      }, () => respond(null));
      return true;
    }

    if (internal && msg.type === 'postCheck') {
      const account = typeof msg.account === 'string' ? msg.account.toLowerCase() : '';
      const postId = typeof msg.postId === 'string' ? msg.postId : '';
      const rawAuthor = msg.author;
      const author = typeof rawAuthor === 'string' ? rawAuthor.trim().toLowerCase() : '';
      if (!/^[a-z0-9_]{1,15}$/.test(account) || !/^[1-9]\d{0,19}$/.test(postId) ||
          (rawAuthor !== undefined && (typeof rawAuthor !== 'string' || !/^[a-z0-9_]{1,15}$/.test(author)))) {
        respond({ ok: false, error: '帖子检测参数无效' });
        return true;
      }
      if (checks.get(account)?.busy) {
        respond({ ok: false, error: '当前账号已有检测正在进行' });
        return true;
      }
      void startCheckJob('post', account, {
        type: 'xPostCheck',
        account,
        postId,
        ...(author ? { author } : {}),
      }).then(started => {
        respond('job' in started ? { ok: true, ...checkSnapshot(started.job) } : { ok: false, error: started.error });
      }, error => respond({
        ok: false,
        error: error instanceof Error ? error.message.slice(0, 160) : '检测启动失败',
      }));
      return true;
    }

    if (internal && msg.type === 'historyCheck') {
      const account = typeof msg.account === 'string' ? msg.account.toLowerCase() : '';
      const count = msg.count;
      const sinceMs = msg.sinceMs;
      const untilMs = msg.untilMs;
      const rangeLabel = typeof msg.rangeLabel === 'string' ? msg.rangeLabel.trim() : '';
      if (!/^[a-z0-9_]{1,15}$/.test(account) ||
          typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1 || count > 500 ||
          typeof sinceMs !== 'number' || !Number.isFinite(sinceMs) || sinceMs <= 0 ||
          (untilMs !== undefined &&
            (typeof untilMs !== 'number' || !Number.isFinite(untilMs) || untilMs < sinceMs)) ||
          !rangeLabel || rangeLabel.length > 80) {
        respond({ ok: false, error: '历史检测参数无效' });
        return true;
      }
      if (checks.get(account)?.busy) {
        respond({ ok: false, error: '当前账号已有检测正在进行' });
        return true;
      }
      void startCheckJob('history', account, {
        type: 'xHistoryCheck',
        account,
        count,
        sinceMs,
        ...(untilMs !== undefined ? { untilMs } : {}),
        rangeLabel,
      }).then(started => {
        respond('job' in started ? { ok: true, ...checkSnapshot(started.job) } : { ok: false, error: started.error });
      }, error => respond({
        ok: false,
        error: error instanceof Error ? error.message.slice(0, 160) : '检测启动失败',
      }));
      return true;
    }

    if (internal && msg.type === 'stopCheck') {
      const account = typeof msg.account === 'string' ? msg.account.toLowerCase() : '';
      if (!/^[a-z0-9_]{1,15}$/.test(account)) {
        respond(false);
        return true;
      }
      const job = checks.get(account);
      if (!job?.busy) {
        respond(false);
        return true;
      }
      if (!job.stopping) {
        job.stopping = true;
        job.message = '正在停止';
        void browser.tabs.sendMessage(job.tabId, { type: 'xStopCheck' }).catch(() => undefined);
      }
      respond(true);
      return true;
    }

    if (internal && msg.type === 'checkStatus') {
      const account = typeof msg.account === 'string' ? msg.account.toLowerCase() : '';
      if (!/^[a-z0-9_]{1,15}$/.test(account)) {
        respond(null);
        return true;
      }
      const job = checks.get(account);
      respond(job ? checkSnapshot(job) : null);
      return true;
    }

    if (internal && (msg.type === 'scanLists' || msg.type === 'scanStatus')) {
      const account = msg.account;
      if (typeof account !== 'string' || !/^[a-z0-9_]{1,15}$/.test(account)) return;
      const prior = scans.get(account);
      if (msg.type === 'scanStatus' || prior?.busy) {
        respond(prior ?? null);
        return;
      }
      if (checks.get(account)?.busy || startingChecks.has(account)) {
        respond({ busy: false, message: '帖子检测正在进行' });
        return true;
      }
      const job = { busy: true, message: '读取总数' };
      scans.set(account, job);
      void scanLists(account, job).catch(error => {
        console.error('名单更新失败', error);
        return /quota/i.test(String(error)) ? '本地空间不足' : '读取中断或名单冲突';
      }).then(message => {
        job.message = message;
        job.busy = false;
      });
      respond(job);
      return;
    }

    if (internal && msg.type === 'layout') {
      const panel = msg.panel === true;
      void applyLayout(panel)
        .then(async actual => {
          await browser.storage.local.set({ panel: actual });
          respond(panel ? actual === true : true);
        })
        .catch(() => respond(false));
      return true;
    }

    if (msg?.type === 'badge' && tab?.id && sender.frameId === 0) {
      void browser.action.setBadgeText({ tabId: tab.id, text: msg.count ? String(msg.count) : '' });
      return;
    }

    if (internal && (msg.type === 'followBack' || msg.type === 'follow' || msg.type === 'unfollow')) {
      const { account, target, id } = msg;
      const intent: ActionIntent = msg.type;
      if (![account, target].every(value =>
        typeof value === 'string' && /^[a-z0-9_]{1,15}$/.test(value)) ||
        account === target ||
        (id !== undefined && (typeof id !== 'string' || !/^[1-9]\d{0,19}$/.test(id)))) {
        respond(false);
        return;
      }
      void followAction(account, target, id, intent).then(respond, () => respond(false));
      return true;
    }

    if (msg?.type === 'sample' || msg?.type === 'people') {
      if (!tab) return;
    } else if (!['total', 'trends', 'pause', 'clear', 'clearAll', 'read', 'meta'].includes(msg?.type) ||
      (!internal && msg?.type !== 'total' && msg?.type !== 'trends')) {
      return;
    }

    if (msg.type === 'pause' && msg.paused) {
      actionGeneration++;
      for (const job of scans.values()) job.busy = false;
      scans.clear();
      clearChecks();
      void clearFollowStatuses();
    }

    const clearing = msg.type === 'clear' || msg.type === 'clearAll';
    const checksBusy = msg.type === 'clear'
      ? !!checks.get(msg.account)?.busy || startingChecks.has(msg.account)
      : [...checks.values()].some(job => job.busy) || startingChecks.size > 0;
    if (clearing && (msg.type === 'clear' ? pendingActions.has(msg.account) : pendingActions.size > 0) ||
        clearing && checksBusy) {
      respond({ ok: false, reason: 'busy' });
      return;
    }

    write(msg).then(async () => {
      if (!clearing) return;
      const keys = msg.type === 'clear'
        ? ['follow:' + msg.account]
        : Object.keys(await session.get(null)).filter(key => key.startsWith('follow:'));
      await session.remove(keys);
    }).then(() => respond({ ok: true }), error => {
      console.error('本地保存失败', error);
      respond({
        ok: false,
        reason: /quota|QUOTA_BYTES|space exceeded/i.test(String(error)) ? 'quota' : 'write',
      });
    });
    return true;
  });
});
