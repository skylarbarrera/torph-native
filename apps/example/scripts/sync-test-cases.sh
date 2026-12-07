#!/bin/sh
# Re-copies torph's shared test cases into src/test-cases, unchanged but for a provenance header.
# Usage: scripts/sync-test-cases.sh <path to a torph checkout> [commit]   (default commit: its HEAD)
set -eu
TORPH="${1:?path to a torph checkout}"
COMMIT="${2:-$(git -C "$TORPH" rev-parse --short HEAD)}"
DEST="$(cd "$(dirname "$0")/.." && pwd)/src/test-cases"
mkdir -p "$DEST"
for f in types.ts verify.ts number-verify.ts cases.ts number-cases.ts index.ts; do
  {
    printf '// Copied verbatim from torph (github.com/lochie/torph) packages/test-cases/src/%s at commit %s.\n' "$f" "$COMMIT"
    printf '// MIT, Copyright (c) 2025 Lochie Axon. Do not edit: re-sync with apps/example/scripts/sync-test-cases.sh.\n'
    git -C "$TORPH" show "$COMMIT:packages/test-cases/src/$f"
  } > "$DEST/$f"
done
echo "synced src/test-cases from torph@$COMMIT"
