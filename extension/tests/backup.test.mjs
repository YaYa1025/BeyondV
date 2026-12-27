import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BEYONDV_BACKUP_SCHEMA,
  BEYONDV_BACKUP_VERSION,
  convertReferenceBackup,
  exportBeyondVBackup,
  mergeImportedData,
  parseBackupFile,
  parseBeyondVBackup,
  parseReferenceBackup,
  restoreBeyondVBackup,
  validateBeyondVBackup,
} from '../lib/backup.ts';
import { classifyRelations } from '../lib/relations.ts';

const at = Date.UTC(2026, 11, 20, 12, 0, 0);
const iso = value => new Date(value).toISOString();
const member = (id, handle, extra = {}) => ({
  id,
  handle,
  name: handle[0].toUpperCase() + handle.slice(1),
  badge: 'none',
  ...extra,
});
const snapshot = (time, followers, following, extra = {}) => ({
  at: time,
  followers,
  following,
  ...extra,
});
const observation = (postId = '101', sampledAt = at) => ({
  postId,
  authorId: '2',
  username: 'target',
  verifiedType: 'blue',
  followers: 1234,
  createdAt: iso(at - 60000),
  sampledAt: iso(sampledAt),
  source: 'home',
  views: 5000,
  likes: 100,
  replies: 10,
  retweets: 20,
  replyTotal: 0,
  repliesRead: 0,
  duplicateRender: false,
});
const summary = (time = at) => ({
  at: time,
  followersTotal: 2,
  followingTotal: 2,
  followersRead: 2,
  followingRead: 2,
  mutual: 1,
  unfollowedMe: 0,
  nonFollowback: 1,
  notFollowedBack: 1,
  abnormal: 0,
  hasBaseline: false,
  changes: {
    newFollowers: 0,
    lostFollowers: 0,
    newFollowing: 0,
    removedFollowing: 0,
    newMutual: 0,
    lostMutual: 0,
  },
});
const person = (id, handle, extra = {}) => ({
  id,
  handle,
  name: handle[0].toUpperCase() + handle.slice(1),
  badge: 'none',
  mutual: false,
  discovered: at,
  followed: null,
  read: true,
  ...extra,
});

const one = member('1', 'alice');
const two = member('2', 'target', { badge: 'blue', mutual: true });
const three = member('3', 'other');
const current = snapshot(at, [one, two], [two, three], {
  reportedFollowers: 2,
  reportedFollowing: 2,
});
const older = snapshot(at - 1000, [one, two], [one, two]);
const partial = snapshot(at - 2000, [two], [two]);

function baseRecords() {
  return {
    settings: {
      days: 30,
      skin: 'neon',
      speeds: [1000, 5000, 10000],
      secretToken: 'do-not-export',
    },
    observations: [observation('102', at - 1000)],
    'posts:alice': [observation('101')],
    'people:alice': [
      person('2', 'target', { mutual: true, read: false }),
      person('3', 'other'),
    ],
    'total:alice': { count: 1234, approx: false, at },
    'relations:alice': [current, older],
    'partial:alice': [partial],
    'trends:alice': { items: ['#ai', '#privacy'], at },
    'history:alice': [summary(at), summary(at - 1000)],
    'mutual:alice': { at, ids: ['2'], established: true },
    'meta:alice': {
      'id:2': {
        id: '2',
        handle: 'target',
        white: true,
        note: 'backup old',
        updatedAt: at,
      },
      'id:3': {
        id: '3',
        handle: 'other',
        ignored: true,
        updatedAt: at,
      },
    },
    'timeline:alice': [{
      at,
      hasBaseline: true,
      events: [{ at, kind: 'newFollowers', id: '2', handle: 'target' }],
    }],
    'interactions:alice': {
      at,
      complete: true,
      events: [{
        tweetId: '7001',
        kind: 'reply',
        direction: 'inbound',
        createdAt: at - 5000,
        authorId: '2',
        authorHandle: 'target',
        targetId: '1',
        targetHandle: 'alice',
        text: 'hello',
      }],
    },
  };
}

