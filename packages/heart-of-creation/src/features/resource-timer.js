/**
 * 资源满仓/空仓时间显示器 + 成本等待时间
 *
 * 功能：
 *   1. 资源面板：每行速率前插入满仓/空仓倒计时
 *   2. 任何成本面板（建筑/时代/科研）：资源不足时显示凑齐所需的最长时间
 *
 * 策略：通过 emoji 匹配资源 ID，所有成本面板共用一套处理逻辑。
 *
 * @module ResourceTimer
 */

import { getState } from '../core/game-data.js';

/** 游戏常量：1 游戏日 = 10 游戏 tick（来自游戏源码 const Fe=10） */
const TICKS_PER_DAY = 10;

/** 自定义属性名 */
const TIMER_ATTR = 'data-hoc-tt';
const COST_TIMER_ATTR = 'data-hoc-ct';

// ============================================================
// Emoji → 资源 ID 映射（来自游戏源码资源定义表）
// ============================================================

/** @type {Object<string, string>} */
const EMOJI_TO_RES = {
  '💰': 'GOLD',
  '🌾': 'FOOD',
  '🪵': 'WOOD',
  '🪨': 'STONE',
  '⛏️': 'ORE',
  '🐄': 'CATTLE',
  '🐴': 'HORSE',
  '⚙️': 'ALLOY',
  '🔧': 'TOOL',
  '📦': 'SUPPLY',
  '🧱': 'RAW_MATERIAL',
  '✨': 'MAGIC',
  '✝️': 'FAITH',
  '💎': 'CRYSTAL',
  '🔮': 'SPIRIT_CORE',
  '💠': 'SAGE_STONE',
  '🌟': 'CREATION_SHARD',
  '📖': 'RESEARCH_POINT',
};

// ============================================================
// 时间格式化
// ============================================================

/**
 * 秒 → hh:mm:ss 或 mm:ss
 * @param {number} seconds
 * @returns {string}
 */
