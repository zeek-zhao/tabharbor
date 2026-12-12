# AGENTS.md — AI 工作入口（TabHarbor）

> 本文件是 AI 助手在本仓库工作的唯一入口。开始任何任务前先读完本文件与 `docs/` 索引。

## 1. 产品一句话

Chrome MV3 标签管理扩展：把「真实浏览器窗口 → 分组（可嵌套） → 标签」整理为一棵可拖拽的树，独立窗口 / 侧边栏 / 置顶小窗多宿主共享同一份数据，与浏览器**严格实时同步**。

功能真相源 = [docs/requirements/requirements-status.md](docs/requirements/requirements-status.md)（当前功能状态台账）+ `features/*.feature`（BDD 场景）+ 当前源码；`docs/history/` 仅作历史追溯，与当前口径冲突时以台账和代码为准。

## 2. 硬性纪律（违反即返工）

1. **TDD**：每条需求 ↔ feature 场景 ↔ 实现一一对应。先写 `features/*.feature`（RED），实现后 `npm test` 全绿（GREEN）才可 PR。
2. **流程**：GitHub 开发流 branch → PR → review → merge → CI。issue 是唯一卡片（gh-project-flow 七状态）。一个 milestone = 一个版本 = 一个 tag = 一个 Release。
3. **红线**（`tools/check-constraints.mjs` 门禁）：不删浏览历史、不监听书签变更、不申请多余权限、代码主动出站仅限白名单（`api.github.com` 仅 backup 模块 + 天气模块 Open-Meteo 两域名 + 在线壁纸图源 wallhaven.cc/w.wallhaven.cc/nekos.best 仅 wallpaper-online 模块，见 C11/C12；2026-12-04 起 C12 另放行 github.com/raw/gist/codeload/*.workers.dev 五域字面量——仅限 GitHub 加速的 declarativeNetRequest 重定向规则与 manifest 可选主机权限，浏览器网络层改写，`core/gh-proxy.js` 不发起任何网络请求，C11 主动出站白名单不变）、敏感信息不入库。壁纸远程图片与外链音乐 iframe 为用户运行时输入/平台资源，非代码出站；精选壁纸画廊为随包原创 CC0 渐变（零出站）。
4. **提交人唯一**：GIT_NAME=zeek.zhao / GIT_EMAIL=zeek.zhao@foxmail.com（check-committer 门禁）。
5. **文档先于代码**：需求变更先更新台账与文档，经用户确认后才动代码。
6. **证据留痕**：门禁输出按需存 `evidence/`（UTF-8 无 BOM）；文档中的测试结论必须与真实证据一致，不得夸大。
7. **分支/tag 保护**：不 force push `main`，不重写已有 tag（`v0.1.0`、`v0.2.0`…），不删除 `main` 与已发布 tag。
8. **密钥与临时脚本**：GitHub 等密钥只从本机本地密钥文件读取（本工作区惯例：`.secrets/gh_token`），禁止把 token 内联进命令行、脚本、文档或日志；临时脚本用完即删，不得留在仓库或工作区。

## 3. 命令表

| 命令                            | 作用                                                              |
| ------------------------------- | ----------------------------------------------------------------- |
| `npm test`                      | BDD 全量场景（features/*.feature）+ JSON/HTML 样例校验 + 行为快照 |
| `npm run test:e2e`              | 真机 Chromium 冒烟（需 `npx playwright install chromium`）        |
| `npm run check:perf-budget`     | 性能预算门禁（对照冻结基线；`-- --with-e2e` 含冒烟与时长预算）    |
| `npm run constraints`           | 红线扫描（0 命中）                                                |
| `npm run compliance`            | 开源合规（敏感信息 + LICENSE）                                    |
| `npm run committer`             | 单一提交人                                                        |
| `npm run contrast`              | 对比度门禁（深/浅色设计态）                                       |
| `npm run format / format:check` | prettier                                                          |

## 4. 文档索引

| 文档                                     | 内容                                                                                |
| ---------------------------------------- | ----------------------------------------------------------------------------------- |
| docs/requirements/requirements-status.md | **当前功能状态台账**（唯一需求状态源）：功能 / 模块 / 验收 / 状态 / 测试覆盖 / 限制 |
| docs/architecture/module-map.md          | 架构模块地图：模块职责、数据流、存储键、权限、宿主模型                              |
| docs/testing/test-matrix.md              | BDD / E2E / 门禁矩阵与证据口径（本地 BDD、CI E2E、真机手工分层）                    |
| docs/testing/perf-budget.md              | 性能预算门禁：冻结基线、档位（1.0 重构期 / 0.5 验收）、容差与使用约定               |
| docs/release/v0.6.0.md                   | v0.6.0 结构性治理（HTML 去重门禁 / 面板拆分 / 设置还原 / 报告归档）、验收证据       |
| docs/release/v0.5.2.md                   | v0.5.2 安全补丁（导出剔除 Token / Gist 派生加固 / 配额防护）、验收证据              |
| docs/release/v0.5.1.md                   | v0.5.1 补丁版变更（提示层与状态层一致性）、验收证据                                 |
| docs/release/v0.5.0.md                   | v0.5.0 正式版变更、已知限制、验收证据、遗留待办                                     |
| docs/release/v0.4.0.md                   | v0.4.0 正式版变更、已知限制、验收证据、遗留待办                                     |
| docs/release/v0.3.0.md                   | v0.3.0 正式版变更、已知限制、验收证据、遗留待办                                     |
| docs/object-model.md                     | 窗口/分组/标签定义、类型判定、拖拽互转与身份规则                                    |
| docs/operations/user-guide.md            | 日常使用指南（树操作、搜索定位、快捷键、回收站、主题、PiP）                         |
| docs/operations/backup-guide.md          | 导入导出与加密备份指南（JSON/HTML/LinkMap、本地快照、Gist、恢复失败分类）           |
| docs/operations/sample-data.md           | 样例数据用途、安全 Profile、导入/恢复演练步骤                                       |
| docs/operations/cleanup-20261211.md      | 仓库清理记录 CLEN-001（分支/Issue 清理清单、凭证与回滚）                            |
| docs/PRIVACY.md                          | 隐私政策（权限理由、数据类别、Gist 传输、Token 存储）                               |
| docs/history/resolved-issues.md          | 已解决问题记录（现象 → 根因 → 修复 → 教训）                                         |
| docs/history/exec/README.md              | 历史执行报告索引（32 份 2026-11-26 ~ 12-06 报告/计划，仅追溯，不与台账冲突）        |
| skills/tabharbor-workflow/SKILL.md       | 项目工作流固化 skill（概念口径 / 互转判定 / BDD-CI 覆盖 / CI 流程）                 |
| samples/datasets/                        | JSON 与 Netscape HTML 演示数据                                                      |
| .github/project-config.json              | gh-project-flow 面板配置                                                            |

## 5. 目录

```
src/          扩展源码（MV3，ES Modules，零构建）
features/     BDD feature 文件（中文 Gherkin）
tests/        步骤实现 + mock chrome + 真机 E2E
tools/        门禁与测试 runner
docs/         受控文档（requirements / architecture / testing / release / operations / history）
prototypes/   交互原型（冻结，不参与 prettier）
evidence/     门禁输出证据
samples/      演示数据与校验脚本
```

## 6. 版本状态

- `main` @ `v0.5.0`（tag `v0.5.0` → `5e07000`）：GitHub 加速 + 发布前收口，已发布基线。
- `v0.5.1`（manifest `0.5.1`）：补丁版（提示层与状态层一致性），tag `v0.5.1`，详见 `docs/release/v0.5.1.md`。
  - `minimum_chrome_version=101` 依据：`declarativeNetRequest` 动态规则的 `excludedInitiatorDomains` 字段自 Chrome 101 起受支持，低版本会静默不生效，故声明下限（2026-12-05 复核 P3-3）。
- 历史已发布：`v0.4.0`（manifest `0.4.0`）、`v0.3.0`（manifest `0.3.0`）、`v0.2.0`（tag `v0.2.0`）；详见各 `docs/release/` 说明。
- `release/v0.3.0-preview` 分支保留用于 hotfix 决策；已确认合并的旧开发分支已按发布流程删除。

## 7. AI 协作规则（M5 沉淀，源自 docs/refactor/2026-12-11_refactor-log.md L-001~L-013 及 v0.5.1 事故）

每条 = 错误模式 + 强制做法 + 出处。与 §2 硬性纪律冲突时以 §2 为准。

### 7.1 提交纪律

1. `git add -A` 收进无关文件（symlink node_modules 被裸名 ignore 规则漏拦，随 PR 入库）。→ `git add -A` 后必须 `git status` + `git diff --cached --stat` 核对暂存清单再 commit。（L-008）
2. 未全绿即提交/合并（PR#49 test job FAIL 时把 FAILURE,SUCCESS 误配对为 e2e 即 merge）。→ 改完任何文件先本地全套门禁（含 format:check）；合并前逐 job 核对结论全绿，job 名与结论一一配对确认。（L-005 追记）
3. prettier 误伤无关文件 / 再生成产物混入 PR。→ `npx prettier --write` 只写本次改动过的文件；`evidence/perf-visual-*` 等运行再生成产物不入 PR。（L-011 踩坑②）
4. 临时脚本滞留仓库/工作区。→ 探针、审计、行手术脚本用完即删，提交前 `git status` 确认无 unallocated 临时文件。（§2.8，L-012 实践）

### 7.2 门禁纪律

5. `npm run constraints | tail -2` 截断后误判通过（「结果：2 项命中」被截掉）。→ 门禁输出必须看到「结果：」结论行才能判定，禁止 tail 截断判断。（L-001 教训 5）
6. 凭记忆写 npm 脚本名（`check:*` 全部落空，实际为 `constraints/compliance/committer`）。→ 门禁命令清单从 package.json scripts 现查现用。（L-002 教训 3）
7. BDD 全绿就 push，boot 运行时错误漏到 CI。→ TDZ/裸引用类错误 BDD 不拦截（bdd Before 钩子不执行 bootShell）；出仓/拆分/装配类改动必须先本地真机 e2e 一轮再 push。（L-010 踩坑 1：titleOf TDZ、裸 mainHost.render、裸 openIds 三处仅 e2e 暴露）

### 7.3 断言与 pin 纪律

8. 用瞬态元素做等待锚点或断言（toast 只切 class 不清 textContent，旧文案永久残留，CI 慢机稳定误报）。→ 断言载体必须是持久态且与被测状态同步翻转的元素（如 badge 状态）；toast 既不能等待也不能断言。（L-003 教训 4）
9. e2e 步骤依赖异步落库状态却抢跑断言（本地 PASS、CI 一次 FAIL 的时序差）。→ 该步前显式 `waitForFunction` 等待 storage 出现前置节点——等的是与本步断言无关的时序前置，不是放松断言。（L-001 教训 7）
10. 重构改写 pin 时锚点漂移（deps 活读改写会改变 needle 字面量）。→ 锚点 needle 逐字不动、只换数据源路径；改写 pin 以实现文件实际文本为准逐条核对，不能照抄旧 needle；pin 扫描同时覆盖 bdd.steps.mjs 与 features/*.feature 两处。（L-010 踩坑①/2、L-011 踩坑④）
11. 为过门禁改 pin 凑绿。→ pin 失败 = 压缩/重构违规：恢复原文并记录，不得改断言迁就实现。（L-013：applyFullRestore 提取致 bdd:4503 切片失察即全部回退）
12. 结构守卫正则被 prettier 重排脆断。→ 守卫正则容忍空白重排（`\s*`），守卫升级保持不变式可独立验证（主路由引用/直调用点/分发器统一三重校验模式）。（L-004）

### 7.4 worktree 与环境纪律

13. 多代理共享同一 checkout 并行写（提交落错分支、写入被并发回滚丢失，主会话同样中招）。→ 任何并行写场景禁用共享 checkout；每个代理独立 worktree。（L-006）
14. 误入他人 worktree 执行合并/reset（merge 落到错误分支，回滚又危及他人未提交改动）。→ 进入任何 worktree 执行写操作前先 `git branch --show-current` 核对归属；合并/提交只在自己的 worktree 做；`reset --hard` 前确认该 worktree 无他人未提交改动。（L-007）
15. worktree 共享 node_modules 用 symlink 且 ignore 规则不匹配（裸名 `node_modules/` 不匹配 symlink，被 `git add -A` 收进库）。→ 共享依赖用裸名 ignore 规则验证过再 symlink，或改 `npm ci --prefix`；提交前按 7.1 条 1 核对暂存清单。（L-008）

### 7.5 CI 抖动处理纪律

16. 把抖动当缺陷追（badge 段偶发超时反复改代码）。→ CI 已知抖动先 rerun 定性（连续同点失败才升级排查）：GitHub 加速 badge 偶发超时 = SW 冷启动抖动，rerun 绿即定性（L-005、L-011/L-012 在案）；真要定位用临时探针（独立实例 + pageerror/console 捕获）取证后删除。（L-012 踩坑④）
17. 小样本毫秒级指标超预算即判回退（≤50 叶 renderMs 首渲噪声波幅可超回退信号本身）。→ 异构环境下毫秒级预算项先看方差分布再设容差；单点超预算先 rerun（500/1000 叶同指标=基线即噪声）。（L-005）
18. 误判「配置未生效」（perf 对比表列序读反，险些改档位）。→ 读对比表先核对列序与档位换算（基线×档位×容差），再下结论。（L-005 教训②）

### 7.6 文档追溯纪律

19. 事故不复盘、预估不校准。→ 每批 PR 的踩坑/回退/放弃项当日写入 docs/refactor/2026-12-11_refactor-log.md（L-001~L-013 即产出范式）；预估与实测差距如实记录原因（L-003 实测修正、L-010 预估 vs 实测、L-013 放弃项清单），禁止为凑数为删而删。
20. 文档结论夸大（写了未执行的验证）。→ 文档中的测试结论必须与真实证据一致（§2.6 在重构流程的具体化）：「已验证/已生效」只能写实际跑过且留痕的。

### 7.7 数据与时序迁移

21. 语义别名/共享数据入口迁移时漏扫调用时序（v0.5.1 事故：`applyGhProxyConfig` 先 `syncRulesViaSw` 后落库，SW `ghProxy:sync` 经 `loadAll()` 读到旧配置 → toast 误报「配置不完整/已生效」打架）。→ 改任何共享数据入口（store/storage 别名、读写时序）前全量扫 import 与调用时序：先落库、后广播/应答；收敛别名链（如 io.js 语义别名，R5-P1）时同步全量扫引用。（docs/release/v0.5.1.md 根因节）

## 8. 多分支开发规范

- **Issue 归属**：提 Issue 标注所属分支/里程碑；一个分支一个目标，commit/合并/e2e 取证只落归属分支，不跨分支操作（L-007 即违例记录）。
- **分支命名**：`refactor/<目标>-pr<N>`、`main-refactor` 等 feature 后缀变体允许，但分支名须能辨识目标；合并后按发布流程删除已确认分支（§2.7）。
- **worktree**：多分支并行一律独立 worktree（见 7.4）；共享 checkout 仅限只读。
