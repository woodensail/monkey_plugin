/**
 * 功能：敌人信息显示（showEnemyInfo）
 * 在 Attack 页面的敌人选择弹窗中，显示击败奖励和兵种攻防统计
 */
import { getGameData, getNearestKey } from '../core/game-data.js';
import { checkPage, PAGES, SUBPAGES } from '../core/navigation.js';
import { keyGen } from '../utils/key-gen.js';

// 静态配置
import factions from '../data/factions.json';
import locations from '../data/locations.json';
import units from '../data/units.json';
import i18nZh from '../data/i18n-zh.json';

// 合并 factions + locations 作为可战斗目标
const fights = factions
  .concat(locations)
  .filter(fight => !fight.id.includes('orc_war_party_'))
  .map(fight => ({
    key: fight.id,
    army: fight.army,
    level: fight.level,
    gen: fight.gen,
  }))
  .filter(fight => typeof fight.level !== 'undefined');

/**
 * 获取敌人军队（含难度调整）
 */
function getEnemyArmy(enemyId) {
  const store = getGameData();
  if (!store) return [];

  const difficultyMode = '' + store.SettingsStore.difficultyMode;
  const difficultyMultiplier =
    difficultyMode === '0' ? 1 : difficultyMode === '1' ? 1.5 : 2;
  const randomBonus = 1.3;

  const fight = fights.find(f => f.key === enemyId);
  if (!fight || !fight.army) return [];

  return fight.army.map(unit => {
    const unitDetails = units.find(u => u.id === unit.id);
    return {
      ...unit,
      ...unitDetails,
      value: Math.round(unit.value * difficultyMultiplier * randomBonus),
    };
  });
}

/**
 * 按兵种类型汇总攻防
 */
function calculateEnemyStats(army) {
  const stats = {
    attack: [0, 0, 0, 0, 0],
    defense: [0, 0, 0, 0, 0],
  };
  for (const unit of army) {
    if (unit.category !== undefined) {
      stats.attack[unit.category] += unit.attack * unit.value;
      stats.defense[unit.category] += unit.defense * unit.value;
    }
  }
  return stats;
}

/**
 * 统计外派军队数量（按兵种类型）
 */
function countAwayArmy() {
  const away = [0, 0, 0, 0, 0];
  const store = getGameData();
  if (!store || !store.run || !store.run.army) return away;

  store.run.army
    .filter(u => u.away > 0)
    .forEach(u => {
      const unit = units.find(def => def.id === u.id);
      if (unit) away[unit.category]++;
    });
  return away;
}

/**
 * 创建奖励信息 DOM 元素
 */
function createGenElement(gen, index) {
  const ele = document.createElement('div');
  ele.className = 'inline';
  if (!gen || !gen.length) return ele;

  gen.forEach(g => {
    const spanV = document.createElement('span');
    spanV.className = 'ml-1 mr-1';
    const dict = i18nZh.en || i18nZh;
    // 新 i18n 使用 res_ 前缀（如 res_food="食物"）或 pop_ 前缀（如 pop_unemployed="失业"）
    if (!i18nZh._debugged) { i18nZh._debugged = true;
      console.log('[EnemyInfo] i18n 测试:', g.id, '→', dict[g.id] || dict['res_'+g.id] || dict['pop_'+g.id] || '(查不到)',
        'i18n结构:', Object.keys(i18nZh)[0]);
    }
    const label = dict[g.id] || dict['res_' + g.id] || dict['pop_' + g.id] || g.id;
    const capLabel = g.type === 'cap' ? (dict['cap'] || '上限') : '';
    const suffix =
      g.perc || g.id === 'fame' || g.id === 'luck' || g.id === 'unemployed' || g.type === 'cap'
        ? ''
        : '/s';
    spanV.innerHTML = `${label}${capLabel}+${g.value}${g.perc ? '%' : suffix}`;

    const spanBg = document.createElement('span');
    spanBg.className =
      'inline mr-1 ' +
      (index % 2
        ? 'bg-green-200 dark:bg-mydark-600 dark:bg-gradient-to-r dark:from-green-900'
        : 'bg-green-300/60 dark:bg-mydark-300 dark:bg-gradient-to-r dark:from-green-800');
    spanBg.style.padding = '0.05rem';
    spanBg.appendChild(spanV);
    ele.appendChild(spanBg);
  });
  return ele;
}

