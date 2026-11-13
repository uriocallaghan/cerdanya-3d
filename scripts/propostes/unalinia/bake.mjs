// «Una sola línia» — offline bake. Run from the repo root:
//   node scripts/propostes/unalinia/bake.mjs [debugDir]
// Produces public/propostes/unalinia/line.bin + line.json
import fs from 'node:fs';
import { renderGBuffer } from './render.mjs';
import { buildGround, riverLines } from './ground.mjs';
import { buildFields, skyFields, ss } from './fields.mjs';
import { lngLatToPx, savePng } from './lib.mjs';
import { stipple, tour, rng } from './tsp.mjs';
import * as GL from './glyphs.mjs';

const DBG = process.argv[2];
const OUT = 'public/propostes/unalinia';
const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);

export const CAM = { target: [1.875, 42.43], targetZ: 1150, az: 58, pitch: 36, dist: 1100, focal: 2020, cy: 0.53, dx: 40 };
const SUN = { az: 150, el: 38 };
const INKS = ['green', 'blue', 'red', 'ochre', 'violet'];
const TARGET = { green: 12500, blue: 6000, red: 3000, ochre: 6500, violet: 6500 };

const g = await renderGBuffer(CAM);
const { W, H } = g;
let bx0 = W, bx1 = 0, by0 = H, by1 = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g.depth[y * W + x] < Infinity) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); by0 = Math.min(by0, y); by1 = Math.max(by1, y); }
log('gbuffer', W, H, 'terrain bbox', bx0, by0, bx1, by1);

const gr = await buildGround();
log('ground');
const F = buildFields(g, gr, { sunAz: SUN.az, sunEl: SUN.el });
log('fields');
const rand = rng(20261113);
const unit = (zc) => 1150 / zc; // perspective size factor (≈1 at Puigcerdà)
const proj = (gx, gy) => { const e = g.sample(gr.elev, gx, gy); return g.project(gx, gy, e * g.zs, [0, 0, 0]); };
const visibleAt = (p, gx, gy) => { const x = Math.round(p[0]), y = Math.round(p[1]); if (x < 0 || y < 0 || x >= W || y >= H) return false; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const k = (y + dy) * W + x + dx; if (k >= 0 && k < W * H && g.depth[k] < Infinity && Math.hypot(g.gxB[k] - gx, g.gyB[k] - gy) < 2.5) return true; } return false; };
const visible = (p) => { const x = Math.round(p[0]), y = Math.round(p[1]); if (x < 0 || y < 0 || x >= W || y >= H) return false; let best = Infinity; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && yy < H && xx >= 0 && xx < W) best = Math.min(best, g.depth[yy * W + xx]); } return best < Infinity && p[2] <= best * 1.015 + 2; };

// ── places ───────────────────────────────────────────────────────────────
const placesRaw = JSON.parse(fs.readFileSync('public/data/places.geojson', 'utf8')).features;
const places = [];
for (const f of placesRaw) {
  const [gx, gy] = lngLatToPx(...f.geometry.coordinates);
  const p = proj(gx, gy);
  if (!visibleAt(p, gx, gy)) continue;
  const pr = f.properties;
  const alt = pr.altitude ?? Math.round(g.sample(gr.elev, gx, gy) / 5) * 5;
  const desc = (pr.description || '').split(/(?<=\.)\s/)[0];
  places.push({ name: pr.name, pri: pr.priority, alt, desc, x: p[0], y: p[1], zc: p[2], kind: pr.kind });
}
log('places visible', places.length, '/', placesRaw.length);

