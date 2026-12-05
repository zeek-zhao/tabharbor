# 2026-12-05 发布前收口与 v0.5.0 发版 · 执行记录

> 来源：用户上传《TabHarbor 发布前复核与 v0.5.0 发布策略-2026-12-05.md》（基线 `refactor/backup-three-categories` @ `f36eeee`）。
> 目标：把已知问题收口（P1×3 + P2×2 + P3×5）→ 定版本 → 出 tag → 合 main → Release。
> 纪律：Token 仅取自 remote URL 经环境变量使用，未写入文件/日志/提交；增量修改，关键处注释【修改原有】/【新增】。

## 1. 提交链（审计证据）

| 提交 | 内容 |
| --- | --- |
| `e93ced2` | fix(gh-proxy)：发布前收口 P1×3+P2×2+P3×5（11 文件，+617/-32） |
| `4f86911` | merge(main)：`git merge --no-ff origin/main` 合入 main docs 提交 0b7d148，自动合并、无冲突 |
| `4863265` | release(v0.5.0)：版本定稿 0.5.0 与正式版发布说明（5 处版本落点统一） |
| `5e07000` | PR #38 merge commit → main（保留各提交语义，未用 squash） |

Tag：`v0.5.0`（annotated）@ `5e07000`。

## 2. 十项修复落地对照

| 编号 | 落点 | 验证 |
| --- | --- | --- |
| P1-1 | `src/ui/shell.js` `syncRulesViaSw` + `applyGhProxyConfig` 走 `ghProxy:sync`；`src/background/service-worker.js` 增 handler（force 重读）+ signature 剔除 lastError；无通道时降级本地直写 | BDD 静态契约 + 真机连点 5 次 |
| P1-2 | `src/core/repository.js` `migrateSettings` cookie→path + `modeMigrated:true`；`src/core/gh-proxy.js` 标记函数；`src/ui/shell.js` toast + 写回持久化 | BDD + 真机老配置重开面板 |
| P1-3 | `src/core/gh-proxy.js` 新增纯函数 `linkPageProxyChannels`；UI 联动 + toast | BDD + 真机 |
| P2-1 | `src/ui/shell.js` `syncGhProxyFields` pageProxy 关时 gh 强制 off | BDD 静态契约 + 真机 |
| P2-2 | `src/core/gh-proxy.js` `proxyOriginsOf` 按 `activeChannelsOf` 过滤；`src/core/gh-proxy-dnr.js` `hasProxyHosts` 同步；UI 开页面加速补申请权限 | BDD + 真机 |
| P3-1 | `src/core/import-export.js` 顶层按 `Object.keys(DEFAULT_SETTINGS)` 过滤 | BDD |
| P3-2 | SW 监听 `permissions.onAdded/onRemoved` + 写 `ghProxyPermTick`；UI 订阅重算徽标 | 真机 API 路径 |
| P3-3 | `src/manifest.json` `minimum_chrome_version: 101`；依据记入 AGENTS §6 | BDD |
| P3-4 | `normalizeImportedSettings` 空 key 强制 `enabled:false` | BDD |
| P3-5 | `.github/workflows/release.yml` tag 去 v == manifest.version 校验 | BDD 静态契约 |

## 3. 测试与门禁证据

- **BDD**：`npm test` **633/633 PASS**（基线 620 → +13，`features/69_2026_12_05_release_gates.feature`）。覆盖 P1-2 迁移（含二次/显式 cookie）、P1-3 联动（开/关）、P1-1 单一写者（静态契约 + 并发一致性模拟）、P2-1/P2-2、P3-1/3/4/5。
- **真机 E2E**：`npm run test:e2e` PASS（run 时长约 52s）。方案 B 七步取证全过，新增两段：
  - P1-2：写老配置（cookie / gh:true / pageProxy 缺省）→ 重开面板 → UI 展示 path、gh off、徽标不谎报 5 条、storage 回写 path+modeMigrated。
  - P1-1：快速连点总开关 5 次 → `getDynamicRules()` 与 storage 配置一致（最终 4 条 = storage 期望 4 条）。
  - 边界如实记录：headless 无法自动确认 Chrome 原生权限弹窗，方案 B 取证用 `src/` 测试副本把 6 个可选主机权限提升为 `host_permissions`，permissions / DNR API 全程真实无 stub。
- **静态门禁**：`constraints` 0 命中 / `compliance` 0 命中 / `committer` 唯一授权邮箱 / `contrast` 全达标 / `format:check` 全绿 / `git diff --check` 干净。

## 4. CI / Release

- **PR #38 CI**（run `47522895069`）：`test` pass（19s）+ `e2e` pass（1m8s），双 job 绿后以 merge commit 合入 main。
- **Release workflow**（run `47523058271`，tag `v0.5.0` 触发）：全量门禁 → Chromium → e2e → `zip -r tabharbor-v0.5.0.zip src` → 建 Release 上传资产；新增的 P3-5 版本一致性校验在门禁阶段先行。
- 产物：`tabharbor-v0.5.0.zip`（仅 `src/`，manifest 位于 ZIP 根）。

## 5. 版本落点（5 处，全局一致 0.5.0）

`package.json` / `package-lock.json`（顶部两处）/ `src/manifest.json`（+`minimum_chrome_version: 101`）/ `docs/release/v0.5.0.md`（新建）/ `AGENTS.md` §6 + `README.md`。

## 6. 遗留待办（不阻塞本版）

1. Worker 侧（ai-tools 仓库）：GitHub 页面子资源 Cookie 属性（401 风险）；raw/codeload 响应加 `Referrer-Policy: no-referrer`（避免路径模式 KEY 经 Referer 外泄）。
2. Chrome Web Store 上架材料：截图、推广图、隐私政策 URL、Dashboard 权限理由（`declarativeNetRequest` + 6 个可选主机域）。
3. GitHub Gist 真实线上演练（最小权限专用 Token）。
