// TH2 service worker（FR-013/014/015/016）——点击图标按打开模式分支；右键图标开侧边栏；安装默认值；快捷键命令广播
import { DEFAULT_SETTINGS, loadAll, saveSettings, saveModel } from "../core/store.js";
import { registerAutoBackup, runAutoBackup } from "../core/import-export.js";
import { syncBrowserSnapshot } from "../core/align.js";
import { alignLeafOrder, clearAutoInserted } from "../core/order.js";
import { fetchNeteasePlaylistDetail } from "../core/music-provider/netease.js";
// 2026-12-04 GitHub 加速集成：DNR 规则由 service worker 统一写（配置变更/启动/安装各同步一次）。
import { syncProxyRules } from "../core/gh-proxy-dnr.js";
// 2026-12-05 复核（P1-1/P2-2）：signature 用生效通道数做跳过判定，lastError 作为结果字段不参与。
import { activeChannelsOf } from "../core/gh-proxy.js";

// U3 / Q3（2026-11-24 UI 审计）：点击图标/快捷键开窗时——
// 先找已存在的 window/window.html 实例；命中则聚焦该窗口与其内工具标签，不重复弹窗；
// 找不到才新建。工具页 URL 用 chrome.runtime.getURL 解析，兼容完整 URL 与相对路径两种存储形态。
const TOOL_PAGE = "window/window.html";

function toolPageMatches(url) {
  const s = String(url || "");
  return s === TOOL_PAGE || s.endsWith("/" + TOOL_PAGE);
}

// 独立窗口宽度记忆（2026-11-25）：默认 380，允许 300–720，越界 clamp。
export function normalizeStandaloneWidth(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 380;
  return Math.max(300, Math.min(720, Math.round(n)));
}

async function openWindow(chromeApi = chrome) {
  const saved = await loadAll(chromeApi).catch(() => ({}));
  const width = normalizeStandaloneWidth(saved.lastBounds?.standaloneWidth);
  try {
    const wins =
      typeof chromeApi.windows?.getAll === "function"
        ? await chromeApi.windows.getAll({ populate: true })
        : [];
    for (const w of wins || []) {
      const toolTab = (w.tabs || []).find((t) => toolPageMatches(t && t.url));
      if (toolTab && w.id != null) {
        // 已弹出实例：聚焦窗口 + 激活工具标签，并按保存宽度更新一次（popup 类型若被浏览器限制则忽略）。
        await chromeApi.windows.update(w.id, { focused: true });
        await chromeApi.windows.update(w.id, { width }).catch(() => {});
        if (toolTab.id != null && typeof chromeApi.tabs?.update === "function") {
          await chromeApi.tabs.update(toolTab.id, { active: true });
        }
        return { focused: true, windowId: w.id };
      }
    }
  } catch {
    // 查询失败按未命中处理，走新建（保持旧行为兜底）
  }
  return chromeApi.windows.create({
    url: TOOL_PAGE,
    type: "popup",
    width,
    height: 720,
    focused: true,
  });
}

// 导出初始化函数：MV3 每次唤醒顶层执行一次；BDD mock 下按 chrome 实例幂等注册（FR-013~016）
const registered = new WeakSet();

async function syncAutoBackupAlarm(chromeApi) {
  const { settings } = await loadAll(chromeApi);
  await registerAutoBackup(chromeApi, settings || DEFAULT_SETTINGS);
}

// 2026-12-04 GitHub 加速：把 settings.ghProxy 同步成 DNR 动态规则。
// - 配置未变时跳过（signature 比对），避免任意设置变更都重写规则；
// - 失败不抛异常：规则写不进去只影响加速本身，不影响标签同步与备份。
let lastProxySignature = "";
// 2026-12-05 复核（P1-1 单一写者）：lastError 是「写入结果」而非输入，不进 signature，
// 否则失败写入后 signature 反复变化、跳过失效。签名只取影响规则内容的字段。
function proxySignatureOf(cfg, extensionId) {
  const { lastError, ...input } = cfg || {};
  return JSON.stringify(input) + "|" + extensionId;
}
// 2026-12-05 复核（P1-1）：force=true 用于 UI 经消息通道请求的即时同步——
// 即便 signature 命中也重新执行，保证返回真实 applied/error 给 UI 生成 toast。
async function syncProxyRulesFromSettings(chromeApi, { force = false } = {}) {
  const { settings } = await loadAll(chromeApi).catch(() => ({ settings: null }));
  const cfg = settings && settings.ghProxy;
  if (!cfg) return { ok: true, skipped: true, applied: 0 };
  const extensionId = (chromeApi.runtime && chromeApi.runtime.id) || "";
  const signature = proxySignatureOf(cfg, extensionId);
  if (!force && signature === lastProxySignature)
    return { ok: true, skipped: true, applied: activeChannelsOf(cfg).length };
  const result = await syncProxyRules(cfg, chromeApi, { extensionId });
  if (result.ok) {
    lastProxySignature = signature;
    // 2026-12-05 v0.5.1（P1）：成功同步后清空历史 lastError，避免旧错误长期挂在设置里
    // （失败回写的 lastError 在下次成功时须自愈）。signature 已排除 lastError，
    // 故此写回触发的 onChanged 会因签名命中而跳过，不会死循环。
    if (cfg.lastError) {
      await saveSettings({ ghProxy: { ...cfg, lastError: "" } }, chromeApi);
    }
  }
  return result;
}

