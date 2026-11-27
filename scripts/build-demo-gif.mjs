/**
 * Builds docs/assets/demo.gif — the self-playing clip shown at the top of the README.
 *
 * GitHub renders README images without running scripts, so the demo page (docs/demo.html)
 * cannot simply be embedded there. This script instead records that page — the same code
 * the interactive demo runs — frame by frame with a deterministic clock, and encodes the
 * frames as an animated GIF. No dependency: the GIF encoder below is a hundred-odd lines
 * (LZW with a fixed palette), which keeps the project free of native image tools.
 *
 *   node scripts/build-demo-gif.mjs            (needs Playwright: npx playwright install chromium)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'assets', 'demo.gif');
const FPS = 12.5;                 // 80 ms per frame: unhurried, and a third smaller than 20 fps
const MAX_SECONDS = 13;
const WIDTH = 880;                // about the width of GitHub's rendered README column: no pixel is wasted
const KEEP_FRAMES = process.argv.includes('--keep-frames');   // writes the PNGs next to the gif for inspection

/* ------------------------------------------------------------------ recording */
let chromium;
try { ({ chromium } = await import('playwright')); }
catch { console.error('Playwright is needed to record the demo page:  npx playwright install chromium'); process.exit(1); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'csleaf-gif-'));
const browser = await chromium.launch();
try {
  // The page scales its 1120 px stage to the available width, so a viewport of the target
  // width renders the stage at exactly the size it will be shown at: text laid out for that
  // size, not downsampled from a larger capture.
  const page = await (await browser.newContext({ viewport: { width: WIDTH + 40, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await page.clock.install();
  await page.goto(pathToFileURL(path.join(ROOT, 'docs', 'demo.html')).href, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: '.lead,.caption,.fine{display:none!important} .stage-wrap{border:0;border-radius:0;box-shadow:none} #holder{min-width:0!important}' });
  await page.clock.runFor(400);
  await page.locator('#tabs .tab').nth(1).click();          // chapter 2: a typo, the squiggle, the fix
  const box = await page.locator('#stage').boundingBox();
  const W = Math.round(box.width), H = Math.round(box.height);
  const frameMs = Math.round(1000 / FPS);
  const files = [];
  for (let i = 0; i < FPS * MAX_SECONDS; i++) {
    await page.clock.runFor(frameMs);
    const f = path.join(tmp, `${String(i).padStart(4, '0')}.png`);
    await page.screenshot({ path: f, clip: { x: box.x, y: box.y, width: W, height: H } });
    files.push(f);
    const done = await page.evaluate(() => /演示完毕/.test(document.querySelector('#cap-step').textContent));
    if (done && i > 0 && files.length >= 2) {                 // hold the final frame a moment, then stop
      await page.clock.runFor(frameMs * 12);
      const last = path.join(tmp, 'last.png');
      await page.screenshot({ path: last, clip: { x: box.x, y: box.y, width: W, height: H } });
      files.push(last);
      break;
    }
  }
  console.log(`recorded ${files.length} frames (${W}×${H})`);
  if (KEEP_FRAMES) {                                                              // for scripts/gifcheck and the eye
    const dir = path.join(ROOT, 'docs', 'assets', '.demo-frames');
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    files.forEach((f) => fs.copyFileSync(f, path.join(dir, path.basename(f))));
    console.log(`frames kept in ${path.relative(ROOT, dir)} (not for the repository)`);
  }
  await browser.close();

  /* ------------------------------------------------------------------ decoding PNGs */
  const frames = files.map((f) => decodePng(fs.readFileSync(f), W, H));

  /* ------------------------------------------------------------------ palette */
  // The UI uses a small, fixed set of colours plus anti-aliased text; a palette built from
  // the frames themselves (median cut) keeps those exact and approximates the rest.
  const palette = buildPalette(frames, 255);
  const lookup = buildLookup(palette);
  const indexed = frames.map((px) => quantize(px, lookup));
  console.log(`palette: ${palette.length} colours; ${indexed.length} frames`);

  const gif = encodeGif(indexed, W, H, frameMs, palette);
  fs.writeFileSync(OUT, gif);
  console.log(`wrote ${path.relative(ROOT, OUT)} — ${(gif.length / 1024).toFixed(0)} KB, ${W}×${H}`);
} finally {
  await browser.close().catch(() => {});
  fs.rmSync(tmp, { recursive: true, force: true });
}

/* ------------------------------------------------------------------ PNG (8-bit RGB/RGBA, non-interlaced, filters 0–4) */
function decodePng(buf, W, H) {
  let p = 8; const idat = []; let w, h, bitDepth, colorType;
  while (p < buf.length) {
    const len = buf.readUInt32BE(p); const type = buf.toString('latin1', p + 4, p + 8);
    const data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); bitDepth = data[8]; colorType = data[9]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    p += 12 + len;
  }
  if (w !== W || h !== H) throw new Error(`frame is ${w}×${h}, expected ${W}×${H}`);
  if (bitDepth !== 8 || (colorType !== 6 && colorType !== 2) || buf[28] !== 0) throw new Error('unsupported PNG variant');
  const bpp = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const out = Buffer.alloc(W * H * 3);
  let prev = Buffer.alloc(W * bpp);
  for (let y = 0; y < H; y++) {
    const ft = raw[y * (W * bpp + 1)];
    const line = Buffer.from(raw.subarray(y * (W * bpp + 1) + 1, (y + 1) * (W * bpp + 1)));
    const a = bpp, b = (y > 0) ? bpp : 0, c = (y > 0) ? bpp : 0;   // distances to left / up / up-left
    for (let i = 0; i < line.length; i++) {
      const x = i >= a ? line[i - a] : 0, u = prev[i] || 0, ul = i >= c ? prev[i - c] : 0;
      let v = line[i];
      if (ft === 1) v += x; else if (ft === 2) v += u; else if (ft === 3) v += (x + u) >> 1;
      else if (ft === 4) { const pa = Math.abs(u - ul), pb = Math.abs(x - ul), pc = Math.abs(x + u - 2 * ul); v += pa <= pb && pa <= pc ? x : pb <= pc ? u : ul; }
      line[i] = v & 255;
    }
    for (let x = 0; x < W; x++) { out[(y * W + x) * 3] = line[x * bpp]; out[(y * W + x) * 3 + 1] = line[x * bpp + 1]; out[(y * W + x) * 3 + 2] = line[x * bpp + 2]; }
    prev = line;
  }
  return out;
}

/* ------------------------------------------------------------------ palette: median cut over all frames */
function buildPalette(frames, n) {
  const hist = new Map();
  for (const px of frames) for (let i = 0; i < px.length; i += 3 * 7) {           // sample every 7th pixel: plenty
    const k = (px[i] >> 3 << 10) | (px[i + 1] >> 3 << 5) | (px[i + 2] >> 3);
    hist.set(k, (hist.get(k) || 0) + 1);
  }
  const CH = [(k) => k >> 10, (k) => (k >> 5) & 31, (k) => k & 31];                // red, green, blue as 5-bit values
  const spread = (b) => CH.map((get) => { let mn = 31, mx = 0; for (const [k] of b) { const v = get(k); if (v < mn) mn = v; if (v > mx) mx = v; } return mx - mn; });
  let boxes = [[...hist.entries()]];
  while (boxes.length < n) {
    // split the box with the widest channel, along that channel, at the median pixel
    let bi = -1, bc = 0, best = 0;
    boxes.forEach((b, i) => { if (b.length < 2) return; const s = spread(b); const c = s.indexOf(Math.max(...s)); if (s[c] > best) { best = s[c]; bc = c; bi = i; } });
    if (bi < 0) break;
    const b = boxes[bi]; const get = CH[bc];
    b.sort((x, y) => get(x[0]) - get(y[0]));
    const total = b.reduce((s, e) => s + e[1], 0); let acc = 0, cut = 0;
    for (let i = 0; i < b.length; i++) { acc += b[i][1]; if (acc >= total / 2) { cut = i + 1; break; } }
    cut = Math.max(1, Math.min(b.length - 1, cut));
    boxes.splice(bi, 1, b.slice(0, cut), b.slice(cut));
  }
  return boxes.map((b) => {
    let r = 0, g = 0, bl = 0, w = 0;
    for (const [k, c] of b) { r += (k >> 10) * c; g += ((k >> 5) & 31) * c; bl += (k & 31) * c; w += c; }
    return [Math.round(r / w) << 3 | 4, Math.round(g / w) << 3 | 4, Math.round(bl / w) << 3 | 4];
  });
}
function buildLookup(palette) {
  // 5 bits per channel → nearest palette entry (computed once, 32³ entries)
  const lut = new Uint8Array(32768);
  for (let k = 0; k < 32768; k++) {
    const r = (k >> 10) << 3 | 4, g = ((k >> 5) & 31) << 3 | 4, bl = (k & 31) << 3 | 4;
    let bi = 0, bd = Infinity;
    palette.forEach(([pr, pg, pb], i) => { const d = (pr - r) ** 2 * 2 + (pg - g) ** 2 * 4 + (pb - bl) ** 2; if (d < bd) { bd = d; bi = i; } });
    lut[k] = bi;
  }
  return lut;
}
function quantize(px, lut) {
  const out = Buffer.alloc(px.length / 3);
  for (let i = 0, j = 0; i < px.length; i += 3, j++) out[j] = lut[(px[i] >> 3 << 10) | (px[i + 1] >> 3 << 5) | (px[i + 2] >> 3)];
  return out;
}

/* ------------------------------------------------------------------ GIF89a */
function encodeGif(rawFrames, W, H, frameMs, palette) {
  const delay = Math.max(2, Math.round(frameMs / 10));      // in 1/100 s
  const n = palette.length;
  const size = n <= 2 ? 1 : n <= 4 ? 2 : n <= 8 ? 3 : n <= 16 ? 4 : n <= 32 ? 5 : n <= 64 ? 6 : n <= 128 ? 7 : 8;
  const minCodeSize = Math.max(2, size);
  const out = [];
  const bytes = (b) => out.push(Buffer.from(b));
  bytes('GIF89a');
  bytes([W & 255, W >> 8, H & 255, H >> 8, 0x80 | (size - 1) << 4 | (size - 1), 0, 0]);   // global colour table
  const table = Buffer.alloc((1 << size) * 3);
  palette.forEach(([r, g, b], i) => { table[i * 3] = r; table[i * 3 + 1] = g; table[i * 3 + 2] = b; });
  bytes(table);
  bytes([0x21, 0xFF, 0x0B, ...Buffer.from('NETSCAPE2.0'), 3, 1, 0, 0, 0]);                 // loop forever
  let prev = null, hold = 0, total = 0;
  const flush = () => {
    // one frame for whatever has accumulated: the rectangle that differs from the frame before it
    if (!prev || !hold) return;
    const { x, y, w, h, px } = prev.rect || { x: 0, y: 0, w: W, h: H, px: prev.px };
    bytes([0x21, 0xF9, 4, 0x04, hold & 255, hold >> 8, 0, 0]);                               // do not dispose
    bytes([0x2C, x & 255, x >> 8, y & 255, y >> 8, w & 255, w >> 8, h & 255, h >> 8, 0]);    // no local table
    bytes([minCodeSize, ...lzw(px, minCodeSize), 0]);                                        // LZW minimum code size, data, block terminator
    total += hold;
  };
  for (const px of rawFrames) {
    if (!prev) { prev = { px, rect: null }; hold = delay; continue; }
    const rect = diffRect(prev.px, px, W, H);
    if (!rect) { hold += delay; continue; }                  // nothing changed: the frame on screen just lasts longer
    flush();
    prev = { px, rect }; hold = delay;
  }
  flush();
  bytes([0x3B]);
  console.log(`gif: ${out.length - 2} blocks, ${((total || 0) / 100).toFixed(1)} s`);
  return Buffer.concat(out);
}
/** The smallest rectangle in which `a` and `b` differ, with its pixels taken from `b`; null when they are equal. */
function diffRect(a, b, W, H) {
  let y0 = -1, y1 = -1, x0 = W, x1 = -1;
  for (let y = 0; y < H; y++) {
    const row = y * W; let first = -1, last = -1;
    for (let x = 0; x < W; x++) if (a[row + x] !== b[row + x]) { if (first < 0) first = x; last = x; }
    if (first >= 0) { if (y0 < 0) y0 = y; y1 = y; if (first < x0) x0 = first; if (last > x1) x1 = last; }
  }
  if (y0 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1; const px = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) b.copy(px, y * w, (y0 + y) * W + x0, (y0 + y) * W + x0 + w);
  return { x: x0, y: y0, w, h, px };
}
/* LZW with variable-length codes, as GIF requires (clear code = 1<<minCodeSize, end = clear + 1) */
function lzw(data, minCodeSize) {
  const clear = 1 << minCodeSize, end = clear + 1;
  let codeSize = minCodeSize + 1, next = end + 1, dict = new Map();
  const reset = () => { dict = new Map(); for (let i = 0; i < clear; i++) dict.set(String.fromCharCode(i), i); codeSize = minCodeSize + 1; next = end + 1; };
  reset();
  const out = []; let cur = 0, curBits = 0; const sub = [];
  const emit = (code) => {
    cur |= code << curBits; curBits += codeSize;
    while (curBits >= 8) { sub.push(cur & 255); cur >>= 8; curBits -= 8; if (sub.length === 255) { out.push(255, ...sub); sub.length = 0; } }
  };
  emit(clear);
  let w = '';
  for (let i = 0; i < data.length; i++) {
    const c = String.fromCharCode(data[i]); const wc = w + c;
    if (dict.has(wc)) { w = wc; continue; }
    emit(dict.get(w));
    dict.set(wc, next++);
    if (next - 1 === (1 << codeSize) && codeSize < 12) codeSize++;
    else if (next - 1 > 4094) { emit(clear); reset(); }
    w = c;
  }
  if (w) emit(dict.get(w));
  emit(end);
  if (curBits > 0) sub.push(cur & 255);
  if (sub.length) out.push(sub.length, ...sub);
  return out;
}
