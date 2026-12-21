import {cells,listCells,listLimit,readPerson,type Person} from './followers.ts';

export type MemberBadge='blue'|'none'|'unknown'|'other';
export type Member={
  id:string;handle:string;name?:string;avatar?:string;badge?:MemberBadge;
  mutual?:boolean|null;zero?:boolean;restricted?:boolean;
};
export type ListRow=Member & {mutual:boolean|null};
export type Lists={followers:Member[];following:Member[]};
export type Snapshot=Lists & {at:number;reportedFollowers?:number;reportedFollowing?:number};
export type AbnormalReason='restricted'|'zero';
export type AbnormalMember=Member & {reasons:AbnormalReason[]};
export type RelationDelta={
  newFollowers:Member[];lostFollowers:Member[];newFollowing:Member[];removedFollowing:Member[];
  newMutual:Member[];lostMutual:Member[];
};
export type Classification={
  current:Snapshot;previous?:Snapshot;hasBaseline:boolean;
  followers:Member[];following:Member[];mutual:Member[];unfollowedMe:Member[];
  nonFollowback:Member[];notFollowedBack:Member[];abnormal:AbnormalMember[];
  delta:RelationDelta;
};
export type RelationBaseline={ids:string[];established?:boolean};
export type MutualBaseline={at:number;ids:string[];established:boolean};
export type ScanSummary={
  at:number;followersTotal:number;followingTotal:number;followersRead:number;followingRead:number;
  mutual:number;unfollowedMe:number;nonFollowback:number;notFollowedBack:number;abnormal:number;
  hasBaseline:boolean;
  changes:{newFollowers:number;lostFollowers:number;newFollowing:number;removedFollowing:number;newMutual:number;lostMutual:number};
};
export {listLimit};

const badges=new Set<MemberBadge>(['blue','none','unknown','other']);

export function exactCount(label:string){
  const number=label.trim().match(/^(?:followers?|following|粉丝|关注者|正在关注|关注)?\s*(\d+|\d{1,3}(?:,\d{3})+)\s*(?:followers?|following|粉丝|关注者|正在关注|关注)?$/i)?.[1];
  if(!number) return null;
  const n=Number(number.replaceAll(',',''));
  return Number.isSafeInteger(n)?n:null;
}

export function validSnapshot(value:unknown):value is Snapshot {
  const s=value as Snapshot;
  if(!Number.isSafeInteger(s?.at)||s.at<=0) return false;
  for(const count of [s.reportedFollowers,s.reportedFollowing])
    if(count!==undefined&&(!Number.isSafeInteger(count)||count<0)) return false;
  const byId=new Map<string,string>(), byName=new Map<string,string>();
  for(const list of [s.followers,s.following]){
    if(!Array.isArray(list)||list.length>listLimit) return false;
    const seen=new Set<string>();
    for(const row of list){
      if(typeof row?.id!=='string'||!/^[1-9]\d{0,19}$/.test(row.id)||
        typeof row.handle!=='string'||!/^\w{1,15}$/.test(row.handle)||row.handle!==row.handle.toLowerCase()) return false;
      if(row.name!==undefined&&(typeof row.name!=='string'||row.name.length>500)||
         row.avatar!==undefined&&(typeof row.avatar!=='string'||row.avatar.length>1000)||
         row.badge!==undefined&&!badges.has(row.badge)||
         row.mutual!==undefined&&row.mutual!==null&&typeof row.mutual!=='boolean'||
         row.zero!==undefined&&typeof row.zero!=='boolean'||
         row.restricted!==undefined&&typeof row.restricted!=='boolean') return false;
      if(seen.has(row.id)||byId.has(row.id)&&byId.get(row.id)!==row.handle||
         byName.has(row.handle)&&byName.get(row.handle)!==row.id) return false;
      seen.add(row.id);
      byId.set(row.id,row.handle);
      byName.set(row.handle,row.id);
    }
  }
  return true;
}

export function historyFrom(raw:unknown,days:number,now=Date.now(),limit=2):Snapshot[]{
  if(!Array.isArray(raw)) return [];
  return raw.filter(validSnapshot).filter(s=>s.at<=now && now-s.at<days*86400000).slice(0,limit);
}

export function validMutualIds(value:unknown):string[]{
  if(!Array.isArray(value)) return [];
  const ids=value.filter((id):id is string=>
    typeof id==='string'&&/^[1-9]\d{0,19}$/.test(id));
  return [...new Set(ids)].slice(0,listLimit);
}

