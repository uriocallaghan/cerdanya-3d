// Bakes the panoramas: for each viewpoint, casts 4096 rays over 360° against
// the z11 DEM and writes
//   pano/<id>.webp   G-buffer, 2048 × rows (lossless): R = log distance,
//                    G = land cover, B = sun shading. Row 0 = top.
//   pano/<id>r.webp  ridgelines, 4096 × 2(K+1) (lossless): for each depth layer
//                    the precise skyline (16 bit), how big the depth jump behind
//                    it is, and the cover / distance of the ridge itself.
//   pano/views.json  viewpoints, layer distances, projected places and summits.
// usage: node scripts/propostes/panorama/bake.mjs [previewDir]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { OUT, MPP, toPx, toLngLat, bilinear, clamp } from './lib.mjs';
import { buildTerrain, COVER, SUN } from './terrain.mjs';
import { VIEWS, SUMMITS } from './views.mjs';

const previewDir = process.argv[2];
const only = process.argv[3];
const NC = 4096, GC = 2048, ROW_DEG = 360 / GC / 2;
const D0 = 80, DMAX = 60000, LOGR = Math.log(DMAX / D0);
const R_EARTH = 6371000, CURV = (1 - 0.13) / (2 * R_EARTH);
const K = 10; // depth thresholds → K+1 layers

const T = await buildTerrain();
const { dem, valid, W, H, shade, cover, CW, CH } = T;
const demAt = (x, y) => bilinear(dem, W, H, x, y);
const validAt = (x, y) => x >= 1 && y >= 1 && x < W - 2 && y < H - 2 && valid[(y | 0) * W + (x | 0)] && valid[(y | 0) * W + (x | 0) + 1] && valid[((y | 0) + 1) * W + (x | 0)] && valid[((y | 0) + 1) * W + (x | 0) + 1];
const dEnc = (d) => clamp(Math.round((255 * Math.log(d / D0)) / LOGR), 1, 254);

// ---- summits: DEM maxima -------------------------------------------------
const maxima = [];
{
  const R1 = 16;
  for (let y = R1; y < H - R1; y++)
    for (let x = R1; x < W - R1; x++) {
      const i = y * W + x, z = dem[i];
      if (z < 1850) continue;
      let top = true;
      for (let yy = -R1; yy <= R1 && top; yy++)
        for (let xx = -R1; xx <= R1; xx++) {
          if (xx * xx + yy * yy > R1 * R1) continue;
          const zz = dem[i + yy * W + xx];
          if (zz > z || (zz === z && (yy < 0 || (yy === 0 && xx < 0)))) { top = false; break; }
        }
      if (top) maxima.push({ x, y, z, name: null, alt: Math.round(z / 10) * 10 });
    }
  for (const s of SUMMITS) {
    const [px, py] = toPx(s.lng, s.lat), r = 500 / MPP;
    let bz = 0, bx = 0, by = 0;
    for (let y = Math.floor(py - r); y <= py + r; y++)
      for (let x = Math.floor(px - r); x <= px + r; x++)
        if (Math.hypot(x - px, y - py) <= r && dem[y * W + x] > bz) { bz = dem[y * W + x]; bx = x; by = y; }
    const ok = bz > 0 && (s.alt == null || Math.abs(bz - s.alt) < 60);
    console.log(`summit ${s.name.padEnd(24)} ${s.alt ?? '    '}  → DEM top ${Math.round(bz)} m ${ok ? 'OK' : 'REJECTED'}`);
    if (!ok) continue;
    // replace any anonymous maximum standing on the same top
    for (let k = maxima.length - 1; k >= 0; k--) if (Math.hypot(maxima[k].x - bx, maxima[k].y - by) * MPP < 900) maxima.splice(k, 1);
    maxima.push({ x: bx, y: by, z: bz, name: s.name, alt: s.alt ?? Math.round(bz / 10) * 10 });
  }
  console.log(maxima.length, 'DEM maxima');
}

fs.mkdirSync(OUT, { recursive: true });
const meta = { sun: SUN, cols: NC, gcols: GC, rowDeg: ROW_DEG, d0: D0, dmax: DMAX, views: [] };

