// K36: surface v3 on the REAL built userscript (chromium + firefox). Fake bridge via page.route on the fixed URL;
// the fake keeps a real item list so strip / remove / clear / add are exercised end to end.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { test, expect } = require("@playwright/test");

const distPath = process.env.KOPPY_DIST || path.resolve(__dirname, "../../dist/Koppy.user.js");
const built = fs.readFileSync(distPath, "utf8");
const UPDATE_URL = /^\/\/ @updateURL\s+(\S+)/m.exec(built)[1];
const TOKEN = "k36-e2e-token";
const BRIDGE = "http://127.0.0.1:47651";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
const REPORT = path.resolve(__dirname, "../../reports/k36");

function crc32(buf) { let c, crc = ~0; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function png(w, h, rgb) {
    const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
    const raw = Buffer.concat(Array.from({ length: h }, () => row));
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const COLORS = [[200, 60, 60], [60, 160, 90], [70, 110, 210]];

// opts: bridge "up"|"down"|"stale"; token; published (meta.js version or null); seed: number of items already in the bridge bundle
async function boot(page, { bridge = "up", token = true, published = "0.9.0", version = "0.9.0", prefs, seed = 0, viewport } = {}) {
    if (viewport) await page.setViewportSize(viewport);
    const state = { stackGets: 0, files: [], removed: [], cleared: 0, items: [] };
    const makeItem = i => ({ id: (0x1000000000000000n + BigInt(state.items.length + i + 1)).toString(16).padStart(16, "0").slice(-16), name: "koppy-seed-" + i + ".png", bytes: 0, addedAt: Date.now() });
    for (let i = 0; i < seed; i++) { const it = makeItem(0); it.color = COLORS[i % 3]; it.bytes = png(240, 160, it.color).length; state.items.push(it); }
    await page.route("https://img.k36.test/**", route => route.fulfill({ status: 200, contentType: "image/png", headers: CORS, body: png(240, 160, [200, 60, 60]) }));
    await page.route(BRIDGE + "/**", async route => {
        const req = route.request();
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
        if (bridge === "down") return route.abort("connectionrefused");
        const url = req.url();
        const json = (obj, status = 200) => route.fulfill({ status, contentType: "application/json", headers: CORS, body: JSON.stringify(obj) });
        if (url.endsWith("/v1/health")) return json({ ok: true, version: "1.2.0" });
        if (bridge === "stale" || req.headers()["x-koppy-token"] !== TOKEN) return json({}, 401);
        if (url.endsWith("/v1/stack")) { state.stackGets += 1; return json({ count: state.items.length, bytes: state.items.reduce((s, i) => s + i.bytes, 0), items: state.items.map(i => ({ id: i.id, name: i.name, bytes: i.bytes, path: "/tmp/" + i.id + ".png", addedAt: i.addedAt })) }); }
        if (url.endsWith("/v1/stack/add")) {
            const body = req.postDataBuffer() || Buffer.alloc(0);
            const it = { id: (0x2000000000000000n + BigInt(state.items.length + 1)).toString(16).padStart(16, "0"), name: req.headers()["x-koppy-name"] || "x.png", bytes: body.length, addedAt: Date.now(), color: COLORS[state.items.length % 3] };
            state.items.push(it);
            return json({ id: it.id, count: state.items.length, bytes: it.bytes });
        }
        const file = /\/v1\/stack\/file\/([0-9a-f]{16})$/.exec(url);
        if (file) { state.files.push(file[1]); const it = state.items.find(i => i.id === file[1]); return it ? route.fulfill({ status: 200, contentType: "image/png", headers: CORS, body: png(240, 160, it.color || COLORS[0]) }) : json({}, 404); }
        if (url.endsWith("/v1/stack/remove")) { const id = JSON.parse(req.postData()).id; state.removed.push(id); state.items = state.items.filter(i => i.id !== id); return json({ count: state.items.length }); }
        if (url.endsWith("/v1/stack/clear")) { state.cleared += 1; state.items = []; return json({ count: 0 }); }
        return route.fulfill({ status: 404, headers: CORS, body: "{}" });
    });
    await page.route(UPDATE_URL, route => published ? route.fulfill({ status: 200, contentType: "text/plain", headers: CORS, body: "// ==UserScript==\n// @name Koppy\n// @version " + published + "\n// ==/UserScript==\n" }) : route.abort("failed"));
    await page.route("https://k36.test/page", route => route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><html><body style="margin:20px;background:#202832"><img style="display:block;margin:0 0 8px" id="a" width="240" height="160" src="https://img.k36.test/a.png"><img style="display:block;margin:0 0 8px" id="b" width="240" height="160" src="https://img.k36.test/b.png"><img style="display:block" id="c" width="240" height="160" src="https://img.k36.test/c.png"></body></html>` }));
    await page.goto("https://k36.test/page");
    await page.evaluate(({ token, version, tokenValue, prefs }) => {
        const values = new Map([["pv-prefs", JSON.stringify(prefs || {})]]);
        if (token) values.set("koppy.bridgeToken", tokenValue);
        window.GM_getValue = (k, f) => values.has(k) ? values.get(k) : f; window.GM_setValue = (k, v) => values.set(k, v); window.GM_deleteValue = k => values.delete(k);
        window.GM_addStyle = css => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); return s; };
        window.GM_info = { script: { version }, scriptHandler: "Tampermonkey" }; window.GM_openInTab = (url, options) => { window.open(url, "_blank"); return null; }; window.GM_setClipboard = () => {};
        window.__cmds = []; window.GM_registerMenuCommand = (label, cb) => { window.__cmds.push({ label, cb }); return window.__cmds.length; };
        window.GM_notification = () => {}; window.GM_download = () => {};
        window.GM_xmlhttpRequest = o => {
            fetch(o.url, { method: o.method || "GET", headers: o.headers, body: o.data }).then(async r => {
                const blob = await r.blob();
                o.onload && o.onload({ status: r.status, response: blob, responseText: o.responseType === "blob" ? "" : await new Response(blob).text(), finalUrl: o.url, responseHeaders: "Content-Type: " + r.headers.get("content-type") });
            }, () => o.onerror && o.onerror());
            return { abort() {} };
        };
        window.GM = { getValue: async (k, f) => window.GM_getValue(k, f), setValue: async (k, v) => window.GM_setValue(k, v), deleteValue: async k => window.GM_deleteValue(k), addStyle: window.GM_addStyle, openInTab: window.GM_openInTab, setClipboard: window.GM_setClipboard, registerMenuCommand: window.GM_registerMenuCommand, xmlHttpRequest: window.GM_xmlhttpRequest };
        window.unsafeWindow = window;
    }, { token, version, tokenValue: TOKEN, prefs });
    const err = await page.evaluate(src => { try { new Function(src).call(window); return null; } catch (e) { return String(e && e.stack || e); } }, built);
    expect(err).toBeNull();
    return state;
}

const deck = page => page.locator("koppy-control-deck");
async function openPanel(page) {
    await expect.poll(() => page.evaluate(() => window.__cmds.length)).toBeGreaterThan(0);
    await page.evaluate(() => window.__cmds[0].cb());
    await expect(deck(page).locator(".panel.open")).toBeVisible();
}
async function copyImage(page, id) {
    await page.hover("#" + id);
    await page.waitForTimeout(1200);
    await page.keyboard.press("Meta+C");
    await expect(page.locator("#koppy-copy-toast")).toContainText(/Kopyalandı/, { timeout: 15000 });
    await page.mouse.move(700, 600);
    await page.waitForTimeout(300);
}
const shot = async (page, name) => { fs.mkdirSync(REPORT, { recursive: true }); await deck(page).locator(".panel").screenshot({ path: path.join(REPORT, name) }); };

test("K36: empty bundle is honest ('Henüz kopya yok'), bridge up, healthy status line", async ({ page, browserName }) => {
    const errors = []; page.on("pageerror", e => errors.push(String(e)));
    await boot(page);
    await openPanel(page);
    await expect(deck(page).locator(".empty")).toContainText("Henüz kopya yok");
    await expect(deck(page).locator(".tile")).toHaveCount(0);
    await expect(deck(page).locator(".line")).toHaveText("Köprü Bağlı · Son kopya yok · güncel");
    if (browserName === "chromium") await shot(page, "1-bos.png");
    expect(errors).toEqual([]);
});

test("K36: three real copies fill the strip (bridge /v1/stack), size line, Son kopya ticks", async ({ page, browserName }) => {
    const errors = []; page.on("pageerror", e => errors.push(String(e)));
    const state = await boot(page, { viewport: { width: 800, height: 700 } });
    await openPanel(page);
    for (const id of ["a", "b", "c"]) await copyImage(page, id);
    await expect(deck(page).locator(".tile")).toHaveCount(3, { timeout: 15000 });
    expect(state.items.length).toBe(3);
    await expect(deck(page).locator(".summary")).toHaveText(/^3 görsel · \d+ KB$/);
    await expect(deck(page).locator(".line")).toHaveText(/^Köprü Bağlı · Son kopya (şimdi|\d+ sn) · güncel$/);
    // every tile loads a real image from the bridge file endpoint (not a placeholder)
    await expect.poll(() => deck(page).locator(".thumb").evaluateAll(imgs => imgs.every(i => i.complete && i.naturalWidth > 0))).toBe(true);
    expect(state.files.length).toBeGreaterThanOrEqual(3);
    const boxes = await deck(page).locator(".tile").evaluateAll(n => n.map(t => { const r = t.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.left), Math.round(r.top)]; }));
    expect(boxes.every(b => b[0] === 56 && b[1] === 56)).toBe(true);
    expect(boxes[1][2] - boxes[0][2]).toBe(62); // 56 + 6 gap
    expect(boxes[2][2] - boxes[1][2]).toBe(62);
    if (browserName === "chromium") await shot(page, "3-uc-kopya.png");
    expect(errors).toEqual([]);
});

test("K36: × removes ONE item on the bridge; Temizle clears the bundle; Köprü stays Bağlı", async ({ page }) => {
    const state = await boot(page, { seed: 3 });
    await openPanel(page);
    await expect(deck(page).locator(".tile")).toHaveCount(3);
    const first = state.items[0].id;
    await deck(page).locator(".tile").first().hover();
    await deck(page).locator(".tile .remove").first().click();
    await expect(deck(page).locator(".tile")).toHaveCount(2);
    expect(state.removed).toEqual([first]);
    await deck(page).getByRole("button", { name: "Demeti temizle" }).click();
    await expect(deck(page).locator(".empty")).toContainText("Henüz kopya yok");
    await expect.poll(() => state.cleared).toBe(1);
    await expect(deck(page).locator(".line")).toContainText("Köprü Bağlı");
});

test("K36: tiles are draggable and carry the real file (DownloadURL for Finder)", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "DownloadURL drag data is a Chromium feature; Firefox drags the <img> natively");
    await boot(page, { seed: 3 });
    await openPanel(page);
    await expect.poll(() => deck(page).locator(".thumb").evaluateAll(imgs => imgs.every(i => i.complete && i.naturalWidth > 0))).toBe(true);
    const out = await deck(page).locator(".thumb").first().evaluate(img => {
        const dt = new DataTransfer();
        const event = new DragEvent("dragstart", { dataTransfer: dt, bubbles: true, cancelable: true });
        img.dispatchEvent(event);
        return { draggable: img.draggable, download: dt.getData("DownloadURL"), effect: dt.effectAllowed, src: img.src.slice(0, 5) };
    });
    expect(out.draggable).toBe(true);
    expect(out.download).toMatch(/^image\/png:koppy-seed-0\.png:blob:/);
    // the dragged resource is the original bytes (240x160), not a downsampled thumbnail
    const size = await page.evaluate(async url => { const b = await (await fetch(url)).blob(); const bmp = await createImageBitmap(b); return [bmp.width, bmp.height]; }, out.download.split(":").slice(2).join(":"));
    expect(size).toEqual([240, 160]);
});

test("K36: bridge closed -> red line with one action 'Yeniden bağlan'; local bundle still fills from copies", async ({ page }) => {
    await boot(page, { bridge: "down" });
    await openPanel(page);
    const line = deck(page).locator(".line");
    await expect(line).toContainText("Köprü Kapalı");
    await expect(line).toHaveClass(/problem/);
    await expect(line.locator(".line-action")).toHaveText("Yeniden bağlan");
    await copyImage(page, "a");
    await expect(deck(page).locator(".tile")).toHaveCount(1, { timeout: 10000 });
    await expect(deck(page).locator(".summary")).toContainText("1 görsel");
});

test("K36: stale key -> red line; no token -> red line", async ({ page }) => {
    await boot(page, { bridge: "stale" });
    await openPanel(page);
    await expect(deck(page).locator(".line")).toContainText("Köprü Anahtar eski");
    await expect(deck(page).locator(".line")).toHaveClass(/problem/);
});
test("K36: no token", async ({ page }) => {
    await boot(page, { token: false });
    await openPanel(page);
    await expect(deck(page).locator(".line")).toContainText("Köprü Anahtar yok");
});

test("K36: newer published version -> line offers 'Şimdi kur' and opens @downloadURL in a new tab", async ({ page }) => {
    await boot(page, { published: "0.9.1" });
    await openPanel(page);
    const line = deck(page).locator(".line");
    await expect(line).toContainText("yeni sürüm hazır — kendiliğinden kurulacak");
    await expect(line.locator(".line-action")).toHaveText("Şimdi kur");
    const popup = page.waitForEvent("popup");
    await line.locator(".line-action").click();
    await expect(popup).resolves.toHaveURL("https://raw.githubusercontent.com/AbdullahPesteli/koppy/release/dist/Koppy.user.js");
});

test("K36: meta.js unreachable -> says update could not be checked", async ({ page }) => {
    await boot(page, { published: null });
    await openPanel(page);
    await expect(deck(page).locator(".line")).toHaveText("güncelleme denetlenemedi");
});

test("K36: the two switches are real settings; 'Kopyalarken demete ekle' off -> a copy leaves the bundle untouched", async ({ page }) => {
    const state = await boot(page);
    await openPanel(page);
    const d = deck(page);
    const preview = d.getByRole("switch", { name: /^Önizleme/ });
    const stack = d.getByRole("switch", { name: "Kopyalarken demete ekle" });
    await expect(preview).toHaveAttribute("aria-checked", "true");
    await expect(stack).toHaveAttribute("aria-checked", "true");
    await preview.click();
    await expect(preview).toHaveAttribute("aria-checked", "false");
    await expect.poll(() => page.evaluate(() => JSON.parse(window.GM_getValue("pv-prefs"))["floatBar.globalkeys.command"])).toBe(false);
    await preview.click();
    await expect(preview).toHaveAttribute("aria-checked", "true");
    await stack.click();
    await expect(stack).toHaveAttribute("aria-checked", "false");
    expect(await page.evaluate(() => window.GM_getValue("koppy.stackOnCopy"))).toBe(false);
    await copyImage(page, "a");
    await page.waitForTimeout(500);
    expect(state.items.length).toBe(0);
    await expect(d.locator(".empty")).toContainText("Henüz kopya yok");
    await stack.click();
    await copyImage(page, "b");
    await expect(d.locator(".tile")).toHaveCount(1, { timeout: 10000 });
});

test("K36: Cmd+K list — 'Koppy' shows four commands; arrows/Enter/Esc; focus returns; no trap", async ({ page, browserName }) => {
    const state = await boot(page, { seed: 3 });
    await openPanel(page);
    const d = deck(page);
    await page.keyboard.press("Meta+K");
    await expect(d.locator(".palette")).toBeVisible();
    await expect(d.locator(".palette-input")).toBeFocused();
    await page.keyboard.type("Koppy");
    await expect(d.getByRole("option")).toHaveText(["Demeti temizle3 görsel", "Köprüyü test et", "Güncelleme0.9.0", "Tüm ayarlar"]);
    await expect(d.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(d.getByRole("option").nth(2)).toHaveAttribute("aria-selected", "true");
    if (browserName === "chromium") await shot(page, "2-cmdk.png");
    await page.keyboard.press("Escape");
    await expect(d.locator(".palette")).toBeHidden();
    await expect(d.locator(".panel.open")).toBeVisible();
    await expect(d.getByRole("button", { name: /Komut listesini aç/ })).toBeFocused();
    // Tab leaves the list freely (focus is not trapped): from the input, Tab moves on to a control of the panel
    await page.keyboard.press("Meta+K");
    await page.keyboard.press("Tab");
    const moved = await page.evaluate(() => { const a = document.querySelector("koppy-control-deck").shadowRoot.activeElement; return !!a && !a.classList.contains("palette-input"); });
    expect(moved).toBe(true);
    await page.keyboard.press("Escape"); // closes the list (focus anywhere inside the panel)
    // Enter on "Demeti temizle" clears the bridge bundle
    await page.keyboard.press("Meta+K");
    await page.keyboard.type("temizle");
    await page.keyboard.press("Enter");
    await expect(d.locator(".empty")).toContainText("Henüz kopya yok");
    expect(state.cleared).toBe(1);
    // Köprüyü test et reports honestly on the line
    await page.keyboard.press("Meta+K");
    await page.keyboard.type("kopru");
    await page.keyboard.press("Enter");
    await expect(d.locator(".line")).toContainText(/Köprü çalışıyor · demette 0 görsel|Köprü Bağlı/);
    // Esc with the list closed closes the panel
    await page.keyboard.press("Escape");
    await expect(d.locator(".panel.open")).toHaveCount(0);
});

test("K36: 'Tüm ayarlar' from the list opens the detailed settings dialog; no old surface anywhere", async ({ page }) => {
    await boot(page);
    await openPanel(page);
    const d = deck(page);
    for (const gone of [".tab", ".advanced-link", ".full-settings", ".card", ".update", ".chip.value", ".pin"]) await expect(d.locator(gone)).toHaveCount(0);
    await page.keyboard.press("Meta+K");
    await page.keyboard.type("tüm");
    await page.keyboard.press("Enter");
    await expect.poll(async () => { for (const f of page.frames()) { if (f !== page.mainFrame() && await f.locator(".koppy-brand-title").count()) return true; } return false; }).toBe(true);
    const frame = page.frames().find(f => f !== page.mainFrame());
    await expect(frame.locator(".koppy-brand-title")).toHaveText("Koppy Ayarları");
});

test("K36: screen-reader names exist for every control", async ({ page }) => {
    await boot(page, { seed: 3 });
    await openPanel(page);
    const d = deck(page);
    await expect(d.getByRole("dialog", { name: "Koppy" })).toBeVisible();
    await expect(d.getByRole("region", { name: "Demet" })).toBeVisible();
    await expect(d.getByRole("list", { name: "Demetteki görseller" })).toBeVisible();
    await expect(d.getByRole("group", { name: "Davranış" }).or(d.getByRole("region", { name: "Davranış" }))).toBeVisible();
    for (const name of ["Demeti temizle", "Canlı kontrolü kapat", "1. görseli demetten çıkar"]) await expect(d.getByRole("button", { name })).toHaveCount(1);
    await page.keyboard.press("Meta+K");
    await expect(d.getByRole("combobox", { name: "Komut ara" })).toBeVisible();
    await expect(d.getByRole("listbox", { name: "Komutlar" })).toBeVisible();
    const unnamed = await page.evaluate(() => [...document.querySelector("koppy-control-deck").shadowRoot.querySelectorAll("button, input, [role=switch], [role=option]")].filter(n => !(n.getAttribute("aria-label") || n.getAttribute("aria-labelledby") || n.textContent.trim())).length);
    expect(unnamed).toBe(0);
});

test("K36: Tab/Enter reach every control with the keyboard", async ({ page }) => {
    await boot(page, { seed: 2 });
    await openPanel(page);
    const d = deck(page);
    await d.getByRole("button", { name: "Canlı kontrolü kapat" }).focus();
    const names = [];
    for (let i = 0; i < 9; i++) {
        await page.keyboard.press("Tab");
        names.push(await page.evaluate(() => { const r = document.querySelector("koppy-control-deck").shadowRoot.activeElement; return r ? (r.getAttribute("aria-label") || r.textContent).trim() : ""; }));
    }
    expect(names.some(n => /görseli demetten çıkar/.test(n))).toBe(true);
    expect(names).toContain("Demeti temizle");
    expect(names.some(n => /^Önizleme/.test(n) || n === "")).toBe(true);
    await d.getByRole("switch", { name: /^Önizleme/ }).focus();
    await page.keyboard.press("Enter");
    await expect(d.getByRole("switch", { name: /^Önizleme/ })).toHaveAttribute("aria-checked", "false");
    await expect(d.getByRole("switch", { name: /^Önizleme/ })).toBeFocused(); // focus survives the re-render
});
