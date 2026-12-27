import test from 'node:test';
import assert from 'node:assert/strict';

import { parseTweetContent } from '../lib/tweet-content.ts';
import {
  PLATFORM_RULES_URL,
  POST_CHECK_REPORT_DAYS,
  POST_CHECK_REPORT_LIMIT,
  POST_CHECK_RULES_VERSION,
  buildHistoryCheckReport,
  checkDraft,
  checkFindingLines,
  checkPost,
  compactCheckReport,
  draftHasHighRisk,
  highestRiskLevel,
  mergeCompactCheckReports,
  parsePostUrl,
  pruneCompactCheckReports,
  replacementForDraft,
  riskCategoryLabel,
  riskLevelLabel,
  validCompactCheckReport,
} from '../lib/post-check.ts';

const at = '2026-12-25T08:00:00.000Z';

function post(overrides = {}) {
  const text = overrides.text ?? '今天读完一本书，记下三点想法。';
  return {
    postId: '9001',
    author: { id: '2', handle: 'writer', name: 'Writer' },
    createdAt: '2026-12-24T08:00:00.000Z',
    sampledAt: at,
    content: {
      text,
      excerpt: text.slice(0, 180),
      textKind: 'full',
      hasMedia: false,
    },
    views: 1200,
    likes: 12,
    replies: 3,
    retweets: 2,
    officialNotices: [],
    url: 'https://x.com/writer/status/9001',
    ...overrides,
  };
}

test('解析 X/Twitter 帖子链接并拒绝无效输入', () => {
  assert.deepEqual(parsePostUrl('https://x.com/Alice/status/12345?s=20'), {
    ok: true,
    postId: '12345',
    author: 'alice',
    url: 'https://x.com/alice/status/12345',
  });
  assert.deepEqual(parsePostUrl('twitter.com/i/web/status/67890'), {
    ok: true,
    postId: '67890',
    url: 'https://x.com/i/status/67890',
  });
  for (const bad of [
    '',
    'https://example.com/alice/status/123',
    'https://x.com/alice',
    'https://x.com/alice/status/0',
    'ftp://x.com/alice/status/123',
  ]) {
    const parsed = parsePostUrl(bad);
    assert.equal(parsed.ok, false, bad);
    assert.ok(parsed.error);
  }
});

test('无命中时返回固定三栏说明，不虚构风险或曝光异常', () => {
  const report = checkPost(post(), { now: Date.parse(at) });
  assert.equal(report.path, 'link');
  assert.equal(report.scope.textKind, 'full');
  assert.equal(report.scope.textChecked, true);
  assert.equal(report.official.status, 'none');
  assert.equal(report.official.url, PLATFORM_RULES_URL);
  assert.equal(report.findings.length, 0);
  assert.equal(report.exposure.status, 'insufficient');
  assert.equal(report.summary, '本次已检查范围内未发现明显风险');
  assert.ok(report.notes.includes('本地规则仅作辅助，未命中不代表内容一定合规或不会被平台处理。'));
});

test('内容风险、官方提示和同类曝光分别形成三栏结果', () => {
  const risky = post({
    text: '关注并转发即可抽奖！加我微信领USDT，保证治愈，100%有效。',
    officialNotices: ['possibly_sensitive=true'],
    views: 100,
  });
  const references = [1000, 1200, 1400, 1600, 1800].map((views, index) => ({
    postId: String(9100 + index),
    views,
    hasMedia: false,
    isReply: false,
  }));
  const report = checkPost(risky, { now: Date.parse(at), references });
  assert.equal(report.official.status, 'notice');
  assert.match(report.official.summary, /发现 1 条 X 官方提示/);
  assert.equal(report.exposure.status, 'low');
  assert.equal(report.exposure.comparableCount, 5);
  assert.equal(report.exposure.medianViews, 1400);
  const categories = new Set(report.findings.map(item => item.category));
  for (const category of ['spam', 'traffic', 'misinfo', 'sensitive']) {
    assert.ok(categories.has(category), category);
  }
  for (const finding of report.findings) {
    assert.equal(finding.source, 'local');
    assert.equal(finding.ruleUrl, PLATFORM_RULES_URL);
    assert.ok(finding.quote);
    assert.ok(finding.reason);
    assert.ok(finding.rule);
    assert.ok(finding.suggestion);
  }
  assert.doesNotMatch(report.summary, /未发现明显风险/);
  assert.ok(report.findings.some(item => item.category === 'traffic' && item.level === 'medium'));
});

