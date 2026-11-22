// FIX-K29 real-Tampermonkey (Firefox -headless) probes. usage: TMPDIR=<scratch>/ node fixk29.js <dist> <text|commons|cors>
const path = require("path");
const L = require("../../k29/probes/tmlib.js");
const { serve } = require("../../k29/probes/srv.js");
const KEY = ["\uE03D", "c"], PASTE = ["\uE03D", "v"];
const sink = `let ce=document.getElementById('__sink');if(!ce){ce=document.createElement('div');ce.id='__sink';ce.contentEditable='true';ce.style.cssText='position:fixed;left:0;bottom:0;width:50px;height:20px;z-index:2147483647;opacity:.01';document.documentElement.appendChild(ce)}window.__p=null;const ot=document.querySelector('#koppy-copy-toast');if(ot)ot.remove();`;
const armPaste = `const ce=document.getElementById('__sink');ce.focus();document.addEventListener('paste',e=>{const cd=e.clipboardData;e.preventDefault();window.__p={files:[...cd.files].map(f=>f.type+':'+f.size),items:[...cd.items].map(i=>i.kind+':'+i.type),text:cd.getData('text/plain')}},{once:true,capture:true})`;
async function pointer(d, x, y) { await d.call("POST", "/actions", { actions: [{ type: "pointer", id: "m", parameters: { pointerType: "mouse" }, actions: [{ type: "pointerMove", duration: 50, x: Math.round(x) - 5, y: Math.round(y) - 5 }, { type: "pointerMove", duration: 100, x: Math.round(x), y: Math.round(y) }] }] }); }
async function waitToast(d, re, ms = 45000, retry = true) { let t = "", retried = 0, seen = []; for (let i = 0; i < ms / 500; i++) { await L.sleep(500); t = await d.exec(`const t=document.querySelector('#koppy-copy-toast');return t?t.innerText:''`); if (t && seen[seen.length - 1] !== t) seen.push(t); if (retry && /tekrar bas/.test(t) && !retried) { retried = 1; await d.press(KEY); continue; } if (re.test(t)) break; } return { toast: t, seen }; }
(async () => {
  const [script, which] = [process.argv[2], process.argv[3]];
  const extra = {};
  let imgSrv;
  if (which === "cors") { // image on another origin WITHOUT CORS headers -> fetch fails -> GM path -> TM asks
    imgSrv = await serve(47998, {});
    extra["/p2"] = { type: "text/html", body: Buffer.from('<!doctype html><body style="margin:0"><img id=t src="https://www.python.org/static/img/python-logo.png" style="position:absolute;left:200px;top:100px;width:400px;height:300px"><p id=p>x</p></body>') };
  }
  const d = await L.setup(script, extra); const rows = [];
  try {
    if (which === "text") {
      await d.newTab("https://en.wikipedia.org/wiki/Cat"); await L.sleep(12000);
      await d.exec(sink);
      const exp = await d.exec(`const p=[...document.querySelectorAll('#mw-content-text p')].find(p=>p.innerText.trim().length>200);p.scrollIntoView({block:'center'});const r=document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r);return s.toString()`);
      rows.push({ selectedLen: exp.length, selectedHead: exp.slice(0, 60) });
      await d.press(KEY); await L.sleep(1500);
      // re-select is lost when focusing the sink, so paste-sink path: copy already happened
      await d.exec(armPaste); await d.press(PASTE); await L.sleep(1000);
      const p = await d.exec("return window.__p");
      rows.push({ paste: p, expectedHead: exp.slice(0, 60), textMatch: !!p && p.text.replace(/\s+/g, " ").trim() === exp.replace(/\s+/g, " ").trim(), filesEmpty: !!p && p.files.length === 0 });
    } else if (which === "commons") {
      await d.newTab("https://commons.wikimedia.org/wiki/Category:Cats"); 
      const sel = "img.mw-file-element, .gallery img, #mw-category-media img";
      for (let w = 0; w < 30; w++) { await L.sleep(1500); const c = await d.exec(`return [...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60}).length`, [sel]).catch(() => 0); if (c >= 4) break; }
      await L.sleep(3000);
      for (let k = 0; k < 3; k++) {
        const r = { try: k + 1 };
        const pt = await d.exec(`const els=[...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60});const e=els[arguments[1]];if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,e.currentSrc||e.src]`, [sel, k]);
        if (!pt) { r.err = "no-element"; rows.push(r); continue; }
        r.src = pt[2];
        // reset clipboard to a text sentinel so a stale image from the previous try can't pass: native copy of the sink text
        await d.exec(sink);
        const sp = await d.exec(`const ce=document.getElementById('__sink');ce.textContent='SENTINEL';const r=document.createRange();r.selectNodeContents(ce);const s=getSelection();s.removeAllRanges();s.addRange(r);const b=ce.getBoundingClientRect();return [b.left+b.width/2,b.top+b.height/2]`);
        await pointer(d, sp[0], sp[1]); await L.sleep(400); await d.press(KEY); await L.sleep(600);
        await d.exec(armPaste); await d.press(PASTE); await L.sleep(600);
        r.sentinel = await d.exec("return window.__p"); // must be text-only, no file
        await d.exec(`getSelection().removeAllRanges();document.getElementById('__sink').blur();return 1`);
        await pointer(d, pt[0], pt[1]); await L.sleep(1200);
        await d.exec(sink); await d.press(KEY);
        const w = await waitToast(d, /Kopyaland|kopyalanamad|hata|Hata|izni bekleniyor/); r.toast = w.toast; r.toastSeen = w.seen;
        await d.exec(armPaste); await d.press(PASTE); await L.sleep(1000);
        const p = await d.exec("return window.__p"); r.paste = p;
        const bytes = p && p.files[0] ? +p.files[0].split(":")[1] : 0; r.sentinelClean = !!(r.sentinel && r.sentinel.files.length === 0); r.bytes = bytes; r.ok = r.sentinelClean && bytes > 0 && /image\/png/.test(p.files[0]) && /Kopyaland/.test(r.toast);
        rows.push(r);
      }
    } else if (which === "cors") {
      await d.newTab("http://127.0.0.1:47999/p2"); await L.sleep(5000);
      const pt = await d.exec(`const e=document.getElementById('t');const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]`);
      await pointer(d, pt[0], pt[1]); await L.sleep(800);
      await d.exec(sink); await d.press(KEY);
      const w = await waitToast(d, /izni bekleniyor/, 12000, false); rows.push({ toast: w.toast, toastSeen: w.seen, permissionToastVisible: /Tampermonkey izni bekleniyor/.test(w.seen.join("|")) });
      rows.push({ handles: await d.call("GET", "/window/handles").then(h => h.length) });
    }
    rows.push({ pageerrors: await d.exec(`return window.__errs||null`).catch(() => null) });
  } catch (e) { rows.push({ fatal: String(e.stack || e).slice(0, 400) }); }
  await d.close(); if (imgSrv) imgSrv.close();
  console.log(JSON.stringify(rows, null, 1)); process.exit(0);
})();
