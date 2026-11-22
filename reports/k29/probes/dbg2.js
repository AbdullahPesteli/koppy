const L=require("./tmlib.js");
(async()=>{const d=await L.setup(process.argv[2]);
try{
 await d.newTab("https://en.wikipedia.org/wiki/Cat");await L.sleep(9000);
 await d.exec(`window.__t=[];new MutationObserver(()=>{const t=document.querySelector('#koppy-copy-toast');if(t)window.__t.push(Math.round(performance.now())+':'+t.innerText)}).observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true});
 const e=[...document.querySelectorAll('#mw-content-text img.mw-file-element')].filter(i=>i.getBoundingClientRect().width>60)[1];e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();window.__pt=[r.left+r.width/2,r.top+r.height/2];window.__t0=performance.now();return e.src`).then(console.log);
 const pt=await d.exec("return window.__pt");await L.sleep(400);
 await d.call("POST","/actions",{actions:[{type:"pointer",id:"m",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",duration:50,x:Math.round(pt[0])-5,y:Math.round(pt[1])-5},{type:"pointerMove",duration:100,x:Math.round(pt[0]),y:Math.round(pt[1])}]}]});
 console.log("hover done t=",await d.exec("return Math.round(performance.now())"));
 await L.sleep(+process.argv[3]||8000);
 console.log("press t=",await d.exec("return Math.round(performance.now())"));
 await d.press(["\uE03D","c"]);
 await L.sleep(45000);
 console.log(JSON.stringify(await d.exec("return window.__t")),await d.exec("return document.documentElement.getAttribute('data-kdbg')"));
}catch(e){console.log("ERR",e.message)}
await d.close()})();
