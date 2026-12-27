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

test('全文记录保留完整正文，后续页面摘要不能覆盖',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={};
  const write=createWriter({get:async()=>structuredClone(db),set:async data=>Object.assign(db,structuredClone(data))},()=>time+60000);
  const send=item=>write({type:'sample',account:'alice',items:[item],sampledAt:item.sampledAt,fans:{}});
  const full='完整正文'.repeat(200);
  await send({...post('1',0,100),text:'页面摘要',textKind:'excerpt',excerpt:'页面摘要'});
  await send({...post('1',1000,100),text:full,textKind:'full',excerpt:full.slice(0,180)});
  assert.equal(db['posts:alice'].length,1);
  assert.equal(db['posts:alice'][0].text,full);
  assert.equal(db['posts:alice'][0].textKind,'full');
  assert.equal(db['posts:alice'][0].excerpt,full.slice(0,180));

  await send({...post('1',2000,100),text:'新的页面摘要',textKind:'excerpt',excerpt:'新的页面摘要'});
  assert.equal(db['posts:alice'].length,1);
  assert.equal(db['posts:alice'][0].text,full);
  assert.equal(db['posts:alice'][0].textKind,'full');

  await send({...post('1',3000,180),text:'新的页面摘要',textKind:'excerpt',excerpt:'新的页面摘要'});
  assert.equal(db['posts:alice'].length,2);
  assert.equal(db['posts:alice'].at(-1).views,180);
  assert.equal(db['posts:alice'].at(-1).text,full);
  assert.equal(db['posts:alice'].at(-1).textKind,'full');
});

test('旧版仅摘要记录遇到无正文样本时仍保持合法可导出',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const {exportBeyondVBackup}=await import('../lib/backup.ts');
  const db={};
  const write=createWriter({get:async()=>structuredClone(db),set:async data=>Object.assign(db,structuredClone(data))},()=>time+60000);
  const send=item=>write({type:'sample',account:'alice',items:[item],sampledAt:item.sampledAt,fans:{}});
  const legacy=post('1',0,100);
  delete legacy.textKind;
  await send({...legacy,excerpt:'旧版摘要'});
  await send({...post('1',1000,150),textKind:'unavailable'});
  const row=db['posts:alice'].at(-1);
  assert.equal(row.excerpt,'旧版摘要');
  assert.equal(row.text,'旧版摘要');
  assert.equal(row.textKind,'excerpt');
  assert.doesNotThrow(()=>exportBeyondVBackup(db,time+60000));
});

test('DOM 摘要缺少数字作者编号时不能覆盖 API 全文和粉丝数',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={};
  const write=createWriter({get:async()=>structuredClone(db),set:async data=>Object.assign(db,structuredClone(data))},()=>time+60000);
  const send=item=>write({type:'sample',account:'alice',items:[item],sampledAt:item.sampledAt,fans:{}});
  const full='API 完整正文'.repeat(150);
  await send({...post('1',0,100),authorId:'2001',followers:42,text:full,textKind:'full',excerpt:full.slice(0,180)});
  await send({...post('1',1000,100),authorId:'writer',username:'writer',followers:null,
    text:'页面摘要',textKind:'excerpt',excerpt:'页面摘要'});
  assert.equal(db['posts:alice'].length,1);
  assert.equal(db['posts:alice'][0].authorId,'2001');
  assert.equal(db['posts:alice'][0].followers,42);
  assert.equal(db['posts:alice'][0].text,full);
  assert.equal(db['posts:alice'][0].textKind,'full');
});

