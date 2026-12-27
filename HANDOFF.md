# HANDOFF

## 踩过的坑

- **help.x.com 抓不到**：`help.x.com/en/using-x/...` 对 WebFetch 和 r.jina.ai 都返回 403（「Enable JavaScript and cookies to continue」）。核实 X 规则时直接用 `docs.x.com`，那里有可抓取的 Markdown 和 `llms.txt` 索引。不要把帮助中心页面当可用依据。
- **X API 计费假设已过期**：规划阶段写的「每月 10 或 30 美元仅供未来讨论」来自旧订阅模式。2026-02-06 起改为按量付费、无免费档，帖子读取 $0.005/条、用户读取 $0.010/个。涉及成本的判断先读官方 pricing 页，不要沿用旧数字。
- **`verified_type` 没有 `none`**：官方数据字典示例只列 `blue`、`business`、`government`。「无标记」是从缺值推断的，不是官方返回的字符串。实现前需实测确认。
- **Chrome 内容脚本的存储陷阱**：内容脚本里调用网页存储 API 访问的是宿主页面（x.com）的存储，不是扩展自己的。观测记录要写 `chrome.storage` 或扩展页面 IndexedDB，否则用户清网站数据就没了。
- **`alarms` 不会唤醒休眠设备**：错过的闹钟在设备醒来后补触发，不能保证定时采样按时发生。规划自动监控时不要假设准点。
- **GitHub 上的热门 boilerplate 已归档**：`Jonghakseo/chrome-extension-boilerplate-react-vite`（4,884 星）已于 2025-10-27 归档，很多教程还在推荐它。新项目用 `wxt-dev/wxt`（活跃、MIT、原生 sidepanel 是一等入口）。
- **Control Panel for Twitter 没有许可证**：`insin/control-panel-for-twitter` 虽活跃且 2,735 星，但 `license: null`、无 LICENSE 文件——只能学思路，不能复制代码。选型前先查许可证，不要只看星数。
- **商店上架不等于 X 许可**：`hovercraft` 等读取 X 页面的扩展上了 Chrome Web Store，但商店审核与 X 开发者条款是两回事，不能当合规依据。
- **同类插件的许可证差异**：`mileson/xguru` 功能最像但为 AGPL-3.0-only，不能并入可能商业化的 BeyondV；`yetone/rewind-for-x`（观测/看见过判定）、`liyupi/yupi-x-helper`（从页面读 views.count）、`nana-ai-diary/x-blue-growth`（流速分档）都是 MIT，可作读取层参考。详见 `docs/四个插件调研.md`。
- **「零额外请求」是作者主张不是 X 许可**：多个扩展宣称只读页面已有数据所以无封号风险；这恰好是需要向 X 确认的问题，已补进 `docs/许可确认.md` 的问题 1。
- **书面许可可能拿不到（2026-12-17 官方社区答复）**：X 人员明确说自助应用不发书面批准、没有私下用途审核通道，只要遵守政策就不需要批准；谈例外走 Enterprise 意向表（会问预算）。所以不要无限期等「书面许可」，改为自己把合规边界做成自动检查。详见 `docs/许可确认.md` 第 0 节。
- **不想写邮件的替代**：展示规范问题可走官方 [Policy Support 表单](https://help.x.com/forms/platform)（我这边抓取 403，按实际页面为准），或把问题并进 Enterprise 意向表，一封邮件都不用发。
- **数据源五种读法**：React 内部状态（yupi）、只读拦截页面 GraphQL（xguru/feedsieve）、只读 DOM 观察（rewind）、用户主动滚动让 X 自己加载、自有后端仅次要功能。核心指标都不用官方付费接口。详见 `docs/数据源方案对比.md`。
- **FeedSieve 验证技术选型**：它同为 WXT + React 19 + TS + MV3，并把数据读取（x-adapter）与纯指标（metrics）拆成带单测的包，和我们的结构一致；它专门处理 2026-12 新版 x-web 的流式 SSR 内联 `<script>` 只读解析。

## 当前状态

用户选择按建议执行 A+C：A 是低成本官方许可确认，材料在 `docs/许可确认.md`，**尚未提交**。用户不想写邮件，替代方案是把四个问题并进 Enterprise 意向表（网页表单），或用 Policy Support 表单问展示规范——一封邮件都不用发。另据官方社区答复，自助应用拿不到书面批准，因此不要把等待当成策略；改为自行落实合规边界。C 是本地算法验证，`verify/algorithms.mjs` 用手工样例跑通 14/14，见 `docs/算法验证.md`。

另完成 GitHub 开源方案调研（`docs/开源方案调研.md`）：建议后续用 WXT 做 MV3 + 原生侧栏底座，Hovercraft 只作悬停读页面数据的参考（去掉其写入接口），twitter-api-v2 仅路线 B 用；不要从已归档 boilerplate 起步，也不要抄无许可证的 Control Panel。

已按建议组合搭出 WXT 本地原型 `extension/`（见其 README）：MV3，manifest 仅 `storage` + `sidePanel`，无 x.com 主机权限；算法层从 `verify/algorithms.mjs` 移植；榜单/对比/设置三页用手工样例。`npm run typecheck` 与 `npm run build` 均通过，样例自检得到 10 帖 / 2 条有增长依据 / 对比 2/3 帖数与 80% 浏览，与验收数字一致。

用户另给四个同类插件，已核实并写入 `docs/四个插件调研.md`：技术拼图基本齐了（浏览量读 `views.count`、看见过判定、流速分档、粉丝数补充都有 MIT 实现）；AGPL 的 xguru 只能看思路；**法律结论不变**，「零额外请求所以零封号」是作者主张不是 X 许可，已把这个问题补进许可询问。WXT 栈不换，UI 层保留，读取层将来参考 MIT 实现。

**用户明确的产品原则（2026-12-17）：不要手工录入页，尽量少手动。** 曾短暂加过录入页，已按用户要求撤回，恢复三页固定样例版本。因此「自动取数」就是核心，而它正卡在 X 书面许可上——不要再用手工录入来绕过这个问题。算法层与数据源解耦，许可到位后可直接接页面读取层。

用户选「务实路线」：不提交许可询问，自行落实合规边界。读取层已实现，见 `extension/README.md` 与 `docs/读取层设计.md`（状态已改为已实现）。

实现要点：MAIN world `x-reader.content.ts` 只读观察 X 自己的 GraphQL 响应（patch fetch 后 clone 读取，不改请求/响应）；ISOLATED `x-bridge.content.ts` 用 `lib/parse.ts` 消毒归一化，按 postId+采样时间去重、90 天保留、3000 条上限，IntersectionObserver 按「露出过半」记看见时间；侧栏改读捕获数据，**无数据显示空状态，不用演示数据填充**。

已验证：`npm run test`（解析层 6/6）、`typecheck`、`build`、`audit` 全通过；manifest 仅 `storage` + `sidePanel`。

**实测进展（2026-12-17）**：用户在 ego 浏览器打开侧栏，三页 UI 渲染正常但榜单为空。用 ego CDP 抓到真实 `HomeTimeline` 响应（325 KB），发现 X 当前把 `views.count` 返回为字符串、用户信息在 `core` 与 `relationship_counts`（旧解析器提取 0 条）。已修复 `lib/parse.ts` 并加回归测试：真实响应可提取 39 条九项字段；7/7 单测、typecheck、build、audit 全通过。

**关键发现**：ego 浏览器的 X 页面里没有我们的内容脚本（`__beyondv` 标记缺失，配置目录也无本扩展），说明用户装扩展的浏览器与刷 X 的浏览器不是同一个，或加载失败。必须让扩展和 X 在同一个浏览器实例里。

未做：完整端到端验证、七天试用、商店发布、任何付费。React Fiber 读取未实现；转帖跳过；`/home` 不区分推荐与关注。

## 2026-12-17 · ego 实测修复记录（当日新增）

- **内容脚本「装了却没跑」的真实原因**：本地未打包扩展在多次重建后，浏览器仍持旧注册快照；重建后必须在扩展管理页点「重新加载」再按 F5，内容脚本才生效。行为证据：页面 dataset 标记 `bvBridge`/`bvReader` 都为 `"1"` 时才真正在跑。
- **`String(window.fetch).includes('__beyondv')` 是假阴性**：标记不在包装函数源码里，永远返回 false。用 dataset 标记判断，不要用这行。
- **ego 浏览器会让页面层网络钩子失效**：ego 自己的 `xhr_bridge.js` 在最外层转发 X 的网络请求（持有原生 fetch/XHR 引用，绕过所有页面层包装）。控制台实测：在最外层装 fetch/XHR 监听，滚动整个时间线仍捕获 0 个 `/graphql/` 请求；但页面数据照常更新。因此 **DOM 读取是 ego 里唯一可靠路径**，fetch 钩子仅作为普通 Chrome 的备用。
- **X 广告帖没有 `<time datetime>`**：DOM 读取靠「必须有 time 元素」自动跳过广告，验证有效（两条广告均被跳过）。
- **DOM 字段实测可用**：`time[datetime]` 精确发布时间；`aria-label` 提供 "12,908 views" / "251 Likes" / "8 replies" / "23 reposts"（中英界面都要解析，含 万/亿/K/M）；`svg[data-testid="icon-verified"]` 判断蓝 V；粉丝数不在时间线 DOM，按设计显示「—」。
- **采样策略**：DOM 每 3 秒扫描，仅当视图数变化时追加一次观测（`lastViews` 内存表 + 启动时从 storage 回填），避免重复行把增长榜算坏。
- **2026-12-17 03:5x 实测结果（ego）**：扩展重载后刷 x.com，侧栏「总浏览量」榜出现 7 条真实帖子（971,949 / 127,778 / 73,023 …），互动率与发布均速正常；「最近增长」需同帖第二次观测，继续刷帖后自动累积。10/10 单测、typecheck、build、audit 全通过。
- **ego 的 `chrome://extensions` 实为 `ego://extensions`**；站点访问权限显示为勾选但只读（checked/disabled），属正常，不影响注入。
## 2026-12-17 · V0.1 联调收尾（追加）

- **对比页原本只读演示数据**：`compareSet()` 过滤 `source === 'compare-demo'`，真实运行时永远为空。已改为取每个帖子最新一次观测（`latestPerPost`），并处理 eligible=0 的除零边界（显示「暂无可比较样本」），排除样本数与提示文案改为动态。
- **徽标「不连 X」易被误解为连接失败**：已改为「只读」。
- **验收 T08「能返回正确原帖」**：榜单卡片帖子编号改为可点击链接，新标签页打开 `https://x.com/{username}/status/{id}`。
- **扩展重载后旧内容脚本报 `Extension context invalidated`**：IntersectionObserver 仍在向失效上下文写 storage。已在 accept/store/markSeen/扫描定时器加入 `browser.runtime.id` 存活检查，静默跳过。
- 早期真实页面测试使用的账号和具体读数已省略。历史结果不代表新版已通过真实账号验收。
- **注意**：对比页蓝色占比 100% 是当前信息流样本构成（蓝 V 居多），不是 bug；样本量变大后会变化。粉丝覆盖显示 0/N 是设计内缺失（时间线 DOM 无粉丝数）。
- **原生侧栏 vs 标签页**：侧栏页签在独立标签页打开时，x.com 标签不可见 → 扫描暂停（visibilityState 门控）。日常试用要点工具栏图标开原生侧栏，让 X 保持可见，采样才会持续。
## 2026-12-17 · 02 离线回归

- 当前版本已移除 MAIN 脚本，旧诊断标记不再适用。新版以当前窗口活动标签页返回的账号、检查时间及本地记录为准。用户的 ego 未重新加载。
- 同帖的浏览量观测时间、互动更新时间、粉丝补齐时间必须分开。清除和暂停与采样共用后台写入队列，否则可能恢复已清除的记录。
- Playwright 拦截合成页时放行扩展内部资源。后台标签页截图需等待动画结束，避免截到透明的第一帧。跨账号测试允许两个账号看过同一作者，应检查各自独有的帖子和粉丝数据。
- 最新状态见 docs/02离线验收.md。尚未进行真实环境验收或七天试用。

## 2026-12-17 · 账号识别补丁

- 右键复制的完整地址不能证明页面 href 属性原本带域名。离线确认旧逻辑丢弃完整地址，并且昵称出现 @ 提及时不能对整段菜单做非精确匹配。现在只读本人导航和完整账号字段，排除帖子，冲突时不写入。
- verify/offline.py 新增 viewer 测试，覆盖带域名、参数、中文导航、按钮说明、昵称、文章内链接、外站与冲突。02-sha256.txt 对应上个构建。本补丁重新构建，尚未在用户的 ego 加载或实测。

## 2026-12-17 · 首页读取补丁

- “检查”时间只表示扫描结束。新增 verify/offline.py 中的 probe，旧版合成页 5 条全漏。改用原帖时间链接定位帖子，作者标识缺失则认证未知，保留组合标签中的千分位并支持同帖 analytics 可见数字。外层包装和引用卡片须分开处理。
- 验证图见 verify/screens/feed-variants.png、feed-partial.png。混合结构中原帖 19 显示 12,000，未取引用帖 99,999。未操作用户 X 或重载 ego；真实页面原因待看新版的本屏状态。

## 2026-12-17 · 新版首页读取

- 部分首页只有普通 article、作者栏原帖链接和互动按钮。不要把 data-testid 与 time[datetime] 当成强制条件。测试样本见 verify/fixtures，第三方许可随扩展分发。
- 预加载的节点在插入时绑定账号，进入视野才记录数字。切换账号后，旧节点不应归给新账号。外层 div[role=article] 内的引用不能作为独立帖子收录。
- 读取层新增 MAIN 脚本，仅补充匹配帖子的计数，没有恢复网络拦截。新版需要重载扩展再刷新 X。清单和实测见 docs/02离线验收.md 末节。

## 2026-12-17 · 03 方案 C 与折角 V

- 入口为 extension/.output/chrome-mv3。只在离线 Edge 验证，未接管用户的 X。粉丝页需本人路径和 userFollowIndicator；推荐卡昵称和简介可能包含“关注了你”，不能据此认定关系。页面先改地址再替换卡片时，仍须按插入时的路径与账号拦截残留名单。
- 通知昵称、事件、时间可能紧贴成一段。解析单人通知时需隔离昵称和时间，不能靠英文单词边界。没有可用通知时间只记录首次发现。离线复现见 verify/offline.py。真实账号需另查标记结构、通知覆盖、认证和粉丝数。

## 2026-12-17 · 04 自动读取粉丝首屏

- 用户允许打开 X 自动加载一次自己的粉丝页，禁止定时轮询。新文档或切号确认后临时创建后台标签页，只读首屏，原页与目标页身份须一致。本人粉丝页直接读。暂停、冲突、用户接管和关闭选项须阻断旧结果。无可读通知时只表示发现时间。旧方案中零额外页面请求的描述不适用于开启此选项时。
- 切换时重置侧栏缓存期限，冲突期间插入的卡片在冲突消失后也不能认领。新版图标可能仅有 SVG use 引用。本人页可识别精确账号链接旁的关系文字，不用昵称或简介判断关系。
- Edge 浏览器新建后台页的首次导航可能绕过 Playwright 路由。verify/auto_followers.py 使用独立临时浏览器配置、本机回环服务和临时证书，仅测试进程内映射，不需真实登录。末轮本机模拟首屏 970 ms，verify/offline.py 切换缓存账号 120 ms。21 项单测、类型、构建、静态审计、两套离线回归通过。独立审查仅静态，未在用户 ego 或真实账号复验。截图中的保存错误尚无原始异常，现已区分配额、写入、连接问题。
- 04 本地包 SHA256 为 b5aed849e98cc35afc39a000db9d7562d092fb3d774a78ebfa32fda46724dfa4。

## 2026-12-18 · 05 卡包侧栏
- 用户允许侧栏加载 X 官方头像。只接受 pbs.twimg.com/profile_images/ 下的头像，缺失或失败显示首字。切换作者且浏览量不变时，合并旧观测需显式清除旧头像，见 records.test.mjs。
- 05 本地 ZIP 的 SHA256 为 ec9e0a910674e60cd8603dd4a240bd7fc2cce7183e1170eecefad3364d220e0e。解压后与构建文件逐个核对，临时 Edge 离线加载六张模拟头像，验证三态标签、详情及返回。未在真实 X 账号验证头像跨域响应。重新打包前先构建并跑两套离线回归。

## 2026-12-18 · 04 正式研发 V0.1.0

- 阶段编号与历史包编号不同。03 通过的是 05 卡包版，04 正式研发的固定版本见 docs/验收标准.md。当前目录没有 Git 基线，交付后构建会覆盖 chrome-mv3，复测用单独解压目录。测试脚本用 BEYONDV_EXTENSION 指定路径。
- 首次安装为暂停状态，测试在隔离配置内启用。扩展页的字符串求值会被内容安全策略阻止，等待条件改用 Playwright 直接求值轮询，不放宽页面安全策略。
- 多个节点可以对应同一帖。按节点分别算停留，按帖子保留最高层级。认证粉丝链接不能作为总粉丝数。父帖编号缺失不能判定为直接回复。今日已读数与筛选结果分开显示。
- 验收注意真实 X 的虚拟滚动、原页插入后的布局、回复关系覆盖、长时间滚动开销和容量。启用后会读取已加载且可识别的帖子，默认展示进入屏幕的样本。历史帖子按账号整批读写，未验证高负载下性能。

## 2026-12-18 · V0.1.1

入口改为 popup.html。工具栏浮窗关闭后原页面脚本仍在，单人回关由扩展后台执行。离线 Edge 未激活的标签也可能报告 visible，不能只凭 document.hidden 判断接管。用标签激活事件、焦点、可见性和执行前复核。回关不能只看页面第一次乐观更新，要重载核实。真实 X 的 UserName、userFollowIndicator 与含唯一账号的按钮标签仍待验证。

## 2026-12-18 · V0.1.2

- 总粉丝数与粉丝名单分开请求：`loadTotal` 在后台打开本人主页读取粉丝链接，`total:账号` 单独存储。`totalRequested` 与名单 `requested` 分离，暂停、清除、切换自动同步时重置。不要合并回同一个状态位，否则从本人粉丝页进首页会一直不读总数。读取失败不会自动重试，需暂停恢复或切号；这是为避免解析失败时每 3 秒反复开后台标签。
- 浮窗与右侧栏共用 popup.html：`layout` 消息同时改 action popup 和 sidePanel 行为。切换必须由用户点击触发，`sidePanel.open` 需要用户手势。离线验证用 CDP 附到弹窗目标点击按钮，不能用普通页面 `chrome.extension.getViews` 代替真实侧栏。
- 六套标签主题只在原页 chips 上生效（chips.css 的 `.bv-tags.skin`），设置页预览与真实 chips 共用 class；新增主题时两处要同步。浏览量位置只影响原页增强，不影响侧栏榜单。
- 帖子详情改为绝对定位浮层，展开时不再把后续帖子挤走；固定高度卡片里不要再插展开块。互动统计口径按「本机已看到的原帖和一级回复」限定，父帖本身是回复时不计数，文案已与实现一致。
- 0.1.2 ZIP SHA-256 为 d0bbb0d80e3c5a72692169badb1010326ca66863b54da94676ed736a4f4b7b59。28 项单测、类型、构建、审计和解压版两套离线回归通过。未在真实 X 验证总数解析和主题观感。

## 2026-12-18 · GitHub 同步

- 已建立私有仓库。登录身份、内部地址和代理信息不写入交接材料。历史提交和旧包未更改，暂不公开仓库。
- 本次仅本地修复。提交、推送、真实账号测试和发布均需另行授权。
- 以后更新：改完代码 → 重新构建并跑回归 → 需要时用 `git add -f extension/.output/<zip>` → `git commit` → `git push`。

## 2026-12-18 · 0.1.5 关注变化

- 本机参考文件及来源见 artifacts/references-015/README.md，未打包或纳入 Git。两款互关工具是分发脚本，未直接复制到扩展。
- relations:用户名 与 people:用户名 分开。只有两份列表均完整、前后准确总数一致、关系标记无冲突才写入。主栏空状态需连续两次明确无人，不能用侧栏、加载错误、单次 0 或未发现卡片判断掉粉。仅按编号对比最近两次成功名单。
- 无头 Edge 可能让后台页的 document.hidden 为 false。检查扩展创建的临时页、标签页激活、接管及身份，禁止将单一可见性信号作为关闭授权。离线测试比较扫描前后相同页面集合，避免前面模拟 204 留下的无归属页影响判断。
- 仍缺真实 X 验收。0.1.5 本地 ZIP SHA-256 为 1e6fa4221d1bc7d16f91b6d4badfd1d52cb97b0b958bfe481bfab6708c223234。

## 2026-12-18 · 0.1.6 刷新同步

- 0.1.5 缺少 syncEnabled 时按关闭处理。0.1.6 在设置、内容页、后台和保存总数或热点时共用 syncOn。新键优先，缺失时保留旧 autoFollowers:false。测试不能先打开设置启用同步再验证默认行为。
- verify/auto_followers.py 在浮窗打开前验证启动和刷新两次入库、滚动位置不变、同分类话题、暂停恢复时旧请求晚到。帖子榜首屏无可读样本时临时使用已加载样本，不修改真实浏览深度。热点只保留本地当天的最近一次成功读取。
- 最终 ZIP SHA-256 为 62da68208f47644d5ce8b0cde3a1c76a315c021141766f3caf43b548883b8d5f。离线样本无法证明真实 X 热点页的路由、卡片及账号可用性，仍需真实环境验收。

## 2026-12-18 · 0.1.7 手动扫描

- 已取消 0.1.6 刷新后台同步。即使旧配置开启，刷新和切号也不会主动打开临时页。粉丝首页与关注变化共用 scanLists，完整扫描时将名单、粉丝卡和总数一起更新。缺精确总数或单表超过 3000 人，仅尝试总数和首批，不能作为完整历史。
- 临时页每次有新成员便重置空转次数，不能固定 240 次滚动。迟到的热点回包需匹配原扫描。离线测试未覆盖真实 X、大号和热点乱序网络。

## 2026-12-19 · 0.1.8 粉丝、榜单和对比

- 用户授权仅复用已登录浏览器只读检查首页与本人粉丝页。新版 X 粉丝卡在 main ul > li > [role=link]，不一定有 UserCell 或数字按钮。首屏未稳定时 14 张卡仅 9 张能匹配编号，稳定后 17/17 匹配（蓝 V 10，未标记 7）。未读到有效卡片前不滚动。缺计数或名单过大时仍分批保存粉丝，不替换完整历史。上限 5000。
- 首页互动栏缺少浏览量时，按帖子和作者编号匹配 Relay 片段，再与页面链接核对。开发中用只读函数匹配了 7 条带原帖链接的帖子。榜单和对比在默认样本无结果时均显示已加载样本。热点只新增明确的 trend_click 链接兼容，未在真实热点页验收。
- 独立审查与复审完成。最终 ZIP SHA-256 为 b78ad980b3676f6be8f68ddac0281615f158348bf866ae17c6373d27c5cab1f1，14 个文件与构建、解压目录一致。37 项单测和两套解压版离线回归通过，截图在 extension/.output/screens018。3,282 人为模拟分页用例。未重载用户正在使用的扩展，未实扫完整账号，未发布。

## 2026-12-19 · 0.1.9 新版 X 兼容

- X 同一账号会出现两种首页和名单结构。实测 UserCell 主栏 36 张中有 3 张含额外站内账号链接。用卡片 @用户名和操作按钮目标交叉核对，简介链接不能单独决定归属。按钮还指向旧账号时跳过。首次未核全时显示本地收录和已知关系，不据此推断取关。
- 首页补充从 like/unlike 节点匹配原帖浏览量，侧栏支持 trend 卡片和 trend_click 链接。只读运行解析函数观察到 4/4 条有原帖链接的帖子、4/4 张热点卡片、36/36 张主栏粉丝卡片。未替换已安装扩展、未实扫完整账号或单独热点页。
- 最终 ZIP SHA-256 为 f273048b47e70ec430157d2b3aa026d8582157b711b37af6d88a87b4ff75cc9f。核对构建和解压版共 14 个文件。离线截图位于 extension/.output/screens019。

## V0.1.10 本地版（2026-12-19）

- 0.1.9 视频停在 14 人。新版 X 只渲染部分卡片，首页与名单从当前时间线条目按编号关联已加载数据。首页热帖按本机今天读到且今天发布的浏览量排名。增长和发布后均速分开标明。
- 本人账号获准只读核对两侧，未在真实浏览器安装扩展。单独测试翻页时，粉丝页第二次累计读到 2454 个不同编号，1494 个带蓝 V。页面底部仍有 28 张旧卡片并出现 Retry，不能仅凭有卡片判定翻页成功。关注侧另一次读取 2250 人，1997 个互关标记。两次结果不能拼成完整历史。
- 总数为缩写时，先合并本批再结束，遇到 Retry 保留有效结果并显示加载失败。复用卡片的编号冲突要同时移除旧关系标记。部分结果与完整历史分开，只有两次核全才展示疑似取关。
- 安装目录 extension/.output/BeyondV-0.1.10-local。ZIP SHA-256 为 e5d9061981348cfe739bc2f595c4a38f1c27118c8cac32290099904e4975032a。构建、解压目录与 ZIP 中 14 个文件逐一相同。离线浏览器截图在 extension/.output/screens010。

## V0.1.11 本地版（2026-12-19）

- 0.1.10 的主页 3291 与已收录 0 可同时出现。粉丝页首批 Retry 时，0.1.10 放弃该页，并丢弃关注页已确认的互关资料。新版本等 4 秒仅重试一次，缺失部分由明确互关的账号补录，未核全不更新取关历史。
- 真实登录会话只核对首批。页面读取函数得到粉丝 47 人（32 蓝 V、15 无标记），正在关注 50 人中 41 个明确互关。两页可能重叠。未安装新版或核对全量。
- 同批同编号不同名跳过。跨批改名或卡片复用时，旧名仍可能留在按用户名保存的本机累计名单。不可据此认定取关。
- 0.1.11 解压包通过两套离线回归（含首批失败后恢复、两页失败、互关补录和编号冲突），截图 extension/.output/screens011。14 文件一致，ZIP SHA-256 为 fe81849d43909c40e68c26d4913b6909149336bb039857911adf277008993e24。

## V0.1.12 本地版（2026-12-19）

- 用户反馈 0.1.11 总数 3291、本机 3099，两页读取中断，临时标签影响写文案。取消名单扫描的标签页创建、激活和关闭，在原 X 页使用不可交互的同源子页面，暂停、退出或结束清理。单人回关仍是单独的主动操作。
- 不要把当前列表长度当作稳定的翻页位置。X 更换列表中段时首尾可能保持不变。按子页面核对已读条目编号，从变化处前十条重新读，缓存排空前不因人数相等就判定完整。每批保存，未核全仍不替换历史。
- 模拟 3099 + 192 个编号，验证 3291 全部收录，扫描没有新标签，文案、焦点、选区位置、历史长度和原页滚动位置保持不变。另覆盖 100 人中段替换 89 人、头部变化和 Retry 残留。未打开真实 X，未确认真实账号是否允许嵌入或能读到全部 3291 人。禁止为通过测试而强制打开前台。
- 安装目录 extension/.output/BeyondV-0.1.12-local，ZIP SHA-256 为 4f6ceef677d7a887969b816d2e6a47dcb38e3b3013342efdf5221d0bfb33dd74。三处 14 个文件一致。离线测试截图 extension/.output/screens012/quiet.png。

## V0.1.13 本地版（2026-12-20）

- 静默扫描继续使用当前 X 页面内的不可交互子页面，不新建标签，不切到前台，不改变焦点、选区、滚动位置和正在编辑的文案。暂停、退出或扫描结束后清理临时文档和读取器。
- 名单完整性按真实分页判断。缺游标、空终态或用户结构异常时不判完整，部分结果不覆盖旧完整历史。显式 cursor=0 的末页可以判定完整，即使实际读到人数少于主页计数，差额来自 X 未返回的隐藏或停用账号，不伪造补齐。
- 名单与页面计数使用同一账号身份。扫描冻结本次 Authorization、CSRF 和 ct0，凭证变化、切号或离开支持路由时中止扫描并清空会话缓存。非支持路由中打开的 XHR 回到目标页后也不能把请求头混入会话，认证头不落盘。
- 刷新 X 首页后无需滚动即可读取今日热帖、总浏览量、最近增长、流量倍数、潜力和蓝 V 对比。首页首屏时间线响应按账号缓存并重放，只有 X 自身发出请求时才捕获响应，打开或刷新 X 不主动请求主页和名单接口。
- 支持路由补充 X 顶层 /search。继续排除 /messages、/settings、/lists 等非目标路径。
- 验证通过。类型检查、51 项单测、构建、静态审计、两套离线回归通过。最终解压目录复跑两套离线回归通过，输出 offline regression passed 和 manual scan regression passed。独立只读复审确认剩余真实 P1 为无。
- 真实 X 只读复测通过。使用最终 0.1.13 构建复测，账号 silasthorne25，页面账号识别约 8.3 秒，会话捕获 84 毫秒，首屏时间线重放 1 条约 361 KB，扫描约 36.1 秒。主页显示粉丝 3316、关注 2269，接口实际返回粉丝 3260、关注 2269，两份名单均完整，读取模式为 REST + GraphQL。粉丝差额来自 X 未返回的隐藏或停用账号。
- 安装目录 extension/.output/BeyondV-0.1.13-local，ZIP 文件 extension/.output/BeyondV-0.1.13-local.zip，ZIP SHA-256 为 397c5c7811243ad56564389f8847bba7c829322c0627e5928ab2b1cbfe7516bd。构建目录、解压目录和 ZIP 共 14 个文件逐一一致，manifest 版本为 0.1.13。
- 未安装或重载用户 Chrome，未修改登录态，未关注、取关或发布，未提交或推送 Git。

## V0.1.14 本地版（2026-12-20）

- 扫描结果固定分为九个入口，顺序为：总览、取关了我、账号异常、未回关、我没回关、真互关、全部关注、全部粉丝、历史。所有分类按账号编号计算，改名不算关系变化。
- 「取关了我」只统计上次完整扫描为真互关、本次仍在关注、当前已不在粉丝名单的账号；首次完整扫描没有基线时显示「—」，第二次完整扫描后才判断。「未回关」是本人关注但对方未关注，「我没回关」是对方关注但本人未关注。
- 「账号异常」只统计明确受限或关注数为 0 的账号，关注数为 0 不代表封号；私密账号不因此判为异常。历史当前显示最近 60 次完整扫描的数量和变化摘要，首次完整扫描显示「首次完整扫描」。
- 存储使用 `relations:账号`（最近两份完整名单）、`partial:账号`（最近一次未核全名单）和 `history:账号`（最多 60 次完整扫描摘要）。部分扫描绝不覆盖完整名单或写入历史；旧版清理时可从已有的两份完整名单回填历史摘要。
- 单人回关成功后同时更新 `people:`、当前完整名单和当前部分名单；必要时把目标加入 `following` 并递增 `reportedFollowing`，使真互关和「我没回关」立即更新。单份名单达到 5000 人上限时不再追加第 5001 行，避免写出非法快照，下一次扫描再核对。
- 英文界面补齐九类名称、说明、空状态、返回按钮、扫描按钮辅助名称、人员认证标签、底部导航名称、人员详情「关系」以及「第 N 次」和全角标点转换。用户昵称仍不参与自动翻译。
- 验证通过：类型检查、59 项单测、构建、静态审计、独立只读复审、两套隔离 Edge 离线回归均通过；解压目录 `BeyondV-0.1.14-local` 再次运行 `verify/offline.py` 和 `verify/auto_followers.py` 也通过。回归包含九类顺序与计数、切换分类清空旧筛选和搜索、首次历史基线、取关正例、不完整名单保留旧完整历史、部分名单交集与未知关系、单人回关即时分类、英文界面和 5000 人上限。
- 真实 X 只读复测通过。账号 `silasthorne25`，页面账号识别约 10.0 秒，会话捕获 128 毫秒，首屏时间线重放 1 条约 303 KB；扫描约 25.9 秒，主页显示粉丝 3,322、关注 2,266，接口实际返回粉丝 3,263、关注 2,266，两份名单均完整，读取模式为 `REST + GraphQL`。粉丝差额 59 人来自 X 未返回的隐藏或停用账号，不伪造补齐。真实只读复测未覆盖九类界面的逐类点击，界面由隔离 Edge 回归验证。
- 安装目录 `extension/.output/BeyondV-0.1.14-local`，ZIP 文件 `extension/.output/BeyondV-0.1.14-local.zip`，ZIP SHA-256 为 `ccd394d36ff8ce257131a76ad476c26a736b4257ddf86e50d6b878e19062a05d`。构建目录、解压目录和 ZIP 共 14 个文件逐一一致，manifest 版本为 0.1.14。
- 未安装或重载用户 Chrome，未修改登录态，未关注、取关或发布，未提交或推送 Git。

## V0.1.15 本地版（2026-12-20）

- 用户用另一款插件对比时看到「仅蓝V」筛选，对方筛选后的未回关数低于其扫描摘要中的全量数。BeyondV 的「未回关」默认统计全量，切到蓝 V 或非蓝 V 后按当前筛选重算。260 与 252/254 不是同一统计口径，核对时要使用同一时间、同一账号状态和同一筛选。
- 0.1.14 只依赖最近两份完整名单中的互关信息，第三次或后续扫描可能丢掉历史真互关，导致取关漏报。0.1.15 新增 `mutual:账号` 持久保存历史真互关编号和建立标记，下一轮完整扫描继续并集保存。迁移会从旧版 `people` 的明确互关、旧完整名单中的互关集合和旧基线恢复编号。部分扫描不覆盖完整名单或历史基线。
- 「取关了我」在完整扫描时按历史真互关、本人仍关注、当前不再互关三个条件判断。重新回关后当前互关集合包含该编号，目标自动移出取关名单。普通关注不会写入真互关基线。达到 5000 人单份上限时不追加第 5001 行，下一次完整扫描再核对。
- 新增真实回关与普通关注。后台临时打开不可见的目标主页，核对当前登录账号、目标账号、页面关系和 X 原生关注按钮，再点击一次并重新加载确认。虽然临时页在后台，仍会创建一个临时标签并在结束后关闭，这一点不同于静默名单扫描的同源子页面实现。暂停、切号、页面被接管、请求待批准、身份不符或重新加载失败时不落盘。真关注或回关会改变真实 X 关系，清除本地记录不能撤销 X 上已提交的操作。
- 新增 `meta:账号` 本机保存白名单、忽略和备注，优先按 X 编号绑定。改名后跟随编号，用户名复用不继承旧标记，旧无编号记录确认唯一编号后才迁移。忽略只影响关系分类和列表显示，不删除原始名单。备注最多 200 字。当前账号清理和全部清除会删除 `meta:账号` 与 `mutual:账号`，这两类记录不设单独过期时间。
- 回归时曾出现 `pinned` 200 人场景只发出第一页 100 人、第二页瞬时断连导致界面 `全部 0` 的问题。`requestJson` 现对只读 GET 最多重试 2 次，间隔 300 毫秒和 600 毫秒，POST 不重试。`waitForScan` 在暂停、切号、凭证变化或离开支持页面时立即中止，并保留 `AbortError`，不吞错。`retrypage` 回归覆盖第二页首次断连后重试成功并保存完整名单。
- 截图回归改为关闭动画并在取关、真互关、不完整名单、部分名单和元数据状态滚动到成员卡片再截图，避免浮窗 580px 高度以下被截成空白而误判名单丢失。
- 验证通过：类型检查、70 项单测、构建、静态审计、独立只读复审、构建目录与解压目录的两套隔离 Edge 回归均通过。解压目录 `BeyondV-0.1.15-local` 复跑 `verify/offline.py` 和 `verify/auto_followers.py` 输出 `offline regression passed` 和 `manual scan regression passed`。回归覆盖历史真互关跨多轮保留、取关正例、旧数据迁移、回关与普通关注确认、切号与暂停保护、元数据按编号隔离、忽略与白名单筛选、第二页断连重试和 POST 不重试。
- 真实 X 只读复测通过。账号 `silasthorne25`，页面账号识别约 8.4 秒，会话捕获 88 毫秒，首屏时间线重放 1 条约 370,133 字节；扫描约 26.9 秒，主页显示粉丝 3,333、关注 2,264，接口实际返回粉丝 3,271、关注 2,264，两份名单均完整，读取模式为 `REST + GraphQL`。粉丝差额 62 人来自 X 未返回的隐藏或停用账号。真实只读复测只验证账号识别、会话捕获、首屏重放和名单接口，不点击真实回关或关注。
- 安装目录 `extension/.output/BeyondV-0.1.15-local`，ZIP 文件 `extension/.output/BeyondV-0.1.15-local.zip`，ZIP SHA-256 为 `a860272c3b7b974d5eb00d8fb5d5b2d1c30a0de563e723668c7280332e4a18e5`。构建目录、解压目录和 ZIP 共 14 个文件逐一一致，manifest 版本为 0.1.15。
- 未安装或重载用户 Chrome，未修改登录态，未在真实账号执行关注、取关或发布，未提交或推送 Git。

## V0.1.16 本地版（2026-12-21）

- 回关、普通关注和取关改为静默关系操作，不再临时打开目标主页。后台通过当前活动 X 标签向 bridge 发送 `xAction`，reader 使用已捕获且尚未变化的登录会话在同源页面内先读取目标资料，再按需向 `friendships/create.json` 或 `friendships/destroy.json` 提交一次 POST，随后用 `no-store` 重新读取资料确认目标状态。不新建标签页，不切页，POST 不重试。
- 关系写入受账号、标签页、窗口焦点、暂停状态、reader 会话版本和 `actionGeneration` 共同保护。回关或关注仅在 X 确认状态与目标一致后落盘；取关会同步清理完整与部分快照、互关标记和主页关注总数。取关入口只出现在「账号异常」中当前仍关注的账号卡上。真实操作仍会改变 X 账号关系，清除本地记录无法撤销。
- 分析页新增六项本机视图：互动圈、关系树、账号估值、趣味、变化和长时间线。前四项从已有关系列表和帖子样本计算并去重，后两项只从完整扫描历史生成，残缺扫描不会写入变化或时间线。账号估值是解释明确的趣味区间，不是交易价格。
- Feedsieve 榜单读取固定域名 `https://api.feedsieve.win` 的 `/v1/hot` 与 `/v1/profile-leaderboard`，只发 GET，使用 `credentials: omit` 和 `referrerPolicy: no-referrer`。热帖支持实时与 24 小时窗口，最热博主支持中位浏览、破圈力、3× 爆款率和收藏率排序。接口和缓存均校验字段、编号、时间、比例、图片域名和数量上限，失败时保留上次有效缓存。
- 页面 reader 与 bridge 的通信改为临时随机密钥的 AES-GCM 消息。方向 `toReader`/`toBridge` 写入 `additionalData`，发送端和接收端强制方向对应的消息类型，接收端校验递增序号、随机 IV 长度、Base64url 字符上限和密文字节上限。`MAX_CIPHER` 以字节计，`MAX_CIPHER_BASE64` 单独按 Base64url 字符计，避免合法大消息被静默丢弃。
- 暂停时 background 通过单调 `stopGeneration` 使旧的全标签停止扫描失效，发送前复核仍处于暂停；bridge 在 `storage.onChanged` 收到暂停时立即中止 reader，并在非暂停状态拒绝迟到的 `xStopScan`。回归验证暂停后名单 API 不再增长，恢复后新扫描遇到迟到停止消息仍可完成。
- 窄屏成员卡在 400px 以下改为纵向分层，回关、关注、取关、白名单、忽略和备注按钮不再挤成竖列遮挡昵称。
- 验证通过：类型检查、85 项单测、构建、静态审计、独立只读复审及二次复核、构建目录与最终解压目录的两套隔离 Edge 回归均通过。回归覆盖静默关注/回关/取关确认、失败与切号保护、加密通道重放与伪造 AAD、错误消息类型、310 万字符大消息、暂停中止与迟到停止消息、六项分析、Feedsieve 实时数据与缓存、九类关系、历史互关、断连重试和元数据隔离。最终输出均为 `offline regression passed` 和 `manual scan regression passed`。
- 真实 X 只读复测通过。账号 `silasthorne25`，页面账号识别约 2.5 秒，会话捕获 10 毫秒，加密通道已建立，首屏时间线重放 1 条约 342,567 字节；扫描约 32.9 秒，主页显示粉丝 3,357、关注 2,302，接口实际返回粉丝 3,298、关注 2,302，两份名单均完整，读取模式为 `REST + GraphQL`。粉丝差额 59 人来自 X 未返回的隐藏或停用账号。
- Feedsieve 在线读取已验证，当前返回 100 条实时热帖、50 条 24 小时热帖和 149 位最热博主。公开榜是第三方聚合结果，不代表本机浏览样本，第三方服务状态或规则变化可能导致刷新失败。
- 安装目录 `extension/.output/BeyondV-0.1.16-local`，ZIP 文件 `extension/.output/BeyondV-0.1.16-local.zip`，ZIP SHA-256 为 `26f2715d4f3befff0c0e563c551b3d82ee89a272b7556c31e653d9df0a04c248`。构建目录、解压目录和 ZIP 共 14 个文件逐一一致，manifest 版本为 0.1.16。
- 未安装或重载用户 Chrome，未修改登录态，未在真实账号执行回关、关注、取关或发布，未提交或推送 Git。

## V0.1.17 本地版（2026-12-21）

- 互动圈从密集堆叠改为最多 8 个头像的稀疏环形布局，8 个头像按固定扇区均匀分布，保持头像间距。超过 8 位互动用户时只显示前 8 位，完整互动用户仍保留在排行、CSV 和本机事件记录中。
- 互动排行改为按本人与对方真实互动总次数降序排列，同次数按最近互动时间排序。互动事件按原帖作者和对方账号归属，统计发帖、回复、引用、转推和点赞；没有根据关注关系或浏览量补造次数，也没有为缺少用户信息的转推生成假账号。
- 新增 PNG 下载和 CSV 导出。PNG 绘制当前互动圈前 20 位排行和环形图；CSV 导出全部互动用户、互动总次数、最近互动时间及各类互动计数，处理逗号、引号和换行转义。
- 修复 HTTP 200 返回 `{}`、缺少时间线结构或非法 JSON 被当成完整空互动数据的问题。分页达到 40 页或来源事件达到 6000 条时标记互动数据不完整并保留旧事件，不覆盖完整历史。
- 修正 `verify/offline.py` 中固定 Snowflake 编号的日期夹具，改为按当前时间生成，避免“今日热榜”测试因旧样本日期被正确过滤而误报。
- 验证通过：类型检查、98 项单测、构建、静态审计、独立只读复审、构建目录与最终解压目录的两套隔离 Edge 回归均通过。回归覆盖 9 个互动用户、8 个不重叠头像、前两名次数 3 和 2、CSV 9 人全量导出、PNG 签名与宽高、异常结构、非法 JSON、分页截断、事件上限截断和旧事件保留。最终输出均为 `offline regression passed` 和 `manual scan regression passed`。
- 真实 X 只读复测通过。账号 `silasthorne25`，页面账号识别约 2.3 秒，会话捕获 7 毫秒，加密通道已建立，首屏时间线重放 1 条约 315,951 字节；名单扫描约 128.963 秒，主页显示粉丝 3,395、关注 2,315，接口实际返回粉丝 3,332、关注 2,314，两份名单均完整。互动读取 2,028 条去重事件，四个互动来源均成功，超过上限后明确标记 `interactionsComplete: false`，未伪造转推用户。
- 安装目录 `extension/.output/BeyondV-0.1.17-local`，ZIP 文件 `extension/.output/BeyondV-0.1.17-local.zip`，ZIP SHA-256 为 `ba29309599d65f7418dbdb32ca6b178026e150405cf4fcf17623665a8fa8d3dc`。构建目录、解压目录和 ZIP 共 14 个文件逐一一致，manifest 版本为 0.1.17。
- 未安装或重载用户 Chrome，未修改登录态，未在真实账号执行关注、回关、取关、回复、转推、点赞或发布，未提交或推送 Git。

## V0.1.18 本地版（2026-12-21）

- 只读核对时，截图中的三人仍在本人关注名单中，均返回 followedBy=false。当前状态不能证明过去互关。0.1.17 未固定扩展身份，换目录可能隔离旧记录。没有读取用户旧版存储，无法断定这次显示 0 的唯一原因。0.1.18 固定扩展公钥。
- 新增 `extension/lib/backup.ts` 与设置页「备份与迁移」。可导出不含暂停、面板、Feedsieve 缓存、会话和密钥的 BeyondV 完整备份，也可导入 `X互关检测助手` JSON 备份。参考备份严格匹配当前账号且只用非演示、完整快照，按全部完整快照恢复 `mutual:账号` 历史互关编号；互关只按 `followingIds ∩ followerIds` 计算，不信任单独伪造的 `mutualIds`。不完整快照不覆盖已有完整数据，设置和操作日志不导入。
- 0.1.17 无完整备份导出入口，先停用并保留旧版。用 X 互关检测助手「设置 → 本地数据 → 导出 JSON 备份」，刷新 X 并核对账号后，在 0.1.18「设置 → 备份与迁移 → 导入备份」合并，再扫描。三人恢复由模拟历史验证，用户实际备份尚未导入。
- 「取关了我」在当前完整名单中只按两份名单交集判断当前互关，单行 `mutual` 标记不能掩盖当前取关。历史真互关编号继续持久保存，重新回关后退出取关名单，部分扫描不更新完整基线。
- 修复重复数字编号：备份合并、导出和导入复用 `mergePeople` 的身份规则，同一编号只留一行，改名更新资料，用户名被新账号复用时替换旧编号且不继承旧状态。`verify/auto_followers.py` 使用 19 位真实格式编号在真实设置页下载链路注入旧版重复行并验证导出只保留一行。
- 备份导入改为后台独占任务。`createWriter` 新增 `exclusive()`，与扫描、清理、元数据和关系写入共用同一队列；`background.ts` 在队列内读取最新存储、解析并写入。扫描或关系操作进行中会提示等待，避免导入覆盖并发扫描。非法整份文件零写入；无 X 页面仍可恢复 BeyondV 完整备份，参考备份继续要求识别当前账号。
- 全面检查同时修复：`x-reader.content.ts` 直接回复父帖编号读取 `tweet.legacy.in_reply_to_status_id_str`；互动圈 CSV 输出 `@用户名` 且保留公式注入防护；英文界面翻译新增备份错误；导入按钮忙碌态、导出前存储快照、无账号完整恢复和后台返回响应均已核对。
- 验证通过：类型检查、123 项单测、构建、静态审计。构建目录与最终解压目录分别跑通 `verify/offline.py` 和 `verify/auto_followers.py`，输出 `offline regression passed` 和 `manual scan regression passed`。回归覆盖参考备份恢复、三人取关、伪造互关交集、完整名单保护、重复编号下载与恢复、用户名复用、独占导入队列、非法文件零写入、无账号恢复、英文错误，以及原有扫描、九类关系、静默关系操作、六项分析、Feedsieve 和加密通信。
- 独立只读复审覆盖四项最终修复，确认重复编号合并、参考备份互关交集、后台独占导入队列和弹窗响应处理无新增真实 P0/P1/P2 问题。
- 截图已查看 `verify/screens/backup-restored-unfollows.png` 与 `verify/screens/meta-actions.png`。模拟备份恢复后自动化断言三人均在列表，截图仅完整显示前两张卡片，备注、白名单、忽略和关系标记正常。
- 真实 X 只读复测通过。使用最终 0.1.18 构建，账号 `silasthorne25`，页面账号识别 1,641 毫秒，会话捕获 9 毫秒，加密通道正常，首屏时间线重放 1 条约 299,933 字节；名单扫描 79.360 秒，主页粉丝 3,404、关注 2,313，接口返回完整的 3,340 / 2,313，模式为 `REST + GraphQL`。互动去重读取 1,311 条后超过上限，明确标记 `interactionsComplete: false`。三名目标均核对为 `following: true`、`followedBy: false` 且不在当前粉丝名单。
- 安装目录 `extension/.output/BeyondV-0.1.18-local`，ZIP 文件 `extension/.output/BeyondV-0.1.18-local.zip`，ZIP SHA-256 为 `5df4c75603f313955566ead5dd4bb33bdb8b5d24d486d884337b5ecff2ad3b24`。构建目录、解压目录和 ZIP 共 14 个文件逐一一致，manifest 版本为 0.1.18，包含固定 `key`，权限为 `storage` 与 `sidePanel`。
- 未安装或重载用户 Chrome，未修改登录态，未在真实账号执行关注、回关、取关、回复、转推、点赞或发布，未提交或推送 Git。

## V0.1.19 本地版（2026-12-23，2026-12-24 定稿）

- 指标详情弹窗的布局决策独立到 `extension/lib/detail-layout.ts`。默认向下，底部空间不足时向上；计算时预留 6px 安全距离避开原帖操作栏，必要时改到操作栏上方/下方；左右位置夹在视口 12px 边距内。上下空间都不足时限制高度并允许滚动；实际渲染高度低于 32px 时返回不可读，不显示低矮浮层。阈值用取整后的渲染高度判断，避免 31.9px 误判为 32px。
- `extension/lib/overlay.ts` 用 closed shadow portal 和 `position:fixed` 显示指标详情，避免被原帖容器裁剪。监听捕获阶段滚动、窗口 `resize` 以及 `visualViewport` 的 `resize`/`scroll`，支持普通页面滚动、窗口变化、浏览器缩放和双指放大平移；重定位保留同一详情的 `scrollTop`，切换帖子、隐藏或重置时清零；详情可滚动时支持方向键、PageUp/PageDown、Home/End。
- 悬停与键盘 `:focus-visible` 打开详情，移出或失焦关闭；点击触发条原位展开/收起完整详情，原位展开会占用正文区域；`Escape` 可关闭悬停、键盘聚焦和原位展开三种状态。抑制状态按帖子对象隔离，关闭一条帖子后不会阻止另一条帖子的键盘聚焦；极短窗口不显示浮层时，点击仍可原位展开完整详情且不遮挡操作栏。
- 浮层自动读取页面 `color-scheme`、祖先背景亮度和系统偏好判断深浅色，并使用对应背景、文字、边框和滚动条颜色；尊重 `prefers-reduced-motion`。指标详情和原位展开使用 0.14–0.18 秒透明度/位移/网格过渡，重定位测量时暂时关闭过渡，避免抖动。
- 相关 UI 仅做局部适配：`extension/entrypoints/popup/pages.css` 将成员卡改为可收缩的网格，四个操作按钮等宽排列、窄屏缩小间距和字号；`extension/entrypoints/popup/style.css` 调整蓝 V 徽标形状、统一蓝底白勾并限制榜单卡片最小宽度。未改动存储键、扩展 `key`、权限、扫描、关系操作、分析或备份逻辑。
- 新增 `extension/lib/browser-support.ts`，启动和切换布局时检测 `sidePanel` 是否完整可用，不可用时回退浮窗并隐藏布局按钮；关系操作进度优先使用浏览器会话存储，缺少 `storage.session` 时回退后台内存，不写入本地存储。`background.ts` 增加 `followStatus` 会话状态查询，供浮窗在后台与页面之间可靠恢复进度并轮询进行中的操作。
- 适配新版 X 登录页与跨域接口：`x-api.ts`、`x-graphql-request.ts`、`x-reader.content.ts` 增加跨域 API 主机、GraphQL GET/表单/JSON POST、账号设置、`viewerQuery` 和页面内联初始状态解析。`x-bridge.content.ts` 在折叠导航下从 `SideNav_AccountSwitcher_Button` 内的 `UserAvatar-Container-<handle>` 兜底识别账号；身份冲突只在 DOM 与 reader 会话都给出正向一致证据后解除，DOM 节点短暂消失不再清除冲突或恢复写入。冲突原因变化会立即更新面板，后台扫描也会透传真实冲突原因，不再误报“采集已暂停”。
- `verify/overlay_metrics.py` 固化浏览器回归矩阵和观测文件；`verify/auto_followers.py` 改用首页可见的「查看全部」进入粉丝页、设置页可见入口恢复无账号流程，并将九类文案断言更新为当前「对方未回关」「我未回关」。新增 `extension/tests/detail-layout.test.mjs` 覆盖默认向下、向上翻转、操作栏避让、限高滚动、不可读阈值、窄屏和边界方向。
- `verify/x_modern.py` 增加现代 X 页面夹具，覆盖新版导航、仅头像 testid 的折叠导航、仅 `viewerQuery`、跨域 GraphQL、DOM/会话冲突零写入，以及“冲突后 DOM 短暂消失仍保持拦截、恢复一致身份后重新扫描”的状态机回归；`verify/overlay_metrics.py` 在真实操作栏前加入媒体诱饵组，确认真实操作按钮不被误判或遮挡。
- 最终验证通过：`npm run typecheck`、`npm test`（146 项全部通过）、`npm run build`、`npm run audit`；使用最终构建运行 `verify/offline.py`、`verify/auto_followers.py`、`verify/overlay_metrics.py --phase after`、`verify/x_modern.py --phase after`，全部通过。指标回归实际观测：顶部/中部 `placement=bottom`、底部 `placement=top`、320px 窄屏 `left=12/right=308`、深色背景 `rgb(22, 24, 28)`、极短 360×120 窗口悬停不显示且点击原位展开 31px 完整详情、内部滚动重定位后仍为 `scrollTop=9`、双指 2× 放大平移后浮层位于可视区域四边内；现代 X 回归记录 `transientDomMissing` 保持冲突且拦截扫描写入，恢复匹配 DOM 后扫描成功。
- 独立只读审查由全新上下文代理完成；复审发现“DOM 身份节点短暂消失会错误清除 mismatch/session 冲突并恢复写入”的真实风险，已改为要求 DOM 与 reader 会话双向正向一致，并新增可复现回归；修复后独立复审确认闭合，无新增阻断问题。
- 安装目录 `extension/.output/BeyondV-0.1.19-local`，ZIP 文件 `extension/.output/BeyondV-0.1.19-local.zip`，ZIP SHA-256 为 `7ac3c7cd35d210fbe5211a1e2ff352aa11b8f6e09e93e3f9e827a14169b44e79`。构建目录、安装目录和 ZIP 共 14 个文件逐一哈希一致，ZIP 根目录直接为 14 个文件；manifest 版本 0.1.19，固定 `key` 与 0.1.18 相同，权限为 `storage` 与 `sidePanel`，无新增主机权限。
- 修改前后截图已查看：`verify/screens/beyondv-0.1.19/before/` 和 `after/` 覆盖顶/中/底、窄屏、深色、焦点、极短窗口、滚动翻转、缩放和双指放大；`x-before/` 与 `x-after/` 覆盖折叠导航“无法确认账号”到正确识别账号的前后对比，`x-after/after-conflict-popup.png` 显示冲突停止采集；完整离线界面截图在 `regression/`。
- 已实际验证：全部浏览器回归使用本机隔离 Microsoft Edge（Playwright `channel=msedge`）和临时配置，Edge 可加载并运行本构建。尚未验证：未在真实 AdsPower 客户端内加载本构建，只通过能力检测/降级单测和 Chromium/Edge 路径验证；按权限未安装或重载用户正在使用的浏览器扩展，未在真实 X 账号安装 0.1.19 后复测刷新、扫描或关注/取关，也未操作真实账号、提交、推送或发布。

## 2026-12-23 · BeyondV 0.2.0 04 技术可行性验证

- 对现有 0.1.19 代码与 `extension/.output/chrome-mv3` 做补充技术可行性验证，范围为 X 数据获取、限流检测、帖子检测和社群更新；未修改正式源码、版本号、权限或构建产物，未提交或推送 Git。
- 真实 X 只读探针在独立 ego 任务空间打开 `/home`，仅滚动 4 次，不执行关注、取关、点赞、回复、转发或发布，不保存或输出账号名、正文、链接和名单。两次采集分别得到 184 / 158 条帖子、159 / 129 位作者；31 个 GraphQL 响应均为 200，全部带限流响应头，最低 remaining 为 43 / 39，未遇到 429。
- 原始首页响应中长文全文可读：第二次样本 47 条含 `note_tweet`，其中 27 条 legacy ≤ 180 字而 note > 180 字，最大 5,512 字；但现有 `parseHomeTimeline` 和页面重放层只保存 180 字摘要且不读 `note_tweet`。0.2 帖子检测当前只能标为“仅检查可读片段”，需先扩展读取和存储字段再做全文与历史帖检测。
- 429 处理通过模拟响应验证：`readSide` 每个失败页最多请求 3 次；无 reset 头与带 reset 头两种情况最终均返回 `complete: false` 和“X 限流，重试后仍未恢复”，不会误报完整；未主动制造真实 429。当前没有发请求前基于 `remaining` 的主动降速。
- 0.1.19 manifest 仅有 `storage`、`sidePanel`，无 `alarms`/`notifications`，也没有私人社群存储、X 私密列表读取/写入、定时刷新和爆款通知实现；可先用本机已采集帖子与作者映射做“本地样本社群”，但不能保证补齐未刷到的博主新帖。
- 验证命令：`npm test` 140 项通过，`npm run typecheck` 通过，`npm run audit` 通过；本轮临时探针、测试副本和编译目录已清理，未运行 `npm run build`。详细结论见 `docs/技术可行性验证.md` 第 8 节。

## V0.2.0 本地版（2026-12-24）

- 本轮只开发 0.2.0 的全文读取和请求限流预算，不提前实现 0.2.1+ 的检测、社群、付费或 AI 功能。保留 0.1.19 安装包和已有用户数据，扩展固定 `key` 不变，权限仍为 `storage`、`sidePanel`。
- 新增 `extension/lib/tweet-content.ts`，优先读取 `note_tweet` 全文，再读取 legacy 正文；正文最多保存 20,000 字，超限标为 `excerpt` 并保留前 20,000 字，摘要最多 180 字，无正文标为 `unavailable`。同步保存语言、链接、媒体说明、媒体标记、引用/回复/转帖标记，并兼容包装对象、嵌套引用、`quotedRefResult` 和数字引用编号。
- 全文已接入 `x-api.ts`、`parse.ts`、`timeline.ts`、`records.ts`、`backup.ts`、`x-reader.content.ts`、`x-bridge.content.ts` 和 `popup/main.ts`。DOM 短摘要不能覆盖 API 全文或作者粉丝数；较晚到达的摘要不能覆盖较早全文；同浏览量观察会比较粉丝数和全文状态；备份导出/导入保留扩展字段并拒绝非法组合。
- 修复旧版兼容边界：0.1.19 只有 `excerpt`、没有 `textKind` 的记录，在写入新样本或合并备份时遇到 `textKind: "unavailable"`，过去会生成 `{"textKind":"unavailable","excerpt":"..."}` 导致后续导出失败。现在 `tweet-content.ts` 统一规范化为 `{excerpt, text: excerpt, textKind: "excerpt"}`，`records.ts`、`backup.ts` 和 `x-bridge.content.ts` 的合并/覆盖路径均清理后写回；新增单测覆盖双向合并、写入后导出和备份校验。
- 新增 `extension/lib/x-request-budget.ts`，解析 `x-rate-limit-limit`、`x-rate-limit-remaining`、`x-rate-limit-reset`，按 GraphQL operation 和 REST 路径分桶。默认单次任务最多 240 次、相邻请求最小间隔 100 毫秒；余量不高于 3 且 reset 在 15 秒内时等待恢复，reset 过远或达到请求上限时停止；429 最多等待重试 2 次。并发 `acquire` 串行排队，取消排队项立即拒绝且不占请求次数，后续队列继续可用。
- 请求预算已接入 REST、GraphQL、`/i/jf/`、`ondemand.s` 脚本、搜索签名和互动读取。预算停止后不回退 REST → GraphQL → legacy，不继续读取互动；保留已读部分名单并标记不完整，不把残缺结果写成完整历史。
- 研发自检通过：`npm run typecheck`、`npm test`（185 项全部通过）、`npm run build`、`npm run audit`；隔离 Edge 使用最终构建跑通 `verify/beyondv_020.py`、`verify/offline.py`、`verify/auto_followers.py`、`verify/overlay_metrics.py --phase after`、`verify/x_modern.py --phase after`，并用最终安装目录 `extension/.output/BeyondV-0.2.0-local` 复跑 `verify/beyondv_020.py` 通过。`verify/beyondv_020.py` 实测全文 1,048 字、摘要 180 字、DOM 覆盖保护通过；预算等待、30 秒 reset 停止、429 后恢复、重试耗尽即停、搜索与 ondemand 页面停止均符合预期。
- 独立只读复审由全新上下文代理完成，首轮发现旧版 `excerpt` 与 `"unavailable"` 合并的兼容性问题及排队取消测试缺口，已修复并补测；复审确认 185 项单测、类型检查、审计和全部相关代码路径已闭合，无新增阻断问题。
- 已实际查看截图：`verify/screens/beyondv-0.2.0/full-text/`、`verify/screens/beyondv-0.2.0/budget/`、`verify/screens/beyondv-0.1.19/after/` 以及本轮 `verify/screens/` 离线回归图；观测数据在 `verify/screens/beyondv-0.2.0/observations.json`。
- 安装目录 `extension/.output/BeyondV-0.2.0-local`，ZIP 文件 `extension/.output/BeyondV-0.2.0-local.zip`，ZIP SHA-256 为 `4e69973c520579e4c28a75731b94f5d0f0bee19c6836222a40bcf1df002b675b`。构建目录、安装目录和 ZIP 共 14 个文件逐一哈希一致，ZIP 根目录无套层；manifest 版本 `0.2.0`，固定 `key` 与 0.1.19 一致，权限为 `storage` 与 `sidePanel`。
- 尚未验证：未在真实 X 账号安装 0.2.0 后复测全文/限流/扫描；04 的真实 X 只读探针运行在 0.1.19；未在真实 AdsPower 客户端加载本构建；未操作真实账号的关注、回关、取关、点赞、回复、转推或发布；未安装或重载用户浏览器中的扩展，未提交、推送或发布。

## V0.2.1 本地版（2026-12-25）

- 按用户本轮指定，0.2.1 只交付帖子检测：链接检测、历史检测、草稿检测、三栏报告和报告历史；未开发 0.2.2、账号体检、AI、私人社群、付费或发布功能。保留 0.1.19、0.2.0 安装包、扩展固定 `key`、原有用户数据和 `storage`、`sidePanel` 权限。
- 新增 `extension/lib/post-check.ts`，实现链接解析、内容/官方/曝光三栏报告、草稿检查与显式替换、历史报告和紧凑报告校验。`extension/entrypoints/x-reader.content.ts` 增加 `post-check`、`history-check`、`stop-check` 命令和 `check-progress` 事件：链接读取区分无效、无权限、已删除、暂不可用、作者不一致和正文截断；历史读取支持目标数量、日期范围、自定义上界、跨页去重、转帖跳过、429 重试和请求预算，用户停止时返回部分结果并标记未完成。`x-bridge.content.ts` 增加独立检测 generation、进度转发和返回前的账号、暂停、路由、会话复核。
- 检测任务在 `background.ts` 中与名单扫描、关系操作和备份导入互斥；任务有自增 id，支持关闭浮窗后重开恢复进度、查看结果或停止；暂停会停止检测。完整报告只留在后台内存返回或由浮窗展示，本地只写 `checks:<account>` 紧凑报告（不含原文引用），默认保留 90 天、每账号最多 100 条；`records.ts` 纳入清理、定时清理和守卫，`backup.ts` 纳入校验与安全合并，旧备份缺少 `checks` 仍可恢复。设置页增加自动检查、手动检查和发布前提醒三个独立开关。
- 检测页在 `popup/main.ts`、`style.css`、`pages.css`、`home.css`、`home-art.ts` 和 `locale.ts` 中接入；链接错误分类、历史统计和未完成提示、超过 800 项风险截断提示、草稿 650 毫秒防抖/手动检查/旧结果丢弃/焦点与光标保持/显式替换、报告历史和英文翻译均已补齐。草稿只存在当前浮窗内存，不写存储、历史、通知、备份或错误日志，不抢焦点、不自动改写或拦截发布。
- 独立只读审查首次发现 2 项 P1、4 项 P2：置顶旧帖提前结束历史分页、重开浮窗无法恢复运行中的检测、超过 800 项风险无提示、检测启动并发竞态、`TweetUnavailable`/临时不可用被误报为已删除、历史目标/范围缺少 `aria-pressed` 和状态播报。已逐项修复并补测试。复审随后发现历史运行期间切到链接页时每 300 毫秒重渲染导致输入框反复失焦，已改为仅在失败、完成或中止时更新链接页，并补持续输入回归；复审确认闭合、无新增阻断问题。另修复历史启动请求未返回就切到链接页而启动失败时提交按钮保持禁用的边界。算法参考轮（`x-algorithm`）复审先后确认修复专家批评/评价动词误报、`cash bonus`/`sign-up offer`/`no-deposit offer` 漏报、专家背书动词误豁免和 `recommend against`/`do not recommend` 反对式漏报；各轮均经单测反例与 Node 探针复核。
- 参考 XAI 开源 `x-algorithm` 仓库（本地只读克隆 commit `303c941`，2026-12-24）优化帖子检测：`post-check.ts` 规则版本升到 `bv-post-rules-2`，新增重复 @ 提及、重复营销/模板文案、重复长句、赌博推广与受管制商品/交易（新增 `regulated` 风险类别）、带引流或诱导的回复；三栏报告下方新增整行「曝光背景」，注明 48 小时推荐候选窗口（`AgeFilter`）、未关注回复/转帖过滤（`OONRetweetReplyFilter`、`RetweetDeduplicationFilter`）和公开可见性标签（`DUPLICATE_CONTENT`、`DUPLICATE_MENTION`、`DOWNRANK_SPAM_REPLY`、`REGULATED_GOODS_GAMBLING`），并明确排序权重作用于 Phoenix 预测概率而非原始计数、作者信誉与模型标签无法本地复现、报告不代表 X 官方判定。公共报道/专家批评/政策讨论不误报，专家背书后的直接 CTA 与带数量奖励对象的推广正常命中；边界经多轮独立复审修正（批评/评价动词、`cash bonus`/`sign-up offer`/`no-deposit offer`、专家背书动词误豁免、`recommend against`/`do not recommend` 反对式漏报）。
- 2026-12-27 修复新版 X 网页界面账号识别：新版首页已移除 `AppTabBar_Profile_Link`、`SideNav_AccountSwitcher_Button`、`UserAvatar-Container-*` 等旧 DOM 标记，且 `window.__INITIAL_STATE__` 为 `undefined`。`extension/lib/x-api.ts` 新增 `parseInitialDataOwner()` 读取页面内联 `window.__INITIAL_DATA__` 的 `viewerScreenName` / `viewerId`；`x-reader.content.ts` 在会话就绪后优先解析该数据作为当前账号证据，`viewerQuery` 与 `account/settings` 继续作为补充来源。`verify/x_modern.py` 新增 `initialDataOnly` 场景，使用非 viewer 的 `ExploreSidebarQuery` 凭据请求触发会话捕获，覆盖无 DOM 标记、无 `viewerQuery` 时仍能识别账号并完成扫描，并断言该场景 `viewerQuery` 调用为 0。
- 「取关了我」分类中你仍关注的账号现在也显示「取关」按钮，复用现有账号异常静默取关链路：点击后只处理该账号，在当前 X 页面核对当前账号、目标账号和关注状态，调用原页面取关接口并重新读取资料确认；成功后立即从「取关了我」列表和计数中移除，同步更新当前名单、`people` 互关标记和关注总数，保留历史互关基线；不新建标签页、不切换页面，失败或未确认时不更新本地关系。
- 2026-12-27 修复新版 X 帖子「标签主题」布局：新版 X 已不再提供 `tweetText` / `tweet-text` 正文标记，旧回退逻辑把指标条插入作者所在的横向 Flex/Grid 行，导致标签被压缩、多行换行并挤占作者信息和右侧菜单。`overlay.ts` 改为识别当前帖子内、非引用帖的作者头部行与正文内容列，将指标条插入作者/元信息之后、正文或媒体之前的独立块；无正文、纯媒体和引用帖均有安全回退，旧版 `tweetText` 页面保持原路径。标签宿主改为普通块级宽度 100%，`chips.css` 补齐 `box-sizing`、最大宽度和标签不压缩规则。新增 `verify/tag_theme_modern.py`，覆盖新版外层/内层 `article`、横向作者行、正文/无正文/纯媒体、六套主题、320px/1280px、浅色/深色、英文和展开/收起；修改前已复现标签落入作者行。
- 2026-12-27 修复新版 X 浮窗本人头像不显示：新版 X 已移除 `SideNav_AccountSwitcher_Button` / `UserAvatar-Container-*`，原 `ownerProfile()` 读不到账号菜单头像，界面退回首字占位。现从旧版账号切换按钮及新版 `button[aria-label="Account menu"]`（兼容“账号菜单”“帳號選單”）读取头像，结合按钮文本和图片 `alt` 校验 handle 与当前账号一致；检测到多个 handle 或与当前账号不一致时跳过，只接受 `pbs.twimg.com/profile_images/` 官方头像，旧版路径保留。`verify/x_modern.py` 新增 `accountMenuAvatar` 场景和本地头像路由，修改前夹具复现只显示首字，修复后头像成功加载；截图 `verify/screens/beyondv-0.2.1/avatar/before-account-menu-popup.png` 与 `verify/screens/beyondv-0.1.19/x-after/after-account-menu-popup.png`。
- 最终验证通过：`npm run typecheck`、`npm test`（222 项全部通过）、`npm run build`、`npm run audit`；使用最终构建依次通过 `verify/offline.py`、`verify/auto_followers.py`、`verify/overlay_metrics.py --phase after`、`verify/x_modern.py --phase after`（含 `accountMenuAvatar`）、`verify/beyondv_020.py`、`verify/beyondv_021.py` 和 `verify/tag_theme_modern.py --phase after`。`verify/auto_followers.py` 新增「取关了我」真实点击回归，断言只调用一次取关接口、不调用关注接口、不新建或切换页面、状态显示“已取关 @leave”、该账号从列表消失、计数归零、当前关注列表与关注总数同步更新且历史互关编号保留。并用最终安装目录 `extension/.output/BeyondV-0.2.1-local` 复跑 `verify/x_modern.py --phase after` 与 `verify/tag_theme_modern.py --phase after` 通过。历史验收例保持目标 100、已读 80（全文 70、摘要 8、不可读 2）、跳过 2、剩余 20，不显示“100 条全部通过”；429 重试、预算停止、自定义日期、重开恢复、并发拒绝、超过 800 项截断、草稿零写入、焦点/光标保持和英文三栏均有观测记录。
- 已实际查看关键截图：`verify/screens/relations-lost.png`（取关前列表与按钮）、`verify/screens/relations-lost-unfollowed.png`（取关后计数归零和空态）、`verify/screens/beyondv-0.2.1/link/report-1280.png`、`history/acceptance-1280.png`、`history/stopped-430.png`、`history/reopen-430.png`、`history/link-typing-430.png`、`history/truncated-report-1280.png`、`history/truncated-log-1280.png`、`draft/high-risk-dark-430.png`、`appearance/narrow-light-320.png`、`appearance/narrow-dark-320.png`、`appearance/wide-light-en-1280.png`、`appearance/keyboard-focus-1280.png`、`avatar/before-account-menu-popup.png`、`verify/screens/beyondv-0.1.19/x-after/after-account-menu-popup.png`，以及 `tag-theme/before/` 与 `tag-theme/after/` 的 `tag-heat-1280.png`、`narrow-light-320.png`、`narrow-dark-320.png`、`english-neon-1280.png`、`expanded-1280.png` 和六套主题截图。观测数据在 `verify/screens/beyondv-0.2.1/observations.json`、`verify/screens/beyondv-0.2.1/tag-theme/after/observations.json` 与 `verify/screens/beyondv-0.1.19/x-after/observations.json`。
- 安装目录 `extension/.output/BeyondV-0.2.1-local`，ZIP 文件 `extension/.output/BeyondV-0.2.1-local.zip`，ZIP SHA-256 为 `5e6bb0edbf482df721bde96c8906410c7ef24eb22b6c0a2a84aba0ddb419c2ff`。构建目录、安装目录和 ZIP 各 14 个文件逐一 SHA-256 一致，ZIP 根目录无套层；manifest 版本 `0.2.1`，固定 `key` 与 0.2.0 相同，权限为 `storage`、`sidePanel`。
- 尚未验证：未在真实 AdsPower 客户端加载本构建；未在真实 X 账号安装 0.2.1 后执行链接或历史检测，也未在安装新版扩展后复测新版 X 页面账号识别、本人头像和标签主题；所有浏览器回归均使用隔离 Microsoft Edge（Playwright `channel=msedge`）和本地路由夹具，不代表真实 X 页面当前接口已经实测。未操作真实账号关注、回关、取关、点赞、回复、转推或发布，未安装或重载用户正在使用的扩展，未提交、推送或发布。