// 兵种类型 SVG 图标
const CATEGORY_SVG = [
  '<svg viewBox="0 0 24 24" role="presentation" class="icon ml-1 -mt-0.5 !w-3.5 inline" style="opacity:.8"><path d="M17.9,17.39C17.64,16.59 16.89,16 16,16H15V13A1,1 0 0,0 14,12H8V10H10A1,1 0 0,0 11,9V7H13A2,2 0 0,0 15,5V4.59C17.93,5.77 20,8.64 20,12C20,14.08 19.2,15.97 17.9,17.39M11,19.93C7.05,19.44 4,16.08 4,12C4,11.38 4.08,10.78 4.21,10.21L9,15V16A2,2 0 0,0 11,18M12,2A10,10 0 0,0 2,12A10,10 0 0,0 12,22A10,10 0 0,0 22,12A10,10 0 0,0 12,2Z" style="fill:currentcolor;"></path></svg>',
  '<svg viewBox="0 0 24 24" role="presentation" class="icon ml-1 -mt-0.5 !w-3.5 inline" style="opacity:.8"><path d="M19.03 6.03L20 7L22 2L17 4L17.97 4.97L16.15 6.79C10.87 2.16 3.3 3.94 2.97 4L2 4.26L2.5 6.2L3.29 6L10.12 12.82L6.94 16H5L2 19L4 20L5 22L8 19V17.06L11.18 13.88L18 20.71L17.81 21.5L19.74 22L20 21.03C20.06 20.7 21.84 13.13 17.21 7.85L19.03 6.03M4.5 5.78C6.55 5.5 11.28 5.28 14.73 8.21L10.82 12.12L4.5 5.78M18.22 19.5L11.88 13.18L15.79 9.27C18.72 12.72 18.5 17.45 18.22 19.5Z" style="fill:currentcolor;"></path></svg>',
  '<svg viewBox="0 0 24 24" role="presentation" class="icon ml-1 -mt-0.5 !w-3.5 inline" style="opacity:.8"><path d="M6.2,2.44L18.1,14.34L20.22,12.22L21.63,13.63L19.16,16.1L22.34,19.28C22.73,19.67 22.73,20.3 22.34,20.69L21.63,21.4C21.24,21.79 20.61,21.79 20.22,21.4L17,18.23L14.56,20.7L13.15,19.29L15.27,17.17L3.37,5.27V2.44H6.2M15.89,10L20.63,5.26V2.44H17.8L13.06,7.18L15.89,10M10.94,15L8.11,12.13L5.9,14.34L3.78,12.22L2.37,13.63L4.84,16.1L1.66,19.29C1.27,19.68 1.27,20.31 1.66,20.7L2.37,21.41C2.76,21.8 3.39,21.8 3.78,21.41L7,18.23L9.44,20.7L10.85,19.29L8.73,17.17L10.94,15Z" style="fill:currentcolor;"></path></svg>',
  '<svg viewBox="0 0 24 24" role="presentation" class="icon ml-1 -mt-0.5 !w-3.5 inline" style="opacity:.8"><path d="M12 1L3 5V11C3 16.55 6.84 21.74 12 23C17.16 21.74 21 16.55 21 11V5L12 1M12 8.89C13.6 8.89 14.89 10.18 14.89 11.78S13.6 14.67 12 14.67 9.11 13.37 9.11 11.78 10.41 8.89 12 8.89M12 6L13.38 8C12.96 7.82 12.5 7.73 12 7.73S11.05 7.82 10.62 8L12 6M7 8.89L9.4 8.69C9.06 9 8.74 9.34 8.5 9.76C8.25 10.18 8.1 10.62 8 11.08L7 8.89M7 14.67L8.03 12.5C8.11 12.93 8.27 13.38 8.5 13.8C8.75 14.23 9.06 14.59 9.4 14.88L7 14.67M17 8.89L16 11.08C15.9 10.62 15.74 10.18 15.5 9.76C15.26 9.34 14.95 9 14.6 8.68L17 8.89M17 14.67L14.6 14.87C14.94 14.58 15.25 14.22 15.5 13.8C15.74 13.38 15.89 12.93 15.97 12.5L17 14.67M12 17.55L10.61 15.57C11.04 15.72 11.5 15.82 12 15.82C12.5 15.82 12.95 15.72 13.37 15.57L12 17.55Z" style="fill:currentcolor;"></path></svg>',
  '<svg viewBox="0 0 24 24" role="presentation" class="icon ml-1 -mt-0.5 !w-3.5 inline" style="opacity:.8"><path d="M20 8V16L17 17L13.91 11.5C13.65 11.04 12.92 11.27 13 11.81L14 21L4 17L5.15 8.94C5.64 5.53 8.56 3 12 3H20L18.42 5.37C19.36 5.88 20 6.86 20 8Z" style="fill:currentcolor;"></path></svg>',
];

