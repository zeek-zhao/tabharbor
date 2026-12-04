# 54821b3 复核后续修复 · 执行报告（2026-12-04）

基线：`54821b3`（业务提交 `59d2f90`）　分支：`refactor/backup-three-categories`
需求来源：《TabHarbor-54821b3 复核 · 剩余问题清单与 AI 提示词-2026-12-04》

## 结论

文档四项（P0 吸附过度、P1 整组拖拽、P2 单一写者 + 落点判定、P2 交互细节）全部落地。
P0 的两个复现（拖出组被吸回、级联吞并）都按文档给的两条修法**同时**做了：
强信号判定 + 补入标记单侧吸附。

| 项 | 现象 | 根因 | 处理 | 状态 |
| --- | --- | --- | --- | --- |
| P0 | 叶子拖到组正下方 300ms 后被吸回；`[L0, G1, L2, L3]` 一次对齐 `absorbed=3` 全部吞进组 | 吸附判定是「前邻在组内就归入该组」，单侧信号即生效；吸附后的叶子又算组内邻接，级联传染 | ①吸附改为强信号：**前后邻同属一个分组**才吸附；②补入路径打 `_autoInserted`，只对带标记的新叶子允许单侧吸附；③落盘前清标记 | 已验证（BDD + 真机 E2E） |
| P1 | 多标签/整组拖拽一律移到 `index 0..n-1`，整组甩到窗口最前；回滚记 `windowId:null/index:-1` 等于没回滚 | 多标签分支没有落点计算，也没有记录原位置 | 新增 `order.js#targetBrowserIndexBatch`（DFS 连续 index 序列）；多标签按计划逐个 move（用返回的真实 index 推进）；移动前记 `{tabId,windowId,index}`，失败逐个还原并提示 | 已实现（BDD 纯函数 + 静态接线），真机整组拖拽未自动化（见限制） |
| P2 | SW 与 UI 双写模型顺序，后写者用较旧副本覆盖 | 启动同步/手动刷新各持一份副本各自算完再落盘 | 顺序对齐与落盘的唯一写者收敛到 SW；UI 走 `tabharbor:resync`（`reply:true`）→ 重读存储 → 重渲染；降级路径只就地同步、不落盘、不做顺序对齐 | 已验证（BDD + 真机 E2E 走应答通道） |
| P2 | `browserOrderOf` 只收 `open === true`，刚打开的叶子算不出落点 | 用展示态当绑定依据 | 改为 `tabId != null`（open 仅作展示态） | 已实现（BDD） |
| P2 | 粘贴带空格的地址被一句「不能包含空格」拒掉 | 首尾空白其实已 trim，内部空白提示太笼统 | 内部空白改「链接不能包含空格，请复制完整地址」；首尾空白照常允许 | 已实现（BDD） |
| 性能 | 每次 SW 同步两次 `JSON.stringify` 全模型 + 动树时全树 `validateTree` | `alignLeafOrder` 用序列化比对判断 changed | `alignLeafOrder` 改为按 `absorbed/reordered` 计数判定（本函数只改 parentId 与数组槽位，两者都已计数），省掉每次同步的两次全量序列化 | 已实现（BDD 全绿，语义等价） |

## 改动文件清单

