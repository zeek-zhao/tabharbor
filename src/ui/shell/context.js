// ============================================================================
// src/ui/shell/context.js —— shell/* 模块共享上下文注册表（R6-PR2 新建）
// ----------------------------------------------------------------------------
// 方案书：docs/refactor/2026-12-12_r6-plan.md §1.3（目录结构与依赖单向规则）。
// 职责：为 src/ui/shell/* 各模块提供唯一一份共享态/动作注入点，替代原先
// 「所有逻辑都长在 bootShell 闭包里」的隐式共享。依赖单向约束（§1.3，PR-4 起
// 以 grep 门禁固化）：shell/* 只许 import 本模块与 core/*，模块之间禁止互 import；
// 共享态一律经本注册表注入，不得直接反向 import shell.js。
//
// 关于可重绑定（let）共享态：shell.js 的 m/settings/openIds/favicons/collapsed/
// selectedId/searchQ 都是 let 绑定（导入恢复、设置保存、打开态同步都会整体换绑）。
// 注册表对这些键一律以 **getter** 形式登记（见 shell.js 的 createShellContext 调用），
// 消费方在「使用时刻」读取，拿到的一定是当前活引用；严禁消费方一次性解构缓存，
// 否则换绑后立即读到陈旧模型（这正是 getter 注入要防的事故）。
//
// 稳定引用（root/body/toast/say/titleOf/refreshOpen/renderChildrenInner 等
// 生命周期内不换绑的 const 与函数引用）可直接以值登记。
// ============================================================================
// R6-PR5（2026-12-12）薄壳收敛：宿主基座（视图态 let / 宿主注册表 / toast/say）、
// 浏览器 API 性能包装、共享防抖与接线样板自 shell.js 下沉本模块（方案书 §1.3 §4
// PR-5）。shell.js 收敛为「物理导出探针 + bootShell 装配 + 自动装配 IIFE」薄壳后，
// 这些共享实现唯一一份地住在本模块，shell/* 各模块经 import 本模块使用。

import { findNode } from "../../core/model.js";
import { perfCounters, markPerf } from "../../core/perf.js";
// R1（2026-12-11）三宿主共享面板模板：静态导入，运行时零 fetch（C11 主动出站红线）。
// R6-PR5：#side 壳页模板装配随薄壳收敛下沉本模块（mountSideTemplate）。
import { PANEL_HTML } from "../../assets/panel.template.js";
import { WIN_EXTRA_HTML } from "../../assets/win-extra.template.js";

/**
 * 创建 shell/* 共享上下文注册表。
 *
 * @param {object} initial 初始键值；值为 getter 的键按属性描述符原样拷贝（不取值），
 *   保证活引用语义；普通值直接登记。
 * @returns {object} 注册表对象本身——消费方按需解构稳定键 / 经 `deps.<key>` 读 getter 键。
 */
export function createShellContext(initial = {}) {
  // 用属性描述符拷贝而不是展开：`{ ...initial }` 会立即调用 getter 把活引用快照成
  // 一次性值，恰是本模块要防的陈旧引用事故；defineProperties 保持 getter 原样。
  const registry = {};
  Object.defineProperties(registry, Object.getOwnPropertyDescriptors(initial));
  return registry;
}

/**
 * 向既有注册表补充/覆盖键（后续批次增量登记用；同样保持 getter 描述符）。
 *
 * @param {object} registry createShellContext 返回的注册表。
 * @param {object} patch 追加键值，规则同 initial。
 * @returns {object} 同一个 registry（原地扩展，便于链式登记）。
 */
export function extendShellContext(registry, patch = {}) {
  Object.defineProperties(registry, Object.getOwnPropertyDescriptors(patch));
  return registry;
}

// ---- 共享防抖（R6-PR5 自 shell.js 逐字随迁；探针 shell.createSearchDebouncer /
// shell.SEARCH_DEBOUNCE_MS 经薄壳 re-export 本模块，BDD bdd.steps:7692/7708 探针零改动）----
export const SEARCH_DEBOUNCE_MS = 120;
export function createSearchDebouncer(run, delay = SEARCH_DEBOUNCE_MS) {
  let timer = 0;
  let seq = 0;
  const cancel = () => {
    if (timer) clearTimeout(timer);
    timer = 0;
    seq++;
  };
  return {
    // 延迟执行；同一窗口内多次调用只跑最后一次。
    schedule() {
      cancel();
      const mine = seq;
      timer = setTimeout(() => {
        timer = 0;
        if (mine === seq) void run();
      }, delay);
    },
    // 立即执行（回车/清空等需要即时反馈的场景）。
    flush() {
      cancel();
      void run();
    },
    cancel,
    get pending() {
      return timer !== 0;
    },
  };
}

