// TH2 共享渲染入口（FR-001：双模式复用同一渲染函数、同一数据源）
// 容器 .node-row 含折叠控件与行内动作；标签 .leaf 含标题、链接、备注及复制/关闭/删除动作；
// 标签为 .leaf(.fav + .title + .link + .note + copy-x + close-x 仅已开)。
// 折叠（FR-013 / D5 评审稿）：折叠的窗口或分组都不渲染子树（与原型 display:none 等效，DOM 更小）。
// 窗口折叠时其直属标签与所有子组全部隐藏，展开后恢复。
// opts：openIds（align 派生）、linkShow、selectedId、collapsed（Set，折叠派生视图态）
// R8（m10454）：图标放大（12→14px）并加深（颜色由 CSS --fg1 控制）
// N3（m10950）：标签前缀显示「浏览器标签页自身图标」（favicon）。派生数据由 shell
// 从 chrome.tabs 的 favIconUrl 传入（D17：只按 tabId 精确取，无 URL 兜底）；
// H1（2026-11-24）：打开/关闭状态只由 favicon 的 .on（彩色高亮）/.off（灰度）表达，
// 不再并列渲染独立状态圆点；无图标时回退通用兜底图标 .fav-generic。
const TRI =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M8 5l8 7-8 7" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const CP =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><rect x="9" y="9" width="11" height="11" rx="2" stroke="currentColor" stroke-width="2"/><path d="M5 15V6a2 2 0 0 1 2-2h7" stroke="currentColor" stroke-width="2"/></svg>';
const XI =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
// 2026-11-27 P0：行尾「删除到回收站」垃圾桶按钮（容器与叶子共用，Delete 快捷键保留）。
const TRASH =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M9 3h6v2h5v2H4V5h5V3zM6 8h12l-1 13H7L6 8zm4 2v9h2v-9h-2zm4 0v9h2v-9h-2z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
// M2/B8（2026-11-24 菜单审计）：行尾「重命名」铅笔按钮，容器与标签共用；复用 openEditModal。
const PENCIL =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M3 17.2V21h3.8L17.9 9.9l-3.8-3.8L3 17.2zM20.7 7.1a1 1 0 0 0 0-1.4l-2.4-2.4a1 1 0 0 0-1.4 0l-1.8 1.8 3.8 3.8 1.8-1.8z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
// TH-PLAN-2026-12-01-03 P0-2（2026-12-01）：标签行星标收藏——空心星未收藏，.on 实心高亮已收藏；
// 收藏进插件主页常用网址（分类固定 other），不调用 chrome.bookmarks/history。
// P1-1（2026-12-04）：叶子「修改网页链接」——链条图标，与重命名（改标题）入口独立。
const LINK =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M10 13a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.7 1.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M14 11a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.7-1.7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
const STAR =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.6 9.7l5.8-.8L12 3.6z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>';
// 星标比对口径（D2）：规范化 URL = 去首尾空白后精确比对（与壳层收藏逻辑一致）。
const normUrl = (u) => String(u || "").trim();
// U2（2026-11-24 UI 审计）：行内两个加号——「添加标签」用页面+加号（page-plus），
// 「添加分组」用文件夹+加号（folder-plus）；两者语义不同、图标有区别，均 14px 紧凑 SVG。
// 2026-11-29 阶段 E3：删除无调用的 PLUS 别名，只保留语义明确的 PAGE_PLUS / FOLDER_PLUS。
const PAGE_PLUS =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M13 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2v-7" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M7 8h6M7 12h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M18 13v8M14 17h8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const FOLDER_PLUS =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 11v6M9 14h6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
// U5 / Q2（2026-11-23 UI 审计）：无缓存 favicon 时的通用兜底图标（按协议选形），
// 关闭态由 CSS `.fav.off` 置灰、打开态正常着色，取代「状态点+可选图标」双前缀。
// A single post-order pass per render counts opened/closed descendant leaves for every container.
// This avoids rescanning overlapping subtrees once per window/group in containerOpen().
export const buildOpenCounts = (index, openIds = new Set()) => {
  const counts = new Map();
  const stack = [];
  for (const [id, node] of index.nodeById) {
    if (node?.kind === "window") stack.push({ id, visited: false });
  }
  while (stack.length) {
    const frame = stack.pop();
    const groups = index.groupsByParent.get(frame.id) || [];
    if (!frame.visited) {
      stack.push({ id: frame.id, visited: true });
      for (let i = groups.length - 1; i >= 0; i--) {
        stack.push({ id: groups[i].id, visited: false });
      }
      continue;
    }
    let opened = 0;
    let closed = 0;
    for (const tab of index.tabsByParent.get(frame.id) || []) {
      if (tab.tabId != null && openIds.has(tab.id)) opened++;
      else closed++;
    }
    for (const group of groups) {
      const child = counts.get(group.id);
      if (child) {
        opened += child.opened;
        closed += child.closed;
      }
    }
    counts.set(frame.id, { opened, closed });
  }
  return counts;
};

