/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 「打赏 → 捐赠」窗口：支付宝 / 微信收款码（base64 内嵌）+ 打赏文字 */
(function () {
  'use strict';

  var alipay = document.getElementById('alipayQr');
  if (alipay && window.DONATE_ALIPAY_QR_DATA) alipay.src = window.DONATE_ALIPAY_QR_DATA;

  var wechat = document.getElementById('wechatQr');
  var placeholder = document.getElementById('wechatPlaceholder');
  if (wechat && window.DONATE_WECHAT_QR_DATA) {
    wechat.src = window.DONATE_WECHAT_QR_DATA;
    wechat.classList.remove('hidden');
    if (placeholder) placeholder.classList.add('hidden');
  }

  function close() {
    try { nw.Window.get().close(); } catch (e) { window.close(); }
  }

  var btn = document.getElementById('btnClose');
  if (btn) btn.addEventListener('click', close);
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' || e.key === 'Enter') close();
  });
})();