// clear and tint around villages so the little houses read
for (const pl of places) {
  const u = unit(pl.zc), rr = (pl.pri >= 4 ? 34 : pl.pri === 3 ? 20 : pl.pri === 2 ? 13 : 7) * u;
  for (let y = Math.floor(pl.y - rr * 1.2); y <= pl.y + rr * 0.6; y++) for (let x = Math.floor(pl.x - rr * 1.4); x <= pl.x + rr * 1.4; x++) {
    if (x < 0 || y < 0 || x >= W || y >= H) continue;
    const d = Math.hypot((x - pl.x) / 1.4, (y - pl.y + rr * 0.3) / 0.9) / rr; if (d >= 1) continue;
    const k = y * W + x, f = ss(1, 0.5, d);
    for (const ink of ['green', 'violet', 'ochre', 'blue']) F[ink][k] *= 1 - 0.75 * f;
    F.red[k] = Math.max(F.red[k] * (1 - f), 0.12 * f);
  }
}

// ── sky: sun and clouds ───────────────────────────────────────────────────
const horizonAt = (x) => { for (let y = 0; y < H; y++) if (F.terr[y * W + Math.round(Math.min(W - 1, Math.max(0, x)))]) return y; return by0 + 60; };
const sun = [1060, 205, 40];
function cumulus(cx, base, cw, ch) {
  const puffs = [];
  const n = 7;
  for (let i = 0; i < n; i++) { const u = i / (n - 1) - 0.5; const r = cw * (0.13 + 0.05 * rand()) * (1 - Math.abs(u) * 0.7); puffs.push([cx + u * cw * 0.9, base - r * 0.7, r]); }
  for (let i = 0; i < 4; i++) { const u = (i / 3 - 0.5) * 0.6; const r = cw * (0.15 + 0.05 * rand()); puffs.push([cx + u * cw + (rand() - 0.5) * cw * 0.08, base - ch * 0.45 - rand() * ch * 0.1, r]); }
  for (let i = 0; i < 3; i++) { const u = (i / 2 - 0.5) * 0.4; const r = cw * (0.14 + 0.04 * rand()); puffs.push([cx + u * cw + (rand() - 0.5) * cw * 0.06, base - ch * 0.78 + r * 0.6, r]); }
  let x0 = Infinity, x1 = -Infinity, top = Infinity;
  for (const [px, py, pr] of puffs) { x0 = Math.min(x0, px - pr); x1 = Math.max(x1, px + pr); top = Math.min(top, py - pr); }
  return { puffs, base, x0, x1, top };
}
const clouds = [
  cumulus(330, horizonAt(330) + 12, 380, 330),
  cumulus(820, horizonAt(820) + 30, 300, 250),
  cumulus(1205, 395, 210, 150),
  cumulus(120, 230, 160, 90),
  cumulus(640, 150, 150, 70),
];
const SK = skyFields(F, W, H, clouds, sun);
log('sky');

