import { mergePeople, officialAvatar, listLimit, type Person } from './followers.ts';
import {
  INTERACTION_LIMIT,
  interactionEventKey,
  validInteractionEvent,
  type InteractionEvent,
  type InteractionStore,
} from './interactions.ts';
import { preferences } from './preferences.ts';
import { validSnapshot, validSummary, validMutualBaseline } from './relations.ts';
import type { ScanSummary, Snapshot, Member, MutualBaseline } from './relations.ts';
import {
  metaMap,
  type MetaMap,
  type RelationMeta,
} from './records.ts';
import { mergeTweetText, TWEET_TEXT_LIMIT } from './tweet-content.ts';
import {
  mergeCompactCheckReports,
  validCompactCheckReport,
  type CompactCheckReport,
} from './post-check.ts';

export const BEYONDV_BACKUP_SCHEMA = 'beyondv-backup' as const;
export const BEYONDV_BACKUP_VERSION = 1 as const;

export const BACKUP_ACCOUNT_PREFIXES = [
  'relations',
  'partial',
  'history',
  'mutual',
  'meta',
  'interactions',
  'timeline',
  'people',
  'total',
  'posts',
  'trends',
  'checks',
] as const;

type AccountPrefix = typeof BACKUP_ACCOUNT_PREFIXES[number];
type ExistingRecordMap = Record<string, unknown>;

export type BeyondVBackup = {
  schema: typeof BEYONDV_BACKUP_SCHEMA;
  version: typeof BEYONDV_BACKUP_VERSION;
  exportedAt: string;
  records: ExistingRecordMap;
};

export type BackupImportMode = 'merge' | 'replace';
export type ReferenceImportOptions = { viewerId?: string };

export type BackupSummary = {
  accounts: number;
  records: number;
  snapshots: number;
  mutualIds: number;
  skipped: number;
  excludedAccounts: number;
  mode: BackupImportMode;
};

export type ImportedDataPlan = {
  data: ExistingRecordMap;
  remove: string[];
};

export type BeyondVBackupResult = ImportedDataPlan & {
  kind: 'beyondv';
  mode: BackupImportMode;
  backup: BeyondVBackup;
  summary: BackupSummary;
};

export type ReferenceConversionResult = ImportedDataPlan & {
  kind: 'reference';
  mode: 'merge';
  converted: ExistingRecordMap;
  summary: BackupSummary & {
    skippedUsers: number;
    skippedSnapshots: number;
    skippedMeta: number;
    skippedAccounts: number;
  };
};

export type ParsedBackupFile = BeyondVBackupResult | ReferenceConversionResult;

type JsonObject = Record<string, unknown>;
type KeyInfo =
  | { kind: 'settings' }
  | { kind: 'observations' }
  | { kind: 'account'; prefix: AccountPrefix; account: string };

const unsafeKeys = new Set(['__proto__', 'prototype', 'constructor']);
const safeIdPattern = /^[1-9]\d{0,19}$/;
const handlePattern = /^[a-z0-9_]{1,15}$/;
const accountPattern = /^(?:[a-z0-9_]{1,15}|[1-9]\d{0,19})$/;
const badges = new Set(['blue', 'none', 'unknown', 'other']);
const verifiedTypes = new Set(['blue', 'business', 'government', 'none', 'unknown']);
const tweetTextKinds = new Set(['full', 'excerpt', 'unavailable']);
const timelineKinds = new Set([
  'newFollowers',
  'lostFollowers',
  'newFollowing',
  'removedFollowing',
  'newMutual',
  'lostMutual',
  'unfollowedMe',
]);
const referenceSnapshotId = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const NOTE_LIMIT = 200;

function isPlainObject(value: unknown): value is JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function assertPlainObject(value: unknown, label: string): asserts value is JsonObject {
  if (!isPlainObject(value)) throw new Error(`${label}必须是普通对象`);
  for (const key of Object.keys(value)) {
    if (unsafeKeys.has(key)) throw new Error(`${label}包含不安全的键`);
  }
}

function assertSafeKey(key: string, label: string) {
  if (!key || unsafeKeys.has(key)) throw new Error(`${label}包含无效的键`);
}

function keyInfo(key: string): KeyInfo | null {
  if (key === 'settings') return { kind: 'settings' };
  if (key === 'observations') return { kind: 'observations' };
  for (const prefix of BACKUP_ACCOUNT_PREFIXES) {
    const head = prefix + ':';
    if (!key.startsWith(head)) continue;
    const account = key.slice(head.length);
    return accountPattern.test(account)
      ? { kind: 'account', prefix, account }
      : null;
  }
  return null;
}

function isManagedStorageKey(key: string) {
  return keyInfo(key) !== null;
}

function parseInput(raw: unknown): unknown {
  if (typeof raw !== 'string') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error('备份文件不是有效的 JSON');
  }
}

function validTimestampString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 &&
    Number.isFinite(Date.parse(value));
}

function safeTimestampNumber(value: unknown, allowZero = false): number | undefined {
  const minimum = allowZero ? 0 : 1;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum
    ? value
    : undefined;
}

function safeNonNegativeNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

function sanitizeMember(raw: unknown, label: string): Member {
  if (!isPlainObject(raw) ||
      typeof raw.id !== 'string' || !safeIdPattern.test(raw.id) ||
      typeof raw.handle !== 'string' || !handlePattern.test(raw.handle) ||
      raw.handle !== raw.handle.toLowerCase()) {
    throw new Error(`${label}包含无效成员`);
  }
  const member: Member = { id: raw.id, handle: raw.handle };
  if (raw.name !== undefined) {
    if (typeof raw.name !== 'string' || raw.name.length > 500) {
      throw new Error(`${label}成员名称无效`);
    }
    member.name = raw.name;
  }
  if (raw.avatar !== undefined) {
    if (typeof raw.avatar !== 'string' || raw.avatar.length > 1000) {
      throw new Error(`${label}成员头像无效`);
    }
    member.avatar = raw.avatar;
  }
  if (raw.badge !== undefined) {
    if (typeof raw.badge !== 'string' || !badges.has(raw.badge)) {
      throw new Error(`${label}成员徽章无效`);
    }
    member.badge = raw.badge as Member['badge'];
  }
  for (const field of ['mutual', 'zero', 'restricted'] as const) {
    if (raw[field] === undefined) continue;
    if (field === 'mutual') {
      if (raw[field] !== null && typeof raw[field] !== 'boolean') {
        throw new Error(`${label}成员关系状态无效`);
      }
      member.mutual = raw[field] as boolean | null;
    } else {
      if (typeof raw[field] !== 'boolean') throw new Error(`${label}成员状态无效`);
      member[field] = raw[field];
    }
  }
  return member;
}

function sanitizeSnapshot(raw: unknown, label: string): Snapshot {
  if (!isPlainObject(raw)) throw new Error(`${label}必须是快照对象`);
  const value = raw as unknown as Snapshot;
  if (!validSnapshot(value)) throw new Error(`${label}不是完整有效的快照`);
  const snapshot: Snapshot = {
    at: value.at,
    followers: value.followers.map(row => sanitizeMember(row, label)),
    following: value.following.map(row => sanitizeMember(row, label)),
  };
  if (value.reportedFollowers !== undefined) snapshot.reportedFollowers = value.reportedFollowers;
  if (value.reportedFollowing !== undefined) snapshot.reportedFollowing = value.reportedFollowing;
  return snapshot;
}

