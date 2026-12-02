# K39 — Panoya dosya olarak da yaz (public.file-url)

Kök neden: Koppy panoya yalnız PNG yazıyordu; BTT clipboard sürüklemesi dosya tabanlı olduğu için
`public.file-url` olmayan kayıtlar sürüklenemiyordu. Artık köprü varsa her başarılı ⌘C, aynı PNG'yi
`POST /v1/clipboard/file`'a da gönderir; köprü dosyayı `~/Library/Caches/Koppy/clip/<sha256>.png`
olarak yazar ve panoyu tek öğede `public.png` + `public.tiff` + `public.file-url` ile kurar.
Köprü yoksa davranış değişmez (yalnız tarayıcının PNG yazımı). Yayın yapılmadı.

| öğe | dosya:satır | test | sonuç |
|---|---|---|---|
| `POST /v1/clipboard/file` (token, image/png, PNG imzası, 25 MB) | bridge/KoppyBridge.swift:333 | ClipboardFileTests: 200 / 401 / 415×2 / 400 / 404 | PASS |
| dosya `clip/<sha256>.png`, 0600, yoksa yaz (varsa LRU touch) | bridge/KoppyBridge.swift:353 | "file at clip/<sha256>.png", "file bytes == body", "same bytes reuse one file" | PASS |
| tek yazımda pano: png + tiff + file-url | bridge/KoppyBridge.swift:312 | ClipboardFileTests: one item, `public.file-url`, `public.png`, `public.tiff`, url→dosya, `readObjects(fileURLsOnly)` (adlandırılmış test panosu, GUI yok) | PASS |
| `clip/` en son 50 dosya (LRU, mtime) | bridge/KoppyBridge.swift:323 | 60 farklı PNG → 50 dosya, en eski silindi, en yeni panoda | PASS |
| test bayrakları `--clip-dir`, `--pasteboard` (genel panoya dokunmaz) | bridge/KoppyBridge.swift:631 | bridge/tests/run.sh (21/21) | PASS |
| mevcut bellek içi yazım yolu (`/v1/images`) korunur | bridge/KoppyBridge.swift:282 (değişmedi) | `--self-test` / dokunulmadı | değişmedi |
| Userscript: ⌘C sonrası best-effort dosya gönderimi | src/google-images-copy.js:1951, çağrı :2423 | clipboard-file.spec: 3 ⌘C → 3 çağrı, hepsi gerçek PNG imzası + bayt eşit | PASS |
| aynı taşıma, farklı uç (`createClipboardFilePush`) | src/google-images-copy.js:1672 | stack-push.spec (3) + unit 116/116 | PASS |
| köprü yok / 404 / token yok → kopya yine başarılı, hata toastu yok; tek-seferlik uyarı dili (`warnBridge`) aynı | src/google-images-copy.js:1951 | clipboard-file.spec: eski köprü 404, köprü kapalı, token yok | PASS |
| Stack akışı bozulmaz (`/v1/stack/add` ayrı çağrı) | src/google-images-copy.js:2424 | clipboard-file.spec (3 add) + StackAPITests 25/25 | PASS |
| Gecikme: ⌘C → "Kopyalandı" ≤ taban +200 ms | src/google-images-copy.js:2423 (fire-and-forget) | clipboard-file.spec latency: medyan taban 1.0 ms, dosyalı 0.6 ms, fark −0.4 ms | PASS |
| `@grant/@connect` değişmez; tam paket | dist/Koppy.meta.js (diff yok) | `npm run build`; Playwright chrome 92/92; `npm test` 116/116 | PASS |

Notlar
- Gerçek köprü (127.0.0.1:47651) ve genel pano kullanılmadı; testler geçici port + adlandırılmış pano ile kendi köprü sürecinde koştu (`sh bridge/tests/run.sh`).
- Gerçek BTT sürüklemesi GUI gerektirdiği için host'ta denenmedi; kanıt pano tiplerinin okunmasıdır (CleanShot kayıtlarıyla aynı tip kümesi).
- Dosya yazımı köprüde olduğundan, tarayıcının kendi PNG yazımını köprü yazımı (aynı PNG) üzerine yazar; köprü yoksa tarayıcı yazımı kalır.
