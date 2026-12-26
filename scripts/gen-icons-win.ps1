# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# 生成 Windows 版静态图标包（在 Windows 上执行一次即可）
# 用法：powershell -ExecutionPolicy Bypass -File scripts\gen-icons-win.ps1
# 依赖：Windows PowerShell 5.1 自带的 .NET System.Drawing，无需安装任何东西。
# 原理：shell32!SHGetFileInfo + SHGFI_USEFILEATTRIBUTES，按「文件属性 + 扩展名」向
#       Windows Shell 要资源管理器里显示的那个图标（含已注册文件类型的关联程序图标），
#       再导出成 32x32 带 alpha 的 PNG。与 macOS 版一样是「一次生成、运行时只读文件」，
#       所以 NW.js 运行时不需要任何原生模块或外部进程。
# 输出：icons/win/_folder.png、_generic.png、ext_<扩展名>.png（清单见 icons/extensions.txt）

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$listFile = Join-Path $root 'icons\extensions.txt'
$outDir = Join-Path $root 'icons\win'
if (-not (Test-Path $listFile)) { throw "缺少扩展名清单: $listFile" }
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class ShellIcon {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    public struct SHFILEINFO {
        public IntPtr hIcon;
        public int iIcon;
        public uint dwAttributes;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)] public string szDisplayName;
        [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)] public string szTypeName;
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr SHGetFileInfo(string pszPath, uint dwFileAttributes,
        ref SHFILEINFO psfi, uint cbFileInfo, uint uFlags);
    [DllImport("user32.dll")]
    public static extern bool DestroyIcon(IntPtr hIcon);

    const uint SHGFI_ICON = 0x100;
    const uint SHGFI_USEFILEATTRIBUTES = 0x10;   // 按文件名/属性取图标，不要求文件真实存在
    const uint SHGFI_LARGEICON = 0x0;            // 32x32
    const uint FILE_ATTRIBUTE_DIRECTORY = 0x10;
    const uint FILE_ATTRIBUTE_NORMAL = 0x80;

    // 把 shell 图标导出为 32x32 PNG（保留 alpha 通道）
    public static bool Export(string pseudoName, uint attr, string pngPath) {
        SHFILEINFO fi = new SHFILEINFO();
        uint cb = (uint)Marshal.SizeOf(typeof(SHFILEINFO));
        IntPtr res = SHGetFileInfo(pseudoName, attr, ref fi, cb,
            SHGFI_ICON | SHGFI_USEFILEATTRIBUTES | SHGFI_LARGEICON);
        if (res == IntPtr.Zero || fi.hIcon == IntPtr.Zero) return false;
        try {
            using (Icon icon = (Icon)Icon.FromHandle(fi.hIcon).Clone()) {
                using (Bitmap src = icon.ToBitmap()) {
                    Bitmap bmp = src;
                    bool scaled = false;
                    if (src.Width != 32 || src.Height != 32) {
                        bmp = new Bitmap(32, 32, PixelFormat.Format32bppArgb);
                        using (Graphics g = Graphics.FromImage(bmp)) {
                            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                            g.CompositingQuality = CompositingQuality.HighQuality;
                            g.DrawImage(src, new Rectangle(0, 0, 32, 32));
                        }
                        scaled = true;
                    }
                    try { bmp.Save(pngPath, ImageFormat.Png); }
                    finally { if (scaled) bmp.Dispose(); }
                }
            }
            return true;
        } finally { DestroyIcon(fi.hIcon); }
    }
}
'@

$exts = @(Get-Content -LiteralPath $listFile | Where-Object { $_.Trim() -ne '' } | ForEach-Object { $_.Trim() })
$ok = 0; $fail = @()

function Save-Icon([string]$pseudoName, [uint32]$attr, [string]$name) {
    $path = Join-Path $outDir $name
    if ([ShellIcon]::Export($pseudoName, $attr, $path)) { $script:ok++ }
    else { $script:fail += $name }
}

# 目录图标 / 无扩展名或未知类型的通用图标
Save-Icon 'folder' 0x10 '_folder.png'
Save-Icon 'file'   0x80 '_generic.png'

foreach ($e in $exts) {
    Save-Icon ("file." + $e) 0x80 ("ext_" + $e + ".png")
}

Write-Host ("已生成 {0} 个图标到 {1}" -f $ok, $outDir)
if ($fail.Count -gt 0) {
    Write-Host ("以下 {0} 项 shell 未返回图标（应用会自动回退到 _generic.png）:" -f $fail.Count)
    Write-Host ($fail -join ', ')
}