| 文件 | 类型 | 关键改动 |
| --- | --- | --- |
| `src/core/order.js` | 【修改原有】 | 吸附改强信号 + 补入标记单侧吸附；新增 `AUTO_INSERTED_FLAG` / `clearAutoInserted`；新增 `targetBrowserIndexBatch`；`browserOrderOf` 改按 `tabId` 判定；`changed` 改计数判定 |
| `src/core/align.js` | 【修改原有】 | `syncWindowTabs` 与 `syncBrowserSnapshot` 补入新叶子时打 `_autoInserted` 标记 |
| `src/background/service-worker.js` | 【修改原有】 | 抽出可应答的 `runResync()`；`tabharbor:resync` 支持 `reply:true` 回传 `{ok,changed}`；落盘前 `clearAutoInserted(model)` |
| `src/ui/shell.js` | 【修改原有】 | 新增 `requestSwResync` / `reloadModelFromStore`；启动同步、手动刷新、定位兜底全部改为「请求 SW → 重读 → 重渲染」；不再调用 `alignLeafOrder`、不再在这些路径落盘；多标签拖拽改用批量计划 + 记录原位置 + 回滚计数 |
| `src/core/edit-op.js` | 【修改原有】 | 内部空格提示改为可操作文案 |
| `features/67_2026_12_04_batch_drag_landing.feature` | 【新增】 | 5 个场景（两组间落点 / 首位 / 跨窗口 / 批量接线 / 回滚） |
| `features/62_2026_12_04_leaf_order_sync.feature` | 【修改原有】 | 吸附场景按新口径重写：删「单侧吸附」2 例，加「两侧同组」「单侧保持散叶」×2「拖出组不回吸」「级联不吞并」共 5 例 |
| `features/63_2026_12_04_three_host_sync.feature` | 【修改原有】 | 手动刷新契约改为「委托 SW + 重读存储」，新增「顺序对齐只在 SW」场景 |
| `features/51_2026_12_02_filter_toolbar_highlight.feature` | 【修改原有】 | 手动刷新静态契约同步改为「请求 SW / 不由 UI 落盘」 |
| `features/66_2026_12_04_nested_group_new_tab.feature` | 【修改原有】 | 两个吸附场景改为「本轮补入」叶子（带标记）；夹在两组之间的新叶子改为「仍直挂窗口」 |
| `tests/bdd.steps.mjs` | 【修改原有】 | 上述特性的步骤实现 |
| `tests/e2e-chromium.mjs` | 【修改原有】 | 新增真机段：拖出组的散叶经 SW 同步后不被回吸 + 应答通道 + 标记不入库 |

## 关键 diff 说明

**吸附强度（`order.js`）**

```js
if (prevGroup && nextGroup && prevGroup === nextGroup) {
  targetGroup = prevGroup;                       // 强信号：被同一分组夹在中间
} else if (cur[AUTO_INSERTED_FLAG] === true) {
  targetGroup = prevGroup || nextGroup;          // 新补入：紧邻 opener，单侧即可
}
```

其余口径不变：只吸附直挂窗口的松散叶子、已在组内不换组、离线不参与、不新建组、不跨窗口（`topWindowOf` 同源校验）。

**补入标记（`align.js` → `order.js`）**：`syncWindowTabs` / `syncBrowserSnapshot` 补入新叶子时打标记，
`alignLeafOrder` 用完即清，SW 落盘前再清一次（双保险）。E2E 直接断言存储里没有任何 `_` 前缀字段。

**单一写者（`service-worker.js` + `shell.js`）**

```js
// SW：唯一写者
const runResync = async () => { … syncBrowserSnapshot → alignLeafOrder → clearAutoInserted → saveModel … };
// UI：请求 → 重读 → 重渲染，不落盘
const sw = await requestSwResync();      // {type:"tabharbor:resync", reply:true}
if (sw) { await reloadModelFromStore(); await refreshAllHostViews(); }
```

降级路径（无 `runtime.sendMessage`：测试环境/极旧内核）仍保留 UI 就地同步，但**不落盘、不做顺序对齐**——
顺序对齐的唯一写者始终是 SW，避免回到双写竞态。

**整组落点（`order.js#targetBrowserIndexBatch`）**

```js
return { start, order: seq, indexes: seq.map((_, k) => start + k) };
```

`start` = DFS 里批次首个成员之前、最近一个「不在批次内且浏览器可见」的标签之后。
shell 逐个 move 时用 `res.index + 1` 推进游标——每次移动都会让后续标签位移，用真实返回的 index
推进才不会累计偏移；`indexes` 是「无干扰情况下」的计划序列，供 BDD 断言连续性。

## 需要你知道的两个判断