function validateRelations(raw: unknown, label: string): Snapshot[] {
  if (!Array.isArray(raw) || raw.length > 2) {
    throw new Error(`${label}必须是有效的快照列表`);
  }
  return raw.map(row => sanitizeSnapshot(row, label));
}

function sanitizeSummary(raw: unknown, label: string): ScanSummary {
  if (!isPlainObject(raw)) throw new Error(`${label}包含无效摘要`);
  const value = raw as unknown as ScanSummary;
  if (!validSummary(value)) throw new Error(`${label}包含无效摘要`);
  const changes = value.changes;
  return {
    at: value.at,
    followersTotal: value.followersTotal,
    followingTotal: value.followingTotal,
    followersRead: value.followersRead,
    followingRead: value.followingRead,
    mutual: value.mutual,
    unfollowedMe: value.unfollowedMe,
    nonFollowback: value.nonFollowback,
    notFollowedBack: value.notFollowedBack,
    abnormal: value.abnormal,
    hasBaseline: value.hasBaseline === true,
    changes: {
      newFollowers: changes.newFollowers,
      lostFollowers: changes.lostFollowers,
      newFollowing: changes.newFollowing,
      removedFollowing: changes.removedFollowing,
      newMutual: changes.newMutual,
      lostMutual: changes.lostMutual,
    },
  };
}

function validateHistory(raw: unknown, label: string): ScanSummary[] {
  if (!Array.isArray(raw) || raw.length > 60) {
    throw new Error(`${label}必须是有效的摘要列表`);
  }
  return raw.map(row => sanitizeSummary(row, label));
}

function validateMutual(raw: unknown, label: string): MutualBaseline {
  const ids = (input: unknown): string[] => {
    if (!Array.isArray(input) || input.length > listLimit ||
        !input.every(id => typeof id === 'string' && safeIdPattern.test(id))) {
      throw new Error(`${label}包含无效编号`);
    }
    return [...new Set(input)];
  };
  if (Array.isArray(raw)) {
    const normalized = ids(raw);
    return { at: 0, ids: normalized, established: normalized.length > 0 };
  }
  if (!isPlainObject(raw) ||
      typeof raw.at !== 'number' || !Number.isSafeInteger(raw.at) || raw.at < 0 ||
      (raw.established !== undefined && typeof raw.established !== 'boolean')) {
    throw new Error(`${label}格式无效`);
  }
  const normalized = validMutualBaseline(raw);
  if (!normalized) throw new Error(`${label}格式无效`);
  const checked = ids(raw.ids);
  return {
    at: raw.at,
    ids: checked,
    established: raw.established === true,
  };
}

function sanitizeRelationMeta(raw: unknown, label: string): RelationMeta {
  if (!isPlainObject(raw) ||
      typeof raw.handle !== 'string' || !handlePattern.test(raw.handle) ||
      raw.handle !== raw.handle.toLowerCase()) {
    throw new Error(`${label}包含无效记录`);
  }
  const row: RelationMeta = { handle: raw.handle };
  if (raw.id !== undefined) {
    if (typeof raw.id !== 'string' || !safeIdPattern.test(raw.id)) {
      throw new Error(`${label}包含无效编号`);
    }
    row.id = raw.id;
  }
  for (const field of ['white', 'ignored'] as const) {
    if (raw[field] === undefined) continue;
    if (typeof raw[field] !== 'boolean') throw new Error(`${label}标记无效`);
    if (raw[field] === true) row[field] = true;
  }
  if (raw.note !== undefined) {
    if (typeof raw.note !== 'string') throw new Error(`${label}备注无效`);
    const note = raw.note.trim().slice(0, NOTE_LIMIT);
    if (note) row.note = note;
  }
  if (raw.updatedAt !== undefined) {
    const updatedAt = safeNonNegativeNumber(raw.updatedAt);
    if (updatedAt === undefined) throw new Error(`${label}更新时间无效`);
    row.updatedAt = updatedAt;
  }
  if (!row.white && !row.ignored && !row.note) throw new Error(`${label}为空记录`);
  return row;
}

function validateMeta(raw: unknown, label: string): MetaMap {
  assertPlainObject(raw, label);
  const result: MetaMap = {};
  for (const [key, value] of Object.entries(raw)) {
    assertSafeKey(key, label);
    result[key] = sanitizeRelationMeta(value, label);
  }
  return result;
}

function sanitizePerson(raw: unknown, label: string): Person {
  if (!isPlainObject(raw) ||
      typeof raw.handle !== 'string' || !handlePattern.test(raw.handle) ||
      raw.handle !== raw.handle.toLowerCase() ||
      typeof raw.name !== 'string' || raw.name.length > 500 ||
      typeof raw.badge !== 'string' || !badges.has(raw.badge) ||
      (raw.mutual !== null && typeof raw.mutual !== 'boolean') ||
      typeof raw.discovered !== 'number' || !Number.isFinite(raw.discovered) ||
      raw.discovered < 0 ||
      (raw.followed !== null && safeNonNegativeNumber(raw.followed) === undefined) ||
      typeof raw.read !== 'boolean') {
    throw new Error(`${label}包含无效用户资料`);
  }
  const person: Person = {
    handle: raw.handle,
    name: raw.name,
    badge: raw.badge as Person['badge'],
    mutual: raw.mutual,
    discovered: raw.discovered,
    followed: raw.followed as number | null,
    read: raw.read,
  };
  if (raw.id !== undefined) {
    if (typeof raw.id !== 'string' || !safeIdPattern.test(raw.id)) {
      throw new Error(`${label}包含无效用户编号`);
    }
    person.id = raw.id;
  }
  if (raw.avatar !== undefined) {
    if (typeof raw.avatar !== 'string' || raw.avatar.length > 1000) {
      throw new Error(`${label}包含无效头像`);
    }
    person.avatar = raw.avatar;
  }
  return person;
}

function validatePeople(raw: unknown, label: string): Person[] {
  if (!Array.isArray(raw) || raw.length > listLimit) {
    throw new Error(`${label}必须是有效的用户列表`);
  }
  const rows = raw.map(row => sanitizePerson(row, label));
  return mergePeople(rows, [], 0, Number.POSITIVE_INFINITY);
}

