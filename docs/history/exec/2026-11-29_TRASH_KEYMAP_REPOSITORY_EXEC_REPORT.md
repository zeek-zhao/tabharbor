# TabHarbor 执行报告：回收站清空 / 快捷键双表 / 仓储门面 / 天气定位 / 性能与 R1–R6

- 任务来源：《TabHarbor-AI执行提示词-回收站快捷键仓储天气性能-R1-R6-2026-11-29》
- 仓库 / 分支：`zeek-zhao/tabharbor` · `refactor/backup-three-categories`
- 开工基线：`c99814c`（BDD 382/382，六项门禁 0 命中，真机 E2E 全绿）
- 完成状态：BDD **396/396 PASS**（+14，feature 45）；六项门禁 0 命中；真机 Chromium E2E 全绿（含新增 2 项 DOM 契约）

## 一、改动摘要（按阶段）

### 阶段 A：回收站一键清空

- `src/core/trash-op.js` 新增纯函数 `purgeAllEntries(model) → { model, count }`：返回清空后的新模型与条数，**不改写入参**；不读/不关/不激活任何真实标签页，不动 `windows/groups/tabs`、设置与主页配置。
- `src/sidebar/sidebar.html` / `src/window/window.html`：回收站弹窗底部新增 `#trashPurgeAll`（`mini-btn danger`），**默认 `disabled`**。
- `src/ui/shell.js`：两步确认（首次点击 → 「确认清空 N 条？再次点击执行」+ `armed` 态，3 秒未确认自动退出），空态禁用，确认后走 `store.saveModel` 落库并刷新所有宿主列表与角标；关闭弹窗/点遮罩/重新打开都会 `resetTrashPurge()` 清定时器。
- `src/assets/m2.css`：`.trash-foot`、`.mini-btn:disabled`、`.mini-btn.armed`（警告色描边 + 卡片底色，对比度走既有 token）。

### 阶段 B：快捷键独立设置与双表同步

- 设置顶级分类由三分类改为**四分类**：外观 `appearance` / 快捷键 `keymap` / 备份 `backup` / 复制 `copy`（侧边栏与独立窗两份 HTML 同步）。
- 快捷键录制区从「外观面板外的常显区块」移入 `data-panel="keymap"` 面板内，含 `#keymapList` + `#keymapReset`；切换分类只显示当前面板。
- `src/ui/shell.js` 新增共享渲染 `renderKeyTables(host, { editable })`：
  - 数据源统一为 `keymap.KEY_ACTIONS` + `keymap.normalizeKeymap(settings.keymap)`；
  - `editable=true` 渲染录制按钮与「按任意键…」态；`editable=false` 渲染 `<kbd>` 只读表；
  - 两表共用 `keyTableRows()`，**删除静态 `KEYS_TABLE` 常量**；
  - 存储 `settings` 变更（含其他宿主改键）→ `refreshKeyTables()` 双表同步；
  - 录制表点击改为**按宿主注册**（PiP 设置弹窗同样可录制），修掉原 `renderKeymapList(host)` 引用未定义 `host` 的潜在 ReferenceError。
- 深链：`#keymap` / `#cat=keymap` 打开设置时直接定位到对应分类（`hashCat()` + `activateCat()`）。
- `src/assets/m2.css`：补齐 `.keymap-list/.keymap-row/.keymap-label/.keymap-key/.keymap-kbd`（此前完全没有样式）。

### 阶段 C：统一仓储门面

- 新增 `src/core/repository.js`：`readAll` / `saveModel` / `saveSettings` / `saveTrash` / `saveBounds` / `subscribe` / `invalidate` / `normalizeBeforeWrite`，另导出 `DEFAULT_SETTINGS`、`migrateSettings`、`classifyChanges`、`getCached`。
  - 写前规范化：`settings` 走 `migrateSettings`（非法 keymap 回退默认、旧字段清理、homepage 迁移）；`trash` 只保留对象且带 `kind` 的条目（`payload` 允许 `null`）；`bounds` 强制普通对象；`model` 补齐四个数组。
  - 合并写入：同一 tick 内多次写合并为一次 `storage.local.set`（`scheduleWrite`），并统一 `markPerf("storageWrites")`。
  - 订阅：`subscribe` 只广播分类补丁 `{ keys, changes, patch:{model?,settings?,trash?,bounds?} }`，外部变更时 `invalidate()` 缓存。
  - 二期预留：文件末尾保留 Blob/大文件接口的 TODO 边界说明，**未引入 IndexedDB**。
- `src/core/store.js` 收敛为兼容门面：`loadAll/saveModel/saveSettings/saveBounds/appendTrash/onModelChanged` 全部委托仓储层，旧签名与旧导出（含 `DEFAULT_SETTINGS`、`MODEL_KEYS`、`ALL_KEYS`、`migrateSettings`）保持不变，`shell/home/service-worker/BDD` 零改动。

### 阶段 D：天气定位闭环

