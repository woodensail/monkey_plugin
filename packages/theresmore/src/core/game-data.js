/**
 * 游戏数据访问层 - 封装 React Fiber 和 MainStore 的访问逻辑
 */

let reactVarCache;
let gameDataCache;

/**
 * 获取元素上的 React Fiber 数据
 * @param {Element} el - DOM 元素
 * @param {number} level - 向上遍历的层数（0 = 自身）
 */
export function getReactData(el, level = 0) {
  let data;
  if (reactVarCache && el[reactVarCache]) {
    data = el[reactVarCache];
  } else {
    const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
    if (key) {
      reactVarCache = key;
      data = el[reactVarCache];
    }
  }
  for (let i = 0; i < level && data; i++) {
    data = data.return;
  }
  return data;
}

/**
 * 向上遍历 Fiber 树，找到最近的 React key
 * @param {Element} el - DOM 元素
 * @param {number} limit - 最大遍历层数（-1 = 无限）
 */
export function getNearestKey(el, limit = -1) {
  let key = undefined;
  let data = getReactData(el);
  let level = 0;
  while (!key && data && (limit < 0 || level <= limit)) {
    key = data.key;
    data = data.return;
    level++;
  }
  return key;
}

/**
 * 获取按钮的 index 属性（用于 Tab 索引判断）
 */
export function getBtnIndex(el, level = 0) {
  const data = getReactData(el, level);
  return data ? data.index : undefined;
}

/**
 * 获取 MainStore（游戏全局状态）
 * 首次调用后会缓存结果
 */
export function getGameData() {
  if (gameDataCache) return gameDataCache;

  const root = document.querySelector('#root');
  if (!root) return undefined;

  const key = Object.keys(root).find(k => k.startsWith('__reactContainer$'));
  if (key) {
    const container = root[key];
    gameDataCache = container.stateNode.current.child.memoizedProps.MainStore;
    return gameDataCache;
  }
  return undefined;
}

/**
 * 获取游戏版本号
 */
export function getGameVersion() {
  const store = getGameData();
  return store ? store.version : null;
}

/**
 * 清除游戏数据缓存（游戏重载时调用）
 */
export function clearGameDataCache() {
  gameDataCache = null;
}