function sanitizeObservation(raw: unknown, label: string): JsonObject {
  if (!isPlainObject(raw) ||
      typeof raw.postId !== 'string' || !/^\d{1,20}$/.test(raw.postId) ||
      typeof raw.authorId !== 'string' || raw.authorId.length < 1 || raw.authorId.length > 100 ||
      typeof raw.username !== 'string' || !/^[a-z0-9_]{1,15}$/i.test(raw.username) ||
      typeof raw.verifiedType !== 'string' || !verifiedTypes.has(raw.verifiedType) ||
      !(raw.followers === null || safeNonNegativeNumber(raw.followers) !== undefined) ||
      !validTimestampString(raw.createdAt) ||
      !validTimestampString(raw.sampledAt) ||
      typeof raw.source !== 'string' || raw.source.length < 1 || raw.source.length > 64 ||
      safeNonNegativeNumber(raw.views) === undefined ||
      !(raw.likes === null || safeNonNegativeNumber(raw.likes) !== undefined) ||
      !(raw.replies === null || safeNonNegativeNumber(raw.replies) !== undefined) ||
      !(raw.retweets === null || safeNonNegativeNumber(raw.retweets) !== undefined) ||
      typeof raw.replyTotal !== 'number' || !Number.isSafeInteger(raw.replyTotal) || raw.replyTotal < 0 ||
      typeof raw.repliesRead !== 'number' || !Number.isSafeInteger(raw.repliesRead) || raw.repliesRead < 0 ||
      typeof raw.duplicateRender !== 'boolean') {
    throw new Error(`${label}包含无效帖子记录`);
  }
  const row: JsonObject = {
    postId: raw.postId,
    authorId: raw.authorId,
    username: raw.username,
    verifiedType: raw.verifiedType,
    followers: raw.followers,
    createdAt: raw.createdAt,
    sampledAt: raw.sampledAt,
    source: raw.source,
    views: raw.views,
    likes: raw.likes,
    replies: raw.replies,
    retweets: raw.retweets,
    replyTotal: raw.replyTotal,
    repliesRead: raw.repliesRead,
    duplicateRender: raw.duplicateRender,
  };
  for (const field of ['excerpt', 'avatar'] as const) {
    if (raw[field] === undefined) continue;
    if (typeof raw[field] !== 'string' || raw[field].length > 1000) {
      throw new Error(`${label}帖子文本或头像无效`);
    }
    row[field] = raw[field];
  }
  if (raw.text !== undefined || raw.textKind !== undefined) {
    if (typeof raw.textKind !== 'string' || !tweetTextKinds.has(raw.textKind)) {
      throw new Error(`${label}帖子全文状态无效`);
    }
    if (raw.textKind === 'unavailable') {
      if (raw.text !== undefined || raw.excerpt !== undefined) {
        throw new Error(`${label}帖子全文状态无效`);
      }
    } else if (typeof raw.text !== 'string' || raw.text.length < 1 || raw.text.length > TWEET_TEXT_LIMIT) {
      throw new Error(`${label}帖子全文无效`);
    }
    row.textKind = raw.textKind;
    if (raw.text !== undefined) row.text = raw.text;
  }
  if (raw.language !== undefined) {
    if (typeof raw.language !== 'string' || raw.language.length > 32 ||
        !/^[A-Za-z0-9_-]+$/.test(raw.language)) {
      throw new Error(`${label}帖子语言无效`);
    }
    row.language = raw.language;
  }
  if (raw.links !== undefined) {
    if (!Array.isArray(raw.links) || raw.links.length > 20 ||
        !raw.links.every(link =>
          typeof link === 'string' && link.length <= 2048 && /^https?:\/\//i.test(link))) {
      throw new Error(`${label}帖子链接无效`);
    }
    row.links = [...raw.links] as string[];
  }
  if (raw.mediaAlt !== undefined) {
    if (!Array.isArray(raw.mediaAlt) || raw.mediaAlt.length > 20 ||
        !raw.mediaAlt.every(alt =>
          typeof alt === 'string' && alt.length > 0 && alt.length <= 1000)) {
      throw new Error(`${label}帖子媒体说明无效`);
    }
    row.mediaAlt = [...raw.mediaAlt] as string[];
  }
  for (const field of ['hasMedia', 'isReply', 'isQuote', 'isRepost'] as const) {
    if (raw[field] === undefined) continue;
    if (typeof raw[field] !== 'boolean') throw new Error(`${label}帖子标记无效`);
    row[field] = raw[field];
  }
  if (raw.quoteId !== undefined) {
    if (typeof raw.quoteId !== 'string' || !/^\d{1,20}$/.test(raw.quoteId)) {
      throw new Error(`${label}引用帖子编号无效`);
    }
    row.quoteId = raw.quoteId;
  }
  for (const field of ['updatedAt', 'followersAt'] as const) {
    if (raw[field] === undefined) continue;
    if (!validTimestampString(raw[field])) throw new Error(`${label}帖子更新时间无效`);
    row[field] = raw[field];
  }
  if (raw.deep !== undefined) {
    if (typeof raw.deep !== 'boolean') throw new Error(`${label}帖子深度状态无效`);
    row.deep = raw.deep;
  }
  if (raw.parentId !== undefined) {
    if (typeof raw.parentId !== 'string' || !/^\d{1,20}$/.test(raw.parentId)) {
      throw new Error(`${label}帖子父编号无效`);
    }
    row.parentId = raw.parentId;
  }
  if (raw.seenAt !== undefined) {
    if (raw.seenAt !== null && !validTimestampString(raw.seenAt)) {
      throw new Error(`${label}帖子浏览时间无效`);
    }
    row.seenAt = raw.seenAt;
  }
  if (raw.reach !== undefined) {
    assertPlainObject(raw.reach, `${label}触达层级`);
    const reach: Record<string, number> = {};
    for (const [key, value] of Object.entries(raw.reach)) {
      assertSafeKey(key, `${label}触达层级`);
      const number = raw.reach[key];
      if (safeNonNegativeNumber(number) === undefined) {
        throw new Error(`${label}触达层级无效`);
      }
      reach[key] = number as number;
    }
    row.reach = reach;
  }
  return row;
}

function validateObservations(raw: unknown, label: string): JsonObject[] {
  if (!Array.isArray(raw)) throw new Error(`${label}必须是帖子列表`);
  return raw.map(row => sanitizeObservation(row, label));
}

function validateTotal(raw: unknown, label: string): JsonObject {
  if (!isPlainObject(raw) ||
      typeof raw.count !== 'number' || !Number.isSafeInteger(raw.count) || raw.count < 0 ||
      typeof raw.approx !== 'boolean' ||
      typeof raw.at !== 'number' || !Number.isSafeInteger(raw.at) || raw.at <= 0) {
    throw new Error(`${label}格式无效`);
  }
  return { count: raw.count, approx: raw.approx, at: raw.at };
}

function validateTrends(raw: unknown, label: string): JsonObject {
  if (!isPlainObject(raw) || !Array.isArray(raw.items) ||
      raw.items.length > 500 ||
      !raw.items.every(item => typeof item === 'string' && item.length <= 500) ||
      typeof raw.at !== 'number' || !Number.isSafeInteger(raw.at) || raw.at <= 0) {
    throw new Error(`${label}格式无效`);
  }
  return { items: raw.items.slice(), at: raw.at };
}

function sanitizeInteractionEvent(raw: unknown, label: string): InteractionEvent {
  if (!validInteractionEvent(raw)) throw new Error(`${label}包含无效互动事件`);
  const event: InteractionEvent = {
    tweetId: raw.tweetId,
    kind: raw.kind,
    direction: raw.direction,
    authorId: raw.authorId,
    authorHandle: raw.authorHandle,
    targetHandle: raw.targetHandle,
  };
  if (raw.createdAt !== undefined) event.createdAt = raw.createdAt;
  if (raw.targetId !== undefined) event.targetId = raw.targetId;
  for (const field of ['authorName', 'targetName', 'text'] as const) {
    if (raw[field] !== undefined) event[field] = raw[field];
  }
  for (const field of ['authorAvatar', 'targetAvatar'] as const) {
    if (raw[field] !== undefined) event[field] = raw[field];
  }
  for (const field of ['authorBadge', 'targetBadge'] as const) {
    if (raw[field] !== undefined) event[field] = raw[field];
  }
  return event;
}

function validateInteractions(raw: unknown, label: string): InteractionStore {
  if (!isPlainObject(raw) ||
      typeof raw.at !== 'number' || !Number.isSafeInteger(raw.at) || raw.at < 0 ||
      !Array.isArray(raw.events) || raw.events.length > INTERACTION_LIMIT ||
      (raw.complete !== undefined && typeof raw.complete !== 'boolean') ||
      (raw.error !== undefined &&
        (typeof raw.error !== 'string' || raw.error.length < 1 || raw.error.length > 160))) {
    throw new Error(`${label}格式无效`);
  }
  const store: InteractionStore = {
    at: raw.at,
    events: raw.events.map(row => sanitizeInteractionEvent(row, label)),
  };
  if (raw.complete !== undefined) store.complete = raw.complete;
  if (typeof raw.error === 'string') store.error = raw.error;
  return store;
}

function sanitizeTimelineEvent(raw: unknown, scanAt: number, label: string): JsonObject {
  if (!isPlainObject(raw) ||
      raw.at !== scanAt ||
      typeof raw.kind !== 'string' || !timelineKinds.has(raw.kind) ||
      typeof raw.id !== 'string' || !safeIdPattern.test(raw.id) ||
      typeof raw.handle !== 'string' || !handlePattern.test(raw.handle)) {
    throw new Error(`${label}包含无效时间线事件`);
  }
  const event: JsonObject = {
    at: raw.at,
    kind: raw.kind,
    id: raw.id,
    handle: raw.handle,
  };
  if (raw.name !== undefined) {
    if (typeof raw.name !== 'string' || raw.name.length > 100) {
      throw new Error(`${label}时间线名称无效`);
    }
    event.name = raw.name;
  }
  if (raw.avatar !== undefined) {
    if (typeof raw.avatar !== 'string' || raw.avatar.length > 1000) {
      throw new Error(`${label}时间线头像无效`);
    }
    event.avatar = raw.avatar;
  }
  if (raw.badge !== undefined) {
    if (typeof raw.badge !== 'string' || !badges.has(raw.badge)) {
      throw new Error(`${label}时间线徽章无效`);
    }
    event.badge = raw.badge;
  }
  return event;
}

function validateTimeline(raw: unknown, label: string): JsonObject[] {
  if (!Array.isArray(raw) || raw.length > 120) throw new Error(`${label}格式无效`);
  let total = 0;
  const scans = raw.map(row => {
    if (!isPlainObject(row) ||
        typeof row.at !== 'number' || !Number.isSafeInteger(row.at) || row.at <= 0 ||
        typeof row.hasBaseline !== 'boolean' ||
        !Array.isArray(row.events) || row.events.length > 3000) {
      throw new Error(`${label}包含无效时间线扫描`);
    }
    const scanAt = row.at;
    total += row.events.length;
    if (total > 3000) throw new Error(`${label}时间线事件超过上限`);
    return {
      at: scanAt,
      hasBaseline: row.hasBaseline,
      events: row.events.map(event => sanitizeTimelineEvent(event, scanAt, label)),
    };
  });
  return scans;
}

function validateSettings(raw: unknown, label: string): JsonObject {
  assertPlainObject(raw, label);
  return preferences(raw) as unknown as JsonObject;
}

function validateChecks(raw: unknown, label: string): CompactCheckReport[] {
  if (!Array.isArray(raw) || raw.length > 100) throw new Error(`${label}格式无效`);
  const reports = raw.map(item => validCompactCheckReport(item));
  if (reports.some(item => !item)) throw new Error(`${label}包含无效检测报告`);
  return reports as CompactCheckReport[];
}

function validateManagedRecord(key: string, raw: unknown): unknown {
  const info = keyInfo(key);
  if (!info) throw new Error(`备份包含未知或不允许的存储键：${key}`);
  const label = `存储项 ${key}`;
  if (info.kind === 'settings') return validateSettings(raw, label);
  if (info.kind === 'observations') return validateObservations(raw, label);
  switch (info.prefix) {
    case 'relations':
    case 'partial': return validateRelations(raw, label);
    case 'history': return validateHistory(raw, label);
    case 'mutual': return validateMutual(raw, label);
    case 'meta': return validateMeta(raw, label);
    case 'interactions': return validateInteractions(raw, label);
    case 'timeline': return validateTimeline(raw, label);
    case 'people': return validatePeople(raw, label);
    case 'total': return validateTotal(raw, label);
    case 'posts': return validateObservations(raw, label);
    case 'trends': return validateTrends(raw, label);
    case 'checks': return validateChecks(raw, label);
  }
}

function validateManagedRecords(raw: unknown, label: string): ExistingRecordMap {
  assertPlainObject(raw, label);
  const result: ExistingRecordMap = {};
  for (const [key, value] of Object.entries(raw)) {
    assertSafeKey(key, label);
    result[key] = validateManagedRecord(key, value);
  }
  return result;
}

export function validateBeyondVBackup(input: unknown): BeyondVBackup {
  const raw = parseInput(input);
  assertPlainObject(raw, 'BeyondV 备份');
  for (const key of Object.keys(raw)) {
    if (!['schema', 'version', 'exportedAt', 'records'].includes(key)) {
      throw new Error(`BeyondV 备份包含未知顶层字段：${key}`);
    }
  }
  if (raw.schema !== BEYONDV_BACKUP_SCHEMA) throw new Error('不是 BeyondV 备份文件');
  if (raw.version !== BEYONDV_BACKUP_VERSION) throw new Error('BeyondV 备份版本不受支持');
  if (!validTimestampString(raw.exportedAt)) throw new Error('BeyondV 备份导出时间无效');
  return {
    schema: BEYONDV_BACKUP_SCHEMA,
    version: BEYONDV_BACKUP_VERSION,
    exportedAt: raw.exportedAt,
    records: validateManagedRecords(raw.records, 'BeyondV 备份数据'),
  };
}

export function exportBeyondVBackup(
  records: ExistingRecordMap,
  now: number = Date.now(),
): BeyondVBackup {
  assertPlainObject(records, '本地存储记录');
  if (typeof now !== 'number' || !Number.isFinite(now) || Number.isNaN(new Date(now).getTime())) {
    throw new Error('导出时间无效');
  }
  const exported: ExistingRecordMap = {};
  for (const [key, value] of Object.entries(records)) {
    if (!isManagedStorageKey(key)) continue;
    exported[key] = validateManagedRecord(key, value);
  }
  return {
    schema: BEYONDV_BACKUP_SCHEMA,
    version: BEYONDV_BACKUP_VERSION,
    exportedAt: new Date(now).toISOString(),
    records: exported,
  };
}

function mergeSnapshots(
  incoming: Snapshot[],
  existing: Snapshot[] | undefined,
  limit: number,
): Snapshot[] {
  const byTime = new Map<number, Snapshot>();
  for (const row of [...(existing ?? []), ...incoming]) byTime.set(row.at, row);
  return [...byTime.values()]
    .sort((first, second) => second.at - first.at)
    .slice(0, limit);
}

function mergeSummaries(incoming: ScanSummary[], existing: ScanSummary[] | undefined) {
  const byTime = new Map<number, ScanSummary>();
  for (const row of [...(existing ?? []), ...incoming]) byTime.set(row.at, row);
  return [...byTime.values()]
    .sort((first, second) => second.at - first.at)
    .slice(0, 60);
}

function mergeMutual(
  incoming: MutualBaseline,
  existing: MutualBaseline | undefined,
): MutualBaseline {
  const ids = [...new Set([...(existing?.ids ?? []), ...incoming.ids])].slice(0, listLimit);
  return {
    at: Math.max(existing?.at ?? 0, incoming.at),
    ids,
    established: existing?.established === true || incoming.established === true,
  };
}

function mergePeopleRows(incoming: Person[], existing: Person[] | undefined): Person[] {
  // Reuse the same identity rules as normal scans so imports cannot leave two
  // rows for one numeric account after a rename or handle reuse.
  return mergePeople(
    [...(existing ?? []), ...incoming],
    [],
    0,
    Number.POSITIVE_INFINITY,
  );
}

function mergeMetaRows(incoming: MetaMap, rawExisting: unknown): MetaMap {
  const existing = metaMap(rawExisting);
  const result: MetaMap = {};
  for (const [key, row] of Object.entries(existing)) result[key] = { ...row };
  const byId = new Map<string, string>();
  for (const [key, row] of Object.entries(result)) {
    if (row.id) byId.set(row.id, key);
  }
  for (const [incomingKey, incomingRaw] of Object.entries(incoming)) {
    const incoming = { ...incomingRaw };
    let targetKey = incoming.id ? `id:${incoming.id}` : incomingKey;
    let existingKey: string | undefined;
    if (incoming.id) {
      existingKey = byId.get(incoming.id);
      if (!existingKey) {
        const sameHandle = Object.entries(result)
          .filter(([, row]) => !row.id && row.handle === incoming.handle);
        const otherId = Object.values(result)
          .some(row => !!row.id && row.id !== incoming.id && row.handle === incoming.handle);
        if (sameHandle.length === 1 && !otherId) existingKey = sameHandle[0]![0];
      }
    } else if (Object.hasOwn(result, incomingKey)) {
      existingKey = incomingKey;
    }
    const previous = existingKey ? result[existingKey] : undefined;
    if (existingKey && existingKey !== targetKey) delete result[existingKey];

    const existingTime = previous?.updatedAt;
    const incomingTime = incoming.updatedAt;
    const hasTimestamp = existingTime !== undefined || incomingTime !== undefined;
    const incomingNewer = incomingTime !== undefined &&
      (existingTime === undefined || incomingTime >= existingTime);
    const note = !hasTimestamp
      ? (incoming.note ?? previous?.note)
      : incomingNewer
        ? incoming.note
        : previous?.note;
    const updatedAt = Math.max(existingTime ?? -1, incomingTime ?? -1);
    const white = previous?.white === true || incoming.white === true;
    const ignored = previous?.ignored === true || incoming.ignored === true;
    const handle = !hasTimestamp || incomingNewer
      ? incoming.handle
      : (previous?.handle || incoming.handle);
    const merged: RelationMeta = {
      handle,
      ...(incoming.id ? { id: incoming.id } : previous?.id ? { id: previous.id } : {}),
      ...(white ? { white: true } : {}),
      ...(ignored ? { ignored: true } : {}),
      ...(note ? { note } : {}),
      ...(updatedAt >= 0 ? { updatedAt } : {}),
    };
    result[targetKey] = merged;
    if (merged.id) byId.set(merged.id, targetKey);
  }
  return result;
}

function mergeInteractions(
  incoming: InteractionStore,
  existing: InteractionStore | undefined,
): InteractionStore {
  const events = new Map<string, InteractionEvent>();
  for (const event of existing?.events ?? []) events.set(interactionEventKey(event), event);
  for (const event of incoming.events) events.set(interactionEventKey(event), event);
  const newest = !existing || incoming.at >= existing.at ? incoming : existing;
  const at = Math.max(existing?.at ?? 0, incoming.at);
  const complete = newest.complete === true;
  const error = newest.error;
  return {
    at,
    events: [...events.values()]
      .sort((first, second) =>
        (second.createdAt ?? 0) - (first.createdAt ?? 0) ||
        interactionEventKey(first).localeCompare(interactionEventKey(second)))
      .slice(0, INTERACTION_LIMIT),
    ...(newest.complete !== undefined ? { complete } : {}),
    ...(error ? { error } : {}),
  };
}

function mergeTimeline(incoming: JsonObject[], existing: unknown): JsonObject[] {
  let prior: JsonObject[] = [];
  try {
    prior = validateTimeline(existing, '已有时间线');
  } catch {
    prior = [];
  }
  const byTime = new Map<number, JsonObject>();
  for (const scan of [...prior, ...incoming]) byTime.set(scan.at as number, scan);
  const scans = [...byTime.values()]
    .sort((first, second) => (second.at as number) - (first.at as number))
    .slice(0, 120);
  let remaining = 3000;
  return scans.flatMap(scan => {
    if (remaining <= 0) return [];
    const events = (scan.events as JsonObject[]).slice(0, remaining);
    remaining -= events.length;
    return [{ ...scan, events }];
  });
}

function observationKey(row: JsonObject) {
  return [row.postId, row.authorId, row.sampledAt, row.source].join('\u0000');
}

function observationText(row: JsonObject): {
  excerpt?: string;
  text?: string;
  textKind?: 'full' | 'excerpt' | 'unavailable';
} {
  const textKind = row.textKind === 'full' || row.textKind === 'excerpt' || row.textKind === 'unavailable'
    ? row.textKind
    : undefined;
  return {
    ...(typeof row.excerpt === 'string' ? { excerpt: row.excerpt } : {}),
    ...(typeof row.text === 'string' ? { text: row.text } : {}),
    ...(textKind ? { textKind } : {}),
  };
}

function mergeObservations(incoming: JsonObject[], existing: unknown): JsonObject[] {
  let prior: JsonObject[] = [];
  try {
    prior = validateObservations(existing, '已有帖子');
  } catch {
    prior = [];
  }
  const rows = new Map<string, JsonObject>();
  for (const row of [...prior, ...incoming]) {
    const key = observationKey(row);
    const previous = rows.get(key);
    if (!previous) {
      rows.set(key, row);
      continue;
    }
    const next = { ...previous, ...row };
    if (previous.followers !== null && row.followers === null) {
      next.followers = previous.followers;
      if (previous.followersAt !== undefined) next.followersAt = previous.followersAt;
      else delete next.followersAt;
    }
    const text = mergeTweetText(observationText(previous), observationText(row));
    delete next.excerpt;
    delete next.text;
    delete next.textKind;
    if (text.excerpt !== undefined) next.excerpt = text.excerpt;
    if (text.text !== undefined) next.text = text.text;
    if (text.textKind !== undefined) next.textKind = text.textKind;
    if (next.language === undefined && previous.language !== undefined) next.language = previous.language;
    if (next.links === undefined && previous.links !== undefined) next.links = previous.links;
    if (next.mediaAlt === undefined && previous.mediaAlt !== undefined) next.mediaAlt = previous.mediaAlt;
    if (next.hasMedia === undefined && previous.hasMedia !== undefined) next.hasMedia = previous.hasMedia;
    if (next.quoteId === undefined && previous.quoteId !== undefined) next.quoteId = previous.quoteId;
    if (next.isReply === undefined && previous.isReply !== undefined) next.isReply = previous.isReply;
    if (next.isQuote === undefined && previous.isQuote !== undefined) next.isQuote = previous.isQuote;
    if (next.isRepost === undefined && previous.isRepost !== undefined) next.isRepost = previous.isRepost;
    rows.set(key, next);
  }
  return [...rows.values()].sort((first, second) =>
    String(first.sampledAt).localeCompare(String(second.sampledAt)));
}

function mergeRecord(key: string, incoming: unknown, rawExisting: unknown): unknown {
  const info = keyInfo(key)!;
  if (info.kind === 'settings') {
    let current: JsonObject = {};
    try {
      current = validateSettings(rawExisting, '已有设置');
    } catch {
      current = {};
    }
    return preferences({
      ...current,
      ...(incoming as JsonObject),
    }) as unknown as JsonObject;
  }
  if (info.kind === 'observations') {
    return mergeObservations(incoming as JsonObject[], rawExisting);
  }
  try {
    switch (info.prefix) {
      case 'relations':
        return mergeSnapshots(
          incoming as Snapshot[],
          rawExisting === undefined ? undefined : validateRelations(rawExisting, '已有关系'),
          2,
        );
      case 'partial':
        return mergeSnapshots(
          incoming as Snapshot[],
          rawExisting === undefined ? undefined : validateRelations(rawExisting, '已有部分关系'),
          2,
        );
      case 'history':
        return mergeSummaries(
          incoming as ScanSummary[],
          rawExisting === undefined ? undefined : validateHistory(rawExisting, '已有历史'),
        );
      case 'mutual':
        return mergeMutual(
          incoming as MutualBaseline,
          rawExisting === undefined ? undefined : validateMutual(rawExisting, '已有互关基线'),
        );
      case 'meta':
        return mergeMetaRows(incoming as MetaMap, rawExisting);
      case 'interactions':
        return mergeInteractions(
          incoming as InteractionStore,
          rawExisting === undefined ? undefined : validateInteractions(rawExisting, '已有互动'),
        );
      case 'timeline':
        return mergeTimeline(incoming as JsonObject[], rawExisting);
      case 'people':
        return mergePeopleRows(
          incoming as Person[],
          rawExisting === undefined ? undefined : validatePeople(rawExisting, '已有用户'),
        );
      case 'total': {
        if (rawExisting === undefined) return incoming;
        try {
          const current = validateTotal(rawExisting, '已有总数') as { at: number };
          return (incoming as { at: number }).at >= current.at ? incoming : current;
        } catch {
          return incoming;
        }
      }
      case 'trends': {
        if (rawExisting === undefined) return incoming;
        try {
          const current = validateTrends(rawExisting, '已有趋势') as { at: number };
          return (incoming as { at: number }).at >= current.at ? incoming : current;
        } catch {
          return incoming;
        }
      }
      case 'posts':
        return mergeObservations(incoming as JsonObject[], rawExisting);
      case 'checks': {
        if (rawExisting === undefined) return incoming;
        try {
          return mergeCompactCheckReports(
            incoming as CompactCheckReport[],
            validateChecks(rawExisting, '已有检测报告'),
          );
        } catch {
          return incoming;
        }
      }
    }
  } catch {
    return incoming;
  }
}

export function mergeImportedData(
  imported: ExistingRecordMap,
  existing: ExistingRecordMap = {},
  mode: BackupImportMode = 'merge',
): ImportedDataPlan {
  if (mode !== 'merge' && mode !== 'replace') throw new Error('导入模式无效');
  assertPlainObject(existing, '已有本地存储');
  const sanitized = validateManagedRecords(imported, '待导入数据');
  if (mode === 'replace') {
    const remove = Object.keys(existing).filter(
      key => isManagedStorageKey(key) && !Object.hasOwn(sanitized, key),
    );
    return { data: sanitized, remove };
  }
  const data: ExistingRecordMap = {};
  for (const [key, value] of Object.entries(sanitized)) {
    data[key] = mergeRecord(key, value, existing[key]);
  }
  return { data, remove: [] };
}

function summarizeRecords(records: ExistingRecordMap, mode: BackupImportMode): BackupSummary {
  const accounts = new Set<string>();
  let snapshots = 0;
  let mutualIds = 0;
  for (const [key, value] of Object.entries(records)) {
    const info = keyInfo(key);
    if (!info) continue;
    if (info.kind === 'account') {
      accounts.add(info.account);
      if (info.prefix === 'relations' || info.prefix === 'partial') {
        snapshots += (value as Snapshot[]).length;
      }
      if (info.prefix === 'mutual') mutualIds += (value as MutualBaseline).ids.length;
    }
  }
  return {
    accounts: accounts.size,
    records: Object.keys(records).length,
    snapshots,
    mutualIds,
    skipped: 0,
    excludedAccounts: 0,
    mode,
  };
}

export function restoreBeyondVBackup(
  input: unknown,
  existing: ExistingRecordMap = {},
  options: { mode?: BackupImportMode } = {},
): BeyondVBackupResult {
  const backup = validateBeyondVBackup(input);
  const mode = options.mode ?? 'merge';
  const plan = mergeImportedData(backup.records, existing, mode);
  return {
    kind: 'beyondv',
    mode,
    backup,
    ...plan,
    summary: summarizeRecords(backup.records, mode),
  };
}

export function parseBeyondVBackup(
  input: unknown,
  existing: ExistingRecordMap = {},
  options: { mode?: BackupImportMode } = {},
): BeyondVBackupResult {
  return restoreBeyondVBackup(input, existing, options);
}

type ReferenceUser = {
  id: string;
  handle: string;
  name: string;
  avatar?: string;
  badge: Person['badge'];
  mutual: boolean | null;
  discovered: number;
};

type ReferenceSnapshot = {
  id: string;
  at: number;
  followingIds: string[];
  followerIds: string[];
  mutualIds: string[];
  order: number;
};

function cleanReferenceHandle(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replace(/^@/, '').toLowerCase();
  return handlePattern.test(normalized) ? normalized : null;
}

function referenceBadge(raw: JsonObject): Person['badge'] {
  if (raw.blue === true) return 'blue';
  if (raw.verifiedType === 'business' || raw.verifiedType === 'government') return 'other';
  return 'none';
}

function uniqueIds(raw: unknown): string[] | null {
  if (!Array.isArray(raw) || raw.length > listLimit) return null;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== 'string' || !safeIdPattern.test(value)) return null;
    if (!seen.has(value)) {
      seen.add(value);
      ids.push(value);
    }
  }
  return ids;
}

