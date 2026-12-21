const API_BASE = 'https://api.feedsieve.win';
const COUNT_MAX = 1e12;
const MIN_TIMESTAMP = Date.UTC(2006, 0, 1);
const IMAGE_PREFIXES = [
  '/profile_images/',
  '/media/',
  '/amplify_video_thumb/',
  '/ext_tw_video_thumb/',
  '/tweet_video_thumb/',
];

export const FEEDSIEVE_CACHE = {
  hot: 'feedsieve:hot',
  creators: 'feedsieve:creators',
} as const;

export type GlobalHotPost = {
  postId: string;
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  mediaUrl?: string;
  verified?: boolean;
  followers?: number;
  createdAt: number;
  snippet?: string;
  lang?: string;
  views: number;
  likes?: number;
  retweets?: number;
  replies?: number;
  quotes?: number;
  bookmarks?: number;
  velocity: number;
  breakout: number | null;
  heat: number;
  rank: number;
  listedAt?: number;
  rankDelta?: number | null;
};

export type GlobalHotBoards = {
  generatedAt: number;
  windowHours: number;
  minReporters: number;
  posts: GlobalHotPost[];
  day: GlobalHotPost[];
};

export type HottestCreator = {
  handle: string;
  displayName?: string;
  avatarUrl?: string;
  verified?: boolean;
  followers?: number;
  followingCount?: number;
  tweets?: number;
  joinedAt?: number;
  lang?: string;
  sample: number;
  medianViews: number;
  medianLikes: number;
  outlierRate: number;
  breakout: number | null;
  saveRate: number | null;
  lastPostAt: number;
};

export type CreatorLeaderboard = {
  generatedAt: number;
  windowDays: number;
  minSample: number;
  creators: HottestCreator[];
};

export type FeedsieveCache<T> = {
  cachedAt: number;
  data: T;
};

type Json = Record<string, unknown>;

function object(value: unknown): Json | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Json : null;
}

function whole(value: unknown, max = COUNT_MAX): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max
    ? value
    : undefined;
}

function finite(value: unknown, max = 1e12): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max
    ? value
    : undefined;
}

function timestamp(value: unknown, now: number): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) &&
    value >= MIN_TIMESTAMP && value <= now + 300_000 ? value : undefined;
}

function handleValue(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const handle = value.toLowerCase();
  return /^[a-z0-9_]{1,15}$/.test(handle) ? handle : undefined;
}

function cleanText(value: unknown, max: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return text ? text.slice(0, max) : undefined;
}

function displayName(value: unknown): string | undefined {
  const name = cleanText(value, 64);
  if (!name || /^\{\{[^}]{1,80}\}\}$/.test(name)) return undefined;
  return name;
}

function imageUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 500) return undefined;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.hostname !== 'pbs.twimg.com' ||
        url.port || url.username || url.password || url.search || url.hash ||
        value.includes('..') || !IMAGE_PREFIXES.some(prefix => url.pathname.startsWith(prefix)) ||
        !/^[A-Za-z0-9._/-]+$/.test(url.pathname)) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

function language(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-z]{2,3}(?:-[a-z]{2,4})?$/i.test(value)
    ? value.toLowerCase()
    : undefined;
}

function parseHotPost(value: unknown, now: number): GlobalHotPost | null {
  const row = object(value);
  if (!row) return null;
  const postId = typeof row.postId === 'string' && /^[1-9]\d{0,19}$/.test(row.postId)
    ? row.postId
    : undefined;
  const handle = handleValue(row.handle);
  const createdAt = timestamp(row.createdAt, now);
  const views = whole(row.views);
  const velocity = finite(row.velocity, 1e9);
  const breakout = row.breakout === null ? null : finite(row.breakout, 1e9);
  const heat = finite(row.heat, 1e12);
  const rank = whole(row.rank, 1000);
  if (!postId || !handle || createdAt === undefined || views === undefined ||
      velocity === undefined || breakout === undefined || heat === undefined ||
      rank === undefined || rank === 0) return null;
  const out: GlobalHotPost = {
    postId, handle, createdAt, views, velocity, breakout, heat, rank,
  };
  const name = displayName(row.displayName);
  if (name) out.displayName = name;
  const avatar = imageUrl(row.avatarUrl);
  if (avatar) out.avatarUrl = avatar;
  const media = imageUrl(row.mediaUrl);
  if (media) out.mediaUrl = media;
  if (typeof row.verified === 'boolean') out.verified = row.verified;
  for (const key of ['followers', 'likes', 'retweets', 'replies', 'quotes', 'bookmarks'] as const) {
    const count = whole(row[key]);
    if (count !== undefined) out[key] = count;
  }
  const snippet = cleanText(row.snippet, 280);
  if (snippet) out.snippet = snippet;
  const lang = language(row.lang);
  if (lang) out.lang = lang;
  const listedAt = timestamp(row.listedAt, now);
  if (listedAt !== undefined) out.listedAt = listedAt;
  if (row.rankDelta === null) out.rankDelta = null;
  else if (typeof row.rankDelta === 'number' && Number.isSafeInteger(row.rankDelta) &&
      Math.abs(row.rankDelta) <= 1000) out.rankDelta = row.rankDelta;
  return out;
}

