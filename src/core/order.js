// P0-1（2026-12-04）：标签顺序与浏览器双向同步——纯函数。
// 背景：渲染顺序来自模型数组（windows[]/groups[]/tabs[]），浏览器 index 只是快照元数据，
// 用户在两处看到的顺序长期不一致；同窗口内拖拽叶子也只改模型、不调 chrome.tabs.move。
//
// 口径（2026-12-04 拍板，2026-12-04 复核修正吸附强度）：
// 1) 全部按浏览器 index 重排（含分组内叶子）；离线/无 tabId 叶子原位保留（只换在线叶子占的槽位）。
// 2) 邻近分组吸附只认**强信号**：前邻与后邻同属一个分组才吸附（用户把它夹在该组中间）。
//    单侧邻接分组一律保持散叶——旧规则「前邻在组内就归入该组」会把「拖出组放到组正下方」
//    立刻吸回去（用户永远拖不出分组），吸附后的叶子又算组内邻接，形成级联：窗口里只要有一个
//    分组，根散叶会被逐个吞进去。
//    例外：本次快照同步补入的新叶子（AUTO_INSERTED_FLAG）允许单侧吸附——它紧邻 opener，
//    归属信号来自浏览器 openerTabId，比邻接更强；标记在落盘前清除，不污染数据。
//    只吸附「本来没有组」的叶子——已在组内的叶子不因相邻而换组（否则相邻两组会被并成一组）。
// 3) 组按「首次出现位置」排序（组内最小 index），不拆组：组在浏览器里被拆成多段时，
//    段内成员按 index 排序，组容器仍在首个成员的位置。
// 4) 只改数组次序与 parentId，不改 tabId 绑定、不按 URL/标题兜底、不新建组。
import { descendantsOf, topWindowOf } from "./model.js";
import { validateTree } from "./invariants.js";

// 快照补入标记：align.syncWindowTabs / syncBrowserSnapshot 补入新叶子时打上，
// alignLeafOrder 用完即清（落盘前必须清干净，否则内部字段会写进存储）。
export const AUTO_INSERTED_FLAG = "_autoInserted";

/** 清除所有补入标记（落盘前的收尾；返回清掉的个数）。 */
export function clearAutoInserted(model) {
  if (!model || !Array.isArray(model.tabs)) return 0;
  let n = 0;
  for (const t of model.tabs) {
    if (t && t[AUTO_INSERTED_FLAG]) {
      delete t[AUTO_INSERTED_FLAG];
      n += 1;
    }
  }
  return n;
}

const indexOfTab = (tab) => {
  const n = Number(tab && tab.index);
  return Number.isFinite(n) ? n : null;
};

// 在线叶子：有 tabId 且快照里能查到；跨窗口时要求 windowId 与模型窗口一致（防串窗）。
function onlineLeavesOf(model, win, byId) {
  const out = [];
  for (const leaf of model.tabs) {
    if (leaf.tabId == null) continue;
    const tab = byId.get(leaf.tabId);
    if (!tab) continue;
    if (tab.windowId != null && win.windowId != null && tab.windowId !== win.windowId) continue;
    const top = topWindowOf(model, leaf.id);
    if (!top || top.id !== win.id) continue;
    out.push({ leaf, tab });
  }
  return out.sort((a, b) => indexOfTab(a.tab) - indexOfTab(b.tab));
}

const parentGroupIdOf = (model, leaf) => {
  const parent = model.groups.find((g) => g.id === leaf.parentId);
  return parent ? parent.id : null;
};

/**
 * 顺序对齐 + 邻近分组吸附（原地修改 model）。
 * @param {object} model 模型树
 * @param {Array} openTabs 浏览器标签快照 [{id,index,windowId,...}]
 * @returns {{changed:boolean, absorbed:number, reordered:number}}
 */
