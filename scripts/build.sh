#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Copyright (c) 2026 hnzmdpan
# Licensed under the MIT License. See LICENSE in the project root for details.
# 三平台打包：把应用源码 + 应用图标装进对应平台的 NW.js 发行包
# 用法：bash scripts/build.sh [mac|win|linux|all] [--nw-dir <NW.js 发行包目录>] [--zip]
#   mac    : 生成 dist/mac/SFTP Desktop - for Macos.app（Resources/app.nw 为单个隐藏 zip 包，无散落源码目录），
#            并默认生成 dist/mac/SFTP Desktop - for Macos-<version>.dmg（含 /Applications 快捷入口）
#   win    : 生成 dist/win/<version>/（应用包内嵌到 <version>.exe，无独立 package.nw），
#            并默认压缩为 dist/win/windows.<version>.zip
#   linux  : 生成 dist/linux/<version>/（应用包内嵌到可执行文件 <version>，无独立 package.nw），
#            并默认压缩为 dist/linux/linux.<version>.zip
#   --zip  : 额外把 macOS 产物压成 zip（win / linux 默认已压缩）
#   --no-dmg: 跳过 macOS dmg 生成（默认生成）
# 运行时搜索（scripts/find-nw.py）：先 --nw-dir / NWJS_DIR，再本项目 runtime/；
#   三平台运行时均已随项目自带（可用 npm run install:nw:all 补齐），不依赖任何其他项目目录。
#   三个平台的运行时不能混用；缺哪个就跳过哪个。
# 语言包只保留英文/中文（win/linux: locales/ 下 en-US/en-GB/zh-CN/zh-TW；mac: en/en_GB/zh_CN/zh_TW.lproj）。
# 应用图标由 scripts/gen-app-icon.py 生成，见 assets/。
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
DIST="$ROOT/dist"
STAGE="$DIST/.stage"
OUT_MAC="$DIST/mac"
OUT_WIN="$DIST/win"
OUT_LINUX="$DIST/linux"
APP_NAME_MAC="SFTP Desktop - for Macos"
APP_NAME_LINUX="SFTP Desktop - for Linux"
BUNDLE_ID="cn.hnzmdpan.sftp-dektop"
# 版本 = 本次打包构建时的系统时间，写入根目录 version.txt 并随包分发
bash "$ROOT/scripts/write-version.sh"
VERSION="$(cat "$ROOT/version.txt")"

PLATFORMS=()
NW_DIR=""
WANT_ZIP=0
WANT_DMG=1

usage() {
  grep '^# ' "$0" | sed 's/^# \{0,1\}//' | head -15
  exit 1
}

while [ $# -gt 0 ]; do
  case "$1" in
    mac|win|linux|all) PLATFORMS+=("$1"); shift ;;
    --nw-dir) NW_DIR="${2:-}"; shift 2 ;;
    --zip) WANT_ZIP=1; shift ;;
    --no-dmg) WANT_DMG=0; shift ;;
    -h|--help) usage ;;
    *) echo "未知参数: $1" >&2; usage ;;
  esac