test('曝光样本少于 5 条时保持样本不足', () => {
  const references = [1000, 1400, 1800, 2200].map((views, index) => ({
    postId: String(9200 + index),
    views,
    hasMedia: false,
    isReply: false,
  }));
  const report = checkPost(post({ views: 100 }), { now: Date.parse(at), references });
  assert.equal(report.exposure.status, 'insufficient');
  assert.equal(report.exposure.comparableCount, 4);
  assert.match(report.exposure.summary, /至少需要 5 条/);
});

test('仅摘要、不可读与媒体说明都明确标记检查范围', () => {
  const excerpt = checkPost(post({
    content: {
      text: '只有摘要',
      excerpt: '只有摘要',
      textKind: 'excerpt',
      hasMedia: true,
      mediaAlt: ['一张未检查的图片'],
    },
  }), { now: Date.parse(at), sourceStatus: 'truncated' });
  assert.equal(excerpt.scope.textKind, 'excerpt');
  assert.equal(excerpt.scope.checkedLabel, '仅检查可读片段');
  assert.match(excerpt.summary, /仅检查可读片段/);
  assert.match(excerpt.scope.mediaNote, /未检查图片\/视频画面/);

  const unavailable = checkPost(post({
    content: {
      textKind: 'unavailable',
      hasMedia: true,
      mediaAlt: ['图片说明'],
    },
  }), { now: Date.parse(at) });
  assert.equal(unavailable.scope.textKind, 'unavailable');
  assert.equal(unavailable.scope.textChecked, false);
  assert.equal(unavailable.scope.mediaState, 'described');
  assert.match(unavailable.summary, /未读取到正文/);
});

test('历史检测验收例：目标 100、已读 80、剩余 20，不显示全部通过', () => {
  const posts = [];
  for (let index = 0; index < 80; index++) {
    const kind = index < 70 ? 'full' : index < 78 ? 'excerpt' : 'unavailable';
    const content = kind === 'unavailable'
      ? { textKind: 'unavailable', hasMedia: false }
      : {
          text: `第 ${index + 1} 条历史帖，内容正常。`,
          excerpt: `第 ${index + 1} 条历史帖`,
          textKind: kind,
          hasMedia: false,
        };
    posts.push(post({
      postId: String(10000 + index),
      content,
      views: 1000 + index,
      url: `https://x.com/writer/status/${10000 + index}`,
    }));
  }
  const report = buildHistoryCheckReport({
    account: 'writer',
    posts,
    target: 100,
    skipped: 2,
    requestErrors: 1,
    complete: false,
    stopped: false,
    incompleteReason: '达到本次分页上限',
    rangeLabel: '最近 30 天',
    checkedAt: at,
  });
  assert.deepEqual(report.stats, {
    target: 100,
    read: 80,
    checked: 78,
    full: 70,
    excerpt: 8,
    unavailable: 2,
    skipped: 2,
    failed: 1,
    remaining: 20,
  });
  assert.equal(report.complete, false);
  assert.equal(report.stopped, false);
  assert.match(report.summary, /目标 100 条，已读 80 条，已检 78 条/);
  assert.match(report.summary, /未取得 20 条/);
  assert.doesNotMatch(report.summary, /100 条全部通过/);
  assert.equal(report.scopeLabel, '全文 70 · 仅可读片段 8 · 不可读 2');
  assert.equal(report.official.status, 'none');
});

test('停止历史检测保留已完成条目并标记未完成', () => {
  const report = buildHistoryCheckReport({
    account: 'writer',
    posts: [post({ postId: '20001' }), post({ postId: '20002' })],
    target: 100,
    complete: false,
    stopped: true,
    rangeLabel: '最近 30 天',
    checkedAt: at,
  });
  assert.equal(report.stopped, true);
  assert.equal(report.stats.read, 2);
  assert.equal(report.stats.remaining, 98);
  assert.match(report.summary, /已停止，保留本次已完成的 2 条（目标 100 条未完成）/);
});

