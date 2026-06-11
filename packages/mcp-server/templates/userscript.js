// ==UserScript==
// @name         [项目名称 — LLM 根据项目填充]
// @namespace    http://tampermonkey.net/
// @version      0.1
// @match        *://*/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

/**
 * monkey-diag 油猴脚本骨架
 *
 * 使用方式（LLM 组装）：
 *   1. 将 templates/diag-log.js 的内容粘贴到下方 "=== diagLog 实现 ===" 处
 *   2. 在 "=== 功能代码 ===" 处添加项目的业务逻辑
 *   3. 修改 @name 和 @match 匹配目标站点
 *   4. 输出为 .user.js 供用户安装
 */
(function () {
  'use strict';

  // ================================================================
  // === diagLog 实现（将由 LLM 从 diag-log.js 粘贴至此）=============
  // ================================================================

  // ================================================================
  // === 功能代码 ====================================================
  // ================================================================

  // 示例：在页面加载后输出诊断信息
  // diagLog('[DIAG-START] page-init');
  // diagLog('页面URL:', window.location.href);
  // diagLog('[DIAG-END] page-init');

})();
