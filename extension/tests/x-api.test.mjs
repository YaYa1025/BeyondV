import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseAccountSettings, parseHomeTimeline, parseInitialStateOwner, parseInteractionPage, parseProfile,
  parseRestUsers, parseRosterPage, parseUser,
} from '../lib/x-api.ts';
import { createWriter } from '../lib/records.ts';

const sampledAt = '2026-12-19T12:00:00.000Z';
const user = {
  rest_id: '9000000000000000001', core: { screen_name: 'SampleViewer1', name: 'Viewer' },
  relationship_counts: { followers: 3290, following: 2263 }, relationship_perspectives: { following: false, followed_by: true },
  is_blue_verified: true, legacy: { profile_image_url_https: 'https://pbs.twimg.com/profile_images/1/a.jpg' },
};
const tweet = {
  rest_id: '9001', legacy: { id_str: '9001', created_at: 'Sat Dec 19 11:00:00 +0000 2026', full_text: '今天很火的帖子', favorite_count: 12, reply_count: 3, retweet_count: 4 },
  views: { count: '12345' }, core: { user_results: { result: user } },
};

test('新版首页响应：字符串浏览量和 core 作者字段', () => {
  const json = { data: { home: { home_timeline_urt: { instructions: [{ type: 'TimelineAddEntries', entries: [
    { entryId: 'tweet-9001', content: { itemContent: { tweet_results: { result: tweet } } } },
  ] }] } } } };
  const [row] = parseHomeTimeline(json, 'for-you', sampledAt);
  assert.equal(row.postId, '9001');
  assert.equal(row.authorId, '9000000000000000001');
  assert.equal(row.username, 'SampleViewer1');
  assert.equal(row.views, 12345);
  assert.equal(row.followers, 3290);
  assert.equal(row.verifiedType, 'blue');
  assert.equal(row.createdAt, '2026-12-19T11:00:00.000Z');
});

test('新版首页响应：entry.content 直接返回 tweet_results', () => {
  const json = { data: { home: { home_timeline_urt: { instructions: [{ entries: [
    { entryId: 'tweet-9001', content: { tweet_results: { result: tweet } } },
  ] }] } } } };
  assert.equal(parseHomeTimeline(json, 'for-you', sampledAt)[0].views, 12345);
});

test('新版 x-web 扁平首页与嵌套作者结构都能读取', () => {
  const flat = {
    rest_id: '9101', id_str: '9101', created_at: '2026-12-19T11:30:00.000Z',
    full_text: '扁平 Fiber 帖子', favorite_count: 7, reply_count: 2, retweet_count: 3,
    views: { count: '1166' },
    user: {
      rest_id: '42', screen_name: 'flat_author', name: 'Flat',
      followers_count: 6931, is_blue_verified: true,
      profile_image_url_https: 'https://pbs.twimg.com/profile_images/42/a.jpg',
    },
  };
  const nested = {
    rest_id: '9102', created_at: '2026-12-19T11:31:00.000Z', full_text: '嵌套作者帖子',
    views: { count: 8000 }, core: { user_results: { result: { core: { screen_name: 'nested_author' }, rest_id: '43' } } },
  };
  const json = { data: { home: { home_timeline_urt: { instructions: [{ entries: [
    { entryId: 'tweet-9101', content: { itemContent: { tweet_results: { result: flat } } } },
    { entryId: 'tweet-9102', content: { itemContent: { tweet_results: { result: nested } } } },
  ] }] } } } };
  const rows = parseHomeTimeline(json, 'for-you', sampledAt);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].username, 'flat_author');
  assert.equal(rows[0].followers, 6931);
  assert.equal(rows[0].views, 1166);
  assert.equal(rows[0].excerpt, '扁平 Fiber 帖子');
  assert.equal(rows[1].username, 'nested_author');
  assert.equal(rows[1].views, 8000);
});

