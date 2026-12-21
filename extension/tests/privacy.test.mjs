import test from 'node:test';
import assert from 'node:assert/strict';
import {preferences} from '../lib/preferences.ts';
import {createWriter} from '../lib/records.ts';

test('恶意设置、非法筛选方案与权重不能进入渲染',()=>{
  const bad='"><img onerror=alert(1)>';
  const s=preferences({days:0,skin:bad,mode:'constructor',enhance:1,speeds:[2,1,3],
    filters:[null,{name:'x'.repeat(1000),value:{}},{name:'ok',value:{views:bad}}],
    rules:[{name:'ok',value:{skin:bad,weights:{speed:-1},mode:'fake'}}],filter:{hours:Infinity}});
  assert.equal(s.days,90);
  assert.equal(s.skin,'heat');
  assert.equal(s.enhance,true);
  assert.deepEqual(s.speeds,[1000,5000,10000]);
  assert.deepEqual(s.filters,[{name:'ok',value:{}}]);
  assert.equal(s.rules[0].value.mode,'early');
  assert.equal(s.rules[0].value.skin,undefined);
  assert.equal(s.rules[0].value.weights,undefined);
  assert.deepEqual(s.filter,{});
});
test('旧版记录到期清理，全账号清除需要暂停并保留设置',async()=>{
  const now=Date.now(),db={settings:{days:1},observations:[{sampledAt:new Date(now-90000000).toISOString()},{sampledAt:new Date(now).toISOString()}],'posts:a':[],'people:b':[]};
  const write=createWriter({get:async()=>db,set:async x=>Object.assign(db,x),remove:async k=>delete db[k]},()=>now);
  await write({type:'prune'});
  assert.equal(db.observations.length,1);
  await assert.rejects(write({type:'clearAll'}));
  await write({type:'pause',paused:true});
  await write({type:'clearAll'});
  assert.deepEqual(db,{settings:{days:1},paused:true});
});

import {supported,topPage,panel} from '../lib/access.ts';
test('search route is supported while private and settings routes remain excluded',()=>{
  assert.ok(supported('https://x.com/search?q=test'));
  assert.ok(supported('https://x.com/home'));
  assert.ok(supported('https://x.com/alice'));
  assert.ok(supported('https://x.com/alice/status/42'));
  assert.ok(supported('https://x.com/alice/followers'));
  assert.ok(supported('https://x.com/alice/verified_followers'));
  assert.ok(supported('https://x.com/notifications'));
  assert.ok(supported('https://x.com/notifications/mentions'));
  for(const url of [
    'https://x.com/messages','https://x.com/settings','https://x.com/login',
    'https://x.com/lists','https://x.com/communities','https://x.com/switch_account',
    'https://x.com/account','https://x.com/explore','https://x.com/search/history',
    'https://x.com/alice/following','https://x.com/alice/likes',
  ]){
    assert.ok(!supported(url));
  }
  assert.ok(supported('https://x.com/alice/following#beyondv-123e4567-e89b-12d3-a456-426614174000'));
  assert.ok(supported('https://x.com/explore/tabs/trending#beyondv-123e4567-e89b-12d3-a456-426614174000'));
});
test('只接受目标域名顶层页面与两个面板入口',()=>{
  const sender={tab:{id:1},frameId:0,url:'https://x.com/home'};
  assert.ok(topPage(sender));
  assert.ok(!topPage({...sender,frameId:1}));
  for(const url of ['https://x.com.evil/home','https://twitter.com/messages','https://x.com/settings','https://x.com/i/flow/login','http://x.com/home']){
    assert.ok(!topPage({...sender,url}));
  }
  const popup='chrome-extension://demo/popup.html';
  assert.ok(panel(popup+'?panel',popup));
  assert.ok(!panel(popup+'?fake',popup));
});

test('热点按账号保存，暂停阻止写入，跨天与清除删除记录',async()=>{
  let now=new Date(2026,0,1,18).valueOf();
  const db={};
  const write=createWriter({get:async()=>db,set:async x=>Object.assign(db,x),remove:async k=>delete db[k]},()=>now);
  const save=account=>write({type:'trends',account,items:['#topic']});
  await save('alice');
  assert.deepEqual(db['trends:alice'].items,['#topic']);
  now+=86400000;
  await write({type:'prune'});
  assert.ok(!db['trends:alice']);
  await save('alice');
  await save('bob');
  await write({type:'pause',paused:true});
  await save('test');
  assert.ok(!db['trends:test']);
  await write({type:'clear',account:'alice'});
  assert.ok(!db['trends:alice'] && db['trends:bob']);
  await write({type:'clearAll'});
  assert.ok(!db['trends:bob']);
});

test('单个损坏值不影响其他账号清理',async()=>{
  const db={'total:a':null,'people:a':[null,{handle:'broken',discovered:{toString:null}}],'posts:b':[{sampledAt:{toString:null}},{sampledAt:'2000-01-01'}]};
  const write=createWriter({get:async()=>db,set:async x=>Object.assign(db,x),remove:async k=>delete db[k]});
  await write({type:'prune'});
  assert.deepEqual(db,{'people:a':[],'posts:b':[]});
});
