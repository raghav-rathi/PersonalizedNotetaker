#!/usr/bin/env bash
set -euo pipefail

if [[ "$(uname)" != "Darwin" ]]; then
    echo "focus_guard_darwin is macOS only; nothing to build." >&2
    exit 0
fi

cd "$(dirname "$0")/.."

electron_version="$(node -p "require('./node_modules/electron/package.json').version" 2>/dev/null || true)"
node_include="$(dirname "$(dirname "$(node -p 'process.execPath')")")/include/node"
include_dir=""
for candidate in "$HOME/.electron-gyp/${electron_version:-44.3.0}/include/node" "$HOME/.electron-gyp/44.3.0/include/node" /usr/local/include/node /opt/homebrew/include/node "$node_include"; do
    if [[ -f "$candidate/node_api.h" ]]; then
        include_dir="$candidate"
        break
    fi
done
if [[ -z "$include_dir" ]]; then
    echo "node_api.h not found. Install Node with headers or run: npx node-gyp install --target=${electron_version:-44.3.0} --dist-url=https://electronjs.org/headers" >&2
    exit 1
fi

clang++ -ObjC++ -std=c++17 -O2 -shared -fPIC -undefined dynamic_lookup -DNAPI_VERSION=8 \
    -arch "$(uname -m)" -mmacosx-version-min=11.0 \
    -I "$include_dir" \
    -framework Cocoa -framework Carbon -framework ApplicationServices \
    -o src/native/focus_guard_darwin.node src/native/focus_guard_darwin.mm

echo "Built src/native/focus_guard_darwin.node with headers from $include_dir"
