const L=require("./tmlib.js");
const SITES={
 wikipedia:{url:"https://en.wikipedia.org/wiki/Cat",sel:"#mw-content-text img.mw-file-element"},
 commons:{url:"https://commons.wikimedia.org/wiki/Category:Cats",sel:"img.mw-file-element, .gallery img, #mw-category-media img"},
 bing:{url:"https://www.bing.com/images/search?q=cat",sel:"img.mimg, .imgpt img, a.iusc img"},
 google:{url:"https://www.google.com/search?tbm=isch&q=cat",sel:"img"},
 unsplash:{url:"https://unsplash.com/s/photos/cat",sel:"img"},
 behance:{url:"https://www.behance.net/search/projects?search=cat",sel:"img"},
 artstation:{url:"https://www.artstation.com/search?sort_by=relevance&query=cat",sel:"img"},
 youtube:{url:"https://www.youtube.com/watch?v=jfKfPfyJRdk",sel:"#thumbnail img, ytd-video-owner-renderer img, yt-img-shadow img"},
 amazon:{url:"https://www.amazon.com/dp/B07FZ8S74R",sel:"#landingImage, #altImages img, #imgTagWrapperId img, #main-image-container img, img[data-a-image-name], #imageBlock img, #leftCol img"},
};
async function expectedCandidate(el){
 const urls=[];const add=u=>{if(u&&!/^data:image\/(?:svg\+xml)/i.test(u)&&!urls.includes(u))urls.push(u)};
 const parse=s=>{if(!s)return;for(const part of s.split(',')){const u=part.trim().split(/\s+/)[0];add(u)}};
 const sources=[...(el.parentElement?.querySelectorAll('source[srcset]')||[])];
 parse(el.getAttribute('srcset'));for(const s of sources)parse(s.getAttribute('srcset'));
 for(const a of [el,...(el.closest('picture')?[el.closest('picture')]:[])])for(const k of ['data-src','data-original','data-lazy-src','data-url','href','src'])add(a.getAttribute?.(k));
 const bg=getComputedStyle(el).backgroundImage.match(/url\([\"']?(.*?)[\"']?\)/);if(bg)add(bg[1]);
 if(urls.some(u=>/^data:image\//i.test(u))) urls.unshift(urls.splice(urls.findIndex(u=>/^data:image\//i.test(u)),1)[0]);
 if(urls.some(u=>u.startsWith('blob:'))) urls.unshift(urls.splice(urls.findIndex(u=>u.startsWith('blob:')),1)[0]);
 const measured=await Promise.all(urls.map(url=>new Promise(resolve=>{const im=new Image();im.onload=()=>resolve({url,width:im.naturalWidth,height:im.naturalHeight});im.onerror=()=>resolve(null);im.src=url;setTimeout(()=>resolve(null),8000)})));
 return measured.filter(x=>x&&x.width&&x.height).sort((a,b)=>b.width*b.height-a.width*a.height)[0]||null;
}
module.exports=async function(script,which,n=3){
 const d=await L.setup(script);const rows=[];
 try{
  const site=SITES[which];
  await d.newTab(site.url);for(let w=0;w<30;w++){await L.sleep(1500);const c=await d.exec(`return [...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60}).length`,[site.sel]).catch(()=>0);if(c>=4)break}await L.sleep(1500);
  const errs0=await d.exec(`window.__errs=[];window.addEventListener('error',e=>window.__errs.push(e.message));return 1`);
  const cnt=await d.exec(`return [...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60}).length`,[site.sel]);

  // TM asks once per script/domain for cross-origin permission (prompt tab). Grant "all domains, always" like a real user's first use.
  {const e0=await d.exec(`const els=[...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60});const e=els[els.length-1];if(!e)return null;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]`,[site.sel]);
  if(e0){await d.call("POST","/actions",{actions:[{type:"pointer",id:"m",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",duration:50,x:Math.round(e0[0])-5,y:Math.round(e0[1])-5},{type:"pointerMove",duration:100,x:Math.round(e0[0]),y:Math.round(e0[1])}]}]});await L.sleep(1500);await d.press(["\uE03D","c"]);await L.sleep(4000);
  const me=await d.call("GET","/window");
  for(let k=0;k<3;k++){const h=await d.find("ask.html");if(!h)break;await d.exec(`const b=[...document.querySelectorAll('button')].find(b=>/Tüm alan adlarına her zaman izin ver/.test(b.innerText));if(b)setTimeout(()=>b.click(),50);return !!b`);await L.sleep(2500)}
  await d.call("POST","/window",{handle:me});await L.sleep(8000)}}
    await d.newTab(site.url);await L.sleep(9000);
  rows.push({info:"candidates",cnt,title:await d.call("GET","/title")});
  for(let k=0;k<n;k++){
   const r={try:k+1};
   try{
    const chosen=await d.execAsync(`const done=arguments[arguments.length-1];const els=[...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60});const el=els[arguments[1]];if(!el){done(null);return}const urls=[];const add=u=>{if(u&&!urls.includes(u))urls.push(u)};const parse=s=>{if(s)for(const p of s.split(','))add(p.trim().split(/\\s+/)[0])};parse(el.getAttribute('srcset'));for(const s of el.parentElement?.querySelectorAll('source[srcset]')||[])parse(s.getAttribute('srcset'));for(const n of [el,el.closest('picture')].filter(Boolean))for(const k of ['data-src','data-original','data-lazy-src','data-url','href','src'])add(n.getAttribute(k));const m=getComputedStyle(el).backgroundImage.match(/url\\([\"']?(.*?)[\"']?\\)/);if(m)add(m[1]);Promise.all(urls.map(url=>new Promise(resolve=>{const im=new Image();im.onload=()=>resolve({url,width:im.naturalWidth,height:im.naturalHeight});im.onerror=()=>resolve(null);im.src=url;setTimeout(()=>resolve(null),6000)}))).then(a=>done(a.filter(Boolean).sort((x,y)=>y.width*y.height-x.width*x.height)[0]||null))`,[site.sel,k]);r.expected=chosen;
    const ok=await d.exec(`const els=[...document.querySelectorAll(arguments[0])].filter(i=>{const r=i.getBoundingClientRect();return r.width>60&&r.height>60});const e=els[arguments[1]];if(!e)return false;e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();window.__pt=[r.left+r.width/2,r.top+r.height/2];return true`,[site.sel,k]);
    if(!ok){r.err="no-element";rows.push(r);continue}
    const pt=await d.exec("return window.__pt");
    await L.sleep(400);
    await d.call("POST","/actions",{actions:[{type:"pointer",id:"m",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",duration:50,x:Math.round(pt[0])-5,y:Math.round(pt[1])-5},{type:"pointerMove",duration:100,x:Math.round(pt[0]),y:Math.round(pt[1])}]}]});
    await L.sleep(500);
    // add editable sink
    await d.exec(`let ce=document.getElementById('__sink');if(!ce){ce=document.createElement('div');ce.id='__sink';ce.contentEditable='true';ce.style.cssText='position:fixed;left:0;bottom:0;width:50px;height:20px;z-index:2147483647;opacity:.01';document.documentElement.appendChild(ce)}window.__p=null;window.__toast=null;const ot=document.querySelector('#koppy-copy-toast');if(ot)ot.remove();`);
    await d.press(["\uE03D","c"]);
    let toast="";let retried=0;for(let i=0;i<90;i++){await L.sleep(500);toast=await d.exec(`const t=document.querySelector('#koppy-copy-toast');return t?t.innerText:''`);if(/tekrar bas/.test(toast)&&!retried){retried=1;r.retry=1;await d.press(["\uE03D","c"]);continue}if(/Kopyalandı|kopyalandı|kopyalanamadı|hata|Hata/.test(toast))break}
    r.toast=toast;
    r.got=toast.split('Kopyalandı: ')[1]?.split('×').map(Number)||[];
    r.ok=!!(r.expected&&r.got.length===2&&r.expected.width===r.got[0]&&r.expected.height===r.got[1]&&!/hata|izin|permission|error/i.test(toast));
    r.bytes=null;
   }catch(e){r.err=e.message.slice(0,120)}
   rows.push(r);
  }
  rows.push({pageerrors:await d.exec(`return window.__errs`)});
 }catch(e){rows.push({fatal:e.message})}
 await d.close();
 return rows;
};
if(require.main===module)module.exports(process.argv[2],process.argv[3],+(process.argv[4]||1)).then(r=>console.log(JSON.stringify(r,null,1)));
