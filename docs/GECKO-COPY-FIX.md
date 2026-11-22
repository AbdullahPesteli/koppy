HÜKÜM (ÖN — gerçek TM’de aday henüz kırmızı, bkz. alttaki bölüm): Gecko'da `src/google-images-copy.js:1939-1942` `clipboard.write([new ClipboardItem({"image/png": <uzun async Promise>})])` çağrısı, görsel indirme (GM_xmlhttpRequest ~5 sn) bitmeden kullanıcı etkinliği geçerliliğini yitirdiği için "Clipboard write is not allowed." / sonsuz "Görsel hazırlanıyor…" ile düşüyor; Chromium Promise'li ClipboardItem'ı bekler, Gecko beklemez.

görünür tarayıcı penceresi: 0 (Firefox `-headless -no-remote`, geçici profil; Playwright headless)

## Ölçüm tablosu (ön)

| motor | sürüm | taban (0.8.3, origin/release) | aday | hata metni |
|---|---|---|---|---|
| Firefox + GERÇEK Tampermonkey 5.5.0 (geckodriver, geçici profil, xpi sahibin profilinden OKUNUP kopyalandı) / Wikipedia | Firefox 159.0 | KIRMIZI: 3 denemede panoya 0 bayt; toast "Görsel hazırlanıyor…" takılı / "Koppy: Clipboard write is not allowed." | henüz yok | `Clipboard write is not allowed.` |
| aynı, yerel fixture (data: URI, anında hazır) | Firefox 159.0 | toast "Önizleme kopyalandı: 300×200"; sistem panosu DEĞİŞMEDİ ama sayfa içi paste `image/png:969` → fixture'da çalışır | – | yok |
| Playwright firefox-1555 (headless), GM shim, yerel fixture | Firefox 157.0 | `clipboard.write` ok, pano `image/png` 0 bayt okuma (Playwright'ta navigator.clipboard.read yok/0) | – | – |
| Playwright Chromium (chrome kanalı) shim fixture | 158.0.8127.37 | YEŞİL: toast "Kopyalandı: 1×1", pano image/png 87 bayt | – | yok |

## Deney: Tampermonkey içinde `clipboard.write` biçimleri (fixture, paste ile doğrulandı)
A Promise(canvas) / B hazır blob Promise / E unsafeWindow.navigator.clipboard: image/png:969 OK.
Gecikmeli Promise 100 ms…30 s: fixture'da hepsi OK (aktivasyon fixture'da korunuyor).
C/D `GM_setClipboard(blob|ArrayBuffer,'image/png')`: panoya `[object Blob]` METİN yazar → KULLANILAMAZ.
GM_xmlhttpRequest Wikipedia: load 200, ~5.5 sn (tüm seçenek varyantları).

## Kanıt/log yolları
- Probe betikleri: `reports/k29/probes/` (wd.js geckodriver istemcisi, tmlib.js TM kurulum, run3.js, sites.js, exprun.js, exp*.user.js)
- Pano okuma: reports/k29/probes/pb.swift (NSPasteboard)

## Kurulum notu (gerçek TM yolu)
geckodriver 0.37 + `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`, `moz/addon/install {temporary:true}`, ardından `http://127.0.0.1:47999/Koppy.user.js` sekmesinde `ask.html` "Yükle" düğmesi tıklanır. Çalışıyor.

## Gerçek TM: aday KIRMIZI (izin istemi)

Ölçüm (run 73, 14:2x–14:33, gerçek Tampermonkey 5.5.0, Firefox 159 `-headless`, geçici profil, aday dist = commit 1aa1d6c, Wikipedia /wiki/Cat, hover ≥1 sn sonra ⌘C):
- 3/3 deneme: toast `Koppy: Görsel hazırlanıyor…` sonra `Koppy: Görsel zaten hazırlanıyor…`, panodaki bayt 0. Aday gerçek ortamda henüz YEŞİL DEĞİL.
- Neden: ısıtma/indirme isteği `GM_xmlhttpRequest` ile yeni alana (thumb.wikimedia.org) gidiyor; Tampermonkey "Bir kullanıcı betiği kökler arası bir kaynağa erişmek istiyor" izin sekmesini (ask.html, 14 sn zaman aşımı) açıyor ve istek orada asılı kalıyor. Ölçülen ~5 sn "indirme" büyük olasılıkla bu izin beklemesi. İlk ziyaret (izin sorulur) ile "Her zaman izin ver" verilmiş durum ayrı senaryolar; izinli durum ölçümü TM ask.html düğmesi otomasyonu (probes/prime.js, sites.js) henüz çalışmadığı için tamamlanmadı.
- `tests/e2e/gecko-copy.spec.js` (Playwright firefox + GM shim): taban KIRMIZI (Promise'li ClipboardItem), aday YEŞİL. Bu shim'li fixture kabul değildir; gerçek TM sonucu kırmızı.
- Chromium: google-copy + copy-coverage 16/16 yeşil; birim 96/96 (bun run test, +2 Gecko testi).

Karar (Jack, teknik): görsel indirmede önce sayfanın `fetch(url, {mode:'cors', credentials:'omit'})` yolu denenecek (Wikimedia `access-control-allow-origin: *`; TM izni istemez, hızlı). `GM_xmlhttpRequest` yalnız CORS başarısız olursa yedek. İzin istemi açıldığında toast "Tampermonkey izni bekleniyor — açılan sekmede 'Her zaman izin ver'" demeli; "zaten hazırlanıyor" diye sessiz dönülmemeli. Kod değişikliği sonraki koşuda; devam noktası: `src/google-images-copy.js` requestImageWithGM (~523) önüne fetch-önce yolu.
