// K32 real-Tampermonkey (Firefox -headless) vs REAL bridge. usage: TMPDIR=<scratch>/ node k32.js <user.js with token seeded via GM_setValue>
// 3 Commons images -> Cmd+C each -> GET /v1/stack count must grow by 3. Token read from ~/.koppy/bridge-token, never printed.
const fs = require("fs"), os = require("os");
const L = require("../../k29/probes/tmlib.js");
const TOKEN = fs.readFileSync(os.homedir() + "/.koppy/bridge-token", "utf8").trim();
const KEY = ["\uE03D", "c"];
const api = async (m, p) => { const r = await fetch("http://127.0.0.1:47651" + p, { method: m, headers: { "X-Koppy-Token": TOKEN } }); return r.json(); };
async function pointer(d, x, y) { await d.call("POST", "/actions", { actions: [{ type: "pointer", id: "m", parameters: { pointerType: "mouse" }, actions: [{ type: "pointerMove", duration: 50, x: Math.round(x) - 5, y: Math.round(y) - 5 }, { type: "pointerMove", duration: 100, x: Math.round(x), y: Math.round(y) }] }] }); }
async function allow(d) { const cur = await d.call("GET","/window/handles"); for (const h of cur) { try { await d.call("POST","/window",{handle:h}); const u = await d.call("GET","/url"); if (/ask\.html/.test(u)) { const r = await d.exec("const b=[...document.querySelectorAll('input[type=button],button,input[type=submit]')];return b.map(x=>x.id+'|'+(x.value||x.innerText)).join(';;')"); console.error("ASKBTNS", r); const c = await d.exec("const b=[...document.querySelectorAll('input[type=button],button')].find(x=>/always|her zaman|Sürekli|Tüm|Domain|alan adı/i.test((x.value||x.innerText)));if(b){b.click();return (b.value||b.innerText)}return null"); console.error("CLICKED", c); } } catch (e) {} } await L.sleep(800); const back = await d.find("commons.wikimedia.org"); if (back) await d.call("POST","/window",{handle:back}); }
(async () => {
  const rows = [];
  const before = await api("GET", "/v1/stack"); rows.push({ countBefore: before.count });
  const d = await L.setup(process.argv[2], {});
  try {
    await d.newTab("https://commons.wikimedia.org/wiki/Category:Cats");
    const sel = "img.mw-file-element, .gallery img, #mw-category-media img";
    for (let w = 0; w < 30; w++) { await L.sleep(1500); const c = await d.exec(`return [...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60}).length`, [sel]).catch(() => 0); if (c >= 4) break; }
    await L.sleep(3000);
    for (let k = 0; k < 3; k++) {
      const pt = await d.exec(`const els=[...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60});const e=els[arguments[1]];e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]`, [sel, k]);
      await pointer(d, pt[0], pt[1]); await L.sleep(4000);
      await d.press(KEY);
      await L.sleep(2500); await allow(d);
      let t = ""; for (let i = 0; i < 60; i++) { await L.sleep(500); t = await d.exec(`const t=document.querySelector('#koppy-copy-toast');return t?t.innerText:''`); if (/Kopyaland|kopyalanamad/.test(t)) break; }
      await L.sleep(1500);
      rows.push({ k: k + 1, toast: t, bridgeCount: (await api("GET", "/v1/stack")).count });
    }
    rows.push({ handles: await d.call("GET","/window/handles").then(h=>h.length) });for (const h of await d.call("GET","/window/handles")) { try { await d.call("POST","/window",{handle:h}); const u = await d.call("GET","/url"); if (/ask\.html/.test(u)) { rows.push({ askPage: u.slice(0,120), text: (await d.exec("return document.body.innerText.slice(0,300)")) }); } } catch (e) {} } rows.push({ kpush: await d.exec(`return document.documentElement.getAttribute("data-kpush")+"~"+document.documentElement.getAttribute("data-kpush2")+"~"+(typeof GM_getValue)`) });rows.push({ badge: await d.exec(`const b=document.getElementById('koppy-stack-cursor');return b?[b.textContent,getComputedStyle(b).display]:null`) });
  } catch (e) { rows.push({ fatal: String(e.stack || e).slice(0, 400) }); }
  const after = await api("GET", "/v1/stack"); rows.push({ finalCount: after.count, names: after.items.map(i => i.name) });
  await api("POST", "/v1/stack/clear"); rows.push({ clearedTo: (await api("GET", "/v1/stack")).count, ownerStackBeforeWasDiscarded: before.count });
  await d.close(); console.log(JSON.stringify(rows, null, 1)); process.exit(0);
})();
