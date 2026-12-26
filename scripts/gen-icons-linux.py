#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# 生成 Linux 版静态图标包（在目标 Linux 桌面上执行一次即可）
# 用法：python3 scripts/gen-icons-linux.py [--theme Adwaita] [--size 32]
# 依赖：python3-gi（PyGObject）+ GTK3，Debian/Ubuntu: apt install python3-gi gir1.2-gtk-3.0
#       Fedora: dnf install python3-gobject gtk3
# 原理：Gio.content_type_guess 把扩展名映射到 MIME 类型，Gio.content_type_get_icon
#       得到 Freedesktop 图标名（ThemedIcon），再由 Gtk.IconTheme 从当前图标主题里
#       load_icon 并导出 32x32 PNG。也就是 Nautilus/Files 里显示的同一套图标。
#       Linux 没有唯一「系统图标」，取决于用户选的图标主题，所以支持 --theme 分包：
#       icons/linux/<主题>/ ；不指定则写入 icons/linux/（通用包）。
#       运行时用 SFTP_ICON_THEME=<主题> 选择对应子目录，缺失会自动回退通用包。
# 输出：icons/linux/[<主题>/]_folder.png、_generic.png、ext_<扩展名>.png

import argparse
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LIST_FILE = os.path.join(ROOT, 'icons', 'extensions.txt')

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
    # 主题缺失时的通用兜底，与桌面环境显示未知类型时的行为一致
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
    ap.add_argument('--theme', help='图标主题名，写入 icons/linux/<主题>/，并与运行时 SFTP_ICON_THEME 对应')
    ap.add_argument('--size', type=int, default=32, help='图标边长，默认 32')
    args = ap.parse_args()

    if not Gtk.init_check([])[0]:
        sys.exit('无法连接显示服务（DISPLAY）。请在图形桌面上运行，或设置好 DISPLAY 后重试。')

    settings = Gtk.Settings.get_default()
    current_theme = settings.get_property('gtk-icon-theme-name') if settings else '(unknown)'
    print('当前 GTK 图标主题: %s' % current_theme)

    theme = Gtk.IconTheme.get_default()
    if args.theme:
        theme = Gtk.IconTheme.new()
        theme.set_custom_theme(args.theme)
        out_dir = os.path.join(ROOT, 'icons', 'linux', args.theme)
        print('使用指定主题: %s' % args.theme)
    else:
        out_dir = os.path.join(ROOT, 'icons', 'linux')
    os.makedirs(out_dir, exist_ok=True)

    with open(LIST_FILE, encoding='utf-8') as f:
        exts = [line.strip() for line in f if line.strip()]

    ok, fail = 0, []

    def save(names, filename):
        global ok
        pix, used = find_icon(theme, names, args.size)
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

    print('已生成 %d 个图标到 %s' % (ok, out_dir))
    if fail:
        print('以下 %d 项主题里没有可用图标（应用会自动回退到 _generic.png）:' % len(fail))
        print(', '.join(fail))
    if args.theme:
        print('运行时用 SFTP_ICON_THEME=%s 启用这套图标。' % args.theme)


if __name__ == '__main__':
    main()