test('BeyondV 导出覆盖全部业务键并过滤临时、未知和疑似密钥', () => {
  const raw = {
    ...baseRecords(),
    paused: true,
    panel: true,
    'feedsieve:hot': { cachedAt: at, data: {} },
    'feedsieve:creators': { cachedAt: at, data: {} },
    'session:alice': { token: 'secret' },
    apiKey: 'secret',
    authToken: 'secret',
    unknownKey: { value: 1 },
    'relations:../evil': [],
    'people:BAD HANDLE': [],
  };
  const backup = exportBeyondVBackup(raw, at);
  assert.equal(backup.schema, BEYONDV_BACKUP_SCHEMA);
  assert.equal(backup.version, BEYONDV_BACKUP_VERSION);
  assert.equal(backup.exportedAt, iso(at));
  assert.deepEqual(new Set(Object.keys(backup.records)), new Set([
    'settings',
    'observations',
    ...['relations', 'partial', 'history', 'mutual', 'meta', 'interactions', 'timeline',
      'people', 'total', 'posts', 'trends'].map(prefix => `${prefix}:alice`),
  ]));
  assert.equal(backup.records.settings.days, 30);
  assert.equal(backup.records.settings.skin, 'neon');
  assert.equal('secretToken' in backup.records.settings, false);
  const serialized = JSON.stringify(backup);
  assert.equal(serialized.includes('do-not-export'), false);
  assert.equal(serialized.includes('"apiKey"'), false);
  assert.equal(serialized.includes('feedsieve'), false);
  assert.equal(serialized.includes('session:alice'), false);
  assert.deepEqual(validateBeyondVBackup(serialized), backup);
});

test('旧版重复编号的人员记录在导出时按编号去重', () => {
  const records = baseRecords();
  records['people:alice'] = [
    person('2', 'renamed', { discovered: at + 1000, read: false }),
    person('2', 'target', { discovered: at, read: true }),
  ];
  const backup = exportBeyondVBackup(records, at + 2000);
  assert.deepEqual(
    backup.records['people:alice'].map(row => [row.id, row.handle, row.discovered, row.read]),
    [['2', 'renamed', at, true]],
  );
  assert.deepEqual(validateBeyondVBackup(JSON.stringify(backup)), backup);
});

test('BeyondV 备份往返采用安全合并并保留旧基线与较新元数据', () => {
  const backup = exportBeyondVBackup(baseRecords(), at);
  const existing = {
    settings: { days: 365, skin: 'terminal' },
    'relations:alice': [snapshot(at - 5000, [one], [one])],
    'partial:alice': [snapshot(at - 4000, [one], [one])],
    'mutual:alice': { at: at - 5000, ids: ['9'], established: true },
    'people:alice': [person('9', 'oldfriend', { mutual: true, followed: at + 500 })],
    'meta:alice': {
      'legacy-record': {
        id: '2',
        handle: 'target',
        white: true,
        note: 'current note',
        updatedAt: at + 1000,
      },
      'id:3': {
        id: '3',
        handle: 'other',
        ignored: true,
        updatedAt: at + 500,
      },
    },
    'meta:bob': { 'id:7': { id: '7', handle: 'keep', ignored: true } },
    paused: true,
    unknownKey: { secret: true },
  };
  const before = structuredClone(existing);
  const result = parseBackupFile(JSON.stringify(backup), 'alice', existing);
  assert.equal(result.kind, 'beyondv');
  assert.equal(result.mode, 'merge');
  assert.deepEqual(result.remove, []);
  assert.equal(result.summary.accounts, 1);
  assert.equal(result.summary.records, 13);
  assert.equal(result.summary.snapshots, 3);
  assert.equal(result.summary.mutualIds, 1);
  assert.equal(result.summary.skipped, 0);
  assert.deepEqual(existing, before);

  assert.equal(result.data.settings.days, 30);
  assert.equal(result.data.settings.skin, 'neon');
  assert.deepEqual(result.data['relations:alice'].map(row => row.at), [at, at - 1000]);
  assert.equal(result.data['partial:alice'][0].at, at - 2000);
  assert.deepEqual(
    new Set(result.data['mutual:alice'].ids),
    new Set(['9', '2']),
  );
  assert.equal(result.data['mutual:alice'].established, true);
  assert.deepEqual(
    new Set(result.data['people:alice'].map(row => row.handle)),
    new Set(['oldfriend', 'target', 'other']),
  );
  const targetMeta = result.data['meta:alice']['id:2'];
  assert.equal(targetMeta.note, 'current note');
  assert.equal(targetMeta.white, true);
  assert.equal(targetMeta.updatedAt, at + 1000);
  assert.equal(Object.hasOwn(result.data['meta:alice'], 'legacy-record'), false);
  assert.equal(result.data['meta:alice']['id:3'].updatedAt, at + 500);
  assert.equal(Object.hasOwn(result.data, 'paused'), false);
  assert.equal(Object.hasOwn(result.data, 'unknownKey'), false);
  assert.equal(Object.hasOwn(result.data, 'meta:bob'), false);
});

