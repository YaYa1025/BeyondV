import { badge as readBadge } from './badge.ts';

export type Person = {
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
  const map=new Map(saved.filter(p=>now-Math.max(p.discovered,p.followed??0)<days*86400000).map(p=>[p.handle,p]));
  for(const p of batch) {
    const old=map.get(p.handle);
    if(!old) { map.set(p.handle,p); continue; }
    const newer=p.followed!==null && (old.followed===null || p.followed>old.followed);
    map.set(p.handle,{
      ...old, name:p.name||old.name, mutual:p.mutual??old.mutual,
      ...(p.avatar ? {avatar:p.avatar} : {}),
      badge:p.badge==='unknown' ? old.badge : p.badge,
      followed:newer?p.followed:old.followed,
      read:newer && p.followed!>old.discovered ? false : old.read,
    });
  }
  const time=(p:Person)=>p.followed??p.discovered;
  return [...map.values()].sort((a,b)=>time(b)-time(a)).slice(0,3000);
}

export const cells='[data-testid="UserCell"], [data-testid="notification"], div[role="button"]:has(a[href]):has(button)';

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
    // The alternate layout puts “Follows you” beside the exact @handle.
    // Never use loose matches in the display name or biography.
    const accountLink=links.find(a=>a.textContent.trim().toLowerCase()==='@'+handle);
    if(!indicator) {
      if(page!=='followers' && page!=='verified_followers') return null;
      const neighbor=accountLink?.nextElementSibling;
      if(!neighbor || neighbor.closest('a,p,[data-testid="UserDescription"]') ||
        !/^(follows you|关注了你|正在关注你|正在跟隨你)$/i.test(neighbor.textContent.trim())) return null;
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