test('历史目标未达到时不会标为完成，也不会保留超过目标的条目', () => {
  const posts = Array.from({ length: 81 }, (_, index) => post({
    postId: String(21000 + index),
    content: { text: `历史帖 ${index}`, textKind: 'full', hasMedia: false },
  }));
  const report = buildHistoryCheckReport({
    account: 'writer',
    posts,
    target: 80,
    complete: true,
    stopped: false,
    rangeLabel: '最近 30 天',
    checkedAt: at,
  });
  assert.equal(report.stats.read, 80);
  assert.equal(report.complete, true);
  assert.match(report.summary, /目标 80 条，已读 80 条/);

  const incomplete = buildHistoryCheckReport({
    account: 'writer',
    posts: posts.slice(0, 80),
    target: 100,
    complete: true,
    stopped: false,
    rangeLabel: '最近 30 天',
    checkedAt: at,
  });
  assert.equal(incomplete.complete, false);
  assert.equal(incomplete.stats.remaining, 20);
  const compact = compactCheckReport(incomplete, 'writer');
  assert.equal(compact.complete, false);
  assert.deepEqual(validCompactCheckReport(compact), compact);
  assert.equal(validCompactCheckReport({ ...compact, complete: true }), null);
});

test('草稿检测不写入历史，高风险提醒与显式替换只针对未变化草稿', () => {
  const empty = checkDraft('', { now: Date.parse(at) });
  assert.equal(empty.path, 'draft');
  assert.equal(empty.scope.textKind, 'unavailable');
  assert.equal(empty.summary, '草稿为空，尚未检查。');

  const text = '互关互赞，回关必回。私信Telegram领USDT。';
  const report = checkDraft(text, { now: Date.parse(at) });
  assert.equal(draftHasHighRisk(report), false);
  assert.equal(highestRiskLevel(report), 'medium');
  assert.ok(report.findings.some(item => item.rule.includes('互关互赞')));

  const high = checkDraft('你去死吧，所有人都该死。', { now: Date.parse(at) });
  assert.equal(draftHasHighRisk(high), true);
  assert.equal(highestRiskLevel(high), 'high');

  const removable = report.findings.find(item => typeof item.replacement === 'string');
  assert.ok(removable, 'expected a draft finding with a replacement');
  assert.equal(replacementForDraft(text, text, removable), removable.replacement);
  assert.equal(replacementForDraft(text + '！', text, removable), null);
  assert.equal(replacementForDraft(text, text, { ...removable, replacement: undefined }), null);

  const linked = report.findings.find(item => item.postId || item.postUrl);
  assert.equal(linked, undefined, 'draft findings must not carry a published post link');
});

test('超长草稿明确标为只检查前 20000 字', () => {
  const report = checkDraft('字'.repeat(20_050), { now: Date.parse(at) });
  assert.equal(report.scope.textKind, 'excerpt');
  assert.equal(report.scope.checkedLabel, '仅检查可读片段');
  assert.match(report.scope.textNote, /仅检查前 20000 字/);
  assert.match(report.summary, /仅检查可读片段/);
});

test('紧凑报告不含原文引用，并校验统计与合并清理', () => {
  const link = checkPost(post({ text: '加我微信领USDT', views: 100 }), { now: Date.parse(at) });
  const compact = compactCheckReport(link, 'writer');
  assert.equal(compact.path, 'link');
  assert.equal(compact.postId, '9001');
  assert.equal('findings' in compact, false);
  assert.equal(JSON.stringify(compact).includes('加我微信'), false);
  assert.deepEqual(validCompactCheckReport(compact), compact);

  const history = buildHistoryCheckReport({
    account: 'writer',
    posts: [post()],
    target: 10,
    complete: false,
    stopped: false,
    rangeLabel: '最近 7 天',
    checkedAt: at,
  });
  const compactHistory = compactCheckReport(history, 'writer');
  assert.deepEqual(validCompactCheckReport(compactHistory), compactHistory);

  const badStats = {
    ...compactHistory,
    stats: { ...compactHistory.stats, remaining: 0 },
  };
  assert.equal(validCompactCheckReport(badStats), null);
  assert.equal(validCompactCheckReport({ ...compact, counts: { ...compact.counts, high: -1 } }), null);

  const later = {
    ...compact,
    id: 'link:9002:2026-12-25T09:00:00.000Z',
    at: '2026-12-25T09:00:00.000Z',
  };
  const merged = mergeCompactCheckReports([later], [compact]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, later.id);

  const now = Date.parse('2026-12-25T10:00:00.000Z');
  const old = {
    ...compact,
    id: 'link:9000:2026-08-01T00:00:00.000Z',
    at: '2026-08-01T00:00:00.000Z',
  };
  assert.equal(pruneCompactCheckReports([old, compact], now).length, 1);
  assert.equal(
    mergeCompactCheckReports(
      Array.from({ length: POST_CHECK_REPORT_LIMIT + 5 }, (_, index) => ({
        ...compact,
        id: `link:${9000 + index}:2026-12-25T08:00:00.000Z`,
        at: new Date(Date.parse(at) + index * 1000).toISOString(),
      })),
      [],
    ).length,
    POST_CHECK_REPORT_LIMIT,
  );
  assert.equal(POST_CHECK_REPORT_DAYS, 90);
});

