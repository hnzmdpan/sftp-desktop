/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 「关于...」对话框：显示打包构建时写入 version.txt 的版本（系统时间） */
(function () {
  'use strict';

  if (window.AppTitle) window.AppTitle.apply();
  var title = window.AppTitle ? window.AppTitle.get() : 'SFTP Desktop';
  document.title = '关于 ' + title;

  var nameEl = document.getElementById('aboutName');
  var versionEl = document.getElementById('aboutVersion');
  if (nameEl) nameEl.textContent = title;
  if (versionEl) {
    var ver = window.AppVersion ? window.AppVersion.get() : '';
    versionEl.textContent = ver || '未生成（请重新打包构建）';
  }

  var okBtn = document.getElementById('btnOk');
  if (okBtn) {
    okBtn.addEventListener('click', function () {
      try { nw.Window.get().close(); } catch (e) { window.close(); }
    });
  }
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' || e.key === 'Enter') {
      try { nw.Window.get().close(); } catch (err) { window.close(); }
    }
  });
})();
