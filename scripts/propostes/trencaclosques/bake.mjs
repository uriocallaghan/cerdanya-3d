// «Trencaclosques» — bakes the painted bird's-eye picture of the Cerdanya that the puzzle is cut from.
// Run from the repo root:  node scripts/propostes/trencaclosques/bake.mjs
// Outputs to public/propostes/trencaclosques/: picture.webp (land + sky, no clouds), clouds.webp (sky band,
// RGBA cumulus layer that drifts once the puzzle is complete), aux.webp (R sky mask, G water mask), life.json.
import { createCanvas } from '@napi-rs/canvas';
import fs from 'fs';
import { execFileSync } from 'child_process';
import { loadTerrain, sampler, lngLatToGrid, GW, GH, MPP, fbm, vnoise, rng, blur } from './terrain.mjs';
import { makeCamera, raymarch, project, W, H, EXAG } from './camera.mjs';
import { loadCover } from './cover.mjs';
import { computeRivers } from './rivers.mjs';

const OUT = 'public/propostes/trencaclosques';
const TMP = process.env.TMPDIR_BAKE || '/tmp';
const DEBUG = process.argv.includes('--debug');
const t0 = Date.now();
const log = (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1) + 's', ...a);

const CAM = { az: 10, f: 2300, L: 58000, Hc: 42000, cy: 930, tlat: 42.46, tlng: 1.89, t0: 1.05, R: 70000 };
const ter = await loadTerrain(); const S = sampler(ter);
const cam = makeCamera(CAM);
const G = raymarch(cam, S);
log('raymarch');
const cover = await loadCover(ter);
log('cover');
const riv = computeRivers(ter, 2200);
log('rivers', riv.lines.length);

// ---------- helpers ----------
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mixc = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const rgb = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
function coverAt(arr, gx, gy) {
  const x = gx * 2, y = gy * 2; if (x < 0 || y < 0 || x >= cover.W2 - 1 || y >= cover.H2 - 1) return -1;
  const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * cover.W2 + xi;
  if (!cover.sector[i] && !cover.sector[i + 1 + cover.W2]) return -1;
  return (arr[i] * (1 - fx) + arr[i + 1] * fx) * (1 - fy) + (arr[i + cover.W2] * (1 - fx) + arr[i + cover.W2 + 1] * fx) * fy;
}
function insideAt(gx, gy) { const x = Math.round(gx), y = Math.round(gy); return x >= 0 && y >= 0 && x < GW && y < GH && ter.inside[y * GW + x]; }
// forest probability anywhere (territory: orthophoto; outside: procedural woods, thinning with altitude)
function forestAt(gx, gy, e) {
  let f = coverAt(cover.forest, gx, gy);
  const pf = sstep(0.36, 0.56, fbm(gx / 28 + 7, gy / 28 - 3, 4)) * (1 - sstep(1900, 2250, e)) * (0.35 + 0.65 * sstep(900, 1500, e) );
  if (f < 0) return pf;
  const d = ter.dist[Math.round(clamp(gy, 0, GH - 1)) * GW + Math.round(clamp(gx, 0, GW - 1))] || 0;
  return mix(f, pf, sstep(0, 8, d));
}
function rockAt(gx, gy, e, slope) {
  let r = coverAt(cover.rock, gx, gy);
  const pr = sstep(2400, 2800, e + (fbm(gx / 12, gy / 12, 3) - 0.5) * 500) * (0.5 + slope);
  if (r < 0) return clamp(pr);
  return clamp(Math.max(r * 0.8, pr * 0.7));
}
function normalAt(gx, gy) {
  const ex = (S(gx + 1, gy) - S(gx - 1, gy)) / (2 * MPP) * EXAG, ey = (S(gx, gy + 1) - S(gx, gy - 1)) / (2 * MPP) * EXAG;
  const l = Math.hypot(ex, ey, 1); return [-ex / l, -ey / l, 1 / l];
}
const SUN = (() => { const v = [-0.55, 0.5, 0.62]; const l = Math.hypot(...v); return v.map((x) => x / l); })();

// ---------- palette ----------
const P = {
  zenith: hex('#3f8fe0'), sky2: hex('#7db6ee'), horizon: hex('#e9f1ea'), warmHz: hex('#fff0cf'),
  haze: hex('#b3cdea'), hazeFar: hex('#8fb2e0'),
  meadowSun: hex('#b8d66a'), meadow: hex('#8fc65a'), fresh: hex('#5fae5a'), alpine: hex('#a9cc68'), alpine2: hex('#9cc46a'),
  forest: hex('#2f6b4f'), forestDeep: hex('#1f5546'),
  rock: hex('#d2c6c4'), rockShade: hex('#8f87ad'), snow: hex('#fffdf6'), snowShade: hex('#bfcaf0'),
  shadowTint: [0.6, 0.66, 0.95], sunTint: [1.05, 1.0, 0.86],
  water: hex('#4a9fd8'), waterLight: hex('#bfe6f7'), waterDeep: hex('#2f78b8'),
  wall: hex('#f3e6c8'), wallShade: hex('#b9a6b6'), roof: hex('#cf5a3c'), roofDark: hex('#9a3a2f'), roofLight: hex('#e98a5c'),
};
const FIELD = ['#b8d66a', '#a6cf5f', '#8fc65a', '#c7d77a', '#d9cf7f', '#9fd06c', '#7fbf58', '#bfdc80', '#e0d48a', '#a3c95b'].map(hex);

// ---------- field parcels (jittered voronoi in grid space) ----------
const PC = 6.5; // parcel cell (grid px ≈ 240 m)
function parcel(gx, gy) {
  // slight rotation of the parcel grid so fields are not axis aligned
  const a = 0.5, ca = Math.cos(a), sa = Math.sin(a);
  const x = (gx * ca - gy * sa) / PC, y = (gx * sa + gy * ca) / (PC * 0.62);
  const xi = Math.floor(x), yi = Math.floor(y);
  let best = 9, second = 9, id = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cx = xi + i, cy = yi + j, r = rng(cx * 7919 + cy * 104729)();
    const r2 = rng(cx * 31 + cy * 1777 + 5)();
    const px = cx + 0.15 + r * 0.7, py = cy + 0.15 + r2 * 0.7;
    const d = (x - px) ** 2 + (y - py) ** 2;
    if (d < best) { second = best; best = d; id = cx * 92821 + cy * 68917; } else if (d < second) second = d;
  }
  return { id, edge: Math.sqrt(second) - Math.sqrt(best) };
}

