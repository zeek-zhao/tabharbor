# TabHarbor `ecf9a62` 复核落地：定位候选兜底、主页回退与标签悬浮信息

- 审计来源：飞书《TabHarbor-ecf9a62 定位跳过与三端复核-2026-12-02》
- 基线：`ecf9a62`（仅补 CI/文档证据，代码等价 `0f34f42`）
- 分支：`refactor/backup-three-categories`

## 1. 本轮要解决的四项缺口（文档 §2.3）

| 缺口 | 文档口径 | 本轮落地 |
| --- | --- | --- |
| 定位候选：active 无真实网页时兜底最近真实网页 | active 只剩工具页时不放弃，查全部打开标签并按 `lastAccessed` 降级 | 新增纯函数 `core/locate.js#chooseLocateTarget`；`locateActiveTab` 仅在 active 无真实页时才做全量查询 |
| 定位候选：工具页排除、真实网页保留 | 不按窗口排除，判定改为「页面身份」口径 | `isOwnToolPage(url)` 按工具页 URL 身份判定；工具窗口内的真实网页仍是候选（BDD 专测） |
| 主页按钮：无选中回退第一个模型窗口 | 无选中/节点已删回退 `windows[0]`，模型为空才走离线建窗 | `resolveHomeTargetWindow` 改为回退；`runToolAction("home")` 模型为空时先建窗口节点，仍由 `addTabToContainer` 离线兜底 |
| 标签悬浮显示标题 + 完整 URL | 原生 title；无网址显示「待导航标签，暂无网址」；三端复用 | 新增 `render.leafTooltip(t)`，`.leaf` 行输出 `title`；三端共用 `leafRow`，只有一份实现 |

## 2. 实现要点

### 2.1 `src/core/locate.js`（新模块）

- `tabUrl(tab)` / `isOwnToolPage(url)`：页面身份判定（`window/window.html`、`home/home.html`、`sidebar/sidebar.html`），不看窗口归属。
- `chooseLocateTarget({ actives, allTabs, windows })` → `{ tab, reason, skippedSelfPages }`：
  1. `reason="active"`：active 里有真实网页，按 focused 普通窗口 → 任意 focused 窗口 → 首个候选；
  2. `reason="recent-fallback"`：active 全是工具页，取全部已打开标签中 `lastAccessed` 最大的真实网页；
  3. `reason="only-tool-pages" / "no-tabs"`：无候选，调用方给可读提示。
- 纯函数、零 IO：BDD 直接断言，不依赖 chrome mock 的 query 行为。

### 2.2 `src/ui/shell.js`

- 删除内联 `OWN_PAGE_RE` 与内联候选排序，改为 `locateOp.chooseLocateTarget`；`windows.getAll` 结果作为焦点优先级输入。
- 降级路径只在必要时查全量标签（常规定位不额外扫全表）。
- 提示分三档：命中（`已定位当前激活标签`）、降级命中（`已定位最近访问的网页（当前激活的是插件自身页）`）、无候选（`当前打开的标签都是 TabHarbor 自身页，请先点击要定位的网页`）。
- `runToolAction("home")`：无选中直接回退首个窗口；模型为空先 `addWindow` 再 `addTabToContainer`。

### 2.3 `src/core/homepage.js`

`resolveHomeTargetWindow(m, selectedId)`：未选中/节点已删 → `m.windows[0]`；模型无窗口 → `null`（交给离线建窗兜底）。

### 2.4 `src/ui/render.js`

`leafTooltip(t)`：有标题有网址 → `标题\n完整 URL`（不截断，与行内 `shortUrl` 的 24 字符截断区分）；无网址 → `待导航标签，暂无网址`。`.leaf` 的 `title` 属性经 `escapeHtml` 转义。

## 3. 证据

- `npm test`：**517/517 场景 PASS**（508 → 517，新增 `features/57_2026_12_02_locate_fallback_tooltip.feature` 9 场景）。
- `npm run test:e2e`：PASS（真实 Chromium + 真实 MV3 扩展；主页按钮断言改为「点击即有反馈且不减少叶子」）。
- 真机复核（Playwright + 真实扩展）：
  - 悬浮提示：叶子 `title` = `标题\n完整 URL`；`about:blank` 类同值标签只显示一份，不重复。
  - 主页按钮无选中：叶子 1 → 2，toast「已新建标签并打开主页（搜索或选站后自动回填标题与网址）」。
  - 定位降级：同窗口另开真实页、激活插件页后点定位 → toast「已定位最近访问的网页（当前激活的是插件自身页）」，`.leaf.locate-highlight` 命中 1 行。
- 门禁：`constraints` / `compliance` / `committer` / `contrast` / `format:check` 全绿。
- CI：run `46865241493`（提交 `82f440a`）**一次通过**，`test` 与 `e2e` 双 job success。

## 4. 复核中顺带确认的两项（本轮不改代码）

- **O2（PiP 独立订阅）**：实测 `documentPictureInPicture` 窗口随 opener 页面关闭而关闭（关闭主宿主后 `pip.isClosed() === true`），因此「主宿主未打开、PiP 单独存活」不构成真实场景，保留现有 `pipRefresh` 桥接即可，不新增独立 `chrome.storage.onChanged` 订阅（否则反而双刷）。
- **O6（侧边栏宽度矩阵）**：280/320/360/480/640/720px 六档实测页面级横向溢出均为 0；280px 与 320px 下快捷栏自身横向滚动 64px / 24px（`overflow-x: auto`，可滚动不裁剪），360px 起完整铺满。

## 5. 仍未闭环（如实记录）

- O3 天气定位：扩展宿主在 headless 下无系统定位服务，仅能验证错误分类文案，需在有系统定位的真实桌面环境签核。
- O4 网易云 `type=4&id=971200264` 队列：真实播放与上下曲需人工听感核验，本轮未做。
- O7 全屏卡片视图仍为禁用占位；O8 性能长任务采样未做。
