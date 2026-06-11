/**
 * Theresmore Plugin 入口
 * 单循环调度所有功能模块
 */
import { calculateTTF } from './features/resource-timer.js';
import { calculateTippyTTF } from './features/tooltip-timer.js';
import { showEnemyInfo } from './features/enemy-info.js';
import { tick as autoBalanceTick, isEnabled as isAutoBalanceEnabled } from './features/auto-balance.js';
import { tick as autoExploreTick, isEnabled as isAutoExploreEnabled } from './features/auto-explore.js';
import { init as initSettings } from './features/plugin-settings.js';
import { getGameVersion } from './core/game-data.js';
import { diagLog } from './utils/diag-log.js';

const TICK_INTERVAL = 100; // ms
const EXPECTED_VERSION = '1.2.2';

function tick() {
  try {
    calculateTTF();
    calculateTippyTTF();
    showEnemyInfo();
    autoBalanceTick();
    autoExploreTick();
  } catch (e) {
    // 静默处理，不影响游戏运行
    console.error('[Theresmore Plugin] tick error:', e);
  }
}

function init() {
  const version = getGameVersion();
  if (version && version !== EXPECTED_VERSION) {
    console.warn(
      `[Theresmore Plugin] 游戏版本 ${version} 与插件适配版本 ${EXPECTED_VERSION} 不一致，部分功能可能异常`
    );
  }
  console.log(`[Theresmore Plugin] 已加载 (游戏版本: ${version || '未知'})`);
  console.log('[Theresmore Plugin] 自动平衡工人: 默认开启，在设置面板切换');
  console.log('[Theresmore Plugin] 自动探索: 默认关闭，在设置面板切换');
  console.log('[Theresmore Plugin] 插件设置面板: 右上角 ⚙️ 按钮旁');
  initSettings();

  // 诊断日志示例：启动时标注一个诊断区间
  // 调试时可用 MCP 工具 diag_capture 捕获此区间日志
  diagLog('[DIAG-START] plugin-init');
  diagLog('游戏版本:', version || '未知');
  diagLog('Tick间隔:', TICK_INTERVAL + 'ms (100ms)');
  diagLog('功能列表:', {
    resourceTimer: true,
    tooltipTimer: true,
    enemyInfo: true,
    autoBalance: isAutoBalanceEnabled(),
    autoExplore: isAutoExploreEnabled(),
  });
  diagLog('[DIAG-END] plugin-init');

  setInterval(tick, TICK_INTERVAL);
}

init();
