const L=require("./tmlib.js");
module.exports=async function(script,label){
 const d=await L.setup(script);const out={};
 try{
  await d.newTab("http://127.0.0.1:47999/page");await L.sleep(2500);
  out.pb0=L.pb();
  await d.moveTo("#t");await L.sleep(500);
  await d.press(["\uE03D","c"]);await L.sleep(3000);
  out.toast=await d.exec(`const t=document.querySelector('#koppy-copy-toast');return t&&t.innerText`);
  out.pb1=L.pb();
  await d.exec(`window.__p=null;const ce=document.getElementById('ce');ce.focus();document.addEventListener('paste',e=>{const cd=e.clipboardData;window.__p={types:[...cd.types],files:[...cd.files].map(f=>f.type+':'+f.size),text:cd.getData('text/plain')}},{once:true,capture:true})`);
  await d.press(["\uE03D","v"]);await L.sleep(800);
  out.paste=await d.exec(`return window.__p`);
 }catch(e){out.err=e.message}
 await d.close();console.log(label,JSON.stringify(out,null,1));
}
if(require.main===module)module.exports(process.argv[2],process.argv[3]||"x");
