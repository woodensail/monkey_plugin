/**
 * 插件设置面板 — 中央配置管理 + 工具栏按钮 + 弹出面板
 *
 * 职责：
 *   1. 中央 localStorage 配置对象（统一管理所有功能开关）
 *   2. registerToggle / registerCycleItem 注册制（供其他模块注册开关项）
 *   3. 在 <header> 末尾注入设置按钮
 *   4. 弹出设置面板展示所有开关项
 *
 * 使用方式：
 *   - 其他模块通过 import { registerToggle } 注册开关
 *   - 通过 import { getSetting, setSetting } 读写配置
 *   - 面板 UI 自动渲染所有已注册的开关项
 */

const LS_KEY = 'hoc-plugin-settings';
const BTN_CLASS = 'hoc-settings-btn';
const PANEL_CLASS = 'hoc-settings-panel';

const LOG_PREFIX = '[PluginSettings]';

// ============================================================
// 中央配置管理
// ============================================================

let _settings = {};
let _loaded = false;

function loadSettings() {
  try {
    const raw = localStorage.getItem(LS_KEY);
    _settings = raw ? JSON.parse(raw) : {};
  } catch (e) {
    _settings = {};
  }
  _loaded = true;
}

function saveSettings() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(_settings));
  } catch (e) {
    console.warn(`${LOG_PREFIX} 保存设置失败:`, e);
  }
}

/**
 * 读取插件配置项
 * @param {string} key - 配置键名
 * @param {*} defaultValue - 默认值
 * @returns {*} 配置值
 */
export function getSetting(key, defaultValue = undefined) {
  if (!_loaded) loadSettings();
  return _settings[key] !== undefined ? _settings[key] : defaultValue;
}

/**
 * 写入插件配置项
 * @param {string} key - 配置键名
 * @param {*} value - 配置值
 */
export function setSetting(key, value) {
  if (!_loaded) loadSettings();
  _settings[key] = value;
  saveSettings();
}

// ============================================================
// 开关项注册
// ============================================================

const _toggles = [];

/**
 * 注册一个可切换的功能项
 * @param {string} id - 唯一 ID
 * @param {string} label - 显示名称
 * @param {() => boolean} getter - 获取当前状态
 * @param {(enabled: boolean) => void} setter - 设置状态回调
 * @param {string} [description] - 功能说明
 */
export function registerToggle(id, label, getter, setter, description = '') {
  _toggles.push({ id, label, getter, setter, description });
}

/**
 * 注册一个可循环切换的配置项（多选一）
 * @param {string} id - 唯一 ID
 * @param {string} label - 显示名称
 * @param {() => string} getter - 获取当前值
 * @param {() => void} cycler - 切换函数
 */
export function registerCycleItem(id, label, getter, cycler) {
  _toggles.push({ id, label, getter, cycler, _type: 'cycle' });
}

// ============================================================
// CSS 样式
// ============================================================

