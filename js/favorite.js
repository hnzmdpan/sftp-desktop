/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 收藏弹窗：本地路径 + 远程路径 + 可编辑标题（默认「本地末级目录 <--> 远程末级目录」） */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var params = new URLSearchParams(location.search);
  var serverId = params.get('server') || '';
  var localInput = $('localPath');
  var remoteInput = $('remotePath');
  var titleInput = $('favTitle');
  var titleEdited = false;
  var saving = false;

  function setError(rowId, errId, msg) {
    $(rowId).classList.toggle('invalid', !!msg);
    $(errId).textContent = msg || '';
  }

  function clearErrors() {
    setError('row-localPath', 'err-localPath', '');
    setError('row-remotePath', 'err-remotePath', '');
    setError('row-title', 'err-title', '');
  }

  function baseName(p) {
    var s = String(p || '').trim().replace(/\\/g, '/').replace(/\/+$/, '');
    if (!s) return '';
    var idx = s.lastIndexOf('/');
    return idx === -1 ? s : s.slice(idx + 1);
  }

  function defaultTitle() {
    var a = baseName(localInput.value);
    var b = baseName(remoteInput.value);
    if (a && b) return a + ' <--> ' + b;
    return a || b || '';
  }

  function syncTitle() {
    if (titleEdited) return;
    titleInput.value = defaultTitle();
  }

  function close() {
    try {
      if (typeof nw !== 'undefined' && nw.Window) nw.Window.get().close();
    } catch (e) { /* 非 NW.js 环境 */ }
  }

  function submit(ev) {
    if (ev) ev.preventDefault();
    if (saving) return;
    var localPath = String(localInput.value || '').trim();
    var remotePath = String(remoteInput.value || '').trim();
    var title = String(titleInput.value || '').trim();
    clearErrors();
    var ok = true;
    if (!localPath) { setError('row-localPath', 'err-localPath', '请输入本地路径'); ok = false; }
    if (!remotePath) { setError('row-remotePath', 'err-remotePath', '请输入远程服务器路径'); ok = false; }
    if (!title) { setError('row-title', 'err-title', '请输入收藏标题'); ok = false; }
    if (title.length > 80) { setError('row-title', 'err-title', '标题不能超过 80 个字符'); ok = false; }
    if (!ok) return;

    saving = true;
    FavoritesStore.add({
      serverId: serverId,
      localPath: localPath,
      remotePath: remotePath,
      title: title
    });
    FavoritesStore.notifyChanged();
    close();
  }

  localInput.value = params.get('local') || '';
  remoteInput.value = params.get('remote') || '';
  syncTitle();

  localInput.addEventListener('input', function () { clearErrors(); syncTitle(); });
  remoteInput.addEventListener('input', function () { clearErrors(); syncTitle(); });
  titleInput.addEventListener('input', function () { titleEdited = true; setError('row-title', 'err-title', ''); });
  $('form').addEventListener('submit', submit);
  $('btnCancel').addEventListener('click', close);
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') close();
  });
})();
