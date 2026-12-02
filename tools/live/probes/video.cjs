// K40 live: real Tampermonkey in headless Firefox; hover the page's <video>, real Cmd+C, read the toast.
//   node tools/live/probes/video.cjs <dist> <youtube|vimeo|commons> [out.json]
const L = require("./tmlib.js");
const fs = require("fs");
const SITES = {
    youtube: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
    vimeo: "https://player.vimeo.com/video/76979871",
    commons: "https://commons.wikimedia.org/wiki/File:Big_Buck_Bunny_4K.webm",
};
(async () => {
    const [script, which, out] = process.argv.slice(2);
    const d = await L.setup(script);
    const res = { site: which, url: SITES[which], rows: [] };
    try {
        await d.newTab(SITES[which]);
        let info = null;
        for (let i = 0; i < 40; i++) {
            await L.sleep(1500);
            info = await d.exec(`const v=[...document.querySelectorAll('video')].filter(v=>{const r=v.getBoundingClientRect();return r.width>100&&r.height>60})[0];if(!v)return null;return {w:v.videoWidth,h:v.videoHeight,rs:v.readyState,t:v.currentTime,paused:v.paused,src:(v.currentSrc||'').slice(0,60)}`).catch(() => null);
            if (info && info.w > 0) break;
        }
        res.video = info;
        // try to start playback (muted) so a frame is decoded
        await d.exec(`const v=[...document.querySelectorAll('video')].filter(v=>{const r=v.getBoundingClientRect();return r.width>100})[0];if(v){v.muted=true;v.play&&v.play().catch(()=>{});v.scrollIntoView({block:'center'})}return 1`);
        await L.sleep(4000);
        for (let k = 0; k < 2; k++) {
            const pt = await d.exec(`const v=[...document.querySelectorAll('video')].filter(v=>{const r=v.getBoundingClientRect();return r.width>100})[0];if(!v)return null;const r=v.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,vw:v.videoWidth,vh:v.videoHeight,css:Math.round(r.width)+'x'+Math.round(r.height)}`);
            if (!pt) { res.rows.push({ err: "no-video" }); break; }
            await d.exec(`const ot=document.querySelector('#koppy-copy-toast');if(ot)ot.remove();return 1`);
            await d.call("POST", "/actions", { actions: [{ type: "pointer", id: "m", parameters: { pointerType: "mouse" }, actions: [{ type: "pointerMove", duration: 50, x: Math.round(pt.x) - 5, y: Math.round(pt.y) - 5 }, { type: "pointerMove", duration: 100, x: Math.round(pt.x), y: Math.round(pt.y) }] }] });
            await L.sleep(800);
            const hov = await d.exec(`return [...document.querySelectorAll('#koppy-copy-feedback,#koppy-copy-toast')].filter(e=>getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().width>0).length`);
            await d.press(["\uE03D", "c"]);
            let toast = "";
            for (let i = 0; i < 30; i++) { await L.sleep(500); toast = await d.exec(`const t=document.querySelector('#koppy-copy-toast');return t?t.innerText:''`); if (/Kopyalandı|kopyalanamadı|korunuyor|hata|Hata|tekrar bas/.test(toast)) break; }
            res.rows.push({ try: k + 1, video: pt, hoverIndicators: hov, toast });
            await L.sleep(1500);
        }
    } catch (e) { res.fatal = String(e && e.message || e).slice(0, 300); }
    await d.close();
    if (out) fs.writeFileSync(out, JSON.stringify(res, null, 2));
    console.log(JSON.stringify(res, null, 1));
    process.exit(0);
})();
