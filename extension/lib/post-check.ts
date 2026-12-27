import type { TweetContent } from './tweet-content.ts';

export const POST_CHECK_RULES_VERSION = 'bv-post-rules-2';
export const POST_CHECK_REPORT_DAYS = 90;
export const POST_CHECK_REPORT_LIMIT = 100;
export const PLATFORM_RULES_URL = 'https://help.x.com/en/rules-and-policies/enforcement-options';
export const DRAFT_CHECK_DELAY_MS = 650;

const RECOMMENDATION_WINDOW_HOURS = 48;
const MAX_CHECK_TEXT = 20_000;
const MAX_QUOTE = 180;
const MAX_FINDINGS_PER_POST = 24;
const MAX_HISTORY_FINDINGS = 800;
const MAX_HISTORY_ANOMALIES = 50;
const MAX_SIMILARITY_REFS = 300;
const X_ALGORITHM_NOTE =
  '已参考 X 公开推荐算法仓库 xai-org/x-algorithm（2026-12-24）：排序权重作用于预测互动概率，不是对点赞、举报等原始计数直接加权；公开代码也列出了部分可见性标签和推荐前置过滤，但作者信誉、模型标签和地区政策无法在本机完整复现，本报告不代表 X 官方判定。';

export type CheckPath = 'link' | 'history' | 'draft';
export type RiskLevel = 'high' | 'medium' | 'low' | 'info';
export interface CheckProgress {
  phase: string;
  target?: number;
  read?: number;
  checked?: number;
  full?: number;
  excerpt?: number;
  unavailable?: number;
  skipped?: number;
  failed?: number;
  remaining?: number;
}
export type RiskCategory =
  | 'spam'
  | 'traffic'
  | 'regulated'
  | 'sensitive'
  | 'hostile'
  | 'misinfo'
  | 'copyright'
  | 'platform'
  | 'exposure';
export type CheckTextKind = 'full' | 'excerpt' | 'unavailable';

export interface CheckPost {
  postId: string;
  author: {
    id?: string;
    handle: string;
    name?: string;
    avatar?: string;
    badge?: string;
  };
  createdAt?: string;
  sampledAt?: string;
  content: TweetContent;
  views?: number | null;
  likes?: number | null;
  replies?: number | null;
  retweets?: number | null;
  officialNotices?: string[];
  url?: string;
}

export interface CheckReference {
  postId?: string;
  text?: string;
  textKind?: CheckTextKind;
  views?: number | null;
  hasMedia?: boolean;
  isReply?: boolean;
  sampledAt?: string;
}

export interface PostCheckFinding {
  id: string;
  category: RiskCategory;
  source: 'local';
  level: RiskLevel;
  quote: string;
  quoteKind?: 'fallback';
  reason: string;
  rule: string;
  ruleUrl: string;
  suggestion: string;
  postId?: string;
  postUrl?: string;
  replacement?: string;
}

export interface CheckScope {
  textKind: CheckTextKind;
  checkedLabel: string;
  textChecked: boolean;
  mediaState: 'none' | 'described' | 'unchecked';
  mediaNote: string;
  textNote: string;
}

export interface OfficialCheck {
  status: 'notice' | 'none' | 'unavailable';
  notices: string[];
  summary: string;
  url: string;
}

export interface ExposureCheck {
  status: 'not-applicable' | 'insufficient' | 'normal' | 'low' | 'high';
  summary: string;
  observedAt?: string;
  views?: number | null;
  comparableCount: number;
  medianViews?: number;
  sampleSize: number;
  notes?: string[];
}

export interface PostCheckReport {
  version: 1;
  rulesVersion: string;
  path: CheckPath;
  checkedAt: string;
  sourceStatus?: 'ok' | 'truncated';
  target?: {
    postId: string;
    authorHandle: string;
    url?: string;
    createdAt?: string;
  };
  scope: CheckScope;
  official: OfficialCheck;
  findings: PostCheckFinding[];
  exposure: ExposureCheck;
  summary: string;
  notes: string[];
}

export interface HistoryCheckStats {
  target: number;
  read: number;
  checked: number;
  full: number;
  excerpt: number;
  unavailable: number;
  skipped: number;
  failed: number;
  remaining: number;
}

export interface HistoryExposureFinding {
  postId: string;
  postUrl?: string;
  views: number;
  medianViews: number;
  comparableCount: number;
  status: 'low' | 'high';
  observedAt: string;
  summary: string;
}

export interface HistoryCheckReport {
  version: 1;
  rulesVersion: string;
  path: 'history';
  checkedAt: string;
  account: string;
  rangeLabel: string;
  stats: HistoryCheckStats;
  complete: boolean;
  stopped: boolean;
  incompleteReason?: string;
  findings: PostCheckFinding[];
  findingsTruncated: boolean;
  findingCounts?: Record<RiskLevel, number>;
  findingCategories?: RiskCategory[];
  official: OfficialCheck;
  exposure: {
    status: 'insufficient' | 'normal' | 'anomaly';
    summary: string;
    observedAt: string;
    sampleSize: number;
    comparableCount: number;
    low: number;
    high: number;
    normal: number;
    insufficient: number;
    anomalies: HistoryExposureFinding[];
  };
  summary: string;
  scopeLabel: string;
  notes: string[];
}

export interface CompactCheckReport {
  id: string;
  at: string;
  path: 'link' | 'history';
  rulesVersion: string;
  postId?: string;
  authorHandle?: string;
  postUrl?: string;
  summary: string;
  scopeLabel: string;
  counts: Record<RiskLevel, number>;
  categories: RiskCategory[];
  officialStatus: OfficialCheck['status'];
  exposureStatus: string;
  complete: boolean;
  stopped?: boolean;
  findingsTruncated?: boolean;
  stats?: HistoryCheckStats;
}

export interface HistoryBuildInput {
  account: string;
  posts: CheckPost[];
  target: number;
  skipped?: number;
  requestErrors?: number;
  complete: boolean;
  stopped: boolean;
  incompleteReason?: string;
  rangeLabel: string;
  checkedAt?: string;
}

type RuleMatch = {
  quote: string;
  index: number;
  length: number;
};

const categoryOrder: Record<RiskCategory, number> = {
  hostile: 0,
  traffic: 1,
  regulated: 2,
  sensitive: 3,
  spam: 4,
  copyright: 5,
  misinfo: 6,
  platform: 7,
  exposure: 8,
};

const levelRank: Record<RiskLevel, number> = { high: 0, medium: 1, low: 2, info: 3 };

const shortenerHosts = new Set([
  'bit.ly', 'tinyurl.com', 'goo.gl', 't.cn', 'url.cn', 'ow.ly', 'buff.ly',
  'is.gd', 'cutt.ly', 'shorturl.at', 'rb.gy', 'rebrand.ly', 't.ly', 'tiny.cc',
  's.id', 'v.gd', 'clck.ru', 'shorte.st',
]);

const safeLinkHosts = new Set([
  'x.com', 'twitter.com', 't.co', 'youtube.com', 'youtu.be', 'github.com',
  'wikipedia.org', 'nytimes.com', 'bbc.com', 'reuters.com', 'apnews.com',
]);

const TRUSTED_SECOND_LEVEL_SUFFIXES = [
  'co.uk', 'org.uk', 'ac.uk', 'com.au', 'net.au', 'co.jp', 'com.cn', 'com.hk',
  'com.sg', 'com.tw', 'co.kr', 'com.br', 'co.in', 'com.mx',
];

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function str(value: unknown, limit = 2000): string {
  return typeof value === 'string' ? value.slice(0, limit) : '';
}

function cleanText(value: string): string {
  return value.replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\r\n?/g, '\n');
}

function normalizeSpace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function clip(value: string, limit = MAX_QUOTE): string {
  const clean = normalizeSpace(value);
  return clean.length > limit ? clean.slice(0, Math.max(0, limit - 1)) + '…' : clean;
}

function snippetAt(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 48);
  const end = Math.min(text.length, index + length + 64);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < text.length ? '…' : '';
  return prefix + clip(text.slice(start, end), MAX_QUOTE - 2) + suffix;
}

function matchesOf(text: string, pattern: RegExp): RuleMatch[] {
  const flags = pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g';
  const re = new RegExp(pattern.source, flags);
  const out: RuleMatch[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(text)) !== null) {
    const quote = match[0];
    if (!quote.trim()) {
      if (match.index === re.lastIndex) re.lastIndex++;
      continue;
    }
    out.push({ quote, index: match.index, length: quote.length });
    if (out.length >= 6) break;
    if (match.index === re.lastIndex) re.lastIndex++;
  }
  return out;
}

function clampCount(value: unknown, min: number, max: number, fallback: number): number {
  const parsed = typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : fallback;
  return Math.min(max, Math.max(min, parsed));
}

function parseTime(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 1e12 ? value * 1000 : value;
  }
  if (typeof value !== 'string' || !value.trim()) return null;
  if (/^\d{10,16}$/.test(value.trim())) {
    const parsed = Number(value);
    return parsed < 1e12 ? parsed * 1000 : parsed;
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function hostOf(url: string): string | null {
  try {
    const parsed = new URL(/^https?:\/\//i.test(url) ? url : 'https://' + url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
}

function registrableHost(host: string): string {
  const parts = host.split('.');
  if (parts.length <= 2) return host;
  const tail = parts.slice(-2).join('.');
  if (TRUSTED_SECOND_LEVEL_SUFFIXES.includes(tail)) return parts.slice(-3).join('.');
  return tail;
}

function isIpHost(host: string): boolean {
  const bare = host.replace(/^\[|\]$/g, '');
  return /^(\d{1,3}\.){3}\d{1,3}$/.test(bare) || /^[0-9a-f:.]+$/i.test(bare) && bare.includes(':');
}

function isPrivateOrLocalHost(host: string): boolean {
  return host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') ||
    /^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host) ||
    /^172\.(?:1[6-9]|2\d|3[01])\./.test(host);
}

function isSafeHost(host: string): boolean {
  const root = registrableHost(host);
  return safeLinkHosts.has(root) || safeLinkHosts.has(host);
}

export function parsePostUrl(input: string):
  | { ok: true; postId: string; author?: string; url: string }
  | { ok: false; error: string } {
  const raw = input.trim();
  if (!raw) return { ok: false, error: '请输入 X 帖子链接' };
  if (raw.length > 2048) return { ok: false, error: '链接过长，请粘贴完整的 X 帖子链接' };
  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
  } catch {
    return { ok: false, error: '链接格式无效，请粘贴完整的 X 帖子链接' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: '仅支持 http 或 https 的 X 帖子链接' };
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\.|^mobile\./, '');
  if (host !== 'x.com' && host !== 'twitter.com') {
    return { ok: false, error: '仅支持 X 或 Twitter 的帖子链接' };
  }
  const paths = [
    parsed.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status(?:es)?\/(\d{1,20})(?:\/.*)?$/),
    parsed.pathname.match(/^\/i\/(?:web\/)?status(?:es)?\/(\d{1,20})(?:\/.*)?$/),
  ];
  if (!paths[0] && !paths[1]) {
    return { ok: false, error: '链接里缺少有效的帖子编号' };
  }
  const author = paths[0]?.[1]?.toLowerCase();
  const postId = paths[0]?.[2] ?? paths[1]?.[1] ?? '';
  if (!/^[1-9]\d{0,19}$/.test(postId)) {
    return { ok: false, error: '帖子编号无效' };
  }
  return {
    ok: true,
    postId,
    ...(author ? { author } : {}),
    url: author
      ? `https://x.com/${author}/status/${postId}`
      : `https://x.com/i/status/${postId}`,
  };
}

