// GitHub 加速（DNR 重定向）· 纯函数层（2026-12-04 集成任务 · P0）
// 背景：原独立扩展 GitHub Proxy Redirector（ai-tools/proxy/cloudflare-github-proxy/extension）
// 把 github / api / raw / gist / codeload 五个域的请求重定向到用户自建 Cloudflare Worker；
// 本模块把那套规则收敛为可直测的纯函数，供设置页与 service worker 共用。
//
// 纪律（本文件零 DOM、零 chrome API、零网络）：
// - 只支持 *.workers.dev，其它域名一律判非法（已定口径 1）；
// - 规则 ID 固定 9101–9105，与通道一一对应，清理只删该段，绝不误删其它规则；
// - resourceTypes 不含 websocket —— redirect 不支持 websocket，混入会让整批规则失效；
// - KEY 只进内存/存储，不进备份导出、不写日志。

/** 规则 ID 号段基准：9100 为保留位，实际使用 9101–9105。 */
export const RULE_ID_BASE = 9100;

/** 默认代理地址（与 ai-tools 独立扩展一致，复用同一个 Worker 与同一把 PROXY_KEY）。 */
export const DEFAULT_GH_PROXY_HOST = "cloudflare-github-proxy.zeek-zhao.workers.dev";

/** 唯一允许的代理域名后缀（已定口径 1：不做自定义域名）。 */
export const GH_PROXY_HOST_SUFFIX = ".workers.dev";

/**
 * 五通道映射：id 由 RULE_ID_BASE 递增生成，label 同时是 Worker 通道名。
 * gist 与 raw 共用 Worker 的 /raw/ 通道（与原扩展一致）。
 */
export const GH_PROXY_CHANNELS = [
  {
    key: "gh",
    label: "gh",
    title: "github.com",
    regex: "^https://github\\.com(/.*)$",
    origin: "https://github.com/*",
  },
  {
    key: "api",
    label: "api",
    title: "api.github.com",
    regex: "^https://api\\.github\\.com(/.*)$",
    origin: "https://api.github.com/*",
  },
  {
    key: "raw",
    label: "raw",
    title: "raw.githubusercontent.com",
    regex: "^https://raw\\.githubusercontent\\.com(/.*)$",
    origin: "https://raw.githubusercontent.com/*",
  },
  {
    key: "gist",
    label: "raw",
    title: "gist.githubusercontent.com",
    regex: "^https://gist\\.githubusercontent\\.com(/.*)$",
    origin: "https://gist.githubusercontent.com/*",
  },
  {
    key: "codeload",
    label: "codeload",
    title: "codeload.github.com",
    regex: "^https://codeload\\.github\\.com(/.*)$",
    origin: "https://codeload.github.com/*",
  },
];

/** 规则号段 9101–9105（清理只认这五个 id）。 */
export const RULE_IDS = GH_PROXY_CHANNELS.map((_, i) => RULE_ID_BASE + 1 + i);

/** 参与重定向的请求类型：刻意不含 websocket（redirect 不支持，混入会导致整批规则失效）。 */
export const GH_PROXY_RESOURCE_TYPES = [
  "main_frame",
  "sub_frame",
  "stylesheet",
  "script",
  "image",
  "font",
  "object",
  "xmlhttprequest",
  "ping",
  "media",
  "other",
];

/** 代理域名通配 origin（manifest optional_host_permissions 与运行时申请共用）。 */
export const GH_PROXY_WILDCARD_ORIGIN = "https://*.workers.dev/*";

/** 默认通道开关：github 网页通道默认关（2026-12-04 复核：main_frame 重定向会改写地址栏、
 *  破坏 GitHub 会话 Cookie 作用域/同源 fetch/OAuth redirect_uri，默认只代理四个数据通道）。 */
export const DEFAULT_GH_PROXY_CHANNELS = Object.freeze({
  gh: false,
  api: true,
  raw: true,
  gist: true,
  codeload: true,
});

/** 页面加速默认关：github.com 网页代理是实验能力，用户显式开启并知晓地址栏代价后才生效。 */
export const DEFAULT_GH_PROXY_PAGE_PROXY = false;

/** 设置默认值：passBackup 默认关（Token 不出本机，已定口径 2）；
 *  mode 默认 path（2026-12-04 复核：Cookie 模式依赖第三方 Cookie，浏览器策略可能拦截导致 401）。 */
