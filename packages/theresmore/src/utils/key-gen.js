/**
 * React Key 生成/解析工具
 * 封装游戏各实体类型的 key 前缀约定
 */

function _gen(prefix) {
  return {
    /** 生成完整 key */
    key(id) {
      return prefix + id;
    },
    /** 从 key 中提取 id（去除 prefix） */
    id(key) {
      return key.replace(new RegExp('^' + prefix), '');
    },
    /** 验证 key 是否匹配此 prefix */
    check(key) {
      return key && !!key.match(new RegExp('^' + prefix + '.+'));
    },
  };
}

export const keyGen = {
  manual: _gen('manual_'),
  armyArmy: _gen('army_create_'),
  armyAttack: _gen('army_combat_'),
  market: _gen('stock_'),
  resource: _gen('resource_'),
  research: _gen('tec_'),
  building: _gen('bui_'),
  population: _gen('population_'),
  magic: _gen('fai_'),
  enemy: _gen('enemy-'),
  diplomacy: _gen('dip_card_'),
  tooltipReq: _gen('tooltip_req_'),
  legacy: _gen('leg_'),
  ancestor: _gen('ancestor_'),
};

/** Tooltip 需求项的类型前缀 */
export const TOOLTIP_PREFIX = {
  BUILDING: 'bui_',
  TECH: 'tech_',
  PRAYER: 'pray_',
  UNIT: 'uni_',
  FACTION_IMPROVE: 'improve_',
  FACTION_DELEGATION: 'delegation_',
};
