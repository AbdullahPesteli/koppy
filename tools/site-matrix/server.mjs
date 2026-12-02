// K33 site-matrix server. One command: `node tools/site-matrix/server.mjs [port]`.
// Virtual hosts are path-prefixed so one local port can stand in for five https origins:
//   /m.matrix.test/p/NN   fixture pages (14 patterns)         (page origin)
//   /img.matrix.test/...  assets, ACAO:*                       (CDN with CORS)
//   /nocors.matrix.test/  assets, NO CORS header               (CORS-less CDN)
//   /hot.matrix.test/     assets, 403 when Referer is a foreign origin, ACAO:* (hotlink protection)
// run.mjs maps https://<host>/<path> -> http://127.0.0.1:<port>/<host>/<path> with page.route and forwards Referer/Origin.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const here = path.dirname(fileURLToPath(import.meta.url));
export const assetDir = path.join(here, "assets");
export const manifest = JSON.parse(fs.readFileSync(path.join(assetDir, "manifest.json"), "utf8"));
const IMG = "https://img.matrix.test/", NOC = "https://nocors.matrix.test/", HOT = "https://hot.matrix.test/", M = "https://m.matrix.test/";
const MIME = { png: "image/png", jpg: "image/jpeg", webp: "image/webp", avif: "image/avif" };

const page = (title, body, head = "") => `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{margin:0;padding:24px;font:14px sans-serif;background:#f4f4f4}.row{margin:0 0 28px}</style>${head}</head><body>${body}</body></html>`;
const PLACEHOLDER = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

