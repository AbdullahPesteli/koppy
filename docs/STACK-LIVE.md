# K32 — Stack hattı yayına bağlandı (taban koppy/k31-silent-warm b52b97e)

Dal: `koppy/k32-stack-live`. Yayın/push yok. Kurulu köprü/HUD'a dokunulmadı (yalnız HTTP GET/clear). Görünür tarayıcı penceresi: 0.

| ne | nerede | test | sonuç |
|---|---|---|---|
| K20 köprü `/v1/stack` API (add/list/file/path/remove/clear) | `bridge/KoppyBridge.swift:360` (handleStack), `:374` add, `:405` list, `:424` clear | `sh bridge/tests/run.sh` | passed=25 failed=0 |
| K22 HUD pill + 5 dosya sürükleme + token yeniden kullanımı/başlangıç logu | `bridge/hud/KoppyHUD.swift`, `scripts/hud-build.sh`, `scripts/hud-install.sh`, `docs/HUD.md`; k22 dalında 02da657 ile commit, `merge --no-ff` c8996be | Swift testleri (üstte); HUD GUI testi host'ta çalıştırılmadı (kural 4b) | derleme/HTTP testleri yeşil |
| K18 `▣ N` rozeti (≥2), IndexedDB kalıcı yığın, sessiz FIFO yok, ⌘Z, sağ tık = temizle | `src/google-images-copy.js:1278` IndexedDB, `:1322` createStackBadge, `:1575` undoStack, `:1610` addToStack (cherry-pick 050cfe5, K25–K31 üstüne elle çakışma çözümü) | `tests/unit/google-images-copy.test.js`; `tests/e2e/stack-live.spec.js` (rozet `▣ 3`, sağ tık gizler) | unit 110/0; e2e chrome+firefox yeşil |
| K21 her ⌘C → `POST /v1/stack/add` (token'lı, best-effort, sessiz yedek) | `src/google-images-copy.js:1405` createStackPush, `:1654` mirrorToBridge, `:2114` çağrı; **bağlantı eksikti:** `scripts/build.mjs` kontrolcüye `httpRequest: _GM_xmlhttpRequest` vermiyordu (push `no-http` ile atlanıyordu) → eklendi | `tests/unit/stack-push.test.js`; `stack-live.spec.js` "3 add" | yeşil. Taban (K31 ucu dist) bu spec'te KIRMIZI: rozet/push yok |
| Köprü yokken: PNG panoda, yerel rozet, sayfa hatası 0 | aynı; hata `stack_push_failed` tanılama satırı, toast yok | `stack-live.spec.js` "bridge down" | chrome+firefox yeşil |
| Köprü yokken rozet tıklaması dürüst mesaj | `src/google-images-copy.js:1677` ("Tarayıcı panoya tek görsel yazabilir; çoklu yapıştırma için Koppy Bridge gerekli") | — (metin değişikliği) | Gecko'da N öğeli `clipboard.write` denenmiyor |
| Rozet tıkı köprü varsa N öğeyi native panoya yazar | mevcut `koppyBridge.writeImages` (build.mjs `onRecentCopiesAccepted`), değiştirilmedi | `bridge-http.spec.js` | yeşil |
| Gerçek köprü + gerçek Tampermonkey 5.5.0 / Firefox -headless, Commons 3 görsel | `reports/k32/probes/k32.js` | bkz. aşağı | bridgeCount 1→2→3, rozet `▣ 3`, `GET /v1/stack` count=3; test sonrası `POST /v1/stack/clear` → 0 (sahibin yığını baştan 0'dı) |
| `@grant`/`@connect` | build çıktısı | `diff` 79cf629 vs aday meta.js | AYNI (yeni direktif yok; `@connect *` kapsıyor) |
| Tam paket | — | `bun run test`; `bunx --no-install playwright test` | unit 110/0; playwright 72 geçti / 1 kırmızı (`settings-ui` real dist, bilinen eski) |

## Gerçek TM notu
İlk 127.0.0.1:47651 isteğinde Tampermonkey "kökler arası kaynak" izin penceresi çıkar (K29'daki GM yolu gibi). "Her zaman izin ver" seçilene kadar push reddedilir (köprü sayısı 0 kalır, kopya ve rozet çalışır, izin sorusu görünür). Probe bu butonu otomatik tıklar. Kullanıcı ilk seferde bir kez onaylamalı — yeni `@connect` gerekmez ama TM yine de sorar (`@connect *` var; sorunun çıkması 0.8.4 `*` davranışı).
Probe, token'ı `GM_setValue('koppy.bridgeToken')` ile scratch kopyada tohumlar (token günlüğe yazılmaz, dist'e girmez). Kullanıcı normalde token'ı Kontrol Merkezi > Köprü'ye yapıştırır.

## Açık / sonraki
1. Token yoksa push sessizce atlanır (`no-token`); kullanıcıya tek seferlik ipucu yok (sadelik gereği eklenmedi).
2. HUD sürükleme canlı GUI testi host'ta yapılmadı (kural 4b).
3. Sürüm numarası/yayın Jack'te.
