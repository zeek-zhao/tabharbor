// TH2 仓储门面（2026-11-29 AI 任务 · 阶段 C）
// 统一读写入口：模型三键 + 回收站 + 设置 + 窗口位置，全部经此层落库。
// 约定：
// - 结构化数据仍存 chrome.storage.local，不引入 IndexedDB（二期仅预留 Blob 接口，见 C3 注释）；
// - 内存缓存与存储分离：readAll 写通缓存，invalidate 显式失效；缓存只做合并/快照，不做读拦截；
// - 写前规范化/校验：非法 keymap、非法天气字段、非法壁纸字段一律回退默认，不写脏数据；
// - 连续短操作合并写入：同一 tick 内的多次写入合并为一次 storage.local.set；
// - 订阅方只接收规范化后的分类补丁（model / settings / trash / bounds）。
// 兼容口径：store.js 保留 loadAll / saveModel / saveSettings / saveBounds / onModelChanged
// 等旧导出，内部委托本层，外部调用方无需改动。

// H3（2026-11-24 主页审计）：主页配置存于 settings.homepage，settings 已在 ALL_KEYS 中，
// 无需新增顶层键；此处引入默认值供全新安装与迁移合并。
// P0（2026-11-25）：迁移时需按当前默认集合补齐字段/引擎回退，故引入规范化工具。
import { markPerf } from "./perf.js";
import {
  DEFAULT_HOMEPAGE,
  HOMEPAGE_DEFAULTS_VERSION,
  SETTINGS_SCHEMA_VERSION,
  normalizeHomeConfig,
  migrateHomeConfig,
  needsHomepageMigration,
} from "./homepage.js";
import { defaultKeymap, normalizeKeymap } from "./keymap.js";
import {
  DEFAULT_GH_PROXY,
  didCookieMigration,
  GH_MIGRATION_NOTICE_KEY,
  toStoredGhProxy,
} from "./gh-proxy.js";

export const MODEL_KEYS = ["windows", "groups", "tabs"];
export const ALL_KEYS = [
  ...MODEL_KEYS,
  "trash",
  "settings",
  "lastBounds",
  "localBackups",
  "backupLastResult",
];

export const DEFAULT_SETTINGS = {
  // P0（2026-11-25）：设置结构版本 + 主页默认配置版本，供旧配置自动迁移识别（不弹破坏性覆盖）。
  settingsSchemaVersion: SETTINGS_SCHEMA_VERSION,
  homepageDefaultsVersion: HOMEPAGE_DEFAULTS_VERSION,
  theme: "dark",
  openMode: "sidebar",
  restoreLast: true,
  copyContent: "both",
  copyFormat: "md",
  linkShow: false,
  backupTarget: "local",
  // D4（2026-12-01 固化任务）：「只看已打开」开关，跨会话持久化（chrome.storage.local），
  // 侧边栏/独立窗/PiP 三端经 settings 订阅同步同一偏好；仅改展示，不改模型与 tabId 绑定。
  openOnly: false,
  // 2026-11-27 AI 任务：唯一状态源 = openTabMode，值域收敛为两种——
  // foreground（默认）：Enter/双击前台跳转，网页获得浏览器焦点，不承诺插件保留键盘焦点；
  // background：新标签 active:false、已开标签不激活，焦点留在插件。
  // 旧值迁移（migrateSettings）：switch-keep-focus / focus-webpage → foreground。
  openTabMode: "foreground",
  // AI 任务：面板快捷键映射（动作注册表见 keymap.js）；可录制/冲突提示/恢复默认。
  keymap: defaultKeymap(),
  // M8/B5/Q3（2026-11-24 菜单审计）：GitHub 备份改私有 Gist（去 repo/branch/path）
  ghToken: "", // B10：明文存本机扩展存储，UI 已明确提示
  // 2026-12-06 v0.5.2：Gist 加密密码派生的本地随机盐（非秘密，可存 storage / 随设置导出迁设备）。
  // 与 ghToken 不同，盐不进 Gist 文件本体，仅参与 login+盐 的密码派生。
  ghBackupSalt: "",
  ghGistId: "", // 已有 Gist ID（20+ hex）→ PATCH 更新；空 → POST 新建
  ghDesc: "TabHarbor encrypted backup",
  ghFileName: "tabharbor-backup.tbh",
  ghPrivate: true,
  ghBackupFreq: "off",
  onboarded: false,
  // 2026-12-04 GitHub 加速集成：DNR 重定向配置（默认关；KEY 明文存本机但绝不进备份导出）。
  // 字段白名单与归一化统一走 core/gh-proxy.js，写库前不留派生字段。
  ghProxy: toStoredGhProxy(DEFAULT_GH_PROXY),
  // H3：扩展内部主页配置（搜索引擎 / 自定义引擎 / 常用网址列表）
  homepage: {
    ...DEFAULT_HOMEPAGE,
    customEngines: [],
    sites: DEFAULT_HOMEPAGE.sites.map((s) => ({ ...s })),
    wallpaper: { ...DEFAULT_HOMEPAGE.wallpaper },
    noteItems: [],
  },
};

