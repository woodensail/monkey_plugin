/**
 * 成就预览弹框
 *
 * 在工具栏注入奖杯按钮，点击弹出模态弹框，
 * 显示所有未完成成就及其完成概率，按概率降序排列。
 */
import achievementsData from '../data/achievements.json';
import buildingsData from '../data/buildings.json';
import i18nData from '../data/i18n-zh.json';
import { getGameData } from '../core/game-data.js';

const LOG_PREFIX = '[Achievements]';

// ============================================================
// 常量
// ============================================================

const STORAGE_KEY = 'monkey_ach_filters';

const RARITY_ORDER = ['legendary', 'epic', 'rare', 'common'];
const RARITY_LABELS = { legendary: 'Legendary', epic: 'Epic', rare: 'Rare', common: 'Common' };
const RARITY_COLORS = { legendary: '#f59e0b', epic: '#a855f7', rare: '#3b82f6', common: '#6b7280' };

const REQ_TYPE_OPTIONS = [
  { value: 'all', label: '全部' },
  { value: 'building', label: '🏗️ 建筑' },
  { value: 'tech', label: '⚙️  科技' },
  { value: 'enemy', label: '⚔️  敌人' },
  { value: 'stat', label: '📊 统计' },
];

const STAT_NAMES = {
  reset: '转生次数',
  ng_reset: 'NG+ 次数',
  ann_launch: 'Annihilator 发射',
};

// ============================================================
// 状态
// ============================================================

let _injected = false;
let _initAttempted = false;
let _btn = null;
let _overlay = null;
let _dialog = null;
let _listContainer = null;
let _footerInfo = null;
let _isOpen = false;
let _refreshTimer = null;
let _nameMap = null;

/** 展平的成就数组（从 grouped JSON 中提取） */
let _flatAchievements = [];

/**
 * 建筑科技前置缓存
 * Map<buildingId, Set<techId>>
 * 用于判断建筑是否已解锁（科技前置是否已研究）
 */
let _buildingTechReqs = null;

function initBuildingTechReqs() {
  if (_buildingTechReqs) return;
  _buildingTechReqs = new Map();
  for (const building of buildingsData) {
    const techs = new Set();
    if (building.req) {
      for (const r of building.req) {
        if (r.type === 'tech') techs.add(r.id);
      }
    }
    _buildingTechReqs.set(building.id, techs);
  }
}

/**
 * 判断某个成就是否"已解锁"
 * - tech 类：对应科技已研究
 * - building 类：建筑的所有科技前置已研究
 * - 其他类型：总是已解锁
 */
function isAchievementUnlocked(store, req) {
  if (!store || !req) return true;

  if (req.type === 'tech') {
    const idx = store.idxs?.techs?.[req.id];
    if (idx === undefined) return false;
    return (store.run.techs[idx]?.value || 0) >= 1;
  }

  if (req.type === 'building') {
    initBuildingTechReqs();
    const techReqs = _buildingTechReqs.get(req.id);
    if (!techReqs || techReqs.size === 0) return true; // 不在数据中或无科技前置
    for (const techId of techReqs) {
      const idx = store.idxs?.techs?.[techId];
      if (idx === undefined) return false;
      if ((store.run.techs[idx]?.value || 0) < 1) return false;
    }
    return true;
  }

  // enemy / stat 类型的成就无条件视为"已解锁"
  return true;
}

/**
 * 过滤器状态
 * 持久化到 localStorage
 */
const _filters = {
  rarity: 'all',
  reqType: 'all',
  onlyTechUnlocked: false,
  search: '',
};

// ============================================================
// 数据加载
// ============================================================

/** 展平成就 JSON （parent 分组 → 单层数组） */
function flattenAchievements() {
  if (_flatAchievements.length > 0) return;
  for (const group of achievementsData) {
    if (!group.ach) continue;
    for (const ach of group.ach) {
      _flatAchievements.push({ ...ach, parentId: group.id });
    }
  }
}

/**
 * 从游戏 AchievementsStore.achievementsGlobal 加载 i18n 名称
 * 注意：achievementsGlobal 受 showOnlyMissing 影响，需要临时关闭以获取全量
 */
