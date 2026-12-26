#!/usr/bin/env python3
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# 生成应用图标资源（设计稿 + 三种平台格式），开发期跑一次即可
# 用法：python3 scripts/gen-app-icon.py
# 依赖：Pillow（python3 -m pip install Pillow）；macOS 的 .icns 需要系统自带 iconutil
# 输出：
#   assets/app-icon.svg    可编辑矢量设计稿
#   assets/app-icon.png    512x512，Linux 桌面图标 / NW.js window.icon
#   assets/app-icon.ico    含 16~256 多尺寸，Windows 任务栏与窗口左上角图标
#   assets/app-icon.icns   含 16~1024 多尺寸，macOS Dock / 访达 / 关于窗口

import io
import os
import shutil
import struct
import subprocess
import sys

try:
    from PIL import Image, ImageDraw, ImageFont
except ImportError:
    sys.exit('缺少 Pillow：python3 -m pip install Pillow')

try:
    import numpy as np
except ImportError:
    np = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ASSETS = os.path.join(ROOT, 'assets')
ICONSET = os.path.join(ASSETS, 'app-icon.iconset')
S = 1024

# 设计：蓝紫渐变圆角方块 + 白色粗圆体 sftp + 上下双向箭头（传上/传下）
TOP = (104, 140, 255)
BOTTOM = (38, 54, 168)
FONT_CANDIDATES = [
    '/System/Library/Fonts/Supplemental/Arial Rounded Bold.ttf',
    '/System/Library/Fonts/Supplemental/Arial Black.ttf',
    '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
    'C:\\Windows\\Fonts\\arialbd.ttf',
]


def gradient():
    if np is not None:
        t = np.linspace(0.0, 1.0, S, dtype=np.float64)[:, None, None]
        a = np.array(TOP, dtype=np.float64)[None, None, :]
        b = np.array(BOTTOM, dtype=np.float64)[None, None, :]
        rgb = np.repeat(a * (1 - t) + b * t, S, axis=1)
        alpha = np.full((S, S, 1), 255.0)
        arr = np.concatenate([rgb, alpha], axis=2).astype(np.uint8)
        return Image.fromarray(arr, 'RGBA')
    im = Image.new('RGBA', (S, S))
    px = im.load()
    for y in range(S):
        t = y / (S - 1)
        c = tuple(int(TOP[i] + (BOTTOM[i] - TOP[i]) * t) for i in range(3)) + (255,)
        for x in range(S):
            px[x, y] = c
    return im


def rounded_mask():
    m = Image.new('L', (S, S), 0)
    ImageDraw.Draw(m).rounded_rectangle([48, 48, 976, 976], radius=224, fill=255)
    return m


def pick_font(draw, max_width):
    for path in FONT_CANDIDATES:
        if not os.path.exists(path):
            continue
        for size in range(420, 20, -2):
            f = ImageFont.truetype(path, size)
            box = draw.textbbox((0, 0), 'sftp', font=f)
            if box[2] - box[0] <= max_width:
                return f
    return ImageFont.load_default()


def arrow(draw, y, left, right, direction):
    """一条圆头水平箭头，direction=右 / 左"""
    w = 26
    draw.line([(left, y), (right, y)], fill=(255, 255, 255, 225), width=w, joint='curve')
    draw.ellipse([left - w / 2, y - w / 2, left + w / 2, y + w / 2], fill=(255, 255, 255, 225))
    draw.ellipse([right - w / 2, y - w / 2, right + w / 2, y + w / 2], fill=(255, 255, 255, 225))
    if direction == 'right':
        draw.polygon([(right + 8, y), (right - 52, y - 46), (right - 52, y + 46)],
                     fill=(255, 255, 255, 225))
    else:
        draw.polygon([(left - 8, y), (left + 52, y - 46), (left + 52, y + 46)],
                     fill=(255, 255, 255, 225))


def master(simple=False):
    """simple=True 用于 16/24/32 小尺寸：去掉箭头、放大字母，保证任务栏里认得出"""
    img = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    mask = rounded_mask()
    img.paste(gradient(), (0, 0), mask)

    d = ImageDraw.Draw(img)
    # 内描边，增加层次
    d.rounded_rectangle([48, 48, 976, 976], radius=224, outline=(255, 255, 255, 46), width=6)
    # 顶部柔和高光
    hl = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(hl).ellipse([-260, -720, 1280, 210], fill=(255, 255, 255, 22))
    img = Image.alpha_composite(img, Image.composite(hl, Image.new('RGBA', (S, S), (0, 0, 0, 0)), mask))
    d = ImageDraw.Draw(img)

    if not simple:
        arrow(d, 322, 312, 712, 'right')
        arrow(d, 424, 312, 712, 'left')

    f = pick_font(d, 740 if simple else 720)
    box = d.textbbox((0, 0), 'sftp', font=f)
    w, h = box[2] - box[0], box[3] - box[1]
    x = (S - w) / 2 - box[0]
    y = (512 if simple else 700) - h / 2 - box[1]
    if not simple:
        d.text((x + 4, y + 8), 'sftp', font=f, fill=(12, 24, 90, 90))
    d.text((x, y), 'sftp', font=f, fill=(255, 255, 255, 255))
    return img


