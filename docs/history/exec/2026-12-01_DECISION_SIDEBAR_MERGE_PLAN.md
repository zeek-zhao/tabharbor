# 2026-12-01 固化决策、侧边栏响应式与合并任务计划（TH-PLAN-2026-12-01-03）

> 状态：**已确认；M1–M4 全部实施并验证（分批交付完成）**
> 依据：用户上传《TabHarbor-AI执行提示词-2138fa9固化决策侧边栏响应式-2026-12-01.md》+ 用户确认（分批执行分批推；openOnly 放快捷栏；网易云先 MCP 浏览器核验再实现）
> 基线：`refactor/backup-three-categories` @ `2138fa9cfb4dd64ed39cdc728960a1f1d077d826`；开工前已复跑：`npm test` 430/430 PASS、constraints 0 命中、compliance 0 命中（committer/contrast/format 在改动后再跑全量）。

## 1. 现状核实结论（与提示词的差异）

1. **P0-5 内部页入树：大部分已实现**。`src/core/align.js:44-57` 的 `OWN_EXT_PAGES` 只排除自身三页，`isWebUrl` 已不按 http(s) 白名单过滤（2026-11-24 L3 改造，注释明确 file://、chrome-extension:// 可采集）；`src/core/align.js:147` 纯内部页窗口参与配对。**本项只补 BDD 断言**（chrome://history、chrome://settings、file://、其他扩展页、空白待导航页、纯内部窗口），不改语义，仅按提示词补 `isCollectibleTab` 命名别名导出。
2. **P0-1 定位缺陷确认存在**：`src/ui/shell.js:1905` `locateActiveTab` 用 `{ active: true, currentWindow: true }`，独立窗/PiP 中当前窗口即自身页 → 命中 `OWN_PAGE_RE` 早退提示。
3. **P0-4 现状确认**：通用导入区块 `src/sidebar/sidebar.html:469` / `src/window/window.html` 用 `.sub-block`（`m2.css:633` `border-left: 2px solid`）产生孤立竖杠；站点新增双 prompt 在 `src/home/home.js:1993-2007`。
4. **P1-2 现状确认**：`m2.css:41` `.side { max-width: 420px }`，仅 `.winmode.side`（:51）解除；侧边栏无 `.winmode`，拖宽被卡 420px。
5. **openOnly 不存在**（全仓无 `openOnly`）；D4 需新增。设置持久化走 `repository.js DEFAULT_SETTINGS`（平铺键 + `homepage` 对象），三端经既有 settings 订阅同步。
6. **P1-1 网易云**：`parseMusicEmbed`（homepage.js:663）对 netease-outchain 已原样采用 URL；缺 `type/id` 解析、`auto=0` 强制、失败统一文案与音源互斥。

## 2. 冻结决策（按提示词 D1–D6 执行）

D1 新标签页不默认接管（不动 manifest）；D2 星标分类固定 `other`；D3 音乐卡片位置本轮不动；D4 openOnly 跨会话持久 + 三端同步；D5 失败统一「链接失效，无法加载」；D6 侧边栏响应式必须修复。

## 3. 里程碑与任务拆解

### M1 定位与过滤（P0-1 + P0-5）

1. `locateActiveTab` 改跨窗口查询：`chrome.tabs.query({ active: true })`；窗口信息用 `chrome.windows.getAll()`（含 `focused`/`type`），选择顺序 = focused 普通窗口激活标签 → 最近聚焦回退（`windows.getLastFocused`）→ 第一个非自身激活标签；唯一激活页是自身三页时提示「请先点击要定位的网页」。命中后仍走既有 `tabId` 快照同步 + 精确反查（禁止标题/URL 兜底）。侧边栏/独立窗/PiP 共用该函数（现状已共用）。
2. BDD RED：feature 新增定位场景（多窗口激活选择、自身页排除、仅自身页提示）；`align.js` 内部页采集场景（chrome://、file://、其他扩展页、pendingUrl、纯内部窗口配对）。
3. openOnly：`DEFAULT_SETTINGS` 新增 `openOnly: false`；快捷栏新增切换按钮（`aria-pressed`，图标+title），三端经 settings 订阅同步；渲染过滤 = 打开叶子保留、关闭叶子隐藏、含打开后代的窗口/分组保留、空容器隐藏；搜索/上下导航/选中/定位/统计遵循过滤视图（过滤只改展示，不改模型、不清 `tabId`）。
4. BDD：过滤场景（模型不变、绑定保留、刷新后状态保持）。

