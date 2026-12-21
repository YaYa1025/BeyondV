import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountValuation,
  funStats,
  interactionCircle,
  mountainSeries,
  relationTree,
  timelineEventLabel,
  timelineFrom,
  timelineScanFrom,
} from '../lib/analytics.ts';
import { classifyRelations } from '../lib/relations.ts';
import { readPost } from '../lib/timeline.ts';

const a = { id: '1', handle: 'a', name: 'Alpha', badge: 'blue' };
const b = { id: '2', handle: 'b', name: 'Beta', badge: 'none' };
const c = { id: '3', handle: 'c', name: 'Gamma', badge: 'none' };
const d = { id: '4', handle: 'd', name: 'Delta', badge: 'blue' };
const e = { id: '5', handle: 'longestname', name: 'Epsilon', badge: 'none', zero: true };
const f = { id: '6', handle: 'f', name: 'Phi', badge: 'blue' };
const now = Date.UTC(2026, 11, 20, 12);
const baseline = { ids: ['1', '4'], established: true };

function observation(postId, authorId, handle, views, sampledAt) {
  return {
    postId,
    authorId,
    username: handle,
    sampledAt,
    views,
    likes: 1,
    replies: 0,
    retweets: 0,
    verifiedType: 'none',
    source: 'home',
  };
}

test('取关事件只在本次离开互关时记录，不完整扫描不写时间线', () => {
  const first = {
    at: 1000,
    followers: [a, d],
    following: [a, d],
  };
  const second = {
    at: 2000,
    followers: [d],
    following: [a, d],
  };
  const third = { ...second, at: 3000 };
  const lost = classifyRelations(second, first, true, baseline);
  assert.deepEqual(lost.unfollowedMe.map(row => row.id), ['1']);
  const lostScan = timelineScanFrom(2000, lost, true);
  assert.equal(lostScan.events.filter(event => event.kind === 'unfollowedMe').length, 1);
  assert.equal(lostScan.events.filter(event => event.kind === 'lostMutual').length, 1);

  const steady = classifyRelations(third, second, true, baseline);
  assert.deepEqual(steady.unfollowedMe.map(row => row.id), ['1']);
  const steadyScan = timelineScanFrom(3000, steady, true);
  assert.equal(steadyScan.events.filter(event => event.kind === 'unfollowedMe').length, 0);
  assert.deepEqual(timelineScanFrom(4000, lost, false), {
    at: 4000,
    hasBaseline: false,
    events: [],
  });
});

test('长时间线限制 120 次扫描和 3000 条事件，并清理过期记录', () => {
  const day = 86_400_000;
  const now = Date.UTC(2026, 0, 10);
  const raw = Array.from({ length: 150 }, (_, scan) => {
    const at = now - scan * 1000;
    return {
      at,
      hasBaseline: true,
      events: Array.from({ length: 30 }, (_, index) => ({
        at,
        kind: 'newFollowers',
        id: String(scan * 100 + index + 1),
        handle: 'u' + (scan * 100 + index),
      })),
    };
  });
  raw.push({
    at: now - 31 * day,
    hasBaseline: true,
    events: [{ at: now - 31 * day, kind: 'newFollowers', id: '999', handle: 'old' }],
  });
  const kept = timelineFrom(raw, 30, now);
  assert.equal(kept.length, 120);
  assert.equal(kept.reduce((sum, scan) => sum + scan.events.length, 0), 3000);
  assert.ok(kept.every(scan => now - scan.at < 30 * day));
  assert.equal(timelineFrom(raw, 0, now).length, 0);
  assert.deepEqual(timelineFrom('broken', 30, now), []);
});