test('备份合并在改名或用户名复用时按数字编号去重', () => {
  const renamed = mergeImportedData({
    'people:alice': [
      person('42', 'oldname', { discovered: at + 1000, read: false }),
    ],
  }, {
    'people:alice': [
      person('42', 'newname', { discovered: at, read: true }),
    ],
  });
  assert.deepEqual(
    renamed.data['people:alice'].map(row => [row.id, row.handle]),
    [['42', 'oldname']],
  );

  const reused = mergeImportedData({
    'people:alice': [person('43', 'shared', { discovered: at + 1000 })],
  }, {
    'people:alice': [person('42', 'shared', { discovered: at })],
  });
  assert.deepEqual(
    reused.data['people:alice'].map(row => [row.id, row.handle]),
    [['43', 'shared']],
  );
});

test('替换模式只移除旧的受管业务键，不触碰临时和未知键', () => {
  const backup = exportBeyondVBackup(baseRecords(), at);
  const existing = {
    ...baseRecords(),
    'meta:bob': { 'id:7': { id: '7', handle: 'keep', ignored: true } },
    'partial:bob': [snapshot(at - 3000, [one], [one])],
    paused: true,
    unknownKey: { value: 1 },
  };
  const result = restoreBeyondVBackup(backup, existing, { mode: 'replace' });
  assert.equal(result.mode, 'replace');
  assert.deepEqual(result.data, backup.records);
  assert.deepEqual(new Set(result.remove), new Set(['meta:bob', 'partial:bob']));
  assert.equal(result.remove.includes('paused'), false);
  assert.equal(result.remove.includes('unknownKey'), false);
});

test('备份往返保留帖子全文、语言、链接、媒体说明和互动标记', () => {
  const records = baseRecords();
  const full = '备份中的完整正文'.repeat(120);
  records['posts:alice'] = [{
    ...observation('101'),
    excerpt: full.slice(0, 180),
    text: full,
    textKind: 'full',
    language: 'zh-CN',
    links: ['https://example.com/a', 'https://example.com/b'],
    mediaAlt: ['图表说明'],
    hasMedia: true,
    quoteId: '900',
    isReply: true,
    isQuote: true,
  }];
  const backup = exportBeyondVBackup(records, at);
  const restored = validateBeyondVBackup(JSON.stringify(backup));
  const row = restored.records['posts:alice'][0];
  assert.equal(row.text, full);
  assert.equal(row.textKind, 'full');
  assert.equal(row.excerpt, full.slice(0, 180));
  assert.equal(row.language, 'zh-CN');
  assert.deepEqual(row.links, ['https://example.com/a', 'https://example.com/b']);
  assert.deepEqual(row.mediaAlt, ['图表说明']);
  assert.equal(row.hasMedia, true);
  assert.equal(row.quoteId, '900');
  assert.equal(row.isReply, true);
  assert.equal(row.isQuote, true);

  const unavailable = exportBeyondVBackup({
    ...baseRecords(),
    'posts:alice': [{...observation('101'), textKind: 'unavailable'}],
  }, at);
  assert.equal(
    validateBeyondVBackup(JSON.stringify(unavailable)).records['posts:alice'][0].textKind,
    'unavailable',
  );
});

test('旧版备份缺少全文和扩展字段仍可恢复，非法新字段整体拒绝', () => {
  const valid = exportBeyondVBackup(baseRecords(), at);
  const restored = validateBeyondVBackup(JSON.stringify(valid));
  assert.equal(restored.records['posts:alice'][0].text, undefined);
  assert.equal(restored.records['posts:alice'][0].textKind, undefined);

  const withText = (patch) => ({
    ...valid,
    records: {
      ...valid.records,
      'posts:alice': [{...observation('101'), ...patch}],
    },
  });
  for (const value of [
    withText({textKind: 'other'}),
    withText({textKind: 'unavailable', text: '不应存在'}),
    withText({textKind: 'unavailable', excerpt: '不应存在的摘要'}),
    withText({textKind: 'full', text: '字'.repeat(20_001)}),
    withText({textKind: 'excerpt', text: ''}),
    withText({text: '缺少状态'}),
    withText({language: '中文'}),
    withText({links: ['javascript:alert(1)']}),
    withText({links: ['https://example.com/a', 'ftp://example.com/b']}),
    withText({mediaAlt: ['']}),
    withText({hasMedia: 'yes'}),
    withText({quoteId: 'abc'}),
  ]) {
    assert.throws(() => validateBeyondVBackup(value));
    assert.throws(() => restoreBeyondVBackup(value, baseRecords()));
  }
});

