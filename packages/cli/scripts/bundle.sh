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
cp    "$PKGS/iram-cli-core/package.json"     "$VENDOR/cli-core/"

# build-info：以 cli/package.json 的 version 为唯一真源，构建时自动生成到 vendor
# （不改源文件），避免发布时手动同步 build-info.json 遗漏导致 `iramcli version` 与包版本不一致。
VERSION="$(node -p "require('$CLI_DIR/package.json').version")"
BUILD_TIME="$(date '+%Y-%m-%d %H:%M:%S %z')"
COMMIT="$(git -C "$PKGS" rev-parse --short HEAD 2>/dev/null || echo unknown)"
node -e "require('fs').writeFileSync('$VENDOR/cli-core/build-info.json', JSON.stringify({version:'$VERSION',buildTime:'$BUILD_TIME',commit:'$COMMIT'},null,2)+'\n')"

# dom-pointer MCP server（bundle）+ 扩展 dist
cp -R "$PKGS/server/dist"      "$VENDOR/dom-pointer/dist"
cp -R "$PKGS/server/extension" "$VENDOR/dom-pointer/extension"
rm -f "$VENDOR/dom-pointer/dist"/*.map

echo "vendor 打平完成：$VENDOR"
