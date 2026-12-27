import test from 'node:test';
import assert from 'node:assert/strict';
import {translate,translateBackupError} from '../entrypoints/popup/locale.ts';
import {parseBackupFile} from '../lib/backup.ts';
import {
  buildHistoryCheckReport,
  checkDraft,
  checkPost,
  riskCategoryLabel,
  riskLevelLabel,
} from '../lib/post-check.ts';

test('九类关系、说明和新增提示在英文界面中完整翻译',()=>{
  for(const [zh,en] of [
    ['总览','Overview'],
    ['取关了我','Unfollowed me'],
    ['账号异常','Abnormal accounts'],
    ['未回关','One-way'],
    ['我没回关','Not followed back by me'],
    ['真互关','Mutuals'],
    ['全部关注','All following'],
    ['全部粉丝','All followers'],
    ['历史','History'],
    ['扫描名单','Scan lists'],
    ['完整','Complete'],
    ['部分','Partial'],
    ['尚无扫描历史','No scan history yet'],
    ['蓝 V','Blue V'],
    ['主导航','Navigation'],
    ['备注','Note'],
    ['改备注','Edit note'],
    ['保存备注','Save note'],
    ['取消','Cancel'],
    ['加白名单','Whitelist'],
    ['已加白名单','Whitelisted'],
    ['忽略','Ignore'],
    ['恢复','Restore'],
    ['已忽略','Ignored'],
    ['显示已忽略','Show ignored'],
    ['隐藏已忽略','Hide ignored'],
    ['只看白名单','Whitelist only'],
    ['已关注','Followed'],
    ['已回关','Followed back'],
  ]) assert.equal(translate(zh),en);

  for(const text of [
    '扫描结果和关系数量汇总。',
    '历史真互关中，你仍关注、对方当前不再关注你的账号。',
    '仅列明确受限或关注数为 0 的账号，关注数为 0 不代表封号。',
    '最近一次扫描未完成，本页保留上次完整名单。',
    '仅显示本机记录。首次发现不等于关注时间。',
    '完整扫描后会列出你当前正在关注的账号。',
    '正在读取粉丝名单',
    '读到账号后会自动显示分类。',
    '尚未读到粉丝名单',
    '目前只读到主页总数。请稍后再扫描，已有记录会保留。',
    '点击扫描后，这里会显示互关、未回关、我没回关、取关和账号异常。',
    '请先在 X 中登录或切换账号。',
    '正在扫描粉丝和关注',
    '扫描粉丝和关注',
    '← 返回 · 取关了我',
    '关系　Mutual',
    '显示已忽略 2',
    '隐藏已忽略 2',
    '只看白名单 3',
    '备注 @alice（仅本机）',
    '写点备注，只保存在本机',
    '当前名单已隐藏',
    '历史互关基线',
    '需要完成两次完整扫描，才能判断谁取关了你。',
    '已记录首次完整名单；完成下一次完整扫描后可判断谁取关了你。',
    '点上方「显示已忽略」可查看或恢复。',
    '已忽略的账号仍保留在完整名单中，但不计入取关、未回关、我没回关和账号异常统计。',
    '“取关了我”会保留历史真互关、你仍关注、对方当前已不再回关的人，不会因再次扫描而消失。',
    '未确认关注，请检查账号或关注请求',
    '标记或备注未保存，请检查本地空间或重新加载扩展',
    '永久清除 @alice 在本机的全部帖子、粉丝、关注关系、白名单、忽略和备注记录？此操作无法撤销。',
  ]) assert.doesNotMatch(translate(text),/[\u4e00-\u9fff]/,translate(text));

  assert.equal(translate('第 12 次'),'Scan 12');
  assert.equal(
    translate('3 位博主 · 规则自动剔除异常与低互动账号'),
    '3 creators · abnormal and low-engagement accounts excluded',
  );
  assert.equal(translate('X 帖子链接'),'X post link');
  assert.equal(translate('近 7 天'),'Last 7 days');
  assert.equal(translate('近 30 天'),'Last 30 days');
  assert.equal(translate('近 90 天'),'Last 90 days');
  assert.equal(
    translate('12/25 19:19 · @writer · #9101 · 全文'),
    '12/25 19:19 · @writer · #9101 · Full',
  );
  assert.equal(
    translate('12/25 19:19 · @writer · #9101 · 全文 70 · 仅可读片段 8 · 不可读 2'),
    '12/25 19:19 · @writer · #9101 · Full 70 · Readable excerpt 8 · Unavailable 2',
  );
  assert.equal(translate('无权限：This post is protected'), 'No permission: This post is protected');
  assert.equal(
    translate('浏览 1,000 · 同类中位 500 · 样本 5 条 · 可比 5 条'),
    'Views 1,000 · Peer median 500 · 5 samples · 5 comparable',
  );
  assert.equal(translate('12/25 19:25 · 已完成'), '12/25 19:25 · Complete');
  assert.equal(
    translate('较上次：新增粉丝 +1；减少粉丝 -1'),
    'Since previous: New followers +1; Lost followers -1',
  );

  for(const [source,expected] of [
    ['互动圈','Interaction circle'],
    ['关系树','Relationship tree'],
    ['账号估值','Account valuation'],
    ['趣味','Fun facts'],
    ['变化','Changes'],
    ['长时间线','Long timeline'],
    ['X 全站热帖','X global hot posts'],
    ['最热博主','Top creators'],
    ['导出 CSV','Export CSV'],
    ['收到','Received'],
    ['发出','Sent'],
    ['互动次数','Interactions'],
    ['下载图片','Download image'],
    ['互动记录读取失败','Could not read interactions'],
    ['近 30 天暂无真实互动记录','No real interactions in the last 30 days'],
    ['下载前 20 名图片','Download top 20 image'],
    ['导出全部 CSV','Export all CSV'],
    ['当前基线后暂未发现取关','No unfollows since the current baseline'],
    ['正在扫描粉丝和关注','Scanning followers and following'],
    ['扫描粉丝和关注','Scan followers and following'],
    ['实时飙升','Rising now'],
    ['24 小时热帖','24h hot posts'],
    ['刷新榜单','Refresh board'],
    ['已取关','Unfollowed'],
    ['未确认取关，请检查账号或关系状态','Unfollow not confirmed. Check the account or relationship status.'],
    ['备份与迁移','Backup & migration'],
    ['完整备份和旧数据导入','Full backup and legacy import'],
    ['导出完整备份','Export full backup'],
    ['导入备份','Import backup'],
    ['备份文件是空的。','The backup file is empty.'],
    ['请先打开 X 页面识别当前账号，再导入参考插件备份。','Open X and identify the current account before importing a reference-plugin backup.'],
    ['参考插件备份里没有可用的完整扫描记录。','The reference-plugin backup has no usable complete scan records.'],
    ['备份里没有可导入的本地数据。','The backup contains no local data to import.'],
    ['备份文件无效','The backup file is invalid.'],
    ['请等待扫描或关系操作结束再导入备份。','Wait for the current scan or relationship action to finish before importing a backup.'],
  ]) assert.equal(translate(source),expected,source);

  for(const text of [
    '回关、关注和取关会复用当前已登录 X 页面静默完成，不打开新标签，也不切换页面。白名单、忽略和备注只保存在本机，不会修改 X。',
    '扫描结果和关系数量汇总。',
    '@alice 的关系样本画像',
    '在 X 正常浏览后记录',
    '显示更多（剩余 12 条）',
    '另有 25 人，可到对应分类查看全部。',
    '近 12 次扫描：新增互关 8，减少 3',
    '9 条本机帖子样本，累计 12,345 浏览',
    '真互关 · 权重 42',
    '蓝 V 浓度',
    '本机趣味估算，不是交易价格',
    '从 Feedsieve 获取公开热帖，不会上传本机数据。',
    '从 Feedsieve 获取近 30 天公开聚合榜，不会上传本机数据。',
    '已读取 X 时间线，当前没有符合条件的近期互动。',
    '已保留上次完整记录。请稍后重新扫描。',
    '按我和对方的真实互动次数排序；同一条回复只计一次。仅统计 X 时间线中近期可读取的记录，不代表全部历史。',
    '本机已有历史互关基线；更早的取关记录需要从旧版本或参考插件备份导入。',
    '本机只有 2 次完整扫描；此前的取关记录不在当前存储中，可从设置导入旧备份。',
    '页面显示前 200 名；CSV 会导出全部 3684 位互动用户。',
    '更新扩展目录、重装浏览器或清除扩展数据前，可导出完整备份。这里也支持导入 X 互关检测助手的 JSON 备份，用它的历史互关快照恢复“取关了我”。',
  ]) assert.doesNotMatch(translate(text),/[\u4e00-\u9fff]/,translate(text));

  assert.equal(translate('已导出 13 项本机数据。'),'Exported 13 local records.');
  assert.equal(translate('备份文件超过 25 MB。'),'The backup file exceeds 25 MB.');
  assert.equal(
    translate('参考插件备份里没有当前账号 @alice。'),
    'The reference-plugin backup has no data for @alice.',
  );
  assert.equal(
    translate('已合并参考插件备份：恢复 2 份完整快照和 5 个历史互关编号，跳过 6 项无效或缺少资料的数据。'),
    'Merged the reference-plugin backup: restored 2 complete snapshots and 5 mutual-history IDs, skipped 6 invalid or incomplete records.',
  );
  assert.equal(
    translate('已合并 BeyondV 备份：2 个账号、13 项本机数据。'),
    'Merged the BeyondV backup: 2 accounts and 13 local records.',
  );
  assert.equal(translate('显示更多（剩余 12 条）'),'Show more (12 remaining)');
  assert.equal(
    translate('另有 25 人，可到对应分类查看全部。'),
    '25 more people. Open the matching category to view all.',
  );
  assert.equal(
    translate('近 12 次扫描：新增互关 8，减少 3'),
    'Last 12 scans: +8 mutuals, -3 lost',
  );
  assert.equal(
    translate('9 条本机帖子样本，累计 12,345 浏览'),
    '9 local post samples, 12,345 views total',
  );
  for(const raw of [
    '{',
    '{}',
    '{"schema":"wrong"}',
    '{"schema":"beyondv-backup","version":2,"exportedAt":"2026-12-21T00:00:00.000Z","records":{}}',
    JSON.stringify({
      schema:'beyondv-backup',version:1,exportedAt:'2026-12-21T00:00:00.000Z',
      records:{'relations:alice':[{bad:true}]},
    }),
  ]){
    let message='';
    try{parseBackupFile(raw,'',{});}catch(error){message=error.message;}
    assert.ok(message);
    assert.doesNotMatch(translateBackupError(message),/[\u4e00-\u9fff]/,message);
  }
  assert.equal(
    translateBackupError('备份文件不是有效的 JSON'),
    'The backup file is not valid JSON.',
  );
  assert.equal(
    translateBackupError('当前账号 handle 无效'),
    'Open X and identify the current account before importing a reference-plugin backup.',
  );
});

