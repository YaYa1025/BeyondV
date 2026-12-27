import type { Observation, VerifiedType } from './metrics';
import type { InteractionEvent } from './interactions';
import type { MemberBadge } from './relations';
import { parseTweetContent, TWEET_TEXT_LIMIT, type TweetContent } from './tweet-content.ts';

type Json = Record<string, unknown>;

export interface XUser {
  id: string;
  handle: string;
  name: string;
  avatar?: string;
  badge: VerifiedType;
  following: boolean | null;
  followedBy: boolean | null;
  restricted: boolean;
  zero?: boolean;
}

export interface PageResult<T> {
  items: T[];
  next: string | null;
  complete: boolean;
  reason?: string;
}

export interface ProfileSummary {
  id: string;
  handle: string;
  followers: number;
  following: number;
  viewerFollows: boolean | null;
  followsViewer: boolean | null;
}

export interface SessionOwner {
  handle: string;
  id?: string;
}

export interface ScanProgress {
  phase: string;
  count: number;
  total?: number;
}

export interface ScanResult {
  ok: boolean;
  profile?: ProfileSummary;
  followers?: XUser[];
  following?: XUser[];
  followersComplete?: boolean;
  followingComplete?: boolean;
  interactions?: InteractionEvent[];
  interactionsComplete?: boolean;
  interactionSources?: string[];
  interactionError?: string;
  error?: string;
  mode?: string;
}

export interface InteractionPage {
  events: InteractionEvent[];
  next: string | null;
  valid: boolean;
}

export type InteractionSource = 'replies' | 'originals' | 'mentions' | 'search';

export interface ObservedTimelineRequest {
  base?: string;
  queryId: string;
  operation?: string;
  features?: string;
  fieldToggles?: string;
  variables?: string;
  params?: Array<[string, string]>;
}

export interface ProfileActionResult {
  ok: boolean;
  targetId?: string;
  viewerFollows?: boolean | null;
  followsViewer?: boolean | null;
  error?: string;
}

export type PostReadStatus = 'ok' | 'truncated' | 'not-found' | 'forbidden' | 'unavailable';

export interface XPostRecord {
  postId: string;
  author: {
    id?: string;
    handle: string;
    name?: string;
    avatar?: string;
    badge?: string;
  };
  createdAt?: string;
  sampledAt?: string;
  content: TweetContent;
  views: number | null;
  likes: number | null;
  replies: number | null;
  retweets: number | null;
  officialNotices: string[];
  url: string;
}

export interface PostReadResult {
  status: PostReadStatus;
  post?: XPostRecord;
  error?: string;
}

export interface HistoryPageResult {
  items: XPostRecord[];
  next: string | null;
  valid: boolean;
  skipped: number;
  cutoffReached: boolean;
}

const idPattern = /^[1-9]\d{0,19}$/;
const handlePattern = /^[A-Za-z0-9_]{1,15}$/;

function obj(v: unknown): Json | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? v as Json : null;
}

function text(v: unknown): string {
  return typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '';
}

function integer(v: unknown): number | null {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : null;
}

function bool(v: unknown): boolean | null {
  return typeof v === 'boolean' ? v : null;
}

function badge(user: Json, legacy: Json, verification: Json | null): VerifiedType {
  const declared = text(verification?.verified_type) || text(legacy.verified_type) || text(user.verified_type) ||
    text(user.ext_verified_type);
  if (declared === 'blue' || declared === 'business' || declared === 'government') return declared;
  if (user.is_blue_verified === true || user.ext_is_blue_verified === true ||
      legacy.is_blue_verified === true || verification?.blue === true) return 'blue';
  if (user.is_blue_verified === false || user.ext_is_blue_verified === false ||
      verification?.verified === false || legacy.verified === false || user.verified === false) return 'none';
  return 'unknown';
}

export function parseUser(value: unknown): XUser | null {
  const root = obj(value);
  if (!root) return null;
  for (const user of [root, obj(root.user), obj(root.profile)]) {
    if (!user) continue;
    const legacy = obj(user.legacy) ?? {};
    const core = obj(user.core) ?? {};
    const perspectives = obj(user.relationship_perspectives) ?? {};
    const verification = obj(user.verification);
    const id = text(user.rest_id) || text(user.id_str) || text(user.id);
    const handle = text(core.screen_name) || text(legacy.screen_name) || text(user.screen_name);
    if (!idPattern.test(id) || !handlePattern.test(handle)) continue;
    const avatarObj = obj(user.avatar);
    const avatar = text(avatarObj?.image_url) || text(legacy.profile_image_url_https) || text(user.profile_image_url_https);
    const following = bool(perspectives.following) ?? bool(legacy.following) ?? bool(user.following);
    const followedBy = bool(perspectives.followed_by) ?? bool(legacy.followed_by) ?? bool(user.followed_by);
    const interstitial = text(user.profile_interstitial_type) ||
      text(obj(user.profile_metadata)?.profile_interstitial_type) ||
      text(legacy.profile_interstitial_type);
    const restricted = user.restricted === true || user.suspended === true || legacy.restricted === true ||
      interstitial === 'fake_account' || interstitial === 'timeout';
    return {
      id,
      handle,
      name: text(core.name) || text(legacy.name) || text(user.name),
      ...(avatar ? { avatar } : {}),
      badge: badge(user, legacy, verification),
      following,
      followedBy,
      restricted,
      ...((integer(obj(user.relationship_counts)?.following) === 0 ||
        integer(obj(user.relationship_counts)?.friends_count) === 0 ||
        integer(legacy.friends_count) === 0 ||
        integer(user.friends_count) === 0) ? {zero: true} : {}),
    };
  }
  return null;
}

function cursorOf(entry: Json): string | null {
  const content = obj(entry.content);
  const cursor = obj(content?.cursor);
  const entryId = String(entry.entryId ?? entry.entry_id ?? '');
  const cursorType = String(content?.cursorType ?? content?.cursor_type ?? '').toLowerCase();
  if (!entryId.startsWith('cursor-bottom') && cursorType !== 'bottom' && !entryId.startsWith('cursor-showmore')) return null;
  const value = text(content?.value) || text(cursor?.value);
  return value || null;
}

const timelineKeys = [
  'data', 'home', 'home_timeline_urt', 'timeline', 'timeline_v2', 'result', 'user',
  'viewer_v2', 'user_results', 'notification_timeline', 'search_by_raw_query', 'search_timeline',
  'user_result_by_screen_name', 'user_result_by_rest_id', 'followers_timeline',
  'following_timeline', 'friends_following_timeline', 'blue_verified_followers_timeline',
  'profile_user_originals_timeline', 'profile_with_replies_timeline_v2',
  'profile_highlights_timeline', 'profile_user_reposts_timeline',
  'favorites_by_time_timeline_v2', '__timeline_urt',
  'threaded_conversation_with_injections_v2', 'tweet_result_by_rest_id',
];

type TimelineScan = {
  arrays: unknown[][];
  found: boolean;
  invalid: boolean;
};

