// ============================================================================
// src/ui/shell/tree.js —— 视图派生域（R6-PR3 自 shell.js 出仓，方案书 §1.3 A3~A11）
// ----------------------------------------------------------------------------
// 范围（对应 shell.js 原 A4~A10 区块与顶层 N3 派生函数）：
//   顶层 deriveOpenState + queryOpenTabs   一次 tabs.query 派生打开态集合/图标表
//   A4  applyOpenState                     派生态写回（openIds/favicons + PiP 同步）
//   A5  nodeSignature/buildFingerprints/childrenDepth   增量内容指纹
//   A6  startChunkedExpand                 大树分块展开（300 节点阈值 / 每块 150 叶）
//   A7  updateCollapsedNode + favoriteUrls 折叠分组局部刷新 + 星标 URL 集合
//   A8  render/updateTrashBadge/refreshAllHostViews/refreshOpen
//       整树渲染 + 回收站徽标 + 三端统一刷新入口
//   A9  broadcastRefresh + scheduleRefresh 跨宿主广播 + 80ms 去抖合并
//   A10 removeToTrash + reloadModelFromStore 回收站删除 + 导入恢复整体换绑
//
// 依赖单向（方案书 §1.3）：本模块只 import core/*，不 import shell.js / 兄弟模块。
// 共享态经 createShellContext 注册表（shell.js 装配处）以 deps 注入：
//   - 可重绑定（let）的 m/settings/openIds/favicons/collapsed/selectedId/searchQ
//     一律是 getter 活引用：无 await 间隙的同步函数入口取一次（const m = deps.m，
//     与原闭包逐次读绑定等价）；跨 await 的读取/写入用 deps.* 逐次活读
//     （导入恢复期间 m 可能整体换绑）；整体换绑写回 deps.openIds = … 等 setter。
//   - 稳定引用（root/body/toast/say/pipState/perfTabsQuery/render* 等）直接解构。
//   - pipRefresh 是 shell.js 侧 let（PiP 控制器创建后注入 render），经
//     deps.pipRefresh() 在调用时刻活读——引导期首刷时为空操作（原口径）。
// 函数体除上述共享态注入点外逐字随迁（方案书 §3.2：pin 切片锚点随函数迁移）。
// ============================================================================

import * as store from "../../core/repository.js";
import * as tabsOp from "../../core/tabs-op.js";
import * as trashOp from "../../core/trash-op.js";
import { realignIfEmpty, computeOpenIds } from "../../core/align.js";
import * as editOp from "../../core/edit-op.js";
import { findNode } from "../../core/model.js";
import { perfCounters, measurePerf, visibleBatches } from "../../core/perf.js";

// 增量内容指纹基线（A2）：id -> { sig, parentId }。shell.js 增量刷新区（H4）经
// treeOps.lastFingerprints getter/setter 读写。
let lastFingerprints = new Map(); // id -> { sig, parentId }

// 折叠局部刷新的分块写入代号（取消契约：代号失配的在途写入立即失效）。
let foldChunkSeq = 0;

// 统一刷新入口的去抖计时器（80ms 内本地刷新与远端广播合并成一次）。
let refreshTimer = 0;

