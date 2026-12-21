import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FEEDSIEVE_CACHE,
  creatorName,
  fetchCreators,
  fetchGlobalHot,
  formatMultipleText,
  packCache,
  parseCreators,
  parseGlobalHot,
  unpackCache,
} from '../lib/feedsieve.ts';

const now = Date.UTC(2026, 11, 20, 12);
const hidden = '{{' + 'PERSON_12345678' + '}}';

function hotPost(overrides = {}) {
  return {
    postId: '2134636093576269963',
    handle: 'alice',
    displayName: 'Alice',
    avatarUrl: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg',
    mediaUrl: 'https://pbs.twimg.com/media/2.jpg',
    verified: true,
    followers: 100,
    createdAt: now - 60_000,
    snippet: 'hello',
    lang: 'en',
    views: 1000,
    likes: 50,
    retweets: 10,
    replies: 5,
    quotes: 2,
    bookmarks: 3,
    velocity: 123.4,
    breakout: 5.5,
    heat: 1.2,
    rank: 1,
    listedAt: now - 30_000,
    rankDelta: 2,
    ...overrides,
  };
}

function creator(overrides = {}) {
  return {
    handle: 'alice',
    displayName: 'Alice',
    avatarUrl: 'https://pbs.twimg.com/profile_images/1/a_normal.jpg',
    verified: true,
    followers: 1000,
    followingCount: 20,
    tweets: 300,
    joinedAt: Date.UTC(2020, 0, 1),
    lang: 'en',
    sample: 12,
    medianViews: 5000,
    medianLikes: 100,
    outlierRate: 0.25,
    breakout: 2.5,
    saveRate: 0.01,
    lastPostAt: now - 3600_000,
    ...overrides,
  };
}

test('流量倍数格式统一下限、小数和整数', () => {
  assert.equal(formatMultipleText(null), '—');
  assert.equal(formatMultipleText(undefined), '—');
  assert.equal(formatMultipleText(Number.NaN), '—');
  assert.equal(formatMultipleText(-1), '—');
  assert.equal(formatMultipleText(0), '<0.1×');
  assert.equal(formatMultipleText(0.099), '<0.1×');
  assert.equal(formatMultipleText(0.1), '0.1×');
  assert.equal(formatMultipleText(1.234), '1.2×');
  assert.equal(formatMultipleText(9.94), '9.9×');
  assert.equal(formatMultipleText(10), '10×');
  assert.equal(formatMultipleText(12.6), '13×');
});

test('全站热帖校验字段、图片域名和占位昵称', () => {
  const parsed = parseGlobalHot({
    generated_at: now,
    window_hours: 2,
    min_reporters: 3,
    posts: [
      hotPost({ displayName: hidden }),
      hotPost({ postId: '1', handle: 'first', displayName: 'First' }),
      hotPost({ postId: 'bad' }),
      hotPost({ postId: '3', handle: 'Bad-Handle' }),
      hotPost({ postId: '4', handle: 'b', views: -1 }),
      hotPost({ postId: '5', handle: 'c', createdAt: now + 600_000 }),
      hotPost({
        postId: '6',
        handle: 'd',
        avatarUrl: 'https://evil.example/profile_images/1/a.jpg',
        mediaUrl: 'https://pbs.twimg.com/media/2.jpg?x=1',
        rankDelta: 5000,
      }),
      hotPost({ postId: '8', handle: 'f', breakout: null }),
    ],
    day: [hotPost({ postId: '7', handle: 'e', rankDelta: null })],
  }, now);
  assert.ok(parsed);
  assert.equal(parsed.posts.length, 4);
  assert.equal(parsed.posts[0].handle, 'alice');
  assert.equal(Object.hasOwn(parsed.posts[0], 'displayName'), false);
  assert.equal(parsed.posts[1].handle, 'first');
  assert.equal(parsed.posts[2].handle, 'd');
  assert.equal(parsed.posts[2].avatarUrl, undefined);
  assert.equal(parsed.posts[2].mediaUrl, undefined);
  assert.equal(parsed.posts[2].rankDelta, undefined);
  assert.equal(parsed.posts[3].breakout, null);
  assert.equal(parsed.day[0].rankDelta, null);
  assert.equal(parseGlobalHot({ generated_at: now, window_hours: 0, min_reporters: 1, posts: [], day: [] }, now), null);
  assert.equal(parseGlobalHot({ generated_at: now, window_hours: 2, min_reporters: 1, posts: {} }, now), null);
});

