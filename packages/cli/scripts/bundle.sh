#!/usr/bin/env bash
# 把内部包产物打平进主包 vendor/，使 @jd/iramcli 成为自包含单包（无 @jd/iram-* 依赖）。
set -eo pipefail
CLI_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PKGS="$CLI_DIR/.."
VENDOR="$CLI_DIR/vendor"

rm -rf "$VENDOR"
mkdir -p "$VENDOR/cli-core" "$VENDOR/dom-pointer"

# iramcli 本体（零依赖 CJS）
cp -R "$PKGS/iram-cli-core/bin"          "$VENDOR/cli-core/"
cp -R "$PKGS/iram-cli-core/lib"          "$VENDOR/cli-core/"
cp -R "$PKGS/iram-cli-core/commands"     "$VENDOR/cli-core/"
cp    "$PKGS/iram-cli-core/build-info.json" "$VENDOR/cli-core/"
cp    "$PKGS/iram-cli-core/package.json"     "$VENDOR/cli-core/"

# dom-pointer MCP server（bundle）+ 扩展 dist
cp -R "$PKGS/server/dist"      "$VENDOR/dom-pointer/dist"
cp -R "$PKGS/server/extension" "$VENDOR/dom-pointer/extension"
rm -f "$VENDOR/dom-pointer/dist"/*.map

echo "vendor 打平完成：$VENDOR"