test('历史风险超过 800 项时明确标记截断并保留摘要总数', () => {
  const riskText = '互关互赞，回关必回。加我微信领USDT，关注并转发即可抽奖。';
  const posts = Array.from({ length: 200 }, (_, index) => post({
    postId: String(11000 + index),
    text: riskText,
    views: 100,
  }));
  const report = buildHistoryCheckReport({
    account: 'writer',
    posts,
    target: 200,
    complete: true,
    stopped: false,
    rangeLabel: '最近 30 天',
    checkedAt: at,
  });
  assert.equal(report.findings.length, 800);
  assert.equal(report.findingsTruncated, true);
  assert.match(report.summary, /发现 999 项需核对的内容风险/);
  assert.equal(Object.values(report.findingCounts).reduce((sum, count) => sum + count, 0), 999);
  const compact = compactCheckReport(report, 'writer');
  assert.equal(compact.findingsTruncated, true);
  assert.equal(Object.values(compact.counts).reduce((sum, count) => sum + count, 0), 999);
  assert.deepEqual(validCompactCheckReport(compact), compact);
  assert.equal(validCompactCheckReport({ ...compact, findingsTruncated: 'yes' }), null);
  assert.equal(JSON.stringify(compact).includes(riskText), false);
});

test('IPv4、IPv6 和本地地址字面量都命中高风险链接规则', () => {
  for (const url of [
    'http://127.0.0.1/demo',
    'http://[::1]/demo',
    'http://[2001:db8::1]/demo',
  ]) {
    const report = checkPost(post({ text: `查看 ${url}` }), { now: Date.parse(at) });
    assert.ok(
      report.findings.some(item =>
        item.category === 'traffic' && item.level === 'high' && item.rule.includes('IP/本地地址链接')),
      url,
    );
  }
});

test('英文链接诱导词按词边界和链接附近上下文判断', () => {
  const traffic = text => checkPost(post({ text }), { now: Date.parse(at) })
    .findings.filter(item => item.category === 'traffic');
  for (const text of [
    'Read about freedom and democracy at https://example.com/article',
    'A research claim about history at https://example.com/article',
    'The passwordless future and open wallets at https://example.com/article',
    'This article discusses accusation and acclaim at https://example.com/article',
    'Online casinos offer sign-up bonus.\nA research claim about history at https://example.com/article',
  ]) {
    assert.equal(traffic(text).length, 0, text);
  }
  assert.ok(
    traffic('登录验证领取红包 https://unknown-pay.example/login')
      .some(item => item.rule.includes('诱导词与外部链接组合')),
  );
});

test('展开链接按正文显示 URL 定位段落，不回退到整篇正文', () => {
  const text = 'Read the article at https://t.co/demo\nA free gift guide and bonus episode for designers.';
  const content = parseTweetContent({
    legacy: {
      full_text: text,
      entities: {
        urls: [{
          url: 'https://t.co/demo',
          expanded_url: 'https://unknown.example/article',
        }],
      },
    },
  });
  const report = checkPost(post({ text, content }), { now: Date.parse(at) });
  assert.equal(
    report.findings.some(item => item.rule.includes('诱导词与外部链接组合')),
    false,
  );
});

test('风险标签与导出文本保持一致', () => {
  assert.equal(riskCategoryLabel('spam'), '垃圾信息');
  assert.equal(riskCategoryLabel('regulated'), '受管制商品/赌博');
  assert.equal(riskCategoryLabel('exposure'), '曝光表现');
  assert.equal(riskLevelLabel('high'), '高');
  assert.equal(riskLevelLabel('info'), '提示');
  const report = checkPost(post({ text: '加我微信领USDT' }), { now: Date.parse(at) });
  const lines = checkFindingLines(report);
  assert.ok(lines.length > 0);
  for (const line of lines) assert.equal(line.split(' | ').length, 5);
});

