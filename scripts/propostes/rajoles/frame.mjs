// Stage 4: assemble the whole tile panel: border tiles, cartouche row and the painting.
import fs from 'node:fs';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { execFileSync } from 'node:child_process';
import { TILE, COLS, ROWS, PX0, PY0, PW, PH } from './config.mjs';
import { rng, hex, mix, rgb, fbm } from './util.mjs';
const dir = process.argv[2];
const OUTDIR = new URL('../../../public/propostes/rajoles/', import.meta.url).pathname;
const W = COLS * TILE, H = ROWS * TILE;
const cv = createCanvas(W, H), g = cv.getContext('2d');
const GLAZE = hex('#f7f1df'), COB = hex('#1f3f8f'), COBW = hex('#8eaee0'), GRN = hex('#2f7a4c'), YEL = hex('#e8b53a'), MANG = hex('#4b2a3e'), IRON = hex('#c65a28');
g.fillStyle = rgb(GLAZE); g.fillRect(0, 0, W, H);
const R = rng(77);
const T = TILE;
// a loaded-brush band: rect filled with streaky alpha, darker rim
function band(c, x, y, w, h, col, a = 0.95, horiz = true) {
  c.save(); c.beginPath(); c.rect(x, y, w, h); c.clip();
  c.fillStyle = rgb(col, a * 0.82); c.fillRect(x, y, w, h);
  for (let k = 0; k < 6; k++) { c.fillStyle = rgb(col, 0.08 + R() * 0.1); if (horiz) c.fillRect(x, y + R() * h, w, 1 + R() * h * 0.25); else c.fillRect(x + R() * w, y, 1 + R() * w * 0.25, h); }
  c.strokeStyle = rgb(mix(col, [10, 10, 30], 0.2), a * 0.7); c.lineWidth = 2; c.strokeRect(x + 1, y + 1, w - 2, h - 2);
  c.restore();
}
function dab(c, x, y, rx, ry, col, a = 1, rot = 0) { const gr = c.createRadialGradient(x, y, 0, x, y, Math.max(rx, ry)); gr.addColorStop(0, rgb(col, a * 0.7)); gr.addColorStop(0.7, rgb(col, a * 0.85)); gr.addColorStop(1, rgb(mix(col, [10, 10, 40], 0.2), a)); c.fillStyle = gr; c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, 7); c.fill(); }
function mline(c, pts, w, col = MANG, a = 0.9) { c.strokeStyle = rgb(col, a); c.lineWidth = w; c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); pts.forEach((p, k) => k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.stroke(); }
// ---- border tile (drawn for the TOP side, inner edge = bottom of tile)
function borderTile(c, seed) {
  const r = rng(seed);
  // outer thin manganese line, cobalt band, garland zone, yellow band, inner line
  band(c, 0, 10, T, 20, COB, 0.95);
  mline(c, [[0, 6], [T, 6 + (r() - 0.5)]], 2.2);
  band(c, 0, 98, T, 16, YEL, 0.9);
  mline(c, [[0, 120], [T, 120 + (r() - 0.5)]], 3);
  mline(c, [[0, 96], [T, 96]], 1.6, MANG, 0.6);
  mline(c, [[0, 31], [T, 31]], 1.6, MANG, 0.6);
  // vine: a sine stem across the tile (continuous between tiles)
  const pts = []; for (let k = 0; k <= 16; k++) { const x = k / 16 * T; pts.push([x, 64 + Math.sin(k / 16 * Math.PI * 2) * 14]); }
  mline(c, pts, 4, GRN, 0.85);
  // leaves
  for (const [x, up] of [[T * 0.22, -1], [T * 0.72, 1]]) { const y = 64 + Math.sin(x / T * Math.PI * 2) * 14; dab(c, x + 6, y + up * 9, 11, 5, GRN, 0.9, up * 0.6); mline(c, [[x - 4, y + up * 4], [x + 15, y + up * 13]], 1.2, MANG, 0.6); }
  // flower at the centre: four cobalt petals, yellow heart, manganese contour
  const fx = T / 2, fy = 64;
  for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; dab(c, fx + Math.cos(a) * 12, fy + Math.sin(a) * 12, 11, 7, COB, 0.92, a); c.strokeStyle = rgb(MANG, 0.7); c.lineWidth = 1.4; c.beginPath(); c.ellipse(fx + Math.cos(a) * 12, fy + Math.sin(a) * 12, 11, 7, a, 0, 7); c.stroke(); }
  dab(c, fx, fy, 7, 7, YEL, 1); c.strokeStyle = rgb(IRON, 0.8); c.lineWidth = 1.5; c.beginPath(); c.arc(fx, fy, 7, 0, 7); c.stroke();
  // little yellow buds at the tile seam
  dab(c, 2, 64, 5, 5, YEL, 0.9); dab(c, T - 2, 64, 5, 5, YEL, 0.9);
}
function cornerTile(c, seed) {
  band(c, 10, 10, T - 20, T - 20, COB, 0.95, false);
  c.fillStyle = rgb(GLAZE); c.beginPath(); c.arc(T / 2, T / 2, 40, 0, 7); c.fill();
  mline(c, [[6, 6], [T - 6, 6], [T - 6, T - 6], [6, T - 6], [6, 6]], 2.2);
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; dab(c, T / 2 + Math.cos(a) * 22, T / 2 + Math.sin(a) * 22, 14, 7, k % 2 ? GRN : YEL, 0.92, a); }
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; c.strokeStyle = rgb(MANG, 0.7); c.lineWidth = 1.3; c.beginPath(); c.ellipse(T / 2 + Math.cos(a) * 22, T / 2 + Math.sin(a) * 22, 14, 7, a, 0, 7); c.stroke(); }
  dab(c, T / 2, T / 2, 10, 10, IRON, 1); c.strokeStyle = rgb(MANG, 0.8); c.lineWidth = 2; c.beginPath(); c.arc(T / 2, T / 2, 40, 0, 7); c.stroke();
}
function placeTile(col, row, rot, fn, seed) {
  const t = createCanvas(T, T), c = t.getContext('2d'); fn(c, seed);
  g.save(); g.translate(col * T + T / 2, row * T + T / 2); g.rotate(rot); g.drawImage(t, -T / 2, -T / 2); g.restore();
}
for (let c = 1; c < COLS - 1; c++) { placeTile(c, 0, 0, borderTile, c); placeTile(c, ROWS - 1, Math.PI, borderTile, 100 + c); }
for (let r = 1; r < ROWS - 1; r++) { placeTile(0, r, -Math.PI / 2, borderTile, 200 + r); placeTile(COLS - 1, r, Math.PI / 2, borderTile, 300 + r); }
for (const [c, r] of [[0, 0], [COLS - 1, 0], [0, ROWS - 1], [COLS - 1, ROWS - 1]]) placeTile(c, r, 0, cornerTile, c * 7 + r);
// ---- cartouche row
{
  const y0 = T, x0 = T, w = (COLS - 2) * T;
  // pale cobalt ground with sponged texture
  g.save(); g.beginPath(); g.rect(x0, y0, w, T); g.clip();
  g.fillStyle = rgb(mix(COBW, GLAZE, 0.25), 0.9); g.fillRect(x0, y0, w, T);
  for (let k = 0; k < 900; k++) { const x = x0 + R() * w, y = y0 + R() * T; dab(g, x, y, 3 + R() * 6, 2 + R() * 4, COB, 0.05 + R() * 0.08, R() * 3); }
  // ribbon scroll
  const cx = x0 + w / 2, cy = y0 + T / 2, rw = w * 0.78, rh = 78;
  const ribbon = (dx, dy) => { g.beginPath(); g.moveTo(cx - rw / 2 + dx, cy - rh / 2 + dy); g.bezierCurveTo(cx - rw / 6, cy - rh / 2 - 10 + dy, cx + rw / 6, cy - rh / 2 - 10 + dy, cx + rw / 2 + dx, cy - rh / 2 + dy); g.lineTo(cx + rw / 2 + dx, cy + rh / 2 + dy); g.bezierCurveTo(cx + rw / 6, cy + rh / 2 - 10 + dy, cx - rw / 6, cy + rh / 2 - 10 + dy, cx - rw / 2 + dx, cy + rh / 2 + dy); g.closePath(); };
  // curled ends (behind)
  for (const s of [-1, 1]) {
    const ex = cx + s * (rw / 2 + 4);
    g.fillStyle = rgb(mix(YEL, IRON, 0.35)); g.beginPath(); g.moveTo(ex - s * 30, cy - rh / 2 + 16); g.lineTo(ex + s * 70, cy - rh / 2 + 22); g.lineTo(ex + s * 46, cy + 4); g.lineTo(ex + s * 70, cy + rh / 2 + 6); g.lineTo(ex - s * 30, cy + rh / 2); g.closePath(); g.fill();
    g.strokeStyle = rgb(MANG, 0.9); g.lineWidth = 3; g.stroke();
    g.fillStyle = rgb(mix(YEL, IRON, 0.55)); g.beginPath(); g.ellipse(ex - s * 6, cy + rh / 2 - 6, 16, 11, 0, 0, 7); g.fill(); g.stroke();
  }
  const gr = g.createLinearGradient(0, cy - rh / 2, 0, cy + rh / 2); gr.addColorStop(0, rgb(mix(YEL, GLAZE, 0.35))); gr.addColorStop(0.5, rgb(YEL)); gr.addColorStop(1, rgb(mix(YEL, IRON, 0.35)));
  ribbon(0, 0); g.fillStyle = gr; g.fill(); g.strokeStyle = rgb(MANG, 0.95); g.lineWidth = 3.4; g.stroke();
  // lettering
  const text = 'LA CERDANYA';
  g.font = 'bold 66px "Big Caslon"'; g.textBaseline = 'middle';
  const spacing = 20; let tw = 0; for (const ch of text) tw += g.measureText(ch).width + spacing; tw -= spacing;
  let x = cx - tw / 2;
  for (const ch of text) {
    const mw = g.measureText(ch).width; g.save(); g.translate(x + mw / 2, cy + 3 + (R() - 0.5) * 2); g.rotate((R() - 0.5) * 0.05);
    g.fillStyle = rgb(MANG, 0.5); g.fillText(ch, -mw / 2 + 2.5, 2.5);
    g.fillStyle = rgb(COB, 0.95); g.fillText(ch, -mw / 2, 0);
    g.restore(); x += mw + spacing;
  }
  // flourishes either side of the text
  for (const s of [-1, 1]) { const fx = cx + s * (tw / 2 + 48); for (let k = 0; k < 3; k++) dab(g, fx + s * k * 14, cy + (k - 1) * 0, 6 - k * 1.5, 6 - k * 1.5, k ? COB : IRON, 0.9); }
  g.restore();
  mline(g, [[x0, y0 + T - 3], [x0 + w, y0 + T - 3]], 3);
}
// ---- the painting
const pimg = await loadImage(fs.readFileSync(dir + '/painting.png'));
g.drawImage(pimg, PX0 * T, PY0 * T);
mline(g, [[PX0 * T + 2, PY0 * T], [PX0 * T + 2, PY0 * T + PH], [PX0 * T + PW - 2, PY0 * T + PH], [PX0 * T + PW - 2, PY0 * T]], 3.5);
fs.writeFileSync(dir + '/panel.png', await cv.encode('png'));
execFileSync('cwebp', ['-q', process.env.Q || '84', '-m', '6', '-sharp_yuv', dir + '/panel.png', '-o', OUTDIR + 'panel.webp'], { stdio: 'ignore' });
// places for the runtime (panel coordinates in tile units)
const pl = JSON.parse(fs.readFileSync(dir + '/places.json'));
for (const p of pl) { p.x = +((PX0 * T + p.x) / T).toFixed(3); p.y = +((PY0 * T + p.y) / T).toFixed(3); }
fs.writeFileSync(OUTDIR + 'places.json', JSON.stringify(pl));
console.log('panel.webp', fs.statSync(OUTDIR + 'panel.webp').size);
