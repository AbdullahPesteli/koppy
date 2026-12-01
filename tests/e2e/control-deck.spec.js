const fs = require("node:fs");
const path = require("node:path");
const { test, expect } = require("@playwright/test");

const modulePath = path.resolve(__dirname, "../../src/koppy-control-deck.js");

test("live control deck applies a single modifier, repositions an active bar and stays compact", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.setContent("<!doctype html><body style='margin:0;background:#202832'></body>");
    await page.addScriptTag({ path: modulePath });
    await page.evaluate(() => {
        const prefs = window.__deckPrefs = {
            floatBar: {
                position: "top right", previewMaxSizeW: 0, previewMaxSizeH: 0,
                showDelay: 100, hideDelay: 566, stayOut: false,
                globalkeys: { ctrl: true, alt: false, shift: false, command: false, previewFollowMouse: true, closeAfterPreview: true },
            },
        };
        const names = [
            "floatBar.position", "floatBar.previewMaxSizeW", "floatBar.previewMaxSizeH",
            "floatBar.globalkeys.ctrl", "floatBar.globalkeys.alt", "floatBar.globalkeys.shift", "floatBar.globalkeys.command",
            "floatBar.globalkeys.previewFollowMouse", "floatBar.globalkeys.closeAfterPreview",
            "floatBar.showDelay", "floatBar.hideDelay", "floatBar.stayOut",
        ];
        const setPath = (target, path, value) => {
            const keys = path.split("."); const last = keys.pop(); let current = target;
            keys.forEach(key => { current = current[key]; }); current[last] = value;
        };
        const fields = Object.fromEntries(names.map(name => [name, { value: null }]));
        const config = {
            fields, isOpen: false, set(name, value) { fields[name].value = value; },
            save() { Object.entries(fields).forEach(([name, field]) => { if (field.value !== null) setPath(prefs, name, field.value); }); return true; },
        };
        window.__repositions = 0;
        window.__stack = { enabled: false, count: 0, bytes: 0, ready: false, accepted: false, maxItems: 10, maxBytes: 150 * 1024 * 1024 };
        let stackListener;
        window.__deck = window.KoppyControlDeck.install({
            document, window, config, prefs, requireTrusted: false,
            getFloatBar: () => ({ shown: true, data: {}, setPosition() { window.__repositions += 1; } }),
            openUpdate: () => { window.__updates = (window.__updates || 0) + 1; return true; },
            openGallery: () => {
                window.__gallery = (window.__gallery || 0) + 1;
                return Promise.resolve(window.__gallery === 1 ? { opened: true } : false);
            },
            openStitcher: () => { window.__stitch = (window.__stitch || 0) + 1; return true; },
            toggleFloatBar: () => {
                window.__floatToggle = (window.__floatToggle || 0) + 1;
                window.__floatHidden = !window.__floatHidden;
                return { hidden: window.__floatHidden };
            },
            isFloatBarHidden: () => Boolean(window.__floatHidden),
            toggleShortcuts: () => {
                window.__shortcutToggle = (window.__shortcutToggle || 0) + 1;
                window.__shortcutsDisabled = !window.__shortcutsDisabled;
                return { disabled: window.__shortcutsDisabled };
            },
            areShortcutsDisabled: () => Boolean(window.__shortcutsDisabled),
            copyDiagnostics: () => { window.__diagnostics = (window.__diagnostics || 0) + 1; return true; },
            getStackState: () => window.__stack,
            acceptRecentCopies() {
                window.__stack = Object.assign({}, window.__stack, { accepted: true });
                stackListener(window.__stack);
                return window.__stack;
            },
            clearStack() {
                window.__stack = Object.assign({}, window.__stack, { count: 0, bytes: 0 });
                stackListener(window.__stack);
                return window.__stack;
            },
            onStackChange(listener) { stackListener = listener; },
        });
        window.__deck.show();
    });

    const host = page.locator("koppy-control-deck");
    const panel = host.locator(".panel");
    await expect(panel).toBeVisible();
    await host.locator(".advanced-link").click(); // K35: old surface lives under "Gelişmiş"
    await expect(panel).toContainText("Kontrol Merkezi");
    await expect(host.locator(".recent-copies")).toHaveCount(0);
    await expect(panel).toContainText("Sürümü kontrol et");
    await expect(panel).toContainText("Ayrıntılı ayarlar");
    await expect(panel).toContainText("Davranış");
    await host.locator('button[aria-label="Command ile önizleme"]').click();
    await expect.poll(() => page.evaluate(() => window.__deckPrefs.floatBar.globalkeys.command)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__deckPrefs.floatBar.globalkeys.ctrl)).toBe(false);
    await expect(panel).toContainText("Önizleme: Command (⌘) basılı · Kopya: ⌘C.");
    await host.locator(".position-select").selectOption("bottom left");
    await expect.poll(() => page.evaluate(() => window.__repositions)).toBe(1);
    await host.locator(".update").click();
    await expect.poll(() => page.evaluate(() => window.__updates)).toBe(1);
    await host.locator('button.tab:has-text("Davranış")').click();
    await host.locator('button[role="switch"]').first().click();
    await expect.poll(() => page.evaluate(() => window.__deckPrefs.floatBar.globalkeys.previewFollowMouse)).toBe(false);
    await host.screenshot({ path: "test-results/koppy-control-deck-behavior.png" });
    await host.locator('button.tab:has-text("Araçlar")').click();
    await host.screenshot({ path: "test-results/koppy-control-deck-tools.png" });
    await host.locator('button[title="Galeri aç"]').click();
    await host.locator('button[title="Açık görselleri birleştir"]').click();
    await host.locator('button[title="Bu sitede araç çubuğu görünürlüğünü değiştir"]').click();
    await host.locator('button[title="Bu sitede kısayolları değiştir"]').click();
    await host.locator('button[title="Tanı özetini panoya kopyala"]').click();
    await expect.poll(() => page.evaluate(() => [window.__gallery, window.__stitch, window.__floatToggle, window.__shortcutToggle, window.__diagnostics].every(value => value === 1))).toBe(true);
    await expect(host.locator('button[title="Bu sitede araç çubuğu görünürlüğünü değiştir"]')).toHaveText("Simgeyi göster");
    await expect(host.locator('button[title="Bu sitede kısayolları değiştir"]')).toHaveText("Kısayolları aç");
    await host.locator('button[title="Bu sitede araç çubuğu görünürlüğünü değiştir"]').click();
    await host.locator('button[title="Bu sitede kısayolları değiştir"]').click();
    await expect.poll(() => page.evaluate(() => window.__floatToggle === 2 && window.__shortcutToggle === 2)).toBe(true);
    await expect(host.locator('button[title="Bu sitede araç çubuğu görünürlüğünü değiştir"]')).toHaveText("Simgeyi gizle");
    await expect(host.locator('button[title="Bu sitede kısayolları değiştir"]')).toHaveText("Kısayolları kapat");
    await host.locator('button[title="Galeri aç"]').click();
    await expect(host.locator(".status")).toContainText("Galeri için uygun içerik yok");
    await host.locator('button.tab:has-text("Kontrol")').click();
    await host.locator(".pin").click();
    await page.mouse.click(120, 120);
    await expect(panel).toBeVisible();
    await host.locator(".pin").click();
    await page.mouse.click(120, 120);
    await expect(host.locator(".panel.open")).toHaveCount(0);

    await page.evaluate(() => window.__deck.show());
    const handle = host.locator(".title");
    const beforeDrag = await panel.boundingBox();
    await handle.hover({ position: { x: 24, y: 24 } });
    await page.mouse.down();
    await page.mouse.move(760, 180);
    await page.mouse.up();
    const afterDrag = await panel.boundingBox();
    expect(afterDrag.x).toBeLessThan(beforeDrag.x - 80);
    expect(afterDrag.y).toBeLessThan(beforeDrag.y + 80);

    const box = await panel.boundingBox();
    expect(box.width).toBeLessThanOrEqual(340);
    expect(box.height).toBeLessThan(620);
    fs.mkdirSync(path.resolve("test-results"), { recursive: true });
    await page.screenshot({ path: "test-results/koppy-control-deck.png" });
});

