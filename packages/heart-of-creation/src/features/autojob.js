/**
 * Smart AutoJob — 智能工人调度模块
 *
 * 基于满仓时间平衡的贪心分配系统：
 *   - 每次全量重新分配（模拟计算理想分配后一次性写入 store）
 *   - Phase 1: 修复赤字 — 给 timeToEmpty 最短的资源加人，确保正增长
 *   - Phase 2: 平衡满仓时间 — 所有资源正增长时，给 TTF 最长的加人
 *   - 定时执行（setInterval 1 秒间隔）
 *
 * 模块契约：enable / disable / toggle / isEnabled
 * 持久化：通过 plugin-settings 中央配置统一管理
 * 数据访问：通过 core/game-data 领域封装
 */
import {
  getState,
  assignWorker as storeAssignWorker,
  unassignWorker as storeUnassignWorker,
  recalculateProduction as storeRecalculateProduction,
  getBuildingSignature,
} from '../core/game-data.js';

import { getFoodUrgencyWeight, isFoodUrgent } from './food-urgency.js';

// ============================================================
// 可调参数
// ============================================================
const CONFIG = {
  /** 调试日志开关 */
  debug: true,
  /** 不参与调度的资源 ID（人口类等非工人可生产的资源） */
  excludedResources: new Set([
    'WORKER_POP',
    'MILITARY_POP',
  ]),
};

function log(...args) {
  if (CONFIG.debug) console.log('[AutoJob]', ...args);
}

// ============================================================
// 运行记录（localStorage，用于调参与效果评估）
// ============================================================
const RECORDS_KEY = 'autojob_run_history';
const MAX_RECORDS = 200;

function loadRunRecords() {
  try {
    const raw = localStorage.getItem(RECORDS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
}

function saveRunRecords(records) {
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(records));
  } catch (e) {
    console.warn('[AutoJob] 保存运行记录失败:', e);
  }
}

function pushRunRecord(record) {
  const records = loadRunRecords();
  records.push(record);
  if (records.length > MAX_RECORDS) {
    records.splice(0, records.length - MAX_RECORDS);
  }
  saveRunRecords(records);
}

// ============================================================
// 模块状态
// ============================================================
let _enabled = false;
let _intervalId = null;

/** 工位槽边际价值缓存 */
let _slotCache = null;
let _cacheSignature = null;

/** 重入锁，防止 evaluate 执行超过间隔时间导致重叠 */
let _evaluating = false;

// ============================================================
// 工具函数
// ============================================================

/**
 * 获取所有资源 ID（仅已解锁且有上限的）
 * 保留原有实现（直接读 state 避免循环依赖）
 */