/**
 * v0.6.0 §3（P2）：恢复默认设置——把可配置项重置为出厂默认，但保留凭证与用户数据。
 * 保留白名单：Token / Gist 标识 / 盐 / 引导态 / 主页配置（用户站点与壁纸）。
 * 不保留：主题、打开方式、复制格式、备份目标、快捷键映射、GitHub 加速配置等可改乱的项。
 * 返回全新对象，不修改入参；走 migrateSettings 以复用版本标记与 ghProxy 归一化。
 */
const RESET_KEEP_KEYS = ["ghToken", "ghBackupSalt", "ghGistId", "onboarded", "homepage"];
export function resetSettingsKeepCredentials(current) {
  const src = current && typeof current === "object" ? current : {};
  const fresh = migrateSettings({});
  for (const key of RESET_KEEP_KEYS) {
    if (key in src) fresh[key] = src[key];
  }
  return fresh;
}

/**
 * 设置层迁移（P0，2026-11-25）：non-destructive，loadAll 纯读不写库。
 * - 旧持久化 homepage（版本落后）走 migrateHomeConfig：保留用户站点/自定义引擎/壁纸，
 *   追加缺失的内置默认站点，失效引擎回退必应，隐藏站点不重复加回；
 * - 迁移结果即时生效于内存（下次 saveSettings 自然落库），无需用户弹窗即可看到新增站点；
 * - 补齐 settingsSchemaVersion / homepageDefaultsVersion 版本标记；
 * - 清除旧 ghBackupPassword（密码不落盘红线）。
 * 「恢复插件默认」属破坏性操作，不在此自动执行，由 home.js 一次性升级弹窗显式确认。
 */
