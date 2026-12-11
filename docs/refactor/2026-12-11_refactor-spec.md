# 重构规格书 REFACTOR-SPEC（M3）

| 字段 | 内容 |
| --- | --- |
| 文档标识 | REFSPEC-20261211 |
| 版本 | 1.0 |
| 状态 | 生效 |
| 分支 | main-refactor（唯一工作分支；增量 PR 回 main） |
| 关联 | docs/refactor/2026-12-11_milestone-plan.md、docs/refactor/2026-12-11_refactor-log.md、docs/testing/perf-budget.md |

## 1. 目的与范围

在不改变任何外部行为的前提下，收敛 `src/` 的规模并提升关键路径性能：

- 行为目标不变：BDD 654 场景、核心操作快照、e2e 冒烟、红线/合规门禁全部维持绿。
- 规模目标：src/ 总行数 18933 → ≤ 9467（−50%）。
- 性能目标：验收档位 0.5（render/搜索/选中/折叠/点击/e2e 时长 ≤ 基线×0.5×容差）。

范围含 `src/**`（js/css/html）；不含 features/tests/tools 门禁本身（护栏只允许增强，不允许放松阈值语义）。

## 2. 基线事实（2026-12-11 冻结）

| 项 | 值 |
| --- | --- |
| src 总行数 | 18933（js 14212 / css 2335 / html 2386） |
| JS 头部模块 | ui/shell.js 4101、home/home.js 2558、core/homepage.js 1340、core/import-export.js 1112（合计 9111 = js 的 64%） |
| CSS | home.css 1178 + assets/m2.css 1157 |
| HTML 三宿主 | window.html 912 + sidebar.html 869 + home.html 605 |
| 性能基线 | evidence/refactor-baseline/perf-baseline.json（四档 28 项 + e2e 79.7s） |

## 3. 硬性约束（违反即回滚该增量）

1. 不改用户可见行为与存储键布局；`core/model.js` 对象语义不动。
2. 每个增量 commit 后门禁必须绿：`npm test`（含快照）、constraints、host-sync、bdd-quality、compliance、committer、contrast、format。
3. 不放松门禁阈值/容差/档位语义；护栏代码只增不改语义。
4. 敏感信息不入库；密钥只读本机 `.secrets/gh_token`。
5. 提交人唯一 zeek.zhao / zeek.zhao@foxmail.com。
6. 临时脚本用完即删。

## 4. 增量任务分解（顺序执行，每步可独立合并）

| ID | 任务 | 主要对象 | 预期收益 | 风险与对策 |
| --- | --- | --- | --- | --- |
| R1 | 三宿主 HTML 去重：共享骨架/控件模板化（构建期脚本生成或运行时注入，零构建原则不破坏） | window/sidebar/home.html | −900~1100 行 | 宿主骨架差异 → 差异参数化；快照与 e2e 兜底 |
| R2 | CSS 合并去重：死样式清除（全仓无引用规则 7 条）+ 相邻同体规则合并（3 对）。实测修正：两文件分属面板壳/主页两套功能样式，选择器交集仅 1（media 块），原 −600~800 预估不成立 | 2 个 css | ≈−60 行（实测） | 对比度门禁兜底；仅删全仓文本无引用的规则，逐块跑 contrast |
| R3 | ui/shell.js 拆分与去重（4101 行：渲染/事件/搜索/拖拽分层，重复分支合并） | src/ui/shell.js | −1400~1700 行（预算上调承接 R2 缺口） | 快照 + BDD 拖拽/搜索场景兜底；纯移动优先，后合并 |
| R4 | home/home.js 与 core/homepage.js 职责合并去重 | 3898 行 | −1400~1700 行（预算上调承接 R2 缺口） | homepage 导出契约不动，先写单测锚点 |
| R5 | import-export / gh-proxy / 其余 core 模块精简（死代码、重复序列化逻辑） | ~2600 行 | −700~900 行（预算上调承接 R2 缺口） | compliance/compliance 样例校验兜底 |
| R6 | 性能优化达标 0.5 档：渲染增量/虚拟化（千叶档 renderMs ≤ ~25.5ms）、搜索索引化（searchP95 ≤ ~143ms） | ui 渲染管线 | 关键路径 ×2 | 每步 perf-budget 档位从 1.0 渐进下调；不准改基线数值 |

各任务完成后在 REFACTOR-LOG 记录：日期、commit、行数收支、门禁输出摘要、证据文件路径。

## 5. 验收标准（全部满足才算 M3 完成）

1. §4 六个增量全部合并且每步门禁绿；
2. `PERF_BUDGET_FACTOR=0.5 npm run check:perf-budget -- --with-e2e` 全 PASS（本地基线机）；
3. src 总行数 ≤ 9467，附 wc -l 证据；
4. BDD 654 全绿 + 快照一致 + e2e 冒烟通过；
5. REFACTOR-LOG 完整无缺口，与 commit/证据一一对应。

## 6. 回滚

任一增量在合并后暴露行为回归：revert 该增量 merge commit（不重写历史），并在 REFACTOR-LOG 记录根因。

## 7. 变更记录

| 日期 | 版本 | 变更 |
| --- | --- | --- |
| 2026-12-11 | 1.0 | 首版生效 |
