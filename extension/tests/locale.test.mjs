import test from 'node:test';
import assert from 'node:assert/strict';
import {translate,translateBackupError} from '../entrypoints/popup/locale.ts';
import {parseBackupFile} from '../lib/backup.ts';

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
