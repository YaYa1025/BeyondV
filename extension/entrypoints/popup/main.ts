import {
  historyFrom,classifyRelations,summaryFromSnapshot,summariesFrom,
  validMutualBaseline,validMutualIds,legacyMutualIds,
  type Snapshot,type Member,type Classification,type ScanSummary,type AbnormalMember,type MutualBaseline,
} from '../../lib/relations';
import {topPage} from '../../lib/access';
import {supportsSessionStorage, supportsSidePanel} from '../../lib/browser-support';
import {localize,translate,translateBackupError} from './locale';
import {command,displayView,filtersView,rulesView,scopeView,esc} from './controls';
import {preferences,matches,problems,english} from '../../lib/preferences';
import {interval} from '../../lib/metrics';
import { officialAvatar, type Person } from '../../lib/followers';
import './style.css';
import './home.css';
import './pages.css';
import {drawing} from './home-art';
import '../../lib/chips.css';
import { today,metaMap,metaFor,type MetaMap,type MetaPatch } from '../../lib/records';
import {
  enrich,
  scoreAll, omitMultiplier,
  rank,
  classify,
  compare,
  coverage,
  weightsFor, medianViews,
  defaultThresholds,
  formatNumber,
  fixed,
  type Row,
  type Mode,
  type RankKind,
  type Thresholds,
  type Observation,
} from '../../lib/metrics';
import {
  accountValuation,
  funStats,
  mountainSeries,
  relationTree,
  timelineEventLabel,
  timelineFrom,
  type TimelineScan,
} from '../../lib/analytics';
import {
  csvCell,
  interactionCircle,
  interactionStoreFrom,
  type InteractionCircle,
  type InteractionNode,
} from '../../lib/interactions';
import {
  FEEDSIEVE_CACHE,
  creatorName,
  fetchCreators,
  fetchGlobalHot,
  formatMultipleText,
  packCache,
  parseCreators,
  parseGlobalHot,
  unpackCache,
  type CreatorLeaderboard,
  type FeedsieveCache,
  type GlobalHotBoards,
  type GlobalHotPost,
  type HottestCreator,
} from '../../lib/feedsieve';
import {
  exportBeyondVBackup,
} from '../../lib/backup';
import {
  DRAFT_CHECK_DELAY_MS,
  PLATFORM_RULES_URL,
  checkDraft,
  draftHasHighRisk,
  parsePostUrl,
  pruneCompactCheckReports,
  replacementForDraft,
  riskCategoryLabel,
  riskLevelLabel,
  type CheckProgress,
  type CompactCheckReport,
  type HistoryCheckReport,
  type PostCheckFinding,
  type PostCheckReport,
} from '../../lib/post-check.ts';

type Tab = 'home' | 'people' | 'context' | 'rank' | 'analysis' | 'check' | 'compare' | 'settings';

const stored = await browser.storage.local.get(null);
let storageSnapshot:Record<string,unknown>={...stored};
let paused = Boolean(stored.paused);
const cachedHot=unpackCache(stored[FEEDSIEVE_CACHE.hot],parseGlobalHot);
const cachedCreators=unpackCache(stored[FEEDSIEVE_CACHE.creators],parseCreators);
let account = '';
let viewerAccountId = '';
let interactionData:InteractionCircle={totalEvents:0,users:0,inbound:0,outbound:0,reply:0,quote:0,mention:0,repost:0,nodes:[]};
let interactionStoreAt=0;
let interactionError='';
let interactionComplete=false;
let interactionEvents:unknown[]=[];
let statusLine = '';
let backupMessage='';
let backupError=false;
let backupBusy=false;
let revision = 0;
const settings=preferences(stored.settings);
function postsFrom(value:unknown):Observation[]{
  return Array.isArray(value)?value.filter(p=>typeof p?.verifiedType==='string'&&Object.hasOwn(badgeNames,p.verifiedType)&&typeof p.sampledAt==='string'&&typeof p?.postId==='string'&&/^[0-9]{1,20}$/.test(p.postId)&&typeof p.username==='string'&&/^[a-zA-Z0-9_]{1,15}$/.test(p.username)):[];
}
function peopleFrom(value:unknown):Person[]{
  return Array.isArray(value)?value.filter(p=>typeof p?.handle==='string'&&/^[a-z0-9_]{1,15}$/.test(p.handle)&&typeof p.name==='string'):[];
}

const app = document.querySelector<HTMLDivElement>('#app')!;
let captured: Observation[] = [];

let tab: Tab = 'home';
let ownerName='',ownerAvatar='';
type Board=RankKind|'hot';
let kind: Board = 'hot';
let expanded: string | null = null;
type RankSource='local'|'hot'|'creators';
type GlobalBoard='posts'|'day';
type CreatorSort='median'|'breakout'|'outlier'|'save';
let rankSource:RankSource='local';
let globalBoard:GlobalBoard='posts';
let creatorSort:CreatorSort='median';
let hotCache:FeedsieveCache<GlobalHotBoards>|null=null;
let creatorCache:FeedsieveCache<CreatorLeaderboard>|null=null;
let hotLoading=false;
let creatorLoading=false;
let hotError='';
let creatorError='';
let hotInFlight:Promise<void>|null=null;
let creatorInFlight:Promise<void>|null=null;
if(cachedHot) hotCache={cachedAt:cachedHot.cachedAt,data:cachedHot.data};
if(cachedCreators) creatorCache={cachedAt:cachedCreators.cachedAt,data:cachedCreators.data};
type AnalysisKind='circle'|'tree'|'valuation'|'fun'|'changes'|'timeline';
let analysisKind:AnalysisKind='circle';
let timelineData:TimelineScan[]=[];
let timelineLimit=80;

type CheckMode='link'|'history'|'draft'|'log';
type CheckFinal=
  | {ok:true;kind:'post';account:string;saved?:boolean;report:PostCheckReport;truncated:boolean;notice?:string}
  | {ok:true;kind:'history';account:string;saved?:boolean;report:HistoryCheckReport;stopped:boolean}
  | {ok:false;kind:'post'|'history';account:string;status:string;error:string};
type CheckSnapshot={
  id?:number;
  busy:boolean;stopping:boolean;kind:'post'|'history';account:string;
  progress:CheckProgress|null;message:string;result?:CheckFinal;
};
let checkMode:CheckMode='link';
let checkReports:CompactCheckReport[]=[];
let linkInput='';
let linkReport:PostCheckReport|null=null;
let linkNotice='';
let linkError='';
let linkBusy=false;
let linkJob:CheckSnapshot|null=null;
let linkToken=0;
let linkPollTimer=0;
let historyTarget:'20'|'100'|'500'|'custom'='100';
let historyCustomCount='';
let historyRange:'7'|'30'|'90'|'custom'='30';
let historyStartDate='';
let historyTo='';
let historyJob:CheckSnapshot|null=null;
let historyError='';
let historyToken=0;
let historyPollTimer=0;
let linkAppliedJobId=0;
let historyAppliedJobId=0;
let checkResumeBusy=false;
const draftState:{
  text:string;checkedText:string;report:PostCheckReport|null;timer:number;token:number;
}={text:'',checkedText:'',report:null,timer:0,token:0};

const modeNames: Record<Mode, string> = {
  early: '提前发现',
  validated: '已验证表现',
  lowFan: '低粉高流量',
};

const modeDesc: Record<Mode, string> = {
  early: '侧重速度与新鲜度，适合找刚起量的帖子。',
  validated: '侧重已取得的表现，历史项权重最高，V0.1 暂不启用历史基线。',
  lowFan: '侧重粉丝少但倍数高，适合研究小账号。',
};

const kindNames: Record<Board, string> = {
  hot: '热帖',
  growth: '最近增长',
  views: '总浏览量',
  multiplier: '流量倍数',
  potential: '潜力分',
};

const badgeNames: Record<Observation['verifiedType'], string> = {
  blue: '蓝 V',
  business: '金 V',
  government: '灰 V',
  none: '无标记',
  unknown: '未知',
};

const labelClass: Record<string, string> = {
  低粉爆款: 'hot',
  正在爆发: 'grow',
  早期潜力: 'early',
  超级爆款: 'mega',
};

function label(text:string){return english(settings)?translate(text):text;}
function followLabel(text:
  '关注'|'回关'|'核实回关'|'已关注'|'已回关'|'确认中'|'取关'|'已取关'|'未确认取关'){
  return english(settings)
    ?({
      关注:'Follow',回关:'Follow back',核实回关:'Verify & follow',
      已关注:'Followed',已回关:'Followed back',确认中:'Confirming…',
      取关:'Unfollow',已取关:'Unfollowed',未确认取关:'Unfollow not confirmed',
    })[text]
    :text;
}
function save(): void {
  void browser.storage.local.set({settings}).catch(()=>window.alert(label('设置保存失败，请检查本地空间。')));
}

let rankFallback=false;
let depthChosen=false;
function feed(): Observation[] {
  return today(captured,Date.now(),rankFallback?'loaded':settings.depth,settings.source);
}

function raw() {
  return scoreAll(enrich(feed()),settings.mode,settings.weights);
}
function rows() {
  return raw().filter(r=>!settings.filtered||matches(r,settings));
}

function history(postId: string): Observation[] {
  return feed()
    .filter(o => o.postId === postId && !o.duplicateRender)
    .sort((a, b) => a.sampledAt.localeCompare(b.sampledAt));
}

function clock(iso: string): string {
  return new Date(iso).toLocaleTimeString('zh-CN', {hour12:false});
}

function reason(r: Row): string {
  const labels = classify(r, settings);
  const v = r.post;
  const age = r.s.ageHours === null ? '—' : String(Math.round(r.s.ageHours * 60));
  if (r.hasGrowth && (kind==='growth'||labels.includes('正在爆发'))) {
    const h = history(v.postId);
    if (h.length >= 2) {
      const i = h[h.length - 2]!;
      return `${clock(i.sampledAt)} ${formatNumber(i.views)} → ${clock(v.sampledAt)} ${formatNumber(v.views)}，新增 ${formatNumber(v.views - i.views)}，折合 ${formatNumber(r.speed)} 次/时。`;
    }
  }
  if (labels.includes('早期潜力')) {
    return `发帖 ${age} 分钟，发布以来均速 ${formatNumber(r.s.avgSpeed)} 次/时；暂无近期有效增长。`;
  }
  if (labels.includes('低粉爆款')) {
    return `粉丝 ${formatNumber(v.followers)} · 倍数 ${fixed(r.s.multiplier, 1)} · 发帖 ${age} 分钟 · 浏览 ${formatNumber(v.views)}。`;
  }
  if (labels.includes('超级爆款')) {
    return `累计浏览 ${formatNumber(v.views)}，超过 ${formatNumber(settings.megaViews)}。`;
  }
  return `当前排序依据：${kindNames[kind]}。未命中标签门槛。`;
}

function seenReplies(id:string) {
  return new Set(today(captured).filter(o=>o.parentId===id).map(o=>o.postId)).size;
}
function card(r: Row, index: number): string {
  const v = r.post;
  const labels = settings.tags?classify(r, settings):[];
  const chips = labels.length
    ? labels.map(l => `<span class="chip ${labelClass[l] ?? ''}">${esc(l)}</span>`).join('')
    : settings.tags?'<span class="chip muted">未达标签门槛</span>':'';
  const age = r.s.ageHours === null ? '—' : `${Math.round(r.s.ageHours * 60)} 分`;
  const h = expanded===v.postId ? history(v.postId) : [];
  const span=h.length>1?interval(h[h.length-2]!,v):null;
  const detail = expanded === v.postId
    ? `<div class="detail">
        <div><span>采样时间</span><b>${h.map(x => clock(x.sampledAt)).join(' → ') || '—'}</b></div>
        <div><span>看见时间</span><b>${v.seenAt ? clock(v.seenAt) : '—'}</b></div>
        <div><span>页面来源</span><b>${esc(v.source)}</b></div>
        <div><span>有效观测</span><b>${r.observations} 次</b></div>
        <div><span>区间新增</span><b>${span?.reason==='rollback'?'计数回退':span?.reason?'时间无效':span?formatNumber(span.gain)+' / '+fixed(span.hours*60,1)+' 分':'—'}</b></div>
        <div><span>回复总数</span><b>${formatNumber(v.replies)}</b></div>
        <div><span>已读直接回复</span><b>${seenReplies(v.postId)}</b></div>
        <small>${problems(r,english(settings))}</small>
        <div><span>数据状态</span><b>${v.followers === null ? '粉丝未知，倍数不计算' : '粉丝 ' + formatNumber(v.followers)}</b></div>
      </div>`
    : '';
  if(tab==='rank' && !detail){
    const value=kind==='growth'?formatNumber(r.hasGrowth?r.speed:r.s.avgSpeed)+'/时':kind==='multiplier'?fixed(r.s.multiplier,1)+'×':kind==='potential'?fixed(r.score,1):formatNumber(v.views);
    return `<article class="rankrow">
      <button class="who" data-post="${esc(v.postId)}" aria-expanded="false"><strong>${index+1}</strong>${face(v.username,v.avatar)}
      <span class="identity"><b>@${esc(v.username)}</b><small>${label(badgeNames[v.verifiedType])} · ${clock(v.createdAt)} ${label('发布')}</small></span>
      <span class="result">${value}<small>${kind==='views'||kind==='hot'?kindNames.views:formatNumber(v.views)+' 浏览'}</small></span></button>
      <a class="pid" href="https://x.com/${esc(v.username)}/status/${esc(v.postId)}" target="_blank" rel="noreferrer" aria-label="原帖 #${esc(v.postId)}">↗</a>
      <a class="excerpt" href="https://x.com/${esc(v.username)}/status/${esc(v.postId)}" target="_blank" rel="noreferrer">${esc(v.excerpt||'查看原帖')}</a>
      <div class="poststats">${formatNumber(v.replies)} 回复　${formatNumber(v.retweets)} 转发　${formatNumber(v.likes)} 喜欢</div></article>`;
  }
  return `<article class="card">
    <div class="card-top">
      <span class="who"><strong>${index+1}</strong>${face(v.username,v.avatar)}<b>@${esc(v.username)}</b><span class="chip ${v.verifiedType}">${badgeNames[v.verifiedType]}</span></span>
      <a class="pid" href="https://x.com/${esc(v.username)}/status/${esc(v.postId)}" target="_blank" rel="noreferrer">#${esc(v.postId)}</a>
    </div>
    <div class="chips">${kind==='potential' ? '<span class="chip blue">试算潜力 '+fixed(r.score,1)+'</span>' : ''}${chips}</div>
    <div class="cover">${sourceName(v.source)} · ${clock([v.updatedAt ?? v.sampledAt,v.followersAt ?? ''].sort()[1]!)} 更新</div>
    <div class="metrics">
      <div><span>浏览量</span><b>${formatNumber(v.views)}</b></div>
      <div><span>倍数</span><b>${fixed(r.s.multiplier, 1)}</b></div>
      <div><span>互动率</span><b>${r.s.engagementRate===null?'—':fixed(r.s.engagementRate, 2)+'%'}</b></div>
      <div><span>发帖时长</span><b>${age}</b></div>
      <div><span>发布均速</span><b>${formatNumber(r.s.avgSpeed)}/时</b></div>
      <div><span>区间速度</span><b>${r.hasGrowth ? `${formatNumber(r.speed)}/时` : '—'}</b></div>
    </div>
    ${detail?`<p class="reason">${reason(r)}</p>`:''}
    <button class="more" data-post="${esc(v.postId)}">${expanded === v.postId ? '收起依据' : '展开依据'}</button>
    ${detail}
  </article>`;
}

function emptyView(title: string, hint: string): string {
  return `<div class="empty"><span class="empty-mark">${drawing('bird')}</span><b>${esc(title)}</b><p>${esc(hint)}</p></div>`;
}

function localRankView(): string {
  const all = rows();
  const midnight=new Date().setHours(0,0,0,0);
  const ranked=kind==='hot'?rank(all.filter(r=>Date.parse(r.post.createdAt)>=midnight),'views'):rank(all,kind);
  const average=kind==='growth' && !ranked.length;
  const list=average?all.filter(r=>r.s.avgSpeed!==null).sort((a,b)=>b.s.avgSpeed!-a.s.avgSpeed!).slice(0,10):ranked;
  const cov = coverage(raw());
  const growthCount = all.filter(r => r.hasGrowth).length;
  if (!all.length) {
    return `<div class="section-head"><h2>今日热帖</h2><span>0 条</span></div>
      ${account ? emptyView('当前样本没有帖子', '仅统计能读到发布时间和浏览量的帖子。') : ''}`;
  }
  let note = kind==='hot'?'今天加载的样本中还没有今天发布的帖子。可切换到总浏览量。':'';
  if (kind==='growth' && growthCount < all.length) note = growthCount
    ? '仅列最近一小时有增长、两次读数间隔不超过一小时的帖子。'
    : '今天已读 '+all.length+' 条，暂未观察到近期增长。点「总浏览量」查看已读帖子。';
  if (kind==='multiplier' && !list.length) note = '暂无有效粉丝数。可在 X 悬停作者头像，等名片显示粉丝数。零粉不计算倍数。';
  if (kind==='potential') {
    note = settings.weights?'按自定义权重试算，缺少必要项不评分。':omitMultiplier(all,settings.mode) ? '缺少有效倍数，整榜按速度、新鲜度和互动率评分。' : '仅列倍数、速度、新鲜度和互动率齐全的帖子。';
    if (!list.length) note += settings.mode==='lowFan' ? '低粉模式需要有效粉丝数，可切换到提前发现。' : '当前没有满足条件的帖子。';
  }
  return `
    <div class="section-head"><h2>${kind==='hot'?'今日热帖':kindNames[kind]}</h2><span>${list.length} 条 · 本机样本</span></div>
    <div class="segment">${(Object.keys(kindNames) as Board[]).map(k =>
      `<button data-kind="${k}" class="${kind === k ? 'on' : ''}">${kindNames[k]}</button>`).join('')}</div>
    ${kind==='hot'&&list.length?'<div class="cover">今天发布 · 按浏览量排序</div>':''}
    ${average&&list.length?'<div class="cover">暂无有效增长，先按发布后平均浏览量 / 小时排序</div>':''}
    <div class="cover">粉丝覆盖 <b>${cov.known}/${cov.total}</b> 位作者</div>
    ${note && !list.length ? '<div class="notice">'+note+'</div>' : ''}
    <div class="cards">${list.map(card).join('')}</div>`;
}

