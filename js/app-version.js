/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 应用版本：读取打包时写入的 version.txt（内容为构建时的系统时间）
 * 兼容目录启动（开发模式）与 package.nw / app.nw 打包启动
 */
(function (scope) {
  'use strict';

  var cached = null;

  function candidates() {
    var list = [];
    try {
      list.push(require('path').join(__dirname, '..', 'version.txt'));
      list.push(require('path').join(__dirname, 'version.txt'));
    } catch (e) { /* 非 Node 环境 */ }
    try {
      if (typeof process !== 'undefined' && process.cwd) {
        list.push(require('path').join(process.cwd(), 'version.txt'));
      }
    } catch (e) { /* 忽略 */ }
    return list;
  }

  function read() {
    if (cached !== null) return cached;
    cached = '';
    var fs;
    try { fs = require('fs'); } catch (e) { return cached; }
    var paths = candidates();
    for (var i = 0; i < paths.length; i++) {
      try {
        if (fs.existsSync(paths[i])) {
          var text = String(fs.readFileSync(paths[i], 'utf8') || '').trim();
          if (text) { cached = text; return cached; }
        }
      } catch (e) { /* 当前路径读不到，继续尝试下一个 */ }
    }
    return cached;
  }

  function get() { return read(); }
  function reload() { cached = null; return read(); }

  scope.AppVersion = { get: get, reload: reload };
})(window);
