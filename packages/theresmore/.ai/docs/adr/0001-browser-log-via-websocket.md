# AI 通过 WebSocket 读取浏览器日志

调试油猴脚本时，AI 需要读取浏览器的运行时 console 日志来确定问题根因。由于不限定浏览器（Chrome/Firefox/Safari）且希望零启动配置，选择了油猴脚本主动 WebSocket 推送到本地 MCP Server 的方案，而非 Chrome DevTools Protocol（CDP）。

**关键约定**：
- MCP 启动时在 `ws://localhost:19520` 监听
- 脚本通过 `diagLog()` 函数输出诊断日志（区别于普通 `console.log`）
- 以 `[DIAG-START]` 和 `[DIAG-END]` 标记包裹一次诊断会话
- MCP 维护环形缓冲区，收到 `[DIAG-END]` 标记后截取完整日志推送给 LLM
