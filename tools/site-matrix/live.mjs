// K33 live-site prep (NOT run in this card): for each URL, hover 3 images in turn + Cmd+C, record clipboard result to JSON.
//   node tools/site-matrix/live.mjs --urls urls.txt [--dist dist/Koppy.user.js] [--out reports/k33/live.json]
// Headless Firefox (invisible), temporary profile. Userscript is injected through a GM shim
// (real-Tampermonkey install is the live card's job: set KOPPY_FIREFOX + KOPPY_TM_PROFILE there). Window visible: 0.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { firefox } = require("@playwright/test");
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, all) => { if (x.startsWith("--")) a.push([x.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : "1"]); return a; }, []));
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
if (!args.urls) { console.error("usage: live.mjs --urls <file with one URL per line>"); process.exit(2); }
const urls = fs.readFileSync(args.urls, "utf8").split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith("#"));
const built = fs.readFileSync(path.resolve(args.dist || path.join(root, "dist/Koppy.user.js")), "utf8");
const out = path.resolve(args.out || path.join(root, "reports/k33/live.json"));
const profile = fs.mkdtempSync(path.join(process.env.TMPDIR || os.tmpdir(), "koppy-live-"));
const context = await firefox.launchPersistentContext(profile, { headless: true, viewport: { width: 1200, height: 800 }, executablePath: process.env.KOPPY_FIREFOX || undefined, permissions: ["clipboard-read", "clipboard-write"] });
const results = [];
for (const url of urls) {
    const page = await context.newPage();
    const rec = { url, ok: false, copies: [], error: null };
    try {
        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30000 });
        await page.evaluate(() => { window.unsafeWindow = window; window.GM_getValue = (k, f) => f; window.GM_setValue = () => {}; window.GM_addStyle = css => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); }; window.GM_xmlhttpRequest = () => ({ abort() {} }); window.GM_info = { script: { version: "live" }, scriptHandler: "shim" }; });
        await page.evaluate(src => { new Function(src).call(window); }, built);
        await page.waitForTimeout(1500);
        const boxes = await page.evaluate(() => [...document.images].filter(i => { const r = i.getBoundingClientRect(); return r.width >= 40 && r.height >= 40 && r.bottom > 0 && r.top < innerHeight; }).slice(0, 3).map(i => { const r = i.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, src: i.currentSrc || i.src, shown: Math.round(r.width) + "x" + Math.round(r.height) }; }));
        for (const b of boxes) {
            await page.evaluate(() => navigator.clipboard.writeText("koppy-sentinel").catch(() => {}));
            await page.mouse.move(b.x, b.y); await page.waitForTimeout(250);
            await page.keyboard.press("Meta+C"); await page.waitForTimeout(1500);
            const clip = await page.evaluate(async () => { try { const it = await navigator.clipboard.read(); const t = it[0].types.find(x => x.startsWith("image/")); if (!t) return { types: it[0].types }; const blob = await it[0].getType(t); const bmp = await createImageBitmap(blob); return { mime: t, bytes: blob.size, w: bmp.width, h: bmp.height }; } catch (e) { return { error: String(e) }; } });
            const toast = await page.evaluate(() => { const t = document.getElementById("koppy-copy-toast"); return t ? t.textContent : ""; });
            rec.copies.push({ src: b.src, shown: b.shown, clip, toast });
        }
        rec.ok = rec.copies.length > 0;
    } catch (e) { rec.error = String(e); }
    results.push(rec); await page.close();
}
await context.close();
fs.rmSync(profile, { recursive: true, force: true });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify({ visibleWindows: 0, results }, null, 1));
console.log("LIVE " + results.filter(r => r.ok).length + "/" + results.length + " -> " + path.relative(root, out));
