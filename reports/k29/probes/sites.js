const L=require("./tmlib.js");
const SITES={
 wikipedia:{url:"https://en.wikipedia.org/wiki/Cat",sel:"#mw-content-text img.mw-file-element"},
 commons:{url:"https://commons.wikimedia.org/wiki/Category:Cats",sel:"img.mw-file-element, .gallery img, #mw-category-media img"},
 bing:{url:"https://www.bing.com/images/search?q=cat",sel:"img.mimg, .imgpt img, a.iusc img"},
 amazon:{url:"https://www.amazon.com/dp/B07FZ8S74R",sel:"#landingImage, #altImages img, #imgTagWrapperId img"},
};
module.exports=async function(script,which,n=3){
 const d=await L.setup(script);const rows=[];
 try{
  const site=SITES[which];
  await d.newTab(site.url);await L.sleep(6000);
  const errs0=await d.exec(`window.__errs=[];window.addEventListener('error',e=>window.__errs.push(e.message));return 1`);
  const cnt=await d.exec(`return [...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60}).length`,[site.sel]);
  rows.push({info:"candidates",cnt,title:await d.call("GET","/title")});
  for(let k=0;k<n;k++){
   const r={try:k+1};
   try{
    const ok=await d.exec(`const els=[...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60});const e=els[arguments[1]];if(!e)return false;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();window.__pt=[r.left+r.width/2,r.top+r.height/2];return true`,[site.sel,k]);
    if(!ok){r.err="no-element";rows.push(r);continue}
    const pt=await d.exec("return window.__pt");
    await L.sleep(400);
    await d.call("POST","/actions",{actions:[{type:"pointer",id:"m",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",duration:50,x:Math.round(pt[0])-5,y:Math.round(pt[1])-5},{type:"pointerMove",duration:100,x:Math.round(pt[0]),y:Math.round(pt[1])}]}]});
    await L.sleep(500);
    // add editable sink
    await d.exec(`let ce=document.getElementById('__sink');if(!ce){ce=document.createElement('div');ce.id='__sink';ce.contentEditable='true';ce.style.cssText='position:fixed;left:0;bottom:0;width:50px;height:20px;z-index:2147483647;opacity:.01';document.documentElement.appendChild(ce)}window.__p=null;window.__toast=null;`);
    await d.press(["\uE03D","c"]);
    let toast="";for(let i=0;i<20;i++){await L.sleep(500);toast=await d.exec(`const t=document.querySelector('#koppy-copy-toast');return t?t.innerText:''`);if(/Kopyalandı|kopyalandı|kopyalanamadı|hata|Hata/.test(toast))break}
    r.toast=toast;
    await d.exec(`const ce=document.getElementById('__sink');ce.focus();document.addEventListener('paste',e=>{const cd=e.clipboardData;e.preventDefault();window.__p={files:[...cd.files].map(f=>f.type+':'+f.size),text:cd.getData('text/plain').slice(0,40)}},{once:true,capture:true})`);
    await d.press(["\uE03D","v"]);await L.sleep(800);
    const p=await d.exec(`return window.__p`);
    const bytes=p&&p.files&&p.files[0]?+p.files[0].split(":")[1]:0;
    r.bytes=bytes;r.ok=bytes>0&&/opyaland/.test(toast);
    await d.exec(`window.__sinkcl=1;document.getElementById('__sink').blur();return 1`);
    await d.press(["\uE03D","a"]).catch(()=>{});
   }catch(e){r.err=e.message.slice(0,120)}
   rows.push(r);
  }
  rows.push({pageerrors:await d.exec(`return window.__errs`)});
 }catch(e){rows.push({fatal:e.message})}
 await d.close();
 return rows;
};
if(require.main===module)module.exports(process.argv[2],process.argv[3]).then(r=>console.log(JSON.stringify(r,null,1)));
