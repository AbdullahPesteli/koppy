const L=require("./tmlib.js");
(async()=>{
 const d=await L.setup(process.argv[2]);
 try{
  await d.newTab("http://127.0.0.1:47999/page");await L.sleep(3000);
  console.log("koppy present:",await d.exec(`return !!document.querySelector('#koppy-copy-toast, [id^=koppy]') || (typeof window.KoppyGoogleCopy)`));
  console.log("pb before",JSON.stringify(L.pb()));
  await d.moveTo("#t");await L.sleep(500);
  await d.press(["\uE03D","c"]);await L.sleep(3000);
  console.log("toast:",await d.exec(`const t=document.querySelector('#koppy-copy-toast');return t&&t.innerText`));
  console.log("pb after",JSON.stringify(L.pb()));
 }catch(e){console.log("E",e.stack)}
 await d.close();
})();
