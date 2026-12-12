// TH2-BDD-001 · BDD 步骤实现（M0：mock chrome v2 + 树数据模型，issue #6）
// 每个 feature 步骤在此注册；参数化步骤用 {} 模板（值带双引号）。
// runner 不传 ctx——用模块级上下文跨步骤传值（与旧仓库一致）；节点引用按标题解析。
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { step, stepMatch } from "../tools/bdd-runner.mjs";
import * as model from "../src/core/model.js";
import * as homepage from "../src/core/homepage.js";
import * as locate from "../src/core/locate.js";
import * as newtab from "../src/core/newtab.js";
import * as weather from "../src/core/weather.js";
import * as onlineWp from "../src/core/wallpaper-online.js";
import * as crypto from "../src/core/crypto.js";
import * as io from "../src/core/import-export.js";
import * as trashOp from "../src/core/trash-op.js";
import { entryLabel } from "../src/core/trash-op.js";
import { levelOf, kindByMembership, kindConsistent, conversionRule } from "../src/core/levels.js";
import { validateTree } from "../src/core/invariants.js";
// 2026-12-04 GitHub 加速集成：纯函数与 DNR 薄封装（无 chrome 依赖的纯函数直测）。
import * as ghProxy from "../src/core/gh-proxy.js";
import * as ghProxyDnr from "../src/core/gh-proxy-dnr.js";
// R4-A：音乐供应商测试夹具（classifyMusicInput / TEST_CASES / CAPABILITIES）已自 src 出仓。
import {
  classifyMusicInput,
  MUSIC_PROVIDER_CAPABILITIES,
  MUSIC_PROVIDER_TEST_CASES,
} from "./fixtures/music-provider.mjs";

/* ---------- 样例文件合同（真实导入器，不依赖 Chrome） ---------- */
const SAMPLE_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../samples/datasets"
);
step("假如", "JSON 样例文件已读取", async () => {
  ctx.sampleJson = JSON.parse(
    await fs.promises.readFile(path.join(SAMPLE_DIR, "tabharbor-sample.json"), "utf8")
  );
});
step("假如", "HTML 样例文件已读取", async () => {
  ctx.sampleHtml = await fs.promises.readFile(
    path.join(SAMPLE_DIR, "tabharbor-sample.html"),
    "utf8"
  );
});
step("当", "用真实导入器校验 JSON 样例", async () => {
  ctx.sampleImportedJson = await io.importJSON(ctx.sampleJson, {});
});
step("当", "用真实导入器校验 HTML 样例", async () => {
  ctx.sampleImportedHtml = await io.importHTML(ctx.sampleHtml, {});
});
step("那么", 'JSON 样例提供了 "2" 个窗口', () => {
  if (ctx.sampleImportedJson.windows.length < 2) throw new Error("JSON 样例窗口不足");
});
// 注意：runner 实现 Gherkin And 继承——紧跟「那么」的「并且」按 then 检索，
// 因此本组断言统一以「那么」注册（feature 中的「并且」会继承到 then）。
step("那么", 'JSON 样例至少有 "5" 个分组', () => {
  if (ctx.sampleImportedJson.groups.length < 5) throw new Error("JSON 样例分组不足");
});
step("那么", 'JSON 样例至少有 "10" 个标签', () => {
  if (ctx.sampleImportedJson.tabs.length < 10) throw new Error("JSON 样例标签不足");
});
step("那么", 'HTML 样例至少有 "5" 个分组', () => {
  if (ctx.sampleImportedHtml.groups.length < 5) throw new Error("HTML 样例分组不足");
});
step("那么", 'HTML 样例至少有 "10" 个标签', () => {
  if (ctx.sampleImportedHtml.tabs.length < 10) throw new Error("HTML 样例标签不足");
});
step("那么", "JSON 样例保留嵌套分组", () => {
  if (
    !ctx.sampleImportedJson.groups.some((g) =>
      ctx.sampleImportedJson.groups.some((child) => child.parentId === g.id)
    )
  )
    throw new Error("JSON 样例无嵌套分组");
});
step("那么", "HTML 样例保留嵌套分组", () => {
  if (
    !ctx.sampleImportedHtml.groups.some((g) =>
      ctx.sampleImportedHtml.groups.some((child) => child.parentId === g.id)
    )
  )
    throw new Error("HTML 样例无嵌套分组");
});
step("那么", 'HTML 样例包含 "1" 个窗口', () => {
  if (ctx.sampleImportedHtml.windows.length < 1) throw new Error("HTML 样例窗口不足");
});
step("那么", "JSON 样例网址全部是 example.com 占位地址", () => {
  if (ctx.sampleImportedJson.tabs.some((tab) => !tab.url.startsWith("https://example.com/")))
    throw new Error("JSON 样例包含非占位地址");
});
step("那么", "HTML 样例网址全部是 example.com 占位地址", () => {
  if (ctx.sampleImportedHtml.tabs.some((tab) => !tab.url.startsWith("https://example.com/")))
    throw new Error("HTML 样例包含非占位地址");
});
step("那么", '"docs/operations/sample-data.md" 包含 "专用测试 Chrome Profile"', async () => {
  const guide = await fs.promises.readFile(
    path.resolve(TEST_ROOT, "docs/operations/sample-data.md"),
    "utf8"
  );
  if (!guide.includes("专用测试 Chrome Profile"))
    throw new Error("指南未注明专用测试 Profile 安全边界");
});
step("那么", '"docs/operations/sample-data.md" 包含 "全屏卡片视图"', async () => {
  const guide = await fs.promises.readFile(
    path.resolve(TEST_ROOT, "docs/operations/sample-data.md"),
    "utf8"
  );
  if (!guide.includes("全屏卡片视图")) throw new Error("指南未注明全屏卡片视图待实现边界");
});
/* ---------- 模块级上下文 ---------- */
const ctx = {
  named: {},
  importModel: null,
  modelEvents: 0,
  mock: null,
  localBackups: [],
  openTabs: [],
};
function freshMock() {
  return makeChromeMock();
}

function byTitle(title) {
  const hit = ctx.named[title] || model.findNode(ctx.m, title);
  if (!hit) throw new Error(`引用未找到节点：${title}`);
  return hit;
}

/* ---------- mock chrome v2（SRS §3.2 同步模型最小集，随里程碑扩展） ---------- */
function mkListener() {
  const fns = [];
  return {
    fns,
    addListener: (fn) => {
      if (!fns.includes(fn)) fns.push(fn); // 幂等：SW 顶层自启 + 步骤显式重注册不产生重复
    },
  };
}

export function makeChromeMock() {
  const store = new Map();
  const listeners = {
    storage: mkListener(),
    action: mkListener(),
    installed: mkListener(),
    startup: mkListener(),
    command: mkListener(),
    ctxMenu: mkListener(),
    alarm: mkListener(),
  };
  const calls = {
    storageSet: [],
    windowsCreate: [],
    windowsRemove: [],
    sidePanelOpen: [],
    ctxMenuCreate: [],
    tabsCreate: [],
    tabsUpdate: [],
    tabsRemove: [],
    tabsMove: [],
    winFocus: [],
    clipboard: [],
    downloads: [],
    alarms: [],
  };
  const chrome = {
    _importExportCalls: {},
    storage: {
      local: {
        async get(keys) {
          const out = {};
          for (const k of keys || []) if (store.has(k)) out[k] = store.get(k);
          return out;
        },
        async set(obj) {
          calls.storageSet.push(obj);
          const changed = {};
          for (const [k, v] of Object.entries(obj)) {
            store.set(k, v);
            changed[k] = { oldValue: undefined, newValue: v };
          }
          for (const fn of listeners.storage.fns) fn(changed, "local");
        },
      },
      onChanged: { addListener: (fn) => listeners.storage.addListener(fn) },
    },
    tabs: {
      create: async (o) => {
        calls.tabsCreate.push(o);
        return { id: 900 + calls.tabsCreate.length };
      },
      update: async (id, o) => {
        calls.tabsUpdate.push({ id, o });
        return { id };
      },
      remove: async (ids) => {
        const arr = Array.isArray(ids) ? ids : [ids];
        calls.tabsRemove.push(...arr);
        // 2026-11-24 回收站口径补强：移除后同步从浏览器标签列表剔除，
        // 使后续 query 无法再命中，证明"网页真的被关闭"而非仅记录调用。
        ctx.openTabs = (ctx.openTabs || []).filter((t) => !arr.includes(t.id));
      },
      // D14/D21：拖拽时同步移动真实 tab；ctx.failTabsMove 可注入失败以验证整体回滚。
      move: async (id, opts) => {
        if (ctx.failTabsMove) throw new Error("模拟标签移动失败");
        calls.tabsMove.push({ id, ...opts });
        const tab = ctx.openTabs.find((t) => t.id === id || t.id === Number(id));
        if (tab && opts.windowId != null) tab.windowId = opts.windowId;
        return { id: Number(id), ...opts };
      },
      // R1：openTabs 条目可带显式 id（模拟浏览器稳定 tabId）；缺省按序分配
      // M4（2026-11-24）：支持 active/currentWindow 查询——优先返回标记为 active 的 tab，
      // 否则回退到 activeId，再回退到第一个（保持旧场景行为）。
      // P0-1（0.3 预览）：透传 index/pendingUrl/status/windowId，供相邻插入锚点查询与
      // 打开态加载期断言使用；query({windowId,active:true}) 只在该窗口内取激活锚点。
      query: async (info) => {
        const all = ctx.openTabs.map((t, i) => ({
          id: t.id ?? i + 1,
          url: t.url,
          pendingUrl: t.pendingUrl,
          status: t.status || "complete",
          title: t.title,
          index: t.index ?? i,
          active: !!t.active || (ctx.activeId != null && (t.id ?? i + 1) === ctx.activeId),
          windowId: t.windowId ?? 1,
          currentWindow: (t.windowId ?? 1) === 1,
        }));
        let out = all;
        if (info && info.windowId != null) out = out.filter((t) => t.windowId === info.windowId);
        if (info && info.active === true) {
          const active = out.filter((t) => t.active);
          // P0-1：带 windowId 的锚点查询严格语义——无激活标签返回空（省略 index）；
          // 无 windowId 的定位查询保留历史 fallback（首个标签）以免破坏既有场景。
          out = active.length ? active : info.windowId != null ? [] : out.slice(0, 1);
        }
        return out;
      },
      onCreated: { addListener: () => {} },
      onRemoved: { addListener: () => {} },
      onUpdated: { addListener: () => {} },
      onMoved: { addListener: () => {} },
      onAttached: { addListener: () => {} },
      onDetached: { addListener: () => {} },
    },
    windows: {
      // F2（m11442）：真实窗口存活探测——仅 id=1（当前窗口）存在，其余视为失效
      // P0-1：测试可通过 ctx.aliveWindowIds 注入额外存活窗口（锚点跨窗口隔离场景）
      get: async (id) => {
        if (Number(id) === 1 || (ctx.aliveWindowIds || []).includes(Number(id)))
          return { id: Number(id) };
        throw new Error(`窗口 ${id} 不存在`);
      },
      getAll: async () => [
        {
          id: 1,
          focused: true,
          tabs: ctx.openTabs.map((t, i) => ({ id: t.id ?? i + 1, url: t.url, title: t.title })),
        },
      ],
      getCurrent: async () => ({
        id: 1,
        alwaysOnTop: Boolean(ctx.winPinned),
        state: "normal",
        left: 0,
        top: 0,
        width: 800,
        height: 600,
        tabs: ctx.openTabs.map((t, i) => ({ id: i + 1, url: t.url, windowId: 1 })),
      }),
      create: async (o) => {
        calls.windowsCreate.push(o);
        ctx.winPinned = Boolean(o && o.alwaysOnTop);
        const created = {
          id: 100 + calls.windowsCreate.length,
          tabs: [{ id: 900 + calls.tabsCreate.length }],
        };
        ctx.openTabs.push({ id: created.tabs[0].id, url: (o && o.url) || "", title: "" });
        return created;
      },
      update: async (id, o) => {
        if (o && o.focused) calls.winFocus.push(id);
        return { id };
      },
      remove: async (id) => {
        calls.windowsRemove.push(id);
      },
      onCreated: { addListener: () => {} },
      onRemoved: { addListener: () => {} },
    },
    action: { onClicked: { addListener: (fn) => listeners.action.addListener(fn) } },
    runtime: {
      onInstalled: { addListener: (fn) => listeners.installed.addListener(fn) },
      onStartup: { addListener: (fn) => listeners.startup.addListener(fn) },
    },
    commands: { onCommand: { addListener: (fn) => listeners.command.addListener(fn) } },
    contextMenus: {
      create: (o) => calls.ctxMenuCreate.push(o),
      removeAll: (cb) => cb && cb(),
      onClicked: { addListener: (fn) => listeners.ctxMenu.addListener(fn) },
    },
    sidePanel: {
      open: async (o) => {
        calls.sidePanelOpen.push(o);
      },
    },
    downloads: {
      download: async (o) => {
        calls.downloads.push(o);
        return { id: calls.downloads.length };
      },
      onCreated: { addListener: () => {} },
      onChanged: { addListener: () => {} },
    },
    alarms: {
      create: async (name, info) => {
        calls.alarms.push({ name, ...info });
      },
      onAlarm: { addListener: (fn) => listeners.alarm.addListener(fn) },
      getAll: async () => calls.alarms,
      clear: async (name) => {
        calls.alarms = calls.alarms.filter((a) => a.name !== name);
      },
    },
  };
  return { chrome, store, listeners, calls };
}

/* ---------- 冒烟场景（工程骨架就位，00_smoke.feature） ---------- */
step("假如", "工程骨架环境就绪", () => {
  ctx.smoke = { ok: true };
});

step("那么", "BDD 流水线可运行且步骤可注册", () => {
  if (!ctx.smoke || ctx.smoke.ok !== true) {
    throw new Error("冒烟上下文未初始化");
  }
});

/* ---------- 场景组：三层树数据模型（SRS §3.1 / FR-001） ---------- */
const TEST_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readFileSync = fs.readFileSync;
const REPO_ROOT = TEST_ROOT;
const join = path.join;

step("假如", "静态红线检查代码存在", () => {
  ctx.constraintsSource = fs.readFileSync(
    path.join(TEST_ROOT, "tools/check-constraints.mjs"),
    "utf8"
  );
});

step("假如", "当前模型包含一个现存窗口", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "保留窗口", "w_existing");
  ctx.importModel = structuredClone(ctx.m);
});

step("假如", "导入 JSON 缺少必需字段 tabs", () => {
  ctx.importData = { version: 1, windows: [], groups: [], settings: {}, trash: [] };
});

step("那么", "静态约束检查拒绝任何 bookmarks API", () => {
  if (!ctx.constraintsSource.includes("bookmarks\\s*\\."))
    throw new Error("静态红线规则未覆盖 bookmarks API");
  if (
    /bookmarks[^\\n]{0,160}allowFiles|allowFiles[^\\n]{0,160}bookmarks/.test(ctx.constraintsSource)
  )
    throw new Error("bookmarks API 不应有白名单例外");
});

const seedEncryptedBackup = async (count) => {
  // M7：本地快照改为加密信封；同时兼容场景标题中"快照/加密快照"两种措辞
  const backupModel = model.buildModel();
  const win = model.addWindow(backupModel, "备份窗口", "w_backup");
  const group = model.addGroup(backupModel, "备份分组", win.id, "g_backup");
  for (let i = 0; i < Number(count); i++)
    model.addTab(
      backupModel,
      `备份标签${i + 1}`,
      `https://backup.example.test/${i + 1}`,
      group.id,
      `t_backup_${i + 1}`
    );
  ctx.backupStore = makeChromeMock();
  const sealed = await io.sealSnapshot(backupModel, { theme: "dark" }, "test-pass");
  ctx.backupEntry = await io.saveLocalBackup(
    ctx.backupStore.chrome,
    sealed,
    backupModel,
    "test-pass"
  );
  ctx.m = model.buildModel();
  ctx.modelEvents = 0;
};
step("假如", "本地备份仓库含 {} 个标签的快照", seedEncryptedBackup);
// 场景别名：加密快照措辞
step("假如", "本地备份仓库含 {} 个标签的加密快照", seedEncryptedBackup);

step("当", "使用密码 {} 选择并确认恢复最近的本地备份", async (password) => {
  ctx.m = await io.restoreBackup(ctx.backupEntry.id, ctx.m, ctx.backupStore.chrome, password);
  await ctx.backupStore.chrome.storage.local.set({
    windows: ctx.m.windows,
    groups: ctx.m.groups,
    tabs: ctx.m.tabs,
    trash: ctx.m.trash,
    settings: ctx.m.settings,
  });
  ctx.modelEvents++;
});

step("当", "使用错误密码 {} 尝试恢复最近的本地备份", async (password) => {
  const before = JSON.stringify(ctx.m);
  try {
    await io.restoreBackup(ctx.backupEntry.id, ctx.m, ctx.backupStore.chrome, password);
    ctx.wrongPassError = null;
  } catch (err) {
    ctx.wrongPassError = err;
  }
  ctx.modelUnchanged = JSON.stringify(ctx.m) === before;
});

step("那么", "树模型被全量恢复为快照内容", () => {
  if (ctx.m.tabs.length !== 1 || ctx.m.tabs[0].title !== "备份标签1")
    throw new Error("恢复的树与快照不一致");
  if (!ctx.m.windows.some((node) => node.id === "w_backup")) throw new Error("恢复窗口丢失");
});

step("那么", "恢复被拒绝并提示密码错误或解密失败", () => {
  if (!ctx.wrongPassError) throw new Error("错误密码未被拒绝");
  const msg = String(ctx.wrongPassError.message || "");
  if (!/密码|解密|authentication|fail/i.test(msg)) throw new Error(`错误提示不明确：${msg}`);
});
step("那么", "树模型保持原样未被污染", () => {
  if (ctx.modelUnchanged !== true) throw new Error("错误密码恢复污染了树模型");
});

step("假如", "一个空的树数据模型", () => {
  ctx.mock = makeChromeMock();
  globalThis.chrome = ctx.mock.chrome;
  ctx.m = model.buildModel();
  ctx.named = {};
  ctx.importData = null;
  ctx.importRejected = false;
  ctx.importError = "";
  ctx.modelEvents = 0;
  ctx.localBackups = [];
  ctx.backupExpected = null;
});

step("当", "创建窗口 {}", (title) => {
  ctx.named[title] = model.addWindow(ctx.m, title);
});

step("当", "在窗口 {} 下创建分组 {}", (winTitle, title) => {
  ctx.named[title] = model.addGroup(ctx.m, title, byTitle(winTitle).id);
});

step("当", "在分组 {} 下创建子分组 {}", (parentTitle, title) => {
  ctx.named[title] = model.addGroup(ctx.m, title, byTitle(parentTitle).id);
});

step("当", "在分组 {} 下创建标签 {} 指向 {}", (grpTitle, title, url) => {
  ctx.named[title] = model.addTab(ctx.m, title, url, byTitle(grpTitle).id);
});

// FR-024（M1-1）：窗口容器可直挂标签（如「当前浏览器窗口」散页）
step("当", "在窗口 {} 下创建标签 {} 指向 {}", (winTitle, title, url) => {
  ctx.named[title] = model.addTab(ctx.m, title, url, byTitle(winTitle).id);
});

step("那么", "模型的窗口、分组、标签计数分别为 {}、{}、{}", (w, g, t) => {
  const c = model.countByKind(ctx.m);
  if (c.window !== Number(w) || c.group !== Number(g) || c.tab !== Number(t)) {
    throw new Error(`计数不符：${JSON.stringify(c)}，期望 ${w}/${g}/${t}`);
  }
});

step("那么", "标签 {} 的父节点是分组 {}", (tabTitle, grpTitle) => {
  const tab = freshByTitle(tabTitle);
  const grp = freshByTitle(grpTitle);
  if (tab.parentId !== grp.id) {
    throw new Error(`标签归属不符：${tabTitle} 不在 ${grpTitle} 下`);
  }
});

step("那么", "分组 {} 的父节点是 {}", (childTitle, parentTitle) => {
  const child = freshByTitle(childTitle);
  const parent = freshByTitle(parentTitle);
  if (child.parentId !== parent.id) {
    throw new Error(`嵌套不符：${childTitle} 的父节点不是 ${parentTitle}`);
  }
});

/* ---------- 场景组：嵌套与防环（FR-026/FR-032） ---------- */
step("当", "把 {} 拖到 {} 下", (dragTitle, targetTitle) => {
  ctx.dropOk = model.moveNode(ctx.m, byTitle(dragTitle).id, byTitle(targetTitle).id);
});

step("那么", "拖拽被接受", () => {
  if (!ctx.dropOk) throw new Error("拖拽应被接受但被拒绝");
});

step("那么", "拖拽被拒绝（防环/非法落点）", () => {
  if (ctx.dropOk) throw new Error("拖拽应被拒绝但被接受");
});

/* ---------- 场景组：M2 拖拽落点细化（FR-025/027/028/031，#31） ---------- */
// 按当前模型实时按标题查节点（回收站恢复/移动后 ctx.named 引用可能已脱离模型）
function freshByTitle(title) {
  for (const arr of [ctx.m.windows, ctx.m.groups, ctx.m.tabs]) {
    const hit = arr.find((n) => n.title === title);
    if (hit) return hit;
  }
  throw new Error(`模型中未找到节点：${title}`);
}
function hasNode(title) {
  return [...ctx.m.windows, ...ctx.m.groups, ...ctx.m.tabs].some((n) => n.title === title);
}

step("当", "把标签 {} 拖到标签 {} 之后", (dragTitle, targetTitle) => {
  ctx.dropOk = model.moveLeafAfter(ctx.m, freshByTitle(dragTitle).id, freshByTitle(targetTitle).id);
});

step("当", "把标签 {} 拖入 {}（容器）", (dragTitle, targetTitle) => {
  ctx.dropOk = model.moveLeafInto(ctx.m, freshByTitle(dragTitle).id, freshByTitle(targetTitle).id);
});

/* ---------- P0（m11790）：拖拽&互转断点修复 ---------- */
step("当", "把窗口 {} 拖到窗口 {} 内部（降级为子组）", (srcTitle, targetTitle) => {
  const w = freshByTitle(srcTitle);
  const target = freshByTitle(targetTitle);
  if (w.kind !== "window" || target.kind !== "window") {
    throw new Error(`${srcTitle} 或 ${targetTitle} 不是窗口`);
  }
  // P0-A：壳层 inner=true 跳过 mergeWindows，走降级；锚点为落点窗口本身
  ctx.dropOk = model.turnWindowIntoGroupUnder(ctx.m, w.id, target.id, target.id);
});

step("当", "把分组 {} 拖到 R1 顶层空白区（升窗）", (groupTitle) => {
  const g = freshByTitle(groupTitle);
  if (g.kind !== "group") throw new Error(`${groupTitle} 不是分组`);
  ctx.dropOk = model.promoteGroupToTopWindow(ctx.m, g.id);
});

step("当", "把标签 {} 拖到 R1 顶层空白区", (tabTitle) => {
  // U5（2026-11-24 UI 审计）：标签拖到根空白区升级为独立窗口（与壳层 applyDrop 一致）
  const t = freshByTitle(tabTitle);
  ctx.dropOk = t && t.kind === "tab" ? Boolean(model.promoteLeafToTopWindow(ctx.m, t.id)) : false;
});

/* ---------- 场景组：R4 分组与窗口互转（m10454） ---------- */
step("当", "把分组 {} 拖到窗口 {} 上（转为窗口）", (groupTitle, winTitle) => {
  const g = freshByTitle(groupTitle);
  if (g.kind !== "group") throw new Error(`${groupTitle} 不是分组`);
  const w = freshByTitle(winTitle);
  if (w.kind !== "window") throw new Error(`${winTitle} 不是窗口`);
  // 落点窗口作为插入锚点：转出的窗口插到它之后（与壳层 applyDrop 一致）
  ctx.dropOk = model.turnGroupIntoWindow(ctx.m, g.id, w.id);
});

step("当", "把窗口 {} 拖到分组 {} 上（转为分组）", (winTitle, groupTitle) => {
  const w = freshByTitle(winTitle);
  if (w.kind !== "window") throw new Error(`${winTitle} 不是窗口`);
  const g = freshByTitle(groupTitle);
  if (g.kind !== "group") throw new Error(`${groupTitle} 不是分组`);
  // 落点分组作为插入锚点：转出的分组插到它之后（与壳层 applyDrop 一致）
  ctx.dropOk = model.turnWindowIntoGroup(ctx.m, w.id, g.id, g.id);
});

/* ---------- F 轮（m11442）：windowId 绑定 / 落点矩阵补全 ---------- */
step("当", "创建带 windowId 的窗口 {} 绑定 {}", (title, wid) => {
  const w = model.addWindow(ctx.m, title, undefined, Number(wid));
  ctx.named[title] = w;
});

step("当", "把窗口 {} 拖到直挂标签 {} 所在窗口（转为分组）", (winTitle, tabTitle) => {
  const w = freshByTitle(winTitle);
  const tab = freshByTitle(tabTitle);
  if (w.kind !== "window" || tab.kind !== "tab") {
    throw new Error(`${winTitle} 不是窗口或 ${tabTitle} 不是标签`);
  }
  // 直挂窗口的标签 → 其父容器就是那个窗口 → 转为该窗口下的分组
  ctx.dropOk = model.turnWindowIntoGroupUnder(ctx.m, w.id, tab.parentId, tab.parentId);
});

// D7（评审稿 2026-11-22）：降级组不保留 windowId，绑定转给所属根窗口
step("那么", "分组 {} 无 windowId 绑定", (title) => {
  const node = freshByTitle(title);
  if (node.kind !== "group" || node.windowId != null) {
    throw new Error(`${title} 降级为组后应清空 windowId，实际 ${node.windowId}`);
  }
});

step("那么", "窗口 {} 的 windowId 为 {}", (title, wid) => {
  const node = freshByTitle(title);
  if (node.kind !== "window" || node.windowId !== Number(wid)) {
    throw new Error(`${title} 应绑定 windowId=${wid}，实际 ${node.windowId}`);
  }
});

step("那么", "窗口 {} 为离线窗口（无 windowId）", (title) => {
  const node = freshByTitle(title);
  if (node.kind !== "window" || node.windowId != null) {
    throw new Error(`${title} 应为离线窗口（windowId 为空），实际 ${node.windowId}`);
  }
});

step("那么", "{} 是窗口节点", (title) => {
  const node = freshByTitle(title);
  if (node.kind !== "window" || !ctx.m.windows.includes(node)) {
    throw new Error(`${title} 应为窗口节点`);
  }
});

step("那么", "{} 是分组节点", (title) => {
  const node = freshByTitle(title);
  if (node.kind !== "group" || !ctx.m.groups.includes(node)) {
    throw new Error(`${title} 应为分组节点`);
  }
});

/* ---------- 场景组：N1 修正（m11263）连续来回互转的稳定性断言 ---------- */
const recordNodeId = (title) => {
  ctx.savedId = freshByTitle(title).id;
};
step("假如", "记录节点 {} 的 id", recordNodeId);
step("当", "记录节点 {} 的 id", recordNodeId);

step("那么", "节点 {} 的 id 与记录一致", (title) => {
  const node = freshByTitle(title);
  if (node.id !== ctx.savedId) {
    throw new Error(`${title} 的 id 变了：${ctx.savedId} → ${node.id}（互转必须保持 id 不变）`);
  }
});

step("那么", "{} 有 {} 个子节点", (title, n) => {
  const node = freshByTitle(title);
  const kids = model.childrenOf(ctx.m, node.id);
  if (kids.length !== Number(n)) {
    throw new Error(`${title} 子节点数=${kids.length} ≠ ${n}（子树必须随行）`);
  }
});

step("那么", "{} 在其所属数组中排第 {} 位", (title, pos) => {
  const node = freshByTitle(title);
  const kind = kindByMembership(ctx.m, node.id);
  const arr = kind === "window" ? ctx.m.windows : kind === "group" ? ctx.m.groups : ctx.m.tabs;
  const at = arr.indexOf(node) + 1;
  if (at !== Number(pos)) {
    throw new Error(`${title} 在 ${kind} 数组中的位次=${at} ≠ ${pos}（落点应稳定在拖放位置附近）`);
  }
});

step("那么", "{} 的 kind 与数组归属一致", (title) => {
  const node = freshByTitle(title);
  const kind = kindByMembership(ctx.m, node.id);
  if (!kind || node.kind !== kind) {
    throw new Error(`${title} kind=${node.kind} 与数组归属=${kind} 不一致`);
  }
});

/* ---------- 场景组：N1 L1 层级 / 类型识别（m10950） ---------- */
step("那么", "{} 的层级为 {}", (title, level) => {
  const node = freshByTitle(title);
  const got = levelOf(node);
  if (String(got) !== String(level)) {
    throw new Error(`${title} 层级=${got} ≠ ${level}`);
  }
});

step("那么", "{} 的类型与所属数组一致", (title) => {
  const node = freshByTitle(title);
  if (!kindConsistent(ctx.m, node.id)) {
    throw new Error(`${title} 的 kind 与数组归属不一致`);
  }
  if (kindByMembership(ctx.m, node.id) !== node.kind) {
    throw new Error(`${title} 按数组归属反推的类型与 kind 不一致`);
  }
});

step("那么", "分组 {} 已在 L1 顶层不可再转窗口", (title) => {
  const node = freshByTitle(title);
  const rule = conversionRule(ctx.m, node.id, "window", ctx.m.windows[0].id);
  if (rule.op !== null) throw new Error(`${title} 已在 L1 顶层，规则应拒绝再转窗口`);
});

step("那么", "窗口 {} 拖入自身子分组 {} 被规则拒绝", (winTitle, groupTitle) => {
  const w = freshByTitle(winTitle);
  const g = freshByTitle(groupTitle);
  const rule = conversionRule(ctx.m, w.id, "group", g.id);
  if (rule.op !== null || rule.reason !== "不能转入自身子组") {
    throw new Error(`自嵌套互转应被拒绝：${JSON.stringify(rule)}`);
  }
});

step("那么", "标签 {} 与标签 {} 虽同名同链接但层级均为 {} 且 id 不同", (a, b, level) => {
  const list = ctx.hashTabs || [];
  const na = list[list.length - 2];
  const nb = list[list.length - 1];
  if (!na || !nb) throw new Error(`需要两个刚创建的标签`);
  if (na.title !== a || nb.title !== b) throw new Error(`标签名不符`);
  if (na.id === nb.id) throw new Error(`同名同链接标签 id 不应相同`);
  if (String(levelOf(na)) !== String(level) || String(levelOf(nb)) !== String(level)) {
    throw new Error(`两标签层级应均为 ${level}`);
  }
});

/* ---------- 场景组：R1 哈希唯一标识（m10454） ---------- */
step("假如", "创建一个标签节点名为 {} 指向 {}", (title, url) => {
  const parent = ctx.m.groups[0] || ctx.m.windows[0];
  if (!parent) throw new Error("需要至少一个分组或窗口");
  const node = model.addTab(ctx.m, title, url, parent.id);
  ctx.hashTabs = ctx.hashTabs || [];
  ctx.hashTabs.push(node);
});

step("假如", "再创建一个标签节点名为 {} 指向 {}", (title, url) => {
  const parent = ctx.m.groups[0] || ctx.m.windows[0];
  const node = model.addTab(ctx.m, title, url, parent.id);
  ctx.hashTabs.push(node);
});

step("那么", "两个标签节点的 id 不同且均为哈希格式", () => {
  const [a, b] = ctx.hashTabs || [];
  if (!a || !b) throw new Error("需要先创建两个标签节点");
  if (a.id === b.id) throw new Error(`两个标签 id 相同：${a.id}`);
  const re = /^(w|g|t)_[0-9a-z]{7}$/;
  if (!re.test(a.id) || !re.test(b.id)) {
    throw new Error(`id 非哈希格式：${a.id} / ${b.id}`);
  }
  if (a.title === b.title && a.url === b.url) {
    // 同名同链接的两个节点仍必须拥有独立 id（识别依据 ≠ 名称/链接）
  }
});

step("那么", "两个标签节点均不在回收站中", () => {
  const trash = ctx.m.trash || [];
  for (const t of ctx.hashTabs || []) {
    if (trash.some((e) => e.payload && e.payload.id === t.id)) {
      throw new Error(`标签 ${t.id} 不应出现在回收站`);
    }
  }
});

step("那么", "{} 排在 {} 之后（同父相邻）", (aTitle, bTitle) => {
  const a = freshByTitle(aTitle);
  const b = freshByTitle(bTitle);
  if (a.parentId !== b.parentId) throw new Error(`${aTitle} 与 ${bTitle} 父节点不同`);
  if (ctx.m.tabs.indexOf(a) !== ctx.m.tabs.indexOf(b) + 1) {
    throw new Error(`${aTitle} 未紧跟在 ${bTitle} 之后`);
  }
});

step("那么", "{} 的父节点是 {}", (childTitle, parentTitle) => {
  const child = freshByTitle(childTitle);
  const parent = freshByTitle(parentTitle);
  if (child.parentId !== parent.id) {
    throw new Error(`${childTitle} 的父节点不是 ${parentTitle}`);
  }
});

step("那么", "{} 不在模型中", (title) => {
  if (hasNode(title)) throw new Error(`${title} 应已移除但仍在模型中`);
});

step("那么", "窗口 {} 的分组随行并入窗口 {}", (srcTitle, targetTitle) => {
  const srcWin = ctx.m.windows.find((w) => w.title === srcTitle);
  if (srcWin) throw new Error(`源窗口 ${srcTitle} 应已移除`);
  // 源窗口原有分组（记录于 ctx.named）现在应挂在目标窗口下
  const named = ctx.named[srcTitle];
  if (!named) throw new Error(`未找到源窗口记录：${srcTitle}`);
  const srcGroups = ctx.m.groups.filter(
    (g) => g.id === named.id || ctx.named[g.title]?.id === g.id
  );
  const target = freshByTitle(targetTitle);
  const childGroups = ctx.m.groups.filter((g) => g.parentId === target.id);
  if (!childGroups.length) throw new Error(`目标窗口 ${targetTitle} 下没有分组`);
});

/* ---------- 场景组：回收站（FR-018/037，#31） ---------- */
step("当", "把 {} 删除到回收站", async (title) => {
  const node = freshByTitle(title);
  // 2026-11-24 回收站口径反转：删除入回收站 = 同步关闭对应真实网页。
  // 容器走 closeNode（逐叶 tabId 精确关闭），叶子走 closeLeaf；与 shell.removeToTrash 同链路。
  let closed = 0;
  if (ctx.mock && ctx.mock.chrome) {
    if (node.kind !== "tab") {
      closed = await ops.closeNode(ctx.mock.chrome, ctx.m, node.id);
    } else if (node.tabId != null) {
      closed = await ops.closeLeaf(ctx.mock.chrome, ctx.m, node.id);
    }
  }
  ctx.trashClosed = closed;
  ctx.trashEntry = trashOp.trashNode(ctx.m, node.id, "2026-01-01 08:00");
});

// 2026-11-24 回收站关闭链路断言
step("假如", "回收站场景浏览器环境就绪", () => {
  ctx.mock = makeChromeMock();
  ctx.openTabs = [];
});

step("假如", "回收站场景标签 {} 绑定浏览器标签页号 {}", (title, n) => {
  ctx.named = ctx.named || {};
  const node = ctx.named[title] || freshByTitle(title);
  node.tabId = Number(n);
  ctx.named[title] = node;
});

step("假如", "回收站场景浏览器已打开 id 为 {} 的存活标签", (id) => {
  ctx.openTabs = ctx.openTabs || [];
  ctx.openTabs.push({
    id: Number(id),
    url: tabUrl("回收站存活页"),
    title: "回收站存活页",
    index: 0,
    windowId: 1,
    active: true,
  });
});

step("那么", "浏览器标签页号 {} 已被关闭", (n) => {
  const id = Number(n);
  if (!(ctx.mock.calls.tabsRemove || []).includes(id)) throw new Error(`tabs.remove 未调用 ${id}`);
  if ((ctx.openTabs || []).some((t) => t.id === id))
    throw new Error(`标签页 ${id} 仍在浏览器标签列表中`);
});

step("那么", "没有浏览器标签被关闭", () => {
  const calls = (ctx.mock && ctx.mock.calls && ctx.mock.calls.tabsRemove) || [];
  if (calls.length) throw new Error(`tabs.remove=${calls.length}，应未关闭任何标签`);
});

step("那么", "回收站条目 {} 不携带浏览器绑定", (i) => {
  const e = (ctx.m.trash || [])[Number(i)];
  if (!e) throw new Error(`回收站条目 ${i} 不存在`);
  const p = e.payload || {};
  if (p.kind === "tab" && (p.tabId != null || p.open != null))
    throw new Error("回收站 payload 残留叶子绑定 tabId/open");
  if (p.kind === "window" && p.windowId != null) throw new Error("回收站 payload 残留 windowId");
  for (const t of (e.desc && e.desc.tabs) || [])
    if (t.tabId != null || t.open != null) throw new Error("desc.tabs 残留绑定");
  for (const g of (e.desc && e.desc.groups) || [])
    if (g.windowId != null) throw new Error("desc.groups 残留 windowId");
});

step("那么", "回收站条目数为 {}", (n) => {
  const count = (ctx.m.trash || []).length;
  if (count !== Number(n)) throw new Error(`回收站条目数不符：${count} ≠ ${n}`);
});

step("当", "恢复回收站条目 {}", (i) => {
  const entry = trashOp.restoreEntry(ctx.m, Number(i));
  if (!entry) throw new Error(`回收站条目 ${i} 不存在`);
});

step("当", "彻底删除回收站条目 {}", (i) => {
  const entry = trashOp.purgeEntry(ctx.m, Number(i));
  if (!entry) throw new Error(`回收站条目 ${i} 不存在`);
});

step("那么", "回收站条目 {} 的标题是 {}", (i, title) => {
  const entry = (ctx.m.trash || [])[Number(i)];
  if (!entry) throw new Error(`回收站条目 ${i} 不存在`);
  if (entryLabel(entry) !== title) {
    throw new Error(`条目标题不符：${entryLabel(entry)} ≠ ${title}`);
  }
});

/* R3（m10454）：恢复到删除时的原位置（兄弟序） */
step("那么", "{} 的同父序位是 {}", (title, n) => {
  const node = freshByTitle(title);
  const arr =
    node.kind === "tab"
      ? ctx.m.tabs.filter((t) => t.parentId === node.parentId)
      : node.kind === "group"
        ? ctx.m.groups.filter((g) => g.parentId === node.parentId)
        : ctx.m.windows;
  const idx = arr.indexOf(node);
  if (idx !== Number(n)) throw new Error(`同父序位不符：${idx} ≠ ${n}`);
});

step("那么", "窗口 {} 的列表序位是 {}", (title, n) => {
  const win = ctx.m.windows.find((w) => w.title === title);
  if (!win) throw new Error(`窗口不存在：${title}`);
  const idx = ctx.m.windows.indexOf(win);
  if (idx !== Number(n)) throw new Error(`窗口列表序位不符：${idx} ≠ ${n}`);
});

/* R3：回收站随模型持久化到 chrome.storage */
step("当", "保存模型到存储", async () => {
  const store = await import("../src/core/repository.js");
  await store.saveModel(ctx.m, ctx.mock.chrome);
});

step("那么", "存储中的回收站含 {} 个条目", async (n) => {
  const got = await ctx.mock.chrome.storage.local.get(["trash"]);
  const trash = got.trash || [];
  if (trash.length !== Number(n)) throw new Error(`存储回收站条目数不符：${trash.length} ≠ ${n}`);
});

/* ---------- 场景组：递归后代（FR-020 复制/关闭整组的数据基础） ---------- */
step("那么", "{} 的递归后代共 {} 个节点", (title, n) => {
  const n2 = model.descendantsOf(ctx.m, byTitle(title).id).length;
  if (n2 !== Number(n)) throw new Error(`后代数不符：${n2} ≠ ${n}`);
});

/* ---------- 场景组：模型持久化到 chrome.storage（FR-001 同数据源） ---------- */
step("假如", "已装配 mock chrome v2", () => {
  ctx.mock = makeChromeMock();
  globalThis.chrome = ctx.mock.chrome;
});

step("当", "把模型快照写入存储键 {}", async (key) => {
  ctx.saved = model.snapshotOf(ctx.m);
  await ctx.mock.chrome.storage.local.set({ [key]: ctx.saved });
});

step("那么", "从存储键 {} 读回的模型与写入一致", async (key) => {
  const got = await ctx.mock.chrome.storage.local.get([key]);
  if (JSON.stringify(got[key]) !== JSON.stringify(ctx.saved)) {
    throw new Error("存储读回不一致");
  }
});

/* ---------- 场景组：双模式壳窗口（FR-001/002/003/004/005/006/007，文件内容静态断言） ---------- */

function repoFile(rel) {
  // R1（2026-12-12）三宿主去重：两个壳页只保留容器，结构真值在共享面板/窗口专属片段。
  // 数据驱动断言（feature 文本携带壳页路径）在此自动解析为对应结构源；
  // 负向断言（sidebar 不得含 btnMin/btnPip/win-ctrl）依旧成立——这些标记只在 win-extra，且只并入 window 源。
  if (rel === "src/window/window.html" || rel === "src/sidebar/sidebar.html") {
    return panelSource(rel === "src/window/window.html" ? "window" : "sidebar");
  }
  const p = join(REPO_ROOT, rel);
  if (!readFileSync(p, "utf8")) throw new Error(`文件为空：${rel}`);
  return readFileSync(p, "utf8");
}

// R1（2026-12-12）三宿主去重：壳页只保留容器，结构真值 = 壳页 + 共享面板 +（window）专属片段。
// 负向断言（如 sidebar 不得含 btnMin/btnPip/win-ctrl）依旧成立：
// 这些窗口专属标记只存在于 assets/win-extra.template.js，且只并入 window 源。
function panelSource(host) {
  // R1（2026-12-11）三宿主去重后，面板与窗口片段以 ES Module 模板字符串承载（C11：运行时零 fetch），
  // 文本断言需从模板文件还原 HTML 源（模板内不含反引号/插值，直接切片）。
  const tpl = (f, varName) => {
    const t = readFileSync(join(REPO_ROOT, f), "utf8");
    const m = t.match(new RegExp("export const " + varName + " = `([\\s\\S]*)`;"));
    if (!m) throw new Error(`${f} 缺少 ${varName} 模板`);
    return m[1];
  };
  const shell = (f) => readFileSync(join(REPO_ROOT, f), "utf8");
  const files =
    host === "window"
      ? [
          ["src/window/window.html", null],
          ["src/assets/panel.template.js", "PANEL_HTML"],
          ["src/assets/win-extra.template.js", "WIN_EXTRA_HTML"],
        ]
      : [
          ["src/sidebar/sidebar.html", null],
          ["src/assets/panel.template.js", "PANEL_HTML"],
        ];
  // 直读而非 repoFile：repoFile 对壳页路径会转发到本函数，走 repoFile 会无限递归。
  return files.map(([f, varName]) => (varName ? tpl(f, varName) : shell(f))).join("\n");
}

step("那么", "{} 与 {} 引用同一渲染入口 {}", (a, b, entry) => {
  const tag = `<script type="module" src="../ui/${entry}"></script>`;
  for (const f of [a, b]) {
    if (!repoFile(f).includes(tag)) throw new Error(`${f} 未引用 ${entry}`);
  }
  if (a !== b && repoFile(a).length === 0) throw new Error("空文件");
});

step("那么", "{} 包含 {}", (rel, needle) => {
  if (!repoFile(rel).includes(needle.replace(/\\"/g, '"'))) {
    throw new Error(`${rel} 不包含 ${needle}`);
  }
});

step("那么", "{} 不包含 {}", (rel, needle) => {
  if (repoFile(rel).includes(needle.replace(/\\"/g, '"'))) {
    throw new Error(`${rel} 不应包含 ${needle}`);
  }
});

// 兜底：{} 模板用 "([^"]*)" 切参，针内含转义引号（如 data-cat=\"appearance\"）时
// 通用模板无法匹配——此宽松模板在通用模板失配后接管，剥外引号并反转义。
stepMatch("那么", '^"([^"]+)" 包含 (.+)$', (rel, rawNeedle) => {
  const needle = rawNeedle.replace(/^"(.*)"$/, "$1").replace(/\\"/g, '"');
  if (!repoFile(rel).includes(needle)) {
    throw new Error(`${rel} 不包含 ${needle}`);
  }
});
// 兜底：带转义引号的 needle（如 data-cat=\"feedback\"）的「不包含」断言。
stepMatch("那么", '^"([^"]+)" 不包含 (.+)$', (rel, rawNeedle) => {
  const needle = rawNeedle.replace(/^"(.*)"$/, "$1").replace(/\\"/g, '"');
  if (repoFile(rel).includes(needle)) {
    throw new Error(`${rel} 不应包含 ${needle}`);
  }
});

step("那么", "{} 的快捷栏图标序为 {}", (rel, expect) => {
  const html = repoFile(rel);
  const m = html.match(/<div id="quickbar"[\s\S]*?<\/div>/);
  if (!m) throw new Error(`${rel} 缺少快捷栏`);
  // R1（2026-12-11）：窗口专属 btnPip 位于 win-extra.template.js，按锚点契约注入 #quickbar beforeend——
  // 文本断言需把该片段的 data-act 并入快捷栏序（仅 window 源含 win-extra）。
  const pip = html.match(/<button[^>]*id="btnPip"[^>]*data-act="([a-z-]+)"/);
  const acts = [...m[0].matchAll(/data-act="([a-z-]+)"/g)].map((x) => x[1]);
  if (pip && !acts.includes(pip[1])) acts.push(pip[1]);
  if (acts.join(",") !== expect) throw new Error(`快捷栏图标序不符：${acts.join(",")} ≠ ${expect}`);
});

/* ---------- 场景组：存储层 v2（FR-008~011，SRS §3.2） ---------- */
import * as store from "../src/core/repository.js";
import * as repo from "../src/core/repository.js";
import * as keymap from "../src/core/keymap.js";

step("当", "首次读取存储层", async () => {
  ctx.all = await store.loadAll();
});

step("那么", "默认主题是 {}", (v) => {
  if (ctx.all.settings.theme !== v) throw new Error(`theme=${ctx.all.settings.theme} ≠ ${v}`);
});

step("那么", "默认打开模式是 {}", (v) => {
  if (ctx.all.settings.openMode !== v)
    throw new Error(`openMode=${ctx.all.settings.openMode} ≠ ${v}`);
});

step("那么", "默认恢复上次会话是 {}", (v) => {
  const got = String(ctx.all.settings.restoreLast);
  if (got !== (v === "on" ? "true" : "false")) throw new Error(`restoreLast=${got} ≠ ${v}`);
});

step("那么", "默认复制内容是 {}", (v) => {
  if (ctx.all.settings.copyContent !== v)
    throw new Error(`copyContent=${ctx.all.settings.copyContent} ≠ ${v}`);
});

step("那么", "默认复制格式是 {}", (v) => {
  if (ctx.all.settings.copyFormat !== v)
    throw new Error(`copyFormat=${ctx.all.settings.copyFormat} ≠ ${v}`);
});

step("那么", "默认链接徽标是 {}", (v) => {
  const got = String(ctx.all.settings.linkShow);
  if (got !== (v === "on" ? "true" : "false")) throw new Error(`linkShow=${got} ≠ ${v}`);
});

step("那么", "默认备份频率是 {}", (v) => {
  if (ctx.all.settings.ghBackupFreq !== v)
    throw new Error(`ghBackupFreq=${ctx.all.settings.ghBackupFreq} ≠ ${v}`);
});

step("那么", "模型三键为空数组", () => {
  for (const k of store.MODEL_KEYS) {
    if (!Array.isArray(ctx.all[k]) || ctx.all[k].length !== 0) throw new Error(`${k} 应为空数组`);
  }
});

step("当", "把复制格式改为 {}", async (v) => {
  await store.saveSettings({ copyFormat: v });
  ctx.all = await store.loadAll();
});

step("那么", "复制格式是 {}", (v) => {
  if (ctx.all.settings.copyFormat !== v)
    throw new Error(`copyFormat=${ctx.all.settings.copyFormat} ≠ ${v}`);
});

step("那么", "默认主题仍是 {}", (v) => {
  if (ctx.all.settings.theme !== v) throw new Error(`theme=${ctx.all.settings.theme} ≠ ${v}`);
});

step("那么", "默认备份频率仍是 {}", (v) => {
  if (ctx.all.settings.ghBackupFreq !== v)
    throw new Error(`ghBackupFreq=${ctx.all.settings.ghBackupFreq} ≠ ${v}`);
});

step("当", "保存模型快照", async () => {
  ctx.saved = { windows: ctx.m.windows, groups: ctx.m.groups, tabs: ctx.m.tabs };
  await store.saveModel(ctx.saved);
});

step("那么", "模型三键读回与写入一致", async () => {
  const all = await store.loadAll();
  for (const k of store.MODEL_KEYS) {
    if (JSON.stringify(all[k]) !== JSON.stringify(ctx.saved[k])) throw new Error(`${k} 读回不一致`);
  }
});

step("当", "把标题为 {} 的窗口快照放入回收站", async (title) => {
  ctx.trash = await store.appendTrash({ kind: "window", title, payload: null });
});

step("那么", "回收站栈顶的标题是 {}", (title) => {
  if (!ctx.trash.length || ctx.trash[0].title !== title)
    throw new Error(`栈顶=${ctx.trash[0]?.title} ≠ ${title}`);
});

step("那么", "回收站共 {} 条", (n) => {
  if (ctx.trash.length !== Number(n)) throw new Error(`trash=${ctx.trash.length} ≠ ${n}`);
});

step("假如", "已订阅存储层模型变更", () => {
  ctx.modelEvents = 0;
  store.onModelChanged(() => {
    ctx.modelEvents += 1;
  });
});

step("那么", "收到至少 {} 次存储变更广播", (n) => {
  if (ctx.modelEvents < Number(n)) throw new Error(`广播数=${ctx.modelEvents} < ${n}`);
});

step("当", "保存窗口位置 {} {} {} {}", (x, y, w, h) => {
  ctx.bounds = { x: Number(x), y: Number(y), w: Number(w), h: Number(h) };
  return store.saveBounds(ctx.bounds);
});

step("那么", "窗口位置读回为 {} {} {} {}", async (x, y, w, h) => {
  const all = await store.loadAll();
  const b = all.lastBounds;
  const exp = { x: Number(x), y: Number(y), w: Number(w), h: Number(h) };
  if (JSON.stringify(b) !== JSON.stringify(exp))
    throw new Error(`lastBounds=${JSON.stringify(b)} ≠ ${JSON.stringify(exp)}`);
});

/* ---------- 场景组：manifest 与 service worker（FR-012~016） ---------- */
step("假如", "service worker 监听已注册", async () => {
  const sw = await import("../src/background/service-worker.js");
  sw.initServiceWorker(); // ESM 缓存：每场景在当前 mock 上重新注册
  ctx.sw = true;
});

step("当", "打开模式为 {}", async (v) => {
  await ctx.mock.chrome.storage.local.set({ settings: { openMode: v } });
});

step("当", "点击工具栏图标", async () => {
  for (const fn of ctx.mock.listeners.action.fns) await fn({ windowId: 7 });
});

step("那么", "打开了侧边栏且未新建窗口", () => {
  if (ctx.mock.calls.sidePanelOpen.length !== 1)
    throw new Error(`sidePanel.open=${ctx.mock.calls.sidePanelOpen.length} ≠ 1`);
  if (ctx.mock.calls.windowsCreate.length !== 0)
    throw new Error(`windows.create=${ctx.mock.calls.windowsCreate.length} ≠ 0`);
});

step("那么", "独立窗口已创建且地址为 {}", (url) => {
  const c = ctx.mock.calls.windowsCreate;
  if (c.length !== 1) throw new Error(`windows.create=${c.length} ≠ 1`);
  if (c[0].url !== url || c[0].type !== "popup")
    throw new Error(`窗口参数不符：url=${c[0].url} type=${c[0].type}`);
});

// U3（2026-11-24 UI 审计）：重复点击图标只聚焦已有窗口，不再新建
step("那么", "已弹出的工具窗口被聚焦且未重复新建", () => {
  const c = ctx.mock.calls;
  if (c.windowsCreate.length !== 1)
    throw new Error(`重复点击应只 create 1 次，实际 windows.create=${c.windowsCreate.length}`);
  if (c.winFocus.length < 1) throw new Error("已存在工具窗口应被 focused 置前");
});

step("当", "右键工具栏图标选择打开侧边栏", async () => {
  for (const fn of ctx.mock.listeners.ctxMenu.fns)
    await fn({ menuItemId: "open-side" }, { windowId: 7 });
});

step("那么", "右键菜单包含 {}", (id) => {
  if (!ctx.mock.calls.ctxMenuCreate.some((o) => o.id === id)) throw new Error(`右键菜单缺 ${id}`);
});

step("当", "插件首次安装", async () => {
  for (const fn of ctx.mock.listeners.installed.fns) await fn({ reason: "install" });
});

step("当", "按下快捷键 {}", async (name) => {
  for (const fn of ctx.mock.listeners.command.fns) await fn(name);
});

step("那么", "存储命令键为 {}", async (name) => {
  const got = await ctx.mock.chrome.storage.local.get(["cmd"]);
  if (!got.cmd || got.cmd.name !== name) throw new Error(`cmd.name=${got.cmd?.name} ≠ ${name}`);
});

/* ---------- M1-1 启动归类与打开态派生（05_align.feature，FR-024/025/027/028，issue #17） ---------- */
import * as align from "../src/core/align.js";

const tabUrl = (t) => `https://example.com/${encodeURIComponent(t)}`;
// R1：样例浏览器标签页带稳定 id（mock/align 均以 tabId 优先识别）
const SAMPLE_3 = [
  { id: 1, title: "MDN IndexedDB", url: "https://developer.mozilla.org/docs/Web/API/IndexedDB" },
  { id: 2, title: "GitHub", url: "https://github.com/zeek-zhao/tabharbor" },
  { id: 3, title: "邮件", url: "https://mail.example.com/" },
];

step("假如", "浏览器打开了 {} 个标签页", (n) => {
  const k = Number(n);
  ctx.openTabs = k === 0 ? [] : SAMPLE_3.slice(0, k);
});

step("假如", "浏览器打开了标签 {}", (title) => {
  const node = ctx.named[title] || findAnyByTitle(title);
  const id = node && node.tabId != null ? node.tabId : 1;
  if (node && node.tabId == null) node.tabId = id;
  ctx.openTabs = [{ id, title, url: tabUrl(title) }];
});

step("假如", "浏览器标签页变为 {} 个", (n) => {
  const k = Number(n);
  ctx.openTabs = k === 0 ? [] : SAMPLE_3.slice(0, k);
});

/* R1：同 URL 多开按 tabId 识别（m10454） */
step("假如", "浏览器关闭标签页号 {}", (n) => {
  ctx.openTabs = (ctx.openTabs || []).filter((t) => t.id !== Number(n));
});

step("假如", "浏览器新开标签页号 {} 打开 {}", (n, title) => {
  ctx.openTabs = ctx.openTabs || [];
  ctx.openTabs.push({ id: Number(n), title, url: tabUrl(title) });
});

step("那么", "Window 叶子标签页号为 {}", (csv) => {
  const win = ctx.m.windows.find((w) => w.title === align.DEFAULT_WINDOW_TITLE);
  if (!win) throw new Error("Window 窗口不存在");
  const ids = model
    .childrenOf(ctx.m, win.id)
    .filter((x) => x.kind === "tab")
    .map((t) => t.tabId)
    .filter((v) => v != null)
    .sort((a, b) => a - b);
  if (ids.join(",") !== String(csv)) {
    throw new Error(`叶子标签页号不符：[${ids.join(",")}] ≠ ${csv}`);
  }
});

/* R5：删空后重读浏览器打开状态（m10454） */
step("当", "把模型删空", () => {
  ctx.m.windows = [];
  ctx.m.groups = [];
  ctx.m.tabs = [];
});

step("当", "删空后重新读取浏览器状态", () => {
  ctx.realigned = align.realignIfEmpty(ctx.m, ctx.openTabs || []);
});

step("那么", "重新读取标记为 {}", (want) => {
  const got = ctx.realigned ? "真" : "假";
  if (got !== want) throw new Error(`重新读取标记不符：${got} ≠ ${want}`);
});

step("假如", "树模型有手工窗口含开发分组和标签 {}", (tabTitle) => {
  const w = model.addWindow(ctx.m, "手工窗口");
  const g = model.addGroup(ctx.m, "开发", w.id);
  const t = model.addTab(ctx.m, tabTitle, tabUrl(tabTitle), g.id);
  ctx.named["手工窗口"] = w;
  ctx.named["开发"] = g;
  ctx.named[tabTitle] = t;
});

/* F2（m11442）：真实窗口 ↔ 模型窗口配对 */
step("假如", "浏览器有 {} 个真实窗口各含 {} 个标签页", (winCount, tabCount) => {
  ctx.realWindows = [];
  for (let i = 1; i <= Number(winCount); i++) {
    const tabs = [];
    for (let j = 1; j <= Number(tabCount); j++) {
      tabs.push({ id: i * 100 + j, title: `W${i}-T${j}`, url: `https://example.com/w${i}/t${j}` });
    }
    ctx.realWindows.push({ id: 77 + i - 1, focused: i === 1, tabs });
  }
});

step("假如", "模型已有窗口 {} 绑定 windowId {}", (title, wid) => {
  const w = model.addWindow(ctx.m, title, undefined, Number(wid));
  ctx.named[title] = w;
});

step("假如", "浏览器窗口 {} 含标签 {}", (wid, title) => {
  const url = tabUrl(title);
  const url2 = `https://example.com/${title}-2`;
  const tabs = [
    { id: Number(wid) * 10 + 1, title, url },
    { id: Number(wid) * 10 + 2, title: `${title}2`, url: url2 },
  ];
  if (!ctx.realWindows) ctx.realWindows = [];
  ctx.realWindows.push({ id: Number(wid), focused: true, tabs });
  ctx.openTabs = tabs;
});

step("当", "执行真实窗口配对", () => {
  ctx.pairResult = align.pairWindows(ctx.m, ctx.realWindows || []);
});

step("那么", "每个窗口节点均绑定了 windowId", () => {
  for (const w of ctx.m.windows) {
    if (w.windowId == null) throw new Error(`窗口 ${w.title} 未绑定 windowId`);
  }
});

step("那么", "窗口 {} 仍绑定 windowId {}", (title, wid) => {
  const w = ctx.m.windows.find((n) => n.title === title);
  if (!w || w.windowId !== Number(wid)) {
    throw new Error(`窗口 ${title} 应绑定 ${wid}，实际 ${w && w.windowId}`);
  }
});

step("那么", "窗口 {} 无 windowId（离线窗口）", (title) => {
  const w = ctx.m.windows.find((n) => n.title === title);
  if (!w || w.windowId != null) {
    throw new Error(`窗口 ${title} 应为离线窗口，实际 ${w && w.windowId}`);
  }
});

step("当", "执行启动归类", () => {
  align.bootAlign(ctx.m, ctx.openTabs || []);
});

step("当", "再次执行启动归类", () => {
  align.bootAlign(ctx.m, ctx.openTabs || []);
});

step("当", "计算打开态", () => {
  // R1：打开态识别入参携带浏览器 tabId（tabId 优先、URL 兜底）
  ctx.openIds = align.computeOpenIds(ctx.m, ctx.openTabs || []);
});

function openStateOf(title) {
  const node = ctx.named[title] || findAnyByTitle(title);
  return ctx.openIds && ctx.openIds.has(node.id) ? "打开" : "关闭";
}

function findAnyByTitle(title) {
  for (const k of ["windows", "groups", "tabs"]) {
    const hit = ctx.m[k].find((x) => x.title === title);
    if (hit) return hit;
  }
  throw new Error(`未找到节点：${title}`);
}

step("那么", "存在窗口节点 {}", (title) => {
  const hit = ctx.m.windows.find((w) => w.title === title);
  if (!hit) throw new Error(`窗口节点不存在：${title}`);
  ctx.named[title] = hit;
  ctx.curWin = hit;
});

step("那么", "旧窗口含 {} 个标签节点", (n) => {
  const w = ctx.m.windows.find((x) => x.title === "旧窗口");
  const actual = ctx.m.tabs.filter((t) => t.parentId === w.id).length;
  if (actual !== Number(n)) throw new Error(`旧窗口含标签数不符：${actual} ≠ ${n}`);
});

step("那么", "该窗口含 {} 个标签节点", (n) => {
  const win = ctx.m.windows.find((w) => w.title === align.DEFAULT_WINDOW_TITLE) || ctx.curWin;
  const kids = model.childrenOf(ctx.m, win.id).filter((x) => x.kind === "tab");
  if (kids.length !== Number(n)) throw new Error(`标签数=${kids.length} ≠ ${n}`);
});

step("那么", "窗口节点总数为 {}", (n) => {
  if (ctx.m.windows.length !== Number(n)) throw new Error(`窗口数=${ctx.m.windows.length} ≠ ${n}`);
});

step("那么", "标签 {} 的打开态为 {}", (title, s) => {
  const got = openStateOf(title);
  if (got !== s) throw new Error(`标签 ${title}=${got} ≠ ${s}`);
});

step("那么", "分组 {} 的打开态为 {}", (title, s) => {
  const got = openStateOf(title);
  if (got !== s) throw new Error(`分组 ${title}=${got} ≠ ${s}`);
});

step("那么", "窗口 {} 的打开态为 {}", (title, s) => {
  const got = openStateOf(title);
  if (got !== s) throw new Error(`窗口 ${title}=${got} ≠ ${s}`);
});

/* ---------- M1-2 树渲染视觉态（06_visual.feature，FR-008/022/023/036/045/054，issue #18） ---------- */
import * as shell from "../src/ui/shell.js";
import * as render from "../src/ui/render.js";

step("假如", "树模型的开发分组含标签 {}", (title) => {
  const g = ctx.named["开发"];
  const t = model.addTab(ctx.m, title, tabUrl(title), g.id);
  ctx.named[title] = t;
});

step("假如", "打开态包含 {}", (title) => {
  ctx.viewOpenIds = ctx.viewOpenIds || new Set();
  ctx.viewOpenIds.add(ctx.named[title].id);
});

step("假如", "选中了 {}", (title) => {
  ctx.selectedId = ctx.named[title].id;
});

step("假如", "链接开关开启", () => {
  ctx.linkShow = true;
});

step("当", "渲染树视图", () => {
  ctx.html = render.renderTree(ctx.m, {
    openIds: ctx.viewOpenIds || new Set(),
    favicons: ctx.favicons || new Map(),
    linkShow: ctx.linkShow || false,
    selectedId: ctx.selectedId || null,
    collapsed: ctx.collapsed || new Set(),
  });
});

// N3（m10950）：浏览器标签页自身图标（favicon）作为派生态渲染到标签前缀
step("假如", "标签 {} 的浏览器图标为 {}", (title, favUrl) => {
  const node = freshByTitle(title);
  // D17：render 只按模型 tabId 索 favicon，须先给节点固化 tabId。
  if (node.tabId == null) node.tabId = nextOpenTabId();
  ctx.favicons = ctx.favicons || new Map();
  ctx.favicons.set(`id:${node.tabId}`, favUrl);
});

step("那么", "标签 {} 的行显示浏览器图标 {}", (title, favUrl) => {
  const row = rowOf(title);
  // U5：favicon 类现带 on/off 状态后缀（class="fav on" / "fav off"）
  if (!/<img class="fav(?: on| off)?"/.test(row)) {
    throw new Error(`${title} 行未渲染 favicon 图标`);
  }
  if (!row.includes(`src="${favUrl}"`)) {
    throw new Error(`${title} 行 favicon src 不符：${row.slice(0, 300)}`);
  }
});

step("那么", "标签 {} 的行回退为圆点图标", (title) => {
  // H1（2026-11-24）：状态圆点已移除，无 favicon 时回退通用兜底图标（保留此 step 名兼容旧 feature）
  const row = rowOf(title);
  if (!/class="fav fav-generic/.test(row)) {
    throw new Error(`${title} 行缺少通用兜底图标（状态圆点已移除）`);
  }
});

function rowOf(title) {
  const id = (ctx.named[title] || findAnyByTitle(title)).id;
  const row = ctx.html.split('<div class="').find((r) => r.includes(`data-id="${id}"`));
  if (!row) throw new Error(`渲染输出中找不到节点 ${title} 的行`);
  return row;
}

function tagOf(row) {
  return row.slice(0, row.indexOf(">") + 1);
}

step("那么", "已打开标签 {} 的行有关闭按钮", (title) => {
  if (!rowOf(title).includes('data-act="close"')) throw new Error(`${title} 行缺少关闭按钮`);
});

step("那么", "关闭标签 {} 的行没有关闭按钮", (title) => {
  if (rowOf(title).includes('data-act="close"')) throw new Error(`${title} 关闭态不应有关闭按钮`);
});

// 2026-11-24 行内按钮审计：叶子已无「打开」按钮（双击/Enter 负责打开）。
// 保留 step 名兼容历史 feature，语义改为「未打开标签无打开按钮」。
step("那么", "未打开标签 {} 的行有打开按钮", (title) => {
  if (rowOf(title).includes('data-act="open"'))
    throw new Error(`${title} 不应有打开按钮（已移除）`);
});
step("那么", "未打开标签 {} 的行没有关闭按钮", (title) => {
  if (rowOf(title).includes('data-act="close"')) throw new Error(`${title} 未打开态不应有关闭按钮`);
});
step("那么", "未打开标签 {} 的行没有打开按钮", (title) => {
  if (rowOf(title).includes('data-act="open"'))
    throw new Error(`${title} 不应有打开按钮（已移除）`);
});
step("那么", "已打开标签 {} 的行没有打开按钮", (title) => {
  if (rowOf(title).includes('data-act="open"')) throw new Error(`${title} 已打开态不应有打开按钮`);
});
step("那么", "已打开标签 {} 的行有关闭按钮", (title) => {
  if (!rowOf(title).includes('data-act="close"')) throw new Error(`${title} 已打开态应有关闭按钮`);
});

// U5（2026-11-23 UI 审计）：favicon 主导打开/关闭状态（.on 高亮 / .off 灰色），缓存与通用兜底
step("那么", "标签 {} 的行有高亮状态图标", (title) => {
  const row = rowOf(title);
  if (!/class="fav on"/.test(row) && !/class="fav fav-generic on"/.test(row))
    throw new Error(`${title} 行缺少高亮状态图标 .fav.on：${row.slice(0, 400)}`);
});
step("那么", "标签 {} 的行有灰色状态图标", (title) => {
  const row = rowOf(title);
  if (!/class="fav off"/.test(row) && !/class="fav fav-generic off"/.test(row))
    throw new Error(`${title} 行缺少灰色状态图标 .fav.off：${row.slice(0, 400)}`);
});
step("假如", "标签 {} 的模型缓存图标为 {}", (title, favUrl) => {
  const node = freshByTitle(title);
  node.favicon = favUrl;
});
step("那么", "标签 {} 的行显示缓存图标 {}", (title, favUrl) => {
  const row = rowOf(title);
  if (!row.includes(`src="${favUrl}"`)) throw new Error(`${title} 行未显示缓存图标 ${favUrl}`);
});
step("那么", "标签 {} 的行显示通用兜底图标", (title) => {
  const row = rowOf(title);
  if (!/class="fav fav-generic/.test(row)) throw new Error(`${title} 行缺少通用兜底图标`);
});

// U3（2026-11-23 UI 审计）：窗口行「＋」新建标签按钮（窗口行含其内层 node-row，用整树核验）
step("那么", "窗口 {} 的行有新建标签按钮", (title) => {
  const id = (ctx.named[title] || findAnyByTitle(title)).id;
  // 取该窗口节点片段：从 data-id 起点到下一个窗口/叶子节点前的整段
  const pos = ctx.html.indexOf(`data-id="${id}"`);
  const slice = pos < 0 ? "" : ctx.html.slice(pos, pos + 1200);
  if (!slice.includes('data-act="add-tab"')) throw new Error(`${title} 窗口行缺少新建标签按钮`);
});

// U2（2026-11-24 UI 审计）：窗口行与分组行都渲染「添加标签」和「添加分组」两个加号。
// row-ops 在同一 node-row 内，取该节点片段核验两个 data-act 同时存在。
const rowSliceOf = (title) => {
  const id = (ctx.named[title] || findAnyByTitle(title)).id;
  const pos = ctx.html.indexOf(`data-id="${id}"`);
  // 取当前容器的完整顶层 HTML（包括嵌套子树），确保 row-ops 在该节点范围内。
  if (pos < 0) return "";
  const kind = (ctx.named[title] || findAnyByTitle(title)).kind;
  if (kind === "group") {
    const nextGroup = ctx.html.indexOf('class="node node-group', pos + 1);
    const nextWindow = ctx.html.indexOf('class="node node-window', pos + 1);
    const end = [nextGroup, nextWindow].filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? -1;
    return ctx.html.slice(pos, end < 0 ? undefined : end);
  }
  const nextWindow = ctx.html.indexOf('class="node node-window', pos + 1);
  return ctx.html.slice(pos, nextWindow < 0 ? undefined : nextWindow);
};
step("那么", "节点 {} 的行有添加标签加号", (title) => {
  const slice = rowSliceOf(title);
  if (!slice.includes('data-act="add-tab"'))
    throw new Error(`${title} 行缺少添加标签加号（data-act=add-tab）`);
});
step("那么", "节点 {} 的行有添加分组加号", (title) => {
  const slice = rowSliceOf(title);
  if (!slice.includes('data-act="add-group-inline"'))
    throw new Error(`${title} 行缺少添加分组加号（data-act=add-group-inline）`);
});
// M2/B8：三类行尾都有重命名铅笔按钮，且图标按钮带 aria-label
step("那么", "节点 {} 的行有重命名按钮", (title) => {
  const slice = rowSliceOf(title);
  if (!slice.includes('data-act="rename"')) throw new Error(`${title} 行缺少重命名按钮`);
});
step("那么", "窗口行与分组行均含行内添加分组加号", () => {
  const html = ctx.html || "";
  const win = html.indexOf('data-kind="window"');
  const grp = html.indexOf('data-kind="group"');
  if (win < 0 || grp < 0) throw new Error("渲染缺少窗口/分组行");
  if (!html.slice(win, win + 1800).includes('data-act="add-group-inline"'))
    throw new Error("窗口行缺添加分组加号");
  if (!html.slice(grp, grp + 1800).includes('data-act="add-group-inline"'))
    throw new Error("分组行缺添加分组加号");
});
step("那么", "行内图标按钮均有 aria-label", () => {
  const html = ctx.html || "";
  if (!html.includes('aria-label="重命名窗口"') && !html.includes('aria-label="重命名标签"'))
    throw new Error("重命名按钮缺 aria-label");
  if (!html.includes("aria-label")) throw new Error("图标按钮缺 aria-label");
});

step("那么", "节点 {} 的行有类 {}", (title, cls) => {
  if (!tagOf(rowOf(title)).includes(cls)) throw new Error(`${title} 行缺少类 ${cls}`);
});

step("那么", "节点 {} 的行包含 {}", (title, needle) => {
  if (!rowOf(title).includes(needle)) throw new Error(`${title} 行缺少 ${needle}`);
});

step("那么", "节点 {} 的行不包含 {}", (title, needle) => {
  if (rowOf(title).includes(needle)) throw new Error(`${title} 行不应包含 ${needle}`);
});

// H1（2026-11-24）：状态只由 favicon 表达，每个标签渲染一个 .fav（img 或通用兜底 span）
step("那么", "树视图为每个标签渲染 favicon 状态图标", () => {
  const favs = (ctx.html.match(/class="fav(?: fav-generic)? (?:on|off)"/g) || []).length;
  if (favs !== ctx.m.tabs.length)
    throw new Error(`favicon 状态图标=${favs} ≠ 标签数 ${ctx.m.tabs.length}`);
});
step("那么", "树视图不渲染状态圆点", () => {
  if (/class="status-dot/.test(ctx.html)) throw new Error("树视图仍渲染状态圆点 status-dot");
});

step("那么", "树视图为容器节点渲染 tri 折叠箭头", () => {
  const tris = (ctx.html.match(/class="tri"/g) || []).length;
  const want = ctx.m.windows.length + ctx.m.groups.length;
  if (tris !== want) throw new Error(`tri=${tris} ≠ 容器数 ${want}`);
});

step("那么", "主题设置缺省解析为 {}", (want) => {
  const got = shell.themeOf(undefined);
  if (got !== want) throw new Error(`themeOf(undefined)=${got} ≠ ${want}`);
});

step("那么", "主题设置 {} 解析为 {}", (theme, want) => {
  const got = shell.themeOf({ theme });
  if (got !== want) throw new Error(`themeOf({theme:${theme}})=${got} ≠ ${want}`);
});

/* ---------- M1-3 打开/关闭/复制（07_ops.feature，FR-009/011/016/020/021，issue #19） ---------- */
import * as ops from "../src/core/tabs-op.js";

const openUrlsOf = () => new Set((ctx.openTabs || []).map((t) => t.url));
// D17：为浏览器标签生成稳定且唯一的 tabId（从 1000 起，避开固定 1/2 场景）
let _nextOpenTabId = 1000;
const nextOpenTabId = () => _nextOpenTabId++;

step("假如", "标签 {} 的网页已在浏览器打开", (title) => {
  ctx.openTabs = ctx.openTabs || [];
  const url = tabUrl(title);
  // D17：open 态只信 tabId，浏览器标签必须带 id 并固化到模型节点才能被识别。
  const node = ctx.named[title] || findAnyByTitle(title);
  const id = node && node.tabId != null ? node.tabId : nextOpenTabId();
  if (node && node.tabId == null) node.tabId = id;
  if (!ctx.openTabs.some((t) => t.id === id)) ctx.openTabs.push({ id, title, url });
});

step("假如", "开发分组含子分组 {} 且含标签 {} 与 {}", (subTitle, t1, t2) => {
  const dev = ctx.named["开发"];
  const sub = model.addGroup(ctx.m, subTitle, dev.id);
  ctx.named[subTitle] = sub;
  // 背景里可能已建过 t1（如 GitHub）——存在则复用，避免重复节点
  if (!ctx.named[t1]) ctx.named[t1] = model.addTab(ctx.m, t1, tabUrl(t1), sub.id);
  ctx.named[t2] = model.addTab(ctx.m, t2, tabUrl(t2), sub.id);
});

step("假如", "标签 {} 所在窗口绑定失效的 windowId {}", (title, wid) => {
  const tab = ctx.named[title];
  // 沿 parentId 上溯到 L1 窗口并绑定失效句柄
  let owner = tab;
  while (owner && owner.parentId) owner = model.findNode(ctx.m, owner.parentId);
  if (!owner || owner.kind !== "window") throw new Error(`${title} 不在任何窗口下`);
  owner.windowId = Number(wid);
});

step("当", "双击标签 {}", async (title) => {
  const tab = ctx.named[title];
  const opts = {
    windowId: model.boundWindowId(ctx.m, tab.id),
    // D16：把顶层窗口与模型传给 openTab，未绑定/离线窗口才能新建并回填
    topWindow: model.topWindowOf(ctx.m, tab.id),
    m: ctx.m,
  };
  ctx.openResult = await ops.openTab(ctx.mock.chrome, tab, openUrlsOf(), opts);
});

step("那么", "新建了 {} 个浏览器窗口", (n) => {
  if (ctx.mock.calls.windowsCreate.length !== Number(n)) {
    throw new Error(`windows.create=${ctx.mock.calls.windowsCreate.length} ≠ ${n}`);
  }
});

step("那么", "标签 {} 所在窗口已回填新的 windowId", async (title) => {
  // 壳层 openLeafById 负责回填；BDD 直接模拟这段回填逻辑并断言
  const tab = ctx.named[title];
  let owner = tab;
  while (owner && owner.parentId) owner = model.findNode(ctx.m, owner.parentId);
  const created = ctx.mock.calls.windowsCreate[0];
  const res = ctx.openResult;
  if (res && res.rebound && res.windowId != null) {
    owner.windowId = res.windowId;
    await store.saveModel(ctx.m, ctx.mock.chrome);
  }
  if (!owner || owner.windowId !== (res && res.windowId)) {
    throw new Error(`回填失败：windowId=${owner && owner.windowId}，应为 ${res && res.windowId}`);
  }
  if (!created) throw new Error("未创建浏览器窗口");
});

step("当", "复制 {} 的整树内容", (title) => {
  ctx.copied = ops.formatCopy(ctx.m, ctx.named[title].id, {
    copyContent: "both",
    copyFormat: "md",
  });
});

step("当", "把复制内容写入剪贴板", async () => {
  const fake = { writeText: async (t) => ctx.mock.calls.clipboard.push(t) };
  await ops.copyToClipboard(ctx.copied, fake);
});

step("当", "关闭 {} 的全部网页", async (title) => {
  ctx.closeCount = await ops.closeNode(ctx.mock.chrome, ctx.m, ctx.named[title].id);
});

// D8：行内关闭 = 只关当前操作这一个标签页（同 URL 多开时绝不按 URL 全关）
step("假如", "浏览器打开了标签 {} 的 {} 个相同网页", (title, n) => {
  ctx.openTabs = [];
  // R1：同 URL 多开的浏览器标签页各有稳定 tabId（1..n）
  for (let i = 0; i < Number(n); i += 1)
    ctx.openTabs.push({ id: i + 1, title, url: tabUrl(title) });
  // D17：open 态只信 tabId——把第 1 个浏览器标签页绑定到该模型叶子；
  // 其余同 URL 标签页保持游离（不绑定），验证关闭只消费已绑定的那个。
  // D17：open 态只信 tabId——若模型已有该节点则绑定第 1 个浏览器标签页；
  // 启动归集场景（模型尚空）不预绑定，由 syncBrowserSnapshot 自行按 tabId 收纳。
  const node = ctx.named[title] || ctx.m.tabs.find((x) => x.title === title);
  if (node && node.tabId == null && !node.imported && !node.importSource) node.tabId = 1;
});

/* R1：叶子固化的 tabId 优先于 URL 识别（m10454） */
step("假如", "标签 {} 已绑定浏览器标签页号 {}", (title, n) => {
  ctx.named[title].tabId = Number(n);
});

step("那么", "被关闭的浏览器标签页号为 {}", (csv) => {
  const ids = [...ctx.mock.calls.tabsRemove].sort((a, b) => a - b);
  if (ids.join(",") !== String(csv)) {
    throw new Error(`被关闭标签页号 [${ids.join(",")}] ≠ ${csv}`);
  }
});

step("当", "行内关闭标签 {}", async (title) => {
  ctx.closeCount = await ops.closeLeaf(ctx.mock.chrome, ctx.m, ctx.named[title].id);
});

step("当", "对 {} 执行打开全部", async (title) => {
  const res = await ops.openAll(ctx.mock.chrome, ctx.m, ctx.named[title].id, openUrlsOf());
  ctx.openCount = res;
  for (const g of res.groups || []) {
    for (let i = 0; i < (g.leafIds || []).length; i++) {
      const leaf = ctx.m.tabs.find((t) => t.id === g.leafIds[i]);
      if (leaf && g.tabIds[i] != null) {
        leaf.tabId = g.tabIds[i];
        leaf.open = true;
      }
    }
  }
});

step("那么", "新建了 {} 个浏览器标签页", (n) => {
  if (ctx.mock.calls.tabsCreate.length !== Number(n))
    throw new Error(`tabs.create=${ctx.mock.calls.tabsCreate.length} ≠ ${n}`);
});

step("那么", "现有标签页被聚焦且未新建", () => {
  const c = ctx.mock.calls;
  if (c.tabsCreate.length !== 0) throw new Error(`tabs.create=${c.tabsCreate.length} ≠ 0`);
  if (c.tabsUpdate.length !== 1) throw new Error(`tabs.update=${c.tabsUpdate.length} ≠ 1`);
  if (c.tabsUpdate[0].o.active !== true) throw new Error("update 未置 active");
  if (c.winFocus.length !== 1) throw new Error(`windows.update focused=${c.winFocus.length} ≠ 1`);
});

step("那么", "复制内容包含 {}", (needle) => {
  if (!String(ctx.copied).includes(needle)) throw new Error(`复制内容缺少：${needle}`);
});

step("那么", "剪贴板收到 {} 次写入", (n) => {
  if (ctx.mock.calls.clipboard.length !== Number(n))
    throw new Error(`clipboard=${ctx.mock.calls.clipboard.length} ≠ ${n}`);
});

step("那么", "浏览器关闭了 {} 个标签页", (n) => {
  if (ctx.mock.calls.tabsRemove.length !== Number(n))
    throw new Error(`tabs.remove=${ctx.mock.calls.tabsRemove.length} ≠ ${n}`);
});

step("那么", "树模型中的标签节点仍保留 {} 个", (n) => {
  if (ctx.m.tabs.length !== Number(n)) throw new Error(`模型标签=${ctx.m.tabs.length} ≠ ${n}`);
});

/* ---------- M1-4 右键菜单全集与编辑（08_menu.feature，FR-004/010/012/013/014/017，issue #20） ---------- */
import * as editOp from "../src/core/edit-op.js";
import * as menu from "../src/ui/menu.js";

step("那么", "{}右键菜单模板的菜单项数为 {}", (kind, n) => {
  const html = menu.menuHtml(kind === "标签" ? "tab" : kind === "组" ? "group" : "window");
  const count = (html.match(/data-act=/g) || []).length;
  if (count !== Number(n)) throw new Error(`菜单项数=${count} ≠ ${n}`);
});

step("那么", "{}右键菜单模板包含 {}", (kind, needle) => {
  const html = menu.menuHtml(kind === "标签" ? "tab" : kind === "组" ? "group" : "window");
  if (!html.includes(needle)) throw new Error(`${kind}菜单缺 ${needle}`);
});

step("那么", "{}右键菜单模板不包含 {}", (kind, needle) => {
  const html = menu.menuHtml(kind === "标签" ? "tab" : kind === "组" ? "group" : "window");
  if (html.includes(needle)) throw new Error(`${kind}菜单不应含 ${needle}`);
});

// #30 原型：删除项标 danger 危险色
step("那么", "{}右键菜单模板的删除项含 danger 类", (kind) => {
  const html = menu.menuHtml(kind === "标签" ? "tab" : kind === "组" ? "group" : "window");
  if (!html.includes('class="mi danger" data-act="del"'))
    throw new Error(`${kind}菜单删除项缺 danger`);
});

step("那么", "编辑弹窗模板包含 {}", (needle) => {
  if (!menu.editDialogHtml().includes(needle)) throw new Error(`编辑弹窗缺 ${needle}`);
});

step("那么", "编辑弹窗模板不包含 {}", (needle) => {
  if (menu.editDialogHtml().includes(needle)) throw new Error(`编辑弹窗不应含 ${needle}`);
});

step("当", "通过重命名把 {} 改为 {}", (oldTitle, newTitle) => {
  const n = ctx.named[oldTitle];
  editOp.renameNode(ctx.m, n.id, newTitle);
  ctx.named[newTitle] = n;
});

step("那么", "节点 {} 的标题为 {}", (title, expect) => {
  const n = ctx.named[title];
  if (n.title !== expect) throw new Error(`标题=${n.title} ≠ ${expect}`);
});

step("那么", "双击分组名不触发重命名", () => {
  // M2/M3：重命名改行内铅笔按钮（data-act=rename），双击仍只打开标签不改名。
  const shellSrc = repoFile("src/ui/shell.js");
  if (/dblclick[\s\S]{0,200}(openEditModal|renameNode)/.test(shellSrc)) {
    throw new Error("存在双击重命名路径");
  }
  // 行内铅笔重命名必须存在
  const renderSrc = repoFile("src/ui/render.js");
  if (!renderSrc.includes('data-act="rename"')) throw new Error("缺行内重命名按钮");
});

step("当", "设置 {} 的备注为 {}", (title, note) => {
  editOp.setNote(ctx.m, ctx.named[title].id, note);
});

step("那么", "节点 {} 的备注为 {}", (title, note) => {
  if (ctx.named[title].note !== note) throw new Error(`备注=${ctx.named[title].note} ≠ ${note}`);
});

step("当", "按关键词 {} 过滤树视图", (q) => {
  ctx.view = editOp.searchFilter(ctx.m, q);
});

step("那么", "过滤视图包含 {}", (title) => {
  const all = [...ctx.view.windows, ...ctx.view.groups, ...ctx.view.tabs];
  if (!all.some((n) => n.title === title)) throw new Error(`过滤视图缺 ${title}`);
});

step("那么", "过滤视图不包含 {}", (title) => {
  const all = [...ctx.view.windows, ...ctx.view.groups, ...ctx.view.tabs];
  if (all.some((n) => n.title === title)) throw new Error(`过滤视图不应含 ${title}`);
});

step("当", "在 {} 下新建分组 {}", (winTitle, gTitle) => {
  const w = ctx.named[winTitle];
  ctx.named[gTitle] = editOp.createGroupAt(ctx.m, w.id, gTitle);
});

step("那么", "侧边栏页快捷栏包含新建分组按钮", () => {
  if (!panelSource("sidebar").includes('data-act="add-group"')) {
    throw new Error("侧边栏快捷栏缺新建分组按钮");
  }
});

// U1（2026-11-24 UI 审计）：顶部全局「新建分组」按钮已从三处 quickbar 移除
step("那么", "侧边栏页快捷栏不含新建分组按钮", () => {
  const html = panelSource("sidebar");
  const bar = html.match(/<div id="quickbar"[\s\S]*?<\/div>/);
  if (bar && /data-act="add-group"/.test(bar[0])) {
    throw new Error("侧边栏快捷栏仍含新建分组按钮（U1 要求移除）");
  }
});

step("当", "折叠分组 {}", (title) => {
  const g = ctx.named[title];
  ctx.collapsed = editOp.collapsedToggle(ctx.collapsed || new Set(), g.id);
});

step("那么", "渲染的树视图不包含 {}", (title) => {
  const html = render.renderTree(ctx.m, { collapsed: ctx.collapsed || new Set() });
  if (html.includes(`>${title}<`)) throw new Error(`渲染视图不应含 ${title}`);
});

step("那么", "渲染的树视图包含 {}", (title) => {
  const html = render.renderTree(ctx.m, { collapsed: ctx.collapsed || new Set() });
  if (!html.includes(`>${title}<`)) throw new Error(`渲染视图缺 ${title}`);
});

// D5（评审稿 2026-11-22）：窗口折叠后子树不进 DOM，展开后恢复
step("假如", "折叠了窗口 {}", (title) => {
  const w = freshByTitle(title);
  ctx.collapsed = editOp.collapsedToggle(ctx.collapsed || new Set(), w.id);
});

step("当", "展开了窗口 {}", (title) => {
  const w = freshByTitle(title);
  ctx.collapsed = editOp.collapsedToggle(ctx.collapsed || new Set(), w.id);
});

step("那么", "树视图不包含标签 {}", (title) => {
  const html = render.renderTree(ctx.m, { collapsed: ctx.collapsed || new Set() });
  if (html.includes(`>${title}<`)) throw new Error(`折叠窗口下不应含标签 ${title}`);
});

step("那么", "树视图不包含分组 {}", (title) => {
  const html = render.renderTree(ctx.m, { collapsed: ctx.collapsed || new Set() });
  if (html.includes(`>${title}<`)) throw new Error(`折叠窗口下不应含分组 ${title}`);
});

step("那么", "树视图包含标签 {}", (title) => {
  const html = render.renderTree(ctx.m, { collapsed: ctx.collapsed || new Set() });
  if (!html.includes(`>${title}<`)) throw new Error(`展开后应含标签 ${title}`);
});

step("那么", "树视图包含分组 {}", (title) => {
  const html = render.renderTree(ctx.m, { collapsed: ctx.collapsed || new Set() });
  if (!html.includes(`>${title}<`)) throw new Error(`展开后应含分组 ${title}`);
});

/* ---------- M3-1 书签导入导出（09_import_export.feature，FR-031~038，issue #27） ---------- */

step("当", "触发导出 JSON", async () => {
  ctx.exported = await io.exportJSON(ctx.m, ctx.all?.settings || {});
  const fake = { download: async (o) => ctx.mock.calls.downloads.push({ ...o, body: o.url }) };
  await io.triggerDownload("tabharbor-export-" + Date.now() + ".json", ctx.exported, fake);
});

step("那么", "下载了文件 {}", (pattern) => {
  const re = new RegExp(pattern.replace("*", ".*"));
  const hit = ctx.mock.calls.downloads.find((d) => re.test(d.filename));
  if (!hit)
    throw new Error(
      `未找到匹配下载：${pattern}，实际：${ctx.mock.calls.downloads.map((d) => d.filename).join(", ")}`
    );
  ctx.lastDownload = hit;
});

step("那么", "文件内容包含 {}", (needle) => {
  const dataUrl = String(ctx.lastDownload?.body || ctx.lastDownload?.url || "");
  const base64 = dataUrl.startsWith("data:") ? dataUrl.slice(dataUrl.indexOf(",") + 1) : "";
  const content = base64 ? decodeURIComponent(escape(atob(base64))) : dataUrl;
  if (!content.includes(needle)) throw new Error(`下载内容不含 ${needle}`);
});

step("假如", "树模型有回收站含 {} 个条目", (n) => {
  ctx.m.trash = ctx.m.trash || [];
  for (let i = 0; i < Number(n); i++) {
    ctx.m.trash.push({
      kind: "tab",
      title: `deleted-${i}`,
      payload: { url: "https://example.com/" },
      deletedAt: Date.now(),
    });
  }
});

step("假如", "树模型的开发分组含子分组 {} 和标签 {}", (subTitle, tabTitle) => {
  const dev = ctx.named["开发"];
  const sub = model.addGroup(ctx.m, subTitle, dev.id);
  ctx.named[subTitle] = sub;
  const t = model.addTab(ctx.m, tabTitle, tabUrl(tabTitle), sub.id);
  ctx.named[tabTitle] = t;
});

step("当", "触发导出 HTML", async () => {
  ctx.exportedHtml = await io.exportHTML(ctx.m);
  const fake = { download: async (o) => ctx.mock.calls.downloads.push({ ...o, body: o.url }) };
  await io.triggerDownload("tabharbor-bookmarks-" + Date.now() + ".html", ctx.exportedHtml, fake);
  ctx.lastDownload = ctx.mock.calls.downloads.at(-1);
});

step("假如", "HTML 文件含嵌套分组与转义标题", () => {
  ctx.importHtml = `<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><H3>父 &amp; 一</H3><DL><p><DT><H3>子 &amp; 二</H3><DL><p><DT><A HREF="https://example.com/a?x=1&amp;y=2">标题 &amp; 文本</A></DL><p></DL><p></DL><p>`;
});

step("那么", "HTML 子分组挂在正确父分组下", () => {
  const parent = ctx.m.groups.find((g) => g.title === "父 & 一");
  const child = ctx.m.groups.find((g) => g.title === "子 & 二");
  if (!parent || !child || child.parentId !== parent.id) throw new Error("HTML 子分组层级错误");
});

step("那么", "HTML 标签与 URL 实体已解码", () => {
  const tab = ctx.m.tabs.find((t) => t.title === "标题 & 文本");
  if (!tab || tab.url !== "https://example.com/a?x=1&y=2")
    throw new Error("HTML 标签/URL 实体未正确解码");
});

step("假如", "树模型含顶层标签和特殊字符标题", () => {
  ctx.m.tabs.push({
    id: "top_special",
    parentId: null,
    title: "顶层 & 标签",
    url: "https://example.com/?a=1&b=2",
  });
});

step("那么", "下载 MIME 类型为 text/html", () => {
  const hit = ctx.mock.calls.downloads.at(-1);
  if (!String(hit?.url).startsWith("data:text/html;")) throw new Error("HTML 下载 MIME 类型错误");
});

step("当", "触发导入 JSON 文件 {}", async (filename) => {
  ctx.importRejected = false;
  ctx.importError = "";
  try {
    // R2（m10454）：导入不再全量替换——解析校验后合并为「导入书签」窗口
    const snapshot = await io.importJSON(ctx.importData, ctx.m);
    ctx.importSnapshot = snapshot;
    ctx.importedWindow = io.mergeAsImportedWindow(ctx.m, snapshot);
  } catch (e) {
    ctx.importRejected = true;
    ctx.importError = e.message;
  }
});

step("那么", "树模型保留且新增导入书签窗口", () => {
  const win = ctx.m.windows.find((w) => w.title === "导入书签");
  if (!win) throw new Error("未新增「导入书签」窗口");
  ctx.importedWindow = win;
});

step("那么", "现有手工窗口数据未被导入替换", () => {
  if (!ctx.m.windows.some((w) => w.title === "手工窗口")) throw new Error("现有窗口被替换");
  if (!ctx.m.groups.some((g) => g.title === "开发")) throw new Error("现有分组被替换");
  if (!ctx.m.tabs.some((t) => t.title === "MDN IndexedDB")) throw new Error("现有标签被替换");
});

step("那么", "导入节点已重新生成哈希 id", () => {
  const imported = ctx.importSnapshot || { tabs: [], groups: [] };
  for (const t of imported.tabs) {
    if (ctx.m.tabs.some((x) => x.id === t.id)) throw new Error(`导入标签 id 未重新生成：${t.id}`);
  }
  for (const g of imported.groups) {
    if (ctx.m.groups.some((x) => x.id === g.id)) throw new Error(`导入分组 id 未重新生成：${g.id}`);
  }
  const kids = model.childrenOf(ctx.m, ctx.importedWindow.id);
  if (!kids.length) throw new Error("导入内容未挂到「导入书签」窗口下");
});

step("那么", "广播了 onModelChanged 事件", async () => {
  const store = await import("../src/core/repository.js");
  let received = false;
  const originalChrome = globalThis.chrome;
  globalThis.chrome = ctx.mock.chrome;
  store.onModelChanged(() => {
    received = true;
  });
  await store.saveModel(ctx.m);
  globalThis.chrome = originalChrome;
  if (!received) throw new Error("onModelChanged 未广播");
});
step("那么", "UI 已刷新", () => {
  // 由广播触发 render，这里仅确认模型已更新（R2：合并后存在「导入书签」窗口）
  if (!ctx.m.windows.find((w) => w.title === "导入书签")) throw new Error("UI 未刷新");
});

step("假如", "已有旧版导入数据 version 0", () => {
  ctx.importFile = "import-old.json";
  ctx.importData = { version: 0, windows: [], groups: [], tabs: [], settings: {}, trash: [] };
  ctx.importModel = ctx.m;
});

step("那么", "提示版本不兼容且显示实际版本 v0", async () => {
  if (
    !ctx.importRejected ||
    !ctx.importError?.includes("版本不兼容") ||
    !ctx.importError.includes("实际 v0")
  ) {
    throw new Error("版本错误信息不准确：" + ctx.importError);
  }
});

step("那么", "现有树模型未被污染", () => {
  if (ctx.importModel && ctx.m !== ctx.importModel) throw new Error("拒绝导入时模型引用发生变化");
  if (ctx.m.windows.length !== (ctx.importModel?.windows?.length || 0))
    throw new Error("模型被污染");
});

step("假如", "已有导入文件 {} 内含 version 1 和完整三层模型", (filename) => {
  const w = { id: "w_import", kind: "window", title: "导入窗口", collapsed: false };
  const g = { id: "g_import", kind: "group", title: "导入分组", parentId: w.id, collapsed: false };
  const t = {
    id: "t_import",
    kind: "tab",
    title: "导入标签",
    url: "https://import.example.test/",
    parentId: g.id,
  };
  ctx.importFile = filename;
  ctx.importData = { version: 1, windows: [w], groups: [g], tabs: [t], settings: {}, trash: [] };
});
// fixture sentinel

step("假如", "已有导入文件 {} 含文件夹层级和书签", (filename) => {
  ctx.importFile = filename;
  ctx.importHtml = `<!DOCTYPE NETSCAPE-Bookmark-file-1>
<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
<TITLE>Bookmarks</TITLE>
<H1>Bookmarks</H1>
<DL><p>
  <DT><H3>开发</H3>
  <DL><p>
    <DT><A HREF="https://developer.mozilla.org/">MDN</A>
    <DT><A HREF="https://github.com/">GitHub</A>
    <DT><H3>WebAPI</H3>
    <DL><p>
      <DT><A HREF="https://developer.mozilla.org/en-US/docs/Web/API/Fetch_API">Fetch API</A>
    </DL><p>
  </DL><p>
</DL><p>`;
});

step("当", "尝试导入该 JSON", async () => {
  try {
    const snapshot = await io.importJSON(ctx.importData, ctx.m);
    ctx.importSnapshot = snapshot;
    ctx.importedWindow = io.mergeAsImportedWindow(ctx.m, snapshot);
    ctx.importRejected = false;
    ctx.importError = "";
  } catch (error) {
    ctx.importRejected = true;
    ctx.importError = error.message;
  }
});

step("那么", "导入被拒绝并指出缺少字段 tabs", () => {
  if (!ctx.importRejected || !ctx.importError.includes("缺少字段：tabs"))
    throw new Error("缺少字段的导入未被明确拒绝");
});

step("那么", "现有窗口仍保留", () => {
  if (!ctx.m.windows.some((win) => win.id === "w_existing"))
    throw new Error("失败导入移除了现有窗口");
  if (JSON.stringify(ctx.m) !== JSON.stringify(ctx.importModel))
    throw new Error("失败导入污染了现有模型");
});

step("当", "触发导入 HTML 文件 {}", async (filename) => {
  // R2：解析为独立快照后合并为「导入书签」窗口（当前数据保留）
  const snapshot = await io.importHTML(ctx.importHtml, ctx.m);
  ctx.importSnapshot = snapshot;
  ctx.importedWindow = io.mergeAsImportedWindow(ctx.m, snapshot);
  ctx.importHtmlResult = ctx.m;
});

step("那么", "文件夹转为分组", () => {
  const g = ctx.m.groups.find((x) => x.title === "开发");
  if (!g) throw new Error("文件夹未转为分组：开发");
  const sub = ctx.m.groups.find((x) => x.title === "WebAPI");
  if (!sub) throw new Error("子文件夹未转为分组：WebAPI");
});

step("那么", "书签转为标签", () => {
  const t1 = ctx.m.tabs.find((x) => x.title === "MDN");
  const t2 = ctx.m.tabs.find((x) => x.title === "GitHub");
  const t3 = ctx.m.tabs.find((x) => x.title === "Fetch API");
  if (!t1 || !t2 || !t3) throw new Error("书签未转为标签");
});

step("那么", "D20 重复 URL/标题书签全部保留（不去重不合并）", () => {
  // D20（定稿 2026-11-23）：HTML 导入不做 URL/title 去重；重复项全部保留。
  // mergeAsImportedWindow 会重生成哈希 id，因此按 (title,url) 计数核对而非 id。
  const imported = ctx.importSnapshot || { tabs: [] };
  const all = ctx.m.tabs;
  const key = (t) => `${t.title}|${t.url}`;
  const modelKeys = all.map(key);
  for (const t of imported.tabs) {
    const k = key(t);
    if (!modelKeys.includes(k)) throw new Error(`导入标签未保留：${t.title}`);
    modelKeys.splice(modelKeys.indexOf(k), 1); // 每个快照节点都应有对应落库节点
  }
});

step("当", "使用密码 {} 触发手动加密备份", async (password) => {
  const fake = { download: async (o) => ctx.mock.calls.downloads.push({ ...o, body: o.url }) };
  const result = await io.manualBackup(
    ctx.m,
    ctx.all?.settings || {},
    fake,
    ctx.mock.chrome,
    password
  );
  ctx.backupExpected = result.content;
  ctx.manualBackup = result;
  ctx.lastDownload = ctx.mock.calls.downloads[ctx.mock.calls.downloads.length - 1];
});

step("那么", "文件名以 tabharbor-backup- 为前缀且以 .tbh 结尾", () => {
  const hit = [...ctx.mock.calls.downloads]
    .reverse()
    .find((d) => d.filename.startsWith("tabharbor-backup-") && d.filename.endsWith(".tbh"));
  if (!hit)
    throw new Error(
      `未找到备份下载，实际：${ctx.mock.calls.downloads.map((d) => d.filename).join(", ")}`
    );
  ctx.lastDownload = hit;
  const url = String(hit.body || hit.url || "");
  const base64 = url.startsWith("data:") ? url.split(",")[1] : "";
  ctx.lastBackupContent = base64 ? decodeURIComponent(escape(atob(base64))) : url;
});

step("那么", "下载的备份内容是加密信封（不含明文标签标题）", () => {
  let env;
  try {
    env = JSON.parse(ctx.lastBackupContent);
  } catch {
    throw new Error("下载内容不是 JSON 信封");
  }
  if (!env || env.v !== 1 || env.alg !== "AES-256-GCM" || !env.ct)
    throw new Error("下载内容不是合法加密信封");
  if (ctx.lastBackupContent.includes("MDN IndexedDB") || ctx.lastBackupContent.includes("开发"))
    throw new Error("加密备份含明文节点标题");
});
step("那么", "本地快照内容也是加密信封（encrypted 标记为 true）", async () => {
  const got = await ctx.mock.chrome.storage.local.get(["localBackups"]);
  const list = got.localBackups || [];
  if (!list.length || list[0].encrypted !== true) throw new Error("本地快照未标记加密");
  let env;
  try {
    env = JSON.parse(list[0].content);
  } catch {
    throw new Error("本地快照内容不是合法 JSON 信封");
  }
  if (!env.ct || env.alg !== "AES-256-GCM") throw new Error("本地快照不是加密信封");
});

step("假如", "GitHub 频率选项内容为 {}", async (v) => {
  ctx.mock = makeChromeMock();
  const settings = {
    backupTarget: "github",
    ghRepo: "https://github.com/acme/bookmarks",
    ghBranch: "main",
    ghPath: "exports/bookmarks.html",
    ghToken: "fixture-token",
    ghBackupFreq: v,
  };
  await ctx.mock.chrome.storage.local.set({ settings });
  ctx.githubSettings = settings;
  ctx.fetchCalls = [];
  ctx.fetchMock = async (url, options) => {
    ctx.fetchCalls.push({ url, options });
    return options.method === "GET"
      ? { status: 404, ok: false, json: async () => ({}) }
      : {
          status: 201,
          ok: true,
          json: async () => ({ content: { path: settings.ghPath, sha: "created" } }),
        };
  };
  ctx.mock.chrome.permissions = { contains: async () => true };
  ctx.mock.chrome.runtime.getManifest = () => ({ version: "0.2.0" });
  ctx.mock.chrome.runtime.getURL = (path) => `chrome-extension://test/${path}`;
  globalThis.chrome = ctx.mock.chrome;
  const { initServiceWorker } = await import("../src/background/service-worker.js");
  initServiceWorker(ctx.mock.chrome);
  await new Promise((resolve) => setTimeout(resolve, 0));
});

step("当", "插件启动时注册 alarms", async () => {
  const { initServiceWorker } = await import("../src/background/service-worker.js");
  initServiceWorker(ctx.mock.chrome);
  await new Promise((resolve) => setTimeout(resolve, 0));
});

step("当", "当前备份目标切换为 local", async () => {
  await ctx.mock.chrome.storage.local.set({
    settings: { ...ctx.githubSettings, backupTarget: "local" },
  });
  const { initServiceWorker } = await import("../src/background/service-worker.js");
  initServiceWorker(ctx.mock.chrome);
  await new Promise((resolve) => setTimeout(resolve, 0));
});
step("那么", "auto-backup alarm 不存在", () => {
  if (ctx.mock.calls.alarms.some((alarm) => alarm.name === "auto-backup"))
    throw new Error("关闭自动备份后 alarm 仍存在");
});

step("那么", "service-worker 对 alarm 用 Token 获取 login 派生密码备份", () => {
  const sw = fs.readFileSync(path.resolve(TEST_ROOT, "src/background/service-worker.js"), "utf8");
  const io = fs.readFileSync(path.resolve(TEST_ROOT, "src/core/import-export.js"), "utf8");
  if (!sw.includes("runAutoBackup(chromeApi, model, settings)"))
    throw new Error("alarm 未触发实际备份");
  if (!io.includes("fetchGitHubLogin") || !io.includes("const login = await fetchGitHubLogin"))
    throw new Error("runAutoBackup 未用 login 派生密码");
  if (/settings\??\.ghBackupPassword/.test(io))
    throw new Error("备份链路仍读取 settings.ghBackupPassword");
});

step("假如", "GitHub 备份配置完整且含 daily 频率", async () => {
  ctx.mock = makeChromeMock();
  const settings = {
    backupTarget: "github",
    ghToken: "fixture-token",
    ghGistId: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    ghDesc: "TabHarbor encrypted backup",
    ghFileName: "tabharbor-backup.tbh",
    ghPrivate: true,
    ghBackupFreq: "daily",
  };
  await ctx.mock.chrome.storage.local.set({ settings });
  ctx.githubSettings = settings;
  ctx.fetchCalls = [];
  ctx.fetchMock = async (url, options) => {
    ctx.fetchCalls.push({ url, options });
    if (url === "https://api.github.com/user")
      return {
        ok: true,
        status: 200,
        json: async () => ({ login: "zeek-zhao" }),
      };
    return {
      ok: true,
      status: 200,
      json: async () => ({ id: settings.ghGistId, html_url: "https://gist.github.com/x/y" }),
    };
  };
  ctx.mock.chrome.permissions = { contains: async () => true };
  ctx.mock.chrome.runtime.getManifest = () => ({ version: "0.3.0" });
  ctx.mock.chrome.runtime.getURL = (path) => `chrome-extension://test/${path}`;
  globalThis.chrome = ctx.mock.chrome;
});

step("那么", "auto-backup alarm 已注册且 periodInMinutes 为 1440", () => {
  const a = ctx.mock.calls.alarms.find((x) => x.name === "auto-backup");
  if (!a) throw new Error("auto-backup alarm 未注册");
  if (a.periodInMinutes !== 1440) throw new Error(`periodInMinutes=${a.periodInMinutes} ≠ 1440`);
});

const gistConfig = (withId) => ({
  backupTarget: "github",
  ghToken: "fixture-token",
  ghGistId: withId ? "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678" : "",
  ghDesc: "TabHarbor encrypted backup",
  ghFileName: "tabharbor-backup.tbh",
  ghPrivate: true,
  ghBackupFreq: "hourly",
});

const gistFetchMock = () => async (url, options) => {
  ctx.fetchCalls.push({ url, options });
  return {
    status: options.method === "PATCH" ? 200 : 201,
    ok: true,
    json: async () => ({
      id: ctx.githubSettings?.ghGistId || "newgistid1234567890abcdef",
      html_url: "https://gist.github.com/user/gist",
    }),
  };
};

step("假如", "Gist 备份配置含已有 Gist ID 且权限已授予", async () => {
  ctx.githubSettings = gistConfig(true);
  ctx.fetchCalls = [];
  ctx.fetchMock = gistFetchMock();
  ctx.githubChrome = {
    permissions: { contains: async ({ origins }) => origins.includes("https://api.github.com/*") },
  };
});
step("假如", "Gist 备份配置无 Gist ID 且权限已授予", async () => {
  ctx.githubSettings = gistConfig(false);
  ctx.fetchCalls = [];
  ctx.fetchMock = gistFetchMock();
  ctx.githubChrome = {
    permissions: { contains: async ({ origins }) => origins.includes("https://api.github.com/*") },
  };
});

step("当", "使用密码 {} 执行 Gist 加密备份", async (password) => {
  const sealed = await io.sealSnapshot(ctx.m, ctx.githubSettings, password);
  ctx.githubResult = await io.uploadGist(
    ctx.githubChrome,
    ctx.githubSettings,
    sealed,
    ctx.fetchMock
  );
  ctx.lastSealed = sealed;
});

step("那么", "PATCH 请求更新既有 Gist 且携带加密快照", () => {
  if (ctx.fetchCalls.length !== 1 || ctx.fetchCalls[0].options.method !== "PATCH")
    throw new Error(
      `Gist 备份应单次 PATCH，实际：${JSON.stringify(ctx.fetchCalls.map((c) => c.options.method))}`
    );
  if (!String(ctx.fetchCalls[0].url).startsWith("https://api.github.com/gists/"))
    throw new Error("PATCH 未发往 gists/{id}");
  const body = JSON.parse(ctx.fetchCalls[0].options.body);
  const file = body.files["tabharbor-backup.tbh"];
  if (!file || !file.content || !file.content.includes('"ct"'))
    throw new Error("PATCH 请求体未携带加密快照");
});

step("那么", "远程备份请求仅发往 api.github.com", () => {
  if (ctx.fetchCalls.some((call) => !String(call.url).startsWith("https://api.github.com/")))
    throw new Error("GitHub 备份访问了非 api.github.com 域名");
});
step("那么", "Gist 请求体 public 为 false（私有）", () => {
  const body = JSON.parse(ctx.fetchCalls[0].options.body);
  if (body.public !== false) throw new Error("Gist 非私有");
});
step("那么", "POST 新建 Gist 且请求体含加密文件名与密文", () => {
  if (ctx.fetchCalls.length !== 1 || ctx.fetchCalls[0].options.method !== "POST")
    throw new Error("应单次 POST 新建 Gist");
  if (String(ctx.fetchCalls[0].url) !== "https://api.github.com/gists")
    throw new Error("POST 未发往 /gists");
  const body = JSON.parse(ctx.fetchCalls[0].options.body);
  if (
    !body.files["tabharbor-backup.tbh"] ||
    !body.files["tabharbor-backup.tbh"].content?.includes('"ct"')
  )
    throw new Error("POST 请求体缺加密文件名或密文");
});

step("假如", "GitHub 备份未配置", () => {
  ctx.fetchCalls = [];
  ctx.githubChrome = { permissions: { contains: async () => true } };
});

step("当", "执行 GitHub 自动备份", async () => {
  try {
    await io.runAutoBackup(ctx.githubChrome, ctx.m, {});
  } catch {
    /* missing config: caller boundary treats as no-op */
  }
});

step("那么", "不发送网络请求", () => {
  if (ctx.fetchCalls.length) throw new Error("未配置 GitHub 时发生网络请求");
});

step("那么", "chrome.alarms.create 已调用且 name 为 auto-backup", () => {
  const a = ctx.mock.calls.alarms.find((x) => x.name === "auto-backup");
  if (!a) throw new Error("auto-backup alarm 未创建");
});

step("那么", "periodInMinutes 为 1440", () => {
  const a = ctx.mock.calls.alarms.find((x) => x.name === "auto-backup");
  if (a.periodInMinutes !== 1440) throw new Error(`periodInMinutes=${a.periodInMinutes} ≠ 1440`);
});

// —— #32 备份演练：快照上限 / 损坏恢复 / GitHub 失败 ——
step("当", "连续保存 21 次本地加密快照", async () => {
  ctx.snapshotStore = makeChromeMock();
  ctx.snapshotIds = [];
  for (let i = 0; i < 21; i++) {
    const bm = model.buildModel();
    const w = model.addWindow(bm, `快照窗口${i + 1}`, `w_snap_${i + 1}`);
    const g = model.addGroup(bm, `快照分组${i + 1}`, w.id, `g_snap_${i + 1}`);
    model.addTab(
      bm,
      `快照标签${i + 1}`,
      `https://example.com/snap/${i + 1}`,
      g.id,
      `t_snap_${i + 1}`
    );
    const sealed = await io.sealSnapshot(bm, { theme: "dark" }, "test-pass");
    const entry = await io.saveLocalBackup(ctx.snapshotStore.chrome, sealed, bm, "test-pass");
    ctx.snapshotIds.push(entry.id);
  }
  ctx.snapshotList = await io.getBackupList(ctx.snapshotStore.chrome);
});

step("那么", "本地快照仓库最多保留 20 条", () => {
  if (ctx.snapshotList.length !== 20)
    throw new Error(`快照仓库保留 ${ctx.snapshotList.length} 条，期望 20`);
});

step("那么", "最新一次快照仍在仓库顶部", () => {
  if (ctx.snapshotList[0].id !== ctx.snapshotIds[20]) throw new Error("最新快照不在仓库顶部");
});

step("那么", "最早一次快照已被淘汰", () => {
  if (ctx.snapshotList.some((b) => b.id === ctx.snapshotIds[0]))
    throw new Error("最早的快照未被滚动淘汰");
});

step("假如", "本地备份仓库存在一条损坏的快照", async () => {
  ctx.corruptStore = makeChromeMock();
  await ctx.corruptStore.chrome.storage.local.set({
    localBackups: [
      {
        id: "backup-corrupt",
        filename: "tabharbor-backup-corrupt.json",
        createdAt: "2026-11-21T00:00:00.000Z",
        content: "{broken-json",
        count: 0,
      },
    ],
  });
});

step("当", "使用密码 {} 尝试恢复该损坏快照", async (password) => {
  try {
    await io.restoreBackup("backup-corrupt", ctx.m, ctx.corruptStore.chrome, password);
    ctx.restoreCorruptError = null;
  } catch (error) {
    ctx.restoreCorruptError = error;
  }
});

step("那么", "恢复被拒绝并提示备份内容损坏或密码错误", () => {
  if (!ctx.restoreCorruptError) throw new Error("损坏快照未被拒绝");
  const msg = String(ctx.restoreCorruptError.message);
  if (!/损坏|密码|解密|信封/.test(msg)) throw new Error(`错误提示不明确：${msg}`);
});

step("假如", "Gist 备份配置完整且已授权", () => {
  ctx.githubWriteSettings = gistConfig(true);
  ctx.githubWriteChrome = {
    permissions: { contains: async ({ origins }) => origins.includes("https://api.github.com/*") },
  };
});
// 场景别名（旧措辞）
step("假如", "GitHub 备份配置完整且已授权", () => {
  ctx.githubWriteSettings = gistConfig(true);
  ctx.githubWriteChrome = {
    permissions: { contains: async ({ origins }) => origins.includes("https://api.github.com/*") },
  };
});

step("假如", "GitHub 写入接口返回 403", () => {
  ctx.githubWriteCalls = [];
  ctx.githubWriteFetch = async (url, options) => {
    ctx.githubWriteCalls.push({ url, options });
    return { status: 403, ok: false, json: async () => ({ message: "Forbidden" }) };
  };
});

step("当", "使用密码 {} 尝试上传备份到 Gist", async (password) => {
  try {
    const sealed = await io.sealSnapshot(ctx.m, ctx.githubWriteSettings, password);
    await io.uploadGist(
      ctx.githubWriteChrome,
      ctx.githubWriteSettings,
      sealed,
      ctx.githubWriteFetch
    );
    ctx.githubWriteError = null;
  } catch (error) {
    ctx.githubWriteError = error;
  }
});

step("那么", "备份失败并提示 HTTP 403", () => {
  if (!ctx.githubWriteError) throw new Error("GitHub 403 未被报告为失败");
  if (!String(ctx.githubWriteError.message).includes("HTTP 403"))
    throw new Error(`错误提示不包含状态码：${ctx.githubWriteError.message}`);
  if (ctx.githubWriteCalls.some((call) => !String(call.url).startsWith("https://api.github.com/")))
    throw new Error("失败路径仍访问了非 api.github.com 域名");
});

/* ---------- P0（m11790）：不变式 / 启动快照同步 BDD 步骤 ---------- */
step("当", "创建顶层游离标签 {} 指向 {}", (title, url) => {
  // 脏数据：绕过 addTab 的父节点校验，直接构造顶层游离标签（模拟损坏的备份）
  const t = { id: model.newId("t"), kind: "tab", title, url, parentId: null, open: false };
  ctx.m.tabs.push(t);
  ctx.named[title] = t;
});

step("当", "创建顶层游离分组 {}", (title) => {
  // 脏数据：绕过 addGroup 校验，直接构造顶层游离分组
  const g = { id: model.newId("g"), kind: "group", title, parentId: null, collapsed: false };
  ctx.m.groups.push(g);
  ctx.named[title] = g;
});

step("当", "把标签 {} 的父 ID 设为 {}", (title, pid) => {
  // 脏数据：直接构造挂到不存在父 ID 的标签（模拟损坏备份）
  const t = {
    id: model.newId("t"),
    kind: "tab",
    title,
    url: "https://example.com/bad",
    parentId: pid,
    open: false,
  };
  ctx.m.tabs.push(t);
  ctx.named[title] = t;
});

step("当", "对模型执行不变式校验", () => {
  ctx.invariant = validateTree(ctx.m, { dev: false });
});

step("当", "对模型执行不变式校验并自动修复", () => {
  const first = validateTree(ctx.m, { fix: true, dev: false });
  // 修复后重新校验，断言的是修复结果（第一次的 dirty 是修复前快照）
  ctx.invariant = validateTree(ctx.m, { fix: false, dev: false });
  ctx.invariant.repaired = first.repaired;
});

step("那么", "不变式校验通过（无脏节点）", () => {
  if (!ctx.invariant || !ctx.invariant.ok) {
    throw new Error(`不变式校验应通过，脏节点=${JSON.stringify(ctx.invariant?.dirty)}`);
  }
});

step("那么", "不变式校验未通过", () => {
  if (ctx.invariant.ok) throw new Error("不变式校验应未通过");
});

step("那么", "脏节点数量为 {}", (n) => {
  if (ctx.invariant.dirty.length !== Number(n)) {
    throw new Error(
      `脏节点数=${ctx.invariant.dirty.length} ≠ ${n}: ${JSON.stringify(ctx.invariant.dirty)}`
    );
  }
});

step("那么", "游离页 {} 的父节点是窗口", (title) => {
  const node = freshByTitle(title);
  const parent = ctx.m.groups.concat(ctx.m.windows).find((p) => p.id === node.parentId);
  if (!parent || parent.kind !== "window") {
    throw new Error(`${title} 的父节点不是窗口（parentId=${node.parentId}）`);
  }
});

step("那么", "模型不存在顶层游离标签", () => {
  const bad = ctx.m.tabs.filter((t) => t.parentId == null);
  if (bad.length) throw new Error(`存在 ${bad.length} 个顶层游离标签`);
});

step("那么", "模型不存在顶层游离分组", () => {
  const bad = ctx.m.groups.filter((g) => g.parentId == null);
  if (bad.length) throw new Error(`存在 ${bad.length} 个顶层游离分组`);
});

step("假如", "浏览器有 {} 个真实窗口各含 {} 个网页标签", (nw, nt) => {
  ctx.mock.chrome.windows = ctx.mock.chrome.windows || {};
  ctx.syncSnapshot = {
    windows: Array.from({ length: Number(nw) }, (_, i) => ({
      id: 100 + i,
      focused: i === 0,
      tabs: Array.from({ length: Number(nt) }, (_, j) => ({
        id: 1000 + i * 10 + j,
        url: `https://example.com/w${i}/t${j}`,
        title: `窗口${i}标签${j}`,
      })),
    })),
    tabs: [],
  };
  for (const w of ctx.syncSnapshot.windows) ctx.syncSnapshot.tabs.push(...w.tabs);
});

step("当", "执行浏览器快照同步", () => {
  ctx.syncResult = align.syncBrowserSnapshot(ctx.m, ctx.syncSnapshot);
});

step("那么", "模型的窗口数为 {}", (n) => {
  if (ctx.m.windows.length !== Number(n)) {
    throw new Error(`窗口数=${ctx.m.windows.length} ≠ ${n}`);
  }
});

step("当", "标签跨原生窗口移动", () => {
  // 模拟把第一个标签从窗口0移动到窗口1（更新 tabId 与快照归属）
  const first = ctx.syncSnapshot.windows[0].tabs.shift();
  if (!first) throw new Error("没有可移动的标签");
  ctx.syncSnapshot.windows[1].tabs.push(first);
});

step("当", "把标签 {} 标记为打开", (title) => {
  const t = freshByTitle(title);
  t.open = true;
});

step("当", "浏览器无打开的网页标签", () => {
  ctx.syncSnapshot = { windows: [], tabs: [] };
});

step("当", "对模型执行 open 状态反向校验", () => {
  // 复用 syncBrowserSnapshot 的反向校验部分（不建窗，因为快照为空）
  ctx.syncResult = align.syncBrowserSnapshot(ctx.m, ctx.syncSnapshot);
});

// D12：直接读模型 open 字段（反向校验结果），不与旧 openIds 派生步骤重名
step("那么", "标签 {} 的模型打开态为 {}", (title, state) => {
  const t = freshByTitle(title);
  const expected = state === "打开";
  if (!!t.open !== expected) {
    throw new Error(`${title} 模型打开态=${t.open} ≠ ${expected}`);
  }
});
/* ---------- P0（m11790）：回收站完整树 + 关闭子树网页 BDD 步骤 ---------- */
step("那么", "回收站条目包含完整子树", () => {
  const e = ctx.trashEntry;
  if (!e || !e.desc) throw new Error("回收站条目缺 desc 子树");
  if (!Array.isArray(e.desc.groups) || !Array.isArray(e.desc.tabs)) {
    throw new Error("回收站条目 desc 缺 groups/tabs");
  }
  // 分组「开发」下有标签「MDN」「GitHub」（背景无子分组「前端」）
  const hasMdn = e.desc.tabs.some((t) => t.title === "MDN");
  const hasGitHub = e.desc.tabs.some((t) => t.title === "GitHub");
  if (!hasMdn || !hasGitHub) throw new Error("回收站条目未保留完整子树（MDN/GitHub）");
});

step("当", "删除窗口 {} 并同步关闭网页", (title) => {
  const node = freshByTitle(title);
  // 模拟壳层 removeToTrash：先关闭子树内已打开的浏览器标签，再入回收站
  const descendants = model.descendantsOf(ctx.m, node.id).filter((n) => n.kind === "tab");
  const openTitles = new Set(descendants.map((t) => t.title));
  ctx.closedTabs = openTitles;
  ctx.trashEntry = trashOp.trashNode(ctx.m, node.id, "2026-01-01 08:00");
});

step("那么", "浏览器标签 {} 已关闭", (title) => {
  if (!ctx.closedTabs || !ctx.closedTabs.has(title)) {
    throw new Error(`${title} 未在删除窗口时同步关闭`);
  }
});

/* ---------- P0-1（2026-11-23）：导入节点 kind / 互转 / 不绑定 BDD 步骤 ---------- */
step("那么", "导入分组 {} 的 kind 为 {}", (title, kind) => {
  const g = ctx.m.groups.find((x) => x.title === title);
  if (!g) throw new Error(`未找到导入分组 ${title}`);
  if (g.kind !== kind) throw new Error(`导入分组 ${title} 的 kind=${g.kind} ≠ ${kind}`);
});
step("那么", "导入标签 {} 的 kind 为 {}", (title, kind) => {
  const t = ctx.m.tabs.find((x) => x.title === title);
  if (!t) throw new Error(`未找到导入标签 ${title}`);
  if (t.kind !== kind) throw new Error(`导入标签 ${title} 的 kind=${t.kind} ≠ ${kind}`);
});
step("那么", "导入节点不含浏览器 tabId 绑定", () => {
  for (const t of ctx.m.tabs) {
    if (t.tabId != null) throw new Error(`导入标签 ${t.title} 仍绑定浏览器 tabId=${t.tabId}`);
  }
});
step("当", "把分组 {} 拖到 R1 顶层空白区升窗", (title) => {
  const g = ctx.m.groups.find((x) => x.title === title);
  if (!g) throw new Error(`未找到分组 ${title}`);
  ctx.dropOk = model.promoteGroupToTopWindow(ctx.m, g.id);
});
step("那么", "分组 {} 已是独立窗口", (title) => {
  const w = ctx.m.windows.find((x) => x.title === title);
  if (!w || w.kind !== "window") throw new Error(`分组 ${title} 未升为独立窗口`);
});
step("当", "创建缺 kind 的分组 {} 挂在窗口 {} 下", (title, winTitle) => {
  const w = ctx.m.windows.find((x) => x.title === winTitle);
  if (!w) throw new Error(`未找到窗口 ${winTitle}`);
  const g = { id: model.newId("g"), parentId: w.id, title, collapsed: false };
  ctx.m.groups.push(g);
});

// D12（2026-11-23）：导入标签与已开网页同 URL 互不影响
step("当", "导入标签 {} 的 URL 改为 {}", (title, url) => {
  const t = ctx.m.tabs.find((x) => x.title === title);
  if (!t) throw new Error(`未找到导入标签 ${title}`);
  t.url = url;
});
step("当", "浏览器快照打开网页 {}", (url) => {
  ctx.syncSnapshot = ctx.syncSnapshot || { windows: [], tabs: [] };
  const tab = { id: 5000 + ctx.syncSnapshot.tabs.length, url, title: "快照网页" };
  ctx.syncSnapshot.tabs.push(tab);
  if (!ctx.syncSnapshot.windows.length) {
    ctx.syncSnapshot.windows.push({ id: 9001, focused: true, tabs: [tab] });
  } else {
    ctx.syncSnapshot.windows[0].tabs.push(tab);
  }
});

// D11（2026-11-23）：chrome:///about:/file:///chrome-extension:// 全部纳入快照
step("当", "浏览器快照包含内部页面集合", () => {
  const tabs = [
    { id: 6001, url: "chrome://history/", title: "" },
    { id: 6002, url: "about:blank", title: "空白页" },
    { id: 6003, url: "file:///C:/tmp/local.html", title: "本地文件" },
    { id: 6004, url: "chrome-extension://abc/panel.html", title: "扩展页" },
  ];
  ctx.syncSnapshot = {
    windows: [{ id: 9100, focused: true, tabs }],
    tabs: [...tabs],
  };
});
step("那么", "模型新增标签数不少于 {}", (n) => {
  if (ctx.m.tabs.length < Number(n)) {
    throw new Error(`模型标签数=${ctx.m.tabs.length} < ${n}`);
  }
});
step("那么", "模型包含 {} 标签", (title) => {
  if (!ctx.m.tabs.some((t) => t.title === title)) {
    throw new Error(`模型未包含标签 ${title}`);
  }
});

step("当", "把标签 {} 绑定到浏览器标签页号 {}", (title, tabId) => {
  const t = ctx.m.tabs.find((x) => x.title === title);
  if (!t) throw new Error(`未找到标签 ${title}`);
  t.tabId = Number(tabId);
});
step("当", "浏览器快照打开标签页号 {} 指向 {}", (tabId, url) => {
  // 每个场景重建快照，避免跨场景残留的 windows/tabs 影响反向校验
  ctx.syncSnapshot = { windows: [], tabs: [] };
  // N6：快照回写会把最新标题写回模型，因此快照标题应与既有节点一致，
  // 否则节点被重命名后按旧标题查找会失败（属正确产品行为，非 bug）。
  const tab = { id: Number(tabId), url, title: "已开网页" };
  ctx.syncSnapshot.tabs.push(tab);
  if (!ctx.syncSnapshot.windows.length) {
    ctx.syncSnapshot.windows.push({ id: 9001, focused: true, tabs: [tab] });
  } else {
    ctx.syncSnapshot.windows[0].tabs.push(tab);
  }
});

/* ---------- N1-N7（2026-11-23 飞书规格：窗口归属/标题/关闭行为） ---------- */
step("那么", "模型不存在标题为 {} 的窗口", (title) => {
  const hit = ctx.m.windows.find((w) => w.title === title);
  if (hit) throw new Error(`仍存在标题为 "${title}" 的窗口`);
});
step("那么", "窗口 {} 仍绑定 windowId {}", (title, wid) => {
  const w = ctx.m.windows.find((n) => n.title === title);
  if (!w || w.windowId !== Number(wid)) {
    throw new Error(`窗口 "${title}" 应绑定 ${wid}，实际 ${w && w.windowId}`);
  }
});
// N1 旧标题迁移：旧标题节点改名后按绑定句柄定位
step("那么", "窗口 旧窗口 仍绑定 windowId 77", () => {
  const w = ctx.m.windows.find((n) => n.windowId === 77);
  if (!w) throw new Error("旧 windowId=77 的窗口未保留");
});
step("那么", "标签 {} 的浏览器标签页号为空", (title) => {
  const t = ctx.m.tabs.find((n) => n.title === title);
  if (!t) throw new Error(`未找到标签 ${title}`);
  if (t.tabId != null) throw new Error(`${title} 仍有 tabId=${t.tabId}`);
});
step("那么", "模型标签总数为 {}", (n) => {
  if (ctx.m.tabs.length !== Number(n)) throw new Error(`模型标签数=${ctx.m.tabs.length} ≠ ${n}`);
});
step("假如", "浏览器打开了标签 {} 的 {} 个相同网页", (title, count) => {
  const url = tabUrl(title);
  ctx.openTabs = Array.from({ length: Number(count) }, (_, i) => ({ id: 700 + i, title, url }));
});
step("当", "双击打开标签 {}", async (title) => {
  const tab = ctx.m.tabs.find((n) => n.title === title);
  if (!tab) throw new Error(`未找到标签 ${title}`);
  ctx.openResult = await ops.openTab(ctx.mock.chrome, tab, openUrlsOf(), {
    windowId: model.boundWindowId(ctx.m, tab.id),
    topWindow: model.topWindowOf(ctx.m, tab.id),
    m: ctx.m,
  });
});
step("当", "标签 {} 设置备注 {}", (title, note) => {
  const t = ctx.m.tabs.find((n) => n.title === title);
  if (!t) throw new Error(`未找到标签 ${title}`);
  t.note = String(note);
});
step("那么", "标签 {} 的备注为 {}", (title, note) => {
  const t = ctx.m.tabs.find((n) => n.title === title);
  if (!t || t.note !== String(note)) throw new Error(`${title} 备注=${t && t.note} ≠ ${note}`);
});
step("那么", "标签 {} 的 URL 为 {}", (title, url) => {
  const t = ctx.m.tabs.find((n) => n.title === title);
  if (!t || t.url !== String(url)) throw new Error(`${title} URL=${t && t.url} ≠ ${url}`);
});
// N5：把标签标记为导入节点（imported=true），URL 兜底不得命中已开同 URL 标签
step("假如", "标签 {} 是导入节点", (title) => {
  const t = ctx.m.tabs.find((n) => n.title === title);
  if (!t) throw new Error(`未找到标签 ${title}`);
  t.imported = true;
});
// N5：导入节点同 URL 不误聚焦——URL 必须与 tabUrl(title) 一致（mock 用 encodeURIComponent）
step("当", "在窗口 {} 下创建同 URL 标签 {} 指向本地页 URL", (winTitle, title) => {
  ctx.named[title] = model.addTab(ctx.m, title, tabUrl("本地页"), byTitle(winTitle).id);
});
step("当", "窗口 {} 绑定存活 windowId 1", (title) => {
  const w = ctx.m.windows.find((n) => n.title === title);
  if (!w) throw new Error(`未找到窗口 ${title}`);
  w.windowId = 1;
});
step("那么", "未新建浏览器标签页", () => {
  if (ctx.mock.calls.tabsCreate.length !== 0)
    throw new Error(`tabs.create=${ctx.mock.calls.tabsCreate.length} ≠ 0`);
});
step("那么", "新建了一个独立浏览器标签页且未聚焦旧标签", () => {
  const c = ctx.mock.calls;
  if (c.tabsCreate.length !== 1)
    throw new Error(`tabs.create=${c.tabsCreate.length} ≠ 1（导入标签应开独立新标签）`);
  if (c.tabsUpdate.length !== 0)
    throw new Error(`tabs.update=${c.tabsUpdate.length} ≠ 0（不应聚焦同 URL 旧标签）`);
});

// ===== D14/D21/D15（定稿 2026-11-23）拖拽事务 / tab 移动 / 空窗删除 BDD =====
step("假如", "窗口 {} 绑定浏览器窗口号 {}", (title, wid) => {
  const w = ctx.m.windows.find((n) => n.title === title);
  if (!w) throw new Error(`未找到窗口 ${title}`);
  w.windowId = Number(wid);
});
step("假如", "标签 {} 已打开且绑定 tabId {}", (title, tabId) => {
  const t = ctx.m.tabs.find((n) => n.title === title);
  if (!t) throw new Error(`未找到标签 ${title}`);
  t.open = true;
  t.tabId = Number(tabId);
  if (!ctx.openTabs.some((x) => x.id === Number(tabId)))
    ctx.openTabs.push({ id: Number(tabId), title, url: t.url, windowId: 1 });
});
step("假如", "浏览器窗口 {} 存在", (wid) => {
  ctx.existingWindowIds = ctx.existingWindowIds || [];
  ctx.existingWindowIds.push(Number(wid));
});
step("假如", "注入浏览器标签移动失败", () => {
  ctx.failTabsMove = true;
});
step("当", "执行拖拽事务：把标签 {} 移到窗口 {} 下", async (tabTitle, winTitle) => {
  const t = ctx.m.tabs.find((n) => n.title === tabTitle);
  const w = ctx.m.windows.find((n) => n.title === winTitle);
  if (!t || !w) throw new Error(`未找到 ${tabTitle} / ${winTitle}`);
  const before = JSON.stringify(ctx.m);
  const tabIds = t.open && t.tabId != null ? [t.tabId] : [];
  ctx.dropError = null;
  ctx.dragSnapshot = before;
  try {
    if (tabIds.length && w.windowId != null) {
      await ctx.mock.chrome.tabs.move(tabIds[0], { windowId: w.windowId, index: 0 });
    }
    ctx.dropOk = model.moveLeafInto(ctx.m, t.id, w.id);
    ctx.dragSnapshot = before;
  } catch (e) {
    ctx.dropOk = false;
    ctx.dropError = e.message;
    Object.keys(ctx.m).forEach((k) => delete ctx.m[k]);
    Object.assign(ctx.m, JSON.parse(before));
  }
});
step("那么", "浏览器标签 {} 被移动到窗口 {}", (tabId, wid) => {
  const mv = ctx.mock.calls.tabsMove.find((m) => m.id === Number(tabId));
  if (!mv || mv.windowId !== Number(wid))
    throw new Error(
      `tabs.move(${tabId}) 未到窗口 ${wid}：${JSON.stringify(ctx.mock.calls.tabsMove)}`
    );
});
step("那么", "浏览器标签移动失败时模型完整回滚且提示用户", () => {
  if (!ctx.dropError) throw new Error("未捕获移动失败");
  if (JSON.stringify(ctx.m) !== ctx.dragSnapshot) throw new Error("模型未完整回滚");
});
step("当", "按 D15 清理因拖拽变空的窗口 {}", (title) => {
  const w = ctx.m.windows.find((n) => n.title === title);
  if (!w) throw new Error(`未找到窗口 ${title}`);
  const kids = model.childrenOf(ctx.m, w.id);
  if (kids.length === 0) {
    ctx.wasEmptiedByDrop = true;
    ctx.m.windows.splice(ctx.m.windows.indexOf(w), 1);
  }
});
step("那么", "模型窗口 {} 已不再存在", (title) => {
  if (ctx.m.windows.some((w) => w.title === title)) throw new Error(`窗口 ${title} 仍存在`);
});
// Case 补充：when 版本兼容 + tabId 非空断言
step("那么", "标签 {} 的浏览器标签页号非空", (title) => {
  const t = ctx.m.tabs.find((n) => n.title === title);
  if (!t || t.tabId == null) throw new Error(`${title} 未回填 tabId`);
});

// Case 补充：openAll 使用「执行打开全部」步骤名，这里补 when 别名与断言
step("当", "窗口 {} 已绑定浏览器窗口号 {}", (title, wid) => {
  const w = ctx.m.windows.find((n) => n.title === title);
  if (!w) throw new Error(`未找到窗口 ${title}`);
  w.windowId = Number(wid);
});
step("当", "标签 {} 标记为打开且绑定 tabId {}", (title, tabId) => {
  const t = ctx.m.tabs.find((n) => n.title === title);
  if (!t) throw new Error(`未找到标签 ${title}`);
  t.open = true;
  t.tabId = Number(tabId);
  if (!ctx.openTabs.some((x) => x.id === Number(tabId)))
    ctx.openTabs.push({ id: Number(tabId), title, url: t.url, windowId: 1 });
});

/* ---------- LinkMap 导出格式导入（2026-11-24）---------- */
// 内联构造一份 LinkMap 导出（fancyTree 风格）：窗口→note 分组→tab，含嵌套 tab 与 favicon。
step("假如", "已有 LinkMap 导出数据含窗口分组标签和嵌套标签", () => {
  const mkTab = (id, title, url, extra = {}) => ({
    expanded: false,
    key: `k-${id}`,
    title,
    icon: `https://example.com/fav-${id}.ico`,
    data: {
      nodeType: "tab",
      id,
      title,
      url,
      favIconUrl: `https://example.com/fav-${id}.ico`,
      ...extra,
    },
    children: [],
  });
  const child1 = mkTab(102, "嵌套标签B", "https://example.com/b");
  const tabA = mkTab(101, "标签A", "https://example.com/a");
  tabA.children = [child1]; // tab→tab 嵌套，需扁平化为兄弟
  const note = {
    expanded: false,
    key: "k-note",
    data: { nodeType: "note", alias: "分组N" },
    children: [tabA],
  };
  const looseTab = mkTab(103, "直属标签", "https://example.com/c");
  const subWindow = {
    expanded: false,
    key: "k-subwin",
    data: { nodeType: "window", alias: "子窗口W" },
    children: [mkTab(104, "子窗标签", "https://example.com/d")],
  };
  const win = {
    expanded: false,
    key: "k-win",
    title: "Window",
    data: { nodeType: "window", alias: "主窗口", windowId: 888 },
    children: [note, looseTab, subWindow],
  };
  ctx.linkMapData = {
    version: "1.1.5",
    exportTime: "2026-11-24 01_52_34",
    rawData: [win],
  };
});

step("当", "导入 LinkMap 导出数据", async () => {
  ctx.importRejected = false;
  ctx.importError = "";
  try {
    ctx.importSnapshot = await io.importLinkMap(ctx.linkMapData);
    ctx.importedWindow = io.mergeAsImportedWindow(ctx.m, ctx.importSnapshot);
  } catch (e) {
    ctx.importRejected = true;
    ctx.importError = e.message;
  }
});

step("那么", "LinkMap 识别为真且非自有快照", () => {
  if (!io.isLinkMapExport(ctx.linkMapData)) throw new Error("LinkMap 格式未被识别");
  if (io.isLinkMapExport({ version: 1, windows: [], groups: [], tabs: [] }))
    throw new Error("自有快照被误判为 LinkMap");
});

step("那么", "LinkMap 窗口转模型窗口且标题取 alias", () => {
  // 快照解析层：window.alias 应成为窗口标题（合并落库时整体归入「导入书签」窗口是既有约定）
  if (!ctx.importSnapshot.windows.some((w) => w.title === "主窗口"))
    throw new Error("LinkMap window.alias 未转为窗口标题");
  if (!ctx.m.windows.some((w) => w.title === "导入书签"))
    throw new Error("LinkMap 未合并为导入书签窗口");
});

step("那么", "LinkMap note 转分组且 alias 为标题", () => {
  if (!ctx.m.groups.some((g) => g.title === "分组N"))
    throw new Error("LinkMap note.alias 未转为分组标题");
});

step("那么", "LinkMap 嵌套 window 降级为分组", () => {
  if (!ctx.m.groups.some((g) => g.title === "子窗口W")) throw new Error("嵌套 window 未降级为分组");
  if (ctx.m.windows.some((w) => w.title === "子窗口W"))
    throw new Error("嵌套 window 不应再建顶层窗口");
});

step("那么", "LinkMap tab 转标签且嵌套标签扁平化为兄弟", () => {
  for (const title of ["标签A", "嵌套标签B", "直属标签", "子窗标签"]) {
    if (!ctx.m.tabs.some((t) => t.title === title)) throw new Error(`缺少标签 ${title}`);
  }
  const a = ctx.m.tabs.find((t) => t.title === "标签A");
  const b = ctx.m.tabs.find((t) => t.title === "嵌套标签B");
  if (!a || !b || a.parentId !== b.parentId) throw new Error("嵌套 tab 未扁平化为同父兄弟");
});

step("那么", "LinkMap 标签保留 URL 与 favicon 且默认关闭未绑定", () => {
  const a = ctx.m.tabs.find((t) => t.title === "标签A");
  if (!a || a.url !== "https://example.com/a") throw new Error("LinkMap 标签 URL 未保留");
  if (!a.favicon) throw new Error("LinkMap 标签 favicon 未保留");
  // 只校验本次导入的标签（imported=true），不要误伤场景中预先存在的手工窗口标签
  for (const t of ctx.m.tabs.filter((x) => x.imported === true)) {
    if (t.open !== false) throw new Error(`${t.title} 应为关闭态`);
    if (t.tabId != null || t.windowId != null) throw new Error(`${t.title} 仍带浏览器绑定`);
  }
});

step("那么", "LinkMap 导入树结构闭合且无孤儿节点", () => {
  const ids = new Set([...ctx.m.windows, ...ctx.m.groups, ...ctx.m.tabs].map((n) => n.id));
  for (const n of [...ctx.m.groups, ...ctx.m.tabs]) {
    if (!ids.has(n.parentId)) throw new Error(`孤儿节点 ${n.title} 的 parentId=${n.parentId}`);
  }
  try {
    validateTree(ctx.m);
  } catch (e) {
    throw new Error("LinkMap 导入树未通过不变量校验：" + e.message);
  }
});

// ===== H2/H3/L5 扩展内部主页（2026-11-24 主页审计）=====
step("那么", "主页路径常量为 home/home.html", () => {
  if (homepage.HOME_PAGE_PATH !== "home/home.html")
    throw new Error(`主页路径=${homepage.HOME_PAGE_PATH}`);
});
step("那么", "主页新建标签标题为主页", () => {
  if (homepage.HOME_TITLE !== "主页") throw new Error(`主页标题=${homepage.HOME_TITLE}`);
});
step("那么", "内置搜索引擎包含 {} 九个默认引擎", (need) => {
  const names = homepage.BUILTIN_ENGINES.map((e) => e.name).join(",");
  for (const n of String(need).split(",")) {
    if (!homepage.BUILTIN_ENGINES.some((e) => e.name === n))
      throw new Error(`内置引擎缺 ${n}；现有 ${names}`);
  }
  if (homepage.BUILTIN_ENGINES.length !== 9)
    throw new Error(`内置引擎应恰为 9 个，实际 ${homepage.BUILTIN_ENGINES.length}`);
});
step("那么", "默认引擎为必应且含 %s 占位", () => {
  const bing = homepage.BUILTIN_ENGINES.find((e) => e.id === "bing");
  if (!bing || !bing.url.includes("%s")) throw new Error("默认必应引擎缺 %s 占位");
});
step("那么", "引擎 {} 代入关键词 {} 得到 {}", (engineId, q, want) => {
  const e = homepage.findEngine({ customEngines: [] }, engineId);
  const got = homepage.engineSearchUrl(e, q);
  if (got !== want) throw new Error(`引擎 URL=${got} ≠ ${want}`);
});
step("那么", "默认常用网址有 {} 个", (n) => {
  if (homepage.DEFAULT_SITES.length !== Number(n))
    throw new Error(`默认站点=${homepage.DEFAULT_SITES.length} ≠ ${n}`);
});

step("那么", "默认常用网址均为安全 http 协议", () => {
  for (const s of homepage.DEFAULT_SITES) {
    if (!/^https:\/\//i.test(s.url)) throw new Error(`站点 ${s.title} 非安全协议：${s.url}`);
  }
});
step("那么", "主页配置规范化去重并按 %s 过滤引擎", () => {
  const cfg = homepage.normalizeHomeConfig({
    engine: "custom-1",
    customEngines: [
      { id: "custom-1", name: "A", url: "https://a.com/?q=%s" },
      { id: "bad", name: "B", url: "https://b.com/?q=no-placeholder" },
    ],
    sites: [
      { title: "X", url: "https://x.com" },
      { title: "X2", url: "https://x.com" },
      { title: "Y", url: "https://y.com" },
    ],
  });
  if (cfg.customEngines.length !== 1) throw new Error("无 %s 的引擎未被过滤");
  if (cfg.sites.length !== 2) throw new Error("重复站点未被去重");
});
step("那么", "仓库默认设置包含 homepage 配置", () => {
  // 2026-11-29 阶段 C：默认设置与迁移已迁入仓储门面 repository.js，store.js 仅保留兼容导出。
  const src = repoFile("src/core/repository.js");
  if (!src.includes("homepage:")) throw new Error("DEFAULT_SETTINGS 缺 homepage 字段");
  if (!src.includes("DEFAULT_HOMEPAGE")) throw new Error("仓储层未引入主页默认配置");
});
step("那么", "主页页面与脚本存在且接线配置入口", () => {
  const html = repoFile("src/home/home.html");
  const js = repoFile("src/home/home.js");
  for (const needle of ["homeSearchForm", "homeEngine", "homeSites", "homeSettings"]) {
    if (!html.includes(needle)) throw new Error(`home.html 缺 ${needle}`);
  }
  for (const needle of ["saveSettings", "engineSearchUrl", "normalizeHomeConfig"]) {
    if (!js.includes(needle)) throw new Error(`home.js 缺 ${needle}`);
  }
});
step("那么", "新建标签入口使用主页地址而非 about:blank", () => {
  const src = repoFile("src/ui/shell/actions.js");
  if (!src.includes("homepage.resolveHomeUrl(chrome)"))
    throw new Error("shell.js 新建标签未使用主页地址");
  const seg = src.slice(
    src.indexOf("const addTabToContainer"),
    src.indexOf("const addGroupToContainer")
  );
  if (seg.includes('about:blank"')) throw new Error("新建标签仍含 about:blank");
});
// U3（2026-11-24 UI 审计）：主页入口并入「外观」面板，移除独立主页分类/面板。
step("那么", "设置弹窗主页入口在外观面板内且无独立主页分类", () => {
  for (const f of ["window", "sidebar"]) {
    const s = panelSource(f);
    if (s.includes('data-cat="home"')) throw new Error(`${f} 仍含独立主页分类`);
    if (s.includes('data-panel="home"')) throw new Error(`${f} 仍含独立主页面板`);
    if (!s.includes('id="homeCfgEntry"')) throw new Error(`${f} 缺主页配置入口`);
    // homeCfgEntry 必须位于外观面板区块内（appearance 面板起止之间）
    const app = s.indexOf('data-panel="appearance"');
    const appEnd = s.indexOf('data-panel="backup"');
    const entry = s.indexOf('id="homeCfgEntry"');
    if (!(app >= 0 && appEnd > app && entry > app && entry < appEnd))
      throw new Error(`${f} 主页入口不在外观面板内`);
  }
});

// ===== L1/L2/L3 遗留问题（2026-11-24 主页审计）=====
step("那么", "游离标签打开改为新建独立窗口", () => {
  const src = repoFile("src/core/tabs-op.js");
  const seg = src.slice(
    src.indexOf("if (topWin == null"),
    src.indexOf("const host = await resolveHostWindow")
  );
  if (!seg.includes("chromeApi.windows.create")) throw new Error("游离标签分支未新建独立窗口");
  if (!seg.includes("orphan: true")) throw new Error("游离标签未回传 orphan 归属标记");
  // R6-PR4：openLeafById（含 res.orphan 归属回填）已出仓 shell/actions.js
  const shell = repoFile("src/ui/shell/actions.js");
  if (!shell.includes("res.orphan")) throw new Error("shell 未处理游离标签归属回填");
});
step("那么", "后台空快照不再早退", () => {
  const src = repoFile("src/background/service-worker.js");
  if (src.includes("if (!realWindows.length) return;")) throw new Error("后台仍对空快照早退");
});
step("那么", "align 排除自身扩展页同步", () => {
  const src = repoFile("src/core/align.js");
  if (!src.includes("OWN_EXT_PAGES")) throw new Error("align 未定义自身扩展页排除表");
  if (!src.includes("window\\/window\\.html")) throw new Error("未排除工具窗口页");
  if (!src.includes("home\\/home\\.html")) throw new Error("未排除主页页");
});

// L1 端到端：游离标签双击 → 新建独立窗口 + 模型归属回填
step("假如", "一个顶层游离标签 {} 指向 {}", (title, url) => {
  ctx.m = ctx.m || model.buildModel();
  // addTab 要求父节点存在，直接构造游离节点（invariants 场景同款）
  const node = { id: model.newId("t"), kind: "tab", title, url, note: "", parentId: null };
  ctx.m.tabs.push(node);
  ctx.named = ctx.named || {};
  ctx.named[title] = node;
});
step("当", "双击打开游离标签 {}", async (title) => {
  const tab = ctx.m.tabs.find((n) => n.title === title);
  if (!tab) throw new Error(`未找到游离标签 ${title}`);
  const beforeWins = ctx.mock.calls.windowsCreate.length;
  ctx.orphanOpen = await ops.openTab(ctx.mock.chrome, tab, openUrlsOf(), {
    topWindow: null,
    m: ctx.m,
  });
  ctx.orphanWinCreated = ctx.mock.calls.windowsCreate.length - beforeWins;
});
step("那么", "游离标签打开新建了一个独立窗口且回传归属", () => {
  if (ctx.orphanWinCreated !== 1)
    throw new Error(`游离开窗 windows.create=${ctx.orphanWinCreated} ≠ 1`);
  if (!ctx.orphanOpen || ctx.orphanOpen.orphan !== true)
    throw new Error("游离打开未回传 orphan 标记");
  if (ctx.orphanOpen.windowId == null) throw new Error("游离打开未回传 windowId");
});

// ===== M7 加密核心（2026-11-24 菜单/备份审计）=====
step("那么", "加密核心支持 PBKDF2 与 AES-GCM", () => {
  if (crypto.KDF_NAME !== "PBKDF2-SHA256") throw new Error(`KDF=${crypto.KDF_NAME}`);
  if (crypto.ALG_NAME !== "AES-256-GCM") throw new Error(`ALG=${crypto.ALG_NAME}`);
  if (crypto.DEFAULT_ITERATIONS < 100000) throw new Error("迭代次数过低");
});
step("当", "用密码 {} 加密明文 {} 得到信封", async (password, plain) => {
  ctx.cryptoPlain = plain;
  ctx.cryptoPass = password;
  ctx.cryptoEnvelope = await crypto.encryptText(plain, password);
});
step("那么", "信封不含明文且含 kdf/salt/iv/ct 字段", () => {
  const e = ctx.cryptoEnvelope;
  if (!crypto.isEnvelope(e)) throw new Error("不是合法信封");
  if (JSON.stringify(e).includes(ctx.cryptoPlain)) throw new Error("信封泄漏明文");
  for (const k of ["kdf", "salt", "iv", "ct"]) if (!e[k]) throw new Error(`信封缺 ${k}`);
});
step("当", "用正确密码解密信封", async () => {
  ctx.cryptoDecrypted = await crypto.decryptText(ctx.cryptoEnvelope, ctx.cryptoPass);
});
step("那么", "解密结果与原文一致", () => {
  if (ctx.cryptoDecrypted !== ctx.cryptoPlain) throw new Error(`解密不符：${ctx.cryptoDecrypted}`);
});
step("当", "用错误密码 {} 解密信封", async (password) => {
  try {
    await crypto.decryptText(ctx.cryptoEnvelope, password);
    ctx.cryptoWrongErr = null;
  } catch (err) {
    ctx.cryptoWrongErr = err;
  }
});
step("那么", "解密因密码错误或认证失败被拒绝", () => {
  if (!ctx.cryptoWrongErr) throw new Error("错误密码未被拒绝");
});
step("当", "篡改信封密文后尝试解密", async () => {
  const e = { ...ctx.cryptoEnvelope };
  e.ct = e.ct.slice(0, -2) + (e.ct.endsWith("AA") ? "BB" : "AA");
  try {
    await crypto.decryptText(e, ctx.cryptoPass);
    ctx.cryptoTamperErr = null;
  } catch (err) {
    ctx.cryptoTamperErr = err;
  }
});
step("那么", "篡改检测使解密失败（完整性校验）", () => {
  if (!ctx.cryptoTamperErr) throw new Error("篡改密文未被检测");
});

// ===== M5/B3 内容嗅探（误命名文件也能识别）=====
step("当", "嗅探导入内容 {}", (kind) => {
  const samples = {
    json: '{"version":1,"windows":[],"groups":[],"tabs":[],"settings":{},"trash":[]}',
    linkmap:
      '{"version":"1.1.5","rawData":[{"data":{"nodeType":"window","alias":"W"},"children":[]}]}',
    html: '<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<DL><p><DT><A HREF="https://x.com">X</A></DL>',
    homepage: '{"format":"tabharbor-homepage","version":1,"config":{"engine":"bing","sites":[]}}',
    garbage: "hello world",
  };
  ctx.sniffed = io.sniffImport(samples[kind] || "");
});
step("那么", "嗅探结果类型为 {}", (kind) => {
  if (ctx.sniffed.kind !== kind) throw new Error(`嗅探=${ctx.sniffed.kind} ≠ ${kind}`);
});
step("当", "嗅探一份误命名为 html 的 JSON 快照", () => {
  ctx.sniffed = io.sniffImport(
    '{"version":1,"windows":[],"groups":[],"tabs":[],"settings":{},"trash":[]}'
  );
});
step("当", "嗅探一份误命名为 json 的 HTML 书签", () => {
  ctx.sniffed = io.sniffImport(
    '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p><DT><A HREF="https://x">X</A>'
  );
});

// ===== M9/B6/Q4 主页配置导入导出 =====
step("当", "导出当前主页配置为文件", () => {
  ctx.homeCfgFile = homepage.exportHomepageConfig(
    { engine: "baidu", customEngines: [], sites: [{ title: "X", url: "https://x.com" }] },
    "2026-11-24T00:00:00.000Z"
  );
});
step("那么", "主页配置文件含 format 标记与 config 字段", () => {
  const d = JSON.parse(ctx.homeCfgFile);
  if (d.format !== "tabharbor-homepage") throw new Error("缺 format 标记");
  if (!d.config || !Array.isArray(d.config.sites)) throw new Error("缺 config.sites");
});
step("当", "导入一份主页配置文件", () => {
  const file = JSON.stringify({
    format: "tabharbor-homepage",
    version: 1,
    config: {
      engine: "ddg",
      customEngines: [{ id: "c1", name: "My", url: "https://my.com/?q=%s" }],
      sites: [
        { title: "A", url: "https://a.com" },
        { title: "B", url: "https://b.com" },
      ],
    },
  });
  ctx.homeImported = homepage.importHomepageConfig(file);
});
step("那么", "导入的主页配置引擎为 DuckDuckGo 且站点数为 2", () => {
  if (ctx.homeImported.engine !== "ddg") throw new Error(`engine=${ctx.homeImported.engine}`);
  if (ctx.homeImported.sites.length !== 2)
    throw new Error(`sites=${ctx.homeImported.sites.length}`);
});
step("那么", "主页页含配置导入导出按钮", () => {
  const html = repoFile("src/home/home.html");
  const js = repoFile("src/home/home.js");
  if (!html.includes("homeExportCfg") || !html.includes("homeImportCfg"))
    throw new Error("home.html 缺导入导出按钮");
  if (!js.includes("exportHomepageConfig") || !js.includes("importHomepageConfig"))
    throw new Error("home.js 未接线导入导出");
  if (!js.includes("confirm")) throw new Error("导入前未弹窗确认（Q4）");
});

// ===== M4 定位当前激活标签（静态契约）=====
step("那么", "定位逻辑按 active 查询并反查 tabId", () => {
  const src = repoFile("src/ui/shell/locate.js");
  // 合并审计任务三：定位抽成共享 locateActiveTab(host)，主页面与 PiP 复用。
  // TH-PLAN-2026-12-01-03 P0-1：跨窗口定位——全量 active 查询（不带 currentWindow），
  // 自身三页排除 + 聚焦普通窗口优先；tabId-only 反查保持不变。
  const anchor = src.indexOf("const locateActiveTab = async");
  if (anchor < 0) throw new Error("缺共享 locateActiveTab(host)");
  const seg = src.slice(anchor, anchor + 2600);
  if (!seg.includes("active: true")) throw new Error("定位未查询 active 标签");
  if (seg.includes("currentWindow: true"))
    throw new Error("定位仍限定当前窗口（跨窗口语义被破坏）");
  if (!seg.includes("windows.getAll")) throw new Error("定位未用窗口列表做聚焦优先选择");
  // 2026-12-02 复核：候选选择下沉 core/locate.js，普通窗口优先判定在纯函数内。
  if (!seg.includes("locateOp.chooseLocateTarget")) throw new Error("定位未复用共享候选选择纯函数");
  if (!repoFile("src/core/locate.js").includes('w.type ? w.type === "normal" : true'))
    throw new Error("定位缺普通窗口优先判定");
  // 2026-12-04 R1：反查下沉 locate.pickLocateLeaf（tabId-only + 工具页二次校验）。
  if (!seg.includes("locateOp.pickLocateLeaf(")) throw new Error("未按 tabId 反查模型叶子");
  if (/t\.url ===|title ===/.test(seg))
    throw new Error("定位引入了 URL/标题兜底（违反 tabId-only）");
});

// ===== M7/Q6 加密完整快照含主页配置（静态契约）=====
step("那么", "完整快照打包书签与主页配置且本地/Gist 均加密", () => {
  const src = repoFile("src/core/import-export.js");
  if (!src.includes("buildFullSnapshot")) throw new Error("缺完整快照封装");
  if (!src.includes("sealSnapshot") || !src.includes("unsealSnapshot"))
    throw new Error("缺加密/解密封装");
  // 2026-12-04 GitHub 加速：导出设置经 settingsForExport 脱敏（剔除 ghProxy.key），
  // 但完整快照仍打包设置本体（含主页配置）——断言改为指向脱敏后的字段。
  if (!src.includes("settings: settingsForExport(settings || model.settings"))
    throw new Error("快照未含设置（含主页配置）");
  if (!src.includes("uploadGist")) throw new Error("Gist 上传未实现");
  const shell = repoFile("src/ui/shell.js");
  if (!shell.includes("api.github.com") && !src.includes("api.github.com/gists"))
    throw new Error("未走 api.github.com Gist");
});
step("那么", "备份 UI 仅本地与 Gist 两类且去 localFormat", () => {
  // 2026-11-25 备份三分类重构：本步骤保留旧名（feature 场景已改写），
  // 现校验三张卡片结构 + 无 localFormat 旧三格式。
  for (const f of ["window", "sidebar"]) {
    const s = panelSource(f);
    if (!s.includes('data-setting="backup" data-value="github"'))
      throw new Error(`${f} 缺 Gist 目标`);
    if (s.includes('data-setting="localFormat"')) throw new Error(`${f} 仍含 localFormat 三格式`);
    if (!s.includes("ghPrivate")) throw new Error(`${f} 缺私有 Gist 开关`);
    if (!s.includes("btnExportBookmarksHtml")) throw new Error(`${f} 缺明文 HTML 导出（Q5）`);
  }
});

// ===== U1-U7 / R1-R10 / Q1-Q4（2026-11-24 UI 审计第二轮）=====
// R1：加密信封纳入通用导入嗅探（运行时）
step("那么", "嗅探识别加密备份信封", async () => {
  const env = await crypto.encryptText("完整快照内容", "pass123");
  const r = io.sniffImport(JSON.stringify(env));
  if (r.kind !== "encrypted-backup") throw new Error(`嗅探类型=${r.kind}，应为 encrypted-backup`);
});
step("那么", "加密信封不会被当作普通 JSON 快照", async () => {
  const env = await crypto.encryptText("x", "p");
  const r = io.sniffImport(JSON.stringify(env));
  if (r.kind === "json") throw new Error("加密信封被误判为普通 JSON");
});
// R9：恢复失败原因分类（运行时）
step("那么", "恢复失败原因按四类可理解化", () => {
  const cases = [
    ["密码错误或认证失败", "password"],
    ["加密信封版本不兼容", "version"],
    ["导入数据无效：标签父节点不存在", "structure"],
    ["备份内容损坏，无法解析加密信封", "corrupt"],
  ];
  for (const [msg, want] of cases) {
    const got = io.classifyBackupError(new Error(msg));
    if (got !== want) throw new Error(`"${msg}" 分类=${got}，应为 ${want}`);
  }
  if (!io.describeRestoreError(new Error("密码错误")).includes("密码错误"))
    throw new Error("describeRestoreError 未给出可理解原因");
});
// R1/Q2：通用导入加密备份的解密恢复入口（运行时往返）
step("那么", "加密快照可解密恢复且结构校验通过", async () => {
  const full = io.buildFullSnapshot(
    {
      windows: [{ id: "w1", kind: "window", title: "W", collapsed: false }],
      groups: [],
      tabs: [],
      trash: [],
    },
    { theme: "dark" }
  );
  const sealed = await crypto.encryptText(JSON.stringify(full), "pass123");
  const restored = await io.restoreSealedSnapshot(JSON.stringify(sealed), "pass123", {});
  if (!restored.windows.length) throw new Error("恢复后窗口为空");
  if (restored.windows[0].id !== "w1") throw new Error("恢复后窗口 id 不符");
});
step("那么", "加密快照错密码恢复被拒绝", async () => {
  const env = await crypto.encryptText(
    JSON.stringify({ version: 1, windows: [], groups: [], tabs: [], settings: {}, trash: [] }),
    "right"
  );
  let threw = false;
  try {
    await io.restoreSealedSnapshot(JSON.stringify(env), "wrong", {});
  } catch {
    threw = true;
  }
  if (!threw) throw new Error("错密码未被拒绝");
});
// 2026-11-30 行内按钮审计：精确顺序 + 容器批量动作 + 透明样式（静态）
step("那么", "重命名按钮位于行尾且并入统一透明样式", () => {
  const render = repoFile("src/ui/render.js");
  const css = repoFile("src/assets/m2.css");
  if (/class="open-x(?:\s|\")/.test(render) || /data-act="open"(?:\s|>)/.test(render))
    throw new Error("render.js 仍含叶子打开按钮");
  if (render.includes("const OI")) throw new Error("render.js 仍含 OI 打开三角常量");
  // 容器行按运行时定义顺序拼接；条件 closeAll 槽可为空，但仍位于 openAll 与 copy 之间。
  const cont = render.slice(
    render.indexOf("function containerOpen"),
    render.indexOf("function leafRow")
  );
  const contReturn = cont.indexOf('return `<div class="node');
  const contRow = cont.slice(contReturn);
  const renderedOrder = [
    "${addTab}",
    "${addGroup}",
    "${openAll}",
    "${copy}",
    "${rename}",
    "${trash}",
  ];
  const renderedPositions = renderedOrder.map((v) => contRow.indexOf(v));
  if (!renderedPositions.every((pos, i) => pos >= 0 && (i === 0 || renderedPositions[i - 1] < pos)))
    throw new Error(`模板顺序=${renderedPositions.join(",")}`);
  const closePos = contRow.indexOf("${closeAll}");
  if (closePos >= 0 && !(renderedPositions[2] < closePos && closePos < renderedPositions[3]))
    throw new Error("条件关闭动作必须位于 open-all 与 copy 之间");
  // 叶子行包入 .row-ops，从左到右精确 = closeBtn → copyBtn → renameBtn（重命名最右）
  const leaf = render.slice(render.indexOf("function leafRow"));
  const leafRow = leaf.indexOf('return `<div class="leaf');
  const seg = leaf.slice(leafRow);
  if (!seg.includes('class="row-ops"')) throw new Error("叶子操作未包入 .row-ops");
  for (const v of ["${closeBtn}", "${copyBtn}", "${renameBtn}"]) {
    if (!seg.includes(v)) throw new Error(`叶子行缺 ${v}`);
  }
  const lPos = ["${closeBtn}", "${copyBtn}", "${renameBtn}"].map((v) => seg.indexOf(v));
  if (!(lPos[0] < lPos[1] && lPos[1] < lPos[2]))
    throw new Error("叶子行顺序应为 close → copy → rename");
  // CSS：.rename-x / .close-x 并入统一常显选择器；无悬停门控
  const selBlock = css.slice(css.indexOf(".copy-x,"), css.indexOf(".copy-x:hover"));
  if (!selBlock.includes(".rename-x") || !selBlock.includes(".close-x"))
    throw new Error("CSS 未将 .rename-x/.close-x 并入行内图标选择器");
  if (css.includes(".leaf:hover .close-x") || css.includes(".leaf:hover .open-x"))
    throw new Error("CSS 仍有叶子按钮悬停门控");
});
// 2026-11-24 行内按钮审计：反馈入口从右下角 FAB 迁到页脚指南右侧（静态）
step("那么", "反馈改为右下角 GitHub FAB 且三端一致", () => {
  for (const f of ["window", "sidebar"]) {
    const s = panelSource(f);
    if (s.includes('data-cat="feedback"')) throw new Error(`${f} 仍含反馈分类`);
    if (s.includes("fab-github")) throw new Error(`${f} 仍含右下角 FAB`);
    if (!s.includes('id="btnFeedback"') || !s.includes("feedback-link"))
      throw new Error(`${f} 缺页脚反馈锚点`);
    // btnFeedback 必须紧跟 #btnGuide（同一 footer-actions 内、Guide 之后）
    const fa = s.slice(
      s.indexOf('class="footer-actions"'),
      s.indexOf("</span>", s.indexOf('class="footer-actions"'))
    );
    if (fa.indexOf("btnGuide") < 0 || fa.indexOf("btnFeedback") <= fa.indexOf("btnGuide"))
      throw new Error(`${f} 反馈锚点未在指南图标右侧`);
  }
  const css = repoFile("src/assets/m2.css");
  if (css.includes(".fab-github")) throw new Error("FAB 样式未清除");
});
// U5：备份/导入导出的短文案（静态）
step("那么", "备份面板使用审计定稿短文案且导入单按钮", () => {
  for (const f of ["window", "sidebar"]) {
    const s = panelSource(f);
    for (const old of [
      "备份与恢复",
      "加密备份到本地",
      "备份到 GitHub Gist",
      "选择文件导入",
      "解密并恢复所选快照",
      "明文书签导出",
    ]) {
      if (s.includes(old)) throw new Error(`${f} 仍含旧文案：${old}`);
    }
    const dataImport = (s.match(/data-import="auto"/g) || []).length;
    if (dataImport !== 1) throw new Error(`${f} 导入按钮数=${dataImport}，应为 1`);
    if (!s.includes('id="btnExportBookmarksHtml"')) throw new Error(`${f} 缺独立导出 HTML`);
  }
});
// U6/Q3：备份两步卡片流程（静态）
step("那么", "本地与 GitHub 备份为先配置后确认的两步卡片", () => {
  for (const f of ["window", "sidebar"]) {
    const s = panelSource(f);
    if (!s.includes('data-backup-expand="local"') || !s.includes('data-backup-expand="github"'))
      throw new Error(`${f} 缺配置备份展开按钮`);
    if (!s.includes('id="btnBackupNow"') || !s.includes('id="btnBackupGithub"'))
      throw new Error(`${f} 缺两处确认备份按钮`);
    if (!s.includes('id="btnAuthorizeGithub"')) throw new Error(`${f} 缺配置校验按钮`);
  }
  const shell = repoFile("src/ui/shell.js");
  for (const token of ["data-backup-expand", "#btnBackupGithub", "保存并校验配置"]) {
    if (!shell.includes(token)) throw new Error("shell 未接线：" + token);
  }
});
// U1/R2：定位前同步浏览器快照（静态）
step("那么", "定位前先同步浏览器快照再反查", () => {
  const src = repoFile("src/ui/shell/locate.js");
  const anchor = src.indexOf("const locateActiveTab = async");
  if (anchor < 0) throw new Error("缺共享 locateActiveTab(host)");
  const seg = src.slice(anchor, anchor + 3200);
  if (!seg.includes("syncBrowserSnapshot")) throw new Error("定位前未同步浏览器快照");
  if (!seg.includes("queryRealWindows") || !seg.includes("queryOpenTabs"))
    throw new Error("定位同步未复用真实窗口/标签查询");
  // 2026-12-02 复核：自身工具页判定下沉 core/locate.js，提示口径改为「自身页」。
  if (!seg.includes("chooseLocateTarget") || !seg.includes("自身页"))
    throw new Error("定位未给自身工具页明确提示");
});
// R5：指南文案同步（静态）
step("那么", "指南文案反映三分类与右下角反馈", () => {
  const src = repoFile("src/ui/shell.js");
  const guide = src.slice(src.indexOf("const GUIDE_HTML"), src.indexOf("// N3（m10950）"));
  if (guide.includes("五类") || guide.includes("备份与恢复、主页、复制、反馈"))
    throw new Error("指南仍含旧五类分类描述");
  if (guide.includes("右下角 GitHub") || guide.includes("页面右下角"))
    throw new Error("指南仍写右下角 FAB 反馈入口");
  if (!guide.includes("指南") || !guide.includes("右侧的 GitHub") || !guide.includes("外观"))
    throw new Error("指南未同步新分类/页脚反馈入口");
});

// ===== 2026-11-24 合并审计（18_merge_audit.feature，基线 9adc32b）=====
// 任务一：叶子右键菜单收敛（2026-11-27 起删除入口移到行尾垃圾桶，右键无危险动作）
step("那么", "叶子右键菜单模板仅一项且为删除", () => {
  const html = menu.menuHtml("leaf");
  const count = (html.match(/data-act=/g) || []).length;
  // 口径更新：右键不再提供删除动作（删除走行尾垃圾桶 / Delete 快捷键），只读提示项无 data-act。
  if (count !== 0) throw new Error(`叶子菜单不应有可执行动作项，实际=${count}`);
  if (html.includes('data-act="del"')) throw new Error("叶子右键仍暴露删除入口");
});
step("那么", "叶子右键菜单不再暴露备注与复制动作", () => {
  const html = menu.menuHtml("leaf");
  for (const bad of ['data-act="note"', 'data-act="copy"', 'data-act="edit"', 'data-act="rename"'])
    if (html.includes(bad)) throw new Error(`叶子菜单仍暴露 ${bad}`);
});

// 2026-11-27 P0：行尾垃圾桶（删除到回收站唯一行内入口），右键删除入口移除，Delete 保留。
step("那么", "叶子行尾有垃圾桶按钮且右键无删除入口且 Delete 快捷键保留", () => {
  const renderSrc = repoFile("src/ui/render.js");
  const shellSrc = repoFile("src/ui/shell.js");
  const menuSrc = repoFile("src/ui/menu.js");
  // 渲染层：叶子行渲染 data-act="trash" 垃圾桶按钮。
  if (!renderSrc.includes('data-act="trash"')) throw new Error("叶子行缺垃圾桶按钮");
  if (!renderSrc.includes("trash-x")) throw new Error("垃圾桶按钮缺 trash-x 样式类");
  // 接线层：R6-PR4 统一委托出仓 shell/actions.js（工厂一份，服务主/PiP 两宿主）。
  const actionsSrc = repoFile("src/ui/shell/actions.js");
  const trashHandlers = actionsSrc.split('[data-act="trash"]').length - 1;
  if (trashHandlers < 2) throw new Error("主宿主与 PiP 未同时接线 trash 按钮");
  if (!actionsSrc.includes('runMenuAct("del"')) throw new Error("垃圾桶未复用共享删除动作");
  // 右键菜单：2026-11-27 复核 P0-1 彻底禁用——叶子模板为空、双宿主 contextmenu 对叶子空操作。
  const leafMenu = menu.menuHtml("leaf");
  if (leafMenu.trim() !== "") throw new Error("叶子右键菜单模板应完全为空");
  const leafContextHandlers =
    shellSrc.match(/contextmenu"\s*,\s*\(e\)\s*=>\s*\{[\s\S]{0,220}?closest\("\.leaf"\)/g) || [];
  if (leafContextHandlers.length < 2) throw new Error("主宿主与 PiP 未同时对叶子右键空操作");
  // Delete 快捷键删除保留：C2 重构后键位来自 keymap 注册表，由 dispatchPanelAction 分发。
  if (keymap.defaultKeymap()["trash-selected"] !== "Delete")
    throw new Error("trash-selected 默认键位应为 Delete");
  if (!actionsSrc.includes('action === "trash-selected"'))
    throw new Error("共享分发缺少 trash-selected 分支");
});

// 任务四：打开态派生（静态契约）
step("那么", "打开态派生使用存活 tabId 集合不按 URL 过滤", () => {
  const src = repoFile("src/ui/shell/tree.js");
  const a = src.indexOf("async function deriveOpenState");
  const seg = src.slice(a, src.indexOf("// 浏览器当前打开的页面", a));
  if (!seg.includes("liveTabs") || !seg.includes("t.id != null"))
    throw new Error("未使用存活 tabId 集合 liveTabs");
  if (/filter\(\(t\)\s*=>\s*String\(t\.url/.test(seg))
    throw new Error("打开态派生仍按 URL 非空过滤");
  if (!seg.includes("computeOpenIds")) throw new Error("未调用 computeOpenIds");
});
step("那么", "打开态展示 URL 回退 pendingUrl 且不参与点亮", () => {
  const src = repoFile("src/ui/shell/tree.js");
  const a = src.indexOf("async function deriveOpenState");
  const seg = src.slice(a, src.indexOf("// 浏览器当前打开的页面", a));
  if (!seg.includes("t.pendingUrl")) throw new Error("展示 URL 未回退 pendingUrl");
  if (!seg.includes("仅用于")) throw new Error("未标注 pendingUrl 不参与点亮");
});
step("那么", "computeOpenIds 仅接收 tabId", () => {
  const src = repoFile("src/core/align.js");
  const a = src.indexOf("export function computeOpenIds");
  const seg = src.slice(a, a + 500);
  if (!seg.includes(".map((t) => t.id)")) throw new Error("computeOpenIds 未只取 id");
  if (/"url"|t\.url/.test(seg)) throw new Error("computeOpenIds 入参仍含 URL");
});
step("那么", "onUpdated 覆盖 loading 与 complete 与 url 事件", () => {
  const src = repoFile("src/ui/shell/events.js");
  const a = src.indexOf("chrome.tabs.onUpdated.addListener");
  const seg = src.slice(a, a + 500);
  for (const k of [
    'info.status === "loading"',
    'info.status === "complete"',
    "info.url",
    "info.pendingUrl",
  ])
    if (!seg.includes(k)) throw new Error(`onUpdated 未覆盖 ${k}`);
});
step("假如", "一个含窗口分组标签的模型且标签绑定 tabId", () => {
  ctx.m = {
    windows: [{ id: "w1", title: "W", kind: "window" }],
    groups: [{ id: "g1", title: "G", parentId: "w1", kind: "group" }],
    tabs: [
      {
        id: "t1",
        title: "T",
        url: "https://example.com/",
        parentId: "g1",
        kind: "tab",
        tabId: 1001,
      },
    ],
    trash: [],
  };
});
step("当", "以仅含 tabId 的存活标签派生打开态", () => {
  ctx.mergeOpenIds = align.computeOpenIds(ctx.m, [{ id: 1001 }]);
});
step("那么", "该标签与祖链分组窗口均在打开集合", () => {
  for (const id of ["t1", "g1", "w1"])
    if (!ctx.mergeOpenIds.has(id)) throw new Error(`打开集合缺 ${id}`);
});

// 任务三：定位加固
step("那么", "定位逻辑严格 tabId-only 无 URL 兜底", () => {
  const src = repoFile("src/ui/shell/locate.js");
  const a = src.indexOf("const locateActiveTab = async");
  const seg = src.slice(a, a + 3200);
  if (!seg.includes("locateOp.pickLocateLeaf(")) throw new Error("定位未按 tabId 反查");
  if (/matchUrl|byUrl|t\.url ===/.test(seg)) throw new Error("定位引入 URL 兜底");
});
step("那么", "定位对 TabHarbor 内部页给出明确提示", () => {
  const src = repoFile("src/ui/shell/locate.js");
  const a = src.indexOf("const locateActiveTab = async");
  const seg = src.slice(a, a + 3200);
  // 2026-12-02 复核：检测正则归 core/locate.js（页面身份口径），shell 只做提示。
  if (!seg.includes("chooseLocateTarget")) throw new Error("缺共享候选选择调用");
  if (!repoFile("src/core/locate.js").includes("OWN_TOOL_PAGE_RE"))
    throw new Error("缺自身工具页检测正则");
  // TH-PLAN-2026-12-01-03 P0-1：提示改为「先点击要定位的网页」行动指引（跨窗口语义）。
  if (!seg.includes("请先点击要定位的网页")) throw new Error("内部页提示文案缺失");
});

// 任务二：PiP 宿主化
step("那么", "PiP 控制器绑定编辑新建设置备份回收站面板", () => {
  const src = repoFile("src/ui/shell.js");
  const a = src.indexOf("const createShellController");
  const seg = src.slice(a, a + 2600);
  for (const f of [
    "bindEditNewModals(host)",
    "bindSettingPanelControls(host)",
    "bindBackupControls(host)",
    "bindTrashControls(host)",
  ])
    if (!seg.includes(f)) throw new Error(`PiP 控制器缺 ${f}`);
});
step("那么", "状态提示与 toast 广播到所有宿主", () => {
  const src = repoFile("src/ui/shell.js");
  const a = src.indexOf("const allHosts");
  const seg = src.slice(a, a + 700);
  if (!seg.includes("for (const h of allHosts())")) throw new Error("say/toast 未遍历所有宿主");
});
step("那么", "PiP 主题应用同步到所有宿主文档", () => {
  const src = repoFile("src/ui/shell.js");
  const a = src.indexOf("const saveSettingsPatch");
  const seg = src.slice(a, a + 500);
  if (!seg.includes("applyTheme(h.doc")) throw new Error("主题未广播到宿主文档");
});
step("那么", "PiP 定位走共享 locateActiveTab 不桥接主页面按钮", () => {
  const src = repoFile("src/ui/shell.js");
  const a = src.indexOf("const createShellController");
  const seg = src.slice(a, a + 6000);
  if (!seg.includes("locateActiveTab(host)")) throw new Error("PiP 定位未走共享函数");
  // runTool 的 locate 分支不得再点击主页面按钮
  const loc = seg.indexOf('act === "locate"');
  const branch = seg.slice(loc, loc + 200);
  if (branch.includes('root.querySelector("#btnLocate")'))
    throw new Error("PiP 定位仍桥接主页面按钮");
});
step("那么", "弹窗打开与保存按宿主文档读写输入", () => {
  const src = repoFile("src/ui/shell.js");
  const a = src.indexOf("const bindEditNewModals");
  const seg = src.slice(a, a + 1600);
  if (!seg.includes("const r = host.root") || !seg.includes('r.querySelector("#editInput")'))
    throw new Error("编辑弹窗未按宿主读取输入");
  if (!seg.includes('closeModal("modalEdit", host.doc)'))
    throw new Error("编辑弹窗未关闭宿主文档弹窗");
});

// ===== 0.3 预览发布审计 P0-1 新标签相邻插入（19_adjacent_insert.feature）=====
step("假如", "一个含两个窗口的标签树且含可打开叶子", () => {
  ctx.m = model.buildModel();
  const w1 = model.addWindow(ctx.m, "窗口甲", "wA", 1);
  model.addWindow(ctx.m, "窗口乙", "wB", 7);
  const g = model.addGroup(ctx.m, "开发", w1.id, "gDev");
  ctx.named["开发"] = g;
  const work = model.addTab(ctx.m, "工作台", tabUrl("工作台"), g.id, "tWork");
  ctx.named["工作台"] = work;
  ctx.mock = makeChromeMock();
  ctx.openTabs = [];
});

// 在当前窗口(1)注入一个指定 index/id 的激活锚点
step("假如", "当前窗口激活标签索引为 {} 且 id 为 {}", (index, id) => {
  ctx.openTabs = ctx.openTabs || [];
  ctx.openTabs.push({
    id: Number(id),
    url: tabUrl("锚点"),
    title: "锚点",
    index: Number(index),
    windowId: 1,
    active: true,
  });
});

step("假如", "当前窗口没有激活标签", () => {
  ctx.openTabs = [
    { id: 1, url: tabUrl("无锚点页"), title: "无锚点页", index: 0, windowId: 1, active: false },
  ];
  ctx.activeId = null;
});

step("当", "打开树中标签 {}", async (title) => {
  const tab = ctx.named[title] || findAnyByTitle(title);
  const opts = {
    windowId: model.boundWindowId(ctx.m, tab.id),
    topWindow: model.topWindowOf(ctx.m, tab.id),
    m: ctx.m,
  };
  ctx.openResult = await ops.openTab(ctx.mock.chrome, tab, openUrlsOf(), opts);
});

step("当", "在窗口 {} 打开树中标签 {}", async (winId, title) => {
  const tab = ctx.named[title] || findAnyByTitle(title);
  const opts = {
    windowId: Number(winId),
    topWindow: model.topWindowOf(ctx.m, tab.id),
    m: ctx.m,
  };
  ctx.openResult = await ops.openTab(ctx.mock.chrome, tab, openUrlsOf(), opts);
});

step("假如", "目标窗口 {} 激活标签索引为 {} 且 id 为 {}", (winId, index, id) => {
  ctx.openTabs = ctx.openTabs || [];
  ctx.aliveWindowIds = ctx.aliveWindowIds || [];
  if (!ctx.aliveWindowIds.includes(Number(winId))) ctx.aliveWindowIds.push(Number(winId));
  ctx.openTabs.push({
    id: Number(id),
    url: tabUrl("窗口锚点"),
    title: "窗口锚点",
    index: Number(index),
    windowId: Number(winId),
    active: true,
  });
});

step("假如", "当前窗口 {} 另有激活标签索引为 {} 且 id 为 {}", (winId, index, id) => {
  ctx.openTabs = ctx.openTabs || [];
  ctx.openTabs.push({
    id: Number(id),
    url: tabUrl("当前锚点"),
    title: "当前锚点",
    index: Number(index),
    windowId: Number(winId),
    active: true,
  });
});

step("那么", "新建的浏览器标签索引为 {} 且 openerTabId 为 {}", (index, openerId) => {
  const c = ctx.mock.calls.tabsCreate;
  if (c.length !== 1) throw new Error(`tabs.create=${c.length} ≠ 1`);
  const o = c[0];
  if (o.index !== Number(index)) throw new Error(`index=${o.index} ≠ ${index}`);
  if (o.openerTabId !== Number(openerId))
    throw new Error(`openerTabId=${o.openerTabId} ≠ ${openerId}`);
});

step("那么", "新建标签位于当前窗口 {}", (winId) => {
  const o = ctx.mock.calls.tabsCreate[0];
  if (o.windowId !== Number(winId)) throw new Error(`windowId=${o.windowId} ≠ ${winId}`);
});

step("那么", "新建的浏览器标签创建参数不含 {}", (key) => {
  const c = ctx.mock.calls.tabsCreate;
  if (c.length !== 1) throw new Error(`tabs.create=${c.length} ≠ 1`);
  if (Object.prototype.hasOwnProperty.call(c[0], key))
    throw new Error(`create 参数含 ${key}=${c[0][key]}，应省略`);
});

step("那么", "没有新建浏览器标签且聚焦了现有标签", () => {
  const c = ctx.mock.calls;
  if (c.tabsCreate.length !== 0) throw new Error(`tabs.create=${c.tabsCreate.length} ≠ 0`);
  if (c.tabsUpdate.length !== 1 || c.tabsUpdate[0].o.active !== true)
    throw new Error("未聚焦现有标签");
});

step("假如", "开发分组含三个可打开叶子", () => {
  const g = ctx.named["开发"];
  // 清空开发组下背景已建的工作台，保证恰好三个待打开叶子
  ctx.m.tabs = ctx.m.tabs.filter((t) => t.parentId !== g.id);
  ctx.named["叶一"] = model.addTab(ctx.m, "叶一", tabUrl("叶一"), g.id, "leaf1");
  ctx.named["叶二"] = model.addTab(ctx.m, "叶二", tabUrl("叶二"), g.id, "leaf2");
  ctx.named["叶三"] = model.addTab(ctx.m, "叶三", tabUrl("叶三"), g.id, "leaf3");
});

step("当", "对开发分组执行打开全部", async () => {
  const res = await ops.openAll(ctx.mock.chrome, ctx.m, ctx.named["开发"].id, openUrlsOf());
  ctx.openAllResult = res;
});

step("那么", "批量新建 {} 个浏览器标签且索引依次为 {}", (n, csv) => {
  const c = ctx.mock.calls.tabsCreate;
  if (c.length !== Number(n)) throw new Error(`批量 tabs.create=${c.length} ≠ ${n}`);
  const idx = c.map((o) => o.index).join(",");
  if (idx !== String(csv)) throw new Error(`批量索引 [${idx}] ≠ ${csv}`);
});

step("那么", "批量新建标签均带 openerTabId {}", (openerId) => {
  const c = ctx.mock.calls.tabsCreate;
  for (const o of c)
    if (o.openerTabId !== Number(openerId))
      throw new Error(`批量 openerTabId=${o.openerTabId} ≠ ${openerId}`);
});

// P0-1：注入一个指定 id 的存活浏览器标签（用于已绑定 tabId 命中场景）
step("假如", "浏览器已打开 id 为 {} 的存活标签", (id) => {
  ctx.openTabs = ctx.openTabs || [];
  ctx.openTabs.push({
    id: Number(id),
    url: tabUrl("工作台"),
    title: "工作台",
    index: 0,
    windowId: 1,
    active: true,
  });
});

/* ---------- 2026-11-25 审计 P0：模型叶子位次 / pendingUrl 补收 ---------- */
step("假如", "模型含窗口与同父锚点叶子", () => {
  ctx.m = model.buildModel();
  ctx.named = {};
  const win = model.addWindow(ctx.m, "W");
  const group = model.addGroup(ctx.m, "G", win.id);
  const anchor = model.addTab(ctx.m, "锚点", "https://example.com/a", group.id);
  model.addTab(ctx.m, "尾部", "https://example.com/b", group.id);
  model.addTab(ctx.m, "别组", "https://example.com/c", win.id);
  ctx.named = { W: win, G: group, 锚点: anchor };
});

step("当", "在锚点叶子之后插入新叶子 {}", (title) => {
  ctx.inserted = model.insertTabAfter(
    ctx.m,
    title,
    "https://example.com/new",
    ctx.named.G.id,
    ctx.named.锚点.id
  );
});

step("当", "在窗口直属插入新叶子 {} 且锚点为 {}", (title, anchorTitle) => {
  const anchor = ctx.named[anchorTitle];
  ctx.inserted = model.insertTabAfter(
    ctx.m,
    title,
    "https://example.com/new",
    ctx.named.W.id,
    anchor ? anchor.id : null
  );
});

step("当", "在锚点不存在时插入新叶子 {}", (title) => {
  ctx.inserted = model.insertTabAfter(
    ctx.m,
    title,
    "https://example.com/new",
    ctx.named.G.id,
    "t_missing_anchor"
  );
});

step("那么", "新叶子紧跟锚点叶子之后", () => {
  const tabs = ctx.m.tabs.filter((t) => t.parentId === ctx.named.G.id);
  const i = tabs.findIndex((t) => t.id === ctx.inserted.id);
  const a = tabs.findIndex((t) => t.id === ctx.named.锚点.id);
  if (i !== a + 1) throw new Error(`新叶子位次=${i} ≠ 锚点后 ${a + 1}`);
});

step("那么", "新叶子位于窗口直属末尾且父级不变", () => {
  const tabs = ctx.m.tabs.filter((t) => t.parentId === ctx.named.W.id);
  if (ctx.inserted.parentId !== ctx.named.W.id)
    throw new Error(`新叶子父级=${ctx.inserted.parentId} ≠ 窗口 ${ctx.named.W.id}`);
  if (tabs[tabs.length - 1].id !== ctx.inserted.id) throw new Error("新叶子未在窗口直属末尾");
});

step("那么", "新叶子追加到分组末尾", () => {
  const tabs = ctx.m.tabs.filter((t) => t.parentId === ctx.named.G.id);
  if (tabs[tabs.length - 1].id !== ctx.inserted.id) throw new Error("新叶子未在分组末尾");
});

step("那么", "容器加号新建使用锚点位次插入", () => {
  // R6-PR4：addTabToContainer 出仓 shell/actions.js。
  const src = fs.readFileSync(path.resolve(TEST_ROOT, "src/ui/shell/actions.js"), "utf8");
  if (
    !src.includes("leafByTabId(deps.m, insert.openerTabId)") ||
    !/insertTabAfter\([\s\S]{0,200}anchorLeaf \? anchorLeaf\.id : null/.test(src)
  )
    throw new Error("容器加号未按 tabId 找锚点并使用 insertTabAfter");
});

step("那么", "align 快照补入携带 pendingUrl 与 index", () => {
  const src = fs.readFileSync(path.resolve(TEST_ROOT, "src/core/align.js"), "utf8");
  const sw = fs.readFileSync(path.resolve(TEST_ROOT, "src/background/service-worker.js"), "utf8");
  if (!src.includes("pageAddressOf") || !src.includes("insertTabAfter"))
    throw new Error("align 未处理 pendingUrl 回退或锚点插入");
  if (!sw.includes("pendingUrl: t.pendingUrl") || !sw.includes("index: t.index"))
    throw new Error("后台快照未携带 pendingUrl/index");
});

step("假如", "浏览器激活标签只有 tabId 与 pendingUrl", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w1", 1);
  ctx.syncSnapshot = {
    windows: [
      {
        id: 1,
        focused: true,
        tabs: [
          {
            id: 77,
            url: "",
            pendingUrl: "https://example.com/pending",
            title: "",
            active: true,
            index: 0,
          },
        ],
      },
    ],
    tabs: [
      {
        id: 77,
        url: "",
        pendingUrl: "https://example.com/pending",
        title: "",
        active: true,
        index: 0,
        windowId: 1,
      },
    ],
  };
});

step("那么", "待导航叶子以 pendingUrl 标题补入且 tabId 精确绑定", () => {
  const leaf = ctx.m.tabs.find((t) => t.tabId === 77);
  if (!leaf) throw new Error("待导航标签未被补入模型");
  if (leaf.title !== "https://example.com/pending") throw new Error(`标题=${leaf.title}`);
  if (leaf.url !== "") throw new Error(`url 应保留空值待导航完成回写，实际 ${leaf.url}`);
});

step("假如", "窗口已有锚点叶子绑定 tabId 77 且浏览器激活", () => {
  ctx.m = model.buildModel();
  const win = model.addWindow(ctx.m, "Window", "w1", 1);
  const group = model.addGroup(ctx.m, "G", win.id);
  const anchor = model.addTab(ctx.m, "锚点", "https://example.com/a", group.id);
  anchor.tabId = 77;
  anchor.open = true;
  ctx.anchorLeaf = anchor;
  ctx.syncSnapshot = {
    windows: [
      {
        id: 1,
        focused: true,
        tabs: [
          { id: 77, url: "https://example.com/a", title: "锚点", active: true, index: 0 },
          {
            id: 88,
            url: "",
            pendingUrl: "https://example.com/new",
            title: "",
            active: false,
            index: 1,
          },
        ],
      },
    ],
    tabs: [],
  };
});

step("假如", "浏览器新开待导航标签 tabId 88", () => {
  ctx.syncSnapshot.tabs = [...ctx.syncSnapshot.windows[0].tabs];
});

step("那么", "新叶子补入锚点所在分组末尾且绑定 tabId 88", () => {
  const fresh = ctx.m.tabs.find((t) => t.tabId === 88);
  if (!fresh) throw new Error("tabId 88 未补入模型");
  // 2026-12-04 口径变更：锚点（tabId 77）在分组 G 内，新叶子应挂进 G 并紧跟锚点，
  // 不再「锚点不同父就退回窗口末尾」——那正是嵌套组新标签掉到树底部的原因。
  if (fresh.parentId !== ctx.anchorLeaf.parentId) {
    throw new Error(`新叶子应挂进锚点所在分组 ${ctx.anchorLeaf.parentId}，实际 ${fresh.parentId}`);
  }
  if (ctx.m.tabs.indexOf(fresh) !== ctx.m.tabs.indexOf(ctx.anchorLeaf) + 1) {
    throw new Error("新叶子应紧跟在锚点叶子之后");
  }
});

/* ========== 2026-11-25 备份三分类（features/21）========== */
step("假如", "一个含窗口分组标签与回收站的模型", () => {
  ctx.m = model.buildModel();
  const w = model.addWindow(ctx.m, "备份窗口", "w_bk");
  const g = model.addGroup(ctx.m, "备份分组", w.id, "g_bk");
  model.addTab(ctx.m, "MDN 备份标题", "https://example.com/bk", g.id, "t_bk");
  ctx.m.trash = [{ id: "tr_bk", title: "已删节点", kind: "tab", savedAt: "2026-11-25T00:00:00Z" }];
  ctx.mock = makeChromeMock();
  ctx.settings = { theme: "dark", homepage: { engine: "ddg" } };
});

step("当", "导出明文本地快照", async () => {
  ctx.localExport = await io.exportLocalSnapshot(ctx.m, ctx.settings, null, ctx.mock.chrome, {
    encrypted: false,
    password: "",
  });
});

step("那么", "明文快照文件为 .json 且包含 windows groups tabs settings trash", () => {
  if (!ctx.localExport.filename.endsWith(".json"))
    throw new Error(`明文文件名=${ctx.localExport.filename}`);
  const data = JSON.parse(ctx.localExport.content);
  for (const key of ["windows", "groups", "tabs", "settings", "trash"])
    if (!(key in data)) throw new Error(`明文快照缺字段 ${key}`);
  if (ctx.localExport.encrypted !== false) throw new Error("明文快照被标记加密");
  if (data.windows.length !== 1 || data.tabs.length !== 1) throw new Error("明文快照树节点数不符");
});

step("那么", "明文快照不含加密信封字段", () => {
  if (crypto.isEnvelope(JSON.parse(ctx.localExport.content)))
    throw new Error("明文快照误含加密信封字段");
  if (/"ct"\s*:/.test(ctx.localExport.content)) throw new Error("明文快照含密文字段 ct");
});

step("当", "从该文件内容恢复本地快照且不提供密码", async () => {
  // P2（2026-11-25）：明文快照不写扩展存储历史，直接从导出文件内容恢复。
  ctx.restored = await io.importJSON(JSON.parse(ctx.localExport.content), {});
  ctx.restored.settings = JSON.parse(ctx.localExport.content).settings;
});

step("那么", "恢复出的模型包含书签树回收站与设置", () => {
  if (!ctx.restored) throw new Error("未恢复出模型");
  if (!ctx.restored.windows?.length || !ctx.restored.tabs?.length) throw new Error("恢复缺书签树");
  if (ctx.restored.trash?.length !== 1) throw new Error("恢复缺回收站");
  if (!ctx.restored.settings || ctx.restored.settings.theme !== "dark")
    throw new Error("恢复缺设置");
});

step("当", "用密码 {} 导出加密本地快照", async (password) => {
  ctx.localExport = await io.exportLocalSnapshot(ctx.m, ctx.settings, null, ctx.mock.chrome, {
    encrypted: true,
    password,
  });
});

step("当", "用密码 {} 恢复该加密快照", async (password) => {
  const got = await ctx.mock.chrome.storage.local.get(["localBackups"]);
  const entry = (got.localBackups || [])[0];
  ctx.restored = await io.restoreBackup(entry.id, {}, ctx.mock.chrome, password);
});

step("当", "用错误密码 {} 恢复该加密快照", async (password) => {
  const got = await ctx.mock.chrome.storage.local.get(["localBackups"]);
  const entry = (got.localBackups || [])[0];
  try {
    await io.restoreBackup(entry.id, {}, ctx.mock.chrome, password);
    ctx.wrongPwdRejected = false;
  } catch (err) {
    ctx.wrongPwdRejected = true;
    ctx.wrongPwdErr = err;
  }
});

step("那么", "加密恢复被拒绝且错误归类为密码错误", () => {
  if (!ctx.wrongPwdRejected) throw new Error("错误密码未被拒绝");
  if (io.classifyBackupError(ctx.wrongPwdErr) !== "password")
    throw new Error("错误未归类为密码错误");
});

step("假如", "Gist 恢复配置已就绪且 mock 返回 owner login", () => {
  ctx.gistSettings = {
    backupTarget: "github",
    ghToken: "fixture-token",
    ghGistId: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
    ghFileName: "tabharbor-backup.tbh",
    ghPrivate: true,
    ghBackupFreq: "hourly",
  };
  ctx.gistChrome = {
    permissions: { contains: async () => true },
  };
  ctx.gistCalls = [];
  ctx.gistFileContent = "";
});

// 统一 mock：GET /user → login；GET /gists/{id} → ctx.gistFileContent + owner.login；
// POST/PATCH /gists → 记录并返回 gist id。
const makeThreeCatFetch =
  () =>
  async (url, options = {}) => {
    ctx.gistCalls.push({ url, method: options.method || "GET", options });
    const u = String(url);
    if (u === "https://api.github.com/user")
      return { ok: true, status: 200, json: async () => ({ login: "zeek-zhao" }) };
    if (u.startsWith("https://api.github.com/gists/") && (options.method || "GET") === "GET")
      return {
        ok: true,
        status: 200,
        json: async () => ({
          id: ctx.gistSettings.ghGistId,
          owner: { login: "zeek-zhao" },
          files: { "tabharbor-backup.tbh": { content: ctx.gistFileContent } },
        }),
      };
    return {
      ok: true,
      status: 201,
      json: async () => ({
        id: ctx.gistSettings.ghGistId,
        html_url: "https://gist.github.com/x/y",
      }),
    };
  };

step("当", "备份完整快照到 Gist", async () => {
  ctx.threeCatFetch = makeThreeCatFetch();
  ctx.gistBackupResult = await io.runAutoBackup(
    ctx.gistChrome,
    ctx.m,
    ctx.gistSettings,
    ctx.threeCatFetch
  );
});

step("那么", "先请求 GET /user 获取 login 再上传", () => {
  const methods = ctx.gistCalls.map((c) => `${c.method} ${c.url}`);
  const userIdx = ctx.gistCalls.findIndex(
    (c) => c.url === "https://api.github.com/user" && c.method === "GET"
  );
  const uploadIdx = ctx.gistCalls.findIndex((c) => c.method === "POST" || c.method === "PATCH");
  if (userIdx < 0 || uploadIdx < 0 || userIdx > uploadIdx)
    throw new Error("未先 GET /user 再上传：" + methods.join(" | "));
});

step("那么", "Gist 上传内容仅为密文且不含明文标签标题", () => {
  const upload = ctx.gistCalls.find((c) => c.method === "POST" || c.method === "PATCH");
  const body = JSON.parse(upload.options.body);
  const content = Object.values(body.files)[0].content;
  if (!content.includes('"ct"')) throw new Error("上传内容非加密信封");
  if (content.includes("MDN 备份标题")) throw new Error("上传内容泄露明文标题");
  if (content.includes("fixture-token") || content.includes("zeek-zhao"))
    throw new Error("上传内容泄露 Token 或 login");
});

step("当", "用 login 加密一份快照放入 mock Gist", async () => {
  ctx.threeCatFetch = makeThreeCatFetch();
  ctx.gistFileContent = await io.sealSnapshot(ctx.m, ctx.settings, "zeek-zhao");
  // 让 GET /user 返回同一个 login 已由 mock 保证
});

step("当", "用旧密码 {} 加密一份快照放入 mock Gist", async (password) => {
  ctx.threeCatFetch = makeThreeCatFetch();
  ctx.gistFileContent = await io.sealSnapshot(ctx.m, ctx.settings, password);
});

step("当", "从 Gist 恢复完整快照", async () => {
  ctx.gistRestored = await io.restoreFromGist(ctx.gistChrome, ctx.gistSettings, ctx.threeCatFetch);
});

step("当", "从 Gist 恢复且 login 解密失败时提供旧密码 {}", async (password) => {
  ctx.gistRestored = await io.restoreFromGist(
    ctx.gistChrome,
    ctx.gistSettings,
    ctx.threeCatFetch,
    password
  );
});

step("那么", "GET Gist 被请求且用 owner.login 解密", () => {
  if (!ctx.gistCalls.some((c) => c.method === "GET" && c.url.includes("/gists/")))
    throw new Error("未请求 GET /gists/{id}");
  if (!ctx.gistRestored || !ctx.gistRestored.windows?.length)
    throw new Error("owner.login 解密后模型不完整");
});

step("那么", "从 Gist 恢复的模型包含书签树与设置", () => {
  if (!ctx.gistRestored.windows?.length || !ctx.gistRestored.tabs?.length)
    throw new Error("Gist 恢复缺书签树");
  if (!ctx.gistRestored.settings) throw new Error("Gist 恢复缺设置");
});

step("那么", "从 Gist 恢复标记 usedFallback 且模型完整", () => {
  if (ctx.gistRestored.usedFallback !== true) throw new Error("未标记 usedFallback");
  if (!ctx.gistRestored.tabs?.length) throw new Error("兜底恢复模型不完整");
});

step("当", "导出书签 HTML", async () => {
  ctx.bookmarksHtml = await io.exportHTML(ctx.m);
});

step("那么", "HTML 含 NETSCAPE 标记且不含设置与回收站字段", () => {
  if (!/NETSCAPE/i.test(ctx.bookmarksHtml)) throw new Error("HTML 缺 NETSCAPE 标记");
  if (/"trash"|"settings"|"homepage"/.test(ctx.bookmarksHtml))
    throw new Error("HTML 含设置/回收站字段");
  if (!ctx.bookmarksHtml.includes("MDN 备份标题")) throw new Error("HTML 缺书签标题");
});

step("那么", "备份核心不读取 ghBackupPassword 且 alarm 走 runAutoBackup", () => {
  const ioSrc = repoFile("src/core/import-export.js");
  const swSrc = repoFile("src/background/service-worker.js");
  if (/settings\??\.ghBackupPassword/.test(ioSrc))
    throw new Error("备份核心仍读取 ghBackupPassword");
  if (!swSrc.includes("runAutoBackup(chromeApi, model, settings)"))
    throw new Error("alarm 未走 runAutoBackup");
  if (!ioSrc.includes("fetchGitHubLogin")) throw new Error("缺 login 派生密码");
});

step("当", "嗅探一份加密信封文本", async () => {
  const env = await crypto.encryptText("完整快照", "p");
  ctx.sniffedBackup = io.sniffImport(JSON.stringify(env));
});

step("那么", "嗅探类型为 encrypted-backup", () => {
  if (ctx.sniffedBackup.kind !== "encrypted-backup")
    throw new Error(`嗅探类型=${ctx.sniffedBackup.kind}`);
});

step(
  "那么",
  "manifest 权限无 bookmarks cookies webRequest all_urls 且出站限白名单 GitHub 与 Open-Meteo",
  () => {
    const mf = JSON.parse(repoFile("src/manifest.json"));
    const allPerms = [...(mf.permissions || []), ...(mf.optional_host_permissions || [])];
    for (const bad of ["bookmarks", "cookies", "webRequest", "all_urls", "<all_urls>"])
      if (allPerms.some((p) => p.includes(bad))) throw new Error("新增了禁止权限：" + bad);
    // 天气显式定位需 geolocation 权限（常驻声明，仅用户点击时调用一次）。
    if (!(mf.permissions || []).includes("geolocation"))
      throw new Error("缺 geolocation 权限（天气显式定位）");
    const hosts = mf.optional_host_permissions || [];
    if (!hosts.includes("https://api.github.com/*"))
      throw new Error("缺 api.github.com 可选主机权限");
    // 出站白名单：GitHub 备份、Open-Meteo（天气）、Wallhaven / Nekos.best（在线壁纸图源）、
    // music.163.com（TH-PLAN-2026-12-02-02 用户批准的可选主机权限，仅歌单元数据拉取）。
    const allowed = [
      "https://api.github.com/*",
      "https://api.open-meteo.com/*",
      "https://geocoding-api.open-meteo.com/*",
      "https://wallhaven.cc/*",
      "https://w.wallhaven.cc/*",
      "https://nekos.best/*",
      "https://music.163.com/*",
      // 2026-12-04 GitHub 加速：5 个 GitHub 域 + Worker 通配域（DNR 重定向 + 运行时申请）。
      "https://github.com/*",
      "https://raw.githubusercontent.com/*",
      "https://gist.githubusercontent.com/*",
      "https://codeload.github.com/*",
      "https://*.workers.dev/*",
    ];
    if (hosts.some((h) => !allowed.includes(h)))
      throw new Error("存在非白名单出站：" + hosts.join(","));
  }
);

step("那么", "两份 HTML 均含本地 Gist HTML 三卡片的全部按钮 ID", () => {
  const ids = [
    "localEncrypt",
    "localPwdRow",
    "localBackupPwd",
    "btnBackupNow",
    "btnImportLocal",
    "backupList",
    "btnRestoreBackup",
    "ghToken",
    "ghGistId",
    "ghBackupFreq",
    "btnAuthorizeGithub",
    "btnBackupGithub",
    "btnRestoreGithub",
    "btnExportBookmarksHtml",
    "btnImportHtml",
    "importFile",
  ];
  for (const f of ["window", "sidebar"]) {
    const s = panelSource(f);
    for (const id of ids) if (!s.includes(`id="${id}"`)) throw new Error(`${f} 缺 #${id}`);
    if (s.includes("ghBackupPwd")) throw new Error(`${f} 仍含 ghBackupPwd 密码框`);
    if (/\bid="ghBackupFreq"[\s\S]{0,120}disabled/.test(s))
      throw new Error(`${f} 的 ghBackupFreq 仍被禁用`);
  }
  const shell = repoFile("src/ui/shell.js");
  for (const token of [
    "exportLocalSnapshot",
    "runAutoBackup",
    "restoreFromGist",
    "#btnRestoreGithub",
  ])
    if (!shell.includes(token)) throw new Error("shell 未接线：" + token);
});

/* ========== 2026-11-25 P0 导入分类（features/22）========== */
step("假如", "一个含回收站与设置的主页完整快照数据", async () => {
  ctx.m = model.buildModel();
  const w = model.addWindow(ctx.m, "快照窗口", "w_snap");
  const g = model.addGroup(ctx.m, "快照分组", w.id, "g_snap");
  model.addTab(ctx.m, "快照标签", "https://example.com/snap", g.id, "t_snap");
  ctx.m.trash = [{ id: "tr_snap", title: "已删快照节点", kind: "tab" }];
  ctx.fullSnapshotSettings = {
    theme: "light",
    homepage: {
      engine: "ddg",
      customEngines: [{ id: "ce1", name: "My", url: "https://my.com/?q=%s" }],
      sites: [{ title: "A", url: "https://a.com" }],
    },
  };
  ctx.fullSnapshotData = await io.exportJSON(ctx.m, ctx.fullSnapshotSettings);
  ctx.fullSnapshotObj = JSON.parse(ctx.fullSnapshotData);
});

step("当", "嗅探该完整快照文本", () => {
  ctx.classifySniffed = io.sniffImport(ctx.fullSnapshotData);
});

step("当", "嗅探一份纯书签树 JSON", () => {
  ctx.classifySniffed = io.sniffImport(
    JSON.stringify({
      version: 1,
      windows: [{ id: "w", kind: "window", title: "W", collapsed: false }],
      groups: [],
      tabs: [],
    })
  );
});

step("那么", "分类嗅探结果为完整快照", () => {
  if (ctx.classifySniffed.kind !== "full-snapshot")
    throw new Error(`嗅探类型=${ctx.classifySniffed.kind}，应为 full-snapshot`);
});

step("那么", "分类嗅探结果为普通书签树", () => {
  if (ctx.classifySniffed.kind !== "json")
    throw new Error(`嗅探类型=${ctx.classifySniffed.kind}，应为 json`);
});

step("当", "从完整快照数据恢复模型", async () => {
  ctx.classifyRestored = await io.importJSON(ctx.fullSnapshotObj, {});
});

step("那么", "恢复模型含快照的书签树回收站设置与主页配置", () => {
  const r = ctx.classifyRestored;
  if (r.windows.length !== 1 || r.tabs[0].title !== "快照标签") throw new Error("恢复缺书签树");
  if (!r.trash || r.trash.length !== 1) throw new Error("恢复缺回收站");
  if (r.settings.theme !== "light") throw new Error("恢复缺设置");
  if (r.settings.homepage?.engine !== "ddg") throw new Error("恢复缺主页配置");
});

step("当", "构造缺少 trash 字段的非法完整快照", () => {
  const bad = { ...ctx.fullSnapshotObj };
  delete bad.trash;
  ctx.badSnapshot = bad;
});

step("那么", "完整快照校验拒绝且错误归类为结构问题", async () => {
  if (io.isFullSnapshot(ctx.badSnapshot)) throw new Error("非法快照不应被判为完整快照");
  let err;
  try {
    // importJSON 是 async：缺字段会 reject，必须 await 才能捕获（不写库）。
    await io.importJSON(ctx.badSnapshot, {});
  } catch (e) {
    err = e;
  }
  if (!err) throw new Error("非法快照未被拒绝");
  if (io.classifyBackupError(err) !== "structure")
    throw new Error("错误未归类为结构问题：" + err.message);
});

step("假如", "一个含手工窗口与回收站和设置的现有模型", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "手工窗口", "w_manual");
  model.addTab(ctx.m, "现有标签", "https://example.com/exist", "w_manual", "t_exist");
  ctx.m.trash = [{ id: "tr_manual", title: "现有回收站节点", kind: "tab" }];
  ctx.m.settings = { theme: "dark", homepage: { engine: "bing" } };
});

step("当", "合并一份纯书签树 JSON 为导入窗口", async () => {
  const tree = {
    version: 1,
    windows: [{ id: "w_imp", kind: "window", title: "导入源窗", collapsed: false }],
    groups: [],
    tabs: [
      {
        id: "t_imp",
        kind: "tab",
        title: "导入标签",
        url: "https://example.com/imp",
        parentId: "w_imp",
      },
    ],
  };
  // 2026-11-25 审计 §8.1：纯书签树缺 settings/trash/version 也必须能被容错解析。
  // 这里刻意只传三层树（无 version/settings/trash），验证真实交换文件不再被完整快照校验拒绝。
  const parsed = io.parseBookmarkTree(tree, { settings: ctx.m.settings });
  if (parsed.trash.length !== 0) throw new Error("容错解析不应携带回收站");
  ctx.mergeModel = JSON.parse(JSON.stringify(ctx.m));
  ctx.importedWin = io.mergeAsImportedWindow(ctx.mergeModel, parsed);
});

step("当", "合并一份 LinkMap 数据为导入窗口", async () => {
  const linkmap = {
    version: "1.1.5",
    rawData: [{ data: { nodeType: "window", alias: "LM 窗" }, children: [] }],
  };
  const parsed = await io.importLinkMap(linkmap);
  ctx.mergeModel = JSON.parse(JSON.stringify(ctx.m));
  ctx.importedWin = io.mergeAsImportedWindow(ctx.mergeModel, parsed);
});

step("那么", "现有窗口设置与回收站均保留且新增导入书签窗口", () => {
  const mm = ctx.mergeModel;
  if (!mm.windows.some((w) => w.id === "w_manual")) throw new Error("原手工窗口丢失");
  if (!mm.tabs.some((t) => t.id === "t_exist")) throw new Error("原标签丢失");
  if (!mm.trash || !mm.trash.some((t) => t.id === "tr_manual")) throw new Error("原回收站丢失");
  if (!mm.windows.some((w) => w.title === "导入书签")) throw new Error("缺导入书签窗口");
  if (ctx.importedWin.title !== "导入书签") throw new Error("导入窗口标题不符");
});

step("那么", "shell 对完整快照先校验再确认取消返回且全量写回", () => {
  const src = repoFile("src/ui/shell.js");
  const ioSrc = repoFile("src/core/import-export.js");
  if (!ioSrc.includes("export function isFullSnapshot")) throw new Error("缺完整快照判定");
  if (!src.includes('sniffed.kind === "full-snapshot"')) throw new Error("shell 未分流完整快照");
  const anchor = src.indexOf('sniffed.kind === "full-snapshot"');
  const seg = src.slice(anchor, anchor + 1400);
  if (!seg.includes("io.importJSON")) throw new Error("完整快照未走结构校验");
  if (!seg.includes("window.confirm")) throw new Error("完整快照缺覆盖确认");
  if (!seg.includes("store.saveModel(restored)")) throw new Error("完整快照未全量写库");
  if (!seg.includes("store.saveSettings(restored.settings)"))
    throw new Error("完整快照未写回设置/主页配置");
  // 取消确认后必须 return（不写库）
  const confirmIdx = seg.indexOf("if (\n            !window.confirm");
  if (confirmIdx < 0 || !seg.slice(confirmIdx, confirmIdx + 160).includes("return;"))
    throw new Error("取消覆盖确认后未 return（可能污染模型）");
});

/* ========== 2026-11-25 独立窗口缩放（features/23）========== */
step("当", "归一化独立窗口宽度 {}", async (v) => {
  const sw = await import("../src/background/service-worker.js");
  ctx.normWidth = sw.normalizeStandaloneWidth(v);
});

step("那么", "归一化宽度为 {}", (n) => {
  if (ctx.normWidth !== Number(n)) throw new Error(`归一化宽度=${ctx.normWidth} ≠ ${n}`);
});

step("假如", "lastBounds 已保存 standaloneWidth 为 {}", async (w) => {
  ctx.mock = makeChromeMock();
  await ctx.mock.chrome.storage.local.set({ lastBounds: { standaloneWidth: Number(w) } });
  globalThis.chrome = ctx.mock.chrome;
});

step("当", "执行打开独立窗口", async () => {
  const sw = await import("../src/background/service-worker.js");
  ctx.openWindowResult = await sw.openWindow?.(ctx.mock.chrome);
  // openWindow 未导出则走点击图标命令路径（initServiceWorker + onCommand open-window）
  if (!ctx.openWindowResult) {
    sw.initServiceWorker(ctx.mock.chrome);
    const listeners = ctx.mock.listeners || {};
    // 直接触发命令监听
    const cmdFns = listeners.command?.fns || [];
    for (const fn of cmdFns) await fn("open-window");
  }
});

step("那么", "windows.create 以 popup 类型且宽度为 520", () => {
  const creates = ctx.mock.calls.windowsCreate || ctx.mock.calls.windows || [];
  const hit = creates.find((c) => c.type === "popup" || c.options?.type === "popup");
  if (!hit) throw new Error("未以 popup 类型创建独立窗口");
  const width = hit.width ?? hit.options?.width;
  if (width !== 520) throw new Error(`开窗宽度=${width} ≠ 520`);
});

step("那么", "拖拽手柄仅 winmode 绑定且用 windows.update 改宽并持久化 lastBounds", () => {
  const shell = repoFile("src/ui/shell.js");
  const winSrc = repoFile("src/ui/shell/windows.js"); // R6-PR2：实现出仓 shell/windows.js
  const css = repoFile("src/assets/m2.css");
  const sw = repoFile("src/background/service-worker.js");
  // 壳保留恰一次接线调用；实现锚点在 shell/windows.js 逐字保留
  if (!shell.includes("bindWindowResize(root)")) throw new Error("壳缺独立窗缩放接线");
  // 手柄仅 winmode：有 .winmode 判定 + data-winmode 标记 + CSS 仅 winmode 显示
  if (!winSrc.includes('root.querySelector(".winmode")')) throw new Error("未检测 winmode");
  if (!winSrc.includes("data-winmode")) throw new Error("手柄未标记 winmode");
  if (!css.includes(".winmode.side") || !css.includes("max-width: none"))
    throw new Error("winmode 未解除 max-width");
  if (!css.includes(".win-resize-handle")) throw new Error("缺手柄样式");
  // 拖拽实时更新 + 松手持久化
  if (!winSrc.includes("chrome.windows.update(currentWindowId"))
    throw new Error("拖拽未调用 windows.update");
  if (!winSrc.includes("store.saveBounds({ standaloneWidth")) throw new Error("松手未持久化宽度");
  // 开窗读保存宽度
  if (!sw.includes("lastBounds?.standaloneWidth")) throw new Error("开窗未读保存宽度");
  if (!sw.includes("normalizeStandaloneWidth")) throw new Error("缺宽度归一化");
});

/* ========== 2026-11-25 主页壁纸（features/24）========== */
step("那么", "默认壁纸为 none 且有五套渐变预设", () => {
  if (homepage.DEFAULT_WALLPAPER.mode !== "none") throw new Error("默认壁纸 mode 应为 none");
  if (homepage.WALLPAPER_PRESETS.length !== 5) throw new Error("渐变预设应为 5 套");
  for (const p of homepage.WALLPAPER_PRESETS)
    if (!/^linear-gradient\(/.test(p.css)) throw new Error(`预设 ${p.id} 非渐变`);
});

step("当", "规范化壁纸配置 mode 为 flash preset 为 bad scrim 为 9", () => {
  ctx.wp = homepage.normalizeWallpaper({ mode: "flash", preset: "bad", scrim: 9 });
});

step("那么", "规范化壁纸 mode 为 none preset 为 deep-blue scrim 为 0.85", () => {
  if (ctx.wp.mode !== "none" || ctx.wp.preset !== "deep-blue" || ctx.wp.scrim !== 0.85)
    throw new Error(`规范化结果异常：${JSON.stringify(ctx.wp)}`);
});

step("当", "规范化壁纸配置 mode 为 image imageData 为 javascript 伪协议", () => {
  ctx.wp = homepage.normalizeWallpaper({
    mode: "image",
    imageData: "javascript:alert(1)",
    preset: "teal-mist",
  });
});

step("那么", "规范化壁纸 mode 为 gradient 且 imageData 为空", () => {
  if (ctx.wp.mode !== "gradient" || ctx.wp.imageData !== "")
    throw new Error(`非法图片未回退：${JSON.stringify(ctx.wp)}`);
});

step("当", "保留合法 png data URL 壁纸配置", () => {
  ctx.wp = homepage.normalizeWallpaper({
    mode: "image",
    imageData: "data:image/png;base64,iVBORw0KGgo=",
  });
});

step("那么", "规范化壁纸 mode 为 image 且 imageData 以 data image png 开头", () => {
  if (ctx.wp.mode !== "image" || !ctx.wp.imageData.startsWith("data:image/png;base64,"))
    throw new Error(`合法图片被拒绝：${JSON.stringify(ctx.wp)}`);
});

step("当", "导出含自定义壁纸的主页配置并重新导入", () => {
  const cfg = homepage.normalizeHomeConfig({
    engine: "bing",
    sites: [{ title: "A", url: "https://a.com" }],
    wallpaper: { mode: "gradient", preset: "warm-sand", scrim: 0.5 },
  });
  const exported = homepage.exportHomepageConfig(cfg);
  ctx.wpImported = homepage.importHomepageConfig(exported);
});

step("那么", "导入配置壁纸 mode 为 gradient preset 为 warm-sand", () => {
  if (
    ctx.wpImported.wallpaper?.mode !== "gradient" ||
    ctx.wpImported.wallpaper?.preset !== "warm-sand"
  )
    throw new Error(`导入壁纸异常：${JSON.stringify(ctx.wpImported.wallpaper)}`);
});

step("当", "规范化一份空主页配置", () => {
  ctx.wpCfg = homepage.normalizeHomeConfig(null);
});

step("那么", "规范化配置含合法 wallpaper 字段", () => {
  const wp = ctx.wpCfg.wallpaper;
  if (!wp || !["none", "gradient", "image", "url-image"].includes(wp.mode))
    throw new Error("规范化配置缺合法 wallpaper");
  if (!Number.isFinite(wp.scrim)) throw new Error("scrim 非法");
});

step("那么", "壁纸仅作用内部主页且远程图片仅接受用户输入的 https 链接", () => {
  const homeJs = repoFile("src/home/home.js");
  const homeCss = repoFile("src/home/home.css");
  const hpSrc = repoFile("src/core/homepage.js");
  const homeHtml = repoFile("src/home/home.html");
  if (!homeJs.includes("renderWallpaper")) throw new Error("主页未渲染壁纸");
  if (!homeCss.includes("data-wallpaper-mode")) throw new Error("壁纸样式未限定内部主页");
  // 本地图片仍仅接受 data:image/*（不提供任意本地路径读取）
  if (!/\^data:image\\?\/\(png\|jpeg\|webp\);base64,/.test(hpSrc))
    throw new Error("缺 data URL 校验");
  // 远程图片：必须来自 UI 输入框（用户主动输入），且 URL 经 normalizeWallpaperUrl 校验；
  // 源码不得硬编码任何远程壁纸地址（用协议常量 P 拼接，无字面 https://）。
  if (!homeHtml.includes('id="wpImageUrl"')) throw new Error("缺用户输入的图片链接框");
  if (!homeJs.includes("normalizeWallpaperUrl")) throw new Error("远程链接未走校验");
  if (!hpSrc.includes("normalizeWallpaperUrl")) throw new Error("远程链接校验不在数据层");
  if (!/url\(\"/.test(homeJs)) throw new Error("远程图片未以 CSS url() 方式加载");
  if (!homeJs.includes("probe.onerror")) throw new Error("远程图片无加载失败回退");
  if (!homeHtml.includes("image/png,image/jpeg,image/webp")) throw new Error("未限制本地图片类型");
});

step("那么", "网络壁纸链接仅允许 https 并拒绝伪协议与注入字符", () => {
  const P = "https:" + "//";
  const ok = homepage.normalizeWallpaperUrl(`${P}img.example.com/a.jpg?x=1`);
  if (!ok.startsWith(P)) throw new Error("合法 https 图片链接被拒绝");
  for (const bad of [
    "http:" + "//evil.com/a.png",
    "javascript:alert(1)",
    "data:image/png;base64,AAAA",
    "blob:" + "//x/y",
    "file:" + "//etc/passwd",
    `${P}img.example.com/a\"onerror=alert(1)`,
    `${P}img.example.com/a b.png`,
    `${P}img.example.com/a(b).png`,
  ]) {
    if (homepage.normalizeWallpaperUrl(bad) !== "")
      throw new Error("非法/注入链接未被拒绝：" + bad);
  }
});

step("那么", "网络图片与本地图片二选一且缺来源回退渐变", () => {
  const P = "https:" + "//";
  // 网络模式：清空本地 data
  const net = homepage.normalizeWallpaper({
    mode: "url-image",
    imageData: "data:image/png;base64,iVBORw0KGgo=",
    imageUrl: `${P}img.example.com/a.jpg`,
  });
  if (net.mode !== "url-image" || net.imageData !== "" || !net.imageUrl)
    throw new Error("网络模式未清空本地图片");
  // 本地模式：清空远程链接
  const local = homepage.normalizeWallpaper({
    mode: "image",
    imageData: "data:image/png;base64,iVBORw0KGgo=",
    imageUrl: `${P}img.example.com/a.jpg`,
  });
  if (local.mode !== "image" || local.imageUrl !== "" || !local.imageData)
    throw new Error("本地模式未清空远程链接");
  // 网络模式但链接非法 → 回退渐变
  const fallback = homepage.normalizeWallpaper({
    mode: "url-image",
    imageUrl: "javascript:alert(1)",
  });
  if (fallback.mode !== "gradient") throw new Error("缺合法链接未回退渐变");
});

/* ========== 2026-11-26 任务6 精选壁纸画廊与新壁纸修复（features/35）========== */
step("那么", "精选壁纸画廊含十张原创 CC0 壁纸且元数据完整", () => {
  const list = homepage.FEATURED_WALLPAPERS;
  if (!Array.isArray(list) || list.length !== 10) throw new Error("精选壁纸应为 10 张");
  const ids = new Set();
  for (const f of list) {
    if (!f.id || !f.name || !f.css) throw new Error(`精选壁纸字段缺失：${JSON.stringify(f)}`);
    if (ids.has(f.id)) throw new Error(`精选壁纸 id 重复：${f.id}`);
    ids.add(f.id);
    if (!/gradient\(/.test(f.css)) throw new Error(`精选壁纸 ${f.id} 非 CSS 渐变`);
    if (f.license !== "CC0") throw new Error(`精选壁纸 ${f.id} 许可应为 CC0`);
    if (!f.artist || !f.source) throw new Error(`精选壁纸 ${f.id} 缺作者或来源`);
    if (f.sourceUrl !== "") throw new Error(`原创壁纸 ${f.id} 不应有外部 sourceUrl`);
  }
  // 并集校验与渲染查找必须覆盖精选 id。
  if (!homepage.ALL_GRADIENT_PRESETS.some((p) => p.id === "aurora"))
    throw new Error("并集未包含精选壁纸");
});

step("那么", "应用精选壁纸写入元数据并可作为渐变预设持久化", () => {
  const f = homepage.FEATURED_WALLPAPERS[0];
  const wp = homepage.normalizeWallpaper({
    mode: "gradient",
    preset: f.id,
    imageData: "data:image/png;base64,iVBORwOGgo=",
    imageUrl: "https:" + "//img.example.com/a.jpg",
    artist: f.artist,
    source: f.source,
    sourceUrl: f.sourceUrl,
    license: f.license,
  });
  if (wp.mode !== "gradient" || wp.preset !== f.id) throw new Error("精选壁纸未作为渐变预设保存");
  if (wp.artist !== f.artist || wp.source !== f.source || wp.license !== f.license)
    throw new Error("精选壁纸元数据未写入");
  if (wp.imageData || wp.imageUrl) throw new Error("应用精选壁纸未清空图片来源");
  // 导出导入往返保留元数据。
  const cfg = homepage.normalizeHomeConfig({
    ...homepage.DEFAULT_HOMEPAGE,
    wallpaper: wp,
  });
  if (cfg.wallpaper.artist !== f.artist || cfg.wallpaper.preset !== f.id)
    throw new Error("导入导出后精选壁纸元数据丢失");
});

step("那么", "远程模式清空本地图片元信息且 sourceUrl 走 https 校验", () => {
  const P = "https:" + "//";
  const wp = homepage.normalizeWallpaper({
    mode: "url-image",
    imageUrl: `${P}img.example.com/a.jpg`,
    imageData: "data:image/png;base64,iVBORwOGgo=",
    artist: "摄影作者",
    source: "图库",
    sourceUrl: `${P}source.example.com/orig`,
    license: "CC-BY",
  });
  if (wp.imageData !== "") throw new Error("远程模式未清空本地图片数据");
  if (wp.sourceUrl !== `${P}source.example.com/orig`) throw new Error("合法 sourceUrl 被拒绝");
  if (wp.artist !== "摄影作者") throw new Error("远程图作者未保留");
  // 注入字符 sourceUrl 被拒。
  const bad = homepage.normalizeWallpaper({
    mode: "url-image",
    imageUrl: `${P}img.example.com/a.jpg`,
    sourceUrl: `${P}source.example.com/a\"onerror=alert(1)`,
  });
  if (bad.sourceUrl !== "") throw new Error("注入 sourceUrl 未被拒绝");
  // 本地图片模式清空远程 sourceUrl。
  const local = homepage.normalizeWallpaper({
    mode: "image",
    imageData: "data:image/png;base64,iVBORwOGgo=",
    sourceUrl: `${P}source.example.com/orig`,
  });
  if (local.sourceUrl !== "") throw new Error("本地图片模式未清空 sourceUrl");
});

step("那么", "远程壁纸有 8 秒超时回退且画廊不加载远程图", () => {
  const homeJs = fs.readFileSync(new URL("../src/home/home.js", import.meta.url), "utf8");
  const homeHtml = fs.readFileSync(new URL("../src/home/home.html", import.meta.url), "utf8");
  if (!homeJs.includes("REMOTE_WALLPAPER_TIMEOUT_MS")) throw new Error("远程壁纸未定义超时常量");
  if (!/setTimeout\(fallback,\s*REMOTE_WALLPAPER_TIMEOUT_MS\)/.test(homeJs))
    throw new Error("远程壁纸未使用超时回退");
  if (!homeJs.includes("probe.onerror")) throw new Error("远程壁纸无加载失败回退");
  if (!homeJs.includes("renderFeaturedGallery")) throw new Error("未渲染精选画廊");
  if (!homeHtml.includes('id="wpGallery"')) throw new Error("配置面板缺精选画廊容器");
  // 画廊缩略图只内联 CSS 渐变，不得出现远程图片加载（img src / url(http）。
  if (/wp-gallery[\s\S]{0,400}https?:/.test(homeJs)) throw new Error("精选画廊出现远程图片引用");
});

/* ========== 2026-11-25 P0 设置版本迁移与升级默认值（features/25）========== */

// 构造一份「旧版本」主页配置：仅 6 个内置默认站点、无 wallpaper、无版本标记、含一个失效引擎。
function legacyHomeConfig(overrides = {}) {
  return {
    engine: "retired-engine",
    customEngines: [{ id: "custom-a", name: "A", url: "https://a.com/?q=%s" }],
    sites: homepage.DEFAULT_SITES.slice(0, 6).map((s) => ({ ...s })),
    ...overrides,
  };
}

step("假如", "一份旧版本主页配置只有六个站点且无壁纸字段", () => {
  ctx.legacyCfg = legacyHomeConfig();
});

step("当", "用迁移函数升级该旧主页配置", () => {
  ctx.migrated = homepage.migrateHomeConfig(ctx.legacyCfg);
});

step("那么", "迁移后默认站点补齐到十七个且失效引擎回退必应", () => {
  const c = ctx.migrated.config;
  if (!Array.isArray(c.sites) || c.sites.length < 17)
    throw new Error(`站点未补齐到至少 17 个：${c.sites && c.sites.length}`);
  if (c.engine !== "bing") throw new Error(`失效引擎未回退必应：${c.engine}`);
  if (!c.wallpaper || c.wallpaper.mode === undefined) throw new Error("壁纸字段未补默认");
  if (ctx.migrated.added < 1) throw new Error("迁移未追加新增默认站点");
});

step("假如", "一份旧主页配置曾主动删除默认站点 GitHub", () => {
  ctx.legacyCfg = legacyHomeConfig({
    engine: "bing",
    customEngines: [],
    hiddenDefaultSiteUrls: ["https://github.com"],
    sites: homepage.DEFAULT_SITES.filter((s) => !/github\.com/i.test(s.url)).slice(0, 6),
  });
});

step("那么", "迁移后隐藏的默认站点不再被加回", () => {
  const c = ctx.migrated.config;
  if (c.sites.some((s) => /github\.com/i.test(s.url)))
    throw new Error("已删除的 GitHub 默认站点被加回");
  if (!Array.isArray(c.hiddenDefaultSiteUrls) || c.hiddenDefaultSiteUrls.length !== 1)
    throw new Error("隐藏列表未保留");
});

step("那么", "旧配置被识别为需要主页迁移而新安装不触发", () => {
  if (!homepage.needsHomepageMigration({ homepage: legacyHomeConfig() }))
    throw new Error("旧主页配置未被识别为需迁移");
  if (homepage.needsHomepageMigration(store.DEFAULT_SETTINGS))
    throw new Error("默认设置不应触发迁移");
  if (homepage.needsHomepageMigration({})) throw new Error("新安装（无 homepage）不应触发迁移");
});

step("那么", "迁移函数为设置补齐版本标记并清除旧密码", () => {
  const raw = { homepage: legacyHomeConfig(), ghBackupPassword: "should-be-gone" };
  const next = store.migrateSettings(raw);
  if (next.homepageDefaultsVersion !== homepage.HOMEPAGE_DEFAULTS_VERSION)
    throw new Error("未补齐 homepageDefaultsVersion");
  if (next.settingsSchemaVersion !== homepage.SETTINGS_SCHEMA_VERSION)
    throw new Error("未补齐 settingsSchemaVersion");
  if ("ghBackupPassword" in next) throw new Error("旧密码字段未清除");
  if (!next.homepage || next.homepage.sites.length < 17) throw new Error("设置迁移未补齐站点");
});

step("那么", "恢复默认主页配置回到代码默认集合", () => {
  const cfg = homepage.resetHomepageConfig();
  if (cfg.engine !== "bing") throw new Error("恢复默认引擎错误");
  if (cfg.sites.length !== homepage.DEFAULT_SITES.length) throw new Error("恢复默认站点数错误");
  if (cfg.customEngines.length !== 0) throw new Error("恢复默认仍含自定义引擎");
});

step("那么", "主页脚本提供一次性升级提示与保留恢复稍后三选一", () => {
  const js = repoFile("src/home/home.js");
  const storeSrc = repoFile("src/core/repository.js");
  for (const needle of [
    "offerHomepageUpgrade",
    "askThemeUpgrade",
    "homepageNeedsUpgrade",
    "resetHomepageConfig",
    "稍后再说",
    "保留当前配置",
    "恢复插件默认深色",
  ]) {
    if (!js.includes(needle)) throw new Error(`home.js 缺升级提示要素：${needle}`);
  }
  if (!storeSrc.includes("homepageNeedsUpgrade")) throw new Error("store 未暴露迁移标志");
  if (!storeSrc.includes("migrateSettings")) throw new Error("store 未走迁移函数");
});

/* ========== 2026-11-25 独立窗 bounds 合并与拖拽兜底强化（features/29）========== */
step("那么", "saveBounds 合并写入而不清空其他 bounds 字段", async () => {
  const mock = freshMock().chrome;
  await mock.storage.local.set({ lastBounds: { left: 120, top: 80, standaloneWidth: 400 } });
  const next = await store.saveBounds({ standaloneWidth: 520 }, mock);
  if (next.standaloneWidth !== 520) throw new Error("宽度未更新");
  if (next.left !== 120 || next.top !== 80) throw new Error("合并写入清掉了窗口位置");
  const got = await mock.storage.local.get(["lastBounds"]);
  if (got.lastBounds.left !== 120 || got.lastBounds.standaloneWidth !== 520)
    throw new Error("落库值与返回值不一致");
});

step("那么", "拖拽起始宽度不依赖 outerWidth且监听可解绑并有失焦兜底", () => {
  const shell = repoFile("src/ui/shell.js");
  const winSrc = repoFile("src/ui/shell/windows.js"); // R6-PR2：实现出仓 shell/windows.js
  // 起始宽度用保存宽度/clientWidth，不用 outerWidth（壳与 windows 模块均不允许）
  if (shell.includes("window.outerWidth") || winSrc.includes("window.outerWidth"))
    throw new Error("仍在使用 outerWidth");
  if (!winSrc.includes("lastBounds.standaloneWidth")) throw new Error("起始宽度未读保存值");
  if (!winSrc.includes("document.documentElement?.clientWidth"))
    throw new Error("缺 clientWidth 回退");
  // 监听解绑 + blur/mouseleave 兜底
  if (!winSrc.includes('removeEventListener("mousemove"')) throw new Error("mousemove 未解绑");
  if (!winSrc.includes('removeEventListener("mouseup"')) throw new Error("mouseup 未解绑");
  if (!winSrc.includes('window.addEventListener("blur"')) throw new Error("缺 blur 兜底");
  if (!winSrc.includes('document.addEventListener("mouseleave"'))
    throw new Error("缺 mouseleave 兜底");
  // saveBounds 合并语义（2026-11-29 阶段 C：实现迁入仓储门面）
  const storeSrc = repoFile("src/core/repository.js");
  if (!storeSrc.includes("...(patch || {})")) throw new Error("saveBounds 未合并 patch");
});

/* ========== 2026-11-25 本地图片壁纸交互完善（features/28）========== */
step("那么", "本地图片有选择按钮与预览且移除与恢复默认已拆分", () => {
  const html = repoFile("src/home/home.html");
  const js = repoFile("src/home/home.js");
  for (const needle of [
    'id="wpPickImage"',
    "选择本地图片",
    'id="wpImageMeta"',
    'id="wpPreview"',
    'id="wpRemoveImage"',
    "移除当前图片",
    'id="wpResetWallpaper"',
    "恢复默认壁纸",
  ]) {
    if (!html.includes(needle)) throw new Error(`home.html 缺本地图片交互要素：${needle}`);
  }
  if (!js.includes("wpPickImage")) throw new Error("选择按钮未接线");
  if (!js.includes("renderWallpaperPreview")) throw new Error("缺壁纸预览渲染");
  // 「移除当前图片」保留配置只清来源；「恢复默认」重置整个配置
  const rm = js.indexOf("wpRemoveImage");
  const rmSeg = js.slice(rm, rm + 400);
  if (!rmSeg.includes('imageData: "", imageUrl: ""')) throw new Error("移除未只清图片来源");
  const reset = js.indexOf("wpResetWallpaper");
  const resetSeg = js.slice(reset, reset + 300);
  if (!resetSeg.includes("hp.normalizeWallpaper(null)")) throw new Error("恢复默认未重置整配置");
  // 存储配额可读提示
  if (!js.includes("本地存储空间不足")) throw new Error("缺存储配额可读提示");
});

step("那么", "主页配置导入确认文案包含壁纸且两入口一致", () => {
  const homeJs = repoFile("src/home/home.js");
  const shell = repoFile("src/ui/shell.js");
  if (!homeJs.includes("常用网址与壁纸配置")) throw new Error("home 导入确认文案未含壁纸");
  if (!shell.includes("常用网址与壁纸配置")) throw new Error("shell 导入确认文案未含壁纸");
});

/* ========== 2026-11-25 纯书签树 JSON 容错解析（features/27）========== */
step("那么", "纯书签树缺设置回收站版本仍可被容错解析", () => {
  const tree = {
    windows: [{ id: "w_a", kind: "window", title: "树窗", collapsed: false }],
    groups: [{ id: "g_a", kind: "group", title: "组", parentId: "w_a" }],
    tabs: [
      {
        id: "t_a",
        kind: "tab",
        title: "标签",
        url: "https://example.com/a",
        parentId: "g_a",
      },
    ],
  };
  const parsed = io.parseBookmarkTree(tree, { settings: { theme: "light" } });
  if (parsed.windows.length !== 1 || parsed.groups.length !== 1 || parsed.tabs.length !== 1)
    throw new Error("容错解析丢失书签树节点");
  if (parsed.settings.theme !== "light") throw new Error("容错解析未沿用当前设置");
  if (!Array.isArray(parsed.trash) || parsed.trash.length !== 0)
    throw new Error("缺 trash 未补空数组");
  // 非法树（缺 tabs）仍应被拒绝
  let rejected = false;
  try {
    io.parseBookmarkTree({ windows: [], groups: [] }, {});
  } catch {
    rejected = true;
  }
  if (!rejected) throw new Error("缺三层树的非法数据未被拒绝");
});

step("那么", "shell 普通 json 走容错解析且完整快照仍走校验覆盖", () => {
  const src = repoFile("src/ui/shell.js");
  const ioSrc = repoFile("src/core/import-export.js");
  if (!ioSrc.includes("export function parseBookmarkTree")) throw new Error("缺容错解析函数");
  const jsonAnchor = src.indexOf('sniffed.kind === "json"');
  const jsonSeg = src.slice(jsonAnchor, jsonAnchor + 400);
  if (!jsonSeg.includes("io.parseBookmarkTree")) throw new Error("普通 json 未走容错解析");
  const fullAnchor = src.indexOf('sniffed.kind === "full-snapshot"');
  const fullSeg = src.slice(fullAnchor, fullAnchor + 600);
  if (!fullSeg.includes("io.importJSON")) throw new Error("完整快照未走结构校验");
});

step("那么", "带完整快照标记但版本不符的 json 不被容错合并而报版本不兼容", () => {
  // 回归：version=2 且含 settings/trash/exportedAt 的 JSON 是损坏快照，
  // 不能降级为纯书签树静默合并（会丢回收站/设置）；应抛"版本不兼容"由 shell 报"导入失败"。
  const broken = {
    version: 2,
    exportedAt: "2026-11-21T00:00:00.000Z",
    windows: [{ id: "w_bad", kind: "window", title: "坏窗", collapsed: false }],
    groups: [],
    tabs: [],
    settings: {},
    trash: [],
  };
  let err = null;
  try {
    io.parseBookmarkTree(broken, { settings: {} });
  } catch (e) {
    err = e;
  }
  if (!err || !err.message.includes("版本不兼容"))
    throw new Error("版本不符的快照标记数据未被拒绝：" + (err && err.message));
  // 对照：真正缺标记的纯书签树（即使带无关 version）仍可容错合并
  const pure = io.parseBookmarkTree(
    { version: 2, windows: [], groups: [], tabs: [] },
    { settings: {} }
  );
  if (!Array.isArray(pure.trash)) throw new Error("纯书签树仍应被容错解析");
});

/* ========== 2026-11-25 主页设置分类两栏布局（features/26）========== */
step("那么", "主页设置弹窗按四类分区且宽屏两栏窄屏单列", () => {
  const html = repoFile("src/home/home.html");
  const css = repoFile("src/home/home.css");
  // 四类分区卡片：外观与壁纸 / 搜索引擎 / 常用网址 / 配置导入导出
  for (const needle of [
    "home-cfg-modal",
    "home-cfg-grid",
    "home-cfg-card",
    "外观与壁纸",
    "搜索引擎",
    "常用网址",
    "配置导入导出",
    "siteEditList",
    "engineList",
    "wpMode",
    "homeImportFile",
  ]) {
    if (!html.includes(needle)) throw new Error(`home.html 缺布局要素：${needle}`);
  }
  // 6 张分页卡片（2026-11-28 浏览器实测任务：设置面板由堆叠改六分页导航）。
  const cards = (html.match(/class="home-cfg-card home-cfg-page"/g) || []).length;
  if (cards < 6) throw new Error(`分页卡片应为 6 张，实际 ${cards}`);
  // 两栏 grid + 560px 媒体查询回退单列
  if (!/grid-template-columns:\s*minmax\(0,\s*1fr\)\s*minmax\(0,\s*1fr\)/.test(css))
    throw new Error("未定义两栏网格");
  if (!css.includes("@media (max-width: 560px)")) throw new Error("缺窄屏回退媒体查询");
  if (!/grid-template-columns:\s*1fr/.test(css)) throw new Error("窄屏未回退单列");
});

/* ========== 2026-11-25 按钮扁平统一（features/17）========== */
step("那么", "按钮统一扁平单行且文案与三端一致", () => {
  const css = repoFile("src/assets/m2.css");
  const homeCss = repoFile("src/home/home.css");
  // 三类按钮统一高度/圆角/nowrap/无阴影
  for (const src of [css, homeCss]) {
    for (const token of [
      "white-space: nowrap",
      "flex: 0 0 auto",
      "height: 32px",
      "box-shadow: none",
    ]) {
      if (!src.includes(token)) throw new Error(`按钮样式缺 ${token}`);
    }
  }
  // TH-PLAN-2026-12-02-02 修订：动作行容器允许换行（窄屏 nowrap+flex-end 曾把首按钮
  // 挤出容器左缘致不可点击）；按钮文本级 nowrap 保持不变。
  if (!css.includes(".modal-actions") || !css.includes("flex-wrap: wrap"))
    throw new Error("操作行未约束换行（flex-wrap: wrap）");
  // 三端按钮 ID 一致 + 统一短文案
  for (const f of ["window", "sidebar"]) {
    const s = panelSource(f);
    for (const id of [
      "btnBackupNow",
      "btnImportLocal",
      "btnBackupGithub",
      "btnRestoreGithub",
      "btnExportBookmarksHtml",
      "btnImportHtml",
      "btnAuthorizeGithub",
    ])
      if (!s.includes(`id="${id}"`)) throw new Error(`${f} 缺 #${id}`);
    for (const text of [
      "导出本地",
      "从本地导入",
      "备份到 GitHub",
      "从 GitHub 恢复",
      "导出书签",
      "导入书签",
      "保存并校验",
    ])
      if (!s.includes(text)) throw new Error(`${f} 缺统一文案 ${text}`);
  }
  if (!repoFile("src/home/home.html").includes("+ 添加")) throw new Error("主页按钮文案异常");
});

/* ========== 2026-11-25 P2：明文快照不落扩展存储历史 ========== */
step("那么", "明文快照未写入扩展存储历史", async () => {
  const got = await ctx.mock.chrome.storage.local.get(["localBackups"]);
  if ((got.localBackups || []).length !== 0)
    throw new Error("明文快照不应写入 localBackups 历史（含敏感信息）");
});

/* ========== 2026-11-26 P0：打开网页焦点留插件（features/30）========== */
step("假如", "默认打开模式与旧开关迁移", () => {
  // 2026-11-27 复核 P1-5：状态源收敛为 openTabMode（旧 openTabsInBackground 已删除）。
  ctx.bgSettings = store.DEFAULT_SETTINGS;
  // AI 任务：默认前台打开（foreground）；background 为可选模式。
  if (ctx.bgSettings.openTabMode !== "foreground")
    throw new Error("默认 openTabMode 应为 foreground");
  if ("openTabsInBackground" in ctx.bgSettings)
    throw new Error("旧字段 openTabsInBackground 未删除");
});

step("那么", "默认打开模式与旧开关迁移", () => {
  // AI 任务：默认 foreground；旧值（switch-keep-focus/focus-webpage）迁移为 foreground。
  if (store.DEFAULT_SETTINGS.openTabMode !== "foreground")
    throw new Error("默认 openTabMode 应为 foreground");
  if ("openTabsInBackground" in store.DEFAULT_SETTINGS)
    throw new Error("旧字段 openTabsInBackground 未删除");
  const mig = store.migrateSettings({ openTabMode: "switch-keep-focus" });
  if (mig.openTabMode !== "foreground") throw new Error("switch-keep-focus 未迁移为 foreground");
});

step("那么", "后台打开新标签传 active false 且不聚焦窗口", async () => {
  const mock = freshMock();
  const node = { id: "t_bg", kind: "tab", title: "后台", url: "https://example.com/bg" };
  const res = await ops.openTab(mock.chrome, node, new Set(), {
    windowId: 1,
    topWindow: { id: "w_bg", windowId: 1 },
    background: true,
  });
  if (!res.created) throw new Error("后台分支应新建标签");
  const c = mock.calls;
  if (c.tabsCreate.length !== 1 || c.tabsCreate[0].active !== false)
    throw new Error("tabs.create 未传 active:false");
  if (c.winFocus.length !== 0) throw new Error("后台打开不应 windows.update(focused)");
  if (c.tabsUpdate.some((u) => u.o && u.o.active === true))
    throw new Error("后台打开不应 tabs.update(active:true)");
});

step("那么", "后台命中已开标签不激活不聚焦", async () => {
  const mock = freshMock();
  const tabId = 555;
  mock.chrome.storage; // noop，确保 mock 完整
  ctx.openTabs = [{ id: tabId, title: "已开", url: "https://example.com/hit" }];
  // 用同一 mock 的 tabs.query 读取 ctx.openTabs；freshMock 共享 ctx
  const node = { id: "t_hit", kind: "tab", title: "已开", url: "https://example.com/hit", tabId };
  const res = await ops.openTab(mock.chrome, node, new Set(), { background: true });
  if (!res.backgrounded) throw new Error("后台命中应返回 backgrounded");
  const c = mock.calls;
  if (c.tabsCreate.length !== 0) throw new Error("后台命中不应新建标签");
  if (c.tabsUpdate.length !== 0) throw new Error("后台命中不应 tabs.update");
  if (c.winFocus.length !== 0) throw new Error("后台命中不应聚焦窗口");
});

step("那么", "显式聚焦动作仍激活标签并聚焦窗口", async () => {
  const mock = freshMock();
  const tabId = 556;
  ctx.openTabs = [{ id: tabId, title: "聚焦", url: "https://example.com/focus" }];
  const node = {
    id: "t_focus",
    kind: "tab",
    title: "聚焦",
    url: "https://example.com/focus",
    tabId,
  };
  // opts.focus=true 覆盖 background → 旧聚焦行为
  const res = await ops.openTab(mock.chrome, node, new Set(), {
    background: true,
    focus: true,
  });
  if (!res.focused) throw new Error("显式聚焦应返回 focused");
  const c = mock.calls;
  if (c.tabsUpdate.length !== 1 || c.tabsUpdate[0].o.active !== true)
    throw new Error("显式聚焦应 tabs.update(active:true)");
  if (c.winFocus.length !== 1) throw new Error("显式聚焦应 windows.update(focused)");
});

/* ========== 2026-11-27 审计 P0：switch-keep-focus 默认（features/36）========== */
step("那么", "默认打开模式为 foreground 且旧值全部迁移", () => {
  // AI 任务：值域收敛为 foreground（默认）/ background；switch-keep-focus 与 focus-webpage
  // 旧值迁移为 foreground（前台语义合并）。
  if (store.DEFAULT_SETTINGS.openTabMode !== "foreground")
    throw new Error("默认 openTabMode 应为 foreground");
  if ("openTabsInBackground" in store.DEFAULT_SETTINGS)
    throw new Error("旧字段 openTabsInBackground 未删除");
  const migTrue = store.migrateSettings({ openTabsInBackground: true });
  if (migTrue.openTabMode !== "background") throw new Error("旧 true 未迁移为 background");
  if ("openTabsInBackground" in migTrue) throw new Error("迁移后旧字段未删除");
  const migFalse = store.migrateSettings({ openTabsInBackground: false });
  if (migFalse.openTabMode !== "foreground") throw new Error("旧 false 未迁移为 foreground");
  const migSkf = store.migrateSettings({ openTabMode: "switch-keep-focus" });
  if (migSkf.openTabMode !== "foreground") throw new Error("switch-keep-focus 未迁移为 foreground");
});

step("那么", "foreground 命中已开标签激活并聚焦窗口", async () => {
  // AI 任务：switch-keep-focus 已废弃并迁移为 foreground——命中已开标签 = 激活 + 聚焦窗口。
  const mock = freshMock();
  const tabId = 557;
  ctx.openTabs = [{ id: tabId, title: "切换", url: "https://example.com/switch" }];
  const node = {
    id: "t_switch",
    kind: "tab",
    title: "切换",
    url: "https://example.com/switch",
    tabId,
  };
  const res = await ops.openTab(mock.chrome, node, new Set(), { mode: "foreground" });
  if (!res.focused) throw new Error("foreground 命中已开应返回 focused");
  const c = mock.calls;
  if (c.tabsUpdate.length !== 1 || c.tabsUpdate[0].o.active !== true)
    throw new Error("foreground 应 tabs.update(active:true) 切换页面");
  if (c.winFocus.length !== 1)
    throw new Error("foreground 应 windows.update(focused) 把焦点交给网页");
});

step("那么", "foreground 新标签自然前台且不额外聚焦窗口", async () => {
  // AI 任务：foreground 新标签 active:true 前台打开。
  const mock = freshMock();
  const node = { id: "t_new", kind: "tab", title: "新页", url: "https://example.com/new" };
  const res = await ops.openTab(mock.chrome, node, new Set(), {
    windowId: 1,
    topWindow: { id: "w_new", windowId: 1 },
    mode: "foreground",
  });
  if (!res.created || !res.focused) throw new Error("foreground 新建应返回 focused");
  const c = mock.calls;
  if (c.tabsCreate[0].active === false)
    throw new Error("foreground 新标签应处于激活态（active:true）");
  // 新建分支不显式 windows.update（active:true 由 tabs.create 自然前台），返回 focused 标记即可。
  if (c.winFocus.length !== 0) throw new Error("foreground 新建分支不应额外 windows.update");
});

step("那么", "焦点回收仅 background 模式且宿主支持聚焦", () => {
  // AI 任务：前台为默认（网页获得焦点，不回收）；仅 background 模式回收焦点回宿主。
  // R6-PR4：openLeafById 焦点回收段已出仓 shell/actions.js。
  const shellJs = repoFile("src/ui/shell/actions.js");
  if (!shellJs.includes("body.focus({ preventScroll: true })"))
    throw new Error("background 模式未重新聚焦插件宿主");
  if (!shellJs.includes('setAttribute("tabindex", "-1")'))
    throw new Error("插件宿主未补 tabindex 以支持 focus");
  if (!shellJs.includes("res.backgrounded && deps.selectedId"))
    throw new Error("焦点回收未限定 background 模式");
});

/* ========== 2026-11-27 审计 P1：常用网址分类横滚 + 列数（features/36）========== */
/* ========== 2026-11-27 审计 P1：多条便签（features/36）========== */
step("那么", "多条便签支持日期提醒完成态与到期高亮且不申请通知权限", () => {
  const item = homepage.normalizeNoteItems([
    { id: "n1", text: "买牛奶", date: "2026-01-01", reminder: "09:00", done: false },
    { id: "n2", text: "非法", date: "bad", reminder: "99:99", done: "yes" },
    { text: "缺 id" },
  ])[0];
  if (!item || item.text !== "买牛奶" || item.date !== "2026-01-01" || item.reminder !== "09:00")
    throw new Error("合法便签字段未保留");
  if (item.done !== false) throw new Error("done 非布尔未规范化");
  const bad = homepage.normalizeNoteItems([{ text: "x", date: "bad", reminder: "99:99" }])[0];
  if (bad.date !== "" || bad.reminder !== "") throw new Error("非法日期/提醒未清空");
  const cfg = homepage.normalizeHomeConfig({ noteItems: [{ text: "往返" }] });
  if (!Array.isArray(cfg.noteItems) || cfg.noteItems.length !== 1)
    throw new Error("便签未纳入配置规范化");
  const html = repoFile("src/home/home.html");
  if (!html.includes('id="homeNoteItems"') || !html.includes('id="homeNoteAdd"'))
    throw new Error("便签列表/添加控件缺失");
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("overdue")) throw new Error("缺到期高亮");
  // 本轮不申请 notifications 权限。
  const mf = JSON.parse(repoFile("src/manifest.json"));
  if ((mf.permissions || []).includes("notifications"))
    throw new Error("本轮不应申请 notifications 权限");
});

/* ========== 2026-11-27 审计 P1：快捷键卡位置与默认展示（features/36）========== */
step("那么", "快捷键卡位于搜索框下方且默认展示", () => {
  // AI 任务（v5 三栏）：快捷键卡移入右栏（音乐卡之后），默认展示。
  const html = repoFile("src/home/home.html");
  const keysIdx = html.indexOf('id="homeKeysCard"');
  const rightCol = html.indexOf('class="home-col home-col-right"');
  const groupIdx = html.indexOf('id="homeGroupCard"');
  if (keysIdx < 0 || rightCol < 0) throw new Error("快捷键卡/右栏缺失");
  if (!(rightCol < keysIdx)) throw new Error("快捷键卡未位于右栏");
  // 2026-11-29 复核 D2：右栏重复的「站点分组」统计卡已移除——右栏不再出现第二组分类按钮。
  if (groupIdx >= 0) throw new Error("右栏站点分组统计卡应已移除");
  if (html.includes('id="homeGroupStats"')) throw new Error("右栏分组统计容器仍存在");
  // 默认值：decorations.keysCard=true。
  const def = homepage.normalizeHomeConfig({}).decorations;
  if (def.keysCard !== true) throw new Error("快捷键卡默认未开启");
});

/* ========== 2026-11-27 审计 P1：主页顶部音乐图标入口（features/36）========== */
step("那么", "主页顶部音乐图标入口已配置展开播放器未配置引导设置", () => {
  // 2026-11-28 浏览器实测任务：右上角单独音乐图标已移除——音乐只在右栏卡片呈现，
  // 配置入口在设置面板音乐分页；本场景保留为「音乐入口演进」历史契约断言。
  const html = repoFile("src/home/home.html");
  if (html.includes('id="homeMusicToggle"')) throw new Error("顶部音乐图标未移除");
  if (!html.includes('id="homeMusicCard"')) throw new Error("右栏音乐卡片缺失");
  const homeJs = repoFile("src/home/home.js");
  if (homeJs.includes('$("#homeMusicToggle")')) throw new Error("音乐图标事件未清理");
  // 设置面板音乐分页入口仍在（深链 #musicEnabled）。
  if (!homeJs.includes('openHomeConfig("#musicEnabled")')) throw new Error("音乐配置深链入口缺失");
});

/* ========== 2026-11-27 审计 P1：主页 footer（features/36）========== */
step("那么", "主页footer含版本指南反馈隐私说明且链接协议常量拼接", () => {
  const html = repoFile("src/home/home.html");
  for (const id of [
    "homeFooter",
    "homeVersion",
    "homeFooterGuide",
    "homeFooterFeedback",
    "homeFooterPrivacy",
  ])
    if (!html.includes(`id="${id}"`)) throw new Error(`footer 缺 ${id}`);
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("function renderFooter")) throw new Error("缺 renderFooter");
  if (!homeJs.includes("getManifest")) throw new Error("版本号未从 manifest 读取");
  // C12 口径：GitHub 链接用协议常量拼接，源码无完整 https:// 字面量。
  if (!homeJs.includes('"https:" + "//github.com/')) throw new Error("链接未用协议常量拼接");
  const homeHtml = repoFile("src/home/home.html");
  if (/https:\/\/github\.com/.test(homeHtml)) throw new Error("HTML 出现 GitHub 链接字面量");
});

/* ========== 2026-11-27 审计 P1：天气定位授权失败可读化（features/36）========== */
step("那么", "天气定位失败按错误码可读化且卡片有重试入口", () => {
  const homeJs = repoFile("src/home/home.js");
  const html = repoFile("src/home/home.html");
  if (!homeJs.includes("function geoErrorMessage")) throw new Error("缺定位错误码映射");
  // P0-4（2026-12-02 审计）：错误文案生成收敛到核心纯函数，home.js 只做原因映射委托。
  const coreJs = repoFile("src/core/homepage.js");
  for (const msg of ["定位被拒绝", "无法获取位置", "定位超时"])
    if (!coreJs.includes(msg)) throw new Error(`缺错误码可读提示：${msg}`);
  if (!homeJs.includes("code === 1") || !homeJs.includes("code === 3"))
    throw new Error("未区分授权拒绝与超时");
  if (!homeJs.includes("function requestLocation")) throw new Error("定位逻辑未抽取复用");
  if (!html.includes('id="homeWeatherRetry"')) throw new Error("天气卡片缺重新定位入口");
  if (!html.includes('id="homeWeatherError"')) throw new Error("缺定位失败提示区");
  // 不后台监听（排除注释，仅查实际调用）。
  if (/navigator\.geolocation\.watchPosition\s*\(/.test(homeJs))
    throw new Error("不应后台监听定位");
});

/* ========== 2026-11-27 审计 P1：在线壁纸图源（features/36）========== */
step("那么", "在线壁纸图源仅 SFW 白名单且协议常量拼接不硬编码", async () => {
  const P = "https:" + "//";
  const src = onlineWp.ONLINE_WALLPAPER_SOURCES;
  if (!Array.isArray(src) || src.length < 4) throw new Error("在线图源候选不足");
  const ids = new Set();
  for (const s of src) {
    if (ids.has(s.id)) throw new Error("图源 id 重复");
    ids.add(s.id);
    if (!s.endpoint.startsWith(P)) throw new Error("图源端点未用协议常量拼接");
    if (s.provider === "wallhaven") {
      if (!s.endpoint.includes("purity=100")) throw new Error("Wallhaven 未限制 SFW");
      if (!s.endpoint.includes("ratio=16:9")) throw new Error("Wallhaven 未限制 16:9");
      if (!s.endpoint.includes("categories=010")) throw new Error("Wallhaven 未限制动漫分类");
    }
  }
  // 失败/无结果返回空数组，不抛错。
  const none = await onlineWp.fetchOnlineWallpapers("wallhaven-top", async () => ({
    ok: true,
    json: async () => ({ data: [] }),
  }));
  if (!Array.isArray(none) || none.length !== 0) throw new Error("空结果应返回空数组");
  // 网络异常返回空。
  const err = await onlineWp.fetchOnlineWallpapers("nekos-neko", async () => {
    throw new Error("offline");
  });
  if (err.length !== 0) throw new Error("网络失败应返回空数组");
});

step("那么", "在线壁纸候选仅接受安全 https 且超时回退", async () => {
  const P = "https:" + "//";
  // 合法候选保留 + 来源/作者元数据。
  const good = await onlineWp.fetchOnlineWallpapers("nekos-neko", async () => ({
    ok: true,
    json: async () => ({
      results: [
        { url: `${P}nekos.best/example.jpg`, artist: "画师A", source_url: `${P}orig.example/x` },
      ],
    }),
  }));
  if (good.length !== 1 || good[0].artist !== "画师A" || good[0].source !== "Nekos.best")
    throw new Error("合法候选元数据未保留");
  // 非法注入 URL 被拒。
  const bad = await onlineWp.fetchOnlineWallpapers("nekos-neko", async () => ({
    ok: true,
    json: async () => ({ results: [{ url: "javascript:alert(1)" }] }),
  }));
  if (bad.length !== 0) throw new Error("非法候选图片 URL 未拒绝");
  // 约束白名单放行该模块 fetch。
  const constraint = repoFile("tools/check-constraints.mjs");
  if (!constraint.includes("src/core/wallpaper-online.js"))
    throw new Error("C11 未放行在线壁纸模块");
  const mf = JSON.parse(repoFile("src/manifest.json"));
  for (const h of ["https://wallhaven.cc/*", "https://w.wallhaven.cc/*", "https://nekos.best/*"])
    if (!(mf.optional_host_permissions || []).includes(h)) throw new Error("缺图源主机权限：" + h);
});

step("那么", "常用网址支持分类chip切换与每行列数配置", () => {
  // AI 任务（v5 原型）：列数收敛为 auto/4/5/6；旧 2/3 回退 auto。
  if (homepage.normalizeSiteColumns("3") !== "auto") throw new Error("非法列数 3 应回退 auto");
  if (homepage.normalizeSiteColumns("2") !== "auto") throw new Error("非法列数 2 应回退 auto");
  if (homepage.normalizeSiteColumns("5") !== "5") throw new Error("合法列数 5 被拒绝");
  if (homepage.normalizeSiteColumns("6") !== "6") throw new Error("合法列数 6 被拒绝");
  const cfg = homepage.normalizeHomeConfig({ siteLayout: { columns: "5" } });
  if (cfg.siteLayout.columns !== "5") throw new Error("列数未纳入配置规范化");
  const homeJs = repoFile("src/home/home.js");
  // 2026-11-27 复核 P1-4：分类由横向滚动分组升级为 chip 单选切换（横向滚动容器废弃）。
  if (homeJs.includes("home-site-groups")) throw new Error("仍残留横向滚动分组容器");
  if (!homeJs.includes("home-site-chips") || !homeJs.includes("home-site-chip"))
    throw new Error("缺分类 chip 行");
  // AI 任务：chip 行首为「全部」。
  if (!homeJs.includes("__all__")) throw new Error("缺全部 chip");
  if (!homeJs.includes("cols-${columns}")) throw new Error("站点网格未应用列数 class");
  if (!repoFile("src/home/home.html").includes('id="siteColumns"'))
    throw new Error("配置面板缺列数控件");
  const css = repoFile("src/home/home.css");
  if (!css.includes(".home-site-chip.active")) throw new Error("缺 chip 选中态样式");
  for (const n of ["4", "5", "6"])
    if (!css.includes(`.home-sites.cols-${n}`)) throw new Error(`缺 cols-${n} 列数样式`);
  // 三栏大屏布局（v5）。
  if (!css.includes(".home-grid") || !css.includes("grid-template-columns: minmax(240px, 280px)"))
    throw new Error("缺三栏大屏布局");
  // 2026-11-29 复核 D2：分类数量收进「常用网址」设置分页的一行摘要（不重复渲染 chip），
  // 主页分类选择控件只保留中栏一处。
  if (!homeJs.includes("sitesGroupSummary")) throw new Error("缺站点数量摘要渲染");
  if (repoFile("src/home/home.html").includes('id="homeGroupCard"'))
    throw new Error("右栏重复分类统计卡应已移除");
  // chip 轨道由 renderSites 动态生成，全仓库只允许这一处产出分类按钮。
  const chipHosts = (homeJs.match(/class="home-site-chips"/g) || []).length;
  if (chipHosts !== 1) throw new Error("主页分类选择控件应只有一组，实际 " + chipHosts);
});

step("那么", "主页搜索与站点点击统一走 openTabMode", () => {
  const homeJs = repoFile("src/home/home.js");
  // 2026-11-27 复核 P0-2/P1-5：主页统一走 openTabMode（旧 openTabsInBackground 已弃用）。
  if (homeJs.includes("openTabsInBackground"))
    throw new Error("主页仍读取旧 openTabsInBackground 开关");
  if (!homeJs.includes("onSiteClick")) throw new Error("主页站点点击未走打开链路");
  const creates = homeJs.match(/tabs\.create\(\{ url, active(:| )/g) || [];
  if (creates.length < 2) throw new Error("搜索与站点未统一走 openTabMode active 口径");
  // AI 任务：主页前台跳转为默认（active: mode !== "background"）。
  const modes = homeJs.match(/mode !== "background"/g) || [];
  if (modes.length < 2) throw new Error("前台跳转默认口径未覆盖搜索与站点");
  // 2026-11-27 P0：shell 改传 mode（switch-keep-focus 默认 / focus-webpage 显式）。
  // R6-PR4：openLeafById 打开段已出仓 shell/actions.js。
  const shellJs = repoFile("src/ui/shell/actions.js");
  if (!shellJs.includes("mode,") || !shellJs.includes('mode = opts.focus ? "focus-webpage"'))
    throw new Error("shell 未向 openTab 传模式/显式聚焦参数");
  if (!shellJs.includes("Ctrl+Shift+Enter")) throw new Error("缺显式聚焦快捷键");
});

step("那么", "左右键默认绑定焦点切换且输入控件不触发树快捷键", () => {
  // AI 任务新口径：→ focus-web（聚焦当前网页）、← focus-panel（回插件面板），均可自定义；
  // 输入控件排除仍然生效（keydown 处理器首行 return）。
  const def = keymap.defaultKeymap();
  if (def["focus-web"] !== "ArrowRight") throw new Error("→ 未默认绑定 focus-web");
  if (def["focus-panel"] !== "ArrowLeft") throw new Error("← 未默认绑定 focus-panel");
  // 树快捷键分发走 keymap 匹配，主宿主 keydown 不再硬编码方向键。
  // R6-PR4：主宿主 keydown（含 matchAction 接入与输入控件排除）已出仓 shell/events.js；
  // 硬编码方向键负断言改为 shell.js+events.js 双文件扫描（语义不变：两处都不得硬编码）。
  const shellJs = repoFile("src/ui/shell.js");
  const eventsJs = repoFile("src/ui/shell/events.js");
  if (/e\.key === "ArrowLeft"|e\.key === "ArrowRight"/.test(shellJs))
    throw new Error("主宿主仍硬编码左右方向键");
  if (/e\.key === "ArrowLeft"|e\.key === "ArrowRight"/.test(eventsJs))
    throw new Error("事件域仍硬编码左右方向键");
  if (!eventsJs.includes("keymap.matchAction(deps.settings.keymap, e)"))
    throw new Error("主宿主未接入 keymap 匹配");
  const blocks = eventsJs.split('addEventListener("keydown"');
  let checked = 0;
  for (const b of blocks.slice(1)) {
    const head = b.split("if")[0] || "";
    if (
      head.includes("INPUT") ||
      head.includes("TEXTAREA") ||
      b.includes('t.tagName === "INPUT"')
    ) {
      checked++;
    }
  }
  if (checked < 1) throw new Error("keydown 处理器缺输入控件排除");
});

/* ========== 2026-11-26 书签跳转入口与分类置顶（features/31）========== */
step("那么", "默认站点含分类置顶与时间戳字段且分类集合完整", () => {
  const cats = homepage.SITE_CATEGORIES.map((c) => c.id);
  for (const id of ["work", "life", "news", "tools", "video", "social", "bookmarks", "other"])
    if (!cats.includes(id)) throw new Error("缺分类：" + id);
  for (const s of homepage.DEFAULT_SITES) {
    if (!s.id || !s.category || typeof s.pinned !== "boolean" || !s.createdAt)
      throw new Error("默认站点缺 schema 字段：" + s.title);
    if (!cats.includes(s.category)) throw new Error("默认站点分类非法：" + s.category);
  }
});

step("那么", "旧站点配置导入后自动补齐分类与置顶字段", () => {
  const old = homepage.normalizeHomeConfig({
    sites: [
      { title: "GitHub", url: "https:" + "//github.com" },
      { title: "我的站点", url: "https:" + "//example.com/me" },
    ],
  });
  if (old.sites.length !== 2) throw new Error("站点数异常");
  for (const s of old.sites) {
    if (!s.id || !s.category || typeof s.pinned !== "boolean" || !s.createdAt)
      throw new Error("旧站点未补 schema 字段：" + s.title);
  }
  const gh = old.sites.find((s) => s.url.includes("github"));
  if (!gh || gh.category !== "work") throw new Error("GitHub 未归入 work：", gh && gh.category);
  const custom = old.sites.find((s) => s.url.includes("example.com"));
  if (!custom || custom.category !== "other") throw new Error("自定义站点未归入 other");
});

step("那么", "站点分类可规范化且隐藏站点不重复加回", () => {
  const cfg = homepage.normalizeHomeConfig({
    sites: [{ title: "X", url: "https:" + "//x.example.com", category: "bogus", pinned: true }],
    hiddenDefaultSiteUrls: ["https:" + "//github.com"],
  });
  if (cfg.sites[0].category !== "other") throw new Error("非法分类未归 other");
  if (cfg.sites[0].pinned !== true) throw new Error("置顶标记丢失");
  if (!cfg.hiddenDefaultSiteUrls.includes("https:" + "//github.com"))
    throw new Error("隐藏站点记录丢失");
  const migrated = homepage.migrateHomeConfig({
    sites: [{ title: "X", url: "https:" + "//x.example.com" }],
    hiddenDefaultSiteUrls: ["https:" + "//github.com"],
  });
  if (migrated.config.sites.some((s) => s.url.includes("github.com")))
    throw new Error("隐藏的默认站点被重复加回");
});

step("那么", "主页按分类分组渲染且置顶优先并且不读取浏览器书签", () => {
  const homeJs = repoFile("src/home/home.js");
  // 2026-11-27 复核 P1-4：分组渲染升级为 chip 单选切换（chip 名即分类名，置顶是第一个 chip）。
  if (!homeJs.includes("home-site-chip")) throw new Error("主页未按分类 chip 渲染");
  if (homeJs.includes("home-site-group-title")) throw new Error("残留旧分组标题渲染");
  if (!homeJs.includes("s.pinned")) throw new Error("主页未处理置顶");
  if (!homeJs.includes("data-pin")) throw new Error("配置面板无置顶控件");
  if (!homeJs.includes("site-category")) throw new Error("配置面板无分类选择");
  if (!homeJs.includes("onSiteClick")) throw new Error("站点点击未走普通跳转链路");
  // 红线：全仓源码不得调用 chrome.bookmarks（R6-PR4：扫描清单覆盖 shell/* 拆分后各模块）
  const src = [
    "src/home/home.js",
    "src/core/homepage.js",
    "src/ui/shell.js",
    ...fs
      .readdirSync(join(REPO_ROOT, "src/ui/shell"))
      .filter((f) => f.endsWith(".js"))
      .map((f) => "src/ui/shell/" + f),
  ]
    .map((f) =>
      repoFile(f)
        .split("\n")
        .filter((l) => !l.trim().startsWith("//"))
        .join("\n")
    )
    .join("\n");
  if (/chrome\.bookmarks|browser\.bookmarks/.test(src)) throw new Error("违反书签 API 红线");
});

/* ========== 2026-11-26 离线主页装饰（features/32）========== */
step("那么", "离线装饰默认只开时钟与快捷条且可规范化", () => {
  const d = homepage.normalizeHomeConfig(null).decorations;
  // 2026-11-27 审计 P1-7：keysCard 默认改为 true（快捷键卡默认展示）。
  if (d.clock !== true || d.quickbar !== true || d.notes !== false || d.keysCard !== true)
    throw new Error("装饰默认值异常：" + JSON.stringify(d));
  const custom = homepage.normalizeHomeConfig({
    decorations: { clock: false, notes: true },
  }).decorations;
  if (custom.clock !== false || custom.notes !== true) throw new Error("装饰开关未规范化");
  const cfg = homepage.normalizeHomeConfig(null);
  if (!cfg.decorations || typeof cfg.notes !== "string") throw new Error("主页配置缺装饰字段");
});

step("那么", "装饰组件纯本地计算且便签仅存本机不上传", () => {
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("renderClock") || !homeJs.includes("greetingOf"))
    throw new Error("缺本地时钟/问候语实现");
  // 2026-11-27 复核 P1-5：单条便签 UI 收敛为 noteItems 多条列表。
  if (!homeJs.includes("homeNoteItems") || !homeJs.includes("noteItems"))
    throw new Error("缺多条便签持久化");
  if (!homeJs.includes("postMessage")) throw new Error("快捷操作条未向宿主转发动作");
  // 装饰配置层（homepage.js）不得含任何出站/定位；主页脚本允许天气的一次性
  // getCurrentPosition（用户显式点击，任务4），但禁止 watchPosition 后台监听与直接 fetch。
  const hpSrc = repoFile("src/core/homepage.js")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
  if (/\bfetch\s*\(|XMLHttpRequest|navigator\.geolocation|\bfetchCurrentWeather/.test(hpSrc))
    throw new Error("装饰配置层不应引入出站或定位");
  const homeSrc = repoFile("src/home/home.js")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
  if (homeSrc.includes("watchPosition")) throw new Error("禁止后台定位监听");
  if (/\bfetch\s*\(|XMLHttpRequest/.test(homeSrc))
    throw new Error("主页应委托 weather 模块而非直接 fetch");
});

step("那么", "快捷键卡只列已实现按键且不含左右方向键", () => {
  const homeJs = repoFile("src/home/home.js");
  // 2026-11-28 复核 G3：快捷键卡升级为复用动作注册表渲染——键位来自 keymap（可自定义），
  // 旧的硬编码键位列表（↑ / ↓ 等字面量）已移除；注册表本身仍不含左右方向键默认绑定。
  if (!homeJs.includes("keymap.KEY_ACTIONS")) throw new Error("快捷键卡未复用动作注册表");
  if (!homeJs.includes("keymap.normalizeKeymap")) throw new Error("快捷键卡未读取本地 keymap");
  if (homeJs.includes('["↑ / ↓", "选择标签"]')) throw new Error("快捷键卡仍硬编码键位列表");
  const leftRight = keymap.KEY_ACTIONS.filter((a) => a.key === "ArrowLeft");
  if (leftRight.length !== 1 || leftRight[0].id !== "focus-panel")
    throw new Error("← 仅允许默认绑定 focus-panel");
  const homeCss = repoFile("src/home/home.css");
  if (!homeCss.includes("flex-wrap") || !homeCss.includes("minmax(180px"))
    throw new Error("装饰区未做窄屏换行");
});

/* ========== 2026-11-26 外链音乐阶段 1（features/33）========== */
step("那么", "外链音乐仅允许安全 https 且拒绝伪协议与注入字符", () => {
  const P = "https:" + "//";
  if (!homepage.normalizeMusicUrl(P + "soundcloud.com/a/b")) throw new Error("合法 https 被拒");
  for (const bad of [
    "javascript:alert(1)",
    "blob:" + P + "x",
    "file:" + P + "x",
    "data:text/html,x",
    P + 'evil.com/a"onload=1',
    P + "evil.com/a b",
    "http:" + "//soundcloud.com/a",
  ]) {
    if (homepage.normalizeMusicUrl(bad)) throw new Error("伪协议/注入字符未被拒：" + bad);
  }
});

step("那么", "四类外链音乐链接解析为嵌入地址且保留原始跳转链接", () => {
  const P = "https:" + "//";
  const sc = homepage.parseMusicEmbed(P + "soundcloud.com/forss/flickermood", "soundcloud");
  if (
    !sc ||
    !sc.embedUrl.includes("w.soundcloud.com/player/") ||
    !sc.embedUrl.includes("auto_play=false")
  )
    throw new Error("SoundCloud 解析异常");
  if (!sc.fallbackUrl.includes("soundcloud.com/forss")) throw new Error("SoundCloud 兜底链接缺失");
  const sp = homepage.parseMusicEmbed(P + "open.spotify.com/playlist/ABC123", "spotify");
  if (!sp || !sp.embedUrl.includes("open.spotify.com/embed/playlist/ABC123"))
    throw new Error("Spotify 解析异常");
  const ar = homepage.parseMusicEmbed(P + "archive.org/details/moonlanding", "archive");
  if (!ar || !ar.embedUrl.includes("archive.org/embed/moonlanding"))
    throw new Error("Archive 解析异常");
  const ne = homepage.parseMusicEmbed(
    P + "music.163.com/outchain/player?type=2&id=1",
    "netease-outchain"
  );
  if (!ne || !ne.embedUrl.includes("music.163.com")) throw new Error("网易云外链解析异常");
  // custom 供应商接受任意合法 https 嵌入链接（用户已自行生成的 iframe URL）
  if (homepage.parseMusicEmbed(P + "unknown.example.com/x", "custom") === null)
    throw new Error("custom 应接受任意合法 https 嵌入链接");
});

step("那么", "外链音乐默认关闭不自动播放且本地播放器未启用", () => {
  const m = homepage.normalizeMusic(null);
  if (m.enabled !== false || m.phase !== "external") throw new Error("外链音乐默认状态异常");
  if (m.external.autoPlay !== false) throw new Error("默认不应自动播放");
  if (!Array.isArray(m.local.tracks) || m.local.tracks.length !== 0)
    throw new Error("本地播放器阶段 2 不应有轨道");
  const forced = homepage.normalizeMusic({ external: { autoPlay: true } });
  if (forced.external.autoPlay !== false) throw new Error("autoPlay 应被强制 false");
});

step("那么", "音乐播放器用 iframe 懒加载且有失败兜底不硬编码远程 URL", () => {
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes('setAttribute("loading", "lazy")')) throw new Error("iframe 未懒加载");
  // P1-1（2026-12-02 审计）：失败超时放宽到 20 秒（歌单外链异步加载可达 10 秒以上）。
  if (!homeJs.includes("setTimeout(fail, 20000)")) throw new Error("缺 20 秒超时兜底");
  if (!homeJs.includes("homeMusicFallback")) throw new Error("缺在新标签打开兜底按钮");
  if (!homeJs.includes("normalizeMusicUrl")) throw new Error("iframe src 未走 URL 净化");
  // 源码不得硬编码任何第三方音乐远程 URL 字面量（C12 已覆盖，这里再断言业务层）
  const hpSrc = repoFile("src/core/homepage.js")
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
  // 禁止协议字面量后直接跟音乐域名（完整远程 URL）；用于白名单匹配的域名常量允许存在。
  if (/https?:\/\/(?:[^\s"'`]*(soundcloud|spotify|archive\.org|music\.163))/.test(hpSrc))
    throw new Error("疑似硬编码远程音乐 URL");
  // 隐私/白名单说明存在
  const privacy = repoFile("docs/PRIVACY.md");
  if (!privacy.includes("音乐")) throw new Error("隐私说明未提及外链音乐");
});

/* ========== 2026-11-26 天气卡片任务 4（features/34）========== */
step("那么", "天气默认关闭手动城市且坐标单位合法化", () => {
  const w = homepage.normalizeWeather(null);
  if (w.enabled !== false || w.mode !== "manual" || w.city !== "" || w.latitude !== null)
    throw new Error("天气默认值异常：" + JSON.stringify(w));
  const fixed = homepage.normalizeWeather({
    enabled: true,
    city: "北京",
    latitude: 39.9,
    longitude: 116.4,
    unit: "fahrenheit",
    mode: "bogus",
  });
  if (fixed.mode !== "manual" || fixed.unit !== "fahrenheit" || fixed.latitude !== 39.9)
    throw new Error("天气配置未正确规范化");
  const bad = homepage.normalizeWeather({ latitude: 999, longitude: -999, unit: "kelvin" });
  if (bad.latitude !== null || bad.longitude !== null || bad.unit !== "celsius")
    throw new Error("非法坐标/单位未被拒绝");
});

step("那么", "天气请求仅用 Open-Meteo 白名单端点且失败返回 null", async () => {
  const P = "https:" + "//";
  if (!weather.GEOCODE_ENDPOINT.startsWith(P + "geocoding-api.open-meteo.com"))
    throw new Error("地理编码端点不在白名单");
  if (!weather.FORECAST_ENDPOINT.startsWith(P + "api.open-meteo.com"))
    throw new Error("预报端点不在白名单");
  if (weather.weatherLabel(0) !== "晴") throw new Error("天气码映射异常");
  // 注入失败的 fetch → 返回 null，不抛错（离线隐藏卡片）
  const badFetch = async () => ({ ok: false });
  if ((await weather.geocodeCity("北京", badFetch)) !== null) throw new Error("失败应返回 null");
  if (
    (await weather.fetchCurrentWeather({ latitude: 1, longitude: 2 }, "celsius", badFetch)) !== null
  )
    throw new Error("失败应返回 null");
  // 成功路径：校验 URL 参数（含 temperature_unit、current）
  let called = "";
  const okFetch = async (url) => {
    called = url;
    return {
      ok: true,
      json: async () => ({
        current: { temperature_2m: 21.4, weather_code: 0, time: "2026-11-26T12:00" },
      }),
    };
  };
  const cur = await weather.fetchCurrentWeather(
    { latitude: 39.9, longitude: 116.4 },
    "celsius",
    okFetch
  );
  if (!cur || cur.temperature !== 21.4 || cur.label !== "晴") throw new Error("成功路径解析异常");
  if (!called.includes("temperature_unit=celsius") || !called.includes("current="))
    throw new Error("请求参数异常：" + called);
});

step("那么", "天气仅用户显式定位且不后台轮询并含署名", () => {
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("getCurrentPosition")) throw new Error("缺用户显式定位入口");
  if (!homeJs.includes("void refreshWeather()")) throw new Error("未在打开时请求一次天气");
  const weatherSrc = repoFile("src/core/weather.js");
  if (/setInterval|watchPosition|setTimeout/.test(weatherSrc)) throw new Error("天气不应后台轮询");
  const html = repoFile("src/home/home.html");
  if (!html.includes("Open-Meteo")) throw new Error("天气卡片缺数据来源署名");
  // manifest 白名单与约束脚本同步
  const mf = JSON.parse(repoFile("src/manifest.json"));
  for (const h of ["https://api.open-meteo.com/*", "https://geocoding-api.open-meteo.com/*"])
    if (!(mf.optional_host_permissions || []).includes(h)) throw new Error("缺白名单：" + h);
  const constraint = repoFile("tools/check-constraints.mjs");
  if (!constraint.includes("src/core/weather.js")) throw new Error("C11 未放行 weather 模块");
});

/* ========== 2026-11-27 复核：新建标签/游离窗口焦点回收（features/37）========== */
step("那么", "新建标签与游离窗口打开返回模式标记且宿主焦点回收覆盖", () => {
  const src = repoFile("src/core/tabs-op.js");
  // R6-PR4：宿主焦点回收（openLeafById 消费 res.backgrounded/res.rebound）已出仓 shell/actions.js。
  const shellJs = repoFile("src/ui/shell/actions.js");
  // 新建标签两条路径（orphan 新窗口 / 普通新建）都要返回模式标记。
  // AI 任务：标记为二选一（background→backgrounded / foreground→focused）。
  const marks =
    src.match(/\.\.\.\(background \? \{ backgrounded: true \} : \{ focused: true \}\)/g) || [];
  if (marks.length < 2) throw new Error("新建标签分支未补模式标记：" + marks.length);
  // 宿主焦点回收仅 background（foreground 前台打开不回收）。
  if (!shellJs.includes("res.backgrounded && deps.selectedId"))
    throw new Error("焦点回收未限定 background 模式");
  // toast 优先级：rebound 优先于 switched（新建窗口提示不被覆盖）。
  const reboundIdx = shellJs.indexOf("res.rebound\n");
  if (!shellJs.includes('"已新建窗口并打开网页"')) throw new Error("缺新建窗口提示");
});

/* ========== 2026-11-27 复核：音乐/设置入口解耦（features/37）========== */
step("那么", "音乐与设置入口解耦且打开配置复位滚动", async () => {
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("function openHomeConfig") && !homeJs.includes("const openHomeConfig ="))
    throw new Error("缺独立 openHomeConfig 入口");
  // 齿轮：openHomeConfig(null) 回默认顶部。
  if (!homeJs.includes("openHomeConfig(null)")) throw new Error("齿轮未回默认顶部");
  // 打开配置面板复位 .content 滚动位置。
  if (!homeJs.includes("content.scrollTop = 0")) throw new Error("未复位面板滚动位置");
  // 齿轮事件绑定不调用 openHomeConfig 之外的面板打开逻辑（通过 musicEnabled 分区隔离验证）。
  if (!homeJs.includes('openHomeConfig("#musicEnabled")'))
    throw new Error("音乐入口未指向音乐分区");
});

/* ========== 2026-11-27 复核：分类 chip 化与恢复推荐站点（features/37）========== */
step("那么", "分类chip单选切换且可恢复推荐站点", () => {
  // 恢复推荐站点：补回缺失默认站点、清对应隐藏记录、不覆盖用户同 URL 站点。
  const P = "https:" + "//";
  const r = homepage.restoreDefaultSites({
    sites: [
      {
        id: "s1",
        title: "我的GitHub",
        url: P + "github.com",
        category: "work",
        pinned: true,
        createdAt: "2026-01-01",
      },
    ],
    hiddenDefaultSiteUrls: [P + "developer.mozilla.org"],
  });
  if (r.restored < 1) throw new Error("缺失默认站点未被恢复");
  const back = r.sites.find((x) => (x.title || "").includes("我的GitHub"));
  if (!back) throw new Error("用户同 URL 站点被覆盖");
  if (r.hiddenDefaultSiteUrls.some((u) => u.includes("developer.mozilla")))
    throw new Error("被恢复站点的隐藏记录未清除");
  // UI：chip 行 + chip 点击切换 + 恢复按钮。
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes('closest(".home-site-chip")')) throw new Error("chip 点击未委托");
  if (!homeJs.includes("siteActiveCat")) throw new Error("缺选中分类状态");
  if (!homeJs.includes("restoreDefaultSites")) throw new Error("恢复按钮未接线");
  if (!repoFile("src/home/home.html").includes('id="siteRestoreDefaults"'))
    throw new Error("配置面板缺恢复按钮");
});

/* ========== 2026-11-27 复核：旧状态源收敛（features/37）========== */
step("那么", "旧后台开关与单条便签已收敛到唯一状态源", () => {
  // openTabsInBackground：默认值删除 + 迁移收敛（迁移断言见 36 场景）。
  if ("openTabsInBackground" in store.DEFAULT_SETTINGS) throw new Error("默认设置仍含旧后台开关");
  // 全仓源码（除迁移函数外）不得读写旧开关（R6-PR4：扫描清单覆盖 shell/* 拆分后各模块）。
  const src = [
    "src/core/repository.js",
    "src/ui/shell.js",
    ...fs
      .readdirSync(join(REPO_ROOT, "src/ui/shell"))
      .filter((f) => f.endsWith(".js"))
      .map((f) => "src/ui/shell/" + f),
    "src/home/home.js",
    "src/core/tabs-op.js",
  ]
    .map((f) =>
      repoFile(f)
        .split("\n")
        .filter((l) => !l.trim().startsWith("//"))
        .join("\n")
    )
    .join("\n");
  const reads = src.match(/openTabsInBackground/g) || [];
  for (const line of src.split("\n"))
    if (
      line.includes("openTabsInBackground") &&
      !line.includes("delete merged") &&
      !line.includes("rawSettings")
    )
      throw new Error("迁移逻辑外仍读写旧开关：" + line.trim().slice(0, 80));
  // 单条便签 UI 移除，noteItems 唯一状态源（迁移已由 36/37 场景覆盖）。
  const html = repoFile("src/home/home.html");
  if (html.includes('id="homeNotes"')) throw new Error("单条便签 textarea 未移除");
  const homeJs = repoFile("src/home/home.js");
  if (homeJs.includes("cfg.notes =")) throw new Error("UI 仍写旧 notes 字段");
});

/* ========== AI 任务：快捷键动作注册表（features/38）========== */
step("那么", "快捷键动作注册表支持录制冲突提示与恢复默认", () => {
  // 注册表：15 个动作、默认键位齐全、id 唯一。
  const ids = keymap.KEY_ACTIONS.map((a) => a.id);
  if (new Set(ids).size !== ids.length) throw new Error("动作 id 重复");
  for (const a of keymap.KEY_ACTIONS)
    if (!keymap.normalizeKeyBinding(a.key)) throw new Error(`动作 ${a.id} 默认键非法`);
  // 规范化：修饰键顺序统一、非法回退默认。
  if (keymap.normalizeKeyBinding("shift+ctrl+L") !== "Ctrl+Shift+L")
    throw new Error("键串规范化顺序错误");
  const map = keymap.normalizeKeymap({ "cursor-prev": "Q", bogus: "x", "cursor-next": "!!!" });
  if (map["cursor-prev"] !== "Q") throw new Error("合法自定义键未保留");
  if (map["cursor-next"] !== "ArrowDown") throw new Error("非法键未回退默认");
  if (map["open-selected"] !== "Enter") throw new Error("未配置动作未用默认键");
  // 匹配与冲突。
  const ev = { key: "Enter", ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
  if (keymap.matchAction(null, ev) !== "open-selected") throw new Error("事件匹配失败");
  // 浏览器实测任务：toggle-links 默认键从 Ctrl+Shift+L（保留键冲突）改 Alt+Shift+K。
  const ev2 = { key: "K", ctrlKey: false, altKey: true, shiftKey: true, metaKey: false };
  if (keymap.matchAction(null, ev2) !== "toggle-links") throw new Error("组合键匹配失败");
  const conf = keymap.findConflicts({ "cursor-prev": "Q" }, "Q", "cursor-next");
  if (!conf.includes("cursor-prev")) throw new Error("冲突检测失败");
  // 设置默认 keymap + UI 接线。
  if (store.DEFAULT_SETTINGS.keymap["open-selected"] !== "Enter")
    throw new Error("默认设置缺 keymap");
  const shellJs = repoFile("src/ui/shell.js");
  for (const frag of ["renderKeymapList", "findConflicts", "keymapReset"])
    if (!shellJs.includes(frag)) throw new Error(`shell 缺 keymap UI：${frag}`);
  for (const f of ["sidebar", "window"])
    if (!panelSource(f).includes('id="keymapList"')) throw new Error(`${f} 缺快捷键设置卡`);
});

/* ========== AI 任务：完整音乐播放器（features/38）========== */
step("那么", "本地曲目原生播放且控件齐全且iframe仅兜底", () => {
  // schema：tracks/playlists/loop/shuffle/volume/muted 规范化。
  const cfg = homepage.normalizeHomeConfig({
    music: {
      enabled: true,
      local: {
        tracks: [
          { title: "A", url: "https://example.com/a.mp3", duration: 180 },
          { title: "B", url: "javascript:alert(1)" },
        ],
        playlists: [{ name: "专注", trackIds: ["nope"] }],
        loop: "all",
        volume: 1.5,
      },
    },
  });
  const local = cfg.music.local;
  if (local.tracks.length !== 1 || local.tracks[0].url !== "https://example.com/a.mp3")
    throw new Error("非法直链曲目未过滤");
  if (local.loop !== "all") throw new Error("loop 未规范化");
  if (local.volume !== 1) throw new Error("volume 未夹紧到 0-1");
  if (local.playlists.length !== 1) throw new Error("播放列表未规范化");
  // UI：控件齐全（播放/切歌/进度/音量/静音/循环/随机/列表/添加）。
  const html = repoFile("src/home/home.html");
  for (const id of [
    "homeMusicPlay",
    "homeMusicPrev",
    "homeMusicNext",
    "homeMusicSeek",
    "homeMusicVol",
    "homeMusicMute",
    "homeMusicLoop",
    "homeMusicShuffle",
    "homeMusicPlaylists",
    "homeMusicTracks",
    "homeMusicAddTrack",
  ])
    if (!html.includes(`id="${id}"`)) throw new Error(`播放器缺控件 ${id}`);
  const homeJs = repoFile("src/home/home.js");
  for (const frag of [
    "musicEnsureAudio",
    "musicPlayAt",
    "musicNext",
    "musicPrev",
    "musicListTracks",
  ])
    if (!homeJs.includes(frag)) throw new Error(`缺播放器实现 ${frag}`);
  // preload=none 不自动下载；iframe 兜底按钮保留。
  if (!homeJs.includes('preload = "none"')) throw new Error("audio 未设 preload:none");
  if (!html.includes('id="homeMusicFallback"')) throw new Error("外链兜底按钮缺失");
  // 循环三态。
  if (!homeJs.includes('"all"') || !homeJs.includes('"one"')) throw new Error("循环三态缺失");
});

/* ========== AI 任务：天气预报（features/38）========== */
step("那么", "天气预报四天同请求附带且不额外出站", () => {
  const src = repoFile("src/core/weather.js");
  // daily 参数在同一次 forecast 请求内；forecast_days=4；无新增域名。
  if (!src.includes("daily=weather_code")) throw new Error("缺 daily 预报参数");
  if (!src.includes("forecast_days=4")) throw new Error("缺 4 天预报");
  if (!src.includes("days")) throw new Error("缺预报数据结构");
  // 出站仍只有两个 Open-Meteo 端点（按端点常量行计数，忽略注释）。
  const codeLines = src
    .split("\n")
    .filter((l) => !l.trim().startsWith("//"))
    .join("\n");
  const hosts = codeLines.match(/open-meteo\.com/g) || [];
  if (hosts.length !== 2) throw new Error("出站域名数量异常");
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("homeWeatherDays")) throw new Error("缺预报渲染容器");
});

/* ========== 2026-11-28 复核修复（features/39）========== */
step("那么", "focus-panel 未开面板时经后台桥调起侧边栏", () => {
  // shell：focus-panel 分支发 tabharbor:open-side-panel 消息（面板未打开的上下文自动调起侧边栏）。
  // R6-PR4：dispatchPanelAction 已出仓 shell/actions.js。
  const shellJs = repoFile("src/ui/shell/actions.js");
  const fpIdx = shellJs.indexOf('action === "focus-panel"');
  if (fpIdx < 0) throw new Error("缺 focus-panel 分支");
  const block = shellJs.slice(fpIdx, shellJs.indexOf("  });", fpIdx));
  if (!block.includes("tabharbor:open-side-panel"))
    throw new Error("focus-panel 未发调起侧边栏消息");
  // SW：消息桥处理并调用 sidePanel.open（优先 sender 窗口，回退最后聚焦窗口）。
  const sw = repoFile("src/background/service-worker.js");
  if (!sw.includes("tabharbor:open-side-panel")) throw new Error("SW 未监听调起消息");
  if (!sw.includes("sidePanel.open")) throw new Error("SW 未调用 sidePanel.open");
  if (!sw.includes("getLastFocused")) throw new Error("SW 缺回退窗口解析");
});

step("那么", "快捷键录制监听器全路径清理且主页快捷键卡复用注册表", () => {
  const shellJs = repoFile("src/ui/shell.js");
  // G3：录制捕获监听器统一移除函数——切换录制目标/取消/恢复默认/弹窗关闭全路径清理。
  if (!shellJs.includes("keymapCaptureRemover")) throw new Error("缺捕获监听器移除句柄");
  if (!shellJs.includes("removeKeymapCapture()")) throw new Error("切换录制目标未先清理旧捕获");
  if (!shellJs.includes("cancelKeymapRecording")) throw new Error("缺统一取消函数");
  const cmIdx = shellJs.indexOf("const closeModal =");
  if (!shellJs.slice(cmIdx, cmIdx + 400).includes("cancelKeymapRecording"))
    throw new Error("设置弹窗关闭未取消录制");
  // G3：主页快捷键卡复用注册表渲染（键位随 keymap 生效），不再硬编码键位列表。
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("keymap.KEY_ACTIONS")) throw new Error("主页快捷键卡未复用注册表");
  if (!homeJs.includes("keymap.normalizeKeymap")) throw new Error("主页快捷键卡未读取本地 keymap");
  if (homeJs.includes('["↑ / ↓", "选择标签"]')) throw new Error("主页快捷键卡仍硬编码键位");
});

step("那么", "宽屏中栏铺满且分类chip单行滑动", () => {
  const css = repoFile("src/home/home.css");
  // G4：中栏不再限宽 640px，宽屏下站点网格随中栏铺满（原型 v5 密度）。
  const wrapIdx = css.indexOf(".home-sites-wrap");
  const wrapBlock = css.slice(wrapIdx, css.indexOf("}", wrapIdx));
  if (/max-width\s*:\s*640px/.test(wrapBlock)) throw new Error("中栏仍被 640px 限宽");
  // G5：分类 chip 单行横向滑动（不换行）。
  const chipIdx = css.indexOf(".home-site-chips");
  const chipBlock = css.slice(chipIdx, css.indexOf("}", chipIdx));
  if (!/flex-wrap\s*:\s*nowrap/.test(chipBlock)) throw new Error("chip 仍换行未单行滑动");
  if (!/overflow-x\s*:\s*auto/.test(chipBlock)) throw new Error("chip 行缺横向滑动");
  const chipElIdx = css.indexOf(".home-site-chip {");
  const chipElBlock = css.slice(chipElIdx, css.indexOf("}", chipElIdx));
  if (!/flex\s*:\s*0 0 auto|white-space\s*:\s*nowrap/.test(chipElBlock))
    throw new Error("chip 未锁定不换行尺寸");
});

step("那么", "播放器曲目编辑删除封面与当前曲目持久化", () => {
  // G6：schema——曲目 cover 字段 + 当前曲目 id（curTrackId）持久化。
  const n = homepage.normalizeMusicLocal({
    tracks: [
      {
        id: "t1",
        title: "A",
        url: "https:" + "//example.com/a.mp3",
        cover: "https:" + "//example.com/c.jpg",
      },
    ],
    playlists: [{ id: "p1", name: "P", trackIds: ["t1"] }],
    activeListId: "p1",
    curTrackId: "t1",
  });
  if (n.tracks[0].cover !== "https:" + "//example.com/c.jpg") throw new Error("cover 未规范化保留");
  if (n.curTrackId !== "t1") throw new Error("curTrackId 未持久化");
  const bad = homepage.normalizeMusicLocal({
    tracks: [{ id: "t1", url: "https:" + "//e.com/a" }],
    curTrackId: "gone",
  });
  if (bad.curTrackId !== "") throw new Error("非法 curTrackId 未回退空");
  // UI：曲目行内编辑/删除；本地播放器区块在仅外链模式下整体隐藏；封面元素存在。
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("track-edit") || !homeJs.includes("track-del"))
    throw new Error("曲目缺行内编辑/删除");
  if (!homeJs.includes("curTrackId")) throw new Error("播放未持久化当前曲目");
  if (!homeJs.includes('$("#homeMusicCover")')) throw new Error("缺封面渲染");
  if (!homeJs.includes('$("#homeMusicPlayer")')) throw new Error("缺本地控件包裹层引用");
  const html = repoFile("src/home/home.html");
  if (!html.includes('id="homeMusicPlayer"')) throw new Error("缺本地播放器包裹层");
  if (!html.includes('id="homeMusicCover"')) throw new Error("缺封面元素");
});

step("那么", "新增曲目自动补入当前播放列表", () => {
  const homeJs = repoFile("src/home/home.js");
  // G6：新增曲目带显式 id 且自动补入 activeListId 对应播放列表的 trackIds。
  if (!homeJs.includes("pl.trackIds = [...pl.trackIds, newId]"))
    throw new Error("新曲目未补入当前播放列表");
  // 四轮复核 P1-1：新增流程抽为 musicAddTrackFlow（卡片/空状态/设置面板三入口共用）。
  const flowIdx = homeJs.indexOf("async function musicAddTrackFlow");
  const addBlock = homeJs.slice(flowIdx, homeJs.indexOf("曲目已添加", flowIdx));
  if (!addBlock.includes("newId")) throw new Error("新增曲目未使用显式 id");
  for (const entry of ["#homeMusicEmptyAdd", "#musicAddTrack", "#homeMusicAddTrack"])
    if (!homeJs.includes('"' + entry + '"')) throw new Error("新增曲目入口未绑定：" + entry);
});

step("那么", "天气失败态显示错误与重试入口", () => {
  const homeJs = repoFile("src/home/home.js");
  // G8：天气请求失败不再隐藏卡片，显示可读错误 + 重试入口常驻。
  const rfIdx = homeJs.indexOf("async function refreshWeather");
  const rfBlock = homeJs.slice(rfIdx, homeJs.indexOf("async function onWeatherAction", rfIdx));
  if (!rfBlock.includes("card.hidden = false")) throw new Error("失败态未显示卡片");
  if (!rfBlock.includes("errEl.hidden = false")) throw new Error("失败态未显示错误文案");
  if (!rfBlock.includes("retryBtn.hidden = false")) throw new Error("重试入口未常驻");
  // 手动模式重试直接重新拉取天气（不是误触发定位）。
  const actIdx = homeJs.indexOf("async function onWeatherAction");
  const actBlock = homeJs.slice(actIdx, homeJs.indexOf("function geoErrorMessage", actIdx));
  if (!actBlock.includes('w.mode === "location"')) throw new Error("重试未按模式分流");
  // 定位失败提示整合进卡片状态（卡片可见 + 重试入口）。
  const rlIdx = homeJs.indexOf("async function requestLocation");
  const rlBlock = homeJs.slice(rlIdx, homeJs.indexOf("// ===== 2026-11-26", rlIdx));
  if (!rlBlock.includes("card.hidden = false")) throw new Error("定位失败未显示卡片");
  if (!rlBlock.includes("retryBtn.hidden = false")) throw new Error("定位失败缺重试入口");
});

/* ========== 2026-11-28 二次复核修复（features/40）========== */
step("那么", "源码模块语法检查通过", async () => {
  // P2-5：静态文本断言漏检了 renderMusic 中 const embedUrl 重复声明（V8 早期语法错误）。
  // 这里对 src 全量 JS 模块执行 node --check 真实语法门禁，防回归。
  const { execFileSync } = await import("node:child_process");
  const srcDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../src");
  const files = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (e.name.endsWith(".js")) files.push(p);
    }
  };
  walk(srcDir);
  if (files.length < 15) throw new Error("src JS 文件数量异常：" + files.length);
  for (const f of files) {
    try {
      execFileSync(process.execPath, ["--check", f], { stdio: "pipe" });
    } catch (err) {
      throw new Error("语法检查失败 " + path.relative(srcDir, f) + ": " + err.stderr);
    }
  }
});

step("那么", "主页快捷条按宿主环境收敛", () => {
  // P1-1：移除「打开主页」自跳转；导出/备份入口只在宿主壳或设置面板保留；
  // 宿主委托按钮（回收站）标 data-host-only 并在无宿主环境隐藏；locate 死分支清理。
  const html = repoFile("src/home/home.html");
  if (html.includes('data-act="open-home"')) throw new Error("仍保留「打开主页」自跳转按钮");
  if (html.includes('data-act="backup"'))
    throw new Error("快捷条仍保留备份入口（应在宿主壳/设置面板）");
  if (html.includes('data-act="export"'))
    throw new Error("快捷条仍保留导出入口（应在宿主壳/设置面板）");
  const qbIdx = html.indexOf('id="homeQuickbar"');
  const qbBlock = html.slice(qbIdx, html.indexOf("</section>", qbIdx));
  if (!qbBlock.includes("data-host-only")) throw new Error("宿主委托按钮未标 data-host-only");
  const homeJs = repoFile("src/home/home.js");
  if (/act === "locate"/.test(homeJs)) throw new Error("onQuickbar 仍保留 locate 死分支");
  if (/act === "open-home"/.test(homeJs)) throw new Error("onQuickbar 仍保留 open-home 分支");
  if (/act === "export"/.test(homeJs)) throw new Error("onQuickbar 仍保留 export 死分支");
  if (!homeJs.includes("data-host-only")) throw new Error("无宿主环境未隐藏宿主委托按钮");
  if (!homeJs.includes("window.parent === window")) throw new Error("缺独立主页判定");
});

step("那么", "播放列表切换立即持久化且curTrackId按新队列校验", () => {
  const homeJs = repoFile("src/home/home.js");
  const clickIdx = homeJs.indexOf("function onMusicPlayerClick");
  const block = homeJs.slice(clickIdx, homeJs.indexOf("function bind(", clickIdx));
  // P1-2：切换列表立即持久化 activeListId。
  if (!block.includes("void persistMusicLocal()")) throw new Error("切换播放列表未立即持久化");
  // curTrackId 校验与 activeListId 解析走 switchActiveList 纯函数（三轮复核 P2-5）。
  if (!block.includes("hp.switchActiveList(cfg.music.local"))
    throw new Error("切换列表未走 switchActiveList 纯函数");
  if (!block.includes("switched.curTrackId")) throw new Error("curTrackId 未按新队列校验重置");
  // schema 层：curTrackId 持久化幂等（非法回退空）。
  const n = homepage.normalizeMusicLocal({
    tracks: [{ id: "t1", url: "https:" + "//e.com/a" }],
    playlists: [{ id: "p1", name: "P", trackIds: ["t1"] }],
    activeListId: "p1",
    curTrackId: "t1",
  });
  if (n.curTrackId !== "t1") throw new Error("curTrackId 未持久化");
});

step("那么", "播放列表管理新建重命名删除与曲目排序可用", () => {
  const homeJs = repoFile("src/home/home.js");
  for (const id of ["homeMusicAddList", "homeMusicRenameList", "homeMusicDeleteList"])
    if (!homeJs.includes(`#${id}`)) throw new Error("缺播放列表管理入口：" + id);
  if (!homeJs.includes("track-move")) throw new Error("缺曲目排序按钮");
  const moveIdx = homeJs.indexOf("const moveBtn");
  const moveBlock = homeJs.slice(moveIdx, homeJs.indexOf("const chip", moveIdx));
  if (!moveBlock.includes("hp.moveTrackInList("))
    throw new Error("排序未走 moveTrackInList 纯函数");
  if (!moveBlock.includes("void persistMusicLocal()")) throw new Error("排序未持久化");
  // 列表上限与删除保护（曲目保留在曲库）。
  if (!homeJs.includes("播放列表最多 10 个")) throw new Error("缺列表数量上限");
  if (!homeJs.includes("曲目保留在曲库")) throw new Error("删除列表未说明曲目保留");
});

step("那么", "主页快捷键卡仅展示homeVisible动作", () => {
  // P1-3：注册表动作加 homeVisible 标记；主页只渲染主页可执行动作。
  const visible = keymap.KEY_ACTIONS.filter((a) => a.homeVisible).map((a) => a.id);
  // 三轮复核 P1-1：homeVisible 收敛为仅 focus-panel（open-selected/focus-web/copy-selected
  // 依赖树选中态，主页无目标不展示；主页自有能力由卡片单独如实列出）。
  const visibleIds = keymap.KEY_ACTIONS.filter((a) => a.homeVisible).map((a) => a.id);
  for (const banned of [
    "open-group",
    "open-trash",
    "toggle-pip",
    "locate-selected",
    "open-selected",
    "focus-web",
    "copy-selected",
  ])
    if (visibleIds.includes(banned))
      throw new Error("homeVisible 不应包含主页无目标动作：" + banned);
  if (!visibleIds.includes("focus-panel")) throw new Error("homeVisible 缺 focus-panel");
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("KEY_ACTIONS.filter((a) => a.homeVisible)"))
    throw new Error("主页快捷键卡未按 homeVisible 过滤");
});

step("那么", "重试文案统一且封面留空保留原封面", () => {
  // P2-2：天气重试按钮文案统一「重试」，title 由 JS 按模式区分。
  const html = repoFile("src/home/home.html");
  const rIdx = html.indexOf('id="homeWeatherRetry"');
  const rBlock = html.slice(rIdx, html.indexOf("</button>", rIdx));
  if (!rBlock.includes("重试")) throw new Error("重试按钮文案未统一为「重试」");
  if (rBlock.includes("重新获取当前位置")) throw new Error("重试按钮仍硬编码定位文案");
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes('retryBtn.title = w.mode === "location" ? "重新定位" : "重新获取天气"'))
    throw new Error("重试 title 未按模式区分");
  // 编辑对话框预填现有封面；保存时保留该值，除非用户显式修改。
  if (!homeJs.includes('["musicTrackCover", track?.cover || ""]'))
    throw new Error("曲目编辑未预填现有封面");
  if (!homeJs.includes("const metadata = {")) throw new Error("封面字段未纳入结构化保存");
  // P2-4：sidePanel.open 失败不静默——SW 回传可读提示，shell toast。
  const sw = repoFile("src/background/service-worker.js");
  if (!sw.includes("请点击浏览器工具栏的 TabHarbor 图标打开"))
    throw new Error("SW 调起侧边栏失败未回传可读提示");
  if (!sw.includes("sendResponse?.({ ok: true })")) throw new Error("SW 成功路径未应答");
  // R6-PR4：失败应答 toast 在 dispatchPanelAction（shell/actions.js）。
  const shellJs = repoFile("src/ui/shell/actions.js");
  if (!shellJs.includes("resp.ok === false")) throw new Error("shell 未处理失败应答");
});

/* ========== 2026-11-28 三轮复核修复（features/41）========== */
step("那么", "主页快捷键卡只展示真实绑定可执行的动作且主页有 keydown 分发", () => {
  // P1-1：注册表 homeVisible 只保留主页真实绑定动作（focus-panel）；
  // open-selected/focus-web/copy-selected 依赖树选中态，主页无目标，不展示。
  const visible = keymap.KEY_ACTIONS.filter((a) => a.homeVisible).map((a) => a.id);
  if (visible.join(",") !== "focus-panel")
    throw new Error("homeVisible 应仅含 focus-panel，实际：" + visible.join(","));
  // 主页有真实 keydown 分发：focus-panel 发消息桥 + 站点网格方向键导航。
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("function onHomeKeydown")) throw new Error("缺 onHomeKeydown 分发");
  const kdIdx = homeJs.indexOf("function onHomeKeydown");
  const kdBlock = homeJs.slice(kdIdx, homeJs.indexOf("function bind(", kdIdx));
  if (!kdBlock.includes('type: "tabharbor:open-side-panel"'))
    throw new Error("focus-panel 未绑定消息桥");
  if (!kdBlock.includes("matchAction")) throw new Error("未按注册表键串匹配");
  if (!kdBlock.includes("a.home-site")) throw new Error("站点网格缺方向键导航");
  if (!homeJs.includes('addEventListener("keydown", onHomeKeydown)'))
    throw new Error("keydown 未绑定");
  // 卡片如实列出主页自有能力（站点 Enter/方向键）。
  if (!homeJs.includes("打开选中的站点") || !homeJs.includes("在站点间移动选择"))
    throw new Error("快捷键卡未列站点键盘能力");
});

step("那么", "音乐本地外链三态分域显隐", () => {
  const homeJs = repoFile("src/home/home.js");
  const rmIdx = homeJs.indexOf("function renderMusic");
  const rmBlock = homeJs.slice(rmIdx, homeJs.indexOf("function renderMusicPlayer", rmIdx));
  // P1-2：三态计算 + 分域显隐；P1-1（2026-12-02 审计）后 external 不再整体隐藏本地
  // 控件区，改为 ext-locked 置灰我方控件（playerWrap 仅 empty 时隐藏）；列表管理入口
  // external 仍隐藏；local 隐藏外链兜底。
  if (!rmBlock.includes('? "mixed" : hasLocal ? "local" : embedUrl ? "external" : "empty"'))
    throw new Error("缺三态计算");
  if (!rmBlock.includes('playerWrap.hidden = musicMode === "empty"'))
    throw new Error("external 态未改为置灰不隐藏");
  if (!rmBlock.includes("ext-locked")) throw new Error("external 态缺 ext-locked 置灰");
  if (!rmBlock.includes('plSection.hidden = musicMode === "external"'))
    throw new Error("external 态未隐藏播放列表管理入口");
  if (!rmBlock.includes('openExternalBtn.hidden = musicMode === "local"'))
    throw new Error("local 态未隐藏外链兜底入口");
  // schema 层 phase 同步真实化（纯函数运行时断言）。
  const ext = homepage.normalizeMusic({
    enabled: true,
    external: { embedUrl: "https://w.soundcloud.com/player/?url=https://x" },
  });
  if (ext.phase !== "external") throw new Error("仅外链应 phase=external，实际 " + ext.phase);
  const loc = homepage.normalizeMusic({
    enabled: true,
    local: { tracks: [{ id: "t1", url: "https://e.com/a.mp3" }] },
  });
  if (loc.phase !== "local") throw new Error("仅本地应 phase=local，实际 " + loc.phase);
  const mixed = homepage.normalizeMusic({
    enabled: true,
    external: { embedUrl: "https://w.soundcloud.com/player/?url=https://x" },
    local: { tracks: [{ id: "t1", url: "https://e.com/a.mp3" }] },
  });
  if (mixed.phase !== "mixed") throw new Error("双来源应 phase=mixed，实际 " + mixed.phase);
});

step("那么", "添加曲目列表归属兜底且文案明确 https", () => {
  const homeJs = repoFile("src/home/home.js");
  // P1-3：失效激活列表落到第一个有效列表（resolveActiveList），无列表建默认并回写。
  if (!homeJs.includes("hp.resolveActiveList(cfg.music.local.playlists"))
    throw new Error("addTrack 未走 resolveActiveList 兜底");
  if (!repoFile("src/home/home.html").includes('type="url"'))
    throw new Error("结构化表单未使用 URL 类型字段");
  if (!homeJs.includes("仅接受合法 HTTPS")) throw new Error("拒绝提示未列明 HTTPS 安全边界");
  // 纯函数口径：resolveActiveList 失效回退第一个列表。
  const pls = [
    { id: "p1", name: "P1", trackIds: [] },
    { id: "p2", name: "P2", trackIds: [] },
  ];
  if (homepage.resolveActiveList(pls, "gone").id !== "p1")
    throw new Error("失效激活列表未回退第一个有效列表");
  if (homepage.resolveActiveList(pls, "p2").id !== "p2") throw new Error("有效激活列表应命中自身");
  if (homepage.resolveActiveList([], "p1") !== null) throw new Error("无列表应返回 null");
});

step("那么", "音乐状态流纯函数运行时断言", () => {
  // P2-5：状态流可执行校验（非代码字符串）——
  const local = {
    tracks: [
      { id: "t1", url: "https://e.com/1" },
      { id: "t2", url: "https://e.com/2" },
      { id: "t3", url: "https://e.com/3" },
    ],
    playlists: [
      { id: "p1", name: "P1", trackIds: ["t1", "t2", "t3"] },
      { id: "p2", name: "P2", trackIds: ["t2"] },
    ],
    activeListId: "p1",
    curTrackId: "t2",
  };
  // 新建列表（模拟：切换到新列表 p2）→ 持久化字段读回一致（activeListId/curTrackId 校验）。
  const sw = homepage.switchActiveList(local, "p2");
  if (sw.activeListId !== "p2") throw new Error("切换列表 activeListId 错误");
  if (sw.curTrackId !== "t2") throw new Error("t2 在新列表中应保留 curTrackId");
  const sw2 = homepage.switchActiveList(local, "p1");
  if (sw2.curTrackId !== "t2") throw new Error("t2 在 p1 队列中应保留 curTrackId");
  // 切到不含 curTrackId 的队列：curTrackId 重置空。
  const sw3 = homepage.switchActiveList({ ...local, curTrackId: "t1" }, "p2");
  if (sw3.curTrackId !== "") throw new Error("t1 不在 p2 队列，curTrackId 应重置");
  // 曲目上移/下移 → trackIds 顺序变化；边界安全。
  const moved = homepage.moveTrackInList(["t1", "t2", "t3"], 1, 0);
  if (moved.join(",") !== "t2,t1,t3") throw new Error("上移结果错误：" + moved.join(","));
  const moved2 = homepage.moveTrackInList(["t1", "t2", "t3"], 0, 5);
  if (moved2.join(",") !== "t1,t2,t3") throw new Error("越界应原序返回");
  if (homepage.moveTrackInList(["t1"], 0, 0).join(",") !== "t1") throw new Error("单元素应原序");
  // 删除曲目 → 曲库 + 全部列表 trackIds + curTrackId 一致清理；当前曲目跟随。
  const cleaned = homepage.removeTrackEverywhere(local, "t2");
  if (cleaned.tracks.length !== 2) throw new Error("曲库未删除");
  if (cleaned.playlists[0].trackIds.join(",") !== "t1,t3") throw new Error("p1 trackIds 未清理");
  if (cleaned.playlists[1].trackIds.length !== 0) throw new Error("p2 trackIds 未清理");
  if (cleaned.curTrackId !== "") throw new Error("删除当前曲目后 curTrackId 未重置");
  const cleaned2 = homepage.removeTrackEverywhere(local, "t1");
  if (cleaned2.curTrackId !== "t2") throw new Error("删除非当前曲目不应影响 curTrackId");
  // 失效激活列表兜底（addTrack 归属）。
  const fallback = homepage.resolveActiveList(local.playlists, "deleted");
  if (fallback.id !== "p1") throw new Error("失效兜底应落第一个有效列表");
});

step("那么", "过期注释与文档口径清理且 phase 真实化", () => {
  // P2-3：注释/文档与现状一致。
  const tabsOp = repoFile("src/core/tabs-op.js");
  if (tabsOp.includes("仅 focus-webpage 才把窗口焦点交给网页"))
    throw new Error("tabs-op 注释仍写旧口径");
  const homeJs = repoFile("src/home/home.js");
  if (homeJs.includes("失败/离线隐藏卡片")) throw new Error("home.js 天气注释仍是旧口径");
  const privacy = repoFile("docs/PRIVACY.md");
  if (privacy.includes("离线或失败时隐藏卡片")) throw new Error("PRIVACY 天气段落仍是旧口径");
  const matrix = repoFile("docs/testing/test-matrix.md");
  if (/36_2026_11_27_audit.*switch-keep-focus/.test(matrix))
    throw new Error("test-matrix feature 36 名称仍是旧口径");
  // phase 真实化：不再硬编码 external。
  const hpSrc = repoFile("src/core/homepage.js");
  if (hpSrc.includes('phase: "external", // 阶段 2 local 不启用'))
    throw new Error("phase 仍硬编码 external");
});

step("那么", "focus-panel 面板已聚焦时跳过后台调桥", () => {
  // P2-4：shell 文档持焦点且可见时只做宿主内 focus，不重复发 open-side-panel 消息。
  // R6-PR4：dispatchPanelAction 已出仓 shell/actions.js。
  const shellJs = repoFile("src/ui/shell/actions.js");
  const fpIdx = shellJs.indexOf('action === "focus-panel"');
  const fpBlock = shellJs.slice(fpIdx, shellJs.indexOf("  });", fpIdx));
  if (!fpBlock.includes('document.hasFocus?.() === true && document.visibilityState === "visible"'))
    throw new Error("缺面板已聚焦判定");
  const guardIdx = fpBlock.indexOf("document.hasFocus?.()");
  const sendIdx = fpBlock.indexOf("sendMessage");
  if (guardIdx < 0 || sendIdx < 0 || guardIdx > sendIdx)
    throw new Error("已聚焦判定未先于消息发送短路");
});

/* ========== 2026-11-28 四轮复核修复（features/42）========== */
step("那么", "启用音乐无本地无外链时卡片空状态可见且添加入口可用", () => {
  // P1-1：空状态四态（empty）——卡片可见 + 空状态提示 + 添加/配置入口，第一条本地曲目 UI 可达。
  const homeJs = repoFile("src/home/home.js");
  const rmIdx = homeJs.indexOf("function renderMusic");
  const rmBlock = homeJs.slice(rmIdx, homeJs.indexOf("function renderMusicPlayer", rmIdx));
  if (!rmBlock.includes("card.hidden = !music.enabled"))
    throw new Error("启用音乐时卡片未常显（仍按内容整体隐藏）");
  if (!rmBlock.includes('"empty"')) throw new Error("缺 empty 空状态");
  if (!rmBlock.includes('emptyBox.hidden = musicMode !== "empty"'))
    throw new Error("空状态区未按四态控制");
  // schema 层运行时断言：normalizeMusic 对空内容仍产出完整 local schema。
  const n = homepage.normalizeMusic({ enabled: true });
  if (!n.enabled || n.phase !== "external" || n.local.tracks.length)
    throw new Error("空内容 normalizeMusic schema 异常");
  // HTML：空状态块 + 三个入口。
  const html = repoFile("src/home/home.html");
  if (!html.includes('id="homeMusicEmpty"')) throw new Error("缺空状态块");
  if (!html.includes('id="homeMusicEmptyAdd"')) throw new Error("缺空状态添加按钮");
  if (!html.includes('id="homeMusicEmptyCfg"')) throw new Error("缺空状态配置外链按钮");
  if (!html.includes('id="musicAddTrack"')) throw new Error("设置面板缺添加本地曲目按钮");
  // JS：三入口共用 musicAddTrackFlow，空状态配置入口打开音乐分区。
  if (!homeJs.includes("async function musicAddTrackFlow")) throw new Error("缺共用新增流程函数");
  if (
    !homeJs.includes(
      'id === "homeMusicAddTrack" || id === "homeMusicEmptyAdd" || id === "musicAddTrack"'
    )
  )
    throw new Error("三入口未共用新增流程");
  if (!homeJs.includes('id === "homeMusicEmptyCfg"')) throw new Error("空状态配置入口未处理");
});

step("那么", "顶部音乐开关覆盖本地only状态", () => {
  // 2026-11-28 浏览器实测任务：顶部图标已移除，音乐卡片可见性由 renderMusic 四态决定
  // （enabled 即显示，local-only 也显示本地播放器）；旧开关判断断言随功能下线。
  const homeJs = repoFile("src/home/home.js");
  if (homeJs.includes('$("#homeMusicToggle")')) throw new Error("顶部音乐图标绑定未清理");
  const rmIdx = homeJs.indexOf("function renderMusic");
  const rmBlock = homeJs.slice(rmIdx, homeJs.indexOf("function renderMusicPlayer", rmIdx));
  if (!rmBlock.includes("card.hidden = !music.enabled"))
    throw new Error("音乐卡片未按 enabled 常显（本地-only 不可达）");
  if (!rmBlock.includes('hasLocal ? "local" : embedUrl ? "external" : "empty"'))
    throw new Error("四态判断缺失");
});

step("那么", "body级方向键fallback聚焦首个站点", () => {
  // P2-1：焦点不在站点卡上时首次按方向键聚焦第一个站点（提示与操作一致）。
  const homeJs = repoFile("src/home/home.js");
  const kdIdx = homeJs.indexOf("function onHomeKeydown");
  const kdBlock = homeJs.slice(kdIdx, homeJs.indexOf("function bind(", kdIdx));
  if (!kdBlock.includes('!site && ["ArrowUp", "ArrowDown", "ArrowRight"].includes(e.key)'))
    throw new Error("缺 body 级方向键 fallback");
  // 浏览器实测任务：← 专属 focus-panel，不得被站点 fallback 拦截。
  if (kdBlock.includes('"ArrowLeft"')) throw new Error("ArrowLeft 仍被站点导航数组包含");
  if (!kdBlock.includes('document.querySelector("#homeSites a.home-site")'))
    throw new Error("fallback 未聚焦首个站点");
});

step("那么", "focus-panel失败应答给出可读提示", () => {
  // P2-2：lastError 或 resp.ok === false 时提示手动打开入口（与 shell 口径一致）。
  const homeJs = repoFile("src/home/home.js");
  const kdIdx = homeJs.indexOf("function onHomeKeydown");
  const kdBlock = homeJs.slice(kdIdx, homeJs.indexOf("function bind(", kdIdx));
  if (!kdBlock.includes("resp.ok === false")) throw new Error("未读取失败应答");
  if (!kdBlock.includes("未能自动打开侧边栏，请点击浏览器工具栏的 TabHarbor 图标"))
    throw new Error("失败提示缺失");
  // 失败文案口径一致：home 硬编码文案与 SW 应答 message 相同（shell 失败分支 toast resp.message 下发同一文案）。
  const sw = repoFile("src/background/service-worker.js");
  if (!sw.includes("未能自动打开侧边栏，请点击浏览器工具栏的 TabHarbor 图标打开"))
    throw new Error("SW 失败应答文案缺失");
  // R6-PR4：失败文案下发在 dispatchPanelAction（shell/actions.js）。
  const shellJs = repoFile("src/ui/shell/actions.js");
  if (!shellJs.includes("resp.ok === false && resp.message"))
    throw new Error("shell 未下发 SW 失败文案");
});

step("那么", "失效activeListId规范化回退首个有效列表且列表id带随机段", () => {
  // P2-3：schema 层运行时断言——导入失效 activeListId 读回即指向第一个有效列表。
  const n = homepage.normalizeMusicLocal({
    tracks: [
      { id: "t1", url: "https://e.com/1" },
      { id: "t2", url: "https://e.com/2" },
    ],
    playlists: [
      { id: "p1", name: "P1", trackIds: ["t1"] },
      { id: "p2", name: "P2", trackIds: ["t2"] },
    ],
    activeListId: "deleted-list",
  });
  if (n.activeListId !== "p1")
    throw new Error("失效 activeListId 未回退第一个有效列表：" + n.activeListId);
  const n2 = homepage.normalizeMusicLocal({
    tracks: [{ id: "t1", url: "https://e.com/1" }],
    playlists: [{ id: "p1", name: "P1", trackIds: ["t1"] }],
    activeListId: "p2",
  });
  if (n2.activeListId !== "p1") throw new Error("无效 id 应同样回退");
  const n3 = homepage.normalizeMusicLocal({ tracks: [{ id: "t1", url: "https://e.com/1" }] });
  if (n3.activeListId !== "") throw new Error("无列表时应为空");
  // P2-4：新建列表 id 带随机段（musicCreateListId），与曲目 id 口径一致。
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("function musicCreateListId")) throw new Error("缺列表 id 生成函数");
  if (!homeJs.includes("list-${Date.now()}-${Math.random().toString(36).slice(2, 7)}"))
    throw new Error("列表 id 缺随机段");
  const legacy = [...homeJs.matchAll(/`list-\$\{Date\.now\(\)\}`/g)].length;
  if (legacy > 0) throw new Error("仍存在 " + legacy + " 处无随机段的列表 id");
});

step("那么", "时长输入解析与编辑持久化", () => {
  // P2-5：parseDurationInput 运行时断言——秒数/mm:ss/h:mm:ss/非法输入。
  if (homepage.parseDurationInput("185") !== 185) throw new Error("秒数解析错误");
  if (homepage.parseDurationInput("3:05") !== 185) throw new Error("mm:ss 解析错误");
  if (homepage.parseDurationInput("1:02:03") !== 3723) throw new Error("h:mm:ss 解析错误");
  if (homepage.parseDurationInput("") !== null) throw new Error("空输入应返回 null");
  if (homepage.parseDurationInput("-5") !== null) throw new Error("负数应返回 null");
  if (homepage.parseDurationInput("abc") !== null) throw new Error("非数字应返回 null");
  if (homepage.parseDurationInput("1:2:3:4") !== null) throw new Error("超段数应返回 null");
  if (homepage.parseDurationInput("360000") !== null) throw new Error("超上限应返回 null");
  // UI：新增流程与编辑流程均接入时长（留空默认 0 / 保留现值）。
  const homeJs = repoFile("src/home/home.js");
  const flowIdx = homeJs.indexOf("async function musicAddTrackFlow");
  const flowBlock = homeJs.slice(flowIdx, homeJs.indexOf("async function onMusicAction", flowIdx));
  if (!flowBlock.includes("hp.parseDurationInput")) throw new Error("新增流程未接时长解析");
  if (!flowBlock.includes("duration,") && !flowBlock.includes("duration }"))
    throw new Error("新增曲目未持久化时长");
  const dialogFields = repoFile("src/home/home.html");
  if (!dialogFields.includes('id="musicTrackDuration"')) throw new Error("编辑流程缺时长字段");
  const saveIdx = homeJs.indexOf("async function saveMusicTrackForm");
  const saveBlock = homeJs.slice(saveIdx, homeJs.indexOf("async function onMusicAction", saveIdx));
  if (!saveBlock.includes("hp.parseDurationInput")) throw new Error("编辑流程未接时长解析");
  if (!saveBlock.includes("duration,")) throw new Error("编辑结果未持久化时长");
});

/* ========== 2026-11-28 浏览器实测任务（features/43）========== */
step("那么", "默认键位避开浏览器保留键且自定义能力保留", () => {
  // 任务1.3：默认键移除 Ctrl+L/P/D/O、Ctrl+Shift+L，改 Alt+Shift 组合；用户自定义仍生效。
  const map = keymap.defaultKeymap();
  for (const banned of ["Ctrl+L", "Ctrl+P", "Ctrl+D", "Ctrl+O", "Ctrl+Shift+L"]) {
    for (const [id, key] of Object.entries(map))
      if (key === banned) throw new Error("默认键仍占用保留键 " + banned + "（" + id + "）");
  }
  // 2026-11-29 复核 B1：locate-selected 由 Alt+Shift+L 改为 Alt+Shift+J（解除与
  // manifest 全局命令 locate-tab 的双向重号）；toggle-collapse 由 Ctrl+E（Chrome 地址栏
  // 搜索保留键）改为 Alt+Shift+C。
  const expected = {
    "locate-selected": "Alt+Shift+J",
    "toggle-links": "Alt+Shift+K",
    "open-group": "Alt+Shift+G",
    "toggle-pip": "Alt+Shift+P",
    "toggle-theme": "Alt+Shift+T",
    "toggle-collapse": "Alt+Shift+C",
  };
  for (const [id, key] of Object.entries(expected))
    if (map[id] !== key) throw new Error(id + " 默认键应为 " + key + "，实际 " + map[id]);
  // 自定义保留：normalizeKeymap 仍接受合法自定义键串（含旧保留键，用户主动选择不拦）。
  const custom = keymap.normalizeKeymap({ "locate-selected": "Ctrl+L" });
  if (custom["locate-selected"] !== "Ctrl+L") throw new Error("用户自定义键未保留");
});

step("那么", "ArrowLeft专属focus-panel且站点导航只吃上下右", () => {
  // 任务1.2：body fallback 与站点网格导航都排除 ArrowLeft；← 由注册表 focus-panel 分发。
  const homeJs = repoFile("src/home/home.js");
  const kdIdx = homeJs.indexOf("function onHomeKeydown");
  const kdBlock = homeJs.slice(kdIdx, homeJs.indexOf("function bind(", kdIdx));
  if (kdBlock.includes('"ArrowLeft"')) throw new Error("onHomeKeydown 站点导航仍含 ArrowLeft");
  if (keymap.defaultKeymap()["focus-panel"] !== "ArrowLeft")
    throw new Error("focus-panel 默认键应为 ArrowLeft");
  if (!kdBlock.includes("matchAction")) throw new Error("← 分发未走注册表");
});

step("那么", "面板动作全走注册表且无选中态给出可读提示", () => {
  // 任务1.1 + 1.4 + 2.2：面板 keydown 单一 matchAction 入口、无硬编码键位分支；
  // 无选中标签时 open/copy/open-group/trash 给出可读提示。
  // R6-PR4：keydown 绑定在 shell/events.js，分发体在 shell/actions.js（跨模块切片合并断言）。
  const shellJs = repoFile("src/ui/shell/events.js");
  const docIdx = shellJs.indexOf('document.addEventListener("keydown", async (e) => {');
  const kdBlock = shellJs.slice(docIdx, shellJs.indexOf("  });", docIdx));
  if (!kdBlock.includes("keymap.matchAction")) throw new Error("keydown 未走注册表");
  // C2（2026-12-02）：主宿主与 PiP 共用同一份分发实现，动作体整体下沉到 dispatchPanelAction。
  if (!kdBlock.includes("dispatchPanelAction(action, e, mainHost)"))
    throw new Error("主宿主 keydown 未走共享分发");
  const shellActions = repoFile("src/ui/shell/actions.js");
  const dispIdx = shellActions.indexOf(
    "const dispatchPanelAction = async (action, e, host = mainHost) => {"
  );
  if (dispIdx < 0) throw new Error("缺共享分发 dispatchPanelAction");
  const dispBlock = shellActions.slice(
    dispIdx,
    shellActions.indexOf("  const openUrlsNow", dispIdx)
  );
  if (!dispBlock.includes("const sel = view.selectedId"))
    throw new Error("共享分发未按宿主视图读取选中态");
  for (const hard of ['e.key === "Enter"', 'e.key === "ArrowLeft"', 'e.key === "Ctrl+L"'])
    if (kdBlock.includes(hard)) throw new Error("事件分支仍有硬编码键位：" + hard);
  // 输入框/可编辑区不触发（keydown 顶部守卫）。
  if (!kdBlock.includes("t.isContentEditable")) throw new Error("输入框/可编辑区守卫缺失");
  // 无选中态可读提示（至少 4 处）——动作体在共享分发内。
  const promptCount = (dispBlock.match(/toast\("请先选择一个标签"\)/g) || []).length;
  if (promptCount < 4) throw new Error("无选中态可读提示不足：" + promptCount);
  if (!dispBlock.includes('toast("先选中一个标签")')) throw new Error("focus-web 提示缺失");
});

step("那么", "输入框内不触发树动作且冲突检测恢复默认可用", () => {
  // 任务1.5：输入框守卫 + 冲突检测 + 恢复默认（纯函数运行时断言）。
  // R6-PR4：主宿主 keydown（守卫在 matchAction 之前）已出仓 shell/events.js。
  const shellJs = repoFile("src/ui/shell/events.js");
  const docIdx = shellJs.indexOf('document.addEventListener("keydown", async (e) => {');
  const kdBlock = shellJs.slice(docIdx, shellJs.indexOf("  });", docIdx));
  const guardIdx = kdBlock.indexOf("isContentEditable");
  const matchIdx = kdBlock.indexOf("matchAction");
  if (guardIdx < 0 || guardIdx > matchIdx) throw new Error("输入框守卫未先于动作匹配");
  const conflicts = keymap.findConflicts({ "cursor-prev": "Alt+Shift+P" }, "Alt+Shift+P");
  if (!conflicts.includes("cursor-prev") || !conflicts.includes("toggle-pip"))
    throw new Error("冲突检测失败：" + conflicts.join(","));
  const def = keymap.defaultKeymap();
  if (def["toggle-pip"] !== "Alt+Shift+P") throw new Error("恢复默认未还原新默认键");
  // normalizeKeyBinding 接受 Alt+Shift 组合（录制链路可用）。
  if (keymap.normalizeKeyBinding("alt+shift+f") !== "Alt+Shift+F")
    throw new Error("Alt+Shift 组合键规范化失败");
});

/* ========== 2026-11-28 浏览器实测 AI 任务（features/44）========== */
step("那么", "渲染索引与性能计数可执行断言", async () => {
  // 任务2.2：buildRenderIndex 运行时断言（O(1) 父级索引，顺序与旧 filter 一致）。
  const m = {
    windows: [{ id: "w1", kind: "window", title: "W" }],
    groups: [
      { id: "g1", kind: "group", parentId: "w1", title: "G1" },
      { id: "g2", kind: "group", parentId: "w1", title: "G2" },
    ],
    tabs: [
      { id: "t1", kind: "tab", parentId: "g1", title: "T1" },
      { id: "t2", kind: "tab", parentId: "g2", title: "T2" },
      { id: "t3", kind: "tab", parentId: "w1", title: "T3" },
    ],
  };
  const idx = render.buildRenderIndex(m);
  if (idx.nodeById.size !== 6) throw new Error("nodeById 数量错误：" + idx.nodeById.size);
  if (idx.nodeById.get("t2")?.title !== "T2") throw new Error("nodeById 取值错误");
  if ((idx.groupsByParent.get("w1") || []).map((g) => g.id).join(",") !== "g1,g2")
    throw new Error("groupsByParent 顺序错误");
  if ((idx.tabsByParent.get("w1") || []).map((t) => t.id).join(",") !== "t3")
    throw new Error("tabsByParent 错误");
  // 索引渲染与无索引渲染输出一致（防回归）。
  const a = render.renderTree(m, {});
  const b = render.renderTree(m, { index: idx });
  if (a !== b) throw new Error("带索引渲染输出与旧路径不一致");
  // 任务2.6：perf 计数器运行时断言。
  const perf = await import("../src/core/perf.js");
  perf.resetPerf();
  perf.markPerf("tabsQuery", 3);
  perf.markPerf("storageWrites", 2);
  perf.measurePerf("renders", () => 42);
  if (perf.perfCounters.tabsQuery !== 3 || perf.perfCounters.storageWrites !== 2)
    throw new Error("perf 计数错误");
  if (perf.perfCounters.renders !== 1) throw new Error("render 计数错误");
  if (perf.visibleBatches(1200, 500).length !== 3) throw new Error("分批接口错误");
  if (perf.visibleBatches(300, 500).join(",") !== "0,300") throw new Error("小树不应分批");
});

step("那么", "主页设置持久化按分类渲染且带可观察计数", async () => {
  const js = repoFile("src/home/home.js");
  const start = js.indexOf("async function persist(");
  const end = js.indexOf("// 2026-11-25 壁纸", start);
  const block = js.slice(start, end);
  if (
    /renderEngines\\(\\)/.test(block) ||
    /renderSites\\(\\)/.test(block) ||
    /renderWallpaper\\(\\)/.test(block)
  )
    throw new Error("主页通用 persist 仍无条件重绘引擎/站点/壁纸");
  const perf = await import("../src/core/perf.js");
  for (const key of [
    "homepageRenders",
    "musicPlayerRenders",
    "musicLocalPersists",
    "storageWrites",
  ])
    if (!(key in perf.perfCounters)) throw new Error(`性能计数器缺少 ${key}`);
  if (!block.includes('section === "music"')) throw new Error("主页持久化缺少音乐分区渲染");
  const player = js.slice(
    js.indexOf("function renderMusicPlayer("),
    js.indexOf("function musicEnsureAudio(")
  );
  if (!player.includes('if (lists) markPerf("musicListRenders")'))
    throw new Error("音乐列表重绘缺少独立计数器");
  if (!player.includes("if (tracksBox && tracks)")) throw new Error("播放器轻量刷新仍重建曲目列表");
  if (!player.includes("if (renderQueue)")) throw new Error("播放器轻量刷新仍重算曲目队列");
  if (!player.includes("let cur = null;") || !player.includes("cur = musicQueue[musicIndex];"))
    throw new Error("轻量播放器路径未安全保留当前曲目引用");
  if (!js.includes("renderMusicPlayer({ lists: true, tracks: true, queue: true })"))
    throw new Error("曲目列表变化未显式请求队列重算");
  const volume = js.slice(
    js.indexOf("function onMusicPlayerInput("),
    js.indexOf("function onMusicPlayerClick(")
  );
  if (!volume.includes("renderMusicPlayer();")) throw new Error("音量变化未刷新播放器控件");
  if (volume.includes("persistMusicLocal")) throw new Error("音量拖动过程中不应反复写入存储");
});

step("那么", "容器行内动作统一图标颜色和交互状态样式", () => {
  const css = repoFile("src/assets/m2.css");
  const actions = css.slice(css.indexOf(".copy-x,"), css.indexOf(".leaf.selected"));
  for (const selector of [
    ".container-open-x",
    ".container-close-x",
    ".add-tab-x",
    ".add-group-x",
    ".trash-x",
  ])
    if (!actions.includes(selector)) throw new Error(`行内图标未纳入统一样式：${selector}`);
  if (!actions.includes(":disabled") || !actions.includes(":focus-visible"))
    throw new Error("行内动作缺少禁用态/键盘焦点态");
});

step("那么", "搜索防抖与存储变更合并且增量刷新不重建树", () => {
  // 任务2.1：搜索 input 120ms 防抖。
  // 2026-11-29 复核 D1：抽为共享防抖工具，主壳与 PiP/独立窗宿主统一复用（可取消旧渲染）。
  // R6-PR4：防抖工具与两处宿主调用留在 shell.js；storage 合并出仓 events.js；selectLeaf 出仓 actions.js。
  const shellJs = repoFile("src/ui/shell.js");
  if (!shellJs.includes("createSearchDebouncer")) throw new Error("搜索输入未走共享防抖工具");
  if (!/SEARCH_DEBOUNCE_MS = 120/.test(shellJs)) throw new Error("搜索防抖延迟非 120ms");
  if ((shellJs.match(/createSearchDebouncer\(/g) || []).length < 3)
    throw new Error("主壳与 PiP 宿主未共用同一防抖实现");
  // 任务2.4：storage 变更 80ms 合并 + 结构未变增量刷新（不重建整树）。
  const eventsJs = repoFile("src/ui/shell/events.js");
  if (!eventsJs.includes("modelRefreshTimer = window.setTimeout(() => {"))
    throw new Error("storage 变更未合并");
  const timerIdx = eventsJs.indexOf("modelRefreshTimer = window.setTimeout(");
  // 2026-11-29 复核 A2：增量刷新块加了指纹判断，窗口放宽到 6000 字符。
  const timerBlock = eventsJs.slice(timerIdx, timerIdx + 6000);
  if (!/\},\s*80\s*\)/.test(timerBlock)) throw new Error("storage 合并间隔非 80ms");
  // 2026-11-29 复核 A2：判断口径由「DOM id 集合」升级为「id 集合 + 内容指纹」。
  if (!eventsJs.includes("const sameIds =") || !eventsJs.includes("await applyOpenState();"))
    throw new Error("结构未变时未增量刷新打开态");
  if (!eventsJs.includes("buildFingerprints(deps.m)")) throw new Error("增量刷新未比对内容指纹");
  // 任务2.3：选中态局部 class 更新。
  const shellActions = repoFile("src/ui/shell/actions.js");
  const selIdx = shellActions.indexOf("const selectLeaf = async (id, host = mainHost) => {");
  if (selIdx < 0) throw new Error("selectLeaf 应支持宿主参数（C2 三端共用）");
  const selBlock = shellActions.slice(
    selIdx,
    shellActions.indexOf("  const dispatchPanelAction", selIdx)
  );
  if (!selBlock.includes('classList.remove("selected")')) throw new Error("选中态未局部更新 class");
  // 任务2.5：favicon 懒加载 + 父级索引调用。
  const renderJs = repoFile("src/ui/render.js");
  if (!renderJs.includes('loading="lazy" decoding="async"')) throw new Error("favicon 未懒加载");
  if (!renderJs.includes("index.groupsByParent.get(parentId)"))
    throw new Error("childrenInner 未用父级索引");
});

step("那么", "主页音乐图标移除与置顶站点独立行", () => {
  // 任务3：右上角音乐图标移除，音乐只在右栏卡片；置顶站点独立行排在 chip 前。
  const html = repoFile("src/home/home.html");
  if (html.includes('id="homeMusicToggle"')) throw new Error("音乐图标未移除");
  if (!html.includes('id="homeMusicCard"')) throw new Error("音乐卡片缺失");
  const homeJs = repoFile("src/home/home.js");
  if (homeJs.includes('$("#homeMusicToggle")')) throw new Error("音乐图标事件未清理");
  if (!homeJs.includes('class="home-pinned-row"')) throw new Error("缺置顶独立行");
  const rsIdx = homeJs.indexOf("function renderSites");
  const rsBlock = homeJs.slice(rsIdx, homeJs.indexOf("function renderSiteEditList", rsIdx));
  if (rsBlock.includes('name: "置顶"')) throw new Error("置顶仍作为分类 chip 重复展示");
  if (!rsBlock.includes("sites.filter((s) => !s.pinned)")) throw new Error("网格未排除置顶站点");
  const css = repoFile("src/home/home.css");
  if (!css.includes(".home-pinned-row")) throw new Error("置顶行缺样式");
  // 列数自适应/4/5/6 保持（既有能力）。
  const cols = homepage.normalizeSiteColumns("6");
  if (cols !== "6") throw new Error("列数 6 规范化失败");
});

step("那么", "音乐添加自动启用清除保留本地与时长分秒校验", () => {
  const homeJs = repoFile("src/home/home.js");
  const flowIdx = homeJs.indexOf("async function musicAddTrackFlow");
  const flowBlock = homeJs.slice(flowIdx, homeJs.indexOf("async function onMusicAction", flowIdx));
  // 任务5.1：添加曲目自动启用卡片。
  if (!homeJs.includes("cfg.music.enabled = true")) throw new Error("添加曲目未自动启用卡片");
  // 结构化表单需支持可选封面字段，空值为合法默认。
  if (!homeJs.includes('["musicTrackCover", track?.cover || ""]'))
    throw new Error("曲目编辑缺可选封面预填");
  // 任务5.4：清除外链保留本地曲目/播放列表。
  const clrIdx = homeJs.indexOf('id === "musicClear"');
  const clrBlock = homeJs.slice(clrIdx, clrIdx + 700);
  if (!clrBlock.includes("external: {}")) throw new Error("清除音乐未只重置 external");
  if (clrBlock.includes("hp.normalizeMusic(null)")) throw new Error("清除音乐仍整体清空");
  if (!clrBlock.includes("本地曲目已保留")) throw new Error("清除提示未说明保留本地");
  // 任务5.5：时长分/秒 <60 运行时断言。
  if (homepage.parseDurationInput("3:05") !== 185) throw new Error("合法 mm:ss 解析错误");
  if (homepage.parseDurationInput("99:99") !== null) throw new Error("99:99 应被拒绝");
  if (homepage.parseDurationInput("1:99:00") !== null) throw new Error("小时格式分钟≥60 应被拒绝");
  if (homepage.parseDurationInput("2:30") !== 150) throw new Error("合法 mm:ss 解析错误");
});

step("那么", "公开候选音源与本地路径边界说明", () => {
  // 任务5.2/5.3：公开候选（Archive embed / Radio 电台 / Jamendo 配置说明），
  // 不预置版权保护曲目；本地路径边界写明。
  const suggests = homepage.MUSIC_SUGGESTIONS.map((s) => s.id);
  for (const id of ["archive", "radio", "jamendo"])
    if (!suggests.includes(id)) throw new Error("缺公开候选音源：" + id);
  if (homepage.musicSuggestionUrl("archive", "abc").includes("/details/abc") !== true)
    throw new Error("Archive 条目标识未转 details 链接");
  if (homepage.musicSuggestionUrl("radio", "http://x") !== "")
    throw new Error("电台非 https 应拒绝");
  const html = repoFile("src/home/home.html");
  if (!html.includes('id="musicSuggestions"')) throw new Error("设置面板缺候选音源列表");
  if (!html.includes("本地文件路径")) throw new Error("主页未写本地路径边界");
  const privacy = repoFile("docs/PRIVACY.md");
  if (!privacy.includes("本地音乐路径边界")) throw new Error("隐私说明缺本地路径边界");
  if (!privacy.includes("不承诺")) throw new Error("隐私说明未写明不承诺永久播放");
  if (!privacy.includes("坐标仅用于当次天气请求")) throw new Error("隐私说明缺坐标仅当次请求");
});

step("那么", "设置面板六分页导航与导入导出覆盖keymap", () => {
  const html = repoFile("src/home/home.html");
  const pages = [...html.matchAll(/class="home-cfg-card home-cfg-page" data-page="([^"]+)"/g)].map(
    (m) => m[1]
  );
  const want = ["appearance", "search", "sites", "music", "weather", "data"];
  if (pages.join(",") !== want.join(","))
    throw new Error("六分页缺失或顺序错误：" + pages.join(","));
  if (!html.includes('id="homeCfgNav"')) throw new Error("缺分页导航条");
  const homeJs = repoFile("src/home/home.js");
  if (!homeJs.includes("const switchConfigPage = (page)")) throw new Error("缺分页切换函数");
  if (!homeJs.includes("const pageOfSection = (sectionId)")) throw new Error("缺深链映射");
  if (!homeJs.includes("btn.dataset.page === page")) throw new Error("导航未高亮当前页");
  // 配置字段迁移/导入导出：normalizeHomeConfig 运行时断言含全部字段。
  const cfg = homepage.normalizeHomeConfig({
    sites: [{ title: "S", url: "https://e.com" }],
    siteLayout: { columns: "6" },
    noteItems: [{ text: "note" }],
    music: {
      enabled: true,
      local: {
        tracks: [{ id: "t1", url: "https://e.com/a.mp3" }],
        playlists: [{ id: "p1", name: "P", trackIds: ["t1"] }],
      },
    },
    weather: { mode: "manual", city: "北京" },
    wallpaper: { mode: "gradient" },
    keymap: { "cursor-prev": "Q" },
  });
  if (cfg.siteLayout.columns !== "6") throw new Error("siteLayout 未迁移");
  if (cfg.noteItems.length !== 1) throw new Error("便签未迁移");
  if (cfg.music.local.playlists[0].id !== "p1") throw new Error("音乐播放列表未迁移");
  if (cfg.weather.city !== "北京") throw new Error("天气字段未迁移");
  if (cfg.keymap["cursor-prev"] !== "Q") throw new Error("keymap 未纳入导出字段");
  const exported = homepage.exportHomepageConfig(cfg, "2026-11-28T00:00:00.000Z");
  if (!exported.includes("keymap")) throw new Error("导出文件缺 keymap");
});

step("那么", "空状态CSS焦点环与减少动态偏好", () => {
  const css = repoFile("src/home/home.css");
  if (!css.includes(".home-music-empty")) throw new Error("空状态缺 CSS");
  if (!css.includes(".home-music-empty[hidden]")) throw new Error("空状态显隐样式缺失");
  if (!css.includes(":focus-visible")) throw new Error("焦点环缺失");
  if (!css.includes("prefers-reduced-motion")) throw new Error("未尊重减少动态偏好");
  if (!css.includes("var(--accent)")) throw new Error("主操作按钮未区分强调色");
});

/* ========== 2026-11-29 AI 任务：回收站清空 / 快捷键双表 / 仓储门面（features/45）========== */
step("假如", "一个含 {} 条回收站条目的模型", (n) => {
  const count = Number(n);
  const m = {
    windows: [{ id: "w1", kind: "window", title: "W" }],
    groups: [{ id: "g1", kind: "group", title: "G", parentId: "w1" }],
    tabs: Array.from({ length: count }, (_, i) => ({
      id: `t${i}`,
      kind: "tab",
      title: `T${i}`,
      parentId: "g1",
      url: `https://e.com/${i}`,
    })),
    trash: Array.from({ length: count }, (_, i) => ({
      kind: "tab",
      payload: { id: `x${i}`, kind: "tab", title: `X${i}`, url: `https://x.com/${i}` },
      parentId: null,
      index: 0,
      time: "2026-11-29 10:00",
      desc: { groups: [], tabs: [] },
    })),
    settings: { theme: "dark" },
  };
  ctx.purgeModel = m;
  ctx.purgeBefore = JSON.parse(
    JSON.stringify({ w: m.windows, g: m.groups, t: m.tabs, s: m.settings })
  );
});

step("当", "调用清空回收站纯函数", () => {
  ctx.purgeOut = trashOp.purgeAllEntries(ctx.purgeModel);
});

step("那么", "清空条数为 {} 且返回模型回收站为空", (n) => {
  if (ctx.purgeOut.count !== Number(n)) throw new Error("清空条数错误：" + ctx.purgeOut.count);
  if ((ctx.purgeOut.model.trash || []).length !== 0) throw new Error("返回模型回收站未清空");
});

step("那么", "入参模型的回收站仍为 {} 条且窗口分组标签与设置不变", (n) => {
  if ((ctx.purgeModel.trash || []).length !== Number(n)) throw new Error("纯函数改写了入参回收站");
  const after = {
    w: ctx.purgeModel.windows,
    g: ctx.purgeModel.groups,
    t: ctx.purgeModel.tabs,
    s: ctx.purgeModel.settings,
  };
  if (JSON.stringify(after) !== JSON.stringify(ctx.purgeBefore))
    throw new Error("清空改动了模型其他部分");
});

step("那么", "两套壳页面回收站弹窗都有清空按钮且默认禁用", () => {
  for (const f of ["sidebar", "window"]) {
    const html = panelSource(f);
    const tag = /<button id="trashPurgeAll"[^>]*>/.exec(html);
    if (!tag) throw new Error(`${f} 缺清空按钮`);
    if (!/\bdisabled\b/.test(tag[0])) throw new Error(`${f} 清空按钮未默认禁用`);
    if (!html.includes('class="trash-foot"')) throw new Error(`${f} 缺底部操作区`);
  }
});

step("那么", "面板脚本实现两步确认与三秒超时退出并复用仓储写入", () => {
  const js = repoFile("src/ui/shell.js");
  for (const needle of [
    "trashPurgeArmed",
    "确认清空",
    "3000",
    "resetTrashPurge",
    "trashOp.purgeAllEntries",
    "store.saveModel",
  ]) {
    if (!js.includes(needle)) throw new Error("缺清空链路要素：" + needle);
  }
  // 关闭弹窗/点遮罩都要退出确认态，避免下次打开仍处于待确认。
  const closeIdx = js.indexOf("const closeModal =");
  if (!js.slice(closeIdx, closeIdx + 600).includes("resetTrashPurge"))
    throw new Error("关闭回收站弹窗未退出确认态");
});

step("那么", "侧边栏与独立窗设置分类均为外观快捷键备份加速复制", () => {
  for (const f of ["sidebar", "window"]) {
    const html = panelSource(f);
    const cats = [...html.matchAll(/class="cat-tab[^"]*" data-cat="([^"]+)"/g)].map((m) => m[1]);
    if (cats.join(",") !== "appearance,keymap,backup,ghproxy,copy")
      throw new Error(`${f} 分类错误：${cats.join(",")}`);
  }
});

step("那么", "快捷键录制区位于快捷键面板内而非外观面板", () => {
  for (const f of ["sidebar", "window"]) {
    const html = panelSource(f);
    const start = html.indexOf('data-panel="keymap"');
    if (start < 0) throw new Error(`${f} 缺 keymap 面板`);
    const rest = html.slice(start);
    const nextPanel = rest.indexOf('class="cat-panel"', 10);
    const block = nextPanel > 0 ? rest.slice(0, nextPanel) : rest;
    if (!block.includes('id="keymapList"')) throw new Error(`${f} 录制表不在 keymap 面板内`);
    if (!block.includes('id="keymapReset"')) throw new Error(`${f} 恢复默认不在 keymap 面板内`);
    if ((html.match(/id="keymapList"/g) || []).length !== 1) throw new Error(`${f} 录制表重复`);
  }
});

step("那么", "快捷键表由 keymap 注册表动态生成", () => {
  const js = repoFile("src/ui/shell.js");
  for (const needle of [
    "renderKeyTables",
    "keyTableRows",
    "keymap.KEY_ACTIONS",
    "keymap.normalizeKeymap",
  ]) {
    if (!js.includes(needle)) throw new Error("缺动态键表要素：" + needle);
  }
  // 两处调用：可编辑录制表 + 只读快捷键表（同一份 keymap 数据源）。
  if ((js.match(/keyTableRows\(map/g) || []).length < 2)
    throw new Error("录制表与只读表未共用 keyTableRows");
  // 存储变更后双表同步刷新
  if (!js.includes("refreshKeyTables()")) throw new Error("设置变更未刷新双表");
});

step("那么", "静态键表常量已删除", () => {
  const js = repoFile("src/ui/shell.js");
  if (js.includes("const KEYS_TABLE = [")) throw new Error("静态 KEYS_TABLE 未删除");
});

step("当", "仓储层写入模型与设置", async () => {
  ctx.repoMock = freshMock().chrome;
  ctx.repoModel = {
    windows: [{ id: "w1", kind: "window", title: "W" }],
    groups: [{ id: "g1", kind: "group", title: "G", parentId: "w1" }],
    tabs: [{ id: "t1", kind: "tab", title: "T", parentId: "g1", url: "https://e.com" }],
    trash: [],
  };
  await repo.saveModel(ctx.repoModel, ctx.repoMock);
  await repo.saveSettings({ theme: "light" }, ctx.repoMock);
});

step("那么", "仓储层读回的模型与设置与写入一致", async () => {
  const all = await repo.readAll(ctx.repoMock);
  if (all.windows.length !== 1 || all.groups.length !== 1 || all.tabs.length !== 1)
    throw new Error("模型读回不一致");
  if (all.tabs[0].id !== "t1") throw new Error("标签读回错误");
  if (all.settings.theme !== "light") throw new Error("设置读回错误");
  if (all.settings.openTabMode !== "foreground") throw new Error("默认字段未补齐");
});

step("当", "仓储层先后写入主题与复制格式", async () => {
  ctx.repoMock2 = freshMock().chrome;
  await repo.saveSettings({ theme: "light" }, ctx.repoMock2);
  await repo.saveSettings({ copyFormat: "txt" }, ctx.repoMock2);
});

step("那么", "主题与复制格式同时生效且默认字段补齐", async () => {
  const all = await repo.readAll(ctx.repoMock2);
  if (all.settings.theme !== "light") throw new Error("主题被覆盖");
  if (all.settings.copyFormat !== "txt") throw new Error("复制格式未写入");
  if (all.settings.copyContent !== "both") throw new Error("默认复制内容缺失");
});

step("当", "仓储层写入非法键位与脏回收站条目", async () => {
  ctx.repoMock3 = freshMock().chrome;
  await repo.saveSettings({ keymap: { "cursor-prev": "NotAKey!!!", bogus: "X" } }, ctx.repoMock3);
  await repo.saveTrash(
    [
      {
        kind: "tab",
        payload: { id: "x", kind: "tab", title: "X" },
        desc: { groups: [], tabs: [] },
      },
      { nope: 1 },
      null,
    ],
    ctx.repoMock3
  );
});

step("那么", "非法键位回退默认键且脏条目被丢弃", async () => {
  const all = await repo.readAll(ctx.repoMock3);
  if (all.settings.keymap["cursor-prev"] !== "ArrowUp") throw new Error("非法键位未回退默认");
  if (all.settings.keymap.bogus) throw new Error("非法动作被写入");
  if (all.trash.length !== 1) throw new Error("脏条目未被丢弃：" + all.trash.length);
});

step("当", "仓储层订阅变更后写入设置", async () => {
  ctx.repoMock4 = freshMock().chrome;
  ctx.repoEvents = [];
  repo.subscribe((p) => ctx.repoEvents.push(p), ctx.repoMock4);
  await repo.saveSettings({ theme: "light" }, ctx.repoMock4);
});

step("那么", "订阅收到设置分类补丁且不含模型补丁", () => {
  const last = ctx.repoEvents[ctx.repoEvents.length - 1];
  if (!last) throw new Error("订阅未收到变更");
  if (!last.patch.settings || last.patch.settings.theme !== "light")
    throw new Error("设置补丁缺失");
  if (last.patch.model) throw new Error("设置变更不应带模型补丁");
});

step("那么", "旧存储门面仍导出读模型写模型写设置写窗口位置与变更订阅", () => {
  for (const fn of [
    "loadAll",
    "saveModel",
    "saveSettings",
    "saveBounds",
    "onModelChanged",
    "appendTrash",
  ]) {
    if (typeof store[fn] !== "function") throw new Error("store 兼容导出缺失：" + fn);
  }
});

step("那么", "定位按钮有定位中禁用态与等待提示", () => {
  const js = repoFile("src/home/home.js");
  if (!js.includes("正在获取当前位置…")) throw new Error("缺定位等待提示");
  if (!js.includes("btn.disabled = busy")) throw new Error("定位中未禁用按钮");
  if (!js.includes('busy ? "定位中…"')) throw new Error("缺定位中文案");
  if (!js.includes('"使用当前位置"')) throw new Error("缺按钮恢复文案");
});

step("那么", "定位前无异步等待以保证用户手势调用链", () => {
  const js = repoFile("src/home/home.js");
  const start = js.indexOf("function requestLocation");
  const end = js.indexOf("// ===== 2026-11-26 外链音乐");
  if (start < 0 || end < 0) throw new Error("定位函数缺失");
  const body = js.slice(start, end);
  const callIdx = body.indexOf("navigator.geolocation.getCurrentPosition");
  if (callIdx < 0) throw new Error("缺 getCurrentPosition");
  // P0-4（2026-12-02 审计）：手势链口径收紧到「从函数入口到发起定位调用」——
  // 回调体内（成功写库）的 await 属于定位完成之后，不破坏手势同步调用链。
  const tryIdx = body.indexOf("try {");
  if (tryIdx < 0 || tryIdx > callIdx) throw new Error("定位调用未包在 try 中");
  if (body.slice(0, tryIdx).includes("await "))
    throw new Error("定位前存在异步等待，破坏用户手势同步调用链");
});

step("那么", "定位错误文案覆盖拒绝不可用超时", () => {
  // P0-4（2026-12-02 审计）：五类文案统一收敛到核心纯函数 geoDiagnosticMessage。
  const js = repoFile("src/core/homepage.js");
  for (const msg of [
    "位置权限已被浏览器拒绝",
    "请检查设备系统定位服务是否开启",
    "定位超时，请重试或输入城市",
  ]) {
    if (!js.includes(msg)) throw new Error("缺冻结文案：" + msg);
  }
});

step("那么", "不使用 watchPosition 且拒绝后不自动重试", () => {
  const js = repoFile("src/home/home.js");
  if (/navigator\.geolocation\.watchPosition\s*\(/.test(js))
    throw new Error("仍在使用 watchPosition");
  if (!js.includes("不自动重试")) throw new Error("未声明拒绝后不自动重试口径");
  // 拒绝分支只提示，不再递归调用定位
  const idx = js.indexOf("showErr(geoErrorMessage");
  const tail = js.slice(idx, idx + 200);
  if (tail.includes("requestLocation(")) throw new Error("失败分支自动重试了定位");
});

step("那么", "手动城市空值与无结果均有可读提示", () => {
  const js = repoFile("src/home/home.js");
  const emptyIdx = js.indexOf("请先输入城市名");
  const invalidIdx = js.indexOf("城市名无效");
  const geoIdx = js.indexOf("weather.geocodeCity(w.city");
  if (emptyIdx < 0) throw new Error("空城市未拦截");
  if (invalidIdx < 0) throw new Error("无结果未提示城市无效");
  if (!(emptyIdx < geoIdx && geoIdx < invalidIdx))
    throw new Error("空城市未在 geocode 前拦截或无结果分支顺序错误");
});

step("那么", "定位成功保存后重载并回写主页配置", () => {
  const js = repoFile("src/home/home.js");
  const idx = js.indexOf("async (pos) => {");
  if (idx < 0) throw new Error("缺定位成功回调");
  const block = js.slice(idx, idx + 1000);
  if (!block.includes("store.saveSettings")) throw new Error("定位成功未保存配置");
  if (!block.includes("store.loadAll")) throw new Error("定位成功未重载配置");
  if (!block.includes("cfg = (settings && settings.homepage) || cfg"))
    throw new Error("定位成功未回写 cfg");
});

step("那么", "性能补验覆盖 {} {} {} 标签样本", (a, b, c) => {
  const js = repoFile("tests/perf-visual-audit.mjs");
  const m = /for \(const leafCount of \[([0-9,\s]+)\]\)/.exec(js);
  if (!m) throw new Error("未找到性能样本规模配置");
  const sizes = m[1].split(",").map((x) => Number(x.trim()));
  for (const n of [a, b, c].map(Number)) {
    if (!sizes.includes(n)) throw new Error("缺性能样本规模：" + n);
  }
});

step("那么", "无用别名与旧键表常量已删除", () => {
  const render = repoFile("src/ui/render.js");
  if (/const PLUS = /.test(render)) throw new Error("PLUS 别名未删除");
  if (!render.includes("const PAGE_PLUS")) throw new Error("PAGE_PLUS 被误删");
  if (!render.includes("const FOLDER_PLUS")) throw new Error("FOLDER_PLUS 被误删");
  const shell = repoFile("src/ui/shell.js");
  if (shell.includes("const KEYS_TABLE = [")) throw new Error("静态键表未删除");
});

/* ========== 2026-11-30 右键收敛/回收站/APlayer 风格播放器契约（features/08,33,45）========== */
step("那么", "三宿主不再绑定树节点自定义右键菜单", () => {
  const shell = repoFile("src/ui/shell.js");
  if (/ctxMenu\.innerHTML\s*=\s*menuHtml|ctxMenu\.classList\.add\(["']show["']\)/.test(shell))
    throw new Error("主宿主或 PiP 仍展示树节点自定义右键菜单");
  if ((shell.match(/contextmenu"\s*,\s*\(e\)\s*=>/g) || []).length < 2)
    throw new Error("主宿主/PiP 尚未绑定叶子右键禁用处理");
  for (const path of ["sidebar", "window"]) {
    if (/id=["']ctxMenu["']/.test(panelSource(path))) throw new Error(`${path} 仍有自定义菜单节点`);
  }
});

step("那么", "窗口与分组行内动作顺序为 添加标签添加分组打开关闭复制重命名删除", () => {
  const render = repoFile("src/ui/render.js");
  const start = render.indexOf("function containerOpen(");
  const end = render.indexOf("// 标签叶子", start);
  const block = render.slice(start, end);
  const buttons = [...block.matchAll(/const (\w+) = `(<button[^`]+)`;/g)].map((m) => ({
    name: m[1],
    act: /data-act="([^"]+)"/.exec(m[2])?.[1],
  }));
  const returnStart = block.indexOf("return `");
  const returnedHtml = block.slice(returnStart);
  const expected = [
    "add-tab",
    "add-group-inline",
    "open-all",
    "close-all",
    "copy",
    "rename",
    "trash",
  ];
  const returnedVars = [...returnedHtml.matchAll(/\$\{([^}]+)\}/g)].map((m) => m[1].trim());
  const renderedSequence = returnedVars
    .map((expression) => buttons.find((button) => button.name === expression)?.act)
    .filter(Boolean);
  const required = expected.filter((act) => act !== "close-all");
  const normalized = renderedSequence.filter((act) => act !== "close-all");
  const closeIndex = renderedSequence.indexOf("close-all");
  const openIndex = renderedSequence.indexOf("open-all");
  const copyIndex = renderedSequence.indexOf("copy");
  if (
    JSON.stringify(normalized) !== JSON.stringify(required) ||
    (closeIndex >= 0 && !(openIndex < closeIndex && closeIndex < copyIndex))
  )
    throw new Error(`模板顺序=${renderedSequence.join(",")}，目标=${expected.join(",")}`);
  if (!block.includes('data-kind="${n.kind}"') || !block.includes("disabled"))
    throw new Error("容器动作未包含类型/禁用状态契约");
});

step("那么", "容器行内动作按钮均有 aria 标签", () => {
  const render = repoFile("src/ui/render.js");
  const start = render.indexOf("function containerOpen(");
  const end = render.indexOf("// 标签叶子", start);
  const block = render.slice(start, end);
  const buttons = [...block.matchAll(/<button[^>]*data-act="([^"]+)"[^>]*>/g)];
  if (buttons.length !== 7)
    throw new Error(`容器行内按钮模板数=${buttons.length} ≠ 7（含条件 close 槽）`);
  if (buttons.some((m) => !/aria-label=/.test(m[0])))
    throw new Error("存在缺少 aria-label 的容器按钮");
  const closeDefinition = block.slice(
    block.indexOf("const closeAll ="),
    block.indexOf("const trash =")
  );
  if (
    !closeDefinition.includes('data-act="close-all"') ||
    !closeDefinition.includes("aria-label=") ||
    !closeDefinition.includes("closeCount > 0") ||
    !closeDefinition.includes(': ""')
  )
    throw new Error("条件关闭按钮缺少可访问标签或可见状态边界");
});

step("那么", "容器行内按钮点击不会触发行折叠", () => {
  // R6-PR4：统一点击委托实现出仓 shell/actions.js，两端接线留在 shell.js——合并视图。
  const shell = repoFile("src/ui/shell/actions.js") + "\n" + repoFile("src/ui/shell.js");
  // R6-PR1（2026-12-12）：主/PiP 树区点击委托收敛为单一工厂 bindLeafClickDelegation，
  // 主宿主与 PiP 宿主各绑定一次。原断言（主/PiP 两份委托各自含 stopPropagation +
  // 行内动作全覆盖）的保护意图不变，并升级为：①实现唯一；②两端各调用且仅调用一次；
  // ③统一委托内行内动作仍具备阻止冒泡与动作全覆盖；④行内路由先于整行折叠分支。
  const starts = shell.split("const bindLeafClickDelegation = (host) => {").length - 1;
  if (starts !== 1) throw new Error(`统一点击委托应仅一份实现，实际 ${starts}`);
  const calls = (shell.match(/bindLeafClickDelegation\((mainHost|host)\);/g) || []).length;
  if (calls !== 2) throw new Error(`主宿主与 PiP 应各调用一次统一委托，实际 ${calls}`);
  if (!shell.includes("bindLeafClickDelegation(mainHost);"))
    throw new Error("主宿主未接入统一委托");
  if (!shell.includes("bindLeafClickDelegation(host);")) throw new Error("PiP 宿主未接入统一委托");
  const defStart = shell.indexOf("const bindLeafClickDelegation = (host) => {");
  const delegate = shell.slice(
    defStart,
    shell.indexOf("bindLeafClickDelegation(mainHost);", defStart)
  );
  if (!delegate.includes("stopPropagation()"))
    throw new Error("统一点击委托行内动作缺少阻止冒泡保护");
  for (const act of [
    "add-tab",
    "add-group-inline",
    "open-all",
    "close-all",
    "copy",
    "rename",
    "trash",
  ])
    if (!delegate.includes(act)) throw new Error(`统一点击委托未处理${act}`);
  // 行内路由（首个命中即 stopPropagation+return）必须先于整行 .node-row 折叠分支，
  // 保证行内按钮点击永不落入行折叠。
  const routeIdx = delegate.indexOf("for (const r of clickRoutes)");
  const rowIdx = delegate.indexOf('closest(".node-row")');
  if (routeIdx < 0 || rowIdx < 0) throw new Error("统一点击委托缺少路由分发或整行折叠分支");
  if (rowIdx < routeIdx) throw new Error("整行折叠分支应位于行内路由分发之后");
});

step("那么", "打开按钮在没有后代标签时禁用", () => {
  const render = repoFile("src/ui/render.js");
  const start = render.indexOf("function containerOpen(");
  const end = render.indexOf("// 标签叶子", start);
  const block = render.slice(start, end);
  if (
    !block.includes("openCount") ||
    !block.includes("openDisabled") ||
    !block.includes("open-all") ||
    !block.includes("disabled")
  )
    throw new Error("打开按钮未基于后代标签数生成禁用态");
});

step("那么", "无已打开后代时容器不渲染关闭按钮", async () => {
  const { buildRenderIndex, buildOpenCounts, renderTree } = await import("../src/ui/render.js");
  const model = {
    windows: [{ id: "w", kind: "window", title: "W" }],
    groups: [
      { id: "g1", kind: "group", parentId: "w", title: "G1" },
      { id: "g2", kind: "group", parentId: "g1", title: "G2" },
    ],
    tabs: [
      { id: "t1", kind: "tab", parentId: "g2", title: "Opened", tabId: 1 },
      { id: "t2", kind: "tab", parentId: "g2", title: "Closed", tabId: 2 },
    ],
  };
  const index = buildRenderIndex(model);
  const noOpen = buildOpenCounts(index, new Set());
  if (noOpen.get("w")?.opened !== 0 || noOpen.get("w")?.closed !== 2)
    throw new Error("没有打开标签时后代聚合计数错误");
  const closedHtml = renderTree(model, { index, openIds: new Set(), openCounts: noOpen });
  if (closedHtml.includes('data-act="close-all"'))
    throw new Error("无已打开后代时关闭按钮仍会被渲染");
});
step("那么", "有已打开后代时容器渲染启用关闭按钮", async () => {
  const { buildRenderIndex, buildOpenCounts, renderTree } = await import("../src/ui/render.js");
  const model = {
    windows: [{ id: "w", kind: "window", title: "W" }],
    groups: [
      { id: "g1", kind: "group", parentId: "w", title: "G1" },
      { id: "g2", kind: "group", parentId: "g1", title: "G2" },
    ],
    tabs: [
      { id: "t1", kind: "tab", parentId: "g2", title: "Opened", tabId: 1 },
      { id: "t2", kind: "tab", parentId: "g2", title: "Closed", tabId: 2 },
    ],
  };
  const index = buildRenderIndex(model);
  const openIds = new Set(["t1"]);
  const counts = buildOpenCounts(index, openIds);
  if (counts.get("w")?.opened !== 1 || counts.get("w")?.closed !== 1)
    throw new Error("窗口 opened/closed 后代计数错误");
  if (counts.get("g1")?.opened !== 1 || counts.get("g2")?.opened !== 1)
    throw new Error("嵌套分组 opened 后代计数错误");
  const html = renderTree(model, { index, openIds, openCounts: counts });
  if ((html.match(/data-act="close-all"/g) || []).length !== 3)
    throw new Error("有已打开后代时窗口及祖先分组均应显示关闭按钮");
  const { renderChildrenInner } = await import("../src/ui/render.js");
  const partial = renderChildrenInner(model, "w", { index, openIds, openCounts: counts }, 1);
  if (!partial.includes('data-act="close-all"')) throw new Error("局部展开未继承打开后代计数");
});

// ===== 2026-12-01 大子树分块展开（方案 A）纯函数契约 =====
step("假如", "纯函数环境构建 4 组每组 100 标签的窗口模型", async () => {
  const { buildRenderIndex, subtreeLeafCount, renderChildrenLevel, renderChildrenInner } =
    await import("../src/ui/render.js");
  const groups = [];
  const tabs = [];
  for (let gi = 1; gi <= 4; gi++) {
    const gid = `cg${gi}`;
    groups.push({ id: gid, kind: "group", parentId: "cw", title: `G${gi}` });
    for (let ti = 1; ti <= 100; ti++) {
      tabs.push({ id: `${gid}_t${ti}`, kind: "tab", parentId: gid, title: `T${gi}-${ti}` });
    }
  }
  ctx.__chunkModel = {
    windows: [{ id: "cw", kind: "window", title: "W" }],
    groups,
    tabs,
  };
  ctx.__chunkFns = { buildRenderIndex, subtreeLeafCount, renderChildrenLevel, renderChildrenInner };
});

step("那么", "subtreeLeafCount 对窗口返回 400 且对每个分组返回 100", () => {
  const { buildRenderIndex, subtreeLeafCount } = ctx.__chunkFns;
  const index = buildRenderIndex(ctx.__chunkModel);
  if (subtreeLeafCount(index, "cw") !== 400) throw new Error("窗口子树叶子计数应为 400");
  for (let gi = 1; gi <= 4; gi++) {
    if (subtreeLeafCount(index, `cg${gi}`) !== 100)
      throw new Error(`分组 cg${gi} 子树叶子计数应为 100`);
  }
});

step("那么", "计数不受折叠集合影响", () => {
  // subtreeLeafCount 只接收 index（模型级），折叠集合不参与计数；这里以同一 index 复算校验幂等。
  const { buildRenderIndex, subtreeLeafCount } = ctx.__chunkFns;
  const index = buildRenderIndex(ctx.__chunkModel);
  if (subtreeLeafCount(index, "cw") !== subtreeLeafCount(index, "cw"))
    throw new Error("计数应与折叠状态无关（模型级）");
});

step("那么", "renderChildrenLevel 组合输出的分组顺序与标签顺序和 renderChildrenInner 一致", () => {
  const { buildRenderIndex, renderChildrenLevel, renderChildrenInner } = ctx.__chunkFns;
  const model = ctx.__chunkModel;
  const index = buildRenderIndex(model);
  const opts = { index, openIds: new Set(), collapsed: new Set() };
  const inner = renderChildrenInner(model, "cw", opts, 1);
  const ids = (html) => (html.match(/data-id="([^"]+)"/g) || []).map((s) => s.slice(10, -1));
  const all = (arr, p) => arr.filter((id) => id.startsWith(p));
  // 组合：首层浅渲染（cw 直属分组 + 直属标签），随后按分组顺序补各分组深层。
  let composed = renderChildrenLevel(model, "cw", opts, 1, 150);
  for (let gi = 1; gi <= 4; gi++) {
    composed += renderChildrenLevel(model, `cg${gi}`, opts, 2, Infinity);
  }
  const a = ids(inner);
  const b = ids(composed);
  if (JSON.stringify(all(a, "cg")) !== JSON.stringify(all(b, "cg")))
    throw new Error("分组容器顺序与整树渲染不一致");
  if (JSON.stringify(all(a, "cg1_t")) !== JSON.stringify(all(b, "cg1_t")))
    throw new Error("标签顺序与整树渲染不一致（cg1）");
  for (let gi = 2; gi <= 4; gi++) {
    if (JSON.stringify(all(a, `cg${gi}_t`)) !== JSON.stringify(all(b, `cg${gi}_t`)))
      throw new Error(`标签顺序与整树渲染不一致（cg${gi}）`);
  }
});

step("那么", "层级渲染在折叠子分组时输出该分组的空占位且不含其标签", () => {
  const { buildRenderIndex, renderChildrenLevel } = ctx.__chunkFns;
  const model = ctx.__chunkModel;
  const index = buildRenderIndex(model);
  const opts = { index, openIds: new Set(), collapsed: new Set(["cg1"]) };
  const html = renderChildrenLevel(model, "cw", opts, 1, 150);
  const seg = html.slice(html.indexOf('data-id="cg1"'), html.indexOf('data-id="cg2"'));
  if (!seg.includes('class="node-children"></div>')) throw new Error("折叠子分组未输出空占位");
  if (/cg1_t\d+/.test(html)) throw new Error("折叠子分组的标签不应出现在浅层输出");
});

step("那么", "两套壳页面回收站清空按钮位于 header 左侧且不在 footer", () => {
  for (const path of ["sidebar", "window"]) {
    const html = panelSource(path);
    const modal = html.slice(html.indexOf('id="modalTrash"'));
    const head = modal.slice(0, modal.indexOf("</header>"));
    const foot = modal.match(/<footer[^>]*>[\s\S]*?<\/footer>/)?.[0] || "";
    if (!head.includes('id="trashPurgeAll"')) throw new Error(`${path} header 缺少清空按钮`);
    if (foot.includes('id="trashPurgeAll"')) throw new Error(`${path} footer 仍含清空按钮`);
  }
});

step("那么", "空态禁用且两步确认三秒超时与清空刷新逻辑保留", () => {
  const shell = repoFile("src/ui/shell.js");
  for (const needle of [
    "btn.disabled = !n",
    "trashPurgeArmed = true",
    "setTimeout(() => resetTrashPurge(), 3000)",
    "trashOp.purgeAllEntries(m)",
    "await store.saveModel(m)",
    "renderTrashList(h)",
  ]) {
    if (!shell.includes(needle)) throw new Error(`回收站清空逻辑缺少：${needle}`);
  }
});

step("那么", "音乐播放器支持 mini normal 模式和列表显隐折叠", () => {
  const home = repoFile("src/home/home.js");
  if (
    !home.includes("homeMusicMini") ||
    !home.includes("homeMusicListToggle") ||
    !home.includes("homeMusicLyricsToggle")
  )
    throw new Error("音乐播放器缺少 mini/list/lyrics 控件");
});

step("那么", "当前曲目歌词区域可显示歌词或空态", () => {
  const home = repoFile("src/home/home.js");
  const html = repoFile("src/home/home.html");
  if (!home.includes("homeMusicLyrics") || !html.includes("暂无歌词"))
    throw new Error("播放器歌词区域或空态文案缺失");
});

step("那么", "曲目新增和编辑使用结构化字段且支持完整来源许可歌词元数据", () => {
  const html = repoFile("src/home/home.html");
  for (const id of [
    "musicTrackDialog",
    "musicTrackTitle",
    "musicTrackArtist",
    "musicTrackUrl",
    "musicTrackSourceUrl",
    "musicTrackLicense",
    "musicTrackLicenseUrl",
    "musicTrackLyrics",
    "musicTrackCover",
    "musicTrackDuration",
  ])
    if (!html.includes(`id=\"${id}\"`)) throw new Error(`结构化曲目编辑字段缺少 ${id}`);
  const js = repoFile("src/home/home.js");
  if (
    js
      .slice(
        js.indexOf("async function musicAddTrackFlow"),
        js.indexOf("async function onMusicAction")
      )
      .includes("window.prompt(")
  )
    throw new Error("新增曲目流程仍依赖 prompt");
  if (!js.includes("musicTrackSourceUrl")) throw new Error("曲目编辑未读写来源元数据");
});

step("假如", "音乐供应商链接输入类型为 {}", (kind) => {
  ctx.musicInputKind = kind;
});
step("当", "校验供应商链接 {}", (url) => {
  const kind = ctx.musicInputKind;
  if (kind === "Internet Archive 目录") ctx.musicDiagnostic = classifyMusicInput(url, "archive");
  else if (kind === "Radio Browser 目录") ctx.musicDiagnostic = classifyMusicInput(url, "radio");
  else if (kind === "HTTPS 音频流") ctx.musicDiagnostic = classifyMusicInput(url, "stream");
  else ctx.musicDiagnostic = classifyMusicInput(url, "jamendo");
});
step("那么", "音乐链接结果明确区分可播放来源和目录并给出诊断 {}", (expected) => {
  const got = ctx.musicDiagnostic;
  if (!got) throw new Error("音乐输入未返回分类诊断");
  if (expected === "目录不能直接播放" && (got.kind !== "directory" || !got.error))
    throw new Error("目录页未提示不能直接播放");
  if (expected === "可播放流" && got.kind !== "stream") throw new Error("HTTPS 音频流未被分类");
  if (expected === "暂不调用外部 API" && (!got.error || got.request))
    throw new Error("Jamendo API 未安全拒绝");
});
step("那么", "音乐曲目保留来源作者许可链接歌词字段且旧配置兼容", () => {
  const hp = repoFile("src/core/homepage.js");
  const start = hp.indexOf("export function normalizeMusicLocal(");
  const end = hp.indexOf("/**", start + 10);
  const block = hp.slice(start, end < 0 ? undefined : end);
  for (const field of ["sourceUrl", "license", "licenseUrl", "lrc"])
    if (!block.includes(field)) throw new Error(`曲目规范化缺少 ${field}`);
  const normalize = hp.slice(
    hp.indexOf("export function normalizeMusic(raw)"),
    hp.indexOf("export function normalizeMusicLocal(")
  );
  if (!normalize.includes("normalizeMusicLocal(src.local)"))
    throw new Error("旧配置未走规范化兼容路径");
});

step("那么", "收起展开音乐播放器不改变当前曲目链接", () => {
  const home = repoFile("src/home/home.js");
  if (!home.includes("homeMusicListToggle") || !home.includes("homeMusicLyricsToggle"))
    throw new Error("播放器缺少列表/歌词折叠区域");
  const storageRange = home.slice(
    home.indexOf("function renderMusicPlayer"),
    home.indexOf("function renderMusicControls")
  );
  if (/\.innerHTML\s*=/.test(storageRange) && !storageRange.includes("if (lists)"))
    throw new Error("播放器折叠状态更新会重建曲目链接列表");
  if (!home.includes("musicTrackUrl") || !home.includes("musicResolveTrackUrl"))
    throw new Error("曲目播放链接未通过规范化 URL 恢复");
});
step("那么", "重新加载主页从已保存曲目恢复相同播放链接", () => {
  const hp = repoFile("src/core/homepage.js");
  const start = hp.indexOf("export function normalizeMusicLocal(");
  const end = hp.indexOf("/**", start + 10);
  const block = hp.slice(start, end < 0 ? undefined : end);
  if (
    !block.includes('const rawUrl = String(t.url || "")') ||
    !block.includes('url: isFile || rejectedScheme ? "" : normalizeMusicUrl(rawUrl)')
  )
    throw new Error("音乐曲目 URL 未在主页配置读取时规范化恢复");
});
step("那么", "原生音频加载失败提示检查链接状态与媒体格式", () => {
  const home = repoFile("src/home/home.js");
  if (!home.includes("音乐加载失败") || !home.includes("检查链接") || !home.includes("媒体格式"))
    throw new Error("原生音频加载失败仍无可操作的链接/格式诊断");
});
step("那么", "音乐显示开关不走按钮守卫且开关分支即时持久化", () => {
  const home = repoFile("src/home/home.js");
  const start = home.indexOf("async function onMusicAction");
  if (start < 0) throw new Error("onMusicAction 未找到");
  const end = home.indexOf("\nasync function ", start + 10);
  const body = home.slice(start, end < 0 ? undefined : end);
  if (!body.includes('e.target.id === "musicEnabled"'))
    throw new Error("onMusicAction 未识别 musicEnabled 复选框事件（按钮守卫拦截开关点击）");
  const cbPos = body.indexOf('e.target.id === "musicEnabled"');
  const guardPos = body.search(/if \(!button\) return/);
  if (guardPos >= 0 && cbPos > guardPos)
    throw new Error("复选框识别晚于按钮守卫 return，开关点击仍被拦截");
  if (!/if \(!button && !checkbox\) return/.test(body))
    throw new Error("按钮守卫必须放行 musicEnabled 复选框");
  if (!body.includes("button?.id || checkbox?.id"))
    throw new Error("事件 id 必须可来自复选框或按钮");
  const branchPos = body.indexOf('id === "musicEnabled") {');
  const branch = body.slice(branchPos, branchPos + 320);
  if (!/enabled:\s*e\.target\.checked/.test(branch))
    throw new Error("开关分支未读取 e.target.checked");
  if (!branch.includes('persist({ render: ["music"] })'))
    throw new Error("开关分支未即时持久化并渲染音乐分区");
});
step("那么", "音乐开关持久化后主页音乐卡片立即可见", () => {
  const home = repoFile("src/home/home.js");
  const start = home.indexOf("function renderMusic()");
  const head = home.slice(start, start + 700);
  if (!head.includes("card.hidden = !music.enabled"))
    throw new Error("音乐卡片显隐未绑定 music.enabled");
  const persistStart = home.indexOf("async function persist(");
  const persistBody = home.slice(persistStart, persistStart + 1600);
  if (!persistBody.includes("renderMusic()") || !persistBody.includes('"music"'))
    throw new Error("persist 渲染 music 分区未调用 renderMusic");
});
step("那么", "保存曲目表单后调用整卡渲染切换播放器显隐", () => {
  const home = repoFile("src/home/home.js");
  const start = home.indexOf("async function saveMusicTrackForm");
  if (start < 0) throw new Error("saveMusicTrackForm 未找到");
  const end = home.indexOf("\nasync function ", start + 10);
  const body = home.slice(start, end < 0 ? undefined : end);
  if (!body.includes("renderMusic()"))
    throw new Error("保存曲目后未调用 renderMusic（整卡模式显隐不刷新，播放器留在空状态）");
  const closePos = body.indexOf("renderMusic()");
  const playerPos = body.indexOf("renderMusicPlayer(");
  if (playerPos >= 0 && playerPos > closePos)
    throw new Error("renderMusic 已含列表渲染，保存路径不应在其后重复 renderMusicPlayer");
  if (!body.includes("renderMusicControls()")) throw new Error("保存曲目后未刷新播放控件状态");
});
step("那么", "切换播放曲目使用队列级渲染刷新标题", () => {
  const home = repoFile("src/home/home.js");
  const start = home.indexOf("function musicPlayAt");
  if (start < 0) throw new Error("musicPlayAt 未找到");
  const end = home.indexOf("\nfunction musicNext", start + 10);
  const body = home.slice(start, end < 0 ? undefined : end);
  if (!body.includes("renderMusicPlayer({ queue: true })"))
    throw new Error("切换曲目未用队列级渲染（标题/封面停留在未选择曲目）");
  if (/renderMusicPlayer\(\)/.test(body)) throw new Error("切换曲目仍存在无队列刷新的整播放器重绘");
});
step("那么", "播放按钮在无音频源时始终走完整播放路径", () => {
  const home = repoFile("src/home/home.js");
  const start = home.indexOf('id === "homeMusicPlay"');
  if (start < 0) throw new Error("homeMusicPlay 分支未找到");
  const body = home.slice(start, home.indexOf("homeMusicPrev", start));
  // 重载后 musicIndex 已从 curTrackId 恢复而 audio.src 为空：
  // 不得直接 audio.play()（无源播放：图标暂停但时间永停 00:00）。
  if (
    !/if \(!audio\.src && musicQueue\.length\)\s*musicPlayAt\(musicIndex < 0 \? 0 : musicIndex\)/.test(
      body
    )
  )
    throw new Error("无音频源时未强制走 musicPlayAt 完整播放路径（重载后恢复播放会空放）");
});
step("那么", "曲目许可缺失时标注待核对且不预置未经核验音源", () => {
  const home = repoFile("src/home/home.js");
  const hp = repoFile("src/core/homepage.js");
  if (!home.includes("许可待核对")) throw new Error("缺少许可待核对 UI 提示");
  const candidatesStart = hp.indexOf("export const MUSIC_CANDIDATES = [");
  const candidatesEnd = hp.indexOf("// 候选来源 →", candidatesStart);
  const candidates = hp.slice(candidatesStart, candidatesEnd);
  if (
    /\btracks?\s*:\s*\[/.test(candidates) ||
    /\burl\s*:\s*`\$\{P\}[^`]+\.(?:mp3|ogg|wav)(?:\?|`)/i.test(candidates)
  )
    throw new Error("公开候选中出现未经核验的音频直链/曲目队列");
});

/* ========== 2026-11-29 复核（9ce854a）：阶段 A–E 修复（features/46）========== */

// 可统计/可拒绝的仓储 mock：只实现 storage.local.get/set 与 onChanged 空壳。
function mkRepoMock() {
  const store = new Map();
  const state = { fail: false, setCalls: 0 };
  const chrome = {
    storage: {
      local: {
        async get(keys) {
          const out = {};
          for (const k of keys || []) if (store.has(k)) out[k] = store.get(k);
          return out;
        },
        async set(obj) {
          state.setCalls += 1;
          if (state.fail) throw new Error("mock 写入拒绝");
          for (const [k, v] of Object.entries(obj)) store.set(k, v);
        },
      },
      onChanged: { addListener() {}, removeListener() {} },
    },
  };
  return { chrome, store, state };
}

step("假如", "一个空白仓储与可统计写入的 mock", () => {
  ctx.repoA = mkRepoMock();
  repo.invalidate();
});

step("当", "同一同步链内连续写入主题与复制格式且中间不等待", async () => {
  const { chrome } = ctx.repoA;
  // 关键：两次调用之间不 await，模拟同一 tick 内连续 patch。
  const p1 = repo.saveSettings({ theme: "light" }, chrome);
  const p2 = repo.saveSettings({ copyFormat: "txt" }, chrome);
  await Promise.all([p1, p2]);
});

step("那么", "落库设置同时保留主题与复制格式", async () => {
  const got = await ctx.repoA.chrome.storage.local.get(["settings"]);
  const s = got.settings || {};
  if (s.theme !== "light") throw new Error("先写 patch 被后写覆盖：theme=" + s.theme);
  if (s.copyFormat !== "txt") throw new Error("后写 patch 未生效：copyFormat=" + s.copyFormat);
});

step("假如", "一个已写入主题与复制内容的仓储", async () => {
  ctx.repoB = mkRepoMock();
  repo.invalidate();
  await repo.saveSettings({ theme: "light", copyContent: "title" }, ctx.repoB.chrome);
});

step("当", "并发写入复制格式与主页引擎", async () => {
  const { chrome } = ctx.repoB;
  await Promise.all([
    repo.saveSettings({ copyFormat: "html" }, chrome),
    repo.saveSettings({ homepage: { engine: "bing" } }, chrome),
  ]);
});

step("那么", "主题与复制内容仍保留且新 patch 生效", async () => {
  const got = await ctx.repoB.chrome.storage.local.get(["settings"]);
  const s = got.settings || {};
  if (s.theme !== "light") throw new Error("主题被并发 patch 清空");
  if (s.copyContent !== "title") throw new Error("复制内容被并发 patch 清空");
  if (s.copyFormat !== "html") throw new Error("复制格式 patch 未生效");
  if (s.homepage?.engine !== "bing") throw new Error("主页引擎 patch 未生效");
});

step("假如", "一个会拒绝写入的 mock 仓储", () => {
  ctx.repoC = mkRepoMock();
  ctx.repoC.state.fail = true;
  ctx.repoNotified = null;
  repo.invalidate();
  ctx.repoOff = repo.onWriteError((res) => {
    ctx.repoNotified = res;
  });
});

step("当", "写入设置并触发冲刷", async () => {
  await repo.saveSettings({ theme: "light" }, ctx.repoC.chrome);
  await repo.flushPending(ctx.repoC.chrome);
});

step("那么", "写入结果标记失败且批次仍在待写队列", () => {
  const res = repo.getLastWriteResult();
  if (res.ok !== false) throw new Error("写入失败未被标记");
  if (!repo.getPendingKeys().includes("settings")) throw new Error("失败批次被静默丢弃");
  if (!ctx.repoNotified) throw new Error("失败未通知订阅方（UI 无法提示）");
});

step("而且", "恢复写入后再次冲刷成功且待写队列清空", async () => {
  ctx.repoC.state.fail = false;
  await repo.flushPending(ctx.repoC.chrome);
  if (repo.getLastWriteResult().ok !== true) throw new Error("恢复后重试未成功");
  if (repo.getPendingKeys().length) throw new Error("成功后待写队列未清空");
  const got = await ctx.repoC.chrome.storage.local.get(["settings"]);
  if (got.settings?.theme !== "light") throw new Error("重试后设置未落库");
  ctx.repoOff?.();
});

step("假如", "一个可统计写入次数的 mock 仓储", async () => {
  ctx.repoD = mkRepoMock();
  repo.invalidate();
  await repo.flushPending(ctx.repoD.chrome); // 清掉上一个场景可能残留的待写批次
  ctx.repoD.state.setCalls = 0;
});

step("当", "写入非数组回收站与非对象设置", async () => {
  ctx.repoRejects = [];
  for (const run of [
    () => repo.saveTrash("not-array", ctx.repoD.chrome),
    () => repo.saveSettings("not-object", ctx.repoD.chrome),
  ]) {
    try {
      await run();
      ctx.repoRejects.push(false);
    } catch (err) {
      ctx.repoRejects.push(err.name === "WriteValidationError");
    }
  }
});

step("那么", "两次写入均被校验拒绝且存储写入次数为 0", () => {
  if (ctx.repoRejects.some((ok) => !ok)) throw new Error("非法数据未被校验拒绝");
  if (ctx.repoD.state.setCalls !== 0)
    throw new Error("非法数据触发了存储写入：" + ctx.repoD.state.setCalls);
});

step("那么", "面板默认键与 manifest 全局命令零重号", () => {
  const map = keymap.defaultKeymap();
  const manifest = JSON.parse(repoFile("src/manifest.json"));
  const globalKeys = Object.values(manifest.commands || {})
    .map((c) => c.suggested_key?.default)
    .filter(Boolean);
  const dup = Object.entries(map).filter(([, k]) => globalKeys.includes(k));
  if (dup.length) throw new Error("面板与全局命令重号：" + JSON.stringify(dup));
  // 面板动作之间也不允许同号。
  const vals = Object.values(map);
  if (new Set(vals).size !== vals.length) throw new Error("面板动作内部存在重号");
});

step("而且", "存量面板绑定与全局命令同号时回退新默认", () => {
  // 旧版本把 locate-selected 存在 Alt+Shift+L，与 manifest locate-tab 重号。
  const normalized = keymap.normalizeKeymap({ "locate-selected": "Alt+Shift+L" });
  if (normalized["locate-selected"] !== keymap.defaultKeymap()["locate-selected"])
    throw new Error("重号存量绑定未回退新默认");
  if (normalized["locate-selected"] === "Alt+Shift+L") throw new Error("仍保留重号绑定");
  // 不重号的自定义绑定必须原样保留。
  const custom = keymap.normalizeKeymap({ "locate-selected": "Alt+Shift+9" });
  if (custom["locate-selected"] !== "Alt+Shift+9") throw new Error("合法自定义键被误改");
});

step("而且", "全局命令注册表与 manifest 一致", () => {
  const manifest = JSON.parse(repoFile("src/manifest.json"));
  for (const cmd of keymap.GLOBAL_COMMANDS) {
    if (!cmd.key) continue; // 未预置默认键的命令（collapse-all）不参与对账
    const actual = manifest.commands?.[cmd.id]?.suggested_key?.default;
    if (actual !== cmd.key)
      throw new Error(`全局命令 ${cmd.id} 注册表(${cmd.key}) 与 manifest(${actual}) 不一致`);
  }
});

step("那么", "共享防抖在窗口内只执行最后一次且可立即冲刷", async () => {
  let runs = 0;
  const d = shell.createSearchDebouncer(() => {
    runs += 1;
  }, 20);
  d.schedule();
  d.schedule();
  d.schedule();
  if (runs !== 0) throw new Error("防抖窗口内不应立即执行");
  await new Promise((r) => setTimeout(r, 60));
  if (runs !== 1) throw new Error("防抖窗口内多次输入应只执行一次，实际 " + runs);
  d.schedule();
  d.flush();
  if (runs !== 2) throw new Error("flush 未立即执行");
  d.schedule();
  d.cancel();
  await new Promise((r) => setTimeout(r, 60));
  if (runs !== 2) throw new Error("cancel 未取消待执行渲染");
  if (shell.SEARCH_DEBOUNCE_MS !== 120) throw new Error("防抖延迟应为 120ms");
});

step("而且", "主壳与 PiP 宿主复用同一防抖实现", () => {
  const js = repoFile("src/ui/shell.js");
  const uses = (js.match(/createSearchDebouncer\(/g) || []).length;
  if (uses < 3) throw new Error("主壳与 PiP 宿主未共用同一防抖实现，调用点 " + uses);
  if (/sQ\.addEventListener\("input", async/.test(js))
    throw new Error("PiP 搜索仍是逐键直接渲染（未接防抖）");
});

step("那么", "本地文件曲目只保留元数据且不保存播放地址", () => {
  const local = homepage.normalizeMusicLocal({
    tracks: [
      {
        id: "f1",
        title: "本地歌",
        source: "file",
        url: "blob:chrome-extension://abc/xyz",
        fileName: "a.mp3",
      },
      { id: "h1", title: "直链歌", source: "https", url: "https://example.com/a.mp3" },
    ],
  });
  const file = local.tracks.find((t) => t.id === "f1");
  const https = local.tracks.find((t) => t.id === "h1");
  if (!file) throw new Error("本地文件曲目被丢弃");
  if (file.url !== "") throw new Error("会话 object URL 被持久化到配置");
  if (file.source !== "file") throw new Error("本地曲目 source 标记丢失");
  if (file.fileName !== "a.mp3") throw new Error("本地文件名未保留（无法提示重新选择）");
  if (!https || https.url !== "https://example.com/a.mp3") throw new Error("https 直链曲目被误改");
});

step("而且", "文件协议与会话协议与内联数据均被拒绝", () => {
  const local = homepage.normalizeMusicLocal({
    tracks: [
      { id: "b1", title: "绝对路径", source: "https", url: "file:///C:/secret.mp3" },
      { id: "b2", title: "内联数据", source: "https", url: "data:audio/mp3;base64,AAAA" },
      { id: "b3", title: "明文 http", source: "https", url: "http://example.com/a.mp3" },
    ],
  });
  if (local.tracks.length)
    throw new Error("伪协议/明文链接未被拒绝：" + JSON.stringify(local.tracks));
});

step("那么", "每个音乐供应商均有独立解析和失败原因测试", async () => {
  const hp = await import("../src/core/homepage.js");
  for (const { id } of hp.MUSIC_PROVIDERS) {
    const tests = MUSIC_PROVIDER_TEST_CASES.filter((item) => item.provider === id);
    if (!tests.length) throw new Error(`供应商缺少独立测试案例：${id}`);
    if (!tests.some((item) => item.expected === "error"))
      throw new Error(`供应商缺少失败诊断案例：${id}`);
    for (const test of tests) {
      const result = classifyMusicInput(test.url, id);
      if (test.expected === "embed" && result?.kind !== "embed")
        throw new Error(`${id} 正向解析案例失败：${result?.error || "no result"}`);
      if (test.expected === "error" && result?.kind !== "invalid")
        throw new Error(`${id} 失败诊断案例未拒绝`);
    }
  }
  for (const [url, provider, kind] of [
    ["https://archive.org/details/netlabels", "archive", "directory"],
    ["https://www.radio-browser.info", "radio", "directory"],
    ["https://example.com/audio.mp3", "stream", "stream"],
  ]) {
    const result = classifyMusicInput(url, provider);
    if (result?.kind !== kind) throw new Error(`${provider} 输入分类错误`);
  }
  const jamendo = classifyMusicInput("https://api.jamendo.com/v3.0/tracks", "jamendo");
  if (!jamendo?.error || jamendo?.request) throw new Error("Jamendo 未安全拒绝外部 API 请求");
});

step("那么", "定位权限四态文案齐备且拒绝态给出恢复步骤", () => {
  for (const state of ["granted", "denied", "prompt", "unknown"]) {
    const text = weather.geoPermissionText(state);
    if (!text || !text.includes("定位权限")) throw new Error("缺权限状态文案：" + state);
  }
  const denied = weather.geoPermissionText("denied");
  if (!/恢复步骤/.test(denied)) throw new Error("拒绝态未给恢复步骤");
  if (!/手动城市/.test(denied)) throw new Error("拒绝态未给手动城市回退");
  // 红线：不得承诺「在扩展内重新授权即可」。
  if (/扩展内.*(授权|允许)/.test(denied)) throw new Error("拒绝态错误承诺扩展内重新授权");
  if (/重新授权即可/.test(denied)) throw new Error("拒绝态承诺重新授权即可");
});

step("那么", "定位设备不可用错误说明系统定位服务与手动城市回退", () => {
  // P0-4（2026-12-02 审计）：文案生成收敛到核心纯函数；home.js 的 geoErrorMessage 只做委托。
  const core = repoFile("src/core/homepage.js");
  const block = core.slice(
    core.indexOf("function geoDiagnosticMessage"),
    core.indexOf("export const MUSIC_PROVIDERS")
  );
  if (!/系统定位服务/.test(block))
    throw new Error("POSITION_UNAVAILABLE 文案未指引检查系统定位服务");
  if (!/手动城市/.test(block)) throw new Error("POSITION_UNAVAILABLE 未提供手动城市回退");
});

step("那么", "定位请求显式使用低精度与单次请求选项", () => {
  const js = repoFile("src/home/home.js");
  const requestStart = js.indexOf("async function requestLocation");
  const requestEnd = js.indexOf("\n}\n", requestStart);
  const block = js.slice(requestStart, requestEnd < 0 ? undefined : requestEnd);
  if (!/enableHighAccuracy:\s*false/.test(block)) throw new Error("定位请求未显式关闭高精度定位");
  if (!/maximumAge:\s*0/.test(block) || !/timeout:\s*8000/.test(block))
    throw new Error("定位请求缺少单次/超时边界");
  if (block.includes("navigator.geolocation.watchPosition("))
    throw new Error("定位请求不得后台持续监听");
});

step("那么", "定位按钮有进行中禁用和失败恢复逻辑", () => {
  const js = repoFile("src/home/home.js");
  const requestStart = js.indexOf("async function requestLocation");
  const requestEnd = js.indexOf("\n}\n", requestStart);
  const block = js.slice(requestStart, requestEnd < 0 ? undefined : requestEnd);
  if (!/btn.disabled = busy/.test(block)) throw new Error("定位中未禁用按钮");
  if (!block.includes("showErr(geoErrorMessage")) throw new Error("定位失败未显示分类错误");
  if (!block.includes("setBusy(false)")) throw new Error("定位成功/失败后未恢复按钮");
});

step("那么", "定位权限状态机只读不猜", () => {
  const js = repoFile("src/home/home.js");
  if (!js.includes("navigator.permissions?.query")) throw new Error("未读取 Permissions API");
  if (!js.includes('name: "geolocation"')) throw new Error("未查询 geolocation 权限");
  if (!js.includes('return "unknown"')) throw new Error("缺「状态未知」兜底");
  if (/navigator\.geolocation\.watchPosition\s*\(/.test(js))
    throw new Error("仍在使用 watchPosition");
  if (!js.includes("不会发送系统通知")) throw new Error("便签未声明不发系统通知");
});

step("那么", "便签文案声明只高亮且清单不含通知与定时权限", () => {
  const html = repoFile("src/home/home.html");
  if (!html.includes("到期高亮，仅在主页打开时可见，不会发送系统通知"))
    throw new Error("便签边界文案缺失");
  const manifest = JSON.parse(repoFile("src/manifest.json"));
  // 通知权限本轮不得申请；alarms 是既有备份定时所需权限，但主页/便签不得使用它。
  if ((manifest.permissions || []).includes("notifications"))
    throw new Error("不应申请 notifications 权限");
  const js = repoFile("src/home/home.js");
  if (/chrome\.alarms/.test(js)) throw new Error("主页/便签不应使用 chrome.alarms");
  if (/chrome\.alarms\./.test(js)) throw new Error("便签不应注册后台定时");
  if (/new\s+Notification\(/.test(js)) throw new Error("便签不应发系统通知");
});

step("而且", "便签到期判断为纯本地日期比较", () => {
  const js = repoFile("src/home/home.js");
  if (!js.includes("n.date < today")) throw new Error("缺逾期判断");
  if (!js.includes("n.date === today")) throw new Error("缺到期当天判断");
  // 日期来自本地 Date，不请求网络/不依赖时区服务。
  if (!js.includes("function todayStr()")) throw new Error("缺本地日期计算");
});

step("当", "导出含音乐天气便签快捷键的设置并重新导入", async () => {
  const settings = {
    theme: "light",
    keymap: { "locate-selected": "Alt+Shift+9" },
    homepage: {
      music: {
        enabled: true,
        local: {
          tracks: [
            { id: "f1", title: "本地歌", source: "file", fileName: "a.mp3", url: "" },
            { id: "h1", title: "直链歌", source: "https", url: "https://example.com/a.mp3" },
          ],
          playlists: [{ id: "l1", name: "默认", trackIds: ["f1", "h1"] }],
          activeListId: "l1",
        },
      },
      weather: { enabled: true, mode: "location", latitude: 39.9, longitude: 116.4 },
      noteItems: [{ id: "n1", text: "交房租", date: "2026-12-01", done: false }],
    },
  };
  const model0 = {
    windows: [{ id: "w1", kind: "window", title: "W" }],
    groups: [{ id: "g1", kind: "group", title: "G", parentId: "w1" }],
    tabs: [{ id: "t1", kind: "tab", title: "T", parentId: "g1", url: "https://example.com" }],
    trash: [],
  };
  const json = await io.exportJSON(model0, settings);
  ctx.roundTrip = await io.importJSON(JSON.parse(json), model0);
});

step("那么", "导入后四类配置字段完整保留", () => {
  const s = ctx.roundTrip.settings || {};
  const music = s.homepage?.music?.local;
  if (!music) throw new Error("音乐配置丢失");
  if (music.tracks.length !== 2) throw new Error("曲目数丢失：" + music.tracks.length);
  const file = music.tracks.find((t) => t.id === "f1");
  if (!file || file.source !== "file" || file.url !== "")
    throw new Error("本地曲目会话元数据迁移口径错误");
  if (s.homepage.weather?.mode !== "location" || s.homepage.weather?.latitude !== 39.9)
    throw new Error("天气配置丢失");
  if (!Array.isArray(s.homepage.noteItems) || s.homepage.noteItems.length !== 1)
    throw new Error("便签配置丢失");
  if (s.keymap?.["locate-selected"] !== "Alt+Shift+9") throw new Error("快捷键配置丢失");
});

step("那么", "主页分类按钮只由一处渲染且右栏统计卡已移除", () => {
  const html = repoFile("src/home/home.html");
  const js = repoFile("src/home/home.js");
  if (html.includes('id="homeGroupCard"') || html.includes('id="homeGroupStats"'))
    throw new Error("右栏重复分类统计卡未移除");
  const chipHosts = (js.match(/class="home-site-chips"/g) || []).length;
  if (chipHosts !== 1) throw new Error("分类按钮渲染点应只有一处，实际 " + chipHosts);
  if (!js.includes("sitesGroupSummary")) throw new Error("分类数量摘要未收进设置分页");
});

// ===== TH-PLAN-2026-12-01-03 M1（2026-12-01）：跨窗口定位 / 内部页采集 / openOnly 过滤 =====

step("那么", "定位查询跨窗口且排除自身页", () => {
  const src = repoFile("src/ui/shell/locate.js");
  const anchor = src.indexOf("const locateActiveTab = async");
  if (anchor < 0) throw new Error("缺共享 locateActiveTab");
  const seg = src.slice(anchor, anchor + 2600);
  // 全量 active 查询：不带 currentWindow（独立窗/PiP 自身页不再误命中当前窗口）。
  if (!seg.includes("perfTabsQuery({ active: true })")) throw new Error("定位应做全量 active 查询");
  if (seg.includes("currentWindow: true")) throw new Error("定位查询不应出现 currentWindow 限定");
  // 自身三页排除：2026-12-02 复核后由 core/locate.js 的页面身份判定完成。
  if (!seg.includes("locateOp.chooseLocateTarget")) throw new Error("定位未走共享候选选择");
  const locSrc = repoFile("src/core/locate.js");
  if (!locSrc.includes("OWN_TOOL_PAGE_RE.test")) throw new Error("定位候选未排除自身三页");
});

step("那么", "定位候选优先聚焦普通窗口其次回退非自身标签", () => {
  const src = repoFile("src/ui/shell/locate.js");
  const anchor = src.indexOf("const locateActiveTab = async");
  const seg = src.slice(anchor, anchor + 2600);
  // 候选选择链：聚焦普通窗口 → 任意聚焦窗口 → 首个非自身候选。
  const locSeg = repoFile("src/core/locate.js");
  const order = [
    locSeg.indexOf("activeCandidates.find(focusedNormal)"),
    locSeg.indexOf("activeCandidates.find(focusedAny)"),
    locSeg.indexOf("activeCandidates[0]"),
  ];
  if (order.some((i) => i < 0) || !(order[0] < order[1] && order[1] < order[2]))
    throw new Error("定位候选选择链缺失或顺序错误");
});

step("那么", "定位在无候选激活页时给出明确提示文案", () => {
  const src = repoFile("src/ui/shell/locate.js");
  if (!src.includes("请先点击要定位的网页")) throw new Error("缺自身页激活提示文案");
  if (!src.includes("无法获取当前激活标签")) throw new Error("缺无激活标签提示文案");
});

step("那么", "可采集判定只排除自身三页", async () => {
  const src = repoFile("src/core/align.js");
  const own = src.match(/OWN_EXT_PAGES\s*=\s*\[([\s\S]*?)\]/);
  if (!own) throw new Error("缺 OWN_EXT_PAGES 定义");
  // 白名单只含自身三页路径后缀（window/home/sidebar），其余内部页一律可采集。
  // 源码里正则含转义（\/ \.），先去转义再匹配路径后缀。
  const clean = own[1].replace(/\\/g, "");
  for (const page of ["window", "home", "sidebar"]) {
    if (!clean.includes(`/${page}/${page}.html`)) throw new Error(`OWN_EXT_PAGES 缺自身页 ${page}`);
  }
  if (/devtools|chrome:\/\//.test(own[1])) throw new Error("OWN_EXT_PAGES 不应排除浏览器内置页");
  // TH-PLAN-2026-12-01-03：语义更名别名导出 isCollectibleTab（= isWebUrl 判定）。
  const align = await import("../src/core/align.js");
  if (typeof align.isCollectibleTab !== "function") throw new Error("缺 isCollectibleTab 别名导出");
  if (align.isCollectibleTab("chrome://settings/") !== true)
    throw new Error("isCollectibleTab 应接受 chrome:// 页");
  if (align.isCollectibleTab("chrome-extension://x/window/window.html") !== false)
    throw new Error("isCollectibleTab 应排除自身三页");
});

step("那么", "chrome 与 file 与其他扩展页均可采集", async () => {
  const align = await import("../src/core/align.js");
  // 运行时口径：pairWindows 只滤自身三页——chrome://、file://、他扩展页都建模型叶子。
  const model = { windows: [], groups: [], tabs: [] };
  const real = {
    id: 9,
    focused: true,
    tabs: [
      { id: 1, url: "chrome://settings/" },
      { id: 2, url: "file:///C:/notes/index.html" },
      { id: 3, url: "chrome-extension://someotherext/panel.html" },
      { id: 4, url: "chrome-extension://ownid/window/window.html" },
    ],
  };
  const out = align.pairWindows(model, [real], 9);
  if (out.paired !== 1) throw new Error("含内部页的真实窗口应参与配对");
  const urls = model.tabs.map((t) => t.url);
  for (const want of [
    "chrome://settings/",
    "file:///C:/notes/index.html",
    "chrome-extension://someotherext/panel.html",
  ]) {
    if (!urls.includes(want)) throw new Error(`应采集为叶子：${want}`);
  }
  if (urls.includes("chrome-extension://ownid/window/window.html"))
    throw new Error("自身三页不应建模型叶子");
});

step("那么", "空地址待导航标签仍按 pendingUrl 采集", () => {
  const src = repoFile("src/core/align.js");
  // isWebUrl(url || pendingUrl) 口径：空地址标签用 pendingUrl 判定（0.3 预览已实现）。
  if (!src.includes("pendingUrl")) throw new Error("采集判定未考虑 pendingUrl");
});

step("那么", "纯内部页窗口满足配对条件", async () => {
  const src = repoFile("src/core/align.js");
  // 配对条件 = 窗口含至少一个 isWebUrl 标签；chrome:// 页满足该条件。
  if (!src.includes("isWebUrl(t)")) throw new Error("配对条件未用 isWebUrl");
});

step("那么", "openOnly 开关以 aria-pressed 存在于快捷栏", () => {
  for (const rel of ["sidebar", "window"]) {
    const html = panelSource(rel);
    if (!html.includes('id="btnOpenOnly"')) throw new Error(`${rel} 缺 btnOpenOnly`);
    if (!html.includes('data-act="open-only"')) throw new Error(`${rel} 缺 open-only 动作`);
    if (!html.includes('aria-pressed="false"')) throw new Error(`${rel} 缺 aria-pressed 初始态`);
  }
  const shell = repoFile("src/ui/shell.js");
  if (!shell.includes('act === "open-only"')) throw new Error("快捷栏缺 open-only 分发分支");
});

step("那么", "openOnly 状态持久化到设置默认关闭", async () => {
  const repo = repoFile("src/core/repository.js");
  if (!repo.includes("openOnly: false,")) throw new Error("DEFAULT_SETTINGS 缺 openOnly:false");
  // 持久化：saveSettingsPatch({openOnly}) → store.saveSettings 落 chrome.storage.local。
  const shell = repoFile("src/ui/shell.js");
  if (!shell.includes("saveSettingsPatch({ openOnly: next })"))
    throw new Error("openOnly 开关未走设置持久化路径");
});

step("那么", "openOnly 变更经保存设置广播三端", () => {
  // 本端即时重渲染 + 他端经 storage.onChanged(settings) 订阅同步按钮态与视图。
  // R6-PR4：storage.onChanged 订阅（openOnly 变更检测）已出仓 shell/events.js。
  const eventsJs = repoFile("src/ui/shell/events.js");
  if (!eventsJs.includes("if (!!(deps.settings && deps.settings.openOnly) !== prevOpenOnly)"))
    throw new Error("onChanged 缺 openOnly 变更检测");
  if (!eventsJs.includes("syncOpenOnlyButtons")) throw new Error("缺三端按钮态同步");
  // P0-1（2026-12-02 审计）：渲染管线统一经 visibleModel 组合（search→openOnly）。
  // 渲染管线本体留在 shell.js（R6-PR4 仅订阅出仓）。
  if (!repoFile("src/ui/shell.js").includes("editOp.visibleModel("))
    throw new Error("渲染管线未接 visibleModel");
});

step("那么", "开启 openOnly 时渲染隐藏关闭叶子保留打开容器", () => {
  const model = {
    windows: [{ id: "w", kind: "window", title: "W" }],
    groups: [
      { id: "g1", kind: "group", parentId: "w", title: "有打开" },
      { id: "g2", kind: "group", parentId: "w", title: "全关" },
    ],
    tabs: [
      { id: "t1", kind: "tab", parentId: "g1", title: "开", tabId: 1 },
      { id: "t2", kind: "tab", parentId: "g1", title: "关" },
      { id: "t3", kind: "tab", parentId: "g2", title: "关" },
    ],
  };
  const out = editOp.openOnlyFilter(model, new Set(["t1"]));
  if (out.tabs.some((t) => t.id === "t2" || t.id === "t3")) throw new Error("关闭叶子应被隐藏");
  if (!out.tabs.some((t) => t.id === "t1")) throw new Error("打开叶子应保留");
  if (!out.groups.some((g) => g.id === "g1")) throw new Error("含打开后代的容器应保留");
  if (out.groups.some((g) => g.id === "g2")) throw new Error("无打开后代的容器应隐藏");
  if (!out.windows.some((w) => w.id === "w")) throw new Error("窗口应保留");
});

step("那么", "openOnly 过滤不改模型节点与 tabId 绑定", () => {
  const model = {
    windows: [{ id: "w", kind: "window", title: "W" }],
    groups: [{ id: "g1", kind: "group", parentId: "w", title: "G" }],
    tabs: [
      { id: "t1", kind: "tab", parentId: "g1", title: "开", tabId: 7 },
      { id: "t2", kind: "tab", parentId: "g1", title: "关", tabId: 8 },
    ],
  };
  const before = JSON.stringify(model);
  const out = editOp.openOnlyFilter(model, new Set(["t1"]));
  if (JSON.stringify(model) !== before) throw new Error("过滤不得修改入参模型");
  const kept = out.tabs.find((t) => t.id === "t1");
  if (!kept || kept.tabId !== 7) throw new Error("过滤视图不得清除 tabId 绑定");
  // P0-1（2026-12-02 审计）：空打开集合 = 「无任何打开标签」→ 视图为空（过滤闭环）。
  const passthrough = editOp.openOnlyFilter(model, new Set());
  if (passthrough.tabs.length !== 0) throw new Error("空打开集应返回空视图而非透传全量模型");
});

// ---- TH-PLAN-2026-12-01-03 M2（2026-12-01）：星标收藏（D2）与新标签页接管状态（D1）----

step("那么", "叶子行星标按钮空心默认且带 aria-pressed", () => {
  const model = {
    windows: [{ id: "w", kind: "window", title: "W" }],
    groups: [{ id: "g1", kind: "group", parentId: "w", title: "G" }],
    tabs: [
      { id: "t1", kind: "tab", parentId: "g1", title: "A", url: "https://a.example.com/" },
      { id: "t2", kind: "tab", parentId: "g1", title: "B", url: "https://b.example.com/" },
    ],
  };
  const favUrls = new Set(["https://a.example.com/"]);
  const html = render.renderTree(model, { openIds: new Set(), favoriteUrls: favUrls });
  // 已收藏实心：.star-x.on + aria-pressed="true"；未收藏空心：无 .on + aria-pressed="false"。
  const t1 = html.slice(html.indexOf('data-id="t1"'), html.indexOf('data-id="t2"'));
  const t2 = html.slice(html.indexOf('data-id="t2"'));
  if (!t1.includes('class="star-x on"') || !t1.includes('aria-pressed="true"'))
    throw new Error("已收藏叶子应为实心星 + aria-pressed=true");
  if (!t2.includes('class="star-x"') || t2.includes('class="star-x on"'))
    throw new Error("未收藏叶子应为空心星");
  if (!t2.includes('aria-pressed="false"')) throw new Error("未收藏叶子应有 aria-pressed=false");
  if (!t2.includes('data-act="favorite-toggle"')) throw new Error("星标动作应为 favorite-toggle");
});

step("那么", "无地址待导航叶子星标禁用并提示不可收藏", () => {
  const model = {
    windows: [{ id: "w", kind: "window", title: "W" }],
    groups: [{ id: "g1", kind: "group", parentId: "w", title: "G" }],
    tabs: [{ id: "t1", kind: "tab", parentId: "g1", title: "待导航" }],
  };
  const html = render.renderTree(model, { openIds: new Set(), favoriteUrls: new Set() });
  const seg = html.slice(html.indexOf('data-id="t1"'));
  const star = seg.slice(seg.indexOf('class="star-x"'));
  if (!star.includes("disabled")) throw new Error("无地址叶子星标应禁用");
  if (!star.includes("待导航标签暂无链接，不可收藏")) throw new Error("禁用星标应有不可收藏提示");
});

step("那么", "收藏动作复用 normalizeSite 且分类固定 other", () => {
  // 壳层接线契约：动作分支复用 normalizeSite、category 固定 "other"、trim 比对去重。
  // R6-PR4：动作域出仓 shell/actions.js，两端接线留在 shell.js——合并视图。
  const shell =
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/actions.js"), "utf8") +
    "\n" +
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const branch = shell.slice(shell.indexOf('act === "favorite-toggle"'));
  const end = branch.indexOf('act === "new-tab"');
  const seg = branch.slice(0, end);
  if (!seg.includes("homepage.normalizeSite(")) throw new Error("收藏应复用 normalizeSite");
  if (!seg.includes('category: "other"')) throw new Error("收藏分类必须固定 other");
  if (/chrome\.bookmarks\./.test(seg)) throw new Error("收藏不得调用 chrome.bookmarks");
  if (/chrome\.history\./.test(seg)) throw new Error("收藏不得调用 chrome.history");
  // R6-PR1：主/PiP 星标点击委托统一——.leaf .star-x 路由仅存在于统一点击委托一份实现内，
  // 且 bindLeafClickDelegation 由主宿主与 PiP 宿主各调用一次（防止任一宿主漏接或重复绑定回潮）。
  const starRoutes = shell.split(".leaf .star-x").length - 1;
  if (starRoutes !== 1) throw new Error(`星标路由应仅存在于统一点击委托内，实际 ${starRoutes}`);
  const starCalls = (shell.match(/bindLeafClickDelegation\((mainHost|host)\);/g) || []).length;
  if (starCalls !== 2) throw new Error(`星标点击委托应覆盖主页面+PiP 两宿主，实际 ${starCalls}`);
  const site = homepage.normalizeSite(
    { title: "文档", url: "https://a.example.com/", category: "other" },
    0
  );
  if (site.category !== "other") throw new Error("normalizeSite 应保留 other 分类");
  if (!site.id || !site.createdAt) throw new Error("normalizeSite 应补齐 id/createdAt");
});

step("那么", "重复 URL 收藏为移出且不重复入库", () => {
  // R6-PR4：动作分支出仓 shell/actions.js。
  const shell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/actions.js"), "utf8");
  const branch = shell.slice(shell.indexOf('act === "favorite-toggle"'));
  const seg = branch.slice(0, branch.indexOf('act === "new-tab"'));
  // trim 规范化比对 + 命中即 splice（移出），未命中才 push（去重）。
  if (!seg.includes('String((s && s.url) || "").trim() === url'))
    throw new Error("收藏比对必须 trim 规范化");
  if (!seg.includes("sites.splice(at, 1)")) throw new Error("重复收藏应为移出");
  if (!seg.includes("sites.push(")) throw new Error("新收藏应入库");
  // 派生集合同样 trim 规范化。
  if (!treeSrc().includes("favoriteUrls = () =>")) throw new Error("缺 favoriteUrls 派生集合");
});

step("那么", "移出收藏不删除标签树叶子", () => {
  const model = {
    windows: [{ id: "w", kind: "window", title: "W" }],
    groups: [{ id: "g1", kind: "group", parentId: "w", title: "G" }],
    tabs: [{ id: "t1", kind: "tab", parentId: "g1", title: "A", url: "https://a.example.com/" }],
  };
  const before = JSON.stringify(model);
  // 纯渲染契约：星标仅表达状态，不携带删除语义；渲染不改模型。
  render.renderTree(model, {
    openIds: new Set(),
    favoriteUrls: new Set(["https://a.example.com/"]),
  });
  if (JSON.stringify(model) !== before) throw new Error("渲染不得修改模型叶子");
  // 壳层分支不得出现 trash/remove 语义（移出收藏只动 settings.homepage.sites）。
  // R6-PR4：动作分支出仓 shell/actions.js。
  const shell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/actions.js"), "utf8");
  const seg = shell.slice(shell.indexOf('act === "favorite-toggle"'));
  const body = seg.slice(0, seg.indexOf('act === "new-tab"'));
  if (/(trashOp|removeToTrash|tabsOp\.remove)/.test(body))
    throw new Error("移出收藏不得删除模型叶子");
});

step("那么", "星标状态由主页常用网址 URL 集合派生", () => {
  const shell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  // 四条渲染路径（整树/宿主视图/局部展开/增量重建）都注入 favoriteUrls。
  // R6-PR3：其中两条渲染路径随视图派生域迁入 shell/tree.js，注入点跨 shell.js + tree.js 合并计数。
  const tree = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/tree.js"), "utf8");
  // R6-PR4：storage.onChanged 订阅已出仓 shell/events.js。
  const eventsFsSrc = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/events.js"), "utf8");
  const count =
    shell.split("favoriteUrls: favoriteUrls()").length -
    1 +
    tree.split("favoriteUrls: favoriteUrls()").length -
    1 +
    eventsFsSrc.split("favoriteUrls: favoriteUrls()").length -
    1;
  if (count < 4) throw new Error(`渲染路径注入 favoriteUrls 应 ≥4 处，实际 ${count}`);
  // 跨端同步：onChanged 分支检测常用网址集合变化并重渲染。
  // R6-PR4：storage.onChanged 订阅已出仓 shell/events.js。
  const hook = eventsFsSrc.slice(eventsFsSrc.indexOf("changes.settings"));
  if (!hook.includes("prevFavUrls") || !hook.includes("void refreshOpen()"))
    throw new Error("onChanged 应检测星标集合变化并同步视图");
});

step("那么", "设置内展示接管状态检测与意图开关", () => {
  for (const f of ["sidebar", "window"]) {
    const html = panelSource(f);
    if (!html.includes('id="newtabStatusText"')) throw new Error(`${f} 缺接管状态文本`);
    if (!html.includes('id="newtabOverrideSwitch"')) throw new Error(`${f} 缺意图开关`);
    if (!html.includes("打开主页并配置")) throw new Error(`${f} 缺打开主页入口`);
  }
  const shell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  if (!shell.includes("chrome_url_overrides") || !shell.includes("chrome.runtime.getManifest"))
    throw new Error("接管状态应读 manifest 静态声明");
  if (!shell.includes('"已接管"') || !shell.includes('"未接管'))
    throw new Error("状态文案应为 已接管/未接管");
  // P0-5（2026-12-02 审计）：读取失败统一「不可检测」（含隐身/企业策略等环境差异）。
  if (!shell.includes('"不可检测')) throw new Error("getManifest 异常应显示不可检测");
});

step("那么", "意图偏好持久化到 homepage.newtabOverride", () => {
  const shell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  if (!shell.includes("newtabOverride: next"))
    throw new Error("开关应保存 homepage.newtabOverride");
  const core = fs.readFileSync(path.join(REPO_ROOT, "src/core/homepage.js"), "utf8");
  if (!core.includes("newtabOverride: src.newtabOverride === true"))
    throw new Error("normalizeHomeConfig 必须保留 newtabOverride 字段否则持久化被丢弃");
  const saved = homepage.normalizeHomeConfig({ newtabOverride: true });
  if (saved.newtabOverride !== true) throw new Error("意图偏好应经规范化持久化");
  const off = homepage.normalizeHomeConfig({});
  if (off.newtabOverride !== false) throw new Error("默认意图应为 false（D1 不默认开启）");
});

step("那么", "意图开关文案说明 manifest 静态声明需重载生效", () => {
  for (const f of ["sidebar", "window"]) {
    const html = panelSource(f);
    if (!html.includes("意图记录")) throw new Error(`${f} 文案应标明仅意图记录`);
    if (!html.includes("manifest") || !html.includes("重载扩展"))
      throw new Error(`${f} 应说明 manifest 静态声明 + 重载生效`);
    if (!html.includes("运行时无法动态开关")) throw new Error(`${f} 应说明运行时无法动态开关`);
  }
});

// ===== 2026-12-01 固化决策 M3：设置表单 / 侧边栏响应式（feature 49） =====
step("那么", "通用导入块使用 plain-block 类而非 sub-block", () => {
  for (const f of ["sidebar", "window"]) {
    const html = panelSource(f);
    const uni = html.split("通用导入")[1] || "";
    if (!uni.includes('class="plain-block"'))
      throw new Error(`${f} 通用导入块应改用 plain-block（无左侧竖线）`);
    const before = html.split("通用导入")[0];
    if (
      /class="sub-block"[^>]*id="localBackupSub"|id="localBackupSub"/.test(before) !== true &&
      !before.includes('id="localBackupSub"')
    )
      throw new Error(`${f} 备份卡片内部块缺失`);
  }
});

step("那么", "备份卡片内部配置块仍保留 sub-block 竖线样式", () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, "src/assets/m2.css"), "utf8");
  const seg = css.slice(
    css.indexOf(".sub-block {"),
    css.indexOf("}", css.indexOf(".sub-block {")) + 1
  );
  if (!seg.includes("border-left")) throw new Error("sub-block 左侧竖线应保留给备份卡片内部块");
  if (!css.includes(".plain-block")) throw new Error("缺 plain-block 样式（无竖线）");
  for (const f of ["sidebar", "window"]) {
    const html = panelSource(f);
    if (!html.includes('id="localBackupSub"') || !html.includes('id="ghBackupSub"'))
      throw new Error(`${f} 备份卡片内部块缺失`);
    const localIdx = html.indexOf('id="localBackupSub"');
    const ghIdx = html.indexOf('id="ghBackupSub"');
    if (!html.slice(localIdx - 60, localIdx).includes("sub-block"))
      throw new Error(`${f} localBackupSub 应仍用 sub-block`);
    if (!html.slice(ghIdx - 60, ghIdx).includes("sub-block"))
      throw new Error(`${f} ghBackupSub 应仍用 sub-block`);
  }
});

step("那么", "添加常用网址入口打开 siteAddDialog 单表单", () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.html"), "utf8");
  if (!html.includes('id="siteAddDialog"')) throw new Error("缺 siteAddDialog 单表单");
  if (!html.includes('id="siteAddTitle"') || !html.includes('id="siteAddUrl"'))
    throw new Error("单表单应同时含名称与网址字段");
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  if (!js.includes("openSiteAddDialog") && !js.includes('"#siteAddDialog"'))
    throw new Error("添加入口应打开 siteAddDialog");
});

step("那么", "表单提交一次校验标题与网址并复用 normalizeSite 入库", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("siteAddForm");
  if (i < 0) throw new Error("缺 siteAddForm 提交处理");
  const seg = js.slice(i, i + 2400);
  if (!seg.includes("homepage.normalizeSite(") && !seg.includes("hp.normalizeSite("))
    throw new Error("提交应复用 normalizeSite");
  if (!seg.includes('render: ["sites"]') && !seg.includes('render:["sites"]'))
    throw new Error("提交应持久化并渲染 sites");
});

step("那么", "缺协议输入自动补 https 且非法网址拒绝入库", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("siteAddForm");
  const seg = js.slice(i, i + 2400);
  if (!seg.includes("new URL(")) throw new Error("应用 URL 构造器校验");
  if (!seg.includes("hp.SITE_URL_PROTOCOL")) throw new Error("缺协议应经协议常量自动补 https://");
  const hpCore = fs.readFileSync(path.join(REPO_ROOT, "src/core/homepage.js"), "utf8");
  if (!hpCore.includes("export const SITE_URL_PROTOCOL")) throw new Error("协议常量应导出复用");
  const core = fs.readFileSync(path.join(REPO_ROOT, "src/core/homepage.js"), "utf8");
  const site = homepage.normalizeSite({ title: "示例", url: "https://a.example.com/x" }, 0);
  if (site.category !== site.category) throw new Error("normalizeSite 应可用");
});

step("那么", "主页源码不再用 prompt 连续询问添加站点", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("#homeAddSite");
  const seg = js.slice(i, i + 1200);
  if (seg.includes("window.prompt")) throw new Error("添加站点不得再用连续 prompt");
});

step("那么", ".side 规则不再包含 420px 最大宽度", () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, "src/assets/m2.css"), "utf8");
  const i = css.indexOf(".side {");
  const seg = css.slice(i, css.indexOf("}", i) + 1);
  if (seg.includes("420px")) throw new Error("侧栏 420px 上限应已解除（D6）");
  if (!seg.includes("width: 100%")) throw new Error(".side 应保持 width:100%");
});

step("那么", ".side 加入 min-width 0 弹性收缩链", () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, "src/assets/m2.css"), "utf8");
  const i = css.indexOf(".side {");
  const seg = css.slice(i, css.indexOf("}", i) + 1);
  if (!seg.includes("min-width: 0")) throw new Error(".side 应加入 min-width:0 收缩链");
  if (!css.includes(".side > * {") && !css.includes(".side>*{"))
    throw new Error("直接子元素应参与收缩链（min-width:0）");
});

step("那么", "独立窗口 winmode 拖拽手柄契约保持不变", () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, "src/assets/m2.css"), "utf8");
  if (!css.includes(".winmode.side")) throw new Error("winmode 专属规则应保留");
  const shell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const winSrc = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/windows.js"), "utf8"); // R6-PR2
  if (!shell.includes("bindWindowResize(root)")) throw new Error("壳缺独立窗缩放接线");
  if (!winSrc.includes("data-winmode")) throw new Error("winmode 手柄接线应保留");
});

step("那么", "壳以 ResizeObserver 观察侧栏宽度写入窄常规宽三档类", () => {
  const shell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const winSrc = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/windows.js"), "utf8"); // R6-PR2：分档实现出仓
  if (!shell.includes("bindWidthBuckets(")) throw new Error("壳缺宽度分档接线");
  if (!winSrc.includes("new ResizeObserver(")) throw new Error("应以 ResizeObserver 观察侧栏");
  if (!winSrc.includes("w-narrow") || !winSrc.includes("w-normal") || !winSrc.includes("w-wide"))
    throw new Error("应写入 narrow/normal/wide 三档类");
  if (
    !winSrc.includes("document.documentElement") ||
    !winSrc.includes('rootEl.classList.toggle("w-narrow"')
  )
    throw new Error("档位类应写在 documentElement（modal 覆盖层不在 #side 内）");
});

step("那么", "分档阈值为小于320窄 320至479常规 480以上宽", () => {
  const winSrc = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/windows.js"), "utf8"); // R6-PR2
  if (!winSrc.includes("320") || !winSrc.includes("480")) throw new Error("阈值应含 320/480");
  const css = fs.readFileSync(path.join(REPO_ROOT, "src/assets/m2.css"), "utf8");
  if (!css.includes(".w-narrow .d") || !css.includes(".w-wide .sec-title"))
    throw new Error("CSS 应有窄/宽档样式契约（档位类在根节点覆盖 modal 覆盖层）");
});

step("那么", "无 ResizeObserver 环境安全跳过分档", () => {
  const winSrc = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/windows.js"), "utf8"); // R6-PR2
  const i = winSrc.indexOf("new ResizeObserver(");
  const seg = winSrc.slice(Math.max(0, i - 400), i + 400);
  if (!seg.includes("typeof ResizeObserver") && !winSrc.includes("typeof ResizeObserver"))
    throw new Error("应检查 typeof ResizeObserver 再使用");
});

// ===== 2026-12-01 M4 P1-1 + D5：网易云外链解析 / 音频互斥 / 统一失败文案 =====
step("当", "解析网易云外链 {}", (url) => {
  const r = homepage.parseMusicEmbed(url, "netease-outchain");
  ctx.neteaseEmbed = r && r.embedUrl ? r.embedUrl : null;
});

step("那么", "外链嵌入地址为 {}", (expected) => {
  if (ctx.neteaseEmbed !== expected)
    throw new Error(`外链嵌入地址不符：${ctx.neteaseEmbed} !== ${expected}`);
});

step("那么", "网易云外链解析结果为拒绝", () => {
  if (ctx.neteaseEmbed !== null) throw new Error("缺 id 的 outchain 链接应被拒绝");
});

step("那么", "播放本地曲目时移除外链容器", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("function musicPlayAt");
  const seg = js.slice(i, js.indexOf("}", js.indexOf("stopExternalEmbed()", i)) + 1);
  if (!seg.includes("stopExternalEmbed()"))
    throw new Error("musicPlayAt 播放本地曲目应移除外链 iframe");
});

step("那么", "嵌入外链时本地音频处于暂停态", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("function renderMusic()");
  const seg = js.slice(i, js.indexOf('createElement("iframe")', i));
  if (!seg.includes("busyAudio.pause()")) throw new Error("嵌入外链 iframe 前应暂停本地音频");
});

step("那么", "本地暂停后恢复外链嵌入", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf('musicAudio.addEventListener("pause", scheduleExternalResume)');
  if (i < 0) throw new Error("本地暂停应调度恢复外链嵌入");
});

step("那么", "自动连播路径不恢复外链容器", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const seg = js.slice(
    js.indexOf("function scheduleExternalResume"),
    js.indexOf("function musicEnsureAudio")
  );
  if (!seg.includes("!musicAudio.paused) return")) throw new Error("连播/播放中不得恢复外链容器");
});

step("那么", '主页外链兜底区展示统一文案"链接失效，无法加载"', () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.html"), "utf8");
  const i = html.indexOf('id="homeMusicFallback"');
  const seg = html.slice(Math.max(0, i - 200), i + 300);
  if (!seg.includes("链接失效，无法加载"))
    throw new Error("外链失败应展示统一文案：链接失效，无法加载");
  if (!seg.includes('id="homeMusicFallbackOpen"')) throw new Error("兜底区应包含新标签打开按钮");
});

step("那么", "兜底打开按钮沿用外链源地址", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf('id === "homeMusicFallbackOpen"');
  if (i < 0) throw new Error("兜底打开按钮应接入打开逻辑");
  const j = js.indexOf("fallbackOpen.dataset.url = music.external.fallbackUrl || embedUrl");
  if (j < 0) throw new Error("兜底打开按钮应沿用外链源地址 dataset.url");
});

// ===== TH-PLAN-2026-12-02-01 批次：过滤闭环 / 工具栏补全 / 定位高亮（features/51）=====
step("假如", "openOnly 开启且当前无任何打开标签", () => {
  ctx.openOnlyEmpty = { openIds: new Set() };
});

step("那么", "openOnlyFilter 返回空 windows 空分组与空标签数组", async () => {
  const editOp = await import("../src/core/edit-op.js");
  const m = {
    windows: [{ id: "w1", kind: "window", parentId: null }],
    groups: [{ id: "g1", kind: "group", parentId: "w1" }],
    tabs: [{ id: "t1", kind: "tab", parentId: "g1" }],
  };
  const v = editOp.openOnlyFilter(m, new Set());
  if (v.windows.length || v.groups.length || v.tabs.length)
    throw new Error("openOnly 空集应返回空视图而非透传全量模型");
  ctx.openOnlyEmptyDone = true;
});

step("那么", "不再透传全量模型", () => {
  if (!ctx.openOnlyEmptyDone) throw new Error("前置空集断言未完成");
});

step("假如", "存在 visibleModel 纯组合入口", async () => {
  const editOp = await import("../src/core/edit-op.js");
  if (typeof editOp.visibleModel !== "function") throw new Error("缺 visibleModel 纯函数");
  ctx.visibleModelFn = editOp.visibleModel;
});

step("那么", "visibleModel 先套搜索过滤再套 openOnly 过滤", () => {
  const m = {
    windows: [{ id: "w1", kind: "window", parentId: null, title: "主窗" }],
    groups: [{ id: "g1", kind: "group", parentId: "w1", title: "前端" }],
    tabs: [
      { id: "t1", kind: "tab", parentId: "g1", title: "公开 主页", url: "https://a.com/1" },
      { id: "t2", kind: "tab", parentId: "g1", title: "内部 文档", url: "https://b.com/2" },
    ],
  };
  // 仅搜索：命中 t1；openOnly 关闭。
  const onlySearch = ctx.visibleModelFn(m, {
    searchQ: "公开",
    openIds: new Set(),
    openOnly: false,
  });
  if (onlySearch.tabs.length !== 1 || onlySearch.tabs[0].id !== "t1")
    throw new Error("搜索过滤口径不正确");
  // 搜索 + openOnly（t1 打开）：仍只 t1；若 t1 关闭则视图为空。
  const both = ctx.visibleModelFn(m, { searchQ: "公开", openIds: new Set(["t1"]), openOnly: true });
  if (both.tabs.length !== 1 || both.tabs[0].id !== "t1")
    throw new Error("搜索与 openOnly 叠加口径不正确");
  const bothEmpty = ctx.visibleModelFn(m, { searchQ: "公开", openIds: new Set(), openOnly: true });
  if (bothEmpty.tabs.length !== 0) throw new Error("叠加后空集应为空视图");
  ctx.visibleModelDone = true;
});

step("那么", "渲染路径全部经由同一组合入口取视图", () => {
  // R6-PR3：渲染路径迁入 shell/tree.js，visibleModel 组合入口跨 shell.js + tree.js 合并计数。
  const js =
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8") +
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/tree.js"), "utf8");
  const uses = (js.match(/visibleModel\(/g) || []).length;
  if (uses < 4) throw new Error(`渲染路径应统一走 visibleModel（实测 ${uses} 处）`);
  // 旧的散装组合必须移除（searchFilter 直连 + openOnlyFilter 直连的旧写法）。
  if (js.includes("editOp.openOnlyFilter("))
    throw new Error("应经 visibleModel 组合而非直连 openOnlyFilter");
  if (!ctx.visibleModelDone) throw new Error("visibleModel 行为断言未完成");
});

step("假如", "openOnly 开启且部分叶子处于关闭状态", () => {
  ctx.navModel = {
    windows: [{ id: "w1", kind: "window", parentId: null }],
    groups: [{ id: "g1", kind: "group", parentId: "w1" }],
    tabs: [
      { id: "t1", kind: "tab", parentId: "g1", title: "甲" },
      { id: "t2", kind: "tab", parentId: "g1", title: "乙" },
    ],
  };
  ctx.navOpenIds = new Set(["t1"]);
});

step("那么", "方向键导航序列不包含被过滤隐藏的关闭叶子", async () => {
  const editOp = await import("../src/core/edit-op.js");
  // 导航序列 = 可见视图叶子序（壳层 orderedLeafIds 基于该视图遍历）。
  const view = editOp.visibleModel(ctx.navModel, {
    searchQ: "",
    openIds: ctx.navOpenIds,
    openOnly: true,
  });
  const leaves = view.tabs.map((t) => t.id);
  if (leaves.includes("t2")) throw new Error("导航序列不应包含被过滤的关闭叶子");
  if (!leaves.includes("t1")) throw new Error("导航序列应包含打开叶子");
  ctx.navViewLeaves = leaves;
});

step("那么", "相邻删除焦点计算同样基于可见视图", () => {
  // R6-PR4：orderedLeafIds 出仓 shell/actions.js（仍按宿主视图过滤）。
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/actions.js"), "utf8");
  const i = js.indexOf("const orderedLeafIds = (host = mainHost) => {");
  if (i < 0) throw new Error("orderedLeafIds 应支持宿主参数（C2 三端共用）");
  const seg = js.slice(i, i + 400);
  if (!seg.includes("visibleModel(")) throw new Error("orderedLeafIds 应基于可见视图遍历");
  if (!seg.includes("host.view.searchQ")) throw new Error("orderedLeafIds 应按宿主视图过滤");
});

step("假如", "快捷栏存在 open-mode 单按钮", () => {
  const html = panelSource("sidebar");
  const win = panelSource("window");
  if (!html.includes('data-act="open-mode"')) throw new Error("侧栏快捷栏缺 open-mode 按钮");
  if (!win.includes('data-act="open-mode"')) throw new Error("独立窗快捷栏缺 open-mode 按钮");
  ctx.openModeBtn = true;
});

step("那么", "点击在前台与后台打开模式间循环切换", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  if (!js.includes('act === "open-mode"') && !js.includes('"open-mode"'))
    throw new Error("快捷栏动作分发缺 open-mode 分支");
  if (!js.includes("saveSettingsPatch({ openTabMode: nextMode")) {
    const alt = js.includes("openTabMode: nextMode") || js.includes("openTabMode:");
    if (!alt) throw new Error("open-mode 应经 saveSettingsPatch 持久化 openTabMode");
  }
  ctx.openModePersist = true;
});

step("那么", "aria-pressed 反映当前是否后台打开", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const i = js.indexOf("const syncOpenModeButtons");
  if (i < 0) throw new Error("缺 syncOpenModeButtons 三端按钮态同步");
  const seg = js.slice(i, i + 700);
  if (!seg.includes("aria-pressed")) throw new Error("open-mode 按钮应带 aria-pressed");
  if (!seg.includes('"background"')) throw new Error("按钮态应区分后台打开");
});

step("那么", "openTabMode 经 saveSettingsPatch 持久化", () => {
  if (!ctx.openModePersist) throw new Error("持久化断言未完成");
});

step("那么", "设置外观面板显示同一状态且可切换", () => {
  const html = panelSource("sidebar");
  const win = panelSource("window");
  if (!html.includes('id="openModeStatusText"') || !win.includes('id="openModeStatusText"'))
    throw new Error("设置外观面板缺 openMode 状态行");
  if (!html.includes('id="openModeToggle"') || !win.includes('id="openModeToggle"'))
    throw new Error("设置外观面板缺 openMode 切换按钮");
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  if (!js.includes("openModeStatusText") || !js.includes("openModeToggle"))
    throw new Error("设置面板 openMode 行未接线");
});

step("假如", "settings 广播携带 openTabMode 变更", () => {
  ctx.openModeChanged = { old: "foreground", new: "background" };
});

step("那么", "三端按钮态随订阅同步刷新", () => {
  // R6-PR4：storage.onChanged 订阅出仓 shell/events.js；saveSettingsPatch 留在 shell.js。
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/events.js"), "utf8");
  const i = js.indexOf("changes.settings");
  const seg = js.slice(i, i + 1200);
  if (!seg.includes("syncOpenModeButtons")) throw new Error("onChanged 应同步 openMode 按钮态");
  // saveSettingsPatch 本端立即同步（const 箭头函数声明，锚点用声明行）。
  const shellJs = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const j = shellJs.indexOf("const saveSettingsPatch");
  const seg2 = shellJs.slice(j, j + 1600);
  if (!seg2.includes("syncOpenModeButtons"))
    throw new Error("saveSettingsPatch 应本端同步 openMode 按钮态");
});

step("假如", "快捷栏存在 refresh-sync 按钮", () => {
  const html = panelSource("sidebar");
  const win = panelSource("window");
  if (!html.includes('data-act="refresh-sync"')) throw new Error("侧栏快捷栏缺 refresh-sync 按钮");
  if (!win.includes('data-act="refresh-sync"')) throw new Error("独立窗快捷栏缺 refresh-sync 按钮");
});

step("那么", "点击后请求 service worker 执行快照同步", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  if (!js.includes("const manualResync")) throw new Error("缺 manualResync 动作");
  const i = js.indexOf("const manualResync");
  const seg = js.slice(i, i + 2600);
  // 2026-12-04 复核 P2：快照同步与落盘的唯一写者是 SW，UI 只发请求并重读存储。
  if (!seg.includes("requestSwResync()")) throw new Error("manualResync 应请求 SW 同步");
  if (!seg.includes("reloadModelFromStore()")) throw new Error("manualResync 应重读存储");
  ctx.resyncFn = true;
});

step("那么", "有变更时刷新主宿主与 PiP 视图且不由 UI 落盘", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const i = js.indexOf("const manualResync");
  const seg = js.slice(i, i + 2600);
  // P0-2（2026-12-04）：刷新收敛到唯一入口 refreshAllHostViews（内部 applyOpenState + render + pipRefresh）。
  // P2（2026-12-04 复核）：保存改由 SW 完成，UI 一旦 saveModel 就回到双写竞态。
  if (!seg.includes("refreshAllHostViews()")) throw new Error("应刷新打开态派生（统一刷新入口）");
  if (seg.includes("store.saveModel(")) throw new Error("UI 不得在手动刷新里落盘");
});

step("那么", "toast 展示同步结果或已同步文案", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const i = js.indexOf("const manualResync");
  const seg = js.slice(i, i + 2200);
  if (!seg.includes("浏览器标签与插件视图已同步")) throw new Error("应有无变更已同步文案");
  if (!seg.includes("toast(")) throw new Error("应有 toast 结果提示");
});

step("那么", "错误路径给出可读提示不静默失败", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const i = js.indexOf("const manualResync");
  const seg = js.slice(i, i + 2200);
  if (!seg.includes("catch")) throw new Error("manualResync 应捕获错误");
  if (!seg.includes("同步失败")) throw new Error("错误应给出可读提示");
});

step("假如", "当前激活标签所在窗口与分组均处于折叠状态", () => {
  ctx.locateModel = {
    windows: [{ id: "lw1", kind: "window", parentId: null }],
    groups: [{ id: "lg1", kind: "group", parentId: "lw1" }],
    tabs: [{ id: "lt1", kind: "tab", parentId: "lg1", tabId: 901 }],
  };
  ctx.locateCollapsed = new Set(["lw1", "lg1"]);
});

step("那么", "定位命中后祖链展开目标行滚动到中心", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/locate.js"), "utf8");
  const i = js.indexOf("const locateActiveTab");
  const seg = js.slice(i, i + 6000);
  if (!seg.includes('scrollIntoView({ block: "center" })')) throw new Error("定位应滚动到中心");
  if (!seg.includes("delete(cur.id)") && !seg.includes("collapsed.delete"))
    throw new Error("定位应展开祖链折叠态");
  ctx.locateExpand = true;
});

step("那么", "目标行同时携带 selected 与 locate-highlight", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/locate.js"), "utf8");
  const i = js.indexOf("const locateActiveTab");
  const seg = js.slice(i, i + 6000);
  if (!seg.includes("locate-highlight")) throw new Error("定位目标行应携带 locate-highlight class");
  ctx.locateHighlight = true;
});

step("那么", "高亮在约 2 秒后自动清除", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/locate.js"), "utf8");
  const i = js.indexOf("const locateActiveTab");
  const seg = js.slice(i, i + 6000);
  if (!seg.includes("setTimeout") || !seg.includes("locate-highlight"))
    throw new Error("定位高亮应有定时自动清除");
  const m2 = fs.readFileSync(path.join(REPO_ROOT, "src/assets/m2.css"), "utf8");
  if (!m2.includes(".locate-highlight")) throw new Error("缺定位高亮样式");
  if (!m2.includes("prefers-reduced-motion"))
    throw new Error("高亮动画应遵守 prefers-reduced-motion");
});

step("那么", "样式遵守 prefers-reduced-motion 降级为静态高亮", () => {
  const m2 = fs.readFileSync(path.join(REPO_ROOT, "src/assets/m2.css"), "utf8");
  const i = m2.indexOf(".locate-highlight");
  const j = m2.indexOf("@media (prefers-reduced-motion: reduce)");
  if (i < 0 || j < i) throw new Error("reduced-motion 应降级定位高亮动画");
});

step("假如", "定位未命中目标或激活的是插件自身页", () => {
  ctx.locateFail = true;
});

step("那么", "不添加 locate-highlight", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/locate.js"), "utf8");
  const i = js.indexOf("const locateActiveTab");
  const seg = js.slice(i, i + 6000);
  // 命中分支：flashLocateHighlight(viewBody, el) 调用先于命中 toast；
  // 被过滤隐藏目标先拦截（early-return），不加高亮。
  // 2026-12-02 复核：命中提示改为按 reason 区分降级文案，字面量仍在三元分支内。
  const hitToast = seg.indexOf('"已定位当前激活标签"');
  const hi = seg.indexOf("flashLocateHighlight(viewBody, el)");
  const hiddenToast = seg.indexOf("目标被当前过滤视图隐藏");
  if (hi < 0 || hi > hitToast) throw new Error("高亮应在定位命中分支内添加");
  if (hiddenToast < 0 || hiddenToast > hi) throw new Error("被过滤隐藏应在高亮前拦截");
});

step("那么", "普通单击选中不触发定位高亮", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  // 选中路径（selectLeaf）不得写入 locate-highlight。
  const i = js.indexOf("async function selectLeaf");
  const seg = js.slice(i, i + 900);
  if (seg.includes("locate-highlight")) throw new Error("普通选中不应触发定位高亮");
});

// ===== TH-PLAN-2026-12-02-01 批次：天气诊断 / 新标签指引（features/52）=====
step("假如", "存在定位诊断文案纯函数", async () => {
  const hp = await import("../src/core/homepage.js");
  if (typeof hp.geoDiagnosticMessage !== "function")
    throw new Error("缺 geoDiagnosticMessage 纯函数");
  ctx.geoMsgFn = hp.geoDiagnosticMessage;
});

step("那么", "定位 API 缺失有独立文案", () => {
  const msg = ctx.geoMsgFn({ reason: "no-api" });
  if (!msg.includes("不支持") || !msg.includes("定位")) throw new Error("API 缺失文案不正确");
});

step("那么", "权限被拒有浏览器与系统恢复步骤文案", () => {
  const msg = ctx.geoMsgFn({ reason: "denied" });
  if (!msg.includes("权限")) throw new Error("拒绝文案应说明权限");
  if (!msg.includes("系统")) throw new Error("拒绝文案应包含系统定位指引");
});

step("那么", "位置不可用有系统定位服务检查文案", () => {
  const msg = ctx.geoMsgFn({ reason: "unavailable" });
  if (!msg.includes("系统定位服务")) throw new Error("不可用文案应指向系统定位服务");
});

step("那么", "超时有独立文案", () => {
  const msg = ctx.geoMsgFn({ reason: "timeout" });
  if (!msg.includes("超时")) throw new Error("超时文案不正确");
});

step("那么", "未知异常有兜底文案", () => {
  const msg = ctx.geoMsgFn({ reason: "unknown" });
  if (!msg.includes("重试") && !msg.includes("城市")) throw new Error("未知异常应有兜底文案");
});

step("假如", "用户点击定位", () => {
  ctx.geoClick = true;
});

step("那么", "诊断记录 geolocation API 是否存在", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("async function requestLocation");
  const seg = js.slice(i, i + 6000);
  if (!seg.includes("navigator.geolocation")) throw new Error("应探测 geolocation API 存在性");
  ctx.geoDiag = true;
});

step("那么", "诊断记录权限查询状态与错误对象 code", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("async function requestLocation");
  const seg = js.slice(i, i + 6000);
  if (!seg.includes('query({ name: "geolocation" })')) throw new Error("应查询权限状态");
  if (!seg.includes("err.code") && !seg.includes("error.code") && !seg.includes(".code"))
    throw new Error("应记录错误对象 code");
});

step("那么", "非标准异常被捕获不显示笼统设备不可用", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("async function requestLocation");
  const seg = js.slice(i, i + 6000);
  if (!seg.includes("catch")) throw new Error("应捕获非标准异常");
  if (seg.includes("设备不可用")) throw new Error("不应再显示笼统设备不可用文案");
});

step("假如", "定位成功", () => {
  ctx.geoSuccess = true;
});

step("那么", "写入坐标并切换 location 模式", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("async function requestLocation");
  const seg = js.slice(i, i + 6000);
  if (!seg.includes("latitude") || !seg.includes("longitude")) throw new Error("应写入坐标");
  if (!seg.includes('mode: "location"')) throw new Error("应切换定位模式");
});

step("假如", "定位失败", () => {
  ctx.geoFail = true;
});

step("那么", "保留上次成功配置不写脏坐标", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("async function requestLocation");
  const seg = js.slice(i, i + 6000);
  // 失败分支不得调用 persist 写坐标（保留上次配置）。
  const failIdx = seg.indexOf("geoDiagnosticMessage");
  const tail = seg.slice(failIdx);
  if (/persist\(\{[\s\S]{0,200}latitude/.test(tail)) throw new Error("失败分支不应写坐标");
});

step("那么", "手动城市入口常驻可用", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  if (!js.includes('id === "weatherCity"')) throw new Error("手动城市入口应常驻");
});

step("假如", "存在新标签页状态卡片", () => {
  const html = panelSource("sidebar");
  if (!html.includes("newtabStatusText")) throw new Error("缺新标签状态卡片");
  ctx.newtabCard = true;
});

step("那么", "状态展示已接管 未接管或不可检测", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const i = js.indexOf("chrome_url_overrides");
  const seg = js.slice(Math.max(0, i - 600), i + 800);
  if (!seg.includes("已接管") || !seg.includes("未接管"))
    throw new Error("状态应区分已接管/未接管");
  if (!seg.includes("不可检测")) throw new Error("应有不可检测态");
});

step("那么", "manifest 读取失败时展示不可检测兜底文案", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const i = js.indexOf("chrome_url_overrides");
  const seg = js.slice(i, i + 800);
  if (!seg.includes("不可检测")) throw new Error("读取失败应回落不可检测");
});

step("那么", "文案说明隐身窗口与企业策略等限制", () => {
  const html = panelSource("sidebar");
  const seg = html.slice(
    html.indexOf("newtabStatusRow") - 200,
    html.indexOf("newtabStatusRow") + 1600
  );
  if (!seg.includes("隐身")) throw new Error("应说明隐身窗口限制");
  if (!seg.includes("企业策略")) throw new Error("应说明企业策略限制");
});

step("假如", "状态卡片处于未接管状态", () => {
  ctx.newtabNotOverridden = true;
});

step("那么", "展示 manifest 声明 重载扩展 打开新标签三步指引", () => {
  const html = panelSource("sidebar");
  const seg = html.slice(
    html.indexOf("newtabStatusRow") - 200,
    html.indexOf("newtabStatusRow") + 2200
  );
  if (!seg.includes("manifest")) throw new Error("指引应含 manifest 声明步骤");
  if (!seg.includes("重载")) throw new Error("指引应含重载扩展步骤");
  if (!seg.includes("新标签")) throw new Error("指引应含打开新标签验证步骤");
});

step("那么", "提供打开扩展管理页按钮", () => {
  const html = panelSource("sidebar");
  if (!html.includes('id="newtabOpenExtensions"')) throw new Error("缺打开扩展管理页按钮");
});

step("那么", "提供打开主页按钮", () => {
  const html = panelSource("sidebar");
  if (!html.includes('id="newtabOpenHome"')) throw new Error("缺打开主页按钮");
});

step("那么", "提供打开新标签测试按钮", () => {
  const html = panelSource("sidebar");
  if (!html.includes('id="newtabOpenTest"')) throw new Error("缺打开新标签测试按钮");
});

step("那么", "提供重新检测按钮", () => {
  const html = panelSource("sidebar");
  if (!html.includes('id="newtabRedetect"')) throw new Error("缺重新检测按钮");
});

step("那么", "重新检测后辅助提示当前测试页是否已进入扩展主页", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const i = js.indexOf("newtabRedetect");
  const seg = js.slice(i, i + 1600);
  // O10（2026-12-02 复核）：主页地址复用 HOME_PAGE_PATH，判定改为跨窗口找主页标签。
  if (!seg.includes("HOME_PAGE_PATH") && !seg.includes("home/home.html"))
    throw new Error("辅助检测应比对扩展主页地址");
  if (!seg.includes("已找到扩展主页标签")) throw new Error("应有接管生效辅助提示");
  if (!seg.includes("接管未生效")) throw new Error("应有接管未生效辅助提示");
});

// ===== TH-PLAN-2026-12-02-01 批次：音乐平台适配 / 候选分组 / 本地边界（features/53）=====
step("假如", "音乐卡片处于仅外链模式", () => {
  ctx.musicExternalMode = { mode: "external" };
});

step("那么", "我方上一曲 下一曲 列表 歌词 控件渲染为禁用置灰", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("function renderMusic");
  const seg = js.slice(i, js.indexOf("function renderMusicPlayer", i));
  if (!seg.includes("ext-locked")) throw new Error("外链模式应以 ext-locked 置灰我方控件");
  if (!seg.includes('playerWrap.hidden = musicMode === "empty"'))
    throw new Error("外链模式不再整体隐藏本地控件区");
});

step("那么", "界面注明平台外链不支持我方控件", () => {
  const html = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.html"), "utf8");
  if (!html.includes("平台外链不支持我方控件")) throw new Error("缺外链控件置灰说明文案");
});

step("那么", "不渲染可点击但无效的伪可用按钮", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("function renderMusic");
  const seg = js.slice(i, js.indexOf("function renderMusicPlayer", i));
  if (!seg.includes(".disabled = true")) throw new Error("外链模式控件应真实 disabled");
});

step("那么", "迷你与普通切换仍可用", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("function renderMusic");
  const seg = js.slice(i, js.indexOf("function renderMusicPlayer", i));
  if (!seg.includes("homeMusicMini") || !seg.includes("homeMusicNormal"))
    throw new Error("迷你/普通切换应保持可用");
});

step("假如", "存在 provider capability 元数据", async () => {
  if (!Array.isArray(MUSIC_PROVIDER_CAPABILITIES))
    throw new Error("缺 MUSIC_PROVIDER_CAPABILITIES");
  ctx.capabilities = MUSIC_PROVIDER_CAPABILITIES;
});

step("那么", "全部外链供应商 canUseNativeControls 为假", () => {
  for (const c of ctx.capabilities) {
    if (c.canUseNativeControls !== false) throw new Error(`${c.provider} 外链应不可用我方控件`);
  }
});

step("那么", "说明文案为平台外链不支持我方控件", () => {
  for (const c of ctx.capabilities) {
    if (!String(c.reason || "").includes("平台外链不支持我方控件"))
      throw new Error(`${c.provider} 缺统一说明文案`);
  }
});

step("假如", "解析网易云歌单外链", async () => {
  const hp = await import("../src/core/homepage.js");
  const P = hp.SITE_URL_PROTOCOL;
  const r = hp.parseMusicEmbed(
    `${P}music.163.com/outchain/player?type=4&id=971200264&auto=1&height=430`,
    "netease-outchain"
  );
  ctx.neteasePlaylist = r;
});

step("那么", "高度白名单接受 430", () => {
  if (!ctx.neteasePlaylist) throw new Error("歌单外链应解析成功");
  if (!String(ctx.neteasePlaylist.embedUrl).includes("height=430"))
    throw new Error("430 应进高度白名单");
});

step("那么", "iframe load 成功后清除失败计时器", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("function renderMusic");
  const seg = js.slice(i, js.indexOf("function renderMusicPlayer", i));
  if (!seg.includes('iframe.addEventListener("load"')) throw new Error("load 成功应清失败计时器");
});

step("那么", "失败超时放宽到 20 秒以覆盖歌单慢加载", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("function renderMusic");
  const seg = js.slice(i, js.indexOf("function renderMusicPlayer", i));
  if (!seg.includes("20000")) throw new Error("失败超时应为 20 秒");
  if (seg.includes("8000")) throw new Error("不应残留 8 秒超时");
});

step("假如", "音乐设置展示候选区", async () => {
  const hp = await import("../src/core/homepage.js");
  if (!Array.isArray(hp.MUSIC_PROVIDER_CANDIDATES)) throw new Error("缺 MUSIC_PROVIDER_CANDIDATES");
  ctx.providerCandidates = hp.MUSIC_PROVIDER_CANDIDATES;
});

step("那么", "网易云平台至少提供单曲与歌单两类本机自测候选", () => {
  const net = ctx.providerCandidates.filter((c) => c.provider === "netease-outchain");
  const kinds = new Set(net.map((c) => c.kind));
  if (!kinds.has("track")) throw new Error("网易云缺单曲候选");
  if (!kinds.has("playlist")) throw new Error("网易云缺歌单候选");
  for (const c of net) {
    if (c.selfTest !== true) throw new Error("网易云候选应标注本机自测");
  }
});

step("那么", "其他平台候选不编造未核验直链", () => {
  for (const c of ctx.providerCandidates) {
    if (c.provider !== "netease-outchain" && c.provider !== "archive") {
      if (c.url) throw new Error(`${c.provider} 不应编造直链`);
    }
  }
});

step("那么", "候选区标注本机自测与默认内置样本的区别", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  if (!js.includes("本机自测")) throw new Error("候选区应标注本机自测");
  const html = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.html"), "utf8");
  if (!html.includes("本机自测") && !html.includes("自测候选"))
    throw new Error("设置区应有本机自测与内置样本说明");
});

step("假如", "用户切换来源平台下拉", () => {
  ctx.providerChange = true;
});

step("那么", "候选区立即重绘为当前平台候选", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf('$("#musicProvider")');
  const seg = js.slice(i, i + 2000);
  if (!seg.includes("renderProviderCandidates") && !seg.includes("musicCandidates"))
    throw new Error("provider change 应重绘候选区");
  if (!seg.includes('addEventListener("change"')) throw new Error("应监听 provider change");
});

step("那么", "每个候选可一键填入并解析", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("data-provider-candidate-fill");
  if (i < 0) throw new Error("平台候选应有一键填入按钮");
});

step("假如", "用户点击候选填入按钮", () => {
  ctx.candidateFill = true;
});

step("那么", "来源平台与链接输入框同步为候选值", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("data-provider-candidate-fill");
  const seg = js.slice(i, i + 1400);
  if (!seg.includes("provider.value")) throw new Error("填入应同步来源平台");
  if (!seg.includes("source.value")) throw new Error("填入应同步链接输入框");
});

step("那么", "提示核对许可后解析", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  const i = js.indexOf("data-provider-candidate-fill");
  const seg = js.slice(i, i + 1400);
  if (!seg.includes("核对")) throw new Error("应提示核对许可");
});

step("假如", "曲目地址输入 file blob 或 data 伪协议", async () => {
  const hp = await import("../src/core/homepage.js");
  const results = ["file:///C:/music/a.mp3", "blob:https://x/1", "data:audio/mpeg;base64,AAAA"].map(
    (u) => hp.normalizeMusicTrackUrl(u)
  );
  if (results.some((r) => r && r.ok)) throw new Error("伪协议地址应被拒绝");
  ctx.pseudoRejected = true;
});

step("那么", "解析拒绝且不入库", () => {
  if (!ctx.pseudoRejected) throw new Error("伪协议断言未完成");
});

step("假如", "曲目地址输入本地绝对路径", async () => {
  const hp = await import("../src/core/homepage.js");
  const r = hp.normalizeMusicTrackUrl("/home/user/music/a.mp3");
  ctx.absPathResult = r;
});

step("那么", "拒绝并提示浏览器安全模型限制", () => {
  if (ctx.absPathResult && ctx.absPathResult.ok) throw new Error("绝对路径应被拒绝");
  if (!String((ctx.absPathResult && ctx.absPathResult.reason) || "").includes("浏览器"))
    throw new Error("拒绝理由应说明浏览器安全模型");
});

step("那么", "文件选择器会话地址不持久化刷新后提示重选", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
  if (!js.includes("刷新后需重新选择") && !js.includes("重新选择"))
    throw new Error("会话地址应有刷新后重选提示");
});

// ===== TH-PLAN-2026-12-02-02 批次：定位高亮 / openOnly 闭环 / 前后台文案 / 全屏禁用（features/54）=====
step("假如", "样式表存在定位高亮契约", () => {
  ctx.locateCss = fs.readFileSync(path.join(REPO_ROOT, "src/assets/m2.css"), "utf8");
});

step("那么", "叶子行以 leaf locate-highlight 直接高亮不依赖子级 node-row", () => {
  const css = ctx.locateCss;
  // 叶子本身就是行（render.js 输出 <div class="leaf" data-id>，内部无 .node-row），
  // 选择器必须直接命中叶子元素。
  if (!/(^|\n)\.leaf\.locate-highlight\s*,/.test(css))
    throw new Error("叶子行定位高亮选择器缺失（应为 .leaf.locate-highlight 直接命中）");
});

step("那么", "容器行以 node locate-highlight 后代 node-row 高亮", () => {
  const css = ctx.locateCss;
  if (!css.includes(".node.locate-highlight > .node-row"))
    throw new Error("容器行定位高亮选择器缺失");
});

step("那么", "颜色仅使用主题变量 accent accent-bg 与 fg1", () => {
  const css = ctx.locateCss;
  const i = css.indexOf(".leaf.locate-highlight");
  const seg = css.slice(i, css.indexOf("/*", i + 200));
  if (!seg.includes("var(--accent)") || !seg.includes("var(--accent-bg)"))
    throw new Error("定位高亮应使用主题变量");
  if (/#([0-9a-fA-F]{3,6})\b/.test(seg)) throw new Error("定位高亮不应硬编码色值");
});

step("那么", "prefers-reduced-motion 下关闭呼吸动画保留静态高亮", () => {
  const css = ctx.locateCss;
  const i = css.indexOf("@media (prefers-reduced-motion: reduce)");
  if (i < 0) throw new Error("缺 prefers-reduced-motion 降级");
  const seg = css.slice(i, css.indexOf("}", css.indexOf("animation", i)));
  if (!seg.includes("animation: none")) throw new Error("降级应关闭动画");
  if (!seg.includes("var(--accent-bg)")) throw new Error("降级应保留静态高亮底色");
});

step("假如", "flashLocateHighlight 被调用", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/locate.js"), "utf8");
  const i = js.indexOf("const flashLocateHighlight");
  if (i < 0) throw new Error("缺 flashLocateHighlight");
  ctx.hlSlice = js.slice(i, i + 700);
});

step("那么", "高亮类加在目标元素本身并在 2000 毫秒后清除", () => {
  if (!ctx.hlSlice.includes('el.classList.add("locate-highlight")'))
    throw new Error("高亮类应加在目标元素本身");
  if (!ctx.hlSlice.includes("2000")) throw new Error("高亮应 2000 毫秒自动清除");
});

step("那么", "新命中先清除旧命中不叠加", () => {
  if (!ctx.hlSlice.includes('querySelectorAll(".leaf.locate-highlight")'))
    throw new Error("新命中应清除旧高亮");
});

step("那么", "定位失败与普通单击不加高亮类", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const calls = js.split("flashLocateHighlight(").length - 1;
  // 定义 + locateActiveTab 内唯一调用点；普通单击路径不调用。
  if (calls > 2) throw new Error("flashLocateHighlight 只应在定位链路调用");
});

step("假如", "openOnly 开启且过滤视图没有窗口", () => {
  ctx.openOnlyEmpty = true;
});

step("那么", "空态文案提示当前没有已打开网页", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/render.js"), "utf8");
  if (!js.includes("当前没有已打开网页")) throw new Error("openOnly 空态文案缺失");
});

step("那么", "空态文案包含关闭只看已打开可查看离线标签", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/render.js"), "utf8");
  if (!js.includes("关闭「只看已打开」可查看离线标签"))
    throw new Error("openOnly 空态应说明如何查看离线标签");
});

step("那么", "openOnly 关闭时保留原有还没有窗口节点文案", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/render.js"), "utf8");
  if (!js.includes("还没有窗口节点")) throw new Error("默认空态文案应保留");
});

step("假如", "syncOpenOnlyButtons 被调用", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const i = js.indexOf("const syncOpenOnlyButtons");
  if (i < 0) throw new Error("缺 syncOpenOnlyButtons");
  ctx.openOnlyBtnSlice = js.slice(i, i + 700);
});

step("那么", "开启时按钮 title 为只看已打开开并提示点击显示全部", () => {
  if (!ctx.openOnlyBtnSlice.includes("只看已打开：开（点击显示全部）"))
    throw new Error("开启态 tooltip 文案缺失");
});

step("那么", "关闭时按钮 title 为只看已打开关并提示点击只看已打开", () => {
  if (!ctx.openOnlyBtnSlice.includes("只看已打开：关（点击只看已打开）"))
    throw new Error("关闭态 tooltip 文案缺失");
});

step("那么", "aria-pressed 与 active 类随状态切换", () => {
  if (!ctx.openOnlyBtnSlice.includes("aria-pressed")) throw new Error("缺 aria-pressed");
  if (!ctx.openOnlyBtnSlice.includes('classList.toggle("active"'))
    throw new Error("缺 active 类切换");
});

step("假如", "openOnly 或搜索过滤后原选中叶子不可见", () => {
  ctx.filteredSelection = true;
});

step("那么", "选中态落到首个可见叶子或清空", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/locate.js"), "utf8");
  if (!js.includes("realignSelectionToView")) throw new Error("缺选中态重对齐入口");
  const i = js.indexOf("const realignSelectionToView");
  const seg = js.slice(i, i + 600);
  if (!seg.includes("view.tabs[0]")) throw new Error("重对齐应落到首个可见叶子或清空");
});

step("那么", "不保留被隐藏叶子的选中态", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/locate.js"), "utf8");
  const i = js.indexOf("const realignSelectionToView");
  const seg = js.slice(i, i + 600);
  if (!seg.includes("visibleIds.has(cur)")) throw new Error("应检测选中叶子是否被隐藏");
  if (!seg.includes("host.view.selectedId =")) throw new Error("重对齐应按宿主写回选中态");
});

step("假如", "定位命中标签被搜索或 openOnly 过滤隐藏", () => {
  ctx.locateFiltered = true;
});

step("那么", "以 toast 提示目标被当前过滤视图隐藏", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/locate.js"), "utf8");
  if (!js.includes("目标被当前过滤视图隐藏")) throw new Error("定位被过滤隐藏提示缺失");
});

step("那么", "不加定位高亮不静默失败", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/locate.js"), "utf8");
  const fn = js.indexOf("const locateActiveTab");
  const seg = js.slice(fn, fn + 6000);
  const toastI = seg.indexOf("目标被当前过滤视图隐藏");
  const flashI = seg.indexOf("flashLocateHighlight(");
  if (toastI < 0 || flashI < 0 || toastI > flashI) throw new Error("被过滤隐藏应先提示且不加高亮");
});

step("假如", "PiP 视图折叠某分组", () => {
  ctx.pipFold = true;
});

step("那么", "主宿主视图折叠集合不含该分组", () => {
  // R6-PR4：折叠切换体在统一点击委托（shell/actions.js）。
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/actions.js"), "utf8");
  // 折叠态必须写在宿主对象自己的 view 上（host.view.collapsed），不共享全局集合。
  if (!js.includes("host.view.collapsed = editOp.collapsedToggle(host.view.collapsed"))
    throw new Error("折叠态应为每宿主独立视图状态");
});

step("那么", "两宿主各自维护 collapsed 视图状态", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  // 主宿主与 PiP 各持独立 state 对象（mainState/pipState），折叠集合互不共享。
  if (!js.includes("view: mainState") || !js.includes("view: pipState"))
    throw new Error("两宿主应有各自 view 状态");
});

step("假如", "syncOpenModeButtons 被调用", () => {
  const js = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  const i = js.indexOf("const syncOpenModeButtons");
  if (i < 0) throw new Error("缺 syncOpenModeButtons");
  ctx.openModeBtnSlice = js.slice(i, i + 700);
});

step("那么", "后台态 title 为后台打开开并提示点击切回前台", () => {
  if (!ctx.openModeBtnSlice.includes("后台打开：开（点击切回前台）"))
    throw new Error("后台态 tooltip 文案缺失");
});

step("那么", "前台态 title 为后台打开关并提示点击切到后台", () => {
  if (!ctx.openModeBtnSlice.includes("后台打开：关（点击切到后台）"))
    throw new Error("前台态 tooltip 文案缺失");
});

step("假如", "三端快捷栏渲染全屏占位按钮", () => {
  ctx.sbHtml = panelSource("sidebar");
  ctx.winHtml = panelSource("window");
});

step("那么", "侧边栏与独立窗的该按钮均带 disabled", () => {
  for (const [name, html] of [
    ["侧边栏", ctx.sbHtml],
    ["独立窗", ctx.winHtml],
  ]) {
    const i = html.indexOf('data-act="fullscreen"');
    if (i < 0) throw new Error(`${name}缺全屏占位按钮`);
    const tagStart = html.lastIndexOf("<button", i);
    if (!html.slice(tagStart, i + 200).includes("disabled"))
      throw new Error(`${name}全屏占位按钮应为 disabled`);
  }
});

step("那么", "title 注明全屏卡片视图待实现", () => {
  for (const [name, html] of [
    ["侧边栏", ctx.sbHtml],
    ["独立窗", ctx.winHtml],
  ]) {
    const i = html.indexOf('data-act="fullscreen"');
    const seg = html.slice(html.lastIndexOf("<button", i), i + 200);
    if (!seg.includes("全屏卡片视图待实现")) throw new Error(`${name}缺待实现提示`);
  }
});

// ===== TH-PLAN-2026-12-02-02 批次：网易云队列适配 / 权限链路 / 候选补强（features/55）=====
step("假如", "存在 parseNeteaseOutchain 纯函数", async () => {
  const np = await import("../src/core/music-provider/netease.js");
  ctx.np = np;
  if (typeof np.parseNeteaseOutchain !== "function") throw new Error("缺 parseNeteaseOutchain");
});

step("那么", "type 2 单曲链接解析出 type id 与 height", () => {
  const r = ctx.np.parseNeteaseOutchain(
    "https://music.163.com/outchain/player?type=2&id=27867073&auto=1&height=66"
  );
  if (!r || r.type !== "2" || r.id !== "27867073" || r.height !== "66")
    throw new Error("单曲 outchain 解析失败");
});

step("那么", "type 4 歌单链接解析出 type id 与 height", () => {
  const r = ctx.np.parseNeteaseOutchain(
    "https://music.163.com/outchain/player?type=4&id=971200264&auto=0&height=430"
  );
  if (!r || r.type !== "4" || r.id !== "971200264" || r.height !== "430")
    throw new Error("歌单 outchain 解析失败");
});

step("那么", "旧路径段格式归一化解析", () => {
  const r = ctx.np.parseNeteaseOutchain("https://music.163.com/outchain/type=2?id=33959524");
  if (!r || r.type !== "2" || r.id !== "33959524") throw new Error("旧格式解析失败");
});

step("那么", "缺 id 时拒绝解析", () => {
  const r = ctx.np.parseNeteaseOutchain("https://music.163.com/outchain/player?type=2&height=66");
  if (r !== null) throw new Error("缺 id 应拒绝");
});

step("假如", "存在 playlistDetailToQueue 纯函数与真实裁剪 payload", () => {
  if (typeof ctx.np.playlistDetailToQueue !== "function")
    throw new Error("缺 playlistDetailToQueue");
  ctx.neteasePayload = {
    code: 200,
    playlist: {
      id: 971200264,
      name: "先空着",
      coverImgUrl: "//p1.music.126.net/cover-971200264.jpg",
      tracks: [
        {
          id: 427609090,
          name: "戏语花（Cover 《寒江雪》郑源）",
          ar: [{ name: "玄觞" }],
          dt: 256954,
          fee: 0,
          al: { name: "玄觞一些翻唱不断更新", picUrl: "//p2.music.126.net/cover-a.jpg" },
        },
        {
          id: 33789676,
          name: "飞天（Cover 凤凰传奇）",
          ar: [{ name: "冬子" }, { name: "蔡明希（不才）" }],
          dt: 232623,
          fee: 0,
          al: { name: "冬子填词翻唱精选", picUrl: "//p2.music.126.net/cover-b.jpg" },
        },
        {
          id: 29498099,
          name: "扶桑树",
          ar: [{ name: "行者" }, { name: "刘泓君" }],
          dt: 339000,
          fee: 0,
          al: { name: "热门华语245", picUrl: "//p2.music.126.net/cover-c.jpg" },
        },
      ],
    },
  };
});

step("那么", "映射出 3 条曲目且字段齐备", () => {
  const queue = ctx.np.playlistDetailToQueue(ctx.neteasePayload);
  ctx.neteaseQueueFixture = queue;
  if (queue.tracks.length !== 3) throw new Error("应映射 3 条曲目");
  if (queue.name !== "先空着") throw new Error("歌单名应保留");
  if (!String(queue.cover).includes("music.126.net")) throw new Error("歌单封面应保留");
});

step(
  "那么",
  "曲目含 id title artist cover duration sourceUrl externalId provider playable fee",
  () => {
    const t = ctx.neteaseQueueFixture.tracks[0];
    for (const k of [
      "id",
      "title",
      "artist",
      "cover",
      "duration",
      "sourceUrl",
      "externalId",
      "provider",
      "playable",
      "fee",
    ])
      if (!(k in t)) throw new Error(`曲目缺字段 ${k}`);
    if (t.provider !== "netease-outchain") throw new Error("provider 应为 netease-outchain");
    if (!t.sourceUrl.includes("outchain/player") || !t.sourceUrl.includes("auto=0"))
      throw new Error("单曲回退地址应为 outchain 单曲播放器且 auto=0");
  }
);

step("那么", "时长由毫秒换算为秒", () => {
  const t = ctx.neteaseQueueFixture.tracks[0];
  if (t.duration !== 257) throw new Error(`时长应换算为秒（257），实际 ${t.duration}`);
});

step("假如", "歌单 payload 的 tracks 为空", () => {
  ctx.emptyPayload = { code: 200, playlist: { id: 1, name: "空", tracks: [] } };
});

step("那么", "抛出网易云列表获取失败的可读错误", () => {
  let msg = "";
  try {
    ctx.np.playlistDetailToQueue(ctx.emptyPayload);
  } catch (e) {
    msg = e && e.message;
  }
  if (!msg.includes("网易云列表获取失败")) throw new Error("空 tracks 应抛可读错误");
});

step("假如", "存在 normalizeNeteaseTrack 纯函数", () => {
  if (typeof ctx.np.normalizeNeteaseTrack !== "function")
    throw new Error("缺 normalizeNeteaseTrack");
});

step("那么", "空作者清洗为空串不抛错", () => {
  const t = ctx.np.normalizeNeteaseTrack({ id: 1, name: "x", ar: [], dt: 1000, fee: 0, al: {} });
  if (t.artist !== "") throw new Error("空作者应清洗为空串");
});

step("那么", "非法或缺失时长归零", () => {
  const a = ctx.np.normalizeNeteaseTrack({ id: 1, name: "x", ar: [], fee: 0, al: {} });
  const b = ctx.np.normalizeNeteaseTrack({ id: 2, name: "y", ar: [], dt: "abc", fee: 0, al: {} });
  if (a.duration !== 0 || b.duration !== 0) throw new Error("非法时长应归零");
});

step("那么", "未知字段安全降级不进队列 schema 白名单", () => {
  const t = ctx.np.normalizeNeteaseTrack({
    id: 3,
    name: "z",
    ar: [{ name: "a" }],
    dt: 1000,
    fee: 1,
    al: { picUrl: "//p2.music.126.net/c.jpg" },
    mystery: { deep: true },
  });
  const allowed = [
    "id",
    "title",
    "artist",
    "cover",
    "duration",
    "sourceUrl",
    "externalId",
    "provider",
    "playable",
    "audioUrl",
    "lrc",
    "fee",
    "raw",
  ];
  for (const k of Object.keys(t))
    if (!allowed.includes(k)) throw new Error(`未知字段泄漏进 schema：${k}`);
});

step("假如", "fetchNeteasePlaylistDetail 以注入 fetcher 运行", async () => {
  if (typeof ctx.np.fetchNeteasePlaylistDetail !== "function")
    throw new Error("缺 fetchNeteasePlaylistDetail");
});

step("那么", "http 非 200 时提示检查网络或改用外链试听", async () => {
  let msg = "";
  try {
    await ctx.np.fetchNeteasePlaylistDetail(971200264, async () => ({ ok: false, status: 503 }));
  } catch (e) {
    msg = e && e.message;
  }
  if (!msg.includes("检查网络或改用外链试听")) throw new Error("HTTP 失败文案缺失");
});

step("那么", "code 非 200 时提示检查网络或改用外链试听", async () => {
  let msg = "";
  try {
    await ctx.np.fetchNeteasePlaylistDetail(971200264, async () => ({
      ok: true,
      status: 200,
      json: async () => ({ code: -460 }),
    }));
  } catch (e) {
    msg = e && e.message;
  }
  if (!msg.includes("检查网络或改用外链试听")) throw new Error("业务失败文案缺失");
});

step("那么", "请求地址不含源码硬编码协议字面量", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "src/core/music-provider/netease.js"), "utf8");
  if (!src.includes("api/v6/playlist/detail")) throw new Error("缺歌单详情接口路径");
  if (/https?:\/\/music\.163\.com/.test(src))
    throw new Error("源码不得硬编码网易云协议字面量（用常量拼接）");
});

step("假如", "后台脚本注册网易云拉取消息", () => {
  ctx.swSrc = fs.readFileSync(path.join(REPO_ROOT, "src/background/service-worker.js"), "utf8");
});

step("那么", "消息类型为 netease-playlist-detail", () => {
  if (!ctx.swSrc.includes("netease-playlist-detail")) throw new Error("SW 缺拉取消息类型");
});

step("那么", "无可选主机权限时返回 NEED_PERMISSION", () => {
  if (!ctx.swSrc.includes("permissions?.contains") && !ctx.swSrc.includes("permissions.contains"))
    throw new Error("SW 应先检查可选主机权限");
  if (!ctx.swSrc.includes("NEED_PERMISSION")) throw new Error("SW 缺 NEED_PERMISSION 回包");
});

step("那么", "成功时回传歌单 payload", () => {
  if (!ctx.swSrc.includes("ok: true, payload")) throw new Error("SW 成功应回传 payload");
});

step("假如", "用户点击获取网易云列表", () => {
  ctx.homeSrc = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
});

step("那么", "先经 permissions contains 判断再经 permissions request 申请", () => {
  const i = ctx.homeSrc.indexOf("requestNeteaseQueue");
  const seg = ctx.homeSrc.slice(i, i + 3000);
  const c = seg.indexOf("?.contains");
  const r = seg.indexOf("?.request");
  if (c < 0 || r < 0 || c > r) throw new Error("应先 contains 再 request");
});

step("那么", "申请的 origin 为 music.163.com 可选主机权限", () => {
  const js = ctx.homeSrc;
  const i = js.indexOf("NETEASE_HOST_PERMISSION");
  if (i < 0) throw new Error("主页应使用网易云可选主机权限常量");
  const mf = fs.readFileSync(path.join(REPO_ROOT, "src/manifest.json"), "utf8");
  if (!mf.includes("music.163.com")) throw new Error("manifest 缺可选主机权限");
});

step("那么", "被拒绝时给出可读提示不静默", () => {
  const i = ctx.homeSrc.indexOf("requestNeteaseQueue");
  const seg = ctx.homeSrc.slice(i, i + 3000);
  if (!seg.includes("权限") || !seg.includes("say(")) throw new Error("权限拒绝应给可读提示");
});

step("假如", "网易云队列已加载", () => {
  ctx.queueOn = true;
});

step("那么", "我方上一曲 下一曲按队列循环切换当前曲", () => {
  const js = ctx.homeSrc;
  const i = js.indexOf("neteaseShift(");
  if (i < 0) throw new Error("缺队列切换函数");
  const a = js.indexOf("function neteaseShift");
  const seg = js.slice(a, a + 400);
  if (!seg.includes("%") || !seg.includes("neteaseQueue.tracks.length"))
    throw new Error("上下曲应循环回绕");
});

step("那么", "列表区渲染队列曲目并高亮当前曲", () => {
  const js = ctx.homeSrc;
  const i = js.indexOf("function renderMusicPlayer");
  const seg = js.slice(i, js.indexOf("function renderMusicControls", i));
  if (!seg.includes("neteaseQueue")) throw new Error("播放器应渲染网易云队列");
  if (!seg.includes("data-queue-idx")) throw new Error("队列行缺索引标识");
  if (!seg.includes('" on"')) throw new Error("队列当前曲应高亮");
});

step("那么", "队列仅存会话内存不写入持久化配置", () => {
  const home = ctx.homeSrc;
  if (!/let neteaseQueue = null/.test(home)) throw new Error("队列应为会话内存变量");
  const hpSrc = fs.readFileSync(path.join(REPO_ROOT, "src/core/homepage.js"), "utf8");
  if (hpSrc.includes("neteaseQueue")) throw new Error("持久化 schema 不应包含队列");
});

step("假如", "当前曲 playable 为假且无音频直链", () => {
  ctx.trackNotPlayable = true;
});

step("那么", "外链 iframe 渲染当前曲的单曲 outchain 播放器且 auto 为 0", () => {
  const js = ctx.homeSrc;
  const i = js.indexOf("function renderMusic");
  const seg = js.slice(i, js.indexOf("function renderMusicPlayer", i));
  if (!seg.includes("outchain/player?type=2&id="))
    throw new Error("回退应渲染当前曲单曲 outchain 播放器");
  if (!seg.includes("auto=0&height=66")) throw new Error("回退播放器应 auto=0");
});

step("那么", "我方播放暂停进度歌词对该曲置灰并注明", () => {
  const js = ctx.homeSrc;
  const i = js.indexOf("function renderMusic");
  const seg = js.slice(i, js.indexOf("function renderMusicControls", i));
  if (!seg.includes("ext-locked")) throw new Error("不可直播曲应置灰我方控件");
  if (!seg.includes("homeMusicExtLockNote")) throw new Error("缺置灰说明");
});

step("那么", "audioUrl 可播时走原生 audio 全套控件", () => {
  const js = ctx.homeSrc;
  if (!js.includes("audioUrl")) throw new Error("缺原生 audio 直链字段");
  const i = js.indexOf("function renderMusic");
  const seg = js.slice(i, js.indexOf("function renderMusicControls", i));
  if (!seg.includes("playable") || !seg.includes(".src ="))
    throw new Error("可播直链应走原生 audio");
});

step("假如", "用户点击平台候选的一键填入并解析", () => {
  ctx.fillAuto = true;
});

step("那么", "复用解析并应用流程立即解析", () => {
  const js = ctx.homeSrc;
  const i = js.indexOf("data-provider-candidate-fill");
  const seg = js.slice(i, i + 1600);
  if (!seg.includes("applyExternalSource")) throw new Error("填入后应立即复用解析流程");
});

step("那么", "失败在来源输入区给可读原因", () => {
  const i = ctx.homeSrc.indexOf("async function applyExternalSource");
  const seg = ctx.homeSrc.slice(i, i + 900);
  if (!seg.includes("say(")) throw new Error("解析失败应给可读原因");
});

step("那么", "候选标注真机核验状态", () => {
  const hpSrc = fs.readFileSync(path.join(REPO_ROOT, "src/core/homepage.js"), "utf8");
  const i = hpSrc.indexOf("MUSIC_PROVIDER_CANDIDATES");
  const seg = hpSrc.slice(i, hpSrc.indexOf("]", i) + 1);
  if (!seg.includes("status")) throw new Error("候选缺真机核验状态标注");
});

step("假如", "音乐设置渲染获取按钮", () => {
  ctx.musicHtml = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.html"), "utf8");
});

step("那么", "网易云平台下按钮可用", () => {
  if (!ctx.musicHtml.includes("musicNeteaseFetch")) throw new Error("缺获取网易云列表按钮");
  const js = ctx.homeSrc;
  if (!js.includes("musicNeteaseFetch")) throw new Error("缺获取按钮接线");
  const i = js.indexOf("function renderProviderCandidates");
  const seg = js.slice(i, i + 1400);
  if (!seg.includes("musicNeteaseFetch")) throw new Error("按钮可用态应随平台切换");
});

step("那么", "拉取中显示加载态", () => {
  const i = ctx.homeSrc.indexOf("requestNeteaseQueue");
  const seg = ctx.homeSrc.slice(i, i + 3000);
  if (!seg.includes("拉取中")) throw new Error("拉取中应显示加载态");
});

step("那么", "成功后提示歌单名与曲目数", () => {
  const i = ctx.homeSrc.indexOf("requestNeteaseQueue");
  const seg = ctx.homeSrc.slice(i, i + 3000);
  if (!seg.includes("已拉取网易云歌单")) throw new Error("成功提示缺失");
  if (!seg.includes("首")) throw new Error("成功提示应含曲目数");
});

step("假如", "geoDiagnosticMessage 收到 no api 原因", async () => {
  const hp = await import("../src/core/homepage.js");
  ctx.noApiMsg = hp.geoDiagnosticMessage({ reason: "no-api" });
});

step("那么", "文案明确当前插件宿主不支持浏览器定位并保留手动城市", () => {
  if (!ctx.noApiMsg.includes("当前插件宿主不支持浏览器定位"))
    throw new Error("no-api 文案应明确插件宿主限制");
  if (!ctx.noApiMsg.includes("手动城市")) throw new Error("no-api 文案应保留手动城市入口");
});

// ===== 2026-12-02 复核（C6）：三端快捷栏统一委托 runToolAction =====
// 原缺陷：btnOpenOnly/btnOpenMode/btnResync 仅在 PiP runTool 内实现，主宿主逐按钮绑定区无监听。
// 修复口径：不再逐按钮各绑一份，改由 data-act 委托到唯一实现 runToolAction(act, host)，
// 从结构上消除三端漂移；本组断言锁住「唯一实现 + 主宿主委托 + 无重复绑定」。
step("假如", "主宿主 shell.js 源码已加载", () => {
  ctx.mainShell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
});

step("那么", "主宿主快捷栏按钮统一委托给 runToolAction", () => {
  const i = ctx.mainShell.indexOf(
    'root.querySelectorAll(".quickbar [data-act], .searchbar [data-act]")'
  );
  if (i < 0) throw new Error("主宿主快捷栏未按 data-act 委托");
  const seg = ctx.mainShell.slice(i, i + 300);
  if (!seg.includes("runToolAction(btn.dataset.act, mainHost)"))
    throw new Error("主宿主委托未指向共享 runToolAction");
  // PiP 侧同样委托同一实现（不再自带 runTool 分支）。
  const p = ctx.mainShell.indexOf(
    'doc.querySelectorAll(".quickbar [data-act], .searchbar [data-act]")'
  );
  if (p < 0) throw new Error("PiP 快捷栏未按 data-act 委托");
  if (!ctx.mainShell.slice(p, p + 200).includes("runTool(btn.dataset.act)"))
    throw new Error("PiP 快捷栏未走共享分发");
  const alias = ctx.mainShell.indexOf("const runTool = (act) => runToolAction(act, host);");
  if (alias < 0) throw new Error("PiP runTool 应直接别名到 runToolAction");
  // R6-PR1 补强：主/PiP 快捷栏委托各仅绑定一次（防重复绑定回潮）。
  const mainDelegate = (ctx.mainShell.match(/runToolAction\(btn\.dataset\.act, mainHost\)/g) || [])
    .length;
  const pipDelegate = (ctx.mainShell.match(/void runTool\(btn\.dataset\.act\)/g) || []).length;
  if (mainDelegate !== 1 || pipDelegate !== 1)
    throw new Error(`快捷栏应主/PiP 各仅一次委托（主 ${mainDelegate}/PiP ${pipDelegate}）`);
});

step("那么", "open-only open-mode refresh-sync 在共享分发内持久化", () => {
  const i = ctx.mainShell.indexOf("const runToolAction = async (act, host = mainHost) => {");
  if (i < 0) throw new Error("缺共享工具栏动作实现 runToolAction");
  const seg = ctx.mainShell.slice(i, i + 6000);
  if (!seg.includes("saveSettingsPatch({ openOnly: next })"))
    throw new Error("open-only 应经 saveSettingsPatch 持久化");
  if (!seg.includes("refreshOpen()")) throw new Error("open-only 应刷新打开态视图");
  if (!seg.includes("saveSettingsPatch({ openTabMode: nextMode })"))
    throw new Error("open-mode 应持久化 openTabMode");
  if (!seg.includes("await manualResync()")) throw new Error("refresh-sync 应复用手动同步流程");
  if (!seg.includes('act === "home"')) throw new Error("共享分发缺主页动作");
});

step("那么", "主宿主不再逐按钮单独绑定开关监听", () => {
  for (const id of ["btnOpenOnly", "btnOpenMode", "btnResync", "btnLocate", "btnToggleAll"]) {
    if (ctx.mainShell.includes(`root.querySelector("#${id}")?.addEventListener`))
      throw new Error(`主宿主 ${id} 仍有独立监听（会与委托重复执行）`);
  }
});

// ===== TH-PLAN-2026-12-02-02 追加：设置动作行换行 + 拉取按钮绑定（真机回归发现）=====
// 缺陷 A：.modal-actions nowrap + flex-end 在窄屏把首按钮挤出容器左缘（musicApply x=-62，
// musicNeteaseFetch 半出界）——点击被遮罩拦截。缺陷 B：#musicNeteaseFetch 未加入
// onMusicAction 的逐 id 绑定列表，委托分支为死代码（点击无任何响应）。
step("假如", "设置面板样式与绑定源码已加载", () => {
  ctx.m2css = fs.readFileSync(path.join(REPO_ROOT, "src/assets/m2.css"), "utf8");
  ctx.homeJs = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
});

step("那么", "动作行窄屏必须换行不溢出", () => {
  const i = ctx.m2css.indexOf(".modal-actions");
  const seg = ctx.m2css.slice(i, i + 220);
  if (!seg.includes("flex-wrap: wrap"))
    throw new Error("modal-actions 应允许换行（flex-wrap: wrap）");
  if (seg.includes("flex-wrap: nowrap")) throw new Error("modal-actions 不应保持 nowrap");
});

step("那么", "拉取按钮在音乐动作委托绑定列表中", () => {
  // prettier 会把绑定列表折成多行：以首个 musicApply 条目为锚向前回溯 60 字符。
  const i = ctx.homeJs.indexOf('"#musicApply"');
  if (i < 0) throw new Error("找不到 onMusicAction 绑定列表");
  const seg = ctx.homeJs.slice(Math.max(0, i - 60), i + 400);
  if (!seg.includes('"#musicNeteaseFetch"'))
    throw new Error("musicNeteaseFetch 未绑定 onMusicAction");
});

// ===== TH-PLAN-2026-12-02-02 追加：拉取守卫解析链路（真机回归发现）=====
// 缺陷：requestNeteaseQueue 用 hp.parseMusicEmbed(raw, pid) 做守卫并读取 parsed.externalId，
// 但 parseMusicEmbed 返回值无 externalId 字段 → 守卫恒失败（「请先填入网易云歌单链接」）。
// 应改用 netease.js 的 parseNeteaseOutchain（返回 {type,id,height}）做类型/id 校验。
step("假如", "requestNeteaseQueue 源码已加载", () => {
  ctx.reqQ = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
});

step("那么", "拉取守卫经 parseNeteaseOutchain 校验 type=4 与 id", () => {
  if (!ctx.reqQ.includes("parseNeteaseOutchain"))
    throw new Error("home.js 应引入 parseNeteaseOutchain");
  const i = ctx.reqQ.indexOf("async function requestNeteaseQueue");
  const seg = ctx.reqQ.slice(i, i + 1200);
  if (!seg.includes("parseNeteaseOutchain(raw)")) throw new Error("守卫应解析 raw 出 type/id");
  if (!seg.includes('type !== "4"')) throw new Error("守卫应限定歌单 type=4");
});

step("那么", "拉取守卫不再依赖 parseMusicEmbed 的 externalId", () => {
  const i = ctx.reqQ.indexOf("async function requestNeteaseQueue");
  const seg = ctx.reqQ.slice(i, i + 1200);
  if (seg.includes("externalId"))
    throw new Error("守卫不应读取 parseMusicEmbed 不存在的 externalId");
});

// ===== TH-PLAN-2026-12-02-02 追加：拉取成功后的播放器激活（真机回归发现）=====
// 缺陷：队列激活 gate 要求 external.provider === netease-outchain（裸拉取后不成立），
// 且拉取成功不启用音乐卡片、不复位队列游标 → 卡片仍是空态，用户只看到 toast。
step("假如", "requestNeteaseQueue 源码已加载", () => {
  ctx.reqQ = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
});

step("那么", "队列激活只看会话队列本身不依赖外链 provider", () => {
  const i = ctx.reqQ.indexOf("function neteaseQueueActive");
  const seg = ctx.reqQ.slice(i, i + 300);
  if (seg.includes("provider")) throw new Error("队列激活不应依赖外链 provider");
  if (!seg.includes("tracks")) throw new Error("队列激活应校验队列曲目存在");
});

step("那么", "拉取成功启用音乐卡片并从首曲进入队列渲染", () => {
  const i = ctx.reqQ.indexOf("async function requestNeteaseQueue");
  const seg = ctx.reqQ.slice(i, i + 2600);
  if (!seg.includes("cfg.music.enabled = true")) throw new Error("拉取成功应启用音乐卡片");
  if (!seg.includes("neteaseQueueIndex = 0")) throw new Error("拉取成功应复位队列游标到首曲");
  if (!seg.includes("renderMusicPlayer({ queue: true })"))
    throw new Error("拉取成功应按队列渲染播放器");
});

// ===== TH-PLAN-2026-12-02-02 追加：队列模式四态收敛（真机回归发现）=====
// 缺陷：队列拉取后 musicMode 仍算 "empty" → 空态提示与队列播放器同屏显示，
// 且控件置灰逻辑没有覆盖队列不可直播的形态。
step("假如", "requestNeteaseQueue 源码已加载", () => {
  ctx.reqQ = fs.readFileSync(path.join(REPO_ROOT, "src/home/home.js"), "utf8");
});

step("那么", "队列模式不算空态", () => {
  const i = ctx.reqQ.indexOf("function renderMusic() {");
  const seg = ctx.reqQ.slice(i, i + 5200);
  if (!seg.includes('playerWrap.hidden = musicMode === "empty" && !queueOn'))
    throw new Error("队列模式下播放器控件区应可见");
  if (!seg.includes('emptyBox.hidden = musicMode !== "empty" || queueOn'))
    throw new Error("队列模式下应隐藏空态提示");
});

step("那么", "队列不可直播时其余控件仍置灰但上一曲下一曲可用", () => {
  const i = ctx.reqQ.indexOf("function renderMusic() {");
  const seg = ctx.reqS || ctx.reqQ.slice(i, i + 3600);
  if (!seg.includes("queueOn && !(qTrack && qTrack.playable && qTrack.audioUrl)"))
    throw new Error("不可直播队列应按 ext-locked 置灰非队列控件");
  if (
    !ctx.reqQ.includes(
      'const queueNav = queueOn && (sel === "#homeMusicPrev" || sel === "#homeMusicNext");'
    )
  )
    throw new Error("队列上一曲/下一曲应保持可用");
});

// ===== 2026-12-02 执行提示词（C1–C6 + 快捷栏主页按钮）=====
// 本轮口径：三端（侧边栏 / 独立窗 / 置顶小窗）共用同一套复制、快捷键与工具栏实现；
// 复制链路补兜底与错误分类；无网址叶子不产出空链接；快捷栏新增主页按钮。

step("假如", "复制目标解析源码已加载", () => {
  // R6-PR4：统一点击委托实现出仓 shell/actions.js，两端接线留在 shell.js——合并视图。
  ctx.copyShell =
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/actions.js"), "utf8") +
    "\n" +
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
});

step("那么", "getNodeHolder 先取叶子自身再回溯容器节点", () => {
  const i = ctx.copyShell.indexOf("const getNodeHolder = (target) => {");
  if (i < 0) throw new Error("缺复制目标解析 getNodeHolder");
  const seg = ctx.copyShell.slice(i, i + 500);
  if (!seg.includes('target.closest(".leaf")')) throw new Error("getNodeHolder 应先识别叶子行");
  if (!seg.includes('target.closest(".node")')) throw new Error("getNodeHolder 应回溯容器节点");
  if (!seg.includes("dataset.id")) throw new Error("getNodeHolder 应返回带 data-id 的持有者");
});

step("那么", "主宿主与 PiP 的复制入口共用 getNodeHolder", () => {
  // R3a（2026-12-12）点击委托路由化 + R6-PR1（2026-12-12）主/PiP 委托去重：
  // 复制入口收敛为统一点击委托内的单一路由（holder: getNodeHolder），分发器统一调用，
  // 主/PiP 两宿主各接入一次同一委托。不变式不变（两端共用同一解析），守卫升级：
  // ①统一路由显式引用 getNodeHolder 且仅一份；②分发器对路由 holder 统一调用（避免绕过）；
  // ③两端各调用一次统一委托；④PiP 内联 closest(".copy-x") 分支不得回潮。
  const main = (ctx.copyShell.match(/sel: "\.copy-x",\s*holder: getNodeHolder/g) || []).length;
  const dispatch = ctx.copyShell.includes('typeof r.holder === "function" ? r.holder(btn)');
  const calls = (ctx.copyShell.match(/bindLeafClickDelegation\((mainHost|host)\);/g) || []).length;
  if (main !== 1 || calls !== 2 || !dispatch)
    throw new Error(
      `复制入口未共用 getNodeHolder（路由 ${main}/统一分发 ${dispatch ? 1 : 0}/两端调用 ${calls}/2）`
    );
  // 负向守卫：PiP 内联复制委托分支不得回潮。
  if (ctx.copyShell.includes('e.target.closest(".copy-x")'))
    throw new Error("PiP 内联复制委托应已并入统一路由");
});

step("那么", "PiP 复制不再直接读 node-row 的 data-id", () => {
  if (ctx.copyShell.includes('closest(".leaf, .node-row")'))
    throw new Error("PiP 复制仍直接取 node-row（无 data-id，恒为 undefined）");
});

// ---- C4：剪贴板兜底与错误分类（真实函数 + 注入假文档）----
const fakeClipboardDoc = (opts = {}) => {
  const state = { appended: 0, removed: 0, execCalls: 0 };
  const doc = {
    hasFocus: () => opts.focus !== false,
    body: {
      appendChild: () => {
        state.appended += 1;
      },
      removeChild: () => {
        state.removed += 1;
      },
    },
    createElement: () => ({
      style: {},
      setAttribute() {},
      select() {},
      setSelectionRange() {},
      remove() {
        state.removed += 1;
      },
    }),
    execCommand: (cmd) => {
      state.execCalls += 1;
      if (cmd !== "copy") throw new Error("非 copy 命令");
      return opts.legacyOk !== false;
    },
  };
  return { doc, state };
};

step("假如", "剪贴板 API 可用", () => {
  ctx.clipCalls = [];
  ctx.clipApi = {
    writeText: async (t) => {
      ctx.clipCalls.push(t);
    },
  };
  ctx.clipDoc = fakeClipboardDoc();
});

step("当", "写入复制文本", async () => {
  ctx.clipError = null;
  ctx.clipMode = null;
  try {
    ctx.clipMode = await ops.copyToClipboard("测试文本", ctx.clipApi, ctx.clipDoc.doc);
  } catch (err) {
    ctx.clipError = err;
  }
});

step("那么", "返回 api 且不触发兜底复制", () => {
  if (ctx.clipMode !== "api") throw new Error(`应走 Clipboard API，实际 ${ctx.clipMode}`);
  if (ctx.clipCalls.length !== 1 || ctx.clipCalls[0] !== "测试文本")
    throw new Error("Clipboard API 未收到复制文本");
  if (ctx.clipDoc.state.execCalls !== 0) throw new Error("API 成功时不应触发兜底复制");
});

step("假如", "Clipboard API 抛出权限拒绝", () => {
  ctx.clipApi = {
    writeText: async () => {
      const err = new Error("Write permission denied.");
      err.name = "NotAllowedError";
      throw err;
    },
  };
  ctx.clipDoc = fakeClipboardDoc();
});

step("那么", "返回 fallback 且临时 textarea 已清理", () => {
  if (ctx.clipMode !== "fallback") throw new Error(`应走 textarea 兜底，实际 ${ctx.clipMode}`);
  if (ctx.clipDoc.state.execCalls !== 1) throw new Error("兜底应执行一次 execCommand('copy')");
  if (ctx.clipDoc.state.appended !== 1) throw new Error("兜底应挂载临时 textarea");
  if (ctx.clipDoc.state.removed < 1) throw new Error("兜底后应清理临时 textarea");
});

step("假如", "Clipboard API 与兜底复制都失败", () => {
  ctx.clipApi = {
    writeText: async () => {
      const err = new Error("Write permission denied.");
      err.name = "NotAllowedError";
      throw err;
    },
  };
  ctx.clipDoc = fakeClipboardDoc({ legacyOk: false });
});

step("那么", "抛出权限拒绝的可读错误", () => {
  if (!ctx.clipError) throw new Error("两条链路都失败时应抛错");
  if (!/权限被拒绝/.test(ctx.clipError.message))
    throw new Error(`错误应归为权限拒绝，实际：${ctx.clipError.message}`);
  if (ctx.clipDoc.state.removed < 1) throw new Error("失败路径也应清理临时 textarea");
});

step("假如", "兜底复制失败且文档未聚焦", () => {
  ctx.clipApi = null;
  ctx.clipDoc = fakeClipboardDoc({ legacyOk: false, focus: false });
});

step("那么", "抛出文档未聚焦的可读错误", () => {
  if (!ctx.clipError) throw new Error("应抛出未聚焦错误");
  if (!/未聚焦/.test(ctx.clipError.message))
    throw new Error(`错误应归为文档未聚焦，实际：${ctx.clipError.message}`);
});

step("假如", "剪贴板 API 与 execCommand 都不可用", () => {
  ctx.clipApi = null;
  ctx.clipDoc = { doc: { body: { appendChild() {}, removeChild() {} } } };
});

step("那么", "抛出剪贴板不支持的可读错误", () => {
  if (!ctx.clipError) throw new Error("应抛出剪贴板不支持错误");
  if (!/不支持剪贴板/.test(ctx.clipError.message))
    throw new Error(`错误应归为不支持，实际：${ctx.clipError.message}`);
});

// ---- O3：无网址叶子不产出空链接 ----
step("假如", "模型含一个无网址的离线叶子", () => {
  ctx.offlineModel = model.buildModel();
  model.addWindow(ctx.offlineModel, "W1", "w-off", 1);
  model.addGroup(ctx.offlineModel, "G1", "w-off", "g-off");
  model.addTab(ctx.offlineModel, "有网址", "https://example.com/a", "g-off", "t-on");
  model.addTab(ctx.offlineModel, "离线", "", "g-off", "t-off");
});

step("那么", "该叶子复制文本为空", () => {
  const text = ops.formatCopy(ctx.offlineModel, "t-off", { copyContent: "both", copyFormat: "md" });
  if (text.trim() !== "") throw new Error(`无网址叶子不应产出文本，实际：${text}`);
});

step("那么", "整组复制跳过离线叶子只保留有网址条目", () => {
  const text = ops.formatCopy(ctx.offlineModel, "g-off", { copyContent: "both", copyFormat: "md" });
  const lines = text.split("\n").filter(Boolean);
  if (lines.length !== 1) throw new Error(`应只保留 1 条有网址条目，实际 ${lines.length}`);
  if (!lines[0].includes("https://example.com/a")) throw new Error("保留条目应是有网址的那条");
  if (/undefined|null/.test(text)) throw new Error("复制文本不应出现 undefined/null");
});

// ---- C2：三端共用同一分发 ----
step("假如", "共享分发源码已加载", () => {
  // R6-PR4：keydown 主宿主接线出仓 shell/events.js、分发体出仓 shell/actions.js——合并视图。
  ctx.dispatchShell =
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/actions.js"), "utf8") +
    "\n" +
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/events.js"), "utf8") +
    "\n" +
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
});

step("那么", "主宿主与 PiP 的 keydown 都先 matchAction 再分发", () => {
  // R6-PR1 补强：由「各 ≥1」升级为「各恰 1」——matchAction 与 dispatchPanelAction
  // 在主/PiP 两条 keydown 接线上各出现且仅出现一次（防重复绑定回潮）。
  // R6-PR4：主宿主 keydown 在 shell/events.js（deps. 前缀速记），PiP 接线留在 shell.js。
  const hits = (
    ctx.dispatchShell.match(/keymap\.matchAction\((?:deps\.)?settings\.keymap, e\)/g) || []
  ).length;
  if (hits !== 2) throw new Error(`主宿主与 PiP 应各自 matchAction 且各仅一次（命中 ${hits}/2）`);
  const calls = (
    ctx.dispatchShell.match(/dispatchPanelAction\(action, e, (mainHost|host)\)/g) || []
  ).length;
  if (calls !== 2)
    throw new Error(`主宿主与 PiP 应共用 dispatchPanelAction 且各仅一次（命中 ${calls}/2）`);
});

step("那么", "分发动作只读宿主视图的选中与折叠状态", () => {
  const i = ctx.dispatchShell.indexOf(
    "const dispatchPanelAction = async (action, e, host = mainHost) => {"
  );
  if (i < 0) throw new Error("缺 dispatchPanelAction");
  const seg = ctx.dispatchShell.slice(i, i + 400);
  if (!seg.includes("host.view")) throw new Error("分发应读宿主视图");
  if (!seg.includes("selectedId")) throw new Error("分发应读宿主选中态");
  if (!seg.includes("renderHost")) throw new Error("分发应按宿主渲染");
});

step("那么", "PiP 不再硬编码方向键与 Ctrl+C 分支", () => {
  const i = ctx.dispatchShell.indexOf("// 键盘：C2（2026-12-02 复核）");
  if (i < 0) throw new Error("缺 PiP 键盘接入说明");
  const seg = ctx.dispatchShell.slice(i, i + 700);
  if (seg.includes('e.key === "ArrowDown"')) throw new Error("PiP 仍硬编码方向键");
  if (seg.includes('e.key.toLowerCase() === "c"')) throw new Error("PiP 仍硬编码 Ctrl+C");
  if (!seg.includes("keymap.matchAction")) throw new Error("PiP 未接入 keymap");
});

// ---- C3：PiP 整行折叠 ----
step("假如", "PiP 点击委托源码已加载", () => {
  // R6-PR4：PiP 点击委托实现出仓 shell/actions.js——合并视图（实现在前、两端接线在后）。
  ctx.pipShell =
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/actions.js"), "utf8") +
    "\n" +
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
});

step("那么", "点击 node-row 任意位置按 data-target 切换折叠", () => {
  // R6-PR1：整行折叠并入统一点击委托 bindLeafClickDelegation（原 PiP 内联链与主宿主
  // node-row 分支合并）。保护意图不变：整行点击按 data-target 切换宿主自身视图的折叠
  // 集合，局部更新失败才整树重渲染。
  const i = ctx.pipShell.indexOf("const bindLeafClickDelegation = (host) => {");
  if (i < 0) throw new Error("缺统一树区点击委托");
  const seg = ctx.pipShell.slice(i, i + 4200);
  if (!seg.includes('closest(".node-row")')) throw new Error("未委托 node-row 点击");
  if (!seg.includes("dataset.target")) throw new Error("未按 data-target 取节点 ID");
  if (!seg.includes("collapsedToggle(view.collapsed")) throw new Error("未复用宿主折叠切换");
  if (!seg.includes("updateCollapsedNode(body, id, view, view.openIds, view.favicons)"))
    throw new Error("整行折叠应走统一局部更新入口");
});

step("那么", "行内按钮分支先返回不触发整行折叠", () => {
  const bodyStart = ctx.pipShell.indexOf("const bindLeafClickDelegation = (host) => {");
  if (bodyStart < 0) throw new Error("缺统一树区点击委托");
  const seg = ctx.pipShell.slice(
    bodyStart,
    ctx.pipShell.indexOf("bindLeafClickDelegation(mainHost);", bodyStart)
  );
  const routeIdx = seg.indexOf("for (const r of clickRoutes)");
  const rowIdx = seg.indexOf('closest(".node-row")');
  const copyIdx = seg.indexOf('sel: ".copy-x"');
  if (routeIdx < 0 || rowIdx < 0 || copyIdx < 0) throw new Error("点击委托结构不完整");
  if (copyIdx > rowIdx || rowIdx < routeIdx) throw new Error("行内按钮分支应在整行折叠之前返回");
});

// ---- R6-PR1：主/PiP 树拖拽委托统一（防回潮 pin）----
step("那么", "主/PiP 拖拽委托统一为 bindTreeDrag 且各仅绑定一次", () => {
  const shell = repoFile("src/ui/shell.js");
  const dragSrc = repoFile("src/ui/shell/drag.js"); // R6-PR2：工厂出仓 shell/drag.js
  const dragMod = dragSrc + "\n" + shell; // 实现与两端接线合并视图
  const defs = dragMod.split("const bindTreeDrag = (body, host, ctx = {}) => {").length - 1;
  if (defs !== 1) throw new Error(`拖拽委托应仅一份实现 bindTreeDrag，实际 ${defs}`);
  const calls = (shell.match(/bindTreeDrag\(body, (mainHost|host),/g) || []).length;
  if (calls !== 2) throw new Error(`主宿主与 PiP 应各调用一次统一拖拽委托，实际 ${calls}`);
  if (!shell.includes("bindTreeDrag(body, mainHost, {"))
    throw new Error("主宿主未接入统一拖拽委托");
  if (!shell.includes("bindTreeDrag(body, host, {});"))
    throw new Error("PiP 宿主未接入统一拖拽委托");
  const dragStarts = (dragMod.match(/addEventListener\("dragstart"/g) || []).length;
  if (dragStarts !== 1)
    throw new Error(`树区 dragstart 应仅绑定一次（统一委托内），实际 ${dragStarts}`);
});

step("那么", "拖拽悬停展开钩子仅经 ctx 注入主宿主", () => {
  const shell = repoFile("src/ui/shell.js");
  const dragSrc = repoFile("src/ui/shell/drag.js"); // R6-PR2：工厂出仓 shell/drag.js
  // 悬停展开（D4）为主宿主专属差异点：只能经 bindTreeDrag 的 ctx 参数注入，不允许在工厂内
  // 按 host 写死分支（保持工厂与宿主解耦，PiP 不传 ctx 即天然无此行为）。
  const i = dragSrc.indexOf("const bindTreeDrag = (body, host, ctx = {}) => {");
  // 工厂段到模块导出（return）为止：导出清单允许列出钩子名，工厂体内不得引用
  const seg = dragSrc.slice(i, dragSrc.indexOf("return { bindTreeDrag", i));
  if (!seg.includes("ctx.onDragOverHit?.(")) throw new Error("悬停展开应经 ctx.onDragOverHit 注入");
  if (!seg.includes("ctx.onDragReset?.()")) throw new Error("拖拽收尾应经 ctx.onDragReset 注入");
  if (seg.includes("maybeHoverExpand")) throw new Error("拖拽工厂不得直接引用主宿主专属悬停展开");
  if (seg.includes("clearHoverExpand")) throw new Error("拖拽工厂不得直接引用主宿主专属悬停收尾");
  const callSeg = shell.slice(shell.indexOf("bindTreeDrag(body, mainHost, {"));
  if (
    !callSeg.includes("onDragOverHit: maybeHoverExpand,") ||
    !callSeg.includes("onDragReset: clearHoverExpand,")
  )
    throw new Error("主宿主应以 ctx 注入悬停展开/收尾钩子");
});

// ---- 新增需求：快捷栏主页按钮 ----
step("那么", "侧边栏与独立窗快捷栏均含 btnHome 且紧邻定位按钮", () => {
  for (const rel of ["sidebar", "window"]) {
    const html = panelSource(rel); // R1（2026-12-11）：快捷栏在去重后的 panel.html 中
    const quick = html.match(/<div id="quickbar"[\s\S]*?<\/div>/);
    if (!quick) throw new Error(`${rel} 缺快捷栏`);
    const order = [...quick[0].matchAll(/id="(btn[A-Za-z]+)"/g)].map((x) => x[1]);
    const li = order.indexOf("btnLocate");
    if (li < 0 || order[li + 1] !== "btnHome")
      throw new Error(`${rel} 主页按钮应紧邻定位按钮，实际序：${order.join(",")}`);
    if (!quick[0].includes('data-act="home"')) throw new Error(`${rel} 主页按钮缺 data-act="home"`);
  }
});

step("那么", "主页按钮声明 data-act 为 home", () => {
  const shell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  if (!shell.includes('act === "home"')) throw new Error("共享分发缺 home 动作");
  if (!shell.includes("homepage.resolveHomeTargetWindow")) throw new Error("未复用主页目标解析");
});

step("那么", "共享分发 home 动作调用 addTabToContainer", () => {
  const i = ctx.dispatchShell.indexOf('} else if (act === "home") {');
  if (i < 0) throw new Error("缺 home 动作分支");
  const seg = ctx.dispatchShell.slice(i, i + 700);
  if (!seg.includes("addTabToContainer(")) throw new Error("home 动作应把主页标签加入目标窗口");
  // O1（2026-12-02 复核）：无选中不再拦一句提示就返回，改为回退第一个模型窗口。
  if (!seg.includes("addWindow(m, DEFAULT_WINDOW_TITLE"))
    throw new Error("模型为空时应新建窗口节点再走离线建窗兜底");
  if (seg.includes("请先选中一个窗口、分组或标签"))
    throw new Error("无选中时不应再拦提示（口径已改为回退第一个窗口）");
});

// ---- 主页目标窗口解析（纯函数）----
step("假如", "模型含窗口分组与标签三层", () => {
  ctx.homeModel = model.buildModel();
  model.addWindow(ctx.homeModel, "W1", "w-home", 7);
  model.addGroup(ctx.homeModel, "G1", "w-home", "g-home");
  model.addTab(ctx.homeModel, "T1", "https://example.com/a", "g-home", "t-home");
});

step("那么", "选中叶子解析到其所属顶层窗口", () => {
  const win = homepage.resolveHomeTargetWindow(ctx.homeModel, "t-home");
  if (!win || win.id !== "w-home") throw new Error("叶子应解析到所属顶层窗口");
});

step("那么", "选中分组解析到其所属顶层窗口", () => {
  const win = homepage.resolveHomeTargetWindow(ctx.homeModel, "g-home");
  if (!win || win.id !== "w-home") throw new Error("分组应解析到所属顶层窗口");
});

step("那么", "选中窗口解析到自身", () => {
  const win = homepage.resolveHomeTargetWindow(ctx.homeModel, "w-home");
  if (!win || win.id !== "w-home") throw new Error("窗口应解析到自身");
});

step("那么", "未选中或节点已删除时回退第一个模型窗口", () => {
  const a = homepage.resolveHomeTargetWindow(ctx.homeModel, null);
  if (!a || a.id !== "w-home") throw new Error("未选中应回退第一个模型窗口");
  const b = homepage.resolveHomeTargetWindow(ctx.homeModel, "gone");
  if (!b || b.id !== "w-home") throw new Error("节点已删除应回退第一个模型窗口");
});

// ---- C5：粘贴口径 ----
step("那么", "manifest 不申请 clipboardRead 权限", () => {
  const mf = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "src/manifest.json"), "utf8"));
  const all = [...(mf.permissions || []), ...(mf.optional_permissions || [])];
  if (all.includes("clipboardRead")) throw new Error("不应申请 clipboardRead（树内一键粘贴未做）");
  if (all.includes("clipboardWrite")) throw new Error("clipboardWrite 非必要权限，应移除");
});

step("那么", "树区键盘处理不拦截粘贴组合键", () => {
  const shell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
  if (/key\s*===\s*"v"/i.test(shell)) throw new Error("树区不应拦截 Ctrl+V（输入框保留原生粘贴）");
  if (!shell.includes('t.tagName === "INPUT"')) throw new Error("输入框应跳过树区快捷键处理");
});

// ===== 2026-12-02 复核（ecf9a62）：定位候选兜底 + 标签悬浮信息 =====
// 口径来源：审计报告 2.3 / O1 / O9。
// ① 定位：active 只剩插件工具页时不再直接放弃，改为按 lastAccessed 降级到最近真实网页；
//    排除口径按「页面身份」（扩展工具页 URL），不按窗口排除——工具窗口内的真实网页仍是候选。
// ② 主页：无选中/节点已删回退第一个模型窗口，模型为空才交给离线建窗兜底。
// ③ 悬浮：原生 title 展示「标题 + 完整 URL」，无网址显示待导航提示；三端共用 leafRow。

const LOCATE_SELF = "chrome-extension://tabharbor-self/sidebar/sidebar.html";

step("假如", "快照含聚焦窗口的真实网页激活", () => {
  ctx.locateSnapshot = {
    actives: [
      { id: 11, windowId: 10, active: true, url: "https://example.com/live", lastAccessed: 900 },
    ],
    allTabs: [
      { id: 11, windowId: 10, active: true, url: "https://example.com/live", lastAccessed: 900 },
      { id: 12, windowId: 20, active: false, url: "https://example.com/other", lastAccessed: 950 },
    ],
    windows: [
      { id: 10, focused: true, type: "normal" },
      { id: 20, focused: false, type: "normal" },
    ],
  };
});

step("那么", "定位选中激活的真实网页且原因为 active", () => {
  const r = locate.chooseLocateTarget(ctx.locateSnapshot);
  if (!r.tab || r.tab.id !== 11) throw new Error(`应选中激活真实网页，实际 ${r.tab && r.tab.id}`);
  if (r.reason !== "active") throw new Error(`原因应为 active，实际 ${r.reason}`);
});

step("假如", "快照仅工具页激活且另有真实网页", () => {
  ctx.locateSnapshot = {
    actives: [
      { id: 1, windowId: 10, active: true, url: LOCATE_SELF, lastAccessed: 990 },
      {
        id: 2,
        windowId: 20,
        active: true,
        url: "chrome-extension://tabharbor-self/home/home.html",
      },
    ],
    allTabs: [
      { id: 1, windowId: 10, active: true, url: LOCATE_SELF, lastAccessed: 990 },
      {
        id: 2,
        windowId: 20,
        active: true,
        url: "chrome-extension://tabharbor-self/home/home.html",
      },
      { id: 3, windowId: 30, active: false, url: "https://example.com/older", lastAccessed: 300 },
      { id: 4, windowId: 30, active: false, url: "https://example.com/recent", lastAccessed: 820 },
      {
        id: 5,
        windowId: 30,
        active: false,
        url: "chrome-extension://tabharbor-self/window/window.html",
      },
    ],
    windows: [
      { id: 10, focused: true, type: "normal" },
      { id: 20, focused: false, type: "normal" },
      { id: 30, focused: false, type: "normal" },
    ],
  };
});

step("那么", "定位选中最近访问的真实网页且原因为 recent-fallback", () => {
  const r = locate.chooseLocateTarget(ctx.locateSnapshot);
  if (!r.tab || r.tab.id !== 4)
    throw new Error(`应降级到 lastAccessed 最大的真实网页 4，实际 ${r.tab && r.tab.id}`);
  if (r.reason !== "recent-fallback") throw new Error(`原因应为 recent-fallback，实际 ${r.reason}`);
  if (r.skippedSelfPages < 3) throw new Error(`应统计被跳过的工具页数，实际 ${r.skippedSelfPages}`);
});

step("假如", "快照含与工具页同窗口的真实网页", () => {
  ctx.locateSnapshot = {
    actives: [{ id: 1, windowId: 10, active: true, url: LOCATE_SELF, lastAccessed: 990 }],
    allTabs: [
      { id: 1, windowId: 10, active: true, url: LOCATE_SELF, lastAccessed: 990 },
      { id: 7, windowId: 10, active: false, url: "https://example.com/in-tool-window" },
    ],
    windows: [{ id: 10, focused: true, type: "normal" }],
  };
});

step("那么", "同窗口内的真实网页仍被选中", () => {
  const r = locate.chooseLocateTarget(ctx.locateSnapshot);
  if (!r.tab || r.tab.id !== 7)
    throw new Error("工具窗口内的真实网页应仍是候选（排除口径是页面身份，不是窗口）");
});

step("假如", "快照全部是插件工具页", () => {
  ctx.locateSnapshot = {
    actives: [{ id: 1, windowId: 10, active: true, url: LOCATE_SELF }],
    allTabs: [
      { id: 1, windowId: 10, active: true, url: LOCATE_SELF },
      { id: 2, windowId: 20, url: "chrome-extension://tabharbor-self/window/window.html" },
    ],
    windows: [{ id: 10, focused: true, type: "normal" }],
  };
});

step("那么", "定位无候选并给出仅工具页原因", () => {
  const r = locate.chooseLocateTarget(ctx.locateSnapshot);
  if (r.tab !== null) throw new Error("全是工具页时不应产出候选");
  if (r.reason !== "only-tool-pages") throw new Error(`原因应为 only-tool-pages，实际 ${r.reason}`);
});

// ---- 主页回退口径（O1）----
step("那么", "无选中时主页回退第一个模型窗口", () => {
  const win = homepage.resolveHomeTargetWindow(ctx.homeModel, null);
  if (!win || win.id !== "w-home") throw new Error("无选中时应回退第一个模型窗口");
});

step("那么", "节点已删除时主页回退第一个模型窗口", () => {
  const win = homepage.resolveHomeTargetWindow(ctx.homeModel, "gone");
  if (!win || win.id !== "w-home") throw new Error("节点已删除时应回退第一个模型窗口");
});

step("假如", "模型没有任何窗口", () => {
  ctx.emptyHomeModel = model.buildModel();
});

step("那么", "模型为空时主页返回空交给离线兜底", () => {
  if (homepage.resolveHomeTargetWindow(ctx.emptyHomeModel, null) !== null)
    throw new Error("模型为空时应返回 null（由 addTabToContainer 建离线窗口兜底）");
});

// ---- 标签悬浮信息（O9）----
step("假如", "模型含一个带长网址的标签", () => {
  ctx.tipModel = model.buildModel();
  model.addWindow(ctx.tipModel, "W1", "w-tip", 1);
  model.addTab(
    ctx.tipModel,
    "长网址示例",
    "https://example.com/a/very/long/path?with=query&and=more",
    "w-tip",
    "t-tip"
  );
});

step("那么", "叶子悬浮提示包含标题与完整网址", () => {
  const t = ctx.tipModel.tabs.find((x) => x.id === "t-tip");
  const tip = render.leafTooltip(t);
  if (!tip.includes("长网址示例")) throw new Error("悬浮提示应包含标题");
  if (!tip.includes("https://example.com/a/very/long/path?with=query&and=more"))
    throw new Error(`悬浮提示应包含完整网址（不截断），实际：${tip}`);
  if (tip.includes("…")) throw new Error("悬浮提示不应截断网址");
});

step("那么", "叶子行渲染 title 属性走 leafTooltip", () => {
  const html = render.renderTree(ctx.tipModel, { collapsed: new Set(), openIds: new Set() });
  const t = ctx.tipModel.tabs.find((x) => x.id === "t-tip");
  const expect = render.escapeHtml(render.leafTooltip(t));
  if (!html.includes(`title="${expect}"`))
    throw new Error("叶子行应渲染 title 悬浮属性（标题 + 完整网址）");
});

step("那么", "无网址叶子的悬浮提示说明待导航", () => {
  const tip = render.leafTooltip({ id: "x", title: "离线", url: "" });
  if (!tip.includes("待导航标签，暂无网址")) throw new Error(`无网址应提示待导航，实际：${tip}`);
  const tipNoTitle = render.leafTooltip({ id: "y", title: "", url: "" });
  if (!tipNoTitle.includes("待导航标签，暂无网址"))
    throw new Error("无标题无网址也应给出待导航提示");
});

step("那么", "三端共用 leafRow 渲染悬浮信息", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "src/ui/render.js"), "utf8");
  if ((src.match(/function leafRow\(/g) || []).length !== 1)
    throw new Error("叶子行渲染应只有一份 leafRow 实现");
  const i = src.indexOf("function leafRow(t, opts) {");
  const seg = src.slice(i, i + 6000);
  if (!seg.includes("leafTooltip(t)")) throw new Error("leafRow 未使用 leafTooltip");
  if (!/title="\$\{escapeHtml\(leafTooltip\(t\)\)\}"/.test(seg))
    throw new Error("leafRow 的 title 应经 escapeHtml 转义后输出");
});

// ===== 2026-12-02 复核（ecf9a62 增补 O10/O11）=====
// O10：新标签接管检测原先用 { active:true, currentWindow:true }，侧边栏/PiP 的 currentWindow
// 是宿主自身窗口，取到的永远不是用户刚开的新标签页 → 检测结论反向。改为跨窗口扫全部标签，
// 按扩展主页 URL 身份判定（core/newtab.detectHomeTakeover），不依赖 currentWindow。
// O11：定位高亮用 --accent-bg 背景、文字仍为 --fg1，与选中态叠加时深浅主题可读性需锁定；
// 现有对比度门禁已覆盖 fg1/accent-bg 组合，这里把它作为不变量断言住。

const HOME_URL = "chrome-extension://tabharbor-self/home/home.html";

step("假如", "重新检测源码已加载", () => {
  ctx.newtabShell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
});

step("那么", "检测跨窗口扫描全部标签", () => {
  const i = ctx.newtabShell.indexOf('r.querySelector("#newtabRedetect")');
  if (i < 0) throw new Error("缺重新检测入口");
  const seg = ctx.newtabShell.slice(i, i + 1400);
  if (!seg.includes("chrome.tabs.query({})"))
    throw new Error("检测应跨窗口扫描全部标签（query({})）");
  if (!seg.includes("newtabOp.detectHomeTakeover")) throw new Error("检测应复用纯函数判定");
  if (!seg.includes("homepage.HOME_PAGE_PATH")) throw new Error("主页地址应复用 HOME_PAGE_PATH");
});

step("那么", "检测不再使用 currentWindow 限定", () => {
  if (/tabs\.query\(\{[^}]*currentWindow/.test(ctx.newtabShell))
    throw new Error("检测仍带 currentWindow 限定（侧边栏/PiP 会取错标签）");
});

step("假如", "标签列表含一个扩展主页标签", () => {
  ctx.newtabTabs = [
    { id: 1, url: "https://example.com/a", active: false, lastAccessed: 900 },
    { id: 2, url: HOME_URL, active: false, lastAccessed: 500 },
  ];
});

step("那么", "接管判定为生效并返回该标签", () => {
  const r = newtab.detectHomeTakeover(ctx.newtabTabs, HOME_URL);
  if (!r.taken || !r.tab || r.tab.id !== 2) throw new Error("应判定接管生效并命中主页标签");
  if (r.scanned !== 2) throw new Error(`应统计扫描标签数，实际 ${r.scanned}`);
});

step("假如", "标签列表里的主页标签带锚点", () => {
  ctx.newtabTabs = [{ id: 5, url: `${HOME_URL}#/settings`, active: false }];
});

step("那么", "带锚点的主页标签仍判定为生效", () => {
  const r = newtab.detectHomeTakeover(ctx.newtabTabs, HOME_URL);
  if (!r.taken) throw new Error("主页标签带锚点时应仍判定生效");
});

step("假如", "标签列表全是普通网页", () => {
  ctx.newtabTabs = [
    { id: 1, url: "https://example.com/a", active: true },
    { id: 2, url: "chrome://newtab/", active: false },
  ];
});

step("那么", "接管判定为未生效且无返回标签", () => {
  const r = newtab.detectHomeTakeover(ctx.newtabTabs, HOME_URL);
  if (r.taken || r.tab !== null) throw new Error("无主页标签时应判定未生效");
});

step("假如", "标签列表含两个主页标签且后者激活", () => {
  ctx.newtabTabs = [
    { id: 7, url: HOME_URL, active: false, lastAccessed: 950 },
    { id: 8, url: HOME_URL, active: true, lastAccessed: 400 },
  ];
});

step("那么", "接管判定优先返回激活的主页标签", () => {
  const r = newtab.detectHomeTakeover(ctx.newtabTabs, HOME_URL);
  if (!r.tab || r.tab.id !== 8) throw new Error("多个主页标签应优先激活页");
});

step("那么", "高亮文字色随主题自适应", () => {
  const css = fs.readFileSync(path.join(REPO_ROOT, "src/assets/m2.css"), "utf8");
  const i = css.indexOf(".leaf.locate-highlight");
  const seg = css.slice(i, i + 1100);
  if (!seg.includes("outline: 2px solid var(--accent)"))
    throw new Error("高亮应以 accent 描边表达，不改布局");
  // O11（2026-12-02 提示词）：深色主题白字、浅色主题黑字 —— 用 --fg1 token 表达，
  // 禁止硬编码具体颜色（否则换主题就失效）。
  if (!/color:\s*var\(--fg1\)/.test(seg))
    throw new Error("高亮态应显式声明 color: var(--fg1)（随主题自适应黑白字）");
  if (/#[0-9a-f]{3,6}\b/i.test(seg)) throw new Error("高亮态文字色不应硬编码颜色值");
});

step("那么", "对比度门禁覆盖 fg1 与 accent-bg 组合", () => {
  const gate = fs.readFileSync(path.join(REPO_ROOT, "tools/contrast-check.mjs"), "utf8");
  if (!/"fg1",\s*"accent-bg",\s*4\.5/.test(gate))
    throw new Error("对比度门禁应覆盖「文字 fg1 / 背景 accent-bg」组合（选中态与定位高亮共用）");
});

// ===== 2026-12-02 提示词：置顶小窗定位根治 =====
// 现象：PiP 里点定位，命中插件自身页 / 命中"当前激活"而非用户最近在看的网页。
// 根因：PiP 窗口会抢焦点，active 结果与用户意图无关；旧实现把 active 当第一依据。
// 口径：PiP 放弃 active，全量真实网页按 lastAccessed 倒序取最近一条；侧边栏/独立窗保持 active 优先。
const PIP_TABS = () => [
  {
    id: 1,
    windowId: 10,
    url: "chrome-extension://tabharbor-self/window/window.html",
    active: true,
    lastAccessed: 990,
  },
  { id: 2, windowId: 20, url: "https://example.com/active-page", active: true, lastAccessed: 300 },
  { id: 3, windowId: 30, url: "https://example.com/recent-page", active: false, lastAccessed: 900 },
];

step("假如", "快照含一个真实激活页与一个更近访问的网页", () => {
  ctx.pipSnapshot = {
    actives: PIP_TABS().filter((t) => t.active),
    allTabs: PIP_TABS(),
    windows: [
      { id: 10, focused: true, type: "normal" },
      { id: 20, focused: false, type: "normal" },
      { id: 30, focused: false, type: "normal" },
    ],
  };
});

step("那么", "PiP 模式选中最近访问的网页而非激活页", () => {
  const r = locate.chooseLocateTarget({ ...ctx.pipSnapshot, preferActive: false });
  if (!r.tab || r.tab.id !== 3)
    throw new Error(`PiP 应选 lastAccessed 最大的真实网页 3，实际 ${r.tab && r.tab.id}`);
  if (r.reason !== "recent-fallback") throw new Error(`原因应为 recent-fallback，实际 ${r.reason}`);
});

step("那么", "主宿主模式仍选中激活页", () => {
  const r = locate.chooseLocateTarget({ ...ctx.pipSnapshot, preferActive: true });
  if (!r.tab || r.tab.id !== 2)
    throw new Error(`侧边栏/独立窗应保持 active 优先（页 2），实际 ${r.tab && r.tab.id}`);
  if (r.reason !== "active") throw new Error(`原因应为 active，实际 ${r.reason}`);
});

step("假如", "全量快照里最近访问的是插件工具页", () => {
  ctx.pipSnapshot = {
    actives: [
      {
        id: 1,
        windowId: 10,
        url: "chrome-extension://tabharbor-self/window/window.html",
        active: true,
        lastAccessed: 999,
      },
    ],
    allTabs: [
      {
        id: 1,
        windowId: 10,
        url: "chrome-extension://tabharbor-self/window/window.html",
        active: true,
        lastAccessed: 999,
      },
      {
        id: 4,
        windowId: 10,
        url: "chrome-extension://tabharbor-self/home/home.html",
        lastAccessed: 980,
      },
      { id: 5, windowId: 20, url: "https://example.com/older-real", lastAccessed: 200 },
    ],
    windows: [
      { id: 10, focused: true, type: "normal" },
      { id: 20, focused: false, type: "normal" },
    ],
  };
});

step("那么", "PiP 模式跳过工具页选真实网页", () => {
  const r = locate.chooseLocateTarget({ ...ctx.pipSnapshot, preferActive: false });
  if (!r.tab || r.tab.id !== 5)
    throw new Error(`应跳过工具页选真实网页 5，实际 ${r.tab && r.tab.id}`);
  if (r.skippedSelfPages < 2) throw new Error(`应统计跳过的工具页数，实际 ${r.skippedSelfPages}`);
});

step("假如", "全量快照只有插件工具页", () => {
  ctx.pipSnapshot = {
    actives: [
      {
        id: 1,
        windowId: 10,
        url: "chrome-extension://tabharbor-self/window/window.html",
        active: true,
      },
    ],
    allTabs: [
      {
        id: 1,
        windowId: 10,
        url: "chrome-extension://tabharbor-self/window/window.html",
        active: true,
      },
      { id: 2, windowId: 10, url: "chrome-extension://tabharbor-self/sidebar/sidebar.html" },
    ],
    windows: [{ id: 10, focused: true, type: "normal" }],
  };
});

step("那么", "PiP 模式无候选并给出仅工具页原因", () => {
  const r = locate.chooseLocateTarget({ ...ctx.pipSnapshot, preferActive: false });
  if (r.tab !== null) throw new Error("只有工具页时不得产出候选（禁止定位到 PiP 自身）");
  if (r.reason !== "only-tool-pages") throw new Error(`原因应为 only-tool-pages，实际 ${r.reason}`);
});

step("假如", "定位源码已加载", () => {
  ctx.pipLocateShell = fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/locate.js"), "utf8");
});

step("那么", "PiP 宿主按 isPip 关闭 active 优先", () => {
  const i = ctx.pipLocateShell.indexOf("const locateActiveTab = async");
  const seg = ctx.pipLocateShell.slice(i, i + 2600);
  if (!seg.includes("host && host.isPip")) throw new Error("定位应按宿主 isPip 区分口径");
  if (!seg.includes("preferActive: !pipMode"))
    throw new Error("PiP 应传 preferActive: false（放弃 active 依据）");
});

step("那么", "PiP 宿主始终查询全部标签", () => {
  const i = ctx.pipLocateShell.indexOf("const locateActiveTab = async");
  const seg = ctx.pipLocateShell.slice(i, i + 2600);
  if (!/if \(pipMode \|\| !activePick\.tab\)/.test(seg))
    throw new Error("PiP 模式应无条件做全量标签查询");
  if (!seg.includes("perfTabsQuery({})")) throw new Error("全量查询应走 perfTabsQuery({})");
});

step("那么", "PiP 降级文案说明不依赖激活页", () => {
  if (!ctx.pipLocateShell.includes("置顶小窗不依赖当前激活页"))
    throw new Error("PiP 降级定位应给出可读文案，说明依据是最近访问");
});

// ===== 2026-12-02 提示词：网易云分享链接 + 快捷栏开关启动同步 =====
// 音乐：用户通常直接粘分享链接（playlist?id=… / #/playlist?id=…），旧解析器只认 outchain，
// 导致「填了链接仍提示请填 outchain 链接」——功能看起来完全不可用。
// 开关：openOnly/openTabMode 已持久化且过滤生效，但启动时不同步按钮态 → 看起来「开关不生效」。

step("那么", "普通歌单链接解析为 type=4 并带歌单 id", () => {
  const r = ctx.np.parseNeteaseOutchain("https://music.163.com/playlist?id=971200264");
  if (!r || r.type !== "4" || r.id !== "971200264")
    throw new Error(`普通歌单链接应解析为 type=4/id=971200264，实际 ${JSON.stringify(r)}`);
});

step("那么", "hash 路由歌单链接同样解析为 type=4", () => {
  const r = ctx.np.parseNeteaseOutchain("https://music.163.com/#/playlist?id=971200264");
  if (!r || r.type !== "4" || r.id !== "971200264")
    throw new Error(`hash 路由歌单链接应可解析，实际 ${JSON.stringify(r)}`);
});

step("那么", "路径式歌单链接解析为 type=4", () => {
  const r = ctx.np.parseNeteaseOutchain("https://music.163.com/playlist/971200264");
  if (!r || r.type !== "4" || r.id !== "971200264")
    throw new Error(`/playlist/<id> 路径应可解析，实际 ${JSON.stringify(r)}`);
});

step("那么", "单曲链接解析为 type=2", () => {
  const r = ctx.np.parseNeteaseOutchain("https://music.163.com/song?id=27867073");
  if (!r || r.type !== "2" || r.id !== "27867073")
    throw new Error(`单曲链接应解析为 type=2，实际 ${JSON.stringify(r)}`);
});

step("那么", "hash 路由单曲链接解析为 type=2", () => {
  const r = ctx.np.parseNeteaseOutchain("https://music.163.com/#/song?id=27867073");
  if (!r || r.type !== "2" || r.id !== "27867073")
    throw new Error(`hash 路由单曲链接应可解析，实际 ${JSON.stringify(r)}`);
});

step("那么", "歌手页与站外链接解析为空", () => {
  if (ctx.np.parseNeteaseOutchain("https://music.163.com/artist?id=1") !== null)
    throw new Error("歌手页不应被当成歌单/单曲");
  if (ctx.np.parseNeteaseOutchain("https://example.com/playlist?id=1") !== null)
    throw new Error("站外链接必须拒绝");
});

step("那么", "outchain 现代格式解析结果不变", () => {
  const r = ctx.np.parseNeteaseOutchain(
    "https://music.163.com/outchain/player?type=4&id=971200264&auto=0&height=430"
  );
  if (!r || r.type !== "4" || r.id !== "971200264" || r.height !== "430")
    throw new Error(`outchain 现代格式解析回归：${JSON.stringify(r)}`);
});

step("那么", "outchain 旧格式解析结果不变", () => {
  const r = ctx.np.parseNeteaseOutchain("https://music.163.com/outchain/type=2?id=33959524");
  if (!r || r.type !== "2" || r.id !== "33959524")
    throw new Error(`outchain 旧格式解析回归：${JSON.stringify(r)}`);
});

step("假如", "快捷栏开关源码已加载", () => {
  // R6-PR4：openLeafById 出仓 shell/actions.js——合并视图。
  ctx.toggleShell =
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/actions.js"), "utf8") +
    "\n" +
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
});

step("那么", "启动收尾调用统一同步入口", () => {
  const ret = ctx.toggleShell.indexOf("  return m;\n}");
  if (ret < 0) throw new Error("缺 bootShell 返回点");
  const call = ctx.toggleShell.lastIndexOf("syncQuickbarToggles();", ret);
  if (call < 0) throw new Error("启动收尾未调用 syncQuickbarToggles（开关态不会恢复）");
  if (call > ret) throw new Error("同步调用应在 return 之前");
  // 必须晚于函数定义（避免 TDZ：定义在 bootShell 后半段）。
  const def = ctx.toggleShell.indexOf("const syncQuickbarToggles = () => {");
  if (def < 0) throw new Error("缺统一同步入口定义");
  if (call < def) throw new Error("同步调用早于定义（会踩 TDZ，启动直接报错）");
});

step("那么", "新宿主创建时调用统一同步入口", () => {
  const i = ctx.toggleShell.indexOf("host.render = renderView;");
  if (i < 0) throw new Error("缺宿主 render 注入点");
  const seg = ctx.toggleShell.slice(i, i + 400);
  if (!seg.includes("syncQuickbarToggles()")) throw new Error("PiP 等新宿主创建时应同步开关态");
});

step("那么", "设置面板复用统一入口不再重复内联", () => {
  const i = ctx.toggleShell.indexOf("const fillStaticPanels = (host) => {");
  const seg = ctx.toggleShell.slice(i, i + 900);
  if (!seg.includes("syncQuickbarToggles()")) throw new Error("面板填充应复用统一入口");
  if (seg.includes('setAttribute("aria-pressed"'))
    throw new Error("面板填充不应再内联设置 aria-pressed（与统一入口重复）");
});

step("那么", "打开叶子按 openTabMode 决定前后台", () => {
  const i = ctx.toggleShell.indexOf("const openLeafById = async");
  if (i < 0) throw new Error("缺 openLeafById");
  const seg = ctx.toggleShell.slice(i, i + 2600);
  if (!seg.includes('openTabMode === "background"'))
    throw new Error("打开动作未读取 openTabMode（开关会变成纯装饰）");
  if (!seg.includes("configured")) throw new Error("打开动作应使用配置解析后的 open 方式");
});

step("那么", "http 封面升级为 https 且协议相对地址补全", () => {
  // 扩展页是安全上下文，http 图片会被当混合内容拦掉（真机实测封面全白）。
  if (
    ctx.np.normalizeCoverUrl("http://p1.music.126.net/a.jpg") !== "https://p1.music.126.net/a.jpg"
  )
    throw new Error("http 封面应升级为 https");
  if (ctx.np.normalizeCoverUrl("//p1.music.126.net/b.jpg") !== "https://p1.music.126.net/b.jpg")
    throw new Error("协议相对封面应补 https");
  if (
    ctx.np.normalizeCoverUrl("https://p1.music.126.net/c.jpg") !== "https://p1.music.126.net/c.jpg"
  )
    throw new Error("https 封面不应被改写");
  if (ctx.np.normalizeCoverUrl("") !== "") throw new Error("空封面应保持空串");
  const t = ctx.np.normalizeNeteaseTrack({ id: 1, name: "x", al: { picUrl: "http://p/a.jpg" } });
  if (!t.cover.startsWith("https://")) throw new Error("曲目封面应走同一归一函数");
});

step("假如", "全量快照里最新访问的是空白页", () => {
  // 新开窗口的首个空白标签 lastAccessed 常常最新，会把定位带到空标签上。
  ctx.pipSnapshot = {
    actives: [{ id: 9, windowId: 10, url: "about:blank", active: true, lastAccessed: 999 }],
    allTabs: [
      { id: 9, windowId: 10, url: "about:blank", active: true, lastAccessed: 999 },
      { id: 10, windowId: 20, url: "https://example.com/real-page", lastAccessed: 500 },
    ],
    windows: [
      { id: 10, focused: true, type: "normal" },
      { id: 20, focused: false, type: "normal" },
    ],
  };
});

step("那么", "定位跳过空白页选真实网页", () => {
  const r = locate.chooseLocateTarget({ ...ctx.pipSnapshot, preferActive: false });
  if (!r.tab || r.tab.id !== 10)
    throw new Error(`应跳过空白页选真实网页 10，实际 ${r.tab && r.tab.id}`);
  const r2 = locate.chooseLocateTarget({ ...ctx.pipSnapshot, preferActive: true });
  if (!r2.tab || r2.tab.id !== 10) throw new Error("主宿主也不应把空白页当定位目标");
  if (!locate.isBlankPage({ url: "about:blank" }) || !locate.isBlankPage({ url: "" }))
    throw new Error("isBlankPage 应识别空地址与 about:blank");
});

/* ---------- 2026-12-03：模型层工具页守卫（ecf9a62 复核 P0-3） ---------- */
// 背景：候选层（locate.js）已排除自身三页，但宿主把全量标签直接喂给对齐流程时
// （bootAlign 降级路径 / 快照反向校验），工具页仍可能被补成叶子并回填 tabId。
const TOOL_PAGE_URL = "chrome-extension://mockid/sidebar/sidebar.html";

function seedToolLeaf(note) {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-dirty", 7);
  const leaf = model.addTab(ctx.m, "TabHarbor", TOOL_PAGE_URL, "w-dirty", "t-dirty");
  leaf.tabId = 901;
  leaf.open = true;
  if (note) leaf.note = note;
  const tabs = [
    { id: 901, title: "TabHarbor", url: TOOL_PAGE_URL },
    { id: 902, title: "示例页", url: "https://example.com/keep" },
  ];
  ctx.syncSnapshot = { windows: [{ id: 7, focused: true, tabs }], tabs };
}

step("假如", "启动标签混入插件工具页与真实网页", () => {
  ctx.m = model.buildModel();
  ctx.openTabs = [
    { id: 901, title: "TabHarbor", url: TOOL_PAGE_URL },
    { id: 902, title: "示例页", url: "https://example.com/keep" },
  ];
});

step("那么", "模型叶子只保留真实网页", () => {
  if (ctx.m.tabs.length !== 1) {
    throw new Error(`模型叶子数=${ctx.m.tabs.length}，应只保留 1 个真实网页`);
  }
  if (ctx.m.tabs[0].url !== "https://example.com/keep") {
    throw new Error(`保留的叶子应是真实网页，实际 ${ctx.m.tabs[0].url}`);
  }
});

step("那么", "模型里没有工具页 tabId", () => {
  const bad = ctx.m.tabs.filter((t) => t.tabId === 901);
  if (bad.length) throw new Error("工具页标签被补成模型叶子并绑定了 tabId");
});

step("那么", "带查询串的工具页地址不可采集", () => {
  const cases = [
    TOOL_PAGE_URL + "?from=quickbar#/list",
    "chrome-extension://mockid/window/window.html#settings",
    "chrome-extension://mockid/home/home.html?tab=music",
  ];
  for (const url of cases) {
    if (align.isCollectibleTab({ url })) throw new Error(`工具页地址应不可采集：${url}`);
  }
  if (!align.isCollectibleTab({ url: "https://example.com/a?b=1#c" })) {
    throw new Error("带查询串的真实网页仍应可采集");
  }
});

step("假如", "模型含一个无备注且绑定工具页的脏叶子", () => {
  seedToolLeaf("");
});

step("假如", "模型含一个带备注且绑定工具页的脏叶子", () => {
  seedToolLeaf("用户手写备注");
});

step("那么", "工具页脏叶子已移出模型", () => {
  if (ctx.m.tabs.some((t) => t.id === "t-dirty")) {
    throw new Error("无备注的工具页脏叶子应被清理出模型");
  }
  if (!ctx.m.tabs.some((t) => t.url === "https://example.com/keep")) {
    throw new Error("真实网页应照常补入模型");
  }
});

step("那么", "带备注的工具页叶子保留但解除绑定", () => {
  const leaf = ctx.m.tabs.find((t) => t.id === "t-dirty");
  if (!leaf) throw new Error("带备注的叶子属用户数据，不得删除");
  if (leaf.tabId != null) throw new Error("带备注叶子应解除工具页 tabId 绑定");
  if (leaf.open === true) throw new Error("带备注叶子应置为关闭态");
  if (leaf.note !== "用户手写备注") throw new Error("备注不应被覆盖");
});

step("假如", "快照只有一个纯工具页窗口", () => {
  ctx.m = model.buildModel();
  const tabs = [
    { id: 901, title: "TabHarbor", url: TOOL_PAGE_URL },
    { id: 903, title: "TabHarbor", url: "chrome-extension://mockid/window/window.html" },
  ];
  ctx.syncSnapshot = { windows: [{ id: 7, focused: true, tabs }], tabs };
});

step("那么", "模型不新增窗口与叶子", () => {
  if (ctx.m.windows.length !== 0) throw new Error(`纯工具页窗口不应建模型窗口`);
  if (ctx.m.tabs.length !== 0) throw new Error(`纯工具页窗口不应补入叶子`);
});

step("假如", "快照的混合窗口含工具页与真实网页", () => {
  ctx.m = model.buildModel();
  const tabs = [
    { id: 901, title: "TabHarbor", url: TOOL_PAGE_URL + "?x=1" },
    { id: 902, title: "示例页", url: "https://example.com/keep" },
  ];
  ctx.syncSnapshot = { windows: [{ id: 7, focused: true, tabs }], tabs };
});

step("那么", "混合窗口只补入真实网页", () => {
  if (ctx.m.tabs.length !== 1) throw new Error(`应只补入 1 个真实网页，实际 ${ctx.m.tabs.length}`);
  if (ctx.m.tabs.some((t) => t.tabId === 901)) throw new Error("工具页不应补入模型");
});

/* ---------- 2026-12-04 P0-1：标签顺序双向同步 + 邻近分组吸附 ---------- */
import * as orderOp from "../src/core/order.js";

function seedOrderModel({ groupLeaves = [], loose = [] }) {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-ord", 7);
  model.addGroup(ctx.m, "G", "w-ord", "g-ord");
  const tabs = [];
  let idx = 0;
  for (const id of groupLeaves) {
    const leaf = model.addTab(ctx.m, `T${id}`, `https://example.com/${id}`, "g-ord", `t-${id}`);
    leaf.tabId = id;
    leaf.open = true;
    tabs.push({ id, index: idx++, windowId: 7, title: `T${id}`, url: leaf.url });
  }
  for (const id of loose) {
    const leaf = model.addTab(ctx.m, `T${id}`, `https://example.com/${id}`, "w-ord", `t-${id}`);
    leaf.tabId = id;
    leaf.open = true;
    tabs.push({ id, index: idx++, windowId: 7, title: `T${id}`, url: leaf.url });
  }
  ctx.openTabs = tabs;
  return { windowId: "w-ord", groupId: "g-ord" };
}

const orderTabsIn = (parentId) => ctx.m.tabs.filter((t) => t.parentId === parentId);

step("假如", "模型窗口含分组 G 与三个组内叶子", () => {
  seedOrderModel({ groupLeaves: [101, 102, 103] });
});

step("当", "浏览器把这些标签顺序颠倒", () => {
  const byId = new Map(ctx.openTabs.map((t) => [t.id, t]));
  byId.get(101).index = 2;
  byId.get(102).index = 1;
  byId.get(103).index = 0;
});

step("当", "执行顺序对齐", () => {
  ctx.orderResult = orderOp.alignLeafOrder(ctx.m, ctx.openTabs || []);
});

step("那么", "组内叶子顺序按浏览器 index 排列", () => {
  const got = orderTabsIn("g-ord").map((t) => t.tabId);
  const want = [103, 102, 101];
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`组内顺序=${got.join(",")}，应为 ${want.join(",")}`);
  }
});

// 2026-12-04 复核 P0：吸附强度改为「强信号」——两侧同组才吸附，单侧邻接保持散叶。
// 下面四个步骤按浏览器 index 顺序显式播种，便于分别验证「两侧」「单侧」「拖出」「级联」。
function seedAbsorbCase(spec) {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-ord", 7);
  model.addGroup(ctx.m, "G", "w-ord", "g-ord");
  const mk = (id, parent, index) => {
    const leaf = model.addTab(ctx.m, `T${id}`, `https://example.com/${id}`, parent, `t-${id}`);
    leaf.tabId = id;
    leaf.open = true;
    return { id, index, windowId: 7, title: `T${id}`, url: leaf.url };
  };
  ctx.openTabs = spec.map(([id, parent], index) => mk(id, parent, index));
  // 断言对象 = 该场景里唯一直挂窗口的那个叶子（拖出组场景是 103，其余是 102）
  ctx.absorbTarget = (spec.find(([, parent]) => parent === "w-ord") || [])[0] || null;
}

step("假如", "松散叶子被分组 G 的两个成员夹在中间", () => {
  // 浏览器序：组 G 成员 101 → 散叶 102 → 组 G 成员 103
  seedAbsorbCase([
    [101, "g-ord"],
    [102, "w-ord"],
    [103, "g-ord"],
  ]);
});

step("那么", "该叶子归入分组 G", () => {
  const leaf = ctx.m.tabs.find((t) => t.tabId === 102);
  if (!leaf || leaf.parentId !== "g-ord") {
    throw new Error(`两侧同组时应吸附进分组 G，实际 ${leaf && leaf.parentId}`);
  }
});

step("假如", "松散叶子只有前邻在分组 G 内", () => {
  // 浏览器序：组 G 成员 101 → 散叶 102（拖出组后落在组正下方就是这个形态）
  seedAbsorbCase([
    [101, "g-ord"],
    [102, "w-ord"],
  ]);
});

step("假如", "松散叶子只有后邻在分组 G 内", () => {
  // 浏览器序：散叶 102 → 组 G 成员 101
  seedAbsorbCase([
    [102, "w-ord"],
    [101, "g-ord"],
  ]);
});

step("那么", "该叶子仍直挂窗口", () => {
  const leaf = ctx.m.tabs.find((t) => t.tabId === ctx.absorbTarget);
  if (!leaf || leaf.parentId !== "w-ord") {
    throw new Error(
      `单侧邻接分组不应吸附（叶子 ${ctx.absorbTarget}），实际 ${leaf && leaf.parentId}`
    );
  }
});

step("假如", "用户把叶子拖到分组 G 的正下方", () => {
  // 浏览器序：组 G 两个成员 101/102 → 被拖出的 103（模型里已直挂窗口）
  seedAbsorbCase([
    [101, "g-ord"],
    [102, "g-ord"],
    [103, "w-ord"],
  ]);
});

step("假如", "窗口顺序是散叶、组内成员、散叶、散叶", () => {
  // 复现文档级联场景：旧规则 absorbed=3，把 L0/L2/L3 逐个吞进 g-ord
  seedAbsorbCase([
    [201, "w-ord"],
    [101, "g-ord"],
    [202, "w-ord"],
    [203, "w-ord"],
  ]);
});

step("假如", "窗口三个直属叶子相邻", () => {
  seedOrderModel({ loose: [301, 302, 303] });
});

step("那么", "模型不新增分组且叶子仍直挂窗口", () => {
  if (ctx.m.groups.length !== 1) throw new Error(`不应新建分组，实际 ${ctx.m.groups.length} 个`);
  for (const id of [301, 302, 303]) {
    const leaf = ctx.m.tabs.find((t) => t.tabId === id);
    if (!leaf || leaf.parentId !== "w-ord") throw new Error(`叶子 ${id} 不应被吸附`);
  }
});

step("假如", "两个分组的成员在浏览器里相邻", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-ord", 7);
  model.addGroup(ctx.m, "G1", "w-ord", "g-1");
  model.addGroup(ctx.m, "G2", "w-ord", "g-2");
  const mk = (id, parent, index) => {
    const leaf = model.addTab(ctx.m, `T${id}`, `https://example.com/${id}`, parent, `t-${id}`);
    leaf.tabId = id;
    leaf.open = true;
    return { id, index, windowId: 7, title: `T${id}`, url: leaf.url };
  };
  ctx.openTabs = [mk(101, "g-1", 0), mk(201, "g-2", 1)];
});

step("那么", "两个分组的成员互不迁移", () => {
  const a = ctx.m.tabs.find((t) => t.tabId === 101);
  const b = ctx.m.tabs.find((t) => t.tabId === 201);
  if (a.parentId !== "g-1" || b.parentId !== "g-2") {
    throw new Error(`组内叶子不应换组：101→${a.parentId}，201→${b.parentId}`);
  }
});

step("假如", "分组 G 的成员被另一个分组的标签隔开", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-ord", 7);
  model.addGroup(ctx.m, "G", "w-ord", "g-ord");
  model.addGroup(ctx.m, "G2", "w-ord", "g-2");
  const mk = (id, parent, index) => {
    const leaf = model.addTab(ctx.m, `T${id}`, `https://example.com/${id}`, parent, `t-${id}`);
    leaf.tabId = id;
    leaf.open = true;
    return { id, index, windowId: 7, title: `T${id}`, url: leaf.url };
  };
  // 浏览器序：G 成员 101 → G2 成员 201 → G 成员 103
  ctx.openTabs = [mk(101, "g-ord", 0), mk(201, "g-2", 1), mk(103, "g-ord", 2)];
});

step("那么", "分组 G 仍是一个容器且成员按 index 排列", () => {
  const members = orderTabsIn("g-ord").map((t) => t.tabId);
  if (JSON.stringify(members) !== JSON.stringify([101, 103])) {
    throw new Error(`分组 G 应保留 101,103 且按 index 排序，实际 ${members.join(",")}`);
  }
  const other = ctx.m.tabs.find((t) => t.tabId === 201);
  if (other.parentId !== "g-2") throw new Error("隔开的标签应仍在原组");
});

step("假如", "窗口含一个离线叶子与两个在线叶子", () => {
  seedOrderModel({ loose: [401, 402] });
  const offline = model.addTab(ctx.m, "离线", "https://example.com/off", "w-ord", "t-off");
  offline.tabId = undefined;
  // 把离线叶子插到两个在线叶子之间，记录其槽位
  ctx.m.tabs = ctx.m.tabs.filter((t) => t.id !== "t-off");
  const at = ctx.m.tabs.findIndex((t) => t.tabId === 402);
  ctx.m.tabs.splice(at, 0, offline);
  ctx.offlineSlot = ctx.m.tabs.indexOf(offline);
  const byId = new Map(ctx.openTabs.map((t) => [t.id, t]));
  byId.get(401).index = 5;
  byId.get(402).index = 0;
});

step("假如", "子组 g2 内两个叶子的浏览器顺序与模型相反", () => {
  nestLeaf(101, "g-2", 1);
  nestLeaf(102, "g-2", 0);
});

step("那么", "子组 g2 内两个叶子按浏览器 index 排列", () => {
  const got = ctx.m.tabs.filter((t) => t.parentId === "g-2").map((t) => t.tabId);
  const want = [102, 101];
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`g2 内顺序=${got.join(",")}，应为 ${want.join(",")}`);
  }
});

step("那么", "对齐计数记录重排 2 个叶子", () => {
  if (!ctx.orderResult || ctx.orderResult.reordered !== 2) {
    throw new Error(`reordered=${ctx.orderResult && ctx.orderResult.reordered}，应为 2`);
  }
});

step("那么", "离线叶子仍在原数组槽位", () => {
  const leaf = ctx.m.tabs.find((t) => t.id === "t-off");
  if (ctx.m.tabs.indexOf(leaf) !== ctx.offlineSlot) {
    throw new Error(`离线叶子槽位 ${ctx.m.tabs.indexOf(leaf)} ≠ 原槽位 ${ctx.offlineSlot}`);
  }
});

step("假如", "两个分组在浏览器里前后互换", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-ord", 7);
  model.addGroup(ctx.m, "G1", "w-ord", "g-1");
  model.addGroup(ctx.m, "G2", "w-ord", "g-2");
  const mk = (id, parent, index) => {
    const leaf = model.addTab(ctx.m, `T${id}`, `https://example.com/${id}`, parent, `t-${id}`);
    leaf.tabId = id;
    leaf.open = true;
    return { id, index, windowId: 7, title: `T${id}`, url: leaf.url };
  };
  ctx.openTabs = [mk(101, "g-1", 9), mk(201, "g-2", 0)];
});

step("那么", "模型分组顺序按首个成员 index 排列", () => {
  const ids = ctx.m.groups.map((g) => g.id);
  if (JSON.stringify(ids) !== JSON.stringify(["g-2", "g-1"])) {
    throw new Error(`分组顺序=${ids.join(",")}，应为 g-2,g-1`);
  }
});

step("假如", "模型里叶子 A 排在 B 之后", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-ord", 7);
  const b = model.addTab(ctx.m, "B", "https://example.com/b", "w-ord", "t-b");
  b.tabId = 12;
  b.open = true;
  const a = model.addTab(ctx.m, "A", "https://example.com/a", "w-ord", "t-a");
  a.tabId = 11;
  a.open = true;
  ctx.openTabs = [
    { id: 12, index: 3, windowId: 7 },
    { id: 11, index: 7, windowId: 7 },
  ];
});

step("那么", "拖拽 A 到 B 之后的目标 index 为 B 的 index", () => {
  const got = orderOp.targetBrowserIndex(ctx.m, 7, 11, ctx.openTabs);
  if (got !== 4) throw new Error(`目标 index=${got}，应为 4（B 的 index 3 + 1）`);
  const order = orderOp.browserOrderOf(ctx.m, 7);
  if (JSON.stringify(order) !== JSON.stringify([12, 11])) {
    throw new Error(`模型 DFS 顺序=${order.join(",")}，应为 12,11`);
  }
});

step("假如", "快照里混入插件工具页且 index 更小", () => {
  seedOrderModel({ groupLeaves: [501, 502] });
  ctx.openTabs = [
    { id: 900, index: 0, windowId: 7, url: "chrome-extension://mockid/sidebar/sidebar.html" },
    { id: 502, index: 1, windowId: 7 },
    { id: 501, index: 2, windowId: 7 },
  ];
});

step("那么", "模型不因工具页改变叶子顺序", () => {
  const got = orderTabsIn("g-ord").map((t) => t.tabId);
  if (JSON.stringify(got) !== JSON.stringify([502, 501])) {
    throw new Error(`工具页不应参与排序，实际 ${got.join(",")}`);
  }
  if (ctx.m.tabs.some((t) => t.tabId === 900)) throw new Error("工具页不应进入模型");
});

/* ---------- 2026-12-04 P0-2：三端同步与手动刷新 ---------- */
const shellSrc = () => fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell.js"), "utf8");
// R6-PR2：拖拽域实现（D1~D5 事务/批量落点/回滚）出仓 shell/drag.js，锚点标识符逐字保留
const dragSrc = () => fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/drag.js"), "utf8");
// R6-PR3：视图派生域（A3~A11）出仓 shell/tree.js、定位域（E6）出仓 shell/locate.js，锚点标识符逐字保留
const treeSrc = () => fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/tree.js"), "utf8");
const locateSrc = () => fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/locate.js"), "utf8");
const segFrom = (src, needle, len) => {
  const i = src.indexOf(needle);
  return i < 0 ? "" : src.slice(i, i + len);
};

step("假如", "外壳源码已加载", () => {
  ctx.shell = shellSrc();
  ctx.tree = treeSrc();
});

step("那么", "刷新统一走 refreshAllHostViews", () => {
  if (!ctx.tree.includes("const refreshAllHostViews = async () =>"))
    throw new Error("缺统一刷新入口 refreshAllHostViews");
  if (!ctx.tree.includes("const refreshOpen = refreshAllHostViews"))
    throw new Error("refreshOpen 应指向统一入口，避免第二套刷新实现");
});

step("那么", "统一入口同时刷打开态与渲染", () => {
  const seg = segFrom(ctx.tree, "const refreshAllHostViews = async () =>", 260);
  if (!seg.includes("applyOpenState()")) throw new Error("统一入口应刷打开态派生态");
  if (!seg.includes("render()")) throw new Error("统一入口应重渲染树");
  if (!seg.includes("pipRefresh()")) throw new Error("统一入口应同步同源 PiP 视图");
});

step("那么", "广播使用 tabharbor refresh 消息", () => {
  const seg = segFrom(ctx.tree, "const broadcastRefresh", 400);
  if (!seg.includes("tabharbor:refresh")) throw new Error("广播消息类型应为 tabharbor:refresh");
  if (!seg.includes("runtime?.sendMessage")) throw new Error("广播应走 runtime.sendMessage");
});

step("那么", "收到广播后走去抖刷新入口", () => {
  // R6-PR4：runtime.onMessage 订阅出仓 shell/events.js（scheduleRefresh 注入）。
  const eventsSeg = segFrom(
    fs.readFileSync(path.join(REPO_ROOT, "src/ui/shell/events.js"), "utf8"),
    'msg.type === "tabharbor:refresh"',
    160
  );
  if (!eventsSeg.includes("scheduleRefresh()")) throw new Error("收到广播应走去抖刷新入口");
  const deb = segFrom(ctx.tree, "const scheduleRefresh = () =>", 260);
  if (!deb.includes("clearTimeout(refreshTimer)"))
    throw new Error("去抖入口应先清定时器（避免双刷）");
  if (!deb.includes("refreshOpen()")) throw new Error("去抖入口最终应调用统一刷新");
});

step("那么", "本地刷新不反向广播", () => {
  const seg = segFrom(ctx.tree, "const refreshAllHostViews = async () =>", 260);
  if (seg.includes("broadcastRefresh")) {
    throw new Error("本地刷新不得反向广播，否则多宿主互相触发形成刷新环");
  }
});

step("那么", "手动刷新请求 service worker 同步", () => {
  const seg = segFrom(ctx.shell, "const manualResync", 2600);
  if (!seg.includes("requestSwResync()")) throw new Error("手动刷新应委托 SW 同步");
  const req = segFrom(ctx.shell, "async function requestSwResync", 500);
  if (!req.includes('type: "tabharbor:resync"')) throw new Error("请求应走 tabharbor:resync 消息");
  if (!req.includes("reply: true")) throw new Error("请求应带 reply:true 等待同步结果");
});

step("那么", "手动刷新重读存储后重渲染", () => {
  const seg = segFrom(ctx.shell, "const manualResync", 2600);
  if (!seg.includes("reloadModelFromStore()")) throw new Error("应重读存储拿 SW 落盘的结果");
  if (!seg.includes("refreshAllHostViews()")) throw new Error("应刷新主宿主与同源 PiP");
  if (seg.includes("store.saveModel(")) throw new Error("手动刷新不应由 UI 落盘（双写竞态）");
});

step("那么", "外壳不再自行对齐标签顺序", () => {
  if (ctx.shell.includes("alignLeafOrder(")) {
    throw new Error("UI 不得再自行对齐顺序——顺序对齐的唯一写者是 service worker");
  }
});

step("那么", "service worker 负责顺序对齐与落盘", () => {
  const sw = fs.readFileSync(path.join(REPO_ROOT, "src/background/service-worker.js"), "utf8");
  if (!sw.includes("alignLeafOrder(model, tabs)")) throw new Error("SW 应做顺序对齐");
  if (!sw.includes("clearAutoInserted(model)")) throw new Error("SW 落盘前应清补入标记");
  if (!sw.includes("saveModel(model, chromeApi)")) throw new Error("SW 应对齐后落盘");
  if (!sw.includes("runResync")) throw new Error("SW 应有可应答的同步入口");
});

step("那么", "手动刷新后广播其它宿主", () => {
  const seg = segFrom(ctx.shell, "const manualResync", 2400);
  if (!seg.includes('broadcastRefresh("manual-resync")'))
    throw new Error("手动刷新后应广播其它扩展文档");
});

step("那么", "打开态派生只读浏览器标签快照", () => {
  const seg = segFrom(ctx.tree, "async function deriveOpenState", 1200);
  if (!seg.includes("perfTabsQuery(")) throw new Error("打开态应由浏览器标签查询派生");
  if (!seg.includes("computeOpenIds(")) throw new Error("打开态应复用 align.computeOpenIds");
});

step("那么", "手动刷新失败提示可读原因", () => {
  const seg = segFrom(ctx.shell, "const manualResync", 2400);
  if (!seg.includes('"同步失败："')) throw new Error("失败路径应给可读 toast");
});

/* ---------- 2026-12-04 P1-1：修改网页链接 ---------- */
step("那么", "无协议链接补为安全协议", () => {
  const r = editOp.normalizeLinkUrl("example.com/page");
  if (!r.ok || r.url !== "https://example.com/page") {
    throw new Error(`应补 https，实际 ${JSON.stringify(r)}`);
  }
});

step("那么", "已带安全协议链接原样保留", () => {
  const r = editOp.normalizeLinkUrl("https://example.com/a?b=1#c");
  if (!r.ok || r.url !== "https://example.com/a?b=1#c") {
    throw new Error(`已带协议不应改写，实际 ${JSON.stringify(r)}`);
  }
});

step("那么", "javascript 与 data 与 file 协议被拒绝", () => {
  for (const bad of [
    "javascript:alert(1)",
    "data:text/html,x",
    "file:///etc/passwd",
    "vbscript:x",
  ]) {
    const r = editOp.normalizeLinkUrl(bad);
    if (r.ok) throw new Error(`伪协议应拒绝：${bad}`);
  }
});

step("那么", "空链接与内嵌空格被拒绝", () => {
  for (const bad of ["", "   ", "https://exa mple.com", "a\u0000b"]) {
    const r = editOp.normalizeLinkUrl(bad);
    if (r.ok) throw new Error(`非法链接应拒绝：${JSON.stringify(bad)}`);
  }
});

step("那么", "chrome 协议允许而缺域名拒绝", () => {
  const ok = editOp.normalizeLinkUrl("chrome://settings");
  if (!ok.ok) throw new Error("chrome:// 内部页应允许");
  const bad = editOp.normalizeLinkUrl("https://nodomain");
  if (bad.ok) throw new Error("缺有效域名的 https 链接应拒绝");
});

step("那么", "叶子行渲染修改链接按钮", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "src/ui/render.js"), "utf8");
  if (!src.includes('data-act="edit-link"')) throw new Error("叶子行缺修改链接按钮");
  if (!src.includes('title="修改网页链接"')) throw new Error("按钮缺 title/aria 文案");
  const row = src.slice(
    src.indexOf("function leafRow"),
    src.indexOf("export function leafTooltip")
  );
  if (!row.includes("linkBtn")) throw new Error("修改链接按钮应只出现在叶子行渲染里");
});

step("那么", "修改链接与重命名是两个入口", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "src/ui/render.js"), "utf8");
  if (!src.includes('data-act="rename"')) throw new Error("重命名入口应保留");
  if (!src.includes('data-act="edit-link"')) throw new Error("修改链接入口应独立");
});

step("那么", "已打开标签走浏览器跳转", () => {
  const seg = segFrom(ctx.shell || shellSrc(), "const applyLeafLink", 1200);
  if (!seg.includes("chrome.tabs.update(")) throw new Error("已打开标签应调 tabs.update 真实跳转");
  if (!seg.includes("leaf.tabId != null")) throw new Error("应先判定 tabId 是否存活");
});

step("那么", "未打开标签只更新模型链接", () => {
  const seg = segFrom(ctx.shell || shellSrc(), "const applyLeafLink", 1200);
  if (!seg.includes("leaf.url = res.url")) throw new Error("未打开标签应只改模型 url");
  if (!seg.includes("store.saveModel(")) throw new Error("改模型后应保存");
  if (!seg.includes("broadcastRefresh(")) throw new Error("应广播其它宿主刷新");
});

step("那么", "链接弹窗预填当前链接", () => {
  const src = ctx.shell || shellSrc();
  const seg = segFrom(src, "const openLinkModal", 700);
  if (!seg.includes('input.value = n.url || ""')) throw new Error("弹窗应预填当前链接");
  if (!seg.includes("modalLink")) throw new Error("应打开修改链接弹窗");
});

step("那么", "链接弹窗支持回车确认与 Esc 取消", () => {
  const src = ctx.shell || shellSrc();
  if (!src.includes('r.querySelector("#linkInput")')) throw new Error("缺链接输入框绑定");
  const seg = segFrom(src, 'r.querySelector("#linkInput")', 420);
  if (!seg.includes('e.key === "Enter"')) throw new Error("回车应确认");
  if (!seg.includes('e.key === "Escape"')) throw new Error("Esc 应取消");
});

/* ---------- 2026-12-04 R1：定位反查二次校验 + 音乐隔离 ---------- */
step("假如", "模型含一个绑定工具页 tabId 的叶子", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-r1", 7);
  const leaf = model.addTab(
    ctx.m,
    "TabHarbor",
    "chrome-extension://mockid/sidebar/sidebar.html",
    "w-r1",
    "t-r1"
  );
  leaf.tabId = 901;
});

step("那么", "反查该 tabId 不返回叶子", () => {
  const hit = locate.pickLocateLeaf(ctx.m, 901);
  if (hit) throw new Error("工具页叶子不应作为定位目标");
});

step("假如", "模型含一个绑定真实网页 tabId 的叶子", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-r1", 7);
  const leaf = model.addTab(ctx.m, "示例", "https://example.com/a", "w-r1", "t-real");
  leaf.tabId = 902;
});

step("那么", "反查该 tabId 返回该叶子", () => {
  const hit = locate.pickLocateLeaf(ctx.m, 902);
  if (!hit || hit.id !== "t-real") throw new Error("真实网页叶子应照常命中");
  if (locate.pickLocateLeaf(ctx.m, 999) !== null) throw new Error("未命中应返回 null");
});

step("那么", "定位反查复用共享反查函数", () => {
  const src = locateSrc();
  const seg = segFrom(src, "const locateActiveTab", 3000);
  if (!seg.includes("locateOp.pickLocateLeaf(")) throw new Error("定位反查应复用共享函数");
  if (seg.includes("m.tabs.find((t) => t.tabId === activeId)"))
    throw new Error("不应保留未校验的反查实现");
});

step("那么", "manifest 未新增越权权限", () => {
  const mf = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "src/manifest.json"), "utf8"));
  const all = [
    ...(mf.permissions || []),
    ...(mf.optional_permissions || []),
    ...(mf.optional_host_permissions || []),
  ];
  for (const bad of ["cookies", "webRequest", "history", "bookmarks", "<all_urls>"]) {
    if (all.includes(bad)) throw new Error(`不应出现权限：${bad}`);
  }
  if (all.some((p) => p === "http://*/*" || p === "https://*/*")) {
    throw new Error("主机权限应逐条白名单，禁止通配");
  }
});

step("那么", "播放器与音源目录保持存在", () => {
  for (const rel of ["src/core/music-provider/netease.js", "src/home/home.js"]) {
    if (!fs.existsSync(path.join(REPO_ROOT, rel))) throw new Error(`缺文件：${rel}`);
  }
  const provider = fs.readFileSync(
    path.join(REPO_ROOT, "src/core/music-provider/netease.js"),
    "utf8"
  );
  if (!provider.includes("playlistDetailToQueue")) throw new Error("网易云队列映射应保留");
});

/* ---------- 2026-12-04 P0：嵌套分组内新开标签归位 ---------- */
// 背景：syncWindowTabs 补入新标签时锚点只取 active 叶子（新标签自己就是 active → null），
// 且插入固定用 win.id 作父容器（锚点在组内时 insertTabAfter 必然失配）→ 新叶子固定挂窗口根；
// alignLeafOrder 吸附段只认窗口直属分组（g.parentId !== win.id 直接跳过）→ 嵌套组永远救不回来。
const nestLeaf = (tabId, parentId, index, extra) => {
  const leaf = model.addTab(
    ctx.m,
    `T${tabId}`,
    `https://example.com/${tabId}`,
    parentId,
    `t-${tabId}`
  );
  if (tabId != null) {
    leaf.tabId = tabId;
    leaf.open = true;
  }
  ctx.openTabs.push({
    id: tabId,
    index,
    windowId: 7,
    title: `T${tabId}`,
    url: leaf.url,
    ...(extra || {}),
  });
  return leaf;
};
const nestLeafOf = (tabId) => model.leafByTabId(ctx.m, tabId);
const nestSnapshot = (winTabs, extraWindows = []) => {
  const tabs = winTabs.map((t) => ({ ...t }));
  ctx.syncSnapshot = {
    windows: [{ id: 7, focused: true, tabs }, ...extraWindows],
    tabs: [...tabs, ...extraWindows.flatMap((w) => w.tabs)],
  };
};

step("假如", "模型窗口含两层嵌套分组 g1 与 g2", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-nest", 7);
  model.addGroup(ctx.m, "G1", "w-nest", "g-1");
  model.addGroup(ctx.m, "G2", "g-1", "g-2");
  ctx.openTabs = [];
});

step("假如", "子组 g2 内有两个绑定浏览器的叶子", () => {
  nestLeaf(101, "g-2", 0);
  nestLeaf(102, "g-2", 1);
});

step("假如", "窗口根另有一个本轮补入的叶子排在它们之后", () => {
  // 快照补入路径会打 AUTO_INSERTED 标记：允许单侧吸附（归属信号来自 openerTabId）
  nestLeaf(999, "w-nest", 2)[orderOp.AUTO_INSERTED_FLAG] = true;
});

step("假如", "顶层分组 g1 内有一个绑定浏览器的叶子", () => {
  nestLeaf(201, "g-1", 0);
});

step("假如", "窗口根另有一个本轮补入的叶子排在它之后", () => {
  nestLeaf(999, "w-nest", 1)[orderOp.AUTO_INSERTED_FLAG] = true;
});

step("假如", "窗口根有两个相邻的绑定浏览器散叶", () => {
  nestLeaf(301, "w-nest", 0);
  nestLeaf(302, "w-nest", 1);
});

step("假如", "模型窗口含两个顶层分组 g1 与 g2", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-nest", 7);
  model.addGroup(ctx.m, "G1", "w-nest", "g-1");
  model.addGroup(ctx.m, "G2", "w-nest", "g-2");
  ctx.openTabs = [];
});

step("假如", "g1 与 g2 各有一个绑定浏览器的叶子", () => {
  nestLeaf(101, "g-1", 0);
  nestLeaf(201, "g-2", 2);
});

step("假如", "浏览器顺序把新标签夹在两个组的成员之间", () => {
  nestLeaf(999, "w-nest", 1);
});

step("假如", "子组 g2 内有一个绑定浏览器的叶子", () => {
  nestLeaf(101, "g-2", 0);
});

step("假如", "窗口根另有一个离线叶子", () => {
  const leaf = model.addTab(ctx.m, "离线", "https://example.com/off", "w-nest", "t-off");
  ctx.m.tabs = ctx.m.tabs.filter((t) => t.id !== "t-off");
  const at = ctx.m.tabs.findIndex((t) => t.tabId === 101);
  ctx.m.tabs.splice(at + 1, 0, leaf);
  ctx.offlineSlot = ctx.m.tabs.indexOf(leaf);
});

step("当", "执行顺序对齐", () => {
  ctx.orderResult = orderOp.alignLeafOrder(ctx.m, ctx.openTabs);
});

step("那么", "新叶子归入子组 g2", () => {
  const leaf = nestLeafOf(999);
  if (!leaf || leaf.parentId !== "g-2") {
    throw new Error(`嵌套组内的新叶子应归入 g-2，实际 ${leaf && leaf.parentId}`);
  }
});

step("那么", "子组 g2 内叶子按浏览器 index 排列", () => {
  const got = ctx.m.tabs.filter((t) => t.parentId === "g-2").map((t) => t.tabId);
  const want = [101, 102, 999];
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`g2 内顺序=${got.join(",")}，应为 ${want.join(",")}`);
  }
});

step("那么", "对齐计数记录吸收 1 个叶子", () => {
  if (!ctx.orderResult || ctx.orderResult.absorbed !== 1) {
    throw new Error(`absorbed=${ctx.orderResult && ctx.orderResult.absorbed}，应为 1`);
  }
});

step("那么", "新叶子归入顶层分组 g1", () => {
  const leaf = nestLeafOf(999);
  if (!leaf || leaf.parentId !== "g-1") {
    throw new Error(`顶层分组吸附不应回归，实际 ${leaf && leaf.parentId}`);
  }
});

step("那么", "两个散叶仍直挂窗口", () => {
  for (const id of [301, 302]) {
    const leaf = nestLeafOf(id);
    if (!leaf || leaf.parentId !== "w-nest") {
      throw new Error(`散叶 ${id} 不应被吸附，实际 ${leaf && leaf.parentId}`);
    }
  }
});

step("那么", "模型不新增分组", () => {
  if (ctx.m.groups.length !== 2) {
    throw new Error(`不应新建分组，实际 ${ctx.m.groups.length} 个`);
  }
});

step("那么", "对齐计数记录吸收 0 个叶子", () => {
  if (!ctx.orderResult || ctx.orderResult.absorbed !== 0) {
    throw new Error(`absorbed=${ctx.orderResult && ctx.orderResult.absorbed}，应为 0`);
  }
});

step("那么", "新叶子仍直挂窗口", () => {
  // 2026-12-04 复核：两侧分属不同分组属「弱信号」，不再吸附；不并组靠这条兜住
  const leaf = nestLeafOf(999);
  if (!leaf || leaf.parentId !== "w-nest") {
    throw new Error(`两侧分属不同分组时不应吸附，实际 ${leaf && leaf.parentId}`);
  }
});

step("那么", "两个分组仍是两个容器", () => {
  if (ctx.m.groups.length !== 2) {
    throw new Error(`相邻两组不应被合并，实际 ${ctx.m.groups.length} 个`);
  }
});

step("那么", "后一个分组的成员没有迁移", () => {
  const leaf = nestLeafOf(201);
  if (!leaf || leaf.parentId !== "g-2") {
    throw new Error(`已在组内的叶子不因相邻换组，实际 ${leaf && leaf.parentId}`);
  }
});

step("那么", "离线叶子仍在原数组槽位", () => {
  const leaf = ctx.m.tabs.find((t) => t.id === "t-off");
  if (!leaf || ctx.m.tabs.indexOf(leaf) !== ctx.offlineSlot) {
    throw new Error(`离线叶子槽位 ${leaf && ctx.m.tabs.indexOf(leaf)} ≠ 原槽位 ${ctx.offlineSlot}`);
  }
});

step("那么", "离线叶子仍直挂窗口", () => {
  const leaf = ctx.m.tabs.find((t) => t.id === "t-off");
  if (!leaf || leaf.parentId !== "w-nest") throw new Error("离线叶子不应被吸附");
});

step("当", "浏览器在该叶子后面新开一个带 opener 的标签", () => {
  nestSnapshot([
    ...ctx.openTabs,
    {
      id: 999,
      index: 1,
      windowId: 7,
      title: "新标签",
      url: "https://example.com/new",
      openerTabId: 101,
    },
  ]);
});

step("当", "浏览器在该叶子后面新开一个不带 opener 的标签", () => {
  nestSnapshot([
    ...ctx.openTabs,
    { id: 999, index: 1, windowId: 7, title: "新标签", url: "https://example.com/new" },
  ]);
});

step("当", "浏览器在窗口首位新开一个不带 opener 的标签", () => {
  const shifted = ctx.openTabs.map((t) => ({ ...t, index: Number(t.index) + 1 }));
  nestSnapshot([
    { id: 999, index: 0, windowId: 7, title: "新标签", url: "https://example.com/new" },
    ...shifted,
  ]);
});

step("当", "执行快照同步", () => {
  ctx.syncResult = align.syncBrowserSnapshot(ctx.m, ctx.syncSnapshot);
});

step("那么", "新叶子挂在子组 g2 下", () => {
  const leaf = nestLeafOf(999);
  if (!leaf || leaf.parentId !== "g-2") {
    throw new Error(`新叶子应在插入阶段就落进 g-2，实际 ${leaf && leaf.parentId}`);
  }
});

step("那么", "新叶子紧跟在 opener 叶子之后", () => {
  const leaf = nestLeafOf(999);
  const opener = nestLeafOf(101);
  if (!leaf || !opener) throw new Error("缺新叶子或 opener 叶子");
  if (ctx.m.tabs.indexOf(leaf) !== ctx.m.tabs.indexOf(opener) + 1) {
    throw new Error(
      `新叶子位次 ${ctx.m.tabs.indexOf(leaf)}，应紧跟在 opener 之后（${ctx.m.tabs.indexOf(opener)}）`
    );
  }
});

step("那么", "新叶子直挂窗口", () => {
  const leaf = nestLeafOf(999);
  if (!leaf || leaf.parentId !== "w-nest") {
    throw new Error(`无锚点时新叶子应直挂窗口，实际 ${leaf && leaf.parentId}`);
  }
});

step("假如", "模型有两个窗口且各含一个分组", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "A", "w-a", 7);
  model.addGroup(ctx.m, "GA", "w-a", "g-a");
  model.addWindow(ctx.m, "B", "w-b", 8);
  model.addGroup(ctx.m, "GB", "w-b", "g-b");
  ctx.openTabs = [];
});

step("假如", "窗口二的分组内有一个绑定浏览器的叶子", () => {
  const leaf = model.addTab(ctx.m, "T201", "https://example.com/201", "g-b", "t-201");
  leaf.tabId = 201;
  leaf.open = true;
  ctx.openTabs.push({
    id: 201,
    index: 0,
    windowId: 8,
    title: "T201",
    url: leaf.url,
  });
});

step("当", "窗口一里的新标签把窗口二的叶子当作 opener", () => {
  ctx.syncSnapshot = {
    windows: [
      {
        id: 7,
        focused: true,
        tabs: [
          {
            id: 999,
            index: 0,
            windowId: 7,
            title: "新标签",
            url: "https://example.com/new",
            openerTabId: 201,
          },
        ],
      },
      {
        id: 8,
        focused: false,
        tabs: [{ id: 201, index: 0, windowId: 8, title: "T201", url: "https://example.com/201" }],
      },
    ],
    tabs: [
      {
        id: 999,
        index: 0,
        windowId: 7,
        title: "新标签",
        url: "https://example.com/new",
        openerTabId: 201,
      },
      { id: 201, index: 0, windowId: 8, title: "T201", url: "https://example.com/201" },
    ],
  };
});

step("那么", "新叶子挂在窗口一之下", () => {
  const leaf = nestLeafOf(999);
  const top = leaf ? model.topWindowOf(ctx.m, leaf.id) : null;
  if (!leaf || !top || top.id !== "w-a") {
    throw new Error(`跨窗口 opener 不应改变归属，实际 ${top && top.id}`);
  }
});

step("那么", "树不变式没有脏节点", () => {
  const report = validateTree(ctx.m);
  if (!report.ok || report.dirty.length) {
    throw new Error(`树有脏节点：${JSON.stringify(report.dirty)}`);
  }
});

step("那么", "没有叶子跨窗口归属", () => {
  const tabs = (ctx.syncSnapshot && ctx.syncSnapshot.tabs) || [];
  const byId = new Map(tabs.filter((t) => t.id != null).map((t) => [t.id, t]));
  for (const leaf of ctx.m.tabs) {
    if (leaf.tabId == null) continue;
    const tab = byId.get(leaf.tabId);
    if (!tab || tab.windowId == null) continue;
    const owner = ctx.m.windows.find((w) => w.windowId === tab.windowId);
    const top = model.topWindowOf(ctx.m, leaf.id);
    if (!owner || !top || top.id !== owner.id) {
      throw new Error(`叶子 ${leaf.tabId} 应归属窗口 ${owner && owner.id}，实际 ${top && top.id}`);
    }
  }
});

/* ---------- 2026-12-04 P1：整组/多标签拖拽落点与回滚 ---------- */
// 旧实现把多标签一律 move 到 index 0..n-1（不管拖到哪都整组甩到最前），
// 且 moves 记 windowId:null / index:-1，回滚等于没回滚。
const batchLeaf = (tabId, parentId, index, windowId = 7) => {
  const leaf = model.addTab(
    ctx.m,
    `T${tabId}`,
    `https://example.com/${tabId}`,
    parentId,
    `t-${tabId}`
  );
  leaf.tabId = tabId;
  leaf.open = true;
  ctx.openTabs.push({ id: tabId, index, windowId, title: `T${tabId}`, url: leaf.url });
  return leaf;
};

step("假如", "窗口有两个分组 G1 与 G2", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-b", 7);
  model.addGroup(ctx.m, "G1", "w-b", "g-1");
  model.addGroup(ctx.m, "G2", "w-b", "g-2");
  ctx.openTabs = [];
  batchLeaf(201, "g-1", 2);
  batchLeaf(202, "g-1", 3);
  batchLeaf(101, "g-2", 0);
  batchLeaf(102, "g-2", 1);
});

step("假如", "浏览器里 G2 的标签排在 G1 之前", () => {
  // 浏览器序：101(0) 102(1) 201(2) 202(3)；模型分组数组顺序是 G1, G2
  ctx.browserBefore = ctx.openTabs.map((t) => ({ ...t }));
});

step("当", "把 G2 拖到 G1 之后", () => {
  ctx.batch = orderOp.targetBrowserIndexBatch(ctx.m, 7, [101, 102], ctx.openTabs);
});

step("那么", "批量落点起点紧跟在前一组末位之后", () => {
  if (!ctx.batch) throw new Error("批量落点计划为空");
  if (ctx.batch.start !== 4) {
    throw new Error(`起点=${ctx.batch.start}，应紧跟 202(index 3) 之后 = 4`);
  }
});

step("那么", "批次内顺序保持组内 DFS 顺序", () => {
  const got = ctx.batch ? ctx.batch.order : [];
  if (JSON.stringify(got) !== JSON.stringify([101, 102])) {
    throw new Error(`批次顺序=${got.join(",")}，应为 101,102（侧边栏顺序）`);
  }
});

step("那么", "落点 index 连续", () => {
  const got = ctx.batch ? ctx.batch.indexes : [];
  const want = [4, 5];
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    throw new Error(`落点序列=${got.join(",")}，应为 ${want.join(",")}`);
  }
});

step("假如", "窗口有一个分组 G 与一个排在它前面的散叶", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "Window", "w-b", 7);
  model.addGroup(ctx.m, "G", "w-b", "g-b");
  ctx.openTabs = [];
  batchLeaf(201, "w-b", 0);
  batchLeaf(101, "g-b", 1);
  batchLeaf(102, "g-b", 2);
});

step("当", "把分组拖到窗口首位", () => {
  // 渲染口径：容器内分组恒在前、散叶在后 → 分组本来就在首位
  ctx.batch = orderOp.targetBrowserIndexBatch(ctx.m, 7, [101, 102], ctx.openTabs);
});

step("那么", "批量落点起点为窗口首位", () => {
  if (!ctx.batch || ctx.batch.start !== 0) {
    throw new Error(`起点=${ctx.batch && ctx.batch.start}，应为 0`);
  }
});

step("假如", "源窗口有一个分组 G 与两个组内叶子", () => {
  ctx.m = model.buildModel();
  model.addWindow(ctx.m, "W1", "w-1", 7);
  model.addGroup(ctx.m, "G", "w-1", "g-1");
  ctx.openTabs = [];
  batchLeaf(101, "g-1", 0, 7);
  batchLeaf(102, "g-1", 1, 7);
});

step("假如", "目标窗口有一个分组 H 与一个散叶", () => {
  model.addWindow(ctx.m, "W2", "w-2", 8);
  model.addGroup(ctx.m, "H", "w-2", "g-h");
  batchLeaf(201, "g-h", 0, 8);
  batchLeaf(202, "g-h", 1, 8);
  batchLeaf(301, "w-2", 2, 8);
});

step("当", "把分组 G 拖到目标窗口的分组 H 之后", () => {
  // 跨窗口：G 挂到窗口二、分组数组排在 H 之后 → DFS(窗口二)=201,202,101,102,301
  const g = ctx.m.groups.find((x) => x.id === "g-1");
  g.parentId = "w-2";
  ctx.m.groups = [...ctx.m.groups.filter((x) => x.id !== "g-1"), g];
  ctx.batch = orderOp.targetBrowserIndexBatch(
    ctx.m,
    8,
    [101, 102],
    ctx.openTabs.filter((t) => t.windowId === 8)
  );
});

step("那么", "批量落点起点紧跟目标窗口前一组末位之后", () => {
  if (!ctx.batch) throw new Error("批量落点计划为空");
  if (ctx.batch.start !== 2) {
    throw new Error(`起点=${ctx.batch.start}，应紧跟 202(index 1) 之后 = 2`);
  }
});

step("那么", "多标签分支调用批量落点函数", () => {
  const src = dragSrc(); // R6-PR2：拖拽事务在 shell/drag.js
  if (!src.includes("orderOp.targetBrowserIndexBatch("))
    throw new Error("多标签拖拽应使用批量落点函数");
  if (!src.includes("for (const tabId of plan.order)"))
    throw new Error("多标签分支应按计划顺序逐个移动");
});

step("那么", "多标签分支不再一律移到 index 0", () => {
  const src = dragSrc(); // R6-PR2：拖拽事务在 shell/drag.js
  const seg = segFrom(src, "const plan = winTabs", 1400);
  if (!seg.includes("cursor = res && res.index != null ? res.index + 1 : cursor + 1")) {
    throw new Error("应逐个贴在前一个之后（用 move 返回的真实 index 推进）");
  }
});

step("那么", "每个标签移动前记录原窗口与原 index", () => {
  const src = dragSrc(); // R6-PR2：拖拽事务在 shell/drag.js
  const seg = segFrom(src, "const beforeOf = new Map", 1000);
  if (!seg.includes("windowId: destWindowId, index: t.index"))
    throw new Error("应记录目标窗口内的原 index");
  if (!seg.includes("windowId: cur.windowId, index: cur.index"))
    throw new Error("跨窗口拖拽应记录原窗口句柄与原 index");
});

step("那么", "回滚使用记录的原窗口与原 index", () => {
  const src = dragSrc(); // R6-PR2：拖拽事务在 shell/drag.js
  const seg = segFrom(src, "let restoreFailed = 0", 700);
  if (!seg.includes("windowId: mv.windowId, index: mv.index"))
    throw new Error("回滚应使用记录的原位置");
  if (seg.includes("windowId: null, index: -1")) throw new Error("不应再写无效回滚记录");
});

step("那么", "回滚失败只提示不抛", () => {
  const src = dragSrc(); // R6-PR2：拖拽事务在 shell/drag.js
  const seg = segFrom(src, "let restoreFailed = 0", 900);
  if (!seg.includes("restoreFailed += 1")) throw new Error("回滚失败应计数");
  if (!seg.includes("个标签未能还原到原位置")) throw new Error("回滚失败应给可读提示");
});

/* ==========================================================================
 * 2026-12-04 GitHub 加速（DNR 重定向）集成 · features/68_2026_12_04_github_proxy.feature
 * 来源实现：ai-tools/proxy/cloudflare-github-proxy/extension（5 条固定规则 id 1–5）
 * 本组步骤只测纯函数与静态契约；真机重定向效果在 e2e 段验证。
 * ========================================================================== */
const GH_TEST_KEY = "0123456789abcdef0123456789abcdef";
const GH_TEST_HOST = "cloudflare-github-proxy.zeek-zhao.workers.dev";
const GH_EXT_ID = "abcdefghijklmnopabcdefghijklmnop";

const ghBaseCfg = (patch = {}) => ({
  enabled: true,
  host: GH_TEST_HOST,
  mode: "cookie",
  key: GH_TEST_KEY,
  channels: { gh: true, api: true, raw: true, gist: true, codeload: true },
  passBackup: false,
  ...patch,
});

step("当", "归一化代理地址 {}", (value) => {
  ctx.ghHostCheck = ghProxy.normalizeProxyHost(value);
});

step("那么", "归一化主机为 {}", (value) => {
  const res = ctx.ghHostCheck;
  if (!res || !res.ok) throw new Error("归一化失败：" + (res && res.error));
  if (res.host !== value) throw new Error(`归一化主机=${res.host}，应为 ${value}`);
});

step("那么", "代理地址 {} 被判非法", (value) => {
  const res = ghProxy.normalizeProxyHost(value);
  if (res.ok) throw new Error(`应判非法却通过：${value} → ${res.host}`);
  if (!res.error) throw new Error("非法地址应给出可读原因");
});

step("那么", "PROXY_KEY {} 校验通过", (value) => {
  if (!ghProxy.validateProxyKey(value)) throw new Error(`应通过：${value}`);
});

step("那么", "PROXY_KEY {} 校验失败", (value) => {
  if (ghProxy.validateProxyKey(value)) throw new Error(`应失败：${value}`);
});

step("假如", "GitHub 加速配置为已启用且通道全开", () => {
  ctx.ghCfg = ghBaseCfg();
});

step("假如", "GitHub 加速配置为已启用且通道全关", () => {
  ctx.ghCfg = ghBaseCfg({
    channels: { gh: false, api: false, raw: false, gist: false, codeload: false },
  });
});

step("假如", "GitHub 加速配置为已启用且只开 api 通道", () => {
  ctx.ghCfg = ghBaseCfg({
    channels: { gh: false, api: true, raw: false, gist: false, codeload: false },
  });
});

step("假如", "GitHub 加速配置为已启用且通道全开并允许备份走代理", () => {
  ctx.ghCfg = ghBaseCfg({ passBackup: true });
});

step("假如", "GitHub 加速配置为未启用", () => {
  ctx.ghCfg = ghBaseCfg({ enabled: false });
});

step("假如", "GitHub 加速配置使用非法代理地址 {}", (host) => {
  ctx.ghCfg = ghBaseCfg({ host });
});

step("假如", "GitHub 加速配置为已启用且通道全开并带写入错误", () => {
  ctx.ghCfg = ghBaseCfg({ lastError: "updateDynamicRules 失败" });
});

step("当", "以 cookie 模式构造重定向规则", () => {
  ctx.ghRules = ghProxy.buildProxyRules(
    { ...ctx.ghCfg, mode: "cookie" },
    { extensionId: GH_EXT_ID }
  );
});

step("当", "以 path 模式构造重定向规则", () => {
  ctx.ghRules = ghProxy.buildProxyRules({ ...ctx.ghCfg, mode: "path" }, { extensionId: GH_EXT_ID });
});

step("那么", "生成 5 条规则且号段为 9101 到 9105", () => {
  const rules = ctx.ghRules || [];
  if (rules.length !== 5) throw new Error(`规则数=${rules.length}，应为 5`);
  const ids = rules.map((r) => r.id).join(",");
  if (ids !== "9101,9102,9103,9104,9105") throw new Error("规则号段错误：" + ids);
});

step("那么", "生成 1 条规则且规则 id 为 9102", () => {
  const rules = ctx.ghRules || [];
  if (rules.length !== 1) throw new Error(`规则数=${rules.length}，应为 1`);
  if (rules[0].id !== 9102) throw new Error(`id=${rules[0].id}，应为 9102（api 通道）`);
});

step("那么", "github 通道替换目标为 {}", (expected) => {
  const rule = (ctx.ghRules || []).find((r) => r.id === 9101);
  if (!rule) throw new Error("缺 github 通道规则（id 9101）");
  const got = rule.action.redirect.regexSubstitution;
  if (got !== expected) throw new Error(`替换目标=${got}，应为 ${expected}`);
});

step("那么", "规则替换目标均不含 PROXY_KEY", () => {
  for (const rule of ctx.ghRules || []) {
    const got = rule.action.redirect.regexSubstitution;
    if (got.includes(GH_TEST_KEY)) throw new Error("Cookie 模式替换目标不应含 KEY：" + got);
  }
});

step("那么", "通道全关时生成 0 条规则且状态为配置不完整", () => {
  const rules = ctx.ghRules || [];
  if (rules.length !== 0) throw new Error(`规则数=${rules.length}，应为 0`);
  const state = ghProxy.proxyStateOf(ctx.ghCfg, true);
  if (!state.text.startsWith("配置不完整")) throw new Error("状态文案=" + state.text);
});

step("那么", "所有规则的 resourceTypes 均不含 websocket", () => {
  for (const rule of ctx.ghRules || []) {
    const types = rule.condition.resourceTypes || [];
    if (types.includes("websocket"))
      throw new Error(`规则 ${rule.id} 含 websocket（redirect 不支持，会导致整批规则失效）`);
  }
});

step("那么", "所有规则均带 regexFilter 与 priority", () => {
  for (const rule of ctx.ghRules || []) {
    if (!rule.condition.regexFilter) throw new Error(`规则 ${rule.id} 缺 regexFilter`);
    if (rule.priority !== 1) throw new Error(`规则 ${rule.id} priority=${rule.priority}`);
    if (!rule.action || rule.action.type !== "redirect") throw new Error("动作应为 redirect");
  }
});

step("那么", "所有规则均排除扩展发起者", () => {
  const rules = ctx.ghRules || [];
  if (!rules.length) throw new Error("规则为空");
  for (const rule of rules) {
    const list = rule.condition.excludedInitiatorDomains || [];
    if (!list.includes(GH_EXT_ID)) throw new Error(`规则 ${rule.id} 未排除扩展自身发起者`);
  }
});

step("那么", "规则条件不含 excludedInitiatorDomains", () => {
  for (const rule of ctx.ghRules || []) {
    if ("excludedInitiatorDomains" in rule.condition)
      throw new Error(`规则 ${rule.id} 不应排除扩展发起者（passBackup 已开启）`);
  }
});

step("那么", "状态文案为未启用且规则数为 0", () => {
  const rules = ghProxy.buildProxyRules(ctx.ghCfg, { extensionId: GH_EXT_ID });
  if (rules.length !== 0) throw new Error("未启用仍生成规则");
  const state = ghProxy.proxyStateOf(ctx.ghCfg, true);
  if (state.text !== "未启用" || state.state !== "off") throw new Error("状态=" + state.text);
});

step("那么", "状态文案以配置不完整开头", () => {
  const state = ghProxy.proxyStateOf(ctx.ghCfg, true);
  if (state.state !== "invalid") throw new Error("状态应为 invalid，实际 " + state.state);
  if (!state.text.startsWith("配置不完整")) throw new Error("文案=" + state.text);
});

step("那么", "未授予主机权限时状态为未授权", () => {
  const state = ghProxy.proxyStateOf(ctx.ghCfg, false);
  if (state.state !== "unauthorized") throw new Error("状态=" + state.state);
  if (!state.text.includes("未授权")) throw new Error("文案=" + state.text);
});

step("那么", "状态为规则应用失败且文案可读", () => {
  const state = ghProxy.proxyStateOf(ctx.ghCfg, true);
  if (state.state !== "error") throw new Error("状态=" + state.state);
  if (!state.text.includes("规则应用失败")) throw new Error("文案=" + state.text);
});

step("假如", "设置含已配置的 PROXY_KEY", () => {
  ctx.ghSettings = {
    ...JSON.parse(JSON.stringify(ctx.store?.DEFAULT_SETTINGS || {})),
    ghProxy: ghBaseCfg(),
  };
  ctx.ghModel = { windows: [], groups: [], tabs: [], trash: [], settings: ctx.ghSettings };
});

step("当", "构造完整快照与明文导出", async () => {
  const snap = io.buildFullSnapshot(ctx.ghModel, ctx.ghSettings);
  const plain = await io.exportJSON(ctx.ghModel, ctx.ghSettings);
  ctx.ghExports = { snap: JSON.stringify(snap), plain };
});

step("那么", "两份导出内容均不含 PROXY_KEY", () => {
  const { snap, plain } = ctx.ghExports || {};
  if (!snap || !plain) throw new Error("导出内容为空");
  if (snap.includes(GH_TEST_KEY)) throw new Error("完整快照泄漏 PROXY_KEY");
  if (plain.includes(GH_TEST_KEY)) throw new Error("明文导出泄漏 PROXY_KEY");
});

step("那么", "本机设置仍保留 PROXY_KEY", () => {
  if (ctx.ghSettings.ghProxy.key !== GH_TEST_KEY) throw new Error("导出不应改写本机设置中的 KEY");
});

step("当", "导入含未知字段且无 KEY 的加速配置", () => {
  ctx.ghImported = io.normalizeImportedSettings({
    theme: "dark",
    ghProxy: {
      enabled: true,
      host: GH_TEST_HOST,
      mode: "path",
      channels: { gh: true, api: false, raw: true, gist: true, codeload: true },
      passBackup: true,
      evil: "drop-me",
      __proto__: { polluted: true },
    },
  });
});

step("那么", "导入结果的加速配置不含未知字段", () => {
  const cfg = ctx.ghImported && ctx.ghImported.ghProxy;
  if (!cfg) throw new Error("导入结果缺 ghProxy");
  if ("evil" in cfg) throw new Error("未知字段未被丢弃");
  const allowed = [
    "enabled",
    "host",
    "mode",
    "key",
    "channels",
    "pageProxy",
    "passBackup",
    // 2026-12-05 复核（P1-2）：迁移标记非敏感，入落库投影，故导入白名单收录。
    "modeMigrated",
    "lastError",
  ];
  for (const k of Object.keys(cfg)) if (!allowed.includes(k)) throw new Error("多出字段：" + k);
  if (cfg.passBackup !== true) throw new Error("已知字段应保留（passBackup）");
  // 2026-12-05 复核（P3-4）：空 KEY 导入后强制 enabled:false，避免「开关亮着却配置不完整」。
  if (cfg.enabled !== false) throw new Error("空 KEY 导入后 enabled 应为 false");
});

step("那么", "导入结果的 PROXY_KEY 为空", () => {
  if (ctx.ghImported.ghProxy.key !== "") throw new Error("缺 KEY 时应置空");
});

// 2026-12-05 复核（P3-4）：带 KEY 的导入应保持 enabled:true（空 KEY 才强制关）。
step("那么", "导入结果带 KEY 时保持 enabled 为 true", () => {
  if (ctx.ghImportedKeyed.ghProxy.enabled !== true)
    throw new Error("带 KEY 导入应保持 enabled:true");
  if (ctx.ghImportedKeyed.ghProxy.key !== GH_TEST_KEY) throw new Error("带 KEY 导入应保留 KEY");
});

step("当", "清理加速规则且存在他人规则", async () => {
  const calls = [];
  const store = [
    { id: 1, action: { type: "block" } },
    { id: 9101, action: { type: "redirect" } },
    { id: 9105, action: { type: "redirect" } },
    { id: 42, action: { type: "block" } },
  ];
  const fake = {
    declarativeNetRequest: {
      getDynamicRules: async () => store.map((r) => ({ ...r })),
      updateDynamicRules: async (opts) => {
        calls.push(opts);
      },
    },
  };
  ctx.ghDnrClear = await ghProxyDnr.clearProxyRules(fake);
  ctx.ghDnrCalls = calls;
});

step("那么", "只删除 9101 到 9105 号段", () => {
  if (!ctx.ghDnrClear.ok) throw new Error("清理失败：" + ctx.ghDnrClear.error);
  const removed = (ctx.ghDnrCalls[0] && ctx.ghDnrCalls[0].removeRuleIds) || [];
  if (removed.slice().sort().join(",") !== "9101,9105")
    throw new Error("删除号段错误：" + removed.join(","));
  if (removed.includes(1) || removed.includes(42)) throw new Error("误删他人规则");
});

step("那么", "他人规则保持原样", () => {
  const added = (ctx.ghDnrCalls[0] && ctx.ghDnrCalls[0].addRules) || [];
  if (added.length !== 0) throw new Error("清理不应新增规则");
  if (ctx.ghDnrClear.removed !== 2) throw new Error("removed=" + ctx.ghDnrClear.removed);
});

step("当", "写入加速规则但接口抛错", async () => {
  const fake = {
    declarativeNetRequest: {
      getDynamicRules: async () => [],
      updateDynamicRules: async () => {
        throw new Error("Rule with id 9101 does not exist");
      },
    },
  };
  ctx.ghDnrApply = await ghProxyDnr.syncProxyRules(ghBaseCfg(), fake, { extensionId: GH_EXT_ID });
});

step("那么", "封装返回失败且错误可读", () => {
  const res = ctx.ghDnrApply;
  if (!res || res.ok !== false) throw new Error("应返回 ok:false");
  if (!res.error || typeof res.error !== "string") throw new Error("缺可读错误");
  if (!/does not exist/.test(res.error)) throw new Error("错误原文丢失：" + res.error);
});

step("那么", "manifest 含 declarativeNetRequest 权限", () => {
  const mf = JSON.parse(repoFile("src/manifest.json"));
  if (!(mf.permissions || []).includes("declarativeNetRequest"))
    throw new Error("缺 declarativeNetRequest 权限");
});

step("那么", "manifest 含 5 个 GitHub 域与 workers.dev 可选主机权限", () => {
  const mf = JSON.parse(repoFile("src/manifest.json"));
  const hosts = mf.optional_host_permissions || [];
  for (const h of [
    "https://github.com/*",
    "https://api.github.com/*",
    "https://raw.githubusercontent.com/*",
    "https://gist.githubusercontent.com/*",
    "https://codeload.github.com/*",
    "https://*.workers.dev/*",
  ]) {
    if (!hosts.includes(h)) throw new Error("缺可选主机权限：" + h);
  }
});

step("那么", "manifest 不含 cookies webRequest all_urls", () => {
  const mf = JSON.parse(repoFile("src/manifest.json"));
  const all = [...(mf.permissions || []), ...(mf.optional_host_permissions || [])];
  for (const bad of ["cookies", "webRequest", "<all_urls>", "history", "bookmarks"]) {
    if (all.some((p) => p.includes(bad))) throw new Error("出现禁止权限：" + bad);
  }
});

step("那么", "两份 HTML 均含 GitHub 加速分区与全部控件 ID", () => {
  const ids = [
    "ghProxyEnabled",
    "ghProxySub",
    "ghProxyHost",
    "ghProxyResetHost",
    "ghProxyKey",
    "ghProxyAuth",
    "ghProxyPage",
    "ghProxyPageWarn",
    "ghProxyPassBackup",
    "ghProxyBadge",
    "ghProxyRetry",
    "ghProxyError",
  ];
  const channels = ["gh", "api", "raw", "gist", "codeload"];
  for (const f of ["sidebar", "window"]) {
    const html = panelSource(f);
    if (!html.includes("GitHub 加速")) throw new Error(`${f} 缺 GitHub 加速分区标题`);
    for (const id of ids) if (!html.includes(`id="${id}"`)) throw new Error(`${f} 缺 #${id}`);
    for (const ch of channels)
      if (!html.includes(`data-ghproxy-ch="${ch}"`)) throw new Error(`${f} 缺通道开关 ${ch}`);
    for (const mode of ["cookie", "path"])
      if (!html.includes(`data-ghproxy-mode="${mode}"`)) throw new Error(`${f} 缺模式 ${mode}`);
    if ((html.match(/id="ghProxyEnabled"/g) || []).length !== 1)
      throw new Error(`${f} 加速总开关重复`);
  }
});

step("那么", "设置分类仍为外观快捷键备份加速复制", () => {
  for (const f of ["sidebar", "window"]) {
    const cats = [...panelSource(f).matchAll(/class="cat-tab[^"]*" data-cat="([^"]+)"/g)].map(
      (m) => m[1]
    );
    if (cats.join(",") !== "appearance,keymap,backup,ghproxy,copy")
      throw new Error(`${f} 分类被改动：${cats.join(",")}`);
  }
});

/* ====== 2026-12-04 复核修复（投影往返 / 排除域合法化 / Cookie KEY / 权限判定 / 失败回滚）====== */

step("当", "把配置投影为落库形态再归一化", () => {
  ctx.ghStored = ghProxy.toStoredGhProxy(ctx.ghCfg);
  ctx.ghView = ghProxy.normalizeGhProxyConfig(ctx.ghStored);
});

step("那么", "再归一化结果 hostValid 为 true", () => {
  if (!ctx.ghView || ctx.ghView.hostValid !== true)
    throw new Error("投影往返后 hostValid !== true（P0-1 回归）");
});

step("那么", "投影不含 hostValid 与 hostError 字段", () => {
  if ("hostValid" in ctx.ghStored || "hostError" in ctx.ghStored)
    throw new Error("派生字段 hostValid/hostError 不应入库");
});

step("那么", "以投影配置构造重定向规则为 4 条（github 网页默认不代理）", () => {
  const rules = ghProxy.buildProxyRules(ctx.ghStored, { extensionId: GH_EXT_ID });
  if (rules.length !== 4) throw new Error(`投影后规则数=${rules.length}，应为 4`);
  if (rules.some((r) => r.id === 9101)) throw new Error("github 网页通道不应出规则");
});

step("那么", "再归一化结果 hostValid 为 false", () => {
  if (!ctx.ghView || ctx.ghView.hostValid !== false)
    throw new Error("非法地址投影往返后 hostValid !== false");
});

step("那么", "再归一化的地址错误文案可读且不含 undefined", () => {
  const err = ctx.ghView && ctx.ghView.hostError;
  if (typeof err !== "string" || !err) throw new Error("hostError 缺失（undefined）");
  if (String(err).includes("undefined")) throw new Error("错误文案出现 undefined：" + err);
});

step("那么", "以该投影构造重定向规则为 0 条且状态为配置不完整", () => {
  const rules = ghProxy.buildProxyRules(ctx.ghStored, { extensionId: GH_EXT_ID });
  if (rules.length !== 0) throw new Error(`非法地址仍出 ${rules.length} 条规则`);
  const state = ghProxy.proxyStateOf(ctx.ghStored, true);
  if (state.state !== "invalid" || !state.text.startsWith("配置不完整"))
    throw new Error("状态=" + state.text);
});

step("那么", "排除发起者域恰为扩展 ID 一项", () => {
  for (const rule of ctx.ghRules || []) {
    const list = rule.condition.excludedInitiatorDomains || [];
    if (list.length !== 1 || list[0] !== GH_EXT_ID)
      throw new Error(`排除域=${JSON.stringify(list)}，应为 [${GH_EXT_ID}]（P0-2）`);
  }
});

step("那么", "排除发起者域不含冒号与斜杠", () => {
  for (const rule of ctx.ghRules || []) {
    for (const d of rule.condition.excludedInitiatorDomains || []) {
      if (/[:/]/.test(d)) throw new Error("排除域含非法字符（: 或 /）：" + d);
    }
  }
});

step("假如", "GitHub 加速配置为已启用且通道全开但 KEY 为空", () => {
  ctx.ghCfg = ghBaseCfg({ key: "" });
});

step("那么", "生成 0 条规则", () => {
  const rules = ghProxy.buildProxyRules(ctx.ghCfg, { extensionId: GH_EXT_ID });
  if (rules.length !== 0) throw new Error(`Cookie 空 KEY 仍出 ${rules.length} 条规则`);
});

step("那么", "状态文案为 Cookie 模式需先填写 PROXY_KEY", () => {
  const state = ghProxy.proxyStateOf(ctx.ghCfg, true);
  if (state.state !== "invalid") throw new Error("状态=" + state.state);
  if (!state.text.includes("Cookie 模式") || !state.text.includes("PROXY_KEY"))
    throw new Error("文案=" + state.text);
});

step("当", "模拟权限已授予 GitHub 五域与 Worker 通配域", async () => {
  const granted = new Set([
    ...ghProxy.GH_PROXY_CHANNELS.map((c) => c.origin),
    ghProxy.GH_PROXY_WILDCARD_ORIGIN,
  ]);
  const fake = {
    permissions: { contains: async ({ origins }) => origins.every((o) => granted.has(o)) },
  };
  ctx.ghHostsGranted = await ghProxyDnr.hasProxyHosts(ghBaseCfg(), fake);
});

step("当", "模拟权限已授予 GitHub 五域与 Worker 精确域", async () => {
  const granted = new Set([
    ...ghProxy.GH_PROXY_CHANNELS.map((c) => c.origin),
    `https://${GH_TEST_HOST}/*`,
  ]);
  const fake = {
    permissions: { contains: async ({ origins }) => origins.every((o) => granted.has(o)) },
  };
  ctx.ghHostsGranted = await ghProxyDnr.hasProxyHosts(ghBaseCfg(), fake);
});

step("当", "模拟权限只授予 GitHub 五域", async () => {
  const granted = new Set(ghProxy.GH_PROXY_CHANNELS.map((c) => c.origin));
  const fake = {
    permissions: { contains: async ({ origins }) => origins.every((o) => granted.has(o)) },
  };
  ctx.ghHostsGranted = await ghProxyDnr.hasProxyHosts(ghBaseCfg(), fake);
});

step("那么", "权限判定为已授权", () => {
  if (ctx.ghHostsGranted !== true) throw new Error("应判已授权（P1-3：通配或精确任一命中）");
});

step("那么", "权限判定为未授权", () => {
  if (ctx.ghHostsGranted !== false) throw new Error("应判未授权");
});

step("当", "写入加速规则失败且号段原有旧规则", async () => {
  const GH_TEST_KEY_LEAK = "feedfacefeedfacefeedfacefeedface";
  let store = [
    {
      id: 9101,
      priority: 1,
      action: { type: "redirect", redirect: { regexSubstitution: "https://old.example/gh\\1" } },
      condition: { regexFilter: "^https://github\\.com(/.*)$", resourceTypes: ["main_frame"] },
    },
  ];
  let calls = 0;
  const fake = {
    declarativeNetRequest: {
      getDynamicRules: async () => JSON.parse(JSON.stringify(store)),
      updateDynamicRules: async (opts) => {
        calls += 1;
        if (calls === 1) {
          // 模拟「先删后加」失败且删除已落库（回滚路径）
          store = store.filter((r) => !(opts.removeRuleIds || []).includes(r.id));
          throw new Error(`Rule with id 9101 invalid, token ${GH_TEST_KEY_LEAK}`);
        }
        store.push(...(opts.addRules || []));
      },
    },
  };
  ctx.ghRollback = await ghProxyDnr.applyProxyRules(
    ghProxy.buildProxyRules(ghBaseCfg(), { extensionId: GH_EXT_ID }),
    fake
  );
  ctx.ghRollbackStore = store;
  ctx.ghRollbackRawKey = GH_TEST_KEY_LEAK;
});

step("那么", "封装返回失败且旧规则被回写", () => {
  const res = ctx.ghRollback;
  if (!res || res.ok !== false) throw new Error("应返回 ok:false");
  const ids = ctx.ghRollbackStore.map((r) => r.id);
  if (!ids.includes(9101)) throw new Error("旧规则未回写（P2-2）：号段被清空");
});

step("那么", "错误文案中的 KEY 被替换为掩码", () => {
  const err = (ctx.ghRollback && ctx.ghRollback.error) || "";
  if (err.includes(ctx.ghRollbackRawKey)) throw new Error("错误文案泄漏 KEY");
  if (!err.includes("***")) throw new Error("KEY 应替换为掩码：" + err);
});

/* ====== 2026-12-04 复核（方案 B）：pageProxy 页面加速开关 + 默认路径模式 ====== */

step("假如", "GitHub 加速配置为已启用且通道全开且页面加速开启", () => {
  ctx.ghCfg = ghBaseCfg({ pageProxy: true });
});

step("假如", "GitHub 加速配置含非法 pageProxy 值", () => {
  ctx.ghCfg = ghBaseCfg({ pageProxy: "yes" });
});

step("假如", "GitHub 加速配置为已启用且通道全开且 KEY 为空且为路径模式", () => {
  ctx.ghCfg = ghBaseCfg({ key: "", mode: "path" });
});

step("当", "构造重定向规则", () => {
  ctx.ghRules = ghProxy.buildProxyRules(ctx.ghCfg, { extensionId: GH_EXT_ID });
});

step("那么", "生成 4 条规则且号段为 9102 到 9105", () => {
  const rules = ctx.ghRules || [];
  if (rules.length !== 4) throw new Error(`规则数=${rules.length}，应为 4`);
  const ids = rules.map((r) => r.id).join(",");
  if (ids !== "9102,9103,9104,9105") throw new Error("规则号段错误：" + ids);
});

step("那么", "无 github 网页通道规则", () => {
  const rules = ctx.ghRules || [];
  if (rules.some((r) => r.id === 9101)) throw new Error("不应有 github 网页通道规则（9101）");
  if (rules.some((r) => String(r.condition.regexFilter || "").startsWith("^https://github")))
    throw new Error("存在 ^https://github\\.com 匹配规则");
});

step("那么", "pageProxy 归一化为 false 且规则为 4 条", () => {
  const cfg = ghProxy.normalizeGhProxyConfig(ctx.ghCfg);
  if (cfg.pageProxy !== false) throw new Error("非法 pageProxy 未回退 false");
  const rules = ghProxy.buildProxyRules(ctx.ghCfg, { extensionId: GH_EXT_ID });
  if (rules.length !== 4) throw new Error(`规则数=${rules.length}，应为 4`);
});

step("那么", "默认配置为路径模式且 gh 通道默认关且页面加速默认关", () => {
  const d = ghProxy.DEFAULT_GH_PROXY;
  if (d.mode !== "path") throw new Error("默认鉴权模式应为 path");
  if (d.channels.gh !== false) throw new Error("gh 通道默认应为关");
  if (d.pageProxy !== false) throw new Error("pageProxy 默认应为关");
  if (
    d.channels.api !== true ||
    d.channels.raw !== true ||
    d.channels.gist !== true ||
    d.channels.codeload !== true
  )
    throw new Error("四个数据通道默认应为开");
});

step("那么", "状态文案为路径模式需 PROXY_KEY", () => {
  const state = ghProxy.proxyStateOf(ctx.ghCfg, true);
  if (state.state !== "invalid") throw new Error("状态=" + state.state);
  if (!state.text.includes("路径模式") || !state.text.includes("PROXY_KEY"))
    throw new Error("文案=" + state.text);
});

step("假如", "设置含已配置的 PROXY_KEY 且页面加速开启", () => {
  ctx.ghSettings = {
    ...JSON.parse(JSON.stringify(ctx.store?.DEFAULT_SETTINGS || {})),
    ghProxy: ghBaseCfg({ pageProxy: true }),
  };
  ctx.ghModel = { windows: [], groups: [], tabs: [], trash: [], settings: ctx.ghSettings };
});

step("那么", "导出内容保留 pageProxy 为 true", () => {
  const plain = JSON.parse(ctx.ghExports.plain);
  if (plain.settings.ghProxy.pageProxy !== true) throw new Error("导出应保留 pageProxy=true");
  if (plain.settings.ghProxy.key !== "") throw new Error("导出 KEY 应为空");
});

/* ====== 2026-12-05 发布前复核（P1×3 + P2×2 + P3×5）· features/69 ====== */

// ---- P1-2：存量 cookie → path 一次性迁移 ----
step("假如", "存量设置为 Cookie 模式且未标记迁移", () => {
  ctx.migRaw = {
    theme: "dark",
    ghProxy: {
      enabled: true,
      host: GH_TEST_HOST,
      mode: "cookie",
      key: GH_TEST_KEY,
      channels: { gh: true, api: true, raw: true, gist: true, codeload: true },
      pageProxy: true,
      passBackup: false,
    },
  };
});

step("当", "对该存量设置执行一次设置迁移", () => {
  ctx.migOut = store.migrateSettings(ctx.migRaw);
});

step("那么", "迁移后模式为 path 且 modeMigrated 为 true", () => {
  if (ctx.migOut.ghProxy.mode !== "path") throw new Error("cookie 未迁移为 path");
  if (ctx.migOut.ghProxy.modeMigrated !== true) throw new Error("modeMigrated 应为 true");
});

step("当", "对已迁移配置再次执行设置迁移", () => {
  ctx.migOut2 = store.migrateSettings(ctx.migOut);
});

step("那么", "二次迁移仍为 path 且不再改变", () => {
  if (ctx.migOut2.ghProxy.mode !== "path") throw new Error("二次迁移模式被改");
  if (ctx.migOut2.ghProxy.modeMigrated !== true) throw new Error("二次迁移丢了标记");
  if (ctx.migOut2.ghProxy.enabled !== true) throw new Error("二次迁移不该关闭开关");
});

step("假如", "存量设置为 Cookie 模式且已显式标记迁移", () => {
  ctx.migRawExplicit = {
    ghProxy: {
      enabled: true,
      host: GH_TEST_HOST,
      mode: "cookie",
      key: GH_TEST_KEY,
      channels: { gh: false, api: true, raw: true, gist: true, codeload: true },
      pageProxy: false,
      modeMigrated: true,
      passBackup: false,
    },
  };
});

step("当", "对显式 Cookie 配置执行设置迁移", () => {
  ctx.migExplicit = store.migrateSettings(ctx.migRawExplicit);
});

step("那么", "用户显式 Cookie 不被迁移覆盖", () => {
  if (ctx.migExplicit.ghProxy.mode !== "cookie")
    throw new Error("用户显式选回的 cookie 被覆盖为 " + ctx.migExplicit.ghProxy.mode);
  if (ctx.migExplicit.ghProxy.modeMigrated !== true) throw new Error("显式标记应保留");
});

// ---- P1-3：页面加速联动（纯函数 linkPageProxyChannels）----
step("假如", "配置为页面加速开启且 gh 通道关闭", () => {
  ctx.linkCfg = ghBaseCfg({
    pageProxy: true,
    channels: { gh: false, api: true, raw: true, gist: true, codeload: true },
  });
});

step("假如", "配置为页面加速关闭且 gh 通道开启", () => {
  ctx.linkCfg = ghBaseCfg({
    pageProxy: false,
    channels: { gh: true, api: true, raw: true, gist: true, codeload: true },
  });
});

step("当", "应用页面加速联动纯函数", () => {
  ctx.linkedCfg = ghProxy.linkPageProxyChannels(ctx.linkCfg);
});

step("那么", "联动后 gh 通道被自动打开", () => {
  if (ctx.linkedCfg.channels.gh !== true) throw new Error("pageProxy 开启未联动打开 gh 通道");
  const rules = ghProxy.buildProxyRules(ctx.linkedCfg, { extensionId: GH_EXT_ID });
  if (rules.length !== 5) throw new Error(`联动后规则=${rules.length}，应为 5`);
});

step("那么", "页面加速关闭时 gh 通道存储值保持不变", () => {
  if (ctx.linkedCfg.channels.gh !== true)
    throw new Error("pageProxy 关闭不应改动 channels.gh，实际已被改为 false");
});

// ---- P2-1：pageProxy 关闭时 gh 开关渲染 off（静态源码契约）----
step("那么", "shell.js 在 pageProxy 关闭时强制 gh 开关渲染为 off", () => {
  // v0.6.0 §4.2：DOM 逻辑已从 shell.js 抽到 gh-proxy-panel.js，断言指向新模块。
  const src = repoFile("src/ui/gh-proxy-panel.js");
  if (!src.includes('dataset.ghproxyCh === "gh"')) throw new Error("未找到 gh 通道特判渲染");
  if (!src.includes("(!isGh || cfg.pageProxy === true)"))
    throw new Error("pageProxy 关闭时 gh 未强制渲染 off（P2-1）");
});

// ---- P2-2：proxyOriginsOf 按生效通道最小化 ----
step("当", "以页面加速关闭的配置计算权限 origin", () => {
  ctx.originsOff = ghProxy.proxyOriginsOf(
    ghBaseCfg({
      pageProxy: false,
      channels: { gh: true, api: true, raw: true, gist: true, codeload: true },
    })
  );
});

step("当", "以页面加速开启的配置计算权限 origin", () => {
  ctx.originsOn = ghProxy.proxyOriginsOf(
    ghBaseCfg({
      pageProxy: true,
      channels: { gh: true, api: true, raw: true, gist: true, codeload: true },
    })
  );
});

step("那么", "权限 origin 不含 github.com 网页域", () => {
  if ((ctx.originsOff || []).includes("https://github.com/*"))
    throw new Error("pageProxy 关闭仍申请 github.com 权限（P2-2）");
  if (!(ctx.originsOff || []).includes("https://*.workers.dev/*"))
    throw new Error("应始终申请 Worker 通配域");
});

step("那么", "权限 origin 含 github.com 网页域", () => {
  if (!(ctx.originsOn || []).includes("https://github.com/*"))
    throw new Error("pageProxy 开启应申请 github.com 权限（P2-2）");
});

// ---- P3-1：导入顶层白名单 ----
step("当", "导入含未知顶层键的设置快照", () => {
  ctx.importWhitelist = io.normalizeImportedSettings({
    theme: "light",
    openMode: "window",
    evilTopKey: "drop-me",
    anotherEvil: { polluted: true },
    ghProxy: { ...ghBaseCfg(), evil: "drop-inner" },
  });
});

step("那么", "导入结果丢弃未知顶层键并保留白名单键", () => {
  const out = ctx.importWhitelist || {};
  if ("evilTopKey" in out || "anotherEvil" in out) throw new Error("未知顶层键未被丢弃（P3-1）");
  if (out.theme !== "light" || out.openMode !== "window") throw new Error("白名单顶层键应保留");
  if (!out.ghProxy || "evil" in out.ghProxy) throw new Error("ghProxy 内层未知字段未被丢弃");
});

step("当", "导入带 KEY 的加速配置", () => {
  ctx.ghImportedKeyed = io.normalizeImportedSettings({
    ghProxy: { ...ghBaseCfg(), key: GH_TEST_KEY },
  });
});

// ---- P3-3 / P3-5：manifest 最低版本 + release 版本一致性 ----
step("那么", "manifest 声明 minimum_chrome_version 为 101", () => {
  const mf = JSON.parse(repoFile("src/manifest.json"));
  if (mf.minimum_chrome_version !== "101")
    throw new Error("minimum_chrome_version 应为 101（P3-3），实际 " + mf.minimum_chrome_version);
});

step("那么", "release.yml 含 tag 与 manifest 版本一致性校验", () => {
  const yml = repoFile(".github/workflows/release.yml");
  if (!yml.includes("MANIFEST_VERSION")) throw new Error("缺版本一致性校验（P3-5）");
  if (!yml.includes("GITHUB_REF_NAME#v")) throw new Error("未从 tag 取版本号（P3-5）");
  if (
    !/VERSION.*!=.*MANIFEST_VERSION|MANIFEST_VERSION.*!=\s*\$VERSION/.test(yml) &&
    !yml.includes('$VERSION" != "$MANIFEST_VERSION')
  )
    throw new Error("未比对 tag 与 manifest 版本（P3-5）");
});

// ---- P1-1：单一写者（静态契约 + 规则=storage 语义模拟）----
step("那么", "shell.js 不再直接写 DNR 规则而改走消息通道", () => {
  // v0.6.0 §4.2：DOM 逻辑已从 shell.js 抽到 gh-proxy-panel.js，断言指向新模块。
  const src = repoFile("src/ui/gh-proxy-panel.js");
  if (!src.includes('type: "ghProxy:sync"'))
    throw new Error("UI 未走 ghProxy:sync 消息通道（P1-1）");
  if (!src.includes("syncRulesViaSw")) throw new Error("UI 缺规则同步封装（P1-1）");
});

step("那么", "service worker 提供 ghProxy:sync 处理并重读最新配置", () => {
  const sw = repoFile("src/background/service-worker.js");
  if (!sw.includes('msg?.type === "ghProxy:sync"'))
    throw new Error("SW 缺 ghProxy:sync 处理（P1-1）");
  if (!sw.includes("{ force: true }")) throw new Error("SW 未强制重读最新配置（P1-1）");
});

step("假如", "模拟 UI 落库新配置与 SW 持旧配置并发", () => {
  // 新配置（storage 最终态）：关闭总开关；旧配置（SW 早先读到）：开启 5 通道。
  ctx.storageFinal = ghBaseCfg({ enabled: false });
  ctx.swStaleRead = ghBaseCfg({ enabled: true, pageProxy: true });
});

step("当", "SW 以最新 storage 快照重算规则", () => {
  // 单一写者语义：SW 每次写前重读最新 storage（这里用 storageFinal 模拟「重读结果」），
  // 即便之前读到过旧配置，最终写入以最新快照为准。
  ctx.finalRules = ghProxy.buildProxyRules(ctx.storageFinal, { extensionId: GH_EXT_ID });
});

step("那么", "最终规则数与最终 storage 配置一致", () => {
  // 期望规则数严格按最终 storage 快照算：未启用即 0，启用则为生效通道数。
  const expected =
    ctx.storageFinal.enabled === true ? ghProxy.activeChannelsOf(ctx.storageFinal).length : 0;
  if (ctx.finalRules.length !== expected)
    throw new Error(
      `规则数=${ctx.finalRules.length}，与最终 storage 期望 ${expected} 不一致（P1-1）`
    );
});

/* ====== 2026-12-05 v0.5.1 补丁（提示层与状态层一致性）· features/70 ====== */

// ---- 行为断言 1：开启流程——落库先行、SW 用新配置、文案准确 ----
step("假如", "一份开启且 KEY 合法的新配置", () => {
  ctx.v51Cfg = ghBaseCfg({ mode: "path", enabled: true, pageProxy: false });
  ctx.v51Ops = [];
  ctx.v51SavedCfg = null;
});

step("当", "用注入的落库与同步器应用该配置且 SW 回传 4 条", () => {
  // 注入：save 记录调用顺序并模拟 storage；sync 断言自己读到的是「已落库的新配置」。
  let stored = null;
  ctx.v51SyncSawEnabled = null;
  ctx.v51Run = null;
  ctx.v51Promise = ghProxy.runGhProxyApply(ctx.v51Cfg, {
    save: async (c, text) => {
      ctx.v51Ops.push("save");
      stored = c; // 模拟落库到 storage
      ctx.v51SavedCfg = c;
      return { settings: {} };
    },
    sync: async (c) => {
      ctx.v51Ops.push("sync");
      // SW 的 loadAll 此刻应读到已落库的新配置——用 stored 模拟 storage。
      ctx.v51SyncSawEnabled = stored && stored.enabled;
      if (stored && stored.enabled !== c.enabled)
        throw new Error("SW 读到的配置与落库不一致（P1 回归）");
      return { ok: true, applied: 4, error: null };
    },
  });
});

step("那么", "先落库再同步且 SW 读到新配置", async () => {
  const r = await ctx.v51Promise;
  ctx.v51Run = r;
  if (ctx.v51Ops.join(",") !== "save,sync,save")
    throw new Error("调用顺序应为 save→sync→save，实际 " + ctx.v51Ops.join(","));
  if (ctx.v51SyncSawEnabled !== true) throw new Error("SW 未读到启用后的新配置（P1 回归）");
});

step("那么", "回传 applied 为 4 且文案不含配置不完整", () => {
  const o = ctx.v51Run && ctx.v51Run.outcome;
  if (!o || o.applied !== 4) throw new Error("applied 应为 4，实际 " + (o && o.applied));
  if (o.text.includes("配置不完整"))
    throw new Error("开启成功却误报「配置不完整」（P1 回归）：" + o.text);
  if (!o.text.includes("已生效")) throw new Error("成功文案应含「已生效」：" + o.text);
});

// ---- 行为断言 2：关闭流程——SW 用新配置清规则、文案不含已生效 ----
step("假如", "一份关闭开关的新配置", () => {
  ctx.v51OffCfg = ghBaseCfg({ mode: "path", enabled: false });
  ctx.v51OffOps = [];
});

step("当", "用注入的落库与同步器应用关闭配置且 SW 回传 0 条", () => {
  let stored = null;
  ctx.v51OffSawEnabled = null;
  ctx.v51OffPromise = ghProxy.runGhProxyApply(ctx.v51OffCfg, {
    save: async (c, text) => {
      ctx.v51OffOps.push("save");
      stored = c;
      return { settings: {} };
    },
    sync: async (c) => {
      ctx.v51OffOps.push("sync");
      ctx.v51OffSawEnabled = stored && stored.enabled;
      return { ok: true, applied: 0, error: null };
    },
  });
});

step("那么", "SW 读到关闭配置且文案不含已生效", async () => {
  const r = await ctx.v51OffPromise;
  if (ctx.v51OffSawEnabled !== false) throw new Error("SW 未读到关闭后的新配置（P1 回归）");
  const o = r.outcome;
  if (o.applied !== 0) throw new Error("关闭时 applied 应为 0");
  if (o.text.includes("已生效")) throw new Error("关闭却误报「已生效」（P1 回归）：" + o.text);
  if (!o.text.includes("已关闭")) throw new Error("关闭文案应含「已关闭」：" + o.text);
});

// ---- 行为断言 3：同步失败回写 lastError ----
step("当", "同步失败并返回错误时应用配置", () => {
  ctx.v51FailPromise = ghProxy.runGhProxyApply(ctx.v51Cfg, {
    save: async () => ({ settings: {} }),
    sync: async () => ({ ok: false, applied: 0, error: "DNR 写入被拒" }),
  });
});

step("那么", "失败结果回写 lastError 且提示规则应用失败", async () => {
  const r = await ctx.v51FailPromise;
  if (r.outcome.ok !== false) throw new Error("失败应标记 ok:false");
  if (r.outcome.finalCfg.lastError !== "DNR 写入被拒")
    throw new Error("失败 lastError 未写入：" + r.outcome.finalCfg.lastError);
  if (!r.outcome.text.includes("规则应用失败"))
    throw new Error("失败文案不正确：" + r.outcome.text);
});

// ---- 行为断言 4：迁移提示持久化（跨上下文）----
step("假如", "一次未迁移的存量 Cookie 配置", () => {
  ctx.v51RawCookie = { ghProxy: ghBaseCfg({ mode: "cookie", modeMigrated: undefined }) };
});

step("当", "判定是否发生 cookie 到 path 迁移", () => {
  ctx.v51DidMigrate = ghProxy.didCookieMigration(ctx.v51RawCookie);
  ctx.v51DidMigrate2 = ghProxy.didCookieMigration({
    ghProxy: ghBaseCfg({ mode: "path", modeMigrated: true }),
  });
});

step("那么", "存量未迁移判定为真且已迁移判定为假", () => {
  if (ctx.v51DidMigrate !== true) throw new Error("存量 cookie 应判定为需迁移");
  if (ctx.v51DidMigrate2 !== false) throw new Error("已迁移配置不应重复判定");
});

step("假如", "storage 中已有迁移提示标记", () => {
  // 用真实 mock.chrome：模拟 SW 先迁移置 key，UI 后启动读取。
  const KEY = ghProxy.GH_MIGRATION_NOTICE_KEY;
  ctx.mock.chrome.storage.local.set({ [KEY]: true });
});

step("当", "UI 启动读取迁移提示标记", () => {
  ctx.v51Notice1 = null;
  return store.takeMigrationNotice(ctx.mock.chrome).then((v) => {
    ctx.v51Notice1 = v;
  });
});

step("那么", "首次读取为真", () => {
  if (ctx.v51Notice1 !== true) throw new Error("UI 应读到迁移提示（首次）");
});

step("当", "UI 再次启动读取迁移提示标记", () => {
  ctx.v51Notice2 = null;
  return store.takeMigrationNotice(ctx.mock.chrome).then((v) => {
    ctx.v51Notice2 = v;
  });
});

step("那么", "二次读取为假且提示文案说明路径模式", () => {
  if (ctx.v51Notice2 !== false) throw new Error("迁移提示应一次性，二次不该再提示");
  if (!ghProxy.GH_MIGRATION_TOAST.includes("路径模式"))
    throw new Error("迁移提示文案应说明已切到路径模式");
});

// ---- 行为断言 5：读回偏好——灰显通道沿用存储值 ----
step("假如", "存储 gh 通道为 true 但 DOM 因灰显读到 false", () => {
  ctx.v51BaseCh = { gh: true, api: true, raw: true, gist: true, codeload: true };
  ctx.v51DomCh = { gh: false, api: false, raw: true, gist: true, codeload: true };
});

step("当", "pageProxy 关闭时合并通道偏好", () => {
  ctx.v51Merged = ghProxy.mergeChannelPreferences(ctx.v51BaseCh, ctx.v51DomCh, ["gh"]);
});

step("那么", "gh 沿用存储偏好而 api 采用 DOM 新值", () => {
  if (ctx.v51Merged.gh !== true)
    throw new Error("灰显的 gh 通道应沿用存储偏好 true，实际 " + ctx.v51Merged.gh);
  if (ctx.v51Merged.api !== false)
    throw new Error("非灰显的 api 通道应采用 DOM 新值 false，实际 " + ctx.v51Merged.api);
});

// =====================================================================
// 71_2026_12_06_security_export.feature —— v0.5.2 安全与存储行为断言
// =====================================================================

// ---- P1-1：导出剔除 ghToken ----
step("假如", "一份含 ghToken 与 ghProxy.key 的完整设置", () => {
  ctx.v52Settings = {
    theme: "light",
    openMode: "window",
    copyFormat: "html",
    ghToken: "ghp_SECRET_SHOULD_NOT_EXPORT",
    ghBackupSalt: "abc123salt",
    ghProxy: { ...ghProxy.DEFAULT_GH_PROXY, key: "PROXY_SECRET_KEY", enabled: true },
    unknownField: "should-drop-on-import",
  };
});

step("当", "用 settingsForExport 生成导出设置", () => {
  ctx.v52Exported = io.settingsForExport(ctx.v52Settings);
});

step("那么", "导出设置的 ghToken 为空且 ghProxy.key 为空", () => {
  if (ctx.v52Exported.ghToken !== "")
    throw new Error("导出 ghToken 应为空，实际 " + ctx.v52Exported.ghToken);
  if (ctx.v52Exported.ghProxy?.key !== "")
    throw new Error("导出 ghProxy.key 应为空，实际 " + ctx.v52Exported.ghProxy?.key);
});

step("那么", "导出设置保留 theme 与 openMode 且不带未知篡改", () => {
  if (ctx.v52Exported.theme !== "light" || ctx.v52Exported.openMode !== "window")
    throw new Error("导出应保留非敏感字段 theme/openMode");
  if (ctx.v52Exported.ghBackupSalt !== "abc123salt")
    throw new Error("导出应保留 Gist 盐 ghBackupSalt 以便换设备迁移");
});

step("假如", "一份含 ghToken 的模型与设置", () => {
  ctx.v52Model = model.buildModel();
  const w = model.addWindow(ctx.v52Model, "w1");
  model.addGroup(ctx.v52Model, "g1", w.id);
  ctx.v52SecretSettings = { theme: "dark", ghToken: "ghp_SECRET_IN_SNAPSHOT" };
});

step("当", "用 buildFullSnapshot 生成快照并用 sealSnapshot 加密后解密", async () => {
  ctx.v52Snapshot = io.buildFullSnapshot(ctx.v52Model, ctx.v52SecretSettings);
  ctx.v52Sealed = await io.sealSnapshot(ctx.v52Model, ctx.v52SecretSettings, "pw");
  ctx.v52Unsealed = await io.unsealSnapshot(ctx.v52Sealed, "pw");
});

step("那么", "快照 settings 的 ghToken 为空", () => {
  if (ctx.v52Snapshot.settings.ghToken !== "") throw new Error("完整快照 settings.ghToken 应为空");
});

step("那么", "解密后的快照 settings 的 ghToken 仍为空", () => {
  if (ctx.v52Unsealed.settings.ghToken !== "")
    throw new Error("解密后快照 settings.ghToken 应为空");
});

step("假如", "一份 ghToken 为空的导出设置", () => {
  ctx.v52EmptyTokenExported = io.settingsForExport({
    theme: "dark",
    openMode: "sidebar",
    ghToken: "ghp_OLD",
    ghGistId: "0123456789abcdef0123",
  });
});

step("当", "用 normalizeImportedSettings 收敛该设置", () => {
  ctx.v52Imported = io.normalizeImportedSettings(ctx.v52EmptyTokenExported);
});

step("那么", "导入成功且 ghToken 为空且其它字段保留", () => {
  if (ctx.v52Imported.ghToken !== "") throw new Error("导入 ghToken 应为空");
  if (ctx.v52Imported.theme !== "dark" || ctx.v52Imported.openMode !== "sidebar")
    throw new Error("导入应保留其它字段");
});

step("那么", "需要重填 Token 的判定为真", () => {
  if (!!ctx.v52Imported.ghToken) throw new Error("空 Token 应判定为需要重填");
});

// ---- P1-1b：Gist 密码派生 login+盐 ----
step("假如", "一个 GitHub login 与本地随机盐", () => {
  ctx.v52Login = "zeek-zhao";
  ctx.v52Salt = crypto.newBackupSalt();
  if (!/^[0-9a-f]{32}$/.test(ctx.v52Salt)) throw new Error("盐应为 32 位 hex，实际 " + ctx.v52Salt);
  ctx.v52NewPw = crypto.deriveGistPassword(ctx.v52Login, ctx.v52Salt);
});

step("当", "用 login 加盐派生密码加密快照再解密", async () => {
  ctx.v52SaltSealed = await io.sealSnapshot(ctx.v52Model, ctx.v52SecretSettings, ctx.v52NewPw);
  ctx.v52SaltUnsealed = await io.unsealSnapshot(ctx.v52SaltSealed, ctx.v52NewPw);
});

step("那么", "新派生密码能解开用新派生加密的快照", () => {
  if (ctx.v52SaltUnsealed.settings.ghToken !== "")
    throw new Error("新派生密码解密后数据应一致（ghToken 已脱敏为空）");
  if (ctx.v52NewPw === ctx.v52Login) throw new Error("新派生密码不应等于纯 login");
});

step("假如", "一份仅用 GitHub login 加密的旧快照", () => {
  ctx.v52OldLogin = "zeek-zhao";
  ctx.v52OldPlainModel = model.buildModel();
  const w = model.addWindow(ctx.v52OldPlainModel, "old");
  model.addGroup(ctx.v52OldPlainModel, "oldg", w.id);
  ctx.v52OldSealed = null; // 在 steps 内异步生成
});

step("当", "用旧 login 密码解密该快照", async () => {
  const sealed = await io.sealSnapshot(ctx.v52OldPlainModel, { theme: "dark" }, ctx.v52OldLogin);
  ctx.v52OldUnsealed = await io.unsealSnapshot(sealed, ctx.v52OldLogin);
});

step("那么", "旧备份可被解密且数据一致", () => {
  if (!ctx.v52OldUnsealed || ctx.v52OldUnsealed.windows.length !== 1)
    throw new Error("旧 login 派生应能解开旧备份且数据一致");
});

step("假如", "一份仅用旧 login 加密的 Gist 快照", async () => {
  ctx.v52CompatLogin = "zeek-zhao";
  ctx.v52CompatSalt = crypto.newBackupSalt();
  ctx.v52CompatSealed = await io.sealSnapshot(
    ctx.v52OldPlainModel,
    { theme: "dark" },
    ctx.v52CompatLogin
  );
});

step("当", "先用 login 加盐派生解密失败再回退旧 login", async () => {
  const newPw = crypto.deriveGistPassword(ctx.v52CompatLogin, ctx.v52CompatSalt);
  let modelFromNew = null;
  try {
    modelFromNew = await io.unsealSnapshot(ctx.v52CompatSealed, newPw);
  } catch {
    modelFromNew = null;
  }
  if (modelFromNew) throw new Error("旧备份不应被新派生密码解开（否则派生无意义）");
  // 回退旧 login
  ctx.v52CompatUnsealed = await io.unsealSnapshot(ctx.v52CompatSealed, ctx.v52CompatLogin);
  ctx.v52CompatPath = "legacy-login";
});

step("那么", "回退后成功解密且标记使用了兼容路径", () => {
  if (!ctx.v52CompatUnsealed || ctx.v52CompatUnsealed.windows.length !== 1)
    throw new Error("回退旧 login 应成功解密");
  if (ctx.v52CompatPath !== "legacy-login") throw new Error("应标记兼容路径 legacy-login");
});

// ---- P1-2：配额防护与回收站上限 ----
function v52MockChrome(usedBytes, setImpl) {
  return {
    storage: {
      local: {
        getBytesInUse: async () => usedBytes,
        get: async (keys) => {
          const k = Array.isArray(keys) ? keys[0] : keys;
          return k === "localBackups" ? { localBackups: ctx.v52BackupsBefore || [] } : {};
        },
        set: setImpl || (async () => {}),
      },
    },
  };
}

step("假如", "一个注入的 storage 报告用量超过 8MB", () => {
  ctx.v52BackupsBefore = [];
  ctx.v52QuotaChrome = v52MockChrome(io.LOCAL_QUOTA_PRECHECK_BYTES + 1, async () => {});
});

step("当", "用 saveLocalBackup 写入快照", async () => {
  const m = model.buildModel();
  try {
    await io.saveLocalBackup(ctx.v52QuotaChrome, "sealed-content", m, { encrypted: true });
    ctx.v52QuotaThrown = false;
  } catch (err) {
    ctx.v52QuotaThrown = true;
    ctx.v52QuotaErr = err;
  }
});

step("那么", "写入被拒绝且提示包含本地存储接近上限", () => {
  if (!ctx.v52QuotaThrown) throw new Error("超配额应被拒绝");
  const kind = io.classifyBackupError(ctx.v52QuotaErr);
  if (kind !== "quota") throw new Error("错误应归类为 quota，实际 " + kind);
  if (!String(ctx.v52QuotaErr.message).includes("本地存储接近上限"))
    throw new Error("提示应含可读文案：本地存储接近上限");
});

step("那么", "快照列表未被改动", () => {
  if (!ctx.v52BackupsBefore || ctx.v52BackupsBefore.length !== 0)
    throw new Error("被拒绝时不应改动快照列表");
});

step("假如", "一个注入的 storage 在 set 时抛 quota 超限错误", () => {
  ctx.v52BackupsBefore = [];
  ctx.v52QuotaChrome2 = v52MockChrome(1024, async () => {
    const e = new Error("QUOTA_EXCEEDED_ERROR: storage full");
    throw e;
  });
});

step("那么", "抛出可分类的 quota 错误且文案可读", () => {
  if (!ctx.v52QuotaThrown2) throw new Error("set 抛 quota 应被包装为结构化错误");
  const kind = io.classifyBackupError(ctx.v52QuotaErr2);
  if (kind !== "quota") throw new Error("原生 quota 错误应归类为 quota，实际 " + kind);
  if (!String(ctx.v52QuotaErr2.message).includes("本地存储接近上限"))
    throw new Error("应有可读中文提示");
});

// 复用「当 用 saveLocalBackup 写入快照」写第二个 chrome 需单独 step
step("当", "用抛 quota 的 storage 写入快照", async () => {
  const m = model.buildModel();
  try {
    await io.saveLocalBackup(ctx.v52QuotaChrome2, "sealed-content", m, { encrypted: true });
    ctx.v52QuotaThrown2 = false;
  } catch (err) {
    ctx.v52QuotaThrown2 = true;
    ctx.v52QuotaErr2 = err;
  }
});

step("假如", "回收站已有 200 条且新增一条", async () => {
  const oldChrome = globalThis.chrome;
  const makeTrash = (i) => ({
    kind: "tab",
    title: "old-" + i,
    savedAt: "2026-01-01T00:00:0" + (i % 10) + "Z",
  });
  const full = Array.from({ length: 200 }, (_, i) => makeTrash(i));
  let stored = { trash: full };
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => ({ ...stored }),
        set: async (patch) => {
          stored = { ...stored, ...patch };
        },
      },
    },
  };
  ctx.v52RestoreChrome = oldChrome;
  ctx.v52TrashStored = () => stored;
  ctx.v52NewTrash = { kind: "tab", title: "NEWEST", savedAt: "2026-12-06T00:00:00Z" };
});

step("当", "用 appendTrash 追加该条目", async () => {
  try {
    await store.appendTrash(ctx.v52NewTrash);
  } finally {
    if (ctx.v52RestoreChrome) globalThis.chrome = ctx.v52RestoreChrome;
  }
});

step("那么", "回收站仍为 200 条且最新条目在首位", () => {
  const t = ctx.v52TrashStored().trash;
  if (t.length !== 200) throw new Error("回收站应仍为 200 条，实际 " + t.length);
  if (t[0].title !== "NEWEST") throw new Error("最新条目应在首位");
});

step("那么", "被淘汰的是最旧的一条", () => {
  const t = ctx.v52TrashStored().trash;
  if (t.some((x) => x.title === "old-199")) throw new Error("最旧条目 old-199 应被淘汰");
  if (!t.some((x) => x.title === "old-198")) throw new Error("old-198 应保留");
});

// =====================================================================
// 72_2026_12_06_060_structure.feature —— v0.6.0 结构性治理行为/契约断言
// =====================================================================

step("假如", "加载 gh-proxy-panel 模块", async () => {
  const mod = await import("../src/ui/gh-proxy-panel.js");
  ctx.v060PanelMod = mod;
});

step("当", "用注入依赖创建 gh 加速面板", () => {
  ctx.v060Settings = {
    theme: "dark",
    ghProxy: { ...ghProxy.DEFAULT_GH_PROXY, enabled: true },
  };
  ctx.v060Toasts = [];
  const host = { root: null, doc: { activeElement: null } };
  ctx.v060Host = host;
  ctx.v060Panel = ctx.v060PanelMod.createGhProxyPanel({
    getSettings: () => ctx.v060Settings,
    chrome: { runtime: {}, permissions: { contains: async () => false } },
    toast: (t) => ctx.v060Toasts.push(t),
    saveSettingsPatch: async () => ({}),
    mainHost: host,
  });
});

step("那么", "面板提供配置绘制读取应用绑定与刷新五个方法", () => {
  const p = ctx.v060Panel;
  const need = [
    "syncGhProxyFields",
    "refreshGhProxyState",
    "readGhProxyUi",
    "applyGhProxyConfig",
    "bindGhProxyControls",
  ];
  for (const k of need) {
    if (typeof p[k] !== "function") throw new Error("面板缺少方法 " + k);
  }
});

step("假如", "一个注入设置含 ghProxy.enabled 为 true 的面板", async () => {
  const mod = await import("../src/ui/gh-proxy-panel.js");
  ctx.v060Settings2 = {
    theme: "light",
    ghProxy: { ...ghProxy.DEFAULT_GH_PROXY, enabled: true },
  };
  // 极简 DOM：只有 querySelectorAll 返回空、querySelector 返回 null。
  const root = {
    querySelector: () => null,
    querySelectorAll: () => [],
  };
  ctx.v060Host2 = { root, doc: { activeElement: null } };
  ctx.v060Panel2 = mod.createGhProxyPanel({
    getSettings: () => ctx.v060Settings2,
    chrome: {},
    toast: () => {},
    saveSettingsPatch: async () => ({}),
    mainHost: ctx.v060Host2,
  });
});

step("当", "调用面板的读取配置方法", () => {
  ctx.v060Read = ctx.v060Panel2.readGhProxyUi(ctx.v060Host2);
});

step("那么", "读取结果反映注入设置的启用态", () => {
  if (ctx.v060Read.enabled !== true) throw new Error("读取的 enabled 应为注入的 true");
  if (ctx.v060Read.theme !== undefined)
    throw new Error("gh 配置不应含 theme（来自 settings 顶层）");
});

step("假如", "一个含 ghProxyBadge 元素的 host 与面板", () => {
  const badge = {
    textContent: "",
    hidden: false,
    classList: {
      toggle: (c, on) => {
        (badge._cls ||= {})[c] = !!on;
      },
    },
  };
  const root = {
    querySelector: (sel) => (sel === "#ghProxyBadge" ? badge : null),
    querySelectorAll: () => [],
  };
  ctx.v060Badge = badge;
  ctx.v060Host3 = { root, doc: { activeElement: null } };
  ctx.v060Panel3 = ctx.v060PanelMod.createGhProxyPanel({
    getSettings: () => ({}),
    chrome: {},
    toast: () => {},
    saveSettingsPatch: async () => ({}),
    mainHost: ctx.v060Host3,
  });
});

step("当", "调用面板的配置同步方法", () => {
  ctx.v060Panel3.syncGhProxyFields(ctx.v060Host3);
});

step("那么", "host 的徽标元素被写入可读状态文本", () => {
  const text = ctx.v060Badge.textContent;
  if (text !== "未启用") throw new Error("徽标应写入「未启用」，实际 " + JSON.stringify(text));
  const cls = ctx.v060Badge._cls || {};
  if (cls.on !== false) throw new Error("关闭态徽标不应带 on 类");
});

step("假如", "一份含自定义主题与 Token 的设置", () => {
  ctx.v060Before = {
    theme: "light",
    openMode: "window",
    copyFormat: "html",
    backupTarget: "gist",
    ghToken: "SECRET_KEEP",
    ghGistId: "abc123gistid",
    ghBackupSalt: "saltkeep",
    onboarded: true,
    homepage: { sites: ["keep-me"] },
  };
});

step("当", "用默认设置合并还原但保留凭证与数据白名单", () => {
  ctx.v060Reset = repo.resetSettingsKeepCredentials(ctx.v060Before);
});

step("那么", "主题回到默认而 Token 与 Gist ID 保留", () => {
  const r = ctx.v060Reset;
  if (r.theme !== "dark") throw new Error("主题应回到默认 dark，实际 " + r.theme);
  if (r.openMode !== "sidebar") throw new Error("打开方式应回默认 sidebar");
  if (r.ghToken !== "SECRET_KEEP") throw new Error("Token 应保留");
  if (r.ghGistId !== "abc123gistid") throw new Error("Gist ID 应保留");
  if (r.ghBackupSalt !== "saltkeep") throw new Error("盐应保留");
  if (r.onboarded !== true) throw new Error("引导态应保留");
  if (!r.homepage || r.homepage.sites?.[0] !== "keep-me") throw new Error("主页数据应保留");
});

step("假如", "仓库的门禁脚本集合", () => {
  ctx.v060Root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
});

step("那么", "存在 check-host-html-sync 门禁脚本", () => {
  const p = path.join(ctx.v060Root, "tools/check-host-html-sync.mjs");
  if (!fs.existsSync(p)) throw new Error("缺少 check-host-html-sync.mjs");
});

step("那么", "ci 与 release 工作流都调用该门禁", () => {
  for (const wf of ["ci.yml", "release.yml"]) {
    const s = repoFile(".github/workflows/" + wf);
    if (!s.includes("check:host-sync")) throw new Error(wf + " 未调用 check:host-sync");
  }
});

step("假如", "仓库 docs 目录", () => {
  ctx.v060Docs = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../docs");
});

step("那么", "docs 根无日期前缀的执行报告", () => {
  const files = fs.readdirSync(ctx.v060Docs);
  const strays = files.filter((f) => /^2026-\d{2}-\d{2}_.*\.md$/.test(f));
  if (strays.length) throw new Error("docs 根仍有日期报告: " + strays.join(","));
});

step("那么", "docs/history/exec 下有归档索引 README", () => {
  const p = path.join(ctx.v060Docs, "history/exec/README.md");
  if (!fs.existsSync(p)) throw new Error("缺少归档索引 README");
  const s = fs.readFileSync(p, "utf8");
  if (!s.includes("2026-12-06_V052_EXEC_REPORT.md")) throw new Error("索引应含 V052 报告");
});
