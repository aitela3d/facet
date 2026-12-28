#!/bin/bash
# Builds build/Facet.dmg for a GitHub release.
# The app inside is signed ad hoc: a personal Xcode signature carries an email address and must not get into a public file.
set -euo pipefail
cd "$(dirname "$0")/.."
( cd app && npx tsc --noEmit && npx vitest run --reporter=dot && npx vite build --logLevel warn )
mac/build.sh
APP=build/Facet.app
strip -S -x "$APP/Contents/MacOS/Facet"
codesign --force --timestamp=none --sign - --identifier app.facet.mac "$APP"
codesign --verify --deep --strict "$APP"
if codesign -dvv "$APP" 2>&1 | grep -q "Authority"; then echo "Stopped: a personal signature is left"; exit 1; fi
BAD="(gh[pous]_[A-Za-z0-9]{20}|github_pat_[A-Za-z0-9_]{30}|$HOME|$(id -un)|$(id -F | tr ' ' '|'))"
if grep -rlaEi "$BAD" "$APP" | grep .; then echo "Stopped: personal data or a key found"; exit 1; fi
STAGE=$(mktemp -d); trap 'rm -rf "$STAGE"' EXIT
ditto "$APP" "$STAGE/Facet.app"; ln -s /Applications "$STAGE/Applications"; rm -f build/Facet.dmg
hdiutil create -volname Facet -srcfolder "$STAGE" -format UDZO -imagekey zlib-level=9 build/Facet.dmg -quiet
hdiutil verify build/Facet.dmg -quiet
# One copy on the Mac is enough: the built one must not compete with the installed one.
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -u "$PWD/$APP" > /dev/null 2>&1 || true
rm -rf "$APP"
echo "build/Facet.dmg $(du -h build/Facet.dmg | cut -f1)"; shasum -a 256 build/Facet.dmg
