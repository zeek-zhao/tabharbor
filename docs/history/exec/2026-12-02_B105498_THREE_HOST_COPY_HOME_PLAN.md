# TH-PLAN-2026-12-02-03：b105498 三端一致性复制粘贴与主页快捷添加

> 状态：**已实施并验证**（一次交付一次推送）
> 基线：`b1054980589945ef1a97b249a662bb5eb621c6c5`（b105498，496/496 BDD PASS，门禁全绿）
> 分支：`refactor/backup-three-categories`
> 输入：`TabHarbor-b105498三端一致性复制粘贴与主页快捷添加-执行提示词-2026-12-02.md`

## 1. 范围与口径

用户已确认接受的六项（C1–C6）纳入本轮执行，另加一项新增需求（快捷栏「主页」按钮）：

| 编号 | 问题 | 本轮落地 |
| --- | --- | --- |
| C1 | PiP 容器复制找不到节点 ID | 抽 `getNodeHolder(target)`：叶子取自身；容器从 `.node-row` 回溯 `.node`；主宿主与 PiP 共用同一份选择器逻辑 |
| C2 | PiP 未接入完整快捷键注册表 | 抽 `dispatchPanelAction(action, e, host)`：两端都先 `keymap.matchAction` 再分发，输入框/文本域/可编辑元素照旧跳过 |
| C3 | PiP 容器名称/整行点击不能折叠 | PiP 点击委托补 `.node-row` 整行折叠（`data-target` → `toggleLocal`），行内按钮分支先 `return` 不误折叠 |
| C4 | 复制链路无兜底、错误提示不细分 | `copyToClipboard(text, clipboardApi, doc)`：优先 `writeText`，失败走 textarea + `execCommand('copy')`，两链路都失败按「不支持 / 权限拒绝 / 未聚焦 / 未知」四类抛可读错误 |
| C5 | 粘贴建标签未实现 | 按低风险方案定稿：输入框保留原生 Ctrl+V；不申请 `clipboardRead`，树内一键粘贴留待单独确认权限口径 |
| C6 | 主宿主/PiP 工具栏动作两套实现 | 抽 `runToolAction(act, host)`：三宿主快捷栏统一按 `data-act` 委托，宿主差异只剩置顶小窗与聚焦类动作 |
| 新增 | 快捷栏加「主页」图标 | 定位右侧新增 `#btnHome`（`data-act="home"`）：按当前树选中位置解析所属顶层窗口，把主页标签加入该窗口 |

可选建议（O1–O4）处置：

| 编号 | 建议 | 处置 |
| --- | --- | --- |
| O1 | PiP 独立订阅 storage | 维持现有 `pipRefresh` 钩子：模型/设置变更已由主文档订阅统一广播到 PiP，独立订阅会造成双刷；不新增订阅 |
| O2 | 关闭选中叶子后选中态重对齐 | 随 C2 收口——PiP 删除走共享分发，`neighborLeafIdAfterRemove(orderedLeafIds(host))` 按宿主视图序落到相邻叶子 |
| O3 | 无 URL 叶子仍可能复制空链接 | `formatCopy` 过滤无 URL 叶子；单叶子无 URL 时 toast「该标签没有网址，不可复制链接」，整组/整窗提示跳过条数 |
| O4 | 全屏卡片视图仍是占位 | 两宿主按钮保持 `disabled` + title 注明待实现，共享分发保留可读 toast，不伪装已实现 |

## 2. 关键实现决策

