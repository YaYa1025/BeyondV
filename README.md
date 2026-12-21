<p align="center"><img src="extension/public/v128.png" width="90" alt="BeyondV 黄色小鸟"></p>

<h1 align="center">BeyondV</h1>

<p align="center"><strong>在 X 上看懂关注变化，找回刷到的热帖，看看最近和谁聊得最多。</strong></p>

<p align="center">
  <a href="https://github.com/YaYa1025/BeyondV/releases/tag/v0.1.18"><img src="https://img.shields.io/badge/BeyondV-v0.1.18-ffe528?labelColor=191919" alt="BeyondV v0.1.18"></a>
  <img src="https://img.shields.io/badge/Chrome-MV3-4285F4?labelColor=191919" alt="Chrome Manifest V3">
  <img src="https://img.shields.io/badge/%E7%95%8C%E9%9D%A2-%E4%B8%AD%E6%96%87%C2%B7English-2EA06F?labelColor=191919" alt="中文和英文界面">
</p>

<p align="center">
  <strong><a href="https://github.com/YaYa1025/BeyondV/releases/download/v0.1.18/BeyondV-0.1.18-feedback.zip">下载 Chrome 安装包</a></strong>　·　
  <a href="#install">安装步骤</a>　·　<a href="#faq">常见问题</a>　·　<a href="https://hcn96doucmlr.feishu.cn/share/base/shrcnyKNXKrHfZPvT46NBKaqzUd">匿名反馈</a>
</p>

BeyondV 是一款给 X（Twitter）用户的 Chrome 扩展。平时刷时间线，在帖子下面就能看浏览量和互动数据。想复盘时，打开浏览器右侧栏，边看原帖边对照榜单。浮窗和侧栏共用同一份记录。

**第一次打开，建议先做两件事。** 在「粉丝」里扫描一次，给以后的关注变化留个起点。然后回到 X 刷几条帖子，打开「榜单」，就能看到刚才那批帖子里哪些浏览量最高。

<p align="center"><a href="#people">粉丝与互关</a>　 /　 <a href="#posts">热帖与对比</a>　 /　 <a href="#insights">互动分析</a>　 /　 <a href="#settings">设置与反馈</a></p>

> 以下截图来自插件的离线演示环境。账号、帖子和数字用来说明功能，不代表真实用户的统计结果。点击图片可放大。

<a id="people"></a>
## 01　谁关注了我，谁又取消了关注？

打开 **粉丝 → 扫描名单**。扫描完成后，点任意一个数字就能查看对应名单。想找某个人，可以直接搜昵称或账号。

<p align="center">
  <img src="docs/readme/followers.png" width="46%" alt="粉丝总览与扫描名单入口">
  &nbsp;
  <img src="docs/readme/mutual.png" width="46%" alt="真互关名单和搜索框">
</p>

**看左图的 1,284 位粉丝。** 其中 418 位和你互相关注，另外 866 位关注了你，但你还没关注他们。旁边的 118 位则相反，你关注了他们，他们没有回关，所以这 118 人不计入粉丝总数。

| 想查什么 | 点哪里 | 能确认什么 |
| --- | --- | --- |
| 谁和我互相关注 | 真互关 | 当前双方都关注了对方 |
| 我关注了谁，对方没关注我 | 对方未回关 | 只说明当前关系，无法据此判断对方以前是否关注过你 |
| 谁关注了我，我还没关注 | 我未回关 | 可以逐个查看资料、加备注或回关 |
| 以前互关的人里，谁取消了关注 | 取关了我 | 过去曾互关，现在你仍关注对方，对方已不再关注你 |

**为什么第一次显示「—」？** 第一次完整扫描只记录当时的关系。等关系发生变化后再完整扫描，才有依据判断谁取关了你。扫描中断时，缺失的名单不会被当成取关记录。

<a id="posts"></a>
## 02　今天刷到的帖子，哪条最值得回看？

在 X 时间线上点击帖子下方的数字，展开浏览和互动详情。想找回刚才滑过去的帖子，打开 **榜单 → 本机样本**，再点帖子旁的箭头回到原帖。

<p align="center">
  <img src="docs/readme/rank.png" width="46%" alt="本机今日热帖榜单">
  &nbsp;
  <img src="docs/readme/compare.png" width="46%" alt="同一批帖子中蓝 V 与未标记作者的浏览量对比">
</p>

左图的三条帖子里，第一条有 **8,520** 次浏览。右图按作者标记把同一批帖子分成两组。两条蓝 V 帖子合计 9,780 次浏览，另一条未标记帖子有 3,150 次浏览。

如果你关心的是「平均每条帖子表现如何」，就要看下一行的 **平均浏览**。这里是 4,890 对 3,150。样本只有三条，适合回看具体帖子，不能据此判断整个 X 上哪一类账号表现更好。

| 使用场景 | 入口 | 数据范围 |
| --- | --- | --- |
| 找今天看过的热门内容 | 本机样本 → 调整范围 | 可区分已加载和已浏览，只有发布时间、浏览量可靠的帖子才参与排名 |
| 看哪些帖子还在涨 | 本机样本 → 最近增长 | 最近一小时有增长，且两次读数间隔不超过一小时 |
| 找时间线以外的选题 | X 全站热帖 | 查看 FeedSieve 公开聚合榜的实时飙升或 24 小时热帖 |
| 找值得研究的作者 | 最热博主 | 可按中位浏览、破圈力、爆款率或收藏率排序 |

