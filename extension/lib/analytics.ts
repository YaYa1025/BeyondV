import type { Person } from './followers.ts';
import type { Observation } from './metrics.ts';
import type {
  Classification,
  ListRow,
  Member,
  MemberBadge,
  ScanSummary,
  Snapshot,
} from './relations.ts';

export type TimelineEventKind =
  | 'newFollowers'
  | 'lostFollowers'
  | 'newFollowing'
  | 'removedFollowing'
  | 'newMutual'
  | 'lostMutual'
  | 'unfollowedMe';

export type TimelineEvent = {
  at: number;
  kind: TimelineEventKind;
  id: string;
  handle: string;
  name?: string;
  avatar?: string;
  badge?: MemberBadge;
};

export type TimelineScan = {
  at: number;
  hasBaseline: boolean;
  events: TimelineEvent[];
};

const DAY = 86_400_000;
const eventKinds = new Set<TimelineEventKind>([
  'newFollowers',
  'lostFollowers',
  'newFollowing',
  'removedFollowing',
  'newMutual',
  'lostMutual',
  'unfollowedMe',
]);
const badges = new Set<MemberBadge>(['blue', 'none', 'unknown', 'other']);

function safeTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function safeId(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
}

function safeHandle(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_]{1,15}$/.test(value);
}

function cleanMember(member: Member): Member {
  return {
    id: member.id,
    handle: member.handle.toLowerCase(),
    ...(member.name ? { name: member.name.slice(0, 100) } : {}),
    ...(member.avatar ? { avatar: member.avatar.slice(0, 1000) } : {}),
    ...(member.badge && badges.has(member.badge) ? { badge: member.badge } : {}),
    ...(member.mutual !== undefined ? { mutual: member.mutual } : {}),
    ...(member.zero !== undefined ? { zero: member.zero } : {}),
    ...(member.restricted !== undefined ? { restricted: member.restricted } : {}),
  };
}

function eventFrom(member: Member, kind: TimelineEventKind, at: number): TimelineEvent | null {
  if (!safeId(member.id) || !safeHandle(member.handle.toLowerCase())) return null;
  const row = cleanMember(member);
  return {
    at,
    kind,
    id: row.id,
    handle: row.handle,
    ...(row.name ? { name: row.name } : {}),
    ...(row.avatar ? { avatar: row.avatar } : {}),
    ...(row.badge ? { badge: row.badge } : {}),
  };
}

export function timelineScanFrom(
  at: number,
  classification: Classification,
  complete: boolean,
): TimelineScan {
  if (!complete) return { at, hasBaseline: false, events: [] };
  const events: TimelineEvent[] = [];
  const seen = new Set<string>();
  const push = (kind: TimelineEventKind, rows: Member[]) => {
    for (const member of rows) {
      const event = eventFrom(member, kind, at);
      if (!event) continue;
      const key = kind + ':' + event.id;
      if (seen.has(key)) continue;
      seen.add(key);
      events.push(event);
      if (events.length >= 3000) return;
    }
  };
  push('newFollowers', classification.delta.newFollowers);
  push('lostFollowers', classification.delta.lostFollowers);
  push('newFollowing', classification.delta.newFollowing);
  push('removedFollowing', classification.delta.removedFollowing);
  push('newMutual', classification.delta.newMutual);
  push('lostMutual', classification.delta.lostMutual);
  // "Unfollowed me" is a persistent state. Record it only when the account
  // actually leaves the mutual set during this scan, not on every later scan.
  const lostMutualIds = new Set(classification.delta.lostMutual.map(row => row.id));
  push('unfollowedMe', classification.unfollowedMe.filter(row => lostMutualIds.has(row.id)));
  return {
    at,
    hasBaseline: classification.hasBaseline,
    events: events.slice(0, 3000),
  };
}

export function validTimelineEvent(value: unknown): value is TimelineEvent {
  const row = value as Partial<TimelineEvent> | null;
  if (!row || !safeTimestamp(row.at) || !eventKinds.has(row.kind as TimelineEventKind) ||
      !safeId(row.id) || !safeHandle(row.handle)) return false;
  if (row.name !== undefined && (typeof row.name !== 'string' || row.name.length > 100)) return false;
  if (row.avatar !== undefined && (typeof row.avatar !== 'string' || row.avatar.length > 1000)) return false;
  if (row.badge !== undefined && !badges.has(row.badge)) return false;
  return true;
}

