import { badge as readBadge } from './badge.ts';

export const listLimit=5000;

export type Person = {
  id?:string;
  handle:string;
  avatar?:string;
  name:string;
  badge:'blue'|'none'|'unknown'|'other';
  mutual:boolean|null;
  discovered:number;
  followed:number|null;
  read:boolean;
};

export function officialAvatar(url?:string) {
  return url && /^https:\/\/pbs\.twimg\.com\/profile_images\/\d+\/[\w-]+\.(?:jpg|jpeg|png|webp|gif)$/i.test(url) ? url : undefined;
}

export function profilePhoto(links:HTMLAnchorElement[]) {
  for(const link of links) {
    for(const img of link.querySelectorAll('img')) {
      const url=officialAvatar(img.currentSrc)||officialAvatar(img.src);
      if(url) return url;
    }
  }
}

export function context(path:string, viewer:string|null) {
  const parts = path.toLowerCase().split('/').filter(Boolean);
  const [user, section, id] = parts;
  if (user==='notifications') return 'notifications';
  if (section==='followers' || section==='verified_followers') {
    return user===viewer ? section : 'foreign';
  }
  if (section==='status' && id && /^\d+$/.test(id)) return 'post:'+id;
  if (user && parts.length===1 && /^\w{1,15}$/.test(user) &&
      !/^(home|explore|settings|notifications|messages|search|compose|login|logout|account|i|jobs|premium|bookmarks)$/.test(user)) return 'user:'+user;
  return 'feed';
}

export function mergePeople(saved:Person[], batch:Person[], now:number, days=90) {
  const rows=new Map<string,Person>();
  const byHandle=new Map<string,string>();
  const byId=new Map<string,string>();
  const activity=(p:Person)=>p.followed??p.discovered;
  const merge=(old:Person,p:Person,preferIncoming:boolean):Person=>{
    const incoming=preferIncoming||activity(p)>activity(old);
    const primary=incoming?p:old, secondary=incoming?old:p;
    const newerFollow=p.followed!==null && (old.followed===null || p.followed>old.followed);
    return {
      ...secondary, ...(primary.id||secondary.id?{id:primary.id||secondary.id}:{}),
      handle:primary.handle, name:primary.name||secondary.name, mutual:primary.mutual??secondary.mutual,
      discovered:Math.min(old.discovered,p.discovered),
      ...(primary.avatar ? {avatar:primary.avatar} : {}),
      badge:primary.badge==='unknown' ? secondary.badge : primary.badge,
      followed:newerFollow?p.followed:old.followed,
      read:p.followed!==null && p.followed>old.discovered ? false : old.read||p.read,
    };
  };
  const remove=(key:string)=>{
    const row=rows.get(key);
    if(!row) return;
    rows.delete(key);
    if(row.id&&byId.get(row.id)===key) byId.delete(row.id);
    if(byHandle.get(row.handle)===key) byHandle.delete(row.handle);
  };
  const upsert=(p:Person,preferIncoming:boolean)=>{
    const byIdentity=p.id?byId.get(p.id):undefined;
    const byName=byHandle.get(p.handle);
    if(byName&&byName!==byIdentity) {
      const named=rows.get(byName);
      if(p.id&&named?.id!==p.id) remove(byName);
    }
    const key=(p.id&&byId.get(p.id))||byHandle.get(p.handle)||(p.id?'id:'+p.id:'handle:'+p.handle);
    const old=rows.get(key);
    if(old&&p.handle!==old.handle&&byHandle.get(old.handle)===key) byHandle.delete(old.handle);
    const next=old?merge(old,p,preferIncoming):p;
    rows.set(key,next);
    byHandle.set(next.handle,key);
    if(next.id) byId.set(next.id,key);
  };
  const fresh=saved.filter(row=>now-Math.max(row.discovered,row.followed??0)<days*86400000);
  for(const row of fresh) upsert(row,false);
  for(const p of batch) upsert(p,true);
  const map=[...rows.values()];
  const time=(p:Person)=>p.followed??p.discovered;
  return map.sort((a,b)=>time(b)-time(a)).slice(0,listLimit);
}

export const listCells='[data-testid="UserCell"], main ul>li>[role="link"]:has(button)';
export const cells=listCells+', [data-testid="notification"], div[role="button"]:has(a[href]):has(button)';