export function migrateSettings(rawSettings) {
  const merged = { ...DEFAULT_SETTINGS, ...(rawSettings || {}) };
  delete merged.ghBackupPassword;
  // 2026-11-27 复核 P1-5：旧 openTabsInBackground 开关一次性迁移到 openTabMode 并删除旧字段——
  // true（后台）→ background；false（前台）→ foreground；未显式设置则保持默认。
  if (rawSettings && typeof rawSettings.openTabsInBackground === "boolean") {
    if (
      typeof merged.openTabMode !== "string" ||
      !["foreground", "background", "focus-webpage"].includes(merged.openTabMode) ||
      merged.openTabMode === DEFAULT_SETTINGS.openTabMode
    ) {
      merged.openTabMode = rawSettings.openTabsInBackground ? "background" : "foreground";
    }
  }
  delete merged.openTabsInBackground;
  // 2026-11-27 AI 任务：switch-keep-focus / focus-webpage 旧值迁移为 foreground（前台语义合并）。
  if (merged.openTabMode === "switch-keep-focus" || merged.openTabMode === "focus-webpage")
    merged.openTabMode = "foreground";
  // AI 任务：键位映射规范化（非法条目回退默认键）。
  merged.keymap = normalizeKeymap(merged.keymap);
  // 2026-12-04：GitHub 加速配置迁移——字段白名单收敛，旧版本无此字段时补默认；
  // 非法 host/mode/channels 回退默认（不阻断其它设置加载），KEY 格式不合法保留原文由 UI 提示。
  // 2026-12-05 复核（P1-2）：存量 cookie 模式一次性迁移到 path——
  // v0.4.0 之前默认 mode:"cookie"，旧配置原样保留会在 GitHub 页面子资源场景因第三方 Cookie
  // 被拦截而整片 401。这里在归一化前读原始 ghProxy：cookie 且未标记迁过 → 改 path + 写 modeMigrated:true。
  // 用户之后手动选回 cookie 时标记已存在，不再覆盖（尊重用户偏好）。
  const rawGh = rawSettings && rawSettings.ghProxy;
  if (
    rawGh &&
    typeof rawGh === "object" &&
    rawGh.mode === "cookie" &&
    rawGh.modeMigrated !== true
  ) {
    merged.ghProxy = { ...rawGh, mode: "path", modeMigrated: true };
    // 2026-12-05 v0.5.1（P2）：不再用模块级变量传信号（SW/UI 双上下文不共享）。
    // 提示标记改由 readAll 检测到迁移后写入 storage.local 独立 key，持久化跨上下文。
  }
  merged.ghProxy = toStoredGhProxy(merged.ghProxy);
  if (rawSettings && rawSettings.homepage && typeof rawSettings.homepage === "object") {
    merged.homepage =
      rawSettings.homepageDefaultsVersion !== HOMEPAGE_DEFAULTS_VERSION
        ? migrateHomeConfig(rawSettings.homepage).config
        : normalizeHomeConfig(rawSettings.homepage);
  }
  merged.settingsSchemaVersion = SETTINGS_SCHEMA_VERSION;
  merged.homepageDefaultsVersion = HOMEPAGE_DEFAULTS_VERSION;
  return merged;
}

/* ---------- 内存缓存（与存储分离） ---------- */
let cache = null; // 最近一次读回/写入后的规范化快照
export function invalidate() {
  cache = null;
}

/* ---------- 写前规范化 ---------- */
const isPlainObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * 写前规范化/校验：任何写入都必须先过这里，校验失败不写脏数据。
 * kind: "model" | "settings" | "trash" | "bounds"
 */
function normalizeBeforeWrite(kind, value) {
  if (kind === "settings") return migrateSettings(value);
  if (kind === "trash") {
    const list = Array.isArray(value) ? value : [];
    // 只保留结构完整的条目：必须是对象且带 kind，避免脏条目破坏恢复链路。
    // 兼容口径：payload 允许为 null（旧 appendTrash 用例），但存在时必须是对象。
    return list.filter(
      (e) =>
        isPlainObject(e) &&
        typeof e.kind === "string" &&
        (e.payload == null || isPlainObject(e.payload))
    );
  }
  if (kind === "bounds") return isPlainObject(value) ? { ...value } : {};
  if (kind === "model") {
    const m = isPlainObject(value) ? value : {};
    return {
      ...m,
      windows: Array.isArray(m.windows) ? m.windows : [],
      groups: Array.isArray(m.groups) ? m.groups : [],
      tabs: Array.isArray(m.tabs) ? m.tabs : [],
      trash: Array.isArray(m.trash) ? m.trash : [],
    };
  }
  return value;
}

/* ---------- 写入结果与失败反馈（A3：禁止静默丢弃批次） ---------- */
// 写失败不再让调用方静默以为「已保存」：批次回写 pending + 记录 lastWriteResult +
// 通知 onWriteError 订阅方（UI 弹可读提示）。不抛异常是为了避免 30+ 处 fire-and-forget
// 调用产生未捕获拒绝；调用方与测试统一经 getLastWriteResult() / onWriteError 读取明确结果。
export class WriteValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "WriteValidationError";
  }
}

