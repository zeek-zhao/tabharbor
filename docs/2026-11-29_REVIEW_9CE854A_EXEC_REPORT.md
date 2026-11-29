# 2026-11-29 · 9ce854a 复核 P1/P2 修复执行报告

- 基线提交：`9ce854a`（本轮开工前工作区干净、门禁全绿）
- 分支：`refactor/backup-three-categories`
- 任务来源：`TabHarbor-AI执行提示词-9CE854A复核问题-2026-11-29`
- 结论：阶段 A–E 全部落地；BDD **407/407 PASS**（396 → +11，新增 feature 46）；六项门禁 0 命中；真机 Chromium E2E / 性能视觉补验 / 全量验收三套脚本全绿。

## 一、改动摘要

### 阶段 A · 仓储与数据正确性（P1）

| 项 | 处理 |
| --- | --- |
| A1 `saveSettings` 同 tick 并发覆盖 | 写入基线改为 **pending → cache → storage** 优先级；`saveSettings` / `saveBounds` 的「读基线 + 合并 + 规范化 + 入批」放进串行队列，后一个 patch 必然看到前一个的值；`saveModel` / `saveTrash` 是全量写，保持最后一次生效并补充写前校验 |
| A2 增量刷新残留旧 DOM | 新增内容指纹 `nodeSignature`（`kind/parentId/title/url/tabId/note`）。ID 集合与指纹都一致 → 只刷打开态 class；指纹变化 → 按受影响父级 `renderChildrenInner` **局部重建**（父级迁移时新旧父级都重建）；窗口自身变化或容器无法定位 → 回退整树 |
| A3 写入失败静默丢批次 | `flushBatch` 循环到 pending 为空；`set` 失败时把未落库批次**回写 pending**（不覆盖此后新写入的同名键），记录 `getLastWriteResult()` 并通知 `onWriteError` 订阅方（壳页面 toast「保存失败…请重试」）；`validateBeforeWrite` 在入批前拦截非法数据，`WriteValidationError` 不计入 pending |

> 设计取舍：写失败不向上抛异常，避免 30+ 处 fire-and-forget 调用产生未捕获拒绝；「明确失败结果」由 `getLastWriteResult()` + `onWriteError` 双通道提供，并有 `flushPending()` 显式冲刷入口。指纹刻意不含 `open/collapsed/selectedId`（派生态由 `applyOpenState` 单独刷新），否则打开态变化会误触发 DOM 重建。

### 阶段 B · 快捷键分簿（P1）

- `locate-selected` 默认键 `Alt+Shift+L` → **`Alt+Shift+J`**，解除与 manifest 全局命令 `locate-tab` 的双向重号。
- `toggle-collapse` `Ctrl+E`（Chrome 地址栏搜索保留键）→ **`Alt+Shift+C`**。
- 新增 `GLOBAL_COMMANDS` 注册表（与 manifest 一一对应）+ `findGlobalConflicts()`；录制时命中全局命令直接拒绝并提示「与浏览器全局命令…重号」；`normalizeKeymap` 对存量重号绑定回退新默认，其余自定义绑定原样保留。
- 顺带修掉一个真实缺陷：`matchAction` 未规范化事件串，`Ctrl+C` 的 `e.key` 是小写 `c`，真实浏览器里复制快捷键**匹配不上**。现在先 `normalizeKeyBinding` 再比对。

### 阶段 C · 本地音乐文件选择器（P1）

- 音乐配置卡新增「选择本地音频」按钮 + 隐藏 `input[type=file][accept=audio/*][multiple]`；卡片空状态同样有入口。
- `URL.createObjectURL(file)` 生成**会话**播放地址，存在 `musicSessionUrls`（内存 Map），`pagehide` 时 `revokeObjectURL` 回收。
- 配置只存元数据：`{id,title,artist,source:"file",url:"",fileName,cover,duration}`；`normalizeMusicLocal` 对 `source==="file"` 强制 `url:""`，并拒绝 `file:` / `blob:` / `data:` 与明文 http。
- 刷新后 object URL 失效：曲目行显示「需重新选择」标签，点播放给可读提示而非静默失败。
- 三态文案区分：本地文件「仅本次会话可播放，刷新后需重新选择」/ https 直链「可持久保存」/ 外链 embed「不保证所有曲目可外链」。

### 阶段 D · 主页体验与边界（P2）

