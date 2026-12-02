const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const zlib = require("node:zlib");
const { test, expect } = require("@playwright/test");

const source = fs.readFileSync(path.resolve(__dirname, "../../src/google-images-copy.js"), "utf8");
const TOKEN = "k39-e2e-token";
const SIG = [137, 80, 78, 71, 13, 10, 26, 10];

// Real, decodable PNG (not a 5-byte stub): 8x8 RGB, seed-coloured.
function crc32(buf) { let c, crc = ~0; for (let i = 0; i < buf.length; i++) { c = (crc ^ buf[i]) & 255; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function chunk(type, data) { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); }
function realPng(seed) {
    const w = 8, h = 8, raw = [];
    for (let y = 0; y < h; y++) { raw.push(0); for (let x = 0; x < w; x++) raw.push((seed * 40 + x) & 255, (y * 20) & 255, seed & 255); }
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from(SIG), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(Buffer.from(raw))), chunk("IEND", Buffer.alloc(0))]);
}

function startStub(options = {}) {
    const state = { files: [], adds: [] };
    const server = http.createServer((req, res) => {
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Headers", "content-type, x-koppy-token, x-koppy-name");
        res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
        if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
        if (req.url === "/blank") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end("<!doctype html><title>x</title><body><img id=i width=320 height=200 src='data:image/gif;base64,R0lGODlhAQABAAAAACw='>"); }
        const chunks = [];
        req.on("data", c => chunks.push(c));
        req.on("end", () => {
            const body = Buffer.concat(chunks);
            const rec = { type: req.headers["content-type"], token: req.headers["x-koppy-token"], bytes: [...body] };
            if (req.url === "/v1/clipboard/file" && !options.noFileRoute) { state.files.push(rec); res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ ok: true, path: "/x.png" })); }
            if (req.url === "/v1/stack/add") { state.adds.push(rec); res.writeHead(200, { "Content-Type": "application/json" }); return res.end(JSON.stringify({ id: "0123456789abcdef", count: state.adds.length })); }
            res.writeHead(404); res.end("{}");
        });
    });
    return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve({ server, state, url: "http://127.0.0.1:" + server.address().port })));
}

async function setup(page, stub, token, pngs, filePushOff) {
    await page.goto(stub.url + "/blank");
    await page.addScriptTag({ content: source });
    await page.evaluate(({ url, token, pngs, filePushOff }) => {
        window.__toasts = []; window.__t = [];
        const gm = d => { fetch(d.url, { method: d.method, headers: d.headers, body: d.data }).then(async r => d.onload({ status: r.status, responseText: await r.text() }), () => d.onerror()); };
        const img = document.getElementById("i");
        Object.defineProperties(img, { clientWidth: { value: 320 }, clientHeight: { value: 200 } });
        let n = 0;
        window.__img = img;
        const deps = {
            document, window, location,
            navigator: { clipboard: { async write() {} } },
            ClipboardItem: class { constructor(d) { this.data = d; } },
            notify: (m, k) => window.__toasts.push([m, k]),
            stackStore: null,
            httpRequest: gm, getToken: () => token, bridgeUrl: url,
            resolvePic: () => ({ src: "https://x.test/o" + (++n) + ".png", type: "rule" }),
            requestImage: () => ({ promise: Promise.resolve({ blob: new Blob(["in"], { type: "image/jpeg" }) }), abort() {} }),
            normalizeImage: async () => ({ blob: new Blob([new Uint8Array(pngs[(n - 1) % pngs.length])], { type: "image/png" }), width: 2048, height: 1365 }),
        };
        if (filePushOff) deps.filePush = null;
        window.__controller = KoppyGoogleCopy.createController(deps);
    }, { url: stub.url, token, pngs: pngs.map(b => [...b]), filePushOff });
}

const copy = (page, times) => page.evaluate(async times => {
    const out = [], ms = [];
    for (let i = 0; i < times; i++) {
        window.__controller.setHoveredImage(window.__img, true);
        const t0 = performance.now();
        out.push((await window.__controller.copyHoveredImage({ key: "c", metaKey: true, target: document.body, preventDefault() {}, stopImmediatePropagation() {} })).status);
        ms.push(performance.now() - t0);
    }
    await new Promise(r => setTimeout(r, 300));
    return { statuses: out, ms, toasts: window.__toasts, count: window.__controller.getStackState().count };
}, times);

test("3 copies -> 3 POST /v1/clipboard/file, each a real PNG; stack mirror still 3", async ({ page }) => {
    const stub = await startStub();
    try {
        const pngs = [realPng(1), realPng(2), realPng(3)];
        await setup(page, stub, TOKEN, pngs);
        const out = await copy(page, 3);
        expect(out.statuses).toEqual(["copied", "copied", "copied"]);
        expect(stub.state.files.length).toBe(3);
        for (const f of stub.state.files) {
            expect(f.token).toBe(TOKEN);
            expect(f.type).toBe("image/png");
            expect(f.bytes.slice(0, 8)).toEqual(SIG);
            expect(pngs.some(p => Buffer.from(f.bytes).equals(p))).toBe(true); // byte-exact copy of a real PNG
        }
        expect(stub.state.adds.length).toBe(3);
        expect(out.toasts.some(t => t[1] === "error")).toBe(false);
    } finally { stub.server.close(); }
});

test("no clipboard/file route (older bridge 404) -> copy still succeeds, no error toast", async ({ page }) => {
    const stub = await startStub({ noFileRoute: true });
    try {
        await setup(page, stub, TOKEN, [realPng(1), realPng(2)]);
        const out = await copy(page, 2);
        expect(out.statuses).toEqual(["copied", "copied"]);
        expect(stub.state.files.length).toBe(0);
        expect(out.toasts.some(t => t[1] === "error")).toBe(false);
    } finally { stub.server.close(); }
});

test("bridge down / no token -> copy succeeds; no token sends no file call", async ({ page }) => {
    const stub = await startStub();
    await setup(page, stub, "", [realPng(1)]);
    let out = await copy(page, 1);
    expect(out.statuses).toEqual(["copied"]);
    expect(stub.state.files.length).toBe(0);
    await setup(page, stub, TOKEN, [realPng(1)]);
    stub.server.close();
    await new Promise(r => setTimeout(r, 100));
    out = await copy(page, 1);
    expect(out.statuses).toEqual(["copied"]);
});

test("latency: copy -> 'copied' with file mirror is within +200 ms of baseline (mirror off)", async ({ page }) => {
    const stub = await startStub();
    try {
        const pngs = [realPng(1), realPng(2), realPng(3)];
        const med = a => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
        const runs = async off => { await setup(page, stub, TOKEN, pngs, off); const o = await copy(page, 9); return med(o.ms); };
        const base = await runs(true);
        const withFile = await runs(false);
        console.log(`LATENCY base=${base.toFixed(1)}ms withFile=${withFile.toFixed(1)}ms delta=${(withFile - base).toFixed(1)}ms`);
        expect(withFile - base).toBeLessThan(200);
    } finally { stub.server.close(); }
});
