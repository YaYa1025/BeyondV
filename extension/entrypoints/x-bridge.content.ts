import '../lib/x-bridge.css';
import {overlay} from '../lib/overlay';
import {preferences} from '../lib/preferences';
import {cells,context,readPerson,type Person} from '../lib/followers';
import { parseCompactNumber, sourceFromUrl } from '../lib/parse';
import { locatePost, postSelector, readPost } from '../lib/timeline';
import type { Observation } from '../lib/metrics';

function identity() {
  // Only viewer navigation is authoritative. Never infer identity from the open profile or posts.
  const handles = new Set<string>();
  const content = 'main, [role="main"], article, [role="article"], [data-testid="tweet"]';
  const profile = '[data-testid="AppTabBar_Profile_Link"]';
  const links = [
    'a'+profile, profile+' a', 'a:has('+profile+')',
    ':is(header,[role="banner"]) :is(nav,[role="navigation"]) a',
    'nav[aria-label="Primary" i] a', 'nav[aria-label="主导航"] a',
  ];
  for (const link of document.querySelectorAll<HTMLAnchorElement>(links.join(','))) {
    if (link.closest('[hidden],[aria-hidden="true"]') || link.closest(content) || !link.hasAttribute('href')) continue;
    const label = (link.getAttribute('aria-label') || link.textContent || '').trim();
    if (!link.closest(profile) && !link.querySelector(profile) &&
        !/^(profile|my profile|个人资料|个人主页|我的个人资料|個人資料|個人檔案)$/i.test(label)) continue;
    if (link.origin !== location.origin) continue;
    const name = link.pathname.match(/^\/(\w{1,15})\/?$/)?.[1]?.toLowerCase();
    if (name && !/^(home|i|explore|settings|notifications|messages|search|compose|login|logout|account)$/.test(name)) handles.add(name);
  }
  for (const menu of document.querySelectorAll<HTMLElement>('[data-testid="SideNav_AccountSwitcher_Button"]')) {
    if (menu.closest('[hidden],[aria-hidden="true"]') || menu.closest(content)) continue;
    for (const field of [menu,...menu.querySelectorAll<HTMLElement>('span,div,bdi')]) {
      const match = field.innerText?.trim().match(/^@(\w{1,15})$/);
      if (match) handles.add(match[1]!.toLowerCase());
    }
    for (const label of [menu.getAttribute('aria-label'),menu.title]) {
      const match = label?.trim().match(/^(?:(?:accounts?|account menu|账号|账户|账号菜单)[\s:：,，]+)?@(\w{1,15})$/i);
      if (match) handles.add(match[1]!.toLowerCase());
    }
  }
  return { account: handles.size === 1 ? [...handles][0]! : null, conflict: handles.size > 1 };
}

function source() {
  if (location.pathname !== '/home' && location.pathname !== '/') return sourceFromUrl(location.href);
  if (document.querySelector('#xweb-tab-following[data-active]')) return 'following';
  if (document.querySelector('#xweb-tab-foryou[data-active]')) return 'for-you';
  const active = document.querySelector('[data-testid="primaryColumn"] [role="tab"][aria-selected="true"]');
  const name = active?.textContent?.trim() ?? '';
  if (/^(following|正在关注|关注中|关注)$/i.test(name)) return 'following';
  return /^(for you|为你推荐|推荐)$/i.test(name) ? 'for-you' : 'home';
}