const GENERIC_FAV = {
  file: '<svg viewBox="0 0 24 24" width="14" height="14"><path d="M6 2h8l4 4v16H6V2zm8 1.5V6h2.5L14 3.5z" fill="currentColor"/></svg>',
  internal:
    '<svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>',
  web: '<svg viewBox="0 0 24 24" width="14" height="14"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 9h18" stroke="currentColor" stroke-width="2"/></svg>',
};
function genericFaviconKind(url) {
  const s = String(url || "");
  if (/^file:/i.test(s)) return "file";
  if (/^(chrome|about|edge|moz-extension|chrome-extension):/i.test(s)) return "internal";
  return "web";
}

// 2026-11-28 浏览器实测任务：父级索引预计算——一次模型更新构建 nodeById /
// groupsByParent / tabsByParent Map，childrenInner 按 parentId O(1) 取子节点，
// 消除每层递归重新 filter 全量 groups/tabs 的 O(n²)。与旧输出顺序完全一致。
export function buildRenderIndex(m) {
  const nodeById = new Map();
  const groupsByParent = new Map();
  const tabsByParent = new Map();
  const push = (map, key, value) => {
    const arr = map.get(key);
    if (arr) arr.push(value);
    else map.set(key, [value]);
  };
  for (const n of [...(m?.windows || []), ...(m?.groups || []), ...(m?.tabs || [])]) {
    if (n && n.id != null) nodeById.set(n.id, n);
  }
  for (const g of m?.groups || []) push(groupsByParent, g.parentId, g);
  for (const t of m?.tabs || []) push(tabsByParent, t.parentId, t);
  return { nodeById, groupsByParent, tabsByParent };
}

export function renderTree(m, opts = {}) {
  const out = [];
  const index = opts.index || buildRenderIndex(m);
  const openCounts = opts.openCounts || buildOpenCounts(index, opts.openIds);
  const nextOpts = opts.index && opts.openCounts ? opts : { ...opts, index, openCounts };
  for (const w of m.windows) {
    out.push(containerOpen(w, nextOpts, 0));
    // D5（评审稿）：窗口与分组共用折叠规则——折叠的窗口子树不进 DOM
    if (opts.collapsed && opts.collapsed.has(w.id)) {
      out.push(`<div class="node-children"></div>`);
    } else {
      out.push(childrenBlock(m, w.id, nextOpts, 1));
    }
    out.push(`</div>`);
  }
  return out.join("");
}

function childrenBlock(m, parentId, opts, depth) {
  return `<div class="node-children">${childrenInner(m, parentId, opts, depth)}</div>`;
}

// F5（m11442）：拖拽悬停展开折叠分组时，只重建该分组的子容器内容——
// 整树重渲染会销毁拖拽源元素，浏览器会直接取消这次拖拽（拖到一半"消失"）。
export function renderChildrenInner(m, parentId, opts, depth) {
  return childrenInner(m, parentId, opts, depth);
}

function childrenInner(m, parentId, opts, depth) {
  // 父级索引优先（O(1) 取子节点），无索引时回退 filter（兼容旧调用方）。
  const index = opts.index || buildRenderIndex(m);
  const groups = index.groupsByParent.get(parentId) || [];
  const tabs = index.tabsByParent.get(parentId) || [];
  let out = "";
  for (const g of groups) {
    out += containerOpen(g, opts, depth);
    if (opts.collapsed && opts.collapsed.has(g.id)) {
      out += `<div class="node-children"></div>`;
    } else {
      out += childrenBlock(m, g.id, opts, depth + 1);
    }
    out += `</div>`;
  }
  // D5：折叠容器的直属标签同样隐藏——childrenInner 只在容器未折叠时被调用，
  // 窗口/分组折叠分支都输出空 .node-children，因此这里无需额外判断。
  for (const t of tabs) out += leafRow(t, opts);
  return out;
}

