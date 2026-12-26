#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
"""按平台定位 NW.js 运行时目录，供 scripts/build.sh 调用。

用法：python3 scripts/find-nw.py <mac|win|linux>
输出：运行时目录绝对路径（mac 为 nwjs.app）；找不到时 stdout 为空、退出码 1。

搜索顺序（只使用本项目自带的运行时，不依赖任何其他项目目录）：
  1. 环境变量 NWJS_DIR（显式指定）
  2. 本项目 runtime/ 目录（npm run install:nw* 安装或手工放入）
"""
import glob
import os
import sys

KIND = sys.argv[1] if len(sys.argv) > 1 else ''
if KIND not in ('mac', 'win', 'linux'):
    sys.stderr.write('用法: find-nw.py <mac|win|linux>\n')
    sys.exit(2)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

LOCAL_PATTERNS = {
    # 带版本号的目录优先（npm run install:nw 安装的），runtime/nwjs.app 为手工解压的兜底
    'mac': ['runtime/nwjs-sdk-v*-osx-*/nwjs.app', 'runtime/nwjs-v*-osx-*/nwjs.app', 'runtime/nwjs.app'],
    'win': ['runtime/nwjs-sdk-v*-win-*', 'runtime/nwjs-v*-win-*'],
    'linux': ['runtime/nwjs-sdk-v*-linux-*', 'runtime/nwjs-v*-linux-*'],
}


def is_runtime(kind, path):
    if kind == 'mac':
        return os.path.isfile(os.path.join(path, 'Contents', 'MacOS', 'nwjs'))
    if kind == 'win':
        return os.path.isfile(os.path.join(path, 'nw.exe'))
    return os.path.isfile(os.path.join(path, 'nw'))


def search(base, patterns):
    for pat in patterns:
        for p in sorted(glob.glob(os.path.join(base, pat))):
            if is_runtime(KIND, p):
                return os.path.abspath(p)
    return None


def main():
    env_dir = os.environ.get('NWJS_DIR')
    if env_dir and is_runtime(KIND, env_dir):
        print(os.path.abspath(env_dir))
        return 0

    hit = search(ROOT, LOCAL_PATTERNS[KIND])
    if hit:
        print(hit)
        return 0
    return 1


if __name__ == '__main__':
    sys.exit(main())
