// ============================================================================
// src/ui/shell/locate.js —— 定位域（R6-PR3 自 shell.js 出仓，方案书 §1.3 E6）
// ----------------------------------------------------------------------------
// 范围（对应 shell.js 原 E6 区块）：
//   locateActiveTab        主页面与 PiP 共用定位（G3：tabId-only，禁止 URL/标题兜底）
//   realignSelectionToView 过滤视图变化后重对齐选中态（不保留幽灵选中）
//   flashLocateHighlight   定位强高亮（2 秒自动清除；普通单击不触发）
//
// 依赖单向（方案书 §1.3）：本模块只 import core/*，不 import shell.js / 兄弟模块。
// 共享态经 createShellContext 注册表（shell.js 装配处）以 deps 注入：
//   - queryOpenTabs/reloadModelFromStore/applyOpenState/render 是 tree.js 产物
//     （稳定函数引用，值登记后直接解构原名，函数体逐字零改写）。
//   - 可重绑定（let）的 m/collapsed/selectedId 是 getter 活引用：locateActiveTab
//     跨多个 await，一律 deps.* 逐次活读，禁止入口快照。
//   - perfTabsQuery/queryRealWindows/requestSwResync 仍是 shell.js 顶层薄壳函数，
//     稳定引用直接解构；mainHost 是 A2 区产物（生命周期内不换绑），解构。
// ============================================================================

import * as locateOp from "../../core/locate.js";
import { syncBrowserSnapshot } from "../../core/align.js";
import { findNode } from "../../core/model.js";