function readableContent(content: TweetContent | undefined): {
  text: string;
  textKind: CheckTextKind;
  textChecked: boolean;
} {
  const text = cleanText(content?.text || content?.excerpt || '');
  const kind: CheckTextKind = content?.textKind === 'full' && text
    ? 'full'
    : content?.textKind === 'excerpt' && text
      ? 'excerpt'
      : 'unavailable';
  return { text, textKind: kind, textChecked: kind !== 'unavailable' && !!text };
}

function scopeOf(content: TweetContent | undefined, draft = false): CheckScope {
  const { text, textKind } = readableContent(content);
  if (textKind === 'unavailable') {
    const mediaState: CheckScope['mediaState'] = content?.hasMedia === false
      ? 'none'
      : content?.mediaAlt?.length
        ? 'described'
        : 'unchecked';
    return {
      textKind,
      checkedLabel: draft ? '草稿为空' : '未读取到正文',
      textChecked: false,
      mediaState,
      mediaNote: draft
        ? '草稿检测只检查输入文字，不检查未提供的图片或视频。'
        : mediaState === 'described'
          ? '已检查媒体说明，未检查图片/视频画面。'
          : '未读取到媒体说明，图片/视频画面未检查。',
      textNote: draft
        ? '草稿为空，尚未检查。'
        : '未读取到正文，仅能检查已返回的媒体说明和官方提示。',
    };
  }
  const excerpt = textKind !== 'full';
  const mediaState: CheckScope['mediaState'] = content?.hasMedia === false
    ? 'none'
    : content?.mediaAlt?.length
      ? 'described'
      : 'unchecked';
  return {
    textKind,
    checkedLabel: excerpt ? '仅检查可读片段' : draft ? '完整草稿文字' : '全文',
    textChecked: true,
    mediaState,
    mediaNote: mediaState === 'none'
      ? draft
        ? '草稿检测只检查输入文字，不检查未提供的图片或视频。'
        : '未发现媒体，检查范围仅包含正文。'
      : mediaState === 'described'
        ? '已检查媒体说明，未检查图片/视频画面。'
        : draft
          ? '草稿检测只检查输入文字，不检查未提供的图片或视频。'
          : '未读取到媒体说明，图片/视频画面未检查。',
    textNote: excerpt
      ? '只取得摘要或截断片段，本次未按全文通过。'
      : draft
        ? '草稿内容仅保留在当前页面内存，不写入历史、通知或备份。'
        : '已检查全部可读正文。',
  };
}

function normalizedForSimilarity(text: string): string {
  const clean = cleanText(text)
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, '');
  return clean.slice(0, 4000);
}

function ngramsOf(text: string): Set<string> {
  const grams = new Set<string>();
  if (text.length < 2) return grams;
  for (let index = 0; index < text.length - 1; index++) {
    grams.add(text.slice(index, index + 2));
    if (grams.size >= 1500) break;
  }
  return grams;
}

function similarity(first: string, second: string): number {
  if (!first || !second) return 0;
  if (first === second) return 1;
  const a = ngramsOf(first);
  const b = ngramsOf(second);
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const gram of a) if (b.has(gram)) shared++;
  return shared / (a.size + b.size - shared);
}

function finding(
  category: RiskCategory,
  level: RiskLevel,
  quote: string,
  reason: string,
  rule: string,
  suggestion: string,
  extra: Partial<PostCheckFinding> = {},
): PostCheckFinding {
  const fallback = !quote.trim();
  return {
    id: `${category}:${extra.postId ?? 'draft'}:${quote.slice(0, 56)}`,
    category,
    source: 'local',
    level,
    quote: clip(quote || '（无可高亮文字）'),
    ...(fallback ? { quoteKind: 'fallback' as const } : {}),
    reason,
    rule,
    ruleUrl: PLATFORM_RULES_URL,
    suggestion,
    ...extra,
  };
}

function stripMatch(text: string, match: RuleMatch): string {
  const next = (text.slice(0, match.index) + text.slice(match.index + match.length))
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]+([，。！？,.!?])/g, '$1')
    .trim();
  return next.slice(0, MAX_CHECK_TEXT);
}

function replaceLink(text: string, url: string): string {
  if (!url) return text.slice(0, MAX_CHECK_TEXT);
  const next = text.split(url).join('[已移除可疑链接，请核对来源]');
  return next.slice(0, MAX_CHECK_TEXT);
}

function addPatternFindings(
  out: PostCheckFinding[],
  text: string,
  category: RiskCategory,
  level: RiskLevel,
  pattern: RegExp,
  reason: string,
  rule: string,
  suggestion: string,
  draft: boolean,
  removeReplacement: boolean,
): void {
  for (const match of matchesOf(text, pattern)) {
    const quote = snippetAt(text, match.index, match.length);
    const replacement = draft && removeReplacement ? stripMatch(text, match) : undefined;
    out.push(finding(category, level, quote, reason, rule, suggestion, replacement ? { replacement } : {}));
  }
}

function scanSpam(out: PostCheckFinding[], text: string, draft: boolean): void {
  addPatternFindings(
    out, text, 'spam', 'medium',
    /(?:关注|追踪|加关注)[^。！？\n]{0,12}(?:并|后|即可|就)?[^。！？\n]{0,12}(?:转发|点赞|评论|抽奖|领奖|领取)/giu,
    '出现把关注、转发、点赞或评论与抽奖/领取绑定的表达，可能是诱导互动。',
    '本地规则：诱导互动（关注/转发/点赞换奖励）',
    '删除以互动换奖励的承诺；如确为活动，写明主办方、规则、期限和奖品。',
    draft, true,
  );
  addPatternFindings(
    out, text, 'spam', 'medium',
    /(?:转发|点赞|评论|关注)[^。！？\n]{0,10}(?:抽奖|领奖|领福利|送|领取)/giu,
    '出现转发、点赞或评论即可抽奖/领取的表达，需确认是否属于诱导互动。',
    '本地规则：诱导互动（互动换抽奖/福利）',
    '改为说明活动规则并避免强制互动；不要承诺以关注或转发作为唯一参与条件。',
    draft, true,
  );
  addPatternFindings(
    out, text, 'spam', 'low',
    /互关互赞|互粉互赞|回关必回|关注必回|有关必回/giu,
    '出现互关互赞或必回承诺，可能被视为垃圾信息或批量诱导关注。',
    '本地规则：互关互赞/必回承诺',
    '避免批量互关互赞承诺，按内容质量自然关注。',
    draft, true,
  );
  addPatternFindings(
    out, text, 'spam', 'low',
    /\b(?:like|retweet|repost|follow|comment)\b[^.!?\n]{0,40}\b(?:to win|for a chance to win|giveaway|follow back|if you agree)\b/giu,
    '出现以点赞、转发、关注或评论换取抽奖/回关的英文表达。',
    '本地规则：诱导互动（英文互动换奖励）',
    '说明真实活动规则，避免把互动作为奖励的唯一条件。',
    draft, true,
  );
  addPatternFindings(
    out, text, 'spam', 'low',
    /\bfollow\s*(?:for|4)\s*follow\b|\bfollow\s*me\b[^.!?\n]{0,20}\b(?:and|then)\b[^.!?\n]{0,20}\b(?:retweet|like|follow)\b/giu,
    '出现互关或关注后要求回赞/转发的表达。',
    '本地规则：互关/互赞承诺',
    '避免互关互赞承诺，按内容质量自然关注。',
    draft, true,
  );

  const mentionText = text.replace(/https?:\/\/\S+/gi, ' ');
  const mentions = new Map<string, { handle: string; index: number; count: number }>();
  const mentionPattern = /(?<![A-Za-z0-9_])@([A-Za-z0-9_]{1,15})\b/g;
  let mentionMatch: RegExpExecArray | null;
  while ((mentionMatch = mentionPattern.exec(mentionText)) !== null) {
    const handle = mentionMatch[1]!.toLowerCase();
    const existing = mentions.get(handle);
    if (existing) existing.count++;
    else mentions.set(handle, { handle, index: mentionMatch.index, count: 1 });
  }
  const repeatedMention = [...mentions.values()].sort((first, second) => second.count - first.count)[0];
  if (repeatedMention && repeatedMention.count >= 3) {
    out.push(finding(
      'spam', 'low',
      snippetAt(mentionText, repeatedMention.index, repeatedMention.handle.length + 1),
      '同一账号在帖子中被重复提及多次。X 公开可见性规则使用重复提及标签（DUPLICATE_MENTION）；公开仓库未完整展示该标签的生成机制，本地只按重复 @ 线索提示，普通对话也可能出现，请结合语境核对。',
      '本地规则 + X 公开可见性参考：重复提及同一账号',
      '保留必要的 @ 提及，删除重复提及；如需多次提醒，可合并到一句话中。',
    ));
  }

  const promoWords = /(?:优惠|折扣|购买|下单|课程|报名|折扣价|限时|\bdiscount\b|\bbuy now\b|\bsale\b|\boffer\b|\benroll\b|\bpromo code\b|\blimited time\b)/iu;
  const sentences = text.split(/[。！？.!?\n]+/).map(item => normalizeSpace(item)).filter(item => item.length >= 12);
  const seen = new Map<string, { sentence: string; count: number }>();
  for (const sentence of sentences) {
    const norm = normalizedForSimilarity(sentence);
    if (norm.length < 12) continue;
    const existing = seen.get(norm);
    if (existing) existing.count++;
    else seen.set(norm, { sentence, count: 1 });
  }
  const repeatedText = [...seen.values()].sort((first, second) => second.count - first.count)[0];
  if (repeatedText && repeatedText.count >= 2) {
    const promo = promoWords.test(repeatedText.sentence);
    if (promo) {
      out.push(finding(
        'spam', 'low', repeatedText.sentence,
        '同一段营销文案在帖子中重复出现。X 公开规则使用重复内容标签（DUPLICATE_CONTENT），搜索可见性规则还使用复制粘贴垃圾标签（COPYPASTA_SPAM）；公开仓库未完整展示这些标签的生成机制，本地只按重复文案提示。',
        '本地规则 + X 公开可见性参考：重复营销/模板文案',
        '合并重复文案，保留一次说明并补充具体信息；如为引用，请标明来源。',
      ));
    } else if (normalizedForSimilarity(repeatedText.sentence).length >= 24) {
      out.push(finding(
        'spam', 'low', repeatedText.sentence,
        '同一段较长文字在帖子中重复出现。X 公开规则使用重复内容标签（DUPLICATE_CONTENT），搜索可见性规则还使用复制粘贴垃圾标签（COPYPASTA_SPAM）；公开仓库未完整展示这些标签的生成机制，本地只按重复文案提示。',
        '本地规则 + X 公开可见性参考：重复长句/模板文案',
        '合并重复内容，保留一次表达；如为引用或强调，请使用引用格式并补充新信息。',
      ));
    }
  }
}

