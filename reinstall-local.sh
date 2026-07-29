#!/usr/bin/env bash

set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

pnpm install
pnpm --filter @jd/iram-dom-pointer-extension run build
pnpm --filter @dom-pointer/server run build

(
  cd packages/server
  npm link --no-audit --no-fund
)

exec dom-pointer config
