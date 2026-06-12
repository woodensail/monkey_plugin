# 自动平衡算法（Auto Balance Workers）

## 概述

自动平衡算法是一个贪心分配算法，每次 tick 从零出发全量重算，将可用人口分配到各工种，目标是先消除赤字（资源倒退）、再平衡满仓时间。

## 数据流

```
tick()
  └─ evaluate()
       ├─ computeMarginalProduction()  → 各工种边际产出 { popType: { resId: value } }
       ├─ getPopulationState()         → 当前人口分配 { workers[], unemployed }
       ├─ greedyAllocate()             → 理想分配 { popType: targetCount }
       └─ applyAllocation()            → 通过 PopulationStore.updatePopulation 写入
```

## 边际产出计算（`computeMarginalProduction`）

直接从游戏 Store 的 `run.modifiers` 读取 modifier 数据，复用游戏引擎公式：

```
total = base_value × pop_count
for each modifier:
  perc  → total += total × value/100（复利）
  flat  → total += value

marginal = base_value × Π(1 + perc/100) + Σ(flat)
```

`POP_TYPE_BASES` 数组直接提取自游戏源码（main.js `Be` 数组），定义了 16 种人口的基础产值。详见下述附表。

### 人口类型 → 产物映射

| 人口类型 | 基础产值 |
|---|---|
| farmer | food +1.6 |
| fisher | food +3.4 |
| lumberjack | wood +0.7 |
| quarryman | stone +0.6 |
| miner | copper +0.5, iron +0.3 |
| artisan | gold +0.5, tools +0.3 |
| merchant | gold +3 |
| trader | gold +6 |
| breeder | cow +0.2, horse +0.1 |
| carpenter | building_material +0.3, wood -3, stone -1.5, tools -0.5 |
| steelworker | steel +0.4, copper -1, iron -0.5 |
| professor | crystal +0.06 |
| supplier | supplies +0.4, food -2, cow -0.2 |
| alchemist | saltpetre +0.7 |
| natro_refiner | natronite +1, saltpetre -0.5 |
| harvester | copper +1, iron +1 |

## 人口分配（`greedyAllocate`）

### 输入

- `marginal`: 边际产出表（如 `{ farmer: { food: 1.6 }, lumberjack: { wood: 0.7 }, quarryman: { stone: 0.6 } }`）
- `popState`: 当前人口状态（各工种当前人数 + cap）

### 算法骨架

```
1. 计算基线速率（baseline）
   = 当前 DOM speed - 所有工人边际贡献之和
   → 模拟"一个工人都不分配"时的净速率

2. 从基线出发，模拟分配

3. 贪心循环
   while 有剩余工人:
     Phase 1: 修复赤字
     Phase 2: 平衡满仓时间
```

### 基线速率（baseline）

核心思路：**每次 tick 全量重算，游戏当前速率 = baseline + 边际贡献之和**。

```
baseline[resId] = currentSpeed[resId] - Σ(marginal[popType][resId] × count[popType])
```

这样每 tick 从零出发，不会累积上一轮的分配偏差。游戏状态的变化（建筑 buff、科技解锁、消耗变化）自然体现在 `currentSpeed` 中，不影响分配计算的一致性。

### Phase 1：修复赤字（Deficit Repair）

**目标**：所有资源的 `simRate >= 0`（不再倒退）。

**条件**：`simRate < 0` 且 `current < max`（未满仓）。

**策略**：对赤字资源按 TTE（Time To Empty = `current / |rate|`）升序排序，逐资源击破——**TTE 最短的最先处理**，因它最危险。

```
deficits = [{ resId, tte }]  排序 by tte ASC
for each deficit:
  为该资源 findBestFor（边际产出最大的工种）
  若找到符合条件的工种，分配一人，break
```

处理完一个赤字后，因 `simRates` 已更新，下一个 while 循环迭代可能已不存在该赤字。

### Phase 2：平衡满仓时间（即本文核心——nextTTF）

**目标**：在无赤字的前提下，使各资源的满仓时间（TTF）尽量平衡。

**条件**：`current < max` 且 `max !== Infinity`（未满仓且有上限）。