function loadNameMap() {
  try {
    const store = getGameData();
    const achStore = store?.AchievementsStore;
    if (!achStore) return null;

    // AchievementsGlobal 受 showOnlyMissing 过滤影响
    // 临时关闭以读取全量名称
    const savedShowOnlyMissing = achStore.showOnlyMissing;
    achStore.showOnlyMissing = false;
    const global = achStore.achievementsGlobal;
    achStore.showOnlyMissing = savedShowOnlyMissing;

    if (!Array.isArray(global)) return null;

    const map = new Map();
    for (const item of global) {
      map.set(item.id, { title: item.title, desc: item.desc });
    }
    if (map.size > 0) {
      console.log(`${LOG_PREFIX} 已加载 ${map.size} 个成就名称`);
    }
    return map;
  } catch (e) {
    console.warn(`${LOG_PREFIX} 加载成就名称失败:`, e);
    return null;
  }
}

/** 获取已完成的成就 ID 集合 */
function getCompletedIds(store) {
  const ids = new Set();

  // 来源1: MainStore.achievements（原始 localStorage 数组）
  try {
    if (store?.achievements) {
      for (const ach of store.achievements) {
        if (ach?.id) ids.add(ach.id);
      }
    }
  } catch (e) {
    console.warn(`${LOG_PREFIX} 读取 MainStore.achievements 失败:`, e);
  }

  // 来源2: AchievementsStore.achievements（计算属性，已完成的会被 data 字段标记）
  try {
    const enriched = store?.AchievementsStore?.achievements;
    if (enriched) {
      for (const ach of enriched) {
        if (ach?.id) ids.add(ach.id);
      }
    }
  } catch (e) {
    console.warn(`${LOG_PREFIX} 读取 AchievementsStore.achievements 失败:`, e);
  }

  return ids;
}

/** 中文映射表（从 i18n-zh.json 提取） */
const _zh = i18nData?.en || {};

/**
 * 获取实体中文名
 * @param {'bui'|'tec'|'ene'} prefix - i18n 键名前缀
 * @param {string} id - 实体 ID（如 common_house）
 * @param {string} [fallback] - 未找到时返回的默认值
 */
function zhName(prefix, id, fallback) {
  const name = _zh[`${prefix}_${id}`];
  return name || fallback || id;
}

/** 格式化需求类型名 */
function formatStatName(id) {
  return STAT_NAMES[id] || id;
}

/** 生成需求条件可读文本 */
function formatReqText(req, current, required) {
  if (!req) return '';
  const maxShow = Math.min(current, 9999);
  switch (req.type) {
    case 'building':
      return `建造 ${required} 个 ${zhName('bui', req.id, req.id)}（已建 ${maxShow}）`;
    case 'tech':
      return maxShow >= 1
        ? `已研究 ${zhName('tec', req.id, req.id)}（待触发）`
        : `研究 ${zhName('tec', req.id, req.id)}`;
    case 'enemy':
      return maxShow >= 1
        ? `已击败 ${zhName('ene', req.id, req.id)}（待触发）`
        : `击败 ${zhName('ene', req.id, req.id)}`;
    case 'stat':
      return `${formatStatName(req.id)} ${maxShow}/${required}`;
    default:
      return '';
  }
}

/** 对单个成就计算完成概率 */
function calcOne(store, ach, completedIds) {
  if (completedIds.has(ach.id)) return null;

  const nameInfo = _nameMap?.get(ach.id);
  const name = nameInfo?.title || ach.id.replace(/_/g, ' ');
  const desc = nameInfo?.desc || '';

  const req = ach.req?.[0];
  if (!req) {
    return { ...ach, name, desc, probability: 0, current: 0, required: 0, reqText: '' };
  }

  let probability = 0;
  let current = 0;
  const required = req.value || 0;

  switch (req.type) {
    case 'building': {
      const idx = store.idxs?.buildings?.[req.id];
      if (idx !== undefined) {
        current = store.run.buildings[idx]?.value || 0;
      }
      break;
    }
    case 'tech': {
      const idx = store.idxs?.techs?.[req.id];
      if (idx !== undefined) {
        current = (store.run.techs[idx]?.value || 0) >= 1 ? 1 : 0;
      }
      break;
    }
    case 'enemy': {
      const enemy = store.run.enemies?.find((e) => e.id === req.id);
      current = (enemy?.owned || 0) >= 1 ? 1 : 0;
      break;
    }
    case 'stat': {
      const stat = store.stats?.find((s) => s.id === req.id);
      current = stat?.value || 0;
      break;
    }
  }

  probability = required > 0 ? Math.min(1, current / required) : 0;

  return {
    ...ach,
    name,
    desc,
    req,
    probability,
    current,
    required,
    reqText: formatReqText(req, current, required),
  };
}

