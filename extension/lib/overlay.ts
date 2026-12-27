import chipStyle from './chips.css?inline';
import { classify, enrich, fixed, formatNumber, scoreAll, type Observation } from './metrics';
import { today } from './records';
import { english, matches, problems, type Settings } from './preferences';
import { layoutDetail } from './detail-layout';

export function overlay(change:(key:string)=>void) {
  type Mounted={
    host:HTMLElement;
    b:HTMLButtonElement;
    line:HTMLElement;
    detail:HTMLElement;
    inline:HTMLElement;
    views:HTMLElement;
    id:string;
    actionGroup:Element|null;
  };
  const mounted=new Map<Element,Mounted>();
  const bar=document.createElement('div');
  bar.setAttribute('data-bv-menu','');
  const menu=bar.attachShadow({mode:'closed'});
  const buttons=document.createElement('div');
  const style=document.createElement('style');
  style.textContent=`div{display:flex;gap:3px;flex-wrap:wrap;padding:5px;font:12px system-ui}
    button{font:inherit;border:0;color:inherit;border-radius:18px;background:#8296b31c;padding:6px 9px;cursor:pointer;transition:background .18s}
    button:hover{background:#548ada40}button[aria-pressed=true]{background:#1264ce;color:white}
    button:focus-visible{outline:2px solid #1d9bf0;outline-offset:2px}
    @media(prefers-reduced-motion:reduce){button{transition:none!important}}`;
  menu.append(style,buttons);

  const portal=document.createElement('div');
  portal.setAttribute('data-bv-detail-layer','');
  portal.style.cssText='position:fixed;inset:0;width:0;height:0;pointer-events:none;z-index:2147483647';
  const portalRoot=portal.attachShadow({mode:'closed'});
  const portalStyle=document.createElement('style');
  portalStyle.textContent=`:host{all:initial}
    .bv-tip{position:fixed;top:0;left:0;box-sizing:border-box;width:max-content;max-width:min(340px,calc(100vw - 24px));max-height:calc(100vh - 24px);overflow-y:hidden;overscroll-behavior:contain;padding:9px 11px;border:1px solid var(--detail-border);border-left:3px solid #1d9bf0;border-radius:11px;background:var(--detail-bg);color:var(--detail-ink);box-shadow:0 10px 28px #0f141926,0 1px 2px #0f14191f;font:12px/1.55 "Segoe UI","Microsoft YaHei",system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:normal;overflow-wrap:anywhere;opacity:0;visibility:hidden;pointer-events:none;transform:translateY(var(--detail-shift,-4px)) scale(.985);transition:opacity .14s ease,transform .14s ease,visibility 0s linear .14s;scrollbar-width:thin;scrollbar-color:var(--detail-scroll) transparent}
    .bv-tip[data-placement=top]{--detail-shift:4px;transform-origin:bottom left}
    .bv-tip[data-placement=bottom]{--detail-shift:-4px;transform-origin:top left}
    .bv-tip.show{opacity:1;visibility:visible;transform:none;transition:opacity .14s ease,transform .14s ease,visibility 0s}
    .bv-tip.scrollable{pointer-events:auto}
    .bv-tip-copy{display:block}
    :host{--detail-bg:#ffffff;--detail-ink:#0f1419;--detail-border:#cfd9de;--detail-scroll:#94a3b8}
    :host([data-theme=dark]){--detail-bg:#16181c;--detail-ink:#e7e9ea;--detail-border:#343a40;--detail-scroll:#64748b}
    @media(prefers-reduced-motion:reduce){.bv-tip{transition:none!important}}`;
  const tip=document.createElement('div');
  tip.className='bv-tip';
  tip.dataset.theme='light';
  tip.setAttribute('role','tooltip');
  const tipText=document.createElement('span');
  tipText.className='bv-tip-copy';
  tip.append(tipText);
  portalRoot.append(portalStyle,tip);

  const postCss=chipStyle+`:host{display:block;width:100%;min-width:0;max-width:100%;--detail-ink:#0f1419;--detail-surface:#f7f9f9;--detail-border:#cfd9de}
    :host([hidden]){display:none!important}
    :host([data-theme=dark]){--detail-ink:#e7e9ea;--detail-surface:#16181c;--detail-border:#343a40}
    button.bv-toggle{font:inherit;color:inherit;background:none;border:0;padding:0;display:block;width:100%;text-align:left;cursor:pointer;border-radius:8px}
    button.bv-toggle:focus-visible{outline:2px solid #1d9bf0;outline-offset:2px}
    .bv-inline{display:grid;grid-template-rows:0fr;opacity:0;visibility:hidden;overflow:hidden;transition:grid-template-rows .18s ease,opacity .14s ease,visibility 0s linear .18s;color:var(--detail-ink)}
    .bv-inline.open{grid-template-rows:1fr;opacity:1;visibility:visible;transition:grid-template-rows .18s ease,opacity .14s ease,visibility 0s}
    .bv-inline-clip{min-height:0;overflow:hidden}
    .bv-detail-panel{margin-top:6px;padding:9px 11px;border:1px solid var(--detail-border);border-left:3px solid #1d9bf0;border-radius:10px;background:var(--detail-surface);font:12px/1.55 "Segoe UI","Microsoft YaHei",system-ui,sans-serif;font-variant-numeric:tabular-nums;white-space:normal;overflow-wrap:anywhere}
    .bv-detail-copy{display:block;color:inherit}
    @media(prefers-reduced-motion:reduce){button.bv-toggle,.bv-inline,.bv-tags i{transition:none!important;animation:none!important}}`;

  const colorLuminance=(value:string)=>{
    const match=/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?\s*\)/.exec(value);
    if(!match) return null;
    if(match[4]!==undefined&&Number(match[4])<=0.05) return null;
    const channels=[Number(match[1]),Number(match[2]),Number(match[3])].map(value=>{
      const channel=value/255;
      return channel<=0.04045?channel/12.92:Math.pow((channel+0.055)/1.055,2.4);
    });
    return channels[0]!*0.2126+channels[1]!*0.7152+channels[2]!*0.0722;
  };
  const pageTheme=(probe?:Element):'light'|'dark'=>{
    const rootScheme=document.documentElement?getComputedStyle(document.documentElement).colorScheme:'';
    const bodyScheme=document.body?getComputedStyle(document.body).colorScheme:'';
    const scheme=rootScheme+' '+bodyScheme;
    const hasDark=/\bdark\b/.test(scheme);
    const hasLight=/\blight\b/.test(scheme);
    if(hasDark!==hasLight) return hasDark?'dark':'light';
    for(let el:Element|null=probe??document.body;el;el=el.parentElement){
      const luminance=colorLuminance(getComputedStyle(el).backgroundColor);
      if(luminance!==null) return luminance<0.35?'dark':'light';
    }
    return matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
  };
  const actionGroupFor=(article:Element)=>{
    const own=(el:Element)=>el.closest('article,[role=article],[data-testid=tweet]')===article
      &&!el.closest('[data-testid=quoteTweet],[data-slot=embedded-tweet-frame]');
    const groups=[...article.querySelectorAll('[role=group]')].filter(own);
    let best:Element|null=null;
    let bestScore=0;
    for(const group of groups){
      const controls=[...group.querySelectorAll('button,a,[role=button]')].filter(own);
      if(!controls.length) continue;
      const tokens=new Set<string>();
      let score=0;
      for(const control of controls){
        if(control.matches('[data-engagement-action]')||control.closest('[data-engagement-action]')
          ||/\/analytics(?:[/?#]|$)/i.test(control.getAttribute('href')??'')){
          score+=3;
        }
        const label=[control.getAttribute('aria-label'),control.getAttribute('data-testid'),control.textContent]
          .filter(Boolean).join(' ').toLowerCase();
        const kinds:[string,RegExp][]=[
          ['reply',/\b(?:reply|replies)\b|回复|回覆/],
          ['repost',/\b(?:repost|reposts|retweet|retweets)\b|转发|转推|轉推/],
          ['like',/\b(?:like|likes)\b|喜欢|喜歡|点赞|點讚|[赞讚]/],
          ['bookmark',/\bbookmarks?\b|书签|書籤|收藏/],
          ['share',/\bshares?\b|分享/],
          ['views',/\b(?:views?|analytics)\b|浏览量|瀏覽|查看/],
        ];
        for(const [kind,pattern] of kinds){
          if(pattern.test(label)&&!tokens.has(kind)){tokens.add(kind);score++;}
        }
      }
      if(score>bestScore){best=group;bestScore=score;}
    }
    return best??groups.find(group=>group.querySelector('button,a,[role=button]'))??null;
  };
  const owns=(article:Element,el:Element|null)=>!!el
    && el.closest('article,[role=article],[data-testid=tweet]')===article
    && !el.closest('[data-testid=quoteTweet],[data-slot=embedded-tweet-frame]');
  const rowLike=(el:Element)=>{
    const style=getComputedStyle(el);
    return /flex|grid/.test(style.display)&&!style.flexDirection.startsWith('column')
      ||style.display==='inline-flex';
  };
  const insertTags=(article:Element,author:Element|undefined,host:HTMLElement)=>{
    const body=[...article.querySelectorAll('[data-testid=tweetText],[data-slot=tweet-text]')]
      .find(el=>owns(article,el));
    if(body){
      body.before(host);
      return;
    }
    let row=author?.parentElement;
    if(row&&row!==article&&row.contains(author!)){
      let block=row.parentElement;
      while(block&&block!==article&&rowLike(block)) {
        row=block;
        block=row.parentElement;
      }
      if(block&&block!==article&&block.contains(row)&&!rowLike(block)){
        const nextBody=[...block.children].find(child=>
          owns(article,child)&&child!==row&&(
            child.matches('[dir=auto]')||child.matches('[data-testid=tweetText],[data-slot=tweet-text]')
          )
        );
        if(nextBody){
          block.insertBefore(host,nextBody);
          return;
        }
        const actions=actionGroupFor(article);
        if(actions&&block.contains(actions)) row.after(host);
        else block.append(host);
        return;
      }
    }
    const actions=actionGroupFor(article);
    if(actions&&actions.parentElement&&article.contains(actions)) actions.before(host);
    else article.append(host);
  };
  const isExpanded=(ui:Mounted)=>ui.b.getAttribute('aria-expanded')==='true';
  let hoverInfo=true;
  let previewUi:Mounted|undefined;
  let previewHovering=false;
  let previewSuppressed:Mounted|undefined;
  let hideTimer=0;
  let positionFrame=0;

  function previewAvailable(ui:Mounted){
    return !previewSuppressed
      && (ui.b.matches(':hover')||ui.b.matches(':focus-visible')||previewHovering);
  }

  function setExpanded(ui:Mounted,open:boolean){
    ui.b.setAttribute('aria-expanded',String(open));
    ui.inline.classList.toggle('open',open);
    ui.inline.setAttribute('aria-hidden',String(!open));
    if(open){
      ui.host.dataset.theme=pageTheme(ui.host);
      hidePreview(true);
    }
  }
  function placeTip(ui:Mounted){
    const keepScroll=previewUi===ui&&tip.classList.contains('show')?tip.scrollTop:0;
    const anchor=ui.b.getBoundingClientRect();
    const vv=window.visualViewport;
    const zoomed=!!vv&&(Math.abs(vv.scale-1)>0.01||Math.abs(vv.offsetLeft)>0.5||Math.abs(vv.offsetTop)>0.5);
    const viewportWidth=Math.max(0,zoomed?vv.width:document.documentElement.clientWidth||window.innerWidth||0);
    const viewportHeight=Math.max(0,zoomed?vv.height:document.documentElement.clientHeight||window.innerHeight||0);
    const viewportLeft=zoomed?vv.offsetLeft:0;
    const viewportTop=zoomed?vv.offsetTop:0;
    if(anchor.width<=0||anchor.height<=0
      ||anchor.bottom<viewportTop||anchor.top>viewportTop+viewportHeight
      ||anchor.right<viewportLeft||anchor.left>viewportLeft+viewportWidth) return false;
    const action=ui.actionGroup?.isConnected?ui.actionGroup.getBoundingClientRect():null;
    const maxWidth=Math.max(0,Math.min(340,viewportWidth-24));
    tip.style.width='max-content';
    tip.style.maxWidth=maxWidth+'px';
    tip.style.maxHeight='none';
    tip.style.overflowY='hidden';
    tip.style.left='0px';
    tip.style.top='0px';
    tip.style.transition='none';
    tip.style.transform='none';
    const natural=tip.getBoundingClientRect();
    const layout=layoutDetail({
      anchor:{
        top:anchor.top-viewportTop,bottom:anchor.bottom-viewportTop,
        left:anchor.left-viewportLeft,right:anchor.right-viewportLeft,
      },
      action:action?{
        top:action.top-viewportTop,bottom:action.bottom-viewportTop,
        left:action.left-viewportLeft,right:action.right-viewportLeft,
      }:null,
      height:natural.height,
      width:Math.min(natural.width||maxWidth,maxWidth),
      viewportWidth,
      viewportHeight,
    });
    tip.style.transform='';
    tip.style.transition='';
    if(!layout.readable) return false;
    tip.style.width=Math.ceil(layout.width)+'px';
    tip.style.left=Math.round(layout.left+viewportLeft)+'px';
    tip.style.top=Math.round(layout.top+viewportTop)+'px';
    tip.style.maxHeight=(layout.scrollable?Math.floor(layout.maxHeight):Math.ceil(layout.maxHeight))+'px';
    tip.style.overflowY=layout.scrollable?'auto':'hidden';
    tip.scrollTop=Math.min(keepScroll,Math.max(0,tip.scrollHeight-tip.clientHeight));
    tip.dataset.placement=layout.placement;
    tip.classList.toggle('scrollable',layout.scrollable);
    return true;
  }
  function showPreview(ui:Mounted){
    if(!hoverInfo||isExpanded(ui)||!ui.host.isConnected) return false;
    const theme=pageTheme(ui.host);
    ui.host.dataset.theme=theme;
    portal.dataset.theme=theme;
    if(!portal.isConnected) document.documentElement.append(portal);
    const text=ui.detail.textContent??'';
    if(tipText.textContent!==text) tipText.textContent=text;
    const wasOpen=tip.classList.contains('show');
    if(!wasOpen){
      tip.classList.remove('show');
      tip.style.visibility='hidden';
    }
    if(!placeTip(ui)){
      hidePreview(true,true);
      return false;
    }
    if(!wasOpen){
      void tip.offsetWidth;
      tip.style.visibility='';
      tip.classList.add('show');
    }
    return true;
  }
  function openPreview(ui:Mounted){
    if(!hoverInfo||previewSuppressed===ui||isExpanded(ui)||!ui.host.isConnected) return;
    clearTimeout(hideTimer);
    if(previewUi!==ui) tip.scrollTop=0;
    previewUi=ui;
    showPreview(ui);
  }
  function hidePreview(immediate=false,keepTarget=false){
    previewHovering=false;
    if(!keepTarget){
      previewUi=undefined;
      clearTimeout(hideTimer);
    }
    if(positionFrame){cancelAnimationFrame(positionFrame);positionFrame=0;}
    tip.classList.remove('show');
    tip.classList.remove('scrollable');
    tip.scrollTop=0;
    if(immediate){
      tip.style.visibility='hidden';
      tip.style.maxHeight='0px';
    }
  }
  function schedulePreviewHide(){
    clearTimeout(hideTimer);
    hideTimer=window.setTimeout(()=>{
      const ui=previewUi;
      if(!ui) return;
      if(previewAvailable(ui)) return;
      hidePreview();
    },90);
  }
  function schedulePosition(){
    if(positionFrame||!previewUi) return;
    positionFrame=requestAnimationFrame(()=>{
      positionFrame=0;
      const ui=previewUi;
      if(!ui) return;
      if(!ui.host.isConnected||isExpanded(ui)||!hoverInfo){hidePreview(true);return;}
      if(!tip.classList.contains('show')){
        if(previewAvailable(ui)) showPreview(ui);
        else hidePreview(true);
        return;
      }
      if(!placeTip(ui)) hidePreview(true,true);
    });
  }
  tip.addEventListener('pointerenter',()=>{
    previewHovering=true;
    clearTimeout(hideTimer);
  });
  tip.addEventListener('pointerleave',()=>{
    previewHovering=false;
    schedulePreviewHide();
  });
  window.addEventListener('scroll',schedulePosition,{capture:true,passive:true});
  window.addEventListener('resize',schedulePosition,{passive:true});
  window.visualViewport?.addEventListener('resize',schedulePosition);
  window.visualViewport?.addEventListener('scroll',schedulePosition);
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||!previewUi) return;
    e.preventDefault();
    e.stopPropagation();
    previewSuppressed=previewUi;
    hidePreview(true);
  },true);
  function bindPreview(ui:Mounted){
    const {b}=ui;
    b.onclick=e=>{
      e.preventDefault();
      e.stopPropagation();
      const open=!isExpanded(ui);
      setExpanded(ui,open);
      previewSuppressed=ui;
      if(open) hidePreview(true);
      else schedulePreviewHide();
    };
    b.addEventListener('pointerenter',()=>{
      previewSuppressed=undefined;
      openPreview(ui);
    });
    b.addEventListener('pointerleave',()=>{
      if(previewSuppressed===ui) previewSuppressed=undefined;
      schedulePreviewHide();
    });
    b.addEventListener('focus',()=>{
      if(previewSuppressed===ui||!b.matches(':focus-visible')) return;
      openPreview(ui);
    });
    b.addEventListener('blur',()=>{
      if(previewSuppressed===ui) previewSuppressed=undefined;
      schedulePreviewHide();
    });
    b.addEventListener('keydown',e=>{
      if(e.key==='Escape'){
        e.preventDefault();
        e.stopPropagation();
        if(isExpanded(ui)) setExpanded(ui,false);
        previewSuppressed=ui;
        hidePreview(true);
        return;
      }
      if(previewUi!==ui||!tip.classList.contains('scrollable')) return;
      if(!['ArrowDown','ArrowUp','PageDown','PageUp','Home','End'].includes(e.key)) return;
      e.preventDefault();
      const step=e.key==='PageDown'||e.key==='PageUp'
        ? Math.max(16,tip.clientHeight-16)
        : Math.max(16,Math.round(tip.clientHeight*0.6));
      if(e.key==='ArrowDown'||e.key==='PageDown') tip.scrollTop+=step;
      else if(e.key==='ArrowUp'||e.key==='PageUp') tip.scrollTop-=step;
      else if(e.key==='Home') tip.scrollTop=0;
      else tip.scrollTop=tip.scrollHeight;
    });
  }
  let last='';
  function remove(a:Element) {
    const ui=mounted.get(a);
    if(ui&&previewUi?.host===ui.host) hidePreview(true);
    if(ui&&previewSuppressed===ui) previewSuppressed=undefined;
    ui?.host.remove();
    ui?.views.remove();
    a.removeAttribute('data-bv-hidden');
    a.removeAttribute('data-bv-line');
    mounted.delete(a);
  }
  function reset(){
    for(const a of mounted.keys()) remove(a);
    previewSuppressed=undefined;
    hidePreview(true);
    portal.remove();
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
    const theme=pageTheme(nodes.keys().next().value);
    if(portal.isConnected) portal.dataset.theme=theme;
    const now=Date.now();
    if(cache?.list!==list||cache.s!==s||cache.user!==user||cache.minute!==Math.floor(now/60000)) cache=analyze(list,s,now,user);
    const {count,byId,scores}=cache;
    hoverInfo=s.hoverInfo;
    if(!hoverInfo&&previewUi) hidePreview();
    for(const a of mounted.keys()) if(!nodes.has(a)||!s.enhance) remove(a);
    if(!nodes.size||!s.enhance) {hidePreview(true);bar.remove();return count;}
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
        host.style.cssText='display:block;min-width:0;width:100%;max-width:100%;box-sizing:border-box';
        host.dataset.theme=theme;
        const root=host.attachShadow({mode:'closed'});
        const css=document.createElement('style');
        css.textContent=postCss;
        const b=document.createElement('button'),line=document.createElement('span');
        const inline=document.createElement('div'),clip=document.createElement('div');
        const panel=document.createElement('div'),detail=document.createElement('small');
        const detailId='bv-detail-'+id;
        b.type='button';
        b.className='bv-toggle';
        b.setAttribute('aria-controls',detailId);
        b.setAttribute('aria-expanded',String(s.density==='full'));
        inline.className='bv-inline';
        inline.id=detailId;
        inline.setAttribute('aria-hidden',String(s.density!=='full'));
        inline.classList.toggle('open',s.density==='full');
        clip.className='bv-inline-clip';
        panel.className='bv-detail-panel';
        detail.className='bv-detail-copy';
        b.append(line);
        panel.append(detail);
        clip.append(panel);
        inline.append(clip);
        root.append(css,b,inline);
        const views=document.createElement('span');
        views.style.cssText='font:13px system-ui;white-space:nowrap;align-self:center;margin-inline:3px';
        views.dataset.bvViews=id;
        insertTags(a,author,host);
        ui={host,b,line,detail,inline,views,id,actionGroup:null};
        mounted.set(a,ui);
        bindPreview(ui);
      }
      const {host,b,line,detail,views}=ui;
      const p=r.post,m=r.s;
      const hit=matches(r,s),labels=classify(r,s);
      a.toggleAttribute('data-bv-hidden',s.action==='hide'&&!hit);
      a.toggleAttribute('data-bv-line',s.stripe&&!!labels.length);
      const own=(el:Element)=>el.closest('article,[role=article],[data-testid=tweet]')===a && !el.closest('[data-testid=quoteTweet],[data-slot=embedded-tweet-frame]');
      const group=actionGroupFor(a);
      ui.actionGroup=group??null;
      const native=group && [...group.querySelectorAll('a[href*="/analytics"],[data-engagement-action] button,button[data-engagement-action],[role=button][data-engagement-action]')].some(n=>own(n)&&/\d/.test(n.textContent??''));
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
      if(!chips.length&&previewUi?.host===host) hidePreview(true);
      const detailLabel=en?'metrics details':'指标详情';
      const ariaLabel=line.textContent?.trim()?`${line.textContent.trim()} · ${detailLabel}`:detailLabel;
      if(b.getAttribute('aria-label')!==ariaLabel) b.setAttribute('aria-label',ariaLabel);
      if(host.dataset.theme!==theme) host.dataset.theme=theme;
      const scored=scores.get(id);
      const score=scored?.post===p?scored.score:null;
      const full=[s.showViews&&formatNumber(p.views)+(en?' views':' 浏览'),fixed(m.multiplier,1)+'×',fixed(m.engagementRate,2)+'%',
        (en?'Score ':'潜力 ')+fixed(score,1),formatNumber(m.avgSpeed)+(en?'/h avg':'/时均速'),
        m.ageHours!==null&&Math.round(m.ageHours*60)+(en?' min':' 分钟'),r.hasGrowth&&formatNumber(r.speed)+(en?'/h recent':'/时近期'),
        new Date(p.updatedAt??p.sampledAt).toLocaleTimeString(),scored?.post===p?problems(scored,en):(en?'Outside current sample':'不在当前评分样本')].filter(Boolean).join(' · ');
      if(detail.textContent!==full) detail.textContent=full;
      if(previewUi?.host===host){
        if(tipText.textContent!==full) tipText.textContent=full;
        schedulePosition();
      }
      if(host.dataset.density!==s.density){
        host.dataset.density=s.density;
        setExpanded(ui,s.density==='full');
      }
    }
    return count;
  }
  return {paint,reset};
}
