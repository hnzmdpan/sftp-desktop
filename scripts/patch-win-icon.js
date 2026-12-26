#!/usr/bin/env node
/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 给 Windows exe 写入应用图标与版本信息（纯 JS，跨平台，无需 wine / rcedit）
 *
 * 用法：node scripts/patch-win-icon.js <exePath> <icoPath> [version]
 *
 * 复用 printer desktop / vue-codec 项目随仓库携带的 resedit + pe-library：
 *   <project>/nw/vendor/node_modules/resedit/cjs
 * 可用 RESEDIT_DIR 或 NWJS_PROJECTS 覆盖搜索位置。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { createRequire } = require('module');

const exePath = process.argv[2];
const iconPath = process.argv[3];
const version = process.argv[4] || '0.1.0';
const APP_NAME = 'SFTP Dstktop - for Windows';

if (!exePath || !iconPath) {
  console.error('用法: patch-win-icon.js <exePath> <icoPath> [version]');
  process.exit(2);
}

function vendorDirs() {
  const env = process.env.NWJS_PROJECTS;
  const projects = env
    ? env.split(path.delimiter).filter(Boolean).map(p => path.resolve(p))
    : [
        path.join(os.homedir(), 'project', 'nwjs', 'printer desktop'),
        path.join(os.homedir(), 'project', 'hnzmdpan', 'vue-codec')
      ];
  const out = [];
  if (process.env.RESEDIT_DIR) out.push(path.resolve(process.env.RESEDIT_DIR));
  for (const p of projects) out.push(path.join(p, 'nw', 'vendor', 'node_modules'));
  return out;
}

function loadResEdit() {
  for (const dir of vendorDirs()) {
    if (!fs.existsSync(path.join(dir, 'resedit', 'package.json'))) continue;
    try {
      // createRequire 只需要一个基准路径来定位同级 node_modules，文件本身不必存在
      const req = createRequire(path.join(dir, 'package.json'));
      const { load } = req(req.resolve('resedit/cjs'));
      return load();
    } catch (e) {
      console.error('[patch-win-icon] 加载 resedit 失败（' + dir + '）：' + e.message);
    }
  }
  return Promise.resolve(null);
}

loadResEdit().then(RE => {
  if (!RE) {
    console.error('[patch-win-icon] 未找到 resedit，跳过 exe 图标替换');
    process.exit(2);
  }
  if (!fs.existsSync(exePath) || !fs.existsSync(iconPath)) {
    console.error('[patch-win-icon] 缺少 exe 或 ico 文件');
    process.exit(1);
  }

  const buf = fs.readFileSync(exePath);
  // nw.exe 可能带签名，忽略证书段读取（改写资源后原签名自然失效）
  const exe = RE.NtExecutable.from(buf, { ignoreCert: true });
  const res = RE.NtExecutableResource.from(exe);

  const iconFile = RE.Data.IconFile.from(fs.readFileSync(iconPath));
  const icons = iconFile.icons.map(i => i.data);
  // 把所有图标组统一换成同一套图标，覆盖任务栏/标题栏/资源管理器各入口
  const groups = RE.Resource.IconGroupEntry.fromEntries(res.entries);
  groups.forEach(g => {
    RE.Resource.IconGroupEntry.replaceIconsForResource(res.entries, g.id, g.lang, icons);
  });

  const vis = RE.Resource.VersionInfo.fromEntries(res.entries);
  const vi = vis[0];
  if (vi) {
    const lang = vi.getAllLanguagesForStringValues()[0] || { lang: 1033, codepage: 1200 };
    vi.setStringValues(lang, {
      CompanyName: 'hnzmdpan',
      FileDescription: APP_NAME + ' — SFTP client',
      FileVersion: version,
      InternalName: 'sftp-dektop',
      LegalCopyright: 'Copyright © hnzmdpan',
      OriginalFilename: path.basename(exePath),
      ProductName: APP_NAME,
      ProductVersion: version
    });
    vi.outputToResourceEntries(res.entries);
  }

  res.outputResource(exe);
  const out = Buffer.from(exe.generate());
  fs.writeFileSync(exePath, out);
  console.log('    已写入 exe 图标（' + icons.length + ' 个尺寸 / ' + groups.length + ' 个图标组）与版本信息 ' + version);
}).catch(e => {
  console.error('[patch-win-icon] 写入失败：' + (e && e.stack || e));
  process.exit(1);
});
