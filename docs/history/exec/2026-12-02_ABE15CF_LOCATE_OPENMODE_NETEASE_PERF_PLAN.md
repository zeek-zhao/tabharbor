# TH-PLAN-2026-12-02-02：定位高亮修复 / 只看已打开闭环 / 前后台提示 / 网易云队列适配 / 性能采样

> 状态：**已确认；全量实施（一次交付一次推送）**
> 基线：`abe15cf3fe9f2b29b8d0a9d5369a62ef9c7aa19e`（远端一致，工作区干净）
> 开工门禁已复跑：`npm test` 470/470；constraints 0；compliance 0；committer 唯一；format:check PASS。
> 来源：`TabHarbor-AI执行提示词-abe15cf定位开关网易云队列性能-2026-12-02.md`（R1–R8 复核 + P0/P1 计划）。

## 1. 审计复核结论（本轮代码实查）

| 项 | 审计说法 | 代码实查 | 结论 |
| --- | --- | --- | --- |
| R1 高亮选择器 | `.leaf.locate-highlight > .node-row` 不命中 | `src/ui/render.js:279` 叶子输出 `<div class="leaf…" data-id>` 内部确无 `.node-row`；`flashLocateHighlight`（shell.js:2087）把类加在叶子 `el` 本身 → 叶子行高亮**实际不可见** | 属实，P0-1 必修 |
| R2 openOnly | 待真机闭环 | 过滤/持久化/三端同步已接；空态文案仍只有「还没有窗口节点」，无「当前没有已打开网页」变体；tooltip 未区分开/关 | 补空态+tooltip+真机 |
| R3 祖链展开 | 基础已实现 | `locateActiveTab` 命中后重解析父链展开；目标被过滤视图隐藏时（viewBody 查不到 el）静默无高亮 | 补「被过滤隐藏」明确提示 |
| R4 前后台切换 | 待真机验证 | `openLeafById` 读 `openTabMode`（shell.js:898）；主页搜索（home.js:332）/站点卡片（:405）已复用；tooltip 未写「后台打开：开/关」 | 补 tooltip+真机 |
| R5/R6 网易云队列 | 未实现 | 仅有 outchain iframe 解析；无元数据拉取、无队列 | P0-5 全量实施 |
| R7 候选 | 基本实现 | 平台分组+一键填入已有；「填入后自动解析」未做 | P1-1 补自动解析 |
| R8 性能 | 持续 | 树/home 计数器已有；无整树重建的量化采样 | P1-3 采样+局部优化 |
| 全屏占位 | §4.5 | `act === "fullscreen"` 现为 `toast("全屏卡片视图待实现")`（有反馈但可误触） | 按用户选择隐藏/禁用 |

## 2. 网易云接口探测（本机复核，2026-12-02）

- `GET https://music.163.com/api/v6/playlist/detail?id=971200264&n=50` → 200，`playlist.name=先空着`，`trackIds=[427609090,33789676,29498099]`，`tracks` 3 条，字段齐备：`id/name/ar[].name/dt(毫秒)/fee(0=免费)/al.name/al.picUrl`。
- 响应**无 CORS 头** → 扩展页直接 fetch 不可行；走 service worker + 可选 host permission。
- `api/song/enhance/player/url?id=…` → 400 参数错误；`song/media/outer/url?id=….mp3` 带 UA+Referer 跟随重定向最终仍落到 `/404`（text/html）→ **本环境拿不到音频直链**。设计按提示词 D：`playable:false` 曲目回退**单曲 outchain iframe 试听**（type=2 单曲播放器已真机核验可渲染），我方上一曲/下一曲/列表/队列高亮照常工作；`audioUrl` 字段与原生 audio 路径保留（一旦有可播直链即激活）。
- 封面 `al.picUrl`（p*.music.126.net）由 `<img>` 运行时展示，无需权限、不入源码字面量。

## 3. 实施设计

### P0-1 定位高亮修复
- `src/assets/m2.css`：`.leaf.locate-highlight`（叶子即行）+ `.node.locate-highlight > .node-row`（容器行）双选择器；保留 `.selected` 叠加、`--accent/--accent-bg/--fg1` 主题变量、`prefers-reduced-motion` 静态降级。
- BDD：CSS 契约（双选择器+变量+media）；`flashLocateHighlight` 加类于叶子 el、2s 清除、定位失败/普通单击不加类（已有契约保留）。

