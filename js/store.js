/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 服务器连接信息存储层（SQLite）
 * 使用 NW.js 内置 Node 的 node:sqlite（DatabaseSync），无需任何原生模块或 npm 依赖。
 * 数据库与加密密钥固定放在用户家目录~/.sftp-dektop/config/ 下（三平台一致）：
 *   sftp.sqlite       服务器 / 分组 / 收藏 / 标签颜色
 *   .sftp-crypto.key  AES-256-GCM 密钥
 * 旧版位于 nw.App.getDataPath()（如 ~/Library/Application Support/sftp-dektop/Default）
 * 或 sftp-macos 等目录，首次启动会自动把旧数据库与配套密钥一起复制过来（不删原件）。
 * 数据库与密钥文件权限 0600（POSIX）；Windows 无 POSIX 权限位，跳过 chmod。
 * 服务器的 IP / 账号 / 密码以 AES-256-GCM 加密落盘，读取时解密，对外 API 仍是明文。
 * 对外 API：ServerStore（list/get/add/update/setTags/remove/notifyChanged/dataPath/dataDir）
 *           GroupStore（list/get/add/rename/remove/notifyChanged）
 *           FavoritesStore（list/add/update/incrementUse/remove/clearByServer/notifyChanged）
 *           TagStore（colorIndex/paletteSize/list）。
 */
