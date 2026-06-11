/**
 * 储量翻倍作弊（Cheat Storage Multiplier）
 *
 * 将所有资源储量上限（cap）翻 10 倍。
 * 通过 plugin-settings 面板开关控制，支持页面刷新持久化。
 *
 * 实现方式：
 *   开启时直接将 run.caps[].value ×10，
 *   同时 hook ResourcesStore.updateCap 和 _getResourceBaseCap，
 *   让所有未来的储量增加（新建建筑/研发科技/学习法术等）也自动 ×10。
 *   关闭时 ÷10 还原并移除 hooks。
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
 * 安装 hooks：updateCap 和 _getResourceBaseCap 返回值均 ×10
 */
function installHooks(store) {
  if (_origUpdateCap) return;

  _origUpdateCap = store.ResourcesStore.updateCap;
  store.ResourcesStore.updateCap = function (id, value) {
    return _origUpdateCap.call(this, id, value * 10);
  };

  _origGetBaseCap = store.ResourcesStore._getResourceBaseCap;
  store.ResourcesStore._getResourceBaseCap = function (id) {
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
 * 启用作弊：×10 现有 caps + 安装 hooks
 * @returns {boolean} 是否成功
 */
export function enable() {
  if (_active) return false;

  const store = getGameData();
  if (!store || !store.run || !store.run.caps) {
    console.warn(`${LOG_PREFIX} 游戏数据未就绪，无法启用`);
    return false;
  }

  // ×10 现有储量上限
  store.run.caps.forEach((cap) => {
    cap.value *= 10;
  });

  installHooks(store);
  _active = true;
  saveEnabled(true);
  console.log(`${LOG_PREFIX} 已启用，所有储量上限 ×10`);
  return true;
}

/**
 * 停用作弊：÷10 恢复 caps + 移除 hooks
 * @returns {boolean} 是否成功
 */
export function disable() {
  if (!_active) return false;

  const store = getGameData();
  if (!store || !store.run || !store.run.caps) {
    console.warn(`${LOG_PREFIX} 游戏数据未就绪，无法停用`);
    return false;
  }

  // ÷10 还原储量上限（所有值均为整数，往返精确）
  store.run.caps.forEach((cap) => {
    cap.value /= 10;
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
