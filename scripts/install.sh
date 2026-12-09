#!/usr/bin/env bash
# Installs or updates PESUmate+ (macOS and Linux). Run:
#   curl -fsSL https://raw.githubusercontent.com/RealAdhi/pesumate-plus/main/scripts/install.sh | bash
set -euo pipefail

url="https://github.com/RealAdhi/pesumate-plus/releases/latest/download/pesumate-plus.zip"
dir="$HOME/PESUmatePlus"
zip="$(mktemp)"
trap 'rm -f "$zip"' EXIT

curl -fsSL "$url" -o "$zip"
mkdir -p "$dir"
if command -v unzip >/dev/null 2>&1; then
  unzip -oq "$zip" -d "$dir"
else
  python3 -m zipfile -e "$zip" "$dir"
fi

if command -v pbcopy >/dev/null 2>&1; then printf '%s' "$dir" | pbcopy
elif command -v wl-copy >/dev/null 2>&1; then printf '%s' "$dir" | wl-copy || true
elif command -v xclip >/dev/null 2>&1; then printf '%s' "$dir" | xclip -selection clipboard || true
fi

echo
echo "PESUmate+ is in $dir"
echo
echo "First time (one minute):"
echo "  1. Open chrome://extensions in Chrome (or your Chromium browser)"
echo "  2. Turn on Developer mode"
echo "  3. Click \"Load unpacked\" and choose that folder (Mac: press Cmd+Shift+G and paste the path)"
echo
echo "Updating: press the reload arrow on the PESUmate+ card, then refresh PESU Academy."