(function (scope) {
  'use strict';

  var fs = require('fs');
  var os = require('os');
  var path = require('path');
  var crypto = require('crypto');
  var DatabaseSync = require('node:sqlite').DatabaseSync;
  var APP_DIR_NAME = 'sftp-dektop';
  var OLD_DIR_NAME = 'sftp-macos';   // 旧版数据目录，仅用于首次迁移

  /* 服务器 IP / 账号 / 密码在 SQLite 中以 AES-256-GCM 密文保存。
   * 密钥为首次启动时随机生成的 32 字节文件，放在数据目录（权限 0600），
   * 不随安装包分发；读取时自动解密，对外 ServerStore API 仍返回明文。
   * 请备份数据目录下的 .sftp-crypto.key，丢失后无法还原已加密的凭据。 */
  var CIPHER_PREFIX = 'enc:v1:';
  var cryptoKey = null;

  function cryptoKeyPath() { return path.join(dataDir(), '.sftp-crypto.key'); }

  function getCryptoKey() {
    if (cryptoKey) return cryptoKey;
    var file = cryptoKeyPath();
    try {
      if (fs.existsSync(file)) {
        var existing = fs.readFileSync(file);
        if (existing.length === 32) { cryptoKey = existing; return cryptoKey; }
      }
    } catch (e) { console.error('[sftp] 读取加密密钥失败：', e); }
    var fresh = crypto.randomBytes(32);
    try {
      fs.mkdirSync(dataDir(), { recursive: true });
      fs.writeFileSync(file, fresh, { mode: 0o600 });
      if (platform() !== 'win32') {
        try { fs.chmodSync(file, 0o600); } catch (e) { /* 忽略 */ }
      }
    } catch (e) {
      console.error('[sftp] 保存加密密钥失败：', e);
    }
    cryptoKey = fresh;
    return cryptoKey;
  }

  function encryptField(value) {
    if (value === null || value === undefined || value === '') return value;
    var text = String(value);
    if (text.indexOf(CIPHER_PREFIX) === 0) return text;   // 已是密文，幂等
    var iv = crypto.randomBytes(12);
    var cipher = crypto.createCipheriv('aes-256-gcm', getCryptoKey(), iv);
    var ct = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return CIPHER_PREFIX + Buffer.concat([iv, cipher.getAuthTag(), ct]).toString('base64');
  }

  function decryptField(value) {
    if (value === null || value === undefined || value === '') return value;
    var text = String(value);
    if (text.indexOf(CIPHER_PREFIX) !== 0) return text;   // 兼容尚未迁移的旧明文
    try {
      var raw = Buffer.from(text.slice(CIPHER_PREFIX.length), 'base64');
      var iv = raw.slice(0, 12);
      var tag = raw.slice(12, 28);
      var ct = raw.slice(28);
      var decipher = crypto.createDecipheriv('aes-256-gcm', getCryptoKey(), iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
    } catch (e) {
      console.error('[sftp] 解密失败（密钥文件可能已丢失）：' + cryptoKeyPath(), e.message);
      return '';
    }
  }

  var db = null;

  function platform() {
    return (typeof process !== 'undefined' && process.platform) ? process.platform : '';
  }

  function homeDir() {
    try { return os.homedir(); } catch (e) { return process.env.HOME || '.'; }
  }

  /* 业务数据固定落在用户家目录/.sftp-dektop/config，三平台一致 */
  function dataDir() {
    return path.join(homeDir(), '.sftp-dektop', 'config');
  }

  function dataPath() { return path.join(dataDir(), 'sftp.sqlite'); }
  function legacyPath() { return path.join(dataDir(), 'servers.json'); }

  /* 旧版本的数据目录：NW.js getDataPath() 及各平台惯例目录（含旧标识 sftp-macos）。
   * 若新目录还没有数据库，就从这些目录把数据库与配套密钥一起复制过来（不删原件）。 */
  function legacyDataDirs() {
    var home = homeDir();
    var env = process.env || {};
    var names = [APP_DIR_NAME, OLD_DIR_NAME];
    var bases = [];
    try {
      if (typeof nw !== 'undefined' && nw.App && nw.App.getDataPath) {
        var p = nw.App.getDataPath();
        if (p && typeof p === 'string') bases.push(p);
      }
    } catch (e) { /* 非 NW.js 环境 */ }
    bases.push(path.join(home, '.sftp-dektop'));
    bases.push(path.join(home, '.sftp-macos'));
    if (platform() === 'win32') {
      var local = env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
      var roaming = env.APPDATA || path.join(home, 'AppData', 'Roaming');
      names.forEach(function (n) {
        bases.push(path.join(local, n));
        bases.push(path.join(roaming, n));
      });
    } else if (platform() === 'darwin') {
      var support = path.join(home, 'Library', 'Application Support');
      names.forEach(function (n) { bases.push(path.join(support, n)); });
      bases.push(path.join(support, 'io.nwjs.nwjs'));
    } else {
      var xdg = env.XDG_CONFIG_HOME;
      var config = (xdg && path.isAbsolute(xdg)) ? xdg : path.join(home, '.config');
      names.forEach(function (n) { bases.push(path.join(config, n)); });
    }
    // NW.js 的 getDataPath() 通常落在 <基准>/Default，各布局都找一遍
    var out = [];
    var seen = {};
    bases.forEach(function (b) {
      [path.join(b, 'Default'), b, path.join(b, 'config')].forEach(function (d) {
        var key = path.resolve(d);
        if (seen[key] || key === path.resolve(dataDir())) return;
        seen[key] = true;
        out.push(d);
      });
    });
    return out;
  }

  function copyIfMissing(src, dst) {
    if (fs.existsSync(dst) || !fs.existsSync(src)) return false;
    try {
      // 跳过 0 字节的残留空库，继续找真正有数据的旧库
      if (fs.statSync(src).size <= 0) return false;
      fs.copyFileSync(src, dst);
      return true;
    } catch (e) { return false; }
  }

  function chmodPrivate(file) {
    if (platform() === 'win32') return;
    try { fs.chmodSync(file, 0o600); } catch (e) { /* 忽略 */ }
  }

  function migrateMissingKey() {
    var dirs = legacyDataDirs();
    for (var i = 0; i < dirs.length; i++) {
      var src = path.join(dirs[i], '.sftp-crypto.key');
      if (!fs.existsSync(src)) continue;
      try {
        if (copyIfMissing(src, cryptoKeyPath())) {
          chmodPrivate(cryptoKeyPath());
          console.info('[sftp] 已从旧数据目录补齐加密密钥：' + src);
        }
        return;
      } catch (e) { /* 继续找 */ }
    }
  }

  function migrateOldData() {
    var target = dataPath();
    if (fs.existsSync(target)) {
      // 数据库已就位但密钥缺失时，从旧目录补齐配套密钥，避免密文解不开
      if (!fs.existsSync(cryptoKeyPath())) migrateMissingKey();
      return;
    }
    var dir = dataDir();
    var dirs = legacyDataDirs();
    for (var i = 0; i < dirs.length; i++) {
      var src = path.join(dirs[i], 'sftp.sqlite');
      if (path.resolve(src) === path.resolve(target)) continue;
      if (!fs.existsSync(src)) continue;
      try {
        fs.mkdirSync(dir, { recursive: true });
        if (copyIfMissing(src, target)) {
          // 密钥必须与数据库成对迁移，否则旧密文无法解密
          if (copyIfMissing(path.join(dirs[i], '.sftp-crypto.key'), cryptoKeyPath())) {
            chmodPrivate(cryptoKeyPath());
          }
          copyIfMissing(path.join(dirs[i], 'servers.json'), legacyPath());
          console.info('[sftp] 已从旧数据目录迁移数据库与密钥：' + src);
          return;
        }
      } catch (e) {
        console.error('[sftp] 迁移旧数据目录失败：', e);
      }
    }
  }

  function open() {
    if (db) return db;
    try { fs.mkdirSync(dataDir(), { recursive: true }); } catch (e) { /* 已存在 */ }
    migrateOldData();

    db = new DatabaseSync(dataPath());
    db.exec('PRAGMA foreign_keys = ON');
    db.exec([
      'CREATE TABLE IF NOT EXISTS servers (',
      '  id          TEXT PRIMARY KEY,',
      '  name        TEXT NOT NULL DEFAULT \'\',',
      '  host        TEXT NOT NULL,',
      '  port        INTEGER NOT NULL DEFAULT 22,',
      '  username    TEXT NOT NULL,',
      '  password    TEXT NOT NULL,',
      '  auth_type   TEXT NOT NULL DEFAULT \'password\',',
      '  private_key TEXT NOT NULL DEFAULT \'\',',
      '  created_at  TEXT NOT NULL,',
      '  updated_at  TEXT NOT NULL',
      ');',
      'CREATE INDEX IF NOT EXISTS idx_servers_created_at ON servers(created_at);',
      'CREATE TABLE IF NOT EXISTS groups (',
      '  id          TEXT PRIMARY KEY,',
      '  name        TEXT NOT NULL UNIQUE,',
      '  created_at  TEXT NOT NULL,',
      '  updated_at  TEXT NOT NULL',
      ');',
      'CREATE INDEX IF NOT EXISTS idx_groups_created_at ON groups(created_at);',
      'CREATE TABLE IF NOT EXISTS favorites (',
      '  id          TEXT PRIMARY KEY,',
      '  server_id   TEXT NOT NULL,',
      '  local_path  TEXT NOT NULL,',
      '  remote_path TEXT NOT NULL,',
      '  title       TEXT NOT NULL,',
      '  use_count   INTEGER NOT NULL DEFAULT 0,',
      '  created_at  TEXT NOT NULL,',
      '  updated_at  TEXT NOT NULL',
      ');',
      'CREATE INDEX IF NOT EXISTS idx_favorites_server ON favorites(server_id, use_count DESC, created_at DESC);',
      'CREATE TABLE IF NOT EXISTS tag_colors (',
      '  name        TEXT PRIMARY KEY,',
      '  color_index INTEGER NOT NULL,',
      '  created_at  TEXT NOT NULL',
      ');'
    ].join('\n'));
    ensureColumns();

    if (platform() !== 'win32') {
      try { fs.chmodSync(dataPath(), 0o600); } catch (e) { /* 权限不足或非 POSIX 文件系统 */ }
    }
    migrateLegacy();
    encryptLegacyPlaintext();
    return db;
  }

  /* 一次性把旧库中明文的 IP / 账号 / 密码改为密文（幂等，可重复执行） */
  function encryptLegacyPlaintext() {
    try {
      var rows = db.prepare('SELECT id, host, username, password FROM servers').all();
      var stmt = db.prepare('UPDATE servers SET host = ?, username = ?, password = ? WHERE id = ?');
      var changed = 0;
      db.exec('BEGIN');
      rows.forEach(function (r) {
        var h = encryptField(r.host);
        var u = encryptField(r.username);
        var p = encryptField(r.password);
        if (h !== r.host || u !== r.username || p !== r.password) {
          stmt.run(h, u, p, r.id);
          changed++;
        }
      });
      db.exec('COMMIT');
      if (changed) console.info('[sftp] 已加密 ' + changed + ' 条服务器记录的 IP / 账号 / 密码');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch (ignored) { /* 无事务可回滚 */ }
      console.error('[sftp] 加密旧明文记录失败：', e);
    }
  }

  /* 旧版本数据库没有名称 / 登录方式 / 私钥路径列，启动时幂等补列。
   * 旧记录默认 name=''、auth_type='password'，行为与升级前完全一致。 */
  function ensureColumns() {
    try {
      var cols = db.prepare('PRAGMA table_info(servers)').all().map(function (r) { return r.name; });
      if (cols.indexOf('name') === -1) {
        db.exec("ALTER TABLE servers ADD COLUMN name TEXT NOT NULL DEFAULT ''");
      }
      if (cols.indexOf('auth_type') === -1) {
        db.exec("ALTER TABLE servers ADD COLUMN auth_type TEXT NOT NULL DEFAULT 'password'");
      }
      if (cols.indexOf('private_key') === -1) {
        db.exec("ALTER TABLE servers ADD COLUMN private_key TEXT NOT NULL DEFAULT ''");
      }
      if (cols.indexOf('group_id') === -1) {
        db.exec("ALTER TABLE servers ADD COLUMN group_id TEXT NOT NULL DEFAULT ''");
      }
      if (cols.indexOf('tags') === -1) {
        db.exec("ALTER TABLE servers ADD COLUMN tags TEXT NOT NULL DEFAULT ''");
      }
    } catch (e) {
      console.error('[sftp] 补充服务器字段失败：', e);
    }
  }

  function nameOf(record) {
    return record ? String(record.name || '').trim() : '';
  }

  function authTypeOf(record) {
    return record && record.authType === 'key' ? 'key' : 'password';
  }

  function privateKeyOf(record) {
    return record ? String(record.privateKey || '') : '';
  }

  function groupIdOf(record) {
    return record ? String(record.groupId || '') : '';
  }

  function groupNameOf(record) {
    return record ? String(record.name || '').trim() : '';
  }

  var PALETTE_SIZE = 12;
  var MAX_TAGS = 12;
  var MAX_TAG_LEN = 20;

  /* 标签以空格分隔保存；读取时拆成数组，自动去重并忽略空串 */
  function parseTags(value) {
    var raw = Array.isArray(value) ? value.join(' ') : String(value || '');
    var parts = raw.replace(/\u3000/g, ' ').split(/[\s,，]+/);
    var out = [];
    var seen = {};
    for (var i = 0; i < parts.length; i++) {
      var t = parts[i].trim();
      if (!t || t.length > MAX_TAG_LEN || seen[t]) continue;
      seen[t] = true;
      out.push(t);
      if (out.length >= MAX_TAGS) break;
    }
    return out;
  }

  function tagsOf(record) {
    if (!record || record.tags === undefined) return null;
    return parseTags(record.tags);
  }

  var colorCache = {};

  /* 为每个标签稳定分配一个颜色索引：同标签永远同色，不同标签优先取不同色 */
  function colorIndex(name) {
    var clean = String(name || '').trim();
    if (!clean) return 0;
    if (colorCache.hasOwnProperty(clean)) return colorCache[clean];
    var dbRef = open();
    var row = dbRef.prepare('SELECT color_index FROM tag_colors WHERE name = ?').get(clean);
    var idx;
    if (row) {
      idx = row.color_index % PALETTE_SIZE;
    } else {
      var used = {};
      dbRef.prepare('SELECT color_index FROM tag_colors').all().forEach(function (r) {
        used[r.color_index % PALETTE_SIZE] = true;
      });
      idx = 0;
      for (var i = 0; i < PALETTE_SIZE; i++) {
        if (!used[i]) { idx = i; break; }
      }
      if (used[idx]) idx = Object.keys(used).length % PALETTE_SIZE;
      dbRef.prepare('INSERT OR IGNORE INTO tag_colors (name, color_index, created_at) VALUES (?, ?, ?)')
        .run(clean, idx, new Date().toISOString());
      var check = dbRef.prepare('SELECT color_index FROM tag_colors WHERE name = ?').get(clean);
      if (check) idx = check.color_index % PALETTE_SIZE;
    }
    colorCache[clean] = idx;
    return idx;
  }

  function ensureTagColors(tags) {
    (tags || []).forEach(colorIndex);
  }

  /* 首次启动时把旧 servers.json 的数据一次性导入，成功后重命名为 .migrated */
  function migrateLegacy() {
    var file = legacyPath();
    if (!fs.existsSync(file)) return;
    try {
      var items = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!Array.isArray(items)) throw new Error('旧数据格式无效');
      var insert = db.prepare(
        'INSERT OR IGNORE INTO servers (id, host, port, username, password, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
      );
      db.exec('BEGIN');
      items.forEach(function (s) {
        if (!s || !s.id) return;
        var now = s.createdAt || new Date().toISOString();
        insert.run(
          s.id,
          encryptField(String(s.host || '')),
          Number(s.port) || 22,
          encryptField(String(s.username || '')),
          encryptField(String(s.password || '')),
          now,
          now
        );
      });
      db.exec('COMMIT');
      fs.renameSync(file, file + '.migrated');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch (ignored) { /* 无事务可回滚 */ }
      console.error('[sftp] 迁移 servers.json 失败：', e);
    }
  }

  function toServer(row) {
    return {
      id: row.id,
      name: row.name || '',
      host: decryptField(row.host),
      port: row.port,
      username: decryptField(row.username),
      password: decryptField(row.password),
      authType: row.auth_type === 'key' ? 'key' : 'password',
      privateKey: row.private_key || '',
      groupId: row.group_id || '',
      tags: parseTags(row.tags),
      createdAt: row.created_at
    };
  }

  function list() {
    try {
      return open()
        .prepare('SELECT id, name, host, port, username, password, auth_type, private_key, group_id, tags, created_at FROM servers ORDER BY created_at ASC')
        .all()
        .map(toServer);
    } catch (e) {
      console.error('[sftp] 读取服务器列表失败：', e);
      return [];
    }
  }

  function get(id) {
    try {
      var row = open()
        .prepare('SELECT id, name, host, port, username, password, auth_type, private_key, group_id, tags, created_at FROM servers WHERE id = ?')
        .get(id);
      return row ? toServer(row) : null;
    } catch (e) {
      console.error('[sftp] 读取服务器失败：', e);
      return null;
    }
  }

  function add(record) {
    var now = new Date().toISOString();
    var tags = tagsOf(record) || [];
    ensureTagColors(tags);
    var item = {
      id: 'srv_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      name: nameOf(record),
      host: String(record.host).trim(),
      port: Number(record.port),
      username: String(record.username).trim(),
      password: String(record.password),
      authType: authTypeOf(record),
      privateKey: privateKeyOf(record),
      tags: tags,
      createdAt: now
    };
    open().prepare(
      'INSERT INTO servers (id, name, host, port, username, password, auth_type, private_key, group_id, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(item.id, item.name, encryptField(item.host), item.port, encryptField(item.username), encryptField(item.password),
      item.authType, item.privateKey, groupIdOf(record), tags.join(' '), now, now);
    item.groupId = groupIdOf(record);
    return item;
  }

  function update(id, record) {
    var now = new Date().toISOString();
    // 表单编辑不传 groupId / tags 时保留原值，避免被重置
    var old = get(id) || {};
    var groupId = record && record.groupId !== undefined ? groupIdOf(record) : (old.groupId || '');
    var tags = tagsOf(record) !== null ? tagsOf(record) : (old.tags || []);
    ensureTagColors(tags);
    open().prepare(
      'UPDATE servers SET name = ?, host = ?, port = ?, username = ?, password = ?, auth_type = ?, private_key = ?, group_id = ?, tags = ?, updated_at = ? WHERE id = ?'
    ).run(
      nameOf(record),
      encryptField(String(record.host).trim()),
      Number(record.port),
      encryptField(String(record.username).trim()),
      encryptField(String(record.password)),
      authTypeOf(record),
      privateKeyOf(record),
      groupId,
      tags.join(' '),
      now,
      id
    );
    return get(id);
  }

  /* 只更新标签，不动连接凭据；空数组即清空标签 */
  function setTags(id, tags) {
    var list = parseTags(tags);
    ensureTagColors(list);
    open().prepare('UPDATE servers SET tags = ?, updated_at = ? WHERE id = ?')
      .run(list.join(' '), new Date().toISOString(), id);
    notifyChanged();
    return get(id);
  }

  function remove(id) {
    open().prepare('DELETE FROM servers WHERE id = ?').run(id);
  }

  /* 跨窗口通知：主窗口监听 'sftp:servers-changed' 后重新渲染。
   * NW.js 各窗口为独立渲染上下文，这里用三种手段互为兜底。 */
  function notifyChanged() {
    try {
      localStorage.setItem('sftp:servers:revision', String(Date.now()));
    } catch (e) { /* localStorage 不可用 */ }

    try {
      var g = (typeof global !== 'undefined') ? global : scope;
      if (g.__sftpEvents && g.__sftpEvents.emit) g.__sftpEvents.emit('servers-changed');
    } catch (e) { /* global 不共享 */ }

    try {
      nw.Window.getAll(function (wins) {
        wins.forEach(function (win) {
          try { win.eval(null, "window.dispatchEvent(new Event('sftp:servers-changed'))"); } catch (e) { /* 窗口尚未就绪 */ }
        });
      });
    } catch (e) { /* 非 NW.js 环境 */ }
  }

  function toGroup(row) {
    return { id: row.id, name: row.name, createdAt: row.created_at };
  }

  function listGroups() {
    try {
      return open()
        .prepare('SELECT id, name, created_at FROM groups ORDER BY created_at ASC')
        .all()
        .map(toGroup);
    } catch (e) {
      console.error('[sftp] 读取分组列表失败：', e);
      return [];
    }
  }

  function getGroup(id) {
    try {
      var row = open()
        .prepare('SELECT id, name, created_at FROM groups WHERE id = ?')
        .get(id);
      return row ? toGroup(row) : null;
    } catch (e) {
      console.error('[sftp] 读取分组失败：', e);
      return null;
    }
  }

  function addGroup(record) {
    var now = new Date().toISOString();
    var item = {
      id: 'grp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      name: groupNameOf(record),
      createdAt: now
    };
    open().prepare(
      'INSERT INTO groups (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)'
    ).run(item.id, item.name, now, now);
    return item;
  }

  /* 改名：非空、≤40 字、不可与其他分组重名；返回 { ok, group | error } */
  function renameGroup(id, name) {
    var clean = groupNameOf({ name: name });
    if (!clean) return { ok: false, error: '请输入分组名' };
    if (clean.length > 40) return { ok: false, error: '分组名不能超过 40 个字符' };
    var dup = open().prepare('SELECT id FROM groups WHERE name = ? AND id <> ?').get(clean, id);
    if (dup) return { ok: false, error: '分组名已存在，请换一个' };
    var now = new Date().toISOString();
    var res = open().prepare('UPDATE groups SET name = ?, updated_at = ? WHERE id = ?').run(clean, now, id);
    if (!res.changes) return { ok: false, error: '分组不存在或已被删除' };
    notifyChanged();
    return { ok: true, group: getGroup(id) };
  }

  function removeGroup(id) {
    var dbRef = open();
    dbRef.exec('BEGIN');
    try {
      dbRef.prepare("UPDATE servers SET group_id = '' WHERE group_id = ?").run(id);
      dbRef.prepare('DELETE FROM groups WHERE id = ?').run(id);
      dbRef.exec('COMMIT');
    } catch (e) {
      try { dbRef.exec('ROLLBACK'); } catch (ignored) { /* 无事务可回滚 */ }
      throw e;
    }
    notifyChanged();
  }

  scope.ServerStore = {
    list: list,
    get: get,
    add: add,
    update: update,
    setTags: setTags,
    remove: remove,
    notifyChanged: notifyChanged,
    dataPath: dataPath,
    dataDir: dataDir
  };

  scope.TagStore = {
    colorIndex: colorIndex,
    paletteSize: PALETTE_SIZE,
    maxTags: MAX_TAGS,
    maxTagLength: MAX_TAG_LEN
  };

  scope.GroupStore = {
    list: listGroups,
    get: getGroup,
    add: addGroup,
    rename: renameGroup,
    remove: removeGroup,
    notifyChanged: notifyChanged
  };

  function toFavorite(row) {
    return {
      id: row.id,
      serverId: row.server_id,
      localPath: row.local_path,
      remotePath: row.remote_path,
      title: row.title,
      useCount: row.use_count || 0,
      createdAt: row.created_at
    };
  }

  function listFavorites(serverId) {
    try {
      return open()
        .prepare('SELECT id, server_id, local_path, remote_path, title, use_count, created_at FROM favorites WHERE server_id = ? ORDER BY use_count DESC, created_at DESC')
        .all(String(serverId || ''))
        .map(toFavorite);
    } catch (e) {
      console.error('[sftp] 读取收藏列表失败：', e);
      return [];
    }
  }

  function addFavorite(record) {
    var now = new Date().toISOString();
    var item = {
      id: 'fav_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      serverId: String(record.serverId || ''),
      localPath: String(record.localPath || '').trim(),
      remotePath: String(record.remotePath || '').trim(),
      title: String(record.title || '').trim(),
      useCount: 0,
      createdAt: now
    };
    open().prepare(
      'INSERT INTO favorites (id, server_id, local_path, remote_path, title, use_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
    ).run(item.id, item.serverId, item.localPath, item.remotePath, item.title, 0, now, now);
    return item;
  }

  function incrementFavoriteUse(id) {
    open().prepare('UPDATE favorites SET use_count = use_count + 1, updated_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id);
  }

  function updateFavorite(id, record) {
    open().prepare(
      'UPDATE favorites SET title = ?, local_path = ?, remote_path = ?, updated_at = ? WHERE id = ?'
    ).run(
      String(record.title || '').trim(),
      String(record.localPath || '').trim(),
      String(record.remotePath || '').trim(),
      new Date().toISOString(),
      String(id)
    );
  }

  function removeFavorite(id) {
    open().prepare('DELETE FROM favorites WHERE id = ?').run(id);
  }

  function clearFavoritesByServer(serverId) {
    open().prepare('DELETE FROM favorites WHERE server_id = ?').run(String(serverId));
  }

  scope.FavoritesStore = {
    list: listFavorites,
    add: addFavorite,
    update: updateFavorite,
    incrementUse: incrementFavoriteUse,
    remove: removeFavorite,
    clearByServer: clearFavoritesByServer,
    notifyChanged: notifyChanged
  };
})(window);