function compact(n:number|null|undefined){
  if(n===null||n===undefined||!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat(english(settings)?'en-US':'zh-CN',{notation:'compact',maximumFractionDigits:1}).format(n);
}
function clockAt(ms:number,year=false){
  if(!Number.isFinite(ms)) return '—';
  return new Date(ms).toLocaleString('zh-CN',{
    ...(year?{year:'numeric'}:{}),month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hour12:false,
  });
}
function timeAgo(ms:number){
  const minutes=Math.max(0,Math.round((Date.now()-ms)/60000));
  if(minutes<60) return minutes+' 分钟';
  const hours=Math.round(minutes/60);
  if(hours<24) return hours+' 小时';
  return Math.round(hours/24)+' 天';
}
function rateText(value:number|null|undefined){
  return value===null||value===undefined?'—':fixed(value*100,value*100>=10?0:1)+'%';
}
function median(values:number[]){
  if(!values.length) return null;
  const sorted=[...values].sort((a,b)=>a-b);
  const middle=Math.floor(sorted.length/2);
  return sorted.length%2?sorted[middle]!:((sorted[middle-1]!+sorted[middle]!)/2);
}
function feedNotice(cacheAt:number|undefined,error:string,labelText:string){
  if(error) return `<p class="notice feedNotice">${cacheAt
    ?labelText+' · 已显示 '+clockAt(cacheAt)+' 的缓存'
    :labelText+' · 暂无可显示的数据'}</p>`;
  return cacheAt?`<p class="cover feedUpdated">更新于 ${clockAt(cacheAt)}</p>`:'';
}
async function ensureGlobalHot(force=false):Promise<void>{
  if(hotInFlight) return hotInFlight;
  if(!force&&hotCache&&Date.now()-hotCache.cachedAt<5*60_000) return;
  hotLoading=true;
  if(tab==='rank') renderPanel(false);
  hotInFlight=(async()=>{
    try{
      const data=await fetchGlobalHot();
      hotCache=packCache(data);
      hotError='';
      await browser.storage.local.set({[FEEDSIEVE_CACHE.hot]:hotCache});
    }catch{
      hotError=hotCache?'刷新失败':'读取失败';
    }finally{
      hotLoading=false;
      hotInFlight=null;
      if(tab==='rank') renderPanel(false);
    }
  })();
  return hotInFlight;
}
async function ensureCreators(force=false):Promise<void>{
  if(creatorInFlight) return creatorInFlight;
  if(!force&&creatorCache&&Date.now()-creatorCache.cachedAt<5*60_000) return;
  creatorLoading=true;
  if(tab==='rank') renderPanel(false);
  creatorInFlight=(async()=>{
    try{
      const data=await fetchCreators();
      creatorCache=packCache(data);
      creatorError='';
      await browser.storage.local.set({[FEEDSIEVE_CACHE.creators]:creatorCache});
    }catch{
      creatorError=creatorCache?'刷新失败':'读取失败';
    }finally{
      creatorLoading=false;
      creatorInFlight=null;
      if(tab==='rank') renderPanel(false);
    }
  })();
  return creatorInFlight;
}
function globalPostCard(post:GlobalHotPost,index:number){
  const name=post.displayName||'@'+post.handle;
  const media=post.mediaUrl?`<a class="feedMedia" href="https://x.com/${esc(post.handle)}/status/${esc(post.postId)}" target="_blank" rel="noreferrer"><img src="${esc(post.mediaUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer"></a>`:'';
  return `<article class="feedCard">
    <a class="feedWho" href="https://x.com/${esc(post.handle)}" target="_blank" rel="noreferrer">
      <b class="feedRank">${index+1}</b>${face(name,post.avatarUrl)}
      <span class="identity"><b>${esc(name)}</b>${post.verified?`<span class="chip blue">${label('蓝 V')}</span>`:''}<small>@${esc(post.handle)} · ${label(timeAgo(post.createdAt)+'前')}</small></span>
      <span class="feedVelocity">${compact(post.velocity)}/h</span>
    </a>
    ${post.snippet?`<p class="feedText">${esc(post.snippet)}</p>`:''}
    ${media}
    <div class="feedStats">
      <span>${compact(post.views)} 浏览</span>
      <span>${compact(post.likes)} 喜欢</span>
      <span>${compact(post.retweets)} 转发</span>
      <span>${compact(post.replies)} 回复</span>
    </div>
    <a class="feedOpen" href="https://x.com/${esc(post.handle)}/status/${esc(post.postId)}" target="_blank" rel="noreferrer">查看原帖</a>
  </article>`;
}
function globalHotView(){
  const boards=hotCache?.data;
  const list=boards?.[globalBoard]??[];
  const rising=list.filter(post=>post.velocity>0).length;
  const medianSpeed=median(list.map(post=>post.velocity));
  const notice=feedNotice(hotCache?.cachedAt,hotError,'全站热帖刷新失败');
  const body=hotLoading&&!boards
    ?emptyView('正在读取 X 全站热帖','从 Feedsieve 获取公开热帖，不会上传本机数据。')
    :!boards
      ?emptyView('暂时读不到全站热帖',hotError||'点击刷新重试。')
      :!list.length
        ?emptyView('当前全站热帖为空','稍后刷新再看。')
        :`<div class="feedList">${list.slice(0,globalBoard==='posts'?100:50).map(globalPostCard).join('')}</div>`;
  const headers=boards?`<div class="feedSummary">
    <div><span>帖子</span><b>${formatNumber(list.length)}</b></div>
    <div><span>正在升温</span><b>${formatNumber(rising)}</b></div>
    <div><span>中位流速</span><b>${compact(medianSpeed)}/h</b></div>
  </div>`:'';
  return `<div class="section-head"><h2>X 全站热帖</h2><span>${boards?boards.windowHours+' 小时窗口':'公开实时榜'}</span></div>
    <div class="segment">
      <button data-global-board="posts" class="${globalBoard==='posts'?'on':''}">实时飙升</button>
      <button data-global-board="day" class="${globalBoard==='day'?'on':''}">24 小时热帖</button>
      <button data-feed-refresh="hot" class="refreshFeed" ${hotLoading?'disabled':''}>${hotLoading?'刷新中':'刷新'}</button>
    </div>
    ${headers}${notice}
    <p class="cover">全站公开聚合 · 只读取公开榜单，不上传本机样本、账号或名单。</p>
    ${body}`;
}
function creatorCard(creator:HottestCreator,index:number){
  const name=creatorName(creator);
  return `<article class="creatorCard">
    <div class="feedWho">
      <b class="feedRank">${index+1}</b>${face(name,creator.avatarUrl)}
      <span class="identity"><b>${esc(name)}</b>${creator.verified?`<span class="chip blue">${label('蓝 V')}</span>`:''}<small>@${esc(creator.handle)} · ${label(creator.sample+' 条样本')}</small></span>
    </div>
    <div class="creatorStats">
      <div><span>粉丝</span><b>${compact(creator.followers)}</b></div>
      <div><span>中位浏览</span><b>${compact(creator.medianViews)}</b></div>
      <div><span>破圈力</span><b>${formatMultipleText(creator.breakout)}</b></div>
      <div><span>3× 爆款率</span><b>${rateText(creator.outlierRate)}</b></div>
      <div><span>收藏率</span><b>${rateText(creator.saveRate)}</b></div>
      <div><span>最近发帖</span><b>${timeAgo(creator.lastPostAt)}前</b></div>
    </div>
    <a class="feedOpen" href="https://x.com/${esc(creator.handle)}" target="_blank" rel="noreferrer">查看 X 主页</a>
  </article>`;
}
function creatorsView(){
  const board=creatorCache?.data;
  const value=(creator:HottestCreator)=>{
    if(creatorSort==='median') return creator.medianViews;
    if(creatorSort==='breakout') return creator.breakout??-1;
    if(creatorSort==='outlier') return creator.outlierRate;
    return creator.saveRate??-1;
  };
  const list=board?[...board.creators].sort((a,b)=>value(b)-value(a)):[];
  const notice=feedNotice(creatorCache?.cachedAt,creatorError,'最热博主刷新失败');
  const body=creatorLoading&&!board
    ?emptyView('正在读取最热博主','从 Feedsieve 获取近 30 天公开聚合榜，不会上传本机数据。')
    :!board
      ?emptyView('暂时读不到最热博主',creatorError||'点击刷新重试。')
      :!list.length
        ?emptyView('当前没有达标的博主','稍后刷新再看。')
        :`<div class="feedList">${list.map(creatorCard).join('')}</div>`;
  const sorts:[CreatorSort,string][]=[
    ['median','中位浏览'],['breakout','破圈力'],['outlier','3× 爆款率'],['save','收藏率'],
  ];
  return `<div class="section-head"><h2>最热博主</h2><span>${board?board.windowDays+' 天 · 至少 '+board.minSample+' 条':'公开聚合'}</span></div>
    <div class="segment feedSorts">${sorts.map(([key,title])=>
      `<button data-creator-sort="${key}" class="${creatorSort===key?'on':''}">${title}</button>`).join('')}</div>
    <div class="segment">
      <button data-feed-refresh="creators" class="refreshFeed" ${creatorLoading?'disabled':''}>${creatorLoading?'刷新中':'刷新榜单'}</button>
    </div>
    ${board?`<p class="cover">${board.creators.length} 位博主 · 规则自动剔除异常与低互动账号</p>`:''}
    ${notice}
    ${body}`;
}
function rankView(): string {
  const nav=`<div class="segment boardSource">
    <button data-board-source="local" class="${rankSource==='local'?'on':''}">本机样本</button>
    <button data-board-source="hot" class="${rankSource==='hot'?'on':''}">X 全站热帖</button>
    <button data-board-source="creators" class="${rankSource==='creators'?'on':''}">最热博主</button>
  </div>`;
  if(rankSource==='hot') return nav+globalHotView();
  if(rankSource==='creators') return nav+creatorsView();
  return nav+localRankView();
}

let byPosts=false;
function compareView(): string {
  const set = rows().map(r=>r.post);
  if (!set.length) {
    return `<div class="section-head"><h2>蓝 V 对比</h2><span>0 帖</span></div>
      ${emptyView('还没有可比样本', '在 X 正常浏览，捕获到蓝 V 与无标记账号的帖子后，这里会给出两组流量对比。')}`;
  }
  const counts=(['blue','none','business','government','unknown'] as const)
    .map(k=>badgeNames[k]+' '+set.filter(p=>p.verifiedType===k).length).join(' · ');
  const c = compare(set);
  if (!c.eligible) {
    return `<div class="section-head"><h2>蓝 V 对比</h2><span>${set.length} 帖</span></div>
      <div class="cover">${counts}</div>${emptyView('暂无可比较的样本', '目前捕获的帖子标记都无法归入蓝 V 或无标记两组，多刷一些不同账号的帖子再回来看。')}`;
  }
  const plain = set.filter(p=>p.verifiedType==='none');
  const share=byPosts?c.postShare:c.viewShare;
  const percent=share===null?'—':fixed(share*100,1)+'%';
  const median=medianViews(plain);
  const blue=set.filter(p=>p.verifiedType==='blue');
  function rate(posts:Observation[]){
    const valid=posts.filter(p=>p.likes!==null&&p.replies!==null&&p.retweets!==null&&p.views>0);
    const views=valid.reduce((v,p)=>v+p.views,0);
    const sum=valid.reduce((v,p)=>v+p.likes!+p.retweets!+p.replies!,0);
    return views?fixed(sum/views*100,2)+'% ('+valid.length+')':'—';
  }
  const stats=[
    ['帖子数',String(blue.length),String(plain.length)],
    ['总浏览',formatNumber(c.viewSum.blue),formatNumber(c.viewSum.none)],
    ['平均浏览',formatNumber(c.mean),plain.length?formatNumber(c.viewSum.none/plain.length):'—'],
    ['中位数',formatNumber(c.median),formatNumber(median)],
    ['互动率',rate(blue),rate(plain)]
  ];
  const winner=share===null?'—':!blue.length||!plain.length?'仅一组有数据':share===0.5?'两组持平':(share>0.5?'蓝 V':'无标记')+(byPosts?'发帖更多':'总浏览更高');
  return `<div class="section-head"><h2>蓝 V 对比</h2><span>${set.length} 帖</span></div><div class="segment"><button data-share="views" class="${byPosts?'':'on'}">浏览量</button>
    <button data-share="posts" class="${byPosts?'on':''}">帖子数</button></div>
    <section class="comparison"><h2>${winner}</h2>
    <div class="legend"><span>蓝 V　${percent}</span><span>无标记　${share===null?'—':fixed((1-share)*100,1)+'%'}</span></div>
    ${share===null?'':`<div class="bar"><i style="width:${percent}"></i></div>`}
    <table><thead><tr><th>今日</th><th>蓝 V</th><th>无标记</th></tr></thead>
    <tbody>${stats.map(([key,a,b])=>`<tr><th>${key}</th><td>${a}</td><td>${b}</td></tr>`).join('')}</tbody></table></section>
    <div class="cover">有效样本 ${c.eligible} 帖 · 排除其他标记 ${c.excluded} 帖</div>
    <details><summary>统计范围</summary>${counts}<p>互动率括号内为有效帖数。只比较当前样本。</p></details>`;
}

const analysisOptions:Array<{key:AnalysisKind;label:string}>= [
  {key:'circle',label:'互动圈'},
  {key:'tree',label:'关系树'},
  {key:'valuation',label:'账号估值'},
  {key:'fun',label:'趣味'},
  {key:'changes',label:'变化'},
  {key:'timeline',label:'长时间线'},
];
const circleLabels={
  mutual:'真互关',fan:'关注我',following:'我关注',lost:'取关我',abnormal:'异常',other:'其他互动',
};
const treeLabels={
  mutual:'真互关',nonFollowback:'未回关',notFollowedBack:'我没回关',lost:'取关了我',abnormal:'账号异常',
};
function analysisNav(){
  return `<div class="analysisTabs">${analysisOptions.map(item=>
    `<button type="button" data-analysis="${item.key}" class="${analysisKind===item.key?'on':''}" aria-pressed="${analysisKind===item.key}">${item.label}</button>`
  ).join('')}</div>`;
}
function circleView(){
  const state=currentRelationState();
  if(!account) return emptyView('等待识别 X 账号','请在 X 中登录后重新打开面板。');
  const circle=interactionData;
  if(interactionError&&!circle.totalEvents) return emptyView('互动记录读取失败','已保留上次完整记录。请稍后重新扫描。');
  if(!circle.totalEvents) return emptyView(
    interactionComplete?'近 30 天暂无真实互动记录':'还没有真实互动记录',
    interactionComplete?'已读取 X 时间线，当前没有符合条件的近期互动。':'点击扫描后，会从 X 的回复、引用、提及和转推时间线读取近期互动。',
  );
  const ringNodes=circle.nodes.slice(0,8);
  const refs=ringNodes.map((node,index)=>{
    const angle=-Math.PI/2+index*2*Math.PI/ringNodes.length;
    const radius=30;
    const x=50+Math.cos(angle)*radius;
    const y=50+Math.sin(angle)*radius;
    return `<a class="circleNode ${node.relation}" style="--x:${x.toFixed(2)}%;--y:${y.toFixed(2)}%"
      href="https://x.com/${esc(node.handle)}" target="_blank" rel="noreferrer"
      title="${esc(node.name)} @${esc(node.handle)} · ${label('互动')} ${node.total} ${label('次')}">
      ${face(node.name,node.avatar)}<span class="circleRank">${index+1}</span><span class="circleCount">${node.total}</span></a>`;
  }).join('');
  const rows=circle.nodes.slice(0,200).map((node,index)=>circleRow(node,index)).join('');
  const summaries:(keyof typeof circleLabels)[]=['mutual','fan','following','lost','abnormal','other'];
  return `<div class="circleTools">
      <button type="button" class="actionButton" data-circle-export="png">下载前 20 名图片</button>
      <button type="button" class="actionButton" data-circle-export="csv">导出全部 CSV</button>
    </div>
    <div class="circleStage" aria-label="互动圈">
      <span class="circleSelf">${ownerFace()}</span>${refs}
    </div>
    <div class="analysisSummary">
      <div><span>互动用户</span><b>${circle.users}</b></div>
      <div><span>互动次数</span><b>${circle.totalEvents}</b></div>
      <div><span>收到</span><b>${circle.inbound}</b></div>
      <div><span>发出</span><b>${circle.outbound}</b></div>
      <div><span>回复</span><b>${circle.reply}</b></div>
      <div><span>引用</span><b>${circle.quote}</b></div>
      <div><span>提及</span><b>${circle.mention}</b></div>
      <div><span>转推</span><b>${circle.repost}</b></div>
    </div>
    ${interactionError?`<p class="notice">${esc(interactionError)}</p>`:''}
    ${interactionStoreAt?`<p class="cover">最近采集 ${clockAt(interactionStoreAt)} · 保留近 30 天可读取的 X 互动记录</p>`:''}
    <div class="kindLegend">${summaries.map(key=>
      `<span class="${key}"><i></i>${circleLabels[key]}</span>`).join('')}</div>
    <ol class="circleRanking">${rows}</ol>
    ${circle.users>200?`<p class="cover">页面显示前 200 名；CSV 会导出全部 ${circle.users} 位互动用户。</p>`:''}
    <p class="disclaimer">按我和对方的真实互动次数排序；同一条回复只计一次。仅统计 X 时间线中近期可读取的记录，不代表全部历史。</p>`;
}

function circleRow(node:InteractionNode,index:number){
  const detail=[
    node.reply?label('回复')+' '+node.reply:'',
    node.quote?label('引用')+' '+node.quote:'',
    node.mention?label('提及')+' '+node.mention:'',
    node.repost?label('转推')+' '+node.repost:'',
  ].filter(Boolean).join(' · ');
  return `<li class="circleRow">
    <b class="circlePosition">${index+1}</b>
    <a class="circlePerson" href="https://x.com/${esc(node.handle)}" target="_blank" rel="noreferrer">
      ${face(node.name,node.avatar)}
      <span class="identity"><b>${esc(node.name||node.handle)}</b><small>@${esc(node.handle)}</small></span>
    </a>
    <span class="circleRelation">${label(circleLabels[node.relation])}</span>
    <span class="circleTotal"><b>${node.total}</b><small>${label('互动')}</small></span>
    <span class="circleDetail">${label('收到')} ${node.inbound} · ${label('发出')} ${node.outbound}${detail?' · '+detail:''}${node.lastAt?' · '+clockAt(node.lastAt):''}</span>
  </li>`;
}

function circleCsv(){
  const header=['排名','账号','昵称','互动次数','收到','发出','回复','引用','提及','转推','最近互动','关系'];
  const rows=interactionData.nodes.map((node,index)=>[
    index+1,
    '@'+node.handle,
    node.name||node.handle,
    node.total,
    node.inbound,
    node.outbound,
    node.reply,
    node.quote,
    node.mention,
    node.repost,
    node.lastAt?new Date(node.lastAt).toISOString():'',
    circleLabels[node.relation],
  ]);
  // Handles are validated against X's 1-15 ASCII username rule. Keep their
  // familiar @ prefix instead of treating them as untrusted formulas.
  return '\uFEFF'+[header,...rows].map(row=>
    row.map((cell,column)=>csvCell(cell,column!==1)).join(',')).join('\r\n')+'\r\n';
}

function circleCsvBlob(){
  return new Blob([circleCsv()],{type:'text/csv;charset=utf-8'});
}

async function exportCircleCsv(){
  const blob=circleCsvBlob();
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download='beyondv-circle-'+(account||'account')+'.csv';
  link.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function backupErrorText(error:unknown){
  const message=error instanceof Error&&error.message?error.message:'备份操作失败，请检查文件是否完整。';
  return english(settings)?translateBackupError(message):message;
}

function exportLocalBackup(){
  try{
    const backup=exportBeyondVBackup(storageSnapshot);
    const blob=new Blob([JSON.stringify(backup,null,2)],{type:'application/json;charset=utf-8'});
    const url=URL.createObjectURL(blob);
    const link=document.createElement('a');
    link.href=url;
    link.download='beyondv-backup-'+(account||'local')+'-'+new Date().toISOString().slice(0,10)+'.json';
    link.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
    window.setTimeout(()=>URL.revokeObjectURL(url),1000);
    backupError=false;
    backupMessage=`已导出 ${Object.keys(backup.records).length} 项本机数据。`;
  }catch(error){
    backupError=true;
    backupMessage=backupErrorText(error);
  }
  renderPanel(false);
}

async function importLocalBackup(file:File){
  try{
    if(file.size>25*1024*1024) throw Error('备份文件超过 25 MB。');
    const raw=await file.text();
    if(!raw.trim()) throw Error('备份文件是空的。');
    const response=await browser.runtime.sendMessage({
      type:'importBackup',
      raw,
      account,
      viewerId:viewerAccountId,
    }).catch(()=>null) as {
      ok?:boolean;
      kind?:'beyondv'|'reference';
      error?:string;
      summary?:{accounts:number;records:number;snapshots:number;mutualIds:number;skipped:number};
    }|null;
    if(!response?.ok||!response.summary){
      throw Error(response?.error||'备份操作失败，请检查文件是否完整。');
    }
    const latest=await browser.storage.local.get(null).catch(()=>null);
    if(latest) storageSnapshot={...latest};
    backupError=false;
    backupMessage=response.kind==='reference'
      ?`已合并参考插件备份：恢复 ${response.summary.snapshots} 份完整快照和 ${response.summary.mutualIds} 个历史互关编号，跳过 ${response.summary.skipped} 项无效或缺少资料的数据。`
      :`已合并 BeyondV 备份：${response.summary.accounts} 个账号、${response.summary.records} 项本机数据。`;
    await sync(true);
  }catch(error){
    backupError=true;
    backupMessage=backupErrorText(error);
  }
  renderPanel(false);
}

function loadAvatar(url:string,timeout=1800):Promise<HTMLImageElement|null>{
  if(!url) return Promise.resolve(null);
  return new Promise(resolve=>{
    const image=new Image();
    const timer=window.setTimeout(()=>{image.onload=image.onerror=null;resolve(null);},timeout);
    image.crossOrigin='anonymous';
    image.referrerPolicy='no-referrer';
    image.onload=()=>{window.clearTimeout(timer);resolve(image);};
    image.onerror=()=>{window.clearTimeout(timer);resolve(null);};
    image.src=url;
  });
}

function drawCanvasFace(ctx:CanvasRenderingContext2D,image:HTMLImageElement|null,x:number,y:number,size:number,name:string){
  ctx.save();
  ctx.beginPath();
  ctx.arc(x,y,size/2,0,Math.PI*2);
  ctx.closePath();
  ctx.clip();
  if(image) ctx.drawImage(image,x-size/2,y-size/2,size,size);
  else {
    ctx.fillStyle='#e5e9f0';
    ctx.fillRect(x-size/2,y-size/2,size,size);
    ctx.fillStyle='#132033';
    ctx.font='700 '+(size*.42)+'px "Segoe UI", sans-serif';
    ctx.textAlign='center';
    ctx.textBaseline='middle';
    ctx.fillText(Array.from(name.trim())[0]?.toUpperCase()||'?',x,y+1);
  }
  ctx.restore();
  ctx.strokeStyle='#ffffff';
  ctx.lineWidth=2;
  ctx.beginPath();
  ctx.arc(x,y,size/2,0,Math.PI*2);
  ctx.stroke();
}

async function exportCirclePng(){
  const width=760;
  const shown=interactionData.nodes.slice(0,20);
  const rowHeight=66;
  const height=520+shown.length*rowHeight+28;
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  const ctx=canvas.getContext('2d');
  if(!ctx) return;
  ctx.fillStyle='#f7f9fc';
  ctx.fillRect(0,0,width,height);
  ctx.fillStyle='#10213b';
  ctx.font='700 28px "Segoe UI", sans-serif';
  ctx.fillText('@'+account+' 的互动圈',40,48);
  ctx.fillStyle='#60718a';
  ctx.font='14px "Segoe UI", sans-serif';
  ctx.fillText('互动用户 '+interactionData.users+' · 互动 '+interactionData.totalEvents+' 次 · 收到 '+interactionData.inbound+' · 发出 '+interactionData.outbound,40,76);

  const centerX=380,centerY=260,radius=145;
  ctx.strokeStyle='#d7dfeb';
  ctx.lineWidth=1;
  ctx.beginPath();
  ctx.arc(centerX,centerY,radius,0,Math.PI*2);
  ctx.stroke();
  ctx.fillStyle='#e9eef5';
  ctx.beginPath();
  ctx.arc(centerX,centerY,52,0,Math.PI*2);
  ctx.fill();
  ctx.fillStyle='#10213b';
  ctx.font='700 18px "Segoe UI", sans-serif';
  ctx.textAlign='center';
  ctx.textBaseline='middle';
  ctx.fillText('@'+account.slice(0,12),centerX,centerY);
  const ringShown=shown.slice(0,8);
  const avatarImages=await Promise.all(ringShown.map(node=>loadAvatar(officialAvatar(node.avatar)||'')));
  ringShown.forEach((node,index)=>{
    const angle=-Math.PI/2+index*2*Math.PI/ringShown.length;
    const x=centerX+Math.cos(angle)*radius;
    const y=centerY+Math.sin(angle)*radius;
    drawCanvasFace(ctx,avatarImages[index]??null,x,y,48,node.name||node.handle);
    ctx.fillStyle='#1263cc';
    ctx.beginPath();
    ctx.arc(x+18,y+17,12,0,Math.PI*2);
    ctx.fill();
    ctx.fillStyle='#ffffff';
    ctx.font='700 11px "Segoe UI", sans-serif';
    ctx.fillText(String(node.total),x+18,y+18);
  });

  let y=432;
  ctx.textAlign='left';
  ctx.textBaseline='alphabetic';
  shown.forEach((node,index)=>{
    ctx.fillStyle=index%2?'#ffffff':'#edf2f8';
    ctx.fillRect(32,y,width-64,rowHeight-6);
    ctx.fillStyle='#60718a';
    ctx.font='700 15px "Segoe UI", sans-serif';
    ctx.fillText(String(index+1),48,y+36);
    ctx.fillStyle='#10213b';
    ctx.font='700 17px "Segoe UI", sans-serif';
    ctx.fillText((node.name||node.handle).slice(0,24),82,y+27);
    ctx.fillStyle='#60718a';
    ctx.font='13px "Segoe UI", sans-serif';
    ctx.fillText('@'+node.handle,82,y+48);
    ctx.textAlign='right';
    ctx.fillStyle='#1263cc';
    ctx.font='700 22px "Segoe UI", sans-serif';
    ctx.fillText(String(node.total),width-48,y+39);
    ctx.textAlign='left';
    y+=rowHeight;
  });
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/png'));
  if(!blob) return;
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download='beyondv-circle-'+(account||'account')+'.png';
  link.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
  window.setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function treeView(){
  const state=currentRelationState();
  if(!state) return emptyView('还没有关系树','完成一次名单扫描后，会按关系类别展开关系树。');
  const branches=relationTree(state.classification,4);
  return `<div class="treeGrid">${branches.map(branch=>`<section class="treeBranch ${branch.key}">
    <header><b>${treeLabels[branch.key]}</b><span>${branch.count} 人</span></header>
    <div class="treeMembers">${branch.members.length?branch.members.map(member=>{
      const person=memberPerson(member,state.snapshot.at,people.find(row=>row.handle===member.handle));
      return `<a class="treeMember" href="https://x.com/${esc(person.handle)}" target="_blank" rel="noreferrer">
        ${face(person.name||person.handle,person.avatar)}
        <span class="identity"><b>${esc(person.name||person.handle)}</b><small>@${esc(person.handle)}</small></span>
      </a>`;
    }).join(''):'<p class="cover">这一类目前为空</p>'}</div>
    ${branch.count>branch.members.length?`<small>另有 ${branch.count-branch.members.length} 人，可到对应分类查看全部。</small>`:''}
  </section>`).join('')}</div>`;
}
function valuationView(){
  const state=currentRelationState();
  if(!state) return emptyView('还没有账号估值','完成名单扫描后，会生成本机趣味估算。');
  const value=accountValuation(
    state.snapshot,
    state.classification,
    captured,
    historySummaries,
    state.complete,
  );
  const partLabels:Record<string,string>={
    audience:'粉丝规模',mutual:'互关质量',verified:'蓝 V 浓度',activity:'内容热度',stability:'关系稳定度',
  };
  return `<div class="valuationHero">
    <div><span>综合指数</span><b>${value.score}</b><small>等级 ${value.grade}</small></div>
    <div><span>趣味区间</span><b>${formatNumber(value.low)} – ${formatNumber(value.high)}</b><small>${value.confidence==='full'?'完整名单':value.confidence==='partial'?'部分名单':'数据不足'}</small></div>
  </div>
  <p class="notice valuationNotice">本机趣味估算，不是交易价格</p>
  <div class="valuationParts">${value.parts.map(part=>`<article>
    <header><b>${partLabels[part.key]}</b><span>${part.score} / ${part.max}</span></header>
    <div class="bar"><i style="width:${Math.max(0,Math.min(100,part.score/part.max*100)).toFixed(1)}%"></i></div>
    <small>${esc(part.detail)}</small>
  </article>`).join('')}</div>
  <p class="disclaimer">估值只用于本机趣味分析，综合粉丝、互关比例、蓝 V、浏览样本和多次扫描稳定性，不构成交易或收益承诺。</p>`;
}
function funView(){
  const state=currentRelationState();
  if(!state) return emptyView('还没有趣味数据','完成名单扫描并正常浏览 X 后，这里会显示本机画像。');
  const stats=funStats(
    account,state.snapshot,state.classification,captured,people,historySummaries,timelineData,
  );
  if(!stats.length) return emptyView('还没有趣味数据','完成名单扫描和一段时间的浏览后再来看。');
  return `<div class="funGrid">${stats.map((stat,index)=>`<article class="funCard tone-${index%4}">
    <span>${esc(stat.label)}</span><b>${esc(stat.value)}</b><small>${esc(stat.detail)}</small>
  </article>`).join('')}</div>
  <p class="disclaimer">趣味数据只根据本机扫描与浏览样本生成，不代表 X 官方评价。</p>`;
}
function changesView(){
  const series=mountainSeries(historySummaries);
  if(series.length<2) return emptyView('至少需要两次完整扫描','完成下一次完整扫描后，这里会画出粉丝、互关和取关变化。');
  const width=320,height=150,pad=18;
  const max=Math.max(1,...series.flatMap(point=>[
    point.followers,point.following,point.mutual,point.nonFollowback,point.unfollowedMe,
  ]));
  const x=(index:number)=>pad+(width-pad*2)*(series.length===1?0.5:index/(series.length-1));
  const y=(value:number)=>height-pad-(height-pad*2)*value/max;
  const path=(pick:(point:typeof series[number])=>number)=>series.map((point,index)=>
    `${index?'L':'M'}${x(index).toFixed(1)} ${y(pick(point)).toFixed(1)}`).join(' ');
  const latest=series[series.length-1]!;
  const first=series[0]!;
  const delta=(a:number,b:number)=>`${b-a>=0?'+':''}${b-a}`;
  const lines:[string,(point:typeof series[number])=>number,string][]=[
    ['粉丝',point=>point.followers,'followers'],
    ['真互关',point=>point.mutual,'mutual'],
    ['未回关',point=>point.nonFollowback,'oneway'],
    ['取关我',point=>point.unfollowedMe,'lost'],
  ];
  return `<div class="changeHero">
    <div><span>扫描次数</span><b>${series.length}</b></div>
    <div><span>粉丝变化</span><b>${delta(first.followers,latest.followers)}</b></div>
    <div><span>互关变化</span><b>${delta(first.mutual,latest.mutual)}</b></div>
    <div><span>最新取关</span><b>${latest.unfollowedMe}</b></div>
  </div>
  <div class="chartCard">
    <svg viewBox="0 0 ${width} ${height}" role="img" aria-label="关系变化曲线">
      <line x1="${pad}" y1="${height-pad}" x2="${width-pad}" y2="${height-pad}" class="chartAxis"/>
      <line x1="${pad}" y1="${pad}" x2="${pad}" y2="${height-pad}" class="chartAxis"/>
      ${lines.map(([name,pick,cls])=>`<path d="${path(pick)}" class="chartLine ${cls}"/>`).join('')}
      ${series.map((point,index)=>`<circle cx="${x(index).toFixed(1)}" cy="${y(point.followers).toFixed(1)}" r="2.5" class="chartDot"/>`).join('')}
    </svg>
    <div class="chartLegend">${lines.map(([name,,cls])=>
      `<span class="${cls}"><i></i>${name}</span>`).join('')}</div>
    <small>${clockAt(first.at)} 至 ${clockAt(latest.at)}</small>
  </div>
  ${historySummaries.slice(0,6).map(summary=>`<article class="changeRow">
    <header><b>${scanDate(summary.at)}</b><span>${summary.followersTotal} 粉丝 · ${summary.mutual} 互关</span></header>
    <div><span>未回关 ${summary.nonFollowback}</span><span>我没回关 ${summary.notFollowedBack}</span><span>取关我 ${summary.hasBaseline?summary.unfollowedMe:'—'}</span><span>异常 ${summary.abnormal}</span></div>
  </article>`).join('')}`;
}
function timelineView(){
  const scans=timelineData;
  const events=scans.flatMap(scan=>scan.events.map(event=>({...event,scanAt:scan.at})));
  if(!events.length){
    return scans.length
      ?emptyView('已经记录扫描，尚无人员变化','继续定期扫描后，新增、减少、互关和取关会出现在这里。')
      :emptyView('还没有长时间线','完整扫描会记录人员变化，最多保留 120 次扫描和 3000 条事件。');
  }
  const shown=events.slice(0,timelineLimit);
  return `<div class="timelineList">${shown.map((event,index)=>{
    const previous=index?shown[index-1]:null;
    const changed=!previous||previous.at!==event.at;
    return `${changed?`<div class="timelineHead"><b>${scanDate(event.at)}</b><span>扫描时间</span></div>`:''}
      <article class="timelineRow ${event.kind}">
        ${face(event.name||event.handle,event.avatar)}
        <span class="identity"><b>${esc(event.name||event.handle)}</b><small>@${esc(event.handle)}</small></span>
        <span class="timelineKind">${timelineEventLabel(event)}</span>
      </article>`;
  }).join('')}</div>
  ${events.length>timelineLimit?`<button class="reset" data-timeline-more>显示更多（剩余 ${events.length-timelineLimit} 条）</button>`:''}
  <p class="disclaimer">时间线只来自完整扫描；不完整扫描不会写入人员变化。</p>`;
}
function analysisView(){
  const bodies:Record<AnalysisKind,()=>string>={
    circle:circleView,tree:treeView,valuation:valuationView,fun:funView,changes:changesView,timeline:timelineView,
  };
  return `<div class="section-head"><h2>分析</h2><span>${account?'@'+esc(account):'本机数据'}</span></div>
    ${analysisNav()}
    <div class="analysisBody">${bodies[analysisKind]()}</div>`;
}

function safeWebUrl(raw?:string):string{
  if(!raw) return '';
  try{
    const url=new URL(raw);
    return url.protocol==='https:'?url.href:'';
  }catch{return '';}
}
function safePostUrl(raw?:string):string{
  if(!raw) return '';
  try{
    const url=new URL(raw);
    if(url.protocol!=='https:') return '';
    if(!['x.com','www.x.com','twitter.com','www.twitter.com','mobile.twitter.com'].includes(url.hostname.toLowerCase())) return '';
    return url.href;
  }catch{return '';}
}
function activeCheckFinding(id:string,scope?:string):PostCheckFinding|undefined{
  if((!scope||scope==='link')&&linkReport){
    const hit=linkReport.findings.find(item=>item.id===id);
    if(hit) return hit;
  }
  if((!scope||scope==='draft')&&draftState.report && draftState.checkedText===draftState.text){
    const hit=draftState.report.findings.find(item=>item.id===id);
    if(hit) return hit;
  }
  const result=historyJob?.result;
  if((!scope||scope==='history')&&result?.ok && result.kind==='history'){
    const hit=result.report.findings.find(item=>item.id===id);
    if(hit) return hit;
  }
  return undefined;
}
function checkErrorText(result:{status:string;error:string}){
  const prefix=result.status==='forbidden'?'无权限：':
    result.status==='not-found'?'已删除或不存在：':
    result.status==='author-mismatch'?'作者不一致：':
    result.status==='unavailable'?'无法读取：':
    result.status==='budget'?'请求预算已用尽：':
    result.status==='aborted'?'检测已中止：':'';
  return prefix+result.error;
}
function officialStatusLabel(status:'notice'|'none'|'unavailable'){
  return status==='notice'?'发现 X 官方提示':status==='unavailable'?'官方提示不可用':'未发现 X 官方提示';
}
function exposureStatusLabel(status:string){
  switch(status){
    case 'not-applicable':return '不适用';
    case 'insufficient':return '样本不足';
    case 'normal':return '未见明显异常';
    case 'low':return '低于同类';
    case 'high':return '高于同类';
    case 'anomaly':return '发现曝光异常';
    default:return '待核实';
  }
}
function renderCheckFinding(finding:PostCheckFinding,draft=false){
  const ruleUrl=safeWebUrl(finding.ruleUrl)||PLATFORM_RULES_URL;
  const replacement=draft && draftState.checkedText===draftState.text
    ?replacementForDraft(draftState.text,draftState.checkedText,finding)
    :null;
  const postUrl=safePostUrl(finding.postUrl);
  const source=finding.source==='local'?'本地规则':'AI 辅助';
  return `<article class="checkFinding ${finding.level}">
    <header class="checkFindingHead">
      <span class="checkLevel ${finding.level}">${esc(riskLevelLabel(finding.level))}</span>
      <strong>${esc(riskCategoryLabel(finding.category))}</strong>
      <small class="checkSource">${esc(source)}</small>
    </header>
    <blockquote class="checkQuote${finding.quoteKind==='fallback'?'':' checkUserText'}">${esc(finding.quote)}</blockquote>
    <p class="checkReason"><b>原因</b><span>${esc(finding.reason)}</span></p>
    <p class="checkRuleText"><b>规则</b><span>${esc(finding.rule)}</span><a href="${esc(ruleUrl)}" target="_blank" rel="noopener noreferrer">查看规则</a></p>
    <p class="checkSuggestion"><b>建议</b><span>${esc(finding.suggestion)}</span></p>
    <div class="checkFindingActions">
      ${finding.suggestion?`<button type="button" class="checkSmallButton" data-copy-suggestion="${esc(finding.id)}">复制建议</button>`:''}
      ${replacement!==null?`<button type="button" class="checkReplace" data-replace-draft="${esc(finding.id)}">替换草稿</button>`:''}
      ${postUrl?`<a class="checkSmallButton" href="${esc(postUrl)}" target="_blank" rel="noopener noreferrer">打开原帖</a>`:''}
    </div>
  </article>`;
}
function renderHistoryStats(stats:HistoryCheckReport['stats']){
  const rows=[
    ['target','目标',stats.target],['read','已读',stats.read],['checked','已检',stats.checked],
    ['full','全文',stats.full],['excerpt','仅可读片段',stats.excerpt],['unavailable','不可读',stats.unavailable],
    ['skipped','跳过',stats.skipped],['failed','失败',stats.failed],['remaining','剩余',stats.remaining],
  ] as const;
  return `<div class="checkStats">${rows.map(([key,name,value])=>
    `<article data-check-stat="${key}"><span>${name}</span><b>${value}</b></article>`).join('')}</div>`;
}
function renderCheckExposure(report:PostCheckReport|HistoryCheckReport){
  const history=report.path==='history'?report as HistoryCheckReport:null;
  if(history){
    const exposure=history.exposure;
    return `<p class="checkStatusTag ${exposure.status}">${esc(exposureStatusLabel(exposure.status))}</p>
      <p>${esc(exposure.summary)}</p>
      ${exposure.anomalies.length?`<div class="checkExposureList">${exposure.anomalies.map(item=>{
        const url=safePostUrl(item.postUrl);
        return `<article><b>${esc(item.status==='low'?'低于同类':'高于同类')} · ${formatNumber(item.views)}</b><span>${esc(item.summary)}</span>
          ${url?`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">打开原帖</a>`:''}</article>`;
      }).join('')}</div>`:''}`;
  }
  const exposure=(report as PostCheckReport).exposure;
  const facts=[
    typeof exposure.views==='number'?`浏览 ${formatNumber(exposure.views)}`:null,
    typeof exposure.medianViews==='number'?`同类中位 ${formatNumber(exposure.medianViews)}`:null,
    exposure.sampleSize?`样本 ${exposure.sampleSize} 条`:null,
    exposure.comparableCount?`可比 ${exposure.comparableCount} 条`:null,
  ].filter((value): value is string => typeof value === 'string');
  return `<p class="checkStatusTag ${exposure.status}">${esc(exposureStatusLabel(exposure.status))}</p>
    <p>${esc(exposure.summary)}</p>
    ${facts.length?`<p class="checkExposureFacts">${facts.map(esc).join(' · ')}</p>`:''}`;
}
function renderCheckReport(report:PostCheckReport|HistoryCheckReport,options:{draft?:boolean;notice?:string}={}){
  const draft=options.draft===true || report.path==='draft';
  const history=report.path==='history';
  const historyReport=history?report as HistoryCheckReport:null;
  const postReport=historyReport?null:report as PostCheckReport;
  const postUrl=postReport
    ?safePostUrl(postReport.target?.url)||
      (postReport.target?.authorHandle&&postReport.target?.postId
        ?`https://x.com/${encodeURIComponent(postReport.target.authorHandle)}/status/${postReport.target.postId}`:'')
    :'';
  const scope=historyReport?historyReport.scopeLabel:postReport!.scope.checkedLabel;
  const targetLabel=historyReport
    ?`@${historyReport.account} · ${historyReport.rangeLabel}`
    :postReport?.target?.authorHandle
      ?`@${postReport.target.authorHandle}${postReport.target.postId?` · #${postReport.target.postId}`:''}`
      :'';
  const platformFindings=report.findings.filter(item=>item.category==='platform');
  const contentFindings=report.findings.filter(item=>item.category!=='platform');
  const emptyContent=historyReport&&historyReport.stats.read===0
    ?'尚未读取到历史帖'
    :report.path==='draft'
      ?'草稿为空，尚未检查。'
      :postReport?.scope.textChecked
        ?'本次已检查范围内未发现明显风险'
        :'未读取到可检查正文';
  const banner=historyReport
    ?!historyReport.complete
      ?`<p class="checkBanner warn">${historyReport.stopped
        ?`已停止，保留本次已完成的 ${historyReport.stats.read} 条（目标 ${historyReport.stats.target} 条未完成）。`
        :`本次未完成${historyReport.incompleteReason?`（${esc(historyReport.incompleteReason)}）`:''}，未取得 ${historyReport.stats.remaining} 条。`}</p>`
      :''
    :postReport?.sourceStatus==='truncated'||postReport?.scope.textKind==='excerpt'
      ?`<p class="checkBanner warn">${options.notice
        ?`${esc(options.notice)}；仅检查可读片段，未按全文通过。`
        :'仅检查可读片段，未按全文通过。'}</p>`
      :postReport?.scope.textKind==='unavailable'
        ?'<p class="checkBanner warn">未读取到正文：只检查了可读媒体说明和官方提示。</p>'
        :'';
  const truncatedNotice=historyReport?.findingsTruncated
    ?'<p class="checkBanner warn">风险条目超过 800 项，界面仅显示前 800 项；摘要数量包含全部命中项。</p>'
    :'';
  const exposureNotes=postReport?.exposure.notes??[];
  return `<div class="checkReport ${report.path}" data-check-scope="${report.path}">
    <div class="checkReportHead">
      <div>
        <h3>${history?'历史检测结果':draft?'草稿检查结果':'链接检测结果'}</h3>
        <p class="checkSummary">${esc(report.summary)}</p>
      </div>
      ${postUrl?`<a class="checkOpenPost" href="${esc(postUrl)}" target="_blank" rel="noopener noreferrer">打开原帖</a>`:''}
    </div>
    <p class="checkMeta">${[scanDate(Date.parse(report.checkedAt)),targetLabel,scope].filter(Boolean).map(esc).join(' · ')}</p>
    ${banner}
    ${truncatedNotice}
    ${historyReport?renderHistoryStats(historyReport.stats):''}
    <div class="checkColumns">
      <section class="checkColumn checkOfficial">
        <h4>X 官方提示</h4>
        <p class="checkStatusTag ${report.official.status}">${esc(officialStatusLabel(report.official.status))}</p>
        <p>${esc(report.official.summary)}</p>
        ${report.official.notices.length?`<ul class="checkOfficialList">${report.official.notices.map(notice=>
          `<li class="checkOfficialNotice checkUserText">${esc(notice)}</li>`).join('')}</ul>`:''}
        ${platformFindings.map(item=>renderCheckFinding(item,false)).join('')}
        <a class="checkRuleLink" href="${esc(safeWebUrl(report.official.url)||PLATFORM_RULES_URL)}" target="_blank" rel="noopener noreferrer">查看 X 官方规则</a>
      </section>
      <section class="checkColumn checkContent">
        <h4>内容风险</h4>
        ${contentFindings.length
          ?contentFindings.map(item=>renderCheckFinding(item,draft)).join('')
          :`<p class="checkEmpty">${esc(emptyContent)}</p>`}
      </section>
      <section class="checkColumn checkExposure">
        <h4>曝光表现</h4>
        ${renderCheckExposure(report)}
      </section>
    </div>
    ${exposureNotes.length?`<section class="checkContext"><h4>曝光背景</h4><ul class="checkContextNotes">${exposureNotes.map(note=>`<li>${esc(note)}</li>`).join('')}</ul></section>`:''}
    <ul class="checkNotes">${report.notes.filter(Boolean).map(note=>`<li>${esc(note)}</li>`).join('')}</ul>
  </div>`;
}
function checkModeLabel(mode:CheckMode){
  return mode==='link'?'链接':mode==='history'?'历史':mode==='draft'?'草稿':'历史记录';
}
function linkSection(){
  const busy=linkBusy||!!historyJob?.busy;
  const hint=!account?'请先打开已登录的 X 页面。':paused?'采集已暂停，请先恢复采集。':'只读取当前账号有权查看的帖子，不会访问可疑链接，也不会发布内容。';
  return `<section class="checkPanel">
    <p class="checkHint">${hint}</p>
    <form id="linkCheckForm" class="checkForm" novalidate>
      <label for="postLinkInput">X 帖子链接</label>
      <div class="checkInputRow">
        <input id="postLinkInput" type="url" inputmode="url" autocomplete="off" spellcheck="false"
          placeholder="https://x.com/user/status/..." value="${esc(linkInput)}" ${linkBusy?'disabled':''}>
        <button type="submit" class="scan" ${busy?'disabled':''}>${linkBusy?'检测中':'检测链接'}</button>
      </div>
    </form>
    <p id="linkProgress" class="checkProgress" role="status">${linkBusy?esc(linkJob?.progress?.phase||linkJob?.message||'正在检测'):''}</p>
    ${linkError?`<p class="checkError" role="alert">${esc(linkError)}</p>`:''}
    <div id="linkResult">
      ${linkReport?renderCheckReport(linkReport,{notice:linkNotice}):''}
    </div>
  </section>`;
}
function historyStartDisabled(){
  return !account||paused||!!historyJob?.busy||linkBusy;
}
function historyProgressSection(){
  if(historyError) return `<p class="checkError" role="alert">${esc(historyError)}</p>`;
  const job=historyJob;
  if(!job?.busy) return '';
  const progress=job.progress;
  const fields=[
    ['target','目标'],['read','已读'],['checked','已检'],['full','全文'],['excerpt','摘要'],
    ['unavailable','不可读'],['skipped','跳过'],['failed','失败'],['remaining','剩余'],
  ] as const;
  const stats=progress?fields.filter(([key])=>typeof progress[key]==='number').map(([key,name])=>
    `<span>${name} <b>${progress[key]}</b></span>`).join(''):'';
  return `<div class="checkProgressCard">
    <div class="checkProgressHead"><b>${esc(job.message||'检测中')}</b><span>历史检测</span></div>
    ${stats?`<div class="checkProgressStats">${stats}</div>`:''}
    ${job.stopping?'<p class="checkHint">正在停止，等待本轮已完成结果。</p>':''}
  </div>`;
}
function historyResultSection(){
  const result=historyJob?.result;
  if(result){
    if(result.ok && result.kind==='history') return renderCheckReport(result.report);
    if(!result.ok) return `<p class="checkError" role="alert">${esc(checkErrorText(result))}</p>`;
  }
  if(historyJob?.busy||historyError) return '';
  return `<p class="checkHint">选择目标数量和时间范围后开始检测。未读取到的帖子不会记为通过。</p>`;
}
function historySection(){
  const targets:[typeof historyTarget,string][]=[['20','20 条'],['100','100 条'],['500','500 条'],['custom','自定义']];
  const ranges:[typeof historyRange,string][]=[['7','近 7 天'],['30','近 30 天'],['90','近 90 天'],['custom','自定义']];
  return `<section class="checkPanel">
    ${!account?'<p class="checkHint">请先打开已登录的 X 页面。</p>':paused?'<p class="checkHint">采集已暂停，请先恢复采集。</p>':''}
    <div class="checkControls">
      <div class="checkControlBlock">
        <span class="checkLabel">目标数量</span>
        <div class="segment checkSegment">${targets.map(([value,name])=>
          `<button type="button" data-history-target="${value}" class="${historyTarget===value?'on':''}" aria-pressed="${historyTarget===value}">${name}</button>`).join('')}</div>
        ${historyTarget==='custom'?`<label class="checkSmallField">自定义数量
          <input id="historyCustomCount" type="number" min="1" max="500" step="1" value="${esc(historyCustomCount)}"></label>`:''}
      </div>
      <div class="checkControlBlock">
        <span class="checkLabel">时间范围</span>
        <div class="segment checkSegment">${ranges.map(([value,name])=>
          `<button type="button" data-history-range="${value}" class="${historyRange===value?'on':''}" aria-pressed="${historyRange===value}">${name}</button>`).join('')}</div>
        ${historyRange==='custom'?`<div class="checkDateRange">
          <label class="checkSmallField">开始日期<input id="historyFrom" type="date" value="${esc(historyStartDate)}"></label>
          <label class="checkSmallField">结束日期<input id="historyTo" type="date" value="${esc(historyTo)}"></label>
        </div>`:''}
      </div>
      <div class="checkActions">
        <button type="button" id="startHistoryCheck" class="scan" ${historyStartDisabled()?'disabled':''}>开始检测</button>
        <button type="button" id="stopHistoryCheck" class="actionButton" ${!historyJob?.busy||historyJob.stopping?'disabled':''}>停止检测</button>
      </div>
    </div>
    <div id="historyProgress" role="status" aria-live="polite">${historyProgressSection()}</div>
    <div id="historyResultArea">${historyResultSection()}</div>
  </section>`;
}
function draftResultSection(){
  const report=draftState.report;
  if(!report){
    const hint=!draftState.text
      ?'输入草稿后会在本机检查，内容不会上传或写入历史。'
      :!settings.draftAutoCheck&&!settings.draftManualCheck
        ?'草稿检测已关闭，可在设置中开启。'
        :!settings.draftAutoCheck
          ?'自动检查已关闭，可点击手动检查。'
          :'停止输入片刻后自动检查，也可以点击手动检查。';
    return `<p class="checkHint">${hint}</p>`;
  }
  if(draftState.checkedText!==draftState.text) return '<p class="checkHint">草稿已变化，旧建议已丢弃。</p>';
  const highRisk=settings.draftPublishWarning&&draftHasHighRisk(report);
  return `${highRisk?`<div class="checkRiskBanner" role="alert"><b>发布前提醒</b><span>发现高风险表述，请核对后再发布。本工具不会拦截或自动修改发布内容。</span></div>`:''}
    ${renderCheckReport(report,{draft:true})}`;
}
function draftSection(){
  const enabled=(value:boolean)=>value?'开启':'关闭';
  return `<section class="checkPanel">
    <div class="checkDraftTools">
      <span class="checkHint">草稿只存在于当前页面内存，不写入存储、历史、通知或备份。</span>
      <button type="button" id="checkDraftNow" class="actionButton" ${settings.draftManualCheck?'':'disabled'}>手动检查</button>
    </div>
    <label class="checkLabel" for="draftInput">草稿内容</label>
    <textarea id="draftInput" class="checkDraftInput" rows="8" spellcheck="false"
      placeholder="输入要发布的内容…">${esc(draftState.text)}</textarea>
    <div id="draftResultArea" class="checkDraftResult">${draftResultSection()}</div>
    <p class="checkHint">自动检查：${enabled(settings.draftAutoCheck)} · 手动检查：${enabled(settings.draftManualCheck)} · 发布前提醒：${enabled(settings.draftPublishWarning)}
      <button type="button" class="checkLinkButton" data-tab="settings">调整</button></p>
  </section>`;
}
function checkLogSection(){
  if(!checkReports.length){
    return `<section class="checkPanel">${emptyView('还没有检测记录','完成链接或历史检测后，报告摘要会保存在这里。')}</section>`;
  }
  return `<section class="checkLog">${checkReports.map((item,index)=>{
    const counts=item.counts;
    const path=item.path==='history'?'历史检测':'链接检测';
    const state=item.path==='history'
      ?item.stopped?'已停止 · 未完成':item.complete?'已完成':'未完成'
      :'已完成';
    const url=safePostUrl(item.postUrl);
    return `<details class="checkLogItem" id="checkLog-${index}">
      <summary>
        <span><b>${path}</b><small>${esc(scanDate(Date.parse(item.at)))} · ${state}</small></span>
        <span class="checkLogCounts">
          <i class="high">高 ${counts.high}</i><i class="medium">中 ${counts.medium}</i>
          <i class="low">低 ${counts.low}</i><i class="info">提示 ${counts.info}</i>
        </span>
      </summary>
      <div class="checkLogBody">
        <p>${esc(item.summary)}</p>
        <p class="checkMeta">${esc(item.scopeLabel)}</p>
        ${item.stats?renderHistoryStats(item.stats):''}
        ${item.findingsTruncated?'<p class="checkMeta">风险条目超过 800 项，历史记录仅显示摘要。</p>':''}
        ${item.categories?.length?`<p class="checkMeta">风险类别：${item.categories.map(category=>esc(riskCategoryLabel(category))).join('、')}</p>`:''}
        ${url?`<a class="checkLinkButton" href="${esc(url)}" target="_blank" rel="noopener noreferrer">打开原帖</a>`:''}
      </div>
    </details>`;
  }).join('')}</section>`;
}
function checkModeContent(){
  return checkMode==='link'?linkSection():
    checkMode==='history'?historySection():
    checkMode==='draft'?draftSection():checkLogSection();
}
function checkView(){
  const modes:CheckMode[]=['link','history','draft','log'];
  return `<div class="section-head"><h2>帖子检测</h2><span>${account?'@'+esc(account):'本机检测'}</span></div>
    <div id="checkPage" class="checkPage">
      <div class="checkModes segment" role="group" aria-label="检测类型">${modes.map(mode=>
        `<button type="button" data-check-mode="${mode}" class="${checkMode===mode?'on':''}" aria-pressed="${checkMode===mode}">${checkModeLabel(mode)}</button>`).join('')}</div>
      <div id="checkModeArea">${checkModeContent()}</div>
    </div>`;
}
function localizeCheck(root:Element|null){
  if(root && english(settings)) localize(root);
}
function renderCheckModeArea(){
  const host=document.querySelector<HTMLElement>('#checkModeArea');
  if(!host||tab!=='check') return;
  host.innerHTML=checkModeContent();
  localizeCheck(host);
}
function renderDraftResultArea(){
  const host=document.querySelector<HTMLElement>('#draftResultArea');
  if(!host) return;
  host.innerHTML=draftResultSection();
  localizeCheck(host);
}
function renderCheckLogArea(){
  if(tab!=='check'||checkMode!=='log') return;
  const host=document.querySelector<HTMLElement>('#checkModeArea');
  if(!host) return;
  host.innerHTML=checkLogSection();
  localizeCheck(host);
}
function updateHistoryDom(){
  if(tab!=='check'||checkMode!=='history') return;
  const progress=document.querySelector<HTMLElement>('#historyProgress');
  if(progress){
    progress.innerHTML=historyProgressSection();
    localizeCheck(progress);
  }
  const result=document.querySelector<HTMLElement>('#historyResultArea');
  if(result){
    result.innerHTML=historyResultSection();
    localizeCheck(result);
  }
  const start=document.querySelector<HTMLButtonElement>('#startHistoryCheck');
  if(start) start.disabled=historyStartDisabled();
  const stop=document.querySelector<HTMLButtonElement>('#stopHistoryCheck');
  if(stop) stop.disabled=!historyJob?.busy||historyJob.stopping;
}
function resetCheckState(){
  linkToken++;
  linkBusy=false;
  linkJob=null;
  linkInput='';
  linkReport=null;
  linkNotice='';
  linkError='';
  window.clearTimeout(linkPollTimer);
  draftState.token++;
  draftState.text='';
  draftState.checkedText='';
  draftState.report=null;
  window.clearTimeout(draftState.timer);
  draftState.timer=0;
  historyToken++;
  historyTarget='100';
  historyCustomCount='';
  historyRange='30';
  historyStartDate='';
  historyTo='';
  historyJob=null;
  historyError='';
  window.clearTimeout(historyPollTimer);
  linkAppliedJobId=0;
  historyAppliedJobId=0;
  checkReports=[];
}
function scheduleDraftCheck(){
  window.clearTimeout(draftState.timer);
  draftState.timer=0;
  if(!settings.draftAutoCheck) return;
  draftState.timer=window.setTimeout(()=>{
    draftState.timer=0;
    runDraftCheck(false);
  },DRAFT_CHECK_DELAY_MS);
}
function runDraftCheck(manual=false){
  if(manual&&!settings.draftManualCheck) return;
  if(!manual&&!settings.draftAutoCheck) return;
  window.clearTimeout(draftState.timer);
  draftState.timer=0;
  const token=++draftState.token;
  const text=draftState.text;
  const report=checkDraft(text);
  if(token!==draftState.token||draftState.text!==text) return;
  draftState.checkedText=text;
  draftState.report=report;
  renderDraftResultArea();
}
async function copyText(value:string){
  try{
    await navigator.clipboard.writeText(value);
    return true;
  }catch{
    const area=document.createElement('textarea');
    area.value=value;
    area.style.position='fixed';
    area.style.opacity='0';
    document.body.append(area);
    area.select();
    let ok=false;
    try{ok=document.execCommand('copy');}catch{ok=false;}
    area.remove();
    return ok;
  }
}
async function copySuggestion(id:string){
  const scope=document.querySelector<HTMLElement>('[data-copy-suggestion="'+CSS.escape(id)+'"]')
    ?.closest<HTMLElement>('.checkReport')?.dataset.checkScope;
  const finding=activeCheckFinding(id,scope);
  if(!finding?.suggestion) return;
  const ok=await copyText(label(finding.suggestion));
  const feedback=document.querySelector<HTMLElement>('[role=status]');
  if(!feedback) return;
  const text=label(ok?'已复制建议':'复制失败，请手动选择建议文字');
  feedback.textContent=text;
  window.setTimeout(()=>{if(feedback.textContent===text) feedback.textContent='';},1800);
}
function applyLinkSnapshot(snapshot:CheckSnapshot){
  const result=snapshot.result;
  if(!result) return false;
  if(snapshot.id && snapshot.id===linkAppliedJobId) return false;
  linkAppliedJobId=snapshot.id??0;
  linkBusy=false;
  linkJob=null;
  if(result.ok&&result.kind==='post'){
    linkReport=result.report;
    linkError='';
    linkNotice=result.notice||(result.truncated?'正文不完整：仅检查可读片段，未按全文通过。':'');
  }else{
    linkReport=null;
    linkNotice='';
    linkError=!result.ok?checkErrorText(result):'检测结果类型不符';
  }
  if(checkMode==='link') renderCheckModeArea();
  else if(checkMode==='history') updateHistoryDom();
  return true;
}
async function pollLinkJob(accountName:string,token:number){
  const snapshot=await browser.runtime.sendMessage({type:'checkStatus',account:accountName}).catch(()=>null) as CheckSnapshot|null;
  if(token!==linkToken||accountName!==account) return;
  if(!snapshot){
    linkBusy=false;
    linkJob=null;
    linkError='检测中断，请重试';
    if(checkMode==='link') renderCheckModeArea();
    else if(checkMode==='history') updateHistoryDom();
    return;
  }
  linkJob=snapshot;
  const progress=document.querySelector<HTMLElement>('#linkProgress');
  if(progress){
    progress.textContent=label(snapshot.progress?.phase||snapshot.message||'正在检测');
  }
  if(snapshot.result){
    applyLinkSnapshot(snapshot);
    return;
  }
  if(!snapshot.busy){
    linkBusy=false;
    linkJob=null;
    linkError='检测已中止';
    if(checkMode==='link') renderCheckModeArea();
    else if(checkMode==='history') updateHistoryDom();
    return;
  }
  linkPollTimer=window.setTimeout(()=>void pollLinkJob(accountName,token),300);
}
async function runLinkCheck(){
  if(linkBusy) return;
  const parsed=parsePostUrl(linkInput);
  linkError='';
  linkNotice='';
  linkReport=null;
  if(!parsed.ok){
    linkError='无效链接：'+parsed.error;
    if(checkMode==='link') renderCheckModeArea();
    return;
  }
  if(!account){
    linkError='请先打开已登录的 X 页面';
    if(checkMode==='link') renderCheckModeArea();
    return;
  }
  if(paused){
    linkError='采集已暂停，请先恢复采集';
    if(checkMode==='link') renderCheckModeArea();
    return;
  }
  if(historyJob?.busy){
    linkError='历史检测正在进行，请等待结束或先停止';
    if(checkMode==='link') renderCheckModeArea();
    return;
  }
  const token=++linkToken;
  linkBusy=true;
  linkJob={busy:true,stopping:false,kind:'post',account,progress:null,message:'准备读取帖子'};
  if(checkMode==='link') renderCheckModeArea();
  const started=await browser.runtime.sendMessage({
    type:'postCheck',account,postId:parsed.postId,...(parsed.author?{author:parsed.author}:{}),
  }).catch(()=>null) as ({ok:true}&CheckSnapshot)|{ok:false;error:string}|null;
  if(token!==linkToken) return;
  if(!started||!started.ok){
    linkBusy=false;
    linkJob=null;
    linkError=started&&'error' in started?started.error:'无法启动检测，请刷新页面后重试';
    if(checkMode==='link') renderCheckModeArea();
    return;
  }
  linkJob=started;
  linkAppliedJobId=0;
  void pollLinkJob(account,token);
}
function resolveHistoryParams():
  |{ok:true;count:number;sinceMs:number;untilMs?:number;rangeLabel:string}
  |{ok:false;error:string}{
  const count=historyTarget==='custom'?Number(historyCustomCount):Number(historyTarget);
  if(!Number.isSafeInteger(count)||count<1||count>500) return {ok:false,error:'目标数量需为 1–500 的整数'};
  if(historyRange==='custom'){
    const from=Date.parse(historyStartDate+'T00:00:00');
    const to=Date.parse(historyTo+'T23:59:59.999');
    if(!historyStartDate||!historyTo||!Number.isFinite(from)||!Number.isFinite(to)) return {ok:false,error:'请选择有效的开始和结束日期'};
    if(to<from) return {ok:false,error:'结束日期不能早于开始日期'};
    return {ok:true,count,sinceMs:from,untilMs:to,rangeLabel:`${historyStartDate} 至 ${historyTo}`};
  }
  const days=Number(historyRange);
  return {ok:true,count,sinceMs:Date.now()-days*86400000,rangeLabel:`最近 ${days} 天`};
}
async function pollHistoryJob(accountName:string,token:number){
  const snapshot=await browser.runtime.sendMessage({type:'checkStatus',account:accountName}).catch(()=>null) as CheckSnapshot|null;
  if(token!==historyToken||accountName!==account) return;
  if(!snapshot){
    historyJob=null;
    historyError='检测中断，请重试';
    updateHistoryDom();
    if(checkMode==='link') renderCheckModeArea();
    return;
  }
  historyJob=snapshot;
  if(snapshot.result){
    if(!snapshot.id||snapshot.id!==historyAppliedJobId){
      historyAppliedJobId=snapshot.id??0;
      updateHistoryDom();
      if(checkMode==='link') renderCheckModeArea();
    }
    return;
  }
  updateHistoryDom();
  if(!snapshot.busy){
    historyJob=null;
    historyError='检测已中止';
    updateHistoryDom();
    if(checkMode==='link') renderCheckModeArea();
    return;
  }
  historyPollTimer=window.setTimeout(()=>void pollHistoryJob(accountName,token),300);
}
async function startHistoryCheck(){
  if(historyJob?.busy||linkBusy) return;
  historyError='';
  const params=resolveHistoryParams();
  if(!params.ok){
    historyError=params.error;
    updateHistoryDom();
    return;
  }
  if(!account){
    historyError='请先打开已登录的 X 页面';
    updateHistoryDom();
    return;
  }
  if(paused){
    historyError='采集已暂停，请先恢复采集';
    updateHistoryDom();
    return;
  }
  const token=++historyToken;
  historyJob={busy:true,stopping:false,kind:'history',account,progress:null,message:'准备读取历史帖'};
  updateHistoryDom();
  const started=await browser.runtime.sendMessage({
    type:'historyCheck',account,count:params.count,sinceMs:params.sinceMs,
    ...(params.untilMs!==undefined?{untilMs:params.untilMs}:{}),
    rangeLabel:params.rangeLabel,
  }).catch(()=>null) as ({ok:true}&CheckSnapshot)|{ok:false;error:string}|null;
  if(token!==historyToken) return;
  if(!started||!started.ok){
    historyJob=null;
    historyError=started&&'error' in started?started.error:'无法启动检测，请刷新页面后重试';
    updateHistoryDom();
    if(checkMode==='link') renderCheckModeArea();
    return;
  }
  historyJob=started;
  historyAppliedJobId=0;
  updateHistoryDom();
  void pollHistoryJob(account,token);
}
async function resumeCheckFromBackground(accountName:string){
  if(!accountName||tab!=='check'||checkResumeBusy) return;
  checkResumeBusy=true;
  try{
    const snapshot=await browser.runtime.sendMessage({type:'checkStatus',account:accountName})
      .catch(()=>null) as CheckSnapshot|null;
    if(!snapshot||accountName!==account||tab!=='check') return;
    if(snapshot.kind==='post'){
      if(snapshot.busy){
        if(linkBusy||linkJob?.busy) return;
        linkAppliedJobId=0;
        linkBusy=true;
        linkError='';
        linkJob=snapshot;
        if(checkMode==='link') renderCheckModeArea();
        else if(checkMode==='history') updateHistoryDom();
        const token=++linkToken;
        void pollLinkJob(accountName,token);
      }else if(snapshot.result&&(!snapshot.id||snapshot.id!==linkAppliedJobId)){
        linkJob=snapshot;
        applyLinkSnapshot(snapshot);
      }
      return;
    }
    if(snapshot.kind==='history'){
      if(snapshot.busy){
        if(historyJob?.busy) return;
        historyAppliedJobId=0;
        historyError='';
        historyJob=snapshot;
        updateHistoryDom();
        if(checkMode==='link') renderCheckModeArea();
        const token=++historyToken;
        void pollHistoryJob(accountName,token);
      }else if(snapshot.result&&(!snapshot.id||snapshot.id!==historyAppliedJobId)){
        historyJob=snapshot;
        historyAppliedJobId=snapshot.id??0;
        updateHistoryDom();
        if(checkMode==='link') renderCheckModeArea();
      }
    }
  }finally{
    checkResumeBusy=false;
  }
}
async function stopHistoryCheck(){
  if(!account||!historyJob?.busy||historyJob.stopping) return;
  historyJob={...historyJob,stopping:true,message:'正在停止'};
  updateHistoryDom();
  await browser.runtime.sendMessage({type:'stopCheck',account}).catch(()=>false);
}
function replaceDraftFinding(id:string){
  const report=draftState.report;
  if(!report||draftState.checkedText!==draftState.text) return;
  const finding=report.findings.find(item=>item.id===id);
  if(!finding) return;
  const replacement=replacementForDraft(draftState.text,draftState.checkedText,finding);
  if(replacement===null) return;
  const nextText=english(settings)
    ?replacement.replaceAll('[已移除可疑链接，请核对来源]','[Suspicious link removed; verify the source]')
    :replacement;
  draftState.token++;
  draftState.text=nextText;
  draftState.checkedText='';
  draftState.report=null;
  const input=document.querySelector<HTMLTextAreaElement>('#draftInput');
  if(input) input.value=nextText;
  renderDraftResultArea();
  if(settings.draftAutoCheck) scheduleDraftCheck();
}

function settingsView(): string {
  const omit = omitMultiplier(enrich(feed()),settings.mode);
  const w = weightsFor(settings.mode, false, omit, settings.weights);
  const maxW = Math.max(...Object.values(w));
  return `
    <div class="section-head"><h2>设置</h2>
      <a class="feedback" href="https://hcn96doucmlr.feishu.cn/share/base/shrcnyKNXKrHfZPvT46NBKaqzUd" target="_blank" rel="noopener noreferrer" title="在新标签页打开飞书表单">意见反馈
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7M7 7h10v10"/></svg>
      </a>
    </div>
    <div class="settings"><section class="sheet"><h3>关系操作</h3>
    <p class="disclaimer">回关、关注和取关会复用当前已登录 X 页面静默完成，不打开新标签，也不切换页面。白名单、忽略和备注只保存在本机，不会修改 X。</p>
    <p class="disclaimer">批量操作过多可能导致账号受限，请按需逐个使用。</p>
    </section>${displayView(settings)}
    <section class="sheet checkSettings"><h3>帖子检测</h3>
    <label class="auto"><span>草稿自动检查<small>停止输入片刻后在本地检查</small></span><input type="checkbox" data-toggle="draftAutoCheck" ${settings.draftAutoCheck?'checked':''}></label>
    <label class="auto"><span>草稿手动检查<small>允许点击按钮立即检查</small></span><input type="checkbox" data-toggle="draftManualCheck" ${settings.draftManualCheck?'checked':''}></label>
    <label class="auto"><span>发布前高风险提醒<small>发现高风险时显示醒目提醒，不拦截发布</small></span><input type="checkbox" data-toggle="draftPublishWarning" ${settings.draftPublishWarning?'checked':''}></label>
    <p class="disclaimer">草稿检测只在本机当前页面运行，不上传、不改写，也不写入历史或备份。</p>
    </section>
    <details id="filterOptions"><summary>高级筛选</summary>${filtersView(settings)}</details>
    <details id="scoreOptions"><summary>评分与爆款规则</summary><section class="sheet"><h3>评分模式</h3>
    <div class="segment vertical">${(Object.keys(modeNames) as Mode[]).map(m =>
      `<button data-mode="${m}" class="${settings.mode === m ? 'on' : ''}"><b>${modeNames[m]}</b></button>`).join('')}</div>
    <small>${modeDesc[settings.mode]}</small>
    <label class="field-label">当前权重${omit?'（暂不计倍数）':''}</label>
    <div class="weights">${Object.entries(w).map(([k, value]) =>
      `<div><span>${k === 'speed' ? '增长速度' : k === 'multiplier' ? '浏览倍数' : k === 'freshness' ? '新鲜度' : '互动率'}</span><i style="width:${(value / maxW) * 100}%"></i><b>${Math.round(value * 100)}%</b></div>`).join('')}</div>
    </section><section class="sheet"><h3>标签门槛</h3>
    <div class="fields">
      <label>低粉上限（小于）<input type="number" data-key="lowFanMax" value="${settings.lowFanMax}" min="0" required /></label>
      <label>倍数下限（大于）<input type="number" data-key="multiplierMin" step="any" value="${settings.multiplierMin}" min="0" required /></label>
      <label>低粉爆款浏览下限<input type="number" data-key="hotViewsMin" value="${settings.hotViewsMin}" min="0" required /></label>
      <label>爆发小时上限<input type="number" data-key="burstHours" step="any" value="${settings.burstHours}" min="0" required></label>
      <label>低粉爆款最大发帖小时<input type="number" data-key="hotHours" step="any" min="0" required value="${settings.hotHours}"></label>
      <label>早期浏览下限<input type="number" data-key="earlyViews" min="0" required value="${settings.earlyViews}"></label>
      <label>早期均速下限<input type="number" data-key="earlySpeed" min="0" required value="${settings.earlySpeed}"></label>
      <label>超级爆款浏览下限<input type="number" data-key="megaViews" min="0" required value="${settings.megaViews}"></label>
      </div>
    ${rulesView(settings)}</section><button class="reset" data-reset="1">恢复默认评分和门槛</button></details><details id="backupOptions"><summary>备份与迁移</summary><section class="sheet">
    <h3>完整备份和旧数据导入</h3>
    <p class="disclaimer">更新扩展目录、重装浏览器或清除扩展数据前，可导出完整备份。这里也支持导入 X 互关检测助手的 JSON 备份，用它的历史互关快照恢复“取关了我”。</p>
    <div class="backupActions">
      <button type="button" class="actionButton" id="exportBackup"${backupBusy?' disabled':''}>导出完整备份</button>
      <label class="actionButton" id="importBackup" for="backupFile"${backupBusy?' aria-disabled="true"':''}>导入备份</label>
      <input id="backupFile" class="backupFile" type="file" accept="application/json,.json">
    </div>
    ${backupMessage?`<p class="disclaimer backupStatus${backupError?' error':''}" role="status">${esc(backupMessage)}</p>`:''}
    </section></details><details id="storageOptions"><summary>清理记录</summary>
    <button class="reset" id="clear" ${paused && account ? '' : 'disabled'}>清除当前账号的本地记录</button>
    <button class="reset" id="clearAll" ${paused?'':'disabled'}>清除全部账号和旧版记录</button>
    <p class="disclaimer">先暂停采集。清除操作保留设置，无法撤销。</p>
    <p class="disclaimer">设置只存在此浏览器。改门槛只影响本地判定。</p></details></div>`;
}

let page = 'feed';
type Total={count:number;approx:boolean;at:number};
let total:Total|undefined;
const inPanel=location.search==='?panel';
const canPanel=supportsSidePanel(browser);
document.documentElement.classList.toggle('side',inPanel);
function totalText(){
  return total?(total.approx?'≈':'')+formatNumber(total.count):'—';
}
let people: Person[] = [];
let metas:MetaMap={};
let mutualBaseline:MutualBaseline|undefined;
let filter = 'all';
let search = '';
let selected = '';
let limit=50;
let showIgnored=false;
let onlyWhitelist=false;
let editingNote:string|null=null;
type Category=
  |'overview'|'unfollowed'|'abnormal'|'nonFollowback'
  |'notFollowedBack'|'mutual'|'following'|'followers'|'history';
type PersonCategory=Exclude<Category,'overview'|'history'>;
type ActionCategory='unfollowed'|'abnormal'|'nonFollowback'|'notFollowedBack';
type RelationState={
  snapshot:Snapshot;previous?:Snapshot;complete:boolean;classification:Classification;
};
type RelationPerson=Person&{reasons?:AbnormalMember['reasons']};
const categoryInfo:Array<{key:Category;label:string;group:string;desc:string}>= [
  {key:'overview',label:'总览',group:'overview',desc:'扫描结果和关系数量汇总。'},
  {key:'unfollowed',label:'取关了我',group:'lost',desc:'历史真互关中，你仍关注、对方当前不再关注你的账号。'},
  {key:'abnormal',label:'账号异常',group:'abnormal',desc:'仅列明确受限或关注数为 0 的账号，关注数为 0 不代表封号。'},
  {key:'nonFollowback',label:'对方未回关',group:'outgoing',desc:'你关注了对方，对方没有关注你。'},
  {key:'notFollowedBack',label:'我未回关',group:'incoming',desc:'对方关注了你，你没有回关。'},
  {key:'mutual',label:'真互关',group:'mutual',desc:'你和对方互相关注。'},
  {key:'following',label:'全部关注',group:'following',desc:'你当前正在关注的账号。'},
  {key:'followers',label:'全部粉丝',group:'followers',desc:'当前关注你的账号。'},
  {key:'history',label:'历史',group:'history',desc:'最多保留最近 60 次完整扫描的统计。'},
];
const categoryByGroup:Record<string,Category>={
  overview:'overview',lost:'unfollowed',unfollowed:'unfollowed',abnormal:'abnormal',
  outgoing:'nonFollowback',nonFollowback:'nonFollowback',
  incoming:'notFollowedBack',notFollowedBack:'notFollowedBack',
  mutual:'mutual',following:'following',followers:'followers',
  added:'followers',history:'history',
};
let category:Category='followers';
let historyLists:Snapshot[]=[];
let partialList:Snapshot|undefined;
let historySummaries:ScanSummary[]=[];
const roleNames = {blue:'蓝 V',none:'非蓝 V',unknown:'认证未知',other:'其他认证'};

let relationStateCache:{
  first?:Snapshot;second?:Snapshot;partial?:Snapshot;people?:Person[];
  baseline?:MutualBaseline;value:RelationState|null;
}|null=null;
function currentRelationState():RelationState|null{
  const first=historyLists[0],second=historyLists[1],partial=partialList;
  if(relationStateCache&&relationStateCache.first===first&&relationStateCache.second===second&&
     relationStateCache.partial===partial&&relationStateCache.people===people&&
     relationStateCache.baseline===mutualBaseline) return relationStateCache.value;
  const snapshot=first??partial;
  // The first 0.1.15 scan already writes an explicit baseline record. Only
  // older storage without that record may migrate mutual flags from people.
  const legacy=snapshot&&!mutualBaseline?legacyMutualIds(people,snapshot):[];
  const baseline=snapshot?{
    ids:validMutualIds([...(mutualBaseline?.ids??[]),...legacy]),
    established:mutualBaseline?.established===true||(!mutualBaseline&&legacy.length>0),
  }:undefined;
  const value=snapshot?{
    snapshot,
    previous:first?second:undefined,
    complete:!!first,
    classification:classifyRelations(snapshot,first?second:undefined,!!first,baseline),
  }:null;
  relationStateCache={first,second,partial,people,baseline:mutualBaseline,value};
  return value;
}
function newerPartialExists(){
  return !!(historyLists[0]&&partialList&&partialList.at>historyLists[0].at);
}
function personTime(p: Person) {
  const date = new Date(p.followed ?? p.discovered);
  const day = date.toDateString()===new Date().toDateString() ? '' : (date.getMonth()+1)+'/'+date.getDate()+' ';
  return day+date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
}
function relation(p: Person) {
  return p.mutual===null ? '关系未知' : p.mutual ? '互相关注' : '未回关';
}
function face(name:string,avatar?:string) {
  const url=officialAvatar(avatar);
  const initial=esc(Array.from(name)[0]?.toUpperCase()||'?');
  return `<span class="face" aria-hidden="true">${initial}${url?`<img src="${esc(url)}" referrerpolicy="no-referrer" crossorigin="anonymous" alt="" loading="lazy">`:''}</span>`;
}
function personHeader(p:Person) {
  return `${face(p.name||p.handle,p.avatar)}
    <span class="identity"><b>${esc(p.name||p.handle)}</b> <span class="chip ${p.badge==='blue'?'blue':'muted'}">${label(roleNames[p.badge])}</span>
    ${whitePerson(p)?'<span class="chip white">'+label('白名单')+'</span>':''}${ignoredPerson(p)?'<span class="chip ignored">'+label('已忽略')+'</span>':''}
    <small>@${esc(p.handle)}</small></span>`;
}
let following='';
let followRevision=0;
let followPoll=0;
type FollowStatus={
  target:string;busy:boolean;ok?:boolean;intent?:'followBack'|'follow'|'unfollow';at:number;
};
function clearFollowPoll(){
  if(followPoll){window.clearTimeout(followPoll);followPoll=0;}
}
function validFollowStatus(value:unknown):value is FollowStatus{
  if(!value||typeof value!=='object') return false;
  const status=value as Partial<FollowStatus>;
  return typeof status.target==='string'&&status.target.length>0&&
    typeof status.busy==='boolean'&&typeof status.at==='number'&&Number.isFinite(status.at);
}
function followStatusFromBackground(user:string){
  return new Promise<FollowStatus|null|undefined>(resolve=>{
    const timer=window.setTimeout(()=>resolve(undefined),1500);
    void browser.runtime.sendMessage({type:'followStatus',account:user}).then(value=>{
      window.clearTimeout(timer);
      if(value===undefined) resolve(undefined);
      else if(value===null||validFollowStatus(value)) resolve(value);
      else resolve(undefined);
    },()=>{
      window.clearTimeout(timer);
      resolve(undefined);
    });
  });
}
async function restoreFollow(){
  clearFollowPoll();
  const id=++followRevision;
  const user=account;
  if(!user) return;
  const key='follow:'+account;
  let status:FollowStatus|null|undefined=await followStatusFromBackground(user);
  if(status===undefined&&supportsSessionStorage(browser)){
    try{
      const stored=(await browser.storage.session.get(key))[key];
      status=validFollowStatus(stored)?stored:null;
    }catch{
      status=null;
    }
  }
  status??=null;
  if(id!==followRevision||account!==user) return;
  if(!status || Date.now()-status.at>60000){
    const wasBusy=!!following;
    following='';
    document.querySelector('[role=status]')!.textContent='';
    if(wasBusy&&(tab==='people'||tab==='home')) renderPanel(false);
    return;
  }
  following=status.busy?status.target:'';
  const success=status.intent==='unfollow'?'已取关':status.intent==='follow'?'已关注':'已回关';
  const failure=status.intent==='unfollow'
    ?'未确认取关，请检查账号或关系状态'
    :status.intent==='follow'
      ?'未确认关注，请检查账号或关注请求'
      :'未确认回关，请检查账号或关注请求';
  document.querySelector('[role=status]')!.textContent=status.busy?'':status.ok
    ?followLabel(success)+' @'+status.target
    :label(failure)+' @'+status.target;
  if(status.busy){
    followPoll=window.setTimeout(()=>{
      if(id===followRevision&&account===user) void restoreFollow();
    },1000);
  }
  if(tab==='people'||tab==='home') renderPanel(false);
}
browser.storage.onChanged.addListener((changes,area)=>{
  if(area==='session' && changes['follow:'+account]) void restoreFollow();
});
function metaOf(p:{id?:string;handle:string}){
  return metaFor(metas,p.id,p.handle);
}
function ignoredPerson(p:{id?:string;handle:string}){
  return metaOf(p)?.ignored===true;
}
function whitePerson(p:{id?:string;handle:string}){
  return metaOf(p)?.white===true;
}
function isActionCategory(key:Category):key is ActionCategory{
  return key==='unfollowed'||key==='abnormal'||key==='nonFollowback'||key==='notFollowedBack';
}
function inCategoryList(p:Person,side:'followers'|'following'){
  const state=currentRelationState();
  if(state) return state.classification[side].some(row=>
    (p.id&&row.id===p.id)||row.handle===p.handle);
  return side==='followers'?true:p.mutual===true;
}
function followButton(p:Person){
  const followed=inCategoryList(p,'following');
  const followsMe=inCategoryList(p,'followers');
  if(followed) return `<span class="actionState">${followLabel('已关注')}</span>`;
  const busy=following===p.handle;
  const text=busy?followLabel('确认中'):followLabel(followsMe?(p.mutual===null?'核实回关':'回关'):'关注');
  return `<button type="button" class="actionButton followSmall" ${followsMe?'data-backfollow':'data-follow'}="${esc(p.handle)}" data-user-id="${esc(p.id??'')}" ${following||paused?'disabled':''}>${text}</button>`;
}
function memberPerson(member:Member,at:number,saved:Person|undefined):Person{
  const avatar=member.avatar||saved?.avatar;
  const badge=member.badge&&member.badge!=='unknown'?member.badge:saved?.badge??member.badge??'unknown';
  const mutual=member.mutual!==undefined?member.mutual:saved?.mutual??null;
  return {
    ...(member.id||saved?.id?{id:member.id||saved?.id}:{}),
    handle:member.handle,
    name:(member.name||saved?.name||member.handle).slice(0,100),
    ...(avatar?{avatar}:{}),
    badge,
    mutual,
    discovered:saved?.discovered??at,
    followed:saved?.followed??null,
    read:saved?.read??true,
  };
}
const entryCache=new Map<PersonCategory,{state:RelationState|null;people:Person[];rows:RelationPerson[]}>();
function categoryEntries(key:PersonCategory):RelationPerson[]{
  const state=currentRelationState();
  const cached=entryCache.get(key);
  if(cached&&cached.state===state&&cached.people===people) return cached.rows;
  const byHandle=new Map(people.map(p=>[p.handle,p]));
  const convert=(rows:Member[])=>rows.map(member=>{
    const saved=byHandle.get(member.handle);
    return memberPerson(member,state?.snapshot.at??Date.now(),saved);
  });
  let rows:RelationPerson[]=[];
  if(!state) rows=key==='followers'?[...people]:[];
  else if(key==='followers') rows=convert(state.classification.followers);
  else if(key==='following') rows=convert(state.classification.following);
  else if(key==='mutual') rows=convert(state.classification.mutual);
  else if(key==='unfollowed') rows=convert(state.classification.unfollowedMe);
  else if(key==='nonFollowback') rows=convert(state.classification.nonFollowback);
  else if(key==='notFollowedBack') rows=convert(state.classification.notFollowedBack);
  else if(key==='abnormal') rows=state.classification.abnormal.map(member=>({
    ...memberPerson(member,state.snapshot.at,byHandle.get(member.handle)),
    reasons:member.reasons,
  }));
  entryCache.set(key,{state,people,rows});
  return rows;
}
function categoryAvailable(key:Category){
  if(key==='overview'||key==='followers') return true;
  const state=currentRelationState();
  if(key==='history') return historySummaries.length>0;
  if(key==='unfollowed') return !!state?.complete&&state.classification.hasBaseline;
  return !!state;
}
function categoryValue(key:Category):string{
  const state=currentRelationState();
  if(key==='overview') return !state?'—':state.complete?'完整':'部分';
  if(key==='history') return String(historySummaries.length);
  if(key==='followers') return String(state
    ?categoryEntries('followers').length
    :people.length);
  if(key==='unfollowed') return state?.complete&&state.classification.hasBaseline
    ?String(categoryEntries('unfollowed').filter(p=>!ignoredPerson(p)).length):'—';
  if(!state) return '—';
  const rows=categoryEntries(key as PersonCategory);
  return String(isActionCategory(key)?rows.filter(p=>!ignoredPerson(p)).length:rows.length);
}
function selectCategory(next:Category){
  if(!categoryInfo.some(item=>item.key===next)||!categoryAvailable(next)) return false;
  category=next;
  selected='';
  search='';
  filter='all';
  showIgnored=false;
  onlyWhitelist=false;
  editingNote=null;
  limit=50;
  const panel=document.querySelector<HTMLElement>('#panel');
  if(panel) panel.scrollTop=0;
  if(next==='history') void scanState();
  return true;
}
function abnormalReasonLabel(reasons:AbnormalMember['reasons']|undefined){
  return reasons?.map(reason=>reason==='restricted'?'账号受限':'关注数 0').join(' · ')||'账号异常';
}
function categoryBadge(key:PersonCategory,p:Person,reasons?:AbnormalMember['reasons']){
  const text=key==='abnormal'?abnormalReasonLabel(reasons):
    key==='unfollowed'?'已取关我':
    key==='nonFollowback'?'未回关':
    key==='notFollowedBack'?'我没回关':
    key==='mutual'?'真互关':
    key==='following'?(p.mutual===true?'真互关':p.mutual===false?'未回关':'关系未知'):
    relation(p);
  const state=key==='abnormal'||key==='unfollowed'?'warn':
    key==='mutual'||p.mutual===true?'mutual':'oneway';
  return `<span class="relation ${state}" data-state="${esc(text)}"${text==='关系未知'?' title="关系未知"':''}>${esc(text)}</span>`;
}
function missingRoster(){
  return category==='followers'&&!categoryEntries('followers').length&&!!total?.count;
}
function metaVisible(key:PersonCategory,p:Person){
  return (!isActionCategory(key)||showIgnored||!ignoredPerson(p))&&
    (!onlyWhitelist||whitePerson(p));
}
function visibleBase(key:PersonCategory){
  return categoryEntries(key).filter(p=>metaVisible(key,p));
}
function filteredEntries(){
  const key=category as PersonCategory;
  const list=visibleBase(key).filter(p=>
    (filter==='all'||(filter==='blue'?p.badge==='blue':p.badge!=='blue'))&&
    (p.name+' @'+p.handle).toLowerCase().includes(search.trim().toLowerCase()),
  );
  return category==='followers'
    ?[...list].sort((a,b)=>Number(a.read)-Number(b.read))
    :list;
}
function categoryEmptyView(){
  const state=currentRelationState();
  if(category==='followers'){
    if(!state&&!people.length) return emptyView(account?'本机暂无粉丝记录':'等待识别 X 账号',account?'点击扫描，自动读取粉丝和关注名单。':'请在 X 中登录或切换账号。');
    return emptyView('当前名单为空','本次扫描没有读到粉丝账号。');
  }
  if(category==='unfollowed'){
    return emptyView('当前基线后暂未发现取关',state?.complete&&state.classification.hasBaseline
      ?'本机已有历史互关基线；更早的取关记录需要从旧版本或参考插件备份导入。'
      :'需要完成两次完整扫描，才能判断谁取关了你。');
  }
  if(category==='abnormal') return emptyView('暂无异常账号','仅列明确受限或关注数为 0 的账号，关注数为 0 不代表封号。');
  if(category==='mutual') return emptyView('暂无真互关','完整扫描后会列出双方都关注的账号。');
  if(category==='nonFollowback') return emptyView('暂无未回关账号','你当前关注的账号都有关注你，或名单尚未扫描。');
  if(category==='notFollowedBack') return emptyView('暂无我没回关的账号','关注你的账号你都已经回关，或名单尚未扫描。');
  return emptyView('暂无全部关注记录','完整扫描后会列出你当前正在关注的账号。');
}
function personActions(p:Person){
  const info=metaOf(p),white=info?.white===true,ignored=info?.ignored===true;
  const canUnfollow=(category==='abnormal'||category==='unfollowed')&&
    inCategoryList(p,'following');
  const busy=following===p.handle;
  return `<div class="personActions">
    ${followButton(p)}
    ${canUnfollow?`<button type="button" class="actionButton unfollowSmall" data-unfollow="${esc(p.handle)}" data-user-id="${esc(p.id??'')}" ${following||paused?'disabled':''}>${busy?followLabel('确认中'):followLabel('取关')}</button>`:''}
    <button type="button" class="mini ${white?'on':''}" data-meta-white="${esc(p.handle)}" aria-pressed="${white}">${white?'已加白名单':'加白名单'}</button>
    <button type="button" class="mini ${ignored?'on':''}" data-meta-ignore="${esc(p.handle)}" aria-pressed="${ignored}">${ignored?'恢复':'忽略'}</button>
    <button type="button" class="mini" data-note-edit="${esc(p.handle)}">${info?.note?'改备注':'备注'}</button>
  </div>`;
}
function noteEditor(p:Person){
  return `<form class="noteEditor" data-note-form="${esc(p.handle)}">
    <label for="noteInput">备注 @${esc(p.handle)}（仅本机）</label>
    <textarea id="noteInput" name="note" maxlength="200" rows="3" placeholder="写点备注，只保存在本机">${esc(metaOf(p)?.note??'')}</textarea>
    <div class="noteActions"><button type="submit" class="actionButton">保存备注</button><button type="button" class="more" data-note-cancel>取消</button></div>
  </form>`;
}
function personRows() {
  if(missingRoster()) return scan?.busy
    ? emptyView('正在读取粉丝名单','读到账号后会自动显示分类。')
    : emptyView('尚未读到粉丝名单','目前只读到主页总数。请稍后再扫描，已有记录会保留。');
  if(category==='followers'&&account&&search.trim().replace(/^@/,'').toLowerCase()===account)
    return '<button class="reset" data-filter="reset">这是当前登录账号，点此查看全部粉丝</button>';
  const key=category as PersonCategory;
  const all=categoryEntries(key);
  const base=visibleBase(key);
  const list=filteredEntries();
  const group=(p:Person)=>p.read?'已读':'未读';
  if(!list.length){
    const hiddenIgnored=isActionCategory(key)&&!showIgnored&&all.some(ignoredPerson);
    if(hiddenIgnored&&!onlyWhitelist&&!search.trim()&&filter==='all')
      return emptyView('当前名单已隐藏','点上方「显示已忽略」可查看或恢复。');
    if(base.length||onlyWhitelist||search.trim()||filter!=='all')
      return '<button class="reset" data-filter="reset">没有匹配结果，清除筛选</button>';
    return categoryEmptyView();
  }
  return list.slice(0,limit).map((p,i)=>`${category==='followers'&&(i===0||list[i-1]!.read!==p.read)
    ? '<div class="group-title">'+group(p)+'</div>':''}<div class="person member ${category==='followers'&&!p.read?'unread':''}" data-person="${esc(p.handle)}">
      <div class="personMain"><button class="profileRow">${personHeader(p)}</button>
      ${categoryBadge(category as PersonCategory,p,p.reasons)}
      <span class="when">${personTime(p)}<small>${p.followed?'关注时间':'首次发现'}</small></span></div>
      ${metaOf(p)?.note?`<p class="personNote">${esc(metaOf(p)!.note!)}</p>`:''}
      ${personActions(p)}
      ${editingNote===p.handle?noteEditor(p):''}</div>`).join('')
    +(list.length>limit?'<button class="reset" id="moreLists" data-more>显示更多</button>':'');
}
function categoryNav(){
  return `<nav class="categoryGrid" aria-label="粉丝关系分类">${categoryInfo.map(item=>{
    const available=categoryAvailable(item.key),value=categoryValue(item.key);
    return `<button type="button" class="categoryTile" data-category="${item.key}" data-group="${item.group}"
      aria-pressed="${category===item.key}" title="${esc(item.desc)}" ${available?'':'disabled'}>
      <span>${item.label}</span><b>${esc(value)}</b></button>`;
  }).join('')}</nav>`;
}
function fanTotals(showOverview=true){
  const state=currentRelationState();
  const followerCount=state?state.snapshot.followers.length:people.length;
  const gap=total?.count&&followerCount<total.count?total.count-followerCount:0;
  return `<div class="fanTotals"><strong id="totalFans">${totalText()}</strong> 总粉丝 <span>已收录 ${followerCount} 人</span>
    ${showOverview?`<button class="actionButton listsLink" data-lists="open" ${account?'':'disabled'}>关系总览</button>`:''}
    <small>${total?new Date(total.at).toLocaleString()+' 更新':'尚未扫描'}</small>
    ${gap?`<small class="rosterGap">主页有 ${total!.count} 人，X 名单当前返回 ${followerCount} 人，差额 ${gap} 人未开放读取。</small>`:''}</div>`;
}
function overviewView(state:RelationState|null){
  if(!state) return emptyView('尚无完整名单',account?'点击扫描后，这里会显示互关、未回关、我没回关、取关和账号异常。':'请先在 X 中登录或切换账号。');
  const c=state.classification;
  const baseline=state.complete&&c.hasBaseline;
  const followingTotal=state.snapshot.reportedFollowing??state.snapshot.following.length;
  const actionable=(rows:Member[])=>rows.filter(row=>!ignoredPerson(row)).length;
  const stats=[
    ['全部关注',formatNumber(followingTotal),`读取 ${formatNumber(state.snapshot.following.length)} 人`],
    ['真互关',formatNumber(c.mutual.length),'双方都关注'],
    ['未回关',formatNumber(actionable(c.nonFollowback)),'我关注，对方未回'],
    ['我没回关',formatNumber(actionable(c.notFollowedBack)),'对方关注，我未回'],
    ['取关了我',baseline?formatNumber(actionable(c.unfollowedMe)):'—',baseline?'历史互关基线':'需两次完整扫描'],
    ['账号异常',formatNumber(actionable(c.abnormal)),'受限或关注数为 0'],
  ];
  const notes=[
    !state.complete?'最近一次扫描不完整，这里只统计已确认关系；不会据此判断取关或覆盖完整历史。':null,
    state.complete&&!c.hasBaseline?'已记录首次完整名单；完成下一次完整扫描后可判断谁取关了你。':null,
    baseline?'“取关了我”会保留历史真互关、你仍关注、对方当前已不再回关的人，不会因再次扫描而消失。':null,
    baseline&&!actionable(c.unfollowedMe)&&historySummaries.length<=2
      ?`本机只有 ${historySummaries.length} 次完整扫描；此前的取关记录不在当前存储中，可从设置导入旧备份。`
      :null,
    newerPartialExists()?'最近一次扫描未完成，本页保留上次完整名单。':null,
    Object.values(metas).some(row=>row.ignored===true)?'已忽略的账号仍保留在完整名单中，但不计入取关、未回关、我没回关和账号异常统计。':null,
  ].filter(Boolean);
  return `<div class="overviewStats">${stats.map(([label,value,detail])=>
    `<article><span>${label}</span><b>${value}</b><small>${detail}</small></article>`).join('')}</div>
    ${notes.map(note=>`<p class="notice">${esc(note!)}</p>`).join('')}`;
}
function scanDate(at:number){
  return new Date(at).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});
}
function historyView(){
  if(!historySummaries.length) return emptyView('尚无扫描历史','完成一次完整扫描后，这里会保留最近 60 次统计。');
  const cards=historySummaries.map((s,i)=>{
    const changes=[
      s.changes.newFollowers?`新增粉丝 +${s.changes.newFollowers}`:null,
      s.changes.lostFollowers?`减少粉丝 -${s.changes.lostFollowers}`:null,
      s.changes.newFollowing?`新增关注 +${s.changes.newFollowing}`:null,
      s.changes.removedFollowing?`取消关注 -${s.changes.removedFollowing}`:null,
      s.changes.newMutual?`新增互关 +${s.changes.newMutual}`:null,
      s.changes.lostMutual?`减少互关 -${s.changes.lostMutual}`:null,
    ].filter(Boolean) as string[];
    const changeText=changes.length?`较上次：${changes.join(' · ')}`:
      s.hasBaseline===false?'首次完整扫描':'较上次无变化';
    return `<article class="historyCard">
      <header><b>${scanDate(s.at)}</b><span>第 ${historySummaries.length-i} 次</span></header>
      <div class="historyStats">
        <div><span>总粉丝</span><b>${formatNumber(s.followersTotal)}</b><small>读取 ${formatNumber(s.followersRead)}</small></div>
        <div><span>全部关注</span><b>${formatNumber(s.followingTotal)}</b><small>读取 ${formatNumber(s.followingRead)}</small></div>
        <div><span>真互关</span><b>${formatNumber(s.mutual)}</b></div>
        <div><span>未回关</span><b>${formatNumber(s.nonFollowback)}</b></div>
        <div><span>我没回关</span><b>${formatNumber(s.notFollowedBack)}</b></div>
        <div><span>取关了我</span><b>${s.hasBaseline===false?'—':formatNumber(s.unfollowedMe)}</b></div>
        <div><span>账号异常</span><b>${formatNumber(s.abnormal)}</b></div>
      </div>
      <p class="historyChanges">${esc(changeText)}</p>
    </article>`;
  }).join('');
  return `${newerPartialExists()?'<p class="notice">最近一次扫描未完成，历史仍只记录完整扫描。</p>':''}<div class="historyList">${cards}</div>`;
}
let scan:{busy:boolean;message:string}|null=null;
let scanRevision=0;
async function scanState(start=false){
  if(!account) return;
  const id=++scanRevision;
  const result=await browser.runtime.sendMessage({type:start?'scanLists':'scanStatus',account})
    .catch(()=>({busy:false,message:'后台连接中断'}));
  if(id!==scanRevision) return;
  scan=result;
  if(tab==='people'||tab==='home') renderPanel(false);
}
function scanButton(){
  const title=scan?.busy?'正在扫描粉丝和关注':'扫描粉丝和关注';
  return `<button type="button" class="scan${scan?.busy?' busy':''}" id="scanLists" aria-label="${title}" title="${title}" ${!account||paused||scan?.busy?'disabled':''}>
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="11" cy="11" r="7"></circle><path d="M16.5 16.5 21 21"></path><path d="M11 7.5a3.5 3.5 0 0 1 3.5 3.5"></path>
    </svg><span>${scan?.busy?'扫描中':'扫描名单'}</span>
  </button>`;
}
function scanMessage(){
  return `<div aria-live="polite" class="scanStatus">${paused?'':esc(scan?.message||'')}</div>`;
}
function metaFilters(){
  if(category==='overview'||category==='history') return '';
  const rows=categoryEntries(category);
  const whiteCount=rows.filter(whitePerson).length;
  const ignoredCount=isActionCategory(category)?rows.filter(ignoredPerson).length:0;
  const buttons=[
    whiteCount||onlyWhitelist
      ?`<button type="button" class="metaFilter ${onlyWhitelist?'on':''}" data-whitelist-toggle aria-pressed="${onlyWhitelist}">只看白名单 ${whiteCount}</button>`
      :'',
    ignoredCount||showIgnored
      ?`<button type="button" class="metaFilter ${showIgnored?'on':''}" data-ignored-toggle aria-pressed="${showIgnored}">${showIgnored?'隐藏已忽略':'显示已忽略'} ${ignoredCount}</button>`
      :'',
  ].filter(Boolean);
  return buttons.length?`<div class="metaFilters">${buttons.join('')}</div>`:'';
}
function peopleView() {
  const meta=categoryInfo.find(item=>item.key===category)!;
  if(selected&&category!=='overview'&&category!=='history'){
    const found=categoryEntries(category).find(p=>p.handle===selected);
    if(found){
      const status=category==='abnormal'?abnormalReasonLabel(found.reasons):relation(found);
      return `<button class="more" data-back>← 返回 · ${meta.label}</button><div class="person detailPerson">${personHeader(found)}</div>
        <p>${found.followed?'关注时间':'首次发现'}　${personTime(found)}</p><p>关系　${status}</p>
        ${metaOf(found)?.note?`<p class="personNote detailNote">${esc(metaOf(found)!.note!)}</p>`:''}
        ${personActions(found)}
        ${editingNote===found.handle?noteEditor(found):''}
        <a class="profile" href="https://x.com/${esc(found.handle)}" target="_blank" rel="noreferrer">查看 X 主页 ↗</a>`;
    }
    selected='';
  }
  const heading=category==='followers'
    ?(()=>{
      const unread=categoryEntries('followers').filter(p=>!p.read).length;
      return `<div class="section-head"><h2>谁关注了我</h2><span class="count">${unread} 未读</span><div class="head-actions">${scanButton()}<button class="actionButton" data-read ${unread?'':'disabled'}>全部已读</button></div></div>`;
    })()
    :`<button class="more backCategory" data-lists="back">← 返回 · 全部粉丝</button>
      <div class="section-head"><h2>${meta.label}</h2><span>${category==='overview'
        ?(currentRelationState()?.complete?'完整名单':currentRelationState()?'部分名单':'尚无完整名单')
        :category==='history'?historySummaries.length+' 次':visibleBase(category as PersonCategory).length+' 人'}</span>
      <div class="head-actions">${scanButton()}</div></div>`;
  const summary=category==='followers'||category==='overview'?fanTotals(category!=='overview'):'';
  const nav=categoryNav();
  const body=category==='overview'?overviewView(currentRelationState()):
    category==='history'?historyView():([
      `<p class="cover categoryHelp">${esc(meta.desc)}</p>`,
      category==='unfollowed'&&!categoryAvailable('unfollowed')
        ?'<p class="notice">需要先后完成两次完整扫描，才能判断谁取关了你。</p>':'',
      category==='abnormal'
        ?'<p class="notice">仅列明确受限或关注数为 0 的账号，关注数为 0 不代表封号。</p>':'',
      newerPartialExists()
        ?'<p class="notice">最近一次扫描未完成，本页保留上次完整名单。</p>':
        currentRelationState()&&!currentRelationState()!.complete
          ?'<p class="notice">最近一次扫描不完整，这里只统计已确认关系；不会据此判断取关或覆盖完整历史。</p>':'',
      `<input id="find" aria-label="搜索当前分类" placeholder="搜索昵称或 @账号" value="${esc(search)}">`,
      `<div class="tabs filters">${[['all','全部'],['blue','蓝 V'],['none','非蓝 V']].map(([key,title])=>{
        const base=visibleBase(category as PersonCategory);
        const count=key==='all'?base.length:base.filter(p=>key==='blue'?p.badge==='blue':p.badge!=='blue').length;
        return `<button class="${filter===key?'on':''}" data-filter="${key}">${title} ${missingRoster()?'—':count}</button>`;
      }).join('')}</div>`,
      metaFilters(),
      `<div id="people">${personRows()}</div>`,
      '<p class="disclaimer">仅显示本机记录。首次发现不等于关注时间。</p>',
    ]).join('');
  return `${heading}${scanMessage()}${summary}${nav}${body}`;
}
function contextView() {
  const [type,key]=page.split(':');
  if(type==='post'){
    const all=scoreAll(enrich(today(captured)),settings.mode,settings.weights);
    const row=all.find(r=>r.post.postId===key);
    const replies=rows().filter(r=>r.post.parentId===key);
    const other=all.filter(r=>r.post.postId!==key && r.post.parentId!==key && (r.post.reach?.detail||r.post.source==='detail'));
    return '<div class="section-head"><h2>帖子详情</h2></div>'+(row?card(row,0):emptyView('当前帖子暂无数据','需要可读的原帖链接和浏览量。'))+
      `<div class="cover">回复总数 ${formatNumber(row?.post.replies)} · 已读直接回复 ${seenReplies(key!)} · 当前样本回复 ${replies.length}</div>
       <div class="cards">${replies.map(card).join('')}</div>
       ${other.length?'<div class="cover">今日其他详情页样本（未计入直接回复） '+other.length+'</div>':''}`;
  }
  if(type!=='user') return '';
  const list=rows().filter(r=>r.post.authorId===key);
  const p=people.find(p=>p.handle===key);
  return `<div class="section-head"><h2>账号概览</h2><span>@${esc(key!)}</span></div>
    ${p?'<div class="notice">'+(p.followed?'关注时间':'首次发现')+' '+personTime(p)+' · '+relation(p)+'</div>':''}
    <p>今天已看 ${list.length} 帖 · 粉丝数 ${formatNumber(list.find(r=>r.post.followers!==null)?.post.followers??null)}</p>
    ${list.slice(0,10).map(card).join('')}`;
}

const scenes:Record<string,string>={followers:'我的粉丝',verified_followers:'认证粉丝',notifications:'通知',foreign:'其他人的粉丝'};
function ownerFace(){
  return `<span class="face owner-face" aria-hidden="true">${drawing('bird')}${ownerAvatar?`<img src="${esc(ownerAvatar)}" referrerpolicy="no-referrer" alt="">`:''}</span>`;
}
function homeView(){
  const en=english(settings);
  const state=currentRelationState();
  const fans=categoryEntries('followers');
  const number=(key:PersonCategory)=>{
    if(key==='followers'&&total) return totalText();
    const reported=key==='followers'?state?.snapshot.reportedFollowers:
      key==='following'?state?.snapshot.reportedFollowing:undefined;
    if(reported!==undefined) return reported.toLocaleString('en-US');
    if(key==='followers'&&!state&&!fans.length) return '—';
    const value=categoryValue(key);
    return value==='—'?value:Number(value).toLocaleString('en-US');
  };
  const link=(key:PersonCategory)=>`data-category="${key}" ${categoryAvailable(key)?'':'disabled'}`;
  const mutual=(p:Person)=>state
    ?state.classification.mutual.some(row=>row.id===p.id)
    :p.mutual===true;
  const snapshotTime=state?new Date(state.snapshot.at).toLocaleString(en?'en-GB':'zh-CN',{
    year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',
  }):'';
  const recent=fans.slice(0,3).map(p=>`
    <div class="bv-row">${face(p.name||p.handle,p.avatar)}
      <span class="identity"><b>${esc(p.name||p.handle)}</b><small>@${esc(p.handle)}</small></span>
      ${mutual(p)?`<span class="bv-mutual">⇄ ${en?'Mutual':'已互关'}</span>`:followButton(p)}
    </div>`).join('');
  const hint=scan?.busy?scan.message:
    !account||paused?''
      :scan?.message?scan.message
      :!state?(en?'Refresh to read both lists':'点击刷新，读取粉丝和关注名单')
      :state&&(!state.complete||newerPartialExists())?(en?'Incomplete scan':'名单未完整读取'): '';
  return `<div class="bv-home">
    <div class="bv-top">
      <h1>${drawing('bird')}<span>BeyondV</span></h1>
      <button data-home-tab="settings"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 2h4l1 3 2 1 3-1 2 4-2 2v2l2 2-2 4-3-1-2 1-1 3h-4l-1-3-2-1-3 1-2-4 2-2v-2L2 9l2-4 3 1 2-1Z"/><circle cx="12" cy="12" r="3.4"/></svg>设置</button>
    </div>
    <div class="bv-row bv-owner">${ownerFace()}
      <span class="identity"><b>${esc(ownerName||(account?'@'+account:'BeyondV'))}</b>${account&&ownerName?`<small>@${esc(account)}</small>`:''}</span>
      <button id="scanLists" title="扫描粉丝和关注" ${!account||paused||scan?.busy?'disabled':''}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10a9 9 0 0 1 16-4l2 2M21 3v5h-5M21 14a9 9 0 0 1-16 4l-2-2M3 21v-5h5"/></svg>
        ${scan?.busy?'扫描中':en?'Refresh':'刷新'}
      </button>
    </div>
    <div class="bv-hint scanStatus" role="note" aria-live="polite">${esc(hint)}</div>
    <div class="bv-counts">
      <button ${link('followers')}><strong>${number('followers')}</strong>粉丝</button>
      <button ${link('following')}><strong>${number('following')}</strong>${en?'Following':'关注'}</button>
      <button ${link('mutual')}><strong>${number('mutual')}</strong>${en?'Mutuals':'互关'}</button>
    </div>
    <div class="bv-pair">
      <button ${link('notFollowedBack')}>${drawing('incoming')}<span>${en?'I haven’t followed back':'我未回关'}</span><strong>${number('notFollowedBack')}</strong></button>
      <button ${link('nonFollowback')}>${drawing('outgoing')}<span>${en?'Not following me back':'对方未回关'}</span><strong>${number('nonFollowback')}</strong></button>
    </div>
    <div class="bv-tools">
      <button data-home-tab="rank">${drawing('rank')}榜单</button>
      <button data-home-tab="analysis">${drawing('analysis')}分析</button>
      <button data-home-tab="check">${drawing('check')}检测</button>
      <button data-home-tab="compare">${drawing('compare')}对比</button>
    </div>
    <div class="bv-latest"><h2>${en?'Latest followers':'最新粉丝'}</h2><button data-category="followers">${en?'View all':'查看全部'} ›</button></div>
    ${snapshotTime?`<p class="bv-time">${en?'List as of':'名单截至'} ${snapshotTime}</p>`:''}
    ${recent||`<p class="bv-empty">${en?'No followers loaded':'尚未读到粉丝名单'}</p>`}
  </div>`;
}

function renderTabs(): void {
  document.querySelectorAll<HTMLElement>('.dock [data-tab]').forEach(el => {
    if (el.dataset.tab==='context') {
      // Context is entered from a post/profile action and has its own back button.
      // Keep the hook for automated navigation, but never let it occupy the main dock.
      el.hidden=true;
      el.textContent='';
    }
    el.classList.toggle('on', el.dataset.tab === tab);
  });
}

let lastHtml = '';
function renderPanel(animate = true): void {
  const panel = document.querySelector<HTMLElement>('#panel')!;
  document.documentElement.dataset.theme=settings.theme==='auto'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):settings.theme;
  rankFallback=(tab==='rank'||tab==='compare') && !depthChosen && settings.depth==='visible';
  app.classList.toggle('at-home',tab==='home');
  const showScope=tab==='compare'||(tab==='rank'&&rankSource==='local');
  const scope=(showScope?scopeView(rankFallback?{...settings,depth:'loaded'}:settings,raw()):'');
  const html = scope+(
    tab==='home' ? homeView() :
    tab==='people' ? peopleView() :
    tab==='context' ? contextView() :
    tab==='rank' ? rankView() :
    tab==='analysis' ? analysisView() :
    tab==='check' ? checkView() :
    tab==='compare' ? compareView() : settingsView()
  );
  const signature=settings.language+settings.theme+html;
  if (!animate && lastHtml === signature) return;
  lastHtml = signature;
  const input=panel.querySelector<HTMLInputElement>('#find');
  const caret=input && input===document.activeElement ? input.selectionStart : null;
  const active = panel.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
  const activeId = active?.id ?? '';
  const activeMode = active?.dataset.checkMode ?? '';
  const selectionStart = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
    ? active.selectionStart : null;
  const selectionEnd = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement
    ? active.selectionEnd : null;
  const scrollTop = panel.scrollTop;
  const open=[...panel.querySelectorAll('details[open][id]')].map(el=>el.id);
  panel.innerHTML = html;
  for(const id of open) panel.querySelector('details#'+id)?.setAttribute('open','');
  panel.dataset.page=tab;
  if(tab!=='home'){
    const title=panel.querySelector('.section-head h2, .comparison h2');
    const art=tab==='people'&&category==='nonFollowback'?'outgoing':
      tab==='people'||tab==='context'?'incoming':tab==='settings'?'bird':tab;
    title?.insertAdjacentHTML('afterbegin',drawing(art));
  }
  const en=english(settings);
  document.documentElement.lang=en?'en':'zh-CN';
  document.querySelector('.dock')?.setAttribute('aria-label',en?'Navigation':'主导航');
  document.querySelector<HTMLButtonElement>('.go-home')!.title=(en?'Local only':'仅本机')+' · '+browser.runtime.getManifest().version;
  for(const el of document.querySelectorAll<HTMLElement>('.dock [data-tab]')){
    const label=({rank:'榜单',analysis:'分析',check:'检测',compare:'对比',settings:'设置',context:page.startsWith('post:')?'详情':'主页'} as Record<string,string>)[el.dataset.tab!];
    if(label) el.textContent=en?translate(label):label;
  }
  document.querySelector('.go-home small')!.textContent=en?'Home':'首页';
  showStatus();
  if(en) localize(panel);
  const next=panel.querySelector<HTMLInputElement>('#find');
  if(next && caret!==null) {next.focus({preventScroll:true});next.setSelectionRange(caret,caret);}
  if(activeId){
    const restored=panel.querySelector<HTMLElement>('#'+CSS.escape(activeId));
    if(restored){
      restored.focus({preventScroll:true});
      if((restored instanceof HTMLInputElement||restored instanceof HTMLTextAreaElement)&&
          selectionStart!==null&&selectionEnd!==null){
        try{restored.setSelectionRange(selectionStart,selectionEnd);}catch{}
      }
    }
  }else if(activeMode){
    panel.querySelector<HTMLElement>('[data-check-mode="'+CSS.escape(activeMode)+'"]')?.focus({preventScroll:true});
  }
  panel.scrollTop=scrollTop;
  panel.classList.toggle('quiet',!animate);
  panel.classList.remove('enter');
  if (!animate) return;
  void panel.offsetWidth;
  panel.classList.add('enter');
}

