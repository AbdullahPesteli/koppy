const L=require("./tmlib.js");
(async()=>{
 const d=await L.setup(process.env.TMPDIR+"p/exp.user.js");
 try{
  await d.newTab("http://127.0.0.1:47999/page");await L.sleep(3000);
  for(const mode of (process.argv[2]||"ABCDE").split(",")){
   await d.exec(`document.documentElement.dataset.mode=arguments[0];document.getElementById('__exp')&&(document.getElementById('__exp').textContent+='--- ');`,[mode]);
   await d.exec(`document.getElementById('ce').focus()`);
   await d.press(["\uE03D","c"]);await L.sleep(+process.argv[3]||1500);
   await d.exec(`window.__p=null;const ce=document.getElementById('ce');ce.focus();document.addEventListener('paste',e=>{const cd=e.clipboardData;window.__p={files:[...cd.files].map(f=>f.type+':'+f.size),types:[...cd.types],text:cd.getData('text/plain').slice(0,30)}},{once:true,capture:true})`);await d.press(["\uE03D","v"]);await L.sleep(600);const pb={items:{paste:JSON.stringify(await d.exec('return window.__p'))}};
   const log=await d.exec(`return document.getElementById('__exp').textContent.split('\\n').slice(-3).join(' | ')`);
   console.log(mode,JSON.stringify(Object.keys(pb.items).filter(k=>true).map(k=>k+":"+pb.items[k])),log);
  }
  console.log(await d.exec(`return document.getElementById('__exp').textContent`));
 }catch(e){console.log("E",e.stack)}
 await d.close();
})();
