// TH-GATE-BDD-QUALITY · BDD 测试质量门禁（v0.6.0 §4.4）
// 1) 静态字符串断言（读源码 repoFile() 再 .includes()）占比上限 12%：
//    这类断言只能证明"某段代码存在"，不能证明行为正确；v0.5.0 的同步顺序回归即由此漏过。
// 2) E2E 必须包含对 toast/#dataStatus 真实文本的断言（而非只断言徽标/DOM 存在）。
// 门禁防止新增测试继续恶化静态断言占比，引导新增场景用可注入依赖的行为断言。
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const stepsSrc = readFileSync(path.join(repoRoot, "tests/bdd.steps.mjs"), "utf8");
const e2eSrc = readFileSync(path.join(repoRoot, "tests/e2e-chromium.mjs"), "utf8");

// 按顶层 step(...) 切块统计（与审计 §4.4 口径一致：step 为单位）
const blocks = stepsSrc.split(/\nstep\(/).slice(1);
let total = 0;
let staticCount = 0;
const staticSamples = [];
for (const b of blocks) {
  total++;
  if (b.includes("repoFile(") && /\.includes\(/.test(b)) {
    staticCount++;
    if (staticSamples.length < 5) {
      const m = /"([^"]+)"/.exec(b);
      staticSamples.push(m ? m[1] : "(unnamed)");
    }
  }
}
const ratio = total ? staticCount / total : 0;
const LIMIT = 0.12;
console.log(`BDD step 总数: ${total}`);
console.log(`静态源码断言 step: ${staticCount}`);
console.log(`静态断言占比: ${(ratio * 100).toFixed(1)}%（上限 ${(LIMIT * 100).toFixed(0)}%）`);
let fail = 0;
if (ratio > LIMIT) {
  console.error(`FAIL 静态断言占比 ${(ratio * 100).toFixed(1)}% 超过 ${(LIMIT * 100).toFixed(0)}%`);
  console.error("  样例: " + staticSamples.join(" / "));
  fail++;
}

// E2E toast 文本断言：至少 3 处对 #toast / #dataStatus 的 .textContent / textContent() 文本断言
const toastTextAsserts = [
  /#toast[^\n]*textContent[^\n]*includes/,
  /textContent\("#toast"\)[^\n]*includes/,
  /#dataStatus[^\n]*textContent[^\n]*includes/,
  /textContent\("#dataStatus"\)[^\n]*includes/,
];
let toastCount = 0;
for (const line of e2eSrc.split("\n")) {
  if (toastTextAsserts.some((re) => re.test(line))) toastCount++;
}
console.log(`E2E toast/#dataStatus 文本断言数: ${toastCount}（至少 3）`);
if (toastCount < 3) {
  console.error("FAIL E2E toast 文本断言不足 3 处");
  fail++;
}

if (fail) {
  console.error(`汇总: ${fail} 项不通过 —— BDD 质量门禁不通过`);
  process.exit(1);
}
console.log("PASS BDD 质量门禁（静态断言占比 + E2E toast 文本断言）");