function referenceSnapshotFrom(raw: unknown, order: number): ReferenceSnapshot | null {
  if (!isPlainObject(raw) ||
      raw.complete !== true ||
      typeof raw.id !== 'string' || !referenceSnapshotId.test(raw.id) ||
      typeof raw.at !== 'number' || !Number.isSafeInteger(raw.at) || raw.at <= 0) {
    return null;
  }
  const followingIds = uniqueIds(raw.followingIds);
  const followerIds = uniqueIds(raw.followerIds);
  const declaredMutualIds = uniqueIds(raw.mutualIds);
  if (!followingIds || !followerIds || !declaredMutualIds) return null;
  const followers = new Set(followerIds);
  // A mutual relationship is defined only by the intersection of both complete
  // lists. Never trust a separate mutualIds field to create history.
  const mutualIds = followingIds.filter(id => followers.has(id));
  return {
    id: raw.id,
    at: raw.at,
    followingIds,
    followerIds,
    mutualIds,
    order,
  };
}

function referenceNote(raw: unknown): string | null {
  if (typeof raw === 'string') {
    const note = raw.trim().slice(0, NOTE_LIMIT);
    return note || null;
  }
  if (!isPlainObject(raw)) return null;
  const note = typeof raw.note === 'string' ? raw.note.trim() : '';
  const tags = Array.isArray(raw.tags)
    ? raw.tags
      .filter((tag): tag is string => typeof tag === 'string')
      .map(tag => tag.trim())
      .filter(Boolean)
    : [];
  const combined = [note, tags.length ? `标签：${tags.join('、')}` : '']
    .filter(Boolean)
    .join('\n')
    .slice(0, NOTE_LIMIT);
  return combined || null;
}

