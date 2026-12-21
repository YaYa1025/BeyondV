import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareLists, validSnapshot, exactCount, emptyListText,
  classifyRelations, summaryFromSnapshot, summariesFrom, listLimit,
  validMutualBaseline, legacyMutualIds, mutualIdsFrom,
} from '../lib/relations.ts';
import {createWriter,metaMap,metaFor} from '../lib/records.ts';

const one={id:'1',handle:'a'},two={id:'2',handle:'b'},three={id:'3',handle:'c'};
const first={at:100,followers:[one,two],following:[two,three]};
const next={at:200,followers:[{...two,handle:'renamed'},three],following:[one,three]};
test('首次没有增减结论，双向差集和改名按编号核对',()=>{
  const start=compareLists(first);
  assert.deepEqual(start.added,[]);
  assert.deepEqual(start.lost,[]);
  assert.deepEqual(start.outgoing,[three]);
  assert.deepEqual(start.incoming,[one]);
  const diff=compareLists(next,first);
  assert.deepEqual(diff.added,[three]);
  assert.deepEqual(diff.lost,[one]);
  assert.deepEqual(diff.mutual,[three]);
  assert.deepEqual(diff.outgoing,[one]);
  assert.equal(diff.incoming[0].handle,'renamed');
});
test('只接受明确无人关注的空态，拒绝错误、加载中、错误方向',()=>{
  for(const label of ['无法加载粉丝','Loading followers','No followers found for your search','暂无关注'])
    assert.equal(emptyListText(label,'followers'),false);
  assert.equal(emptyListText('No followers','followers'),true);
  assert.equal(emptyListText('还没有粉丝。','followers'),true);
  assert.equal(emptyListText('You aren’t following anyone yet','following'),true);
});
test('排除估算、同名冲突和损坏记录',()=>{
  for(const text of ['1.2K','4万','1,2','-2','42 Verified Followers']) assert.equal(exactCount(text),null);
  assert.equal(exactCount('1,200 Followers'),1200);
  assert.equal(exactCount('0 正在关注'),0);
  assert.ok(validSnapshot(first));
  for(const row of [null,{...one,id:'bad'},{...one,handle:'<x>'},two,{...one,handle:'b'}])
    assert.ok(!validSnapshot({...first,followers:[two,row]}));
});
test('只留最近两次，暂停、过期、单号和全部清除都覆盖名单',async()=>{
  let now=100;
  const db={settings:{days:1}};
  const write=createWriter({get:async()=>db,set:async x=>Object.assign(db,x),remove:async k=>delete db[k]},()=>now);
  const save=account=>write({type:'relations',account,followers:first.followers,following:first.following});
  await save('bob');
  for(now of [100,200,300]) await save('alice');
  assert.deepEqual(db['relations:alice'].map(x=>x.at),[300,200]);
  await write({type:'pause',paused:true});
  await assert.rejects(save('alice'));
  await write({type:'clear',account:'bob'});
  assert.ok(!db['relations:bob']);
  now=86400250;
  await write({type:'prune'});
  assert.equal(db['relations:alice'].length,1);
  await write({type:'clearAll'});
  assert.ok(!db['relations:alice']);
});