app.innerHTML = `
  <header class="head">
    <button class="brand go-home" data-tab="home"><img class="mark" src="icon.svg" alt=""><span>BeyondV</span><small>首页</small></button>
    <button id="layout">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="3" y="4" width="18" height="16" rx="3"/>
        <path d="${inPanel?'M3 9h18':'M14 4v16'}"/>
      </svg><span>${inPanel?'浮窗':'右侧栏'}</span>
    </button>
    <button id="pause">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
        <path class="bars" d="M6 5h4v14H6zM14 5h4v14h-4z"/>
        <path class="play" d="M7 4v16l13-8z"/>
      </svg><span>暂停</span>
    </button>
  </header>
  <div class="status" id="status"></div>
  <div role="status"></div>
  <nav class="tabs dock" aria-label="主导航">
    <button data-tab="people">粉丝</button>
    <button data-tab="context" hidden></button>
    <button data-tab="rank">榜单</button>
    <button data-tab="analysis">分析</button>
    <button data-tab="check">检测</button>
    <button data-tab="compare">对比</button>
    <button data-tab="settings">设置</button>
  </nav>
  <main id="panel" class="panel"></main>

`;

const currentWindow=await browser.windows.getCurrent();
const layoutButton=document.querySelector<HTMLButtonElement>('#layout')!;
if(!canPanel){
  layoutButton.hidden=true;
  layoutButton.style.display='none';
}
layoutButton.onclick=async()=>{
  if(!canPanel) return;
  layoutButton.disabled=true;
  try{
    const opened=inPanel
      ? Promise.resolve()
      : typeof browser.sidePanel?.open==='function'
        ? browser.sidePanel.open({windowId:currentWindow.id!})
        : Promise.reject(Error('sidePanel'));
    const saved=browser.runtime.sendMessage({type:'layout',panel:!inPanel});
    await opened;
    if(!await saved) throw Error('layout');
    if(inPanel){
      if(typeof browser.action?.openPopup!=='function') throw Error('popup');
      await browser.action.openPopup();
    }
    window.close();
  }catch{
    layoutButton.disabled=false;
    document.querySelector('[role=status]')!.textContent=label('请点击工具栏图标重新打开');
  }
};
function sourceName(key: string) {
  const labels: Record<string,string> = {'for-you':'推荐',following:'关注',profile:'主页',detail:'详情',search:'搜索',home:'首页'};
  return Object.hasOwn(labels,key) ? labels[key]! : '其他';
}