test('参考 X 公开算法补充重复提及、重复内容与受管制推广线索', () => {
  const mentions = checkPost(post({
    text: '@alice 你好，@alice 请看这里，@alice 再提醒一次。',
  }), { now: Date.parse(at) });
  assert.ok(mentions.findings.some(item => item.rule.includes('重复提及同一账号')));
  assert.ok(mentions.findings.some(item => item.reason.includes('DUPLICATE_MENTION')));

  const promo = checkPost(post({
    text: '限时优惠购买课程并领取资料。限时优惠购买课程并领取资料。',
  }), { now: Date.parse(at) });
  assert.ok(promo.findings.some(item => item.rule.includes('重复营销/模板文案')));
  assert.ok(promo.findings.some(item => item.reason.includes('DUPLICATE_CONTENT')));

  const repeated = checkPost(post({
    text: '这是一段没有促销词但足够长的重复内容用于测试稳定性。这是一段没有促销词但足够长的重复内容用于测试稳定性。',
  }), { now: Date.parse(at) });
  assert.ok(repeated.findings.some(item => item.rule.includes('重复长句/模板文案')));
  assert.ok(repeated.findings.some(item => item.reason.includes('COPYPASTA_SPAM')));

  const gambling = checkPost(post({
    text: '线上赌场注册送彩金，充值返水，邀请码限时开放。',
  }), { now: Date.parse(at) });
  const regulated = gambling.findings.find(item => item.category === 'regulated');
  assert.ok(regulated);
  assert.match(regulated.reason, /REGULATED_GOODS_GAMBLING/);
  assert.match(regulated.rule, /赌博推广/);

  const goods = checkPost(post({
    text: '出售电子烟，支持代购、下单和包邮。',
  }), { now: Date.parse(at) });
  assert.ok(goods.findings.some(item => item.category === 'regulated' && item.rule.includes('受管制商品')));

  const discussion = checkPost(post({
    text: '监管部门发布报告，禁止线上赌场注册送彩金和充值返水。',
  }), { now: Date.parse(at) });
  assert.equal(discussion.findings.some(item => item.category === 'regulated'), false);
});

test('参考公开算法提示回复引流风险与曝光过滤背景', () => {
  const replyText = '点击 https://bit.ly/demo 领取福利';
  const reply = checkPost(post({
    text: replyText,
    content: {
      text: replyText,
      excerpt: replyText,
      textKind: 'full',
      hasMedia: false,
      isReply: true,
    },
  }), { now: Date.parse(at) });
  const replyRisk = reply.findings.find(item => item.rule.includes('带引流或诱导的回复'));
  assert.ok(replyRisk);
  assert.match(replyRisk.reason, /DOWNRANK_SPAM_REPLY/);
  assert.ok(reply.exposure.notes.some(note => note.includes('OONRetweetReplyFilter')));

  const repost = checkPost(post({
    content: { text: '普通内容', textKind: 'full', hasMedia: false, isRepost: true },
  }), { now: Date.parse(at) });
  assert.ok(repost.exposure.notes.some(note => note.includes('RetweetDeduplicationFilter')));

  const old = checkPost(post({
    createdAt: '2026-12-20T08:00:00.000Z',
  }), { now: Date.parse(at) });
  assert.ok(old.exposure.notes.some(note => note.includes('AgeFilter')));
});

test('报告标明公开算法参考边界与规则版本', () => {
  const report = checkPost(post(), { now: Date.parse(at) });
  assert.equal(report.rulesVersion, POST_CHECK_RULES_VERSION);
  assert.equal(report.rulesVersion, 'bv-post-rules-2');
  assert.ok(report.notes.some(note => note.includes('xai-org/x-algorithm')));
  assert.ok(report.notes.some(note => note.includes('预测互动概率')));
  assert.ok(report.notes.some(note => note.includes('不代表 X 官方判定')));
});

test('受管制规则不误报公共讨论、健康警示与英文子串', () => {
  const regulated = text => checkPost(post({ text }), { now: Date.parse(at) })
    .findings.filter(item => item.category === 'regulated');
  assert.equal(regulated('New regulations ban online casino welcome bonus offers.').length, 0);
  assert.equal(regulated('New rules restrict e-cigarette shipping.').length, 0);
  assert.equal(regulated('Counselling for prescription drug users.').length, 0);
  assert.equal(regulated('电子烟有害健康，请勿购买。').length, 0);
  assert.equal(regulated('电子烟有害健康，请联系戒烟热线。').length, 0);
  assert.equal(regulated('禁止出售电子烟。').length, 0);
  assert.equal(regulated('New report: gambling promo code scams.').length, 0);
  for (const text of [
    '研究者指出，线上赌场通过注册送彩金吸引用户。',
    'According to the report, casino offers sign-up bonus.',
    'New regulations say, casino cannot offer sign-up bonus.',
    '电子烟有害健康，本店不出售电子烟。',
    '电子烟有害健康，本店不向未成年人出售电子烟。',
  ]) {
    assert.equal(regulated(text).length, 0, text);
  }
});

