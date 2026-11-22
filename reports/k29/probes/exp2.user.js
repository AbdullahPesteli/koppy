// ==UserScript==
// @name Exp2
// @namespace exp2
// @version 1
// @match https://en.wikipedia.org/*
// @grant GM_xmlhttpRequest
// @connect *
// @run-at document-idle
// ==/UserScript==
(function(){
 const log=(k,v)=>{let el=document.getElementById('__exp');if(!el){el=document.createElement('pre');el.id='__exp';document.documentElement.appendChild(el)}el.textContent+=k+'='+v+'\n'};
 const url=Array.from(document.images).find(i=>i.width>60).currentSrc;
 const variants={
  full:{responseType:'blob',anonymous:true,redirect:'manual',timeout:30000},
  noRedirect:{responseType:'blob',anonymous:true,timeout:30000},
  noAnon:{responseType:'blob',redirect:'manual',timeout:30000},
  plain:{responseType:'blob'},
  noProg:{responseType:'blob',anonymous:true,redirect:'manual'},
 };
 for(const [name,o] of Object.entries(variants)){
  const t0=Date.now();
  GM_xmlhttpRequest({method:'GET',url,...o,
   onprogress:p=>log(name,'progress '+p.loaded),
   onload:r=>log(name,'load '+r.status+' size='+(r.response&&r.response.size)+' type='+(r.response&&r.response.type)+' '+(Date.now()-t0)+'ms hdr='+String(r.responseHeaders).slice(0,60).replace(/\s+/g,' ')),
   onerror:e=>log(name,'error '+JSON.stringify(e).slice(0,100)),ontimeout:()=>log(name,'timeout'),onabort:()=>log(name,'abort')});
 }
})();
