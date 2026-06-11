# Monkey Plugin — AI 协作规范

## 1. 核心原则：先分析，再修改

### 报错排查（硬性要求）
当用户报告 bug/异常/功能不工作时：
1. **不得直接改代码**，必须先分析日志确定根因
2. 查看现有日志输出（`console.log` 等），定位问题
3. 若日志不足，通过注入 `diagLog()` 诊断代码获取更多信息（见第 4 节）
4. 给出分析结论后，再提修改方案

### 功能增强（有条件要求）
当用户要求新增或改进功能时：
- 如果改动涉及**核心数据流**（资源读取、Store 操作、游戏状态修改）→ 先阅读现有代码做影响分析，理解实现后再动手
- 纯新增功能（新模块、新 UI 组件）→ 可直接实现

### 配置/数据修改（免检）
修改 `data/*.json`、`vite.config.js` 等配置类文件，无需日志分析。

## 2. 架构约束

```
packages/<script-name>/
  ├── src/
  │   ├── index.js          # 入口，调度所有功能模块
  │   ├── core/             # 核心引擎（Store 访问、资源读取、导航判断等）
  │   ├── features/         # 功能模块（每个独立功能一个文件）
  │   ├── utils/            # 工具函数（纯函数、无副作用）
  │   └── data/             # 静态配置（JSON 文件）
  └── .ai/
      ├── CONTEXT.md        # 领域术语表
      └── docs/             # 架构文档、ADR
```

- 新功能放在 `features/` 下
- 工具函数放在 `utils/` 下（纯函数，无 Store/DOM 依赖）
- 数据定义放在 `data/` 下（JSON 格式）
- 文件超过 300 行考虑拆分

## 3. 代码规范

1. **命名**：变量/函数用 camelCase，常量用 `UPPER_SNAKE_CASE`
2. **导出**：用 `export function` / `export const`，不用 `export default`
3. **日志前缀**：统一用 `[插件名]` 前缀，如 `[Theresmore Plugin]`、`[AutoJob]`
4. **注释**：功能模块开头加 JSDoc 职责说明（@module/@param/@returns），关键算法加行注释
5. **错误处理**：入口 tick 函数用 `try-catch` 包裹，关键操作失败时 `console.error`
6. **文件组织**：每个文件只导出紧密相关的功能，不超过 300 行

## 4. 浏览器日志调试（monkey-diag）

项目通过全局 MCP 工具 `monkey-diag` 进行浏览器诊断调试。使用前可手动调用 `/monkey-diag` command 查看完整说明。

### MCP 工具

| 工具 | 用途 |
|---|---|
| `diag_capture` | 等待 `[DIAG-START]` ~ `[DIAG-END]` 标记间的日志 |
| `diag_recent_logs` | 获取最近 N 条日志，不依赖标记 |
| `diag_get_injection_code` | 获取 `diag-log.js` / `userscript.js` 模板代码 |

### 调试流程（油猴脚本，如 Theresmore）

1. 在代码中插入 `diagLog('[DIAG-START] label')` 和 `diagLog('[DIAG-END] label')` 包裹待观察的代码段
2. Vite HMR 推送或手动刷新页面触发执行
3. 调用 `diag_capture` 等待日志返回
4. AI 分析日志确定根因，修改代码，移除诊断代码

```js
// 示例：
diagLog('[DIAG-START] resource-timer-check');
diagLog('panel rows:', rows.length);
diagLog('first row data:', resource);
diagLog('[DIAG-END] resource-timer-check');
```

### 调试流程（纯 JS — 非油猴项目）

1. 调 `diag_get_injection_code` 获取 `diag-log.js` 模板
2. 将代码注入到目标页面（`<script>` / `import` / Console evval）
3. 在关键位置添加 `diagLog()` 调用
4. 刷新页面 → 调 `diag_capture` 捕获

### 注意事项

- `diagLog` 仅在主动调试时使用，生产日志用普通 `console.log`
- 调试完成后**必须移除** `diagLog` 相关代码，避免遗留 WS 连接
- 日志通过 `ws://localhost:19520` 明文传输，仅限本地开发

## 5. 文档同步

- 引入新术语时，如有包级 `.ai/CONTEXT.md`，同步更新术语表
- 修改核心数据流（Store 访问、资源读取）时，更新对应包 `.ai/docs/` 下的架构文档
- 出现符合三条件的架构决策时创建 ADR（难以逆转、缺上下文会困惑、有真实取舍）
- AI 发现 CLAUDE.md 中的约定有改进价值时主动提醒

## 6. 背景上下文

- **Monorepo 结构**：根目录存放全局配置，各游戏脚本在 `packages/<name>/` 下独立开发
- **构建工具**：Vite + vite-plugin-monkey，`pnpm dev:<name>` 热更新开发
- **已有文档**：theresmore 包下有 `.ai/CONTEXT.md` 术语表和架构文档，改该包代码前建议先阅读
- **已放弃的包**：`heart-of-creation` 已被放弃，无需为其编写文档或进行修改
