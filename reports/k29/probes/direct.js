const { firefox } = require("/Users/pestly/Documents/AI Coding Projects/Koppy/.worktrees/t_c4e375ec/node_modules/@playwright/test");
(async()=>{
 const b = await firefox.launch({headless:true,executablePath:"/Users/pestly/Library/Caches/ms-playwright/firefox-1555/firefox/Nightly.app/Contents/MacOS/firefox"});
 const page = await (await b.newContext()).newPage();
 await page.route("https://x.test/**",r=>r.fulfill({status:200,contentType:"text/html",body:"<!doctype html><div id=b contenteditable>x</div>"}));await page.goto("https://x.test/p");
 const png="iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
 for (const mode of ["text","blob","promise","promise-delayed"]) {
  await page.evaluate(()=>navigator.clipboard.writeText("S")).catch(e=>console.log("wt",e.message));
  await page.focus("#b");await page.keyboard.press("a");
  await page.evaluate(()=>{window.__r=null;document.addEventListener("keydown",async function h(e){document.removeEventListener("keydown",h,true);},true)});
  const r = await page.evaluate(async([mode,png])=>{
   const cv=document.createElement("canvas");cv.width=200;cv.height=100;cv.getContext("2d").fillRect(0,0,150,50);const blob=await new Promise(r=>cv.toBlob(r,"image/png"));
   try{ if(mode==="text"){await navigator.clipboard.writeText("HELLO-TXT");return {rt:await navigator.clipboard.readText()}}
    const v = mode==="blob"?blob:mode==="promise"?Promise.resolve(blob):new Promise(r=>setTimeout(()=>r(blob),300));
    await navigator.clipboard.write([new ClipboardItem({"image/png":v})]);
    const it=await navigator.clipboard.read(); const out=[];for(const i of it)for(const t of i.types){out.push([t,(await i.getType(t)).size])}
    return {ok:1,out,ua:navigator.userActivation&&navigator.userActivation.isActive};
   }catch(e){return {err:String(e)}}
  },[mode,png]);
  await page.evaluate(()=>{window.__paste=null;document.addEventListener("paste",e=>{window.__paste=[...e.clipboardData.items].map(i=>i.kind+":"+i.type+":"+(i.getAsFile()?i.getAsFile().size:""))},{once:true,capture:true})});await page.keyboard.press("Meta+v");await page.waitForTimeout(500);console.log("paste",JSON.stringify(await page.evaluate(()=>window.__paste)));console.log(mode,JSON.stringify(r),require("child_process").execFileSync(process.env.TMPDIR+"/p/pb").toString().trim());
 }
 await b.close();
})();
