// K40: hover a <video>, Cmd+C copies the current frame as a natural-size PNG; taint/DRM fails loudly.
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { test, expect } = require("@playwright/test");

const SRC = process.env.KOPPY_SRC ? path.resolve(process.env.KOPPY_SRC) : path.resolve(__dirname, "../../src/google-images-copy.js");
const MP4 = fs.readFileSync(path.join(__dirname, "fixtures/video/clip-1280x720.mp4"));
const PROTECTED = "Koppy: Bu videonun karesi tarayıcı tarafından korunuyor (CORS/DRM)";

function serve(handler) {
    return new Promise(resolve => {
        const server = http.createServer(handler);
        server.listen(0, "127.0.0.1", () => resolve({ server, origin: "http://127.0.0.1:" + server.address().port }));
    });
}
function sendMp4(req, res, cors) {
    const h = { "Content-Type": "video/mp4", "Accept-Ranges": "bytes" };
    if (cors) h["Access-Control-Allow-Origin"] = "*";
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
    if (m) {
        const a = Number(m[1]), b = m[2] ? Number(m[2]) : MP4.length - 1;
        res.writeHead(206, { ...h, "Content-Range": `bytes ${a}-${b}/${MP4.length}`, "Content-Length": b - a + 1 });
        return res.end(MP4.subarray(a, b + 1));
    }
    res.writeHead(200, { ...h, "Content-Length": MP4.length });
    res.end(MP4);
}

let media, host;
test.beforeAll(async () => {
    media = await serve((req, res) => sendMp4(req, res, req.url.startsWith("/cors")));
    host = await serve((req, res) => {
        if (req.url.startsWith("/clip.mp4")) return sendMp4(req, res, false);
        const mode = req.url.slice(1);
        const srcs = { same: "/clip.mp4", cors: media.origin + "/cors.mp4", nocors: media.origin + "/nocors.mp4" };
        const attr = mode === "cors" ? " crossorigin=anonymous" : "";
        res.writeHead(200, { "Content-Type": "text/html" });
        res.end(`<!doctype html><body style="margin:0"><video id=v${attr} muted preload=auto width=320 height=180 src="${srcs[mode]}"></video>`);
    });
});
test.afterAll(() => { media.server.close(); host.server.close(); });

async function boot(page, mode) {
    await page.goto(host.origin + "/" + mode);
    await page.addScriptTag({ path: SRC });
    await page.evaluate(async () => {
        const v = document.getElementById("v");
        if (v.readyState < 2) await new Promise(r => v.addEventListener("loadeddata", r, { once: true }));
        v.currentTime = 1; await new Promise(r => v.addEventListener("seeked", r, { once: true }));
        window.__toasts = [];
        window.__ctl = window.KoppyGoogleCopy.createController({ document, window, location, navigator, ClipboardItem, notify: (m, k) => window.__toasts.push([m, k]) });
        window.__ctl.start();
    });
}
const OUT = path.resolve(__dirname, "../../reports/k40");
function save(name, r) { if (r.clip && r.clip.b64 && !process.env.KOPPY_SRC) { fs.mkdirSync(OUT, { recursive: true }); fs.writeFileSync(path.join(OUT, name), Buffer.from(r.clip.b64, "base64")); } }
const clip = page => page.evaluate(async () => {
    try {
        const items = await navigator.clipboard.read();
        const types = items.length ? items[0].types : [];
        if (types.includes("image/png")) { const b = await items[0].getType("image/png"); const bmp = await createImageBitmap(b); const buf = new Uint8Array(await b.arrayBuffer()); let bin = ""; for (let i = 0; i < buf.length; i += 8192) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 8192)); return { types, w: bmp.width, h: bmp.height, bytes: b.size, b64: btoa(bin) }; }
        return { types, text: types.includes("text/plain") ? await (await items[0].getType("text/plain")).text() : null };
    } catch (e) { return { error: String(e) }; }
});
const indicators = page => page.evaluate(() => [...document.querySelectorAll("#koppy-copy-feedback, #koppy-copy-toast")].filter(e => getComputedStyle(e).display !== "none" && e.getBoundingClientRect().width > 0).length);

async function copyOverVideo(page) {
    await page.evaluate(() => navigator.clipboard.writeText("SENTINEL"));
    await page.hover("#v");
    await page.waitForTimeout(250);
    const hoverIndicators = await indicators(page);
    await page.keyboard.press("Meta+C");
    await page.waitForTimeout(900);
    return { hoverIndicators, clip: await clip(page), toasts: await page.evaluate(() => window.__toasts.slice()), stack: await page.evaluate(() => window.__ctl.getStackState().count) };
}

test("(a) same-origin mp4: Cmd+C copies a 1280x720 PNG (natural size, CSS box is 320x180), 0 indicators on hover", async ({ page }) => {
    await boot(page, "same");
    const r = await copyOverVideo(page);
    save("frame-a-same-origin-1280x720.png", r); console.log("RESULT a " + JSON.stringify({ ...r, clip: { ...r.clip, b64: undefined } }));
    expect(r.hoverIndicators).toBe(0);
    expect(r.clip.types).toEqual(["image/png"]);
    expect([r.clip.w, r.clip.h]).toEqual([1280, 720]);
    expect(r.toasts.map(t => t[0]).join("|")).toContain("Kopyalandı: 1280×720");
    expect(r.stack).toBe(1);
});

test("(b) CORS cross-origin mp4 (crossorigin=anonymous): frame is captured", async ({ page }) => {
    await boot(page, "cors");
    const r = await copyOverVideo(page);
    save("frame-b-cors-1280x720.png", r); console.log("RESULT b " + JSON.stringify({ ...r, clip: { ...r.clip, b64: undefined } }));
    expect(r.clip.types).toEqual(["image/png"]);
    expect([r.clip.w, r.clip.h]).toEqual([1280, 720]);
    expect(r.toasts.map(t => t[0]).join("|")).toContain("Kopyalandı: 1280×720");
});

test("(c) no-CORS cross-origin mp4: honest error, clipboard untouched, stack untouched", async ({ page }) => {
    await boot(page, "nocors");
    const r = await copyOverVideo(page);
    console.log("RESULT c " + JSON.stringify(r));
    expect(r.hoverIndicators).toBe(0);
    expect(r.clip).toEqual({ types: ["text/plain"], text: "SENTINEL" });
    expect(r.toasts.some(t => t[0] === PROTECTED && t[1] === "error")).toBe(true);
    expect(r.toasts.some(t => /Kopyalandı/.test(t[0]))).toBe(false);
    expect(r.stack).toBe(0);
});

test("hover alone (no key) over a video shows 0 indicators and never touches the clipboard", async ({ page }) => {
    await boot(page, "same");
    await page.evaluate(() => navigator.clipboard.writeText("SENTINEL"));
    await page.hover("#v");
    for (let i = 0; i < 4; i++) { await page.waitForTimeout(250); expect(await indicators(page)).toBe(0); }
    expect(await clip(page)).toEqual({ types: ["text/plain"], text: "SENTINEL" });
    expect(await page.evaluate(() => window.__toasts.length)).toBe(0);
});

test("two frames of one video are two distinct stack entries (no false duplicate)", async ({ page }) => {
    await boot(page, "same");
    await copyOverVideo(page);
    await page.evaluate(async () => { const v = document.getElementById("v"); v.currentTime = 2; await new Promise(r => v.addEventListener("seeked", r, { once: true })); });
    const r = await copyOverVideo(page);
    expect(r.stack).toBe(2);
});
