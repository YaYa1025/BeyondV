import { test } from 'node:test';
import assert from 'node:assert/strict';

const HOUR = 3_600_000;

const at = (h, m = 0) => `2026-12-17T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00.000Z`;

function obs(o = {}) {
  return {
    postId: 'p1', authorId: 'a1', username: 'u1', verifiedType: 'none', followers: 500,
    createdAt: at(11, 50), sampledAt: at(12, 5), source: 'for-you',
    views: 8000, likes: 320, replies: 32, retweets: 86, replyTotal: 100, repliesRead: 12,
    duplicateRender: false, ...o
  };
}

function show(v) {
  return v === null || v === undefined || Number.isNaN(v) ? '—' : String(v);
}

function hoursBetween(a, b) {
  return (Date.parse(b) - Date.parse(a)) / HOUR;
}

function single(o) {
  const ageMs = Date.parse(o.sampledAt) - Date.parse(o.createdAt);
  const ageHours = Number.isFinite(ageMs) && ageMs > 0 ? ageMs / HOUR : null;
  const hasFollowers = o.followers !== null && o.followers !== undefined;
  const multiplier = hasFollowers && o.followers > 0 ? o.views / o.followers : null;
  const parts = [o.likes, o.replies, o.retweets];
  const engagementOk = parts.every(v => typeof v === 'number') && o.views > 0;
  const engagementRate = engagementOk ? (parts[0] + parts[1] + parts[2]) / o.views * 100 : null;
  const avgSpeed = ageHours !== null && ageHours > 0 ? o.views / ageHours : null;
  return { ageHours, multiplier, engagementRate, avgSpeed };
}

function interval(a, b) {
  const first = a.sampledAt <= b.sampledAt ? a : b;
  const last = first === a ? b : a;
  const dt = hoursBetween(first.sampledAt, last.sampledAt);
  if (dt <= 0) return { gain: null, speed: null, hours: dt, reason: 'same-time' };
  if (last.views < first.views) return { gain: null, speed: null, hours: dt, reason: 'rollback' };
  return { gain: last.views - first.views, speed: (last.views - first.views) / dt, hours: dt, reason: null };
}

function groupByPost(list) {
  const map = new Map();
  for (const o of list) {
    if (o.duplicateRender) continue;
    if (!map.has(o.postId)) map.set(o.postId, []);
    map.get(o.postId).push(o);
  }
  for (const arr of map.values()) arr.sort((a, b) => a.sampledAt.localeCompare(b.sampledAt));
  return map;
}

function enrich(list) {
  return [...groupByPost(list).values()].map(rows => {
    const post = rows[rows.length - 1];
    const s = single(post);
    let speed = s.avgSpeed;
    let hasGrowth = false;
    if (rows.length >= 2) {
      const i = interval(rows[rows.length - 2], post);
      if (i.reason === null) {
        speed = i.speed;
        hasGrowth = true;
      }
    }
    return { post, s, speed, hasGrowth, observations: rows.length };
  });
}

function intervals(list) {
  const out = [];
  for (let i = 1; i < list.length; i++) out.push(interval(list[i - 1], list[i]));
  return out;
}

function classify(post, hasGrowth = false) {
  const s = single(post);
  const labels = [];
  const known = post.followers !== null && post.followers !== undefined;
  if (known && post.followers < 5000 && post.views > 10000 && s.multiplier !== null &&
      s.multiplier > 20 && s.ageHours !== null && s.ageHours <= 24) labels.push('低粉爆款');
  if (s.ageHours !== null && s.ageHours < 2 && post.views > 5000 && s.avgSpeed !== null &&
      s.avgSpeed > 10000) labels.push(hasGrowth ? '正在爆发' : '早期潜力');
  if (post.views > 1_000_000) labels.push('超级爆款');
  return labels;
}

const WEIGHTS = {
  early: { speed: 0.30, multiplier: 0.25, freshness: 0.20, engagement: 0.15, history: 0.10 },
  validated: { speed: 0.10, multiplier: 0.20, freshness: 0.10, engagement: 0.25, history: 0.35 },
  lowFan: { speed: 0.20, multiplier: 0.40, freshness: 0.15, engagement: 0.10, history: 0.15 }
};

function weightsFor(mode, useHistory = false) {
  const w = { ...WEIGHTS[mode] };
  if (!useHistory) delete w.history;
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  for (const k of Object.keys(w)) w[k] = w[k] / sum;
  return w;
}

function normalize(vals) {
  if (!vals.length) return () => null;
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  return v => v === null || v === undefined ? null : (max === min ? 50 : (v - min) / (max - min) * 100);
}

function metricOf(r, k) {
  if (k === 'speed') return r.speed;
  if (k === 'multiplier') return r.s.multiplier;
  if (k === 'freshness') return r.s.ageHours === null ? null : 1 / (1 + r.s.ageHours);
  if (k === 'engagement') return r.s.engagementRate;
  return null;
}