- 补状态机：点击定位后按钮 `disabled` + 文案「定位中…」+ 提示「正在获取当前位置…」；成功/失败/超时/不可用后恢复「使用当前位置」。
- 文案按任务书冻结口径对齐（保留既有可读前缀，避免回归既有断言）：
  - 拒绝：「定位被拒绝：位置权限已被浏览器拒绝，可在浏览器地址栏权限设置中重新允许；当前可改用手动城市。」
  - 不可用：「无法获取位置：当前设备不可用定位，请输入城市。」
  - 超时：「定位超时，请重试或输入城市。」
- 手势链：`requestLocation()` 内 `getCurrentPosition` 之前**无任何 `await`**，保证在点击的用户手势同步调用链中发起。
- 成功保存后 `store.loadAll()` 重载并回写 `cfg = settings.homepage`，避免 `refreshWeather()` 用陈旧配置；失败保留上一次成功配置、不写脏坐标、不自动重试。
- 手动城市：城市名为空**不发请求**（提示「请先输入城市名」），geocoding 无结果提示「城市名无效」并保留重试入口。

### 阶段 E：性能优化与无用代码清理

- 已有实现复核通过：搜索 120ms 防抖、`buildRenderIndex`（`nodeById/groupsByParent/tabsByParent`）、选中态就地 class 更新、`storage.onChanged` 80ms 合并 + 结构未变只刷打开态、favicon `loading="lazy"`、`perfTabsQuery` 统一计数。
- 清理：删除 `render.js` 中无调用的 `PLUS` 旧别名（保留 `PAGE_PLUS`/`FOLDER_PLUS`）；删除静态 `KEYS_TABLE`；`store.appendTrash`、`trashOp.entryLabel` 仍被 BDD 引用，**保留**；`bootAlign` 旧回退按任务书**暂不删除**。
- 性能样本从 500/1000 扩展为 **50 / 200 / 500 / 1000**，指标写入 `evidence/perf-visual-audit.json`。

### 阶段 F：R1–R6

R1–R6 在上一轮已落地（ArrowLeft 专属 `focus-panel`、添加曲目自动启用、清除外链保留本地、音乐空状态 CSS、时长分秒校验、BDD 行为化），本轮回归通过，未回退。

## 二、文件清单

| 类型 | 文件 | 说明 |
| --- | --- | --- |
| 新增 | `src/core/repository.js` | 统一仓储门面（阶段 C） |
| 新增 | `features/45_2026_11_29_trash_keymap_repository.feature` | 14 个新场景（A/B/C/D/E） |
| 修改 | `src/core/store.js` | 收敛为兼容门面，委托仓储层 |
| 修改 | `src/core/trash-op.js` | 新增 `purgeAllEntries` |
| 修改 | `src/ui/shell.js` | 回收站清空两步确认、四分类、`renderKeyTables` 双表、宿主化录制、深链 |
| 修改 | `src/ui/render.js` | 删除 `PLUS` 别名 |
| 修改 | `src/home/home.js` | 定位状态机/冻结文案/回写 cfg/手动城市空值与无效提示 |
| 修改 | `src/sidebar/sidebar.html`、`src/window/window.html` | 四分类 + keymap 面板 + 回收站清空按钮 |
| 修改 | `src/assets/m2.css` | 快捷键双表样式、回收站底部操作区与确认态 |
| 修改 | `features/02_shell.feature` | 断言改指 `repository.js` 与 `renderKeyTables` |
| 修改 | `tests/bdd.steps.mjs` | 新增 22 个步骤；4 处源码断言改指仓储层 |
| 修改 | `tests/e2e-chromium.mjs` | 四分类 + 快捷键面板双表契约 + 回收站一键清空契约 |
| 修改 | `tests/perf-visual-audit.mjs` | 样本扩到 50/200/500/1000 |

## 三、数据与迁移说明

- 存储键不变：`windows / groups / tabs / trash / settings / lastBounds / localBackups / backupLastResult`；`cmd` 仍为临时广播键。
- 新增字段：**无**。`settings.keymap` 沿用既有 schema，非法值仍由 `normalizeKeymap` 回退默认键；用户自定义绑定不会被自动覆盖。
- 迁移：`migrateSettings` 从 `store.js` 原样迁入 `repository.js`，语义与顺序未变（旧 `openTabsInBackground` → `openTabMode`、`switch-keep-focus/focus-webpage` → `foreground`、homepage 版本迁移、清除 `ghBackupPassword`）。
- 导入导出：完整快照仍由 `import-export.js` 生成，字段口径未变（含回收站、设置、主页配置、keymap、bounds）；回收站清空后快照自然不含已清空条目。

## 四、新增 BDD 覆盖（feature 45，14 场景）

