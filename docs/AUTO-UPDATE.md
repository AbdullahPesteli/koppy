# Otomatik güncelleme (K30)

Sorun: `@updateURL` ve `@downloadURL` aynı ~6 MB `Koppy.user.js` dosyasını gösteriyordu; her denetim 6 MB indiriyor, elle güncellemede kurulum ekranındaki kod görüntüleyici kilitleniyordu.

## Çözüm
- `@updateURL` → `https://raw.githubusercontent.com/AbdullahPesteli/koppy/release/dist/Koppy.meta.js` (yalnız başlık bloğu).
- `@downloadURL` → tam `dist/Koppy.user.js` (değişmedi).
- Tampermonkey meta.js'i arka planda okur; `@version` büyükse tam dosyayı kurulum ekranı açmadan indirip kurar — yeter ki yeni `@grant`/`@connect` eklenmemiş olsun.
- Panel içi sürüm denetimi (`GM_xmlhttpRequest`) artık meta.js'i okur (birkaç KB). "URL'yi kopyala" tam `.user.js` kurulum URL'sini kopyalar.
- Panel metni: "Tampermonkey güncellemeyi kendisi yapar; hemen istersen Tampermonkey menüsü → 'Kullanıcı betiği güncellemelerini denetle'".

## Tasarım gerekçesi
`scripts/build.mjs` meta.js'i, son kaynak metninin `// ==UserScript==`…`// ==/UserScript==` diliminden üretir: ayrı elle yazılmış kopya yok, başlık yapısal olarak birebir aynıdır. `scripts/release-check.mjs` meta.js varlığını, başlık eşitliğini, `@version` = package.json'u ve yeniden üretimde meta.js eşitliğini denetler; biri bozuksa FAIL.

## Kanıt (0.8.3 tabanı, sürüm bump yok)
- `dist/Koppy.meta.js`: **3679 bayt** (3,6 KB) — `dist/Koppy.user.js`: 6 255 524 bayt (~6,2 MB); ~1700 kat küçük.
- Başlık eşitliği: `cmp <(sed -n '1,/==\/UserScript==/p' dist/Koppy.user.js) dist/Koppy.meta.js` → özdeş. Testler: `tests/unit/koppy-update.test.js` (K30 blokları), `release-check`.
- `@grant`/`@connect` farkı = **0**: `origin/release` (0.8.3) başlığı ile karşılaştırıldı (`@connect` + `@grant` toplam 28 satır; `diff` boş). Test: "K30 @grant/@connect lists are identical to origin/release". `@require/@match/@include/@run-at/@noframes` de aynı.

## Uyarı
Yeni `@grant` veya `@connect` eklenirse Tampermonkey sessiz güncellemeyi durdurup izin ekranı açar; birim test bunu kırmızıya çevirir. Bilinçli ekleme gerekiyorsa testin referansı ve kullanıcı bilgilendirmesi birlikte güncellenmeli.

## Doğrulama
`bun run test` → 100/0; `playwright test update-check control-deck` → 5/5. Görünür tarayıcı penceresi: 0.
