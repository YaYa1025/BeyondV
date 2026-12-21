import type { MemberBadge, Classification, Member } from './relations.ts';

export type InteractionKind = 'reply' | 'quote' | 'mention' | 'repost';
export type InteractionDirection = 'inbound' | 'outbound';
export type InteractionRelation =
  | 'mutual'
  | 'fan'
  | 'following'
  | 'lost'
  | 'abnormal'
  | 'other';

export type InteractionEvent = {
  tweetId: string;
  kind: InteractionKind;
  direction: InteractionDirection;
  createdAt?: number;
  authorId: string;
  authorHandle: string;
  authorName?: string;
  authorAvatar?: string;
  authorBadge?: MemberBadge;
  targetId?: string;
  targetHandle: string;
  targetName?: string;
  targetAvatar?: string;
  targetBadge?: MemberBadge;
  text?: string;
};

export type InteractionStore = {
  at: number;
  events: InteractionEvent[];
  complete?: boolean;
  error?: string;
};

export type InteractionNode = {
  key: string;
  id?: string;
  handle: string;
  name: string;
  avatar?: string;
  badge?: MemberBadge;
  relation: InteractionRelation;
  total: number;
  inbound: number;
  outbound: number;
  reply: number;
  quote: number;
  mention: number;
  repost: number;
  lastAt?: number;
};

export type InteractionCircle = {
  totalEvents: number;
  users: number;
  inbound: number;
  outbound: number;
  reply: number;
  quote: number;
  mention: number;
  repost: number;
  nodes: InteractionNode[];
};

export const INTERACTION_DAYS = 30;
export const INTERACTION_LIMIT = 5000;

const DAY = 86_400_000;
const kinds = new Set<InteractionKind>(['reply', 'quote', 'mention', 'repost']);
const directions = new Set<InteractionDirection>(['inbound', 'outbound']);
const badges = new Set<MemberBadge>(['blue', 'none', 'unknown', 'other']);
const priority: Record<InteractionKind, number> = {
  reply: 4,
  quote: 3,
  mention: 2,
  repost: 1,
};

function safeId(value: unknown): value is string {
  return typeof value === 'string' && /^[1-9]\d{0,19}$/.test(value);
}

function safeHandle(value: unknown): value is string {
  return typeof value === 'string' && /^[a-z0-9_]{1,15}$/.test(value);
}

function safeTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function text(value: unknown, limit: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const clean = value.trim();
  return clean ? clean.slice(0, limit) : undefined;
}

export function validInteractionEvent(value: unknown): value is InteractionEvent {
  const row = value as Partial<InteractionEvent> | null;
  if (!row || typeof row !== 'object') return false;
  if (typeof row.tweetId !== 'string' || !/^\d{1,20}$/.test(row.tweetId)) return false;
  if (!kinds.has(row.kind as InteractionKind) || !directions.has(row.direction as InteractionDirection)) return false;
  if (!safeId(row.authorId) || !safeHandle(row.authorHandle) || !safeHandle(row.targetHandle)) return false;
  if (row.targetId !== undefined && !safeId(row.targetId)) return false;
  if (row.createdAt !== undefined && !safeTimestamp(row.createdAt)) return false;
  for (const key of ['authorName', 'targetName', 'text'] as const) {
    if (row[key] !== undefined && (typeof row[key] !== 'string' || row[key]!.length > 500)) return false;
  }
  for (const key of ['authorAvatar', 'targetAvatar'] as const) {
    if (row[key] !== undefined && (typeof row[key] !== 'string' || row[key]!.length > 1000)) return false;
  }
  for (const key of ['authorBadge', 'targetBadge'] as const) {
    if (row[key] !== undefined && !badges.has(row[key] as MemberBadge)) return false;
  }
  return true;
}

export function interactionEventKey(event: InteractionEvent): string {
  return [
    event.tweetId,
    event.direction,
    event.targetId || 'h:' + event.targetHandle.toLowerCase(),
  ].join(':');
}

