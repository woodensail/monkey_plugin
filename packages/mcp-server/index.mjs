#!/usr/bin/env node

/**
 * @module monkey-diag-mcp
 *
 * MCP Server — 通过 WebSocket 接收浏览器日志，通过 MCP 协议暴露给 LLM。
 *
 * 工作流：
 *   1. LLM 在代码中注入 diagLog('[DIAG-START] xxx') / diagLog('[DIAG-END] xxx')
 *   2. 代码生效（HMR 推送 / 页面刷新 / Console 粘贴）
 *   3. 脚本日志通过 WebSocket 回传至此服务
 *   4. LLM 调用 `diag_capture` 工具等待日志完成
 *   5. 收到 [DIAG-END] 后截取完整日志返回给 LLM 分析
 *
 * 工具列表：
 *   diag_capture        — 等待 [DIAG-START] ~ [DIAG-END] 标记间的日志
 *   diag_recent_logs    — 获取最近 N 条日志（不依赖标记）
 *   diag_get_injection_code — 获取 diagLog 注入代码模板
 */

import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import { WebSocketServer } from 'ws';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// ============================================================
// 配置
// ============================================================
const WS_PORT = 19520;
const MAX_BUFFER = 10000;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES_DIR = path.join(__dirname, 'templates');

// ============================================================
// 状态
// ============================================================
let wss = null; // WebSocketServer 实例，用于客户端追踪

// ============================================================
// 环形缓冲区
// ============================================================
const buffer = [];

/** 当前缓冲区中最后一个 [DIAG-START] 的索引，-1 表示无 */
let diagStartIdx = -1;

/** 当前缓冲区中最后一个 [DIAG-END] 的索引，-1 表示无 */
let diagEndIdx = -1;

/** 等待 diag_capture 的 resolve 回调 */
let pendingResolve = null;
let pendingTimer = null;

// ============================================================
// 缓冲区操作
// ============================================================

function addEntry(text) {
  const entry = { ts: Date.now(), text };
  buffer.push(entry);

  // 环形缓冲：移除最旧
  if (buffer.length > MAX_BUFFER) {
    const removed = buffer.shift();
    if (diagStartIdx > 0) diagStartIdx--;
    if (diagEndIdx > 0) diagEndIdx--;
  }

  const idx = buffer.length - 1;

  // 检测标记
  if (text.includes('[DIAG-START]')) {
    diagStartIdx = idx;
    diagEndIdx = -1; // 等待新的 END
  }

  if (text.includes('[DIAG-END]') && diagStartIdx >= 0) {
    diagEndIdx = idx;
    flushDiag();
  }
}

/**
 * 提取 diag 日志（START ~ END 或 START ~ 当前）
 */
function extractDiag() {
  if (diagStartIdx < 0) return null;

  const end = diagEndIdx >= 0 ? diagEndIdx + 1 : buffer.length;
  const logs = buffer
    .slice(diagStartIdx, end)
    .map((e) => e.text)
    .join('\n');

  return { logs, complete: diagEndIdx >= 0 };
}

/**
 * 获取运行时的超时提示消息（根据当前状态动态生成）
 */
function getTimeoutMessage() {
  const hasClients = wss && wss.clients && wss.clients.size > 0;
  const bufferSize = buffer.length;

  if (!hasClients && bufferSize === 0) {
    return (
      '[diag-mcp] ⏱️ 超时：未收到任何诊断日志\n' +
      '诊断：浏览器未连接 WebSocket\n' +
      '建议：\n' +
      '1. 确认浏览器打开了目标页面\n' +
      '2. 确认注入的 diagLog 代码已生效（刷新页面 / HMR 推送）\n' +
      '3. 等待几秒后重试，diagLog 会自动重连 WebSocket'
    );
  }

  if (hasClients && bufferSize === 0) {
    return (
      '[diag-mcp] ⏱️ 超时：已连接但未收到任何消息\n' +
      '诊断：浏览器 WebSocket 已连接，但未收到 diagLog 输出\n' +
      '建议：\n' +
      '1. 检查 diagLog() 是否被调用（代码是否已执行？）\n' +
      '2. 确认注入的 diagLog 代码在目标代码之前加载\n' +
      '3. 在 DevTools Console 手动输入 window.diagLog("test") 测试'
    );
  }

  if (bufferSize > 0 && diagStartIdx < 0) {
    return (
      `[diag-mcp] ⏱️ 超时：已收到 ${bufferSize} 条消息，但未检测到 [DIAG-START] 标记\n` +
      '诊断：代码在输出日志，但没有包裹 [DIAG-START] / [DIAG-END]\n' +
      '建议：\n' +
      '1. 确认 diagLog 调用使用正确的标记格式\n' +
      '2. 先用 diag_recent_logs 查看已有日志内容\n' +
      '3. 如果想捕获当前所有日志，添加 [DIAG-START] 标记后刷新页面重试'
    );
  }

  if (diagStartIdx >= 0 && diagEndIdx < 0) {
    return (
      `[diag-mcp] ⏱️ 超时：已检测到 [DIAG-START]，等待 [DIAG-END] 中（缓冲区共 ${bufferSize} 条消息）\n` +
      '诊断：START 标记已收到，但 END 标记迟迟未到\n' +
      '建议：\n' +
      '1. 检查 [DIAG-END] 对应的代码分支是否被执行\n' +
      '2. 如果代码路径可能不完整，diag_capture 会返回已收到的部分日志\n' +
      '3. 考虑增加更多 diagLog 调用以确认代码执行路径'
    );
  }

  // 保底
  return (
    '[diag-mcp] ⏱️ 超时：未收到完整的诊断日志\n' +
    '请确认：\n' +
    '1. 已通过热更新将含 diagLog 的代码推送到浏览器\n' +
    '2. 浏览器已打开游戏页面且脚本已执行\n' +
    '3. 脚本能正常连接 ws://localhost:' + WS_PORT
  );
}

