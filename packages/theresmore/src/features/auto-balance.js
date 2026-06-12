/**
 * 自动平衡工人（Auto Balance Workers）
 *
 * 与 heart-of-creation 同构的贪心分配算法：
 *   1. 读取各资源当前净速率 (DOM speed)，计算基线 = 当前速率 - 所有工人边际贡献
 *   2. Phase 1（修复赤字）: simRate < 0 且未满仓 → 按 TTE 升序加人，逐个击破
 *   3. Phase 2（平衡满仓）: 全部 simRate >= 0 后，未满仓资源按 TTF 降序加人
 *   4. 从基线出发模拟分配，每次 tick 独立全量重算
 *
 * 通过 PopulationStore.updatePopulation 触发游戏重算
 */
import { getGameData } from '../core/game-data.js';
import { getResource } from '../core/resource-reader.js';

const BALANCE_INTERVAL = 1000;
const LOG_PREFIX = '[AutoBalance]';

const EXCLUDED_RESOURCES = new Set(['research', 'faith', 'mana', 'luck', 'fame']);

/**
 * 人口类型基础产值表
 *
 * 直接从游戏源代码（main.js Be 数组）提取。
 * 值与游戏引擎一致：
 *   total = base_value × pop_count，然后逐条应用 modifier：
 *     perc → total += total × value/100（复利式）
 *     flat → total += value
 *   边际 = base_value × Π(1 + perc/100) + Σ(flat)
 */
const POP_TYPE_BASES = [
  { id: "farmer", gen: [{ type: "resource", id: "food", value: 1.6 }] },
  { id: "fisher", gen: [{ type: "resource", id: "food", value: 3.4 }] },
  { id: "lumberjack", gen: [{ type: "resource", id: "wood", value: 0.7 }] },
  { id: "quarryman", gen: [{ type: "resource", id: "stone", value: 0.6 }] },
  { id: "miner", gen: [{ type: "resource", id: "copper", value: 0.5 }, { type: "resource", id: "iron", value: 0.3 }] },
  { id: "artisan", gen: [{ type: "resource", id: "gold", value: 0.5 }, { type: "resource", id: "tools", value: 0.3 }] },
  { id: "merchant", gen: [{ type: "resource", id: "gold", value: 3 }] },
  { id: "trader", gen: [{ type: "resource", id: "gold", value: 6 }] },
  { id: "breeder", gen: [{ type: "resource", id: "cow", value: 0.2 }, { type: "resource", id: "horse", value: 0.1 }] },
  { id: "carpenter", gen: [{ type: "resource", id: "building_material", value: 0.3 }, { type: "resource", id: "wood", value: -3 }, { type: "resource", id: "stone", value: -1.5 }, { type: "resource", id: "tools", value: -0.5 }] },
  { id: "steelworker", gen: [{ type: "resource", id: "steel", value: 0.4 }, { type: "resource", id: "copper", value: -1 }, { type: "resource", id: "iron", value: -0.5 }] },
  { id: "professor", gen: [{ type: "resource", id: "crystal", value: 0.06 }] },  // research excluded
  { id: "supplier", gen: [{ type: "resource", id: "supplies", value: 0.4 }, { type: "resource", id: "food", value: -2 }, { type: "resource", id: "cow", value: -0.2 }] },
  { id: "alchemist", gen: [{ type: "resource", id: "saltpetre", value: 0.7 }] },
  { id: "natro_refiner", gen: [{ type: "resource", id: "natronite", value: 1 }, { type: "resource", id: "saltpetre", value: -0.5 }] },  // mana excluded
  { id: "harvester", gen: [{ type: "resource", id: "copper", value: 1 }, { type: "resource", id: "iron", value: 1 }] },  // mana excluded
];

const LS_KEY = 'theresmore-plugin:auto-balance';

/** 从 localStorage 恢复状态，无记录则默认开启 */
function loadEnabled() {
  const saved = localStorage.getItem(LS_KEY);
  if (saved !== null) return saved === 'true';
  return true; // 默认开启
}

let _enabled = loadEnabled();
let _lastBalanceTime = 0;

// ============================================================
// 策略模式
// ============================================================

