#!/usr/bin/env node
/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 打包前混淆项目 JS 源码（只处理传入的临时应用目录，不改动工作区源文件）。
 * 用法：node scripts/obfuscate.js <stage/app.nw>
 *
 * 使用 terser 做 compress + mangle：
 * - 项目所有业务脚本均以 IIFE 封装，跨文件只通过 window/scope 上的显式属性通信，
 *   因此可安全启用顶层标识符混淆（mangle.toplevel）与顶层压缩（compress.toplevel）。
 * - 不处理 node_modules（第三方依赖）与 js/donate-qr.js（纯 base64 图片数据）。
 * - 优先从项目 node_modules 加载 terser，其次复用参考项目里的 terser。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

function loadTerser() {
  const candidates = [
    path.resolve(__dirname, '..', 'node_modules', 'terser'),
    path.join(os.homedir(), 'project', 'nwjs', 'printer desktop', 'node_modules', 'terser'),
  ];
  const envProjects = (process.env.NWJS_PROJECTS || '').split(path.delimiter).filter(Boolean);
  for (const p of envProjects) {
    candidates.push(path.join(path.expanduser(p), 'node_modules', 'terser'));
  }
  for (const p of candidates) {
    try {
      return require(p);
    } catch (e) { /* 继续找下一个 */ }
  }
  console.error('未找到 terser：请执行 npm i -D terser，或设置 NWJS_PROJECTS 指向含 terser 的项目');
  process.exit(1);
}

const dir = process.argv[2];
if (!dir || !fs.existsSync(dir)) {
  console.error('用法：node scripts/obfuscate.js <stage/app.nw>');
  process.exit(1);
}

const jsDir = path.join(dir, 'js');
if (!fs.existsSync(jsDir)) {
  console.error('未找到 js 目录：' + jsDir);
  process.exit(1);
}

const terser = loadTerser();
const SKIP = new Set(['donate-qr.js']);
const options = {
  compress: {
    passes: 2,
    toplevel: true,
    drop_debugger: true,
    drop_console: false,
    unsafe: false,
  },
  mangle: {
    toplevel: true,
    keep_fnames: false,
    keep_classnames: false,
  },
  format: {
    // 保留 /*! 开头的 MIT 版权/许可声明，其余注释全部删除
    comments: /^!/,
    ascii_only: true,
    beautify: false,
  },
  module: false,
};

const files = fs.readdirSync(jsDir).filter(f => f.endsWith('.js') && !SKIP.has(f)).sort();
let before = 0, after = 0;
(async () => {
  for (const name of files) {
    const file = path.join(jsDir, name);
    const src = fs.readFileSync(file, 'utf8');
    const res = await terser.minify(src, options);
    if (res.error) throw new Error(name + ': ' + res.error.message);
    if (!res.code) throw new Error(name + ': 混淆结果为空');
    fs.writeFileSync(file, res.code, 'utf8');
    before += Buffer.byteLength(src);
    after += Buffer.byteLength(res.code);
  }
  const pct = before ? ((1 - after / before) * 100).toFixed(1) : '0.0';
  console.log(`源码混淆: ${files.length} 个 JS 文件，${before} -> ${after} 字节（减少 ${pct}%）`);
})().catch(e => {
  console.error('源码混淆失败: ' + e.message);
  process.exit(1);
});