export function readPerson(cell:Element, page:string, now:number):Person|null {
  const notification=cell.matches('[data-testid="notification"]');
  if (notification && page!=='notifications' && page!=='feed') return null;
  if (!notification && page==='notifications') return null;
  if (cell.closest('aside,[role="complementary"],[data-testid="sidebarColumn"],[data-testid="tweet"]')) return null;
  if (cell.parentElement?.closest('[data-testid="UserCell"],[data-testid="notification"]')) return null;
  const indicator=cell.querySelector('[data-testid="userFollowIndicator"]');
  // X can render the name, event and relative time as adjacent inline nodes.
  const event=notification ? cell.cloneNode(true) as Element : null;
  event?.querySelectorAll('time,a,[data-testid="UserDescription"]').forEach(el=>el.remove());
  const text=event?.textContent?.trim()??'';
  if (notification && (!/\bfollowed you(?![a-z])|关注了[你您]|關注了你/i.test(text) || /and \d+ others|等\s*\d+\s*人|unfollowed/i.test(text))) return null;
  const profiles=[...cell.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(a=>
    a.origin===location.origin && /^\/\w{1,15}\/?$/.test(a.pathname) && !a.closest('[data-testid="UserDescription"]'));
  const username=(a:HTMLAnchorElement)=>a.pathname.split('/')[1]!.toLowerCase();
  const first=profiles[0];
  if (!first) return null;
  const handle=username(first);
  const links=profiles.filter(a=>username(a)===handle);
  if(notification && links.length!==profiles.length) return null;
  if(!notification) {
    // A virtualized row may still show the previous account's action.
    for(const button of cell.querySelectorAll('button[aria-label],[role=button][aria-label]')){
      if(!button.matches('[data-testid$="-follow"],[data-testid$="-unfollow"],[data-slot="xds-button"]')) continue;
      const targets=button.getAttribute('aria-label')?.match(/@\w+/g);
      if(targets && (targets.length!==1 || targets[0]!.toLowerCase()!=='@'+handle)) return null;
    }
    // The alternate layout puts “Follows you” beside the exact @handle.
    // Never use loose matches in the display name or biography.
    const accountLink=links.find(a=>a.textContent.trim().toLowerCase()==='@'+handle);
    if(!indicator) {
      if(page!=='followers' && page!=='verified_followers') return null;
      const neighbor=accountLink?.nextElementSibling;
      const explicit=neighbor && !neighbor.closest('a,p,[data-testid="UserDescription"]') &&
        /^(follows you|关注了你|正在关注你|正在跟隨你)$/i.test(neighbor.textContent.trim());
      const section=cell.closest('section,[role=region],[role=list][aria-label],ul[aria-label]');
      const timeline=accountLink && cell.matches('[data-testid=UserCell]') &&
        /^(?:(?:timeline|时间线)[:：]\s*)?(?:followers|粉丝)$/i.test(section?.getAttribute('aria-label')?.trim()??'') &&
        cell.querySelector('button[data-testid$="-follow"],button[data-testid$="-unfollow"]');
      if(!explicit && !timeline) return null;
    } else if(!accountLink && links.length!==profiles.length) return null;
  }
  const name=links.map(a=>a.innerText.trim().split('\n')[0]!).find(n=>n && !n.startsWith('@'))?.slice(0,48)??'';
  const type=readBadge(cell);
  const badge=type==='government'||type==='business'?'other':
    type==='none' && (notification||page==='verified_followers')?'unknown':type;
  const buttons=[...cell.querySelectorAll('button')].map(b=>b.textContent.trim());
  const mutual=cell.querySelector('[data-testid$="-unfollow"]')?true:
    cell.querySelector('[data-testid$="-follow"]')?false:
    buttons.some(t=>/^(following|正在关注|已关注)$/i.test(t))?true:
    buttons.some(t=>/^(follow back|回关|回關)$/i.test(t))?false:null;
  const date=Date.parse(cell.querySelector('time[datetime]')?.getAttribute('datetime')??'');
  return {handle,name,avatar:profilePhoto(links),badge,mutual,discovered:now,followed:notification && date>0 && date<=now?date:null,read:false};
}