function fansOnPage(userId: string, owners: WeakMap<Element,string>) {
  const counts: Record<string,number> = Object.create(null);
  for (const link of document.querySelectorAll<HTMLAnchorElement>(
    ':is([data-testid="HoverCard"],[data-testid="primaryColumn"],[role="dialog"],main,[data-slot="hover-card-content"]) a[href*="followers"]')) {
    const user = link.pathname.match(/^\/(\w{1,15})\/followers\/?$/)?.[1]?.toLowerCase();
    if (!user || link.origin !== location.origin || link.closest(postSelector)) continue;
    if (owners.has(link) && owners.get(link)!==userId) continue;
    owners.set(link,userId);
    const label = link.innerText.trim();
    if (!/followers|粉丝|关注者/i.test(label)) continue;
    const value = parseCompactNumber(label.replace(/^(?:followers|粉丝|关注者)\s*[:：]?\s*/i,''));
    if (value !== null) counts[user] = value;
  }
  return counts;
}

function visible(el: Element) {
  const r = el.getBoundingClientRect();
  const height = Math.min(innerHeight,r.bottom)-Math.max(0,r.top);
  return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && height >= Math.min(innerHeight,r.height)/2;
}

function profileButton(url:string,account:string,target:string){
  const viewer=identity();
  if(location.href!==url || location.pathname.toLowerCase()!=='/'+target ||
    viewer.conflict || viewer.account!==account) return;
  const main=document.querySelector('main,[role=main]');
  const outside='article,aside,[data-testid=UserCell],[data-testid=UserDescription],[role=dialog],[hidden],[aria-hidden=true]';
  const names=main?.querySelectorAll('[data-testid=UserName]');
  if(!main||names?.length!==1) return;
  const name=names[0]!;
  const indicator=name.querySelector('[data-testid=userFollowIndicator]');
  if(!indicator || indicator.closest(outside) || !indicator.getClientRects().length ||
    ![...name.querySelectorAll('span')].some(n=>n.textContent.trim().toLowerCase()==='@'+target)) return;
  const buttons=[...main.querySelectorAll<HTMLButtonElement>('button[data-testid]')].filter(b=>{
    const handles=b.getAttribute('aria-label')?.match(/@\w+/g);
    return !b.closest(outside) && b.getClientRects().length && !b.disabled && b.getAttribute('aria-disabled')!=='true' &&
      /^\d+-(?:un)?follow$/.test(b.dataset.testid??'') && handles?.length===1 && handles[0]!.toLowerCase()==='@'+target;
  });
  if(buttons.length===1) return buttons[0];
}

// Wait for the native profile to settle. This path never clicks.
function readRelation(url:string,account:string,target:string,expected?:string){
  return new Promise<string>(resolve=>{
    const observer=new MutationObserver(inspect);
    const timeout=window.setTimeout(()=>finish(''),8000);
    function finish(state:string){
      observer.disconnect();
      clearTimeout(timeout);
      resolve(state);
    }
    function inspect(){
      const state=profileButton(url,account,target)?.dataset.testid;
      if(state && (!expected||state===expected)) finish(state);
    }
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,characterData:true});
    inspect();
  });
}

// A hidden tab does not reliably run requestAnimationFrame or IntersectionObserver.
function profileTotal(url:string,account:string){
  return new Promise(resolve=>{
    const observer=new MutationObserver(inspect);
    const timer=window.setTimeout(()=>finish(null),6000);
    function finish(result:unknown){observer.disconnect();clearTimeout(timer);resolve(result);}
    function inspect(){
      const viewer=identity();
      if(location.href!==url || viewer.conflict || viewer.account&&viewer.account!==account) return finish(null);
      if(viewer.account!==account || location.pathname.toLowerCase()!=='/'+account) return;
      for(const a of document.querySelectorAll<HTMLAnchorElement>('main a[href],[role=main] a[href]')){
        const path=a.pathname.toLowerCase().replace(/\/$/,'');
        const totalLabel=/^[\d,.]+\s*[kmb万亿億]?\s*(followers?|粉丝|关注者)$/i.test(a.textContent.trim());
        const isTotal=path==='/'+account+'/followers'||(path==='/'+account+'/verified_followers' && totalLabel);
        if(a.origin!==location.origin || !isTotal ||
           a.closest('article,aside,[role=dialog],[data-testid=UserCell],[data-testid=UserDescription]')) continue;
        for(const label of [a.querySelector('[title]')?.getAttribute('title'),a.title,a.getAttribute('aria-label'),a.textContent]){
          const text=label?.trim().replace(/^(?:followers|粉丝|关注者)\s*/i,'');
          if(!text || !/^[\d,]+(?:\.\d+)?\s*[kmb万亿億]?\s*(?:followers?|粉丝|关注者)?$/i.test(text)) continue;
          const count=parseCompactNumber(text);
          if(count!==null) return finish({count,approx:/\d\s*[kmb万亿億]/i.test(text)});
        }
      }
    }
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true});
    inspect();
  });
}

