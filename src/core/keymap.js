// #AI-task 2026-11-27：面板快捷键动作注册表 + 本地键位映射（可录制/冲突提示/恢复默认）。
// 红线：仅本地存储；浏览器全局命令仍由 Chrome 快捷键页管理（manifest commands 不变）。
// 左右方向键新口径：→ 聚焦当前网页（focus-web）、← 回到插件面板（focus-panel），均可自定义。
// 2026-11-28 浏览器实测任务：默认键位避开浏览器保留键 Ctrl+L/P/D/O、Ctrl+Shift+L，
// 改用 Alt+Shift 组合（用户自定义能力保留，normalizeKeymap 兼容旧键串）。

// 动作注册表：id 唯一；key 为默认键位（规范串：Ctrl/Alt/Shift/Meta+主键，或单键）。
// 2026-11-28 二次复核 P1-3 / 三轮复核 P1-1：homeVisible=true 的动作才在主页快捷键提示卡
// 展示，且必须是主页真实绑定可执行的动作（home.js onHomeKeydown 分发）——目前仅
// focus-panel（发 tabharbor:open-side-panel 消息桥调起侧边栏）。open-selected/focus-web/
// copy-selected 依赖树选中叶子/当前标签对象，主页无对应目标，不展示（避免"按了没反应"）。
export const KEY_ACTIONS = [
  { id: "cursor-prev", label: "上移选择", desc: "选择上一条标签", key: "ArrowUp" },
  { id: "cursor-next", label: "下移选择", desc: "选择下一条标签", key: "ArrowDown" },
  {
    id: "open-selected",
    label: "打开选中标签",
    desc: "前台跳转，双击同效",
    key: "Enter",
  },
  {
    id: "open-selected-focus",
    label: "显式聚焦网页",
    desc: "前台打开并把窗口焦点交给网页",
    key: "Ctrl+Shift+Enter",
  },
  { id: "trash-selected", label: "删除到回收站", desc: "移入回收站", key: "Delete" },
  {
    id: "copy-selected",
    label: "复制当前标签",
    desc: "直出链接",
    key: "Ctrl+C",
  },
  {
    id: "locate-selected",
    label: "定位当前标签",
    desc: "在浏览器中定位该标签",
    // 2026-11-29 复核 B1：原 Alt+Shift+L 与 manifest 全局命令 locate-tab 同号（双向重号），
    // 面板动作改用非重号组合 Alt+Shift+J。
    key: "Alt+Shift+J",
  },
  // 2026-11-29 复核 B1：Ctrl+E 是 Chrome 地址栏搜索保留键，面板内会被浏览器抢走，
  // 改为 Alt+Shift+C（与 manifest 的 Alt+Shift+E 展开全部也不重号）。
  { id: "toggle-collapse", label: "展开 / 收起全部", desc: "切换树状态", key: "Alt+Shift+C" },
  { id: "toggle-links", label: "显示 / 隐藏链接", desc: "切换链接列", key: "Alt+Shift+K" },
  {
    id: "open-group",
    label: "打开当前分组",
    desc: "按默认参数打开选中叶子所在分组",
    key: "Alt+Shift+G",
  },
  { id: "toggle-pip", label: "置顶小窗", desc: "切换置顶小窗模式", key: "Alt+Shift+P" },
  {
    id: "focus-web",
    label: "聚焦当前网页",
    desc: "→ 前台聚焦选中标签所在网页",
    key: "ArrowRight",
  },
  {
    id: "focus-panel",
    label: "回到插件面板",
    desc: "← 回到面板并选中当前行",
    key: "ArrowLeft",
    homeVisible: true,
  },
  { id: "open-trash", label: "打开回收站", desc: "查看已删除标签", key: "Ctrl+Backspace" },
  { id: "toggle-theme", label: "切换主题", desc: "深色 / 浅色", key: "Alt+Shift+T" },
];

const DEFAULT_MAP = Object.fromEntries(KEY_ACTIONS.map((a) => [a.id, a.key]));