function scanTimeline(value: unknown, out: TimelineScan, seen: Set<unknown>, depth = 0) {
  if (!value || depth > 8 || typeof value !== 'object') return;
  if (seen.has(value)) return;
  seen.add(value);
  const item = obj(value);
  if (!item) return;
  if ('instructions' in item) {
    out.found = true;
    if (!Array.isArray(item.instructions)) {
      out.invalid = true;
    } else {
      out.arrays.push(item.instructions);
      for (const raw of item.instructions) {
        const instruction = obj(raw);
        if (!instruction) {
          out.invalid = true;
          continue;
        }
        if ('entries' in instruction &&
            (!Array.isArray(instruction.entries) || instruction.entries.some(entry => !obj(entry)))) {
          out.invalid = true;
        }
        if ('entry' in instruction && !obj(instruction.entry)) out.invalid = true;
      }
    }
  }
  for (const key of timelineKeys) {
    const next = item[key];
    if (next && typeof next === 'object') scanTimeline(next, out, seen, depth + 1);
  }
}

function timelineInstructions(value: unknown): TimelineScan {
  const out: TimelineScan = {arrays: [], found: false, invalid: false};
  scanTimeline(value, out, new Set());
  return out;
}

function entriesFromArrays(arrays: unknown[][]): Json[] {
  const entries: Json[] = [];
  const seen = new Set<string>();
  for (const instructions of arrays) {
    for (const raw of instructions) {
      const instruction = obj(raw);
      if (!instruction) continue;
      const candidates: unknown[] = Array.isArray(instruction.entries) ? [...instruction.entries] : [];
      if (instruction.entry) candidates.push(instruction.entry);
      for (const candidate of candidates) {
        const entry = obj(candidate);
        if (!entry) continue;
        const key = text(entry.entryId) || text(entry.entry_id);
        if (key && seen.has(key)) continue;
        if (key) seen.add(key);
        entries.push(entry);
      }
    }
  }
  return entries;
}

function entriesOf(value: unknown): Json[] {
  return entriesFromArrays(timelineInstructions(value).arrays);
}

function interactionDate(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value !== 'string' || !value.trim()) return undefined;
  if (/^\d{10,16}$/.test(value)) {
    const number = Number(value);
    return number < 1e12 ? number * 1000 : number;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function memberBadge(value: VerifiedType | undefined): MemberBadge | undefined {
  if (!value) return undefined;
  return value === 'business' || value === 'government' ? 'other' : value;
}

function interactionUser(value: unknown): {
  id: string;
  handle: string;
  name?: string;
  avatar?: string;
  badge?: MemberBadge;
} | null {
  const parsed = parseUser(value);
  if (!parsed) return null;
  return {
    id: parsed.id,
    handle: parsed.handle.toLowerCase(),
    ...(parsed.name ? { name: parsed.name.slice(0, 100) } : {}),
    ...(parsed.avatar ? { avatar: parsed.avatar.slice(0, 1000) } : {}),
    badge: memberBadge(parsed.badge),
  };
}

function unwrapTweet(value: unknown): Json | null {
  let tweet = obj(value);
  if (!tweet) return null;
  if (tweet.__typename === 'TweetWithVisibilityResults') tweet = obj(tweet.tweet);
  return tweet;
}

function tweetAuthor(tweet: Json) {
  const core = obj(tweet.core);
  const raw = obj(obj(core?.user_results)?.result) ??
    obj(obj(tweet.user_results)?.result) ?? obj(tweet.user) ??
    obj(obj(obj(core?.user_results)?.result)?.user);
  return interactionUser(raw);
}

function collectTweet(value: unknown, out: Json[], seen: Set<unknown>, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 8 || seen.has(value)) return;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const item of value) collectTweet(item, out, seen, depth + 1);
    return;
  }
  const tweet = unwrapTweet(value);
  if (!tweet) return;
  if (obj(tweet.legacy) || obj(tweet.core) || tweet.rest_id || tweet.id_str) {
    out.push(tweet);
    return;
  }
  for (const next of Object.values(tweet)) collectTweet(next, out, seen, depth + 1);
}

function tweetObjects(entries: Json[]): Json[] {
  const out: Json[] = [];
  const seen = new Set<unknown>();
  for (const entry of entries) {
    const content = obj(entry.content);
    if (!content) continue;
    collectTweet(content.itemContent, out, seen);
    collectTweet(content.tweet_results, out, seen);
    if (Array.isArray(content.items)) {
      for (const item of content.items) collectTweet(item, out, seen);
    }
  }
  return out;
}

