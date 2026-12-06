# TabHarbor 性能 / 视觉真机补验报告（2026-11-28）

## 背景与范围

《浏览器实测 AI 任务执行报告》遗留风险清单第 6、7 项（大标签性能、分类 chip 视觉）此前标注「待手工真机验收」。本次以真机 Chromium 补验并修复其中发现的真实布局缺陷。

- 脚本：`tests/perf-visual-audit.mjs`（命令 `npm run test:perf-visual`）。
- 方式：复用现有 E2E 的 `--load-extension` 真机 MV3 扩展加载，读取生产埋点 `perfCounters`（ES module 单例），截图与 DOM 契约断言双重校验。
- 证据：`evidence/perf-visual-audit.json`、`evidence/perf-visual-home-wide.png`、`evidence/perf-visual-home-narrow.png`。

## 诚实边界

- 大树以**模型数据注入 `chrome.storage.local`**触发真实 `onChanged → render` 链路，**未创建 1000 个真实浏览器标签**；测量对象是渲染链路，不是浏览器标签管理开销。
- 运行环境为 HeadlessChrome 159（本机），实测值反映本机表现，**不等同用户真机手感**，也不覆盖账号 / 定位授权 / 第三方 iframe CSP 等需真实浏览器账号环境的项（仍列为手工验收）。

## 性能实测（HeadlessChrome 159）

| 规模 | 整树渲染 | DOM 节点 | tabsQuery | longTasks | 折叠分组 | 选中叶子 |
| --- | --- | --- | --- | --- | --- | --- |
| 500 标签（4 窗 / 20 组） | 16.1 ms | 9,580 | 1 | 0 | 20.8 ms | renders=0 |
| 1000 标签（4 窗 / 20 组） | 44.9 ms | 18,580 | 1 | 0 | 38.5 ms | renders=0 |

- 整树渲染 500/1000 标签均 **< 50 ms**（`measurePerf` 的长任务阈值），longTasks 计数为 0。
- 每棵树仅 **1 次 `tabs.query`**（`deriveOpenState` 一次派生打开态与 favicon，符合 N3 口径）。
- **选中叶子 `renders=0`**：局部 `.selected` class 更新，不重建整树——验证「选中态局部更新」优化真实生效。
- 折叠分组走整树 render（20.8/38.5 ms），仍在 50 ms 以内。

## 视觉实测

| 视口 | 断言项 | 结果 |
| --- | --- | --- |
| 宽屏 1440×900 | 三栏布局 `home-grid` | 通过（3 列） |
| 宽屏 1440×900 | 分类 chip 9 个、单行不换行、有选中态 | 通过 |
| 宽屏 1440×900 | 置顶独立行在 chip 轨道之前（2 个置顶站） | 通过 |
| 宽屏 1440×900 | 站点网格 6 列（`cols-6`） | 通过 |
| 窄屏 900×900 | 三栏回退单列、chip 仍单行、无横向溢出 | 通过 |

- 滚动条：`scrollbar-width: thin`（细滚动条），**非完全隐藏**——按实现如实记录，未夸大为「隐藏」。
- 截图见 `evidence/perf-visual-home-wide.png`、`evidence/perf-visual-home-narrow.png`。

## 补验发现的缺陷与修复

**缺陷**：外层容器 `#homeSites` 误带 `class="home-sites"`（`.home-sites` 为 `display:grid`）。而 `renderSites()` 往其内注入三块：`.home-pinned-row`（置顶独立行）、`.home-site-chips`（分类轨道）、`.home-site-group > .home-sites`（站点网格）。外层 grid 把这三块**横向分列**，导致截图中置顶站点与 chip 竖排错乱，违背「置顶独立行排在 chip 轨道前」的设计意图。

**修复**（纯 HTML/CSS，不动 JS 逻辑）：

- `src/home/home.html`：`#homeSites` 类名由 `home-sites` 改为专用 `home-sites-root`。
- `src/home/home.css`：新增 `.home-sites-root { display: block; min-width: 0; }`；仅内层 `.home-site-group > .home-sites` 保留网格。

**复验**：修复后重跑补验脚本，三块恢复纵向堆叠（置顶行 → chip 轨道 → 站点网格），宽/窄屏截图与 DOM 契约全绿；原 E2E 与 BDD 依赖 `#homeSites`（id）与内层 `.home-sites` / chip 类，不受影响。

## 验证结果

- `npm run test:perf-visual`：补验脚本 PASS（性能阈值 + 视觉 DOM 契约全绿）。
- 六项门禁（test / constraints / compliance / format:check / committer / contrast）：0 命中。
- 真机 Chromium E2E（`npm run test:e2e`）：回归全绿。
- CI：[run 46172169767](https://github.com/zeek-zhao/tabharbor/actions/runs/46172169767) 一次通过（`c78f617`，test + e2e 双 job success）。
