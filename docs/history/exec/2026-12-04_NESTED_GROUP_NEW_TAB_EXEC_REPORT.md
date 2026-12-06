# 嵌套分组内新开标签回落到树底部 · 执行报告（2026-12-04）

基线：`7d29643`（业务提交 `492988b`）　分支：`refactor/backup-three-categories`
需求来源：《TabHarbor 嵌套组内新开标签回落到最下面 · 根因与修复提示词-2026-12-04》

## 结论

文档给的根因 A（插入阶段拿不到正确父节点）与根因 B（吸附只认窗口直属分组）都成立，已按方案修完；
根因 C（SW 300ms 去抖）在 A 修好之后不再表现为「掉到最下面」——新叶子在**第一次落盘时就已经在嵌套组内**，
不会再出现「先落窗口根、下一次同步才归组」的中间态。另外顺手修掉一处文档没提到的静默失败（见「额外发现」）。

| 项 | 现象 | 根因 | 处理 | 状态 |
| --- | --- | --- | --- | --- |
| P0-1 | 嵌套组内的松散叶子永远吸不回来（顶层分组能救回，嵌套组不能） | `order.js` 吸附段 `g.parentId !== win.id` 只认窗口直属分组 | 改用 `topWindowOf(model, g.id).id === win.id`，放开到同窗口任意层级 | 已实现（BDD） |
| P0-2 | 新标签插入时就落在窗口根、排在数组末尾 | `syncWindowTabs` 锚点只取 active 叶子（新标签自己就是 active → null），且固定用 `win.id` 作父容器，`insertTabAfter` 的 `anchor.parentId === parentId` 必然失配 | 快照补 `openerTabId`；锚点三级回退；插入改用 `anchor.parentId` | 已验证（BDD + 真机 E2E） |
| P1 | 吸附/插入后可能产生跨窗口归属或环 | 之前只在 `syncBrowserSnapshot` 末尾校验，`alignLeafOrder` 之后没有再校验 | `alignLeafOrder` 内部在动过树时跑一次 `validateTree({fix:true})`，结果放进返回值 `invariant`；`absorbed/reordered` 改为真实计数 | 已实现（BDD） |
| C | 即使修好 B 也会先闪一下 | SW 同步 300ms 去抖 | 不缩短去抖：A 修好后新叶子首次落盘就在组内，用户看不到中间态 | 无需改动 |

## 改动文件清单

| 文件 | 类型 | 关键改动 |
| --- | --- | --- |
| `src/core/order.js` | 【修改原有】 | 吸附目标分组放开到同窗口任意层级；`reordered` 改为真实重排计数（槽位换叶子/分组才 +1）；动过树时跑 `validateTree({fix:true})` 并返回 `invariant` |
| `src/core/align.js` | 【修改原有】 | 新增 `resolveInsertAnchor`（opener → active → 浏览器前一个有效标签，全部要求同窗口）；`syncWindowTabs` 插入改用 `anchor.parentId`；`syncBrowserSnapshot` 游离标签路径改用同一锚点解析，并修掉未定义的 `firstGroup` |
| `src/ui/shell.js` | 【修改原有】 | `queryOpenTabs` / `queryRealWindows` 的标签映射补 `openerTabId` |
| `src/background/service-worker.js` | 【修改原有】 | 两处标签映射（`windows.getAll` 与 `tabs.query`）补 `openerTabId` |
| `features/66_2026_12_04_nested_group_new_tab.feature` | 【新增】 | 11 个场景（吸附层级 / 不回归 / 不并组 / 离线 / 计数 / 插入锚点 / 跨窗口 / 不变式） |
| `features/20_leaf_order_pending_url.feature` | 【修改原有】 | 一个场景的口径变更：锚点在组内时新叶子挂进该组，不再落窗口末尾（见「口径变更」） |
| `tests/bdd.steps.mjs` | 【修改原有】 | 特性 66 的 24 个步骤；特性 20 那个场景的断言按新口径重写 |
| `tests/e2e-chromium.mjs` | 【修改原有】 | 新增真机段：播种两层嵌套组 → 带 opener 开新标签 → 断言落进 `g_nest2` → 刷新后不回退 |

## 关键 diff 说明

**吸附放开层级（`order.js`）**

```js
const g = model.groups.find((x) => x.id === targetGroup);
const gw = g ? topWindowOf(model, g.id) : null;
if (!g || !gw || gw.id !== win.id) continue;
```

口径没变：仍然只吸附**直挂窗口的松散叶子**；已在组内的叶子不因相邻换组（防相邻两组被合并）；
离线叶子不参与；不新建组。变的只是「目标分组可以是任意层级的子组，只要与本窗口同源」。

**插入锚点三级回退（`align.js`）**