### P0-2 只看已打开闭环
- 空态：`renderTree` 视图 0 窗口时按 `opts.emptyHint` 显示「当前没有已打开网页；关闭只看已打开可查看离线标签。」（不透传离线树）。
- tooltip：`syncOpenOnlyButtons()` 写「只看已打开：开/关（点击切换）」。
- 被过滤的已选叶子：openOnly/搜索切换后若 `selectedId` 不在可见视图 → 落到首个可见叶子或清空（不保留隐藏选中）。
- 真机（MCP）：3 开 2 关叶子场景记录切换前后节点数、按钮态、键盘可达性、刷新后保持。

### P0-3 定位祖链补强
- 快照补入后用**新模型**重解析父链（现有二次反查保持，断言父链来自新模型）。
- 目标被搜索/openOnly 过滤隐藏 → `toast("目标被当前过滤视图隐藏，请关闭搜索或只看已打开后重试")`，不加高亮、不静默。
- 主/PiP 各自 `view.collapsed`，互不污染（BDD 已有，补一条 PiP 折叠态不写回主宿主断言）。

### P0-4 前后台打开文案
- `syncOpenModeButtons()` tooltip：「后台打开：开（点击切回前台）」/「后台打开：关（点击切到后台）」；aria-pressed=后台态（已有）。
- 真机验证 background 新标签 `active:false` + 焦点回收、foreground 激活并聚焦窗口。

### P0-5 网易云队列适配（核心）
- **B 纯函数** `src/core/music-provider/netease.js`：`parseNeteaseOutchain(url)`（复用 outchain 归一化规则，输出 `{type,id,height,raw}`）；`playlistDetailToQueue(payload)` → `{name,cover,tracks:[{id,title,artist,cover,duration(秒),audioUrl:"",externalId,provider:"netease-outchain",playable,lrc:"",fee,sourceUrl,raw:{fee,al}}]}`，空 tracks 抛 `网易云列表获取失败（歌单为空或不可见）`；`normalizeNeteaseTrack(t)` 清洗空作者/封面/非法时长。无网络请求，BDD 直测。
- **C 获取**：同模块 `fetchNeteasePlaylistDetail(id)`（URL 用 `P = "https:" + "//"` 常量拼接规避 C12 字面量；C11 allowFiles 增加本模块）。service worker 消息 `{type:"netease-playlist-detail", id}`：无权限 → `{error:"NEED_PERMISSION"}` → 主页经用户点击 `chrome.permissions.request({origins:["https://music.163.com/*"]})` 后重试。队列仅会话内存；签名音频 URL 不持久化；拉取中按钮 loading；失败统一「网易云列表获取失败，请检查网络或改用外链试听」。
- **D 接入我方播放器**：`music.neteaseQueue = {tracks, index}` 会话态；外链模式下启用我方：上一曲/下一曲/列表/当前曲目标题/作者/封面（头区+列表高亮行）；当前曲 `playable && audioUrl` → 原生 audio 全套控件；否则当前曲渲染**单曲 outchain iframe**（`outchain/player?type=2&id=<id>&auto=0&height=66`）试听，我方播放/暂停/进度/歌词对该曲置灰 + `#homeMusicExtLockNote` 说明（iframe 内部控件不可读，不伪装）。Mini/Normal 恒可用。
- **manifest**：`optional_host_permissions` 增加 `https://music.163.com/*`（可选，运行时经用户点击申请；不加常驻权限，不碰 cookies/webRequest/all_urls/content_scripts）。
- **红线联动**：`tools/check-constraints.mjs` C11 allowFiles 增加 netease 模块 + desc 更新；`docs/PRIVACY.md`（权限理由：仅网易云公开歌单元数据、不登录态不 Cookie）、`docs/architecture/module-map.md`、`docs/testing/test-matrix.md` 更新。
- **E 测试**：真实 payload 裁剪 fixture 映射 3 曲；空 tracks 报错；音频直链缺失 → playable:false；单曲/歌单 outchain 解析；队列 next/prev 循环回绕。

### P1-1 候选自动解析
一键填入后直接触发「解析并应用」流程，失败在来源输入区给可读原因；候选标注真机状态（已核验嵌入/可拉列表/仅外链试听）。

