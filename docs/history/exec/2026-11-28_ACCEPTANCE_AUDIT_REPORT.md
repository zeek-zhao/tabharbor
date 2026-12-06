# TabHarbor 剩余待办全量真机验收报告（2026-11-28）

## 背景与范围

此前标注「待手工真机验收」的剩余项（定位授权、快捷键真实触发、sidePanel 手势、第三方 iframe、远程资源回退），本次用真机 Chromium（`tests/acceptance-audit.mjs`，命令 `npm run test:acceptance`）逐项测试并留证。

- 证据：`evidence/acceptance-audit.json`。
- 方式：加载真实 MV3 扩展（`--load-extension`），走真实 DOM / 消息桥 / storage 链路。

## 诚实边界

- **定位**：扩展页 `chrome-extension://` 是 opaque origin，Playwright 无法对其 `grantPermissions`（实测报 `Permission can't be granted to opaque origins`）。为覆盖四条错误分支，用 `addInitScript` 注入可控的 `navigator.geolocation` stub 触发真实按钮 → `requestLocation()` → 提示/卡片状态；另单独记录真实 `permissions.query` 结论。
- **iframe / 壁纸**：用注定失败的 URL 验证兜底链路，不依赖外网账号或第三方平台可达性。

## 「定位授权现在不弹」结论

**这是 Chrome 扩展权限模型的预期行为，不是代码缺陷，不改变权限模型。**

- 实测：manifest 声明 `geolocation` 权限后，扩展页 `navigator.permissions.query({name:"geolocation"})` 返回 **`granted`**，`getCurrentPosition` 直接成功返回坐标，**不弹授权框**——扩展在安装时已获得该权限。
- 对照实验（临时副本）：移除 `geolocation` 权限后 `query` 变 `prompt`（走标准弹框），但扩展页为 opaque origin，`grantPermissions` 无法授予，自动化环境直接 `code 1` 拒绝；且 2026-11-26 历史决策已确认「移除会导致真机定位失败」。故保留常驻声明。
- 结论：定位会用、但不弹框；**用户感知问题**在于缺少"正在定位"的即时反馈——已记录为产品侧可选优化（非本轮代码缺口）。

## 验收结果

### 1. 定位（成功 + 四条错误路径）

| 场景 | 触发 | 结果 |
| --- | --- | --- |
| 真实权限 | `permissions.query` | `granted`（静默授权，不弹框） |
| 成功 | stub 返回坐标 | 写入 `latitude=39.9/longitude=116.4`、`mode=location`，无错误提示 |
| 拒绝 code=1 | stub error | "定位被拒绝：请在浏览器地址栏的权限图标中允许位置访问，或改用手动城市。" |
| 不可用 code=2 | stub error | "无法获取位置（设备或系统不可用），请稍后重试或改用手动城市。" |
| 超时 code=3 | stub error | "定位超时，请重试或改用手动城市。" |
| 不支持 | 无 geolocation API | "当前环境不支持定位，请改用手动城市。" |

所有失败分支：卡片保持可见（`cardHidden=false`）、错误可读、重试入口常驻（`retryHidden=false`）。

### 2. 快捷键方向键归属（主页真实按键）

| 断言 | 结果 |
| --- | --- |
| body 级 `→` 聚焦首个站点 | 通过 |
| 站点卡 `↓` 移到下一站点 | 通过 |
| `←` 专属 focus-panel，发 `tabharbor:open-side-panel` 消息桥 | 通过（消息 `{"type":"tabharbor:open-side-panel"}`） |

### 3. 外链音乐 iframe

- 卡片呈现、`iframe` 注入成功；属性 `loading=lazy`、`referrerpolicy=no-referrer`、`allow="autoplay; encrypted-media"` 全部正确；失败兜底按钮存在。
- 诚实边界：第三方平台 CSP / X-Frame-Options / 自动播放策略仍取决于目标站真机环境，本项验证的是本扩展侧的嵌入属性与兜底链路。

### 4. 远程壁纸失败回退

- 注入不可达 URL：`data-wallpaper-mode` 回退为 `gradient`、`--wp-image` 清空、`--wp-gradient` 生效，可读提示"网络壁纸加载失败或超时，已回退内置渐变"。

### 5. sidePanel 手势

- `chrome.sidePanel.open` API 在真实扩展页存在（`hasSidePanelApi=true`）。
- 诚实边界：`keydown` 手势是否被 Chrome 计为有效用户手势以调起侧边栏，仍受浏览器版本/用户手势判定影响，本项验证 API 可用性与消息桥可达性。

## 验证结果

- `npm run test:acceptance`：全量验收 PASS。
- 六项门禁（test / constraints / compliance / format:check / committer / contrast）：0 命中，BDD 382/382。
- 原 E2E、`npm run test:perf-visual` 回归：全绿。
