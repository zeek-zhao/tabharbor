# TabHarbor 测试矩阵（test-matrix）

> 重建于 2026-11-24，2026-11-27 AI 任务轮复核，2026-11-29/30 增量补记。
> 当前 feature 文件声明 **492 个场景**；场景大纲按示例展开后 `npm test` 执行 **496 个场景实例**（本表 347 为 2026-11-27 基线快照；39–47 与增量以 `features/` 与实际 runner 输出为准），另有 Gherkin runner 大纲单测 + 真机 Chromium E2E + 六项门禁。

## 1. BDD 场景分布（当前 492 个 feature 场景声明；下表 347 为 2026-11-27 基线快照，v0.3.0 发布时为 249；大纲展开后本轮执行 496 个场景实例；`npm test` = runner 单测 + bdd-runner + 样例校验）

| feature | 场景数 | 覆盖域 |
| --- | --- | --- |
| 01_model | 27 | 三层树模型、移动/互转/防环、拖拽 |
| 02_shell | 25 | 壳渲染、统计底栏、指南/快捷键、全屏待实现契约 |
| 09_import_export | 24 | JSON/HTML/LinkMap 导入导出、本地/Gist 备份恢复 |
| 06_visual | 19 | 行内按钮、favicon 状态、打开高亮/关闭灰显 |
| 16_menu_backup_audit | 17 | 加密备份信封、两步卡片、恢复失败四分类 |
| 15_homepage_audit | 15 | 主页配置、搜索引擎、常用站点 |
| 05_align | 15 | 启动归类、窗口配对、打开态派生（tabId-only） |
| 11_trash | 14 | 回收站删除（**同步关闭网页**）/恢复/彻底删除/条目清洗 |
| 12_invariants | 13 | 树不变式、脏节点修复、快照一致性 |
| 07_ops | 12 | 双击打开、批量打开、同 URL 多开、复制 |
| 17_ui_audit | 11 | 定位加固、行内按钮审计、备份 UI |
| 08_menu | 10 | 右键菜单收敛（叶子仅删除） |
| 04_manifest_sw | 10 | manifest 权限最小化、命令、右键菜单注册 |
| 14_d1d21_cases | 8 | D1-D21 定稿验收 Case1-8 |
| 13_window_lifecycle | 7 | 窗口↔分组互转、离线窗口 |
| 19_adjacent_insert | 6 | **相邻插入**（锚点右侧、批量递增、跨窗口隔离） |
| 20_leaf_order_pending_url | 6 | 模型树位次插入（同父锚点后/跨父兜底）、pendingUrl 补收、定时备份口径 |
| 21_backup_three_categories | 12 | 本地明文/加密、Gist login 加密与 owner.login 解密、旧 Gist 兜底、HTML、alarm、权限红线、三宿主 UI |
| 22_snapshot_import_classification | 8 | 完整快照覆盖恢复 vs 书签交换合并、分类嗅探、非法拒绝、三宿主确认契约 |
| 23_window_resize | 3 | 宽度 clamp 300–720、开窗读保存宽度、winmode 手柄与持久化 |
| 24_homepage_wallpaper | 9 | 壁纸 schema/规范化/本地图片/导入导出/用户输入的 https 链接（伪协议拒绝）/二选一 |
| 25_settings_migration | 6 | 设置版本迁移：站点补齐、引擎回退、隐藏站点不重复加回、一次性升级弹窗 |
| 26_homepage_settings_layout | 1 | 主页设置分类两栏布局、窄屏回退单列 |
| 27_bookmark_tree_tolerance | 3 | 纯书签树 JSON 容错解析、shell 分流、版本不符快照不静默合并 |
| 28_local_image_interaction | 2 | 本地图片选择/预览/移除拆分、导入确认文案含壁纸 |
| 29_bounds_merge_and_drag_guard | 2 | saveBounds 合并写入、拖拽监听解绑与失焦兜底 |
| 30_background_open_focus | 6 | 后台打开焦点留插件（默认后台、Ctrl+Shift+Enter 显式聚焦、主页搜索/站点后台） |
| 31_bookmark_navigation_categories | 4 | 常用网址普通跳转 + 分类置顶（不调用 chrome.bookmarks、分类分组、置顶排序） |
| 32_offline_home_decorations | 3 | 离线主页装饰（时钟/日期/问候、快捷条、本地便签、快捷键提示卡，纯本地） |
| 33_external_music | 8 | 音乐结构化编辑、曲目元数据、供应商 URL 分类、目录/流区分、Jamendo 不发 API 请求、旧外链播放器安全契约 |
| 34_weather_card | 6 | 天气卡片（手动城市、白名单请求、显式定位、系统/浏览器恢复指引、低精度单次请求和失败重试） |
| 35_featured_wallpaper_gallery | 4 | 精选壁纸画廊（10 张原创 CC0 + 元数据、远程模式清本地元信息、8 秒超时回退） |
| 36_2026_11_27_audit | 13 | 2026-11-27 审计修复（叶子行尾垃圾桶、foreground 打开模式、常用网址分类chip+列数、在线壁纸图源白名单、天气定位错误可读化+重试、多条便签、快捷键卡默认展示、顶部音乐入口、主页 footer） |
| 37_2026_11_27_review | 5 | 2026-11-27 复核修复（叶子右键彻底禁用、焦点回收覆盖新建标签/游离窗口、音乐/设置入口解耦、分类chip单选+恢复推荐站点、openTabsInBackground/notes 旧状态源收敛） |
| 38_keymap_foreground | 4 | AI 任务轮（foreground 默认打开、快捷键动作注册表+录制/冲突/恢复、左右键焦点切换、完整音乐播放器、天气预报 4 天） |
| 39–44（2026-11-28 复核/实测） | 35 | 四轮复核修复、浏览器实测任务（快捷键归属/性能/主页/天气/音乐/设置六分页/UI） |
| `tests/bdd-runner.test.mjs` | 1 | Gherkin 场景大纲解析、表格替换、空例子处理（Node 单测，不计入 feature 场景数） |
| 45_2026_11_29_trash_keymap_repository | 14 | 回收站一键清空（纯函数+两步确认）、设置四分类与快捷键双表同源、仓储门面读写/规范化/订阅、定位状态机与冻结文案、性能样本与别名清理 |
| 46_2026_11_29_review_9ce854a | 13 | 仓储并发与校验、多宿主搜索防抖、本地音频边界、天气权限/低精度选项、音乐分类、便签与导入导出回归 |
| 47_2026_12_01_expand_chunk | 3 | 大子树分块展开纯函数契约：子树叶子计数、层级组合序列与整树渲染一致、折叠子分组空占位 |
| 48_2026_12_01_decisions_filter | 10 | TH-PLAN-2026-12-01-03 M1+M2：跨窗口定位（active 全量查询/自身页排除/聚焦普通窗口优先）、内部页采集契约（chrome:///file:///他扩展页/pendingUrl/纯内部窗口配对、isCollectibleTab 别名）、openOnly 快捷栏开关（aria-pressed/持久化/三端同步/过滤视图不改模型）、星标收藏（固定 other/去重/移出不删叶/双委托接线）、新标签页接管状态与意图偏好（manifest 只读/需重载） |
| 49_2026_12_01_settings_sidebar | 4 | TH-PLAN-2026-12-01-03 M3：通用导入块竖线整改（plain-block，备份卡片内部块保留）、添加常用网址单表单（siteAddDialog、normalizeSite、缺协议补 https 经 SITE_URL_PROTOCOL、非法拒绝）、侧栏解除 420px 上限（min-width:0 收缩链、winmode 手柄不变）、ResizeObserver 宽度分档（<320 窄/320–479 常规/≥480 宽，档位类在 documentElement，无 RO 环境安全跳过） |
| 50_2026_12_01_m4_netease_d5 | 6 | TH-PLAN-2026-12-01-03 M4：网易云 outchain 解析（player/旧格式归一化/缺 id 拒绝/auto 强制 0/高度白名单回落 66）、音频与外链 iframe 互斥（播放本地移除外链/嵌入暂停本地/暂停恢复/连播不恢复）、外链失败统一文案「链接失效，无法加载」+ 新标签打开兜底（D5） |
| 51_2026_12_02_filter_toolbar_highlight | 8 | TH-PLAN-2026-12-02-01 P0-1/P0-2/P0-3：openOnly 空集空视图与透传修复、visibleModel 统一组合口径（先搜索后 openOnly，四处渲染路径收口）、键盘导航/相邻删除可见视图闭环、快捷栏 btnOpenMode 单按钮前后台循环（aria-pressed/持久化/设置面板同源）、btnResync 手动刷新（有变更落库/无变更提示）、定位祖链展开+强高亮 2 秒自动清除（reduced-motion 降级）、定位失败不加高亮 |
| 52_2026_12_02_weather_newtab | 5 | TH-PLAN-2026-12-02-01 P0-4/P0-5：geoDiagnosticMessage 五类诊断文案（无 API/权限拒绝/服务不可用/超时/未知）、permissions.query 预检+err.code+同步抛错兜底、定位成功写坐标失败保上次配置+手动城市常驻、新标签指引卡三态+不可检测兜底+隐身与企业策略说明、三步指引+四按钮+重新检测辅助提示 |
| 53_2026_12_02_music_platform | 7 | TH-PLAN-2026-12-02-01 P1-1/P1-2/P1-3：外链模式我方控件置灰不隐藏（ext-locked+说明+Mini/Normal 可用）、MUSIC_PROVIDER_CAPABILITIES canUseNativeControls、歌单 430 高度+load 清计时器+20s 超时、候选按平台分组（netease 单曲+歌单 selfTest 标注/其他平台不编造/本机自测说明）、provider change 重绘+一键填入+核对提示、file/blob/data 伪协议与本地绝对路径拒绝、会话地址不持久化提示 |
| 54_2026_12_02_locate_highlight_filter | 10 | TH-PLAN-2026-12-02-02 P0-1~P0-4：定位高亮选择器修正（`.leaf.locate-highlight` 叶子直选 + 容器行双写 + reduced-motion）、flash 契约（2s 自动清除/清旧/失败不加类）、openOnly 空态提示与动态 title、realignSelectionToView、定位被过滤隐藏显式 toast、宿主各自 collapsed、主宿主快捷栏三按钮独立绑定缺陷回归、openMode 动态 title、全屏占位禁用 |
| 55_2026_12_02_netease_queue | 16 | TH-PLAN-2026-12-02-02 P0-5/P1-1~P1-3：parseNeteaseOutchain（type2/type4/legacy/缺 id）、playlistDetailToQueue 3 曲真实夹具（dt ms→s、协议相对封面补 https、白名单 schema）、fetch 注入 fetcher 失败文案、SW netease-playlist-detail + NEED_PERMISSION、页面 contains→request 权限链路、队列模回绕 + 行高亮、会话内存不落盘、renderMusic 队列分支（单曲 outchain 回退 + ext-locked + lockNote）、填入即解析、拉取按钮绑定 + 动作行换行（真机回归）、拉取守卫 parseNeteaseOutchain（真机回归）、拉取成功激活卡片与游标（真机回归）、队列模式四态收敛（真机回归）、geoDiagnosticMessage no-api 文案 |
| 18_merge_audit | 6 | 菜单收敛/PiP 宿主化/打开态/定位静态契约 |
| 03_storage | 6 | 存储读写、实时广播 |
| 10_samples | 3 | 样例数据合法性、指南当前状态断言 |
| 00_smoke | 1 | 工程骨架冒烟 |