const STRATEGY_SCARCITY = 'scarcity';  // 方案 A：稀缺加权 nextTTF
const STRATEGY_UTILITY = 'utility';    // 方案 B：效用最大化
const LS_KEY_STRATEGY = 'theresmore-plugin:auto-balance-strategy';

const STRATEGY_LABELS = {
  [STRATEGY_SCARCITY]: '稀缺加权 nextTTF',
  [STRATEGY_UTILITY]: '效用最大化',
};

/** 从 localStorage 恢复策略模式 */
function loadStrategy() {
  const saved = localStorage.getItem(LS_KEY_STRATEGY);
  if (saved === STRATEGY_SCARCITY || saved === STRATEGY_UTILITY) return saved;
  return STRATEGY_SCARCITY; // 默认
}

let _strategy = loadStrategy();

// ============================================================
// 人口产出计算
// ============================================================

/**
 * 精确计算每种人口类型的边际产出
 *
 * 直接沿用游戏引擎公式：
 *   total = base_value × pop_count
 *   for each modifier:
 *     perc → total += total × value/100（复利）
 *     flat → total += value
 *   marginal = total / pop_count
 *
 * modifier 值直接从 store.run.modifiers 读取（游戏已按建筑类型累加）
 *
 * @returns {Object<string, Object<string, number>>}
 *   { populationType: { resourceId: marginalValue } }
 */
function computeMarginalProduction() {
  const store = getGameData();
  if (!store || !store.run) return {};

  const runModifiers = store.run.modifiers;
  const idxsModifiers = store.idxs?.modifiers || {};
  const marginal = {};

  for (const popDef of POP_TYPE_BASES) {
    if (!popDef.gen) continue;

    const modIdx = idxsModifiers[popDef.id];
    const modEntry = modIdx !== undefined && runModifiers ? runModifiers[modIdx] : null;
    const allMods = modEntry ? modEntry.mods : [];

    const marginalForPop = {};
    for (const genItem of popDef.gen) {
      if (genItem.type !== 'resource') continue;
      if (EXCLUDED_RESOURCES.has(genItem.id)) continue;

      const baseValue = genItem.value; // 可能正（产出）也可能负（消耗）

      // 筛选该资源对应的 modifier
      const relevantMods = allMods.filter((m) => m.id === genItem.id);

      // 游戏公式：base × Π(1 + perc/100) + Σ(flat)
      let compound = 1;
      let flatTotal = 0;
      for (const mod of relevantMods) {
        if (mod.perc) {
          compound *= 1 + mod.value / 100;
        } else {
          flatTotal += mod.value;
        }
      }

      marginalForPop[genItem.id] = baseValue * compound + flatTotal;
    }

    if (Object.keys(marginalForPop).length > 0) {
      marginal[popDef.id] = marginalForPop;
    }
  }

  return marginal;
}

// ============================================================
// 人口分配
// ============================================================

/**
 * 读取当前人口分配状态
 */
function getPopulationState() {
  const store = getGameData();
  if (!store || !store.run) return null;

  const population = store.run.population;
  const caps = store.run.caps;

  const pop = Array.from(population || []).map(p => {
    const capEntry = caps?.find?.(c => c.id === p.id);
    return {
      id: p.id,
      value: p.value,
      cap: capEntry ? capEntry.value : Infinity,
    };
  });

  const unemployed = pop.find(p => p.id === 'unemployed');
  const workers = pop.filter(p => p.id !== 'unemployed');

  return { unemployed, workers };
}

/**
 * 贪心分配算法
 *
 * 每次 tick 从零出发全量重算：
 *   1. 计算基线速率 = 当前净速率 - 所有工人的边际贡献（回到零工人状态）
 *   2. Phase 1: 修复赤字 — simRate < 0 且未满仓的资源，按 TTE 升序逐个加人
 *   3. Phase 2: 平衡满仓 — 全部 simRate >= 0 后，按 nextTTF 降序分配
 *
 * Phase 1 确保没有资源在倒退（食物大负数会被优先修复），
 * Phase 2 比较"假设再分配一人后的预期满仓时间"（nextTTF），
 * 让所有资源尽量同时满仓。nextTTF = remaining / (currentSimRate + bestMarginal)。
 *
 * @param {Object} marginal - 边际产出 { popType: { resId: value } }
 * @param {Object} popState - 人口状态
 * @returns {Object<string, number>} 理想分配 { popType: targetCount }
 */
