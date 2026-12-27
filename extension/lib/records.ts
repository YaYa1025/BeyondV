import { retention } from './preferences.ts';
import { mergePeople, type Person } from './followers.ts';
import type { Observation } from './metrics';
import { mergeTweetText } from './tweet-content.ts';
import { timelineFrom, timelineScanFrom } from './analytics.ts';
import { INTERACTION_DAYS, mergeInteractionEvents, type InteractionEvent } from './interactions.ts';
import {
  mergeCompactCheckReports,
  pruneCompactCheckReports,
  validCompactCheckReport,
  type CompactCheckReport,
} from './post-check.ts';

import {
  listLimit,validSnapshot,historyFrom,compactSnapshot,summaryFromSnapshot,summariesFrom,classifyRelations,
  validMutualBaseline,validMutualIds,mutualIdsFrom,legacyMutualIds,
  type Lists,type Snapshot,type ScanSummary,
} from './relations.ts';

type Guard=()=>Promise<boolean>;
type BaseCommand = ({type:'partial';account:string} & Lists) |
  ({type:'relations';account:string;people?:Person[];reportedFollowers?:number;reportedFollowing?:number} & Lists) |
  {type:'interactions';account:string;events:InteractionEvent[];complete?:boolean;error?:string} |
  {type:'clearAll'} | {type:'trends';account:string;items:string[]} |
  {type:'total';account:string;count:number;approx:boolean} |
  {type:'mutual';account:string;handle:string;id?:string} | {type:'prune'} |
  {type:'follow';account:string;handle:string;mutual:boolean;id?:string} |
  {type:'unfollow';account:string;handle:string;id?:string} |
  {type:'meta';account:string;id?:string;handle:string;patch:MetaPatch} |
  {type:'people';account:string;items:Person[];initial?:boolean} |
  {type:'read';account:string;handles:string[]} | Batch |
  {type:'checkReport';account:string;report:CompactCheckReport} |
  { type:'pause'; paused:boolean } | { type:'clear'; account:string };
type Command = BaseCommand & {guard?:Guard};
export type MetaPatch={white?:boolean;ignored?:boolean;note?:string};
export type RelationMeta={
  id?:string;handle:string;white?:boolean;ignored?:boolean;note?:string;updatedAt?:number;
};
export type MetaMap=Record<string,RelationMeta>;
interface Batch {
  type: 'sample';
  sampledAt: string;
  account: string;
  items: Observation[];
  people?:Person[];
  fans: Record<string, number>;
}
const DAY = 86400000;
const NOTE_LIMIT = 200;
export type Depth='loaded'|'visible'|'deep';

export function metaMap(value:unknown):MetaMap{
  if(!value||typeof value!=='object'||Array.isArray(value)) return {};
  const result:MetaMap={};
  for(const [key,raw] of Object.entries(value)){
    const row=raw as Partial<RelationMeta>|null;
    if(!row||typeof row!=='object'||typeof row.handle!=='string'||
       !/^[a-z0-9_]{1,15}$/.test(row.handle)) continue;
    const id=typeof row.id==='string'&&/^[1-9]\d{0,19}$/.test(row.id)?row.id:undefined;
    const note=typeof row.note==='string'?row.note.trim().slice(0,NOTE_LIMIT):'';
    const white=row.white===true;
    const ignored=row.ignored===true;
    if(!white&&!ignored&&!note) continue;
    result[key]={
      handle:row.handle.toLowerCase(),...(id?{id}:{}),
      ...(white?{white:true}:{}),...(ignored?{ignored:true}:{}),...(note?{note}:{}),
      ...(Number.isFinite(row.updatedAt)?{updatedAt:row.updatedAt}:{}),
    };
  }
  return result;
}

export function metaFor(map:MetaMap,id:string|undefined,handle:string):RelationMeta|undefined{
  const lowered=handle.toLowerCase();
  if(id){
    for(const row of Object.values(map)) if(row.id===id) return row;
    return undefined;
  }
  for(const row of Object.values(map))
    if(!row.id&&row.handle===lowered) return row;
  return undefined;
}

