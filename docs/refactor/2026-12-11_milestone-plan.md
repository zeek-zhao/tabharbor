# 里程碑计划（2026-12-11 立项）

| 字段 | 内容 |
| --- | --- |
| 文档标识 | MILESTONE-20261211 |
| 状态 | 执行中 |
| 关联 | docs/operations/cleanup-20261211.md（CLEN-001）、docs/refactor/2026-12-11_refactor-spec.md |
| 更新规则 | 每个里程碑状态变化时更新本表并在 REFACTOR-LOG/CLEN 文档留痕 |

## 1. 里程碑总表

| ID | 里程碑 | 交付物 | 状态 | 证据 |
| --- | --- | --- | --- | --- |
| M1 | 仓库治理前置（AGENTS.md、流程、凭证） | AGENTS.md v2、gh-project-flow 接入 | ✅ 完成 | PR #40 → merge f8a54d1 |
| M2 | 测试基建摸底（BDD 654 场景 / e2e / 门禁矩阵） | docs/testing/test-matrix.md 增量节、门禁清单 | ✅ 完成 | PR #42 → merge cd91858 |
| T1 | 无用分支与 Issue 清理 | docs/operations/cleanup-20261211.md | ✅ 完成 | PR #37（6 分支 + 5 Issue 清理，凭证与回滚已记录） |
| M4 | 测试约束与真机护栏 | | | |
| M4-T1 | 行为快照 + 性能预算门禁 | tests/snapshot-core-ops.mjs、tools/check-perf-budget.mjs、冻结基线 | ✅ 完成 | PR #44 → merge 6ab23f3，CI run 48811529387 双 job 绿 |
| M4-T2 | 真机浏览器走查 | Playwright 真机 Chromium e2e 冒烟 + 四档真实 UI 截图 | ✅ 完成（以 e2e 为走查载体） | evidence/refactor-baseline/e2e.txt、evidence/perf-visual-home-*.png |
| M3 | 行为不变重构（验收口径 A，见 §2） | 见 REFACTOR-SPEC + R6 方案书 §2.4 口径 A（shell.js 薄壳化、shell/* 模块拆分与行数门禁、主/PiP 委托去重） | ✅ 完成（2026-12-12：R6 六批 PR#56~#62 全部合并，main @ 40d255b；口径 A 全项达标——shell.js 175 终值/模块全 ≤950/主+PiP 点击与 drag 委托单源/依赖单向 0 循环/655 全绿；perf ×1.0 28/28 零回退、×0.5 实测=基线证实 50% 目标架构性不可达，验收报告落档 r6-plan.md §8；累计 R1 −810、R2 −57、R6 五批拆分 −3845+压缩 −173） | REFACTOR-LOG L-002/L-003，R6 L-009~L-013 |
| M5 | 规则沉淀与最终报告 | AGENTS.md 规则增量（§7 21 条+§8）、milestone 收官 | ✅ 完成（PR#63 合并 main @ 9af0d5b，最终报告随会话交付） | 2026-12-12 |

## 2. M3 验收口径（2026-12-12 起：方案书 §2.4 口径 A）

> **口径变更说明**：原「src/ 总行数 −50%（≤9467）」目标经 R6 方案书（[docs/refactor/2026-12-12_r6-plan.md](2026-12-12_r6-plan.md)）逐模块测算确认**不可达**（shell.js 单文件 4125 行中核心交互逻辑占比高，硬砍行数必然牺牲可维护性或引入行为回归风险）。**用户已批准改按口径 A 验收**：以「薄壳 + 模块化拆分 + 结构性去重 + 行数门禁」替代单一行数减半指标。

- **口径 A 验收项**：
  1. `src/ui/shell.js` ≤ 180 行薄壳（仅保留装配与引导，无业务逻辑）；
  2. `src/ui/shell/*` 拆分模块每个 ≤ 950 行，并加行数门禁固化（超限即红）；
  3. 主/PiP 点击与 drag 委托各仅存在一份实现（以 pin 化断言固化，防回潮）；
  4. 100 条 shell.js pin 迁移全绿（pin 随拆分逐步迁至对应模块）；
  5. 四门禁（BDD + 红线 constraints + 合规 compliance + 格式 format:check）+ e2e 冒烟 + 性能预算验收全绿。
- 「功能不变」= BDD 场景全绿 + 核心操作快照一致 + e2e 冒烟通过 + 红线/合规门禁 0 命中。
- 「速度增加」= 重构验收档位 0.5：关键路径（render/搜索/选中/折叠/点击 P50、e2e 总时长）实测 ≤ 基线 × 0.5 × 容差。
- 全程在特性分支推进、PR 逐段合并；每个增量任务独立 commit + 门禁 + 日志记录（R6 各批次见 REFACTOR-LOG L-009 起）。

## 3. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-11 | 立项；M1/M2/T1/M4 完成，M3 启动 |
| 2026-12-12 | M3 验收口径改为 R6 方案书 §2.4 口径 A（原 −50% 行数目标经测算确认不可达，用户已批准）；R6 手术启动，PR-1（主/PiP 点击与 drag 委托去重）开工，见 docs/refactor/2026-12-12_r6-plan.md |
| 2026-12-12 | R6 六批（PR#56~#62）全部合并（main @ 40d255b），M3 按口径 A 验收完成（验收报告 r6-plan.md §8）；M5 启动：AGENTS.md 新增 §7 AI 协作规则（21 条，源自 REFACTOR-LOG L-001~L-013）+ §8 多分支开发规范 |