test('合并同位置帖子记录时全文不会被摘要覆盖', () => {
  const full = '已有全文'.repeat(100);
  const result = mergeImportedData({
    'posts:alice': [{
      ...observation('101'),
      text: '页面摘要',
      textKind: 'excerpt',
      excerpt: '页面摘要',
    }],
  }, {
    'posts:alice': [{
      ...observation('101'),
      text: full,
      textKind: 'full',
      excerpt: full.slice(0, 180),
    }],
  });
  assert.equal(result.data['posts:alice'][0].text, full);
  assert.equal(result.data['posts:alice'][0].textKind, 'full');
  assert.equal(result.data['posts:alice'][0].excerpt, full.slice(0, 180));
});
test('合并旧版摘要与无正文记录时保持可导出状态', () => {
  const legacy = {...observation('101'), excerpt: '旧版摘要'};
  const unavailable = {...observation('101'), textKind: 'unavailable'};
  for (const [existingRow, incomingRow] of [[legacy, unavailable], [unavailable, legacy]]) {
    const existing = {...baseRecords(), 'posts:alice': [existingRow]};
    const result = mergeImportedData({'posts:alice': [incomingRow]}, existing);
    const row = result.data['posts:alice'][0];
    assert.equal(row.excerpt, '旧版摘要');
    assert.equal(row.text, '旧版摘要');
    assert.equal(row.textKind, 'excerpt');
    assert.doesNotThrow(() => validateBeyondVBackup(
      JSON.stringify(exportBeyondVBackup(result.data, at)),
    ));
  }
});
test('合并同位置帖子记录时保留已知作者粉丝数', () => {
  const existing = {
    'posts:alice': [{
      ...observation('101'),
      followers: 42,
      followersAt: iso(at),
    }],
  };
  const result = mergeImportedData({
    'posts:alice': [{
      ...observation('101'),
      followers: null,
    }],
  }, existing);
  assert.equal(result.data['posts:alice'][0].followers, 42);
  assert.equal(result.data['posts:alice'][0].followersAt, iso(at));
});

test('合并检测报告时兼容旧规则版本与受管制类别', () => {
  const oldReport = {
    id: 'link:9101:old', at: iso(at - 2000), path: 'link', rulesVersion: 'bv-post-rules-1',
    postId: '9101', authorHandle: 'writer', postUrl: 'https://x.com/writer/status/9101',
    summary: '本次已检查范围内未发现明显风险', scopeLabel: '全文',
    counts: { high: 0, medium: 0, low: 0, info: 0 }, categories: [],
    officialStatus: 'none', exposureStatus: 'insufficient', complete: true,
  };
  const newReport = {
    id: 'link:9102:new', at: iso(at - 1000), path: 'link', rulesVersion: 'bv-post-rules-2',
    postId: '9102', authorHandle: 'writer', postUrl: 'https://x.com/writer/status/9102',
    summary: '发现 1 项需核对的内容风险', scopeLabel: '全文',
    counts: { high: 0, medium: 1, low: 0, info: 0 }, categories: ['regulated'],
    officialStatus: 'none', exposureStatus: 'insufficient', complete: true,
  };
  const result = mergeImportedData(
    { 'checks:alice': [newReport] },
    { 'checks:alice': [oldReport] },
  );
  assert.deepEqual(result.data['checks:alice'].map(item => item.id), ['link:9102:new', 'link:9101:old']);
  assert.deepEqual(result.data['checks:alice'][0].categories, ['regulated']);
  assert.equal(result.data['checks:alice'][1].rulesVersion, 'bv-post-rules-1');

  assert.throws(() => mergeImportedData({
    'checks:alice': [{ ...newReport, categories: ['regulated'], counts: 'bad' }],
  }), /无效检测报告|格式无效/);
  assert.throws(() => mergeImportedData({
    'checks:alice': Array.from({ length: 101 }, (_, index) => ({
      ...newReport, id: `link:${index}:x`, postId: String(index),
    })),
  }), /格式无效/);
});

test('检测报告随完整备份导出、校验并可恢复', () => {
  const report = {
    id: 'link:9102:new', at: iso(at - 1000), path: 'link', rulesVersion: 'bv-post-rules-2',
    postId: '9102', authorHandle: 'writer', postUrl: 'https://x.com/writer/status/9102',
    summary: '发现 1 项需核对的内容风险', scopeLabel: '全文',
    counts: { high: 0, medium: 1, low: 0, info: 0 }, categories: ['regulated'],
    officialStatus: 'none', exposureStatus: 'insufficient', complete: true,
  };
  const backup = exportBeyondVBackup({ ...baseRecords(), 'checks:alice': [report] }, at);
  const text = JSON.stringify(backup);
  assert.deepEqual(validateBeyondVBackup(JSON.parse(text)).records['checks:alice'], [report]);
  const restored = restoreBeyondVBackup(JSON.parse(text), {});
  assert.deepEqual(restored.data['checks:alice'], [report]);
});

