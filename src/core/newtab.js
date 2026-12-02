// 新标签页接管状态检测（O10，2026-12-02 复核）
// 背景：旧实现用 chrome.tabs.query({ active: true, currentWindow: true }) 判断「新标签页是否
// 已被扩展主页接管」。侧边栏与 Document PiP 里的 currentWindow 指向的是宿主自己的窗口，不是
// 用户刚打开的新标签页所在窗口——检测必然取错标签，导致「重新检测」给出反向结论。
//
// 口径：不依赖 currentWindow。跨窗口扫全部标签，按「扩展主页 URL 身份」判定是否已存在接管后
// 的主页标签；命中多个时优先 active，其次 lastAccessed 最大（最近打开的那个）。
// 纯函数、零 IO：BDD 直接构造标签数组断言，不依赖真实 chrome。

/** 地址是否就是扩展主页（容忍 query / hash 后缀，不做模糊前缀匹配）。 */
export function isHomePageUrl(url, homeUrl) {
  const u = String(url || "");
  const h = String(homeUrl || "");
  if (!u || !h) return false;
  return u === h || u.startsWith(`${h}?`) || u.startsWith(`${h}#`);
}

const lastAccessedOf = (t) => {
  const v = Number(t && t.lastAccessed);
  return Number.isFinite(v) ? v : 0;
};

/**
 * 判定接管是否生效。
 * @param {Array} tabs chrome.tabs.query({}) 的全量结果（跨窗口）
 * @param {string} homeUrl chrome.runtime.getURL(主页路径)
 * @returns {{taken: boolean, tab: object|null, scanned: number}}
 */
export function detectHomeTakeover(tabs, homeUrl) {
  const list = Array.isArray(tabs) ? tabs : [];
  const hits = list.filter(
    (t) => t && t.id != null && isHomePageUrl(t.url || t.pendingUrl, homeUrl)
  );
  if (!hits.length) return { taken: false, tab: null, scanned: list.length };
  const active = hits.find((t) => t.active);
  const pick =
    active || [...hits].sort((a, b) => lastAccessedOf(b) - lastAccessedOf(a))[0] || hits[0];
  return { taken: true, tab: pick, scanned: list.length };
}
