// ==UserScript==
// @name Exp4
// @namespace exp4
// @version 1
// @match https://en.wikipedia.org/*
// @grant GM_xmlhttpRequest
// @connect *
// @run-at document-idle
// ==/UserScript==
(function(){
 const log=(k,v)=>{let el=document.getElementById('__exp');if(!el){el=document.createElement('pre');el.id='__exp';document.documentElement.appendChild(el)}el.textContent+=k+'='+v+'\n'};
 const U='https://thumb.wikimedia.org/wikipedia/commons/5/53/Sheba1.JPG';
 const urls={manual301:[U,{redirect:'manual'}],follow:[U,{}],thumbmanual:['https://thumb.wikimedia.org/wikipedia/commons/thumb/5/53/Sheba1.JPG/250px-Sheba1.JPG',{redirect:'manual'}]};
 for(const [name,[url,extra]] of Object.entries(urls)){
  const t0=Date.now();
  GM_xmlhttpRequest({method:'GET',url,responseType:'blob',anonymous:true,timeout:20000,...extra,
   onprogress:p=>log(name,'progress '+p.loaded),
   onload:r=>log(name,'load '+r.status+' '+(Date.now()-t0)+'ms hdr='+String(r.responseHeaders).slice(0,200).replace(/\s+/g,' ')),
   onerror:e=>log(name,'error '+(Date.now()-t0)+'ms '+JSON.stringify(e).slice(0,200)),ontimeout:()=>log(name,'timeout'),onabort:()=>log(name,'abort')});
 }
})();
