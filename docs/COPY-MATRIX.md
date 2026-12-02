harness: 15/15 · taban(0.10.0) 14/15 · mutant 14/15 (15. desen kırmızı) · canlı Amazon 425×425, Unsplash 3000×4500 · sessiz hata 0 · görünür pencere 0

# K33/K38 — kopyalama matrisi (15 desen)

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
| 15 | 100px yer tutucu + atada 425px gerçek görsel (t1 kardeş img, t2 ata `data-old-hires`, t3 ata `a[href]`, t4 saydam katman altındaki img) | KIRMIZI 0.10.0 (t1,t2,t4 100×100) | YEŞİL 425×425 ×4 | küçük öğede ata araması yok (K38) |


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

## K38 — küçük öğede büyük kaynak (0.10.0 → aday)

Kaynak merdivenine **yakın-ata araması** eklendi (`nearAncestorCandidates`): öğe görünürde < 200 px ya da `naturalWidth` < 400 ise, ≤ 4 seviye ata içinde (b) daha büyük yüklü `img` (≤ 4 img'li kapsayıcı), (c) görsel uzantılı `a[href]`, (d) büyük-kaynak öznitelikleri (desen: `data-*hires/large*/big*/zoom*/full*/a-image-source` + `{url:[w,h]}` haritaları; site adı yok), (e) saydam katman/lens ise altındaki yüklü `img`. Eşitlikte merdiven sırası, farklı boyutta en büyük gerçek boyut kazanır. Yalnız hover'da bir kez, `requestIdleCallback` (timeout 250 ms) ile ertelenir; ⌘C yolunda ek iş yok.

Unsplash: **ürün kusuruydu** (araç değil). `<img src=…w=3000>` srcset'te yok (srcset en fazla 2000w'ye gider) → eski merdiven srcset'in en büyüğünü (2000×3000) seçiyordu; sayfa 3000×4500 sunuyor. Düzeltme: idle'da bir kez, srcset'te olmayan `src` ile srcset'in en büyüğünün gerçek `naturalWidth`'i ölçülür, büyük olan öne alınır. `tools/live` beklenen hesabı değişmedi.

| ölçüm | 0.10.0 | aday |
|---|---|---|
| yerel matris | 14/15 (15 kırmızı) | 15/15 |
| mutant (ata araması kapalı) | – | 14/15 (15 kırmızı) |
| canlı Amazon (gerçek TM, Firefox headless) | 100×100 | 425×425 |
| canlı Amazon mutantla | 100×100 | – |
| canlı Unsplash | 2000×3000 | 3000×4500 |

Kanıt: `reports/k38/{base,cand,mut}`. Canlı koşu: `tools/live/probes/sites.js <dist> amazon|unsplash`.