1. **「容器内组恒在前、散叶恒在后」是结构前提，直接影响 P1 的验收口径。**
   `childrenOf` 与 `browserOrderOf` 都是「先组后叶」，所以**顶层分组永远渲染在窗口根散叶之前**，
   「把顶层组拖到两根散叶之间」在模型层不可表达——侧边栏里它还是第一个，浏览器把它移到最前反而是**一致**的。
   真正需要批量落点的场景是：拖到另一个分组之后、拖进某个分组、跨窗口。这三类都已覆盖并有 BDD。
   要让「组与散叶交错」成立，必须把渲染改成「组容器与叶子共用一条 order 序列」，同时改拖拽落点规则与键盘导航。
   **建议**：先按现状（组在前 + 强信号吸附）观察真实使用；若确实需要交错，单独立项，不要夹在这轮里改。
2. **性能只做了零风险的那一半。** 文档建议「先取样再决定」，我顺手去掉了 `alignLeafOrder` 里两次全量
   `JSON.stringify`（改计数判定，语义等价、测试全绿）；`syncBrowserSnapshot` 的两次序列化与动树时的全树
   `validateTree` 未动——那两处需要真实标签量取样（`perf.js` 已有埋点）才能判断值不值得改成增量指纹。

## 验证

| 项 | 结果 |
| --- | --- |
| `npm test`（BDD） | **589/589 场景 PASS**（580 → 589：`features/62` 净 +3、`63` +1、`67` 新增 5） |
| `npm run test:e2e` | PASS，新增「拖出组的散叶不被回吸 + SW 应答通道 + 标记不入库」真机段 |
| `npm run format:check` | Prettier 通过 |
| `npm run constraints` | 0 项命中 |
| `npm run compliance` | 0 项命中 |
| `npm run committer` | 唯一授权邮箱 |
| `npm run contrast` | 全部达标（设计态计算） |
| GitHub CI（run [47309021877](https://github.com/zeek-zhao/tabharbor/actions/runs/47309021877)） | `test` + `e2e` 双 job success，提交 `91fa1b8` |

**已实现（mock/纯函数通过）**：P0 吸附强度与级联、P1 批量落点与回滚记录、P2 落点判定（`tabId`）、
链接空格提示、性能改动。
**已验证（真机 E2E）**：P0 拖出组的散叶经真实 SW 同步后仍直挂窗口、组内叶子未被误移；
P2 单一写者的应答通道可用、补入标记不入库。

### 真机手工复核清单（对应文档要求）

| 步骤 | 预期 | 本轮覆盖 |
| --- | --- | --- |
| 把叶子从组内拖到组正下方 | 保持散叶，不被回吸 | E2E 自动化（模型层 + 真实 SW 同步） |
| 窗口内只有散叶 + 一个组 | 散叶不被自动吞并 | BDD（级联不吞并）；真机未单测 |
| 从嵌套组内标签开新页 | 立即进该组 | E2E 自动化（上一轮新增，本轮回归通过） |
| 整组拖到窗口中段 | 浏览器顺序与侧边栏一致，不跳最前 | BDD 纯函数 + 静态接线；**真机拖拽未自动化**（见限制） |
| 整组跨窗口拖拽 | 顺序与模型一致 | BDD 纯函数（跨窗口起点）；真机未自动化 |
| move 失败 | 模型与浏览器均回滚，有可读提示 | BDD 静态契约（记录原位置 / 回滚计数 / 提示文案）；真机未注入失败 |

## 限制与已知副作用

- **顶层组无法拖到散叶之间**（结构限制，见上「判断 1」）。这是渲染口径问题，不是本轮 bug。
- **整组/跨窗口拖拽的真机自动化未做**：需要模拟 HTML5 拖拽的落点（before/after/into 三态），
  现有 E2E 的 `dragAndDrop` 只稳定覆盖叶子互换。批量落点与回滚由 BDD 纯函数 + 静态接线锁定，
  真机请按上表手工扫一遍。
- 补入标记只在本轮同步内有效：若某次同步补入后 `alignLeafOrder` 未运行（无标签快照），
  SW 仍会在落盘前清标记，不会入库。
- 300ms 去抖保留：新标签插入阶段已落对父容器（上一轮），不再依赖去抖后的吸附纠正。
- 吸附仍是「强信号」而非「完全不吸附」：用户把叶子拖到**同一个分组的两段之间**时仍会被吸附——
  这是刻意保留的行为（否则该组会被拆成两段容器）。