function richer(a: InteractionEvent, b: InteractionEvent): InteractionEvent {
  const score = (row: InteractionEvent) =>
    (row.authorName ? 1 : 0) + (row.authorAvatar ? 2 : 0) +
    (row.targetName ? 1 : 0) + (row.targetAvatar ? 2 : 0) +
    (row.text ? 1 : 0);
  return score(b) > score(a) ? b : a;
}

export function mergeInteractionEvents(
  existing: unknown,
  incoming: unknown,
  now = Date.now(),
  days = INTERACTION_DAYS,
  limit = INTERACTION_LIMIT,
): InteractionEvent[] {
  const byKey = new Map<string, InteractionEvent>();
  const add = (raw: unknown) => {
    if (!validInteractionEvent(raw)) return;
    const event: InteractionEvent = {
      ...raw,
      authorHandle: raw.authorHandle.toLowerCase(),
      targetHandle: raw.targetHandle.toLowerCase(),
    };
    if (event.createdAt !== undefined &&
        (event.createdAt > now + 300_000 || now - event.createdAt >= days * DAY)) return;
    const key = interactionEventKey(event);
    const prior = byKey.get(key);
    if (!prior) {
      byKey.set(key, event);
      return;
    }
    const preferred = priority[event.kind] > priority[prior.kind]
      ? event
      : priority[event.kind] < priority[prior.kind]
        ? prior
        : richer(prior, event);
    byKey.set(key, preferred);
  };
  if (Array.isArray(existing)) for (const row of existing) add(row);
  if (Array.isArray(incoming)) for (const row of incoming) add(row);
  return [...byKey.values()]
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0) ||
      interactionEventKey(a).localeCompare(interactionEventKey(b)))
    .slice(0, Math.max(0, limit));
}

export function interactionStoreFrom(
  value: unknown,
  now = Date.now(),
  days = INTERACTION_DAYS,
): InteractionStore {
  const row = value as Partial<InteractionStore> | null;
  if (!row || typeof row !== 'object' || !Array.isArray(row.events)) {
    return { at: 0, events: [] };
  }
  return {
    at: safeTimestamp(row.at) ? row.at : 0,
    events: mergeInteractionEvents(row.events, [], now, days),
    ...(typeof row.complete === 'boolean' ? { complete: row.complete } : {}),
    ...(typeof row.error === 'string' && row.error ? { error: row.error.slice(0, 160) } : {}),
  };
}

function relationMap(classification: Classification | null) {
  const result = new Map<string, InteractionRelation>();
  const put = (rows: Member[], relation: InteractionRelation, overwrite = false) => {
    for (const row of rows) {
      const keys = ['id:' + row.id, 'h:' + row.handle.toLowerCase()];
      for (const key of keys) {
        if (overwrite || !result.has(key)) result.set(key, relation);
      }
    }
  };
  if (!classification) return { result, members: new Map<string, Member>() };
  put(classification.following, 'following');
  put(classification.followers, 'fan');
  put(classification.nonFollowback, 'following');
  put(classification.notFollowedBack, 'fan');
  put(classification.mutual, 'mutual', true);
  put(classification.abnormal, 'abnormal', true);
  put(classification.unfollowedMe, 'lost', true);
  const members = new Map<string, Member>();
  for (const row of [
    ...classification.unfollowedMe,
    ...classification.mutual,
    ...classification.abnormal,
    ...classification.notFollowedBack,
    ...classification.nonFollowback,
    ...classification.followers,
    ...classification.following,
  ]) {
    members.set('id:' + row.id, row);
    members.set('h:' + row.handle.toLowerCase(), row);
  }
  return { result, members };
}

