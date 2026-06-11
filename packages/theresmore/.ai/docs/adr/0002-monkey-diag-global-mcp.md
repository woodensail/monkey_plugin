# monkey-diag MCP Server 全局化与通用化改造

monkey-diag MCP Server 原为 Theresmore 油猴插件的调试工具，通过 WebSocket 接收浏览器日志暴露给 LLM。决定将其从项目内（`packages/mcp-server/`）迁移到全局（`~/.claude/mcp-servers/monkey-diag/`），并支持通用前端项目调试。

**理由**：原设计依附于 vite-plugin-monkey 的油猴脚本构建体系，非油猴项目无法使用。全局化后任意前端项目只需注入一个 `diag.js` 即可利用相同的调试链路。MCP server 常驻后台，不依赖项目启动。

**关键变化**：
- MCP server 迁至 `~/.claude/mcp-servers/monkey-diag/`
- 工具名称统一 `diag_` 前缀：`diag_capture`、`diag_recent_logs`、`diag_get_injection_code`
- 新增 `templates/diag-log.js`（纯 JS 核心注入代码）和 `templates/userscript.js`（油猴脚本骨架）
- 新增 `/monkey-diag` command，提供面向人类的使用说明书