test('九类关系按编号计算：取关、未回关、我没回关、真互关和异常原因分开',()=>{
  const a={id:'1',handle:'a',name:'A',badge:'blue'};
  const b={id:'2',handle:'b',name:'B',badge:'none'};
  const c={id:'3',handle:'c',name:'C',badge:'none',restricted:true};
  const d={id:'4',handle:'d',name:'D',badge:'blue',zero:true};
  const e={id:'5',handle:'e',name:'E',badge:'none'};
  const oldF={id:'6',handle:'f_old',name:'Old F',badge:'blue'};
  const newF={id:'6',handle:'f_new',name:'New F',badge:'blue'};
  const previous={at:100,followers:[a,oldF],following:[a,oldF]};
  const now={at:200,reportedFollowers:3,reportedFollowing:4,
    followers:[a,b,c],following:[a,e,newF,d]};

  const first=classifyRelations(now);
  assert.equal(first.hasBaseline,false);
  assert.deepEqual(first.unfollowedMe,[]);
  assert.deepEqual(first.mutual.map(x=>x.handle),['a']);
  assert.deepEqual(first.nonFollowback.map(x=>x.handle),['e','f_new','d']);
  assert.deepEqual(first.notFollowedBack.map(x=>x.handle),['b','c']);
  assert.deepEqual(first.abnormal.map(x=>[x.handle,x.reasons]),[
    ['c',['restricted']],['d',['zero']],
  ]);

  const result=classifyRelations(now,previous);
  assert.equal(result.hasBaseline,true);
  assert.deepEqual(result.mutual.map(x=>x.handle),['a']);
  assert.deepEqual(result.unfollowedMe.map(x=>[x.handle,x.name]),[['f_new','New F']]);
  assert.deepEqual(result.nonFollowback.map(x=>x.handle),['e','f_new','d']);
  assert.deepEqual(result.notFollowedBack.map(x=>x.handle),['b','c']);
  assert.deepEqual(result.delta.newFollowers.map(x=>x.handle),['b','c']);
  assert.deepEqual(result.delta.lostFollowers.map(x=>x.handle),['f_new']);
  assert.deepEqual(result.delta.newFollowing.map(x=>x.handle),['e','d']);
  assert.deepEqual(result.delta.lostMutual.map(x=>x.handle),['f_new']);
  assert.equal(summaryFromSnapshot(now).hasBaseline,false);
  assert.equal(summaryFromSnapshot(now,previous).hasBaseline,true);

  const summary=summaryFromSnapshot(now,previous);
  assert.deepEqual({
    followersTotal:summary.followersTotal,followingTotal:summary.followingTotal,
    followersRead:summary.followersRead,followingRead:summary.followingRead,
    mutual:summary.mutual,unfollowedMe:summary.unfollowedMe,
    nonFollowback:summary.nonFollowback,notFollowedBack:summary.notFollowedBack,
    abnormal:summary.abnormal,
  },{
    followersTotal:3,followingTotal:4,followersRead:3,followingRead:4,
    mutual:1,unfollowedMe:1,nonFollowback:3,notFollowedBack:2,abnormal:2,
  });
});

test('不完整名单只显示已确认关系，不推算取关或缺失方向',()=>{
  const previous={at:100,reportedFollowers:3,reportedFollowing:2,
    followers:[{id:'1',handle:'a'},{id:'2',handle:'b'}],
    following:[{id:'1',handle:'a'}]};
  const partial={at:200,followers:[
    {id:'2',handle:'b',mutual:null},{id:'3',handle:'c',mutual:false},
  ],following:[{id:'3',handle:'c',mutual:null},{id:'4',handle:'d',mutual:false}]};
  const result=classifyRelations(partial,previous,false);
  assert.deepEqual(result.mutual.map(x=>x.handle),['c']);
  assert.deepEqual(result.notFollowedBack,[]);
  assert.deepEqual(result.nonFollowback.map(x=>x.handle),['d']);
  assert.deepEqual(result.unfollowedMe,[]);
  assert.deepEqual(result.delta.newFollowers,[]);
  assert.equal(result.followers.find(x=>x.handle==='b').mutual,null);
  assert.equal(result.followers.find(x=>x.handle==='c').mutual,true);
  assert.equal(result.following.find(x=>x.handle==='c').mutual,true);
  assert.equal(result.following.find(x=>x.handle==='d').mutual,false);
});