function syncMetaHandles(map:MetaMap,rows:Array<{id?:string;handle:string}>){
  let changed=false;
  for(const member of rows){
    if(!member.id||!/^[1-9]\d{0,19}$/.test(member.id)) continue;
    const entries=Object.entries(map);
    const exact=entries.filter(([,row])=>row.id===member.id);
    if(exact.length){
      for(const [key,row] of exact){
        if(row.handle===member.handle) continue;
        map[key]={...row,handle:member.handle};
        changed=true;
      }
      continue;
    }
    const legacy=entries.filter(([,row])=>!row.id&&row.handle===member.handle);
    const other=entries.some(([,row])=>row.id&&row.id!==member.id&&row.handle===member.handle);
    if(legacy.length===1&&!other){
      const [oldKey,row]=legacy[0]!;
      delete map[oldKey];
      map['id:'+member.id]={...row,id:member.id,handle:member.handle};
      changed=true;
    }
  }
  return changed?map:undefined;
}
function reach(o:Observation) {
  return o.reach ?? {[o.source]:o.deep?3:o.seenAt?2:1};
}
function sameObservationAuthor(prev: Observation, next: Observation) {
  if (prev.authorId === next.authorId) return true;
  if (prev.username.toLowerCase() !== next.username.toLowerCase()) return false;
  const prevFallback = prev.authorId === prev.username.toLowerCase();
  const nextFallback = next.authorId === next.username.toLowerCase();
  return prevFallback || nextFallback;
}
function textRank(kind?: Observation['textKind']) {
  return kind === 'full' ? 2 : kind === 'excerpt' ? 1 : 0;
}
function upgradeTweetContent(target: Observation, incoming: Observation) {
  let changed = false;
  const candidate = mergeTweetText(undefined, incoming);
  if (candidate.text && textRank(candidate.textKind) > textRank(target.textKind)) {
    target.text = candidate.text;
    target.textKind = candidate.textKind;
    if (candidate.excerpt) target.excerpt = candidate.excerpt;
    changed = true;
  } else if (!target.excerpt && candidate.excerpt && target.textKind !== 'unavailable') {
    target.excerpt = candidate.excerpt;
    changed = true;
  }
  if (!target.language && incoming.language) {
    target.language = incoming.language;
    changed = true;
  }
  if (!target.links?.length && incoming.links?.length) {
    target.links = [...incoming.links];
    changed = true;
  }
  if (!target.mediaAlt?.length && incoming.mediaAlt?.length) {
    target.mediaAlt = [...incoming.mediaAlt];
    changed = true;
  }
  if (target.hasMedia === undefined && incoming.hasMedia !== undefined) {
    target.hasMedia = incoming.hasMedia;
    changed = true;
  }
  if (!target.quoteId && incoming.quoteId) {
    target.quoteId = incoming.quoteId;
    changed = true;
  }
  if (!target.parentId && incoming.parentId) {
    target.parentId = incoming.parentId;
    changed = true;
  }
  for (const field of ['isReply', 'isQuote', 'isRepost'] as const) {
    if (target[field] === undefined && incoming[field] !== undefined) {
      target[field] = incoming[field];
      changed = true;
    }
  }
  if (target.followers === null && incoming.followers !== null) {
    target.followers = incoming.followers;
    if (incoming.followersAt) target.followersAt = incoming.followersAt;
    else if (incoming.sampledAt) target.followersAt = incoming.sampledAt;
    changed = true;
  }
  return changed;
}
function carryTweetContent(prev: Observation | undefined, next: Observation) {
  if (!prev) return;
  const text = mergeTweetText(prev, next);
  delete next.excerpt;
  delete next.text;
  delete next.textKind;
  if (text.excerpt) next.excerpt = text.excerpt;
  else if (text.text && prev.excerpt) next.excerpt = prev.excerpt;
  if (text.text) next.text = text.text;
  if (text.textKind) next.textKind = text.textKind;
  if (!next.language && prev.language) next.language = prev.language;
  if (!next.links?.length && prev.links?.length) next.links = [...prev.links];
  if (!next.mediaAlt?.length && prev.mediaAlt?.length) next.mediaAlt = [...prev.mediaAlt];
  if (next.hasMedia === undefined && prev.hasMedia !== undefined) next.hasMedia = prev.hasMedia;
  if (!next.quoteId && prev.quoteId) next.quoteId = prev.quoteId;
  if (!next.parentId && prev.parentId) next.parentId = prev.parentId;
  if (next.isReply === undefined && prev.isReply !== undefined) next.isReply = prev.isReply;
  if (next.isQuote === undefined && prev.isQuote !== undefined) next.isQuote = prev.isQuote;
  if (next.isRepost === undefined && prev.isRepost !== undefined) next.isRepost = prev.isRepost;
}
export function today(list: Observation[], now = Date.now(), depth:Depth='visible',source='') {
  const start = new Date(now).setHours(0, 0, 0, 0);
  const minimum={loaded:1,visible:2,deep:3}[depth];
  return list.filter(o => {
    const time=Date.parse(o.sampledAt);
    if(time<start || !(time<=now)) return false;
    const levels=reach(o);
    return (source ? levels[source]??0 : Math.max(...Object.values(levels)))>=minimum;
  });
}

