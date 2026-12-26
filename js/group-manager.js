/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 分组管理弹窗：列出所有真实分组（不含「未分组」），支持改名与删除 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var listEl = $('groupList');
  var statusEl = $('status');

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function setStatus(msg, kind) {
    statusEl.textContent = msg || '';
    statusEl.className = 'gm-status' + (kind ? ' ' + kind : '');
  }

  function close() {
    try {
      if (typeof nw !== 'undefined' && nw.Window) nw.Window.get().close();
    } catch (e) { /* 非 NW.js 环境 */ }
  }

  function render() {
    var groups = GroupStore.list() || [];
    listEl.innerHTML = '';
    if (!groups.length) {
      listEl.appendChild(el('div', 'gm-empty', '暂无分组，可在左侧服务器列表空白处右键新建'));
      return;
    }
    groups.forEach(function (g) {
      var row = el('div', 'gm-row');
      row.dataset.id = g.id;

      var input = document.createElement('input');
      input.type = 'text';
      input.value = g.name;
      input.maxLength = 40;
      input.spellcheck = false;
      input.autocomplete = 'off';
      input.setAttribute('aria-label', '分组名');
      input.addEventListener('input', function () {
        row.classList.remove('invalid');
        if (statusEl.classList.contains('error')) setStatus('');
      });
      input.addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter') { ev.preventDefault(); doRename(g.id, input, row); }
      });

      var renameBtn = el('button', 'gm-btn', '改名');
      renameBtn.type = 'button';
      renameBtn.addEventListener('click', function () { doRename(g.id, input, row); });

      var deleteBtn = el('button', 'gm-btn danger', '删除');
      deleteBtn.type = 'button';
      deleteBtn.addEventListener('click', function () { doDelete(g); });

      row.appendChild(input);
      row.appendChild(renameBtn);
      row.appendChild(deleteBtn);
      listEl.appendChild(row);
    });
  }

  function doRename(id, input, row) {
    var current = GroupStore.get(id);
    if (!current) { setStatus('分组不存在或已被删除', 'error'); render(); return; }
    var name = String(input.value || '').trim();
    if (name === current.name) {
      row.classList.remove('invalid');
      setStatus('名称未变化');
      return;
    }
    var result = GroupStore.rename(id, name);
    if (!result.ok) {
      setStatus(result.error, 'error');
      row.classList.add('invalid');
      input.focus();
      return;
    }
    row.classList.remove('invalid');
    setStatus('已改名为「' + result.group.name + '」', 'ok');
    render();
  }

  function doDelete(g) {
    var count = (ServerStore.list() || []).filter(function (s) { return s.groupId === g.id; }).length;
    var msg = '确定删除分组「' + g.name + '」吗？';
    if (count) msg += '\n该分组下的 ' + count + ' 台服务器将归到「未分组」。';
    if (!window.confirm(msg)) return;
    GroupStore.remove(g.id);
    setStatus('已删除分组「' + g.name + '」' + (count ? '，' + count + ' 台服务器已归到「未分组」' : ''), 'ok');
    render();
  }

  try {
    nw.Window.get().on('focus', function () {
      var active = document.activeElement;
      if (active && active.tagName === 'INPUT' && active.closest('.gm-row')) return;
      render();
    });
  } catch (e) { /* 非 NW.js 环境 */ }

  $('btnClose').addEventListener('click', close);
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') close();
  });
  render();
})();