test('跨天保留已取得的全文，旧摘要升级为全文时触发更新',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={};
  let clock=time+60000;
  const write=createWriter({get:async()=>structuredClone(db),set:async data=>Object.assign(db,structuredClone(data))},()=>clock);
  const send=(item,sampledAt)=>write({type:'sample',account:'alice',items:[{...item,sampledAt,seenAt:sampledAt}],sampledAt,fans:{}});
  const full='跨天全文'.repeat(120);
  await send({...post('1',0,100),text:full,textKind:'full',excerpt:full.slice(0,180)},iso(0));
  clock=time+86400000+60000;
  const nextDay=new Date(time+86400000).toISOString();
  await send({...post('1',0,200),text:'次日的页面摘要',textKind:'excerpt',excerpt:'次日的页面摘要'},nextDay);
  assert.equal(db['posts:alice'].length,2);
  assert.equal(db['posts:alice'].at(-1).text,full);
  assert.equal(db['posts:alice'].at(-1).textKind,'full');

  await send({...post('2',0,300),text:'旧摘要',textKind:'excerpt',excerpt:'旧摘要'},nextDay);
  await send({...post('2',1000,300),text:'升级后的全文'.repeat(80),textKind:'full',excerpt:'升级后的全文'},new Date(time+86400000+1000).toISOString());
  assert.equal(db['posts:alice'].at(-1).textKind,'full');
  assert.equal(db['posts:alice'].at(-1).text,'升级后的全文'.repeat(80));
});
test('同日 DOM 样本缺少粉丝数时保留已有作者粉丝数',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={};
  const write=createWriter({get:async()=>structuredClone(db),set:async data=>Object.assign(db,structuredClone(data))},()=>time+60000);
  const send=item=>write({type:'sample',account:'alice',items:[item],sampledAt:item.sampledAt,fans:{}});
  await send({...post('1',0,100),authorId:'2001',followers:42});
  await send({...post('1',1000,150),followers:null});
  assert.equal(db['posts:alice'].length,2);
  assert.equal(db['posts:alice'].at(-1).views,150);
  assert.equal(db['posts:alice'].at(-1).followers,42);

  await send({...post('1',1000,150),likes:9,followers:null});
  assert.equal(db['posts:alice'].length,2);
  assert.equal(db['posts:alice'].at(-1).likes,9);
  assert.equal(db['posts:alice'].at(-1).followers,42);

  await send({...post('1',2000,150),likes:9,followers:null});
  assert.equal(db['posts:alice'].length,2);
  assert.equal(db['posts:alice'].at(-1).likes,9);
  assert.equal(db['posts:alice'].at(-1).followers,42);
});
test('相同浏览量下更新的作者粉丝数仍会写入',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={};
  const write=createWriter({get:async()=>structuredClone(db),set:async data=>Object.assign(db,structuredClone(data))},()=>time+60000);
  const send=item=>write({type:'sample',account:'alice',items:[item],sampledAt:item.sampledAt,fans:{}});
  await send({...post('1',0,100),authorId:'2001',followers:42});
  await send({...post('1',1000,100),authorId:'2001',followers:50});
  assert.equal(db['posts:alice'].length,1);
  assert.equal(db['posts:alice'][0].followers,50);
  assert.equal(db['posts:alice'][0].followersAt,iso(1000));
});
test('跨天首条 DOM 样本继承已有作者粉丝数',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={};
  let clock=time+60000;
  const write=createWriter({get:async()=>structuredClone(db),set:async data=>Object.assign(db,structuredClone(data))},()=>clock);
  const send=(item,sampledAt)=>write({type:'sample',account:'alice',items:[{...item,sampledAt,seenAt:sampledAt}],sampledAt,fans:{}});
  await send({...post('1',0,100),authorId:'2001',followers:42},iso(0));
  clock=time+86400000+60000;
  const nextDay=new Date(time+86400000).toISOString();
  await send({...post('1',0,200),followers:null},nextDay);
  assert.equal(db['posts:alice'].length,2);
  assert.equal(db['posts:alice'].at(-1).followers,42);
  assert.equal(db['posts:alice'].at(-1).followersAt,iso(0));
});
test('较晚 DOM 摘要后到达的较早 API 全文会升级记录',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={};
  const write=createWriter({get:async()=>structuredClone(db),set:async data=>Object.assign(db,structuredClone(data))},()=>time+60000);
  const send=item=>write({type:'sample',account:'alice',items:[item],sampledAt:item.sampledAt,fans:{}});
  await send({...post('1',1000,100),authorId:'writer',followers:null,text:'页面摘要',textKind:'excerpt',excerpt:'页面摘要'});
  const full='较早接口到达的完整正文'.repeat(120);
  await send({...post('1',0,100),authorId:'2001',followers:42,text:full,textKind:'full',excerpt:full.slice(0,180)});
  assert.equal(db['posts:alice'].length,1);
  assert.equal(db['posts:alice'][0].authorId,'2001');
  assert.equal(db['posts:alice'][0].followers,42);
  assert.equal(db['posts:alice'][0].text,full);
  assert.equal(db['posts:alice'][0].textKind,'full');
  assert.equal(db['posts:alice'][0].sampledAt,iso(1000));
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

test('暂停、切号或排队期间操作失效时，关系结果不会写入本地',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={settings:{days:365},paused:false};
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>time);
  const fan={id:'1',handle:'fan',name:'Fan',badge:'none'};
  const owner={id:'2',handle:'owner',name:'Owner',badge:'blue'};
  await write({
    type:'relations',account:'alice',
    followers:[fan,owner],following:[owner],reportedFollowers:2,reportedFollowing:1,
  });
  const before=structuredClone(db);
  let allowed=false;
  const blocked=await write({
    type:'relations',account:'alice',
    followers:[fan,{...owner,name:'Stale'}],following:[owner],
    guard:async()=>allowed,
  });
  assert.equal(blocked,false);
  assert.deepEqual(db,before);

  allowed=true;
  const saved=await write({
    type:'mutual',account:'alice',handle:'fan',id:'1',guard:async()=>allowed,
  });
  assert.equal(saved,true);
  assert.ok(db['relations:alice'][0].following.some(row=>row.handle==='fan'));

  db.paused=true;
  const paused=await write({
    type:'unfollow',account:'alice',handle:'fan',id:'1',guard:async()=>true,
  });
  assert.equal(paused,false);
  assert.ok(db['relations:alice'][0].following.some(row=>row.handle==='fan'));
});