test('历史摘要最多六十次、旧完整名单不重复存头像昵称，清理和清除覆盖历史',async()=>{
  let now=1000;
  const db={settings:{days:365}};
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>now);
  for(let i=0;i<65;i++){
    now=1000+i*1000;
    await write({
      type:'relations',account:'alice',reportedFollowers:2,reportedFollowing:2,
      followers:[
        {id:'1',handle:'a',name:'Alice A',avatar:'https://pbs.twimg.com/profile_images/1/a.jpg',badge:'blue'},
        {id:'2',handle:'b',name:'Alice B',badge:'none'},
      ],
      following:[{id:'2',handle:'b',name:'Alice B',badge:'none'}],
    });
  }
  assert.equal(db['relations:alice'].length,2);
  assert.equal(db['relations:alice'][1].followers[0].name,undefined);
  assert.equal(db['relations:alice'][1].followers[0].avatar,undefined);
  assert.equal(db['relations:alice'][1].followers[0].badge,undefined);
  assert.equal(db['history:alice'].length,60);
  assert.equal(db['history:alice'][0].at,now);
  assert.equal(db['history:alice'].at(-1).at,6000);
  assert.equal(summariesFrom([{bad:true},...db['history:alice']],365,now).length,60);

  await write({type:'pause',paused:true});
  await write({type:'clear',account:'alice'});
  assert.ok(!db['history:alice']);
  await write({type:'pause',paused:false});

  now=1000;
  await write({
    type:'relations',account:'bob',followers:[{id:'1',handle:'a'}],following:[],
  });
  now=2000;
  await write({
    type:'relations',account:'bob',followers:[{id:'2',handle:'b'}],following:[{id:'2',handle:'b'}],
  });
  assert.deepEqual(db['history:bob'].map(x=>[x.at,x.followersRead,x.mutual]),[
    [2000,1,1],[1000,1,0],
  ]);
  assert.equal(db['history:bob'][0].changes.newFollowers,1);
  assert.equal(db['history:bob'][0].changes.lostFollowers,1);
  assert.deepEqual(db['history:bob'].map(x=>x.hasBaseline),[true,false]);
  await write({type:'pause',paused:true});
  await write({type:'clearAll'});
  assert.ok(!db['history:bob']);
});

test('清理旧版数据时从最近两份完整名单补回历史，并标明首次扫描没有基线',async()=>{
  const db={
    settings:{days:365},
    'relations:legacy':[next,{...first,at:100}],
  };
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>300);
  await write({type:'prune'});
  assert.equal(db['history:legacy'].length,2);
  assert.deepEqual(db['history:legacy'].map(x=>x.hasBaseline),[true,false]);
  assert.equal(db['history:legacy'][0].changes.lostFollowers,1);
  assert.equal(db['history:legacy'][1].unfollowedMe,0);
});

test('单人回关成功后同步当前完整和部分名单，并立即更新分类',async()=>{
  const at=200;
  const partial={at,followers:[{id:'1',handle:'a',mutual:false}],following:[]};
  const complete={at:150,reportedFollowers:2,reportedFollowing:1,
    followers:[{id:'1',handle:'a',mutual:false},{id:'2',handle:'b',mutual:true}],
    following:[{id:'2',handle:'b',mutual:true}]};
  const db={
    settings:{days:365},paused:false,
    'people:alice':[{handle:'a',name:'A',badge:'none',mutual:false,discovered:at,followed:null,read:true}],
    'relations:alice':[complete],
    'partial:alice':[partial],
  };
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>300);
  await write({type:'mutual',account:'alice',handle:'a'});
  assert.equal(db['people:alice'][0].mutual,true);
  assert.equal(db['partial:alice'][0].followers[0].mutual,true);
  assert.deepEqual(db['relations:alice'][0].following.map(row=>row.handle),['b','a']);
  assert.equal(db['relations:alice'][0].reportedFollowing,2);
  const relation=classifyRelations(db['relations:alice'][0]);
  assert.deepEqual(relation.mutual.map(row=>row.handle),['a','b']);
  assert.deepEqual(relation.notFollowedBack,[]);
  const partialRelation=classifyRelations(db['partial:alice'][0],undefined,false);
  assert.deepEqual(partialRelation.mutual.map(row=>row.handle),['a']);
  assert.deepEqual(partialRelation.notFollowedBack,[]);
});

test('名单达到上限时单人回关不会写出超限快照',async()=>{
  const at=200;
  const following=Array.from({length:listLimit},(_,i)=>({
    id:String(i+2),handle:`u${i+2}`,
  }));
  const partial={at,followers:[{id:'1',handle:'a',mutual:false}],following};
  const db={
    settings:{days:365},paused:false,
    'people:alice':[{handle:'a',name:'A',badge:'none',mutual:false,discovered:at,followed:null,read:true}],
    'partial:alice':[partial],
  };
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>300);
  await write({type:'mutual',account:'alice',handle:'a'});
  assert.ok(validSnapshot(db['partial:alice'][0]));
  assert.equal(db['partial:alice'][0].following.length,listLimit);
  assert.ok(!db['partial:alice'][0].following.some(row=>row.handle==='a'));
  assert.equal(db['people:alice'][0].mutual,true);
  const relation=classifyRelations(db['partial:alice'][0],undefined,false);
  assert.deepEqual(relation.mutual.map(row=>row.handle),['a']);
});