export function validMutualBaseline(value:unknown):MutualBaseline|null{
  if(Array.isArray(value)){
    const ids=validMutualIds(value);
    return {at:0,ids,established:ids.length>0};
  }
  const row=value as Partial<MutualBaseline>|null;
  if(!row||typeof row!=='object'||
     !Number.isSafeInteger(row.at)||row.at!<0||
     (row.established!==undefined&&typeof row.established!=='boolean')) return null;
  return {at:row.at!,ids:validMutualIds(row.ids),established:row.established===true};
}

export function mutualIdsFrom(snapshot:Snapshot):string[]{
  const followers=new Set(snapshot.followers.map(row=>row.id));
  const ids=new Set<string>();
  for(const row of snapshot.following)
    if(followers.has(row.id)) ids.add(row.id);
  return [...ids].slice(0,listLimit);
}

export function legacyMutualIds(
  people:Iterable<{id?:unknown;handle?:unknown;mutual?:unknown}>,
  snapshot:Snapshot,
):string[]{
  const ids=new Set<string>();
  const handles=new Set<string>();
  for(const person of people){
    if(person.mutual!==true) continue;
    if(typeof person.id==='string'&&/^[1-9]\d{0,19}$/.test(person.id)) ids.add(person.id);
    else if(typeof person.handle==='string') handles.add(person.handle.toLowerCase());
  }
  if(handles.size)
    for(const row of [...snapshot.following,...snapshot.followers])
      if(handles.has(row.handle)) ids.add(row.id);
  return [...ids].slice(0,listLimit);
}

function memberKeyRows(list:Member[]){return new Map(list.map(row=>[row.id,row]));}

function mergeMember(first:Member,second?:Member):Member{
  if(!second) return {...first};
  const mutual=first.mutual===true||second.mutual===true
    ? true : second.mutual??first.mutual;
  const merged:Member={
    ...first,...second,
    id:first.id,
    handle:second.handle||first.handle,
    name:second.name||first.name,
  };
  if(mutual!==undefined) merged.mutual=mutual; else delete merged.mutual;
  const avatar=second.avatar||first.avatar;
  if(avatar) merged.avatar=avatar; else delete merged.avatar;
  const badge=second.badge&&second.badge!=='unknown'?second.badge:first.badge??second.badge;
  if(badge) merged.badge=badge; else delete merged.badge;
  const zero=first.zero===true||second.zero===true?true:second.zero??first.zero;
  if(zero!==undefined) merged.zero=zero; else delete merged.zero;
  const restricted=first.restricted===true||second.restricted===true?true:second.restricted??first.restricted;
  if(restricted!==undefined) merged.restricted=restricted; else delete merged.restricted;
  return merged;
}

function withRelation(member:Member,mutual:boolean|null):Member{
  return {...member,mutual};
}

function partialRelation(row:Member,other:Map<string,Member>):boolean|null{
  if(other.has(row.id)||row.mutual===true) return true;
  return row.mutual===false?false:null;
}

function mutualRowsFrom(snapshot:Snapshot):Member[]{
  const followers=memberKeyRows(snapshot.followers);
  const following=memberKeyRows(snapshot.following);
  const union=new Map<string,Member>();
  for(const row of [...snapshot.followers,...snapshot.following])
    union.set(row.id,mergeMember(union.get(row.id)??row,row));
  const ids=new Set(mutualIdsFrom(snapshot));
  const rows:Member[]=[];
  for(const row of snapshot.followers)
    if(ids.has(row.id)) rows.push(mergeMember(union.get(row.id)??row,following.get(row.id)));
  for(const row of snapshot.following)
    if(ids.has(row.id)&&!followers.has(row.id)) rows.push(mergeMember(union.get(row.id)??row,row));
  return rows;
}

export function compactSnapshot(snapshot:Snapshot):Snapshot{
  const slim=(row:Member):Member=>({
    id:row.id,handle:row.handle,
    ...(row.mutual!==undefined?{mutual:row.mutual}:{}),
    ...(row.zero!==undefined?{zero:row.zero}:{}),
    ...(row.restricted!==undefined?{restricted:row.restricted}:{}),
  });
  return {
    at:snapshot.at,
    ...(snapshot.reportedFollowers!==undefined?{reportedFollowers:snapshot.reportedFollowers}:{}),
    ...(snapshot.reportedFollowing!==undefined?{reportedFollowing:snapshot.reportedFollowing}:{}),
    followers:snapshot.followers.map(slim),
    following:snapshot.following.map(slim),
  };
}