function assertEnglishReport(report, label) {
  const check = (field, value) => {
    if (typeof value !== 'string' || !value) return;
    const translated = translate(value);
    assert.doesNotMatch(translated, /[\u4e00-\u9fff]/, `${label} ${field}: ${value} -> ${translated}`);
  };
  check('summary', report.summary);
  check('scope.checkedLabel', report.scope?.checkedLabel);
  check('scope.textNote', report.scope?.textNote);
  check('scope.mediaNote', report.scope?.mediaNote);
  check('scopeLabel', report.scopeLabel);
  check('official.summary', report.official?.summary);
  check('exposure.summary', report.exposure?.summary);
  for (const [index, note] of (report.exposure?.notes ?? []).entries()) check(`exposure.notes[${index}]`, note);
  for (const [index, note] of (report.notes ?? []).entries()) check(`notes[${index}]`, note);
  for (const [index, finding] of (report.findings ?? []).entries()) {
    for (const key of ['reason', 'rule', 'suggestion']) {
      check(`findings[${index}].${key}`, finding[key]);
    }
  }
  for (const [index, anomaly] of (report.exposure?.anomalies ?? []).entries()) {
    check(`exposure.anomalies[${index}].summary`, anomaly.summary);
  }
}

test('帖子检测报告和草稿建议在英文界面没有中文残留',()=>{
  const now = Date.parse('2026-12-25T08:00:00.000Z');
  const base = {
    postId: '9301',
    author: { id: '9301', handle: 'writer' },
    createdAt: '2026-12-24T08:00:00.000Z',
    sampledAt: new Date(now).toISOString(),
    content: { text: '普通内容', textKind: 'full', hasMedia: false },
    views: 100,
    likes: 1,
    replies: 1,
    retweets: 1,
    officialNotices: [],
    url: 'https://x.com/writer/status/9301',
  };
  const triggers = [
    '关注并转发即可抽奖',
    '转发点赞评论领取福利',
    '互关互赞，回关必回',
    'like retweet to win',
    'follow for follow',
    '优惠限时购买课程。优惠限时购买课程。',
    'https://bit.ly/demo 登录验证领取福利',
    'http://127.0.0.1/demo',
    'https://xn--bcher-kva.example/demo',
    'https://unknown-pay.example/login 登录验证领取红包',
    '私信Telegram领USDT',
    'Telegram invest profit withdraw claim crypto usdt',
    '免费领空投USDT',
    '色情 血腥 自杀 冰毒 13800138000 test@example.com',
    '你去死吧，你们都是垃圾，all women are stupid',
    '100%保证治愈，紧急宣布封城',
    '无水印免费下载资源分享搬运自网络',
    '@alice 你好 @alice 请看 @alice 再提醒',
    '这是一段没有促销词但足够长的重复内容用于测试稳定性。这是一段没有促销词但足够长的重复内容用于测试稳定性。',
    '线上赌场注册送彩金，充值返水，邀请码限时开放。',
    '出售电子烟，支持代购、下单和包邮。',
  ].join('\n');
  const reports = [
    ['draft empty', checkDraft('', { now })],
    ['draft long', checkDraft('字'.repeat(20_050), { now })],
    ['draft triggers', checkDraft(triggers, { now })],
    ['post unavailable', checkPost({
      ...base,
      content: { textKind: 'unavailable', hasMedia: true, mediaAlt: ['敏感媒体说明'] },
    }, { now, path: 'link' })],
    ['post excerpt notice', checkPost({
      ...base,
      content: { text: '敏感提示文案', textKind: 'excerpt', hasMedia: false },
      officialNotices: ['possibly_sensitive=true'],
    }, { now, path: 'link', sourceStatus: 'truncated' })],
    ['post decimal median', checkPost(base, {
      now,
      path: 'link',
      references: [1000, 1001, 1002, 1003, 1004, 1005].map((views, index) => ({
        postId: String(9400 + index),
        views,
        hasMedia: false,
        isReply: false,
      })),
    })],
    ['post high exposure', checkPost({ ...base, views: 100_000 }, {
      now,
      path: 'link',
      references: [1000, 1001, 1002, 1003, 1004].map((views, index) => ({
        postId: String(9500 + index),
        views,
        hasMedia: false,
        isReply: false,
      })),
    })],
    ['post algorithm context', checkPost({
      ...base,
      createdAt: '2026-12-20T08:00:00.000Z',
      content: {
        text: '点击 https://bit.ly/demo 领取福利',
        excerpt: '点击 https://bit.ly/demo 领取福利',
        textKind: 'full',
        hasMedia: false,
        isReply: true,
      },
    }, { now, path: 'link' })],
    ['post repost context', checkPost({
      ...base,
      content: { text: '普通转帖内容', textKind: 'full', hasMedia: false, isRepost: true },
    }, { now, path: 'link' })],
  ];
  for (const [name, report] of reports) assertEnglishReport(report, name);

  const historyPosts = Array.from({ length: 80 }, (_, index) => ({
    ...base,
    postId: String(9600 + index),
    views: 1000 + index,
    content: index < 70
      ? { text: `普通历史帖 ${index}`, textKind: 'full', hasMedia: false }
      : index < 78
        ? { text: `摘要历史帖 ${index}`, textKind: 'excerpt', hasMedia: false }
        : { textKind: 'unavailable', hasMedia: false },
  }));
  for (const [name, extra] of [
    ['history complete', { target: 80, complete: true, stopped: false, stats: {} }],
    ['history incomplete', {
      target: 100,
      complete: false,
      stopped: false,
      incompleteReason: '读取历史帖失败（HTTP 429）',
    }],
    ['history pagination', {
      target: 100,
      complete: false,
      stopped: false,
      incompleteReason: '历史分页游标重复',
    }],
    ['history stopped', { target: 100, complete: false, stopped: true }],
  ]) {
    const report = buildHistoryCheckReport({
      account: 'writer',
      posts: historyPosts,
      target: extra.target,
      complete: extra.complete,
      stopped: extra.stopped,
      ...(extra.incompleteReason ? { incompleteReason: extra.incompleteReason } : {}),
      rangeLabel: '最近 30 天',
      checkedAt: new Date(now).toISOString(),
    });
    assertEnglishReport(report, name);
  }

  for (const category of [
    'spam', 'traffic', 'regulated', 'sensitive', 'hostile', 'misinfo', 'copyright', 'platform', 'exposure',
  ]) {
    assert.doesNotMatch(translate(riskCategoryLabel(category)), /[\u4e00-\u9fff]/, category);
  }
  for (const level of ['high', 'medium', 'low', 'info']) {
    assert.doesNotMatch(translate(riskLevelLabel(level)), /[\u4e00-\u9fff]/, level);
  }
  for (const text of [
    '草稿自动检查',
    '草稿手动检查',
    '发布前高风险提醒',
    '仅检查可读片段',
    '已复制建议',
    '达到本次分页上限',
    '历史时间线返回异常',
    'X 请求余量不足，已停止本次请求',
    'X 限流重试后仍未恢复，已停止本次请求',
    '链接中的作者 @alice 与 X 返回的作者 @bob 不一致',
    'X 仅返回了正文摘要或截断片段，仅检查可读部分',
    '时间范围内没有更多可读历史帖',
    '低于同类 · 1,000',
    '请等待扫描或关系操作结束再开始检测',
    '风险条目超过 800 项，界面仅显示前 800 项；摘要数量包含全部命中项。',
    '风险条目超过 800 项，历史记录仅显示摘要。',
    '帖子暂时不可用或无法确认状态，请稍后重试',
    'X 返回的帖子数据无法解析，请稍后重试',
    '无法读取该帖子，请稍后重试',
    '帖子不存在、已删除或账号不可见',
    '无权查看该帖子（可能受保护、受限或当前账号无权限）',
    '正文超过 20,000 字，已截断，仅检查前 20,000 字',
    '已参考 X 公开推荐算法仓库 xai-org/x-algorithm（2026-12-24）：排序权重作用于预测互动概率，不是对点赞、举报等原始计数直接加权；公开代码也列出了部分可见性标签和推荐前置过滤，但作者信誉、模型标签和地区政策无法在本机完整复现，本报告不代表 X 官方判定。',
    '受管制商品/赌博',
  ]) {
    assert.doesNotMatch(translate(text), /[\u4e00-\u9fff]/, text);
  }
});

