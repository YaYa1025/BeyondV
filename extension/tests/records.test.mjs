import test from 'node:test';
import assert from 'node:assert/strict';
import {scoreAll,enrich,rank} from '../lib/metrics.ts';
import {domObservation} from '../lib/parse.ts';

const time = new Date(2026, 11, 17, 12).getTime();
const iso = ms => new Date(time+ms).toISOString();
const post = (id='1',ms=0,views=100) => ({
  ...domObservation({postId:id,username:'writer',createdAt:iso(-3600000),verified:true,
    views,likes:2,replies:1,retweets:0},'following',iso(ms)),seenAt:iso(ms)
});

test('相同浏览量的帖子只沿用同一作者的头像',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={};
  const write=createWriter({get:async()=>structuredClone(db),set:async data=>Object.assign(db,data)},()=>time+60000);
  const send=row=>write({type:'sample',account:'alice',items:[row],sampledAt:row.sampledAt,fans:{}});
  const avatar='https://pbs.twimg.com/profile_images/1/a.jpg';
  await send({...post(),avatar});
  await send(post('1',1000));
  assert.equal(db['posts:alice'][0].avatar,avatar);
  await send({...post('1',2000),username:'other',authorId:'other'});
  assert.equal(db['posts:alice'][0].avatar,undefined);
});
test('无倍数时统一降级，低粉专属模式不虚构',()=>{
  const rows=enrich([post()],time);
  for(const mode of ['early','validated']) assert.equal(rank(scoreAll(rows,mode),'potential').length,1);
  assert.equal(rank(scoreAll(rows,'lowFan'),'potential').length,0);
  assert.equal(rank(rows,'multiplier').length,0);
});
test('过时增长退出，发帖时长随时间走',()=>{
  const rows=enrich([post(),post('1',60000,200)],time+7200000);
  assert.equal(rows[0].hasGrowth,false);
  assert.equal(rows[0].s.ageHours,3);
});
test('按账号串行写入，并发、互动变化、悬停零粉、跨天、暂停',async()=>{
  const {createWriter,today}=await import('../lib/records.ts');
  const db={observations:[post('legacy')]};
  const write=createWriter({get:async()=>structuredClone(db),set:async obj=>Object.assign(db,structuredClone(obj))},()=>time+60000);
  const send=(account,items,fans={})=>write({type:'sample',sampledAt:iso(0),account,items,fans});
  await Promise.all([send('alice',[post()]),send('alice',[post('2')]),send('bob',[post()])]);
  await send('alice',[{...post('1',3000),likes:8}],{writer:0});
  assert.equal(db['posts:alice'].length,2);
  assert.equal(db['posts:alice'].find(o=>o.postId==='1').likes,8);
  assert.ok(db['posts:alice'].every(o=>o.followers===0));
  assert.equal(db['posts:bob'][0].likes,2);
  assert.equal(db.observations.length,1);
  assert.equal(today([post(),post('3',-86400000),{...post('4'),seenAt:null}],time).length,1);
  db.paused=true;
  await send('alice',[post('3')]);
  assert.equal(db['posts:alice'].length,2);
});

test('迟到的互动不覆盖新读数，切换来源保留有效增长',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={};
  const write=createWriter({get:async()=>structuredClone(db),set:async obj=>Object.assign(db,structuredClone(obj))},()=>time+300000);
  const send=item=>write({type:'sample',sampledAt:iso(0),account:'alice',items:[item],fans:{}});
  await send(post());
  await send(post('1',60000,150));
  await send({...post('1',180000,150),likes:8});
  await send({...post('1',120000,150),likes:5});
  assert.equal(db['posts:alice'].at(-1).likes,8);
  await send({...post('1',240000,150),source:'detail',likes:8});
  const [r]=enrich(db['posts:alice'],time+300000);
  assert.equal(r.speed,3000);
  assert.equal(r.post.source,'detail');
});
test('路径精确分段，未知页面不冒充主页',async()=>{
  const {sourceFromUrl}=await import('../lib/parse.ts');
  assert.equal(sourceFromUrl('https://x.com/searcher/status/123'),'detail');
  assert.equal(sourceFromUrl('https://x.com/explore'),'other');
});