test('主页 relationship_counts 与名单解析', () => {
  assert.deepEqual(parseProfile({ data: { user: { result: user } } }), {
    id: '9000000000000000001', handle: 'SampleViewer1', followers: 3290, following: 2263,
    viewerFollows: false, followsViewer: true,
  });
  assert.deepEqual(parseProfile({ data: { user: { result: {
    ...user, relationship_perspectives: undefined, legacy: { ...user.legacy, following: false, followed_by: false },
  } } } }), {
    id: '9000000000000000001', handle: 'SampleViewer1', followers: 3290, following: 2263,
    viewerFollows: false, followsViewer: false,
  });
  assert.equal(parseProfile({ data: { user: { result: {
    ...user, relationship_perspectives: { following: true, followed_by: true },
  } } } }).viewerFollows, true);
  assert.equal(parseUser({ ...user, relationship_perspectives: { following: true, followed_by: false } }).following, true);
  const rest = parseRestUsers({ users: [user], next_cursor_str: '0' });
  assert.equal(rest.complete, true);
  assert.equal(rest.items[0].followedBy, true);
  const graph = parseRosterPage({ data: { user: { result: { timeline: { timeline: { instructions: [{ entries: [
    { entryId: 'user-1', content: { itemContent: { user_results: { result: user } } } },
    { entryId: 'cursor-bottom-1', content: { cursor: { value: 'cursor-2' } } },
  ] }] } } } } } });
  assert.equal(graph.items.length, 1);
  assert.equal(graph.next, 'cursor-2');
  assert.equal(graph.complete, false);
});

test('异常账号按受限或疑似标记判断，不把私密账号误判为异常', () => {
  assert.equal(parseUser({ ...user, protected: true }).restricted, false);
  assert.equal(parseUser({ ...user, legacy: { ...user.legacy, protected: true } }).restricted, false);
  assert.equal(parseUser({ ...user, restricted: true }).restricted, true);
  assert.equal(parseUser({ ...user, profile_metadata: { profile_interstitial_type: 'fake_account' } }).restricted, true);
  assert.equal(parseUser({ ...user, profile_interstitial_type: 'timeout' }).restricted, true);
  assert.equal(parseUser({ ...user, relationship_counts: { ...user.relationship_counts, following: 0 } }).zero, true);
});

test('新版主页和名单容器别名', () => {
  assert.equal(parseProfile({ data: { user_result_by_screen_name: { result: user } } }).followers, 3290);
  assert.equal(parseProfile({ data: { user_result_by_rest_id: { result: user } } }).following, 2263);
  for (const key of ['following_timeline', 'followers_timeline', 'timeline_v2']) {
    const graph = parseRosterPage({ data: { user_result_by_screen_name: { result: { [key]: { timeline: { instructions: [{ entries: [
      { entryId: 'user-1', content: { itemContent: { user_results: { result: user } } } },
      { entryId: 'cursor-bottom-1', content: { value: 'cursor-next', cursorType: 'Bottom' } },
    ] }] } } } } } });
    assert.equal(graph.items.length, 1, key);
    assert.equal(graph.next, 'cursor-next', key);
  }
});

test('空终态名单不能冒充完整分页', () => {
  const graph = parseRosterPage({ data: { user: { result: { timeline: { timeline: { instructions: [{ entries: [
    { entryId: 'cursor-bottom-0', content: { cursor: { value: '0' }, cursorType: 'Bottom' } },
  ] }] } } } } } });
  assert.deepEqual({ items: graph.items, next: graph.next, complete: graph.complete, reason: graph.reason }, {
    items: [], next: '0', complete: false, reason: 'empty',
  });
  assert.equal(parseRestUsers({ users: [], next_cursor_str: '0' }).complete, true);
});

test('空 REST 页缺少游标时不能冒充正常末页', () => {
  const rest = parseRestUsers({ users: [] });
  assert.deepEqual({ items: rest.items, next: rest.next, complete: rest.complete, reason: rest.reason }, {
    items: [], next: null, complete: false, reason: 'missing-cursor',
  });
});

test('名单中任一用户结构无法解析时整页不完整', () => {
  const rest = parseRestUsers({ users: [user, { rest_id: 'broken' }], next_cursor_str: '0' });
  assert.deepEqual({ items: rest.items.length, next: rest.next, complete: rest.complete, reason: rest.reason }, {
    items: 1, next: null, complete: false, reason: 'malformed-user',
  });
  const graph = parseRosterPage({ data: { user: { result: { timeline: { timeline: { instructions: [{ entries: [
    { entryId: 'user-1', content: { itemContent: { user_results: { result: user } } } },
    { entryId: 'user-2', content: { itemContent: { user_results: { result: { rest_id: 'broken' } } } } },
    { entryId: 'cursor-bottom-0', content: { cursor: { value: '0' }, cursorType: 'Bottom' } },
  ] }] } } } } } });
  assert.deepEqual({ items: graph.items.length, next: graph.next, complete: graph.complete, reason: graph.reason }, {
    items: 1, next: '0', complete: false, reason: 'malformed-user',
  });
});