function eventsFromTweet(
  raw: unknown,
  self: { id: string; handle: string },
): InteractionEvent[] {
  const tweet = unwrapTweet(raw);
  if (!tweet) return [];
  const legacy = obj(tweet.legacy) ?? {};
  const author = tweetAuthor(tweet);
  if (!author) return [];
  const tweetId = text(tweet.rest_id) || text(tweet.id_str) || text(legacy.id_str);
  if (!/^\d{1,20}$/.test(tweetId)) return [];
  const selfId = self.id;
  const selfHandle = self.handle.toLowerCase();
  const authorIsSelf = author.id === selfId || author.handle === selfHandle;
  const createdAt = interactionDate(legacy.created_at) ??
    interactionDate(tweet.created_at) ?? interactionDate(obj(tweet.details)?.created_at_ms);
  const noteText = text(obj(obj(obj(tweet.note_tweet)?.note_tweet_results)?.result)?.text);
  const body = (text(legacy.full_text) || text(tweet.full_text) || noteText).slice(0, 500);
  const events: InteractionEvent[] = [];
  const push = (
    kind: InteractionEvent['kind'],
    direction: InteractionEvent['direction'],
    target: {
      id: string;
      handle: string;
      name?: string;
      avatar?: string;
      badge?: MemberBadge;
    },
    eventTweetId = tweetId,
  ) => {
    const targetHandle = target.handle.toLowerCase();
    if (!idPattern.test(target.id) || !handlePattern.test(targetHandle)) return;
    if (direction === 'outbound' && targetHandle === selfHandle) return;
    if (direction === 'inbound' && author.id === selfId) return;
    events.push({
      tweetId: eventTweetId,
      kind,
      direction,
      ...(createdAt ? { createdAt } : {}),
      authorId: author.id,
      authorHandle: author.handle,
      ...(author.name ? { authorName: author.name.slice(0, 100) } : {}),
      ...(author.avatar ? { authorAvatar: author.avatar.slice(0, 1000) } : {}),
      ...(author.badge ? { authorBadge: author.badge } : {}),
      targetId: target.id,
      targetHandle,
      ...(target.name ? { targetName: target.name.slice(0, 100) } : {}),
      ...(target.avatar ? { targetAvatar: target.avatar.slice(0, 1000) } : {}),
      ...(target.badge ? { targetBadge: target.badge } : {}),
      ...(body ? { text: body.slice(0, 500) } : {}),
    });
  };

  const repostRaw = obj(tweet.retweeted_status_result) ??
    obj(obj(tweet.legacy)?.retweeted_status_result);
  const reposted = unwrapTweet(obj(repostRaw?.result) ?? repostRaw);
  const repostIdText = text(legacy.retweeted_status_id_str) ||
    text(tweet.retweeted_status_id_str);
  const repostAuthor = reposted ? tweetAuthor(reposted) : null;
  const repostId = reposted ? (text(reposted.rest_id) || text(reposted.id_str) || text(obj(reposted.legacy)?.id_str)) : '';
  const repostWrapper = !!(repostRaw || repostIdText);

  const replyHandle = text(legacy.in_reply_to_screen_name).toLowerCase();
  const replyId = text(legacy.in_reply_to_user_id_str);
  const rawMentions = obj(legacy.entities)?.user_mentions;
  const mentions: Json[] = Array.isArray(rawMentions) ? rawMentions as Json[] : [];
  const mentioned = mentions
    .map(interactionUser)
    .filter((row): row is NonNullable<typeof row> => !!row && row.id !== selfId && row.handle !== selfHandle);
  const quotedRaw = obj(legacy.quoted_status_result) ??
    obj(tweet.quoted_status_result) ??
    obj(tweet.nested_quoted_tweet_results) ??
    obj(tweet.quotedRefResult) ??
    obj(legacy.nested_quoted_tweet_results) ??
    obj(legacy.quotedRefResult);
  const hasQuote = !!quotedRaw ||
    legacy.is_quote_status === true || tweet.is_quote_status === true ||
    !!text(legacy.quoted_status_id_str) || !!text(tweet.quoted_status_id_str) ||
    !!text(legacy.quoted_status_id) || !!text(tweet.quoted_status_id);
  const quoted = unwrapTweet(obj(quotedRaw?.result) ?? quotedRaw);

  if (authorIsSelf) {
    if (repostWrapper) {
      if (reposted && repostAuthor && repostAuthor.id !== selfId && repostAuthor.handle !== selfHandle &&
        idPattern.test(repostId)) {
        push('repost', 'outbound', repostAuthor, repostId);
      }
    } else {
      if (replyHandle && replyHandle !== selfHandle && /^[a-z0-9_]{1,15}$/.test(replyHandle)) {
        const mention = mentioned.find(row => row.handle === replyHandle);
        push('reply', 'outbound', {
          id: idPattern.test(replyId) ? replyId : mention?.id ?? '',
          handle: replyHandle,
          ...(mention?.name ? { name: mention.name } : {}),
          ...(mention?.avatar ? { avatar: mention.avatar } : {}),
          ...(mention?.badge ? { badge: mention.badge } : {}),
        });
      }
      if (hasQuote) {
        const quotedAuthor = quoted ? tweetAuthor(quoted) : null;
        if (quotedAuthor && quotedAuthor.id !== selfId && quotedAuthor.handle !== selfHandle) {
          push('quote', 'outbound', quotedAuthor);
        }
      }
      for (const mention of mentioned) push('mention', 'outbound', mention);
    }
  } else {
    if (repostWrapper) {
      if (reposted && repostAuthor && repostAuthor.id === selfId && idPattern.test(repostId)) {
        push('repost', 'inbound', { id: selfId, handle: selfHandle, name: self.handle }, repostId);
      }
      return events;
    }
    const isReplyToSelf = replyId === selfId || replyHandle === selfHandle;
    const mentionsSelf = mentions.some(row => {
      const mention = interactionUser(row);
      return mention && (mention.id === selfId || mention.handle === selfHandle);
    });
    const isQuoteOfSelf = hasQuote &&
      (() => {
        const quotedAuthor = quoted ? tweetAuthor(quoted) : null;
        return !!quotedAuthor && (quotedAuthor.id === selfId || quotedAuthor.handle === selfHandle);
      })();
    const selfTarget = { id: selfId, handle: selfHandle, name: self.handle };
    if (isReplyToSelf) {
      push('reply', 'inbound', selfTarget);
    }
    if (isQuoteOfSelf) {
      push('quote', 'inbound', selfTarget);
    }
    if (mentionsSelf) {
      push('mention', 'inbound', selfTarget);
    }
  }
  return events;
}

export function parseInteractionPage(
  value: unknown,
  self: { id: string; handle: string },
): InteractionPage {
  const timeline = timelineInstructions(value);
  const valid = timeline.found && !timeline.invalid;
  const entries = entriesFromArrays(timeline.arrays);
  const events: InteractionEvent[] = [];
  const byKey = new Map<string, InteractionEvent>();
  const kindPriority: Record<InteractionEvent['kind'], number> = {
    reply: 4,
    quote: 3,
    mention: 2,
    repost: 1,
  };
  for (const tweet of tweetObjects(entries)) {
    for (const event of eventsFromTweet(tweet, self)) {
      const key = [event.tweetId, event.direction, event.targetId || 'h:' + event.targetHandle].join(':');
      const prior = byKey.get(key);
      if (prior && kindPriority[prior.kind] >= kindPriority[event.kind]) continue;
      if (!prior) events.push(event);
      else events[events.indexOf(prior)] = event;
      byKey.set(key, event);
    }
  }
  let next: string | null = null;
  for (const entry of entries) {
    const cursor = cursorOf(entry);
    if (cursor) next = cursor;
  }
  return { events, next, valid };
}

export function interactionVariables(
  source: InteractionSource,
  fallback: Json,
  observed: Json | null | undefined,
  self: { id: string; handle: string },
): Json {
  const variables: Json = { ...fallback, ...(observed ?? {}) };
  delete variables.cursor;
  if (source === 'replies' || source === 'originals') {
    if ('userId' in variables) variables.userId = self.id;
    if ('screenName' in variables) variables.screenName = self.handle;
    if (!('userId' in variables) && !('screenName' in variables)) variables.userId = self.id;
  } else if (source === 'mentions') {
    variables.timeline_type = 'Mentions';
    variables.count = 20;
  } else if (source === 'search') {
    variables.rawQuery = fallback.rawQuery;
    variables.product = 'Latest';
    variables.querySource = 'typed_query';
    variables.count = 20;
  }
  return variables;
}

export function parseRosterPage(value: unknown): PageResult<XUser> {
  const entries = entriesOf(value);
  const users = new Map<string, XUser>();
  let next: string | null = null;
  let malformedUsers = 0;
  for (const entry of entries) {
    const cursor = cursorOf(entry);
    if (cursor) next = cursor;
    const content = obj(entry.content);
    const item = obj(content?.itemContent) ?? obj(content?.content);
    const result = obj(obj(item?.user_results)?.result) ??
      obj(obj(obj(item?.user_results)?.result)?.user) ??
      obj(obj(content?.user_results)?.result);
    const user = parseUser(result);
    if (user) {
      if (!users.has(user.id)) users.set(user.id, user);
    } else if (String(entry.entryId ?? entry.entry_id ?? '').startsWith('user-') ||
      !!obj(item?.user_results) || !!obj(content?.user_results)) {
      malformedUsers++;
    }
  }
  if (!entries.length) return { items: [], next: null, complete: false, reason: 'malformed' };
  if (malformedUsers) {
    return { items: [...users.values()], next, complete: false, reason: 'malformed-user' };
  }
  // An empty page is never proof that the list ended. Callers compare it with
  // the profile total and keep the previous snapshot unless pagination really
  // returned the expected accounts.
  if (!users.size) return { items: [], next, complete: false, reason: 'empty' };
  if (!next) return { items: [...users.values()], next: null, complete: false, reason: 'missing-cursor' };
  return { items: [...users.values()], next, complete: next === '0' };
}

