// TH2 存储层 v2（SRS §3.2 / FR-008~011）——兼容门面（2026-11-29 AI 任务 · 阶段 C）
// 实际实现已迁入 src/core/repository.js（统一仓储门面）；本文件保留旧导出名，
// 外部调用方（shell / home / service-worker / BDD）无需改动。
// open/tabId 是打开态绑定字段：由 align.js 依 tabs.query 快照写回模型叶子，随 tabs 一起入库；
// 真正的「是否打开」判定仍以浏览器实时快照为准（只按 tabId，D17 无 URL 兜底），落库值仅作绑定锚点。

import * as repo from "./repository.js";

export {
  MODEL_KEYS,
  ALL_KEYS,
  DEFAULT_SETTINGS,
  migrateSettings,
  resetSettingsKeepCredentials,
} from "./repository.js";
// 2026-11-29 复核 A3：写入失败的可感知通道（明确结果 + 错误订阅 + 显式冲刷）也一并导出，
// UI 与 BDD 走 store 单一入口，无需直接依赖仓储模块。
export {
  getLastWriteResult,
  onWriteError,
  flushPending,
  getPendingKeys,
  WriteValidationError,
} from "./repository.js";

export const loadAll = (chromeApi = globalThis.chrome) => repo.readAll(chromeApi);
// 2026-12-05 v0.5.1（P2）：cookie→path 迁移一次性提示的持久化标记读取/清除（跨上下文）。
export const takeMigrationNotice = (chromeApi = globalThis.chrome) =>
  repo.takeMigrationNotice(chromeApi);
export const saveModel = (m, chromeApi = globalThis.chrome) => repo.saveModel(m, chromeApi);
export const saveSettings = (patch, chromeApi = globalThis.chrome) =>
  repo.saveSettings(patch, chromeApi);
export const saveBounds = (patch, chromeApi = globalThis.chrome) =>
  repo.saveBounds(patch, chromeApi);

// 2026-12-06 v0.5.2（P1）：回收站容量上限（与 storage.local 10MB 配额共享）。
// 默认 200 条，超出淘汰最旧（数组尾部），避免 trash 无上限只增不减把配额写爆。
export const MAX_TRASH_ENTRIES = 200;

// 回收站单条追加（兼容导出）：委托仓储层 saveTrash，写前统一规范化。
export async function appendTrash(entry) {
  const { trash } = await repo.readAll();
  const next = [{ ...entry, savedAt: entry.savedAt || new Date().toISOString() }, ...trash].slice(
    0,
    MAX_TRASH_ENTRIES
  );
  return repo.saveTrash(next);
}

// 模型键（含 trash/settings 视需要）变更广播：双模式实时同步的数据通道（FR-001/FR-012）。
// 旧签名 (keys, changes) 保持不变，内部走仓储层 subscribe 的分类补丁。
export function onModelChanged(handler) {
  return repo.subscribe(({ keys, changes }) => handler(keys, changes));
}
