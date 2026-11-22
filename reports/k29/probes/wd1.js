const wd=require("./wd.js");const {execFileSync}=require("child_process");
(async()=>{
 const fs=require("fs");const prof=fs.mkdtempSync(process.env.TMPDIR+"prof-");
 const d=await wd.start("/Applications/Firefox.app/Contents/MacOS/firefox",prof);
 try{
 await d.call("POST","/url",{url:"data:text/html,<body><div id=b contenteditable>x</div>"});
 console.log(await d.execAsync(`const done=arguments[arguments.length-1];(async()=>{try{const cv=document.createElement('canvas');cv.width=200;cv.height=100;cv.getContext('2d').fillRect(0,0,150,50);const blob=await new Promise(r=>cv.toBlob(r,'image/png'));return await navigator.clipboard.write([new ClipboardItem({'image/png':blob})]),'wrote '+blob.size}catch(e){return 'ERR '+e}})().then(done)`));
 console.log(execFileSync(process.env.TMPDIR+"p/pb").toString());
 }catch(e){console.log("E",e.message)}
 await d.quit();
})();
