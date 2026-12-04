# FIX-K42 visual/report notes

## Kare değerlendirmesi
D.png'de başlık bulunmadığı için panel başlığını sadeleştirdim: yalnız K/Koppy ve kapatma (×) kaldı. `Tüm komutlar ⌘K` tam genişlikte alt eylem. `Önizleme ⌘ basılı` etiketi korunup düzeltildi; durum noktasını kaldırdım. `5-hata.png` tek satır olarak `Sürüm denetlenemedi` ve `Yenile` gösteriyor; ellipsis uygulanmış olsa da mevcut içerik kısalmıyor. Kurulu sürüm karede gerçek dist @version 0.10.3.

## Ölçüm ve doğrulama
- Kaynak CSS: panel yüzeyi `#18191c` = RGB(24,25,28); `.line` `#1b1d21` = RGB(27,29,33); fark (3,4,5), 3 kanalın tümü farklı.
- Kareler: `1-bos.png`, `3-uc-kopya.png`, `4-cmdk.png`, `5-hata.png` (Chromium headless, Playwright; `surface-v3.spec.js`).
- Test değişiklik kaydı:
  - settings-continuity / eski iddia: geri dönünce 3 öğe var / yeni iddia: açılmış ayar ayrıntısından dönüşte boş durum prompt'u mevcut / neden: fixture artık `openDeck()` ile boş demet açıyor, gerçek K42 metin/DOM'u doğrulanmalı.
  - surface-v3 update / eski iddia: 0.9.0 → 0.9.1 / yeni iddia: dist'ten okunan kurulu sürüm 0.10.3 → 0.10.4 / neden: SemVer karşılaştırması eski hardcode'a bağlı kalmasın.
  - surface-v3 modifier / eski iddia: Ctrl / yeni iddia: Command ve `Önizleme ⌘` / neden: tasarım ve K42 başlangıç tercihi Command kullanıyor.
- Unit: 122/122 geçti (`node --test --test-force-exit tests/unit/*.test.js`).
- Tam Playwright: 126 testte 125 geçti, 1 skipped, 0 failed (`bunx --no-install playwright test --reporter=line`).
- `@grant/@connect` header listesi HEAD ile byte-normalize satır karşılaştırmasında aynı: diff 0.
- Kısıt: render runner'ında Chromium ikilisi mevcut olmadığından tarayıcıdan `getComputedStyle` piksel sorgusu çalıştırılamadı; yüzey renk değeri kaynak CSS'ten ölçüldü. UI kareleri E2E headless üretiminden.