### 2026-11-30 增量覆盖

- `02_shell`：容器自定义右键菜单 DOM 移除。
- `08_menu`：窗口/分组右键菜单收敛为空；行内动作顺序、aria、防冒泡和打开/关闭禁用契约。
- `33_external_music`：原生播放器 mini/normal、列表显隐、歌词位、曲目来源/许可元数据、结构化编辑及目录/嵌入/HTTPS 流分类；测试只验证本地解析，不验证第三方播放。
- `34_weather_card` 与 `46_2026_11_29_review_9ce854a`：定位服务恢复说明、低精度单次定位选项、忙碌/失败恢复路径。
- `44_2026_11_28_browser_tasks`：主页分区持久化、音乐播放器列表 DOM 与控件状态更新隔离、性能计数器源码契约。
- `tests/bdd-runner.test.mjs`：Chinese Gherkin 场景大纲行替换、缺失例子处理的独立 Node 回归。
- 行内动作样式：共享颜色、focus-visible 和 disabled 契约；以 CSS 静态断言及 contrast 门禁覆盖。
- 主页局部渲染任务本地证据（2026-11-30）：当时 `npm test` 421/421 场景实例 PASS，runner 单测及 JSON/HTML/M3 样例校验通过；`npm run test:e2e` 本地 Chromium PASS；constraints、compliance、committer、contrast、format:check 均 PASS。此处保留为前一轮执行记录，不代表本轮新增任务结果。真实浏览器定位权限、第三方音乐播放及性能 DOM 节点/时延未由该轮覆盖。