export function parseRestUsers(value: unknown): PageResult<XUser> {
  const root = obj(value);
  if (!root || !Array.isArray(root.users)) return { items: [], next: null, complete: false, reason: 'malformed' };
  const users = new Map<string, XUser>();
  let malformedUsers = 0;
  for (const raw of root.users) {
    const user = parseUser(raw);
    if (user) {
      if (!users.has(user.id)) users.set(user.id, user);
    } else {
      malformedUsers++;
    }
  }
  const items = [...users.values()];
  const nextCursor = text(root.next_cursor_str) || text(root.next_cursor);
  const next = nextCursor && nextCursor !== '0' ? nextCursor : null;
  if (malformedUsers) {
    return { items, next, complete: false, reason: 'malformed-user' };
  }
  if (!items.length) {
    if (!nextCursor) return { items, next: null, complete: false, reason: 'missing-cursor' };
    if (nextCursor === '0') return { items, next: null, complete: true };
    return { items, next, complete: false, reason: 'empty' };
  }
  if (!nextCursor) return { items, next: null, complete: false, reason: 'missing-cursor' };
  return {
    items,
    next,
    complete: nextCursor === '0',
  };
}

export function parseProfile(value: unknown): ProfileSummary | null {
  const root = obj(value);
  const data = obj(root?.data);
  const screenResult = obj(obj(data?.user_result_by_screen_name)?.result);
  const restResult = obj(obj(data?.user_result_by_rest_id)?.result);
  for (const result of [obj(obj(data?.user)?.result), obj(data?.user), screenResult, restResult]) {
    if (!result) continue;
    for (const user of [result, obj(result.user), obj(result.profile)]) {
      if (!user) continue;
      const id = text(user.rest_id) || text(user.id_str) || text(user.id);
      const handle = text(obj(user.core)?.screen_name) || text(obj(user.legacy)?.screen_name) || text(user.screen_name);
      const rel = obj(user.relationship_counts) ?? {};
      const legacy = obj(user.legacy) ?? {};
      const perspectives = obj(user.relationship_perspectives) ?? {};
      const followers = integer(rel.followers) ?? integer(rel.followers_count) ??
        integer(legacy.followers_count) ?? integer(user.followers_count);
      const following = integer(rel.following) ?? integer(rel.friends_count) ??
        integer(legacy.friends_count) ?? integer(user.friends_count);
      if (!idPattern.test(id) || !handlePattern.test(handle) || followers === null || following === null) continue;
      return {
        id,
        handle,
        followers,
        following,
        viewerFollows: bool(perspectives.following) ?? bool(legacy.following) ?? bool(user.following),
        followsViewer: bool(perspectives.followed_by) ?? bool(legacy.followed_by) ?? bool(user.followed_by),
      };
    }
  }
  return null;
}

export function parseAccountSettings(value: unknown): SessionOwner | null {
  const root = obj(value);
  if (!root) return null;
  const source = obj(root.user) ?? obj(root.data) ?? root;
  const current = obj(source.current_user) ?? source;
  const handle = text(current.screen_name) || text(obj(current.core)?.screen_name);
  const rawId = text(current.user_id) || text(current.rest_id) || text(current.id_str) || text(current.id);
  if (!handlePattern.test(handle) || (rawId && !idPattern.test(rawId))) return null;
  return rawId ? { handle, id: rawId } : { handle };
}

export function parseViewerQuery(value: unknown): SessionOwner | null {
  const data = obj(obj(value)?.data);
  if (!data) return null;
  for (const key of ['viewer', 'viewer_v2'] as const) {
    const branch = obj(data[key]);
    const result = obj(obj(branch?.user_results)?.result);
    if (!result) continue;
    for (const candidate of [result, obj(result.user)]) {
      if (!candidate) continue;
      const handle = text(obj(candidate.core)?.screen_name) ||
        text(candidate.screen_name) || text(obj(candidate.legacy)?.screen_name);
      const restId = text(candidate.rest_id) || text(candidate.id_str);
      const numericId = restId || (idPattern.test(text(candidate.id)) ? text(candidate.id) : '');
      if (!handlePattern.test(handle) || (restId && !idPattern.test(restId))) continue;
      return numericId ? { handle, id: numericId } : { handle };
    }
  }
  return null;
}