// ---------- 1. per-pixel ground ----------
const EB = blur(ter.E, GW, GH, 5, 2);
const ebAt = (gx, gy) => { const x = Math.round(gx), y = Math.round(gy); return x >= 0 && y >= 0 && x < GW && y < GH ? EB[y * GW + x] : null; };
const base = new Float32Array(W * H * 3);
const water = new Uint8Array(W * H);
const skyMask = new Uint8Array(W * H);
const horizonY = new Float32Array(W).fill(0);
for (let x = 0; x < W; x++) { for (let y = 0; y < H; y++) if (G.T[y * W + x]) { horizonY[x] = y; break; } }

// lakes: flat, high and dark in the orthophoto — plus the Estany de Puigcerdà by hand
const LAKES = [[1.9245, 42.4357, 3.2]];
// high lakes (Lanós, Bulloses…): the DEM is perfectly flat over water
const lakeMask = new Float32Array(GW * GH);
{
  const E = ter.E, flat = new Uint8Array(GW * GH);
  for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) { const i = y * GW + x; if (!ter.inside[i] || E[i] < 1400) continue; let ok = 1;
    for (const k of [-1, 1, -GW, GW, -GW - 1, GW + 1]) if (Math.abs(E[i + k] - E[i]) > 0.6) { ok = 0; break; } flat[i] = ok; }
  const seen = new Uint8Array(GW * GH);
  for (let i = 0; i < GW * GH; i++) { if (!flat[i] || seen[i]) continue; const st = [i], comp = []; seen[i] = 1;
    while (st.length) { const j = st.pop(); comp.push(j); for (const k of [j - 1, j + 1, j - GW, j + GW]) if (flat[k] && !seen[k]) { seen[k] = 1; st.push(k); } }
    if (comp.length >= 6) for (const j of comp) { lakeMask[j] = 1; for (const k of [j - 1, j + 1, j - GW, j + GW]) lakeMask[k] = 1; } }
}
const lakeBl = blur(lakeMask, GW, GH, 1, 1);
function lakeAt(gx, gy) {
  for (const [lng, lat, r] of LAKES) { const [lx, ly] = lngLatToGrid(lng, lat); if ((gx - lx) ** 2 + ((gy - ly) * 1.3) ** 2 < r * r) return 1; }
  const x = Math.round(gx), y = Math.round(gy); if (x < 0 || y < 0 || x >= GW || y >= GH) return 0;
  return lakeBl[y * GW + x] > 0.45 ? 1 : 0;
}

for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
  const i = y * W + x, o = i * 3;
  const t = G.T[i];
  if (!t) {
    // sky: deep azure at the zenith → pale warm horizon
    skyMask[i] = 255;
    const hz = horizonY[x] || H * 0.3;
    const k = clamp(y / Math.max(1, hz));
    let c = mixc(P.zenith, P.sky2, sstep(0, 0.6, k));
    c = mixc(c, P.horizon, sstep(0.45, 1.0, k) * 0.85);
    c = mixc(c, P.warmHz, sstep(0.8, 1.0, k) * 0.35);
    base[o] = c[0]; base[o + 1] = c[1]; base[o + 2] = c[2];
    continue;
  }
  const gx = G.GX[i], gy = G.GY[i], e = G.EL[i];
  const n = normalAt(gx, gy);
  const slope = Math.sqrt(1 - n[2] * n[2]);
  const lam = n[0] * SUN[0] + n[1] * SUN[1] + n[2] * SUN[2];
  const lit = sstep(0.18, 0.42, lam);
  const ins = insideAt(gx, gy);
  const fo = clamp(forestAt(gx, gy, e));
  const ro = rockAt(gx, gy, e, slope);
  const mott = fbm(x / 26, y / 18, 3), mott2 = fbm(gx / 6 + 11, gy / 6, 3);
  // meadow colour by altitude
  let c;
  const plain = (1 - sstep(1180, 1350, e)) * (1 - sstep(0.12, 0.25, slope));
  const big = fbm(gx / 40 + 3, gy / 40 + 9, 3);
  if (e < 1700) c = mixc(mixc(P.meadowSun, P.meadow, clamp(mott2 * 1.4 - 0.2)), P.fresh, sstep(0.55, 0.75, big) * 0.6);
  else c = mixc(P.meadow, P.alpine, sstep(1700, 2100, e));
  c = mixc(c, P.alpine2, sstep(2100, 2500, e) * 0.6);
  if (plain > 0.01) {
    const pc = parcel(gx, gy);
    const r = rng(pc.id >>> 0)();
    let fc = FIELD[Math.floor(r * FIELD.length)];
    // mown stripes in some fields
    if (r > 0.72) { const s = Math.sin((gx * 0.8 + gy * 0.5) * 9 + r * 20); fc = mixc(fc, mixc(fc, [255, 250, 210], 0.25), s > 0 ? 1 : 0); }
    const hedge = 1 - sstep(0.03, 0.09, pc.edge);
    fc = mixc(fc, P.fresh, hedge * 0.55);
    c = mixc(c, fc, plain);
  }
  // rock & scree, snow
  const rockC = mixc(P.rock, mixc(P.rock, P.alpine, 0.3), mott);
  c = mixc(c, rockC, ro);
  const snowLine = (ins ? 2620 : 2950) + (vnoise(gx / 5, gy / 5) - 0.5) * 260 - (n[1] < 0 ? 80 : 0);
  const snow = sstep(snowLine, snowLine + 60, e) * (1 - sstep(0.75, 0.9, slope));
  // forest floor: deep blue-green, lighter on the sunny side
  const forC = mixc(mixc(P.forestDeep, P.forest, 0.45), hex('#41845a'), lit);
  c = mixc(c, forC, sstep(0.35, 0.6, fo) * 0.85);
  // light: two-tone anime shading with blue-violet shadows
  const eb = ebAt(gx, gy); const relief = eb === null ? 0 : clamp((e - eb) / 120, -1, 1);
  const shade = lit * (0.84 + 0.3 * clamp(lam)) ;
  let cl = [c[0] * mix(P.shadowTint[0], P.sunTint[0], shade), c[1] * mix(P.shadowTint[1], P.sunTint[1], shade), c[2] * mix(P.shadowTint[2], P.sunTint[2], shade)];
  if (snow > 0) cl = mixc(cl, mixc(P.snowShade, P.snow, lit), snow);
  // gouache mottling + ridge light / valley shade
  const m = (0.93 + 0.12 * mott) * (1 + relief * 0.13);
  cl = cl.map((v) => v * m);
  // lake water
  if (lakeAt(gx, gy, e)) { cl = mixc(P.waterDeep, P.water, 0.4 + 0.6 * fbm(x / 9, y / 4, 2)); water[i] = 255; }
  // atmospheric perspective (bluer, paler with distance) + outside-the-valley softening
  const fd = sstep(cam.L * 0.95, cam.L * 2.6, t);
  cl = mixc(cl, P.haze, fd * 0.78);
  cl = mixc(cl, P.hazeFar, sstep(cam.L * 2.2, cam.L * 4, t) * 0.6);
  if (!ins) cl = mixc(cl, P.haze, 0.08);
  base[o] = cl[0]; base[o + 1] = cl[1]; base[o + 2] = cl[2];
}
log('ground');

