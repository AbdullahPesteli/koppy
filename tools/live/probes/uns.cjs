const L=require("./tmlib.js");
const JS=`const els=[...document.querySelectorAll('img')].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60});const el=els[0];const out={n:els.length,attrs:[...el.attributes].map(a=>a.name+'='+a.value.slice(0,1500)),pic:el.closest('picture')&&el.closest('picture').outerHTML.slice(0,1500)};return JSON.stringify(out,null,1)`;
(async()=>{const d=await L.setup(process.argv[2]);
try{await d.newTab("https://unsplash.com/s/photos/cat");await L.sleep(15000);console.log(await d.exec(JS));}catch(e){console.log("ERR",e.message)}await d.close()})();
