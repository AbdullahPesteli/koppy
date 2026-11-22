const L=require("./tmlib.js");
(async()=>{
 const d=await L.setup(process.argv[2]);
 try{
  await d.newTab("https://en.wikipedia.org/wiki/Cat");await L.sleep(6000);
  await d.exec(`window.__errs=[];window.__tl=[];const t0=Date.now();new MutationObserver(()=>{const t=document.querySelector('#koppy-copy-toast');const v=t?t.innerText:'';if(!window.__tl.length||window.__tl[window.__tl.length-1][1]!==v)window.__tl.push([Date.now()-t0,v])}).observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true});window.addEventListener('error',e=>window.__errs.push(e.message));window.addEventListener('unhandledrejection',e=>window.__errs.push('rej '+e.reason));const e=[...document.querySelectorAll('#mw-content-text img.mw-file-element')].filter(i=>i.getBoundingClientRect().width>60)[+arguments[0]];e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();window.__pt=[r.left+r.width/2,r.top+r.height/2];window.__src=e.currentSrc`,[process.argv[3]||0]);
  const pt=await d.exec("return window.__pt");await L.sleep(400);
  await d.call("POST","/actions",{actions:[{type:"pointer",id:"m",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",duration:50,x:Math.round(pt[0])-5,y:Math.round(pt[1])-5},{type:"pointerMove",duration:100,x:Math.round(pt[0]),y:Math.round(pt[1])}]}]});
  await L.sleep(500);
  console.log("hasFocus",await d.exec("return [document.hasFocus(),document.activeElement.tagName]"));
  await d.press(["\uE03D","c"]);
  for(let i=0;i<30;i++){await L.sleep(1000);if(i%5==0)console.log(i,await d.exec(`const t=document.querySelector('#koppy-copy-toast');return t?t.innerText:''`))}
  console.log(JSON.stringify(await d.exec("return [window.__errs,window.__tl]")));
 }catch(e){console.log("E",e.stack)}
 await d.close();
})();