export function interactionCircle(
  account: string,
  classification: Classification | null,
  rawEvents: unknown,
  limit = INTERACTION_LIMIT,
): InteractionCircle {
  const self = account.toLowerCase();
  const events = mergeInteractionEvents(rawEvents, []);
  const { result: relations, members } = relationMap(classification);
  const nodes = new Map<string, InteractionNode>();
  let inbound = 0;
  let outbound = 0;
  let reply = 0;
  let quote = 0;
  let mention = 0;
  let repost = 0;
  const idsByHandle = new Map<string, Set<string>>();
  for (const event of events) {
    const isInbound = event.direction === 'inbound';
    const counterpartId = isInbound ? event.authorId : event.targetId;
    const counterpartHandle = (isInbound ? event.authorHandle : event.targetHandle).toLowerCase();
    if (!counterpartId || counterpartHandle === self) continue;
    const ids = idsByHandle.get(counterpartHandle) ?? new Set<string>();
    ids.add(counterpartId);
    idsByHandle.set(counterpartHandle, ids);
  }

  for (const event of events) {
    const isInbound = event.direction === 'inbound';
    const counterpartId = isInbound ? event.authorId : event.targetId;
    const counterpartHandle = (isInbound ? event.authorHandle : event.targetHandle).toLowerCase();
    const counterpartName = isInbound ? event.authorName : event.targetName;
    const counterpartAvatar = isInbound ? event.authorAvatar : event.targetAvatar;
    const counterpartBadge = isInbound ? event.authorBadge : event.targetBadge;
    if (counterpartHandle === self) continue;
    const member = (counterpartId ? members.get('id:' + counterpartId) : undefined) ??
      members.get('h:' + counterpartHandle);
    const knownIds = idsByHandle.get(counterpartHandle);
    const resolvedId = counterpartId ??
      (knownIds?.size === 1 ? [...knownIds][0] : undefined) ??
      (member?.id && (!knownIds?.size || knownIds.has(member.id)) ? member.id : undefined);
    const key = resolvedId ? 'id:' + resolvedId : 'h:' + counterpartHandle;
    const relation = (counterpartId ? relations.get('id:' + counterpartId) : undefined) ??
      relations.get('h:' + counterpartHandle) ?? 'other';
    const existing = nodes.get(key);
    const node: InteractionNode = existing ?? {
      key,
      ...(resolvedId ? { id: resolvedId } : {}),
      handle: counterpartHandle,
      name: counterpartName || member?.name || counterpartHandle,
      ...(counterpartAvatar || member?.avatar ? { avatar: counterpartAvatar || member?.avatar } : {}),
      ...(counterpartBadge || member?.badge ? { badge: counterpartBadge || member?.badge } : {}),
      relation,
      total: 0,
      inbound: 0,
      outbound: 0,
      reply: 0,
      quote: 0,
      mention: 0,
      repost: 0,
    };
    node.total++;
    node[event.kind]++;
    node[event.direction]++;
    if (event.createdAt && (!node.lastAt || event.createdAt > node.lastAt)) node.lastAt = event.createdAt;
    if (!node.avatar && (counterpartAvatar || member?.avatar)) node.avatar = counterpartAvatar || member?.avatar;
    if (!node.name || node.name === node.handle) {
      node.name = counterpartName || member?.name || node.name;
    }
    nodes.set(key, node);
    if (event.direction === 'inbound') inbound++;
    else outbound++;
    if (event.kind === 'reply') reply++;
    else if (event.kind === 'quote') quote++;
    else if (event.kind === 'mention') mention++;
    else repost++;
  }

  const sorted = [...nodes.values()].sort((a, b) =>
    b.total - a.total ||
    (b.lastAt ?? 0) - (a.lastAt ?? 0) ||
    a.handle.localeCompare(b.handle));
  return {
    totalEvents: inbound + outbound,
    users: sorted.length,
    inbound,
    outbound,
    reply,
    quote,
    mention,
    repost,
    nodes: sorted.slice(0, Math.max(1, Math.min(limit, INTERACTION_LIMIT))),
  };
}

export function csvCell(value: string | number | undefined, protectFormula = true): string {
  const raw = String(value ?? '');
  const text = protectFormula && typeof value === 'string' && /^[=+\-@\t\r]/.test(raw)
    ? "'" + raw
    : raw;
  return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
}

export function interactionEventLabel(kind: InteractionKind): string {
  switch (kind) {
    case 'reply': return '回复';
    case 'quote': return '引用';
    case 'mention': return '提及';
    case 'repost': return '转推';
  }
}
