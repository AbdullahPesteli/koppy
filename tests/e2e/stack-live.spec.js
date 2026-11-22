// K32: built userscript, three Cmd+C copies -> three POST /v1/stack/add to the (faked) bridge + "▣ 3" badge.
// Runs in chrome and firefox projects. Bridge is faked with page.route on the fixed bridge URL.
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { test, expect } = require("@playwright/test");

const distPath = process.env.KOPPY_DIST || path.resolve(__dirname, "../../dist/Koppy.user.js");
const TOKEN = "k32-e2e-token";
const BRIDGE = "http://127.0.0.1:47651";

function crc32(buf) { let c, crc = ~0; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function png(w, h, rgb) {
    const row = Buffer.concat([Buffer.from([0]), Buffer.from(Array.from({ length: w }, () => rgb).flat())]);
    const raw = Buffer.concat(Array.from({ length: h }, () => row));
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const COLORS = [[200, 30, 30], [30, 200, 30], [30, 30, 200]];
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET, POST, OPTIONS" };

async function arm(page, { bridge, status, token = TOKEN, gm }) {
    const state = { adds: [] };
    await page.route("https://img.k32.test/**", route => {
        const i = Number(/img(\d)/.exec(route.request().url())[1]);
        return route.fulfill({ status: 200, contentType: "image/png", headers: CORS, body: png(240, 160, COLORS[i]) });
    });
    await page.route(BRIDGE + "/**", async route => {
        const req = route.request();
        if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
        if (!bridge) return route.abort("connectionrefused");
        if (req.url().endsWith("/v1/stack/add")) {
            if (status) return route.fulfill({ status, contentType: "application/json", headers: CORS, body: "{}" });
            const body = req.postDataBuffer();
            state.adds.push({ token: req.headers()["x-koppy-token"], type: req.headers()["content-type"], sig: [...body.subarray(0, 8)].join(","), size: body.length });
            return route.fulfill({ status: 200, contentType: "application/json", headers: CORS, body: JSON.stringify({ id: "x" + state.adds.length, count: state.adds.length, bytes: body.length }) });
        }
        return route.fulfill({ status: 404, headers: CORS, body: "{}" });
    });
    await page.route("https://k32.test/page", route => route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><html><body style="margin:20px"><img id="a" width="240" height="160" src="https://img.k32.test/img0.png"><img id="b" width="240" height="160" src="https://img.k32.test/img1.png"><img id="c" width="240" height="160" src="https://img.k32.test/img2.png"></body></html>` }));
    await page.goto("https://k32.test/page");
    // FIX-K32: record every distinct toast text that ever appears (single reused element).
    await page.evaluate(() => {
        window.__seen = [];
        new MutationObserver(() => { const t = document.getElementById("koppy-copy-toast"); const x = t && t.textContent; if (x && window.__seen[window.__seen.length - 1] !== x) window.__seen.push(x); })
            .observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    });
    await page.evaluate(gm => {
        window.__gmMode = gm || null;
        if (gm) { // page fetch of the image fails (CORS-like) so the privileged GM fallback is used
            const orig = window.fetch.bind(window); window.__origFetch = orig;
            window.fetch = (u, o) => /img\.k32\.test/.test(String(u)) && !(o && o.__gm) ? Promise.reject(new TypeError("cors")) : orig(u, o);
        }
    }, gm);
    await page.evaluate(token => {
        const values = new Map(token ? [["koppy.bridgeToken", token]] : []);
        window.GM_getValue = (k, f) => values.has(k) ? values.get(k) : f; window.GM_setValue = (k, v) => values.set(k, v); window.GM_deleteValue = k => values.delete(k);
        window.GM_addStyle = css => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); return s; };
        window.GM_info = { script: { version: "0.8.5" }, scriptHandler: "Tampermonkey" }; window.GM_openInTab = () => null; window.GM_setClipboard = () => {}; window.GM_registerMenuCommand = () => {};
        window.GM_notification = () => {}; window.GM_download = () => {};
        // Faithful enough GM_xmlhttpRequest: real fetch (so page.route sees it), Blob/text responses.
        window.GM_xmlhttpRequest = o => {
            if (window.__gmMode && /img\.k32\.test/.test(o.url)) {
                if (window.__gmMode === "silent") return { abort() {} }; // permission prompt: no byte ever arrives
                setTimeout(() => o.onprogress && o.onprogress({ loaded: 10, total: 100, lengthComputable: true }), 300);
                setTimeout(() => (window.__origFetch || fetch)(o.url).then(async r => { const blob = await r.blob(); o.onload({ status: 200, response: blob, finalUrl: o.url, responseHeaders: "Content-Type: image/png" }); }), 2000);
                return { abort() {} };
            }
            fetch(o.url, { method: o.method || "GET", headers: o.headers, body: o.data }).then(async r => {
                const blob = await r.blob();
                o.onload && o.onload({ status: r.status, response: blob, responseText: r.status === 200 && /json/.test(r.headers.get("content-type") || "") ? await new Response(blob).text() : "", finalUrl: o.url, responseHeaders: "Content-Type: " + r.headers.get("content-type") });
            }, () => o.onerror && o.onerror());
            return { abort() {} };
        };
        window.GM = { getValue: async (k, f) => window.GM_getValue(k, f), setValue: async (k, v) => window.GM_setValue(k, v), deleteValue: async k => window.GM_deleteValue(k), addStyle: window.GM_addStyle, openInTab: window.GM_openInTab, setClipboard: window.GM_setClipboard, registerMenuCommand: window.GM_registerMenuCommand, notification: window.GM_notification, xmlHttpRequest: window.GM_xmlhttpRequest };
        window.unsafeWindow = window;
    }, token);
    const err = await page.evaluate(src => { try { new Function(src).call(window); return null; } catch (e) { return String(e && e.stack || e); } }, fs.readFileSync(distPath, "utf8"));
    expect(err).toBeNull();
    return state;
}

async function copyThree(page) {
    for (const id of ["a", "b", "c"]) {
        await page.hover("#" + id);
        await page.waitForTimeout(1200); // silent warm-up
        await page.keyboard.press("Meta+C");
        await expect(page.locator("#koppy-copy-toast")).toContainText(/Kopyalandı/, { timeout: 15000 });
        await page.waitForTimeout(400);
        await page.mouse.move(5, 5);
        await page.waitForTimeout(150);
    }
}
const badge = page => page.locator("#koppy-stack-cursor");

test("K32: 3 images + Cmd+C -> 3 POST /v1/stack/add (token, PNG) and badge ▣ 3", async ({ page }) => {
    const errors = []; page.on("pageerror", e => errors.push(String(e)));
    const state = await arm(page, { bridge: true });
    await copyThree(page);
    await expect.poll(() => state.adds.length, { timeout: 8000 }).toBe(3);
    expect(state.adds.every(a => a.token === TOKEN && a.type === "image/png" && a.sig === "137,80,78,71,13,10,26,10")).toBe(true);
    await expect(badge(page)).toBeVisible();
    await expect(badge(page)).toHaveText("▣ 3");
    expect(errors).toEqual([]);
});

test("K32: bridge down -> PNG still copied, local badge ▣ 3, no page error", async ({ page }) => {
    const errors = []; page.on("pageerror", e => errors.push(String(e)));
    await arm(page, { bridge: false });
    await copyThree(page);
    await expect(badge(page)).toHaveText("▣ 3");
    expect(errors).toEqual([]);
});

test("K32: right-click clears badge", async ({ page }) => {
    await arm(page, { bridge: true });
    await copyThree(page);
    await expect(badge(page)).toHaveText("▣ 3");
    await badge(page).click({ button: "right" });
    await expect(badge(page)).toBeHidden();
});

// FIX-K32: failed bridge push -> exactly one quiet notice per failure class, copy/badge/clipboard untouched.
const WARN = /HUD|Tampermonkey izni/;
async function warnScenario(page, opts) {
    const errors = []; page.on("pageerror", e => errors.push(String(e)));
    await arm(page, opts);
    await copyThree(page);
    await page.waitForTimeout(2500);
    await expect(badge(page)).toHaveText("▣ 3");
    expect(errors).toEqual([]);
    return (await page.evaluate(() => window.__seen)).filter(t => WARN.test(t));
}
test("K32-warn: bridge 401 -> exactly one 'Bağlantıyı test et' notice over 3 copies", async ({ page }) => {
    const warns = await warnScenario(page, { bridge: true, status: 401 });
    expect(warns).toHaveLength(1);
    expect(warns[0]).toContain("Bağlantıyı test et");
});
test("K32-warn: no token -> exactly one notice", async ({ page }) => {
    const warns = await warnScenario(page, { bridge: true, token: "" });
    expect(warns).toHaveLength(1);
    expect(warns[0]).toContain("Bağlantıyı test et");
});
test("K32-warn: bridge closed -> exactly one 'HUD kapalı' notice", async ({ page }) => {
    const warns = await warnScenario(page, { bridge: false });
    expect(warns).toHaveLength(1);
    expect(warns[0]).toContain("HUD kapalı");
});
test("K32-warn: healthy bridge -> zero notices", async ({ page }) => {
    expect(await warnScenario(page, { bridge: true })).toEqual([]);
});
test("K32-warn: PNG still lands on the clipboard when bridge returns 401", async ({ page, browserName }) => {
    test.skip(browserName !== "chromium", "clipboard-read only granted in chrome project");
    await arm(page, { bridge: true, status: 401 });
    await copyThree(page);
    const sig = await page.evaluate(async () => { const items = await navigator.clipboard.read(); const b = await (await items[0].getType("image/png")).arrayBuffer(); return [...new Uint8Array(b).slice(0, 4)].join(); });
    expect(sig).toBe("137,80,78,71");
});

// FIX-K32 addendum: permission notice only when the GM fallback is truly silent; slow-but-flowing download is not a permission wait.
const PERM = /Tampermonkey izni/;
test("K32-perm: slow GM download WITH progress -> zero permission notices, 'Görsel iniyor' shown", async ({ page }) => {
    await arm(page, { bridge: true, gm: "slow" });
    for (const id of ["a", "b", "c"]) {
        await page.hover("#" + id); await page.waitForTimeout(1200);
        await page.keyboard.press("Meta+C");
        await expect(page.locator("#koppy-copy-toast")).toContainText(/Kopyalandı/, { timeout: 15000 });
        await page.mouse.move(5, 5); await page.waitForTimeout(150);
    }
    const seen = await page.evaluate(() => window.__seen);
    expect(seen.filter(t => PERM.test(t))).toEqual([]);
    expect(seen.some(t => /Görsel iniyor/.test(t))).toBe(true);
});
test("K32-perm: silent GM (permission prompt) -> exactly one permission notice over 3 Cmd+C", async ({ page }) => {
    await arm(page, { bridge: true, gm: "silent" });
    for (const id of ["a", "b", "c"]) {
        await page.hover("#" + id); await page.waitForTimeout(1200);
        await page.keyboard.press("Meta+C");
        await page.waitForTimeout(2600);
        await page.mouse.move(5, 5); await page.waitForTimeout(150);
    }
    const seen = (await page.evaluate(() => window.__seen)).filter(t => PERM.test(t));
    expect(seen).toHaveLength(1);
    expect(seen[0]).toContain("Tüm alan adlarına her zaman izin ver");
});