// ---- 接线样板（R6-PR1 引入 bindClick；R6-PR5 随薄壳收敛下沉本模块供 panels/pip 复用）----
// 按选择器绑定单击监听，目标缺失时静默跳过（与旧 `q(sel)?.addEventListener(...)` 等价）。
export const bindClick = (root, sel, fn) => {
  const el = root?.querySelector?.(sel);
  if (el) el.addEventListener("click", fn);
};

// ---- 浏览器 API 性能包装（R6-PR5 自 shell.js 顶层 helper 逐字随迁；
// 经 createHostBase 打包进注册表，tree/locate/panels 等域照旧经 ctx 消费）----
export const perfTabsQuery = (...args) => {
  markPerf("tabsQuery");
  return chrome.tabs.query(...args);
};

// F2（m11442）：真实浏览器窗口 → [{ id, focused, tabs }]；无 windows API 时返回 null
// （退回旧 bootAlign 单窗口语义，测试环境/无权限时不至于整页不可用）。
export async function queryRealWindows() {
  if (typeof chrome === "undefined" || !chrome.windows?.getAll) return null;
  try {
    const wins = await chrome.windows.getAll({ populate: true });
    return (wins || []).map((w) => ({
      id: w.id,
      focused: !!w.focused,
      tabs: (w.tabs || []).map((t) => ({
        id: t.id,
        title: t.title || t.url || t.pendingUrl || "",
        url: t.url,
        pendingUrl: t.pendingUrl,
        index: t.index,
        active: !!t.active,
        openerTabId: t.openerTabId,
      })),
    }));
  } catch {
    return null;
  }
}

// P2（2026-12-04 复核）：顺序对齐与落盘的唯一写者是 service worker。
// UI 只做「请求同步 → 重读存储 → 重渲染」：两边各持一份模型副本、各自算完再写盘时，
// 后写者会用自己较旧的副本覆盖对方刚算出的顺序（表现为「刚整理好又跳回去」）。
export async function requestSwResync() {
  if (typeof chrome === "undefined" || typeof chrome.runtime?.sendMessage !== "function")
    return null;
  try {
    const res = await chrome.runtime.sendMessage({ type: "tabharbor:resync", reply: true });
    return res && res.ok ? res : null;
  } catch {
    return null;
  }
}

// ---- 渲染器动态加载（R6-PR5 自 shell.js bootShell 内动态 import 收敛）----
// C11：渲染器仍走动态 import（历史设计，方案书风险 4 保持现状）；本模块只负责
// 「一次加载、返回命名空间」，装配处 extendShellContext(ctx, await loadRenderers())
// 一行完成 9 个渲染函数回登记（键名 = render.js 导出名）。
export async function loadRenderers() {
  return await import("../render.js");
}

/**
 * 创建宿主基座（R6-PR5 自 shell.js bootShell 闭包下沉）：持有视图态 let 绑定、
 * 主/PiP 宿主注册表、toast/say 广播、派生读写入口，并打包为 createShellContext
 * 可直接消费的 initial 对象（键名与 R6-PR2 起的注册表完全一致）。
 *
 * 可重绑定键一律 getter 活引用；需要整体换绑的键（m/settings/openIds/favicons/
 * selectedId/searchQ——PR-5 补 searchQ：主宿主搜索输入经注册表写回）补 setter；
 * pipWin/pipRefresh/pipHost 由 shell/pip.js 装配期写回（PR-5 起唯一存储在本模块闭包，
 * 原先 shell.js 侧 let + getter 读法的双源收敛为单源）。
 *
 * @param {Element} root 主宿主根节点（#side）
 * @param {Element|null} body 主宿主树容器（#spBody）
 * @param {object} initialM store.loadAll() 组装的初始模型
 * @param {object} initialSettings 初始设置
 */