// ── glyphs ────────────────────────────────────────────────────────────────
const glyphs = { green: [], blue: [], red: [], ochre: [], violet: [] };
// villages (red)
for (const pl of places) {
  const u = unit(pl.zc);
  let pts;
  if (pl.pri >= 4) pts = GL.puigcerda(pl.x, pl.y, 8.5 * u, rand);
  else pts = GL.village(pl.x, pl.y, (pl.pri >= 3 ? 7 : pl.pri === 2 ? 6 : 4.2) * u, pl.pri >= 3 ? 6 : pl.pri === 2 ? 3 : 1, pl.pri >= 2, rand);
  glyphs.red.push({ pts, place: pl.name });
}
// sun (ochre) and clouds (blue loops)
glyphs.ochre.push({ pts: GL.sunGlyph(sun[0], sun[1], sun[2]) });
for (const c of clouds) {
  const m = new Uint8Array(W * H);
  for (let y = Math.max(0, Math.floor(c.top)); y <= Math.min(H - 1, c.base); y++) for (let x = Math.max(0, Math.floor(c.x0)); x <= Math.min(W - 1, c.x1); x++) {
    const k = y * W + x; if (SK.cloudMask[k] && !F.terr[k]) for (const [px, py, pr] of c.puffs) if (Math.hypot(x - px, y - py) < pr) { m[k] = 1; break; }
  }
  const cs = GL.contours(m, W, H, 2).sort((a, b) => b.length - a.length);
  if (!cs.length) continue;
  const pl = GL.resample(GL.chaikin(cs[0], 2), 15, true);
  pl.push(pl[0]);
  const lobes = [];
  for (let pi = 0; pi < c.puffs.length; pi++) {
    const [px, py, pr] = c.puffs[pi];
    let run = [], best = [];
    for (let a = 190; a <= 350; a += 6) {
      const th = (a * Math.PI) / 180, x = px + Math.cos(th) * pr, y = py + Math.sin(th) * pr;
      const inside = c.puffs.some(([qx, qy, qr], qi) => qi !== pi && Math.hypot(x - qx, y - qy) < qr - 4) && !F.terr[Math.round(y) * W + Math.round(x)];
      if (inside) { run.push([x, y]); if (run.length > best.length) best = run.slice(); } else run = [];
    }
    if (best.length >= 4) lobes.push(best);
  }
  lobes.sort((a, b) => b.length - a.length);
  const all = pl.map(([x, y]) => [x, y, y > c.base - 6 ? 0 : 1]);
  // splice up to four lobe arcs into the outline at their nearest outline point, there and back
  for (const arc0 of lobes.slice(0, 0)) {
    const arc = arc0.slice(Math.floor(arc0.length * 0.25));
    let bi = 0, bd = Infinity;
    all.forEach(([x, y], i) => { const d = Math.hypot(x - arc[0][0], y - arc[0][1]); if (d < bd) { bd = d; bi = i; } });
    const back = arc.slice().reverse().map(([x, y]) => [x + 0.4, y + 0.5, 0]);
    all.splice(bi + 1, 0, ...arc.map(([x, y]) => [x, y, 0]), ...back, [all[bi][0], all[bi][1], 0]);
  }
  glyphs.blue.push({ pts: all });
}
// rivers (blue): visible runs, drawn there-and-back as two banks
const rivers = riverLines(gr, 5000);
const deep = (gx, gy) => { // keep rivers off the territory outline (DEM edge artefacts run along it)
  const x = Math.round(gx), y = Math.round(gy);
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) if (!gr.inside[(y + dy) * gr.GW + x + dx]) return false;
  return true;
};
let nRiv = 0;
for (const rv of rivers) {
  const main = rv.acc > 100000;
  const runs = []; let cur = [];
  for (const [gx, gy] of rv.pts) {
    const p = proj(gx, gy);
    if (visibleAt(p, gx, gy) && deep(gx, gy)) cur.push([p[0], p[1], p[2]]); else { if (cur.length > 4) runs.push(cur); cur = []; }
  }
  if (cur.length > 4) runs.push(cur);
  for (const run of runs) {
    let pl = GL.chaikin(run.map(([x, y]) => [x, y]), 3);
    pl = GL.resample(pl, main ? 5 : 6);
    if (pl.length < (main ? 4 : 6)) continue;
    const zs = run[Math.floor(run.length / 2)][2];
    const off = (main ? 2.1 : 0.6) * unit(zs);
    const there = [], back = [];
    for (let i = 0; i < pl.length; i++) {
      const a = pl[Math.max(0, i - 1)], b = pl[Math.min(pl.length - 1, i + 1)];
      let nx = -(b[1] - a[1]), ny = b[0] - a[0]; const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
      const wob = Math.sin(i * 0.9 + nRiv) * 0.25 * off;
      there.push([pl[i][0] + nx * (off + wob), pl[i][1] + ny * (off + wob), 0]);
      back.push([pl[i][0] - nx * (off - wob), pl[i][1] - ny * (off - wob), 0]);
    }
    back.reverse();
    there[there.length - 1][2] = 2; back[0][2] = 2;
    const pts = [...there, ...back];
    if (main) { // the Segre gets a ribbon of four strokes
      const inner = (arr, f) => arr.map(([x, y, fl], i) => { const c = pl[i]; return [c[0] + (x - c[0]) * f, c[1] + (y - c[1]) * f, fl]; });
      pts.push(...inner(there, 0.35), ...inner(back.slice().reverse(), 0.35).reverse());
    }
    glyphs.blue.push({ pts, river: true });
    nRiv++;
    if (main) { // a third flowing stroke down the middle of the Segre
      // (kept inside the same glyph: it ends where it began)
    }
  }
}
log('rivers', nRiv);

