#!/usr/bin/env node
/*!
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 hnzmdpan
 * Licensed under the MIT License. See LICENSE in the project root for details.
 */
/* 按平台下载并安装 NW.js 运行时到 runtime/，供 scripts/run.sh 与 scripts/build.sh 使用。
 *
 * 用法：
 *   npm run install:nw                 安装当前平台的 SDK 版运行时
 *   npm run install:nw:mac             安装 macOS (osx-arm64)
 *   npm run install:nw:win             安装 Windows (win-x64)
 *   npm run install:nw:linux           安装 Linux (linux-x64)
 *   npm run install:nw:all             一次安装三个平台
 *   node scripts/install-nw.js mac --version=0.121.0 --release --force
 *
 * 版本与平台目标在 package.json 的 nwjs 字段中配置。
 */
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, spawnSync } = require('child_process');

const ROOT = path.dirname(__dirname);
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const CFG = PKG.nwjs || {};
const TARGETS = CFG.targets || { mac: 'osx-arm64', win: 'win-x64', linux: 'linux-x64' };
const RUNTIME_DIR = path.join(ROOT, 'runtime');

const args = process.argv.slice(2);
let platform = '';
let version = CFG.version || '';
let sdk = CFG.sdk !== false;
let archOverride = '';
let force = false;
let dryRun = false;
let keepExtras = false;
let cleanOnly = false;

function usage() {
  console.log([
    '用法: node scripts/install-nw.js [mac|win|linux|all] [选项]',
    '  --version=x.y.z   覆盖 package.json 中的 nwjs.version',
    '  --arch=x64|arm64  覆盖目标架构（默认按 package.json nwjs.targets）',
    '  --sdk / --release SDK 版（带 DevTools，默认） / 正式版',
    '  --force           目标已存在时覆盖重装',
    '  --keep-extras     保留 SDK 附带的 chromedriver/nwjc 等开发工具（默认清理）',
    '  --clean-only      只清理已安装目录中的 SDK 附带开发工具，不下载',
    '  --dry-run         只打印计划，不下载',
    '  -h|--help         显示帮助',
  ].join('\n'));
  process.exit(0);
}

for (const a of args) {
  if (a === '-h' || a === '--help') usage();
  else if (a === '--sdk') sdk = true;
  else if (a === '--release') sdk = false;
  else if (a === '--force') force = true;
  else if (a === '--keep-extras') keepExtras = true;
  else if (a === '--clean-only') cleanOnly = true;
  else if (a === '--dry-run') dryRun = true;
  else if (a.startsWith('--version=')) version = a.slice('--version='.length);
  else if (a.startsWith('--arch=')) archOverride = a.slice('--arch='.length);
  else if (['mac', 'win', 'linux', 'all'].includes(a)) platform = a;
  else {
    console.error('未知参数: ' + a);
    usage();
  }
}

if (!version) {
  console.error('package.json 中缺少 nwjs.version，请用 --version=x.y.z 指定');
  process.exit(1);
}

const hostPlatform = os.platform() === 'darwin' ? 'mac' : os.platform() === 'win32' ? 'win' : 'linux';
const list = platform === 'all' ? ['mac', 'win', 'linux'] : [platform || hostPlatform];
const flavor = sdk ? 'sdk' : 'release';

function targetFor(kind) {
  const t = TARGETS[kind] || (kind === 'mac' ? 'osx-arm64' : kind === 'win' ? 'win-x64' : 'linux-x64');
  return archOverride ? t.replace(/-(arm64|x64|ia32)$/, '-' + archOverride) : t;
}

function isRuntime(kind, dir) {
  const bin = kind === 'mac' ? path.join(dir, 'nwjs.app', 'Contents', 'MacOS', 'nwjs')
    : kind === 'win' ? path.join(dir, 'nw.exe')
      : path.join(dir, 'nw');
  return fs.existsSync(bin);
}

function run(cmd, cmdArgs, opts) {
  return spawnSync(cmd, cmdArgs, Object.assign({ stdio: 'inherit' }, opts || {}));
}

function checkZip(zipPath) {
  // 优先 python3 校验 CRC，其次 unzip -t
  const py = spawnSync('python3', ['-c',
    'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); r=z.testzip(); sys.exit(1 if r else 0)', zipPath],
  { stdio: 'ignore' });
  if (py.status === 0) return true;
  const uz = spawnSync('unzip', ['-tq', zipPath], { stdio: 'ignore' });
  return uz.status === 0;
}

// 清理 SDK 压缩包附带的开发工具副本（本项目启动/打包用不到，mac 的 nwjs.app 内已自带运行库）
const EXTRAS_COMMON = ['chromedriver', 'chromedriver.exe', 'nwjc', 'nwjc.exe', 'minidump_stackwalk', 'minidump_stackwalk.exe'];
const EXTRAS_MAC = ['credits.html', 'libffmpeg.dylib', 'v8_context_snapshot.arm64.bin'];