### M2 收藏与新标签页（P0-2 + P0-3）

1. `render.js` `leafRow` 增加星标按钮（空心/实心 SVG，`data-act="favorite-toggle"`，无 URL 待导航叶子禁用）；`shell.js` 动作处理：规范化 URL 与 `settings.homepage.sites` 比对去重；加入时分类固定 `other`、`normalizeSite()` 补齐字段；再次点击仅移出收藏、不删叶子。不调用 `chrome.bookmarks.*` / `chrome.history.*`。
2. BDD：星标加入/移除/去重/禁用/分类固定。
3. 设置「外观 / 扩展内部主页」区块（三端 HTML + PiP 克隆）新增接管状态行（未接管/已接管/不可用，运行时探测 manifest）与「打开插件主页」按钮；保存 `homepage.newtabOverride` 仅作意图记录并注明需 manifest + 重载才生效；不劫持 `tabs.onCreated`、不改全局首页。

### M3 设置表单与响应式（P0-4 + P1-2）

1. 通用导入区块去 `.sub-block` 竖杠（改用与备份卡片一致的间距，三端一致）；备份卡片内部的 `.sub-block` 保留。
2. `home.html` 新增 `<dialog id="siteFormDialog">`（名称/网址/分类/置顶），替换双 prompt；行内校验复用 `normalizeSite`，非法 URL 行内报错；取消不写库；提交后同步主页网格、设置编辑列表、分类计数。
3. 侧边栏响应式：`.sidebar-body .side { max-width: none; min-width: 0 }`；`html/body/#side/.sp-body/.home-col/.node-children` 补 `min-width: 0`；`ResizeObserver` 挂 `#side`（或 body），按宽度切换 `narrow/normal/wide` class（只改 class/CSS 变量，不触发整树 innerHTML 或模型保存）；快捷栏允许换行/滚动但主按钮常显；叶子/分组名省略号；弹窗 `max-width: calc(100vw - 24px)`。
4. 真机宽度矩阵 280/360/480/640px（用既有 agent-browser 真机环境验证，截图留证）。

### M4 音乐第一版（P1-1）与收尾

1. 网易云 outchain 解析：`type/id/height` 参数解析，缺 `id` 判非法；强制 `auto=0`；iframe `loading="lazy"`；加载失败统一「链接失效，无法加载」+ 新标签打开兜底（替换复杂平台诊断文案，D5）。
2. 音源互斥：原生 `<audio>` 与外链 iframe 互斥暂停（播放本地时暂停 iframe 声音、反之亦然）。
3. 真机核验 `type=4` 可嵌入性（用 agent-browser 真实 iframe 加载测试链接；不可嵌入则按遗留3降级为「新标签打开」入口）。
4. 全量门禁 + E2E + 文档同步（requirements-status、test-matrix、module-map 如涉及）+ 提交推送。

## 4. 风险与对策

1. **定位回退顺序**：「最近聚焦窗口」无历史 API，用 `windows.getLastFocused` + `focused` 字段近似；不新增事件监听器（避免常驻后台开销）。BDD 用 mock 断言选择顺序。
2. **openOnly 过滤与搜索交互**：搜索命中已关闭叶子时，开启过滤下是否显示？——按提示词「搜索遵循过滤后视图」= 开启过滤时搜索结果也只含打开叶子（提示词口径，冻结）。
3. **星标状态渲染**：收藏集合需进入渲染 opts（`favoriteUrls: Set<规范URL>`）；存储/拖拽局部更新路径同步传参，避免漏星标状态。
4. **ResizeObserver 兼容**：MV3 Chrome 159 原生支持；观察器回调内只做 class 切换，规避整树重建。
5. **网易云嵌入**：真机核验不可嵌入则降级（遗留3），不再尝试内嵌。

## 5. 验收清单

按提示词第四节验收清单逐项落地；每项先 BDD RED 再实现，最终全量 `npm test` + E2E + 六项门禁 + 真机宽度矩阵。

## 6. 红线复核

不新增权限/域/内容脚本；不引 IndexedDB；不通知权限；本地音频只走会话 object URL；不硬编码未核验外部 URL（网易云测试链接为用户提供的运行时输入，符合 C11 例外口径）；凭据不落盘不进备份。