let lastWriteResult = { ok: true, error: null, keys: [] };
const writeErrorHandlers = new Set();

export function getLastWriteResult() {
  return lastWriteResult;
}
export function onWriteError(handler) {
  writeErrorHandlers.add(handler);
  return () => writeErrorHandlers.delete(handler);
}
// 供测试/诊断读取尚未落库的键（正常情况为空）。
export function getPendingKeys() {
  return [...pending.keys()];
}

/* ---------- 写前结构校验（A3：校验失败不进入 pending 批次） ---------- */
function validateBeforeWrite(kind, value) {
  if (kind === "trash") {
    if (!Array.isArray(value)) throw new WriteValidationError("回收站必须是数组");
    return;
  }
  if (kind === "settings" || kind === "bounds" || kind === "model") {
    if (!isPlainObject(value)) throw new WriteValidationError(`${kind} 必须是对象`);
  }
}

/* ---------- 合并写入（同一 tick 内多次写合并为一次 set） ---------- */
const pending = new Map(); // key -> value（本批次待写）
let flushPromise = null;

async function flushBatch(chromeApi) {
  // 循环到 pending 为空：flush 期间新排入的写入不会被本次快照漏掉。
  while (pending.size) {
    const out = Object.fromEntries(pending);
    pending.clear();
    markPerf("storageWrites");
    try {
      await chromeApi.storage.local.set(out);
      lastWriteResult = { ok: true, error: null, keys: Object.keys(out) };
    } catch (error) {
      // 失败回退：未落库批次写回 pending（此后新写入的同名键优先，不被旧值覆盖）。
      for (const [k, v] of Object.entries(out)) if (!pending.has(k)) pending.set(k, v);
      lastWriteResult = { ok: false, error, keys: Object.keys(out) };
      for (const handler of writeErrorHandlers) {
        try {
          handler(lastWriteResult);
        } catch {
          // 订阅方异常不影响其他订阅方与后续重试
        }
      }
      return lastWriteResult;
    }
  }
  return lastWriteResult;
}

function scheduleWrite(batch, chromeApi = globalThis.chrome) {
  for (const [k, v] of Object.entries(batch)) pending.set(k, v);
  if (!flushPromise) {
    flushPromise = Promise.resolve()
      .then(() => flushBatch(chromeApi))
      .finally(() => {
        flushPromise = null;
      });
  }
  return flushPromise;
}

// 显式冲刷：测试与「失败后重试」入口用；返回本次写入结果。
export async function flushPending(chromeApi = globalThis.chrome) {
  await scheduleWrite({}, chromeApi);
  return lastWriteResult;
}

/* ---------- 读 ---------- */
export async function readAll(chromeApi = globalThis.chrome) {
  const got = await chromeApi.storage.local.get(ALL_KEYS);
  // 记录迁移前的版本落后状态（内存标志，不写库），供 UI 一次性升级弹窗判断。
  const needsUpgrade = needsHomepageMigration(got.settings);
  const settings = migrateSettings(got.settings);
  // 2026-12-05 v0.5.1（P2）：cookie→path 迁移提示持久化到 storage.local 独立 key。
  // 这里**只置通知 key**，不写 settings——readAll 是读函数，直接写 settings 会绕过
  // repository 的 cache/pending 合并机制，令其它宿主的内存 cache 陈旧、后续落库状态错乱。
  // 迁移结果（mode:path + modeMigrated:true）由 UI 启动时读到 key 后走正规 saveSettings 写回。
  // key 持久化跨 SW/UI 上下文共享（模块级变量在 MV3 双实例下不可靠）。
  if (didCookieMigration(got.settings)) {
    await chromeApi.storage.local.set({ [GH_MIGRATION_NOTICE_KEY]: true });
  }
  const snapshot = {
    windows: got.windows || [],
    groups: got.groups || [],
    tabs: got.tabs || [],
    trash: got.trash || [],
    settings,
    lastBounds: got.lastBounds || {},
    homepageNeedsUpgrade: needsUpgrade,
  };
  cache = snapshot;
  return snapshot;
}

