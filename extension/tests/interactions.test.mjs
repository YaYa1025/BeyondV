import test from 'node:test';
import assert from 'node:assert/strict';
import {
  csvCell,
  interactionCircle,
  interactionStoreFrom,
  mergeInteractionEvents,
} from '../lib/interactions.ts';

const DAY = 86_400_000;
const now = Date.parse('2026-12-21T00:00:00Z');
const baseEvent = (overrides = {}) => ({
  tweetId: '100',
  kind: 'reply',
  direction: 'inbound',
  createdAt: now - 60_000,
  authorId: '2',
  authorHandle: 'bob',
  authorName: 'Bob',
  authorAvatar: 'https://pbs.twimg.com/profile_images/2/a.jpg',
  targetId: '1',
  targetHandle: 'me',
  ...overrides,
});

function event(overrides = {}) {
  const next = baseEvent(overrides);
  if (next.kind === 'repost' && next.targetHandle === 'repost') {
    return baseEvent({
      ...overrides,
      authorId: '1',
      authorHandle: 'me',
      targetId: '2',
      targetHandle: 'bob',
    });
  }
  return next;
}

test('收到互动按作者统计，发出互动按目标统计，不再跳过全部入向事件', () => {
  const circle = interactionCircle('me', null, [
    event(),
    event({
      tweetId: '101',
      direction: 'outbound',
      authorId: '1',
      authorHandle: 'me',
      authorName: 'Me',
      targetId: '2',
      targetHandle: 'bob',
      targetName: 'Bob',
    }),
  ]);
  assert.equal(circle.totalEvents, 2);
  assert.equal(circle.inbound, 1);
  assert.equal(circle.outbound, 1);
  assert.equal(circle.users, 1);
  assert.equal(circle.nodes[0].handle, 'bob');
  assert.equal(circle.nodes[0].inbound, 1);
  assert.equal(circle.nodes[0].outbound, 1);
  assert.equal(circle.nodes[0].total, 2);
});

test('同一推文多种关系只保留优先级最高的一种', () => {
  const merged = mergeInteractionEvents([
    event({kind: 'repost', tweetId: '201'}),
    event({kind: 'mention', tweetId: '201'}),
    event({kind: 'quote', tweetId: '201'}),
    event({kind: 'reply', tweetId: '201'}),
  ], [], now);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].kind, 'reply');
});

test('按真实互动总次数降序，同次数按最近互动时间排序', () => {
  const circle = interactionCircle('me', null, [
    event({tweetId: '301', authorId: '2', authorHandle: 'bob', createdAt: now - 5_000}),
    event({tweetId: '302', authorId: '3', authorHandle: 'carol', createdAt: now - 9_000}),
    event({tweetId: '303', authorId: '3', authorHandle: 'carol', createdAt: now - 8_000}),
    event({tweetId: '304', authorId: '2', authorHandle: 'bob', createdAt: now - 4_000}),
  ]);
  assert.deepEqual(circle.nodes.map(node => [node.handle, node.total]), [
    ['bob', 2],
    ['carol', 2],
  ]);
  assert.equal(circle.nodes[0].lastAt, now - 4_000);
});

test('同一对象只有部分事件带编号时仍合并为一个互动用户', () => {
  const circle = interactionCircle('me', null, [
    event({tweetId: '311', authorId: '2', authorHandle: 'bob'}),
    event({
      tweetId: '312',
      direction: 'outbound',
      authorId: '1',
      authorHandle: 'me',
      targetId: undefined,
      targetHandle: 'bob',
    }),
  ]);
  assert.equal(circle.users, 1);
  assert.equal(circle.nodes.length, 1);
  assert.equal(circle.nodes[0].total, 2);
  assert.equal(circle.nodes[0].inbound, 1);
  assert.equal(circle.nodes[0].outbound, 1);
});

test('互动对象映射到关系分类并只保留近 30 天记录', () => {
  const classification = {
    mutual: [{id: '2', handle: 'bob'}],
    unfollowedMe: [],
    followers: [],
    following: [],
    nonFollowback: [],
    notFollowedBack: [],
    abnormal: [],
  };
  const circle = interactionCircle('me', classification, [
    event({tweetId: '401', createdAt: now - 2 * DAY}),
    event({tweetId: '402', createdAt: now - 31 * DAY}),
  ]);
  assert.equal(circle.totalEvents, 1);
  assert.equal(circle.nodes[0].relation, 'mutual');
  const store = interactionStoreFrom({at: now, complete: true, events: [event({tweetId: '403'})]}, now);
  assert.equal(store.complete,true);
  assert.equal(store.events.length, 1);
});

test('互动圈保留全部用户供 CSV 导出，不被展示上限截断', () => {
  const events = Array.from({length: 205}, (_, index) => event({
    tweetId: String(1000 + index),
    authorId: String(2000 + index),
    authorHandle: `user_${index}`,
    authorName: `User ${index}`,
  }));
  const circle = interactionCircle('me', null, events);
  assert.equal(circle.users, 205);
  assert.equal(circle.nodes.length, 205);
  assert.equal(new Set(circle.nodes.map(node => node.handle)).size, 205);
});

test('异常关系优先于普通粉丝或关注关系，取关关系仍保留最高优先级', () => {
  const bob = {id: '2', handle: 'bob'};
  const classification = {
    mutual: [bob],
    unfollowedMe: [],
    followers: [bob],
    following: [bob],
    nonFollowback: [],
    notFollowedBack: [],
    abnormal: [{...bob, reasons: ['restricted']}],
  };
  const circle = interactionCircle('me', classification, [event()]);
  assert.equal(circle.nodes[0].relation, 'abnormal');

  const lost = interactionCircle('me', {
    ...classification,
    unfollowedMe: [bob],
  }, [event()]);
  assert.equal(lost.nodes[0].relation, 'lost');
});

test('CSV 单元格防护公式注入并正确转义引号和换行', () => {
  assert.equal(csvCell('=1+1'), "'=1+1");
  assert.equal(csvCell('+cmd'), "'+cmd");
  assert.equal(csvCell('-1'), "'-1");
  assert.equal(csvCell('@SUM(1,1)'), `"'@SUM(1,1)"`);
  assert.equal(csvCell('@bob', false), '@bob');
  assert.equal(csvCell('A,"B"\nC'), '"A,""B""\nC"');
  assert.equal(csvCell(12), '12');
});

test('真实作者缺失的转推不会被解析成互动用户', async () => {
  const {parseInteractionPage} = await import('../lib/x-api.ts');
  const entries = [{
    entryId: 'tweet-601',
    content: {itemContent: {tweet_results: {result: {
      rest_id: '601',
      legacy: {id_str: '601', retweeted_status_id_str: '700'},
      core: {user_results: {result: {
        rest_id: '1', core: {screen_name: 'me', name: 'Me'},
        legacy: {screen_name: 'me', name: 'Me'},
      }}},
    }}}},
  }];
  const json = {data: {user: {result: {timeline: {timeline: {instructions: [{entries}]}}}}}};
  assert.deepEqual(parseInteractionPage(json, {id: '1', handle: 'me'}).events, []);
});

