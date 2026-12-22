#!/bin/bash
# Publishes a clean copy: the code to "main", the built app to "gh-pages". Working notes never leave this Mac.
# Usage: scripts/publish.sh [--dry-run]
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$PWD
DRY=${1:-}
PUBLIC=(app content data design docs mac scripts .gitignore LICENSE README.md)

[ -z "$(git status --porcelain)" ] || { echo "Commit everything first"; exit 1; }
VERSION=$(node -p "require('./app/package.json').version")
WORK=$(mktemp -d); trap 'rm -rf "$WORK"' EXIT

mkdir "$WORK/main" "$WORK/pages"
git archive HEAD "${PUBLIC[@]}" | tar -x -C "$WORK/main"
( cd "$WORK/main/app" && ln -s "$ROOT/app/node_modules" node_modules && npx tsc --noEmit && npx vite build --logLevel warn )
cp -R "$WORK/main/app/dist/." "$WORK/pages/"; touch "$WORK/pages/.nojekyll"
rm -rf "$WORK/main/app/dist" "$WORK/main/app/node_modules"

# Nothing personal and no keys may leave.
BAD="(gh[pous]_[A-Za-z0-9]{20}|github_pat_[A-Za-z0-9_]{30}|PRIVATE"" KEY|/Users""/|$(id -un)|$(id -F | tr ' ' '|'))"
if grep -rnIEi "$BAD" "$WORK/main" "$WORK/pages"; then echo "Stopped: personal data or a key found"; exit 1; fi
for f in CLAUDE.md PROGRESS.md SPEC.md .claude; do [ ! -e "$WORK/main/$f" ] || { echo "Stopped: $f in the copy"; exit 1; }; done
if [ "$DRY" = --dry-run ]; then ( cd "$WORK" && find . -type f | grep -v /assets/ | sort ); du -sh "$WORK"/*; exit 0; fi

LOGIN=$(gh api user -q .login); ID=$(gh api user -q .id)
URL="https://github.com/$LOGIN/facet.git"
push() { # folder, branch
  cd "$WORK"
  git -c credential.helper='!gh auth git-credential' clone -q --depth 1 --branch "$2" "$URL" "repo-$2" 2>/dev/null || git init -q -b "$2" "repo-$2"
  mv "repo-$2/.git" "$1/.git"; cd "$1"
  git config user.name "$LOGIN"; git config user.email "$ID+$LOGIN@users.noreply.github.com"
  git add -A
  git diff --cached --quiet && { echo "$2: nothing new"; return; }
  git commit -qm "Facet $VERSION"
  git -c credential.helper='!gh auth git-credential' push -q "$URL" "$2"
  echo "$2: published"
}
( push main main )
( push pages gh-pages )
echo "https://$LOGIN.github.io/facet/"
