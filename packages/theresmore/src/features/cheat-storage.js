/**
 * 储量翻倍作弊（Cheat Storage Multiplier）
 *
 * 将所有资源储量上限（cap）翻 10 倍。
 * 通过 plugin-settings 面板开关控制，支持页面刷新持久化。
 *
 * 实现方式：
 *   开启时直接将资源类 run.caps[].value ×10，
 *   同时 hook ResourcesStore.updateCap 和 _getResourceBaseCap，
 *   让所有未来的储量增加（新建建筑/研发科技/学习法术等）也自动 ×10。
 *   关闭时 ÷10 还原并移除 hooks。
 *
 * 排除规则：
 *   - 工人上限（人口类型如 farmer、miner 等）不受影响
 *   - 军队上限（army）不受影响
 *
 * localStorage 持久化：
 *   浏览器关闭/页面刷新后，若 cheat 之前已开启，
 *   存档中的 run.caps 已为 ×10 值 → 只恢复 hooks，不做二次乘法。
 */
import { getGameData } from '../core/game-data.js';

const LOG_PREFIX = '[CheatStorage]';
const LS_ACTIVE_KEY = 'theresmore-plugin:cheat-storage';

let _active = false;
let _origUpdateCap = null;
let _origGetBaseCap = null;

export function isEnabled() {
  return _active;
}

/**
 * 判断某个 cap ID 是否应受储量翻倍影响。
 *
 * 资源类 cap（gold、food、wood、stone 等储量上限）应翻倍；
 * 人口类 cap（farmer、miner 等工人上限）和军队上限（army）不应翻倍。
 */
function shouldAffectCap(store, capId) {
  // 军队上限不受影响
  if (capId === 'army') return false;

  // 人口上限（各类工人）不受影响
  // PopulationStore.updateCap 将所有人口类型记录到 run.population 中
  if (store.run.population && store.run.population.some(p => p.id === capId)) return false;

  // unemployed 不在 run.population 中，但它也是人口类 cap，不应翻倍
  if (capId === 'unemployed') return false;

  return true;
}

/**
 * 安装 hooks：只对资源类 cap 做 ×10 拦截
 */
function installHooks(store) {
  if (_origUpdateCap) return;

  _origUpdateCap = store.ResourcesStore.updateCap;
  store.ResourcesStore.updateCap = function (id, value) {
    if (!shouldAffectCap(store, id)) {
      return _origUpdateCap.call(this, id, value);
    }
    return _origUpdateCap.call(this, id, value * 10);
  };

  _origGetBaseCap = store.ResourcesStore._getResourceBaseCap;
  store.ResourcesStore._getResourceBaseCap = function (id) {
    // _getResourceBaseCap 在资源定义（Qe.Z）中查找，非资源类型返回 0
    // 为一致性加上检查，避免未来引入依赖此 hook 的非资源调用
    if (!shouldAffectCap(store, id)) {
      return _origGetBaseCap.call(this, id);
    }
    return _origGetBaseCap.call(this, id) * 10;
  };
}

/**
 * 移除 hooks，恢复原始方法
 */
function removeHooks(store) {
  if (_origUpdateCap) {
    store.ResourcesStore.updateCap = _origUpdateCap;
    _origUpdateCap = null;
  }
  if (_origGetBaseCap) {
    store.ResourcesStore._getResourceBaseCap = _origGetBaseCap;
    _origGetBaseCap = null;
  }
}

function loadEnabled() {
  return localStorage.getItem(LS_ACTIVE_KEY) === 'true';
}

function saveEnabled(val) {
  if (val) {
    localStorage.setItem(LS_ACTIVE_KEY, 'true');
  } else {
    localStorage.setItem(LS_ACTIVE_KEY, 'false');
  }
}

/**
 * 启用作弊：×10 现有资源 caps + 安装 hooks
 * @returns {boolean} 是否成功
 */
export function enable() {
  if (_active) return false;

  const store = getGameData();
  if (!store || !store.run || !store.run.caps) {
    console.warn(`${LOG_PREFIX} 游戏数据未就绪，无法启用`);
    return false;
  }

  // ×10 现有资源储量上限（跳过工人和军队）
  store.run.caps.forEach((cap) => {
    if (shouldAffectCap(store, cap.id)) {
      cap.value *= 10;
    }
  });

  installHooks(store);
  _active = true;
  saveEnabled(true);
  console.log(`${LOG_PREFIX} 已启用，资源储量上限 ×10`);
  return true;
}

/**
 * 停用作弊：÷10 恢复资源 caps + 移除 hooks
 * @returns {boolean} 是否成功
 */
export function disable() {
  if (!_active) return false;

  const store = getGameData();
  if (!store || !store.run || !store.run.caps) {
    console.warn(`${LOG_PREFIX} 游戏数据未就绪，无法停用`);
    return false;
  }

  // ÷10 还原储量上限（仅资源类，工人/军队保留不变）
  store.run.caps.forEach((cap) => {
    if (shouldAffectCap(store, cap.id)) {
      cap.value /= 10;
    }
  });

  removeHooks(store);
  _active = false;
  saveEnabled(false);
  console.log(`${LOG_PREFIX} 已停用，储量上限已还原`);
  return true;
}

/**
 * 切换状态
 * @returns {boolean} 当前是否已启用
 */
export function toggle() {
  if (_active) {
    disable();
  } else {
    enable();
  }
  return _active;
}

/**
 * 从 localStorage 恢复状态（页面刷新后调用）
 *
 * 若 cheat 之前已开启：
 *   存档中的 run.caps 已为 ×10 值 → 只安装 hooks，不做二次乘法。
 * 若游戏 store 尚未就绪，延迟重试。
 */
export function init() {
  if (!loadEnabled()) return;

  const tryApply = () => {
    const store = getGameData();
    if (!store || !store.run || !store.run.caps) {
      // Store 尚未就绪，延迟重试
      setTimeout(tryApply, 500);
      return;
    }
    installHooks(store);
    _active = true;
    console.log(`${LOG_PREFIX} 从 localStorage 恢复（caps 已为 ×10，仅恢复 hooks）`);
  };

  tryApply();
}
