// 行为快照（M4-T1）：固定 id 的核心模型操作序列 → 序列化模型与回收站状态 → 与金样本比对。
// 目的：重构期守护 model / trash-op / invariants 纯函数行为不漂移（654 条 BDD 场景之外的轻量护栏）。
// 约定：所有 id 显式传入（newId 含时间戳/随机数，禁止出现在快照序列中）；回收站时间用固定常量。
// 用法：node tests/snapshot-core-ops.mjs            比对模式（CI / 日常）
//       node tests/snapshot-core-ops.mjs --update   行为有意变更时重新生成金样本
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildModel,
  addWindow,
  addGroup,
  addTab,
  insertTabAfter,
  findNode,
  moveLeafAfter,
  moveLeafInto,
  promoteLeafToTopWindow,
  turnGroupIntoWindow,
} from "../src/core/model.js";
import { trashNode, restoreEntry, purgeAllEntries } from "../src/core/trash-op.js";
import { validateTree } from "../src/core/invariants.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GOLDEN = path.join(__dirname, "fixtures", "snapshot-core-ops.golden.json");
const FIXED_TIME = "2026-12-11T14:48:00.000Z";

// 键序归一化的序列化：对象键排序，数组保持顺序（数组顺序即树形语义）
function sortedStringify(value) {
  if (Array.isArray(value)) return value.map(sortedStringify);
  if (value && typeof value === "object") {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = sortedStringify(value[k]);
    return out;
  }
  return value;
}

// 固定操作序列：窗口/分组/标签建立 → 邻位插入 → 移动（after/into）→ 晋升/转窗 → 回收站进出 → 清空
const m = buildModel();
addWindow(m, "工作台", "w1", 101);
addWindow(m, "资料库", "w2", 102);
addGroup(m, "前端", "w1", "g1");
addGroup(m, "调研", "w1", "g2");
addGroup(m, "待读", "w2", "g3");
addTab(m, "GitHub", "https://github.com/", "g1", "t1");
insertTabAfter(m, "Docs", "https://docs.example.com/", "g1", "t1", "t2");
addTab(m, "MDN", "https://developer.mozilla.org/", "w1", "t3");
addTab(m, "Spec", "https://spec.example.com/", "g2", "t4");
moveLeafAfter(m, "t3", "t1"); // t3 移入 g1，紧跟 t1
moveLeafInto(m, "t2", "w2"); // t2 移入窗口容器直挂（FR-024）
const wPromoted = promoteLeafToTopWindow(m, "t4"); // 标签晋升为顶层窗口
if (!wPromoted) {
  console.error("[FAIL] promoteLeafToTopWindow 返回 null，序列前置状态不符");
  process.exit(1);
}
// id 归一化：晋升新窗的 id 由 newId 随机生成，快照只守护结构行为不比随机标识 → 固定为 w3
wPromoted.id = "w3";
const t4 = m.tabs.find((t) => t.id === "t4");
if (t4) t4.parentId = "w3";
turnGroupIntoWindow(m, "g1", "w2"); // g1 转独立窗口，插到 w2 之后
trashNode(m, "g3", FIXED_TIME); // 空组入回收站
trashNode(m, "t2", FIXED_TIME); // 窗口直挂标签入回收站
restoreEntry(m, 0); // 恢复 t2（回收站最新入站在下标 0；下标 1 为空组 g3）
const purge = purgeAllEntries(m); // 清空（纯函数，不改写入参）

// 结构不变量与查询口径断言
const problems = validateTree(m).dirty || [];
if (problems.length) {
  console.error("[FAIL] 快照序列结束后 validateTree 存在脏节点:", JSON.stringify(problems));
  process.exit(1);
}
const checks = {
  t2RestoredUnderW2: findNode(m, "t2")?.parentId === "w2",
  purgeCount: purge.count,
  leafTotal: m.tabs.length,
};
if (!checks.t2RestoredUnderW2 || checks.purgeCount !== 1 || checks.leafTotal !== 4) {
  console.error("[FAIL] 行为断言未通过:", JSON.stringify(checks));
  process.exit(1);
}

const snapshot = {
  note: "M4-T1 行为快照：固定 id 操作序列后的模型与回收站终态（禁止含 newId 产物）",
  fixedTime: FIXED_TIME,
  purgeCount: purge.count,
  model: sortedStringify({
    windows: m.windows,
    groups: m.groups,
    tabs: m.tabs,
    trash: m.trash ?? [],
  }),
};

if (process.argv.includes("--update")) {
  fs.mkdirSync(path.dirname(GOLDEN), { recursive: true });
  fs.writeFileSync(GOLDEN, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
  console.log("[OK] 金样本已更新:", path.relative(process.cwd(), GOLDEN));
  process.exit(0);
}

if (!fs.existsSync(GOLDEN)) {
  console.error("[FAIL] 金样本不存在，请先运行 --update 生成:", GOLDEN);
  process.exit(1);
}
const golden = JSON.parse(fs.readFileSync(GOLDEN, "utf8"));
const a = JSON.stringify(snapshot);
const b = JSON.stringify(golden);
if (a !== b) {
  console.error("[FAIL] 行为快照与金样本不一致（重构不得改变纯模型行为）");
  const al = a.split('},{"');
  const bl = b.split('},{"');
  for (let i = 0; i < Math.max(al.length, bl.length); i++) {
    if (al[i] !== bl[i]) {
      console.error("  首个差异段:\n  金样本:", bl[i], "\n  实际:", al[i]);
      break;
    }
  }
  process.exit(1);
}
console.log(
  `[OK] 行为快照一致（${m.windows.length} 窗口 / ${m.groups.length} 分组 / ${m.tabs.length} 标签 / 回收站 ${m.trash?.length ?? 0} 条）`
);