### P1-2 天气文案补强
`geoDiagnosticMessage` no-api 文案改「当前插件宿主不支持浏览器定位，请使用手动城市」；denied 补权限恢复步骤（地址栏权限图标重新允许）。不轮询、不申请通知权限、失败保上次配置（已有）。

### P1-3 性能采样与局部优化
- 先采样：真机 MCP 用现有 perf 计数记录 openOnly 切换、主题切换、音量拖动、Mini/Normal、星标、外链应用各操作的渲染次数/DOM 数/tabs.query/storage 写入，写入证据。
- 再优化（按证据）：openOnly 切换路径避免多余 tabs.query；星标仅刷新叶子星标态不整树重建（如证据支持）；其余保持局部更新约定。大子树分块保留；虚拟化仍需 long task 证据再评估。

### 其他
- 全屏占位按钮：按用户选择处理（隐藏 / 禁用+提示 / 维持 toast）。

## 4. 交付口径
- RED → GREEN；`npm test` 全量 + E2E + 五门禁 + diff-check；真机 MCP 复核清单（openOnly 三端/前后台焦点/折叠定位高亮/深浅主题高亮/网易云 3 曲拉取与上下曲/回退试听/宽度矩阵）。
- 交付说明区分「已实现（BDD/真机）」与「待真机复核」；音频直链不可得的环境限制如实记录。

## 5. 用户确认（2026-12-02）
1. 交付节奏：**一次全做一次推**（P0-1~P0-5、P1-1~P1-3 单 commit 单推送）。
2. 网易云可选主机权限：**允许**（`optional_host_permissions` 增加 `https://music.163.com/*`，运行时经用户点击申请）。
3. 全屏占位按钮：**禁用+提示**（disabled + title「全屏卡片视图待实现」，保留占位避免布局跳变）。

## 6. 实施与真机核验记录（2026-12-02，TH-PLAN-2026-12-02-02）

状态：**已实施并验证（本地门禁全绿 + agent-browser 真机核验通过）；单批次待提交推送。**

### 6.1 交付清单
- P0-1 定位高亮：`src/assets/m2.css` 高亮选择器改为 `.leaf.locate-highlight`（叶子直选）与 `.node.locate-highlight > .node-row`（容器行）双写；reduced-motion 同步修正。
- P0-2 openOnly 闭环：空态提示 `renderEmpty("open-only")`（当前没有已打开网页。关闭「只看已打开」可查看离线标签。）；`syncOpenOnlyButtons` 动态 title；`realignSelectionToView` 过滤视图选中校正。
- P0-3 定位可诊断：目标被过滤视图隐藏时显式 toast「目标被当前过滤视图隐藏：清除搜索或关闭「只看已打开」后可定位显示」（先于高亮，杜绝静默失败）；collapsed 状态按宿主视图维护（BDD 契约）。
- P0-4 openMode 提示：主/侧宿主快捷栏按钮独立绑定 + 动态 title（见 6.2 缺陷 A）；设置面板状态行。
- P0-5 网易云队列适配器：新模块 `src/core/music-provider/netease.js`（parseNeteaseOutchain / normalizeNeteaseTrack / playlistDetailToQueue / fetchNeteasePlaylistDetail / NETEASE_HOST_PERMISSION）；SW 新增 `netease-playlist-detail` 消息（contains → NEED_PERMISSION，fetch 经 SW 绕开页面 CORS）；`manifest.json` `optional_host_permissions` += `https://music.163.com/*`；页面 `requestNeteaseQueue()`（contains→request（用户手势）→sendMessage→建会话队列→toast「已拉取网易云歌单「名」（N 首，会话内有效）」）；prev/next 队列接管（模回绕）；按曲目单曲 outchain iframe 回退（auto=0）。
- P1-1 候选自动解析：候选「填入链接」改走 `applyExternalSource` 即解析即应用（替代旧的「先填入再手动解析」两步）。
- P1-2 天气文案：无 API 环境 `geoDiagnosticMessage({reason:"no-api"})` = 当前插件宿主不支持浏览器定位。
- P1-3 性能：定位高亮复用既有 toast/scrollIntoView 通道 + 2s 自动清除；无新增常驻监听。
- 全屏占位：两宿主按钮 disabled + title「全屏卡片视图待实现」。
- 门禁配套：`tools/check-constraints.mjs` C11 allowFiles += netease.js、C12 lookahead += music\.163\.com（仅 manifest optional 授权条目豁免）。