| 项 | 处理 |
| --- | --- |
| D1 搜索防抖共享 | 新增 `createSearchDebouncer(run, 120)`（`schedule/flush/cancel` + 序号自增防旧渲染覆盖），主壳、独立窗、PiP 三宿主统一复用；清空输入走 `flush()` 即时恢复原树 |
| D2 右栏重复统计卡 | 删除 `#homeGroupCard`（含 `#homeGroupStats`、`#homeGroupManage` 死绑定与 `.home-group-stat*` 样式）；分类数量改为「常用网址」设置分页的一行摘要 `#sitesGroupSummary`（`共 N 个站点 · 分类 n`），主页分类选择只剩中栏 chip 一处 |
| D3 天气拒绝态 | 新增 `geoPermissionState()`（`navigator.permissions.query`，异常/不可用 → `unknown`）与 `weather.geoPermissionText()` 四态文案；`denied` 给「地址栏站点权限 / 浏览器设置 → 网站设置 → 位置信息」恢复步骤 + 手动城市回退，**不承诺**扩展内重新授权；状态行在进入 `refreshWeather` 时即渲染，不依赖网络返回 |
| D4 便签边界 | 便签区新增「到期高亮，仅在主页打开时可见，不会发送系统通知」；装饰开关文案同步；无 `notifications` 权限、无 `chrome.alarms`、无 `new Notification` |
| D5 公开候选音源 | 新增 `MUSIC_CANDIDATES`（78rpm 公共领域 / netlabels CC / etree 现场 / Radio Browser 目录），每条带**来源 + 许可 + 使用说明**，链接一律 `P + host` 拼接（C12 无字面 URL）；UI 以「名称/来源/许可/说明」卡片呈现，点击只填入目录地址，不猜具体曲目直链 |
| D6 文档口径 | 统一「壳设置四分类（外观/快捷键/备份/复制）」与「主页配置六分页（外观与壁纸/搜索引擎/常用网址/音乐/天气/数据导入导出）」，明确二者不是同一套面板（module-map、user-guide、requirements-status、test-matrix） |

### 阶段 E · 性能复核与清理

- 补测量：50/200/500/1000 四档样本的**选中/折叠/点击/搜索 p50·p95**、`tabs.query` 次数、`storage.set` 次数、favicon 重复引用面。
- 搜索延迟按「防抖窗口 + 真实 render 完成」计时（等 `perfCounters.renders` 递增），不漏掉 120ms 防抖成本。
- 清理：右栏统计卡及其样式/死绑定、`homeGroupManage` 监听、旧 `PLUS` 别名与静态 `KEYS_TABLE` 均已无引用；`bootAlign` 按任务书暂不删除（多窗口链路待真机稳定）。

## 二、文件清单

| 类型 | 文件 | 说明 |
| --- | --- | --- |
| 修改 | `src/core/repository.js` | A1 串行合并 + A3 失败回退/校验/结果上报 + `flushPending` |
| 修改 | `src/core/store.js` | 兼容门面透出 `onWriteError/getLastWriteResult/flushPending/getPendingKeys/WriteValidationError` |
| 修改 | `src/ui/shell.js` | A2 内容指纹与局部重建、写失败 toast、D1 共享防抖（主壳 + PiP）、B1 录制跨簿拦截 |
| 修改 | `src/core/keymap.js` | B1 新默认键、`GLOBAL_COMMANDS`、`findGlobalConflicts`、`normalizeKeymap` 跨簿回退、`matchAction` 规范化修复 |
| 修改 | `src/core/homepage.js` | C 曲目 `source/fileName` 与会话地址边界、D5 `MUSIC_CANDIDATES` |
| 修改 | `src/core/weather.js` | D3 `geoPermissionText` + `GEO_PERMISSION_STATES` |
| 修改 | `src/home/home.js` | C 文件选择流程与会话 URL、D2 摘要、D3 权限状态机、D5 候选卡片 |
| 修改 | `src/home/home.html` / `home.css` | 文件选择器、三态说明、权限状态行、便签边界文案、候选卡片样式、去统计卡 |
| 新增 | `features/46_2026_11_29_review_9ce854a.feature` | 11 个可执行场景 |
| 修改 | `tests/bdd.steps.mjs` | 11 场景步骤（仓储 mock 状态断言、keymap 纯函数、防抖真实计时、导入导出往返） |
| 修改 | `tests/acceptance-audit.mjs` | 新增：15×2 快捷键矩阵 + PiP 浮窗 + 主页消息桥 + 全局命令对账、本地音频、权限四态、增量指纹四例 |
| 修改 | `tests/perf-visual-audit.mjs` | p50/p95 采样、`storage.set`、favicon 去重、搜索含防抖计时 |
| 修改 | `docs/*` | 口径统一（module-map / user-guide / requirements-status / test-matrix） |

## 三、数据与迁移说明

- **新增字段**：`music.local.tracks[].source`（`"file" | "https"`，缺省 `https`）、`fileName`（仅 `file`）。旧配置无这两个字段时按 `https` 处理，`url` 继续走 https 净化，无破坏性迁移。
- **会话地址不落库**：`source==="file"` 的曲目 `url` 强制为空；`blob:`/`file:`/`data:` 一律拒绝。刷新后需重新选择文件（二期若做小文件 data URL 持久化另立方案）。
- **快捷键迁移**：存量 `locate-selected=Alt+Shift+L`（与全局命令重号）在读回时自动回退 `Alt+Shift+J`；`toggle-collapse` 旧值 `Ctrl+E` 不在全局命令表内，属合法自定义，保留不动（仅默认值改为 `Alt+Shift+C`）。
- **导入导出**：`exportJSON` 原样带 `settings`，音乐（含会话元数据）/ 天气 / 便签 / 快捷键随完整快照往返；feature 46 用真实 `exportJSON → importJSON` 验证四类字段无丢失。

