// ==UserScript==
// @name Exp
// @namespace exp
// @version 1
// 
// @grant GM_setClipboard
// @grant unsafeWindow
// @grant GM_info
// @run-at document-idle
// ==/UserScript==
(function(){
 const log=(k,v)=>{let el=document.getElementById('__exp');if(!el){el=document.createElement('pre');el.id='__exp';document.documentElement.appendChild(el)}el.textContent+=k+'='+v+'\n'};
 async function mk(){const img=document.getElementById('t');const c=document.createElement('canvas');c.width=img.naturalWidth;c.height=img.naturalHeight;c.getContext('2d').drawImage(img,0,0);return new Promise(r=>c.toBlob(r,'image/png'))}
 let ready=null;mk().then(b=>ready=b);
 log('ctx',[typeof GM_setClipboard,typeof unsafeWindow,typeof navigator.clipboard,typeof ClipboardItem, GM_info&&GM_info.scriptHandler,GM_info&&GM_info.version].join());
 document.addEventListener('keydown',async e=>{
  if(!(e.metaKey&&e.key==='c'))return;
  const mode=document.documentElement.dataset.mode||'A';
  log('keydown',mode+' active='+navigator.userActivation.isActive+' hasBeenActive='+navigator.userActivation.hasBeenActive);
  e.preventDefault();
  try{
   if(mode==='A'){await navigator.clipboard.write([new ClipboardItem({'image/png':mk()})]);}
   if(/^[0-9]+$/.test(mode)){await navigator.clipboard.write([new ClipboardItem({'image/png':new Promise(r=>setTimeout(()=>r(ready),+mode))})]);}
   if(mode==='B'){await navigator.clipboard.write([new ClipboardItem({'image/png':ready})]);}
   if(mode==='C'){const b=ready;await new Promise((res,rej)=>{GM_setClipboard(b,'image/png',res)});}
   if(mode==='D'){const b=await ready.arrayBuffer();GM_setClipboard(b,{type:'image/png'});}
   if(mode==='E'){await unsafeWindow.navigator.clipboard.write([new unsafeWindow.ClipboardItem({'image/png':ready})]);}
   log('result',mode+' ok');
  }catch(err){log('result',mode+' ERR '+err)}
 },true);
})();