export function validTimelineScan(value: unknown): value is TimelineScan {
  const row = value as Partial<TimelineScan> | null;
  if (!row || !safeTimestamp(row.at) || typeof row.hasBaseline !== 'boolean' ||
      !Array.isArray(row.events) || row.events.length > 3000) return false;
  return row.events.every(event => validTimelineEvent(event) && event.at === row.at);
}

export function timelineFrom(
  raw: unknown,
  days: number,
  now = Date.now(),
  limit = 120,
): TimelineScan[] {
  if (!Array.isArray(raw)) return [];
  const kept = raw
    .filter(validTimelineScan)
    .filter(row => row.at <= now && now - row.at < days * DAY)
    .slice(0, limit);
  let total = 0;
  return kept.map(row => {
    const budget = Math.max(0, 3000 - total);
    const events = row.events.slice(0, budget);
    total += events.length;
    return { ...row, events };
  });
}

export type CircleKind = 'mutual' | 'fan' | 'following' | 'lost' | 'abnormal' | 'author';

export type CircleNode = {
  key: string;
  id?: string;
  handle: string;
  name: string;
  avatar?: string;
  badge?: MemberBadge;
  kind: CircleKind;
  weight: number;
  posts: number;
  views: number;
};

export type InteractionCircle = {
  total: number;
  observedAuthors: number;
  nodes: CircleNode[];
  counts: Record<CircleKind, number>;
};

function validObservation(value: unknown): value is Observation {
  const row = value as Partial<Observation> | null;
  return !!row && typeof row.postId === 'string' && /^\d{1,20}$/.test(row.postId) &&
    typeof row.username === 'string' && /^[A-Za-z0-9_]{1,15}$/.test(row.username) &&
    typeof row.authorId === 'string' && typeof row.sampledAt === 'string' &&
    typeof row.views === 'number' && Number.isFinite(row.views) && row.views >= 0;
}

type ObservationSummary = {
  id?: string;
  handle: string;
  name: string;
  avatar?: string;
  badge?: MemberBadge;
  posts: number;
  views: number;
};

function latestObservations(observations: Observation[]): Observation[] {
  const newest = new Map<string, Observation>();
  for (const row of observations.filter(validObservation)) {
    const prior = newest.get(row.postId);
    if (!prior || row.sampledAt >= prior.sampledAt) newest.set(row.postId, row);
  }
  return [...newest.values()];
}

function observationSummaries(observations: Observation[]): Map<string, ObservationSummary> {
  const result = new Map<string, ObservationSummary>();
  const latest = latestObservations(observations);
  const idByHandle = new Map<string, string>();
  for (const row of latest) {
    if (!safeId(row.authorId)) continue;
    const handle = row.username.toLowerCase();
    if (!idByHandle.has(handle)) idByHandle.set(handle, row.authorId);
  }
  for (const row of latest) {
    const handle = row.username.toLowerCase();
    const id = safeId(row.authorId) ? row.authorId : idByHandle.get(handle);
    const key = id ? 'id:' + id : 'h:' + handle;
    const prior = result.get(key);
    const badge = row.verifiedType === 'business' || row.verifiedType === 'government'
      ? 'other' : row.verifiedType;
    result.set(key, {
      ...(id ? { id } : {}),
      handle,
      name: handle,
      ...(prior?.avatar || row.avatar ? { avatar: prior?.avatar || row.avatar } : {}),
      ...(prior?.badge && prior.badge !== 'unknown' ? { badge: prior.badge } : { badge }),
      posts: (prior?.posts ?? 0) + 1,
      views: (prior?.views ?? 0) + Math.max(0, row.views),
    });
  }
  return result;
}

