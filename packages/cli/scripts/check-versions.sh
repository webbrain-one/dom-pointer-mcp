#!/usr/bin/env bash
# 发版前版本一致性校验（铁律）：cli / server / chrome-extension 的 package.json
# 以及扩展 manifest.json 必须版本号完全一致，否则中止发版。
# 以 cli/package.json 为期望版本（发布真源），逐一比对，不一致列出差异并退出非 0。
set -eo pipefail
CLI_DIR="$(cd "$(dirname "$0")/.." && pwd)"
PKGS="$CLI_DIR/.."

read_json_version() { node -p "require('$1').version" 2>/dev/null || echo "<读取失败:$1>"; }

EXPECTED="$(read_json_version "$CLI_DIR/package.json")"

# 待校验清单：label|文件路径
TARGETS=(
  "cli (发布真源)|$CLI_DIR/package.json"
  "server (MCP 自报版本)|$PKGS/server/package.json"
  "chrome-extension|$PKGS/chrome-extension/package.json"
  "extension manifest|$PKGS/chrome-extension/src/manifest.json"
)

FAIL=0
echo "期望版本（cli/package.json）：$EXPECTED"
for entry in "${TARGETS[@]}"; do
  label="${entry%%|*}"
  file="${entry##*|}"
  ver="$(read_json_version "$file")"
  if [ "$ver" = "$EXPECTED" ]; then
    printf "  ✓ %-28s %s\n" "$label" "$ver"
  else
    printf "  ✗ %-28s %s（应为 %s）\n" "$label" "$ver" "$EXPECTED"
    FAIL=1
  fi
done

if [ "$FAIL" -ne 0 ]; then
  echo ""
  echo "❌ 版本号不一致，已中止发版。"
  echo "   请把 cli/server/chrome-extension 三处 package.json 改到同一版本，"
  echo "   再跑 'pnpm --filter @jd/iram-dom-pointer-extension run bump-manifest' 同步 manifest。"
  exit 1
fi
echo "✓ 版本一致，可发版。"
