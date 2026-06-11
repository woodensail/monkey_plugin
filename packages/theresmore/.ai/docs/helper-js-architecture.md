# helper.js 脚本技术文档

> 文件：`reference/helper.js`（33216行）
> 名称：Theresmore Helper 继续解锁助手
> 版本：1.1.7
> 运行方式：Tampermonkey 油猴脚本，`@run-at document-idle`，`@grant none`

## 1. 文件组成概览

```
helper.js (33216行)
├── [1-16]       UserScript 元数据头
├── [17-8962]    静态配置：buildings（建筑定义）
├── [8963-13611] 静态配置：factions（阵营定义）+ i18n（翻译表）
├── [13612-17508] 静态配置：i18n 续
├── [17509-20962] 静态配置：locations（地点定义）
├── [20963-23681] 静态配置：spells（法术/祈祷定义）
├── [23682-29158] 静态配置：tech（科技定义）
├── [29159-32320] 静态配置：units（兵种定义）
├── [32321-32401] 工具函数：translate, NumberParser, sleep, formatTime
├── [32402-32461] React 工具：getReactData, getNearestKey, getBtnIndex, getGameData
├── [32462-32608] 导航系统：页面/子页面判断，key 生成器
├── [32609-32738] 资源读取 + TTF 计算（资源面板 + Tooltip）
├── [32739-32853] 军队快捷按钮 + 自动点击器
├── [32854-33195] 敌人信息显示
└── [33196-33216] 任务注册 + 初始化
```

## 2. 功能模块详解

### 2.1 资源计时器（calculateTTF）

**作用**：在左侧资源面板每行末尾追加"距满/距空"时间显示。

**数据流**：
```
DOM 选择器找到资源行 → 解析文本得到 current/max/speed → 计算 TTF → 注入/更新 DOM
```

**DOM 选择器**：
```
资源行: #root > div > div:not(#maintabs-container) > div > div > div > table:not(.hidden) > tbody > tr
资源元素: tr > td:nth-child(1) > span（通过 React key 匹配 resource_xxx）
数值解析: td:nth-child(2) textContent split('/') → [current, max]
速度: td:nth-child(3) textContent
```

**TTF 计算逻辑**：
- `ttf`（距满）：speed > 0 且 current < max 时 → `(max - current) / speed`
- `ttz`（距空）：speed < 0 且 current > 0 时 → `current / |speed|`
- 结果通过 `formatTime()` 格式化为 `Xd Xh Xm Xs` 短格式

**注入位置**：每行第 4 列（`td[3]`），不存在则创建

### 2.2 Tooltip 倒计时（calculateTippyTTF）

**作用**：在建筑/科技/单位等的 Tooltip 弹窗中，为每个资源需求显示"预计达成时间"。

**数据流**：
```
找到 .tippy-box 内的表格 → 读取 React key (tooltip_req_xxx)
→ 解析出类型(building/tech/prayer/unit/faction) + ID + reqIndex
→ 查静态配置获取目标资源 id 和目标值
→ 读实时资源量计算 TTF → 注入/更新表格第 3 列
```

**React Key 格式**：`tooltip_req_{prefix}{id}{reqIndex}`
- `bui_farm0` → buildings 中 id=farm 的 req[0]
- `tech_wood_cutting1` → tech 中 id=wood_cutting 的 req[1]
- `pray_xxx` → spells
- `uni_xxx` → units
- `improve_xxx` → factions 的 reqImproveRelationship
- `delegation_xxx` → factions 的 reqDelegation

**特殊判断**：
- 目标值 > 资源上限 → 显示 "never"
- 目标值 ≤ 当前值 → 显示 "✅"
- 目标值 > 当前值 且 speed ≤ 0 → 显示 "never"
- 其他 → 显示 `formatTime((target - current) / speed)`

### 2.3 军队快捷按钮（addArmyButtons）

**作用**：在 Attack/Garrison/Explore 页面的每个兵种列上添加 "全部添加" / "全部移除" 按钮。

**判断条件**：当前页面 = Army + (Attack/Garrison/Explore)
**DOM 选择器**：`div.tab-container.sub-container:not(.addArmyButtonsDone)`
**按钮行为**：循环点击所有 `.btn-green.lg\:hidden`（添加）或 `.btn-red.lg\:hidden`（移除），间隔 10ms

### 2.4 自动点击器（autoClicker）

**作用**：第一时代自动点击食物/木材/石头手动按钮。

**策略**：
- food < 100 且 < max → 点食物
- wood < stone * 1.5 且 < max → 点木材
- 否则点石头（如果 < max）
- 存在模态遮罩时暂停

