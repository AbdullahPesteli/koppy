# Yüzey v3 (K36) — demet şeridi ana yüzey, ⌘K komut listesi

Taban `koppy/k35-panel-v2` 0e1fa78. Sahip kararı: eski yüzey korunmaz. Ürünün kimliği **demet**. Yeni protokol yok; `@grant/@connect` değişmedi (dist başlığı K35 ile aynı). `docs/PANEL-V2.md` bu belgeyle **geçersiz**.

| öğe | kaynak | gerçek veri | test |
|---|---|---|---|
| Demet şeridi: 3 sütun × 56 px, 6 px aralık, hover'da tek × | `src/koppy-control-deck.js` `renderBody`, CSS `.grid/.tile/.remove` | köprü bağlı + öğe varsa `GET /v1/stack` `items`; yoksa sayfanın yerel demeti (`getStackItems`) | `surface-v3.spec` "three real copies" (kare 56×56, adım 62 px), unit "strip shows the real local bundle" |
| Küçük resim | köprü: `GET /v1/stack/file/<id>` (`koppy-bridge.js` `stackFile`); yerel: kendi Blob'u. Orijinal dosya nesne URL'si olarak gösterilir (küçültülmüş kopya yok) | evet | "every tile loads a real image" |
| Boş durum "Henüz kopya yok" | `.empty` | evet | "empty bundle is honest" (e2e + unit) |
| × (tek öğe) / `Temizle` | köprü: `POST /v1/stack/remove` / `clear` (mevcut uçlar); yerel: `removeStackItem` / `clearStack` | evet | "× removes ONE item on the bridge; Temizle clears" |
| Alt satır `3 görsel · 2,4 MB` | `formatBytes` (Türkçe ondalık) | toplam gerçek bayt | unit `formatBytes`, e2e `.summary` |
| Sürükle-bırak (Finder) | `<img draggable>`; `dragstart` → `DownloadURL: image/png:<ad>:blob:…` (Chromium'un dosya bırakma yolu); Gecko'da `<img>` yerel sürüklenir | orijinal bayt (240×160 doğrulandı) | "tiles are draggable and carry the real file" (yalnız chromium) |
| Durum satırı (tek satır) | `statusModel`: `Köprü Bağlı · Son kopya 2 sn · 0.9.0 güncel`; sorunda kırmızı + tek eylem `Yeniden bağlan` (Kapalı) / `Anahtarı gir` (Anahtar eski/yok → Tüm ayarlar) / `Yenile` (yeni sürüm) | `stackStatus`, `lastCopyAt`, `Koppy.meta.js` | unit `statusModel`, e2e Kapalı/Anahtar eski/Anahtar yok/Yenile/meta okunamadı |
| İki anahtar | `Önizleme ⌘ basılı` = `floatBar.globalkeys.*`; `Kopyalarken demete ekle` = GM `koppy.stackOnCopy` (varsayılan açık; kapalıyken ⌘C panoya yazar, demete eklemez) | evet | "the two switches are real settings…" |
| ⌘K komut listesi | `⌘K`/`Ctrl+K` (panel açıkken) veya başlıktaki `⌘K` düğmesi; `Koppy` yazınca: Demeti temizle · Köprüyü test et · Sürümü kontrol et · Tüm ayarlar; ↑↓ döner, Enter çalıştırır, Esc kapatır ve odağı `⌘K` düğmesine geri verir; Tab serbest | `role=combobox/listbox/option`, `aria-activedescendant` | "Cmd+K list…", "screen-reader names" |
| `Köprüyü test et` | yan etkisiz `GET /v1/stack` (panoya 2 piksel **yazmaz**) | evet | e2e |
| `Sürümü kontrol et` | `createUpdateChecker` → `Koppy.meta.js` | evet | `koppy-update.test`, `update-check.spec` |
| `Tüm ayarlar` | `KoppySettingsUI.openSecure` (ayrıntılı ayar çerçevesi aynen) | evet | `settings-ui.spec` (**yeşil**), `settings-continuity`, `settings-bridge-onboarding` |

## Silinenler
Gelişmiş görünüm (Kontrol/Davranış/Araçlar sekmeleri, kart yığını, güncelleme kartı, URL kopyala, ham sürüm bağlantısı, Galeri/Birleştir/Tanı araçları, Son N, sabitle), Kopya sesi yer tutucusu, sürüm çipi, üç hücreli şerit, Araç çubuğu / Süzülen boyut satırları (ayrıntılı ayar ekranında duruyor), `acceptRecentCopies` bağlantısı panelden (rozet ve köprü yazımı aynen çalışır). Menü komutu `Koppy · Kontrol Merkezi` adını korudu (testler/kullanıcı alışkanlığı).
`panel-v2.spec`, `k35-compare.cjs` silindi; yerine `tests/e2e/surface-v3.spec.js`.

## Görsel dil
Koyu nötr (#1c1c1e, hairline #3a3a3c), SF Pro, tek vurgu `#5b7cfa` (anahtar, seçili komut, Temizle); gölge/gradyan/kart yok. Panel 340 → **284 px**. Kare kanıtı: `reports/k36/1-bos.png`, `2-cmdk.png`, `3-uc-kopya.png` (gerçek derlenmiş userscript, headless; görünür tarayıcı penceresi: 0).

## Bilinen sınırlar
- Finder'a bırakma **gerçek Finder'da host'ta denenmedi** (kural 4b: canlı GUI yok). Kanıt: `dragstart` verisi (`DownloadURL`) + sürüklenen kaynağın orijinal boyutu. Safari/Firefox'ta `DownloadURL` yok; Firefox `<img>`'i yerel sürükler.
- Sürüklenen dosya adı bridge'deki addır (`koppy-….png`).
- Köprü yokken demet bu sayfanın demetidir (sekmeler arası paylaşılmaz); köprü bağlıyken ve öğe varsa köprünün demeti gösterilir.
- Kopya yapılıp köprü `add` henüz dönmediyse şerit yerel öğeleri 700 ms'ye kadar gösterir, sonra köprü listesine geçer.