function referenceMember(
  id: string,
  profile: ReferenceUser,
  mutual: boolean,
): Member {
  return {
    id,
    handle: profile.handle,
    name: profile.name,
    ...(profile.avatar ? { avatar: profile.avatar } : {}),
    badge: profile.badge,
    mutual,
  };
}

function referencePerson(profile: ReferenceUser): Person {
  return {
    id: profile.id,
    handle: profile.handle,
    name: profile.name,
    ...(profile.avatar ? { avatar: profile.avatar } : {}),
    badge: profile.badge,
    mutual: profile.mutual,
    discovered: profile.discovered,
    followed: null,
    read: true,
  };
}

export function convertReferenceBackup(
  rawInput: unknown,
  currentHandleInput: string,
  existing: ExistingRecordMap = {},
  options: ReferenceImportOptions = {},
): ReferenceConversionResult {
  const raw = parseInput(rawInput);
  assertPlainObject(raw, '参考插件备份');
  if (raw.version !== 1) throw new Error('参考插件备份版本不受支持');
  assertPlainObject(raw.accounts, '参考插件 accounts');
  for (const [key, account] of Object.entries(raw.accounts)) {
    if (unsafeKeys.has(key) || !isPlainObject(account)) {
      throw new Error('参考插件 accounts 含无效账号条目');
    }
  }

  const currentHandle = cleanReferenceHandle(currentHandleInput);
  if (!currentHandle) throw new Error('当前账号 handle 无效');
  const currentViewerId = typeof options.viewerId === 'string' && safeIdPattern.test(options.viewerId)
    ? options.viewerId
    : '';
  const exportedAtMs = typeof raw.exportedAt === 'string' && validTimestampString(raw.exportedAt)
    ? Date.parse(raw.exportedAt)
    : undefined;
  const accountEntries = Object.entries(raw.accounts).map(([key, value]) => {
    const account = value as JsonObject;
    const viewerId = typeof account.viewerId === 'string' ? account.viewerId : key;
    return {
      key,
      account,
      viewerId,
      demo: key.toLowerCase() === 'demo-viewer' ||
        viewerId.toLowerCase() === 'demo-viewer' ||
        account.demo === true,
      handle: cleanReferenceHandle(account.handle),
    };
  });
  const nonDemo = accountEntries.filter(entry => !entry.demo);
  const exactViewer = currentViewerId
    ? nonDemo.filter(entry => entry.viewerId === currentViewerId)
    : [];
  const handleMatches = nonDemo.filter(entry => entry.handle === currentHandle);
  const selectedAccount = exactViewer.length === 1
    ? exactViewer[0]!.key
    : currentViewerId
      ? null
      : handleMatches.length === 1
      ? handleMatches[0]!.key
      : null;

  const converted: ExistingRecordMap = {};
  let excludedAccounts = 0;
  let convertedAccounts = 0;
  let skippedUsers = 0;
  let skippedSnapshots = 0;
  let skippedMeta = 0;
  let skippedAccounts = 0;
  let convertedSnapshots = 0;
  let convertedMutualIds = 0;

  for (const entry of accountEntries) {
    const account = entry.account;
    const viewerId = entry.viewerId;
    if (entry.demo || entry.key !== selectedAccount) {
      excludedAccounts++;
      continue;
    }
    if (!safeIdPattern.test(viewerId)) {
      skippedAccounts++;
      continue;
    }

    const updatedAt = safeTimestampNumber(account.updatedAt);
    const userRows = isPlainObject(account.users) ? account.users : {};
    const profiles = new Map<string, ReferenceUser>();
    const invalidProfiles = new Set<string>();
    for (const [rawId, rawUser] of Object.entries(userRows)) {
      const profileId = rawId;
      const row = rawUser;
      const valid = safeIdPattern.test(profileId) && isPlainObject(row) &&
        (row.id === undefined || row.id === profileId);
      const screenName = isPlainObject(row) ? cleanReferenceHandle(row.screenName) : null;
      const name = isPlainObject(row) && typeof row.name === 'string' ? row.name.trim() : '';
      if (!valid || !screenName || !name || name.length > 500) {
        skippedUsers++;
        if (safeIdPattern.test(profileId)) invalidProfiles.add(profileId);
        continue;
      }
      const firstSeen = safeTimestampNumber(row.firstSeenAt);
      const lastSeen = safeTimestampNumber(row.lastSeenAt);
      const discovered = firstSeen ?? lastSeen ?? updatedAt ?? exportedAtMs ?? 0;
      const profileAvatar = officialAvatar(
        typeof row.avatar === 'string' ? row.avatar : undefined,
      );
      profiles.set(profileId, {
        id: profileId,
        handle: screenName,
        name,
        ...(profileAvatar ? { avatar: profileAvatar } : {}),
        badge: referenceBadge(row),
        mutual: null,
        discovered,
      });
    }

    const snapshots: ReferenceSnapshot[] = [];
    if (Array.isArray(account.snapshots)) {
      account.snapshots.forEach((row, index) => {
        const snapshot = referenceSnapshotFrom(row, index);
        if (snapshot) snapshots.push(snapshot);
        else skippedSnapshots++;
      });
    } else if (account.snapshots !== undefined) {
      skippedSnapshots++;
    }
    snapshots.sort((first, second) => second.at - first.at || second.order - first.order);

    const baselineIds: string[] = [];
    const baselineSeen = new Set<string>();
    const referencedIds = new Set<string>();
    for (const snapshot of snapshots) {
      const followers = new Set(snapshot.followerIds);
      for (const id of snapshot.mutualIds) baselineSeen.add(id);
      for (const id of snapshot.followingIds) {
        if (followers.has(id)) baselineSeen.add(id);
      }
      for (const id of snapshot.mutualIds) referencedIds.add(id);
      for (const id of snapshot.followingIds) referencedIds.add(id);
      for (const id of snapshot.followerIds) referencedIds.add(id);
    }
    for (const id of baselineSeen) {
      if (baselineIds.length >= listLimit) break;
      baselineIds.push(id);
    }
    for (const id of referencedIds) {
      if (!profiles.has(id) && !invalidProfiles.has(id)) skippedUsers++;
    }

    const latest = snapshots[0];
    if (latest) {
      for (const profile of profiles.values()) {
        profile.mutual = latest.mutualIds.includes(profile.id)
          ? true
          : latest.followingIds.includes(profile.id) || latest.followerIds.includes(profile.id)
            ? false
            : null;
      }
    }

    const convertedRelations: Snapshot[] = [];
    for (const snapshot of snapshots.slice(0, 2)) {
      const ids = [...new Set([
        ...snapshot.followingIds,
        ...snapshot.followerIds,
        ...snapshot.mutualIds,
      ])];
      const complete = ids.every(id => profiles.has(id));
      if (!complete) {
        skippedSnapshots++;
        continue;
      }
      const handleOwners = new Map<string, string>();
      let duplicateHandle = false;
      for (const id of [...snapshot.followingIds, ...snapshot.followerIds]) {
        const profile = profiles.get(id)!;
        const owner = handleOwners.get(profile.handle);
        if (owner && owner !== id) duplicateHandle = true;
        handleOwners.set(profile.handle, id);
      }
      if (duplicateHandle) {
        skippedSnapshots++;
        continue;
      }
      const mutualIds = new Set(snapshot.mutualIds);
      convertedRelations.push({
        at: snapshot.at,
        followers: snapshot.followerIds.map(id =>
          referenceMember(id, profiles.get(id)!, mutualIds.has(id))),
        following: snapshot.followingIds.map(id =>
          referenceMember(id, profiles.get(id)!, mutualIds.has(id))),
      });
    }

    const byHandle = new Map<string, ReferenceUser>();
    for (const profile of profiles.values()) {
      const prior = byHandle.get(profile.handle);
      if (!prior) {
        byHandle.set(profile.handle, profile);
      } else if (profile.discovered > prior.discovered ||
          profile.discovered === prior.discovered && profile.id > prior.id) {
        byHandle.set(profile.handle, profile);
        skippedUsers++;
      } else {
        skippedUsers++;
      }
    }
    const people = [...byHandle.values()]
      .map(referencePerson)
      .sort((first, second) => second.discovered - first.discovered)
      .slice(0, listLimit);

    const metaRows = new Map<string, RelationMeta>();
    const addMeta = (rawId: unknown, patch: Partial<RelationMeta>) => {
      if (typeof rawId !== 'string' || !safeIdPattern.test(rawId)) {
        skippedMeta++;
        return;
      }
      const profile = profiles.get(rawId);
      if (!profile) {
        skippedMeta++;
        return;
      }
      const prior = metaRows.get(rawId);
      const row: RelationMeta = {
        ...(prior ?? {}),
        id: rawId,
        handle: profile.handle,
        ...patch,
      };
      if (patch.note !== undefined) row.note = patch.note;
      metaRows.set(rawId, row);
    };
    if (Array.isArray(account.whitelist)) {
      for (const id of account.whitelist) addMeta(id, { white: true });
    } else if (account.whitelist !== undefined) {
      skippedMeta++;
    }
    if (Array.isArray(account.ignored)) {
      for (const id of account.ignored) addMeta(id, { ignored: true });
    } else if (account.ignored !== undefined) {
      skippedMeta++;
    }
    if (isPlainObject(account.notes)) {
      for (const [id, rawNote] of Object.entries(account.notes)) {
        assertSafeKey(id, '参考插件 notes');
        const note = referenceNote(rawNote);
        if (!note) {
          skippedMeta++;
          continue;
        }
        addMeta(id, { note });
      }
    } else if (account.notes !== undefined) {
      skippedMeta++;
    }

    // BeyondV stores accounts by the normalized X handle. The reference plugin
    // also stores the numeric viewerId, which must not become our storage key.
    const accountPrefix = currentHandle;
    const accountOutput: ExistingRecordMap = {};
    if (snapshots.length) {
      accountOutput[`mutual:${accountPrefix}`] = {
        at: snapshots[0]!.at,
        ids: baselineIds,
        established: true,
      };
    }
    if (convertedRelations.length) accountOutput[`relations:${accountPrefix}`] = convertedRelations;
    if (people.length) accountOutput[`people:${accountPrefix}`] = people;
    if (metaRows.size) {
      accountOutput[`meta:${accountPrefix}`] = Object.fromEntries(
        [...metaRows.entries()].map(([id, row]) => [`id:${id}`, row]),
      );
    }
    if (Object.keys(accountOutput).length) convertedAccounts++;
    Object.assign(converted, accountOutput);
    convertedSnapshots += convertedRelations.length;
    convertedMutualIds += baselineIds.length;
  }

  const plan = mergeImportedData(converted, existing, 'merge');
  const skipped = skippedUsers + skippedSnapshots + skippedMeta + skippedAccounts;
  return {
    kind: 'reference',
    mode: 'merge',
    ...plan,
    converted,
    summary: {
      accounts: convertedAccounts,
      records: Object.keys(converted).length,
      snapshots: convertedSnapshots,
      mutualIds: convertedMutualIds,
      skipped,
      excludedAccounts,
      mode: 'merge',
      skippedUsers,
      skippedSnapshots,
      skippedMeta,
      skippedAccounts,
    },
  };
}

export function parseReferenceBackup(
  raw: unknown,
  currentHandle: string,
  existing: ExistingRecordMap = {},
  options: ReferenceImportOptions = {},
): ReferenceConversionResult {
  return convertReferenceBackup(raw, currentHandle, existing, options);
}

export function parseBackupFile(
  raw: unknown,
  currentHandle: string,
  existing: ExistingRecordMap = {},
  options: { mode?: BackupImportMode } & ReferenceImportOptions = {},
): ParsedBackupFile {
  const parsed = parseInput(raw);
  assertPlainObject(parsed, '备份文件');
  if (Object.hasOwn(parsed, 'schema')) {
    if (parsed.schema !== BEYONDV_BACKUP_SCHEMA) throw new Error('未知的备份文件格式');
    return parseBeyondVBackup(parsed, existing, options);
  }
  if (Object.hasOwn(parsed, 'accounts') || Object.hasOwn(parsed, 'version')) {
    return parseReferenceBackup(parsed, currentHandle, existing, options);
  }
  throw new Error('无法识别备份文件格式');
}