test('悬停补粉不会阻止排队的互动更新，暂停和清理与写入串行',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={};
  const write=createWriter({get:async()=>structuredClone(db),set:async obj=>Object.assign(db,structuredClone(obj)),remove:async key=>delete db[key]},()=>time+9000);
  const send=(items,fans={})=>write({type:'sample',sampledAt:iso(0),account:'alice',items,fans});
  await send([post()],{writer:100});
  await send([{...post('1',1000),likes:10}]);
  assert.equal(db['posts:alice'][0].likes,10);
  await assert.rejects(write({type:'clear',account:'alice'}));
  await Promise.all([send([post('2')]),write({type:'pause',paused:true}),write({type:'clear',account:'alice'}),send([post('3')])]);
  assert.equal(db['posts:alice'],undefined);
});

test('预加载、可见与深度浏览按来源去重，不伪造增长',async()=>{
  const {createWriter,today}=await import('../lib/records.ts');
  const db={};
  const write=createWriter({get:async()=>structuredClone(db),set:async obj=>Object.assign(db,obj)},()=>time+9000);
  const send=item=>write({type:'sample',sampledAt:item.sampledAt,account:'alice',items:[item],fans:{}});
  await send({...post(),seenAt:null});
  const list=()=>db['posts:alice'];
  assert.equal(today(list(),time+9000).length,0);
  await send(post('1',1000));
  await send({...post('1',3000),deep:true});
  await send({...post('1',4000),source:'detail'});
  assert.equal(list().length,1);
  assert.equal(today(list(),time+9000,'deep','following').length,1);
  assert.equal(today(list(),time+9000,'deep','detail').length,0);
  assert.equal(today(list(),time+9000,'visible','detail').length,1);
});

test('保留期内超过三千条不静默截断，缩短期限清理所有账号',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={'posts:bob':[post('old',-2*86400000)],'people:bob':[{handle:'old',discovered:time-2*86400000}]};
  const write=createWriter({get:async()=>structuredClone(db),set:async obj=>Object.assign(db,obj)},()=>time);
  await write({type:'sample',sampledAt:iso(0),account:'alice',items:Array.from({length:3001},(_,i)=>post(String(i))),fans:{}});
  assert.equal(db['posts:alice'].length,3001);
  db.settings={days:1};
  await write({type:'prune'});
  assert.deepEqual(db['posts:bob'],[]);
  assert.deepEqual(db['people:bob'],[]);
});

test('今日加载 100、看见 60、连续停留 20，跨日重置',async()=>{
  const {today}=await import('../lib/records.ts');
  const list=Array.from({length:100},(_,i)=>({...post(String(i)),seenAt:i<60?iso(0):null,deep:i<20}));
  assert.deepEqual(['loaded','visible','deep'].map(d=>today(list,time,d).length),[100,60,20]);
  assert.equal(today(list,time+86400000,'loaded').length,0);
});
test('组合筛选严格处理粉丝和倍数边界，缺失不命中',async()=>{
  const {matches,preferences}=await import('../lib/preferences.ts');
  const s=preferences({quick:'custom',filter:{badge:'none',fans:5000,views:10000,hours:1,ratio:20,rate:0.01}});
  const check=(followers,views=10001)=>matches(enrich([{...post('1',0,views),followers,verifiedType:'none'}],time)[0],s);
  assert.equal(check(500),true);
  assert.equal(check(500,10000),false);
  assert.equal(check(5000,110000),false);
  assert.equal(check(null),false);
});
test('自定义权重按正值归一，缺失全部有效维度时不显示零分',()=>{
  const rows=enrich([post(),post('2',0,200)],time);
  assert.deepEqual(scoreAll(rows,'early',{speed:80,engagement:0}).map(r=>r.score),[0,100]);
  assert.deepEqual(scoreAll(rows,'early',{multiplier:80}).map(r=>r.score),[null,null]);
});
