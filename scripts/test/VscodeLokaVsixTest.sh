#!/usr/bin/env bash
set -euo pipefail
cd "${BASH_SOURCE[0]%/*}/../.."
vsix="build/loka-preview-$(node -p "require('./package.json').version").vsix"
if [[ ! -f $vsix ]]; then
  echo "[skip] VSIX: $vsix not built (run npm run package)"
  if [[ ${LOKA_REQUIRE_VSIX:-0} == 1 ]]; then exit 1; fi
  exit 77
fi

scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
unzip -Z1 "$vsix" > "$scratch/files"
unzip -p "$vsix" extension/package.json > "$scratch/package.json"
node scripts/place.cjs --test-payload out "$scratch" >/dev/null
node test/vsix.cjs "$scratch"