function initialStateObject(source: string, limit = 2_000_000): Json | null {
  if (source.length > limit) return null;
  const marker = source.match(/window\.__INITIAL_STATE__\s*=\s*/);
  if (!marker || marker.index === undefined) return null;
  let start = marker.index + marker[0].length;
  while (start < source.length && /\s/.test(source[start]!)) start++;
  if (source[start] !== '{') return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  let end = -1;
  for (let index = start; index < source.length; index++) {
    const ch = source[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') depth++;
    else if (ch === '}' && --depth === 0) {
      end = index + 1;
      break;
    }
  }
  if (end < 0) return null;
  try {
    return obj(JSON.parse(source.slice(start, end)));
  } catch {
    return null;
  }
}

export function parseInitialStateOwner(source: string): SessionOwner | null {
  const root = initialStateObject(source);
  if (!root) return null;
  const settings = obj(obj(obj(root.settings)?.remote)?.settings);
  const handle = text(settings?.screen_name);
  if (!handlePattern.test(handle)) return null;
  const entityMap = obj(obj(obj(root.entities)?.users)?.entities);
  if (entityMap) {
    const wanted = handle.toLowerCase();
    for (const [key, raw] of Object.entries(entityMap)) {
      let candidate = obj(raw);
      if (candidate?.__typename === 'UserWithVisibilityResults') candidate = obj(candidate.user);
      if (!candidate) continue;
      const candidateHandle = text(obj(candidate.core)?.screen_name) ||
        text(candidate.screen_name) || text(obj(candidate.legacy)?.screen_name);
      if (candidateHandle.toLowerCase() !== wanted) continue;
      const id = text(candidate.rest_id) || text(candidate.id_str) || text(candidate.id) ||
        (idPattern.test(key) ? key : '');
      return idPattern.test(id) ? { handle, id } : { handle };
    }
  }
  return { handle };
}

export function parseInitialDataOwner(value: unknown): SessionOwner | null {
  const root = obj(value);
  if (!root) return null;
  const handle = text(root.viewerScreenName);
  const id = text(root.viewerId);
  if (!handlePattern.test(handle)) return null;
  if (id && !idPattern.test(id)) return null;
  return id ? { handle, id } : { handle };
}

export function parseHomeTimeline(value: unknown, source: string, sampledAt: string): Observation[] {
  const seen = new Set<string>();
  const out: Observation[] = [];
  const entries = entriesOf(value);
  for (const entry of entries) {
    if (!String(entry.entryId ?? '').startsWith('tweet-')) continue;
    const content = obj(entry.content);
    const item = obj(content?.itemContent);
    if (item?.promotedMetadata || item?.itemType === 'TimelineTimelineModule') continue;
    let tweet = obj(obj(item?.tweet_results)?.result);
    if (!tweet) {
      // X has started returning some home items directly in entry.content.
      tweet = obj(obj(content?.tweet_results)?.result);
    }
    if (!tweet) continue;
    if (tweet.__typename === 'TweetWithVisibilityResults') tweet = obj(tweet.tweet);
    if (!tweet) continue;
    const legacy = obj(tweet.legacy) ?? {};
    const details = obj(tweet.details);
    if (legacy.retweeted_status_result || legacy.retweeted_status_id_str ||
        tweet.retweeted_status_result || tweet.retweeted_status_id_str) continue;
    const id = text(tweet.rest_id) || text(tweet.id_str) || text(legacy.id_str);
    if (!idPattern.test(id) || seen.has(id)) continue;
    const created = text(legacy.created_at) || text(details?.created_at_ms) || text(tweet.created_at);
    let date = created;
    if (/^\d{10,16}$/.test(created)) {
      const n = Number(created);
      date = new Date(n < 1e12 ? n * 1000 : n).toISOString();
    } else {
      const ms = Date.parse(created);
      if (!Number.isFinite(ms)) continue;
      date = new Date(ms).toISOString();
    }
    const counts = obj(tweet.counts);
    const viewCount = obj(tweet.view_count);
    const views = integer(obj(tweet.views)?.count) ?? integer(viewCount?.count) ??
      integer(counts?.views) ?? integer(legacy.impression_count);
    if (views === null) continue;
    const core = obj(tweet.core);
    const userResult = obj(obj(core?.user_results)?.result) ??
      obj(obj(tweet.user_results)?.result) ?? obj(tweet.user) ??
      obj(obj(obj(core?.user_results)?.result)?.user);
    const user = parseUser(userResult);
    if (!user) continue;
    const tweetContent = parseTweetContent(tweet);
    seen.add(id);
    out.push({
      postId: id,
      authorId: user.id,
      username: user.handle,
      ...(user.avatar ? { avatar: user.avatar } : {}),
      verifiedType: user.badge,
      followers: integer(obj(userResult?.relationship_counts)?.followers) ??
        integer(obj(userResult?.legacy)?.followers_count) ?? integer(userResult?.followers_count),
      createdAt: date,
      sampledAt,
      source,
      views,
      likes: integer(legacy.favorite_count) ?? integer(tweet.favorite_count) ?? integer(counts?.favorite_count),
      replies: integer(legacy.reply_count) ?? integer(tweet.reply_count) ?? integer(counts?.reply_count),
      retweets: integer(legacy.retweet_count) ?? integer(tweet.retweet_count) ?? integer(counts?.retweet_count),
      ...tweetContent,
      replyTotal: 0,
      repliesRead: 0,
      duplicateRender: false,
    });
  }
  return out;
}

function isoDate(value: unknown): string | undefined {
  const ms = interactionDate(value);
  return ms ? new Date(ms).toISOString() : undefined;
}

function unwrapPost(value: unknown): { tweet: Json; wrapper: Json | null } | null {
  let node = obj(value);
  if (!node) return null;
  for (let depth = 0; depth < 3; depth++) {
    const nested = obj(node.tweet);
    if (nested && (node.__typename === 'TweetWithVisibilityResults' ||
        'limitedActionResults' in node || 'limited_action_results' in node)) {
      return { tweet: nested, wrapper: node };
    }
    if (!obj(node.legacy) && nested && (obj(nested.legacy) || text(nested.rest_id))) {
      node = nested;
      continue;
    }
    break;
  }
  return obj(node.legacy) || text(node.rest_id) || text(node.id_str)
    ? { tweet: node, wrapper: null }
    : null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && !!item.trim())
    .map(item => item.trim());
}

function joinNoticeFields(value: Json): string {
  const action = text(value.action) || text(value.limited_action);
  const reason = text(value.reason) || text(value.code);
  const message = text(value.message) || text(value.description) || text(value.text);
  const parts = [action ? `action=${action}` : '', reason ? `reason=${reason}` : '',
    message ? `message=${message}` : ''].filter(Boolean);
  return parts.join('; ');
}

function collectLimitedNotices(value: unknown, out: string[], depth = 0): void {
  if (depth > 4 || out.length >= 8 || value === null || value === undefined) return;
  if (Array.isArray(value)) {
    for (const item of value) collectLimitedNotices(item, out, depth + 1);
    return;
  }
  if (typeof value === 'string') {
    const clean = value.trim().slice(0, 240);
    if (clean && !out.includes(`limited_action: ${clean}`)) out.push(`limited_action: ${clean}`);
    return;
  }
  const box = obj(value);
  if (!box) return;
  for (const key of ['limited_actions', 'limitedActions', 'actions']) {
    const actions = box[key];
    if (!Array.isArray(actions)) continue;
    for (const raw of actions) {
      if (out.length >= 8) return;
      if (typeof raw === 'string') {
        const clean = raw.trim().slice(0, 240);
        if (clean && !out.includes(`limited_action: ${clean}`)) out.push(`limited_action: ${clean}`);
        continue;
      }
      const action = obj(raw);
      const detail = action ? joinNoticeFields(action) : '';
      if (detail) {
        const notice = `limited_action: ${detail}`;
        if (!out.includes(notice)) out.push(notice);
      }
    }
  }
  for (const [key, nested] of Object.entries(box)) {
    if (['limited_actions', 'limitedActions', 'actions'].includes(key)) continue;
    if (nested && typeof nested === 'object') collectLimitedNotices(nested, out, depth + 1);
  }
}

function officialNoticesOf(wrapper: Json | null, tweet: Json, legacy: Json): string[] {
  const out: string[] = [];
  const boxes = [wrapper, tweet, legacy].filter((item): item is Json => !!item);
  if (boxes.some(box => box.possibly_sensitive === true)) {
    out.push('possibly_sensitive=true');
  }
  for (const box of boxes) {
    for (const key of ['limitedActionResults', 'limited_action_results']) {
      if (key in box) collectLimitedNotices(box[key], out);
    }
    const countries = stringList(box.withheld_in_countries);
    if (countries.length) out.push(`withheld_in_countries=${countries.join(',')}`);
    const scope = text(box.withheld_scope);
    if (scope) out.push(`withheld_scope=${scope}`);
  }
  return [...new Set(out)].slice(0, 8);
}

