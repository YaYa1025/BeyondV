import { domObservation, metricFromLabels, parseCompactNumber } from './parse';
import { badge } from './badge';
import { profilePhoto } from './followers';

export const postSelector = 'article:not([data-testid="twitterArticleReadView"]), [data-testid="tweet"], div[role="article"]';
const quoteSelector = 'div[role="link"], [data-testid="quoteTweet"], [data-slot="embedded-tweet-frame"]';

function excluded(root: Element, el: Element) {
  const card = el.closest(quoteSelector+', [data-testid="tweetText"], [data-testid="card.wrapper"], [data-testid="birdwatch-pivot"]');
  return card && card !== root && root.contains(card);
}

function own(root: Element, el: Element) {
  return el.closest(postSelector)===root && !excluded(root,el);
}

function timestamp(postId: string) {
  // X Snowflake IDs store milliseconds since the platform epoch in their high bits.
  if (!/^\d{16,20}$/.test(postId)) return null;
  const ms = Number(BigInt(postId)>>22n) + 1288834974657;
  return ms<=Date.now() ? new Date(ms).toISOString() : null;
}

export function locatePost(root: Element) {
  const links = root.querySelectorAll<HTMLAnchorElement>('a[href*="/status/"]');
  for (const link of links) {
    if (link.origin!==location.origin || excluded(root,link)) continue;
    const match = link.pathname.match(/^\/(\w{1,15})\/status\/(\d{1,20})\/?$/);
    if (!match) continue;
    const time = link.querySelector<HTMLTimeElement>('time[datetime]');
    // Without a time element, only accept a permalink in the post's own author line.
    if (!time && !link.closest('.x-middot-group, [data-testid="User-Name"]')) continue;
    const article = link.closest(postSelector) ?? root;
    const [,username,postId] = match as [string,string,string];
    const createdAt = time && Number.isFinite(Date.parse(time.dateTime))
      ? new Date(time.dateTime).toISOString() : timestamp(postId);
    if (!createdAt) continue;
    const author = [...article.querySelectorAll('.x-middot-group, [data-testid="User-Name"]')]
      .find(el=>own(article,el) && [...el.querySelectorAll<HTMLAnchorElement>('a[href]')]
        .some(a=>a.origin===location.origin && a.pathname.replace(/\/$/,'').toLowerCase()==='/'+username.toLowerCase()));
    if (!time && (!author || !author.contains(link))) continue;
    return {article,postId,username,createdAt,author};
  }
}

type Post = NonNullable<ReturnType<typeof locatePost>>;
type Counts = {parentId?:string;views:number|null;followers:number|null};

function numeric(value: unknown) {
  return typeof value==='number' && Number.isSafeInteger(value) && value>=0 ? value : null;
}

function pageCounts(post: Post, group?: Element): Counts {
  const counts: Counts = {views:null,followers:null};
  function receive(event: Event) {
    const data = (event as CustomEvent).detail;
    if (typeof data!=='string' || data.length>256) return;
    let parsed;
    try { parsed = JSON.parse(data); } catch { return; }
    if (parsed?.id!==post.postId || typeof parsed.name!=='string' ||
        parsed.name.toLowerCase()!==post.username.toLowerCase()) return;
    if(typeof parsed.parentId==='string' && /^\d{1,20}$/.test(parsed.parentId) && parsed.parentId!==post.postId)
      counts.parentId=parsed.parentId;
    counts.views ??= numeric(parsed.views);
    counts.followers ??= numeric(parsed.followers);
  }
  for (const node of [group,post.article]) {
    if (!node) continue;
    node.addEventListener('beyondv:counts',receive);
    try { node.dispatchEvent(new Event('beyondv:read-counts')); }
    finally { node.removeEventListener('beyondv:counts',receive); }
    if (counts.views!==null && counts.followers!==null) break;
  }
  return counts;
}

function visibleViews(article: Element, postId: string) {
  for (const node of article.querySelectorAll('a[href*="/analytics"], [data-engagement-action="generic"] button')) {
    if (!own(article,node)) continue;
    if (node instanceof HTMLAnchorElement) {
      if (node.origin!==location.origin || !node.pathname.endsWith('/status/'+postId+'/analytics')) continue;
    } else if (!/view|查看|观看|浏览|觀看|瀏覽|表示回数/i.test(node.getAttribute('aria-label') ?? '')) continue;
    const count = (node.querySelector('.x-animated-count-visual') ?? node).textContent?.trim();
    if (count && /^\d[\d,]*(?:\.\d+)?\s*[KMB万亿億]?$/i.test(count)) return parseCompactNumber(count);
  }
  return null;
}

export function readPost(post: Post, page: string, sampledAt: string) {
  const {article,username,postId,createdAt,author} = post;
  const group = [...article.querySelectorAll('[role="group"]')].find(el=>own(article,el));
  const labels = [...article.querySelectorAll('[aria-label]')]
    .filter(el=>own(article,el))
    .flatMap(el=>(el.getAttribute('aria-label') ?? '').split(/,\s+|[，、]/));
  const counts = pageCounts(post,group);
  const views = counts.views ?? metricFromLabels(labels,'views') ?? visibleViews(article,postId);
  if (views===null) return null;
  const row = domObservation({username,postId,views,createdAt,verified:false,
    likes:metricFromLabels(labels,'likes'),replies:metricFromLabels(labels,'replies'),
    retweets:metricFromLabels(labels,'reposts')},page,sampledAt);
  if(counts.parentId) row.parentId=counts.parentId;
  row.authorId = username.toLowerCase();
  const photo=profilePhoto([...article.querySelectorAll<HTMLAnchorElement>('a[href]:has(img)')].filter(a=>
    own(article,a) && a.origin===location.origin && a.pathname.replace(/\/$/,'').toLowerCase()==='/'+row.authorId));
  if(photo) row.avatar=photo;
  row.verifiedType = badge(author);
  row.seenAt = sampledAt;
  return {row,followers:counts.followers};
}