export function classifyRelations(
  current:Snapshot,
  previous?:Snapshot,
  complete=true,
  baseline?:RelationBaseline,
):Classification{
  const followers=memberKeyRows(current.followers);
  const following=memberKeyRows(current.following);
  const union=new Map<string,Member>();
  for(const row of [...current.followers,...current.following])
    union.set(row.id,mergeMember(union.get(row.id)??row,row));

  const currentMutualRows=complete?mutualRowsFrom(current):[];
  const currentMutualIds=new Set(currentMutualRows.map(row=>row.id));
  const mutualRows=complete
    ? currentMutualRows
    : [...union.values()].filter(row=>
        row.mutual===true||followers.has(row.id)&&following.has(row.id));
  const notFollowedBackRows=(complete
    ? current.followers.filter(row=>!currentMutualIds.has(row.id))
    : current.followers.filter(row=>!following.has(row.id)&&
        (row.mutual===false||union.get(row.id)?.mutual===false))
  ).map(row=>withRelation(mergeMember(union.get(row.id)??row,row),false));
  const nonFollowbackRows=(complete
    ? current.following.filter(row=>!currentMutualIds.has(row.id))
    : current.following.filter(row=>!followers.has(row.id)&&
        (row.mutual===false||union.get(row.id)?.mutual===false))
  ).map(row=>withRelation(mergeMember(union.get(row.id)??row,row),false));

  const abnormalRows:AbnormalMember[]=[];
  for(const row of union.values()){
    const reasons:AbnormalReason[]=[];
    if(row.restricted===true) reasons.push('restricted');
    if(row.zero===true) reasons.push('zero');
    if(reasons.length) abnormalRows.push({...row,reasons});
  }

  const previousFollowers=new Set(previous?.followers.map(row=>row.id));
  const previousFollowing=memberKeyRows(previous?.following??[]);
  const previousMutual=previous?mutualRowsFrom(previous):[];
  const previousMutualIds=new Set(previousMutual.map(row=>row.id));
  const baselineIds=validMutualIds(baseline?.ids);
  const knownMutualIds=new Set([...previousMutualIds,...baselineIds]);
  const hasBaseline=baseline?.established===true||!!previous||
    (baseline!==undefined&&baseline.established===undefined&&baselineIds.length>0);
  const unfollowedMe=complete&&hasBaseline
    ? current.following.filter(row=>knownMutualIds.has(row.id)&&!currentMutualIds.has(row.id))
      .map(row=>withRelation(
        mergeMember(previousFollowing.get(row.id)??row,mergeMember(union.get(row.id)??row,row)),
        false,
      ))
    : [];

  const emptyDelta=():RelationDelta=>({
    newFollowers:[],lostFollowers:[],newFollowing:[],removedFollowing:[],newMutual:[],lostMutual:[],
  });
  let delta=emptyDelta();
  if(complete&&previous){
    const currentFollowers=new Set(current.followers.map(row=>row.id));
    const currentFollowing=memberKeyRows(current.following);
    const currentMutualIds=new Set(mutualRows.map(row=>row.id));
    const priorSet=new Set(previous.following.map(row=>row.id));
    delta={
      newFollowers:current.followers.filter(row=>!previousFollowers.has(row.id))
        .map(row=>withRelation(mergeMember(union.get(row.id)??row,row),currentMutualIds.has(row.id))),
      lostFollowers:previous.followers.filter(row=>!currentFollowers.has(row.id))
        .map(row=>mergeMember(row,union.get(row.id)??currentFollowing.get(row.id))),
      newFollowing:current.following.filter(row=>!priorSet.has(row.id))
        .map(row=>withRelation(mergeMember(union.get(row.id)??row,row),currentMutualIds.has(row.id))),
      removedFollowing:previous.following.filter(row=>!currentFollowing.has(row.id))
        .map(row=>mergeMember(row,union.get(row.id)??followers.get(row.id))),
      newMutual:mutualRows.filter(row=>!previousMutualIds.has(row.id)),
      lostMutual:previousMutual.filter(row=>!currentMutualIds.has(row.id))
        .map(row=>mergeMember(row,union.get(row.id)??currentFollowing.get(row.id)??followers.get(row.id))),
    };
  }

  return {
    current,previous,hasBaseline,
    followers:current.followers.map(row=>withRelation(
      mergeMember(union.get(row.id)??row,row),
      complete?currentMutualIds.has(row.id):partialRelation(row,following),
    )),
    following:current.following.map(row=>withRelation(
      mergeMember(union.get(row.id)??row,row),
      complete?currentMutualIds.has(row.id):partialRelation(row,followers),
    )),
    mutual:mutualRows.map(row=>withRelation(row,true)),
    unfollowedMe,
    nonFollowback:nonFollowbackRows,
    notFollowedBack:notFollowedBackRows,
    abnormal:abnormalRows,
    delta,
  };
}