### 2026-11-30 增量：关闭动作、折叠计数与播放器链接

- `08_menu`：runtime BDD 直接执行树渲染器，验证无 opened 后代时 `close-all` 节点不生成、存在时窗口与两级祖先分组均显示，局部渲染继承打开计数。
- `33_external_music`：曲目 URL 规范化/持久化恢复，播放器模式变化不改 URL；媒体 error code 与播放策略错误提示源码契约。该层没有验证任何第三方音源可播放。
- `tests/perf-visual-audit.mjs --fold-only`：真实 HeadlessChrome 159 MV3 扩展，100/500/1000 合成叶子，单窗口整树 collapse/expand 10 次（每档 5 次收起、5 次展开）。合成标签由 `perf_t*` ID 在 storage 与 DOM 精确核验；保留并合并真实环境标签模型，背景叶子单列，不改浏览器同步行为。每档 1 个环境叶子，实际总树叶 101/501/1001。收起保持 click→2 rAF 口径；展开自 2026-12-01 分块实施起改为「首帧（click→2 rAF）+ 完成（目标子树叶数达契约）」双指标。2026-12-01 实施后同批主壳结果：100 档收起 31.4/32.9ms、展开首帧 32.5/32.7、完成 32.5/32.7（≤300 阈值内同步路径不变）；500 档整树 11.50ms/7910 DOM、收起 25.5/25.8、首帧 33.7/34.1、完成 189.1/195.5；1000 档整树 28.30ms/15410 DOM、收起 22.1/25.4、首帧 34.4/34.9、完成 192.9/203。PiP 同批：500 档首帧 34.8/35.3、完成 173.3/190.9；1000 档首帧 34.8/43.2、完成 174.4/224.8。`after.leaves` 表示合成与环境叶子总数，并分别记录 `syntheticLeaves`、`ambientLeaves`、`totalLeaves`。历史对照：分块实施前同口径批次 1000 档主壳展开（整段）p50/p95 为 64.3/79.5ms（另有 164.4/186.8ms 批次），PiP 为 83.6/95.4ms。批次间波动明显，单机小样本按区间表述，不代表真实用户体验；方案与实施记录见 `docs/history/exec/2026-12-01_EXPAND_PERF_PLAN.md`。
- 主页音乐 URL 回归：真实 Chromium 注入 SoundCloud source/embed/fallback 与本地曲目，拦截第三方 iframe 请求；切换 Mini/Normal、列表/歌词显隐并重载，断言 storage/DOM URL 保持一致。此测试覆盖保存和显隐/恢复，不测试第三方播放。MDN MP3 候选（直链见需求台账）2026-12-01 已核验 HTTP 200 / `audio/mpeg` / 约 1.75MB / 支持 Range，素材随 `mdn/learning-area` 仓库以 CC0 1.0 发布；仍未实播/解码，不作为已验证可播音源。

