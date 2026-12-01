// K35: side-by-side (mock | real panel) + pixel sampling of the main surface pairs. Headless chromium only.
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("@playwright/test");
const root = path.resolve(__dirname, "..");
const mock = process.env.K35_MOCK || path.join(process.env.HOME, ".hermes/profiles/jack/cache/scratch/koppy-design/A.png");
const b64 = file => "data:image/png;base64," + fs.readFileSync(file).toString("base64");
(async () => {
    const browser = await chromium.launch({ headless: true, channel: "chrome" });
    const page = await browser.newPage({ viewport: { width: 800, height: 700 }, deviceScaleFactor: 1 });
    // 1) comparison sheet: mock cropped to its panel (x 332..860 of the 872px preview => scale 2) vs real panel, both at 340 css px wide
    await page.setContent(`<body style="margin:0;background:#101012;color:#ddd;font:12px sans-serif"><div style="display:flex;gap:24px;padding:16px;align-items:flex-start">
      <div><div>Mock A (hedef)</div><div style="width:340px;height:352px;overflow:hidden;border-radius:14px"><img id=m src="${b64(mock)}" style="width:562px;margin-left:-214px;margin-top:-8px"></div></div>
      <div><div>Gerçek panel (dist, 340 px)</div><img id=r src="${b64(path.join(root, "reports/k35/panel.png"))}" style="width:340px;display:block"></div></div></body>`);
    await page.waitForFunction(() => [...document.images].every(i => i.complete && i.naturalWidth));
    await page.screenshot({ path: path.join(root, "reports/k35/karsilastirma.png") });
    // 2) pixel sampling on the real panel capture
    const out = await page.evaluate(async src => {
        const img = new Image(); img.src = src; await img.decode();
        const c = document.createElement("canvas"); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext("2d"); g.drawImage(img, 0, 0);
        const px = (x, y) => Array.from(g.getImageData(x, y, 1, 1).data.slice(0, 3));
        return { w: c.width, h: c.height, panelBg: px(8, 8), rowsBg: px(24, 190), panelBelowRows: px(8, 300), cellDivider: px(98, 90), buttonBg: px(60, 322) };
    }, b64(path.join(root, "reports/k35/panel.png")));
    await browser.close();
    const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const pageBg = [0x20, 0x28, 0x32];
    const result = Object.assign(out, {
        pairs: {
            "panel<->row": { a: out.panelBg, b: out.rowsBg, delta: +dist(out.panelBg, out.rowsBg).toFixed(1) },
            "row<->page zemin": { a: out.rowsBg, b: pageBg, delta: +dist(out.rowsBg, pageBg).toFixed(1) },
            "panel<->page zemin": { a: out.panelBg, b: pageBg, delta: +dist(out.panelBg, pageBg).toFixed(1) },
        },
    });
    fs.writeFileSync(path.join(root, "reports/k35/pixel.json"), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result.pairs));
})();
