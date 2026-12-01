// K35: panel v2 on the REAL built userscript (chromium + firefox). Fake bridge via page.route on the fixed URL.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { test, expect } = require("@playwright/test");

const distPath = process.env.KOPPY_DIST || path.resolve(__dirname, "../../dist/Koppy.user.js");
const built = fs.readFileSync(distPath, "utf8");
const UPDATE_URL = /^\/\/ @updateURL\s+(\S+)/m.exec(built)[1];
const TOKEN = "k35-e2e-token";
const BRIDGE = "http://127.0.0.1:47651";
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };

function crc32(buf) { let c, crc = ~0; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function png(w, h, rgb) {
    const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
    const raw = Buffer.concat(Array.from({ length: h }, () => row));
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

// opts: bridge: "up" | "down" | "stale" ; token: bool ; published: version served by Koppy.meta.js (or null = unreachable)
async function boot(page, { bridge = "up", token = true, published = "0.9.0", version = "0.9.0", prefs } = {}) {
    const state = { stackGets: 0, metaGets: 0 };
    await page.route("https://img.k35.test/**", route => route.fulfill({ status: 200, contentType: "image/png", headers: CORS, body: png(240, 160, [200, 60, 60]) }));
    await page.route(BRIDGE + "/**", async route => {
        const req = route.request();
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
        if (bridge === "down") return route.abort("connectionrefused");
        const url = req.url();
        if (url.endsWith("/v1/health")) return route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: JSON.stringify({ ok: true, version: "1.2.0" }) });
        if (url.endsWith("/v1/stack")) {
            state.stackGets += 1;
            if (bridge === "stale" || req.headers()["x-koppy-token"] !== TOKEN) return route.fulfill({ status: 401, contentType: "application/json", headers: CORS, body: "{}" });
            return route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: JSON.stringify({ count: 3, bytes: 1234, items: [] }) });
        }
        if (url.endsWith("/v1/stack/add")) return route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: JSON.stringify({ id: "x", count: 3, bytes: 1 }) });
        return route.fulfill({ status: 404, headers: CORS, body: "{}" });
    });
    await page.route(UPDATE_URL, route => { state.metaGets += 1; return published ? route.fulfill({ status: 200, contentType: "text/plain", headers: CORS, body: "// ==UserScript==\n// @name Koppy\n// @version " + published + "\n// ==/UserScript==\n" }) : route.abort("failed"); });
    await page.route("https://k35.test/page", route => route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><html><body style="margin:20px;background:#202832"><img id="a" width="240" height="160" src="https://img.k35.test/a.png"></body></html>` }));
    await page.goto("https://k35.test/page");
    await page.evaluate(({ token, version, tokenValue, prefs }) => {
        const values = new Map([["pv-prefs", JSON.stringify(prefs || {})]]);
        if (token) values.set("koppy.bridgeToken", tokenValue);
        window.GM_getValue = (k, f) => values.has(k) ? values.get(k) : f; window.GM_setValue = (k, v) => values.set(k, v); window.GM_deleteValue = k => values.delete(k);
        window.GM_addStyle = css => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); return s; };
        window.GM_info = { script: { version }, scriptHandler: "Tampermonkey" }; window.GM_openInTab = () => null; window.GM_setClipboard = () => {};
        window.__cmds = []; window.GM_registerMenuCommand = (label, cb) => { window.__cmds.push({ label, cb }); return window.__cmds.length; };
        window.GM_notification = () => {}; window.GM_download = () => {};
        window.GM_xmlhttpRequest = o => {
            fetch(o.url, { method: o.method || "GET", headers: o.headers, body: o.data }).then(async r => {
                const blob = await r.blob();
                o.onload && o.onload({ status: r.status, response: blob, responseText: await new Response(blob).text(), finalUrl: o.url, responseHeaders: "Content-Type: " + r.headers.get("content-type") });
            }, () => o.onerror && o.onerror());
            return { abort() {} };
        };
        window.GM = { getValue: async (k, f) => window.GM_getValue(k, f), setValue: async (k, v) => window.GM_setValue(k, v), deleteValue: async k => window.GM_deleteValue(k), addStyle: window.GM_addStyle, openInTab: window.GM_openInTab, setClipboard: window.GM_setClipboard, registerMenuCommand: window.GM_registerMenuCommand, notification: window.GM_notification, xmlHttpRequest: window.GM_xmlhttpRequest };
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
const cellValue = (page, key) => deck(page).locator('[data-cell="' + key + '"]');

test("K35: three counts come from real data (bridge stack 3, Bağlı, running version chip)", async ({ page }) => {
    const errors = []; page.on("pageerror", e => errors.push(String(e)));
    const state = await boot(page);
    await openPanel(page);
    await expect(cellValue(page, "stack")).toHaveText("3");
    await expect(cellValue(page, "bridge")).toHaveText("Bağlı");
    await expect(cellValue(page, "ago")).toHaveText("—");
    await expect(deck(page).locator(".chip.version")).toHaveText("0.9.0 · güncel");
    expect(state.stackGets).toBeGreaterThan(0);
    // a real Cmd+C fills "Son kopya" from the real timestamp
    await page.hover("#a");
    await page.waitForTimeout(1200);
    await page.keyboard.press("Meta+C");
    await expect(page.locator("#koppy-copy-toast")).toContainText(/Kopyalandı/, { timeout: 15000 });
    await page.mouse.move(600, 500);
    await expect(deck(page).locator(".panel.open")).toBeVisible(); // opening the panel again is not needed: it stays open
    await expect(cellValue(page, "ago")).toHaveText(/^(şimdi|\d+ sn önce)$/);
    expect(errors).toEqual([]);
});

test("K35: bridge closed -> Kapalı and local stack length; stale key (401) -> Anahtar eski; no token -> Anahtar yok", async ({ page }) => {
    await boot(page, { bridge: "down" });
    await openPanel(page);
    await expect(cellValue(page, "bridge")).toHaveText("Kapalı");
    await expect(cellValue(page, "stack")).toHaveText("0");
});
test("K35: stale key -> Anahtar eski", async ({ page }) => {
    await boot(page, { bridge: "stale" });
    await openPanel(page);
    await expect(cellValue(page, "bridge")).toHaveText("Anahtar eski");
    await expect(cellValue(page, "stack")).toHaveText("0");
});
test("K35: no token -> Anahtar yok", async ({ page }) => {
    await boot(page, { token: false });
    await openPanel(page);
    await expect(cellValue(page, "bridge")).toHaveText("Anahtar yok");
});

test("K35: newer published version -> 'yeni sürüm var · Yenile' and click reloads the page", async ({ page }) => {
    await boot(page, { published: "0.9.1" });
    await openPanel(page);
    const chip = deck(page).getByRole("button", { name: /Yeni sürüm var/ });
    await expect(chip).toHaveText("yeni sürüm var · Yenile");
    const nav = page.waitForEvent("framenavigated", { timeout: 10000 });
    await chip.click();
    await nav;
});

test("K35: meta.js unreachable -> chip shows the running version without claiming 'güncel'", async ({ page }) => {
    await boot(page, { published: null });
    await openPanel(page);
    await expect(deck(page).locator(".chip.version")).toHaveText("0.9.0");
});

test("K35: rows are real settings; Araç çubuğu segment writes stayOut; Önizleme switch toggles the modifier", async ({ page }) => {
    await boot(page);
    await openPanel(page);
    const d = deck(page);
    await expect(d.getByRole("switch", { name: "Önizleme" })).toHaveAttribute("aria-checked", "true");
    await expect(d.getByRole("button", { name: "Üst" })).toHaveAttribute("aria-pressed", "true");
    await d.getByRole("button", { name: "Dışarıda" }).click();
    await expect(d.getByRole("button", { name: "Dışarıda" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => page.evaluate(() => JSON.parse(window.GM_getValue("pv-prefs"))["floatBar.stayOut"])).toBe(true);
    await expect(d.locator(".chip.value")).toHaveText("Ekrana sığdır");
    await d.locator(".chip.value").click();
    await expect(d.locator(".chip.value")).toHaveText("720 × 540");
    await expect.poll(() => page.evaluate(() => JSON.parse(window.GM_getValue("pv-prefs"))["floatBar.previewMaxSizeW"])).toBe(720);
    await d.getByRole("switch", { name: "Önizleme" }).click();
    await expect(d.getByRole("switch", { name: "Önizleme" })).toHaveAttribute("aria-checked", "false");
    await d.getByRole("switch", { name: "Önizleme" }).click();
    await expect(d.getByRole("switch", { name: "Önizleme" })).toHaveAttribute("aria-checked", "true");
    // Kopya sesi: no such setting exists in Koppy -> honest disabled switch, no invented key
    const sound = d.getByRole("switch", { name: /Kopya sesi/ });
    await expect(sound).toBeDisabled();
});

test("K35: keyboard Tab/Enter reach the controls; 'Gelişmiş' opens the old surface; 'Tüm ayarlar' opens the detailed settings", async ({ page }) => {
    await boot(page);
    await openPanel(page);
    const d = deck(page);
    // Tab order starts at the panel; walk until the Önizleme switch is focused, toggle it with Enter
    await d.getByRole("button", { name: "Canlı kontrolü kapat" }).focus();
    const names = [];
    for (let i = 0; i < 8; i++) {
        await page.keyboard.press("Tab");
        names.push(await page.evaluate(() => { const r = document.querySelector("koppy-control-deck").shadowRoot.activeElement; return r ? (r.getAttribute("aria-label") || r.textContent).trim() : ""; }));
    }
    expect(names).toEqual(expect.arrayContaining(["Önizleme", "Üst", "Dışarıda"]));
    expect(names.some(n => /^Süzülen boyut/.test(n))).toBe(true);
    expect(names).toContain("Tüm ayarlar");
    // Enter on "Önizleme" toggles
    await d.getByRole("switch", { name: "Önizleme" }).focus();
    await page.keyboard.press("Enter");
    await expect(d.getByRole("switch", { name: "Önizleme" })).toHaveAttribute("aria-checked", "false");
    await expect(d.getByRole("switch", { name: "Önizleme" })).toBeFocused(); // focus survives the re-render
    // Gelişmiş -> old surface (tabs + update flow), and back
    await d.getByRole("button", { name: /^Gelişmiş/ }).focus();
    await page.keyboard.press("Enter");
    await expect(d.locator(".panel")).toContainText("Kontrol Merkezi");
    await expect(d.locator(".update")).toBeVisible();
    await d.getByRole("button", { name: "Kompakt panele dön" }).click();
    await expect(d.locator(".strip")).toBeVisible();
    // Tüm ayarlar via keyboard
    await d.getByRole("button", { name: "Tüm ayarlar" }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(async () => { for (const f of page.frames()) { if (f !== page.mainFrame() && await f.locator(".koppy-brand-title").count()) return true; } return false; }).toBe(true);
    const frame = page.frames().find(f => f !== page.mainFrame());
    await expect(frame.locator(".koppy-brand-title")).toHaveText("Koppy Ayarları");
});

test("K35: screen-reader names exist for every control", async ({ page }) => {
    await boot(page);
    await openPanel(page);
    const d = deck(page);
    await expect(d.getByRole("dialog", { name: "Koppy canlı kontrol" })).toBeVisible();
    await expect(d.getByRole("group", { name: "Durum" })).toBeVisible();
    await expect(d.getByRole("group", { name: "Araç çubuğu" })).toBeVisible();
    for (const name of [/^Önizleme$/, /^Kopya sesi/]) await expect(d.getByRole("switch", { name })).toBeVisible();
    for (const name of ["Üst", "Dışarıda", "Tüm ayarlar", "Canlı kontrolü kapat"]) await expect(d.getByRole("button", { name })).toBeVisible();
    await expect(d.getByRole("button", { name: /^Süzülen boyut: / })).toBeVisible();
    // every interactive element has an accessible name
    const unnamed = await page.evaluate(() => [...document.querySelector("koppy-control-deck").shadowRoot.querySelectorAll("button, select, [role=switch]")].filter(n => !(n.getAttribute("aria-label") || n.textContent.trim())).length);
    expect(unnamed).toBe(0);
});

test("K35: visual capture + surface separation (panel vs row vs page)", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "pixel proof is captured once, in chromium");
    await page.setViewportSize({ width: 800, height: 700 });
    await boot(page, { prefs: { "floatBar.previewMaxSizeW": 720, "floatBar.previewMaxSizeH": 540 } });
    await page.evaluate(() => { document.body.style.background = "#202832"; });
    await openPanel(page);
    await page.hover("#a"); await page.waitForTimeout(1200); await page.keyboard.press("Meta+C");
    await expect(page.locator("#koppy-copy-toast")).toContainText(/Kopyalandı/, { timeout: 15000 });
    await page.mouse.move(700, 650);
    await expect(deck(page).locator(".panel.open")).toBeVisible();
    await expect(cellValue(page, "bridge")).toHaveText("Bağlı");
    await expect(cellValue(page, "ago")).toHaveText(/sn önce|şimdi/, { timeout: 4000 });
    await expect(deck(page).locator(".chip.value")).toHaveText("720 × 540");
    fs.mkdirSync(path.resolve("reports/k35"), { recursive: true });
    await deck(page).locator(".panel").screenshot({ path: path.resolve("reports/k35/panel.png") });
    await page.screenshot({ path: path.resolve("reports/k35/page.png") });
});