export function interactionCircle(
  account: string,
  classification: Classification | null,
  observations: Observation[],
  limit = 48,
): InteractionCircle {
  const counts: Record<CircleKind, number> = {
    mutual: 0, fan: 0, following: 0, lost: 0, abnormal: 0, author: 0,
  };
  const byId = new Map<string, CircleNode>();
  const byHandle = new Map<string, CircleNode>();
  const add = (member: Member, kind: CircleKind, extra?: Partial<CircleNode>) => {
    const handle = member.handle.toLowerCase();
    if (!safeHandle(handle) || handle === account.toLowerCase()) return;
    const key = safeId(member.id) ? 'id:' + member.id : 'h:' + handle;
    const existing = byId.get(key) ?? byHandle.get(handle);
    const base: CircleNode = {
      key,
      ...(safeId(member.id) ? { id: member.id } : {}),
      handle,
      name: member.name || handle,
      ...(member.avatar ? { avatar: member.avatar } : {}),
      ...(member.badge ? { badge: member.badge } : {}),
      kind,
      weight: 0,
      posts: 0,
      views: 0,
      ...extra,
    };
    if (existing) {
      Object.assign(existing, {
        name: existing.name === existing.handle && base.name !== handle ? base.name : existing.name,
        avatar: existing.avatar || base.avatar,
        badge: existing.badge && existing.badge !== 'unknown' ? existing.badge : base.badge,
        posts: Math.max(existing.posts, base.posts),
        views: Math.max(existing.views, base.views),
      });
      return;
    }
    byId.set(key, base);
    byHandle.set(handle, base);
  };

  if (classification) {
    const priority: Array<[CircleKind, Member[]]> = [
      ['lost', classification.unfollowedMe],
      ['mutual', classification.mutual],
      ['abnormal', classification.abnormal],
      ['fan', classification.notFollowedBack],
      ['following', classification.nonFollowback],
    ];
    const placed = new Set<string>();
    for (const [kind, rows] of priority) {
      for (const row of rows) {
        const key = safeId(row.id) ? row.id : row.handle;
        if (placed.has(key)) continue;
        placed.add(key);
        add(row, kind);
      }
    }
    for (const row of classification.followers) add(row, 'fan');
    for (const row of classification.following) add(row, 'following');
  }

  const observed = observationSummaries(observations);
  for (const summary of observed.values()) {
    const key = summary.id ? 'id:' + summary.id : 'h:' + summary.handle;
    const node = byId.get(key) ?? byHandle.get(summary.handle);
    if (node) {
      node.name = summary.name || node.name;
      node.avatar = node.avatar || summary.avatar;
      node.badge = node.badge && node.badge !== 'unknown' ? node.badge : summary.badge;
      node.posts = summary.posts;
      node.views = summary.views;
    } else {
      add({
        id: summary.id ?? '',
        handle: summary.handle,
        name: summary.name,
        ...(summary.avatar ? { avatar: summary.avatar } : {}),
        ...(summary.badge ? { badge: summary.badge } : {}),
      }, 'author', { posts: summary.posts, views: summary.views });
    }
  }

  const baseWeight: Record<CircleKind, number> = {
    mutual: 36,
    lost: 38,
    abnormal: 30,
    fan: 24,
    following: 22,
    author: 14,
  };
  const nodes = [...byId.values()].map(node => ({
    ...node,
    weight: baseWeight[node.kind] + Math.min(70, node.posts * 8) +
      Math.min(40, Math.log10(node.views + 1) * 7),
  }));
  nodes.sort((a, b) => b.weight - a.weight || a.handle.localeCompare(b.handle));
  for (const node of nodes) counts[node.kind]++;
  return {
    total: nodes.length,
    observedAuthors: observed.size,
    nodes: nodes.slice(0, Math.max(1, Math.min(limit, 80))),
    counts,
  };
}

export type TreeBranchKey = 'mutual' | 'nonFollowback' | 'notFollowedBack' | 'lost' | 'abnormal';
export type TreeBranch = {
  key: TreeBranchKey;
  count: number;
  members: Member[];
};

export function relationTree(classification: Classification | null, sampleSize = 4): TreeBranch[] {
  if (!classification) return [];
  const branches: Array<[TreeBranchKey, Member[]]> = [
    ['mutual', classification.mutual],
    ['nonFollowback', classification.nonFollowback],
    ['notFollowedBack', classification.notFollowedBack],
    ['lost', classification.unfollowedMe],
    ['abnormal', classification.abnormal],
  ];
  return branches.map(([key, rows]) => ({
    key,
    count: rows.length,
    members: rows.slice(0, Math.max(0, Math.min(sampleSize, 8))),
  }));
}

export type ValuationPart = {
  key: 'audience' | 'mutual' | 'verified' | 'activity' | 'stability';
  score: number;
  max: number;
  detail: string;
};

export type AccountValuation = {
  score: number;
  grade: string;
  low: number;
  high: number;
  confidence: 'full' | 'partial' | 'none';
  parts: ValuationPart[];
  followers: number;
  mutual: number;
  blue: number;
};