test('账号设置响应可核对当前登录账号与编号', () => {
  assert.deepEqual(parseAccountSettings({ screen_name: 'SampleViewer1', user_id: '9000000000000000001' }), {
    handle: 'SampleViewer1', id: '9000000000000000001',
  });
  assert.deepEqual(parseAccountSettings({ data: { screen_name: 'viewer', rest_id: '42' } }), {
    handle: 'viewer', id: '42',
  });
  assert.deepEqual(parseAccountSettings({ screen_name: 'SampleViewer1' }), {
    handle: 'SampleViewer1',
  });
  assert.equal(parseAccountSettings({ screen_name: '@bad', user_id: '42' }), null);
  assert.equal(parseAccountSettings({ screen_name: 'viewer', user_id: 'not-an-id' }), null);
});

test('页面内联初始状态可核对当前账号与编号且不执行脚本', () => {
  const state = {
    entities: { users: { entities: {
      '9000000000000000001': {
        rest_id: '9000000000000000001',
        core: { screen_name: 'SampleViewer1' },
        legacy: { screen_name: 'SampleViewer1' },
      },
      '99': { id_str: '99', screen_name: 'other' },
    } } },
    settings: { remote: { settings: { screen_name: 'SampleViewer1' } } },
  };
  assert.deepEqual(parseInitialStateOwner(
    `window.__INITIAL_STATE__=${JSON.stringify(state)};window.__AFTER__={x:"}"};`,
  ), { handle: 'SampleViewer1', id: '9000000000000000001' });

  const handleOnly = { settings: { remote: { settings: { screen_name: 'viewer' } } } };
  assert.deepEqual(parseInitialStateOwner(`window.__INITIAL_STATE__ = ${JSON.stringify(handleOnly)}`), {
    handle: 'viewer',
  });
  assert.deepEqual(parseInitialStateOwner(
    `window.__INITIAL_STATE__=${JSON.stringify({ ...handleOnly, entities: { users: { entities: {
      123: { screen_name: 'viewer' },
    } } } })}`,
  ), { handle: 'viewer', id: '123' });

  assert.equal(parseInitialStateOwner('not initial state'), null);
  assert.equal(parseInitialStateOwner('window.__INITIAL_STATE__={broken'), null);
  assert.equal(parseInitialStateOwner(
    `window.__INITIAL_STATE__=${JSON.stringify(handleOnly)}${' '.repeat(2_000_001)}`,
  ), null);
});

test('非空页缺少游标时不能冒充完整分页', () => {
  const rest = parseRestUsers({ users: [user] });
  assert.deepEqual({ items: rest.items.length, next: rest.next, complete: rest.complete, reason: rest.reason }, {
    items: 1, next: null, complete: false, reason: 'missing-cursor',
  });
  const graph = parseRosterPage({ data: { user: { result: { timeline: { timeline: { instructions: [{ entries: [
    { entryId: 'user-1', content: { itemContent: { user_results: { result: user } } } },
  ] }] } } } } } });
  assert.deepEqual({ items: graph.items.length, next: graph.next, complete: graph.complete, reason: graph.reason }, {
    items: 1, next: null, complete: false, reason: 'missing-cursor',
  });
});

test('明确的 0 终态游标仍判定为正常末页', () => {
  const rest = parseRestUsers({ users: [user], next_cursor: 0 });
  assert.equal(rest.complete, true);
  assert.equal(rest.next, null);
  assert.equal(rest.reason, undefined);
  const graph = parseRosterPage({ data: { user: { result: { timeline: { timeline: { instructions: [{ entries: [
    { entryId: 'user-1', content: { itemContent: { user_results: { result: user } } } },
    { entryId: 'cursor-bottom-0', content: { cursor: { value: '0' }, cursorType: 'Bottom' } },
  ] }] } } } } } });
  assert.equal(graph.complete, true);
  assert.equal(graph.next, '0');
  assert.equal(graph.reason, undefined);
});