function greedyAllocate(marginal, popState) {
  const { unemployed, workers } = popState;
  const totalWorkers = workers.reduce((sum, w) => sum + w.value, 0) + (unemployed?.value || 0);
  if (totalWorkers === 0) return {};

  // 收集所有可生产资源及其当前状态
  const allResourceIds = new Set();
  for (const w of workers) {
    if (marginal[w.id]) {
      for (const resId of Object.keys(marginal[w.id])) allResourceIds.add(resId);
    }
  }

  const resourceState = {};
  const currentRates = {};
  for (const resId of allResourceIds) {
    if (EXCLUDED_RESOURCES.has(resId)) continue;
    const res = getResource(resId);
    if (res) {
      currentRates[resId] = res.speed;
      resourceState[resId] = { current: res.current, max: res.max };
    }
  }

  // 基线速率 = 当前净速率 - 所有工人边际贡献（回到零工人）
  const baseline = {};
  for (const resId of Object.keys(currentRates)) {
    baseline[resId] = currentRates[resId] ?? 0;
  }
  for (const w of workers) {
    if (!marginal[w.id] || w.value <= 0) continue;
    for (const [resId, m] of Object.entries(marginal[w.id])) {
      baseline[resId] = (baseline[resId] ?? 0) - m * w.value;
    }
  }

  // 模拟：从基线出发，每分配一个工人更新 simRates
  const simRates = { ...baseline };
  const allocation = {};
  for (const w of workers) allocation[w.id] = 0;
  let remainingWorkers = totalWorkers;

  function assignOne(popType) {
    allocation[popType]++;
    remainingWorkers--;
    if (marginal[popType]) {
      for (const [resId, m] of Object.entries(marginal[popType])) {
        simRates[resId] = (simRates[resId] ?? 0) + m;
      }
    }
  }

  // ---- Phase 1 helpers: 赤字资源 (simRate < 0) ----

  function getDeficits() {
    const result = [];
    for (const [resId, rate] of Object.entries(simRates)) {
      if (rate >= 0) continue;
      const state = resourceState[resId];
      // 满仓 → 跳过；无上限 → 跳过（对齐 heart-of-creation）
      if (!state || state.current >= state.max) continue;
      if (state.max === Infinity) continue;
      result.push({ resId, tte: state.current / Math.abs(rate) });
    }
    result.sort((a, b) => a.tte - b.tte);
    return result;
  }

  function findBestFor(resId) {
    let bestType = null;
    let bestMarginal = 0;
    for (const w of workers) {
      if (!marginal[w.id]) continue;
      const m = marginal[w.id][resId];
      if (!m || m <= 0) continue;
      if (allocation[w.id] >= w.cap) continue;
      if (m > bestMarginal) {
        bestMarginal = m;
        bestType = w.id;
      }
    }
    return bestType;
  }

  // ---- Phase 2 helpers: nextTTF with scarcity weight（方案 A） ----

  /**
   * 稀缺权重：存量越低权重越大
   *
   * 使用指数衰减函数 e^{-5x}，其中 x = current/max。
   * 与效用最大化策略的 MU 函数相同，但这里是作为 nextTTF 的权重系数。
   * 存量 0% 时权重 1，存量 50% 时权重 ≈ 0.082，存量 100% 时权重 ≈ 0.0067。
   */
  function scarcityWeight(ratio) {
    return Math.exp(-5 * ratio);
  }

  function getWeightedNextTTFList() {
    const result = [];
    for (const [resId, state] of Object.entries(resourceState)) {
      if (EXCLUDED_RESOURCES.has(resId)) continue;
      const remaining = state.max - state.current;
      if (remaining <= 0) continue; // 满仓
      if (state.max === Infinity) continue; // 无上限
      const bestType = findBestFor(resId);
      if (!bestType) continue;
      const bestM = marginal[bestType]?.[resId];
      if (!bestM || bestM <= 0) continue;
      const currentRate = simRates[resId] ?? 0;
      const nextRate = currentRate + bestM;
      const baseTTF = nextRate > 0 ? remaining / nextRate : Infinity;

      // 应用稀缺权重：存量越低，effective nextTTF 越大
      const ratio = state.max > 0 ? state.current / state.max : 0;
      const weight = scarcityWeight(ratio);
      const weightedTTF = baseTTF === Infinity ? Infinity : baseTTF * weight;

      result.push({ resId, nextTTF: weightedTTF, popType: bestType });
    }
    result.sort((a, b) => {
      if (a.nextTTF === Infinity && b.nextTTF === Infinity) return 0;
      if (a.nextTTF === Infinity) return -1;
      if (b.nextTTF === Infinity) return 1;
      return b.nextTTF - a.nextTTF;
    });
    return result;
  }

  // ---- Phase 2 helpers: utility maximization（方案 B） ----

  function getUtilityList() {
    const result = [];
    const details = []; // 日志用
    for (const w of workers) {
      if (!marginal[w.id]) continue;
      if (allocation[w.id] >= w.cap) continue;

      let totalGain = 0;
      let hasValidResource = false;
      const breakdown = [];
      for (const [resId, m] of Object.entries(marginal[w.id])) {
        if (EXCLUDED_RESOURCES.has(resId)) continue;
        const state = resourceState[resId];
        if (!state || state.max === Infinity || state.max <= 0) continue;
        hasValidResource = true;
        const ratio = Math.min(state.current / state.max, 1);
        const mu = Math.exp(-5 * ratio); // MU(x) = e^{-5x}
        const contrib = m * mu;
        totalGain += contrib;
        breakdown.push(`${resId}(cur=${state.current.toFixed(1)}/max=${state.max}, ratio=${(ratio*100).toFixed(1)}%, m=${m.toFixed(2)}, MU=${mu.toFixed(3)}, contrib=${contrib.toFixed(4)})`);
      }

      if (hasValidResource && totalGain > 0) {
        result.push({ popType: w.id, gain: totalGain });
        details.push(`  ${w.id} (当前${w.value}人/bound:${allocation[w.id]}/cap:${w.cap}): gain=${totalGain.toFixed(4)}\n    ${breakdown.join('\n    ')}`);
      }
    }

    result.sort((a, b) => b.gain - a.gain);
    console.log(`${LOG_PREFIX} [Utility] 本轮效用计算:`);
    for (const d of details) console.log(d);
    if (result.length > 0) {
      console.log(`${LOG_PREFIX} [Utility] 选中: ${result[0].popType} (gain=${result[0].gain.toFixed(4)})`);
    } else {
      console.log(`${LOG_PREFIX} [Utility] 无可用分配`);
    }
    return result;
  }

  // ==========================================================
  // 贪心循环
  // ==========================================================
  let maxIterations = (totalWorkers + 10) * 2;
  while (remainingWorkers > 0 && maxIterations-- > 0) {
    let didAllocate = false;

    // Phase 1: 修复赤字 — 逐个击破
    const deficits = getDeficits();
    if (deficits.length > 0) {
      for (const { resId } of deficits) {
        const rate = simRates[resId] ?? 0;
        if (rate >= 0) continue; // 已在前几轮被修好
        const popType = findBestFor(resId);
        if (!popType) continue;
        assignOne(popType);
        didAllocate = true;
        break;
      }
    }

    if (didAllocate) continue;

    // Phase 2: 按当前策略模式分配
    const phase2List = _strategy === STRATEGY_UTILITY ? getUtilityList() : getWeightedNextTTFList();
    if (phase2List.length > 0) {
      const { popType } = phase2List[0];
      assignOne(popType);
      didAllocate = true;
    }

    if (!didAllocate) break;
  }

  const da = Object.fromEntries(Object.entries(allocation).filter(([, v]) => v > 0));
  console.log(`${LOG_PREFIX} 分配: ${JSON.stringify(da)}`);
  return allocation;
}

