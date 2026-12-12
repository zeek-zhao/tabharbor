// ============================================================================
// src/ui/shell/windows.js —— 窗口形态适配（R6-PR2 自 shell.js 出仓，方案书 §1.3 H1~H2）
// ----------------------------------------------------------------------------
// H1 bindWidthBuckets：侧边栏响应式宽度分档（ResizeObserver 观察档位类写根节点）。
// H2 bindWindowResize：独立窗口（.winmode）左右拖拽缩放（windows.update 实时改宽 +
//   松手持久化 lastBounds.standaloneWidth）。
// 两块均只依赖传入的宿主根节点与 core/repository + 浏览器全局，无 shell 共享态，
// 因此不走 shell/context.js 注入，直接以参数传入 root。
// ============================================================================

import * as store from "../../core/repository.js";

// ---- D6（2026-12-01）侧边栏响应式宽度分档 ----
// ResizeObserver 观察 #side 实际宽度：<320 写 w-narrow（收起描述文案、紧凑留白），
// 320–479 常规（默认样式，不写档位类），≥480 写 w-wide（舒展留白）。
// 档位类写在 documentElement——设置面板等 .modal 覆盖层不是 #side 的 DOM
// 后代（真机实测发现），写在根节点才能覆盖全部宿主 UI。
// 无 ResizeObserver 的宿主（老内核/测试 mock）安全跳过。
export const bindWidthBuckets = (hostEl) => {
  if (!hostEl || typeof ResizeObserver === "undefined") return;
  const rootEl = document.documentElement;
  const applyBucket = (w) => {
    rootEl.classList.toggle("w-narrow", w < 320);
    rootEl.classList.toggle("w-normal", w >= 320 && w < 480);
    rootEl.classList.toggle("w-wide", w >= 480);
  };
  applyBucket(hostEl.clientWidth || hostEl.getBoundingClientRect().width || 0);
  try {
    new ResizeObserver((entries) => {
      for (const en of entries) applyBucket(Math.round(en.contentRect.width));
    }).observe(hostEl);
  } catch {
    /* 观察失败保持初始档位即可 */
  }
};

// ---- 独立窗口左右拖拽缩放（2026-11-25）----
// 仅 .winmode 独立窗口渲染左右 6px 手柄；侧边栏/PiP 不显示。
// 拖拽期间调 windows.update({ width }) 实时改宽，松手持久化到 lastBounds.standaloneWidth。
export const bindWindowResize = (root) => {
  const winSide = root.querySelector("#side.winmode") || root.querySelector(".winmode");
  if (!winSide) return; // 侧边栏/PiP：不绑定
  const clampWidth = (n) => {
    const v = Number(n);
    return Number.isFinite(v) ? Math.max(300, Math.min(720, Math.round(v))) : 380;
  };
  let currentWindowId = null;
  let startX = 0;
  let startWidth = 0;
  let dragging = false;
  let lastWidth = 0;
  const getWindowId = async () => {
    if (currentWindowId != null) return currentWindowId;
    try {
      const w = await chrome.windows.getCurrent();
      currentWindowId = w?.id ?? null;
    } catch {
      currentWindowId = null;
    }
    return currentWindowId;
  };
  // 起始宽度：优先用已保存宽度，其次文档可视宽度；不用可能含边框/滚动条的 outerWidth（审计 §8.3）。
  const getStartWidth = async () => {
    try {
      const { lastBounds } = await store.loadAll(chrome);
      if (lastBounds && Number.isFinite(Number(lastBounds.standaloneWidth))) {
        return clampWidth(lastBounds.standaloneWidth);
      }
    } catch {
      /* 读宽失败回退 clientWidth */
    }
    return clampWidth(document.documentElement?.clientWidth || 380);
  };
  const makeHandle = (side) => {
    const h = document.createElement("div");
    h.className = `win-resize-handle ${side}`;
    h.setAttribute("data-winmode", "true");
    h.setAttribute("data-win-resize", side);
    h.setAttribute("role", "separator");
    h.setAttribute("aria-label", side === "left" ? "向左拖拽调整窗口宽度" : "向右拖拽调整窗口宽度");
    document.body.appendChild(h);
    return h;
  };
  // 全局监听只注册一份，拖拽状态由 dragging 守卫；结束时统一解绑并加 blur/mouseleave 兜底。
  let activeHandle = null;
  let activeOnMove = null;
  let activeOnUp = null;
  const detach = () => {
    if (activeOnMove) document.removeEventListener("mousemove", activeOnMove);
    if (activeOnUp) document.removeEventListener("mouseup", activeOnUp);
    window.removeEventListener("blur", endDrag);
    document.removeEventListener("mouseleave", endDrag);
    activeOnMove = null;
    activeOnUp = null;
  };
  const finishDrag = async () => {
    if (!dragging) return;
    dragging = false;
    detach();
    activeHandle?.classList.remove("active");
    activeHandle = null;
    try {
      await store.saveBounds({ standaloneWidth: clampWidth(lastWidth) });
    } catch {
      /* 持久化失败不影响本次会话 */
    }
  };
  const endDrag = () => void finishDrag();
  for (const side of ["left", "right"]) {
    const handle = makeHandle(side);
    handle.addEventListener("mousedown", async (event) => {
      event.preventDefault();
      if (dragging) return;
      dragging = true;
      activeHandle = handle;
      handle.classList.add("active");
      startX = event.clientX;
      startWidth = await getStartWidth(); // 异步期间 dragging 已置位，onMove 尚未绑定
      lastWidth = startWidth;
      currentWindowId = await getWindowId();
      activeOnMove = (moveEvent) => {
        if (!dragging) return;
        moveEvent.preventDefault();
        const delta = moveEvent.clientX - startX;
        const target = clampWidth(side === "left" ? startWidth - delta : startWidth + delta);
        if (target === lastWidth) return;
        lastWidth = target;
        if (currentWindowId != null && chrome.windows?.update) {
          void chrome.windows.update(currentWindowId, { width: target }).catch(() => {
            /* popup 类型若被浏览器限制则忽略，不阻断拖拽 */
          });
        }
      };
      activeOnUp = () => void finishDrag();
      document.addEventListener("mousemove", activeOnMove);
      document.addEventListener("mouseup", activeOnUp);
      window.addEventListener("blur", endDrag);
      document.addEventListener("mouseleave", endDrag);
    });
  }
};
