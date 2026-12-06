// TH-GATE-HOST-HTML · 两宿主 HTML 同步门禁
// 目的：sidebar.html 与 window.html 的功能分区（设置面板 / GitHub 加速 / 备份 / 树容器 / 页脚）
// 必须逐行一致；只允许「宿主特有」的几处差异（body class、标题栏品牌+窗口控件、搜索占位符、
// window 独有的 PiP 按钮）。任一方漏改一处功能分区即红灯，把"事后发现"变成"提交即拦截"。
// 零构建约束：不抽取片段、不注入运行时，仅做静态一致性校验。
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = [
  path.join(repoRoot, "src/sidebar/sidebar.html"),
  path.join(repoRoot, "src/window/window.html"),
];

// 允许差异的区域（在 normalize 内按锚点归一化，避免行号漂移）：
// - body class / side class / 搜索框 placeholder：单行差异
// - titlebar 区域：sidebar 只有关闭按钮；window 有品牌全称 + 最小化/最大化/关闭
// - PiP 按钮：window 独有
function normalize(text) {
  const lines = text.split("\n");
  const out = [];
  let i = 0;
  let suppressed = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    // 单行的 body class / side class 差异：整行归一
    if (trimmed.startsWith('<body class="')) {
      out.push("<BODY>");
      i++;
      continue;
    }
    if (trimmed.startsWith('<div id="side" class="side')) {
      out.push("<SIDE>");
      i++;
      continue;
    }
    // titlebar 区域：从 <div id="titlebar" 到 <div id="searchbar"（保留 searchbar 行）
    if (trimmed.startsWith('<div id="titlebar"')) {
      out.push("<TITLEBAR>");
      while (i < lines.length && !lines[i].trim().startsWith('<div id="searchbar"')) i++;
      continue; // 下一轮处理 searchbar 行
    }
    // 搜索框 placeholder 行差异：整行归一
    if (trimmed.startsWith('<div class="search-box">')) {
      out.push("<SEARCHBOX>");
      i++;
      continue;
    }
    // PiP 按钮块：window 独有，从 <button id="btnPip" 起，到对应的 </button> 结束
    if (trimmed.startsWith("<button")) {
      // 向前看这个 button 块是否含 id="btnPip"
      let j = i;
      let block = "";
      while (j < lines.length) {
        block += lines[j] + "\n";
        if (lines[j].trim() === "</button>") break;
        j++;
      }
      if (/id="btnPip"/.test(block)) {
        suppressed++;
        i = j + 1;
        continue;
      }
    }
    out.push(line);
    i++;
  }
  return { lines: out, suppressed };
}

const [a, b] = files.map((f) => normalize(readFileSync(f, "utf8")));
const la = a.lines.filter((l, i) => true);
const lb = b.lines;
const maxLen = Math.max(la.length, lb.length);
let diff = 0;
const samples = [];
for (let i = 0; i < maxLen; i++) {
  if (la[i] !== lb[i]) {
    diff++;
    if (samples.length < 8) {
      samples.push(
        `  行 ${i + 1}:\n    sidebar: ${JSON.stringify(la[i])}\n    window : ${JSON.stringify(lb[i])}`
      );
    }
  }
}

console.log(`对比文件: ${files.map((f) => path.relative(repoRoot, f)).join(" vs ")}`);
console.log(`归一化后行数: sidebar=${la.length} / window=${lb.length}`);
console.log(`已归一化的宿主差异区: body/side/titlebar/searchbox/PiP`);
if (diff > 0) {
  console.error(`FAIL 两宿主 HTML 存在 ${diff} 处功能分区差异（白名单外）——可能存在漏改：`);
  console.error(samples.join("\n"));
  process.exit(1);
}
console.log("PASS 两宿主 HTML 功能分区逐行一致（仅允许白名单宿主差异）");
