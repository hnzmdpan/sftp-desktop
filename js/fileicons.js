/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 系统文件图标（PNG 包映射：文件 → 图标路径）
 * 默认内置包 icons/mac/（macOS Finder 图标，NSWorkspace + UTType 导出）；
 * Windows 启动时由 js/icon-cache.js 调用系统 Shell 按本机文件关联导出图标，
 * 缓存到 ~/.sftp-dektop/icons/ 后通过 setBase() 切换为该目录。
 * 命名规则一致：_folder.png / _generic.png / ext_<小写扩展名>.png，
 * 扩展名清单见 icons/extensions.txt，脚本见 assets/shell-icons.ps1 与 scripts/gen-icons-*。
 * 本地栏与远程栏共用同一套图标；运行时只做路径映射，不阻塞界面。
 * 回退链：当前 base 对应图标 → 当前 base _generic.png → icons/mac 对应图标 → icons/mac/_generic.png。
 */
(function (scope) {
  'use strict';

  var PF = (typeof process !== 'undefined' && process.platform) ? process.platform : '';
  var PLATFORM = PF === 'win32' ? 'win' : (PF === 'linux' ? 'linux' : 'mac');

  /* Linux 的图标由桌面主题决定，允许按主题分包：icons/linux/<主题名>/。
   * 主题名可用 SFTP_ICON_THEME（或 GTK_ICON_THEME）环境变量指定；不指定则用 icons/linux/。
   * 生成脚本用 --theme <名字> 生成对应子目录，缺失时会自动回退到通用包，不会显示破图。 */
  var THEME = '';
  if (PLATFORM === 'linux' && typeof process !== 'undefined' && process.env) {
    THEME = String(process.env.SFTP_ICON_THEME || process.env.GTK_ICON_THEME || '').trim();
    if (THEME && !/^[A-Za-z0-9._-]+$/.test(THEME)) THEME = '';
  }
  var BASE = THEME ? 'icons/linux/' + THEME + '/' : 'icons/' + PLATFORM + '/';

  var KNOWN = {};
  ('3gp 7z aac aep ai aif aiff alac amr ape apk app arw asc asm avi bash bat blend bmp bz2 c caf cc ' +
   'cer cfg cjs class clj cmd conf cpp cr2 crt css csv cxx dart db deb der diff dmg dng doc docx ' +
   'eps epub erl ex exe exs fcpxml fig fish flac flv gif go gpg gradle groovy gz h heic heif hpp hs ' +
   'htm html icns ico ini ipa ipynb iso jar java jpeg jpg js json jsx key kt kts less lnk lock log ' +
   'lua lz lzma m m2ts m4a m4v markdown md mid midi mjs mkv ml mm mobi mov mp3 mp4 mpeg mpg msi mts ' +
   'nef numbers odp ods odt ogg opus otf p12 pages patch pdf pem pfx php pkg pl plist png ppt pptx ' +
   'properties prproj ps1 psd py pyc pyo r rar raw rb rmvb rpm rs rtf s sass scala scss sh sig sit ' +
   'sitx sketch sql sqlite sqlite3 sum sv svelte svg swift tar tbz2 tex tgz tif tiff toml torrent ' +
   'ts tsx ttf txt txz url v vhd vob vue wav webloc webm webp wma wmv woff woff2 xd xls xlsx xml xz ' +
   'yaml yml zip zsh zst').split(' ').forEach(function (e) { KNOWN[e] = true; });

  /* key: dir: / file: / ext:<小写扩展名> */
  function keyFor(f) {
    if (!f) return 'file:';
    if (f.isDir) return 'dir:';
    var name = String(f.name || '');
    var dot = name.lastIndexOf('.');
    if (dot <= 0 || dot === name.length - 1) return 'file:'; // .bashrc 等隐藏文件按无扩展名处理
    return 'ext:' + name.slice(dot + 1).toLowerCase();
  }

  function iconFile(key) {
    if (key === 'dir:') return '_folder.png';
    if (key !== 'file:' && key.slice(0, 4) === 'ext:') {
      var ext = key.slice(4).toLowerCase();
      if (KNOWN[ext]) return 'ext_' + ext + '.png';
    }
    return '_generic.png';
  }

  function srcFor(f) { return BASE + iconFile(keyFor(f)); }

  /* 某个 key 的候选 src 列表：
   * 当前平台/主题包的具体图标 → 当前平台通用图标 →
   * macOS 图标包的具体图标（跨平台兜底，保证文件夹与各扩展名有区分）→ macOS 通用图标（最终保底） */
  function candidates(key) {
    var file = iconFile(key);
    var bases = [BASE];
    if (PLATFORM === 'linux' && THEME) bases.push('icons/linux/');
    var out = [];
    function add(p) { if (out.indexOf(p) < 0) out.push(p); }
    bases.forEach(function (b) { add(b + file); });
    bases.forEach(function (b) { add(b + '_generic.png'); });
    add('icons/mac/' + file);
    add('icons/mac/_generic.png');
    return out;
  }

  /* 表格渲染后调用：同步给每个 <img class="file-icon" data-icon-key> 设置系统图标 */
  function decorate(root) {
    if (!root || !root.querySelectorAll) return;
    var nodes = root.querySelectorAll('img.file-icon[data-icon-key]');
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      if (!n.getAttribute) continue;
      var chain = candidates(n.getAttribute('data-icon-key') || 'file:');
      var cur = n.getAttribute('src');
      if (!cur || chain.indexOf(cur) < 0) n.setAttribute('src', chain[0]);
      if (n.addEventListener && !n.dataset.iconFallback) {
        n.dataset.iconFallback = '1';
        n.addEventListener('error', function () {
          var list = candidates(this.getAttribute('data-icon-key') || 'file:');
          var step = (parseInt(this.dataset.iconStep || '0', 10) || 0) + 1;
          if (step < list.length) {
            this.dataset.iconStep = String(step);
            this.setAttribute('src', list[step]);
          }
        });
      }
    }
  }

  function setBase(next) {
    if (!next) return;
    BASE = String(next);
    if (BASE.charAt(BASE.length - 1) !== '/') BASE += '/';
    scope.FileIcons.base = BASE;
  }

  scope.FileIcons = {
    platform: PLATFORM,
    theme: THEME,
    base: BASE,
    setBase: setBase,
    keyFor: keyFor,
    iconFile: iconFile,
    srcFor: srcFor,
    candidates: candidates,
    decorate: decorate,
    /* 强制重新解析（切换主题目录后调用） */
    refresh: function () {
      if (typeof document === 'undefined') return;
      var nodes = document.querySelectorAll('img.file-icon[data-icon-key]');
      for (var i = 0; i < nodes.length; i++) {
        nodes[i].dataset.iconStep = '0';
        nodes[i].setAttribute('src', candidates(nodes[i].getAttribute('data-icon-key') || 'file:')[0]);
      }
    }
  };
})(window);
