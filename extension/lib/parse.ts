import type { Observation, VerifiedType } from './metrics';
import { parseTweetContent, TWEET_TEXT_LIMIT, type TweetContent } from './tweet-content.ts';

type Json = Record<string, unknown>;

function isObj(v: unknown): v is Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function num(v: unknown): number | null {
  const value = typeof v === 'string' && v.trim() !== '' ? Number(v) : v;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function walk(value: unknown, out: Json[]): void {
  if (Array.isArray(value)) {
    for (const v of value) walk(v, out);
    return;
  }
  if (!isObj(value)) return;
  out.push(value);
  for (const v of Object.values(value)) walk(v, out);
}

function parseCreatedAt(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

interface UserInfo {
  id: string | null;
  username: string | null;
  followers: number | null;
  verifiedType: VerifiedType;
}

function userInfoOf(obj: Json): UserInfo | null {
  const raw = isObj(obj.author) ? obj.author : null;
  const core = obj.core;
  let user: Json | null = raw;
  if (!user && isObj(core)) {
    const result = core.user_results;
    if (isObj(result) && isObj(result.result)) user = result.result;
  }
  if (!user) return null;

  const legacy = isObj(user.legacy) ? user.legacy : null;
  const userCore = isObj(user.core) ? user.core : null;
  const rel = isObj(user.relationship_counts) ? user.relationship_counts : null;
  const verification = isObj(user.verification) ? user.verification : null;

  const declared = str(legacy?.verified_type) ?? str(user.verified_type);
  let verifiedType: VerifiedType = 'unknown';
  if (declared === 'blue' || declared === 'business' || declared === 'government') {
    verifiedType = declared;
  } else if (user.is_blue_verified === true) {
    verifiedType = 'blue';
  } else if (verification?.verified === false || legacy?.verified === false || user.verified === false) {
    verifiedType = 'none';
  }

  return {
    id: str(user.rest_id) ?? str(user.id_str) ?? str(legacy?.id_str),
    username: str(userCore?.screen_name) ?? str(legacy?.screen_name) ?? str(user.screen_name),
    followers: num(legacy?.followers_count) ?? num(rel?.followers) ?? num(user.followers_count),
    verifiedType,
  };
}

function extractPost(obj: Json, source: string, sampledAt: string): Observation | null {
  const legacy = isObj(obj.legacy) ? obj.legacy : isObj(obj.tweet) ? obj.tweet : null;
  if (!legacy) return null;
  if (obj.__typename && obj.__typename !== 'Tweet') return null;
  if (isObj(legacy.retweeted_status_result)) return null;
  const postId = str(obj.rest_id) ?? str(legacy.id_str);
  if (!postId) return null;
  const createdAt = parseCreatedAt(legacy.created_at);
  if (!createdAt) return null;
  const viewsObj = isObj(obj.views) ? obj.views : null;
  const views = num(viewsObj?.count) ?? num(legacy.impression_count);
  if (views === null) return null;
  const pm = isObj(legacy.public_metrics) ? legacy.public_metrics : null;
  const user = userInfoOf(obj);
  const content = parseTweetContent(obj);
  return {
    postId,
    authorId: user?.id ?? postId,
    username: user?.username ?? 'unknown',
    verifiedType: user?.verifiedType ?? 'unknown',
    followers: user?.followers ?? null,
    createdAt,
    sampledAt,
    source,
    views,
    likes: num(pm?.favorite_count) ?? num(legacy.favorite_count),
    replies: num(pm?.reply_count) ?? num(legacy.reply_count),
    retweets: num(pm?.retweet_count) ?? num(legacy.retweet_count),
    ...content,
    replyTotal: 0,
    repliesRead: 0,
    duplicateRender: false,
  };
}

export function sourceFromUrl(url: string): string {
  const path = new URL(url, 'https://x.com').pathname;
  if (/^\/\w+\/status\/\d+/.test(path)) return 'detail';
  if (/^\/search\/?$/.test(path)) return 'search';
  if (path === '/home' || path === '/') return 'home';
  if (/^\/(explore|settings|notifications|messages|compose|i)(\/|$)/.test(path)) return 'other';
  return /^\/\w{1,15}\/?$/.test(path) ? 'profile' : 'other';
}

const COMPACT_UNITS: Record<string, number> = {
  K: 1_000,
  M: 1_000_000,
  B: 1_000_000_000,
  '万': 10_000,
  '亿': 100_000_000,
  '億': 100_000_000,
};

export function parseCompactNumber(text: string): number | null {
  const m = text.trim().match(/^([\d][\d,]*(?:\.\d+)?)\s*([KMB万亿億])?/i);
  if (!m) return null;
  const base = Number(m[1]!.replace(/,/g, ''));
  if (!Number.isFinite(base)) return null;
  return Math.round(base * (m[2] ? COMPACT_UNITS[m[2].toUpperCase()]! : 1));
}

export type MetricKind = 'views' | 'likes' | 'replies' | 'reposts';

const METRIC_WORDS: Record<MetricKind, string> = {
  views: 'views?|次?查看|次?浏览|次?观看|次?觀看|次?瀏覽|表示回数',
  likes: 'likes?|次喜欢|次?点赞|喜欢|個喜歡',
  replies: 'replies|reply|条回复|回复',
  reposts: 'reposts?|retweets?|次转帖|次转发|次?轉發|转帖|转发',
};

export function metricFromLabels(labels: Iterable<string>, kind: MetricKind): number | null {
  const re = new RegExp(`^([\\d][\\d,]*(?:\\.\\d+)?)\\s*([KMB万亿億])?\\s*(?:${METRIC_WORDS[kind]})`, 'i');
  for (const label of labels) {
    const m = label.trim().match(re);
    if (!m) continue;
    const base = Number(m[1]!.replace(/,/g, ''));
    if (!Number.isFinite(base)) continue;
    return Math.round(base * (m[2] ? COMPACT_UNITS[m[2].toUpperCase()]! : 1));
  }
  return null;
}

export interface DomTweetFields {
  postId: string;
  username: string;
  createdAt: string;
  verified: boolean;
  views: number;
  likes: number | null;
  replies: number | null;
  retweets: number | null;
  text?: string;
  textKind?: TweetContent['textKind'];
  language?: string;
  links?: string[];
  mediaAlt?: string[];
  hasMedia?: boolean;
  quoteId?: string;
  parentId?: string;
  isReply?: boolean;
  isQuote?: boolean;
  isRepost?: boolean;
}

export function domObservation(f: DomTweetFields, source: string, sampledAt: string): Observation {
  const text = typeof f.text === 'string' ? f.text.slice(0, TWEET_TEXT_LIMIT) : undefined;
  return {
    postId: f.postId,
    authorId: f.username,
    username: f.username,
    verifiedType: f.verified ? 'blue' : 'none',
    followers: null,
    createdAt: f.createdAt,
    sampledAt,
    source,
    views: f.views,
    likes: f.likes,
    replies: f.replies,
    retweets: f.retweets,
    ...(text ? { text, excerpt: text.slice(0, 180) } : {}),
    textKind: f.textKind ?? (text ? 'excerpt' : 'unavailable'),
    ...(f.language ? { language: f.language } : {}),
    ...(f.links?.length ? { links: f.links.slice() } : {}),
    ...(f.mediaAlt?.length ? { mediaAlt: f.mediaAlt.slice() } : {}),
    ...(typeof f.hasMedia === 'boolean' ? { hasMedia: f.hasMedia } : {}),
    ...(f.quoteId ? { quoteId: f.quoteId } : {}),
    ...(f.parentId ? { parentId: f.parentId } : {}),
    ...(typeof f.isReply === 'boolean' ? { isReply: f.isReply } : {}),
    ...(typeof f.isQuote === 'boolean' ? { isQuote: f.isQuote } : {}),
    ...(typeof f.isRepost === 'boolean' ? { isRepost: f.isRepost } : {}),
    replyTotal: 0,
    repliesRead: 0,
    duplicateRender: false,
  };
}

export function extractObservations(json: unknown, source: string, sampledAt: string): Observation[] {
  const objects: Json[] = [];
  walk(json, objects);
  const seen = new Set<string>();
  const out: Observation[] = [];
  for (const obj of objects) {
    const observation = extractPost(obj, source, sampledAt);
    if (!observation || seen.has(observation.postId)) continue;
    seen.add(observation.postId);
    out.push(observation);
  }
  return out;
}
