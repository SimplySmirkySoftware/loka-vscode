#!/usr/bin/env bash
set -euo pipefail
script_dir="${BASH_SOURCE[0]%/*}"
cd "$script_dir/../.."
missing() {
  local label=skip code=${2:-77}
  if [[ ${LOKA_REQUIRE_VSCODE_FLOW:-0} == 1 || ${LOKA_REQUIRE_VSCODE_SMOKE:-0} == 1 || ${LOKA_REQUIRE_VSCODE_RUNTIME:-0} == 1 ]]; then
    label=fail code=1
  fi
  echo "[$label] R1 R2 R3 R4 R5 T1 K3 K2 K4 K1 K5 G T3 T1' T2 S F1 F2 F3 F4 F5 F6 F7 F8 F9 F10 S2 W WR V: ${1} not found"
  exit "$code"
}
[[ -n ${LOKA_DIR:-} ]] || missing LOKA_DIR 0
command -v node >/dev/null 2>&1 || missing "Node >=24 or 22.18+"
version=$(node --version) || missing "Node >=24 or 22.18+"
if [[ $version =~ ^v([0-9]+)\.([0-9]+)\.([0-9]+)$ ]]; then
  major=${BASH_REMATCH[1]} minor=${BASH_REMATCH[2]}
  (( major >= 24 || (major == 22 && minor >= 18) )) || missing "Node >=24 or 22.18+"
else
  missing "Node >=24 or 22.18+"
fi
command -v python3 >/dev/null 2>&1 || missing python3
vsix="$PWD/build/loka-preview-$(node -p "require('./package.json').version").vsix"
if [[ -f $vsix ]]; then
  export LOKA_SMOKE_VSIX="$vsix"
else
  unset LOKA_SMOKE_VSIX
  if [[ ${LOKA_REQUIRE_VSCODE_FLOW:-0} == 1 ]]; then
    echo "[fail] V $vsix not built"
    exit 1
  fi
  echo "[skip] V $vsix not built"
fi
exec python3 test/smoke/supervisor.py node test/smoke/run.mjs