| 场景 | 断言方式 |
| --- | --- |
| 一键清空返回新模型且不改写入参 | 纯函数运行时：`count`、返回模型 `trash=[]`、入参 `trash` 仍为 3 条且其余字段 JSON 全等 |
| 回收站弹窗清空按钮两步确认与空态禁用 | 双 HTML 结构 + shell 链路要素 + `closeModal` 退出确认态 |
| 设置四分类且快捷键为独立面板 | 双 HTML `data-cat` 顺序 + keymap 面板内含 `keymapList/keymapReset` 且不重复 |
| 快捷键录制表与只读表同源 | `renderKeyTables`/`keyTableRows(map` ≥2 处调用 + `refreshKeyTables()` |
| 静态键表常量已删除 | 源码无 `const KEYS_TABLE = [` |
| 仓储门面读回与写入一致 | mock chrome：写入模型+设置 → `readAll` 逐字段比对 + 默认字段补齐 |
| 设置合并写入不覆盖其他项 | 连续两次 `saveSettings` 后两项同时生效 |
| 写前规范化 | 非法 keymap 回退 `ArrowUp`、非法动作丢弃、脏回收站条目丢弃 |
| 订阅只广播分类补丁 | `subscribe` 收到 `patch.settings.theme` 且无 `patch.model` |
| 旧存储门面兼容导出 | `loadAll/saveModel/saveSettings/saveBounds/onModelChanged/appendTrash` 均为函数 |
| 定位状态机与手势链 | 等待文案/禁用态/恢复文案 + `getCurrentPosition` 前无 `await` |
| 定位文案与不后台监听 | 三条冻结文案 + 无 `watchPosition` + 失败分支不递归重试 |
| 手动城市空值与无效提示 | 空城市在 `geocodeCity` 之前拦截、无结果提示城市无效 |
| 性能样本与别名清理 | 样本含 50/200/500；`PLUS` 删除、`PAGE_PLUS/FOLDER_PLUS` 保留 |

## 五、验证结果

- CI：[run 46227105668](https://github.com/zeek-zhao/tabharbor/actions/runs/46227105668) 一次通过（`test` + `e2e` 双 job success，提交 `bc12cb0`）。

### 门禁（全部 0 命中）

| 门禁 | 结果 |
| --- | --- |
| `npm test`（BDD + 样例校验） | 396/396 场景 PASS；JSON/HTML 样例校验通过 |
| `npm run constraints` | 22 文件 / 9 规则，0 命中 |
| `npm run compliance` | 140 文件 / 7 组模式，0 命中 |
| `npm run format:check` | All matched files use Prettier code style |
| `npm run committer` | 全部提交人均为唯一授权邮箱 |
| `npm run contrast` | 24 组设计态对比度全部达标 |

### 真机 Chromium（headless 159，本机）

- `npm run test:e2e`：全绿，新增 2 项 DOM 契约——
  - 设置四分类顺序 `appearance,keymap,backup,copy`，快捷键面板显示/外观面板隐藏，`#keymapList` 与 `#keysList` 行数与首项键位一致；
  - 回收站一键清空：有条目时按钮可用 → 首次点击进入「确认清空 2 条」→ 二次点击后 `trash=[]`、空状态文案出现、按钮禁用、角标隐藏。
- `npm run test:perf-visual`：PASS，性能实测：

| 标签数 | 整树渲染 | DOM 节点 | tabsQuery | longTasks |
| --- | --- | --- | --- | --- |
| 50 | 3.0 ms | 1,480 | 1 | 0 |
| 200 | 6.9 ms | 4,180 | 1 | 0 |
| 500 | 17.5 ms | 9,580 | 1 | 0 |
| 1000 | 31.7 ms | 18,580 | 1 | 0 |

  视觉：宽屏 chip 9 个单行 + 6 列 + 置顶先行；窄屏单列 + chip 单行，均与上一轮一致。

- `npm run test:acceptance`：PASS，定位四分支提示更新为冻结文案后仍全部可读，`success` 分支写 `lat/lon` 且 `mode=location`。

## 六、未真机验收风险（沙箱不可覆盖）

1. 侧边栏 / 独立窗口 / PiP / 主页中快捷键的真实触发，`sidePanel.open` 在 keydown 手势下是否稳定。
2. 定位授权弹窗的真实 UI：扩展页 `chrome-extension://` 声明 `geolocation` 权限后由 Chrome 静默授予（`permissions.query=granted`），**不弹框属扩展权限模型预期**；本轮验证的是四条错误分支的提示与状态机。
3. 第三方音乐 iframe 的 CSP / `X-Frame-Options` / 自动播放策略，以及外链音频直链可用性。
4. 远程壁纸与远程封面的真实网络失败/超时回退（本轮用不可达 URL 与 stub 覆盖）。
5. 大标签树下真机手感（headless 数据非用户体感）；PiP 内四分类设置与录制表的交互需人工点一遍。
6. GitHub Gist 真实备份/恢复演练（需专用 Token 与网络）。

## 七、红线确认

- 无新增权限：`permissions` 仍为 `tabs/storage/sidePanel/contextMenus/alarms/commands/downloads/geolocation`。
- 无内容脚本注入（`content_scripts` 未声明），未调用 `chrome.bookmarks.*` / `chrome.history.*`。
- 无 C11/C12 白名单变更，未硬编码远程 URL。
- 仓储层未引入 IndexedDB，仅保留二期 Blob 接口边界注释。
