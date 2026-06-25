/**
 * Satisfaction Tooltip Enhancement — 满意度悬浮窗增强
 *
 * 在游戏自带的满意度悬浮窗中，在每个因子百分比旁显示具体的构成数值。
 * 例如：
 *   - 食物：70% (150/300)  ← 当前食物量 / 满分所需量
 *   - 住房：80% (50/100)   ← 住房容量 / 总人口
 *   - 安全：60% (6/11)     ← 军事力量 / 需求量
 *   - 信仰：90% (4/5)      ← 宗教建筑 / 需求数
 *
 * 通过 MutationObserver 监听 DOM 变化，悬浮窗打开/刷新时自动增强。
 *
 * @module SatisfactionTooltip
 */
import { getState } from '../core/game-data.js';

// ============================================================
// 可调参数
// ============================================================
const CONFIG = {
  debug: false,
};

function log(...args) {
  if (CONFIG.debug) console.log('[SatTooltip]', ...args);
}

// ============================================================
// 状态
// ============================================================

let _observer = null;

/**
 * 获取各满意因子的原始构成数值
 *
 * @returns {Object|null} { food, housing, safety, faith }
 *   每个因子包含 { current, needed } 两个数值
 */
function getFactorDetails() {
  const state = getState();
  if (!state) return null;

  const population = state.totalPopulation ?? 0;

  // ---- 食物 ----
  const foodAmount = state.resources?.FOOD?.amount ?? 0;
  const foodNeeded = Math.max(0, population * 3);

  // ---- 住房（从建筑的 provides.WORKER_POP 累加） ----
  let housingCapacity = 0;
  const buildings = state.buildings ?? {};
  for (const bId of Object.keys(buildings)) {
    const b = buildings[bId];
    if (!b.jobSlots) continue;
    for (const slot of b.jobSlots) {
      if (slot.provides?.WORKER_POP) {
        housingCapacity += slot.provides.WORKER_POP * (b.count ?? 1);
      }
    }
  }

  // ---- 安全（军事力量） ----
  const military = state.totalMilitary ?? 0;
  const militaryNeeded = Math.max(0, population * 0.1 + 1);

  // ---- 信仰（神庙 + 法师塔） ----
  const getBld = (id) => state.buildings?.[id]?.count ?? 0;
  const temples = getBld('FAITH_TEMPLE') + getBld('MAGE_TOWER');
  const templesNeeded = Math.ceil((1 - 0.3) / 0.15); // 需要 5 个寺庙/塔满信仰

  return {
    food: { current: foodAmount, needed: foodNeeded },
    housing: { current: housingCapacity, needed: population },
    safety: { current: military, needed: Math.ceil(militaryNeeded) },
    faith: { current: temples, needed: templesNeeded },
  };
}

/**
 * 格式化数值：整数不显示小数，小数保留 1 位
 */
function fmt(val) {
  if (typeof val !== 'number') return String(val);
  return Number.isInteger(val) ? val.toString() : val.toFixed(1);
}

/**
 * 增强单个工具提示
 *
 * 找到 factor rows 容器，在每行的百分比值后插入 "(当前/需求)" 信息。
 */
function enhanceTooltip(container) {
  // 避免重复增强
  if (container.dataset.satEnhanced) return;
  container.dataset.satEnhanced = 'true';

  const details = getFactorDetails();
  if (!details) return;

  // 找到 factor rows 容器（第一个 class 含 space-y-0.5 的 div）
  const rowsContainer = container.querySelector('[class*="space-y-0.5"]');
  if (!rowsContainer) return;

  const rows = rowsContainer.children;
  if (rows.length < 4) return;

  const factorKeys = ['food', 'housing', 'safety', 'faith'];

  for (let i = 0; i < 4; i++) {
    const row = rows[i];
    const key = factorKeys[i];
    const detail = details[key];
    if (!detail) continue;

    // 值 span：font-mono 表示当前因子百分比
    const valueSpan = row.querySelector('span.font-mono');
    if (!valueSpan) continue;

    // 已注入则跳过
    if (row.dataset.satFactorEnhanced) continue;
    row.dataset.satFactorEnhanced = key;

    // 插入额外信息 span
    const extra = document.createElement('span');
    extra.className = 'text-[10px] text-medieval-text-muted ml-1';
    extra.textContent = `(${fmt(detail.current)}/${fmt(detail.needed)})`;

    valueSpan.parentNode.insertBefore(extra, valueSpan.nextSibling);
  }

  log('悬浮窗已增强');
}

/**
 * 扫描 DOM 查找满意度悬浮窗并增强
 */
function scanAndEnhance() {
  // 查找所有 z-[9999] 的浮动层（tooltip portal 的特征 z-index）
  const floatingLayers = document.querySelectorAll('[class*="z-[9999]"]');

  for (const layer of floatingLayers) {
    if (!(layer instanceof HTMLElement)) continue;

    // 跳过移动端背景遮罩（含有 bg-black/items-center）
    const cls = layer.className || '';
    if (cls.includes('bg-black') || cls.includes('items-center')) continue;

    // 检查是否包含因子结构（space-y-0.5 容器）
    if (!layer.querySelector('[class*="space-y-0.5"]')) continue;

    enhanceTooltip(layer);
  }
}

/**
 * 清除所有已增强的标记（当 tooltip 关闭时需要重置）
 */
function resetEnhancements() {
  const layers = document.querySelectorAll('[class*="z-[9999]"]');
  for (const layer of layers) {
    if (layer instanceof HTMLElement) {
      delete layer.dataset.satEnhanced;
    }
  }
  // 重置行标记
  const rows = document.querySelectorAll('[data-sat-factor-enhanced]');
  for (const row of rows) {
    if (row instanceof HTMLElement) {
      delete row.dataset.satFactorEnhanced;
    }
  }
}

// ============================================================
// 模块契约
// ============================================================

/**
 * 初始化：启动 MutationObserver 监听 DOM 变化
 */
export function init() {
  // 初次扫描（悬浮窗可能已经打开）
  scanAndEnhance();

  log('满意度悬浮窗增强模块已就绪');
}

/**
 * 每帧执行，由 index.js 的 setInterval 主循环驱动
 *
 * 检查并增强工具提示，处理 React 重渲染后的恢复。
 */
export function tick() {
  try {
    // 检查是否有打开的悬浮窗
    const layers = document.querySelectorAll('[class*="z-[9999]"]');
    let hasOpen = false;

    for (const layer of layers) {
      if (!(layer instanceof HTMLElement)) continue;
      const cls = layer.className || '';
      if (cls.includes('bg-black') || cls.includes('items-center')) continue;
      if (!layer.querySelector('[class*="space-y-0.5"]')) continue;

      hasOpen = true;
      if (!layer.dataset.satEnhanced) {
        enhanceTooltip(layer);
      }
    }

    // 所有悬浮窗都关闭了 → 清除增强标记，下次打开重新增强
    if (!hasOpen) {
      resetEnhancements();
    }
  } catch (e) {
    console.error('[SatTooltip] tick error:', e);
  }
}

/**
 * 销毁
 */
export function destroy() {
  if (_observer) {
    _observer.disconnect();
    _observer = null;
  }
  resetEnhancements();
}
