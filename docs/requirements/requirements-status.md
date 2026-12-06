# TabHarbor 功能状态台账（requirements-status）

> 重建于 2026-11-24（v0.3.0 发布态）。每条功能可追溯到：**需求口径 → 源码模块 → BDD 场景 → E2E/手工验收 → 状态 → 已知限制**。
> 本台账是唯一需求状态源；原型 `prototypes/tabharbor.html` 与 `docs/history/` 仅为历史追溯，与当前口径冲突时以本台账和代码为准。

## 状态枚举

| 状态 | 含义 |
| --- | --- |
| 已实现 | 代码已落库，对应 BDD/静态契约通过；不等于真实浏览器 E2E 已验证 |
| 已验证 | 本地门禁 + 真实浏览器 E2E 通过，有证据可追溯 |
| 部分实现 | 主流程可用，存在明确已知限制 |
| 待实现 | 未交付；写明原因或依赖 |
| 已废弃 | 旧需求被用户口径或红线规则推翻；仅保留历史记录 |

## 1. 数据模型与树结构

| ID | 功能 | 源码 | 验收标准 | 状态 | 测试 | 限制 |
| --- | --- | --- | --- | --- | --- | --- |
| F-01 | 三层树模型（窗口→分组可嵌套→标签） | `src/core/model.js` | 哈希 ID、父链闭合、后代有序 | 已验证 | 01_model（27 场景） | — |
| F-02 | 类型判定与数组归属 | `src/core/levels.js` | kind 与数组一致、互转规则、拒绝原因 | 已验证 | 01/12/13 feature；E2E F4 | — |
| F-03 | 树结构不变式与自动修复 | `src/core/invariants.js` | 根必须 Window、父 ID 存在、脏节点修复 | 已验证 | 12_invariants（13 场景） | — |
| F-04 | 拖拽整理（标签/组/窗全层级、防环） | `model.js` + `render.js` | 事务性：真实移动失败整体回滚 | 已验证 | 01 拖拽场景；E2E 10 真实鼠标拖拽 | — |
| F-05 | 窗口→窗口降级为子组（无合并） | `model.js` 互转 | 归属/kind/位次/子树完整 | 已验证 | 13_window_lifecycle；E2E N1 四次互转 | **「窗口合并」已废弃** |
| F-06 | 持久化（模型/设置/回收站） | `src/core/store.js` | 分键存储、实时广播 | 已验证 | 03_storage；E2E 2 | — |

## 2. 打开 / 关闭 / 浏览器同步

| ID | 功能 | 源码 | 验收标准 | 状态 | 测试 | 限制 |
| --- | --- | --- | --- | --- | --- | --- |
| F-10 | 双击打开 / 存活命中只聚焦 | `tabs-op.js` `openTab` | tabId 精确命中不重复开 | 已验证 | 07_ops；E2E D3 | — |
| F-11 | **相邻插入**：新标签插到激活网页右侧，模型树新叶子跟随激活锚点 | `tabs-op.js` `queryInsertAnchor` + `model.js` `insertTabAfter` + `shell.js` | 浏览器 index=锚点+1 且 openerTabId；模型新叶子插到同父锚点之后；无锚点/跨父兜底末尾 | 已验证 | 19_adjacent_insert（6 场景）+ 20_leaf_order_pending_url；E2E P0-1（浏览器+模型树位次） | 新建窗口/游离标签不指定索引；锚点不同父时保持当前容器父级 |
| F-12 | 批量打开：分桶各窗口、锚点右侧连续递增 | `tabs-op.js` `openAll` | 顺序与模型叶子一致；存活跳过不占游标 | 已验证 | 07_ops + 19 feature | 批量不聚焦（不打断用户） |
| F-13 | 关闭叶子：只按 tabId 精确关一个 | `tabs-op.js` `closeLeaf` | 同 URL 多开不误关 | 已验证 | 07_ops；E2E D8 | — |
| F-14 | 关闭节点子树 + 成功后清理绑定 | `tabs-op.js` `closeNode` | 关闭成功清 `open/tabId`；失败跳过不误清 | 已验证 | 11_trash 关闭链路场景 | — |
| F-15 | 启动归类 / 窗口配对 / 打开态派生 | `src/core/align.js` | tabId-only，无 URL 兜底；快照以 `url || pendingUrl` 补入待导航标签；pendingUrl 不点亮 | 已验证 | 05_align（15 场景）+ 18/20 feature | 打开态是派生态不入库 |
| F-16 | 加载期刷新（loading/complete/url） | `shell.js` onUpdated | 加载中与完成态均保持高亮 | 已验证 | 18_merge_audit 静态契约 | 真机 pendingUrl 瞬态难伪造，由 BDD 覆盖 |

## 3. 回收站（2026-11-24 口径反转）

| ID | 功能 | 源码 | 验收标准 | 状态 | 测试 | 限制 |
| --- | --- | --- | --- | --- | --- | --- |
| F-20 | **删除入回收站同步关闭网页** | `shell.js` `removeToTrash` + `tabs-op.js` | 叶子先 `closeLeaf`；容器 `closeNode` 关子树；关闭抛错不入回收站并提示；标签已不存在照常入站 | 已验证 | 11_trash（14 场景，含反转场景） | 取代旧 FR-018「浏览器标签不动」 |
| F-21 | 回收站条目清洗活绑定 | `src/core/trash-op.js` `trashNode` | payload/desc 清 tabId/open/windowId，保留模型数据 | 已验证 | 11_trash「不携带浏览器绑定」 | 恢复后为离线整理数据，不绑回已关标签 |
| F-22 | 恢复回原父原位 / 兜底父 | `trash-op.js` `restoreEntry` | 原父在回原位；否则首个可用分组/新建默认 | 已验证 | 11_trash；E2E 12 | 恢复不自动重开网页（用户双击/Enter 打开） |
| F-23 | 彻底删除 | `trash-op.js` `purgeEntry` | 条目移除不可恢复 | 已验证 | 11_trash；E2E 12 | — |

## 4. 菜单与行内交互（2026-11-24 定稿；2026-11-30 右键收敛增量）

| ID | 功能 | 源码 | 验收标准 | 状态 | 测试 | 限制 |
| --- | --- | --- | --- | --- | --- | --- |
| F-30 | 容器右键菜单移除 | `src/ui/menu.js`、`src/ui/shell.js` | 窗口/分组不显示自定义右键菜单；叶子右键仍阻止浏览器原生菜单 | 已验证 | 08_menu；02_shell；E2E PiP 同源检查 | 容器操作由行内按钮提供 |
| F-31 | 容器行内动作 | `src/ui/render.js`、`src/ui/shell.js` | 添加标签→添加分组→打开后代→关闭已开后代→复制→重命名→删除；空操作禁用，按钮具备 aria-label 与防冒泡 | 已验证 | 08_menu；E2E 主壳/PiP 树交互 | 删除复用回收站；整组开/关复用 tabs-op |
| F-33 | 回收站清空入口 | `src/sidebar/sidebar.html`、`src/window/window.html`、`src/ui/shell.js` | 清空按钮位于弹窗 header 左侧，保留空态禁用、二次确认、3 秒复位 | 已验证 | 45_2026_11_29_trash_keymap_repository；E2E 两步确认/空态 | sidebar/window 共用行为控制器 |
| F-34 | 主页原生音乐播放器视图 | `src/home/home.html`、`src/home/home.js`、`src/home/home.css`、`src/core/homepage.js` | 支持 Mini/Normal、列表显隐、歌词区域；结构化曲目新增/编辑含来源、许可、歌词/封面/时长；本地分类目录、嵌入与 HTTPS 流 | BDD 已验证 | 33_external_music 源码/结构契约；BDD runner 大纲覆盖 provider 类型；本轮 E2E 未逐项覆盖音乐编辑/播放 | 分类只验证 URL 类型，不代表第三方真实播放；无逐条核验曲目许可/直链，不预置外部曲目；Jamendo API 未接入 |
| F-32 | 状态图标 | `render.js` | favicon 高亮/灰度表达打开态，无独立圆点 | 已验证 | 06_visual；E2E N3 | **独立状态圆点已废弃** |

### 2026-11-30 执行记录：右键收敛、回收站入口与主页音乐视图

- 右键菜单与容器行内动作按 F-30/F-31 更新；主壳与 PiP 共用动作分派，窗口/分组自定义右键菜单不再渲染。
- 清空回收站按钮移到 sidebar/window 弹窗 header 左侧；原有空态禁用、两步确认、3 秒超时复位逻辑未改。
- 主页播放器继续使用原生 `<audio>`；新增 Mini/Normal、列表显隐、歌词展示位及可选曲目来源/许可元数据。没有确认可直接分发的曲目直链与许可，故未添加内置音频。
- 验收证据：`npm test` 409/409 + 样例校验通过；`npm run test:e2e` 真实 Chromium 全部场景通过；约束、合规、对比度、格式门禁通过。详细记录见计划 `/docs/history/exec/2026-11-30_RIGHTCLICK_TRASH_APLAYER_PLAN.md`。

### 2026-11-30 增量执行记录：天气定位、音乐分类与主页局部渲染

- 天气定位错误码、系统/浏览器恢复指引、低精度单次请求选项及按钮忙碌/重试状态由 BDD 静态契约覆盖；真实系统定位服务与浏览器权限切换未手工验收。
- 音乐新增/编辑改用结构化字段；本地分类区分目录、嵌入、HTTPS 流和无效链接。分类不证明第三方可播放，Jamendo API 未接入，不预置未核验音源。
- 主页保存可按 engines/sites/wallpaper/music 目标分区渲染；播放器控件刷新与队列/曲目列表刷新拆分。当前性能计数器有源码级 BDD 回归，不代表运行时 DOM 节点/耗时已测量。
- 本轮自动化证据见 `docs/history/exec/2026-11-30_WEATHER_MUSIC_PERF_PLAN.md` 和测试矩阵；E2E 未逐项覆盖新增音乐编辑、真实系统定位及第三方播放。

### 2026-11-30 增量执行记录：关闭按钮显隐、折叠计数及媒体诊断

- 容器关闭动作：opened 后代为 0 时不渲染 `close-all` 按钮；至少一个后代打开时在窗口/祖先分组显示。BDD runtime 构造嵌套树校验计数与输出，覆盖局部子树渲染。
- 折叠优化：整树渲染从逐容器重复扫描重叠后代改为单次后序聚合 opened/closed 计数；保留原目标子树局部 DOM 更新。
- HeadlessChrome 159 本机合成基准（每档 10 次切换、5 collapse + 5 expand、窗口为目标、click→2 rAF）：`perf_t*` 精确断言 100/500/1000 个合成叶子；每档保留 1 个真实环境背景叶子，总叶子 101/501/1001。2026-12-01 批次追加 PiP 置顶浮窗宿主基准（PiP 折叠绑定行首三角图标，与主壳整行点击契约不同）。主壳整树渲染 2.6/11.6/20.4ms，DOM 1910/7910/15410；主壳展开 p50/p95 32.6/32.7、40.9/47.5、64.3/79.5ms，收起 31.3/31.8、22.9/32.4、29.0/31.3ms；PiP 展开 32.3/32.6、43.4/106.0、83.6/95.4ms，收起 30.8/31.5、23.0/35.3、27.2/102.4ms。`after.leaves` 为合成+环境总数，字段另列 `syntheticLeaves`、`ambientLeaves`、`totalLeaves`。批次间波动明显（历史批次 1000 档主壳展开 p95 曾测得 186.8ms），按区间表述；大树展开仍受同步子树 HTML/DOM 构建限制，优化取舍见 `docs/history/exec/2026-12-01_EXPAND_PERF_PLAN.md`。
- 本地原生媒体 `error` 提示区分网络、解码/格式、来源/服务器限制、取消；`play()` 的 NotAllowedError 单独提示浏览器播放策略。外部音源播放验证：MDN MP3（CC0）已真机实播（见下节）；其余外部音源未验证。
- 用户提及的“播放器展开后链接无法使用”路径尚未按具体操作复现。真实 Chromium E2E 使用请求拦截，校验 SoundCloud source/embed/fallback 与一条本地曲目 URL 在 Mini/Normal、列表/歌词显隐及重载后保持一致；第三方 iframe 被拦截，未验证实际嵌入/播放。MDN MP3 候选（https://github.com/mdn/learning-area/raw/refs/heads/main/html/multimedia-and-embedding/tasks/audio-video/audio.mp3）2026-12-01 核验：HTTP 200、`audio/mpeg`、1831788 字节（约 1.75MB）、`accept-ranges: bytes`；素材随 `mdn/learning-area` 仓库 LICENSE（CC0 1.0 Universal）发布。**2026-12-01 真机实播验证通过**（见下节），此前“仍未实播”的表述已过时；SoundCloud 等嵌入播放仍未验证。

### 2026-12-01 增量执行记录：真机浏览器实测与播放器四缺陷修复

- 按用户要求以真实 headed Chromium（Xvfb + agent-browser CDP）加载 `src/` 扩展实测主页播放器，发现并修复四个真实缺陷（均为先写 BDD RED、修复后 GREEN；`features/33_external_music.feature` +4 场景，`tests/bdd.steps.mjs` +4 步）：
  1. **设置开关死代码**：`onMusicAction` 开头 `closest("button")` 拦截一切非按钮事件，`#musicEnabled`（显示音乐卡片）分支永不可达，点击不持久化；修复为同时识别复选框。
  2. **首曲目空状态卡死**：`saveMusicTrackForm` 保存后未调 `renderMusic()`，卡片显隐块不切换，添加首条曲目后播放器停留在空状态；修复为保存后整卡渲染。
  3. **切歌标题陈旧**：`musicPlayAt` 及失败路径裸调 `renderMusicPlayer()`（queue=false），标题/封面停留在「未选择曲目」；修复为 `renderMusicPlayer({ queue: true })`（列表 DOM 不重建）。
  4. **重载后播放空放**：启动时从 `curTrackId` 恢复 `musicIndex` 但 audio 无源，播放按钮旧条件 `!audio.src && musicIndex < 0` 不成立 → 裸 `audio.play()` 无源播放：图标 ⏸、时间恒停 00:00；修复为无源一律走 `musicPlayAt(musicIndex < 0 ? 0 : musicIndex)` 补设音频源。
- 真机验证（headed Chromium 159，扩展 ID `lkmbgmaajmdgchojgcalnoaeghphlial`）：MDN MP3 实播确认（`#homeMusicCur` 多轮推进 00:22→00:24、00:02→00:04、00:04→00:07、00:17→00:19，`#homeMusicDur` 01:37）；Mini/Normal/列表/歌词切换播放不中断；坏直链点击出现可读错误提示（「链接不是浏览器支持的音频直链…」）；曲目删除两步确认正常；重载后曲目与当前曲目定位持久化；控制台无错误。修复后全量 `npm test` 430/430、E2E PASS、六项门禁通过。
- 测试用曲目数据仅存在于临时测试 profile（/tmp），未入库、不预置；过程与证据记录见 `docs/history/exec/2026-12-01_REALDEVICE_MUSIC_PLAN.md`。

### 2026-12-01 增量执行记录：大子树分块展开（方案 A）

- 用户确认实施阈值分块渐进渲染（`docs/history/exec/2026-12-01_EXPAND_PERF_PLAN.md` TH-PLAN-2026-12-01-01 §3.1）：展开目标子树叶子 > 300 时首帧仅写直属层（≤150 片），深层后代按 rAF 分块填充；完成契约 = 子树叶子全部入 DOM；取消契约 = 目标容器 `dataset.foldGen` 代号失配或元素断连。≤ 300 保持同步整写；拖拽悬停展开保持同步整写（拖拽需要即时完整落点）。实现于 `src/ui/render.js`（`subtreeLeafCount/renderChildrenLevel/renderTabsSlice`）+ `src/ui/shell.js`（`updateCollapsedNode` 分块分支）。
- 2026-12-01 同批基准（HeadlessChrome 159/Linux x86_64，每档 5 collapse + 5 expand，含 1 个环境背景叶子）：主壳 1000 档展开首帧 p50/p95 34.4/34.9ms、完成 192.9/203ms（实施前整段展开 p50 区间 64.3–164.4ms）；500 档首帧 33.7/34.1、完成 189.1/195.5；100 档不变（同步路径）。PiP 1000 档首帧 34.8/43.2、完成 174.4/224.8。首帧与子树规模解耦，单帧不再长阻塞；headless 小样本按区间表述，不等同真实设备手感。
- 验证：BDD `47_2026_12_01_expand_chunk` 3 场景 PASS（全量 426/426 场景实例）；E2E 新增 400 叶分块段（完成契约/中途折叠取消/兄弟窗口身份）真实 Chromium PASS。已知取舍：分块期间打开态图标按块内快照；存储同步触发的整树刷新覆盖在途块。真实设备复测手感仍待用户确认。

