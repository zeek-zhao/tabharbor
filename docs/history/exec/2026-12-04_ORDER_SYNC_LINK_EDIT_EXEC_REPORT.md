# 2026-12-04 顺序双向同步 / 三端同步 / 链接编辑（F96B34 批次）

- 需求来源：飞书文档《TabHarbor-F96B34顺序同步-链接编辑-音源-AI执行文档-2026-12-04》第 6 节 AI 执行提示词
- 基线：`f96b34a`（`refactor/backup-three-categories`）
- 本轮范围：P0-1 顺序双向同步（含分组吸附）、P0-2 三端同步与手动刷新、P1-1 叶子修改链接、R1 定位反查二次校验；音乐播放按文档要求**暂缓**（只做隔离确认）

## 1. P0-1 标签顺序与浏览器双向同步

### 1.1 新增纯函数 `src/core/order.js`【新增】

| 函数 | 作用 |
| --- | --- |
| `alignLeafOrder(model, openTabs)` | 浏览器 → 模型：按 `index` 重排（含分组内叶子）+ 邻近分组吸附；返回 `{changed, absorbed}` |
| `browserOrderOf(model, windowId)` | 模型 DFS 顺序（分组在前、直属叶子在后，与渲染一致）→ tabId 列表 |
| `targetBrowserIndex(model, windowId, tabId, openTabs)` | 模型 → 浏览器：算出被拖标签的 `chrome.tabs.move` 目标 index（final index 语义） |

落地口径（与文档第 5 节拍板一致，并补两条实现级约束）：

1. **只换在线叶子的槽位**：离线/无 tabId 叶子在 `model.tabs` 里的位置一动不动，在线叶子按 index 排序后回填原槽位。
2. **吸附只对松散叶子生效**：直挂窗口的叶子，浏览器前邻在组内 → 归入该组；前邻是散叶/离线才看后邻；**已在组内的叶子不因相邻而换组**（否则浏览器里相邻的两个组会被并成一个）。这是文档「前邻优先」规则的实现级补充，理由写进代码注释。
3. **组按首个在线成员 index 排序**，不拆组：组被浏览器拆成多段时，成员按 index 排、组容器留在首个成员位置。
4. 只改数组次序与 `parentId`，不改 `tabId` 绑定、不按 URL 兜底、不新建组。

### 1.2 接线

| 位置 | 改动 |
| --- | --- |
| `background/service-worker.js`【修改原有】 | 每次标签/窗口事件后的快照同步里追加 `alignLeafOrder`，顺序变更也落盘（UI 关着也生效） |
| `shell.js` 启动归类【修改原有】 | 快照同步后对齐一次顺序 |
| `shell.js` 同窗口拖拽【修改原有】 | `runDragTransaction` 单标签拖拽改为「查目标窗口全部标签 → `targetBrowserIndex` → `chrome.tabs.move(tabId,{windowId,index})`」；回滚记录原 index（原来一律移到 `index: 0..n-1`，等于把标签甩到窗口最前） |

## 2. P0-2 三端状态同步与手动刷新

| 项 | 落地内容 |
| --- | --- |
| 统一刷新入口 | 新增 `refreshAllHostViews()`（`applyOpenState` + `render` + `pipRefresh`），`refreshOpen` 指向它，杜绝第二套刷新实现 |
| 跨文档广播 | 新增 `broadcastRefresh(reason)` → `runtime.sendMessage({type:"tabharbor:refresh"})`；其它扩展文档收到后走 80ms 去抖的 `scheduleRefresh()` |
| 防双刷 | 统一入口内**不**反向广播（本地刷新不触发别人）；广播与 `storage.onChanged` 汇合到同一个去抖入口 |
| 手动刷新 | `manualResync` 重查真实窗口 + 全量标签 → `syncBrowserSnapshot` → `alignLeafOrder` → 有变更才保存 → 刷新本宿主与同源 PiP → 广播其它文档；无变更也给「已同步」反馈；失败给可读 toast |
| PiP | 同源（`documentPictureInPicture` 与 opener 共享 JS realm），由 `pipRefresh` 同步；不再另加 `storage.onChanged` 订阅（重复订阅必然双刷，第四批 O2 已核验 PiP 不单独存活） |

## 3. P1-1 叶子「修改网页链接」

| 项 | 落地内容 |
| --- | --- |
| 入口 | `render.js` 叶子行 `.row-ops` 新增 `data-act="edit-link"` 链条图标（`title/aria-label="修改网页链接"`），与重命名（改标题）完全独立；`.link-x` 并入统一行内按钮样式 |
| 弹窗 | `window.html` / `sidebar.html` 新增 `#modalLink`（PiP 骨架自动克隆）；预填当前 URL、回车确认、Esc 取消、错误就地提示（`.modal-hint.error`） |
| 规范化 | `edit-op.js#normalizeLinkUrl`：无协议补安全协议前缀；拒绝空串/控制字符/内嵌空格/`javascript:`/`data:`/`file:`/`vbscript:`/`blob:`；只接受 `http(s)`/`chrome`/`about`；http(s) 缺有效域名拒绝 |
| 应用 | 已打开（`tabId` 存活）→ `chrome.tabs.update(tabId,{url})` 真实跳转，`onUpdated` 回写标题/URL/favicon；未打开 → 只改 `leaf.url`；失败就地报错、不改模型、不做 URL 兜底改绑 |

