/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 标签页管理：双击服务器 → 新建 tab → 双栏（本地 / 远程）目录浏览 */
(function (scope) {
  'use strict';

  var fs = require('fs');
  var pathUtil = require('path');
  var os = require('os');
  var childProcess = require('child_process');

  var $ = function (id) { return document.getElementById(id); };
  var tabs = [];
  var activeId = 'home';
  var seq = 0;
  var tabStrip = $('tabStrip');
  var tabMenuBtn = $('tabMenuBtn');
  var tabDropdown = $('tabDropdown');
  var tabMenuCount = $('tabMenuCount');
  var tabMenuOpen = false;
  /* 本地栏 / 远程栏各自独立的隐藏文件开关，互不联动 */
  var showHidden = {
    local: scope.SFTPPrefs ? scope.SFTPPrefs.get('local') : false,
    remote: scope.SFTPPrefs ? scope.SFTPPrefs.get('remote') : false
  };

  function serverTitle(s) {
    var label = s.username + '@' + s.host;
    return s.name ? s.name + ' · ' + label : label;
  }

  /* 本地路径按平台解析（Windows 盘符/反斜杠、POSIX 斜杠）；
   * 远程 SFTP 路径恒为 POSIX，仍用 SftpClient.joinPath / parentPath。 */
  function localJoin(base, name) {
    return pathUtil.join(base || '', name);
  }
  function localParent(p) {
    if (!p) return '';
    var parent = pathUtil.dirname(p);
    if (parent === p) return p;
    // UNC 共享根目录 path.dirname 会留下末尾反斜杠，去掉以便与地址栏一致
    if (/[\\/]$/.test(parent) && !/^[A-Za-z]:[\\/]$/.test(parent)) {
      parent = parent.replace(/[\\/]+$/, '');
    }
    return parent;
  }

  /* 隐藏文件（. 开头）默认折叠；.. 行是代码生成的返回行，不属于真实条目，不受影响 */
  function isHiddenName(name) { return typeof name === 'string' && name.charAt(0) === '.'; }
  function visibleFiles(tab, side) {
    var arr = (side === 'local' ? tab.localFiles : tab.files) || [];
    if (showHidden[side]) return arr;
    return arr.filter(function (f) { return !isHiddenName(f.name); });
  }
  function emptyHint(tab, side) {
    var all = (side === 'local' ? tab.localFiles : tab.files) || [];
    if (!showHidden[side] && all.length) return '目录中没有可显示的文件（隐藏项已折叠）';
    return '目录为空';
  }
  function hiddenBtnState(btn, side) {
    if (!btn) return;
    var on = showHidden[side];
    var label = side === 'local' ? '本地' : '远程';
    btn.textContent = on ? '◉' : '◎';
    btn.title = on
      ? label + '隐藏文件已显示，点击隐藏 . 开头的文件'
      : '显示' + label + '隐藏文件（. 开头）';
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function current() {
    return tabs.filter(function (t) { return t.id === activeId; })[0];
  }

  function statusLabel(tab) {
    if (tab.status === 'connecting') return '连接中';
    if (tab.status === 'loading') return '读取中';
    if (tab.status === 'error') return '连接失败';
    if (tab.status === 'closed') return '已断开';
    return '已连接';
  }

  /* ---------- 右上角标签页下拉菜单 ----------
   * 标签过多或横向滚动隐藏时，仍可从固定下拉列表选择任意已打开的标签页。 */
  function updateTabMenuButton() {
    if (!tabMenuBtn) return;
    var n = tabs.length;
    if (tabMenuCount) {
      tabMenuCount.textContent = n > 99 ? '99+' : String(n);
      tabMenuCount.classList.toggle('show', n > 0);
    }
    var overflow = !!(tabStrip && tabStrip.scrollWidth > tabStrip.clientWidth + 1);
    tabMenuBtn.classList.toggle('overflow', overflow);
    tabMenuBtn.title = overflow
      ? '有标签页已折叠，点击下拉选择（共 ' + (n + 1) + ' 个标签）'
      : '全部标签页（共 ' + (n + 1) + ' 个）';
  }

  function renderTabMenu() {
    if (!tabDropdown) return;
    tabDropdown.innerHTML = '';
    tabDropdown.appendChild(el('div', 'tab-dropdown-head', '全部标签页（' + (tabs.length + 1) + '）'));
    var rows = [{ id: 'home', title: '服务器', sub: '服务器总览', status: 'home', closeable: false }]
      .concat(tabs.map(function (t) {
        return {
          id: t.id,
          title: t.title,
          sub: (t.status === 'connected' && t.cwd) ? t.cwd : statusLabel(t),
          status: t.status,
          closeable: true
        };
      }));
    rows.forEach(function (r) {
      var item = el('div', 'tab-menu-item' + (r.id === activeId ? ' active' : ''));
      item.dataset.tab = r.id;
      var main = el('div', 'tab-menu-main');
      main.appendChild(el('div', 'tab-menu-title', r.title));
      main.appendChild(el('div', 'tab-menu-sub', r.sub));
      item.appendChild(el('span', 'tab-dot ' + r.status));
      item.appendChild(main);
      if (r.closeable) {
        var close = el('button', 'tab-menu-close', '×');
        close.type = 'button';
        close.title = '关闭标签页';
        close.addEventListener('click', function (ev) {
          ev.stopPropagation();
          closeTab(r.id);
        });
        item.appendChild(close);
      }
      item.addEventListener('click', function () {
        activate(r.id);
        closeTabMenu();
      });
      tabDropdown.appendChild(item);
    });
    updateTabMenuButton();
  }

  function closeTabMenu() {
    if (!tabMenuOpen) return;
    tabMenuOpen = false;
    if (tabDropdown) tabDropdown.classList.add('hidden');
    if (tabMenuBtn) {
      tabMenuBtn.classList.remove('open');
      tabMenuBtn.setAttribute('aria-expanded', 'false');
    }
  }

  function toggleTabMenu() {
    if (tabMenuOpen) { closeTabMenu(); return; }
    tabMenuOpen = true;
    renderTabMenu();
    if (tabDropdown) tabDropdown.classList.remove('hidden');
    if (tabMenuBtn) {
      tabMenuBtn.classList.add('open');
      tabMenuBtn.setAttribute('aria-expanded', 'true');
    }
  }

  function scrollChipIntoView(id) {
    if (!tabStrip) return;
    var chip = tabStrip.querySelector('.tab[data-tab="' + id + '"]');
    if (chip) {
      var c = chip.getBoundingClientRect(), s = tabStrip.getBoundingClientRect();
      if (c.left < s.left) tabStrip.scrollLeft -= (s.left - c.left);
      else if (c.right > s.right) tabStrip.scrollLeft += (c.right - s.right);
    }
    updateTabMenuButton();
  }

  function updateStatus() {
    if (tabMenuOpen) renderTabMenu();
    updateTabMenuButton();
    var t = current();
    var node = $('statusText');
    if (!node) return;
    if (!t) {
      var n = ServerStore.list().length;
      node.textContent = n ? '共 ' + n + ' 台服务器' : '就绪 · 尚未添加服务器';
      return;
    }
    if (t.status === 'connecting') node.textContent = '正在连接 ' + t.title + '…';
    else if (t.status === 'loading') node.textContent = t.title + ' · 读取目录中…';
    else if (t.status === 'error') node.textContent = t.title + ' · 连接失败';
    else if (t.status === 'closed') node.textContent = t.title + ' · 已断开';
    else node.textContent = t.title + ' · ' + (t.cwd || t.home || '/') + ' · ' + visibleFiles(t, 'remote').length + ' 项';
  }

  function activate(id) {
    activeId = id;
    var chips = document.querySelectorAll('#tabbar .tab');
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('active', chips[i].dataset.tab === id);
    var panels = document.querySelectorAll('#tabPanels .tab-panel');
    for (var j = 0; j < panels.length; j++) panels[j].classList.toggle('active', panels[j].dataset.panel === id);
    scrollChipIntoView(id);
    updateStatus();
    // 传输队列跟随当前 tab：home 页不显示面板，连接页显示该 tab 自己的任务
    if (scope.SftpTransfers) {
      var t = current();
      scope.SftpTransfers.setActiveTab(id, t ? t.title : '');
    }
  }

  function setChipState(tab) {
    if (tab.chip) {
      var dot = tab.chip.querySelector('.tab-dot');
      if (dot) dot.className = 'tab-dot ' + tab.status;
      var label = tab.chip.querySelector('.tab-label');
      if (label && label.textContent !== tab.title) label.textContent = tab.title;
    }
    if (tabMenuOpen) renderTabMenu();
    updateTabMenuButton();
  }

  function stateNode(text, spinning) {
    var wrap = el('div', 'remote-state');
    if (spinning) wrap.appendChild(el('div', 'spinner'));
    wrap.appendChild(el('div', 'state-text', text));
    return wrap;
  }

  function errorCard(tab) {
    var wrap = el('div', 'remote-error');
    wrap.appendChild(el('div', 'err-title', tab.status === 'closed' ? '连接已断开' : '连接失败'));
    wrap.appendChild(el('div', 'err-msg', tab.error || '未知错误'));
    wrap.appendChild(el('div', 'err-hint', '连接身份：' + tab.title));
    var btn = el('button', 'btn btn-primary', '重新连接');
    btn.addEventListener('click', function () { startConnect(tab); });
    wrap.appendChild(btn);
    return wrap;
  }

  function localErrorCard(tab) {
    var wrap = el('div', 'remote-error');
    wrap.appendChild(el('div', 'err-title', '无法读取本地目录'));
    wrap.appendChild(el('div', 'err-msg', tab.localError || '未知错误'));
    var btn = el('button', 'btn btn-primary', '重试');
    btn.addEventListener('click', function () { navigateLocal(tab, tab.localCwd || localHome()); });
    wrap.appendChild(btn);
    return wrap;
  }

  function inlineError(tab) {
    var bar = el('div', 'inline-error');
    bar.appendChild(el('span', '', tab.error));
    var btn = el('button', 'link-btn', '重试');
    btn.addEventListener('click', function () { navigate(tab, tab.cwd || tab.home); });
    bar.appendChild(btn);
    return bar;
  }

  /* ---------- 目录切换失败弹框 ----------
   * 本地 / 远程任一路径不存在、无权限或不可读时，弹框列出「哪一侧 + 路径 + 原因」；
   * 两侧同时失败（例如点击收藏）在 120ms 内合并成一个弹框。
   * 失败侧的 cwd / 文件列表 / 地址栏由 navigate / navigateLocal 保持不变。 */
  var navErrorQueue = [];
  var navErrorTimer = null;
  var pathModal = null;

  function pathFailureReason(err, side) {
    var code = err && (err.code || err.level);
    var msg = (err && err.message) || String(err || '未知错误');
    if (side === 'local') {
      if (code === 'ENOENT') return '路径不存在';
      if (code === 'ENOTDIR') return '路径不是目录';
      if (code === 'EACCES' || code === 'EPERM') return '没有权限访问该目录';
      if (code === 'ELOOP') return '符号链接循环，无法访问';
      if (code === 'ENAMETOOLONG') return '路径过长，无法访问';
      return msg;
    }
    if (code === 2 || code === 'ENOENT' || /no such file|not found|ENOENT/i.test(msg)) return '路径不存在';
    if (code === 3 || code === 'EACCES' || code === 'EPERM' || /permission denied|access denied/i.test(msg)) return '没有权限访问该目录';
    if (code === 'ENOTDIR' || /not a directory/i.test(msg)) return '路径不是目录';
    if (code === 4 || code === 5 || code === 'FAILURE' || /failure/i.test(msg)) return '服务器拒绝访问该目录';
    return msg;
  }

  function closePathModal() {
    if (pathModal && pathModal.parentNode) pathModal.parentNode.removeChild(pathModal);
    pathModal = null;
  }

  function flushPathErrors() {
    navErrorTimer = null;
    var items = navErrorQueue;
    navErrorQueue = [];
    if (!items.length) return;
    var unique = [], seen = {};
    items.forEach(function (it) {
      var key = it.side + '|' + it.path + '|' + it.reason;
      if (!seen[key]) { seen[key] = true; unique.push(it); }
    });
    closePathModal();

    var modal = el('div', 'path-error-modal');
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    var card = el('div', 'path-error-card');

    var head = el('div', 'path-error-head');
    head.appendChild(el('div', 'path-error-title', unique.length > 1 ? '无法切换到以下目录' : '无法切换到该目录'));
    var closeX = el('button', 'path-error-x', '×');
    closeX.type = 'button';
    closeX.setAttribute('aria-label', '关闭');
    closeX.addEventListener('click', closePathModal);
    head.appendChild(closeX);
    card.appendChild(head);

    var body = el('div', 'path-error-body');
    unique.forEach(function (it) {
      var row = el('div', 'path-error-item');
      row.appendChild(el('span', 'path-error-side ' + (it.side === '本地' ? 'local' : 'remote'), it.side));
      var info = el('div', 'path-error-info');
      info.appendChild(el('div', 'path-error-reason', it.reason));
      var p = el('div', 'path-error-path', it.path || '（空路径）');
      p.title = it.path || '';
      info.appendChild(p);
      row.appendChild(info);
      body.appendChild(row);
    });
    card.appendChild(body);

    var foot = el('div', 'path-error-foot');
    var ok = el('button', 'btn btn-primary', '知道了');
    ok.type = 'button';
    ok.addEventListener('click', closePathModal);
    foot.appendChild(ok);
    card.appendChild(foot);

    modal.appendChild(card);
    modal.addEventListener('click', function (ev) { if (ev.target === modal) closePathModal(); });
    document.body.appendChild(modal);
    pathModal = modal;
    ok.focus();
  }

  function reportPathError(side, targetPath, reason) {
    navErrorQueue.push({ side: side, path: targetPath || '', reason: reason || '无法访问' });
    if (navErrorTimer) clearTimeout(navErrorTimer);
    navErrorTimer = setTimeout(flushPathErrors, 120);
  }

  document.addEventListener('keydown', function (ev) {
    if (pathModal && (ev.key === 'Escape' || ev.key === 'Enter')) {
      ev.preventDefault();
      closePathModal();
    }
  });

  /* ---------- 列头排序 ----------
   * 每侧（本地 / 远程）各自保存 { key, dir }；未点击过列头时沿用默认排序（目录优先 + 名称）。
   * 点击同列切换升/降序，点击新列时数字列默认降序（大文件、最新修改在前），文本列默认升序。 */
  var COLUMNS = [
    { key: 'name', label: '名称' },
    { key: 'size', label: '大小' },
    { key: 'mtime', label: '修改时间' },
    { key: 'owner', label: '用户', remoteOnly: true },
    { key: 'group', label: '用户组', remoteOnly: true },
    { key: 'mode', label: '权限' }
  ];
  /* Windows 本地文件系统没有真实 POSIX 权限位（fs.stat 的 mode 只是固定占位值），
   * 因此 Windows 本地栏不显示「权限」列；远程 SFTP 与 macOS / Linux 本地栏照常显示。
   * 「用户 / 用户组」仅远程 SFTP 栏显示，位于「权限」列左侧。 */
  function showModeColumn(side) {
    return side === 'remote' || process.platform !== 'win32';
  }
  function columnsFor(side) {
    return COLUMNS.filter(function (c) {
      if (c.remoteOnly && side !== 'remote') return false;
      if (c.key === 'mode' && !showModeColumn(side)) return false;
      return true;
    });
  }

  function nameCompare(a, b) {
    return a.name.localeCompare(b.name, 'zh-CN', { numeric: true, sensitivity: 'base' });
  }

  function compareFiles(a, b, key, dir) {
    var r;
    if (key === 'size') r = (Number(a.size) || 0) - (Number(b.size) || 0);
    else if (key === 'mtime') r = (Number(a.mtime) || 0) - (Number(b.mtime) || 0);
    else if (key === 'mode') r = String(a.mode || '').localeCompare(String(b.mode || ''));
    else if (key === 'owner') r = String(a.owner || '').localeCompare(String(b.owner || ''));
    else if (key === 'group') r = String(a.group || '').localeCompare(String(b.group || ''));
    else r = nameCompare(a, b);
    // 值相同时始终以名称升序作为稳定的次级排序，不随主排序方向反转
    if (r === 0) return nameCompare(a, b);
    return dir === 'desc' ? -r : r;
  }

  function sortFiles(files) {
    return files.sort(function (a, b) {
      if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
      return nameCompare(a, b);
    });
  }

  function sortedFiles(files, tab, side) {
    var arr = (files || []).slice();
    var st = tab.sort && tab.sort[side];
    if (!st) return sortFiles(arr);
    arr.sort(function (a, b) { return compareFiles(a, b, st.key, st.dir); });
    return arr;
  }

  function toggleSort(tab, side, key) {
    if (!tab.sort) tab.sort = {};
    var st = tab.sort[side];
    tab.sort[side] = (st && st.key === key)
      ? { key: key, dir: st.dir === 'asc' ? 'desc' : 'asc' }
      : { key: key, dir: (key === 'size' || key === 'mtime') ? 'desc' : 'asc' };
    if (side === 'local') renderLocal(tab);
    else renderRemote(tab);
  }

  /* ---------- 列宽：可拖动调整，按侧持久化 ---------- */
  var COL_DEFAULTS = { size: 68, mtime: 112, owner: 48, group: 48, mode: 96 };
  var COL_MINS = { name: 90, size: 46, mtime: 72, owner: 32, group: 32, mode: 68 };
  var COL_WIDTH_KEY = 'sftp-dektop:col-widths-';
  var savedWidths = { local: {}, remote: {} };
  try {
    ['local', 'remote'].forEach(function (side) {
      var raw = localStorage.getItem(COL_WIDTH_KEY + side);
      var obj = raw ? JSON.parse(raw) : null;
      if (obj && typeof obj === 'object') savedWidths[side] = obj;
    });
  } catch (e) { /* 忽略存储不可用 */ }

  function persistWidths(side, widths, cols) {
    var obj = {};
    cols.forEach(function (c) {
      if (c.key !== 'name' && widths[c.key] != null) obj[c.key] = Math.round(widths[c.key]);
    });
    savedWidths[side] = obj;
    try { localStorage.setItem(COL_WIDTH_KEY + side, JSON.stringify(obj)); } catch (e) { /* 忽略 */ }
  }

  function computeWidths(side, cols, available) {
    var fixed = cols.filter(function (c) { return c.key !== 'name'; });
    var w = {};
    var sum = 0;
    fixed.forEach(function (c) {
      var min = COL_MINS[c.key] || 40;
      w[c.key] = Math.max(min, Number(savedWidths[side][c.key]) || COL_DEFAULTS[c.key] || 80);
      sum += w[c.key];
    });
    var nameMin = COL_MINS.name;
    if (sum + nameMin > available) {
      /* 空间不足：按比例压缩非名称列（不低于各自最小宽度）；仍不足则允许横向滚动 */
      var target = Math.max(0, available - nameMin);
      var minSum = fixed.reduce(function (acc, c) { return acc + (COL_MINS[c.key] || 40); }, 0);
      if (target >= minSum && sum > 0) {
        var scale = target / sum;
        sum = 0;
        fixed.forEach(function (c) {
          w[c.key] = Math.max(COL_MINS[c.key] || 40, Math.floor(w[c.key] * scale));
          sum += w[c.key];
        });
        /* 下限钳制可能让合计略超目标，从尚有余量的列逐像素扣回 */
        var excess = sum - target;
        var candidates = fixed.filter(function (c) {
          return w[c.key] > (COL_MINS[c.key] || 40);
        }).sort(function (a, b) {
          return (w[b.key] - (COL_MINS[b.key] || 40)) - (w[a.key] - (COL_MINS[a.key] || 40));
        });
        for (var i = 0; excess > 0 && candidates.length; i++) {
          var c = candidates[i % candidates.length];
          if (w[c.key] <= (COL_MINS[c.key] || 40)) break;
          w[c.key]--;
          sum--;
          excess--;
        }
      }
    }
    w.name = Math.max(nameMin, available - sum);
    return w;
  }

  function applyColumnWidths(table, side, cols) {
    if (!table || !table.parentElement) return;
    var style = window.getComputedStyle(table.parentElement);
    var padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    var available = Math.max(200, table.parentElement.clientWidth - padX);
    var widths = computeWidths(side, cols, available);
    var total = cols.reduce(function (acc, c) { return acc + (widths[c.key] || 0); }, 0);
    table.style.width = Math.max(available, total) + 'px';
    var ths = table.querySelectorAll('thead th');
    for (var i = 0; i < ths.length && i < cols.length; i++) {
      ths[i].style.width = widths[cols[i].key] + 'px';
    }
    table.__colWidths = widths;
    table.__colAvailable = available;
  }

  function bindColumnResize(table, side, cols) {
    var handles = table.querySelectorAll('.col-resizer');
    for (var i = 0; i < handles.length; i++) {
      handles[i].addEventListener('mousedown', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var th = this.parentElement;
        var nextTh = th.nextElementSibling;
        if (!nextTh || th.cellIndex < 0) return;
        var idx = th.cellIndex;
        var keyA = cols[idx].key;
        var keyB = cols[idx + 1].key;
        var startX = ev.clientX;
        var wA = th.getBoundingClientRect().width;
        var wB = nextTh.getBoundingClientRect().width;
        var minA = COL_MINS[keyA] || 40;
        var minB = COL_MINS[keyB] || 40;
        var moved = false;
        var onMove = function (e) {
          var delta = e.clientX - startX;
          if (Math.abs(delta) > 1) moved = true;
          var newA = Math.max(minA, Math.min(wA + wB - minB, wA + delta));
          var newB = wA + wB - newA;
          th.style.width = newA + 'px';
          nextTh.style.width = newB + 'px';
          if (table.__colWidths) {
            table.__colWidths[keyA] = newA;
            table.__colWidths[keyB] = newB;
          }
        };
        var onUp = function () {
          document.removeEventListener('mousemove', onMove);
          document.removeEventListener('mouseup', onUp);
          document.body.classList.remove('col-resizing');
          if (moved) {
            /* 抑制拖动结束时误触列头排序 */
            table.__colDragEnd = Date.now();
            if (table.__colWidths) persistWidths(side, table.__colWidths, cols);
          }
        };
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
        document.body.classList.add('col-resizing');
      });
      handles[i].addEventListener('click', function (ev) { ev.stopPropagation(); });
    }
  }

  /* 两侧共用的文件表格；side 决定双击目录时的导航目标 */
  function fileTable(tab, side) {
    var files = sortedFiles(visibleFiles(tab, side), tab, side);
    var cols = columnsFor(side);
    var table = el('table', 'file-table');
    table.dataset.side = side;
    table.__cols = cols;
    var thead = el('thead');
    var headRow = el('tr');
    var sortState = (tab.sort && tab.sort[side]) || null;
    cols.forEach(function (col, idx) {
      var th = el('th', 'sortable');
      th.dataset.col = col.key;
      th.dataset.sort = col.key;
      th.appendChild(el('span', 'th-label', col.label));
      th.appendChild(el('span', 'sort-arrow'));
      if (sortState && sortState.key === col.key) {
        var desc = sortState.dir === 'desc';
        th.classList.add('sorted', desc ? 'desc' : 'asc');
        th.setAttribute('aria-sort', desc ? 'descending' : 'ascending');
        th.title = '按' + col.label + (desc ? '降序' : '升序') + '排列，点击切换为' + (desc ? '升序' : '降序');
      } else {
        th.title = '点击按' + col.label + '排序';
      }
      th.addEventListener('click', function () {
        if (table.__colDragEnd && Date.now() - table.__colDragEnd < 200) return;
        toggleSort(tab, side, col.key);
      });
      if (idx < cols.length - 1) {
        var handle = el('div', 'col-resizer');
        handle.title = '拖动调整「' + col.label + '」列宽';
        th.appendChild(handle);
      }
      headRow.appendChild(th);
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    function makeCells(tr, f, isParent) {
      cols.forEach(function (col) {
        var cls = (col.key === 'mode' || col.key === 'owner' || col.key === 'group')
          ? 'file-' + col.key : '';
        var td = el('td', cls);
        td.dataset.col = col.key;
        if (col.key === 'name') {
          td.classList.add('file-name');
          if (isParent) {
            td.appendChild(el('span', 'file-icon', '↩'));
            td.appendChild(el('span', '', '..'));
          } else {
            /* 系统图标：macOS 按扩展名/UTI 取 Finder 图标；取不到时浏览器显示 alt 文字图标降级 */
            var icon = el('img', 'file-icon');
            icon.setAttribute('data-icon-key', scope.FileIcons ? scope.FileIcons.keyFor(f) : 'file:');
            icon.setAttribute('alt', f.isDir ? '📁' : '📄');
            td.appendChild(icon);
            td.appendChild(el('span', '', f.name));
          }
        } else if (isParent) {
          if (col.key === 'size') td.textContent = '—';
        } else if (col.key === 'size') {
          td.textContent = f.isDir ? '—' : SftpClient.formatSize(f.size);
        } else if (col.key === 'mtime') {
          td.textContent = SftpClient.formatTime(f.mtime);
        } else if (col.key === 'owner') {
          td.textContent = f.owner || '—';
        } else if (col.key === 'group') {
          td.textContent = f.group || '—';
        } else if (col.key === 'mode') {
          td.textContent = f.mode || '';
        }
        tr.appendChild(td);
      });
    }

    var tbody = el('tbody');
    /* 顶部固定「..」行：双击等价于 cd ..，导航函数会同步刷新地址栏 */
    var cwd = side === 'local' ? tab.localCwd : tab.cwd;
    var atRoot = !cwd || (side === 'local' ? localParent(cwd) : SftpClient.parentPath(cwd)) === cwd;
    var parentTr = el('tr', 'parent-row' + (atRoot ? ' disabled' : ''));
    parentTr.dataset.parent = '1';
    parentTr.title = atRoot ? '已在根目录' : '双击返回上级目录';
    makeCells(parentTr, null, true);
    if (!atRoot) {
      parentTr.addEventListener('dblclick', function () {
        if (side === 'local') navigateLocal(tab, localParent(tab.localCwd));
        else navigate(tab, SftpClient.parentPath(tab.cwd));
      });
    }
    tbody.appendChild(parentTr);

    files.forEach(function (f) {
      var tr = el('tr');
      tr.dataset.name = f.name;
      tr.dataset.isdir = f.isDir ? '1' : '0';
      var selected = side === 'remote' ? tab.selectedRemote : tab.selectedLocal;
      if (selected === f.name) tr.classList.add('selected');
      makeCells(tr, f, false);
      tr.draggable = true;
      tr.addEventListener('dragstart', function (ev) { onDragStart(ev, tab, side, f); });
      if (f.isDir) {
        tr.title = '双击进入目录 · 可拖到另一侧';
        tr.addEventListener('dblclick', function () {
          var next = side === 'local'
            ? localJoin(tab.localCwd, f.name)
            : SftpClient.joinPath(tab.cwd, f.name);
          if (side === 'local') navigateLocal(tab, next);
          else navigate(tab, next);
        });
      } else {
        tr.title = '可拖到另一侧上传 / 下载';
      }
      tr.addEventListener('click', function () { selectRow(tab, side, f.name); });
      tbody.appendChild(tr);
    });
    table.appendChild(tbody);
    bindColumnResize(table, side, cols);
    if (scope.FileIcons) scope.FileIcons.decorate(table);
    return table;
  }

  function renderRemote(tab) {
    var d = tab.dom && tab.dom.remote;
    if (!d) return;
    if (document.activeElement !== d.pathValue) d.pathValue.value = tab.cwd || tab.home || '—';
    d.status.textContent = statusLabel(tab);
    d.status.className = 'conn-status ' + tab.status;
    d.up.disabled = !tab.session || !tab.cwd || tab.cwd === '/';
    d.refresh.disabled = tab.status === 'connecting' || tab.status === 'loading';
    d.body.innerHTML = '';

    if (tab.status === 'connecting') return d.body.appendChild(stateNode('正在连接 ' + tab.title + '…', true));
    if (tab.status === 'loading') return d.body.appendChild(stateNode('正在读取目录…', true));
    if (tab.status === 'error' || tab.status === 'closed') return d.body.appendChild(errorCard(tab));
    if (tab.error) d.body.appendChild(inlineError(tab));
    var remoteTable = fileTable(tab, 'remote');
    d.body.appendChild(remoteTable);
    applyColumnWidths(remoteTable, 'remote', columnsFor('remote'));
    if (!visibleFiles(tab, 'remote').length && !tab.error) d.body.appendChild(el('div', 'empty-hint', emptyHint(tab, 'remote')));
  }

  function renderLocal(tab) {
    var d = tab.dom && tab.dom.local;
    if (!d) return;
    if (document.activeElement !== d.pathValue) d.pathValue.value = tab.localCwd || '—';
    d.status.textContent = tab.localStatus === 'error' ? '读取失败'
      : tab.localStatus === 'loading' ? '读取中'
        : visibleFiles(tab, 'local').length + ' 项';
    d.status.className = 'conn-status ' + (tab.localStatus === 'error' ? 'error' : 'connected');
    d.up.disabled = !tab.localCwd || tab.localCwd === '/';
    d.body.innerHTML = '';

    if (tab.localStatus === 'loading') return d.body.appendChild(stateNode('正在读取本地目录…', true));
    if (tab.localStatus === 'error') return d.body.appendChild(localErrorCard(tab));
    var localTable = fileTable(tab, 'local');
    d.body.appendChild(localTable);
    applyColumnWidths(localTable, 'local', columnsFor('local'));
    if (!visibleFiles(tab, 'local').length) d.body.appendChild(el('div', 'empty-hint', emptyHint(tab, 'local')));
  }

  function renderPanel(tab) {
    renderLocal(tab);
    renderRemote(tab);
  }

  /* ---------- 跨栏拖拽：本地 → 远程上传，远程 → 本地下载 ----------
   * 复用 startUpload / runDownload（与右键菜单同一套传输层、覆盖确认、进度队列、完成后刷新）。
   * 拖到某个目录行上则放入该目录，否则放入地址栏当前目录。 */
  var dragState = null;

  function clearDropMarks() {
    var marks = [
      ['.pane.drop-target', 'drop-target', false],
      ['.pane .drop-hint', 'hidden', true],
      ['.pane tr.drop-into', 'drop-into', false]
    ];
    marks.forEach(function (m) {
      var nodes = document.querySelectorAll(m[0]);
      for (var i = 0; i < nodes.length; i++) {
        if (m[2]) nodes[i].classList.add(m[1]);
        else nodes[i].classList.remove(m[1]);
      }
    });
  }

  function onDragStart(ev, tab, side, item) {
    if (tab.busy || !tab.session || !tab.session.sftp) { ev.preventDefault(); return; }
    dragState = { tabId: tab.id, side: side, item: item };
    try {
      ev.dataTransfer.effectAllowed = 'copy';
      ev.dataTransfer.setData('application/x-sftp-file',
        JSON.stringify({ tabId: tab.id, side: side, name: item.name }));
      ev.dataTransfer.setData('text/plain', item.name);
    } catch (e) { /* 某些环境不支持自定义 MIME，dragState 仍生效 */ }
  }

  function canDrop(tab, side) {
    return !!(dragState && dragState.side !== side && dragState.tabId === tab.id &&
      !tab.busy && tab.session && tab.session.sftp);
  }

  function dropRow(ev, tab, side) {
    var tr = ev.target && ev.target.closest ? ev.target.closest('tr[data-name]') : null;
    if (!tr) return null;
    var list = side === 'local' ? tab.localFiles : tab.files;
    var hit = list.filter(function (f) { return f.name === tr.dataset.name; })[0];
    return hit && hit.isDir ? hit : null;
  }

  function dropDir(tab, side, ev) {
    var cwd = side === 'local' ? (tab.localCwd || localHome()) : (tab.cwd || tab.home);
    var hit = dropRow(ev, tab, side);
    return hit ? (side === 'local' ? localJoin(cwd, hit.name) : SftpClient.joinPath(cwd, hit.name)) : cwd;
  }

  function handleDrop(ev, tab, side) {
    var d = dragState;
    dragState = null;
    clearDropMarks();
    if (!d || d.side === side || d.tabId !== tab.id || tab.busy) return;
    if (!tab.session || !tab.session.sftp) return;
    var dir = dropDir(tab, side, ev);
    var item = d.item;
    if (d.side === 'local' && side === 'remote') {
      startUpload(tab, {
        name: item.name, isDir: item.isDir,
        localPath: pathUtil.join(tab.localCwd || localHome(), item.name)
      }, dir);
    } else if (d.side === 'remote' && side === 'local') {
      runDownload(tab, item, dir, true);
    }
  }

  function bindDropTarget(tab, side, pane, hint) {
    pane.addEventListener('dragover', function (ev) {
      if (!canDrop(tab, side)) return;
      ev.preventDefault(); // 允许 drop
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
      pane.classList.add('drop-target');
      var dir = dropDir(tab, side, ev);
      hint.textContent = '松开以' + (side === 'remote' ? '上传' : '下载') + '到 ' + dir;
      hint.classList.remove('hidden');
      var old = pane.querySelectorAll('tr.drop-into');
      for (var i = 0; i < old.length; i++) old[i].classList.remove('drop-into');
      var tr = ev.target && ev.target.closest ? ev.target.closest('tr[data-name]') : null;
      var hit = dropRow(ev, tab, side);
      if (tr && hit) tr.classList.add('drop-into');
    });
    pane.addEventListener('dragleave', function (ev) {
      if (pane.contains && pane.contains(ev.relatedTarget)) return;
      pane.classList.remove('drop-target');
      hint.classList.add('hidden');
    });
    pane.addEventListener('drop', function (ev) {
      if (!canDrop(tab, side)) return;
      ev.preventDefault();
      handleDrop(ev, tab, side);
    });
  }

  function isDirStat(st) {
    if (!st) return false;
    if (typeof st.isDirectory === 'function') return st.isDirectory();
    if (typeof st.isDirectory === 'boolean') return st.isDirectory;
    if (typeof st.mode === 'number') return (st.mode & 0o170000) === 0o040000;
    return false;
  }

  /* ---------- 地址栏手动输入 ----------
   * 回车 / 失焦提交：先校验「只能是目录」和「目录必须存在」，通过后才刷新对应一侧；
   * 失败时保留当前目录与文件列表，地址栏回退到当前路径，并给出红色提示与详情弹框。 */
  function bindPathInput(tab, side, input, pathError) {
    var isLocal = side === 'local';
    var submitting = false;

    function currentPath() {
      return isLocal ? (tab.localCwd || localHome()) : (tab.cwd || tab.home || '/');
    }
    function showError(msg) {
      pathError.textContent = msg;
      pathError.classList.remove('hidden');
      input.classList.add('invalid');
      // 不允许跳转到失败路径：地址栏回到当前真实目录，错误详情由提示与弹框展示
      input.value = currentPath();
    }
    function clearError() {
      pathError.textContent = '';
      pathError.classList.add('hidden');
      input.classList.remove('invalid');
    }
    function revert() { input.value = currentPath(); clearError(); }

    function normalize(raw) {
      var p = (raw || '').trim();
      if (!p) return '';
      if (isLocal) {
        if (p === '~') p = localHome();
        else if (p.indexOf('~/') === 0) p = pathUtil.join(localHome(), p.slice(2));
        p = pathUtil.normalize(p);
      } else {
        if (p === '~') p = tab.home || '/';
        else if (p.indexOf('~/') === 0) p = SftpClient.joinPath(tab.home || '/', p.slice(2));
        if (p.length > 1) p = p.replace(/\/+$/, '');
      }
      return p;
    }

    function refreshed(p) {
      clearError();
      // blur 会同步派发 blur 事件，用 submitting 挡住重复的 commit
      submitting = true;
      if (document.activeElement === input) input.blur();
      submitting = false;
      if (isLocal) navigateLocal(tab, p);
      else navigate(tab, p);
    }

    function commit() {
      if (submitting) return;
      var p = normalize(input.value);
      if (!p || p === currentPath()) { revert(); return; }
      if (isLocal) {
        fs.stat(p, function (err, st) {
          if (tabs.indexOf(tab) === -1) return;
          if (err) {
            var reason = pathFailureReason(err, 'local');
            showError(reason + '：' + p);
            reportPathError('本地', p, reason);
            return;
          }
          if (!isDirStat(st)) {
            showError('不是目录：' + p);
            reportPathError('本地', p, '路径不是目录');
            return;
          }
          refreshed(p);
        });
      } else {
        if (!tab.session || !tab.session.sftp) {
          var offline = '尚未连接服务器，无法切换远程目录';
          showError(offline);
          reportPathError('远程', p, offline);
          return;
        }
        tab.session.sftp.stat(p, function (err, st) {
          if (tabs.indexOf(tab) === -1) return;
          if (err) {
            var reason = pathFailureReason(err, 'remote');
            showError(reason + '：' + p);
            reportPathError('远程', p, reason);
            return;
          }
          if (!isDirStat(st)) {
            showError('不是目录：' + p);
            reportPathError('远程', p, '路径不是目录');
            return;
          }
          refreshed(p);
        });
      }
    }

    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') { ev.preventDefault(); commit(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); revert(); input.blur(); }
      else clearError();
    });
    input.addEventListener('blur', function () { commit(); });
    input.addEventListener('focus', function () { input.select(); });
  }

  function buildPane(tab, side) {
    var isLocal = side === 'local';
    var pane = el('div', 'pane ' + (isLocal ? 'pane-local' : 'pane-remote'));
    var bar = el('div', 'pane-toolbar');

    var up = el('button', 'btn btn-icon', '↑');
    up.title = '返回上级目录';
    var refresh = el('button', 'btn btn-icon', '⟳');
    refresh.title = '刷新目录';
    var hiddenBtn = el('button', 'btn btn-icon btn-hidden');
    hiddenBtn.type = 'button';
    hiddenBtnState(hiddenBtn, side);
    hiddenBtn.addEventListener('click', function () {
      if (scope.SFTPPrefs) scope.SFTPPrefs.toggle(side);
    });
    var pathBox = el('div', 'path-box');
    pathBox.appendChild(el('span', 'path-label', isLocal ? '本地' : '远程'));
    var pathValue = el('input', 'path-value');
    pathValue.type = 'text';
    pathValue.spellcheck = false;
    pathValue.autocomplete = 'off';
    pathValue.title = '可手动输入目录路径，回车或失焦后生效';
    pathBox.appendChild(pathValue);

    var favGroup = el('div', 'fav-group');
    var favBtn = el('button', 'btn btn-icon fav-btn', '☆ 收藏');
    favBtn.type = 'button';
    favBtn.title = '收藏当前本地与远程目录';
    var favMenuBtn = el('button', 'btn btn-icon fav-menu-btn', '▾');
    favMenuBtn.type = 'button';
    favMenuBtn.title = '已收藏目录（使用量 + 收藏日期倒序）';
    favGroup.appendChild(favBtn);
    favGroup.appendChild(favMenuBtn);

    var status = el('span', 'conn-status', '');
    bar.appendChild(up);
    bar.appendChild(refresh);
    bar.appendChild(hiddenBtn);
    bar.appendChild(pathBox);
    bar.appendChild(favGroup);
    bar.appendChild(status);

    var pathError = el('div', 'path-error hidden');
    var body = el('div', 'pane-body');
    var transfer = el('div', 'transfer-bar hidden');
    var dropHint = el('div', 'drop-hint hidden');
    pane.appendChild(bar);
    pane.appendChild(pathError);
    pane.appendChild(transfer);
    pane.appendChild(body);
    pane.appendChild(dropHint);
    bindDropTarget(tab, side, pane, dropHint);
    bindPathInput(tab, side, pathValue, pathError);

    up.addEventListener('click', function () {
      if (isLocal) {
        if (tab.localCwd) navigateLocal(tab, localParent(tab.localCwd));
      } else if (tab.session && tab.cwd) {
        navigate(tab, SftpClient.parentPath(tab.cwd));
      }
    });
    refresh.addEventListener('click', function () {
      if (isLocal) navigateLocal(tab, tab.localCwd || localHome());
      else if (tab.session) navigate(tab, tab.cwd || tab.home);
      else if (tab.status === 'error' || tab.status === 'closed') startConnect(tab);
    });

    favBtn.addEventListener('click', function () {
      if (!scope.SFTPMenu || !scope.SFTPMenu.openNewFavorite) return;
      scope.SFTPMenu.openNewFavorite(
        tab.serverId,
        tab.localCwd || localHome(),
        tab.cwd || tab.home || ''
      );
    });
    favMenuBtn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      if (!scope.SFTPMenu || !scope.SFTPMenu.showFavoritesMenu) return;
      var list = scope.FavoritesStore ? scope.FavoritesStore.list(tab.serverId) : [];
      scope.SFTPMenu.showFavoritesMenu(ev.x, ev.y, list, function (fav) {
        applyFavorite(tab, fav);
      });
    });

    if (!isLocal) {
      body.addEventListener('contextmenu', function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('tr.parent-row')) {
          ev.preventDefault();
          return;
        }
        var tr = ev.target && ev.target.closest ? ev.target.closest('tr[data-name]') : null;
        if (!tr) return;
        ev.preventDefault();
        var name = tr.dataset.name;
        var item = tab.files.filter(function (f) { return f.name === name; })[0];
        if (!item) return;
        selectRow(tab, 'remote', name);
        if (!scope.SFTPMenu || !scope.SFTPMenu.showFileContextMenu) return;
        scope.SFTPMenu.showFileContextMenu(ev.x, ev.y, {
          name: name,
          busy: !!tab.busy,
          download: function () { startDownload(tab, item); },
          remove: function () { startRemove(tab, item); }
        });
      });
    } else {
      body.addEventListener('contextmenu', function (ev) {
        if (ev.target && ev.target.closest && ev.target.closest('tr.parent-row')) {
          ev.preventDefault();
          return;
        }
        var tr = ev.target && ev.target.closest ? ev.target.closest('tr[data-name]') : null;
        if (!tr) return;
        ev.preventDefault();
        var name = tr.dataset.name;
        var item = tab.localFiles.filter(function (f) { return f.name === name; })[0];
        if (!item) return;
        selectRow(tab, 'local', name);
        if (!scope.SFTPMenu || !scope.SFTPMenu.showLocalContextMenu) return;
        var localPath = pathUtil.join(tab.localCwd || localHome(), name);
        scope.SFTPMenu.showLocalContextMenu(ev.x, ev.y, {
          name: name,
          busy: !!tab.busy,
          upload: function () {
            startUpload(tab, { name: name, isDir: item.isDir, localPath: localPath });
          },
          uploadFolder: function () { startUploadFolder(tab); },
          showInFinder: function () { showInFinder(localPath); },
          remove: function () { startLocalTrash(tab, item); }
        });
      });
    }

    return { pane: pane, up: up, refresh: refresh, hiddenBtn: hiddenBtn, pathValue: pathValue, pathError: pathError,
      favBtn: favBtn, favMenuBtn: favMenuBtn, status: status, body: body, transfer: transfer };
  }

  function buildPanel(tab) {
    var view = el('div', 'remote-view');
    var panes = el('div', 'panes');
    var local = buildPane(tab, 'local');
    var splitter = el('div', 'splitter');
    splitter.title = '拖动调整左右宽度';
    var remote = buildPane(tab, 'remote');

    panes.appendChild(local.pane);
    panes.appendChild(splitter);
    panes.appendChild(remote.pane);
    view.appendChild(panes);

    local.pane.style.flexBasis = (tab.splitRatio * 100) + '%';

    /* 拖动分隔条：按 panes 宽度换算百分比，限制在 20%–80% */
    splitter.addEventListener('mousedown', function (ev) {
      ev.preventDefault();
      var rect = panes.getBoundingClientRect();
      if (!rect.width) return;
      var onMove = function (e) {
        var ratio = Math.max(0.2, Math.min(0.8, (e.clientX - rect.left) / rect.width));
        tab.splitRatio = ratio;
        local.pane.style.flexBasis = (ratio * 100) + '%';
      };
      var onUp = function () {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        document.body.classList.remove('resizing');
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      document.body.classList.add('resizing');
    });

    /* 窗格宽度变化（窗口缩放 / 拖动中间分隔条）时重新计算列宽，保留用户自定义比例 */
    if (typeof ResizeObserver !== 'undefined') {
      var ro = new ResizeObserver(function () {
        [[local, 'local'], [remote, 'remote']].forEach(function (pair) {
          var table = pair[0].body.querySelector('.file-table');
          if (table && table.__cols) applyColumnWidths(table, pair[1], table.__cols);
        });
      });
      ro.observe(local.pane);
      ro.observe(remote.pane);
      tab.resizeObserver = ro;
    }

    tab.dom = { local: local, remote: remote, panes: panes, splitter: splitter };
    return view;
  }

  function createTabDom(tab) {
    var chip = el('div', 'tab');
    chip.dataset.tab = tab.id;
    var dot = el('span', 'tab-dot ' + tab.status);
    var label = el('span', 'tab-label', tab.title);
    var close = el('button', 'tab-close', '×');
    close.title = '关闭标签页';
    close.addEventListener('click', function (ev) { ev.stopPropagation(); closeTab(tab.id); });
    chip.appendChild(dot);
    chip.appendChild(label);
    chip.appendChild(close);
    chip.addEventListener('click', function () { activate(tab.id); });
    tabStrip.appendChild(chip);
    updateTabMenuButton();

    var panel = el('section', 'tab-panel');
    panel.dataset.panel = tab.id;
    panel.appendChild(buildPanel(tab));
    $('tabPanels').appendChild(panel);

    tab.chip = chip;
    tab.panel = panel;
  }

  /* ---------- 远程目录 ---------- */
  function navigate(tab, path) {
    if (!tab.session || !tab.session.sftp) return;
    tab.status = 'loading';
    tab.error = '';
    renderRemote(tab);
    updateStatus();
    SftpClient.listDir(tab.session, path, function (err, files) {
      if (tabs.indexOf(tab) === -1) return; // tab 已关闭
      if (err) {
        var reason = pathFailureReason(err, 'remote');
        tab.status = 'connected';
        tab.error = '无法读取远程目录：' + reason;
        renderRemote(tab);
        updateStatus();
        reportPathError('远程', path, reason);
        return;
      }
      tab.cwd = path;
      tab.files = files;
      tab.status = 'connected';
      tab.error = '';
      renderRemote(tab);
      updateStatus();
    });
  }

  /* 点击收藏项：同时刷新本地与远程路径及文件列表，并把该项使用量 +1 */
  function applyFavorite(tab, fav) {
    if (!tab || !fav) return;
    navigateLocal(tab, fav.localPath);
    if (tab.session && tab.session.sftp) {
      navigate(tab, fav.remotePath);
    } else {
      tab.pendingFavoritePath = fav.remotePath;
      if (tab.status === 'error' || tab.status === 'closed') startConnect(tab);
    }
    if (scope.FavoritesStore) scope.FavoritesStore.incrementUse(fav.id);
  }

  /* ---------- 本地目录 ---------- */
  function localHome() {
    try { return os.homedir(); } catch (e) { return '/'; }
  }

  function formatMode(mode, isDir) {
    var bits = [0o400, 0o200, 0o100, 0o040, 0o020, 0o010, 0o004, 0o002, 0o001];
    var chars = 'rwxrwxrwx';
    var out = isDir ? 'd' : '-';
    for (var i = 0; i < 9; i++) out += (mode & bits[i]) ? chars[i] : '-';
    return out;
  }

  function readLocalDir(dir, cb) {
    fs.readdir(dir, { withFileTypes: true }, function (err, entries) {
      if (err) return cb(err);
      if (!entries.length) return cb(null, []);
      var files = [];
      var pending = entries.length;
      entries.forEach(function (ent) {
        fs.stat(pathUtil.join(dir, ent.name), function (e, st) {
          if (!e && st) {
            var isDir = st.isDirectory();
            files.push({
              name: ent.name,
              isDir: isDir,
              size: isDir ? 0 : st.size,
              mtime: Math.floor(st.mtimeMs / 1000),
              mode: formatMode(st.mode, isDir)
            });
          }
          if (--pending === 0) cb(null, sortFiles(files));
        });
      });
    });
  }

  function navigateLocal(tab, dir) {
    tab.localStatus = 'loading';
    tab.localError = '';
    renderLocal(tab);
    readLocalDir(dir, function (err, files) {
      if (tabs.indexOf(tab) === -1) return;
      if (err) {
        // macOS 家目录可能受 TCC 保护：无权限时自动降级到临时目录
        if (/EPERM|EACCES/.test(err.code || '') && dir === localHome()) {
          tab.localCwd = os.tmpdir();
          return navigateLocal(tab, tab.localCwd);
        }
        var reason = pathFailureReason(err, 'local');
        tab.localStatus = 'error';
        tab.localError = reason + '：' + dir + (err.code ? '（' + err.code + '）' : '');
        renderLocal(tab);
        reportPathError('本地', dir, reason);
        return;
      }
      tab.localCwd = dir;
      tab.localFiles = files;
      tab.localStatus = 'ready';
      renderLocal(tab);
    });
  }

  /* ---------- 两侧文件选中 / 远程下载与删除 / 本地上传 ---------- */
  function selectRow(tab, side, name) {
    if (side === 'remote') tab.selectedRemote = name;
    else tab.selectedLocal = name;
    var d = tab.dom && tab.dom[side];
    if (!d) return;
    var rows = d.body.querySelectorAll('.file-table tbody tr');
    for (var i = 0; i < rows.length; i++) {
      rows[i].classList.toggle('selected', rows[i].dataset.name === name);
    }
  }

  function showTransfer(tab, text, kind) {
    var n = tab.dom && tab.dom.remote && tab.dom.remote.transfer;
    if (!n) return;
    n.textContent = text;
    n.className = 'transfer-bar ' + (kind || 'busy');
  }

  function showTransferDone(tab, text) {
    showTransfer(tab, text, 'done');
    setTimeout(function () {
      var n = tab.dom && tab.dom.remote && tab.dom.remote.transfer;
      if (n && n.classList.contains('done')) n.classList.add('hidden');
    }, 5000);
  }

  function showTransferError(tab, text) { showTransfer(tab, text, 'error'); }

  /* 底部传输队列（每个 tab 独立一份）；模块缺失时静默降级为顶部小提示 */
  function taskBegin(tab, opts) {
    if (!scope.SftpTransfers) return null;
    opts.tabId = tab.id;
    return scope.SftpTransfers.begin(opts);
  }
  function taskProgress(id, text, info) {
    if (id && scope.SftpTransfers) scope.SftpTransfers.progress(id, text, info);
  }
  function taskFinish(id, ok, text) {
    if (id && scope.SftpTransfers) scope.SftpTransfers.finish(id, ok, text);
  }
  function taskAttachCancel(id, fn) {
    if (id && fn && scope.SftpTransfers && scope.SftpTransfers.attachCancel) {
      scope.SftpTransfers.attachCancel(id, fn);
    }
  }
  function taskCancelled(id, text) {
    if (id && scope.SftpTransfers && scope.SftpTransfers.cancelled) {
      scope.SftpTransfers.cancelled(id, text);
    } else taskFinish(id, false, text);
  }
  function isCancelError(err) {
    return scope.SftpTransfer && scope.SftpTransfer.isCancelled
      ? scope.SftpTransfer.isCancelled(err)
      : !!err && (err.code === 'ECANCELLED' || err.message === '已取消');
  }

  /* NW.js 原生文件对话框：文件用「存储为」，目录用「选择目录」 */
  function openFileDialog(attrs, cb) {
    var input = document.createElement('input');
    input.type = 'file';
    input.style.cssText = 'position:absolute;left:-9999px;width:1px;height:1px;opacity:0;';
    Object.keys(attrs).forEach(function (k) { input.setAttribute(k, attrs[k]); });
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
      if (value) cb(value);
    });
    input.addEventListener('cancel', cleanup);
    try { input.click(); } catch (e) { cleanup(); }
  }

  /* macOS 的「存储为」会吞掉前导点（.bashrc → bashrc）；隐藏文件改用目录选择，由应用层保留原名 */
  function pickSaveTarget(item, defaultDir, cb) {
    var attrs = defaultDir ? { nwworkingdir: defaultDir } : {};
    var hiddenFile = !item.isDir && /^\./.test(item.name);
    if (item.isDir || hiddenFile) {
      attrs.nwdirectory = '';
      if (hiddenFile) attrs.nwdirectorydesc = '选择「' + item.name + '」的保存位置';
    } else {
      attrs.nwsaveas = item.name;
    }
    openFileDialog(attrs, function (target) { cb(target, item.isDir || hiddenFile); });
  }

  /* 用户未在「存储为」里改名却被系统剥掉前导点/扩展名时，恢复原始文件名；主动改名则尊重用户输入 */
  function restoreDefaultName(target, name) {
    var bare = pathUtil.basename(target);
    if (bare === name) return target;
    var stripped = name.replace(/^\./, '');
    var noExt = name.replace(/\.[^.]+$/, '');
    if (bare === stripped || (noExt !== name && bare === noExt)) {
      return pathUtil.join(pathUtil.dirname(target), name);
    }
    return target;
  }

  function pickLocalFolder(defaultDir, cb) {
    var attrs = { nwdirectory: '' };
    if (defaultDir) attrs.nwworkingdir = defaultDir;
    openFileDialog(attrs, cb);
  }

  /* 右键菜单入口：先弹保存位置，再交给共用的下载执行体 */
  function startDownload(tab, item) {
    if (tab.busy || !tab.session || !tab.session.sftp) return;
    pickSaveTarget(item, tab.localCwd, function (target, isDirTarget) {
      runDownload(tab, item, target, isDirTarget);
    });
  }

  /* 下载执行体：右键菜单（弹保存位置）与拖拽（落到目标目录）共用。
   * target 为目录时 isDirTarget=true，文件名由应用层保留（兼容 .bashrc 等隐藏文件）。 */
  function runDownload(tab, item, target, isDirTarget) {
    if (tab.busy || !tab.session || !tab.session.sftp || !target) return;
    var sftp = tab.session.sftp;
    var remotePath = SftpClient.joinPath(tab.cwd || tab.home, item.name);
    var fileTarget = isDirTarget ? pathUtil.join(target, item.name) : restoreDefaultName(target, item.name);
    var dest = item.isDir ? pathUtil.join(target, item.name) : fileTarget;
    if (fs.existsSync(dest) && !window.confirm('本地已存在「' + dest + '」，确定覆盖吗？')) return;
    tab.busy = 'download';
    showTransfer(tab, '准备下载 ' + item.name + '…');
    var taskId = taskBegin(tab, {
      kind: 'download', name: item.name, dir: item.isDir, server: tab.title,
      src: remotePath, dest: dest, detail: remotePath + ' → ' + dest
    });
    var cancel = scope.SftpTransfer.download(sftp, {
      name: item.name, isDir: item.isDir, remotePath: remotePath
    }, item.isDir ? target : fileTarget, function (text, info) {
      showTransfer(tab, text);
      taskProgress(taskId, text, info);
    }, function (err, stats) {
      tab.busy = null;
      if (isCancelError(err)) {
        showTransfer(tab, '已取消下载');
        taskCancelled(taskId, '已取消');
        navigateLocal(tab, tab.localCwd || localHome());
        return;
      }
      if (err) {
        var msg = '下载失败：' + (err.message || err);
        showTransferError(tab, msg);
        taskFinish(taskId, false, msg);
        return;
      }
      var done = '下载完成：' + stats.files + ' 个文件' +
        (stats.dirs ? '、' + stats.dirs + ' 个文件夹' : '');
      showTransferDone(tab, done);
      taskFinish(taskId, true, done);
      // 只刷新本地栏当前目录，不把地址栏跳到用户选的保存位置
      navigateLocal(tab, tab.localCwd || localHome());
    });
    taskAttachCancel(taskId, cancel);
  }

  function startUpload(tab, item, remoteDirOverride) {
    if (tab.busy) return;
    if (!tab.session || !tab.session.sftp) return showTransferError(tab, '尚未连接服务器，无法上传');
    var sftp = tab.session.sftp;
    var remoteDir = remoteDirOverride || tab.cwd || tab.home; // 右键菜单用右侧地址栏，拖拽可指定目录
    if (!remoteDir) return;
    var target = SftpClient.joinPath(remoteDir, item.name);
    var run = function () {
      tab.busy = 'upload';
      showTransfer(tab, '准备上传 ' + item.name + '…');
      var taskId = taskBegin(tab, {
        kind: 'upload', name: item.name, dir: item.isDir, server: tab.title,
        src: item.localPath, dest: target, detail: item.localPath + ' → ' + target
      });
      var cancel = scope.SftpTransfer.upload(sftp, item, remoteDir, function (text, info) {
        showTransfer(tab, text);
        taskProgress(taskId, text, info);
      }, function (err, stats) {
        tab.busy = null;
        if (isCancelError(err)) {
          showTransfer(tab, '已取消上传');
          taskCancelled(taskId, '已取消');
          navigate(tab, tab.cwd || tab.home);
          return;
        }
        if (err) {
          var msg = '上传失败：' + (err.message || err);
          showTransferError(tab, msg);
          taskFinish(taskId, false, msg);
          return;
        }
        var done = '上传完成：' + stats.files + ' 个文件' +
          (stats.dirs ? '、' + stats.dirs + ' 个文件夹' : '');
        showTransferDone(tab, done);
        taskFinish(taskId, true, done);
        // 拖拽到子目录时也不改变右侧地址栏，只刷新当前目录
        navigate(tab, tab.cwd || tab.home);
      });
      taskAttachCancel(taskId, cancel);
    };
    // 同名已存在时才提示覆盖，正常情况直接执行
    try {
      sftp.stat(target, function (err) {
        if (!err && !window.confirm('远程已存在「' + target + '」，确定覆盖吗？')) return;
        run();
      });
    } catch (e) {
      run();
    }
  }

  function startUploadFolder(tab) {
    if (tab.busy) return;
    if (!tab.session || !tab.session.sftp) return showTransferError(tab, '尚未连接服务器，无法上传');
    pickLocalFolder(tab.localCwd, function (dir) {
      var name = pathUtil.basename(dir);
      if (name) startUpload(tab, { name: name, isDir: true, localPath: dir });
    });
  }

  /* ---------- 本地文件：在 Finder 中显示 / 移到废纸篓 ---------- */
  function showInFinder(fullPath) {
    try {
      if (typeof nw !== 'undefined' && nw.Shell && nw.Shell.showItemInFolder) {
        nw.Shell.showItemInFolder(fullPath);
        return;
      }
    } catch (e) { /* 回退到系统 open -R */ }
    if (process.platform === 'darwin') {
      childProcess.execFile('/usr/bin/open', ['-R', fullPath], function (err) {
        if (err) window.alert('无法在 Finder 中显示：' + (err.message || String(err)));
      });
    }
  }

  function trashViaFinder(fullPath, cb) {
    var script = 'on run argv\n  tell application "Finder" to delete POSIX file (item 1 of argv)\nend run';
    childProcess.execFile('/usr/bin/osascript', ['-e', script, fullPath], function (err, stdout, stderr) {
      cb(err ? new Error((stderr || '').trim() || err.message) : null);
    });
  }

  /* 优先使用 macOS 自带的 /usr/bin/trash，会在 Finder 废纸篓中完整显示并支持还原 */
  function moveToTrash(fullPath, cb) {
    if (process.platform !== 'darwin') return cb(new Error('当前系统不支持移到废纸篓'));
    var bin = '/usr/bin/trash';
    if (fs.existsSync(bin)) {
      childProcess.execFile(bin, ['-v', fullPath], function (err) {
        if (!err) return cb(null);
        trashViaFinder(fullPath, cb);
      });
      return;
    }
    trashViaFinder(fullPath, cb);
  }

  function startLocalTrash(tab, item) {
    if (tab.busy) return;
    var fullPath = pathUtil.join(tab.localCwd || localHome(), item.name);
    var kind = item.isDir ? '文件夹（含其中所有内容）' : '文件';
    if (!window.confirm('确定将本地' + kind + '「' + item.name + '」移到废纸篓吗？\n\n路径：' +
      fullPath + '\n\n移入后可在 Finder 的废纸篓中还原。')) return;
    tab.busy = 'local-trash';
    showTransfer(tab, '正在移到废纸篓 ' + item.name + '…');
    moveToTrash(fullPath, function (err) {
      tab.busy = false;
      if (tabs.indexOf(tab) === -1) return;
      if (err) {
        showTransferError(tab, '移到废纸篓失败：' + (err.message || String(err)));
        return;
      }
      showTransferDone(tab, '已移到废纸篓：' + item.name);
      navigateLocal(tab, tab.localCwd || localHome());
    });
  }

  function startRemove(tab, item) {
    if (tab.busy || !tab.session || !tab.session.sftp) return;
    var remotePath = SftpClient.joinPath(tab.cwd || tab.home, item.name);
    var kind = item.isDir ? '文件夹（含其中所有内容）' : '文件';
    if (!window.confirm('确定删除远程' + kind + '「' + item.name + '」吗？\n\n路径：' +
      remotePath + '\n\n此操作不可撤销。')) return;
    tab.busy = 'remove';
    showTransfer(tab, '正在删除 ' + item.name + '…');
    var taskId = taskBegin(tab, {
      kind: 'remove', name: item.name, server: tab.title,
      src: remotePath, dest: '', detail: remotePath
    });
    scope.SftpTransfer.remove(tab.session.sftp, remotePath, item.isDir, function (err) {
      tab.busy = null;
      if (err) {
        var msg = '删除失败：' + (err.message || err);
        showTransferError(tab, msg);
        taskFinish(taskId, false, msg);
        return;
      }
      tab.selectedRemote = null;
      var done = '已删除 ' + item.name;
      showTransferDone(tab, done);
      taskFinish(taskId, true, done);
      navigate(tab, tab.cwd || tab.home);
    });
  }

  /* ---------- 连接 ---------- */
  function startConnect(tab) {
    // 每次连接都重新读取最新记录：编辑服务器后，旧 tab 里的快照不能再用
    var fresh = ServerStore.get(tab.serverId);
    if (!fresh) {
      tab.status = 'error';
      tab.error = '该服务器记录已不存在，可能已被删除';
      setChipState(tab);
      renderRemote(tab);
      updateStatus();
      return;
    }
    tab.server = fresh;
    tab.title = serverTitle(fresh);
    if (tab.chip) {
      var label = tab.chip.querySelector('.tab-label');
      if (label) label.textContent = tab.title;
    }

    if (tab.conn) { try { tab.conn.end(); } catch (e) { /* 已关闭 */ } }
    tab.conn = null;
    tab.session = null;
    tab.status = 'connecting';
    tab.error = '';
    tab.files = [];
    tab.cwd = '';
    tab.home = '';
    setChipState(tab);
    renderRemote(tab);
    updateStatus();

    tab.conn = SftpClient.connect(tab.server, {
      onReady: function (session) {
        if (tabs.indexOf(tab) === -1) { try { session.conn.end(); } catch (e) { /* ignore */ } return; }
        tab.session = session;
        tab.home = session.home;
        tab.cwd = session.home;
        tab.status = 'connected';
        setChipState(tab);
        renderRemote(tab);
        updateStatus();
        var target = tab.pendingFavoritePath || session.home;
        tab.pendingFavoritePath = '';
        navigate(tab, target);
      },
      onError: function (msg) {
        if (tabs.indexOf(tab) === -1) return;
        if (tab.status === 'connected' || tab.status === 'loading') {
          tab.error = msg;
          tab.status = 'connected';
          renderRemote(tab);
          return;
        }
        tab.status = 'error';
        tab.error = msg;
        setChipState(tab);
        renderRemote(tab);
        updateStatus();
      },
      onClose: function () {
        if (tabs.indexOf(tab) === -1) return;
        if (tab.status === 'connected' || tab.status === 'loading') {
          tab.status = 'closed';
          tab.error = '连接已断开';
          setChipState(tab);
          renderRemote(tab);
          updateStatus();
        }
      }
    });
  }

  function openServer(serverId) {
    var server = ServerStore.list().filter(function (s) { return s.id === serverId; })[0];
    if (!server) return;
    var exist = tabs.filter(function (t) { return t.serverId === serverId; })[0];
    if (exist) {
      activate(exist.id);
      if (exist.status === 'error' || exist.status === 'closed') startConnect(exist);
      return;
    }

    var tab = {
      id: 'tab_' + (++seq),
      serverId: serverId,
      server: server,
      title: serverTitle(server),
      status: 'connecting',
      conn: null,
      session: null,
      cwd: '',
      home: '',
      files: [],
      error: '',
      localCwd: '',
      localFiles: [],
      localError: '',
      localStatus: 'loading',
      splitRatio: 0.5,
      sort: {},
      selectedRemote: null,
      selectedLocal: null,
      busy: null
    };
    tabs.push(tab);
    createTabDom(tab);
    activate(tab.id);
    renderPanel(tab);
    navigateLocal(tab, localHome());
    startConnect(tab);
  }

  function closeTab(id) {
    var idx = -1;
    for (var i = 0; i < tabs.length; i++) if (tabs[i].id === id) { idx = i; break; }
    if (idx === -1) return;
    var tab = tabs[idx];
    if (tab.conn) { try { tab.conn.end(); } catch (e) { /* 已关闭 */ } }
    if (tab.resizeObserver) { try { tab.resizeObserver.disconnect(); } catch (e) { /* ignore */ } }
    if (tab.chip) tab.chip.remove();
    if (tab.panel) tab.panel.remove();
    if (scope.SftpTransfers) scope.SftpTransfers.removeTab(tab.id);
    tabs.splice(idx, 1);
    if (activeId === id) activate(tabs.length ? tabs[Math.max(idx - 1, 0)].id : 'home');
    if (tabMenuOpen) renderTabMenu();
    else updateTabMenuButton();
  }

  function closeByServer(serverId) {
    tabs.filter(function (t) { return t.serverId === serverId; })
      .forEach(function (t) { closeTab(t.id); });
  }

  /* 服务器信息变化（编辑保存）后同步已打开 tab 的连接参数；
   * 处于失败/断开状态的 tab 直接用新凭据重连，已连接的不打断。 */
  function syncServers() {
    var reconnect = [];
    tabs.forEach(function (tab) {
      var fresh = ServerStore.get(tab.serverId);
      if (!fresh) return; // 删除由 closeByServer 处理
      var old = tab.server;
      var changed = !old || old.name !== fresh.name || old.host !== fresh.host || old.port !== fresh.port ||
        old.username !== fresh.username || old.password !== fresh.password ||
        old.authType !== fresh.authType || old.privateKey !== fresh.privateKey;
      if (!changed) return;
      tab.server = fresh;
      tab.title = serverTitle(fresh);
      if (tab.chip) {
        var label = tab.chip.querySelector('.tab-label');
        if (label) label.textContent = tab.title;
      }
      if (tab.status === 'error' || tab.status === 'closed') reconnect.push(tab);
    });
    reconnect.forEach(startConnect);
  }

  var homeChip = tabStrip && tabStrip.querySelector('.tab[data-tab="home"]');
  if (homeChip) homeChip.addEventListener('click', function () { activate('home'); });
  if (tabMenuBtn) tabMenuBtn.addEventListener('click', function (ev) { ev.stopPropagation(); toggleTabMenu(); });
  document.addEventListener('click', function (ev) {
    if (tabMenuOpen && $('tabMenuWrap') && !$('tabMenuWrap').contains(ev.target)) closeTabMenu();
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape' && tabMenuOpen) closeTabMenu();
  });
  window.addEventListener('resize', function () {
    if (tabMenuOpen) closeTabMenu();
    updateTabMenuButton();
  });
  if (tabStrip && typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(updateTabMenuButton).observe(tabStrip);
  }
  updateTabMenuButton();
  if (scope.SftpTransfers) scope.SftpTransfers.setActiveTab(activeId); // 初始停在「服务器」页

  /* 偏好切换：只处理被改动的那一侧（按钮 / 选中项 / 文件列表），另一侧完全不动 */
  if (scope.SFTPPrefs) scope.SFTPPrefs.onChange(function (side, v) {
    showHidden[side] = v;
    tabs.forEach(function (t) {
      if (!v) {
        if (side === 'remote' && isHiddenName(t.selectedRemote)) t.selectedRemote = null;
        if (side === 'local' && isHiddenName(t.selectedLocal)) t.selectedLocal = null;
      }
      if (t.dom) hiddenBtnState(t.dom[side] && t.dom[side].hiddenBtn, side);
      if (side === 'local') renderLocal(t);
      else renderRemote(t);
    });
    updateStatus();
  });

  /* 拖出面板外或取消时清掉残留高亮；外部文件拖入时阻止浏览器默认导航 */
  document.addEventListener('dragend', function () { dragState = null; clearDropMarks(); });
  document.addEventListener('dragover', function (ev) { if (!dragState) ev.preventDefault(); });
  document.addEventListener('drop', function (ev) {
    if (!dragState) ev.preventDefault();
    clearDropMarks();
  });

  window.addEventListener('beforeunload', function () {
    tabs.forEach(function (t) { if (t.conn) { try { t.conn.end(); } catch (e) { /* ignore */ } } });
  });

  scope.SFTPTabs = {
    openServer: openServer,
    activate: activate,
    closeTab: closeTab,
    closeByServer: closeByServer,
    syncServers: syncServers,
    updateStatus: updateStatus,
    showHidden: function (side) { return side ? !!showHidden[side] : { local: showHidden.local, remote: showHidden.remote }; },
    toggleShowHidden: function (side) { if (scope.SFTPPrefs) scope.SFTPPrefs.toggle(side); },
    activeId: function () { return activeId; },
    currentFavoriteContext: function () {
      var t = current();
      if (t) {
        return {
          serverId: t.serverId,
          localPath: t.localCwd || localHome(),
          remotePath: t.cwd || t.home || ''
        };
      }
      var list = scope.ServerStore && scope.ServerStore.list ? scope.ServerStore.list() : [];
      return { serverId: list.length ? list[0].id : '', localPath: localHome(), remotePath: '' };
    }
  };
})(window);