// ---------- canvas ----------
const cv = createCanvas(W, H), g = cv.getContext('2d');
{ const id = g.createImageData(W, H); for (let i = 0; i < W * H; i++) { id.data[i * 4] = base[i * 3]; id.data[i * 4 + 1] = base[i * 3 + 1]; id.data[i * 4 + 2] = base[i * 3 + 2]; id.data[i * 4 + 3] = 255; } g.putImageData(id, 0, 0); }

const visible = (sx, sy, t, tol = 0.02) => {
  const x = Math.round(sx), y = Math.round(sy) - 1;
  if (x < 0 || y < 0 || x >= W || y >= H) return false;
  const tt = G.T[y * W + x]; return tt > 0 && tt > t * (1 - tol) - 1;
};
const pxPerM = (t) => cam.f / (t * MPP);
const hazeK = (t) => sstep(cam.L * 0.95, cam.L * 2.6, t) * 0.78;
const hz = (c, t) => mixc(c, P.haze, hazeK(t));

// ---------- 2. rivers ----------
const wc = createCanvas(W, H), wg = wc.getContext('2d'); // water mask canvas
for (const line of riv.lines) {
  const pts = line.map(([gx, gy, a]) => { const e = S(gx, gy); const [sx, sy, t] = project(cam, gx, gy, e); return { sx, sy, t, a, vis: visible(sx, sy, t, 0.03) }; });
  for (let pass = 0; pass < 3; pass++) for (let k = 0; k < pts.length - 1; k++) {
    const p = pts[k], q = pts[k + 1]; if (!p.vis || !q.vis) continue;
    const s = pxPerM(p.t);
    const wm = clamp(Math.log(p.a / 1500) / Math.log(250), 0.05, 1);
    const w = Math.max(0.9, (34 + wm * 230) * s);
    g.lineCap = 'round';
    if (pass === 0) { g.strokeStyle = rgb(hz(mixc(P.fresh, P.forest, 0.5), p.t)); g.lineWidth = w + 2.2; }
    if (pass === 1) { g.strokeStyle = rgb(hz(P.water, p.t)); g.lineWidth = w; }
    if (pass === 2) { if (w < 2) continue; g.strokeStyle = rgb(hz(P.waterLight, p.t)); g.lineWidth = w * 0.3; }
    g.beginPath(); g.moveTo(p.sx, p.sy); g.lineTo(q.sx, q.sy); g.stroke();
    if (pass === 1) { wg.strokeStyle = '#fff'; wg.lineWidth = w; wg.lineCap = 'round'; wg.beginPath(); wg.moveTo(p.sx, p.sy); wg.lineTo(q.sx, q.sy); wg.stroke(); }
  }
}
log('rivers drawn');

