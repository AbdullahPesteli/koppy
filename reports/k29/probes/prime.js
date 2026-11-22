const L=require("./tmlib.js");
(async()=>{const d=await L.setup(process.argv[2]);
try{
 await d.newTab("https://en.wikipedia.org/wiki/Cat");
 for(let w=0;w<20;w++){await L.sleep(1000);}
 const pt=await d.exec(`const e=[...document.querySelectorAll('#mw-content-text img.mw-file-element')].filter(i=>i.getBoundingClientRect().width>60)[0];e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]`);
 await d.call("POST","/actions",{actions:[{type:"pointer",id:"m",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",duration:50,x:Math.round(pt[0])-5,y:Math.round(pt[1])-5},{type:"pointerMove",duration:100,x:Math.round(pt[0]),y:Math.round(pt[1])}]}]});
 await L.sleep(2500);
 for(let k=0;k<6;k++){
  const hs=await d.call("GET","/window/handles");const info=[];
  for(const h of hs){try{await d.call("POST","/window",{handle:h});info.push(h.slice(0,4)+" "+(await d.call("GET","/url")).slice(0,60))}catch(e){info.push("ERR")}}
  console.log(k,info.join(" | "));
  const h=await d.find("ask.html");
  if(h){console.log("clicking",await d.exec(`const b=[...document.querySelectorAll('button')].find(b=>b.id.startsWith('button_dW5kZWZpbmVkX3VuZGVmaW5lZFT8bSBhbGFu'));if(b)b.click();return !!b`));}
  await L.sleep(1500);
 }
 const hh=await d.call("GET","/window/handles");
 for(const h of hh){try{await d.call("POST","/window",{handle:h});if((await d.call("GET","/url")).includes("wikipedia")){console.log("toast",await d.exec("const t=document.querySelector('#koppy-copy-toast');return t&&t.innerText"));}}catch(e){}}
}catch(e){console.log("E",e.message)}await d.close()})();
