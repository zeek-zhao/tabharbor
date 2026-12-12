// ============================================================================
// src/ui/shell/panels.js —— 面板域（R6-PR5 自 shell.js 出仓，方案书 r6-plan §1.3）
// ----------------------------------------------------------------------------
// 范围（对应 shell.js 原 B1~B3 / E3 / F1~F3 / G4 区块）：
//   主题 helpers  themeOf / applyTheme（物理导出，薄壳 re-export 保 BDD 探针）
//   B1~B2 弹窗    openModal / closeModal + mask/data-modal-close 主宿主绑定
//   B3  编辑弹窗  openEditModal / openNewModal / setLinkHint / openLinkModal /
//                 applyLeafLink / bindEditNewModals（主宿主立即绑定）
//   E3  快捷键    keymapRecording / removeKeymapCapture / keyTableRows /
//                 renderKeyTables / renderKeymapList / cancelKeymapRecording /
//                 refreshKeyTables / saveKeymap / onKeymapListClick
//   F1  工具栏    searchInput 防抖接线 / SETTING_KEY / syncSettingRows /
//                 saveSettingsPatch / syncOpenOnlyButtons / syncOpenModeButtons /
//                 syncQuickbarToggles / manualResync
//   F2  设置面板  bindSettingPanelControls（主宿主立即绑定）
//   F3  快捷栏    toggleTheme / runToolAction / quickbar·searchbar 统一委托 /
//                 body 右键菜单屏蔽（树交互保护，随 E3 段落随迁）
//   G4  回收站    trashPurgeTimer/Armed / syncTrashPurgeBtn / resetTrashPurge /
//                 renderTrashList / bindTrashControls
//
// 依赖单向（方案书 §1.3）：本模块只 import core/* 与 shell/context.js，不 import
// shell.js / 兄弟模块。共享态经 deps（shell/context.js 注册表）注入：
//   - 可重绑定（let）的 m/settings/openIds/searchQ 一律 deps.<key> 活读；
//     整体换绑写 deps.settings = …（saveSettingsPatch 等），与原闭包 let 赋值等价。
//     有 await 的 handler 在入口取一次 const settings = deps.settings（面板操作瞬间
//     模型不换绑，与原闭包逐次读绑定的实际时序一致）。
//   - 跨域产物（tree/locate/backup/pip/actions）经惰性转发包装（调用时刻活读注册表），
//     严禁工厂创建期一次性解构缓存（引导期尚未登记会缓存 undefined）。
//   - host 默认参数一律 `= deps.mainHost`：调用时刻求值，与原闭包默认参数等价。
// 函数体除上述注入点外逐字随迁（方案书 §3.2：pin 切片锚点随函数迁移）。
// ============================================================================

import * as store from "../../core/repository.js";
import * as keymap from "../../core/keymap.js";
import * as editOp from "../../core/edit-op.js";
import * as trashOp from "../../core/trash-op.js";
import * as homepage from "../../core/homepage.js";
import * as newtabOp from "../../core/newtab.js";
import * as align from "../../core/align.js";
import { findNode, addWindow, DEFAULT_WINDOW_TITLE } from "../../core/model.js";
import { createSearchDebouncer, queryRealWindows, requestSwResync } from "./context.js";

// FR-045/054：主题解析——仅接受 light，其余（含缺省）一律深色。
// （原 shell.js 物理导出，R6-PR5 随面板域迁入；薄壳 re-export 保持
// bdd.steps:1598/1603 的 shell.themeOf/applyTheme 探针零改动。）
export function themeOf(settings) {
  return settings && settings.theme === "light" ? "light" : "dark";
}

// FR-054：把主题写到文档根节点，触发 CSS 变量整站切换
export function applyTheme(doc, theme) {
  doc.documentElement.setAttribute("data-theme", theme);
}

