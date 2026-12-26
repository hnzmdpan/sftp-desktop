#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# 由应用启动时调用：从 Linux 当前图标主题导出图标到用户缓存目录。
# 用法：python3 shell-icons.py --out-dir <目录> [--extensions-file <清单>] [--theme <主题名>]
# 依赖：python3-gi（PyGObject）+ GTK3。
# 原理：Gio.content_type_guess 把扩展名映射到 MIME 类型，Gio.content_type_get_icon
#       得到 Freedesktop 图标名，再由 Gtk.IconTheme 从当前主题导出 32x32 PNG。

import argparse
import datetime
import os
import sys

try:
    import gi
    gi.require_version('Gtk', '3.0')
    from gi.repository import Gtk, Gio, GdkPixbuf
except Exception as exc:
    sys.exit('缺少 PyGObject/GTK3：请先安装 python3-gi 与 gir1.2-gtk-3.0\n' + str(exc))


def icon_names_for(ext):
    """扩展名 → 图标名候选列表（按优先级）"""
    content_type, _ = Gio.content_type_guess('file.' + ext, None)
    icon = Gio.content_type_get_icon(content_type)
    names = list(icon.get_names()) if hasattr(icon, 'get_names') else []
    names += ['text-x-generic', 'application-x-generic', 'text-plain']
    return content_type, names


def find_icon(theme, names, size):
    for name in names:
        info = theme.lookup_icon(name, size, 0)
        if info is None:
            continue
        try:
            pix = info.load_icon()
        except Exception:
            continue
        if pix is not None:
            return pix, name
    return None, None


def save_png(pix, path, size):
    if pix.get_width() != size or pix.get_height() != size:
        pix = pix.scale_simple(size, size, GdkPixbuf.InterpType.BILINEAR)
    pix.savev(path, 'png', [], [])


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out-dir', required=True, help='图标输出目录')
    ap.add_argument('--extensions-file', default='', help='扩展名清单路径')
    ap.add_argument('--theme', default='', help='图标主题名（默认当前桌面主题）')
    ap.add_argument('--size', type=int, default=32, help='图标边长，默认 32')
    args = ap.parse_args()

    if not Gtk.init_check([])[0]:
        sys.exit('无法连接显示服务（DISPLAY）。请在图形桌面上运行，或设置好 DISPLAY 后重试。')

    theme = Gtk.IconTheme.get_default()
    if args.theme:
        theme = Gtk.IconTheme.new()
        theme.set_custom_theme(args.theme)

    out_dir = args.out_dir
    os.makedirs(out_dir, exist_ok=True)
    list_file = args.extensions_file or os.path.join(
        os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'icons', 'extensions.txt')
    with open(list_file, encoding='utf-8') as f:
        exts = [line.strip() for line in f if line.strip()]

    ok, fail = 0, []

    def save(names, filename):
        nonlocal ok
        pix, _ = find_icon(theme, names, args.size)
        if pix is None:
            fail.append(filename)
            return
        save_png(pix, os.path.join(out_dir, filename), args.size)
        ok += 1

    save(['folder'], '_folder.png')
    save(['text-x-generic', 'application-x-generic'], '_generic.png')
    for ext in exts:
        _, names = icon_names_for(ext)
        save(names, 'ext_%s.png' % ext)

    # 写入生成时间，供应用判断缓存是否过期
    with open(os.path.join(out_dir, '.generated'), 'w', encoding='utf-8') as f:
        f.write(datetime.datetime.now(datetime.timezone.utc).isoformat())

    print('已生成 %d 个图标到 %s' % (ok, out_dir))
    if fail:
        print('以下 %d 项主题里没有可用图标:' % len(fail))
        print(', '.join(fail))


if __name__ == '__main__':
    main()