for (const v of VIEWS) {
  if (only && v.id !== only) continue;
  let [ex, ey] = toPx(v.lng, v.lat);
  if (v.open) {
    const { r, a0, a1 } = v.open, rp = r / MPP, span = (a1 - a0 + 360) % 360;
    let best = 1e9, bx = ex, by = ey;
    for (let y = Math.floor(ey - rp); y <= ey + rp; y++)
      for (let x = Math.floor(ex - rp); x <= ex + rp; x++) {
        if (Math.hypot(x - ex, y - ey) > rp || !validAt(x - 1, y - 1) || !validAt(x + 1, y + 1)) continue;
        const zc = demAt(x + 0.5, y + 0.5) + 12;
        let sum = 0, n = 0;
        for (let a = 0; a <= span; a += 4) {
          const az = ((a0 + a) * Math.PI) / 180, dx = Math.sin(az) / MPP, dy = -Math.cos(az) / MPP;
          let m = -90;
          for (let d = 120; d < 2600; d += 60) {
            const ang = Math.atan2(demAt(x + 0.5 + dx * d, y + 0.5 + dy * d) - zc, d);
            if (ang > m) m = ang;
          }
          sum += Math.max(m, -0.14); n++; // no extra credit below −8°
        }
        if (sum / n < best) { best = sum / n; bx = x + 0.5; by = y + 0.5; }
      }
    ex = bx; ey = by;
  }
  const ground = demAt(ex, ey), z0 = ground + (v.eye ?? 12);
  const [elng, elat] = toLngLat(ex, ey);
  const A_BOTTOM = (v.rim ?? -8) - 2.5;

  // ---- cast -------------------------------------------------------------
  const visD = [], visA = [], visGap = [], visC = [], visS = []; // per column: visible samples
  let aTop = 2;
  const cols = [];
  for (let c = 0; c < NC; c++) {
    const az = (c / NC) * 2 * Math.PI, dx = Math.sin(az) / MPP, dy = -Math.cos(az) / MPP;
    const D = [], A = [], G = [], C = [], S = [];
    let maxA = -90, lastVis = 0, occluded = false;
    for (let d = v.near ?? 140; d < DMAX; d += Math.max(16, d * 0.0035)) {
      const x = ex + dx * d, y = ey + dy * d;
      if (x < 1 || y < 1 || x > W - 2 || y > H - 2) break;
      if (!validAt(x, y)) { occluded = true; continue; }
      const z = demAt(x, y);
      const a = (Math.atan2(z - z0 - d * d * CURV, d) * 180) / Math.PI;
      if (a > maxA) {
        D.push(d); A.push(a); G.push(occluded && lastVis ? lastVis : 0);
        C.push(cover[((y * 2) | 0) * CW + ((x * 2) | 0)] || COVER.MEADOW);
        S.push(bilinear(shade, W, H, x, y));
        maxA = a; lastVis = d; occluded = false;
      } else occluded = true;
    }
    cols.push({ D, A, G, C, S });
    if (maxA > aTop) aTop = maxA;
  }
  const A_TOP = Math.ceil(aTop + 0.8), ROWS = Math.round((A_TOP - A_BOTTOM) / ROW_DEG);

  // ---- depth thresholds: put them inside the depth jumps -------------------
  const NCAND = 140, cand = [], gain = new Float64Array(NCAND), cut = new Float64Array(NCAND);
  for (let k = 0; k < NCAND; k++) cand.push(350 * Math.exp((k / (NCAND - 1)) * Math.log(42000 / 350)));
  const gaps = []; // [d1, d2, w, alive]
  for (const col of cols) {
    const { D, G } = col;
    for (let i = 0; i < D.length; i++) {
      if (G[i]) gaps.push([G[i], D[i], Math.min(1, Math.log(D[i] / G[i]) / 0.5), 1]);
      else if (i > 0) { // continuous stretch D[i-1]..D[i]
        for (let k = 0; k < NCAND; k++) if (cand[k] > D[i - 1] && cand[k] <= D[i]) cut[k]++;
      }
    }
  }
  const picks = [];
  for (let n = 0; n < K; n++) {
    gain.fill(0);
    for (const g of gaps) if (g[3]) for (let k = 0; k < NCAND; k++) if (cand[k] > g[0] * 1.02 && cand[k] < g[1] * 0.98) gain[k] += g[2];
    let best = -1, bs = -1e9;
    for (let k = 0; k < NCAND; k++) {
      if (picks.some((p) => Math.abs(Math.log(cand[k] / p)) < 0.2)) continue;
      const s = gain[k] - 0.3 * cut[k];
      if (s > bs) { bs = s; best = k; }
    }
    if (best < 0) break;
    const t = cand[best];
    picks.push(t);
    for (const g of gaps) if (t > g[0] && t < g[1]) g[3] = 0;
  }
  picks.sort((a, b) => a - b);
  const thr = [...picks, Infinity];

  // ---- ridgelines per layer ---------------------------------------------
  const NL = thr.length;
  const ridge = Buffer.alloc(NC * NL * 2 * 3);
  const A_OFF = 40; // degrees added before the 16-bit encoding (1/500°)
  const skyline = new Float32Array(NC);
  for (let c = 0; c < NC; c++) {
    const { D, A, G, C, S } = cols[c];
    let i = -1;
    for (let l = 0; l < NL; l++) {
      while (i + 1 < D.length && D[i + 1] <= thr[l]) i++;
      const a = i >= 0 ? A[i] : -30;
      // what is behind the ridge: a jump (gap), nothing (sky) or the same slope continuing
      let gap = 0;
      if (i + 1 >= D.length) gap = 255;
      else if (G[i + 1]) gap = clamp(Math.round(Math.log(D[i + 1] / G[i + 1]) * 90), 1, 254);
      const enc = clamp(Math.round((a + A_OFF) * 500), 0, 65535);
      let o = ((l * 2) * NC + c) * 3;
      ridge[o] = enc >> 8; ridge[o + 1] = enc & 255; ridge[o + 2] = gap;
      o = ((l * 2 + 1) * NC + c) * 3;
      ridge[o] = i >= 0 ? C[i] : 0; ridge[o + 1] = i >= 0 ? dEnc(D[i]) : 0; ridge[o + 2] = i >= 0 ? Math.round(S[i] * 255) : 0;
      if (l === NL - 1) skyline[c] = a;
    }
  }

  // ---- G-buffer -------------------------------------------------------------
  const gb = Buffer.alloc(GC * ROWS * 3);
  for (let gc = 0; gc < GC; gc++) {
    const { D, A, C, S } = cols[gc * 2];
    let r = 0; // next row to fill, from the bottom
    // under the first sample: the meadow at your feet
    const r0 = D.length ? Math.min(ROWS, Math.floor((A[0] - A_BOTTOM) / ROW_DEG + 0.5)) : 0;
    for (; r < r0; r++) { const o = ((ROWS - 1 - r) * GC + gc) * 3; gb[o] = 1; gb[o + 1] = COVER.MEADOW; gb[o + 2] = 165; }
    for (let i = 0; i < D.length; i++) {
      const rTo = Math.min(ROWS, Math.floor((A[i] - A_BOTTOM) / ROW_DEG + 0.5));
      for (; r < rTo; r++) {
        const o = ((ROWS - 1 - r) * GC + gc) * 3;
        gb[o] = dEnc(D[i]); gb[o + 1] = C[i]; gb[o + 2] = Math.round(S[i] * 255);
      }
    }
    for (; r < ROWS; r++) gb[((ROWS - 1 - r) * GC + gc) * 3] = 255;
  }
  await sharp(gb, { raw: { width: GC, height: ROWS, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, `${v.id}.webp`));
  await sharp(ridge, { raw: { width: NC, height: NL * 2, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, `${v.id}r.webp`));

  // ---- places and summits ------------------------------------------------------
  const project = (px, py, lift) => {
    const ddx = (px - ex) * MPP, ddy = (py - ey) * MPP, d = Math.hypot(ddx, ddy);
    const az = (Math.atan2(ddx, -ddy) * 180) / Math.PI;
    const z = demAt(px, py) + lift;
    const el = (Math.atan2(z - z0 - d * d * CURV, d) * 180) / Math.PI;
    // highest terrain in front of it
    let occ = -90;
    const ux = ddx / d / MPP, uy = ddy / d / MPP;
    for (let s = v.near ?? 140; s < d - 90; s += Math.max(16, s * 0.0035)) {
      const x = ex + ux * s, y = ey + uy * s;
      if (!validAt(x, y)) continue;
      const a = (Math.atan2(demAt(x, y) - z0 - s * s * CURV, s) * 180) / Math.PI;
      if (a > occ) occ = a;
    }
    return { az: (az + 360) % 360, el, d, occ, z: z - lift };
  };
  const r2 = (x) => Math.round(x * 100) / 100;
  const places = [];
  for (const f of T.places) {
    const p = f.properties, [px, py] = toPx(...f.geometry.coordinates);
    if (!validAt(px, py)) continue;
    const q = project(px, py, 10);
    if (q.d < 250) continue;
    places.push({ n: p.name, k: p.kind, p: p.priority, alt: p.altitude ?? Math.round(q.z), az: r2(q.az), el: r2(q.el), km: Math.round(q.d / 100) / 10, occ: r2(q.occ), vis: q.el > q.occ - 0.03 ? 1 : 0 });
  }
  const peaks = [];
  for (const m of maxima) {
    const q = project(m.x + 0.5, m.y + 0.5, 0);
    if (q.d < 1200) continue;
    const sky = skyline[Math.round((q.az / 360) * NC) % NC];
    if (q.el < q.occ - 0.04) continue; // hidden
    peaks.push({ n: m.name, alt: m.alt, az: r2(q.az), el: r2(Math.max(q.el, q.occ)), km: Math.round(q.d / 100) / 10, sky: sky - q.el < 0.2 ? 1 : 0 });
  }
  const nvis = places.filter((p) => p.vis).length;
  console.log(`${v.id}: eye ${Math.round(z0)} m at ${elng.toFixed(4)},${elat.toFixed(4)} · rows ${ROWS} (${A_BOTTOM}°…${A_TOP}°) · layers at ${picks.map((p) => (p / 1000).toFixed(1)).join(' ')} km · ${nvis}/${places.length} places visible, ${peaks.length} summits`);
  meta.views.push({ id: v.id, name: v.name, sub: v.sub, lng: +elng.toFixed(5), lat: +elat.toFixed(5), alt: Math.round(ground), look: v.look, rim: v.rim, herd: v.herd, rows: ROWS, bottom: A_BOTTOM, top: +(A_BOTTOM + ROWS * ROW_DEG).toFixed(4), aOff: A_OFF, thr: picks.map((p) => Math.round(p)), places, peaks });

  // ---- preview -------------------------------------------------------------
  if (previewDir) {
    const pal = [[160, 200, 240], [165, 210, 100], [190, 190, 110], [45, 105, 80], [190, 180, 200], [255, 255, 255], [235, 110, 80], [80, 150, 240], [235, 205, 110], [105, 180, 90], [190, 225, 125], [180, 130, 90], [160, 160, 80]];
    const img = Buffer.alloc(GC * ROWS * 3);
    for (let i = 0; i < GC * ROWS; i++) {
      const d = gb[i * 3], c = gb[i * 3 + 1], s = gb[i * 3 + 2] / 255;
      let p = pal[c];
      if (d === 255) p = [150, 195, 240];
      const f = d === 255 ? 0 : clamp((d / 255 - 0.45) * 1.5), k = d === 255 ? 1 : 0.55 + 0.6 * s;
      for (let j = 0; j < 3; j++) img[i * 3 + j] = clamp(p[j] * k * (1 - f) + [185, 200, 235][j] * f, 0, 255);
    }
    // layer skylines as thin lines
    for (let l = 0; l < NL; l++) for (let c = 0; c < NC; c += 2) {
      const o = ((l * 2) * NC + c) * 3, a = (ridge[o] * 256 + ridge[o + 1]) / 500 - A_OFF, gap = ridge[o + 2];
      const r = ROWS - 1 - Math.round((a - A_BOTTOM) / ROW_DEG);
      if (r >= 0 && r < ROWS && gap > 20) { const q = (r * GC + (c >> 1)) * 3; img[q] *= 0.6; img[q + 1] *= 0.6; img[q + 2] *= 0.7; }
    }
    await sharp(img, { raw: { width: GC, height: ROWS, channels: 3 } }).png().toFile(path.join(previewDir, `prev-${v.id}.png`));
  }
}
if (!only) fs.writeFileSync(path.join(OUT, 'views.json'), JSON.stringify(meta));
for (const f of fs.readdirSync(OUT)) console.log(f, fs.statSync(path.join(OUT, f)).size);