function snapshot(url:string, account:string) {
  return new Promise(resolve=>{
    let settle:number;
    const observer=new MutationObserver(inspect);
    const deadline=window.setTimeout(()=>finish({error:'未读到粉丝卡片，保留上次记录'}),8500);
    function finish(data:unknown) {
      observer.disconnect();
      clearTimeout(settle);
      clearTimeout(deadline);
      resolve(data);
    }
    let signature='';
    function inspect() {
      const viewer=identity();
      if(location.href!==url || viewer.conflict || (viewer.account && viewer.account!==account))
        return finish({error:'粉丝页账号不一致，已跳过'});
      if(!viewer.account) {clearTimeout(settle);signature='';return;}
      const now=Date.now();
      const items:Person[]=[];
      for(const cell of document.querySelectorAll(cells)) {
        if(!visible(cell)) continue;
        const p=readPerson(cell,'followers',now);
        if(p && p.handle!==account) items.push(p);
      }
      const key=items.map(p=>p.handle+'-'+p.badge).join(',');
      if(key===signature) return;
      signature=key;
      clearTimeout(settle);
      if(items.length) settle=window.setTimeout(()=>{
        if(location.href===url && identity().account===account) finish({items});
        else finish({error:'粉丝页账号不一致，已跳过'});
      },220);
    }
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,characterData:true});
    inspect();
  });
}

