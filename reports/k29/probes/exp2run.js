const L=require("./tmlib.js");
(async()=>{
 const d=await L.setup(process.env.TMPDIR+"p/exp2.user.js");
 try{
  await d.newTab("https://en.wikipedia.org/wiki/Cat");await L.sleep(12000);
  for(const h of await d.call("GET","/window/handles")){try{await d.call("POST","/window",{handle:h});console.log(h.slice(0,5),(await d.call("GET","/url")).slice(0,100))}catch(e){console.log(h.slice(0,5),'ERR')}}
  await d.find("wikipedia.org");
  console.log(await d.exec(`return document.getElementById('__exp')&&document.getElementById('__exp').textContent`));
 }catch(e){console.log("E",e.stack)}
 await d.close();
})();
