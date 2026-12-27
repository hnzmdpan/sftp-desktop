/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 收藏夹管理弹窗：左侧全部服务器，右侧该服务器的收藏列表
 * 前 3 列（名称 / 本地路径 / 远程路径）为文本框，第 4 列为收藏时间（纯文本），
 * 第 5 列为「修改」「删除」按钮；修改写回 SQLite 并通知主窗口刷新。 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var serverListEl = $('serverList');
  var tableWrapEl = $('tableWrap');
  var titleEl = $('fmTitle');
  var subEl = $('fmSub');
  var statusEl = $('status');
  var selectedId = null;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function serverLabel(s) {
    return (s.username || '') + '@' + (s.host || '');
  }

  function displayTitle(s) {
    return s.name ? s.name + ' · ' + serverLabel(s) : serverLabel(s);
  }

  function fmtTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) +
      ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function setStatus(msg, kind) {
    statusEl.textContent = msg || '';
    statusEl.className = 'fm-status' + (kind ? ' ' + kind : '');
  }

  function close() {
    try {
      if (typeof nw !== 'undefined' && nw.Window) nw.Window.get().close();
    } catch (e) { /* 非 NW.js 环境 */ }
  }

  function renderServers() {
    var servers = ServerStore.list() || [];
    $('serverCount').textContent = String(servers.length);
    serverListEl.innerHTML = '';
    if (!servers.length) {
      serverListEl.appendChild(el('div', 'fm-side-empty', '暂无服务器'));
      return;
    }
    if (!selectedId || !servers.some(function (s) { return s.id === selectedId; })) {
      selectedId = servers[0].id;
    }
    servers.forEach(function (s) {
      var btn = el('button', 'fm-server' + (s.id === selectedId ? ' active' : ''));
      btn.type = 'button';
      var count = (FavoritesStore.list(s.id) || []).length;
      var name = el('span', 'fm-server-name', displayTitle(s));
      name.title = displayTitle(s);
      btn.appendChild(name);
      btn.appendChild(el('span', 'fm-server-badge', String(count)));
      btn.addEventListener('click', function () {
        selectedId = s.id;
        setStatus('');
        renderServers();
        renderFavorites();
      });
      serverListEl.appendChild(btn);
    });
  }

  function makeInput(fav, field, value, label) {
    var input = document.createElement('input');
    input.type = 'text';
    input.className = 'fm-input';
    input.value = value || '';
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.dataset.field = field;
    input.setAttribute('aria-label', label);
    input.title = value || '';
    input.addEventListener('input', function () {
      var row = input.closest('tr');
      if (row) row.classList.remove('invalid');
      if (statusEl.classList.contains('error')) setStatus('');
    });
    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        var row = input.closest('tr');
        if (row) doEdit(fav, row);
      }
    });
    return input;
  }

  function doEdit(fav, row) {
    var title = row.querySelector('[data-field="title"]').value.trim();
    var localPath = row.querySelector('[data-field="localPath"]').value.trim();
    var remotePath = row.querySelector('[data-field="remotePath"]').value.trim();
    if (!title || !localPath || !remotePath) {
      row.classList.add('invalid');
      setStatus('名称、本地路径、远程路径均不能为空', 'error');
      return;
    }
    FavoritesStore.update(fav.id, { title: title, localPath: localPath, remotePath: remotePath });
    FavoritesStore.notifyChanged();
    setStatus('已修改收藏「' + title + '」', 'ok');
    renderServers();
    renderFavorites();
  }

  function doDelete(fav) {
    if (!window.confirm('确定删除收藏「' + fav.title + '」吗？')) return;
    FavoritesStore.remove(fav.id);
    FavoritesStore.notifyChanged();
    setStatus('已删除收藏「' + fav.title + '」', 'ok');
    renderServers();
    renderFavorites();
  }

  function doAdd() {
    try {
      if (typeof nw === 'undefined' || !nw.Window) return;
      window.ModalWindow.open('favorite.html?server=' + encodeURIComponent(selectedId || ''), {
        title: '添加收藏',
        width: 440,
        height: 420,
        position: 'center',
        resizable: false,
        focus: true,
        show: true
      });
    } catch (e) {
      setStatus('无法打开添加收藏窗口：' + (e.message || String(e)), 'error');
    }
  }

  function doClearAll() {
    var servers = ServerStore.list() || [];
    var server = servers.filter(function (s) { return s.id === selectedId; })[0];
    if (!server) return;
    var favorites = FavoritesStore.list(server.id) || [];
    if (!favorites.length) return;
    if (!window.confirm('确定清除「' + displayTitle(server) + '」下的全部 ' + favorites.length +
      ' 条收藏吗？\n\n清除后不可恢复，其他服务器的收藏不受影响。')) return;
    FavoritesStore.clearByServer(server.id);
    FavoritesStore.notifyChanged();
    setStatus('已清除「' + displayTitle(server) + '」下的 ' + favorites.length + ' 条收藏', 'ok');
    renderServers();
    renderFavorites();
  }

  function renderFavorites() {
    var servers = ServerStore.list() || [];
    var server = servers.filter(function (s) { return s.id === selectedId; })[0];
    var clearBtn = $('btnClearAll');
    tableWrapEl.innerHTML = '';
    if (!server) {
      titleEl.textContent = '收藏夹管理';
      subEl.textContent = '选择左侧服务器查看其收藏';
      clearBtn.disabled = true;
      return;
    }
    var favorites = FavoritesStore.list(server.id) || [];
    titleEl.textContent = '收藏夹 · ' + displayTitle(server);
    subEl.textContent = '共 ' + favorites.length + ' 条收藏 · 前 3 列可直接修改后点「修改」保存';
    clearBtn.disabled = !favorites.length;
    clearBtn.title = favorites.length
      ? '清除当前服务器下的全部 ' + favorites.length + ' 条收藏'
      : '当前服务器暂无收藏';
    if (!favorites.length) {
      tableWrapEl.appendChild(el('div', 'fm-empty', '该服务器暂无收藏'));
      return;
    }

    var table = el('table', 'fm-table');
    var thead = el('thead');
    var headRow = el('tr');
    ['名称', '本地路径', '远程路径', '收藏时间', '操作'].forEach(function (h) {
      headRow.appendChild(el('th', '', h));
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = el('tbody');
    favorites.forEach(function (f) {
      var tr = el('tr', 'fm-row');
      tr.dataset.favId = f.id;

      var tdTitle = el('td');
      tdTitle.appendChild(makeInput(f, 'title', f.title, '名称'));

      var tdLocal = el('td');
      tdLocal.appendChild(makeInput(f, 'localPath', f.localPath, '本地路径'));

      var tdRemote = el('td');
      tdRemote.appendChild(makeInput(f, 'remotePath', f.remotePath, '远程路径'));

      var tdTime = el('td');
      tdTime.appendChild(el('span', 'fm-time', fmtTime(f.createdAt)));

      var tdOps = el('td');
      var ops = el('div', 'fm-ops');
      var editBtn = el('button', 'fm-btn', '修改');
      editBtn.type = 'button';
      editBtn.addEventListener('click', function () { doEdit(f, tr); });
      var delBtn = el('button', 'fm-btn danger', '删除');
      delBtn.type = 'button';
      delBtn.addEventListener('click', function () { doDelete(f); });
      ops.appendChild(editBtn);
      ops.appendChild(delBtn);
      tdOps.appendChild(ops);

      tr.appendChild(tdTitle);
      tr.appendChild(tdLocal);
      tr.appendChild(tdRemote);
      tr.appendChild(tdTime);
      tr.appendChild(tdOps);
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    tableWrapEl.appendChild(table);
  }

  try {
    nw.Window.get().on('focus', function () {
      var active = document.activeElement;
      if (active && active.tagName === 'INPUT' && active.closest('.fm-row')) return;
      renderServers();
      renderFavorites();
    });
  } catch (e) { /* 非 NW.js 环境 */ }

  $('btnAdd').addEventListener('click', doAdd);
  $('btnClearAll').addEventListener('click', doClearAll);
  $('btnClose').addEventListener('click', close);
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') close();
  });

  renderServers();
  renderFavorites();
})();
