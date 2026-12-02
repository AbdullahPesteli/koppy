const http=require("http");const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
exports.serve=(port,files={})=>new Promise(r=>{const s=http.createServer((q,res)=>{const u=q.url.split("?")[0];
 if(files[u]){res.writeHead(200,{"content-type":files[u].type});return res.end(files[u].body)}
 if(u==="/a.png"){res.writeHead(200,{"content-type":"image/png"});return res.end(png)}
 res.writeHead(200,{"content-type":"text/html"});res.end('<!doctype html><html><body><img id=t width=300 height=200><script>const c=document.createElement("canvas");c.width=300;c.height=200;const x=c.getContext("2d");x.fillStyle="#36c";x.fillRect(0,0,300,200);x.fillStyle="#fc0";x.fillRect(50,50,100,100);document.getElementById("t").src=c.toDataURL("image/png")</script><p id=p>hello text selectable</p><input id=i value="input text"><div id=ce contenteditable style="min-height:30px;border:1px solid">&nbsp;</div></body></html>')});
 s.listen(port,"127.0.0.1",()=>r(s))});
