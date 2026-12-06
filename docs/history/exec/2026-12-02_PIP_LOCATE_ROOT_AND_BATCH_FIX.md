# TabHarbor 置顶小窗定位根治 + 存量问题闭环（2026-12-02 提示词）

- 需求来源：飞书《TabHarbor 置顶小窗定位BUG根治 + 全量问题修复 AI执行提示词》
- 基线：`acf8150`
- 分支：`refactor/backup-three-categories`

## 1. 置顶小窗（Document PiP）定位：放弃 active，按最近访问真实网页兜底

**用户口径**：打开 PiP，任意浏览普通网页，点定位必须 100% 命中真实网页，永不定位到 PiP 自身。

**实现**：

- `core/locate.js#chooseLocateTarget` 增加 `preferActive` 参数。PiP 宿主（`host.isPip`）传 `false`：
  - 完全跳过 active 分支（PiP 窗口会抢焦点，active 与「用户最近在看的网页」无关）；
  - 全量真实网页按 `lastAccessed` 倒序取最近一条，同值再按 active 优先、原序稳定。
- 候选口径三重排除（都按**页面身份**，不看窗口归属）：
  1. 插件自身工具页（`window/home/sidebar`）—— 保证不定位到 PiP 自身；
  2. 空白页（空地址 / `about:blank`）—— 新窗口首个空白标签的 `lastAccessed` 常常最新，会把定位带到空标签（真机复现后补的规则）；
  3. 无 `tabId` 的标签（模型叶子不参与候选）。
- 侧边栏 / 独立窗保持「active 优先，无真实页再降级」，两端文案区分依据：降级命中显示「已定位最近访问的网页（当前激活的是插件自身页）」，PiP 显示「已定位最近访问的网页（置顶小窗不依赖当前激活页）」。
- 联动保留：命中后按宿主写选中态、展开全部祖先折叠、`scrollIntoView` + 2 秒高亮。

**真机验证**（Chromium + 真实 MV3 扩展，Document PiP 真实窗口）：

| 场景 | 结果 |
| --- | --- |
| 先开页面 A、再开页面 B，打开 PiP 点定位 | 命中页面 B（最近访问），toast「已定位最近访问的网页（置顶小窗不依赖当前激活页）」，高亮 1 行 |
| 只有插件工具页时点定位 | 不定位到自身，给「当前打开的标签都是 TabHarbor 自身页，请先点击要定位的网页」 |

> 说明：Playwright 在 Document PiP 文档内 `evaluate` 走隔离上下文，`chrome.tabs` 读不到（页面自身可读），因此 PiP 侧证据取自 DOM（选中行 / toast / 高亮），不取 `chrome` API 返回值。

## 2. 定位高亮文字色：显式随主题自适应

提示词要求「深色主题白字、浅色主题黑字」。高亮块新增 `color: var(--fg1)`：深色主题 `#e6ecf5`（近白）、浅色主题 `#1d2633`（近黑），仍由 token 驱动、不硬编码颜色。实测对比度深色 9.26:1 / 浅色 11.69:1（门禁覆盖 `fg1`/`accent-bg`）。

## 3. 「只看已打开」「前后台打开」开关：启动态未同步（真 bug，已修）

**复现**：开启「只看已打开」→ 刷新页面 → 过滤仍生效（叶子被隐藏），但按钮显示为「关」（`aria-pressed=false`、无 `.active`）。「前后台打开」同理，标题回落 HTML 默认文案。

**根因**：两枚开关的状态同步只在「设置变更」与「打开设置弹窗」时执行，**启动与新建宿主时没有调用**，按钮停留在 HTML 默认态。

**修复**：抽出唯一入口 `syncQuickbarToggles()`（= `syncOpenOnlyButtons` + `syncOpenModeButtons`），在四处调用：

1. `bootShell` 收尾（`return m` 之前）—— 注意必须晚于函数定义，提前调用会踩 TDZ；
2. `createShellController` 内 `host.render` 注入后 —— 覆盖 PiP 新宿主；
3. `fillStaticPanels` —— 设置面板打开时；
4. `saveSettingsPatch` —— 设置变更时（原有）。

**真机验证**：开启后刷新 → `aria-pressed=true`、`class="tbtn active"`、过滤生效；`openMode` 刷新后标题仍为「后台打开：开（点击切回前台）」；PiP 宿主打开时两枚开关与主宿主一致。双击 / Enter 打开遵循 `openTabMode`（`openLeafById` 内 `configured` 解析，静态契约锁定）。

## 4. 网易云：分享链接解析 + 封面协议（真数据验证）

**真 bug 1**：解析器只认 `outchain/player?type=…`，用户直接粘分享链接（`/playlist?id=…`、`#/playlist?id=…`、`/song?id=…`、`/playlist/<id>`）一律返回 `null` → 页面提示「请先填入 outchain 歌单链接」，整条链路看起来完全不可用。

修复：`parseNeteaseOutchain` 支持上述四种分享形态（hash 路由的查询串在 `#` 内，单独解析），`playlist` → `type=4`、`song` → `type=2`；歌手页、站外链接仍拒绝。

**真 bug 2**：曲目封面来自 `al.picUrl`，接口返回明文协议；扩展页是安全上下文，明文图片被当混合内容拦掉（封面全白）。修复：新增 `normalizeCoverUrl`（协议相对地址补全、明文协议升级、已是安全协议不动），曲目与歌单封面共用。

**真数据验证**（`https://music.163.com/#/playlist?id=971200264`，真实接口返回）：

- 解析：`{ type: "4", id: "971200264", height: "430" }`；
- 队列：名称「先空着」、3 首、歌单封面 `https://p1.music.126.net/…`；
- 首曲：「戏语花（Cover 《寒江雪》郑源）」/ 玄觞 / 257s / 封面已升级为 https / 单曲 outchain 兜底地址；
- 版权：三首 `fee=0 st=0`（免费曲目），我方 `playable=false` 是「不直连音频」的既定口径，播放走单曲 outchain iframe。

## 5. 性能：折叠/展开已局部更新（真机测量）

提示词要求「折叠、展开、定位、切换开关禁止全树重绘」。实测点击窗口行折叠：`#spBody` 直接子节点零替换（`replacedTopLevelNodes: 0`，`sameChildren: true`），只重建该节点的 `.node-children`；PiP 侧同样走 `updateCollapsedNode`。

## 6. 证据汇总

- `npm test`：**536/536 场景 PASS**（528 → 536，新增 `features/59`（PiP 定位 7 场景）、`features/60`（分享链接 + 开关同步 9 场景））。
- `npm run test:e2e`：PASS。
- 门禁：`constraints` / `compliance` / `contrast` / `format:check` 全绿。
- CI：run `46879478721`（提交 `fde228c`）**一次通过**，`test` 与 `e2e` 双 job success。
- 真机：PiP 定位命中最近真实页（页面 B）、开关刷新后状态恢复、折叠零整树重建、网易云真实歌单数据映射正确。

## 7. 未闭环（如实记录）

- 音乐**音频播放**需在真实浏览器里授予 `music.163.com` 可选主机权限（授权弹窗无法在无头环境点击），本轮只验证到「链接解析 + 真实接口数据 + 队列映射 + 封面地址」；听感与切歌体验待人工签核。
- Document PiP 内 `chrome.tabs` 无法被 Playwright 读取，PiP 侧仅能以 DOM 证据签核。
- O3 天气定位、O8 性能长任务采样、O7 全屏卡片占位维持原状。
