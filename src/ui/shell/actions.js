// ============================================================================
// src/ui/shell/actions.js —— 动作域（B3~B10）唯一实现（R6-PR4 出仓）
// ----------------------------------------------------------------------------
// 方案书：docs/refactor/2026-12-12_r6-plan.md §1.3 C 区 / §4 PR-4。
// 主宿主与 PiP 宿主共用同一份动作实现（C2/C6/U2/Q3 语义保持）：宿主差异只经
// host 参数表达（host.view/host.render），运行时依赖经 deps（createShellContext
// 注册表）注入。依赖单向：本模块只 import core/* 与调用方传入的 deps，禁止反向
// import shell.js 或其他 shell/* 模块。
//
// 可重绑定共享态（m/settings/openIds/favicons/selectedId/collapsed/searchQ）与
// 后置定义的运行时引用（runToolAction/saveSettingsPatch）、可换绑主视图
// （mainState/pipWin）一律 deps.* 活读；稳定引用在工厂顶部一次性解构。
// ============================================================================
import * as store from "../../core/repository.js";
import * as homepage from "../../core/homepage.js";
import * as tabsOp from "../../core/tabs-op.js";
import * as editOp from "../../core/edit-op.js";
import {
  findNode,
  addWindow,
  DEFAULT_WINDOW_TITLE,
  boundWindowId,
  windowIdOwner,
  topWindowOf,
  insertTabAfter,
  leafByTabId,
} from "../../core/model.js";

