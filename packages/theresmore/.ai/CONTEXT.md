# Theresmore 油猴插件

Theresmore 游戏的 Tampermonkey 辅助脚本，提供资源计时器和敌人信息增强显示功能。

## 术语

**MainStore**:
游戏的全局 MobX observable store，通过 React Fiber 的 `__reactContainer$` 可访问。
_避免使用_: 全局状态、gameState

**run**:
MainStore 下的子对象，存储当前游戏存档的运行时数据（资源量、建筑状态、军队等）。
_避免使用_: gameData、saveData

**静态配置**:
游戏的建筑/科技/兵种/阵营等定义数据，硬编码在 webpack 模块内，Store 不可达，需通过 JSON 文件导入。
_避免使用_: 游戏数据（歧义）

**TTF (Time To Full)**:
资源从当前量到达上限所需的时间，基于当前产量计算。
_避免使用_: 倒计时

**TTZ (Time To Zero)**:
资源从当前量耗尽所需的时间（当产量为负时）。

**React Key**:
React Fiber 中元素的 key 属性，helper.js 通过向上遍历 Fiber 树获取 key 来识别 DOM 元素对应的游戏实体。
_避免使用_: 元素 ID

**keyGen**:
生成/解析 React key 的工具，封装了各游戏实体类型的前缀约定。

**tick**:
游戏主循环的一次执行（250ms 间隔），更新资源产量、建筑产出等。

## 关系

- **MainStore** 包含 **run**（运行时数据）和多个子 Store（如 SettingsStore、ResourcesStore）
- **静态配置** 定义了建筑/科技的 req（需求）和 gen（产出），**run** 中只存储已建造/已研究的实例状态
- **TTF** 计算依赖 **run** 的 current/max + DOM 解析的 speed
- **keyGen** 依赖 React Key 的前缀规则来识别实体类型

## 歧义记录

- "资源" 曾同时指资源类型定义（静态配置）和资源实例状态（run.resources）— 已决议：前者称"资源定义"，后者称"资源状态"
- "配置数据" 可能指游戏设置（SettingsStore）或静态定义（buildings/tech 等）— 已决议：前者称"游戏设置"，后者称"静态配置"
