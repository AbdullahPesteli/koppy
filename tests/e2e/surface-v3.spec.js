// K42: surface v4 on the REAL built userscript (Chromium + Firefox). Fake bridge via page.route on the fixed URL;
// the fake keeps a real item list so strip / remove / clear / add are exercised end to end.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { test, expect } = require("@playwright/test");

const distPath = process.env.KOPPY_DIST || path.resolve(__dirname, "../../dist/Koppy.user.js");
const built = fs.readFileSync(distPath, "utf8");
const UPDATE_URL = /^\/\/ @updateURL\s+(\S+)/m.exec(built)[1];
const VERSION = /^\/\/ @version\s+(\S+)/m.exec(built)[1];
// Test fixture: a version strictly newer than whatever this build is (was hardcoded 0.10.4).
const NEWER_VERSION = VERSION.replace(/(\d+)$/, n => String(Number(n) + 1));
const TOKEN = "k36-e2e-token";
const BRIDGE = "http://127.0.0.1:47651";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };
const REPORT = path.resolve(__dirname, "../../reports/k42/fix");

function crc32(buf) { let c, crc = ~0; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function png(w, h, rgb) {
    const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
    const raw = Buffer.concat(Array.from({ length: h }, () => row));
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const COLORS = [[200, 60, 60], [60, 160, 90], [70, 110, 210], [220, 150, 40], [120, 80, 190], [50, 170, 170]];

// opts: bridge "up"|"down"|"stale"; token; published (meta.js version or null); seed: number of items already in the bridge bundle
async function boot(page, { bridge = "up", token = true, published = VERSION, version = VERSION, prefs, seed = 0, viewport } = {}) {
    if (viewport) await page.setViewportSize(viewport);
    const installedVersion = version || VERSION;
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
    await page.evaluate(({ token, version, tokenValue, prefs, installedVersion }) => {
        const values = new Map([["pv-prefs", JSON.stringify(prefs || {})]]);
        if (token) values.set("koppy.bridgeToken", tokenValue);
        values.set("pv-prefs", JSON.stringify({ ...(prefs || {}), "floatBar.globalkeys.command": true }));
        window.GM_getValue = (k, fallback) => values.has(k) ? values.get(k) : fallback; window.GM_setValue = (k, v) => { values.set(k, v); };
        window.GM_deleteValue = k => values.delete(k);
        window.GM_addStyle = css => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); return s; };
        window.GM_info = { script: { version: installedVersion }, scriptHandler: "Tampermonkey" }; window.GM_openInTab = (url, options) => { window.open(url, "_blank"); return null; }; window.GM_setClipboard = () => {};
        window.__cmds = []; window.GM_registerMenuCommand = (label, cb) => { window.__cmds.push({ label, cb }); return window.__cmds.length; };
        window.GM_notification = () => {}; window.GM_download = () => {};
        window.GM_xmlhttpRequest = o => {
            fetch(o.url, { method: o.method || "GET", headers: o.headers, body: o.data }).then(async r => {
                const blob = await r.blob();
                o.onload && o.onload({ status: r.status, response: blob, responseText: o.responseType === "blob" ? "" : await new Response(blob).text(), finalUrl: o.url, responseHeaders: "Content-Type: " + r.headers.get("content-type") });
            }, () => o.onerror && o.onerror());
            return { abort() {} };
        };
        window.GM = { getValue: async (k, f) => window.GM_getValue(k, f), setValue: async (k, v) => window.GM_setValue(k, v), deleteValue: async k => values.delete(k), addStyle: window.GM_addStyle, openInTab: window.GM_openInTab, setClipboard: window.GM_setClipboard, registerMenuCommand: window.GM_registerMenuCommand, xmlHttpRequest: window.GM_xmlhttpRequest };
        window.unsafeWindow = window;
    }, { token, version, installedVersion, tokenValue: TOKEN, prefs });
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

test("K42: empty bundle prompt replaces filmstrip and count; status line stays single", async ({ page, browserName }) => {
    const errors = []; page.on("pageerror", e => errors.push(String(e)));
    await boot(page);
    await openPanel(page);
    await expect(deck(page).locator(".empty")).toHaveText("Henüz kopya yok — görselin üstüne gel, ⌘C");
    await expect(deck(page).locator(".bundle-count")).toHaveCount(0);
    await expect(deck(page).locator(".filmstrip")).toHaveCount(0);
    await expect(deck(page).locator(".line-text")).toContainText("Köprü Bağlı");
    if (browserName === "chromium") await shot(page, "1-bos.png");
    expect(errors).toEqual([]);
});

test("K42: three real copies use three 44px film frames and measured status metadata", async ({ page, browserName }) => {
    const errors = []; page.on("pageerror", e => errors.push(String(e)));
    const state = await boot(page, { viewport: { width: 800, height: 700 } });
    await openPanel(page);
    for (const id of ["a", "b", "c"]) await copyImage(page, id);
    await expect(deck(page).locator(".frame")).toHaveCount(3, { timeout: 15000 });
    expect(state.items.length).toBe(3);
    await expect(deck(page).locator(".bundle-count")).toHaveText("3");
    await expect(deck(page).locator(".bundle-meta")).toHaveText(/^görsel · \d+ KB$/);
    await expect(deck(page).locator(".line-text")).toContainText("Köprü Bağlı");
    await expect.poll(() => deck(page).locator(".frame-img").evaluateAll(imgs => imgs.every(i => i.complete && i.naturalWidth > 0))).toBe(true);
    expect(state.files.length).toBeGreaterThanOrEqual(3);
    const boxes = await deck(page).locator(".frame").evaluateAll(nodes => nodes.map(node => { const r = node.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), Math.round(r.left)]; }));
    expect(boxes.every(box => box[0] === 44 && box[1] === 44)).toBe(true);
    expect(boxes[1][2] - boxes[0][2]).toBe(42);
    expect(boxes[2][2] - boxes[1][2]).toBe(42);
    if (browserName === "chromium") await shot(page, "3-uc-kopya.png");
    expect(errors).toEqual([]);
});

