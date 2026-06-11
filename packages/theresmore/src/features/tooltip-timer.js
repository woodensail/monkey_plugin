/**
 * 功能：Tooltip 内倒计时（calculateTippyTTF）
 * 在建筑/科技/单位等的 Tooltip 弹窗中，为每个资源需求显示"预计达成时间"
 */
import { getResource } from '../core/resource-reader.js';
import { getNearestKey } from '../core/game-data.js';
import { keyGen, TOOLTIP_PREFIX } from '../utils/key-gen.js';
import { numberParser } from '../utils/number-parser.js';
import { formatTime } from '../utils/format-time.js';

// 静态配置数据（从 JSON 导入）
import buildings from '../data/buildings.json';
import tech from '../data/tech.json';
import spells from '../data/spells.json';
import units from '../data/units.json';
import factions from '../data/factions.json';

/**
 * 根据 tooltip key 前缀，查找对应的静态配置数据列表和字段
 */
function resolveDataList(reqKey) {
  if (reqKey.startsWith(TOOLTIP_PREFIX.BUILDING)) {
    return { dataList: buildings, dataId: reqKey.replace(TOOLTIP_PREFIX.BUILDING, ''), reqField: 'req' };
  }
  if (reqKey.startsWith(TOOLTIP_PREFIX.TECH)) {
    return { dataList: tech, dataId: reqKey.replace(TOOLTIP_PREFIX.TECH, ''), reqField: 'req' };
  }
  if (reqKey.startsWith(TOOLTIP_PREFIX.PRAYER)) {
    return { dataList: spells, dataId: reqKey.replace(TOOLTIP_PREFIX.PRAYER, ''), reqField: 'req' };
  }
  if (reqKey.startsWith(TOOLTIP_PREFIX.UNIT)) {
    return { dataList: units, dataId: reqKey.replace(TOOLTIP_PREFIX.UNIT, ''), reqField: 'req' };
  }
  if (reqKey.startsWith(TOOLTIP_PREFIX.FACTION_IMPROVE)) {
    return { dataList: factions, dataId: reqKey.replace(TOOLTIP_PREFIX.FACTION_IMPROVE, ''), reqField: 'reqImproveRelationship' };
  }
  if (reqKey.startsWith(TOOLTIP_PREFIX.FACTION_DELEGATION)) {
    return { dataList: factions, dataId: reqKey.replace(TOOLTIP_PREFIX.FACTION_DELEGATION, ''), reqField: 'reqDelegation' };
  }
  return null;
}

/**
 * 每 tick 调用：扫描打开的 Tooltip，为资源需求行注入 TTF
 */
export function calculateTippyTTF() {
  const tooltipTables = document.querySelectorAll(
    'div.tippy-box > div.tippy-content > div > div > table'
  );
  if (!tooltipTables.length) return;

  const table = tooltipTables[0];
  const rows = table.querySelectorAll('tr');

  rows.forEach(row => {
    const cells = row.querySelectorAll('td');
    if (!cells[0]) return;

    let reqKey = getNearestKey(cells[0], 1);
    if (!keyGen.tooltipReq.check(reqKey)) return;

    reqKey = keyGen.tooltipReq.id(reqKey);

    const resolved = resolveDataList(reqKey);
    if (!resolved) return;

    const { dataList, dataId, reqField } = resolved;

    // 解析 ID 和 req 索引：如 "farm0" → id="farm", reqIdx=0
    const match = dataId.match(/^([a-zA-Z_]+)(\d+)$/);
    if (!match) return;

    const id = match[1];
    const reqIdx = parseInt(match[2], 10);

    const data = dataList.find(d => id === d.id);
    if (!data || !data[reqField]) return;

    // 只处理 type=resource 的需求项
    const resourceReqs = data[reqField].filter(r => r.type === 'resource');
    const req = resourceReqs[reqIdx];
    if (!req) return;

    const resource = getResource(req.id);
    if (!resource) return;

    let ttf = '✅';
    const target = numberParser.parse(
      cells[1].textContent.split(' ').shift().replace(/[^0-9KM\-,\.]/g, '').trim()
    );

    if (target > resource.max || (target > resource.current && resource.speed <= 0)) {
      ttf = 'never';
    } else if (target > resource.current) {
      ttf = formatTime(Math.ceil((target - resource.current) / resource.speed)).timeShort;
    }

    // 注入或更新第 3 列
    if (!cells[2]) {
      const ttfEl = document.createElement('td');
      ttfEl.className = 'px-4 3xl:py-1 text-right';
      ttfEl.textContent = ttf;
      row.appendChild(ttfEl);
    } else {
      cells[2].textContent = ttf;
    }
  });
}