export function createTreeOps(deps) {
  const {
    root,
    body,
    toast,
    say,
    pipState,
    perfTabsQuery,
    ensureDropzone,
    renderTree,
    renderEmpty,
    renderStats,
    buildRenderIndex,
    buildOpenCounts,
    renderChildrenInner,
    subtreeLeafCount,
    renderChildrenLevel,
    renderTabsSlice,
  } = deps;

  async function deriveOpenState(m) {
    const empty = { openIds: new Set(), favicons: new Map() };
    try {
      if (typeof chrome === "undefined" || !chrome.tabs?.query) return empty;
      const tabs = await perfTabsQuery({});
      // 合并审计 P0-3（2026-11-24）：拆分「存活集合」与「展示集合」。
      // 打开态只信 tabId，与 URL 无关——Chrome 标签在导航提交前 url 为空、目标在 pendingUrl，
      // 若先按 url 非空过滤会把存活 tabId 排除，导致「先亮后灰」误判（违背 D17 tabId-only）。
      // liveTabs：所有 tabId 非空的标签，用于 computeOpenIds，不按 url/pendingUrl 过滤。
      const liveTabs = tabs.filter((t) => t != null && t.id != null);
      const openIds = computeOpenIds(
        m,
        liveTabs.map((t) => ({ id: t.id }))
      );
      const favicons = new Map();
      for (const t of liveTabs) {
        // 展示 URL 优先 t.url，为空回退 t.pendingUrl；仅用于决定「是否值得取图标」，
        // 不用于点亮叶子（pendingUrl 不参与任何绑定/点亮）。favicon 缺失走通用兜底图标。
        const shownUrl = String(t.url || t.pendingUrl || "");
        if (!shownUrl.trim()) continue;
        if (t.favIconUrl) favicons.set(`id:${t.id}`, t.favIconUrl);
      }
      return { openIds, favicons };
    } catch {
      return empty;
    }
  }

  // 浏览器当前打开的页面（D11：全部类型）→ bootAlign/realignIfEmpty 入参 [{id,title,url}]
  async function queryOpenTabs() {
    if (typeof chrome === "undefined" || !chrome.tabs?.query) return [];
    const tabs = await perfTabsQuery({});
    // 2026-11-25 审计 P0-2：不再因 url 为空丢弃有 tabId 的标签（导航提交前地址在 pendingUrl）。
    // 快照元数据统一携带 pendingUrl/index/active/windowId；绑定仍只按 tabId。
    return tabs
      .filter((t) => t.id != null && String(t.url || t.pendingUrl || "").trim().length > 0)
      .map((t) => ({
        id: t.id,
        title: t.title || t.url || t.pendingUrl || "",
        url: t.url,
        pendingUrl: t.pendingUrl,
        index: t.index,
        active: !!t.active,
        windowId: t.windowId,
        // P0-2（2026-12-04）：新标签的来源标签——补入时用它定位父容器（可能是嵌套组）。
        openerTabId: t.openerTabId,
      }));
  }

  // ---- A4~A10（原 shell.js 区块，函数体逐字随迁，仅共享态改走 deps 注入） ----
  const applyOpenState = async () => {
    const st = await deriveOpenState(deps.m);
    deps.openIds = st.openIds;
    deps.favicons = st.favicons;
    // R6-PR3：openIds/favicons 是 shell.js 闭包 let（出仓后经 deps 活读，setter 换绑后的
    // 最新值；原闭包写法等价于读刚赋值的同一引用）。
    pipState.openIds = new Set(deps.openIds);
    pipState.favicons = deps.favicons;
  };
  // A2（2026-11-29 复核 P1）：增量刷新内容指纹。
  // 只比对 DOM data-id 集合会漏掉「id 不变、标题/URL/父级/tabId/备注变了」的情况，
  // 造成 DOM 残留旧文案/旧归属。指纹刻意不含 open/collapsed/selectedId 等派生态——
  // 打开态与选中态由 applyOpenState + class 切换刷新，不应触发 DOM 重建。
  const nodeSignature = (n) =>
    [n.kind, n.parentId || "", n.title || "", n.url || "", n.tabId ?? "", n.note || ""].join(
      "\u0001"
    );
  const buildFingerprints = (model) => {
    const map = new Map();
    const nodes = [...(model.windows || []), ...(model.groups || []), ...(model.tabs || [])];
    for (const n of nodes) map.set(n.id, { sig: nodeSignature(n), parentId: n.parentId || null });
    return map;
  };
  // 局部重建用的深度：子树深度 = 祖先 .node 个数（窗口 0 → 其子 1）。
  const childrenDepth = (el, hostBody) => {
    let depth = 0;
    let cur = el.parentElement;
    while (cur && cur !== hostBody) {
      if (cur.classList?.contains("node")) depth++;
      cur = cur.parentElement;
    }
    return depth;
  };
  // ===== 2026-12-01 大子树分块展开（方案 A，docs/2026-12-01_EXPAND_PERF_PLAN.md）=====
  // 子树叶子数超过阈值时，展开首帧只写目标直属层（展开子分组的子树为空占位），
  // 深层后代按 rAF 分块填充；完成契约 = 目标子树叶子全部出现在 DOM（基准/E2E 按叶子数等待）。
  // 取消契约 = children.dataset.foldGen 代号失配或元素断连（再次折叠/整树重渲染）即中止在途写入。
  // 拖拽悬停展开保持同步整写（拖拽需要即时完整落点），不走分块。
  const EXPAND_CHUNK_THRESHOLD = 300;
  const EXPAND_CHUNK_LEAVES = 150;
  const startChunkedExpand = (hostBody, children, viewModel, nodeId, opts, depth) => {
    const gen = ++foldChunkSeq;
    children.dataset.foldGen = String(gen);
    // 目标容器校验代号；子分组容器只校验连接性——它们是目标后代，
    // 目标代号失配清空时自然断连，同样满足取消契约。
    const alive = (el) => !!el && el.isConnected && el.dataset.foldGen === String(gen);
    const resolveChildren = (parentId) =>
      parentId === nodeId
        ? children
        : hostBody
            .querySelector(`.node[data-id="${parentId}"]`)
            ?.querySelector(":scope > .node-children");
    // 队列项：{parentId, depth, tabsStart, groupsQueued}。
    // 首处理：浅层整写（分组容器 + 前 150 标签）并入队展开子分组；之后每次追加 ≤150 标签。
    const queue = [{ parentId: nodeId, depth, tabsStart: 0, groupsQueued: false }];
    const processItem = (item) => {
      const el = resolveChildren(item.parentId);
      if (!el || !el.isConnected) return false;
      if (item.parentId === nodeId && !alive(el)) return false;
      const tabs = opts.index.tabsByParent.get(item.parentId) || [];
      if (!item.groupsQueued) {
        item.groupsQueued = true;
        measurePerf("renders", () => {
          el.innerHTML = renderChildrenLevel(
            viewModel,
            item.parentId,
            opts,
            item.depth,
            EXPAND_CHUNK_LEAVES
          );
        });
        for (const g of opts.index.groupsByParent.get(item.parentId) || []) {
          if (!(opts.collapsed && opts.collapsed.has(g.id))) {
            queue.push({
              parentId: g.id,
              depth: item.depth + 1,
              tabsStart: 0,
              groupsQueued: false,
            });
          }
        }
        item.tabsStart = Math.min(tabs.length, EXPAND_CHUNK_LEAVES);
      } else {
        const end = Math.min(tabs.length, item.tabsStart + EXPAND_CHUNK_LEAVES);
        measurePerf("renders", () => {
          el.insertAdjacentHTML(
            "beforeend",
            renderTabsSlice(viewModel, item.parentId, opts, item.tabsStart, end)
          );
        });
        item.tabsStart = end;
      }
      if (item.tabsStart < tabs.length) queue.push(item);
      return true;
    };
    const pump = () => {
      if (!alive(children)) return;
      const item = queue.shift();
      if (!item) {
        if (hostBody === body) perfCounters.domNodes = body.querySelectorAll("*").length;
        return;
      }
      if (!processItem(item)) return;
      requestAnimationFrame(pump);
    };
    requestAnimationFrame(pump);
  };
  const updateCollapsedNode = (
    hostBody,
    nodeId,
    view,
    viewOpenIds = deps.openIds,
    viewFavicons = deps.favicons
  ) => {
    const nodeEl = hostBody?.querySelector(`.node[data-id="${nodeId}"]`);
    const children = nodeEl?.querySelector(":scope > .node-children");
    if (!nodeEl || !children) return false;
    const isCollapsed = view.collapsed.has(nodeId);
    nodeEl.classList.toggle("collapsed", isCollapsed);
    if (isCollapsed) {
      // 代号变化使任何在途分块写入立即失效（取消契约）。
      children.dataset.foldGen = String(++foldChunkSeq);
      measurePerf("renders", () => {
        children.innerHTML = "";
      });
    } else {
      // D4（2026-12-01 固化任务）：局部展开与整树同源——先「只看已打开」再搜索。
      // P0-1（2026-12-02 审计）：组合入口统一为 visibleModel（搜索先于 openOnly）。
      // 过滤集合用宿主自身打开态（viewOpenIds 默认共享 openIds），与整树过滤口径一致。
      const viewModel = editOp.visibleModel(deps.m, {
        searchQ: view.searchQ,
        openIds: viewOpenIds,
        openOnly: !!(deps.settings && deps.settings.openOnly),
      });
      const index = buildRenderIndex(viewModel);
      const opts = {
        openIds: viewOpenIds,
        favicons: viewFavicons,
        linkShow: !!deps.settings.linkShow,
        selectedId: view.selectedId,
        collapsed: view.collapsed,
        index,
        openCounts: buildOpenCounts(index, viewOpenIds),
        favoriteUrls: favoriteUrls(),
      };
      const depth = childrenDepth(children, hostBody);
      if (subtreeLeafCount(index, nodeId) <= EXPAND_CHUNK_THRESHOLD) {
        measurePerf("renders", () => {
          children.innerHTML = renderChildrenInner(viewModel, nodeId, opts, depth);
        });
      } else {
        startChunkedExpand(hostBody, children, viewModel, nodeId, opts, depth);
      }
    }
    if (hostBody === body) perfCounters.domNodes = body.querySelectorAll("*").length;
    return true;
  };
  // TH-PLAN-2026-12-01-03 P0-2（D2）：星标收藏集合——主页常用网址规范化 URL（trim 后精确比对）。
  const favoriteUrls = () =>
    new Set(
      ((deps.settings.homepage && deps.settings.homepage.sites) || []).map((s) =>
        String((s && s.url) || "").trim()
      )
    );
  const render = async () => {
    const m = deps.m,
      searchQ = deps.searchQ,
      openIds = deps.openIds,
      favicons = deps.favicons,
      settings = deps.settings,
      selectedId = deps.selectedId,
      collapsed = deps.collapsed;
    // D4（2026-12-01 固化任务）：「只看已打开」过滤视图。搜索遵循过滤后视图：先过滤再匹配。
    // P0-1（2026-12-02 审计）：组合入口统一 visibleModel（先搜索后 openOnly）。
    let view = editOp.visibleModel(m, {
      searchQ,
      openIds,
      openOnly: !!(settings && settings.openOnly),
    });
    // 2026-11-28 浏览器实测任务：父级索引 O(n) 预构建 + 渲染计数/耗时/DOM 节点数。
    const index = buildRenderIndex(view);
    measurePerf("renders", () => {
      body.innerHTML = view.windows.length
        ? renderTree(view, {
            openIds,
            favicons,
            linkShow: !!settings.linkShow,
            selectedId,
            collapsed,
            index,
            favoriteUrls: favoriteUrls(),
          })
        : renderEmpty(settings.openOnly ? "open-only" : "");
    });
    perfCounters.domNodes = body.querySelectorAll("*").length;
    if (perfCounters.domNodes > 500) visibleBatches(perfCounters.domNodes, 500);
    // A2：整树渲染后记录内容指纹基线，供 storage 变更时的增量判断使用。
    lastFingerprints = buildFingerprints(view);
    ensureDropzone();
    const stats = root.querySelector("#stats");
    if (stats) stats.innerHTML = renderStats(view, openIds);
    body.classList.toggle("show-link", !!settings.linkShow);
    updateTrashBadge();
  };
  // C6（2026-12-02 复核）：主宿主也暴露统一 render 钩子，供共享动作分发/键鼠动作复用。
  // R6-PR3：mainHost 是 shell.js bootShell 闭包 let（出仓后不在本模块作用域），经 deps 活读
  //（ctx 注册表以 getter 登记 mainHost，见 shell.js 装配处）。
  deps.mainHost.render = render;
  const updateTrashBadge = () => {
    const badge = root.querySelector("#trashBadge");
    if (!badge) return;
    const n = (deps.m.trash || []).length;
    badge.style.display = n ? "inline-block" : "none";
    badge.textContent = String(n);
  };
  // 唯一刷新入口：派生态 + 主宿主 + 同源 PiP 一起刷（P0-2：三端同步不得只刷当前 DOM）。
  const refreshAllHostViews = async () => {
    await applyOpenState();
    await render();
    deps.pipRefresh();
  };
  const refreshOpen = refreshAllHostViews;
  // P0-2（2026-12-04）：三端同步——同一扩展的侧边栏 / 独立窗 / 主页是不同 document，
  // 各自持有一份模型副本。模型落盘后靠 chrome.storage.onChanged 同步；打开态这类
  // 「不落盘的派生态」则需要显式广播，避免各宿主各刷各的、彼此看到旧状态。
  // 同一 document 内的置顶小窗由 pipRefresh 同步（同源共享模型），不走消息，天然不双刷。
  const broadcastRefresh = (reason) => {
    try {
      chrome?.runtime?.sendMessage?.({ type: "tabharbor:refresh", reason: reason || "" });
    } catch {
      // 无 runtime（测试环境）时忽略
    }
  };
  // 统一刷新入口（80ms 去抖）：本地刷新与远端广播合并成一次，禁止双刷。
  const scheduleRefresh = () => {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => {
      refreshTimer = 0;
      void refreshOpen();
    }, 80);
  };
  // R5（m10454）：删除到回收站后的统一收尾——若模型被删空且浏览器仍有
  // 未关闭网页，重新读取当天浏览器状态重建「当前浏览器窗口」展示。
  const removeToTrash = async (id, msg) => {
    // 2026-11-24 回收站口径定稿：删除入回收站 = 模型节点移出 + 同步关闭对应真实网页。
    //   容器（窗口/分组）：closeNode 关闭子树内全部存活网页（逐叶按 tabId，失败跳过该叶）。
    //   叶子：tabId 仍存活时先 closeLeaf 关闭；标签已不存在视为无需关闭，照常入站。
    //   关闭调用抛错：不入回收站（避免模型与浏览器状态不一致），给出可读失败提示。
    const node = findNode(deps.m, id);
    if (!node) return;
    const isContainer = node.kind !== "tab";
    const hadBoundTab = !isContainer && node.tabId != null;
    let closed = 0;
    try {
      if (isContainer) {
        closed = await tabsOp.closeNode(chrome, deps.m, id);
      } else if (hadBoundTab) {
        closed = await tabsOp.closeLeaf(chrome, deps.m, id);
      }
    } catch (err) {
      say(
        "删除失败：关闭网页出错（" +
          (err && err.message ? err.message : err) +
          "），节点未移入回收站"
      );
      return;
    }
    const entry = trashOp.trashNode(deps.m, id, new Date().toLocaleString("zh-CN"));
    if (!entry) return;
    try {
      if (realignIfEmpty(deps.m, await queryOpenTabs())) {
        msg = `${msg}；已重新读取浏览器打开状态`;
      }
    } catch {
      // 无浏览器 API（测试环境）时跳过重读
    }
    await store.saveModel(deps.m);
    await refreshOpen();
    if (closed) msg = `${msg}；已同步关闭 ${closed} 个网页`;
    else if (hadBoundTab) msg = `${msg}；对应网页已不存在，未重复关闭`;
    toast(msg);
  };
  const reloadModelFromStore = async () => {
    const next = await store.loadAll();
    deps.m.windows = next.windows;
    deps.m.groups = next.groups;
    deps.m.tabs = next.tabs;
    deps.m.trash = next.trash;
    if (next.settings) deps.settings = next.settings;
    return next;
  };

  return {
    deriveOpenState,
    queryOpenTabs,
    applyOpenState,
    nodeSignature,
    buildFingerprints,
    childrenDepth,
    startChunkedExpand,
    updateCollapsedNode,
    favoriteUrls,
    render,
    updateTrashBadge,
    refreshAllHostViews,
    refreshOpen,
    broadcastRefresh,
    scheduleRefresh,
    removeToTrash,
    reloadModelFromStore,
    get lastFingerprints() {
      return lastFingerprints;
    },
    set lastFingerprints(value) {
      lastFingerprints = value;
    },
  };
}
