// K33 matrix runner: headless Chrome (invisible), built userscript + GM shim, real ⌘C, real clipboard read-back.
//   node tools/site-matrix/run.mjs --dist dist/Koppy.user.js --label cand [--only 02,14] [--out reports/k33/cand]
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { startServer, PATTERNS, manifest, handle } from "./server.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("@playwright/test");

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => { if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"]); return acc; }, []));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const distPath = path.resolve(args.dist || path.join(root, "dist/Koppy.user.js"));
const label = args.label || "run";
const outDir = path.resolve(args.out || path.join(root, "reports/k33", label));
const only = args.only ? args.only.split(",") : Object.keys(PATTERNS).sort();
const built = fs.readFileSync(distPath, "utf8");
fs.mkdirSync(outDir, { recursive: true });
const SENTINEL = "koppy-sentinel-";

const { server, port } = await startServer(0);
const browser = await chromium.launch({ channel: "chrome", headless: true, args: ["--disable-site-isolation-trials"] });
const results = [];

for (const id of only) {
    const pattern = PATTERNS[id];
    const context = await browser.newContext({ permissions: ["clipboard-read", "clipboard-write"], viewport: { width: 900, height: 700 } });
    const page = await context.newPage();
    const pageErrors = [];
    page.on("pageerror", e => pageErrors.push(String(e)));
    const gmLog = [];
    await context.route(/^https:\/\/[\w-]+\.matrix\.test\//, async route => {
        const req = route.request();
        const u = new URL(req.url());
        const out = handle(u.hostname, u.pathname, req.headers());
        await route.fulfill({ status: out.status, headers: out.headers, body: out.body });
    });
    // GM_xmlhttpRequest stand-in: privileged, ignores CORS, sends NO Referer/Origin unless the caller sets headers (Tampermonkey default).
    // Conservative model: unless the caller explicitly sets Referer: "", the request carries the page URL as Referer.
    await page.exposeFunction("__gmFetch", async (url, headers) => {
        const u = new URL(url);
        const h = Object.fromEntries(Object.entries(headers || {}).map(([k, v]) => [k.toLowerCase(), v]));
        if (!("referer" in h)) h.referer = "https://m.matrix.test/p/" + id;
        else if (h.referer === "") delete h.referer;
        const out = handle(u.hostname, u.pathname, h);
        gmLog.push({ url, status: out.status, referer: h.referer || null });
        return { status: out.status, headers: Object.entries(out.headers).map(([k, v]) => k + ": " + v).join("\r\n"), b64: out.body.toString("base64") };
    });
    await page.goto(`https://m.matrix.test/p/${id}`);
    await page.evaluate(() => {
        const values = new Map();
        window.GM_getValue = (k, f) => values.has(k) ? values.get(k) : f;
        window.GM_setValue = (k, v) => values.set(k, v);
        window.GM_deleteValue = k => values.delete(k);
        window.GM_addStyle = css => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); return s; };
        window.GM_info = { script: { version: "0.9.0" }, scriptHandler: "Tampermonkey" };
        window.GM_openInTab = () => null; window.GM_setClipboard = () => {}; window.GM_registerMenuCommand = () => {}; window.GM_notification = () => {}; window.GM_download = () => {};
        window.GM_xmlhttpRequest = options => {
            let aborted = false;
            window.__gmFetch(options.url, options.headers || {}).then(r => {
                if (aborted) return;
                const bytes = Uint8Array.from(atob(r.b64), c => c.charCodeAt(0));
                const type = (/content-type:\s*([^\r\n]+)/i.exec(r.headers) || [])[1] || "";
                options.onload({ status: r.status, response: new Blob([bytes], { type }), finalUrl: options.url, responseHeaders: r.headers });
            }, () => options.onerror && options.onerror());
            return { abort() { aborted = true; } };
        };
        window.GM = { getValue: async (k, f) => window.GM_getValue(k, f), setValue: async (k, v) => window.GM_setValue(k, v), deleteValue: async k => window.GM_deleteValue(k), addStyle: window.GM_addStyle, openInTab: window.GM_openInTab, setClipboard: window.GM_setClipboard, registerMenuCommand: window.GM_registerMenuCommand, notification: window.GM_notification, xmlHttpRequest: window.GM_xmlhttpRequest };
        window.unsafeWindow = window;
        window.__toasts = [];
        new MutationObserver(() => { const t = document.getElementById("koppy-copy-toast"); if (t && t.style.display !== "none") { const x = t.textContent; if (window.__toasts[window.__toasts.length - 1] !== x) window.__toasts.push(x); } }).observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true });
    });
    const evalErr = await page.evaluate(src => { try { new Function(src).call(window); return null; } catch (e) { return String(e && e.stack || e); } }, built);
    const entry = { id, name: pattern.name, evalErr, targets: [] };
    for (const target of pattern.targets) {
        const t = { id: target.id, expect: target.expect || null, expectError: Boolean(target.error) };
        try {
            await page.waitForTimeout(400);
            await page.locator("#" + target.id).scrollIntoViewIfNeeded().catch(() => {});
            await page.waitForTimeout(500);
            await page.evaluate(s => { window.__toasts.length = 0; const old = document.getElementById("koppy-copy-toast"); if (old) old.remove(); return navigator.clipboard.writeText(s); }, SENTINEL + target.id);
            await page.mouse.move(2, 2);
            await page.locator("#" + target.id).hover();
            await page.waitForTimeout(700);
            await page.keyboard.press("Meta+C");
            // wait for a terminal toast (not the "hazırlanıyor…" progress one)
            const deadline = Date.now() + 9000;
            let toasts = [];
            while (Date.now() < deadline) {
                toasts = await page.evaluate(() => window.__toasts.slice());
                if (toasts.some(x => /Kopyalandı|kopyalandı|Koppy:/.test(x) && !/hazırlanıyor|iniyor|izni gerekiyor|HUD/.test(x))) break;
                await page.waitForTimeout(250);
            }
            t.toasts = toasts;
            t.diag = await page.evaluate(() => { const s = window.KoppyDiagnostics && window.KoppyDiagnostics.snapshot && window.KoppyDiagnostics.snapshot(); return s ? s.recent.filter(e => /candidate|copy_/.test(e.event)).slice(-4).map(e => e.event + ":" + (e.candidateSource || e.errorKind || "") + (e.width ? ":" + e.width + "x" + e.height : "")) : null; });
            const clip = await page.evaluate(async () => {
                const items = await navigator.clipboard.read();
                const out = { types: items.flatMap(i => i.types) };
                const item = items.find(i => i.types.includes("image/png"));
                if (item) {
                    const blob = await item.getType("image/png");
                    const buf = new Uint8Array(await blob.arrayBuffer());
                    const bmp = await createImageBitmap(blob);
                    const c = document.createElement("canvas"); c.width = bmp.width; c.height = bmp.height;
                    const cx = c.getContext("2d"); cx.drawImage(bmp, 0, 0);
                    out.width = bmp.width; out.height = bmp.height; out.bytes = buf.length; out.rgb = [...cx.getImageData(2, 2, 1, 1).data].slice(0, 3);
                    let h = await crypto.subtle.digest("SHA-256", buf); out.sha256 = [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, "0")).join("");
                } else out.text = await navigator.clipboard.readText().catch(() => null);
                return out;
            });
            t.clip = clip;
            const finalToast = toasts[toasts.length - 1] || null;
            const errorToast = toasts.find(x => /^Koppy:/.test(x) && !/hazırlanıyor|iniyor|HUD/.test(x)) || null;
            const copiedImage = Boolean(clip.width);
            if (target.error) {
                t.pass = !copiedImage && Boolean(errorToast);
                t.verdict = t.pass ? "visible-error" : (copiedImage ? "copied-unexpectedly" : "SILENT");
            } else if (!copiedImage) {
                t.pass = false;
                t.verdict = errorToast ? "visible-error(wrong)" : "SILENT";
            } else if (target.expectSize) {
                const ok = clip.width === target.expectSize[0] && clip.height === target.expectSize[1] && clip.rgb.every((v, i) => Math.abs(v - target.expectRgb[i]) <= 14);
                t.pass = ok; t.verdict = ok ? "match" : "WRONG";
            } else {
                const names = [target.expect].concat(target.alt || []);
                const hit = names.find(n => {
                    const m = manifest[n];
                    if (!m) return false;
                    return clip.width === m.w && clip.height === m.h && clip.rgb.every((v, i) => Math.abs(v - m.rgb[i]) <= 16);
                });
                t.pass = Boolean(hit); t.matched = hit || null;
                t.verdict = hit ? "match" : "WRONG";
            }
            t.clipSummary = copiedImage ? `${clip.width}x${clip.height} ${clip.bytes}B` : "no-image";
        } catch (e) {
            t.pass = false; t.verdict = "HARNESS-ERROR"; t.error = String(e && e.message || e).slice(0, 300);
        }
        entry.targets.push(t);
    }
    entry.gmCalls = gmLog;
    entry.pageErrors = pageErrors;
    entry.pass = entry.targets.every(t => t.pass);
    results.push(entry);
    await context.close();
    console.log(`${id} ${entry.pass ? "OK " : "RED"} ${pattern.name} :: ${entry.targets.map(t => `${t.id}=${t.verdict}(${t.clipSummary || t.error})`).join(" ")}`);
}
await browser.close(); server.close();
const green = results.filter(r => r.pass).length;
const silent = results.flatMap(r => r.targets).filter(t => t.verdict === "SILENT").length;
const summary = { label, dist: path.relative(root, distPath), distSha256: createHash("sha256").update(built).digest("hex"), green, total: results.length, silent, visibleWindows: 0, results };
fs.writeFileSync(path.join(outDir, "matrix.json"), JSON.stringify(summary, null, 1));
console.log(`MATRIX ${label}: ${green}/${results.length} · silent ${silent} · görünür pencere 0`);
