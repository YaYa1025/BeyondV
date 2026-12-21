import { panel as isPanel, topPage } from '../lib/access';
import { parseBackupFile } from '../lib/backup';
import { listLimit, type Lists } from '../lib/relations';
import { officialAvatar, type Person } from '../lib/followers';
import { createWriter } from '../lib/records';
import type { ProfileActionResult } from '../lib/x-api';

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

export default defineBackground(() => {
  async function layout(panel: boolean) {
    await browser.action.setPopup({ popup: panel ? '' : 'popup.html' });
    await browser.sidePanel.setPanelBehavior({ openPanelOnActionClick: panel });
  }
  void browser.storage.local.get('panel').then(state => layout(state.panel === true));

  const write = createWriter(browser.storage.local);
  const prune = () => write({ type: 'prune' }).catch(error => console.error('过期清理失败', error));
  void prune();

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) void prune();
  });

  let actionGeneration = 0;
  let stopGeneration = 0;
  const pendingActions = new Set<string>();
  const scans = new Map<string, { busy: boolean; message: string }>();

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
    const session = await browser.storage.session.get(null).catch(() => ({}));
    const keys = Object.keys(session).filter(key => key.startsWith('follow:'));
    if (keys.length) await browser.storage.session.remove(keys).catch(() => undefined);
  }

  browser.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.paused) {
      if (changes.paused.newValue === true) {
        actionGeneration++;
        for (const job of scans.values()) job.busy = false;
        scans.clear();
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
    if (pendingActions.has(account) || scans.get(account)?.busy) return false;
    if ((await browser.storage.local.get('paused')).paused === true) return false;

    pendingActions.add(account);
    const generation = actionGeneration;
    const statusKey = 'follow:' + account;
    let ok = false;
    let stopped = false;
    let stopWatching = () => undefined;
    try {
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

      await browser.storage.session.set({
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
        const state = await browser.storage.session.get(statusKey).catch(() => ({} as Record<string, unknown>));
        if (generation === actionGeneration && state[statusKey]) {
          await browser.storage.session.set({
            [statusKey]: { target, intent, busy: false, ok, at: Date.now() },
          }).catch(() => undefined);
        }
      } else {
        await browser.storage.session.remove(statusKey).catch(() => undefined);
      }
      pendingActions.delete(account);
    }
  }

  async function scanLists(account: string, job: { busy: boolean; message: string }) {
    const active = await activeXTab(account);
    if (!active || (await browser.storage.local.get('paused')).paused === true) return '采集已暂停';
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

  browser.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.id !== browser.runtime.id) return;
    const tab = sender.tab;
    const popup = browser.runtime.getURL('/popup.html');
    const internal = isPanel(sender.url, popup) && (!sender.tab || sender.frameId === 0);
    if (!internal && !topPage(sender)) return;

    const internalTypes = [
      'layout', 'scanLists', 'scanStatus', 'followBack', 'follow', 'unfollow', 'importBackup',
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
      if (pendingActions.size || [...scans.values()].some(job => job.busy)) {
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

    if (internal && (msg.type === 'scanLists' || msg.type === 'scanStatus')) {
      const account = msg.account;
      if (typeof account !== 'string' || !/^[a-z0-9_]{1,15}$/.test(account)) return;
      const prior = scans.get(account);
      if (msg.type === 'scanStatus' || prior?.busy) {
        respond(prior ?? null);
        return;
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
      layout(panel)
        .then(() => browser.storage.local.set({ panel }))
        .then(() => respond(true), () => respond(false));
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
      void clearFollowStatuses();
    }

    const clearing = msg.type === 'clear' || msg.type === 'clearAll';
    if (clearing && (msg.type === 'clear' ? pendingActions.has(msg.account) : pendingActions.size > 0)) {
      respond({ ok: false, reason: 'busy' });
      return;
    }

    write(msg).then(async () => {
      if (!clearing) return;
      const keys = msg.type === 'clear'
        ? ['follow:' + msg.account]
        : Object.keys(await browser.storage.session.get(null)).filter(key => key.startsWith('follow:'));
      await browser.storage.session.remove(keys);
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
