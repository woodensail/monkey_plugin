/**
 * 插件设置面板（Plugin Settings Panel）
 *
 * 在游戏右上角设置按钮旁注入插件设置入口，
 * 以弹出面板形式展示各功能开关。
 * 提供 registerToggle 方法供其他模块注册开关项。
 */

import { toggle as toggleAutoBalance, isEnabled as isAutoBalanceEnabled, cycleStrategy, getStrategyLabel } from './auto-balance.js';
import { toggle as toggleAutoExplore, isEnabled as isAutoExploreEnabled } from './auto-explore.js';
import { toggle as toggleCheatStorage, isEnabled as isCheatStorageEnabled, init as initCheatStorage } from './cheat-storage.js';

const LOG_PREFIX = '[PluginSettings]';
const BTN_CLASS = 'monkey-plugin-settings-btn';
const PANEL_CLASS = 'monkey-plugin-settings-panel';

/** 可注册的开关项列表 */
const _toggles = [];

/**
 * 注册一个可切换的功能项
 * @param {string} id - 唯一 ID
 * @param {string} label - 显示名称
 * @param {() => boolean} getter - 获取当前状态
 * {() => boolean} setter - 切换状态
 * @param {string} [description] - 功能说明
 */
export function registerToggle(id, label, getter, setter, description = '') {
  _toggles.push({ id, label, getter, setter, description });
}

/**
 * 注册一个可循环切换的配置项（多选一）
 * @param {string} id - 唯一 ID
 * @param {string} label - 显示名称
 * {() => string} getter - 获取当前值
 * {() => void} cycler - 切换函数
 */
export function registerCycleItem(id, label, getter, cycler) {
  _toggles.push({ id, label, getter, cycler, _type: 'cycle' });
}

/** 内置注册项 */
function registerBuiltinToggles() {
  registerToggle(
    'auto-balance',
    '自动平衡工人',
    isAutoBalanceEnabled,
    toggleAutoBalance,
    '自动调整各资源工人分配，维持资源满仓'
  );
  registerCycleItem(
    'auto-balance-strategy',
    '平衡策略',
    getStrategyLabel,
    cycleStrategy
  );
  registerToggle(
    'auto-explore',
    '自动探索',
    isAutoExploreEnabled,
    toggleAutoExplore,
    '自动循环探索，自动派出/雇佣侦察兵'
  );
  registerToggle(
    'cheat-storage',
    '储量翻倍作弊',
    isCheatStorageEnabled,
    toggleCheatStorage,
    '将所有资源储量上限提高至10倍，一次性生效，可随时开关'
  );
}

// ============================================================
// CSS 样式注入
// ============================================================

const STYLE_TEXT = `
.monkey-plugin-panel {
  position: fixed;
  z-index: 9999;
  min-width: 220px;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  box-shadow: 0 10px 25px -5px rgba(0,0,0,0.15), 0 4px 10px -5px rgba(0,0,0,0.1);
  padding: 4px 0;
  animation: monkey-panel-in 0.12s ease-out;
}
.dark .monkey-plugin-panel {
  background: #1e1e2e;
  border-color: #374151;
  box-shadow: 0 10px 25px -5px rgba(0,0,0,0.4);
}

@keyframes monkey-panel-in {
  from { opacity: 0; transform: translateY(-6px); }
  to { opacity: 1; transform: translateY(0); }
}

.monkey-plugin-panel-title {
  padding: 8px 14px 6px;
  font-size: 11px;
  font-weight: 600;
  color: #9ca3af;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  border-bottom: 1px solid #e5e7eb;
}
.dark .monkey-plugin-panel-title {
  color: #6b7280;
  border-bottom-color: #374151;
}

.monkey-plugin-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  cursor: pointer;
  transition: background-color 0.12s;
  user-select: none;
}
.monkey-plugin-item:hover {
  background: rgba(0,0,0,0.04);
}
.dark .monkey-plugin-item:hover {
  background: rgba(255,255,255,0.06);
}

.monkey-plugin-item-label {
  font-size: 13px;
  color: #374151;
  line-height: 1.3;
}
.dark .monkey-plugin-item-label {
  color: #d1d5db;
}

.monkey-plugin-item-desc {
  font-size: 11px;
  color: #9ca3af;
  margin-top: 1px;
}
.dark .monkey-plugin-item-desc {
  color: #6b7280;
}

/* Toggle switch */
.monkey-toggle {
  position: relative;
  display: inline-block;
  width: 36px;
  height: 20px;
  flex-shrink: 0;
  margin-left: 12px;
}
.monkey-toggle input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}
.monkey-toggle .track {
  position: absolute;
  inset: 0;
  background: #9ca3af;
  border-radius: 10px;
  transition: background 0.2s;
}
.dark .monkey-toggle .track {
  background: #5c5c6e;
}
.monkey-toggle .track::before {
  content: '';
  position: absolute;
  width: 16px;
  height: 16px;
  left: 2px;
  bottom: 2px;
  background: #fff;
  border-radius: 50%;
  transition: transform 0.2s;
  box-shadow: 0 1px 3px rgba(0,0,0,0.15);
}
.monkey-toggle input:checked + .track {
  background: #22c55e;
}
.monkey-toggle input:checked + .track::before {
  transform: translateX(16px);
}

.monkey-plugin-cycle-value {
  font-size: 12px;
  font-weight: 600;
  color: #22c55e;
  padding: 3px 8px;
  border-radius: 4px;
  background: rgba(34, 197, 94, 0.1);
  cursor: pointer;
  transition: background 0.12s;
}
.monkey-plugin-cycle-value:hover {
  background: rgba(34, 197, 94, 0.18);
}
.dark .monkey-plugin-cycle-value {
  background: rgba(34, 197, 94, 0.15);
}
.dark .monkey-plugin-cycle-value:hover {
  background: rgba(34, 197, 94, 0.25);
}
`;

