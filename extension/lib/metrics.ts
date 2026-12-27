export type VerifiedType = 'blue' | 'business' | 'government' | 'none' | 'unknown';
export type Mode = 'early' | 'validated' | 'lowFan';
export type RankKind = 'growth' | 'views' | 'multiplier' | 'potential';
export type TweetTextKind = 'full' | 'excerpt' | 'unavailable';

export interface Observation {
  excerpt?:string;
  text?:string;
  textKind?:TweetTextKind;
  language?:string;
  links?:string[];
  mediaAlt?:string[];
  hasMedia?:boolean;
  quoteId?:string;
  isReply?:boolean;
  isQuote?:boolean;
  isRepost?:boolean;
  postId: string;
  authorId: string;
  avatar?: string;
  username: string;
  verifiedType: VerifiedType;
  followers: number | null;
  createdAt: string;
  sampledAt: string;
  updatedAt?: string;
  followersAt?: string;
  source: string;
  views: number;
  likes: number | null;
  replies: number | null;
  retweets: number | null;
  replyTotal: number;
  repliesRead: number;
  duplicateRender: boolean;
  deep?: boolean;
  reach?: Record<string,number>;
  parentId?: string;
  seenAt?: string | null;
}

export interface Thresholds {
  lowFanMax: number;
  multiplierMin: number;
  hotViewsMin: number;
  burstHours: number;
  hotHours:number;
  earlyViews:number;
  earlySpeed:number;
  megaViews:number;
}

export interface SingleMetrics {
  ageHours: number | null;
  multiplier: number | null;
  engagementRate: number | null;
  avgSpeed: number | null;
}

export interface Row {
  post: Observation;
  s: SingleMetrics;
  speed: number | null;
  hasGrowth: boolean;
  observations: number;
  score: number | null;
}

export interface Interval {
  gain: number | null;
  speed: number | null;
  hours: number;
  reason: string | null;
}

export interface CompareResult {
  eligible: number;
  postShare: number;
  viewSum: { blue: number; none: number };
  viewShare: number | null;
  mean: number | null;
  median: number | null;
  excluded: number;
}

export const defaultThresholds: Thresholds = {
  lowFanMax: 5000,
  multiplierMin: 20,
  hotViewsMin: 10000,
  burstHours: 2, hotHours:24, earlyViews:5000, earlySpeed:10000, megaViews:1000000,
};

const HOUR = 3_600_000;

export function show(v: number | null | undefined): string {
  return v === null || v === undefined || Number.isNaN(v) ? '—' : String(v);
}

export function fixed(v: number | null, digits: number): string {
  return v === null ? '—' : v.toFixed(digits);
}

function hoursBetween(a: string, b: string): number {
  return (Date.parse(b) - Date.parse(a)) / HOUR;
}

export function single(o: Observation): SingleMetrics {
  const ageMs = Date.parse(o.sampledAt) - Date.parse(o.createdAt);
  const ageHours = Number.isFinite(ageMs) && ageMs > 0 ? ageMs / HOUR : null;
  const followers = o.followers;
  const multiplier = followers !== null && followers > 0 ? o.views / followers : null;
  const parts = [o.likes, o.replies, o.retweets];
  const engagementOk = parts.every(v => typeof v === 'number') && o.views > 0;
  const engagementRate = engagementOk
    ? ((parts[0] ?? 0) + (parts[1] ?? 0) + (parts[2] ?? 0)) / o.views * 100
    : null;
  const avgSpeed = ageHours !== null && ageHours > 0 ? o.views / ageHours : null;
  return { ageHours, multiplier, engagementRate, avgSpeed };
}

export function interval(a: Observation, b: Observation): Interval {
  const first = a.sampledAt <= b.sampledAt ? a : b;
  const last = first === a ? b : a;
  const dt = hoursBetween(first.sampledAt, last.sampledAt);
  if (!Number.isFinite(dt) || dt <= 0) return { gain: null, speed: null, hours: dt, reason: 'same-time' };
  if (last.views < first.views) return { gain: null, speed: null, hours: dt, reason: 'rollback' };
  return {
    gain: last.views - first.views,
    speed: (last.views - first.views) / dt,
    hours: dt,
    reason: null,
  };
}

function groupByPost(list: Observation[]): Map<string, Observation[]> {
  const map = new Map<string, Observation[]>();
  for (const o of list) {
    if (o.duplicateRender) continue;
    if (!map.has(o.postId)) map.set(o.postId, []);
    map.get(o.postId)!.push(o);
  }
  for (const arr of map.values()) {
    arr.sort((a, b) => a.sampledAt.localeCompare(b.sampledAt));
  }
  return map;
}

export function enrich(list: Observation[], now = Date.now()): Row[] {
  return [...groupByPost(list).values()].map(rows => {
    const post = rows[rows.length - 1]!;
    const s = single(post);
    const age = (now - Date.parse(post.createdAt)) / HOUR;
    s.ageHours = age > 0 ? age : null;
    let speed = s.avgSpeed;
    let hasGrowth = false;
    if (rows.length >= 2) {
      const i = interval(rows[rows.length - 2]!, post);
      if (i.reason === null && i.gain! > 0 && i.hours <= 1 && now - Date.parse(post.sampledAt) <= HOUR) {
        speed = i.speed;
        hasGrowth = true;
      }
    }
    return {
      post,
      s,
      speed,
      hasGrowth,
      observations: rows.length,
      score: null,
    };
  });
}