function scoreAll(rows, mode = 'early') {
  const w = weightsFor(mode, false);
  const keys = Object.keys(w);
  const norms = {};
  for (const k of keys) norms[k] = normalize(rows.map(r => metricOf(r, k)).filter(v => v !== null));
  return rows.map(r => {
    let total = 0;
    for (const k of keys) {
      const v = metricOf(r, k);
      if (v === null) return { ...r, score: null };
      total += norms[k](v) * w[k];
    }
    return { ...r, score: total };
  });
}

function rank(rows, kind) {
  const value = r => kind === 'growth' ? r.speed : kind === 'views' ? r.post.views :
    kind === 'multiplier' ? r.s.multiplier : r.score;
  let list = kind === 'growth' ? rows.filter(r => r.hasGrowth && r.speed !== null) : rows;
  list = list.filter(r => value(r) !== null && value(r) !== undefined);
  list.sort((a, b) => value(b) - value(a));
  return list.slice(0, 10);
}

function compare(posts, groupOf) {
  const eligible = posts.filter(p => groupOf(p) === 'blue' || groupOf(p) === 'none');
  const blue = eligible.filter(p => groupOf(p) === 'blue');
  const sum = arr => arr.reduce((t, p) => t + p.views, 0);
  const total = sum(eligible);
  const sorted = blue.map(p => p.views).sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length === 0 ? null : sorted.length % 2 ? sorted[mid] :
    (sorted[mid - 1] + sorted[mid]) / 2;
  return {
    eligible: eligible.length,
    postShare: blue.length / eligible.length,
    viewSum: { blue: sum(blue), none: sum(eligible) - sum(blue) },
    viewShare: total === 0 ? null : sum(blue) / total,
    mean: blue.length === 0 ? null : sum(blue) / blue.length,
    median,
    excluded: posts.length - eligible.length
  };
}

function authorShare(posts, groupOf) {
  const authors = new Map();
  for (const p of posts) if (!authors.has(p.authorId)) authors.set(p.authorId, groupOf(p));
  const blueAuthors = [...authors.values()].filter(g => g === 'blue').length;
  return {
    authorShare: blueAuthors / authors.size,
    postShare: posts.filter(p => groupOf(p) === 'blue').length / posts.length
  };
}

function coverage(posts) {
  const authors = new Map();
  for (const p of posts) authors.set(p.authorId, p.followers);
  const known = [...authors.values()].filter(f => f !== null && f !== undefined).length;
  return { known, total: authors.size, text: `${known}/${authors.size}` };
}

test('T04 单帖指标：16 倍、5.48%、32,000 次/时', () => {
  const s = single(obs());
  assert.equal(s.multiplier, 16);
  assert.ok(Math.abs(s.engagementRate - 5.475) < 1e-9);
  assert.equal(show((Math.round(s.engagementRate * 100) / 100).toFixed(2)), '5.48');
  assert.equal(s.avgSpeed, 32000);
});

test('T04 单条观测不显示实测区间速度', () => {
  const rows = enrich([obs()]);
  assert.equal(rows[0].hasGrowth, false);
  assert.equal(rows[0].observations, 1);
});

test('T05 重复渲染不去重出第二条、不产生新增长', () => {
  const list = [
    obs({ sampledAt: at(12, 0), views: 5000 }),
    obs({ sampledAt: at(12, 5), views: 8000 }),
    obs({ sampledAt: at(12, 5), views: 8000, duplicateRender: true })
  ];
  const rows = enrich(list);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].post.views, 8000);
  assert.equal(rows[0].observations, 2);
  const i = interval(list[0], list[1]);
  assert.equal(i.gain, 3000);
  assert.ok(Math.abs(i.speed - 36000) < 1e-9);
});

test('T06 缺失、零值、同时间、计数回退的显示与判定', () => {
  assert.equal(show(single(obs({ views: 0 })).engagementRate), '—');
  assert.equal(show(single(obs({ createdAt: at(13, 0) })).avgSpeed), '—');
  assert.equal(show(single(obs({ likes: null })).engagementRate), '—');
  assert.equal(show(single(obs({ followers: 0 })).multiplier), '—');
  assert.equal(show(single(obs({ followers: null })).multiplier), '—');
  assert.equal(show(0), '0');
  assert.equal(interval(obs({ sampledAt: at(12, 0) }), obs({ sampledAt: at(12, 0) })).reason, 'same-time');
  const back = interval(obs({ sampledAt: at(12, 0), views: 8000 }), obs({ sampledAt: at(12, 5), views: 5000 }));
  assert.equal(back.reason, 'rollback');
  assert.equal(show(back.speed), '—');
});

test('T07 低粉门槛小于 5000，倍数大于 20 不含 20', () => {
  const c = (followers, views) => obs({ followers, views });
  assert.ok(classify(c(4999, 100000)).includes('低粉爆款'));
  assert.ok(!classify(c(5000, 100000)).includes('低粉爆款'));
  assert.ok(!classify(c(1000, 20000)).includes('低粉爆款'));
  assert.ok(classify(c(1000, 20001)).includes('低粉爆款'));
  assert.ok(!classify(c(null, 100000)).includes('低粉爆款'));
});