// ---------- 3. sprites: trees, houses, haystacks (sorted far → near) ----------
const sprites = [];
const R = rng(12345);
// villages
const places = JSON.parse(fs.readFileSync('public/data/places.geojson')).features;
const villageCells = [];
for (const f of places) {
  const p = f.properties; const [gx, gy] = lngLatToGrid(...f.geometry.coordinates);
  const big = p.name === 'Puigcerdà';
  const nH = big ? 230 : p.priority >= 3 ? 70 : p.priority === 2 ? 30 : p.kind === 'hamlet' || p.kind === 'isolated_dwelling' ? 6 : 10;
  const rad = big ? 11 : p.priority >= 3 ? 6.5 : p.priority === 2 ? 4.2 : 2.4;
  villageCells.push([gx, gy, rad + 1.5]);
  const rr = rng(Math.floor(gx * 1000 + gy));
  for (let k = 0; k < nH; k++) {
    const a = rr() * Math.PI * 2, d = Math.pow(rr(), 0.65) * rad;
    const hx = gx + Math.cos(a) * d, hy = gy + Math.sin(a) * d * 0.9;
    sprites.push({ kind: 'house', gx: hx, gy: hy, r: rr(), r2: rr(), big });
  }
  sprites.push({ kind: 'church', gx: gx + 0.3, gy: gy - 0.2, r: rr(), big });
  // a few round trees in gardens
  for (let k = 0; k < nH / 3; k++) { const a = rr() * 6.283, d = rad * (0.6 + rr() * 0.7); sprites.push({ kind: 'round', gx: gx + Math.cos(a) * d, gy: gy + Math.sin(a) * d, r: rr() }); }
}
const nearVillage = (gx, gy) => villageCells.some(([vx, vy, r]) => (gx - vx) ** 2 + (gy - vy) ** 2 < r * r);
// river-side poplars
for (const line of riv.lines) for (let k = 0; k < line.length; k += 3) {
  const [gx, gy, a] = line[k]; if (a < 30000) continue;
  if (R() < 0.35) for (const s of [-1, 1]) if (R() < 0.5) sprites.push({ kind: 'round', gx: gx + s * (1.3 + R() * 0.8), gy: gy + (R() - 0.5) * 1.2, r: R(), poplar: R() < 0.5 });
}
// forest trees & hedge trees & haystacks
const STEP = 0.92;
for (let gy = -60; gy < GH + 60; gy += STEP) for (let gx = -200; gx < GW + 200; gx += STEP) {
  const jx = gx + (R() - 0.5) * STEP, jy = gy + (R() - 0.5) * STEP;
  const e = S(jx, jy);
  const [sx, sy, t] = project(cam, jx, jy, e);
  if (sx < -20 || sx > W + 20 || sy < -20 || sy > H + 30 || t < 1) continue;
  if (t > cam.L * 2.6) continue;
  const fo = forestAt(jx, jy, e);
  const rr = R();
  if (fo > 0.35 && rr < sstep(0.35, 0.75, fo) * 0.95) {
    if (nearVillage(jx, jy)) continue;
    sprites.push({ kind: e < 1350 && R() < 0.35 ? 'round' : 'fir', gx: jx, gy: jy, e, r: R() });
  } else if (e < 1300 && rr < 0.035) {
    // hedge trees on parcel borders & lone trees
    const pc = parcel(jx, jy); if (pc.edge < 0.12 && !nearVillage(jx, jy)) sprites.push({ kind: 'round', gx: jx, gy: jy, e, r: R(), small: true });
  } else if (e < 1260 && rr > 0.996 && !nearVillage(jx, jy)) {
    const n = normalAt(jx, jy); if (n[2] > 0.985) sprites.push({ kind: 'hay', gx: jx, gy: jy, e, r: R() });
  }
}
log('sprites', sprites.length);
for (const s of sprites) { s.e = s.e ?? S(s.gx, s.gy); const [sx, sy, t] = project(cam, s.gx, s.gy, s.e); s.sx = sx; s.sy = sy; s.t = t; }
sprites.sort((a, b) => b.t - a.t);

