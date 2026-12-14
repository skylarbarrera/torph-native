#!/usr/bin/env bash
# The root Package.swift (git-URL installs) and packages/torph-native/Package.swift (React Native)
# share the three core targets in a `// torph-core:begin … end` block. Fail if the blocks drift apart.
set -euo pipefail
cd "$(dirname "$0")/.."
block() { sed -n '/^\/\/ torph-core:begin$/,/^\/\/ torph-core:end$/p' "$1"; }
root=$(block Package.swift)
rn=$(block packages/torph-native/Package.swift)
[ -n "$root" ] || { echo "No torph-core block in Package.swift" >&2; exit 1; }
if [ "$root" != "$rn" ]; then
  echo "The torph-core blocks in Package.swift and packages/torph-native/Package.swift differ:" >&2
  diff <(echo "$root") <(echo "$rn") >&2 || true
  exit 1
fi
echo "Swift manifests agree."
