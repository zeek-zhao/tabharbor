// ============================================================================
// src/ui/shell/events.js —— 事件域（C 区）唯一实现（R6-PR4 出仓）
// ----------------------------------------------------------------------------
// 方案书：docs/refactor/2026-12-12_r6-plan.md §1.3 D 区 / §4 PR-4。
// 浏览器标签事件（onCreated/onRemoved/onUpdated）、focusResync（visibilitychange/
// focus）、onMessage 桥、storage.onChanged 80ms 合并增量刷新与主宿主 keydown
// （matchAction→dispatchPanelAction）整体迁至本模块；由 shell.js 以
// bindStoreEvents(ctx) 单次接线。依赖单向同 actions.js；可重绑定键 deps.* 活读。
// ============================================================================
import * as keymap from "../../core/keymap.js";
import { perfCounters } from "../../core/perf.js";
import { findNode } from "../../core/model.js";

export function bindStoreEvents(deps) {
  const {
    body,
    root,
    mainHost,
    scheduleRefresh,
    refreshOpen,
    applyOpenState,
    render,
    buildFingerprints,
    favoriteUrls,
    updateTrashBadge,
    treeOps,
    childrenDepth,
    buildRenderIndex,
    buildOpenCounts,
    renderChildrenInner,
    themeOf,
    applyTheme,
    refreshGhProxyState,
    syncSettingRows,
    syncBackupFields,
    refreshKeyTables,
    syncOpenOnlyButtons,
    syncOpenModeButtons,
    dispatchPanelAction,
  } = deps;

  document.addEventListener("keydown", async (e) => {
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
    // AI 任务：快捷键改动作注册表 + 本地 keymap（可录制/冲突提示/恢复默认）。
    // 左右方向键：→ 聚焦当前网页、← 回到插件面板；均可在设置里重新录制。
    const action = keymap.matchAction(deps.settings.keymap, e);
    if (!action) return;
    await dispatchPanelAction(action, e, mainHost);
  });
  // ---- 浏览器标签事件 → 实时刷新打开态（D8 联带修复）----
  // 刚 create 的标签 url 为 ""、真实地址在 pendingUrl，导航提交后才落 url；
  // 依赖单次 query 拿不到打开态，必须监听 onCreated/onRemoved/onUpdated。
  let tabsTimer = 0;
  const tabsChanged = () => {
    clearTimeout(tabsTimer);
    // 批量事件去抖；置顶 PiP 浮窗打开时同步刷新迷你列表（D5）
    tabsTimer = setTimeout(() => {
      // refreshOpen 内 applyOpenState 同步共享派生态，并通过 pipRefresh 一并刷新 PiP 控制器（同源）
      void refreshOpen();
    }, 150);
  };
  if (typeof chrome !== "undefined" && chrome.tabs?.onCreated) {
    chrome.tabs.onCreated.addListener(tabsChanged);
    if (chrome.tabs.onRemoved) chrome.tabs.onRemoved.addListener(tabsChanged);
    // D13（2026-11-23）：补齐跨窗口移动/挂靠事件，UI 打开态同步刷新。
    for (const evt of ["onAttached", "onDetached", "onMoved"]) {
      chrome.tabs?.[evt]?.addListener?.(tabsChanged);
    }
    if (chrome.tabs.onUpdated)
      chrome.tabs.onUpdated.addListener((tabId, info) => {
        // 合并审计 P0-3（2026-11-24）：加载期也需去抖刷新——导航提交前 status=loading、
        // info.url 尚未提交（目标在 pendingUrl），若只在 complete 刷新会停留在灰色。
        // 沿用 150ms 批量去抖，不逐事件整树重渲染。
        if (info.url || info.status === "complete" || info.status === "loading" || info.pendingUrl)
          tabsChanged();
      });
  }
  // D13a：面板激活 / 聚焦时主动拉一次快照兜底（后台事件漏发或 SW 未唤醒时）
  // ——仅请求后台同步并刷新打开态，不新增任何手动刷新入口。
  const focusResync = () => {
    if (typeof chrome === "undefined" || !chrome.runtime?.sendMessage) {
      void refreshOpen();
      return;
    }
    try {
      chrome.runtime.sendMessage({ type: "tabharbor:resync" }, () => {
        void refreshOpen();
      });
    } catch {
      void refreshOpen();
    }
  };
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) focusResync();
  });
  window.addEventListener("focus", focusResync);

  // P0-2（2026-12-04）：接收其它扩展文档的刷新广播（侧边栏 ↔ 独立窗 ↔ 主页）。
  // 去抖入口与本地刷新共用，避免「广播 + storage.onChanged」各刷一次造成双刷。
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg && msg.type === "tabharbor:refresh") scheduleRefresh();
    });
  }

  // ---- P0（m11790）：浏览器标签/窗口动态变动 → 快照重同步，保证模型树不变式 ----
  // onCreated/onAttached/onDetached/onMoved + windows.onCreated/onRemoved：
  // 标签跨原生窗口移动时自动切换宿主 Window，不破坏用户分组。
  // 动态联动由 background/service-worker 统一监听并在 storage 层落盘；
  // UI 通过下方 storage.onChanged 订阅刷新，避免 UI 定时器重渲染与拖拽/折叠交互竞态。

  // ---- 存储联动 ----
  let modelRefreshTimer = 0;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    // 2026-12-05 复核（P3-2）：SW 在权限 onAdded/onRemoved 后写 ghProxyPermTick，
    // 面板据此重算 GitHub 加速徽标（手动撤销权限后不再 stale 到重开面板）。
    if (changes.ghProxyPermTick) void refreshGhProxyState(mainHost);
    // O1（2026-11-23 UI 审计）：浏览器命令快捷键广播（service-worker 写 storage.cmd）→ UI 订阅。
    // 把 locate-tab / expand-all / collapse-all 等命令落到对应页面动作。
    if (changes.cmd && changes.cmd.newValue) {
      const name = changes.cmd.newValue.name;
      if (name === "locate-tab") root.querySelector("#btnLocate")?.click();
      else if (name === "expand-all") {
        deps.collapsed = new Set();
        void render();
      } else if (name === "collapse-all") {
        deps.collapsed = new Set([...deps.m.windows, ...deps.m.groups].map((n) => n.id));
        void render();
      } else if (name === "open-side") {
        try {
          chrome.sidePanel?.open?.();
        } catch {
          // 忽略：无 sidePanel API（测试环境/独立窗口）
        }
      }
    }
    if (["windows", "groups", "tabs", "trash"].some((key) => changes[key])) {
      deps.m = {
        ...deps.m,
        ...Object.fromEntries(
          ["windows", "groups", "tabs", "trash"]
            .filter((key) => changes[key])
            .map((key) => [key, changes[key].newValue || []])
        ),
      };
      // 2026-11-28 浏览器实测任务：storage 变更 80ms 合并（多条模型键同批只刷一次）。
      // 结构未变时只增量刷新打开态 class，不重建整树——避免与用户折叠/选中交互竞态
      // （整树 innerHTML 重建会吃掉折叠态）；结构变化才回退整树刷新。
      // trash 变更涉及角标/列表，走整树刷新（角标在 render 内更新）。
      if (changes.trash) {
        window.clearTimeout(modelRefreshTimer);
        void render();
        return;
      }
      window.clearTimeout(modelRefreshTimer);
      modelRefreshTimer = window.setTimeout(() => {
        void (async () => {
          // 搜索过滤态：DOM 只是模型的子集，直接整树刷新最安全。
          // D4：openOnly 同为展示层过滤（DOM ⊂ 模型），走整树刷新。
          if (deps.searchQ || (deps.settings && deps.settings.openOnly)) {
            await refreshOpen();
            return;
          }
          const nextFp = buildFingerprints(deps.m);
          const prevFp = treeOps.lastFingerprints;
          const sameIds =
            prevFp.size === nextFp.size && [...nextFp.keys()].every((id) => prevFp.has(id));
          if (!sameIds) {
            await refreshOpen();
            return;
          }
          // A2：ID 集合一致但内容指纹可能变化（标题/URL/父级/tabId/备注）。
          const changed = [...nextFp.entries()].filter(
            ([id, info]) => prevFp.get(id)?.sig !== info.sig
          );
          if (!changed.length) {
            // 结构/内容都一致：只刷新打开态等派生态，不重建 DOM（避免吃掉折叠/选中交互）。
            await applyOpenState();
            body.querySelectorAll(".leaf[data-id]").forEach((el) => {
              const node = findNode(deps.m, el.dataset.id);
              const open = node?.tabId != null && deps.openIds.has(node.id);
              el.classList.toggle("open", !!open);
              el.classList.toggle("dimmed", !open);
              const fav = el.querySelector(".fav");
              if (fav) {
                fav.classList.toggle("on", !!open);
                fav.classList.toggle("off", !open);
              }
            });
            deps.pipRefresh();
            return;
          }
          // 内容变化：按受影响父级子树局部重建。父级归属变化时新旧父级都要重建；
          // 窗口自身内容变化或父级容器无法定位时，回退整树刷新。
          const parents = new Set();
          let safe = true;
          for (const [id, info] of changed) {
            const prev = prevFp.get(id);
            for (const pid of [prev?.parentId, info.parentId]) {
              if (!pid) {
                safe = false;
                break;
              }
              parents.add(pid);
            }
            if (!safe) break;
          }
          if (!safe || !parents.size) {
            await refreshOpen();
            return;
          }
          const targets = [...parents].map((pid) => ({
            pid,
            el: body.querySelector(`.node[data-id="${pid}"] > .node-children`),
          }));
          if (targets.some((t) => !t.el)) {
            await refreshOpen();
            return;
          }
          await applyOpenState();
          const index = buildRenderIndex(deps.m);
          const opts = {
            openIds: deps.openIds,
            favicons: deps.favicons,
            linkShow: !!deps.settings.linkShow,
            selectedId: deps.selectedId,
            collapsed: deps.collapsed,
            index,
            openCounts: buildOpenCounts(index, deps.openIds),
            favoriteUrls: favoriteUrls(),
          };
          for (const { pid, el } of targets) {
            el.innerHTML = renderChildrenInner(deps.m, pid, opts, childrenDepth(el));
          }
          treeOps.lastFingerprints = nextFp;
          perfCounters.domNodes = body.querySelectorAll("*").length;
          updateTrashBadge();
          deps.pipRefresh();
        })();
      }, 80);
    }
    if (changes.settings) {
      const prevOpenOnly = !!(deps.settings && deps.settings.openOnly);
      // P0-2（2026-12-02 审计）：跨端 openMode 一致性——单按钮态随订阅同步。
      const prevOpenModeBackground = (deps.settings && deps.settings.openTabMode) === "background";
      // P0-2（2026-12-01）：跨端星标一致性——对比主页常用网址集合是否变化。
      const prevFavUrls = favoriteUrls();
      deps.settings = changes.settings.newValue || {};
      deps.m.settings = deps.settings;
      applyTheme(document, themeOf(deps.settings));
      syncSettingRows();
      syncBackupFields();
      // 2026-11-29 AI 任务（阶段 B）：设置变更（含 keymap）后录制表与只读表同步刷新。
      refreshKeyTables();
      // D4（2026-12-01 固化任务）：其他端切换「只看已打开」→ 本端按钮态 + 视图同步。
      if (!!(deps.settings && deps.settings.openOnly) !== prevOpenOnly) {
        syncOpenOnlyButtons();
        void refreshOpen();
      }
      // P0-2（2026-12-02 审计）：其他端切换前后台打开 → 本端按钮态同步。
      if (
        ((deps.settings && deps.settings.openTabMode) === "background") !==
        prevOpenModeBackground
      ) {
        syncOpenModeButtons();
      }
      // P0-2（2026-12-01）：其他端收藏/移出 → 本端星标状态同步（重渲染取新集合）。
      const nextFavUrls = favoriteUrls();
      if (
        prevFavUrls.size !== nextFavUrls.size ||
        [...prevFavUrls].some((u) => !nextFavUrls.has(u))
      ) {
        void refreshOpen();
      }
    }
  });
}
