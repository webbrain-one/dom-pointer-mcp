#!/usr/bin/env bash
set -euo pipefail

# 清理本机上 dom-pointer / iramcli / Chrome 扩展相关的本地环境残留：
#   1) 全局安装的 @jd/iramcli（提供 iramcli 与 dom-pointer 两个 bin）
#   2) 全局 npm link 的开发链接 @dom-pointer-mcp/server（提供 dom-pointer-mcp bin，指向本仓 packages/server）
#   3) ~/.iramcli 目录（config.json、cookies.json 登录态、dom-pointer 运行时 state、扩展副本、tmp 等）
#   4) 遗留的全局 bin 软链（iramcli / dom-pointer / dom-pointer-mcp）
#
# 默认交互确认；不改动本仓源码，只清理本机全局安装与用户目录。

IRAMCLI_HOME="${IRAMCLI_HOME:-$HOME/.iramcli}"
ASSUME_YES=0
KEEP_AUTH=0

usage() {
  cat <<'EOF'
清理本机 dom-pointer / iramcli / 扩展相关本地环境。

用法:
  scripts/clean-local-env.sh [--yes] [--keep-auth]

选项:
  --yes         跳过交互确认，直接清理
  --keep-auth   保留 ~/.iramcli 下的 config.json 与 cookies.json（免重新登录），
                仅清运行时残留（dom-pointer state、extension 副本、tmp、.DS_Store）
  -h, --help    显示本帮助

会清理:
  - 全局包 @jd/iramcli（bin: iramcli, dom-pointer）
  - 全局 npm link 开发链接 @dom-pointer-mcp/server（bin: dom-pointer-mcp）
  - ~/.iramcli 目录（--keep-auth 时保留 config.json / cookies.json）
  - 残留的全局 bin 软链 iramcli / dom-pointer / dom-pointer-mcp
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --) shift ;;
    --yes|-y) ASSUME_YES=1; shift ;;
    --keep-auth) KEEP_AUTH=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "未知参数: $1" >&2; usage >&2; exit 1 ;;
  esac
done

if ! command -v npm >/dev/null 2>&1; then
  echo "未找到 npm。" >&2
  exit 1
fi

NPM_PREFIX="$(npm prefix -g 2>/dev/null)"
GLOBAL_BIN_DIR="$NPM_PREFIX/bin"

# 探测存在的目标
GLOBAL_PKGS=()
npm ls -g --depth=0 2>/dev/null | grep -q "@jd/iramcli@" && GLOBAL_PKGS+=("@jd/iramcli")
npm ls -g --depth=0 2>/dev/null | grep -q "@dom-pointer-mcp/server" && GLOBAL_PKGS+=("@dom-pointer-mcp/server")

BIN_LINKS=()
for b in iramcli dom-pointer dom-pointer-mcp; do
  [[ -e "$GLOBAL_BIN_DIR/$b" || -L "$GLOBAL_BIN_DIR/$b" ]] && BIN_LINKS+=("$GLOBAL_BIN_DIR/$b")
done

echo "将清理以下内容："
echo
if [[ ${#GLOBAL_PKGS[@]} -gt 0 ]]; then
  echo "  [全局包]"
  for p in "${GLOBAL_PKGS[@]}"; do echo "    - $p"; done
else
  echo "  [全局包] 无"
fi
echo
if [[ -d "$IRAMCLI_HOME" ]]; then
  if [[ "$KEEP_AUTH" -eq 1 ]]; then
    echo "  [用户目录] $IRAMCLI_HOME 下的运行时残留（保留 config.json / cookies.json）"
  else
    echo "  [用户目录] $IRAMCLI_HOME （整个删除，含登录态）"
  fi
else
  echo "  [用户目录] $IRAMCLI_HOME 不存在"
fi
echo
if [[ ${#BIN_LINKS[@]} -gt 0 ]]; then
  echo "  [残留 bin 软链]"
  for l in "${BIN_LINKS[@]}"; do echo "    - $l"; done
else
  echo "  [残留 bin 软链] 无"
fi
echo

if [[ "$ASSUME_YES" -ne 1 ]]; then
  printf "确认清理？[y/N] "
  read -r ans
  case "$ans" in
    y|Y|yes|YES) ;;
    *) echo "已取消。"; exit 0 ;;
  esac
fi

# 1) 卸载全局包
if [[ ${#GLOBAL_PKGS[@]} -gt 0 ]]; then
  for p in "${GLOBAL_PKGS[@]}"; do
    echo "卸载全局包 $p ..."
    npm uninstall -g "$p" >/dev/null 2>&1 || echo "  （$p 卸载失败，可能已不存在，忽略）"
  done
fi

# 2) 清理 ~/.iramcli
if [[ -d "$IRAMCLI_HOME" ]]; then
  if [[ "$KEEP_AUTH" -eq 1 ]]; then
    echo "清理 $IRAMCLI_HOME 运行时残留（保留 config.json / cookies.json）..."
    for item in "$IRAMCLI_HOME"/* "$IRAMCLI_HOME"/.DS_Store; do
      [[ -e "$item" ]] || continue
      base="$(basename "$item")"
      case "$base" in
        config.json|cookies.json) ;;
        *) rm -rf "$item" ;;
      esac
    done
  else
    echo "删除 $IRAMCLI_HOME ..."
    rm -rf "$IRAMCLI_HOME"
  fi
fi

# 3) 清理残留 bin 软链（卸载后若仍存在）
for b in iramcli dom-pointer dom-pointer-mcp; do
  link="$GLOBAL_BIN_DIR/$b"
  if [[ -e "$link" || -L "$link" ]]; then
    echo "移除残留软链 $link ..."
    rm -f "$link"
  fi
done

echo
echo "清理完成。"
echo "如需重新使用：npm install -g @jd/iramcli --registry http://registry.m.jd.com"
