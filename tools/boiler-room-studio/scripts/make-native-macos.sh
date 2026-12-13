#!/bin/bash
set -eu
if [[ "$(uname -s)" != Darwin || "$(uname -m)" != arm64 ]]; then
  printf 'Для сборки нужны Apple Silicon, macOS 12 или новее и Xcode Command Line Tools.\n' >&2
  exit 1
fi
base="$(cd -- "$(dirname -- "$0")/.." && pwd)"
src="${1:-$base/BOILER ROOM STUDIO 3.3.1.app}"
output="${2:-$base/BOILER ROOM STUDIO — Native}"
src="$(cd -- "$(dirname -- "$src")" && pwd)/$(basename -- "$src")"
if [[ ! -x "$src/Contents/MacOS/boiler-room-studio" ]]; then
  printf 'Распакуйте автономный ZIP и укажите путь к .app первым аргументом.\n' >&2
  exit 1
fi
mkdir -p -- "$output"
output="$(cd -- "$output" && pwd)"
app="$output/BOILER ROOM STUDIO 3.3.1.app"
if [[ -e "$app" || -e "$output/BOILER-ROOM-STUDIO-3.3.1-arm64.dmg" ]]; then
  printf 'Выберите пустую папку для результата.\n' >&2
  exit 1
fi
ditto "$src" "$app"
/usr/bin/xcrun swiftc -target arm64-apple-macos12.0 "$base/launcher/StudioWindow.swift" -o "$app/Contents/MacOS/studio-window"
/usr/libexec/PlistBuddy -c 'Set :CFBundleExecutable studio-window' "$app/Contents/Info.plist"
/usr/libexec/PlistBuddy -c 'Delete :LSUIElement' "$app/Contents/Info.plist"
codesign --force --deep --sign - "$app"
stage="$(mktemp -d)"
trap 'rm -rf -- "$stage"' EXIT
ditto "$app" "$stage/$(basename -- "$app")"
/usr/bin/hdiutil create -volname "BOILER ROOM STUDIO 3.3.1" -srcfolder "$stage" -format UDZO "$output/BOILER-ROOM-STUDIO-3.3.1-arm64.dmg"