app.addEventListener('error',event=>{
  const img=event.target;
  if(img instanceof HTMLImageElement && img.parentElement?.classList.contains('face')) img.remove();
},true);

const pauseButton = document.querySelector<HTMLButtonElement>('#pause')!;
const statusEl = document.querySelector<HTMLElement>('#status')!;
function showStatus() {

  document.querySelector('[data-tab="people"]')!.textContent='粉丝'+(total?' '+totalText():'');
  const clear = document.querySelector<HTMLButtonElement>('#clear');
  const all=document.querySelector<HTMLButtonElement>('#clearAll');
  if(all) all.disabled=!paused;
  if (clear) clear.disabled = !paused || !account;
  layoutButton.title=layoutButton.ariaLabel=label(inPanel?'切到浮窗':'切到右侧栏');
  pauseButton.title=pauseButton.ariaLabel=label(paused?'恢复采集':'暂停采集');
  pauseButton.classList.toggle('paused',paused);
  pauseButton.querySelector('span')!.textContent=english(settings)?(paused?'Resume':'Pause'):(paused?'恢复':'暂停');
  layoutButton.querySelector('span')!.textContent=english(settings)?(inPanel?'Popup':'Side panel'):(inPanel?'浮窗':'右侧栏');
  statusEl.textContent = (account ? '@'+account+' · ' : '') + (paused ? '全部账号已暂停' : statusLine);
  if(english(settings)){
    statusEl.textContent=translate(statusEl.textContent);
    const peopleTab=document.querySelector('[data-tab="people"]')!;
    peopleTab.textContent=translate(peopleTab.textContent!);
  }
}

