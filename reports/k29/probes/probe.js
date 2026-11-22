const { firefox, chromium } = require("/Users/pestly/Documents/AI Coding Projects/Koppy/.worktrees/t_c4e375ec/node_modules/@playwright/test");
const fs=require("fs");
(async()=>{
 const eng = process.argv[2]==="chromium"?chromium:firefox;
 const FX="/Users/pestly/Library/Caches/ms-playwright/firefox-1555/firefox/Nightly.app/Contents/MacOS/firefox"; const b = await eng.launch(process.argv[2]==="chromium"?{headless:true,channel:"chrome"}:{headless:true,executablePath:FX}); console.log("ver",b.version());
 const ctx = await b.newContext(process.argv[2]==="chromium"?{permissions:["clipboard-read","clipboard-write"]}:{});
 const page = await ctx.newPage();
 page.on("console",m=>console.log("console",m.type(),m.text().slice(0,200)));
 page.on("pageerror",e=>console.log("pageerror",e.message));
 const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
 await page.route("https://shop.example.test/**",r=>{
   if(r.request().url().endsWith(".png")) return r.fulfill({status:200,contentType:"image/png",body:png});
   r.fulfill({status:200,contentType:"text/html",body:'<html><body><img id=t width=300 height=200 src="https://shop.example.test/a.png"><p id=p>hello text</p></body></html>'});});
 await page.addInitScript(()=>{
   window.GM_setClipboard=()=>{}; window.GM_getValue=(k,d)=>d; window.GM_setValue=()=>{};window.GM_addStyle=()=>{};window.GM_registerMenuCommand=()=>{};
   window.GM_xmlhttpRequest=(o)=>{ fetch(o.url).then(async r=>{const b=await r.blob();o.onload&&o.onload({status:r.status,response:b,finalUrl:r.url,responseHeaders:"content-type: "+b.type})}).catch(e=>o.onerror&&o.onerror(e));return {abort(){}}};
   window.GM_info={script:{version:"0.8.3"}};
 });
 await page.goto("https://shop.example.test/p");
 await page.evaluate("(function(){"+fs.readFileSync(process.argv[3],"utf8")+"\n})()");
 await page.waitForTimeout(1000);
 await page.hover("#t"); await page.waitForTimeout(300);
 await page.keyboard.press("Meta+c"); await page.waitForTimeout(2000);
 console.log("toast", await page.evaluate(()=>{const t=document.querySelector("#koppy-copy-toast");return t&&t.innerText}));
 console.log("clip", JSON.stringify(await page.evaluate(async()=>{try{const it=await navigator.clipboard.read();const out=[];for(const i of it){for(const t of i.types){const b=await i.getType(t);out.push([t,b.size])}}return out}catch(e){return String(e)}})));
 await b.close();
})();
