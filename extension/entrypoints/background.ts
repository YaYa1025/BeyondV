import { createWriter } from '../lib/records';

export default defineBackground(() => {
  async function layout(panel:boolean){
    await browser.action.setPopup({popup:panel?'':'popup.html'});
    await browser.sidePanel.setPanelBehavior({openPanelOnActionClick:panel});
  }
  void browser.storage.local.get('panel').then(s=>layout(s.panel===true));
  const write = createWriter(browser.storage.local);
  const prune=()=>write({type:'prune'}).catch(err=>console.error('过期清理失败',err));
  void prune();
  browser.runtime.onInstalled.addListener(({reason}) => {
    if(reason==='install') void browser.storage.local.set({paused:true});
  });

  // Only an untouched tab created for this request may be closed.
  const jobs = new Map<number,{url:string;ready:(loaded:boolean)=>void}>();
  function release(id:number) {
    jobs.get(id)?.ready(false);
    jobs.delete(id);
  }
  browser.tabs.onActivated.addListener(({tabId})=>release(tabId));
  browser.tabs.onRemoved.addListener(release);

  let generation=0;
  browser.storage.onChanged.addListener((changes,area)=>{
    if(area==='local' && changes.settings) void prune();
    if(area==='local' && changes.autoFollowers?.newValue===false) generation++;
  });
  const pending=new Set<string>();
  async function loadFollowers(parent:number, windowId:number, account:string, target?:string,totalOnly=false) {
    const start=generation;
    const state=await browser.storage.local.get(['paused','autoFollowers']);
    if (generation!==start || state.paused || (!target && state.autoFollowers===false) || !/^[a-z0-9_]{1,15}$/.test(account)) return '已跳过同步';
    const url='https://x.com/'+(totalOnly?account:target??account+'/followers')+'#beyondv-'+crypto.randomUUID();
    const tab=await browser.tabs.create({url,active:false,windowId});
    const id=tab.id!;
    let timeout:ReturnType<typeof setTimeout> | undefined;
    try {
      const waitReady=()=>new Promise<boolean>(ready=>{
        clearTimeout(timeout);
        jobs.set(id,{url,ready});
        timeout=setTimeout(()=>ready(false),12000);
      });
      const loaded=await waitReady();
      if(generation!==start) return '同步已取消';
      if(!loaded) return '粉丝页加载中断或超时';
      if(totalOnly){
        const result=await browser.tabs.sendMessage(id,{type:'totalFans',url,account});
        const viewer=await browser.tabs.sendMessage(parent,{type:'status'});
        if(viewer?.account===account && jobs.has(id) && start===generation && Number.isSafeInteger(result?.count) && result.count>=0){
          await write({type:'total',account,count:result.count,approx:result.approx});
        }
        return;
      }
      if(target){
        const request={type:'followOne',url,account,target};
        const state=await browser.tabs.sendMessage(id,request);
        if(!state || !jobs.has(id)) return false;
        const viewer=await browser.tabs.sendMessage(parent,{type:'status'});
        if(viewer?.account!==account || (await browser.tabs.get(id)).active || !jobs.has(id) || generation!==start) return false;
        if(state.endsWith('-follow')){
          const expected=state.replace('-follow','-unfollow');
          const clicked=await browser.tabs.sendMessage(id,{...request,clickId:state,expected});
          if(clicked!==expected || !jobs.has(id) || generation!==start) return false;
          // The native button can change optimistically before X finishes saving.
          await new Promise(resolve=>setTimeout(resolve,2000));
          if(!jobs.has(id) || generation!==start || (await browser.tabs.get(id)).active) return false;
          if(!await browser.tabs.sendMessage(id,{type:'owned',url}) || !jobs.has(id)) return false;
          const ready=waitReady();
          await browser.tabs.reload(id,{bypassCache:true});
          if(!await ready || !jobs.has(id)) return false;
          const confirmed=await browser.tabs.sendMessage(id,{...request,expected});
          if(confirmed!==expected || !jobs.has(id) || generation!==start) return false;
        } else if(!state.endsWith('-unfollow')) return false;
        await write({type:'mutual',account,handle:target});
        return true;
      }
      const data=await browser.tabs.sendMessage(id,{type:'snapshot',url,account});
      if(!jobs.has(id)) return '同步已中断';
      if(data?.error) return data.error;
      if(!data?.items?.length) return '未识别到粉丝，已保留本地记录';
      const viewer=await browser.tabs.sendMessage(parent,{type:'status'});
      if(generation!==start) return '同步已取消';
      if(viewer?.account!==account || !jobs.has(id)) return '账号已切换，跳过旧结果';
      await write({type:'people',account,items:data.items,initial:true});
      return '首屏已同步 '+data.items.length+' 人';
    } finally {
      clearTimeout(timeout);
      // Recheck the URL in the content script, without asking for browsing history permission.
      if(jobs.has(id)) {
        const owned=await browser.tabs.sendMessage(id,{type:'owned',url}).catch(()=>false);
        const current=owned && await browser.tabs.get(id).catch(()=>null);
        if(current && !current.active && jobs.has(id))
          await browser.tabs.remove(id).catch(()=>undefined);
      }
      release(id);
    }
  }

  browser.runtime.onMessage.addListener((msg, sender, respond) => {
    if (sender.id !== browser.runtime.id) return;
    const tab=sender.tab;
    const popup=browser.runtime.getURL('/popup.html');
    const internal=sender.url===popup||sender.url===popup+'?panel';
    if(internal && msg?.type==='layout'){
      const panel=msg.panel===true;
      layout(panel).then(()=>browser.storage.local.set({panel})).then(()=>respond(true),()=>respond(false));
      return true;
    }
    if(msg?.type==='badge' && tab?.id && sender.frameId===0) {
      void browser.action.setBadgeText({tabId:tab.id,text:msg.count?String(msg.count):''});
      return;
    }
    if(msg?.type==='previewReady' && tab?.id) {
      const job=jobs.get(tab.id);
      if(job && job.url===sender.url) job.ready(true);
      respond(true);
      return;
    }
    if(msg?.type==='followBack' && internal){
      const {account,target}=msg;
      if(![account,target].every(x=>typeof x==='string'&&/^[a-z0-9_]{1,15}$/.test(x)) ||
         account===target || pending.has(account)) {respond(false);return;}
      pending.add(account);
      const keyStatus='follow:'+account;
      void (async()=>{
        await browser.storage.session.set({[keyStatus]:{target,busy:true,at:Date.now()}});
        const [active]=await browser.tabs.query({active:true,currentWindow:true});
        const key='people:'+account;
        const list=(await browser.storage.local.get(key))[key] as {handle:string;mutual:boolean|null}[]|undefined;
        if(!active?.id || !list?.some(p=>p.handle===target && !p.mutual)) return false;
        const viewer=await browser.tabs.sendMessage(active.id,{type:'status'});
        return viewer?.account===account && await loadFollowers(active.id,active.windowId,account,target)===true;
      })().catch(err=>{console.error('回关未确认',err);return false;}).then(async ok=>{
        await browser.storage.session.set({[keyStatus]:{target,busy:false,ok,at:Date.now()}});
        respond(ok);
      }).finally(()=>pending.delete(account));
      return true;
    }
    if(msg?.type==='loadTotal' && tab?.id && tab.active && sender.frameId===0){
      loadFollowers(tab.id,tab.windowId,msg.account,undefined,true).then(respond,err=>{
        console.error('粉丝总数读取失败',err);
        respond(false);
      });
      return true;
    }
    if(msg?.type==='loadFollowers' && tab?.id && tab.active && sender.frameId===0) {
      loadFollowers(tab.id,tab.windowId,msg.account).then(respond,error=>{
        console.error('粉丝同步失败',error);
        respond(/quota/i.test(String(error))?'本地空间不足':'粉丝同步中断，已保留记录');
      });
      return true;
    }
    if (msg?.type==='sample'||msg?.type==='people') {
      if (!tab) return;
    } else if (!['pause','clear','read'].includes(msg?.type) || !internal) return;
    if(msg.type==='pause' && msg.paused) generation++;
    write(msg).then(() => respond({ok:true}), error => {
      console.error('本地保存失败',error);
      respond({ok:false,reason:/quota|QUOTA_BYTES|space exceeded/i.test(String(error))?'quota':'write'});
    });
    return true;
  });
});