// ============================================================
// 过滤器
// ============================================================

function loadFilters() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      Object.assign(_filters, parsed);
    }
  } catch (e) {
    // ignore
  }
}

function saveFilters() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(_filters));
  } catch (e) {
    // ignore
  }
}

/** 对结果列表应用所有过滤器 + 排序 */
function filterAndSort(results) {
  let filtered = results;

  // 稀有度过滤
  if (_filters.rarity !== 'all') {
    filtered = filtered.filter((r) => r.rarity === _filters.rarity);
  }

  // 需求类型过滤
  if (_filters.reqType !== 'all') {
    filtered = filtered.filter((r) => r.req?.type === _filters.reqType);
  }

  // 仅限已解锁（科技已研究 / 建筑科技前置已满足）
  if (_filters.onlyTechUnlocked) {
    const store = getGameData();
    filtered = filtered.filter((r) => isAchievementUnlocked(store, r.req));
  }

  // 搜索
  if (_filters.search) {
    const q = _filters.search.toLowerCase();
    filtered = filtered.filter(
      (r) => r.name.toLowerCase().includes(q) || r.id.toLowerCase().includes(q),
    );
  }

  // 按概率降序 → 按需求量升序
  filtered.sort((a, b) => {
    if (b.probability !== a.probability) return b.probability - a.probability;
    return (a.required || 0) - (b.required || 0);
  });

  return filtered;
}

/**
 * 同组去重：同一 parentGroup 内，共享同一 req.type + req.id 的成就，
 * 只保留 req.value 最小的那条（即"下一个要做的"）
 *
 * 例如 5_common_house / 15_common_house / 30_common_house 同组且同 req，
 * 如果三个都未完成，只显示 5_common_house；如果 5 已完成，只显示 15
 */
function dedupSequentialAchievements(results) {
  const best = new Map();

  for (const item of results) {
    if (!item.req) continue;
    const key = `${item.parentId}|${item.req.type}|${item.req.id}`;
    const existing = best.get(key);
    if (!existing || item.required < existing.required) {
      best.set(key, item);
    }
  }

  return Array.from(best.values());
}

// ============================================================
// CSS
// ============================================================

