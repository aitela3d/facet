#!/bin/bash
# Usage: mac/build.sh [debug]  → build/Facet.app
set -euo pipefail
cd "$(dirname "$0")/.."
OUT=build/Facet.app; FLAGS=(-O)
if [ "${1:-}" = debug ]; then OUT=build/FacetDebug.app; FLAGS=(-Onone -D DEBUG); fi
VERSION=$(/usr/bin/plutil -extract version raw app/package.json)
rm -rf "$OUT"; mkdir -p "$OUT/Contents/MacOS" "$OUT/Contents/Resources"
swiftc "${FLAGS[@]}" -swift-version 5 -target "$(uname -m)-apple-macos14.0" -o "$OUT/Contents/MacOS/Facet" mac/*.swift
sed "s/__VERSION__/$VERSION/" mac/Info.plist > "$OUT/Contents/Info.plist"
[ -f mac/AppIcon.icns ] && cp mac/AppIcon.icns "$OUT/Contents/Resources/"
cp -R app/dist "$OUT/Contents/Resources/web"
rm -f "$OUT/Contents/Resources/web/"{sw.js,registerSW.js} "$OUT/Contents/Resources/web/"workbox-*.js
codesign --force --sign - --identifier app.facet.mac "$OUT"
echo "$OUT"
