// TH2 双模式壳启动（FR-001）：两页面共用本模块——同一渲染入口、同一存储键读取。
// R6-PR5（2026-12-12）薄壳收敛（方案书 r6-plan §1.3 §4 PR-5，验收口径 A）：
// 面板/备份/PiP/Guide 域出仓 src/ui/shell/* 后，本文件只保留「物理导出探针 re-export +
// bootShell 域装配编排 + 页面自动装配 IIFE」；各域实现唯一一份地住在 shell/* 模块
// （§3.2 pin 已随迁改指实际模块；宿主基座/模板装配/共享防抖在 shell/context.js）。
import * as store from "../core/repository.js";
import { bootAlign, syncBrowserSnapshot } from "../core/align.js";
// v0.6.0 §4.2：迁移提示常量（gh-proxy 纯函数域）；DOM 面板工厂由 backup 域装配。
import * as ghProxy from "../core/gh-proxy.js";
// R6-PR2~PR5：shell/* 共享上下文 / 宿主基座 / 各域工厂（依赖单向，§1.3 grep 门禁固化：
// shell/* 只 import context 与 core/*，模块间禁止互 import；共享态经 shellCtx 注入）。
import {
  createShellContext,
  extendShellContext,
  createHostBase,
  loadRenderers,
  mountSideTemplate,
  SEARCH_DEBOUNCE_MS,
  createSearchDebouncer,
} from "./shell/context.js";
import { createTreeOps } from "./shell/tree.js";
import { createLocate } from "./shell/locate.js";
import { createDragController } from "./shell/drag.js";
import { createActions } from "./shell/actions.js";
import { bindStoreEvents } from "./shell/events.js";
import { createPanels, themeOf, applyTheme } from "./shell/panels.js";
import { createBackup, registerBackup } from "./shell/backup.js";
import { createPip } from "./shell/pip.js";
import { bindWidthBuckets, bindWindowResize } from "./shell/windows.js";
import { GUIDE_HTML } from "./shell/guide.js";

// 物理导出探针：bdd.steps:1598/1603 读 shell.themeOf/applyTheme（唯一实现在 panels.js）；
// bdd.steps:7692/7708 读 shell.createSearchDebouncer/SEARCH_DEBOUNCE_MS（唯一实现在
// context.js）。re-export 保探针零改动。
export { themeOf, applyTheme };
export { SEARCH_DEBOUNCE_MS, createSearchDebouncer } from "./shell/context.js";