// ============================================================
// 应用分配
// ============================================================

/**
 * 将理想分配写入游戏
 *
 * 通过 PopulationStore.updatePopulation（MobX action 包装）逐个设置人口
 * MobX action 确保每次修改都正确触发响应式更新和生产重算
 */
function applyAllocation(popState, allocation) {
  const store = getGameData();
  if (!store?.run) return { changes: 0, actual: {} };

  const popStore = store.PopulationStore;
  if (!popStore?.updatePopulation) return { changes: 0, actual: {} };

  // 快照应用前状态
  const before = {};
  for (const w of popState.workers) before[w.id] = w.value;

  // 按 delta 排序：先减后增，避免游戏总容量截断（_getPopulationCap("unemployed") 检查）
  const entries = Object.entries(allocation)
    .map(([popType, target]) => [popType, target, target - (before[popType] || 0)])
    .filter(([, , delta]) => delta !== 0)
    .sort((a, b) => a[2] - b[2]); // delta 升序（负数代表减少，排前面）

  for (const [popType, targetCount] of entries) {
    const oldValue = before[popType] || 0;
    popStore.updatePopulation(popType, targetCount, targetCount - oldValue);
  }

  // 读取实际生效后的状态（游戏可能截断）
  const actual = {};
  const newPopState = getPopulationState();
  if (newPopState) {
    for (const w of newPopState.workers) actual[w.id] = w.value;
  }

  return { actual };
}