function injectStyles() {
  const style = document.createElement('style');
  style.textContent = STYLE_TEXT;
  document.head.appendChild(style);
}

// ============================================================
// 面板 DOM 构建
// ============================================================

function createPanel() {
  const panel = document.createElement('div');
  panel.className = `monkey-plugin-panel ${PANEL_CLASS}`;
  panel.style.display = 'none';

  // 标题
  const title = document.createElement('div');
  title.className = 'monkey-plugin-panel-title';
  title.textContent = '插件设置';
  panel.appendChild(title);

  // 开关项
  for (const toggle of _toggles) {
    if (toggle._type === 'cycle') {
      panel.appendChild(createCycleRow(toggle));
    } else {
      panel.appendChild(createToggleRow(toggle));
    }
  }

  // 空状态提示（没有注册项时展示）
  if (_toggles.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'monkey-plugin-item';
    empty.innerHTML =
      '<span class="monkey-plugin-item-label" style="color:#9ca3af;font-size:12px;">暂无可用设置</span>';
    panel.appendChild(empty);
  }

  document.body.appendChild(panel);
  return panel;
}

function createToggleRow(toggle) {
  const row = document.createElement('div');
  row.className = 'monkey-plugin-item';

  const labelWrap = document.createElement('div');
  const label = document.createElement('div');
  label.className = 'monkey-plugin-item-label';
  label.textContent = toggle.label;
  labelWrap.appendChild(label);

  if (toggle.description) {
    const desc = document.createElement('div');
    desc.className = 'monkey-plugin-item-desc';
    desc.textContent = toggle.description;
    labelWrap.appendChild(desc);
  }

  // Toggle switch
  const toggleWrap = document.createElement('label');
  toggleWrap.className = 'monkey-toggle';

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = toggle.getter();
  input.dataset.toggleId = toggle.id;

  const track = document.createElement('span');
  track.className = 'track';

  input.addEventListener('change', () => {
    toggle.setter();
    input.checked = toggle.getter(); // sync with actual state after toggle
  });

  toggleWrap.appendChild(input);
  toggleWrap.appendChild(track);

  row.appendChild(labelWrap);
  row.appendChild(toggleWrap);

  return row;
}

function createCycleRow(item) {
  const row = document.createElement('div');
  row.className = 'monkey-plugin-item';

  const labelWrap = document.createElement('div');
  const label = document.createElement('div');
  label.className = 'monkey-plugin-item-label';
  label.textContent = item.label;
  labelWrap.appendChild(label);

  const value = document.createElement('div');
  value.className = 'monkey-plugin-cycle-value';
  value.dataset.cycleId = item.id;
  value.textContent = item.getter();

  row.appendChild(labelWrap);
  row.appendChild(value);

  row.addEventListener('click', () => {
    item.cycler();
    value.textContent = item.getter();
  });

  return row;
}

function positionPanel(panel, btn) {
  const btnRect = btn.getBoundingClientRect();
  panel.style.top = `${btnRect.bottom + 4}px`;
  // 面板右对齐按钮（工具栏靠右，右对齐更合理）
  panel.style.right = `${window.innerWidth - btnRect.right}px`;
}

