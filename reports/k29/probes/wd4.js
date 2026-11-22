const wd=require("./wd.js");const {serve}=require("./srv.js");const fs=require("fs");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 const src=fs.readFileSync(process.argv[2]);
 const srv=await serve(47999,{"/Koppy.user.js":{type:"text/javascript",body:src}});
 const prof=fs.mkdtempSync(process.env.TMPDIR+"prof-");
 const d=await wd.start("/Applications/Firefox.app/Contents/MacOS/firefox",prof);
 try{
 await d.call("POST","/moz/addon/install",{path:process.env.TMPDIR+"tm/tm.xpi",temporary:true});
 await sleep(3000);
 const hs=await d.call("GET","/window/handles");console.log(hs.length);
 for(const h of hs){try{await d.call("POST","/window",{handle:h});if((await d.call("GET","/url"))==="about:blank")break}catch{}}
 await d.call("POST","/window/new",{type:"tab"}).then(x=>d.call("POST","/window",{handle:x.handle}));await d.call("POST","/url",{url:"http://127.0.0.1:47999/Koppy.user.js"});
 await sleep(9000);
 for(const h of await d.call("GET","/window/handles")){await d.call("POST","/window",{handle:h});try{console.log(h.slice(0,6),await d.call("GET","/url"),"|",await d.call("GET","/title"))}catch(e){console.log(h.slice(0,6),"ERR",e.message)}}
 }catch(e){console.log("E",e.message)}
 await d.quit();srv.close();
})();