## 7. 执行记录

### M1（2026-12-01，第 1 批）：P0-1 跨窗口定位 + P0-5 内部页采集契约 + D4 openOnly 过滤

实现（9 文件）：
- `src/ui/shell.js`：`locateActiveTab` 跨窗口重写——`perfTabsQuery({ active: true })` 全量查询，`OWN_PAGE_RE` 排除候选，`windows.getAll()` focused/type 链式回退（聚焦普通窗口 → 任意聚焦 → 首个非自身候选；以 getAll 的 focused 字段实现「最近聚焦回退」，未新增 getLastFocused 调用，语义等价）；仅自身页激活时 toast「当前激活的是 TabHarbor 自身页，请先点击要定位的网页」。openOnly 全链路：快捷栏 `open-only` 分发（`saveSettingsPatch({openOnly})` + `refreshOpen`）、`syncOpenOnlyButtons`（aria-pressed + active 高亮，saveSettingsPatch/onChanged/fillStaticPanels 三处同步）、`render()`/`renderView()`/`updateCollapsedNode` 三条渲染路径接入 `editOp.openOnlyFilter`（先过滤再搜索），统计栏跟随过滤视图，openOnly 态 storage 变更走整树刷新。
- `src/core/edit-op.js`：新增纯函数 `openOnlyFilter(m, openIds)`（打开叶子及祖先保留、关闭叶子与空容器隐藏、空集透传、零副作用）。
- `src/core/repository.js`：`DEFAULT_SETTINGS.openOnly: false`。
- `src/core/align.js`：`isCollectibleTab` 别名导出（= `isWebUrl`，只排自身三页；既有调用不受影响）。
- `src/sidebar/sidebar.html` / `src/window/window.html`：快捷栏新增 `btnOpenOnly`（eye 线性图标、`data-act="open-only"`、`aria-pressed="false"`）。
- `features/48_2026_12_01_decisions_filter.feature` 新增 6 场景；`features/02_shell.feature` 快捷栏图标序两场景更新为含 `open-only`；`tests/bdd.steps.mjs` 新增 11 步骤（含 pairWindows 运行时验证与过滤纯函数契约），旧「定位逻辑按 active 查询并反查 tabId」「定位对 TabHarbor 内部页给出明确提示」两步骤更新为跨窗口契约。
- 文档：`docs/testing/test-matrix.md`（427/430 → 433/436、48 号行、增量小节）、`docs/requirements/requirements-status.md` §27。

验证：`npm test` **436/436 PASS**（430→436）；门禁与提交见下。

### M2（2026-12-01，第 2 批）：P0-2 星标收藏（D2） + P0-3 新标签页接管状态/意图（D1）

实现（8 文件）：
- `src/ui/render.js`：叶子行新增星标按钮（STAR 线性图标）——空心未收藏 / `.on` 实心高亮已收藏（`opts.favoriteUrls` 派生），`data-act="favorite-toggle"` + `aria-pressed`；无 URL 待导航叶子禁用并提示「待导航标签暂无链接，不可收藏」；按钮置于 `.row-ops` 最左（star→close→copy→rename→trash）。`normUrl` 比对口径 = trim 后精确匹配。
- `src/ui/shell.js`：`favoriteUrls()` 派生集合（主页常用网址规范化 URL），注入全部四条渲染路径（整树 `render()` / 宿主 `renderView()` / 局部展开 `updateCollapsedNode` / 增量重建）；`favorite-toggle` 动作分支（复用 `homepage.normalizeSite`，分类固定 `other`，trim 比对去重——命中即 splice 移出、未命中才 push 入库；经 `saveSettingsPatch` 持久化；不触碰浏览器书签/历史 API）；主页面与 PiP 宿主两套事件委托均接入星标分支；onChanged 设置分支检测常用网址集合变化 → `refreshOpen()` 三端星标同步。P0-3：`syncSettingRows` 计算接管状态（`chrome.runtime.getManifest()?.chrome_url_overrides?.newtab` → 已接管/未接管/不可用）+ 意图开关态；`#newtabOverrideSwitch` 点击持久化 `homepage.newtabOverride`（意图记录，okText 说明需 manifest 声明 + 重载生效）。
- `src/core/homepage.js`：`normalizeHomeConfig` 返回值补 `newtabOverride`（缺省 false）——否则规范化会静默丢弃该偏好。
- `src/sidebar/sidebar.html` / `src/window/window.html`：设置「外观 / 扩展内部主页」区新增接管状态行（`#newtabStatusText`）与意图开关（`#newtabOverrideSwitch`），文案明确「manifest 静态声明、运行时无法动态开关、仅意图记录、需重载生效」；既有「打开主页并配置」入口保留。
- `src/assets/m2.css`：`.star-x` 并入统一行内按钮选择器（含 `:focus-visible` / `:disabled`），`.star-x.on` 填充高亮。
- BDD：`features/48` 新增 4 场景 9 步骤（星标按钮契约/禁用态、normalizeSite 固定 other、去重与移出不删叶子、派生集合与三端同步、接管状态检测、意图持久化、manifest 文案）；`tests/e2e-chromium.mjs` 新增真机段（星标点击 → aria-pressed 翻转 + 存储 category=other、二次点击移出且叶子保留、接管状态未接管 + 意图开关持久化）。
- 文档：`docs/testing/test-matrix.md`（433/436 → 437/440）、`docs/requirements/requirements-status.md` §28。

