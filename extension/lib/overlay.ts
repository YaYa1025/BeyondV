import chipStyle from './chips.css?inline';
import { classify, enrich, fixed, formatNumber, scoreAll, type Observation } from './metrics';
import { today } from './records';
import { english, matches, problems, type Settings } from './preferences';

export function overlay(change:(key:string)=>void) {
  const mounted=new Map<Element,{host:HTMLElement;b:HTMLButtonElement;line:HTMLElement;detail:HTMLElement;views:HTMLElement;id:string}>();
  const bar=document.createElement('div');
  bar.setAttribute('data-bv-menu','');
  const menu=bar.attachShadow({mode:'closed'});
  const buttons=document.createElement('div');
  const style=document.createElement('style');
  style.textContent='div{display:flex;gap:3px;flex-wrap:wrap;padding:5px;font:12px system-ui}button{font:inherit;border:0;color:inherit;border-radius:18px;background:#8296b31c;padding:6px 9px;cursor:pointer;transition:background .18s}button:hover{background:#548ada40}button[aria-pressed=true]{background:#1264ce;color:white}';
  menu.append(style,buttons);
  let last='';
  function remove(a:Element) {
    const ui=mounted.get(a);
    ui?.host.remove();
    ui?.views.remove();
    a.removeAttribute('data-bv-hidden');
    a.removeAttribute('data-bv-line');
    mounted.delete(a);
  }
  function reset(){
    for(const a of mounted.keys()) remove(a);
    bar.remove();
    cache=undefined;
  }
  function analyze(list:Observation[],s:Settings,now:number,user:string){
    const rows=enrich(today(list,now,'loaded'),now);
    const byId=new Map(rows.map(r=>[r.post.postId,r]));
    const sample=scoreAll(enrich(today(list,now,s.depth,s.source),now),s.mode,s.weights);
    const scores=new Map(sample.map(r=>[r.post.postId,r]));
    const count=enrich(today(list,now),now).filter(r=>classify(r,s).length).length;
    const seen=new Map(list.filter(p=>p.seenAt).map(p=>[p.postId,p]));
    const replies=new Map<string,{incoming:number;outgoing:number}>();
    for(const p of seen.values()){
      const parent=p.parentId&&seen.get(p.parentId);
      if(!parent || parent.parentId || parent.authorId===p.authorId) continue;
      const incoming=parent.authorId===user;
      if(!incoming && p.authorId!==user) continue;
      const author=incoming?p.authorId:parent.authorId;
      const pair=replies.get(author)??{incoming:0,outgoing:0};
      if(incoming) pair.incoming++; else pair.outgoing++;
      replies.set(author,pair);
    }
    return {list,s,user,replies,minute:Math.floor(now/60000),count,byId,scores};
  }
  let cache:ReturnType<typeof analyze>|undefined;
  function paint(nodes:Map<Element,{id:string;author?:Element}>,list:Observation[],s:Settings,user:string){
    const en=english(s);
    const now=Date.now();
    if(cache?.list!==list||cache.s!==s||cache.user!==user||cache.minute!==Math.floor(now/60000)) cache=analyze(list,s,now,user);
    const {count,byId,scores}=cache;
    for(const a of mounted.keys()) if(!nodes.has(a)||!s.enhance) remove(a);
    if(!nodes.size||!s.enhance) {bar.remove();return count;}
    const first=nodes.keys().next().value!;
    const container=first.closest('[data-testid=primaryColumn],main')??first.parentElement;
    if(container && bar.parentElement!==container) container.prepend(bar);
    if(last!==s.quick+en){
      last=s.quick+en;
      buttons.replaceChildren();
      const names=en?['All','Blue','Unmarked','Breakout','Surging','Custom']:['全部','仅蓝 V','仅无标记','低粉爆款','正在爆发','自定义'];
      ['all','blue','none','hot','burst','custom'].forEach((key,i)=>{
        const b=document.createElement('button');
        b.textContent=names[i]!;
        b.setAttribute('aria-pressed',String(key===s.quick));
        b.onclick=()=>change(key);
        buttons.append(b);
      });
    }
    for(const [a,{id,author}] of nodes){
      const r=byId.get(id);
      if(!r){remove(a);continue;}
      let ui=mounted.get(a);
      if(!ui||ui.id!==id||!ui.host.isConnected){
        if(ui) remove(a);
        const host=document.createElement('div');
        host.setAttribute('data-bv-post',id);
        host.style.cssText='min-width:0;width:100%;flex-basis:100%;box-sizing:border-box';
        const root=host.attachShadow({mode:'closed'});
        const css=document.createElement('style');
        css.textContent=chipStyle+`button{font:inherit;color:inherit;background:none;border:0;padding:0;display:block;width:100%;text-align:left;cursor:pointer}
          button{position:relative;text-align:left}
          small{display:none;position:absolute;bottom:100%;left:0;z-index:4;max-width:340px;padding:8px 10px;color:white;background:#17253b;border-radius:9px;font:12px/1.55 system-ui;pointer-events:none;box-shadow:0 4px 16px #0002}
          button[aria-expanded=true] small{position:static;max-width:none}
          button[aria-expanded=true] small,button.hover:hover small,button.hover:focus-visible small{display:block}`;
        const b=document.createElement('button'),line=document.createElement('span'),detail=document.createElement('small');
        b.append(line,detail);
        b.onclick=e=>{
          e.preventDefault();e.stopPropagation();
          b.setAttribute('aria-expanded',String(b.getAttribute('aria-expanded')!=='true'));
        };
        root.append(css,b);
        const views=document.createElement('span');
        views.style.cssText='font:13px system-ui;white-space:nowrap;align-self:center;margin-inline:3px';
        views.dataset.bvViews=id;
        const body=a.querySelector('[data-testid=tweetText]');
        if(body && body.closest('article,[role=article],[data-testid=tweet]')===a) body.before(host);
        else if(author) author.after(host);
        else a.append(host);
        ui={host,b,line,detail,views,id};
        mounted.set(a,ui);
      }
      const {host,b,line,detail,views}=ui;
      const p=r.post,m=r.s;
      const hit=matches(r,s),labels=classify(r,s);
      a.toggleAttribute('data-bv-hidden',s.action==='hide'&&!hit);
      a.toggleAttribute('data-bv-line',s.stripe&&!!labels.length);
      const own=(el:Element)=>el.closest('article,[role=article],[data-testid=tweet]')===a && !el.closest('[data-testid=quoteTweet],[data-slot=embedded-tweet-frame]');
      const group=[...a.querySelectorAll('[role=group]')].find(own);
      const native=group && [...group.querySelectorAll('a[href*="/analytics"],[data-engagement-action=generic] button')].some(n=>own(n)&&/\d/.test(n.textContent));
      const bottom=s.showViews && s.viewPosition==='actions' && group;
      const compact=(n:number)=>new Intl.NumberFormat(en?'en':'zh-CN',{notation:'compact',maximumFractionDigits:1}).format(n);
      if(bottom && !native){
        const text='▥ '+compact(p.views);
        if(views.textContent!==text) views.textContent=text;
        views.title=formatNumber(p.views)+(en?' views':' 浏览');
        if(views.parentNode!==group) group.append(views);
      }else views.remove();
      const chips:[string,string][]=[];
      const pair=cache.replies.get(p.authorId);
      if(s.interactions && s.density!=='mini'){
        chips.push(['incoming',(en?'From ':'回我 ')+(pair?.incoming??0)],['outgoing',(en?'To ':'我回 ')+(pair?.outgoing??0)]);
      }
      if(s.showViews && !bottom) chips.push(['views',compact(p.views)+(en?' views':' 浏览')]);
      if(s.fansOn) chips.push(['fans',(p.followers===null?'—':compact(p.followers))+(en?' fans':' 粉丝')]);
      if(s.quick!=='all'&&hit&&s.action==='mark') chips.push(['tag',en?'Match':'符合']);
      if(s.plain&&p.verifiedType==='none') chips.push(['tag',en?'Unmarked':'无标记']);
      if(s.tags && s.density!=='mini') for(const label of labels) chips.push(['tag',en?({'低粉爆款':'Breakout','早期潜力':'Early','正在爆发':'Surging','超级爆款':'Viral'}[label]??label):label]);
      if(s.showSpeed && m.avgSpeed!==null){
        const level=s.speeds.filter(n=>m.avgSpeed!>=n).length;
        const unit=s.unit==='minute';
        const title=(en?['','Rising ','Hot ','Viral ']:['','涌浪 ','沸腾 ','喷发 '])[level]!;
        chips.push(['speed level'+level,title+compact(m.avgSpeed/(unit?60:1))+(unit?(en?'/min':'/分'):(en?'/h':'/时'))]);
      }
      const key=JSON.stringify(chips);
      if(line.dataset.key!==key){
        line.dataset.key=key;
        line.replaceChildren(...chips.map(([name,value])=>{
          const tag=document.createElement('i'); tag.className=name;tag.textContent=value;return tag;
        }));
      }
      line.className='bv-tags '+s.skin;
      host.hidden=!chips.length;
      b.classList.toggle('hover',s.hoverInfo);
      const scored=scores.get(id);
      const score=scored?.post===p?scored.score:null;
      const full=[s.showViews&&formatNumber(p.views)+(en?' views':' 浏览'),fixed(m.multiplier,1)+'×',fixed(m.engagementRate,2)+'%',
        (en?'Score ':'潜力 ')+fixed(score,1),formatNumber(m.avgSpeed)+(en?'/h avg':'/时均速'),
        m.ageHours!==null&&Math.round(m.ageHours*60)+(en?' min':' 分钟'),r.hasGrowth&&formatNumber(r.speed)+(en?'/h recent':'/时近期'),
        new Date(p.updatedAt??p.sampledAt).toLocaleTimeString(),scored?.post===p?problems(scored,en):(en?'Outside current sample':'不在当前评分样本')].filter(Boolean).join(' · ');
      if(detail.textContent!==full) detail.textContent=full;
      if(host.dataset.density!==s.density){
        host.dataset.density=s.density;
        b.setAttribute('aria-expanded',String(s.density==='full'));
      }
    }
    return count;
  }
  return {paint,reset};
}