const STYLE_TEXT = `
.monkey-ach-overlay {
  position: fixed; inset: 0; z-index: 10000;
  background: rgba(0,0,0,0.45);
  display: flex; align-items: center; justify-content: center;
  animation: monkey-ach-fadein 0.15s ease-out;
}

.monkey-ach-dialog {
  background: #fff; border-radius: 12px;
  box-shadow: 0 20px 60px rgba(0,0,0,0.25);
  width: 92%; max-width: 680px; max-height: 85vh;
  display: flex; flex-direction: column;
  animation: monkey-ach-slidein 0.2s ease-out;
}
.dark .monkey-ach-dialog {
  background: #1e1e2e;
  box-shadow: 0 20px 60px rgba(0,0,0,0.5);
}

.monkey-ach-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 14px 20px;
  border-bottom: 1px solid #e5e7eb;
}
.dark .monkey-ach-header { border-bottom-color: #374151; }

.monkey-ach-title {
  font-size: 15px; font-weight: 700; color: #111827;
  display: flex; align-items: center; gap: 8px;
}
.dark .monkey-ach-title { color: #f3f4f6; }

.monkey-ach-close {
  width: 32px; height: 32px; display: flex; align-items: center; justify-content: center;
  border: none; background: transparent; border-radius: 8px; cursor: pointer;
  color: #9ca3af; font-size: 18px; transition: background 0.15s;
}
.monkey-ach-close:hover { background: rgba(0,0,0,0.06); color: #374151; }
.dark .monkey-ach-close:hover { background: rgba(255,255,255,0.1); color: #e5e7eb; }

/* 过滤栏 */
.monkey-ach-filter-bar {
  padding: 10px 20px 8px;
  border-bottom: 1px solid #e5e7eb;
}
.dark .monkey-ach-filter-bar { border-bottom-color: #374151; }

/* 稀有度标签 */
.monkey-ach-tabs {
  display: flex; gap: 4px; margin-bottom: 6px;
}
.monkey-ach-tab {
  padding: 3px 14px; border: 1px solid #e5e7eb; border-radius: 6px;
  background: transparent; font-size: 12px; font-weight: 500;
  color: #6b7280; cursor: pointer; transition: all 0.12s;
}
.monkey-ach-tab:hover { background: rgba(0,0,0,0.04); color: #374151; }
.monkey-ach-tab.active {
  background: #3b82f6; color: #fff; border-color: #3b82f6;
}
.dark .monkey-ach-tab { border-color: #374151; color: #9ca3af; }
.dark .monkey-ach-tab:hover { background: rgba(255,255,255,0.06); color: #e5e7eb; }
.dark .monkey-ach-tab.active { background: #3b82f6; color: #fff; border-color: #3b82f6; }

/* 需求类型单选 + 其他过滤 */
.monkey-ach-filters-row {
  display: flex; align-items: center; gap: 2px; margin-bottom: 6px; flex-wrap: wrap;
}
.monkey-ach-radio {
  display: flex; align-items: center; gap: 3px;
  padding: 2px 8px; border-radius: 6px; font-size: 12px;
  cursor: pointer; transition: background 0.12s; color: #6b7280;
}
.monkey-ach-radio:hover { background: rgba(0,0,0,0.04); }
.monkey-ach-radio input[type="radio"] { accent-color: #3b82f6; margin: 0; }

.monkey-ach-options-row {
  display: flex; align-items: center; justify-content: space-between; gap: 10px;
}
.monkey-ach-toggle-label {
  display: flex; align-items: center; gap: 5px; font-size: 12px;
  color: #6b7280; cursor: pointer; white-space: nowrap;
}
.monkey-ach-toggle-label input[type="checkbox"] { accent-color: #3b82f6; margin: 0; }
.monkey-ach-search {
  flex: 1; max-width: 180px;
  padding: 5px 10px; border: 1px solid #e5e7eb; border-radius: 6px;
  font-size: 12px; background: transparent; color: #374151; outline: none;
}
.monkey-ach-search:focus { border-color: #3b82f6; }
.dark .monkey-ach-search { border-color: #374151; color: #e5e7eb; }
.dark .monkey-ach-search:focus { border-color: #3b82f6; }

/* 成就列表区域 */
.monkey-ach-list {
  flex: 1; overflow-y: auto; padding: 6px 16px; min-height: 160px;
}

/* 卡片 */
.monkey-ach-card {
  display: flex; gap: 10px; padding: 9px 12px;
  border-radius: 8px; transition: background 0.12s;
}
.monkey-ach-card:hover { background: rgba(0,0,0,0.03); }
.dark .monkey-ach-card:hover { background: rgba(255,255,255,0.04); }

.monkey-ach-card-rarity {
  width: 4px; border-radius: 2px; flex-shrink: 0; margin-top: 2px;
}
.monkey-ach-card-body { flex: 1; min-width: 0; }
.monkey-ach-card-top {
  display: flex; justify-content: space-between; align-items: center;
  margin-bottom: 3px;
}
.monkey-ach-card-name {
  font-size: 13px; font-weight: 600; color: #111827;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.dark .monkey-ach-card-name { color: #f3f4f6; }
.monkey-ach-card-pct {
  font-size: 12px; font-weight: 600; color: #6b7280;
  flex-shrink: 0; margin-left: 8px;
}
.monkey-ach-card-bar {
  height: 4px; background: #e5e7eb; border-radius: 2px;
  overflow: hidden; margin-bottom: 3px;
}
.dark .monkey-ach-card-bar { background: #374151; }
.monkey-ach-card-bar-fill {
  height: 100%; border-radius: 2px; transition: width 0.3s ease;
}
.monkey-ach-card-req {
  font-size: 11px; color: #9ca3af; white-space: nowrap;
  overflow: hidden; text-overflow: ellipsis;
}
.dark .monkey-ach-card-req { color: #6b7280; }

/* 底部统计 */
.monkey-ach-footer {
  padding: 8px 20px;
  border-top: 1px solid #e5e7eb;
  font-size: 12px; color: #9ca3af;
  display: flex; justify-content: space-between;
}
.dark .monkey-ach-footer { border-top-color: #374151; color: #6b7280; }

/* 空状态 */
.monkey-ach-empty {
  text-align: center; padding: 36px 20px;
  color: #9ca3af; font-size: 13px;
}
.dark .monkey-ach-empty { color: #6b7280; }

/* 动画 */
@keyframes monkey-ach-fadein {
  from { opacity: 0; } to { opacity: 1; }
}
@keyframes monkey-ach-slidein {
  from { opacity: 0; transform: translateY(-16px) scale(0.97); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
`;

