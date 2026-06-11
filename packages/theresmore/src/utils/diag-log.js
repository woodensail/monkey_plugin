/**
 * @module diag-log
 *
 * 诊断日志工具 — 通过 WebSocket 向 MCP 调试服务（ws://localhost:19520）发送诊断信息。
 * 仅在主动调试时使用，不依赖 Store/DOM，纯工具函数。
 *
 * 用法：
 *   diagLog('[DIAG-START] check-resource');
 *   diagLog('当前资源量:', resourceAmount);
 *   diagLog('[DIAG-END] check-resource');
 *
 * 配合 MCP 工具 `diag_capture` 捕获 [DIAG-START] ~ [DIAG-END] 之间的日志。
 * 调试完成后请移除 diagLog 调用（但保留本文件供后续使用）。
 */

const DIAG_WS_URL = 'ws://localhost:19520';

/**
 * WebSocket 实例 — 在模块加载时立即创建连接，避免每次 diagLog 都创建新连接。
 * 消息通过队列暂存，连接就绪后自动发送。
 */
let ws = null;
let wsReady = false;
let connected = false;

// 消息队列：连接就绪前暂存的消息
const queue = [];

/** 刷新队列：连接就绪后发送所有暂存消息 */
function flush() {
  while (queue.length) {
    const msg = queue.shift();
    try { ws.send(msg); } catch (e) { /* 静默 */ }
  }
}

/** 初始化 WebSocket 连接（模块加载时立即执行） */
function connect() {
  if (ws) return;
  try {
    ws = new WebSocket(DIAG_WS_URL);
    ws.onopen = () => {
      wsReady = true;
      if (!connected) {
        console.log('[DIAG] WebSocket 已连接');
        connected = true;
      }
      flush();
    };
    ws.onerror = () => { /* 静默 */ };
    ws.onclose = () => {
      wsReady = false;
      // 延迟重连
      setTimeout(() => { ws = null; connect(); }, 3000);
    };
  } catch (e) {
    // 浏览器不支持 WebSocket 等极端情况
    console.warn('[DIAG] WebSocket 不可用:', e.message);
  }
}

// 模块加载时立即创建连接
connect();

/**
 * 发送诊断日志到 MCP 调试服务。
 * 同时也会 console.log 输出，方便在浏览器 DevTools 中查看。
 *
 * @param  {...any} args - 日志内容，同 console.log 用法
 *
 * @example
 * diagLog('[DIAG-START] resource-timer-check');
 * diagLog('panel rows:', rows.length);
 * diagLog('[DIAG-END] resource-timer-check');
 */
export function diagLog(...args) {
  const msg = args
    .map((a) => (typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a)))
    .join(' ');

  // 始终输出到浏览器控制台
  console.log('[DIAG]', msg);

  // WS 就绪了直接发，否则入队等待
  if (wsReady && ws) {
    try { ws.send(msg); } catch (e) { /* 静默 */ }
  } else {
    queue.push(msg);
  }
}