// 2026-12-01 大子树分块展开（方案 A，docs/2026-12-01_EXPAND_PERF_PLAN.md）：
// 子树叶子计数——纯索引遍历，无 HTML 构建，用于分块阈值判断。
export function subtreeLeafCount(index, nodeId) {
  let total = 0;
  const queue = [nodeId];
  while (queue.length) {
    const pid = queue.shift();
    total += (index.tabsByParent.get(pid) || []).length;
    for (const g of index.groupsByParent.get(pid) || []) queue.push(g.id);
  }
  return total;
}

// 分块展开的单层浅渲染：直属分组容器（展开子分组的子树暂置空占位，由后续块填充）
// + 前 maxTabs 个直属标签。分组在前、标签在后，与 childrenInner 输出顺序一致。
export function renderChildrenLevel(m, parentId, opts, depth, maxTabs = Infinity) {
  const index = opts.index || buildRenderIndex(m);
  let out = "";
  for (const g of index.groupsByParent.get(parentId) || []) {
    out += containerOpen(g, opts, depth);
    out += `<div class="node-children"></div>`;
    out += `</div>`;
  }
  const tabs = index.tabsByParent.get(parentId) || [];
  for (const t of tabs.slice(0, maxTabs)) out += leafRow(t, opts);
  return out;
}

// 分块展开的后续标签片：追加到对应容器 .node-children 末尾。
export function renderTabsSlice(m, parentId, opts, start, end) {
  const index = opts.index || buildRenderIndex(m);
  const tabs = index.tabsByParent.get(parentId) || [];
  let out = "";
  for (const t of tabs.slice(start, end)) out += leafRow(t, opts);
  return out;
}

// 窗口 / 分组容器节点开始（原型：node-row(tri + 名称 + 复制整窗/整组)）
function containerOpen(n, opts, depth) {
  const dim = opts.openIds && !opts.openIds.has(n.id) ? " dimmed" : "";
  const collapsed = opts.collapsed && opts.collapsed.has(n.id) ? " collapsed" : "";
  const pad = 14 * depth;
  const nameCls = n.kind === "window" ? "win-name" : "group-name";
  const copyTip = n.kind === "window" ? "复制整窗" : "复制整组";
  // F6（m11442）：离线窗口（未绑定真实浏览器窗口）给淡色标记 + 悬停提示，
  // 让用户一眼看出「双击其下标签会新建窗口」。
  const offline =
    n.kind === "window" && n.windowId == null
      ? `<span class="offline-dot" title="未绑定浏览器窗口，双击其下标签会新建窗口"></span>`
      : "";
  // U2（2026-11-24 UI 审计）：窗口行与分组行都渲染「添加标签」「添加分组」两个加号，
  // 图标不同（page-plus / folder-plus）。窗口下建分组、分组下建子组；行为由 shell 接线。
  const addTab = `<button class="add-tab-x row-add" data-act="add-tab" title="添加标签" aria-label="在${n.kind === "window" ? "窗口" : "分组"}下添加标签">${PAGE_PLUS}</button>`;
  const addGroup = `<button class="add-group-x row-add" data-act="add-group-inline" title="${n.kind === "window" ? "新建分组" : "新建子组"}" aria-label="${n.kind === "window" ? "新建分组" : "新建子组"}">${FOLDER_PLUS}</button>`;
  const rename = `<button class="rename-x row-add" data-act="rename" title="重命名" aria-label="重命名${n.kind === "window" ? "窗口" : "分组"}">${PENCIL}</button>`;
  const copy = `<button class="copy-x" data-act="copy" title="${copyTip}" aria-label="${copyTip}">${CP}</button>`;
  const openCounts = opts.openCounts?.get(n.id) || { opened: 0, closed: 0 };
  const openCount = openCounts.closed;
  const closeCount = openCounts.opened;
  const openDisabled = openCount === 0;
  const openAll = `<button class="container-open-x row-add" data-act="open-all" title="打开后代标签" aria-label="打开${n.kind === "window" ? "窗口" : "分组"}内全部标签"${openDisabled ? " disabled" : ""}>${PAGE_PLUS}</button>`;
  const closeAll =
    closeCount > 0
      ? `<button class="container-close-x row-add" data-act="close-all" title="关闭已打开后代标签" aria-label="关闭${n.kind === "window" ? "窗口" : "分组"}内已打开标签">${XI}</button>`
      : "";
  const trash = `<button class="trash-x row-add" data-act="trash" title="移入回收站" aria-label="删除${n.kind === "window" ? "窗口" : "分组"}到回收站">${TRASH}</button>`;
  // 容器操作顺序：添加标签、添加分组、打开、关闭、复制、重命名、删除。
  return `<div class="node node-${n.kind}${collapsed}${dim}" data-id="${n.id}" data-kind="${n.kind}" style="padding-left:${pad}px" draggable="true"><div class="node-row" data-target="${n.id}" data-kind="${n.kind}"><span class="tri">${TRI}</span><span class="${nameCls}">${escapeHtml(n.title || "")}</span>${offline}<span class="row-ops">${addTab}${addGroup}${openAll}${closeAll}${copy}${rename}${trash}</span></div>`;
}

