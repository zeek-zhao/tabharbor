// ============================================================================
// src/ui/shell/drag.js —— 树拖拽域（R6-PR2 自 shell.js 出仓，方案书 §1.3 D1~D5）
// ----------------------------------------------------------------------------
// 范围（对应 shell.js 原 D 区块）：
//   D1 dragKindOf            拖拽类型归一（模型 kind + 数组归属为准，DOM 仅兜底）
//   D2 resolveDrop           落点解析（.leaf/.node/窗口内部/R1 空白区）
//   D3 collectOpenTabIds + targetWindowIdOf + runDragTransaction
//                            拖拽事务（模型快照回滚 + D14 tabs.move 同步 + D15 空窗清理）
//   D4 maybeHoverExpand      折叠分组悬停 600ms 自动展开（主宿主专属，经 ctx 注入）
//   D5 bindTreeDrag          主/PiP 统一树拖拽委托工厂（R6-PR1 已去重，pin 固化）
//
// 依赖单向（方案书 §1.3）：本模块只 import core/*，不 import shell.js / 兄弟模块。
// 共享态经 createShellContext 注册表（shell.js 装配处）以 deps 注入：
//   - 可重绑定（let）的 m/collapsed/settings/openIds/favicons/searchQ/selectedId
//     一律是 getter 活引用：同步函数在入口取一次（`const m = deps.m`），悬停展开的
//     定时器回调在触发时刻再取（600ms 间隙内可能被导入恢复整体换绑）。
//     拖拽是短瞬交互、与导入恢复不并发，入口取用与原闭包逐次读绑定等价。
//   - 稳定引用（root/body/toast/titleOf/refreshOpen/renderChildrenInner 等）直接解构。
// ============================================================================

import * as store from "../../core/repository.js";
import * as tabsOp from "../../core/tabs-op.js";
// P0-1（2026-12-04）：顺序双向同步纯函数（浏览器 → 模型 / 模型 → 浏览器目标 index）
import * as orderOp from "../../core/order.js";
import * as editOp from "../../core/edit-op.js";
import {
  findNode,
  moveLeafAfter,
  moveLeafInto,
  moveNode,
  turnGroupIntoWindow,
  turnWindowIntoGroupUnder,
  promoteGroupToTopWindow,
  promoteLeafToTopWindow,
  boundWindowId,
  topWindowOf,
  childrenOf,
  descendantsOf,
} from "../../core/model.js";
import { conversionRule, kindByMembership, rejection } from "../../core/levels.js";

