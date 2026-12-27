import {supported,panel,profileHandle} from '../lib/access';
import '../lib/x-bridge.css';
import {overlay} from '../lib/overlay';
import {preferences} from '../lib/preferences';
import {officialAvatar,cells,context,readPerson,type Person} from '../lib/followers';
import { parseCompactNumber, sourceFromUrl } from '../lib/parse';
import { locatePost, postSelector, readPost } from '../lib/timeline';
import type { Observation } from '../lib/metrics';
import { parseHomeTimeline, type ProfileActionResult, type ProfileSummary, type ScanResult } from '../lib/x-api';
import { mergeTweetText, TWEET_TEXT_LIMIT } from '../lib/tweet-content.ts';
import type { CheckProgress } from '../lib/post-check.ts';
import { askReader, connectReader, onReaderEvent, requestReader, sendReaderCommand } from '../lib/reader-channel';

function identity(document:Document=window.document) {
  // Only viewer navigation is authoritative. Never infer identity from the open profile or posts.
  const handles = new Set<string>();
  const content = 'main, [role="main"], article, [role="article"], [data-testid="tweet"]';
  const profile = '[data-testid="AppTabBar_Profile_Link"]';
  const links = [
    'a'+profile, profile+' a', 'a:has('+profile+')',
    'a[class~="group/sidebar-item"]',
    ':is(header,[role="banner"]) :is(nav,[role="navigation"]) a',
    'nav[aria-label="Primary" i] a', 'nav[aria-label="主导航"] a',
    'nav[aria-label="主要" i] a',
  ];
  for (const link of document.querySelectorAll<HTMLAnchorElement>(links.join(','))) {
    if (link.closest('[hidden],[aria-hidden="true"]') || link.closest(content) || !link.hasAttribute('href')) continue;
    const label = (link.getAttribute('aria-label') || link.textContent || '').trim();
    const marked = !!link.closest(profile) || !!link.querySelector(profile);
    const explicitLabel = /^(profile|my profile|个人资料|个人主页|我的个人资料|個人資料|個人檔案)$/i.test(label);
    const navigation = !!link.closest('nav,[role="navigation"],header,[role="banner"]') ||
      link.matches('a[class~="group/sidebar-item"]');
    const overlay = !!link.closest('aside,[role="dialog"],[aria-modal="true"],[role="menu"]');
    if (!marked && !explicitLabel && (!navigation || overlay)) continue;
    if (link.origin !== location.origin) continue;
    const name = link.pathname.match(/^\/(\w{1,15})\/?$/)?.[1]?.toLowerCase();
    if (name && profileHandle(name)) handles.add(name);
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
    // A collapsed rail shows only the avatar; its testid carries the handle.
    for (const avatar of menu.querySelectorAll<HTMLElement>('[data-testid^="UserAvatar-Container-"]')) {
      const match = avatar.dataset.testid?.match(/^UserAvatar-Container-(\w{1,15})$/i);
      if (match && profileHandle(match[1]!)) handles.add(match[1]!.toLowerCase());
    }
  }
  return { account: handles.size === 1 ? [...handles][0]! : null, conflict: handles.size > 1 };
}

