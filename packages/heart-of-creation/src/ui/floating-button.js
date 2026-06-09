/**
 * 悬浮按钮 + 设置面板
 * 点击悬浮按钮展开/收起设置面板
 */

const STYLE_ID = 'hoc-plugin-styles';
const PANEL_ID = 'hoc-plugin-panel';
const BTN_ID = 'hoc-plugin-btn';

/**
 * 注入 CSS 样式
 */
function injectStyles() {
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
    /* 悬浮按钮 */
    #${BTN_ID} {
      position: fixed;
      bottom: 20px;
      right: 20px;
      width: 48px;
      height: 48px;
      border-radius: 50%;
      background: #4f46e5;
      color: #fff;
      border: none;
      cursor: pointer;
      font-size: 22px;
      line-height: 1;
      box-shadow: 0 4px 12px rgba(0,0,0,0.3);
      z-index: 99999;
      display: flex;
      align-items: center;
      justify-content: center;
      transition: background 0.2s, transform 0.2s;
      user-select: none;
    }
    #${BTN_ID}:hover {
      background: #4338ca;
      transform: scale(1.1);
    }
    #${BTN_ID}.active {
      background: #7c3aed;
    }

    /* 设置面板 */
    #${PANEL_ID} {
      position: fixed;
      bottom: 80px;
      right: 20px;
      width: 260px;
      background: #1e1e2e;
      border: 1px solid #3b3b4f;
      border-radius: 12px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.4);
      z-index: 99998;
      overflow: hidden;
      transform: translateY(10px);
      opacity: 0;
      pointer-events: none;
      transition: transform 0.2s ease, opacity 0.2s ease;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      color: #e0e0e0;
    }
    #${PANEL_ID}.visible {
      transform: translateY(0);
      opacity: 1;
      pointer-events: all;
    }

    /* 面板头部 */
    .hoc-panel-header {
      padding: 12px 16px;
      border-bottom: 1px solid #3b3b4f;
      font-size: 13px;
      font-weight: 600;
      color: #c4b5fd;
      letter-spacing: 0.05em;
    }

    /* 面板主体 */
    .hoc-panel-body {
      padding: 12px 16px;
    }

    /* 设置项行 */
    .hoc-setting-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 8px 0;
    }
    .hoc-setting-row + .hoc-setting-row {
      border-top: 1px solid #2e2e40;
    }

    /* 标签 */
    .hoc-setting-label {
      font-size: 13px;
      color: #d1d5db;
    }
    .hoc-setting-desc {
      font-size: 11px;
      color: #6b7280;
      margin-top: 2px;
    }

    /* 开关样式 */
    .hoc-toggle {
      position: relative;
      width: 40px;
      height: 22px;
      background: #374151;
      border-radius: 11px;
      cursor: pointer;
      transition: background 0.2s;
      flex-shrink: 0;
      margin-left: 12px;
    }
    .hoc-toggle.on {
      background: #7c3aed;
    }
    .hoc-toggle::after {
      content: '';
      position: absolute;
      top: 2px;
      left: 2px;
      width: 18px;
      height: 18px;
      background: #fff;
      border-radius: 50%;
      transition: transform 0.2s;
    }
    .hoc-toggle.on::after {
      transform: translateX(18px);
    }
  `;
  document.head.appendChild(style);
}

/**
 * 创建设置面板 DOM
 */
function createPanel() {
  const panel = document.createElement('div');
  panel.id = PANEL_ID;
  panel.innerHTML = `
    <div class="hoc-panel-header">⚙ Heart of Creation 插件</div>
    <div class="hoc-panel-body">
      <div class="hoc-setting-row">
        <div>
          <div class="hoc-setting-label">智能调度工人</div>
          <div class="hoc-setting-desc">AutoJob 基于资源紧迫度自动分配</div>
        </div>
        <div class="hoc-toggle" id="hoc-toggle-autojob"></div>
      </div>
    </div>
  `;
  document.body.appendChild(panel);
  return panel;
}

/**
 * 创建悬浮按钮
 */
function createButton() {
  const btn = document.createElement('button');
  btn.id = BTN_ID;
  btn.textContent = '⚙';
  btn.title = '插件设置';
  document.body.appendChild(btn);
  return btn;
}

/**
 * 初始化悬浮按钮和设置面板
 * @param {Object} options
 * @param {Function} options.getAutojobStatus - 返回当前 autojob 是否启用
 * @param {Function} options.onAutojobToggle - autojob 开关切换回调 (enabled: boolean) => void
 */
export function initUI({ getAutojobStatus, onAutojobToggle }) {
  injectStyles();

  const panel = createPanel();
  const btn = createButton();
  const toggleEl = document.getElementById('hoc-toggle-autojob');

  // 同步开关状态
  function syncToggle() {
    if (getAutojobStatus()) {
      toggleEl.classList.add('on');
    } else {
      toggleEl.classList.remove('on');
    }
  }
  syncToggle();

  // 点击按钮展开/收起面板
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const isVisible = panel.classList.contains('visible');
    panel.classList.toggle('visible');
    btn.classList.toggle('active');
    if (!isVisible) syncToggle(); // 展开时同步状态
  });

  // 点击面板外部关闭
  document.addEventListener('click', (e) => {
    if (!panel.contains(e.target) && e.target !== btn) {
      panel.classList.remove('visible');
      btn.classList.remove('active');
    }
  });

  // AutoJob 开关点击
  toggleEl.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOn = toggleEl.classList.contains('on');
    const newState = !isOn;
    toggleEl.classList.toggle('on', newState);
    onAutojobToggle(newState);
  });
}
