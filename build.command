#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# ============================================================
# SFTP Desktop —— 三平台一键打包
#
# 直接双击本文件即可；或在项目根目录执行：
#   ./build.command                 打 mac / win / linux 三个包
#   ./build.command mac             只打 macOS
#   ./build.command win             只打 Windows
#   ./build.command linux           只打 Linux
#   ./build.command --zip           三个包 + 额外把 macOS 也压成 zip
#   ./build.command --no-dmg        跳过 macOS dmg 生成（默认自动生成）
#
# 实际上依次执行以下三条命令（可按需单独运行）：
#   bash scripts/build.sh mac
#   bash scripts/build.sh win
#   bash scripts/build.sh linux
#
# 运行时由 scripts/find-nw.py 自动定位：只使用本项目 runtime/（可用 npm run install:nw:all 下载），
# 不依赖任何其他项目目录。
# 产物：dist/mac/SFTP Desktop - for Macos.app、dist/mac/SFTP Desktop - for Macos-<version>.dmg、
#       dist/win/<version>/、dist/linux/<version>/
#       （win / linux 输出目录名与可执行文件名均取 version.txt，zip 分别为 windows.<version>.zip / linux.<version>.zip）
# ============================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"

say()  { printf '\n\033[1;34m==>\033[0m %s\n' "$*"; }
ok()   { printf '  \033[0;32m✓\033[0m %s\n' "$*"; }
warn() { printf '  \033[0;33m!\033[0m %s\n' "$*" >&2; }
fail() { printf '  \033[0;31m✗\033[0m %s\n' "$*" >&2; }

# ---------- 参数 ----------
PLATFORMS=()
EXTRA=()
for arg in "$@"; do
  case "$arg" in
    mac|win|linux|all) PLATFORMS+=("$arg") ;;
    -h|--help)
      sed -n '2,25p' "$0" | sed 's/^# \{0,1\}//'
      exit 0 ;;
    *) EXTRA+=("$arg") ;;
  esac
done
if [ ${#PLATFORMS[@]} -eq 0 ]; then
  PLATFORMS=(mac win linux)
elif [ "${PLATFORMS[*]}" = "all" ]; then
  PLATFORMS=(mac win linux)
fi

# ---------- 前置检查 ----------
say "检查打包环境"
for cmd in node python3 rsync; do
  if command -v "$cmd" >/dev/null 2>&1; then
    ok "$cmd"
  else
    fail "缺少 ${cmd}，无法打包"
    exit 1
  fi
done
for f in LICENSE package.json index.html add-server.html about.html donate.html scripts/build.sh scripts/write-version.sh scripts/find-nw.py scripts/patch-win-icon.js scripts/obfuscate.js; do
  if [ ! -e "$f" ]; then
    fail "缺少项目文件 $f"
    exit 1
  fi
done
say "写入构建版本（当前系统时间 -> version.txt）"
bash scripts/write-version.sh
export BUILD_VERSION="$(cat version.txt)"
ok "项目文件齐全（版本 ${BUILD_VERSION}）"

say "定位三平台 NW.js 运行时"
RT_MAC=""; RT_WIN=""; RT_LINUX=""
for p in mac win linux; do
  found="$(python3 scripts/find-nw.py "$p" 2>/dev/null || true)"
  case "$p" in
    mac)   RT_MAC="$found" ;;
    win)   RT_WIN="$found" ;;
    linux) RT_LINUX="$found" ;;
  esac
  if [ -n "$found" ]; then
    ok "$p -> $found"
  else
    warn "$p -> 未找到（将跳过，可用 npm run install:nw:all 下载，或设 NWJS_DIR）"
  fi
done

# ---------- 三平台打包 ----------
FAILED=()
for p in "${PLATFORMS[@]}"; do
  case "$p" in
    mac)   target="mac"   rt="$RT_MAC" ;;
    win)   target="win"   rt="$RT_WIN" ;;
    linux) target="linux" rt="$RT_LINUX" ;;
  esac
  if [ -z "$rt" ] && [ -z "${NWJS_DIR:-}" ]; then
    warn "跳过 ${target}：没找到对应平台的运行时"
    FAILED+=("$target")
    continue
  fi
  say "打包 $target"
  if bash scripts/build.sh "$target" ${EXTRA[@]+"${EXTRA[@]}"}; then
    ok "$target 打包完成"
  else
    fail "$target 打包失败"
    FAILED+=("$target")
  fi
done

# ---------- 产物汇总 ----------
say "产物清单"
show() {
  local label="$1" path="$2"
  if [ -e "$path" ]; then
    printf '  %-10s %-8s %s\n' "$label" "$(du -sh "$path" | cut -f1)" "$path"
  else
    printf '  %-10s %-8s %s\n' "$label" "-" "未生成：$path"
  fi
}
VER="$(cat version.txt)"
show "macOS"    "dist/mac/SFTP Desktop - for Macos.app"
show "Mac dmg"  "dist/mac/SFTP Desktop - for Macos-$VER.dmg"
show "Windows"  "dist/win/$VER"
show "Win zip"  "dist/win/windows.$VER.zip"
show "Linux"    "dist/linux/$VER"
show "Linux zip" "dist/linux/linux.$VER.zip"

if [ -f "dist/mac/SFTP Desktop - for Macos.app/Contents/Info.plist" ]; then
  if codesign --verify --deep --strict "dist/mac/SFTP Desktop - for Macos.app" >/dev/null 2>&1; then
    ok "macOS ad-hoc 签名校验通过（首次打开若被 Gatekeeper 拦截，右键 → 打开）"
  else
    warn "macOS 签名校验有警告"
  fi
fi
if [ -f "dist/linux/$VER/install-desktop.sh" ]; then
  ok "Linux 图形图标：在目标机器执行 bash dist/linux/$VER/install-desktop.sh"
fi

if [ ${#FAILED[@]} -gt 0 ]; then
  say "以下平台未完成：${FAILED[*]}"
  exit 1
fi
say "打包全部完成"

# 双击运行时停留，方便查看结果
if [ -t 0 ]; then
  printf '\n按回车键关闭窗口...'
  read -r || true
fi