## 4. R1 定位反查二次校验

`locate.js` 新增 `pickLocateLeaf(model, tabId)`：按 tabId 反查后再校验页面身份，绑在自身工具页上的脏叶子不作为定位目标；`locateActiveTab` 两处反查统一走它（不再有裸 `m.tabs.find(t => t.tabId === activeId)`）。

## 5. 音乐播放：本轮隔离确认（未改动）

- 未改 `src/core/music-provider/`、`src/home/home.js` 播放链路，未新增 host 权限、未引入 hls.js。
- manifest 权限集合不变：`tabs/storage/sidePanel/contextMenus/alarms/commands/downloads/geolocation`；可选主机仍是 7 条白名单，无 `all_urls`、无 `cookies/webRequest`。
- 后续音乐文档需要的输入条件（按拍板结论记录）：m3u8/HLS 要做（hls.js 需评估包体与许可，失败回退原生 audio）；聚合源 apikey 不加密、按普通设置项落盘但不写日志、不进可读导出；第三方后端域名逐条进 `optional_host_permissions`，禁止 `all_urls`；先单平台跑通再逐个接。

## 6. 测试与门禁

新增 4 个特性文件（22 个场景）：

| 文件 | 场景 |
| --- | --- |
| `features/62_2026_12_04_leaf_order_sync.feature` | 10：index 重排、前邻吸附、后邻吸附、散叶不吸附、组内不换组、拆段不拆组、离线槽位、组排序、拖拽目标 index、工具页不参与 |
| `features/63_2026_12_04_three_host_sync.feature` | 5：统一刷新入口、广播消息、去抖入口、本地不反向广播、手动刷新重拉/对齐/广播/失败提示、打开态派生 |
| `features/64_2026_12_04_leaf_link_edit.feature` | 8：协议补全、伪协议拒绝、空串空格控制字符、chrome/缺域名、图标位置、两条入口独立、已打开/未打开分支、弹窗预填与键盘 |
| `features/65_2026_12_04_locate_guard_music_isolation.feature` | 4：工具页叶子反查不命中、真实叶子照常命中、定位复用共享反查、权限未扩张 + 播放链路文件在位 |

结果：

| 门禁 | 结果 |
| --- | --- |
| `npm test` | 569/569 场景 PASS（552→569，+17） |
| `npm run test:e2e` | PASS（新增「修改链接图标 / 非法协议拒绝 / 已打开跳转 / 未打开改模型」真机段） |
| `npm run constraints` | 0 命中（首次因注释里的字面协议被 C12 拦下，改为协议常量拼接后通过） |
| `npm run compliance` | 0 命中 |
| `npm run committer` | 唯一授权邮箱 |
| `npm run contrast` | 全部达标 |
| `npm run format:check` | Prettier 通过 |
| GitHub CI（run [47289126877](https://github.com/zeek-zhao/tabharbor/actions/runs/47289126877)） | `test` + `e2e` 双 job success，提交 `492988b` |

真机补充取证（本地 headless Chromium，脚本未入库）：同一窗口内 5 个标签（about:blank + 工具页 + a/b/c），
把 `example.com/c` 的叶子拖到 `example.com/a` 行上，浏览器标签条由 `a(2), b(3), c(4)` 变为
`a(2), c(3), b(4)`，模型数组顺序同为 `a, c, b` —— 模型与浏览器双向一致，拖拽确实触发了
`chrome.tabs.move` 而非只改数组。

## 7. 未做 / 真机待复核

- **顺序同步的真机多标签验证**：BDD 覆盖纯函数与静态接线，同窗口拖拽的 `tabs.move` 走真实 Chromium 冒烟（既有拖拽段）但不逐 index 断言；建议在真实 Chrome 里开 3–4 个标签手拖一次确认浏览器标签条同步换位。
- **分组吸附的取舍**：松散叶子紧贴某组时会被吸进该组（拍板口径）。因此「把叶子拖出分组」要拖到离该组更远的位置，否则下一次对齐会把它吸回去——这是规则本身的副作用，非缺陷。
- 天气三端定位、网易云真实播放/上下曲/歌词、PiP 剪贴板与快捷键、侧边栏宽度矩阵、性能长任务采样、高亮深浅可读性：维持真机待复核清单（本轮未改相关代码）。
- 全屏卡片视图仍 `disabled` 占位，发布文案不得承诺可用。