test('名单保存保留主页总数，新增帖子保留作者粉丝数', async () => {
  let now = Date.parse(sampledAt);
  const db = {};
  const write = createWriter({ get: async () => structuredClone(db), set: async data => Object.assign(db, structuredClone(data)) }, () => now);
  await write({ type: 'total', account: 'viewer', count: 3290, approx: false });
  await write({ type: 'relations', account: 'viewer', followers: [
    { id: '1', handle: 'a', mutual: true }, { id: '2', handle: 'b', mutual: false },
  ], following: [], people: [], reportedFollowers: 3290 });
  assert.equal(db['total:viewer'].count, 3290);
  assert.equal(db['relations:viewer'][0].followers.length, 2);
  await write({ type: 'sample', account: 'viewer', sampledAt, items: [{
    postId: '9001', authorId: '9000000000000000001', username: 'SampleViewer1', verifiedType: 'blue', followers: 3290,
    createdAt: '2026-12-19T11:00:00.000Z', sampledAt, source: 'for-you', views: 12345, likes: 12, replies: 3,
    retweets: 4, replyTotal: 0, repliesRead: 0, duplicateRender: false,
  }], fans: {} });
  assert.equal(db['posts:viewer'][0].followers, 3290);
});

const interactionUser = (id, handle, name = handle) => ({
  rest_id: id,
  core: {screen_name: handle, name},
  legacy: {screen_name: handle, name},
  is_blue_verified: false,
});

const interactionTweet = (id, author, legacy = {}, extra = {}) => ({
  rest_id: id,
  core: {user_results: {result: author}},
  legacy: {id_str: id, created_at: 'Mon Dec 21 00:00:00 +0000 2026', full_text: 'interaction', ...legacy},
  ...extra,
});

test('互动解析：入向回复和出向回复都能识别', () => {
  const me = interactionUser('1', 'me', 'Me');
  const bob = interactionUser('2', 'bob', 'Bob');
  const entries = [
    {entryId: 'tweet-1', content: {itemContent: {tweet_results: {result:
      interactionTweet('1', bob, {in_reply_to_screen_name: 'me', in_reply_to_user_id_str: '1'})}}}},
    {entryId: 'tweet-2', content: {itemContent: {tweet_results: {result:
      interactionTweet('2', me, {in_reply_to_screen_name: 'bob', in_reply_to_user_id_str: '2'})}}}},
  ];
  const json = {data: {user: {result: {timeline: {timeline: {instructions: [{entries}]}}}}}};
  const events = parseInteractionPage(json, {id: '1', handle: 'me'}).events;
  assert.deepEqual(events.map(row => [row.kind, row.direction, row.authorHandle, row.targetHandle]), [
    ['reply', 'inbound', 'bob', 'me'],
    ['reply', 'outbound', 'me', 'bob'],
  ]);
});

test('互动解析：引用、提及、转推和无作者转推', () => {
  const me = interactionUser('1', 'me', 'Me');
  const bob = interactionUser('2', 'bob', 'Bob');
  const quoted = interactionTweet('90', me);
  const reposted = interactionTweet('91', bob);
  const entries = [
    {entryId: 'tweet-10', content: {itemContent: {tweet_results: {result:
      interactionTweet('10', me, {is_quote_status: true}, {quoted_status_result: {result: quoted}})}}}},
    {entryId: 'tweet-11', content: {itemContent: {tweet_results: {result:
      interactionTweet('11', me, {entities: {user_mentions: [{id_str: '2', screen_name: 'bob', name: 'Bob'}]}})}}}},
    {entryId: 'tweet-12', content: {itemContent: {tweet_results: {result:
      interactionTweet('12', me, {}, {retweeted_status_result: {result: reposted}})}}}},
    {entryId: 'tweet-13', content: {itemContent: {tweet_results: {result:
      interactionTweet('13', me, {retweeted_status_id_str: '700'})}}}},
  ];
  const json = {data: {user: {result: {timeline: {timeline: {instructions: [{entries}]}}}}}};
  const events = parseInteractionPage(json, {id: '1', handle: 'me'}).events;
  assert.deepEqual(events.map(row => [row.kind, row.direction, row.targetHandle]), [
    ['mention', 'outbound', 'bob'],
    ['repost', 'outbound', 'bob'],
  ]);
});

