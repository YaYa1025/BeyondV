import {localize,translate} from './locale';
import {command,displayView,filtersView,rulesView,scopeView,esc} from './controls';
import {preferences,matches,problems,english} from '../../lib/preferences';
import {interval} from '../../lib/metrics';
import { officialAvatar, type Person } from '../../lib/followers';
import './style.css';
import '../../lib/chips.css';
import { today } from '../../lib/records';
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

type Tab = 'people' | 'context' | 'rank' | 'compare' | 'settings';

// Subscribe before the initial asynchronous read, including when another panel changes the option.
let autoFollowers:boolean|undefined;
browser.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local'||!changes.autoFollowers) return;
  autoFollowers=changes.autoFollowers.newValue!==false;
  const checkbox=document.querySelector<HTMLInputElement>('#auto');
  if(checkbox) checkbox.checked=autoFollowers;
});
const stored = await browser.storage.local.get(['settings','paused','autoFollowers']);
autoFollowers??=stored.autoFollowers!==false;
let paused = Boolean(stored.paused);
let account = '';
let statusLine = '';
let revision = 0;
const settings=preferences(stored.settings);
for (const key of Object.keys(defaultThresholds) as (keyof Thresholds)[]) {
  if (!Number.isFinite(settings[key]) || settings[key]<0) settings[key] = defaultThresholds[key];
}

const app = document.querySelector<HTMLDivElement>('#app')!;
let captured: Observation[] = [];

let tab: Tab = 'people';
let kind: RankKind = 'views';
let expanded: string | null = null;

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