export async function bootShell(root) {
  const initial = await store.loadAll();
  const m = {
    windows: initial.windows,
    groups: initial.groups,
    tabs: initial.tabs,
    trash: initial.trash,
    settings: initial.settings,
  };
  // R6-PR5：宿主基座（视图态 let / mainHost/pipState / toast/say / 标题与版本页脚 /
  // dropzone / 浏览器 API 包装）下沉 context.js createHostBase，注册表一次成型；
  // 渲染器仍走动态 import（C11 历史设计，风险 4 保持现状），渲染函数与 GUIDE_HTML 回登记。
  applyTheme(document, themeOf(initial.settings));
  const body = root.querySelector("#spBody");
  const shellCtx = createShellContext(createHostBase(root, body, m, initial.settings));
  extendShellContext(shellCtx, { ...(await loadRenderers()), GUIDE_HTML });
  // A3（2026-11-29 复核 P1）：仓储写入失败必须可见——失败批次已回写 pending 可重试，
  // 但 UI 不能沉默。每个壳只注册一次，避免重复提示。
  if (typeof store.onWriteError === "function" && !globalThis.__thWriteErrorBound) {
    globalThis.__thWriteErrorBound = true;
    store.onWriteError(() => shellCtx.say("保存失败：改动尚未写入本地存储，请重试"));
  }
  // 视图派生域（tree.js）：A4~A10 + 顶层 deriveOpenState/queryOpenTabs，产物整体回登记。
  const treeOps = createTreeOps(shellCtx);
  const { applyOpenState, render, queryOpenTabs, reloadModelFromStore } = treeOps;
  extendShellContext(shellCtx, treeOps);
  // 定位域（locate.js）：E6 三函数（主宿主调用点在 runToolAction / renderView）。
  extendShellContext(shellCtx, createLocate(shellCtx));
  await applyOpenState();

  // M1-1 启动归类（FR-024/027）：把浏览器已打开标签对齐到「当前浏览器窗口」（多退少补）。
  // F2：有 windows API 时先做「真实窗口 ↔ 模型窗口」配对；P2：顺序对齐与落盘的唯一写者
  // 是 service worker，UI 只重读结果；降级路径（无 runtime 通道）由 UI 同步且不落盘。
  // 注意 m 一律经 shellCtx.m 活读：reloadModelFromStore 会整体换绑注册表内的模型。
  try {
    const realWindows = await shellCtx.queryRealWindows();
    const snap = () => JSON.stringify([shellCtx.m.windows, shellCtx.m.groups, shellCtx.m.tabs]);
    const before = snap();
    const sw = realWindows ? await shellCtx.requestSwResync() : null;
    if (sw) {
      await reloadModelFromStore();
    } else if (realWindows) {
      // 降级：就地同步（不落盘），只保证本次渲染能看到浏览器现状
      const openTabs = await queryOpenTabs();
      const snapshot = {
        windows: realWindows,
        tabs: openTabs.length ? openTabs : realWindows.flatMap((w) => w.tabs || []),
      };
      const result = syncBrowserSnapshot(shellCtx.m, snapshot);
      if (result.invariant.dirty.length && !result.invariant.repaired) {
        console.warn("[TabHarbor] 启动同步后仍有脏节点", result.invariant.dirty);
      }
    } else {
      const openTabs = await queryOpenTabs();
      if (openTabs.length) bootAlign(shellCtx.m, openTabs);
    }
    if (snap() !== before) {
      await applyOpenState();
    }
  } catch {
    // 无浏览器 API（测试环境）时跳过归类
  }
  await render();

  // ---- 域装配（PR-5：面板 → 备份 → PiP → 动作 → 拖拽）。各工厂创建期只解构稳定键、
  // 跨域产物一律惰性转发（调用时刻活读注册表），登记先后不影响行为——见 context.js 头注。----
  const panels = createPanels(shellCtx);
  extendShellContext(shellCtx, panels);
  const {
    openEditModal,
    openNewModal,
    openLinkModal,
    syncSettingRows,
    saveSettingsPatch,
    syncOpenOnlyButtons,
    syncOpenModeButtons,
    refreshKeyTables,
    syncQuickbarToggles,
    runToolAction,
  } = panels;
  const backup = createBackup(shellCtx);
  registerBackup(shellCtx, backup);
  const { syncBackupFields, refreshGhProxyState, bindBackupControls } = backup;
  // PiP 宿主域：pipBtn 生命周期 + 骨架克隆 + 第二控制器（PiP 侧 click/drag 为 PR-1 统一委托的调用侧装配）。
  const pipOps = createPip(shellCtx);
  extendShellContext(shellCtx, {
    fillStaticPanels: pipOps.fillStaticPanels,
    createShellController: pipOps.createShellController,
  });
  // 动作域（B3~B10）：先登记模态入口，再整体登记产物（含 addTabToContainer，panels 惰性转发依赖）。
  extendShellContext(shellCtx, { openEditModal, openNewModal, openLinkModal });
  const actions = createActions(shellCtx);
  extendShellContext(shellCtx, actions);
  const { dispatchPanelAction, bindLeafClickDelegation } = actions;
  // pin 锚点约定：主宿主接线以裸标识符 mainHost 表达（bdd.steps 主/PiP 委托 pin 逐字匹配）。
  const { mainHost } = shellCtx;
  bindLeafClickDelegation(mainHost);
  // 拖拽域（D1~D5）：产物回登记（PiP 经 deps.bindTreeDrag 复用同一实现，PR-1）；主宿主绑定。
  const { bindTreeDrag, maybeHoverExpand, clearHoverExpand } = createDragController(shellCtx);
  extendShellContext(shellCtx, { bindTreeDrag, maybeHoverExpand, clearHoverExpand });
  bindTreeDrag(body, mainHost, {
    onDragOverHit: maybeHoverExpand,
    onDragReset: clearHoverExpand,
    onDragLeave: (e) => {
      if (!body.contains(e.relatedTarget)) clearHoverExpand(); // 拖出拖拽区即取消悬停展开
    },
  });
  // 主宿主剩余接线：备份域绑定入口（回收站接线已由 panels 域自绑）+ 宽度桶/窗口缩放。
  bindBackupControls(mainHost);
  bindWidthBuckets(root.querySelector("#side"));
  bindWindowResize(root);
  // 事件域（events.js）：标签事件 / storage.onChanged 80ms 合并增量刷新 / 主宿主 keydown
  // 依赖的运行时引用登记后，单次 bindStoreEvents 完成全部接线。
  extendShellContext(shellCtx, {
    runToolAction,
    saveSettingsPatch,
    syncSettingRows,
    syncBackupFields,
    refreshKeyTables,
    syncOpenOnlyButtons,
    syncOpenModeButtons,
    refreshGhProxyState,
    treeOps,
  });
  bindStoreEvents(shellCtx);
  // O12：启动收尾同步两枚快捷栏开关的真实状态——设置已持久化时按钮必须显示为「开」。
  syncQuickbarToggles();
  // 2026-12-05 v0.5.1（P2）：宿主就绪后读取一次性迁移标记并 toast。标记由 repository.readAll
  // 检测迁移时写入 storage.local；takeMigrationNotice 读到即清除。迁移结果走正规 saveSettings
  // 写回（必须经 store 写，不能直接 set 绕过 cache/pending）。
  if (await store.takeMigrationNotice()) {
    await store.saveSettings({ ghProxy: { ...shellCtx.settings.ghProxy, modeMigrated: true } });
    shellCtx.toast(ghProxy.GH_MIGRATION_TOAST);
  }
  return m;
}

// TH2-E2E-001：真实浏览器页面装载本模块时自动启动（此前仅 BDD 直接调用 bootShell，
// 真实页面从未启动——Playwright 冒烟发现）。Node/BDD 导入环境无 document，守卫跳过；
// #side 模板装配在 context.js mountSideTemplate（R1 三宿主去重 + C11 静态导入）。
if (typeof document !== "undefined" && document.querySelector("#side")) {
  mountSideTemplate(document).then(() => void bootShell(document));
}