test('T08 增长榜只列有依据的 3 条，其余榜各最多 10 条', () => {
  const rows = [];
  for (let i = 0; i < 12; i++) {
    const list = [obs({ postId: `p${i}`, sampledAt: at(12, 0), views: 1000 })];
    if (i < 3) list.push(obs({ postId: `p${i}`, sampledAt: at(12, 5), views: 2000 }));
    rows.push(enrich(list)[0]);
  }
  assert.equal(rank(rows, 'growth').length, 3);
  assert.equal(rank(rows, 'views').length, 10);
  assert.equal(rank(rows, 'multiplier').length, 10);
});

test('T13 蓝 V 对比：2/3 帖数、80% 浏览、平均与中位数 200、排除 2 条', () => {
  const posts = [
    obs({ postId: 'b1', verifiedType: 'blue', views: 100 }),
    obs({ postId: 'b2', verifiedType: 'blue', views: 300 }),
    obs({ postId: 'n1', verifiedType: 'none', views: 100 }),
    obs({ postId: 'g1', verifiedType: 'business', views: 999 }),
    obs({ postId: 'u1', verifiedType: 'unknown', views: 999 })
  ];
  const r = compare(posts, p => p.verifiedType);
  assert.equal(r.eligible, 3);
  assert.equal(r.postShare, 2 / 3);
  assert.equal(r.viewSum.blue, 400);
  assert.equal(r.viewShare, 0.8);
  assert.equal(r.mean, 200);
  assert.equal(r.median, 200);
  assert.equal(r.excluded, 2);
});

test('T14 粉丝覆盖 5/20，未知作者不判高粉或低粉', () => {
  const posts = [];
  for (let i = 0; i < 20; i++) {
    posts.push(obs({ postId: `p${i}`, authorId: `a${i}`, followers: i < 5 ? 100 : null }));
  }
  const c = coverage(posts);
  assert.equal(c.text, '5/20');
  const lowFan = posts.filter(p => p.followers !== null && p.followers < 5000);
  assert.equal(lowFan.length, 5);
});

test('T15 回复总数与已读条数分开标识', () => {
  const p = obs({ replyTotal: 100, repliesRead: 12 });
  assert.equal(p.replyTotal, 100);
  assert.equal(p.repliesRead, 12);
  assert.notEqual(p.replyTotal, p.repliesRead);
});

test('S16 两个不等长区间按实际时长换算速度，不补造空档', () => {
  const list = [
    obs({ sampledAt: at(12, 0), views: 0 }),
    obs({ sampledAt: at(12, 10), views: 1000 }),
    obs({ sampledAt: at(13, 10), views: 8000 })
  ];
  const iv = intervals(list);
  assert.equal(iv.length, 2);
  assert.ok(Math.abs(iv[0].speed - 6000) < 1e-9);
  assert.ok(Math.abs(iv[1].speed - 7000) < 1e-9);
  assert.ok(iv[1].hours > iv[0].hours);
});

test('S17 一条帖多标签只计一次', () => {
  const labels = classify(obs({ followers: 500, views: 2_000_000, createdAt: at(12, 0) }), true);
  assert.equal(new Set(labels).size, labels.length);
  assert.ok(labels.includes('超级爆款'));
});

test('S19 蓝 V 作者人数 50%、帖子数 80%', () => {
  const posts = [];
  for (let i = 0; i < 4; i++) posts.push(obs({ postId: `b${i}`, authorId: 'author-blue', verifiedType: 'blue' }));
  posts.push(obs({ postId: 'n1', authorId: 'author-none', verifiedType: 'none' }));
  const r = authorShare(posts, p => p.verifiedType);
  assert.equal(r.authorShare, 0.5);
  assert.equal(r.postShare, 0.8);
});

test('F06 V0.1 去掉历史项后其余权重归一，且无历史基线不造数', () => {
  const w = weightsFor('early', false);
  assert.equal(w.history, undefined);
  assert.ok(Math.abs(Object.values(w).reduce((a, b) => a + b, 0) - 1) < 1e-12);
  assert.ok(Math.abs(w.speed - 0.3 / 0.9) < 1e-12);
});

test('F04 潜力分在样本内归一到 0-100，缺必要项退出该榜', () => {
  const rows = enrich([
    obs({ postId: 'p1', views: 8000 }),
    obs({ postId: 'p2', views: 80000 })
  ]);
  const scored = scoreAll(rows, 'early');
  assert.ok(scored.every(r => r.score >= 0 && r.score <= 100));
  assert.ok(scored[1].score > scored[0].score);
  const missing = scoreAll(enrich([obs({ postId: 'p3', likes: null })]), 'early');
  assert.equal(missing[0].score, null);
  assert.equal(rank(missing, 'potential').length, 0);
});
