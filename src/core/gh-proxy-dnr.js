// GitHub 加速 · DNR 薄封装（2026-12-04 集成任务 · P0）
// 只做一件事：把 gh-proxy.js 算出来的规则写进 declarativeNetRequest 动态规则，
// 并在任何一步失败时回传 {ok:false,error}，绝不抛出未捕获拒绝（UI 要能显示原因）。
//
// 纪律：
// - 清理只删 9101–9105（RULE_IDS），绝不 removeRuleIds 掉其它扩展/本扩展其它规则的 id；
// - 先删后加，避免同 id 重复导致 updateDynamicRules 整批失败；
// - 所有 chrome API 调用都 try/catch，返回值可判定。

import {
  RULE_IDS,
  activeChannelsOf,
  buildProxyRules,
  normalizeGhProxyConfig,
  proxyOriginsOf,
} from "./gh-proxy.js";

const dnrOf = (chromeApi) => (chromeApi && chromeApi.declarativeNetRequest) || null;

/** 读出本扩展全部动态规则；读不到按空数组处理（降级不阻断）。 */
export async function readDynamicRules(chromeApi = globalThis.chrome) {
  const dnr = dnrOf(chromeApi);
  if (!dnr || typeof dnr.getDynamicRules !== "function") return [];
  try {
    return (await dnr.getDynamicRules()) || [];
  } catch {
    return [];
  }
}

/** 只读号段 9101–9105 的规则（状态徽标与自检用）。 */
export async function readAppliedRules(chromeApi = globalThis.chrome) {
  const rules = await readDynamicRules(chromeApi);
  return rules.filter((r) => r && RULE_IDS.includes(r.id));
}

/** 清空号段 9101–9105，返回实际删除条数。 */
export async function clearProxyRules(chromeApi = globalThis.chrome) {
  const dnr = dnrOf(chromeApi);
  if (!dnr || typeof dnr.updateDynamicRules !== "function")
    return { ok: false, removed: 0, error: "当前环境不支持 declarativeNetRequest" };
  try {
    const ours = (await readAppliedRules(chromeApi)).map((r) => r.id);
    if (!ours.length) return { ok: true, removed: 0, error: null };
    await dnr.updateDynamicRules({ removeRuleIds: ours });
    return { ok: true, removed: ours.length, error: null };
  } catch (error) {
    return { ok: false, removed: 0, error: messageOf(error) };
  }
}

/** 用给定规则整体替换号段 9101–9105（先删后加）。 */
export async function applyProxyRules(rules, chromeApi = globalThis.chrome) {
  const dnr = dnrOf(chromeApi);
  if (!dnr || typeof dnr.updateDynamicRules !== "function")
    return { ok: false, applied: 0, error: "当前环境不支持 declarativeNetRequest" };
  const list = Array.isArray(rules) ? rules.filter((r) => r && RULE_IDS.includes(r.id)) : [];
  let ours = [];
  try {
    ours = await readAppliedRules(chromeApi);
    await dnr.updateDynamicRules({ removeRuleIds: ours.map((r) => r.id), addRules: list });
    return { ok: true, applied: list.length, error: null };
  } catch (error) {
    // 2026-12-04 复核修复（P2-2）：先删后加失败时尝试回写旧规则，避免号段被清空后
    // UI 仍显示旧状态。Chrome 的 updateDynamicRules 是原子操作（失败即整批不生效），
    // 这里按「读取现状 → 补回缺失」幂等恢复；回滚自身失败不掩盖原始错误。
    try {
      const current = await readAppliedRules(chromeApi);
      const currentIds = new Set(current.map((r) => r.id));
      const missing = ours.filter((r) => !currentIds.has(r.id));
      if (missing.length) await dnr.updateDynamicRules({ addRules: missing });
    } catch {
      /* 回滚失败：保留原始错误，由 lastError 呈现 */
    }
    return { ok: false, applied: 0, error: messageOf(error) };
  }
}

/**
 * 按配置同步规则：满足生效条件则写入，否则清空号段。
 * @returns {{ok:boolean, applied:number, error:?string}}
 */
export async function syncProxyRules(config, chromeApi = globalThis.chrome, opts = {}) {
  const rules = buildProxyRules(config, opts);
  if (!rules.length) {
    const cleared = await clearProxyRules(chromeApi);
    return { ok: cleared.ok, applied: 0, error: cleared.error };
  }
  return applyProxyRules(rules, chromeApi);
}

/** host 权限是否已授予：5 个 GitHub 域须全部在授，Worker 通配域与精确域任一命中即视为已授权。 */
export async function hasProxyHosts(config, chromeApi = globalThis.chrome) {
  const perms = chromeApi && chromeApi.permissions;
  if (!perms || typeof perms.contains !== "function") return false;
  try {
    // 2026-12-04 复核修复（P1-3）：permissions.contains 对多 origin 是 AND 语义，
    // 之前把通配域与精确域放进同一次 contains，只授通配时被误判「未授权」。
    // 现拆分判定：GitHub 生效域 AND + （Worker 通配域 OR 精确域）。
    // 2026-12-05 复核（P2-2）：GitHub 域按生效通道最小化——pageProxy 关闭时 github.com
    // 不在生效通道内，不再作为授权前提（默认不代理网页，不应强求 github.com 权限）。
    const cfg = normalizeGhProxyConfig(config);
    const githubOrigins = activeChannelsOf(cfg).map((c) => c.origin);
    if (!githubOrigins.length) return false; // 无生效通道无需授权
    if (!(await perms.contains({ origins: githubOrigins }))) return false;
    // Worker 通配域与精确域都来自 proxyOriginsOf（不在本文件拼 URL 字面量，保持 C12 白名单不变）
    const workerOrigins = proxyOriginsOf(cfg).filter(
      (o) => !githubOrigins.includes(o) && o.endsWith("/*")
    );
    for (const origin of workerOrigins) {
      if (await perms.contains({ origins: [origin] })) return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * 运行时申请 host 权限（用户拒绝即返回 granted:false，功能降级为「未授权」，不影响其它功能）。
 */
export async function requestProxyHosts(config, chromeApi = globalThis.chrome) {
  const perms = chromeApi && chromeApi.permissions;
  if (!perms || typeof perms.request !== "function")
    return { granted: false, error: "当前环境不支持运行时权限申请" };
  try {
    const granted = await perms.request({ origins: proxyOriginsOf(config) });
    return { granted: granted === true, error: granted === true ? null : "用户拒绝了权限申请" };
  } catch (error) {
    return { granted: false, error: messageOf(error) };
  }
}

function messageOf(error) {
  const text = error && error.message ? String(error.message) : String(error || "未知错误");
  // 不把可能含 KEY 的 URL 带进 UI/日志
  return text.replace(/[0-9a-f]{32}/gi, "***").slice(0, 200);
}
