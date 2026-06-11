# main.js 游戏架构文档

> 文件：`reference/main.js`（72696行，Webpack 打包压缩后的完整游戏代码）
> 游戏版本：1.2.2
> 技术栈：React + MobX + Tippy.js（Popper.js）+ Tailwind CSS

## 1. 整体架构

### 渲染入口
```
#root → React.createRoot → <Provider MainStore={st}> → <App />
```
- `#root` 元素挂载 `__reactContainer$xxx` key（React 18 createRoot）
- 通过 MobX 的 `inject("MainStore")` + `observer` 模式将 Store 注入组件树
- 顶层组件 `qa`（压缩名）通过 `(0, t.WQ)("MainStore")` 连接 Store

### 状态管理
- **MobX observable store**：`MainStore`（变量名 `st`）是全局唯一的顶层 Store
- MainStore 内含多个子 Store，按功能域拆分

## 2. MainStore 结构

### 顶层标量属性
| 属性 | 类型 | 说明 |
|------|------|------|
| `version` | string | 游戏版本号，如 "1.2.2" |
| `intervalMs` | number | 游戏 tick 间隔（250ms） |
| `intervalRandomAttackDice` | number | 随机攻击骰间隔（8800ms） |
| `selectedTab` | number | 当前选中的主 Tab 索引 |
| `d` | boolean | 调试模式标记 |
| `softResetInProgress` | boolean | 软重置进行中 |
| `newGamePlusInProgress` | boolean | NG+ 进行中 |

### 子 Store（按功能域）
| Store | 职责 |
|-------|------|
| `ResourcesStore` | 资源管理（含 `addResourceManual` 手动点击） |
| `BuildingsStore` | 建筑管理（含 `selectedTab`） |
| `TechsStore` | 科技树（含 `selectedTab`） |
| `ArmyStore` | 军队管理（探索/攻击/间谍/驻防，含各种进度状态） |
| `PopulationStore` | 人口分配 |
| `DiplomacyStore` | 外交关系（含随机攻击速度控制） |
| `MagicStore` | 魔法/祈祷（含法术过滤） |
| `MarketStore` | 市场交易（含 Web Worker `stocksData`） |
| `ModifiersStore` | 修正器/加成（含 tooltip 缓存） |
| `ReqGenStore` | 需求/产出 Tooltip 数据生成（`genTooltipData`） |
| `LegacyStore` | 遗产系统（软重置/NG+） |
| `SettingsStore` | 设置（暗色主题、难度模式 `difficultyMode`、通知等） |
| `QueueStore` | 建造队列 |
| `AchievementsStore` | 成就系统 |
| `AncestorsStore` | 先祖/种族选择 |
| `StatsStore` | 统计数据 |
| `SoundsStore` | 音效/BGM |
| `FaqStore` | FAQ 帮助 |
| `AdsStore` | 广告/奖励 |

### run 对象（当前存档/游戏运行状态）
```
run = {
  race,           // 当前种族
  ancestors,      // 先祖信息
  enemy,          // 当前敌人状态
  spy,            // 间谍信息
  caps,           // 资源上限数组 [{id, value}, ...]
  resources,      // 资源状态数组 [{id, value, manual, timer, timern, perc, percMul}, ...]
  buildings,      // 已建造建筑状态
  population,     // 人口分配状态
  techs,          // 已研究科技
  modifiers,      // 当前生效的修正器
  army,           // 军队编制 [{id, value, away, ...}, ...]
  armyOrder,      // 军队排列顺序
  enemies,        // 敌人列表状态
  diplomacy,      // 外交状态
  stocks,         // 市场库存
  prayers,        // 祈祷状态
  spells,         // 法术状态
  rewards,        // 奖励记录
  flag/flagb/flagd, // 游戏进度标志
  dfc,            // 恶魔相关
  boss,           // Boss 状态
  donation,       // 捐赠
  dataVersion     // 存档数据版本
}
```

### idxs 对象（索引映射）
```
idxs = {
  caps,        // 上限索引
  resources,   // 资源索引
  buildings,   // 建筑索引
  population,  // 人口索引
  techs,       // 科技索引
  modifiers,   // 修正器索引
  army,        // 军队索引
  prayers      // 祈祷索引
}
```

## 3. 关键运行时数据结构

### run.resources（资源数组）
```json
{
  "id": "stone",       // 资源标识符
  "value": 451.72,     // 当前数量
  "manual": 1,         // 手动调整标记
  "timer": 0,          // 计时器
  "timern": 0,         // 计时器（负向？）
  "perc": 10,          // 百分比加成
  "percMul": 0         // 百分比乘数
}
```
**注意**：不含 `speed`（产量/秒），这是计算后的中间值，不存储。

### run.caps（上限数组）
```json
{
  "id": "food",     // 资源标识符（也包含人口类型如 "unemployed", "farmer"）
  "value": 1980     // 上限值
}
```

### SettingsStore.difficultyMode
- `0` = 普通（乘数 1x）
- `1` = 困难（乘数 1.5x）
- `2` = 极难（乘数 2x）

用于敌人军队数量的难度调整。

## 4. 静态配置数据（不可从 Store 获取）

以下数据是 webpack 模块内的局部变量，**不暴露在任何 Store 上**：

| 数据 | 内容 | helper.js 中对应 |
|------|------|-------------------|
| buildings 定义 | 所有建筑的 id/cat/age/cap/req/gen | `var buildings = [...]` (~9000行) |
| tech 定义 | 所有科技的 id/age/req/cost | `var tech = [...]` (~5000行) |
| units 定义 | 所有兵种的 id/attack/defense/category/order/type | `var units = [...]` (~3000行) |
| factions 定义 | 所有阵营的 army/gen/relationship/commercial/alliance | `var factions = [...]` (~3000行) |
| locations 定义 | 所有地点的 army/gen/level | `var locations = [...]` (~3000行) |
| spells 定义 | 所有祈祷/法术的 id/req/gen | `var spells = [...]` (~3000行) |
| i18n 翻译表 | 英文 UI 文本 | `var i18n = {en: {...}}` (~22000行) |

这些数据必须通过**静态 JSON 文件导入**到插件中。

## 5. React Fiber 访问路径

```js
// 获取 MainStore
const root = document.querySelector('#root');
const key = Object.keys(root).find(k => k.startsWith('__reactContainer$'));
const container = root[key];
const MainStore = container.stateNode.current.child.memoizedProps.MainStore;

// 获取元素上的 React Fiber 数据（用于读取 key）
const fiberKey = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
const fiber = el[fiberKey];
// fiber.key → React key
// fiber.return → 父级 fiber
// fiber.index → 同级索引
```

## 6. UI 框架

- **CSS**: Tailwind CSS（`dark:` 前缀支持暗色主题）
- **Tooltip**: Tippy.js（React 封装），使用 Popper.js 定位
- **图标**: SVG inline（通过 `@heroicons/react` 风格的 path 数据）
- **动画**: Headless UI Transition
- **Tab 系统**: 自定义实现，主 Tab `#main-tabs` + 子 Tab `div[role="tablist"]`

## 7. 游戏 Tick 机制

- 主循环间隔：`intervalMs = 250ms`
- 每 tick 更新：资源产量计算、建筑产出、人口消耗、军队行动等
- 市场交易使用 Web Worker（`MarketStore.workerInstanceStocks`）
- Service Worker 用于离线缓存（PWA 支持）