done
[ ${#PLATFORMS[@]} -gt 0 ] || PLATFORMS=(all)
if [ ${#PLATFORMS[@]} -eq 1 ] && [ "${PLATFORMS[0]}" = "all" ]; then
  PLATFORMS=(mac win linux)
fi

log() { printf '\n==> %s\n' "$*"; }
warn() { printf '    ! %s\n' "$*" >&2; }
EMPTY="$DIST/.empty"
mkdir -p "$EMPTY"
clean_dir() { rsync -a --delete "$EMPTY/" "$1/"; }

# ---------- 应用图标 ----------
if [ ! -f assets/app-icon.icns ] || [ ! -f assets/app-icon.ico ] || [ ! -f assets/app-icon.png ]; then
  log "生成应用图标资源"
  python3 scripts/gen-app-icon.py
fi

# ---------- 组装应用文件（app.nw / package.nw） ----------
log "组装应用文件到 $STAGE/app.nw"
mkdir -p "$STAGE/app.nw"
# 用 rsync 收集，顺便剔除依赖里的文档/测试文件，发布包更小
rsync -a --delete \
  --exclude='.DS_Store' --exclude='Thumbs.db' \
  --exclude='*.md' --exclude='*.markdown' --exclude='*.map' \
  --exclude='README*' --exclude='LICENSE*' --exclude='CHANGELOG*' --exclude='AUTHORS*' \
  --exclude='test/' --exclude='tests/' --exclude='example/' --exclude='examples/' --exclude='.github/' \
  package.json version.txt *.html css js icons assets node_modules "$STAGE/app.nw/"
# 分发包内保留 MIT 许可全文（上面的 rsync 排除了 node_modules 中的 LICENSE*）
cp LICENSE "$STAGE/app.nw/LICENSE"
echo "    已收集 $(find "$STAGE/app.nw" -type f | wc -l | tr -d ' ') 个文件"
# 打包前混淆项目 JS 源码（只处理临时目录，工作区源码保持可读）
node scripts/obfuscate.js "$STAGE/app.nw"

make_package_nw() {
  python3 - "$STAGE/app.nw" "$1" <<'PY'
import os, sys, zipfile
root, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED, compresslevel=6) as z:
    for base, dirs, files in os.walk(root):
        dirs.sort(); files.sort()
        for f in files:
            p = os.path.join(base, f)
            if f in ('.DS_Store', 'Thumbs.db'):
                continue
            z.write(p, os.path.relpath(p, root))
print('应用包: %d 个文件' % len(zipfile.ZipFile(dst).namelist()))
PY
}

plist_set() {
  local file="$1" key="$2" val="$3"
  if ! plutil -replace "$key" -string "$val" "$file" 2>/dev/null; then
    plutil -insert "$key" -string "$val" "$file"
  fi
}

copy_tree() {
  local src="$1" dst="$2"
  mkdir -p "$dst"
  rsync -a --delete "$src/" "$dst/"
}

# 只保留英文/中文语言包：en-US、en-GB、zh-CN、zh-TW（含 .pak / .pak.info 与语法性别变体）
# 仅精简输出目录副本，不改动 runtime/ 里的原始 NW.js
prune_locales() {
  local dir="$1/locales" f base before=0 after=0
  [ -d "$dir" ] || return 0
  for f in "$dir"/*; do
    [ -f "$f" ] || continue
    before=$((before + 1))
    base="$(basename "$f")"
    base="${base%.info}"
    base="${base%.pak}"
    base="${base%_FEMININE}"
    base="${base%_MASCULINE}"
    base="${base%_NEUTER}"
    case "$base" in
      en-US|en-GB|zh-CN|zh-TW) after=$((after + 1)) ;;
      *) rm -f "$f" ;;
    esac
  done
  echo "    语言包精简: locales/（$before -> $after 个文件，仅保留 en-US / en-GB / zh-CN / zh-TW）"
}

# macOS bundle 用 Contents/Resources/*.lproj，同样只保留英文/中文
prune_lproj() {
  local dir="$1/Contents/Resources" f before=0 after=0
  [ -d "$dir" ] || return 0
  for f in "$dir"/*.lproj; do
    [ -d "$f" ] || continue
    before=$((before + 1))
    case "$(basename "$f")" in
      en.lproj|en_GB.lproj|zh_CN.lproj|zh_TW.lproj) after=$((after + 1)) ;;
      *) rm -rf "$f" ;;
    esac
  done
  echo "    语言包精简: *.lproj（$before -> $after 个，仅保留 en / en_GB / zh_CN / zh_TW）"
}

find_nw() {
  local kind="$1" found
  if [ -n "$NW_DIR" ] && [ -d "$NW_DIR" ]; then echo "$NW_DIR"; return 0; fi
  found="$(python3 scripts/find-nw.py "$kind" 2>/dev/null)" || return 1
  [ -n "$found" ] && { echo "$found"; return 0; }
  return 1
}

zip_out() {
  local src="$1" dest="$2" always="${3:-0}"
  { [ "$WANT_ZIP" -eq 1 ] || [ "$always" -eq 1 ]; } || return 0
  log "压缩 $(basename "$dest")"
  (cd "$(dirname "$src")" && zip -qr "$dest" "$(basename "$src")")
}

make_dmg() {
  local app="$1" dmg="$OUT_MAC/$APP_NAME_MAC-$VERSION.dmg" stage="$STAGE/dmg"
  [ "$WANT_DMG" -eq 1 ] || return 0
  if ! command -v hdiutil >/dev/null 2>&1; then
    warn "未找到 hdiutil，跳过 dmg 生成"
    return 0
  fi
  log "生成 macOS dmg: $dmg"
  rm -rf "$stage"
  mkdir -p "$stage"
  # ditto 完整保留扩展属性与 ad-hoc 签名，不破坏 .app 结构
  ditto "$app" "$stage/$(basename "$app")"
  ln -s /Applications "$stage/Applications"
  if hdiutil create -volname "$APP_NAME_MAC" -srcfolder "$stage" -ov -format UDZO "$dmg"; then
    hdiutil verify "$dmg" >/dev/null 2>&1 || warn "dmg 校验有警告"
    echo "    完成: ${dmg}（打开后拖入 Applications 即可安装）"
  else
    warn "dmg 生成失败，可直接使用 .app 或 --zip 产物"
  fi
  rm -rf "$stage"
}

# ---------- macOS ----------
build_mac() {
  local nw="$1" app="$OUT_MAC/$APP_NAME_MAC.app" res pkg="$STAGE/package.nw"
  log "打包 macOS: $nw"
  clean_dir "$OUT_MAC"
  mkdir -p "$OUT_MAC"
  copy_tree "$nw" "$app"
  prune_lproj "$app"
  res="$app/Contents/Resources"
  # macOS 版 NW.js 只从 Resources/app.nw 加载应用（目录或 zip），不支持可执行文件尾部内嵌；
  # 因此把整个应用打成单个 app.nw zip 并设隐藏属性，避免 300+ 散文件直接暴露在包内。
  make_package_nw "$pkg"
  rm -rf "$res/app.nw" "$app/Contents/_CodeSignature"
  cp "$pkg" "$res/app.nw"
  chflags hidden "$res/app.nw"
  cp assets/app-icon.icns "$res/app.icns"
  plist_set "$app/Contents/Info.plist" CFBundleDisplayName "$APP_NAME_MAC"
  plist_set "$app/Contents/Info.plist" CFBundleName "$APP_NAME_MAC"
  plist_set "$app/Contents/Info.plist" CFBundleIdentifier "$BUNDLE_ID"
  plist_set "$app/Contents/Info.plist" CFBundleIconFile "app.icns"
  plist_set "$app/Contents/Info.plist" CFBundleShortVersionString "$VERSION"
  plist_set "$app/Contents/Info.plist" CFBundleVersion "$VERSION"
  if ! codesign --force --deep --sign - --timestamp=none "$app" 2>/dev/null; then
    codesign --force --sign - --timestamp=none "$app"
  fi
  codesign --verify --deep --strict --verbose=0 "$app" 2>/dev/null || warn "签名校验有警告，ad-hoc 签名一般仍可运行"
  # rsync -a 会保留源 nwjs.app 的旧时间戳，导致同一路径重打包时 Finder/IconServices
  # 认为 bundle 未变化而继续沿用旧的 nwjs 默认图标缓存；刷新 bundle 根目录时间戳。
  # 仅改 mtime 不影响 ad-hoc 代码签名（校验只覆盖内容）。
  touch "$app"
  echo "    已将应用包收拢为隐藏的 app.nw 压缩包（无散落源码目录）"
  make_dmg "$app"
  zip_out "$app" "$OUT_MAC/$APP_NAME_MAC-mac.zip"
  echo "    完成: $app"
}

# ---------- Windows ----------
build_win() {
  local nw="$1" out="$OUT_WIN/$VERSION" exe="$OUT_WIN/$VERSION/$VERSION.exe" pkg="$STAGE/package.nw"
  log "打包 Windows: $nw -> $out"
  clean_dir "$OUT_WIN"
  mkdir -p "$out"
  copy_tree "$nw" "$out"
  prune_locales "$out"
  # 应用包先生成到临时目录，最后追加到 exe 末尾（NW.js 官方支持的隐藏打包方式），
  # 分发目录里不出现独立的 package.nw
  make_package_nw "$pkg"
  if [ -f "$out/nw.exe" ]; then
    mv "$out/nw.exe" "$exe"
  fi
  cp assets/app-icon.ico "$out/app-icon.ico"
  cp scripts/set-win-icon.ps1 "$out/set-icon.ps1"
  # 先替换 PE 图标与版本资源，再追加 zip，避免资源改写破坏尾部数据
  if node scripts/patch-win-icon.js "$exe" "$out/app-icon.ico" "$VERSION"; then
    :
  elif command -v rcedit >/dev/null 2>&1; then
    rcedit "$exe" --set-icon "$out/app-icon.ico"
    echo "    已用 rcedit 写入 exe 图标"
  else
    warn "resedit 与 rcedit 均不可用：请在 Windows 打包机上对 $exe 执行一次"
    warn "  powershell -ExecutionPolicy Bypass -File set-icon.ps1"
    warn "（脚本与 app-icon.ico 已放在输出目录，用于替换任务栏/标题栏图标）"
  fi
  cat "$exe" "$pkg" > "$exe.tmp"
  mv "$exe.tmp" "$exe"
  echo "    已将应用包内嵌到 $VERSION.exe（无独立 package.nw）"
  zip_out "$out" "$OUT_WIN/windows.$VERSION.zip" 1
  echo "    完成: ${out} 与 ${OUT_WIN}/windows.${VERSION}.zip"
}

# ---------- Linux ----------
build_linux() {
  local nw="$1" out="$OUT_LINUX/$VERSION" bin="$OUT_LINUX/$VERSION/$VERSION" pkg="$STAGE/package.nw"
  log "打包 Linux: $nw -> $out"
  clean_dir "$OUT_LINUX"
  mkdir -p "$out"
  copy_tree "$nw" "$out"
  prune_locales "$out"
  # 与 Windows 相同：应用 zip 只生成到临时目录，再追加到可执行文件末尾，
  # 分发目录里不出现独立的 package.nw
  make_package_nw "$pkg"
  if [ -f "$out/nw" ]; then
    mv "$out/nw" "$bin"
  fi
  cat "$bin" "$pkg" > "$bin.tmp"
  mv "$bin.tmp" "$bin"
  chmod +x "$bin"
  echo "    已将应用包内嵌到 ${VERSION}（无独立 package.nw）"
  cp assets/app-icon-512.png "$out/app-icon.png"
  cat > "$out/install-desktop.sh" <<SH
#!/usr/bin/env bash
# 把图标与启动项装进当前用户的桌面环境
set -e
DIR="\$(cd "\$(dirname "\$0")" && pwd)"
mkdir -p "\$HOME/.local/share/applications" "\$HOME/.local/share/icons/hicolor/512x512/apps"
cp "\$DIR/app-icon.png" "\$HOME/.local/share/icons/hicolor/512x512/apps/sftp-dektop.png"
cat > "\$HOME/.local/share/applications/sftp-dektop.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=$APP_NAME_LINUX
Comment=SFTP client built with NW.js
Exec=\$DIR/$VERSION
Icon=sftp-dektop
Categories=Network;FileTransfer;
Terminal=false
EOF
if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "\$HOME/.local/share/applications" 2>/dev/null || true
fi
echo "已安装桌面图标与启动项：\$HOME/.local/share/applications/sftp-dektop.desktop"
SH
  chmod +x "$out/install-desktop.sh"
  cat > "$out/run.sh" <<SH
#!/usr/bin/env bash
DIR="\$(cd "\$(dirname "\$0")" && pwd)"
exec "\$DIR/$VERSION" "\$@"
SH
  chmod +x "$out/run.sh"
  zip_out "$out" "$OUT_LINUX/linux.$VERSION.zip" 1
  echo "    完成: ${out} 与 ${OUT_LINUX}/linux.${VERSION}.zip"
  echo "    图形界面图标：在目标机器执行 bash $out/install-desktop.sh"
}

# ---------- 执行 ----------
mkdir -p "$DIST"
SKIPPED=()
for p in "${PLATFORMS[@]}"; do
  case "$p" in
    mac)   nw="$(find_nw mac)"   && build_mac "$nw"   || SKIPPED+=("mac: 缺 macOS NW.js（含 Contents/MacOS/nwjs）") ;;
    win)   nw="$(find_nw win)"   && build_win "$nw"   || SKIPPED+=("win: 缺 Windows NW.js（含 nw.exe）") ;;
    linux) nw="$(find_nw linux)" && build_linux "$nw" || SKIPPED+=("linux: 缺 Linux NW.js（含 nw）") ;;
  esac
done

log "打包结束"
if [ ${#SKIPPED[@]} -gt 0 ]; then
  for s in "${SKIPPED[@]}"; do warn "跳过 $s"; done
  echo "    把对应平台的 NW.js 解压到 runtime/，或用 --nw-dir / NWJS_DIR 指定后重跑。"
fi