test("live control deck uses a bottom sheet on narrow viewports", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ path: modulePath });
    const box = await page.evaluate(() => {
        const prefs = { floatBar: { position: "top right", previewMaxSizeW: 0, previewMaxSizeH: 0, globalkeys: { ctrl: false, alt: false, shift: false, command: true } } };
        const keys = ["floatBar.position", "floatBar.previewMaxSizeW", "floatBar.previewMaxSizeH", "floatBar.globalkeys.ctrl", "floatBar.globalkeys.alt", "floatBar.globalkeys.shift", "floatBar.globalkeys.command"];
        const config = { fields: Object.fromEntries(keys.map(key => [key, { value: null }])), isOpen: false, set(key, value) { this.fields[key].value = value; }, save() { return true; } };
        const deck = window.KoppyControlDeck.install({ document, window, config, prefs });
        deck.show();
        const rect = document.querySelector("koppy-control-deck").shadowRoot.querySelector(".panel").getBoundingClientRect();
        return { left: rect.left, right: rect.right, bottom: rect.bottom, viewport: innerWidth };
    });
    expect(box.left).toBeGreaterThanOrEqual(8);
    expect(box.right).toBeLessThanOrEqual(box.viewport - 8);
    expect(box.bottom).toBeLessThanOrEqual(836);
});