export function createLocate(deps) {
  const {
    root,
    body,
    toast,
    mainHost,
    perfTabsQuery,
    queryRealWindows,
    requestSwResync,
    queryOpenTabs,
    reloadModelFromStore,
    applyOpenState,
    render,
  } = deps;

  // 合并审计 P1-1 / 任务三：TabHarbor 自身工具页判定已下沉到 core/locate.js
  // （isOwnToolPage / chooseLocateTarget），按页面身份排除，不在此重复一份正则。
  // 定位当前激活标签——主页面与 PiP 共用同一套逻辑（G3：tabId-only，禁止 URL/标题兜底）。
  // host 缺省为主页面；isPip 宿主使用自己的 view/body/渲染，结果通过 toast 广播到两端。
  // 2026-12-02 复核（2.3）：候选选择下沉到 core/locate.chooseLocateTarget（纯函数，BDD 直测）。
  // 旧实现只查 active，active 全是自身工具页时直接放弃；现改为按 lastAccessed 降级到最近真实网页。

  const locateActiveTab = async (host = mainHost) => {
    // P0-1（2026-12-01 固化任务）：跨窗口查询激活标签。独立窗/PiP 自身也是浏览器窗口，
    // 旧 { active:true, currentWindow:true } 会命中插件自身页导致无法定位普通网页；
    // 改为全量 active 查询 + 自身工具页（页面身份）排除 + 聚焦普通窗口优先。
    let actives = [];
    try {
      if (typeof chrome?.tabs?.query === "function") {
        actives = (await perfTabsQuery({ active: true })) || [];
      }
    } catch {
      actives = [];
    }
    let winsInfo = null;
    try {
      if (typeof chrome?.windows?.getAll === "function") {
        winsInfo = await chrome.windows.getAll({ populate: false });
      }
    } catch {
      winsInfo = null;
    }
    // 2026-12-02 提示词：置顶小窗（Document PiP）会抢焦点，active 结果与用户「最近在看的
    // 网页」无关，故 PiP 直接放弃 active，改为全量真实网页按 lastAccessed 倒序取最近一条；
    // 侧边栏 / 独立窗仍走「active 优先，无真实页再降级」。
    const pipMode = !!(host && host.isPip);
    const activePick = locateOp.chooseLocateTarget({
      actives,
      allTabs: [],
      windows: winsInfo,
      preferActive: !pipMode,
    });
    let allTabs = [];
    if (pipMode || !activePick.tab) {
      if (typeof chrome?.tabs?.query === "function") {
        try {
          allTabs = (await perfTabsQuery({})) || [];
        } catch {
          allTabs = [];
        }
      }
    }
    const picked = locateOp.chooseLocateTarget({
      actives,
      allTabs,
      windows: winsInfo,
      preferActive: !pipMode,
    });
    const activeTab = picked.tab;
    const activeId = activeTab && activeTab.id != null ? activeTab.id : null;
    if (activeId == null) {
      // P0-1：有打开页但全是插件自身页（独立窗/PiP 常态）→ 提示先打开要定位的网页，
      // 不误报「内部页不在书签树」；连标签都没有时给出权限/无活动标签的可读原因。
      if (picked.reason === "only-tool-pages") {
        toast("当前打开的标签都是 TabHarbor 自身页，请先点击要定位的网页");
      } else {
        toast("无法获取当前激活标签（无浏览器权限或无活动标签）");
      }
      return;
    }
    // tabId-only 反查；未命中先同步真实窗口/标签快照（含未配对窗口配对）再二次反查。
    // P0-1（2026-12-04 R1）：反查后二次校验页面身份——绑在自身工具页上的脏叶子不算命中。
    let target = locateOp.pickLocateLeaf(deps.m, activeId);
    if (!target) {
      try {
        // P2（2026-12-04 复核）：未命中时请 SW 同步并落盘，UI 重读后再反查——
        // UI 不再自己写模型，避免与 SW 的同步结果互相覆盖。
        const sw = await requestSwResync();
        if (sw) {
          await reloadModelFromStore();
          await applyOpenState();
          target = locateOp.pickLocateLeaf(deps.m, activeId);
        } else {
          const realWindows = await queryRealWindows();
          const openTabs = await queryOpenTabs();
          if (realWindows || openTabs.length) {
            const snapshot = {
              windows: realWindows || [],
              tabs: openTabs.length ? openTabs : (realWindows || []).flatMap((w) => w.tabs || []),
            };
            syncBrowserSnapshot(deps.m, snapshot);
            await applyOpenState();
            target = locateOp.pickLocateLeaf(deps.m, activeId);
          }
        }
      } catch {
        // 无浏览器 API（测试环境）时跳过同步，继续下面的明确原因分支
      }
    }
    if (!target) {
      // P0-2（2026-11-25 审计）：区分待导航标签与确无代表叶子，避免误报「不在书签树中」。
      const pending = String(activeTab.pendingUrl || "").trim();
      if (pending) {
        toast("当前标签仍在导航中（地址尚未提交），请稍后重试定位");
      } else {
        toast("当前激活标签未归入书签树，且同步浏览器快照后仍无法归属");
      }
      return;
    }
    // 命中后：按宿主写入选中态、展开祖链、渲染并滚动到可视区。
    const viewCollapsed = host.view ? host.view.collapsed : deps.collapsed;
    const viewBody = host.view ? host.body : deps.body;
    host.view ? (host.view.selectedId = target.id) : (deps.selectedId = target.id);
    let cur = findNode(deps.m, target.parentId);
    while (cur) {
      viewCollapsed.delete(cur.id);
      cur = cur.parentId ? findNode(deps.m, cur.parentId) : null;
    }
    if (host.view) {
      if (host.render) await host.render();
    } else {
      await render();
    }
    const el = viewBody?.querySelector(`.leaf[data-id="${target.id}"]`);
    if (!el) {
      // P0-3（TH-PLAN-2026-12-02-02）：目标存在但被搜索/openOnly 过滤视图隐藏——
      // 明确提示而非静默失败；不加定位高亮（无可见目标）。
      toast("目标被当前过滤视图隐藏：清除搜索或关闭「只看已打开」后可定位显示");
      return;
    }
    el.scrollIntoView({ block: "center" });
    flashLocateHighlight(viewBody, el);
    // 降级路径要说明「为什么不是当前激活页」，避免用户以为定位错位；
    // PiP 走专属兜底（不依赖 active），文案也要说清依据。
    toast(
      picked.reason !== "recent-fallback"
        ? "已定位当前激活标签"
        : pipMode
          ? "已定位最近访问的网页（置顶小窗不依赖当前激活页）"
          : "已定位最近访问的网页（当前激活的是插件自身页）"
    );
  };
  // P0-2（TH-PLAN-2026-12-02-02）：过滤视图变化后重对齐选中态——
  // 原选中叶子被 openOnly/搜索隐藏时不保留幽灵选中，落到首个可见叶子或清空。
  const realignSelectionToView = (view, host = mainHost) => {
    const visibleIds = new Set((view.tabs || []).map((t) => t.id));
    const cur = host.view.selectedId;
    if (!cur || visibleIds.has(cur)) return;
    // O2/C6（2026-12-02 复核）：按宿主写回，PiP 的选中态不再落回主宿主变量。
    host.view.selectedId = view.tabs[0] ? view.tabs[0].id : null;
  };
  // P0-3（2026-12-02 审计）：定位强高亮——目标行 2 秒自动清除；
  // 普通 selectLeaf 不走这里（普通单击不触发定位高亮）。
  let locateHlTimer = 0;
  const flashLocateHighlight = (scope, el) => {
    if (!el) return;
    scope
      ?.querySelectorAll(".leaf.locate-highlight")
      .forEach((n) => n.classList.remove("locate-highlight"));
    el.classList.add("locate-highlight");
    clearTimeout(locateHlTimer);
    locateHlTimer = setTimeout(() => {
      el.classList.remove("locate-highlight");
    }, 2000);
  };

  return { locateActiveTab, realignSelectionToView, flashLocateHighlight };
}
