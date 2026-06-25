/**
 * Auto Research — 自动科研模块
 *
 * 每日自动检测是否有可研究的科技，若有则自动开始研究。
 * 通过 iterate + isTechAvailable + startResearch 实现，
 * 避免与现有的研究队列冲突（startResearch 内部会检查 currentResearch）。
 *
 * @module AutoResearch
 */
import { getState, subscribe, getCurrentDay } from '../core/game-data.js';

// ============================================================
// 可调参数
// ============================================================
const CONFIG = {
  /** 调试日志 */
  debug: false,
};

function log(...args) {
  if (CONFIG.debug) console.log('[AutoResearch]', ...args);
}

// ============================================================
// 所有科技 ID 列表（按科技树顺序排列）
// 来源：游戏代码 At 对象的 Object.keys()
// ============================================================
const ALL_TECH_IDS = [
  // 基础资源 BR
  'BR_001','BR_002','BR_003','BR_004','BR_005','BR_006','BR_007','BR_008',
  'BR_009','BR_010','BR_011','BR_012','BR_013','BR_014','BR_015','BR_016',
  'BR_017','BR_018','BR_019','BR_020','BR_021','BR_022',
  // 锻造 FM（FM_005/010/015/020/022 等为已移除的 ID，跳过）
  'FM_001','FM_002','FM_003','FM_004','FM_006','FM_007','FM_008','FM_009',
  'FM_011','FM_012','FM_013','FM_014','FM_016','FM_017','FM_018','FM_019',
  'FM_021','FM_023',
  // 基础设施 INF
  'INF_001','INF_002','INF_003','INF_004','INF_005','INF_006','INF_007','INF_008',
  'INF_009','INF_010','INF_011','INF_012','INF_013','INF_014','INF_015','INF_016',
  'INF_017','INF_018','INF_019','INF_020',
  // 军事 MIL
  'MIL_001','MIL_002','MIL_003','MIL_004','MIL_005','MIL_006','MIL_007','MIL_008',
  'MIL_009','MIL_010','MIL_011','MIL_012','MIL_013','MIL_014','MIL_015','MIL_016',
  'MIL_017','MIL_018','MIL_019','MIL_020','MIL_021','MIL_022','MIL_023','MIL_024',
  'MIL_025','MIL_026','MIL_027','MIL_028',
  // 高阶研究 RSC
  'RSC_001','RSC_002','RSC_003','RSC_004','RSC_005','RSC_006','RSC_007','RSC_008',
  'RSC_009','RSC_010',
  // 战略 SR
  'SR_001','SR_002','SR_003','SR_004','SR_005','SR_006','SR_007','SR_008',
  'SR_009','SR_010','SR_011','SR_012','SR_013','SR_014','SR_015','SR_016',
  'SR_017','SR_018','SR_019','SR_020','SR_021','SR_022','SR_023',
  // 贸易 TRD
  'TRD_001','TRD_002','TRD_003','TRD_004','TRD_005','TRD_006','TRD_007','TRD_008',
  'TRD_009','TRD_010','TRD_011','TRD_012','TRD_013','TRD_014','TRD_015','TRD_016',
];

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
 * 找到第一个可研究的科技并开始研究
 *
 * 流程：
 *   1. 跳过正在研究中的状态（currentResearch !== null）
 *   2. 遍历 ALL_TECH_IDS，调用 state.isTechAvailable(id)
 *   3. 对第一个可研究的调用 state.startResearch(id)
 *   4. 若返回 false（资源不足等），继续尝试下一个
 *
 * @returns {boolean} 是否成功开始了一项研究
 */
function tryStartResearch() {
  if (_executing) return false;
  _executing = true;

  try {
    const state = getState();
    if (!state) return false;

    // 如果已经在研究中，跳过
    if (state.currentResearch) {
      log('已有研究进行中:', state.currentResearch);
      return false;
    }

    // 尝试研究队列中的下一项
    const queueResult = state.tryStartNextFromQueue?.();
    if (queueResult) {
      console.log(`[AutoResearch] 从队列开始研究: ${state.currentResearch}`);
      return true;
    }

    // 队列为空，遍历所有科技
    for (const techId of ALL_TECH_IDS) {
      if (!state.isTechAvailable(techId)) continue;

      const result = state.startResearch(techId);
      if (result) {
        console.log(`[AutoResearch] 开始研究: ${techId}`);
        return true;
      }
      // log: 可研究但资源不足
      log(`${techId} 可研究但资源不足`);
    }

    log('无可研究科技');
    return false;
  } catch (e) {
    console.error('[AutoResearch] 研究异常:', e);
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
 * 启用自动科研
 */
export function enable() {
  if (_enabled) return;
  _enabled = true;
  _lastDay = getCurrentDay();
  _unsub = subscribe(onStateChange);
  log('已启用');
}

/**
 * 禁用自动科研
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
