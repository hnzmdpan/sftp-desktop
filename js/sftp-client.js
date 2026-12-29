/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* SFTP 连接与目录读取（纯逻辑层，不涉及 DOM）
 * 依赖 ssh2（纯 JS，无原生模块）。
 */
(function (scope) {
  'use strict';

  var Client = require('ssh2').Client;
  var fs = require('fs');
  var os = require('os');
  var path = require('path');

  var DEFAULT_KEY = '~/.ssh/id_rsa';

  /* 私钥路径允许用 ~ 开头；其余按原样（相对路径交给 Node 相对 cwd 解析） */
  function expandKeyPath(value) {
    var p = String(value || '').trim() || DEFAULT_KEY;
    if (p === '~') return os.homedir();
    if (p.charAt(0) === '~' && (p.charAt(1) === '/' || p.charAt(1) === '\\')) {
      return path.join(os.homedir(), p.slice(2));
    }
    return p;
  }

  function joinPath(base, name) {
    if (!base || base === '/') return '/' + name;
    return base.replace(/\/+$/, '') + '/' + name;
  }

  function parentPath(p) {
    if (!p || p === '/') return '/';
    var parts = p.replace(/\/+$/, '').split('/');
    parts.pop();
    return parts.join('/') || '/';
  }

  function formatSize(n) {
    if (!n && n !== 0) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1024 * 1024 * 1024) return (n / 1024 / 1024).toFixed(1) + ' MB';
    return (n / 1024 / 1024 / 1024).toFixed(1) + ' GB';
  }

  function formatTime(seconds) {
    if (!seconds) return '—';
    var d = new Date(Number(seconds) * 1000);
    if (isNaN(d.getTime())) return '—';
    var pad = function (v) { return String(v).padStart(2, '0'); };
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  function formatError(err) {
    var code = err && (err.code || err.level);
    var msg = (err && err.message) || String(err);
    if (code === 'ENOTFOUND') return '找不到主机，请检查服务器 IP';
    if (code === 'ECONNREFUSED') return '连接被拒绝，请检查端口与 SSH 服务';
    if (code === 'ETIMEDOUT' || code === 'client-timeout') return '连接超时';
    if (code === 'ECONNRESET') return '连接被服务端重置';
    if (code === 'ENOENT') return '密钥文件不存在，请检查路径';
    if (code === 'EACCES' || code === 'EPERM') return '没有权限读取密钥文件';
    if (code === 'client-authentication' || /authentication method|all configured authentication/i.test(msg)) {
      return '认证失败，请检查帐号与登录凭据';
    }
    if (/private key|privateKey|unsupported key|cannot parse|encrypted key|bad passphrase/i.test(msg)) {
      return '私钥无法识别（格式错误或需要口令），请检查密钥文件';
    }
    return msg;
  }

  function connect(server, handlers) {
    var conn = new Client();
    var authMethods = null;
    var useKey = server && server.authType === 'key';
    var keyPath = useKey ? expandKeyPath(server.privateKey) : '';

    conn.on('ready', function () {
      conn.sftp(function (err, sftp) {
        if (err) {
          handlers.onError('无法启动 SFTP 子系统：' + (err.message || err));
          try { conn.end(); } catch (e) { /* 已关闭 */ }
          return;
        }
        resolveHome(conn, sftp, server, function (home) {
          var session = {
            conn: conn,
            sftp: sftp,
            home: home,
            uidMap: {},
            gidMap: {}
          };
          loadNameMaps(conn, session);
          handlers.onReady(session);
        });
      });
    });

    conn.on('error', function (err) {
      var msg = formatError(err);
      if (authMethods && authMethods.length && /认证失败/.test(msg)) {
        msg += '（服务端支持：' + authMethods.join('、') + '）';
      }
      if (useKey && /认证失败/.test(msg)) msg += '；当前密钥：' + keyPath;
      handlers.onError(msg);
    });
    conn.on('close', function () { if (handlers.onClose) handlers.onClose(); });

    // 某些服务端只开放 keyboard-interactive（不开放 password），用同一密码应答；
    // 密钥登录时不应把密码字段当作应答内容
    conn.on('keyboard-interactive', function (name, instructions, lang, prompts, finish) {
      if (useKey) return finish([]);
      finish((prompts || []).map(function () { return server.password; }));
    });

    var config = {
      host: server.host,
      port: Number(server.port) || 22,
      username: server.username,
      readyTimeout: 15000,
      keepaliveInterval: 20000
    };

    if (useKey) {
      try {
        // ssh2 接受 Buffer 或字符串；私钥内容不落库，只在连接时读取
        config.privateKey = fs.readFileSync(keyPath);
      } catch (e) {
        handlers.onError(formatError(e) + '：' + keyPath);
        try { conn.end(); } catch (ignored) { /* 尚未连接 */ }
        return conn;
      }
      // 明确认证顺序：只试 publickey，避免 ssh2 默认顺序先试 none/agent 耗尽 MaxAuthTries
      config.authHandler = function (methodsLeft) {
        if (!methodsLeft) return 'publickey';
        authMethods = methodsLeft;
        if (methodsLeft.indexOf('publickey') !== -1) return 'publickey';
        return false;
      };
    } else {
      config.password = server.password;
      config.authHandler = function (methodsLeft) {
        if (!methodsLeft) return 'password';
        authMethods = methodsLeft;
        if (methodsLeft.indexOf('password') !== -1) return 'password';
        if (methodsLeft.indexOf('keyboard-interactive') !== -1) return 'keyboard-interactive';
        return false;
      };
    }

    try {
      conn.connect(config);
    } catch (e) {
      handlers.onError(formatError(e));
    }
    return conn;
  }

  /* 家目录：realpath('.') → OpenSSH expand-path 扩展 → exec $HOME → 约定路径兜底 */
  function resolveHome(conn, sftp, server, cb) {
    var fallback = server.username === 'root' ? '/root' : '/home/' + server.username;

    function execFallback() {
      var finished = false;
      var finish = function (path) {
        if (finished) return;
        finished = true;
        cb(path);
      };
      try {
        conn.exec('echo $HOME', function (err, stream) {
          if (err) return finish(fallback);
          var out = '';
          stream.on('data', function (chunk) { out += chunk.toString(); });
          stream.on('close', function () {
            var p = out.trim().split('\n')[0];
            finish(p && p.charAt(0) === '/' ? p : fallback);
          });
          if (stream.stderr) stream.stderr.on('data', function () { /* 丢弃 */ });
        });
      } catch (e) {
        finish(fallback);
      }
      setTimeout(function () { finish(fallback); }, 3000);
    }

    function tryExpand() {
      try {
        sftp.ext_openssh_expandPath('~', function (err, path) {
          if (!err && path && typeof path === 'string' && path.charAt(0) === '/') return cb(path);
          execFallback();
        });
      } catch (e) {
        execFallback();
      }
    }

    try {
      sftp.realpath('.', function (err, abs) {
        if (!err && abs && typeof abs === 'string' && abs.charAt(0) === '/') return cb(abs);
        tryExpand();
      });
    } catch (e) {
      tryExpand();
    }
  }

  /* 读取远端 /etc/passwd 与 /etc/group，把数字 uid/gid 映射成用户名和用户组名；
   * 失败或超时静默忽略，此时仍可用 longname 或数字 uid/gid 展示。 */
  function parseNameMaps(text, uidMap, gidMap) {
    String(text || '').split(/\r?\n/).forEach(function (line) {
      if (!line || line.charAt(0) === '#') return;
      var p = line.split(':');
      if (p.length >= 6 && /^\d+$/.test(p[2])) uidMap[p[2]] = p[0];
      else if (p.length === 4 && /^\d+$/.test(p[2])) gidMap[p[2]] = p[0];
    });
  }

  function loadNameMaps(conn, session) {
    var finished = false;
    var timer = setTimeout(function () { finished = true; }, 2500);
    try {
      conn.exec('cat /etc/passwd /etc/group', function (err, stream) {
        if (err) { finished = true; clearTimeout(timer); return; }
        var out = '';
        var done = function () {
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          parseNameMaps(out, session.uidMap, session.gidMap);
        };
        stream.on('data', function (chunk) { out += chunk.toString(); });
        stream.on('close', done);
        stream.on('error', done);
        if (stream.stderr) stream.stderr.on('data', function () { /* 忽略 */ });
      });
    } catch (e) { finished = true; clearTimeout(timer); }
  }

  /* 从 longname（形如 "-rw-r--r-- 1 root root 22.8K Dec 29 20:44 server.js"）
   * 或 attrs.uid / attrs.gid 解析用户与用户组；数字 id 优先用 /etc/passwd、/etc/group 翻译。 */
  function resolveOwnerGroup(attrs, longname, uidMap, gidMap) {
    var parts = String(longname || '').trim().split(/\s+/);
    var looksLikeLong = parts.length >= 4 && /^[-dlcbps]/.test(parts[0]);
    var uid = attrs.uid != null ? String(attrs.uid) : '';
    var gid = attrs.gid != null ? String(attrs.gid) : '';
    var owner = looksLikeLong ? parts[2] : '';
    var group = looksLikeLong ? parts[3] : '';
    if (!owner || /^\d+$/.test(owner)) {
      owner = uidMap[owner || uid] || owner || uid || '—';
    }
    if (!group || /^\d+$/.test(group)) {
      group = gidMap[group || gid] || group || gid || '—';
    }
    return { owner: owner, group: group, uid: uid, gid: gid };
  }

  /* 兼容传入 session（含 uidMap/gidMap）或单独的 sftp 对象 */
  function listDir(sessionOrSftp, path, cb) {
    var sftp = sessionOrSftp && sessionOrSftp.sftp ? sessionOrSftp.sftp : sessionOrSftp;
    var uidMap = (sessionOrSftp && sessionOrSftp.uidMap) || {};
    var gidMap = (sessionOrSftp && sessionOrSftp.gidMap) || {};
    try {
      sftp.readdir(path, function (err, list) {
        if (err) return cb(err);
        var files = (list || []).map(function (item) {
          var attrs = item.attrs || {};
          var longname = item.longname || '';
          var isDir = typeof attrs.isDirectory === 'function'
            ? attrs.isDirectory()
            : longname.charAt(0) === 'd';
          var og = resolveOwnerGroup(attrs, longname, uidMap, gidMap);
          return {
            name: item.filename,
            isDir: isDir,
            size: Number(attrs.size) || 0,
            mtime: Number(attrs.mtime) || 0,
            mode: longname.split(' ')[0] || '',
            uid: og.uid,
            gid: og.gid,
            owner: og.owner,
            group: og.group
          };
        }).filter(function (f) { return f.name !== '.' && f.name !== '..'; });

        files.sort(function (a, b) {
          if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
          return a.name.localeCompare(b.name, 'zh-CN');
        });
        cb(null, files);
      });
    } catch (e) {
      cb(e);
    }
  }

  scope.SftpClient = {
    connect: connect,
    listDir: listDir,
    joinPath: joinPath,
    parentPath: parentPath,
    formatSize: formatSize,
    formatTime: formatTime,
    formatError: formatError,
    expandKeyPath: expandKeyPath
  };
})(window);
