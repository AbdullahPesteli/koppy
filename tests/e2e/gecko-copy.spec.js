// K29: Gecko (Firefox/Zen) copy. Gecko rejects clipboard.write() whose Promise<Blob> settles
// after the keydown's user activation (slow GM_xmlhttpRequest download) with
// "Clipboard write is not allowed." Run with the real Playwright firefox build.
const fs = require("node:fs");
const path = require("node:path");
const { test, expect } = require("@playwright/test");

const candidatePath = path.resolve(__dirname, "../../dist/Koppy.user.js");
const distPath = process.env.KOPPY_DIST || candidatePath;
const DELAY_MS = 2500; // stands in for a real cross-origin GM download (~5 s on Wikipedia)

async function arm(page, built) {
    // Candidate downloads fetch-first; block the CORS fetch so the slow GM shim path (the real bug) is exercised.
    await page.route("https://upload.wikimedia.org/**", route => (route.request().resourceType() === "fetch" ? route.abort() : route.continue()));
    await page.route("https://en.wikipedia.org/wiki/Example", route => route.fulfill({
        status: 200, contentType: "text/html",
        body: `<!doctype html><html><body><img id="wiki-image" width="360" height="240" alt="Example" src="https://upload.wikimedia.org/wikipedia/en/a/a9/Example.jpg"><div id="sink" contenteditable style="min-height:40px">&nbsp;</div></body></html>`,
    }));
    await page.goto("https://en.wikipedia.org/wiki/Example");
    await page.evaluate(delay => {
        const values = new Map();
        window.__writes = [];
        const RealItem = window.ClipboardItem;
        window.ClipboardItem = function (data) { window.__writes.push(data["image/png"] instanceof Blob ? "blob" : "promise"); return new RealItem(data); };
        window.ClipboardItem.prototype = RealItem.prototype;
        window.__bytes = [];
        const realWrite = navigator.clipboard.write.bind(navigator.clipboard);
        navigator.clipboard.write = async items => {
            for (const it of items) { const raw = await it.getType("image/png"); const buf = new Uint8Array(await raw.arrayBuffer()); window.__bytes.push({ type: raw.type, size: buf.length, sig: [...buf.slice(0, 8)].join(",") }); }
            return realWrite(items);
        };
        window.GM_getValue = (k, f) => values.has(k) ? values.get(k) : f;
        window.GM_setValue = (k, v) => values.set(k, v);
        window.GM_deleteValue = k => values.delete(k);
        window.GM_addStyle = css => { const s = document.createElement("style"); s.textContent = css; document.head.appendChild(s); return s; };
        window.GM_info = { script: { version: "0.8.3" }, scriptHandler: "Tampermonkey" }; window.GM_openInTab = () => null; window.GM_setClipboard = () => {}; window.GM_registerMenuCommand = () => {};
        window.GM_notification = () => {}; window.GM_download = () => {};
        window.GM_xmlhttpRequest = options => {
            const c = document.createElement("canvas"); c.width = 360; c.height = 240; c.getContext("2d").fillRect(0, 0, 360, 240);
            setTimeout(() => c.toBlob(b => options.onload({ status: 200, response: b, finalUrl: options.url, responseHeaders: "Content-Type: image/png" }), "image/png"), delay);
            return { abort() {} };
        };
        window.GM = { getValue: async (k, f) => window.GM_getValue(k, f), setValue: async (k, v) => window.GM_setValue(k, v), deleteValue: async k => window.GM_deleteValue(k), addStyle: window.GM_addStyle, openInTab: window.GM_openInTab, setClipboard: window.GM_setClipboard, registerMenuCommand: window.GM_registerMenuCommand, notification: window.GM_notification, xmlHttpRequest: window.GM_xmlhttpRequest };
        window.unsafeWindow = window;
    }, DELAY_MS);
    expect(await page.evaluate(src => { try { new Function(src).call(window); return null; } catch (e) { return String(e && e.stack || e); } }, built)).toBeNull();
}

// Real paste into a contenteditable sink (Meta+V is delivered to Firefox's clipboard). Playwright's
// Firefox build keeps the clipboard item TYPE but reads image bytes back as 0 (verified: even a plain
// canvas blob written with navigator.clipboard.write reads back size 0), so the byte count is asserted on
// the bytes handed to clipboard.write (recorded below) and the paste asserts a real image/png item arrives.
// Real-Firefox paste bytes are covered by the real-Tampermonkey probe (docs/GECKO-COPY-FIX.md, FIX-K29).
async function pasteItems(page) {
    await page.evaluate(() => {
        const sink = document.getElementById("sink"); sink.focus();
        window.__pasted = null;
        document.addEventListener("paste", e => { e.preventDefault(); const d = e.clipboardData; window.__pasted = { files: [...d.files].map(f => f.type + ":" + f.size), items: [...d.items].map(i => i.kind + ":" + i.type) }; }, { once: true, capture: true });
    });
    await page.keyboard.press("Meta+V");
    await expect.poll(() => page.evaluate(() => window.__pasted), { timeout: 5000, message: "paste event with clipboardData" }).not.toBeNull();
    return page.evaluate(() => window.__pasted);
}

