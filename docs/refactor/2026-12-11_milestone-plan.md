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
| M3 | 行为不变重构（代码 −50%、关键路径 ×2） | 见 REFACTOR-SPEC（R2 实测修正后 R3~R5 预算上调，总目标 9467 不变） | 🔄 进行中（R1 完成 −810；R2 完成 −57：CSS 死样式 7 条+同体合并 3 对；R3~R6 待做） | REFACTOR-LOG L-002/L-003 |
| M5 | 规则沉淀与最终报告 | AGENTS.md 规则增量、最终执行报告 | ⬜ 未开始 | — |

## 2. M3 验收口径（对用户承诺的换算）

- 「功能不变」= BDD 654 场景全绿 + 核心操作快照逐字节一致 + e2e 冒烟通过 + 红线/合规门禁 0 命中。
- 「代码减少」= src/ 总行数 ≤ 9467（当前 18933，−50%；用户口径「减少 100%」按语义落地为减半，已在方案确认阶段对齐）。
- 「速度增加」= 重构验收档位 0.5：关键路径（render/搜索/选中/折叠/点击 P50、e2e 总时长）实测 ≤ 基线 × 0.5 × 容差。
- 全程在 `main-refactor` 分支推进；每个增量任务独立 commit + 门禁 + 日志记录，PR 逐段合并。

## 3. 变更记录

| 日期 | 变更 |
| --- | --- |
| 2026-12-11 | 立项；M1/M2/T1/M4 完成，M3 启动 |
