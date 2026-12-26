# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# 把 assets/app-icon.ico 写进 NW.js 的 exe 资源，替换任务栏 / 窗口左上角 / 资源管理器的图标
# 用法（在 Windows 打包机上）：powershell -ExecutionPolicy Bypass -File set-icon.ps1
#   或：powershell -ExecutionPolicy Bypass -File scripts\set-win-icon.ps1 -Exe <nw.exe 路径> -Ico <图标.ico>
# 只需在打包时执行一次；不依赖 Resource Hacker / rcedit 等第三方工具。
# 原理：ICO 里的每张图写成一个 RT_ICON 资源，再构造 RT_GROUP_ICON 目录指向它们，
#       这正是 Windows 从 exe 里取任务栏与标题栏图标的方式。

param(
    [string]$Exe = '',
    [string]$Ico = ''
)
$ErrorActionPreference = 'Stop'

if ($Ico -eq '') {
    $candidates = @(
        (Join-Path $PSScriptRoot 'app-icon.ico'),
        (Join-Path $PSScriptRoot 'assets\app-icon.ico'),
        (Join-Path (Split-Path -Parent $PSScriptRoot) 'assets\app-icon.ico')
    )
    foreach ($c in $candidates) { if (Test-Path $c) { $Ico = $c; break } }
}
if ($Ico -eq '' -or -not (Test-Path $Ico)) { throw "找不到 app-icon.ico，请用 -Ico 指定。" }

if ($Exe -eq '') {
    $exes = @(Get-ChildItem -Path $PSScriptRoot -Filter '*.exe' -File -ErrorAction SilentlyContinue |
              Where-Object { $_.Name -like '*SFTP*' -or $_.Name -eq 'nw.exe' })
    if ($exes.Count -gt 0) { $Exe = $exes[0].FullName }
}
if ($Exe -eq '' -or -not (Test-Path $Exe)) { throw "找不到 nw.exe，请用 -Exe 指定。" }

Add-Type -TypeDefinition @'
using System;
using System.IO;
using System.Runtime.InteropServices;

public static class IconResource {
    [DllImport("kernel32.dll", EntryPoint = "BeginUpdateResourceW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr BeginUpdateResource(string file, bool deleteExisting);
    [DllImport("kernel32.dll", EntryPoint = "UpdateResourceW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool UpdateResource(IntPtr h, IntPtr type, IntPtr name, ushort lang, byte[] data, uint size);
    [DllImport("kernel32.dll", EntryPoint = "EndUpdateResourceW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool EndUpdateResource(IntPtr h, bool discard);

    public static void Apply(string exe, string ico) {
        byte[] all = File.ReadAllBytes(ico);
        if (all.Length < 6) throw new Exception("ICO 文件太小");
        using (var ms = new MemoryStream(all))
        using (var br = new BinaryReader(ms)) {
            ushort reserved = br.ReadUInt16(), type = br.ReadUInt16(), count = br.ReadUInt16();
            if (reserved != 0 || type != 1 || count == 0) throw new Exception("不是合法的 ICO 文件");

            var w = new byte[count]; var h = new byte[count];
            var planes = new ushort[count]; var bits = new ushort[count];
            var sizes = new uint[count]; var images = new byte[count][];
            for (int i = 0; i < count; i++) {
                w[i] = br.ReadByte(); h[i] = br.ReadByte();
                br.ReadByte(); br.ReadByte();
                planes[i] = br.ReadUInt16(); bits[i] = br.ReadUInt16();
                sizes[i] = br.ReadUInt32();
                uint off = br.ReadUInt32();
                if (off + sizes[i] > all.Length) throw new Exception("ICO 条目越界");
                images[i] = new byte[sizes[i]];
                Array.Copy(all, (int)off, images[i], 0, (int)sizes[i]);
            }

            IntPtr handle = BeginUpdateResource(exe, false);
            if (handle == IntPtr.Zero) throw new Exception("BeginUpdateResource 失败: " + Marshal.GetLastWin32Error());
            bool done = false;
            try {
                for (int i = 0; i < count; i++) {
                    if (!UpdateResource(handle, new IntPtr(3), new IntPtr(i + 1), 0x0409,
                                         images[i], sizes[i]))
                        throw new Exception("写入 RT_ICON 失败: " + Marshal.GetLastWin32Error());
                }
                using (var gms = new MemoryStream())
                using (var gw = new BinaryWriter(gms)) {
                    gw.Write((ushort)0); gw.Write((ushort)1); gw.Write((ushort)count);
                    for (int i = 0; i < count; i++) {
                        gw.Write(w[i]); gw.Write(h[i]);
                        gw.Write((byte)0); gw.Write((byte)0);
                        gw.Write(planes[i]); gw.Write(bits[i]);
                        gw.Write(sizes[i]);
                        gw.Write((ushort)(i + 1));
                    }
                    gw.Flush();
                    byte[] grp = gms.ToArray();
                    if (!UpdateResource(handle, new IntPtr(14), new IntPtr(1), 0x0409,
                                         grp, (uint)grp.Length))
                        throw new Exception("写入 RT_GROUP_ICON 失败: " + Marshal.GetLastWin32Error());
                }
                done = true;
            } finally {
                if (!EndUpdateResource(handle, !done))
                    throw new Exception("EndUpdateResource 失败: " + Marshal.GetLastWin32Error());
            }
        }
    }
}
'@

[IconResource]::Apply($Exe, $Ico)
Write-Host ("已把 {0} 写入 {1} 的图标资源" -f $Ico, $Exe)
