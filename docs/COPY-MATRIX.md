# K33 — kopyalama matrisi (ara tablo: yalnız taban ölçümü)

Yerel fikstür matrisi: `node tools/site-matrix/run.mjs --dist <dist> --label <ad>` (headless Chrome, gerçek ⌘C, gerçek pano geri okuma; görünür pencere 0).
Taban = 0.9.0 (`6ab4e74`) dist'i. Ölçüm: `reports/k33/base/matrix.json`.

| # | desen | taban 0.9.0 | aday | neden |
|---|---|---|---|---|
| 01 | düz img src | YEŞİL | – | – |
| 02 | yalnız srcset (1600w, DOM 96px; virgüllü URL) | YEŞİL | – | – |
| 03 | picture avif/webp + lazy `<source data-srcset>` | KIRMIZI (t2: 800×533 fallback) | – | data-srcset okunmuyor |
| 04 | lazy data-src / loading=lazy / IO / data-srcset | KIRMIZI (t4: 700×466) | – | data-srcset yok sayılıyor, data-src küçük |
| 05 | CSS background (inline/class/image-set/overlay) | KIRMIZI (t3 200×120, t4 sessiz) | – | image-set ilk URL'yi alıyor; overlay yakalanmıyor |
| 06 | canvas | KIRMIZI (sessiz ×2) | – | canvas yüzey değil |
| 07 | inline SVG | KIRMIZI (sessiz) | – | svg yüzey değil |
| 08 | data: URI (png + svg) | KIRMIZI (t2 svg: hata) | – | yalnız base64 raster |
| 09 | blob: URL | KIRMIZI (hata, kaynak çözülemedi) | – | blob: reddediliyor |
| 10 | link'li thumbnail → href | YEŞİL | – | – |
| 11 | hotlink (Referer/Origin → 403) | KIRMIZI (hata) | – | Referer'sız GM denemesi yok |
| 12 | CORS'suz host | YEŞİL | – | – |
| 13 | shadow DOM | YEŞİL | – | – |
| 14 | 64px thumbnail (srcset w/x, overlay, data-src+srcset) | KIRMIZI (t3 sessiz, t4 320×320) | – | overlay; data-src srcset'ten önce |
