// P0-1（2026-12-04）：标签顺序与浏览器双向同步——纯函数。
// 背景：渲染顺序来自模型数组（windows[]/groups[]/tabs[]），浏览器 index 只是快照元数据，
// 用户在两处看到的顺序长期不一致；同窗口内拖拽叶子也只改模型、不调 chrome.tabs.move。
//
// 口径（2026-12-04 拍板）：
// 1) 全部按浏览器 index 重排（含分组内叶子）；离线/无 tabId 叶子原位保留（只换在线叶子占的槽位）。
// 2) 邻近分组吸附：松散叶子（直挂窗口）的浏览器前邻属于某组 → 归入该组；前邻是散叶/离线时才看后邻。
//    只吸附「本来没有组」的叶子——已在组内的叶子不因相邻而换组（否则相邻两组会被并成一组）。
// 3) 组按「首次出现位置」排序（组内最小 index），不拆组：组在浏览器里被拆成多段时，
//    段内成员按 index 排序，组容器仍在首个成员的位置。
// 4) 只改数组次序与 parentId，不改 tabId 绑定、不按 URL/标题兜底、不新建组。
import { descendantsOf, topWindowOf } from "./model.js";
import { validateTree } from "./invariants.js";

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
  const before = JSON.stringify([model.groups, model.tabs]);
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
      let targetGroup = null;
      const prev = online[i - 1] && online[i - 1].leaf;
      if (prev && prev.id !== cur.id) targetGroup = parentGroupIdOf(model, prev);
      if (!targetGroup) {
        const next = online[i + 1] && online[i + 1].leaf;
        if (next && next.id !== cur.id) targetGroup = parentGroupIdOf(model, next);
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
  let invariant = null;
  if (absorbed > 0 || before !== JSON.stringify([model.groups, model.tabs])) {
    invariant = validateTree(model, { fix: true });
  }

  const changed = before !== JSON.stringify([model.groups, model.tabs]);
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
      if (t.parentId === pid && t.open === true && t.tabId != null) out.push(t.tabId);
    }
  };
  walk(win.id);
  return out;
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
