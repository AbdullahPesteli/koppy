# Stack API uygulaması (K20)

Sözleşme: `~/.hermes/shared/koppy/STACK-API.md`. Kod: `bridge/KoppyBridge.swift` (`handleStack`).

- 6 rota: `POST /v1/stack/add`, `GET /v1/stack`, `GET /v1/stack/file/<id>`, `GET /v1/stack/path/<id>`, `POST /v1/stack/remove`, `POST /v1/stack/clear`.
- Depo: `~/Library/Caches/Koppy/stack/<id>.png` (0600, dizin 0700) + `index.json` (yeniden başlatmada kalıcı). Test için `--stack-dir <dizin>`.
- id = sha256(gövde) ilk 16 hex; aynı içerik → `duplicate:true`, sayaç artmaz. JPEG PNG'ye çevrilerek saklanır (id özgün baytlardan).
- Sınır 10 öğe / 150 MB; aşınca en eski çıkarılır, yanıtta `evicted` (birden fazlaysa `evictedAll`).
- Hatalar: 401 (X-Koppy-Token), 413 (>25 MB), 415 (tür/imza uyuşmaz), 404 (bilinmeyen id), 400 (bozuk görsel/gövde).
- Hız sınırı: yalnız başarısız token denemeleri 10/dk sayacına girer (HUD yoklaması engellenmesin); mevcut rotalar aynen.
- Not: sözleşmedeki 409 hiç dönmez; sınır her zaman evict ile 200 verir.
- Test: `sh bridge/tests/run.sh` (kendi köprü sürecini geçici port/token/dizinle başlatır; LaunchAgent'a dokunmaz).