// 2026-11-29 复核 B1：浏览器全局命令（manifest commands）与面板动作分簿。
// 全局命令由 Chrome 命令系统管理（唤起侧边栏/独立窗/全局定位），面板 keymap 只控制
// 侧边栏、独立窗、PiP、主页内的插件动作。两簿同号会被浏览器先截获，导致面板动作
// 「按了没反应」——因此面板绑定不得与下表重号。
export const GLOBAL_COMMANDS = [
  { id: "open-side", label: "打开侧边栏（浏览器全局）", key: "Alt+Shift+B" },
  { id: "open-window", label: "打开独立窗口（浏览器全局）", key: "Alt+Shift+W" },
  { id: "locate-tab", label: "定位当前标签（浏览器全局）", key: "Alt+Shift+L" },
  { id: "expand-all", label: "展开全部（浏览器全局）", key: "Alt+Shift+E" },
  // collapse-all 未预置默认键，由用户在 chrome://extensions/shortcuts 自绑，无法静态判定。
  { id: "collapse-all", label: "收起全部（浏览器全局）", key: "" },
];

// 与给定面板绑定重号的全局命令（空列表表示不冲突）。
export function findGlobalConflicts(binding) {
  if (!binding) return [];
  return GLOBAL_COMMANDS.filter((c) => c.key && c.key === binding);
}

// 合法主键：单字符（含符号/数字/字母）或命名键白名单。
const NAMED_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Enter",
  "Delete",
  "Backspace",
  "Space",
  "Escape",
  "Tab",
  "Home",
  "End",
  "PageUp",
  "PageDown",
  ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`),
]);
function isMainKeyValid(main) {
  return main.length === 1 || NAMED_KEYS.has(main);
}

// 键串规范化：修饰键顺序统一为 Ctrl+Alt+Shift+Meta+主键；主键取 e.key 命名。
export function normalizeKeyBinding(v) {
  if (typeof v !== "string") return "";
  const parts = v
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return "";
  const mods = { ctrl: false, alt: false, shift: false, meta: false };
  let main = "";
  for (const p of parts) {
    const low = p.toLowerCase();
    if (low === "ctrl" || low === "control") mods.ctrl = true;
    else if (low === "alt") mods.alt = true;
    else if (low === "shift") mods.shift = true;
    else if (low === "meta" || low === "cmd" || low === "command") mods.meta = true;
    else main = p.length === 1 ? p.toUpperCase() : p; // 主键：单字母统一大写
  }
  if (!main || !isMainKeyValid(main)) return "";
  return (
    [
      mods.ctrl ? "Ctrl" : "",
      mods.alt ? "Alt" : "",
      mods.shift ? "Shift" : "",
      mods.meta ? "Meta" : "",
    ]
      .filter(Boolean)
      .join("+") +
    (mods.ctrl || mods.alt || mods.shift || mods.meta ? "+" : "") +
    main
  );
}

// 键位映射规范化：只保留注册表内动作 + 合法键串；非法/空条目回退默认。
// 2026-11-29 复核 B1：与浏览器全局命令重号的存量绑定同样回退新默认（只影响被判冲突的项，
// 其余用户自定义绑定原样保留）。
export function normalizeKeymap(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const out = {};
  for (const a of KEY_ACTIONS) {
    const v = normalizeKeyBinding(src[a.id]);
    out[a.id] = !v || findGlobalConflicts(v).length ? DEFAULT_MAP[a.id] : v;
  }
  return out;
}

// 事件 → 规范键串（与 normalizeKeyBinding 同序），无修饰键时仅主键。
export function formatKeyEvent(e) {
  const main = e.key === " " ? "Space" : e.key;
  if (!main) return "";
  const mods = [
    e.ctrlKey ? "Ctrl" : "",
    e.altKey ? "Alt" : "",
    e.shiftKey ? "Shift" : "",
    e.metaKey ? "Meta" : "",
  ].filter(Boolean);
  return (mods.length ? mods.join("+") + "+" : "") + main;
}

// 匹配：事件 → actionId（按 keymap 精确比对；未配置动作用默认键）。
// 2026-11-29 复核 B1：事件串必须先规范化再比对——否则 Ctrl+C 的 e.key 是小写 "c"，
// 与规范串 "Ctrl+C" 不等，真实浏览器里复制快捷键会匹配不上。
export function matchAction(keymap, e) {
  const map = normalizeKeymap(keymap);
  const binding = normalizeKeyBinding(formatKeyEvent(e));
  if (!binding) return null;
  for (const a of KEY_ACTIONS) {
    if (map[a.id] === binding) return a.id;
  }
  return null;
}

// 冲突检测：返回与 binding 冲突的其他动作 id 列表（排除 excludeId）。
export function findConflicts(keymap, binding, excludeId) {
  const map = normalizeKeymap(keymap);
  return KEY_ACTIONS.filter((a) => a.id !== excludeId && map[a.id] === binding).map((a) => a.id);
}

// 恢复默认：返回默认映射副本。
export function defaultKeymap() {
  return { ...DEFAULT_MAP };
}