**策略**：对每个未满仓资源，计算 **nextTTF**——假设再分配一个工人的预期满仓时间。选择 nextTTF 最大的资源进行分配。

#### nextTTF 定义

```
nextTTF[resId] = remaining / (currentSimRate + bestMarginal[resId])

其中：
  remaining[resId] = max - current
  bestMarginal[resId] = 该资源的最佳工种边际产出
  currentSimRate[resId] = 当前模拟速率（含已分配工人的贡献）
```

#### 与旧算法（原始 TTF）的对比

| 维度 | 原始 TTF（当前代码） | nextTTF（新算法） |
|---|---|---|
| 公式 | `remaining / currentSimRate` | `remaining / (currentSimRate + bestMarginal)` |
| 未分配工人的资源 | TTF = Infinity（占比不可比） | nextTTF = `remaining / bestMarginal`（有限值） |
| 振荡问题 | ✅ **有振荡**——每 tick 两个 Infinity 资源竞争，轮流拿人 | ✅ **无振荡**——nextTTF 因 `remaining` 的变化而自然偏向下一个资源 |
| 多工人分配 | 先平铺所有资源各一，再按有限 TTF 排序 | 天然按 `remaining / marginal` 比例分配 |

#### 为什么 nextTTF 消除振荡

**1 个剩余工人的情况**：

每个 tick，所有资源从 baseline（simRate=0）出发。对两个候选资源 A 和 B：

- nextTTF_A = remaining_A / marginal_A
- nextTTF_B = remaining_B / marginal_B

若上一 tick 分配给了 A，则这一 tick 有：
- remaining_A 减少（因 A 被生产了 1 秒，current 上升）
- remaining_B 不变

→ nextTTF_B > nextTTF_A → 分配给 B

**但** 实际因为 A 和 B 的 capacity 相近，remaining_A 和 remaining_B 差值很小，nextTTF 的主要差值来自 marginal。一旦 marginal 确定，**分配结果稳定**。这就是消除振荡的核心：不再有两个资源同时 TTF=Infinity 需要打破平局，每个资源的 nextTTF 是 unique 的有限值。

**多人多资源的情况**：

算法天然形成按 `remaining/marginal` 比例分配的趋势。因为每分配一个人给某资源，该资源的 nextTTF 就会因 `currentSimRate` 上升而下降，使其他资源的 nextTTF 相对变大，从而实现负载均衡。

#### 算法伪代码

```
function getNextTTFList(simRates, resourceState, marginal, allocation, workers):
  result = []
  for each (resId, state) in resourceState:
    if EXCLUDED_RESOURCES.has(resId) → continue
    if state.current >= state.max      → continue（已满仓）
    if state.max === Infinity           → continue（无上限）
    
    bestType = findBestFor(resId)       # 该资源的最佳产出工种
    if !bestType → continue
    
    bestM = marginal[bestType][resId]   # 边际产出值
    if bestM <= 0 → continue            # 对产能无贡献
    
    currentRate = simRates[resId] ?? 0
    nextRate = currentRate + bestM
    remaining = state.max - state.current
    
    # 超过上限后 nextTTF 无意义（实际运算中几乎不会触发）
    nextTTF = nextRate > 0 ? remaining / nextRate : Infinity
    
    result.push({ resId, nextTTF, popType: bestType })
  
  # 按 nextTTF 降序排序：nextTTF 越大的越优先
  result.sort((a, b) => {
    if (a.nextTTF === Infinity && b.nextTTF === Infinity) return 0
    if (a.nextTTF === Infinity) return -1
    if (b.nextTTF === Infinity) return 1
    return b.nextTTF - a.nextTTF
  })
  return result
```

注意：`getNextTTFList` / `getWeightedNextTTFList` 每次返回的是当前状态下（含已分配工人）的资源的 nextTTF，`findBestFor(resId)` 在全局 allocation 限制下选人（不超过 cap）。

### Phase 2 策略模式

自动平衡支持两种 Phase 2 策略模式，可通过设置面板或 `cycleStrategy()` 运行时切换。

#### 方案 A（默认）：稀缺加权 nextTTF

**动机**：纯 nextTTF 模式下，若多个资源的 `remaining/marginal` 相近，工人会平均分配。当各资源存量差距较大时（如木头 2% 而石头 20%），平均分配无法让低存量资源快速脱离危险线。

