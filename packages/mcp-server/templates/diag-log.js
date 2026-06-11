/**
 * monkey-diag diagnostic log utility
 *
 * Zero-dependency diagnostic logging for frontend projects.
 * Sends logs to the monkey-diag MCP server via WebSocket (ws://localhost:19520).
 *
 * Usage:
 *   Script tag: <script src="diag-log.js"></script> → window.diagLog
 *   ESM:        import { diagLog } from './diag-log.js' (LLM 按需添加 export)
 *   Console:    复制粘贴内容到 DevTools Console 执行
 *
 * Debugging:
 *   diagLog('[DIAG-START] my-check');
 *   diagLog('some value:', someVar);
 *   diagLog('[DIAG-END] my-check');
 */
(function () {
  'use strict';

  var WS_URL = 'ws://localhost:19520';
  var ws = null;
  var wsReady = false;
  var queue = [];

  function connect() {
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
    try {
      ws = new WebSocket(WS_URL);
      ws.onopen = function () {
        wsReady = true;
        console.log('[diag] WebSocket connected');
        while (queue.length) {
          try { ws.send(queue.shift()); } catch (e) { /* ignore */ }
        }
      };
      ws.onerror = function () { /* silent */ };
      ws.onclose = function () {
        wsReady = false;
        ws = null;
        setTimeout(connect, 3000);
      };
    } catch (e) {
      console.warn('[diag] WebSocket unavailable:', e.message);
    }
  }

  function diagLog(...args) {
    var msg = args
      .map(function (a) { return typeof a === 'object' ? JSON.stringify(a, null, 2) : String(a); })
      .join(' ');

    console.log('[diag]', msg);

    if (wsReady && ws) {
      try { ws.send(msg); } catch (e) { /* ignore */ }
    } else {
      queue.push(msg);
    }
  }

  connect();

  // Expose globally: works with <script> tag or Console paste
  if (typeof window !== 'undefined') {
    window.diagLog = diagLog;
  }
})();
