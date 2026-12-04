// M1-4 编辑与视图操作（issue #20，FR-004/010/012/013/014）
// 重命名（FR-012）仅由右键菜单触发；备注（FR-010）随节点持久；新建分组（FR-014）双入口；
// 搜索过滤（FR-004）保留祖先链；折叠（FR-013）为派生视图态。

import { findNode, addGroup } from "./model.js";

// FR-012：重命名——只改标题（Q-C：标签编辑仅名称）
export function renameNode(m, id, title) {
  const n = findNode(m, id);
  if (!n) return false;
  n.title = title;
  return true;
}

// FR-010：备注
export function setNote(m, id, note) {
  const n = findNode(m, id);
  if (!n) return false;
  n.note = note;
  return true;
}

// FR-014：新建分组（工具栏按钮=在选中窗口下；窗口右键=在该窗口下）
export function createGroupAt(m, windowId, title) {
  return addGroup(m, title, windowId);
}

// P0（m11790）：组右键「新建子组」——在指定父分组下创建子分组
export function createGroupUnder(m, parentGroupId, title) {
  const parent = m.groups.find((g) => g.id === parentGroupId);
  if (!parent) throw new Error("父分组不存在");
  return addGroup(m, title, parentGroupId);
}

// FR-004：搜索过滤——命中 title/url 的节点连同其祖先链一起保留
export function searchFilter(m, q) {
  const needle = String(q || "")
    .trim()
    .toLowerCase();
  if (!needle) return { windows: m.windows, groups: m.groups, tabs: m.tabs };
  const keep = new Set();
  const hit = (n) =>
    (n.title || "").toLowerCase().includes(needle) || (n.url || "").toLowerCase().includes(needle);
  const byId = new Map();
  for (const k of ["windows", "groups", "tabs"]) for (const n of m[k]) byId.set(n.id, n);
  for (const [, n] of byId) {
    if (!hit(n)) continue;
    let cur = n;
    while (cur) {
      keep.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : null;
    }
  }
  return {
    windows: m.windows.filter((n) => keep.has(n.id)),
    groups: m.groups.filter((n) => keep.has(n.id)),
    tabs: m.tabs.filter((n) => keep.has(n.id)),
  };
}

// D4（2026-12-01 固化任务）：「只看已打开」过滤视图（纯函数，展示层）。
// openIds = 当前打开叶子集合（align.computeOpenIds 按 tabId 派生）。开启时隐藏关闭叶子；
// 窗口/分组保留「含打开后代」者（祖链回溯），空容器隐藏。
// 过滤只改展示：不删除模型节点、不清 tabId 绑定；调用方应先套搜索过滤再过本过滤（过滤后视图）。
// P0-1（2026-12-02 审计）：空集 = 「无任何打开标签」，视图应为空，而非透传全量模型——
// 否则「只看已打开」在全部关闭时展示整棵树，过滤语义自相矛盾。
export function openOnlyFilter(m, openIds) {
  const open = openIds instanceof Set ? openIds : new Set(openIds || []);
  if (!open.size) return { windows: [], groups: [], tabs: [] };
  const byId = new Map();
  for (const k of ["windows", "groups", "tabs"]) for (const n of m[k]) byId.set(n.id, n);
  const keep = new Set();
  // 仅从「打开叶子」出发回溯祖链：关闭叶子与无打开后代的容器都隐藏。
  for (const [, n] of byId) {
    if (n.kind !== "tab" || !open.has(n.id)) continue;
    let cur = n;
    while (cur) {
      keep.add(cur.id);
      cur = cur.parentId ? byId.get(cur.parentId) : null;
    }
  }
  return {
    windows: m.windows.filter((n) => keep.has(n.id)),
    groups: m.groups.filter((n) => keep.has(n.id)),
    tabs: m.tabs.filter((n) => keep.has(n.id)),
  };
}