export function summaryFromSnapshot(
  current:Snapshot,
  previous?:Snapshot,
  baseline?:RelationBaseline,
):ScanSummary{
  const data=classifyRelations(current,previous,true,baseline);
  return {
    at:current.at,
    hasBaseline:data.hasBaseline,
    followersTotal:current.reportedFollowers??current.followers.length,
    followingTotal:current.reportedFollowing??current.following.length,
    followersRead:current.followers.length,
    followingRead:current.following.length,
    mutual:data.mutual.length,
    unfollowedMe:data.unfollowedMe.length,
    nonFollowback:data.nonFollowback.length,
    notFollowedBack:data.notFollowedBack.length,
    abnormal:data.abnormal.length,
    changes:{
      newFollowers:data.delta.newFollowers.length,
      lostFollowers:data.delta.lostFollowers.length,
      newFollowing:data.delta.newFollowing.length,
      removedFollowing:data.delta.removedFollowing.length,
      newMutual:data.delta.newMutual.length,
      lostMutual:data.delta.lostMutual.length,
    },
  };
}

export function validSummary(value:unknown):value is ScanSummary{
  const row=value as ScanSummary;
  const numbers=[row?.at,row?.followersTotal,row?.followingTotal,row?.followersRead,row?.followingRead,
    row?.mutual,row?.unfollowedMe,row?.nonFollowback,row?.notFollowedBack,row?.abnormal];
  if(!numbers.every(n=>Number.isSafeInteger(n)&&n>=0)||row.at<=0) return false;
  if(row.hasBaseline!==undefined&&typeof row.hasBaseline!=='boolean') return false;
  const changes=row.changes;
  return !!changes&&[changes.newFollowers,changes.lostFollowers,changes.newFollowing,
    changes.removedFollowing,changes.newMutual,changes.lostMutual]
    .every(n=>Number.isSafeInteger(n)&&n>=0);
}

export function summariesFrom(raw:unknown,days:number,now=Date.now(),limit=60):ScanSummary[]{
  if(!Array.isArray(raw)) return [];
  return raw.filter(validSummary).filter(s=>s.at<=now&&now-s.at<days*86400000).slice(0,limit);
}

export function compareLists(now:Snapshot, previous?:Snapshot){
  const fans=new Set(now.followers.map(p=>p.id));
  const follows=new Map(now.following.map(p=>[p.id,p]));
  const old=new Set(previous?.followers.map(p=>p.id));
  return {
    added:previous?now.followers.filter(p=>!old.has(p.id)):[],
    lost:previous?previous.followers.filter(p=>!fans.has(p.id)).map(p=>follows.get(p.id)??p):[],
    incoming:now.followers.filter(p=>!follows.has(p.id)),
    outgoing:now.following.filter(p=>!fans.has(p.id)),
    mutual:now.followers.filter(p=>follows.has(p.id)),
  };
}

// Read only the logged-in user's profile counters. Never round an abbreviated count.
export function profileCounts(account:string,document:Document=window.document){
  const counts:Partial<Record<keyof Lists,number>>={};
  for(const link of document.querySelectorAll<HTMLAnchorElement>('main a[href],[role=main] a[href]')){
    if(link.origin!==location.origin || link.closest('article,aside,[role=dialog],[data-testid=UserCell],[data-testid=UserDescription]')) continue;
    const path=link.pathname.toLowerCase().replace(/\/$/,'');
    const key=path==='/'+account+'/following'?'following':
      path==='/'+account+'/followers'||(path==='/'+account+'/verified_followers'&&/^[\d,.]+\s*[kmb万亿億]?\s*(followers?|粉丝|关注者)$/i.test(link.textContent.trim()))?'followers':null;
    if(!key) continue;
    for(const label of [link.querySelector('[title]')?.getAttribute('title'),link.title,link.getAttribute('aria-label'),link.textContent]){
      const n=label && exactCount(label);
      if(typeof n!=='number') continue;
      if(counts[key]!==undefined&&counts[key]!==n) return null;
      counts[key]=n;
      break;
    }
  }
  const {followers,following}=counts;
  return followers===undefined||following===undefined?null:{followers,following};
}