function rebuildInteractionData(){
  interactionData=interactionCircle(
    account,currentRelationState()?.classification??null,interactionEvents,
  );
}

let refreshAt = 0;
let reading = false;
let scope = 0;
let viewerRevision = -1;
async function sync(force = false) {
  const id = ++revision;
  const [active] = await browser.tabs.query({active:true,currentWindow:true});
  const result = active?.id ? await browser.tabs.sendMessage(active.id,{type:'status'}).catch(()=>null) : null;
  if (id!==revision) return;
  const next = result?.account ?? '';
  viewerAccountId = next && typeof result?.accountId==='string' &&
    /^[1-9]\d{0,19}$/.test(result.accountId) ? result.accountId : '';
  const changed = next!==account;
  const name=next&&typeof result?.ownerName==='string'?result.ownerName:'';
  const avatar=next?officialAvatar(result?.ownerAvatar)||'':'';
  const ownerChanged=name!==ownerName||avatar!==ownerAvatar;
  ownerName=name;ownerAvatar=avatar;
  const switched=page!==(result?.page??'feed');
  const revisionChanged = (result?.revision ?? 0) !== viewerRevision;
  viewerRevision = result?.revision ?? 0;
  page=result?.page??'feed';
  if (changed || switched) {
    refreshAt=0;
    reading=false;
    scope++;
    selected=search='';
    category='followers';
    scanRevision++;
    scan=null;
    limit=50;
    filter='all';
    if (tab!=='settings') tab=page.includes(':')?'context':page==='foreign'?'rank':page==='feed'?'home':'people';
    renderTabs();
  }
  if (changed) {
    document.querySelector('[role=status]')!.textContent='';
    total=undefined;

    people=[];
    historyLists=[];
    partialList=undefined;
    historySummaries=[];
    metas={};
    mutualBaseline=undefined;
    timelineData=[];
    interactionStoreAt=0;
    interactionError='';
    interactionComplete=false;
    interactionEvents=[];
    interactionData={totalEvents:0,users:0,inbound:0,outbound:0,reply:0,quote:0,mention:0,repost:0,nodes:[]};
    timelineLimit=80;
    following='';
    clearFollowPoll();
    followRevision++;
    editingNote=null;
    showIgnored=false;
    onlyWhitelist=false;
    depthChosen=false;
    resetCheckState();
    account=next;
    if(account) void restoreFollow();
    captured=[];
    expanded=null;
    if (tab!=='settings') renderPanel(false);
  }
  statusLine = !result ? '请打开 X，更新扩展后请刷新原页' :
    result.conflict || result.failed==='当前登录账号与页面账号不一致，已中止扫描'
      ? '检测到不同账号，已停止采集。请等切号完成后刷新 X。' :
    !next ? '无法确认账号，已停止采集。请刷新 X，或展开左侧导航，显示个人资料入口。' :
    result.failed==='quota' ? '保存失败 · 本地空间不足' :
    result.failed==='connection' ? '保存失败 · 后台连接中断，请重载扩展并刷新 X' :
    result.failed ? '保存失败 · 本地记录写入异常' :
    scenes[page] ? scenes[page]+(page==='foreign'?' · 不记录':result.lastScan?' · '+result.summary:'') :
    !result.lastScan ? '等待页面数据' :
    sourceName(result.source)+' · '+(result.summary || '请刷新 X 加载新版')+' · '+clock(new Date(result.lastScan).toISOString());
  showStatus();
  if((tab==='home'||tab==='analysis')&&ownerChanged&&!changed) renderPanel(false);
  if((tab==='home'||tab==='people') && (changed||switched||scan?.busy||force)) void scanState();
  if (!next || (!force && !switched && !changed && !revisionChanged && tab!=='check' && Date.now()<refreshAt)) return;
  if(reading) return;
  reading=true;
  const requestScope=scope;
  const key = 'posts:'+next;
  const data = await browser.storage.local.get([
    key,'people:'+next,'total:'+next,'relations:'+next,'partial:'+next,'history:'+next,
    'meta:'+next,'mutual:'+next,'timeline:'+next,'interactions:'+next,'checks:'+next,
  ]).catch(()=>null);
  if(scope!==requestScope) return;
  reading=false;
  if(!data) {
    statusLine='读取失败 · 暂时无法打开本地记录';
    showStatus();
    return;
  }


  total=data['total:'+next] as Total|undefined;
  people=peopleFrom(data['people:'+next]);
  partialList=historyFrom(data['partial:'+next],settings.days)[0];
  historyLists=historyFrom(data['relations:'+next],settings.days);
  historySummaries=summariesFrom(data['history:'+next],settings.days);
  metas=metaMap(data['meta:'+next]);
  mutualBaseline=validMutualBaseline(data['mutual:'+next])??undefined;
  timelineData=timelineFrom(data['timeline:'+next],settings.days,Date.now(),120);
  const interactionStore=interactionStoreFrom(data['interactions:'+next]);
  interactionStoreAt=interactionStore.at;
  interactionError=interactionStore.error||'';
  interactionComplete=interactionStore.complete===true;
  interactionEvents=interactionStore.events;
  const nextCheckReports=pruneCompactCheckReports(data['checks:'+next]);
  const checkReportsChanged=JSON.stringify(nextCheckReports)!==JSON.stringify(checkReports);
  checkReports=nextCheckReports;
  relationStateCache=null;
  rebuildInteractionData();
  showStatus();
  captured = postsFrom(data[key]);
  refreshAt = Math.min(Date.now()+30000,new Date().setHours(24,0,0,0));
  if(checkReportsChanged) renderCheckLogArea();
  if (tab!=='settings'&&tab!=='check') renderPanel(false);
  if (tab==='check') void resumeCheckFromBackground(next);
}
async function control(action: {type:'clearAll'} | {type:'pause';paused:boolean} | {type:'clear';account:string} | {type:'read';account:string;handles:string[]}) {
  const result = await browser.runtime.sendMessage(action).catch(()=>null);
  if (!result?.ok) window.alert(label('本地操作未完成，请检查暂停状态或重新加载扩展。'));
  else if(action.type==='clearAll') window.alert(label('已清除全部账号和旧版记录。'));
  else if (action.type==='clear') window.alert(label('已清除 @'+action.account+' 的本地记录。'));
}
pauseButton.onclick = ()=>void control({type:'pause',paused:!paused});
browser.storage.onChanged.addListener((changes,area)=>{
  if (area!=='local') return;
  for(const [key,change] of Object.entries(changes)){
    if(change.newValue===undefined) delete storageSnapshot[key];
    else storageSnapshot[key]=change.newValue;
  }
  if(changes.settings) {
    const next=preferences(changes.settings.newValue);
    if(JSON.stringify(next)!==JSON.stringify(settings)) {
      Object.assign(settings,next);
      if(!next.weights) delete settings.weights;
      if(!next.draftAutoCheck){
        window.clearTimeout(draftState.timer);
        draftState.timer=0;
      }else if(draftState.text&&draftState.checkedText!==draftState.text){
        scheduleDraftCheck();
      }
      renderPanel(false);
    }
  }
  if (changes.paused) paused=Boolean(changes.paused.newValue);
  const partial=changes['partial:'+account];
  if(partial) partialList=historyFrom(partial.newValue,settings.days)[0];
  const lists=changes['relations:'+account];
  if(lists) historyLists=historyFrom(lists.newValue,settings.days);
  const historyChange=changes['history:'+account];
  if(historyChange) historySummaries=summariesFrom(historyChange.newValue,settings.days);
  const metaChange=changes['meta:'+account];
  if(metaChange) metas=metaMap(metaChange.newValue);
  const baselineChange=changes['mutual:'+account];
  if(baselineChange) mutualBaseline=validMutualBaseline(baselineChange.newValue)??undefined;
  const timelineChange=changes['timeline:'+account];
  if(timelineChange) timelineData=timelineFrom(timelineChange.newValue,settings.days,Date.now(),120);
  const interactionChange=changes['interactions:'+account];
  if(interactionChange){
    const store=interactionStoreFrom(interactionChange.newValue);
    interactionStoreAt=store.at;
    interactionError=store.error||'';
    interactionComplete=store.complete===true;
    interactionEvents=store.events;
  }
  const checksChange=changes['checks:'+account];
  if(checksChange){
    checkReports=pruneCompactCheckReports(checksChange.newValue);
    renderCheckLogArea();
  }
  const totalChange=changes['total:'+account];
  if(totalChange) total=totalChange.newValue as Total|undefined;
  const followers=changes['people:'+account];
  const posts=changes['posts:'+account];
  if(followers) people=peopleFrom(followers.newValue);
  if(posts) captured=postsFrom(posts.newValue);
  const relationChanged=!!(
    partial||lists||baselineChange||followers
  );
  if(relationChanged||interactionChange){
    relationStateCache=null;
    rebuildInteractionData();
  }
  const hotChange=changes[FEEDSIEVE_CACHE.hot];
  if(hotChange){
    const next=unpackCache(hotChange.newValue,parseGlobalHot);
    hotCache=next?{cachedAt:next.cachedAt,data:next.data}:null;
  }
  const creatorChange=changes[FEEDSIEVE_CACHE.creators];
  if(creatorChange){
    const next=unpackCache(creatorChange.newValue,parseCreators);
    creatorCache=next?{cachedAt:next.cachedAt,data:next.data}:null;
  }
  const peopleChanged=!!(
    partial||lists||historyChange||metaChange||baselineChange||timelineChange||
    interactionChange||totalChange||followers
  );
  if(peopleChanged||posts||hotChange||creatorChange||changes.paused){
    showStatus();
    if(tab!=='settings'||changes.paused) renderPanel(false);
  }
  if(changes.paused) void sync(true);
});
browser.runtime.onMessage.addListener((msg,sender)=>{
  if(sender.id!==browser.runtime.id||!topPage(sender)) return;
  if(msg?.type==='viewerChanged') void sync(true);
});
browser.tabs.onActivated.addListener(()=>void sync(true));
matchMedia('(prefers-color-scheme: light)').addEventListener('change',()=>{
  if(settings.theme==='auto') renderPanel(false);
});
window.setInterval(()=>void sync(),1000);
showStatus();
void sync(true);