function injectStyles() {
  const style = document.createElement('style');
  style.textContent = STYLE_TEXT;
  document.head.appendChild(style);
}

// ============================================================
// 按钮注入
// ============================================================

/** 查找游戏设置按钮（与 plugin-settings.js 相同逻辑） */
function findGameSettingsBtn() {
  const toolbar = document.querySelector('[class*="z-30"][class*="text-right"]');
  if (toolbar) {
    const btns = toolbar.querySelectorAll('button');
    if (btns.length > 0) return btns[btns.length - 1];
  }
  const header = document.querySelector('header');
  if (header) {
    const allBtns = header.querySelectorAll('button');
    if (allBtns.length > 0) return allBtns[allBtns.length - 1];
  }
  return null;
}

/** 注入奖杯按钮到工具栏，紧挨设置按钮 */
function injectButton() {
  const gameBtn = findGameSettingsBtn();
  if (!gameBtn) return false;

  _btn = document.createElement('button');
  _btn.className = 'monkey-ach-btn py-1.5 px-2 text-gray-600 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-200 transition-colors';
  _btn.title = '成就预览';
  _btn.setAttribute('aria-label', '成就预览');
  _btn.innerHTML =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/>' +
    '<path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/>' +
    '<path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/>' +
    '<path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>';

  // 插入到游戏设置按钮后面（即最右侧）
  gameBtn.parentNode.insertBefore(_btn, gameBtn.nextSibling);
  return true;
}

// ============================================================
// 弹框构建
// ============================================================

/** 创建掩膜层 */
function createOverlay() {
  const overlay = document.createElement('div');
  overlay.className = 'monkey-ach-overlay';
  overlay.style.display = 'none';
  document.body.appendChild(overlay);
  return overlay;
}

/** 创建弹框 DOM */
function createDialog() {
  const dialog = document.createElement('div');
  dialog.className = 'monkey-ach-dialog';

  // ---- Header ----
  const header = document.createElement('div');
  header.className = 'monkey-ach-header';

  const title = document.createElement('div');
  title.className = 'monkey-ach-title';
  title.textContent = '🏆 成就预览';

  const closeBtn = document.createElement('button');
  closeBtn.className = 'monkey-ach-close';
  closeBtn.textContent = '✕';
  closeBtn.addEventListener('click', closeDialog);

  header.appendChild(title);
  header.appendChild(closeBtn);
  dialog.appendChild(header);

  // ---- Filter Bar ----
  const filterBar = document.createElement('div');
  filterBar.className = 'monkey-ach-filter-bar';
  filterBar.appendChild(buildTabs());
  filterBar.appendChild(buildRadioRow());
  filterBar.appendChild(buildOptionsRow());
  dialog.appendChild(filterBar);

  // ---- List ----
  _listContainer = document.createElement('div');
  _listContainer.className = 'monkey-ach-list';
  dialog.appendChild(_listContainer);

  // ---- Footer ----
  _footerInfo = document.createElement('div');
  _footerInfo.className = 'monkey-ach-footer';
  dialog.appendChild(_footerInfo);

  return dialog;
}

