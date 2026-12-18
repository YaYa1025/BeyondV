import { mergePeople, type Person } from './followers.ts';
import type { Observation } from './metrics';

type Command = {type:'total';account:string;count:number;approx:boolean} | {type:'mutual';account:string;handle:string} | {type:'prune'} | {type:'people';account:string;items:Person[];initial?:boolean} | {type:'read';account:string;handles:string[]} | Batch | { type:'pause'; paused:boolean } | { type:'clear'; account:string };
interface Batch {
  type: 'sample';
  sampledAt: string;
  account: string;
  items: Observation[];
  people?:Person[];
  fans: Record<string, number>;
}
const DAY = 86400000;
export type Depth='loaded'|'visible'|'deep';
function reach(o:Observation) {
  return o.reach ?? {[o.source]:o.deep?3:o.seenAt?2:1};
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
  let tail = Promise.resolve();
  async function commit(command: Command) {
    if(command.type==='prune'){
      const data=await storage.get(null);
      const days=(data.settings as {days?:number})?.days??90;
      const now=clock();
      for(const [key,list] of Object.entries(data)){
        if(key.startsWith('total:') && now-(list as {at:number}).at>=days*DAY) await storage.remove(key);
        if(!Array.isArray(list)) continue;
        const keep=key.startsWith('posts:')?list.filter(o=>Date.parse(o.sampledAt)>=now-days*DAY):
          key.startsWith('people:')?mergePeople(list,[],now,days):list;
        if(keep.length!==list.length) await storage.set({[key]:keep});
      }
      return;
    }
    if (command.type==='pause') return storage.set({ paused:command.paused });
    const {account} = command;
    if (!/^[a-z0-9_]{1,15}$/.test(account)) throw Error('账号信息无效');
    const total='total:'+account;
    if(command.type==='total'){
      const state=await storage.get(['paused','autoFollowers']);
      if(!state.paused && state.autoFollowers!==false)
        await storage.set({[total]:{count:command.count,approx:!!command.approx,at:clock()}});
      return;
    }
    const people = 'people:'+account;
    if (command.type==='people'||command.type==='read'||command.type==='mutual') {
      const data=await storage.get([people,'paused','settings']);
      const saved=(data[people]??[]) as Person[];
      if(command.type==='people' && data.paused) return;
      if(command.type==='people' && command.initial && !saved.length)
        for(const p of command.items) p.read=true;
      const next=command.type==='people' ? mergePeople(saved,command.items,clock(),(data.settings as {days?:number})?.days)
        : command.type==='mutual'?saved.map(p=>p.handle===command.handle?{...p,mutual:true}:p)
        : saved.map(p=>command.handles.includes(p.handle)?{...p,read:true}:p);
      if(JSON.stringify(next)!==JSON.stringify(saved)) await storage.set({[people]:next});
      return;
    }
    if(command.type==='sample' && command.people?.length)
      await commit({type:'people',account,items:command.people});
    const key = 'posts:' + account;
    const state = await storage.get([key, 'paused','settings']);
    if (command.type==='clear') {
      if (!state.paused) throw Error('请先暂停采集');
      await storage.remove(total);
      await storage.remove(key);
      return storage.remove(people);
    }
    if (state.paused) return;
    const {items,fans,sampledAt} = command;
    const now = clock();
    const saved = (state[key] ?? []) as Observation[];
    const list = saved.filter(o => Date.parse(o.sampledAt) >= now - ((state.settings as {days?:number})?.days??90) * DAY);
    const latest = new Map(today(list, now,'loaded').map(o => [o.postId, o]));
    const counts = new Map<string,Observation>();
    for (const o of latest.values()) if (o.followers !== null) counts.set(o.authorId,o);
    let changed = list.length !== saved.length;
    for (const o of items) {
      const prev = latest.get(o.postId);
      if (prev && (prev.updatedAt ?? prev.sampledAt) > o.sampledAt) continue;
      const author = counts.get(o.authorId);
      if (!o.parentId && prev?.parentId) o.parentId=prev.parentId;
      if (!o.avatar && prev?.authorId===o.authorId && prev.avatar) o.avatar=prev.avatar;
      o.followers = author?.followers ?? null;
      if (author?.followersAt) o.followersAt = author.followersAt;
      o.reach=reach(o);
      if (prev && prev.views === o.views) {
        const levels=reach(prev);
        const level=o.reach[o.source]!;
        const promoted=(levels[o.source]??0)<level;
        o.reach={...levels,[o.source]:Math.max(level,levels[o.source]??0)};
        if (!promoted && prev.source === o.source && prev.parentId===o.parentId && prev.likes === o.likes && prev.replies === o.replies && prev.retweets === o.retweets &&
            prev.verifiedType === o.verifiedType && prev.username === o.username && prev.authorId === o.authorId && prev.avatar === o.avatar) continue;
        if (!o.avatar) delete prev.avatar;
        // 互动变化不能重置上一次浏览量变化的时间。
        Object.assign(prev, o, { sampledAt: prev.sampledAt, seenAt: prev.seenAt??o.seenAt, updatedAt: o.sampledAt });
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
  }
  return (batch: Command) => {
    const job = tail.then(()=>commit(batch));
    tail = job.catch(()=>{}); // 原始 job 交给调用方报告，后续写入仍可继续。
    return job;
  };
}
