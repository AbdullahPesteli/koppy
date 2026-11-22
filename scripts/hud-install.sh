#!/bin/sh
# Koppy HUD install / uninstall (K22).
#   hud-install.sh            build + install binary + LaunchAgent (backs up existing files)
#   hud-install.sh --uninstall  unload LaunchAgent, remove plist + binary (backups kept)
# Env overrides (for tests): KOPPY_HUD_APPDIR, KOPPY_HUD_PLIST, KOPPY_HUD_NO_LAUNCHCTL=1
set -e
LABEL="com.pestly.koppy.hud"
APPDIR="${KOPPY_HUD_APPDIR:-$HOME/Library/Application Support/Koppy Bridge}"
BIN="$APPDIR/KoppyHUD"
PLIST="${KOPPY_HUD_PLIST:-$HOME/Library/LaunchAgents/$LABEL.plist}"
HERE="$(cd "$(dirname "$0")" && pwd)"
STAMP="$(date +%Y%m%d-%H%M%S)"
UIDN="$(id -u)"

lctl() { [ -n "$KOPPY_HUD_NO_LAUNCHCTL" ] && { echo "(skip launchctl $*)"; return 0; }; launchctl "$@"; }

if [ "$1" = "--uninstall" ]; then
  lctl bootout "gui/$UIDN/$LABEL" 2>/dev/null || true
  rm -f "$PLIST" "$BIN"
  echo "removed $PLIST and $BIN (any *.bak-* backups are kept)"
  exit 0
fi

mkdir -p "$APPDIR" "$(dirname "$PLIST")"
NEW="$(mktemp "${TMPDIR:-/tmp}/koppy-hud.XXXXXX")"
sh "$HERE/hud-build.sh" "$NEW"

# stop the old agent before replacing the binary
lctl bootout "gui/$UIDN/$LABEL" 2>/dev/null || true
[ -f "$BIN" ] && cp -p "$BIN" "$BIN.bak-$STAMP" && echo "backup: $BIN.bak-$STAMP"
[ -f "$PLIST" ] && cp -p "$PLIST" "$PLIST.bak-$STAMP" && echo "backup: $PLIST.bak-$STAMP"
install -m 0755 "$NEW" "$BIN"
rm -f "$NEW"

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>$BIN</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardErrorPath</key><string>$APPDIR/hud.err.log</string>
</dict>
</plist>
EOF
plutil -lint "$PLIST"
lctl bootstrap "gui/$UIDN" "$PLIST"
echo "installed: $BIN + $PLIST (label $LABEL)"
