/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 系统文件图标缓存：程序启动时从当前操作系统获取文件类型/后缀图标，缓存到用户目录
 *   缓存位置：~/.sftp-dektop/icons/（用户家目录下，与 SQLite 数据目录同级）
 *   默认 7 天刷新一次；删除该目录或调用 IconCache.refresh(true) 可强制重建。
 * Windows：assets/shell-icons.ps1（PowerShell + shell32!SHGetFileInfo，跟随本机文件关联）
 * macOS  ：assets/shell-icons.swift（swift + NSWorkspace/UTType，跟随 Finder 图标）
 * Linux  ：assets/shell-icons.py（python3-gi + Gtk/Gio，跟随当前图标主题）
 * 三平台均按 icons/extensions.txt 导出 32x32 PNG，完成后自动切换 FileIcons 并刷新文件列表；
 * 生成过程异步、不弹窗，失败或首次生成期间回退到随包内置的 icons/mac/ 图标包。
 */
(function (scope) {
  'use strict';

  var TTL_MS = 7 * 24 * 60 * 60 * 1000;
  var PF = (typeof process !== 'undefined' && process.platform) ? process.platform : '';
  var hasNode = false;
  var fs, path, os, childProcess, pathToFileURL, cacheDir, legacyDir, workDir, appRoot;

  function log() {
    if (typeof console === 'undefined' || !console.info) return;
    console.info.apply(console, ['[icon-cache]'].concat(Array.prototype.slice.call(arguments)));
  }

  /* NW.js 0.121 的窗口上下文没有 __dirname，须用 require.resolve 定位应用根目录 */
  function resolveAppRoot() {
    if (appRoot) return appRoot;
    try { appRoot = path.dirname(require.resolve('./package.json')); return appRoot; } catch (e) { /* 继续尝试 */ }
    if (typeof __dirname !== 'undefined') { appRoot = path.resolve(__dirname, '..'); return appRoot; }
    return '';
  }

  function fileUrl(dir) {
    if (pathToFileURL) return pathToFileURL(dir + path.sep).href;
    var p = String(dir).replace(/\\/g, '/');
    if (p.charAt(0) !== '/') p = '/' + p;
    return 'file://' + encodeURI(p);
  }

  try {
    if (typeof require === 'function' && typeof process !== 'undefined' && process.versions && process.versions.node) {
      fs = require('fs');
      path = require('path');
      os = require('os');
      childProcess = require('child_process');
      try { pathToFileURL = require('url').pathToFileURL; } catch (e) { pathToFileURL = null; }
      var baseDir = path.join(os.homedir(), '.sftp-dektop');
      cacheDir = path.join(baseDir, 'icons');
      legacyDir = path.join(baseDir, 'icon-cache', 'win');
      workDir = path.join(baseDir, '.icon-tools');
      hasNode = true;
    }
  } catch (e) {
    log('初始化失败：', e && e.stack || e);
    hasNode = false;
  }

  function fresh() {
    if (!fs || !cacheDir) return false;
    try {
      if (!fs.existsSync(path.join(cacheDir, '_folder.png'))) return false;
      if (!fs.existsSync(path.join(cacheDir, '_generic.png'))) return false;
      var stamp = String(fs.readFileSync(path.join(cacheDir, '.generated'), 'utf8')).trim();
      var ts = Date.parse(stamp);
      return !isNaN(ts) && (Date.now() - ts) < TTL_MS;
    } catch (e) { return false; }
  }

  function applyCache() {
    if (!scope.FileIcons || !scope.FileIcons.setBase || !fs) return;
    scope.FileIcons.setBase(fileUrl(cacheDir));
    scope.FileIcons.refresh();
  }

  /* 兼容旧版缓存目录 ~/.sftp-dektop/icon-cache/win：一次性复制到 ~/.sftp-dektop/icons */
  function migrateLegacy() {
    if (fresh() || !fs.existsSync(path.join(legacyDir, '_folder.png'))) return;
    try {
      fs.mkdirSync(cacheDir, { recursive: true });
      fs.readdirSync(legacyDir).forEach(function (f) {
        var src = path.join(legacyDir, f);
        if (fs.statSync(src).isFile()) fs.copyFileSync(src, path.join(cacheDir, f));
      });
      log('已从旧缓存目录迁移 ->', cacheDir);
    } catch (e) { /* 迁移失败则重新生成 */ }
  }

  var doneCallback = null;

  function finish(ok, message) {
    var cb = doneCallback;
    doneCallback = null;
    if (typeof cb === 'function') {
      try { cb(ok, message || ''); } catch (e) { log('刷新回调执行失败：', e.message); }
    }
  }

  /* 各平台从本机系统导出图标的调用方式 */
  var RUNNERS = {
    win32: {
      name: 'Windows Shell',
      script: 'shell-icons.ps1',
      cmd: 'powershell.exe',
      opts: { windowsHide: true, stdio: 'ignore' },
      args: function (script, out, ext) {
        return ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
          '-File', script, '-OutDir', out, '-ExtensionsFile', ext];
      }
    },
    darwin: {
      name: 'macOS Finder',
      script: 'shell-icons.swift',
      cmd: '/usr/bin/swift',
      opts: { stdio: 'ignore' },
      args: function (script, out, ext) {
        return [script, '-OutDir', out, '-ExtensionsFile', ext];
      }
    },
    linux: {
      name: 'Linux 图标主题',
      script: 'shell-icons.py',
      cmd: 'python3',
      opts: { stdio: 'ignore' },
      args: function (script, out, ext) {
        return [script, '--out-dir', out, '--extensions-file', ext];
      }
    }
  };

  /* 异步调用当前平台的系统图标导出脚本；done(ok, message) 在导出结束后回调 */
  function ensure(force, done) {
    doneCallback = typeof done === 'function' ? done : null;
    if (!hasNode || !cacheDir) {
      finish(false, '当前环境无法访问图标缓存目录');
      return;
    }
    try {
      if (!force && fresh()) { applyCache(); finish(true); return; }
      migrateLegacy();
      if (!force && fresh()) { applyCache(); finish(true); return; }

      var runner = RUNNERS[PF];
      if (!runner) {
        fs.mkdirSync(cacheDir, { recursive: true });
        finish(true);
        return;
      }
      var root = resolveAppRoot();
      var src = root && path.join(root, 'assets', runner.script);
      var extSrc = root && path.join(root, 'icons', 'extensions.txt');
      if (!src || !extSrc || !fs.existsSync(src) || !fs.existsSync(extSrc)) {
        finish(false, '缺少图标导出脚本或扩展名清单');
        return;
      }

      /* 应用包可能是 exe 尾部内嵌的 zip 或 app.nw 压缩包，外部进程读不到包内虚拟路径，
       * 因此先把脚本与扩展名清单落到用户目录的真实文件再执行。 */
      fs.mkdirSync(workDir, { recursive: true });
      fs.mkdirSync(cacheDir, { recursive: true });
      var script = path.join(workDir, runner.script);
      var extFile = path.join(workDir, 'extensions.txt');
      fs.writeFileSync(script, fs.readFileSync(src, 'utf8'));
      fs.writeFileSync(extFile, fs.readFileSync(extSrc, 'utf8'));
      var args = runner.args(script, cacheDir, extFile);
      log('开始从 ' + runner.name + ' 获取系统图标 ->', cacheDir);
      var child = childProcess.spawn(runner.cmd, args, runner.opts);
      child.on('error', function (e) {
        log('无法调用 ' + runner.name + '，沿用内置图标：', e.message);
        finish(false, '无法调用 ' + runner.name + '：' + e.message);
      });
      child.on('close', function (code) {
        if (code === 0 && fresh()) {
          log('系统图标缓存已就绪');
          applyCache();
          finish(true);
        } else {
          log('图标生成未成功（code=' + code + '），沿用内置图标');
          finish(false, runner.name + ' 图标导出未成功（退出码 ' + code + '）');
        }
      });
    } catch (e) {
      log('初始化图标缓存失败，沿用内置图标：', e.message);
      finish(false, e.message);
    }
  }

  scope.IconCache = {
    cacheDir: cacheDir || '',
    ttlDays: TTL_MS / 86400000,
    ensure: ensure,
    /* 强制重新向系统取图标；invalidate 为 true 时先清除旧缓存，done(ok, message) 完成后回调 */
    refresh: function (invalidate, done) {
      if (invalidate && fs && cacheDir) {
        try { fs.rmSync(cacheDir, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
        try { fs.rmSync(legacyDir, { recursive: true, force: true }); } catch (e) { /* 忽略 */ }
      }
      ensure(true, done);
    }
  };

  // 延迟执行，避免影响窗口首屏渲染
  if (hasNode && typeof setTimeout === 'function') {
    setTimeout(function () { ensure(false); }, 200);
  }
})(window);