function personByHandle(handle:string){
  return categoryEntries(category as PersonCategory).find(p=>p.handle===handle) ??
    people.find(p=>p.handle===handle);
}
async function saveMeta(p:Person,patch:MetaPatch,after?:()=>void){
  if(!account) return false;
  const user=account;
  const response=await browser.runtime.sendMessage({
    type:'meta',account:user,handle:p.handle,...(p.id?{id:p.id}:{}),patch,
  }).catch(()=>null);
  if(account!==user) return false;
  if(!response?.ok){
    document.querySelector('[role=status]')!.textContent=label('标记或备注未保存，请检查本地空间或重新加载扩展');
    return false;
  }
  after?.();
  const stored=await browser.storage.local.get('meta:'+user).catch(()=>null);
  if(account!==user||!stored) return true;
  metas=metaMap(stored['meta:'+user]);
  renderPanel(false);
  return true;
}
function focusNoteEditor(){
  const input=document.querySelector<HTMLTextAreaElement>('#noteInput');
  if(!input) return;
  input.focus({preventScroll:true});
  input.setSelectionRange(input.value.length,input.value.length);
}

for(const event of ['submit','click','change']) app.addEventListener(event,e=>{
  const target=e.target as HTMLElement;
  if(target.closest?.('[data-note-form],.personActions')) return;
  if(target.closest?.('#checkPage')) return;
  if(event==='change' && target.dataset.option==='depth') depthChosen=true;
  if(command(e,settings)){save();renderPanel();}
});
app.addEventListener('submit', e=>{
  const form=(e.target as HTMLElement).closest<HTMLFormElement>('[data-note-form]');
  if(!form) return;
  e.preventDefault();
  if(!account) return;
  const handle=form.dataset.noteForm!;
  const person=personByHandle(handle);
  const input=form.querySelector<HTMLTextAreaElement>('textarea[name=note]');
  if(!person||!input) return;
  const submit=form.querySelector<HTMLButtonElement>('button[type=submit]');
  if(submit) submit.disabled=true;
  void saveMeta(person,{note:input.value},()=>{editingNote=null;}).then(ok=>{
    if(!ok&&submit) submit.disabled=false;
  });
});
app.addEventListener('input', e=>{
  const input=e.target as HTMLInputElement;
  if(input.id==='postLinkInput'){
    linkInput=input.value;
    return;
  }
  if(input.id==='draftInput'){
    draftState.token++;
    draftState.text=input.value;
    draftState.checkedText='';
    draftState.report=null;
    window.clearTimeout(draftState.timer);
    draftState.timer=0;
    renderDraftResultArea();
    if(settings.draftAutoCheck&&draftState.text) scheduleDraftCheck();
    return;
  }
  if(input.id==='historyCustomCount'){
    historyCustomCount=input.value;
    return;
  }
  if(input.id==='historyFrom'){
    historyStartDate=input.value;
    return;
  }
  if(input.id==='historyTo'){
    historyTo=input.value;
    return;
  }
  if(input.id!=='find') return;
  limit=50;
  search=input.value;
  lastHtml='';
  const host=document.querySelector('#people');
  if(host){
    host.innerHTML=personRows();
    if(english(settings)) localize(host);
  }
});

