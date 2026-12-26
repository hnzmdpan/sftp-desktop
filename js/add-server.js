/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 添加 / 编辑服务器窗口：表单校验 + 保存
 * 新增：add-server.html        编辑：add-server.html?edit=<id>
 * 登录方式：password（密码登录）/ key（私钥登录），两者互斥且按方式分别必填。
 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var fields = ['name', 'host', 'port', 'username', 'authType', 'password', 'privateKey'];
  var DEFAULT_KEY = '~/.ssh/id_rsa';

  /* 编辑模式复用新增表单，打开时把原有连接信息全部带出来 */
  function editId() {
    var m = /[?&]edit=([^&]+)/.exec(window.location.search || '');
    return m ? decodeURIComponent(m[1]) : null;
  }

  var editing = editId();
  var original = editing ? ServerStore.get(editing) : null;

  function setError(name, message) {
    $('row-' + name).classList.toggle('invalid', !!message);
    $('err-' + name).textContent = message || '';
  }

  function clearErrors() {
    fields.forEach(function (name) { setError(name, ''); });
  }

  function authType() { return $('authType').value === 'key' ? 'key' : 'password'; }

  /* 只在当前登录方式下显示对应输入框，隐藏侧的错误一并清掉 */
  function applyAuthType() {
    var useKey = authType() === 'key';
    $('row-password').classList.toggle('hidden', useKey);
    $('row-privateKey').classList.toggle('hidden', !useKey);
    setError(useKey ? 'password' : 'privateKey', '');
  }

  function isIPv4(value) {
    var parts = value.split('.');
    if (parts.length !== 4) return false;
    return parts.every(function (p) {
      return /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255;
    });
  }

  function isHostname(value) {
    return /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*$/.test(value);
  }

  function validate(values) {
    clearErrors();
    var firstInvalid = null;
    function fail(name, message) {
      setError(name, message);
      if (!firstInvalid) firstInvalid = name;
    }

    if (!values.host) {
      fail('host', '请输入服务器 IP');
    } else if (!isIPv4(values.host) && !isHostname(values.host)) {
      fail('host', 'IP 地址或主机名格式不正确');
    }

    if (!values.port) {
      fail('port', '请输入端口');
    } else if (!/^\d+$/.test(values.port) || Number(values.port) < 1 || Number(values.port) > 65535) {
      fail('port', '端口需为 1–65535 的整数');
    }

    if (!values.username) fail('username', '请输入帐号');

    if (values.authType === 'key') {
      if (!values.privateKey) fail('privateKey', '请输入密钥文件路径');
    } else if (!values.password) {
      fail('password', '请输入密码');
    }

    if (firstInvalid) $(firstInvalid).focus();
    return !firstInvalid;
  }

  function readValues() {
    return {
      name: $('name').value.trim(),
      host: $('host').value.trim(),
      port: $('port').value.trim(),
      username: $('username').value.trim(),
      authType: authType(),
      password: $('password').value,
      privateKey: $('privateKey').value.trim()
    };
  }

  function closeWindow() {
    try { nw.Window.get().close(); } catch (e) { window.close(); }
  }

  $('form').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var values = readValues();
    if (!validate(values)) return;

    try {
      if (editing) {
        if (!original) throw new Error('要编辑的服务器已不存在');
        var updated = ServerStore.update(editing, values);
        if (!updated) throw new Error('记录可能已被删除');
      } else {
        ServerStore.add(values);
      }
      ServerStore.notifyChanged();
      closeWindow();
    } catch (e) {
      $('dialogNote').textContent = '保存失败：' + e.message;
      console.error('[sftp] 保存服务器失败', e);
    }
  });

  $('btnCancel').addEventListener('click', closeWindow);

  $('authType').addEventListener('change', function () {
    applyAuthType();
    setError('authType', '');
  });

  $('btnReveal').addEventListener('click', function () {
    var input = $('password');
    var show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    this.textContent = show ? '隐藏' : '显示';
    input.focus();
  });

  /* 原生文件选择对话框：默认定位到 ~/.ssh，选中后把绝对路径填入密钥框 */
  function browseKeyFile() {
    var input = document.createElement('input');
    input.type = 'file';
    input.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;opacity:0;';
    try {
      var os = require('os');
      var sep = (typeof process !== 'undefined' && process.platform === 'win32') ? '\\' : '/';
      input.setAttribute('nwworkingdir', os.homedir() + sep + '.ssh');
    } catch (e) { /* 非 NW.js 环境忽略 */ }
    document.body.appendChild(input);
    var finished = false;
    var cleanup = function () {
      if (finished) return;
      finished = true;
      try { input.remove(); } catch (e) { /* ignore */ }
    };
    input.addEventListener('change', function () {
      var value = input.value;
      cleanup();
      if (!value) return;
      $('privateKey').value = value;
      setError('privateKey', '');
      $('privateKey').focus();
    });
    input.addEventListener('cancel', cleanup);
    try { input.click(); } catch (e) { cleanup(); }
  }

  $('btnBrowseKey').addEventListener('click', browseKeyFile);

  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') closeWindow();
  });

  fields.forEach(function (name) {
    if (name === 'authType') return; // 上面已绑定 change
    $(name).addEventListener('input', function () { setError(name, ''); });
  });

  applyAuthType();

  if (editing) {
    document.title = '编辑服务器';
    $('dialogTitle').textContent = '编辑服务器';
    $('dialogSubtitle').textContent = '修改这台服务器的连接信息';
    $('btnSave').textContent = '保存修改';
    if (!original) {
      $('dialogNote').textContent = '要编辑的服务器已不存在，可能已被删除，请关闭窗口后重试。';
      $('btnSave').disabled = true;
    } else {
      $('name').value = original.name || '';
      $('host').value = original.host;
      $('port').value = String(original.port);
      $('username').value = original.username;
      $('password').value = original.password;
      $('authType').value = original.authType === 'key' ? 'key' : 'password';
      $('privateKey').value = original.privateKey || DEFAULT_KEY;
      applyAuthType();
      $('host').focus();
      $('host').select();
    }
  } else {
    $('privateKey').value = DEFAULT_KEY;
    $('host').focus();
  }
})();
