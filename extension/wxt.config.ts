import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'BeyondV',
    version: '0.1.18',
    // Keep the unpacked extension identity stable when a new version folder is
    // loaded, so chrome.storage.local survives future local upgrades.
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEA1bgjBCJQAG+B5UHVQV8igo9TYQ1p/R53TQuQfW6CfcdcZ0OhjEX/hdIqLR9rlt1D3NbjUeGFOGD6AhAbskevN+WJ6fDXxPVTRcmYwE5ZtJZ3+UAmhxOgKejHDjOdzpel0XTXVdesZrmtNlsJ4DFJayxLxkCdigqRaPVwaWm6cN+olf8NO8RwVf9MnOMxj67JIb28w/RNL+kqSZ/IzUfqRwAcMIvXXsA5pmCmVn6oIZ0h8D36n9DSfE/3JVFb9zGL+b9I11Z2Vxm4Q89s5oe1U3osjTEMe9jYvRd6rJ8eA7dSu8OYxJoIidTtmu9fF4JBQGuLst6OD0NpO2tYJvpyKQIDAQAB',
    content_security_policy:{extension_pages:"script-src 'self'; object-src 'self'" },
    description: '在本机分析 X 帖子、粉丝和关注名单，按账号在本机统计。',
    icons: {16:'v16.png',32:'v32.png',48:'v48.png',128:'v128.png'},
    action: { default_title:'BeyondV', default_icon:{16:'v16.png',32:'v32.png'} },
    side_panel:{default_path:'popup.html?panel'},
    permissions: ['storage','sidePanel'],
  },
});
