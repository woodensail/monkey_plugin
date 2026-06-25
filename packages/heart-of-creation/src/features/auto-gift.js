/**
 * Auto Gift — 自动赠送礼物模块
 *
 * 每日自动检测所有已发现势力，当满足条件时自动执行赠送礼物（SEND_GIFT）。
 * 条件：势力已发现、外交状态可赠送、冷却已过、金币 ≥ 保留基数 + 消耗、关系未满。
 *
 * @module AutoGift
 */
import { getState, subscribe, getCurrentDay } from '../core/game-data.js';

// ============================================================
// 可调参数
// ============================================================
const CONFIG = {
  /** 金币保留基数 — 低于此金额时停止一切送礼行为 */
  goldReserve: 200,

  /** 调试日志 */
  debug: false,
};

function log(...args) {
  if (CONFIG.debug) console.log('[AutoGift]', ...args);
}

const ACTION = 'SEND_GIFT';
const GIFT_COST = 50;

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
 * 获取当前所有可赠送礼物的势力 ID 列表
 *
 * 前置条件：
 *   1. 势力已发现
 *   2. 外交状态为 cold/neutral/friendly/warm（排除 hostile/war/alliance）
 *   3. 冷却已过（actionCooldowns.SEND_GIFT <= 0）
 *   4. 关系未达上限（避免浪费金币）
 *   5. 有充足金币（总额 >= 保留基数 + 单次消耗）
 */
function getGiftableFactions(state) {
  const gifts = [];
  const factions = state.factionRelations ?? {};
  const gold = state.resources?.GOLD?.amount ?? 0;
  const minGold = CONFIG.goldReserve + GIFT_COST;

  // 不够一次的钱，直接跳过
  if (gold < minGold) return gifts;

  for (const [factionId, faction] of Object.entries(factions)) {
    if (!faction.discovered) continue;
    if (!['cold', 'neutral', 'friendly', 'warm'].includes(faction.status ?? '')) continue;
    if ((faction.actionCooldowns?.[ACTION] ?? 0) > 0) continue;
    if ((faction.relation ?? 0) >= 100) continue;

    gifts.push(factionId);
  }

  return gifts;
}

/**
 * 遍历可赠送列表，逐一执行赠送
 *
 * 每次调用 diplomaticAction 内部会重新检查 canAfford，
 * 所以即使列表中有多个势力，金币不够时会自动失败，不会超额消费。
 */
function tryGiftAll() {
  if (_executing) return;
  _executing = true;

  try {
    const state = getState();
    if (!state) return;

    const targets = getGiftableFactions(state);
    if (targets.length === 0) {
      log('无可赠送势力');
      return;
    }

    let successCount = 0;
    let failCount = 0;
    let totalSpent = 0;

    for (const factionId of targets) {
      const result = state.diplomaticAction?.(factionId, ACTION);
      if (result) {
        successCount++;
        totalSpent += GIFT_COST;
      } else {
        failCount++;
      }
    }

    if (successCount > 0) {
      console.log(`[AutoGift] 赠送完成: ${successCount} 成功, 花费 ${totalSpent} 金币`);
    }
    if (failCount > 0) {
      log(`${failCount} 个势力赠送失败（金币不足/已达上限）`);
    }
  } catch (e) {
    console.error('[AutoGift] 赠送异常:', e);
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
 * 只在游戏日变更时触发赠送逻辑，避免高频调用。
 */
function onStateChange(newState) {
  if (!_enabled) return;

  const day = newState.currentDay;
  if (day !== _lastDay) {
    _lastDay = day;
    tryGiftAll();
  }
}

// ============================================================
// 模块契约
// ============================================================

/**
 * 启用自动送礼
 * 挂载 subscribe 监听，记录当前日
 */
export function enable() {
  if (_enabled) return;
  _enabled = true;
  _lastDay = getCurrentDay();
  _unsub = subscribe(onStateChange);
  log('已启用');
}

/**
 * 禁用自动送礼
 * 取消 subscribe 监听
 */
export function disable() {
  if (!_enabled) return;
  _enabled = false;
  if (_unsub) {
    _unsub();
    _unsub = null;
  }
  log('已禁用');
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
