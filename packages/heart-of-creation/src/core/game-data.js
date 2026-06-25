/**
 * 游戏数据访问层 — 领域封装
 *
 * 封装 Zustand store 的初始化、状态读取和写入方法。
 * Features 通过此模块访问游戏数据，不直接接触 store。
 *
 * 职责：
 *   1. 动态 import 游戏主模块，检测并绑定 Zustand store
 *   2. 提供基础访问：getState()、subscribe()
 *   3. 提供领域封装：资源、建筑、工人操作
 *   4. 提供签名函数供缓存失效检测使用
 */

// ============================================================
// Store 初始化
// ============================================================

let _store = null;

function findGameModuleUrl() {
  const script = document.querySelector('script[type="module"][src*="index-"]');
  return script ? script.src : null;
}

function findStore(mod) {
  for (const [key, val] of Object.entries(mod)) {
    if (
      val &&
      typeof val === 'function' &&
      typeof val.getState === 'function' &&
      typeof val.setState === 'function' &&
      typeof val.subscribe === 'function'
    ) {
      console.log(`[Plugin] 找到 Zustand store，导出名: "${key}"`);
      return val;
    }
  }
  return null;
}

/**
 * 初始化游戏数据层
 *
 * 流程：等待页面加载 → 找到游戏 module URL → 动态 import
 * → 从导出中找到 Zustand store → 验证 store 包含游戏状态
 *
 * @returns {Promise<boolean>} 是否成功接入
 */
export async function init() {
  await new Promise(resolve => {
    if (document.readyState === 'complete') return resolve();
    window.addEventListener('load', resolve);
  });

  const moduleUrl = findGameModuleUrl();
  if (!moduleUrl) {
    console.error('[Plugin] 未找到游戏模块脚本');
    return false;
  }
  console.log('[Plugin] 发现模块:', moduleUrl);

  const mod = await import(moduleUrl);
  _store = findStore(mod);
  if (!_store) {
    console.error('[Plugin] 未在模块导出中找到 Zustand store');
    console.log('[Plugin] 可用导出:', Object.keys(mod));
    return false;
  }

  // 验证 store 包含游戏状态
  const state = _store.getState();
  if (!state.buildings || state.idleWorkers === undefined) {
    console.error('[Plugin] store 中没有游戏状态，可能找错了');
    console.log('[Plugin] state keys:', Object.keys(state));
    _store = null;
    return false;
  }

  console.log('[Plugin] 接入成功！空闲工人:', state.idleWorkers);
  return true;
}

// ============================================================
// 基础访问
// ============================================================

/**
 * 获取原始 Zustand store 引用（仅供特殊场景使用）
 */
export function getStore() {
  return _store;
}

/**
 * 获取当前游戏状态（原始 store snapshot）
 * @returns {Object|null}
 */
export function getState() {
  return _store?.getState() ?? null;
}

/**
 * 订阅游戏状态变化
 * @param {(state: Object, prevState: Object) => void} listener
 * @returns {Function} unsubscribe 函数
 */
export function subscribe(listener) {
  return _store?.subscribe(listener) ?? null;
}

// ============================================================
// 资源访问
// ============================================================

/**
 * 获取指定资源的完整数据对象
 * @param {string} id - 资源 ID
 * @returns {Object|null} { amount, isUnlocked, production, consumption, netChange, ... }
 */
export function getResource(id) {
  return getState()?.resources?.[id] ?? null;
}

/**
 * 获取资源当前存量
 */
export function getResourceAmount(id) {
  return getResource(id)?.amount ?? 0;
}

/**
 * 获取资源上限
 */
export function getResourceCap(id) {
  return getState()?.resourceCaps?.[id] ?? 0;
}

/**
 * 获取资源净产出速率 (production - consumption)
 */
export function getResourceNetRate(id) {
  const res = getResource(id);
  if (!res) return 0;
  return (res.production ?? 0) - (res.consumption ?? 0);
}

/**
 * 获取所有已解锁且有上限的资源 ID
 * @returns {string[]}
 */
export function getResourceIds() {
  const state = getState();
  if (!state) return [];
  const ids = [];
  const res = state.resources || {};
  const caps = state.resourceCaps || {};
  for (const id of Object.keys(res)) {
    if (res[id].isUnlocked && caps[id] > 0) {
      ids.push(id);
    }
  }
  return ids;
}

/**
 * 获取资源上限映射 { [resId]: cap }
 */
export function getResourceCaps() {
  return getState()?.resourceCaps ?? {};
}

// ============================================================
// 建筑 & 工位访问
// ============================================================

/**
 * 获取所有建筑的映射 { [buildingId]: buildingObject }
 */
export function getBuildings() {
  return getState()?.buildings ?? {};
}

/**
 * 获取指定建筑的完整对象
 * @param {string} id - 建筑 ID
 * @returns {Object|null} { count, jobSlots, ... }
 */
export function getBuilding(id) {
  return getState()?.buildings?.[id] ?? null;
}

/**
 * 获取建筑数量
 */
export function getBuildingCount(id) {
  return getState()?.buildings?.[id]?.count ?? 0;
}

/**
 * 生成建筑签名用于缓存失效检测
 *
 * 基于所有建筑 ID 和数量的排序拼接字符串。
 * 可传入指定 state 对象（如 subscribe 回调的 newState）进行比对。
 *
 * @param {Object} [state] - 可选的游戏状态对象，不传则自动获取当前状态
 * @returns {string}
 */
export function getBuildingSignature(state) {
  const buildings = state?.buildings ?? getBuildings();
  return Object.keys(buildings)
    .sort()
    .map(id => `${id}:${buildings[id].count}`)
    .join(',');
}

// ============================================================
// 工人操作
// ============================================================

export function getIdleWorkers() {
  return getState()?.idleWorkers ?? 0;
}

export function getTotalPopulation() {
  return getState()?.totalPopulation ?? 0;
}

/**
 * 向指定建筑的工位分配工人
 */
export function assignWorker(buildingId, slotIndex) {
  getState()?.assignWorker(buildingId, slotIndex);
}

/**
 * 从指定建筑的工位撤回工人
 */
export function unassignWorker(buildingId, slotIndex) {
  getState()?.unassignWorker(buildingId, slotIndex);
}

/**
 * 触发游戏生产重算
 */
export function recalculateProduction() {
  getState()?.recalculateProduction();
}

// ============================================================
// 游戏状态
// ============================================================

export function getCurrentDay() {
  return getState()?.currentDay ?? 0;
}