export function alignLeafOrder(model, openTabs) {
  if (!model || !Array.isArray(model.tabs)) return { changed: false, absorbed: 0, reordered: 0 };
  const tabs = (openTabs || []).filter((t) => t && t.id != null && indexOfTab(t) != null);
  if (!tabs.length) return { changed: false, absorbed: 0, reordered: 0 };
  const byId = new Map(tabs.map((t) => [t.id, t]));
  let absorbed = 0;
  // 真实的重排计数（槽位上换了叶子/分组才 +1）——调用方拿它判断「顺序是否真的动过」，
  // 比 changed 布尔更细：changed 只回答「树变了没」，reordered 回答「顺序动了几个」。
  let reordered = 0;

  // 1) 邻近分组吸附（先定归属，再排序）
  for (const win of model.windows) {
    const online = onlineLeavesOf(model, win, byId);
    for (let i = 0; i < online.length; i++) {
      const cur = online[i].leaf;
      // 只吸附直挂窗口的松散叶子；已在组内的叶子保持原组（避免相邻两组被并组）
      if (cur.parentId !== win.id) continue;
      const prev = online[i - 1] && online[i - 1].leaf;
      const next = online[i + 1] && online[i + 1].leaf;
      const prevGroup = prev && prev.id !== cur.id ? parentGroupIdOf(model, prev) : null;
      const nextGroup = next && next.id !== cur.id ? parentGroupIdOf(model, next) : null;
      let targetGroup = null;
      if (prevGroup && nextGroup && prevGroup === nextGroup) {
        // 强信号：被同一个分组夹在中间 → 归入该组
        targetGroup = prevGroup;
      } else if (cur[AUTO_INSERTED_FLAG] === true) {
        // 新补入的标签：紧邻 opener，单侧信号即可（openerTabId 比邻接更强）
        targetGroup = prevGroup || nextGroup;
      }
      if (!targetGroup) continue;
      // P0-1（2026-12-04 复核）：吸附目标分组放开到「同窗口任意层级」。
      // 原来要求 g.parentId === win.id（只认窗口直属分组），嵌套子组 g2（g1 的子组）里的
      // 相邻叶子一律被跳过，absorbed 恒为 0——顶层分组能靠下一次同步救回来，嵌套组永远救不回来。
      // 口径不变：仍然只吸附直挂窗口的松散叶子，只要求分组与本窗口同源（topWindowOf），不跨窗口。
      const g = model.groups.find((x) => x.id === targetGroup);
      const gw = g ? topWindowOf(model, g.id) : null;
      if (!g || !gw || gw.id !== win.id) continue;
      cur.parentId = targetGroup;
      absorbed += 1;
    }
  }

  // 2) 叶子排序：按容器分组，在线叶子按 index 排序后回填原槽位（离线叶子槽位不动）
  const parents = [...new Set(model.tabs.map((t) => t.parentId))];
  for (const pid of parents) {
    const slots = [];
    for (let i = 0; i < model.tabs.length; i++) if (model.tabs[i].parentId === pid) slots.push(i);
    if (slots.length < 2) continue;
    const online = slots
      .map((i) => model.tabs[i])
      .filter((t) => t.tabId != null && byId.has(t.tabId))
      .sort((a, b) => indexOfTab(byId.get(a.tabId)) - indexOfTab(byId.get(b.tabId)));
    if (online.length < 2) continue;
    let k = 0;
    for (const slot of slots) {
      const cur = model.tabs[slot];
      if (cur.tabId != null && byId.has(cur.tabId)) {
        const next = online[k++];
        if (next !== cur) reordered += 1;
        model.tabs[slot] = next;
      }
    }
  }

  // 3) 组排序：组按首个在线成员的 index 定位；无在线成员的组保留原槽位
  const containers = [...model.windows.map((w) => w.id), ...model.groups.map((g) => g.id)];
  for (const pid of containers) {
    const slots = [];
    for (let i = 0; i < model.groups.length; i++) {
      if (model.groups[i].parentId === pid) slots.push(i);
    }
    if (slots.length < 2) continue;
    const firstIndex = (g) => {
      let min = Infinity;
      for (const leaf of descendantsOf(model, g.id)) {
        if (leaf.kind !== "tab" || leaf.tabId == null) continue;
        const tab = byId.get(leaf.tabId);
        if (!tab) continue;
        const n = indexOfTab(tab);
        if (n != null && n < min) min = n;
      }
      return min;
    };
    const items = slots.map((i) => model.groups[i]);
    const online = items
      .filter((g) => firstIndex(g) !== Infinity)
      .sort((a, b) => firstIndex(a) - firstIndex(b));
    if (online.length < 2) continue;
    let k = 0;
    for (const slot of slots) {
      if (firstIndex(model.groups[slot]) !== Infinity) {
        const next = online[k++];
        if (next !== model.groups[slot]) reordered += 1;
        model.groups[slot] = next;
      }
    }
  }

  // P1（2026-12-04 复核）：吸附/重排后跑一次不变式校验，禁止跨窗口归属与环。
  // 只在确实动过树时校验——SW 每 300ms 调一次，空转不该付校验成本。
  // 2026-12-04 二次复核（性能）：本函数只改 parentId 与数组槽位，两者都已计入
  // absorbed / reordered，因此「是否变更」不必再序列化整棵树比对（原来每次同步
  // 前后各 JSON.stringify 一次全模型）；改为按计数判定，语义等价且省掉两次全量序列化。
  const touched = absorbed > 0 || reordered > 0;
  const invariant = touched ? validateTree(model, { fix: true }) : null;

  // 标记只服务本轮吸附判定，落盘前必须清干净（内部字段不入库）
  clearAutoInserted(model);

  const changed = touched || !!(invariant && invariant.repaired);
  return { changed, absorbed, reordered, invariant };
}