// sheep flocks (violet) on sunny high pastures
const flocks = [];
for (let t = 0; t < 40000 && flocks.length < 9; t++) {
  const x = 80 + rand() * (W - 160), y = by0 + rand() * (by1 - by0); const k = Math.round(y) * W + Math.round(x);
  if (!F.terr[k]) continue;
  const I = F.info;
  if (I.forest[k] > 0.12 || I.light[k] < 0.55 || I.fog[k] > 0.55 || I.elev[k] < 1500 || I.elev[k] > 2450) continue;
  if (flocks.some(([fx, fy]) => Math.hypot(fx - x, fy - y) < 120)) continue;
  if (places.some((p) => Math.hypot(p.x - x, p.y - y) < 40)) continue;
  flocks.push([x, y, g.depth[k]]);
}
for (const [fx, fy, zc] of flocks) {
  const u = unit(zc), n = 3 + Math.floor(rand() * 4);
  const pts = []; const dir = rand() < 0.5 ? -1 : 1;
  const spots = [];
  for (let i = 0; i < n; i++) spots.push([fx + (rand() - 0.5) * 60 * u, fy + (rand() - 0.5) * 20 * u]);
  spots.sort((a, b) => a[1] - b[1]);
  for (const [sx, sy] of spots) {
    const s = 8.8 * u;
    pts.push(...GL.sheep(sx, sy, s, rand() < 0.75 ? dir : -dir, rand));
    for (let yy = Math.floor(sy - s); yy < sy + s * 0.5; yy++) for (let xx = Math.floor(sx - s); xx < sx + s; xx++) { const k = yy * W + xx; if (k >= 0 && k < W * H) { F.green[k] *= 0.3; F.ochre[k] *= 0.4; F.violet[k] *= 0.3; } }
  }
  glyphs.violet.push({ pts });
}
log('flocks', flocks.length);

// firs (green) along forest edges in the near and middle distance
const firs = [];
for (let t = 0; t < 120000 && firs.length < 190; t++) {
  const x = 40 + rand() * (W - 80), y = by0 + rand() * (by1 - by0); const k = Math.round(y) * W + Math.round(x);
  if (!F.terr[k]) continue;
  const fo = F.info.forest[k]; if (fo < 0.45 || fo > 0.92 || F.info.fog[k] > 0.6) continue;
  const u = unit(g.depth[k]);
  if (firs.some(([fx, fy]) => Math.abs(fx - x) < 13 * u && Math.abs(fy - y) < 16 * u)) continue;
  if (places.some((p) => Math.hypot(p.x - x, p.y - y) < 30)) continue;
  firs.push([x, y, u]);
}
firs.sort((a, b) => a[1] - b[1]);
for (const [x, y, u] of firs) {
  const h = (10 + rand() * 4) * u;
  glyphs.green.push({ pts: GL.fir(x, y, h, rand) });
  for (let yy = Math.floor(y - h); yy < y + 1; yy++) for (let xx = Math.floor(x - h * 0.45); xx < x + h * 0.45; xx++) { const k = yy * W + xx; if (k >= 0 && k < W * H) F.green[k] *= 0.45; }
}
log('firs', firs.length);

// ── stipple + tour per ink ────────────────────────────────────────────────
if (DBG) {
  const img = new Uint8ClampedArray(W * H * 4);
  const C = { green: [35, 134, 74], blue: [47, 116, 208], red: [196, 71, 44], ochre: [224, 162, 28], violet: [106, 79, 176] };
  for (let k = 0; k < W * H; k++) {
    let c = [246, 238, 220];
    for (const ink of INKS) { const a = Math.min(1, F[ink][k]) * 0.85; c = c.map((v, i) => v * (1 - a + a * C[ink][i] / 255)); }
    img.set([...c, 255], k * 4);
  }
  await savePng(DBG + '/paint.png', W, H, img);
}

