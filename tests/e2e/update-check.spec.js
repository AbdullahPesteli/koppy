const { test, expect } = require('@playwright/test');
const fs = require('node:fs');
const path = require('node:path');
const dist = fs.readFileSync(path.resolve(__dirname, '../../dist/Koppy.user.js'), 'utf8');
const updater = dist.slice(dist.indexOf('const koppyOpenUpdate ='), dist.indexOf('const koppyCopyDiagnostics ='));

for (const release of ['0.8.2', '0.8.3', 'error']) {
    test('update status: ' + release, async ({ page, context }) => {
        await page.setContent('<body>Original page</body>');
        await page.addScriptTag({ path: path.resolve(__dirname, '../../src/koppy-control-deck.js') });
        await page.evaluate(({ release, updater }) => {
            window.GM_info = { script: { version: '0.8.2' } };
        window.__tabs = []; window.__requests = []; window.__popupUrl = null;
        window._GM_openInTab = window.GM_openInTab = (url, options) => { window.__tabs.push([url, options]); window.__popupUrl = url; window.open(url, '_blank'); return null; };
            window.GM_xmlhttpRequest = o => {
                window.__requests.push({ method: o.method, cache: o.cache, timeout: o.timeout, url: o.url });
                if (release === 'error') o.onerror();
                else o.onload({ status: 200, responseText: '// @version ' + release });
            };
            const getLatestVersion = globalThis.KoppyControlDeck.createLatestVersionFetcher({ url: 'https://example.test/Koppy.meta.js', request: window.GM_xmlhttpRequest });
            window.getLatestVersion = getLatestVersion;
            new Function(updater + `
                KoppyControlDeck.install({ document, window, config: {fields:{}}, prefs: {floatBar:{globalkeys:{}}},
                    installedVersion: '0.8.2', getLatestVersion: window.getLatestVersion, downloadUrl: 'https://raw.githubusercontent.com/AbdullahPesteli/koppy/release/dist/Koppy.user.js',
                    openDownload: url => _GM_openInTab(url, {active:true})
                }).show();`)();
        }, { release, updater });
        const host = page.locator('koppy-control-deck');
        await expect(host.locator('.line-text')).toContainText(release === 'error' ? 'güncelleme denetlenemedi' : release === '0.8.2' ? 'güncel' : 'kendiliğinden kurulacak');
        if (release === '0.8.2') await expect(host.locator('.line-action')).toHaveCount(0);
        if (release === '0.8.3') {
            const popupPromise = page.waitForEvent('popup');
            await host.locator('.line-action').click();
            const popup = await popupPromise;
            expect(await page.evaluate(() => window.__popupUrl)).toBe('https://raw.githubusercontent.com/AbdullahPesteli/koppy/release/dist/Koppy.user.js');
        }
        const state = await page.evaluate(() => ({ tabs: __tabs, requests: __requests }));
        expect(state.tabs).toHaveLength(release === '0.8.3' ? 1 : 0);
        expect(state.requests[0].url).toBe('https://example.test/Koppy.meta.js');
        expect(state.requests[0]).toMatchObject({ method: 'GET', cache: false, timeout: 5000 });
        expect(context.pages()).toHaveLength(release === '0.8.3' ? 2 : 1);
    });
}
