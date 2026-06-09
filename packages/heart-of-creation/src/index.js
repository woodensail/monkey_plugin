import * as autojob from './features/autojob.js';
import { initUI } from './ui/floating-button.js';

const STORAGE_KEY = 'hoc-plugin-settings';

(async function () {
  'use strict';

  // ========== 1. 找到游戏模块并导入 ==========
  function findGameModuleUrl() {
    const script = document.querySelector('script[type="module"][src*="index-"]');
    return script ? script.src : null;
  }

  // 等待页面加载完成
  await new Promise(resolve => {
    if (document.readyState === 'complete') return resolve();
    window.addEventListener('load', resolve);
  });

  const moduleUrl = findGameModuleUrl();
  if (!moduleUrl) {
    console.error('[Plugin] 未找到游戏模块脚本');
    return;
  }
  console.log('[Plugin] 发现模块:', moduleUrl);

  const mod = await import(moduleUrl);

  // ========== 2. 自动检测 Zustand store ==========
  function findStore(mod) {
    for (const [key, val] of Object.entries(mod)) {
      if (
        val &&
        typeof val === 'function' &&
        typeof val.getState === 'function' &&
        typeof val.setState === 'function' &&
        typeof val.subscribe === 'function'
      ) {
        console.log(`[Plugin] 找到 Zustand store，导出名: "${key}"`);
        return val;
      }
    }
    return null;
  }

  const store = findStore(mod);
  if (!store) {
    console.error('[Plugin] 未在模块导出中找到 Zustand store');
    console.log('[Plugin] 可用导出:', Object.keys(mod));
    return;
  }

  // ========== 3. 验证 store 是否包含游戏状态 ==========
  const state = store.getState();
  if (!state.buildings || state.idleWorkers === undefined) {
    console.error('[Plugin] store 中没有游戏状态，可能找错了');
    console.log('[Plugin] state keys:', Object.keys(state));
    return;
  }

  console.log('[Plugin] 接入成功！');
  console.log('  空闲工人:', state.idleWorkers);
  console.log('  建筑数:', Object.keys(state.buildings).length);

  // ========== 4. 初始化功能模块 ==========
  autojob.init(store);

  // ========== 5. 读取 localStorage 恢复设置 ==========
  let savedSettings = {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) savedSettings = JSON.parse(raw);
  } catch (e) {
    console.warn('[Plugin] 读取设置失败:', e);
  }

  function saveSettings(settings) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch (e) {
      console.warn('[Plugin] 保存设置失败:', e);
    }
  }

  // 恢复 AutoJob 状态
  if (savedSettings.autojobEnabled) {
    autojob.start();
  }

  // ========== 6. 初始化 UI ==========
  initUI({
    getAutojobStatus: () => autojob.isEnabled(),
    onAutojobToggle: (enabled) => {
      if (enabled) {
        autojob.start();
      } else {
        autojob.stop();
      }
      saveSettings({ ...savedSettings, autojobEnabled: enabled });
    },
  });
})();
