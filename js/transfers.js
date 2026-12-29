/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 底部传输队列面板：表格化展示（时间/类型/源路径/目标路径/速度/进度）
 * 每个连接 tab 一份独立的队列与面板高度；目录任务开始前预枚举全部子任务，
 * 展开后逐行显示独立进度条与斑马线；下载任务可在 Finder 打开 / 打开目录；
 * 右键可取消传输、移除记录。 */
(function (scope) {
  'use strict';

  var HEIGHT_PREFIX = 'sftp-dektop:transfer-panel-height:';
  var OLD_HEIGHT_PREFIX = 'sftp-macos:transfer-panel-height:';
  var DEFAULT_HEIGHT = 150;
  var MIN_HEIGHT = 64;
  var MAX_TASKS = 100;
  var IS_MAC = typeof process !== 'undefined' && process.platform === 'darwin';
  var IS_WIN = typeof process !== 'undefined' && process.platform === 'win32';

  var tasks = [];
  var activeTab = null;       // 当前连接 tab 的 id；'home' / null 表示没有连接 tab
  var activeLabel = '';
  var seq = 0;
  var renderQueued = false;
  var contextMenu = null;     // 持有引用，避免原生菜单被 GC

  var $ = function (id) { return document.getElementById(id); };

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function find(id) {
    return tasks.filter(function (t) { return t.id === id; })[0];
  }

  /* 只有当前 tab 的任务可见；未绑定 tab 的旧数据不显示 */
  function visible() {
    if (!activeTab || activeTab === 'home') return [];
    return tasks.filter(function (t) { return t.tabId === activeTab; });
  }

  function scheduleRender() {
    if (renderQueued) return;
    renderQueued = true;
    var run = function () { renderQueued = false; render(); };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
    else setTimeout(run, 60);
  }

  function heightKey() { return HEIGHT_PREFIX + (activeTab || 'global'); }

  function readHeight() {
    try {
      var raw = localStorage.getItem(heightKey());
      if (raw === null) raw = localStorage.getItem(OLD_HEIGHT_PREFIX + (activeTab || 'global'));
      return parseInt(raw, 10) || 0;
    } catch (e) { return 0; }
  }

  /* 裁剪只针对同一 tab，避免某个 tab 的历史记录挤掉别的 tab 的任务 */
  function trim(tabId) {
    var count = function () {
      return tasks.filter(function (t) { return t.tabId === tabId; }).length;
    };
    while (count() > MAX_TASKS) {
      var idx = -1;
      for (var i = tasks.length - 1; i >= 0; i--) {
        if (tasks[i].tabId === tabId && tasks[i].status !== 'busy') { idx = i; break; }
      }
      if (idx === -1) break;
      tasks.splice(idx, 1);
    }
  }

  /* ---------- 任务生命周期 ---------- */
  function begin(opts) {
    var tabId = opts.tabId || (activeTab && activeTab !== 'home' ? activeTab : null);
    // 兼容旧调用：detail 为 "源 → 目标" 时自动拆开
    var src = opts.src || '', dest = opts.dest || '';
    if (!src && !dest && opts.detail && opts.detail.indexOf(' → ') !== -1) {
      var parts = opts.detail.split(' → ');
      src = parts[0]; dest = parts.slice(1).join(' → ');
    }
    var task = {
      id: 't_' + (++seq),
      tabId: tabId,
      kind: opts.kind || 'download',       // download / upload / remove
      name: opts.name || '',
      server: opts.server || '',
      detail: opts.detail || '',
      src: src,
      dest: dest,
      dir: !!opts.dir,                     // 目录任务：预枚举子任务后按字节/项数计算总进度
      status: 'busy',                      // busy / done / error / cancelled
      text: '准备中…',
      pct: null,                           // 单文件百分比；目录任务预枚举后为总体百分比
      files: 0,
      dirs: 0,
      nodes: [],                           // 全部待传子任务 [{key,name,path,target,parent,depth,isDir,size,state,pct}]
      nodeMap: {},
      totalBytes: 0,
      bytes: 0,                            // 已传输字节数（用于实时速度与平均速度）
      speed: 0,                            // 平滑后的瞬时速度 B/s
      speedAt: 0,
      speedBytes: 0,
      children: [],                        // 兼容旧版已进入目录记录
      expanded: false,
      cancelFn: null,
      cancelRequested: false,
      startedAt: Date.now(),
      finishedAt: null
    };
    tasks.unshift(task);
    if (tabId) trim(tabId);
    scheduleRender();
    return task.id;
  }

  /* 传输层返回的取消句柄登记到任务上 */
  function attachCancel(id, fn) {
    var t = find(id);
    if (t && typeof fn === 'function') t.cancelFn = fn;
  }

  /* 按字节权重（无大小则按项数）汇总父任务总体进度 */
  function computePct(t) {
    var nodes = t.nodes;
    if (!nodes || !nodes.length) return t.pct;
    var totalBytes = 0, doneBytes = 0, doneItems = 0;
    nodes.forEach(function (n) {
      if (n.state === 'done') doneItems++;
      if (!n.isDir) {
        var w = n.size > 0 ? n.size : 1;
        totalBytes += w;
        if (n.state === 'done') doneBytes += w;
        else if (n.state === 'busy' || n.state === 'error') doneBytes += w * (n.pct || 0) / 100;
      }
    });
    var pct = totalBytes ? (doneBytes / totalBytes * 100) : (doneItems / nodes.length * 100);
    return Math.max(0, Math.min(100, Math.round(pct)));
  }

  function setPlan(t, items) {
    t.nodes = (items || []).map(function (n) {
      return {
        key: n.key, name: n.name || '', path: n.path || '', target: n.target || '',
        parent: n.parent || null, depth: n.depth || 0, isDir: !!n.isDir,
        size: n.size || 0, state: 'pending', pct: 0,
        bytes: 0, speed: 0, speedAt: 0, speedBytes: 0,
        startedAt: 0, finishedAt: null
      };
    });
    t.nodeMap = {};
    t.totalBytes = 0;
    t.nodes.forEach(function (n) {
      t.nodeMap[n.key] = n;
      if (!n.isDir) t.totalBytes += n.size > 0 ? n.size : 1;
    });
    t.expanded = true;  // 一开始就展示全部待传输子任务
    t.pct = 0;
  }

  function finalizeNodes(t, state) {
    if (!t.nodes) return;
    t.nodes.forEach(function (n) {
      if (n.state !== 'done' && n.state !== state) {
        n.state = state;
        if (state === 'done') {
          n.pct = 100;
          if (n.size && (!n.bytes || n.bytes < n.size)) n.bytes = n.size;
        }
      }
    });
  }

  function totalNodeBytes(t) {
    var bytes = 0;
    (t.nodes || []).forEach(function (n) { bytes += n.bytes || 0; });
    return bytes;
  }

  /* 采样并平滑瞬时速度（字节/秒），至少间隔 250ms 更新一次 */
  function sampleSpeed(item, bytes, now) {
    if (!item.speedAt) { item.speedAt = now; item.speedBytes = bytes; return; }
    var dt = now - item.speedAt;
    if (dt >= 250) {
      var inst = Math.max(0, (bytes - item.speedBytes) * 1000 / dt);
      item.speed = item.speed ? item.speed * 0.35 + inst * 0.65 : inst;
      item.speedAt = now;
      item.speedBytes = bytes;
    }
  }

  function formatSpeed(bps) {
    if (!(bps > 0)) return '—';
    if (bps < 1024) return Math.round(bps) + ' B/s';
    if (bps < 1024 * 1024) return (bps / 1024).toFixed(1) + ' KB/s';
    return (bps / 1024 / 1024).toFixed(1) + ' MB/s';
  }

  /* 进行中优先显示近期瞬时速度；已完成 / 无采样时按已传输字节与耗时给出平均速度 */
  function speedOf(item, now) {
    if (item.speed && (now - item.speedAt) < 3000) return formatSpeed(item.speed);
    if (item.bytes > 0 && item.startedAt) {
      var sec = Math.max(0.3, ((item.finishedAt || now) - item.startedAt) / 1000);
      return formatSpeed(item.bytes / sec);
    }
    return '—';
  }

  function progress(id, text, info) {
    var t = find(id);
    if (!t || t.status !== 'busy') return;
    if (text) t.text = text;
    if (info) {
      // 传输开始前列出全部待传子任务
      if (info.phase === 'plan' && Array.isArray(info.items)) {
        setPlan(t, info.items);
        scheduleRender();
        return;
      }
      var node = info.key && t.nodeMap ? t.nodeMap[info.key] : null;
      var now = Date.now();
      if (node) {
        if (info.phase === 'file-start' || info.phase === 'dir-start') {
          node.state = 'busy';
          node.pct = 0;
          node.startedAt = now;
        } else if (info.phase === 'file' && typeof info.pct === 'number') {
          node.state = 'busy';
          node.pct = Math.max(0, Math.min(100, info.pct));
          if (!node.startedAt) node.startedAt = now;
        } else if (info.phase === 'file-done' || info.phase === 'dir-done') {
          node.state = 'done';
          node.pct = 100;
          node.finishedAt = now;
          if (node.size && (!node.bytes || node.bytes < node.size)) node.bytes = node.size;
        }
        if (typeof info.transferred === 'number') {
          node.bytes = Math.max(node.bytes || 0, info.transferred);
          sampleSpeed(node, node.bytes, now);
        }
        t.bytes = totalNodeBytes(t);
        if (t.nodes && t.nodes.length) sampleSpeed(t, t.bytes, now);
        t.pct = computePct(t);
      } else if (t.dir) {
        t.pct = null; // 兼容旧版目录传输：按已完成文件数统计
      } else if (typeof info.pct === 'number') {
        t.pct = Math.max(0, Math.min(100, info.pct));
      }
      if (!node && typeof info.transferred === 'number') {
        t.bytes = Math.max(t.bytes || 0, info.transferred);
        sampleSpeed(t, t.bytes, now);
      }
      if (typeof info.files === 'number') t.files = info.files;
      if (typeof info.dirs === 'number') t.dirs = info.dirs;
      if (info.dir) {
        var d = info.dir;
        var exists = t.children.filter(function (c) { return c.path === d.path; })[0];
        if (!exists) {
          t.children.push({
            name: d.name || '', path: d.path || '',
            parent: d.parent || null, depth: d.depth || 0
          });
        }
      }
    }
    scheduleRender();
  }

  function finish(id, ok, text) {
    var t = find(id);
    if (!t || t.status === 'cancelled') return;
    t.status = ok ? 'done' : 'error';
    t.text = text || (ok ? '完成' : '失败');
    t.pct = ok ? 100 : (t.nodes.length ? computePct(t) : t.pct);
    finalizeNodes(t, ok ? 'done' : 'error');
    t.finishedAt = Date.now();
    if (t.nodes && t.nodes.length) t.bytes = totalNodeBytes(t);
    render();
  }

  function cancelled(id, text) {
    var t = find(id);
    if (!t) return;
    t.status = 'cancelled';
    t.text = text || '已取消';
    finalizeNodes(t, 'cancelled');
    t.finishedAt = Date.now();
    render();
  }

  /* 右键「取消传输」：置标记并调用传输层 cancel()，实际完成由传输层回调驱动 */
  function requestCancel(id) {
    var t = find(id);
    if (!t || t.status !== 'busy' || !t.cancelFn) return false;
    t.cancelRequested = true;
    t.text = '正在取消…';
    try { t.cancelFn(); } catch (e) { /* ignore */ }
    scheduleRender();
    return true;
  }

  function removeTask(id) {
    var t = find(id);
    if (!t || t.status === 'busy') return;
    tasks = tasks.filter(function (x) { return x.id !== id; });
    render();
  }

  /* 只清当前 tab 的已完成 / 失败 / 已取消任务，其它 tab 的记录不受影响 */
  function clearDone() {
    if (!activeTab || activeTab === 'home') return;
    var id = activeTab;
    tasks = tasks.filter(function (t) {
      return t.tabId !== id || t.status === 'busy';
    });
    render();
  }

  /* tab 关闭时丢弃该 tab 的全部队列记录 */
  function removeTab(id) {
    if (!id) return;
    tasks = tasks.filter(function (t) { return t.tabId !== id; });
    if (activeTab === id) render();
  }

  /* ---------- 渲染 ---------- */
  function kindIcon(kind) { return kind === 'upload' ? '↑' : kind === 'remove' ? '✕' : '↓'; }
  function kindLabel(kind) { return kind === 'upload' ? '上传' : kind === 'remove' ? '删除' : '下载'; }

  function countBy(list, status) {
    return list.filter(function (t) { return t.status === status; }).length;
  }

  function fmtTime(ts) {
    var d = new Date(ts);
    function pad(n) { return n < 10 ? '0' + n : String(n); }
    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
  }

  function canExpand(t) {
    return (t.nodes && t.nodes.length > 0) || t.children.length > 0;
  }

  function stateText(t) {
    if (t.status !== 'busy') return t.text;
    if (t.cancelRequested) return '正在取消…';
    if (t.pct !== null) {
      if (t.nodes && t.nodes.length) {
        var done = t.nodes.filter(function (n) { return n.state === 'done'; }).length;
        return t.pct + '% · ' + done + '/' + t.nodes.length;
      }
      return t.pct + '%';
    }
    if (t.files || t.dirs) {
      return '已传 ' + t.files + ' 个文件' + (t.dirs ? '、' + t.dirs + ' 个目录' : '');
    }
    return t.text;
  }

  function nodeStateText(n) {
    if (n.state === 'pending') return '等待中';
    if (n.state === 'done') return '已完成';
    if (n.state === 'error') return '失败';
    if (n.state === 'cancelled') return '已取消';
    if (n.isDir) return '创建中';
    return (n.pct || 0) + '%';
  }

  function progressCell(status, pct, text, title, openBtn) {
    var td = el('td', 't-progress');
    var wrap = el('div', 't-prog-wrap');
    var bar = el('div', 't-bar');
    var fill = el('i');
    if (status === 'busy' && pct === null) {
      fill.className = 'indeterminate';
      bar.title = title || '目录传输：按已完成文件数统计';
    } else {
      fill.style.width = (status === 'done' ? 100 : (pct === null ? 0 : pct)) + '%';
      bar.title = title || '';
    }
    bar.appendChild(fill);
    wrap.appendChild(bar);
    var labelRow = el('div', 't-state-row');
    var label = el('span', 't-state', text);
    label.title = text;
    labelRow.appendChild(label);
    if (openBtn) labelRow.appendChild(openBtn);
    wrap.appendChild(labelRow);
    td.appendChild(wrap);
    return td;
  }

  /* ---------- 下载任务：在 Finder 中显示 / 打开本地目录 ---------- */
  function canOpenLocal(t) {
    return t && t.kind === 'download' && !!t.dest;
  }

  function openLocalLabel() {
    return IS_MAC ? '在 Finder 打开…' : '打开目录…';
  }

  function parentDir(p) {
    var s = String(p || '');
    var i = Math.max(s.lastIndexOf('/'), s.lastIndexOf('\\'));
    if (i < 0) return '';
    if (i === 2 && s.charAt(1) === ':') return s.slice(0, 3); // Windows 盘符根目录
    return i === 0 ? s.charAt(0) : s.slice(0, i);
  }

  function openDownloadTarget(t) {
    if (!canOpenLocal(t)) return;
    var target = t.dest;
    var dir = parentDir(target);
    /* macOS：在 Finder 中定位到下载的文件/目录；Windows / Linux：打开所在目录（目录任务打开该目录本身） */
    var folder = t.dir ? target : dir;
    try {
      if (typeof nw !== 'undefined' && nw.Shell) {
        if (IS_MAC && nw.Shell.showItemInFolder) {
          nw.Shell.showItemInFolder(target);
          return;
        }
        if (nw.Shell.openItem && folder) {
          nw.Shell.openItem(folder);
          return;
        }
        if (nw.Shell.showItemInFolder) {
          nw.Shell.showItemInFolder(target);
          return;
        }
      }
    } catch (e) { /* 回退到系统命令 */ }
    try {
      if (typeof require !== 'function') return;
      var cp = require('child_process');
      if (IS_MAC) {
        cp.execFile('/usr/bin/open', ['-R', target], function (err) {
          if (err && dir) cp.execFile('/usr/bin/open', [dir]);
        });
      } else if (IS_WIN) {
        cp.execFile('explorer.exe', [folder || target]);
      } else if (folder) {
        cp.execFile('xdg-open', [folder]);
      }
    } catch (e2) { /* 忽略 */ }
  }

  function openLocalButton(t) {
    var btn = el('button', 't-open-btn', IS_MAC ? 'Finder' : '打开目录');
    btn.type = 'button';
    btn.title = openLocalLabel() + '：' + t.dest;
    btn.addEventListener('click', function (ev) {
      ev.stopPropagation();
      openDownloadTarget(t);
    });
    return btn;
  }

  function pathCell(value) {
    var td = el('td', 't-path');
    td.textContent = value || '—';
    td.title = value || '';
    return td;
  }

  function speedCell(item, now) {
    var td = el('td', 't-speed', speedOf(item, now));
    var size = scope.SftpClient && scope.SftpClient.formatSize
      ? scope.SftpClient.formatSize(item.bytes || 0) : '';
    td.title = item.bytes ? '已传输 ' + size + ' · 速度 ' + td.textContent : '速度';
    return td;
  }

  /* 预枚举子任务：每行独立进度条 + 连续斑马线 */
  function subRows(t, tbody, nextZebra) {
    var nodes = t.nodes || [];
    var done = nodes.filter(function (n) { return n.state === 'done'; }).length;
    var files = nodes.filter(function (n) { return !n.isDir; }).length;
    var dirs = nodes.length - files;
    var head = el('tr', 't-subhead');
    var headTd = el('td', '', '子任务 · ' + nodes.length + ' 项（文件 ' + files +
      '、目录 ' + dirs + '，已完成 ' + done + '）');
    headTd.colSpan = 6;
    head.appendChild(headTd);
    tbody.appendChild(head);

    nodes.forEach(function (n) {
      var tr = el('tr', 't-subrow state-' + n.state + nextZebra());
      tr.dataset.nodeKey = n.key;

      var tdTime = el('td', 't-time t-sub-tree');
      tdTime.style.paddingLeft = (10 + (n.depth || 0) * 14) + 'px';
      tdTime.textContent = (n.depth || 0) ? '└' : '├';
      tr.appendChild(tdTime);

      var tdKind = el('td', 't-kind');
      tdKind.appendChild(el('span', 't-sub-icon', n.isDir ? '📁' : '📄'));
      tdKind.appendChild(el('span', '', n.isDir ? '目录' : '文件'));
      tr.appendChild(tdKind);

      var tdSrc = el('td', 't-path t-sub-src');
      tdSrc.appendChild(el('span', 't-sub-name', n.name));
      tdSrc.appendChild(el('span', 't-sub-path', n.path));
      tdSrc.title = n.path;
      tr.appendChild(tdSrc);

      tr.appendChild(pathCell(n.target));
      tr.appendChild(speedCell(n, Date.now()));
      tr.appendChild(progressCell(n.state, n.pct, nodeStateText(n), n.path));
      tbody.appendChild(tr);
    });
  }

  /* 兼容旧版「已进入目录」展示 */
  function legacyChildRows(t, tbody, nextZebra) {
    var tr = el('tr', 't-children' + nextZebra());
    var td = el('td');
    td.colSpan = 6;
    var box = el('div', 't-children-box');
    box.appendChild(el('div', 't-children-title', '子目录 · ' + t.children.length + ' 个'));
    t.children.forEach(function (d) {
      var line = el('div', 't-child');
      line.style.paddingLeft = (10 + (d.depth || 0) * 16) + 'px';
      line.appendChild(el('span', 't-child-icon', '📁'));
      line.appendChild(el('span', 't-child-name', d.name));
      var p = el('span', 't-child-path', d.path);
      p.title = d.path;
      line.appendChild(p);
      box.appendChild(line);
    });
    td.appendChild(box);
    tr.appendChild(td);
    tbody.appendChild(tr);
  }

  function render() {
    var list = $('transferList');
    var summary = $('transferSummary');
    if (!list) return;

    var shown = visible();
    var busy = countBy(shown, 'busy'), done = countBy(shown, 'done');
    var err = countBy(shown, 'error'), canc = countBy(shown, 'cancelled');
    if (summary) {
      summary.textContent = shown.length
        ? (busy ? busy + ' 个进行中 · ' : '') + done + ' 个完成' +
          (err ? ' · ' + err + ' 个失败' : '') + (canc ? ' · ' + canc + ' 个已取消' : '')
        : '暂无传输任务';
    }
    var titleNode = $('transferPanel') && $('transferPanel').querySelector('.transfer-title');
    if (titleNode) titleNode.textContent = activeLabel ? '传输队列 · ' + activeLabel : '传输队列';

    list.innerHTML = '';
    if (!shown.length) {
      list.appendChild(el('div', 'transfer-empty',
        '当前标签页暂无传输任务 · 下载、上传或删除文件时，这里会显示进度'));
      return;
    }

    var table = el('table', 't-table');
    var thead = el('thead');
    var headRow = el('tr');
    ['时间', '类型', '源路径', '目标路径', '速度', '进度'].forEach(function (h) {
      headRow.appendChild(el('th', '', h));
    });
    thead.appendChild(headRow);
    table.appendChild(thead);

    var tbody = el('tbody');
    var rowIndex = 0;
    var nextZebra = function () { return (rowIndex++ % 2) ? ' zebra' : ''; };

    shown.forEach(function (t) {
      var tr = el('tr', 't-row ' + t.status + ' kind-' + t.kind + nextZebra());
      tr.dataset.taskId = t.id;

      var tdTime = el('td', 't-time');
      if (canExpand(t)) {
        var arrow = el('button', 't-expand', t.expanded ? '▾' : '▸');
        arrow.type = 'button';
        arrow.title = t.expanded ? '收起子任务' : '展开子任务（' +
          (t.nodes.length || t.children.length) + ' 个）';
        arrow.addEventListener('click', function (ev) {
          ev.stopPropagation();
          t.expanded = !t.expanded;
          render();
        });
        tdTime.appendChild(arrow);
      }
      tdTime.appendChild(el('span', '', fmtTime(t.startedAt)));
      tr.appendChild(tdTime);

      var tdKind = el('td', 't-kind');
      tdKind.appendChild(el('span', 't-icon', kindIcon(t.kind)));
      tdKind.appendChild(el('span', '', kindLabel(t.kind)));
      tr.appendChild(tdKind);

      tr.appendChild(pathCell(t.src));
      tr.appendChild(pathCell(t.dest));
      tr.appendChild(speedCell(t, Date.now()));
      tr.appendChild(progressCell(t.status, t.pct, stateText(t),
        t.status === 'done' ? stateText(t) : '', canOpenLocal(t) ? openLocalButton(t) : null));
      tbody.appendChild(tr);

      if (canExpand(t) && t.expanded) {
        if (t.nodes && t.nodes.length) subRows(t, tbody, nextZebra);
        else legacyChildRows(t, tbody, nextZebra);
      }
    });
    table.appendChild(tbody);
    list.appendChild(table);
  }

  /* ---------- 右键菜单：取消传输 / 移除记录 ---------- */
  function showContextMenu(ev, id) {
    var t = find(id);
    if (!t) return;
    if (typeof nw === 'undefined' || !nw.Menu || !nw.MenuItem) {
      if (t.status === 'busy' && t.cancelFn && scope.confirm('确定取消该传输吗？')) requestCancel(id);
      return;
    }
    var menu = new nw.Menu();
    if (canOpenLocal(t)) {
      menu.append(new nw.MenuItem({
        label: openLocalLabel(),
        click: function () { openDownloadTarget(t); }
      }));
      menu.append(new nw.MenuItem({ type: 'separator' }));
    }
    menu.append(new nw.MenuItem({
      label: '取消传输',
      enabled: t.status === 'busy' && !!t.cancelFn,
      click: function () { requestCancel(id); }
    }));
    menu.append(new nw.MenuItem({ type: 'separator' }));
    menu.append(new nw.MenuItem({
      label: '移除记录',
      enabled: t.status !== 'busy',
      click: function () { removeTask(id); }
    }));
    contextMenu = menu;
    contextMenu.popup(ev.x, ev.y);
  }

  function initContextMenu() {
    var list = $('transferList');
    if (!list) return;
    list.addEventListener('contextmenu', function (ev) {
      var tr = ev.target && ev.target.closest ? ev.target.closest('tr[data-task-id]') : null;
      if (!tr) return;
      ev.preventDefault();
      showContextMenu(ev, tr.dataset.taskId);
    });
  }

  /* ---------- 切换 tab：面板显隐、标题、该 tab 自己的高度 ---------- */
  function setActiveTab(id, label) {
    activeTab = id || null;
    activeLabel = label || '';
    var show = !!activeTab && activeTab !== 'home';
    var splitter = $('bottomSplitter');
    var panel = $('transferPanel');
    if (splitter) splitter.classList.toggle('hidden', !show);
    if (panel) panel.classList.toggle('hidden', !show);
    if (show) apply(readHeight() || DEFAULT_HEIGHT);
    render();
  }

  /* ---------- 面板高度：拖动水平分隔条，双击恢复默认 ---------- */
  function apply(h) {
    var panel = $('transferPanel');
    if (!panel) return DEFAULT_HEIGHT;
    var main = panel.parentElement;
    var footer = main ? main.querySelector('.statusbar') : null;
    var total = main ? main.getBoundingClientRect().height : 0;
    var footerH = footer ? footer.getBoundingClientRect().height : 28;
    var max = Math.max(MIN_HEIGHT, total - 180 - footerH);
    var height = Math.max(MIN_HEIGHT, Math.min(max, Math.round(h)));
    panel.style.flexBasis = height + 'px';
    try { localStorage.setItem(heightKey(), String(height)); } catch (e) { /* ignore */ }
    return height;
  }

  function initResize() {
    var splitter = $('bottomSplitter');
    var panel = $('transferPanel');
    if (!splitter || !panel) return;

    splitter.addEventListener('mousedown', function (ev) {
      ev.preventDefault();
      var main = panel.parentElement;
      if (!main) return;
      var rect = main.getBoundingClientRect();
      var footer = main.querySelector('.statusbar');
      var footerH = footer ? footer.getBoundingClientRect().height : 28;
      var max = Math.max(MIN_HEIGHT, rect.height - 180 - footerH);
      var onMove = function (e) {
        var h = Math.max(MIN_HEIGHT, Math.min(max, rect.bottom - e.clientY - footerH));
        panel.style.flexBasis = h + 'px';
      };
      var onUp = function () {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        document.body.classList.remove('resizing-v');
        apply(parseFloat(panel.style.flexBasis) || DEFAULT_HEIGHT);
      };
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
      document.body.classList.add('resizing-v');
    });

    splitter.addEventListener('dblclick', function () { apply(DEFAULT_HEIGHT); });
  }

  var clearBtn = $('btnClearTransfers');
  if (clearBtn) clearBtn.addEventListener('click', clearDone);

  initResize();
  initContextMenu();
  setActiveTab(null);

  scope.SftpTransfers = {
    begin: begin,
    progress: progress,
    finish: finish,
    cancelled: cancelled,
    attachCancel: attachCancel,
    requestCancel: requestCancel,
    removeTask: removeTask,
    clearDone: clearDone,
    setActiveTab: setActiveTab,
    removeTab: removeTab,
    render: render,
    all: function () { return tasks.slice(); },
    visible: visible,
    activeTab: function () { return activeTab; }
  };
})(window);