test('非法顶层、未知键和任一坏记录都会在返回写入前整体拒绝', () => {
  const valid = exportBeyondVBackup(baseRecords(), at);
  const existing = {
    ...baseRecords(),
    'meta:bob': { 'id:7': { id: '7', handle: 'keep', ignored: true } },
  };
  const before = structuredClone(existing);
  const cases = [
    { ...valid, schema: 'other-backup' },
    { ...valid, version: 2 },
    { ...valid, exportedAt: 'not-a-date' },
    { ...valid, extraTopLevel: true },
    { ...valid, records: [] },
    { ...valid, records: { ...valid.records, secret: 'nope' } },
    { ...valid, records: { ...valid.records, 'relations:../bad': [] } },
    {
      ...valid,
      records: {
        ...valid.records,
        'links:alice': 'not-allowed',
        'posts:alice': [{ sampledAt: 'bad' }],
      },
    },
  ];
  for (const value of cases) {
    assert.throws(() => restoreBeyondVBackup(value, existing));
    assert.throws(() => parseBeyondVBackup(value, existing));
  }
  assert.throws(() => mergeImportedData({
    settings: valid.records.settings,
    'posts:alice': [{ sampledAt: 'bad' }],
  }, existing));
  assert.deepEqual(existing, before);
  assert.throws(() => parseBackupFile('{broken', 'alice', existing), /JSON/);
  assert.throws(() => parseBackupFile({ hello: 'world' }, 'alice', existing), /无法识别/);
});

const referenceUser = (id, screenName, name, extra = {}) => ({
  id,
  screenName,
  name,
  avatar: '',
  blue: id === '200',
  verifiedType: '',
  firstSeenAt: at - 30_000,
  lastSeenAt: at,
  ...extra,
});
const referenceSnapshot = (id, time, followingIds, followerIds, mutualIds, extra = {}) => ({
  id,
  at: time,
  complete: true,
  mode: 'GraphQL',
  followingIds,
  followerIds,
  mutualIds,
  ...extra,
});
const avatar = 'https://pbs.twimg.com/profile_images/200/avatar.jpg';

function referenceAccount() {
  return {
    viewerId: '100',
    handle: 'Alice',
    name: 'Alice',
    avatar: '',
    demo: false,
    users: {
      '200': referenceUser('200', 'Bob', 'Bob', { avatar }),
      '300': referenceUser('300', 'Carol', 'Carol'),
      '400': referenceUser('400', 'Dave', 'Dave'),
      '500': referenceUser('500', 'Old', 'Old'),
      '900': referenceUser('900', 'Legacy', 'Legacy'),
      '600': { id: '600', screenName: '', name: '', firstSeenAt: at },
    },
    snapshots: [
      referenceSnapshot('snap-1', at - 3000, ['400', '500'], ['400', '500'], ['400']),
      referenceSnapshot('snap-2', at - 2000, ['300', '200'], ['300', '200'], ['300']),
      referenceSnapshot('snap-3', at - 1000, ['400', '200', '900'], [], []),
      referenceSnapshot('snap-incomplete', at - 500, ['999'], ['999'], ['999'], {
        complete: false,
      }),
      referenceSnapshot('snap-bad-id', at - 100, ['bad'], [], []),
    ],
    whitelist: ['200', '600', '900', 'bad'],
    ignored: ['300'],
    notes: {
      '200': { note: '正常备注', tags: ['重点', '合作'] },
      '300': { note: '=HYPERLINK("http://evil.invalid")', tags: [] },
      '400': '=1+1',
      '600': { note: '缺少合法用户资料' },
    },
    settings: { dailyCap: 999 },
    actionLog: [{ action: 'unfollow', userId: '200' }],
    dailyActions: { date: '2026-12-20', count: 99 },
  };
}