// 标签叶子（U5/Q2：favicon 前缀 + 高亮/灰色状态 + title + link + note + 行内按钮）
function leafRow(t, opts) {
  const open = opts.openIds ? opts.openIds.has(t.id) : false;
  const sel = opts.selectedId === t.id ? " selected" : "";
  const dim = open ? "" : " dimmed";
  const link = t.url ? `<span class="link">${escapeHtml(shortUrl(t.url))}</span>` : "";
  const note = t.note ? `<span class="note">· ${escapeHtml(t.note)}</span>` : "";
  // U5 / Q2：favicon 来源优先级 = 实时快照(tabId) → 模型缓存(t.favicon) → 通用兜底图标。
  // 关闭态仍显示缓存/兜底图标，仅以灰色（.off）表达关闭；打开态高亮（.on）。
  // D17：实时图标只按 tabId 精确取，无 URL 兜底。
  const favicons = opts.favicons;
  const liveFav = favicons && t.tabId != null ? favicons.get(`id:${t.tabId}`) : null;
  const favUrl = liveFav || t.favicon || null;
  const stateCls = open ? "on" : "off";
  let fav;
  if (favUrl) {
    fav = `<img class="fav ${stateCls}" src="${escapeHtml(favUrl)}" loading="lazy" decoding="async" alt="" title="${open ? "网页已打开" : "网页未打开"}"/>`;
  } else {
    // O8：内部页 / 文件页 / 扩展页统一通用兜底图标，按协议选形
    const kind = genericFaviconKind(t.url);
    fav = `<span class="fav fav-generic ${stateCls}" title="${open ? "网页已打开" : "网页未打开"}">${GENERIC_FAV[kind]}</span>`;
  }
  // H1（2026-11-24）：前缀只保留 favicon，状态由 .on/.off 表达（去并列状态圆点）
  const prefix = fav;
  // B8：所有图标按钮补 title + aria-label
  // 2026-11-24 行内按钮审计：移除叶子「打开网页」按钮——双击标签 / Enter 负责打开；
  // 关闭态叶子不渲染关闭按钮；已打开叶子的关闭按钮常显（不受 :hover 门控）。
  const renameBtn = `<button class="rename-x" data-act="rename" title="重命名" aria-label="重命名标签">${PENCIL}</button>`;
  const copyBtn = `<button class="copy-x" data-act="copy" title="复制标签" aria-label="复制标签">${CP}</button>`;
  // 2026-11-27 P0：行尾垃圾桶——删除到回收站（右键删除入口移除，Delete 快捷键保留）。
  const trashBtn = `<button class="trash-x" data-act="trash" title="删除到回收站" aria-label="删除到回收站">${TRASH}</button>`;
  // P0-2（2026-12-01）：星标收藏——有 URL 才可收藏（待导航叶子禁用）；已收藏实心高亮。
  const starOn = !!(t.url && opts.favoriteUrls && opts.favoriteUrls.has(normUrl(t.url)));
  const starBtn = t.url
    ? `<button class="star-x${starOn ? " on" : ""}" data-act="favorite-toggle" title="${starOn ? "取消收藏" : "收藏到主页常用网址"}" aria-label="收藏到主页常用网址" aria-pressed="${starOn ? "true" : "false"}">${STAR}</button>`
    : `<button class="star-x" data-act="favorite-toggle" disabled title="待导航标签暂无链接，不可收藏" aria-label="收藏到主页常用网址（不可用）" aria-pressed="false">${STAR}</button>`;
  const closeBtn = open
    ? `<button class="close-x" data-act="close" title="关闭网页" aria-label="关闭网页">${XI}</button>`
    : "";
  // P1-1（2026-12-04）：修改网页链接——仅叶子渲染，与重命名（改标题）分开。
  const linkBtn = `<button class="link-x" data-act="edit-link" title="修改网页链接" aria-label="修改网页链接">${LINK}</button>`;
  // D11（2026-11-23）：内部页（chrome:///about:/file:///chrome-extension://）标题缺失时
  // 用「协议页面」兜底；所有文本走 escapeHtml，异常 URL 不产生裸 HTML。
  const rawTitle = String(t.title || "").trim();
  const internal = /^(chrome|about|file|chrome-extension|edge|moz-extension):/i.exec(
    String(t.url || "")
  );
  const showTitle =
    rawTitle ||
    String(t.url || "").trim() ||
    (internal ? `${internal[1].replace(/-/g, "")} 页面` : "未命名标签");
  // 叶子操作包入 .row-ops 右对齐；关闭态无关闭按钮。
  // 2026-11-27 P0：垃圾桶放最右，为删除到回收站唯一行内入口。
  // P0-2（2026-12-01）：星标放最左（状态切换优先于操作）。
  // O9（2026-12-02 复核）：行级悬浮提示——标题 + 完整 URL（链接显隐关闭时也能看到完整地址）。
  return `<div class="leaf${open ? " open" : ""}${sel}${dim}" data-id="${t.id}" data-kind="leaf" draggable="true" title="${escapeHtml(leafTooltip(t))}">${prefix}<span class="title">${escapeHtml(showTitle)}</span>${link}${note}<span class="row-ops">${starBtn}${closeBtn}${copyBtn}${renameBtn}${linkBtn}${trashBtn}</span></div>`;
}

