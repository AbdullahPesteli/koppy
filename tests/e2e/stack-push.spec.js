const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { test, expect } = require("@playwright/test");

const source = fs.readFileSync(path.resolve(__dirname, "../../src/google-images-copy.js"), "utf8");
const TOKEN = "stack-e2e-token";

function startStub(options = {}) {
    const state = { adds: [], other: 0 };
    const server = http.createServer((req, res) => {
        res.setHeader("Access-Control-Allow-Origin", "*");
        res.setHeader("Access-Control-Allow-Headers", "content-type, x-koppy-token, x-koppy-name");
        res.setHeader("Access-Control-Allow-Methods", "POST, GET, OPTIONS");
        if (req.method === "OPTIONS") { res.writeHead(204); return res.end(); }
        if (req.url === "/blank") { res.writeHead(200, { "Content-Type": "text/html" }); return res.end("<!doctype html><title>x</title><body><img id=i width=320 height=200 src='data:image/gif;base64,R0lGODlhAQABAAAAACw='>"); }
        if (req.url !== "/v1/stack/add") { state.other += 1; res.writeHead(404); return res.end(); }
        const chunks = [];
        req.on("data", c => chunks.push(c));
        req.on("end", () => {
            const body = Buffer.concat(chunks);
            const authorized = req.headers["x-koppy-token"] === TOKEN;
            state.adds.push({ authorized, type: req.headers["content-type"], name: req.headers["x-koppy-name"], bytes: [...body] });
            if (!authorized) { res.writeHead(401); return res.end("{}"); }
            const out = { id: "0123456789abcdef", count: state.adds.length, bytes: body.length };
            if (options.evictAfter && state.adds.length > options.evictAfter) out.evicted = "fedcba9876543210";
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify(out));
        });
    });
    return new Promise(resolve => server.listen(0, "127.0.0.1", () => resolve({ server, state, url: "http://127.0.0.1:" + server.address().port })));
}

async function setup(page, stub, token) {
    await page.goto(stub.url + "/blank");
    await page.addScriptTag({ content: source });
    await page.evaluate(({ url, token }) => {
        window.__toasts = []; window.__diags = [];
        const gm = d => {
            fetch(d.url, { method: d.method, headers: d.headers, body: d.data }).then(async r => d.onload({ status: r.status, responseText: await r.text() }), () => d.onerror());
        };
        const img = document.getElementById("i");
        Object.defineProperties(img, { clientWidth: { value: 320 }, clientHeight: { value: 200 } });
        let n = 0;
        window.__img = img;
        window.__controller = KoppyGoogleCopy.createController({
            document, window, location,
            navigator: { clipboard: { async write() {} } },
            ClipboardItem: class { constructor(d) { this.data = d; } },
            notify: (m, k) => window.__toasts.push([m, k]),
            diagnostics: { record: (e, f) => window.__diags.push([e, f]) },
            stackStore: null,
            httpRequest: gm, getToken: () => token, bridgeUrl: url,
            resolvePic: () => ({ src: "https://x.test/o" + (++n) + ".png", type: "rule" }),
            requestImage: () => ({ promise: Promise.resolve({ blob: new Blob(["in"], { type: "image/jpeg" }) }), abort() {} }),
            normalizeImage: async () => ({ blob: new Blob([new Uint8Array([137, 80, 78, 71, n])], { type: "image/png" }), width: 2048, height: 1365 }),
        });
    }, { url: stub.url, token });
}

const copy = (page, times) => page.evaluate(async times => {
    const out = [];
    for (let i = 0; i < times; i++) {
        window.__controller.setHoveredImage(window.__img, true);
        out.push((await window.__controller.copyHoveredImage({ key: "c", metaKey: true, target: document.body, preventDefault() {}, stopImmediatePropagation() {} })).status);
    }
    await new Promise(r => setTimeout(r, 300));
    return { statuses: out, toasts: window.__toasts, diags: window.__diags.map(d => d[0]), count: window.__controller.getStackState().count };
}, times);

test("each copied image -> exactly one POST /v1/stack/add with raw PNG body", async ({ page }) => {
    const stub = await startStub();
    try {
        await setup(page, stub, TOKEN);
        const out = await copy(page, 3);
        expect(out.statuses).toEqual(["copied", "copied", "copied"]);
        expect(stub.state.adds.length).toBe(3);
        expect(stub.state.adds.every(a => a.authorized && a.type === "image/png" && /^koppy-.*\.png$/.test(a.name))).toBe(true);
        expect(stub.state.adds.every(a => a.bytes.length === 5 && a.bytes.slice(0, 4).join() === "137,80,78,71")).toBe(true);
        expect(new Set(stub.state.adds.map(a => a.name)).size).toBe(3);
        expect(out.toasts.some(t => t[1] === "error")).toBe(false);
    } finally { stub.server.close(); }
});

test("evicted -> toast 'en eski görsel çıkarıldı (sınır 10)'; local undo works", async ({ page }) => {
    const stub = await startStub({ evictAfter: 1 });
    try {
        await setup(page, stub, TOKEN);
        const out = await copy(page, 2);
        expect(stub.state.adds.length).toBe(2);
        expect(out.toasts.some(t => t[0].includes("en eski görsel çıkarıldı (sınır 10)"))).toBe(true);
        expect(await page.evaluate(() => window.__controller.undoStack().undone)).toBe(true);
    } finally { stub.server.close(); }
});

test("bridge down / wrong token / no token -> local stack works, no error toast, quiet log", async ({ page }) => {
    for (const mode of ["down", "wrong", "none"]) {
        const stub = await startStub();
        await setup(page, stub, mode === "wrong" ? "bad" : mode === "none" ? "" : TOKEN);
        if (mode === "down") { stub.server.close(); await new Promise(r => setTimeout(r, 100)); }
        const out = await copy(page, 2);
        expect(out.count).toBe(2);
        expect(out.toasts.some(t => t[1] === "error")).toBe(false);
        if (mode === "none") expect(out.diags.filter(d => d === "stack_push_failed").length).toBe(0);
        else expect(out.diags.filter(d => d === "stack_push_failed").length).toBe(2);
        if (mode === "none") expect(stub.state.adds.length).toBe(0);
        if (mode === "wrong") expect(stub.state.adds.length).toBe(2);
        if (mode !== "down") stub.server.close();
    }
});
