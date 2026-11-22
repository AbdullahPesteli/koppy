const L=require("./tmlib.js");
(async()=>{const d=await L.setup(__dirname+"/exp5.user.js");
try{await d.newTab("https://en.wikipedia.org/wiki/Cat");await L.sleep(12000);
await d.find("ask.html");
console.log(await d.exec("return [...document.querySelectorAll('input,button,a,select,option')].map(e=>e.tagName+'#'+e.id+':'+(e.value||e.innerText||'').slice(0,50)).join(' || ')"));
}catch(e){console.log("E",e.message)}await d.close()})();
