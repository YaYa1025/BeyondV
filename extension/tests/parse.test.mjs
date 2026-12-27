import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractObservations,
  sourceFromUrl,
  parseCompactNumber,
  metricFromLabels,
  domObservation,
} from '../lib/parse.ts';

const sampledAt = '2026-12-17T12:05:00.000Z';

function post(overrides = {}) {
  return {
    rest_id: '123456789',
    legacy: {
      id_str: '123456789',
      full_text: 'hello world',
      created_at: 'Wed Dec 17 11:50:00 +0000 2026',
      public_metrics: { favorite_count: 320, reply_count: 32, retweet_count: 86, quote_count: 5 },
    },
    views: { count: 8000 },
    core: {
      user_results: {
        result: {
          legacy: { id_str: 'u1', screen_name: 'lowrise', followers_count: 500, verified: false },
        },
      },
    },
    ...overrides,
  };
}

function response(result) {
  return { data: { home: { entries: [{ content: { tweet_results: { result } } }] } } };
}

test('从响应中提取九项字段', () => {
  const [o] = extractObservations(response(post()), 'for-you', sampledAt);
  assert.ok(o);
  assert.equal(o.postId, '123456789');
  assert.equal(o.authorId, 'u1');
  assert.equal(o.username, 'lowrise');
  assert.equal(o.verifiedType, 'none');
  assert.equal(o.followers, 500);
  assert.equal(o.createdAt, '2026-12-17T11:50:00.000Z');
  assert.equal(o.sampledAt, sampledAt);
  assert.equal(o.source, 'for-you');
  assert.equal(o.views, 8000);
  assert.equal(o.likes, 320);
  assert.equal(o.replies, 32);
  assert.equal(o.retweets, 86);
});

test('verified_type 映射蓝 V，缺失 verified 判未知', () => {
  const blue = post({ core: { user_results: { result: { legacy: { id_str: 'u2', screen_name: 'b', followers_count: 10, verified_type: 'blue' } } } } });
  assert.equal(extractObservations(response(blue), 'for-you', sampledAt)[0].verifiedType, 'blue');
  const unknown = post({ core: { user_results: { result: { legacy: { id_str: 'u3', screen_name: 'c', followers_count: 10 } } } } });
  assert.equal(extractObservations(response(unknown), 'for-you', sampledAt)[0].verifiedType, 'unknown');
});

test('转帖跳过，不当成原作者帖子', () => {
  const rt = post({ legacy: { ...post().legacy, retweeted_status_result: { result: {} } } });
  assert.equal(extractObservations(response(rt), 'for-you', sampledAt).length, 0);
});

test('重复出现的同一帖只保留一条', () => {
  const json = { data: { entries: [{ content: { tweet_results: { result: post() } } }, { content: { tweet_results: { result: post() } } }] } };
  assert.equal(extractObservations(json, 'for-you', sampledAt).length, 1);
});

test('无浏览量、无发布时间的对象被忽略', () => {
  const noViews = post({ views: {} });
  assert.equal(extractObservations(response(noViews), 'for-you', sampledAt).length, 0);
  const noDate = post({ legacy: { ...post().legacy, created_at: null } });
  assert.equal(extractObservations(response(noDate), 'for-you', sampledAt).length, 0);
});

test('来源按页面路由判定', () => {
  assert.equal(sourceFromUrl('https://x.com/home'), 'home');
  assert.equal(sourceFromUrl('https://x.com/search?q=x'), 'search');
  assert.equal(sourceFromUrl('https://x.com/user/status/123'), 'detail');
  assert.equal(sourceFromUrl('https://x.com/someone'), 'profile');
});

test('适配当前 X 结构：字符串浏览量与 core 用户对象', () => {
  const current = {
    rest_id: '555',
    __typename: 'Tweet',
    legacy: {
      id_str: '555',
      full_text: 'hi',
      created_at: 'Wed Dec 16 00:40:00 +0000 2026',
      favorite_count: 38,
      reply_count: 13,
      retweet_count: 4,
    },
    views: { count: '5615', state: 'EnabledWithCount' },
    core: {
      user_results: {
        result: {
          __typename: 'User',
          rest_id: 'u9',
          core: { screen_name: 'newuser' },
          relationship_counts: { followers: 13748 },
          is_blue_verified: true,
        },
      },
    },
  };
  const [o] = extractObservations(response(current), 'for-you', sampledAt);
  assert.ok(o);
  assert.equal(o.views, 5615);
  assert.equal(o.username, 'newuser');
  assert.equal(o.followers, 13748);
  assert.equal(o.verifiedType, 'blue');
});

