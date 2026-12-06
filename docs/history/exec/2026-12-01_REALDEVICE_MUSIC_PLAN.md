# 2026-12-01 真机浏览器实测与播放器修复计划（TH-PLAN-2026-12-01-02）

> 状态：已实施并验证
> 依据：用户 2026-12-01 指示「真机测试，你自己用浏览器 MCP 测试。播放器问题你也用 MCP 然后来做测试。」
> 基线：`refactor/backup-three-categories` @ `b853e8cc7a2f14930eaac4e8138705e17e37f762`（大子树分块展开已推送）

## 1. 目标

1. 由 AI 直接在真实 headed Chromium 中加载 `src/` 扩展做真机复测（折叠/展开、关闭按钮显隐），不依赖 headless mock。
2. 用同样方式实测主页音乐播放器：真实播放、模式切换、重载持久化、坏链提示；发现问题按「文档 → BDD RED → 修复 → GREEN → 真机复验」流程落地。

## 2. 环境与工具（可复现口径）

- 真实浏览器：Playwright Chromium 159（`~/.cache/ms-playwright/chromium-1255`），Xvfb `:99` headed 窗口 + `--disable-features=CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows --disable-renderer-backgrounding`（无窗口管理器时保持 rAF/可见性正常）。
- 扩展加载：`--load-extension=/home/dev/data/tabharbor/src`（manifest 位于 `src/`，加载路径必须是 `src` 而非仓库根），扩展 ID `lkmbgmaajmdgchojgcalnoaeghphlial`（路径 sha256 映射，与 E2E 观测一致）。
- 驱动：agent-browser CDP 会话（`connect 9555`），真实 `click`/`eval` 交互；存储注入采用「读取现有 → 合并 → 一次性 `set`」保护环境标签（沿用 `--fold-only` 基准的 ambient 合并口径）。

## 3. 真机复测结果（折叠/关闭按钮，Phase A）

- 1000 叶合成树（1 窗口 + 10 分组）：收起 1000→0 单帧 7.5ms；分块展开首帧 19.6ms（2 rAF 时已见 100 叶）、完成 180.4ms；分块中途折叠取消后 400ms 稳定 0 叶；连续 5 次快速切换最终 1000/1000 无孤儿节点。
- 真实点击：`.node[data-id] > .node-row` 收起/展开、深层 `.leaf[data-id]` 点击选中均正常；截图证据见会话记录。
- 「无已打开后代不显示关闭全部」逻辑真实 UI 生效：无打开标签时按钮缺失、有打开后代时出现；「打开窗口内全部标签」禁用态正确。

## 4. 播放器实测结果与四个真实缺陷（Phase B）

| # | 缺陷 | 根因 | 修复 | 真机复验 |
| --- | --- | --- | --- | --- |
| 1 | 「显示音乐卡片」复选框点击不持久化 | `onMusicAction` 首行 `closest("button")` 拦截全部非按钮事件，`#musicEnabled` 分支死代码 | 同时识别 `#musicEnabled` 复选框 | 点击后 checked/存储/卡片显隐同步 |
| 2 | 添加首条曲目后播放器停留空状态 | `saveMusicTrackForm` 只做局部渲染，未切卡片显隐块 | 保存后改调 `renderMusic()` | 空态隐藏、播放器出现 |
| 3 | 切歌后标题停留「未选择曲目」 | `musicPlayAt` 裸调 `renderMusicPlayer()`（queue=false） | 改为 `renderMusicPlayer({ queue: true })`，列表 DOM 不重建 | 播放中标题实时显示曲目名 |
| 4 | 重载后点播放「空放」（⏸ 图标、时间恒停 00:00） | 启动恢复 `curTrackId`→`musicIndex` 但 audio 无源；旧条件 `!audio.src && musicIndex < 0` 漏掉该态 → 裸 `audio.play()` | 无源一律 `musicPlayAt(musicIndex < 0 ? 0 : musicIndex)` 补设 src | 重载→播放立即出声、进度推进 |

四项均先在 `features/33_external_music.feature` 写场景 + `tests/bdd.steps.mjs` 源码结构断言（RED），修复后全量 `npm test` GREEN。

## 5. 播放验证（真实出声）

- 音源：MDN learning-area `audio.mp3`（CC0 1.0，HTTP 200，`audio/mpeg`，1831788 字节 ≈ 97s，与 `#homeMusicDur` 01:37 一致）。
- 证据：`audio.currentTime` 多轮推进 —— 00:22→00:24、00:02→00:04、00:04→00:07、00:17→00:19；播放中切换 Mini/Normal/列表/歌词不中断；重载后曲目与当前定位持久化。
- 坏直链（`https://example.invalid/broken.mp3`）点击出现可读提示「音乐加载失败：链接不是浏览器支持的音频直链…」；删除曲目两步确认正常；控制台无错误。
- 边界说明：`fetch()` 探测该 URL 因 github.com 重定向 CORS 失败，与音频元素播放无关（媒体加载不走 CORS）；SoundCloud 等嵌入播放仍未验证（此前 E2E 仅拦截校验 URL 持久化）。

## 6. 验证与门禁

- `npm test`：430/430 场景实例 PASS（新增 4 场景，含 1 个大纲展开）。
- `npm run test:e2e`：全量 PASS（含大子树分块/音乐外链/键盘导航段）。
- `constraints` 0 命中、`compliance` 0 命中、`committer` 唯一授权邮箱、`contrast` 通过、`format:check` 通过、`git diff --check` 干净。
- 文档同步：`docs/testing/test-matrix.md`（427 声明/430 实例 + 真机增量节）、`docs/requirements/requirements-status.md`（真机执行记录 + MDN 实播状态更新）。

## 7. 已知限制

- 真机测试为单机单 profile（/tmp 临时 profile），测试曲目未入库、不预置。
- SoundCloud/网易云等嵌入源真实播放仍未验证（需真实账号环境与第三方可达性）。
- 折叠/展开「手感」因人因差异，基准数据不等同主观体验；真实设备复测仍建议用户抽查。