### 2026-12-01 增量：大子树分块展开（方案 A）

- `47_2026_12_01_expand_chunk`：纯函数契约 3 场景——`subtreeLeafCount` 模型级计数（窗口 400/分组 100、与折叠集合无关）、`renderChildrenLevel` 组合输出的分组/标签顺序与 `renderChildrenInner` 一致、折叠子分组输出空占位且不含其标签。
- 产品实现：`src/ui/render.js` 新增 `subtreeLeafCount/renderChildrenLevel/renderTabsSlice`；`src/ui/shell.js` `updateCollapsedNode` 展开路径子树叶子 > 300 时走 rAF 分块（首片 ≤150），取消契约 = 目标容器 `dataset.foldGen` 代号失配或元素断连；拖拽悬停展开保持同步整写。设计见 `docs/history/exec/2026-12-01_EXPAND_PERF_PLAN.md` §3.1，结果见 §6。
- E2E（真实 Chromium）：合并 400 叶分块模型（与样例 concat 写入，不替换键）——展开完成契约 400/400、中途折叠取消后 400ms 仍 0 叶、样例兄弟窗口 ElementHandle 身份保持。
- 基准双指标结果见上节 `--fold-only` 条目；无头 PiP 遮挡停帧由「前置 + 微小输入推动 BeginFrame」完成计量，真实置顶窗常亮不受影响。

### 2026-12-01 增量：固化决策 M1（跨窗口定位 / 内部页采集 / openOnly 过滤）

- `48_2026_12_01_decisions_filter` 6 场景：定位跨窗口查询（`perfTabsQuery({ active: true })`，无 `currentWindow`）+ 自身三页排除 + 聚焦普通窗口优先选择链；仅自身页激活提示「请先点击要定位的网页」；采集判定 `isCollectibleTab` 别名（= `isWebUrl`，只排自身三页）+ pairWindows 运行时验证 chrome:///file:///他扩展页建叶、自身页不建叶；openOnly 快捷栏按钮（`aria-pressed` 初始态）+ `DEFAULT_SETTINGS.openOnly:false` 持久化 + onChanged 三端同步 + 过滤视图纯函数契约（隐藏关闭叶子与空容器、保留打开叶子及祖先、不改模型不清 `tabId`）。
- `features/02_shell.feature` 快捷栏图标序两场景更新为含 `open-only`（locate,toggle-all,links,**open-only**,trash,history,fullscreen,theme[,pip]）。
- 产品实现：`src/ui/shell.js` `locateActiveTab` 跨窗口重写（`windows.getAll` focused/type 链式回退，替代计划草案中的 getLastFocused，语义等价：聚焦普通窗口 → 任意聚焦 → 首个非自身候选）；`render()/renderView()/updateCollapsedNode` 三条渲染路径统一接入 `editOp.openOnlyFilter`（搜索遵循过滤后视图：先过滤再匹配），统计栏跟随过滤视图；storage 变更在 openOnly 态走整树刷新避免增量重建穿透过滤。
- 证据：`npm test` 436/436（本批 +6）；后续门禁见计划文档执行记录。

### 2026-12-01 增量：固化决策 M2（星标收藏 D2 / 新标签页接管状态 D1）

- `48_2026_12_01_decisions_filter` 增至 10 场景（本批 +4）：星标按钮契约（空心/实心 `.on`、`aria-pressed`、`data-act="favorite-toggle"`）+ 无 URL 待导航叶子禁用提示；收藏动作复用 `homepage.normalizeSite` 且分类固定 `other`、trim 比对去重（命中 splice / 未命中 push）、不触碰浏览器书签/历史 API、主页面 + PiP 宿主两套事件委托接线；移出收藏只动 `settings.homepage.sites` 不删模型叶子；星标状态由常用网址 URL 集合派生并注入四条渲染路径、onChanged 集合变化跨端同步；接管状态读 `chrome.runtime.getManifest()?.chrome_url_overrides?.newtab`（已接管/未接管/不可用）+ 意图偏好 `homepage.newtabOverride` 持久化（`normalizeHomeConfig` 保留字段，默认 false = D1 不默认开启）+ 文案明确 manifest 静态声明需重载。
- 产品实现：`src/ui/render.js` 叶子行星标按钮（row-ops 最左）；`src/ui/shell.js` `favoriteUrls()` 派生 + `favorite-toggle` 分支 + 双委托接线 + onChanged 同步 + 接管状态/意图开关接线；`src/core/homepage.js` `normalizeHomeConfig` 补 `newtabOverride`；`src/sidebar|window/sidebar.html|window.html` 外观区接管状态行 + 意图开关；`src/assets/m2.css` `.star-x` 统一按钮态 + `.on` 填充高亮。
- 证据：`npm test` 440/440（本批 +4）；真机 E2E PASS（新段：星标点击 aria-pressed 翻转 + 存储 category=other、二次点击移出且叶子保留、接管状态「未接管」+ 意图开关持久化）；实施修复两个接线缺口（双委托星标分支、normalize 保留偏好字段），均已契约固化。

