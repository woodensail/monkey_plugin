/**
 * 自动探索模块（Auto Explore）
 *
 * 自动循环探索，包含侦察兵自动管理：
 *   1. 通过 MainStore.ArmyStore 直接触发，不依赖 DOM 交互
 *   2. 每次 tick 检查 exploreInProgress + checkScout
 *   3. 条件满足时调用 startExplore()
 *   4. 探索完成后自动触发下一轮
 *   5. 提供状态显示（含倒计时），切换按钮已移到全局设置面板
 *   6. 自动侦察兵：没有侦察兵在外时自动派出，兵营空则自动雇佣
 */
import { getGameData } from '../core/game-data.js';
import { checkPage, PAGES, SUBPAGES } from '../core/navigation.js';

const LOG_PREFIX = '[AutoExplore]';
const TOOLBAR_CLASS = 'auto-explore-bar';
const SCOUT_COOLDOWN = 5000; // ms，自动雇佣/派出侦察兵的冷却时间
const LS_KEY = 'theresmore-plugin:auto-explore';

/** 从 localStorage 恢复状态，无记录则默认关闭 */
function loadEnabled() {
  const saved = localStorage.getItem(LS_KEY);
  if (saved !== null) return saved === 'true';
  return false; // 默认关闭
}

let _enabled = loadEnabled();
let _exploreStartTime = 0;
let _lastScoutTime = 0;

// 缓存的 UI 元素引用
let _statusEl = null;

// ============================================================
// 核心逻辑
// ============================================================

function isExploreRunning() {
  const store = getGameData();
  return store?.ArmyStore?.exploreInProgress || false;
}

function getWaitTime() {
  const store = getGameData();
  return store?.ArmyStore?.waitTime || 60000;
}

function triggerExplore() {
  const store = getGameData();
  if (!store) return false;
  const result = store.ArmyStore.startExplore();
  if (result) _exploreStartTime = Date.now();
  return result;
}

// ============================================================
// 侦察兵自动管理
// ============================================================

/**
 * 确保至少有一个侦察兵在外
 * - 如果已有侦察兵在外 → 无需操作
 * - 如果兵营有侦察兵 → 派出 1 个
 * - 如果兵营没有 → 雇佣一个再派出
 * @param {Object} armyStore - ArmyStore 实例
 * @returns {boolean} 是否成功派出侦察兵
 */
function ensureScoutAway(armyStore) {
  // 已有侦察兵在外 → 无需操作
  if (armyStore.scoutAwayCount > 0) return true;

  const scoutsAtHome = armyStore.scoutCount - armyStore.scoutAwayCount;

  if (scoutsAtHome > 0) {
    // 兵营有侦察兵 → 派出 1 个
    armyStore.updateAway('scout', 1);
    return true;
  }

  // 一个侦察兵都没有 → 尝试雇佣
  armyStore.addArmy('scout');

  // 检查雇佣后是否有侦察兵了
  if (armyStore.scoutCount > armyStore.scoutAwayCount) {
    armyStore.updateAway('scout', 1);
    return true;
  }

  return false;
}

// ============================================================
// UI 注入（仅在 Army→Explore 页面显示运行状态）
// 注：开关按钮已移到全局设置面板
// ============================================================

function injectUI() {
  const container = document.querySelector('div.tab-container.sub-container');
  if (!container || container.querySelector(`.${TOOLBAR_CLASS}`)) return;

  const bar = document.createElement('div');
  bar.className = `${TOOLBAR_CLASS} flex items-center gap-3 px-4 py-2 border-b border-gray-300 dark:border-gray-600`;

  const label = document.createElement('span');
  label.className = 'text-sm text-gray-500 dark:text-gray-400 font-medium';
  label.textContent = '自动探索';

  _statusEl = document.createElement('span');
  _statusEl.className = 'text-sm font-bold text-gray-400';
  _statusEl.textContent = '关闭';

  bar.append(label, _statusEl);
  container.insertBefore(bar, container.firstChild);
}

function updateUI() {
  if (!_statusEl) return;

  if (!_enabled) {
    _statusEl.textContent = '关闭';
    _statusEl.className = 'text-sm font-bold text-gray-400';
    return;
  }

  // 已启用 — 显示运行状态
  if (isExploreRunning()) {
    let statusText = '探索中';
    if (_exploreStartTime > 0) {
      const elapsed = Date.now() - _exploreStartTime;
      const remaining = Math.max(0, Math.ceil((getWaitTime() - elapsed) / 1000));
      statusText += ` ${remaining}s`;
    }
    _statusEl.textContent = statusText;
    _statusEl.className = 'text-sm font-bold text-green-400';
  } else {
    _statusEl.textContent = '运行中';
    _statusEl.className = 'text-sm font-bold text-green-400';
  }
}

// ============================================================
// 公共 API
// ============================================================

export function enable() {
  _enabled = true;
  localStorage.setItem(LS_KEY, 'true');
  console.log(`${LOG_PREFIX} 已启用`);
}

export function disable() {
  _enabled = false;
  localStorage.setItem(LS_KEY, 'false');
  console.log(`${LOG_PREFIX} 已禁用`);
}

export function toggle() {
  if (_enabled) disable();
  else enable();
  return _enabled;
}

export function isEnabled() {
  return _enabled;
}

/**
 * 由 index.js 单循环驱动，每 100ms 执行一次
 */
export function tick() {
  // ── UI 管理 ──
  if (checkPage(PAGES.ARMY, SUBPAGES.EXPLORE)) {
    // 确保工具栏存在（首次进入 / React 重渲染后重建）
    if (!document.querySelector(`.${TOOLBAR_CLASS}`)) {
      injectUI();
    }
    updateUI();
  }

  // ── 自动探索逻辑 ──
  if (!_enabled) return;

  const store = getGameData();
  if (!store?.ArmyStore) return;

  // 探索进行中 → 等待完成
  if (store.ArmyStore.exploreInProgress) return;

  // 有侦察兵在外且资源足够 → 触发探索
  if (store.ArmyStore.checkScout) {
    triggerExplore();
    return;
  }

  // ── 自动侦察兵管理（没有侦察兵在外时自动派出/雇佣） ──
  // 已有侦察兵在外但 checkScout 为 false → 资源不足，不重复打日志
  if (store.ArmyStore.scoutAwayCount > 0) return;

  const now = Date.now();
  if (now - _lastScoutTime < SCOUT_COOLDOWN) return;
  _lastScoutTime = now;

  if (ensureScoutAway(store.ArmyStore)) {
    console.log(`${LOG_PREFIX} 已派出侦察兵`);
    // 下次 tick 会通过 checkScout 触发探索
  } else {
    console.log(`${LOG_PREFIX} 无法派出侦察兵（可能资源不足或未解锁）`);
  }
}