/**
 * 将完整的 diag 日志推送回等待的 LLM 调用
 */
function flushDiag() {
  if (!pendingResolve) return;

  const result = extractDiag();
  if (!result || !result.complete) return;

  clearTimeout(pendingTimer);
  pendingTimer = null;
  const resolve = pendingResolve;
  pendingResolve = null;
  resolve(result.logs);
}

/**
 * 等待一次完整的 diag 会话
 */
function waitForDiag(timeout) {
  return new Promise((resolve) => {
    // 检查是否已有完整会话
    const existing = extractDiag();
    if (existing && existing.complete) {
      return resolve(existing.logs);
    }

    pendingResolve = resolve;

    pendingTimer = setTimeout(() => {
      pendingTimer = null;
      const resolve = pendingResolve;
      pendingResolve = null;

      // 超时：返回动态诊断信息
      const partial = extractDiag();
      if (partial) {
        resolve(partial.logs + '\n\n' + getTimeoutMessage());
      } else {
        resolve(getTimeoutMessage());
      }
    }, timeout);
  });
}

// ============================================================
// 模板文件读取
// ============================================================

function readTemplate(name) {
  const filePath = path.join(TEMPLATES_DIR, name);
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch (e) {
    return null;
  }
}

// ============================================================
// WebSocket 服务
// ============================================================

function startWsServer() {
  wss = new WebSocketServer({ port: WS_PORT });

  wss.on('listening', () => {
    console.error(`[diag-mcp] ✅ WebSocket 已就绪 ws://localhost:${WS_PORT}`);
  });

  wss.on('connection', (ws) => {
    console.error('[diag-mcp] 🔗 浏览器已连接');

    ws.on('message', (data) => {
      const text = data.toString();
      addEntry(text);
    });

    ws.on('close', () => {
      console.error('[diag-mcp] 🔌 浏览器已断开');
    });

    ws.on('error', (err) => {
      console.error('[diag-mcp] ⚠️ WS 连接异常:', err.message);
    });
  });

  wss.on('error', (err) => {
    console.error('[diag-mcp] ❌ WS 服务异常:', err.message);
    if (err.code === 'EADDRINUSE') {
      console.error(`[diag-mcp] 端口 ${WS_PORT} 已被占用，请检查是否有其他进程在使用`);
    }
  });

  return wss;
}

// ============================================================
// MCP 服务
// ============================================================