## 2. E2E（`npm run test:e2e`，Playwright + Chromium headless=new，加载 MV3 扩展）

| 段 | 覆盖 |
| --- | --- |
| 1–7/7 | 扩展加载、SW 注册、首屏渲染、样例实时同步、壳设置四分类、快捷键/指南、回收站角标、主题持久化 |
| 8/7 + D3 | 树标记/单击折叠、双击真实打开网页 |
| **P0-1 容器加号相邻插入** | 新标签 `index = 激活锚点 index+1` 且 `openerTabId = 锚点 id`（真机断言） |
| D4/D8/D9 | 链接显隐、同 URL 单关、折叠自动展开 |
| 10–12 | 真实鼠标拖拽、键盘导航、回收站恢复/彻底删除 |
| 9/7 | 侧边栏同源渲染（双模式同数据） |
| 13/7 | 导入演练（合并导入 + 非法拒绝） |
| 合并审计 PiP 宿主化 | PiP 内设置分类/备份卡片/主题广播/回收站/重命名 |
| 14/7 | 历史跳转 + PiP 置顶同构树 |
| 大子树分块展开（2026-12-01） | 400 叶合并模型：完成契约/中途折叠取消/兄弟窗口身份（真实 Chromium） |
| 星标收藏/接管状态（2026-12-01 M2） | 星标点击 aria-pressed 翻转 + 存储 category=other 恰 1 条；二次点击移出且叶子保留；设置面板接管状态「未接管」+ 意图开关持久化 `homepage.newtabOverride` |
| 5/7（快捷键表 15 项） | 快捷键表随「后台打开/显式聚焦」更新为 15 项，与上手指南弹窗一致（任务 1） |
| N1/N3/F2/F4–F6/P0-B/D2/D4/D5/D12/D11/D18/D14 | 窗口互转四连、favicon、windowId 持久化、类型判定、折叠悬展、升窗、HTML 导入、打开态防串绑 |

### 2026-12-01 增量：真机浏览器实测与播放器四缺陷修复

- 测试方式：按用户要求由 AI 以真实 headed Chromium（Playwright Chromium 159 + Xvfb + agent-browser CDP 会话）加载 `src/` 扩展，真实点击/填表驱动主页音乐播放器；非 headless mock。证据为页面实时 DOM/存储读取与音频进度推进，截图与过程记录见 `docs/history/exec/2026-12-01_REALDEVICE_MUSIC_PLAN.md`。
- 发现并修复四个真实缺陷（先 BDD RED 后修复 GREEN，均含源码结构断言，`features/33_external_music.feature`）：
  1. 设置面板“显示音乐卡片”复选框点击不持久化（`onMusicAction` 只认 button）；
  2. 添加首条曲目后播放器停留在空状态（保存表单未切卡片显隐）；
  3. 切歌/播放后标题停留在「未选择曲目」（`musicPlayAt` 无队列级渲染）；
  4. 重载后点播放空放（`curTrackId` 恢复索引但 audio 无源，播放按钮裸 `audio.play()`，图标 ⏸ 而时间恒停 00:00）。
- MDN MP3 已在真实扩展页实播验证：`audio.currentTime` 多轮推进（00:22→00:24、00:02→00:04、00:04→00:07、00:17→00:19），时长 01:37 与 1831788 字节/约 97s 一致；Mini/Normal/列表/歌词切换不中断播放；坏直链（example.invalid）点击后出现可读错误提示；曲目删除两步确认可用；控制台无错误。此前“仍未实播”的表述已由本节取代。

**历史静态契约记录（2026-11-26 及其后增量）**：后台打开与显式聚焦（30）、书签权限边界（31）、离线装饰（32）、音乐与天气（33–34）、精选壁纸（35）等行为由 BDD/静态契约覆盖；除单独注明的 E2E 项外，不代表真实用户环境逐项验收。2026-11-30 新增音乐曲目编辑、定位选项及性能局部刷新契约仍为本地 BDD/源码结构证据；真实权限与第三方网络行为待手工验收。

环境要求：`npx playwright install chromium --with-deps`。CI 的 `e2e` job 与 release 工作流均已覆盖。

## 2.1 证据口径（必须分层表述）

测试结论分三层，**未取得对应证据的项目不得标「已验证」**：

| 层 | 环境 | 可证明的内容 | 当前证据 |
| --- | --- | --- | --- |
| BDD（mock） | Node + mock chrome | 业务逻辑、模型事务、静态契约 | 本轮 421/421 feature 场景 PASS；另有 runner outline Node 单测 PASS（2026-11-30） |
| E2E（真机自动化） | Playwright + Chromium `--load-extension` | 扩展真实加载、页面渲染、storage 联动、真实拖拽/打开 | 本地真机 Chromium 全段通过（2026-11-24）；CI `e2e` job 每次 push/PR 自动复验 |
| 真实 Chrome 手工验收 | 用户浏览器 + 真实账号 | 真实站点行为、GitHub 线上写入、商店材料 | GitHub 真实 Gist 演练未做（全 mock）；手工验收清单见 release 文档 |