/**
 * 同步面板所有 toggle 状态（外部通过快捷键等修改后打开面板时同步）
 */
function syncToggleStates(panel) {
  const inputs = panel.querySelectorAll('input[type="checkbox"]');
  for (const input of inputs) {
    const toggle = _toggles.find((t) => t.id === input.dataset.toggleId);
    if (toggle) {
      input.checked = toggle.getter();
    }
  }
  const cycleValues = panel.querySelectorAll('[data-cycle-id]');
  for (const el of cycleValues) {
    const item = _toggles.find((t) => t.id === el.dataset.cycleId);
    if (item) {
      el.textContent = item.getter();
    }
  }
}

// ============================================================
// DOM 注入
// ============================================================

let _panel = null;
let _btn = null;
let _injected = false;

/**
 * 查找游戏设置按钮
 * 位于 header 内工具栏区域（text-right z-30 容器中的最后按钮）
 */
function findGameSettingsBtn() {
  // 优先：z-30 text-right 容器中的最后一个 button（设置按钮）
  const toolbar = document.querySelector('[class*="z-30"][class*="text-right"]');
  if (toolbar) {
    const btns = toolbar.querySelectorAll('button');
    if (btns.length > 0) return btns[btns.length - 1];
  }

  // 备选：header 内找最后一组按钮区域
  const header = document.querySelector('header');
  if (header) {
    const allBtns = header.querySelectorAll('button');
    if (allBtns.length > 0) return allBtns[allBtns.length - 1];
  }

  return null;
}

function injectButton() {
  const gameBtn = findGameSettingsBtn();
  if (!gameBtn) return false;

  _btn = document.createElement('button');
  _btn.className = `${BTN_CLASS} py-1.5 px-2 text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 transition-colors`;
  _btn.title = '插件设置';
  _btn.setAttribute('aria-label', '插件设置');
  // 插头图标（区别于游戏设置齿轮）
  _btn.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>';

  // 插入到游戏设置按钮后面
  gameBtn.parentNode.insertBefore(_btn, gameBtn.nextSibling);

  return true;
}

function setupPanelEvents() {
  if (!_btn || !_panel) return;

  let isOpen = false;

  function open() {
    positionPanel(_panel, _btn);
    syncToggleStates(_panel);
    _panel.style.display = 'block';
    isOpen = true;
  }

  function close() {
    _panel.style.display = 'none';
    isOpen = false;
  }

  // 按钮点击切换
  _btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isOpen) close();
    else open();
  });

  // 点击面板内部不关闭
  _panel.addEventListener('click', (e) => e.stopPropagation());

  // 点击面板外关闭
  document.addEventListener('click', () => {
    if (isOpen) close();
  });

  // Escape 关闭
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) {
      close();
    }
  });

  // 滚动/窗口大小变化时重定位
  const reposition = () => {
    if (_panel.style.display !== 'none') {
      positionPanel(_panel, _btn);
    }
  };
  window.addEventListener('scroll', reposition, { passive: true });
  window.addEventListener('resize', reposition, { passive: true });
}

// ============================================================
// 初始化
// ============================================================

let _initAttempted = false;

/**
 * 初始化设置面板（查找 DOM → 注入按钮 → 创建面板）
 * 可由 MutationObserver 或 tick 驱动
 */
export function init() {
  if (_injected) return;
  if (_initAttempted) return;
  _initAttempted = true;

  registerBuiltinToggles();
  initCheatStorage(); // 恢复 localStorage 中的 cheat 状态
  injectStyles();

  // 尝试注入（DOM 可能还未渲染）
  if (injectButton()) {
    _panel = createPanel();
    setupPanelEvents();
    _injected = true;
    console.log(`${LOG_PREFIX} 面板已注入`);
    return;
  }

  // DOM 未就绪 → 使用 MutationObserver 等待
  const observer = new MutationObserver(() => {
    if (_injected) {
      observer.disconnect();
      return;
    }
    if (injectButton()) {
      _panel = createPanel();
      setupPanelEvents();
      _injected = true;
      observer.disconnect();
      console.log(`${LOG_PREFIX} 面板已注入（延迟）`);
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // 安全兜底：10 秒后仍未注入则停止观察
  setTimeout(() => {
    if (!_injected) {
      observer.disconnect();
      console.warn(`${LOG_PREFIX} 未能找到游戏设置按钮，面板未注入`);
    }
  }, 10000);
}
