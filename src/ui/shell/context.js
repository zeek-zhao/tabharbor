// ============================================================================
// src/ui/shell/context.js —— shell/* 模块共享上下文注册表（R6-PR2 新建）
// ----------------------------------------------------------------------------
// 方案书：docs/refactor/2026-12-12_r6-plan.md §1.3（目录结构与依赖单向规则）。
// 职责：为 src/ui/shell/* 各模块提供唯一一份共享态/动作注入点，替代原先
// 「所有逻辑都长在 bootShell 闭包里」的隐式共享。依赖单向约束（§1.3，PR-4 起
// 以 grep 门禁固化）：shell/* 只许 import 本模块与 core/*，模块之间禁止互 import；
// 共享态一律经本注册表注入，不得直接反向 import shell.js。
//
// 关于可重绑定（let）共享态：shell.js 的 m/settings/openIds/favicons/collapsed/
// selectedId/searchQ 都是 let 绑定（导入恢复、设置保存、打开态同步都会整体换绑）。
// 注册表对这些键一律以 **getter** 形式登记（见 shell.js 的 createShellContext 调用），
// 消费方在「使用时刻」读取，拿到的一定是当前活引用；严禁消费方一次性解构缓存，
// 否则换绑后立即读到陈旧模型（这正是 getter 注入要防的事故）。
//
// 稳定引用（root/body/toast/say/titleOf/refreshOpen/renderChildrenInner 等
// 生命周期内不换绑的 const 与函数引用）可直接以值登记。
// ============================================================================

/**
 * 创建 shell/* 共享上下文注册表。
 *
 * @param {object} initial 初始键值；值为 getter 的键按属性描述符原样拷贝（不取值），
 *   保证活引用语义；普通值直接登记。
 * @returns {object} 注册表对象本身——消费方按需解构稳定键 / 经 `deps.<key>` 读 getter 键。
 */
export function createShellContext(initial = {}) {
  // 用属性描述符拷贝而不是展开：`{ ...initial }` 会立即调用 getter 把活引用快照成
  // 一次性值，恰是本模块要防的陈旧引用事故；defineProperties 保持 getter 原样。
  const registry = {};
  Object.defineProperties(registry, Object.getOwnPropertyDescriptors(initial));
  return registry;
}

/**
 * 向既有注册表补充/覆盖键（后续批次增量登记用；同样保持 getter 描述符）。
 *
 * @param {object} registry createShellContext 返回的注册表。
 * @param {object} patch 追加键值，规则同 initial。
 * @returns {object} 同一个 registry（原地扩展，便于链式登记）。
 */
export function extendShellContext(registry, patch = {}) {
  Object.defineProperties(registry, Object.getOwnPropertyDescriptors(patch));
  return registry;
}