const FIR_D = hex('#225b4a'), FIR_M = hex('#347b55'), FIR_L = hex('#62ad66'), FIR_H = hex('#a6d474');
const RT_D = hex('#2f6e45'), RT_M = hex('#4c944c'), RT_L = hex('#86c35c'), RT_H = hex('#c2e27e');
const SHADOW = 'rgba(40,40,110,0.28)';
let drawn = 0;
for (const s of sprites) {
  const { sx, sy, t } = s;
  if (!visible(sx, sy, t, s.kind === 'house' ? 0.015 : 0.02)) continue;
  const k = pxPerM(t);
  const hzk = hazeK(t);
  const H_ = (c) => rgb(mixc(c, P.haze, hzk));
  drawn++;
  if (s.kind === 'fir') {
    const h = Math.max(2.2, 230 * k * (0.75 + s.r * 0.5)), w = h * 0.52;
    // cast shadow to the north-east (up-right)
    g.fillStyle = SHADOW; g.beginPath(); g.ellipse(sx + w * 0.55, sy - h * 0.08, w * 0.62, w * 0.26, -0.35, 0, 6.283); g.fill();
    // layered silhouette (3 tiers), dark side right, lit side left
    const tiers = h > 7 ? 3 : 2;
    for (let q = 0; q < tiers; q++) {
      const ty = sy - h * (q / tiers) * 0.72, tw = w * (1 - q * 0.26), th = h * (0.5 - q * 0.04);
      g.fillStyle = H_(FIR_D); g.beginPath(); g.moveTo(sx - tw / 2, ty); g.lineTo(sx + tw / 2, ty); g.lineTo(sx, ty - th - h * 0.12 * q); g.closePath(); g.fill();
      g.fillStyle = H_(FIR_M); g.beginPath(); g.moveTo(sx - tw / 2, ty); g.lineTo(sx + tw * 0.02, ty - th * 0.05); g.lineTo(sx, ty - th - h * 0.12 * q); g.closePath(); g.fill();
      if (h > 5) { g.fillStyle = H_(FIR_L); g.beginPath(); g.moveTo(sx - tw / 2 + tw * 0.08, ty - th * 0.08); g.lineTo(sx - tw * 0.12, ty - th * 0.3); g.lineTo(sx - tw * 0.04, ty - th * 0.85 - h * 0.12 * q); g.closePath(); g.fill(); }
    }
    if (h > 6 && s.r > 0.3) { g.fillStyle = H_(FIR_H); g.beginPath(); g.arc(sx - w * 0.18, sy - h * 0.55, h * 0.05, 0, 6.283); g.fill(); }
  } else if (s.kind === 'round') {
    const sz = (s.small ? 150 : 190) * k * (0.75 + s.r * 0.6);
    const r = Math.max(1.1, sz * 0.5), hh = s.poplar ? r * 2.6 : r * 1.25;
    g.fillStyle = SHADOW; g.beginPath(); g.ellipse(sx + r * 0.8, sy - r * 0.1, r * 1.05, r * 0.45, -0.3, 0, 6.283); g.fill();
    if (s.poplar) {
      g.fillStyle = H_(RT_D); g.beginPath(); g.ellipse(sx, sy - hh * 0.5, r * 0.62, hh * 0.55, 0, 0, 6.283); g.fill();
      g.fillStyle = H_(RT_M); g.beginPath(); g.ellipse(sx - r * 0.12, sy - hh * 0.55, r * 0.45, hh * 0.47, 0, 0, 6.283); g.fill();
      g.fillStyle = H_(RT_L); g.beginPath(); g.ellipse(sx - r * 0.25, sy - hh * 0.62, r * 0.2, hh * 0.3, 0, 0, 6.283); g.fill();
    } else {
      g.fillStyle = H_(RT_D); g.beginPath(); g.arc(sx, sy - r * 0.9, r, 0, 6.283); g.fill();
      g.fillStyle = H_(RT_M); g.beginPath(); g.arc(sx - r * 0.18, sy - r * 1.02, r * 0.8, 0, 6.283); g.fill();
      if (r > 1.6) { g.fillStyle = H_(RT_L); g.beginPath(); g.arc(sx - r * 0.38, sy - r * 1.22, r * 0.42, 0, 6.283); g.fill(); }
      if (r > 3) { g.fillStyle = H_(RT_H); g.beginPath(); g.arc(sx - r * 0.5, sy - r * 1.35, r * 0.15, 0, 6.283); g.fill(); }
    }
  } else if (s.kind === 'house' || s.kind === 'church') {
    const sz = (s.big ? 170 : 165) * k * (0.8 + (s.r ?? 0.5) * 0.45);
    const w = Math.max(2, sz), hw = w * 0.55, rh = w * 0.42, side = w * 0.32;
    const slate = s.kind === 'house' && s.r2 > 0.82;
    const roof = slate ? hex('#6f6a86') : mixc(P.roof, hex('#d9743f'), s.r2 ?? 0.3), roofD = slate ? hex('#4c4766') : P.roofDark;
    g.fillStyle = SHADOW; g.fillRect(sx + w * 0.4, sy - hw * 0.9, w * 0.9, hw * 0.75);
    if (s.kind === 'church') {
      // nave + bell tower
      g.fillStyle = H_(P.wall); g.fillRect(sx - w * 0.6, sy - hw, w * 1.2, hw);
      g.fillStyle = H_(P.wallShade); g.fillRect(sx + w * 0.6, sy - hw - side * 0.3, side * 0.8, hw + side * 0.3);
      g.fillStyle = H_(roof); g.beginPath(); g.moveTo(sx - w * 0.68, sy - hw); g.lineTo(sx + w * 0.68, sy - hw); g.lineTo(sx + w * 0.5, sy - hw - rh); g.lineTo(sx - w * 0.5, sy - hw - rh); g.closePath(); g.fill();
      const tx = sx - w * 0.75, tw = w * 0.42, th = w * (s.big ? 2.1 : 1.6);
      g.fillStyle = H_(hex('#f6ead0')); g.fillRect(tx, sy - th, tw, th);
      g.fillStyle = H_(P.wallShade); g.fillRect(tx + tw, sy - th + 0.5, tw * 0.35, th - 0.5);
      g.fillStyle = H_(hex('#5a4a5a')); g.fillRect(tx + tw * 0.3, sy - th * 0.86, tw * 0.4, th * 0.12);
      g.fillStyle = H_(roofD); g.beginPath(); g.moveTo(tx - tw * 0.1, sy - th); g.lineTo(tx + tw * 1.4, sy - th); g.lineTo(tx + tw * 0.55, sy - th - tw * 1.3); g.closePath(); g.fill();
      g.fillStyle = H_(roof); g.beginPath(); g.moveTo(tx - tw * 0.1, sy - th); g.lineTo(tx + tw * 0.55, sy - th); g.lineTo(tx + tw * 0.55, sy - th - tw * 1.3); g.closePath(); g.fill();
    } else {
      g.fillStyle = H_(P.wall); g.fillRect(sx - w / 2, sy - hw, w, hw);
      g.fillStyle = H_(P.wallShade); g.fillRect(sx + w / 2, sy - hw - side * 0.35, side, hw + side * 0.35);
      // window dots
      if (w > 4) { g.fillStyle = H_(hex('#6b5560')); g.fillRect(sx - w * 0.25, sy - hw * 0.62, w * 0.12, hw * 0.25); g.fillRect(sx + w * 0.1, sy - hw * 0.62, w * 0.12, hw * 0.25); }
      // roof: front slope (lit) + side gable
      g.fillStyle = H_(roof); g.beginPath(); g.moveTo(sx - w * 0.58, sy - hw); g.lineTo(sx + w * 0.58, sy - hw); g.lineTo(sx + w * 0.58 + side * 0.5, sy - hw - rh); g.lineTo(sx - w * 0.58 + side * 0.5, sy - hw - rh); g.closePath(); g.fill();
      g.fillStyle = H_(roofD); g.beginPath(); g.moveTo(sx + w * 0.58, sy - hw); g.lineTo(sx + w * 0.58 + side * 0.5, sy - hw - rh); g.lineTo(sx + w / 2 + side, sy - hw - side * 0.35); g.closePath(); g.fill();
      if (w > 3) { g.strokeStyle = H_(P.roofLight); g.lineWidth = Math.max(0.6, w * 0.08); g.beginPath(); g.moveTo(sx - w * 0.58 + side * 0.5, sy - hw - rh); g.lineTo(sx + w * 0.58 + side * 0.5, sy - hw - rh); g.stroke(); }
    }
  } else if (s.kind === 'hay') {
    const r = Math.max(0.9, 30 * k);
    g.fillStyle = SHADOW; g.beginPath(); g.ellipse(sx + r, sy - r * 0.3, r * 1.2, r * 0.5, 0, 0, 6.283); g.fill();
    g.fillStyle = H_(hex('#e8cf7a')); g.beginPath(); g.arc(sx, sy - r, r, 0, 6.283); g.fill();
    g.fillStyle = H_(hex('#fff0b0')); g.beginPath(); g.arc(sx - r * 0.3, sy - r * 1.3, r * 0.45, 0, 6.283); g.fill();
  }
}
log('sprites drawn', drawn);