app.addEventListener('submit', e=>{
  const form=(e.target as HTMLElement).closest<HTMLFormElement>('#linkCheckForm');
  if(!form) return;
  e.preventDefault();
  const input=form.querySelector<HTMLInputElement>('#postLinkInput');
  if(input) linkInput=input.value;
  void runLinkCheck();
});

app.addEventListener('click', e=>{
  const target=e.target as HTMLElement;
  const modeButton=target.closest<HTMLButtonElement>('[data-check-mode]');
  if(modeButton){
    checkMode=modeButton.dataset.checkMode as CheckMode;
    for(const button of document.querySelectorAll<HTMLButtonElement>('[data-check-mode]')){
      const active=button.dataset.checkMode===checkMode;
      button.classList.toggle('on',active);
      button.setAttribute('aria-pressed',String(active));
    }
    renderCheckModeArea();
    return;
  }
  const targetButton=target.closest<HTMLButtonElement>('[data-history-target]');
  if(targetButton){
    const value=targetButton.dataset.historyTarget as typeof historyTarget;
    historyTarget=value;
    renderCheckModeArea();
    document.querySelector<HTMLButtonElement>('[data-history-target="'+CSS.escape(value)+'"]')?.focus({preventScroll:true});
    return;
  }
  const rangeButton=target.closest<HTMLButtonElement>('[data-history-range]');
  if(rangeButton){
    const value=rangeButton.dataset.historyRange as typeof historyRange;
    historyRange=value;
    renderCheckModeArea();
    document.querySelector<HTMLButtonElement>('[data-history-range="'+CSS.escape(value)+'"]')?.focus({preventScroll:true});
    return;
  }
  if(target.closest('#startHistoryCheck')){
    void startHistoryCheck();
    return;
  }
  if(target.closest('#stopHistoryCheck')){
    void stopHistoryCheck();
    return;
  }
  if(target.closest('#checkDraftNow')){
    runDraftCheck(true);
    return;
  }
  const copyButton=target.closest<HTMLButtonElement>('[data-copy-suggestion]');
  if(copyButton){
    const id=copyButton.dataset.copySuggestion;
    if(id) void copySuggestion(id);
    return;
  }
  const replaceButton=target.closest<HTMLButtonElement>('[data-replace-draft]');
  if(replaceButton){
    const id=replaceButton.dataset.replaceDraft;
    if(id) replaceDraftFinding(id);
    return;
  }
});