<a id="insights"></a>
## 03　谁经常和我互动？

打开 **分析 → 互动圈**。图里围绕中心排列的是近期互动对象。下方能分别查看收到和发出的互动，以及回复、引用、提及和转推次数。

<p align="center">
  <img src="docs/readme/analysis.png" width="46%" alt="近 30 天互动圈和导出入口">
  &nbsp;
  <img src="docs/readme/tree.png" width="46%" alt="按关注关系分组的关系树">
</p>

- **互动圈**按近 30 天读取到的互动次数排序，图中最多展示 8 个头像。想分享排行，可下载前 20 名图片。要自己筛选，可导出包含全部已保存互动用户的 CSV 表格。
- **关系树**按关注关系分组。先看对方在哪个分组，再回到「粉丝」里搜索账号，就能核对具体关系。
- **变化和长时间线**用完整扫描记录追踪粉丝数量、互关变化和具体事件。想回忆某次变化发生在哪两次扫描之间，可以从这里查。
- **趣味和账号估值**根据本机样本生成个人画像和趣味评分。估值不代表实际成交价格。

<a id="install"></a>
## 安装与升级

1. 在 [发行版页面](https://github.com/YaYa1025/BeyondV/releases/tag/v0.1.18) 下载 **BeyondV-0.1.18-feedback.zip**。页面下方的两个 `Source code` 文件是源码。
2. 把安装包解压到长期保留的文件夹。打开文件夹，确认能直接看到 `manifest.json`。
3. 在 Chrome 地址栏输入 `chrome://extensions/`，开启右上角的 **开发者模式**。
4. 点击 **加载已解压的扩展程序**，选择上一步包含 `manifest.json` 的文件夹。
5. 登录 [X](https://x.com/) 并刷新时间线。点击 Chrome 工具栏的扩展程序图标，找到 **BeyondV**，可以顺手将它固定到工具栏。

**升级前先备份。** 在设置里点 **导出完整备份**，保存好文件。升级后先核对历史名单。需要恢复时，在设置里导入备份，再检查扫描历史和互关记录。

<a id="settings"></a>
## 04　调整显示，提交反馈

<p align="center">
  <img src="docs/readme/feedback-settings.png" width="46%" alt="设置右上角的意见反馈入口">
  &nbsp;
  <img src="docs/readme/feedback-form.png" width="46%" alt="飞书匿名反馈表单">
</p>

| 想调整什么 | 操作 |
| --- | --- |
| 边刷边看榜单 | 点浮窗右上角的侧栏按钮，再点一次对应的浮窗按钮即可切回 |
| 暂停记录 | 点右上角的暂停按钮，恢复时点播放按钮。升级会保留暂停状态 |
| 改变帖子的数字标签 | 在「设置 → 显示与提醒」里选标签主题、浏览量位置和流速单位 |
| 反复使用同一套筛选条件 | 打开「设置 → 高级筛选」，填好条件和方案名后应用。同名保存会更新原方案 |
| 提交问题或建议 | 点「设置 → 意见反馈」，在新标签页中填写[飞书匿名表单](https://hcn96doucmlr.feishu.cn/share/base/shrcnyKNXKrHfZPvT46NBKaqzUd) |

反馈时写清楚在哪个页面、点了什么、期待看到什么、实际出现了什么。截图、版本和联系方式均可选填。上传前请遮住账号和私信，别附上完整备份。

<a id="faq"></a>
## 常见问题

<details>
<summary><strong>本机榜单为什么是空的？</strong></summary>

先确认当前浏览器已经登录 X，插件没有暂停。刷新时间线，滚动浏览几条带发布时间和浏览量的帖子。再到「榜单 → 调整范围」检查时间和筛选条件。刚开始只有一次读数时，「最近增长」可能仍然为空。

</details>

<details>
<summary><strong>为什么「已加载」比「已浏览」多？</strong></summary>

X 会提前加载还没滚动到的帖子。帖子进入屏幕，显示面积达到判定要求才计入已浏览，连续停留 2 秒才算深度浏览。切到后台或暂停会重置停留计时。

</details>

<details>
<summary><strong>数据保存在哪里？哪些操作会联网？</strong></summary>

帖子、名单、备注和历史记录保存在当前浏览器的扩展存储中。帖子、名单、总数和历史摘要默认保留 90 天，设置里可调整为 1–365 天。

扫描会通过当前登录的 X 页面读取名单和互动记录。公开榜单从 FeedSieve 获取，不附带 X 登录凭据或本机名单。点击意见反馈才会打开飞书，插件不会自动把账号、帖子、名单或版本传给表单。

</details>

<details>
<summary><strong>扫描会自动关注或取关别人吗？</strong></summary>

扫描只读取数据。手动点击「关注」「回关」或「取关」会使用当前登录的 X 账号执行真实操作。操作前请核对页面上的账号和目标用户。

</details>

---

[隐私说明](PRIVACY.md) · [详细使用与开发说明](extension/README.md) · [第三方许可](extension/public/THIRD_PARTY_NOTICES.txt) · [版本记录](https://github.com/YaYa1025/BeyondV/releases)
