/**
 * 资源读取器 - 从 MainStore 读取 current/max，从 DOM 读取 speed
 */
import { getGameData, getNearestKey } from './game-data.js';
import { numberParser } from '../utils/number-parser.js';
import { keyGen } from '../utils/key-gen.js';
import { formatTime } from '../utils/format-time.js';

/**
 * 从 MainStore 获取指定资源的当前量和上限
 * @param {string} resourceName - 资源 ID（如 'gold', 'food'）
 * @returns {{ current: number, max: number } | null}
 */
function getFromStore(resourceName) {
  const store = getGameData();
  if (!store || !store.run) return null;

  const resource = store.run.resources.find(r => r.id === resourceName);
  if (!resource) return null;

  const cap = store.run.caps.find(c => c.id === resourceName);

  return {
    current: resource.value,
    max: cap ? cap.value : Infinity,
  };
}

/**
 * 从 DOM 读取指定资源的产量速度（每秒）
 * @param {string} resourceName - 资源 ID
 * @returns {number} 产量/秒（可能为负数）
 */
function getSpeedFromDOM(resourceName) {
  const spans = document.querySelectorAll(
    '#root div > div > div > table > tbody > tr > td:nth-child(1) > span'
  );
  for (const span of spans) {
    const key = getNearestKey(span, 6);
    if (key === keyGen.resource.key(resourceName)) {
      const row = span.parentNode.parentNode;
      const speedText = row.childNodes[2]?.textContent || '';
      const cleaned = speedText.replace(/[^0-9KM\-,\.]/g, '').trim();
      return numberParser.parse(cleaned) || 0;
    }
  }
  return 0;
}

/**
 * 获取资源的完整信息（current, max, speed, ttf, ttz）
 * @param {string} resourceName - 资源 ID
 * @returns {{ name, current, max, speed, ttf, ttz } | null}
 */
export function getResource(resourceName) {
  const storeData = getFromStore(resourceName);
  if (!storeData) return null;

  const speed = getSpeedFromDOM(resourceName);
  const { current, max } = storeData;

  let ttf = null;
  let ttz = null;

  if (speed > 0 && max !== current && current < max) {
    ttf = formatTime(Math.ceil((max - current) / speed));
  }
  if (speed < 0 && current > 0) {
    ttz = formatTime(Math.ceil(current / (speed * -1)));
  }

  return { name: resourceName, current, max, speed, ttf, ttz };
}

/**
 * 获取资源面板所有行的 DOM 节点列表
 */
export function getResourceRows() {
  return document.querySelectorAll(
    '#root > div > div:not(#maintabs-container) > div > div > div > table:not(.hidden) > tbody > tr'
  );
}
