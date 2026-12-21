import test from 'node:test';
import assert from 'node:assert/strict';
import {createBridgeWire,createReaderWire} from '../lib/reader-wire.ts';

class Hub {
  constructor() {
    this.events=new EventTarget();
    this.endpoints={};
    this.sent=[];
    this.origin='https://x.com';
    this.source=new MessageChannel().port1;
  }
  endpoint(name) {
    const hub=this;
    const endpoint={
      name,
      crypto:globalThis.crypto,
      CustomEvent:globalThis.CustomEvent,
      Uint8Array:globalThis.Uint8Array,
      btoa:globalThis.btoa,
      atob:globalThis.atob,
      addEventListener(...args) { return hub.events.addEventListener(...args); },
      removeEventListener(...args) { return hub.events.removeEventListener(...args); },
      dispatchEvent(event) { return hub.events.dispatchEvent(event); },
      postMessage(data) {
        hub.sent.push({from:name,data:structuredClone(data)});
        hub.inject(name==='bridge'?'reader':'bridge',data);
      },
    };
    this.endpoints[name]=endpoint;
    return endpoint;
  }
  inject(target,data) {
    const endpoint=this.endpoints[target];
    queueMicrotask(()=>{
      const event=new MessageEvent('message',{
        data,source:this.source,origin:this.origin,
      });
      endpoint.dispatchEvent(event);
    });
  }
}

function b64url(bytes) {
  return Buffer.from(bytes).toString('base64url');
}

async function encryptedEnvelope(keyHex,direction,aadDirection,sequence,message) {
  const key=await crypto.subtle.importKey(
    'raw',Buffer.from(keyHex,'hex'),{name:'AES-GCM'},false,['encrypt'],
  );
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const plain=new TextEncoder().encode(JSON.stringify({sequence,message}));
  const encrypted=new Uint8Array(await crypto.subtle.encrypt(
    {name:'AES-GCM',iv,additionalData:new TextEncoder().encode(aadDirection)},
    key,
    plain,
  ));
  return {
    source:'beyondv',type:'wire',dir:direction,
    iv:b64url(iv),data:b64url(encrypted),
  };
}

async function waitFor(check,timeout=1500) {
  const until=Date.now()+timeout;
  while (!check()) {
    if (Date.now()>until) throw Error('wire timeout');
    await new Promise(resolve=>setTimeout(resolve,10));
  }
}

test('加密通信拒绝重放、伪造、错方向、非法 IV 与篡改密文',async()=>{
  const previousWindow=globalThis.window;
  const previousLocation=globalThis.location;
  const hub=new Hub();
  try {
    globalThis.window=hub.endpoint('bridge');
    globalThis.location={origin:hub.origin};
    const bridge=createBridgeWire();
    let bridgeKey='';
    hub.events.addEventListener('beyondv-wire-bridge-key',event=>{
      bridgeKey=event.detail;
    });
    globalThis.window=hub.endpoint('reader');
    const reader=createReaderWire();
    globalThis.window=hub.source;
    const bridgeEvents=[];
    const readerCommands=[];
    bridge.onMessage(message=>bridgeEvents.push(message));
    reader.onMessage(message=>readerCommands.push(message));

    reader.send({kind:'event',name:'session',payload:'{"revision":1}'});
    await waitFor(()=>bridgeEvents.length===1);
    const original=hub.sent.find(row=>row.from==='reader')?.data;
    assert.ok(original);
    assert.match(bridgeKey,/^[0-9a-f]{64}$/);

    const beforeWrongKind=hub.sent.length;
    reader.send({kind:'command',name:'session',payload:'{}'});
    bridge.send({kind:'event',name:'ping',payload:'{}'});
    await new Promise(resolve=>setTimeout(resolve,40));
    assert.equal(hub.sent.length,beforeWrongKind);

    const wrongAad=await encryptedEnvelope(
      bridgeKey,'toBridge','beyondv-wire-v1:toReader',2,
      {kind:'event',name:'wrong-direction',payload:'{}'},
    );
    const wrongKind=await encryptedEnvelope(
      bridgeKey,'toBridge','beyondv-wire-v1:toBridge',3,
      {kind:'command',name:'wrong-kind',payload:'{}'},
    );
    hub.inject('bridge',wrongAad);
    hub.inject('bridge',wrongKind);

    hub.inject('bridge',original);
    hub.inject('bridge',original);
    hub.inject('bridge',{...original,dir:'toReader'});
    hub.inject('bridge',{...original,iv:'AA'});
    hub.inject('bridge',{...original,data:original.data.slice(0,-4)+'AAAA'});
    hub.inject('bridge',{
      ...original,
      iv:'A'.repeat(100),
      data:'A'.repeat(12_000_100),
    });

    const forgedKey=await crypto.subtle.generateKey(
      {name:'AES-GCM',length:256},false,['encrypt'],
    );
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const plain=new TextEncoder().encode(JSON.stringify({
      sequence:99,
      message:{kind:'event',name:'session',payload:'{"revision":99}'},
    }));
    const forged=await crypto.subtle.encrypt({name:'AES-GCM',iv},forgedKey,plain);
    hub.inject('bridge',{
      source:'beyondv',type:'wire',dir:'toBridge',
      iv:b64url(iv),data:b64url(forged),
    });
    await new Promise(resolve=>setTimeout(resolve,80));
    assert.equal(bridgeEvents.length,1);

    reader.send({kind:'event',name:'session-owner',payload:'{"account":"alice"}'});
    await waitFor(()=>bridgeEvents.length===2);
    assert.deepEqual(bridgeEvents.map(row=>row.name),['session','session-owner']);

    bridge.send({kind:'command',name:'ping',payload:'{}'});
    await waitFor(()=>readerCommands.length===1);
    assert.equal(readerCommands[0].name,'ping');

    const largePayload='\u4e2d'.repeat(3_100_000);
    bridge.send({kind:'command',name:'large',payload:largePayload});
    await waitFor(()=>readerCommands.length===2,5000);
    assert.equal(readerCommands[1].payload.length,largePayload.length);
  } finally {
    globalThis.window=previousWindow;
    globalThis.location=previousLocation;
  }
});