## 5. 设置 / 备份 / 导入导出 / 主页

| ID | 功能 | 源码 | 验收标准 | 状态 | 测试 | 限制 |
| --- | --- | --- | --- | --- | --- | --- |
| F-40 | 壳设置分类（外观/快捷键/备份/复制，2026-11-29 由三分类扩为四分类） | `shell.js` 设置弹窗 | 单击行即时保存并广播所有宿主 | 已验证 | 02_shell（25 场景）；E2E 4 | — |
| F-41 | 本地文件备份（明文/加密可选） | `import-export.js` `exportLocalSnapshot` + `crypto.js` | 默认明文 .json / 可选加密 .tbh；密码不落盘；**明文只下载不写扩展历史**；加密快照最多 20、条目区分明文/加密；恢复四类失败提示 | 已实现 | 09/16/21 feature；真机 E2E | 明文含敏感信息，UI 已明示；真实文件选择器待复核 |
| F-42 | GitHub Gist 加密备份与恢复 | `import-export.js` `backupToGist`/`restoreFromGist` + `service-worker.js` | 私有 Gist POST/PATCH；密码 = `GET /user` 的 login（不落盘）；GET Gist + `owner.login` 解密恢复；旧 Gist 手动密码兜底；定时 alarm 用 Token 取 login 无人值守备份 | 已实现 | 09/16/21 feature（mock）；真机 E2E | **真实线上 Token 演练待完成；login 非强密码（UI 已明示）** |
| F-43 | JSON/HTML/LinkMap 导入导出 + 完整快照分类 | `import-export.js` `isFullSnapshot`/`sniffImport` + `shell.js` | 完整快照 JSON 走二次确认全量覆盖（树/回收站/设置/主页配置）；HTML/LinkMap/纯书签树 JSON 合并为「导入书签」窗口不覆盖；主页配置只覆盖主页；嗅探按内容、非法拒绝 | 已实现 | 09 + 22 feature；真机 E2E | — |
| F-44 | 内部主页（9 引擎 / 17 站点 / 壁纸） | `homepage.js` + `src/home/` | 9 内置引擎 + 17 默认站点、URL 协议常量拼接；壁纸 5 套渐变 + 本地图片（png/jpeg/webp ≤1MB）+ 用户主动输入的 https 图片链接 + 遮罩，仅作用内部主页；远程图片非代码硬编码、仅用户输入的 https 例外 | 已实现 | 15 + 24 feature | 主页配置导出/导入含 wallpaper 与 imageUrl；远程链接红线例外待用户拍板 |
| F-45 | 浏览器原生书签一键导入 | — | — | **已废弃（红线）** | — | 需 `bookmarks` 权限违反 C05；替代：手动导入 HTML |

## 6. 多宿主（侧边栏 / 独立窗口 / PiP / 主页）

| ID | 功能 | 源码 | 验收标准 | 状态 | 测试 | 限制 |
| --- | --- | --- | --- | --- | --- | --- |
| F-50 | 双模式壳 + sidePanel | `sidebar.html` / `window.html` / service-worker | 快捷键/图标/右键唤起；同数据源 | 已验证 | 04_manifest_sw；E2E 1/9 | — |
| F-51 | PiP 置顶（共享控制器宿主化） | `shell.js` `buildShellSkeleton`/`createShellController` | PiP 内设置/回收站/编辑/新建/备份/导入导出可操作；say/toast/主题广播全宿主；定位走共享 `locateActiveTab` | 已验证 | 18_merge_audit；E2E PiP 宿主化段 | 深度配置（GitHub 授权）建议独立窗口 |
| F-52 | 独立窗口左右拖拽缩放与宽度记忆 | `service-worker.js` `normalizeStandaloneWidth`/`openWindow` + `shell.js` + `m2.css` | lastBounds.standaloneWidth（默认 380，300–720 clamp）；仅 .winmode 显示手柄；拖拽 windows.update 改宽、松手持久化；侧边栏保持 420px 上限 | 已实现 | 23 feature；真机待复核 | Chrome popup 类型是否允许 windows.update 需真机确认 |
| F-55 | 统计底栏 / 快捷键表 / 指南 | `render.js` / `shell.js` | 四项实时统计；页脚指南/反馈入口 | 已验证 | 02 feature；E2E 3/5 | 反馈入口在页脚指南右侧（三端一致） |
| F-53 | 定位当前标签 | `shell.js` `locateActiveTab` | tabId-only 反查；先同步快照补游离标签；内部页明确提示 | 已验证 | 17/18 feature；E2E | — |
| F-54 | 全屏卡片视图 | — | — | **待实现** | 02 feature 契约（提示「待实现」） | 发布文案不得承诺 |

## 7. 工程红线（门禁强制，非功能需求）

| 红线 | 门禁 |
| --- | --- |
| 只信 tabId，禁 URL/标题兜底绑定或重新点亮 | `tools/check-constraints.mjs` + BDD 静态契约 |
| 不申请 bookmarks/cookies/webRequest/all_urls 等额外权限 | constraints C05/C09 |
| `geolocation` 仅用于天气卡片用户显式定位（一次调用、不后台监听），与 PRIVACY 权限表一致 | 21/34 feature + manifest 权限断言 |
| 代码主动出站仅 `api.github.com`（backup）+ 天气模块 Open-Meteo（`api.open-meteo.com` / `geocoding-api.open-meteo.com`，C11/C12 白名单）；用户主动输入的 https 图片壁纸链接与外链音乐 iframe 为运行时资源例外（非代码请求，经校验拒绝伪协议） | constraints C11/C12 + 24/33/34 feature |
| 备份密码不落盘/不进备份文件/不写日志 | constraints + 09 feature |
| 加密备份整体原子还原（树+回收站+设置+主页配置） | 16 feature |
| 不改浏览器全局新标签页配置 | constraints |
| 单一提交人 zeek.zhao / zeek.zhao@foxmail.com | `tools/check-committer.mjs` |

## 8. 版本状态

- `v0.2.0`（tag `v0.2.0`）：历史已发布基线。
- `v0.4.0`（manifest `0.4.0`，main @ `635cb83`）：当前已发布，tag `v0.4.0`，详见 `docs/release/v0.4.0.md`。
- `v0.3.0`（manifest `0.3.0`，main @ `1fe6ed3`）：历史已发布，tag `v0.3.0`，详见 `docs/release/v0.3.0.md`。
- 早期立项的里程碑规划编号不再用于描述当前功能；历史教训见 `docs/history/resolved-issues.md`。

## 9. 发布后审计修复（2026-11-25，待 v0.3.1 决策）

> 以下修复已进入 `main` 后续提交，**未包含在已发布的 `v0.3.0` tag 内**；是否发布补丁版由用户决定，不重写已有 tag。

| ID | 修复 | 源码 | 验收 | 状态 | 证据 |
| --- | --- | --- | --- | --- | --- |
| F-60 | 模型树新叶子相邻插入 | `model.js` `insertTabAfter` + `shell.js` + `align.js` | 同父锚点后插入；跨父/无锚点兜底末尾；既有叶子不自动重排 | 已验证 | 20_leaf_order_pending_url（6 场景）；本地真机 E2E P0-1 树内位次断言 |
| F-61 | 待导航标签（空 URL + pendingUrl）按 tabId 补收与定位 | `shell.js` 快照映射 / `align.js` `pageAddressOf` / `service-worker.js` | 有 tabId 的空 URL 标签不被丢弃；定位失败区分内部页/导航中/未归入 | 已实现 | 20_leaf_order_pending_url；真机 pendingUrl 瞬态仍需手工复核 |
| F-62 | GitHub 无人值守定时备份（口径反转） | `import-export.js` `registerAutoBackup`/`runAutoBackup` + `service-worker.js` | 2026-11-25 二次重构：改由 login 派生密码消除冲突，恢复 alarm 注册；Token 缺失不发请求、不读 ghBackupPassword | 已实现 | 09 + 21 feature（alarm/login 场景） | 真机 service worker 重启后自动备份待复核 |

CI 证据链接：<https://github.com/zeek-zhao/tabharbor/actions/runs/45445426126>（main @ `1fe6ed3` test+e2e）、<https://github.com/zeek-zhao/tabharbor/actions/runs/45445619199>（release.yml，tag v0.3.0）。上述修复推送后由新 run 复验。

## 10. v0.3.1 后续修复（2026-11-25 第二轮，基于 `refactor/backup-three-categories`）

> 以下修复在集成分支 `refactor/backup-three-categories` 后续提交中，**未包含在已发布 `v0.3.0` tag**；不重写已有 tag。

| ID | 修复 | 源码 | 验收 | 状态 | 证据/缺口 |
| --- | --- | --- | --- | --- | --- |
| F-70 | 完整 JSON 快照导入分类（P0） | `import-export.js` `isFullSnapshot`/`sniffImport` + `shell.js` | 完整快照走覆盖恢复（校验+二次确认+全量写回）；HTML/LinkMap/纯树 JSON 合并不覆盖；取消/校验失败不写库 | 已实现 | 22 feature（8 场景）+ 真机 E2E |
| F-71 | 独立窗口拖拽缩放与宽度记忆 | `service-worker.js` + `shell.js` + `m2.css` | 300–720 clamp、仅 winmode 手柄、windows.update 改宽、lastBounds 持久化 | 已实现 | 23 feature（3 场景）；popup 宽度更新待真机确认 |
| F-72 | 主页引擎 9 / 站点 17 扩充 | `homepage.js` + `15_homepage_audit.feature` | 协议常量拼接、非法 URL 过滤、normalizeHomeConfig 去重 | 已实现 | 15 feature |
| F-73 | 主页壁纸 | `homepage.js` `normalizeWallpaper` + `src/home/` | 5 渐变 + 本地图片 ≤1MB + scrim 遮罩、仅内部主页、配置导入导出含 wallpaper；第二轮新增用户输入的 https 链接（二选一、伪协议拒绝、失败回退渐变） | 已实现 | 24 feature（9 场景）；深浅渲染对比度、CSP 远程图片待真机复核 |
| F-74 | 按钮扁平统一 + 文案 | `m2.css`/`home.css` + 两 HTML | 32px/8px/12px 统一、nowrap、三端 ID 与文案一致 | 已实现 | 17 feature + 静态契约 |
| F-75 | 明文快照不写扩展历史 / 结构化旧密码错误 / 样例去 m3 | `import-export.js` + `shell.js` + `samples/` | 明文只下载；错误码 `legacy-password-required`；样例重命名 | 已实现 | 21/24 feature + 样例校验 |

CI 证据：本轮推送后新 run 见最终执行报告；已发布 v0.3.0 的历史证据见 §9 链接。**未取得真机/CI 证据前，上述状态均为「已实现」而非「已验证」。**

## 11. 第三轮审计修复（2026-11-25，基于 `3479738`，待 v0.3.1 决策）

> 依据审计报告《TabHarbor 最新提交复核：主页升级迁移/壁纸链接/两栏布局/备份残留问题》，本轮 7 项任务已落库于 `refactor/backup-three-categories`，**未包含在已发布 `v0.3.0` tag**。

| ID | 修复 | 源码 | 验收 | 状态 | 证据/缺口 |
| --- | --- | --- | --- | --- | --- |
| F-76 | 设置版本迁移与升级默认值提示（P0） | `store.js` `migrateSettings`/`loadAll` + `homepage.js` `migrateHomeConfig`/`needsHomepageMigration` + `home.js` 一次性弹窗 | settings 加 schema/默认版本；旧配置补齐缺失默认站点、失效引擎回退、壁纸补默认、隐藏站点不重复加回；新安装不弹；三选一 + 主题单独询问 | 已实现 | 25 feature（6 场景）；旧用户真机升级路径待复核 |
| F-77 | 主页设置分类两栏布局 | `home.html` `home-cfg-grid`/4 卡片 + `home.css` | 宽屏两栏、<560px 回退单列；四类分区；窄屏不折行 | 已实现 | 26 feature + 真机 Chromium 渲染（宽屏 419+419 / 窄屏单列） |
| F-78 | 纯书签树 JSON 容错解析 | `import-export.js` `parseBookmarkTree` + `shell.js` | 只校验三层树，缺 settings/trash/version 补空；完整快照仍走校验覆盖 | 已实现 | 27 feature（2 场景）+ 22 feature 回归 |
| F-79 | 网络链接壁纸（https 白名单） | `homepage.js` `normalizeWallpaperUrl` + `home.js` + 24 feature + C11/C12 口径 | 仅用户主动输入的 https 链接；拒绝伪协议与注入字符；二选一；加载失败回退渐变；导出导入含 imageUrl | 已实现 | 24 feature（9 场景）+ 真机 DOM 交互；**红线例外待用户拍板、MV3 CSP 远程图片待真机确认** |
| F-80 | 本地图片壁纸交互完善 | `home.js` + `home.html` + `home.css` | 选择按钮/预览/文件名大小；移除当前图片 vs 恢复默认拆分；≤1MB + 配额可读提示；导入确认文案含壁纸 | 已实现 | 28 feature（2 场景）+ 真机 Chromium 交互 |
| F-81 | 独立窗 bounds 合并与拖拽兜底 | `store.js` `saveBounds` + `shell.js` | 合并写 lastBounds 不清空位置；起始宽度不依赖 outerWidth；监听解绑 + blur/mouseleave 兜底 | 已实现 | 29 feature（2 场景）；popup windows.update 仍待真机确认 |
| F-82 | 文档与状态口径 | 本台账 + `test-matrix.md` + `backup-guide.md` + `PRIVACY.md` | 修复重复 F-52（→F-55）；未真机证据一律「已实现」；同步远程壁纸红线口径 | 已实现 | 本轮门禁全绿 |

**待用户拍板的隐私/红线口径**：F-79 把「零出站」从硬红线调整为「代码主动出站仅 GitHub + 用户主动输入的 https 图片链接为运行时资源例外」。该例外不写源码字面量、不 fetch、仅浏览器按用户配置加载图片；但会暴露网络环境信息与第三方统计，需产品/用户确认后决定是否正式纳入红线白名单。

BDD 场景总数：301/301 PASS（基线 285 → 本轮 +16）。**未取得真机/CI E2E 证据前，本轮状态均为「已实现」而非「已验证」。**

> 回归修复（同轮）：容错解析初版把「带完整快照标记但版本不符」的 JSON 降级为纯书签树合并，导致真机 E2E 的"版本不兼容"提示丢失；已在 `parseBookmarkTree` 加快照标记守卫并补 27 号场景（E2E 现已全段通过）。

## 12. 浏览器历史接入评审（2026-11-26，任务 7，仅评审不实现）

> 依据《TabHarbor 口径确认与外链音乐方案更新-2026-11-26》任务 7 结论。本轮**不申请 `history` 权限、不实现历史接入**，仅记录评审结论；`docs/PRIVACY.md` 已声明不读取浏览历史。

| 项 | 评审结论 |
| --- | --- |
| 本轮是否接入 | **否**。默认不申请 `chrome.history` 权限，无历史读取/监听/删除代码 |
| 红线对照 | C01（`history.delete*`）/ C02（`history.onVisited`）仍为静态门禁红线，保持禁止 |
| 若后续产品要求接入 | 走独立口径变更 + 红线评审，且限定为**可选** history 权限：仅 `chrome.history.search` 最近 N 条供用户手动挑选 |
| 明确禁止（即使未来接入） | 禁止 `history.onVisited` 后台持续监听；禁止任何历史删除 API；历史检索结果进「临时区」，**不自动并入常用网址 sites**（须用户逐条确认） |
| 隐私影响 | 历史属高敏感数据；接入会改变当前「不读浏览历史」的隐私承诺，须同步 `docs/PRIVACY.md` 与用户授权文案 |

结论：本轮保持零 `history` 权限；评审记录归档，无代码改动、无门禁口径变更。

## 13. 口径确认与主页功能增补（2026-11-26，基于 `faf7d5e`，任务 1–6/8）

> 依据《TabHarbor 口径确认与外链音乐方案更新-2026-11-26》。本轮 8 项任务已落库于 `refactor/backup-three-categories`，**未包含在已发布 `v0.3.0` tag**。未取得真机/CI 证据前一律「已实现」而非「已验证」。

