#!/bin/sh
# Builds the Koppy HUD. Usage: hud-build.sh [OUTPUT]   (default /tmp/koppy-hud/KoppyHUD)
set -e
OUT="${1:-/tmp/koppy-hud/KoppyHUD}"
mkdir -p "$(dirname "$OUT")"
swiftc -O "$(dirname "$0")/../bridge/hud/KoppyHUD.swift" -o "$OUT"
echo "built $OUT"