// FR-008：短链接——去协议头，超长截断
function shortUrl(u) {
  const s = String(u).replace(/^https?:\/\//, "");
  return s.length > 24 ? `${s.slice(0, 24)}…` : s;
}

/**
 * O9（2026-12-02 复核）：标签行悬浮信息——原生 title 展示「标题 + 完整 URL」。
 * 链接显隐关闭（linkShow=false）时行内看不到地址，靠悬浮补全；网址不截断（与行内短链接不同）。
 * 无网址（待导航叶子）显示「待导航标签，暂无网址」，不展示空白。
 * 三端（侧边栏 / 独立窗 / PiP）都经 leafRow 渲染，故只有这一份实现。
 */
export function leafTooltip(t) {
  const title = String((t && t.title) || "").trim();
  const url = String((t && t.url) || "").trim();
  const tail = url || "待导航标签，暂无网址";
  return title && title !== url ? `${title}\n${tail}` : tail;
}

export function escapeHtml(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
}

export function renderEmpty(hint = "") {
  // TH-PLAN-2026-12-02-02 P0-2：openOnly 过滤后无可见窗口时给专属空态与解法提示，
  // 默认空态文案保持不变（openOnly 关闭时仍是「还没有窗口节点」引导）。
  if (hint === "open-only") {
    return `<div class="empty">当前没有已打开网页。关闭「只看已打开」可查看离线标签。</div>`;
  }
  return `<div class="empty">还没有窗口节点。打开插件后会自动归入当前浏览器的窗口。</div>`;
}

export function renderStats(m, openIds) {
  // 已打开为派生态：openIds 由 align.computeOpenIds 产出（标签命中 + 祖链）
  const opened = openIds ? m.tabs.filter((t) => openIds.has(t.id)).length : 0;
  return `<span><b>${m.windows.length}</b> 窗口</span><span><b>${m.groups.length}</b> 分组</span><span><b>${m.tabs.length}</b> 标签</span><span><b>${opened}</b> 已打开</span>`;
}
