const test = require("node:test");
const assert = require("node:assert/strict");
const { JSDOM } = require("jsdom");
const Koppy = require("../../src/google-images-copy.js");

function fakeHttp(handler, calls) {
    return opts => {
        calls.push(opts);
        setTimeout(() => handler(opts), 0);
    };
}

test("createStackPush: sends raw PNG with token + name; parses evicted", async () => {
    const calls = [];
    const push = Koppy.createStackPush({
        getToken: () => "tok",
        httpRequest: fakeHttp(o => o.onload({ status: 200, responseText: JSON.stringify({ id: "a", count: 10, bytes: 9, evicted: "old" }) }), calls),
    });
    const blob = new Blob(["png"], { type: "image/png" });
    const r = await push(blob, "a b/c.png");
    assert.equal(r.pushed, true);
    assert.equal(r.evicted, "old");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "http://127.0.0.1:47651/v1/stack/add");
    assert.equal(calls[0].method, "POST");
    assert.equal(calls[0].data, blob);
    assert.equal(calls[0].headers["X-Koppy-Token"], "tok");
    assert.equal(calls[0].headers["Content-Type"], "image/png");
    assert.equal(calls[0].headers["X-Koppy-Name"], "a_b_c.png");
});

test("createStackPush: no token -> skipped without any request", async () => {
    const calls = [];
    const push = Koppy.createStackPush({ getToken: () => "", httpRequest: fakeHttp(() => {}, calls) });
    assert.deepEqual(await push(new Blob(["x"]), "n"), { skipped: "no-token" });
    assert.equal(calls.length, 0);
});

test("createStackPush: 401 and network error reject with errorKind", async () => {
    const mk = h => Koppy.createStackPush({ getToken: () => "t", httpRequest: fakeHttp(h, []) });
    await assert.rejects(mk(o => o.onload({ status: 401, responseText: "" }))(new Blob(["x"]), "n"), { errorKind: "unauthorized" });
    await assert.rejects(mk(o => o.onerror())(new Blob(["x"]), "n"), { errorKind: "unreachable" });
});

async function run(stackPush, { copies = 1 } = {}) {
    const dom = new JSDOM(`<!doctype html><img id="i" width="320" height="200" src="https://x.test/s.jpg">`, { url: "https://en.wikipedia.org/wiki/E" });
    const image = dom.window.document.getElementById("i");
    Object.defineProperties(image, { clientWidth: { value: 320 }, clientHeight: { value: 200 }, isConnected: { value: true } });
    image.getBoundingClientRect = () => ({ left: 0, top: 0, right: 320, bottom: 200 });
    class CI { constructor(d) { this.data = d; } }
    const toasts = [], diags = [];
    let n = 0;
    const controller = Koppy.createController({
        document: dom.window.document, window: dom.window, location: dom.window.location,
        navigator: { clipboard: { async write() {} } }, ClipboardItem: CI,
        notify: (m, k) => toasts.push([m, k]),
        diagnostics: { record: (e, f) => diags.push([e, f]) },
        stackStore: null,
        stackPush,
        resolvePic: () => ({ src: "https://x.test/o" + (++n) + ".png", type: "rule" }),
        requestImage: () => ({ promise: Promise.resolve({ blob: new Blob(["in"], { type: "image/jpeg" }) }), abort() {} }),
        normalizeImage: async () => ({ blob: new Blob(["png" + n], { type: "image/png" }), width: 2048, height: 1365 }),
    });
    const results = [];
    for (let i = 0; i < copies; i++) {
        controller.setHoveredImage(image, true);
        results.push(await controller.copyHoveredImage({ key: "c", metaKey: true, target: dom.window.document.body, preventDefault() {}, stopImmediatePropagation() {} }));
    }
    await new Promise(r => setTimeout(r, 10));
    return { controller, results, toasts, diags };
}

test("copy: push success -> one POST per copy, no error toast", async () => {
    const sent = [];
    const { results, toasts } = await run(async blob => { sent.push(blob); return { pushed: true, count: sent.length, evicted: null }; }, { copies: 3 });
    assert.equal(sent.length, 3);
    assert.ok(results.every(r => r.status === "copied"));
    assert.ok(!toasts.some(t => t[1] === "error"));
});

test("copy: 401 / network error -> local stack intact, quiet log, no error toast", async () => {
    for (const kind of ["unauthorized", "unreachable"]) {
        const { controller, results, toasts, diags } = await run(async () => { throw Object.assign(new Error(kind), { errorKind: kind }); }, { copies: 2 });
        assert.equal(controller.getStackState().count, 2);
        assert.ok(results.every(r => r.status === "copied" && r.stacked));
        assert.ok(!toasts.some(t => t[1] === "error"), JSON.stringify(toasts));
        assert.equal(diags.filter(d => d[0] === "stack_push_failed").length, 2);
        assert.equal(diags.find(d => d[0] === "stack_push_failed")[1].errorKind, kind);
    }
});

test("copy: bridge eviction -> toast and Cmd+Z restores local list", async () => {
    const { controller, toasts } = await run(async () => ({ pushed: true, count: 10, evicted: "oldid" }), { copies: 2 });
    assert.ok(toasts.some(t => /en eski görsel çıkarıldı \(sınır 10\)/.test(t[0])));
    assert.equal(controller.undoStack().undone, true);
    assert.equal(controller.getStackState().count, 1);
});

test("copy: push never blocks the copy result", async () => {
    let release;
    const gate = new Promise(r => { release = r; });
    const { results } = await run(() => gate.then(() => ({ pushed: true })), { copies: 1 });
    assert.equal(results[0].status, "copied");
    release();
});