test('历史全可读报告、未完成摘要、绝对化表述与回退文字英文完整翻译',()=>{
  const now = Date.parse('2026-12-25T08:00:00.000Z');
  const base = {
    postId: '9701',
    author: { id: '9701', handle: 'writer' },
    createdAt: '2026-12-24T08:00:00.000Z',
    sampledAt: new Date(now).toISOString(),
    views: 100,
    content: { text: '普通内容', textKind: 'full', hasMedia: false },
    officialNotices: [],
  };
  const allReadable = buildHistoryCheckReport({
    account: 'writer',
    posts: [base, { ...base, postId: '9702' }],
    target: 2,
    complete: true,
    stopped: false,
    rangeLabel: '最近 30 天',
    checkedAt: new Date(now).toISOString(),
  });
  assert.equal(
    translate(allReadable.official.summary),
    'No X official notice was found across 2 read posts; no finding does not mean there was no enforcement.',
  );
  const incomplete = buildHistoryCheckReport({
    account: 'writer',
    posts: [base],
    target: 5,
    complete: false,
    stopped: false,
    rangeLabel: '最近 30 天',
    checkedAt: new Date(now).toISOString(),
  });
  assert.doesNotMatch(translate(incomplete.summary), /[\u4e00-\u9fff]/, translate(incomplete.summary));
  assert.match(translate(incomplete.summary), /^Incomplete\. /);
  const unavailable = buildHistoryCheckReport({
    account: 'writer',
    posts: [{ ...base, content: { textKind: 'unavailable', hasMedia: false } }],
    target: 2,
    complete: false,
    stopped: false,
    rangeLabel: '最近 30 天',
    checkedAt: new Date(now).toISOString(),
  });
  assert.equal(
    translate(unavailable.official.summary),
    'No X official notice was found across 1 read posts; 1 posts could not be read and were not checked.',
  );

  const misinfo = checkDraft('100%保证治愈', { now });
  const reason = misinfo.findings.find(item => item.reason.includes('绝对化'))?.reason;
  assert.ok(reason);
  assert.doesNotMatch(translate(reason), /[\u4e00-\u9fff]/, translate(reason));

  for (const text of ['（无可高亮文字）', 'X 官方敏感标记', '[已移除可疑链接，请核对来源]']) {
    assert.doesNotMatch(translate(text), /[\u4e00-\u9fff]/, text);
  }
});

