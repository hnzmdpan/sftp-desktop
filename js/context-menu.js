/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 禁用 NW.js / Chromium 的默认右键菜单（重新加载应用 / 模拟浏览器重启 /
 * 显示网页源代码 / 检查 / 检查背景页）。
 * 所有页面空白处一律拦截；各业务区域已有的自定义右键菜单照常弹出，
 * 输入框保留浏览器原生剪切/复制/粘贴菜单以便编辑。 */
(function () {
  'use strict';

  function isEditable(node) {
    if (!node || !node.closest) return false;
    return !!node.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]');
  }

  document.addEventListener('contextmenu', function (ev) {
    if (isEditable(ev.target)) return;
    ev.preventDefault();
  }, false);
})();
