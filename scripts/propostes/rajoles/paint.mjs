// Stage 3: paint the majolica picture (2048x3200) from the cached G-buffer.
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
import { loadWorld, makeCamera, project, heightAt, MPP } from './gbuf.mjs';
import { ll2px } from './load.mjs';
import { CAM, GW, GH, PW, PH } from './config.mjs';
import { rng, hash, noise, fbm, hex, mix, clamp, smooth, rgb } from './util.mjs';
const dir = process.argv[2];
const world = loadWorld(dir);
const cam = makeCamera(world, CAM);
const { W: WW, H: WH, PAD } = world;
const buf = fs.readFileSync(dir + '/gbuf.bin');
const NG = GW * GH;
const GT = new Float32Array(buf.buffer, buf.byteOffset, NG), GX = new Float32Array(buf.buffer, buf.byteOffset + NG * 4, NG), GY = new Float32Array(buf.buffer, buf.byteOffset + NG * 8, NG);
const fb = fs.readFileSync(dir + '/flow.bin');
const ACC = new Float32Array(fb.buffer, fb.byteOffset, WW * WH), DOWN = new Int32Array(fb.buffer, fb.byteOffset + WW * WH * 4, WW * WH);
const PXU = PH / (2 * cam.tanv); // painting px per world unit at distance 1
const R = rng(7);
// ---------------------------------------------------------------- palette (as seen on the tin glaze)
const GLAZE = hex('#f7f1df');
const C = {
  cobalt: hex('#1f3f8f'), cobaltW: hex('#8eaee0'), green: hex('#2f7a4c'), greenW: hex('#8fc07a'),
  yellow: hex('#e8b53a'), yellowW: hex('#f1d98a'), mang: hex('#4b2a3e'), mangW: hex('#b39aa6'), iron: hex('#c65a28'), ironW: hex('#e9a676'),
};
// ---------------------------------------------------------------- world helpers
const known = world.known, cls = world.cls;
// distance from known cells (world grid units)
const kdist = new Float32Array(WW * WH).fill(1e9); for (let i = 0; i < WW * WH; i++) if (known[i]) kdist[i] = 0;
for (let y = 1; y < WH; y++) for (let x = 1; x < WW - 1; x++) { const i = y * WW + x; kdist[i] = Math.min(kdist[i], kdist[i - 1] + 1, kdist[i - WW] + 1, kdist[i - WW - 1] + 1.414, kdist[i - WW + 1] + 1.414); }
for (let y = WH - 2; y >= 0; y--) for (let x = WW - 2; x > 0; x--) { const i = y * WW + x; kdist[i] = Math.min(kdist[i], kdist[i + 1] + 1, kdist[i + WW] + 1, kdist[i + WW + 1] + 1.414, kdist[i + WW - 1] + 1.414); }
const hAt = (x, y) => heightAt(world, x, y, 1) * MPP; // metres
const zAt = (x, y) => heightAt(world, x, y, cam.ex);  // exaggerated grid units
const cellAt = (x, y) => { const xi = clamp(Math.round(x), 0, WW - 1), yi = clamp(Math.round(y), 0, WH - 1); return yi * WW + xi; };
// Estany de Puigcerdà
{ const [lx, ly] = ll2px(1.9258, 42.4343); for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) { if ((i / 2.2) ** 2 + (j / 3.2) ** 2 <= 1) cls[cellAt(lx + PAD + i, ly + PAD + j)] = 4; } }
const SUN = (() => { const az = 215 * Math.PI / 180, el = 38 * Math.PI / 180; return [Math.cos(el) * Math.sin(az), -Math.cos(el) * Math.cos(az), Math.sin(el)]; })();
function normalAt(x, y) { const e = 2.2; const dx = (zAt(x + e, y) - zAt(x - e, y)) / (2 * e), dy = (zAt(x, y + e) - zAt(x, y - e)) / (2 * e); const l = Math.hypot(dx, dy, 1); return [-dx / l, -dy / l, 1 / l]; }
// G-buffer sampling at painting px
function gAt(px, py) { // nearest-ish with bilinear when continuous
  const gx = px / 2 - 0.5, gy = py / 2 - 0.5; const x0 = clamp(Math.floor(gx), 0, GW - 2), y0 = clamp(Math.floor(gy), 0, GH - 2); const ax = clamp(gx - x0), ay = clamp(gy - y0);
  const i = y0 * GW + x0, t00 = GT[i], t10 = GT[i + 1], t01 = GT[i + GW], t11 = GT[i + GW + 1];
  const mn = Math.min(t00, t10, t01, t11), mxx = Math.max(t00, t10, t01, t11);
  if (mn <= 0 || mxx / mn > 1.04) { const j = (ay < 0.5 ? y0 : y0 + 1) * GW + (ax < 0.5 ? x0 : x0 + 1); return GT[j] > 0 ? [GT[j], GX[j], GY[j]] : null; }
  const b = (A) => (A[i] * (1 - ax) + A[i + 1] * ax) * (1 - ay) + (A[i + GW] * (1 - ax) + A[i + GW + 1] * ax) * ay;
  return [b(GT), b(GX), b(GY)];
}
const Tat = (px, py) => { const gx = clamp(Math.round(px / 2 - 0.5), 0, GW - 1), gy = clamp(Math.round(py / 2 - 0.5), 0, GH - 1); return GT[gy * GW + gx]; };
function toScreenRaw(x, y, z) { const s = project(cam, x, y, z); return [s[0] * PW, s[1] * PH]; }
function toScreen(x, y, z) { const s = project(cam, x, y, z); const d = Math.hypot(x - cam.pos[0], y - cam.pos[1], z - cam.pos[2]); return [s[0] * PW, s[1] * PH, d]; }
function visible(sx, sy, d, tol = 0.012) { if (sx < 0 || sy < 0 || sx >= PW || sy >= PH) return false; const t = Tat(sx, sy); return t > 0 && d <= t * (1 + tol) + 0.6; }
const horizonY = (() => { const s = project(cam, cam.pos[0] + cam.f[0] * 1e6, cam.pos[1] + cam.f[1] * 1e6, cam.pos[2]); return s[1] * PH; })();
const KMAX = (t, x, y) => t < 600 ? 1e9 : 72;
const inLand = (t, x, y) => { const ci = cellAt(x, y); return known[ci] || kdist[ci] <= KMAX(t, x, y); };
const isTerrain = (px, py) => { const g = gAt(px, py); if (!g) return false; return inLand(g[0], g[1], g[2]); };
const rimRaw = new Float32Array(PW);
for (let px = 0; px < PW; px++) { let y = 0; while (y < PH && !isTerrain(px + 0.5, y + 0.5)) y += 2; rimRaw[px] = y; }
const rimS = new Float32Array(PW); // smoothed lower envelope used for sky/ridges
for (let px = 0; px < PW; px++) { let s = 0, n = 0; for (let k = -160; k <= 160; k += 4) { const q = clamp(px + k, 0, PW - 1); s += rimRaw[q]; n++; } rimS[px] = s / n; }
const rimMid = rimS[PW >> 1];
console.log('horizon', horizonY | 0, 'rim', rimMid | 0);
// ---------------------------------------------------------------- canvases
const main = createCanvas(PW, PH), M = main.getContext('2d');
M.fillStyle = rgb(GLAZE); M.fillRect(0, 0, PW, PH);
const layer = () => { const c = createCanvas(PW, PH); return [c, c.getContext('2d')]; };
// brush stroke: a tapered, slightly wobbly ribbon
function stroke(g, pts, w0, w1, col, alpha = 1) {
  if (pts.length < 2) return;
  const left = [], right = [];
  for (let k = 0; k < pts.length; k++) {
    const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
    let tx = b[0] - a[0], ty = b[1] - a[1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    const u = k / (pts.length - 1), w = (w0 + (w1 - w0) * u) * Math.sin(Math.PI * Math.min(1, 0.15 + u * 0.85)) ** 0.35 * 0.5;
    left.push([pts[k][0] - ty * w, pts[k][1] + tx * w]); right.push([pts[k][0] + ty * w, pts[k][1] - tx * w]);
  }
  g.fillStyle = rgb(col, alpha); g.beginPath(); g.moveTo(left[0][0], left[0][1]);
  for (const p of left) g.lineTo(p[0], p[1]); for (let k = right.length - 1; k >= 0; k--) g.lineTo(right[k][0], right[k][1]);
  g.closePath(); g.fill();
}
function blob(g, x, y, rx, ry, col, alpha = 1, rot = 0, seed = 0) { // irregular dab, pigment pooled at the rim
  if (rx > 3) { const gr = g.createRadialGradient(x - rx * 0.2, y - ry * 0.2, 0, x, y, Math.max(rx, ry) * 1.1); gr.addColorStop(0, rgb(col, alpha * 0.62)); gr.addColorStop(0.65, rgb(col, alpha * 0.8)); gr.addColorStop(1, rgb(mix(col, [20, 30, 60], 0.18), alpha)); g.fillStyle = gr; } else g.fillStyle = rgb(col, alpha);
  g.beginPath();
  const n = 10; for (let k = 0; k <= n; k++) { const a = (k / n) * Math.PI * 2, j = 0.82 + 0.3 * hash(k % n, seed, 3); const px = Math.cos(a) * rx * j, py = Math.sin(a) * ry * j; const X = x + px * Math.cos(rot) - py * Math.sin(rot), Y = y + px * Math.sin(rot) + py * Math.cos(rot); k ? g.lineTo(X, Y) : g.moveTo(X, Y); }
  g.closePath(); g.fill();
}
// ================================================================= 1. SKY
{
  const [sc, s] = layer();
  { const gr = s.createLinearGradient(0, 0, 0, rimMid + 100); gr.addColorStop(0, rgb(hex('#5585e4'), 0.85)); gr.addColorStop(0.55, rgb(hex('#9fbdf2'), 0.55)); gr.addColorStop(1, rgb(hex('#dfe8f6'), 0)); s.fillStyle = gr; s.fillRect(0, 0, PW, rimMid + 100); }
  for (let y = -14; y < rimMid + 160; y += 14 + R() * 16) {
    const f = clamp(1 - y / (rimMid + 60)); // 1 top → 0 horizon
    let x = -60 - R() * 300;
    while (x < PW + 60) {
      const len = 160 + R() * 520; if (R() > 0.1 + 0.6 * f ** 1.2) { x += len * (0.5 + R()); continue; }
      const pts = []; const yy = y + (R() - 0.5) * 6, wob = R() * 6; for (let k = 0; k <= 10; k++) pts.push([x + len * k / 10, yy + Math.sin(k * 0.7 + wob) * 2.2]);
      const col = mix(hex('#8fb1ee'), hex('#2452c0'), 0.25 + 0.7 * f * f);
      stroke(s, pts, 7 + 10 * f + R() * 6, 4 + R() * 6, col, 0.14 + 0.4 * f);
      x += len + 20 + R() * 120;
    }
  }
  M.globalCompositeOperation = 'multiply'; M.drawImage(sc, 0, 0); M.globalCompositeOperation = 'source-over';
}
// ================================================================= 2. CUMULUS
function cumulus(cx, by, wdt, hgt, seed) {
  const r = rng(seed); const circles = [];
  const n = 26;
  for (let k = 0; k < n; k++) {
    const u = r() * 2 - 1; const prof = Math.pow(Math.max(0, 1 - u * u), 0.75);
    const rad = (0.12 + 0.3 * prof * (0.6 + r() * 0.6)) * hgt;
    const cy = by - rad * 0.55 - prof * hgt * (0.15 + r() * 0.55);
    circles.push([cx + u * wdt * 0.5, cy, rad]);
  }
  circles.push([cx - wdt * 0.08, by - hgt * 0.62, hgt * 0.34], [cx + wdt * 0.12, by - hgt * 0.5, hgt * 0.3]);
  circles.sort((a, b) => a[1] - b[1]);
  const clipFlat = (g) => { g.beginPath(); g.rect(cx - wdt, by - hgt * 3, wdt * 2, hgt * 3); g.clip(); };
  const shape = (g, grow = 0) => { g.beginPath(); for (const [x, y, rr] of circles) { g.moveTo(x + rr + grow, y); g.arc(x, y, Math.max(1, rr + grow), 0, Math.PI * 2); } };
  // white body (reserve)
  M.save(); clipFlat(M); M.fillStyle = rgb(GLAZE); shape(M); M.fill(); M.restore();
  // shading: lobes on the lower right of each billow + darker base, softened, clipped
  const [lc, l] = layer(); l.save();
  l.filter = 'blur(10px)';
  for (const [x, y, rr] of circles) { if (y > by - hgt * 0.95) { l.fillStyle = rgb(mix(C.cobaltW, C.mangW, 0.25), 0.22); l.beginPath(); l.ellipse(x + rr * 0.35, y + rr * 0.45, rr * 0.75, rr * 0.5, 0.3, 0, 7); l.fill(); } }
  const gb = l.createLinearGradient(0, by - hgt * 0.5, 0, by); gb.addColorStop(0, 'rgba(150,165,215,0)'); gb.addColorStop(1, 'rgba(140,150,205,0.38)'); l.fillStyle = gb; l.fillRect(cx - wdt, by - hgt * 0.5, wdt * 2, hgt * 0.5);
  l.filter = 'none';
  l.restore(); const [mc, mg] = layer(); clipFlat(mg); mg.fillStyle = '#000'; shape(mg); mg.fill(); l.globalCompositeOperation = 'destination-in'; l.drawImage(mc, 0, 0); l.globalCompositeOperation = 'source-over';
  M.globalCompositeOperation = 'multiply'; M.drawImage(lc, 0, 0); M.globalCompositeOperation = 'source-over';
  // cobalt contour: outer union outline + a few inner billow arcs
  const [oc, o] = layer(); o.save(); clipFlat(o);
  o.strokeStyle = rgb(C.cobalt); o.lineCap = 'round';
  for (const [x, y, rr] of circles) { o.lineWidth = 6 + r() * 3.5; o.beginPath(); o.arc(x, y, rr, 0, 7); o.stroke(); }
  o.globalCompositeOperation = 'destination-out'; o.fillStyle = '#000'; shape(o, -2.5); o.fill();
  o.globalCompositeOperation = 'source-over';
  o.save(); shape(o, -3); o.clip();
  for (const [x, y, rr] of circles) if (r() < 0.22 && y > by - hgt * 0.9) { o.strokeStyle = rgb(C.cobalt, 0.5); o.lineWidth = 2 + r() * 1.5; o.beginPath(); o.arc(x, y, rr, Math.PI * (1.05 + r() * 0.15), Math.PI * (1.6 + r() * 0.3)); o.stroke(); }
  o.restore(); o.restore();
  o.strokeStyle = rgb(C.cobalt, 0.55); o.lineWidth = 2.6; o.beginPath(); o.moveTo(cx - wdt * 0.42, by); for (let k = 1; k <= 12; k++) o.lineTo(cx - wdt * 0.42 + wdt * 0.84 * k / 12, by + Math.sin(k * 1.7) * 1.6); o.stroke();
  M.globalAlpha = 1; M.drawImage(oc, 0, 0);
}
cumulus(PW * 0.30, rimMid - 70, PW * 0.62, 420, 11);
cumulus(PW * 0.84, rimMid - 150, PW * 0.40, 300, 23);
cumulus(PW * 0.62, rimMid * 0.34, PW * 0.30, 170, 31);
cumulus(PW * 0.05, rimMid * 0.26, PW * 0.24, 130, 41);
// ================================================================= 3. DISTANT RIDGES (backdrop)
function ridge(baseY, amp, freq, seed, col, line, snowAbove) {
  const pts = []; for (let x = -10; x <= PW + 10; x += 6) { const n = fbm(x * freq, seed, 4, seed); const peak = Math.pow(n, 1.6); pts.push([x, rimS[clamp(x | 0, 0, PW - 1)] + baseY - amp * peak]); }
  M.save(); M.fillStyle = rgb(col); M.beginPath(); M.moveTo(-10, PH); for (const p of pts) M.lineTo(p[0], p[1]); M.lineTo(PW + 10, PH); M.closePath(); M.globalCompositeOperation = 'multiply'; M.fill();
  M.globalCompositeOperation = 'source-over';
  if (snowAbove != null) { // snow caps reserved in white
    M.save(); M.beginPath(); M.moveTo(-10, PH); for (const p of pts) M.lineTo(p[0], p[1]); M.lineTo(PW + 10, PH); M.closePath(); M.clip();
    M.fillStyle = rgb(GLAZE, 0.95); M.beginPath(); M.moveTo(-10, rimS[0] + snowAbove); for (const p of pts) { const sy = rimS[clamp(p[0] | 0, 0, PW - 1)] + snowAbove + Math.sin(p[0] * 0.05) * 6; M.lineTo(p[0], Math.min(p[1], sy)); } M.lineTo(PW + 10, rimS[PW - 1] + snowAbove); M.closePath(); M.fill(); M.restore();
  }
  M.strokeStyle = rgb(line, 0.85); M.lineWidth = 2.6; M.beginPath(); pts.forEach((p, k) => k ? M.lineTo(p[0], p[1] + Math.sin(k) * 0.6) : M.moveTo(p[0], p[1])); M.stroke(); M.restore();
}
ridge(-20, 190, 0.0042, 3, mix(C.cobaltW, GLAZE, 0.35), mix(C.cobalt, C.cobaltW, 0.4), -150);
ridge(40, 130, 0.006, 9, mix(C.cobaltW, C.greenW, 0.35), mix(C.cobalt, C.cobaltW, 0.2), null);
// ================================================================= 4. TERRAIN WASH (per pixel)
const terr = new Uint8ClampedArray(PW * PH * 4);
const info = new Float32Array(PW * PH * 2); // light, class code for later passes
const info2 = new Float32Array(PW * PH); // stroke angle
const P_ = {
  meadow: [hex('#ead25c'), hex('#a8cf52'), hex('#5ea477')],
  alpine: [hex('#ecd46a'), hex('#c4c45e'), hex('#7f92b8')],
  forest: [hex('#9cca5a'), hex('#6fb05a'), hex('#4f9077')],
  rock: [hex('#efd2a8'), hex('#cfa98f'), hex('#8f7fb5')],
  snow: [hex('#f8f3e6'), hex('#d9e3f6'), hex('#9fb6ec')],
  water: [hex('#5b86cc'), hex('#3d67b5'), hex('#2f529e')],
};
const FIELDS = ['#f0c95a', '#c9d45c', '#9fcc5a', '#eeae5e', '#b6d35a', '#ecd06a', '#8cc45a'].map(hex);
const FAR = hex('#a8c6e0');
function voronoi(x, y) { // world units; cells ~7 units
  const s = 10, X = x / s, Y = y / s, xi = Math.floor(X), yi = Math.floor(Y); let d1 = 9, d2 = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const cx = xi + i + hash(xi + i, yi + j, 1) * 0.9, cy = yi + j + hash(xi + i, yi + j, 2) * 0.9; const d = Math.hypot(X - cx, Y - cy); if (d < d1) { d2 = d1; d1 = d; id = (xi + i) * 7919 + (yi + j) * 104729; } else if (d < d2) d2 = d; }
  return [id, (d2 - d1) * s];
}
console.time('wash');
for (let py = 0; py < PH; py++) for (let px = 0; px < PW; px++) {
  const g = gAt(px + 0.5, py + 0.5); if (!g) continue;
  const [t, x, y] = g; const ci = cellAt(x, y);
  if (!inLand(t, x, y)) continue; // backdrop
  const e = hAt(x, y); const n = normalAt(x, y); const slope = Math.sqrt(1 - n[2] * n[2]);
  let light = n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2];
  const nz = (fbm(px / 60, py / 60, 3, 5) - 0.5) * 0.16;
  const band = light + nz;
  const k1 = smooth(0.5, 0.54, band), k2 = smooth(0.74, 0.78, band); // shade→mid, mid→lit
  let c = cls[ci]; if (!known[ci]) c = kdist[ci] < 10 ? (fbm(x / 12, y / 12, 3, 9) > 0.52 ? 2 : 1) : (fbm(x / 12, y / 12, 3, 9) > 0.47 ? 2 : 1);
  let pal = P_.meadow, code = 1;
  const snowLine = 2640 + (fbm(x / 9, y / 9, 3, 4) - 0.5) * 260 - (n[1] < 0 ? 0 : 120);
  if (c === 4) { pal = P_.water; code = 4; }
  else if (e > snowLine && slope < 0.9) { pal = P_.snow; code = 6; }
  else if (c === 3 || slope > 0.82) { pal = P_.rock; code = 3; }
  else if (c === 2) { pal = P_.forest; code = 2; }
  else if (e > 1950) { pal = P_.alpine; code = 7; }
  let col = mix(mix(pal[2], pal[1], k1), pal[0], k2);
  if (code === 1 || code === 5) {
    if (e < 1265 && slope < 0.16) { // field patchwork of the plain
      const [id, edge] = voronoi(x, y); const fc = FIELDS[Math.floor(hash(id, 3, 9) * FIELDS.length)];
      const ang = hash(id, 5, 1) * Math.PI; const st = Math.sin((x * Math.cos(ang) + y * Math.sin(ang)) * 2.2);
      col = mix(fc, mix(fc, C.green, 0.25), st > 0.35 ? 0.6 : 0);
      col = mix(col, mix(pal[2], pal[1], 0.5), (1 - k1) * 0.5);
      if (edge < 0.5) col = mix(col, hex('#7fae62'), 0.6); // hedgerow seam
      code = 5;
    }
  }
  // dry-brush streaks along the contour direction: let the glaze breathe through
  { let cx = -n[1], cy = n[0]; const cl = Math.hypot(cx, cy); let ang = 0;
    if (cl > 0.05) { const a = toScreenRaw(x, y, zAt(x, y)), b = toScreenRaw(x + cx / cl * 0.6, y + cy / cl * 0.6, zAt(x + cx / cl * 0.6, y + cy / cl * 0.6)); ang = Math.atan2(b[1] - a[1], b[0] - a[0]); if (ang > Math.PI / 2) ang -= Math.PI; if (ang < -Math.PI / 2) ang += Math.PI; ang *= smooth(0.05, 0.25, cl); }
    const ca = Math.cos(ang), sa = Math.sin(ang), u = px * ca + py * sa, v = -px * sa + py * ca;
    const st = fbm(u / 90, v / 6, 3, 21), dens = 0.78 + 0.45 * st + (code === 4 ? 0.3 : 0);
    col = [255 - (255 - col[0]) * dens, 255 - (255 - col[1]) * dens, 255 - (255 - col[2]) * dens].map((v2, k) => Math.min(GLAZE[k], v2));
    info2[py * PW + px] = ang; }
  // atmospheric perspective
  const fd = smooth(400, 1500, t) * 0.22 + (known[ci] ? 0 : 0.12 * smooth(0, 60, kdist[ci]));
  col = mix(col, FAR, fd);
  const o = (py * PW + px) * 4; terr[o] = col[0]; terr[o + 1] = col[1]; terr[o + 2] = col[2]; terr[o + 3] = 255;
  info[(py * PW + px) * 2] = band; info[(py * PW + px) * 2 + 1] = code;
}
console.timeEnd('wash');
// pigment pooling: darken where density exceeds its blurred self
{
  const tc = createCanvas(PW, PH), tg = tc.getContext('2d'); const id = tg.createImageData(PW, PH); id.data.set(terr); tg.putImageData(id, 0, 0);
  const bc = createCanvas(PW, PH), bg = bc.getContext('2d'); bg.filter = 'blur(7px)'; bg.drawImage(tc, 0, 0); const bl = bg.getImageData(0, 0, PW, PH).data;
  for (let i = 0; i < PW * PH; i++) { const o = i * 4; if (!terr[o + 3]) continue; if (bl[o + 3] < 250) continue; for (let ch = 0; ch < 3; ch++) { const d = 255 - terr[o + ch], db = 255 - bl[o + ch]; const pool = Math.max(0, d - db) * 1.7; terr[o + ch] = clamp(255 - d - pool, 0, 255); } }
  id.data.set(terr); tg.putImageData(id, 0, 0);
  // soft edge into the backdrop
  M.drawImage(tc, 0, 0);
}
fs.writeFileSync(dir + '/paint_stage1.png', await main.encode('png'));
const codeAt = (px, py) => info[((py | 0) * PW + (px | 0)) * 2 + 1];
const bandAt = (px, py) => info[((py | 0) * PW + (px | 0)) * 2];
const angAt = (px, py) => info2[(py | 0) * PW + (px | 0)];
const FARC = hex('#a8c6e0');
const atm = (c, t) => mix(c, FARC, smooth(400, 1500, t) * 0.25);
function composite(c, mode = 'multiply', alpha = 1, blur = 0.7) { M.save(); M.globalCompositeOperation = mode; M.globalAlpha = alpha; if (blur) M.filter = `blur(${blur}px)`; M.drawImage(c, 0, 0); M.restore(); }
// ================================================================= 5. HATCHING (shade sides, rock, snow)
{
  const [hc, h] = layer(); const r = rng(5);
  for (let gy = 0; gy < PH; gy += 11) for (let gx = 0; gx < PW; gx += 11) {
    const px = gx + r() * 11, py = gy + r() * 11, code = codeAt(px, py); if (!code) continue;
    const t = Tat(px, py), band = bandAt(px, py), ang = angAt(px, py);
    const sz = clamp(PXU / t * 1.6, 9, 40);
    let col = null, alpha = 0.3, along = ang, len = sz * (1 + r()), w = Math.max(2.6, sz * 0.2);
    if (code === 3) { if (r() > 0.5) continue; col = band < 0.6 ? mix(C.mang, C.cobalt, 0.4) : C.mangW; along = ang + Math.PI / 2 + (r() - 0.5) * 0.4; alpha = 0.35; }
    else if (code === 6) { if (band > 0.62 || r() > 0.5) continue; col = C.cobaltW; alpha = 0.55; }
    else if (code === 2) continue;
    else if (band < 0.52) { if (r() > 0.55) continue; col = mix(C.green, C.cobalt, 0.45); alpha = 0.22; }
    else if (band > 0.78 && r() < 0.05) { col = C.yellow; alpha = 0.3; len *= 0.6; }
    else if (r() < 0.06) { col = C.green; alpha = 0.18; len *= 0.5; }
    else continue;
    const ca = Math.cos(along), sa = Math.sin(along), pts = []; for (let k = 0; k <= 4; k++) { const u = (k / 4 - 0.5) * len; pts.push([px + ca * u + Math.sin(k * 1.3) * 0.6, py + sa * u]); }
    stroke(h, pts, w, w * 0.5, atm(col, t), alpha);
  }
  composite(hc, 'multiply', 1, 0.6);
}
// ================================================================= 6. RIVERS AND LAKE RIPPLES
{
  const [rc, rg] = layer(); const [rc2, rg2] = layer();
  rg.lineCap = rg2.lineCap = 'round'; rg.lineJoin = rg2.lineJoin = 'round';
  const TH = 7000;
  for (let i = 0; i < ACC.length; i++) {
    if (ACC[i] < TH || DOWN[i] < 0) continue;
    const x0 = i % WW, y0 = (i / WW) | 0, j = DOWN[i], x1 = j % WW, y1 = (j / WW) | 0;
    const a = toScreen(x0, y0, zAt(x0, y0) + 0.05), b = toScreen(x1, y1, zAt(x1, y1) + 0.05);
    if (!visible(a[0], a[1], a[2], 0.02) && !visible(b[0], b[1], b[2], 0.02)) continue;
    const ww = (0.3 + 0.55 * Math.log10(ACC[i] / TH)) * PXU / a[2];
    const w = Math.max(3, Math.min(ww, 26));
    const n = (fbm(x0 / 8, y0 / 8, 2, 77) - 0.5) * 0.6;
    rg.strokeStyle = rgb(atm(hex('#2a55b0'), a[2])); rg.lineWidth = w * (1 + n * 0.3) + 1.2; rg.beginPath(); rg.moveTo(a[0], a[1]); rg.lineTo(b[0], b[1]); rg.stroke();
    if (w > 4) { rg2.strokeStyle = rgb(mix(C.cobaltW, GLAZE, 0.35)); rg2.lineWidth = w * 0.45; rg2.beginPath(); rg2.moveTo(a[0], a[1]); rg2.lineTo(b[0], b[1]); rg2.stroke(); }
  }
  composite(rc, 'source-over', 0.92, 0.7); composite(rc2, 'source-over', 0.55, 1.2);
  // lakes: glaze-white ripple strokes + cobalt rim
  const [lc, lg] = layer(); const r = rng(9);
  for (let py = 1; py < PH - 1; py += 1) for (let px = 1; px < PW - 1; px += 1) {
    if (codeAt(px, py) !== 4) continue;
    if (codeAt(px - 1, py) !== 4 || codeAt(px + 1, py) !== 4 || codeAt(px, py - 1) !== 4 || codeAt(px, py + 1) !== 4) { lg.fillStyle = rgb(C.cobalt); lg.beginPath(); lg.arc(px, py, 1.6, 0, 7); lg.fill(); }
    else if (r() < 0.004) { const t = Tat(px, py), L = clamp(PXU / t * 0.8, 4, 18); stroke(M, [[px - L / 2, py], [px, py - 0.6], [px + L / 2, py]], 2.2, 1.2, GLAZE, 0.85); }
  }
  composite(lc, 'multiply', 0.8, 0.6);
}
// ================================================================= 7. CONTOURS (freehand manganese silhouettes)
{
  const [cc, cg] = layer();
  const terrG = (i) => GT[i] > 0 && inLand(GT[i], GX[i], GY[i]);
  for (let gy = 1; gy < GH - 1; gy++) for (let gx = 1; gx < GW - 1; gx++) {
    const i = gy * GW + gx; if (!terrG(i)) continue; const t = GT[i];
    let edge = 0;
    for (const o of [-GW, -1, 1]) { const j = i + o; if (!terrG(j)) edge = Math.max(edge, 1.3); else if (GT[j] > t * 1.045) edge = Math.max(edge, clamp(Math.log(GT[j] / t) * 11, 0.5, 1.2)); }
    if (!edge) continue;
    const w = (2.2 + 3.0 * fbm(gx / 30, gy / 30, 2, 13)) * edge * (t < 500 ? 1.35 : 1.05);
    const col = mix(C.mang, C.cobalt, smooth(350, 1400, t) * 0.55);
    cg.fillStyle = rgb(col); cg.beginPath(); cg.arc(gx * 2 + 1, gy * 2 + 1, w, 0, 7); cg.fill();
  }
  composite(cc, 'multiply', 1, 0.6);
}
// ================================================================= 8. OBJECTS: villages, forests, flocks
const places = JSON.parse(fs.readFileSync(new URL('../../../public/data/places.geojson', import.meta.url))).features;
const objs = [];
const villageZones = [];
const rP = rng(101);
for (const f of places) {
  const p = f.properties; const [lx, ly] = ll2px(...f.geometry.coordinates); const X = lx + PAD, Y = ly + PAD;
  const sc = toScreen(X, Y, zAt(X, Y)); f._s = sc; f._alt = Math.round(hAt(X, Y)); f._vis = visible(sc[0], sc[1], sc[2], 0.03);
  if (!f._vis || p.kind === 'isolated_dwelling') continue;
  const n = p.kind === 'town' ? 16 : p.priority >= 3 ? 9 : p.kind === 'village' ? 4 : p.kind === 'neighbourhood' ? 1 : 2;
  const hw = clamp(PXU / sc[2] * 2.0, 11, 36) * (p.kind === 'town' ? 1.15 : p.kind === 'hamlet' || p.kind === 'neighbourhood' ? 0.85 : 1); // house width in px
  const spread = hw * (0.35 + Math.sqrt(n) * 0.5);
  villageZones.push([sc[0], sc[1], spread * 1.25]);
  const houses = [];
  for (let k = 0; k < n; k++) { const a = rP() * Math.PI * 2, rr = Math.sqrt(rP()) * spread; houses.push([sc[0] + Math.cos(a) * rr, sc[1] + Math.sin(a) * rr * 0.55, hw * (0.75 + rP() * 0.45)]); }
  if (p.kind !== 'hamlet' && p.kind !== 'neighbourhood') houses.push([sc[0] + (rP() - 0.5) * hw, sc[1] - hw * 0.2, hw * (p.kind === 'town' ? 1.25 : 1), 'church']);
  for (const h of houses) objs.push({ t: sc[2] - (h[1] - sc[1]) * 0.01, kind: h[3] || 'house', x: h[0], y: h[1], s: h[2], seed: (rP() * 1e6) | 0 });
}
const nearVillage = (x, y) => villageZones.some(([vx, vy, vr]) => (x - vx) ** 2 + ((y - vy) * 1.6) ** 2 < vr * vr);
// forests
{
  const r = rng(3);
  for (let gy = 0; gy < PH; gy += 3) for (let gx = 0; gx < PW; gx += 3) {
    const px = gx + r() * 3, py = gy + r() * 3; if (codeAt(px, py) !== 2) continue;
    const t = Tat(px, py); const rad = clamp(PXU / t * 1.5, 6.5, 22); const sp = rad * 2.9;
    if (r() > (9 / (sp * sp))) continue; if (nearVillage(px, py)) continue;
    const n = 3 + ((r() * 5) | 0), band = bandAt(px, py);
    objs.push({ t: t + 0.002, kind: 'clump', x: px, y: py + rad * 0.35, s: rad * (1.2 + n * 0.18), band, seed: (r() * 1e6) | 0 });
    for (let q = 0; q < n; q++) { const ox = (r() - 0.5) * rad * 2.4, oy = (r() - 0.5) * rad * 1.1; if (codeAt(px + ox, py + oy) !== 2) continue; objs.push({ t: t - oy * 0.001, kind: 'fir', x: px + ox, y: py + oy, s: rad * (0.72 + r() * 0.45), band, seed: (r() * 1e6) | 0 }); }
  }
  // lone trees along hedgerows on the plain
  for (let k = 0; k < 900; k++) { const px = r() * PW, py = r() * PH; const c = codeAt(px, py); if (c !== 5 && c !== 1) continue; const t = Tat(px, py); if (t > 900) continue; if (nearVillage(px, py)) continue; objs.push({ t, kind: 'round', x: px, y: py, s: clamp(PXU / t * 1.1, 5, 16), band: bandAt(px, py), seed: (r() * 1e6) | 0 }); }
  // flocks of sheep, cows, haystacks
  let flocks = 0, herds = 0, hay = 0;
  for (let k = 0; k < 40000 && (flocks < 22 || herds < 12 || hay < 26); k++) {
    const px = r() * PW, py = PH * 0.3 + r() * PH * 0.7; const c = codeAt(px, py); if (!(c === 1 || c === 7 || c === 5)) continue;
    const t = Tat(px, py); if (t > 760 || nearVillage(px, py)) continue; const s = clamp(PXU / t * 0.55, 5, 13);
    if (c === 5 && hay < 26) { hay++; objs.push({ t, kind: 'hay', x: px, y: py, s: s * 1.3, seed: k }); continue; }
    if (c === 5 && herds < 12) { herds++; const n = 2 + (r() * 4 | 0); for (let q = 0; q < n; q++) objs.push({ t: t - q * 0.01, kind: 'cow', x: px + (r() - 0.5) * s * 9, y: py + (r() - 0.5) * s * 4, s: s * 1.25, seed: k * 7 + q }); continue; }
    if (c !== 5 && flocks < 22 && bandAt(px, py) > 0.5) { flocks++; const n = 5 + (r() * 8 | 0); for (let q = 0; q < n; q++) objs.push({ t: t - q * 0.001, kind: 'sheep', x: px + (r() - 0.5) * s * 7, y: py + (r() - 0.5) * s * 3, s, seed: k * 13 + q }); if (s > 7 && r() < 0.6) objs.push({ t, kind: 'shepherd', x: px + s * 7, y: py + s, s, seed: k }); }
  }
}
objs.sort((a, b) => b.t - a.t || a.y - b.y);
console.log('objects', objs.length);
// drawing helpers
const ML = (g, w, a = 0.85) => { g.strokeStyle = rgb(C.mang, a); g.lineWidth = w; g.lineJoin = 'round'; g.lineCap = 'round'; };
const G = M;
function poly(g, pts, fill, line, lw) { g.beginPath(); pts.forEach((p, k) => k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); if (fill) { g.fillStyle = fill; g.fill(); } if (line) { ML(g, lw); g.stroke(); } }
for (const o of objs) {
  const { x, y, s } = o; const r = rng(o.seed); const t = o.t;
  if (o.kind === 'clump') {
    blob(G, x + s * 0.25, y, s * 1.15, s * 0.42, atm(mix(C.green, C.cobalt, 0.65), t), 0.55, 0, o.seed);
  } else if (o.kind === 'dab') {
    const lit = o.band > 0.74, sh = o.band < 0.5;
    blob(G, x + s * 0.35, y + s * 0.3, s * 1.0, s * 0.85, atm(mix(C.green, C.cobalt, 0.55), t), 0.75, 0, o.seed);
    blob(G, x, y, s * 0.95, s * 0.8, atm(sh ? mix(C.green, C.cobalt, 0.3) : C.green, t), 0.85, 0, o.seed + 1);
    if (!sh && r() < 0.8) blob(G, x - s * 0.35, y - s * 0.3, s * 0.45, s * 0.38, atm(lit ? hex('#a9c752') : hex('#6fa65a'), t), 0.85, 0, o.seed + 2);
  } else if (o.kind === 'fir') {
    const h = s * 2.6, w = s * 1.1; const sh = o.band < 0.5;
    const base = atm(sh ? mix(hex('#1f7a4a'), C.cobalt, 0.3) : hex('#1f7a4a'), t), dark = atm(mix(C.green, C.cobalt, 0.7), t), hi = atm(sh ? hex('#4fa05a') : hex('#a6cf3e'), t);
    G.fillStyle = rgb(C.mang, 0.8); G.fillRect(x - s * 0.08, y - s * 0.1, s * 0.16, s * 0.45);
    const tiers = s > 9 ? 4 : 3; const outline = [];
    for (let k = 0; k < tiers; k++) { const u0 = k / tiers, u1 = (k + 1.3) / tiers; const yb = y - h * u0 * 0.85, yt = y - h * Math.min(1, u1 * 0.85 + 0.05); const ww = w * (1 - u0 * 0.78) * (0.9 + r() * 0.2); outline.push([[x - ww, yb], [x, yt], [x + ww, yb + s * 0.1]]); }
    for (const tri of outline) poly(G, [[tri[0][0], tri[0][1]], [tri[1][0], tri[1][1]], [tri[2][0], tri[2][1]], [x, tri[0][1] + s * 0.18]], rgb(base, 0.97), 1, Math.max(1.3, s * 0.12));
    for (const tri of outline) poly(G, [[x + s * 0.05, tri[1][1] + s * 0.3], [tri[2][0], tri[2][1]], [x + s * 0.1, tri[0][1] + s * 0.18]], rgb(dark, 0.7), 0);
    for (const tri of outline) if (r() < 0.8) blob(G, x - w * 0.35 * (tri[0][0] < x ? 1 : 0) - s * 0.15, tri[0][1] - s * 0.25, s * 0.35, s * 0.16, hi, 0.9, -0.2, o.seed + 5);
  } else if (o.kind === 'round') {
    G.fillStyle = rgb(C.mang, 0.75); G.fillRect(x - s * 0.1, y - s * 0.2, s * 0.2, s * 0.9);
    blob(G, x + s * 0.3, y - s * 0.75, s * 0.95, s * 0.85, atm(mix(C.green, C.cobalt, 0.5), t), 0.8, 0, o.seed);
    blob(G, x, y - s * 0.95, s * 0.9, s * 0.8, atm(hex('#4f9a4e'), t), 0.9, 0, o.seed + 1);
    blob(G, x - s * 0.3, y - s * 1.2, s * 0.45, s * 0.35, atm(hex('#a6c952'), t), 0.9, 0, o.seed + 2);
  } else if (o.kind === 'house' || o.kind === 'church') {
    const w = s, wh = s * 0.62, sd = s * 0.42, lw = Math.max(0.9, s * 0.09);
    const wall = atm(hex('#f5ecd6'), t), side = atm(hex('#d9c3b0'), t), roof = atm(C.iron, t), roofD = atm(mix(C.iron, C.mang, 0.4), t);
    if (o.kind === 'church') {
      const tw = s * 0.5, th = s * 1.9; // nave
      poly(G, [[x - w * 0.6, y], [x + w * 0.5, y], [x + w * 0.5, y - wh], [x - w * 0.6, y - wh]], rgb(wall), 1, lw);
      poly(G, [[x - w * 0.68, y - wh], [x + w * 0.58, y - wh], [x + w * 0.45, y - wh - s * 0.42], [x - w * 0.55, y - wh - s * 0.42]], rgb(roof), 1, lw);
      poly(G, [[x + w * 0.5, y], [x + w * 0.5 + tw, y - s * 0.15], [x + w * 0.5 + tw, y - th], [x + w * 0.5, y - th + s * 0.05]], rgb(wall), 1, lw);
      poly(G, [[x + w * 0.42, y - th + s * 0.05], [x + w * 0.5 + tw * 1.08, y - th], [x + w * 0.5 + tw * 0.5, y - th - s * 0.7]], rgb(roof), 1, lw);
      G.fillStyle = rgb(C.mang, 0.9); G.fillRect(x + w * 0.5 + tw * 0.32, y - th + s * 0.25, tw * 0.36, s * 0.3);
    } else {
      poly(G, [[x - w / 2, y], [x + w / 2, y], [x + w / 2, y - wh], [x - w / 2, y - wh]], rgb(wall), 1, lw);
      poly(G, [[x + w / 2, y], [x + w / 2 + sd, y - sd * 0.45], [x + w / 2 + sd, y - wh - sd * 0.45], [x + w / 2, y - wh]], rgb(side), 1, lw);
      poly(G, [[x - w / 2 - s * 0.06, y - wh], [x + w / 2 + s * 0.06, y - wh], [x + w / 2 + sd + s * 0.04, y - wh - sd * 0.45 - s * 0.32], [x - w / 2 + sd * 0.7, y - wh - sd * 0.45 - s * 0.38]], rgb(r() < 0.75 ? roof : roofD), 1, lw);
      if (s > 7) { G.fillStyle = rgb(C.mang, 0.8); G.fillRect(x - w * 0.22, y - wh * 0.62, s * 0.14, s * 0.16); G.fillRect(x + w * 0.1, y - wh * 0.62, s * 0.14, s * 0.16); }
    }
  } else if (o.kind === 'sheep') {
    const lw = Math.max(0.7, s * 0.14);
    blob(G, x + s * 0.2, y + s * 0.35, s * 0.9, s * 0.25, mix(C.green, C.cobalt, 0.5), 0.35, 0, o.seed);
    G.fillStyle = rgb(GLAZE); G.beginPath(); G.ellipse(x, y, s * 0.75, s * 0.48, 0, 0, 7); G.fill(); ML(G, lw, 0.8); G.stroke();
    G.fillStyle = rgb(C.mang); G.beginPath(); G.ellipse(x + (r() < 0.5 ? -1 : 1) * s * 0.72, y - s * 0.12, s * 0.22, s * 0.18, 0, 0, 7); G.fill();
  } else if (o.kind === 'cow') {
    const lw = Math.max(0.7, s * 0.12), dir = r() < 0.5 ? -1 : 1;
    G.fillStyle = rgb(C.mang); G.fillRect(x - s * 0.55, y, s * 0.12, s * 0.35); G.fillRect(x + s * 0.43, y, s * 0.12, s * 0.35);
    G.fillStyle = rgb(r() < 0.5 ? hex('#b86a34') : hex('#d8a46a')); G.beginPath(); G.ellipse(x, y - s * 0.12, s * 0.75, s * 0.38, 0, 0, 7); G.fill(); ML(G, lw); G.stroke();
    G.fillStyle = rgb(GLAZE, 0.9); G.beginPath(); G.ellipse(x - s * 0.15, y - s * 0.15, s * 0.22, s * 0.16, 0.4, 0, 7); G.fill();
    G.fillStyle = rgb(hex('#9a5530')); G.beginPath(); G.ellipse(x + dir * s * 0.82, y - s * 0.3, s * 0.24, s * 0.2, 0, 0, 7); G.fill(); ML(G, lw); G.stroke();
  } else if (o.kind === 'hay') {
    G.fillStyle = rgb(atm(C.yellow, t)); G.beginPath(); G.moveTo(x - s * 0.6, y); G.quadraticCurveTo(x - s * 0.5, y - s * 1.0, x, y - s * 1.05); G.quadraticCurveTo(x + s * 0.5, y - s * 1.0, x + s * 0.6, y); G.closePath(); G.fill(); ML(G, Math.max(0.7, s * 0.1)); G.stroke();
    G.fillStyle = rgb(C.iron, 0.5); G.beginPath(); G.ellipse(x + s * 0.2, y - s * 0.35, s * 0.25, s * 0.35, 0, 0, 7); G.fill();
  } else if (o.kind === 'shepherd') {
    G.fillStyle = rgb(C.cobalt); poly(G, [[x - s * 0.35, y], [x + s * 0.35, y], [x + s * 0.18, y - s * 1.3], [x - s * 0.18, y - s * 1.3]], rgb(C.cobalt), 1, Math.max(0.6, s * 0.1));
    G.fillStyle = rgb(hex('#f0c9a0')); G.beginPath(); G.arc(x, y - s * 1.55, s * 0.28, 0, 7); G.fill();
    G.fillStyle = rgb(C.iron); G.beginPath(); G.arc(x, y - s * 1.72, s * 0.24, Math.PI, 0); G.fill();
    ML(G, Math.max(0.7, s * 0.12)); G.beginPath(); G.moveTo(x + s * 0.5, y + s * 0.1); G.lineTo(x + s * 0.55, y - s * 1.9); G.arc(x + s * 0.4, y - s * 1.9, s * 0.15, 0, Math.PI, true); G.stroke();
  }
}
// ================================================================= 9. FOREGROUND REPOUSSOIR + BIRDS
{
  const r = rng(404);
  // birds
  for (let k = 0; k < 9; k++) {
    const bx = PW * (0.15 + r() * 0.7), by = PH * 0.05 + r() * rimMid * 0.6, bs = 10 + r() * 12;
    M.strokeStyle = rgb(C.mang, 0.85); M.lineWidth = 3; M.lineCap = 'round'; M.beginPath();
    M.moveTo(bx - bs, by - bs * 0.2); M.quadraticCurveTo(bx - bs * 0.45, by - bs * 0.6, bx, by); M.quadraticCurveTo(bx + bs * 0.45, by - bs * 0.6, bx + bs, by - bs * 0.25); M.stroke();
  }
  // grassy bank along the bottom
  const bank = (x) => PH - 150 - 55 * Math.sin(x / PW * Math.PI * 1.3 + 0.4) - 25 * Math.sin(x / 140 + 1) - (fbm(x / 90, 3, 3, 8) - 0.5) * 50;
  M.save(); M.beginPath(); M.moveTo(0, PH); for (let x = 0; x <= PW; x += 8) M.lineTo(x, bank(x)); M.lineTo(PW, PH); M.closePath();
  const gb = M.createLinearGradient(0, PH - 260, 0, PH); gb.addColorStop(0, rgb(hex('#c3d867'))); gb.addColorStop(1, rgb(hex('#8dbb5c')));
  M.fillStyle = gb; M.fill(); M.clip();
  for (let k = 0; k < 900; k++) { const x = r() * PW, y = bank(x) + 10 + r() * 200; const l = 14 + r() * 22; stroke(M, [[x, y], [x + (r() - 0.5) * 6, y - l * 0.5], [x + (r() - 0.5) * 10, y - l]], 4, 1.5, r() < 0.7 ? C.green : mix(C.green, C.cobalt, 0.5), 0.35 + r() * 0.3); }
  for (let k = 0; k < 260; k++) { const x = r() * PW, y = bank(x) + 14 + r() * 180; const fc = [C.yellow, C.iron, GLAZE, C.cobaltW][(r() * 4) | 0]; for (let q = 0; q < 5; q++) blob(M, x + Math.cos(q * 1.26) * 5, y + Math.sin(q * 1.26) * 4, 4, 3, fc, 0.95, q, k * 5 + q); blob(M, x, y, 2.5, 2.5, C.yellow, 1, 0, k); }
  M.restore();
  M.strokeStyle = rgb(C.mang, 0.85); M.lineWidth = 4; M.lineJoin = 'round'; M.beginPath(); for (let x = 0; x <= PW; x += 8) { const y = bank(x) + Math.sin(x * 0.07) * 1.2; x ? M.lineTo(x, y) : M.moveTo(x, y); } M.stroke();
  // a flock and its shepherd on the bank
  const sheep = (x, y, s, flip) => { blob(M, x + s * 0.2, y + s * 0.45, s * 0.9, s * 0.22, mix(C.green, C.cobalt, 0.5), 0.35, 0, x | 0);
    M.fillStyle = rgb(C.mang); M.fillRect(x - s * 0.45, y + s * 0.15, s * 0.12, s * 0.4); M.fillRect(x + s * 0.3, y + s * 0.15, s * 0.12, s * 0.4);
    M.fillStyle = rgb(GLAZE); M.beginPath(); for (let q = 0; q < 7; q++) { const a = q / 7 * Math.PI * 2; M.moveTo(x + Math.cos(a) * s * 0.5 + s * 0.28, y + Math.sin(a) * s * 0.3); M.arc(x + Math.cos(a) * s * 0.5, y + Math.sin(a) * s * 0.3, s * 0.28, 0, 7); } M.fill();
    M.fillStyle = rgb(mix(C.cobaltW, GLAZE, 0.4)); M.beginPath(); M.ellipse(x + s * 0.1, y + s * 0.12, s * 0.55, s * 0.2, 0, 0, 7); M.fill();
    ML(M, 2.2, 0.8); M.beginPath(); M.ellipse(x, y, s * 0.78, s * 0.5, 0, 0, 7); M.stroke();
    M.fillStyle = rgb(C.mang); M.beginPath(); M.ellipse(x + flip * s * 0.78, y - s * 0.18, s * 0.25, s * 0.19, flip * 0.3, 0, 7); M.fill(); };
  const flock = [[0.36, 40], [0.41, 18], [0.45, 46], [0.49, 22], [0.53, 50], [0.39, 70], [0.47, 74], [0.56, 30], [0.33, 62]];
  for (const [fx, dy] of flock) { const x = PW * fx; sheep(x, bank(x) + 60 + dy, 30 + r() * 6, r() < 0.5 ? -1 : 1); }
  { // shepherd
    const x = PW * 0.62, y = bank(PW * 0.62) + 120, s = 46;
    blob(M, x + 10, y + 4, 38, 9, mix(C.green, C.cobalt, 0.5), 0.35, 0, 3);
    poly(M, [[x - s * 0.42, y], [x + s * 0.42, y], [x + s * 0.22, y - s * 1.35], [x - s * 0.22, y - s * 1.35]], rgb(C.cobalt), 1, 2.4);
    poly(M, [[x - s * 0.28, y - s * 1.3], [x + s * 0.3, y - s * 1.3], [x + s * 0.2, y - s * 0.75], [x - s * 0.2, y - s * 0.75]], rgb(C.iron), 1, 2);
    M.fillStyle = rgb(hex('#f2cfa6')); M.beginPath(); M.arc(x, y - s * 1.6, s * 0.26, 0, 7); M.fill(); ML(M, 2); M.stroke();
    M.fillStyle = rgb(C.iron); M.beginPath(); M.ellipse(x, y - s * 1.8, s * 0.3, s * 0.14, -0.2, Math.PI, 0); M.fill(); ML(M, 2); M.stroke();
    ML(M, 4, 0.95); M.beginPath(); M.moveTo(x + s * 0.55, y + 6); M.lineTo(x + s * 0.62, y - s * 2.1); M.arc(x + s * 0.45, y - s * 2.1, s * 0.17, 0, Math.PI, true); M.stroke();
  }
  // big firs framing both corners
  function bigFir(x, y, h, seed) {
    const rr = rng(seed), w = h * 0.3;
    M.fillStyle = rgb(C.mang, 0.9); M.fillRect(x - h * 0.02, y - h * 0.12, h * 0.04, h * 0.14);
    const tiers = 9;
    for (let k = 0; k < tiers; k++) {
      const u = k / tiers, yb = y - h * 0.1 - u * h * 0.82, ww = w * (1 - u * 0.86) * (0.92 + rr() * 0.16), th = h * 0.16 * (1 - u * 0.4);
      const pts = [[x - ww, yb + th * 0.1], [x - ww * 0.55, yb - th * 0.25], [x, yb - th], [x + ww * 0.55, yb - th * 0.25], [x + ww, yb + th * 0.15], [x + ww * 0.3, yb - th * 0.05], [x, yb + th * 0.05], [x - ww * 0.35, yb - th * 0.02]];
      poly(M, pts, rgb(C.green, 0.97), 1, 3);
      poly(M, [[x + ww * 0.05, yb - th * 0.8], [x + ww * 0.55, yb - th * 0.25], [x + ww, yb + th * 0.15], [x + ww * 0.3, yb - th * 0.05]], rgb(mix(C.green, C.cobalt, 0.6), 0.85), 0);
      for (let q = 0; q < 3; q++) blob(M, x - ww * (0.2 + rr() * 0.55), yb - th * (0.1 + rr() * 0.4), h * 0.025, h * 0.012, hex('#a9c752'), 0.9, -0.3, seed * 31 + k * 3 + q);
    }
    poly(M, [[x - w * 0.12, y - h * 0.9], [x, y - h * 1.02], [x + w * 0.12, y - h * 0.9]], rgb(C.green), 1, 3);
  }
  bigFir(PW * 0.06, PH - 40, 760, 1); bigFir(PW * 0.17, PH - 10, 560, 2); bigFir(-PW * 0.02, PH + 30, 600, 3);
  bigFir(PW * 0.93, PH - 30, 820, 4); bigFir(PW * 0.82, PH - 5, 520, 5); bigFir(PW * 1.02, PH + 20, 640, 6);
}
{ // a touch more pigment saturation, as fired colours come out of the kiln
  const id = M.getImageData(0, 0, PW, PH), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const g = (d[i] + d[i + 1] + d[i + 2]) / 3; for (let c = 0; c < 3; c++) d[i + c] = Math.max(0, Math.min(255, g + (d[i + c] - g) * 1.2)); }
  M.putImageData(id, 0, 0);
}
fs.writeFileSync(dir + '/painting.png', await main.encode('png'));
// ================================================================= 9. place anchors for the runtime
const out = [];
for (const f of places) { const p = f.properties; const desc = (p.description || '').split(/(?<=\.)\s/)[0]; out.push({ n: p.name, k: p.kind, p: p.priority, a: p.altitude ?? f._alt, x: +(f._s[0]).toFixed(1), y: +(f._s[1]).toFixed(1), d: +(f._s[2]).toFixed(1), v: f._vis ? 1 : 0, s: p.sector, m: p.municipality, t: desc }); }
fs.writeFileSync(dir + '/places.json', JSON.stringify(out));
console.log('visible places', out.filter(o => o.v).length, 'of', out.length);
