import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'BeyondV',
    version: '0.1.2',
    description: '在本机分析 X 页面已加载的帖子、粉丝和关注通知，在本机按账号统计。',
    icons: {16:'v16.png',32:'v32.png',48:'v48.png',128:'v128.png'},
    action: { default_title:'BeyondV', default_icon:{16:'v16.png',32:'v32.png'} },
    side_panel:{default_path:'popup.html?panel'},
    permissions: ['storage','sidePanel'],
  },
});
