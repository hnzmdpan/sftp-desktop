#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# 打包构建时把当前系统时间写入根目录 version.txt，作为应用版本号随包分发
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VERSION="$(date '+%Y%m%d.%H%M%S')"
printf '%s\n' "$VERSION" > "$ROOT/version.txt"
printf '    当前版本（构建时间）: %s\n' "$VERSION"