## 四、验证结果

- CI：[run 46230803203](https://github.com/zeek-zhao/tabharbor/actions/runs/46230803203) 一次通过（`test` + `e2e` 双 job success，提交 `2292112`）。

### BDD 与门禁

| 项 | 结果 |
| --- | --- |
| `npm test` | **407/407 场景 PASS**（396 → +11），样例 JSON/HTML 校验通过 |
| `npm run constraints` | 9 条规则 0 命中 |
| `npm run compliance` | 139 文件 7 组模式 0 命中 |
| `npm run committer` | 89/100 提交人均为唯一授权邮箱 |
| `npm run contrast` | 全部达标（设计态计算） |
| `npm run format:check` | 全部通过 |

### 真机 Chromium（`npm run test:e2e`）

回归全绿，含设置六分页深链、主页空状态/音乐图标移除/置顶独立行、方向键归属等既有 DOM 契约。

### 性能与视觉补验（`npm run test:perf-visual`）

| 规模 | 整树渲染 | DOM 节点 | 选中 p50/p95 | 折叠 p50/p95 | 点击 p50/p95 | 搜索 p50/p95（含 120ms 防抖） | favicon 图/去重 | tabs.query | longTasks |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 50 | 2.9 ms | 1,330 | 32.2/32.6 | 31.1/32.2 | 32.2/32.4 | 141.5/143.2 | 47 / 5 | 1 | 0 |
| 200 | 7.4 ms | 3,580 | 32.3/32.4 | 38.3/47.4 | 32.0/32.4 | 155.7/165.2 | 190 / 5 | 1 | 0 |
| 500 | 16.5 ms | 8,080 | 32.2/32.5 | 72.2/86.7 | 32.3/32.4 | 189.4/201.2 | 475 / 5 | 1 | 0 |
| 1000 | 29.9 ms | 15,580 | 32.2/32.5 | 140.6/170.2 | 31.9/32.7 | 248.6/281.7 | 950 / 5 | 1 | 0 |

- 选中/点击 ≈32ms 是无头环境双 `requestAnimationFrame` 的**测量下限**，不代表实际延迟；折叠在 1000 标签才显著上升（136→190ms），与整树 DOM 重建量一致。
- 搜索 p50 含 120ms 防抖窗口，扣掉后纯渲染部分约 21/36/69/129ms。
- favicon：950 个 `img.fav` 只指向 5 个 URL，`loading="lazy"` 全部生效，无重复请求面扩张。
- 视觉：宽屏 9 chip 单行 + 置顶独立行 + 6 列网格；窄屏单列回退、chip 仍单行。

### 全量验收（`npm run test:acceptance`）

| 项 | 结果 |
| --- | --- |
| 面板快捷键矩阵 | 侧边栏 **15/15 已触发**、独立窗 **15/15 已触发**（逐条真实按键 + 状态签名比对） |
| PiP | `documentPictureInPicture` 可用，浮窗真实打开并渲染树，浮窗内 `↓` 选中生效 |
| 主页宿主 | `←` 触发 `tabharbor:open-side-panel` 消息桥；树动作在主页无绑定（设计口径） |
| 跨簿对账 | 面板 15 键 vs 全局 4 键，重号 0，注册表与 manifest 漂移 0 |
| 本地音频 | 曲目入库 `source=file` / `url=""`，播放源 `blob:`，刷新后「需重新选择」 |
| 天气权限四态 | `granted/denied/prompt/unknown` 文案与 `data-state` 全部正确，denied 含恢复步骤与手动城市 |
| 增量指纹 | 标题 / URL / 父级 / tabId 四类变化 DOM 全部同步，`renders` 增量均为 **0**（证明走局部重建，未整树重渲） |

## 五、真机待验证风险

1. 浏览器全局命令（`Alt+Shift+B/W/L/E`）与面板动作在**真实系统快捷键**下的抢占关系：本轮只做到静态零重号 + 录制拦截，实际按键仍受浏览器与系统级快捷键影响。
2. `sidePanel.open()` 必须由用户手势同步调用；本轮验证了消息桥与 API 存在，未验证真实侧边栏弹出。
3. 本地音频的**真实解码播放**（headless 无音频设备）：只验证了 `blob:` 地址进入 `<audio>`，未验证出声、进度与时长。
4. 第三方外链 iframe 的 CSP / X-Frame-Options / 自动播放策略取决于外部站点，本轮只验证扩展侧属性与兜底入口。
5. 远程壁纸真实超时回退（本轮用不可达地址验证回退路径）。
6. Gist 真实备份演练需专用 Token 与账号；`alarms` 定时备份在 SW 重启后的行为未覆盖。
7. 1000 标签折叠 p95 ≈170ms 属可感知卡顿；按任务书本轮**不预先重写渲染架构**，待真机样本证明确有必要再评估虚拟化。