test('最热博主校验、占位昵称回退和数量上限', () => {
  const creators = Array.from({ length: 205 }, (_, index) =>
    creator({ handle: 'u' + index, displayName: index === 0 ? hidden : 'Name ' + index }));
  creators.push(creator({ handle: 'bad-handle' }));
  creators.push(creator({ handle: 'badtime', lastPostAt: 0 }));
  const parsed = parseCreators({
    generated_at: now,
    window_days: 30,
    min_sample: 10,
    creators,
  }, now);
  assert.ok(parsed);
  assert.equal(parsed.creators.length, 200);
  assert.equal(parsed.creators[0].handle, 'u0');
  assert.equal(Object.hasOwn(parsed.creators[0], 'displayName'), false);
  assert.equal(creatorName(parsed.creators[0]), '@u0');
  assert.equal(creatorName(parsed.creators[1]), 'Name 1');
  assert.equal(parseCreators({ generated_at: now, window_days: 0, min_sample: 10, creators: [] }, now), null);
  assert.equal(parseCreators({ generated_at: now, window_days: 30, min_sample: 10 }, now), null);
});

test('Feedsieve 缓存可校验读写，损坏缓存不会进入界面', () => {
  const boards = parseGlobalHot({
    generated_at: now,
    window_hours: 2,
    min_reporters: 3,
    posts: [hotPost()],
    day: [],
  }, now);
  assert.ok(boards);
  const packed = packCache(boards, now);
  const unpacked = unpackCache(packed, value => parseGlobalHot(value, now));
  assert.equal(unpacked?.cachedAt, now);
  assert.equal(unpacked?.data.posts[0].handle, 'alice');
  assert.equal(unpackCache({ cachedAt: 0, data: packed.data }, value => parseGlobalHot(value, now)), null);
  assert.equal(unpackCache({ cachedAt: now, data: 'broken' }, value => parseGlobalHot(value, now)), null);
  assert.equal(
    unpackCache({ cachedAt: now + 300_001, data: packed.data }, value => parseGlobalHot(value, now), now),
    null,
  );
  assert.ok(
    unpackCache({ cachedAt: now + 300_000, data: packed.data }, value => parseGlobalHot(value, now), now),
  );
  assert.deepEqual(FEEDSIEVE_CACHE, { hot: 'feedsieve:hot', creators: 'feedsieve:creators' });
});

test('Feedsieve 客户端只发 GET、使用固定域名、不带凭据和来源', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(JSON.stringify(
      String(url).endsWith('/v1/hot')
        ? {
            generated_at: now,
            window_hours: 2,
            min_reporters: 3,
            posts: [hotPost()],
            day: [],
          }
        : {
            generated_at: now,
            window_days: 30,
            min_sample: 10,
            creators: [creator()],
          },
    ), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const boards = await fetchGlobalHot();
    const creators = await fetchCreators();
    assert.equal(boards.posts.length, 1);
    assert.equal(creators.creators.length, 1);
    assert.deepEqual(calls.map(call => call.url), [
      'https://api.feedsieve.win/v1/hot',
      'https://api.feedsieve.win/v1/profile-leaderboard',
    ]);
    for (const call of calls) {
      assert.equal(call.init.method, 'GET');
      assert.equal(call.init.credentials, 'omit');
      assert.equal(call.init.referrerPolicy, 'no-referrer');
      assert.equal(call.init.headers.Accept, 'application/json');
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Feedsieve 客户端拒绝非 2xx 和无效响应', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response('nope', { status: 503 });
    await assert.rejects(() => fetchGlobalHot(), /http-503/);
    await assert.rejects(() => fetchCreators(), /http-503/);
    globalThis.fetch = async () => new Response('{}', { status: 200 });
    await assert.rejects(() => fetchGlobalHot(), /invalid-hot/);
    await assert.rejects(() => fetchCreators(), /invalid-creators/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
