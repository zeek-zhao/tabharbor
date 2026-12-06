# TabHarbor `ecf9a62` 复核增补：新标签接管检测跨窗口（O10）与定位高亮可读性（O11）

- 审计来源：飞书《TabHarbor-ecf9a62 定位跳过与三端复核-2026-12-02》（本轮新增 O10 / O11 两条）
- 基线：`52bcdb9`（上一轮已完成 §2.3 四项缺口与 O1/O9）
- 分支：`refactor/backup-three-categories`

## 1. O10 新标签接管检测取错标签（代码修复）

**现象**：设置 → 外观 → 「重新检测」在侧边栏 / 置顶小窗里给出反向结论——明明已经打开了扩展主页标签，仍提示「尚未进入扩展主页」。

**根因**：检测用 `chrome.tabs.query({ active: true, currentWindow: true })`。`currentWindow` 在侧边栏与 Document PiP 上下文里指向**宿主自身窗口**，其激活标签是 `sidebar.html` / `window.html`，永远不会是用户刚打开的新标签页窗口里的标签。

**修复**：

- 新增 `src/core/newtab.js`（纯函数、零 IO）：
  - `isHomePageUrl(url, homeUrl)`：按主页 URL 身份比对，容忍 `?` / `#` 后缀，不做模糊前缀匹配；
  - `detectHomeTakeover(tabs, homeUrl)` → `{ taken, tab, scanned }`：跨窗口扫全部标签，命中多个时优先 `active`，其次 `lastAccessed` 最大。
- `src/ui/shell.js`：检测改为 `chrome.tabs.query({})` + `newtabOp.detectHomeTakeover`，主页地址复用 `homepage.HOME_PAGE_PATH`（不再重复字面量 `home/home.html`）。
- 提示改为状态化文案：「已找到扩展主页标签，接管生效」/「当前没有扩展主页标签，接管未生效」。

**证据**：`features/58` 覆盖 5 个纯函数场景 + 2 条静态契约（必须 `query({})`、源码不得出现带 `currentWindow` 的 `tabs.query`）。

## 2. O11 定位高亮文字色（真机核验，未改代码）

高亮态只加 `outline: 2px solid var(--accent)` 与呼吸背景 `--accent-bg`，**不改行内文字色**（保持 `--fg1`），因此「高亮 + 选中态叠加」的可读性等价于「选中态文字 / 选中背景」这一对 token——该组合已被 `tools/contrast-check.mjs` 的 `UI_PAIRS` 覆盖（`fg1` / `accent-bg` ≥ 4.5）。

真机实测（Chromium + 真实扩展，行内 `animation:none`、背景取 `--accent-bg`）：

| 主题 | 行文字 | 背景 | 实测对比度 |
| --- | --- | --- | --- |
| 深色 | `rgb(230,236,245)` | `rgb(27,58,117)` | **9.26 : 1** |
| 浅色 | `rgb(29,38,51)` | `rgb(214,226,249)` | **11.69 : 1** |

截图复核：深浅两主题下高亮行文字清晰、无背景压盖，描边不引起布局抖动。结论：不需要补「高亮态专属文字色」，改用 `features/58` 把两条不变量锁住——高亮块不得出现 `color:` 声明、对比度门禁必须包含 `fg1`/`accent-bg` 组合。

## 3. 证据汇总

- `npm test`：**523/523 场景 PASS**（517 → 523，`features/58_2026_12_02_newtab_detect_highlight.feature` 6 场景）。
- 真机复核（Playwright + 真实 MV3 扩展）：
  - 另开扩展主页标签后，侧边栏点「重新检测」→「已找到扩展主页标签，接管生效」；关掉该标签再点 →「当前没有扩展主页标签，接管未生效」。
  - 高亮行对比度深色 9.26:1 / 浅色 11.69:1，截图见 `hl-dark.png` / `hl-light.png`。
- 门禁：`constraints` / `compliance` / `contrast` / `format:check` 全绿。
- CI：run `46869134658`（提交 `e84517f`）**一次通过**，`test` 与 `e2e` 双 job success。

## 4. 仍未闭环

O3 天气定位（需有系统定位服务的真实桌面）、O4 网易云 `type=4` 队列真实播放（需人工听感）、O7 全屏卡片占位、O8 性能长任务采样——均与上一轮记录一致，本轮未动。
