/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 应用标题：基础名 SFTP Dstktop，启动时按当前运行平台追加 - for Windows/Macos/Linux */
(function (scope) {
  'use strict';

  var BASE = 'SFTP Dstktop';

  function platform() {
    try { return (typeof process !== 'undefined' && process.platform) || ''; } catch (e) { return ''; }
  }

  function suffix() {
    var p = platform();
    if (p === 'win32') return 'Windows';
    if (p === 'linux') return 'Linux';
    return 'Macos';
  }

  function get() { return BASE + ' - for ' + suffix(); }

  /* 启动时同步窗口标题、文档标题、侧栏品牌、欢迎页与「关于」菜单文案 */
  function apply() {
    try {
      if (typeof document !== 'undefined') document.title = get();
      if (typeof nw !== 'undefined' && nw.Window && nw.Window.get) {
        var win = nw.Window.get();
        if (win) win.title = get();
      }
      var brandName = document.querySelector('.brand-name');
      var brandSub = document.querySelector('.brand-sub');
      if (brandName) brandName.textContent = BASE;
      if (brandSub) brandSub.textContent = 'for ' + suffix();
      var welcome = document.querySelector('#welcome h1');
      if (welcome) welcome.textContent = '开始使用 ' + get();
      var aboutItem = document.querySelector('[data-about-title]');
      if (aboutItem) aboutItem.textContent = '关于 ' + get();
    } catch (e) { /* 非 NW.js 环境 */ }
    return get();
  }

  scope.AppTitle = { base: BASE, platform: platform, suffix: suffix, get: get, apply: apply };
})(window);