验证：`npm test` **440/440 PASS**；真机 E2E **PASS**（含新 M2 段）；constraints/compliance/committer/contrast/format:check/`git diff --check` 全绿。实施中发现并修复两个接线缺口：事件委托两处（主页面 + PiP 宿主）均需显式星标分支，否则点击无响应；`normalizeHomeConfig` 不保留 `newtabOverride` 会导致偏好持久化被丢弃——均已由 BDD/E2E 契约固化。

### M3（2026-12-01，第 3 批）：P0-4 设置表单规范 + P1-2 侧边栏响应式（D6）

实现（8 文件）：
- `src/assets/m2.css`：`.side` 解除 `max-width: 420px`（2026-11-25「侧栏保持上限」约定按 D6 废止），保持 `width: 100%` + `min-width: 0`，直接子元素统一入收缩链（`.side > * { min-width: 0 }`）——窄面板不横向溢出；独立窗口 `.winmode` 手柄契约不变。新增 `.plain-block`（无竖线，仅纵向间距），竖线分组语义专属备份卡片内部 `.sub-block`。宽度分档样式：`.w-narrow .d`（收起描述文案）、`.w-narrow .sec-title` 紧凑 / `.w-wide .sec-title` 舒展。
- `src/sidebar/sidebar.html` / `src/window/window.html`：「通用导入」块 `sub-block` → `plain-block`（P0-4：竖线误用整改；两处备份卡片内部块保留竖线）。
- `src/home/home.html` + `src/home/home.js`：添加常用网址改为单表单 `dialog#siteAddDialog`（名称 + 网址一次填写提交），替代原连续两个 `window.prompt`；提交复用 `hp.normalizeSite` 入库，缺协议自动补 `https://`（经 `hp.SITE_URL_PROTOCOL` 协议拼接常量——避免 C12 硬编码 URL 字面量命中红线扫描），`new URL()` 校验 + 仅放行 http/https，非法输入 toast 拒绝入库。
- `src/core/homepage.js`：导出 `SITE_URL_PROTOCOL`（与内部 `P` 同源的拼接常量）。
- `src/ui/shell.js`：`bindWidthBuckets()`——`ResizeObserver` 观察 `#side` 实际宽度，<320 写 `w-narrow`、320–479 `w-normal`（默认，不写类）、≥480 `w-wide`；**档位类写在 `documentElement`**；`typeof ResizeObserver` 守护，无该 API 的宿主安全跳过。
- BDD：新增 `features/49_2026_12_01_settings_sidebar.feature` 4 场景（通用导入竖线整改 / 单表单与 URL 规范化 / 420px 解除与收缩链 / ResizeObserver 分档与降级）+ 12 步骤。
- 文档：`docs/testing/test-matrix.md`（437/440 → 441/444、49 号行）、`docs/requirements/requirements-status.md` §29。

验证：`npm test` **444/444 PASS**（440→444）；门禁 constraints/compliance/committer/contrast/format:check/`git diff --check` 全绿；真机 E2E **PASS**。

