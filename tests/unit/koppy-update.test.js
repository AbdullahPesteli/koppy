const test = require('node:test');
const assert = require('node:assert/strict');
const Deck = require('../../src/koppy-control-deck.js');
const { JSDOM } = require('jsdom');

// K41: release status is read in the background; Cmd+K only explains Tampermonkey timing.
for (const result of ['0.8.2', '0.8.3', 'error']) {
    test('background release check status: ' + result, async () => {
        const dom = new JSDOM('<body></body>');
        const url = 'https://example.test/Koppy.meta.js';
        const deck = Deck.install({ document: dom.window.document, window: dom.window,
            config: { fields: {} }, prefs: { floatBar: { globalkeys: {} } }, requireTrusted: false,
            bridgeState: 'connected', installedVersion: '0.8.2',
            getLatestVersion: () => result === 'error' ? Promise.reject(new Error('offline')) : Promise.resolve(result),
            downloadUrl: 'https://example.test/Koppy.user.js', openDownload() {},
        });
        deck.show();
        const root = dom.window.document.querySelector('koppy-control-deck').shadowRoot;
        for (let i = 0; i < 5; i++) await new Promise(resolve => setImmediate(resolve));
        const text = root.querySelector('.line-text').textContent;
        assert.match(text, result === 'error' ? /güncelleme denetlenemedi/ : result === '0.8.2' ? /güncel/ : /kendiliğinden kurulacak/);
        deck.hide(); dom.window.close();
    });
}

test('built updater uses GM version and opens the configured @downloadURL in a new tab', () => {
    const source = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../../dist/Koppy.user.js'), 'utf8');
    assert.match(source, /const koppyOpenUpdate = globalThis.KoppyControlDeck.createUpdateChecker/);
    assert.match(source, /installedVersion: GM_info.script.version/);
    assert.match(source, /downloadUrl: "https:\/\/raw\.githubusercontent\.com\/AbdullahPesteli\/koppy\/release\/dist\/Koppy\.user\.js"/);
    assert.match(source, /openDownload: url => _GM_openInTab\(url, \{active:true\}\)/);
});

test('newer release is compared numerically', async () => {
    const check = Deck.createUpdateChecker({ version: '0.8.2', request(o) {
        o.onload({ status: 200, responseText: '// @version 0.8.10' });
    } });
    assert.equal(await check(), '0.8.10 hazır');
});

test('update GET reads the published version without opening a tab', async () => {
    let tabs = 0;
    const check = Deck.createUpdateChecker({
        url: 'https://example.test/Koppy.user.js', version: '0.8.2',
        GM_openInTab() { tabs++; },
        request(options) {
            assert.equal(options.method, 'GET');
            assert.equal(options.cache, false);
            assert.equal(options.timeout, 5000);
            assert.equal(options.url, 'https://example.test/Koppy.user.js');
            options.onload({ status: 200, responseText: '// ==UserScript==\n// @version 0.8.2\n// ==/UserScript==' });
        },
    });
    assert.equal(await check(), 'Güncel (0.8.2)');
    assert.equal(tabs, 0);
});

// ---- K30: lightweight Koppy.meta.js, identical header, frozen grant/connect ----
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '../..');
const header = text => text.slice(0, text.indexOf('// ==/UserScript==') + '// ==/UserScript=='.length);
const lines = (text, key) => header(text).split('\n').filter(l => new RegExp('^// @' + key + '\\s').test(l)).map(l => l.replace(/\s+/g, ' ').trim());

test('K30 build emits Koppy.meta.js with a header byte-identical to dist', () => {
    const out = path.join(process.env.TMPDIR || require('node:os').tmpdir(), 'k30-build-' + process.pid);
    fs.mkdirSync(out, { recursive: true });
    execFileSync(process.execPath, [path.join(root, 'scripts/build.mjs')], { cwd: root, env: { ...process.env, KOPPY_BUILD_OUT: path.join(out, 'Koppy.user.js') } });
    const full = fs.readFileSync(path.join(out, 'Koppy.user.js'), 'utf8');
    const meta = fs.readFileSync(path.join(out, 'Koppy.meta.js'), 'utf8');
    assert.equal(meta, header(full) + '\n');
    assert.ok(Buffer.byteLength(meta) < 8192, 'meta.js must stay a few KB');
    assert.ok(meta.startsWith('// ==UserScript=='));
    fs.rmSync(out, { recursive: true, force: true });
});

test('K30 committed dist header equals dist/Koppy.meta.js; updateURL=meta, downloadURL=full', () => {
    const full = fs.readFileSync(path.join(root, 'dist/Koppy.user.js'), 'utf8');
    const meta = fs.readFileSync(path.join(root, 'dist/Koppy.meta.js'), 'utf8');
    assert.equal(meta, header(full) + '\n');
    assert.match(meta, /^\/\/ @updateURL\s+https:\/\/raw\.githubusercontent\.com\/AbdullahPesteli\/koppy\/release\/dist\/Koppy\.meta\.js$/m);
    assert.match(meta, /^\/\/ @downloadURL\s+https:\/\/raw\.githubusercontent\.com\/AbdullahPesteli\/koppy\/release\/dist\/Koppy\.user\.js$/m);
    assert.match(meta, new RegExp('^// @version\\s+' + require('../../package.json').version.replace(/\./g, '\\.') + '$', 'm'));
});

test('@grant/@connect lists are identical to origin/release (silent update must not re-prompt)', t => {
    let released;
    try { released = execFileSync('git', ['show', 'origin/release:dist/Koppy.user.js'], { cwd: root, maxBuffer: 64e6 }).toString(); }
    catch (_) { t.skip('origin/release not available'); return; }
    const current = fs.readFileSync(path.join(root, 'dist/Koppy.meta.js'), 'utf8');
    for (const key of ['grant', 'connect', 'require', 'match', 'include', 'run-at', 'noframes']) {
        assert.deepEqual(lines(current, key), lines(released, key), '@' + key + ' differs from origin/release');
    }
    assert.ok(lines(current, 'grant').length > 0 && lines(current, 'connect').length > 0);
});