export function createActions(deps) {
  const {
    mainHost,
    body,
    root,
    toast,
    say,
    perfTabsQuery,
    render,
    refreshOpen,
    updateCollapsedNode,
    removeToTrash,
    locateActiveTab,
    openEditModal,
    openNewModal,
    openLinkModal,
  } = deps;

  // ---- #30 复制（范围按对象自动判定，默认参数直出） ----
  // C1（2026-12-02 复核）：复制目标统一解析——叶子取自身；容器行 .node-row 没有 data-id，
  // 必须回溯到 .node 才拿得到节点 ID（PiP 旧实现直接读 .node-row.dataset.id → undefined，
  // 表现为「点复制无任何反应」）。主宿主与 PiP 共用同一份选择器逻辑。
  const getNodeHolder = (target) => {
    if (!target || typeof target.closest !== "function") return null;
    const leaf = target.closest(".leaf");
    if (leaf?.dataset.id) return leaf;
    const node = target.closest(".node");
    if (node?.dataset.id) return node;
    return null;
  };
  // C4：复制走带兜底的剪贴板写入；host 决定兜底 textarea 挂在哪个文档（PiP 是独立 document）。
  // O3：单叶子无 URL 明确提示不可复制；整组/整窗复制由 formatCopy 跳过离线叶子。
  const copyNode = async (id, host = mainHost) => {
    const n = findNode(deps.m, id);
    if (!n) return;
    const leaves = tabsOp.collectLeaves(deps.m, id);
    const copyable = leaves.filter((t) => (t.url || "").trim());
    if (!copyable.length) {
      say(
        n.kind === "tab"
          ? "该标签没有网址，不可复制链接"
          : "所选范围没有可复制的网址（离线标签已跳过）"
      );
      return;
    }
    const text = tabsOp.formatCopy(deps.m, id, deps.settings);
    await tabsOp.copyToClipboard(text, navigator.clipboard, host.doc);
    const count = copyable.length;
    const scope = n.kind === "tab" ? "单标签" : n.kind === "group" ? "整组" : "整窗";
    const fmt = (deps.settings && deps.settings.copyFormat) === "txt" ? "TXT" : "Markdown";
    const skipped = leaves.length - copyable.length;
    toast(`已复制 ${count} 条（${scope}·${fmt}）${skipped ? `，跳过 ${skipped} 条离线标签` : ""}`);
  };
  // ---- #30 树区事件委托：单击折叠 / 选中 / 复制 / 关闭，双击打开 ----
  // R3a（2026-12-12）：点击委托从 closest-chain 改为数据驱动路由表。
  // R6-PR1（2026-12-12）：主/PiP 树区点击委托去重——此前 PiP 在 createShellController 内
  // 另持一份内联 closest 链（与主宿主语义重合约九成，方案书 §1.2 C2/G2）。现收敛为单一
  // 工厂 bindLeafClickDelegation，由主宿主与 PiP 宿主各调用一次。
  // 语义不变式：①路由数组顺序 = 原两条 chain 的公共顺序，首个命中生效；②命中即
  // stopPropagation + return（与原每分支一致）；③skipDisabled 在 holder 解析前判定；
  // ④holder 为 null 时静默返回。
  // 逐动作差异点核对（保行为；差异口径见各条注释）：
  // ① .tri 折叠：PiP 旧实现显式先认 .tri 再走整行，主宿主无 .tri 分支（靠 node-row 兜底）——
  //    .tri 恒在 node-row 内且与其同源（render.js 所有 node-row 均带 data-target），统一后
  //    仅保留整行分支，两端结果一致。
  // ② .close-x：主宿主旧实现内联 closeLeaf+refreshOpen+toast，PiP 走 runMenuAct("close-leaf")——
  //    两分支动作与 toast 文案逐字相同，统一走共享实现。唯一残余差异是 runMenuAct 先 findNode
  //    兜底（节点不存在时静默返回，旧主宿主内联路径此时会 toast「网页未在浏览器打开」）；
  //    行由模型渲染，节点不存在时行不存在，该路径实际不可达。
  // ③ rename/edit-link：主宿主旧实现硬编码 mainHost，PiP 传宿主自身——统一传触发宿主
  //    （主宿主时 host === mainHost，行为不变）。
  // ④ 整行折叠：主宿主旧实现传临时对象 {collapsed,selectedId,searchQ}+共享 openIds/favicons
  //    默认参；PiP 传宿主 view——统一传宿主自身 view（mainState 经 getter/setter 桥接同一份
  //    闭包态，等价），两宿主折叠互不影响；渲染兜底保留两端口径（主 await render，PiP 走
  //    host.render，与 runMenuAct 折叠分支同款惯例）。
  // ⑤ 行点击：主宿主旧实现不校验 data-target（渲染契约下恒有值），PiP 校验——统一取校验侧。
  // ⑥ 双击打开：主宿主 await / PiP void（监听器内无人观察 promise，外显一致）——统一 void。
  const bindLeafClickDelegation = (host) => {
    const body = host.body;
    const view = host.view;
    const clickRoutes = [
      // P0-2（2026-12-01）：星标收藏/移出——仅作用于叶子行按钮（主页面委托）。
      {
        sel: ".leaf .star-x",
        holder: ".leaf",
        skipDisabled: true,
        run: (id, _b, h) => runMenuAct("favorite-toggle", id, "leaf", h),
      },
      {
        sel: ".copy-x",
        holder: getNodeHolder,
        run: async (id, _b, h) => {
          try {
            await copyNode(id, h);
          } catch (err) {
            say("复制失败：" + err.message);
          }
        },
      },
      {
        sel: '[data-act="rename"]',
        holder: ".node, .leaf",
        // 差异点③：原主宿主恒传 mainHost、PiP 传宿主自身；统一传触发宿主。
        run: (id, _b, h) => openEditModal(id, h),
      },
      {
        sel: '[data-act="edit-link"]',
        holder: ".leaf",
        // 差异点③：同上。
        run: (id, _b, h) => openLinkModal(id, h),
      },
      { sel: '[data-act="add-tab"]', holder: ".node", run: (id) => addTabToContainer(id) },
      {
        sel: '[data-act="add-group-inline"]',
        holder: ".node",
        run: (id, _b, h) => addGroupToContainer(id, h),
      },
      // 分组行容器动作（open-all/close-all/trash）先于行尾垃圾桶路由（同为 data-act="trash"）。
      {
        sel: '.node-row [data-act="open-all"], .node-row [data-act="close-all"], .node-row [data-act="trash"]',
        holder: ".node",
        skipDisabled: true,
        run: (id, btn, h) => runMenuAct(btn.dataset.act, id, btn.closest(".node").dataset.kind, h),
      },
      // 2026-11-27 P0：行尾垃圾桶——删除到回收站（复用共享 del 动作，含相邻焦点处理）。
      {
        sel: '[data-act="trash"]',
        holder: ".leaf",
        run: (id, _b, h) => runMenuAct("del", id, "leaf", h),
      },
      // 2026-11-24 行内按钮审计：已移除叶子「打开」按钮（.open-x）；
      // 打开网页统一由双击叶子 / Enter / 右键批量动作触发，openLeafById 核心动作保留。
      {
        sel: ".close-x",
        holder: ".leaf",
        // D8：行内关闭只关这一个标签页（同 URL 多开时不再全关）。
        // 差异点②：主宿主旧实现内联 closeLeaf+toast，PiP 走 runMenuAct("close-leaf")——
        // 两分支动作与文案逐字相同，统一走共享实现。
        run: (id, _b, h) => runMenuAct("close-leaf", id, "tab", h),
      },
    ];
    body?.addEventListener("click", async (e) => {
      for (const r of clickRoutes) {
        const btn = e.target.closest(r.sel);
        if (!btn) continue;
        e.stopPropagation();
        if (r.skipDisabled && btn.disabled) return;
        const holder = typeof r.holder === "function" ? r.holder(btn) : btn.closest(r.holder);
        if (holder?.dataset.id) await r.run(holder.dataset.id, btn, host);
        return;
      }
      const row = e.target.closest(".node-row");
      if (row?.dataset.target) {
        // FR-013：单击分组名 / 窗口名（含 .tri）折叠子树（切换）；只更新目标子容器，保留其余 DOM。
        // 差异点④⑤：折叠态写在宿主自身 view 上；局部更新失败时主宿主 await 整树渲染、
        // PiP 走宿主自身 renderView（经 host.render 暴露），与 runMenuAct 折叠分支同款惯例。
        const id = row.dataset.target;
        view.collapsed = editOp.collapsedToggle(view.collapsed, id);
        if (!updateCollapsedNode(body, id, view, view.openIds, view.favicons)) {
          if (host.isPip) await host.render?.();
          else await render();
        }
        return;
      }
      const leaf = e.target.closest(".leaf");
      if (leaf?.dataset.id) {
        // FR-036（D3 修复）：单击只就地切换选中类，不重渲染——
        // 之前整树 innerHTML 重建会吃掉第二次 click，双击永远不触发
        view.selectedId = leaf.dataset.id;
        body.querySelectorAll(".leaf.selected").forEach((x) => x.classList.remove("selected"));
        leaf.classList.add("selected");
      }
    });
    body?.addEventListener("dblclick", (e) => {
      const leaf = e.target.closest(".leaf");
      if (leaf?.dataset.id) void openLeafById(leaf.dataset.id); // 差异点⑥：见块首注释
    });
  };
  // 双击/Enter 共用：打开选中标签（聚焦或新建）。
  // R1：新建成功后回填浏览器 tabId，此后该叶子以 tabId 精确识别。
  // F2（m11442）：未打开的标签按「所属真实窗口」打开——所属窗口不存在（离线窗口/
  // 绑定失效）时自动新建一个真实浏览器窗口，并把新窗口句柄回填到窗口节点。
  // O4（2026-11-23 UI 审计）：叶子级「打开中」标记，按钮双击 / 双击事件冒泡不并发新建多个标签。
  const openingLeafIds = new Set();
  // 2026-11-27 审计 P0（2026-11-28 二次复核 P1-5 注释更正）：旧口径曾默认
  // switch-keep-focus（激活切换页面但不交窗口焦点、重新聚焦面板），该值已一次性迁移为
  // foreground——openTabMode 当前值域：foreground（默认，前台打开、网页获得焦点、不回收
  // 插件键盘焦点）| background（纯后台打开，焦点回收仅此模式）；focus-webpage 为
  // Ctrl/Cmd+Shift+Enter（opts.focus）显式聚焦的兼容别名（行为同前台）。
  const openLeafById = async (id, opts = {}) => {
    if (openingLeafIds.has(id)) return;
    const node = findNode(deps.m, id);
    if (!node?.url) return;
    openingLeafIds.add(id);
    try {
      const urls = new Set((await perfTabsQuery({})).map((t) => t.url).filter(Boolean));
      const winId = boundWindowId(deps.m, id);
      // AI 任务：默认前台打开（网页获得浏览器焦点）；仅设置为 background 时后台打开。
      // Ctrl+Shift+Enter 显式聚焦动作走 focus-webpage 兼容别名（行为同前台）。
      const configured = deps.settings.openTabMode === "background" ? "background" : "foreground";
      const mode = opts.focus ? "focus-webpage" : configured;
      const res = await tabsOp.openTab(chrome, node, urls, {
        windowId: winId,
        topWindow: topWindowOf(deps.m, id),
        m: deps.m,
        mode,
      });
      let dirty = false;
      if (res.created && res.tabId != null && node.tabId !== res.tabId) {
        node.tabId = res.tabId;
        dirty = true;
      }
      if (res.rebound && res.windowId != null) {
        // 回填：优先写回原来持有 windowId 的节点（窗口或由窗口降级的分组），否则写顶层窗口
        let owner = windowIdOwner(deps.m, id) || topWindowOf(deps.m, id);
        // L1（2026-11-24）：游离/导入标签新建独立窗口后没有模型归属——补一条归属回填规则：
        // 新建一个顶层窗口节点承载它，再回填 windowId，避免它继续游离于三层模型之外。
        if (!owner && res.orphan) {
          owner = addWindow(deps.m, DEFAULT_WINDOW_TITLE);
          // 把游离标签从原父节点移到新窗口（若它原本挂在某个游离分组下，则移动该顶层分组）
          let target = node;
          while (target.parentId) {
            const parent = findNode(deps.m, target.parentId);
            if (!parent) break;
            target = parent;
          }
          if (target !== owner && target.parentId !== owner.id) {
            target.parentId = owner.id;
            dirty = true;
          }
        }
        if (owner && owner.windowId !== res.windowId) {
          owner.windowId = res.windowId;
          dirty = true;
        }
      }
      if (dirty) await store.saveModel(deps.m);
      await refreshOpen();
      // AI 任务：前台打开是默认口径（网页获得焦点，不回收）；仅 background 模式
      // 把焦点留回插件宿主（重新标记选中叶子、滚动可见、focus 宿主文档）。
      if (res.backgrounded && deps.selectedId) {
        const el = body.querySelector(`.leaf[data-id="${deps.selectedId}"]`);
        if (el) {
          el.classList.add("selected");
          el.scrollIntoView({ block: "nearest" });
        }
        // div 默认不可聚焦：补 tabindex=-1 后再 focus，确保键盘事件仍落在插件宿主。
        if (body) {
          if (!body.hasAttribute("tabindex")) body.setAttribute("tabindex", "-1");
          if (typeof body.focus === "function") body.focus({ preventScroll: true });
        }
      }
      toast(
        res.focused
          ? "已打开网页（前台）"
          : res.rebound
            ? "已新建窗口并打开网页"
            : res.backgrounded
              ? "已在后台打开网页（焦点留在插件）"
              : "已打开网页"
      );
    } catch (err) {
      say("打开失败：" + err.message);
    } finally {
      openingLeafIds.delete(id);
    }
  };

  // U2 / Q1（2026-11-24 UI 审计）：行内「添加标签」——窗口行直挂窗口、分组行直挂分组。
  // 在该容器对应的真实浏览器窗口新建标签页并写入模型叶子；离线宿主先按 D16/D24 新建真实窗口。
  // L3（2026-11-24 UI 审计）：目标标签建好后安全清理新建窗口自带的空白 seed 标签。
  // H2/L6（2026-11-24 主页审计）：新标签打开扩展内部主页（非 about:blank），模型叶子初始
  // 标题「主页」、URL 为主页地址；页面内搜索/选站后由 onUpdated 回写真实标题与网址。
  const addTabToContainer = async (containerId) => {
    const container = findNode(deps.m, containerId);
    if (!container || (container.kind !== "window" && container.kind !== "group")) return;
    try {
      // 找到宿主顶层窗口的绑定句柄：组行时沿父链回溯到窗口
      const topWin =
        topWindowOf(deps.m, containerId) || (container.kind === "window" ? container : null);
      let realWinId = topWin ? topWin.windowId : null;
      let rebound = false;
      let seedId = null;
      if (realWinId == null || typeof chrome.windows?.get !== "function") {
        if (typeof chrome.windows?.create === "function") {
          const made = await chrome.windows.create({});
          realWinId = made && made.id != null ? made.id : undefined;
          seedId =
            made && made.tabs && made.tabs[0] && made.tabs[0].id != null ? made.tabs[0].id : null;
          rebound = true;
        }
      } else {
        try {
          await chrome.windows.get(realWinId);
        } catch {
          const made = await chrome.windows.create({});
          realWinId = made && made.id != null ? made.id : undefined;
          seedId =
            made && made.tabs && made.tabs[0] && made.tabs[0].id != null ? made.tabs[0].id : null;
          rebound = true;
        }
      }
      // H2/L6：新建标签默认打开扩展内部主页
      // P0-1：复用真实窗口（非新建）时插到该窗口激活网页右侧；离线宿主新建窗口时不指定索引
      const homeUrl = homepage.resolveHomeUrl(chrome);
      const insert = rebound ? {} : await tabsOp.queryInsertAnchor(chrome, realWinId);
      const created =
        realWinId != null
          ? await chrome.tabs.create({ url: homeUrl, windowId: realWinId, ...insert })
          : await chrome.tabs.create({ url: homeUrl, ...insert });
      const tabId = created && created.id != null ? created.id : undefined;
      // L3：目标标签建好后清理 seed，避免残留新标签页 / 误关窗口
      if (seedId != null) await tabsOp.removeSeedTab(chrome, seedId, tabId);
      // 2026-11-25 审计 P0-1：模型叶子跟随激活锚点（按 tabId 查），跨容器则保留当前父级末尾。
      const anchorLeaf = leafByTabId(deps.m, insert.openerTabId);
      const leaf = insertTabAfter(
        deps.m,
        homepage.HOME_TITLE,
        homeUrl,
        container.id,
        anchorLeaf ? anchorLeaf.id : null
      );
      if (tabId != null) leaf.tabId = tabId;
      if (rebound && realWinId != null && topWin) topWin.windowId = realWinId;
      await store.saveModel(deps.m);
      await refreshOpen();
      toast("已新建标签并打开主页（搜索或选站后自动回填标题与网址）");
    } catch (err) {
      say("新建标签失败：" + err.message);
    }
  };

  // U2 / Q2（2026-11-24 UI 审计）：行内「添加分组」——先弹命名框，空名称不创建；
  // 窗口行新建分组、分组行新建子组（与右键同语义，但入口常显在行内）。
  const addGroupToContainer = (containerId, host = mainHost) => {
    const container = findNode(deps.m, containerId);
    if (!container || (container.kind !== "window" && container.kind !== "group")) return;
    if (container.kind === "group") {
      openNewModal(
        { kind: "group", windowId: windowIdOf(container), targetId: container.id },
        host
      );
    } else {
      openNewModal({ kind: "group", windowId: container.id }, host);
    }
  };

  // D16/D18：把 openAll 返回的窗口句柄与每个叶子的新建 tabId 回填到模型并持久化。
  const applyOpenAllRebind = async (res) => {
    if (!res || !Array.isArray(res.groups)) return false;
    let dirty = false;
    for (const g of res.groups) {
      if (g.rebound && g.windowId != null && g.topWindowId != null) {
        const top = findNode(deps.m, g.topWindowId);
        if (top && top.windowId !== g.windowId) {
          top.windowId = g.windowId;
          dirty = true;
        }
      }
      // D18：每个新建标签页的 tabId 回填到对应模型叶子，后续关闭/聚焦都靠它精确命中
      const leafIds = Array.isArray(g.leafIds) ? g.leafIds : [];
      const tabIds = Array.isArray(g.tabIds) ? g.tabIds : [];
      for (let i = 0; i < leafIds.length; i += 1) {
        const leaf = findNode(deps.m, leafIds[i]);
        if (leaf && leaf.kind === "tab" && tabIds[i] != null && leaf.tabId !== tabIds[i]) {
          leaf.tabId = tabIds[i];
          leaf.open = true;
          dirty = true;
        }
      }
    }
    if (dirty) await store.saveModel(deps.m);
    return dirty;
  };
  // D9：按模型序遍历标签（与渲染顺序一致：窗口→分组 DFS→直挂标签）。
  // 之前只遍历 DOM 可见叶子——折叠分组里的标签永远无法到达（按上/下无效）。
  // P0-1（2026-12-02 审计）：遍历「可见视图」而非全量模型——openOnly/搜索开启时，
  // 键盘导航与相邻删除焦点都不得进入被过滤隐藏的叶子（过滤闭环）。
  // C2（2026-12-02 复核）：按宿主视图态（searchQ/openOnly）计算，PiP 与主宿主共用同一序。
  const orderedLeafIds = (host = mainHost) => {
    const view = editOp.visibleModel(deps.m, {
      searchQ: host.view.searchQ,
      openIds: deps.openIds,
      openOnly: !!(deps.settings && deps.settings.openOnly),
    });
    const out = [];
    const walk = (pid) => {
      for (const g of view.groups.filter((x) => x.parentId === pid)) walk(g.id);
      for (const t of view.tabs.filter((x) => x.parentId === pid)) out.push(t.id);
    };
    for (const w of view.windows) walk(w.id);
    return out;
  };
  // D9：展开标签的全部祖先分组（移动到未展开的分组时自动展开）
  const expandAncestors = (id, host = mainHost) => {
    let parent = findNode(deps.m, id)?.parentId;
    let expanded = false;
    const set = host.view.collapsed;
    while (parent) {
      if (set.delete(parent)) expanded = true;
      parent = findNode(deps.m, parent)?.parentId;
    }
    return expanded;
  };
  const selectLeaf = async (id, host = mainHost) => {
    host.view.selectedId = id;
    // 2026-11-28 浏览器实测任务：选中态优先局部 class 更新（仅切换 .selected），
    // 避免每次选中都整树 innerHTML 重建；视图中找不到目标时回退整树渲染。
    const hostBody = host.body;
    const target = hostBody?.querySelector(`.leaf[data-id="${id}"]`);
    if (target && !host.view.searchQ) {
      hostBody.querySelectorAll(".leaf.selected").forEach((el) => el.classList.remove("selected"));
      target.classList.add("selected");
    } else if (typeof host.render === "function") {
      await host.render();
    } else {
      await render();
    }
    const el = hostBody?.querySelector(`.leaf[data-id="${id}"]`);
    if (el) el.scrollIntoView({ block: "nearest" });
  };
  // ===== C2/C6（2026-12-02 复核）：面板动作统一分发 =====
  // 主宿主与 PiP 共用同一份 keymap 注册表与同一分发实现：先 matchAction 再分发；
  // 动作只读 host.view（选中/折叠/搜索）与 host.render()，宿主差异只剩窗口控制类
  // （置顶小窗、聚焦网页/面板）。此前 PiP 自带一套硬编码按键 → 改键后 PiP 不生效。
  const dispatchPanelAction = async (action, e, host = mainHost) => {
    const view = host.view || deps.mainState;
    const sel = view.selectedId;
    const renderHost = async () => {
      if (typeof host.render === "function") await host.render();
      else await render();
    };
    if (action === "cursor-next" || action === "cursor-prev") {
      e.preventDefault();
      const ids = orderedLeafIds(host);
      if (!ids.length) return;
      const down = action === "cursor-next";
      const cur = ids.indexOf(sel);
      const nextIdx =
        cur < 0
          ? down
            ? 0
            : ids.length - 1
          : down
            ? Math.min(cur + 1, ids.length - 1)
            : Math.max(cur - 1, 0);
      const pickId = ids[nextIdx];
      if (pickId === sel) return;
      if (expandAncestors(pickId, host)) await renderHost(); // 先展开折叠祖先，再选中
      await selectLeaf(pickId, host);
      return;
    }
    if (action === "open-selected" || action === "open-selected-focus") {
      if (!sel) {
        toast("请先选择一个标签");
        return;
      }
      e.preventDefault();
      await openLeafById(sel, { focus: action === "open-selected-focus" });
      return;
    }
    if (action === "trash-selected") {
      if (!sel) {
        toast("请先选择一个标签");
        return;
      }
      e.preventDefault();
      const node = findNode(deps.m, sel);
      if (!node) return;
      // U1/Q4：删除前按模型序计算相邻焦点（优先前一个，无则后一个），删除后选中它。
      // O2（2026-12-02 复核）：按宿主视图序计算，PiP 删除后同样落到可见相邻叶子。
      const nextFocus = editOp.neighborLeafIdAfterRemove(orderedLeafIds(host), sel);
      await removeToTrash(sel, "已移入回收站（可从工具栏回收站恢复）");
      if (nextFocus != null && findNode(deps.m, nextFocus)) await selectLeaf(nextFocus, host);
      else {
        view.selectedId = null;
        await renderHost();
      }
      return;
    }
    if (action === "copy-selected") {
      if (!sel) {
        toast("请先选择一个标签");
        return;
      }
      e.preventDefault();
      try {
        await copyNode(sel, host);
      } catch (err) {
        say("复制失败：" + err.message);
      }
      return;
    }
    if (action === "locate-selected") {
      e.preventDefault();
      await locateActiveTab(host);
      return;
    }
    if (action === "toggle-collapse") {
      e.preventDefault();
      await deps.runToolAction("toggle-all", host);
      return;
    }
    if (action === "toggle-links") {
      e.preventDefault();
      await deps.runToolAction("links", host);
      return;
    }
    if (action === "open-group") {
      if (!sel) {
        toast("请先选择一个标签");
        return;
      }
      e.preventDefault();
      const leaf = findNode(deps.m, sel);
      const gid =
        leaf?.parentId && findNode(deps.m, leaf.parentId)?.kind === "group" ? leaf.parentId : null;
      if (gid) {
        try {
          const urls = new Set((await perfTabsQuery({})).map((x) => x.url).filter(Boolean));
          const n = await tabsOp.openAll(chrome, deps.m, gid, urls);
          await applyOpenAllRebind(n);
          await refreshOpen();
          toast(`已打开 ${n.created} 个网页`);
        } catch (err) {
          say("打开失败：" + err.message);
        }
      }
      return;
    }
    if (action === "toggle-theme") {
      e.preventDefault();
      await deps.runToolAction("theme", host);
      return;
    }
    if (action === "toggle-pip") {
      e.preventDefault();
      if (host.isPip) deps.pipWin?.close();
      else root.querySelector("#btnPip")?.click();
      return;
    }
    if (action === "open-trash") {
      e.preventDefault();
      await deps.runToolAction("trash", host);
      return;
    }
    if (action === "focus-web") {
      // → ：前台聚焦选中标签所在网页（激活标签 + 聚焦窗口）。
      e.preventDefault();
      if (!sel) {
        toast("先选中一个标签");
        return;
      }
      const node = findNode(deps.m, sel);
      if (node?.tabId != null) {
        try {
          await chrome.tabs.update(node.tabId, { active: true });
          const tab = (await perfTabsQuery({})).find((x) => x.id === node.tabId);
          if (tab?.windowId != null) await chrome.windows.update(tab.windowId, { focused: true });
          toast("已聚焦网页（按 ← 回到面板）");
        } catch (err) {
          say("聚焦失败：" + err.message);
        }
      } else {
        // 未打开：走前台打开（网页获得焦点）。
        await openLeafById(sel, { focus: true });
      }
      return;
    }
    if (action === "focus-panel") {
      // ← ：焦点回到插件面板选中行。2026-11-28 复核 G2：面板未打开的上下文（独立窗口/
      // 主页等）里按 ← 时，同时经后台消息桥调起侧边栏（SW 侧执行 sidePanel.open）。
      e.preventDefault();
      const hostBody = host.body;
      if (hostBody) {
        if (!hostBody.hasAttribute("tabindex")) hostBody.setAttribute("tabindex", "-1");
        if (typeof hostBody.focus === "function") hostBody.focus({ preventScroll: true });
      }
      if (sel) {
        const el = hostBody?.querySelector(`.leaf[data-id="${sel}"]`);
        if (el) {
          el.classList.add("selected");
          el.scrollIntoView({ block: "nearest" });
        }
      }
      toast("焦点已回到面板");
      // PiP 是独立文档，焦点已在浮窗内，无需再调起侧边栏。
      if (host.isPip) return;
      // 2026-11-28 三轮复核 P2-4：面板已打开且聚焦（shell 文档持焦点）时只做宿主内
      // focus + 选中行，不再重复调后台桥（避免多余 sidePanel.open 调用与控制台噪声）。
      if (document.hasFocus?.() === true && document.visibilityState === "visible") return;
      try {
        // 2026-11-28 二次复核 P2-4：SW 应答失败时给出可读提示，不静默。
        chrome?.runtime?.sendMessage?.({ type: "tabharbor:open-side-panel" }, (resp) => {
          if (chrome?.runtime?.lastError) return; // 无接收方（非扩展环境）：忽略
          if (resp && resp.ok === false && resp.message) toast(resp.message);
        });
      } catch {
        // 非扩展环境：忽略
      }
      return;
    }
  };
  // U2/Q3：菜单动作统一分发器——主页面与 PiP 小窗共用同一套右键动作，保证两处行为一致。
  const openUrlsNow = async () => {
    try {
      if (typeof chrome === "undefined" || !chrome.tabs?.query) return new Set();
      return new Set((await perfTabsQuery({})).map((t) => t.url).filter(Boolean));
    } catch {
      return new Set();
    }
  };
  const runMenuAct = async (act, id, kind, host = mainHost) => {
    const node = findNode(deps.m, id);
    if (!node) return;
    try {
      if (act === "trash") {
        const selected = host.view.selectedId;
        const nextFocus = editOp.neighborLeafIdAfterRemove(orderedLeafIds(), id);
        const removedIds = new Set([id]);
        if (node.kind !== "tab") {
          const collectDescendants = (parentId) => {
            for (const child of [...(deps.m.groups || []), ...(deps.m.tabs || [])].filter(
              (item) => item.parentId === parentId
            )) {
              removedIds.add(child.id);
              if (child.kind === "group") collectDescendants(child.id);
            }
          };
          collectDescendants(id);
        }
        await removeToTrash(id, "已移入回收站（可从工具栏回收站恢复）");
        if (removedIds.has(selected)) {
          host.view.selectedId =
            nextFocus != null && findNode(deps.m, nextFocus) ? nextFocus : null;
          if (host.isPip) await host.render?.();
          else await render();
        } else if (node.kind !== "tab") {
          host.view.collapsed = new Set(
            [...host.view.collapsed].filter((itemId) => !removedIds.has(itemId))
          );
          if (host.isPip) await host.render?.();
          else await render();
        }
      } else if (act === "edit" || act === "rename") {
        openEditModal(id, host);
      } else if (act === "note") {
        openNewModal({ kind: "note", targetId: id }, host);
      } else if (act === "open-group" || act === "open-all") {
        const n = await tabsOp.openAll(chrome, deps.m, id, await openUrlsNow());
        await applyOpenAllRebind(n);
        await refreshOpen();
        toast(`已打开 ${n.created} 个网页`);
      } else if (act === "close-group" || act === "close-all") {
        const n = await tabsOp.closeNode(chrome, deps.m, id);
        await refreshOpen();
        toast(`已关闭 ${n} 个网页`);
      } else if (act === "close-leaf") {
        const n = await tabsOp.closeLeaf(chrome, deps.m, id);
        await refreshOpen();
        toast(n ? "已关闭网页" : "网页未在浏览器打开");
      } else if (act === "add-group") {
        openNewModal({ kind: "group", windowId: kind === "window" ? id : windowIdOf(node) }, host);
      } else if (act === "add-subgroup" || act === "add-group-inline") {
        // U2：行内「添加分组」与右键「新建子组」同语义——分组行挂子组、窗口行挂分组
        if (node.kind === "window") addGroupToContainer(id, host);
        else openNewModal({ kind: "group", windowId: windowIdOf(node), targetId: id }, host);
      } else if (act === "fold") {
        if (host.view) {
          host.view.collapsed = editOp.collapsedToggle(host.view.collapsed, id);
          if (
            !updateCollapsedNode(host.body, id, host.view, host.view.openIds, host.view.favicons)
          ) {
            if (host.isPip) await host.render?.();
            else await render();
          }
        } else {
          deps.collapsed = editOp.collapsedToggle(deps.collapsed, id);
          if (
            !updateCollapsedNode(body, id, {
              collapsed: deps.collapsed,
              selectedId: deps.selectedId,
              searchQ: deps.searchQ,
            })
          )
            await render();
        }
      } else if (act === "del") {
        // U1/Q4：删除前计算相邻焦点，删除后落到相邻标签（优先前一个）
        const nextFocus = editOp.neighborLeafIdAfterRemove(orderedLeafIds(), id);
        await removeToTrash(id, "已移入回收站（可从工具栏回收站恢复）");
        const selected = host.view ? host.view.selectedId : deps.selectedId;
        if (selected === id || (selected && !findNode(deps.m, selected))) {
          if (nextFocus != null && findNode(deps.m, nextFocus)) {
            host.view.selectedId = nextFocus;
            if (host.isPip) await host.render?.();
            else await render();
          } else {
            host.view.selectedId = null;
            if (host.isPip) await host.render?.();
            else await render();
          }
        }
      } else if (act === "copy") {
        try {
          await copyNode(id);
        } catch (err) {
          say("复制失败：" + err.message);
        }
      } else if (act === "favorite-toggle") {
        // TH-PLAN-2026-12-01-03 P0-2（D2）：星标收藏——收藏进插件主页常用网址，分类固定 other，
        // 不触碰浏览器书签/历史 API；再次点击仅移出收藏，模型叶子保留；同 URL 去重。
        const leaf = findNode(deps.m, id);
        if (!leaf || leaf.kind !== "tab") return;
        const url = String(leaf.url || "").trim();
        if (!url) {
          toast("待导航标签暂无链接，不可收藏");
          return;
        }
        const homeCfg = { ...(deps.settings.homepage || {}) };
        const sites = [...(homeCfg.sites || [])];
        const at = sites.findIndex((s) => String((s && s.url) || "").trim() === url);
        if (at >= 0) {
          sites.splice(at, 1);
          await deps.saveSettingsPatch(
            { ...deps.settings, homepage: { ...homeCfg, sites } },
            "已移出主页常用网址"
          );
        } else {
          sites.push(
            homepage.normalizeSite(
              { title: String(leaf.title || "").trim() || url, url, category: "other" },
              sites.length
            )
          );
          await deps.saveSettingsPatch(
            { ...deps.settings, homepage: { ...homeCfg, sites } },
            "已收藏到主页常用网址"
          );
        }
        await refreshOpen();
      } else if (act === "new-tab" || act === "add-tab") {
        await addTabToContainer(id);
      }
    } catch (err) {
      say("操作失败：" + err.message);
    }
  };
  const windowIdOf = (n) => {
    let cur = n;
    while (cur && cur.parentId) cur = findNode(deps.m, cur.parentId) || {};
    return cur?.id || deps.m.windows[0]?.id;
  };

  return {
    getNodeHolder,
    copyNode,
    bindLeafClickDelegation,
    openLeafById,
    addTabToContainer,
    addGroupToContainer,
    applyOpenAllRebind,
    orderedLeafIds,
    expandAncestors,
    selectLeaf,
    dispatchPanelAction,
    openUrlsNow,
    runMenuAct,
    windowIdOf,
  };
}
