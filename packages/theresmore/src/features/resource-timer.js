/**
 * 功能：资源面板倒计时（calculateTTF）
 * 在左侧资源面板每行末尾显示"距满/距空"的预期时间
 */
import { getResource, getResourceRows } from '../core/resource-reader.js';
import { keyGen } from '../utils/key-gen.js';
import { getNearestKey } from '../core/game-data.js';

/**
 * 每 tick 调用：扫描资源面板，更新/注入 TTF 列
 */
export function calculateTTF() {
  const rows = getResourceRows();

  rows.forEach(row => {
    const cells = row.querySelectorAll('td');
    if (!cells[0]) return;

    // 通过 React key 获取资源名
    const resourceName = keyGen.resource.id(getNearestKey(cells[0], 5));
    const resource = getResource(resourceName);

    let ttfText = '';
    if (resource && resource.current < resource.max && resource.speed) {
      ttfText = resource.ttf
        ? resource.ttf.timeShort
        : resource.ttz
          ? resource.ttz.timeShort
          : '';
    }

    // 注入或更新第 4 列
    if (!cells[3]) {
      const ttfEl = document.createElement('td');
      ttfEl.className =
        'px-3 3xl:px-5 py-3 lg:py-2 3xl:py-3 whitespace-nowrap w-1/3 text-left';
      ttfEl.textContent = ttfText;
      row.appendChild(ttfEl);
    } else {
      cells[3].textContent = ttfText;
    }
  });
}