test("K42: five real copies show four thumbnails and +2 overflow", async ({ page }) => {
    const state = await boot(page, { seed: 5 });
    await openPanel(page);
    await expect(deck(page).locator(".frame-img")).toHaveCount(4);
    await expect(deck(page).locator(".frame-overflow")).toHaveText("+2");
    await expect(deck(page).locator(".bundle-count")).toHaveText("5");
    expect(state.items.length).toBe(5);
});

test("K42: filmstrip item removal is intentionally replaced by whole-bundle clear", async ({ page }) => {
    const state = await boot(page, { seed: 3 });
    await openPanel(page);
    await expect(deck(page).locator(".frame-img")).toHaveCount(3);
    await expect(deck(page).locator(".bundle-count")).toHaveText("3");
    await deck(page).getByRole("button", { name: "Demeti temizle" }).click();
    await expect(deck(page).locator(".empty")).toContainText("Henüz kopya yok");
    await expect(deck(page).locator(".bundle-count")).toHaveCount(0);
    await expect.poll(() => state.cleared).toBe(1);
    await expect(deck(page).locator(".line-text")).toContainText("Köprü Bağlı");
});

test("K42: no individual thumbnail drag/remove controls are exposed", async ({ page }) => {
    await boot(page, { seed: 3 });
    await openPanel(page);
    await expect(deck(page).locator(".frame-img")).toHaveCount(3);
    await expect(deck(page).locator(".remove, .thumb")).toHaveCount(0);
    await expect(deck(page).getByRole("button", { name: "Demeti temizle" })).toBeVisible();
});