function _getResourceIds(state) {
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

// ============================================================
// 边际价值表（Slot Cache）
// ============================================================

/**
 * 构建每个工位槽的边际价值缓存
 *
 * 对每个非锁定的工位槽，通过临时增减工人并调用 tickResources()
 * 来实测每增加 1 个工人对各资源的净产出变化（含产出 - 消耗）。
 *
 * 由于产出/消耗是线性的，该边际值对同槽的第 N 个工人同样适用。
 */
function buildSlotCache(state) {
  const sig = getBuildingSignature(state);
  if (_slotCache && _cacheSignature === sig) return _slotCache;

  const s = getState();
  const cache = [];
  const buildings = s.buildings || {};

  for (const [bId, building] of Object.entries(buildings)) {
    if (!building.jobSlots || building.count <= 0) continue;

    for (let i = 0; i < building.jobSlots.length; i++) {
      const slot = building.jobSlots[i];
      const maxWorkers = slot.maxWorkers * building.count;
      if (maxWorkers <= 0) continue;

      cache.push({
        bId,
        slotIndex: i,
        jobName: slot.jobName ?? '',
        maxWorkers,
        currentWorkers: slot.assignedWorkers ?? 0,
        isLocked: !!slot.isPlayerLocked,
        capacity: maxWorkers - (slot.assignedWorkers ?? 0),
        /** @type {Object<string, number>} 每增加 1 个工人的各资源净产出 */
        marginal: {},
        /** @type {string|null} 主产出资源 ID（marginal 中正值最大的资源） */
        primaryOutput: null,
      });
    }
  }

  // 实测每个槽的边际值
  // 先测有工人的槽（canRemove），再测需要借工人的空槽
  for (const entry of cache) {
    if (entry.isLocked) continue;
    if (entry.currentWorkers > 0 || (entry.currentWorkers === 0 && (s.idleWorkers ?? 0) > 0)) {
      measureMarginal(entry);
    }
  }
  // 第二轮：处理 idle=0 且 currentWorkers=0 的空槽（借工人）
  for (const entry of cache) {
    if (entry.isLocked) continue;
    if (entry.currentWorkers === 0 && Object.keys(entry.marginal).length === 0 && entry.maxWorkers > 0) {
      const donor = cache.find(sl =>
        sl !== entry && !sl.isLocked && sl.currentWorkers > 0
      );
      if (donor) {
        storeUnassignWorker(donor.bId, donor.slotIndex);
        measureMarginal(entry);
        storeAssignWorker(donor.bId, donor.slotIndex);
        storeRecalculateProduction();
      }
      // 极端情况：无空闲工人且所有槽位也无工人时，该空槽 marginal={} / primaryOutput=null，
      // 永不会被 findBestSlot 匹配。后续有空闲工人后(如人口增长)，下一轮评估会重新测量。
    }
  }

  // 确定每个槽的主产出资源
  for (const entry of cache) {
    determinePrimaryOutput(entry);
  }

  _slotCache = cache;
  _cacheSignature = sig;

  // 调试：打印边际价值表
  log('边际价值表:');
  for (const entry of cache) {
    if (entry.isLocked) continue;
    const tag = `${entry.bId}[${entry.slotIndex}]`;
    const workers = `${entry.currentWorkers}/${entry.maxWorkers}`;
    const po = entry.primaryOutput || '无';
    const marginalStr = Object.entries(entry.marginal)
      .map(([r, v]) => `${r}:${v >= 0 ? '+' : ''}${v.toFixed(2)}`)
      .join(', ') || '(空)';
    log(`  ${tag} (${workers}) 主产出:${po}: ${marginalStr}`);
  }

  return cache;
}

/**
 * 确定槽位的主产出资源
 * 取 marginal 中正值最大的资源 ID，若无正值则置 null
 */
function determinePrimaryOutput(entry) {
  let bestResId = null;
  let bestValue = 0;

  for (const [resId, val] of Object.entries(entry.marginal)) {
    if (val > bestValue) {
      bestValue = val;
      bestResId = resId;
    }
  }

  entry.primaryOutput = bestResId;
}

/**
 * 实测单个槽的边际值
 *
 * 方法：直接读取 resources[id].production / consumption 字段
 * 加入/撤走 1 个工人后 recalculateProduction，对比净速率变化
 */
function measureMarginal(entry) {
  const s = getState();
  const idle = s.idleWorkers ?? 0;
  const canAdd = entry.currentWorkers < entry.maxWorkers && idle > 0;
  const canRemove = entry.currentWorkers > 0;

  if (!canAdd && !canRemove) {
    log(`无法测量 ${entry.bId}[${entry.slotIndex}]: idle=${idle}, workers=${entry.currentWorkers}/${entry.maxWorkers}`);
    return;
  }

  // 读取当前各资源的净速率 (production - consumption)
  function readNetRates() {
    const st = getState();
    const rates = {};
    const excluded = CONFIG.excludedResources;
    for (const [id, res] of Object.entries(st.resources || {})) {
      if (!res.isUnlocked) continue;
      if (excluded.has(id)) continue;
      const prod = res.production ?? 0;
      const cons = res.consumption ?? 0;
      const net = prod - cons;
      if (Math.abs(net) > 1e-9) rates[id] = net;
    }
    return rates;
  }

  if (canAdd) {
    const ratesBefore = readNetRates();
    storeAssignWorker(entry.bId, entry.slotIndex);
    storeRecalculateProduction();
    const ratesAfter = readNetRates();
    storeUnassignWorker(entry.bId, entry.slotIndex);
    storeRecalculateProduction();

    entry.marginal = {};
    const allKeys = new Set([...Object.keys(ratesBefore), ...Object.keys(ratesAfter)]);
    for (const id of allKeys) {
      const delta = (ratesAfter[id] ?? 0) - (ratesBefore[id] ?? 0);
      if (Math.abs(delta) > 1e-9) entry.marginal[id] = delta;
    }
  } else if (canRemove) {
    const ratesBefore = readNetRates();
    storeUnassignWorker(entry.bId, entry.slotIndex);
    storeRecalculateProduction();
    const ratesAfter = readNetRates();
    storeAssignWorker(entry.bId, entry.slotIndex);
    storeRecalculateProduction();

    entry.marginal = {};
    const allKeys = new Set([...Object.keys(ratesBefore), ...Object.keys(ratesAfter)]);
    for (const id of allKeys) {
      const delta = (ratesBefore[id] ?? 0) - (ratesAfter[id] ?? 0);
      if (Math.abs(delta) > 1e-9) entry.marginal[id] = delta;
    }
  }
}

// ============================================================
// 速率读取
// ============================================================

/**
 * 读取当前实际净速率（直接从 resources 字段读取，排除非生产性资源）
 */
function readCurrentNetRates() {
  const st = getState();
  const rates = {};
  const excluded = CONFIG.excludedResources;
  for (const [id, res] of Object.entries(st.resources || {})) {
    if (!res.isUnlocked) continue;
    if (excluded.has(id)) continue;
    const net = (res.production ?? 0) - (res.consumption ?? 0);
    if (Math.abs(net) > 1e-9) rates[id] = net;
  }
  return rates;
}

// ============================================================
// 分配算法 — 辅助函数
// ============================================================

/**
 * 获取赤字资源列表（netRate < 0），按 timeToEmpty 升序排列
 * @param {Object} rates - 模拟速率 { [resId]: rate }
 * @param {Object} state - store state
 * @returns {string[]} 资源 ID 列表（最紧急的在前）
 */
function findDeficitResources(rates, state) {
  const excluded = CONFIG.excludedResources;
  const deficits = [];

  for (const [id, res] of Object.entries(state.resources || {})) {
    if (!res.isUnlocked) continue;
    if (excluded.has(id)) continue;
    const cap = state.resourceCaps?.[id] ?? 0;
    if (cap <= 0) continue;

    const rate = rates[id] ?? 0;
    if (rate >= 0 || Math.abs(rate) < 1e-12) continue;

    const amount = res.amount ?? 0;
    const tte = amount / Math.abs(rate);
    deficits.push({ id, tte });
  }

  deficits.sort((a, b) => a.tte - b.tte);
  return deficits.map(d => d.id);
}

/**
 * 稀缺权重：存量越低权重越大
 *
 * 使用指数衰减函数 e^{-5x}，其中 x = current/max。
 * 存量 0% 时权重 1，存量 50% 时权重 ≈ 0.082，存量 100% 时权重 ≈ 0.0067。
 */
function scarcityWeight(ratio) {
  return Math.exp(-5 * ratio);
}

/**
 * 获取稀缺加权 nextTTF 候选列表
 *
 * 对每个未满仓资源，找到其最佳可分配槽位，
 * 计算分配 1 个工人后的预期满仓时间（nextTTF），
 * 乘以稀缺权重，按加权 TTF 降序排列。
 *
 * 核心思路：越稀缺（存量低）的资源加权越大，
 * 即使 raw TTF 较短也会优先获得分配。
 *
 * @param {Object} simulatedRates - 模拟速率 { [resId]: rate }
 * @param {Object} state - store state
 * @param {Array} allocatableSlots - 可分配的槽位列表
 * @param {Object} assignedCounts - 当前模拟分配计数 { key: count }
 * @returns {Array} 按 weightedTTF 降序的候选列表
 */
function getScarcityWeightedCandidates(simulatedRates, state, allocatableSlots, assignedCounts) {
  const excluded = CONFIG.excludedResources;
  const candidates = [];

  for (const [id, res] of Object.entries(state.resources || {})) {
    if (!res.isUnlocked) continue;
    if (excluded.has(id)) continue;
    const cap = state.resourceCaps?.[id] ?? 0;
    if (cap <= 0) continue;

    const remaining = cap - (res.amount ?? 0);
    if (remaining <= 0) continue;

    const slot = findBestSlot(id, allocatableSlots, assignedCounts);
    if (!slot) continue;

    const bestM = slot.marginal[id] ?? 0;
    if (bestM <= 0) continue;

    const currentRate = simulatedRates[id] ?? 0;
    const nextRate = currentRate + bestM;
    const baseTTF = nextRate > 0 ? remaining / nextRate : Infinity;

    // 稀缺权重：存量越低权重越大
    const ratio = cap > 0 ? (res.amount ?? 0) / cap : 0;
    const weight = scarcityWeight(ratio);
    let weightedTTF = baseTTF === Infinity ? Infinity : baseTTF * weight;

    // 食物紧缺权重加成：当食物因子未满时，给予极大的 TTF 乘数
    // 使其在 Phase 2 平衡阶段优先获得工人分配
    if (id === 'FOOD' && isFoodUrgent()) {
      const foodWeight = getFoodUrgencyWeight();
      if (foodWeight > 1) {
        weightedTTF = weightedTTF === Infinity ? Infinity : weightedTTF * foodWeight;
      }
    }

    candidates.push({ resId: id, slot, weightedTTF, baseTTF, nextRate, remaining });
  }

  // 按 weightedTTF 降序排列（Infinity 排最前）
  candidates.sort((a, b) => {
    if (a.weightedTTF === Infinity && b.weightedTTF === Infinity) return 0;
    if (a.weightedTTF === Infinity) return -1;
    if (b.weightedTTF === Infinity) return 1;
    return b.weightedTTF - a.weightedTTF;
  });

  return candidates;
}

/**
 * 为指定资源找到最优工人槽位
 * 选主产出匹配且边际正向最大的空闲槽
 *
 * @param {string} resId - 目标资源 ID
 * @param {Array} allocatableSlots - 可分配的槽位列表
 * @param {Object} assignedCounts - 当前模拟分配计数 { key: count }
 * @returns {Object|null} 最优槽位，无可用时返回 null
 */
function findBestSlot(resId, allocatableSlots, assignedCounts) {
  let bestSlot = null;
  let bestMarginal = -Infinity;

  // Pass 1: 精确匹配 — 找主产出为该资源的槽位
  // 目的是优先使用对该资源产出最高的槽位
  for (const slot of allocatableSlots) {
    if (slot.primaryOutput !== resId) continue;
    const key = `${slot.bId}:${slot.slotIndex}`;
    const assigned = assignedCounts[key] ?? 0;
    if (assigned >= slot.maxWorkers) continue;

    const marginal = slot.marginal[resId] ?? 0;
    if (marginal <= 0) continue;

    if (marginal > bestMarginal) {
      bestMarginal = marginal;
      bestSlot = slot;
    }
  }

  // Pass 2: 降级匹配 — 如果主产出匹配不到（该资源为多产出工位的副产出），
  // 回退到任何对该资源有正边际的槽位
  // 防止当资源出现赤字但无专属工位时的分配死角
  if (!bestSlot) {
    for (const slot of allocatableSlots) {
      const key = `${slot.bId}:${slot.slotIndex}`;
      const assigned = assignedCounts[key] ?? 0;
      if (assigned >= slot.maxWorkers) continue;

      const marginal = slot.marginal[resId] ?? 0;
      if (marginal <= 0) continue;

      if (marginal > bestMarginal) {
        bestMarginal = marginal;
        bestSlot = slot;
      }
    }
  }

  return bestSlot;
}

/**
 * 输出分配后的估算产量（用于对比验证计算结果）
 */
function logProductionEstimates(simulatedRates, state, slotCache, assignedCounts) {
  const excluded = CONFIG.excludedResources;

  for (const [id, res] of Object.entries(state.resources || {})) {
    if (!res.isUnlocked) continue;
    if (excluded.has(id)) continue;
    const cap = state.resourceCaps?.[id] ?? 0;
    if (cap <= 0) continue;

    const rate = simulatedRates[id] ?? 0;
    const amount = res.amount ?? 0;
    const remaining = cap - amount;

    // 状态描述
    let status;
    if (remaining <= 0) {
      status = '满仓';
    } else if (rate > 0) {
      status = `盈余, TTF≈${Math.round(remaining / rate)}t`;
    } else if (rate < 0) {
      status = `消耗, TTE≈${Math.round(amount / Math.abs(rate))}t`;
    } else {
      status = '平衡 (净产出≈0)';
    }

    // 各槽位的分项贡献
    const parts = [];
    for (const slot of slotCache) {
      if (slot.isLocked) continue;
      const key = `${slot.bId}:${slot.slotIndex}`;
      const count = assignedCounts[key] ?? 0;
      const m = slot.marginal[id];
      if (count > 0 && m != null && Math.abs(m) > 1e-9) {
        const contribution = m * count;
        parts.push(`${slot.bId}[${slot.slotIndex}]×${count}:${contribution >= 0 ? '+' : ''}${contribution.toFixed(3)}`);
      }
    }

    const pct = remaining > 0 ? (amount / cap * 100).toFixed(1) : '100.0';
    console.log(`  ${id}: 净产出 ${rate >= 0 ? '+' : ''}${rate.toFixed(4)}/t | ${status} | ${amount.toFixed(1)}/${cap} (${pct}%)`);
    if (parts.length > 0) {
      console.log(`    贡献: ${parts.join(', ')}`);
    }
  }
}

// ============================================================
// 核心评估
// ============================================================

/**
 * 核心评估函数 — 每次触发时调用
 *
 * 流程：
 *   1. 构建 slot cache（含边际测量和主产出推断）
 *   2. 计算基线速率（移除当前工人的边际贡献）
 *   3. 从基线出发，贪心分配所有工人：
 *     Phase 1 — 修赤字：按 TTE 升序，给资源加人
 *     Phase 2 — 平衡 TTF：按 TTF 降序，给资源加人
 *   4. 将理想分配写入 store（计算 delta 后批量执行）
 *   5. 输出估算产量用于验算
 */
function evaluate() {
  if (_evaluating) return;
  _evaluating = true;

  const state = getState();
  console.log('[AutoJob] ═══ 开始评估 ═══');
  console.log(`状态: day=${state.currentDay}, idle=${state.idleWorkers ?? 0}, pop=${state.totalPopulation}`);

  // Step 1: 构建 slot cache
  const slotCache = buildSlotCache(state);
  const allocatableSlots = slotCache.filter(s => !s.isLocked && s.maxWorkers > 0);

  if (allocatableSlots.length === 0) {
    console.log('[AutoJob] 无可分配槽位，跳过');
    _evaluating = false;
    return;
  }

  // Step 2: 计算工人总数和基线速率
  const totalWorkers = slotCache.reduce((sum, s) => sum + s.currentWorkers, 0) + (state.idleWorkers ?? 0);

  if (totalWorkers === 0) {
    console.log('[AutoJob] 无可用工人，跳过');
    _evaluating = false;
    return;
  }

  // 打印当前库存
  console.groupCollapsed('[AutoJob] 当前库存');
  for (const id of _getResourceIds(state)) {
    const r = state.resources[id];
    const cap = state.resourceCaps?.[id] ?? 0;
    const rate = (r.production ?? 0) - (r.consumption ?? 0);
    const pct = cap > 0 ? (r.amount / cap * 100).toFixed(1) : '?';
    const remaining = cap - r.amount;
    let timeStr = '';
    if (remaining > 0 && Math.abs(rate) > 1e-9) {
      timeStr = rate > 0 ? ` TTF=${Math.round(remaining / rate)}t` : ` TTE=${Math.round(r.amount / Math.abs(rate))}t`;
    }
    console.log(`  ${id}: ${r.amount.toFixed(1)} / ${cap} (${pct}%)${timeStr}`);
  }
  console.groupEnd();

  // 基线速率 = 当前速率 - 所有非锁定槽的工人边际贡献
  const currentRates = readCurrentNetRates();
  const baseline = { ...currentRates };
  for (const slot of slotCache) {
    if (slot.isLocked) continue;
    for (const [resId, m] of Object.entries(slot.marginal)) {
      baseline[resId] = (baseline[resId] ?? 0) - m * slot.currentWorkers;
    }
  }

  // 诊断：基线速率 + 可匹配槽位一览
  log('基线速率诊断:');
  for (const [id, res] of Object.entries(state.resources || {})) {
    if (!res.isUnlocked) continue;
    if (CONFIG.excludedResources.has(id)) continue;
    const cap = state.resourceCaps?.[id] ?? 0;
    if (cap <= 0) continue;
    const rate = baseline[id] ?? 0;
    const remaining = cap - (res.amount ?? 0);
    // 找有多少 slot 的主产出是这个资源
    const matchSlots = allocatableSlots.filter(s => s.primaryOutput === id && s.maxWorkers > 0);
    const matchInfo = matchSlots.length > 0
      ? matchSlots.map(s =>
          `${s.bId}[${s.slotIndex}](m=${(s.marginal[id] ?? 0).toFixed(2)},max=${s.maxWorkers})`
        ).join(', ')
      : '无匹配槽';
    const status = remaining <= 0 ? '满仓'
      : rate > 0 ? `TTF=${Math.round(remaining / rate)}t`
      : rate < 0 ? `TTE=${Math.round((res.amount ?? 0) / Math.abs(rate))}t`
      : '速率为0·未满仓·需分配';
    log(`  ${id}: rate=${rate >= 0 ? '+' : ''}${rate.toFixed(4)} | ${status} | ${matchInfo}`);
  }

  // Step 3: 贪心分配
  let simulatedRates = { ...baseline };
  let assignedCounts = {}; // { "bId:slotIndex": count }
  let remainingWorkers = totalWorkers;
  const iterationLog = []; // 分配记录

  while (remainingWorkers > 0) {
    let didAllocate = false;

    // Phase 1: 修复赤字（净产出为负的资源）
    const deficits = findDeficitResources(simulatedRates, state);
    if (deficits.length > 0) {
      for (const resId of deficits) {
        const slot = findBestSlot(resId, allocatableSlots, assignedCounts);
        if (slot) {
          const key = `${slot.bId}:${slot.slotIndex}`;
          assignedCounts[key] = (assignedCounts[key] ?? 0) + 1;
          for (const [r, m] of Object.entries(slot.marginal)) {
            simulatedRates[r] = (simulatedRates[r] ?? 0) + m;
          }
          remainingWorkers--;
          didAllocate = true;
          iterationLog.push(`【赤字】${resId} → ${slot.bId}[${slot.slotIndex}]`);
          break;
        } else {
          // 诊断：赤字资源找不到匹配槽
          const avail = allocatableSlots.filter(s =>
            s.primaryOutput === resId && (assignedCounts[`${s.bId}:${s.slotIndex}`] ?? 0) < s.maxWorkers
          );
          if (avail.length === 0) {
            log(`  ${resId} 赤字但无主产出匹配槽, 跳过`);
          } else {
            const weak = avail.map(s => `  ${s.bId}[${s.slotIndex}] marginal=${(s.marginal[resId] ?? 0).toFixed(4)}`);
            log(`  ${resId} 有匹配槽但 marginal ≤ 0:\n${weak.join('\n')}`);
          }
        }
      }
    }

    if (didAllocate) continue;

    // Phase 2: 稀缺加权 nextTTF
    const candidates = getScarcityWeightedCandidates(simulatedRates, state, allocatableSlots, assignedCounts);
    if (candidates.length > 0) {
      const { resId, slot } = candidates[0];
      const key = `${slot.bId}:${slot.slotIndex}`;
      assignedCounts[key] = (assignedCounts[key] ?? 0) + 1;
      for (const [r, m] of Object.entries(slot.marginal)) {
        simulatedRates[r] = (simulatedRates[r] ?? 0) + m;
      }
      remainingWorkers--;
      didAllocate = true;
      const curRatio = ((state.resources?.[resId]?.amount ?? 0) / (state.resourceCaps?.[resId] ?? 1) * 100).toFixed(1);
      iterationLog.push(`【平衡】${resId}(存量${curRatio}%) → ${slot.bId}[${slot.slotIndex}]`);
    }

    if (!didAllocate) break;
  }

  if (iterationLog.length > 0) {
    log('分配记录:');
    for (const entry of iterationLog) {
      log(`  ${entry}`);
    }
  } else {
    log('无需调整');
  }

  // Step 4: 应用到 store
  // 注意：delta 基于实时状态计算（slotCache 可能因缓存命中而含有过期 currentWorkers）
  let totalAssigns = 0;
  let totalUnassigns = 0;

  for (const slot of slotCache) {
    if (slot.isLocked) continue;
    const key = `${slot.bId}:${slot.slotIndex}`;
    const target = assignedCounts[key] ?? 0;

    // 从实时状态读取当前工人数（不依赖可能过期的缓存）
    const liveState = getState();
    const liveSlot = liveState.buildings?.[slot.bId]?.jobSlots?.[slot.slotIndex];
    const currentWorkers = liveSlot?.assignedWorkers ?? 0;
    const delta = target - currentWorkers;

    if (delta > 0) {
      for (let i = 0; i < delta; i++) {
        storeAssignWorker(slot.bId, slot.slotIndex);
      }
      totalAssigns += delta;
    } else if (delta < 0) {
      for (let i = 0; i < -delta; i++) {
        storeUnassignWorker(slot.bId, slot.slotIndex);
      }
      totalUnassigns += -delta;
    }
  }

  storeRecalculateProduction();

  // Step 5: 输出估算产量
  console.groupCollapsed('[AutoJob] 分配后估算产量');
  logProductionEstimates(simulatedRates, state, slotCache, assignedCounts);
  console.groupEnd();

  // Step 6: 记录运行数据
  const afterState = getState();
  pushRunRecord({
    t: Date.now(),
    d: state.currentDay,
    ib: state.idleWorkers ?? 0,
    ia: afterState.idleWorkers ?? 0,
    p: state.totalPopulation ?? 0,
    w: totalWorkers,
    a: totalAssigns,
    u: totalUnassigns,
    slots: slotCache.filter(e => !e.isLocked).map(e => ({
      b: e.bId, s: e.slotIndex, t: assignedCounts[`${e.bId}:${e.slotIndex}`] ?? 0,
    })),
  });

  console.log(`[AutoJob] 评估完成: +${totalAssigns} / -${totalUnassigns} 工人, idle=${afterState.idleWorkers}`);
  console.log('[AutoJob] ═══ 结束 ═══');
  _evaluating = false;
}

// ============================================================
// 触发机制
// ============================================================

/**
 * 定时触发回调 — 每秒执行一次
 *
 * 在 _evaluating 重入锁保护下调用 evaluate()，
 * 超过 1 秒的执行将被跳过，等待下一周期。
 */
function onTick() {
  if (!_enabled) return;
  if (_evaluating) {
    log('上一轮评估尚未完成，跳过本轮');
    return;
  }
  evaluate();
}

// ============================================================
// 模块契约
// ============================================================

/**
 * 启用智能调度
 * 启动定时器（1秒间隔）→ 立即执行首次评估
 */
export function enable() {
  if (_enabled) return;
  _enabled = true;
  _intervalId = setInterval(onTick, 1000);
  console.log('[AutoJob] 智能调度已启用（定时1秒），执行首次评估');
  evaluate();
}

/**
 * 禁用智能调度
 * 停止定时器 + 清理缓存
 */
export function disable() {
  if (!_enabled) return;
  _enabled = false;
  if (_intervalId !== null) {
    clearInterval(_intervalId);
    _intervalId = null;
  }
  _slotCache = null;
  _cacheSignature = null;
  console.log('[AutoJob] 智能调度已禁用');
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

/**
 * 读取所有运行记录
 */
export function getRunRecords() {
  return loadRunRecords();
}

/**
 * 清空所有运行记录
 */
export function clearRunRecords() {
  saveRunRecords([]);
}
