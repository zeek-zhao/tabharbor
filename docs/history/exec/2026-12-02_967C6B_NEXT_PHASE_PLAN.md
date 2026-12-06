# TH-PLAN-2026-12-02-01：967C6B 下一阶段修复与优化（定位/刷新/过滤/网易云/天气/新标签）

> 状态：**已确认；全量实施并验证（一次交付一次推送，10 项任务全部落地）**
> 基线：`967c6b9f7be8efa1ee7e2a685272cf0a6ac4eae9`（967C6B，450/450 BDD PASS，门禁全绿）
> 分支：`refactor/backup-three-categories`
> 输入：`TabHarbor-AI执行提示词-967C6B定位刷新过滤网易云天气新标签-2026-12-01.md`（482 行审计文档）

## 1. 审计结论代码复核（已验证）

| 审计声明 | 代码证据 | 结论 |
| --- | --- | --- |
| A4 openOnly 空集透传全量 | `src/core/edit-op.js` `openOnlyFilter` 第 3 行 `if (!open.size) return { windows: m.windows, ... }` | 属实，待修 |
| A4 导航遍历全量模型 | `src/ui/shell.js:1486` `orderedLeafIds()` 直接 walk `m.windows/groups/tabs`，被键盘导航(:1528)与相邻删除(:1564)使用 | 属实，待修 |
| A5 无定位高亮 | `src/ui/shell.js` 无 `locate-highlight`；仅 `scrollIntoView(:2058)` + 既有 `.selected` | 属实，待实现 |
| A3 无手动刷新入口 | quickbar 仅 btnLocate/btnOpenOnly/btnTheme 等，无 refresh 按钮 | 属实，待实现 |
| A2 前后台打开无 UI 入口 | `src/core/repository.js:54` `openTabMode: "foreground"` 数据层已有；快捷栏/设置面板无控件 | 属实，待实现 |
| A1 定位基础展开已有 | `locateActiveTab()` 祖先链展开 + `scrollIntoView({block:"center"})` | 已做，补 PiP 视图态复核 |

## 2. 分批交付方案（待确认）

沿用「分批执行分批推」节奏，四批：

| 批次 | 内容 | 主要文件 |
| --- | --- | --- |
| 批 1 | P0-1 过滤闭环（openOnlyFilter 空集修复 + getVisibleModel 抽象 + orderedLeafIds 可见视图化）+ P0-2 工具栏前后台切换/手动刷新 + P0-3 定位高亮 | `src/core/edit-op.js`、`src/ui/shell.js`、`src/ui/render.js`、`src/assets/m2.css`、sidebar/window.html |
| 批 2 | P0-4 天气定位诊断与恢复指引 + P0-5 新标签页接管指引卡片 | `src/home/home.js`、`src/ui/shell.js`、`src/core/weather.js`、sidebar/window.html |
| 批 3 | P1-1 网易云适配器（真机核验先行）+ P1-2 平台候选分组一键填入 + P1-3 本地音乐边界 | `src/core/homepage.js`、`src/home/home.*` |
| 批 4 | P1-4 三端宽度矩阵复核 + P1-5 性能计数复核与死代码清理 | `src/assets/m2.css`、`src/ui/shell.js`、`src/core/perf.js` |

每批：BDD RED → 实现 GREEN → 门禁全绿 → 真机复核（MCP 浏览器）→ 文档 → commit → push。

## 3. 关键实现决策（待确认）