export const DEFAULT_GH_PROXY = Object.freeze({
  enabled: false,
  host: DEFAULT_GH_PROXY_HOST,
  mode: "path",
  key: "",
  channels: DEFAULT_GH_PROXY_CHANNELS,
  pageProxy: DEFAULT_GH_PROXY_PAGE_PROXY,
  passBackup: false,
  // 2026-12-05 复核（P1-2）：存量 cookie 模式一次性迁移标记。默认 false 表示「未迁移/新配置」；
  // 迁移执行后置 true，此后用户显式选回 cookie 也不再覆盖。非敏感，可进导出。
  modeMigrated: false,
  lastError: "",
});

/** 允许的鉴权模式：cookie（URL 不含 KEY）/ path（URL 带 /KEY/，与命令行 git 一致）。 */
export const GH_PROXY_MODES = ["cookie", "path"];

/**
 * 代理地址归一化：去协议头、去尾斜杠与路径、转小写。
 * 只接受 *.workers.dev（含子域），其余一律非法。
 * @returns {{ok:boolean, host:string, error:string}}
 */
export function normalizeProxyHost(input) {
  const raw = String(input == null ? "" : input).trim();
  if (!raw) return { ok: false, host: "", error: "代理地址不能为空" };
  const host = raw
    .replace(/^https?:\/\//i, "")
    .replace(/[/?#].*$/, "")
    .toLowerCase();
  if (/\s/.test(host)) return { ok: false, host, error: "代理地址不能包含空格" };
  if (host === GH_PROXY_HOST_SUFFIX.slice(1))
    return { ok: false, host, error: "请填写完整的 Worker 子域（xxx.workers.dev）" };
  if (!host.endsWith(GH_PROXY_HOST_SUFFIX))
    return { ok: false, host, error: "只支持 *.workers.dev 地址（不支持自定义域名）" };
  // 子域必须是合法 DNS 标签，且不能是 workers.dev 的多级通配垃圾
  const label = host.slice(0, -GH_PROXY_HOST_SUFFIX.length);
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/.test(label))
    return { ok: false, host, error: "代理地址格式非法" };
  return { ok: true, host, error: "" };
}

/** PROXY_KEY 校验：32 位十六进制（与 Worker 侧一致）。 */
export function validateProxyKey(key) {
  return /^[0-9a-f]{32}$/i.test(String(key == null ? "" : key).trim());
}

/**
 * 配置归一化：字段白名单 + 类型收敛（导入、迁移、写库前共用）。
 * 未知字段一律丢弃；非法值回退默认，不抛异常。
 */
export function normalizeGhProxyConfig(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const hostCheck = normalizeProxyHost(src.host == null ? DEFAULT_GH_PROXY_HOST : src.host);
  const channels = {};
  for (const ch of GH_PROXY_CHANNELS) {
    const v = src.channels && typeof src.channels === "object" ? src.channels[ch.key] : undefined;
    channels[ch.key] = v === undefined ? DEFAULT_GH_PROXY_CHANNELS[ch.key] : v !== false;
  }
  const mode = GH_PROXY_MODES.includes(src.mode) ? src.mode : DEFAULT_GH_PROXY.mode;
  const key = typeof src.key === "string" ? src.key.trim() : "";
  return {
    enabled: src.enabled === true,
    // 非法地址保留用户输入原文（便于 UI 提示哪里错），但状态判定为「配置不完整」
    host: hostCheck.ok ? hostCheck.host : String(src.host == null ? "" : src.host).trim(),
    hostValid: hostCheck.ok,
    hostError: hostCheck.error,
    mode,
    key: validateProxyKey(key) ? key.toLowerCase() : key,
    channels,
    // 2026-12-04 复核新增：页面加速开关（github.com 网页代理），非布尔一律回退 false
    pageProxy: src.pageProxy === true,
    passBackup: src.passBackup === true,
    // 2026-12-05 复核（P1-2）：迁移标记归一化为布尔，缺省/非法回退 false。
    modeMigrated: src.modeMigrated === true,
    lastError: typeof src.lastError === "string" ? src.lastError : "",
  };
}

/**
 * 备份导出用的脱敏副本：KEY 一律置空（明文可导出的快照里绝不含 KEY）。
 * 只用于导出路径，不影响本机存储。
 */
export function sanitizeGhProxyForExport(raw) {
  const cfg = normalizeGhProxyConfig(raw);
  return {
    enabled: cfg.enabled,
    host: cfg.host,
    mode: cfg.mode,
    key: "",
    channels: { ...cfg.channels },
    // 2026-12-04 复核新增：pageProxy 非敏感，导出保留（恢复后无需重新选择）
    pageProxy: cfg.pageProxy,
    passBackup: cfg.passBackup,
    // 2026-12-05 复核（P1-2）：迁移标记非敏感，导出保留（恢复后不再重复迁移）。
    modeMigrated: cfg.modeMigrated,
  };
}

/**
 * 落库投影：只保留持久化字段（丢掉 hostValid/hostError 这类派生值），
 * 供 repository 默认值、迁移与 UI 保存共用，避免派生字段写进 storage。
 */
export function toStoredGhProxy(raw) {
  const cfg = normalizeGhProxyConfig(raw);
  return {
    enabled: cfg.enabled,
    host: cfg.host,
    mode: cfg.mode,
    key: cfg.key,
    channels: { ...cfg.channels },
    pageProxy: cfg.pageProxy,
    passBackup: cfg.passBackup,
    // 2026-12-05 复核（P1-2）：迁移标记入库，避免每次 load 重复迁移。
    modeMigrated: cfg.modeMigrated,
    lastError: cfg.lastError,
  };
}

/**
 * 需要申请的 host 权限 origin 列表（2026-12-05 复核 P2-2：按生效通道最小化）。
 * - GitHub 域只申请当前生效通道的 origin：github.com 网页域仅在 pageProxy 开启时才申请，
 *   默认不申请（默认不代理网页，避免无谓扩张权限）；
 * - Worker 通配域始终申请（所有通道都重定向到 Worker），填了合法地址再带精确域降级。
 */
export function proxyOriginsOf(raw) {
  const cfg = normalizeGhProxyConfig(raw);
  // 【修改原有】由「无条件五域」改为「按生效通道过滤」——github.com 仅在 pageProxy 开启时进入。
  const origins = activeChannelsOf(cfg).map((c) => c.origin);
  origins.push(GH_PROXY_WILDCARD_ORIGIN);
  // 已填合法地址时把具体 Worker 域也带上，避免通配权限被拒后无法降级到精确域
  if (cfg.hostValid) origins.push(`https://${cfg.host}/*`);
  return origins;
}

/** 当前生效的通道列表（按 CHANNELS 顺序）。
 *  2026-12-04 复核：github 网页通道（gh）仅在 pageProxy 开启时生效——
 *  main_frame 重定向会改写地址栏并破坏 GitHub 登录态/同源 fetch/OAuth，默认不代理网页。 */
export function activeChannelsOf(raw) {
  const cfg = normalizeGhProxyConfig(raw);
  return GH_PROXY_CHANNELS.filter(
    (c) => cfg.channels[c.key] !== false && (c.key !== "gh" || cfg.pageProxy === true)
  );
}

/**
 * 构造 DNR 动态规则。不满足生效条件时返回空数组（调用方据此清空号段）。
 * @param {object} raw 设置里的 ghProxy 配置
 * @param {{extensionId?:string}} opts extensionId 用于 passBackup 关闭时排除自身请求
 */
export function buildProxyRules(raw, opts = {}) {
  const cfg = normalizeGhProxyConfig(raw);
  const extensionId = String(opts.extensionId || "");
  if (!cfg.enabled) return [];
  if (!cfg.hostValid) return [];
  // 2026-12-04 复核修复（P1-1）：Cookie 模式同样必须持有合法 KEY——
  // 空 KEY 也出规则会让重定向全部 401，用户会误以为插件坏了。
  if (!validateProxyKey(cfg.key)) return [];
  const active = activeChannelsOf(cfg);
  if (!active.length) return [];
  return active.map((ch) => {
    const substitution =
      cfg.mode === "path"
        ? `https://${cfg.host}/${ch.label}/${cfg.key}\\1`
        : `https://${cfg.host}/${ch.label}\\1`;
    const condition = {
      regexFilter: ch.regex,
      resourceTypes: [...GH_PROXY_RESOURCE_TYPES],
    };
    // passBackup 关闭：排除扩展自身发起的请求，Token 不经代理（已定口径 2 的实现手段）。
    // 2026-12-04 复核修复（P0-2）：只保留 [extensionId]——
    // "chrome-extension://<id>" 含 ':' 与 '/'，不是合法域名，会让 updateDynamicRules 整批抛错。
    if (!cfg.passBackup && extensionId) condition.excludedInitiatorDomains = [extensionId];
    return {
      id: RULE_ID_BASE + 1 + GH_PROXY_CHANNELS.findIndex((c) => c.key === ch.key),
      priority: 1,
      action: { type: "redirect", redirect: { regexSubstitution: substitution } },
      condition,
    };
  });
}

// 2026-12-05 v0.5.1 复核（P2）：迁移提示的一次性信号**不再用模块级变量**。
// MV3 下 service worker 与界面页各持一份模块实例，migrateSettings 通常在 SW 启动时先跑，
// 标记置在 SW 内存，UI 取到的永远是 false —— 迁移生效但提示丢失。
// 现改为 storage.local 独立 key（ghProxyMigrationNotice）持久化：由 readAll 检测迁移时写入，
// UI 启动读取后 toast 并 remove（见 repository.js / shell.js）。本模块只保留迁移判定常量。

/** 迁移提示在 storage.local 中的独立 key（一次性，UI 读到后删除）。 */
export const GH_MIGRATION_NOTICE_KEY = "ghProxyMigrationNotice";
/** 迁移提示文案：说明为何从 Cookie 切到路径模式。 */
export const GH_MIGRATION_TOAST =
  "已切换为路径模式：Cookie 模式在 GitHub 页面场景可能被浏览器拦截返回 401";

/** Cookie 模式的认证页地址；路径模式无需认证返回 null。 */
export function authUrlOf(raw) {
  const cfg = normalizeGhProxyConfig(raw);
  if (cfg.mode !== "cookie" || !cfg.hostValid || !validateProxyKey(cfg.key)) return null;
  return `https://${cfg.host}/auth/${cfg.key}`;
}

/**
 * 2026-12-05 复核（P1-3）：页面加速联动的纯函数——
 * pageProxy 置 true 且其生效依赖的 gh 通道关闭时，一并打开 gh 通道；
 * pageProxy 置 false 时不改 channels.gh（保持用户偏好）。
 * UI applyGhProxyConfig 与 BDD 共用此逻辑，避免「开了页面加速却仍 4 条规则」。
 */
export function linkPageProxyChannels(raw) {
  const cfg = normalizeGhProxyConfig(raw);
  if (cfg.pageProxy === true && cfg.channels.gh === false) {
    return { ...cfg, channels: { ...cfg.channels, gh: true } };
  }
  return cfg;
}

/**
 * 状态机：off / invalid / unauthorized / error / active。
 * @param {object} raw ghProxy 配置
 * @param {boolean} granted host 权限是否已授予
 * @param {{applied?:number}} extra 实际已写入的规则条数（读 getDynamicRules 得到）
 */
export function proxyStateOf(raw, granted, extra = {}) {
  const cfg = normalizeGhProxyConfig(raw);
  const nRules = activeChannelsOf(cfg).length;
  if (!cfg.enabled) return { state: "off", text: "未启用", nRules: 0 };
  if (!cfg.hostValid) return { state: "invalid", text: `配置不完整：${cfg.hostError}`, nRules: 0 };
  // 2026-12-04 复核修复（P1-1）：Cookie 模式 KEY 缺失/非法也属于配置不完整，
  // 不得显示「已生效」——否则用户拿着 401 的代理错误页以为功能正常。
  if (!validateProxyKey(cfg.key))
    return {
      state: "invalid",
      text:
        cfg.mode === "path"
          ? "配置不完整：路径模式需 32 位 PROXY_KEY"
          : "配置不完整：Cookie 模式需先填写 32 位 PROXY_KEY 并完成认证",
      nRules: 0,
    };
  if (nRules === 0) return { state: "invalid", text: "配置不完整：至少选择一个通道", nRules: 0 };
  if (!granted)
    return {
      state: "unauthorized",
      text: "未授权：需授予 5 个 GitHub 域与 Worker 域权限",
      nRules: 0,
    };
  if (cfg.lastError) return { state: "error", text: `规则应用失败：${cfg.lastError}`, nRules: 0 };
  const applied = Number.isFinite(extra.applied) ? extra.applied : nRules;
  if (applied !== nRules)
    return {
      state: "error",
      text: `规则数量异常：应为 ${nRules} 条，实际 ${applied} 条`,
      nRules: 0,
    };
  return { state: "active", text: `已生效 ${nRules} 条`, nRules };
}

/** 是否需要向用户提示「先卸载独立扩展」（规则叠加会导致路径双写）。 */
export function needsLegacyUninstallHint(state) {
  return state === "active";
}

/**
 * 2026-12-05 v0.5.1（P2）：判定原始配置是否构成「未迁移的存量 Cookie 模式」。
 * 与 repository.migrateSettings 的迁移条件保持一致，抽成纯函数供仓储层写入持久化提示 key，
 * 避免迁移判定分散两处而漂移。
 */
export function didCookieMigration(rawSettings) {
  const raw = rawSettings && rawSettings.ghProxy;
  return !!(raw && typeof raw === "object" && raw.mode === "cookie" && raw.modeMigrated !== true);
}

/**
 * 2026-12-05 v0.5.1（P1 回归修复）：根据**新配置**与 SW 回传结果生成 toast 文案与最终落库配置。
 * 纯函数——UI 传入「已落库的新配置」+「SW 用新配置同步后的回传」，杜绝用旧配置算文案。
 * 关键：applied 来自 SW 以新配置同步的真实结果；enabled:false 明确报「已关闭」而非「已生效」。
 */
export function ghApplyOutcome(cfg, res) {
  const ok = !!(res && res.ok !== false);
  const applied = ok && Number.isFinite(res.applied) ? res.applied : 0;
  const finalCfg = { ...cfg, lastError: ok ? "" : res.error || "规则写入失败" };
  let text;
  if (!ok) {
    text = "规则应用失败：" + (res.error || "未知错误");
  } else if (cfg.enabled) {
    text =
      applied > 0
        ? `GitHub 加速已生效（${applied} 条规则）；已打开的 GitHub 标签需刷新后生效`
        : "配置不完整，暂无规则写入（详见状态提示）";
  } else {
    text = "GitHub 加速已关闭";
  }
  return { ok, applied, text, finalCfg };
}

/**
 * 2026-12-05 v0.5.1（P3）：从 DOM 读回通道时，对「因闸门灰显而非用户主动关闭」的通道
 * 沿用存储里的偏好值，避免用户改其它设置（如 api 通道）时把 channels.gh=true 覆盖成 false。
 * @param {object} baseChannels 存储里的通道偏好
 * @param {object} domChannels 从 DOM 读到的通道状态
 * @param {string[]} gatedKeys 当前被闸门灰显、DOM 值不可信的通道 key（pageProxy 关闭时为 ['gh']）
 */
export function mergeChannelPreferences(baseChannels, domChannels, gatedKeys) {
  const merged = { ...baseChannels, ...domChannels };
  for (const key of gatedKeys || []) {
    if (baseChannels[key] === true) merged[key] = true;
  }
  return merged;
}

/**
 * 2026-12-05 v0.5.1（P1 回归修复）：配置应用编排的可注入协调器。
 * 固定顺序「静默落库新配置 → 让 SW 以新配置同步 → 用新配置+回传生成文案 → 回写并提示」。
 * save/sync 由调用方注入（UI 传 saveSettingsPatch / syncRulesViaSw；BDD 传 spy），
 * 便于行为断言调用顺序与「SW 读到的就是已落库的新配置」，而非脆弱的字符串检查。
 * @param {object} cfg 联动后的新配置
 * @param {{save:Function, sync:Function, outcomeOf?:Function}} deps
 */
export async function runGhProxyApply(cfg, deps) {
  const { save, sync, outcomeOf = ghApplyOutcome } = deps;
  const clean = { ...cfg, lastError: "" };
  await save(clean); // ① 静默落库先行——SW 的 loadAll 必须读到新配置
  const res = await sync(clean); // ② SW 以新配置同步，回传真实 applied/error
  const outcome = outcomeOf(clean, res); // ③ 文案基于新配置（不含旧 applied 误报）
  const saved = await save(outcome.finalCfg, outcome.text); // ④ 回写 lastError + 提示
  return { res, outcome, saved };
}