test('互动圈按关系去重，合并互动作者样本并排除本人', () => {
  const previous = { at: 1000, followers: [a, d], following: [a, d] };
  const current = {
    at: 2000,
    followers: [a, c, f],
    following: [a, b, d, e],
  };
  const classification = classifyRelations(current, previous, true, baseline);
  const at = new Date(now).toISOString();
  const observations = [
    observation('10', '1', 'a', 100, at),
    observation('11', '1', 'a', 200, at),
    observation('11', '1', 'a', 200, at),
    observation('12', '9', 'z', 500, at),
    observation('13', '8', 'me', 900, at),
  ];
  const circle = interactionCircle('me', classification, observations, 3);
  assert.equal(circle.total, 7);
  assert.equal(circle.observedAuthors, 3);
  assert.deepEqual(circle.counts, {
    mutual: 1,
    fan: 2,
    following: 1,
    lost: 1,
    abnormal: 1,
    author: 1,
  });
  assert.equal(circle.nodes.length, 3);
  assert.ok(circle.nodes.every(node => node.handle !== 'me'));
  assert.equal(circle.nodes[0].handle, 'a');
  assert.equal(circle.nodes[0].posts, 2);
  assert.equal(circle.nodes[0].views, 300);
  assert.ok(circle.nodes[0].weight > circle.nodes[1].weight);
  const full = interactionCircle('me', classification, observations, 80);
  assert.ok(full.nodes.some(node => node.handle === 'z' && node.kind === 'author'));
  assert.deepEqual(interactionCircle('me', null, [], 10), {
    total: 0,
    observedAuthors: 0,
    nodes: [],
    counts: { mutual: 0, fan: 0, following: 0, lost: 0, abnormal: 0, author: 0 },
  });
});

test('关系树按五类展开并限制每类样本数', () => {
  const previous = { at: 1000, followers: [a, d], following: [a, d] };
  const current = { at: 2000, followers: [a, c, f], following: [a, b, d, e] };
  const classification = classifyRelations(current, previous, true, baseline);
  const tree = relationTree(classification, 4);
  assert.deepEqual(tree.map(branch => branch.key), [
    'mutual', 'nonFollowback', 'notFollowedBack', 'lost', 'abnormal',
  ]);
  assert.deepEqual(tree.map(branch => branch.count), [1, 3, 2, 1, 1]);
  assert.deepEqual(tree.map(branch => branch.members.length), [1, 3, 2, 1, 1]);
  const capped = relationTree(
    {
      ...classification,
      mutual: Array.from({ length: 20 }, (_, index) => ({
        id: String(index + 10),
        handle: 'm' + index,
      })),
    },
    50,
  );
  assert.equal(capped[0].count, 20);
  assert.equal(capped[0].members.length, 8);
  assert.deepEqual(relationTree(null), []);
});

test('账号估值输出完整分项、区间和说明，不伪造数据', () => {
  const empty = accountValuation(undefined, null, [], [], false);
  assert.equal(empty.confidence, 'none');
  assert.equal(empty.score, 0);
  assert.equal(empty.grade, '—');
  assert.deepEqual(empty.parts, []);

  const previous = { at: 1000, followers: [a, d], following: [a, d] };
  const current = {
    at: 2000,
    reportedFollowers: 1000,
    reportedFollowing: 4,
    followers: [a, c, f],
    following: [a, b, d, e],
  };
  const classification = classifyRelations(current, previous, true, baseline);
  const at = new Date(now).toISOString();
  const observations = [
    observation('10', '1', 'a', 1000, at),
    observation('11', '2', 'b', 2000, new Date(now - 2000).toISOString()),
    observation('11', '2', 'b', 5000, at),
  ];
  const history = [
    { at: 2000, changes: { newMutual: 2, lostMutual: 1 } },
    { at: 1000, changes: { newMutual: 0, lostMutual: 0 } },
  ];
  const value = accountValuation(current, classification, observations, history, true);
  assert.equal(value.confidence, 'full');
  assert.equal(value.followers, 1000);
  assert.equal(value.mutual, 1);
  assert.equal(value.blue, 2);
  assert.deepEqual(value.parts.map(part => part.key), [
    'audience', 'mutual', 'verified', 'activity', 'stability',
  ]);
  assert.equal(value.score, Math.round(value.parts.reduce((sum, part) => sum + part.score, 0)));
  assert.ok(value.score >= 0 && value.score <= 100);
  assert.ok(['S', 'A', 'B', 'C', 'D'].includes(value.grade));
  assert.ok(value.low >= 100 && value.high > value.low);
  assert.equal(value.parts[3].detail, '2 条本机帖子样本，累计 6,000 浏览');
  assert.match(value.parts[4].detail, /^近 2 次扫描：新增互关 2，减少 1$/);
  const partial = accountValuation(current, classification, observations, [], false);
  assert.equal(partial.confidence, 'partial');
  assert.equal(partial.parts[4].detail, '至少两次完整扫描后计算');
});