```js
function resolveInsertAnchor(model, win, tab, tabs) {
  // 1) openerTabId → 2) 已表征的 active 叶子 → 3) 浏览器前一个有效标签
  // 每个候选都过 sameWin()：topWindowOf(候选) 必须就是当前窗口
}
// 调用处：父容器取锚点自己的父节点，不再固定 win.id
const anchor = resolveInsertAnchor(model, win, t, tabs);
insertTabAfter(model, title, url, anchor ? anchor.parentId : win.id, anchor ? anchor.id : null);
```

**与文档给的三级顺序有一处差异**：文档写「active → opener → 前邻」，实现里把 opener 提到最前。
理由：文档顺序在「用户点链接」场景下等价（新标签自己就是 active，`leafByTabId` 命中不到 → 落到 opener）；
但后台开标签（ctrl+点击、其它来源 `tabs.create`）时 active 常停在别的分组里，先取 active 会把新叶子挂进
**错误的分组**，而 `alignLeafOrder` 的重排只在同父容器内生效、纠正不回来。opener 缺失时才看 active，
active 也缺失才用「浏览器前一个有效标签」。三级顺序之外仍守住「只认 tabId、不做 URL/标题兜底」。

## 额外发现（文档未提）

`syncBrowserSnapshot` 的「游离标签挂靠」分支引用了**未定义变量** `firstGroup`：

```js
const parentId = firstGroup ? firstGroup.id : ownerWin.id; // ReferenceError
```

这条分支一旦被走到就抛 `ReferenceError`，被 SW 的 `try/catch` 静默吞掉 → 该标签永远不入树、也没有任何日志。
本轮一并修掉：先用 `resolveInsertAnchor` 定锚点，锚点父容器优先，无锚点才退回该窗口首个分组/窗口本身。

## 口径变更（会影响既有断言，已同步改）

`features/20` 的场景「新补入叶子跟随当前补入容器并绑定 tabId」原来断言
「锚点在组内时，新叶子一律落**窗口直属末尾**，不得跨组乱挂」——这正是新标签掉到树底部的成因。
按本轮需求改为：锚点在组内 → 新叶子挂进该分组并紧跟锚点。场景名与断言一并重写，feature 文件里留了变更说明。

## 验证

| 项 | 结果 |
| --- | --- |
| `node tools/bdd-runner.mjs features` | **580/580 场景 PASS**（569 → 580，`features/66` +11，含 1 个口径变更场景） |
| `npm test` | PASS（同一套 BDD + 静态契约） |
| `npm run test:e2e` | PASS，新增「嵌套分组新标签立即归位 + 刷新不回退」真机段 |
| `npm run format:check` | Prettier 通过 |
| `npm run constraints` | 0 项命中（静态红线） |
| `npm run compliance` | 0 项命中（开源合规） |
| `npm run committer` | 全部提交人唯一授权邮箱 |
| `npm run contrast` | 全部达标（设计态计算） |
| GitHub CI（run [47303865294](https://github.com/zeek-zhao/tabharbor/actions/runs/47303865294)） | `test` + `e2e` 双 job success，提交 `59d2f90` |

**已实现（mock/纯函数通过）**：P0-1 吸附层级、P1 不变式与计数、跨窗口 opener 守卫、离线叶子槽位。
**已验证（真机 E2E）**：P0-2 插入父容器 —— 真机播种 `w_nest > g_nest1 > g_nest2`，
`g_nest2` 内一个真实标签（tabId 绑定）用 `chrome.tabs.create({openerTabId})` 开新页，
SW 首次落盘后新叶子 `parentId === "g_nest2"` 且排在 opener 之后；页面 reload 后仍为 `g_nest2`（不回退）。

### 真机手工复核步骤

1. 打开独立窗或侧边栏，建两层分组 `G1 > G2`，把两个标签拖进 `G2`。
2. 在 `G2` 里的某个标签上点页面内链接（或 Ctrl+点击）开新页。
3. 预期：新标签**立刻**出现在 `G2` 内、紧跟来源标签，不会先闪到树底部。
4. 刷新侧边栏 / 重开独立窗 / 打开置顶小窗：位置不回退。
5. 回归：顶层分组内同样操作仍归位；两个相邻分组中间夹新标签时不会被并成一个；纯散叶相邻不吸附、不新建组。

## 限制与已知副作用

- 吸附规则仍是「前邻在组内就归入该组」，所以紧贴某组的松散叶子会被吸回组内——拖叶子出组要拖到离该组更远的位置。
- 插入阶段只按 opener / active / 前邻三者定父容器；如果浏览器给的新标签这三者都没有（例如扩展后台创建且落在窗口首位），
  仍会落窗口根，再由 `alignLeafOrder` 按 index 归位（此时可能有一次可见的跳位，属数据不足的兜底）。
- 真机只覆盖了「带 opener 的正常点击链路」；键盘/中键/拖拽开新页由同一 `openerTabId` 路径覆盖，未逐一手工验证。