export function createPanels(deps) {
  // 稳定引用（生命周期内不换绑）直接解构：宿主容器与广播入口。
  const { root, toast, say, allHosts } = deps;
  // ---- 跨域产物惰性转发（调用时刻活读注册表；工厂创建期严禁缓存） ----
  const refreshOpen = (...a) => deps.refreshOpen(...a);
  const render = (...a) => deps.render(...a);
  const refreshAllHostViews = (...a) => deps.refreshAllHostViews(...a);
  const broadcastRefresh = (...a) => deps.broadcastRefresh(...a);
  const applyOpenState = (...a) => deps.applyOpenState(...a);
  const reloadModelFromStore = (...a) => deps.reloadModelFromStore(...a);
  const queryOpenTabs = (...a) => deps.queryOpenTabs(...a);
  const locateActiveTab = (...a) => deps.locateActiveTab(...a);
  const realignSelectionToView = (...a) => deps.realignSelectionToView(...a);
  const syncBackupFields = (...a) => deps.syncBackupFields(...a);
  const refreshBackups = (...a) => deps.refreshBackups(...a);
  const syncGhProxyFields = (...a) => deps.syncGhProxyFields(...a);
  const fillStaticPanels = (...a) => deps.fillStaticPanels(...a);
  const addTabToContainer = (...a) => deps.addTabToContainer(...a);

  // ---- 通用弹窗（2026-11-24 PiP 复用：doc 可指定宿主文档，主页面默认 document）----
  const openModal = (id, doc = document) => {
    const el = doc.querySelector(`#${id}`);
    if (el) el.hidden = false;
  };
  const closeModal = (id, doc = document) => {
    const el = doc.querySelector(`#${id}`);
    if (el) el.hidden = true;
    // 2026-11-28 复核 G3：设置弹窗关闭时取消进行中的快捷键录制并清理捕获监听器。
    if (id === "modalSetting") cancelKeymapRecording();
    // 2026-11-29 AI 任务（阶段 A）：关闭回收站弹窗退出清空确认态并清定时器。
    if (id === "modalTrash") resetTrashPurge();
  };
  root.querySelectorAll(".mask").forEach((mask) => {
    mask.addEventListener("click", (e) => {
      if (e.target === mask) {
        mask.hidden = true;
        // 2026-11-28 复核 G3：遮罩点空关闭设置弹窗同样取消录制。
        if (mask.id === "modalSetting") cancelKeymapRecording();
        // 2026-11-29 AI 任务（阶段 A）：遮罩关闭回收站同样退出清空确认态。
        if (mask.id === "modalTrash") resetTrashPurge();
      }
    });
  });
  root.querySelectorAll("[data-modal-close]").forEach((btn) => {
    btn.addEventListener("click", () => closeModal(btn.dataset.modalClose));
  });

  // ---- #30 编辑 / 新建 / 备注弹窗（宿主化：每个 host 持有自己的目标态与输入框）----
  // 合并审计 P0-1/P1-2：openEditModal/openNewModal 从传入宿主读取输入框、填充值、聚焦；
  // 保存按钮与 Enter 事件绑定到该宿主文档，保存后 refreshOpen 同步所有宿主。
  const openEditModal = (id, host = deps.mainHost) => {
    const m = deps.m;
    const n = findNode(m, id);
    if (!n) return;
    host.editTargetId = id;
    const input = host.root.querySelector("#editInput");
    if (input) input.value = n.title || "";
    openModal("modalEdit", host.doc);
    if (input) input.focus();
  };
  const openNewModal = (mode, host = deps.mainHost) => {
    const m = deps.m;
    host.newMode = mode; // { kind: "group"|"note", windowId?, targetId? }
    const titleEl = host.root.querySelector("#newTitle");
    const input = host.root.querySelector("#newInput");
    if (titleEl) titleEl.textContent = mode.kind === "group" ? "新建分组" : "添加备注";
    if (input) input.value = mode.kind === "note" ? findNode(m, mode.targetId)?.note || "" : "";
    openModal("modalNew", host.doc);
    if (input) input.focus();
  };
  // P1-1（2026-12-04）：叶子「修改网页链接」弹窗——预填当前 URL，回车确认、Esc 取消。
  const setLinkHint = (host, text, isError) => {
    const hint = host.root.querySelector("#linkHint");
    if (!hint) return;
    hint.textContent = text;
    hint.classList.toggle("error", !!isError);
  };
  const openLinkModal = (id, host = deps.mainHost) => {
    const m = deps.m;
    const n = findNode(m, id);
    if (!n || n.kind !== "tab") return;
    host.linkTargetId = id;
    const input = host.root.querySelector("#linkInput");
    if (input) input.value = n.url || "";
    setLinkHint(
      host,
      n.url
        ? "已打开标签会跳转到新地址；未打开标签只更新链接。"
        : "该标签还没有链接，填写后会作为待导航标签的地址。"
    );
    openModal("modalLink", host.doc);
    if (input) {
      input.focus();
      input.select?.();
    }
  };
  // 应用链接修改：已打开（tabId 存活）→ chrome.tabs.update 真实跳转，onUpdated 回写标题/URL；
  // 未打开 → 只改模型 leaf.url。失败就地提示，不改模型（不做 URL 兜底改绑其它标签）。
  const applyLeafLink = async (id, raw, host = deps.mainHost) => {
    const m = deps.m;
    const leaf = findNode(m, id);
    if (!leaf || leaf.kind !== "tab") return false;
    const res = editOp.normalizeLinkUrl(raw);
    if (!res.ok) {
      setLinkHint(host, res.reason, true);
      return false;
    }
    const bound = leaf.open === true && leaf.tabId != null;
    if (bound && typeof chrome?.tabs?.update === "function") {
      try {
        await chrome.tabs.update(leaf.tabId, { url: res.url });
      } catch (e) {
        setLinkHint(host, `跳转失败：${e && e.message ? e.message : "未知错误"}`, true);
        return false;
      }
    }
    leaf.url = res.url;
    await store.saveModel(m);
    closeModal("modalLink", host.doc);
    await refreshAllHostViews();
    broadcastRefresh("link-edit");
    say(bound ? "链接已更新，网页正在跳转" : "链接已更新");
    return true;
  };

  // 把编辑/新建/修改链接弹窗的保存按钮与 Enter 绑定到指定宿主（主页面与 PiP 共用）。
  const bindEditNewModals = (host) => {
    const r = host.root;
    r.querySelector("#btnEditSave")?.addEventListener("click", async () => {
      const m = deps.m;
      const input = r.querySelector("#editInput");
      const title = (input?.value || "").trim();
      if (!host.editTargetId || !title) return;
      editOp.renameNode(m, host.editTargetId, title);
      await store.saveModel(m);
      closeModal("modalEdit", host.doc);
      await refreshOpen();
      say("已重命名");
    });
    r.querySelector("#editInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") r.querySelector("#btnEditSave")?.click();
    });
    // P1-1：修改链接——保存/回车确认，Esc 取消。
    r.querySelector("#btnLinkSave")?.addEventListener("click", async () => {
      const input = r.querySelector("#linkInput");
      if (!host.linkTargetId) return;
      await applyLeafLink(host.linkTargetId, input ? input.value : "", host);
    });
    r.querySelector("#linkInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        r.querySelector("#btnLinkSave")?.click();
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeModal("modalLink", host.doc);
      }
    });
    r.querySelector("#btnNewSave")?.addEventListener("click", async () => {
      const m = deps.m;
      const input = r.querySelector("#newInput");
      const text = (input?.value || "").trim();
      const mode = host.newMode;
      if (!mode) return;
      if (mode.kind === "group") {
        if (!text) return;
        if (mode.targetId) {
          // P0：组右键「新建子组」——挂到该分组下
          editOp.createGroupUnder(m, mode.targetId, text);
        } else {
          editOp.createGroupAt(m, mode.windowId, text);
        }
        await store.saveModel(m);
        closeModal("modalNew", host.doc);
        await refreshOpen();
        say("已新建分组");
      } else {
        editOp.setNote(m, mode.targetId, text);
        await store.saveModel(m);
        closeModal("modalNew", host.doc);
        await refreshOpen();
        say("备注已保存");
      }
      host.newMode = null;
    });
    r.querySelector("#newInput")?.addEventListener("keydown", (e) => {
      if (e.key === "Enter") r.querySelector("#btnNewSave")?.click();
    });
  };
  bindEditNewModals(deps.mainHost);

  // ---- AI 任务：快捷键动作注册表 UI（录制 / 冲突提示 / 恢复默认）----
  // 2026-11-28 复核 G3：录制捕获监听器统一挂移除函数——切换录制目标/取消/弹窗关闭时
  // 都先清理上一次捕获，杜绝 keydown 捕获监听器泄漏与双捕获竞态。
  // 2026-11-29 AI 任务（阶段 B）：录制表与只读指南表共用 renderKeyTables，同一份生效 keymap；
  // 删除静态 KEYS_TABLE，只读表一律从当前 keymap 动态生成（改键后两表同步）。
  let keymapRecording = null; // 正在录制的动作 id
  let keymapCaptureRemover = null; // 录制捕获监听器的移除函数
  const removeKeymapCapture = () => {
    if (keymapCaptureRemover) {
      keymapCaptureRemover();
      keymapCaptureRemover = null;
    }
  };
  const keyTableRows = (map, { editable }) =>
    keymap.KEY_ACTIONS.map((a) => {
      const recording = editable && keymapRecording === a.id;
      const keyHtml = editable
        ? `<button class="keymap-key" data-act="${a.id}" type="button">${
            recording ? "按任意键…" : map[a.id]
          }</button>`
        : `<kbd class="keymap-kbd">${map[a.id]}</kbd>`;
      return `<div class="keymap-row${recording ? " recording" : ""}" data-act="${a.id}"><div class="keymap-label"><span class="t">${a.label}</span><span class="d">${a.desc || ""}</span></div>${keyHtml}</div>`;
    }).join("");
  const renderKeyTables = (host = deps.mainHost, { editable = false } = {}) => {
    const settings = deps.settings;
    const map = keymap.normalizeKeymap(settings.keymap);
    if (editable) {
      const list = host.root.querySelector("#keymapList");
      if (list) list.innerHTML = keyTableRows(map, { editable: true });
    }
    const keys = host.root.querySelector("#keysList");
    if (keys) keys.innerHTML = keyTableRows(map, { editable: false });
  };
  const renderKeymapList = (host = deps.mainHost) => renderKeyTables(host, { editable: true });
  const cancelKeymapRecording = () => {
    removeKeymapCapture();
    keymapRecording = null;
    for (const h of allHosts()) renderKeymapList(h);
  };
  // 双表同步：改键/恢复默认/取消录制后，所有宿主的录制表与只读表一起刷新。
  const refreshKeyTables = () => {
    for (const h of allHosts()) renderKeyTables(h, { editable: true });
  };
  const saveKeymap = async (actionId, binding) => {
    const settings = deps.settings;
    settings.keymap = keymap.normalizeKeymap({ ...settings.keymap, [actionId]: binding });
    await store.saveSettings(settings);
  };
  // 录制表点击：宿主化（主页面与 PiP 各自的设置弹窗都能录制）。
  const onKeymapListClick = async (e, host = deps.mainHost) => {
    const doc = host.doc;
    const btn = e.target.closest(".keymap-key");
    const resetBtn = e.target.closest("#keymapReset");
    if (resetBtn) {
      const settings = deps.settings;
      settings.keymap = keymap.defaultKeymap();
      await store.saveSettings(settings);
      cancelKeymapRecording();
      toast("快捷键已恢复默认");
      return;
    }
    if (!btn) return;
    const actionId = btn.dataset.act;
    if (keymapRecording === actionId) {
      // 再次点击取消录制
      cancelKeymapRecording();
      return;
    }
    // 2026-11-28 复核 G3：切换录制目标前先清理上一次捕获监听器，避免泄漏/双捕获。
    removeKeymapCapture();
    keymapRecording = actionId;
    refreshKeyTables();
    const capture = async (ev) => {
      ev.preventDefault();
      ev.stopPropagation();
      removeKeymapCapture();
      keymapRecording = null;
      if (ev.key === "Escape") {
        refreshKeyTables();
        return;
      }
      const binding = keymap.normalizeKeyBinding(keymap.formatKeyEvent(ev));
      keymapRecording = null;
      if (!binding) {
        refreshKeyTables();
        return;
      }
      const settings = deps.settings;
      const conflicts = keymap.findConflicts(settings.keymap, binding, actionId);
      if (conflicts.length) {
        const names = conflicts
          .map((id) => keymap.KEY_ACTIONS.find((a) => a.id === id)?.label || id)
          .join("、");
        toast(`与「${names}」冲突，请换一个键`);
        refreshKeyTables();
        return;
      }
      // 2026-11-29 复核 B1：面板动作不得与浏览器全局命令同号——同号会被浏览器先截获，
      // 面板动作「按了没反应」。这里直接拒绝保存并说明原因。
      const globalConflicts = keymap.findGlobalConflicts(binding);
      if (globalConflicts.length) {
        toast(`与浏览器全局命令「${globalConflicts[0].label}」重号，请换一个键`);
        refreshKeyTables();
        return;
      }
      await saveKeymap(actionId, binding);
      refreshKeyTables();
      toast("快捷键已更新");
    };
    doc.addEventListener("keydown", capture, true);
    keymapCaptureRemover = () => doc.removeEventListener("keydown", capture, true);
  };
  // keymapReset 也在同一 click 委托里处理（见 onKeymapListClick）；按宿主在 bindSettingPanelControls 注册。

  // 容器不再提供自定义右键菜单；叶子继续屏蔽浏览器默认上下文菜单以保护交互。
  deps.body.addEventListener("contextmenu", (e) => {
    if (e.target.closest(".leaf")) {
      e.preventDefault();
    }
  });

  // ---- #30 工具栏：定位 / 展收全部 / 搜索 ----
  // U1（2026-11-24 UI 审计）：已移除顶部全局「新建分组」按钮（三处 quickbar 同步删除），
  // 新建分组入口保留在窗口/分组行内「添加分组」加号与右键菜单。
  // R6-PR3：定位域（E6）出仓至 shell/locate.js（定位/展收由 runToolAction 分发）。
  // C6（2026-12-02 复核）：定位 / 展开收起统一由 runToolAction 分发（下方快捷栏委托），
  // 这里不再单独绑定，避免同一按钮双监听导致一次点击执行两遍。
  const searchInput = root.querySelector("#q");
  // 2026-11-28 浏览器实测任务：搜索输入 120ms 防抖（逐键全量渲染卡顿主因之一）。
  // 2026-11-29 复核 D1：改走共享防抖工具（shell/context.js），主壳/独立窗/PiP 行为一致，
  // 旧渲染可被取消。
  const searchDebouncer = createSearchDebouncer(() => render());
  searchInput?.addEventListener("input", () => {
    deps.searchQ = searchInput.value;
    if (!deps.searchQ) {
      searchDebouncer.flush(); // 清空即时恢复原树，不等防抖窗口
      return;
    }
    searchDebouncer.schedule();
  });

  // ---- 设置弹窗：四分类 + 外观/备份方式/复制默认参数 ----
  // D6：备份面板改为原型 opt-row 结构，data-setting 名称 → settings 键映射
  const SETTING_KEY = {
    theme: "theme",
    startup: "openMode",
    backup: "backupTarget",
  };
  const syncSettingRows = (host = deps.mainHost) => {
    const settings = deps.settings;
    const r = host.root;
    r.querySelectorAll(".opt-row[data-setting]").forEach((row) => {
      const name = row.dataset.setting;
      const current = name === "theme" ? themeOf(settings) : settings[SETTING_KEY[name] || name];
      row.classList.toggle("selected", row.dataset.value === current);
    });
    r.querySelectorAll(".opt-row[data-defcopy]").forEach((row) => {
      const key = row.dataset.defcopy === "content" ? "copyContent" : "copyFormat";
      row.classList.toggle(
        "selected",
        row.dataset.value === (settings[key] || (key === "copyContent" ? "both" : "md"))
      );
    });
    const lastPos = r.querySelector("#lastPosSwitch");
    if (lastPos) lastPos.classList.toggle("on", settings.restoreLast !== false);
    // P0-2（2026-12-02 审计）：设置面板「前后台打开」与快捷栏单按钮同源显示。
    const openModeText = r.querySelector("#openModeStatusText");
    if (openModeText)
      openModeText.textContent =
        (settings && settings.openTabMode) === "background"
          ? "后台打开（不抢占焦点）"
          : "前台打开（网页获得焦点）";
    const openModeBtnRow = r.querySelector("#openModeToggle");
    if (openModeBtnRow)
      openModeBtnRow.classList.toggle("on", (settings && settings.openTabMode) === "background");
    // P0-3（D1）：新标签页接管状态 = manifest 静态声明（运行时只读）+ 意图偏好开关态。
    // P0-5（2026-12-02 审计）：读取失败统一「不可检测」（隐身窗口/企业策略等环境差异如实呈现）。
    const statusText = r.querySelector("#newtabStatusText");
    if (statusText) {
      try {
        const mf =
          typeof chrome?.runtime?.getManifest === "function" ? chrome.runtime.getManifest() : null;
        const declared = mf && mf.chrome_url_overrides && mf.chrome_url_overrides.newtab;
        statusText.textContent = declared ? "已接管" : "未接管（manifest 未声明）";
      } catch {
        statusText.textContent = "不可检测（无法读取 manifest）";
      }
    }
    const ntabSwitch = r.querySelector("#newtabOverrideSwitch");
    if (ntabSwitch)
      ntabSwitch.classList.toggle("on", !!(settings.homepage && settings.homepage.newtabOverride));
  };
  const saveSettingsPatch = async (patch, okText) => {
    deps.settings = await store.saveSettings(patch);
    deps.m.settings = deps.settings;
    // P1-2：主题变更后同步到所有宿主文档（主页面 + PiP），使两端即时一致。
    if (patch.theme) for (const h of allHosts()) applyTheme(h.doc, themeOf(deps.settings));
    for (const h of allHosts()) syncSettingRows(h);
    // D4（2026-12-01 固化任务）：快捷栏「只看已打开」按钮状态随设置即时同步三端。
    if ("openOnly" in patch) syncOpenOnlyButtons();
    // P0-2（2026-12-02 审计）：快捷栏「前后台打开」单按钮状态随设置即时同步三端。
    if ("openTabMode" in patch) syncOpenModeButtons();
    if (okText) say(okText);
  };
  // D4（2026-12-01 固化任务）：「只看已打开」按钮三端状态同步（aria-pressed + active 高亮）。
  const syncOpenOnlyButtons = () => {
    const settings = deps.settings;
    const on = !!(settings && settings.openOnly);
    for (const h of allHosts()) {
      const btn = h.doc && h.doc.querySelector("#btnOpenOnly");
      if (!btn) continue;
      btn.setAttribute("aria-pressed", on ? "true" : "false");
      btn.classList.toggle("active", on);
      // P0-2（TH-PLAN-2026-12-02-02）：tooltip 说明当前态与点击后的去向。
      btn.title = on ? "只看已打开：开（点击显示全部）" : "只看已打开：关（点击只看已打开）";
    }
  };
  // P0-2（2026-12-02 审计）：「前后台打开」单按钮三端状态同步——
  // aria-pressed 反映「当前是否后台打开」，title 随模式切换提示下一步动作。
  const syncOpenModeButtons = () => {
    const settings = deps.settings;
    const background = (settings && settings.openTabMode) === "background";
    for (const h of allHosts()) {
      const btn = h.doc && h.doc.querySelector("#btnOpenMode");
      if (!btn) continue;
      btn.setAttribute("aria-pressed", background ? "true" : "false");
      btn.classList.toggle("active", background);
      btn.title = background ? "后台打开：开（点击切回前台）" : "后台打开：关（点击切到后台）";
    }
  };
  // O12（2026-12-02 提示词）：「只看已打开」「前后台打开」两枚快捷栏开关的**唯一**同步入口。
  // 此前只在「设置变更」与「打开设置弹窗」时同步，启动/新宿主创建时不调用 →
  // 设置已持久化、过滤也生效，但按钮仍显示 HTML 默认态（看起来像开关没生效）。
  const syncQuickbarToggles = () => {
    syncOpenOnlyButtons();
    syncOpenModeButtons();
  };
  // P0-2（2026-12-02 审计）：手动刷新同步——把启动时的快照同步流程提炼为可随时触发的动作。
  // 查询真实窗口与打开标签 → 快照同步 → 有变更则保存模型并刷新主宿主与 PiP 视图；
  // 无变更也给出「已同步」反馈；错误路径可读提示，不静默失败。
  const manualResync = async () => {
    try {
      // P2（2026-12-04 复核）：手动刷新走 SW 同步（唯一写者），UI 重读结果后重渲染。
      const sw = await requestSwResync();
      if (sw) {
        await reloadModelFromStore();
        await refreshAllHostViews();
        if (sw.changed) {
          // P0-2：通知其它扩展文档（侧边栏 / 独立窗 / 主页）重拉视图，不只刷当前 DOM。
          broadcastRefresh("manual-resync");
          toast("浏览器标签与插件视图已同步（检测到变更并已应用）");
        } else {
          toast("浏览器标签与插件视图已同步");
        }
        return;
      }
      // 降级：无 runtime 消息通道时 UI 自己同步（不落盘，顺序对齐仍归 SW）
      const m = deps.m;
      const realWindows = await queryRealWindows();
      const openTabs = await queryOpenTabs();
      const snapshot = {
        windows: realWindows || [],
        tabs: openTabs.length ? openTabs : (realWindows || []).flatMap((w) => w.tabs || []),
      };
      align.syncBrowserSnapshot(m, snapshot);
      await refreshAllHostViews();
      toast("浏览器标签与插件视图已同步（本次仅更新当前视图）");
    } catch (err) {
      toast("同步失败：" + (err && err.message ? err.message : "未知错误，请重试"));
    }
  };
  // 设置弹窗内部控件——宿主化，主页面与 PiP 共用同一套绑定（P0-1）。
  const bindSettingPanelControls = (host) => {
    const r = host.root;
    // 2026-11-29 AI 任务（阶段 B）：四分类切换收敛为单一入口，供点击与深链复用。
    const activateCat = (cat) => {
      const tabs = r.querySelectorAll(".cat-tab");
      if (!tabs.length) return;
      const valid = [...tabs].some((t) => t.dataset.cat === cat);
      const target = valid ? cat : "appearance";
      tabs.forEach((t) => t.classList.toggle("active", t.dataset.cat === target));
      r.querySelectorAll(".cat-panel").forEach((p) => (p.hidden = p.dataset.panel !== target));
    };
    // 深链：#keymap / #cat=keymap 等直接定位到对应分类（主页/其他入口跳转用）。
    const hashCat = () => {
      const raw = String(globalThis.location?.hash || "").replace(/^#/, "");
      if (!raw) return "";
      const hit = /(?:^|[?&])cat=([\w-]+)/.exec(raw);
      const cat = hit ? hit[1] : raw;
      return ["appearance", "keymap", "backup", "ghproxy", "copy"].includes(cat) ? cat : "";
    };
    r.querySelector("#btnSettings")?.addEventListener("click", async () => {
      syncSettingRows(host);
      renderKeyTables(host, { editable: true });
      activateCat(hashCat() || "appearance");
      openModal("modalSetting", host.doc);
      syncBackupFields(host);
      await refreshBackups(host);
    });
    r.querySelectorAll(".cat-tab").forEach((tab) => {
      tab.addEventListener("click", () => activateCat(tab.dataset.cat));
    });
    // v0.6.0 §3：恢复默认设置（二次确认，保留 Token/Gist 标识/盐/主页数据）。
    // 用独立的 armed 状态与定时器，避免误触；执行后整页同步各面板。
    let resetArmed = false;
    let resetTimer = null;
    const resetBtn = r.querySelector("#btnResetDefaults");
    resetBtn?.addEventListener("click", async () => {
      if (!resetArmed) {
        resetArmed = true;
        resetBtn.textContent = "再次点击确认恢复";
        resetBtn.classList.add("armed");
        clearTimeout(resetTimer);
        resetTimer = setTimeout(() => {
          resetArmed = false;
          resetBtn.textContent = "恢复默认设置";
          resetBtn.classList.remove("armed");
        }, 5000);
        return;
      }
      clearTimeout(resetTimer);
      resetArmed = false;
      resetBtn.textContent = "恢复默认设置";
      resetBtn.classList.remove("armed");
      try {
        const settings = deps.settings;
        const fresh = store.resetSettingsKeepCredentials(settings);
        deps.settings = await store.saveSettings(fresh);
        syncSettingRows(host);
        syncGhProxyFields(host);
        syncBackupFields(host);
        await refreshBackups(host);
        render();
        toast("已恢复默认设置（Token 与主页数据已保留）");
      } catch {
        toast("恢复默认设置失败，请重试");
      }
    });
    // 录制表点击（录制 / 取消 / 恢复默认）——按宿主注册，PiP 设置弹窗同样可录制。
    r.addEventListener("click", (e) => {
      if (!e.target.closest("#keymapList, #keymapReset")) return;
      void onKeymapListClick(e, host);
    });
    // L5（2026-11-24 主页审计）：设置「主页」分类入口 → 新标签打开扩展内部主页并配置。
    r.querySelector("#homeCfgEntry")?.addEventListener("click", () => {
      const url = homepage.resolveHomeUrl(chrome);
      if (typeof chrome?.tabs?.create === "function") void chrome.tabs.create({ url });
      say("已打开主页，可在此设置搜索引擎与常用网址");
    });
    r.querySelectorAll(".opt-row[data-setting]").forEach((row) => {
      row.addEventListener("click", () => {
        const name = row.dataset.setting;
        const value = row.dataset.value;
        if (name === "theme")
          void saveSettingsPatch(
            { theme: value },
            value === "dark" ? "已切换为深色主题" : "已切换为浅色主题"
          );
        else if (name === "startup")
          void saveSettingsPatch(
            { openMode: value },
            "打开方式已设为：" + (value === "window" ? "独立窗口" : "侧边栏")
          );
        // M6/B4 + U6（2026-11-24 UI 审计）：备份目标只留本地/GitHub——
        // 去 localFormat 三格式；R7：backupTarget 仅记录「上次目标」并供定时 alarm 依赖，
        // 手动备份由卡片显式确认触发。
        else if (name === "backup") {
          void saveSettingsPatch({ backupTarget: value });
          const sub =
            value === "github"
              ? r.querySelector("#ghBackupSub")
              : r.querySelector("#localBackupSub");
          if (sub) sub.classList.remove("hidden");
          const other =
            value === "github"
              ? r.querySelector("#localBackupSub")
              : r.querySelector("#ghBackupSub");
          if (other) other.classList.add("hidden");
        }
      });
    });
    r.querySelectorAll(".opt-row[data-defcopy]").forEach((row) => {
      row.addEventListener("click", () => {
        const key = row.dataset.defcopy === "content" ? "copyContent" : "copyFormat";
        void saveSettingsPatch({ [key]: row.dataset.value });
      });
    });
    r.querySelector("#lastPosSwitch")?.addEventListener("click", () => {
      const settings = deps.settings;
      const next = settings.restoreLast === false;
      void saveSettingsPatch(
        { restoreLast: next },
        next ? "已启用：在上次位置打开窗口" : "已关闭：每次居中打开窗口"
      );
    });
    // P0-3（D1）：新标签页接管意图偏好——仅记录意图，不改 manifest（运行时无法动态接管）。
    r.querySelector("#newtabOverrideSwitch")?.addEventListener("click", () => {
      const settings = deps.settings;
      const prev = !!(settings.homepage && settings.homepage.newtabOverride);
      const next = !prev;
      void saveSettingsPatch(
        { homepage: { ...(settings.homepage || {}), newtabOverride: next } },
        next ? "已记录接管意图（需 manifest 声明并重载扩展后生效）" : "已取消接管意图"
      );
    });
    // P0-2（2026-12-02 审计）：设置面板「前后台打开」与快捷栏单按钮同一持久化入口。
    r.querySelector("#openModeToggle")?.addEventListener("click", async () => {
      const settings = deps.settings;
      const nextMode =
        (settings && settings.openTabMode) === "background" ? "foreground" : "background";
      await saveSettingsPatch({ openTabMode: nextMode });
      toast(nextMode === "background" ? "已切换为后台打开" : "已切换为前台打开");
    });
    // P0-5（2026-12-02 审计）：新标签页接管指引四入口。
    r.querySelector("#newtabOpenExtensions")?.addEventListener("click", async () => {
      try {
        await chrome.tabs.create({ url: "chrome://extensions/" });
        toast("已打开扩展管理页");
      } catch (err) {
        say("打开扩展管理页失败：" + (err && err.message ? err.message : err));
      }
    });
    r.querySelector("#newtabOpenHome")?.addEventListener("click", async () => {
      try {
        await chrome.tabs.create({ url: chrome.runtime.getURL("home/home.html") });
        toast("已打开插件主页");
      } catch (err) {
        say("打开主页失败：" + (err && err.message ? err.message : err));
      }
    });
    r.querySelector("#newtabOpenTest")?.addEventListener("click", async () => {
      try {
        await chrome.tabs.create({ url: "chrome://newtab/" });
        toast("已打开新标签页；可回到本页点「重新检测」核对是否接管");
      } catch (err) {
        say("打开新标签页失败：" + (err && err.message ? err.message : err));
      }
    });
    r.querySelector("#newtabRedetect")?.addEventListener("click", () => {
      syncSettingRows(host);
      // 辅助检测：是否已有接管后的扩展主页标签。
      // O10（2026-12-02 复核）：旧实现用 { active:true, currentWindow:true }，侧边栏/PiP 的
      // currentWindow 是宿主自身窗口而非新标签页窗口，检测必然取错标签；改为跨窗口扫全部
      // 标签、按扩展主页 URL 身份判定（core/newtab.detectHomeTakeover），不依赖 currentWindow。
      void (async () => {
        try {
          const homeUrl = chrome.runtime.getURL(homepage.HOME_PAGE_PATH);
          const tabs = (await chrome.tabs.query({})) || [];
          const res = newtabOp.detectHomeTakeover(tabs, homeUrl);
          if (res.taken) {
            toast("重新检测完成：已找到扩展主页标签，接管生效");
          } else {
            toast("重新检测完成：当前没有扩展主页标签，接管未生效");
          }
        } catch {
          syncSettingRows(host);
        }
      })();
    });
    // M8/Q3：私有 Gist 开关（switch-row，即时保存）
    r.querySelector("#ghPrivate")?.addEventListener("click", (e) => {
      const btn = e.currentTarget;
      const next = !btn.classList.contains("on");
      btn.classList.toggle("on", next);
      void saveSettingsPatch({ ghPrivate: next }, next ? "已设为私有 Gist" : "已设为公开 Gist");
    });
  };
  bindSettingPanelControls(deps.mainHost);

  // ---- 快捷键 / 指南弹窗 ----
  // 只读快捷键表：从当前生效 keymap 动态生成（改键后与录制表同步）。
  renderKeyTables(deps.mainHost, { editable: false });
  const guideBody = root.querySelector("#guideBody");
  if (guideBody && !guideBody.childElementCount) guideBody.innerHTML = deps.GUIDE_HTML;
  root.querySelector("#btnKeys")?.addEventListener("click", () => openModal("modalKeys"));
  root.querySelector("#btnGuide")?.addEventListener("click", () => openModal("modalGuide"));

  // ---- 主题切换（C6：快捷栏单一入口 runToolAction("theme")）----
  const toggleTheme = async () => {
    const settings = deps.settings;
    const next = themeOf(settings) === "dark" ? "light" : "dark";
    await saveSettingsPatch(
      { theme: next },
      next === "dark" ? "已切换为深色主题" : "已切换为浅色主题"
    );
  };
  // ===== C6（2026-12-02 复核）：工具栏动作单一实现 =====
  // 侧边栏 / 独立窗口 / 置顶小窗的快捷栏按钮统一走 runToolAction(act, host)，
  // 只保留「置顶小窗」这类宿主差异按钮在各自文档内绑定，避免三端各写一套继续漂移。
  const runToolAction = async (act, host = deps.mainHost) => {
    const doc = host.doc;
    if (act === "settings") {
      syncSettingRows(host);
      renderKeyTables(host, { editable: true });
      openModal("modalSetting", doc);
      syncBackupFields(host);
      await refreshBackups(host);
    } else if (act === "keys") {
      fillStaticPanels(host);
      openModal("modalKeys", doc);
    } else if (act === "guide") {
      fillStaticPanels(host);
      openModal("modalGuide", doc);
    } else if (act === "trash") {
      resetTrashPurge();
      renderTrashList(host);
      openModal("modalTrash", doc);
    } else if (act === "locate") {
      await locateActiveTab(host);
    } else if (act === "toggle-all") {
      const m = deps.m;
      const all = [...m.windows.map((w) => w.id), ...m.groups.map((g) => g.id)];
      host.view.collapsed = host.view.collapsed.size >= all.length ? new Set() : new Set(all);
      if (typeof host.render === "function") await host.render();
      else await render();
      toast(host.view.collapsed.size ? "已全部收起" : "已全部展开");
    } else if (act === "links") {
      // D4 修复：切换后立即重渲染 + toast 反馈（之前只存设置不渲染，视觉无反应）
      const settings = deps.settings;
      await saveSettingsPatch({ linkShow: !settings.linkShow });
      await refreshOpen();
      toast(deps.settings.linkShow ? "已显示链接" : "已隐藏链接");
    } else if (act === "open-only") {
      // D4（2026-12-01 固化任务）：「只看已打开」开关——持久化设置，
      // 本端 refreshOpen 重渲染；其他端经 settings 订阅（onChanged）同步。
      const settings = deps.settings;
      const next = !(settings && settings.openOnly);
      await saveSettingsPatch({ openOnly: next });
      await refreshOpen();
      // P0-2（TH-PLAN-2026-12-02-02）：过滤视图变化后重对齐选中态，
      // 被隐藏叶子的选中态不保留（落到首个可见叶子或清空）。
      realignSelectionToView(
        editOp.visibleModel(deps.m, {
          searchQ: host.view.searchQ,
          openIds: deps.openIds,
          openOnly: !!(deps.settings && deps.settings.openOnly),
        }),
        host
      );
      toast(next ? "只看已打开：开" : "只看已打开：关");
    } else if (act === "open-mode") {
      // P0-2（2026-12-02 审计）：前后台打开单按钮循环切换（openTabMode 持久化）。
      const settings = deps.settings;
      const nextMode =
        (settings && settings.openTabMode) === "background" ? "foreground" : "background";
      await saveSettingsPatch({ openTabMode: nextMode });
      toast(nextMode === "background" ? "链接后台打开：开" : "链接前台打开（网页获得焦点）");
    } else if (act === "refresh-sync") {
      // P0-2（2026-12-02 审计）：手动刷新同步（复用启动快照同步流程）。
      await manualResync();
    } else if (act === "theme") {
      await toggleTheme();
      await refreshOpen();
    } else if (act === "history") {
      try {
        await chrome.tabs.create({ url: "chrome://history/" });
        toast("已打开浏览器历史");
      } catch (err) {
        say("打开历史失败：" + err.message);
      }
    } else if (act === "home") {
      // 2026-12-02 新增需求：按当前树选中位置解析目标窗口，把主页标签加入该窗口。
      // O1（2026-12-02 复核）：无选中/节点已删时回退第一个模型窗口（不必先选再点）；
      // 模型为空才新建一个窗口节点，随后仍由 addTabToContainer 的离线建窗路径兜底。
      const m = deps.m;
      let topWin = homepage.resolveHomeTargetWindow(m, host.view.selectedId);
      if (!topWin) {
        topWin = addWindow(m, DEFAULT_WINDOW_TITLE, undefined, undefined);
        await store.saveModel(m);
      }
      await addTabToContainer(topWin.id);
    } else if (act === "fullscreen") {
      toast("全屏卡片视图待实现");
    }
  };
  // 三宿主统一委托：快捷栏 / 搜索栏按钮只看 data-act，不再逐按钮各绑一份。
  root.querySelectorAll(".quickbar [data-act], .searchbar [data-act]").forEach((btn) => {
    btn.addEventListener("click", () => void runToolAction(btn.dataset.act, deps.mainHost));
  });

  // 回收站列表（#31 接线：恢复 / 彻底删除）——宿主化，主页面与 PiP 共用。
  // 2026-11-29 AI 任务（阶段 A）：新增「清空回收站」两步确认（3 秒窗口，空态禁用）。
  let trashPurgeTimer = 0;
  let trashPurgeArmed = false;
  const syncTrashPurgeBtn = (host) => {
    const m = deps.m;
    const btn = host.root.querySelector("#trashPurgeAll");
    if (!btn) return;
    const n = (m.trash || []).length;
    btn.disabled = !n;
    btn.classList.toggle("armed", !!n && trashPurgeArmed);
    // 2026-12-06 v0.5.2（P1）：显示回收站条数/上限（超出淘汰最旧）。
    btn.title = `回收站 ${n}/${store.MAX_TRASH_ENTRIES} 条（满后自动淘汰最旧）`;
    btn.textContent = !n || !trashPurgeArmed ? "清空回收站" : `确认清空 ${n} 条？再次点击执行`;
  };
  const resetTrashPurge = () => {
    trashPurgeArmed = false;
    if (trashPurgeTimer) {
      clearTimeout(trashPurgeTimer);
      trashPurgeTimer = 0;
    }
    for (const h of allHosts()) syncTrashPurgeBtn(h);
  };
  const renderTrashList = (host = deps.mainHost) => {
    const m = deps.m;
    const box = host.root.querySelector("#trashList");
    if (!box) return;
    const trash = m.trash || [];
    syncTrashPurgeBtn(host);
    if (!trash.length) {
      box.innerHTML =
        '<div class="trash-empty">回收站为空，删除的标签 / 分组 / 窗口会先存放在这里</div>';
      return;
    }
    box.innerHTML = trash
      .map((d, i) => {
        const kindLabel =
          d.kind === "leaf" || d.kind === "tab" ? "标签" : d.kind === "group" ? "分组" : "窗口";
        const sub = [kindLabel, d.time ? `删除于 ${d.time}` : ""].filter(Boolean).join(" · ");
        return `<div class="trash-item"><div class="meta"><div class="t">${d.payload?.title ?? d.payload?.url ?? ""}</div><div class="s">${sub}</div></div><div class="ops"><button class="mini-btn" data-trash-act="restore" data-i="${i}">恢复</button><button class="mini-btn danger" data-trash-act="purge" data-i="${i}">彻底删除</button></div></div>`;
      })
      .join("");
  };
  // 回收站列表的恢复 / 彻底删除——宿主化，主页面与 PiP 共用。
  const bindTrashControls = (host) => {
    host.root.querySelector("#trashPurgeAll")?.addEventListener("click", async () => {
      const m = deps.m;
      const n = (m.trash || []).length;
      if (!n) return; // 空回收站：按钮已禁用，双击兜底
      if (!trashPurgeArmed) {
        trashPurgeArmed = true;
        if (trashPurgeTimer) clearTimeout(trashPurgeTimer);
        trashPurgeTimer = setTimeout(() => resetTrashPurge(), 3000);
        for (const h of allHosts()) syncTrashPurgeBtn(h);
        return;
      }
      resetTrashPurge();
      const { model: next, count } = trashOp.purgeAllEntries(m);
      m.trash = next.trash;
      await store.saveModel(m);
      for (const h of allHosts()) renderTrashList(h);
      await render();
      toast(`已清空回收站（${count} 条）`);
    });
    host.root.querySelector("#trashList")?.addEventListener("click", async (e) => {
      const btn = e.target.closest("[data-trash-act]");
      if (!btn) return;
      const m = deps.m;
      const i = Number(btn.dataset.i);
      if (btn.dataset.trashAct === "restore") {
        const entry = trashOp.restoreEntry(m, i);
        if (!entry) return;
        await store.saveModel(m);
        for (const h of allHosts()) renderTrashList(h);
        await refreshOpen();
        toast("已恢复");
      } else {
        const entry = trashOp.purgeEntry(m, i);
        if (!entry) return;
        await store.saveModel(m);
        for (const h of allHosts()) renderTrashList(h);
        await render();
        toast("已彻底删除");
      }
    });
  };
  bindTrashControls(deps.mainHost);

  return {
    themeOf: themeOf,
    applyTheme: applyTheme,
    openModal,
    closeModal,
    openEditModal,
    openNewModal,
    openLinkModal,
    renderKeyTables,
    renderKeymapList,
    cancelKeymapRecording,
    refreshKeyTables,
    syncSettingRows,
    saveSettingsPatch,
    syncOpenOnlyButtons,
    syncOpenModeButtons,
    syncQuickbarToggles,
    manualResync,
    toggleTheme,
    runToolAction,
    resetTrashPurge,
    renderTrashList,
    // R6-PR5：pip.js createShellController 经 deps 惰性转发消费的三枚主宿主接线器——
    // 面板域内部已在 createPanels 时自绑 mainHost，此处暴露仅为 PiP 控制器装配对齐。
    bindEditNewModals,
    bindSettingPanelControls,
    bindTrashControls,
  };
}