**改进**：在 nextTTF 基础上乘以稀缺权重 `f(current/max)`：

```
effective_nextTTF = nextTTF × f(current/max)
```

其中 `f(x)` 是指数衰减函数：

```
f(x) = e^{-5x}
```

存量 0% 时权重为 1（无衰减），存量 50% 时权重 ≈ 0.082（大幅衰减），存量 100% 时权重 ≈ 0.0067（几乎归零）。

**效果**：存量低的资源的 effective nextTTF 相对更大（因衰减更少），工人优先填补低存量资源。当存量差距缩小后，各资源的权重趋于接近，回归 nextTTF 平衡。与效用最大化策略使用了相同的 `e^{-5x}` 函数，但这里是作为 nextTTF 的乘数权重而非直接作为效用增益。

#### 方案 B：效用最大化（Utility Maximization）

**动机**：不通过 TTF 间接比较，直接从当前存量出发计算每个工种分配一人的边际效用增益。

**定义**：边际效用函数 `MU(x) = e^{-5x}`，其中 `x = current / max`。

每个工种 `p` 的效用增益为：

```
gain(p) = Σ_j marginal[p][j] × MU(current_j / max_j)
```

分配 `gain(p)` 最大的未满 cap 工种一人。

**关键特性**：

- 存量低的资源 `MU` 大 → 生产它的工种 gain 大 → 优先分配
- 消耗类边际（如 carpenter -3 wood）对 gain 为负贡献 → 低存量时自动回避
- 不依赖 simRate，仅依赖当前存量和边际产出
- MU 将不同资源的存量统一量纲，跨资源可比

**与 nextTTF 族的差异**：

| 维度 | nextTTF（含方案 A） | 效用最大化（方案 B） |
|---|---|---|
| 核心比较量 | 预期满仓时间 | 边际效用 × 产出 |
| 存量处理 | 间接通过 remaining/rate 或权重 | 直接通过 MU(current/max) |
| 消耗型工种 | 依赖 Phase 1 兜底 | 自动被低 MU 抑制 |
| Tick 内变化 | simRate 随分配变化 | gain 不变（跨 tick 才变） |
| 平衡速度 | 较快（"同时满仓"导向） | 较慢（"先填最空"导向） |

#### 策略配置

策略模式保存在 `localStorage`（key: `theresmore-plugin:auto-balance-strategy`），重启后自动恢复。

- `cycleStrategy()` — 轮流切换策略模式
- `getStrategy()` — 获取当前模式 ID
- `getStrategyLabel()` — 获取当前模式中文名
- `setStrategy(mode)` — 手动指定模式
- `getStrategies()` — 获取所有可选模式列表

### 算法边界条件

1. **所有工人已达 cap** → `findBestFor` 返回 null → `didAllocate = false` → 循环终止
2. **无赤字且所有资源已满仓** → Phase 2 列表为空 → 循环终止
3. **某资源的唯一产出工种被扣满 cap** → 该资源跳过
4. **`remaining = 0`**（刚好满仓）→ 该资源跳过

### 应用分配（`applyAllocation`）

将 `greedyAllocate` 的理想分配写入游戏 Store：
1. 计算 delta = target - current（按 delta 升序排序，先减后增）
2. 通过 `PopulationStore.updatePopulation(popType, targetCount, delta)` 逐个设置
3. 重新读取实际生效后的状态（游戏可能因为总容量截断）

## 节流

`tick()` 函数由 `index.js` 单循环驱动，内部按 `BALANCE_INTERVAL = 1000ms` 节流。

## 已知限制

1. **排他资源**：`research`, `faith`, `mana`, `luck`, `fame` 在 `EXCLUDED_RESOURCES` 中硬编码排除，不会参与自动分配
2. **无上限资源**：`max === Infinity` 的资源跳过（如某些无限增长的资源）
3. **多产物工种**：`findBestFor` 按单一资源的最优边际选择工种，不能考虑工种同时产出/消耗多种资源的综合效益
4. **无开销约束**：不考虑工种本身消耗（如 carpenter 消耗 wood/stone），因为消耗体现在 baseline 中
