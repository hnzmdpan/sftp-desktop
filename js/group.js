/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 新建分组弹窗：分组名必填、不可重名 */
(function () {
  'use strict';

  var $ = function (id) { return document.getElementById(id); };
  var input = $('groupName');
  var row = $('row-name');
  var err = $('err-name');
  var saving = false;

  function setError(msg) {
    err.textContent = msg || '';
    row.classList.toggle('invalid', !!msg);
  }

  function close() {
    try {
      if (typeof nw !== 'undefined' && nw.Window) nw.Window.get().close();
    } catch (e) { /* 非 NW.js 环境 */ }
  }

  function submit(ev) {
    if (ev) ev.preventDefault();
    if (saving) return;
    var name = String(input.value || '').trim();
    if (!name) {
      setError('请输入分组名');
      input.focus();
      return;
    }
    if (name.length > 40) {
      setError('分组名不能超过 40 个字符');
      input.focus();
      return;
    }
    var exists = (GroupStore.list() || []).some(function (g) { return g.name === name; });
    if (exists) {
      setError('分组名已存在，请换一个');
      input.focus();
      return;
    }
    setError('');
    saving = true;
    GroupStore.add({ name: name });
    GroupStore.notifyChanged();
    close();
  }

  input.addEventListener('input', function () { setError(''); });
  $('form').addEventListener('submit', submit);
  $('btnCancel').addEventListener('click', close);
  document.addEventListener('keydown', function (ev) {
    if (ev.key === 'Escape') close();
  });
  input.focus();
})();
