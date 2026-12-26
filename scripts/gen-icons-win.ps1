# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# 手动生成 Windows 版静态图标包到 icons/win（开发期工具；应用运行时会自动向系统取图标到用户缓存目录）
# 用法：powershell -ExecutionPolicy Bypass -File scripts\gen-icons-win.ps1
# 实际导出逻辑见 assets/shell-icons.ps1，与应用启动时共用同一份实现。

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
& (Join-Path $root 'assets\shell-icons.ps1') -OutDir (Join-Path $root 'icons\win') -ExtensionsFile (Join-Path $root 'icons\extensions.txt')