export function parseGlobalHot(raw: unknown, now = Date.now()): GlobalHotBoards | null {
  const root = object(raw);
  if (!root || !Array.isArray(root.posts) || !Array.isArray(root.day)) return null;
  // Cache entries already use the parsed field names. Accepting both shapes
  // keeps stored boards usable while still rebuilding every row below.
  const generatedAt = timestamp(root.generated_at ?? root.generatedAt, now);
  const windowHours = whole(root.window_hours ?? root.windowHours, 168);
  const minReporters = whole(root.min_reporters ?? root.minReporters, 1000);
  if (generatedAt === undefined || !windowHours || !minReporters) return null;
  const parse = (list: unknown[], limit: number) => list.slice(0, limit)
    .map(item => parseHotPost(item, now))
    .filter((item): item is GlobalHotPost => item !== null);
  return {
    generatedAt,
    windowHours,
    minReporters,
    posts: parse(root.posts, 100),
    day: parse(root.day, 50),
  };
}

function parseCreator(value: unknown, now: number): HottestCreator | null {
  const row = object(value);
  if (!row) return null;
  const handle = handleValue(row.handle);
  const sample = whole(row.sample, 1_000_000);
  const medianViews = whole(row.medianViews);
  const medianLikes = whole(row.medianLikes);
  const outlierRate = finite(row.outlierRate, 1);
  const lastPostAt = timestamp(row.lastPostAt, now);
  if (!handle || sample === undefined || medianViews === undefined || medianLikes === undefined ||
      outlierRate === undefined || lastPostAt === undefined) return null;
  const out: HottestCreator = {
    handle,
    sample,
    medianViews,
    medianLikes,
    outlierRate,
    breakout: row.breakout === null ? null : finite(row.breakout, 1e9) ?? null,
    saveRate: row.saveRate === null ? null : finite(row.saveRate, 1) ?? null,
    lastPostAt,
  };
  const name = displayName(row.displayName);
  if (name) out.displayName = name;
  const avatar = imageUrl(row.avatarUrl);
  if (avatar) out.avatarUrl = avatar;
  if (typeof row.verified === 'boolean') out.verified = row.verified;
  for (const key of ['followers', 'followingCount', 'tweets'] as const) {
    const count = whole(row[key]);
    if (count !== undefined) out[key] = count;
  }
  const joinedAt = timestamp(row.joinedAt, now);
  if (joinedAt !== undefined) out.joinedAt = joinedAt;
  const lang = language(row.lang);
  if (lang) out.lang = lang;
  return out;
}

export function parseCreators(raw: unknown, now = Date.now()): CreatorLeaderboard | null {
  const root = object(raw);
  if (!root || !Array.isArray(root.creators)) return null;
  const generatedAt = timestamp(root.generated_at ?? root.generatedAt, now);
  const windowDays = whole(root.window_days ?? root.windowDays, 3650);
  const minSample = whole(root.min_sample ?? root.minSample, 1_000_000);
  if (generatedAt === undefined || !windowDays || !minSample) return null;
  return {
    generatedAt,
    windowDays,
    minSample,
    creators: root.creators.slice(0, 200)
      .map(item => parseCreator(item, now))
      .filter((item): item is HottestCreator => item !== null),
  };
}

export function creatorName(creator: HottestCreator): string {
  return creator.displayName || '@' + creator.handle;
}

export function formatMultipleText(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return '—';
  if (value < 0.1) return '<0.1×';
  return `${value >= 10 ? Math.round(value) : value.toFixed(1)}×`;
}

export function packCache<T>(data: T, now = Date.now()): FeedsieveCache<T> {
  return { cachedAt: now, data };
}

export function unpackCache<T>(
  raw: unknown,
  parse: (value: unknown) => T | null,
  now = Date.now(),
): { data: T; cachedAt: number } | null {
  const root = object(raw);
  if (!root || typeof root.cachedAt !== 'number' || !Number.isSafeInteger(root.cachedAt) ||
      root.cachedAt <= 0 || root.cachedAt > now + 300_000) return null;
  const data = parse(root.data);
  return data ? { data, cachedAt: root.cachedAt } : null;
}

async function getJson(path: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(API_BASE + path, {
    method: 'GET',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    cache: 'default',
    headers: { Accept: 'application/json' },
    ...(signal ? { signal } : {}),
  });
  if (!response.ok) throw Error('http-' + response.status);
  return response.json();
}

export async function fetchGlobalHot(signal?: AbortSignal): Promise<GlobalHotBoards> {
  const data = parseGlobalHot(await getJson('/v1/hot', signal));
  if (!data) throw Error('invalid-hot');
  return data;
}

export async function fetchCreators(signal?: AbortSignal): Promise<CreatorLeaderboard> {
  const data = parseCreators(await getJson('/v1/profile-leaderboard', signal));
  if (!data) throw Error('invalid-creators');
  return data;
}
