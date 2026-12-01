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
test("K35 sizeLabel / previewEnabled", () => {
    assert.equal(Deck.sizeLabel({ floatBar: { previewMaxSizeW: 720, previewMaxSizeH: 540 } }), "720 × 540");
    assert.equal(Deck.sizeLabel({ floatBar: { previewMaxSizeW: 0, previewMaxSizeH: 0 } }), "Ekrana sığdır");
    assert.equal(Deck.previewEnabled({ floatBar: { globalkeys: { command: true } } }), true);
    assert.equal(Deck.previewEnabled({ floatBar: { globalkeys: { command: false, ctrl: false } } }), false);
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