// ---------- 4. flocks (positions for the runtime shader; nothing baked) ----------
const flocks = [];
{
  const fr = rng(777);
  let tries = 0;
  while (flocks.length < 14 && tries++ < 20000) {
    const gx = 100 + fr() * (GW - 200), gy = 60 + fr() * (GH - 120);
    if (!insideAt(gx, gy)) continue;
    const e = S(gx, gy); if (e < 1500 || e > 2350) continue;
    const n = normalAt(gx, gy); if (n[2] < 0.9) continue;
    if (forestAt(gx, gy, e) > 0.25) continue;
    const [sx, sy, t] = project(cam, gx, gy, e);
    if (sx < 120 || sx > W - 120 || sy < 300 || sy > H - 120 || !visible(sx, sy, t, 0.01)) continue;
    if (flocks.some((f) => Math.hypot(f.x - sx, f.y - sy) < 150)) continue;
    flocks.push({ x: +sx.toFixed(1), y: +sy.toFixed(1), s: +(pxPerM(t) * 60).toFixed(2), n: 7 + Math.floor(fr() * 7) });
  }
  // cows near the plain villages
  for (const name of ['Bolvir', 'Ger', 'Das', 'Santa Llocaia', 'Prullans', 'Estavar']) {
    const f = places.find((p) => p.properties.name === name); if (!f) continue;
    const [gx0, gy0] = lngLatToGrid(...f.geometry.coordinates); const gx = gx0 + 6, gy = gy0 + 3;
    const [sx, sy, t] = project(cam, gx, gy, S(gx, gy));
    if (visible(sx, sy, t, 0.02)) flocks.push({ x: +sx.toFixed(1), y: +sy.toFixed(1), s: +(pxPerM(t) * 60).toFixed(2), n: 5, cow: 1 });
  }
}
log('flocks', flocks.length);

// ---------- 5. painterly finishing: soft edge darkening + grain ----------
{
  const id = g.getImageData(0, 0, W, H), d = id.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const gr = (vnoise(x * 0.9, y * 0.9) - 0.5) * 7 + (vnoise(x / 3, y / 3) - 0.5) * 6;
    d[i] = clamp(d[i] + gr, 0, 255); d[i + 1] = clamp(d[i + 1] + gr, 0, 255); d[i + 2] = clamp(d[i + 2] + gr * 0.8, 0, 255);
  }
  g.putImageData(id, 0, 0);
}

// ---------- 6. labels anchors ----------
const labels = [];
for (const f of places) {
  const p = f.properties; const [gx, gy] = lngLatToGrid(...f.geometry.coordinates);
  const [sx, sy, t] = project(cam, gx, gy, S(gx, gy));
  if (sx < 60 || sx > W - 60 || sy < 60 || sy > H - 60) continue;
  labels.push({ name: p.name, p: p.priority, x: +sx.toFixed(1), y: +sy.toFixed(1), vis: visible(sx, sy, t, 0.03) ? 1 : 0 });
}

// ---------- 7. frame + title (like the box lid) ----------
const FR = 34; // frame band
function frame(ctx) {
  ctx.save();
  // outer band
  ctx.fillStyle = '#2d5a45';
  ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.rect(FR, FR, W - 2 * FR, H - 2 * FR); ctx.fill('evenodd');
  // fine cream + gold lines
  ctx.strokeStyle = '#f4e7c4'; ctx.lineWidth = 3; ctx.strokeRect(FR - 6, FR - 6, W - 2 * FR + 12, H - 2 * FR + 12);
  ctx.strokeStyle = '#d6a94e'; ctx.lineWidth = 2; ctx.strokeRect(FR - 1, FR - 1, W - 2 * FR + 2, H - 2 * FR + 2);
  ctx.strokeStyle = '#d6a94e'; ctx.lineWidth = 1.5; ctx.strokeRect(10, 10, W - 20, H - 20);
  // little flower chain on the band
  const flower = (x, y, r, col) => { ctx.fillStyle = col; for (let k = 0; k < 5; k++) { const a = (k / 5) * 6.283 - 1.57; ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.42, r * 0.26, a, 0, 6.283); ctx.fill(); } ctx.fillStyle = '#e8b64a'; ctx.beginPath(); ctx.arc(x, y, r * 0.25, 0, 6.283); ctx.fill(); };
  const fr = rng(99);
  for (let x = 60; x < W - 40; x += 64) { flower(x, 22, 7, fr() < 0.5 ? '#fff6e0' : '#f2c6d0'); flower(x + 32, H - 22, 7, fr() < 0.5 ? '#fff6e0' : '#f2c6d0'); }
  for (let y = 60; y < H - 40; y += 64) { flower(22, y, 7, fr() < 0.5 ? '#fff6e0' : '#f2c6d0'); flower(W - 22, y + 32, 7, fr() < 0.5 ? '#fff6e0' : '#f2c6d0'); }
  for (const [x, y] of [[22, 22], [W - 22, 22], [22, H - 22], [W - 22, H - 22]]) { ctx.fillStyle = '#d6a94e'; ctx.beginPath(); ctx.arc(x, y, 14, 0, 6.283); ctx.fill(); flower(x, y, 11, '#fff6e0'); }
  ctx.restore();
}
function title(ctx) {
  ctx.save();
  const cx = W / 2, cy = 150;
  // ribbon banner
  const bw = 820, bh = 150;
  const ribbon = (dx, col) => {
    ctx.fillStyle = col; ctx.beginPath();
    ctx.moveTo(cx + dx * (bw / 2 - 30), cy - bh * 0.18); ctx.lineTo(cx + dx * (bw / 2 + 90), cy - bh * 0.18); ctx.lineTo(cx + dx * (bw / 2 + 50), cy + bh * 0.16); ctx.lineTo(cx + dx * (bw / 2 + 90), cy + bh * 0.5); ctx.lineTo(cx + dx * (bw / 2 - 30), cy + bh * 0.5); ctx.closePath(); ctx.fill();
  };
  ctx.shadowColor = 'rgba(30,40,90,0.35)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 8;
  ribbon(-1, '#b8463a'); ribbon(1, '#b8463a');
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#7e2c2a';
  for (const dx of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + dx * (bw / 2 - 30), cy + bh * 0.5); ctx.lineTo(cx + dx * (bw / 2), cy + bh * 0.5); ctx.lineTo(cx + dx * (bw / 2), cy + bh * 0.36); ctx.closePath(); ctx.fill(); }
  ctx.shadowColor = 'rgba(30,40,90,0.35)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 8;
  const grd = ctx.createLinearGradient(0, cy - bh / 2, 0, cy + bh / 2); grd.addColorStop(0, '#d65745'); grd.addColorStop(1, '#b7433a');
  ctx.fillStyle = grd; ctx.beginPath();
  ctx.moveTo(cx - bw / 2, cy - bh / 2 + 10); ctx.quadraticCurveTo(cx, cy - bh / 2 - 22, cx + bw / 2, cy - bh / 2 + 10);
  ctx.lineTo(cx + bw / 2, cy + bh / 2 - 22); ctx.quadraticCurveTo(cx, cy + bh / 2 - 54, cx - bw / 2, cy + bh / 2 - 22); ctx.closePath(); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#f4dca0'; ctx.lineWidth = 3; ctx.setLineDash([]);
  ctx.beginPath(); ctx.moveTo(cx - bw / 2 + 14, cy - bh / 2 + 22); ctx.quadraticCurveTo(cx, cy - bh / 2 - 10, cx + bw / 2 - 14, cy - bh / 2 + 22); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(cx - bw / 2 + 14, cy + bh / 2 - 34); ctx.quadraticCurveTo(cx, cy + bh / 2 - 66, cx + bw / 2 - 14, cy + bh / 2 - 34); ctx.stroke();
  // lettering
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = '104px "Big Caslon"';
  ctx.fillStyle = '#7e2c2a'; ctx.fillText('La Cerdanya', cx + 3, cy - 12 + 4);
  ctx.fillStyle = '#fff6df'; ctx.fillText('La Cerdanya', cx, cy - 12);
  ctx.font = '30px "Bodoni 72 Smallcaps"'; ctx.fillStyle = '#2d5a45';
  // subtitle on a cream scroll under the banner
  ctx.shadowColor = 'rgba(30,40,90,0.25)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
  ctx.fillStyle = '#fbf1d8'; ctx.beginPath(); ctx.roundRect(cx - 250, cy + 52, 500, 46, 23); ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = '#2d5a45'; ctx.fillText('vall del Segre  ·  Pirineus', cx, cy + 76);
  ctx.restore();
}