test('参考插件 v1 严格匹配 handle，排除 demo，合并全部完整快照并只转最近两份', () => {
  const backup = {
    version: 1,
    exportedAt: iso(at),
    accounts: {
      '100': referenceAccount(),
      'demo-viewer': {
        viewerId: 'demo-viewer',
        handle: 'alice',
        demo: false,
        users: {},
        snapshots: [],
      },
      '101': {
        viewerId: '101',
        handle: 'alice',
        demo: true,
        users: {},
        snapshots: [],
      },
      '102': {
        viewerId: '102',
        handle: 'bob',
        users: {},
        snapshots: [],
      },
    },
  };
  const existing = {
    'mutual:alice': { at: at - 5000, ids: ['900'], established: true },
    'meta:alice': {
      'legacy-record': {
        id: '200',
        handle: 'bob',
        white: true,
        note: 'existing newer',
        updatedAt: at + 2000,
      },
      'id:300': {
        id: '300',
        handle: 'carol',
        ignored: true,
        note: 'existing old',
        updatedAt: at - 5000,
      },
    },
  };

  const result = parseReferenceBackup(backup, '@ALICE', existing);
  assert.equal(result.kind, 'reference');
  assert.equal(result.mode, 'merge');
  assert.deepEqual(
    new Set(Object.keys(result.converted)),
    new Set(['mutual:alice', 'relations:alice', 'people:alice', 'meta:alice']),
  );
  assert.equal(result.summary.accounts, 1);
  assert.equal(result.summary.records, 4);
  assert.equal(result.summary.snapshots, 2);
  assert.equal(result.summary.mutualIds, 4);
  assert.equal(result.summary.skippedUsers, 1);
  assert.equal(result.summary.skippedSnapshots, 2);
  assert.equal(result.summary.skippedMeta, 3);
  assert.equal(result.summary.skipped, 6);
  assert.equal(result.summary.excludedAccounts, 3);
  assert.equal(JSON.stringify(result.data).includes('actionLog'), false);
  assert.equal(JSON.stringify(result.data).includes('dailyActions'), false);

  const relations = result.data['relations:alice'];
  assert.deepEqual(relations.map(row => row.at), [at - 1000, at - 2000]);
  assert.deepEqual(relations[0].following.map(row => row.handle), ['dave', 'bob', 'legacy']);
  assert.deepEqual(relations[0].followers, []);

  const mutual = result.data['mutual:alice'];
  assert.equal(mutual.established, true);
  assert.deepEqual(
    new Set(mutual.ids),
    new Set(['900', '300', '200', '400', '500']),
  );
  const classified = classifyRelations(
    relations[0],
    undefined,
    true,
    { ids: mutual.ids, established: true },
  );
  assert.deepEqual(
    new Set(classified.unfollowedMe.map(row => row.id)),
    new Set(['400', '200', '900']),
  );

  const people = result.data['people:alice'];
  assert.deepEqual(
    new Set(people.map(row => row.id)),
    new Set(['200', '300', '400', '500', '900']),
  );
  assert.equal(people.some(row => !row.handle || !row.name), false);
  assert.equal(people.find(row => row.id === '200').avatar, avatar);

  const meta = result.data['meta:alice'];
  assert.equal(meta['id:200'].white, true);
  assert.equal(meta['id:200'].note, 'existing newer');
  assert.equal(meta['id:200'].updatedAt, at + 2000);
  assert.equal(Object.hasOwn(meta, 'legacy-record'), false);
  assert.equal(meta['id:300'].ignored, true);
  assert.equal(meta['id:300'].note, 'existing old');
  assert.equal(meta['id:400'].note, '=1+1');
  assert.equal(meta['id:900'].white, true);
  assert.equal(Object.hasOwn(meta, 'id:600'), false);
  assert.equal(Object.hasOwn(meta, 'h:bob'), false);

  const exportedAgain = exportBeyondVBackup(result.data, at + 1000);
  assert.equal(exportedAgain.records['relations:alice'].length, 2);
  assert.equal(exportedAgain.records['mutual:alice'].established, true);
});

test('参考插件账号通过当前 X 数字编号匹配旧用户名，并把数据写入当前用户名分区', () => {
  const account = referenceAccount();
  account.viewerId = '9'.repeat(19);
  account.handle = 'old_name';
  const backup = { version: 1, accounts: { [account.viewerId]: account } };

  const matched = parseReferenceBackup(backup, 'new_name', {}, {
    viewerId: account.viewerId,
  });
  assert.equal(matched.summary.accounts, 1);
  assert.equal(Object.hasOwn(matched.data, 'relations:new_name'), true);
  assert.equal(Object.hasOwn(matched.data, 'mutual:new_name'), true);
  assert.equal(Object.hasOwn(matched.data, 'people:new_name'), true);
  assert.equal(Object.hasOwn(matched.data, 'meta:new_name'), true);
  assert.equal(
    Object.keys(matched.data).some(key => key.endsWith(':' + account.viewerId)),
    false,
  );

  const mismatch = parseReferenceBackup(backup, 'new_name', {}, {
    viewerId: '8'.repeat(19),
  });
  assert.equal(mismatch.summary.accounts, 0);
  assert.deepEqual(mismatch.data, {});
});

