#!/bin/bash
# Package the already-built offline editor. No installs, downloads or login required.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
out="${1:-$root/CCF-Figure.app}"
if [[ "$out" != *.app || -L "$out" ]]; then
  printf 'Choose a non-symlink .app destination.\n' >&2
  exit 1
fi
if [[ -e "$out" ]] && [[ "$(plutil -extract CFBundleIdentifier raw -o - "$out/Contents/Info.plist" 2>/dev/null || true)" != app.ccffigure.editor ]]; then
  printf 'Refusing to overwrite a different application at %s\n' "$out" >&2
  exit 1
fi
work="$(mktemp -d "${TMPDIR:-/tmp}/ccffigure-build.XXXXXXXX")"
trap 'rm -rf -- "$work"' EXIT
app="$work/CCF-Figure.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp desktop/Info.plist "$app/Contents/"
cp index.html THIRD-PARTY-NOTICES.txt "$app/Contents/Resources/"
plutil -lint "$app/Contents/Info.plist"
compiler=(xcrun swiftc -swift-version 6 -parse-as-library -target arm64-apple-macos13.0 -module-cache-path "${TMPDIR:-/tmp}/ccffigure-native-cache")
"${compiler[@]}" desktop/Icon.swift -o "$work/icon"
"$work/icon" "$app/Contents/Resources/AppIcon.icns"
"${compiler[@]}" -O desktop/App.swift desktop/Workspace.swift desktop/WorkspaceBridge.swift desktop/Smoke.swift desktop/WorkspaceSmoke.swift desktop/PaperSmoke.swift -o "$app/Contents/MacOS/CCF-Figure"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --deep --strict "$app"
ditto "$app" "$out"
codesign --verify --deep --strict "$out"
printf 'Built %s\n' "$out"