// ---------- 8. clouds layer (sky band): towering cumulus built from spheres, toon-shaded ----------
const CH = 720; // cloud band height (px of picture)
const cc = createCanvas(W, CH), cg = cc.getContext('2d');
{
  const cr = rng(4242);
  const id = cg.createImageData(W, CH), d = id.data;
  const LIGHT = (() => { const v = [-0.5, -0.62, 0.6]; const l = Math.hypot(...v); return v.map((x) => x / l); })();
  const WHITE = hex('#ffffff'), CREAM = hex('#fff7e4'), MID = hex('#dcdcf2'), LIL = hex('#aeb2df'), DEEP = hex('#959cd2');
  function cumulus(cx, base, width, height) {
    const balls = [];
    // body: stacked domes narrowing upwards, leaning a little
    const lean = (cr() - 0.5) * 0.25;
    const levels = 7;
    for (let lv = 0; lv < levels; lv++) {
      const v = lv / (levels - 1);
      const wv = width * (1 - v * 0.62) * (0.9 + cr() * 0.2);
      const y = base - height * v * 0.86;
      const n = Math.max(2, Math.round(5 - v * 3));
      for (let k = 0; k < n; k++) {
        const u = n === 1 ? 0 : k / (n - 1) - 0.5;
        const r = wv * (0.32 + cr() * 0.12) * (lv === 0 ? 0.9 : 1);
        balls.push({ x: cx + u * wv * 0.85 + lean * height * v + (cr() - 0.5) * wv * 0.12, y: y - r * 0.35, r, z: cr() * 20 - v * 10 });
      }
    }
    // cauliflower lumps on the upper rims
    const body = balls.slice();
    for (const b of body) {
      const m = 4 + Math.floor(cr() * 3);
      for (let k = 0; k < m; k++) {
        const a = -Math.PI * (0.1 + cr() * 0.8); // upper half
        const rr = b.r * (0.3 + cr() * 0.22);
        balls.push({ x: b.x + Math.cos(a) * (b.r - rr * 0.55), y: b.y + Math.sin(a) * (b.r - rr * 0.55), r: rr, z: b.z + 8 + cr() * 10 });
      }
    }
    return { balls, base, x0: cx - width * 1.1, x1: cx + width * 1.1, y0: base - height * 1.25 - width * 0.4 };
  }
  const clouds = [];
  const specs = [[170, 250, 470], [610, 150, 230], [1010, 290, 520], [1420, 170, 260], [1830, 270, 480]];
  for (const [x, w, h] of specs) {
    const hzY = horizonY[Math.max(0, Math.min(W - 1, Math.round(x)))] || 520;
    clouds.push(cumulus(x + (cr() - 0.5) * 50, Math.min(CH - 10, hzY + 50), w, h));
  }
  for (let k = 0; k < 4; k++) { const x = 300 + k * 470 + cr() * 120, y = 330 + cr() * 90; clouds.push(cumulus(x, y, 70 + cr() * 40, 40 + cr() * 30)); }
  for (const c of clouds) {
    // clouds wrap horizontally so they can drift seamlessly
    const x0 = Math.floor(c.x0), x1 = Math.ceil(c.x1), y0 = Math.max(0, Math.floor(c.y0)), y1 = Math.min(CH - 1, Math.ceil(c.base + 2));
    for (let y = y0; y <= y1; y++) for (let xx = x0; xx <= x1; xx++) {
      const x = xx; const X = ((xx % W) + W) % W;
      // soft union of spheres: blend normals of the nearest-to-viewer lumps so creases stay soft and painterly
      let best = -1e9, bz = -1e9;
      for (const b of c.balls) { const dx = x - b.x, dy = y - b.y; const dd = b.r - Math.sqrt(dx * dx + dy * dy); if (dd > best) best = dd; if (dd > 0) { const z = b.z + Math.sqrt(Math.max(0, b.r * b.r - dx * dx - dy * dy)); if (z > bz) bz = z; } }
      let a = clamp(best + 0.5) * clamp((c.base - y) + 0.5);
      if (a <= 0) continue;
      let col;
      if (bz > -1e8) {
        let nx = 0, ny = 0, nz = 0, ws = 0, rim = 0;
        for (const b of c.balls) { const dx = x - b.x, dy = y - b.y; const q = b.r * b.r - dx * dx - dy * dy; if (q <= 0) continue; const z = b.z + Math.sqrt(q); const w = Math.exp((z - bz) / 5);
          nx += (dx / b.r) * w; ny += (dy / b.r) * w; nz += (Math.sqrt(q) / b.r) * w; ws += w; rim += sstep(0.8, 0.98, Math.hypot(dx, dy) / b.r) * sstep(-0.2, 0.2, -dy / b.r) * w; }
        const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl; rim /= ws;
        const l = nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2];
        col = mixc(LIL, MID, sstep(-0.1, 0.12, l));
        col = mixc(col, WHITE, sstep(0.28, 0.45, l));
        col = mixc(col, CREAM, sstep(0.75, 0.95, l) * 0.6);
        col = mixc(col, WHITE, rim * 0.45);
      } else col = LIL;
      // flat lilac base, fading into the horizon haze at the very bottom
      const hb = c.base - y;
      col = mixc(col, DEEP, (1 - sstep(0, (c.base - c.y0) * 0.18, hb)) * 0.75);
      col = mixc(col, P.horizon, (1 - sstep(0, 24, hb)) * 0.3);
      const i = (y * W + X) * 4;
      // composite over what's already there (later clouds are nearer)
      const pa = d[i + 3] / 255, na = a + pa * (1 - a);
      for (let k = 0; k < 3; k++) d[i + k] = (col[k] * a + d[i + k] * pa * (1 - a)) / Math.max(1e-6, na);
      d[i + 3] = na * 255;
    }
  }
  cg.putImageData(id, 0, 0);
}
log('clouds');

