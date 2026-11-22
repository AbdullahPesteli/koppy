# Koppy HUD v0 (K22)

Köprüdeki yığını (`/v1/stack`) gösteren köşe pill'i. Kaynak: `bridge/hud/KoppyHUD.swift`.

| Eylem | Sonuç |
|---|---|
| (otomatik) | 2 sn'de bir `GET /v1/stack`; pill `▣ N`; N=0 ise gizli |
| Tık | `GET /v1/stack/path/<id>` → N dosya URL'si `NSPasteboard.general`'a |
| Sürükle | aynı N dosya tek `NSDraggingSession` |
| Sağ tık | `POST /v1/stack/clear` |
| Pill'e dosya bırak | PNG/JPEG → `POST /v1/stack/add` (diğer tipler atlanır; kendi demetini geri eklemez) |
| ⌥ + sürükle | pill'i taşı; konum `UserDefaults` (`hud.x`/`hud.y`); varsayılan: ana ekran sağ alt |

Bayraklar: `--port` (47651), `--token-file` (~/.koppy/bridge-token), `--poll`, `--status-file`, `--defaults-suite`.
Status-event satırları: `started`, `count`, `click`, `dragBegan`, `dragEnded`, `drop`, `clear`, `moved`, `pollFailed`.

## Kurulum (kullanıcı onayı bekler)
```
scripts/hud-install.sh              # derle + ~/Library/Application Support/Koppy Bridge/KoppyHUD + LaunchAgent com.pestly.koppy.hud (yedekli)
scripts/hud-install.sh --uninstall  # agent'ı durdur, plist + ikiliyi kaldır (*.bak-* kalır)
```