export function createHostBase(root, body, initialM, initialSettings) {
  let m = initialM;
  let settings = initialSettings;
  // ---- 渲染（#30：折叠 / 选中 / 搜索过滤为派生视图态，不入库） ----
  let openIds = new Set();
  let favicons = new Map(); // N3：浏览器标签页自身图标表（tabId/url → favIconUrl）
  let collapsed = new Set();
  let selectedId = null;
  let searchQ = "";
  // ===== 合并审计 P1-2（2026-11-24）：宿主上下文（主页面 / PiP 各一份）=====
  // 状态栏、toast、弹窗输入框按宿主文档隔离；核心数据动作共享闭包，
  // 只把「宿主 DOM 读写」下沉到 host。say/toast 广播到所有存活宿主，
  // 因此无论从哪个宿主触发操作，两个宿主都看到一致反馈（PiP 内不再看不到结果）。
  let pipHost = null; // PiP 打开时赋值（shell/pip.js 装配期写回）
  let mainHost = null;
  let mainState = null;
  // O5：视图同步钩子——PiP 控制器创建后由 shell/pip.js 写回其 render；
  // PiP 未打开时为空操作。pipWin 同理（PiP window 句柄，关闭时写回 null）。
  let pipWin = null;
  let pipRefresh = () => {};
  // R7 / 2026-11-24 PiP 复用：PiP 控制器视图态（selected/collapsed/searchQ 各自持有；
  // openIds/favicons 由 refreshOpen→applyOpenState 从共享派生态同步）。
  const pipState = {
    openIds: new Set(),
    favicons: new Map(),
    collapsed: new Set(),
    selectedId: null,
    searchQ: "",
  };
  mainState = {
    get openIds() {
      return openIds;
    },
    get favicons() {
      return favicons;
    },
    get collapsed() {
      return collapsed;
    },
    set collapsed(value) {
      collapsed = value;
    },
    get selectedId() {
      return selectedId;
    },
    set selectedId(value) {
      selectedId = value;
    },
    get searchQ() {
      return searchQ;
    },
    // pipWin 在 shell/pip.js 控制器创建后写回；getter 调用时刻活读（同 pipRefresh 惯例）。
  };
  mainHost = {
    doc: document,
    root,
    body,
    status: root.querySelector("#dataStatus"),
    toastEl: root.querySelector("#toast"),
    toastTimer: 0,
    view: mainState,
  };
  const allHosts = () => [mainHost, pipHost].filter(Boolean);
  const toast = (text) => {
    for (const h of allHosts()) {
      const el = h.toastEl;
      if (!el) continue;
      el.textContent = text;
      el.classList.add("show");
      clearTimeout(h.toastTimer);
      h.toastTimer = setTimeout(() => el.classList.remove("show"), 1600);
    }
  };
  const say = (text) => {
    for (const h of allHosts()) if (h.status) h.status.textContent = text;
    toast(text);
  };
  // R6-PR3：声明先于 ctx 字面量（createShellContext 对稳定引用按值登记，防 TDZ）。
  const titleOf = (id) => findNode(m, id)?.title || "";
  // v0.6.0 §3：设置页/页脚显示扩展版本，便于报问题时确认所跑版本（只读 manifest，不改状态）。
  try {
    const ver = root.querySelector("#footerVersion");
    if (ver && typeof chrome?.runtime?.getManifest === "function") {
      const mf = chrome.runtime.getManifest();
      const v = mf && mf.version ? String(mf.version) : "";
      ver.textContent = v ? `v${v}` : "";
      ver.title = v ? `TabHarbor v${v}` : "扩展版本";
    }
  } catch {
    /* 读取 manifest 失败时留空，不影响其它功能 */
  }
  // P0-B（m11790）：根 R1 空白区 dropzone——组拖到这里自动升为独立窗口。
  // 每次 render() 重建 #spBody.innerHTML 后需重新 append（见 render 内 ensureDropzone）。
  const ensureDropzone = () => {
    if (!body) return null;
    let dz = body.querySelector("#r1Dropzone");
    if (!dz) {
      dz = document.createElement("div");
      dz.id = "r1Dropzone";
      dz.className = "r1-dropzone";
      dz.textContent = "拖拽分组或标签到此处，升级为独立窗口";
    }
    if (dz.parentElement !== body) body.appendChild(dz);
    return dz;
  };
  ensureDropzone();
  return {
    root,
    body,
    allHosts,
    toast,
    say,
    titleOf,
    ensureDropzone,
    perfTabsQuery,
    queryRealWindows,
    requestSwResync,
    get pipHost() {
      return pipHost;
    },
    set pipHost(value) {
      pipHost = value;
    },
    // mainHost 在 PiP 宿主创建时不会被整体重赋值（PR-5 起宿主对象唯一在此创建），
    // 仍以 getter 暴露保持既有消费口径（deps.mainHost 活读）。
    get mainHost() {
      return mainHost;
    },
    get mainState() {
      return mainState;
    },
    pipState,
    get m() {
      return m;
    },
    set m(value) {
      m = value;
    },
    get settings() {
      return settings;
    },
    set settings(value) {
      settings = value;
    },
    get openIds() {
      return openIds;
    },
    set openIds(value) {
      openIds = value;
    },
    get favicons() {
      return favicons;
    },
    set favicons(value) {
      favicons = value;
    },
    get collapsed() {
      return collapsed;
    },
    set collapsed(value) {
      collapsed = value;
    },
    get selectedId() {
      return selectedId;
    },
    set selectedId(value) {
      selectedId = value;
    },
    get searchQ() {
      return searchQ;
    },
    set searchQ(value) {
      searchQ = value;
    },
    // pipWin/pipRefresh 是 shell/pip.js 侧装配产物（PiP 控制器创建后写回）；
    // getter 调用时刻活读，引导期首刷时 pipRefresh 为空操作（原口径：O5 持有者规避 TDZ）。
    get pipWin() {
      return pipWin;
    },
    set pipWin(value) {
      pipWin = value;
    },
    get pipRefresh() {
      return pipRefresh;
    },
    set pipRefresh(value) {
      pipRefresh = value;
    },
  };
}

