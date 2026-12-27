/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 跨平台菜单栏
 * macOS：createMacBuiltin 生成 App / Edit / Window 系统菜单，再把自定义菜单插到 Window 之前；
 *        一个应用只有一份菜单栏，赋值给主窗口的 win.menu。
 * Windows / Linux：没有系统内置菜单，自建「服务器 / 分组 / 收藏夹 / 帮助 / 打赏」窗口菜单栏，
 *        快捷键用 Ctrl。
 * 原先的「文件」「编辑」「显示」顶层菜单项已移除，但功能全部保留：
 *        退出（Ctrl+Q）、文本框编辑（浏览器原生 Ctrl+Z/Y/X/C/V/A）、
 *        显示本地隐藏文件（Ctrl/Cmd+Shift+.），工具栏上的隐藏文件按钮照常工作。
 * 若以后主窗口会发生页面导航，请把菜单构建移到 bg-script 的后台页，避免被回收。
 */
(function (scope) {
  'use strict';

  var formWindow = null;
  var formEditId = null;
  var isMac = process.platform === 'darwin';
  var modifier = isMac ? 'cmd' : 'ctrl';

  /* 新增与编辑复用同一个表单窗口：编辑时通过 ?edit=<id> 把记录 id 传进去 */
  function openForm(editId) {
    if (formWindow) {
      if (formEditId === editId) {
        try { formWindow.focus(); } catch (e) {
          try { formWindow.window.focus(); } catch (ignored) { /* 窗口已关闭 */ }
        }
        return;
      }
      // 已打开另一个表单窗口（新增/编辑其它服务器），先关掉再开
      try { formWindow.close(true); } catch (e) { /* 窗口已关闭 */ }
      formWindow = null;
      formEditId = null;
    }
    var url = 'add-server.html' + (editId ? '?edit=' + encodeURIComponent(editId) : '');
    scope.ModalWindow.open(url, {
      title: editId ? '编辑服务器' : '添加服务器',
      width: 440,
      height: 680,
      position: 'center',
      resizable: false,
      focus: true,
      show: true
      // 不设置 id：NW.js 会按 id 记忆并恢复窗口尺寸，否则改高度后仍打开旧尺寸
    }, function (win) {
      formWindow = win;
      formEditId = editId || null;
      win.on('closed', function () { formWindow = null; formEditId = null; });
    });
  }

  function openAddServer() { openForm(null); }
  function openEditServer(id) { if (id) openForm(id); }

  var groupWindow = null;

  /* 新建分组弹窗（独立小窗口，风格与「添加服务器」一致） */
  function openNewGroup() {
    if (groupWindow) {
      try { groupWindow.focus(); } catch (e) {
        try { groupWindow.window.focus(); } catch (ignored) { /* 窗口已关闭 */ }
      }
      return;
    }
    scope.ModalWindow.open('group.html', {
      title: '新建分组',
      width: 380,
      height: 260,
      position: 'center',
      resizable: false,
      focus: true,
      show: true
    }, function (win) {
      groupWindow = win;
      win.on('closed', function () { groupWindow = null; });
    });
  }

  var groupManagerWindow = null;

  /* 分组管理弹窗：列出所有分组，支持改名与删除（删除时其下服务器归到未分组） */
  function openGroupManager() {
    if (groupManagerWindow) {
      try { groupManagerWindow.focus(); } catch (e) {
        try { groupManagerWindow.window.focus(); } catch (ignored) { /* 窗口已关闭 */ }
      }
      return;
    }
    scope.ModalWindow.open('group-manager.html', {
      title: '分组管理',
      width: 480,
      height: 460,
      position: 'center',
      resizable: true,
      focus: true,
      show: true
    }, function (win) {
      groupManagerWindow = win;
      win.on('closed', function () { groupManagerWindow = null; });
    });
  }

  var tagsWindow = null;

  /* 标签编辑弹窗：通过查询串把服务器 id 传给独立窗口 */
  function openTagsEditor(serverId) {
    if (!serverId) return;
    if (tagsWindow) {
      try {
        if (tagsWindow.__tagsServerId === serverId) {
          tagsWindow.focus();
          return;
        }
        tagsWindow.close(true);
      } catch (e) { /* 窗口已关闭 */ }
      tagsWindow = null;
    }
    scope.ModalWindow.open('tags.html?server=' + encodeURIComponent(serverId), {
      title: '标签',
      width: 440,
      height: 320,
      position: 'center',
      resizable: false,
      focus: true,
      show: true
    }, function (win) {
      tagsWindow = win;
      try { win.__tagsServerId = serverId; } catch (e) { /* 忽略 */ }
      win.on('closed', function () { tagsWindow = null; });
    });
  }

  var favoriteManagerWindow = null;

  /* 收藏夹管理弹窗：左侧全部服务器，右侧该服务器的收藏列表（修改 / 删除） */
  function openFavoritesManager() {
    if (favoriteManagerWindow) {
      try { favoriteManagerWindow.focus(); } catch (e) {
        try { favoriteManagerWindow.window.focus(); } catch (ignored) { /* 窗口已关闭 */ }
      }
      return;
    }
    scope.ModalWindow.open('favorite-manager.html', {
      title: '收藏夹管理',
      width: 960,
      height: 520,
      position: 'center',
      resizable: true,
      focus: true,
      show: true
    }, function (win) {
      favoriteManagerWindow = win;
      win.on('closed', function () { favoriteManagerWindow = null; });
    });
  }

  var aboutWindow = null;

  /* 「关于...」对话框：显示打包时写入 version.txt 的当前版本 */
  function openAbout() {
    if (aboutWindow) {
      try { aboutWindow.focus(); } catch (e) {
        try { aboutWindow.window.focus(); } catch (ignored) { /* 窗口已关闭 */ }
      }
      return;
    }
    scope.ModalWindow.open('about.html', {
      title: '关于 ' + appTitle(),
      width: 400,
      height: 290,
      position: 'center',
      resizable: false,
      focus: true,
      show: true
    }, function (win) {
      aboutWindow = win;
      win.on('closed', function () { aboutWindow = null; });
    });
  }

  var donateWindow = null;

  /* 「打赏 → 捐赠」窗口：支付宝收款码图片 + 打赏文字 */
  function openDonate() {
    if (donateWindow) {
      try { donateWindow.focus(); } catch (e) {
        try { donateWindow.window.focus(); } catch (ignored) { /* 窗口已关闭 */ }
      }
      return;
    }
    scope.ModalWindow.open('donate.html', {
      title: '打赏',
      width: 470,
      height: 470,
      position: 'center',
      resizable: false,
      focus: true,
      show: true
    }, function (win) {
      donateWindow = win;
      win.on('closed', function () { donateWindow = null; });
    });
  }

  var favoriteWindow = null;

  /* 收藏弹窗：把当前本地/远程路径与服务器 id 通过查询串传给独立窗口 */
  function openNewFavorite(serverId, localPath, remotePath) {
    if (favoriteWindow) {
      try { favoriteWindow.close(true); } catch (e) { /* 窗口已关闭 */ }
      favoriteWindow = null;
    }
    var query = '?server=' + encodeURIComponent(serverId || '') +
      '&local=' + encodeURIComponent(localPath || '') +
      '&remote=' + encodeURIComponent(remotePath || '');
    scope.ModalWindow.open('favorite.html' + query, {
      title: '收藏',
      width: 440,
      height: 420,
      position: 'center',
      resizable: false,
      focus: true,
      show: true
    }, function (win) {
      favoriteWindow = win;
      win.on('closed', function () { favoriteWindow = null; });
    });
  }

  var favoritesMenu = null;

  /* 收藏下拉菜单：文字为收藏时填写的标题，按使用量倒序 + 收藏日期倒序 */
  function buildFavoritesMenu(favorites, onPick) {
    var menu = new nw.Menu();
    if (!favorites || !favorites.length) {
      menu.append(new nw.MenuItem({ label: '暂无收藏', enabled: false }));
      return menu;
    }
    favorites.forEach(function (f) {
      menu.append(new nw.MenuItem({
        label: f.title,
        click: function () { if (onPick) onPick(f); }
      }));
    });
    return menu;
  }

  function showFavoritesMenu(x, y, favorites, onPick) {
    if (typeof nw === 'undefined' || !nw.Menu || !nw.MenuItem) return;
    favoritesMenu = buildFavoritesMenu(favorites, onPick);
    favoritesMenu.popup(x, y);
    return favoritesMenu;
  }

  var sidebarContextMenu = null;

  /* 左侧服务器列表空白处右键菜单 */
  function buildSidebarContextMenu(handlers) {
    var menu = new nw.Menu();
    menu.append(new nw.MenuItem({
      label: '新建分组…',
      click: function () { if (handlers.newGroup) handlers.newGroup(); }
    }));
    return menu;
  }

  function showSidebarContextMenu(x, y, handlers) {
    if (typeof nw === 'undefined' || !nw.Menu || !nw.MenuItem) return;
    sidebarContextMenu = buildSidebarContextMenu(handlers);
    sidebarContextMenu.popup(x, y);
    return sidebarContextMenu;
  }

  var serverContextMenu = null;

  /* 左侧服务器列表的原生右键菜单；每次弹出前按当前目标重建回调
   * 结构：连接 / ─── / 修改… / 标签… / ─── / [移动到分组] / [───] / 删除 */
  function buildServerContextMenu(handlers) {
    var menu = new nw.Menu();
    menu.append(new nw.MenuItem({
      label: '连接',
      click: function () { if (handlers.connect) handlers.connect(); }
    }));
    menu.append(new nw.MenuItem({ type: 'separator' }));
    menu.append(new nw.MenuItem({
      label: '修改…',
      click: function () { if (handlers.edit) handlers.edit(); }
    }));
    menu.append(new nw.MenuItem({
      label: '标签…',
      click: function () { if (handlers.tags) handlers.tags(); }
    }));
    menu.append(new nw.MenuItem({ type: 'separator' }));
    var hasGroups = !!(handlers.groups && handlers.groups.length);
    if (hasGroups) {
      var moveMenu = new nw.Menu();
      if (handlers.groupId) {
        moveMenu.append(new nw.MenuItem({
          label: '未分组',
          click: function () { if (handlers.moveTo) handlers.moveTo(''); }
        }));
      } else {
        moveMenu.append(new nw.MenuItem({ label: '未分组', enabled: false }));
      }
      moveMenu.append(new nw.MenuItem({ type: 'separator' }));
      handlers.groups.forEach(function (g) {
        moveMenu.append(new nw.MenuItem({
          label: g.name,
          enabled: g.id !== handlers.groupId,
          click: function () { if (handlers.moveTo) handlers.moveTo(g.id); }
        }));
      });
      menu.append(new nw.MenuItem({ label: '移动到分组', submenu: moveMenu }));
      menu.append(new nw.MenuItem({ type: 'separator' }));
    }
    menu.append(new nw.MenuItem({
      label: '删除',
      click: function () { if (handlers.remove) handlers.remove(); }
    }));
    return menu;
  }

  function showServerContextMenu(x, y, handlers) {
    if (typeof nw === 'undefined' || !nw.Menu || !nw.MenuItem) return;
    serverContextMenu = buildServerContextMenu(handlers);
    serverContextMenu.popup(x, y);
    return serverContextMenu;
  }

  var fileContextMenu = null;

  /* 远程文件列表的原生右键菜单；每次弹出前按当前选中项重建 */
  function buildFileContextMenu(handlers) {
    var menu = new nw.Menu();
    if (handlers.name) {
      menu.append(new nw.MenuItem({ label: handlers.name, enabled: false }));
      menu.append(new nw.MenuItem({ type: 'separator' }));
    }
    menu.append(new nw.MenuItem({
      label: '下载…',
      enabled: !handlers.busy,
      click: function () { if (handlers.download) handlers.download(); }
    }));
    menu.append(new nw.MenuItem({ type: 'separator' }));
    menu.append(new nw.MenuItem({
      label: '删除',
      enabled: !handlers.busy,
      click: function () { if (handlers.remove) handlers.remove(); }
    }));
    return menu;
  }

  function showFileContextMenu(x, y, handlers) {
    if (typeof nw === 'undefined' || !nw.Menu || !nw.MenuItem) return;
    fileContextMenu = buildFileContextMenu(handlers);
    fileContextMenu.popup(x, y);
    return fileContextMenu;
  }

  var localContextMenu = null;

  /* 本地文件列表的原生右键菜单；上传目标为右侧地址栏当前目录 */
  function buildLocalContextMenu(handlers) {
    var menu = new nw.Menu();
    if (handlers.name) {
      menu.append(new nw.MenuItem({ label: handlers.name, enabled: false }));
      menu.append(new nw.MenuItem({ type: 'separator' }));
    }
    menu.append(new nw.MenuItem({
      label: '上传',
      enabled: !handlers.busy,
      click: function () { if (handlers.upload) handlers.upload(); }
    }));
    menu.append(new nw.MenuItem({
      label: '上传文件夹…',
      enabled: !handlers.busy,
      click: function () { if (handlers.uploadFolder) handlers.uploadFolder(); }
    }));
    menu.append(new nw.MenuItem({ type: 'separator' }));
    menu.append(new nw.MenuItem({
      label: '在 Finder 里显示',
      enabled: !handlers.busy && !!handlers.showInFinder,
      click: function () { if (handlers.showInFinder) handlers.showInFinder(); }
    }));
    menu.append(new nw.MenuItem({
      label: '删除',
      enabled: !handlers.busy && !!handlers.remove,
      click: function () { if (handlers.remove) handlers.remove(); }
    }));
    return menu;
  }

  function showLocalContextMenu(x, y, handlers) {
    if (typeof nw === 'undefined' || !nw.Menu || !nw.MenuItem) return;
    localContextMenu = buildLocalContextMenu(handlers);
    localContextMenu.popup(x, y);
    return localContextMenu;
  }

  /* 菜单栏移除「文件 / 编辑 / 显示」后，仍以快捷键保留对应功能。
   * 文本框的撤销/重做/剪切/复制/粘贴/全选由 Chromium 原生快捷键提供，
   * 作用范围与原 editCommand 一致（仅可编辑元素）。 */
  function installMenuShortcuts() {
    document.addEventListener('keydown', function (ev) {
      var mod = isMac ? ev.metaKey : ev.ctrlKey;
      if (!mod || ev.altKey) return;
      var k = (ev.key || '').toLowerCase();
      if (k === 'q' && !ev.shiftKey) {
        ev.preventDefault();
        nw.App.quit();
      } else if (k === '.' && ev.shiftKey && scope.SFTPPrefs) {
        ev.preventDefault();
        scope.SFTPPrefs.toggle('local');
      }
    });
  }

  function appTitle() { return scope.AppTitle ? scope.AppTitle.get() : 'SFTP Desktop'; }

  var REPO_URL = (scope.AppTitle && scope.AppTitle.repoUrl) || 'https://github.com/hnzmdpan/sftp-desktop';

  /* 用系统默认浏览器打开项目仓库 */
  function openSource() {
    try {
      if (typeof nw !== 'undefined' && nw.Shell && nw.Shell.openExternal) {
        nw.Shell.openExternal(REPO_URL);
        return;
      }
    } catch (e) { /* 回退到系统命令 */ }
    try {
      var cp = require('child_process');
      var cmd = isMac ? 'open "' + REPO_URL + '"'
        : (process.platform === 'win32' ? 'cmd /c start "" "' + REPO_URL + '"' : 'xdg-open "' + REPO_URL + '"');
      cp.exec(cmd);
    } catch (e2) {
      window.open(REPO_URL, '_blank');
    }
  }

  /* 在系统文件管理器中打开图标缓存目录 */
  function openIconDir(dir) {
    if (!dir) return;
    try {
      if (typeof nw !== 'undefined' && nw.Shell && nw.Shell.openItem) {
        nw.Shell.openItem(dir);
        return;
      }
    } catch (e) { /* 回退到 showItemInFolder */ }
    try {
      if (typeof nw !== 'undefined' && nw.Shell && nw.Shell.showItemInFolder) {
        nw.Shell.showItemInFolder(dir);
        return;
      }
    } catch (e2) { /* 回退到系统命令 */ }
    try {
      var cp = require('child_process');
      var cmd = isMac ? 'open "' + dir + '"'
        : (process.platform === 'win32' ? 'explorer.exe "' + dir + '"' : 'xdg-open "' + dir + '"');
      cp.exec(cmd);
    } catch (e3) { /* 忽略 */ }
  }

  /* 「刷新图标icon」：强制从本机系统重新获取图标 -> 打开缓存目录 -> 提示重启 -> 退出 */
  var refreshingIcons = false;

  function refreshIcons() {
    if (refreshingIcons) return;
    refreshingIcons = true;
    var cache = scope.IconCache;

    function complete(ok, message) {
      refreshingIcons = false;
      var dir = (cache && cache.cacheDir) || '';
      if (dir) openIconDir(dir);
      window.alert(ok
        ? '刷新成功，请重启应用。\n\n图标缓存目录：' + dir
        : '图标刷新未成功：' + (message || '未知错误') +
          (dir ? '\n\n已打开图标缓存目录，请重启应用后重试。' : '\n\n请重启应用后重试。'));
      try { nw.App.quit(); } catch (e) { window.close(); }
    }

    if (!cache || typeof cache.refresh !== 'function') {
      complete(false, '图标缓存模块不可用');
      return;
    }
    cache.refresh(true, complete);
  }

  function buildHelpMenu() {
    var m = new nw.Menu();
    m.append(new nw.MenuItem({
      label: '关于...',
      click: openAbout
    }));
    m.append(new nw.MenuItem({ type: 'separator' }));
    m.append(new nw.MenuItem({
      label: '查看源代码',
      click: openSource
    }));
    m.append(new nw.MenuItem({ type: 'separator' }));
    m.append(new nw.MenuItem({
      label: '刷新图标icon',
      click: refreshIcons
    }));
    return m;
  }

  function buildDonateMenu() {
    var m = new nw.Menu();
    m.append(new nw.MenuItem({
      label: '捐赠',
      click: openDonate
    }));
    return m;
  }

  /* mac 要插到 Window 菜单之前；其它平台直接顺序追加 */
  function addMenuItem(menubar, item, at) {
    if (isMac) menubar.insert(item, at);
    else menubar.append(item);
  }

  function buildMenu() {
    var menubar = new nw.Menu({ type: 'menubar' });
    var insertAt;

    if (isMac) {
      // 生成 App / Edit / Window 三个系统内置菜单
      menubar.createMacBuiltin(appTitle());
      // 放到 Window 菜单之前（Mac builtin 共 3 项：App / Edit / Window）
      insertAt = Math.max(menubar.items.length - 1, 1);
    } else {
      // Windows / Linux 是窗口菜单栏：不显示「文件 / 编辑」，从「服务器」开始
      insertAt = 0;
    }

    var serverMenu = new nw.Menu();
    serverMenu.append(new nw.MenuItem({
      label: '添加服务器…',
      key: 'n',
      modifiers: modifier,
      click: openAddServer
    }));
    serverMenu.append(new nw.MenuItem({
      label: '编辑服务器…',
      click: function () {
        var id = scope.SFTPApp && scope.SFTPApp.getSelected && scope.SFTPApp.getSelected();
        if (id) openEditServer(id);
      }
    }));
    serverMenu.append(new nw.MenuItem({ type: 'separator' }));
    serverMenu.append(new nw.MenuItem({
      label: '刷新服务器列表',
      key: 'r',
      modifiers: modifier,
      click: function () {
        scope.dispatchEvent(new Event('sftp:servers-changed'));
      }
    }));

    addMenuItem(menubar, new nw.MenuItem({ label: '服务器', submenu: serverMenu }), insertAt);

    /* 「分组」菜单：分组管理（改名 / 删除） */
    var groupMenu = new nw.Menu();
    groupMenu.append(new nw.MenuItem({
      label: '分组管理…',
      click: openGroupManager
    }));
    addMenuItem(menubar, new nw.MenuItem({ label: '分组', submenu: groupMenu }), insertAt + 1);

    /* 「收藏夹」菜单：仅「收藏夹管理…」一项（添加入口在管理窗口右上角） */
    var favoritesMenuBar = new nw.Menu();
    favoritesMenuBar.append(new nw.MenuItem({
      label: '收藏夹管理…',
      click: openFavoritesManager
    }));
    addMenuItem(menubar, new nw.MenuItem({ label: '收藏夹', submenu: favoritesMenuBar }), insertAt + 2);

    /* 「显示」顶层菜单已移除：本地/远程隐藏文件仍由工具栏按钮与 Ctrl/Cmd+Shift+. 控制 */

    /* 「帮助」菜单：关于...（读取 version.txt 显示当前版本） */
    addMenuItem(menubar, new nw.MenuItem({ label: '帮助', submenu: buildHelpMenu() }), insertAt + 3);

    /* 「打赏」菜单：捐赠（支付宝收款码） */
    addMenuItem(menubar, new nw.MenuItem({ label: '打赏', submenu: buildDonateMenu() }), insertAt + 4);

    nw.Window.get().menu = menubar;
  }

  if (scope.AppTitle) scope.AppTitle.apply();
  if (typeof nw !== 'undefined' && nw.Menu && nw.MenuItem) {
    buildMenu();
    installMenuShortcuts();
  }

  scope.SFTPMenu = {
    openAddServer: openAddServer,
    openEditServer: openEditServer,
    refreshIcons: refreshIcons,
    openNewGroup: openNewGroup,
    openGroupManager: openGroupManager,
    openFavoritesManager: openFavoritesManager,
    openTagsEditor: openTagsEditor,
    openNewFavorite: openNewFavorite,
    buildFavoritesMenu: buildFavoritesMenu,
    showFavoritesMenu: showFavoritesMenu,
    showSidebarContextMenu: showSidebarContextMenu,
    buildSidebarContextMenu: buildSidebarContextMenu,
    showServerContextMenu: showServerContextMenu,
    buildServerContextMenu: buildServerContextMenu,
    showFileContextMenu: showFileContextMenu,
    buildFileContextMenu: buildFileContextMenu,
    showLocalContextMenu: showLocalContextMenu,
    buildLocalContextMenu: buildLocalContextMenu
  };
})(window);