/**
 * 创建攻防统计 DOM 元素
 */
function createStatElement(stat, away, index) {
  // 显示顺序: Tank(3), Shock(2), Ranged(1), Rider(4)
  const sortOrder = [3, 2, 1, 4];
  // 对应克制类型索引
  const counterOrder = [4, 3, 2, 1];

  const ele = document.createElement('ul');
  ele.className =
    'mt-1 ' +
    (index % 2
      ? 'bg-gray-200 dark:bg-mydark-300'
      : 'bg-gray-100 dark:bg-mydark-600');
  ele.style.cssText = 'display:table;width:100%;border-radius:.75rem;';

  for (let j = 0; j < sortOrder.length; j++) {
    const catIdx = sortOrder[j];
    const counterIdx = counterOrder[j];

    const table = document.createElement('table');
    table.style.cssText = 'display:table-cell;width:25%;vertical-align:middle;';

    // 图标列
    const tdIcon = document.createElement('td');
    tdIcon.innerHTML = CATEGORY_SVG[catIdx] || '';
    table.appendChild(tdIcon);

    // 数值列
    const tdStat = document.createElement('td');
    tdStat.style.lineHeight = '1rem';

    const labelA = document.createElement('small');
    const labelD = document.createElement('small');
    labelA.innerHTML = 'A:';
    labelD.innerHTML = 'D:';
    labelA.style.opacity = '.2';
    labelD.style.opacity = '.2';

    const valA = document.createElement('span');
    const valD = document.createElement('span');
    valA.innerHTML = stat.attack[catIdx];
    valD.innerHTML = stat.defense[catIdx];

    if (!stat.attack[catIdx] && !stat.defense[catIdx]) {
      valA.style.opacity = '.2';
      valD.style.opacity = '.2';
    } else if (away[counterIdx] && stat.attack[catIdx]) {
      // 被克制时攻击力翻倍，橙色标记
      valA.className = 'text-orange-500';
      valA.innerHTML = stat.attack[catIdx] * 2;
    }

    tdStat.appendChild(labelA);
    tdStat.appendChild(valA);
    tdStat.append(' ');
    tdStat.appendChild(labelD);
    tdStat.appendChild(valD);
    table.appendChild(tdStat);
    ele.appendChild(table);
  }
  return ele;
}

/**
 * 每 tick 调用：扫描 Attack 页面的敌人弹窗，注入奖励和攻防信息
 */
export function showEnemyInfo() {
  if (!checkPage(PAGES.ARMY, SUBPAGES.ATTACK)) return;

  const modals = [...document.querySelectorAll('h3.modal-title')];
  if (!modals.length) return;

  const h5s = [...modals.map(m => [...m.parentElement.querySelectorAll('h5')])].flat();

  for (let i = 0; i < h5s.length; i++) {
    const h5 = h5s[i];
    // 已经注入过的跳过
    if (h5.parentElement.childNodes.length > 3) continue;

    const key = getNearestKey(h5, 2);
    if (!keyGen.enemy.check(key)) continue;

    const enemyDetails = fights.find(f => keyGen.enemy.key(f.key) === key);
    if (!enemyDetails) continue;

    const army = getEnemyArmy(enemyDetails.key);
    const enemyStats = calculateEnemyStats(army);
    const awayArmy = countAwayArmy();

    // 在 h5 后插入奖励信息
    h5.parentElement.insertBefore(
      createGenElement(enemyDetails.gen, i),
      h5.parentElement.childNodes[2]
    );
    // 在末尾插入攻防统计
    h5.parentElement.append(createStatElement(enemyStats, awayArmy, i));
  }
}
