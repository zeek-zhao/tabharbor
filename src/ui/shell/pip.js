// ============================================================================
// src/ui/shell/pip.js —— 置顶小窗（PiP）宿主域（R6-PR5 自 shell.js 出仓，方案书 r6-plan §1.3）
// ----------------------------------------------------------------------------
// 范围（对应 shell.js 原 PiP 宿主区块）：
//   fillStaticPanels        只读快捷键表/指南按宿主填充（跨面板域产物）
//   createShellController   第二控制器工厂：PiP 打开时在 pipWin.document 上实例化
//                           与主页面同一批核心动作的控制器（R6-PR1 后点击/拖拽委托
//                           为调用侧装配——bindLeafClickDelegation / bindTreeDrag
//                           均为统一实现的第二次绑定，非重复实现）
//   pipRefresh 注入         refreshOpen 时一并刷新浮窗（O5）
//   pipBtn 生命周期         documentPictureInPicture.requestWindow / 骨架克隆 /
//                           pipHost 登记 / pagehide 清理（取消置顶）
//
// 依赖单向（方案书 §1.3）：不 import shell.js / 兄弟模块。共享态经 deps
// （shell/context.js 注册表）注入：
//   - m/settings/openIds/favicons/pipState 一律 deps.<key> 活读（可重绑定态换绑后
//     控制器拿到新模型，与原闭包 let 读法等价）；
//   - pipWin / pipHost / pipRefresh 换绑写 deps.<key> = …（context.js 已备 setter）；
//   - 跨域产物（面板/备份/回收站同步家族、委托工厂、渲染器、dispatchPanelAction）
//     经惰性转发（调用时刻活读注册表），工厂创建期严禁缓存。
// 函数体除上述注入点外逐字随迁（方案书 §3.2：pin 切片锚点随函数迁移）。
// ============================================================================

import * as editOp from "../../core/edit-op.js";
import * as keymap from "../../core/keymap.js";
import { createSearchDebouncer, bindClick } from "./context.js";

