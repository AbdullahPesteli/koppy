const L=require("./tmlib.js");
const JS=`const el=document.querySelector('#landingImage');el.scrollIntoView({block:'center'});const r=el.getBoundingClientRect();const cx=r.left+r.width/2,cy=r.top+r.height/2;
const fp=document.elementsFromPoint(cx,cy).slice(0,6).map(e=>e.tagName+'#'+e.id+'.'+String(e.className).slice(0,30)+' '+Math.round(e.getBoundingClientRect().width)+'x'+Math.round(e.getBoundingClientRect().height)+(e.tagName==='IMG'?' nw='+e.naturalWidth+' '+(e.currentSrc||'').slice(-40):''));
const attrs=[...el.attributes].map(a=>a.name+'='+a.value.slice(0,120));
const anc=[];let p=el.parentElement;for(let k=0;k<5&&p;k++,p=p.parentElement)anc.push(p.tagName+'#'+p.id+' imgs='+p.querySelectorAll('img').length+' '+[...p.attributes].map(a=>a.name+'='+a.value.slice(0,40)).join(';'));
const imgsAll=[...document.querySelectorAll('#main-image-container img,#altImages img,#imageBlock img')].map(i=>{const r=i.getBoundingClientRect();return i.id+' '+Math.round(r.width)+'x'+Math.round(r.height)+' nw='+i.naturalWidth+' '+(i.currentSrc||'').slice(-45)});
return JSON.stringify({fp,attrs,anc,imgsAll},null,1)`;
(async()=>{const d=await L.setup(process.argv[2]);
try{await d.newTab("https://www.amazon.com/");await L.sleep(8000);await d.exec("const b=[...document.querySelectorAll('button,input,a')].find(x=>/Continue shopping/i.test(x.innerText||x.value||''));if(b)b.click();return !!b");await L.sleep(6000);await d.call('POST','/url',{url:'https://www.amazon.com/dp/B07FZ8S74R'});await L.sleep(15000);console.log(await d.exec(JS));}catch(e){console.log("ERR",e.message)}await d.close()})();
