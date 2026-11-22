const wd=require("./wd.js");const {serve}=require("./srv.js");const fs=require("fs");
(async()=>{
 const src=fs.readFileSync(process.argv[2]);
 const srv=await serve(47999,{"/Koppy.user.js":{type:"text/javascript",body:src}});
 const prof=fs.mkdtempSync(process.env.TMPDIR+"prof-");
 const d=await wd.start(process.argv[3]||"/Applications/Firefox.app/Contents/MacOS/firefox",prof);
 try{
 const r=await d.call("POST","/moz/addon/install",{path:process.env.TMPDIR+"tm/tm.xpi",temporary:true});
 console.log("installed",r);
 await new Promise(r=>setTimeout(r,4000));
 console.log("handles",await d.call("GET","/window/handles"));
 for(const h of await d.call("GET","/window/handles")){await d.call("POST","/window",{handle:h});console.log(h,await d.call("GET","/url"),await d.call("GET","/title"))}
 }catch(e){console.log("E",e.message)}
 await d.quit();srv.close();
})();
