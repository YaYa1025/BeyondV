import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser as LinkeDOMParser} from 'linkedom';
import {
  parseTransactionShell,
  parseOnDemandIndices,
  createTransactionKeys,
  generateTransactionId,
} from '../lib/x-client-transaction.ts';

globalThis.DOMParser = LinkeDOMParser;

const shellHtml = `<!doctype html><html><head>
<meta name="twitter-site-verification" content="AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4v">
<script>var a={0:"ondemand.s"};var x=(f({})[e]||e)+"."+({0:"abc123"})</script>
</head><body>
<svg id="loading-x-anim-0"><path d="M0 0"></path><path d="M0 0C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6"></path></svg>
<svg id="loading-x-anim-1"><path d="M0 0"></path><path d="M0 0C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6"></path></svg>
<svg id="loading-x-anim-2"><path d="M0 0"></path><path d="M0 0C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6"></path></svg>
<svg id="loading-x-anim-3"><path d="M0 0"></path><path d="M0 0C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6C1 2 3 4 5 6"></path></svg>
</body></html>`;
const onDemand = `var w=[1,2,3];(w[13],16);(w[44],16);(w[33],16);`;

test('?? shell ? ondemand ?????',()=>{
  const shell=parseTransactionShell(shellHtml);
  assert.equal(shell.verificationKey,'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8gISIjJCUmJygpKissLS4v');
  assert.equal(shell.onDemandHash,'abc123');
  assert.equal(shell.framePaths.length,4);
  assert.deepEqual(parseOnDemandIndices(onDemand),[13,44,33]);
});

test('?? ID ???????????????? 94',async()=>{
  const shell=parseTransactionShell(shellHtml);
  const keys=createTransactionKeys(shell,onDemand);
  const a=await generateTransactionId(keys,'GET','/i/api/graphql/test/SearchTimeline',1700000000,7);
  const b=await generateTransactionId(keys,'GET','/i/api/graphql/test/SearchTimeline',1700000000,7);
  assert.equal(a.length,94);
  assert.equal(a,b);
  assert.match(a,/^[A-Za-z0-9+/]+$/);
  const different=await generateTransactionId(keys,'GET','/i/api/graphql/other/SearchTimeline',1700000000,7);
  assert.notEqual(a,different);
});