1. **前后台打开控件形态**（未决问题 1，用户已确认）：**单按钮循环切换**——单按钮点击在前台/后台间切换，图标/文案随态变化，aria-pressed 反映当前是否后台打开。
2. **网易云核验先行**（未决问题 2，已完成核验）：
   - `type=4&id=971200264&auto=1&height=430` = **歌单嵌入，完整可用**：扩展页 iframe（no-referrer）渲染出完整歌单播放器（标题「甘茶的音乐工坊」、封面、曲目列表 9+ 首、进度条）；加载耗时约 10 秒+，首屏 8 秒内呈空黑壳属正常异步加载，产品需保留 loading 态后超时判失败（现有 8 秒超时对歌单偏短，本轮调整策略见实现记录）。
   - type 语义实测：type=2 单曲、type=4 歌单；type=0/1 对同一 id 渲染为无关单曲卡（不可靠，不做默认候选）。
   - **接口可读性：不可读**。`music.163.com/api/*` 无 CORS 头（curl 验证 `access-control` 缺失），扩展上下文 `fetch` 会被 CORS 拦截；不新增 host 权限（红线）→ `fetchQueue` 不可行。
   - **实现分支落定（审计 P1-1 第 3 支）**：外链模式保留第三方 iframe + 新标签兜底；我方上一曲/下一曲/列表/歌词/Mini/Normal 控件在外链模式渲染为置灰禁用并注明「平台外链不支持我方控件」，不留伪可用按钮。
   - 高度白名单需追加 `430`（歌单嵌套实测值）；8 秒失败超时对歌单需放宽（歌单首屏加载 >8s，改为 iframe `load` 事件成功即清计时器、`error` 或 20 秒未 load 才判失败）。
3. **新标签页检测边界**（未决问题 3）：manifest 静态声明可读；隐身/企业策略/扩展禁用场景诚实标注「无法完整探测」。
4. **本地音乐边界**（未决问题 4）：保留文件选择器 object URL；File System Access API 目录选择器做真机可用性复核，句柄不可持久化时提示重选；绝不保存绝对路径/file: 地址。
5. **大树虚拟化**（未决问题 5）：无 long task 证据前不重构数据模型；先 perf 计数复核。

## 4. 冻结决策（照抄审计，实现不得改回）

1. 新标签页接管默认关闭，只做状态说明/指引/检测，不加 `chrome_url_overrides.newtab` 默认声明。
2. 星标收藏分类固定 `other`。
3. 音乐卡片布局位置本轮不调。
4. openOnly 跨会话持久化 + 三端同步。
5. 外链失败统一「链接失效，无法加载」+ 新标签打开兜底。
6. 侧边栏响应式复用独立窗/全屏同一套宽度判断。
7. 音乐链接区分「本机自测候选」与「默认发布样本」，未核验链接不硬编码为默认数据。

## 5. 红线（照抄审计 §5）

禁止 chrome.bookmarks/history；禁新增 cookies/webRequest/all_urls/content_scripts；不引入 IndexedDB；不申请通知权限；不读取任意本地绝对路径；凭据不落盘；标签身份只认 tabId；新标签覆盖仅 manifest 静态声明；第三方 iframe 内部控件不可读时不承诺支持。

## 6. 验收口径

每批 BDD 全绿 + npm test 全量 + 五门禁 + 真机 MCP 复核（三端过滤/定位高亮/刷新同步/天气错误态/新标签检测/宽度矩阵）；第三方 iframe、系统定位、平台 CSP 单独记「待真机复核」，不混入已验证结论。

## 7. 执行记录（2026-12-02 批次，基线 `967c6b9`）