SVG = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#688cff"/>
      <stop offset="1" stop-color="#2636a8"/>
    </linearGradient>
    <clipPath id="round"><rect x="48" y="48" width="928" height="928" rx="224"/></clipPath>
  </defs>
  <g clip-path="url(#round)">
    <rect x="48" y="48" width="928" height="928" fill="url(#bg)"/>
    <ellipse cx="510" cy="-255" rx="770" ry="465" fill="#ffffff" opacity="0.085"/>
  </g>
  <rect x="48" y="48" width="928" height="928" rx="224" fill="none" stroke="#ffffff" stroke-opacity="0.18" stroke-width="6"/>
  <g fill="#ffffff" fill-opacity="0.88">
    <path d="M312 296 H660" stroke="#ffffff" stroke-opacity="0.88" stroke-width="26" stroke-linecap="round"/>
    <path d="M720 322 l-56 -46 v92 z"/>
    <path d="M712 424 H364" stroke="#ffffff" stroke-opacity="0.88" stroke-width="26" stroke-linecap="round"/>
    <path d="M304 424 l56 -46 v92 z"/>
  </g>
  <text x="512" y="700" text-anchor="middle" dominant-baseline="central"
        font-family="Arial Rounded MT Bold, Arial Black, Helvetica, sans-serif"
        font-size="330" font-weight="bold" letter-spacing="-8" fill="#ffffff">sftp</text>
</svg>
'''


def resized(img, n):
    return img.resize((n, n), Image.LANCZOS) if n != S else img


def write_ico(images, path):
    """images: [(边长, PIL.Image)]，逐尺寸写入 PNG 压缩的 ICO（Vista+ 支持 alpha）"""
    entries = []
    for n, im in images:
        buf = io.BytesIO()
        im.save(buf, format='PNG')
        entries.append((n, buf.getvalue()))
    out = struct.pack('<HHH', 0, 1, len(entries))
    offset = 6 + 16 * len(entries)
    for n, data in entries:
        side = 0 if n >= 256 else n
        out += struct.pack('<BBBBHHII', side, side, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    for _, data in entries:
        out += data
    with open(path, 'wb') as f:
        f.write(out)


def main():
    os.makedirs(ASSETS, exist_ok=True)
    with open(os.path.join(ASSETS, 'app-icon.svg'), 'w', encoding='utf-8') as f:
        f.write(SVG)

    img = master()
    simple = master(simple=True)
    img.save(os.path.join(ASSETS, 'app-icon.png'))  # 1024 主图
    resized(img, 512).save(os.path.join(ASSETS, 'app-icon-512.png'))

    # Windows .ico：任务栏 / 标题栏左上角 / 资源管理器都从这里取
    # 小尺寸用简化图（放大字母），避免箭头在 16px 下糊成一团
    ico_sizes = [(16, simple), (24, simple), (32, simple),
                 (48, img), (64, img), (128, img), (256, img)]
    write_ico([(n, resized(src, n)) for n, src in ico_sizes],
              os.path.join(ASSETS, 'app-icon.ico'))

    # macOS .icns
    if shutil.which('iconutil'):
        if os.path.isdir(ICONSET):
            shutil.rmtree(ICONSET)
        os.makedirs(ICONSET)
        for name, n in [
            ('icon_16x16.png', 16), ('icon_16x16@2x.png', 32),
            ('icon_32x32.png', 32), ('icon_32x32@2x.png', 64),
            ('icon_128x128.png', 128), ('icon_128x128@2x.png', 256),
            ('icon_256x256.png', 256), ('icon_256x256@2x.png', 512),
            ('icon_512x512.png', 512), ('icon_512x512@2x.png', 1024),
        ]:
            resized(simple if n <= 32 else img, n).save(os.path.join(ICONSET, name))
        subprocess.run(['iconutil', '-c', 'icns', ICONSET, '-o',
                        os.path.join(ASSETS, 'app-icon.icns')], check=True)
        shutil.rmtree(ICONSET)
        print('已生成 app-icon.icns')
    else:
        print('未找到 iconutil（非 macOS），跳过 .icns；mac 打包时需在 macOS 上重跑本脚本。')

    print('已生成 assets/app-icon.svg / .png / -512.png / .ico / .icns')


if __name__ == '__main__':
    main()
