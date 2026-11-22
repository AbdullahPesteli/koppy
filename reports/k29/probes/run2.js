const L=require("./tmlib.js");
(async()=>{
 const d=await L.setup(process.argv[2]);
 try{
  await d.newTab("http://shop.example.com:47999/page");await L.sleep(3000);
  console.log(await d.exec(`const i=document.querySelector('#t');return [location.href,i.currentSrc,i.complete,i.naturalWidth,typeof unsafeWindow, document.title, [...document.querySelectorAll('[id*=koppy]')].map(e=>e.id).join()]`));
 }catch(e){console.log("E",e.stack)}
 await d.close();
})();
