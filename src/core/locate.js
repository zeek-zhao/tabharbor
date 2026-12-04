// 定位候选选择（2026-12-02 ecf9a62 复核，O1/2.3 缺口）
// 背景：旧实现只查 { active: true }，当 active 只剩 TabHarbor 自身工具页（独立窗/PiP/侧边栏常态）
// 就直接提示放弃；用户实际希望「点定位就跳到最近在看的那个网页」。
//
// 口径（纯函数，不触网、不读 chrome，便于 BDD 直测）：
// 1) 排除按「页面身份」——只排除本扩展的三个工具页（侧边栏 / 独立窗 / 主页）；
//    不按窗口排除：工具窗口里被用户打开的真实网页仍是合法候选。
// 2) active 中存在真实网页 → 按焦点优先级取：focused 普通窗口 > 任意 focused 窗口 > 第一个。
// 3) active 全是工具页 → 降级到全部已打开标签中 lastAccessed 最大的真实网页（reason=recent-fallback）。
// 4) 没有可用候选 → tab=null，reason 区分 only-tool-pages / no-tabs，调用方给可读提示。

// 工具页路径片段（与 align.js OWN_EXT_PAGES 同口径）。纯路径匹配，不是出站 URL。
const OWN_TOOL_PAGE_RE = /\/(window\/window|home\/home|sidebar\/sidebar)\.html(?:[?#].*)?$/i;

/** 取标签的当前地址（优先已提交 url，其次 pendingUrl）。 */
export function tabUrl(tab) {
  const t = tab || {};
  return String(t.url || t.pendingUrl || "");
}

/**
 * 是否为空白页（无地址 / about:blank）。空白页不是用户「在看的真实网页」，
 * 但在 lastAccessed 排序里常常最新（新开窗口的首个空白标签），会把定位带到空标签上。
 */
export function isBlankPage(tab) {
  const u = tabUrl(tab).trim().toLowerCase();
  return u === "" || u === "about:blank";
}

/** 是否为 TabHarbor 自身工具页（页面身份判定，不看窗口归属）。 */
export function isOwnToolPage(url) {
  return OWN_TOOL_PAGE_RE.test(String(url || ""));
}

const usableTab = (t) => !!t && t.id != null;
const lastAccessedOf = (t) => {
  const v = Number(t && t.lastAccessed);
  return Number.isFinite(v) ? v : 0;
};

/**
 * P0-1（2026-12-04 复核 R1）：定位反查命中的模型叶子再校验一次页面身份。
 * 模型层守卫（align.pruneToolPageLeaves）已挡脏叶子，这里是第二道：
 * 万一历史数据里仍有绑定工具页 tabId 的叶子，定位不得选中/高亮它。
 * @returns {object|null} 命中的叶子；无命中或命中自身工具页返回 null
 */
export function pickLocateLeaf(model, tabId) {
  if (tabId == null || !model || !Array.isArray(model.tabs)) return null;
  const leaf = model.tabs.find((t) => t.tabId === tabId);
  if (!leaf) return null;
  if (isOwnToolPage(leaf.url)) return null;
  return leaf;
}

/**
 * 选出定位目标。
 * @param {{actives?: Array, allTabs?: Array, windows?: Array, preferActive?: boolean}} input
 *   actives: chrome.tabs.query({active:true}) 结果；allTabs: 全量已打开标签（降级时才有）；
 *   windows: chrome.windows.getAll 结果（用于焦点优先级，可缺省）；
 *   preferActive: 默认 true。置顶小窗（Document PiP）传 false —— PiP 窗口会抢焦点，
 *   active 结果与用户「最近在看的网页」无关，按 2026-12-02 提示词要求直接放弃 active，
 *   改为全量真实网页按 lastAccessed 倒序取最近一条。
 * @returns {{tab: object|null, reason: "active"|"recent-fallback"|"only-tool-pages"|"no-tabs", skippedSelfPages: number}}
 */
export function chooseLocateTarget({ actives, allTabs, windows, preferActive = true } = {}) {
  const activeList = Array.isArray(actives) ? actives : [];
  const all = Array.isArray(allTabs) ? allTabs : [];
  const wins = Array.isArray(windows) ? windows : [];
  const winById = new Map(wins.filter((w) => w && w.id != null).map((w) => [w.id, w]));
  const winOf = (t) => winById.get(t && t.windowId);
  const focusedNormal = (t) => {
    const w = winOf(t);
    return !!w && !!w.focused && (w.type ? w.type === "normal" : true);
  };
  const focusedAny = (t) => {
    const w = winOf(t);
    return !!w && !!w.focused;
  };
  // 真实网页 = 有 tabId、不是插件工具页、也不是空白页。
  const isReal = (t) => usableTab(t) && !isOwnToolPage(tabUrl(t)) && !isBlankPage(t);

  // 被跳过的工具页计数（按 id 去重，actives 通常是 allTabs 的子集）：
  // 用于在降级提示里说明「为什么不是当前激活页」。
  const selfIds = new Set();
  for (const t of [...activeList, ...all]) {
    if (usableTab(t) && isOwnToolPage(tabUrl(t))) selfIds.add(t.id);
  }
  const skippedSelfPages = selfIds.size;

  if (preferActive) {
    const activeCandidates = activeList.filter(isReal);
    if (activeCandidates.length) {
      const pick =
        activeCandidates.find(focusedNormal) ||
        activeCandidates.find(focusedAny) ||
        activeCandidates[0];
      return { tab: pick, reason: "active", skippedSelfPages };
    }
  }

  // 降级 / PiP 专属：全量真实网页按最后访问时间倒序；同值时 active 优先，再按原序稳定。
  // lastAccessed 缺失（旧版 Chrome 或测试快照未给）按 0 处理；未传全量时退回 active 列表。
  let pool = [];
  if (all.length) pool = all.filter(isReal);
  else if (!preferActive) pool = activeList.filter(isReal);
  if (pool.length) {
    const sorted = [...pool].sort((a, b) => {
      const diff = lastAccessedOf(b) - lastAccessedOf(a);
      if (diff !== 0) return diff;
      return (b && b.active ? 1 : 0) - (a && a.active ? 1 : 0);
    });
    return { tab: sorted[0], reason: "recent-fallback", skippedSelfPages };
  }

  return {
    tab: null,
    reason: activeList.length || all.length ? "only-tool-pages" : "no-tabs",
    skippedSelfPages,
  };
}