**状态持久化**：`localStorage` 存储 `clicker` 开关

### 2.5 敌人信息显示（showEnemyInfo）

**作用**：在 Attack 页面的敌人选择弹窗中，显示击败奖励和兵种攻防统计。

**数据流**：
```
找到模态框中的 h5 标题 → 读取 React key (enemy-xxx)
→ 匹配 factions/locations 配置获取 army + gen 定义
→ getEnemyArmy()：结合 difficultyMode 计算实际兵种数量
→ calculateEnemyStats()：按 category 汇总 attack/defense
→ countAwayArmy()：从 run.army 统计外派兵种
→ 渲染奖励信息（getEnemyGenEle）+ 攻防统计（getEnemyStatEle）
```

**敌人军队计算**：
```js
实际数量 = 基础数量 × 难度乘数(1/1.5/2) × 随机加成(1.3)
```

**攻防统计显示**：
- 5 个兵种类型：[0]=Recon, [1]=Ranged, [2]=Shock, [3]=Tank, [4]=Rider
- 克制关系：Recon→Rider→Ranged→Shock→Tank→Recon（循环克制，被克制方攻击×2）
- 外派兵标记：橙色显示被克制方加倍后的攻击力

## 3. 工具层详解

### reactUtil
```js
getReactData(el, level)  // 获取元素的 React Fiber 数据（__reactFiber$xxx）
getNearestKey(el, limit) // 向上遍历 Fiber 树找到最近的 React key
getBtnIndex(el, level)   // 获取按钮的 index 属性（用于 Tab 索引判断）
getGameData()            // 从 __reactContainer$ 获取 MainStore（有缓存）
```

### keyGen（React Key 生成/解析）
```js
_gen(prefix) → {
  key(id): 生成完整 key（prefix + id）
  id(key):  从 key 中提取 id（去除 prefix）
  check(key): 验证 key 是否匹配 prefix
}
```

所有 key 前缀：
| 前缀 | 用途 |
|------|------|
| `manual_` | 手动资源按钮 |
| `army_create_` | 军队编制 |
| `army_combat_` | 军队战斗 |
| `stock_` | 市场库存 |
| `resource_` | 资源显示 |
| `tec_` | 科技 |
| `bui_` | 建筑 |
| `population_` | 人口 |
| `fai_` | 魔法/祈祷 |
| `enemy-` | 敌人 |
| `dip_card_` | 外交卡片 |
| `tooltip_req_` | Tooltip 需求 |
| `leg_` | 遗产 |
| `ancestor_` | 先祖 |

### NumberParser
处理国际化数字格式（1,234.56 → 1234.56），支持 K（×1000）和 M（×1000000）后缀。

### formatTime
将秒数转为 `{timeShort: "2h 30m", timeLong: "2 hrs 30 min", timeValues: {days, hours, minutes, seconds}}`。

### navigation
```js
checkPage(page, subPage) // 判断当前是否在指定页面/子页面
// 通过 React key 的 btnIndex 判断（不依赖文本）
```

页面映射：
| Page | Index | SubPages |
|------|-------|----------|
| Build | 0 | City(0), Colony(1) |
| Research | 1 | Research(0) |
| Population | 2 | - |
| Magic | 3 | Spells(0), Prayers(1) |
| Army | 4 | Army(0), Explore(1), Attack(3), Garrison(4) |
| Diplomacy | 5 | - |
| Marketplace | 6 | - |

## 4. 初始化与调度

```js
setInterval(tasks.calculateTTF, 100);       // 资源面板倒计时
setInterval(tasks.calculateTippyTTF, 100);  // Tooltip 倒计时
setInterval(tasks.addArmyButtons, 100);     // 军队快捷按钮
setInterval(tasks.autoClicker, 103);        // 自动点击器
setInterval(tasks.showEnemyInfo, 100);      // 敌人信息显示
```

## 5. 已知局限

1. **硬编码配置**：buildings/tech/units/factions/locations/spells/i18n 全部硬编码，游戏更新后需手动同步
2. **DOM 选择器脆弱**：长链式选择器（如 `#root > div > div:not(#maintabs-container) > ...`）对 UI 改版极敏感
3. **性能**：5 个独立 setInterval 轮询，每 100ms 执行多次完整 DOM 查询
4. **无错误处理**：配置查找失败时静默返回，无日志提示
5. **翻译不完整**：DICT 只覆盖资源名称，敌人/建筑等用 i18n.en（英文）
