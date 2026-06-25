/**
 * Heart of Creation Plugin 入口
 *
 * 混合触发模型：
 *   - setInterval 内部定时  → AutoJob（1 秒间隔触发评估）
 *   - setInterval 轮询      → DOM 类功能（资源计时器、满意度悬浮窗等）
 *
 * 初始化流程：
 *   1. 初始化游戏数据层（core/game-data）
 *   2. 初始化设置面板 + 注册开关项
 *   3. 从中央配置恢复各功能状态
 *   4. 启动轮询循环
 */
import { init as initGameData } from './core/game-data.js';
import { init as initSettings, registerToggle, getSetting, setSetting } from './features/plugin-settings.js';
import * as autojob from './features/autojob.js';
import * as resourceTimer from './features/resource-timer.js';
import * as satisfactionTooltip from './features/satisfaction-tooltip.js';
import * as autoGift from './features/auto-gift.js';
import * as autoResearch from './features/auto-research.js';
import * as autoPolicy from './features/auto-policy.js';
import * as autoTrade from './features/auto-trade.js';

const TICK_INTERVAL = 100; // 主循环间隔（ms）

async function main() {
  'use strict';

  // ========== 1. 初始化游戏数据层 ==========
  const ok = await initGameData();
  if (!ok) return;

  // ========== 2. 注册开关项 ==========
  registerToggle(
    'autojob',
    '智能调度工人',
    () => autojob.isEnabled(),
    (enabled) => {
      setSetting('autojobEnabled', enabled);
      enabled ? autojob.enable() : autojob.disable();
    },
    '基于资源紧迫度自动分配工人到各工位'
  );

  registerToggle(
    'autoGift',
    '自动赠送礼物',
    () => autoGift.isEnabled(),
    (enabled) => {
      setSetting('autoGiftEnabled', enabled);
      enabled ? autoGift.enable() : autoGift.disable();
    },
    '每日自动给已发现势力赠送礼物，需金币充足且冷却已过'
  );

  registerToggle(
    'autoResearch',
    '自动科研',
    () => autoResearch.isEnabled(),
    (enabled) => {
      setSetting('autoResearchEnabled', enabled);
      enabled ? autoResearch.enable() : autoResearch.disable();
    },
    '每日自动开始研究下一项可研究的科技'
  );

  registerToggle(
    'autoTrade',
    '自动接受贸易',
    () => autoTrade.isEnabled(),
    (enabled) => {
      setSetting('autoTradeEnabled', enabled);
      enabled ? autoTrade.enable() : autoTrade.disable();
    },
    '每日自动接受所有势力的贸易申请'
  );

  registerToggle(
    'autoPolicy',
    '自动政策调研',
    () => autoPolicy.isEnabled(),
    (enabled) => {
      setSetting('autoPolicyEnabled', enabled);
      enabled ? autoPolicy.enable() : autoPolicy.disable();
    },
    '每日在冷却结束后自动调研新政策'
  );

  // ========== 3. 初始化设置面板 ==========
  // 必须在 registerToggle 之后调用，确保面板包含所有已注册的开关项
  initSettings();

  // ========== 4. 恢复各功能状态 ==========
  if (getSetting('autojobEnabled', false)) {
    autojob.enable();
  }
  if (getSetting('autoGiftEnabled', false)) {
    autoGift.enable();
  }
  if (getSetting('autoResearchEnabled', false)) {
    autoResearch.enable();
  }
  if (getSetting('autoTradeEnabled', false)) {
    autoTrade.enable();
  }
  if (getSetting('autoPolicyEnabled', false)) {
    autoPolicy.enable();
  }

  // ========== 5. 初始化满意度悬浮窗增强 ==========
  satisfactionTooltip.init();

  // ========== 6. 启动主循环 ==========
  setInterval(() => {
    resourceTimer.tick();
    satisfactionTooltip.tick();
    // 预留：enemy-info tick
    // 预留：其他轮询型功能
  }, TICK_INTERVAL);
}

main();