const STYLE_TEXT = `
.${BTN_CLASS} {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  background: transparent;
  border-radius: 6px;
  cursor: pointer;
  color: #9ca3af;
  transition: color 0.15s, background 0.15s;
  font-size: 16px;
  line-height: 1;
}
.${BTN_CLASS}:hover {
  color: #e5e7eb;
  background: rgba(255,255,255,0.08);
}

.${PANEL_CLASS} {
  position: fixed;
  z-index: 9999;
  min-width: 220px;
  background: #1e1e2e;
  border: 1px solid #374151;
  border-radius: 8px;
  box-shadow: 0 10px 25px -5px rgba(0,0,0,0.4);
  padding: 4px 0;
  animation: hoc-panel-in 0.12s ease-out;
}
@keyframes hoc-panel-in {
  from { opacity: 0; transform: translateY(-6px); }
  to { opacity: 1; transform: translateY(0); }
}

.hoc-panel-title {
  padding: 8px 14px 6px;
  font-size: 11px;
  font-weight: 600;
  color: #6b7280;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  border-bottom: 1px solid #374151;
}

.hoc-panel-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 14px;
  cursor: pointer;
  transition: background 0.12s;
  user-select: none;
}
.hoc-panel-item:hover {
  background: rgba(255,255,255,0.06);
}

.hoc-panel-item-label {
  font-size: 13px;
  color: #d1d5db;
  line-height: 1.3;
}
.hoc-panel-item-desc {
  font-size: 11px;
  color: #6b7280;
  margin-top: 1px;
}

/* Toggle switch */
.hoc-toggle {
  position: relative;
  display: inline-block;
  width: 36px;
  height: 20px;
  flex-shrink: 0;
  margin-left: 12px;
}
.hoc-toggle input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}
.hoc-toggle .track {
  position: absolute;
  inset: 0;
  background: #5c5c6e;
  border-radius: 10px;
  transition: background 0.2s;
}
.hoc-toggle .track::before {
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
.hoc-toggle input:checked + .track {
  background: #22c55e;
}
.hoc-toggle input:checked + .track::before {
  transform: translateX(16px);
}

/* Cycle value pill */
.hoc-cycle-value {
  font-size: 12px;
  font-weight: 600;
  color: #22c55e;
  padding: 3px 8px;
  border-radius: 4px;
  background: rgba(34, 197, 94, 0.15);
  cursor: pointer;
  transition: background 0.12s;
}
.hoc-cycle-value:hover {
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

let _panel = null;
let _btn = null;
let _injected = false;
let _initAttempted = false;

function createPanel() {
  const panel = document.createElement('div');
  panel.className = PANEL_CLASS;
  panel.style.display = 'none';

  // Title
  const title = document.createElement('div');
  title.className = 'hoc-panel-title';
  title.textContent = '❤ 心之创世 插件';
  panel.appendChild(title);

  // Toggle items
  for (const toggle of _toggles) {
    if (toggle._type === 'cycle') {
      panel.appendChild(createCycleRow(toggle));
    } else {
      panel.appendChild(createToggleRow(toggle));
    }
  }

  // Empty state
  if (_toggles.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'hoc-panel-item';
    empty.innerHTML =
      '<span class="hoc-panel-item-label" style="color:#6b7280;font-size:12px;">暂无可用设置</span>';
    panel.appendChild(empty);
  }

  document.body.appendChild(panel);
  return panel;
}

function createToggleRow(toggle) {
  const row = document.createElement('div');
  row.className = 'hoc-panel-item';

  const labelWrap = document.createElement('div');
  const label = document.createElement('div');
  label.className = 'hoc-panel-item-label';
  label.textContent = toggle.label;
  labelWrap.appendChild(label);

  if (toggle.description) {
    const desc = document.createElement('div');
    desc.className = 'hoc-panel-item-desc';
    desc.textContent = toggle.description;
    labelWrap.appendChild(desc);
  }

  // Toggle switch
  const toggleWrap = document.createElement('label');
  toggleWrap.className = 'hoc-toggle';

  const input = document.createElement('input');
  input.type = 'checkbox';
  input.checked = toggle.getter();
  input.dataset.toggleId = toggle.id;

  const track = document.createElement('span');
  track.className = 'track';

  input.addEventListener('change', () => {
    toggle.setter(input.checked);
    input.checked = toggle.getter(); // sync with actual state after setter
  });

  toggleWrap.appendChild(input);
  toggleWrap.appendChild(track);

  row.appendChild(labelWrap);
  row.appendChild(toggleWrap);
  return row;
}

function createCycleRow(item) {
  const row = document.createElement('div');
  row.className = 'hoc-panel-item';

  const labelWrap = document.createElement('div');
  const label = document.createElement('div');
  label.className = 'hoc-panel-item-label';
  label.textContent = item.label;
  labelWrap.appendChild(label);

  const value = document.createElement('div');
  value.className = 'hoc-cycle-value';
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

function positionPanel() {
  if (!_btn || !_panel) return;
  const rect = _btn.getBoundingClientRect();
  _panel.style.top = `${rect.bottom + 4}px`;
  _panel.style.right = `${Math.max(8, window.innerWidth - rect.right)}px`;
}

function syncToggleStates() {
  if (!_panel) return;
  const inputs = _panel.querySelectorAll('input[type="checkbox"]');
  for (const input of inputs) {
    const toggle = _toggles.find(t => t.id === input.dataset.toggleId);
    if (toggle) input.checked = toggle.getter();
  }
  const cycleValues = _panel.querySelectorAll('[data-cycle-id]');
  for (const el of cycleValues) {
    const item = _toggles.find(t => t.id === el.dataset.cycleId);
    if (item) el.textContent = item.getter();
  }
}

// ============================================================
// 按钮注入
// ============================================================

function injectButton() {
  const header = document.querySelector('header');
  if (!header) return false;

  // 找到 header 内部的最后一个可追加子元素
  const container = header.lastElementChild || header;

  _btn = document.createElement('button');
  _btn.className = BTN_CLASS;
  _btn.title = '插件设置';
  _btn.setAttribute('aria-label', '插件设置');
  _btn.textContent = '⚙';

  container.appendChild(_btn);
  return true;
}

function setupEvents() {
  if (!_btn || !_panel) return;

  let isOpen = false;

  function open() {
    positionPanel();
    syncToggleStates();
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

  // 点击面板外部关闭
  document.addEventListener('click', () => {
    if (isOpen) close();
  });

  // Escape 关闭
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) close();
  });

  // 滚动 / 窗口大小变化时重定位
  const reposition = () => {
    if (_panel.style.display !== 'none') positionPanel();
  };
  window.addEventListener('scroll', reposition, { passive: true });
  window.addEventListener('resize', reposition, { passive: true });
}

// ============================================================
// 初始化
// ============================================================

/**
 * 初始化设置面板
 *
 * 加载配置 → 注入 CSS → 尝试在 <header> 插入按钮
 * → 创建面板 → 绑定事件
 * DOM 未就绪时通过 MutationObserver 等待
 */
export function init() {
  if (_injected) return;
  if (_initAttempted) return;
  _initAttempted = true;

  loadSettings();
  injectStyles();

  if (injectButton()) {
    _panel = createPanel();
    setupEvents();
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
      setupEvents();
      _injected = true;
      observer.disconnect();
      console.log(`${LOG_PREFIX} 面板已注入（延迟）`);
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  // 安全兜底
  setTimeout(() => {
    if (!_injected) {
      observer.disconnect();
      console.warn(`${LOG_PREFIX} 未能找到 <header>，面板未注入`);
    }
  }, 10000);
}