/** 构建稀有度标签栏 */
function buildTabs() {
  const container = document.createElement('div');
  container.className = 'monkey-ach-tabs';

  const tabs = [
    { value: 'all', label: '全部' },
    ...RARITY_ORDER.map((r) => ({ value: r, label: RARITY_LABELS[r] })),
  ];

  for (const tab of tabs) {
    const btn = document.createElement('button');
    btn.className = 'monkey-ach-tab';
    if (tab.value === _filters.rarity) btn.classList.add('active');
    btn.textContent = tab.label;
    btn.dataset.value = tab.value;
    btn.addEventListener('click', () => {
      _filters.rarity = tab.value;
      saveFilters();
      container.querySelectorAll('.monkey-ach-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      refreshList();
    });
    container.appendChild(btn);
  }
  return container;
}

/** 构建需求类型单选行 */
function buildRadioRow() {
  const container = document.createElement('div');
  container.className = 'monkey-ach-filters-row';

  for (const opt of REQ_TYPE_OPTIONS) {
    const label = document.createElement('label');
    label.className = 'monkey-ach-radio';

    const radio = document.createElement('input');
    radio.type = 'radio';
    radio.name = 'monkey-ach-reqtype';
    radio.value = opt.value;
    radio.checked = (opt.value === _filters.reqType);
    radio.addEventListener('change', () => {
      _filters.reqType = opt.value;
      saveFilters();
      refreshList();
    });

    label.appendChild(radio);
    label.appendChild(document.createTextNode(opt.label));
    container.appendChild(label);
  }

  return container;
}

/** 构建 toggle + 搜索行 */
function buildOptionsRow() {
  const container = document.createElement('div');
  container.className = 'monkey-ach-options-row';

  // Toggle
  const toggleLabel = document.createElement('label');
  toggleLabel.className = 'monkey-ach-toggle-label';

  const toggleInput = document.createElement('input');
  toggleInput.type = 'checkbox';
  toggleInput.checked = _filters.onlyTechUnlocked;
  toggleInput.addEventListener('change', () => {
    _filters.onlyTechUnlocked = toggleInput.checked;
    saveFilters();
    refreshList();
  });

  toggleLabel.appendChild(toggleInput);
  toggleLabel.appendChild(document.createTextNode('仅限已解锁'));
  container.appendChild(toggleLabel);

  // Search
  const searchInput = document.createElement('input');
  searchInput.type = 'text';
  searchInput.className = 'monkey-ach-search';
  searchInput.placeholder = '🔍 搜索成就...';
  searchInput.value = _filters.search;

  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      _filters.search = searchInput.value;
      saveFilters();
      refreshList();
    }, 250);
  });

  container.appendChild(searchInput);

  return container;
}

// ============================================================
// 列表渲染
// ============================================================

function getProgressColor(pct) {
  if (pct >= 1) return '#22c55e';
  if (pct >= 0.66) return '#3b82f6';
  if (pct >= 0.33) return '#f59e0b';
  return '#ef4444';
}

function formatPct(pct) {
  if (pct >= 1) return '100%';
  if (pct >= 0.01) return Math.round(pct * 1000) / 10 + '%';
  return '0%';
}

/** 渲染单个成就卡片 */
function createCard(item) {
  const card = document.createElement('div');
  card.className = 'monkey-ach-card';

  // Rarity stripe
  const stripe = document.createElement('div');
  stripe.className = 'monkey-ach-card-rarity';
  stripe.style.background = RARITY_COLORS[item.rarity] || '#6b7280';
  card.appendChild(stripe);

  // Body
  const body = document.createElement('div');
  body.className = 'monkey-ach-card-body';

  // Top row: name + percentage
  const top = document.createElement('div');
  top.className = 'monkey-ach-card-top';

  const name = document.createElement('span');
  name.className = 'monkey-ach-card-name';
  name.textContent = item.name;

  const pct = document.createElement('span');
  pct.className = 'monkey-ach-card-pct';
  pct.style.color = getProgressColor(item.probability);
  pct.textContent = formatPct(item.probability);

  top.appendChild(name);
  top.appendChild(pct);
  body.appendChild(top);

  // Progress bar
  const bar = document.createElement('div');
  bar.className = 'monkey-ach-card-bar';

  const fill = document.createElement('div');
  fill.className = 'monkey-ach-card-bar-fill';
  fill.style.width = (item.probability * 100) + '%';
  fill.style.background = getProgressColor(item.probability);

  bar.appendChild(fill);
  body.appendChild(bar);

  // Requirement text
  if (item.reqText) {
    const req = document.createElement('div');
    req.className = 'monkey-ach-card-req';
    req.textContent = item.reqText;
    body.appendChild(req);
  }

  card.appendChild(body);
  return card;
}

