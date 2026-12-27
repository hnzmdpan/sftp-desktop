/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* NW.js 应用内模态子窗口管理
 * NW.js 0.13+ 不再提供 OS 级 modal 窗口选项，这里用组合手段实现「必须先关闭弹窗才能操作主窗口」：
 *   1) 父窗口 DOM 全屏遮罩：拦截鼠标、右键、滚轮、拖放与快捷键，视觉上变暗
 *   2) 禁用父窗口菜单栏项目：Win/Linux 的窗口菜单栏在 DOM 之外，遮罩盖不住
 *   3) 子窗口置顶 + 聚焦；父窗口被激活时自动把焦点交还子窗口
 *   4) 子窗口关闭后自动移除遮罩、恢复菜单与焦点；父窗口关闭时强制关闭其模态子窗口
 * 支持同一父窗口的多个/嵌套模态窗口，每个父窗口独立维护自己的模态状态。
 */
(function (scope) {
  'use strict';

  var STYLE_ID = 'sftp-modal-shield-style';
  var SHIELD_ID = 'sftp-modal-shield';
  var groups = [];

  function copyOptions(src) {
    var out = {};
    Object.keys(src || {}).forEach(function (k) { out[k] = src[k]; });
    return out;
  }

  function ensureStyle(doc) {
    if (doc.getElementById(STYLE_ID)) return;
    var css = doc.createElement('style');
    css.id = STYLE_ID;
    css.textContent =
      '#' + SHIELD_ID + '{' +
      'position:fixed;inset:0;top:0;right:0;bottom:0;left:0;' +
      'width:100%;height:100%;z-index:2147483647;' +
      'background:rgba(0,0,0,.28);cursor:not-allowed;' +
      'user-select:none;-webkit-user-select:none;' +
      '}';
    (doc.head || doc.documentElement).appendChild(css);
  }

  /* 递归禁用菜单栏项目，并记录原始 enabled 状态以便恢复 */
  function snapshotMenu(win) {
    var menu = null;
    try { menu = win && win.menu; } catch (e) { return null; }
    if (!menu || !menu.items || !menu.items.length) return null;
    var list = [];
    function walk(items) {
      (items || []).forEach(function (item) {
        if (!item) return;
        list.push({ item: item, enabled: item.enabled !== false });
        try { item.enabled = false; } catch (e) { /* 内置菜单项可能只读 */ }
        if (item.submenu && item.submenu.items) walk(item.submenu.items);
      });
    }
    walk(menu.items);
    return list;
  }

  function restoreMenu(list) {
    (list || []).forEach(function (entry) {
      try { entry.item.enabled = entry.enabled; } catch (e) { /* 忽略 */ }
    });
  }

  /* 在父窗口插入全屏遮罩并拦截所有交互事件 */
  function blockDocument(doc) {
    if (!doc || !doc.body) return function () {};
    ensureStyle(doc);
    var shield = doc.createElement('div');
    shield.id = SHIELD_ID;
    shield.setAttribute('aria-hidden', 'true');
    doc.body.appendChild(shield);

    function swallow(ev) {
      ev.preventDefault();
      ev.stopImmediatePropagation();
    }
    var mouseEvents = [
      'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'wheel',
      'dragenter', 'dragover', 'dragleave', 'drop'
    ];
    var keyEvents = ['keydown', 'keyup', 'keypress'];
    mouseEvents.forEach(function (name) { shield.addEventListener(name, swallow, true); });
    keyEvents.forEach(function (name) { doc.addEventListener(name, swallow, true); });

    return function unblock() {
      mouseEvents.forEach(function (name) { shield.removeEventListener(name, swallow, true); });
      keyEvents.forEach(function (name) { doc.removeEventListener(name, swallow, true); });
      try { shield.parentNode.removeChild(shield); } catch (e) { /* 已移除 */ }
    };
  }

  function findGroup(parent) {
    for (var i = 0; i < groups.length; i++) {
      if (groups[i].parent === parent) return groups[i];
    }
    return null;
  }

  function topChild(group) {
    if (!group || !group.children.length) return null;
    return group.children[group.children.length - 1];
  }

  function detachGroup(group) {
    var idx = groups.indexOf(group);
    if (idx >= 0) groups.splice(idx, 1);
    if (group.unblock) group.unblock();
    if (group.unfocusLock) group.unfocusLock();
    if (group.parent && group.onParentClose) {
      try { group.parent.removeListener('close', group.onParentClose); } catch (e) { /* 忽略 */ }
    }
    restoreMenu(group.menuState);
    group.unblock = null;
    group.unfocusLock = null;
    group.onParentClose = null;
    group.menuState = null;
    /* 关闭弹窗后把焦点还给父窗口 */
    if (group.parent) {
      try { group.parent.focus(); } catch (e) { /* 父窗口已关闭 */ }
    }
  }

  function ensureGroup(parent) {
    var group = findGroup(parent);
    if (group) return group;
    group = {
      parent: parent,
      children: [],
      unblock: null,
      unfocusLock: null,
      onParentClose: null,
      menuState: null
    };
    groups.push(group);

    try {
      var parentDoc = (parent.window && parent.window.document) || document;
      group.unblock = blockDocument(parentDoc);
    } catch (e) { /* 忽略 */ }
    group.menuState = snapshotMenu(parent);

    /* 用户点回父窗口时立刻把焦点交还最上层的模态子窗口 */
    var onParentFocus = function () {
      var child = topChild(group);
      if (child) { try { child.focus(); } catch (e) { /* 子窗口已关闭 */ } }
    };
    try { parent.on('focus', onParentFocus); } catch (e) { /* 忽略 */ }
    group.unfocusLock = function () {
      try { parent.removeListener('focus', onParentFocus); } catch (e) { /* 忽略 */ }
    };

    /* 父窗口关闭时强制关闭所有模态子窗口，避免留下孤立弹窗 */
    group.onParentClose = function () {
      var children = group.children.slice();
      children.forEach(function (child) {
        try { child.close(true); } catch (e) { /* 已关闭 */ }
      });
      detachGroup(group);
    };
    try { parent.on('close', group.onParentClose); } catch (e) { /* 忽略 */ }

    return group;
  }

  /* 以当前窗口为父窗口打开一个模态子窗口，用法与 nw.Window.open 一致 */
  function open(url, options, callback) {
    var opts = copyOptions(options);
    opts.focus = true;
    opts.show = true;
    opts.always_on_top = true;

    var parent = null;
    try { parent = nw.Window.get(); } catch (e) { /* 非 NW.js 环境 */ }
    var group = parent ? ensureGroup(parent) : null;

    var opened = function (child) {
      if (group) {
        group.children.push(child);
        var cleaned = false;
        var onClosed = function () {
          if (cleaned) return;
          cleaned = true;
          var idx = group.children.indexOf(child);
          if (idx >= 0) group.children.splice(idx, 1);
          if (!group.children.length) detachGroup(group);
        };
        try { child.on('closed', onClosed); } catch (e) { /* 忽略 */ }
      }
      if (callback) callback(child);
    };

    try {
      return nw.Window.open(url, opts, opened);
    } catch (e) {
      if (group && !group.children.length) detachGroup(group);
      throw e;
    }
  }

  scope.ModalWindow = {
    open: open,
    isBlocked: function () { return groups.length > 0; }
  };
})(window);