function postFromTweet(
  raw: unknown,
  sampledAt?: string,
  expectedId?: string,
): { post?: XPostRecord; mismatch?: boolean } {
  const unwrapped = unwrapPost(raw);
  if (!unwrapped) return {};
  const { tweet, wrapper } = unwrapped;
  const legacy = obj(tweet.legacy) ?? {};
  const id = text(tweet.rest_id) || text(tweet.id_str) || text(legacy.id_str);
  if (!idPattern.test(id)) return {};
  if (expectedId && id !== expectedId) return { mismatch: true };
  const core = obj(tweet.core);
  const rawUser = obj(obj(core?.user_results)?.result) ??
    obj(obj(tweet.user_results)?.result) ?? obj(tweet.user) ??
    obj(obj(obj(core?.user_results)?.result)?.user);
  const user = parseUser(rawUser);
  if (!user) return {};
  const createdAt = isoDate(legacy.created_at) ?? isoDate(tweet.created_at) ??
    isoDate(obj(tweet.details)?.created_at_ms);
  const counts = obj(tweet.counts);
  const views = integer(obj(tweet.views)?.count) ?? integer(obj(tweet.view_count)?.count) ??
    integer(counts?.views) ?? integer(legacy.impression_count);
  const content = parseTweetContent(tweet);
  return {
    post: {
      postId: id,
      author: {
        id: user.id,
        handle: user.handle.toLowerCase(),
        ...(user.name ? { name: user.name.slice(0, 100) } : {}),
        ...(user.avatar ? { avatar: user.avatar.slice(0, 1000) } : {}),
        ...(user.badge ? { badge: user.badge } : {}),
      },
      ...(createdAt ? { createdAt } : {}),
      ...(sampledAt ? { sampledAt } : {}),
      content,
      views,
      likes: integer(legacy.favorite_count) ?? integer(tweet.favorite_count) ?? integer(counts?.favorite_count),
      replies: integer(legacy.reply_count) ?? integer(tweet.reply_count) ?? integer(counts?.reply_count),
      retweets: integer(legacy.retweet_count) ?? integer(tweet.retweet_count) ?? integer(counts?.retweet_count),
      officialNotices: officialNoticesOf(wrapper, tweet, legacy),
      url: `https://x.com/${user.handle.toLowerCase()}/status/${id}`,
    },
  };
}

function tombstoneMessage(node: Json): { message: string; forbidden: boolean; notFound: boolean } | null {
  const tombstone = obj(node.tombstone);
  if (!tombstone && node.__typename !== 'TweetTombstone' && node.__typename !== 'TweetUnavailable') {
    return null;
  }
  const box = tombstone ?? node;
  const message = text(obj(box.text)?.text) || text(obj(box.richText)?.text) ||
    text(box.text) || text(box.message) || text(box.description) || text(box.reason);
  const hint = `${text(node.__typename)} ${text(node.reason)} ${message}`.toLowerCase();
  return {
    message: message.slice(0, 240),
    forbidden: /protected|not authori[sz]ed|forbidden|permission|blocked|withheld|age[- ]restricted|敏感|权限|受限|保护/.test(hint),
    notFound: /deleted|not found|does not exist|不存在|已删除/.test(hint),
  };
}

function failureFromErrors(value: Json, hasData: boolean): PostReadResult {
  const messages = Array.isArray(value.errors)
    ? value.errors.flatMap(item => {
        const error = obj(item);
        const code = text(obj(error?.extensions)?.code);
        const message = text(error?.message);
        return [code, message].filter(Boolean);
      }).join(' ').slice(0, 600)
    : '';
  const hint = messages.toLowerCase();
  if (/protected|not authori[sz]ed|forbidden|permission|blocked|withheld|敏感|权限|受限|保护/.test(hint)) {
    return { status: 'forbidden', error: '无权查看该帖子（可能受保护、受限或当前账号无权限）' };
  }
  if (/deleted|not found|does not exist|不存在|已删除/.test(hint)) {
    return { status: 'not-found', error: '帖子不存在、已删除或账号不可见' };
  }
  if (/unavailable|suspended|temporarily|try again|不可用|停用|冻结|暂时/.test(hint)) {
    return { status: 'unavailable', error: '帖子暂时不可用或无法确认状态，请稍后重试' };
  }
  if (hasData) {
    return { status: 'unavailable', error: 'X 返回的帖子数据无法解析，请稍后重试' };
  }
  return { status: 'unavailable', error: '无法读取该帖子，请稍后重试' };
}

function directEntryTweets(entry: Json): unknown[] {
  const content = obj(entry.content);
  if (!content) return [];
  const out: unknown[] = [];
  const take = (box: Json | null) => {
    const result = obj(obj(box?.tweet_results)?.result);
    if (result) out.push(result);
  };
  take(content);
  take(obj(content.itemContent));
  if (Array.isArray(content.items)) {
    for (const raw of content.items) {
      const item = obj(raw);
      take(obj(item?.itemContent));
      take(obj(obj(item?.item)?.itemContent));
    }
  }
  return out;
}

export function parsePostRead(
  value: unknown,
  expectedId: string,
  sampledAt?: string,
): PostReadResult {
  const root = obj(value);
  if (!root) return { status: 'unavailable', error: 'X 返回了无法识别的帖子数据' };
  const data = obj(root.data);
  const candidates: unknown[] = [];
  if (data) {
    for (const key of ['tweetResult', 'tweet_result', 'tweet_result_by_rest_id'] as const) {
      const box = obj(data[key]);
      if (box) {
        if (box.result !== undefined) candidates.push(box.result);
        else candidates.push(box);
      }
    }
    for (const tweet of tweetObjects(entriesOf(value))) {
      const id = text(tweet.rest_id) || text(tweet.id_str) || text(obj(tweet.legacy)?.id_str);
      if (id === expectedId) candidates.push(tweet);
    }
  }
  for (const candidate of candidates) {
    const node = obj(candidate);
    if (!node) continue;
    const tombstone = tombstoneMessage(node);
    if (tombstone) {
      if (tombstone.forbidden) {
        return { status: 'forbidden', error: tombstone.message || '无权查看该帖子' };
      }
      if (tombstone.notFound) {
        return { status: 'not-found', error: tombstone.message || '帖子不存在或已删除' };
      }
      return { status: 'unavailable', error: tombstone.message || '帖子暂时不可用' };
    }
    const parsed = postFromTweet(candidate, sampledAt, expectedId);
    if (parsed.mismatch) {
      return { status: 'unavailable', error: 'X 返回的帖子编号与链接不一致，未当作目标帖子' };
    }
    if (parsed.post) {
      const truncatedAtLimit = (parsed.post.content.text?.length ?? 0) >= TWEET_TEXT_LIMIT;
      return {
        status: parsed.post.content.textKind === 'excerpt' ? 'truncated' : 'ok',
        post: parsed.post,
        ...(parsed.post.content.textKind === 'excerpt'
          ? {
              error: truncatedAtLimit
                ? '正文超过 20,000 字，已截断，仅检查前 20,000 字'
                : 'X 仅返回了正文摘要或截断片段，仅检查可读部分',
            }
          : {}),
      };
    }
  }
  const fallback = failureFromErrors(root, !!data && (
    'tweetResult' in data || 'tweet_result' in data || 'tweet_result_by_rest_id' in data ||
    'threaded_conversation_with_injections_v2' in data
  ));
  return fallback;
}

