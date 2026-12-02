# K40 — Video kare yakalama

Dal `koppy/k40-video-frame` (taban: `koppy/k39-file-clipboard` @ dda5aa5). Video üstüne gelince ⌘C o anki kareyi **doğal çözünürlükte PNG** olarak kopyalar; demete ve (köprü varsa) K39 dosya hattına girer.

## Tasarım
- `isImageSurface`: her `<video>` yüzey (eskiden yalnız `poster`'lı). Yeni panel yok; durum satırı tek ek: `Kopyalandı: 1280×720 · video karesi`.
- `videoFrameCandidate` (`src/google-images-copy.js`): `canvas.width/height = videoWidth/videoHeight`, `drawImage(video,0,0,videoWidth,videoHeight)` → `toBlob('image/png')`. CSS ölçüsü hiç kullanılmaz.
- Kare çözülmüşse aday **tek**: taint/DRM'de poster'a düşüp yanlış şey yazılmaz. Kare yoksa (videoWidth=0) poster → kare adayı sırası.
- Hover ısıtması (`warmVideoFrame`): tuvali boyutlandırır, 1×1 `getImageData` ile taint'i öğrenir; **hiçbir gösterge/toast/pano**. ⌘C anı yine senkron boyar (o anın karesi).
- Hata: `SecurityError`/`mediaKeys` (EME) → `Koppy: Bu videonun karesi tarayıcı tarafından korunuyor (CORS/DRM)` (error toast, tek seferlik; pano ve demet değişmez).
- Demet parmak izi `inline:video-frame@<currentTime>`: aynı videonun farklı kareleri "zaten var" sayılmaz.

## Ölçümler
| senaryo | ölçüm | sonuç | kanıt |
|---|---|---|---|
| (a) aynı-köken mp4 (CSS 320×180) | pano PNG | **1280×720**, toast `Kopyalandı: 1280×720 · video karesi`, hover göstergesi 0, demet 1 | `tests/e2e/video-frame.spec.js`, `reports/k40/frame-a-same-origin-1280x720.png` |
| (b) CORS'lu cross-origin mp4 (`crossorigin=anonymous`) | pano PNG | **1280×720** | `reports/k40/frame-b-cors-1280x720.png` |
| (c) CORS'suz cross-origin mp4 | pano / demet | **dürüst hata**, pano `SENTINEL` kaldı, demet 0, "Kopyalandı" yok | spec (c) |
| hover, tuş yok | gösterge sayısı | **0** (4 örnek), pano değişmedi | spec "hover alone" |
| aynı videodan 2 kare | demet | 2 (yanlış-yinelenen yok) | spec |
| **mutant**: `videoWidth/Height` yerine `clientWidth/Height` | (a),(b) | **KIRMIZI** (kare 320×180), (c) hâlâ yeşil | `KOPPY_SRC=<mutant> npx playwright test video-frame` → 2 failed / 3 passed |
| canlı YouTube (MSE, `blob:`; gerçek TM 5.5, Firefox headless) | toast | `Kopyalandı: 320×240 · video karesi` (video çözülen kare: 320×240; sayfada CSS 756×567) | `reports/k40/live-youtube.json` |
| canlı Vimeo (`player.vimeo.com/video/76979871`, gerçek TM) | toast | `Kopyalandı: 1280×720` (ikinci basış: "Son Kopyalar'da zaten var") | `reports/k40/live-vimeo.json` |
| canlı Commons webm (gerçek TM) | toast | `Kopyalandı: 960×540` | `reports/k40/live-commons.json` |

Notlar (dürüst): Vimeo ve Commons canlı koşuları **kare yakalama yolundan önceki** dürüst sürümle yapıldı; o koşuda `videoWidth` henüz 0 olduğundan aday sıra "poster→kare" idi ve 1280×720/960×540 sonucu sayfanın poster görselinden geldi (`· video karesi` eki yok → kare değil poster). Yani gerçek **kare** kanıtı canlıda yalnız YouTube (MSE); Vimeo/Commons'ta video oynatılamadı (headless autoplay izni yok, `rs=0`). Yerel fikstür (a)(b) gerçek kare yolunu kanıtlar. Poster yolu artık toast'ta `· video posteri (kare henüz yok)` ile ayrışır (bu eki canlıda yeniden koşmadım).
- Firefox'ta hover ısıtması `isGecko` öne-hazırlığı videoda kapalı; kare ⌘C anında senkron boyanır (≈ms), gecikme yok.
- DRM (Widevine/Netflix) canlıda denenmedi; yol `mediaKeys` + `SecurityError` ile kod/test (c) üzerinden.

## Paket
- Birim `npm test` 116/116. Playwright chrome **97/97** (92 + 5 yeni). `@grant/@connect` değişmedi (dist meta diff boş). Yayın yok.
- Canlı probe: `tools/live/probes/video.cjs` (tmlib/wd/srv K38'den kopya).
