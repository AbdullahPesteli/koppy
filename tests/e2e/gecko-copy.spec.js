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

async function pasteSize(page) {
    return page.evaluate(() => new Promise(resolve => {
        const sink = document.getElementById("sink"); sink.focus();
        document.addEventListener("paste", e => { e.preventDefault(); resolve([...e.clipboardData.files].map(f => f.type + ":" + f.size)); }, { once: true, capture: true });
        setTimeout(() => resolve(["timeout"]), 3000);
    }));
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
    expect(errors).toEqual([]);
});
