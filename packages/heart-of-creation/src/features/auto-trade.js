/**
 * Auto Trade — 自动接受贸易模块
 *
 * 每日自动扫描所有势力，自动接受处于 pending 状态的贸易申请。
 * 贸易不消耗金币，而是以 30 天生产 buff/debuff 形式生效。
 *
 * @module AutoTrade
 */
import { getState, subscribe, getCurrentDay } from '../core/game-data.js';

// ============================================================
// 可调参数
// ============================================================
const CONFIG = {
  debug: false,
};

function log(...args) {
  if (CONFIG.debug) console.log('[AutoTrade]', ...args);
}

// ============================================================
// 模块状态
// ============================================================
let _enabled = false;
let _unsub = null;
let _lastDay = -1;
let _executing = false;

// ============================================================
// 核心逻辑
// ============================================================

/**
 * 扫描所有势力，自动接受 pending 状态的贸易申请
 *
 * 调用 state.acceptIncomingTrade(factionId)，
 * 内部会检查 incomingTrade.status === "pending" 且未过期。
 *
 * @returns {boolean} 是否至少成功接受了一项贸易
 */
function tryAcceptAllTrades() {
  if (_executing) return false;
  _executing = true;

  try {
    const state = getState();
    if (!state) return false;

    const factions = state.factionRelations ?? {};
    let successCount = 0;
    let failCount = 0;

    for (const [factionId, faction] of Object.entries(factions)) {
      if (!faction.discovered) continue;
      if (!faction.incomingTrade) continue;
      if (faction.incomingTrade.status !== 'pending') continue;

      const result = state.acceptIncomingTrade?.(factionId);
      if (result) {
        successCount++;
      } else {
        failCount++;
      }
    }

    if (successCount > 0) {
      console.log(`[AutoTrade] 接受了 ${successCount} 个贸易申请`);
    }
    if (failCount > 0) {
      log(`${failCount} 个贸易接受失败（可能已过期）`);
    }

    return successCount > 0;
  } catch (e) {
    console.error('[AutoTrade] 接受贸易异常:', e);
    return false;
  } finally {
    _executing = false;
  }
}

// ============================================================
// 触发机制
// ============================================================

function onStateChange(newState) {
  if (!_enabled) return;

  const day = newState.currentDay;
  if (day !== _lastDay) {
    _lastDay = day;
    tryAcceptAllTrades();
  }
}

// ============================================================
// 模块契约
// ============================================================

export function enable() {
  if (_enabled) return;
  _enabled = true;
  _lastDay = getCurrentDay();
  _unsub = subscribe(onStateChange);
  log('已启用');
}

export function disable() {
  if (!_enabled) return;
  _enabled = false;
  if (_unsub) {
    _unsub();
    _unsub = null;
  }
  log('已禁用');
}

export function toggle() {
  if (_enabled) disable();
  else enable();
  return _enabled;
}

export function isEnabled() {
  return _enabled;
}
