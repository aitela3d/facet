#!/bin/bash
# Checks everything, builds the web app and the Mac app, and installs it to /Applications.
# Usage: scripts/build.sh [--no-install]
set -euo pipefail
cd "$(dirname "$0")/.."
( cd app
  npx tsc --noEmit
  npx vitest run --reporter=dot
  npx vite build --logLevel warn )
mac/build.sh
[ "${1:-}" = --no-install ] && exit 0
if pgrep -xfq /Applications/Facet.app/Contents/MacOS/Facet; then
  echo "Facet is open: closing it the normal way"
  pkill -TERM -xf /Applications/Facet.app/Contents/MacOS/Facet || true
  for _ in $(seq 1 40); do pgrep -xfq /Applications/Facet.app/Contents/MacOS/Facet || break; sleep 0.25; done
  pgrep -xfq /Applications/Facet.app/Contents/MacOS/Facet && { echo "Facet did not close, nothing was installed"; exit 1; }
fi
# The new copy is complete before the old one goes away. User data lives elsewhere and is not touched.
NEW=/Applications/.Facet-new.app
rm -rf "$NEW"
ditto build/Facet.app "$NEW"
rm -rf /Applications/Facet.app
mv "$NEW" /Applications/Facet.app
codesign --verify --strict /Applications/Facet.app
rm -rf build/Facet.app # one copy on the Mac is enough
echo "Installed: /Applications/Facet.app"