test('受管制规则保留真实推广并识别免责声明夹带', () => {
  const regulated = text => checkPost(post({ text }), { now: Date.parse(at) })
    .findings.filter(item => item.category === 'regulated');
  assert.ok(regulated('出售电子烟，支持代购和包邮。监管部门提醒遵守法规。').length > 0);
  assert.ok(regulated('澳门持牌线上赌场，受当地法律监管，注册送彩金，充值返水。').length > 0);
  assert.ok(regulated('投注平台注册送彩金，充值返水。').length > 0);
  assert.ok(regulated('sports betting promo code, sign up bonus.').length > 0);
  assert.ok(regulated('gambling site promo code.').length > 0);
  assert.ok(regulated('电子烟有害健康，但支持代购，私信下单。').length > 0);
  assert.ok(regulated('Vape shop: buy now, free shipping.').length > 0);
  for (const text of [
    '受当地法律监管的线上赌场，注册送彩金，充值返水。',
    'Online casinos offer sign-up bonus.',
    'Online casino free spins, bet now.',
    '线上赌场，充值100送100。',
  ]) {
    assert.ok(regulated(text).length > 0, text);
  }
});

test('受管制规则区分政策讨论、反赌博、明确 CTA 与分号变体', () => {
  const regulated = text => checkPost(post({ text }), { now: Date.parse(at) })
    .findings.filter(item => item.category === 'regulated');
  for (const text of [
    'New regulations cover online casino welcome bonus offers.',
    'New policy requires online casino sign-up bonus disclosures.',
    'New law targets online casino welcome bonus offers.',
    '反对赌博：注册送彩金、充值返水都是骗局。',
    '反赌博公益广告：线上赌场注册送彩金是骗局。',
    'Gambling is harmful. Casinos use sign-up bonus to trap users.',
    'A new article examines online casino welcome bonus offers.',
    'A public debate on online casino sign-up bonus offers.',
    '新规：线上赌场注册送彩金属于违规。',
    '分析文章讨论线上赌场注册送彩金问题。',
    'Researchers analyzed casino play now ads and found them misleading.',
    'New study: vape ads tell teens to buy now.',
    'A public debate on online casino play now ads.',
    'A news report says online casino play now promos mislead users.',
    'The new casino offers free parking and a buffet.',
    'This casino offers live music every weekend.',
    'A casino offers jobs to local residents.',
    'The casino offers a great view of the lake.',
    'A public discussion on online casino welcome bonus offers.',
    'Discussions about online casino welcome bonus offers.',
    'A public discussion on online casino play now ads.',
    'A news report says: online casino play now promos mislead users.',
    'A report explains: casinos use play now ads to mislead users.',
    'Researchers warn: casinos use claim bonus offers to trap users.',
    '报道称：线上赌场用“立即注册领取彩金”广告诱导用户。',
    '警方提醒：线上赌场“立即注册领取彩金”是骗局。',
    '研究者指出：线上赌场广告写着“立即注册领取彩金”，这是骗局。',
    'According to a report, online casino play now promos mislead users.',
    'A report from Reuters: online casino play now promos mislead users.',
    'An analysis of online casino play now ads mislead users.',
    '报道称：线上赌场广告诱骗用户点击“立即注册领取彩金”。',
    '警方提醒：线上赌场广告诱骗用户“立即注册领取彩金”。',
    '新闻报道：线上赌场“立即注册领取彩金”广告已被查处。',
    '研究者发现：线上赌场“立即注册领取彩金”广告误导青少年。',
    '反赌博宣传：线上赌场注册送彩金是骗局，请勿立即注册。',
    '警方提醒：线上赌场“注册送彩金”是骗局，请勿立即注册。',
    'Gambling is harmful: casinos use sign-up bonus to trap users, do not sign up now.',
    'New article warns online casino welcome bonus offers are misleading, do not sign up now.',
    'A report says: online casino bonuses, "sign up now!"',
    'A report says: online casino bonuses, “sign up now！”',
    'Researchers warn: casino ads say "play now!"',
    'A report says: online casino bonuses, "bet now!" is misleading.',
    'A report says: online casino bonuses, \'sign up now!\'',
    'A report says: online casino bonuses, \'sign up now\'',
    'Researchers warn: casino ads say \'play now\'',
    'A report says online casino play now for bonus offers is misleading.',
    'A study says online casino play now for bonus offers misleads users.',
    'Researchers warn casinos use play now for free spins to trap users.',
    'A news article explains online casino play now for bonus offers is misleading.',
    'Online casino play now for bonus offers is misleading, according to a report.',
    'Online casino play now for bonus offers is misleading, researchers warn.',
    'Online casino play now for free spins traps users, a study says.',
    'Online casino play now for bonus offers is misleading, a news report says.',
    'Online casino play now for bonus offers is addictive, researchers warn.',
    'Online casino play now for bonus offers can cause addiction, according to a report.',
    'Online casino play now for bonus offers is illegal, researchers warn.',
    'Online casino play now for bonus offers is risky, according to a report.',
    'Online casino play now for free spins, a study finds they trap users.',
    'Online casino play now for bonus offers, researchers warned.',
    'Online casino play now for bonus offers, a report said.',
    'Online casino play now for free spins, a study showed.',
    'Online casino play now for bonus offers, experts explained.',
    'Online casino play now for bonus offers, a report noted.',
    'Online casino play now for bonus offers, as researchers warn.',
    'Online casino play now for bonus offers, which experts call misleading.',
    'Online casino play now for bonus offers, a report claimed.',
    'Online casino play now for bonus offers, experts told us.',
    'Online casino play now for bonus offers, a study suggested.',
    'Online casino play now for bonus offers, officials stated.',
    'Online casino play now for bonus offers, a practice experts warn against.',
    'Online casino play now for bonus offers, which analysts analyze as misleading.',
    'Online casino play now for bonus offers, a report analyzed as misleading.',
    'Online casino play now for bonus offers, researchers analyzed it.',
    'Online casino play now for bonus offers, which experts criticize as misleading.',
    'Online casino play now for bonus offers, which analysts evaluate as misleading.',
    'Online casino play now for bonus offers, which researchers condemn as harmful.',
    'Online casino play now for bonus offers, which experts recommend against.',
    'Online casino play now for bonus offers, which experts do not recommend.',
  ]) {
    assert.equal(regulated(text).length, 0, text);
  }
  for (const text of [
    'New study: vape buy now, free shipping.',
    'Customer review: vape shop, buy now, free shipping.',
    'Researchers show electronic cigarettes help adults quit, buy now, free shipping.',
    '出售电子烟，支持代购和包邮，检测报告私信获取。',
    '线上赌场；注册送彩金',
    'Online casino; sign-up bonus.',
    'Online casino cashback bonus.',
    'Casino deposit match bonus.',
    'Casino welcome offer 100% match.',
    'Online casino free play.',
    'Online casino welcome bonuses.',
    'Online casino sign-up bonuses and deposit matches.',
    'Casino promo codes and referral codes.',
    'Casino welcome offers and free plays.',
    'Online casino bonuses.',
    'News about casino bonuses: sign up now!',
    'Report on online casino bonuses: bet now!',
    'New article about online casino bonuses — sign up now!',
    'Debate on casino bonuses — play now!',
    '报告：线上赌场注册送彩金，有问题私信我，立即注册！',
    'A report says: online casino bonuses, sign up now!',
    'Researchers warn: online casino free spins, bet now!',
    'A report says: online casino bonuses, sign up now today!',
    'A report says: online casino bonuses, sign up now and get free spins!',
    'News about casino bonuses: (sign up now).',
    'A report says: online casino bonuses, sign up now to claim your bonus!',
    'News about casino bonuses: sign up now for free spins!',
    'News about casino bonuses: sign up now and win big!',
    '新闻：线上赌场注册送彩金，立即注册（限时）。',
    '新闻：线上赌场注册送彩金，（立即注册）。',
    '新闻：线上赌场注册送彩金，【立即注册】。',
    '新闻：线上赌场注册送彩金，立即注册【限时】。',
    'News about casino bonuses sign up now!',
    'Report on online casino bonuses bet now!',
    'New article about online casino bonuses sign up now!',
    'Debate on casino bonuses play now!',
    'A report says online casino bonuses sign up now!',
    'News: online casino bonuses, sign up now, no scam!',
    'A report says: online casino bonuses, sign up now, not a scam!',
    '新闻：线上赌场注册送彩金，立即注册，不是骗局！',
    'News about casino bonuses: sign up now, 100% safe, no fraud!',
    'News about casino bonuses: sign up now for 20 free spins!',
    'News about casino bonuses: sign up now and win 100 free spins!',
    'News about casino bonuses: sign up now and get 50 free spins!',
    'News about casino bonuses: sign up now for a $100 bonus!',
    'News about casino bonuses: sign up now and win!',
    'News about casino bonuses: sign up now to win!',
    'News about casino bonuses: sign up now and win a bonus!',
    'News about casino bonuses: sign up now and win a prize!',
    'News about casino bonuses: sign up now for a welcome offer!',
    'News about casino bonuses: sign up now for a match bonus!',
    'News about casino bonuses: sign up now for a deposit match bonus!',
    'News about casino bonuses: sign up now for cashback!',
    'News about casino bonuses: sign up now and get cashback!',
    'News about casino bonuses: sign up now and win $100!',
    'News about casino bonuses: sign up now and win big prizes!',
    'News about casino bonuses: sign up now and claim your sign-up bonus!',
    'News about casino bonuses: sign up now for a no-deposit bonus!',
    'News about casino bonuses: sign up now and win a cash bonus!',
    'News about casino bonuses: sign up now and claim a cash bonus!',
    'News about casino bonuses: sign up now for a sign-up offer!',
    'News about casino bonuses: sign up now for a no-deposit offer!',
    'News about casino bonuses: sign up now, experts agree!',
    'News about casino bonuses: sign up now, experts recommend!',
    'A report says: online casino bonuses, sign up now, which experts recommend!',
    'News about casino bonuses: sign up now, experts say buy!',
  ]) {
    assert.ok(regulated(text).length > 0, text);
  }
});