test('已知当前数字编号但参考备份只有同名异号账号时不能回退混入旧账号', () => {
  const stale = referenceAccount();
  stale.viewerId = '7'.repeat(19);
  stale.handle = 'alice';
  const backup = { version: 1, accounts: { [stale.viewerId]: stale } };
  const mismatch = parseReferenceBackup(backup, 'alice', {}, {
    viewerId: '9'.repeat(19),
  });
  assert.equal(mismatch.summary.accounts, 0);
  assert.equal(mismatch.summary.excludedAccounts, 1);
  assert.deepEqual(mismatch.data, {});
});

test('参考插件备份存在多个同名账号时只采用当前数字编号，歧义条目不混入', () => {
  const current = referenceAccount();
  current.viewerId = '9'.repeat(19);
  current.handle = 'new_name';
  const stale = referenceAccount();
  stale.viewerId = '8'.repeat(19);
  stale.handle = 'new_name';
  stale.snapshots = [
    referenceSnapshot('stale-only', at + 5000, ['200'], ['200'], ['200']),
  ];
  const backup = {
    version: 1,
    accounts: {
      [current.viewerId]: current,
      [stale.viewerId]: stale,
    },
  };

  const matched = parseReferenceBackup(backup, 'new_name', {}, {
    viewerId: current.viewerId,
  });
  assert.equal(matched.summary.accounts, 1);
  assert.equal(matched.summary.excludedAccounts, 1);
  assert.equal(matched.data['relations:new_name'][0].at, at - 1000);
  assert.equal(matched.data['relations:new_name'].some(
    row => row.at === at + 5000,
  ), false);

  const ambiguous = parseReferenceBackup(backup, 'new_name', {});
  assert.equal(ambiguous.summary.accounts, 0);
  assert.equal(ambiguous.summary.excludedAccounts, 2);
  assert.deepEqual(ambiguous.data, {});
});

test('参考备份中的恶意公式备注保持纯文本且不会带入设置或操作日志', () => {
  const backup = { version: 1, accounts: { '100': referenceAccount() } };
  const result = convertReferenceBackup(backup, 'alice');
  assert.equal(result.data['meta:alice']['id:300'].note, '=HYPERLINK("http://evil.invalid")');
  assert.equal(result.data['meta:alice']['id:200'].note, '正常备注\n标签：重点、合作');
  assert.equal(typeof result.data['meta:alice']['id:300'].note, 'string');
  assert.equal(Object.keys(result.data).some(key => key === 'settings'), false);
  assert.equal(Object.keys(result.data).some(key => key.includes('actionLog')), false);
  assert.equal(Object.keys(result.data).some(key => key.includes('dailyActions')), false);
});

test('缺失合法用户资料时跳过不完整快照与用户，不伪造空用户名并计数', () => {
  const users = {
    '200': referenceUser('200', 'Bob', 'Bob'),
    '600': { id: '600', screenName: '', name: '' },
  };
  const account = {
    viewerId: '100',
    handle: 'alice',
    users,
    snapshots: [
      referenceSnapshot('new-missing', at, ['200', '700'], ['200', '700'], ['200', '700']),
      referenceSnapshot('old-valid', at - 1000, ['200'], ['200'], ['200']),
    ],
  };
  const existing = {
    'people:alice': [person('900', 'keep')],
  };
  const result = convertReferenceBackup({ version: 1, accounts: { '100': account } }, 'alice', existing);
  assert.equal(result.summary.skippedUsers, 2);
  assert.equal(result.summary.skippedSnapshots, 1);
  assert.equal(result.summary.skipped, 3);
  assert.equal(result.data['relations:alice'].length, 1);
  assert.equal(result.data['relations:alice'][0].at, at - 1000);
  assert.deepEqual(
    new Set(result.data['people:alice'].map(row => row.handle)),
    new Set(['keep', 'bob']),
  );
  assert.equal(
    result.data['people:alice'].some(row => !row.handle || !row.name),
    false,
  );
});

test('不完整扫描不会生成 relations 或 mutual，也不会覆盖已有完整数据', () => {
  const existingRelations = [snapshot(at - 100, [one, two], [two])];
  const existingMutual = { at: at - 100, ids: ['2'], established: true };
  const existing = {
    'relations:alice': existingRelations,
    'mutual:alice': existingMutual,
  };
  const account = {
    viewerId: '100',
    handle: 'alice',
    users: { '200': referenceUser('200', 'Bob', 'Bob') },
    snapshots: [
      referenceSnapshot('incomplete', at, ['200'], ['200'], ['200'], { complete: false }),
      referenceSnapshot('illegal-zero', at + 1000, ['0'], [], []),
    ],
  };
  const before = structuredClone(existing);
  const result = parseBackupFile(
    { version: 1, accounts: { '100': account } },
    'alice',
    existing,
  );
  assert.equal(result.kind, 'reference');
  assert.equal(Object.hasOwn(result.data, 'relations:alice'), false);
  assert.equal(Object.hasOwn(result.data, 'mutual:alice'), false);
  assert.equal(Object.hasOwn(result.data, 'people:alice'), true);
  assert.equal(result.summary.skippedSnapshots, 2);
  assert.deepEqual(existing, before);
});