文档中禁止出现「E2E 全部通过」这类不分层表述；写结论时注明证据来源（本地 / CI / 手工）与日期。

## 3. 门禁命令

| 命令 | 内容 | 本轮结果 |
| --- | --- | --- |
| `npm test` | runner outline 单测 + 421 BDD 场景实例 + JSON/HTML/M3 样例校验 | PASS（2026-11-30，本地） |
| `npm run constraints` | 9 条静态红线（tabId-only、权限、零出站、密码不落盘…） | 0 命中 |
| `npm run compliance` | LICENSE + 敏感信息扫描 | 0 命中 |
| `npm run format:check` | Prettier | 通过 |
| `npm run committer` | 单一提交人 | 通过 |
| `npm run contrast` | 深/浅色设计态对比度 | 全部达标 |
| `npm run test:e2e` | 真机 Chromium 冒烟 | PASS（2026-11-30，本地 Chromium；含主页音乐空态、设置六分页与方向键契约）；未覆盖真实地理位置权限与第三方音乐播放 |
| `npm run test:snapshot` | 行为快照（模型/回收站纯函数金样本比对，含于 `npm test`） | PASS（2026-12-11，本地） |
| `npm run check:perf-budget` | 性能预算（perf-visual 四档 vs 冻结基线，`--with-e2e` 含冒烟+时长） | PASS（2026-12-11，本地，档位 1.0，28 项指标 + e2e 时长） |

