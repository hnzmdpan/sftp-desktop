/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* SFTP 文件传输与删除（纯逻辑层，不涉及 DOM）
 * 依赖 ssh2 的 SFTPWrapper 与 SftpClient.listDir / joinPath。
 * 目录任务在开始传输前先枚举全部待传条目（plan 事件），传输中逐项回报
 * item-start / item-progress / item-done，供队列按子任务渲染独立进度。
 * download / upload 返回一个 cancel() 函数，供传输队列右键取消。
 */
(function (scope) {
  'use strict';

  var fs = require('fs');
  var pathUtil = require('path');

  function shortName(p) { return pathUtil.basename(p) || p; }

  function once(fn) {
    var called = false;
    return function () {
      if (called) return;
      called = true;
      return fn.apply(null, arguments);
    };
  }

  function cancelError() {
    var e = new Error('已取消');
    e.code = 'ECANCELLED';
    return e;
  }

  function isCancelled(err) { return !!err && (err.code === 'ECANCELLED' || err.message === '已取消'); }

  function nodeKey(isDir, path) { return (isDir ? 'd:' : 'f:') + path; }

  /* 单文件下载：fastGet 并行读取，step 回调给出字节进度 */
  function downloadFile(sftp, remote, local, onProgress, cb, state, key) {
    var name = shortName(remote);
    var finish = once(cb);
    try {
      sftp.fastGet(remote, local, {
        concurrency: 16,
        step: function (done, chunk, total) {
          if (state.cancelled) return finish(cancelError());
          var pct = total ? Math.floor(done / total * 100) : 0;
          if (onProgress) onProgress('下载 ' + name + ' · ' + pct + '%', {
            phase: 'file', key: key || null, name: name,
            pct: pct, transferred: done, total: total
          });
        }
      }, finish);
    } catch (e) {
      finish(e);
    }
  }

  /* ---------- 目录清单预枚举：传输开始前即列出全部待传子任务 ---------- */
  function planDownload(sftp, remote, local, cb) {
    var nodes = [];
    function walk(rp, lp, parent, depth, onDone) {
      scope.SftpClient.listDir(sftp, rp, function (err, files) {
        if (err) return cb(err);
        var i = 0;
        function next() {
          if (i >= files.length) return onDone();
          var f = files[i++];
          var crp = scope.SftpClient.joinPath(rp, f.name);
          var clp = pathUtil.join(lp, f.name);
          var key = nodeKey(f.isDir, crp);
          nodes.push({
            key: key, name: f.name, path: crp, target: clp,
            parent: parent, depth: depth, isDir: !!f.isDir,
            size: f.isDir ? 0 : (Number(f.size) || 0)
          });
          if (f.isDir) walk(crp, clp, key, depth + 1, next);
          else next();
        }
        next();
      });
    }
    walk(remote, local, null, 0, function () { cb(null, nodes); });
  }

  function planUpload(local, remote, cb) {
    var nodes = [];
    function walk(lp, rp, parent, depth, onDone) {
      fs.readdir(lp, { withFileTypes: true }, function (err, entries) {
        if (err) return cb(err);
        var sorted = (entries || []).filter(function (e) {
          return e.name !== '.' && e.name !== '..';
        }).sort(function (a, b) {
          var ad = typeof a.isDirectory === 'function' ? a.isDirectory() : false;
          var bd = typeof b.isDirectory === 'function' ? b.isDirectory() : false;
          if (ad !== bd) return ad ? -1 : 1;
          return a.name.localeCompare(b.name, 'zh-CN');
        });
        var i = 0;
        function next() {
          if (i >= sorted.length) return onDone();
          var ent = sorted[i++];
          var clp = pathUtil.join(lp, ent.name);
          var crp = scope.SftpClient.joinPath(rp, ent.name);
          var isDir = typeof ent.isDirectory === 'function' ? ent.isDirectory() : false;
          var key = nodeKey(isDir, crp);
          function push(size) {
            nodes.push({
              key: key, name: ent.name, path: clp, target: crp,
              parent: parent, depth: depth, isDir: isDir, size: isDir ? 0 : size
            });
            if (isDir) walk(clp, crp, key, depth + 1, next);
            else next();
          }
          if (isDir) return push(0);
          fs.stat(clp, function (e, st) { push(e || !st ? 0 : (Number(st.size) || 0)); });
        }
        next();
      });
    }
    walk(local, remote, null, 0, function () { cb(null, nodes); });
  }

  /* 按预枚举清单串行执行：每项独立开始 / 进度 / 完成事件 */
  function runPlanDownload(sftp, nodes, stats, onProgress, cb, state) {
    var i = 0;
    function next() {
      if (state.cancelled) return cb(cancelError());
      if (i >= nodes.length) return cb(null);
      var n = nodes[i++];
      if (n.isDir) {
        onProgress('创建目录 ' + n.name + '…', { phase: 'dir-start', key: n.key, name: n.name });
        fs.mkdir(n.target, { recursive: true }, function (err) {
          if (err) return cb(err);
          stats.dirs++;
          onProgress('已建目录 ' + n.name, {
            phase: 'dir-done', key: n.key, name: n.name,
            files: stats.files, dirs: stats.dirs
          });
          next();
        });
      } else {
        onProgress('下载 ' + n.name + '…', { phase: 'file-start', key: n.key, name: n.name });
        downloadFile(sftp, n.path, n.target, function (text, info) {
          onProgress(text, Object.assign({ key: n.key, name: n.name }, info));
        }, function (err) {
          if (err) return cb(err);
          stats.files++;
          onProgress('已下载 ' + n.name, {
            phase: 'file-done', key: n.key, name: n.name,
            files: stats.files, dirs: stats.dirs
          });
          next();
        }, state, n.key);
      }
    }
    next();
  }

  /* 单文件上传：fastPut 并行读取，step 回调给出字节进度 */
  function uploadFile(sftp, local, remote, onProgress, cb, state, key) {
    var name = pathUtil.basename(local);
    var finish = once(cb);
    try {
      sftp.fastPut(local, remote, {
        concurrency: 16,
        step: function (done, chunk, total) {
          if (state.cancelled) return finish(cancelError());
          var pct = total ? Math.floor(done / total * 100) : 0;
          if (onProgress) onProgress('上传 ' + name + ' · ' + pct + '%', {
            phase: 'file', key: key || null, name: name,
            pct: pct, transferred: done, total: total
          });
        }
      }, finish);
    } catch (e) {
      finish(e);
    }
  }

  /* 远端建目录；已存在（SSH_FX_FAILURE / code 4）视为成功 */
  function ensureRemoteDir(sftp, remote, cb) {
    try {
      sftp.mkdir(remote, function (err) {
        if (err && err.code !== 4 && !/failure|exists/i.test(err.message || '')) return cb(err);
        cb(null);
      });
    } catch (e) {
      cb(e);
    }
  }

  function runPlanUpload(sftp, nodes, stats, onProgress, cb, state) {
    var i = 0;
    function next() {
      if (state.cancelled) return cb(cancelError());
      if (i >= nodes.length) return cb(null);
      var n = nodes[i++];
      if (n.isDir) {
        onProgress('创建目录 ' + n.name + '…', { phase: 'dir-start', key: n.key, name: n.name });
        ensureRemoteDir(sftp, n.target, function (err) {
          if (err) return cb(err);
          stats.dirs++;
          onProgress('已建目录 ' + n.name, {
            phase: 'dir-done', key: n.key, name: n.name,
            files: stats.files, dirs: stats.dirs
          });
          next();
        });
      } else {
        onProgress('上传 ' + n.name + '…', { phase: 'file-start', key: n.key, name: n.name });
        uploadFile(sftp, n.path, n.target, function (text, info) {
          onProgress(text, Object.assign({ key: n.key, name: n.name }, info));
        }, function (err) {
          if (err) return cb(err);
          stats.files++;
          onProgress('已上传 ' + n.name, {
            phase: 'file-done', key: n.key, name: n.name,
            files: stats.files, dirs: stats.dirs
          });
          next();
        }, state, n.key);
      }
    }
    next();
  }

  /**
   * 下载选中的文件或文件夹。
   * item: { name, isDir, remotePath }
   * target: 文件为用户选的完整保存路径；文件夹为用户选的目标目录（下载到 <target>/<name>）
   * cb(err, stats{ files, dirs })；返回 cancel()
   */
  function download(sftp, item, target, onProgress, cb) {
    var stats = { files: 0, dirs: 0 };
    var dest = item.isDir ? pathUtil.join(target, item.name) : target;
    var state = { cancelled: false };
    var done = once(cb);
    var start = function () {
      if (item.isDir) {
        fs.mkdir(dest, { recursive: true }, function (err) {
          if (err) return done(err);
          stats.dirs++;
          planDownload(sftp, item.remotePath, dest, function (e, nodes) {
            if (e) return done(e);
            onProgress('准备下载 ' + item.name + '…（' + nodes.length + ' 项）', {
              phase: 'plan', kind: 'download', items: nodes
            });
            runPlanDownload(sftp, nodes, stats, onProgress, function (err2) {
              done(err2 || null, stats);
            }, state);
          });
        });
      } else {
        if (onProgress) onProgress('下载 ' + item.name + '…', { phase: 'start', pct: 0 });
        downloadFile(sftp, item.remotePath, dest, onProgress, function (e) {
          if (!e) stats.files = 1;
          done(e || null, stats);
        }, state);
      }
    };
    // 单文件时确保父目录存在（nwsaveas 可能指向不存在的目录层级）
    if (!item.isDir) {
      var dir = pathUtil.dirname(dest);
      fs.mkdir(dir, { recursive: true }, function (e) { if (e) return done(e); start(); });
    } else {
      start();
    }
    return function cancel() {
      if (state.cancelled) return;
      state.cancelled = true;
      // 单文件取消后尽力清掉半成品（目录任务只停止后续条目，不删已传内容）
      if (!item.isDir) { try { fs.unlink(dest, function () {}); } catch (e) { /* ignore */ } }
    };
  }

  /**
   * 上传选中的本地文件或文件夹。
   * item: { name, isDir, localPath }；remoteDir 为右侧地址栏当前目录
   * cb(err, stats{ files, dirs })；返回 cancel()
   */
  function upload(sftp, item, remoteDir, onProgress, cb) {
    var stats = { files: 0, dirs: 0 };
    var remote = scope.SftpClient.joinPath(remoteDir, item.name);
    var state = { cancelled: false };
    var done = once(cb);
    if (item.isDir) {
      ensureRemoteDir(sftp, remote, function (err) {
        if (err) return done(err);
        stats.dirs++;
        planUpload(item.localPath, remote, function (e, nodes) {
          if (e) return done(e);
          onProgress('准备上传 ' + item.name + '…（' + nodes.length + ' 项）', {
            phase: 'plan', kind: 'upload', items: nodes
          });
          runPlanUpload(sftp, nodes, stats, onProgress, function (err2) {
            done(err2 || null, stats);
          }, state);
        });
      });
    } else {
      if (onProgress) onProgress('上传 ' + item.name + '…', { phase: 'start', pct: 0 });
      uploadFile(sftp, item.localPath, remote, onProgress, function (e) {
        if (!e) stats.files = 1;
        done(e || null, stats);
      }, state);
    }
    return function cancel() {
      if (state.cancelled) return;
      state.cancelled = true;
      if (!item.isDir) { try { sftp.unlink(remote, function () {}); } catch (e) { /* ignore */ } }
    };
  }

  /* 递归删除：文件走 SSH_FXP_REMOVE(unlink)，目录先清空子项再 SSH_FXP_RMDIR(rmdir) */
  function remove(sftp, remote, isDir, cb) {
    if (!isDir) {
      try { sftp.unlink(remote, cb); } catch (e) { cb(e); }
      return;
    }
    scope.SftpClient.listDir(sftp, remote, function (err, files) {
      if (err) return cb(err);
      var i = 0;
      function next() {
        if (i >= files.length) {
          try { sftp.rmdir(remote, cb); } catch (e) { cb(e); }
          return;
        }
        var f = files[i++];
        remove(sftp, scope.SftpClient.joinPath(remote, f.name), f.isDir, function (e) {
          if (e) return cb(e);
          next();
        });
      }
      next();
    });
  }

  scope.SftpTransfer = {
    download: download,
    upload: upload,
    remove: remove,
    isCancelled: isCancelled
  };
})(window);