test('参考备份的互关只按关注与粉丝名单交集计算', () => {
  const account = {
    viewerId: '100',
    handle: 'alice',
    users: {
      '200': referenceUser('200', 'Bob', 'Bob'),
      '300': referenceUser('300', 'Carol', 'Carol'),
    },
    snapshots: [
      referenceSnapshot(
        'forged-mutual',
        at,
        ['200', '300'],
        ['300'],
        ['200', '300'],
      ),
    ],
  };
  const result = parseReferenceBackup({
    version: 1,
    accounts: { '100': account },
  }, 'alice');
  assert.deepEqual(result.data['mutual:alice'].ids, ['300']);
  const latest = result.data['relations:alice'][0];
  assert.equal(latest.followers.find(row => row.id === '300').mutual, true);
  assert.equal(latest.following.find(row => row.id === '200').mutual, false);
  const classified = classifyRelations(
    latest,
    undefined,
    true,
    { ids: result.data['mutual:alice'].ids, established: true },
  );
  assert.deepEqual(classified.unfollowedMe, []);
  assert.deepEqual(classified.nonFollowback.map(row => row.id), ['200']);
});

test('demo 与跨 handle 账号全部排除，非法顶层与 accounts 严格拒绝', () => {
  const demo = convertReferenceBackup({
    version: 1,
    accounts: {
      'demo-viewer': {
        viewerId: 'demo-viewer',
        handle: 'alice',
        users: {},
        snapshots: [],
      },
      '101': {
        viewerId: '101',
        handle: 'alice',
        demo: true,
        users: {},
        snapshots: [],
      },
      '102': {
        viewerId: '102',
        handle: 'bob',
        users: {},
        snapshots: [],
      },
    },
  }, 'alice');
  assert.deepEqual(demo.data, {});
  assert.equal(demo.summary.accounts, 0);
  assert.equal(demo.summary.excludedAccounts, 3);
  assert.equal(demo.summary.skipped, 0);

  for (const bad of [
    null,
    [],
    { version: 2, accounts: {} },
    { version: '1', accounts: {} },
    { version: 1, accounts: [] },
    { version: 1, accounts: null },
    { version: 1, accounts: { '100': null } },
    { version: 1, accounts: { '100': [] } },
  ]) {
    assert.throws(() => convertReferenceBackup(bad, 'alice'));
  }
});

test('numeric meta 合并优先采用较新 updatedAt，并迁移旧记录键', () => {
  const existing = {
    'meta:alice': {
      'legacy-bob': {
        id: '200',
        handle: 'bob',
        note: 'current newer',
        white: true,
        updatedAt: 200,
      },
      'id:300': {
        id: '300',
        handle: 'carol',
        note: 'old note',
        ignored: true,
        updatedAt: 200,
      },
      'h:dave': {
        handle: 'dave',
        white: true,
        updatedAt: 50,
      },
    },
  };
  const plan = mergeImportedData({
    'meta:alice': {
      'other:bob': {
        id: '200',
        handle: 'bob',
        note: 'incoming older',
        ignored: true,
        updatedAt: 100,
      },
      'id:300': {
        id: '300',
        handle: 'carol',
        note: 'new note',
        updatedAt: 300,
      },
      'id:400': {
        id: '400',
        handle: 'dave',
        ignored: true,
      },
    },
  }, existing);
  const meta = plan.data['meta:alice'];
  assert.equal(meta['id:200'].note, 'current newer');
  assert.equal(meta['id:200'].white, true);
  assert.equal(meta['id:200'].ignored, true);
  assert.equal(meta['id:200'].updatedAt, 200);
  assert.equal(Object.hasOwn(meta, 'legacy-bob'), false);
  assert.equal(meta['id:300'].note, 'new note');
  assert.equal(meta['id:300'].ignored, true);
  assert.equal(meta['id:300'].updatedAt, 300);
  assert.equal(meta['id:400'].ignored, true);
  assert.equal(meta['id:400'].white, true);
  assert.equal(Object.hasOwn(meta, 'h:dave'), false);
});
