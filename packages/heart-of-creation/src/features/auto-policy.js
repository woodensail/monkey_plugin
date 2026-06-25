/**
 * Auto Policy — 自动政策调研模块
 *
 * 每日自动检测政策研究冷却是否结束，若是则自动调用
 * game.researchPolicy() 开始调研新政策（游戏随机选卡）。
 *
 * 仅负责"研究"环节，不涉及政策装备管理。
 *
 * @module AutoPolicy
 */
import { getState, subscribe, getCurrentDay } from '../core/game-data.js';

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
 * 检查并自动开始政策调研
 *
 * 流程：
 *   1. 调用 game.canResearchPolicy() 检查冷却、卡片可用性
 *   2. 若可调研，调用 game.researchPolicy()（自动随机选卡）
 *
 * @returns {boolean} 是否成功开始了一项调研
 */
function tryStartResearch() {
  if (_executing) return false;
  _executing = true;

  try {
    const state = getState();
    if (!state) return false;

    const canResult = state.canResearchPolicy?.() ?? {};
    if (!canResult.ok) {
      if (canResult.reason) {
        console.log(`[AutoPolicy] 无法调研: ${canResult.reason}`);
      }
      return false;
    }

    const result = state.researchPolicy?.();
    if (result) {
      console.log('[AutoPolicy] 成功开始调研新政策');
      return true;
    }

    return false;
  } catch (e) {
    console.error('[AutoPolicy] 调研异常:', e);
    return false;
  } finally {
    _executing = false;
  }
}

// ============================================================
// 触发机制
// ============================================================

/**
 * store.subscribe 回调 — 监听所有状态变更
 *
 * 只在游戏日变更时触发。
 */
function onStateChange(newState) {
  if (!_enabled) return;

  const day = newState.currentDay;
  if (day !== _lastDay) {
    _lastDay = day;
    tryStartResearch();
  }
}

// ============================================================
// 模块契约
// ============================================================

/**
 * 启用自动政策调研
 */
export function enable() {
  if (_enabled) return;
  _enabled = true;
  _lastDay = getCurrentDay();
  _unsub = subscribe(onStateChange);
  console.log('[AutoPolicy] 已启用');
}

/**
 * 禁用自动政策调研
 */
export function disable() {
  if (!_enabled) return;
  _enabled = false;
  if (_unsub) {
    _unsub();
    _unsub = null;
  }
  console.log('[AutoPolicy] 已禁用');
}

/**
 * 切换启用/禁用
 * @returns {boolean} 切换后的状态
 */
export function toggle() {
  if (_enabled) disable();
  else enable();
  return _enabled;
}

/**
 * 当前是否启用
 * @returns {boolean}
 */
export function isEnabled() {
  return _enabled;
}