export function classify(row: Row, t: Thresholds): string[] {
  const labels: string[] = [];
  const known = row.post.followers !== null;
  if (
    known && row.post.followers! < t.lowFanMax &&
    row.post.views > t.hotViewsMin &&
    row.s.multiplier !== null && row.s.multiplier > t.multiplierMin &&
    row.s.ageHours !== null && row.s.ageHours <= t.hotHours
  ) {
    labels.push('低粉爆款');
  }
  if (
    row.s.ageHours !== null && row.s.ageHours < t.burstHours &&
    row.post.views > t.earlyViews && row.s.avgSpeed !== null && row.s.avgSpeed > t.earlySpeed
  ) {
    labels.push(row.hasGrowth ? '正在爆发' : '早期潜力');
  }
  if (row.post.views > t.megaViews) labels.push('超级爆款');
  return labels;
}

const WEIGHTS: Record<Mode, Record<string, number>> = {
  early: { speed: 0.30, multiplier: 0.25, freshness: 0.20, engagement: 0.15, history: 0.10 },
  validated: { speed: 0.10, multiplier: 0.20, freshness: 0.10, engagement: 0.25, history: 0.35 },
  lowFan: { speed: 0.20, multiplier: 0.40, freshness: 0.15, engagement: 0.10, history: 0.15 },
};

export function weightsFor(mode: Mode, useHistory = false, omitMultiplier = false, custom?: Record<string,number>): Record<string, number> {
  const w = { ...(custom ?? WEIGHTS[mode]) };
  for(const k of Object.keys(w)) if(!w[k]) delete w[k];
  if (omitMultiplier) delete w.multiplier;
  if (!useHistory) delete w.history;
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  if (!sum) return {};
  for (const k of Object.keys(w)) w[k] = w[k]! / sum;
  return w;
}

function normalize(vals: number[]): (v: number | null) => number | null {
  if (!vals.length) return () => null;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  return v => v === null ? null : (max === min ? 50 : (v - min) / (max - min) * 100);
}

function metricOf(r: Row, k: string): number | null {
  if (k === 'speed') return r.speed;
  if (k === 'multiplier') return r.s.multiplier;
  if (k === 'freshness') return r.s.ageHours === null ? null : 1 / (1 + r.s.ageHours);
  if (k === 'engagement') return r.s.engagementRate;
  return null;
}

export function omitMultiplier(rows: Row[], mode: Mode) {
  return mode !== 'lowFan' && !rows.some(r => r.s.multiplier !== null);
}

export function scoreAll(rows: Row[], mode: Mode, custom?: Record<string,number>): Row[] {
  const w = weightsFor(mode, false, omitMultiplier(rows, mode),custom);
  if (!Object.keys(w).length) return rows.map(r=>({...r,score:null}));
  const keys = Object.keys(w);
  const norms: Record<string, (v: number | null) => number | null> = {};
  for (const k of keys) {
    norms[k] = normalize(rows.map(r => metricOf(r, k)).filter(v => v !== null));
  }
  return rows.map(r => {
    let total = 0;
    for (const k of keys) {
      const v = metricOf(r, k);
      if (v === null) return { ...r, score: null };
      total += norms[k]!(v)! * w[k]!;
    }
    return { ...r, score: total };
  });
}

export function rank(rows: Row[], kind: RankKind): Row[] {
  const value = (r: Row): number | null => {
    if (kind === 'growth') return r.hasGrowth ? r.speed : null;
    if (kind === 'views') return r.post.views;
    if (kind === 'multiplier') return r.s.multiplier;
    return r.score;
  };
  const list = rows
    .map(r => ({ r, v: value(r) }))
    .filter(x => x.v !== null)
    .sort((a, b) => b.v! - a.v!)
    .map(x => x.r);
  return list.slice(0, 10);
}

export function medianViews(posts: Observation[]) {
  const sorted=posts.map(p=>p.views).sort((a,b)=>a-b);
  const mid=Math.floor(sorted.length/2);
  return !sorted.length ? null : sorted.length%2 ? sorted[mid]! : (sorted[mid-1]!+sorted[mid]!)/2;
}

export function compare(posts: Observation[]): CompareResult {
  const eligible = posts.filter(p => p.verifiedType === 'blue' || p.verifiedType === 'none');
  const blue = eligible.filter(p => p.verifiedType === 'blue');
  const sum = (arr: Observation[]) => arr.reduce((t, p) => t + p.views, 0);
  const total = sum(eligible);
  return {
    eligible: eligible.length,
    postShare: eligible.length ? blue.length / eligible.length : 0,
    viewSum: { blue: sum(blue), none: sum(eligible) - sum(blue) },
    viewShare: total === 0 ? null : sum(blue) / total,
    mean: blue.length === 0 ? null : sum(blue) / blue.length,
    median:medianViews(blue),
    excluded: posts.length - eligible.length,
  };
}

export function coverage(rows: Row[]): { known: number; total: number } {
  const authors = new Map<string, number | null>();
  for (const r of rows) authors.set(r.post.authorId, r.post.followers);
  const known = [...authors.values()].filter(f => f !== null).length;
  return { known, total: authors.size };
}

export function formatNumber(v: number | null | undefined): string {
  if (v === null || v === undefined || Number.isNaN(v)) return '—';
  return Math.round(v).toLocaleString('en-US');
}
