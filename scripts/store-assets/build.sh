#!/bin/zsh
# Renders the catalog images (icon, cover, screenshots) from the real panel and its fixtures.
# Usage: scripts/store-assets/build.sh   (from the plugin root; needs Playwright's chrome-headless-shell)
set -e
cd "$(dirname "$0")/../.."
HS=${HEADLESS_SHELL:-$HOME/Library/Caches/ms-playwright/chromium_headless_shell-1208/chrome-headless-shell-mac-arm64/chrome-headless-shell}
W="$PWD/.tmp/store-assets"
rm -rf "$W" && mkdir -p "$W" images
export TMPDIR="$W"
cp scripts/store-assets/store.html "$W/"
sed 's#\.\./\.\./src/#../../src/#g' scripts/store-assets/entry.ts > "$W/entry.ts"
npx -y esbuild@0.24.0 "$W/entry.ts" --bundle --format=esm --outfile="$W/panel.js" --log-level=error
sed 's#<script type="module" src="./panel-client.ts"></script>#<script type="module" src="./panel.js"></script>#' src/panel.html > "$W/panel.html"
shot() { # name query size
  "$HS" --headless --allow-file-access-from-files --user-data-dir="$W/profile" --hide-scrollbars \
    --default-background-color=00000000 --window-size=$3 --virtual-time-budget=5000 \
    --screenshot="$PWD/images/$1.png" "file://$W/store.html?$2" 2>&1 | grep written
}
shot icon "view=icon" 256,256
shot cover "view=cover" 1600,1000
for lang in en zh; do for theme in dark light; do shot "panel-$lang-$theme" "view=shot&lang=$lang&theme=$theme" 1600,1000; done; done
rm -rf "$W"