test('历史互关基线在第三次及以后扫描仍保留取关，重新回关后退出取关',async()=>{
  let now=1000;
  const db={settings:{days:365},paused:false};
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>now);
  const a={id:'1',handle:'a',name:'A',badge:'blue'};
  const b={id:'2',handle:'b',name:'B',badge:'none'};
  await write({type:'relations',account:'alice',followers:[a,b],following:[a,b]});
  assert.equal(db['history:alice'][0].hasBaseline,false);
  now=2000;
  await write({type:'relations',account:'alice',followers:[b],following:[a,b]});
  assert.equal(db['history:alice'][0].unfollowedMe,1);
  assert.equal(db['history:alice'][0].hasBaseline,true);
  for(const at of [3000,4000,5000]){
    now=at;
    await write({type:'relations',account:'alice',followers:[b],following:[a,b]});
    assert.equal(db['history:alice'][0].unfollowedMe,1);
    assert.ok(db['mutual:alice'].ids.includes('1'));
    assert.equal(db['mutual:alice'].established,true);
  }
  now=6000;
  await write({type:'relations',account:'alice',followers:[b],following:[b]});
  assert.equal(db['history:alice'][0].unfollowedMe,0);
  assert.ok(db['mutual:alice'].ids.includes('1'));
  now=7000;
  await write({type:'relations',account:'alice',followers:[a,b],following:[a,b]});
  assert.equal(db['history:alice'][0].unfollowedMe,0);
});

test('旧版 people 的互关标记可恢复本次取关，且首次完整扫描不凭空制造取关',async()=>{
  const now=2000;
  const snapshot={at:now,followers:[{id:'2',handle:'b'}],following:[{id:'1',handle:'a'},{id:'2',handle:'b'}]};
  const people=[
    {handle:'a',name:'A',badge:'blue',mutual:true,discovered:1000,followed:null,read:true},
    {handle:'b',name:'B',badge:'none',mutual:true,discovered:1000,followed:null,read:true},
  ];
  assert.deepEqual(legacyMutualIds(people,snapshot),['1','2']);
  const migrated=classifyRelations(snapshot,undefined,true,{ids:['1','2'],established:true});
  assert.equal(migrated.hasBaseline,true);
  assert.deepEqual(migrated.unfollowedMe.map(row=>row.handle),['a']);
  const first=classifyRelations(snapshot,undefined,true,{ids:['1'],established:false});
  assert.equal(first.hasBaseline,false);
  assert.deepEqual(first.unfollowedMe,[]);

  const db={
    settings:{days:365},paused:false,
    'people:alice':structuredClone(people),
    'relations:alice':[{...snapshot,at:1500}],
  };
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>now);
  await write({type:'relations',account:'alice',followers:snapshot.followers,following:snapshot.following});
  assert.equal(db['history:alice'][0].unfollowedMe,1);
  assert.ok(db['mutual:alice'].ids.includes('1'));
  assert.equal(validMutualBaseline(db['mutual:alice']).established,true);
});

test('普通关注写入关注名单但不伪造互关，回关则写入历史基线',async()=>{
  const db={
    settings:{days:365},paused:false,
    'people:alice':[
      {id:'2',handle:'b',name:'B',badge:'none',mutual:false,discovered:100,followed:null,read:true},
    ],
    'relations:alice':[{
      at:100,reportedFollowers:1,reportedFollowing:0,
      followers:[{id:'1',handle:'a',name:'A',badge:'blue',mutual:false}],
      following:[],
    }],
  };
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>200);
  await write({type:'follow',account:'alice',handle:'b',id:'2',mutual:false});
  const ordinary=db['relations:alice'][0];
  assert.deepEqual(ordinary.following.map(row=>row.handle),['b']);
  assert.equal(ordinary.following[0].mutual,false);
  assert.equal(ordinary.reportedFollowing,1);
  assert.equal(ordinary.followers[0].mutual,false);
  assert.ok(!db['mutual:alice']);
  assert.equal(db['people:alice'].find(row=>row.handle==='b').mutual,false);

  await write({type:'mutual',account:'alice',handle:'a',id:'1'});
  const followed=db['relations:alice'][0];
  assert.deepEqual(followed.following.map(row=>row.handle),['b','a']);
  assert.equal(followed.following.find(row=>row.handle==='a').mutual,true);
  assert.equal(followed.followers.find(row=>row.handle==='a').mutual,true);
  assert.equal(followed.reportedFollowing,2);
  assert.deepEqual(db['mutual:alice'].ids,['1']);
  assert.equal(classifyRelations(followed).mutual.length,1);
});

