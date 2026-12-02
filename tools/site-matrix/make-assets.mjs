// K33: deterministic fixture images. Run once: node tools/site-matrix/make-assets.mjs
// Each PNG is a solid colour (derived from the name) with a block pattern so bytes are unique per asset.
// webp/avif/jpg variants are converted from the PNG with magick (colour identical within lossy tolerance).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "assets");
fs.mkdirSync(dir, { recursive: true });
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = buf => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
function colourOf(name) { const h = createHash("sha1").update(name).digest(); return [60 + (h[0] % 160), 60 + (h[1] % 160), 60 + (h[2] % 160)]; }
function png(name, w, h) {
    const [r, g, b] = colourOf(name);
    const raw = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) {
        const row = y * (w * 3 + 1); raw[row] = 0;
        for (let x = 0; x < w; x++) {
            // 2x2 px solid corner (colour probe), elsewhere darker/lighter 32px checker.
            const probe = x < 8 && y < 8;
            const d = probe ? 0 : (((x >> 5) + (y >> 5)) & 1 ? 24 : -24);
            const o = row + 1 + x * 3; raw[o] = r + d; raw[o + 1] = g + d; raw[o + 2] = b + d;
        }
    }
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
// name, w, h, extra extensions
const specs = [
    ["plain", 640, 426], ["ss", 96, 64], ["ss", 400, 266], ["ss", 1600, 1066], ["cm", 400, 266], ["cm", 1600, 1066],
    ["pic", 800, 533, ["jpg"]], ["pic", 1600, 1066, ["webp", "avif"]],
    ["lz", 1200, 800], ["lz2", 400, 266], ["lz2", 1600, 1066], ["lz3", 900, 600], ["lz4", 700, 466], ["lz4", 1400, 933],
    ["bg", 1000, 600], ["bg2", 200, 120], ["bg2", 1200, 720], ["bg3", 900, 540], ["bg4", 800, 480],
    ["cv", 800, 500], ["cvt", 640, 400], ["dp", 300, 200], ["bl", 1200, 800],
    ["lk", 120, 80], ["lk", 1600, 1066], ["lk2", 800, 533], ["hl", 1200, 800], ["nc", 900, 600], ["sh", 300, 200], ["sh", 1200, 800],
    ["th", 64, 64], ["th", 320, 320], ["th", 1600, 1600], ["th2", 64, 64], ["th2", 1600, 1600], ["th3", 64, 64], ["th3", 1600, 1600], ["th4", 64, 64], ["th4", 320, 320], ["th4", 1600, 1600], ["sc", 400, 266], ["sc", 1600, 1066],
    ["ph", 100, 100], ["ph", 425, 425], ["ph2", 100, 100], ["ph2", 425, 425], ["ph3", 100, 100], ["ph3", 425, 425], ["ph4", 100, 100], ["ph4", 425, 425],
];
const manifest = {};
for (const [name, w, h, extra] of specs) {
    const base = `${name}-${w}x${h}`;
    const buf = png(base, w, h);
    fs.writeFileSync(path.join(dir, base + ".png"), buf);
    const [r, g, b] = colourOf(base);
    manifest[base + ".png"] = { w, h, rgb: [r, g, b], sha256: createHash("sha256").update(buf).digest("hex"), bytes: buf.length };
    for (const ext of extra || []) {
        const out = path.join(dir, base + "." + ext);
        execFileSync("magick", [path.join(dir, base + ".png"), ...(ext === "jpg" ? ["-quality", "92"] : []), out]);
        manifest[base + "." + ext] = { w, h, rgb: [r, g, b], lossy: true, bytes: fs.statSync(out).size };
    }
}
fs.writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 1));
console.log(Object.keys(manifest).length, "assets,", Object.values(manifest).reduce((s, m) => s + m.bytes, 0), "bytes");