| ID | 任务 | 源码 | 验收 | 状态 | 证据/缺口 |
| --- | --- | --- | --- | --- | --- |
| F-83 | P0 打开网页后焦点留插件 | `store.js` `openTabsInBackground`（默认 true）+ `tabs-op.js` `openTab` background/focus 参数 + `shell.js`/`home.js`/快捷键表 | 普通双击/Enter 后台打开；Ctrl+Shift+Enter 显式聚焦；主页搜索/站点后台打开；快捷键表 14→15 项 | 旧口径，已迁移（被 F-105 取代，历史记录保留） | 30 feature（6 场景）+ E2E 快捷键表 15 项断言 |
| F-84 | 常用网址改普通跳转 + 分类置顶 | `homepage.js` `SITE_CATEGORIES`/`normalizeSite`/`inferSiteCategory` + `home.js`/配置面板 | 站点点击普通跳转；按分类分组渲染、置顶优先；配置面板支持分类/置顶/排序/删除；不调用 `chrome.bookmarks` | 已实现 | 31 feature（4 场景）；真机分类渲染待手工验收 |
| F-85 | 离线主页装饰 | `homepage.js` `decorations`/`notes` schema + `home.js`/`home.html`/`home.css` | 时钟/日期/星期/问候语、快捷操作条、本地便签、快捷键提示卡；默认仅时钟+快捷条；纯本地不出站 | 已实现 | 32 feature（3 场景）；真机渲染待手工验收 |
| F-86 | 外链音乐播放器（阶段 1） | `homepage.js` `music` schema/`normalizeMusicUrl`/`parseMusicEmbed`/`MUSIC_PROVIDERS` + `home.js` + `docs/PRIVACY.md` | SoundCloud/Spotify/Archive/网易云外链/自定义 embed；仅安全 https、拒绝伪协议与注入；iframe 懒加载、不自动播、8 秒超时兜底；local 阶段 2 仅预留 | 已实现 | 33 feature（4 场景）；平台 CSP/真机 iframe 待手工验收 |
| F-87 | 天气卡片 | `weather.js` + `homepage.js` `weather` schema + `home.js`/`home.html`/`home.css` + manifest 可选主机 + C11/C12 白名单 | 默认手动城市、不主动定位；用户点击后一次定位、主页打开请求一次；Open-Meteo 白名单；失败隐藏 + 署名；无后台轮询 | 已实现 | 34 feature（3 场景）；真机 Open-Meteo 请求/定位待手工验收 |
| F-88 | 精选壁纸画廊与壁纸修复 | `homepage.js` `FEATURED_WALLPAPERS`/元数据 + `home.js`/`home.html`/`home.css` + `docs/operations/wallpaper-assessment.md` | 10 张原创 CC0 壁纸 + 作者/来源/许可元数据；远程模式清本地元信息；远程图 8 秒超时回退；在线图库仅评估不接入 | 已实现 | 35 feature（4 场景）；MV3 CSP 远程图片待真机确认 |
| F-89 | 历史接入评审 | 本台账 §12 | 默认不申请 history 权限、本轮不实现；记录未来接入红线与「临时区不并入 sites」约束 | 已实现（评审） | 文档记录，无代码/门禁改动 |
| F-90 | 文档与门禁 | 本台账 + `test-matrix.md` + `PRIVACY.md` + `backup-guide.md` + `wallpaper-assessment.md` | BDD 325 场景；六项门禁 + E2E；未真机证据一律「已实现」 | 已实现 | 本轮门禁全绿；见执行报告 |

BDD 场景总数：325/325 PASS（基线 301 → 本轮 +24）。**未取得真机/CI E2E 证据前，本轮状态均为「已实现」而非「已验证」。**

**待用户拍板的隐私/红线口径（延续 §11 F-79）**：F-86 外链音乐 iframe、F-87 天气 Open-Meteo 为本轮新增的两类运行时出站（非代码 fetch 标签数据；音乐为平台 iframe 资源，天气为白名单域名单次请求）。二者均不写源码字面量（协议常量 P 拼接 / C12 白名单域名），但会向第三方暴露网络环境信息，需产品/用户确认后决定是否正式纳入红线白名单。

## 14. 2026-11-27 审计修复（基于 `b26fad7`，9 项需求缺口）

> 依据《TabHarbor-标签回收站焦点切换主页布局音乐天气便签审计-2026-11-27》（2 P0 + 7 P1）。审计报告第 10 项（P2 历史接入）延续 §12 评审结论（默认不申请 history 权限），无代码改动；第 11 项为文档工作流说明，已完成。

| ID | 审计项 | 实现 | 验收 | 状态 |
| --- | --- | --- | --- | --- |
| F-91 (P0) | 叶子行尾垃圾桶按钮 + 收敛右键删除 | `render.js` 行尾垃圾桶（data-act=trash）→ 共享 del 动作（主/PiP 双宿主）；叶子右键菜单移除「删除到回收站」；Delete 快捷键保留 | 36 feature；08_menu 历史场景同步更新 | 已实现 |
| F-92 (P0) | 打开默认改 switch-keep-focus | `store.js` `openTabMode`（默认 switch-keep-focus，可选 background/focus-webpage）；`tabs-op.js` mode 分支：激活标签切换页面但不 `windows.update(focused)`；shell 打开后重新聚焦插件宿主（tabindex=-1 + focus） | 36 feature 三场景 + 30 契约更新 | 旧口径，已迁移（被 F-105 取代，历史记录保留） |
| F-93 (P1) | 常用网址分类横向滚动 + 列数配置 | `homepage.js` `siteLayout.columns`（auto/2/3/4）+ `normalizeSiteColumns`；`.home-site-groups` 横向滚动容器；`.home-sites.cols-N` 固定网格；配置面板列数下拉 | 36 feature | 已实现 |
| F-94 (P1) | 在线壁纸图源列表（可选接入） | 新增 `src/core/wallpaper-online.js`：Wallhaven（anime SFW 16:9，search/random）+ Nekos.best（neko/waifu）；协议常量拼接端点；仅 https；8 秒超时兜底；SFW/宽高比过滤；配置面板候选缩略图 + 来源署名 + 一键应用；自定义 https 链接保留 | 36 feature ×2；C11 放行 + C12 白名单（wallhaven.cc/w.wallhaven.cc/nekos.best）+ manifest 可选主机 | 已实现 |
| F-95 (P1) | 天气定位失败可读化 + 卡片重试 | `geoErrorMessage` 映射 PERMISSION_DENIED/POSITION_UNAVAILABLE/TIMEOUT 可读文案；`requestLocation()` 抽取复用；天气卡片「重新定位」按钮 + 错误提示区；仍不 watchPosition、不申请 notifications | 36 feature | 已实现 |
| F-96 (P1) | 多条便签 | `noteItems` schema（id/text/date/reminder/done，≤100 条）；日期/提醒格式校验（时间限 00:00–23:59）；列表增删改 + 完成勾选 + 到期高亮；`notes` 单条字符串兼容保留；不申请 notifications 权限 | 36 feature | 已实现 |
| F-97 (P1) | 快捷键卡移到搜索框下方默认展示 | `home.html` `#homeKeysCard` 移至搜索框与常用网址之间；`decorations.keysCard` 默认 true | 36 feature + 32 契约更新 | 已实现 |
| F-98 (P1) | 主页顶部音乐图标入口 | `home-top` 音乐图标：已配置切换播放器显示，未配置打开设置面板引导粘贴外链 | 36 feature | 已实现 |
| F-99 (P1) | 主页 footer | 版本号（getManifest）+ 使用指南 / 反馈 / 隐私说明（GitHub 链接，协议常量拼接避免 C12 字面量） | 36 feature | 已实现 |

BDD 场景总数：338/338 PASS（`b26fad7` 时 325 → 本轮 +13）。

**红线口径变更（本轮）**：C11 fetch 白名单新增 `src/core/wallpaper-online.js`；C12 源码 URL 白名单新增 `wallhaven.cc` / `w.wallhaven.cc` / `nekos.best`（manifest 可选主机同步）。在线壁纸仅在用户点击「加载候选」时请求一次，不自动轮询。是否长期纳入红线白名单待产品/用户拍板（延续 F-79/F-90 待拍板项）。

## 15. 2026-11-27 复核修复（基于 `c3f9ac7`，2 P0 + 3 P1）

> 依据《TabHarbor-右键取消焦点回收与主页入口错位复核-2026-11-27》。审计确认门禁与 BDD 全绿但指出了 5 项用户反馈问题。

| ID | 反馈项 | 根因 | 修复 | 状态 |
| --- | --- | --- | --- | --- |
| F-100 (P0) | 标签不需要右键 | 叶子右键仍弹只读提示项 | menu.js 叶子模板返回空串；shell 主/PiP 双宿主 contextmenu 对 leaf/tab 空操作（preventDefault 但不显示菜单）；Delete/行尾垃圾桶保留 | 已实现 |
| F-101 (P0) | 双击打开后焦点跑到新页面 | openTab 新建标签两条路径返回值无 switched/backgrounded 标记，宿主焦点回收分支不覆盖；主页仍读旧 openTabsInBackground | 新建/orphan/rebound 分支补模式标记（backgrounded/switched/focused 三选一）；toast rebound 优先；主页搜索/站点统一走 openTabMode（仅 focus-webpage 前台） | 已实现 |
| F-102 (P1) | 音乐/设置入口错位 | 音乐入口直接调用齿轮点击，设置面板滚动位置残留 | 抽独立 openHomeConfig(sectionId)：齿轮 openHomeConfig(null) 复位顶部滚动；音乐入口 openHomeConfig("#musicEnabled") 直达音乐分区 | 已实现 |
| F-103 (P1) | 常用网址只剩一分类且竖排 | 全分类并排横向滚动，窄面板其他分类滑出可视区 | 分类改 chip 单选切换（含数量徽标，窄屏换行）；新增 restoreDefaultSites 纯函数 + 配置面板「恢复推荐站点」按钮（补回缺失默认站点、清隐藏记录、不覆盖用户同 URL 站点） | 已实现 |
| F-104 (P1) | 状态源乱 | openTabsInBackground 与 openTabMode 并存；notes 字符串与 noteItems 数组并存 | 默认设置删除 openTabsInBackground，migrateSettings 一次性迁移（true→background / false→focus-webpage）并删除旧字段；normalizeHomeConfig 幂等迁移旧 notes 进 noteItems 首条；单条便签 textarea 从 UI 移除 | 已实现 |

BDD 场景总数：343/343 PASS（338 → 本轮 +5，feature 37）。本轮无红线口径变更（C11/C12 白名单不变）。

## 16. AI 任务轮：前台打开/快捷键注册表/三栏大屏/完整播放器/天气预报（基于 `157db8f`）

> 依据《TabHarbor-AI任务-前台打开焦点切换全屏主页音乐播放器-2026-11-27》与配套 v5 桌面大屏原型。未取得真机证据前一律「已实现」。

| ID | 任务 | 实现 | 状态 |
| --- | --- | --- | --- |
| F-105 | 默认前台打开 | openTabMode 值域收敛 foreground（默认）/background；旧值（switch-keep-focus/focus-webpage）迁移 foreground；foreground = 前台跳转、网页获得焦点、不回收插件键盘焦点；焦点回收仅保留在 background 模式；主页搜索/站点同步前台跳转 | 已实现 |
| F-106 | 快捷键动作注册表 | 新增 `src/core/keymap.js`：15 个动作（含 focus-web ←→/focus-panel 左右焦点切换）、键串规范化（修饰键定序 + 主键白名单）、matchAction、findConflicts、defaultKeymap；settings.keymap 持久化 + migrateSettings 规范化；shell 主宿主 keydown 改 matchAction 分发；设置面板快捷键卡支持录制（Escape 取消）、冲突提示、恢复默认；浏览器全局命令仍由 Chrome 快捷键页管理 | 已实现 |
| F-107 | 主页 v5 三栏大屏 | `.home-grid`（左 280px/中 1fr/右 320px，≤1080px 单列）；左栏时钟天气/快捷操作/便签（移除「定位当前」按钮、加导出）；中栏搜索+站点（chip 行首「全部」）；右栏音乐播放器/快捷键卡/站点分组统计卡（管理按钮打开设置）；列数收敛 auto/4/5/6（旧 2/3 回退 auto） | 已实现 |
| F-108 | 完整音乐播放器 | music.local 扩展（tracks ≤50 https 直链、playlists ≤10、loop off/all/one、shuffle、volume 0-1、muted）；原生 `<audio>`（preload=none 不自动下载）：播放暂停/上下首/进度拖动/音量/静音/循环三态/随机/播放列表切换/添加曲目；外链 iframe 保留兜底（外链兜底打开按钮），不显示不可控伪控件 | 已实现 |
| F-109 | 天气预报 | fetchCurrentWeather 同一次请求附带 daily（今日起 4 天最高/最低温与天气码），不增加请求次数；天气卡片渲染多天预报行 | 已实现 |

BDD 场景总数：347/347 PASS（343 → +4，feature 38）。红线口径：无 C11/C12 白名单变更、无新增权限；音频直链为用户主动输入的运行时资源（同壁纸 https 链接口径）。

## 17. 2026-11-28 复核修复轮（基于 `fda12c8`）

> 依据《TabHarbor-最新代码实现复核-前台焦点主页音乐播放器-2026-11-28》（豆包文档）。复核确认 10 项对照中 6 项已实现/已守住，4 项带缺口；本轮按缺口逐项修复。「默认前台打开」复核标注为已实现（新建前台分支靠 `active:true` 自然前台、不额外 `windows.update(focused)` 是「焦点留插件」产品口径，BDD 30/36 契约覆盖，未改动）；「网页内裸方向键无法被扩展全局捕获」为浏览器平台限制，维持边界说明。

| ID | 复核缺口 | 修复 | 状态 |
| --- | --- | --- | --- |
| F-110 (P1) | focus-panel 只在面板已打开时聚焦，未开面板时不会调起侧边栏 | shell focus-panel 分支发 `tabharbor:open-side-panel` 消息；service-worker 消息桥执行 `sidePanel.open`（优先 sender 窗口，回退 `getLastFocused`） | 已实现 |
| F-111 (P1) | 快捷键录制监听器泄漏/取消清理不完整 | 录制捕获监听器统一挂移除句柄（`keymapCaptureRemover`）：切换录制目标先清理旧捕获、Escape/再点击/恢复默认/设置弹窗关闭（closeModal + 遮罩点空）全路径 `cancelKeymapRecording` | 已实现 |
| F-112 (P1) | 主页快捷键卡硬编码键位列表，未复用注册表 | `renderDecorations` 改按 `keymap.KEY_ACTIONS` + `normalizeKeymap(settings.keymap)` 渲染（键位随设置生效）；历史硬编码断言（feature 32）同步更新 | 已实现 |
| F-113 (P1) | 中栏 `.home-sites-wrap` 限宽 640px，宽屏未充分利用 | 移除限宽，中栏站点网格随宽屏铺满（对齐原型 v5 站点密度） | 已实现 |
| F-114 (P1) | 分类 chip 是 flex-wrap 换行，不是原型口径的单行滑动 | `.home-site-chips` 改 `nowrap + overflow-x: auto`（细滚动条），chip 锁定不换行尺寸 | 已实现 |
| F-115 (P1) | 新增曲目未补入现有播放列表 trackIds | 新增曲目带显式 id 并自动补入当前播放列表 `trackIds`（无播放列表时仍自动建默认列表） | 已实现 |
| F-116 (P1) | 曲目无删除/编辑/封面字段 | 曲目行内 ✎ 编辑（名称/艺术家/直链/封面）与 ✕ 删除（同步清理播放列表 trackIds 与当前播放态）；schema 增加 `cover`（https 直链，normalizeMusicUrl 校验） | 已实现 |
| F-117 (P1) | 当前曲目不持久化 | `music.local.curTrackId` 持久化（播放时写入；非法/已删曲目回退空）；重开主页按其恢复定位 | 已实现 |
| F-118 (P1) | 外链模式仍可能显示空本地控件 | 本地播放器区块整体包裹 `#homeMusicPlayer`：仅外链模式（无本地曲目）时隐藏，不留伪控件 | 已实现 |
| F-119 (P1) | 天气失败仍隐藏卡片；手动城市失败无明显重试入口；定位失败提示与卡片状态分离 | 失败不再隐藏卡片——保留最近数据 + 显示可读错误；重试入口常驻（手动模式重拉天气、定位模式重试定位）；定位失败提示整合进卡片（卡片可见 + 重试） | 已实现 |
| F-120 (P2) | 第三方 iframe 的 CSP/CORS/可嵌入性/自动播放限制 | 维持真机验收边界（8 秒超时兜底 + 新标签打开已具备）；本轮真机 Chromium E2E 全绿 | 待手工验收 |