export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*'],
  world: 'ISOLATED',
  runAt: 'document_idle',
  main() {
    let account: string | null = null;
    let settings=preferences({});
    let saved:Observation[]=[];
    let badge=-1;
    let dwell=0;
    const starts=new Map<Element,{id:string;at:number}>();
    const loaded=new Set<Element>();
    const ui=overlay(async quick=>{
      const data=await browser.storage.local.get('settings');
      await browser.storage.local.set({settings:{...preferences(data.settings),quick,...(preferences(data.settings).action==='summary'?{filtered:true}:{})}});
    });
    function showCount(count:number){
      if(count===badge || !browser.runtime?.id) return;
      badge=count;
      void browser.runtime.sendMessage({type:'badge',count}).catch(()=>undefined);
    }
    function clearPage(){
      starts.clear();
      window.clearTimeout(dwell);
      ui.reset();
      showCount(0);
    }
    let viewerSeen=false;
    const ambiguous=new WeakSet<Element>();
    let lastScan = 0;
    let summary = '';
    let failed = '';
    let auto=true;
    let requested='';
    let totalRequested='';
    let progress='';
    let previousRoute='';
    const preview=/^#beyondv-[a-f0-9-]{36}$/.test(location.hash);
    function notifyPanel() {
      if(browser.runtime?.id && !document.hidden)
        void browser.runtime.sendMessage({type:'viewerChanged'}).catch(()=>undefined);
    }
    function requestFollowers(user:string) {
      if(!auto || preview || requested===user || paused || document.hidden) return;
      requested=user;
      progress='正在同步粉丝首屏';
      notifyPanel();
      void browser.runtime.sendMessage({type:'loadFollowers',account:user}).catch(()=>null).then(message=>{
        if(account!==user || paused || !auto) return;
        progress=message||'未连接到扩展后台，请重载扩展后刷新 X';
        notifyPanel();
      });
    }
    let busy = false;
    let pending = false;
    let frame = 0;
    const nearby = new Set<Element>();
    let paused = true;
    let previous = '';
    const cellOwners = new WeakMap<Element,{user:string|null,path:string}>();
    const cellPath=()=>location.pathname.toLowerCase().replace(/\/$/,'');
    const owners = new WeakMap<Element,{user:string;postId:string}>();
    const fanOwners = new WeakMap<Element,string>();
    function current() {
      const viewer = identity();
      const next = viewer.account;
      if(next || viewer.conflict) viewerSeen=true;
      if (account !== next) {
        clearPage();
        saved=[];
        account = next;
        if(next) {
          const key='posts:'+next;
          void browser.storage.local.get(key).then(data=>{
            if(account===next){saved=(data[key]??[]) as Observation[];schedule();}
          });
        }
        previous = '';
        lastScan = 0;
        summary = '';
        failed = '';
        progress='';
        notifyPanel();
      }
      return viewer;
    }
    const initiallyHidden=document.hidden;
    let takenOver=false;
    if(preview){
      window.addEventListener('focus',()=>{takenOver=true;},{once:true});
      document.addEventListener('visibilitychange',()=>{if(!document.hidden) takenOver=true;});
    }
    browser.runtime.onMessage.addListener((msg,_sender,reply)=>{
      if(preview && msg?.type==='owned') {
        reply(location.href===msg.url);
        return;
      }
      if(preview && msg?.type==='followOne' && msg.url===location.href){
        const {url,account,target,clickId,expected}=msg;
        if(clickId){
          const button=profileButton(url,account,target);
          if(takenOver || (initiallyHidden&&!document.hidden) || !button || button.dataset.testid!==clickId || !/^\d+-follow$/.test(clickId)) {reply('');return;}
          button.click();
        }
        readRelation(url,account,target,expected).then(reply);
        return true;
      }
      if(preview && msg?.type==='totalFans' && msg.url===location.href){
        profileTotal(msg.url,msg.account).then(reply);
        return true;
      }
      if(preview && msg?.type==='snapshot' && msg.url===location.href) {
        snapshot(msg.url,msg.account).then(reply);
        return true;
      }
      if (msg?.type === 'status') {
        const viewer=current();
        reply({...viewer,progress,lastScan,summary,failed,source:source(),page:context(location.pathname,viewer.account)});
      }
    });
    if(preview) {
      void browser.runtime.sendMessage({type:'previewReady'}).catch(()=>undefined);
      return;
    }
    async function scan() {
      if (!browser.runtime?.id || paused || document.visibilityState !== 'visible') return;
      if (busy) { pending=true; return; }
      const user = current().account;
      if (!user) return;
      const sampledAt = new Date().toISOString();
      const page = source();
      const route=context(location.pathname,user);
      if(route!==previousRoute) {
        previousRoute=route;
        notifyPanel();
      }
      let message;
      if(auto && totalRequested!==user){
        totalRequested=user;
        void browser.runtime.sendMessage({type:'loadTotal',account:user}).catch(err=>console.error('粉丝总数读取失败',err));
      }
      if(route!=='feed'&&!route.includes(':') || page==='other') clearPage();
      if(page==='other' && route==='feed') return;
      if (route==='foreign') {summary='其他人的粉丝';lastScan=Date.now();return;}
      if (route==='followers' || route==='verified_followers') requested=user;
      else requestFollowers(user);
      const people:Person[]=[];
      const now=Date.now();
      for(const cell of nearby) {
        if(!cell.isConnected || !cell.matches(cells) || !visible(cell)) continue;
        const owner=cellOwners.get(cell);
        if(!owner || owner.path!==cellPath() || (owner.user && owner.user!==user)) continue;
        owner.user=user;
        const p=readPerson(cell,route,now);
        if(p && p.handle!==user) people.push(p);
      }
      if (['followers','verified_followers','notifications'].includes(route)) {
        summary=people.length?'本屏识别 '+people.length+' 人':'本屏暂无可识别的关注记录';
        message={type:'people',account:user,items:people};
      } else {
        const items: Observation[] = [];
        const byPost = new Map<string,Observation>();
        let onScreen = 0;
        let missingViews = 0;
        let missingLink = 0;
        let stale = 0;
        const fans: Record<string,number> = Object.create(null);
        const nodes=new Map<Element,{id:string;author?:Element}>();
        let wait=Infinity;
        for (const root of loaded) {
          if (!root.isConnected || root.matches(cells) || root.closest('[data-testid=notification]') || root.parentElement?.closest(postSelector+', [data-slot="embedded-tweet-frame"], [data-testid="quoteTweet"]')) continue;
          const post = locatePost(root);
          const inView = visible(post?.article ?? root);
          if (inView) onScreen++;
          if (!post) {
            if (inView) missingLink++;
            continue;
          }
          const {article,postId} = post;

          const owner = owners.get(article) ?? owners.get(root);
          if (owner && owner.user !== user && (!owner.postId || owner.postId === postId)) {
            if (inView) stale++;
            continue;
          }
          owners.set(root,{user,postId});
          owners.set(article,{user,postId});
          if (!inView) starts.delete(article);
          const result = readPost(post,page,sampledAt);
          if (!result) {if(inView) missingViews++; continue;}
          nodes.set(article,{id:postId,author:post.author});
          if(!inView) result.row.seenAt=null;
          else {
            let start=starts.get(article);
            if(!start||start.id!==postId) {
              start={id:postId,at:performance.now()};
              starts.set(article,start);
            }
            const left=2000-(performance.now()-start.at);
            if(left<=0) result.row.deep=true;
            else wait=Math.min(wait,left);
          }
          if (result.followers!==null) fans[result.row.authorId] = result.followers;
          const prior=byPost.get(postId);
          if(!prior || result.row.deep || (!prior.seenAt && inView)) byPost.set(postId,result.row);
        }
        items.push(...byPost.values());
        for(const a of starts.keys()) if(!nodes.has(a)) starts.delete(a);
        window.clearTimeout(dwell);
        if(Number.isFinite(wait)) dwell=window.setTimeout(schedule,Math.ceil(wait));
        const count=ui.paint(nodes,saved,settings,user);
        showCount(settings.badge?count:0);
        summary = !nearby.size && !document.querySelector(postSelector) ? '未找到帖子卡片' : !onScreen ? '请将帖子滚入屏幕' : [
          '本屏已读 '+items.filter(o=>o.seenAt).length+' 条',
          stale && '切号后请刷新 X',
          missingViews && missingViews+' 条未读到浏览量',
          missingLink && missingLink+' 条缺少原帖时间链接',
        ].filter(Boolean).join(' · ');
        Object.assign(fans,fansOnPage(user,fanOwners));
        if (!items.length && !people.length && !Object.keys(fans).length) {previous='';lastScan=Date.now();return;}
        message={type:'sample',account:user,items,people,fans,sampledAt};
      }
      const fingerprint=JSON.stringify([route,new Date().toDateString(),message],
        (k,v)=>k==='seenAt'?!!v:['discovered','sampledAt'].includes(k)?undefined:v);
      if (!failed && fingerprint===previous) {lastScan=Date.now();return;}
      busy = true;
      try {
        const result = await browser.runtime.sendMessage(message);
        if (current().account !== user || paused) return;
        failed = result?.ok?'':result?.reason||'connection';
        if (!failed) {previous=fingerprint;lastScan=Date.now();}
      } catch (err) {
        if (browser.runtime?.id) {failed='connection';console.error('观测保存失败',err);}
      } finally {
        busy=false;
        if (pending) {pending=false; schedule();}
      }
    }
    function schedule() {
      if (frame || paused || document.hidden || !browser.runtime?.id) return;
      frame = requestAnimationFrame(()=>{
        frame=0;
        void scan();
      });
    }

    const viewport = new IntersectionObserver(entries=>{
      for (const entry of entries) {
        if (entry.isIntersecting && entry.target.isConnected) nearby.add(entry.target);
        else nearby.delete(entry.target);
      }
      schedule();
    },{threshold:[0,0.5,1]});

    function track(node: Element, add: boolean, viewer: () => string | null) {
      function update(el: Element) {
        if (!add) {
          loaded.delete(el);
          starts.delete(el);
          viewport.unobserve(el);
          nearby.delete(el);
          return;
        }
        // Bind the card at insertion, before it can scroll into a different account.
        // Preloaded cards remain separate from visible samples.
        const user = viewer();
        if (!user && viewerSeen) ambiguous.add(el);
        if (ambiguous.has(el)) return;
        if (el.matches(cells)) {
          if(!cellOwners.has(el)) cellOwners.set(el,{user,path:cellPath()});
        } else if (user && !owners.has(el) && !el.parentElement?.closest(postSelector)) {
          const post = locatePost(el);
          // A skeleton can be filled in later, after the viewer has already switched.
          owners.set(el,{user,postId:post?.postId ?? ''});
        }
        if(!el.matches(cells)) loaded.add(el);
        viewport.observe(el);
      }
      const selector=postSelector+", "+cells;
      if (node.matches(selector)) update(node);
      node.querySelectorAll(selector).forEach(update);
    }
    const changes = new MutationObserver(records=>{
      if (!browser.runtime?.id) {stop(); return;}
      let user: string | null | undefined;
      const viewer = () => user===undefined ? (user=current().account) : user;
      for (const record of records) {
        for (const node of record.removedNodes) if (node instanceof Element) track(node,false,viewer);
        for (const node of record.addedNodes) if (node instanceof Element) track(node,true,viewer);
      }
      schedule();
    });
    function stop() {
      changes.disconnect();
      viewport.disconnect();
      nearby.clear();
      loaded.clear();
      starts.clear();
      window.clearTimeout(dwell);
      if(paused||!browser.runtime?.id) clearPage();
      document.removeEventListener('scroll',schedule,true);
      if (frame) cancelAnimationFrame(frame);
      frame=0;
    }
    function start() {
      stop();
      if (paused || document.hidden || !browser.runtime?.id) return;
      changes.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,
        attributeFilter:['href','data-testid','datetime','aria-label','aria-selected','data-active']});
      document.addEventListener('scroll',schedule,{capture:true,passive:true});
      const user = current().account;
      track(document.body,true,()=>user);
      schedule();
    }
    browser.storage.onChanged.addListener((delta,area)=>{
      if(area==='local'&&delta.settings){settings=preferences(delta.settings.newValue);schedule();}
      const posts=delta['posts:'+account];
      if(area==='local'&&posts){saved=(posts.newValue??[]) as Observation[];schedule();}
      if (area==='local' && delta.autoFollowers) {
        auto=delta.autoFollowers.newValue!==false;
        requested=totalRequested='';
        progress='';
        schedule();
      }
      if (area==='local' && delta.paused) {
        progress='';
        paused=Boolean(delta.paused.newValue);
        totalRequested='';
        previous='';
        start();
      }
    });
    void browser.storage.local.get(['paused','autoFollowers','settings']).then(state=>{
      settings=preferences(state.settings);
      auto=state.autoFollowers!==false;
      paused=Boolean(state.paused);
      start();
    });
    document.addEventListener('visibilitychange',start);
    // React can update counts in memory without changing the DOM.
    const timer = window.setInterval(()=>{
      if (!browser.runtime?.id) {stop(); window.clearInterval(timer);}
      else schedule();
    },3000);
  },
});