// ---- 页面模板装配（R6-PR5 自 shell.js 自动装配 IIFE 下沉）----
// TH2-E2E-001：真实浏览器页面装载时先装配 #side 骨架再 bootShell（此前仅 BDD 直接调用
// bootShell，真实页面从未启动——Playwright 冒烟发现）。Node/BDD 导入环境无 document，
// 守卫留在薄壳（装配调用侧）；本函数只做 DOM 装配，失败时给出可见错误占位并抛出。
// R1 三宿主去重：window/sidebar 壳页只保留 #side 容器，共享面板与窗口专属控件
// （win-ctrl/btnPip）由本处在 bootShell 前注入，锚点用 data-anchor/data-at 声明。
// C11（2026-12-11）：模板以 ES Module 字符串静态导入，运行时零 fetch（红线扫描 A 类）。
export async function mountSideTemplate(doc) {
  const sideEl = doc.querySelector("#side");
  const isWindowHost = doc.body.classList.contains("window-body");
  try {
    const panelTpl = doc.createElement("template");
    panelTpl.innerHTML = PANEL_HTML;
    const panelRoot = panelTpl.content.querySelector("#panelRoot");
    if (!panelRoot) throw new Error("面板模板缺少 #panelRoot 根节点");
    sideEl.innerHTML = panelRoot.innerHTML;
    if (isWindowHost) {
      const tpl = doc.createElement("template");
      tpl.innerHTML = WIN_EXTRA_HTML;
      for (const node of Array.from(tpl.content.children)) {
        const sel = node.dataset.anchor || "#titlebar";
        const at = node.dataset.at || "beforeend";
        const anchor = sideEl.querySelector(sel);
        if (!anchor) continue;
        // 注入前剥掉装配用的 data-anchor/data-at，避免装配元数据泄漏进 DOM。
        const wrap = doc.createElement("template");
        wrap.innerHTML = node.outerHTML;
        const el = wrap.content.firstElementChild;
        if (!el) continue;
        delete el.dataset.anchor;
        delete el.dataset.at;
        anchor.insertAdjacentHTML(at, el.outerHTML);
      }
    }
  } catch (err) {
    console.error("[shell] 面板装配失败:", err);
    sideEl.innerHTML =
      '<div class="sp-body"><div class="empty" id="panelBootError">界面装配失败，请重载扩展页面</div></div>';
  }
}
