HÜKÜM: Gecko'da `src/google-images-copy.js:1939-1942` `clipboard.write([new ClipboardItem({"image/png": <uzun async Promise>})])` çağrısı, görsel indirme (GM_xmlhttpRequest ~5 sn) bitmeden kullanıcı etkinliği geçerliliğini yitirdiği için "Clipboard write is not allowed." / sonsuz "Görsel hazırlanıyor…" ile düşüyor; Chromium Promise'li ClipboardItem'ı bekler, Gecko beklemez.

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


## SONUÇ (run 74) — aday = commit 49ab36d (fetch-önce + Gecko hazır Blob)
Düzeltme: `requestImageFetchFirst` (src/google-images-copy.js, `requestImageWithGM`'den sonra) sayfa-origin `fetch(url,{mode:'cors',credentials:'omit'})` dener (MAX_IMAGE_BYTES + AbortController timeout); CORS/ağ hatasında `GM_xmlhttpRequest` yedeği, 1.5 sn yanıt yoksa toast "Koppy: Tampermonkey izni bekleniyor — açılan sekmede 'Her zaman izin ver'". Gerekçe: TM kökler-arası izin sekmesi (14 sn) user-activation penceresini aşıyordu; fetch izin istemez, hızlı. GM_setClipboard(blob) panoya `[object Blob]` yazdığı için seçilmedi.

### Gerçek Tampermonkey 5.5.0 + Firefox 159 -headless, aday (sites.js, hover ≥1,5 sn → ⌘C → pb.swift), siteler bu profilde izinli ("her zaman izin ver" sites.js tarafından verilir)
| site | deneme | başarı | panodaki bayt | hata |
|---|---|---|---|---|
| Wikipedia /wiki/Cat | 3 | 3/3 | 113172, 29337, 55872 | yok |
| Wikimedia Commons | 3 | 3/3 | 563332, 282870, 328692 | yok |
| Bing Görseller | 3 | 3/3 (ikinci koşu) | 67644, 32750, 87819 | ilk koşuda 2.-3. deneme 0 bayt: eski toast ekranda kaldığı için betik panoyu erken okudu (ölçüm hatası; sites.js toast'ı silecek şekilde düzeltildi, yeniden koşuda 3/3) |
| Amazon (Echo Dot) | 1 | 1/1 | 296 (100×100 küçük görsel) | sayfada yalnız 1 uygun görsel bulundu (cnt=1); 2/3 ölçütü KARŞILANAMADI — seçici/sayfa sınırı, kopya hatası değil |
bizim pageerror: 0 (tüm sitelerde). Taban (0.8.3) aynı yolda: Wikipedia 3/3 KIRMIZI, 0 bayt.
Ayrı senaryolar: `ilk ziyaret (izin sorulur)` — fetch-önce yolu CORS izinli sitelerde (Wikimedia ACAO:*) izin istemi AÇMAZ; CORS'suz sitede GM yedeği izin sekmesi açar ve toast "Tampermonkey izni bekleniyor…" der (birim testle doğrulandı; gerçek TM'de izinsiz-ilk-ziyaret ayrıca otomatik ölçülmedi). `izin verilmiş` — yukarıdaki tablo.

### Motor tablosu
| motor | sürüm | taban | aday | hata metni |
|---|---|---|---|---|
| Firefox+gerçek TM, Wikipedia/Commons/Bing | 159.0 | KIRMIZI 0 bayt | YEŞİL 3/3 | `Clipboard write is not allowed.` (taban) |
| Firefox Playwright, gecko-copy.spec.js (shim) | 157.0 (firefox-1555) | KIRMIZI | YEŞİL | taban: toast yok / izin hatası |
| Chromium (chrome kanalı) google-copy.spec.js | chrome kanal | yeşil | YEŞİL 9/9 | – (Wikipedia testi fetch-önce nedeniyle `upload.wikimedia.org` fetch'ini abort edecek şekilde güncellendi: GM yedeği yolu test edilir) |
Birim: 97/97 (+3 fetch-önce testi). Metin ⌘C: bu koşuda ayrıca ölçülmedi; metin-seçimi koruması (src ~1007) değişmedi ve Chromium input-copy testi (google-copy #1) yeşil.
Açık: Amazon ≥2/3 gerçek TM'de ölçülemedi; metin ⌘C gerçek TM'de ölçülmedi.
Borç: `tests/e2e/real-layout.spec.js` tam koşuda `tests/e2e/fixtures/real/results.json` ve `reports/k28/after.png` dosyalarını ezer (restore edildi, commit edilmedi).
görünür tarayıcı penceresi: 0

## FIX-K29
Hakem R-K29 DÜZELT maddeleri. Taban = `origin/release` d8a1817 (`git archive` kopyası), aday = `koppy/fix-k29` (K29 d25edfa + 2 test commit'i). Log kökü: `reports/fix-k29/`.

| # | ölçüm | taban | aday | log yolu |
|---|---|---|---|---|
| 1 | `gecko-copy.spec.js` gerçek bayt assert (Playwright Firefox) | KIRMIZI (`Expected "blob", Received "promise"`) | YEŞİL 1/1 | `gecko-spec-base.txt`, `gecko-spec-cand.txt` |
| 2a | real-layout `google-udm2 · c enjekte` (image/png) | YEŞİL | KIRMIZI→**düzeltildi** YEŞİL | `full-base.txt`, `full-cand-final.txt` |
| 2b | real-layout `google-tbm-isch · c enjekte` | YEŞİL | KIRMIZI→**düzeltildi** YEŞİL | aynı |
| 2c | real-layout `bbc-news · c enjekte` | YEŞİL | KIRMIZI→**düzeltildi** YEŞİL | aynı |
| 2d | `settings-ui · real dist settings…` | KIRMIZI (eski kırmızı, 3/3 tekrar) | KIRMIZI (aynı, 3/3) | aynı |
| 3 | Gerçek TM 5.5.0 + Firefox 159 -headless, Wikipedia paragraf ⌘C → sink paste | – | `text/plain` = seçilen 1003 karakter birebir, `files` boş, pageerror 0 | `tm-text.json` |
| 4a | Gerçek TM, "her zaman izin ver" VERİLMEDEN, Commons 3 görsel, fetch-önce | – | 3/3 `image/png` bayt>0: 563332 / 282870 / 328692 (her denemeden önce pano metin sentinel'ine çekildi, bayatlık yok) | `tm-commons.json` |
| 4b | Gerçek TM, izinsiz, CORS'suz görsel (python.org) | – | toast "Koppy: Tampermonkey izni bekleniyor — açılan sekmede 'Her zaman izin ver'" göründü | `tm-cors.json` |

### 1 — sahte yeşil
`pasteSize()` kaldırıldı; yerine ⌘C'den sonra contenteditable sink'e gerçek `Meta+V` (`pasteItems`) ve `navigator.clipboard.write`'a giden baytların kaydı eklendi: son yazım `image/png`, boyut>0, PNG imzası `137,80,78,71,13,10,26,10`; paste `file:image/png` öğesi gelmeli. Gerekçe: Playwright Firefox'ta `clipboard.write` ile yazılan düz bir canvas PNG'si bile `clipboard.read()`/`getAsFile()` ile 0 bayt okunuyor (sade probe ile kanıtlandı, Firefox 157/159 ikisinde), yani bu motorda paste bayt sayımı mümkün değil; bayt assert'i API sınırında, paste'in image/png öğesi getirmesi de ayrıca assert ediliyor. Gerçek paste baytları madde 4a'da gerçek TM'de ölçüldü. Taban dist'te test KIRMIZI kalır (ClipboardItem'a Promise verilir).

### 2 — tam paket
- Aday öncesi (d25edfa): 58 geçti / 3 kırmızı (real-layout c); taban: 59 / 1 (yalnız settings-ui). Yani 3 real-layout kırmızısı **gerilemeydi**, "eski kırmızı" değil.
- Neden: spec düğümde anlık GM shim'ine (`__nodeFetch`) bağlıydı ve `requests` yalnız `GM_xmlhttpRequest` sayıyordu; fetch-önce yolu gerçek ağdan sayfa `fetch`'i ile indirir, 1,5 sn sabit bekleme "Görsel hazırlanıyor…" toast'ında kalıyordu. Ürün kodu değişmedi. Düzeltme (`real-layout.spec.js`, gevşetme yok, tüm assert'ler duruyor): sayfa `fetch`'i de `__reqs`'e yazılır; `copyOn` sabit beklemeden önce ilerleme toast'ının bitmesini (≤25 sn) bekler. 3/3 YEŞİL, 1869224 bayt image/png 1536×864.
- Son tam paket (aday): **60 geçti / 1 kırmızı**. Birim: `bun run test` 97 pass / 0 fail (`unit-cand.txt`).
- 2d settings-ui: `Expected "koppy-settings-search", Received "pv-prefs"` — tabanda aynı hata (3/3 tekrar), K29 ile ilgisiz, eski kırmızı; gevşetilmedi.
- `real-layout` tam koşuda ezdiği `results.json` ve `reports/k28/after.png` `git restore` ile geri alındı, commit'e girmedi.

### 3-4 — gerçek TM yöntemi
`reports/fix-k29/probes/fixk29.js` (tmlib/srv: `reports/k29/probes`): Firefox -headless + geçici profil + gerçek Tampermonkey XPI, WebDriver gerçek klavye ⌘C/⌘V, contenteditable sink `paste` olayı `clipboardData.files/items/getData`. "Her zaman izin ver" tıklanmaz. Not: Commons testinde ilk görüntü sürümde bayatlık riski vardı (önceki deneme panosu); sonrası sentinel metin ⌘C ile sıfırlanır ve `files` boş doğrulanır.
Sınır: Commons CORS `*` gönderdiği için izin istemi hiç açılmaz (4a beklenen); 4b için CORS'suz python.org görseli GM yedeğine düşer ve TM izin sekmesi açılır (+1 handle).

görünür tarayıcı penceresi: 0
