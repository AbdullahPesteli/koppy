// minimal WebDriver client for geckodriver
const {spawn}=require("child_process");const http=require("http");
exports.start=async function(binary,profile,extraArgs=[]){
  const port=4400+Math.floor(Math.random()*400);
  const gd=spawn("/Users/pestly/.cache/selenium/geckodriver/mac-arm64/0.37.0/geckodriver",["--port",String(port),"--allow-system-access"],{env:{...process.env,MOZ_REMOTE_ALLOW_SYSTEM_ACCESS:"1"},stdio:["ignore","pipe","pipe"]});
  let log="";gd.stderr.on("data",d=>log+=d);gd.stdout.on("data",d=>log+=d);
  await new Promise(r=>setTimeout(r,1500));
  const call=async(method,path,body)=>{const r=await fetch(`http://127.0.0.1:${port}${path}`,{method,headers:{"content-type":"application/json"},body:body?JSON.stringify(body):undefined});const j=await r.json();if(j.value&&j.value.error)throw new Error(j.value.error+": "+j.value.message);return j.value};
  const s=await call("POST","/session",{capabilities:{alwaysMatch:{browserName:"firefox",pageLoadStrategy:"none","moz:firefoxOptions":{binary,args:["-headless","-no-remote",...(profile?["-profile",profile]:[]),...extraArgs],prefs:{"network.dns.localDomains":"shop.example.com"}}}}});
  const sid=s.sessionId;
  const api={sid,call:(m,p,b)=>call(m,`/session/${sid}${p}`,b),
   async exec(code,args=[]){return api.call("POST","/execute/sync",{script:code,args})},
   async execAsync(code,args=[]){return api.call("POST","/execute/async",{script:code,args})},
   async quit(){try{await call("DELETE",`/session/${sid}`)}catch{};gd.kill()},log:()=>log};
  return api;
};