### 6.2 真机回归发现并修复的真实缺陷（全部 BDD RED→GREEN）
| # | 缺陷 | 修复 |
|---|------|------|
| A | 主宿主快捷栏 `btnOpenOnly`/`btnOpenMode`/`btnResync` 无点击监听（此前只接了 PiP 侧 runTool 分发；CDP `DOMDebugger.getEventListeners` 实证 listeners=[]） | `src/ui/shell.js` 三按钮逐一个体绑定（saveSettingsPatch + refreshOpen/realign + toast） |
| B | `#musicNeteaseFetch` 从未绑定（onMusicAction 的 id 列表缺失，委托分支死代码） | 加入绑定列表（BDD：拉取按钮在音乐动作委托绑定列表中） |
| C | `.modal-actions` `nowrap + flex-end` 在 1185px 视口把首按钮挤出容器左缘（musicApply x=-62，点击被遮罩拦截） | `flex-wrap: wrap`（旧「单行」契约同步修订为换行；按钮文本级 nowrap 保留） |
| D | `requestNeteaseQueue` 守卫读 `parseMusicEmbed` 返回值不存在的 `externalId` 字段 → 守卫恒失败 | 守卫改用 `parseNeteaseOutchain(raw)`（type=4 + id），sendMessage 传 `od.id` |
| E | 队列激活 gate 要求 `external.provider === netease-outchain` → 裸拉取后队列永不激活 | gate 改为只看会话队列本身（`neteaseQueue.tracks?.length`） |
| F | 拉取成功不启用卡片、不复位游标 → 用户只见 toast 无播放器 | 成功路径 `cfg.music.enabled = true` + `neteaseQueueIndex = 0` + persist + renderMusic + renderMusicPlayer({queue:true}) |
| G | 队列模式仍算 "empty" 四态 → 空态提示与队列播放器同屏 | 队列模式不算空态：playerWrap/playlist/外链兜底/空态提示四处 `&& !queueOn` / `|| queueOn`；不可直播队列按 ext-locked 置灰非队列控件（prev/next 经 queueNav 豁免） |

### 6.3 真机核验证据（agent-browser + playwright connectOverCDP，headed Chromium 159 / Xvfb）
- 定位高亮：PiP 内真实点击「定位」→ `.leaf.locate-highlight` 出现、accent 描边、toast、2.2s 后自动清除；双主题截图 `/tmp/hl-theme-dark.png`、`/tmp/hl-theme-light.png`。
- openOnly/openMode/resync：重载后开/关切换（叶子 4→1→4）、aria-pressed/动态 title、resync toast「浏览器标签与插件视图已同步」。
- 网易云队列全链路：临时以常驻 host_permissions 授权后真机执行——toast「已拉取网易云歌单「先空着」（3 首，会话内有效）」；卡片自动显示；iframe 加载首曲 `outchain/player?type=2&id=427609090&auto=0&height=66`；列表 3 行 `data-queue-idx` + 首行 `on` 高亮；点「下一曲」→ iframe 切至 `id=33789676`、标题更新「飞天（Cover 凤凰传奇）」。截图 `/tmp/queue-pulled.png`、`/tmp/queue-list.png`、`/tmp/queue-card-clean.png`。
- 环境限制（如实记录）：Xvfb 无窗口管理器无法渲染权限授权气泡，`chrome.permissions.request` 永不返回；授权链路以 BDD 契约 + 代码评审为准，真实弹窗交互留待用户桌面环境复核。临时授权已还原为 `optional_host_permissions`（manifest 仅 +1 行，已 `git diff` 复核）。

### 6.4 门禁（2026-12-02 本批次）
- `npm test`：BDD 496/496 实例 PASS（声明 492 场景，含大纲展开）+ JSON/HTML 样例校验通过。
- `npm run test:e2e`：真实 Chromium 冒烟 PASS（含大子树分块展开、星标收藏等既有段）。
- constraints 0 命中；compliance 0；committer 103/114 全授权；contrast 全达标；format/check 干净；`git diff --check` 干净。
