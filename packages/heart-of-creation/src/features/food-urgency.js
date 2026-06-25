/**
 * Food Urgency — 食物紧缺度权重模块
 *
 * 当食物因子（food factor）未满时，为食物资源分配极大的权重加成，
 * 确保自动调度系统优先保障食物生产。
 *
 * 独立模块，参数集中管理，方便运行时调整。
 *
 * @module FoodUrgency
 */
import { getState } from '../core/game-data.js';

// ============================================================
// 可调参数
// ============================================================
const CONFIG = {
  /** 调试日志 */
  debug: true,

  /** 满因子阈值（0~1，1 表示 food factor = 1.0 才算满） */
  fullFactorThreshold: 1.0,

  /**
   * 食物紧缺时的权重倍数。
   * 在 Phase 2 平衡阶段，食物的 weightedTTF 会乘以该倍数，
   * 使其更可能被优先分配工人。
   */
  urgencyMultiplier: 10,
};

function log(...args) {
  if (CONFIG.debug) console.log('[FoodUrgency]', ...args);
}

/**
 * 计算当前食物因子（food factor）
 *
 * 完全复刻游戏逻辑：
 *   food factor = min(1, FOOD_amount / max(totalPopulation, 1) × 3)
 *
 * @returns {number} 因子值 0~1
 */
export function getFoodFactor() {
  const state = getState();
  if (!state) return 0;

  const foodAmount = state.resources?.FOOD?.amount ?? 0;
  const population = state.totalPopulation ?? 0;

  if (population <= 0) return 1;
  return Math.min(1, foodAmount / (population * 3));
}

/**
 * 获取当前食物紧缺权重乘数
 *
 * 当 food factor < fullFactorThreshold 时返回 urgencyMultiplier，
 * 否则返回 1（无加成）。
 *
 * @returns {number}
 */
export function getFoodUrgencyWeight() {
  const factor = getFoodFactor();

  if (factor < CONFIG.fullFactorThreshold) {
    if (CONFIG.debug) {
      const state = getState();
      const foodAmount = state?.resources?.FOOD?.amount ?? 0;
      const pop = state?.totalPopulation ?? 0;
      log(
        `食物紧缺！factor=${(factor * 100).toFixed(1)}%, ` +
        `food=${foodAmount.toFixed(0)}, pop=${pop}, ` +
        `needed=${pop * 3}, multiplier=${CONFIG.urgencyMultiplier}`,
      );
    }
    return CONFIG.urgencyMultiplier;
  }

  return 1;
}

/**
 * 食物因子满分所需食物量
 * @returns {number}
 */
export function getFoodNeeded() {
  const state = getState();
  if (!state) return 0;
  return Math.max(0, (state.totalPopulation ?? 0) * 3);
}

/**
 * 当前食物存量
 * @returns {number}
 */
export function getFoodAmount() {
  const state = getState();
  return state?.resources?.FOOD?.amount ?? 0;
}

/**
 * 食物是否紧缺（factor < 阈值）
 * @returns {boolean}
 */
export function isFoodUrgent() {
  return getFoodFactor() < CONFIG.fullFactorThreshold;
}

/**
 * 运行时更新配置
 * @param {Partial<typeof CONFIG>} partial
 */
export function updateConfig(partial) {
  Object.assign(CONFIG, partial);
  if (CONFIG.debug) log('配置已更新', CONFIG);
}
