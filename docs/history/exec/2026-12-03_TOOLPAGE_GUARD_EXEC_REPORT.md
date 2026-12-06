# 2026-12-03 模型层工具页守卫与脏叶子清理（ecf9a62 复核 P0-3）

- 需求来源：飞书文档《TabHarbor-ecf9a62置顶小窗定位根因复核-2026-12-03》问题清单 P0-3
- 基线：`22f7cd6`（`refactor/backup-three-categories`）
- 范围：`src/core/align.js` 模型层；`src/ui/shell.js` 定位反查不动（见「未改动的判断」）

## 1. 问题

复核文档指出：候选层（`locate.js#chooseLocateTarget`）虽然已排除自身三页，但模型层
`syncWindowTabs` 的「补入新叶子」循环没有用 `isCollectibleTab()` 守卫。只要宿主把全量标签
直接喂给对齐流程（`bootAlign` 降级路径、快照反向校验），TabHarbor 自身的
`window/window.html`、`home/home.html`、`sidebar/sidebar.html` 就会被补成模型叶子并回填 `tabId`。

复现链（本地静态复核 + BDD 复现）：

1. `shell.js` 在无 `chrome.windows` API 时退回 `bootAlign(m, openTabs)`，`openTabs` 来自
   `chrome.tabs.query({})` 全量结果，含插件自身页 → 工具页被补成叶子。
2. `syncBrowserSnapshot` 的反向校验用 `allTabs`（未过滤）建 `byTabId` → 误收叶子恒为
   `open=true`、`tabId` 永不清除，树上长期挂着「TabHarbor 工具页」游离标签。
3. `OWN_EXT_PAGES` 只锚定 `.html$`，工具页深链（`?from=quickbar#/list`、`#settings`）漏判，
   带查询串的工具页照样被当成普通网页补入。

## 2. 修复

| 位置 | 改动 |
| --- | --- |
| `align.js` `OWN_EXT_PAGES` | 三个工具页正则补 `(\?.*\|#.*)?$`，与 `locate.js#OWN_TOOL_PAGE_RE` 同口径，深链不再漏判 |
| `align.js` `collectibleTabs()` | 新增内部过滤器；`syncWindowTabs` 的 `openIds`、两遍循环、锚点选择全部只读可采集标签 |
| `align.js` `pruneToolPageLeaves()` | 新增导出：清理误收的工具页叶子。**无备注才删**（自动生成的垃圾数据）；有备注视为用户数据，保留节点 |
| `align.js` `syncBrowserSnapshot` | 反向校验 `byTabId` 只认可采集标签 → 工具页 `tabId` 不再算「还开着」，误收叶子自动解绑置关闭；收尾调用 `pruneToolPageLeaves`，`changed`/返回值补 `pruned` |
| `align.js` `bootAlign` | 单窗口降级路径同步清理历史脏叶子 |

设计取舍：

- **删除只对无备注叶子生效**。用户给叶子写过备注，就说明它被当成了用户数据，此时只解绑
  （`tabId` 删除、`open=false`），绝不删节点——与 D15「关闭网页不删模型记录」一致。
- **不在 `locateActiveTab` 再加一次「目标 URL 是否自身页」校验**。候选层已经保证 `activeId`
  一定来自真实网页，反查 `tabId === activeId` 命中的叶子不可能绑在工具页上，再加一层是死代码。
  模型层的脏叶子才是真因，已在源头清理。
- `pairWindows` 原有的窗口级 `isWebUrl` 过滤保留（纯工具页窗口不建模型窗口），本次是在
  `syncWindowTabs` 内部补第二道守卫，属于纵深防御，不改配对语义。

## 3. 测试

新增 `features/61_2026_12_03_align_toolpage_guard.feature`（6 场景）：

1. 启动归类不把插件工具页补成模型叶子（`bootAlign` 混入工具页 → 只留真实网页）
2. 工具页地址带查询串或锚点仍识别为自身页（三种深链 + 真实网页带参数反证）
3. 快照同步清理无备注的工具页脏叶子
4. 有备注的工具页叶子保留节点只解除绑定（断言 `note` 未被覆盖）
5. 纯工具页窗口不入模型
6. 混合窗口里的真实网页照常采集

先跑 RED（4 个场景失败）再改实现，GREEN 后全量门禁：

| 门禁 | 结果 |
| --- | --- |
| `npm test` | 542/542 场景 PASS（536→542，`features/61` +6） |
| `npm run test:e2e` | PASS（真实 Chromium 冒烟全绿） |
| `npm run constraints` | 0 命中 |
| `npm run compliance` | 0 命中 |
| `npm run committer` | 唯一授权邮箱 |
| `npm run contrast` | 全部达标 |
| `npm run format:check` | Prettier 通过 |
| GitHub CI（run [47112613075](https://github.com/zeek-zhao/tabharbor/actions/runs/47112613075)） | `test` + `e2e` 双 job success，提交 `d4cc59c` |

## 4. 复核文档其余条目现状（基线 `ecf9a62` → 当前 `22f7cd6`）

| 编号 | 项 | 当前状态 |
| --- | --- | --- |
| P0-1 | PiP 定位误命中 opener 工具标签 | 已修：`chooseLocateTarget` + `preferActive:false`（第六批 P1） |
| P0-2 | active 无真实网页不兜底 | 已修：`lastAccessed` 降级 + `recent-fallback`（第四批 2.3-a） |
| P0-3 | 模型层工具标签被补成叶子 | **本次修复** |
| P1-1 | 主页按钮无选中回退 | 已修：`resolveHomeTargetWindow` 回退 `windows[0]`（第四批 O1） |
| P1-2 | 标签悬浮网站信息 | 已修：`render.leafTooltip`（第四批 O9） |
| P1-3 | PiP 单独存活存储同步 | 已核验：Document PiP 随 opener 关闭，场景不成立，保留 `pipRefresh` 桥接（第四批 O2） |
| P1-4 | 新标签接管检测 `currentWindow` 误用 | 已修：`core/newtab.js#detectHomeTakeover`（第五批 O10） |
| P2-1 | 定位高亮深浅主题可读性 | 已核验：9.26:1 / 11.69:1（第五批 O11） |
| P2-2 | 天气定位真机可用性 | 真机验收边界：需有系统定位服务的桌面环境，F-161 已覆盖四分支提示 |
| P2-3 | 网易云队列真机播放 | 真机验收边界：需可选主机权限与真实账号，解析/封面/兜底已有 BDD + 真数据 |
| P2-4 | 侧边栏宽度矩阵 | 已核验：280–720px 六档实测（第四批 O6） |
| P2-5 | 性能长任务采样 | 已核验：折叠/展开真机测量（第六批 P6）；虚拟化未做，先采样再定 |
| P2-6 | 全屏卡片视图占位 | 保持 `disabled` + 待实现提示（第四批 O4），发布文案不承诺可用 |

## 5. 已知限制

- 本次为静态源码 + mock BDD + 本地真机 E2E；「树上不再出现 TabHarbor 工具页」的视觉确认
  建议在真实 Chrome 里开一次独立窗 + 侧边栏后手工扫一眼（BDD 已锁模型层不变量）。
- 无备注判定用 `note.trim()`。用户若把工具页叶子当收藏、既不写备注也不改名，会被清理；
  这类节点本就是自动误收产物，且可在回收站口径外重新手动添加。
- 纯工具页窗口不建模型窗口是既有决策（`pairWindows`），本次未改。
