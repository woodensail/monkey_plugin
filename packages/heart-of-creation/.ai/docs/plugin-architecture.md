# HOC 插件架构文档

## 文件结构

```
src/
├── index.js                    # 入口：初始化流程 + 注册中心
│
├── core/
│   └── game-data.js            # 游戏数据访问层（Store 的领域封装）
│
├── features/
│   ├── autojob.js              # 智能工人调度
│   ├── plugin-settings.js      # 设置面板 + 中央配置管理
│   └── ...                     # 后续模块放这里
│
├── data/                       # 静态配置（JSON）
│   └── ...                     # 后续需要时新建
│
└── utils/                      # 纯工具函数
    └── ...                     # 后续需要时新建
```

## 模块契约

每个 Feature 模块统一导出的接口：

```js
// 开关型模块（有启用/禁用状态）
export function enable()          // 启用
export function disable()         // 禁用
export function toggle()          // 切换，返回 boolean
export function isEnabled()       // 查询，返回 boolean

// 被动渲染型模块（无开关，每次 tick 无条件执行）
export function tick()            // 每帧执行
```

**原则：**
- 模块不自行持久化状态。持久化通过 `plugin-settings` 的中央配置统一管理
- 模块不直接操作 Store。数据访问通过 `core/game-data.js`
- 模块不操作 DOM（除非必要，如注入 UI 元素）
- 每个模块独立文件，不超过 300 行

## 核心 API 参考

### core/game-data.js

Store 初始化 + 所有游戏数据读取和写入的领域封装。

```js
// ========== 初始化 ==========
await game.init()
// 返回 boolean，成功后才能继续

// ========== 基础访问 ==========
getState()        // 原始 Store 快照（需逃逸时用）
subscribe(fn)     // 订阅状态变化，返回 unsubscribe

// ========== 资源 ==========
getResource(id)           // { amount, isUnlocked, production, consumption, netChange }
getResourceAmount(id)     // number
getResourceCap(id)        // number（上限，0=无上限）
getResourceNetRate(id)    // production - consumption
getResourceIds()          // 所有已解锁且有上限的资源 ID 列表
getResourceCaps()         // { [resId]: cap }

// ========== 建筑 & 工位 ==========
getBuildings()              // { [bId]: { count, jobSlots } }
getBuilding(id)             // 单个建筑对象
getBuildingCount(id)        // 建筑数量
getBuildingSignature(state) // 用于缓存失效检测的签名

// ========== 工人操作 ==========
getIdleWorkers()          // 当前空闲工人数
getTotalPopulation()      // 总人口数
assignWorker(bId, idx)    // 分配一个工人到指定工位
unassignWorker(bId, idx)  // 撤回一个工人
recalculateProduction()   // 触发游戏生产重算

// ========== 游戏状态 ==========
getCurrentDay()           // 当前游戏日
```

### 关于 getState() 的使用边界

`getState()` 是核心层提供的逃逸口。以下场景允许使用：

1. 需要批量读取多个资源/建筑的字段（算法层）
2. 需要读取 `getState()` 返回的原始字段名（非领域封装覆盖到的字段）

以下场景必须使用领域方法而非 `getState()`：

1. 写入 Store（`assignWorker` / `unassignWorker`）
2. 触发游戏重算（`recalculateProduction`）
3. 订阅状态变化（`subscribe`）

## 设置面板集成

在 `index.js` 中注册开关项：

```js
// 开关型
registerToggle(
  '功能-id',          // 唯一 ID，也用于 localStorage
  '显示名称',          // 面板上的 label
  () => mod.isEnabled(),  // getter
  (enabled) => {          // setter（注：先持久化，再执行业务逻辑）
    setSetting('功能-id', enabled);
    enabled ? mod.enable() : mod.disable();
  },
  '功能说明文字'        // 面板上的 description（可选）
);

// 循环切换型（多选一）
registerCycleItem(
  '策略-id',
  '策略模式',
  () => mod.getCurrentLabel(),
  () => mod.cycle()
);
```

## 新增模块步骤

1. **在 `features/` 下创建文件**，按模块契约导出接口
2. **在 `index.js` 中注册** —— `import` + `registerToggle`
3. **如有恢复逻辑**，在 index.js 的"恢复状态"区添加 `if (getSetting(...)) mod.enable()`
4. **如有 subscribe 需求**，用 `subscribe()` 代替轮询（事件驱动）
5. **如有 DOM 类轮询需求**，在 index.js 的 `setInterval` 回调中添加；模块内部自节流

## 约定

1. **日志前缀**：统一 `[ModuleName]`
2. **JSDoc**：每个导出函数加 `@param` / `@returns` 注释
3. **配置**：硬编码参数在模块顶部 `CONFIG` 对象中
4. **Store 写入**：单次 tick 内需多次写入时，先记录 delta 再批量执行，避免中间态触发多次重渲染
5. **try-catch**：入口函数（tick / enable / onStateChange）用 try-catch 包裹，防止未捕获异常炸断主循环

## 触发路线图

当前混合触发模型：

```
▸ Zustand subscribe ──→ AutoJob（状态变化时触发评估）
▸ setInterval(100ms) ──→ 预留，待 DOM 类功能接入
```

新增功能选择触发方式的决策树：

```
功能是否需要实时响应 DOM 变化？
  ├─ 是（如 TTF 计时器、敌人信息注入）
  │   → 用 setInterval 轮询（模块内部自节流）
  └─ 否（如资源自动平衡、自动建造）
      → 用 subscribe 事件驱动（更高效）
```