let lastMenuPhoto:{account:string;url:string}|undefined;
// A collapsed X navigation rail has an avatar but no visible handle.
// Identity is still determined solely by identity(), never by an image.
function ownerProfile(account:string){
  const blocked='main,[role="main"],article,[role="article"],[data-testid="tweet"],[hidden],[aria-hidden="true"]';
  const candidates: Array<{root:HTMLElement;handle:string}>=[];
  const menus=document.querySelectorAll<HTMLElement>(
    '[data-testid="SideNav_AccountSwitcher_Button"],'+
    'button[aria-label="Account menu" i],button[aria-label="账号菜单" i],button[aria-label="帳號選單" i]',
  );
  for(const menu of menus){
    if(menu.closest(blocked)||!menu.getClientRects().length) continue;
    const lines=menu.innerText.split('\n').map(line=>line.trim()).filter(Boolean);
    const alt=[...menu.querySelectorAll<HTMLImageElement>('img')].map(img=>img.alt).join('\n');
    const handles=new Set([...(menu.innerText+'\n'+alt).matchAll(/@([a-z0-9_]{1,15})(?![a-z0-9_])/gi)]
      .map(match=>match[1]!.toLowerCase())
      .filter(profileHandle));
    if(handles.size>1 || (handles.size===1&&!handles.has(account))) continue;
    const handle=handles.has(account)?'@'+account:'';
    candidates.push({root:menu,handle:handle??''});
  }
  const profileLinks=document.querySelectorAll<HTMLAnchorElement>(
    '[data-testid="AppTabBar_Profile_Link"],a[class~="group/sidebar-item"],'+
    'nav[aria-label="主要" i] a,nav[aria-label="Primary" i] a,nav[aria-label="主导航"] a',
  );
  for(const link of profileLinks){
    if(link.closest(blocked)||!link.getClientRects().length||link.origin!==location.origin) continue;
    if(link.closest('aside,[role="dialog"],[aria-modal="true"],[role="menu"]')) continue;
    const name=link.pathname.match(/^\/(\w{1,15})\/?$/)?.[1]?.toLowerCase();
    if(name!==account) continue;
    candidates.push({root:link,handle:'@'+account});
  }
  for(const {root:menu,handle} of candidates){
    const avatarBox=menu.querySelector<HTMLElement>('[data-testid^="UserAvatar-Container-"]');
    if(avatarBox&&avatarBox.dataset.testid?.toLowerCase()!=='useravatar-container-'+account) continue;
    const avatarRoot=avatarBox??menu;
    const urls=[...avatarRoot.querySelectorAll('img')].map(img=>officialAvatar(img.currentSrc)||officialAvatar(img.src));
    for(const node of [avatarRoot,...avatarRoot.querySelectorAll<HTMLElement>('[style*="background-image"]')]){
      const url=node.style.backgroundImage.match(/^url\(["']?([^"')]+)["']?\)$/)?.[1];
      if(url) urls.push(officialAvatar(url));
    }
    const ownerAvatar=urls.find(Boolean);
    if(!ownerAvatar) continue;
    // During a switch the link and unlabelled photo may change in either order.
    // Wait for both, unless the menu explicitly confirms a new photo for this user.
    if(lastMenuPhoto){
      const sameUser=lastMenuPhoto.account===account;
      const samePhoto=lastMenuPhoto.url===ownerAvatar;
      if(!sameUser&&samePhoto) continue;
      if(sameUser&&!samePhoto&&!handle&&!avatarBox) continue;
    }
    lastMenuPhoto={account,url:ownerAvatar};
    const lines=menu.innerText.split('\n').map(line=>line.trim()).filter(Boolean);
    const handleText=handle||'@'+account;
    return {
      ownerAvatar,
      ownerName:lines.find(line=>line!==handleText&&!/^@\w{1,15}$/.test(line))?.slice(0,100)??'',
    };
  }
  return {};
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

type PublicRow={id:string;authorId?:string;handle:string;badge:Observation['verifiedType'];avatar?:string;name?:string;
  following?:boolean;fan?:boolean;zero?:boolean;restricted?:boolean;created?:string;excerpt?:string;
  text?:string;textKind?:Observation['textKind'];language?:string;links?:string[];mediaAlt?:string[];
  hasMedia?:boolean;quoteId?:string;parentId?:string;isReply?:boolean;isQuote?:boolean;isRepost?:boolean;
  views?:number;followers?:number;likes?:number;retweets?:number;replies?:number};
async function loadedList(node:Element|null,offset=0){
  const result={rows:[] as PublicRow[],end:offset,more:false};
  const root=node ?? document.querySelector(postSelector) ?? document.body;
  if(!root) return result;
  const data=await askReader<{rows?:unknown[];end?:unknown;more?:unknown}>('read-list','list',root,{offset},1700);
  const end = data?.end;
  if(!Array.isArray(data?.rows)||data.rows.length>250||typeof end!=='number'||!Number.isSafeInteger(end)||end<0||end>10000) return result;
  result.end=end;
  result.more=data.more===true;
  for(const r of data.rows as Array<Record<string,unknown>>){
    if(typeof r?.id!=='string'||!/^\d{1,20}$/.test(r.id)||typeof r.handle!=='string'||!/^\w{1,15}$/.test(r.handle)) continue;
    if(typeof r.badge!=='string'||!['blue','none','business','government','unknown'].includes(r.badge)) continue;
    result.rows.push(r as PublicRow);
  }
  return result;
}

const metric=(n?:number)=>typeof n==='number' && Number.isSafeInteger(n)&&n>=0?n:null;
async function addHome(node:Element,byPost:Map<string,Observation>,fans:Record<string,number>,source:string,sampledAt:string){
  for(const r of (await loadedList(node)).rows){
    const views=metric(r.views), date=Date.parse(r.created??'');
    if(views===null||!Number.isFinite(date)||date>Date.now()) continue;
    const authorId=r.authorId&&/^[1-9]\d{0,19}$/.test(r.authorId)?r.authorId:r.handle.toLowerCase();
    const prior=byPost.get(r.id);
    if(prior && prior.authorId!==authorId) continue;
    const followers=metric(r.followers);
    if(followers!==null) fans[authorId]=followers;
    const excerpt=typeof r.excerpt==='string'?r.excerpt.trim().slice(0,180):'';
    const rawText=typeof r.text==='string'?r.text.slice(0,TWEET_TEXT_LIMIT):'';
    const textKind=r.textKind==='full'||r.textKind==='excerpt'||r.textKind==='unavailable'
      ? r.textKind
      : rawText ? 'excerpt' : 'unavailable';
    const textFields={
      ...(rawText?{text:rawText}:{}),
      textKind,
      ...(excerpt?{excerpt}:{}),
      ...(typeof r.language==='string'&&r.language?{language:r.language.slice(0,32)}:{}),
      ...(Array.isArray(r.links)?{links:r.links.filter(v=>typeof v==='string').slice(0,20)}:{}),
      ...(Array.isArray(r.mediaAlt)?{mediaAlt:r.mediaAlt.filter(v=>typeof v==='string').slice(0,20)}:{}),
      ...(typeof r.hasMedia==='boolean'?{hasMedia:r.hasMedia}:{}),
      ...(typeof r.quoteId==='string'&&/^\d{1,20}$/.test(r.quoteId)?{quoteId:r.quoteId}:{}),
      ...(typeof r.parentId==='string'&&/^\d{1,20}$/.test(r.parentId)?{parentId:r.parentId}:{}),
      ...(typeof r.isReply==='boolean'?{isReply:r.isReply}:{}),
      ...(typeof r.isQuote==='boolean'?{isQuote:r.isQuote}:{}),
      ...(typeof r.isRepost==='boolean'?{isRepost:r.isRepost}:{}),
    };
    if(prior){
      const merged=mergeTweetText(prior,textFields);
      const previousExcerpt=prior.excerpt;
      delete prior.excerpt;
      delete prior.text;
      delete prior.textKind;
      if(merged.excerpt) prior.excerpt=merged.excerpt;
      else if(merged.text&&previousExcerpt) prior.excerpt=previousExcerpt;
      if(merged.text) prior.text=merged.text;
      if(merged.textKind) prior.textKind=merged.textKind;
      if(!prior.language&&textFields.language) prior.language=textFields.language;
      if(!prior.links&&textFields.links) prior.links=textFields.links;
      if(!prior.mediaAlt&&textFields.mediaAlt) prior.mediaAlt=textFields.mediaAlt;
      if(prior.hasMedia===undefined&&textFields.hasMedia!==undefined) prior.hasMedia=textFields.hasMedia;
      if(!prior.quoteId&&textFields.quoteId) prior.quoteId=textFields.quoteId;
      if(!prior.parentId&&textFields.parentId) prior.parentId=textFields.parentId;
      if(prior.isReply===undefined&&textFields.isReply!==undefined) prior.isReply=textFields.isReply;
      if(prior.isQuote===undefined&&textFields.isQuote!==undefined) prior.isQuote=textFields.isQuote;
      if(prior.isRepost===undefined&&textFields.isRepost!==undefined) prior.isRepost=textFields.isRepost;
      continue;
    }
    byPost.set(r.id,{postId:r.id,username:r.handle,authorId,...textFields,avatar:officialAvatar(r.avatar),verifiedType:r.badge,
      createdAt:new Date(date).toISOString(),views,source,sampledAt,seenAt:null,followers,likes:metric(r.likes),
      replies:metric(r.replies),retweets:metric(r.retweets),replyTotal:0,repliesRead:0,duplicateRender:false});
  }
}

export default defineContentScript({
  matches: ['https://x.com/*', 'https://twitter.com/*'],
  world: 'ISOLATED',
  runAt: 'document_start',
  main() {
    connectReader();
    let account: string | null = null;
    let knownAccount = '';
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
      if(!supported(location.href)||count===badge || !browser.runtime?.id) return;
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
    let previousRoute='';
    let scanProgress: {phase:string;count:number;total?:number}|null=null;
    let scanGeneration=0;
    let checkProgress: CheckProgress | null = null;
    let checkGeneration = 0;
    let readerSessionRevision = 0;
    let sessionOwner = '';
    let sessionOwnerId = '';
    let viewerRevision = 0;
    const identityConflictMessage = '当前登录账号与页面账号不一致，已中止扫描';
    let conflictKind: '' | 'dom' | 'mismatch' | 'session' = '';
    let conflictReason = '';
    function notifyPanel() {
      if(browser.runtime?.id && !document.hidden) {
        viewerRevision++;
        void browser.runtime.sendMessage({type:'viewerChanged'}).catch(()=>undefined);
      }
    }
    let busy = false;
    let scanning = false;
    let pending = false;
    let frame = 0;
    const nearby = new Set<Element>();
    let paused = true;
    let previous = '';
    const cellOwners = new WeakMap<Element,{user:string|null,path:string}>();
    const cellPath=()=>location.pathname.toLowerCase().replace(/\/$/,'');
    const owners = new WeakMap<Element,{user:string;postId:string}>();
    const fanOwners = new WeakMap<Element,string>();
    let timelineReplayedFor = '';
    let lastTimelineFingerprint = '';
    let timelineInFlight = '';
    const recentProfiles = new Map<string, ProfileSummary>();
    let profileSavedKey = '';

    function resetTimelineState() {
      timelineReplayedFor = '';
      lastTimelineFingerprint = '';
      timelineInFlight = '';
    }

    function bindReaderTimeline(user: string) {
      if (!user || !readerSessionRevision || sessionOwner !== user) return false;
      sendReaderCommand('bind-timeline', {account: user, revision: readerSessionRevision});
      return true;
    }

    function replayBoundTimeline(user: string, force = false) {
      if (!user || !readerSessionRevision || sessionOwner !== user ||
          paused || document.hidden) return false;
      const key = readerSessionRevision + ':' + user;
      if (!force && timelineReplayedFor === key) return false;
      timelineReplayedFor = key;
      sendReaderCommand('replay-timeline', {revision: readerSessionRevision});
      return true;
    }

    function setConflict(kind: 'dom' | 'mismatch' | 'session', reason: string) {
      if (conflictKind === kind) {
        if (conflictReason === reason) return;
        conflictReason = reason;
        scanGeneration++;
        scanProgress = null;
        checkGeneration++;
        checkProgress = null;
        failed = reason;
        sendReaderCommand('stop');
        sendReaderCommand('clear-timeline');
        resetTimelineState();
        notifyPanel();
        return;
      }
      conflictKind = kind;
      conflictReason = reason;
      scanGeneration++;
      scanProgress = null;
      checkGeneration++;
      checkProgress = null;
      failed = reason;
      sendReaderCommand('stop');
      sendReaderCommand('clear-timeline');
      resetTimelineState();
    }

    function cleanCheckProgress(value: unknown): CheckProgress | null {
      if (!value || typeof value !== 'object') return null;
      const raw = value as Record<string, unknown>;
      if (typeof raw.phase !== 'string') return null;
      const out: CheckProgress = {phase: raw.phase.slice(0, 40)};
      for (const key of [
        'target', 'read', 'checked', 'full', 'excerpt', 'unavailable', 'skipped', 'failed', 'remaining',
      ] as const) {
        const n = raw[key];
        if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) out[key] = n;
      }
      return out;
    }

    function clearConflict(clearFailure: boolean) {
      if (!conflictKind) return;
      const prior = conflictReason;
      conflictKind = '';
      conflictReason = '';
      if (clearFailure && prior && failed === prior) failed = '';
    }

    function consumeProfile(user: string | null, profile?: ProfileSummary) {
      if (!user || !profile || paused || profile.handle.toLowerCase() !== user) return;
      const viewer = current();
      if (!viewer.writable || viewer.account !== user) return;
      const key = user + ':' + profile.followers;
      if (profileSavedKey === key) return;
      profileSavedKey = key;
      const generation = scanGeneration;
      void browser.runtime.sendMessage({
        type: 'total',
        account: user,
        count: profile.followers,
        approx: false,
      }).then(result => {
        const after = current();
        if (generation !== scanGeneration || !after.writable || after.account !== user) {
          if (profileSavedKey === key) profileSavedKey = '';
          return;
        }
        if (result?.ok === true) {
          notifyPanel();
          return;
        }
        if (profileSavedKey === key) profileSavedKey = '';
      }).catch(() => {
        if (profileSavedKey === key) profileSavedKey = '';
      });
    }

    function receiveProfile(profile: ProfileSummary) {
      if (!/^\w{1,15}$/.test(profile.handle) ||
          !Number.isSafeInteger(profile.followers) || profile.followers < 0) return;
      const handle = profile.handle.toLowerCase();
      recentProfiles.set(handle, {...profile, handle});
      if (recentProfiles.size > 4) recentProfiles.delete(recentProfiles.keys().next().value!);
      const viewer = current();
      if (!viewer.writable || viewer.account !== handle) return;
      consumeProfile(viewer.account, recentProfiles.get(handle));
    }

    let lastConflict=false;
    function current() {
      const dom = identity();
      const domConflict = dom.conflict;
      const mismatch = !domConflict && !!dom.account && !!sessionOwner && dom.account !== sessionOwner;
      if (domConflict) {
        setConflict('dom', '检测到多个登录账号，已停止采集');
      } else if (mismatch) {
        setConflict('mismatch', identityConflictMessage);
      } else if (conflictKind === 'dom' && !!dom.account) {
        clearConflict(true);
      } else if ((conflictKind === 'mismatch' || conflictKind === 'session') &&
          !!dom.account && !!sessionOwner && dom.account === sessionOwner) {
        clearConflict(true);
      }
      const conflict = Boolean(conflictKind);
      const next = domConflict ? null : dom.account || sessionOwner || null;
      const writable = !conflict && Boolean(next);
      if(next || conflict) viewerSeen=true;
      if(conflict!==lastConflict){
        lastConflict=conflict;
        notifyPanel();
      }
      if (conflict && failed !== conflictReason) failed = conflictReason;
      if (account !== next) {
        const identityChanged = Boolean(knownAccount && next !== knownAccount);
        if (identityChanged) {
          scanGeneration++;
          scanProgress=null;
          checkGeneration++;
          checkProgress=null;
          sendReaderCommand('stop');
          sendReaderCommand('clear-timeline');
          knownAccount='';
          resetTimelineState();
        }
        clearPage();
        saved=[];
        resetTimelineState();
        account = next;
        if(next) {
          if(next !== knownAccount) {
            knownAccount = next;
            profileSavedKey = '';
          }
          if (bindReaderTimeline(next)) replayBoundTimeline(next);
          const key='posts:'+next;
          void browser.storage.local.get(key).then(data=>{
            if(account===next){saved=(data[key]??[]) as Observation[];schedule();}
          });
          consumeProfile(next, recentProfiles.get(next));
        }
        previous = '';
        lastScan = 0;
        summary = '';
        failed = conflict ? conflictReason : '';
        notifyPanel();
      }
      return {account:next,conflict,conflictReason:conflict?conflictReason:'',writable};
    }
    function replayTimeline(force = false) {
      const viewer = current();
      const user = viewer.account;
      if (!user || viewer.conflict || paused || document.hidden) return;
      replayBoundTimeline(user, force);
    }
    function receiveTimeline(data: {url?: string; at?: number; json?: unknown; account?: string; revision?: number}) {
      if (!data?.json || !data.at) return;
      const receivedAt = data.at;
      const viewer = current();
      if (!viewer.writable || !viewer.account) return;
      const user = viewer.account;
      if (data.revision !== readerSessionRevision || sessionOwner !== user ||
          typeof data.account !== 'string' || data.account.toLowerCase() !== user) {
        resetTimelineState();
        return;
      }
      if (paused || document.hidden) {
        // A document_start response can arrive before the bridge learns the
        // account. Keep it in the page replay buffer and consume it on start.
        timelineReplayedFor = '';
        return;
      }
      const path = (() => { try { return new URL(data.url ?? '', location.origin).pathname; } catch { return ''; } })();
      const source = /\/Following(?:\?|$)/.test(path) ? 'following' :
        /\/HomeLatestTimeline(?:\?|$)/.test(path) ? 'home' : 'for-you';
      if (!/^\/(?:home)?$/.test(location.pathname)) return;
      const items = parseHomeTimeline(data.json, source, new Date(data.at).toISOString());
      if (!items.length) return;
      const fingerprint = readerSessionRevision + ':' + user + ':' + source + ':' + data.at + ':' + items.map(item =>
        item.postId + ':' + item.views + ':' + (item.likes ?? '') + ':' + (item.replies ?? '') + ':' + (item.retweets ?? '') + ':' + (item.followers ?? '') +
        ':' + (item.textKind ?? '') + ':' + (item.text ?? '').length + ':' + (item.text ?? '').slice(0, 120)
      ).sort().join(',');
      if (fingerprint === lastTimelineFingerprint || fingerprint === timelineInFlight) return;
      timelineInFlight = fingerprint;
      const generation = scanGeneration;
      const revision = readerSessionRevision;
      void (async () => {
        try {
          const before = current();
          if (generation !== scanGeneration || paused || !before.writable ||
              before.account !== user || sessionOwner !== user || readerSessionRevision !== revision) {
            return;
          }
          const result = await browser.runtime.sendMessage({
            type: 'sample',
            account: user,
            items,
            people: [],
            fans: {},
            sampledAt: new Date(receivedAt).toISOString(),
          });
          const after = current();
          if (generation !== scanGeneration || !after.writable || after.account !== user) return;
          if (result?.ok === true) {
            lastTimelineFingerprint = fingerprint;
            lastScan = Date.now();
            summary = '\u81ea\u52a8\u8bfb\u53d6\u9996\u9875 ' + items.length + ' \u6761';
            notifyPanel();
          } else {
            failed = result?.reason || 'connection';
          }
        } catch {
          failed = 'connection';
        } finally {
          if (timelineInFlight === fingerprint) timelineInFlight = '';
        }
      })();
    }
    onReaderEvent((name, raw) => {
      let data: unknown;
      try { data = JSON.parse(raw); } catch { return; }
      if (!data || typeof data !== 'object') return;
      if (name === 'session-reset') {
        const revision = (data as {revision?: unknown}).revision;
        if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision <= 0) return;
        const reason = (data as {reason?: unknown}).reason;
        if (reason === 'identity-conflict') {
          setConflict('session', identityConflictMessage);
        } else if (conflictKind) {
          setConflict('session', conflictReason || identityConflictMessage);
        }
        readerSessionRevision = 0;
        sessionOwner = '';
        sessionOwnerId = '';
        scanProgress = null;
        checkGeneration++;
        checkProgress = null;
        resetTimelineState();
        current();
        notifyPanel();
      } else if (name === 'session') {
        const revision = (data as {revision?: unknown}).revision;
        if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision <= 0) return;
        readerSessionRevision = revision;
        sessionOwner = '';
        sessionOwnerId = '';
        checkGeneration++;
        checkProgress = null;
        resetTimelineState();
        current();
        notifyPanel();
      } else if (name === 'session-owner') {
        const owner = data as {account?: unknown; id?: unknown; revision?: unknown};
        if (owner.revision !== readerSessionRevision || !readerSessionRevision ||
            typeof owner.account !== 'string' || !/^[A-Za-z0-9_]{1,15}$/.test(owner.account)) return;
        const nextOwner = owner.account.toLowerCase();
        const nextId = typeof owner.id === 'string' && /^[1-9]\d{0,19}$/.test(owner.id) ? owner.id : '';
        if (sessionOwner !== nextOwner || sessionOwnerId !== nextId) resetTimelineState();
        sessionOwner = nextOwner;
        sessionOwnerId = nextId;
        const before = account;
        const viewer = current();
        if (viewer.conflict || !viewer.writable) { notifyPanel(); return; }
        if (viewer.account === nextOwner && before === nextOwner) {
          bindReaderTimeline(nextOwner);
          replayBoundTimeline(nextOwner);
        }
      } else if (name === 'timeline') {
        receiveTimeline(data as {url?: string; at?: number; json?: unknown; account?: string; revision?: number});
      } else if (name === 'profile') {
        receiveProfile(data as ProfileSummary);
      } else if (name === 'progress') {
        const progress = data as {phase?: string; count?: number; total?: number};
        if (typeof progress.phase === 'string') scanProgress = {
          phase: progress.phase.slice(0, 40),
          count: Number.isSafeInteger(progress.count) && progress.count! >= 0 ? progress.count! : 0,
          ...(typeof progress.total === 'number' ? {total: progress.total} : {}),
        };
      } else if (name === 'check-progress') {
        const progress = cleanCheckProgress(data);
        if (progress) checkProgress = progress;
      }
    });
    browser.runtime.onMessage.addListener((msg,sender,reply)=>{
      if(sender.id!==browser.runtime.id) return;
      const background=sender.url===browser.runtime.getURL('/background.js');
      if(!supported(location.href)) return;
      if(!background && !(msg?.type==='status'&&panel(sender.url,browser.runtime.getURL('/popup.html')))) return;
      if(background && msg?.type==='xScanLists'){
        const viewer = current();
        const user = viewer.account;
        if(!viewer.writable || !user || paused || user!==msg.account) {
          reply({ok:false,error:viewer.conflict
            ? (viewer.conflictReason || identityConflictMessage)
            : '账号已切换或采集已暂停'});
          return;
        }
        if (!readerSessionRevision) {
          reply({ok:false,error:'尚未捕获 X 登录态，请刷新 X 页面后重试'});
          return;
        }
        if (sessionOwner && sessionOwner !== user) {
          reply({ok:false,error:'当前登录账号与页面账号不一致，已中止扫描'});
          return;
        }
        const revision = readerSessionRevision;
        const generation=++scanGeneration;
        checkGeneration++;
        checkProgress=null;
        scanProgress = null;
        replayTimeline(true);
        void requestReader<ScanResult>('api', 'api-result', {
          type:'scan',
          account:user,
          revision,
        }, 600_000).then(result => {
          const after = current();
          if(generation!==scanGeneration || paused || !supported(location.href) ||
              !after.writable || after.account!==user || readerSessionRevision!==revision) {
            reply({ok:false,error:after.conflict
              ? (after.conflictReason || identityConflictMessage)
              : '\u8d26\u53f7\u5df2\u5207\u6362\uff0c\u626b\u63cf\u5df2\u4e2d\u6b62'});
            return;
          }
          reply(result ?? {ok:false,error:'X 接口读取超时'});
        });
        return true;
      }
      if(background && msg?.type==='xAction'){
        const {account:requested,target,kind,targetId}=msg;
        const viewer = current();
        const user = viewer.account;
        if(!viewer.writable || !user || paused || user!==requested ||
           typeof target!=='string' || !/^[A-Za-z0-9_]{1,15}$/.test(target) ||
           (kind!=='follow' && kind!=='unfollow') ||
           (targetId!==undefined && (typeof targetId!=='string' || !/^[1-9]\d{0,19}$/.test(targetId)))) {
          reply({ok:false,error:viewer.conflict
            ? (viewer.conflictReason || identityConflictMessage)
            : '账号已切换、采集已暂停或操作参数无效'});
          return;
        }
        if(!readerSessionRevision) {
          reply({ok:false,error:'尚未捕获 X 登录态，请刷新 X 页面后重试'});
          return;
        }
        if(sessionOwner && sessionOwner!==user) {
          reply({ok:false,error:'当前登录账号与页面账号不一致，操作已中止'});
          return;
        }
        const revision=readerSessionRevision;
        const generation=++scanGeneration;
        checkGeneration++;
        checkProgress=null;
        scanProgress=null;
        void requestReader<ProfileActionResult>('api','api-result',{
          type:'action',
          account:user,
          target:target.toLowerCase(),
          kind,
          ...(targetId?{targetId}:{}),
          revision,
        },60_000).then(result=>{
          const after=current();
          if(generation!==scanGeneration || paused || !supported(location.href) ||
             !after.writable || after.account!==user || readerSessionRevision!==revision) {
            reply({ok:false,error:after.conflict
              ? (after.conflictReason || identityConflictMessage)
              : '账号已切换或操作已中止'});
            return;
          }
          reply(result ?? {ok:false,error:'X 接口操作超时'});
        });
        return true;
      }
      if(background && msg?.type==='xStopScan'){
        if(!paused) {
          reply(false);
          return;
        }
        scanGeneration++;
        scanProgress=null;
        sendReaderCommand('stop');
        reply(true);
        return;
      }
      if(background && msg?.type==='xScanProgress'){
        reply(scanProgress);
        return;
      }
      if(background && msg?.type==='xPostCheck'){
        const requested = typeof msg.account==='string' ? msg.account.toLowerCase() : '';
        const postId = typeof msg.postId==='string' ? msg.postId : '';
        const author = msg.author===undefined
          ? undefined
          : typeof msg.author==='string' ? msg.author.toLowerCase() : '';
        const viewer = current();
        const user = viewer.account;
        if (!/^[a-z0-9_]{1,15}$/.test(requested) || !/^[1-9]\d{0,19}$/.test(postId) ||
            (author!==undefined && !/^[a-z0-9_]{1,15}$/.test(author)) ||
            !viewer.writable || !user || paused || requested!==user) {
          reply({ok:false,status:'invalid',error:viewer.conflict
            ? (viewer.conflictReason || identityConflictMessage)
            : '账号已切换、采集已暂停或检测参数无效'});
          return;
        }
        if (!readerSessionRevision) {
          reply({ok:false,status:'identity',error:'尚未捕获 X 登录态，请刷新 X 页面后重试'});
          return;
        }
        if (sessionOwner && sessionOwner!==user) {
          reply({ok:false,status:'identity',error:'当前登录账号与页面账号不一致，检测已中止'});
          return;
        }
        const revision=readerSessionRevision;
        const generation=++checkGeneration;
        checkProgress=null;
        void requestReader<unknown>('api','api-result',{
          type:'post-check',
          account:user,
          postId,
          ...(author?{author}:{}),
          revision,
        },120_000).then(result=>{
          const after=current();
          if(generation!==checkGeneration || paused || !supported(location.href) ||
              !after.writable || after.account!==user || readerSessionRevision!==revision ||
              (sessionOwner && sessionOwner!==user)) {
            reply({ok:false,status:'aborted',error:after.conflict
              ? (after.conflictReason || identityConflictMessage)
              : '账号已切换或检测已中止'});
            return;
          }
          reply(result ?? {ok:false,status:'unavailable',error:'X 检测接口超时'});
        });
        return true;
      }
      if(background && msg?.type==='xHistoryCheck'){
        const requested = typeof msg.account==='string' ? msg.account.toLowerCase() : '';
        const count = msg.count;
        const sinceMs = msg.sinceMs;
        const untilMs = msg.untilMs;
        const rangeLabel = typeof msg.rangeLabel==='string' ? msg.rangeLabel.trim() : '';
        const viewer = current();
        const user = viewer.account;
        if (!/^[a-z0-9_]{1,15}$/.test(requested) ||
            typeof count!=='number' || !Number.isSafeInteger(count) || count<1 || count>500 ||
            typeof sinceMs!=='number' || !Number.isFinite(sinceMs) || sinceMs<=0 ||
            (untilMs!==undefined && (typeof untilMs!=='number' || !Number.isFinite(untilMs) || untilMs<sinceMs)) ||
            !rangeLabel || rangeLabel.length>80 ||
            !viewer.writable || !user || paused || requested!==user) {
          reply({ok:false,status:'invalid',error:viewer.conflict
            ? (viewer.conflictReason || identityConflictMessage)
            : '账号已切换、采集已暂停或检测参数无效'});
          return;
        }
        if (!readerSessionRevision) {
          reply({ok:false,status:'identity',error:'尚未捕获 X 登录态，请刷新 X 页面后重试'});
          return;
        }
        if (sessionOwner && sessionOwner!==user) {
          reply({ok:false,status:'identity',error:'当前登录账号与页面账号不一致，检测已中止'});
          return;
        }
        const revision=readerSessionRevision;
        const generation=++checkGeneration;
        checkProgress=null;
        void requestReader<unknown>('api','api-result',{
          type:'history-check',
          account:user,
          count,
          sinceMs,
          ...(untilMs!==undefined?{untilMs}:{}),
          rangeLabel,
          revision,
        },600_000).then(result=>{
          const after=current();
          if(generation!==checkGeneration || paused || !supported(location.href) ||
              !after.writable || after.account!==user || readerSessionRevision!==revision ||
              (sessionOwner && sessionOwner!==user)) {
            reply({ok:false,status:'aborted',error:after.conflict
              ? (after.conflictReason || identityConflictMessage)
              : '账号已切换或检测已中止'});
            return;
          }
          reply(result ?? {ok:false,status:'unavailable',error:'X 检测接口超时'});
        });
        return true;
      }
      if(background && msg?.type==='xStopCheck'){
        sendReaderCommand('api', {type:'stop-check'});
        reply(true);
        return;
      }
      if(background && msg?.type==='xCheckProgress'){
        reply(checkProgress);
        return;
      }
      if (msg?.type === 'status') {
        const viewer=current();
        const base={
          ...viewer,
          ...(viewer.account&&!background?ownerProfile(viewer.account):{}),
          ...(viewer.account && sessionOwner===viewer.account && sessionOwnerId
            ?{accountId:sessionOwnerId}:{}),
          origin:location.origin,
          lastScan,
          summary,
          failed,
          revision:viewerRevision,
          readerSession:readerSessionRevision,
          source:source(),
          page:context(location.pathname,viewer.account),
        };
        if(msg.verifySession!==true) {
          reply(base);
          return;
        }
        void requestReader<{valid?:unknown;revision?:unknown}>(
          'api',
          'api-result',
          {type:'session-check'},
          1500,
        ).then(result=>{
          const valid=result?.valid===true && result.revision===readerSessionRevision &&
            readerSessionRevision>0;
          reply({
            ...base,
            readerSession:valid?readerSessionRevision:0,
            sessionValid:valid,
          });
        },()=>reply({...base,readerSession:0,sessionValid:false}));
        return true;
      }
    });
    async function scan() {
      if (!supported(location.href)||!browser.runtime?.id || paused || document.visibilityState !== 'visible') return;
      if (busy || scanning) { pending=true; return; }
      const viewer = current();
      const user = viewer.account;
      if (!viewer.writable || !user) return;
      const generation = scanGeneration;
      scanning = true;
      try {
      const sampledAt = new Date().toISOString();
      const page = source();
      const route=context(location.pathname,user);
      if(route!==previousRoute) {
        previousRoute=route;
        notifyPanel();
      }
      let message;
      if(route!=='feed'&&!route.includes(':') || page==='other') clearPage();
      if(page==='other' && route==='feed') return;
      if (route === 'feed' && /^\/(home)?$/.test(location.pathname)) {
        // A feed URL can be reused after switching accounts while old cards
        // remain mounted briefly. Drop cards owned by a different viewer.
        for (const root of [...loaded]) {
          const owner = owners.get(root);
          if (owner && owner.user !== user) {
            loaded.delete(root);
            nearby.delete(root);
            viewport.unobserve(root);
            starts.delete(root);
          }
        }
      }
      if (route==='foreign') {summary='其他人的粉丝';lastScan=Date.now();return;}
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
        let homeAnchor:Element|undefined;
        let onScreen = 0;
        let missingViews = 0;
        let missingLink = 0;
        let stale = 0;
        const fans: Record<string,number> = Object.create(null);
        const nodes=new Map<Element,{id:string;author?:Element}>();
        let wait=Infinity;
        const reads: Array<{
          article: Element;
          author?: Element;
          postId: string;
          inView: boolean;
          task: Promise<Awaited<ReturnType<typeof readPost>>>;
        }> = [];
        for (const root of loaded) {
          if (!root.isConnected || root.matches(cells) || root.closest('[data-testid=notification]') || root.parentElement?.closest(postSelector+', [data-slot="embedded-tweet-frame"], [data-testid="quoteTweet"]')) continue;
          const post = locatePost(root);
          const inView = visible(post?.article ?? root);
          if (inView) onScreen++;
          if (!post) {
            // A skeleton may be filled after an account switch. Never retain
            // a stale preloaded card for the new viewer.
            const owner = owners.get(root);
            if (owner && owner.user !== user) {
              if (inView) stale++;
              continue;
            }
            if (inView) missingLink++;
            continue;
          }
          const {article,postId} = post;

          const owner = owners.get(article) ?? owners.get(root);
          if (owner && owner.user !== user) {
            if (inView) stale++;
            continue;
          }
          owners.set(root,{user,postId});
          owners.set(article,{user,postId});
          if (!inView) starts.delete(article);
          if(!homeAnchor && /^\/(home)?$/.test(location.pathname)) homeAnchor=article;
          reads.push({article, author:post.author, postId, inView, task:readPost(post,page,sampledAt)});
        }
        for (const read of reads) {
          const {article, postId, inView} = read;
          const result = await read.task;
          if (!result) {if(inView) missingViews++; continue;}
          nodes.set(article,{id:postId,author:read.author});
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
        const homeNode = homeAnchor ?? document.querySelector(postSelector);
        if(homeNode && !stale) await addHome(homeNode,byPost,fans,page,sampledAt);
        items.push(...byPost.values());
        for(const a of starts.keys()) if(!nodes.has(a)) starts.delete(a);
        window.clearTimeout(dwell);
        if(Number.isFinite(wait)) dwell=window.setTimeout(schedule,Math.ceil(wait));
        const count=ui.paint(nodes,saved,settings,user);
        showCount(settings.badge?count:0);
        summary = !nearby.size && !document.querySelector(postSelector) ? '未找到帖子卡片' : !onScreen ? (items.length?'已加载 '+items.length+' 条':'等待帖子数据') : [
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
      const beforeWrite = current();
      if (generation !== scanGeneration || paused || !beforeWrite.writable ||
          beforeWrite.account !== user || document.visibilityState !== 'visible') return;
      busy = true;
      try {
        const result = await browser.runtime.sendMessage(message);
        const afterWrite = current();
        if (paused || !supported(location.href) || generation !== scanGeneration ||
            !afterWrite.writable || afterWrite.account !== user) return;
        failed = result?.ok?'':result?.reason||'connection';
        if (!failed) {previous=fingerprint;lastScan=Date.now();}
      } catch (err) {
        if (browser.runtime?.id) {failed='connection';console.error('观测保存失败',err);}
      } finally {
        busy=false;
      }
      } finally {
        scanning=false;
        if(pending){pending=false;schedule();}
      }
    }
    function schedule() {
      if (!supported(location.href)||frame || paused || document.hidden || !browser.runtime?.id) return;
      replayTimeline();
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
        if (!user && viewerSeen && el.matches(cells)) ambiguous.add(el);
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
      if (!supported(location.href)||!browser.runtime?.id) {stop(); return;}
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
      if (!supported(location.href)||paused || document.hidden || !browser.runtime?.id || !document.body) return;
      changes.observe(document.body,{childList:true,subtree:true,characterData:true,attributes:true,
        attributeFilter:['href','data-testid','datetime','aria-label','aria-selected','data-active']});
      document.addEventListener('scroll',schedule,{capture:true,passive:true});
      const user = current().account;
      track(document.body,true,()=>user);
      schedule();
      replayTimeline();
    }
    function startWhenReady() {
      if (document.body) {
        start();
        return;
      }
      document.addEventListener('DOMContentLoaded',()=>{
        if (supported(location.href) && !paused && !document.hidden) start();
      },{once:true});
    }
    browser.storage.onChanged.addListener((delta,area)=>{
      if(!supported(location.href)) return;
      if(area==='local'&&delta.settings){settings=preferences(delta.settings.newValue);schedule();}
      const posts=delta['posts:'+account];
      if(area==='local'&&posts){saved=(posts.newValue??[]) as Observation[];schedule();}
      if (area==='local' && delta.paused) {
        paused=Boolean(delta.paused.newValue);
        if (paused) {
          scanGeneration++;
          scanProgress=null;
          checkGeneration++;
          checkProgress=null;
          sendReaderCommand('stop');
        }
        previous='';
        startWhenReady();
      }
    });
    let active=false;
    function routeChanged(){
      const enabled=supported(location.href);
      if(enabled===active) return;
      active=enabled;
      if(!enabled){
        scanGeneration++;
        scanProgress=null;
        checkGeneration++;
        checkProgress=null;
        sendReaderCommand('stop');
        sendReaderCommand('clear-timeline');
        paused=true;
        stop();
        account=null;
        knownAccount='';
        readerSessionRevision=0;
        sessionOwner='';
        sessionOwnerId='';
        resetTimelineState();
        saved=[];
        previous='';
        return;
      }
      void browser.storage.local.get(['paused','settings']).then(state=>{
        if(!supported(location.href)) return;
        settings=preferences(state.settings);
        paused=Boolean(state.paused);
        startWhenReady();
      });
    }
    routeChanged();
    (window as Window & {navigation?:EventTarget}).navigation?.addEventListener('currententrychange',routeChanged);
    document.addEventListener('visibilitychange',startWhenReady);
    // React can update counts in memory without changing the DOM.
    const timer = window.setInterval(()=>{
      if (!browser.runtime?.id) {stop(); window.clearInterval(timer);}
      else {routeChanged(); schedule();}
    },3000);
  },
});
