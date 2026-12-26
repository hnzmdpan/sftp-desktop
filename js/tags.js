/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 标签编辑弹窗：空格分隔输入多个标签，保存后按服务器写入 SQLite */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var input = $('tagInput');
  var row = $('row-tags');
  var err = $('err-tags');
  var preview = $('tagPreview');
  var saving = false;

  var query = new URLSearchParams(location.search || '');
  var serverId = query.get('server') || '';
  var current = serverId ? ServerStore.get(serverId) : null;

  if (!current) {
    $('serverTitle').textContent = '未找到该服务器，请关闭窗口后重试';
    input.disabled = true;
    $('btnSave').disabled = true;
  } else {
    var label = current.username + '@' + current.host;
    $('serverTitle').textContent = (current.name ? current.name + ' · ' + label : label) +
      '（最多 ' + TagStore.maxTags + ' 个标签，每个不超过 ' + TagStore.maxTagLength + ' 字）';
    input.value = (current.tags || []).join(' ');
  }

  function setError(msg) {
    err.textContent = msg || '';
    row.classList.toggle('invalid', !!msg);
  }

  function parseInput() {
    var raw = String(input.value || '').replace(/\u3000/g, ' ');
    return raw.split(/[\s,，]+/).map(function (t) { return t.trim(); }).filter(Boolean);
  }

  function renderPreview() {
    preview.innerHTML = '';
    var seen = {};
    var tokens = parseInput();
    var valid = [];
    tokens.forEach(function (t) {
      if (seen[t] || t.length > TagStore.maxTagLength || valid.length >= TagStore.maxTags) return;
      seen[t] = true;
      valid.push(t);
    });
    if (!valid.length) {
      preview.appendChild(document.createTextNode('暂无标签'));
      preview.firstChild.className = 'preview-empty';
      return;
    }
    valid.forEach(function (t) {
      var chip = document.createElement('span');
      chip.className = 'server-tag tag-c-' + TagStore.colorIndex(t);
      chip.textContent = t;
      chip.title = t;
      preview.appendChild(chip);
    });
  }

  function close() {
    try {
      if (typeof nw !== 'undefined' && nw.Window) nw.Window.get().close();
    } catch (e) { /* 非 NW.js 环境 */ }
  }

  function submit(ev) {
    if (ev) ev.preventDefault();
    if (saving || !current) return;
    var tokens = parseInput();
    var seen = {};
    var tags = [];
    for (var i = 0; i < tokens.length; i++) {
      var t = tokens[i];
      if (t.length > TagStore.maxTagLength) {
        setError('标签「' + t.slice(0, 12) + '…」不能超过 ' + TagStore.maxTagLength + ' 个字符');
        input.focus();
        return;
      }
      if (seen[t]) continue;
      seen[t] = true;
      tags.push(t);
    }
    if (tags.length > TagStore.maxTags) {
      setError('最多只能设置 ' + TagStore.maxTags + ' 个标签');
      input.focus();
      return;
    }
    setError('');
    saving = true;
    ServerStore.setTags(serverId, tags);
    close();
  }

  input.addEventListener('input', function () { setError(''); renderPreview(); });
  $('form').addEventListener('submit', submit);
  $('btnCancel').addEventListener('click', close);
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') close();
  });
  renderPreview();
  input.focus();
})();
