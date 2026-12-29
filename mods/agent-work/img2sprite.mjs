// node img2sprite.mjs <image.png> : prints a 16×16 bot-logo sprite (256 chars, pixel.js palette).
// Crops to the non-transparent part, squares it, averages each cell, picks the nearest palette color.
// ponytail: 8-bit non-interlaced PNG only (what editors and screenshots save); add JPEG/GIF if wanted.
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import { PALETTE, SIZE } from "./pixel.js";

export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error("not a PNG file");
  let w, h, depth, type, interlace, plte, trns;
  const idat = [];
  for (let o = 8; o + 8 <= buf.length; ) {
    const len = buf.readUInt32BE(o), kind = buf.toString("latin1", o + 4, o + 8), data = buf.subarray(o + 8, o + 8 + len);
    if (kind === "IHDR") { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; type = data[9]; interlace = data[12]; }
    else if (kind === "PLTE") plte = data;
    else if (kind === "tRNS") trns = data;
    else if (kind === "IDAT") idat.push(data);
    o += 12 + len;
  }
  const ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type];
  if (depth !== 8 || interlace || !ch) throw new Error("only 8-bit, non-interlaced PNGs");
  const raw = inflateSync(Buffer.concat(idat)), stride = w * ch, px = new Uint8Array(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[y * stride + x - ch] : 0, b = y ? px[(y - 1) * stride + x] : 0, c = x >= ch && y ? px[(y - 1) * stride + x - ch] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      px[y * stride + x] = raw[line + x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f];
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const s = px.subarray(i * ch, i * ch + ch);
    rgba.set(type === 0 ? [s[0], s[0], s[0], 255] : type === 4 ? [s[0], s[0], s[0], s[1]] : type === 2 ? [s[0], s[1], s[2], 255]
      : type === 6 ? s : [plte[s[0] * 3], plte[s[0] * 3 + 1], plte[s[0] * 3 + 2], trns?.[s[0]] ?? 255], i * 4);
  }
  return { w, h, rgba };
}

const RGB = PALETTE.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
const dist = (p, c) => 2 * (p[0] - c[0]) ** 2 + 4 * (p[1] - c[1]) ** 2 + 3 * (p[2] - c[2]) ** 2;

export function toSprite({ w, h, rgba }) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (rgba[(y * w + x) * 4 + 3] > 16) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  if (x1 < 0) return ".".repeat(SIZE * SIZE);
  const side = Math.max(x1 - x0, y1 - y0) + 1, ox = x0 - (side - (x1 - x0 + 1)) / 2, oy = y0 - (side - (y1 - y0 + 1)) / 2;
  let out = "";
  for (let cy = 0; cy < SIZE; cy++)
    for (let cx = 0; cx < SIZE; cx++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let y = Math.floor(oy + (cy * side) / SIZE); y < oy + ((cy + 1) * side) / SIZE; y++)
        for (let x = Math.floor(ox + (cx * side) / SIZE); x < ox + ((cx + 1) * side) / SIZE; x++) {
          n++;
          if (x < 0 || y < 0 || x >= w || y >= h) continue;
          const i = (y * w + x) * 4, al = rgba[i + 3];
          r += rgba[i] * al; g += rgba[i + 1] * al; b += rgba[i + 2] * al; a += al;
        }
      if (a / n < 128) { out += "."; continue; }
      const c = [r / a, g / a, b / a];
      out += RGB.reduce((best, p, k) => (dist(p, c) < dist(RGB[best], c) ? k : best), 0);
    }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { process.stdout.write(toSprite(decodePng(readFileSync(process.argv[2])))); }
  catch (e) { process.stderr.write(`\n${e.message ?? e}`); process.exit(1); }
}