function clamp(value: number, max: number) {
  return Math.max(0, Math.min(max, Math.round(value * 10) / 10));
}

export function accountValuation(
  snapshot: Snapshot | undefined,
  classification: Classification | null,
  observations: Observation[],
  history: ScanSummary[],
  complete: boolean,
): AccountValuation {
  if (!snapshot || !classification) {
    return {
      score: 0, grade: '—', low: 0, high: 0, confidence: 'none', parts: [],
      followers: 0, mutual: 0, blue: 0,
    };
  }
  const followers = snapshot.reportedFollowers ?? snapshot.followers.length;
  const following = snapshot.reportedFollowing ?? snapshot.following.length;
  const mutual = classification.mutual.length;
  const blue = snapshot.followers.filter(row => row.badge === 'blue').length;
  const union = new Set([...snapshot.followers, ...snapshot.following].map(row => row.id)).size;
  const audience = clamp(Math.log10(followers + 1) / 4 * 20, 20);
  const mutualScore = clamp(union ? mutual / union * 20 : 0, 20);
  const verified = clamp(snapshot.followers.length ? blue / snapshot.followers.length * 20 : 0, 20);
  const posts = latestObservations(observations);
  const views = posts.reduce((sum, row) => sum + Math.max(0, row.views), 0);
  const activity = posts.length
    ? clamp((Math.log10(views + 1) / 6) * 12 + Math.log10(posts.length + 1) / 2 * 8, 20)
    : 0;
  let stability = 8;
  let stabilityDetail = '至少两次完整扫描后计算';
  if (history.length >= 2) {
    const recent = history.slice(0, 6);
    const lost = recent.reduce((sum, row) => sum + row.changes.lostMutual, 0);
    const gained = recent.reduce((sum, row) => sum + row.changes.newMutual, 0);
    const retained = Math.max(0, mutual) / Math.max(1, Math.max(0, mutual) + lost);
    stability = clamp(retained * 14 + Math.min(6, Math.log10(gained + 1) * 4), 20);
    stabilityDetail = `近 ${recent.length} 次扫描：新增互关 ${gained}，减少 ${lost}`;
  }
  const parts: ValuationPart[] = [
    { key: 'audience', score: audience, max: 20, detail: `${followers.toLocaleString('zh-CN')} 粉丝` },
    { key: 'mutual', score: mutualScore, max: 20, detail: `${mutual.toLocaleString('zh-CN')} 真互关 / ${union.toLocaleString('zh-CN')} 关系` },
    { key: 'verified', score: verified, max: 20, detail: `${blue.toLocaleString('zh-CN')} 蓝 V / ${snapshot.followers.length.toLocaleString('zh-CN')} 已读粉丝` },
    { key: 'activity', score: activity, max: 20, detail: `${posts.length} 条本机帖子样本，累计 ${views.toLocaleString('zh-CN')} 浏览` },
    { key: 'stability', score: stability, max: 20, detail: stabilityDetail },
  ];
  const score = Math.round(parts.reduce((sum, part) => sum + part.score, 0));
  const grade = score >= 85 ? 'S' : score >= 75 ? 'A' : score >= 60 ? 'B' : score >= 40 ? 'C' : 'D';
  const base = 200 + followers * 0.06 + mutual * 0.22 + blue * 0.65 +
    views * 0.00008 + Math.max(0, score - 50) * 25;
  const low = Math.max(100, Math.round(base / 10) * 10);
  const high = Math.max(low + 100, Math.round(base * (1.15 + score / 500) / 10) * 10);
  return {
    score: Math.max(0, Math.min(100, score)),
    grade,
    low,
    high,
    confidence: complete ? 'full' : 'partial',
    parts,
    followers,
    mutual,
    blue,
  };
}

export type FunStat = {
  key: string;
  label: string;
  value: string;
  detail: string;
};