1. **选择器唯一事实源**：`getNodeHolder` 只在 `.leaf` / `.node` 上取 `data-id`；`.node-row` 只有 `data-target`，任何读 `node-row.dataset.id` 的写法都视为缺陷。
2. **动作分发唯一实现**：主宿主 keydown 与 PiP keydown 都只做「守卫 → `matchAction` → `dispatchPanelAction`」三步；动作体只读 `host.view`（selectedId/collapsed/searchQ）与 `host.render()`。
3. **工具栏唯一实现**：`runToolAction(act, host)` 覆盖 settings/keys/guide/trash/locate/toggle-all/links/open-only/open-mode/refresh-sync/theme/history/home/fullscreen；三宿主按 `data-act` 委托，禁止逐按钮再绑一份（双监听会执行两遍）。
4. **剪贴板兜底顺序**：API 成功即返回 `"api"`；API 缺失/被拒绝时用调用方文档（主宿主 `document` / PiP `pipWin.document`）挂临时 textarea；兜底失败先判文档失焦，再按错误名归类。
5. **主页按钮目标解析**：`homepage.resolveHomeTargetWindow(m, selectedId)` 纯函数——叶子/分组取所属 L1 顶层窗口，窗口取自身，未选中或节点已删返回 `null`；离线窗口由 `addTabToContainer` 既有的「新建真实窗口并回绑」路径兜底。
6. **粘贴口径**：`manifest` 不新增 `clipboardRead`/`clipboardWrite`；树区键盘处理不拦截 `Ctrl+V`，输入框守卫保留原生粘贴。

## 3. 变更文件

| 文件 | 变更 |
| --- | --- |
| `src/core/tabs-op.js` | `formatCopy` 过滤无 URL 叶子；新增 `CLIPBOARD_MSG`、`clipboardErrorText`、`legacyCopyText`；`copyToClipboard` 加兜底与分类 |
| `src/core/homepage.js` | 新增 `resolveHomeTargetWindow` 纯函数（复用 `findNode`/`topWindowOf`） |
| `src/ui/shell.js` | `getNodeHolder`；`copyNode(id, host)`；`orderedLeafIds/expandAncestors/selectLeaf/realignSelectionToView` 宿主化；`dispatchPanelAction`；`runToolAction`；主/PiP 快捷栏委托；PiP 整行折叠；PiP keydown 接入 keymap |
| `src/sidebar/sidebar.html`、`src/window/window.html` | 快捷栏定位右侧新增 `#btnHome` |
| `features/56_2026_12_02_three_host_copy_home.feature` | 新增 12 场景（C1–C6 + 主页 + 粘贴口径） |
| `tests/bdd.steps.mjs`、`tests/e2e-chromium.mjs` | 新增步骤；同步快捷栏图标序与分发架构断言 |
| `features/02_shell.feature`、`features/54_...feature` | 快捷栏图标序加 `home`；主宿主「独立监听」场景改为「统一委托」契约 |

## 4. 证据

- `npm test`：**508/508 场景 PASS**（496 → 508，features/56 +12）。
- `npm run test:e2e`：PASS（含快捷栏新序与主页按钮接线断言）。
- 真机补充复核（Playwright + 真实 MV3 扩展）：快捷栏序 `locate,home,toggle-all,…`；选中叶子点主页 → 叶子数 1→2、toast「已新建标签并打开主页」；PiP 容器行复制 toast「已复制 1 条（整窗·Markdown）」；PiP 点容器名称折叠（`.node.collapsed`、子节点清空）再点展开；PiP 选中叶子 Ctrl+C toast「已复制 1 条（单标签·Markdown）」。
- `npm run constraints`：0 命中；`npm run compliance`：0 命中；`npm run committer`：唯一提交人；`npm run contrast`：全达标；`format:check`：通过。
- CI：run `46854318694`（head `0f34f42`）**一次通过**，`test` 与 `e2e` 双 job success。

## 5. 已知限制

- PiP 真实置顶浮窗内的点击/复制仍受浏览器剪贴板焦点策略影响：`execCommand` 兜底在文档失焦时也会失败，此时提示「文档未聚焦，请先点击面板空白处再复制」，属如实呈现而非静默。
- 树内一键粘贴（读剪贴板）未实现：需 `clipboardRead` 权限与权限提示文案，发布前单独确认。
- 主页按钮只解析模型归属，不校验目标窗口是否仍在浏览器存活；离线窗口按既有口径新建真实窗口承载。