/**
 * 模型视角的窗口内标签顺序（DFS：分组在前、直属叶子在后，与渲染一致）。
 * 供「模型 → 浏览器」方向计算 chrome.tabs.move 的目标 index。
 * @returns {number[]} tabId 数组（只含已打开且有 tabId 的叶子）
 */
export function browserOrderOf(model, windowId) {
  if (!model) return [];
  const win =
    model.windows.find((w) => w.id === windowId) ||
    model.windows.find((w) => w.windowId === windowId);
  if (!win) return [];
  const out = [];
  const walk = (pid) => {
    for (const g of model.groups) if (g.parentId === pid) walk(g.id);
    for (const t of model.tabs) {
      // 2026-12-04 复核 P2：只按 tabId 判定「有浏览器标签」，open 仅作展示态。
      // 旧实现要求 open === true，刚打开、模型尚未同步的叶子会被漏掉 → 拖拽落点算不出来、
      // 浏览器标签不移动且静默不同步。
      if (t.parentId === pid && t.tabId != null) out.push(t.tabId);
    }
  };
  walk(win.id);
  return out;
}

/**
 * 整组/多标签拖拽的落点计划（P1，2026-12-04 复核）。
 * 旧实现把多标签一律 move 到 index 0..n-1 —— 不管拖到哪里都整组甩到窗口最前面。
 * 这里按「模型 DFS 顺序」给出连续的 index 序列：批次内相对顺序 = 侧边栏里看到的顺序。
 * @param {object} model 已应用拖拽变更的模型
 * @param {number} windowId 目标真实窗口句柄
 * @param {number[]} tabIds 被拖拽的标签（顺序不重要，函数内按 DFS 重排）
 * @param {Array} openTabs 目标窗口的浏览器快照 [{id,index}]
 * @returns {{start:number, order:number[], indexes:number[]}|null}
 *   start = 批次首个标签的落点；order = 批次内按 DFS 的顺序；indexes = 计划中的连续 index 序列
 */
export function targetBrowserIndexBatch(model, windowId, tabIds, openTabs) {
  const ids = (tabIds || []).filter((v) => v != null);
  if (!ids.length) return null;
  const order = browserOrderOf(model, windowId);
  const want = new Set(ids);
  const seq = order.filter((id) => want.has(id));
  if (!seq.length) return null;
  const indexOf = new Map(
    (openTabs || []).filter((t) => t && t.id != null).map((t) => [t.id, Number(t.index)])
  );
  const inBatch = new Set(seq);
  // 起点：DFS 里批次首个成员之前、最近一个「不在批次里且浏览器可见」的标签之后
  let start = 0;
  for (let i = order.indexOf(seq[0]) - 1; i >= 0; i--) {
    if (inBatch.has(order[i])) continue;
    const at = indexOf.get(order[i]);
    if (at == null || Number.isNaN(at)) continue;
    start = at + 1;
    break;
  }
  return { start, order: seq, indexes: seq.map((_, k) => start + k) };
}

/**
 * 同窗口拖拽后，目标标签应落的浏览器 index（final index 语义，Chrome 已处理移除位移）。
 * 依据：模型 DFS 顺序里目标叶子的前一个已打开叶子；没有前驱则落在窗口首位。
 * @param {object} model 已应用拖拽变更的模型
 * @param {number} windowId 真实窗口句柄
 * @param {number} tabId 被拖拽标签
 * @param {Array} openTabs 浏览器快照 [{id,index}]
 * @returns {number|null} null = 无法计算（无快照/该标签不在窗口内）
 */
export function targetBrowserIndex(model, windowId, tabId, openTabs) {
  const order = browserOrderOf(model, windowId);
  const at = order.indexOf(tabId);
  if (at < 0) return null;
  const indexOf = new Map(
    (openTabs || []).filter((t) => t && t.id != null).map((t) => [t.id, Number(t.index)])
  );
  const draggedIndex = indexOf.get(tabId);
  for (let i = at - 1; i >= 0; i--) {
    const predIndex = indexOf.get(order[i]);
    if (predIndex == null || Number.isNaN(predIndex)) continue;
    // 向前拖：目标在浏览器里移除自身后整体前移一位 → final index = 前驱当前 index
    return draggedIndex != null && draggedIndex < predIndex ? predIndex : predIndex + 1;
  }
  return 0;
}