// ---------- 9. write ----------
const aux = createCanvas(W / 2, H / 2), ag = aux.getContext('2d');
{
  const wd = wg.getImageData(0, 0, W, H).data;
  const id = ag.createImageData(W / 2, H / 2), d = id.data;
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++) {
    let s = 0, w = 0; for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const k = (y * 2 + j) * W + x * 2 + i; s += skyMask[k]; w += Math.max(water[k], wd[k * 4]); }
    const o = (y * (W / 2) + x) * 4; d[o] = s / 4; d[o + 1] = w / 4; d[o + 2] = 0; d[o + 3] = 255;
  }
  ag.putImageData(id, 0, 0);
}
// the frame/title go on top of both picture and (masking) — draw them on the picture; clear sky mask under them
frame(g); title(g);
{ // zero the sky mask under frame & title so clouds never cover them
  ag.fillStyle = '#000'; ag.globalCompositeOperation = 'source-over';
  const id = ag.getImageData(0, 0, W / 2, H / 2), d = id.data;
  for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++) {
    const X = x * 2, Y = y * 2; const o = (y * (W / 2) + x) * 4;
    const inFrame = X < FR || Y < FR || X > W - FR || Y > H - FR;
    const inTitle = Math.abs(X - W / 2) < 520 && Y > 55 && Y < 260;
    if (inFrame) d[o] = 0, d[o + 1] = 0;
    d[o + 2] = inTitle ? 255 : 0;
  }
  ag.putImageData(id, 0, 0);
}
fs.mkdirSync(OUT, { recursive: true });
const tmp = (n) => `${TMP}/trenca_${n}.png`;
fs.writeFileSync(tmp('pic'), cv.toBuffer('image/png'));
fs.writeFileSync(tmp('clouds'), cc.toBuffer('image/png'));
fs.writeFileSync(tmp('aux'), aux.toBuffer('image/png'));
execFileSync('cwebp', ['-quiet', '-q', '84', '-m', '6', '-sharp_yuv', tmp('pic'), '-o', `${OUT}/picture.webp`]);
execFileSync('cwebp', ['-quiet', '-q', '86', '-alpha_q', '90', '-m', '6', tmp('clouds'), '-o', `${OUT}/clouds.webp`]);
execFileSync('cwebp', ['-quiet', '-lossless', '-m', '6', tmp('aux'), '-o', `${OUT}/aux.webp`]);
fs.writeFileSync(`${OUT}/life.json`, JSON.stringify({ W, H, CH, frame: FR, flocks, labels }));
if (DEBUG) { // composite preview
  const pv = createCanvas(W, H), pg = pv.getContext('2d'); pg.drawImage(cv, 0, 0);
  const pd = pg.getImageData(0, 0, W, H), cd = cg.getImageData(0, 0, W, CH).data, am = ag.getImageData(0, 0, W / 2, H / 2).data;
  for (let y = 0; y < CH; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4, m = (((y >> 1) * (W / 2) + (x >> 1)) * 4); const a = (cd[i + 3] / 255) * (am[m] / 255) * (1 - am[m + 2] / 255);
    for (let k = 0; k < 3; k++) pd.data[i + k] = pd.data[i + k] * (1 - a) + cd[i + k] * a; }
  pg.putImageData(pd, 0, 0);
  fs.writeFileSync(`${TMP}/trenca_preview.png`, pv.toBuffer('image/png'));
}
for (const f of ['picture.webp', 'clouds.webp', 'aux.webp', 'life.json']) log(f, fs.statSync(`${OUT}/${f}`).size);
