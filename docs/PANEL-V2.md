# Panel v2 (K35) — koyu kompakt panel + durum şeridi

Seçilen yön: A'nın koyu kompakt paneli + B'nin üstteki üç sayısı. Panel 340 px, sağ üst. Yeni protokol ve yeni ayar anahtarı **yok**; `@grant/@connect` değişmedi (dist başlığı 6ab4e74 ile satır satır aynı).
Eski ayrıntılı kontrol merkezi (sekmeler, araçlar, güncelleme, Son N, sabitle) silinmedi: panelde **Gelişmiş** bağlantısıyla açılır (`‹ Panel` ile geri dönülür). `Tüm ayarlar` eskisi gibi ayrıntılı ayar ekranını (`koppy-settings-ui`) açar.

| öğe | kaynak (dosya:satır) | gerçek veri mi | test |
|---|---|---|---|
| Başlık: 22 px "K" + "Koppy" 15 px semibold + X | `src/koppy-control-deck.js:576` (`renderPanel`), CSS `.header.v2` | evet (statik marka) | `panel-v2.spec` "screen-reader names", görsel `reports/k35/panel.png` |
| Sürüm çipi `0.9.0 · güncel` | çalışan: `GM_info.script.version` → `scripts/build.mjs:~390` `installedVersion`; son sürüm: `Koppy.meta.js` (`@updateURL`) → `createLatestVersionFetcher` `src/koppy-control-deck.js:97`, `getLatestVersion` `scripts/build.mjs:340,405`; çip `versionChip()` `:554` | evet; eşitse `güncel`, meta okunamazsa yalnız sürüm (güncel iddia edilmez) | `panel-v2.spec` "three counts…", "meta.js unreachable"; `koppy-panel-v2.test` `compareVersions` |
| Sürüm çipi `yeni sürüm var · Yenile` | aynı; tıklama `location.reload()` (`win.location.reload`) `:554` | evet (meta.js `0.9.1` sahte yayın) | `panel-v2.spec` "newer published version… reloads" (framenavigated) |
| **Demet** sayısı | köprü bağlıysa `GET /v1/stack` `count` → `src/koppy-bridge.js:279` `stackStatus`; yoksa yerel demet uzunluğu `src/google-images-copy.js:1555` (`stackState().count`) → `stackCount()` `src/koppy-control-deck.js:547` | evet (köprü 3 → "3"; köprü kapalı → yerel 0) | `panel-v2.spec` "three counts…" ve "bridge closed"; `koppy-panel-v2.test` `stackStatus` |
| **Köprü** `Bağlı · Kapalı · Anahtar eski` (+ `Anahtar yok`) | mevcut `health()` + `describeStatus` (`src/koppy-bridge.js:31`) + token okuma; 401 → "Anahtar eski". `testConnection` kullanılmadı: iki test pikseli yazıp panoyu değiştirir (panel her açılışta çalıştırır) → bunun yerine yan etkisiz `GET /v1/stack` | evet (gerçek HTTP yanıtı) | `panel-v2.spec` Bağlı / Kapalı / Anahtar eski / Anahtar yok |
| **Son kopya** `2 sn önce` | son başarılı ⌘C zaman damgası `lastCopyAt` `src/google-images-copy.js:1535,2150` → `getLastCopyAt` `:2266` → `formatAgo` `src/koppy-control-deck.js:62`; panel açıkken 1 sn'de bir yerinde yenilenir (`scheduleAgo`, odağı bozmaz) | evet (kopya yoksa `—`) | `panel-v2.spec` "three counts…" (gerçek ⌘C sonrası `şimdi`/`N sn önce`); `koppy-panel-v2.test` `formatAgo` |
| Satır **Önizleme** (switch) | `floatBar.globalkeys.{ctrl,alt,shift,command}` (mevcut anahtarlar): kapalı = hiçbiri seçili değil; açma son seçilen tuşu / ⌘ geri koyar. `:605` | evet | `panel-v2.spec` "rows are real settings" (aria-checked + Enter) |
| Satır **Kopya sesi** (switch) | Koppy'de ses ayarı yok; yeni anahtar uydurulmadı → devre dışı, `yakında` notu, `aria-label="Kopya sesi — henüz kullanılamıyor"`. `:623` | **hayır** (dürüst: işlevsiz yer tutucu) | `panel-v2.spec` "rows are real settings" (`toBeDisabled`) |
| Satır **Araç çubuğu** (segment Üst · Dışarıda) | `floatBar.stayOut` (mevcut) `:633`; `Üst`=false, `Dışarıda`=true; yazınca görünür çubuk yeniden konumlanır | evet | `panel-v2.spec` "rows are real settings" (GM depolamasına `floatBar.stayOut` yazılır) |
| Satır **Süzülen boyut** (değer çipi) | `floatBar.previewMaxSizeW/H` (mevcut) `:650`; tıklama `Ekrana sığdır → 720 × 540 → 960 × 720` (mevcut `SIZES`) | evet | `panel-v2.spec` "rows are real settings" (çip metni + depolama) |
| **Tüm ayarlar** düğmesi | `openFullSettings` (`scripts/build.mjs:~382`) → `KoppySettingsUI.openSecure`; odak açılırken `releaseFocus()` ile bırakılır, `src/koppy-settings-ui.js:1654` çerçeveyi odaklar (kullanıcı etkinleşmesi) | evet (eski ekran) | `panel-v2.spec` keyboard testi; `settings-ui.spec` (YEŞİL), `settings-continuity.spec`, `settings-bridge-onboarding.spec` |
| **Gelişmiş** (eski ekran) | `renderAdvanced()` `src/koppy-control-deck.js:~265` (eski `render` aynen) | evet | `control-deck.spec`, `update-check.spec`, `koppy-control-deck.test`, `koppy-update.test` (artık Gelişmiş'i açarak) |
| Klavye / aria | tüm kontroller gerçek `<button>`; switch'te `role=switch`+`aria-checked`; segment `role=group`+`aria-labelledby`; şerit `role=group aria-label=Durum`; yeniden çizimde odak `data-focus-key` ile korunur (ikinci odak mekanizması yok) | evet | `panel-v2.spec` keyboard + screen-reader testleri |

## Kanıtlar
- Playwright (headless; görünür tarayıcı penceresi: 0): `panel-v2.spec.js` — chromium 10/10, firefox 9/9 (+1 görsel test yalnız chromium'da). `playwright.config.js` firefox projesine `panel-v2` eklendi.
- Görsel: `reports/k35/panel.png` (gerçek panel, 340 px), `reports/k35/karsilastirma.png` (mock A | gerçek), `scripts/k35-compare.cjs` üretir. Ham piksel örneği `reports/k35/pixel.json`.
- Yüzey çifti ayrışması (sRGB öklid): panel↔satır 24.8, satır↔sayfa zemini 11.4, panel↔sayfa zemini 23.7 (hepsi > 10; satır grubu paneli ve zemini ayırır).
- `settings-ui` testi (tabanda kırmızı: arama alanı odağı + konsol "focus-without-user-activation") bu kartta YEŞİL: neden, panel düğmesi odakta kalırken sandbox'lı ayar çerçevesinin kendi odağını alamamasıydı; `releaseFocus()` + çerçeve odağı ile giderildi.
- Test dosyaları zayıflatılmadı: eski kontrol merkezi testleri yalnız önce `Gelişmiş`'i açıyor (yüzey taşındı); assertion'lar aynı.
- Tam paket: `npm test` 114/0; `npx playwright test` 105 geçti, 2 atlandı (görsel test firefox'ta, gecko-only spec chrome'da), 0 kırmızı.

## Bilinen sınırlar
- `Kopya sesi` işlevsiz (Koppy'de ses yok); mock'taki satırı yer tutucu olarak tutar.
- Mock A'daki `Demet 3 görsel ›` satırı yerine B'nin üç hücreli şeridi (kararlaştırılan yön).
