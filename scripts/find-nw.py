#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
"""按平台定位 NW.js 运行时目录，供 scripts/build.sh 调用。

用法：python3 scripts/find-nw.py <mac|win|linux>
输出：运行时目录绝对路径（mac 为 nwjs.app）；找不到时 stdout 为空、退出码 1。

搜索顺序：
  1. 环境变量 NWJS_DIR（显式指定）
  2. 本项目 runtime/ 目录（向后兼容手工解压的方式）
  3. 参考项目（默认 ~/project/nwjs/printer desktop 与 ~/project/hnzmdpan/vue-codec，
     可用 NWJS_PROJECTS 以路径分隔符覆盖）里的 node_modules/nw/ 与 build-dist/.runtime-*/
"""
import glob
import os
import sys

KIND = sys.argv[1] if len(sys.argv) > 1 else ''
if KIND not in ('mac', 'win', 'linux'):
    sys.stderr.write('用法: find-nw.py <mac|win|linux>\n')
    sys.exit(2)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOME = os.path.expanduser('~')

DEFAULT_PROJECTS = [
    os.path.join(HOME, 'project', 'nwjs', 'printer desktop'),
    os.path.join(HOME, 'project', 'hnzmdpan', 'vue-codec'),
]

LOCAL_PATTERNS = {
    # 带版本号的目录优先（npm run install:nw 安装的），runtime/nwjs.app 为手工解压的兜底
    'mac': ['runtime/nwjs-sdk-v*-osx-*/nwjs.app', 'runtime/nwjs-v*-osx-*/nwjs.app', 'runtime/nwjs.app'],
    'win': ['runtime/nwjs-sdk-v*-win-*', 'runtime/nwjs-v*-win-*'],
    'linux': ['runtime/nwjs-sdk-v*-linux-*', 'runtime/nwjs-v*-linux-*'],
}

REF_PATTERNS = {
    'mac': [
        'node_modules/nw/nwjs-sdk-v*-osx-*/nwjs.app',
        'node_modules/nw/nwjs-v*-osx-*/nwjs.app',
    ],
    'win': [
        'build-dist/.runtime-win/nwjs-v*-win-*',
        'node_modules/nw/nwjs-v*-win-*',
        'node_modules/nw/nwjs-sdk-v*-win-*',
    ],
    'linux': [
        'build-dist/.runtime-linux/nwjs-v*-linux-*',
        'node_modules/nw/nwjs-v*-linux-*',
        'node_modules/nw/nwjs-sdk-v*-linux-*',
    ],
}


def is_runtime(kind, path):
    if kind == 'mac':
        return os.path.isfile(os.path.join(path, 'Contents', 'MacOS', 'nwjs'))
    if kind == 'win':
        return os.path.isfile(os.path.join(path, 'nw.exe'))
    return os.path.isfile(os.path.join(path, 'nw'))


def projects():
    env = os.environ.get('NWJS_PROJECTS')
    if env:
        return [os.path.expanduser(p) for p in env.split(os.pathsep) if p.strip()]
    return DEFAULT_PROJECTS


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
    if not hit:
        for proj in projects():
            hit = search(proj, REF_PATTERNS[KIND])
            if hit:
                break
    if hit:
        print(hit)
        return 0
    return 1


if __name__ == '__main__':
    sys.exit(main())
