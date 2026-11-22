// K31 real-Tampermonkey (Firefox -headless) probe. usage: node k31.js <dist>
// hover 2s without key -> visible Koppy indicator count must be 0; Cmd+C -> paste image/png bytes > 0.
const L = require("../../k29/probes/tmlib.js");
const KEY = ["\uE03D", "c"], PASTE = ["\uE03D", "v"];
const sink = `let ce=document.getElementById('__sink');if(!ce){ce=document.createElement('div');ce.id='__sink';ce.contentEditable='true';ce.style.cssText='position:fixed;left:0;bottom:0;width:50px;height:20px;z-index:2147483647;opacity:.01';document.documentElement.appendChild(ce)}window.__p=null;`;
const armPaste = `const ce=document.getElementById('__sink');ce.focus();document.addEventListener('paste',e=>{const cd=e.clipboardData;e.preventDefault();window.__p={files:[...cd.files].map(f=>f.type+':'+f.size),items:[...cd.items].map(i=>i.kind+':'+i.type)}},{once:true,capture:true})`;
const vis = `return [...document.querySelectorAll('#koppy-copy-feedback,.koppy-copy-source-outline')].filter(e=>getComputedStyle(e).display!=='none').length`;
async function pointer(d, x, y) { await d.call("POST", "/actions", { actions: [{ type: "pointer", id: "m", parameters: { pointerType: "mouse" }, actions: [{ type: "pointerMove", duration: 50, x: Math.round(x) - 5, y: Math.round(y) - 5 }, { type: "pointerMove", duration: 100, x: Math.round(x), y: Math.round(y) }] }] }); }
(async () => {
  const d = await L.setup(process.argv[2], {}); const rows = [];
  try {
    await d.newTab("https://commons.wikimedia.org/wiki/Category:Cats");
    const sel = "img.mw-file-element, .gallery img, #mw-category-media img";
    for (let w = 0; w < 30; w++) { await L.sleep(1500); const c = await d.exec(`return [...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60}).length`, [sel]).catch(() => 0); if (c >= 4) break; }
    await L.sleep(3000);
    const pt = await d.exec(`const e=[...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60})[0];e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]`, [sel]);
    await d.exec(sink);
    await pointer(d, pt[0], pt[1]);
    const seen = [];
    for (let i = 0; i < 8; i++) { await L.sleep(500); seen.push(await d.exec(vis)); }
    rows.push({ hoverIndicatorCounts: seen, hoverIndicatorMax: Math.max(...seen) });
    await d.press(KEY);
    let t = ""; for (let i = 0; i < 60; i++) { await L.sleep(500); t = await d.exec(`const t=document.querySelector('#koppy-copy-toast');return t?t.innerText:''`); if (/Kopyaland|kopyalanamad/.test(t)) break; }
    await d.exec(armPaste); await d.press(PASTE); await L.sleep(1000);
    const p = await d.exec("return window.__p");
    const bytes = p && p.files[0] ? +p.files[0].split(":")[1] : 0;
    rows.push({ toast: t, paste: p, bytes, ok: seen.every(n => n === 0) && bytes > 0 && /image\/png/.test(p.files[0] || "") });
  } catch (e) { rows.push({ fatal: String(e.stack || e).slice(0, 400) }); }
  await d.close(); console.log(JSON.stringify(rows, null, 1)); process.exit(0);
})();