function fmt(seconds) {
  if (!isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const hh = Math.floor(total / 3600);
  const mm = Math.floor((total % 3600) / 60);
  const ss = total % 60;
  if (hh > 0) return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/**
 * 游戏天数 → 真实秒数
 * @param {number} days
 * @returns {number}
 */
function daysToSec(days) {
  const speed = getState()?.speed ?? 1;
  return days * TICKS_PER_DAY / speed;
}

// ============================================================
// 资源行计时（原有功能）
// ============================================================

function collectRows() {
  const panel = document.querySelector('[data-tutorial="resources"]');
  if (!panel) return [];

  const result = [];
  for (const div of panel.querySelectorAll('div')) {
    const c = div.className;
    if (typeof c !== 'string') continue;
    if (!c.includes('cursor-pointer') || !c.includes('text-sm')) continue;
    const children = div.children;
    if (children.length < 2) continue;
    const titleSpan = children[1];
    if (!(titleSpan instanceof HTMLElement)) continue;
    if (!titleSpan.getAttribute('title')) continue;
    if (!(titleSpan.textContent || '').includes('/')) continue;
    result.push(div);
  }
  return result;
}

function processRow(row) {
  const children = row.children;

  const raw = children[1].textContent || '';
  const parts = raw.split('/');
  if (parts.length !== 2) return;

  const amt = parseFloat(parts[0].replace(/[,\s]/g, ''));
  const capRaw = parts[1].replace(/[,\s]/g, '');
  const cap = capRaw === '∞' ? Infinity : parseFloat(capRaw);
  if (isNaN(amt) || isNaN(cap) || cap === 0) return;

  let rate = 0;
  if (children.length >= 3) {
    const rateEl = children[children.length - 1];
    const rateCls = rateEl.className || '';
    if (typeof rateCls === 'string' && rateCls.includes('shrink-0')) {
      rate = parseFloat((rateEl.textContent || '').trim().replace(/^\+/, ''));
    }
  }
  if (isNaN(rate)) rate = 0;

  const remaining = cap - amt;
  let timeStr = '';
  let isNegative = false;

  if (remaining > 0 && Math.abs(rate) > 0.001) {
    timeStr = fmt(daysToSec(rate > 0 ? remaining / rate : amt / Math.abs(rate)));
    isNegative = rate < 0;
  }

  let timer = row.querySelector(`[${TIMER_ATTR}]`);
  if (!timer) {
    timer = document.createElement('span');
    timer.setAttribute(TIMER_ATTR, '');
    timer.className = 'w-14 text-right text-xs shrink-0';
    const ref = children.length >= 3 ? children[children.length - 1] : null;
    if (ref) row.insertBefore(timer, ref);
    else row.appendChild(timer);
  }

  timer.textContent = timeStr;
  timer.className = 'w-14 text-right text-xs shrink-0' + (timeStr ? (isNegative ? ' text-medieval-negative' : '') : '');
}

// ============================================================
// 通用成本等待时间（建筑 / 时代 / 科研 共用）
// ============================================================

/**
 * 判断一个元素是否为资源成本条目
 * 特征：有 rounded 类、含 emoji 图片、有数字内容
 * @param {Element} el
 * @returns {boolean}
 */
function isCostEntry(el) {
  if (!(el instanceof HTMLElement)) return false;
  const cls = el.className || '';
  if (typeof cls !== 'string') return false;
  if (!cls.includes('rounded')) return false;

  // 必须有 emoji 图片
  const img = el.querySelector('img');
  if (!img) return false;
  const alt = img.getAttribute('alt');
  if (!alt) return false;

  // 必须有数字
  return /\d/.test(el.textContent || '');
}

/**
 * 判断资源成本条目是否不足（红色文字）
 * @param {Element} el
 * @returns {boolean}
 */
function isInsufficient(el) {
  if (!(el instanceof HTMLElement)) return false;
  const cls = el.className || '';
  return typeof cls === 'string' && cls.includes('text-medieval-negative');
}

/**
 * 从成本条目提取所需资源总量
 * 处理两种格式：
 *   - 单纯数字：🪵 71            → required = 71
 *   - 当前/需求：💰 65/200      → required = 200
 * @param {Element} costEntry
 * @returns {number}
 */
function extractRequired(costEntry) {
  const text = costEntry.textContent || '';
  // 优先解析 "current/required" 格式
  const slash = text.match(/\/([\d,]+)/);
  if (slash) return parseInt(slash[1].replace(/,/g, ''), 10) || 0;
  // 退化为纯数字
  const digits = text.replace(/[^\d]/g, '');
  return parseInt(digits, 10) || 0;
}

/**
 * 从成本条目提取 emoji 字符
 * @param {Element} costEntry
 * @returns {string|null}
 */
function extractEmoji(costEntry) {
  const img = costEntry.querySelector('img');
  if (img) {
    const alt = img.getAttribute('alt');
    if (alt) return alt;
  }
  const inner = costEntry.querySelector('.mr-0.5');
  if (inner) {
    const t = (inner.textContent || '').trim();
    if (t) return t;
  }
  return null;
}

/**
 * 查找所有成本面板容器
 * 特征：flex-wrap div，内含至少一个 costEntry
 * @returns {Map<Element, Element[]>} container → 该容器下不足的成本条目
 */
function findCostPanels() {
  const panels = new Map();

  // 从所有 flex-wrap div 中查找
  for (const div of document.querySelectorAll('div')) {
    const cls = div.className;
    if (typeof cls !== 'string') continue;
    if (!cls.includes('flex-wrap')) continue;
    if (div.children.length < 2) continue;
    // 排除资源面板（已由资源行计时处理）
    if (div.getAttribute('data-tutorial') === 'resources') continue;

    // 收集该容器下的成本条目
    const entries = [];
    for (const child of div.children) {
      if (isCostEntry(child)) entries.push(child);
    }
    if (entries.length === 0) continue;

    // 只保留有不足资源的容器
    const insufficient = entries.filter(isInsufficient);
    if (insufficient.length > 0) {
      panels.set(div, insufficient);
    }
  }

  return panels;
}

/**
 * 处理单个成本面板：计算最长等待时间并注入计时
 * @param {Element} container 成本面板容器
 * @param {Element[]} entries 不足的资源成本条目
 */
function processCostPanel(container, entries) {
  const state = getState();
  const speed = state?.speed ?? 1;

  let maxSec = -1;

  for (const entry of entries) {
    // emoji → 资源 ID
    const emoji = extractEmoji(entry);
    if (!emoji || !EMOJI_TO_RES[emoji]) continue;

    const resId = EMOJI_TO_RES[emoji];
    const required = extractRequired(entry);
    if (required <= 0) continue;

    // 读 store
    const amount = state?.resources?.[resId]?.amount ?? 0;
    const netRate = state?.resources?.[resId]?.netChange ?? 0;

    if (netRate <= 0) continue;

    const deficit = required - amount;
    if (deficit <= 0) continue;

    // 真实秒 = deficit / netRate / speed
    const sec = deficit / netRate / speed;
    if (sec > maxSec) maxSec = sec;
  }

  // 注入/更新计时
  let timer = container.querySelector(`[${COST_TIMER_ATTR}]`);

  if (maxSec > 0) {
    const timeStr = fmt(maxSec);
    if (!timer) {
      timer = document.createElement('span');
      timer.setAttribute(COST_TIMER_ATTR, '');
      timer.className = 'text-xs shrink-0 ml-1 text-medieval-text-dim';
      container.appendChild(timer);
    }
    timer.textContent = `⌛ ${timeStr}`;
    timer.className = 'text-xs shrink-0 ml-1 text-medieval-text-dim';
  } else {
    if (timer) {
      timer.textContent = '';
      timer.className = 'text-xs shrink-0 ml-1';
    }
  }
}

// ============================================================
// 模块契约
// ============================================================

/**
 * 每帧执行，由 index.js 的 setInterval 主循环驱动
 */
export function tick() {
  try {
    // 1. 资源行计时
    const rows = collectRows();
    for (const row of rows) processRow(row);

    // 2. 成本等待时间（自动覆盖建筑/时代/科研等所有面板）
    const panels = findCostPanels();
    for (const [container, entries] of panels) {
      processCostPanel(container, entries);
    }
  } catch (e) {
    console.error('[ResourceTimer] tick error:', e);
  }
}