test('趣味数据、变化曲线和时间线标签保持稳定', () => {
  const previous = { at: 1000, followers: [a, d], following: [a, d] };
  const current = {
    at: 2000,
    reportedFollowers: 3,
    reportedFollowing: 4,
    followers: [a, c, f],
    following: [a, b, d, e],
  };
  const classification = classifyRelations(current, previous, true, baseline);
  const at = new Date(now).toISOString();
  const observations = [
    observation('10', '1', 'a', 100, at),
    observation('11', '1', 'a', 200, at),
  ];
  const history = [
    { at: now, changes: { newMutual: 1, lostMutual: 1 } },
    { at: now - 86_400_000, changes: { newMutual: 0, lostMutual: 0 } },
  ];
  const timeline = [
    {
      at: now,
      hasBaseline: true,
      events: [
        { at: now, kind: 'unfollowedMe', id: '4', handle: 'd' },
        { at: now, kind: 'lostFollowers', id: '2', handle: 'b' },
      ],
    },
  ];
  const stats = funStats('me', current, classification, observations, [], history, timeline);
  assert.deepEqual(stats.map(stat => stat.key), [
    'title', 'mutual', 'blue', 'ratio', 'author', 'first', 'longest', 'history',
  ]);
  assert.ok(stats.every(stat => typeof stat.label === 'string' && typeof stat.value === 'string'));
  assert.ok(stats.every(stat => !stat.value.includes('NaN') && !stat.detail.includes('NaN')));
  assert.equal(stats[0].value, '蓝 V 磁场');
  assert.equal(stats[1].value, '16.7%');
  assert.equal(stats[2].value, '66.7%');
  assert.equal(stats[3].value, '0.75×');
  assert.equal(stats[4].value, '@a');
  assert.equal(stats[6].value, '@longestname');
  assert.equal(stats[7].value, '1 天');
  assert.match(stats[7].detail, /2 次完整扫描，2 条人员事件，2 条减少记录/);

  const series = mountainSeries([
    {
      at: now - 86_400_000,
      followersTotal: 2,
      followingTotal: 2,
      mutual: 2,
      nonFollowback: 0,
      unfollowedMe: 0,
    },
    {
      at: now,
      followersTotal: 3,
      followingTotal: 4,
      mutual: 1,
      nonFollowback: 3,
      unfollowedMe: 1,
    },
  ]);
  assert.deepEqual(series.map(point => point.at), [now - 86_400_000, now]);
  assert.deepEqual(Object.keys(series[0]).sort(), [
    'at', 'followers', 'following', 'mutual', 'nonFollowback', 'unfollowedMe',
  ]);
  for (const [kind, label] of [
    ['newFollowers', '新增粉丝'],
    ['lostFollowers', '粉丝减少'],
    ['newFollowing', '新增关注'],
    ['removedFollowing', '取消关注'],
    ['newMutual', '新增互关'],
    ['lostMutual', '互关减少'],
    ['unfollowedMe', '对方取关了我'],
  ]) {
    assert.equal(timelineEventLabel({ kind }), label);
  }
});

