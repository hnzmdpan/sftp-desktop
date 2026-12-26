/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 主窗口：服务器列表与详情 */
(function (scope) {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var selectedId = null;
  var passwordVisible = false;
  var searchTerm = '';
  var selectedTags = {};

  function serverLabel(s) { return s.username + '@' + s.host; }
  function displayTitle(s) {
    return s.name ? s.name + ' · ' + serverLabel(s) : serverLabel(s);
  }

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function formatTime(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString('zh-CN', { hour12: false });
  }

  /* 标签块：颜色由 TagStore 按标签名稳定分配，同标签同色 */
  function tagChip(tag) {
    var idx = scope.TagStore ? scope.TagStore.colorIndex(tag) : 0;
    var chip = el('span', 'server-tag tag-c-' + idx, tag);
    chip.title = tag;
    return chip;
  }

  function addServerRow(list, s) {
    var label = serverLabel(s);
    var li = el('li', 'server-item' + (s.id === selectedId ? ' active' : ''));
    li.dataset.id = s.id;
    li.title = displayTitle(s) + ' · 端口 ' + s.port + '（双击连接）';
    li.appendChild(el('span', 'status-dot'));
    var text = el('div', 'item-text');
    var name = el('div', 'item-name', s.name || label);
    name.title = s.name || label;
    text.appendChild(name);
    var sub = el('div', 'item-sub', s.name ? label + ' · 端口 ' + s.port : '端口 ' + s.port);
    sub.title = sub.textContent;
    text.appendChild(sub);
    if (s.tags && s.tags.length) {
      var tagRow = el('div', 'tag-row');
      s.tags.forEach(function (t) { tagRow.appendChild(tagChip(t)); });
      text.appendChild(tagRow);
    }
    li.appendChild(text);
    list.appendChild(li);
  }

  function addGroupRow(list, name, count, empty) {
    var head = el('li', 'group-head');
    var title = el('span', 'group-name', name);
    title.title = name;
    head.appendChild(title);
    head.appendChild(el('span', 'group-count', String(count)));
    list.appendChild(head);
    if (empty) list.appendChild(el('li', 'group-empty', '暂无服务器'));
  }

  /* 侧栏标签筛选条：收集所有服务器上的标签，按颜色索引排序，点击切换过滤 */
  function renderTagFilter(servers) {
    var bar = $('tagFilterBar');
    bar.innerHTML = '';
    var seen = {};
    var allTags = [];
    servers.forEach(function (s) {
      (s.tags || []).forEach(function (t) {
        if (!seen[t]) { seen[t] = true; allTags.push(t); }
      });
    });
    allTags.forEach(function (t) { if (selectedTags[t] === undefined) selectedTags[t] = false; });
    Object.keys(selectedTags).forEach(function (t) { if (!seen[t]) delete selectedTags[t]; });
    allTags.sort(function (a, b) {
      var ca = scope.TagStore ? scope.TagStore.colorIndex(a) : 0;
      var cb = scope.TagStore ? scope.TagStore.colorIndex(b) : 0;
      return ca !== cb ? ca - cb : a.localeCompare(b, 'zh-CN');
    });

    if (!allTags.length) {
      bar.classList.add('hidden');
      return;
    }
    bar.classList.remove('hidden');
    allTags.forEach(function (t) {
      var chip = tagChip(t);
      chip.classList.add('tag-filter-chip');
      if (selectedTags[t]) chip.classList.add('active');
      chip.title = (selectedTags[t] ? '取消筛选：' : '按标签筛选：') + t;
      chip.addEventListener('click', function () {
        selectedTags[t] = !selectedTags[t];
        renderTagFilter(ServerStore.list());
        renderList(ServerStore.list());
      });
      bar.appendChild(chip);
    });
    if (Object.keys(selectedTags).some(function (t) { return selectedTags[t]; })) {
      var clear = el('button', 'tag-filter-clear', '清除');
      clear.type = 'button';
      clear.title = '清除标签筛选';
      clear.addEventListener('click', function () {
        selectedTags = {};
        renderTagFilter(ServerStore.list());
        renderList(ServerStore.list());
      });
      bar.appendChild(clear);
    }
  }

  function renderList(servers) {
    var list = $('serverList');
    list.innerHTML = '';
    var q = searchTerm.trim().toLowerCase();
    var activeTags = Object.keys(selectedTags).filter(function (t) { return selectedTags[t]; });
    var filtered = servers.filter(function (s) {
      var textOk = !q || [s.name, s.host, s.username, String(s.port), (s.tags || []).join(' ')]
        .join(' ').toLowerCase().indexOf(q) !== -1;
      var tagOk = !activeTags.length || (s.tags || []).some(function (t) { return selectedTags[t]; });
      return textOk && tagOk;
    });

    var filtering = !!q || activeTags.length > 0;
    var groups = scope.GroupStore ? scope.GroupStore.list() : [];
    if (!groups.length) {
      filtered.forEach(function (s) { addServerRow(list, s); });
    } else {
      var placed = {};
      groups.forEach(function (g) {
        var items = filtered.filter(function (s) { return s.groupId === g.id; });
        items.forEach(function (s) { placed[s.id] = true; });
        if (!filtering || items.length) addGroupRow(list, g.name, items.length, !filtering && !items.length);
        items.forEach(function (s) { addServerRow(list, s); });
      });
      var ungrouped = filtered.filter(function (s) { return !s.groupId || !placed[s.id]; });
      if (ungrouped.length) {
        addGroupRow(list, '未分组', ungrouped.length, false);
        ungrouped.forEach(function (s) { addServerRow(list, s); });
      }
    }

    $('serverCount').textContent = (q || activeTags.length)
      ? filtered.length + '/' + servers.length : String(servers.length);
    $('sidebarEmpty').classList.toggle('hidden', servers.length > 0);
    $('serverFilterEmpty').classList.toggle('hidden', !(servers.length > 0 && filtered.length === 0));
  }

  function renderDetail(servers) {
    var current = servers.filter(function (s) { return s.id === selectedId; })[0];
    if (!current) {
      if (selectedId) selectedId = null;
      $('welcome').classList.remove('hidden');
      $('detail').classList.add('hidden');
      $('toolbarTitle').textContent = '服务器';
      return;
    }
    $('welcome').classList.add('hidden');
    $('detail').classList.remove('hidden');
    $('toolbarTitle').textContent = displayTitle(current);
    $('detailName').textContent = current.name || serverLabel(current);
    $('detailSub').textContent = 'SFTP · ' + (current.name ? serverLabel(current) + ' · ' : '') + current.host + ':' + current.port;
    $('fieldHost').textContent = current.host;
    $('fieldPort').textContent = String(current.port);
    $('fieldUser').textContent = current.username;

    var pass = $('fieldPass');
    pass.innerHTML = '';
    if (current.authType === 'key') {
      // 密钥方式只保存路径，不涉及明文密码，直接展示且不需要显隐切换
      $('fieldAuthLabel').textContent = '密钥文件';
      pass.appendChild(el('span', 'plain', current.privateKey || '~/.ssh/id_rsa'));
    } else {
      $('fieldAuthLabel').textContent = '密码';
      pass.appendChild(el('span', passwordVisible ? 'plain' : 'masked', passwordVisible ? current.password : '••••••••'));
      var toggle = el('button', 'link-btn', passwordVisible ? '隐藏' : '显示');
      toggle.id = 'btnTogglePass';
      toggle.addEventListener('click', function () {
        passwordVisible = !passwordVisible;
        renderDetail(ServerStore.list());
      });
      pass.appendChild(toggle);
    }

    var fieldTags = $('fieldTags');
    fieldTags.innerHTML = '';
    if (current.tags && current.tags.length) {
      var tagsWrap = el('div', 'tag-row');
      current.tags.forEach(function (t) { tagsWrap.appendChild(tagChip(t)); });
      fieldTags.appendChild(tagsWrap);
    } else {
      fieldTags.appendChild(el('span', 'plain', '—'));
    }

    $('fieldTime').textContent = formatTime(current.createdAt);
  }

  /* 单击只更新选中态，不重建列表 DOM —— 否则双击的目标节点会被替换导致 dblclick 丢失 */
  function select(id) {
    selectedId = id;
    var items = document.querySelectorAll('#serverList .server-item');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('active', items[i].dataset.id === id);
    }
    renderDetail(ServerStore.list());
    if (SFTPTabs.activeId() !== 'home') SFTPTabs.activate('home');
  }

  function render() {
    var servers = ServerStore.list();
    if (selectedId && !servers.some(function (s) { return s.id === selectedId; })) {
      selectedId = null;
    }
    if (!selectedId && servers.length) selectedId = servers[0].id;
    renderTagFilter(servers);
    renderList(servers);
    renderDetail(servers);
    SFTPTabs.updateStatus();
  }

  $('serverSearch').addEventListener('input', function (ev) {
    searchTerm = ev.target.value || '';
    renderList(ServerStore.list());
  });

  $('serverList').addEventListener('click', function (ev) {
    var li = ev.target.closest('.server-item');
    if (li) select(li.dataset.id);
  });
  $('serverList').addEventListener('dblclick', function (ev) {
    var li = ev.target.closest('.server-item');
    if (li) SFTPTabs.openServer(li.dataset.id);
  });

  $('btnAdd').addEventListener('click', function () { SFTPMenu.openAddServer(); });
  $('btnAddWelcome').addEventListener('click', function () { SFTPMenu.openAddServer(); });

  function deleteServer(id) {
    var current = ServerStore.get(id);
    if (!current) return;
    if (!window.confirm('确定删除服务器 ' + displayTitle(current) + ' 吗？')) return;
    SFTPTabs.closeByServer(id);
    ServerStore.remove(id);
    if (selectedId === id) { selectedId = null; passwordVisible = false; }
    ServerStore.notifyChanged();
    render();
  }

  // 供菜单栏「编辑服务器…」取当前选中项
  window.SFTPApp = { getSelected: function () { return selectedId; } };

  $('btnEdit').addEventListener('click', function () {
    if (selectedId) SFTPMenu.openEditServer(selectedId);
  });

  $('btnDelete').addEventListener('click', function () {
    if (selectedId) deleteServer(selectedId);
  });

  $('btnTagsAction').addEventListener('click', function () {
    if (selectedId) SFTPMenu.openTagsEditor(selectedId);
  });

  function moveServerToGroup(id, groupId) {
    var s = ServerStore.get(id);
    if (!s) return;
    s.groupId = groupId;
    ServerStore.update(id, s);
    ServerStore.notifyChanged();
    render();
  }

  $('serverList').addEventListener('contextmenu', function (ev) {
    var li = ev.target.closest('.server-item');
    if (!li) return;
    ev.preventDefault();
    var id = li.dataset.id;
    select(id);
    var current = ServerStore.get(id);
    SFTPMenu.showServerContextMenu(ev.x, ev.y, {
      connect: function () { SFTPTabs.openServer(id); },
      edit: function () { SFTPMenu.openEditServer(id); },
      tags: function () { SFTPMenu.openTagsEditor(id); },
      remove: function () { deleteServer(id); },
      groups: scope.GroupStore ? scope.GroupStore.list() : [],
      groupId: current ? current.groupId : '',
      moveTo: function (gid) { moveServerToGroup(id, gid); }
    });
  });

  /* 左侧空白处右键：新建分组 */
  document.querySelector('.sidebar').addEventListener('contextmenu', function (ev) {
    if (ev.target.closest('.server-item, .sidebar-footer')) return;
    ev.preventDefault();
    SFTPMenu.showSidebarContextMenu(ev.x, ev.y, {
      newGroup: function () { SFTPMenu.openNewGroup(); }
    });
  });

  function refreshAll() { SFTPTabs.syncServers(); render(); }

  // 跨窗口刷新：自定义事件（主通道）、storage 事件、窗口重新获得焦点（兜底）
  window.addEventListener('sftp:servers-changed', refreshAll);
  window.addEventListener('storage', function (ev) {
    if (ev.key === 'sftp:servers:revision') refreshAll();
  });
  try {
    nw.Window.get().on('focus', refreshAll);
  } catch (e) { /* 非 NW.js 环境 */ }

  $('dataPath').textContent = '数据库：' + ServerStore.dataPath();
  render();
})(window);