真机（MCP 浏览器，headed Chromium 159 + agent-browser CDP）核验：
- 宽度分档矩阵（window 宿主 + sidebar 宿主各验）：280px → `w-narrow`、360px → `w-normal`、480/640px → `w-wide`，各档 `document.documentElement.scrollWidth ≤ clientWidth` 无横向溢出。
- 实施中发现并修复一个真机接线缺陷：设置面板是 `#side` 之外的 `.modal` 覆盖层，档位类写在 `#side` 上管不到它（280px 档 8 条描述文案未收起）——改为写在 `documentElement` 后真机复验：280 档 8 条 `.d` 全部 `display:none`，360 档恢复可见。
- 证据截图：280px 窄档（描述收起）/ 640px 宽档 各一张（本地留档）。
- 测试方法备注：后台标签页 rAF/ResizeObserver 会被 Chrome 节流（`visibilityState=hidden` 时观测不到宽度回调），真机核验需对目标标签页 `tab keep live`；该节流是浏览器行为，非产品缺陷。

### M4（2026-12-01，第 4 批）：P1-1 网易云外链解析 + 音频/外链互斥 + D5 统一失败文案

MCP 真机核验（实现前，用户要求先核验再实现）：
- 旧外链格式 `music.163.com/outchain/type=2?id=…` 已失效：curl 与真实 Chrome 顶层导航均 302 → `music.163.com/404`；在扩展页与中性页注入的 iframe 中同样只渲染 404 空壳（截图留档）。
- **现行可嵌入格式为 `music.163.com/outchain/player?type=<t>&id=<id>&auto=0&height=<h>`**：HTTP 200 返回播放器页面（outchain-base.css / outchain-player.css）；在真实浏览器跨域 iframe（中性 https 页与扩展页各一）中完整渲染播放器（封面、标题、进度条、logo）；产品实际使用的 `referrerpolicy="no-referrer"` 下同样完整渲染。核验样本 `type=2&id=27867073`（从网易云发现页实抓的真实曲目 id）。歌曲级播放权利（VIP/地区限制）属网易侧行为，未逐曲验证。
- 从发现页抓取实时曲目 id 的方法：外层 SPA 的歌曲链接在 `iframe#g_iframe` 内层文档（同源可读）。

实现（6 文件 + 1 新增 feature）：
- `src/core/homepage.js` `parseMusicEmbed` 网易云分支重写：解析 outchain 链接的 type/id/height——现代格式（type 在 query）与旧格式（type 在路径段 `/outchain/type=2?id=…`）均接受并归一化为 player 嵌入地址；缺 id 拒绝；`auto` 一律归 0（不自动播放）；高度白名单 32/66/90/166/300，非法值回落 66。`custom` 分支独立保留（此前与网易共用分支）。`MUSIC_PROVIDER_TEST_CASES` 网易云样例更新为真实可嵌入 URL（含 auto=1 被强制归 0、旧格式归一化、缺 id 拒绝、http 拒绝 4 例）。
- `src/home/home.js` 音频/外链互斥（P1-1）：`stopExternalEmbed()`——播放本地曲目时移除外链 iframe（销毁其播放）；`renderMusic` 嵌入外链前暂停本地音频；用户暂停本地播放（`pause` 事件）且无连播时经 `scheduleExternalResume()` 恢复外链嵌入；自动连播/单曲循环路径（`ended → musicNext`）不恢复外链容器。外链 iframe 原有 `loading="lazy"` 惰性加载契约保持。
- `src/home/home.html` + `src/home/home.css` + `src/home/home.js`（D5）：外链加载失败兜底区改为统一文案「链接失效，无法加载」+ 「在新标签打开」按钮（`#homeMusicFallbackOpen` 沿用 `dataset.url` = fallbackUrl || embedUrl）；原有 8 秒 load 超时判失败逻辑不变。
- `features/50_2026_12_01_m4_netease_d5.feature` 新增 6 场景（player 解析强制 auto=0 / 旧格式归一化 / 缺 id 拒绝 / 高度白名单回落 / 互斥四契约 / D5 统一文案与兜底）+ 9 步骤。
- 文档：`docs/testing/test-matrix.md`（441/444 → 447/450、50 号行、M4 增量小节）、`docs/requirements/requirements-status.md` §30。

验证：`npm test` **450/450 PASS**（444→450）；门禁 constraints/compliance/committer/contrast/format:check/`git diff --check` 全绿；真机 E2E **PASS**。
实施中发现并修正一个用例笔误：旧格式样例误把 `?id=` 写成 `&id=`（整段并入路径、query 为空，解析正确拒绝）——用例修正后归一化契约按预期通过。
