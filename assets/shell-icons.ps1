# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# 由应用启动时调用：从 Windows Shell 按文件关联导出系统图标到用户缓存目录。
# 用法：powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File assets\shell-icons.ps1 -OutDir <目录>
# 原理：shell32!SHGetFileInfo + SHGFI_USEFILEATTRIBUTES，按「文件属性 + 扩展名」向
#       Windows Shell 要资源管理器里显示的那个图标（跟随本机已安装程序的文件关联），
#       导出成 32x32 带 alpha 的 PNG。仅在缓存缺失或过期时执行一次，平时只读缓存。

param(
    [Parameter(Mandatory = $true)][string]$OutDir,
    [string]$ExtensionsFile = ''
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $ExtensionsFile) { $ExtensionsFile = Join-Path $root 'icons\extensions.txt' }
if (-not (Test-Path -LiteralPath $ExtensionsFile)) { throw "缺少扩展名清单: $ExtensionsFile" }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public class ShellIconCache {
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

$exts = @(Get-Content -LiteralPath $ExtensionsFile | Where-Object { $_.Trim() -ne '' } | ForEach-Object { $_.Trim() })
$ok = 0; $fail = @()

function Save-Icon([string]$pseudoName, [uint32]$attr, [string]$name) {
    $path = Join-Path $OutDir $name
    if ([ShellIconCache]::Export($pseudoName, $attr, $path)) { $script:ok++ }
    else { $script:fail += $name }
}

# 目录图标 / 无扩展名或未知类型的通用图标
Save-Icon 'folder' 0x10 '_folder.png'
Save-Icon 'file'   0x80 '_generic.png'

foreach ($e in $exts) {
    Save-Icon ("file." + $e) 0x80 ("ext_" + $e + ".png")
}

# 写入生成时间，供应用判断缓存是否过期
[System.IO.File]::WriteAllText((Join-Path $OutDir '.generated'), (Get-Date).ToUniversalTime().ToString('o'))

Write-Host ("已生成 {0} 个系统图标到 {1}" -f $ok, $OutDir)
if ($fail.Count -gt 0) {
    Write-Host ("以下 {0} 项 shell 未返回图标:" -f $fail.Count)
    Write-Host ($fail -join ', ')
}