export function createPip(deps) {
  // 稳定引用（生命周期内不换绑）直接解构：toast/say 反馈入口。
  const { toast, say } = deps;
  // ---- 跨域产物惰性转发（调用时刻活读注册表；工厂创建期严禁缓存） ----
  const render = (...a) => deps.render(...a);
  const renderTree = (...a) => deps.renderTree(...a);
  const renderStats = (...a) => deps.renderStats(...a);
  const renderEmpty = (...a) => deps.renderEmpty(...a);
  const themeOf = (...a) => deps.themeOf(...a);
  const applyTheme = (...a) => deps.applyTheme(...a);
  const openModal = (...a) => deps.openModal(...a);
  const closeModal = (...a) => deps.closeModal(...a);
  const renderKeyTables = (...a) => deps.renderKeyTables(...a);
  const syncSettingRows = (...a) => deps.syncSettingRows(...a);
  const syncBackupFields = (...a) => deps.syncBackupFields(...a);
  const renderTrashList = (...a) => deps.renderTrashList(...a);
  const syncQuickbarToggles = (...a) => deps.syncQuickbarToggles(...a);
  const runToolAction = (...a) => deps.runToolAction(...a);
  const dispatchPanelAction = (...a) => deps.dispatchPanelAction(...a);
  const bindEditNewModals = (...a) => deps.bindEditNewModals(...a);
  const bindSettingPanelControls = (...a) => deps.bindSettingPanelControls(...a);
  const bindBackupControls = (...a) => deps.bindBackupControls(...a);
  const bindTrashControls = (...a) => deps.bindTrashControls(...a);
  const bindLeafClickDelegation = (...a) => deps.bindLeafClickDelegation(...a);
  // C12 红线：源码禁止字面非 GitHub API 的 https URL。反馈 FAB 地址由 assets/panel.template.js
  // 承载（R6-PR5：原 shell.js 顶层死常量 GH_FEEDBACK_URL 已随薄壳收敛移除，无任何消费点）。

  // U4（2026-11-24 UI 审计）：统一工具栏图标为线性 SVG（与主页面 HTML 一致，消除 emoji 混用）。
  // R6-PR5（2026-12-12）：自 shell.js 物理迁入本模块（唯一消费者为下方 buildShellSkeleton）。
  const TOOL_SVG = {
    settings:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/></svg>',
    locate:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/></svg>',
    toggle:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 9l6 6 6-6"/></svg>',
    links:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M10 13a5 5 0 0 0 7.1.1l2-2a5 5 0 0 0-7.1-7.1l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.1-.1l-2 2a5 5 0 0 0 7.1 7.1l1.1-1.1"/></svg>',
    trash:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>',
    history:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    fullscreen:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5"/></svg>',
    theme:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18V3Z" fill="currentColor" stroke="none"/></svg>',
    close:
      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    // Q4（2026-11-24 UI 审计）：GitHub 反馈 FAB 图标（实心，随 currentColor 着色）
    github:
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M12 .3a12 12 0 0 0-3.79 23.4c.6.11.82-.26.82-.58v-2.03c-3.34.73-4.04-1.61-4.04-1.61-.55-1.39-1.34-1.76-1.34-1.76-1.09-.75.08-.73.08-.73 1.2.08 1.84 1.24 1.84 1.24 1.07 1.83 2.81 1.3 3.5.99.11-.78.42-1.3.76-1.6-2.67-.3-5.47-1.33-5.47-5.93 0-1.31.47-2.38 1.24-3.22-.13-.3-.54-1.52.11-3.18 0 0 1-.32 3.3 1.23a11.5 11.5 0 0 1 6.01 0c2.29-1.55 3.3-1.23 3.3-1.23.65 1.66.24 2.88.12 3.18.77.84 1.24 1.91 1.24 3.22 0 4.61-2.81 5.63-5.5 5.93.43.37.82 1.1.82 2.22v3.29c0 .32.21.7.83.58A12 12 0 0 0 12 .3z"/></svg>',
  };

  // 2026-11-24 PiP 复用审计（第一步：共享视图骨架）——
  // PiP 窗口无法被顶层导航到 window.html（Chrome Document PiP「cannot be navigated」），
  // 因此直接克隆宿主文档已渲染的骨架 DOM（#side + 弹窗 + 菜单 + toast）注入 PiP 空白文档。
  // 骨架唯一来源 = 当前独立窗口自身，页脚（快捷键/指南/反馈）、快捷栏、弹窗与 toast
  // 与主页面天然一致，不再手写 PIP_HTML；无网络请求（C11 出站红线）。
  // mode 只控制少量差异：PiP 用紧凑标题栏 + 取消置顶按钮、隐藏「置顶」按钮、清空动态树。
  // R6-PR5：自 shell.js 物理迁入本模块（唯一消费者为 pipBtn 装配段）。
  function buildShellSkeleton(mode = "pip") {
    const holder = document.createElement("div");
    const side = document.querySelector("#side");
    if (side) holder.appendChild(side.cloneNode(true));
    for (const sel of [
      "#modalSetting",
      "#modalTrash",
      "#modalKeys",
      "#modalGuide",
      "#modalEdit",
      "#modalLink",
      "#modalNew",
      "#toast",
    ]) {
      const el = document.querySelector(sel);
      if (el) holder.appendChild(el.cloneNode(true));
    }
    if (mode === "pip") {
      holder.querySelector("#btnPip")?.remove();
      // 清空动态渲染的树（由控制器 renderView 重填），避免克隆旧快照
      const body = holder.querySelector("#spBody");
      if (body) body.innerHTML = "";
      // 合并审计 9.3：每次打开 PiP 都重置克隆带入的残留态——
      // 弹窗隐藏、密码框/令牌框清空、文件选择器清空，避免带入主页面未保存输入。
      holder.querySelectorAll(".mask").forEach((m) => (m.hidden = true));
      holder.querySelectorAll('input[type="password"]').forEach((i) => (i.value = ""));
      const file = holder.querySelector("#importFile");
      if (file) file.value = "";
      const tb = holder.querySelector("#titlebar");
      if (tb) {
        const head = document.createElement("div");
        head.className = "pip-head";
        head.innerHTML =
          "<span>TabHarbor 置顶小窗</span>" +
          '<button class="pip-x" id="btnPipClose" title="取消置顶" aria-label="取消置顶">' +
          TOOL_SVG.close +
          "</button>";
        tb.replaceWith(head);
      }
    }
    return holder.innerHTML;
  }

  // 置顶（仅独立窗口）：TH2-001 Q-F 裁决 = Document Picture-in-Picture 真置顶。
  // Chrome windows API 的 create/update 均无 alwaysOnTop 参数（该属性仅 Window 对象只读），
  // 故用 PiP 浮窗承载树视图；浮窗由浏览器保证悬浮在最前，取消置顶 = 关闭浮窗；
  // Chrome < 116 无 documentPictureInPicture 时显式降级提示（TH2-001 §Q-F）。
  // R7（m10454）：置顶页面与独立标签工具页面保持一致——复用 renderTree 渲染
  // 同一棵树（打开态/选中/折叠/复制/打开/关闭交互一致），不再是迷你列表。
  let pipWin = null;
  let pipCtl = null;
  const pipBtn = deps.root.querySelector("#btnPip");
  const pipBody = () =>
    pipWin && !pipWin.closed ? pipWin.document.querySelector("#spBody") : null;

  // ============================================================================
  // 2026-11-24 PiP 复用审计（第二步）：共享控制器工厂 createShellController(host, opts)
  // ----------------------------------------------------------------------------
  // 主页面 = bootShell 自身持有的控制器；PiP = 用本工厂在 pipWin.document 上实例化第二个控制器。
  // 两者调用【同一批核心动作闭包】（openLeafById / copyNode / runMenuAct / addTabToContainer /
  // addGroupToContainer / applyDrop / resolveDrop / store.saveModel / refreshOpen ...），
  // 视图态（选中 / 折叠 / 搜索）各自持有，模型与设置通过共享闭包 + chrome.storage 同步。
  // 已取消 pipToolAct「点击主页面按钮」桥接：PiP 工具栏直接执行动作，弹窗在 PiP 文档内打开。
  // ============================================================================
  const fillStaticPanels = (host) => {
    // 只读快捷键表与指南：按宿主渲染，内容与主页面录制表同源（keymap）。
    renderKeyTables(host, { editable: false });
    const gb = host.doc.querySelector("#guideBody");
    if (gb && !gb.childElementCount) gb.innerHTML = deps.GUIDE_HTML;
    // D4 / O12：面板填充时同步两枚快捷栏开关（与启动、设置变更共用同一入口）。
    syncQuickbarToggles();
  };

  const createShellController = (host, opts = {}) => {
    const doc = host.doc;
    const body = host.body;
    const view = host.view; // { collapsed:Set, selectedId, searchQ }
    // 合并审计 P0-1：补齐完整宿主上下文——共享动作函数（弹窗/设置/备份/回收站/定位）
    // 一律从 host 读取输入框与写入状态，禁止闭包主页面 root。
    host.root = doc;
    host.status = doc.querySelector("#dataStatus");
    host.toastEl = doc.querySelector("#toast");
    const q = (sel) => doc.querySelector(sel);

    // 该宿主的树渲染（共享 renderTree + 共享派生态 openIds/favicons）
    const renderView = async () => {
      if (!body) return;
      const m = deps.m;
      const settings = deps.settings;
      const openIds = deps.openIds;
      const favicons = deps.favicons;
      // D4（2026-12-01 固化任务）：宿主视图同样应用「只看已打开」过滤（搜索遵循过滤后视图）。
      // P0-1（2026-12-02 审计）：组合入口统一 visibleModel。
      const vp = editOp.visibleModel(m, {
        searchQ: view.searchQ,
        openIds,
        openOnly: !!(settings && settings.openOnly),
      });
      body.innerHTML = vp.windows.length
        ? renderTree(vp, {
            openIds,
            favicons,
            linkShow: !!settings.linkShow,
            selectedId: view.selectedId,
            collapsed: view.collapsed,
            favoriteUrls: deps.favoriteUrls(),
          })
        : renderEmpty(settings.openOnly ? "open-only" : "");
      body.classList.toggle("show-link", !!settings.linkShow);
      const stats = q("#stats");
      if (stats) stats.innerHTML = renderStats(vp, openIds);
      const badge = q("#trashBadge");
      if (badge) {
        const n = (m.trash || []).length;
        badge.style.display = n ? "inline-block" : "none";
        badge.textContent = String(n);
      }
      fillStaticPanels(host);
    };
    host.render = renderView; // 供 locateActiveTab(host) 在 PiP 宿主内刷新选中/滚动
    // O12：新宿主（PiP）创建时同步两枚快捷栏开关，避免小窗里显示默认态。
    syncQuickbarToggles();
    // 合并审计 P0-1：PiP 弹窗/面板复用主页面同一套宿主化绑定，
    // 使设置分类、外观/复制选项、开关、回收站、编辑/新建、备份/导入导出在 PiP 内全部可用。
    bindEditNewModals(host);
    bindSettingPanelControls(host);
    bindBackupControls(host);
    bindTrashControls(host);
    if (opts.isPip) {
      syncSettingRows(host);
      syncBackupFields(host);
      renderTrashList(host);
    }
    if (opts.onReady) opts.onReady(renderView);

    // 工具栏动作：C6（2026-12-02 复核）统一走 runToolAction(act, host)，
    // 三宿主共用一份实现（此前 PiP 自带 runTool，与主页面逐按钮绑定各写一套）。
    const runTool = (act) => runToolAction(act, host);

    // 弹窗关闭 / 遮罩（PiP 文档内自洽）
    doc.querySelectorAll("[data-modal-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.dataset.modalClose, doc));
    });
    doc.querySelectorAll(".mask").forEach((mask) => {
      mask.addEventListener("click", (e) => {
        if (e.target === mask) mask.hidden = true;
      });
    });

    // 工具栏 / 搜索栏按钮
    doc.querySelectorAll(".quickbar [data-act], .searchbar [data-act]").forEach((btn) => {
      btn.addEventListener("click", () => void runTool(btn.dataset.act));
    });
    bindClick(doc, "#btnKeys", () => void runTool("keys"));
    bindClick(doc, "#btnGuide", () => void runTool("guide"));
    const sQ = q("#q");
    if (sQ) {
      // 2026-11-29 复核 D1：PiP/独立窗宿主与主壳共用同一防抖语义（此前逐键直接重渲染）。
      const pipSearchDebouncer = createSearchDebouncer(() => renderView());
      sQ.addEventListener("input", () => {
        view.searchQ = sQ.value;
        if (!sQ.value) {
          pipSearchDebouncer.flush();
          return;
        }
        pipSearchDebouncer.schedule();
      });
    }

    // 树交互：点击/双击委托统一走 bindLeafClickDelegation（R6-PR1 主/PiP 委托去重，
    // 与主宿主共用同一实现；逐动作语义差异核对见该工厂块首注释）。
    bindLeafClickDelegation(host);

    // 右键不再显示节点自定义菜单；叶子继续阻止默认右键菜单。
    body?.addEventListener("contextmenu", (e) => {
      if (e.target.closest(".leaf")) {
        e.preventDefault();
      }
    });

    // 键盘：C2（2026-12-02 复核）PiP 接入与主宿主同一套 keymap 注册表——
    // 先 matchAction 再交给共享 dispatchPanelAction，改键后两端同步生效；
    // 输入框/文本域/可编辑元素照旧跳过（保留原生 Ctrl+C / Ctrl+V）。
    doc.addEventListener("keydown", async (e) => {
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const action = keymap.matchAction(deps.settings.keymap, e);
      if (action) {
        await dispatchPanelAction(action, e, host);
        return;
      }
      // 无键位映射时保留 PiP 轻量快捷：p 关闭置顶小窗（不占用可录制动作表）。
      if (opts.isPip && e.key === "p" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        pipWin?.close();
      }
    });

    // 拖拽：统一走 bindTreeDrag（R6-PR1 主/PiP 委托去重，与主宿主共用同一实现）。
    // PiP 无悬停展开/dragleave 收尾（ctx 留空即不注入，见工厂差异点①）。
    deps.bindTreeDrag(body, host, {});

    void renderView();
    return { render: renderView };
  };

  // O5：PiP 打开后注入刷新钩子——refreshOpen 时一并刷新浮窗，保证两处打开态实时同步。
  // pipRefresh 在 context.js 为可换绑槽位，这里整体换绑注入（原 let 赋值等价）。
  deps.pipRefresh = () => {
    if (pipCtl) void pipCtl.render();
  };
  // 2026-11-24 PiP 复用审计：PiP 骨架由 buildShellSkeleton('pip') 从独立窗口 HTML 生成，
  // 事件由 createShellController 统一绑定（与主页面共用核心动作），彻底移除手写 PIP_HTML、
  // pipToolAct 桥接与 pipWire 重复绑定。
  pipBtn?.addEventListener("click", async () => {
    if (pipWin && !pipWin.closed) {
      pipWin.close(); // 取消置顶：pagehide 统一清理状态与高亮
      return;
    }
    if (!("documentPictureInPicture" in window)) {
      say("当前浏览器不支持置顶画中画（需 Chrome 116 及以上）");
      return;
    }
    try {
      pipWin = await window.documentPictureInPicture.requestWindow({
        width: 420,
        height: 560,
      });
      deps.pipWin = pipWin; // hostBase 槽位同步（queryRealWindows 等读该槽过滤 PiP 窗口）
      for (const el of document.querySelectorAll('link[rel="stylesheet"], style')) {
        pipWin.document.head.appendChild(el.cloneNode(true));
      }
      applyTheme(pipWin.document, themeOf(deps.settings));
      // 共享骨架：页脚（快捷键/指南/反馈）、快捷栏、弹窗、右键菜单与主页面同源
      pipWin.document.body.innerHTML = await buildShellSkeleton("pip");
      // 取消置顶按钮（仅 PiP 模式差异）
      pipWin.document
        .querySelector("#btnPipClose")
        ?.addEventListener("click", () => pipWin?.close());
      // 合并审计 P1-2：PiP 宿主上下文登记到 allHosts，say/toast/主题/设置行广播覆盖它。
      // view 快照：宿主对象创建时取值一次（原 deps. 写法在同一时刻求值，语义等价）。
      const pipState = deps.pipState;
      const pipHost = {
        doc: pipWin.document,
        root: pipWin.document,
        body: pipWin.document.querySelector("#spBody"),
        view: pipState,
        status: pipWin.document.querySelector("#dataStatus"),
        toastEl: pipWin.document.querySelector("#toast"),
        toastTimer: 0,
        isPip: true,
      };
      deps.pipHost = pipHost;
      pipCtl = createShellController(pipHost, { isPip: true });
      pipWin.addEventListener("pagehide", () => {
        pipWin = null;
        deps.pipWin = null;
        pipCtl = null;
        deps.pipHost = null;
        deps.pipState.selectedId = null;
        deps.pipRefresh = () => {};
        pipBtn?.classList.remove("active");
        toast("已取消置顶：浮动小窗已关闭");
      });
      pipBtn?.classList.add("active");
      toast("已置顶：浮动小窗悬浮在其他窗口之上（窗口原位保持不动）");
    } catch (err) {
      say("置顶失败：" + err.message);
    }
  });
  // 全屏卡片视图仍属 M3/M4 待交付：按钮保持 disabled（C6 后由 runToolAction("fullscreen")
  // 统一提示），不再单独绑定，避免与其他快捷栏按钮双监听。

  return { fillStaticPanels, createShellController };
}