test('静默取关同时清理完整与部分快照、关系标记和关注总数',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const target={id:'4',handle:'bad',name:'Bad',badge:'none',mutual:false,zero:true};
  const stay={id:'2',handle:'stay',name:'Stay',badge:'blue',mutual:true};
  const snapshot={
    at:time,reportedFollowers:2,reportedFollowing:2,
    followers:[stay],following:[stay,target],
  };
  const db={
    settings:{days:365},paused:false,
    'people:alice':[
      {id:'2',handle:'stay',name:'Stay',badge:'blue',mutual:true,discovered:time},
      {id:'4',handle:'bad',name:'Bad',badge:'none',mutual:false,discovered:time},
    ],
    'relations:alice':[snapshot,{...snapshot,at:time-1000}],
    'partial:alice':[{...snapshot,at:time+1000}],
    'mutual:alice':{at:time-1000,ids:['2','4'],established:true},
  };
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>time+2000);
  let allowed=false;
  assert.equal(await write({
    type:'unfollow',account:'alice',handle:'bad',id:'4',guard:async()=>allowed,
  }),false);
  assert.deepEqual(db['relations:alice'][0],snapshot);

  allowed=true;
  assert.equal(await write({
    type:'unfollow',account:'alice',handle:'bad',id:'4',guard:async()=>allowed,
  }),true);
  for(const key of ['relations:alice','partial:alice']){
    const current=db[key][0];
    assert.deepEqual(current.following.map(row=>row.handle),['stay']);
    assert.equal(current.reportedFollowing,1);
    assert.equal(current.followers.find(row=>row.id==='2').mutual,true);
  }
  assert.equal(db['people:alice'].find(row=>row.id==='4').mutual,false);
  assert.deepEqual(db['mutual:alice'].ids,['2','4']);

  db.paused=true;
  const before=structuredClone(db);
  assert.equal(await write({
    type:'unfollow',account:'alice',handle:'stay',id:'2',guard:async()=>true,
  }),false);
  assert.deepEqual(db,before);
});

test('互动记录按账号隔离，失败保留旧事件，成功空结果明确标记', async()=>{
  const {createWriter}=await import('../lib/records.ts');
  let now=Date.parse('2026-12-21T00:00:00Z');
  const db={settings:{days:365}};
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>now);
  const row={
    tweetId:'7001',kind:'reply',direction:'inbound',createdAt:now-60_000,
    authorId:'2',authorHandle:'bob',authorName:'Bob',targetId:'1',targetHandle:'me',
  };
  await write({type:'interactions',account:'alice',events:[row],complete:true});
  assert.equal(db['interactions:alice'].events.length,1);
  assert.equal(db['interactions:alice'].complete,true);

  await write({type:'interactions',account:'bob',events:[],complete:true});
  assert.deepEqual(db['interactions:bob'].events,[]);
  assert.equal(db['interactions:bob'].complete,true);

  await write({type:'interactions',account:'alice',events:[],complete:true});
  assert.deepEqual(db['interactions:alice'].events,[]);
  assert.equal(db['interactions:alice'].complete,true);

  await write({type:'interactions',account:'alice',events:[row],complete:true});
  assert.equal(db['interactions:alice'].events.length,1);

  await write({type:'interactions',account:'alice',events:[],error:'读取中断',complete:false});
  assert.equal(db['interactions:alice'].events.length,1);
  assert.equal(db['interactions:alice'].error,'读取中断');
  assert.equal(db['interactions:alice'].complete,false);

  db.paused=true;
  const before=structuredClone(db);
  assert.equal(await write({type:'interactions',account:'alice',events:[],complete:true}),false);
  assert.deepEqual(db,before);
  db.paused=false;

  now+=31*86_400_000;
  await write({type:'prune'});
  assert.equal(db['interactions:alice'],undefined);
  assert.equal(db['interactions:bob'],undefined);
});

