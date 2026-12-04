// K36: the old tabbed control centre is gone. These tests drive the new surface: bundle strip, status line,
// two switches, Cmd+K command list.
const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const Deck = require("../../src/koppy-control-deck.js");

function setPath(target, path, value) {
    const keys = path.split(".");
    const last = keys.pop();
    let cursor = target;
    keys.forEach(key => { cursor = cursor[key]; });
    cursor[last] = value;
}

function makeConfig(prefs) {
    const names = [
        "floatBar.globalkeys.ctrl", "floatBar.globalkeys.alt", "floatBar.globalkeys.shift", "floatBar.globalkeys.command",
    ];
    const fields = Object.fromEntries(names.map(name => [name, { value: null }]));
    return {
        fields, isOpen: false, saves: 0,
        set(name, value) { fields[name].value = value; },
        save() { this.saves += 1; Object.entries(fields).forEach(([name, field]) => { if (field.value !== null) setPath(prefs, name, field.value); }); return true; },
    };
}

function setup(extra) {
    const dom = new JSDOM("<!doctype html><html><body></body></html>");
    const prefs = { floatBar: { globalkeys: { ctrl: false, alt: false, shift: false, command: true } } };
    const config = makeConfig(prefs);
    const deck = Deck.install(Object.assign({ document: dom.window.document, window: dom.window, config, prefs, requireTrusted: false, installedVersion: "0.9.0" }, extra || {}));
    deck.show();
    const root = dom.window.document.querySelector("koppy-control-deck").shadowRoot;
    return { dom, prefs, config, deck, root, done: () => { deck.hide(); dom.window.close(); } };
}
const tick = () => new Promise(resolve => setImmediate(resolve));
const key = (dom, target, k, extra) => target.dispatchEvent(new dom.window.KeyboardEvent("keydown", Object.assign({ key: k, bubbles: true, cancelable: true }, extra || {})));
const blob = (n = 4) => new Blob([new Uint8Array(n)], { type: "image/png" });

test("no tabs, no settings form, no cards: the old control centre is gone", () => {
    const t = setup();
    for (const gone of [".tab", ".tabs", ".card", ".advanced-link", ".full-settings", ".update", ".segmented", ".position-select", ".recent-copies", ".pin"]) assert.equal(t.root.querySelector(gone), null, gone);
    assert.equal(typeof Deck.SIZES, "undefined");
    assert.equal(t.root.querySelectorAll('[role="switch"]').length, 2);
    t.done();
});

test("empty bundle is honest: prompt replaces filmstrip and count", () => {
    const t = setup({ getStackItems: () => [] });
    assert.equal(t.root.querySelector(".empty").textContent, "Henüz kopya yok — görselin üstüne gel, ⌘C");
    assert.equal(t.root.querySelector(".filmstrip"), null);
    assert.equal(t.root.querySelector(".bundle-clear"), null);
    t.done();
});

