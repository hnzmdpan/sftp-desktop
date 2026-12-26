#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# 开发模式启动（SDK 版运行时，带 DevTools）
set -e
cd "$(dirname "$0")/.."

# 已有实例时直接激活现有窗口：否则 NW.js 会把命令行转发给旧实例后立刻退出，
# 终端只留下 "正在现有的浏览器会话中打开" 和一条 app.nw 的 ERROR，看起来像启动失败。
DATA_DIR="$HOME/Library/Application Support/sftp-dektop"
LOCK="$DATA_DIR/SingletonLock"
if [ -L "$LOCK" ]; then
  target=$(readlink "$LOCK" 2>/dev/null || true)
  pid="${target##*-}"
  if [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null; then
    echo "应用已在运行（PID ${pid}），已切换到现有窗口。"
    swift -e 'import AppKit
for a in NSRunningApplication.runningApplications(withBundleIdentifier: "io.nwjs.nwjs") { _ = a.activate(options: []) }' >/dev/null 2>&1 || true
    exit 0
  fi
fi

NW_BIN=""
for candidate in \
  runtime/nwjs-sdk-v*-osx-*/nwjs.app/Contents/MacOS/nwjs \
  runtime/nwjs.app/Contents/MacOS/nwjs; do
  if [ -x "$candidate" ]; then NW_BIN="$candidate"; break; fi
done
if [ -z "$NW_BIN" ]; then
  echo "未找到 NW.js 运行时，请把 nwjs.app 放到 runtime/ 目录下。" >&2
  exit 1
fi

echo "NW.js 运行时: $NW_BIN"
echo "启动项目: $(pwd)"
echo "提示：SDK 版会打印 'Cannot open .../app.nw' 的 ERROR，属正常现象，项目从目录加载，不影响启动。"
exec "$NW_BIN" --enable-logging=stderr "$(pwd)"
