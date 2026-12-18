import { readFileSync } from 'node:fs';

const files = [
  'entrypoints/background.ts',
  'entrypoints/popup/main.ts',
  'entrypoints/popup/controls.ts',
  'entrypoints/popup/locale.ts',
  'lib/records.ts',
  'lib/followers.ts',
  'lib/badge.ts',
  'lib/timeline.ts',
  'entrypoints/x-reader.content.ts',
  'entrypoints/x-bridge.content.ts',
  'lib/metrics.ts',
  'lib/preferences.ts',
  'lib/overlay.ts',
  'lib/parse.ts',
  'wxt.config.ts',
  '.output/chrome-mv3/manifest.json',
];

const rules = [
  { name: '主动发起 fetch 请求', re: /(^|[^a-zA-Z])fetch\s*\(/ },
  { name: 'XMLHttpRequest', re: /XMLHttpRequest/ },
  { name: 'sendBeacon', re: /sendBeacon/ },
  { name: 'WebSocket', re: /\bWebSocket\b/ },
  { name: 'EventSource', re: /\bEventSource\b/ },
  { name: '读取 Cookie', re: /document\.cookie/ },
  { name: '读取凭证字段', re: /auth_token|\bct0\b/ },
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
  const lines = text.split(/\r?\n/);
  for (const rule of rules) {
    if (rule.scope && !rule.scope.includes(file)) continue;
    lines.forEach((line, index) => {
      if (!rule.re.test(line)) return;
      failures++;
      console.error(`${file}:${index + 1} 违反规则「${rule.name}」: ${line.trim()}`);
    });
  }
}

if (failures > 0) {
  console.error(`\n合规审计失败：${failures} 项`);
  process.exit(1);
}

console.log('静态规则检查通过。');