test('白名单、忽略和备注按账号保存、按编号跟随改名并随清理删除',async()=>{
  let now=1000;
  const db={settings:{days:365},paused:false};
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>now);
  await write({type:'meta',account:'alice',id:'1',handle:'a',patch:{white:true,note:'重点合作'}});
  await write({type:'meta',account:'bob',id:'1',handle:'a',patch:{ignored:true}});
  let alice=metaMap(db['meta:alice']);
  assert.deepEqual(metaFor(alice,'1','renamed'),{handle:'a',id:'1',white:true,note:'重点合作',updatedAt:1000});
  assert.deepEqual(metaFor(metaMap(db['meta:bob']),'1','a'),{handle:'a',id:'1',ignored:true,updatedAt:1000});

  now=2000;
  await write({type:'meta',account:'alice',id:'1',handle:'renamed',patch:{ignored:true,white:false,note:''}});
  alice=metaMap(db['meta:alice']);
  assert.deepEqual(metaFor(alice,'1','renamed'),{handle:'renamed',id:'1',ignored:true,updatedAt:2000});
  assert.equal(metaFor(alice,undefined,'oldname'),undefined);

  await write({type:'relations',account:'alice',followers:[{id:'1',handle:'renamed'}],following:[]});
  assert.equal(metaFor(metaMap(db['meta:alice']),'1','renamed').ignored,true);
  await write({type:'pause',paused:true});
  await write({type:'clear',account:'alice'});
  assert.ok(!db['meta:alice']);
  assert.ok(db['meta:bob']);
  await write({type:'clearAll'});
  assert.ok(!db['meta:bob']);
});

test('用户名被新账号复用后不会继承或覆盖旧账号的白名单、忽略和备注',async()=>{
  let now=1000;
  const db={settings:{days:365},paused:false};
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>now);
  await write({type:'meta',account:'alice',id:'1',handle:'same',patch:{white:true,note:'旧账号'}});
  now=2000;
  await write({type:'meta',account:'alice',id:'2',handle:'same',patch:{ignored:true}});
  let saved=metaMap(db['meta:alice']);
  assert.equal(Object.keys(saved).length,2);
  assert.deepEqual(metaFor(saved,'1','same'),{
    handle:'same',id:'1',white:true,note:'旧账号',updatedAt:1000,
  });
  assert.deepEqual(metaFor(saved,'2','same'),{
    handle:'same',id:'2',ignored:true,updatedAt:2000,
  });
  assert.equal(metaFor(saved,'3','same'),undefined);

  now=3000;
  await write({type:'relations',account:'alice',followers:[{id:'1',handle:'renamed'}],following:[]});
  saved=metaMap(db['meta:alice']);
  assert.equal(metaFor(saved,'1','renamed').white,true);
  assert.equal(metaFor(saved,'2','same').ignored,true);
  assert.equal(metaFor(saved,'1','same').handle,'renamed');
});

test('无编号旧备注在扫描确认唯一编号后迁移，写入时优先使用当前名单编号',async()=>{
  let now=1000;
  const db={settings:{days:365},paused:false};
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>now);
  await write({type:'meta',account:'alice',handle:'legacy',patch:{white:true,note:'旧记录'}});
  assert.equal(metaFor(metaMap(db['meta:alice']),undefined,'legacy').white,true);
  assert.equal(metaFor(metaMap(db['meta:alice']),'1','legacy'),undefined);

  now=2000;
  await write({type:'relations',account:'alice',followers:[{id:'1',handle:'legacy'}],following:[]});
  let saved=metaMap(db['meta:alice']);
  assert.deepEqual(metaFor(saved,'1','legacy'),{
    handle:'legacy',id:'1',white:true,note:'旧记录',updatedAt:1000,
  });
  assert.equal(metaFor(saved,undefined,'legacy'),undefined);

  await write({
    type:'meta',account:'alice',handle:'legacy',patch:{ignored:true},
  });
  saved=metaMap(db['meta:alice']);
  assert.equal(metaFor(saved,'1','legacy').ignored,true);
  assert.equal(Object.keys(saved).length,1);
});