const QS = 16, OX = 400, OY = 400;
const parts = []; const meta = { W, H, q: QS, ox: OX, oy: OY, inks: [], places: [], cam: CAM };
for (const ink of INKS) {
  const dens = F[ink];
  const { pts: P, s0 } = stipple(dens, W, H, TARGET[ink], rand, { smin: 2.3, smax: ink === 'blue' ? 55 : 70, dmin: 0.025 });
  let PT = P;
  if (ink === 'blue' || ink === 'violet') {
    PT = Float32Array.from(P);
    for (let i = 0; i < PT.length; i += 2) {
      const k = Math.round(P[i + 1]) * W + Math.round(P[i]);
      if (SK.sky[k] || !F.terr[k] || (ink === 'blue' && F.blue[k] > 0.6)) PT[i + 1] *= 2.2;
    }
  }
  const T = tour(PT, ink === 'ochre' ? [sun[0], sun[1]] : null);
  // splice glyphs at nearest tour point
  const n = T.length; const attach = new Map();
  const posOf = new Int32Array(n); for (let i = 0; i < n; i++) posOf[T[i]] = i;
  for (const gl of glyphs[ink]) {
    const [sx, sy] = gl.pts[0]; let bi = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = (P[2 * i] - sx) ** 2 + (P[2 * i + 1] - sy) ** 2; if (d < bd) { bd = d; bi = i; } }
    const at = posOf[bi]; if (!attach.has(at)) attach.set(at, []); attach.get(at).push(gl);
  }
  const X = [], Y = [], FL = [];
  const ranges = [];
  for (let i = 0; i < n; i++) {
    const id = T[i], x = P[2 * id], y = P[2 * id + 1], k = Math.round(y) * W + Math.round(x);
    let fl = 0;
    if (F.terr[k]) {
      if (ink === 'green' && F.info.forest[k] > 0.5 && rand() < 0.9) fl = 1;
      if (ink === 'violet' && dens[k] > 0.42 && rand() < 0.7) fl = 1;
    }
    X.push(x); Y.push(y); FL.push(fl);
    for (const gl of attach.get(i) || []) {
      const st = X.length;
      for (const [gx, gy, gf] of gl.pts) { X.push(gx); Y.push(gy); FL.push(gf); }
      FL[X.length - 1] = 2; FL[st] = 2;
      if (gl.place) ranges.push([gl.place, st, X.length - 1]);
    }
  }
  const m = X.length;
  const buf = Buffer.alloc(m * 5);
  for (let i = 0; i < m; i++) {
    buf.writeUInt16LE(Math.max(0, Math.min(65535, Math.round((X[i] + OX) * QS))), i * 4);
    buf.writeUInt16LE(Math.max(0, Math.min(65535, Math.round((Y[i] + OY) * QS))), i * 4 + 2);
    buf[m * 4 + i] = FL[i];
  }
  const off = parts.reduce((s, b) => s + b.length, 0);
  parts.push(buf);
  meta.inks.push({ name: ink, n: m, off });
  if (ink === 'red') for (const [name, a, b] of ranges) { const pl = places.find((p) => p.name === name); pl.range = [a, b]; }
  log(ink, 'stipples', n, 'with glyphs', m, 's0', s0.toFixed(2));
}
meta.places = places.map((p) => ({ name: p.name, pri: p.pri, alt: p.alt, desc: p.desc, x: +p.x.toFixed(1), y: +p.y.toFixed(1), r: p.range || null }));
meta.terrain = [bx0, by0, bx1, by1];
meta.sun = sun;
fs.writeFileSync(OUT + '/line.bin', Buffer.concat(parts));
fs.writeFileSync(OUT + '/line.json', JSON.stringify(meta));
log('wrote', parts.reduce((s, b) => s + b.length, 0), 'bytes');
