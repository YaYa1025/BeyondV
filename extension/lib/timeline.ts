import { domObservation, metricFromLabels, parseCompactNumber } from './parse.ts';
import { badge } from './badge.ts';
import { profilePhoto } from './followers.ts';
import { askReader } from './reader-channel.ts';
import { TWEET_TEXT_LIMIT } from './tweet-content.ts';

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

async function pageCounts(post: Post, group?: Element): Promise<Counts & {authorId?: string}> {
  const counts: Counts & {authorId?: string} = {views:null,followers:null};
  const like=[...post.article.querySelectorAll('[data-engagement-action="like"],[data-testid="like"],[data-testid="unlike"]')].find(el=>own(post.article,el));
  for (const node of [group,post.article,like]) {
    if (!node) continue;
    const parsed = await askReader<{id?:unknown;name?:unknown;userId?:unknown;parentId?:unknown;views?:unknown;followers?:unknown}>(
      'read-counts', 'counts', node, {}, 1700,
    );
    if (parsed?.id!==post.postId || typeof parsed.name!=='string' ||
        parsed.name.toLowerCase()!==post.username.toLowerCase()) continue;
    if(typeof parsed.parentId==='string' && /^\d{1,20}$/.test(parsed.parentId) && parsed.parentId!==post.postId)
      counts.parentId??=parsed.parentId;
    if(typeof parsed.userId==='string' && /^[1-9]\d{0,19}$/.test(parsed.userId))
      counts.authorId??=parsed.userId;
    counts.views ??= numeric(parsed.views);
    counts.followers ??= numeric(parsed.followers);
    if (counts.views!==null && counts.followers!==null) break;
  }
  return counts;
}

function visibleViews(article: Element, postId: string) {
  for (const node of article.querySelectorAll('a[href*="/analytics"], [data-engagement-action="generic"] button, [data-engagement-action="views"] button, button[data-engagement-action="views"]')) {
    if (!own(article,node)) continue;
    if (node instanceof HTMLAnchorElement) {
      if (node.origin!==location.origin || !node.pathname.endsWith('/status/'+postId+'/analytics')) continue;
    } else if (!/view|查看|观看|浏览|觀看|瀏覽|表示回数/i.test(node.getAttribute('aria-label') ?? '')) continue;
    const count = (node.querySelector('.x-animated-count-visual') ?? node).textContent?.trim();
    if (count && /^\d[\d,]*(?:\.\d+)?\s*[KMB万亿億]?$/i.test(count)) return parseCompactNumber(count);
  }
  return null;
}

export async function readPost(post: Post, page: string, sampledAt: string) {
  const {article,username,postId,createdAt,author} = post;
  const group = [...article.querySelectorAll('[role="group"]')].find(el=>own(article,el));
  const labels = [...article.querySelectorAll('[aria-label]')]
    .filter(el=>own(article,el))
    .flatMap(el=>(el.getAttribute('aria-label') ?? '').split(/,\s+|[，、]/));
  const counts = await pageCounts(post,group);
  const views = counts.views ?? metricFromLabels(labels,'views') ?? visibleViews(article,postId);
  if (views===null) return null;
  const row = domObservation({username,postId,views,createdAt,verified:false,
    likes:metricFromLabels(labels,'likes'),replies:metricFromLabels(labels,'replies'),
    retweets:metricFromLabels(labels,'reposts')},page,sampledAt);
  if(counts.parentId){row.parentId=counts.parentId;row.isReply=true;}
  row.authorId = counts.authorId ?? username.toLowerCase();
  const text=[...article.querySelectorAll('[data-testid=tweetText],[data-slot=tweet-text]')].find(el=>
    el.closest(postSelector)===article && !el.closest('[data-testid=quoteTweet],[data-slot=embedded-tweet-frame]'));
  if(text) {
    const raw=text.textContent?.trim() ?? '';
    if(raw) {
      row.text=raw.slice(0,TWEET_TEXT_LIMIT);
      row.textKind='excerpt';
      row.excerpt=row.text.slice(0,180);
    }
    const links=[...text.querySelectorAll<HTMLAnchorElement>('a[href^="http"]')]
      .map(a=>a.href)
      .filter(href=>{
        try {
          const host=new URL(href).hostname;
          return host && host!==location.hostname && host!=='x.com' && host!=='twitter.com' &&
            host!=='www.x.com' && host!=='www.twitter.com';
        } catch { return false; }
      });
    if(links.length) row.links=[...new Set(links)].slice(0,20);
  }
  const media=[...article.querySelectorAll('[data-testid=tweetPhoto],video,[data-testid=videoPlayer],img[alt]')]
    .filter(el=>own(article,el) &&
      !el.closest('[data-testid=User-Name], a[href="/'+username+'" i]'));
  if(media.length) {
    row.hasMedia=true;
    const alt=[...new Set(media.map(el=>
      (el.getAttribute('alt') || el.getAttribute('aria-label') || '').trim()
    ).filter(Boolean))].slice(0,20);
    if(alt.length) row.mediaAlt=alt;
  }
  const photo=profilePhoto([...article.querySelectorAll<HTMLAnchorElement>('a[href]:has(img)')].filter(a=>
    own(article,a) && a.origin===location.origin &&
    a.pathname.replace(/\/$/,'').toLowerCase()==='/'+username.toLowerCase()));
  if(photo) row.avatar=photo;
  row.verifiedType = badge(author);
  row.seenAt = sampledAt;
  return {row,followers:counts.followers};
}