| 任务 | 落点 | 结论 |
| --- | --- | --- |
| P0-1 openOnly 闭环 | `src/core/edit-op.js` 空集返回空视图（不再透传全量模型）；新增 `visibleModel(m,{searchQ,openIds,openOnly})` 统一组合口径（先搜索后 openOnly）；`src/ui/shell.js` 四处渲染路径（局部展开/主渲染/搜索局部展开/存储重建）全部改走 `visibleModel`；`orderedLeafIds()` 只走可见视图（键盘导航+相邻删除闭环） | BDD 51×3 场景绿 |
| P0-2 快捷栏开窗方式+手动刷新 | sidebar.html/window.html 快捷栏 `btnOpenMode`（单按钮前台/后台循环，aria-pressed=后台态）+ `btnResync`；shell `syncOpenModeButtons()`（保存/存储变更/三端初始化同步）；`manualResync()` queryRealWindows→syncBrowserSnapshot→有变更落库并提示「已同步（检测到变更并已应用）」/无变更「浏览器标签与插件视图已同步」；设置面板 `openModeStatusText`+`openModeToggle` 同源 | BDD 51×3 场景绿 |
| P0-3 定位高亮 | `flashLocateHighlight()`：祖链展开→scrollIntoView→`.locate-highlight` 强高亮 2 秒自动清除；m2.css outline 呼吸动画 + `prefers-reduced-motion` 降级为静态底色；定位失败不加高亮 | BDD 51×2 场景绿 |
| P0-4 天气诊断 | `homepage.geoDiagnosticMessage({reason})` 五类文案（no-api/denied/unavailable/timeout/unknown，保留冻结文案）；`requestLocation` 重写：`permissions.query({name:"geolocation"})` 预检 + err.code + 同步抛错兜底 unknown；无 API 走 no-api 文案 | BDD 52×2 场景绿 |
| P0-5 新标签指引卡 | 设置面板 plain-block「新标签页接管指引（三步）」+ 隐身窗口与企业策略限制说明；四按钮 `#newtabOpenExtensions`/`#newtabOpenHome`/`#newtabOpenTest`/`#newtabRedetect`；`syncSettingRows` 读 `chrome.runtime.getManifest()`（guarded，读不到显示「不可检测（无法读取 manifest）」）；重检辅助校验当前活动标签是否扩展主页并 toast | BDD 52×3 场景绿 |
| P1-1 网易云适配 | MCP 真机先核验（§3.2）：type=4 歌单外链可渲染（height 430 加入白名单）、接口无 CORS → 采纳 ext-locked 方案；外链模式下我方 prev/next/seek/list/lyrics 控件置灰（`disabled=true`）+ `#homeMusicExtLockNote` 说明，Mini/Normal 保持可用；iframe 失败超时 8s→20s + load 清计时器（歌单外链异步加载 10 秒以上） | BDD 53×2 场景绿 |
| P1-2 平台候选分组 | `MUSIC_PROVIDER_CANDIDATES`（netease 单曲+歌单 selfTest 标注、archive 嵌入、soundcloud/spotify/custom 无预置直链不编造）；`#musicProviderCandidates` 按平台重绘 + provider change 监听；「一键填入并解析」同步平台+链接并提示核对许可 | BDD 53×3 场景绿 |
| P1-3 本地音乐边界 | `normalizeMusicTrackUrl()`：file/blob/data 伪协议拒绝（会话地址不入库）、本地绝对路径拒绝（浏览器安全模型）、http/https 通过；`saveMusicTrackForm` 先过边界校验再入库 | BDD 53×2 场景绿 |
| P1-4 宽度矩阵 | 真机 MCP 复核：window+sidebar 双宿主 280/360/480/640/720px → w-narrow/w-normal/w-wide 分档正确、零横向溢出（`set viewport` 实测；`window.resizeTo` 页内不生效） | 截图 matrix-280-narrow/720-wide |
| P1-5 性能/死代码 | `visibleModel` 收敛 4 处重复组合逻辑；存储变更增量重建守卫沿用 openOnly/searchQ 短路；本批次无遗留死代码（dispatch/候选渲染全部接线） | 代码复核 |

门禁证据（2026-12-02，本地）：`npm test` 470/470（450→470）；`npm run test:e2e` PASS（快捷栏顺序 locate,toggle-all,links,open-only,open-mode,refresh-sync,trash,history,fullscreen,theme,pip）；constraints 0；compliance 0；committer 唯一；contrast PASS；format:check PASS；`git diff --check` 干净。

待真机复核（不混入已验证）：网易云单曲逐首播放权（VIP/区域限制）；系统级定位权限拒绝链路；新标签接管需 manifest 变更后的重载验证（本轮仅指引与检测）。
