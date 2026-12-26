#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# 手动生成 Linux 版静态图标包（开发期工具；应用运行时会自动向系统取图标到用户缓存目录）
# 用法：python3 scripts/gen-icons-linux.py [--theme Adwaita] [--size 32]
# 实际导出逻辑见 assets/shell-icons.py，与应用启动时共用同一份实现。
# 依赖：python3-gi（PyGObject）+ GTK3，Debian/Ubuntu: apt install python3-gi gir1.2-gtk-3.0
#       Fedora: dnf install python3-gobject gtk3

import argparse
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--theme', help='图标主题名，写入 icons/linux/<主题>/')
    ap.add_argument('--size', type=int, default=32, help='图标边长，默认 32')
    args = ap.parse_args()

    out_dir = os.path.join(ROOT, 'icons', 'linux')
    if args.theme:
        out_dir = os.path.join(out_dir, args.theme)
    cmd = [
        sys.executable, os.path.join(ROOT, 'assets', 'shell-icons.py'),
        '--out-dir', out_dir,
        '--extensions-file', os.path.join(ROOT, 'icons', 'extensions.txt'),
        '--size', str(args.size)
    ]
    if args.theme:
        cmd += ['--theme', args.theme]
    sys.exit(subprocess.call(cmd))


if __name__ == '__main__':
    main()