const kindNames: Record<RankKind, string> = {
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
function save(): void {
  void browser.storage.local.set({settings}).catch(()=>window.alert(label('设置保存失败，请检查本地空间。')));
}

function feed(): Observation[] {
  return today(captured,Date.now(),settings.depth,settings.source);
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
    const value=kind==='growth'?formatNumber(r.speed)+'/时':kind==='multiplier'?fixed(r.s.multiplier,1)+'×':kind==='potential'?fixed(r.score,1):formatNumber(v.views);
    return `<article class="rankrow">
      <button class="who" data-post="${v.postId}" aria-expanded="false"><strong>${index+1}</strong>${face(v.username,v.avatar)}
      <span class="identity"><b>@${esc(v.username)}</b><small>${badgeNames[v.verifiedType]} · ${clock(v.sampledAt)}</small></span>
      <span class="result">${value}<small>${kind==='views'?kindNames[kind]:formatNumber(v.views)+' 浏览'}</small></span></button>
      <a class="pid" href="https://x.com/${esc(v.username)}/status/${v.postId}" target="_blank" rel="noreferrer" aria-label="原帖 #${v.postId}">↗</a></article>`;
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
  return `<div class="empty"><span class="empty-mark">—</span><b>${esc(title)}</b><p>${esc(hint)}</p></div>`;
}

function rankView(): string {
  const all = rows();
  const list = rank(all, kind);
  const cov = coverage(raw());
  const growthCount = all.filter(r => r.hasGrowth).length;
  if (!all.length) {
    return `<div class="section-head"><h2>榜单</h2><span>0 条</span></div>
      ${account ? emptyView('当前样本没有帖子', '仅统计能读到发布时间和浏览量的帖子。') : ''}`;
  }
  let note = '';
  if (kind==='growth' && growthCount < all.length) note = growthCount
    ? '仅列最近一小时有增长、两次读数间隔不超过一小时的帖子。'
    : '今天已读 '+all.length+' 条，暂未观察到近期增长。点「总浏览量」查看已读帖子。';
  if (kind==='multiplier' && !list.length) note = '暂无有效粉丝数。可在 X 悬停作者头像，等名片显示粉丝数。零粉不计算倍数。';
  if (kind==='potential') {
    note = settings.weights?'按自定义权重试算，缺少必要项不评分。':omitMultiplier(all,settings.mode) ? '缺少有效倍数，整榜按速度、新鲜度和互动率评分。' : '仅列倍数、速度、新鲜度和互动率齐全的帖子。';
    if (!list.length) note += settings.mode==='lowFan' ? '低粉模式需要有效粉丝数，可切换到提前发现。' : '当前没有满足条件的帖子。';
  }
  return `
    <div class="section-head"><h2>榜单</h2><span>今日前 ${list.length} 条</span></div>
    <div class="segment">${(Object.keys(kindNames) as RankKind[]).map(k =>
      `<button data-kind="${k}" class="${kind === k ? 'on' : ''}">${kindNames[k]}</button>`).join('')}</div>
    <div class="cover">粉丝覆盖 <b>${cov.known}/${cov.total}</b> 位作者</div>
    ${note && !list.length ? '<div class="notice">'+note+'</div>' : ''}
    <div class="cards">${list.map(card).join('')}</div>`;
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
  return `<div class="segment"><button data-share="views" class="${byPosts?'':'on'}">浏览量</button>
    <button data-share="posts" class="${byPosts?'on':''}">帖子数</button></div>
    <section class="comparison"><h2>${winner}</h2>
    <div class="legend"><span>蓝 V　${percent}</span><span>无标记　${share===null?'—':fixed((1-share)*100,1)+'%'}</span></div>
    ${share===null?'':`<div class="bar"><i style="width:${percent}"></i></div>`}
    <table><thead><tr><th>今日</th><th>蓝 V</th><th>无标记</th></tr></thead>
    <tbody>${stats.map(([key,a,b])=>`<tr><th>${key}</th><td>${a}</td><td>${b}</td></tr>`).join('')}</tbody></table></section>
    <div class="cover">有效样本 ${c.eligible} 帖 · 排除其他标记 ${c.excluded} 帖</div>
    <details><summary>统计范围</summary>${counts}<p>互动率括号内为有效帖数。只比较当前样本。</p></details>`;
}

function settingsView(): string {
  const omit = omitMultiplier(enrich(feed()),settings.mode);
  const w = weightsFor(settings.mode, false, omit, settings.weights);
  const maxW = Math.max(...Object.values(w));
  return `
    <div class="section-head"><h2>设置</h2><span>本地保存</span></div>
    <div class="settings"><section class="sheet"><h3>数据读取</h3><label class="auto"><input id="auto" type="checkbox" ${autoFollowers?'checked':''}> 打开 X 或切号时同步粉丝总数和首屏</label>
    <p class="disclaimer">在后台读取本人主页总数和粉丝首屏，完成后自动关闭。</p>
    </section>${displayView(settings)}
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
    ${rulesView(settings)}</section><button class="reset" data-reset="1">恢复默认评分和门槛</button></details><details id="storageOptions"><summary>清理记录</summary>
    <button class="reset" id="clear" ${paused && account ? '' : 'disabled'}>清除当前账号的本地记录</button>
    <p class="disclaimer">清除前请先暂停采集。保留其他账号、旧版未归属记录和设置。</p>
    <p class="disclaimer">设置只存在此浏览器。数据来自页面只读捕获，改门槛只影响本地判定。</p></details></div>`;
}

let page = 'feed';
type Total={count:number;approx:boolean;at:number};
let total:Total|undefined;
const inPanel=location.search==='?panel';
document.documentElement.classList.toggle('side',inPanel);
function totalText(){
  return total?(total.approx?'≈':'')+formatNumber(total.count):'—';
}
let people: Person[] = [];
let filter = 'all';
let search = '';
let selected = '';
let limit=50;
let progress='';
const roleNames = {blue:'蓝 V',none:'非蓝 V',unknown:'认证未知',other:'其他认证'};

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
    <span class="identity"><b>${esc(p.name||p.handle)}</b> <span class="chip ${p.badge==='blue'?'blue':'muted'}">${roleNames[p.badge]}</span>
    <small>@${esc(p.handle)}</small></span>`;
}
let following='';
let followRevision=0;
async function restoreFollow(){
  const id=++followRevision;
  const key='follow:'+account;
  const status=(await browser.storage.session.get(key))[key] as {target:string;busy:boolean;ok?:boolean;at:number}|undefined;
  if(id!==followRevision || !status || Date.now()-status.at>60000) return;
  following=status.busy?status.target:'';
  document.querySelector('[role=status]')!.textContent=status.busy||status.ok?'':label('未确认回关，请检查账号或关注请求')+' @'+status.target;
  if(tab==='people') renderPanel(false);
}
browser.storage.onChanged.addListener((changes,area)=>{
  if(area==='session' && changes['follow:'+account]) void restoreFollow();
});
function followAction(p:Person){
  if(p.mutual) return '<span class="relation" data-state="互相关注">互相关注</span>';
  return `<button class="relation follow" data-backfollow="${p.handle}" title="${relation(p)} @${p.handle}" ${following||paused?'disabled':''}>${following===p.handle?'确认中':p.mutual===null?'核实回关':'回关'}</button>`;
}
function personRows() {
  if(account && search.trim().replace(/^@/,'').toLowerCase()===account)
    return '<button class="reset" data-filter="reset">这是当前登录账号，点此查看全部粉丝</button>';
  const list=people.filter(p=>(filter==='all'||p.badge===filter) && (p.name+' @'+p.handle).toLowerCase().includes(search.trim().toLowerCase()));
  const group=(p:Person)=>p.read?'已读':'未读';
  list.sort((a,b)=>Number(a.read)-Number(b.read));
  return list.slice(0,limit).map((p,i)=>`${i===0 || list[i-1]!.read!==p.read
    ? '<div class="group-title">'+group(p)+'</div>':''}<div class="person ${p.read?'':'unread'}" data-person="${p.handle}"><button class="profileRow">${personHeader(p)}</button>
    ${followAction(p)}
    <span class="when">${personTime(p)}<small>${p.followed?'关注时间':'首次发现'}</small></span></div>`).join('') + (list.length>limit?'<button class="reset" data-more>显示更多</button>':'') ||
    (people.length ? '<button class="reset" data-filter="reset">没有匹配结果，清除筛选</button>' :
    emptyView(account?'本机暂无粉丝记录':'等待识别 X 账号',account?'首屏没有记录不代表粉丝数为零。':'请在 X 中登录或切换账号。'));
}
function peopleView() {
  const p=people.find(p=>p.handle===selected);
  if(p) return `<button class="more" data-back>← 返回粉丝列表</button><div class="person">${personHeader(p)}</div>
    <p>${p.followed?'关注时间':'首次发现'}　${personTime(p)}</p><p>关注关系　${relation(p)}</p>
    <a class="profile" href="https://x.com/${p.handle}" target="_blank" rel="noreferrer">查看 X 主页 ↗</a>`;
  const tabs=[['all','全部'],['blue','蓝 V'],['none','非蓝 V']];
  return `<div class="section-head"><h2>谁关注了我</h2><span class="count">${people.filter(p=>!p.read).length} 未读</span><button class="more" data-read ${people.some(p=>!p.read)?'':'disabled'}>全部已读</button></div>
    <div class="fanTotals"><strong id="totalFans">${totalText()}</strong> 总粉丝 <span>已收录 ${people.length} 人</span>
      <small>${total?new Date(total.at).toLocaleString()+' 更新':autoFollowers?'暂未读到总数':'自动同步已关闭'}</small></div>
    <input id="find"  aria-label="搜索粉丝" placeholder="搜索昵称或 @账号" value="${esc(search)}">
    <div class="tabs filters">${tabs.map(([key,title])=>`<button class="${filter===key?'on':''}" data-filter="${key}">${title} ${key==='all'?people.length:people.filter(p=>p.badge===key).length}</button>`).join('')}</div>
    <div id="people">${personRows()}</div><p class="disclaimer">仅显示本机记录。首次发现不等于关注时间。</p>`;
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
function renderTabs(): void {
  document.querySelectorAll<HTMLElement>('[data-tab]').forEach(el => {
    if (el.dataset.tab==='context') {
      el.hidden=!page.includes(':');
      el.textContent=label(page.startsWith('post:')?'详情':'主页');
    }
    el.classList.toggle('on', el.dataset.tab === tab);
  });
}

let lastHtml = '';
function renderPanel(animate = true): void {
  const panel = document.querySelector<HTMLElement>('#panel')!;
  document.documentElement.dataset.theme=settings.theme==='auto'?(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):settings.theme;
  const scope=tab==='rank'||tab==='compare'?scopeView(settings,raw()):'';
  const html = scope+(tab==='people' ? peopleView() : tab==='context' ? contextView() : tab === 'rank' ? rankView() : tab === 'compare' ? compareView() : settingsView());
  const signature=settings.language+settings.theme+html;
  if (!animate && lastHtml === signature) return;
  lastHtml = signature;
  const input=panel.querySelector<HTMLInputElement>('#find');
  const caret=input && input===document.activeElement ? input.selectionStart : null;
  const open=[...panel.querySelectorAll('details[open][id]')].map(el=>el.id);
  panel.innerHTML = html;
  for(const id of open) panel.querySelector('details#'+id)?.setAttribute('open','');
  const en=english(settings);
  document.documentElement.lang=en?'en':'zh-CN';
  document.querySelector('.brand p')!.textContent=en?'Local only':'仅本机';
  for(const el of document.querySelectorAll<HTMLElement>('[data-tab]')){
    const label=({rank:'榜单',compare:'对比',settings:'设置',context:page.startsWith('post:')?'详情':'主页'} as Record<string,string>)[el.dataset.tab!];
    if(label) el.textContent=en?translate(label):label;
  }
  showStatus();
  if(en) localize(panel);
  const next=panel.querySelector<HTMLInputElement>('#find');
  if(next && caret!==null) {next.focus({preventScroll:true});next.setSelectionRange(caret,caret);}
  panel.classList.toggle('quiet',!animate);
  panel.classList.remove('enter');
  if (!animate) return;
  void panel.offsetWidth;
  panel.classList.add('enter');
}

app.innerHTML = `
  <header class="head">
    <div class="brand"><img class="mark" src="icon.svg" alt=""><div><h1>BeyondV</h1><p>仅本机</p></div></div>
    <button id="layout" class="chip">${label(inPanel?'切到浮窗':'切到右侧栏')}</button>
    <button class="chip demo" id="pause"></button>
  </header>
  <div class="status" id="status"></div>
  <div role="status"></div>
  <nav class="tabs dock" aria-label="主导航">
    <button data-tab="people">粉丝</button>
    <button data-tab="context" hidden></button>
    <button data-tab="rank">榜单</button>
    <button data-tab="compare">对比</button>
    <button data-tab="settings">设置</button>
  </nav>
  <main id="panel" class="panel"></main>

`;

const currentWindow=await browser.windows.getCurrent();
const layoutButton=document.querySelector<HTMLButtonElement>('#layout')!;
layoutButton.onclick=async()=>{
  layoutButton.disabled=true;
  try{
    const opened=inPanel?Promise.resolve():browser.sidePanel.open({windowId:currentWindow.id!});
    const saved=browser.runtime.sendMessage({type:'layout',panel:!inPanel});
    await opened;
    if(!await saved) throw Error('layout');
    if(inPanel) await browser.action.openPopup();
    window.close();
  }catch{
    layoutButton.disabled=false;
    document.querySelector('[role=status]')!.textContent='请点击工具栏图标重新打开';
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
  if (clear) clear.disabled = !paused || !account;
  pauseButton.textContent = paused ? '恢复采集' : '暂停采集';
  statusEl.textContent = (account ? '@'+account+' · ' : '') + (paused ? '全部账号已暂停' : tab==='people' && progress && !scenes[page] && !statusLine.includes('失败') ? progress : statusLine);
  if(english(settings)){
    pauseButton.textContent=translate(pauseButton.textContent);
    statusEl.textContent=translate(statusEl.textContent);
    const peopleTab=document.querySelector('[data-tab="people"]')!;
    peopleTab.textContent=translate(peopleTab.textContent!);
  }
}

let refreshAt = 0;
let reading = false;
let scope = 0;
async function sync(force = false) {
  const id = ++revision;
  const [active] = await browser.tabs.query({active:true,currentWindow:true});
  const result = active?.id ? await browser.tabs.sendMessage(active.id,{type:'status'}).catch(()=>null) : null;
  if (id!==revision) return;
  const next = result?.account ?? '';
  const changed = next!==account;
  progress=result?.progress??'';
  const switched=page!==(result?.page??'feed');
  page=result?.page??'feed';
  if (changed || switched) {
    refreshAt=0;
    reading=false;
    scope++;
    selected=search='';
    limit=50;
    filter='all';
    if (tab!=='settings') tab=page.includes(':')?'context':page==='foreign'?'rank':'people';
    renderTabs();
  }
  if (changed) {
    document.querySelector('[role=status]')!.textContent='';
    total=undefined;
    people=[];
    following='';
    followRevision++;
    account=next;
    if(account) void restoreFollow();
    captured=[];
    expanded=null;
    if (tab!=='settings') renderPanel(false);
  }
  statusLine = !result ? '请打开 X，更新扩展后请刷新原页' :
    result.conflict ? '检测到不同账号，已停止采集。请等切号完成后刷新 X。' :
    !next ? '无法确认账号，已停止采集。请展开 X 左侧导航，显示个人资料入口。' :
    result.failed==='quota' ? '保存失败 · 本地空间不足' :
    result.failed==='connection' ? '保存失败 · 后台连接中断，请重载扩展并刷新 X' :
    result.failed ? '保存失败 · 本地记录写入异常' :
    scenes[page] ? scenes[page]+(page==='foreign'?' · 不记录':result.lastScan?' · '+result.summary:'') :
    !result.lastScan ? '等待页面数据' :
    sourceName(result.source)+' · '+(result.summary || '请刷新 X 加载新版')+' · '+clock(new Date(result.lastScan).toISOString());
  showStatus();
  if (!next || (!force && !switched && !changed && Date.now()<refreshAt)) return;
  if(reading) return;
  reading=true;
  const requestScope=scope;
  const key = 'posts:'+next;
  const data = await browser.storage.local.get([key,'people:'+next,'total:'+next]).catch(()=>null);
  if(scope!==requestScope) return;
  reading=false;
  if(!data) {
    statusLine='读取失败 · 暂时无法打开本地记录';
    progress='';
    showStatus();
    return;
  }

  total=data['total:'+next] as Total|undefined;
  people=(data['people:'+next]??[]) as Person[];
  showStatus();
  captured = (data[key] ?? []) as Observation[];
  refreshAt = Math.min(Date.now()+30000,new Date().setHours(24,0,0,0));
  if (tab!=='settings') renderPanel(false);
}
async function control(action: {type:'pause';paused:boolean} | {type:'clear';account:string} | {type:'read';account:string;handles:string[]}) {
  const result = await browser.runtime.sendMessage(action).catch(()=>null);
  if (!result?.ok) window.alert(label('本地操作未完成，请检查暂停状态或重新加载扩展。'));
  else if (action.type==='clear') window.alert(label('已清除 @'+action.account+' 的本地记录。'));
}
pauseButton.onclick = ()=>void control({type:'pause',paused:!paused});
browser.storage.onChanged.addListener((changes,area)=>{
  if (area!=='local') return;
  if(changes.settings) {
    const next=preferences(changes.settings.newValue);
    if(JSON.stringify(next)!==JSON.stringify(settings)) {
      Object.assign(settings,next);
      if(!next.weights) delete settings.weights;
      renderPanel(false);
    }
  }
  if (changes.paused) { paused=Boolean(changes.paused.newValue); showStatus(); if(tab==='people') renderPanel(false); }
  const totalChange=changes['total:'+account];
  if(totalChange) total=totalChange.newValue as Total|undefined;
  const followers=changes['people:'+account];
  const posts=changes['posts:'+account];
  if(followers) people=(followers.newValue??[]) as Person[];
  if(posts) captured=(posts.newValue??[]) as Observation[];
  if(totalChange||followers || posts) {
    showStatus();
    if(tab!=='settings' && (tab!=='people'||followers||totalChange)) renderPanel(false);
  }
  if(changes.paused) void sync(true);
});
browser.runtime.onMessage.addListener(msg=>{
  if(msg?.type==='viewerChanged') void sync(true);
});
browser.tabs.onActivated.addListener(()=>void sync(true));
matchMedia('(prefers-color-scheme: light)').addEventListener('change',()=>{
  if(settings.theme==='auto') renderPanel(false);
});
window.setInterval(()=>void sync(),1000);
showStatus();
void sync(true);

for(const event of ['submit','click','change']) app.addEventListener(event,e=>{
  if(command(e,settings)){save();renderPanel();}
});
app.addEventListener('input', e=>{
  const input=e.target as HTMLInputElement;
  if(input.id!=='find') return;
  limit=50;
  search=input.value;
  lastHtml='';
  document.querySelector('#people')!.innerHTML=personRows();
    if(english(settings)) localize(document.querySelector('#people')!);
});

app.addEventListener('click', e => {
  const target=(e.target as HTMLElement).closest<HTMLElement>('[data-backfollow]')?.dataset.backfollow;
  if(target){
    if(following||paused) return;
    const user=account;
    following=target;
    const feedback=document.querySelector('[role=status]')!;
    feedback.textContent='';
    renderPanel(false);
    void browser.runtime.sendMessage({type:'followBack',account:user,target}).catch(()=>false).then(ok=>{
      if(account!==user) return;
      following='';
      feedback.textContent=ok?'':label('未确认回关，请检查账号或关注请求')+' @'+target;
      renderPanel(false);
    });
    return;
  }
  if ((e.target as HTMLElement).hasAttribute('data-more')) {
    limit+=50;
    document.querySelector('#people')!.innerHTML=personRows();
    if(english(settings)) localize(document.querySelector('#people')!);
    return;
  }
  const button=(e.target as HTMLElement).closest<HTMLButtonElement>('[data-filter],[data-person],[data-read],[data-back]');
  if(button) {
    const {filter:value,person}=button.dataset;
    if(value==='reset') {search=''; filter='all';}
    else if(value) filter=value;
    else if(button.hasAttribute('data-back')) selected='';
    else {
      if(person) selected=person;
      void control({type:'read',account,handles:person?[person]:people.filter(p=>!p.read).map(p=>p.handle)});
    }
    renderPanel();
    return;
  }
  if ((e.target as HTMLElement).id==='clear' && paused && account) {
    if (window.confirm(label('永久清除 @'+account+' 在本机的全部帖子和粉丝记录？此操作无法撤销。'))) {
      void control({type:'clear',account});
    }
    return;
  }
  const share=(e.target as HTMLElement).closest<HTMLElement>('[data-share]');
  if(share) { byPosts=share.dataset.share==='posts'; renderPanel(); return; }
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tab],[data-kind],[data-mode],[data-post],[data-reset]');
  if (!el) return;
  if (el.dataset.tab) {
    tab = el.dataset.tab as Tab;
    document.querySelector('#panel')!.scrollTop=0;
    showStatus();
    renderTabs();
  } else if (el.dataset.kind) {
    kind = el.dataset.kind as RankKind;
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
  const el = e.target as HTMLInputElement;
  if(el.id==='auto') {
    void browser.storage.local.set({autoFollowers:el.checked});
    return;
  }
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
