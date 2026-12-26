/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 界面偏好：本地栏 / 远程栏各自是否显示 . 开头的隐藏文件（默认都关闭，分别持久化）
 * 两侧互不联动：切换一侧只重绘该侧的文件列表与按钮。 */
(function (scope) {
  'use strict';

  var PREFIX = 'sftp-dektop:show-hidden-';
  var OLD_PREFIX = 'sftp-macos:show-hidden-';  // 旧版按侧键，仅用于平滑迁移
  var LEGACY = 'sftp-macos:show-hidden';       // 旧版全局键，仅用于首次迁移
  var SIDES = ['local', 'remote'];
  var values = { local: false, remote: false };
  var listeners = [];                      // fn(side, value)

  try {
    var legacy = localStorage.getItem(LEGACY) === '1';
    SIDES.forEach(function (side) {
      var raw = localStorage.getItem(PREFIX + side);
      if (raw === null) raw = localStorage.getItem(OLD_PREFIX + side);
      values[side] = raw === null ? legacy : raw === '1';
    });
  } catch (e) { /* 隐私模式下忽略 */ }

  function valid(side) { return SIDES.indexOf(side) !== -1; }
  function get(side) { return valid(side) ? values[side] : false; }

  function set(side, v) {
    if (!valid(side)) return;
    v = !!v;
    if (v === values[side]) return;
    values[side] = v;
    try { localStorage.setItem(PREFIX + side, v ? '1' : '0'); } catch (e) { /* ignore */ }
    listeners.forEach(function (fn) {
      try { fn(side, v); } catch (e) { /* 单个订阅者出错不影响其它 */ }
    });
  }

  function toggle(side) { set(side, !get(side)); }

  function onChange(fn) {
    if (typeof fn === 'function') listeners.push(fn);
  }

  scope.SFTPPrefs = {
    get: get,
    set: set,
    toggle: toggle,
    onChange: onChange,
    sides: SIDES,
    keyPrefix: PREFIX
  };
})(window);