/**
 * 2026-12-05 v0.5.1（P2）：UI 启动时读取并清除「cookie→path 迁移」一次性提示标记。
 * 标记存于 storage.local 独立 key（跨 SW/UI 上下文共享），读到即置 false 防止重复提示。
 * 用 set(false) 而非 remove——mock storage.local 仅实现 get/set，语义等价。
 */
export async function takeMigrationNotice(chromeApi = globalThis.chrome) {
  const got = await chromeApi.storage.local.get([GH_MIGRATION_NOTICE_KEY]);
  if (got[GH_MIGRATION_NOTICE_KEY] !== true) return false;
  await chromeApi.storage.local.set({ [GH_MIGRATION_NOTICE_KEY]: false });
  return true;
}

/* ---------- 写 ---------- */
// A1（2026-11-29 复核）：写入基线一律「pending → cache → storage」，且「合并」步骤串行排队，
// 避免同一同步链里两个 patch 各自读旧快照、后写覆盖先写。落库仍在合并之后统一调度，
// 同 tick 的多个 patch 依旧会并进同一批次（一次 storage.set）。
const readSettingsBase = async (chromeApi) => {
  if (pending.has("settings")) return pending.get("settings");
  if (cache && cache.settings) return cache.settings;
  const { settings } = await readAll(chromeApi);
  return settings;
};

// bounds 体积小且可能被其他上下文（独立窗/主页）改写，这里只认 pending 与已落库值，
// 不读 cache，避免用陈旧快照覆盖外部写入。
const readBoundsBase = async (chromeApi) => {
  if (pending.has("lastBounds")) return pending.get("lastBounds");
  const got = await chromeApi.storage.local.get(["lastBounds"]);
  return got.lastBounds || {};
};

let settingsQueue = Promise.resolve();
let boundsQueue = Promise.resolve();
// 串行执行「读基线 + 合并 + 规范化」，返回规范化结果；落库由调用方在队列外调度。
const serialize = (chain, run) => {
  const result = chain.then(run, run);
  return {
    result,
    chain: result.then(
      () => {},
      () => {}
    ),
  };
};

export async function saveModel(m, chromeApi = globalThis.chrome) {
  validateBeforeWrite("model", m);
  const next = normalizeBeforeWrite("model", m);
  cache = cache ? { ...cache, ...next } : cache;
  const batch = {
    windows: next.windows,
    groups: next.groups,
    tabs: next.tabs,
    trash: normalizeBeforeWrite("trash", next.trash),
  };
  if (next.settings) batch.settings = normalizeBeforeWrite("settings", next.settings);
  await scheduleWrite(batch, chromeApi);
}

export function saveSettings(patch, chromeApi = globalThis.chrome) {
  if (patch != null) validateBeforeWrite("settings", patch);
  const { result, chain } = serialize(settingsQueue, async () => {
    const base = await readSettingsBase(chromeApi);
    const next = normalizeBeforeWrite("settings", { ...base, ...(patch || {}) });
    cache = cache ? { ...cache, settings: next } : cache;
    // 关键：入批（pending.set）必须在串行区内完成，保证后一个 patch 一定看到前一个的值；
    // 但不等 flush——同 tick 的多个 patch 仍并进同一批次，一次 storage.set 落库。
    const write = scheduleWrite({ settings: next }, chromeApi);
    return { next, write };
  });
  settingsQueue = chain;
  return result.then(async ({ next, write }) => {
    await write;
    return next;
  });
}

export async function saveTrash(trash, chromeApi = globalThis.chrome) {
  validateBeforeWrite("trash", trash);
  const next = normalizeBeforeWrite("trash", trash);
  cache = cache ? { ...cache, trash: next } : cache;
  await scheduleWrite({ trash: next }, chromeApi);
  return next;
}

