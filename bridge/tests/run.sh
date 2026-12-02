#!/bin/sh
# Builds the bridge + Stack API tests into a temp dir and runs them. Touches no LaunchAgent.
set -e
cd "$(dirname "$0")/../.."
OUT="${TMPDIR:-/tmp}/koppy-k20-build"
mkdir -p "$OUT"
swiftc -O bridge/KoppyBridge.swift -o "$OUT/bridge"
swiftc -O bridge/tests/StackAPITests.swift -o "$OUT/stack-tests"
"$OUT/stack-tests" "$OUT/bridge"
swiftc -O bridge/tests/ClipboardFileTests.swift -o "$OUT/clip-tests"
"$OUT/clip-tests" "$OUT/bridge"