const server = new Server(
  {
    name: 'monkey-diag',
    version: '0.2.0',
  },
  {
    capabilities: {
      tools: {},
    },
  },
);

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'diag_capture',
      description:
        '等待浏览器回传诊断日志。在执行 diagLog() 的代码中，先用 [DIAG-START] 和 [DIAG-END] 标记包裹待观察的代码段，然后调用此工具等待结果。' +
        '收到 [DIAG-END] 标记后返回两标记间的完整日志。超时则根据运行时状态返回诊断提示。' +
        '\n\n' +
        '使用流程：\n' +
        '1. 在目标代码中插入 diagLog("[DIAG-START] label") 和 diagLog("[DIAG-END] label") 包裹待观察的代码段\n' +
        '2. 热更新推送到浏览器，或刷新页面触发脚本执行\n' +
        '3. 调用此工具，阻塞等待日志返回\n' +
        '4. 分析返回的日志定位问题\n' +
        '\n' +
        '在项目是油猴脚本时，diagLog() 已内置（如 theresmore 包）。' +
        '在普通前端项目中，先调用 diag_get_injection_code 获取注入代码。' +
        '如果不确定是否需要标记包装，先用 diag_recent_logs 查看实时日志。',
      inputSchema: {
        type: 'object',
        properties: {
          timeout: {
            type: 'number',
            description: '等待超时（毫秒），默认 30000（30 秒）',
            default: 30000,
          },
        },
      },
    },
    {
      name: 'diag_recent_logs',
      description:
        '获取最近收到的浏览器日志（不依赖 [DIAG-START] / [DIAG-END] 标记）。' +
        '用于了解脚本运行状态，或在调用 diag_capture 前确认代码是否已执行。' +
        '\n\n' +
        '典型使用场景：\n' +
        '- 调 diag_capture 超时后，调此工具确认缓冲区是否有消息\n' +
        '- 想快速看最新几条日志，不需要标记包装\n' +
        '- 确认 diagLog 是否正常执行（看是否有输出）',
      inputSchema: {
        type: 'object',
        properties: {
          count: {
            type: 'number',
            description: '返回最近几条日志，默认 20',
            default: 20,
          },
        },
      },
    },
    {
      name: 'diag_get_injection_code',
      description:
        '获取 monkey-diag 的浏览器端注入代码模板。返回两个文件的内容：' +
        'diag-log.js（核心：WebSocket 连接 + diagLog 函数，纯 JS 零依赖）' +
        '和 userscript.js（油猴脚本骨架）。' +
        '\n\n' +
        '使用方式：\n' +
        '1. LLM 调用此工具获取两个模板文件内容\n' +
        '2. 根据项目类型决定注入方式：\n' +
        '   a. 纯 JS 模式：将 diag-log.js 放到项目中，在入口加 <script src="..."> 或 import\n' +
        '   b. 油猴模式：将 diag-log.js 的代码合并到 userscript.js 中，输出为 .user.js\n' +
        '3. 在需要诊断的位置添加 diagLog() 调用\n' +
        '4. 刷新页面 → 调 diag_capture 捕获\n' +
        '\n' +
        '注意：此工具仅在需要注入代码时调用，不是常规调试流程的必需步骤。' +
        '已有 diagLog() 的项目（如 theresmore 油猴脚本）无需调用。',
      inputSchema: {
        type: 'object',
        properties: {},
      },
    },
  ],
}));

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  switch (name) {
    case 'diag_capture': {
      const timeout = args?.timeout ?? 30000;
      const logs = await waitForDiag(timeout);
      return {
        content: [{ type: 'text', text: logs }],
      };
    }

    case 'diag_recent_logs':
    case 'get_recent_logs': {
      // get_recent_logs 是旧名，保留向后兼容
      const count = args?.count ?? 20;
      const recent = buffer.slice(-count);
      if (recent.length === 0) {
        return {
          content: [
            { type: 'text', text: '(暂无日志记录，请确认浏览器已连接 WebSocket)' },
          ],
        };
      }
      return {
        content: [
          {
            type: 'text',
            text: recent.map((e) => e.text).join('\n'),
          },
        ],
      };
    }

    case 'diag_get_injection_code': {
      const diagLogContent = readTemplate('diag-log.js');
      const userscriptContent = readTemplate('userscript.js');

      const items = [];
      if (diagLogContent !== null) {
        items.push({
          type: 'text',
          text: '=== diag-log.js ===\n\n' + diagLogContent,
        });
      } else {
        items.push({
          type: 'text',
          text: '⚠️ 警告：未找到 diag-log.js 模板文件',
        });
      }

      if (userscriptContent !== null) {
        items.push({
          type: 'text',
          text: '\n\n=== userscript.js ===\n\n' + userscriptContent,
        });
      } else {
        items.push({
          type: 'text',
          text: '\n\n⚠️ 警告：未找到 userscript.js 模板文件',
        });
      }

      items.push({
        type: 'text',
        text: '\n\n=== 使用说明 ===\n\n' +
          '纯 JS 模式：将 diag-log.js 复制到项目中，在入口处引用（<script> 或 import），diagLog() 会暴露到全局。\n' +
          '油猴模式：将 diag-log.js 的内容合并到 userscript.js 的标记位置，修改 @name 和 @match，保存为 .user.js。',
      });

      return { content: items };
    }

    default:
      throw new Error(`未知工具: ${name}`);
  }
});

// ============================================================
// 启动
// ============================================================

async function main() {
  startWsServer();

  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[diag-mcp] 🚀 MCP 服务已就绪（通过 stdio 通信）');
}

main().catch((err) => {
  console.error('[diag-mcp] 💥 致命错误:', err);
  process.exit(1);
});
