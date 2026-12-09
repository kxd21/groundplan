#!/usr/bin/env bash
#
# Build this checkout and make it THE installed VenueDraft on this Mac.
#
#   npm run mac:reinstall                      # build, install, launch
#   npm run mac:reinstall -- path/to/plan.rv4  # ...and open that plan
#   npm run mac:reinstall -- --no-build        # reinstall the last build
#
# Made for repeat test installs, by a person or an assistant, with no clicks:
#   - quits the running copy with SIGUSR2. VenueDraft then skips the "Save
#     changes?" prompt, keeps unsaved work in recovery (offered on next launch)
#     and exits. Only if it is still running 20 s later is it killed;
#   - leaves exactly one copy: /Applications/VenueDraft.app. Other installed
#     copies are removed, and build-folder copies are unregistered so Launchpad
#     and "Open With" stop listing them;
#   - builds only the native architecture (no Intel copy on Apple silicon) and
#     only the .app (no DMG), which is much faster than `npm run dist:mac`;
#   - clears quarantine so Gatekeeper does not ask again for a local build.
set -euo pipefail

cd "$(dirname "$0")/.."
TARGET=/Applications/VenueDraft.app
BUNDLE_ID=com.groundplan.app
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

build=1
plan=""
for arg in "$@"; do
  case "$arg" in
    --no-build) build=0 ;;
    -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
    *) plan="$arg" ;;
  esac
done

# Apple silicon even when this shell runs under Rosetta.
if [ "$(sysctl -in hw.optional.arm64 2>/dev/null || echo 0)" = "1" ]; then arch=arm64; else arch=x64; fi
built="release/mac-$arch/VenueDraft.app"
[ "$arch" = x64 ] && [ ! -d "$built" ] && built="release/mac/VenueDraft.app"

step() { printf '\n== %s\n' "$*"; }

if [ "$build" = 1 ]; then
  step "Building VenueDraft $(node -p "require('./package.json').version") ($(git rev-parse --short HEAD), $arch)"
  if [ ! -d node_modules ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then npm ci; fi
  npm run build:starter-inventory
  npm run build
  npx electron-builder --mac dir "--$arch" --publish never
  [ "$arch" = x64 ] && [ -d release/mac/VenueDraft.app ] && built="release/mac/VenueDraft.app"
fi
[ -d "$built" ] || { echo "No build at $built. Run without --no-build." >&2; exit 1; }

step "Quitting the running copy"
# Before the rename (1.3.x) the process was called Groundplan.
if pgrep -x VenueDraft >/dev/null || pgrep -x Groundplan >/dev/null; then
  pkill -USR2 -x VenueDraft || true
  pkill -USR2 -x Groundplan || true
  for _ in $(seq 1 40); do { pgrep -x VenueDraft || pgrep -x Groundplan; } >/dev/null || break; sleep 0.5; done
  if { pgrep -x VenueDraft || pgrep -x Groundplan; } >/dev/null; then
    echo "Still running after 20 s; killing it."
    pkill -KILL -x VenueDraft || true
    pkill -KILL -x Groundplan || true
    sleep 1
  fi
fi
echo "not running"

step "Removing other copies"
for vol in /Volumes/VenueDraft* /Volumes/Groundplan*; do [ -d "$vol" ] && hdiutil detach -quiet "$vol" || true; done
for copy in /Applications/VenueDraft*.app "$HOME"/Applications/VenueDraft*.app /Applications/Groundplan*.app "$HOME"/Applications/Groundplan*.app; do
  [ -d "$copy" ] || continue
  [ "$copy" = "$TARGET" ] && continue
  echo "removing $copy"
  rm -rf "$copy"
done
# Anything else LaunchServices knows by our bundle id (build folders, old
# worktrees, Downloads) is unregistered rather than deleted.
mdfind "kMDItemCFBundleIdentifier == '$BUNDLE_ID'" 2>/dev/null | while IFS= read -r copy; do
  [ "$copy" = "$TARGET" ] && continue
  echo "unregistering $copy"
  "$LSREGISTER" -u "$copy" 2>/dev/null || true
done

step "Installing $TARGET"
rm -rf "$TARGET"
ditto "$built" "$TARGET"
xattr -dr com.apple.quarantine "$TARGET" 2>/dev/null || true
"$LSREGISTER" -f "$TARGET"
codesign --verify --deep --strict "$TARGET"
"$LSREGISTER" -u "$PWD/$built" 2>/dev/null || true
defaults read "$TARGET/Contents/Info" CFBundleShortVersionString | sed 's/^/version /'
codesign -dr - "$TARGET" 2>&1 | grep designated || true

step "Launching"
if [ -n "$plan" ]; then
  open -n "$TARGET" --args "$(cd "$(dirname "$plan")" && pwd)/$(basename "$plan")"
else
  open "$TARGET"
fi
echo "done"