export function createDragController(deps) {
  // 稳定引用（生命周期内不换绑）；可重绑定共享态见文件头说明，经 deps 活引用读取。
  // root/body 为主宿主根容器（resolveDrop 的 R1 兜底与悬停展开的局部补渲染都用主树）；
  // bindTreeDrag 工厂内的 body 形参按宿主传入，与外层主树 body 同名遮蔽（与 PR-1 一致）。
  const {
    root,
    body,
    toast,
    titleOf,
    refreshOpen,
    renderChildrenInner,
    buildRenderIndex,
    buildOpenCounts,
  } = deps;

  // N1 修正：拖拽类型一律以「模型 kind + 数组归属」为准（levels.kindByMembership），
  // 不信任 DOM data-kind（重渲染/互转后可能读到旧值）。DOM 仅作兜底。
  // 模型里标签的 kind 是 "tab"，落点分支用的是 "leaf"，这里统一归一化（避免两套词表打架）。
  const dragKindOf = (id, fallback) => {
    const m = deps.m;
    const k = kindByMembership(m, id) || fallback || null;
    return k === "tab" ? "leaf" : k;
  };

  // 落点解析：命中最近的 .leaf / .node；找不到时回落到最近容器（拖到容器空白区也有效）
  // P0-B（m11790）：根 R1 空白区（#r1Dropzone）单独识别为 {kind:"root"} —— 组拖到这里升窗。
  // P0-A：窗口「行」= 合并；窗口「内部空白区」(.node-children) = 降级为子组。
  const resolveDrop = (node) => {
    if (!node || typeof node.closest !== "function") return null;
    if (node.closest?.("#r1Dropzone") && !node.closest(".leaf, .node")) {
      return { id: "root", kind: "root", row: node.closest("#r1Dropzone") };
    }
    const el = node.closest(".leaf, .node");
    if (!el) {
      // 落在 #spBody 但不在任何节点里 → 视为 R1 根空白区
      if (node.closest?.("#spBody")) {
        const dz = root.querySelector("#r1Dropzone") || body;
        return { id: "root", kind: "root", row: dz };
      }
      return null;
    }
    const id = el.dataset.id;
    if (!id) return null;
    const kind = el.classList.contains("leaf") ? "leaf" : dragKindOf(id, el.dataset.kind);
    // 高亮只落在「行」上（整棵 .node 会连子树一起高亮，视觉上像落点很大/乱跳）
    const row = el.classList.contains("leaf") ? el : el.querySelector(":scope > .node-row") || el;
    // 窗口内部空白区：命中点是 .node-children（或其后代空白），kind 保持 window 但标记 inner=true
    const inner = kind === "window" && !!node.closest?.(".node-children");
    return { id, kind, row, inner };
  };

  // D14/D21（定稿 2026-11-23）：拖拽事务辅助 —— 记录受影响打开标签的 tabId，
  // 在模型变更前抓取其 chrome 窗口归属，模型变更后用 tabs.move 同步真实浏览器标签。
  // 任何一次 tabs.move 失败 → 回滚模型变更 + 回滚已成功的移动，返回 false 并 toast。
  const collectOpenTabIds = (ids) => {
    const m = deps.m;
    const out = [];
    for (const id of ids) {
      const node = findNode(m, id);
      if (!node) continue;
      const sub =
        node.kind === "tab" ? [node] : descendantsOf(m, id).filter((n) => n.kind === "tab");
      for (const leaf of sub) {
        if (leaf.open && leaf.tabId != null) out.push(leaf.tabId);
      }
    }
    return [...new Set(out)];
  };

  // 目标落点对应的真实浏览器窗口句柄（null = 离线/未绑定，D14 不移动真实 tab）。
  const targetWindowIdOf = (targetKind, targetId, dropMeta) => {
    const m = deps.m;
    if (targetKind === "root") return null; // R1 升窗：新建窗口由升窗流程另处理
    const node = findNode(m, targetId);
    if (!node) return null;
    if (node.kind === "window") return node.windowId ?? null;
    return topWindowOf(m, node.id)?.windowId ?? null;
  };

  const runDragTransaction = async (srcId, tabIdsBefore, destWindowId, mutate) => {
    const m = deps.m;
    const snapshot = JSON.stringify(m);
    const moves = []; // 已成功移动的 {tabId, windowId, index}
    let ok = false;
    try {
      ok = mutate();
      if (!ok) return false;
      // D14：同步移动真实 tab（所有拖拽含容器内排序）。
      // P0-1（2026-12-04）：单标签拖拽按「模型顺序」算目标 index，不再一律 index 0..n-1。
      // 同窗口内前后换位此前只改模型数组，浏览器原生顺序不动，用户看到两处不一致。
      if (tabIdsBefore.length && destWindowId != null) {
        if (typeof chrome?.tabs?.query === "function") {
          let winTabs = null;
          try {
            winTabs = (await chrome.tabs.query({ windowId: destWindowId })).map((t) => ({
              id: t.id,
              index: t.index,
            }));
          } catch {
            winTabs = null;
          }
          // 移动前位置快照：回滚要用真实的原窗口句柄与原 index。
          // 旧实现给多标签分支记 windowId:null / index:-1，回滚时等于没回滚。
          const beforeOf = new Map(
            (winTabs || []).map((t) => [t.id, { windowId: destWindowId, index: t.index }])
          );
          for (const tabId of tabIdsBefore) {
            if (beforeOf.has(tabId)) continue;
            try {
              const cur = await chrome.tabs.get(tabId);
              if (cur && cur.id != null) {
                beforeOf.set(tabId, { windowId: cur.windowId, index: cur.index });
              }
            } catch {
              // 拿不到原位置：记 null，回滚时跳过该标签（尽力而为）
            }
          }
          if (tabIdsBefore.length === 1) {
            const tabId = tabIdsBefore[0];
            const targetIndex = winTabs
              ? orderOp.targetBrowserIndex(m, destWindowId, tabId, winTabs)
              : null;
            if (targetIndex != null) {
              const before = beforeOf.get(tabId) || null;
              const res = await chrome.tabs.move(tabId, {
                windowId: destWindowId,
                index: targetIndex,
              });
              moves.push({
                tabId,
                windowId: before ? before.windowId : null,
                index: before ? before.index : -1,
                res,
              });
            }
          } else {
            // P1（2026-12-04 复核）：整组/多标签拖拽按「模型 DFS 顺序」落位。
            // 旧实现一律 move 到 index 0..n-1，等于不管拖到哪里都把整组甩到窗口最前面。
            const plan = winTabs
              ? orderOp.targetBrowserIndexBatch(m, destWindowId, tabIdsBefore, winTabs)
              : null;
            if (plan) {
              let cursor = plan.start;
              for (const tabId of plan.order) {
                const before = beforeOf.get(tabId) || null;
                const res = await chrome.tabs.move(tabId, {
                  windowId: destWindowId,
                  index: cursor,
                });
                moves.push({
                  tabId,
                  windowId: before ? before.windowId : null,
                  index: before ? before.index : -1,
                  res,
                });
                // 逐个「贴在前一个后面」：每次移动都会让后续标签位移，
                // 用 move 返回的真实 index 推进，避免累计偏移。
                cursor = res && res.index != null ? res.index + 1 : cursor + 1;
              }
            } else {
              for (let i = 0; i < tabIdsBefore.length; i++) {
                const tabId = tabIdsBefore[i];
                const before = beforeOf.get(tabId) || null;
                const res = await chrome.tabs.move(tabId, { windowId: destWindowId, index: i });
                moves.push({
                  tabId,
                  windowId: before ? before.windowId : null,
                  index: before ? before.index : -1,
                  res,
                });
              }
            }
          }
        } else {
          for (let i = 0; i < tabIdsBefore.length; i++) {
            const tabId = tabIdsBefore[i];
            const res = await chrome.tabs.move(tabId, { windowId: destWindowId, index: i });
            moves.push({ tabId, windowId: null, index: -1, res });
          }
        }
      }
      // D15（Q4）：仅删除「因本次拖拽变空」的模型窗口；手动空窗/离线空窗不动。
      for (const win of [...m.windows]) {
        if (childrenOf(m, win.id).length === 0 && win._emptiedByDrop) {
          const idx = m.windows.indexOf(win);
          if (idx >= 0) m.windows.splice(idx, 1);
        }
      }
      return true;
    } catch (e) {
      // D21：整体回滚 —— 模型恢复快照，已移动的 tab 尽量还原到原窗口。
      Object.keys(m).forEach((k) => delete m[k]);
      Object.assign(m, JSON.parse(snapshot));
      let restoreFailed = 0;
      for (const mv of moves) {
        if (mv.windowId == null || mv.index == null || mv.index < 0) {
          restoreFailed += 1;
          continue;
        }
        try {
          await chrome.tabs.move(mv.tabId, { windowId: mv.windowId, index: mv.index });
        } catch {
          // P1：回滚失败只提示不抛——原错误已在提示里，二次抛错会盖掉真实原因
          restoreFailed += 1;
        }
      }
      const tail = restoreFailed ? `（${restoreFailed} 个标签未能还原到原位置）` : "";
      toast(`拖拽失败，已回滚${tail}：${e && e.message ? e.message : String(e)}`);
      return false;
    }
  };

  // 落点规则（原型 dropTo）：返回是否发生移动（已含 toast 文案）
  const applyDrop = async (srcId, srcKind, targetKind, targetId, dropMeta = {}) => {
    const m = deps.m;
    const collapsed = deps.collapsed;
    if (!srcId || srcId === targetId) return false;
    // D14/D21：先收集本次拖拽涉及的打开标签 tabId + 目标真实窗口句柄，模型变更统一走事务。
    const tabIdsBefore = collectOpenTabIds([srcId]);
    const destWindowId = targetWindowIdOf(targetKind, targetId, dropMeta);
    // 模型为唯一事实源：srcKind 以数组归属反推为准
    srcKind = dragKindOf(srcId, srcKind);
    // P0-B：根 R1 空白区——组拖到这里升为独立窗口
    // D9（评审稿）：拒绝时模型零变更，toast 带可诊断信息
    if (targetKind === "root") {
      if (srcKind === "group") {
        const moved = await runDragTransaction(srcId, tabIdsBefore, null, () =>
          promoteGroupToTopWindow(m, srcId)
        );
        if (moved) {
          collapsed.delete(srcId);
          toast(`「${titleOf(srcId)}」已升级为独立窗口（R1）`);
          return true;
        }
        toast(
          rejection(
            m,
            "该分组不能升级为窗口（不在 groups 数组 / kind 不一致 / 已是顶层）",
            srcId,
            null
          ).reason
        );
        return false;
      }
      if (srcKind === "leaf") {
        // U4/D22（2026-11-23 UI 审计）：标签拖到 R1 空白区 → 新建默认标题 Window 的顶层模型窗口，
        // 标签直挂该窗口；已打开标签同步移动到新建真实窗口并回填 windowId，失败整体回滚。
        const src = findNode(m, srcId);
        const openTabId = src && src.open === true && src.tabId != null ? src.tabId : null;
        const srcWindowId = src ? boundWindowId(m, srcId) : null;
        const snapshot = JSON.stringify(m);
        let newWin = null;
        let realWinId = null;
        try {
          newWin = promoteLeafToTopWindow(m, srcId);
          if (!newWin) {
            toast(
              rejection(m, "标签不能升级为窗口（不在 tabs 数组 / kind 不一致）", srcId, null).reason
            );
            return false;
          }
          if (openTabId != null && typeof chrome.windows?.create === "function") {
            const made = await chrome.windows.create({});
            realWinId = made && made.id != null ? made.id : null;
            const seedId =
              made && made.tabs && made.tabs[0] && made.tabs[0].id != null ? made.tabs[0].id : null;
            if (realWinId != null) {
              await chrome.tabs.move(openTabId, { windowId: realWinId, index: 0 });
              newWin.windowId = realWinId;
              // U5（2026-11-24 UI 审计）：已打开标签移入新窗口后清理默认 seed 标签
              if (seedId != null) await tabsOp.removeSeedTab(chrome, seedId, openTabId);
            }
          }
          await store.saveModel(m);
          await refreshOpen();
          toast(`「${titleOf(srcId)}」已升级为独立窗口（R1）`);
          return true;
        } catch (e) {
          // D22/D21：失败整体回滚——模型恢复快照，已移动的 tab 尽力移回原窗口
          Object.keys(m).forEach((k) => delete m[k]);
          Object.assign(m, JSON.parse(snapshot));
          if (openTabId != null && srcWindowId != null) {
            try {
              await chrome.tabs.move(openTabId, { windowId: srcWindowId, index: -1 });
            } catch {
              // 尽力而为
            }
          }
          toast(`升级为窗口失败，已回滚：${e && e.message ? e.message : String(e)}`);
          return false;
        }
      }
      toast(rejection(m, "不支持该位置（窗口不能拖到 R1 空白区）", srcId, null).reason);
      return false;
    }
    targetKind = dragKindOf(targetId, targetKind);
    if (!srcKind || !targetKind) {
      toast(rejection(m, "拖拽对象已不存在，请刷新后重试", srcId, targetId).reason);
      return false;
    }
    const src = findNode(m, srcId);
    const target = findNode(m, targetId);
    if (!src || !target) return false;
    if (srcKind === "leaf") {
      if (targetKind === "leaf") {
        const moved = await runDragTransaction(srcId, tabIdsBefore, destWindowId, () =>
          moveLeafAfter(m, srcId, targetId)
        );
        if (moved) {
          toast(`已排到「${titleOf(targetId)}」之后`);
          return true;
        }
        return false;
      }
      if (targetKind === "group") {
        const moved = await runDragTransaction(srcId, tabIdsBefore, destWindowId, () =>
          moveLeafInto(m, srcId, targetId)
        );
        if (moved) {
          toast(`已移入「${titleOf(targetId)}」`);
          return true;
        }
        toast("不能拖入自身子组");
        return false;
      }
      if (targetKind === "window") {
        const g0 = m.groups.find((g) => g.parentId === targetId);
        const dest = g0 ? g0.id : targetId; // 无分组时 FR-024 直挂窗口
        const moved = await runDragTransaction(srcId, tabIdsBefore, destWindowId, () =>
          moveLeafInto(m, srcId, dest)
        );
        if (moved) {
          toast(`已移入「${titleOf(targetId)}」`);
          return true;
        }
        return false;
      }
      return false;
    }
    if (srcKind === "group") {
      // R4（m10454）/ N1：分组拖到窗口位置 → 变成独立窗口。
      // 判定统一走 core/levels.js 的 L1 规则（kind + 数组归属，绝不按名称/链接）。
      if (targetKind === "window") {
        const rule = conversionRule(m, srcId, "window", targetId);
        if (rule.op !== "group→window") {
          toast(rejection(m, rule.reason || "不能转为窗口", srcId, targetId).reason);
          return false;
        }
        // 插到落点窗口之后（不是一律追加到末尾），并展开自身，保证来回拖拽连续可见
        const moved = await runDragTransaction(srcId, tabIdsBefore, destWindowId, () =>
          turnGroupIntoWindow(m, srcId, targetId)
        );
        if (moved) {
          collapsed.delete(srcId);
          toast(`「${titleOf(srcId)}」已转为独立窗口（L1）`);
          return true;
        }
        return false;
      }
      let dest = targetId;
      if (targetKind === "leaf") dest = target.parentId; // 挂到标签所在分组/窗口
      const moved = await runDragTransaction(srcId, tabIdsBefore, destWindowId, () =>
        moveNode(m, srcId, dest)
      );
      if (moved) {
        toast(
          targetKind === "window" || (targetKind === "leaf" && target.parentId === dest)
            ? `整组已移入「${titleOf(dest)}」`
            : `已作为子组挂到「${titleOf(dest)}」下`
        );
        return true;
      }
      toast("不能拖入自身子组");
      return false;
    }
    if (srcKind === "window") {
      // D2/D4（评审稿 2026-11-22）：窗口→窗口（行或内部）一律降级为子组，
      // 合并窗口入口彻底移除，不再区分 inner；按 Q-A 裁决推翻 m11790 合并行为。
      // R4 / N1 / F4（m11442）：窗口拖到分组上 → 变成该分组的子分组；
      // 窗口拖到标签上 → 转为该标签所在容器下的分组（直挂窗口的标签 → 该窗口下的分组）。
      // P0-A：窗口拖到窗口内部（inner=true）→ 降级为该窗口下的分组。
      if (targetKind === "group" || targetKind === "leaf" || targetKind === "window") {
        // 目标容器：分组 → 自身；标签 → 其父容器；窗口 → 该窗口（转为窗口下的分组）
        const destContainer =
          targetKind === "group" ? targetId : targetKind === "window" ? targetId : target.parentId;
        if (!destContainer) {
          toast("不支持该放置位置");
          return false;
        }
        const rule = conversionRule(m, srcId, "group", destContainer);
        if (rule.op !== "window→group") {
          toast(rejection(m, rule.reason || "不能转入该容器", srcId, destContainer).reason);
          return false;
        }
        // 插到落点之后（同级相邻），并展开源与目标，让转出的子组立刻可见
        const moved = await runDragTransaction(srcId, tabIdsBefore, destWindowId, () =>
          turnWindowIntoGroupUnder(m, srcId, destContainer, destContainer)
        );
        if (moved) {
          collapsed.delete(srcId);
          collapsed.delete(destContainer);
          const host = findNode(m, destContainer);
          toast(`「${titleOf(srcId)}」已转为分组（L2）并挂到「${titleOf(host)}」下`);
          return true;
        }
        toast("不能转入自身子组");
        return false;
      }
      toast("不支持该放置位置");
      return false;
    }
    return false;
  };

  // F5（m11442）：折叠分组拖拽悬停 600ms 自动展开——只重建该分组的
  // .node-children 内容，不整树重渲染，避免拖拽源元素被销毁导致拖到一半中断。
  let hoverExpandTimer = null;
  let hoverExpandId = null;
  const clearHoverExpand = () => {
    if (hoverExpandTimer) clearTimeout(hoverExpandTimer);
    hoverExpandTimer = null;
    hoverExpandId = null;
  };
  const maybeHoverExpand = (hit) => {
    const m = deps.m;
    const collapsed = deps.collapsed;
    if (!hit || hit.kind !== "group") {
      clearHoverExpand();
      return;
    }
    const node = findNode(m, hit.id);
    if (!node || !collapsed.has(hit.id)) {
      clearHoverExpand();
      return;
    }
    if (hoverExpandId === hit.id && hoverExpandTimer) return;
    clearHoverExpand();
    hoverExpandId = hit.id;
    hoverExpandTimer = setTimeout(() => {
      // 触发时刻再取活引用：600ms 间隙内模型/打开态可能已被同步或导入恢复整体换绑
      const m = deps.m;
      const collapsed = deps.collapsed;
      hoverExpandTimer = null;
      if (!collapsed.has(hit.id)) return;
      collapsed.delete(hit.id);
      const nodeEl = body.querySelector(`.node[data-id="${hit.id}"]`);
      const kids = nodeEl && nodeEl.querySelector(":scope > .node-children");
      if (kids) {
        // P0-1（2026-12-02 审计）：局部补渲染也走统一组合入口（此前漏套 openOnly）。
        const settings = deps.settings;
        const openIds = deps.openIds;
        const view = editOp.visibleModel(m, {
          searchQ: deps.searchQ,
          openIds,
          openOnly: !!(settings && settings.openOnly),
        });
        const index = buildRenderIndex(view);
        kids.innerHTML = renderChildrenInner(view, hit.id, {
          openIds,
          favicons: deps.favicons,
          linkShow: !!settings.linkShow,
          selectedId: deps.selectedId,
          collapsed,
          index,
          openCounts: buildOpenCounts(index, openIds),
        });
        body.classList.toggle("show-link", !!settings.linkShow);
      }
    }, 600);
  };

  // ---- R6-PR1（2026-12-12）：主/PiP 树拖拽委托统一 ----
  // 原主宿主 D5 与 PiP createShellController 内联拖拽（方案书 §1.2 D5/G2）近乎同构；
  // 拖拽事务核心（resolveDrop / applyDrop / D14 tabs.move 同步）本就共享，此处统一事件接线为
  // 参数化工厂 bindTreeDrag，主宿主与 PiP 宿主各调用一次。
  // 差异点核对（保行为）：
  // ① 悬停展开（D4）与 dragleave 兜底仅主宿主存在——经 ctx.onDragOverHit /
  //    ctx.onDragReset / ctx.onDragLeave 注入，PiP 不传即无（原口径）。
  // ② dragover 清除标记口径：PiP 旧实现经 clearMarks 连源行 .dragging 一并清除（首次
  //    dragover 后源行高亮即消失）；主宿主仅清 .dragover、保留 .dragging 至 dragend。
  //    统一取主宿主口径（仅清 .dragover）——PiP 源行 .dragging 由此保留到拖拽结束，与
  //    主宿主视觉一致；落点判定与 drop 数据流两端不变。
  const bindTreeDrag = (body, host, ctx = {}) => {
    let src = null; // { id, kind: "leaf"|"group"|"window" }
    let over = null; // 本次 dragover 解析出的落点 { id, kind, row }（与 drop 复用，避免两处解析不一致）
    const clearMarks = () => {
      body?.querySelectorAll(".dragover").forEach((x) => x.classList.remove("dragover"));
      body?.querySelectorAll(".dragging").forEach((x) => x.classList.remove("dragging"));
    };
    body?.addEventListener("dragstart", (e) => {
      const hit = resolveDrop(e.target);
      if (!hit) return;
      e.stopPropagation();
      // 拖拽源类型以模型为准（互转后 DOM data-kind 与模型保持一致，但仍以模型为唯一事实源）
      src = { id: hit.id, kind: hit.kind };
      const el = e.target.closest(".leaf, .node");
      if (el) el.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      try {
        e.dataTransfer.setData("text/plain", src.id);
      } catch {
        // 某些环境禁止 setData，拖拽源仍以 src 记录
      }
    });
    body?.addEventListener("dragend", () => {
      clearMarks();
      ctx.onDragReset?.(); // 主宿主：悬停展开收尾（D4，经 ctx 注入）；PiP 原本无此步骤
      src = null;
      over = null;
    });
    if (ctx.onDragLeave) {
      // 差异点①：dragleave 取消悬停展开计时仅主宿主绑定（PiP 旧实现未监听 dragleave）。
      body?.addEventListener("dragleave", (e) => ctx.onDragLeave(e));
    }
    body?.addEventListener("dragover", (e) => {
      if (!src) return;
      const hit = resolveDrop(e.target);
      if (!hit) {
        over = null;
        ctx.onDragReset?.();
        clearMarks();
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      // 落点缓存：drop 直接复用，避免两次解析得到不同目标
      over = hit;
      // 差异点②：仅清 .dragover（保留源行 .dragging 至 dragend），两端统一按主宿主口径。
      body?.querySelectorAll(".dragover").forEach((x) => x.classList.remove("dragover"));
      hit.row?.classList.add("dragover");
      ctx.onDragOverHit?.(hit); // 主宿主：悬停 600ms 自动展开；PiP 无
    });
    body?.addEventListener("drop", async (e) => {
      if (!src) return;
      e.preventDefault();
      e.stopPropagation();
      const dropped = src;
      // 优先用 dragover 缓存的落点（与用户看到的虚线框一致），没有则现场解析
      const hit = over || resolveDrop(e.target);
      clearMarks();
      ctx.onDragReset?.();
      src = null;
      over = null;
      if (!hit) return;
      const moved = await applyDrop(dropped.id, dropped.kind, hit.kind, hit.id, hit);
      if (moved) {
        await store.saveModel(deps.m); // 落库取当前活引用（deps getter，见文件头说明）
        await refreshOpen();
      }
    });
  };
  return { bindTreeDrag, maybeHoverExpand, clearHoverExpand };
}
