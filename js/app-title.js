/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 应用标题：基础名 SFTP Dstktop，启动时按当前运行平台追加 - for Windows/Macos/Linux；
 * 窗口标题栏末尾再追加开源仓库地址 */
(function (scope) {
  'use strict';

  var BASE = 'SFTP Dstktop';
  var REPO_URL = 'https://github.com/hnzmdpan/sftp-desktop';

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

  /* 标题栏文案：平台后缀之后再追加仓库地址（侧栏/欢迎页/关于仍用 get()） */
  function windowTitle() { return get() + ' ' + REPO_URL; }

  /* 启动时同步窗口标题、文档标题、侧栏品牌、欢迎页与「关于」菜单文案 */
  function apply() {
    try {
      if (typeof document !== 'undefined') document.title = windowTitle();
      if (typeof nw !== 'undefined' && nw.Window && nw.Window.get) {
        var win = nw.Window.get();
        if (win) win.title = windowTitle();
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

  scope.AppTitle = {
    base: BASE, repoUrl: REPO_URL,
    platform: platform, suffix: suffix,
    get: get, windowTitle: windowTitle, apply: apply
  };
})(window);