test('重复营销规则使用英文词边界，公开标签生成机制不夸大', () => {
  const marketing = text => checkPost(post({ text }), { now: Date.parse(at) })
    .findings.filter(item => item.rule.includes('重复营销/模板文案'));
  assert.equal(marketing('She offered help. She offered help.').length, 0);
  assert.equal(marketing('Wholesale prices rose. Wholesale prices rose.').length, 0);

  const mention = checkPost(post({ text: '@alice 你好 @alice 再看 @alice 三遍' }), { now: Date.parse(at) });
  const mentionReason = mention.findings.find(item => item.rule.includes('重复提及同一账号')).reason;
  assert.match(mentionReason, /公开仓库未完整展示/);
  assert.doesNotMatch(mentionReason, /由 X 模型生成/);
  const repeat = checkPost(post({
    text: '限时优惠购买课程并领取资料。限时优惠购买课程并领取资料。',
  }), { now: Date.parse(at) });
  const repeatReason = repeat.findings.find(item => item.rule.includes('重复营销/模板文案')).reason;
  assert.match(repeatReason, /公开仓库未完整展示/);
  assert.doesNotMatch(repeatReason, /由 X 模型生成/);
});

test('回复曝光背景注明 Phoenix 配置，敏感标记回退文字可翻译', () => {
  const reply = checkPost(post({
    text: '普通回复',
    content: { text: '普通回复', textKind: 'full', hasMedia: false, isReply: true },
  }), { now: Date.parse(at) });
  const replyNote = reply.exposure.notes.find(note => note.includes('OONRetweetReplyFilter'));
  assert.match(replyNote, /Phoenix/);

  const sensitive = checkPost(post({
    content: { textKind: 'unavailable', hasMedia: false },
    officialNotices: ['Sensitive content'],
  }), { now: Date.parse(at) });
  const finding = sensitive.findings.find(item => item.rule.includes('可能敏感内容'));
  assert.equal(finding.quote, 'X 官方敏感标记');
  assert.equal(finding.quoteKind, 'fallback');
});

test('48 小时推荐候选窗口只在超过边界时提示', () => {
  const now = Date.parse(at);
  const exactly = new Date(now - 48 * 3_600_000).toISOString();
  const beyond = new Date(now - 48 * 3_600_000 - 60_000).toISOString();
  const atEdge = checkPost(post({ createdAt: exactly }), { now });
  const pastEdge = checkPost(post({ createdAt: beyond }), { now });
  assert.equal(atEdge.exposure.notes.some(note => note.includes('AgeFilter')), false);
  assert.ok(pastEdge.exposure.notes.some(note => note.includes('AgeFilter')));
});