// expect: asset file name (manifest key) the clipboard must contain. error: a visible Koppy error is the correct outcome.
export const PATTERNS = {
    "01": { name: "düz <img src>", targets: [{ id: "t1", expect: "plain-640x426.png" }],
        html: () => page("01", `<img id="t1" src="${M}a/plain-640x426.png" width="320" height="213">`) },
    "02": { name: "yalnız srcset (1600w, DOM 96px)", targets: [{ id: "t1", expect: "ss-1600x1066.png" }, { id: "t2", expect: "sc-1600x1066.png" }],
        html: () => page("02", `<img id="t1" srcset="${IMG}ss-96x64.png 96w, ${IMG}ss-400x266.png 400w, ${IMG}ss-1600x1066.png 1600w" sizes="96px" width="96" height="64"><br><br>
<img id="t2" srcset="${IMG}sc-400x266.png?tr=w_400,h_266,c_fill 400w, ${IMG}sc-1600x1066.png?tr=w_1600,h_1066,c_fill 1600w" sizes="96px" width="96" height="64">`) },
    "03": { name: "<picture> avif/webp + fallback", targets: [{ id: "t1", expect: "pic-1600x1066.webp", alt: ["pic-1600x1066.avif", "pic-1600x1066.png"] }, { id: "t2", expect: "pic-1600x1066.webp", alt: ["pic-1600x1066.avif", "pic-1600x1066.png"] }],
        html: () => page("03", `<picture><source type="image/avif" srcset="${IMG}pic-1600x1066.avif 1600w" sizes="200px"><source type="image/webp" srcset="${IMG}pic-1600x1066.webp 1600w" sizes="200px"><img id="t1" src="${IMG}pic-800x533.jpg" width="200" height="133"></picture><br><br>
<picture><source data-srcset="${IMG}pic-1600x1066.webp 1600w" type="image/webp"><img id="t2" class="lazyload" src="${PLACEHOLDER}" data-src="${IMG}pic-800x533.jpg" width="200" height="133"></picture>`) },
    "04": { name: "lazy: data-src / loading=lazy / IntersectionObserver", targets: [
        { id: "t1", expect: "lz-1200x800.png" }, { id: "t2", expect: "lz2-1600x1066.png" }, { id: "t3", expect: "lz3-900x600.png" }, { id: "t4", expect: "lz4-1400x933.png" }],
        html: () => page("04", `<div class="row"><img id="t1" src="${PLACEHOLDER}" data-src="${IMG}lz-1200x800.png" width="240" height="160" style="background:#ddd"></div>
<div class="row"><img id="t2" loading="lazy" src="${IMG}lz2-1600x1066.png" width="240" height="160" style="background:#ddd"></div>
<div class="row"><img id="t3" width="240" height="160" style="background:#ddd" data-lazy="${IMG}lz3-900x600.png"></div>
<div class="row"><img id="t4" class="lazyload" src="${PLACEHOLDER}" data-src="${IMG}lz4-700x466.png" data-srcset="${IMG}lz4-700x466.png 700w, ${IMG}lz4-1400x933.png 1400w" width="240" height="160" style="background:#ddd"></div>
<script>new IntersectionObserver((es,o)=>es.forEach(e=>{if(e.isIntersecting){e.target.src=e.target.dataset.lazy;e.target.removeAttribute("data-lazy");o.unobserve(e.target)}})).observe(document.getElementById("t3"))</script>`) },
    "05": { name: "CSS background-image (inline + class)", targets: [{ id: "t1", expect: "bg-1000x600.png" }, { id: "t2", expect: "bg3-900x540.png" }, { id: "t3", expect: "bg2-1200x720.png" }, { id: "t4", expect: "bg4-800x480.png" }],
        html: () => page("05", `<div id="t1" style="width:200px;height:120px;background:url('${IMG}bg-1000x600.png') center/cover"></div><br>
<div id="t2" class="bgc"><span id="t2c" style="color:#fff">caption</span></div><br>
<div id="t3" style="width:200px;height:120px;background-size:cover;background-image:-webkit-image-set(url('${IMG}bg2-200x120.png') 1x, url('${IMG}bg2-1200x720.png') 6x)"></div><br>
<div style="position:relative;width:200px;height:120px"><div style="width:200px;height:120px;background:url('${IMG}bg4-800x480.png') center/cover"></div><a id="t4" href="/x" style="position:absolute;inset:0;display:block"></a></div>`, `<style>.bgc{width:200px;height:120px;background-image:url("${IMG}bg3-900x540.png");background-size:cover}</style>`) },
    "06": { name: "canvas (temiz + taint)", targets: [{ id: "t1", expect: "cv-800x500.png" }, { id: "t2", error: true }],
        html: () => page("06", `<canvas id="t1" width="800" height="500" style="width:240px;height:150px"></canvas><br><br><canvas id="t2" width="640" height="400" style="width:240px;height:150px"></canvas>
<script>
function draw(id,src,cors){const i=new Image();if(cors)i.crossOrigin="anonymous";i.onload=()=>document.getElementById(id).getContext("2d").drawImage(i,0,0);i.src=src}
draw("t1","${IMG}cv-800x500.png",true);draw("t2","${NOC}cvt-640x400.png",false);</script>`) },
    "07": { name: "inline SVG", targets: [{ id: "t1", expectSize: [400, 250], expectRgb: [200, 40, 40] }],
        html: () => page("07", `<svg id="t1" xmlns="http://www.w3.org/2000/svg" width="200" height="125" viewBox="0 0 400 250"><rect width="400" height="250" fill="rgb(200,40,40)"/><circle cx="200" cy="125" r="60" fill="#fff"/></svg>`) },
    "08": { name: "data: URI görsel", targets: [{ id: "t1", expect: "dp-300x200.png", data: true }, { id: "t2", expectSize: [320, 200], expectRgb: [30, 120, 200] }],
        html: () => `DATA` },
    "09": { name: "blob: URL görsel", targets: [{ id: "t1", expect: "bl-1200x800.png" }],
        html: () => page("09", `<img id="t1" width="240" height="160"><script>fetch("${IMG}bl-1200x800.png").then(r=>r.blob()).then(b=>{document.getElementById("t1").src=URL.createObjectURL(b)})</script>`) },
    "10": { name: "link'li küçük thumbnail → href büyük görsel", targets: [{ id: "t1", expect: "lk-1600x1066.png" }, { id: "t2", expect: "lk2-800x533.png" }],
        html: () => page("10", `<a href="${IMG}lk-1600x1066.png"><img id="t1" src="${IMG}lk-120x80.png" width="120" height="80"></a><br><br>
<a href="${M}p/01"><img id="t2" src="${IMG}lk2-800x533.png" width="160" height="107"></a>`) },
    "11": { name: "hotlink koruması (Referer, fetch 403)", targets: [{ id: "t1", expect: "hl-1200x800.png" }],
        html: () => page("11", `<img id="t1" src="${HOT}hl-1200x800.png" width="240" height="160">`) },
    "12": { name: "CORS başlığı olmayan host (GM yedeği)", targets: [{ id: "t1", expect: "nc-900x600.png" }],
        html: () => page("12", `<img id="t1" src="${NOC}nc-900x600.png" width="240" height="160">`) },
    "13": { name: "shadow DOM içinde görsel", targets: [{ id: "t1", expect: "sh-1200x800.png" }],
        html: () => page("13", `<div id="host"></div><script>const r=document.getElementById("host").attachShadow({mode:"open"});r.innerHTML='<img id="t1" srcset="${IMG}sh-300x200.png 300w, ${IMG}sh-1200x800.png 1200w" sizes="150px" width="150" height="100">'</script>`) },
    "14": { name: "64px thumbnail (srcset w / x-descriptor)", targets: [{ id: "t1", expect: "th2-1600x1600.png" }, { id: "t2", expect: "th-1600x1600.png" }, { id: "t3", expect: "th3-1600x1600.png" }, { id: "t4", expect: "th4-1600x1600.png" }],
        html: () => page("14", `<img id="t1" srcset="${IMG}th2-64x64.png 64w, ${IMG}th2-1600x1600.png 1600w" sizes="64px" src="${IMG}th2-64x64.png" width="64" height="64"><br>
<img id="t2" src="${IMG}th-64x64.png" srcset="${IMG}th-64x64.png 1x, ${IMG}th-320x320.png 2x, ${IMG}th-1600x1600.png 4x" width="64" height="64"><br><br>
<div style="position:relative;width:64px;height:64px"><img src="${IMG}th3-64x64.png" srcset="${IMG}th3-64x64.png 64w, ${IMG}th3-1600x1600.png 1600w" sizes="64px" width="64" height="64"><button id="t3" style="position:absolute;inset:0;opacity:0;border:0"></button></div><br>
<img id="t4" src="${IMG}th4-64x64.png" data-src="${IMG}th4-320x320.png" srcset="${IMG}th4-64x64.png 64w, ${IMG}th4-1600x1600.png 1600w" sizes="64px" width="64" height="64">`) },
    "15": { name: "100px yer tutucu + atada 425px gerçek görsel", targets: [{ id: "t1", expect: "ph-425x425.png" }, { id: "t2", expect: "ph2-425x425.png" }, { id: "t3", expect: "ph3-425x425.png" }, { id: "t4", expect: "ph4-425x425.png" }],
        html: () => page("15", `<div id="main-wrap"><div id="alt"><img id="t1" src="${IMG}ph-100x100.png" width="100" height="100"></div><div id="stage" style="display:none"><img src="${IMG}ph-425x425.png" width="425" height="425"></div></div><br>
<div data-old-hires="${IMG}ph2-425x425.png" style="width:100px"><img id="t2" src="${IMG}ph2-100x100.png" width="100" height="100"></div><br>
<a href="${IMG}ph3-425x425.png"><img id="t3" src="${IMG}ph3-100x100.png" width="100" height="100"></a><br>
<div style="position:relative;width:240px;height:240px"><img src="${IMG}ph4-425x425.png" width="240" height="240"><div id="t4" style="position:absolute;inset:0;background:url(${IMG}ph4-100x100.png) repeat"></div></div>`) },
};
PATTERNS["08"].html = () => {
    const b64 = fs.readFileSync(path.join(assetDir, "dp-300x200.png")).toString("base64");
    return page("08", `<img id="t1" width="300" height="200" src="data:image/png;base64,${b64}"><br><br>
<img id="t2" width="160" height="100" src="data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="rgb(30,120,200)"/></svg>')}">`);
};