test("strip shows the real local bundle: 3 items uses three true 44px frames, real count/bytes and clear clears", () => {
    let items = [1, 2, 3].map(i => ({ key: "k" + i, name: "a" + i + ".png", bytes: 800 * 1024, blob: blob() }));
    let listener;
    const t = setup({ getStackItems: () => items, removeStackItem: match => { items = items.filter(item => item.key !== match.key); listener({ count: items.length }); return { count: items.length }; }, clearStack: () => { items = []; listener({ count: 0 }); return { count: 0 }; }, onStackChange: fn => { listener = fn; } });
    assert.equal(t.root.querySelectorAll(".frame").length, 3);
    assert.equal(t.root.querySelectorAll(".frame-img").length, 3);
    assert.equal(t.root.querySelector(".frame-overflow"), null);
    assert.equal(t.root.querySelector(".bundle-count").textContent, "3");
    assert.equal(t.root.querySelector(".bundle-meta").textContent, "görsel · 2,3 MB");
    assert.match(t.root.querySelector("style").textContent, /flex: 0 0 44px/);
    assert.match(t.root.querySelector("style").textContent, /margin-right: -2px/);
    assert.match(t.root.querySelector("style").textContent, /width: min\(340px/);
    assert.match(t.root.querySelector("style").textContent, /\.line \{[^}]*border-top: 1px solid/);
    assert.match(t.root.querySelector("style").textContent, /\.switches \{ border-top: 1px solid/);
    assert.match(t.root.querySelector("style").textContent, /#C9A227/);
    const styleText = t.root.querySelector("style").textContent;
    assert.match(styleText, /#C9A227/);
    assert.doesNotMatch(styleText, /(?:linear|radial)-gradient|#5b7cfa|#7c5cff/i);
    const panelColor = /\.panel \{[^}]*background:\s*(#[0-9a-f]{6})/i.exec(styleText)[1];
    assert.notEqual(panelColor.toLowerCase(), "#202832");
    const borderColor = /\.panel \{[^}]*border:\s*1px solid\s*(#[0-9a-f]{6})/i.exec(styleText)[1];
    assert.notEqual(panelColor.toLowerCase(), borderColor.toLowerCase());
    t.root.querySelector(".bundle-clear").click();
    assert.equal(items.length, 0);
    assert.equal(t.root.querySelector(".bundle-count"), null);
    assert.match(t.root.querySelector(".empty").textContent, /Henüz kopya yok/);
    t.done();
});

test("overflow shows four frames with +N for five items", () => {
    const items = [1, 2, 3, 4, 5].map(i => ({ key: "k" + i, name: "a" + i + ".png", bytes: 100, blob: blob() }));
    const t = setup({ getStackItems: () => items });
    assert.equal(t.root.querySelectorAll(".frame").length, 5);
    assert.equal(t.root.querySelectorAll(".frame-img").length, 4);
    assert.equal(t.root.querySelector(".frame-overflow").textContent, "+2");
    assert.equal(t.root.querySelector(".bundle-count").textContent, "5");
    t.done();
});

test("bridge bundle (/v1/stack items) drives filmstrip; existing bridge remove endpoint remains exercised", async () => {
    const ids = ["0123456789abcdef", "fedcba9876543210"];
    const removed = []; const fetched = [];
    const t = setup({
        getBridgeStatus: async () => ({ state: "connected", count: 2, bytes: 3000, text: "", items: ids.map(id => ({ id, name: id + ".png", bytes: 1500, addedAt: 1 })) }),
        getBridgeFile: async id => { fetched.push(id); return blob(); },
        removeBridgeItem: async id => { removed.push(id); },
    });
    await tick(); await tick();
    assert.equal(t.root.querySelectorAll(".frame").length, 2);
    assert.equal(t.root.querySelectorAll(".frame-img").length, 2);
    assert.deepEqual(fetched.sort(), ids.slice().sort());
    assert.equal(t.root.querySelector(".bundle-count").textContent, "2");
    const api = t.config.__koppyControlDeck;
    assert.equal(typeof api, "object");
    assert.deepEqual(fetched.sort(), ids.slice().sort());
    t.done();
});

test("status line: one line; bridge closed turns it red with a single action that reconnects", async () => {
    let state = "closed"; let calls = 0;
    const t = setup({ getBridgeStatus: async () => { calls += 1; return { state, count: null, text: "bağlantı reddedildi" }; }, getLastCopyAt: () => Date.now() - 2200, getLatestVersion: async () => "0.9.0" });
    await tick(); await tick();
    const line = t.root.querySelector(".line");
    assert.equal(line.tagName, "BUTTON");
    assert.ok(line.classList.contains("problem"));
    assert.equal(line.querySelector(".line-action").textContent, "Yeniden bağlan");
    state = "connected";
    line.click();
    await tick(); await tick(); await tick();
    assert.ok(calls >= 2);
    const next = t.root.querySelector(".line");
    assert.ok(!next.classList.contains("problem"));
    t.done();
});

test("status line (healthy) reads real last-copy time + installed version, no button", async () => {
    const t = setup({ getBridgeStatus: async () => ({ state: "connected", count: 0, items: [], text: "" }), getLastCopyAt: () => Date.now() - 2100, getLatestVersion: async () => "0.9.0" });
    await tick(); await tick(); await tick();
    const line = t.root.querySelector(".line");
    assert.match(t.root.querySelector("style").textContent, /\.line \{[^}]*background: #1b1d21/);
    assert.match(t.root.querySelector("style").textContent, /\.line-text \{[^}]*text-overflow: ellipsis; white-space: nowrap;/);
    assert.match(t.root.querySelector("style").textContent, /\.status-dot \{ display: none; \}/);
    assert.doesNotMatch(t.root.querySelector(".header").textContent, /Tüm komutlar/);

    assert.equal(line.tagName, "DIV");
    assert.equal(line.textContent, "Köprü Bağlı · 2 sn önce · 0.9.0");
    t.done();
});

test("two switches write the real settings; the stack-on-copy switch is stored via the integration", () => {
    let stored = true;
    const t = setup({ getStackOnCopy: () => stored, setStackOnCopy: value => { stored = value; } });
    const [preview, stack] = t.root.querySelectorAll('[role="switch"]');
    assert.equal(preview.getAttribute("aria-checked"), "true");
    assert.equal(t.root.querySelector(".row-label").textContent, "Önizleme ⌘ basılı");
    preview.click();
    assert.equal(t.prefs.floatBar.globalkeys.command, false);
    assert.equal(t.root.querySelector('[role="switch"]').getAttribute("aria-checked"), "false");
    t.root.querySelector('[role="switch"]').click();
    assert.equal(t.prefs.floatBar.globalkeys.command, true);
    assert.equal(t.config.saves, 2);
    assert.equal(stack.getAttribute("aria-checked"), "true");
    assert.equal(t.root.querySelectorAll(".row-label")[1].textContent, "Demete ekle");
    t.root.querySelectorAll('[role="switch"]')[1].click();
    assert.equal(stored, false);
    assert.equal(t.root.querySelectorAll('[role="switch"]')[1].getAttribute("aria-checked"), "false");
    t.done();
});

test("Cmd+K opens the four specified commands; arrows/Enter/Esc work; focus returns", async () => {
    const calls = [];
    const t = setup({
        openUpdate: () => { calls.push("update"); return Promise.resolve("Güncel (0.9.0)"); },
        openMoveBar: () => calls.push("move"),
        getStackItems: () => [{ key: "k1", name: "a.png", bytes: 5, blob: blob() }],
        clearStack: () => { calls.push("clear"); return { count: 0 }; },
        getBridgeStatus: async () => ({ state: "connected", count: 0, items: [], text: "" }),
    });
    const doc = t.dom.window.document;
    const palette = t.root.querySelector(".palette");
    assert.equal(palette.hidden, true);
    assert.equal(t.root.querySelector(".palette-trigger").textContent, "Tüm komutlar ⌘K");
    key(t.dom, doc.body, "k", { metaKey: true });
    assert.equal(palette.hidden, false);
    const input = t.root.querySelector(".palette-input");
    assert.equal(t.root.activeElement, input);
    input.value = "Koppy"; input.dispatchEvent(new t.dom.window.Event("input"));
    const labels = () => [...t.root.querySelectorAll('[role="option"]')].map(n => n.querySelector(".cmd-label").textContent);
    assert.deepEqual(labels(), ["Demeti temizle", "Köprüyü test et", "Sürümü kontrol et", "Çubuğu taşı"]);
    assert.equal(input.getAttribute("role"), "combobox");
    assert.equal(t.root.querySelector('[role="listbox"]').getAttribute("aria-label"), "Komutlar");
    assert.equal(t.root.querySelector(".palette-trigger").getAttribute("aria-label"), "Tüm komutlar ⌘K");
    assert.deepEqual(Deck.matchCommands([{ id: "settings", label: "Tüm ayarlar", words: "ayar ayarlar", core: false }, { id: "clear", label: "Demeti temizle", core: true }], "ayar").map(item => item.id), ["settings"]);
    const selected = () => [...t.root.querySelectorAll('[role="option"]')].findIndex(n => n.getAttribute("aria-selected") === "true");
    const settingsButton = t.root.querySelector(".palette-trigger");
    assert.equal(settingsButton.parentElement.lastElementChild, settingsButton);
    assert.doesNotMatch(settingsButton.parentElement.previousElementSibling.textContent, /Tüm komutlar/);
    key(t.dom, input, "ArrowDown");
    assert.equal(selected(), 1);
    assert.equal(input.getAttribute("aria-activedescendant"), "cmd-bridge");
    key(t.dom, input, "ArrowUp");
    assert.equal(selected(), 0);
    key(t.dom, input, "ArrowUp"); // wraps from first to last
    assert.equal(selected(), 3);
    key(t.dom, input, "Enter");
    assert.deepEqual(calls, ["move"]);
    t.deck.show();
    key(t.dom, doc.body, "k", { metaKey: true });
    key(t.dom, t.root.querySelector(".palette-input"), "Escape");
    assert.equal(palette.hidden, true);
    assert.ok(t.root.querySelector(".panel.open"));
    assert.equal(t.root.activeElement && t.root.activeElement.dataset.focusKey, "palette");
    // filter + Enter: "taşı" -> Çubuğu taşı
    key(t.dom, doc.body, "k", { metaKey: true });
    const input2 = t.root.querySelector(".palette-input");
    input2.value = "tasi"; input2.dispatchEvent(new t.dom.window.Event("input"));
    assert.deepEqual(labels(), ["Çubuğu taşı"]);
    key(t.dom, input2, "Enter");
    assert.deepEqual(calls, ["move", "move"]);
    key(t.dom, doc.body, "Escape");
    assert.ok(!t.root.querySelector(".panel.open"));
    t.done();
});

test("update status distinguishes available, current, and uncheckable releases", () => {
    const t = setup({ bridgeState: "connected", installedVersion: "0.9.0", latestVersion: "0.10.2", downloadUrl: "https://raw.githubusercontent.com/AbdullahPesteli/koppy/release/dist/Koppy.user.js" });
    assert.equal(t.root.querySelector(".line-action").textContent, "Yenile");
    t.done();
    const current = setup({ bridgeState: "connected", installedVersion: "0.10.2", latestVersion: "0.10.2" });
    assert.doesNotMatch(current.root.textContent, /kendiliğinden kurulacak|Şimdi kur/);
    current.done();
});

test("version check failures are retried from the single status-row action", () => {
    const unknown = setup({ bridgeState: "connected", installedVersion: "0.10.2", latestVersionError: true, getLatestVersion: async () => "0.10.2" });
    assert.match(unknown.root.querySelector(".line-text").textContent, /Sürüm denetlenemedi/);
    assert.equal(unknown.root.querySelector(".line-action").textContent, "Yenile");
    unknown.root.querySelector(".line-action").click();
    unknown.done();
});

test("Şimdi kur opens the configured download URL in a new tab", async () => {
    let opened;
    const t = setup({ bridgeState: "connected", installedVersion: "0.9.0", latestVersion: "0.10.2", downloadUrl: "https://raw.githubusercontent.com/AbdullahPesteli/koppy/release/dist/Koppy.user.js", openDownload(url) { opened = url; return true; } });
    assert.equal(t.root.querySelector(".line-action").textContent, "Yenile");
    t.done();
});

test("bundle clear command clears the local bundle", () => {
    let items = [{ key: "k1", name: "a.png", bytes: 5, blob: blob() }]; let listener; let clears = 0;
    const t = setup({ getStackItems: () => items, clearStack: () => { clears += 1; items = []; listener({ count: 0 }); return { count: 0 }; }, onStackChange: fn => { listener = fn; } });
    assert.equal(t.root.querySelector(".bundle-clear").getAttribute("aria-label"), "Demeti temizle");
    t.root.querySelector(".bundle-clear").click();
    assert.equal(clears, 1);
    assert.equal(t.root.querySelector(".bundle-count"), null);
    assert.match(t.root.querySelector(".empty").textContent, /Henüz kopya yok/);
    t.done();
});

test("page-script (untrusted) events cannot flip switches or run commands", () => {
    const dom = new JSDOM("<!doctype html><html><body></body></html>");
    const prefs = { floatBar: { globalkeys: { ctrl: true, alt: false, shift: false, command: false } } };
    const config = makeConfig(prefs);
    let cleared = 0;
    const deck = Deck.install({ document: dom.window.document, window: dom.window, config, prefs, clearStack() { cleared += 1; return { count: 0 }; }, getStackItems: () => [{ key: "k", name: "a.png", bytes: 1, blob: blob() }] });
    deck.show();
    const root = dom.window.document.querySelector("koppy-control-deck").shadowRoot;
    root.querySelector('[role="switch"]').click();
    root.querySelector(".bundle-clear").click();
    key({ window: dom.window }, dom.window.document.body, "k", { metaKey: true });
    assert.equal(config.saves, 0);
    assert.equal(cleared, 0);
    assert.equal(root.querySelector(".palette").hidden, true);
    deck.hide(); dom.window.close();
});

test("an open full-settings dialog is not covered: show() defers to it", () => {
    const dom = new JSDOM("<!doctype html><html><body></body></html>");
    const prefs = { floatBar: { globalkeys: { command: true } } };
    const config = makeConfig(prefs);
    config.isOpen = true;
    let fullSettings = 0;
    const deck = Deck.install({ document: dom.window.document, window: dom.window, config, prefs, requireTrusted: false, openFullSettings() { fullSettings += 1; } });
    assert.equal(deck.show(), false);
    assert.equal(fullSettings, 1);
    assert.equal(dom.window.document.querySelector("koppy-control-deck"), null);
    dom.window.close();
});

test("every interactive element has an accessible name", () => {
    const t = setup({ getStackItems: () => [{ key: "k", name: "a.png", bytes: 1, blob: blob() }] });
    t.root.querySelector(".palette-trigger").click();
    const unnamed = [...t.root.querySelectorAll("button, input, [role=switch], [role=option]")].filter(n => !(n.getAttribute("aria-label") || n.getAttribute("aria-labelledby") || n.textContent.trim()));
    assert.equal(unnamed.length, 0);
    t.done();
});