export function parseHistoryPage(
  value: unknown,
  account: string,
  sinceMs: number,
  sampledAt: string,
): HistoryPageResult {
  const owner = account.toLowerCase();
  const timeline = timelineInstructions(value);
  const valid = timeline.found && !timeline.invalid;
  const entries = entriesFromArrays(timeline.arrays);
  let next: string | null = null;
  for (const entry of entries) {
    const cursor = cursorOf(entry);
    if (cursor) next = cursor;
  }
  if (!valid) return { items: [], next, valid: false, skipped: 0, cutoffReached: false };
  const items: XPostRecord[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  let sawOlder = false;
  let olderCount = 0;
  for (const entry of entries) {
    if (cursorOf(entry)) continue;
    for (const raw of directEntryTweets(entry)) {
      const node = obj(raw);
      if (!node) { skipped++; continue; }
      const parsed = postFromTweet(raw, sampledAt);
      let post = parsed.post;
      if (post) {
        if (post.author.handle.toLowerCase() !== owner || post.content.isRepost) {
          skipped++;
          continue;
        }
        if (seen.has(post.postId)) {
          skipped++;
          continue;
        }
        seen.add(post.postId);
        if (post.createdAt) {
          const at = Date.parse(post.createdAt);
          if (Number.isFinite(at) && at < sinceMs) {
            sawOlder = true;
            olderCount++;
            continue;
          }
        }
        items.push(post);
        continue;
      }
      const unwrapped = unwrapPost(raw);
      if (!unwrapped) { skipped++; continue; }
      const { tweet, wrapper } = unwrapped;
      const legacy = obj(tweet.legacy) ?? {};
      const id = text(tweet.rest_id) || text(tweet.id_str) || text(legacy.id_str);
      if (!idPattern.test(id)) { skipped++; continue; }
      const core = obj(tweet.core);
      const rawUser = obj(obj(core?.user_results)?.result) ?? obj(obj(tweet.user_results)?.result) ?? obj(tweet.user);
      const handle = text(obj(rawUser?.core)?.screen_name) || text(obj(rawUser?.legacy)?.screen_name) ||
        text(rawUser?.screen_name);
      if (handle && handle.toLowerCase() !== owner) {
        skipped++;
        continue;
      }
      const content = parseTweetContent(tweet);
      if (content.isRepost) {
        skipped++;
        continue;
      }
      if (seen.has(id)) {
        skipped++;
        continue;
      }
      const createdAt = isoDate(legacy.created_at) ?? isoDate(tweet.created_at) ??
        isoDate(obj(tweet.details)?.created_at_ms);
      seen.add(id);
      if (createdAt) {
        const at = Date.parse(createdAt);
        if (Number.isFinite(at) && at < sinceMs) {
          sawOlder = true;
          olderCount++;
          continue;
        }
      }
      const counts = obj(tweet.counts);
      items.push({
        postId: id,
        author: { handle: owner },
        ...(createdAt ? { createdAt } : {}),
        sampledAt,
        content,
        views: integer(obj(tweet.views)?.count) ?? integer(obj(tweet.view_count)?.count) ??
          integer(counts?.views) ?? integer(legacy.impression_count),
        likes: integer(legacy.favorite_count) ?? integer(tweet.favorite_count) ?? integer(counts?.favorite_count),
        replies: integer(legacy.reply_count) ?? integer(tweet.reply_count) ?? integer(counts?.reply_count),
        retweets: integer(legacy.retweet_count) ?? integer(tweet.retweet_count) ?? integer(counts?.retweet_count),
        officialNotices: officialNoticesOf(wrapper, tweet, legacy),
        url: `https://x.com/${owner}/status/${id}`,
      });
    }
  }
  const hasMore = !!next && next !== '0';
  return {
    items,
    next,
    valid,
    skipped,
    cutoffReached: sawOlder && items.length === 0 && (olderCount > 1 || !hasMore),
  };
}

export function latestEntryUrl(value: unknown): string | null {
  const entries = entriesOf(value);
  for (let i = entries.length - 1; i >= 0; i--) {
    const url = text(obj(entries[i]!.content)?.value);
    if (url) return url;
  }
  return null;
}

export function userListKey(side: 'followers' | 'following'): 'Followers' | 'Following' {
  return side === 'followers' ? 'Followers' : 'Following';
}

export const queryIds = {
  viewerQuery: 'sUuqkmiut_Gy0VhiipdyZw',
  viewerQueryFallback: 'sUuqkmiut_Gy0VhiipdyZw',
  followers: 'RE3xM4v1QcKYtlhEEcEuig',
  blueFollowers: '7lX_7P3z4p559FWOIeCwmg',
  following: '28TzLNUpOoduwH1w8n3vlw',
  userByScreenName: 'gFItwaarqCVk6mXBeVywRA',
  userByScreenNameFallback: 'AMIBMjtxEEATh4z8V9GtRg',
  userByScreenNameLegacy: '32pL5BWe9WKeSK1MoPvFQQ',
  userReplies: 'h-KouIis2bIeU7N4KW99sw',
  userOriginals: 'H4TPef4e8djoxcbc3j9F8g',
  userOriginalsFallback: 'keNl-IeO-93-eEGwf92lug',
  tweetResultByRestId: 'HJ9lpOL-ZlOk5CkCw0JW6Q',
  tweetDetail: '_8aYOgEDz35BrBcBal1-_w',
  notifications: 'zKYZSMsrh_LCHnDFT0R8zw',
  search: 'sWZ1gDRWJeyq091NSuyu8A',
} as const;

export const tweetResultFeatures = {
  creator_subscriptions_tweet_preview_api_enabled: true,
  premium_content_api_read_enabled: false,
  communities_web_enable_tweet_community_results_fetch: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  responsive_web_grok_analyze_button_fetch_trends_enabled: false,
  responsive_web_grok_analyze_post_followups_enabled: true,
  responsive_web_jetfuel_frame: false,
  responsive_web_grok_share_attachment_enabled: true,
  responsive_web_grok_annotations_enabled: true,
  articles_preview_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  view_counts_everywhere_api_enabled: true,
  longform_notetweets_consumption_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  tweet_awards_web_tipping_enabled: false,
  responsive_web_grok_show_grok_translated_post: false,
  responsive_web_grok_analysis_button_from_backend: true,
  creator_subscriptions_quote_tweet_preview_enabled: false,
  freedom_of_speech_not_reach_fetch_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: true,
  profile_label_improvements_pcf_label_in_post_enabled: true,
  responsive_web_profile_redirect_enabled: true,
  rweb_tipjar_consumption_enabled: true,
  verified_phone_label_enabled: false,
  responsive_web_grok_image_annotation_enabled: true,
  responsive_web_grok_imagine_annotation_enabled: true,
  responsive_web_grok_community_note_auto_translation_is_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  responsive_web_graphql_timeline_navigation_enabled: true,
  responsive_web_enhance_cards_enabled: false,
} as const;

export const tweetResultFieldToggles = {
  withArticleRichContentState: true,
  withArticlePlainText: true,
  withGrokAnalyze: false,
  withDisallowedReplyControls: false,
  withPayments: false,
  withAuxiliaryUserLabels: true,
} as const;

export const userByScreenNameFeatures = {
  hidden_profile_subscriptions_enabled: true,
  profile_label_improvements_pcf_label_in_post_enabled: true,
  responsive_web_profile_redirect_enabled: true,
  rweb_tipjar_consumption_enabled: false,
  responsive_web_graphql_exclude_directive_enabled: true,
  verified_phone_label_enabled: false,
  subscriptions_verification_info_is_identity_verified_enabled: true,
  subscriptions_verification_info_verified_since_enabled: true,
  highlights_tweets_tab_ui_enabled: true,
  responsive_web_twitter_article_notes_tab_enabled: true,
  subscriptions_feature_can_gift_premium: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_graphql_skip_user_profile_image_extensions_enabled: false,
  responsive_web_graphql_timeline_navigation_enabled: true,
  longform_notetweets_inline_media_enabled: false,
  longform_notetweets_rich_text_read_enabled: false,
  communities_web_enable_tweet_community_results_fetch: false,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: false,
  responsive_web_grok_analyze_button_fetch_trends_enabled: false,
  tweet_awards_web_tipping_enabled: false,
  articles_preview_enabled: false,
  responsive_web_jetfuel_frame: false,
  responsive_web_enhance_cards_enabled: false,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: false,
  creator_subscriptions_quote_tweet_preview_enabled: false,
  standardized_nudges_misinfo: false,
  view_counts_everywhere_api_enabled: false,
  rweb_video_timestamps_enabled: false,
  responsive_web_grok_analyze_post_followups_enabled: false,
  longform_notetweets_consumption_enabled: false,
  freedom_of_speech_not_reach_fetch_enabled: false,
  responsive_web_grok_share_attachment_enabled: false,
  responsive_web_grok_image_annotation_enabled: false,
  c9s_tweet_anatomy_moderator_badge_enabled: false,
  responsive_web_grok_analysis_button_from_backend: false,
  responsive_web_edit_tweet_api_enabled: false,
  premium_content_api_read_enabled: false,
  responsive_web_twitter_article_tweet_consumption_enabled: false,
} as const;

// Used only when X has not exposed a live Followers/Following request yet.
// The reader prefers the exact feature set captured from the current page.
export const userListFeatures = {
  rweb_video_screen_enabled: false,
  rweb_cashtags_enabled: true,
  responsive_web_jetfuel_supplementary_frame_enabled: false,
  profile_label_improvements_pcf_label_in_post_enabled: true,
  responsive_web_profile_redirect_enabled: true,
  rweb_tipjar_consumption_enabled: false,
  verified_phone_label_enabled: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_graphql_timeline_navigation_enabled: true,
  premium_content_api_read_enabled: false,
  communities_web_enable_tweet_community_results_fetch: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  responsive_web_grok_analyze_button_fetch_trends_enabled: false,
  responsive_web_grok_analyze_post_followups_enabled: true,
  rweb_cashtags_composer_attachment_enabled: true,
  responsive_web_jetfuel_frame: true,
  rweb_sports_post_context_enabled: true,
  x_elections_post_context_enabled: true,
  responsive_web_grok_share_attachment_enabled: true,
  responsive_web_grok_annotations_enabled: true,
  articles_preview_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  rweb_conversational_replies_downvote_enabled: false,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  view_counts_everywhere_api_enabled: true,
  longform_notetweets_consumption_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  content_disclosure_indicator_enabled: true,
  content_disclosure_ai_generated_indicator_enabled: true,
  responsive_web_grok_show_grok_translated_post: true,
  responsive_web_grok_analysis_button_from_backend: true,
  post_ctas_fetch_enabled: true,
  freedom_of_speech_not_reach_fetch_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: false,
  responsive_web_nested_quote_preview_enabled: true,
  responsive_web_grok_image_annotation_enabled: true,
  responsive_web_grok_imagine_annotation_enabled: true,
  responsive_web_made_on_x_label_enabled: false,
  responsive_web_grok_community_note_auto_translation_is_enabled: true,
  responsive_web_enhance_cards_enabled: false,
} as const;

// Captured from the current X web search response. The search operation
// validates its feature object independently from profile/list queries.
export const searchTimelineFeatures = {
  rweb_video_screen_enabled: false,
  rweb_cashtags_enabled: true,
  responsive_web_jetfuel_supplementary_frame_enabled: false,
  profile_label_improvements_pcf_label_in_post_enabled: true,
  responsive_web_profile_redirect_enabled: true,
  rweb_tipjar_consumption_enabled: false,
  verified_phone_label_enabled: false,
  creator_subscriptions_tweet_preview_api_enabled: true,
  responsive_web_graphql_timeline_navigation_enabled: true,
  premium_content_api_read_enabled: false,
  communities_web_enable_tweet_community_results_fetch: true,
  c9s_tweet_anatomy_moderator_badge_enabled: true,
  responsive_web_grok_analyze_button_fetch_trends_enabled: false,
  responsive_web_grok_analyze_post_followups_enabled: true,
  rweb_cashtags_composer_attachment_enabled: true,
  responsive_web_jetfuel_frame: true,
  rweb_sports_post_context_enabled: true,
  x_elections_post_context_enabled: true,
  responsive_web_grok_share_attachment_enabled: true,
  responsive_web_grok_annotations_enabled: true,
  articles_preview_enabled: true,
  responsive_web_edit_tweet_api_enabled: true,
  rweb_conversational_replies_downvote_enabled: false,
  graphql_is_translatable_rweb_tweet_is_translatable_enabled: true,
  view_counts_everywhere_api_enabled: true,
  longform_notetweets_consumption_enabled: true,
  responsive_web_twitter_article_tweet_consumption_enabled: true,
  content_disclosure_indicator_enabled: true,
  content_disclosure_ai_generated_indicator_enabled: true,
  responsive_web_grok_show_grok_translated_post: true,
  responsive_web_grok_analysis_button_from_backend: true,
  post_ctas_fetch_enabled: true,
  freedom_of_speech_not_reach_fetch_enabled: true,
  standardized_nudges_misinfo: true,
  tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled: true,
  longform_notetweets_rich_text_read_enabled: true,
  longform_notetweets_inline_media_enabled: false,
  responsive_web_nested_quote_preview_enabled: true,
  responsive_web_grok_image_annotation_enabled: true,
  responsive_web_grok_imagine_annotation_enabled: true,
  responsive_web_made_on_x_label_enabled: false,
  responsive_web_grok_community_note_auto_translation_is_enabled: true,
  responsive_web_enhance_cards_enabled: false,
} as const;

export function mergeUsers(...lists: XUser[][]): XUser[] {
  const map = new Map<string, XUser>();
  for (const list of lists) for (const user of list) {
    const old = map.get(user.id);
    if (!old) { map.set(user.id, user); continue; }
    map.set(user.id, {
      ...old,
      name: user.name || old.name,
      avatar: user.avatar || old.avatar,
      badge: user.badge === 'unknown' ? old.badge : user.badge,
      following: user.following ?? old.following,
      followedBy: user.followedBy ?? old.followedBy,
      restricted: old.restricted || user.restricted,
      ...((old.zero || user.zero) ? {zero: true} : {}),
    });
  }
  return [...map.values()];
}