async function saveBackupSettings(chromeApi, patch) {
  const next = await saveSettings(patch, chromeApi);
  await registerAutoBackup(chromeApi, next);
  return next;
}

export function initServiceWorker(chromeApi = globalThis.chrome) {
  if (registered.has(chromeApi)) return;
  registered.add(chromeApi);

  // FR-013：点击图标行为由设置 openMode 决定（Q-A 裁决：以 v16 为准）
  chromeApi.action.onClicked.addListener(async (tab) => {
    const { settings } = await loadAll(chromeApi);
    if (settings.openMode === "window") {
      await openWindow(chromeApi);
    } else {
      await chromeApi.sidePanel.open({ windowId: tab.windowId });
    }
  });

  // FR-014：右键工具栏图标固定打开侧边栏
  chromeApi.contextMenus.removeAll(() => {
    chromeApi.contextMenus.create({ id: "open-side", title: "打开侧边栏", contexts: ["action"] });
  });
  chromeApi.contextMenus.onClicked.addListener(async (info, tab) => {
    if (info.menuItemId === "open-side") {
      await chromeApi.sidePanel.open({ windowId: tab.windowId });
    }
  });

  // FR-015：全新安装写入默认设置（不覆盖已有配置）；升级后也恢复备份计划。
  chromeApi.runtime.onInstalled.addListener(async () => {
    const got = await chromeApi.storage.local.get(["settings"]);
    if (!got.settings) {
      await chromeApi.storage.local.set({ settings: { ...DEFAULT_SETTINGS } });
    }
    await syncAutoBackupAlarm(chromeApi);
    // 升级/安装后按当前配置重建一次加速规则（动态规则本身跨重启保留，这里只做自愈）。
    lastProxySignature = "";
    await syncProxyRulesFromSettings(chromeApi);
  });
  chromeApi.runtime.onStartup?.addListener(() => {
    void syncAutoBackupAlarm(chromeApi);
    void syncProxyRulesFromSettings(chromeApi);
  });
  chromeApi.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.settings) {
      void syncAutoBackupAlarm(chromeApi);
      void syncProxyRulesFromSettings(chromeApi);
    }
  });
  // 2026-12-05 复核（P3-2）：用户在 chrome://extensions 手动撤销/追加 host 权限后，
  // 徽标此前不会刷新（直到重开面板）。监听权限变更，强制重建规则并广播给 UI 重算徽标。
  const onProxyPermissionChanged = () => {
    void (async () => {
      await syncProxyRulesFromSettings(chromeApi, { force: true });
      try {
        await chromeApi.storage.local.set({ ghProxyPermTick: Date.now() });
      } catch {
        /* 广播失败不影响规则本身 */
      }
    })();
  };
  chromeApi.permissions?.onAdded?.addListener?.(onProxyPermissionChanged);
  chromeApi.permissions?.onRemoved?.addListener?.(onProxyPermissionChanged);
  void syncAutoBackupAlarm(chromeApi);
  void syncProxyRulesFromSettings(chromeApi);

  // 2026-11-25 备份重构：无人值守定时备份恢复可用——加密密码由 Token 对应的 GitHub login
  // 在 alarm 触发时实时派生，不读取、不持久化任何 ghBackupPassword（密码不落盘红线保持）。
  // 仅请求已授权的 api.github.com；Token 缺失时不发网络请求并写入可读结果。
  chromeApi.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name !== "auto-backup") return;
    const all = await loadAll(chromeApi);
    const settings = all.settings || {};
    if (settings.backupTarget !== "github" || !settings.ghToken) {
      await chromeApi.storage.local.set({
        backupLastResult: {
          ok: false,
          message: "定时备份未配置 GitHub Token，已跳过",
          at: new Date().toISOString(),
        },
      });
      return;
    }
    const model = {
      windows: all.windows,
      groups: all.groups,
      tabs: all.tabs,
      trash: all.trash,
      settings,
    };
    try {
      const result = await runAutoBackup(chromeApi, model, settings);
      await chromeApi.storage.local.set({
        backupLastResult: {
          ok: true,
          message: `加密快照已定时备份到私有 Gist：${result.gistId}`,
          at: new Date().toISOString(),
        },
      });
    } catch (error) {
      // 不记录 settings/token/login/密码；只写有界、去凭证的结果供 UI 展示。
      await chromeApi.storage.local.set({
        backupLastResult: {
          ok: false,
          message: String(error?.message || "定时备份失败").slice(0, 180),
          at: new Date().toISOString(),
        },
      });
    }
  });

  // FR-016：快捷键命令 → 存储广播，两页面订阅 cmd 键响应
  chromeApi.commands.onCommand.addListener(async (name) => {
    // U3 / Q3（2026-11-24 UI 审计）：open-window 命令此前只广播、无实际开窗处理。
    // 这里直接执行「聚焦已有 / 不存在才新建」，与点击图标语义一致。
    if (name === "open-window") await openWindow(chromeApi);
    await chromeApi.storage.local.set({ cmd: { name, ts: Date.now() } });
  });

  // P0（m11790）：浏览器标签/窗口动态变动 → 后台快照同步模型不变式。
  // 在 service worker（而非 UI）做，避免定时器重渲染与拖拽/折叠交互竞态；
  // 结果写入 storage，UI 通过 storage.onChanged 订阅刷新。
  let syncTimer = 0;
  // P2（2026-12-04 复核）：顺序对齐 + 落盘的**唯一写者**就是这里。
  // UI（启动同步 / 手动刷新）不再自己算顺序再写盘——两边各持一份副本、后写者覆盖先写者，
  // 表现为「刚整理好又跳回去」。UI 改成「请求同步 → 重读存储 → 重渲染」。
  const runResync = async () => {
    const ws = await chromeApi.windows.getAll({ populate: true });
    const realWindows = (ws || [])
      .filter((w) => w && w.id != null && Array.isArray(w.tabs))
      .map((w) => ({
        id: w.id,
        focused: !!w.focused,
        tabs: w.tabs.map((t) => ({
          id: t.id,
          url: t.url,
          pendingUrl: t.pendingUrl,
          index: t.index,
          active: !!t.active,
          openerTabId: t.openerTabId,
          title: t.title || t.url || t.pendingUrl || "",
        })),
      }));
    // L2（2026-11-24 UI 审计）：旧实现在无真实窗口时早退，导致浏览器标签全关后
    // 模型的失效 open/tabId 永远不清。改为空窗口列表也照常跑反向校验
    // （pairWindows 对空列表安全返回；syncBrowserSnapshot 的反向校验仍执行），
    // 仅当模型确有变更时才落盘，避免空转写盘。
    const allTabs = await chromeApi.tabs.query({});
    const tabs = (allTabs || []).map((t) => ({
      id: t.id,
      url: t.url,
      pendingUrl: t.pendingUrl,
      index: t.index,
      active: !!t.active,
      windowId: t.windowId,
      openerTabId: t.openerTabId,
      title: t.title || t.url || t.pendingUrl || "",
    }));
    const { windows, groups, tabs: modelTabs, trash, settings } = await loadAll(chromeApi);
    const model = {
      version: 1,
      windows: windows || [],
      groups: groups || [],
      tabs: modelTabs || [],
      trash: trash || [],
      settings: settings || {},
    };
    const result = syncBrowserSnapshot(model, { windows: realWindows, tabs });
    // P0-1（2026-12-04）：浏览器侧移动/挂靠/分离后按 index 对齐模型顺序 + 邻近分组吸附。
    // 放在 SW 做，UI 关闭时顺序也能落盘；UI 通过 storage.onChanged 拿到新顺序。
    const order = alignLeafOrder(model, tabs);
    // 补入标记只服务本轮吸附判定，落盘前清干净（内部字段不入库）
    clearAutoInserted(model);
    // P0-2（2026-11-23）：只要模型发生任何变更就落盘（新增标签/改挂父节点/
    // 校正 open 都可能不体现在 repaired/created 上），否则 UI 不刷新、要重开才见。
    const changed = result.changed || result.invariant.repaired || result.created || order.changed;
    if (changed) {
      await saveModel(model, chromeApi);
    }
    return { changed, absorbed: order.absorbed, reordered: order.reordered };
  };
  const resyncFromBrowser = () => {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      // 动态同步失败不影响浏览器；下次事件会重试
      void runResync().catch(() => {});
    }, 300);
  };
  // P0-2（2026-11-23）：补齐全部标签/窗口变动事件——
  // onRemoved 让关闭标签后模型 open 反向校正落盘；onUpdated 让标题/URL 变更回写模型。
  for (const evt of [
    "onCreated",
    "onAttached",
    "onDetached",
    "onMoved",
    "onRemoved",
    "onUpdated",
  ]) {
    chromeApi.tabs?.[evt]?.addListener?.(resyncFromBrowser);
  }
  chromeApi.windows?.onCreated?.addListener?.(resyncFromBrowser);
  chromeApi.windows?.onRemoved?.addListener?.(resyncFromBrowser);
  // D13a：面板激活/聚焦时由 UI 请求的一次性快照兜底（事件漏发/SW 未唤醒时使用）。
  chromeApi.runtime?.onMessage?.addListener?.((msg, sender, sendResponse) => {
    if (msg?.type === "tabharbor:resync") {
      // reply:true → 同步执行并把结果回给调用方（UI 手动刷新/启动要等结果再重读存储）；
      // 否则走 300ms 去抖的被动路径（旧行为，兼容既有调用点）。
      if (msg.reply === true) {
        void runResync()
          .then((r) => sendResponse?.({ ok: true, changed: !!r.changed }))
          .catch((e) => sendResponse?.({ ok: false, message: (e && e.message) || "同步失败" }));
        return true; // 保持消息通道，等异步 sendResponse
      }
      resyncFromBrowser();
    }
    // 2026-11-28 复核 G2：focus-panel 在面板未打开的上下文（独立窗口/主页等）按 ← 时，
    // 通过消息桥调起侧边栏：SW 侧执行 sidePanel.open（keydown 属用户手势，满足调用前提）。
    // 2026-11-28 二次复核 P2-4：失败不再静默——回传可读提示，UI 侧 toast 告知手动入口。
    if (msg?.type === "tabharbor:open-side-panel") {
      void (async () => {
        try {
          const winId = sender?.tab?.windowId;
          if (winId != null) {
            await chromeApi.sidePanel.open({ windowId: winId });
          } else if (typeof chromeApi.windows?.getLastFocused === "function") {
            const w = await chromeApi.windows.getLastFocused();
            if (w?.id != null) await chromeApi.sidePanel.open({ windowId: w.id });
          }
          sendResponse?.({ ok: true });
        } catch {
          sendResponse?.({
            ok: false,
            message: "未能自动打开侧边栏，请点击浏览器工具栏的 TabHarbor 图标打开",
          });
        }
      })();
      return true; // 异步 sendResponse
    }
    // TH-PLAN-2026-12-02-02 P0-5：网易云歌单元数据拉取。
    // 接口无 CORS 头 → 只能在 SW（宿主权限授予后）调用；页面侧先经 permissions.contains/request。
    if (msg?.type === "netease-playlist-detail") {
      void (async () => {
        try {
          const granted = await chromeApi.permissions?.contains?.({
            origins: ["https://music.163.com/*"],
          });
          if (!granted) {
            sendResponse?.({ ok: false, code: "NEED_PERMISSION" });
            return;
          }
          const payload = await fetchNeteasePlaylistDetail(msg.id);
          sendResponse?.({ ok: true, payload });
        } catch (e) {
          sendResponse?.({ ok: false, message: (e && e.message) || "网易云列表获取失败" });
        }
      })();
      return true; // 异步 sendResponse
    }
    // 2026-12-05 复核（P1-1 单一写者）：UI 只落库，规则统一由本 SW 写。
    // UI 需要即时反馈时用本消息让 SW 同步执行并回传 {applied, error}，
    // sendMessage 的 Promise 等到 SW 返回，toast 时序与原来一致。
    if (msg?.type === "ghProxy:sync") {
      void (async () => {
        try {
          const r = await syncProxyRulesFromSettings(chromeApi, { force: true });
          sendResponse?.({
            ok: r.ok !== false,
            applied: Number.isFinite(r.applied) ? r.applied : 0,
            error: r.error || null,
          });
        } catch (e) {
          sendResponse?.({
            ok: false,
            applied: 0,
            error: (e && e.message) || "规则同步失败",
          });
        }
      })();
      return true; // 异步 sendResponse
    }
  });
}

if (globalThis.chrome?.runtime?.id) initServiceWorker(globalThis.chrome);
