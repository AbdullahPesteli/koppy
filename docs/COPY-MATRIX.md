harness: 14/14 · taban 5/14 · mutant 3/3 · sessiz hata 0 · görünür pencere 0

# K33 — kopyalama matrisi (taban 0.9.0 → aday)

Yerel fikstür matrisi: `node tools/site-matrix/run.mjs --dist <dist> --label <ad>` (headless Chrome, gerçek ⌘C, gerçek pano geri okuma; görünür pencere 0).
Taban = 0.9.0 (`6ab4e74`) dist'i. Ölçüm: `reports/k33/base/matrix.json`.

| # | desen | taban 0.9.0 | aday | neden |
|---|---|---|---|---|
| 01 | düz img src | YEŞİL | YEŞİL 640×426 | – |
| 02 | yalnız srcset (1600w, DOM 96px; virgüllü URL) | YEŞİL | YEŞİL 1600×1066 | – |
| 03 | picture avif/webp + lazy `<source data-srcset>` | KIRMIZI (t2: 800×533 fallback) | YEŞİL 1600×1066 | data-srcset okunmuyor |
| 04 | lazy data-src / loading=lazy / IO / data-srcset | KIRMIZI (t4: 700×466) | YEŞİL 1400×933 (data-srcset) | data-srcset yok sayılıyor, data-src küçük |
| 05 | CSS background (inline/class/image-set/overlay) | KIRMIZI (t3 200×120, t4 sessiz) | YEŞİL 1200×720 | image-set ilk URL'yi alıyor; overlay yakalanmıyor |
| 06 | canvas | KIRMIZI (sessiz ×2) | YEŞİL 800×500 (taint→dürüst hata) | canvas yüzey değil |
| 07 | inline SVG | KIRMIZI (sessiz) | YEŞİL 400×250 | svg yüzey değil |
| 08 | data: URI (png + svg) | KIRMIZI (t2 svg: hata) | YEŞİL 300×200 | yalnız base64 raster |
| 09 | blob: URL | KIRMIZI (hata, kaynak çözülemedi) | YEŞİL 1200×800 | blob: reddediliyor |
| 10 | link'li thumbnail → href | YEŞİL | YEŞİL 1600×1066 | – |
| 11 | hotlink (Referer/Origin → 403) | KIRMIZI (hata) | YEŞİL (403→Referer'sız GM 200) | Referer'sız GM denemesi yok |
| 12 | CORS'suz host | YEŞİL | YEŞİL 900×600 | – |
| 13 | shadow DOM | YEŞİL | YEŞİL 1200×800 | – |
| 14 | 64px thumbnail (srcset w/x, overlay, data-src+srcset) | KIRMIZI (t3 sessiz, t4 320×320) | YEŞİL 1600×1600 | overlay; data-src srcset'ten önce |


## Mutantlar (eski davranışı geri getiren tek satır → matris KIRMIZI)

| mutant | sonuç | kırmızı desenler |
|---|---|---|
| srcset en küçüğü seç (`scored.sort` ters) | 10/14 | 02, 04, 13, 14 |
| data-srcset okuma (`srcsetAttrs=["srcset"]`) | 12/14 | 03, 04 |
| `<picture><source>` taranmaz | 13/14 | 03 |

Kanıt: `reports/k33/m1-smallest-srcset`, `m2-no-data-srcset`, `m3-no-picture-source`, aday: `reports/k33/cand`.

## Regresyon
- `bun run test`: 110/110 (embedded-preview birim testleri korunur: Google / <40px data: eski dar yolda kalır).
- Playwright chrome: yalnız bilinen `settings-ui` kırmızı; `copy-coverage` "unresolvable" fikstürü blob: yerine ftp: şemasına çevrildi (blob: artık desteklenen kaynak; test zayıflatılmadı, aynı asserti).
- Firefox (KOPPY_FIREFOX=firefox-1555): gecko-copy + stack-live 12 geçti, 1 skip.
- `@grant/@connect` değişmedi.

Not: önceki çökme `Correct your float "3e+0"` Hermes görev yazıcısındandı; run.mjs JSON yazar, YAML üretmez.