function refreshList() {
  const store = getGameData();
  if (!store) {
    _listContainer.innerHTML =
      '<div class="monkey-ach-empty">⚠️ 游戏数据未加载</div>';
    _footerInfo.textContent = '';
    return;
  }

  // 计算进度
  flattenAchievements();
  const completedIds = getCompletedIds(store);
  const allResults = [];

  for (const ach of _flatAchievements) {
    const result = calcOne(store, ach, completedIds);
    if (result) allResults.push(result);
  }

  // 同组去重：同组同 req 的成就只保留要求最低的
  const dedupedResults = dedupSequentialAchievements(allResults);

  // 过滤 + 排序
  const filtered = filterAndSort(dedupedResults);

  // 渲染
  _listContainer.innerHTML = '';
  if (filtered.length === 0) {
    _listContainer.innerHTML =
      '<div class="monkey-ach-empty">🎉 没有符合条件的成就</div>';
  } else {
    for (const item of filtered) {
      _listContainer.appendChild(createCard(item));
    }
  }

  // 更新页脚
  const total = allResults.length;
  const showing = filtered.length;
  if (total === showing) {
    _footerInfo.textContent = `📋 未完成成就共 ${total} 个`;
  } else {
    _footerInfo.textContent = `📋 未完成成就共 ${total} 个（显示 ${showing} 个）`;
  }
}

// ============================================================
// 弹框生命周期
// ============================================================

function openDialog() {
  if (_isOpen) return;
  _isOpen = true;

  // 加载名称映射
  _nameMap = loadNameMap();

  // 刷新数据
  refreshList();

  // 显示
  _overlay.style.display = 'flex';

  // 自动刷新（每 5 秒）
  _refreshTimer = setInterval(() => {
    refreshList();
  }, 5000);
}

function closeDialog() {
  if (!_isOpen) return;
  _isOpen = false;

  _overlay.style.display = 'none';

  if (_refreshTimer) {
    clearInterval(_refreshTimer);
    _refreshTimer = null;
  }
}

function setupEvents() {
  _btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (_isOpen) closeDialog();
    else openDialog();
  });

  // 点击遮罩层关闭
  _overlay.addEventListener('click', (e) => {
    if (e.target === _overlay) closeDialog();
  });

  // Escape 关闭
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && _isOpen) closeDialog();
  });
}

// ============================================================
// 初始化
// ============================================================

export function init() {
  if (_injected) return;
  if (_initAttempted) return;
  _initAttempted = true;

  loadFilters();
  flattenAchievements();
  injectStyles();

  // 尝试注入
  if (injectButton()) {
    _overlay = createOverlay();
    _dialog = createDialog();
    _overlay.appendChild(_dialog);
    setupEvents();
    _injected = true;
    console.log(`${LOG_PREFIX} 按钮已注入`);
    return;
  }

  // DOM 未就绪 → MutationObserver 等待
  const observer = new MutationObserver(() => {
    if (_injected) {
      observer.disconnect();
      return;
    }
    if (injectButton()) {
      _overlay = createOverlay();
      _dialog = createDialog();
      _overlay.appendChild(_dialog);
      setupEvents();
      _injected = true;
      observer.disconnect();
      console.log(`${LOG_PREFIX} 按钮已注入（延迟）`);
    }
  });

  observer.observe(document.body, { childList: true, subtree: true });

  setTimeout(() => {
    if (!_injected) {
      observer.disconnect();
      console.warn(`${LOG_PREFIX} 未能找到游戏设置按钮`);
    }
  }, 10000);
}
