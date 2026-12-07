#!/bin/sh
# Copies torph's shared test cases (packages/test-cases) from a torph checkout, unchanged, then
# regenerates the SwiftUI and Compose examples' cases.json from them.
# Usage: scripts/sync-cases.sh [torph checkout] [commit]   (defaults: ~/src/torph, 0450bb4)
set -eu
TORPH="${1:-$HOME/src/torph}"
COMMIT="${2:-0450bb4}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$ROOT/packages/test-cases"
mkdir -p "$DEST/src"
git -C "$TORPH" show "$COMMIT:packages/test-cases/package.json" > "$DEST/package.json"
for f in types.ts verify.ts number-verify.ts cases.ts number-cases.ts index.ts; do
  git -C "$TORPH" show "$COMMIT:packages/test-cases/src/$f" > "$DEST/src/$f"
done
echo "packages/test-cases synced from torph@$COMMIT"
bun "$ROOT/scripts/cases-json.ts"
