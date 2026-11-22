const wd=require("./wd.js");const {serve}=require("./srv.js");const fs=require("fs");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const src=fs.readFileSync(process.argv[2]);
 const srv=await serve(47999,{"/Koppy.user.js":{type:"text/javascript",body:src}});
 const prof=fs.mkdtempSync(process.env.TMPDIR+"prof-");
 const d=await wd.start("/Applications/Firefox.app/Contents/MacOS/firefox",prof);
 const dump=async()=>{for(const h of await d.call("GET","/window/handles")){try{await d.call("POST","/window",{handle:h});console.log(h.slice(0,6),await d.call("GET","/url"),"|",await d.call("GET","/title"))}catch(e){console.log(h.slice(0,6),"ERR",e.message.slice(0,60))}}};
 try{
 await d.call("POST","/moz/addon/install",{path:process.env.TMPDIR+"tm/tm.xpi",temporary:true});
 await sleep(3000);await dump();
 // navigate: open new tab via window.open from tm home page
 const hs=await d.call("GET","/window/handles");
 await d.call("POST","/window",{handle:hs[1]});
 await d.call("POST","/url",{url:"http://127.0.0.1:47999/Koppy.user.js"});
 await sleep(6000);
 await d.call("POST","/moz/context",{context:"chrome"});
 console.log(JSON.stringify(await d.exec(`return Services.wm.getEnumerator(null) && (()=>{const o=[];const e=Services.wm.getEnumerator(null);while(e.hasMoreElements()){const w=e.getNext();o.push([w.location.href,w.gBrowser?[...w.gBrowser.tabs].map(t=>t.linkedBrowser.currentURI.spec):null])}return o})()`)));
 }catch(e){console.log("E",e.message)}
 await d.quit();srv.close();
})();