test('互动解析：原生转推外层自动提及不会重复计为互动', () => {
  const me = interactionUser('1', 'me', 'Me');
  const bob = interactionUser('2', 'bob', 'Bob');
  const reposted = interactionTweet('92', bob);
  const entries = [
    {entryId: 'tweet-14', content: {itemContent: {tweet_results: {result:
      interactionTweet('14', me, {
        entities: {user_mentions: [{id_str: '2', screen_name: 'bob', name: 'Bob'}]},
      }, {retweeted_status_result: {result: reposted}})}}}},
    {entryId: 'tweet-15', content: {itemContent: {tweet_results: {result:
      interactionTweet('15', bob, {
        entities: {user_mentions: [{id_str: '1', screen_name: 'me', name: 'Me'}]},
      }, {retweeted_status_result: {result: interactionTweet('93', me)}})}}}},
  ];
  const json = {data: {user: {result: {timeline: {timeline: {instructions: [{entries}]}}}}}};
  const events = parseInteractionPage(json, {id: '1', handle: 'me'}).events;
  assert.deepEqual(events.map(row => [row.tweetId, row.kind, row.direction, row.targetHandle]), [
    ['92', 'repost', 'outbound', 'bob'],
    ['93', 'repost', 'inbound', 'me'],
  ]);
});

test('互动解析：本人一帖提及多人时全部记录，并保留同目标的最高优先级互动', () => {
  const me = interactionUser('1', 'me', 'Me');
  const bob = interactionUser('2', 'bob', 'Bob');
  const carol = interactionUser('3', 'carol', 'Carol');
  const dave = interactionUser('4', 'dave', 'Dave');
  const entries = [
    {entryId: 'tweet-20', content: {itemContent: {tweet_results: {result:
      interactionTweet('20', me, {
        in_reply_to_screen_name: 'bob',
        in_reply_to_user_id_str: '2',
        entities: {user_mentions: [
          {id_str: '2', screen_name: 'bob', name: 'Bob'},
          {id_str: '3', screen_name: 'carol', name: 'Carol'},
          {id_str: '4', screen_name: 'dave', name: 'Dave'},
        ]},
      })}}}},
    {entryId: 'tweet-21', content: {itemContent: {tweet_results: {result:
      interactionTweet('21', me, {
        entities: {user_mentions: [
          {id_str: '3', screen_name: 'carol', name: 'Carol'},
          {id_str: '3', screen_name: 'carol', name: 'Carol'},
        ]},
      })}}}},
  ];
  const json = {data: {user: {result: {timeline: {timeline: {instructions: [{entries}]}}}}}};
  const events = parseInteractionPage(json, {id: '1', handle: 'me'}).events;
  assert.deepEqual(events.map(row => [row.tweetId, row.kind, row.targetId, row.targetHandle]), [
    ['20', 'reply', '2', 'bob'],
    ['20', 'mention', '3', 'carol'],
    ['20', 'mention', '4', 'dave'],
    ['21', 'mention', '3', 'carol'],
  ]);
});

test('搜索时间线响应按 search_by_raw_query 结构解析互动', () => {
  const me = interactionUser('1', 'me', 'Me');
  const bob = interactionUser('2', 'bob', 'Bob');
  const entries = [
    {entryId: 'tweet-701', content: {itemContent: {tweet_results: {result:
      interactionTweet('701', bob, {in_reply_to_screen_name: 'me', in_reply_to_user_id_str: '1'})}}}},
    {entryId: 'tweet-702', content: {itemContent: {tweet_results: {result:
      interactionTweet('702', me, {entities: {user_mentions: [{id_str: '2', screen_name: 'bob', name: 'Bob'}]}})}}}},
  ];
  const json = {
    data: {
      search_by_raw_query: {
        search_timeline: {
          timeline: {
            instructions: [{entries}],
          },
        },
      },
    },
  };
  const events = parseInteractionPage(json, {id: '1', handle: 'me'}).events;
  assert.deepEqual(events.map(row => [row.kind, row.direction, row.authorHandle, row.targetHandle]), [
    ['reply', 'inbound', 'bob', 'me'],
    ['mention', 'outbound', 'me', 'bob'],
  ]);
});

test('互动解析：缺少时间线结构时标记为异常，合法空时间线仍为有效响应', () => {
  const self = {id: '1', handle: 'me'};
  assert.equal(parseInteractionPage({}, self).valid, false);
  assert.equal(parseInteractionPage({data: {}}, self).valid, false);
  assert.equal(parseInteractionPage({data: {timeline: {instructions: 'bad'}}}, self).valid, false);
  assert.equal(parseInteractionPage({data: {timeline: {instructions: []}}}, self).valid, true);
  assert.equal(parseInteractionPage({
    data: {
      search_by_raw_query: {
        search_timeline: {timeline: {instructions: []}},
      },
    },
  }, self).valid, true);
});
