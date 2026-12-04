// TH2 · M1-1 启动归类与打开态派生（FR-024/025/027/028，issue #17）
// 纯函数：bootAlign 把浏览器已打开标签对齐到「当前浏览器窗口」节点（严格映射 Q-G）；
// computeOpenIds 派生打开态集合（标签命中 → 向上点亮分组与窗口），不入库（SRS §3.1）。
// D17（定稿 2026-11-23）：浏览器标签 ↔ 模型叶子绑定只信 tabId，彻底取消 URL 兜底。
// F2（m11442）：窗口节点持有可选 windowId；pairWindows 在启动时把「所有真实浏览器窗口」
// 与模型窗口配对（windowId 精确匹配 → 「当前浏览器窗口」优先绑聚焦窗口 → tabId 重叠度 → 新建），
// 未配对模型窗口视为离线（清掉失效 windowId，节点保留）。
// L2/D25（2026-11-24 UI 审计）：重叠度只按 tabId，不按 URL（同 URL 多开会串窗）。
import {
  addWindow,
  addTab,
  insertTabAfter,
  leafByTabId,
  childrenOf,
  descendantsOf,
  topWindowOf,
  DEFAULT_WINDOW_TITLE,
} from "./model.js";
import { validateTree } from "./invariants.js";
import { AUTO_INSERTED_FLAG } from "./order.js";

// D14（2026-11-23）：系统自动建立、未命名的模型窗口标题统一为英文 Window，
// 不自动编号、不取网页标题/URL。常量定义在 model.js（无循环依赖），此处 re-export 兼容。
export { DEFAULT_WINDOW_TITLE } from "./model.js";
// 历史默认节点标题（旧版本系统默认值），仅用于迁移识别，不用于新建。
const LEGACY_WINDOW_TITLES = ["当前浏览器窗口"];
export const CURRENT_WINDOW_TITLE = DEFAULT_WINDOW_TITLE; // 兼容旧导入（指向新默认值）

// 把历史系统默认节点迁移为新默认标题；无法识别为用户手工命名的窗口不动。
export function migrateDefaultWindowTitles(model) {
  let migrated = 0;
  for (const w of model.windows || []) {
    if (LEGACY_WINDOW_TITLES.includes(w.title) || /^窗口\s*\d+$/.test(w.title)) {
      w.title = DEFAULT_WINDOW_TITLE;
      migrated += 1;
    }
  }
  return migrated;
}