async function copyOnce(page) {
    await page.hover("#wiki-image");
    await page.waitForTimeout(DELAY_MS + 1500); // hover warm-up (download + decode) finishes before Cmd+C
    await page.keyboard.press("Meta+C");
    const toast = page.locator("#koppy-copy-toast");
    await expect(toast).toContainText(/Kopyalandı|tekrar bas|not allowed|kopyalanamadı/i, { timeout: 15000 });
    return (await toast.innerText()).trim();
}

test("Gecko: hover then Cmd+C puts a PNG on the clipboard or says to press again — never a silent/permission failure", async ({ page }) => {
    const errors = [];
    page.on("pageerror", e => errors.push(String(e)));
    await arm(page, fs.readFileSync(distPath, "utf8"));
    let toast = await copyOnce(page);
    expect(toast, "first Cmd+C toast").not.toMatch(/not allowed/i);
    if (/tekrar bas/.test(toast)) {
        await page.keyboard.press("Meta+C");
        await expect(page.locator("#koppy-copy-toast")).toContainText(/Kopyalandı/, { timeout: 8000 });
        toast = (await page.locator("#koppy-copy-toast").innerText()).trim();
    }
    expect(toast).toMatch(/Kopyalandı: 360×240/);
    // Playwright's Firefox cannot read the OS clipboard (paste is not delivered), so the
    // Gecko rule is asserted at the API boundary: the write that finally succeeded must hand
    // Gecko a READY Blob, not a pending Promise (which real Zen rejects once activation lapses).
    const kinds = await page.evaluate(() => window.__writes);
    expect(kinds.length).toBeGreaterThan(0);
    expect(kinds[kinds.length - 1]).toBe("blob");
    expect(kinds).not.toContain("promise");
    // Real bytes: the last write handed Gecko a non-empty, valid image/png (PNG signature 137,80,78,71,13,10,26,10).
    const bytes = await page.evaluate(() => window.__bytes);
    expect(bytes.length).toBeGreaterThan(0);
    const last = bytes[bytes.length - 1];
    expect(last.type).toBe("image/png");
    expect(last.size).toBeGreaterThan(0);
    expect(last.sig).toBe("137,80,78,71,13,10,26,10");
    // Real paste into the sink after Cmd+C: an image/png item must arrive.
    const pasted = await pasteItems(page);
    expect(pasted.items, "pasted items " + JSON.stringify(pasted)).toContain("file:image/png");
    expect(errors).toEqual([]);
});

// K31: hover warm-up must be silent; the indicator exists only after Cmd+C and must not drift on scroll.
const visibleIndicators = page => page.evaluate(() => [...document.querySelectorAll("#koppy-copy-feedback, .koppy-copy-source-outline")].filter(e => getComputedStyle(e).display !== "none").length);

test("K31: hover alone (no key) shows no Koppy indicator, even after the warm-up finishes", async ({ page }) => {
    await arm(page, fs.readFileSync(distPath, "utf8"));
    await page.hover("#wiki-image");
    for (let i = 0; i < 6; i++) { await page.waitForTimeout(500); expect(await visibleIndicators(page), "indicator during hover " + i).toBe(0); }
    await page.waitForTimeout(DELAY_MS);
    expect(await visibleIndicators(page), "indicator after warm-up").toBe(0);
    await page.mouse.move(5, 5);
    await page.hover("#wiki-image");
    await page.waitForTimeout(1000);
    expect(await visibleIndicators(page)).toBe(0);
});

test("K31: Cmd+C after warm-up shows Kopyalandı directly; scrolling keeps indicator aligned to the image or hidden", async ({ page }) => {
    await arm(page, fs.readFileSync(distPath, "utf8"));
    await page.evaluate(() => { document.body.style.minHeight = "3000px"; });
    await page.hover("#wiki-image");
    await page.waitForTimeout(DELAY_MS + 1500);
    await page.keyboard.press("Meta+C");
    await expect(page.locator("#koppy-copy-feedback .koppy-copy-feedback-label")).toContainText(/Kopyalandı/, { timeout: 8000 });
    await page.evaluate(() => window.scrollBy(0, 300));
    await page.waitForTimeout(150);
    const res = await page.evaluate(() => {
        const root = document.getElementById("koppy-copy-feedback");
        const img = document.getElementById("wiki-image").getBoundingClientRect();
        const r = root.getBoundingClientRect();
        return { hidden: getComputedStyle(root).display === "none", dy: Math.abs((r.top + 4) - img.bottom), dx: Math.abs(r.left - img.left) };
    });
    expect(res.hidden || (res.dy <= 6 && res.dx <= 6), JSON.stringify(res)).toBe(true);
});
