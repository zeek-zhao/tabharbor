// 性能预算门禁（M4-T1）：跑一轮 perf-visual 审计（真机 Chromium + 真实 MV3 扩展），
// 与 evidence/refactor-baseline/perf-baseline.json 冻结基线逐指标对比，超预算即失败。
// 目的：重构分支上每次改动都能立刻发现性能回退；重构验收时切换档位为 0.5（耗时减半）。
//
// 用法：
//   node tools/check-perf-budget.mjs              # perf 预算（档位 PERF_BUDGET_FACTOR，默认 1.0）
//   node tools/check-perf-budget.mjs --with-e2e   # 额外跑 test:e2e 并校验总时长预算
//
// 环境变量：
//   PERF_BUDGET_FACTOR  预算档位（默认 1.0；重构验收设 0.5 —— 指标须 ≤ 基线 × 0.5 × 容差）
//
// 容差（吸收 headless 跑动噪声，非预算的一部分）：
//   renderMs ×1.15 / domNodes ×1.05 / 搜索与交互时延 ×1.10 / e2e 总时长 ×1.10
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const BASELINE = path.join(ROOT, "evidence", "refactor-baseline", "perf-baseline.json");
const AUDIT = path.join(ROOT, "evidence", "perf-visual-audit.json");

function fail(msg) {
  console.error("[FAIL] " + msg);
  process.exit(1);
}

if (!fs.existsSync(BASELINE)) fail("基线不存在: " + BASELINE + "（先完成 M4-T0 基线固化）");
const base = JSON.parse(fs.readFileSync(BASELINE, "utf8"));
const factorRaw = process.env.PERF_BUDGET_FACTOR || "1";
const factor = Number(factorRaw);
if (!Number.isFinite(factor) || factor <= 0 || factor > 2) {
  fail(`PERF_BUDGET_FACTOR 非法: ${factorRaw}（应为 0 < factor ≤ 2；1.6=CI 粗筛屏，≤1.2=严格档）`);
}

const before = fs.existsSync(AUDIT) ? fs.statSync(AUDIT).mtimeMs : 0;
console.log(`[i] 档位 PERF_BUDGET_FACTOR=${factor}；运行 perf-visual 审计刷新证据…`);
const r = spawnSync(process.execPath, [path.join(ROOT, "tests", "perf-visual-audit.mjs")], {
  cwd: ROOT,
  stdio: "inherit",
});
if (r.status !== 0) fail(`perf-visual 审计失败（exit=${r.status}），预算检查中止`);
if (!fs.existsSync(AUDIT) || fs.statSync(AUDIT).mtimeMs <= before) {
  fail("evidence/perf-visual-audit.json 未被刷新，拒绝用陈旧证据做预算判断");
}

const audit = JSON.parse(fs.readFileSync(AUDIT, "utf8"));
const TOL = { renderMs: 1.15, domNodes: 1.05, latency: 1.1 };
const rows = [];
let bad = 0;
function budget(baseVal, tol) {
  return baseVal * factor * tol;
}
function check(label, actual, baseVal, tol) {
  const b = budget(baseVal, tol);
  const ok = actual <= b;
  if (!ok) bad += 1;
  rows.push({ label, actual, baseVal, budget: Math.round(b * 100) / 100, ok });
}

for (const entry of audit.performance) {
  const lc = String(entry.leafCount);
  const pb = base.performance[lc];
  if (!pb) fail(`基线缺少 leafCount=${lc} 档位，请先在重构前分支补冻结基线`);
  // 2026-12-12 校准：≤50叶 lastRenderMs 是首渲噪声主导的高方差指标（CI 取样 4.3~5.2，
  // 波幅超基线机 2.7 的 90%，跨项随机红），粗筛屏（factor>1）下无回退探测力、只产误报；
  // 本地严格档（factor≤1 基线机）照查不误。renderMs 其余档位与全部其他指标不受影响。
  const ciNoiseItem = factor > 1 && Number(lc) <= 50;
  if (!ciNoiseItem)
    check(`${lc}叶 renderMs`, entry.render.lastRenderMs, pb.renderMs, TOL.renderMs);
  else
    console.log(`[skip] ${lc}叶 renderMs（CI 粗筛屏剔除首渲噪声项，严格档仍查）`);
  check(`${lc}叶 domNodes`, entry.render.domNodes, pb.domNodes, TOL.domNodes);
  check(`${lc}叶 searchP50Ms`, entry.latency.search.p50, pb.searchP50Ms, TOL.latency);
  check(`${lc}叶 searchP95Ms`, entry.latency.search.p95, pb.searchP95Ms, TOL.latency);
  check(`${lc}叶 selectP50Ms`, entry.latency.select.p50, pb.selectP50Ms, TOL.latency);
  check(`${lc}叶 foldP50Ms`, entry.latency.fold.p50, pb.foldP50Ms, TOL.latency);
  check(`${lc}叶 clickP50Ms`, entry.latency.click.p50, pb.clickP50Ms, TOL.latency);
  // 结构不变量：与数值预算分开断言（重构不得引入额外渲染/存储写入/长任务）
  // longTasks 为时序性指标：共享 CI runner（粗筛屏 factor>1）允许 ≤2；严格档位（factor≤1，基线机）必须为 0
  const ltBudget = factor > 1 ? 2 : 0;
  const inv = [
    ["renders===1", entry.render.renders === 1],
    ["storageWrites===0", entry.render.storageWrites === 0],
    [`longTasks<=${ltBudget}`, entry.render.longTasks <= ltBudget],
    ["favicons.lazy", entry.favicons.lazy === pb.faviconsLazy],
  ];
  for (const [name, ok] of inv) {
    if (!ok) {
      bad += 1;
      rows.push({
        label: `${lc}叶 ${name}`,
        actual: "违反",
        baseVal: "不变量",
        budget: "不变量",
        ok: false,
      });
    }
  }
}

console.log("\n指标                          实测      基线     预算(基线×档位×容差)  结果");
for (const row of rows) {
  const name = row.label.padEnd(24);
  const actual = String(row.actual).padEnd(9);
  const baseV = String(row.baseVal).padEnd(9);
  const bV = String(row.budget).padEnd(20);
  console.log(`${name} ${actual} ${baseV} ${bV} ${row.ok ? "PASS" : "FAIL"}`);
}

let e2eMs = null;
if (process.argv.includes("--with-e2e")) {
  console.log("\n[i] --with-e2e：运行真机冒烟并校验总时长预算…");
  const t0 = Date.now();
  const e = spawnSync(process.execPath, [path.join(ROOT, "tests", "e2e-chromium.mjs")], {
    cwd: ROOT,
    stdio: "inherit",
  });
  e2eMs = Date.now() - t0;
  if (e.status !== 0) fail(`test:e2e 失败（exit=${e.status}）`);
  const eBudget = budget(base.e2e.durationMs, 1.1);
  const ok = e2eMs <= eBudget;
  if (!ok) bad += 1;
  console.log(
    `e2e 总时长               ${e2eMs}ms  ${base.e2e.durationMs}ms  ${Math.round(eBudget)}ms  ${ok ? "PASS" : "FAIL"}`
  );
}

if (bad > 0) {
  console.error(`\n[FAIL] 性能预算未达标（${bad} 项超预算/破坏不变量）`);
  process.exit(1);
}
console.log(
  `\n[OK] 性能预算全部达标（${rows.length} 项指标${e2eMs ? " + e2e 时长" : ""}，档位 ×${factor}，基线 ${base.capturedAt}）`
);