function cleanExtras(kind, dir) {
  const names = EXTRAS_COMMON.concat(kind === 'mac' ? EXTRAS_MAC : []);
  let freed = 0;
  for (const name of names) {
    const p = path.join(dir, name);
    if (fs.existsSync(p)) {
      freed += fs.statSync(p).size;
      fs.rmSync(p, { force: true });
    }
  }
  if (freed) console.log(`    清理 SDK 附带开发工具 ${(freed / 1048576).toFixed(1)} MB（--keep-extras 可保留）`);
}

function extract(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  let res;
  if (process.platform === 'darwin') {
    // ditto 保留 macOS 符号链接与权限，unzip 会破坏 app bundle 结构
    res = run('ditto', ['-xk', zipPath, destDir]);
  } else if (process.platform === 'win32') {
    res = run('powershell', ['-NoProfile', '-Command',
      `Expand-Archive -LiteralPath '${zipPath}' -DestinationPath '${destDir}' -Force`]);
  } else {
    res = run('unzip', ['-q', '-o', zipPath, '-d', destDir]);
  }
  return res.status === 0;
}

async function download(url, dest) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const total = Number(res.headers.get('content-length')) || 0;
      const tmp = dest + '.part';
      const out = fs.createWriteStream(tmp);
      let got = 0;
      let lastPct = -1;
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        out.write(Buffer.from(value));
        got += value.length;
        if (total) {
          const pct = Math.floor(got * 100 / total);
          if (pct >= lastPct + 10 || pct === 100) {
            process.stdout.write(`\r    下载进度 ${pct}% (${(got / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB)`);
            lastPct = pct;
          }
        }
      }
      out.end();
      await new Promise((resolve, reject) => { out.on('finish', resolve); out.on('error', reject); });
      process.stdout.write('\n');
      if (total && got !== total) throw new Error(`下载不完整: ${got} / ${total}`);
      fs.renameSync(tmp, dest);
      return;
    } catch (e) {
      console.warn(`    第 ${attempt} 次下载失败: ${e.message}`);
      try { fs.unlinkSync(dest + '.part'); } catch (_) {}
      if (attempt === 3) throw e;
    }
  }
}

async function installOne(kind) {
  const target = targetFor(kind);
  const folder = `nwjs${sdk ? '-sdk' : ''}-v${version}-${target}`;
  const zipName = folder + '.zip';
  const dest = path.join(RUNTIME_DIR, folder);
  const urls = [
    `https://dl.nwjs.io/v${version}/${zipName}`,
    `https://dl.node-webkit.org/v${version}/${zipName}`,
  ];

  console.log(`\n==> [${kind}] ${folder}`);
  console.log(`    目标目录: ${dest}`);
  console.log(`    下载地址: ${urls[0]}`);
  if (dryRun) return;

  if (cleanOnly) {
    if (!fs.existsSync(dest) || !isRuntime(kind, dest)) {
      throw new Error(`未找到已安装的运行时: ${dest}`);
    }
    if (keepExtras) { console.log('    已指定 --keep-extras，无需清理'); return; }
    cleanExtras(kind, dest);
    console.log('    清理完成 ✓');
    return;
  }

  if (fs.existsSync(dest) && isRuntime(kind, dest)) {
    if (!force) {
      console.log('    已安装，跳过（加 --force 可覆盖重装）');
      return;
    }
    fs.rmSync(dest, { recursive: true, force: true });
  }
  fs.mkdirSync(RUNTIME_DIR, { recursive: true });
  const zipPath = path.join(RUNTIME_DIR, '.tmp-' + zipName);

  let ok = false;
  for (const url of urls) {
    try {
      await download(url, zipPath);
      ok = true;
      break;
    } catch (e) {
      console.warn(`    源不可用: ${url}`);
    }
  }
  if (!ok) throw new Error(`无法下载 ${zipName}`);

  if (!checkZip(zipPath)) {
    fs.unlinkSync(zipPath);
    throw new Error('zip 完整性校验失败');
  }
  console.log('    zip 完整性校验通过，解压中…');
  if (!extract(zipPath, RUNTIME_DIR)) {
    fs.unlinkSync(zipPath);
    throw new Error('解压失败');
  }
  fs.unlinkSync(zipPath);

  if (!isRuntime(kind, dest)) {
    throw new Error(`解压后未找到 ${kind} 运行时可执行文件: ${dest}`);
  }
  if (!keepExtras) cleanExtras(kind, dest);
  console.log('    完成 ✓');
}

(async () => {
  for (const kind of list) {
    await installOne(kind);
  }
  console.log('\n全部完成。可用 npm start 启动，或用 npm run build 打包。');

  if (!dryRun) {
    try {
      const found = execFileSync('python3', [path.join(__dirname, 'find-nw.py'), hostPlatform],
        { encoding: 'utf8' }).trim();
      if (found) console.log(`当前平台实际使用的运行时: ${found}`);
    } catch (_) {}
  }
})().catch(e => {
  console.error('\n安装失败: ' + e.message);
  process.exit(1);
});