export function handle(host, pathname, headers) {
    const referer = headers.referer || "";
    if (host === "m.matrix.test") {
        const m = pathname.match(/^\/p\/(\d\d)$/);
        if (m && PATTERNS[m[1]]) return { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, body: Buffer.from(PATTERNS[m[1]].html()) };
        const a = pathname.match(/^\/a\/([\w.-]+)$/);
        if (a) return asset(a[1], {});
        if (pathname === "/") return { status: 200, headers: { "content-type": "text/html" }, body: Buffer.from(page("matrix", Object.entries(PATTERNS).map(([k, p]) => `<a href="/p/${k}">${k} ${p.name}</a><br>`).join(""))) };
        return { status: 404, headers: {}, body: Buffer.from("nope") };
    }
    const a = pathname.match(/^\/([\w.-]+)$/);
    if (!a) return { status: 404, headers: {}, body: Buffer.from("nope") };
    if (host === "img.matrix.test") return asset(a[1], { "access-control-allow-origin": "*" });
    if (host === "nocors.matrix.test") return asset(a[1], {});
    if (host === "hot.matrix.test") {
        // Strict hotlink guard: any foreign Referer, or a CORS-fetch Origin, is refused. Only a request with no Referer/Origin (GM) passes.
        const foreign = (referer && !/^https:\/\/hot\.matrix\.test\//.test(referer)) || Boolean(headers.origin);
        if (foreign) return { status: 403, headers: { "access-control-allow-origin": "*", "content-type": "text/plain" }, body: Buffer.from("hotlink forbidden") };
        return asset(a[1], { "access-control-allow-origin": "*" });
    }
    return { status: 404, headers: {}, body: Buffer.from("unknown host") };
}
function asset(name, extra) {
    const file = path.join(assetDir, name);
    if (!name.includes("..") && fs.existsSync(file) && name !== "manifest.json") {
        return { status: 200, headers: Object.assign({ "content-type": MIME[name.split(".").pop()] || "application/octet-stream", "cache-control": "no-store" }, extra), body: fs.readFileSync(file) };
    }
    return { status: 404, headers: extra, body: Buffer.from("missing") };
}

export function startServer(port = 0) {
    return new Promise(resolve => {
        const server = http.createServer((req, res) => {
            const url = new URL(req.url, "http://x");
            const [, host, ...rest] = url.pathname.split("/");
            const out = handle(host, "/" + rest.join("/"), req.headers);
            res.writeHead(out.status, out.headers); res.end(out.body);
        });
        server.listen(port, "127.0.0.1", () => resolve({ server, port: server.address().port }));
    });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const { port } = await startServer(Number(process.argv[2] || 47733));
    console.log(`site-matrix server http://127.0.0.1:${port}/m.matrix.test/  (pages /m.matrix.test/p/01..14; run.mjs maps https://*.matrix.test onto it)`);
}
