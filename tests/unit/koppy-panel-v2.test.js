const test = require("node:test");
const assert = require("node:assert/strict");
const Deck = require("../../src/koppy-control-deck.js");
const Bridge = require("../../src/koppy-bridge.js");

test("K35 formatAgo: seconds -> '2 sn önce', 0 -> em dash", () => {
    assert.equal(Deck.formatAgo(0, 1000), "—");
    assert.equal(Deck.formatAgo(10000, 10400), "şimdi");
    assert.equal(Deck.formatAgo(10000, 12400), "2 sn önce");
    assert.equal(Deck.formatAgo(0 + 1, 61001), "1 dk önce");
    assert.equal(Deck.formatAgo(1, 7200001), "2 sa önce");
});
test("K35 compareVersions", () => {
    assert.equal(Deck.compareVersions("0.9.0", "0.9.0"), 0);
    assert.equal(Deck.compareVersions("0.9.0", "0.9.1"), 1);
    assert.equal(Deck.compareVersions("0.9.1", "0.9.0"), -1);
    assert.equal(Deck.compareVersions("0.9", "0.9.0"), 0);
    assert.equal(Deck.compareVersions("x", "0.9.0"), null);
});
test("K36 previewEnabled / formatBytes / formatAgoShort", () => {
    assert.equal(Deck.previewEnabled({ floatBar: { globalkeys: { command: true } } }), true);
    assert.equal(Deck.previewEnabled({ floatBar: { globalkeys: { command: false, ctrl: false } } }), false);
    assert.equal(Deck.formatBytes(2.4 * 1024 * 1024), "2,4 MB");
    assert.equal(Deck.formatBytes(0), "0 B");
    assert.equal(Deck.formatBytes(3000), "3 KB");
    assert.equal(Deck.formatAgoShort(10000, 10000), "şimdi");
    assert.equal(Deck.formatAgoShort(10000, 12400), "2 sn");
    assert.equal(Deck.formatAgoShort(0, 1), "");
});
test("K42 statusModel shows the installed version, recent-copy time, and one action per failure", () => {
    const base = { installedVersion: "0.9.0", latestVersion: "0.9.0", lastCopyAt: 10000, now: 12400 };
    assert.deepEqual(Deck.statusModel(Object.assign({ bridgeState: "connected" }, base)), { mode: "ok", text: "Köprü Bağlı · 2 sn önce · 0.9.0", action: null, actionLabel: "" });
    assert.equal(
        Deck.statusModel(Object.assign({ bridgeState: "connected" }, base, { lastCopyAt: base.now })).text,
        "Köprü Bağlı · şimdi · 0.9.0",
        "sub-second copy must not read 'şimdi önce'"
    );
    const closed = Deck.statusModel(Object.assign({ bridgeState: "closed" }, base));
    assert.equal(closed.mode, "problem"); assert.equal(closed.actionLabel, "Yeniden bağlan");
    assert.equal(Deck.statusModel(Object.assign({ bridgeState: "key-stale" }, base)).mode, "problem");
    const newer = Deck.statusModel(Object.assign({ bridgeState: "connected" }, base, { latestVersion: "0.9.1" }));
    assert.equal(newer.mode, "update"); assert.equal(newer.actionLabel, "Yenile"); assert.doesNotMatch(newer.text, /kendiliğinden kurulacak/);
    const error = Deck.statusModel({ bridgeState: "connected", installedVersion: "0.9.0", latestVersionError: true });
    assert.equal(error.actionLabel, "Yenile"); assert.match(error.text, /Sürüm denetlenemedi/);
});
test("K36 matchCommands: 'koppy' / empty -> the four core commands; others filter by words (Turkish-insensitive)", () => {
            const cmds = [{ label: "Demeti temizle", core: true, words: "sil" }, { label: "Köprüyü test et", core: true }, { label: "Sürümü kontrol et", core: true, words: "guncelle surum versiyon kontrol" }, { label: "Çubuğu taşı", core: true, words: "cubuk tasi" }];
    assert.equal(Deck.matchCommands(cmds, "koppy").length, 4);
    assert.equal(Deck.matchCommands(cmds, "").length, 4);
    assert.deepEqual(Deck.matchCommands(cmds, "kopru").map(c => c.label), ["Köprüyü test et"]);
    assert.deepEqual(Deck.matchCommands(cmds, "tasi").map(c => c.label), ["Çubuğu taşı"]);
    assert.deepEqual(Deck.matchCommands(cmds, "zzz"), []);
});
test("K35 stackStatus: connected(count) / key-stale(401) / closed / no-token", async () => {
    const make = (health, stack, token) => Bridge.create({ publish: false, window: null, getToken: () => token, httpRequest(o) {
        const r = /\/v1\/health$/.test(o.url) ? health : stack;
        if (r === "error") return o.onerror();
        o.onload({ status: r.status, responseText: JSON.stringify(r.body || {}) });
    } });
    const ok = { status: 200, body: { version: "1.2.0" } };
    assert.deepEqual((await make(ok, { status: 200, body: { count: 3 } }, "t").stackStatus()).state, "connected");
    assert.equal((await make(ok, { status: 200, body: { count: 3 } }, "t").stackStatus()).count, 3);
    assert.equal((await make(ok, { status: 401 }, "t").stackStatus()).state, "key-stale");
    assert.equal((await make("error", null, "t").stackStatus()).state, "closed");
    assert.equal((await make(ok, null, "").stackStatus()).state, "no-token");
});