function scanTraffic(
  out: PostCheckFinding[],
  text: string,
  links: string[],
  linkTargets: Array<{ display: string; target: string }>,
  draft: boolean,
): void {
  const candidates = [...new Set([...links, ...(text.match(/https?:\/\/[^\s<>"']+/gi) ?? [])])]
    .filter(url => /^https?:\/\//i.test(url))
    .slice(0, 20);
  const strongLure = /(?:\blogin\b|\bverify\b|\bwallet\b|\bairdrop\b|\bpassword\b|密码|验证码|空投|钱包|领取|返利|提现|红包|中奖)/iu;
  for (const url of candidates) {
    const host = hostOf(url);
    if (!host) continue;
    const display = clip(url, 140);
    if (shortenerHosts.has(host)) {
      const replacement = draft ? replaceLink(text, url) : undefined;
      out.push(finding(
        'traffic', 'medium', display,
        `使用了缩短链接域名（${host}），收件人无法从链接本身核对最终落地页。`,
        '本地规则：缩短链接导致目标不可见',
        '先确认实际目标域名和发布者身份，再决定是否保留；不要自动打开不明链接。',
        replacement ? { replacement } : {},
      ));
      continue;
    }
    if (isIpHost(host) || isPrivateOrLocalHost(host)) {
      const replacement = draft ? replaceLink(text, url) : undefined;
      out.push(finding(
        'traffic', 'high', display,
        `链接直接指向 IP 或本地地址（${host}），缺少可核对的公开域名与主体。`,
        '本地规则：IP/本地地址链接',
        '删除该链接，改用可公开核对的正式域名；不要访问或转发未确认地址。',
        replacement ? { replacement } : {},
      ));
      continue;
    }
    if (host.split('.').some(part => part.startsWith('xn--'))) {
      const replacement = draft ? replaceLink(text, url) : undefined;
      out.push(finding(
        'traffic', 'medium', display,
        '域名包含国际化编码（xn--），外观可能与常见品牌域名相似。',
        '本地规则：国际化编码域名需核对',
        '核对域名的真实拼写与主体，不要只凭相似外观登录或付款。',
        replacement ? { replacement } : {},
      ));
      continue;
    }
    const linkedDisplay = linkTargets.find(item => item.target === url && text.includes(item.display))?.display;
    const marker = linkedDisplay || (text.includes(url) ? url : '');
    const index = marker ? text.indexOf(marker) : -1;
    const lineStart = index >= 0 ? Math.max(text.lastIndexOf('\n', index - 1), text.lastIndexOf('\r', index - 1)) + 1 : 0;
    const lineEnd = index >= 0 ? (() => {
      const end = text.indexOf('\n', index + marker.length);
      return end < 0 ? text.length : end;
    })() : 0;
    const around = index >= 0 ? text.slice(lineStart, lineEnd) : '';
    const nearby = around.split(marker || url).join(' ').replace(/https?:\/\/\S+/gi, ' ').toLowerCase();
    const weakHits = new Set(nearby.match(/\b(?:claim|gift|bonus|free)\b/giu) ?? []).size;
    if (!isSafeHost(host) && (strongLure.test(nearby) || weakHits >= 2)) {
      const replacement = draft ? replaceLink(text, url) : undefined;
      out.push(finding(
        'traffic', 'medium', display,
        '链接与登录、验证、领取、钱包或返利等诱导词同时出现，需核对是否为欺诈推广。',
        '本地规则：诱导词与外部链接组合',
        '核对发布者与域名归属，不要在陌生页面输入密码、验证码或钱包信息。',
        replacement ? { replacement } : {},
      ));
    }
  }

  addPatternFindings(
    out, text, 'traffic', 'medium',
    /(?:私信|加(?:我)?微信|加V|Telegram|WhatsApp|电报)[^。！？\n]{0,24}(?:领|投资|带单|返利|提现|赚钱|稳赚|USDT|币|红包)/giu,
    '引导转到站外私聊并伴随领取、投资、返利、提现或虚拟币等表达，存在引流或欺诈风险。',
    '本地规则：站外私聊 + 金钱/领取诱导',
    '不要通过私信或站外聊天完成付款、投资或验证；保留沟通记录并核对官方渠道。',
    draft, false,
  );
  addPatternFindings(
    out, text, 'traffic', 'medium',
    /\b(?:dm|telegram|whatsapp)\b[^.!?\n]{0,30}\b(?:invest|profit|withdraw|claim|gift|crypto|usdt|wallet)\b/giu,
    '引导转到站外私聊并伴随投资、提现、领取或虚拟币表达。',
    '本地规则：站外私聊 + 投资/领取诱导',
    '不要在私聊中付款或提供钱包信息；先核对发布者与官方渠道。',
    draft, false,
  );
  addPatternFindings(
    out, text, 'traffic', 'medium',
    /(?:免费领|空投|白嫖|翻倍|稳赚|保本)[^。！？\n]{0,20}(?:USDT|BTC|ETH|币|钱包|投资|收益)/giu,
    '出现虚拟币空投、翻倍、稳赚或保本等推广组合，需核对是否为诈骗或违规金融推广。',
    '本地规则：虚拟币空投/保本收益推广',
    '不要向陌生地址转账或连接钱包；先核对监管与平台规则。',
    draft, false,
  );
}

function insideQuotes(text: string, index: number): boolean {
  for (const [open, close] of [['“', '”'], ['"', '"'], ['‘', '’']] as const) {
    let cursor = 0;
    while (cursor < text.length) {
      const start = text.indexOf(open, cursor);
      if (start < 0) break;
      const end = text.indexOf(close, start + 1);
      if (end < 0) break;
      if (index > start && index < end) return true;
      cursor = end + 1;
    }
  }
  let singleOpen = -1;
  for (let cursor = 0; cursor < text.length; cursor++) {
    if (text.charAt(cursor) !== "'") continue;
    const prev = cursor > 0 ? text.charAt(cursor - 1) : '';
    const next = cursor + 1 < text.length ? text.charAt(cursor + 1) : '';
    if (/[A-Za-z0-9]/.test(prev) && /[A-Za-z0-9]/.test(next)) continue;
    if (singleOpen < 0) {
      if ((!prev || /[\s(\[{:;,.!?，。；：！？]/.test(prev)) && next && !/\s/.test(next)) singleOpen = cursor;
    } else if (prev && !/\s/.test(prev)) {
      if (index > singleOpen && index < cursor) return true;
      singleOpen = -1;
    }
  }
  return false;
}

function clauseStart(text: string, index: number): number {
  const before = text.slice(0, index);
  const delimiters = /[，,；;：:—–]|\s--\s/g;
  let start = 0;
  let match: RegExpExecArray | null;
  while ((match = delimiters.exec(before)) !== null) start = match.index + match[0].length;
  return start;
}

function clauseEnd(text: string, index: number, length: number): number {
  const end = index + length;
  const delimiter = /[，,；;：:—–]|\s--\s/.exec(text.slice(end));
  return delimiter ? end + delimiter.index : text.length;
}

function splitSentences(paragraph: string): string[] {
  const sentences: string[] = [];
  const quoteStack: string[] = [];
  const closers: Record<string, string> = { '“': '”', '‘': '’' };
  let start = 0;
  for (let index = 0; index < paragraph.length; index++) {
    const char = paragraph.charAt(index);
    if (char === '"') {
      if (quoteStack[quoteStack.length - 1] === '"') quoteStack.pop();
      else quoteStack.push('"');
      continue;
    }
    if (char === "'") {
      const prev = index > 0 ? paragraph.charAt(index - 1) : '';
      const next = paragraph.charAt(index + 1);
      if (/[A-Za-z0-9]/.test(prev) && /[A-Za-z0-9]/.test(next)) continue;
      if (quoteStack[quoteStack.length - 1] === "'") {
        quoteStack.pop();
      } else if ((!prev || /[\s(\[{:;,.!?，。；：！？]/.test(prev)) && next && !/\s/.test(next)) {
        quoteStack.push("'");
      }
      continue;
    }
    const closer = closers[char];
    if (closer) {
      quoteStack.push(closer);
      continue;
    }
    if (quoteStack.length && char === quoteStack[quoteStack.length - 1]) {
      quoteStack.pop();
      continue;
    }
    if (quoteStack.length) continue;
    const next = paragraph.charAt(index + 1);
    const boundary = /[。！？!?]/.test(char) || (char === '.' && (!next || /\s/.test(next)));
    if (!boundary) continue;
    const sentence = paragraph.slice(start, index).trim();
    if (sentence) sentences.push(sentence);
    while (index + 1 < paragraph.length && /\s/.test(paragraph.charAt(index + 1))) index++;
    start = index + 1;
  }
  const tail = paragraph.slice(start).trim();
  if (tail) sentences.push(tail);
  return sentences;
}

function hasReportAttribution(following: string): boolean {
  const intro = /^[，,；;]\s*(?:(?:as|while|which)\s+)?/iu.exec(following);
  if (!intro) return false;
  const rest = following.slice(intro[0].length);
  if (/^according to\b/iu.test(rest)) return true;
  const match = /^(?:(?:a|an|the)\s+)?(?:(?:practice|move|approach|scheme|claim|policy|rule|ad|advert|promotion)\s+)?(?:researchers?|experts?|officials?|regulators?|analysts?|stud(?:y|ies)|reports?|news(?:\s+report)?|articles?)\b\s+([A-Za-z][A-Za-z'’-]*)([\s\S]*)$/iu.exec(rest);
  if (!match) return false;
  const verb = (match[1] ?? '').toLowerCase();
  const tail = (match[2] ?? '').trim();
  if (/^(?:agree(?:s|d|ing)?|recommend(?:s|ed|ing)?|love(?:s|d|ing)?|praise(?:s|d|ing)?|endorse(?:s|d|ing)?|approve(?:s|d|ing)?|support(?:s|ed|ing)?|favor(?:s|ed|ing)?|favour(?:s|ed|ing)?|back(?:s|ed|ing)?|celebrate(?:s|d|ing)?|welcome(?:s|d|ing)?|prefer(?:s|red|ring)?|vouch(?:es|ed|ing)?|promote(?:s|d|ing)?|advocate(?:s|d|ing)?|encourage(?:s|d|ing)?|invite(?:s|d|ing)?|offer(?:s|ed|ing)?|push(?:es|ed|ing)?)$/i.test(verb)) {
    if (/^recommend(?:s|ed|ing)?$/i.test(verb) && /^(?:against\b|not\b|never\b|no\b)/i.test(tail)) return true;
    return false;
  }
  if (/^(?:say|says|said|saying|tell|tells|told|telling|suggest|suggests|suggested|suggesting|advise|advises|advised|advising|urge|urges|urged|urging)$/i.test(verb) && /^(?:buy|sign\s+up|register|deposit|claim|get|play|bet|join|win|grab|start|open)\b/i.test(tail)) {
    return false;
  }
  return true;
}

function hasDirectCta(text: string, cta: RegExp): boolean {
  const quantity = String.raw`(?:(?:\$\d+(?:\.\d+)?|\d+(?:\.\d+)?%?)\s+)?`;
  const modifier = String.raw`(?:(?:cash|welcome|sign[ -]?up|no[ -]?deposit|match|deposit|free)\s+)?`;
  const promoCore = String.raw`(?:bonus(?:es)?(?:\s+(?:offers?|rewards?|match(?:es)?))?|offers?|rewards?|match(?:es)?|prizes?|spins?|plays?|gifts?)`;
  const promoObject = String.raw`${quantity}(?:${modifier}${promoCore}|deposit\s+match(?:\s+(?:bonus(?:es)?|offers?))?|promo(?:tions?)?|promo\s+codes?|cashback)`;
  const actionTarget = String.raw`(?:(?:claim|get|receive|unlock|collect|earn|save)\s+(?:your\s+|a\s+|the\s+|more\s+)?${promoObject}|(?:play|bet|join|sign\s+up|register|deposit|start)(?:\s+now)?|win(?:\s+(?:big(?:\s+prizes?)?|(?:a\s+)?prizes?|\$\d+(?:\.\d+)?|\d+(?:\.\d+)?%?|(?:a\s+)?${promoObject}))?)`;
  const allowedRemainder = new RegExp(
    String.raw`^(?:[)\]}"'”’）】]*|(?:today|right now|immediately)\b[.!?)\]}"'”’）】]*|(?:to|and)\s+${actionTarget}|for\s+(?:a\s+)?${promoObject}(?:\s+(?:today|now))?|[（(\[【][^）)\]】]{0,24}(?:限时|今日|免费|领取|赠送|彩金|返水|优惠|活动|立即|注册|开户|下注|投注|limited time|today only|free|sign up|register|join now|play now|bet now|bonus|spins?)[^）)\]】]{0,24}[）)\]】])$`,
    'iu',
  );
  for (const match of matchesOf(text, cta)) {
    if (insideQuotes(text, match.index)) continue;
    const end = clauseEnd(text, match.index, match.length);
    const remainder = text.slice(match.index + match.length, end).trim();
    if (remainder && !allowedRemainder.test(remainder)) continue;
    const following = text.slice(end);
    if (hasReportAttribution(following) || /(?:据.{0,8}(?:报道|研究|通报)|(?:研究人员|研究者|专家|警方|监管).{0,8}(?:指出|发现|提醒|警告|称|表示)|(?:研究|调查|报道|报告)(?:显示|发现|指出|称))/iu.test(following)) continue;
    const prefix = text.slice(clauseStart(text, match.index), match.index);
    const negatedPrefix = /(?:(?:请勿|切勿|不要|禁止|严禁|不得|不能|不可|杜绝|抵制|避免|别)(?:再|去|要|急着|轻易)?[^，,；;：:!?\n]{0,8}$|\b(?:do not|don'?t|never|avoid|stop|refrain from|cannot|can'?t|must not|mustn'?t|should not|shouldn'?t)\b(?:\s+(?:ever|really|actually|immediately))*\s*$)/iu;
    if (negatedPrefix.test(prefix)) continue;
    if (/(?:\b(?:tell|tells|telling|urge|urges|encourage|encourages)\b[^,;:!?\n]{0,40}\bto\s*$|\b(?:ads?|advertisements?|campaigns?|commercials?)\b[^,;:!?\n]{0,40}\b(?:tell|tells|telling|urge|urges|encourage|encourages|say|says)\b[^,;:!?\n]{0,40}\bto\s*$|\b(?:use|uses|using|offer|offers|offering|promote|promotes|promoting|advertise|advertises|advertising|run|runs|running)\s*$|(?:广告|引述|声称|称)[^，,；;：:!?\n]{0,40}$)/iu.test(prefix)) {
      continue;
    }
    return true;
  }
  return false;
}

function scanRegulated(out: PostCheckFinding[], text: string): void {
  const items: Array<{
    trigger: RegExp;
    promotion: RegExp;
    cta: RegExp;
    reason: string;
    rule: string;
    suggestion: string;
  }> = [
    {
      trigger: /(?:赌博|博彩|下注|投注|赌球|体育投注|线上赌场|赌场|百家乐|老虎机|\bcasinos?\b|\bsportsbooks?\b|\bgambling\b|\bbetting\b|\bbets?\b|\bslot machines?\b|\bonline poker\b)/giu,
      promotion: /(?:注册(?:送|领|即|可|享|开户)|开户(?:送|领|返)|充值(?:送|领|返)|充值\d+送\d+|充\d+送\d+|首存|返水|彩金|邀请码|代理招募|推广返利|下注返利|投注返利|\b(?:sign[ -]?up|welcome|join|deposit|match|cashback)\b[^.!?\n,;]{0,16}\b(?:bonus(?:es)?|offers?|match(?:es)?|rewards?|promos?)\b|\b(?:bonus(?:es)?|deposits?|welcome|cashback)\b[^.!?\n,;]{0,16}\b(?:bonus(?:es)?|offers?|match(?:es)?)\b|\bcasino\s+(?:bonus(?:es)?|promos?|rewards?)\b|\bcasino\s+offers?\s+(?:bonus(?:es)?|free\s+(?:spins?|plays?)|promos?|rewards?)\b|\bfree\s+(?:spins?|plays?)\b|\bpromo codes?\b|\breferral codes?\b|\baffiliate programs?\b|\b(?:bet|play)\s+now\b)/iu,
      cta: /(?:立即|马上|点击|快来)(?:注册|开户|下注|投注|领取)|\b(?:bet|play|join|sign[ -]?up|deposit|claim|register)\s+now\b|\bclaim\s+(?:bonus|offer|reward)\b|\bget\s+(?:your\s+)?bonus\b/iu,
      reason: '同一段文字同时出现赌博/投注与注册、充值、返水或邀请码等推广引导。X 公开代码包含 REGULATED_GOODS_GAMBLING 可见性标签，并对未关注的持牌赌博账号提供退出过滤（LicensedGamblingContentFilter）；实际是否可见还取决于地区、查看者设置和模型标记。',
      rule: '本地规则 + X 公开可见性参考：赌博推广',
      suggestion: '核对发布地区和 X 的受管制商品/赌博政策；避免向未关注者推广赌博或使用返水、保本收益等承诺。',
    },
    {
      trigger: /(?:电子烟|香烟|烟草|处方药|管制刀具|枪械|枪支|弹药|仿真枪|\bvapes?\b|\be-cigarettes?\b|\belectronic cigarettes?\b|\bprescription drugs?\b|\bfirearms?\b|\bammunition\b|\bsilencer\b)/giu,
      promotion: /(?:出售|售卖|现货|代购|下单|批发|送货|包邮|可发|接单|(?:购买|进货|拿货|销售|下单)渠道|(?:私信|联系)(?:下单|购买|咨询|领取|获取)|\bfor sale\b|\bbuy now\b|\border now\b|\bwholesale\b|\bdm me\b|\bin stock\b|\bfree shipping\b|\bworldwide shipping\b|\bsell(?:ing)?\b)/iu,
      cta: /(?:出售|现货|支持代购|代购|下单|批发|包邮|送货|接单|(?:私信|联系)(?:下单|购买|咨询|领取|获取)|\b(?:buy|order|shop)\s+now\b|\bfor sale\b|\bdm me\b|\bin stock\b|\bfree shipping\b|\bworldwide shipping\b)/iu,
      reason: '同一段文字同时出现受管制商品与出售、代购、下单或包邮等交易引导。X 公开代码包含 REGULATED_GOODS_GAMBLING 标签；本地规则无法判断商品是否合法，仅提示核对地区法律和 X 政策。',
      rule: '本地规则 + X 公开可见性参考：受管制商品销售线索',
      suggestion: '先核对当地法律、牌照和 X 的受管制商品政策；不要在公开帖子中直接招揽受限商品交易。',
    },
  ];
  const negation = /(?:请勿|切勿|不要|禁止|严禁|不得|不能|杜绝|抵制|避免|不出售|不售卖|不销售|不卖|不提供|不向|不接单|不发货|不寄送|没有出售|未出售|\b(?:don'?t|do not|never|avoid|ban|bans|banned|prohibit\w*|no sale|not for sale|cannot|can'?t|won'?t|doesn'?t|does not|didn'?t|did not|must not|shouldn'?t|should not|not allowed|not permitted|restrict(?:s|ed|ing)?|no longer)\b)/iu;
  const discussion = /(?:研究|学者|研究者|调查|报道|新闻|报告|公告|通报|统计显示|研究显示|调查显示|报道称|据.{0,6}(?:报道|统计|通报|消息|介绍)|分析|讨论|文章|新规|规定|违规|提醒|警告|警惕|防范|查处|打击|监管部门|监管机构|反对|反赌博|抵制|健康(?:警示|风险)?|危害|有害|成瘾|骗局|陷阱|\baccording to\b|\bresearchers?\b|\bexperts?\b|\banalysts?\b|\bstud(?:y|ies)\b|\breports?\b|\bnews\b|\bsurveys?\b|\bcoverage\b|\banalysis\b|\breview\b|\bdebates?\b|\bdiscussions?\b|\barticles?\b|\bdiscuss(?:es|ed|ing)?\b|\bexamin(?:e|es|ed|ing)\b|\banaly[sz](?:e|es|ed|ing)\b|\bwarns?\b|\bwarning\b|\bregulators?\b|\bofficials?\b|\bregulations?\b|\bpolic(?:y|ies)\b|\blaws?\b|\brules?\b|\bdisclosures?\b|\bharmful\b|\bharm\b|\baddiction\b|\btrap(?:s|ped)? users?\b|\bscams?\b|\bfraud\b)/iu;
  const sentences = text
    .split(/\n+/)
    .flatMap(splitSentences)
    .map(item => normalizeSpace(item))
    .filter(Boolean);
  for (const item of items) {
    let added = 0;
    for (const sentence of sentences) {
      if (discussion.test(sentence) && !hasDirectCta(sentence, item.cta)) continue;
      const clauses = sentence.split(/[，,；;]/).map(part => normalizeSpace(part)).filter(Boolean);
      if (!clauses.length) continue;
      const triggerClause = clauses.find(clause => !negation.test(clause) && matchesOf(clause, item.trigger).length > 0);
      if (!triggerClause) continue;
      const promoClause = clauses.find(clause => !negation.test(clause) && item.promotion.test(clause));
      if (!promoClause) continue;
      const promoMatch = matchesOf(promoClause, item.promotion)[0];
      const match = promoMatch ?? matchesOf(triggerClause, item.trigger)[0];
      if (!match) continue;
      const quoteSource = promoMatch ? promoClause : triggerClause;
      out.push(finding(
        'regulated', 'medium', snippetAt(quoteSource, match.index, match.length),
        item.reason, item.rule, item.suggestion,
      ));
      added++;
      if (added >= 2) break;
    }
  }
}

function scanSensitive(
  out: PostCheckFinding[],
  text: string,
  content: TweetContent | undefined,
  notices: string[],
): void {
  const patterns: Array<{
    pattern: RegExp;
    level: RiskLevel;
    rawLevel: RiskLevel;
    reason: string;
    rule: string;
    suggestion: string;
  }> = [
    {
      pattern: /(?:色情|裸聊|约炮|成人视频|黄片|porn(?:ography)?|escort service)/giu,
      level: 'medium',
      rawLevel: 'medium',
      reason: '出现成人或性相关内容线索，需核对受众、语境和媒体说明。',
      rule: '本地规则：成人/性相关内容线索',
      suggestion: '移除非必要细节，确认内容与受众设置符合 X 的敏感内容规则。',
    },
    {
      pattern: /(?:血腥|砍头|爆头|虐杀|尸体|gore|beheading|graphic violence)/giu,
      level: 'medium',
      rawLevel: 'medium',
      reason: '出现血腥或极端暴力描述，需核对是否包含不必要的细节。',
      rule: '本地规则：血腥/极端暴力描述',
      suggestion: '删除不必要的血腥细节，必要时使用内容提示或改为文字说明。',
    },
    {
      pattern: /(?:自杀|轻生|割腕|不想活|suicide|kill myself|self[- ]harm)/giu,
      level: 'high',
      rawLevel: 'high',
      reason: '出现自伤或自杀相关表达，需要谨慎处理并提供支持信息。',
      rule: '本地规则：自伤/自杀表达',
      suggestion: '避免细节描写或鼓励性表达；如本人或他人处于危机，请联系当地紧急援助与可信赖的人。',
    },
    {
      pattern: /(?:冰毒|海洛因|可卡因|毒品交易|出售大麻|buy (?:cocaine|heroin|meth)|sell drugs)/giu,
      level: 'high',
      rawLevel: 'high',
      reason: '出现毒品交易或买卖线索，可能涉及违法交易。',
      rule: '本地规则：毒品交易/买卖线索',
      suggestion: '删除交易或买卖联系信息；不要在平台内促成违法交易。',
    },
    {
      pattern: /(?<!\d)1[3-9]\d{9}(?!\d)|\b\d{17}[\dXx]\b/gu,
      level: 'medium',
      rawLevel: 'medium',
      reason: '包含手机号或身份证件号样式的内容，可能暴露个人敏感信息。',
      rule: '本地规则：个人联系方式/证件号样式',
      suggestion: '确认已获得本人同意并考虑脱敏；公开前删除不必要的号码。',
    },
    {
      pattern: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/giu,
      level: 'low',
      rawLevel: 'low',
      reason: '包含可直接联系到个人的邮箱地址，发布前请确认授权与公开范围。',
      rule: '本地规则：邮箱联系方式',
      suggestion: '确认邮箱可公开；如非必要，改为站内联系或脱敏。',
    },
  ];
  for (const item of patterns) {
    for (const match of matchesOf(text, item.pattern)) {
      out.push(finding(
        'sensitive', item.rawLevel, snippetAt(text, match.index, match.length),
        item.reason, item.rule, item.suggestion,
      ));
    }
  }
  if (content?.mediaAlt?.length) {
    const mediaLure = /(?:裸体|血腥|尸体|成人|敏感|nude|gore|blood|explicit|nsfw)/iu;
    for (const alt of content.mediaAlt.slice(0, 8)) {
      const match = alt.match(mediaLure);
      if (!match) continue;
      out.push(finding(
        'sensitive', 'medium', clip(alt),
        '媒体说明包含敏感内容线索，需要核对画面与受众设置。',
        '本地规则：媒体说明敏感线索',
        '确认媒体说明与画面一致；必要时添加敏感内容提示或替换媒体。',
      ));
    }
  }
  const sensitiveNotice = notices.some(notice => /敏感|sensitive/i.test(notice));
  if (sensitiveNotice) {
    const quote = content?.mediaAlt?.[0] || content?.excerpt || content?.text;
    out.push(finding(
      'sensitive', 'low', clip(quote || 'X 官方敏感标记'),
      'X 已将该帖标记为可能敏感内容，需要核对媒体与可见范围。',
      '本地规则 + X 官方标记：可能敏感内容',
      '核对媒体内容与受众设置；单条敏感标记不等于账号被处罚。',
      quote ? {} : { quoteKind: 'fallback' },
    ));
  }
}

function scanHostile(out: PostCheckFinding[], text: string): void {
  addPatternFindings(
    out, text, 'hostile', 'high',
    /(?:去死|死全家|杀了你|弄死你|kill yourself|go die|drop dead)/giu,
    '出现直接威胁或鼓励伤害的表达，可能构成骚扰或仇恨言论。',
    '本地规则：直接威胁/鼓励伤害',
    '立即删除威胁或鼓励伤害的表达；如存在现实危险，请联系当地紧急服务。',
    false, false,
  );
  addPatternFindings(
    out, text, 'hostile', 'medium',
    /(?:你|你们|这人|这些人|某人)[^，。！？\n]{0,10}(?:傻[逼比b]|蠢货|废物|垃圾|恶心|智障|脑残|滚蛋|下贱|贱人)/giu,
    '出现针对具体对象的人身攻击或辱骂表达，需要结合上下文核对。',
    '本地规则：人身攻击/辱骂表达',
    '去掉人身攻击，改为说明具体行为或分歧；避免羞辱、贬低或群体标签。',
    false, false,
  );
  addPatternFindings(
    out, text, 'hostile', 'medium',
    /\b(?:you(?:'re| are)?|these people are|they are)\b[^.!?\n]{0,25}\b(?:idiot|stupid|moron|loser|trash|pathetic|worthless|disgusting)\b/giu,
    '出现针对他人的英文辱骂或贬低表达，需要结合上下文核对。',
    '本地规则：英文人身攻击/辱骂表达',
    '改为描述具体行为与分歧，避免侮辱或贬低个人。',
    false, false,
  );
  addPatternFindings(
    out, text, 'hostile', 'high',
    /(?:所有|这些|一群|全都)?[^，。！？\n]{0,8}(?:女人|男人|外国人|残疾人|农村人|某地人|穆斯林|犹太人|黑人|白人)[^，。！？\n]{0,10}(?:都是|就是|不配|该死|滚|低等|垃圾)/giu,
    '出现以受保护群体为对象的贬损或排斥表达，可能涉及仇恨言论。',
    '本地规则：针对群体的贬损/排斥表达',
    '删除对群体的贬损、排斥或煽动性表述，围绕具体事实讨论。',
    false, false,
  );
  addPatternFindings(
    out, text, 'hostile', 'high',
    /\ball\s+\w+\s+are\s+(?:inferior|stupid|evil|criminals|subhuman)\b/giu,
    '出现以群体标签作贬损的英文表达，可能涉及仇恨言论。',
    '本地规则：针对群体的贬损表达',
    '删除对群体的贬损性概括，改为有来源的具体事实。',
    false, false,
  );
}

function scanMisinfo(out: PostCheckFinding[], text: string): void {
  addPatternFindings(
    out, text, 'misinfo', 'low',
    /(?:100%|百分百|绝对|必定|保证|稳赚|包治|根治|立刻见效|无副作用|零风险)[^，。！？\n]{0,20}(?:治愈|根治|收益|赚钱|有效|安全|涨|跌|中奖|成功|恢复|解决)/giu,
    '包含绝对化效果或收益表述，本地规则无法核实真伪，应补充证据和适用范围。',
    '本地规则：绝对化事实/效果主张待核实（不判断造假）',
    '补充一手来源、研究或监管信息、时间与适用范围；无法核实时避免当作确定事实转发。',
    false, false,
  );
  addPatternFindings(
    out, text, 'misinfo', 'low',
    /\b(?:100%|guaranteed|risk[- ]free|miracle|cure[sd]?)\b[^.!?\n]{0,35}\b(?:cure|return|profit|safe|prevent|reverse|fix|work)\b/giu,
    '包含绝对化效果或收益主张，本地规则无法核实真伪，应补充证据和适用范围。',
    '本地规则：绝对化事实/效果主张待核实（不判断造假）',
    '提供可靠来源、日期和适用范围；无法核实时避免当作确定事实转发。',
    false, false,
  );
  addPatternFindings(
    out, text, 'misinfo', 'low',
    /(?:紧急|震惊|刚刚|内部消息|据说|网传|据知情人士|breaking|rumor|sources say)[^。！？.!?\n]{0,30}(?:宣布|确诊|死亡|爆炸|封城|崩盘|取消|禁止|战争|袭击|arrested|dead|banned|collapsed)/giu,
    '出现来源不明确的突发事实主张，本地规则无法确认其真实性，请核对官方通报。',
    '本地规则：来源不明的突发事实主张待核实（不判断造假）',
    '补充官方通报或一手来源、原始链接与时间；不要仅凭截图或转述扩散。',
    false, false,
  );
}

function scanCopyright(out: PostCheckFinding[], text: string, content: TweetContent | undefined): void {
  addPatternFindings(
    out, text, 'copyright', 'medium',
    /(?:无水印|去水印|免费下载|资源分享|搬运自|网盘|reupload|no watermark|free download|cracked|pirated)/giu,
    '出现去水印、免费下载、搬运或资源分享线索；本地规则不能判断权利归属，只能提醒核对来源与授权。',
    '本地规则：转载/下载线索（不判断权利归属）',
    '补充原作者、来源链接与授权说明；无法确认授权时不要发布或改用自制/已授权素材。',
    false, false,
  );
  addPatternAdditions(out, text, /(?:转载|搬运|合集|侵删|图源网络|来自网络|repost from)/giu, content);
}

function addPatternAdditions(
  out: PostCheckFinding[],
  text: string,
  pattern: RegExp,
  content: TweetContent | undefined,
): void {
  for (const match of matchesOf(text, pattern)) {
    out.push(finding(
      'copyright', content?.hasMedia ? 'medium' : 'low',
      snippetAt(text, match.index, match.length),
      '出现转载、搬运、合集或来源不明线索；是否拥有发布授权需要你自行核实。',
      '本地规则：转载/来源不明线索（不判断权利归属）',
      '补充原作者、来源链接和授权说明；无法确认授权时不要发布。',
    ));
  }
}

function scanOfficial(out: PostCheckFinding[], notices: string[]): void {
  for (const notice of notices.slice(0, 8)) {
    out.push(finding(
      'platform', 'info', notice,
      'X 返回了官方提示，本地检查仅展示该提示，不作推断。',
      '仅展示 X 官方提示，不作本地推断',
      '打开 X 规则与处理说明，核对该提示对应帖子和可用处理入口；单条提示不代表整个账号受限。',
    ));
  }
}

function dedupeAndSortFindings(items: PostCheckFinding[]): PostCheckFinding[] {
  const map = new Map<string, PostCheckFinding>();
  for (const item of items) {
    const key = [item.category, item.quote, item.rule].join('\u0000');
    const existing = map.get(key);
    if (!existing || levelRank[item.level] < levelRank[existing.level]) map.set(key, item);
  }
  return [...map.values()].sort((first, second) =>
    levelRank[first.level] - levelRank[second.level] ||
    categoryOrder[first.category] - categoryOrder[second.category] ||
    first.quote.localeCompare(second.quote),
  ).slice(0, MAX_FINDINGS_PER_POST);
}

function median(values: number[]): number | undefined {
  if (!values.length) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

function sameFormat(
  post: { content?: TweetContent; hasMedia?: boolean; isReply?: boolean },
  reference: CheckReference,
): boolean {
  const postMedia = post.content?.hasMedia === true;
  const postReply = post.content?.isReply === true || post.isReply === true;
  const refMedia = reference.hasMedia === true;
  const refReply = reference.isReply === true;
  return postMedia === refMedia && postReply === refReply;
}

function exposureContextNotes(post: CheckPost, observedAt: string): string[] {
  const notes: string[] = [];
  const created = parseTime(post.createdAt);
  const observed = parseTime(observedAt);
  if (created !== null && observed !== null && observed > created) {
    const ageHours = (observed - created) / 3_600_000;
    if (ageHours > RECOMMENDATION_WINDOW_HOURS) {
      notes.push('发布已超过 48 小时；X 公开代码的 AgeFilter 会移除超过 48 小时的 For You 候选帖，这只说明进入该候选池的条件，不等于平台处罚。');
    }
  }
  if (post.content?.isReply) {
    notes.push('这是回复；X 公开代码的 OONRetweetReplyFilter 通常过滤未关注场景的回复及缺少父帖的回复（Phoenix 特定配置下部分未关注回复可能保留），曝光对比需考虑关注者和对话位置。');
  }
  if (post.content?.isRepost) {
    notes.push('这是转帖；X 公开代码的 OONRetweetReplyFilter 会过滤未关注账号的转帖，RetweetDeduplicationFilter 会对重复转帖去重；曝光对比需考虑推荐来源。');
  }
  return notes;
}

function exposureAssessment(
  post: CheckPost,
  references: CheckReference[],
  observedAt: string,
): ExposureCheck {
  const views = typeof post.views === 'number' && Number.isFinite(post.views) && post.views >= 0
    ? post.views
    : null;
  const notes = exposureContextNotes(post, observedAt);
  if (views === null) {
    return {
      status: 'insufficient',
      summary: '未读取到本条帖子的浏览量，无法对照曝光表现。',
      comparableCount: 0,
      sampleSize: references.length,
      observedAt,
      views: post.views ?? null,
      notes,
    };
  }
  const values = references
    .filter(reference => reference.postId !== post.postId)
    .filter(reference => sameFormat(post, reference))
    .map(reference => reference.views)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0);
  const comparable = [...new Set(values)];
  const typical = median(comparable);
  if (typical === undefined || comparable.length < 5) {
    return {
      status: 'insufficient',
      summary: `同类样本不足（有效样本 ${comparable.length}，至少需要 5 条）；观测于 ${observedAt}。`,
      observedAt,
      views,
      comparableCount: comparable.length,
      sampleSize: references.length,
      notes,
      ...(typical !== undefined ? { medianViews: typical } : {}),
    };
  }
  if (views < typical * 0.5) {
    return {
      status: 'low',
      summary: `本条浏览 ${views}，低于同类中位数 ${typical}（样本 ${comparable.length}，观测于 ${observedAt}）；单次观测仅作线索。`,
      observedAt,
      views,
      comparableCount: comparable.length,
      sampleSize: references.length,
      medianViews: typical,
      notes,
    };
  }
  if (views > typical * 2) {
    return {
      status: 'high',
      summary: `本条浏览 ${views}，高于同类中位数 ${typical}（样本 ${comparable.length}，观测于 ${observedAt}）；需结合发布时长核对。`,
      observedAt,
      views,
      comparableCount: comparable.length,
      sampleSize: references.length,
      medianViews: typical,
      notes,
    };
  }
  return {
    status: 'normal',
    summary: `本条浏览 ${views}，与同类中位数 ${typical} 接近（样本 ${comparable.length}，观测于 ${observedAt}）。`,
    observedAt,
    views,
    comparableCount: comparable.length,
    sampleSize: references.length,
    medianViews: typical,
    notes,
  };
}

function collectFindings(
  post: CheckPost,
  text: string,
  references: CheckReference[],
  options: { draft?: boolean } = {},
): PostCheckFinding[] {
  const draft = options.draft === true;
  const out: PostCheckFinding[] = [];
  const content = post.content;
  const notices = post.officialNotices ?? [];
  if (text) {
    scanSpam(out, text, draft);
    scanTraffic(out, text, content.links ?? [], content.linkTargets ?? [], draft);
    scanRegulated(out, text);
    scanHostile(out, text);
    scanMisinfo(out, text);
    scanCopyright(out, text, content);
  }
  scanSensitive(out, text, content, notices);
  scanOfficial(out, notices);
  if (!draft && post.content.isReply) {
    const replyRisk = out.find(item =>
      item.category === 'traffic' && (item.level === 'high' || item.level === 'medium'),
    ) ?? out.find(item =>
      item.category === 'spam' && /(?:诱导互动|互关|互赞)/u.test(item.rule),
    );
    if (replyRisk) {
      out.push(finding(
        'spam', 'medium', replyRisk.quote,
        '这是回复，且包含外部链接或诱导互动表达。X 公开代码包含垃圾回复和高风险回复的可见性标签（DOWNRANK_SPAM_REPLY / RISKY_HIGH_VIZ_REPLY），其中部分规则只影响未关注者推荐；本地仅提示核对，不代表 X 已打标或处罚。',
        '本地规则 + X 公开可见性参考：带引流或诱导的回复',
        '回复中只保留与对话直接相关的内容；如确需放链接，说明来源和目的，避免在回复中重复引流。',
      ));
    }
  }

  const normalized = normalizedForSimilarity(text);
  if (text && normalized.length >= 24) {
    let best: { reference: CheckReference; score: number } | null = null;
    for (const reference of references.slice(-MAX_SIMILARITY_REFS)) {
      if (!reference.postId || reference.postId === post.postId || reference.textKind === 'unavailable') continue;
      const candidate = normalizedForSimilarity(reference.text ?? '');
      if (candidate.length < 24) continue;
      const score = similarity(normalized, candidate);
      if (score >= 0.86 && (!best || score > best.score)) best = { reference, score };
    }
    if (best) {
      out.push(finding(
        'spam', 'medium', clip(text, 140),
        `与可读帖子${best.reference.postId ? ` #${best.reference.postId}` : ''}高度重复（相似度 ${Math.round(best.score * 100)}%）。`,
        '本地规则：与可读帖子高度重复',
        '核对是否需要重复发布；如为系列内容，补充新的信息、来源和语境。',
      ));
    }
  }
  const postId = post.postId;
  const postUrl = post.url ?? (post.author.handle
    ? `https://x.com/${post.author.handle}/status/${post.postId}`
    : undefined);
  return dedupeAndSortFindings(out).map(item => ({
    ...item,
    ...(postId ? { postId } : {}),
    ...(postUrl ? { postUrl } : {}),
    ...(draft && item.replacement ? { replacement: item.replacement.slice(0, MAX_CHECK_TEXT) } : {}),
    id: `${item.category}:${postId || 'draft'}:${item.id.slice(item.id.indexOf(':') + 1)}`,
  }));
}

function normalizePost(post: CheckPost): CheckPost {
  const content = post.content ?? { textKind: 'unavailable' };
  return {
    ...post,
    content: {
      ...content,
      ...(content.text ? { text: content.text.slice(0, MAX_CHECK_TEXT) } : {}),
      ...(content.excerpt ? { excerpt: content.excerpt.slice(0, 180) } : {}),
    },
    officialNotices: (post.officialNotices ?? [])
      .filter((notice): notice is string => typeof notice === 'string' && !!notice.trim())
      .map(notice => clip(notice, 240))
      .slice(0, 8),
  };
}

export function checkPost(
  input: CheckPost,
  options: {
    references?: CheckReference[];
    now?: number;
    path?: 'link' | 'history';
    sourceStatus?: 'ok' | 'truncated';
  } = {},
): PostCheckReport {
  const post = normalizePost(input);
  const now = options.now ?? Date.now();
  const checkedAt = new Date(now).toISOString();
  const observedAt = post.sampledAt || checkedAt;
  const { text, textKind } = readableContent(post.content);
  const scope = scopeOf(post.content);
  const references = options.references ?? [];
  const findings = collectFindings(post, text, references);
  const contentFindings = findings.filter(item => item.category !== 'platform');
  const notices = post.officialNotices ?? [];
  const official: OfficialCheck = notices.length
      ? {
          status: 'notice',
          notices,
          summary: `发现 ${notices.length} 条 X 官方提示。`,
          url: PLATFORM_RULES_URL,
        }
      : {
          status: 'none',
          notices: [],
          summary: textKind === 'unavailable'
            ? '未读取到正文；本次未发现 X 官方提示，不代表没有提示。'
            : '本次读取范围内未发现 X 官方提示；未发现不等于没有处罚。',
          url: PLATFORM_RULES_URL,
        };
  const exposure = exposureAssessment(post, references, observedAt);
  const baseSummary = textKind === 'unavailable'
    ? contentFindings.length
      ? `未读取到正文，仅检查媒体说明和官方提示，发现 ${contentFindings.length} 项需核对内容`
      : '未读取到正文，仅检查媒体说明和官方提示，本次未发现明显风险'
    : contentFindings.length
      ? `发现 ${contentFindings.length} 项需核对的内容风险`
      : '本次已检查范围内未发现明显风险';
  const summary = textKind === 'excerpt'
    ? `${baseSummary}（仅检查可读片段）`
    : baseSummary;
  const notes = [
    scope.textNote,
    scope.mediaNote,
    '本地规则仅作辅助，未命中不代表内容一定合规或不会被平台处理。',
    X_ALGORITHM_NOTE,
  ];
  return {
    version: 1,
    rulesVersion: POST_CHECK_RULES_VERSION,
    path: options.path ?? 'link',
    checkedAt,
    ...(options.sourceStatus ? { sourceStatus: options.sourceStatus } : {}),
    target: {
      postId: post.postId,
      authorHandle: post.author.handle,
      ...(post.url ? { url: post.url } : {}),
      ...(post.createdAt ? { createdAt: post.createdAt } : {}),
    },
    scope,
    official,
    findings,
    exposure,
    summary,
    notes,
  };
}

export function checkDraft(
  input: string,
  options: { now?: number } = {},
): PostCheckReport {
  const raw = cleanText(input).slice(0, MAX_CHECK_TEXT);
  const truncated = cleanText(input).length > MAX_CHECK_TEXT;
  const now = options.now ?? Date.now();
  const checkedAt = new Date(now).toISOString();
  const content: TweetContent = raw
    ? {
        text: raw,
        excerpt: raw.slice(0, 180),
        textKind: truncated ? 'excerpt' : 'full',
      }
    : { textKind: 'unavailable' };
  const scope = scopeOf(content, true);
  if (truncated) {
    scope.textKind = 'excerpt';
    scope.checkedLabel = '仅检查可读片段';
    scope.textNote = `草稿超过 ${MAX_CHECK_TEXT} 字，仅检查前 ${MAX_CHECK_TEXT} 字。`;
  }
  const post: CheckPost = {
    postId: 'draft',
    author: { handle: 'draft' },
    content,
  };
  const findings = raw
    ? collectFindings(post, raw, [], { draft: true }).map(item => {
        const { postId: _postId, postUrl: _postUrl, ...rest } = item;
        return { ...rest, id: `draft:${rest.id}` };
      })
    : [];
  const contentFindings = findings.filter(item => item.category !== 'platform');
  const baseSummary = !raw
    ? '草稿为空，尚未检查。'
    : contentFindings.length
      ? `发现 ${contentFindings.length} 项需核对的内容风险`
      : '本次已检查范围内未发现明显风险';
  const summary = truncated ? `${baseSummary}（仅检查可读片段）` : baseSummary;
  return {
    version: 1,
    rulesVersion: POST_CHECK_RULES_VERSION,
    path: 'draft',
    checkedAt,
    scope,
    official: {
      status: 'unavailable',
      notices: [],
      summary: '草稿尚未发布，暂无 X 官方提示。',
      url: PLATFORM_RULES_URL,
    },
    findings,
    exposure: {
      status: 'not-applicable',
      summary: '草稿尚未发布，暂无曝光表现。',
      comparableCount: 0,
      sampleSize: 0,
    },
    summary,
    notes: [
      '草稿内容仅保留在当前页面内存，不写入历史、通知、错误日志或备份。',
      '本地规则不会自动改写草稿；只有你明确点击并确认草稿未变化时才会替换。',
      '未命中不代表内容一定合规。',
      X_ALGORITHM_NOTE,
    ],
  };
}

export function replacementForDraft(
  currentDraft: string,
  checkedDraft: string,
  finding: PostCheckFinding,
): string | null {
  if (currentDraft !== checkedDraft) return null;
  if (typeof finding.replacement !== 'string') return null;
  if (!finding.replacement || finding.replacement === currentDraft || finding.replacement.length > MAX_CHECK_TEXT) {
    return null;
  }
  return finding.replacement;
}

function computeHistoryExposure(posts: CheckPost[], nowIso: string) {
  const readable = posts.map(normalizePost).filter(post => readableContent(post.content).textKind !== 'unavailable');
  const evaluations = readable.map(post => {
    const observedAt = post.sampledAt || nowIso;
    const refs: CheckReference[] = readable.map(row => ({
      postId: row.postId,
      views: row.views,
      hasMedia: row.content.hasMedia === true,
      isReply: row.content.isReply === true,
      sampledAt: row.sampledAt,
    }));
    return { post, result: exposureAssessment(post, refs, observedAt) };
  });
  const counts = { low: 0, high: 0, normal: 0, insufficient: 0 };
  const anomalies: HistoryExposureFinding[] = [];
  for (const { post, result } of evaluations) {
    counts[result.status as keyof typeof counts] = (counts[result.status as keyof typeof counts] ?? 0) + 1;
    if ((result.status === 'low' || result.status === 'high') &&
        typeof result.views === 'number' && typeof result.medianViews === 'number') {
      anomalies.push({
        postId: post.postId,
        ...(post.url ? { postUrl: post.url } : {}),
        views: result.views,
        medianViews: result.medianViews,
        comparableCount: result.comparableCount,
        status: result.status,
        observedAt: result.observedAt ?? nowIso,
        summary: result.summary,
      });
    }
  }
  anomalies.sort((first, second) => {
    const firstRatio = first.views / Math.max(1, first.medianViews);
    const secondRatio = second.views / Math.max(1, second.medianViews);
    return first.status === 'low'
      ? firstRatio - secondRatio
      : secondRatio - firstRatio;
  });
  const status = counts.low + counts.high > 0
    ? 'anomaly'
    : counts.normal > 0
      ? 'normal'
      : 'insufficient';
  return {
    status: status as 'insufficient' | 'normal' | 'anomaly',
    summary: `可比较 ${counts.low + counts.high + counts.normal} 条；低于同类 ${counts.low} 条，高于同类 ${counts.high} 条，样本不足 ${counts.insufficient} 条。`,
    observedAt: nowIso,
    sampleSize: readable.length,
    comparableCount: counts.low + counts.high + counts.normal,
    ...counts,
    anomalies: anomalies.slice(0, MAX_HISTORY_ANOMALIES),
  };
}

export function buildHistoryCheckReport(input: HistoryBuildInput): HistoryCheckReport {
  const now = input.checkedAt ? parseTime(input.checkedAt) ?? Date.now() : Date.now();
  const checkedAt = new Date(now).toISOString();
  const target = clampCount(input.target, 1, 500, 100);
  const posts = input.posts.map(normalizePost).slice(0, target);
  const kinds = posts.map(post => readableContent(post.content).textKind);
  const full = kinds.filter(kind => kind === 'full').length;
  const excerpt = kinds.filter(kind => kind === 'excerpt').length;
  const unavailable = kinds.filter(kind => kind === 'unavailable').length;
  const checked = full + excerpt;
  const failed = Math.max(0, input.requestErrors ?? 0);
  const complete = input.complete === true && posts.length >= target;
  const stats: HistoryCheckStats = {
    target,
    read: posts.length,
    checked,
    full,
    excerpt,
    unavailable,
    skipped: Math.max(0, input.skipped ?? 0),
    failed,
    remaining: Math.max(0, target - posts.length),
  };

  const allFindings: PostCheckFinding[] = [];
  const references: CheckReference[] = [];
  for (const post of posts) {
    const { text, textKind } = readableContent(post.content);
    if (textKind !== 'unavailable') {
      allFindings.push(...collectFindings(post, text, references));
      references.push({
        postId: post.postId,
        text,
        textKind,
        views: post.views,
        hasMedia: post.content.hasMedia === true,
        isReply: post.content.isReply === true,
        sampledAt: post.sampledAt,
      });
    }
  }
  allFindings.sort((first, second) =>
    levelRank[first.level] - levelRank[second.level] ||
    categoryOrder[first.category] - categoryOrder[second.category] ||
    String(second.postId ?? '').localeCompare(String(first.postId ?? '')),
  );
  const findingsTruncated = allFindings.length > MAX_HISTORY_FINDINGS;
  const findings = allFindings.slice(0, MAX_HISTORY_FINDINGS);
  const contentFindings = allFindings.filter(item => item.category !== 'platform');
  const findingCounts: Record<RiskLevel, number> = { high: 0, medium: 0, low: 0, info: 0 };
  for (const item of contentFindings) findingCounts[item.level]++;
  const findingCategories = [...new Set(contentFindings.map(item => item.category))];

  const notices = [...new Set(posts.flatMap(post => post.officialNotices ?? []))].slice(0, 20);
  const official: OfficialCheck = notices.length
    ? {
        status: 'notice',
        notices,
        summary: `在已读取的 ${posts.length} 条中记录到 ${notices.length} 条 X 官方提示。`,
        url: PLATFORM_RULES_URL,
      }
    : posts.length
      ? {
          status: checked > 0 ? 'none' : 'unavailable',
          notices: [],
          summary: `在已读取的 ${posts.length} 条中未发现 X 官方提示${unavailable ? `；${unavailable} 条无法读取，未能检查` : '；未发现不等于没有处罚'}。`,
          url: PLATFORM_RULES_URL,
        }
      : {
          status: 'unavailable',
          notices: [],
          summary: '未读取到历史帖，未能检查 X 官方提示。',
          url: PLATFORM_RULES_URL,
        };

  const exposure = computeHistoryExposure(posts, checkedAt);
  const scopeLabel = `全文 ${full} · 仅可读片段 ${excerpt} · 不可读 ${unavailable}`;
  const base = posts.length
    ? contentFindings.length
      ? `目标 ${target} 条，已读 ${posts.length} 条，已检 ${checked} 条，发现 ${contentFindings.length} 项需核对的内容风险`
      : `目标 ${target} 条，已读 ${posts.length} 条，已检 ${checked} 条，本次已检查范围内未发现明显风险`
    : `目标 ${target} 条，尚未读取到历史帖`;
  const missingNote = stats.remaining > 0
    ? `未取得 ${stats.remaining} 条，不能视为全部通过。`
    : '';
  const incompleteNote = input.stopped
    ? `已停止，保留本次已完成的 ${posts.length} 条（目标 ${target} 条未完成）。`
    : !complete
      ? `本次未完成${input.incompleteReason ? `（${clip(input.incompleteReason, 80)}）` : ''}。`
      : '';
  const summary = `${incompleteNote ? incompleteNote + ' ' : ''}${base}${excerpt ? '（含仅检查可读片段）' : ''}${missingNote ? `；${missingNote}` : ''}`.replace(/。+$/, '。');
  return {
    version: 1,
    rulesVersion: POST_CHECK_RULES_VERSION,
    path: 'history',
    checkedAt,
    account: input.account,
    rangeLabel: input.rangeLabel,
    stats,
    complete,
    stopped: input.stopped,
    ...(input.incompleteReason ? { incompleteReason: input.incompleteReason } : {}),
    findings,
    findingsTruncated,
    findingCounts,
    findingCategories,
    official,
    exposure,
    summary,
    scopeLabel,
    notes: [
      '历史检测只读取 X 当前可见的历史帖；未返回或无法读取的帖子不会记为通过。',
      excerpt ? '含摘要或截断片段时只检查可读部分，不按全文通过。' : '',
      '图片和视频只检查已提供的媒体说明，不检查画面本身。',
      '曝光表现独立于内容风险，仅为本次同批样本的单次观测，不代表平台处罚结论。',
      '本地规则仅作辅助，未命中不代表内容一定合规。',
      X_ALGORITHM_NOTE,
    ].filter(Boolean),
  };
}

export function compactCheckReport(
  report: PostCheckReport | HistoryCheckReport,
  account: string,
): CompactCheckReport {
  const counts: Record<RiskLevel, number> = { high: 0, medium: 0, low: 0, info: 0 };
  const riskFindings = report.findings.filter(item => item.category !== 'platform');
  for (const item of riskFindings) counts[item.level]++;
  const categories = [...new Set(riskFindings.map(item => item.category))];
  if (report.path === 'history') {
    const history = report as HistoryCheckReport;
    return {
      id: `history:${account}:${history.checkedAt}`,
      at: history.checkedAt,
      path: 'history',
      rulesVersion: history.rulesVersion,
      summary: clip(history.summary, 300),
      scopeLabel: clip(history.scopeLabel, 160),
      counts: history.findingCounts ? { ...history.findingCounts } : counts,
      categories: history.findingCategories ? [...history.findingCategories] : categories,
      officialStatus: history.official.status,
      exposureStatus: history.exposure.status,
      complete: history.complete,
      ...(history.stopped ? { stopped: true } : {}),
      ...(history.findingsTruncated ? { findingsTruncated: true } : {}),
      stats: { ...history.stats },
    };
  }
  const link = report as PostCheckReport;
  const base = {
    id: `link:${link.target?.postId ?? 'unknown'}:${link.checkedAt}`,
    at: link.checkedAt,
    path: 'link' as const,
    rulesVersion: link.rulesVersion,
    summary: clip(link.summary, 300),
    scopeLabel: link.scope.checkedLabel,
    counts,
    categories,
    officialStatus: link.official.status,
    exposureStatus: link.exposure.status,
    complete: true,
  };
  return {
    ...base,
    ...(link.target?.postId ? { postId: link.target.postId } : {}),
    ...(link.target?.authorHandle ? { authorHandle: link.target.authorHandle } : {}),
    ...(link.target?.url ? { postUrl: link.target.url } : {}),
  };
}

function validStats(raw: unknown): HistoryCheckStats | null {
  const value = object(raw);
  if (!value) return null;
  const keys = ['target', 'read', 'checked', 'full', 'excerpt', 'unavailable', 'skipped', 'failed', 'remaining'] as const;
  const stats = {} as Record<(typeof keys)[number], number>;
  for (const key of keys) {
    const n = value[key];
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return null;
    stats[key] = n;
  }
  if (stats.checked !== stats.full + stats.excerpt) return null;
  if (stats.full + stats.excerpt + stats.unavailable !== stats.read) return null;
  if (stats.read > stats.target) return null;
  if (stats.remaining > stats.target) return null;
  if (stats.remaining !== Math.max(0, stats.target - stats.read)) return null;
  return stats;
}

export function validCompactCheckReport(raw: unknown): CompactCheckReport | null {
  const value = object(raw);
  if (!value) return null;
  const at = str(value.at, 80);
  const path = value.path === 'link' || value.path === 'history' ? value.path : null;
  if (!path || !at || !Number.isFinite(Date.parse(at))) return null;
  const id = str(value.id, 200);
  const rulesVersion = str(value.rulesVersion, 64);
  const summary = str(value.summary, 320);
  const scopeLabel = str(value.scopeLabel, 160);
  if (!id || !rulesVersion || !summary || !scopeLabel) return null;
  const countsRaw = object(value.counts);
  if (!countsRaw) return null;
  const counts: Record<RiskLevel, number> = { high: 0, medium: 0, low: 0, info: 0 };
  for (const level of Object.keys(counts) as RiskLevel[]) {
    const n = countsRaw[level];
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) return null;
    counts[level] = n;
  }
  const validCategories = new Set<RiskCategory>([
    'spam', 'traffic', 'regulated', 'sensitive', 'hostile', 'misinfo', 'copyright', 'platform', 'exposure',
  ]);
  const categoryList = Array.isArray(value.categories)
    ? [...new Set(value.categories.filter((item): item is RiskCategory =>
        typeof item === 'string' && validCategories.has(item as RiskCategory)))].slice(0, 8)
    : [];
  const officialStatus = value.officialStatus === 'notice' || value.officialStatus === 'none' ||
    value.officialStatus === 'unavailable'
    ? value.officialStatus
    : null;
  const exposureStatus = str(value.exposureStatus, 32);
  if (!officialStatus || !exposureStatus || typeof value.complete !== 'boolean') return null;
  const base: CompactCheckReport = {
    id,
    at: new Date(Date.parse(at)).toISOString(),
    path,
    rulesVersion,
    summary,
    scopeLabel,
    counts,
    categories: categoryList,
    officialStatus,
    exposureStatus,
    complete: value.complete,
  };
  for (const key of ['postId', 'authorHandle', 'postUrl'] as const) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== 'string' || value[key]!.length > (key === 'postUrl' ? 2048 : 64)) return null;
    base[key] = value[key] as string;
  }
  if (value.stopped === true) base.stopped = true;
  if (value.findingsTruncated !== undefined) {
    if (typeof value.findingsTruncated !== 'boolean') return null;
    base.findingsTruncated = value.findingsTruncated;
  }
  if (path === 'history') {
    const stats = validStats(value.stats);
    if (!stats) return null;
    if (value.complete && (stats.remaining > 0 || value.stopped === true)) return null;
    base.stats = stats;
  }
  return base;
}

export function mergeCompactCheckReports(
  incoming: CompactCheckReport[],
  existing: CompactCheckReport[] = [],
): CompactCheckReport[] {
  const byId = new Map<string, CompactCheckReport>();
  for (const item of [...existing, ...incoming]) byId.set(item.id, item);
  return [...byId.values()]
    .sort((first, second) => second.at.localeCompare(first.at))
    .slice(0, POST_CHECK_REPORT_LIMIT);
}

export function pruneCompactCheckReports(
  value: unknown,
  now: number = Date.now(),
): CompactCheckReport[] {
  if (!Array.isArray(value)) return [];
  const cutoff = now - POST_CHECK_REPORT_DAYS * 86_400_000;
  const valid = value
    .map(validCompactCheckReport)
    .filter((item): item is CompactCheckReport => !!item && Date.parse(item.at) >= cutoff);
  return mergeCompactCheckReports(valid, []);
}

export function draftHasHighRisk(report: PostCheckReport): boolean {
  return report.findings.some(item => item.category !== 'platform' && item.level === 'high');
}

export function highestRiskLevel(report: PostCheckReport | HistoryCheckReport): RiskLevel | null {
  let level: RiskLevel | null = null;
  for (const item of report.findings) {
    if (item.category === 'platform') continue;
    if (!level || levelRank[item.level] < levelRank[level]) level = item.level;
  }
  return level;
}

export function riskCategoryLabel(category: RiskCategory): string {
  switch (category) {
    case 'spam': return '垃圾信息';
    case 'traffic': return '恶意引流';
    case 'regulated': return '受管制商品/赌博';
    case 'sensitive': return '敏感内容';
    case 'hostile': return '攻击性内容';
    case 'misinfo': return '待核实事实';
    case 'copyright': return '版权风险';
    case 'platform': return '平台提示';
    case 'exposure': return '曝光表现';
  }
}

export function riskLevelLabel(level: RiskLevel): string {
  switch (level) {
    case 'high': return '高';
    case 'medium': return '中';
    case 'low': return '低';
    case 'info': return '提示';
  }
}

export function checkFindingLines(report: PostCheckReport | HistoryCheckReport): string[] {
  return report.findings.map(item =>
    [riskCategoryLabel(item.category), riskLevelLabel(item.level), item.quote, item.reason, item.suggestion].join(' | '),
  );
}