test('检测页错误、空态、截断提示和网络失败长句英文完整翻译',()=>{
  for(const [zh,en] of [
    ['复制失败，请手动选择建议文字','Copy failed. Select and copy the suggestion manually.'],
    ['尚未读取到历史帖','No history posts were read'],
    ['未读取到可检查正文','No readable text to check'],
    ['仅检查可读片段，未按全文通过。','Only the readable excerpt was checked; this is not a full-text pass.'],
    ['正文不完整：仅检查可读片段，未按全文通过。','The text is incomplete: only the readable excerpt was checked, so this is not a full-text pass.'],
    ['未读取到正文：只检查了可读媒体说明和官方提示。','No readable text was returned; only the readable media description and official notices were checked.'],
    ['X 页面已关闭或未响应','The X page is closed or not responding.'],
    ['当前页面不是 X 页面','The current page is not an X page.'],
    ['检测连接中断','The check connection was interrupted.'],
    ['检测失败','The check failed.'],
    ['检测中断','The check was interrupted.'],
    ['帖子检测正在进行','A post check is already running.'],
    ['本次未完成，未取得 20 条。','Incomplete; 20 posts were not retrieved.'],
    ['至少需要 5 条同类样本','At least 5 comparable samples are required'],
    ['网络请求失败','Network request failed'],
    ['读取历史帖失败（网络请求失败）','Failed to read history posts (network request failed)'],
    ['账号已切换，检测已中止','The account switched. The check was stopped.'],
    ['检测到多个登录账号，已停止采集','Multiple signed-in accounts detected. Collection stopped.'],
    ['账号已切换或检测已中止','The account switched or the check was stopped.'],
    ['无法读取该帖子','Could not read the post'],
    ['当前登录账号与页面账号不一致，已中止扫描','The signed-in account does not match the page account. The scan was stopped.'],
    ['无法确认当前登录账号，请刷新 X 页面后重试','Could not confirm the signed-in account. Refresh X and try again.'],
  ]) assert.equal(translate(zh),en,zh);
  const composed=translate('本次未完成（读取历史帖失败（网络请求失败）），未取得 20 条。');
  assert.equal(composed,'Incomplete (Failed to read history posts (network request failed)); 20 posts were not retrieved.');
  assert.doesNotMatch(composed,/[\u4e00-\u9fff]/,composed);
  assert.equal(
    translate('风险类别：受管制商品/赌博、垃圾信息'),
    'Categories: Regulated goods / gambling, Spam',
  );
});

test('报告元信息中嵌入的日期范围与最近天数完整翻译', () => {
  const meta = '12/26 19:10 · @check_user · 最近 30 天 · 全文 8 · 仅可读片段 0 · 不可读 0';
  const translatedMeta = translate(meta);
  assert.equal(
    translatedMeta,
    '12/26 19:10 · @check_user · Last 30 days · Full 8 · Readable excerpt 0 · Unavailable 0',
  );
  assert.doesNotMatch(translatedMeta, /[\u4e00-\u9fff]/, translatedMeta);
  const custom = translate('@check_user · 2026-12-24 至 2026-12-25');
  assert.equal(custom, '@check_user · 2026-12-24 to 2026-12-25');
});