export function emptyListText(text:string,side:keyof Lists){
  const title=text.trim().split('\n')[0]!.trim();
  return side==='followers'
    ? /^(?:no followers(?: yet)?|you (?:have no|don['’]t have any) followers(?: yet)?|looking for followers|(?:你)?(?:还没有|暂时没有|暂无|没有)(?:任何)?粉丝|还没有人关注你)[。.?？!！]?$/i.test(title)
    : /^(?:you aren['’]t following anyone(?: yet)?|(?:你)?(?:还没有|暂时没有|暂无|没有)关注(?:任何人|任何账号)?)[。.!！]?$/i.test(title);
}

function memberId(cell:Element,handle:string) {
  let id:string|undefined;
  function receive(event:Event){
    const value=(event as CustomEvent).detail;
    const match=typeof value==='string' && value.match(/^([1-9]\d{0,19}):(\w{1,15})$/);
    if(match && match[2]===handle) id=match[1];
  }
  cell.addEventListener('beyondv:member',receive);
  try { cell.dispatchEvent(new Event('beyondv:read-member')); }
  finally { cell.removeEventListener('beyondv:member',receive); }
  return id;
}

export function listPage(account:string,side:keyof Lists,partial=false,document:Document=window.document){
  const rows:ListRow[]=[], people:Person[]=[];
  const column=document.querySelector('[data-testid=primaryColumn]')??document.querySelector('main,[role=main]');
  if(!column) return {rows,people,empty:false};
  const shown=(el:Element)=>el.getClientRects().length>0 && getComputedStyle(el).visibility==='visible' &&
    !el.closest('aside,article,[hidden],[aria-hidden=true],[role=dialog],[role=complementary],[data-testid=sidebarColumn]');
  const cards=[...column.querySelectorAll(partial?cells:listCells)].filter(shown);
  for(const cell of cards){
    const person=side==='followers'?readPerson(cell,'followers',Date.now()):null;
    if(partial && !cell.matches(listCells)){
      if(person && person.handle!==account) people.push(person);
      continue;
    }
    if(side==='followers' && !person) continue;
    const links=[...cell.querySelectorAll<HTMLAnchorElement>('a[href]')].filter(a=>
      a.origin===location.origin && !a.closest('[data-testid=UserDescription],p') && /^\/\w{1,15}\/?$/.test(a.pathname));
    const handle=links[0]?.pathname.split('/')[1]?.toLowerCase();
    if(!handle || handle===account || person && person.handle!==handle) continue;
    const modern=cell.matches('main ul>li>[role=link]');
    if(modern){
      if(!links.some(a=>a.textContent.trim().toLowerCase()==='@'+handle && a.pathname.toLowerCase()==='/'+handle)) continue;
    }
    const button=cell.querySelector(':is(button,[role=button])[data-testid$="-unfollow"],:is(button,[role=button])[data-testid$="-follow"]');
    const targets=button?.getAttribute('aria-label')?.match(/@\w+/g);
    if(targets && (targets.length!==1 || targets[0]!.toLowerCase()!=='@'+handle)) continue;
    // An @mention in the bio does not identify the owner of the card.
    if(!modern && links.some(a=>a.pathname.split('/')[1]?.toLowerCase()!==handle) &&
       (!targets || !links.some(a=>a.pathname.toLowerCase()==='/'+handle && a.textContent.trim().toLowerCase()==='@'+handle))) continue;
    if(person) people.push(person);
    const action=button?.getAttribute('data-testid')?.match(/^([1-9]\d{0,19})-(unfollow|follow)$/);
    const id=action?.[1] ?? (modern?memberId(cell,handle):undefined);
    const following=action?action[2]==='unfollow':person?person.mutual:
      [...cell.querySelectorAll('button')].some(b=>/^(following|正在关注|已关注)$/i.test(b.textContent.trim()) &&
        b.getAttribute('aria-label')?.toLowerCase().endsWith('@'+handle));
    if(side==='following' && !following) continue;
    const fan=side==='following'?readPerson(cell,'followers',Date.now()):null;
    const followsYou=fan?.handle===handle;
    if(fan && followsYou) people.push({...fan,mutual:true});
    if(!id) continue;
    rows.push({id,handle,mutual:side==='followers'?following:followsYou||null});
  }
  const empty=!cards.length && [...column.querySelectorAll('[data-testid=emptyState]')].some(el=>
    shown(el) && emptyListText((el as HTMLElement).innerText,side));
  return {rows,people,empty};
}