// 合并写入（2026-11-25 审计 §8.2）：只更新传入的 patch 字段，不清空窗口位置/高度等其他 bounds。
export function saveBounds(patch, chromeApi = globalThis.chrome) {
  if (patch != null) validateBeforeWrite("bounds", patch);
  const { result, chain } = serialize(boundsQueue, async () => {
    const base = await readBoundsBase(chromeApi);
    const next = normalizeBeforeWrite("bounds", { ...base, ...(patch || {}) });
    cache = cache ? { ...cache, lastBounds: next } : cache;
    const write = scheduleWrite({ lastBounds: next }, chromeApi);
    return { next, write };
  });
  boundsQueue = chain;
  return result.then(async ({ next, write }) => {
    await write;
    return next;
  });
}

/* ---------- 订阅 ---------- */
// 变更分类补丁：{ keys, changes, patch:{model?,settings?,trash?,bounds?} }
function classifyChanges(changes) {
  const keys = Object.keys(changes || {}).filter((k) => ALL_KEYS.includes(k));
  const patch = {};
  if (keys.some((k) => MODEL_KEYS.includes(k))) {
    patch.model = Object.fromEntries(
      MODEL_KEYS.filter((k) => changes[k]).map((k) => [k, changes[k].newValue || []])
    );
  }
  if (changes.trash) patch.trash = normalizeBeforeWrite("trash", changes.trash.newValue || []);
  if (changes.settings)
    patch.settings = normalizeBeforeWrite("settings", changes.settings.newValue);
  if (changes.lastBounds)
    patch.bounds = normalizeBeforeWrite("bounds", changes.lastBounds.newValue || {});
  return { keys, changes, patch };
}

export function subscribe(handler, chromeApi = globalThis.chrome) {
  const listener = (changes, area) => {
    if (area !== "local") return;
    const payload = classifyChanges(changes);
    if (!payload.keys.length) return;
    // 外部变更后缓存失效（下次 readAll 重新拉取），避免用旧快照覆盖新写入。
    invalidate();
    handler(payload);
  };
  chromeApi.storage.onChanged.addListener(listener);
  return () => chromeApi.storage.onChanged.removeListener?.(listener);
}

// C3 二期预留（本轮不实现）：本地音乐文件 / 壁纸原图的 Blob 存储接口——
// 元数据继续放 storage.local，Blob 未来放独立数据库；此处仅保留边界说明，不引入 IndexedDB。

// ---- R5-P1：store.js 兼容门面并入本模块（2026-12-12）----
// loadAll 为 store 时代的语义别名（读侧入口），旧调用方（shell/home/SW/BDD）无需改动。
export const loadAll = (chromeApi = globalThis.chrome) => readAll(chromeApi);
// open/tabId 是打开态绑定字段：由 align.js 依 tabs.query 快照写回模型叶子，随 tabs 一起入库；
// 真正的「是否打开」判定仍以浏览器实时快照为准（只按 tabId，D17 无 URL 兜底），落库值仅作绑定锚点。

// 2026-12-06 v0.5.2（P1）：回收站容量上限（与 storage.local 10MB 配额共享）。
// 默认 200 条，超出淘汰最旧（数组尾部），避免 trash 无上限只增不减把配额写爆。
export const MAX_TRASH_ENTRIES = 200;

// 回收站单条追加：写前统一规范化（规范化在 saveTrash 内），超出上限淘汰最旧。
export async function appendTrash(entry, chromeApi = globalThis.chrome) {
  const { trash } = await readAll(chromeApi);
  const next = [{ ...entry, savedAt: entry.savedAt || new Date().toISOString() }, ...trash].slice(
    0,
    MAX_TRASH_ENTRIES
  );
  return saveTrash(next, chromeApi);
}

// 模型键（含 trash/settings 视需要）变更广播：双模式实时同步的数据通道（FR-001/FR-012）。
// 旧签名 (keys, changes) 保持不变，内部走仓储层 subscribe 的分类补丁。
export function onModelChanged(handler, chromeApi = globalThis.chrome) {
  return subscribe(({ keys, changes }) => handler(keys, changes), chromeApi);
}
