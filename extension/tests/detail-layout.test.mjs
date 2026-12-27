import test from 'node:test';
import assert from 'node:assert/strict';

import { layoutDetail } from '../lib/detail-layout.ts';

const base={
  action:null,
  height:60,
  width:340,
  viewportWidth:1280,
  viewportHeight:800,
};

test('详情默认向下方展开',()=>{
  const out=layoutDetail({
    ...base,
    anchor:{top:200,bottom:230,left:100,right:500},
    action:{top:400,bottom:435,left:100,right:500},
  });
  assert.equal(out.placement,'bottom');
  assert.equal(out.anchor,'chip');
  assert.equal(out.top,238);
  assert.equal(out.maxHeight,60);
  assert.equal(out.scrollable,false);
  assert.equal(out.readable,true);
});

test('下方操作栏挡住时仍向下并避开操作按钮',()=>{
  const out=layoutDetail({
    ...base,
    anchor:{top:20,bottom:50,left:50,right:550},
    action:{top:72,bottom:108,left:50,right:550},
  });
  assert.equal(out.placement,'bottom');
  assert.equal(out.anchor,'actions');
  assert.equal(out.top,116);
  assert.equal(out.scrollable,false);
});

test('底部空间不足时向上展开',()=>{
  const out=layoutDetail({
    ...base,
    anchor:{top:700,bottom:730,left:100,right:500},
    action:{top:760,bottom:792,left:100,right:500},
  });
  assert.equal(out.placement,'top');
  assert.equal(out.anchor,'chip');
  assert.equal(out.top+out.maxHeight,692);
  assert.equal(out.scrollable,false);
});

test('上下都不足时限制高度且可滚动查看完整内容',()=>{
  const out=layoutDetail({
    ...base,
    height:96,
    viewportWidth:360,
    viewportHeight:160,
    anchor:{top:34,bottom:60,left:24,right:336},
    action:{top:72,bottom:104,left:24,right:336},
  });
  assert.equal(out.placement,'bottom');
  assert.equal(out.anchor,'actions');
  assert.equal(out.top,106);
  assert.equal(out.maxHeight,42);
  assert.equal(out.scrollable,true);
  assert.equal(out.readable,true);
  assert.ok(out.top>=12 && out.top+out.maxHeight<=148);
});

test('极短视口仍保留操作栏避让并尽量留出阅读空间',()=>{
  const out=layoutDetail({
    ...base,
    viewportWidth:360,
    viewportHeight:160,
    anchor:{top:51,bottom:81,left:24,right:336},
    action:{top:98,bottom:132,left:24,right:336},
  });
  assert.equal(out.placement,'top');
  assert.equal(out.anchor,'chip');
  assert.equal(out.scrollable,true);
  assert.equal(out.readable,true);
  assert.ok(out.maxHeight>=32);
  assert.ok(out.top+out.maxHeight<=98);
});

test('空间低于可读阈值时标记为不可读且仍不覆盖操作栏',()=>{
  const out=layoutDetail({
    ...base,
    viewportWidth:360,
    viewportHeight:140,
    anchor:{top:45,bottom:75,left:24,right:336},
    action:{top:92,bottom:126,left:24,right:336},
  });
  assert.equal(out.placement,'top');
  assert.equal(out.anchor,'chip');
  assert.equal(out.scrollable,true);
  assert.equal(out.readable,false);
  assert.ok(out.top>=12);
  assert.ok(out.top+out.maxHeight<=92);
});

test('极端空间不足时不强行分配低矮弹窗',()=>{
  const out=layoutDetail({
    ...base,
    height:57,
    viewportWidth:360,
    viewportHeight:120,
    anchor:{top:16,bottom:66,left:12,right:348},
    action:{top:79,bottom:103,left:12,right:348},
  });
  assert.equal(out.scrollable,true);
  assert.equal(out.readable,false);
  assert.ok(out.maxHeight<32);
  assert.ok(out.top+out.maxHeight<=79);
});

test('可读阈值按实际取整后的渲染高度判断',()=>{
  const short=layoutDetail({
    ...base,
    gap:2,
    height:60,
    viewportHeight:121.8,
    anchor:{top:45.9,bottom:75.9,left:100,right:500},
    action:null,
  });
  assert.equal(short.scrollable,true);
  assert.equal(Math.floor(short.maxHeight),31);
  assert.equal(short.readable,false);

  const enough=layoutDetail({
    ...base,
    gap:2,
    height:60,
    viewportHeight:122,
    anchor:{top:46,bottom:76,left:100,right:500},
    action:null,
  });
  assert.equal(enough.scrollable,true);
  assert.equal(Math.floor(enough.maxHeight),32);
  assert.equal(enough.readable,true);
});

test('窄屏下左右位置和宽度保持在视口内',()=>{
  const out=layoutDetail({
    ...base,
    width:340,
    viewportWidth:320,
    anchor:{top:200,bottom:230,left:296,right:304},
    action:null,
  });
  assert.equal(out.width,296);
  assert.equal(out.left,12);
  assert.equal(out.scrollable,false);
});

test('操作栏在触发条上方时不遮挡操作按钮',()=>{
  const out=layoutDetail({
    ...base,
    viewportHeight:310,
    anchor:{top:240,bottom:270,left:100,right:500},
    action:{top:80,bottom:118,left:100,right:500},
  });
  assert.equal(out.placement,'top');
  assert.equal(out.anchor,'chip');
  assert.equal(out.top+out.maxHeight,232);
  assert.ok(out.top>=124);
  assert.equal(out.scrollable,false);
});

test('下方被操作栏挡住且上方空间更大时优先向上',()=>{
  const out=layoutDetail({
    ...base,
    anchor:{top:300,bottom:330,left:100,right:500},
    action:{top:350,bottom:386,left:100,right:500},
  });
  assert.equal(out.placement,'top');
  assert.equal(out.anchor,'chip');
  assert.equal(out.top+out.maxHeight,292);
  assert.equal(out.scrollable,false);
});

test('上方操作栏也挡住时改在操作栏上方显示',()=>{
  const out=layoutDetail({
    ...base,
    viewportHeight:400,
    anchor:{top:350,bottom:380,left:100,right:500},
    action:{top:250,bottom:290,left:100,right:500},
  });
  assert.equal(out.placement,'top');
  assert.equal(out.anchor,'actions');
  assert.equal(out.top+out.maxHeight,244);
  assert.equal(out.scrollable,false);
});