test('同一作者的编号样本与旧用户名样本合并统计', () => {
  const previous = { at: 1000, followers: [a, d], following: [a, d] };
  const current = { at: 2000, followers: [a, d], following: [a, d] };
  const classification = classifyRelations(current, previous, true, baseline);
  const at = new Date(now).toISOString();
  const mixed = [
    observation('70', '12345', 'alice', 100, at),
    observation('71', 'alice', 'alice', 250, new Date(now - 1000).toISOString()),
  ];
  const stats = funStats('me', current, classification, mixed, [], [], []);
  const author = stats.find(stat => stat.key === 'author');
  assert.equal(author.value, '@alice');
  assert.equal(author.detail, '2 条帖子，350 浏览');
});

test('DOM 帖子保留数字作者编号并按用户名路径读取头像', async () => {
  class FakeWindow extends EventTarget {
    crypto = crypto;
    CustomEvent = CustomEvent;
    btoa = btoa;
    atob = atob;
    setTimeout = setTimeout;
    clearTimeout = clearTimeout;
    postMessage(data, origin) {
      const event = new MessageEvent('message', {data, origin});
      Object.defineProperty(event, '_beyondvSource', {value: this});
      this.dispatchEvent(event);
    }
  }
  class FakeAnchor {
    origin = 'https://x.com';
    pathname = '/bob';
    constructor(article) {
      this.article = article;
    }
    closest(selector) {
      return selector.includes('article') ? this.article : null;
    }
    querySelectorAll(selector) {
      if (selector !== 'img') return [];
      return [{
        currentSrc: 'https://pbs.twimg.com/profile_images/123/avatar.jpg',
        src: '',
      }];
    }
  }
  const article = {
    attributes: new Map(),
    setAttribute(name) {
      this.attributes.set(name, '');
    },
    removeAttribute(name) {
      this.attributes.delete(name);
    },
    contains() {
      return true;
    },
    querySelectorAll(selector) {
      return selector === 'a[href]:has(img)' ? [this.photo] : [];
    },
    photo: null,
  };
  article.photo = new FakeAnchor(article);
  const previousWindow = globalThis.window;
  const previousLocation = globalThis.location;
  const previousHTMLAnchorElement = globalThis.HTMLAnchorElement;
  const previousSource = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'source');
  Object.defineProperty(MessageEvent.prototype, 'source', {
    configurable: true,
    get() {
      return this._beyondvSource ?? previousSource.get.call(this);
    },
  });
  globalThis.window = new FakeWindow();
  globalThis.location = new URL('https://x.com/home');
  globalThis.HTMLAnchorElement = FakeAnchor;
  try {
    const { connectReader } = await import('../lib/reader-channel.ts');
    const { createReaderWire } = await import('../lib/reader-wire.ts');
    connectReader();
    const wire = createReaderWire();
    wire.onMessage(message => {
      if (message.kind !== 'command' || message.name !== 'read-counts') return;
      const payload = JSON.parse(message.payload);
      wire.send({
        kind: 'event',
        name: 'counts',
        payload: JSON.stringify({
          reqId: payload.reqId,
          id: '99',
          name: 'bob',
          userId: '2',
          views: 1234,
          followers: 321,
        }),
      });
    });
    const result = await readPost({
      article,
      username: 'Bob',
      postId: '99',
      createdAt: '2026-12-21T00:00:00.000Z',
      author: {getAttribute: () => null, querySelectorAll: () => []},
    }, 'home', '2026-12-21T00:01:00.000Z');
    assert.equal(result.row.authorId, '2');
    assert.equal(result.row.avatar, 'https://pbs.twimg.com/profile_images/123/avatar.jpg');
    assert.equal(result.row.views, 1234);
    assert.equal(result.followers, 321);
  } finally {
    globalThis.window = previousWindow;
    globalThis.location = previousLocation;
    globalThis.HTMLAnchorElement = previousHTMLAnchorElement;
    Object.defineProperty(MessageEvent.prototype, 'source', previousSource);
  }
});
