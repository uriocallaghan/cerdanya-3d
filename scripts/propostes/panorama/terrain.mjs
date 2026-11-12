// Territory-wide rasters the panoramas are cast against: land cover (from the
// orthophoto, used only as information), sun shading with cast shadows, and
// the rivers (flow accumulation on the DEM).
import fs from 'node:fs';
import path from 'node:path';
import { mosaic, loadDem, box, clamp, toPx, MPP, PUBLIC, rng } from './lib.mjs';

export const COVER = {
  NONE: 0, MEADOW: 1, ALPINE: 2, FOREST: 3, ROCK: 4, SNOW: 5, VILLAGE: 6, WATER: 7,
  F_GOLD: 8, F_GREEN: 9, F_LIGHT: 10, F_EARTH: 11, SCRUB: 12,
};

// Afternoon sun in the south-west.
export const SUN = { az: 236, alt: 40 };

export async function buildTerrain() {
  const { dem, inside, W, H } = await loadDem();
  const valid = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) valid[i] = dem[i] > 400 ? 1 : 0;

  // Smoothed DEM (normalised blur so the 0 m outside never leaks in).
  const vf = Float32Array.from(valid), dz = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) dz[i] = valid[i] ? dem[i] : 0;
  const bz = box(dz, W, H, 1), bv = box(vf, W, H, 1);
  const demS = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) demS[i] = valid[i] ? bz[i] / Math.max(bv[i], 1e-3) : 0;

  // ---- sun shading -------------------------------------------------------
  const sa = (SUN.az * Math.PI) / 180, sl = (SUN.alt * Math.PI) / 180;
  const Lx = Math.sin(sa) * Math.cos(sl), Ln = Math.cos(sa) * Math.cos(sl), Lz = Math.sin(sl);
  const shade = new Float32Array(W * H), slope = new Float32Array(W * H), south = new Float32Array(W * H);
  const tanAlt = Math.tan(sl), sdx = Math.sin(sa), sdy = -Math.cos(sa);
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (!valid[i]) continue;
      const zl = valid[i - 1] ? demS[i - 1] : demS[i], zr = valid[i + 1] ? demS[i + 1] : demS[i];
      const zu = valid[i - W] ? demS[i - W] : demS[i], zd = valid[i + W] ? demS[i + W] : demS[i];
      const gx = (zr - zl) / (2 * MPP), gn = (zu - zd) / (2 * MPP); // d/d east, d/d north
      const inv = 1 / Math.hypot(gx, gn, 1);
      let l = (-gx * Lx - gn * Ln + Lz) * inv;
      slope[i] = (Math.atan(Math.hypot(gx, gn)) * 180) / Math.PI;
      south[i] = gn * inv * 3; // > 0: faces south
      // cast shadow
      let sh = false;
      const z0 = dem[i] + 6;
      for (let s = 2; s < 140; s += 1.5) {
        const px = x + sdx * s, py = y + sdy * s;
        if (px < 1 || py < 1 || px > W - 2 || py > H - 2) break;
        const zz = dem[(py | 0) * W + (px | 0)];
        if (zz > z0 + s * MPP * tanAlt) { sh = true; break; }
      }
      if (sh) l = Math.min(l, 0.12) * 0.6;
      shade[i] = clamp(l);
    }

  // ---- rivers: priority flood + accumulation ----------------------------
  const acc = new Float32Array(W * H).fill(1), parent = new Int32Array(W * H).fill(-1);
  {
    const heapI = new Int32Array(W * H), heapZ = new Float32Array(W * H);
    let hn = 0;
    const push = (i, z) => {
      let k = hn++;
      while (k > 0) {
        const p = (k - 1) >> 1;
        if (heapZ[p] <= z) break;
        heapI[k] = heapI[p]; heapZ[k] = heapZ[p]; k = p;
      }
      heapI[k] = i; heapZ[k] = z;
    };
    const pop = () => {
      const top = heapI[0], tz = heapZ[0];
      const li = heapI[--hn], lz = heapZ[hn];
      let k = 0;
      for (;;) {
        let c = 2 * k + 1;
        if (c >= hn) break;
        if (c + 1 < hn && heapZ[c + 1] < heapZ[c]) c++;
        if (heapZ[c] >= lz) break;
        heapI[k] = heapI[c]; heapZ[k] = heapZ[c]; k = c;
      }
      heapI[k] = li; heapZ[k] = lz;
      popZ = tz;
      return top;
    };
    let popZ = 0;
    const seen = new Uint8Array(W * H), order = new Int32Array(W * H);
    let on = 0;
    for (let y = 1; y < H - 1; y++)
      for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!valid[i]) continue;
        if (!valid[i - 1] || !valid[i + 1] || !valid[i - W] || !valid[i + W]) { seen[i] = 1; push(i, dem[i]); }
      }
    const nb = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
    while (hn) {
      const i = pop(), z = popZ;
      order[on++] = i;
      for (const o of nb) {
        const j = i + o;
        if (!valid[j] || seen[j]) continue;
        seen[j] = 1; parent[j] = i;
        push(j, Math.max(dem[j], z + 0.01));
      }
    }
    for (let k = on - 1; k >= 0; k--) { const i = order[k]; if (parent[i] >= 0) acc[parent[i]] += acc[i]; }
  }

  // ---- lakes: perfectly flat DEM patches up high ------------------------
  const lake = new Uint8Array(W * H);
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      const i = y * W + x;
      if (!valid[i] || dem[i] < 1500) continue;
      let mn = 1e9, mx = -1e9;
      for (let yy = -2; yy <= 2; yy++) for (let xx = -2; xx <= 2; xx++) { const z = dem[i + yy * W + xx]; if (z < mn) mn = z; if (z > mx) mx = z; }
      if (mx - mn < 0.6) lake[i] = 1;
    }
  // grow lakes by 2 px (the test above erodes them)
  const lake2 = new Uint8Array(W * H);
  for (let y = 3; y < H - 3; y++)
    for (let x = 3; x < W - 3; x++) {
      const i = y * W + x;
      let f = 0;
      for (let yy = -2; yy <= 2 && !f; yy++) for (let xx = -2; xx <= 2; xx++) if (lake[i + yy * W + xx]) { f = 1; break; }
      lake2[i] = f;
    }

  // ---- land cover on the 2× grid (z12 orthophoto) ------------------------
  const CW = W * 2, CH = H * 2;
  const o = await mosaic('imagery', 12, 2065, 2072, 1510, 1516);
  const OX = 256, OY = 0;
  const lum = new Float32Array(CW * CH), red = new Float32Array(CW * CH), grn = new Float32Array(CW * CH), has = new Float32Array(CW * CH);
  for (let y = 0; y < o.H; y++)
    for (let x = 0; x < o.W; x++) {
      const s = (y * o.W + x) * 4;
      if (o.data[s + 3] < 200) continue;
      const i = (y + OY) * CW + x + OX, r = o.data[s], g = o.data[s + 1], b = o.data[s + 2];
      lum[i] = 0.3 * r + 0.59 * g + 0.11 * b;
      red[i] = r - g; // warm / tan
      grn[i] = g - (r + b) / 2; // green
      has[i] = 1;
    }
  const nb = (a, r) => { const s = box(a, CW, CH, r), n = box(has, CW, CH, r); for (let i = 0; i < s.length; i++) s[i] = n[i] > 0.01 ? s[i] / n[i] : 0; return s; };
  const lum1 = nb(lum, 1), red2 = nb(red, 2), grn2 = nb(grn, 2), lum3 = nb(lum, 3), lumWide = nb(lum, 60);

  // sector mask (the two national orthophotos are graded very differently)
  const places = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'data/places.geojson'), 'utf8')).features;
  const cover = new Uint8Array(CW * CH);
  const R = rng(7);
  const noise = new Float32Array(CW * CH);
  { const n0 = new Float32Array(CW * CH); for (let i = 0; i < n0.length; i++) n0[i] = R(); noise.set(box(n0, CW, CH, 6)); }
  for (let y = 0; y < CH; y++)
    for (let x = 0; x < CW; x++) {
      const i = y * CW + x, d = (y >> 1) * W + (x >> 1);
      if (!valid[d]) continue;
      const z = dem[d], sl = slope[d], so = south[d], nz = (noise[i] - 0.5) * 14; // ≈ ±1
      const L = lum1[i], rel = L / Math.max(lumWide[i], 1), ok = has[i] > 0;
      let c;
      const snowLine = 2660 + clamp(so, -1, 1) * 90 + nz * 70;
      if (z > snowLine && sl < 42) c = COVER.SNOW;
      else if (lake2[d]) c = COVER.WATER;
      else if ((z > 2050 && sl > 27) || (z > 2450 && sl > 15) || (z > 1500 && sl > 36) || (ok && z > 2000 && L > 150 && Math.abs(red2[i]) < 14 && grn2[i] < 6))
        c = COVER.ROCK;
      else if (ok && z < 2300 + nz * 60 && (L < 62 || (L < 78 && rel < 0.9)) && !(z < 1300 && sl < 4 && L > 50))
        c = COVER.FOREST;
      else if (z < 1560 && sl < 8) {
        // the plain: a quilt of fields
        if (!ok) c = COVER.F_GREEN;
        else if (lum3[i] < 58) c = COVER.FOREST; // riverside woods, hedges
        else if (red2[i] > 15 && lum3[i] > 104) c = COVER.F_GOLD;
        else if (red2[i] > 10) c = COVER.F_EARTH;
        else if (grn2[i] > 14 || lum3[i] < 88) c = COVER.F_GREEN;
        else c = COVER.F_LIGHT;
      } else if (z > 1950 + nz * 80) c = COVER.ALPINE;
      else if (ok && red2[i] > 20 && z > 1300 && sl > 12 && so > 0.15) c = COVER.SCRUB;
      else c = COVER.MEADOW;
      cover[i] = c;
    }
  // majority filter on the plain so the fields read as clean patches
  {
    const src = cover.slice(), cnt = new Uint8Array(16);
    for (let y = 2; y < CH - 2; y++)
      for (let x = 2; x < CW - 2; x++) {
        const i = y * CW + x, c = src[i];
        if (c < COVER.F_GOLD || c > COVER.F_EARTH) continue;
        cnt.fill(0);
        for (let yy = -2; yy <= 2; yy++) for (let xx = -2; xx <= 2; xx++) cnt[src[i + yy * CW + xx]]++;
        let best = c, bn = 0;
        for (let k = COVER.F_GOLD; k <= COVER.F_EARTH; k++) if (cnt[k] > bn) { bn = cnt[k]; best = k; }
        cover[i] = best;
      }
  }
  // rivers
  for (let y = 1; y < H - 1; y++)
    for (let x = 1; x < W - 1; x++) {
      const d = y * W + x;
      if (acc[d] > 9000 && dem[d] < 1700) {
        const big = acc[d] > 40000;
        for (let yy = 0; yy < 2; yy++) for (let xx = big ? -1 : 0; xx < 2; xx++) cover[(y * 2 + yy) * CW + x * 2 + xx] = COVER.WATER;
      }
    }
  // villages
  for (const f of places) {
    const p = f.properties, [px, py] = toPx(...f.geometry.coordinates);
    const rad = (p.kind === 'town' ? 520 : p.kind === 'village' ? (p.priority >= 3 ? 330 : 210) : 120) / (MPP / 2);
    const cx = px * 2, cy = py * 2;
    for (let y = Math.floor(cy - rad); y <= cy + rad; y++)
      for (let x = Math.floor(cx - rad); x <= cx + rad; x++) {
        if (x < 0 || y < 0 || x >= CW || y >= CH) continue;
        const dd = Math.hypot(x - cx, (y - cy) * 1.25) / rad, i = y * CW + x;
        if (dd < 0.75 + noise[i] * 0.6 - 0.1 && valid[(y >> 1) * W + (x >> 1)] && cover[i] !== COVER.WATER) cover[i] = COVER.VILLAGE;
      }
  }
  return { dem, demS, valid, inside, W, H, shade, slope, cover, CW, CH, acc, places };
}
