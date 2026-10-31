#!/bin/sh
# Builds the K19 HUD spike binary to /tmp/koppy-hud/KoppyHUD
set -e
mkdir -p /tmp/koppy-hud
swiftc -O "$(dirname "$0")/../bridge/hud/KoppyHUD.swift" -o /tmp/koppy-hud/KoppyHUD
echo built /tmp/koppy-hud/KoppyHUD
