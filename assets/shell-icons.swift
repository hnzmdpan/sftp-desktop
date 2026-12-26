// SPDX-License-Identifier: MIT
// Copyright (c) 2026 hnzmdpan
// Licensed under the MIT License. See LICENSE in the project root for details.
// 由应用启动时调用：从 macOS Finder / NSWorkspace 按系统类型导出图标到用户缓存目录。
// 用法：swift shell-icons.swift -OutDir <目录> [-ExtensionsFile <清单>]
// 原理：UniformTypeIdentifiers/UTType 把扩展名映射到系统类型，NSWorkspace 取 Finder 显示的图标，
//       再用 NSBitmapImageRep 导出 32x32 带 alpha 的 PNG。

import AppKit
import UniformTypeIdentifiers
import Foundation

func option(_ name: String) -> String? {
    let args = CommandLine.arguments
    guard let i = args.firstIndex(of: name), i + 1 < args.count else { return nil }
    return args[i + 1]
}

let outDir = URL(fileURLWithPath: option("-OutDir") ?? "")
let extArg = option("-ExtensionsFile")
let listFile = extArg.map { URL(fileURLWithPath: $0) }
    ?? outDir.deletingLastPathComponent().appendingPathComponent("extensions.txt")

try? FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)

guard let raw = try? String(contentsOf: listFile, encoding: .utf8) else {
    fputs("缺少扩展名清单: \(listFile.path)\n", stderr)
    exit(1)
}
let exts = raw.split(separator: "\n")
    .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
    .filter { !$0.isEmpty }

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

// 写入生成时间，供应用判断缓存是否过期
let stamp = ISO8601DateFormatter().string(from: Date())
try? stamp.write(to: outDir.appendingPathComponent(".generated"), atomically: true, encoding: .utf8)

print("已生成 \(ok) 个图标到 \(outDir.path)")
if !fail.isEmpty { print("失败 \(fail.count) 项: " + fail.joined(separator: ", ")) }
