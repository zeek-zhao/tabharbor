# 性能预算门禁（perf-budget）

> 建立：2026-12-11（M4 重构护栏 T1）。目的：重构分支上的每次改动都能被立刻对照「重构前冻结基线」判定性能回退；重构验收时把档位切到 0.5，用同一套门禁证明「关键路径耗时减半」。

## 1. 组成

| 工件 | 路径 | 作用 |
| --- | --- | --- |
| 冻结基线 | `evidence/refactor-baseline/perf-baseline.json` | 重构前（2026-12-11，main）采集的指标真值：BDD 654 场景 1.67s、e2e 79.7s、src 18933 行、perf-visual 四档明细 |
| 审计 runner | `tests/perf-visual-audit.mjs`（`npm run test:perf-visual`） | 真机 Chromium + 真实 MV3 扩展，产出 `evidence/perf-visual-audit.json` |
| 预算门禁 | `tools/check-perf-budget.mjs`（`npm run check:perf-budget`） | 刷新审计证据 → 与基线逐项对比 → 超预算即失败 |
| 行为快照 | `tests/snapshot-core-ops.mjs`（`npm run test:snapshot`，含于 `npm test`） | 纯模型行为金样本比对（防重构漂移），见 `test-matrix.md` §2026-12-11 增量 |

## 2. 预算口径

- 对比档位：leafCount 50 / 200 / 500 / 1000 四档，每档 7 项数值指标（renderMs、domNodes、searchP50/P95、select/fold/click P50）+ 4 项结构不变量（renders===1、storageWrites===0、longTasks===0、favicons.lazy）。
- 预算 = 基线 × `PERF_BUDGET_FACTOR`；容差仅吸收无头跑动噪声：renderMs ×1.15、domNodes ×1.05、时延 ×1.10、e2e 总时长 ×1.10。容差不属于预算放松，属测量抖动带。
- 档位语义：**1.0 = 重构期不回退**（默认，基线机本地）；**0.5 = 重构验收（耗时减半）**；**1.6 = CI 粗筛屏**。env：`PERF_BUDGET_FACTOR=0.5 npm run check:perf-budget -- --with-e2e`。
- CI 粗筛口径（2026-12-12）：GitHub 共享 runner 硬件基线不可复现（实测绝对值比本地基线机慢 10~15%，且时序性指标偶发长任务片），故 CI（`.github/workflows/ci.yml` e2e job）固定 `PERF_BUDGET_FACTOR=1.6`，只拦 ~50% 级别的大回退；严格档位（1.0/0.5）只在本地基线机执行，重构验收以本地 0.5 档 PASS 为准。
- longTasks 分档不变量：`longTasks===0` 属时序性指标，仅严格档位（factor ≤ 1.0，基线机）强制；粗筛屏（factor > 1.0）放宽为 ≤2。`renders===1`、`storageWrites===0` 为行为性指标，任何档位恒严格。
- 证据新鲜度：门禁先记录审计 JSON 的 mtime，跑完审计后必须变新，否则拒绝判定（防陈旧证据误判）。

## 3. 基线明细（2026-12-11，HeadlessChrome/156，node v22.23.5）

| leafCount | renderMs | domNodes | searchP50/P95 (ms) | select/fold/click P50 (ms) |
| --- | --- | --- | --- | --- |
| 50 | 2.70 | 1872 | 133.3 / 135.5 | 32.7 / 32.4 / 32.6 |
| 200 | 7.20 | 5172 | 150.1 / 153.4 | 32.7 / 32.3 / 32.5 |
| 500 | 17.30 | 11772 | 188.5 / 191.8 | 32.6 / 30.9 / 32.6 |
| 1000 | 44.40 | 22772 | 259.4 / 261.1 | 32.8 / 29.6 / 32.7 |

口径限制（与审计 JSON `boundary` 一致）：真机 headless 实测值不等同用户真机手感；搜索时延含 120ms 防抖；交互 P50 受 rAF 口径影响存在 ~33ms 计时下限。对比以同口径相对值为准。

## 4. 基线记录（冻结时）

- BDD：654/654 场景 PASS，1.67s。
- E2E：全段 PASS，79.7s（基线采集时冷态；后续复跑 54.5s，环境波动属正常，预算含容差）。
- src 行数：js 14212 + css 2335 + html 2386 = 18933（重构验收目标 ≤ 9467，−50%）。
- 门禁咬合验证：`PERF_BUDGET_FACTOR=0.4` 下 28 项全部 FAIL（证明门禁会拦）；`PERF_BUDGET_FACTOR=1.0 --with-e2e` 全 PASS（证据 `evidence/refactor-baseline/perf-budget-baseline-pass.txt`）。

## 5. 使用约定

1. 重构分支每次 push：CI 自动跑 `check:perf-budget -- --with-e2e`（档位 1.6，粗筛屏）。
2. 重构过程中的局部优化若要调整预算档位，只允许整体下调（收紧），不得上调或改基线数值。
3. CI 结果仅作粗筛；判定回退/验收必须以本地基线机档位 1.0/0.5 的输出为准（口径见 §2 CI 粗筛口径）。
3. 基线 `perf-baseline.json` 视为冻结工件：修改必须走 PR，且仅限「重新采集全部指标 + 在 PR 描述中给出环境与理由」。
4. 行为快照金样本 `--update` 仅限行为有意变更（伴随 feature 变更）时使用，PR 中必须说明。
5. 重构验收 PR：`PERF_BUDGET_FACTOR=0.5` 全 PASS + `src/` 行数 ≤ 9467 + 全部门禁绿，缺一不可。