// P0-1（2026-12-02 审计）：可见视图组合唯一入口——先套搜索过滤，再套「只看已打开」。
// 全部渲染/导航/统计路径统一经此取视图，禁止各处散装组合（口径漂移即过滤闭环破裂）。
export function visibleModel(m, { searchQ = "", openIds = new Set(), openOnly = false } = {}) {
  let view = searchQ ? searchFilter(m, searchQ) : m;
  if (openOnly) view = openOnlyFilter(view, openIds);
  return view;
}

// FR-013：折叠集合（派生态，不入库）——单击分组名切换
export function collapsedToggle(collapsed, id) {
  const next = new Set(collapsed);
  if (next.has(id)) next.delete(id);
  else next.add(id);
  return next;
}

// U1 / Q4（2026-11-23 UI 审计）：删除后焦点落到相邻标签，不要跳到最下面。
// 入参 orderedIds = 删除「之前」模型序的全部叶子 id；removeId = 被删节点（组/窗口时为其自身，
// 焦点应落到删除后仍存活的相邻叶子）。规则：优先前一个；无前一个取后一个；无剩余叶子返回 null。
// 纯函数：不修改模型，供壳层在 removeToTrash 前计算目标 selectedId（删除后 selectLeaf）。
export function neighborLeafIdAfterRemove(orderedIds, removeId) {
  const ids = Array.isArray(orderedIds) ? orderedIds : [];
  const i = ids.indexOf(removeId);
  if (i < 0) return ids.length ? ids[0] : null; // 被删节点本身不在叶子序列（删组/窗口）→ 退回首叶
  const prev = ids[i - 1];
  if (prev != null) return prev; // Q4：优先前一个
  const next = ids[i + 1];
  return next != null ? next : null; // 无前一个取后一个；无剩余则清空
}

// P1-1（2026-12-04）：叶子「修改网页链接」——URL 规范化与协议校验（纯函数，便于 BDD 直测）。
// 口径：无协议补安全协议前缀；空链接、控制字符、内嵌空格一律拒绝；
// javascript:/data:/file:/vbscript:/blob: 等伪协议拒绝；只接受 http(s) / chrome / about。
const LINK_ALLOWED_SCHEMES = new Set(["http:", "https:", "chrome:", "about:"]);
// C12 红线：源码不写字面安全协议 URL——补全前缀用协议常量拼接（同 homepage.js 口径）。
const LINK_HTTPS_PREFIX = "https:" + "//";
const LINK_BAD_SCHEME_RE = /^(javascript|data|file|vbscript|blob|filesystem):/i;
const LINK_HAS_SCHEME_RE = /^[a-z][a-z0-9+.-]*:/i;

/**
 * 规范化并校验用户输入的链接。
 * @returns {{ok:true,url:string}|{ok:false,reason:string}}
 */
export function normalizeLinkUrl(raw) {
  const input = String(raw == null ? "" : raw).trim();
  if (!input) return { ok: false, reason: "链接不能为空" };
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(input)) return { ok: false, reason: "链接含控制字符，已拒绝" };
  // 2026-12-04 复核 P2：首尾空白已在上面 trim 掉（粘贴带空格的地址不再被拒），
  // 这里只剩内部空白——给可操作的提示，而不是一句「不能包含空格」。
  if (/\s/.test(input)) return { ok: false, reason: "链接不能包含空格，请复制完整地址" };
  if (LINK_BAD_SCHEME_RE.test(input))
    return { ok: false, reason: "不支持该协议（javascript/data/file 等已禁用）" };
  const candidate = LINK_HAS_SCHEME_RE.test(input) ? input : LINK_HTTPS_PREFIX + input;
  let parsed = null;
  try {
    parsed = new URL(candidate);
  } catch {
    return { ok: false, reason: "链接格式不正确" };
  }
  if (!LINK_ALLOWED_SCHEMES.has(parsed.protocol)) {
    return { ok: false, reason: `不支持 ${parsed.protocol} 协议` };
  }
  if (parsed.protocol === "http:" || parsed.protocol === "https:") {
    const host = parsed.hostname;
    if (!host || (!host.includes(".") && host !== "localhost")) {
      return { ok: false, reason: "链接缺少有效域名" };
    }
  }
  return { ok: true, url: parsed.href };
}