// D11（2026-11-23）：采集范围全部纳入——http(s) / chrome://（含历史记录页）/ about: /
// file:// / chrome-extension:// 等一律视为可采集页面；不再用 http(s) 白名单过滤。
// L3（2026-11-24 UI 审计）：排除 TabHarbor 自身扩展页（工具窗口 / 主页 / 侧边栏），
// 否则用户打开插件工具页时会被同步成模型树里的游离标签。
// P0-2（2026-11-25 审计）：url 为空时回退 pendingUrl（导航提交前新标签仍有有效 tabId）。
// P0-3（2026-12-03）：工具页地址常带 ?query / #hash（深链到设置、音乐面板），
// 只锚定 .html 结尾会漏判，工具页因此被当成普通网页补进模型。口径与 locate.js 对齐。
const OWN_EXT_PAGES = [
  /\/window\/window\.html(\?.*|#.*)?$/i,
  /\/home\/home\.html(\?.*|#.*)?$/i,
  /\/sidebar\/sidebar\.html(\?.*|#.*)?$/i,
];
const isOwnExtPage = (s) => OWN_EXT_PAGES.some((re) => re.test(s));
export const pageAddressOf = (t) =>
  t && typeof t === "object" ? String(t.url || t.pendingUrl || "") : String(t || "");
const isWebUrl = (t) => {
  const s = pageAddressOf(t).trim();
  return s.length > 0 && !isOwnExtPage(s);
};
// TH-PLAN-2026-12-01-03 P0-5（2026-12-01）：语义更名——判定的是「可采集标签」，
// 只排除自身三页（chrome://、about: 明确目标页、file://、其他扩展页均可采集）。
// isWebUrl 名称继续用于内部既有调用（兼容），新代码读 side 请用 isCollectibleTab。
export const isCollectibleTab = isWebUrl;

// D17：叶子是否仍对应一个打开的浏览器标签页 —— 只信 tabId，无 URL 兜底。
function stillOpen(t, openIds) {
  return t.tabId != null && openIds.has(t.tabId);
}

// D17：在窗口后代里按 tabId 找已存在的叶子（避免重复补入同一标签页）。
function findRepresented(model, winId, tab, matched) {
  if (tab.id == null) return null;
  const pool = descendantsOf(model, winId).filter((n) => n.kind === "tab");
  return pool.find((leaf) => leaf.tabId === tab.id && !matched.has(leaf.id));
}

// 单个窗口的直属标签对齐（D15：关闭网页不删除模型记录）：
// 退——直属标签不再有对应浏览器标签页 → 保留节点、置 open=false、清空旧 tabId
//     （URL/标题/备注/父节点位置全部保留；只有移入回收站才移出模型树）；
// 补——浏览器标签页在窗口后代里找不到代表 → 补入窗口直属；
// 回写——tabId 精确命中的既有叶子，同步浏览器最新标题/URL/favicon（N6，不覆盖备注）。
// P0-3（2026-12-03）：模型层守卫——只收「可采集标签」。
// 候选层（locate.js）已排除自身三页，但宿主可能把全量标签直接喂给对齐流程
// （bootAlign 降级路径 / 快照反向校验）。工具页一旦被补成叶子并回填 tabId，
// 树上就会出现「TabHarbor 工具页」游离标签，定位反查也可能命中它。
const collectibleTabs = (tabs) => (tabs || []).filter((t) => isCollectibleTab(t));

// P0-3：清理历史脏叶子——自动补入时误收的自身工具页叶子。
// 只删「无备注」的纯工具页叶子（自动生成的垃圾数据）；用户改过备注的节点
// 视为用户数据，保留节点，仅由对齐流程解除 tabId 绑定并置关闭。
export function pruneToolPageLeaves(model) {
  if (!model || !Array.isArray(model.tabs)) return 0;
  const before = model.tabs.length;
  model.tabs = model.tabs.filter((t) => {
    if (t.kind !== "tab") return true;
    if (String(t.note || "").trim()) return true;
    return !isOwnExtPage(pageAddressOf(t).trim());
  });
  return before - model.tabs.length;
}

// P0-2（2026-12-04 复核）：补入新标签时的锚点解析（三级回退）。
// 1) openerTabId 对应叶子——「从哪个标签点开的」是父容器最强的信号；
// 2) 已表征的 active 叶子；
// 3) 浏览器上该标签前一个有效标签的叶子（新标签常紧跟在来源标签右侧）。
// 与文档给的三级顺序差异：这里把 opener 提到 active 之前。文档顺序在「用户点链接」
// 场景下等价（新标签自己就是 active，leafByTabId 命中不到 → 落到 opener），但后台开标签
// （ctrl+点击 / 其它来源 create）时 active 常停在别的分组里，先取 active 会把新叶子挂进
// 错误的分组，而 alignLeafOrder 的重排只在同父容器内生效、纠正不回来。opener 缺失时才看 active。
// 所有候选都必须与 win 同窗口：跨窗口锚点一律丢弃，否则新叶子会被挂进别的窗口子树。
function resolveInsertAnchor(model, win, tab, tabs) {
  const sameWin = (node) => {
    if (!node) return null;
    const top = topWindowOf(model, node.id);
    return top && top.id === win.id ? node : null;
  };
  const byOpener = sameWin(tab.openerTabId != null ? leafByTabId(model, tab.openerTabId) : null);
  if (byOpener) return byOpener;
  const activeTab = (tabs || []).find(
    (x) =>
      x.active === true &&
      x.id != null &&
      x.id !== tab.id &&
      (x.windowId == null || win.windowId == null || x.windowId === win.windowId)
  );
  const byActive = sameWin(activeTab ? leafByTabId(model, activeTab.id) : null);
  if (byActive) return byActive;
  const selfIndex = Number(tab.index);
  if (!Number.isFinite(selfIndex)) return null;
  const before = (tabs || [])
    .filter((x) => x.id != null && x.id !== tab.id && Number.isFinite(Number(x.index)))
    .filter((x) => x.windowId == null || win.windowId == null || x.windowId === win.windowId)
    .filter((x) => Number(x.index) < selfIndex)
    .sort((a, b) => Number(b.index) - Number(a.index));
  for (const x of before) {
    const prev = sameWin(leafByTabId(model, x.id));
    if (prev) return prev;
  }
  return null;
}

function syncWindowTabs(model, win, openTabs) {
  const tabs = collectibleTabs(openTabs);
  const openIds = new Set(tabs.map((t) => t.id).filter((v) => v != null));
  const matched = new Set();
  const pool = descendantsOf(model, win.id).filter((n) => n.kind === "tab");
  // 已被 tabId 精确匹配占用的 tabId（避免同 URL 另一个打开标签被 URL 兜底抢到已绑定的叶子）
  const claimedTabIds = new Set();
  for (const t of childrenOf(model, win.id).filter((n) => n.kind === "tab")) {
    if (!stillOpen(t, openIds)) {
      t.open = false;
      // D15：清掉失效绑定，但保留 URL/标题/备注与父节点位置
      delete t.tabId;
    }
  }
  // 第一遍：tabId 精确匹配（优先，已绑定叶子绝不被 URL 兜底抢走）
  for (const t of tabs) {
    if (t.id == null) continue;
    const hit = pool.find((leaf) => leaf.tabId === t.id && !matched.has(leaf.id));
    if (!hit) continue;
    matched.add(hit.id);
    claimedTabIds.add(t.id);
    // N6：仅对 tabId 精确命中的叶子回写浏览器最新元数据，不覆盖用户备注
    if (t.title) hit.title = t.title;
    if (t.url) hit.url = t.url;
    if (t.favIconUrl) hit.favicon = t.favIconUrl;
    hit.open = true;
  }
  // 第二遍（D17）：仅按 tabId 精确命中；无 tabId 的浏览器标签被视为全新标签补入模型。
  // 不再做 URL 兜底——同一 URL 可开多个标签，按 URL 匹配会串到错误节点。
  for (const t of tabs) {
    if (t.id != null && claimedTabIds.has(t.id)) continue;
    const hit = findRepresented(model, win.id, t, matched);
    if (hit) {
      matched.add(hit.id);
      continue;
    }
    // 配对中的窗口可能刚从别的 bucket 转来，id 不变但 kind 需按数组归属重新确认
    if (win.kind !== "window" || !model.windows.includes(win)) continue;
    // P0-1（2026-11-25）：新补入叶子插到锚点叶子之后；锚点不存在则窗口末尾。
    // P0-2（2026-12-04 复核）：父容器取锚点自己的 parentId——锚点在嵌套组里时必须挂进该组。
    // 原来固定传 win.id，而 insertTabAfter 要求 anchor.parentId === parentId，
    // 锚点在组内时必然失配 → 新叶子永远挂窗口根、排在数组末尾，渲染先组后散叶，视觉上掉到最下面。
    const anchor = resolveInsertAnchor(model, win, t, tabs);
    const leaf = insertTabAfter(
      model,
      t.title || pageAddressOf(t),
      t.url || "",
      anchor ? anchor.parentId : win.id,
      anchor ? anchor.id : null
    );
    if (t.id != null) leaf.tabId = t.id;
    leaf.open = true;
    // 2026-12-04 复核 P0：标记「本轮补入」——alignLeafOrder 只对带标记的新叶子做单侧吸附
    // （紧邻 opener，归属信号足够强），用户手动拖出的散叶不受单侧吸附影响。落盘前清除。
    leaf[AUTO_INSERTED_FLAG] = true;
  }
  return model;
}

// 启动归类（单窗口旧语义，保留给「只有当前浏览器窗口」的场景与既有测试）：
// 确保「当前浏览器窗口」节点存在，并与其标签严格对齐（多退少补）。
// openTabs: [{ id: 浏览器 tabId, title, url }]；空列表时不动模型（0 个标签不建窗）。
export function bootAlign(model, openTabs) {
  if (!openTabs || openTabs.length === 0) return model;
  let win = model.windows.find((w) => w.title === CURRENT_WINDOW_TITLE);
  if (!win) win = addWindow(model, CURRENT_WINDOW_TITLE);
  syncWindowTabs(model, win, openTabs);
  // P0-3：单窗口降级路径同样清理历史工具页脏叶子
  pruneToolPageLeaves(model);
  return model;
}

// F2：启动时把真实浏览器窗口与模型窗口配对，并逐窗口对齐直属标签。
// realWindows: [{ id, focused, tabs: [{ id, title, url }] }]
// 只对「至少含一个 http(s) 网页」的真实窗口建/配模型窗口——纯扩展页、新标签页窗口不入树。
export function pairWindows(model, realWindows, focusedWindowId) {
  const list = (realWindows || []).filter(
    (w) => w && w.id != null && Array.isArray(w.tabs) && w.tabs.some((t) => isWebUrl(t))
  );
  if (list.length === 0) return { paired: 0, created: 0 };
  const used = new Set();
  const bind = (rw, win) => {
    rw.__win = win;
    used.add(win.id);
  };

  // 1) windowId 精确匹配（上一轮已经绑定过的窗口）
  for (const rw of list) {
    const win = model.windows.find((w) => w.windowId === rw.id && !used.has(w.id));
    if (win) bind(rw, win);
  }

  // 2) 「当前浏览器窗口」节点优先绑定聚焦窗口（保持既有单窗口语义）
  const focusId = focusedWindowId != null ? focusedWindowId : list.find((w) => w.focused)?.id;
  const curNode = model.windows.find((w) => w.title === CURRENT_WINDOW_TITLE && !used.has(w.id));
  const focusReal = list.find((rw) => !rw.__win && rw.id === focusId);
  if (curNode && focusReal) bind(focusReal, curNode);

  // 3) 标签重叠度——L2/D25（2026-11-24 UI 审计）：只按 windowId/tabId 精确配对，
  // 删除 URL 重叠计分（同一 URL 可开多个标签，URL 计分会串窗）；配不上的模型窗口保留离线。
  // tabId 命中计 1 分，取重叠最多者认回原窗口。
  for (const rw of list) {
    if (rw.__win) continue;
    const ids = new Set(rw.tabs.map((t) => t.id).filter((v) => v != null));
    let best = null;
    let bestScore = 0;
    for (const win of model.windows) {
      if (used.has(win.id)) continue;
      let score = 0;
      for (const leaf of descendantsOf(model, win.id)) {
        if (leaf.kind !== "tab") continue;
        if (leaf.tabId != null && ids.has(leaf.tabId)) score += 1;
      }
      if (score > bestScore) {
        best = win;
        bestScore = score;
      }
    }
    if (best) bind(rw, best);
  }

  // 4) 仍未匹配的真实窗口 → 新建模型窗口（D14：标题统一英文 Window，不取网页标题/URL）
  let created = 0;
  for (const rw of list) {
    if (rw.__win) continue;
    bind(rw, addWindow(model, DEFAULT_WINDOW_TITLE, null, rw.id));
    created += 1;
  }

  // 5) 逐窗口对齐直属标签；顺带修正 windowId
  let paired = 0;
  for (const rw of list) {
    const win = rw.__win;
    if (!win) continue;
    if (win.windowId !== rw.id) win.windowId = rw.id;
    // P0（m11790）：只把真正的网页标签（http(s)）同步进模型；
    // about:blank / chrome-extension:// 等内部页面不建模型叶子，避免顶层游离标签。
    syncWindowTabs(
      model,
      win,
      (rw.tabs || []).filter((t) => isWebUrl(t))
    );
    paired += 1;
  }

  // 6) 未配对的模型窗口 = 其真实窗口已不存在 → 清失效绑定（转为离线窗口，节点与子树保留）
  for (const win of model.windows) {
    if (!used.has(win.id) && win.windowId != null) delete win.windowId;
  }
  return { paired, created };
}

// 打开态派生（D17）：返回打开节点 id 集合（tabId 精确命中 + 祖链上的分组/窗口）。
// 只信 tabId，无 URL 兜底——同一链接多开时不会串点亮错误节点。
export function computeOpenIds(model, openTabs) {
  const tabIds = new Set((openTabs || []).map((t) => t.id).filter((v) => v != null));
  const open = new Set();
  const byId = new Map();
  for (const k of ["windows", "groups", "tabs"]) for (const n of model[k]) byId.set(n.id, n);
  for (const t of model.tabs) {
    if (t.tabId == null || !tabIds.has(t.tabId)) continue;
    open.add(t.id);
    let cur = byId.get(t.id);
    while (cur && cur.parentId) {
      open.add(cur.parentId);
      cur = byId.get(cur.parentId);
    }
  }
  return open;
}

// P0（m11790）：启动快照同步合并流程——读取浏览器真实窗口+标签，
// 映射到模型 Window、挂靠已打开标签（open=true）、合并不覆盖用户分组、反向校验失效 open。
// 同步完成后执行不变式校验 + 自动修复（生产模式），开发模式只打印脏节点不修复。
// @returns { paired, created, invariant }
export function syncBrowserSnapshot(model, snapshot, opts = {}) {
  // snapshot: { windows: [{id,focused,tabs:[{id,url,title}]}], tabs: [...] }
  const realWindows = snapshot?.windows || [];
  const allTabs = snapshot?.tabs || [];
  const dev = !!opts.dev;
  const focusedWindowId = realWindows.find((w) => w.focused)?.id;
  // P0-2（2026-11-23）：同步前的模型快照，用于精确判定「模型是否真的变了」。
  // 后台必须凭 changed 落盘，不能只看 invariant.repaired || created——
  // 补入新标签/改挂父节点/校正 open 时两者都可能为 false。
  const before = JSON.stringify([model.windows, model.groups, model.tabs]);

  // D14：迁移历史系统默认窗口标题（旧「当前浏览器窗口」/「窗口 N」→ Window）
  const titleMigrated = migrateDefaultWindowTitles(model);

  // 1) 用既有配对流程（windowId→重叠度→新建）映射窗口并挂靠标签
  const { paired, created } = pairWindows(model, realWindows, focusedWindowId);

  // 2) 游离标签挂靠（N3）：严格按 tabId → 所属真实窗口 windowId → 模型窗口精确定位。
  //    不再用网页标题匹配模型窗口，也不再默认挂到 model.windows[0]——
  //    多真实窗口场景下那会把所有标签混挂到首个窗口。
  const flat = allTabs.filter((t) => isWebUrl(t));
  const usedTabIds = new Set();
  for (const win of model.windows) {
    for (const leaf of descendantsOf(model, win.id)) {
      if (leaf.kind === "tab" && leaf.tabId != null) usedTabIds.add(leaf.tabId);
    }
  }
  // tabId → 真实窗口（只按 tabId 精确匹配，不用 URL，避免同 URL 多开误判）
  const tabToRealWindow = new Map();
  for (const rw of realWindows) {
    for (const rt of rw.tabs || []) {
      if (rt.id != null) tabToRealWindow.set(rt.id, rw);
    }
  }
  for (const t of flat) {
    if (t.id != null && usedTabIds.has(t.id)) continue;
    // 定位所属真实窗口 → 已绑定的模型窗口（windowId 精确匹配）
    const rw = t.id != null ? tabToRealWindow.get(t.id) : null;
    const ownerWin = rw ? model.windows.find((w) => w.windowId === rw.id) : null;
    if (!ownerWin) {
      // 找不到可靠归属的游离标签：不挂到任意窗口，跳过（invariants 会记录游离脏节点）
      continue;
    }
    // D17：不再按 URL 兜底命中既有叶子——同 URL 多开无法区分，一律作为新标签补入。
    // 挂到该窗口下首个分组（与 9 格矩阵「标签→窗口」一致），无分组时直挂窗口。
    // P0-1（2026-11-25）：新叶子按激活锚点插到其后；既有已绑定叶子不因浏览器 index 重排。
    // 2026-12-04 复核：这里原来引用了未定义的 firstGroup（游离标签一进来就 ReferenceError，
    // 被 SW 的 try/catch 吞掉 → 该标签静默不入树）。改为：锚点父容器优先，无锚点才落首个分组/窗口。
    const anchor = resolveInsertAnchor(model, ownerWin, t, allTabs);
    const firstGroup = childrenOf(model, ownerWin.id).find((n) => n.kind === "group");
    const parentId = anchor ? anchor.parentId : firstGroup ? firstGroup.id : ownerWin.id;
    const leaf = insertTabAfter(
      model,
      t.title || pageAddressOf(t),
      t.url || "",
      parentId,
      anchor && anchor.parentId === parentId ? anchor.id : null
    );
    leaf.tabId = t.id;
    leaf.open = true;
    leaf[AUTO_INSERTED_FLAG] = true; // 同上：本轮补入标记，alignLeafOrder 用完即清
    usedTabIds.add(t.id);
  }

  // 3) 反向校验：D15——浏览器快照已无此标签时只置关闭态、清失效 tabId，保留模型记录
  //    N6：对 tabId 精确命中的既有叶子回写浏览器最新标题/URL/favicon（不覆盖 note）
  // P0-3（2026-12-03）：反向校验同样只认可采集标签——工具页 tabId 不算「还开着」，
  // 否则误收的工具页叶子会被永久点亮（open=true）且 tabId 永不清除。
  const byTabId = new Map(
    allTabs.filter((t) => t.id != null && isCollectibleTab(t)).map((t) => [t.id, t])
  );
  const tabIds = new Set(byTabId.keys());
  for (const t of model.tabs) {
    const actuallyOpen = t.tabId != null && tabIds.has(t.tabId);
    if (actuallyOpen) {
      t.open = true;
      // N6：tabId 精确命中的叶子回写最新元数据
      const live = t.tabId != null ? byTabId.get(t.tabId) : null;
      if (live) {
        if (live.title) t.title = live.title;
        if (live.url) t.url = live.url;
        if (live.favIconUrl) t.favicon = live.favIconUrl;
      }
    } else if (t.open === true || t.tabId != null) {
      t.open = false;
      delete t.tabId; // D15：清失效绑定但保留 URL/标题/备注/父位
    }
  }

  // 3.5) P0-3：清掉历史误收的工具页叶子（无备注才删，有备注只解绑）
  const pruned = pruneToolPageLeaves(model);

  // 4) 不变式校验 + 修复
  const invariant = validateTree(model, {
    fix: !dev, // 开发模式只打印脏节点；生产自动修复
    dev,
    snapshot: allTabs,
  });
  const changed =
    titleMigrated > 0 ||
    pruned > 0 ||
    before !== JSON.stringify([model.windows, model.groups, model.tabs]);
  return { paired, created, changed, invariant, pruned };
}

// R5（m10454）：删空重读——模型被删空（无窗口/分组/标签）时重新读取浏览器
// 当前网页状态，重建「当前浏览器窗口」展示未关闭网页。非空模型不动，返回是否重建。
export function realignIfEmpty(model, openTabs) {
  if (model.windows.length || model.groups.length || model.tabs.length) return false;
  if (!openTabs || openTabs.length === 0) return false;
  bootAlign(model, openTabs);
  return true;
}
