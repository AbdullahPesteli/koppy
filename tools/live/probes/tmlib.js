const wd=require("./wd.js");const {serve}=require("./srv.js");const fs=require("fs");const {execFileSync}=require("child_process");
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
exports.sleep=sleep;
exports.pb=()=>{const o=execFileSync(process.env.TMPDIR+"p/pb").toString().trim();const m=o.match(/^(\d+) (.*)$/);const items={};(m?m[2]:"").split(",").filter(Boolean).forEach(x=>{const i=x.lastIndexOf(":");items[x.slice(0,i)]=+x.slice(i+1)});return {count:+(m&&m[1]),items}};
exports.setup=async function(scriptPath,extraFiles={},bin){
 const src=fs.readFileSync(scriptPath);
 const srv=await serve(47999,{"/Koppy.user.js":{type:"text/javascript",body:src},...extraFiles});
 const prof=fs.mkdtempSync(process.env.TMPDIR+"prof-");
 const d=await wd.start(bin||"/Applications/Firefox.app/Contents/MacOS/firefox",prof);
 d.find=async(pred)=>{for(const h of await d.call("GET","/window/handles")){try{await d.call("POST","/window",{handle:h});const u=await d.call("GET","/url");if(u.includes(pred))return h}catch{}}};
 await d.call("POST","/moz/addon/install",{path:process.env.TMPDIR+"tm/tm.xpi",temporary:true});
 await sleep(3000);
 const hs=await d.call("GET","/window/handles");
 await d.call("POST","/window",{handle:hs[1]});
 await d.call("POST","/url",{url:"http://127.0.0.1:47999/Koppy.user.js"});
 await sleep(5000);
 await d.find("ask.html");
 await d.exec(`document.querySelector('input[id^=input_][id$=_bu]').click()`);
 await sleep(3000);
 d.close=async()=>{await d.quit();srv.close()};
 d.newTab=async(url)=>{const hh=await d.call("GET","/window/handles");await d.call("POST","/window",{handle:hh[0]});const x=await d.call("POST","/window/new",{type:"tab"});await d.call("POST","/window",{handle:x.handle});await d.call("POST","/url",{url});return x.handle};
 d.press=async(keys)=>{ // keys: array of keys e.g. ["\uE03D","c"] (Meta=\uE03D)
   const acts=[];keys.forEach(k=>acts.push({type:"keyDown",value:k}));[...keys].reverse().forEach(k=>acts.push({type:"keyUp",value:k}));
   await d.call("POST","/actions",{actions:[{type:"key",id:"k",actions:acts}]})};
 d.moveTo=async(sel)=>{const el=await d.call("POST","/element",{using:"css selector",value:sel});const id=Object.values(el)[0];await d.call("POST","/actions",{actions:[{type:"pointer",id:"m",parameters:{pointerType:"mouse"},actions:[{type:"pointerMove",duration:100,x:0,y:0,origin:{"element-6066-11e4-a52e-4f735466cecf":id}},{type:"pointerMove",duration:100,x:3,y:3,origin:{"element-6066-11e4-a52e-4f735466cecf":id}}]}]})};
 return d;
};