export function funStats(
  account: string,
  snapshot: Snapshot | undefined,
  classification: Classification | null,
  observations: Observation[],
  people: Person[],
  history: ScanSummary[],
  timeline: TimelineScan[],
): FunStat[] {
  if (!snapshot || !classification) return [];
  const followers = snapshot.followers;
  const following = snapshot.following;
  const union = new Set([...followers, ...following].map(row => row.id));
  const mutualRate = union.size ? classification.mutual.length / union.size : 0;
  const blueShare = followers.length
    ? followers.filter(row => row.badge === 'blue').length / followers.length : 0;
  const ratio = following.length ? followers.length / following.length : 0;
  const posts = observationSummaries(observations);
  const topAuthor = [...posts.values()].sort((a, b) => b.posts - a.posts || b.views - a.views)[0];
  const names = [...new Set([
    ...people.map(row => row.name),
    ...followers.map(row => row.name || row.handle),
  ].filter((name): name is string => typeof name === 'string' && name.trim().length > 0))];
  const firstCharCounts = new Map<string, number>();
  for (const name of names) {
    const first = Array.from(name.trim())[0]!;
    const key = /[a-z]/i.test(first) ? first.toUpperCase()
      : /[\u4e00-\u9fff]/.test(first) ? first : '其他';
    firstCharCounts.set(key, (firstCharCounts.get(key) ?? 0) + 1);
  }
  const topFirst = [...firstCharCounts.entries()].sort((a, b) => b[1] - a[1])[0];
  const longest = [...followers, ...following]
    .sort((a, b) => b.handle.length - a.handle.length || a.handle.localeCompare(b.handle))[0];
  const earliest = Math.min(...history.map(row => row.at));
  const spanDays = history.length > 1
    ? Math.max(1, Math.round((history[0]!.at - earliest) / DAY)) : 0;
  const totalEvents = timeline.reduce((sum, row) => sum + row.events.length, 0);
  const lostEvents = timeline.reduce((sum, row) =>
    sum + row.events.filter(event => event.kind === 'lostFollowers' || event.kind === 'unfollowedMe').length, 0);
  const badgeTitle = blueShare >= 0.6 ? '蓝 V 磁场'
    : mutualRate >= 0.65 ? '互关磁场'
      : ratio >= 2 ? '人气吸铁石'
        : posts.size >= 12 ? '信息流观察员'
          : '稳步经营型';
  return [
    { key: 'title', label: '本机称号', value: badgeTitle, detail: `@${account} 的关系样本画像` },
    { key: 'mutual', label: '互关率', value: `${(mutualRate * 100).toFixed(1)}%`, detail: `${classification.mutual.length} / ${union.size} 个关系编号` },
    { key: 'blue', label: '蓝 V 浓度', value: `${(blueShare * 100).toFixed(1)}%`, detail: `${followers.filter(row => row.badge === 'blue').length} / ${followers.length} 位已读粉丝` },
    { key: 'ratio', label: '粉丝关注比', value: ratio ? ratio.toFixed(2) + '×' : '—', detail: `${followers.length} 粉丝 / ${following.length} 关注` },
    { key: 'author', label: '最常出现的作者', value: topAuthor ? '@' + topAuthor.handle : '暂无样本', detail: topAuthor ? `${topAuthor.posts} 条帖子，${topAuthor.views.toLocaleString('zh-CN')} 浏览` : '在 X 正常浏览后记录' },
    { key: 'first', label: '昵称第一字', value: topFirst ? topFirst[0] : '—', detail: topFirst ? `${topFirst[1]} 位账号使用这个开头` : '昵称样本不足' },
    { key: 'longest', label: '最长用户名', value: longest ? '@' + longest.handle : '—', detail: longest ? `${longest.handle.length} 个字符` : '尚无名单' },
    { key: 'history', label: '记录跨度', value: spanDays ? spanDays + ' 天' : history.length + ' 次', detail: `${history.length} 次完整扫描，${totalEvents} 条人员事件，${lostEvents} 条减少记录` },
  ];
}

export type MountainPoint = {
  at: number;
  followers: number;
  following: number;
  mutual: number;
  nonFollowback: number;
  unfollowedMe: number;
};

export function mountainSeries(history: ScanSummary[]): MountainPoint[] {
  return [...history]
    .sort((a, b) => a.at - b.at)
    .map(row => ({
      at: row.at,
      followers: row.followersTotal,
      following: row.followingTotal,
      mutual: row.mutual,
      nonFollowback: row.nonFollowback,
      unfollowedMe: row.unfollowedMe,
    }));
}

export function timelineEventLabel(event: TimelineEvent): string {
  switch (event.kind) {
    case 'newFollowers': return '新增粉丝';
    case 'lostFollowers': return '粉丝减少';
    case 'newFollowing': return '新增关注';
    case 'removedFollowing': return '取消关注';
    case 'newMutual': return '新增互关';
    case 'lostMutual': return '互关减少';
    case 'unfollowedMe': return '对方取关了我';
  }
}
