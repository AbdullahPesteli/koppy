const wd=require("./wd.js");const {serve}=require("./srv.js");const {execFileSync}=require("child_process");const fs=require("fs");
(async()=>{
 const srv=await serve(47999);
 const prof=fs.mkdtempSync(process.env.TMPDIR+"prof-");
 const d=await wd.start("/Applications/Firefox.app/Contents/MacOS/firefox",prof);
 try{
 await d.call("POST","/url",{url:"http://127.0.0.1:47999/"});
 console.log(await d.execAsync(`const done=arguments[arguments.length-1];(async()=>{try{const cv=document.createElement('canvas');cv.width=200;cv.height=100;cv.getContext('2d').fillRect(0,0,150,50);const blob=await new Promise(r=>cv.toBlob(r,'image/png'));await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]);const it=await navigator.clipboard.read();return 'wrote '+blob.size+' read '+(await it[0].getType('image/png')).size}catch(e){return 'ERR '+e}})().then(done)`));
 console.log(execFileSync(process.env.TMPDIR+"p/pb").toString());
 }catch(e){console.log("E",e.message)}
 await d.quit();srv.close();
})();