interface StorageArea {
  get(keys: string[]|null): Promise<Record<string, unknown>>;
  remove(key:string): Promise<void>;
  set(data: Record<string, unknown>): Promise<void>;
}

export function createWriter(storage: StorageArea, clock = Date.now) {
  let tail: Promise<unknown> = Promise.resolve();
  const allowed = async (command: Command) => {
    if (typeof command.guard !== 'function') return true;
    return await command.guard() === true;
  };
  async function commit(command: Command):Promise<boolean> {
    if(command.type==='clearAll'){
      const data=await storage.get(null);
      if(data.paused!==true) throw Error('请先暂停采集');
      for(const key of Object.keys(data)) if(key==='observations'||/^(posts|people|total|relations|partial|trends|history|mutual|meta|timeline|interactions|checks):/.test(key)) await storage.remove(key);
      return true;
    }
    if(command.type==='prune'){
      const data=await storage.get(null);
      const days=retention(data.settings);
      const now=clock();
      for(const [key,list] of Object.entries(data)){
        if(key.startsWith('timeline:')){
          const kept=timelineFrom(list,days,now,120);
          if(!kept.length) await storage.remove(key);
          else if(!Array.isArray(list)||kept.length!==list.length) await storage.set({[key]:kept});
          continue;
        }
        if(key.startsWith('interactions:')){
          const store=list as {events?:unknown;at?:number}|null;
          const kept=mergeInteractionEvents(store?.events,[],now,INTERACTION_DAYS);
          if(!kept.length) await storage.remove(key);
          else if(!Array.isArray(store?.events)||kept.length!==store.events.length)
            await storage.set({[key]:{...(store??{}),events:kept}});
          continue;
        }
        if(key.startsWith('history:')){
          const kept=summariesFrom(list,days,now);
          if(!kept.length) await storage.remove(key);
          else if(!Array.isArray(list)||kept.length!==list.length) await storage.set({[key]:kept});
          continue;
        }
        if(key.startsWith('relations:')||key.startsWith('partial:')){
          const kept=historyFrom(list,days,now);
          if(!kept.length) await storage.remove(key);
          else if(!Array.isArray(list)||kept.length!==list.length) await storage.set({[key]:kept});
          continue;
        }
        if(key.startsWith('checks:')){
          const kept=pruneCompactCheckReports(list,now);
          if(!kept.length) await storage.remove(key);
          else if(JSON.stringify(kept)!==JSON.stringify(list)) await storage.set({[key]:kept});
          continue;
        }
        if(key.startsWith('total:')||key.startsWith('trends:')){
          const at=(list as {at?:number}|null)?.at;
          if(typeof at!=='number'||!Number.isFinite(at)||now-at>=days*DAY||key.startsWith('trends:')&&at<new Date(now).setHours(0,0,0,0)) await storage.remove(key);
          continue;
        }
        if(!Array.isArray(list)) continue;
        let keep=list;
        if(key==='observations'||key.startsWith('posts:')){
          keep=list.filter(o=>typeof o?.sampledAt==='string'&&Date.parse(o.sampledAt)>=now-days*DAY);
        } else if(key.startsWith('people:')){
          const valid=list.filter(p=>typeof p?.handle==='string'&&Number.isFinite(p.discovered)
            &&(p.followed==null||Number.isFinite(p.followed)));
          keep=mergePeople(valid,[],now,days);
        }
        if(keep.length!==list.length) await storage.set({[key]:keep});
      }
      for(const [key,list] of Object.entries(data)){
        if(!key.startsWith('relations:')) continue;
        const account=key.slice('relations:'.length);
        if(summariesFrom(data['history:'+account],days,now).length) continue;
        const kept=historyFrom(list,days,now);
        if(!kept.length) continue;
        await storage.set({
          ['history:'+account]:kept.map((row,index)=>summaryFromSnapshot(row,kept[index+1])),
        });
      }
      return true;
    }
    if (command.type==='pause') {
      await storage.set({ paused:command.paused });
      return true;
    }
    const {account} = command;
    if (!/^[a-z0-9_]{1,15}$/.test(account)) throw Error('账号信息无效');
    const relations='relations:'+account;
    const partial='partial:'+account;
    const history='history:'+account;
    const mutual='mutual:'+account;
    const meta='meta:'+account;
    const timeline='timeline:'+account;
    const interactions='interactions:'+account;
    const checks='checks:'+account;
    if(command.type==='checkReport'){
      const state=await storage.get(['paused',checks]);
      if(state.paused || !await allowed(command)) return false;
      const incoming=validCompactCheckReport(command.report);
      if(!incoming) throw Error('检测报告无效');
      const existing=pruneCompactCheckReports(state[checks],clock());
      const merged=mergeCompactCheckReports([incoming],existing);
      if(!merged.length) await storage.remove(checks);
      else await storage.set({[checks]:merged});
      return true;
    }
    if(command.type==='partial'){
      const state=await storage.get(['paused',meta]);
      if(state.paused || !await allowed(command)) return false;
      const snapshot={at:clock(),followers:command.followers,following:command.following};
      if(!validSnapshot(snapshot)) throw Error('部分名单校验失败');
      const savedMeta=metaMap(state[meta]);
      const synced=syncMetaHandles(savedMeta,[...snapshot.followers,...snapshot.following]);
      await storage.set({
        [partial]:[snapshot],
        ...(synced?{[meta]:synced}:{}),
      });
      return true;
    }
    if(command.type==='relations'){
      const state=await storage.get([relations,history,'people:'+account,'paused','settings','total:'+account,mutual,meta,timeline]);
      const at=clock();
      const priorTotal=state['total:'+account] as {count?:number;approx?:boolean;at?:number}|undefined;
      const reportedFollowers=Number.isSafeInteger(command.reportedFollowers)&&command.reportedFollowers!>=0
        ? command.reportedFollowers! : priorTotal?.count;
      const reportedFollowing=Number.isSafeInteger(command.reportedFollowing)&&command.reportedFollowing!>=0
        ? command.reportedFollowing : undefined;
      const snapshot:Snapshot={
        at,followers:command.followers,following:command.following,
        ...(typeof reportedFollowers==='number'?{reportedFollowers}:{}),
        ...(typeof reportedFollowing==='number'?{reportedFollowing}:{}),
      };
      if(state.paused||!validSnapshot(snapshot)) throw Error('完整名单校验失败');
      if(!await allowed(command)) return false;
      const older=historyFrom(state[relations],retention(state.settings),snapshot.at);
      const prior=(state['people:'+account]??[]) as Person[];
      const priorBaseline=validMutualBaseline(state[mutual]);
      const migrated=legacyMutualIds(prior,snapshot);
      const olderMutual=older.flatMap(row=>mutualIdsFrom(row));
      const priorMutualIds=validMutualIds([
        ...(priorBaseline?.ids??[]),...olderMutual,...migrated,
      ]);
      const hadBaseline=!!older.length||!!priorBaseline||migrated.length>0||olderMutual.length>0;
      const items=command.people??[];
      if(!prior.length && !older.length) for(const p of items) p.read=true;
      const count=typeof reportedFollowers==='number'&&Number.isSafeInteger(reportedFollowers)&&reportedFollowers>=0
        ? reportedFollowers : snapshot.followers.length;
      const priorHistory=summariesFrom(state[history],retention(state.settings),snapshot.at,60);
      const backfill=older.length
        ? older.map((row,index)=>summaryFromSnapshot(row,older[index+1]))
        : [];
      const currentSummary=summaryFromSnapshot(snapshot,older[0],{
        ids:priorMutualIds,
        established:hadBaseline,
      });
      const classification=classifyRelations(snapshot,older[0],true,{
        ids:priorMutualIds,
        established:hadBaseline,
      });
      const priorTimeline=timelineFrom(state[timeline],retention(state.settings),snapshot.at,120);
      const nextTimeline=timelineFrom([
        timelineScanFrom(snapshot.at,classification,true),
        ...priorTimeline.filter(row=>row.at!==snapshot.at),
      ],retention(state.settings),snapshot.at,120);
      const mergedHistory=priorHistory.length
        ? [currentSummary,...priorHistory]
        : [currentSummary,...backfill];
      const nextHistory:ScanSummary[]=[];
      const seenAt=new Set<number>();
      for(const row of mergedHistory){
        if(seenAt.has(row.at)) continue;
        seenAt.add(row.at);
        nextHistory.push(row);
      }
      const savedMeta=metaMap(state[meta]);
      const syncedMeta=syncMetaHandles(savedMeta,[...snapshot.followers,...snapshot.following]);
      await storage.set({
        [partial]:[],
        [relations]:[snapshot,...older.slice(0,1).map(compactSnapshot)],
        [history]:nextHistory.slice(0,60),
        [timeline]:nextTimeline,
        ['total:'+account]:{count,approx:false,at:snapshot.at},
        [mutual]:{
          at:snapshot.at,
          ids:validMutualIds([...mutualIdsFrom(snapshot),...priorMutualIds]),
          established:hadBaseline,
        },
        ['people:'+account]:mergePeople(prior,items,snapshot.at,retention(state.settings)),
        ...(syncedMeta?{[meta]:syncedMeta}:{}),
      });
      return true;
    }
    if(command.type==='interactions'){
      const state=await storage.get(['paused',interactions]);
      if(state.paused || !await allowed(command)) return false;
      const prior=state[interactions] as {at?:number;events?:unknown;complete?:boolean;error?:string}|undefined;
      const kept=command.complete===true&&!command.error
        ?mergeInteractionEvents(command.events,[],clock(),INTERACTION_DAYS)
        :mergeInteractionEvents(prior?.events,command.events,clock(),INTERACTION_DAYS);
      const error=typeof command.error==='string'&&command.error
        ?command.error.slice(0,160):undefined;
      await storage.set({
        [interactions]:{
          at:command.complete===true||command.error?clock():(prior?.at||clock()),
          events:kept,
          complete:command.complete===true,
          ...(error?{error}:{}),
        },
      });
      return true;
    }
    const total='total:'+account;
    if(command.type==='total'||command.type==='trends'){
      const state=await storage.get(['paused']);
      if(state.paused || !await allowed(command)) return false;
      if(command.type==='trends'){
        if(command.items.length) await storage.set({['trends:'+account]:{items:command.items,at:clock()}});
      } else await storage.set({[total]:{count:command.count,approx:!!command.approx,at:clock()}});
      return true;
    }
    if(command.type==='meta'){
      if(!/^[a-z0-9_]{1,15}$/.test(command.handle) ||
         command.id!==undefined&&!/^[1-9]\d{0,19}$/.test(command.id))
        throw Error('账号信息无效');
      const state=await storage.get([meta,'people:'+account,'relations:'+account,'partial:'+account]);
      const people=(state['people:'+account]??[]) as Array<{id?:string;handle?:string}>;
      const current=[...(Array.isArray(state['relations:'+account])?state['relations:'+account] as Snapshot[]:[]).slice(0,1),
        ...(Array.isArray(state['partial:'+account])?state['partial:'+account] as Snapshot[]:[]).slice(0,1)]
        .sort((a,b)=>b.at-a.at);
      const resolved=command.id??current.flatMap(snapshot=>[...snapshot.followers,...snapshot.following])
        .find(row=>row.handle===command.handle)?.id??people.find(row=>row.handle===command.handle)?.id;
      const effectiveId=typeof resolved==='string'&&/^[1-9]\d{0,19}$/.test(resolved)?resolved:undefined;
      const saved=metaMap(state[meta]);
      if(effectiveId) syncMetaHandles(saved,[{id:effectiveId,handle:command.handle}]);
      let matchKey='';
      for(const [key,row] of Object.entries(saved)){
        if(effectiveId?row.id===effectiveId:!row.id&&row.handle===command.handle){
          matchKey=key;
          break;
        }
      }
      const existing=matchKey?saved[matchKey]:undefined;
      const row:RelationMeta={...(existing??{}),handle:command.handle,...(effectiveId?{id:effectiveId}:{})};
      const patch=command.patch??{};
      if(typeof patch.white==='boolean'){
        if(patch.white) row.white=true; else delete row.white;
      }
      if(typeof patch.ignored==='boolean'){
        if(patch.ignored) row.ignored=true; else delete row.ignored;
      }
      if(typeof patch.note==='string'){
        const note=patch.note.trim().slice(0,NOTE_LIMIT);
        if(note) row.note=note; else delete row.note;
      }
      const next={...saved};
      if(matchKey) delete next[matchKey];
      if(row.white===true||row.ignored===true||row.note){
        row.updatedAt=clock();
        const key=effectiveId?'id:'+effectiveId:matchKey||'h:'+command.handle;
        next[key]=row;
      }
      await storage.set({[meta]:next});
      return true;
    }
    const people = 'people:'+account;
    if (command.type==='people'||command.type==='read'||command.type==='mutual'||command.type==='follow'||command.type==='unfollow') {
      const relations='relations:'+account, partial='partial:'+account;
      const data=await storage.get([people,relations,partial,'paused','settings',mutual,meta]);
      const saved=(data[people]??[]) as Person[];
      if(command.type==='people' && data.paused) return false;
      if(command.type==='people' && command.initial && !saved.length)
        for(const p of command.items) p.read=true;
      const action=command.type==='mutual'||command.type==='follow'||command.type==='unfollow'?command:null;
      if(action && (data.paused || !await allowed(command))) return false;
      if(action){
        if(!/^[a-z0-9_]{1,15}$/.test(action.handle)) throw Error('账号信息无效');
        if(action.type==='follow'&&typeof action.mutual!=='boolean') throw Error('关注状态无效');
        if(action.id!==undefined&&!/^[1-9]\d{0,19}$/.test(action.id)) throw Error('用户编号无效');
      }
      const snapshotsOf=(key:string)=>Array.isArray(data[key])?(data[key] as Snapshot[]):[];
      const firstSnapshots=action?[relations,partial].flatMap(key=>snapshotsOf(key).slice(0,1)):[];
      const handle=action?.handle;
      const matchesTarget=(row:{id?:string;handle?:string})=>
        !!handle&&(row.handle===handle||!!action?.id&&row.id===action.id);
      const target=action?firstSnapshots.flatMap(snapshot=>[...(snapshot.followers??[]),...(snapshot.following??[])])
        .find(matchesTarget):undefined;
      const savedPerson=action?saved.find(matchesTarget):undefined;
      const targetId=action?.id??target?.id??savedPerson?.id;
      const followsMe=!!handle&&firstSnapshots.some(snapshot=>
        snapshot.followers?.some(row=>(!!targetId&&row.id===targetId)||row.handle===handle));
      const unfollowing=action?.type==='unfollow';
      const mutualNow=!!action&&!unfollowing&&(action.type==='mutual'||action.mutual||followsMe);
      let next:Person[];
      if(command.type==='people'){
        next=mergePeople(saved,command.items,clock(),retention(data.settings));
      } else if(command.type==='read'){
        next=saved.map(p=>command.handles.includes(p.handle)?{...p,read:true}:p);
      } else if(action&&unfollowing&&handle){
        next=saved.map(p=>matchesTarget(p)?{
          ...p,
          ...(targetId?{id:targetId}:{}),
          mutual:false,
        }:p);
      } else if(action&&handle) {
        const index=saved.findIndex(matchesTarget);
        if(index>=0){
          next=saved.map((p,i)=>i===index?{
            ...p,
            ...(targetId?{id:targetId}:{}),
            ...(target?.name?{name:target.name}:{}),
            ...(target?.avatar?{avatar:target.avatar}:{}),
            ...(target?.badge&&target.badge!=='unknown'?{badge:target.badge}:{}),
            mutual:mutualNow,
          }:p);
        } else if(target||targetId){
          next=[{
            ...(targetId?{id:targetId}:{}),handle,
            name:target?.name||savedPerson?.name||handle,
            ...(target?.avatar?{avatar:target.avatar}:{}),
            badge:target?.badge??savedPerson?.badge??'unknown',mutual:mutualNow,
            discovered:savedPerson?.discovered??clock(),
            followed:savedPerson?.followed??null,
            read:true,
          },...saved];
        } else next=saved;
      } else next=saved;
      const updates:Record<string,unknown>={};
      if(JSON.stringify(next)!==JSON.stringify(saved)) updates[people]=next;
      const savedMeta=metaMap(data[meta]);
      const syncedMeta=syncMetaHandles(savedMeta,next);
      if(syncedMeta) updates[meta]=syncedMeta;
      if(action&&handle) for(const key of [relations,partial]){
        const snapshots=snapshotsOf(key);
        if(!snapshots.length) continue;
        const current=snapshots[0] as Snapshot|undefined;
        if(!current||!Array.isArray(current.followers)||!Array.isArray(current.following)) continue;
        if(unfollowing){
          const removed=current.following.some(matchesTarget);
          const followers=current.followers.map(row=>
            matchesTarget(row)?{...row,mutual:false}:row);
          const following=current.following.filter(row=>!matchesTarget(row));
          const reportedFollowing=removed&&Number.isSafeInteger(current.reportedFollowing)
            ?Math.max(0,current.reportedFollowing!-1):current.reportedFollowing;
          if(JSON.stringify({followers,following,reportedFollowing})!==JSON.stringify({
            followers:current.followers,following:current.following,
            reportedFollowing:current.reportedFollowing,
          })) updates[key]=[{
            ...current,followers,following,
            ...(typeof reportedFollowing==='number'?{reportedFollowing}:{}),
          },...snapshots.slice(1)];
          continue;
        }
        const row=current.followers.find(matchesTarget) ??
          current.following.find(matchesTarget) ?? target ??
          (targetId?{id:targetId,handle,...(savedPerson?.name?{name:savedPerson.name}:{}),badge:savedPerson?.badge}:undefined);
        if(!row||!/^[1-9]\d{0,19}$/.test(row.id)) continue;
        const effective=action.type==='mutual'||action.mutual||
          current.followers.some(matchesTarget);
        const matches=(item:Snapshot['following'][number])=>matchesTarget(item);
        const mark=(rows:Snapshot['followers'])=>rows.map(row=>
          matches(row)?{...row,mutual:effective}:row);
        let followers=mark(current.followers);
        let addedFollower=false;
        if(effective&&!followers.some(matches)&&followers.length<listLimit){
          followers=[...followers,{...row,mutual:true}];
          addedFollower=true;
        }
        let following=mark(current.following);
        let added=false;
        // Keep stored snapshots within the supported list limit. At 5000
        // entries the next scan reconciles the new follow instead of
        // invalidating the last complete snapshot.
        if(following.length<listLimit&&!following.some(matches)){
          following=[...following,{...row,mutual:effective}];
          added=true;
        }
        const reportedFollowing=added&&Number.isSafeInteger(current.reportedFollowing)
          ?current.reportedFollowing!+1:current.reportedFollowing;
        const reportedFollowers=addedFollower&&Number.isSafeInteger(current.reportedFollowers)
          ?current.reportedFollowers!+1:current.reportedFollowers;
        if(JSON.stringify({followers,following,reportedFollowing,reportedFollowers})!==JSON.stringify({
          followers:current.followers,following:current.following,
          reportedFollowing:current.reportedFollowing,reportedFollowers:current.reportedFollowers,
        })) updates[key]=[{
          ...current,followers,following,
          ...(typeof reportedFollowing==='number'?{reportedFollowing}:{}),
          ...(typeof reportedFollowers==='number'?{reportedFollowers}:{}),
        },...snapshots.slice(1)];
      }
      if(mutualNow&&targetId){
        const baseline=validMutualBaseline(data[mutual]);
        updates[mutual]={
          at:baseline?.at||clock(),
          ids:validMutualIds([targetId,...(baseline?.ids??[])]),
          established:true,
        };
      }
      if(command.type==='people' && !await allowed(command)) return false;
      if(Object.keys(updates).length) await storage.set(updates);
      return true;
    }
    if(command.type==='sample' && command.people?.length &&
       !await commit({type:'people',account,items:command.people,...(command.guard?{guard:command.guard}:{})}))
      return false;
    const key = 'posts:' + account;
    const state = await storage.get([key, 'paused','settings']);
    if (command.type==='clear') {
      if (state.paused!==true) throw Error('请先暂停采集');
      await storage.remove(relations);
      await storage.remove(partial);
      await storage.remove(history);
      await storage.remove(mutual);
      await storage.remove(meta);
      await storage.remove(timeline);
      await storage.remove(interactions);
      await storage.remove(checks);
      await storage.remove('trends:'+account);
      await storage.remove(total);
      await storage.remove(key);
      await storage.remove(people);
      return true;
    }
    if (state.paused || !await allowed(command)) return false;
    const {items,fans,sampledAt} = command;
    const now = clock();
    const saved = (state[key] ?? []) as Observation[];
    const list = saved.filter(o => Date.parse(o.sampledAt) >= now - (retention(state.settings)) * DAY);
    const latest = new Map(today(list, now,'loaded').map(o => [o.postId, o]));
    const latestAny = new Map<string, Observation>();
    for (const o of list) {
      const prior = latestAny.get(o.postId);
      if (!prior || (prior.updatedAt ?? prior.sampledAt) <= (o.updatedAt ?? o.sampledAt)) {
        latestAny.set(o.postId, o);
      }
    }
    const counts = new Map<string,Observation>();
    for (const o of latest.values()) if (o.followers !== null) counts.set(o.authorId,o);
    let changed = list.length !== saved.length;
    for (const o of items) {
      const prev = latest.get(o.postId);
      if (prev && (prev.updatedAt ?? prev.sampledAt) > o.sampledAt) {
        if (sameObservationAuthor(prev, o)) {
          if (prev.authorId === prev.username.toLowerCase() &&
              o.authorId !== o.username.toLowerCase() &&
              o.authorId !== prev.authorId) {
            prev.authorId = o.authorId;
            changed = true;
          }
          if (upgradeTweetContent(prev, o)) changed = true;
        }
        continue;
      }
      const prior = prev ?? latestAny.get(o.postId);
      const sameAuthor = !!prior && sameObservationAuthor(prior, o);
      if (sameAuthor) {
        if (prior.authorId !== o.authorId &&
            o.authorId === o.username.toLowerCase() &&
            prior.authorId !== prior.username.toLowerCase()) {
          o.authorId = prior.authorId;
        }
        carryTweetContent(prior, o);
      }
      else if (!o.parentId && prior?.parentId) o.parentId = prior.parentId;
      if (!o.avatar && prior?.authorId===o.authorId && prior.avatar) o.avatar=prior.avatar;
      // Keep the author count from this response. Only fall back to the last
      // known count when this response did not include one.
      const author = counts.get(o.authorId);
      if (o.followers !== null) {
        o.followersAt = sampledAt;
      } else if (sameAuthor && prior.followers !== null) {
        o.followers = prior.followers;
        if (prior.followersAt) o.followersAt = prior.followersAt;
      } else if (author && author.followers !== null) {
        o.followers = author.followers;
        if (author.followersAt) o.followersAt = author.followersAt;
      } else {
        o.followers = null;
      }
      if (o.followers !== null) counts.set(o.authorId, o);
      o.reach=reach(o);
      if (prev && prev.views === o.views) {
        const levels=reach(prev);
        const level=o.reach[o.source]!;
        const promoted=(levels[o.source]??0)<level;
        o.reach={...levels,[o.source]:Math.max(level,levels[o.source]??0)};
        const contentChanged =
          prev.excerpt !== o.excerpt ||
          prev.text !== o.text ||
          prev.textKind !== o.textKind ||
          prev.language !== o.language ||
          prev.hasMedia !== o.hasMedia ||
          prev.quoteId !== o.quoteId ||
          prev.isReply !== o.isReply ||
          prev.isQuote !== o.isQuote ||
          prev.isRepost !== o.isRepost ||
          prev.followers !== o.followers ||
          prev.followersAt !== o.followersAt ||
          JSON.stringify(prev.links ?? []) !== JSON.stringify(o.links ?? []) ||
          JSON.stringify(prev.mediaAlt ?? []) !== JSON.stringify(o.mediaAlt ?? []);
        if (!promoted && prev.source === o.source && prev.parentId===o.parentId && prev.likes === o.likes && prev.replies === o.replies && prev.retweets === o.retweets &&
            prev.verifiedType === o.verifiedType && prev.username === o.username && prev.authorId === o.authorId && prev.avatar === o.avatar && !contentChanged) continue;
        if (!o.avatar) delete prev.avatar;
        // 互动变化不能重置上一次浏览量变化的时间。
        Object.assign(prev, o, { sampledAt: prev.sampledAt, seenAt: prev.seenAt??o.seenAt, updatedAt: o.sampledAt });
        if (prev.textKind === 'unavailable') {
          delete prev.text;
          delete prev.excerpt;
        }
      } else {
        list.push(o);
        latest.set(o.postId,o);
      }
      changed = true;
    }
    for (const o of latest.values()) {
      if (Object.hasOwn(fans,o.authorId) && (!o.followersAt || sampledAt >= o.followersAt) && o.followers !== fans[o.authorId]) {
        o.followers = fans[o.authorId]!;
        o.followersAt = sampledAt;
        changed = true;
      }
    }
    if (changed) {
      list.sort((a,b)=>a.sampledAt.localeCompare(b.sampledAt));
      await storage.set({ [key]: list });
    }
    return true;
  }
  const enqueue = <T>(task:()=>Promise<T>):Promise<T> => {
    const job = tail.then(task);
    tail = job.catch(()=>{}); // 原始 job 交给调用方报告，后续写入仍可继续。
    return job;
  };
  const writer = ((batch: Command) => enqueue(()=>commit(batch))) as
    ((batch: Command) => Promise<boolean>) & {
      exclusive<T>(task:()=>Promise<T>):Promise<T>;
    };
  writer.exclusive = task => enqueue(task);
  return writer;
}
