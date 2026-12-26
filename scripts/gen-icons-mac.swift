// SPDX-License-Identifier: MIT
// Copyright (c) 2026 hnzmdpan
// Licensed under the MIT License. See LICENSE in the project root for details.
// 重新生成 macOS 版静态图标包（开发期工具，应用运行时不会调用它）
// 用法：在项目根目录执行  swift scripts/gen-icons-mac.swift
// 原理：UniformTypeIdentifiers/UTType 把扩展名映射到系统类型，NSWorkspace 取 Finder 显示的图标，
//       再用 NSBitmapImageRep 导出 32x32 带 alpha 的 PNG。
// 输出：icons/mac/_folder.png、_generic.png、ext_<扩展名>.png（清单见 icons/extensions.txt）
// 说明：现有 icons/mac/ 已用本方式生成（204 个），此脚本用于系统升级后刷新或核对。
//       与 Windows/Linux 生成器一样，只在开发机上跑一次；运行时只读 PNG，不启动任何外部进程。

import AppKit
import UniformTypeIdentifiers

let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
let listFile = root.appendingPathComponent("icons/extensions.txt")
let outDir = root.appendingPathComponent("icons/mac")
try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

guard let raw = try? String(contentsOf: listFile, encoding: .utf8) else {
    fatalError("缺少扩展名清单: \(listFile.path)")
}
let exts = raw.split(separator: "\n").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }

let size: CGFloat = 32

func pngData(_ image: NSImage) -> Data? {
    guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size), pixelsHigh: Int(size),
                                     bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
                                     colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
    rep.size = NSSize(width: size, height: size)
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    image.draw(in: NSRect(x: 0, y: 0, width: size, height: size), from: .zero,
               operation: .sourceOver, fraction: 1.0)
    NSGraphicsContext.restoreGraphicsState()
    return rep.representation(using: .png, properties: [:])
}

func icon(forExtension ext: String) -> NSImage {
    if #available(macOS 11.0, *), let t = UTType(filenameExtension: ext) {
        return NSWorkspace.shared.icon(for: t)
    }
    return NSWorkspace.shared.icon(forFileType: "public.data")
}

func save(_ image: NSImage, _ name: String) -> Bool {
    guard let data = pngData(image) else { return false }
    do {
        try data.write(to: outDir.appendingPathComponent(name))
        return true
    } catch { return false }
}

var ok = 0
var fail: [String] = []

func emit(_ image: NSImage, _ name: String) {
    if save(image, name) { ok += 1 } else { fail.append(name) }
}

if #available(macOS 11.0, *) {
    emit(NSWorkspace.shared.icon(for: .folder), "_folder.png")
    emit(NSWorkspace.shared.icon(for: .data), "_generic.png")
} else {
    emit(NSWorkspace.shared.icon(forFileType: "public.folder"), "_folder.png")
    emit(NSWorkspace.shared.icon(forFileType: "public.data"), "_generic.png")
}
for ext in exts { emit(icon(forExtension: ext), "ext_\(ext).png") }

print("已生成 \(ok) 个图标到 \(outDir.path)")
if !fail.isEmpty { print("失败 \(fail.count) 项: " + fail.joined(separator: ", ")) }
