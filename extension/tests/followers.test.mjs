import test from 'node:test';
import assert from 'node:assert/strict';
import {context,mergePeople,officialAvatar} from '../lib/followers.ts';
import {createWriter} from '../lib/records.ts';

const day=86400000;
test('侧栏仅接受 X 官方头像并保留上次看到的头像',()=>{
  const avatar='https://pbs.twimg.com/profile_images/123/photo_normal.jpg';
  assert.equal(officialAvatar(avatar),avatar);
  for(const url of ['https://pbs.twimg.com.evil.test/profile_images/123/a.jpg',
    'http://pbs.twimg.com/profile_images/123/a.jpg','https://pbs.twimg.com/media/a.png',
    'https://pbs.twimg.com/profile_images/1/a.jpg?other=1','data:image/png;base64,AA=='])
    assert.equal(officialAvatar(url),undefined);
  assert.equal(mergePeople([{...person('sam'),avatar}],[person('sam')],day)[0].avatar,avatar);
});
const person=(handle,followed=null)=>({handle,name:handle,followed,discovered:day,read:false,badge:'unknown',mutual:null});
test('本人、其他人、详情分开',()=>{
  assert.equal(context('/Alice/verified_followers','alice'),'verified_followers');
  assert.equal(context('/Bob/followers','alice'),'foreign');
  assert.equal(context('/Bob/status/12','alice'),'post:12');
});
test('按关注或发现时间倒序，蓝 V 和非蓝 V 同序，重复扫描保留已读',()=>{
  const a={...person('a',12),badge:'blue',read:true};
  const b={...person('b',20),badge:'none'};
  const saved=mergePeople([a],[person('a'),person('c'),b],day);
  assert.deepEqual(saved.map(p=>p.handle),['c','b','a']);
  assert.deepEqual(saved[2],a);
});
test('重新关注后不会按首次发现时间过期',()=>{
  const again=mergePeople([{...person('a'),read:true}],[person('a',90*day)],90*day);
  assert.equal(again[0].read,false);
  assert.equal(mergePeople(again,[],92*day).length,1);
});
test('暂停、已读和清空按账号隔离',async()=>{
  const state={};
  const write=createWriter({get:async()=>state,set:async d=>Object.assign(state,d),remove:async k=>delete state[k]},()=>day);
  for(const account of ['alice','bob']) await write({type:'people',account,items:[person('x')]});
  await write({type:'read',account:'alice',handles:['x']});
  assert.equal(state['people:alice'][0].read,true);
  assert.equal(state['people:bob'][0].read,false);
  await assert.rejects(write({type:'clear',account:'bob'}));
  await write({type:'pause',paused:true});
  await write({type:'people',account:'bob',items:[person('y')]});
  await write({type:'clear',account:'alice'});
  assert.equal(state['people:bob'].length,1);
  assert.equal(state['people:alice'],undefined);
});

test('旧通知不能挤掉刚发现的粉丝',()=>{
  const old=Array.from({length:3000},(_,i)=>person('p'+i,i+1));
  const merged=mergePeople(old,[person('latest')],day);
  assert.equal(merged.length,3000);
  assert.equal(merged[0].handle,'latest');
});