BDD 场景总数：353/353 PASS（347 → +6，feature 39）。门禁：constraints/compliance/format:check/committer/contrast 0 命中；真机 Chromium E2E 全绿；CI [run 46117383831](https://github.com/zeek-zhao/tabharbor/actions/runs/46117383831) 一次通过（e42d3d9）。红线口径：无 C11/C12 白名单变更、无新增权限；曲目封面为用户主动输入的 https 运行时资源（同音频直链/壁纸链接口径）。

## 18. 2026-11-28 二次复核修复轮（基于 `73adef7`）

> 依据《TabHarbor-最新代码二次复核-2026-11-28》（豆包文档）。上轮 9 项修复确认 8 项"已修复"、1 项"部分修复"；本轮修复二次复核提出的 P1-1~P1-5 与 P2 系列项，并补一个真实语法 bug。

| ID | 二次复核问题 | 修复 | 状态 |
| --- | --- | --- | --- |
| F-121 (P1-1) | 主页快捷条未按宿主环境收敛（打开主页自跳转/备份导出重复入口/locate 死分支） | 移除「打开主页」「备份」「导出」按钮（导出/备份只在宿主壳或设置面板保留）；回收站按钮标 `data-host-only`，无宿主环境（`window.parent === window`）隐藏；清理 onQuickbar 中 open-home/export/locate 死分支 | 已实现 |
| F-122 (P1-2) | 播放列表切换未持久化 activeListId，curTrackId 跨列表错位 | 切换列表立即 `persistMusicLocal()`；curTrackId 仅在新队列仍含该曲目时保留，否则重置并清定位 | 已实现 |
| F-123 (P1-3) | 主页快捷键卡混入宿主专用动作 | keymap 注册表动作增加 `homeVisible` 标记；主页快捷键卡只渲染 homeVisible 动作（open-selected/focus-web/focus-panel/copy-selected）；BDD 断言不含 open-group/open-trash/toggle-pip/locate-selected | 已实现 |
| F-124 (P1-4) | features/30 残留 shell 脚本与 EOF 污染行，场景名旧口径 | 清理污染行；feature 30 场景与步骤文案更名为 foreground 当前口径 | 已实现 |
| F-125 (P1-5) | 台账 F-83/F-92、feature 30/36、shell.js/tabs-op.js 注释残留旧 switch-keep-focus/后台口径 | 台账 F-83/F-92 标注「旧口径，已迁移（被 F-105 取代，历史记录保留）」；feature 36 场景更名为 foreground 口径；源码注释更正（switch-keep-focus 仅在迁移兼容处保留） | 已实现 |
| F-126 (P2-1) | 曲目编辑封面留空会清空已有封面 | 封面留空 = 保留原封面（prompt 文案写明）；输入新合法 https 直链才更新 | 已实现 |
| F-127 (P2-2) | 天气重试按钮文案与手动模式行为不一致 | 按钮文案统一「重试」，title 由 JS 按模式区分（定位"重新定位"/手动"重新获取天气"） | 已实现 |
| F-128 (P2-4) | sidePanel.open 失败静默 | SW 回传 `{ok:false, message:"未能自动打开侧边栏，请点击浏览器工具栏的 TabHarbor 图标打开"}`；shell 收到失败应答 toast 提示 | 已实现 |
| F-129 (P2-5) | feature 39 断言偏薄，静态文本匹配漏检真实语法错误 | 新增 feature 40：**源码全量 `node --check` 运行时语法门禁** + 快捷条/列表持久化/列表管理/homeVisible 过滤/文案策略断言 | 已实现 |
| F-130 (P2-补) | renderMusic 中 `const embedUrl` 重复声明（V8 早期语法错误，home.js 模块整体加载失败，被静态断言漏检） | 移除重复声明；`node --check` 门禁防回归 | 已实现 |
| F-131 (P2-建议5) | 音乐列表管理缺失 | 播放列表新建（＋，≤10）/重命名/删除（删除列表曲目保留在曲库）；曲目行内 ↑/↓ 排序（当前队列内交换，当前曲目定位跟随移动，持久化） | 已实现 |
| F-132 (P2-3) | 第三方 iframe/直链音频/sidePanel 手势真机验收 | 维持真机验收边界；8 秒超时兜底 + 新标签打开 + 失败可读提示已具备 | 待手工验收 |

BDD 场景总数：359/359 PASS（353 → +6，feature 40）。门禁：constraints/compliance/format:check/committer/contrast 0 命中；真机 Chromium E2E 全绿；CI [run 46131020010](https://github.com/zeek-zhao/tabharbor/actions/runs/46131020010) 一次通过（c0f3fd3）。红线口径：无 C11/C12 白名单变更、无新增权限。

## 19. 2026-11-28 三轮复核修复轮（基于 `c66fda5`）

> 依据《TabHarbor-最新代码第三轮复核-2026-11-28》（豆包文档）。复核确认二次复核 P1 主线全部落地；本轮修复 P1-1/P1-2/P1-3 与 P2 系列（P2-3/P2-4/P2-5）及两条建议项。

| ID | 三轮复核问题 | 修复 | 状态 |
| --- | --- | --- | --- |
| F-133 (P1-1) | 主页快捷键卡展示的动作主页未绑定 keydown，“提示可按但按了无效” | keymap `homeVisible` 收敛为仅 focus-panel（open-selected/focus-web/copy-selected 依赖树选中态，主页无目标）；home.js 新增 `onHomeKeydown` 分发：focus-panel 按注册表键串（matchAction）发 `tabharbor:open-side-panel` 消息桥；站点网格方向键在站点卡间移动焦点、Enter 由 `<a href>` 原生打开；快捷键卡如实列出主页自有能力（Enter 打开选中站点 / ↑↓ 移动选择） | 已实现 |
| F-134 (P1-2) | 外链模式仍露出播放列表/曲目列表/添加曲目等本地管理入口；本地-only 模式「外链兜底打开」常驻 | renderMusic 按内容计算三态（local/external/mixed）：external 隐藏 `#homeMusicPlayer` + `#homeMusicPlaylists`（含新建/重命名/删除管理入口）；local 隐藏 `#homeMusicOpen` 外链兜底；mixed 全显 | 已实现 |
| F-135 (P1-3) | activeListId 失效但列表非空时新曲目只进曲库，列表归属丢失；音频直链提示文案与 normalizeMusicUrl 实际约束不符 | addTrack 归属解析走 `resolveActiveList` 纯函数（失效落第一个有效列表并回写，无列表建默认）；文案改「音频 https 直链（仅支持 https 协议；示例：example.com/a.mp3，填入时需以 https 协议开头）」（不含 URL 字面量，避免 C12 出站白名单扫描命中），拒绝提示明确不支持 http 明文/本地路径/data/blob | 已实现 |
| F-136 (P2-3) | tabs-op/home.js 注释、PRIVACY.md 天气段落、test-matrix feature 36 名称残留旧口径 | 四处全部更正为 foreground 当前口径（tabs-op 命中分支注释、home.js 天气注释、PRIVACY「保留卡片+错误+重试」、test-matrix feature 36 名称） | 已实现 |
| F-137 (P2-4) | focus-panel 在面板已打开聚焦时仍重复发 open-side-panel 消息 | shell 分支加 `document.hasFocus() && visibilityState==="visible"` 守卫：面板已聚焦时只做宿主内 focus+选中行，跳过调桥 | 已实现 |
| F-138 (P2-5) | 音乐状态流仅静态文本断言，覆盖不到真实内存状态 | homepage.js 提取纯函数 `resolveActiveList`/`switchActiveList`/`moveTrackInList`/`removeTrackEverywhere`；home.js 列表切换/删除/排序/归属兜底全部复用同一实现；BDD 以真实调用断言：切换列表读回一致、curTrackId 按新队列校验重置、上下移顺序变化、越界安全、删除曲目曲库+全部列表+curTrackId 一致清理 | 已实现 |
| F-139 (P2-建议) | music.phase 硬编码 "external" | normalizeMusic 按实际内容计算 phase：local（仅本地曲目）/ external（仅外链）/ mixed（两者都有），BDD 运行时断言三态 | 已实现 |
| F-140 (P2-6) | 第三方 iframe/直链音频/sidePanel 手势/定位授权/远程壁纸回退真机验收 | 由 F-161 真机验收覆盖：定位四分支提示可读（结论=静默授权不弹框，扩展预期）、快捷键方向键归属+消息桥、iframe 懒加载/no-referrer 属性、远程壁纸失败回退 gradient、sidePanel API 可用；第三方平台 CSP/账号环境项仍受外部限制 | 已补验（F-161） |
| F-141 (P2-建议) | 主页快捷条「新建标签」打开 about:blank | 维持 about:blank 口径（新建空白标签语义，浏览器默认新标签页行为接管），未改 | 维持现状 |

BDD 场景总数：365/365 PASS（359 → +6，feature 41）。门禁：constraints/compliance/format:check/committer/contrast 0 命中；真机 Chromium E2E 全绿；CI [run 46136160623](https://github.com/zeek-zhao/tabharbor/actions/runs/46136160623) 一次通过（13efb5d）。红线口径：无 C11/C12 白名单变更、无新增权限（首轮 run 曾因文案含示例 URL 字面量命中 C12，改写后 0 命中）。

## 20. 2026-11-28 四轮复核修复轮（基于 `69d33af`）

> 依据《TabHarbor-最新代码第四轮复核-2026-11-28》（豆包文档）。复核确认三轮主线全部落地；本轮修复 P1-1/P1-2 与 P2 系列（P2-1~P2-6）。

| ID | 四轮复核问题 | 修复 | 状态 |
| --- | --- | --- | --- |
| F-142 (P1-1) | 启用音乐但无本地曲目且无外链时卡片整体隐藏，主页与设置面板均无「添加本地曲目」入口，第一条本地曲目正常 UI 路径不可达 | renderMusic 四态（新增 empty）：启用即显示卡片，无内容时显示空状态（提示 + 添加曲目 + 配置外链入口）；设置面板音乐区新增「添加本地曲目」按钮；三入口（卡片按钮/空状态/设置面板）共用 `musicAddTrackFlow` 同一实现；BDD 断言空状态显隐与入口绑定 | 已实现 |
| F-143 (P1-2) | 顶部音乐图标开关判断 `enabled && external?.embedUrl` 忽略本地曲目，本地-only 点击直接进外链配置引导 | 判断改 `music.enabled && (hasLocal || embedUrl)`：本地-only/有内容时折叠/展开播放器；仅「无本地且无外链」才进配置引导，文案改「先在设置中添加本地曲目或粘贴音乐外链」 | 已实现 |
| F-144 (P2-1) | 主页方向键导航需先聚焦站点卡，body 级方向键不可达（提示与操作不一致） | onHomeKeydown 补 body 级 fallback：焦点不在站点卡上时按方向键聚焦第一个站点，此后网格内行列导航 | 已实现 |
| F-145 (P2-2) | home.js focus-panel sendMessage 回调未读取 resp.ok/message，SW 拒绝时仍提示"已请求调起" | 回调读取 lastError / resp.ok === false：失败提示「未能自动打开侧边栏，请点击浏览器工具栏的 TabHarbor 图标打开」（与 SW 应答 message、shell toast 下发文案三方口径一致） | 已实现 |
| F-146 (P2-3) | normalizeMusicLocal 将失效 activeListId 清空为 ""，chips 无 active 态且持久化未回写 | schema 层失效直接回退第一个有效列表 id（无列表保持空）；BDD 运行时断言导入失效 id 读回即指向有效列表 | 已实现 |
| F-147 (P2-4) | 新建列表 id `list-${Date.now()}` 无随机段，同毫秒新建存在碰撞风险 | 新增 `musicCreateListId()`（`list-${Date.now()}-${random}`，与曲目 id 口径一致），新建列表/默认列表两处统一使用；BDD 断言无残留旧 id 写法 | 已实现 |
| F-148 (P2-5) | 曲目时长未在编辑流程持久化，刷新后回 00:00 | 新增 `parseDurationInput` 纯函数（秒数/mm:ss/h:mm:ss，非法返回 null）；新增流程可选填时长、编辑流程可改（留空保留现值）并随曲目持久化；BDD 运行时断言解析与持久化 | 已实现 |
| F-149 (P2-6) | 台账 F-135 文案仍写含 https 示例，与 C12 改写后代码口径不一致 | 台账同步为不含 URL 字面量的等价描述（含改写原因标注），避免后续按旧描述把 URL 字面量加回源码 | 已实现 |
| F-150 (P2-7) | UI 显隐/开关分支仍主要靠源码字符串匹配 | 维持字符串断言 + 关键状态流（normalizeMusic 空内容 schema、parseDurationInput、normalizeMusicLocal 失效回退）纯函数运行时断言组合覆盖 | 已实现 |
| F-151 (P2-8) | 第三方 iframe/直链音频/sidePanel 手势/定位授权/远程壁纸回退真机验收 | 维持真机验收边界；本地真机 Chromium E2E 复跑全绿；浏览器账号环境项仍待手工验收 | 待手工验收 |

BDD 场景总数：371/371 PASS（365 → +6，feature 42）。门禁：constraints/compliance/format:check/committer/contrast 0 命中；真机 Chromium E2E 全绿；CI [run 46138538657](https://github.com/zeek-zhao/tabharbor/actions/runs/46138538657) 一次通过（d883c64）。红线口径：无 C11/C12 白名单变更、无新增权限。

## 21. 第三轮复核文档重读核验（2026-11-28）

> 复核文档《TabHarbor-最新代码第三轮复核-2026-11-28.md》被再次提供（链接 FxnYbiCISota8MxfAW0cJr3x69f）。经比对，其内容与第 17 节所依据的第三轮复核文档完全相同（基线 73adef7 → c66fda5、BDD 359/359、同一问题清单），所列问题已在第 17/19/20 节全部修复。本轮为核验轮，无代码变更：

| 复核问题（第三轮原文） | 当前状态核验 |
| --- | --- |
| P1-1 主页快捷键卡展示未绑定动作 | 已修复：`homeVisible` 仅 focus-panel + `onHomeKeydown` 分发 + 站点方向键导航（F-133） |
| P1-2 音乐双态 UI 未收敛 | 已修复并加强：四态 local/external/mixed/empty 分域显隐（F-134 + F-142） |
| P1-3 失效激活列表兜底 + https 文案 | 已修复：`resolveActiveList` 纯函数兜底 + 明确 https 文案（F-135 + F-146 schema 层回退） |
| P2-3 注释/PRIVACY/test-matrix 残留 | 已修复：四处口径全部更正（F-136），核验 `grep` 0 命中 |
| P2-4 focus-panel 重复调桥 | 已修复：`hasFocus && visible` 守卫（F-137） |
| P2-5 状态流缺可执行校验 | 已修复：4 个纯函数 + BDD 运行时断言（F-138），并扩展时长解析/失效回退断言（F-148/F-150） |
| music.phase 硬编码 external | 已修复：按内容计算 local/external/mixed（F-139） |
| 快捷条「新建标签」about:blank | 维持现状，台账 F-141 记录 |

核验时本地门禁：371/371 BDD PASS；constraints/compliance/format:check/committer/contrast 0 命中；真机 Chromium E2E 全绿。CI 说明：docs-only 提交 `0167e2d` 的 e2e job 偶发失败（同代码 `d883c64` run 全绿），空提交 `b963424` 重跑一次通过（run 46140339330），确认为 CI 环境偶发而非代码回归。

## 22. 浏览器实测 AI 任务轮（基于 `49efe55`）

> 依据《TabHarbor-浏览器实测、卡顿排查与主页/音乐/天气/设置面板 AI 任务-2026-11-28.md》。按文档执行顺序（快捷键 → 性能 → 音乐一致性 → 设置分页/主页视觉 → 音源/验收）落地，完整交付报告见 `docs/history/exec/2026-11-28_BROWSER_TASKS_EXEC_REPORT.md`。

| ID | 任务 | 摘要 | 状态 |
| --- | --- | --- | --- |
| F-152 (1) | 快捷键归属/保留键 | ← 专属 focus-panel；默认键避开 Ctrl+L/P/D/O/Ctrl+Shift+L 改 Alt+Shift；单一 matchAction 入口 + 无选中提示 + 输入控件守卫 | 已实现 |
| F-153 (2) | 卡顿排查/性能 | 搜索 120ms 防抖、storage 80ms 合并 + 增量打开态刷新（消除折叠竞态）、父级索引 O(n)、选中局部更新、favicon 懒加载、perfCounters 埋点 + 500 行分批接口 | 已实现 |
| F-154 (3) | 主页布局 | 移除右上角音乐图标；置顶站点独立行（网格去重）；列数自适应/4/5/6 | 已实现 |
| F-155 (4) | 天气 | 定位边界核验通过（仅点击触发/三错误码/重试/不轮询）；PRIVACY 补「坐标仅当次请求」 | 已实现 |
| F-156 (5) | 音乐一致性 | 添加自动启用；清除外链保留本地；空状态 CSS；时长分秒<60；cover 默认值；公开候选音源（Archive/Radio/Jamendo 说明）；本地路径边界说明 | 已实现 |
| F-157 (6) | 设置面板 | 六分页导航 + 深链 + 不丢输入 + 配置字段迁移 + 导入导出覆盖 keymap | 已实现 |
| F-158 (7) | UI/验证 | 焦点环、prefers-reduced-motion、空/失败态；E2E 新增 3 项真实 DOM 契约；BDD 382/382 | 已实现 |
| F-159 (8) | 真机验收 | 大标签性能/分类 chip 视觉由 F-160 覆盖；定位四分支/快捷键方向键归属/sidePanel 消息桥/iframe 属性/壁纸回退由 F-161 覆盖；仅剩第三方平台 CSP/账号环境项受外部限制 | 已全量补验（F-160/F-161） |
| F-160 (9) | 性能/视觉真机补验 | 新增 `tests/perf-visual-audit.mjs`：500/1000 标签大树注入 storage 走真实 onChanged→render，读生产 perfCounters 单例（整树渲染 16.1/44.9ms、DOM 9580/18580、tabsQuery 1、longTasks 0、选中 renders=0 局部更新）；主页宽屏/窄屏截图与 DOM 契约（置顶独立行/chip 单行/6 列/单列回退）；修复外层 `#homeSites` 误带 `.home-sites` grid 导致三块横向分列的真实布局缺陷 | 已实现（真机实测） |
| F-161 (10) | 剩余待办全量真机验收 | 新增 `tests/acceptance-audit.mjs`：定位成功写坐标+拒绝/不可用/超时/不支持四分支提示全可读（结论=manifest 声明 geolocation 使扩展页静默授权 granted，不弹框为扩展预期，不改权限模型）、方向键 body→首站/↓→次站/←→focus-panel 消息桥、外链 iframe 懒加载+no-referrer、远程壁纸失败回退 gradient、sidePanel API 可用；证据 `evidence/acceptance-audit.json` | 已实现（真机实测） |

BDD 场景总数：382/382 PASS（371 → +11，feature 43/44）。门禁：constraints/compliance/format:check/committer/contrast 0 命中；真机 Chromium E2E 全绿（含新增 3 项 DOM 契约）；CI [run 46163048238](https://github.com/zeek-zhao/tabharbor/actions/runs/46163048238) 一次通过（b952811）。红线：无 C11/C12 白名单变更、无新增权限、未注入内容脚本、未读书签/历史。

## 23. 2026-11-28 性能/视觉真机补验（F-160）

- 脚本：`tests/perf-visual-audit.mjs`（命令 `npm run test:perf-visual`），复用真机扩展加载，证据 `evidence/perf-visual-audit.json` + 两张截图。
- 性能实测（HeadlessChrome 159，本机）：500 标签整树渲染 16.1ms / 1000 标签 44.9ms（均 <50ms 长任务阈值）、DOM 9580/18580、每树 tabsQuery 1 次、longTasks 0；折叠分组 20.8/38.5ms；选中叶子 renders=0（局部 class 更新，未重建整树）。
- 视觉实测：宽屏 1440×900 三栏布局、分类 chip 9 个单行、选中态存在、置顶独立行在 chip 轨道之前、站点网格 6 列；窄屏 900×900 回退单列、chip 仍单行、无横向溢出。`scrollbar-width: thin`（细滚动条，非完全隐藏，如实记录）。
- 修复：补验发现外层容器 `#homeSites` 误带 `.home-sites`（display:grid），把置顶行/chip 轨道/站点网格三块横向分列（截图中竖排错乱）。改为专用 `.home-sites-root`（block），仅内层网格保留 `.home-sites`，三块恢复纵向堆叠。
- 诚实边界：大树以模型数据注入触发渲染，未创建 1000 个真实浏览器标签；headless 实测值不等同用户真机手感，不覆盖账号/定位/第三方 iframe 环境项。

## 24. 2026-11-28 剩余待办全量真机验收（F-161）

- 脚本：`tests/acceptance-audit.mjs`（命令 `npm run test:acceptance`），证据 `evidence/acceptance-audit.json`。
- **定位「不弹」结论**：manifest 声明 `geolocation` 权限使扩展页 `permissions.query=granted`，`getCurrentPosition` 静默成功、**不弹授权框**——Chrome 扩展权限模型预期行为，非代码缺陷，不改权限模型（移除经实验/历史决策证实会导致真机定位失败 + opaque origin 无法 grant）。
- 定位四分支真机验证（可控 geolocation stub 触发真实按钮）：成功写 `lat=39.9/lon=116.4` 且 `mode=location`；拒绝/不可用/超时/不支持四类错误提示全可读、卡片保持可见、重试入口常驻。
- 快捷键方向键归属（主页真实按键）：body→聚焦首站、↓→次站、←→发 `tabharbor:open-side-panel` 消息桥。
- 外链音乐 iframe：`loading=lazy`、`referrerpolicy=no-referrer`、`allow=autoplay; encrypted-media` 属性正确，失败兜底按钮存在；远程壁纸不可达时回退 `gradient` 并给可读提示；`chrome.sidePanel.open` API 可用。
- 诚实边界：第三方平台 CSP/X-Frame-Options/自动播放与账号环境项仍受外部站点策略限制，本轮验证扩展侧嵌入属性与兜底链路；opaque origin 无法 grant 权限，故定位分支用可控 stub 覆盖。

## 25. 2026-11-29 回收站清空 / 快捷键双表 / 仓储门面 / 定位闭环（F-162）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| F-162 (A) | 回收站一键清空 | `trash-op.purgeAllEntries` 纯函数（返回新模型+条数、不改入参）；双壳回收站底部 `#trashPurgeAll` 默认禁用；两步确认（3 秒窗口、`armed` 态）、关闭/遮罩/重开均退出确认态；落库走 `store.saveModel` 并刷新全宿主列表与角标 | 已实现 |
| F-162 (B) | 快捷键独立设置与双表 | 设置四分类（外观/快捷键/备份/复制），录制区移入 `data-panel="keymap"`；`renderKeyTables(host,{editable})` 统一渲染，两表共用 `keyTableRows`；删除静态 `KEYS_TABLE`；存储变更 `refreshKeyTables()` 双表同步；录制点击按宿主注册（PiP 可录制）；`#keymap`/`#cat=keymap` 深链定位 | 已实现 |
| F-162 (C) | 统一仓储门面 | 新增 `src/core/repository.js`：`readAll/saveModel/saveSettings/saveTrash/saveBounds/subscribe/invalidate/normalizeBeforeWrite`；写前规范化（keymap/天气/壁纸/回收站条目/bounds）、同 tick 写入合并、订阅只广播分类补丁；`store.js` 收敛为兼容门面（旧导出与旧签名不变） | 已实现 |
| F-162 (D) | 天气定位闭环 | 定位中禁用按钮 + 「正在获取当前位置…」；冻结三条错误文案；`getCurrentPosition` 前无 `await`（手势链）；成功后重载并回写 `cfg`；失败保留上次配置不自动重试；手动城市空值不发请求、无结果提示城市无效 | 已实现 |
| F-162 (E) | 性能与清理 | 样本扩到 50/200/500/1000（3.0/6.9/17.5/31.7ms，DOM 1480/4180/9580/18580，tabsQuery 1，longTasks 0）；删除无调用 `PLUS` 别名；`appendTrash`/`entryLabel` 有引用保留；`bootAlign` 按任务书暂不删 | 已实现（真机实测） |

- 交付物：`docs/history/exec/2026-11-29_TRASH_KEYMAP_REPOSITORY_EXEC_REPORT.md`；证据 `evidence/perf-visual-audit.json`、`evidence/acceptance-audit.json` 与两张主页截图。
- BDD 场景总数：**396/396 PASS**（382 → +14，feature 45）。门禁：constraints/compliance/format:check/committer/contrast 0 命中；真机 Chromium E2E 全绿（含四分类/快捷键双表/回收站一键清空 3 项新增契约）；`test:perf-visual` 与 `test:acceptance` 均 PASS。
- 红线：无新增权限、未注入内容脚本、未读书签/历史、无 C11/C12 白名单变更、未引入 IndexedDB。
- 未真机验收风险：快捷键真实触发与 `sidePanel.open` 手势、定位授权弹窗（扩展页静默授权不弹框为权限模型预期）、第三方 iframe CSP/自动播放、远程壁纸真实超时回退、PiP 内四分类与录制交互、Gist 真实备份演练。

## 26. 2026-11-29 对 9ce854a 的复核修复（F-163）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| F-163 (A1) | 设置写入并发合并 | 写入基线改为 pending → cache → storage；`saveSettings`/`saveBounds` 的合并步骤串行排队且入批在串行区内完成，同 tick 多个 patch 互不覆盖；`saveModel`/`saveTrash` 全量写 + 写前校验 | 已实现 |
| F-163 (A2) | 增量刷新内容指纹 | `nodeSignature`（kind/parentId/title/url/tabId/note）；指纹一致只刷派生态，指纹变化按受影响父级 `renderChildrenInner` 局部重建，父级迁移重建新旧两侧，无法安全判断回退整树 | 已实现（真机实测 renders 增量为 0） |
| F-163 (A3) | 写入失败回退 | `flushBatch` 循环清空 pending；失败回写批次（不覆盖新值）+ `getLastWriteResult()` + `onWriteError` → 壳 toast；`WriteValidationError` 在入批前拦截，非法数据不触发 storage 写入 | 已实现 |
| F-163 (B1) | 快捷键分簿 | `locate-selected` → `Alt+Shift+J`（解除与 manifest `locate-tab` 重号）；`toggle-collapse` `Ctrl+E` → `Alt+Shift+C`；新增 `GLOBAL_COMMANDS` + `findGlobalConflicts`，录制跨簿重号拒绝保存，存量重号绑定回退新默认；修 `matchAction` 未规范化导致 `Ctrl+C` 匹配失败 | 已实现 |
| F-163 (B2) | 快捷键验收矩阵 | `test:acceptance` 内逐条真机按键：侧边栏 15/15、独立窗 15/15、PiP 浮窗真实打开并可操作、主页 `←` 消息桥、跨簿重号 0 | 已验证（真机） |
| F-163 (C) | 本地音乐文件选择器 | 文件选择器 + 隐藏 `input[accept=audio/*]`；`createObjectURL` 会话地址存内存、`pagehide` 回收；配置只存元数据（`source=file`、`url=""`、`fileName`）；拒绝 `file:`/`blob:`/`data:`/http；刷新后「需重新选择」；三态文案区分 | 已实现（真机实测 blob 播放 + 刷新失效） |
| F-163 (D1) | 搜索防抖共享 | `createSearchDebouncer(run, 120)` 主壳/独立窗/PiP 统一复用，序号自增防旧渲染覆盖，清空输入即时 `flush` | 已实现 |
| F-163 (D2) | 主页去重 | 移除右栏「站点分组」统计卡与死绑定/样式；分类数量改为「常用网址」设置分页一行摘要，主页分类选择只剩中栏 chip | 已实现 |
| F-163 (D3) | 天气权限四态 | `geoPermissionState()` + `weather.geoPermissionText()`：granted/denied/prompt/unknown；denied 给浏览器/系统权限恢复步骤 + 手动城市，不承诺扩展内重新授权；状态行不依赖天气请求结果 | 已实现（真机四态实测） |
| F-163 (D4) | 便签边界 | 「到期高亮，仅在主页打开时可见，不会发送系统通知」；无 notifications 权限、无 chrome.alarms、无 new Notification | 已实现 |
| F-163 (D5) | 公开候选音源 | `MUSIC_CANDIDATES` 4 条（78rpm 公共领域 / netlabels CC / etree 现场 / Radio Browser 目录），带来源+许可+说明，链接 `P+host` 拼接不硬编码；不默认自动播放 | 已实现 |
| F-163 (D6) | 文档口径统一 | 壳设置四分类 vs 主页配置六分页明确区分（module-map / user-guide / requirements-status / test-matrix） | 已实现 |
| F-163 (E) | 性能复核与清理 | 50/200/500/1000 四档 p50/p95（选中/折叠/点击/搜索含防抖）、tabs.query、storage.set、favicon 去重；清理右栏统计卡/死绑定/旧别名；`bootAlign` 按任务书保留 | 已实现（真机实测） |

- 交付物：`docs/history/exec/2026-11-29_REVIEW_9CE854A_EXEC_REPORT.md`；新增 `features/46_2026_11_29_review_9ce854a.feature`（11 场景）；证据 `evidence/perf-visual-audit.json`、`evidence/acceptance-audit.json` 与两张主页截图。
- BDD 场景总数：**407/407 PASS**（396 → +11）。门禁 constraints/compliance/format:check/committer/contrast 0 命中；真机 Chromium E2E 全绿；`test:perf-visual`、`test:acceptance` 均 PASS。
- 红线：无新增权限、未注入内容脚本、未读书签/历史、无 C11/C12 白名单变更、未引入 IndexedDB、未接入版权保护音乐平台、未硬编码外部 URL 字面量。
- 未真机验收风险：系统级快捷键抢占、`sidePanel.open` 手势弹窗、本地音频真实出声/进度、第三方 iframe CSP 与自动播放、远程壁纸真实超时、Gist 真实备份、SW 重启后定时备份、1000 标签折叠 p95≈170ms 的可感知卡顿（本轮按任务书不预重写渲染架构）。

## 27. 2026-12-01 固化决策 M1：跨窗口定位 / 内部页采集 / openOnly 过滤（TH-PLAN-2026-12-01-03，基于 `2138fa9`）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| P0-1 | 定位跨窗口 | `locateActiveTab` 改 `perfTabsQuery({ active: true })` 全量查询（不再 `currentWindow` 限定）；自身三页（OWN_PAGE_RE）从候选排除；`chrome.windows.getAll()` 的 `focused`/`type` 链式选择：聚焦普通窗口 → 任意聚焦窗口 → 首个非自身候选；唯一激活页为自身页时提示「请先点击要定位的网页」；tabId-only 反查不变 | 已实现（BDD 契约；真机多窗口激活待 M4 批真机复验） |
| P0-5 | 内部页采集契约 | 语义自 2026-11-24 L3 已实现（`OWN_EXT_PAGES` 只排自身三页，chrome:///file:///他扩展页可采集，纯内部页窗口参与配对，pendingUrl 判定）；本批补 BDD 契约固化 + `isCollectibleTab` 别名导出（= `isWebUrl`） | 已固化（BDD） |
| D4 | 只看已打开（openOnly） | 快捷栏新增 `btnOpenOnly`（sidebar/window 两模板覆盖三端，`aria-pressed` + active 高亮）；`DEFAULT_SETTINGS.openOnly:false` 跨会话持久；本端 `saveSettingsPatch({openOnly})` + 他端 storage.onChanged(settings) 订阅同步按钮态与视图；`editOp.openOnlyFilter` 纯函数：打开叶子及祖先保留、关闭叶子与空容器隐藏、空集透传、不改模型不清 tabId；`render()`/`renderView()`/`updateCollapsedNode` 三条渲染路径统一接入，搜索遵循过滤后视图；统计栏跟随过滤视图；openOnly 态下 storage 变更走整树刷新防增量重建穿透过滤 | 已实现（BDD 契约） |
| 快捷栏 | 图标序变更 | `features/02_shell.feature` FR-005/FR-006 两场景更新：locate,toggle-all,links,**open-only**,trash,history,fullscreen,theme(,pip) | 已更新 |

证据：`npm test` 436/436（430→436，`features/48_2026_12_01_decisions_filter.feature` +6）；门禁与本批提交记录见 `docs/history/exec/2026-12-01_DECISION_SIDEBAR_MERGE_PLAN.md` §执行记录。

## 28. 2026-12-01 固化决策 M2：星标收藏 / 新标签页接管状态与意图（TH-PLAN-2026-12-01-03 第 2 批，基于 `d9db3ce`）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| D2 | 星标收藏 | 叶子行星标按钮（空心未收藏 / `.on` 实心高亮已收藏，`aria-pressed`）；`favorite-toggle` 动作按 trim 规范化 URL 比对 `settings.homepage.sites`：未收藏 → `homepage.normalizeSite({title, url, category:"other"})` 入库（分类固定 `other`，不推断），已收藏 → 仅移出收藏、模型叶子保留；同 URL 去重；无 URL 待导航叶子禁用并提示「待导航标签暂无链接，不可收藏」；不调用 chrome.bookmarks/history；`favoriteUrls()` 派生集合注入四条渲染路径，onChanged 常用网址集合变化跨端同步 | 已实现（BDD + 真机 E2E） |
| D1 | 新标签页接管状态/意图 | 设置「外观/扩展内部主页」区新增状态行：`chrome.runtime.getManifest()?.chrome_url_overrides?.newtab` → 已接管/未接管（manifest 未声明）/不可用；`#newtabOverrideSwitch` 仅持久化 `homepage.newtabOverride` 意图偏好（`normalizeHomeConfig` 保留字段、默认 false = 不默认开启）；文案明确 MV3 manifest 静态声明、运行时无法动态开关、需 manifest 声明 + 重载扩展生效；既有「打开主页并配置」入口保留；本轮不改 manifest | 已实现（BDD + 真机 E2E 状态=未接管） |
| 修复 | 接线缺口 | 实施中发现两处缺口并以契约固化：(1) 主页面与 PiP 宿主两套树区事件委托均需显式星标分支（缺失则点击无响应）；(2) `normalizeHomeConfig` 固定返回形状会静默丢弃 `newtabOverride`（已补字段） | 已修复（BDD/E2E 固化） |

证据：`npm test` 440/440（436→440，`features/48_2026_12_01_decisions_filter.feature` +4）；真机 E2E PASS（星标 aria-pressed 翻转 + category=other 恰 1 条 + 移出不删叶 + 接管状态「未接管」+ 意图持久化）；门禁与本批提交见 `docs/history/exec/2026-12-01_DECISION_SIDEBAR_MERGE_PLAN.md` §执行记录 M2。

## 29. 2026-12-01 固化决策 M3：设置表单规范 / 侧边栏响应式（TH-PLAN-2026-12-01-03 第 3 批，基于 `01689fe`）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| P0-4a | 导入块竖线整改 | 「通用导入」块改用 `plain-block`（仅纵向间距，无左侧竖线）；竖线分组语义（`.sub-block`）专属备份卡片内部配置块（localBackupSub/ghBackupSub 保留） | 已实现（BDD） |
| P0-4b | 添加常用网址单表单 | 新增 `dialog#siteAddDialog`（名称 + 网址一次填写提交），替代原连续两个 `window.prompt`；复用 `normalizeSite` 入库；缺协议经 `SITE_URL_PROTOCOL` 拼接常量自动补 `https://`（规避 C12 硬编码 URL 红线）；`new URL()` 校验仅放行 http/https，非法输入 toast 拒绝 | 已实现（BDD） |
| P1-2 | 侧边栏响应式（D6） | `.side` 解除 `max-width: 420px`（2026-11-25 约定废止），`min-width: 0` 收缩链（含直接子元素），窄面板无横向溢出；`bindWidthBuckets()` 以 `ResizeObserver` 观察 `#side` 宽度写 `w-narrow`（<320，收起 `.d` 描述文案）/`w-normal`（320–479）/`w-wide`（≥480）三档，档位类写在 `documentElement`（设置面板 `.modal` 覆盖层不是 `#side` 后代——真机实测发现后修正）；`typeof ResizeObserver` 守护降级；winmode 独立窗口手柄契约不变 | 已实现（BDD + 真机 MCP 核验 280/360/480/640px 两宿主） |

证据：`npm test` 444/444（440→444，`features/49_2026_12_01_settings_sidebar.feature` +4）；门禁 constraints/compliance/committer/contrast/format:check/`git diff --check` 全绿；真机 E2E PASS；真机宽度分档矩阵与描述收起复验见 `docs/testing/test-matrix.md` M3 增量小节与本计划 §执行记录 M3。

## 30. 2026-12-01 固化决策 M4：网易云外链解析 / 音频互斥 / D5 统一失败文案（TH-PLAN-2026-12-01-03 第 4 批，基于 `306e9f0`）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| P1-1a | 网易云 outchain 解析 | `parseMusicEmbed` 网易云分支：解析 type/id/height，接受现代格式（type 在 query）与旧格式（type 在路径段）并统一归一化为 `outchain/player?type=<t>&id=<id>&auto=0&height=<h>`；缺 id 拒绝；auto 一律归 0；高度白名单 32/66/90/166/300 回落 66；custom 分支独立保留。真机核验先行：旧格式已 302→404 失效，现行 player 格式跨域 iframe 完整渲染（no-referrer 复验通过） | 已实现（BDD + 真机 MCP 核验） |
| P1-1b | 音频/外链互斥 | 播放本地曲目移除外链 iframe；嵌入外链前暂停本地音频；用户暂停且无连播时恢复外链嵌入；自动连播/单曲循环路径不恢复。外链 iframe `loading="lazy"` 契约保持 | 已实现（BDD） |
| D5 | 外链失败统一文案 | 失败兜底区统一展示「链接失效，无法加载」+「在新标签打开」按钮（沿用 fallbackUrl || embedUrl）；8 秒 load 超时判失败逻辑不变 | 已实现（BDD） |

证据：`npm test` 450/450（444→450，`features/50_2026_12_01_m4_netease_d5.feature` +6）；门禁 constraints/compliance/committer/contrast/format:check/`git diff --check` 全绿；真机 E2E PASS；MCP 真机核验记录见 `docs/testing/test-matrix.md` M4 增量小节与本计划 §执行记录 M4。

## 31. 2026-12-02 下一阶段全量批次：过滤闭环 / 快捷栏补全 / 定位高亮 / 天气诊断 / 新标签指引 / 网易云平台化（TH-PLAN-2026-12-02-01，基于 `967c6b9`）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| P0-1 | openOnly 过滤闭环 | `openOnlyFilter` 空集返回空视图（修复透传缺陷）；`visibleModel(m,{searchQ,openIds,openOnly})` 统一「先搜索后 openOnly」组合口径，四处渲染路径（局部展开/主渲染/搜索局部展开/存储重建）全部收口；`orderedLeafIds()` 键盘导航与相邻删除只走可见视图 | 已实现（BDD） |
| P0-2 | 快捷栏开窗方式 + 手动刷新 | `btnOpenMode` 单按钮前台/后台循环（aria-pressed 反映后台态，设置面板 `openModeToggle` 同源）；`btnResync` 手动刷新（queryRealWindows→syncBrowserSnapshot，有变更落库并区分提示） | 已实现（BDD） |
| P0-3 | 定位高亮 | 定位命中：祖链展开 → scrollIntoView → `.locate-highlight` 强高亮 2 秒自动清除（m2.css 呼吸动画 + `prefers-reduced-motion` 静态降级）；定位失败不加高亮、普通单击不触发 | 已实现（BDD） |
| P0-4 | 天气定位诊断 | `geoDiagnosticMessage({reason})` 五类文案（无 API/权限拒绝/服务不可用/超时/未知）；`requestLocation` 增加 `permissions.query({name:"geolocation"})` 预检、err.code 与同步抛错兜底；文案保留冻结口径 | 已实现（BDD） |
| P0-5 | 新标签指引卡 | 设置面板「新标签页接管指引（三步）」plain-block + 隐身窗口/企业策略限制说明；四按钮（扩展管理页/扩展主页/测试新标签/重新检测）；`getManifest` guarded 读取，失败显示「不可检测（无法读取 manifest）」 | 已实现（BDD） |
| P1-1 | 网易云适配（ext-locked） | MCP 真机先核验：type=4 歌单外链可渲染（height 430 入白名单）、详情接口无 CORS → 外链模式我方 prev/next/seek/list/lyrics 置灰 + `#homeMusicExtLockNote` 说明，Mini/Normal 可用；iframe 失败超时 8s→20s 且 load 事件清计时器 | 已实现（BDD + 真机 MCP 核验嵌入渲染） |
| P1-2 | 平台候选分组 | `MUSIC_PROVIDER_CANDIDATES`：netease 单曲+歌单（selfTest 标注）、archive 嵌入；soundcloud/spotify/custom 无预置直链（不编造未核验地址）；`#musicProviderCandidates` 随平台切换重绘 + 一键填入并提示核对许可 | 已实现（BDD） |
| P1-3 | 本地音乐边界 | `normalizeMusicTrackUrl()`：file/blob/data 会话协议拒绝、本地绝对路径拒绝（浏览器安全模型）、http/https 通过；`saveMusicTrackForm` 入库前先过边界校验 | 已实现（BDD） |
| P1-4 | 宽度矩阵复核 | 真机 MCP：window+sidebar 双宿主 280/360/480/640/720px → w-narrow/w-normal/w-wide 分档正确、零横向溢出 | 已验证（真机截图） |
| P1-5 | 性能/死代码 | `visibleModel` 收敛 4 处重复组合逻辑；存储变更增量重建短路守卫沿用；本批次无遗留死代码 | 已复核 |

证据：`npm test` 470/470（450→470，features 51 +8 / 52 +5 / 53 +7）；`npm run test:e2e` PASS；constraints 0；compliance 0；committer 唯一；contrast PASS；format:check PASS；`git diff --check` 干净；宽度矩阵截图见 `docs/testing/test-matrix.md` 本节。待真机复核：网易云单曲逐首播放权（VIP/区域）、系统定位权限拒绝链路、manifest 声明后的新标签接管重载验证。

## 32. 2026-12-02 第二批：定位高亮修正 / openOnly 闭环收口 / 网易云队列适配器（TH-PLAN-2026-12-02-02，基于 `abe15cf`）

| 项 | 内容 | 状态 | 证据 |
| --- | --- | --- | --- |
| 定位高亮选择器修正 | `.leaf.locate-highlight`（叶子直选）+ `.node.locate-highlight > .node-row` 双写；reduced-motion 降级 | BDD 已验证 + 真机已验证（双主题截图） | features/54；/tmp/hl-theme-*.png |
| openOnly 空态提示 | 「当前没有已打开网页。关闭「只看已打开」可查看离线标签。」；动态 title；过滤视图选中校正 realignSelectionToView | BDD 已验证 + 真机已验证 | features/54 |
| 定位被过滤隐藏可诊断 | 显式 toast「目标被当前过滤视图隐藏：…」先于高亮，杜绝静默失败 | BDD 已验证 | features/54 |
| 网易云队列适配器 | `src/core/music-provider/netease.js`（解析/规范化/队列转换/SW fetch）；SW `netease-playlist-detail`；会话队列 prev/next 模回绕；按曲目单曲 outchain iframe 回退（auto=0）；拉取成功自动启用卡片并进入队列 | BDD 已验证 + 真机已验证（歌单「先空着」3 首、下一曲切换、列表高亮） | features/55；/tmp/queue-*.png |
| 网易云可选主机权限 | `optional_host_permissions` += `https://music.163.com/*`；contains→request（用户手势）→ 拒绝可读提示不静默 | BDD 已验证；真机弹窗交互待用户桌面复核（Xvfb 无法渲染气泡） | features/55；plan §6.3 |
| 主宿主快捷栏绑定缺陷修复 | btnOpenOnly/btnOpenMode/btnResync 主/侧宿主个体绑定（此前仅 PiP 分发） | BDD 已验证 + 真机已验证 | features/54 |
| 设置动作行换行修复 | `.modal-actions` nowrap+flex-end 窄屏溢出（首按钮 x=-62 不可点）→ wrap；旧单行契约修订 | BDD 已验证 + 真机已验证 | features/55 |
| 拉取守卫解析链路修复 | 守卫改用 parseNeteaseOutchain（旧代码读 parseMusicEmbed 不存在的字段恒失败） | BDD 已验证 + 真机已验证 | features/55 |
| 队列模式四态收敛 | 队列模式不算空态（空态提示不再与播放器同屏）；不可直播队列 ext-locked 置灰非队列控件 | BDD 已验证 + 真机已验证 | features/55 |
| 天气无 API 文案 | 「当前插件宿主不支持浏览器定位」 | BDD 已验证 | features/55 |
| 全屏占位 | 两宿主 disabled + title「全屏卡片视图待实现」 | BDD 已验证 | features/54 |

限制与口径：歌曲级播放权限（VIP/地区）未逐一验证；音频直链在本环境不可获得（接口无 CORS、media 外链 302→404），会话队列一律走按曲目 outchain iframe 回退（audioUrl 字段为原生音频预留）。已知非缺陷杂音：网易云 iframe 跨源访问父窗口产生浏览器级 SecurityError（不影响渲染与交互）。

## 33. 2026-12-02 第三批：三端一致性复制粘贴与主页快捷添加（TH-PLAN-2026-12-02-03，基于 `b105498`）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| C1 | PiP 容器复制选择器 | `getNodeHolder(target)`：叶子取自身，容器由 `.node-row` 回溯 `.node`；主宿主与 PiP 共用，删除读 `node-row.dataset.id` 的错误写法 | 已实现（BDD） |
| C2 | PiP 快捷键注册表 | `dispatchPanelAction(action, e, host)` 统一分发；两端 keydown 均 `keymap.matchAction` → 分发，输入框守卫保留；PiP 删除后按宿主视图重对齐选中 | 已实现（BDD） |
| C3 | PiP 整行折叠 | PiP 点击委托补 `.node-row` 整行折叠（`data-target` → `toggleLocal`），行内按钮先返回不误折叠 | 已实现（BDD） |
| C4 | 剪贴板兜底与错误分类 | `copyToClipboard(text, api, doc)`：`writeText` → textarea + `execCommand('copy')` → 四类可读错误（不支持/权限拒绝/未聚焦/未知）；PiP 用自身 document 兜底 | 已实现（BDD） |
| C5 | 粘贴口径 | 输入框保留原生 Ctrl+V；不申请 `clipboardRead`；树内一键粘贴留待权限口径单独确认 | 已实现（口径定稿） |
| C6 | 工具栏动作收敛 | `runToolAction(act, host)` 单一实现，三宿主快捷栏按 `data-act` 委托；主宿主删除逐按钮独立监听（避免双执行） | 已实现（BDD） |
| 新增 | 快捷栏「主页」按钮 | 定位右侧 `#btnHome`（`data-act="home"`）；`homepage.resolveHomeTargetWindow` 解析选中节点所属顶层窗口，`addTabToContainer` 加入主页标签；未选中给可读提示 | 已实现（BDD + E2E 接线） |
| O2 | 删除后选中重对齐 | 随 C2 收口：`neighborLeafIdAfterRemove(orderedLeafIds(host))` 按宿主视图序落点 | 已实现（BDD） |
| O3 | 无网址叶子不复制空链接 | `formatCopy` 过滤无 URL 叶子；单叶子 toast「该标签没有网址，不可复制链接」；整组/整窗提示跳过条数 | 已实现（BDD） |
| O4 | 全屏占位 | 两宿主 `disabled` + title 注明待实现，共享分发保留可读 toast | 已实现（BDD） |

证据：`npm test` 508/508（496→508，`features/56_2026_12_02_three_host_copy_home.feature` +12）；`npm run test:e2e` PASS（快捷栏新序 + 主页按钮接线）；constraints/compliance/committer/contrast/format:check 全绿。限制：PiP 内文档失焦时 `execCommand` 兜底同样失败，如实提示聚焦；树内一键粘贴未做。

## 34. 2026-12-02 第四批：定位候选兜底、主页回退与标签悬浮（`ecf9a62` 复核）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| 2.3-a | 定位候选降级 | 新增 `core/locate.js#chooseLocateTarget`：active 全是自身工具页时不再放弃，改取全部打开标签中 `lastAccessed` 最大的真实网页（`reason=recent-fallback`）；仅降级路径才做全量查询 | 已实现（BDD + 真机） |
| 2.3-b | 定位排除口径 | 排除改为「页面身份」——`isOwnToolPage(url)` 只排除 `window/home/sidebar` 三页；不按窗口排除，工具窗口内的真实网页仍是候选；shell 内联正则与候选排序删除 | 已实现（BDD） |
| O1 | 主页无选中回退 | `resolveHomeTargetWindow` 未选中/节点已删 → `m.windows[0]`；模型为空 → `null`，由 `runToolAction("home")` 先建窗口节点再走 `addTabToContainer` 离线建窗兜底；删除「请先选中」拦截提示 | 已实现（BDD + E2E + 真机） |
| O9 | 标签悬浮信息 | 新增 `render.leafTooltip(t)`：`标题\n完整 URL`（不截断）；无网址显示「待导航标签，暂无网址」；`.leaf` 行输出 `title`（`escapeHtml` 转义）；三端共用 `leafRow` 单一实现 | 已实现（BDD + 真机） |
| O2 | PiP 刷新时效 | 实测 Document PiP 随 opener 关闭而关闭，「PiP 单独存活」不成立，保留 `pipRefresh` 桥接，不新增独立 `chrome.storage.onChanged` 订阅（避免双刷） | 已核验（真机） |
| O6 | 侧边栏宽度矩阵 | 280/320/360/480/640/720px 六档实测：页面级横向溢出均 0；280/320px 快捷栏自身横向滚动 64/24px（`overflow-x:auto`，可滚动不裁剪），360px 起铺满 | 已核验（真机） |

证据：`npm test` 517/517（508→517，`features/57_2026_12_02_locate_fallback_tooltip.feature` +9）；`npm run test:e2e` PASS；constraints/compliance/committer/contrast/format:check 全绿。限制：O3 天气定位需有系统定位服务的真实桌面环境签核；O4 网易云 `type=4` 队列真实播放待人工听感核验；O7/O8 未做。

## 35. 2026-12-02 第五批：新标签接管检测跨窗口（O10）与定位高亮可读性（O11）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| O10 | 接管检测取错标签 | 新增 `core/newtab.js`：`isHomePageUrl` 按主页 URL 身份比对（容忍 `?`/`#`），`detectHomeTakeover(tabs, homeUrl)` 跨窗口扫全部标签、优先 active 再取 `lastAccessed` 最大；`shell.js` 检测改 `chrome.tabs.query({})`，主页地址复用 `HOME_PAGE_PATH`，提示改为「已找到扩展主页标签，接管生效」/「当前没有扩展主页标签，接管未生效」 | 已实现（BDD + 真机） |
| O11 | 定位高亮文字可读性 | 高亮仍只加 `--accent` 描边与 `--accent-bg` 呼吸背景，不改行内文字色；实测深色 9.26:1、浅色 11.69:1（均远超 4.5），深浅主题截图无压盖；新增不变量断言：高亮块不得出现 `color:`、对比度门禁必须覆盖 `fg1`/`accent-bg` | 已核验（真机 + BDD 锁定） |

证据：`npm test` 523/523（517→523，`features/58_2026_12_02_newtab_detect_highlight.feature` +6）；真机：有主页标签时「接管生效」、关闭后「接管未生效」；constraints/compliance/contrast/format:check 全绿。

## 36. 2026-12-02 第六批：置顶小窗定位根治 + 存量问题闭环（2026-12-02 提示词）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| P1 | PiP 定位根治 | `chooseLocateTarget` 增 `preferActive`；PiP 传 `false` → 放弃 active，全量真实网页按 `lastAccessed` 倒序取最近一条；排除插件工具页 + 空白页 + 无 tabId 项；侧边栏/独立窗保持 active 优先，文案区分依据 | 已实现（BDD + 真机） |
| P2 | 高亮文字色 | 高亮块显式 `color: var(--fg1)`：深色近白 / 浅色近黑，token 驱动不硬编码；实测 9.26:1 / 11.69:1 | 已实现（BDD + 真机） |
| P3 | 开关启动态同步 | 抽出唯一入口 `syncQuickbarToggles()`，在启动收尾、新宿主创建、面板填充、设置变更四处调用；修复「开启后刷新，过滤生效但按钮显示为关」 | 已实现（BDD + 真机） |
| P4 | 网易云分享链接 | `parseNeteaseOutchain` 支持 `/playlist?id=`、`#/playlist?id=`、`/song?id=`、`/playlist/<id>`；`playlist`→type 4、`song`→type 2；歌手页/站外仍拒绝 | 已实现（BDD + 真数据） |
| P5 | 网易云封面协议 | 新增 `normalizeCoverUrl`：协议相对补全、明文协议升级、安全协议不动；曲目与歌单封面共用，修复扩展页封面被混合内容拦截 | 已实现（BDD + 真数据） |
| P6 | 折叠/展开性能 | 真机测量：折叠只重建目标 `.node-children`，`#spBody` 顶层节点零替换（`replacedTopLevelNodes: 0`），三端同源 | 已核验（真机） |

证据：`npm test` 536/536（528→536，`features/59` + `features/60`）；`npm run test:e2e` PASS；constraints/compliance/contrast/format:check 全绿。真数据：`playlist?id=971200264` → 名称「先空着」/3 首/封面 https/首曲 257s（fee=0 免费曲）。限制：音乐音频播放需真实浏览器授予可选主机权限，待人工听感签核；Document PiP 内 `chrome.tabs` 无法被 Playwright 读取，PiP 证据取自 DOM。

## 37. 2026-12-03 模型层工具页守卫与脏叶子清理（`ecf9a62` 复核 P0-3）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| P0-3 | 模型层工具页被补成叶子 | `align.js` 新增 `collectibleTabs()`：`syncWindowTabs` 的 `openIds`、两遍循环、锚点选择只读可采集标签；反向校验 `byTabId` 同样只认可采集标签（工具页 tabId 不再算「还开着」）；新增 `pruneToolPageLeaves()` 清理历史误收叶子——无备注删除、有备注只解绑；`bootAlign` 降级路径同步清理 | 已实现（BDD） |
| P0-3-a | 工具页深链漏判 | `OWN_EXT_PAGES` 三个正则补 `(\?.*\|#.*)?$`，与 `locate.js#OWN_TOOL_PAGE_RE` 同口径；`sidebar.html?from=quickbar#/list`、`window.html#settings` 不再被当成普通网页 | 已实现（BDD） |

证据：`npm test` 542/542（536→542，`features/61_2026_12_03_align_toolpage_guard.feature` +6）；`npm run test:e2e` PASS；constraints/compliance/committer/contrast/format:check 全绿；GitHub CI run 47112613075（`test` + `e2e` 双 job success）。限制：真机视觉确认（独立窗 + 侧边栏同时开启后树上无自身页）建议手工扫一眼；模型层不变量已由 BDD 锁定。详见 `docs/history/exec/2026-12-03_TOOLPAGE_GUARD_EXEC_REPORT.md`。

## 38. 2026-12-04 顺序双向同步 / 三端同步 / 链接编辑（`f96b34a` 批次）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| P0-1 | 标签顺序与浏览器双向同步 | 新增 `core/order.js`：`alignLeafOrder`（按 index 重排含组内叶子 + 邻近分组吸附，离线叶子槽位不动，已在组内的叶子不换组）、`browserOrderOf`（DFS 顺序）、`targetBrowserIndex`（拖拽目标 index）；SW 快照同步、UI 启动归类、手动刷新三处调用；同窗口单标签拖拽改调 `chrome.tabs.move(tabId,{windowId,index})`，回滚记录原 index | 已实现（BDD + E2E 冒烟） |
| P0-2 | 三端同步与手动刷新 | `refreshAllHostViews` 唯一刷新入口（打开态 + 渲染 + 同源 PiP）；`broadcastRefresh` 走 `tabharbor:refresh` 消息，接收端 80ms 去抖且本地刷新不反向广播；`manualResync` 重查真实窗口/全量标签 → 快照同步 → 顺序对齐 → 保存 → 广播 | 已实现（BDD + 真机冒烟） |
| P1-1 | 叶子修改网页链接 | 叶子行 `data-act="edit-link"` 链条图标（与重命名独立）；`#modalLink` 弹窗（预填/回车/Esc/错误就地提示，窗口 + 侧边栏 + PiP 骨架）；`edit-op.normalizeLinkUrl` 规范化与协议白名单；已打开走 `tabs.update`、未打开只改模型 | 已验证（BDD + 真机 E2E） |
| R1 | 定位反查二次校验 | `locate.pickLocateLeaf`：tabId 反查后再校验页面身份，工具页叶子不作为定位目标；`locateActiveTab` 两处反查统一走它 | 已实现（BDD） |
| P1-2 | 音乐播放 | 按文档要求暂缓：未改 provider/播放器，未新增权限；后续输入条件（m3u8、apikey 明文、域名白名单）已记入执行报告 | 已隔离（零改动确认） |

证据：`npm test` 569/569（552→569，`features/62` +10 / `63` +5 / `64` +8 / `65` +4 中部分为静态契约场景）；`npm run test:e2e` PASS（新增修改链接真机段）；constraints/compliance/committer/contrast/format:check 全绿；GitHub CI run 47289126877（`test` + `e2e` 双 job success）。真机取证：同窗口拖拽 `c` 到 `a` 后浏览器标签条 `a,c,b` 与模型顺序一致（`chrome.tabs.move` 生效）。限制：顺序同步的多标签真机手感待手工确认；分组吸附会使紧贴分组的松散叶子被吸回组内（拍板口径的副作用）。详见 `docs/history/exec/2026-12-04_ORDER_SYNC_LINK_EDIT_EXEC_REPORT.md`。

## 39. 2026-12-04 嵌套分组内新开标签归位（`7d29643` 复核）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| P0-1 | 嵌套子组内的松散叶子吸不回来 | `order.js` 吸附目标分组从「窗口直属」放开到「同窗口任意层级」（`topWindowOf(model, g.id).id === win.id`）；其余口径不变（只吸附直挂窗口的松散叶子、已在组内不换组、离线不参与、不新建组） | 已实现（BDD） |
| P0-2 | 新标签插入即落窗口根、排在数组末尾 | 快照补 `openerTabId`（`shell.js` 两处 + SW 两处映射）；新增 `align.js#resolveInsertAnchor`（opener → active → 浏览器前一个有效标签，候选必须同窗口）；插入改用 `anchor.parentId`，无锚点才落 `win.id` 末尾 | 已验证（BDD + 真机 E2E） |
| P1 | 吸附/插入后可能产生跨窗口归属或环 | `alignLeafOrder` 动过树时跑 `validateTree({fix:true})` 并返回 `invariant`；`absorbed`/`reordered` 改为真实计数（槽位换叶子/分组才 +1） | 已实现（BDD） |
| 附带 | 游离标签挂靠分支引用未定义 `firstGroup` | 该分支一进入即 `ReferenceError`，被 SW `try/catch` 静默吞掉 → 标签永不入树且无日志；改为锚点父容器优先，无锚点退回首个分组/窗口 | 已修复 |

证据：`npm test` 580/580（569→580，`features/66` 11 场景；`features/20` 一个场景按新口径重写）；`npm run test:e2e` PASS（新增真机段：播种 `w_nest > g_nest1 > g_nest2`，带 opener 开新页 → 新叶子 `parentId=g_nest2`，reload 后不回退）；constraints/compliance/committer/contrast/format:check 全绿；GitHub CI run 47303865294（`test` + `e2e` 双 job success，提交 `59d2f90`）。口径变更：锚点在组内时新叶子挂进该组（原「一律落窗口末尾」是新标签掉树底的成因）。与文档差异：锚点顺序把 opener 提到 active 之前（后台开标签时 active 常在别的组，先取 active 会挂错组）。详见 `docs/history/exec/2026-12-04_NESTED_GROUP_NEW_TAB_EXEC_REPORT.md`。

## 40. 2026-12-04 吸附收敛 / 整组拖拽 / 单一写者（`54821b3` 复核）

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| P0 | 吸附过度（拖出组被回吸、级联吞并） | `order.js` 吸附改强信号：前后邻**同属一个分组**才吸附；补入路径打 `AUTO_INSERTED_FLAG`，只对带标记的新叶子允许单侧吸附；`alignLeafOrder` 末尾与 SW 落盘前各清一次标记。口径不变：只吸附直挂窗口的松散叶子、已在组内不换组、离线不参与、不新建组、不跨窗口 | 已验证（BDD + 真机 E2E） |
| P1 | 整组/多标签拖拽一律移到最前、回滚无效 | 新增 `order.js#targetBrowserIndexBatch`（DFS 连续 index 序列）；shell 多标签分支按计划逐个 move（用返回的真实 index 推进）；移动前记录 `{tabId,windowId,index}`，失败逐个还原并提示「N 个标签未能还原到原位置」 | 已实现（BDD 纯函数 + 静态接线） |
| P2 | SW 与 UI 双写模型顺序 | 顺序对齐与落盘唯一写者收敛到 SW（`runResync`）；UI 走 `tabharbor:resync`（`reply:true`）→ `reloadModelFromStore` → 重渲染；启动同步/手动刷新/定位兜底均不再由 UI 落盘，降级路径只就地同步不落盘、不做顺序对齐 | 已验证（BDD + 真机 E2E） |
| P2 | `browserOrderOf` 依赖 `open === true` | 改为 `tabId != null` 判定（open 仅作展示态），刚打开的叶子也能算出拖拽落点 | 已实现（BDD） |
| P2 | 链接内部空格提示笼统 | `normalizeLinkUrl` 首尾空白照常 trim，内部空白提示「链接不能包含空格，请复制完整地址」 | 已实现（BDD） |
| 性能 | 每次同步两次全量 `JSON.stringify` | `alignLeafOrder` 改按 `absorbed/reordered` 计数判定 changed（本函数只改 parentId 与数组槽位），省掉两次全量序列化；`syncBrowserSnapshot` 的序列化与全树 `validateTree` 留待取样 | 已实现（BDD 全绿） |

证据：`npm test` 589/589（580→589：`features/62` 净 +3、`63` +1、`67` 新增 5）；`npm run test:e2e` PASS（新增真机段：拖出组的散叶经 SW 同步后仍直挂窗口 + 应答通道 + `_autoInserted` 不入库）；constraints/compliance/committer/contrast/format:check 全绿；GitHub CI run 47309021877（`test` + `e2e` 双 job success，提交 `91fa1b8`）。结构限制：容器内「组恒在前、散叶恒在后」，顶层组无法拖到散叶之间（需产品先决定是否允许交错、渲染改合并序列）；整组/跨窗口真机拖拽未自动化，按报告清单手工复核。详见 `docs/history/exec/2026-12-04_ABSORB_SINGLE_WRITER_EXEC_REPORT.md`。

## 41. 2026-12-04 GitHub 加速集成（来源：ai-tools/proxy/cloudflare-github-proxy/extension）

> 已定口径（用户拍板）：只支持 `*.workers.dev`（不做自定义域名）；`passBackup` 默认关；
> 集成后下线独立扩展（ai-tools 仓库该目录标 deprecated，不再维护双轨）。

| 编号 | 项 | 落地内容 | 状态 |
| --- | --- | --- | --- |
| P0 | 纯函数层 | `src/core/gh-proxy.js`【新增】：`normalizeProxyHost`（只接受 `*.workers.dev`）、`validateProxyKey`（32 位 hex）、`normalizeGhProxyConfig`（字段白名单）、`buildProxyRules`（号段 9101–9105，resourceTypes 不含 websocket）、`authUrlOf`、`proxyStateOf`（off/invalid/unauthorized/error/active）、`toStoredGhProxy` / `sanitizeGhProxyForExport`。零 DOM、零 chrome API、零网络 | 已验证（BDD） |
| P0 | DNR 薄封装 | `src/core/gh-proxy-dnr.js`【新增】：`applyProxyRules` / `clearProxyRules`（只删 9101–9105）/ `readAppliedRules` / `syncProxyRules` / `hasProxyHosts` / `requestProxyHosts`，全部 try/catch 回传 `{ok,error}` | 已验证（BDD） |
| P1 | 设置分区 | 设置「备份」分类新增「GitHub 加速」卡片：总开关、代理地址（含恢复默认）、Cookie/路径模式、PROXY_KEY（password）、五通道开关、打开认证页、`passBackup` 开关（默认关）、状态徽标（已生效 N 条 / 未授权 / 配置不完整 / 规则应用失败 + 重新应用）；侧边栏/独立窗/PiP 三端复用同一 DOM 与绑定 | 已实现（BDD 静态契约 + 真机加载） |
| P2 | 权限 | manifest 仅新增 `declarativeNetRequest`（permissions）与 5 个 host 权限（`optional_host_permissions`：github.com / raw / gist / codeload / `*.workers.dev`）；UI 走 `chrome.permissions.request`，用户拒绝即保存配置但不写规则、状态「未授权」，不影响其它功能 | 已实现（真机：动态规则写入成功，Chrome 仅在授权后执行重定向） |
| P2 | passBackup | 关闭时规则 `condition.excludedInitiatorDomains` 含本扩展（Token 不经代理）；开启时不含 | 已验证（BDD） |
| P2 | KEY 不出本机 | 导出三路径（明文 JSON / 加密信封 / Gist 上传）统一经 `settingsForExport` 剔除 `ghProxy.key`；导入经 `normalizeImportedSettings` 白名单收敛、KEY 缺失置空 | 已验证（BDD） |
| P3 | SW 写规则 | service worker 启动/安装/设置变更时按配置同步规则（signature 去重；失败不抛异常，不影响标签同步与备份） | 已验证（真机 E2E：写入 4 条 / 关闭清空） |

- 红线口径变更：C12 白名单新增 `github.com` / `raw` / `gist` / `codeload` / `*.workers.dev` 五个域，并豁免 `src/core/gh-proxy.js`——**仅限 declarativeNetRequest 重定向规则与 manifest 主机权限字面量，不是代码主动出站**；代码主动出站仍由 C11 限制在原有四个文件内（gh-proxy 不发起任何网络请求）。
- 待下一版发布说明的两条：① 新权限用途——`declarativeNetRequest` + 5 个 GitHub 域与 Worker 域可选主机权限，仅用于把 5 个 GitHub 域的请求重定向到用户自建 Cloudflare Worker；② 若曾安装独立版 GitHub Proxy Redirector，请先卸载再启用本功能，避免规则叠加导致路径双写。
- 真机边界（诚实声明）：E2E 验证了规则随配置写入/清空与替换目标正确；重定向后的实际网络行为依赖用户自建 Worker 与 host 授权，不在冒烟范围。

证据：`npm test` 608/608（589→608：`features/68` 新增 19 场景）；`npm run test:e2e` PASS（新增真机段：api/raw/gist/codeload 四通道规则写入 + 关闭清空）；constraints/compliance/committer/contrast/format:check 全绿；GitHub CI run 47322343762（`test` + `e2e` 双 job success，提交 `3884df1`，PR #38）。

## 42. 2026-12-04 GitHub 加速启用失败 · 复核修复（来源：根因定位文档）

| 编号 | 问题 | 修复 | 状态 |
| --- | --- | --- | --- |
| P0-1 | UI 启用判定用 `readGhProxyUi`（toStoredGhProxy 投影，无 hostValid）→ hostValid 恒 undefined → 每次开启误报「代理地址非法：undefined」，规则永远写不进 | `applyGhProxyConfig` 改「投影 → 再归一化」：`view = normalizeGhProxyConfig(stored)`，用 `view.hostValid/hostError` 判定与提示 | 已验证（真机） |
| P0-2 | `excludedInitiatorDomains` 含 `chrome-extension://<id>`（含 `:` `/`，非合法域名）→ updateDynamicRules 整批抛错 | 只保留 `[extensionId]` | 已验证（真机：排除域=[extId]，5 条规则真实写入） |
| P1-1 | Cookie 模式不校验 KEY，空 KEY 也出规则 → 重定向 401 | `buildProxyRules` 两种模式都要求合法 KEY；`proxyStateOf` 空 KEY → invalid「Cookie 模式需先填写 32 位 PROXY_KEY 并完成认证」；UI 提示不再谎报「已生效」 | 已验证（真机：空 KEY 0 条规则 + 徽标「配置不完整」） |
| P1-2 | 徽标初次渲染 granted 硬编码 true，开关瞬间闪「已生效 N 条」 | `syncGhProxyFields` 初渲染传 `null`，由异步真实权限/规则数覆盖 | 已实现（真机渲染正确） |
| P1-3 | `hasProxyHosts` 用一次 `permissions.contains` 校验通配域+精确域（AND 语义），只授通配时误判「未授权」 | 拆分判定：GitHub 五域 AND + （Worker 通配域 OR 精确域）；URL 拼接收敛回 `proxyOriginsOf` | 已验证（BDD 三种授予组合） |
| P2-1 | host 输入 change 后不重新申请权限 | change 应用后检测权限覆盖，未授予时主动 `permissions.request` 一次并提示 | 已实现（真机路径可走通） |
| P2-2 | `applyProxyRules` 先删后加失败时号段被清空且不回滚 | 失败后读现状补回缺失旧规则（幂等恢复，回滚失败不掩盖原错误）；错误文案经 messageOf 脱敏（32 位 hex → `***`） | 已验证（BDD：旧规则回写 + KEY 掩码） |

- E2E 取证口径（如实记录）：headless Chromium 无法自动确认 Chrome 原生权限弹窗，真机段在扩展页面上下文把 `permissions.request/contains` 替换为同语义「直接放行」；**declarativeNetRequest 为真实 API**——UI 点击开关 → 9101–9105 真实写入/清空、排除域=[extId]、resourceTypes 无 websocket、Cookie 模式替换目标不含 KEY、空 KEY 徽标「配置不完整」、三端徽标一致。
- 真 Chromium 重定向后的网络行为仍依赖用户自建 Worker + host 授权（环境限制，未在冒烟范围）。
- 连带：原存储驱动 E2E 段配置改为合法 KEY（P1-1 修复后空 KEY 正确出 0 条规则）。

证据：`npm test` 614/614（608→614：`features/68` 复核修复 6 场景）；`npm run test:e2e` 本地三次全 PASS（新增 UI 启用路径取证段）；constraints/compliance/committer/contrast/format:check 全绿；GitHub CI run 47326375974（提交 `990bc34`，PR #38）：`test` job success，`e2e` job 前两次失败、第三次重跑 success——两次失败点漂移（①侧边栏窗口树等待 30s 超时、②「容器加号相邻插入」前置缺已绑定真实窗口），均位于本次未改动的依赖真机窗口自动配对的段，判定为 runner 时序 flake（本地 5 次连跑全绿；`tests/e2e-chromium.mjs:762/769` 的 `waitForFunction` 把 options 误传为 arg 属既有笔误，超时实际走默认 30s）。

## 43. 2026-12-04 GitHub 加速 · 方案 B 落地：默认不代理 github 网页 + pageProxy 开关（来源：地址栏被改写复核文档）

> 结论口径：DNR main_frame 重定向必然改写地址栏（机制限制，webRequest 阻塞在 MV3 已移除且被红线禁用）；
> github.com 的 HTML 被代理会破坏会话 Cookie 作用域 / 同源 fetch / OAuth redirect_uri。
> 选定方案 B：默认只代理 api/raw/gist/codeload 四个数据通道；保留 github 网页通道但拆出
> 「页面加速（实验）」独立开关（默认关，开启需知晓地址栏/登录态代价）。

| 项 | 落地内容 | 状态 |
| --- | --- | --- |
| 默认值收口 | `DEFAULT_GH_PROXY`：`channels.gh=false`、`mode="path"`（Cookie 模式保留并标注第三方 Cookie 拦截风险）；已有配置不被覆盖（存储值经 `toStoredGhProxy` 归一化，仅新装默认值变化） | 已验证（BDD） |
| pageProxy 字段 | 新增 boolean（默认 false）：归一化非法值回退 false；落库投影与导出脱敏均保留（非敏感）；`activeChannelsOf` 对 gh 通道增加 pageProxy 闸——pageProxy=false 时 `buildProxyRules` 只出 4 条（9102–9105），无 `^https://github\.com` 规则 | 已验证（BDD + 真机） |
| 设置页（三端同构） | gh 通道行改名「github 网页（实验 · 会改变地址栏）」+ tooltip；新增「页面加速（实验）」开关行（pageProxy 关 → gh 通道灰显不可开）；路径模式标注（推荐）；Cookie 模式补「浏览器第三方 Cookie 策略可能拦截，导致部分资源 401」 | 已验证（真机 DOM） |
| 提示 | 开关打开成功且规则数 > 0 时 toast 追加「已打开的 GitHub 标签需刷新后生效」；pageProxy+gh 同时生效时徽标旁追加 warn 角标「页面加速中 · 地址栏为代理域名」 | 已验证（真机） |
| 红线 | 未引入 webRequest / cookies / all_urls / content_scripts；未申请自定义域名；未改 Worker 代码 | 已验证（constraints 全绿） |

- 真机取证（`tests/e2e-chromium.mjs` 方案 B 段）：headless 无法自动确认 Chrome 原生权限弹窗，且 **DNR redirect 需真实授予的 host 权限才在网络层生效**——取证段使用 `src/` 测试副本（仅把 6 个可选主机权限提升为 `host_permissions`，load-unpacked 安装即授予），permissions / declarativeNetRequest API 全程真实无 stub。断言输出：默认态 gh/pageProxy off + 路径模式选中；开启 + KEY 后 `getDynamicRules()` **恰 4 条（9102–9105，无 github.com 规则）**；**打开 https://github.com/zeek-zhao/tabharbor 地址栏保持 github.com 不变（核心证据）**；raw 文件 main_frame 落点 `cloudflare-github-proxy.zeek-zhao.workers.dev/raw/`（真实 Worker，HTTP 可达）；对照组手动开 pageProxy + gh → 5 条（9101–9105）且 github.com 地址栏改写为代理域（证明确为机制限制）；关闭总开关 → 9101–9105 全清空；侧边栏/独立窗徽标一致。
- Worker 侧待办（另一仓库 ai-tools，本次未动）：① Cookie 属性（GitHub 页面子资源请求属第三方上下文，可能不带 Cookie → 401）；② 对 raw/codeload 通道响应建议加 `Referrer-Policy: no-referrer`（路径模式 KEY 会经 Referer 外泄给第三方页面）。
- 残余已知限制（知情保留）：路径模式 KEY 进 URL（历史记录/Referer/Worker 访问日志，设置页已披露）；开启加速后已打开的 GitHub 标签需手动刷新；pageProxy 开启期间 GitHub 网页登录态可能失效（已用角标与 toast 提示）。

证据：`npm test` 620/620（614→620：方案 B 新增 6 场景并适配既有 5 条规则断言场景）；`npm run test:e2e` PASS（重写 UI 取证段）；constraints/compliance/committer/contrast/format:check 全绿。

## 44. 2026-12-05 发布前复核收口 + v0.5.0 发版（来源：《TabHarbor 发布前复核与 v0.5.0 发布策略》）

> 基线 `refactor/backup-three-categories` @ `f36eeee`；先修 10 项已知问题（P1×3 + P2×2 + P3×5），
> 再定版本 0.5.0、出 annotated tag。合并路径：分支领先 main 5 提交、main 多 1 docs 提交（已分叉），
> 先 `git merge --no-ff origin/main` 合回 docs 提交，PR 以 merge commit 合入 main。

| 项 | 落地内容 | 状态 |
| --- | --- | --- |
| P1-1 单一写者 | UI `applyGhProxyConfig` 不再直接 `syncProxyRules`，改为落库后 `chrome.runtime.sendMessage({type:"ghProxy:sync"})` 让 SW 统一写并回传 `{applied,error}`；SW 增 `ghProxy:sync` handler（force 重读最新配置）；signature 剔除 lastError 结果字段；无消息通道时降级本地直写。消除快速连点「storage=新配置、规则=旧配置」且 signature 锁死不自愈 | 已验证（BDD 静态契约 + 真机连点 5 次） |
| P1-2 cookie→path 迁移 | `migrateSettings` 内读原始 ghProxy：cookie 且未迁移 → path + `modeMigrated:true`；UI 检测迁移标记 toast 一次并写回 storage 持久化（读时迁移不写库会重复迁移）；显式选回 cookie 不再覆盖。`modeMigrated` 入落库投影与导出（非敏感） | 已验证（BDD + 真机老配置重开面板） |
| P1-3 页面加速联动 | 新增纯函数 `linkPageProxyChannels`：pageProxy 置 true 且 gh 通道关 → 一并开 gh（toast「已同时开启 github 网页通道」）；置 false 不改 channels.gh 存储值 | 已验证（BDD + 真机） |
| P2-1 gh 开关渲染 | `syncGhProxyFields` 中 pageProxy !== true 时 gh 开关强制渲染 off（不再「亮着却被 dim 拦住」），保留 dim 视觉与 toast | 已验证（BDD 静态契约 + 真机） |
| P2-2 权限最小化 | `proxyOriginsOf` 按 `activeChannelsOf` 过滤：pageProxy 关时 github.com 域不申请；`hasProxyHosts` 同步按生效通道 AND + （Worker 通配/精确 OR）判定；页面加速开启时补申请 github.com 权限 | 已验证（BDD + 真机 `permissions.getAll`） |
| P3-1 导入白名单 | `normalizeImportedSettings` 顶层按 `Object.keys(DEFAULT_SETTINGS)` 过滤，未知顶层键丢弃（ghProxy 仍走 `toStoredGhProxy`） | 已验证（BDD） |
| P3-2 权限变更刷新 | SW 监听 `chrome.permissions.onAdded/onRemoved`，强制重建规则并写 `ghProxyPermTick`，UI 订阅后重算徽标 | 已实现（真机 API 路径） |
| P3-3 最低 Chrome 版本 | manifest 新增 `minimum_chrome_version: 101`（DNR `excludedInitiatorDomains` 依赖下限），依据记入 AGENTS §6 | 已验证（BDD） |
| P3-4 空 KEY 导入 | 导入时 ghProxy.key 为空则强制 `enabled:false`，避免「开关亮着却配置不完整」 | 已验证（BDD） |
| P3-5 release 版本校验 | release.yml 增「tag 去 v == manifest.version」校验，不一致直接 fail；必须在 tag 前合入 | 已验证（BDD 静态契约） |

- 真机七步取证（`tests/e2e-chromium.mjs` 方案 B 段扩展，permissions / DNR API 全程真实无 stub）：① 老配置（cookie / gh:true / pageProxy 缺省）写入 storage → 重开面板：UI 展示 path、有迁移 toast、gh 开关 off、徽标不谎报 5 条、storage 回写 path+modeMigrated；② 默认态 gh/pageProxy off + path 选中，开启 + KEY 后恰 4 条（9102–9105，无 github.com）；③ github.com 地址栏保持不变、raw main_frame 落点 workers.dev/raw/；④ 对照组开 pageProxy + gh → 5 条且地址栏改写（机制对照）；⑤ 快速连点总开关 5 次 → `getDynamicRules()` 与 storage 配置一致（最终 4 条 = storage 期望 4 条）；⑥ 关闭总开关 → 9101–9105 全清空；⑦ 三端徽标一致。
- 已知限制（写入 Release Notes）：默认不代理 github 网页；页面加速改地址栏 + 登录态风险；路径模式 KEY 进 URL；git clone 不加速需自配 url.insteadOf；已开标签需手动刷新；E2E 基于权限提升副本；大面积异常时关总开关即止血。

证据：`npm test` **633/633**（620→633，`features/69_2026_12_05_release_gates.feature` +13）；`npm run test:e2e` PASS（新增 P1-2 迁移、P1-1 连点两段真机取证）；constraints/compliance/committer/contrast/format:check 全绿；`git diff --check` 干净。版本落点 5 处（package.json / package-lock.json / manifest.json / docs/release/v0.5.0.md / AGENTS§6+README）统一 0.5.0。

## 45. 2026-12-05 v0.5.1 补丁——提示层与状态层一致性（来源：《TabHarbor v0.5.0 交付复核与 0.5.1 提示词》）

> 基线 `v0.5.0`（tag → `5e07000`）。复核结论：十项收口九项成立，P1 单一写者「方向对、顺序错」回归；另两处 P2/P3。出补丁版，不回滚、不移动 v0.5.0 tag。

| 项 | 落地内容 | 状态 |
| --- | --- | --- |
| P1 落库顺序回归 | `runGhProxyApply` 纯协调器固定「静默落库新配置→SW 以新配置同步→ghApplyOutcome(新配置,回传) 文案→回写并提示」；SW `ghProxy:sync` 成功同步后清 `lastError`（不进 signature）；修复开启误报「配置不完整」/关闭误报「已生效」 | 已验证（BDD 行为断言 + E2E toast 文本） |
| P1 并发加固 | UI apply 串行队列：落库先行后快速连点不再「storage=新、规则=旧」乱序 | 已验证（真机连点 5 次规则=storage） |
| P2 迁移提示跨上下文 | 弃用模块级 `cookieMigrationNotice`（MV3 双实例不共享），改 `storage.local` key `ghProxyMigrationNotice`：`readAll` 只置 key、UI `takeMigrationNotice` 读后清除并 toast、走正规 `saveSettings` 写回迁移结果 | 已验证（BDD 一次性判定 + 真机迁移） |
| P3 通道偏好覆盖 | `mergeChannelPreferences` 纯函数：pageProxy 关闭时灰显的 gh 通道沿用 `base.channels.gh=true`，避免改其它设置被覆盖 | 已验证（BDD 行为断言） |
| 测试口径 | E2E 增加开启/关闭 toast 文本断言；新增 features/70 六场景均为行为断言（非字符串断言） | 已验证 |

- 关键教训：v0.5.0 的 P1-1 BDD 是静态字符串断言（`sw.includes(...)`）、E2E 只断言徽标，均未覆盖「调用顺序」与「toast 文案」，故漏掉本次回归。v0.5.1 起对编排顺序用可注入 spy 的行为断言。
- 证据：`npm test` **639/639**（633→639，`features/70_2026_12_05_v051_sync_order.feature` +6）；`npm run test:e2e` PASS（新增 toast 断言、连点收敛）；constraints/compliance/committer/contrast/format:check 全绿；`git diff --check` 干净。版本三处（package.json / package-lock.json / manifest.json）统一 0.5.1；`docs/release/v0.5.1.md` 已建，README/AGENTS 版本状态已更新。