test('旧互关按账号编号迁移，改名后仍能识别',()=>{
  const snapshot={
    at:2000,
    followers:[{id:'2',handle:'newb'}],
    following:[{id:'1',handle:'newa'},{id:'2',handle:'newb'}],
  };
  const people=[
    {id:'1',handle:'olda',name:'A',badge:'blue',mutual:true,discovered:1000,followed:null,read:true},
    {handle:'newb',name:'B',badge:'none',mutual:true,discovered:1000,followed:null,read:true},
  ];
  assert.deepEqual(legacyMutualIds(people,snapshot),['1','2']);
  const migrated=classifyRelations(snapshot,undefined,true,{ids:['1','2'],established:true});
  assert.deepEqual(migrated.unfollowedMe.map(row=>row.id),['1']);
});

test('完整扫描只按两份名单交集判互关，单行标记不能掩盖取关',()=>{
  const snapshot={
    at:2000,
    followers:[{id:'2',handle:'b',mutual:true}],
    following:[
      {id:'2',handle:'b',mutual:true},
      {id:'1',handle:'a',mutual:true},
      {id:'3',handle:'c',mutual:false},
    ],
  };
  assert.deepEqual(mutualIdsFrom(snapshot),['2']);
  const data=classifyRelations(snapshot,undefined,true,{ids:['1'],established:true});
  assert.deepEqual(data.mutual.map(row=>row.id),['2']);
  assert.deepEqual(data.nonFollowback.map(row=>row.id),['1','3']);
  assert.deepEqual(data.notFollowedBack,[]);
  assert.deepEqual(data.unfollowedMe.map(row=>row.id),['1']);
  assert.equal(data.following.find(row=>row.id==='1').mutual,false);
});

test('升级时从保留的旧快照恢复历史互关，之后扫描不会丢失取关',async()=>{
  let now=3000;
  const mutual={id:'1',handle:'gone',name:'Gone',badge:'blue',mutual:true};
  const keep={id:'2',handle:'keep',name:'Keep',badge:'none',mutual:true};
  const db={
    settings:{days:365},paused:false,
    'relations:alice':[
      {at:2000,reportedFollowers:1,reportedFollowing:2,followers:[keep],following:[keep,{...mutual,mutual:false}]},
      {at:1000,reportedFollowers:2,reportedFollowing:2,followers:[keep,mutual],following:[keep,mutual]},
    ],
  };
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>now);
  await write({type:'relations',account:'alice',followers:[keep],following:[keep,{...mutual,mutual:false}]});
  assert.equal(db['history:alice'][0].unfollowedMe,1);
  assert.ok(db['mutual:alice'].ids.includes('1'));
  now=4000;
  await write({type:'relations',account:'alice',followers:[keep],following:[keep,{...mutual,mutual:false}]});
  assert.equal(db['history:alice'][0].unfollowedMe,1);
  assert.ok(db['mutual:alice'].ids.includes('1'));
});

test('回关时补入缺失粉丝行会同步更新主页粉丝总数',async()=>{
  const db={
    settings:{days:365},paused:false,
    'relations:alice':[{
      at:100,reportedFollowers:5,reportedFollowing:1,
      followers:[{id:'2',handle:'b',name:'B',badge:'none',mutual:false}],
      following:[{id:'1',handle:'a',name:'A',badge:'blue',mutual:false}],
    }],
  };
  const write=createWriter({
    get:async()=>structuredClone(db),
    set:async data=>Object.assign(db,structuredClone(data)),
    remove:async key=>delete db[key],
  },()=>200);
  await write({type:'mutual',account:'alice',handle:'a',id:'1'});
  const snapshot=db['relations:alice'][0];
  assert.equal(snapshot.reportedFollowing,1);
  assert.equal(snapshot.reportedFollowers,6);
  assert.equal(snapshot.followers.find(row=>row.id==='1').mutual,true);
  assert.equal(snapshot.following.find(row=>row.id==='1').mutual,true);
});