app.addEventListener('click', e => {
  const backupExport=(e.target as HTMLElement).closest<HTMLButtonElement>('#exportBackup');
  if(backupExport){
    if(backupExport.disabled||backupBusy) return;
    backupBusy=true;
    backupExport.disabled=true;
    exportLocalBackup();
    backupBusy=false;
    renderPanel(false);
    return;
  }
  const feedRefresh=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-feed-refresh]');
  if(feedRefresh){
    if(feedRefresh.disabled) return;
    if(feedRefresh.dataset.feedRefresh==='creators') void ensureCreators(true);
    else void ensureGlobalHot(true);
    renderPanel(false);
    return;
  }
  const boardSource=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-board-source]');
  if(boardSource){
    rankSource=boardSource.dataset.boardSource as RankSource;
    renderPanel();
    if(rankSource==='hot') void ensureGlobalHot();
    if(rankSource==='creators') void ensureCreators();
    return;
  }
  const globalBoardButton=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-global-board]');
  if(globalBoardButton){
    globalBoard=globalBoardButton.dataset.globalBoard as GlobalBoard;
    renderPanel();
    return;
  }
  const creatorSortButton=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-creator-sort]');
  if(creatorSortButton){
    creatorSort=creatorSortButton.dataset.creatorSort as CreatorSort;
    renderPanel();
    return;
  }
  const analysisButton=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-analysis]');
  if(analysisButton){
    analysisKind=analysisButton.dataset.analysis as AnalysisKind;
    timelineLimit=80;
    const panel=document.querySelector<HTMLElement>('#panel')!;
    const top=panel.scrollTop;
    renderPanel(false);
    panel.scrollTop=top;
    return;
  }
  const circleExport=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-circle-export]');
  if(circleExport){
    if(circleExport.disabled) return;
    circleExport.disabled=true;
    const kind=circleExport.dataset.circleExport;
    void (kind==='csv'?exportCircleCsv():exportCirclePng()).finally(()=>{
      circleExport.disabled=false;
    });
    return;
  }
  if((e.target as HTMLElement).closest('[data-timeline-more]')){
    timelineLimit+=80;
    renderPanel(false);
    return;
  }
  const scanAction=(e.target as HTMLElement).closest<HTMLButtonElement>('#scanLists');
  if(scanAction){
    if(!account||paused||scan?.busy) return;
    scan={busy:true,message:'读取总数'};
    renderPanel(false);
    void scanState(true);
    return;
  }
  const categoryAction=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-category],[data-group],[data-lists]');
  if(categoryAction){
    if(categoryAction.disabled) return;
    const requested=categoryAction.dataset.category as Category|undefined
      ??categoryByGroup[categoryAction.dataset.group??'']
      ??(categoryAction.dataset.lists==='open'?'overview':categoryAction.dataset.lists==='back'?'followers':undefined);
    if(requested&&selectCategory(requested)){
      if(tab==='home'){tab='people';renderTabs();}
      renderPanel();
    }
    return;
  }
  if((e.target as HTMLElement).closest('#moreLists,[data-more]')){
    limit+=50;
    const panel=document.querySelector<HTMLElement>('#panel')!;
    const top=panel.scrollTop;
    renderPanel(false);
    panel.scrollTop=top;
    return;
  }
  const whitelistToggle=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-whitelist-toggle]');
  if(whitelistToggle){
    onlyWhitelist=!onlyWhitelist;
    limit=50;
    renderPanel();
    return;
  }
  const ignoredToggle=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-ignored-toggle]');
  if(ignoredToggle){
    showIgnored=!showIgnored;
    limit=50;
    renderPanel();
    return;
  }
  const followAction=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-backfollow],[data-follow],[data-unfollow]');
  if(followAction){
    if(followAction.disabled||!account||paused||following) return;
    const unfollow=followAction.hasAttribute('data-unfollow');
    const followsMe=followAction.hasAttribute('data-backfollow');
    const handle=followAction.dataset.unfollow??followAction.dataset.backfollow??followAction.dataset.follow;
    const person=handle?personByHandle(handle):undefined;
    if(!handle||!person) return;
    const user=account;
    const intent=unfollow?'unfollow':followsMe?'followBack':'follow';
    following=handle;
    const feedback=document.querySelector('[role=status]')!;
    feedback.textContent='';
    renderPanel(false);
    void browser.runtime.sendMessage({
      type:intent,account:user,target:handle,
      ...(person.id?{id:person.id}:followAction.dataset.userId?{id:followAction.dataset.userId}:{}),
    }).catch(()=>false).then(ok=>{
      if(account!==user) return;
      following='';
      if(!ok) feedback.textContent=label(unfollow
        ?'未确认取关，请检查账号或关系状态'
        :followsMe?'未确认回关，请检查账号或关注请求':'未确认关注，请检查账号或关注请求')+' @'+handle;
      renderPanel(false);
    });
    return;
  }
  const metaAction=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-meta-white],[data-meta-ignore]');
  if(metaAction){
    if(metaAction.disabled||!account) return;
    const handle=metaAction.dataset.metaWhite??metaAction.dataset.metaIgnore;
    const person=handle?personByHandle(handle):undefined;
    if(!handle||!person) return;
    metaAction.disabled=true;
    const white=metaAction.hasAttribute('data-meta-white');
    const enabled=white?whitePerson(person):ignoredPerson(person);
    if(!white&&!enabled&&editingNote===handle) editingNote=null;
    void saveMeta(person,white
      ?(enabled?{white:false}:{white:true,ignored:false})
      :(enabled?{ignored:false}:{ignored:true,white:false})
    ).then(ok=>{if(!ok) metaAction.disabled=false;});
    return;
  }
  const noteAction=(e.target as HTMLElement).closest<HTMLElement>('[data-note-edit],[data-note-cancel]');
  if(noteAction){
    if(noteAction.hasAttribute('data-note-cancel')){
      editingNote=null;
      renderPanel(false);
      return;
    }
    const handle=noteAction.dataset.noteEdit!;
    editingNote=editingNote===handle?null:handle;
    renderPanel(false);
    if(editingNote===handle) focusNoteEditor();
    return;
  }
  if((e.target as HTMLElement).closest('.personActions,.noteEditor')) return;
  const button=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-filter],[data-person],[data-read],[data-back]');
  if(button) {
    const {filter:value,person}=button.dataset;
    if(value==='reset') {search=''; filter='all'; showIgnored=false; onlyWhitelist=false; editingNote=null;}
    else if(value) filter=value;
    else if(button.hasAttribute('data-back')) {selected=''; editingNote=null;}
    else {
      if(person){selected=person; editingNote=null;}
      const handles=person?[person]:categoryEntries('followers').filter(p=>!p.read).map(p=>p.handle);
      if(account&&handles.length) void control({type:'read',account,handles});
    }
    renderPanel();
    return;
  }
  if ((e.target as HTMLElement).id==='clearAll' && paused){
    if(confirm(label('永久清除全部账号的帖子、粉丝、关注关系、白名单、忽略和备注记录？无法撤销。'))) void control({type:'clearAll'});
    return;
  }
  if ((e.target as HTMLElement).id==='clear' && paused && account) {
    if (window.confirm(label('永久清除 @'+account+' 在本机的全部帖子、粉丝、关注关系、白名单、忽略和备注记录？此操作无法撤销。'))) {
      void control({type:'clear',account});
    }
    return;
  }
  const share=(e.target as HTMLElement).closest<HTMLElement>('[data-share]');
  if(share) { byPosts=share.dataset.share==='posts'; renderPanel(); return; }
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tab],[data-home-tab],[data-kind],[data-mode],[data-post],[data-reset]');
  if (!el) return;
  if (el.dataset.tab||el.dataset.homeTab) {
    tab = (el.dataset.tab??el.dataset.homeTab) as Tab;
    if(tab==='people'||tab==='home'){selectCategory('followers');void scanState();}
    if(tab==='rank'&&rankSource==='hot') void ensureGlobalHot();
    if(tab==='rank'&&rankSource==='creators') void ensureCreators();
    if(tab==='check') void sync(true);
    document.querySelector('#panel')!.scrollTop=0;
    showStatus();
    renderTabs();
  } else if (el.dataset.kind) {
    kind = el.dataset.kind as Board;
  } else if (el.dataset.mode) {
    delete settings.weights;
    settings.mode = el.dataset.mode as Mode;
    save();
  } else if (el.dataset.post) {
    expanded = expanded === el.dataset.post ? null : el.dataset.post;
  } else if (el.dataset.reset) {
    delete settings.weights;
    Object.assign(settings, defaultThresholds, { mode: 'early' });
    save();
  }
  renderPanel();
});

app.addEventListener('change', e => {
  const input=e.target as HTMLInputElement;
  if(input.id!=='backupFile') return;
  const file=input.files?.[0];
  input.value='';
  if(!file) return;
  if(backupBusy) return;
  backupBusy=true;
  document.querySelector('#importBackup')?.setAttribute('aria-disabled','true');
  const exportButton=document.querySelector<HTMLButtonElement>('#exportBackup');
  if(exportButton) exportButton.disabled=true;
  void importLocalBackup(file).finally(()=>{
    backupBusy=false;
    renderPanel(false);
  });
});

app.addEventListener('change', e => {
  const el = e.target as HTMLInputElement;
  if (!el.dataset.key) return;
  const key = el.dataset.key as keyof Thresholds;
  if (!el.checkValidity() || !Number.isFinite(el.valueAsNumber)) {
    el.reportValidity();
    return;
  }
  settings[key] = el.valueAsNumber;
  save();
});

renderTabs();
renderPanel();