test('独占任务与普通写入共用同一队列，后续写入读取导入后的状态', async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const order=[];
  const db={};
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>{
      order.push('set:'+Object.keys(data)[0]);
      Object.assign(db,structuredClone(data));
    },
    remove:async key=>delete db[key],
  },()=>time);

  const first=write({type:'pause',paused:true});
  const exclusive=write.exclusive(async()=>{
    order.push('exclusive:start');
    await gate;
    db.imported=true;
    order.push('exclusive:end');
    return 'imported';
  });
  const second=write({type:'pause',paused:false});
  release();

  assert.equal(await first,true);
  assert.equal(await exclusive,'imported');
  assert.equal(await second,true);
  assert.deepEqual(order,[
    'set:paused',
    'exclusive:start',
    'exclusive:end',
    'set:paused',
  ]);
  assert.equal(db.imported,true);
  assert.equal(db.paused,false);
});

test('检测报告按账号合并，暂停和守卫失败时不写入，清理覆盖全部报告',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const db={settings:{days:365},paused:false};
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>{delete db[key];},
  },()=>time+60000);
  const report=(id,at)=> ({
    id,at:new Date(at).toISOString(),path:'link',rulesVersion:'bv-post-rules-1',
    postId:'9001',authorHandle:'writer',postUrl:'https://x.com/writer/status/9001',
    summary:'本次已检查范围内未发现明显风险',scopeLabel:'全文',
    counts:{high:0,medium:0,low:0,info:0},categories:[],
    officialStatus:'none',exposureStatus:'insufficient',complete:true,
  });
  const first=report('link:9001:a',time);
  const second=report('link:9001:b',time+1000);
  assert.equal(await write({type:'checkReport',account:'alice',report:first}),true);
  assert.equal(db['checks:alice'].length,1);
  assert.equal(await write({type:'checkReport',account:'alice',report:second}),true);
  assert.deepEqual(db['checks:alice'].map(item=>item.id),['link:9001:b','link:9001:a']);
  assert.equal(await write({
    type:'checkReport',account:'alice',report:report('link:9001:c',time+2000),guard:async()=>false,
  }),false);
  assert.deepEqual(db['checks:alice'].map(item=>item.id),['link:9001:b','link:9001:a']);

  db.paused=true;
  assert.equal(await write({
    type:'checkReport',account:'alice',report:report('link:9001:d',time+3000),
  }),false);
  assert.equal(db['checks:alice'].length,2);
  await write({type:'clear',account:'alice'});
  assert.equal('checks:alice' in db,false);

  db.paused=false;
  await write({type:'checkReport',account:'bob',report:report('link:9001:e',time+4000)});
  db.paused=true;
  await write({type:'clearAll'});
  assert.equal('checks:bob' in db,false);
});

test('定期清理删除过期和损坏的检测报告',async()=>{
  const {createWriter}=await import('../lib/records.ts');
  const now=time+91*86400000;
  const db={
    settings:{days:365},
    paused:false,
    'checks:alice':[
      {
        id:'link:9001:old',at:new Date(time).toISOString(),path:'link',rulesVersion:'bv-post-rules-1',
        summary:'旧报告',scopeLabel:'全文',counts:{high:0,medium:0,low:0,info:0},categories:[],
        officialStatus:'none',exposureStatus:'insufficient',complete:true,
      },
      {
        id:'link:9001:new',at:new Date(now-1000).toISOString(),path:'link',rulesVersion:'bv-post-rules-1',
        summary:'新报告',scopeLabel:'全文',counts:{high:0,medium:0,low:0,info:0},categories:[],
        officialStatus:'none',exposureStatus:'insufficient',complete:true,
      },
      {id:'broken'},
    ],
  };
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>{delete db[key];},
  },()=>now);
  await write({type:'prune'});
  assert.deepEqual(db['checks:alice'].map(item=>item.id),['link:9001:new']);
});
