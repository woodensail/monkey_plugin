/**
 * 页面导航 - 判断当前所在页面/子页面
 */
import { getBtnIndex } from './game-data.js';

export const PAGES = {
  BUILD: 'Build',
  RESEARCH: 'Research',
  POPULATION: 'Population',
  ARMY: 'Army',
  MARKETPLACE: 'Marketplace',
  MAGIC: 'Magic',
  DIPLOMACY: 'Diplomacy',
};

export const PAGES_INDEX = {
  [PAGES.BUILD]: 0,
  [PAGES.RESEARCH]: 1,
  [PAGES.POPULATION]: 2,
  [PAGES.ARMY]: 4,
  [PAGES.MARKETPLACE]: 6,
  [PAGES.MAGIC]: 3,
  [PAGES.DIPLOMACY]: 5,
};

export const SUBPAGES = {
  CITY: 'City',
  COLONY: 'Colony',
  RESEARCH: 'Research',
  SPELLS: 'Spells',
  PRAYERS: 'Prayers',
  ARMY: 'Army',
  EXPLORE: 'Explore',
  ATTACK: 'Attack',
  GARRISON: 'Garrison',
};

export const SUBPAGES_INDEX = {
  [SUBPAGES.CITY]: 0,
  [SUBPAGES.COLONY]: 1,
  [SUBPAGES.RESEARCH]: 0,
  [SUBPAGES.SPELLS]: 0,
  [SUBPAGES.PRAYERS]: 1,
  [SUBPAGES.ARMY]: 0,
  [SUBPAGES.EXPLORE]: 1,
  [SUBPAGES.ATTACK]: 3,
  [SUBPAGES.GARRISON]: 4,
};

/**
 * 获取当前主 Tab 按钮元素
 */
function getCurrentPageSelector() {
  return document.querySelector('#main-tabs > div > button[aria-selected="true"]');
}

/**
 * 获取子 Tab 按钮列表
 */
function getSubPagesSelector() {
  const tabLists = [...document.querySelectorAll('div[role="tablist"]')];
  if (tabLists && tabLists.length >= 2) {
    return [...tabLists[1].querySelectorAll('button')];
  }
  return [];
}

/**
 * 获取当前子 Tab 按钮元素
 */
function getCurrentSubPageSelector() {
  const subPages = getSubPagesSelector();
  if (subPages.length) {
    return subPages.find(sp => sp.getAttribute('aria-selected') === 'true');
  }
  return undefined;
}

/**
 * 判断当前是否在指定页面/子页面
 * @param {string} page - PAGES 中的值（如 'Army'），null/undefined 表示不检查
 * @param {string} subPage - SUBPAGES 中的值（如 'Attack'），null/undefined 表示不检查
 */
export function checkPage(page, subPage) {
  const currentPage = getCurrentPageSelector();
  const currentSubPage = getCurrentSubPageSelector();
  const pageIndex = PAGES_INDEX[page];
  const subPageIndex = SUBPAGES_INDEX[subPage];

  const isCorrectPage =
    !page || (page && currentPage && getBtnIndex(currentPage, 1) === pageIndex);
  const isCorrectSubPage =
    !subPage ||
    (subPage && currentSubPage && getBtnIndex(currentSubPage, 1) === subPageIndex);

  return isCorrectPage && isCorrectSubPage;
}