// ============================================================
// 公共 API
// ============================================================

/** 执行一次平衡评估 */
export function evaluate() {
  const marginal = computeMarginalProduction();
  const popState = getPopulationState();
  if (!popState) return;

  // 快照当前分配用于日志对比
  const before = {};
  for (const w of popState.workers) before[w.id] = w.value;

  const allocation = greedyAllocate(marginal, popState);
  if (Object.keys(allocation).length === 0) return;

  const { actual } = applyAllocation(popState, allocation);

  // 日志：记录实际发生的变动（目标 vs 游戏实际接受的结果）
  const changed = Object.entries(actual)
    .filter(([k, v]) => v !== (before[k] || 0))
    .map(([k, v]) => `${k}: ${before[k] || 0}→${v}`);
  if (changed.length > 0) {
    console.log(`${LOG_PREFIX} 调整: ${changed.join(', ')}`);
  }
}

/** 启用自动平衡 */
export function enable() {
  _enabled = true;
  localStorage.setItem(LS_KEY, 'true');
  console.log(`${LOG_PREFIX} 已启用`);
}

/** 禁用自动平衡 */
export function disable() {
  _enabled = false;
  localStorage.setItem(LS_KEY, 'false');
  console.log(`${LOG_PREFIX} 已禁用`);
}

/** 切换启用/禁用 */
export function toggle() {
  if (_enabled) disable();
  else enable();
  return _enabled;
}

/** 当前是否启用 */
export function isEnabled() {
  return _enabled;
}

/**
 * 由 index.js 单循环驱动，内部节流每 BALANCE_INTERVAL ms 执行一次
 */
export function tick() {
  if (!_enabled) return;
  const now = Date.now();
  if (now - _lastBalanceTime < BALANCE_INTERVAL) return;
  _lastBalanceTime = now;

  try {
    evaluate();
  } catch (e) {
    console.error(`${LOG_PREFIX} 评估出错:`, e);
  }
}

// ============================================================
// 策略控制 API
// ============================================================

/** 切换策略模式（轮流切换） */
export function cycleStrategy() {
  if (_strategy === STRATEGY_SCARCITY) _strategy = STRATEGY_UTILITY;
  else _strategy = STRATEGY_SCARCITY;
  localStorage.setItem(LS_KEY_STRATEGY, _strategy);
  console.log(`${LOG_PREFIX} 策略切换为: ${STRATEGY_LABELS[_strategy]}`);
  return _strategy;
}

/** 获取当前策略模式 ID */
export function getStrategy() {
  return _strategy;
}

/** 获取当前策略模式中文名 */
export function getStrategyLabel() {
  return STRATEGY_LABELS[_strategy] || _strategy;
}

/** 手动设置策略模式 */
export function setStrategy(mode) {
  if (mode !== STRATEGY_SCARCITY && mode !== STRATEGY_UTILITY) return;
  _strategy = mode;
  localStorage.setItem(LS_KEY_STRATEGY, _strategy);
}

/** 获取所有策略模式列表 */
export function getStrategies() {
  return [
    { id: STRATEGY_SCARCITY, label: STRATEGY_LABELS[STRATEGY_SCARCITY] },
    { id: STRATEGY_UTILITY, label: STRATEGY_LABELS[STRATEGY_UTILITY] },
  ];
}
