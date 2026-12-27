import { readFileSync } from 'node:fs';

const files = [
  'entrypoints/background.ts',
  'entrypoints/popup/main.ts',
  'entrypoints/popup/controls.ts',
  'entrypoints/popup/locale.ts',
  'entrypoints/popup/index.html',
  'lib/access.ts',
  'lib/browser-support.ts',
  'lib/records.ts',
  'lib/relations.ts',
  'lib/analytics.ts',
  'lib/feedsieve.ts',
  'lib/followers.ts',
  'lib/badge.ts',
  'lib/timeline.ts',
  'lib/reader-channel.ts',
  'lib/reader-wire.ts',
  'entrypoints/x-reader.content.ts',
  'entrypoints/x-bridge.content.ts',
  'lib/metrics.ts',
  'lib/preferences.ts',
  'lib/overlay.ts',
  'lib/detail-layout.ts',
  'lib/parse.ts',
  'lib/tweet-content.ts',
  'lib/post-check.ts',
  'lib/x-request-budget.ts',
  'lib/x-graphql-request.ts',
  'lib/x-api.ts',
  'wxt.config.ts',
  '.output/chrome-mv3/manifest.json',
];

const rules = [
  {name:'动态代码执行',re:/\beval\s*\(|new\s+Function\s*\(/},
  {name:'公开窗口消息通信',re:/window\.postMessage\s*\(/,except:['lib/reader-channel.ts','entrypoints/x-reader.content.ts']},
  {name:'公开 DOM 自定义事件',re:/document\.(?:dispatchEvent|addEventListener)\([^\n]*beyondv:/,except:[]},
  {name:'敏感浏览器接口',re:/\b(?:browser|chrome)\.(?:scripting|cookies|history|webNavigation)\b/},
  { name: '主动发起 fetch 请求', re: /(^|[^a-zA-Z])fetch\s*\(/, except: ['entrypoints/x-reader.content.ts', 'lib/feedsieve.ts'] },
  { name: 'XMLHttpRequest', re: /XMLHttpRequest/, except: ['entrypoints/x-reader.content.ts'] },
  { name: 'sendBeacon', re: /sendBeacon/ },
  { name: 'WebSocket', re: /\bWebSocket\b/ },
  { name: 'EventSource', re: /\bEventSource\b/ },
  { name: '读取 Cookie', re: /document\.cookie/, except: ['entrypoints/x-reader.content.ts'] },
  { name: '读取凭证字段', re: /auth_token|\bct0\b/, except: ['entrypoints/x-reader.content.ts'] },
  { name: '通配主机权限', re: /<all_urls>/ },
  { name: '高危权限 tabs/cookies/webRequest', re: /["'](tabs|cookies|webRequest)["']/, scope: ['wxt.config.ts', '.output/chrome-mv3/manifest.json'] },
  { name: '内容脚本使用 innerHTML', re: /innerHTML/, scope: ['lib/overlay.ts','lib/timeline.ts', 'entrypoints/x-reader.content.ts', 'entrypoints/x-bridge.content.ts'] },
];

let failures = 0;

for (const file of files) {
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    failures++;
    console.error(file);
    continue;
  }
  // These capabilities have a narrow, documented use in the local build.
  for(const [pattern,allowed] of [
    [/\.tabs\.(?:create|remove|update|reload)\b/,[]],
    [/\.storage\.session\b|\.runtime\.sendMessage\b/,['lib/browser-support.ts','entrypoints/background.ts','entrypoints/popup/main.ts','entrypoints/x-bridge.content.ts']],
    [/\bfollowOne\b|\.click\s*\(/,[]],
  ]) if(pattern.test(text)&&!allowed.includes(file)){ failures++; console.error(file,pattern); }
  const lines = text.split(/\r?\n/);
  for (const rule of rules) {
    if (rule.scope && !rule.scope.includes(file)) continue;
    if (rule.except && rule.except.includes(file)) continue;
    lines.forEach((line, index) => {
      if (!rule.re.test(line)) return;
      failures++;
      console.error(`${file}:${index + 1} 违反规则「${rule.name}」: ${line.trim()}`);
    });
  }
}

const feedsieve = readFileSync('lib/feedsieve.ts', 'utf8');
if (!feedsieve.includes("const API_BASE = 'https://api.feedsieve.win';") ||
    !/method:\s*'GET'/.test(feedsieve) ||
    !/credentials:\s*'omit'/.test(feedsieve) ||
    !/referrerPolicy:\s*'no-referrer'/.test(feedsieve) ||
    /method:\s*['"](?:POST|PUT|PATCH|DELETE)['"]/i.test(feedsieve)) {
  failures++;
  console.error('Feedsieve 请求边界不符合只读、无凭据、无来源要求');
}

const popupHtml = readFileSync('entrypoints/popup/index.html', 'utf8');
if (!popupHtml.includes("connect-src 'self' https://api.feedsieve.win") ||
    !popupHtml.includes("img-src 'self' data: https://pbs.twimg.com/")) {
  failures++;
  console.error('popup CSP 未限制到允许的公开图片与 Feedsieve API');
}

const manifest=JSON.parse(readFileSync('.output/chrome-mv3/manifest.json','utf8'));
const pkg=JSON.parse(readFileSync('package.json','utf8'));
const scripts=manifest.content_scripts;
const manifestKey=typeof manifest.key==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(manifest.key)
  ? Buffer.from(manifest.key,'base64')
  : Buffer.alloc(0);
if(manifest.version!==pkg.version||manifest.name.toLowerCase()!==pkg.name||
   manifestKey.length<200||
   manifest.permissions.slice().sort().join()!=='sidePanel,storage'||manifest.host_permissions||
   manifest.externally_connectable||manifest.web_accessible_resources||
   manifest.content_security_policy?.extension_pages!=="script-src 'self'; object-src 'self'"||
   scripts.length!==2||scripts.some(s=>s.all_frames||s.matches.slice().sort().join()!=='https://twitter.com/*,https://x.com/*')||
   !scripts.some(s=>s.world==='MAIN'&&s.run_at==='document_start'&&s.js.join()==='content-scripts/x-reader.js')||
   !scripts.some(s=>s.world==='ISOLATED'&&s.run_at==='document_start'&&s.js.join()==='content-scripts/x-bridge.js')){
  console.error('构建版本、权限或注入范围偏离本地版约定');
  failures++;
}
if (failures > 0) {
  console.error(`\n合规审计失败：${failures} 项`);
  process.exit(1);
}

console.log('静态规则检查通过。');