test("K36: bridge closed -> red line with one action 'Yeniden bağlan'; local bundle still fills from copies", async ({ page }) => {
    await boot(page, { bridge: "down" });
    await openPanel(page);
    const line = deck(page).locator(".line");
    await expect(line).toContainText("Köprü Kapalı");
    await expect(line).toHaveClass(/problem/);
    await expect(line.locator(".line-action")).toHaveText("Yeniden bağlan");
    await copyImage(page, "a");
    await expect(deck(page).locator(".frame-img")).toHaveCount(1, { timeout: 10000 });
    await expect(deck(page).locator(".bundle-count")).toHaveText("1");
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

test("K42: newer published version gives one 'Yenile' action; update check is not install", async ({ page }) => {
    await boot(page, { published: NEWER_VERSION });
    await openPanel(page);
    const line = deck(page).locator(".line");
    await expect(line.locator(".line-action")).toHaveText("Yenile");
    await expect(line).toContainText("Köprü Bağlı");
    await expect(line).not.toContainText("kendiliğinden kurulacak");
});

test("K42: meta.js unreachable offers the single status-row action 'Yenile'", async ({ page, browserName }) => {
    await boot(page, { published: null });
    await openPanel(page);
    await expect(deck(page).locator(".line")).toContainText("Sürüm denetlenemedi");
    await expect(deck(page).locator(".line-action")).toHaveText("Yenile");
    if (browserName === "chromium") await shot(page, "5-hata.png");
});

test("K42: real switches toggle preview modifier and add-to-bundle behavior", async ({ page }) => {
    const state = await boot(page);
    await openPanel(page);
    const d = deck(page);
    const preview = d.getByRole("switch", { name: /^Önizleme/ });
    const stack = d.getByRole("switch", { name: "Demete ekle" });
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
    expect(state.items.length).toBe(0);
    await expect(d.locator(".empty")).toContainText("Henüz kopya yok");
    await stack.click();
    await copyImage(page, "b");
    await expect(d.locator(".frame-img")).toHaveCount(1, { timeout: 10000 });
});

test("K42: Cmd+K exposes four actions and supports keyboard navigation", async ({ page, browserName }) => {
    const state = await boot(page, { seed: 3 });
    await openPanel(page);
    const d = deck(page);
    await page.keyboard.press("Meta+K");
    await expect(d.locator(".palette")).toBeVisible();
    await expect(d.locator(".palette-input")).toBeFocused();
    await page.keyboard.type("ayar");
    await expect(d.getByRole("option")).toHaveText(["Tüm ayarlar"]);
    await page.locator(".palette-input").fill("");
    await expect(d.getByRole("option")).toHaveCount(4);
    await expect(d.getByRole("option")).toHaveText(["Demeti temizle3 görsel", "Köprüyü test et", "Sürümü kontrol et" + VERSION, "Çubuğu taşı"]);
    await expect(d.getByRole("option").first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(d.getByRole("option").nth(2)).toHaveAttribute("aria-selected", "true");
    if (browserName === "chromium") await shot(page, "4-cmdk.png");
    await page.keyboard.press("Escape");
    await expect(d.locator(".palette")).toBeHidden();
    await expect(d.locator(".panel.open")).toBeVisible();
    await page.keyboard.press("Escape"); // closes the list (focus anywhere inside the panel)
    // Move command is the fourth default entry; selecting it closes the panel.
    await page.keyboard.press("Meta+K");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(d.locator(".panel.open")).toHaveCount(0);
    await openPanel(page);
    // Bridge test reports a live result on the same row.
    await page.keyboard.press("Meta+K");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    await expect(d.locator(".line")).toContainText(/Köprü çalışıyor|Köprü Bağlı/);
    await page.keyboard.press("Escape");
    await expect(d.locator(".palette")).toBeHidden();
    await page.keyboard.press("Escape");
    await expect(d.locator(".panel.open")).toHaveCount(0);
});

test("K42: settings remain searchable from the command palette", async ({ page }) => {
    await boot(page);
    await openPanel(page);
    const d = deck(page);
    await page.keyboard.press("Meta+K");
    await d.locator(".palette-input").fill("ayar");
    await expect(d.getByRole("option")).toHaveText(["Tüm ayarlar"]);
    await expect(d.getByRole("option").filter({ hasText: "ayar" })).toHaveCount(1);
    await page.keyboard.press("Escape");
});

test("K36: screen-reader names exist for every control", async ({ page }) => {
    await boot(page, { seed: 3 });
    await openPanel(page);
    const d = deck(page);
    await expect(d.getByRole("dialog", { name: "Koppy" })).toBeVisible();
    await expect(d.getByRole("region", { name: "Demet" })).toBeVisible();
    await expect(d.getByRole("list", { name: "Demetteki görseller" })).toBeVisible();
    await expect(d.getByRole("button", { name: "Tüm komutlar ⌘K" })).toHaveCount(1);
    await expect(d.getByRole("button", { name: "Demeti temizle" })).toHaveCount(1);
    await page.keyboard.press("Meta+K");
    await expect(d.getByRole("combobox", { name: "Komut ara" })).toBeVisible();
    await expect(d.locator(".palette-hint")).toHaveText("↑↓ gez · ↵ seç · esc kapat");
    const unnamed = await page.evaluate(() => [...document.querySelector("koppy-control-deck").shadowRoot.querySelectorAll("button, input, [role=switch], [role=option]")].filter(n => !(n.getAttribute("aria-label") || n.getAttribute("aria-labelledby") || n.textContent.trim())).length);
    expect(unnamed).toBe(0);
});

test("K42: keyboard can open and navigate the four-command layer", async ({ page }) => {
    await boot(page, { seed: 2 });
    await openPanel(page);
    const d = deck(page);
    await page.keyboard.press("Meta+K");
    await expect(d.locator(".palette")).toBeVisible();
    await expect(d.getByRole("option")).toHaveCount(4);
    await page.keyboard.press("ArrowDown");
    await expect(d.getByRole("option").nth(1)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    await expect(d.locator(".palette")).toBeHidden();
});