> 门禁结果为 2026-11-25 发布后审计修复态的本地复跑记录；已发布 v0.3.0 的 CI 证据：[main run 45445426126](https://github.com/zeek-zhao/tabharbor/actions/runs/45445426126)（test+e2e success）、[release run 45445619199](https://github.com/zeek-zhao/tabharbor/actions/runs/45445619199)（Release 打包 success）。修复推送后的新 run 链接见最终执行报告。

CI（`.github/workflows/ci.yml`）：`test` job（语法/红线/合规/格式/提交人/contrast/BDD/快照/打包）+ `e2e` job（真机冒烟 + 性能预算门禁 `check:perf-budget --with-e2e`）；push `main` 与所有 PR 触发。release（`release.yml`）：tag 触发，全量门禁 + E2E + 打包 + GitHub Release。

## 4. 已知环境缺口与说明

- 真机 pendingUrl/loading 瞬态难以稳定伪造：补收链路由 20_leaf_order_pending_url BDD 覆盖，真机手工验收仍需复核。
- GitHub 定时备份已恢复（login 派生密码，不落盘）：真机 service worker 重启后自动备份与真实线上 Token 演练仍待完成。
- 备份三分类（本地明文/加密、Gist 恢复、HTML、三宿主 UI）由 21 feature 覆盖；真实文件选择器与跨设备导入待真机复核。
- GitHub 真实线上备份（专用最小权限 Token）未演练：全部 mock，正式版发布前完成。
- 样例数据 URL 全部为 `example.com` 占位；测试全程不写真实 GitHub。

### 2026-12-01 增量：固化决策 M3（设置表单规范 / 侧边栏响应式 D6）

- `49_2026_12_01_settings_sidebar` 4 场景（本批 +4）：通用导入块 `plain-block`（无竖线）且备份卡片内部块保留 `sub-block` 竖线；添加常用网址单表单 `siteAddDialog`（一次提交名称+网址、复用 `normalizeSite`、缺协议经 `SITE_URL_PROTOCOL` 常量补 `https://`、`new URL()` 校验非法拒绝、不再用连续 prompt）；`.side` 解除 420px 上限 + `min-width: 0` 收缩链 + winmode 手柄契约不变；`ResizeObserver` 观察侧栏宽度写 `w-narrow`/`w-normal`/`w-wide` 三档（阈值 320/480，档位类在 `documentElement`，`typeof ResizeObserver` 降级守护）。
- 产品实现：`src/assets/m2.css`（420px 解除/收缩链/plain-block/分档样式）、`src/sidebar|window/*.html`（通用导入块整改）、`src/home/home.html+js`（siteAddDialog 单表单）、`src/core/homepage.js`（导出 SITE_URL_PROTOCOL）、`src/ui/shell.js`（bindWidthBuckets）。
- 证据：`npm test` 444/444（本批 +4）；门禁全绿；真机 E2E PASS；**真机宽度分档矩阵（MCP 浏览器）**：window/sidebar 两宿主 × 280/360/480/640px → 窄/常规/宽/宽 档位正确、各档无横向溢出；真机发现并修复「设置面板为 #side 外 .modal 覆盖层，档位类需写在 documentElement」（280 档 8 条描述收起/360 档可见已复验）。后台标签 rAF/RO 节流为浏览器行为，核验需 `tab keep live`。

### 2026-12-01 增量：固化决策 M4（网易云外链解析 / 音频互斥 / D5 统一失败文案）

- `50_2026_12_01_m4_netease_d5` 6 场景（本批 +6）：outchain player 链接解析强制 auto=0；旧格式 `/outchain/type=N?id=` 归一化为 `/outchain/player?type=N&auto=0`；缺 id 拒绝；高度白名单 32/66/90/166/300 回落 66；音频/外链 iframe 互斥四契约（播放本地移除外链容器、嵌入前暂停本地、用户暂停恢复外链、连播不恢复）；D5 外链失败统一文案「链接失效，无法加载」+ `#homeMusicFallbackOpen` 沿用 `dataset.url` 源地址。
- 产品实现：`src/core/homepage.js`（parseMusicEmbed 网易云分支 + MUSIC_PROVIDER_TEST_CASES 真实可嵌入样例）、`src/home/home.js`（stopExternalEmbed/scheduleExternalResume + renderMusic 本地播放守卫 + musicPlayAt 清外链）、`src/home/home.html/css`（统一文案兜底区）。
- 证据：`npm test` 450/450（本批 +6）；门禁全绿；真机 E2E PASS；**MCP 真机核验（实现前）**：旧 outchain 格式 302→404 失效（curl/顶层导航/扩展页与中性页 iframe 一致），现行 `outchain/player?type=<t>&id=<id>&auto=0&height=<h>` 200 且跨域 iframe 完整渲染（`referrerpolicy="no-referrer"` 下复验）；样本曲目 id 自网易云发现页实抓。歌曲级播放权利未逐曲验证。

### 2026-12-02 增量：TH-PLAN-2026-12-02-01 全量批次（过滤闭环 / 快捷栏 / 定位高亮 / 天气诊断 / 新标签指引 / 网易云平台化）

- `51_2026_12_02_filter_toolbar_highlight` 8 场景（本批 +8）：openOnly 空集空视图（透传缺陷修复）；`visibleModel` 先搜索后 openOnly 统一口径，四处渲染路径收口；键盘导航/相邻删除只走可见视图；快捷栏 `btnOpenMode` 单按钮前后台循环（aria-pressed/持久化/三端同步/设置面板同源）；`btnResync` 手动刷新四契约（有变更落库/无变更提示/失败提示/不改动 tabId 绑定）；定位祖链展开+`.locate-highlight` 2 秒自动清除+reduced-motion 降级；定位失败不加高亮、普通单击不触发。
- `52_2026_12_02_weather_newtab` 5 场景（本批 +5）：`geoDiagnosticMessage` 五类文案；`permissions.query({name:"geolocation"})` 预检 + err.code + 同步抛错兜底；定位成功写坐标、失败保上次配置、手动城市常驻；新标签指引卡三态 + 「不可检测（无法读取 manifest）」兜底 + 隐身窗口与企业策略说明；三步指引 + 四按钮（扩展管理页/扩展主页/测试新标签/重新检测）。
- `53_2026_12_02_music_platform` 7 场景（本批 +7）：外链模式我方控件置灰不隐藏（ext-locked + `#homeMusicExtLockNote`，Mini/Normal 可用）；`MUSIC_PROVIDER_CAPABILITIES`（canUseNativeControls=false + 原因）；歌单外链 height 430 白名单 + load 清计时器 + 失败超时 20s；候选按平台分组（netease 单曲+歌单 selfTest 标注、其他平台无预置直链不编造、本机自测与随包内置样本分离说明）；provider change 重绘 + 一键填入 + 核对许可提示；`normalizeMusicTrackUrl` 拒绝 file/blob/data 与本地绝对路径；会话地址不持久化提示。
- 产品实现：`src/core/edit-op.js`（openOnlyFilter 空集修复 + visibleModel）、`src/ui/shell.js`（visibleModel 收口/orderedLeafIds 可见视图/flashLocateHighlight/manualResync/syncOpenModeButtons/open-mode+refresh-sync 分支）、`src/core/homepage.js`（geoDiagnosticMessage/高度白名单+430/MUSIC_PROVIDER_CAPABILITIES/MUSIC_PROVIDER_CANDIDATES/normalizeMusicTrackUrl）、`src/home/home.js+html`（ext-locked 置灰/平台候选区/iframe 20s 超时/表单边界校验）、`src/sidebar|window/*.html`（btnOpenMode/btnResync/指引卡/开关行）、`src/assets/m2.css`（.locate-highlight + prefers-reduced-motion）。
- 证据：`npm test` 470/470（本批 +20）；门禁全绿；真机 E2E PASS；**真机宽度分档矩阵复验（MCP 浏览器，`set viewport` 实测）**：window/sidebar 双宿主 × 280/360/480/640/720px → 窄/常规/宽/宽/宽 档位正确、各档零横向溢出（截图 matrix-280-narrow.png / matrix-720-wide.png）。待真机复核：网易云单曲逐首播放权（VIP/区域限制）、系统定位权限拒绝链路、manifest 声明后的新标签接管重载验证。

### 2026-12-02 第二批增量（TH-PLAN-2026-12-02-02，基于 `abe15cf`）

- `54_2026_12_02_locate_highlight_filter` 10 场景（本批 +10）：定位高亮选择器修正（`.leaf.locate-highlight` 叶子直选——叶子 DOM 无 `.node-row` 子元素，旧选择器永不命中；容器行走 `.node.locate-highlight > .node-row`；reduced-motion 降级同修）；flash 契约（2000ms 自动清除、先清旧类、定位失败不加类）；openOnly 空态提示「当前没有已打开网页。关闭「只看已打开」可查看离线标签。」；`syncOpenOnlyButtons` 动态 title；`realignSelectionToView` 选中被过滤时校正到首个可见叶子；定位目标被过滤视图隐藏时显式 toast 先于高亮；宿主各自 collapsed 视图（mainHost.view/pipHost.view）；**主宿主快捷栏三按钮独立绑定**（真机 CDP 实证 btnOpenOnly/btnOpenMode/btnResync listeners=[]——此前只接了 PiP 分发）；openMode 动态 title；全屏占位 disabled+title。
- `55_2026_12_02_netease_queue` 16 场景（本批 +16）：netease.js 解析（现代/legacy 路径格式、缺 id 拒绝）；playlistDetailToQueue 真实 3 曲夹具（dt ms→s、协议相对封面补 https:、TRACK_KEYS 白名单 schema、fee 标注）；fetchNeteasePlaylistDetail 注入 fetcher（非 200/code≠200 → 检查网络或改用外链试听）；SW `netease-playlist-detail`（contains → NEED_PERMISSION、sendResponse ok/payload）；页面权限链路（contains 先判断、request 用户手势内、拒绝可读提示）；队列模回绕 neteaseShift + 行 `data-queue-idx`/`on` 高亮；会话队列不落盘（`let neteaseQueue` 且 homepage.js 不含同名状态）；renderMusic 队列分支（audioUrl 可直播走原生 audio；否则按曲目 outchain iframe 回退 auto=0 + ext-locked + lockNote）；候选填入即解析 applyExternalSource；**真机回归四连修复**（动作行 wrap + 拉取按钮绑定、守卫改用 parseNeteaseOutchain、拉取成功启用卡片 + 复位游标 + 队列渲染、队列模式四态收敛不算空态 + 不可直播置灰非队列控件）；geoDiagnosticMessage no-api「当前插件宿主不支持浏览器定位」。
- 真机核验（agent-browser + connectOverCDP，headed Chromium 159 / Xvfb）：定位高亮双主题截图；openOnly 4→1→4、aria/动态 title、resync toast；网易云队列全链路——拉取 toast「已拉取网易云歌单「先空着」（3 首，会话内有效）」、首曲 iframe `type=2&id=427609090&auto=0&height=66`、下一曲切 `id=33789676` + 标题更新、列表 3 行高亮（截图 /tmp/queue-*.png）。环境限制如实记录：Xvfb 无法渲染权限气泡，`permissions.request` 真实弹窗交互留待用户桌面复核（链路本身 BDD+代码评审覆盖；临时常驻授权已还原为 optional，manifest 净变更仅 +1 行）。
- 证据：`npm test` 496/496（声明 492 + 大纲展开；本批 +26）；E2E PASS；constraints/compliance/committer/contrast/format/diff-check 全绿。

### 2026-12-11 增量：M4-T1 行为快照与性能预算门禁（重构护栏）

- **行为快照**（`tests/snapshot-core-ops.mjs` + 金样本 `tests/fixtures/snapshot-core-ops.golden.json`，已接入 `npm test` 尾部）：固定 id 操作序列（建窗/组/标签 → `insertTabAfter` → `moveLeafAfter/Into` → `promoteLeafToTopWindow` → `turnGroupIntoWindow` → `trashNode`/`restoreEntry`/`purgeAllEntries`）后的模型与回收站终态与金样本比对；键序归一化序列化（对象键排序、数组保序）。`promoteLeafToTopWindow` 内部 `newId` 产物在快照前归一化为 `w3`（只比结构行为，不比随机标识）。任何重构不得改变纯模型行为——漂移即快照 FAIL。`--update` 仅限行为有意变更时重新生成金样本。
- **性能预算门禁**（`tools/check-perf-budget.mjs`，命令 `npm run check:perf-budget`）：自动跑一轮 `test:perf-visual` 刷新 `evidence/perf-visual-audit.json`（拒绝陈旧证据），与冻结基线 `evidence/refactor-baseline/perf-baseline.json`（2026-12-11 采集）逐档位对比 50/200/500/1000 四档的 renderMs/domNodes/搜索 p50·p95/选中·折叠·点击 p50，另断言结构不变量 renders===1、storageWrites===0、longTasks、favicons.lazy。档位 `PERF_BUDGET_FACTOR`（默认 1.0=基线机重构期；0.5=重构验收；1.6=CI 粗筛屏）；容差仅吸收跑动噪声（render ×1.15 / domNodes ×1.05 / 时延 ×1.10）。longTasks 属时序性不变量：严格档位（≤1.0）必须为 0，粗筛屏（>1.0）放宽为 ≤2。`--with-e2e` 追加真机冒烟并校验总时长预算。咬合验证：FACTOR=0.4 时 28 项全部 FAIL（门禁有效），FACTOR=1.0 + e2e 全 PASS（证据 `evidence/refactor-baseline/perf-budget-baseline-pass.txt`）。
- CI：`e2e` job 的冒烟步骤升级为 `npm run check:perf-budget -- --with-e2e`（PERF_BUDGET_FACTOR=1.6 粗筛屏；CI 共享 runner 绝对值不可复现，严格判定以本地基线机为准，见 docs/testing/perf-budget.md §2），重构分支每次 push 自动对比冻结基线。首跑验证：test job 全绿；e2e 因 CI 硬件慢 10~15% 在 1.0 档误伤 10 项 → 依证据改 1.6 档。