test('紧凑数字解析：逗号、K/M、万/亿', () => {
  assert.equal(parseCompactNumber('12,908'), 12908);
  assert.equal(parseCompactNumber('2,002'), 2002);
  assert.equal(parseCompactNumber('4.1万'), 41000);
  assert.equal(parseCompactNumber('1.2K'), 1200);
  assert.equal(parseCompactNumber('3.5M'), 3500000);
  assert.equal(parseCompactNumber('1.1亿'), 110000000);
  assert.equal(parseCompactNumber('abc'), null);
});

test('从 aria 标签读取四项指标，忽略插件注入的杂项', () => {
  const labels = ['23 hours ago', '551/h', '24/100', 'FIF 68.42%', '8 replies', '23 reposts', '251 Likes. Like', '12,908 views', '更多 添加账号'];
  assert.equal(metricFromLabels(labels, 'views'), 12908);
  assert.equal(metricFromLabels(labels, 'likes'), 251);
  assert.equal(metricFromLabels(labels, 'replies'), 8);
  assert.equal(metricFromLabels(labels, 'reposts'), 23);
  const zh = ['50 条回复', '21 次转帖', '55 次喜欢', '2.1万 次查看'];
  assert.equal(metricFromLabels(zh, 'replies'), 50);
  assert.equal(metricFromLabels(zh, 'likes'), 55);
  assert.equal(metricFromLabels(zh, 'reposts'), 21);
  assert.equal(metricFromLabels(zh, 'views'), 21000);
  assert.equal(metricFromLabels(['Like', 'Reply'], 'likes'), null);
});

test('DOM 观测行字段完整，粉丝未知', () => {
  const o = domObservation({
    postId: '2132936008073951529',
    username: 'adanassai',
    createdAt: '2026-12-15T20:29:07.000Z',
    verified: true,
    views: 12908,
    likes: 251,
    replies: 8,
    retweets: 23,
  }, 'for-you', sampledAt);
  assert.equal(o.postId, '2132936008073951529');
  assert.equal(o.username, 'adanassai');
  assert.equal(o.verifiedType, 'blue');
  assert.equal(o.followers, null);
  assert.equal(o.views, 12908);
  assert.equal(o.likes, 251);
  assert.equal(o.createdAt, '2026-12-15T20:29:07.000Z');
  assert.equal(o.sampledAt, sampledAt);
  assert.equal(o.duplicateRender, false);
});

test('响应提取会保留 note_tweet 全文和扩展字段', () => {
  const full = '完整长文'.repeat(100);
  const row = post({
    legacy: {
      ...post().legacy,
      full_text: '完整长文...',
      lang: 'zh',
      quoted_status_id_str: '900',
      in_reply_to_status_id_str: '901',
    },
    note_tweet: {note_tweet_results: {result: {text: full}}},
  });
  const [o] = extractObservations(response(row), 'for-you', sampledAt);
  assert.equal(o.text, full);
  assert.equal(o.textKind, 'full');
  assert.equal(o.excerpt, full.slice(0, 180));
  assert.equal(o.language, 'zh');
  assert.equal(o.quoteId, '900');
  assert.equal(o.isQuote, true);
  assert.equal(o.parentId, '901');
  assert.equal(o.isReply, true);
});

test('DOM 观测仅将页面正文标为摘要，并保留补充字段', () => {
  const withText = domObservation({
    postId: '123456789',
    username: 'lowrise',
    createdAt: '2026-12-17T11:50:00.000Z',
    verified: false,
    views: 8000,
    likes: 1,
    replies: 2,
    retweets: 3,
    text: '页面展示的正文',
    language: 'zh',
    links: ['https://example.com/a'],
    mediaAlt: ['说明'],
    hasMedia: true,
    quoteId: '777',
    parentId: '888',
    isReply: true,
    isQuote: true,
  }, 'for-you', sampledAt);
  assert.equal(withText.textKind, 'excerpt');
  assert.equal(withText.text, '页面展示的正文');
  assert.equal(withText.excerpt, '页面展示的正文');
  assert.deepEqual(withText.links, ['https://example.com/a']);
  assert.deepEqual(withText.mediaAlt, ['说明']);
  assert.equal(withText.hasMedia, true);
  assert.equal(withText.quoteId, '777');
  assert.equal(withText.parentId, '888');
  assert.equal(withText.isReply, true);
  assert.equal(withText.isQuote, true);

  const withoutText = domObservation({
    postId: '123456790',
    username: 'lowrise',
    createdAt: '2026-12-17T11:50:00.000Z',
    verified: false,
    views: 8000,
    likes: null,
    replies: null,
    retweets: null,
  }, 'for-you', sampledAt);
  assert.equal(withoutText.textKind, 'unavailable');
  assert.equal(withoutText.text, undefined);
});
