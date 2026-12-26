// SPDX-License-Identifier: MIT
// Copyright (c) 2026 hnzmdpan
// Licensed under the MIT License. See LICENSE in the project root for details.
// 手动生成 macOS 版静态图标包到 icons/mac（开发期工具；应用运行时会自动向系统取图标到用户缓存目录）
// 用法：在项目根目录执行  swift scripts/gen-icons-mac.swift
// 实际导出逻辑见 assets/shell-icons.swift，与应用启动时共用同一份实现。

import Foundation

let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let task = Process()
task.executableURL = URL(fileURLWithPath: "/usr/bin/swift")
task.arguments = [
    root.appendingPathComponent("assets/shell-icons.swift").path,
    "-OutDir", root.appendingPathComponent("icons/mac").path,
    "-ExtensionsFile", root.appendingPathComponent("icons/extensions.txt").path
]
do {
    try task.run()
    task.waitUntilExit()
    exit(task.terminationStatus)
} catch {
    fputs("调用图标导出脚本失败: \(error)\n", stderr)
    exit(1)
}
