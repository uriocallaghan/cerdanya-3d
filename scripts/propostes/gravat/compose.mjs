// Composition of the plate: tone design, regions, hatch layers, sky, objects.
import fs from 'node:fs';
import path from 'node:path';
import { traceLayer, lineField, rng, boxBlur } from './hatch.mjs';
import { emitLine, simplify, encode, rasterPreview } from './emit.mjs';
import { makeSky } from './sky.mjs';
import { Mask, fir, forestTrees, line } from './objects.mjs';
import { places, lng2x, lat2y } from './data.mjs';
import { lngLatToWorld } from './terrain.mjs';
import { building, village } from './villages.mjs';
import { makeForeground, sheep, cow } from './foreground.mjs';
import { makeWash } from './wash.mjs';
import { riverNetwork, lakes } from './rivers.mjs';

const hash2 = (x, y) => { let n = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
};
const fbm = (x, y) => vnoise(x, y) * 0.5 + vnoise(x * 2.1, y * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3) * 0.2;
export { hash2, vnoise, fbm };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// regions
export const R = { SKY: 0, MEADOW: 1, FOREST: 2, SNOW: 3, WATER: 4, ROCK: 5, CLOUD: 6, FG: 8, PATH: 9, FIELD0: 1000 };

// ------------------------------------------------------------------ fields (parcels)
function parcelAt(X, Y) {
  const B = 1400; // macro block for orientation
  const bx = Math.floor(X / B), by = Math.floor(Y / B);
  const th = hash2(bx * 7 + 3, by * 13 + 1) * Math.PI;
  const c = Math.cos(th), s = Math.sin(th);
  // rotate into block frame, stretch
  const u = (X * c + Y * s) / 2.1, v = -X * s + Y * c;
  const S = 210;
  const gu = Math.floor(u / S), gv = Math.floor(v / S);
  let best = 1e18, id = 0, bu = 0, bv = 0;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const cu = gu + i, cv = gv + j;
    const pu = (cu + 0.15 + hash2(cu * 31 + bx, cv * 17 + by) * 0.7) * S, pv = (cv + 0.15 + hash2(cu * 11 - by, cv * 29 + bx) * 0.7) * S;
    const d = (pu - u) ** 2 + (pv - v) ** 2;
    if (d < best) { best = d; id = ((cu & 1023) << 10 | (cv & 1023)) ^ ((bx & 63) << 20) ^ ((by & 63) << 26); bu = cu; bv = cv; }
  }
  const hh = hash2(bu * 3 + bx * 101, bv * 5 + by * 97);
  const ang = th + (hh < 0.55 ? 0 : Math.PI / 2) + (hash2(bu, bv) - 0.5) * 0.25;
  const kind = hash2(bu * 7 + 1, bv * 3 + 2);
  return { id: (id >>> 0) % 2000000000, ang, kind, hh };
}
const FIELD_TONES = [0.03, 0.13, 0.22, 0.32, 0.46];
function fieldTone(kind) {
  return kind < 0.24 ? FIELD_TONES[0] : kind < 0.5 ? FIELD_TONES[1] : kind < 0.72 ? FIELD_TONES[2] : kind < 0.88 ? FIELD_TONES[3] : FIELD_TONES[4];
}

export async function compose(T, lc, G, { prevDir, lap }) {
  const { W, H, cam } = G;
  const N = W * H;
  const tone = new Float32Array(N);
  const region = new Int32Array(N);
  const sep = new Float32Array(N);
  const d1x = new Float32Array(N), d1y = new Float32Array(N);
  const fieldMask = new Uint8Array(N);
  const fieldKind = new Float32Array(N);
  const sky = makeSky(W, H, G);
  const fg = makeForeground(W, H);

  for (let i = 0; i < N; i++) {
    const d = G.dist[i];
    {
      const x = i % W, y = (i / W) | 0;
      if (y > 1660 && fg.isFG(x, y)) {
        const e = fg.edge(x);
        const k = Math.min(1, (y - e) / (H - e + 1));
        region[i] = fg.isPath(x, y) ? R.PATH : R.FG;
        tone[i] = fg.fgTone(x, y);
        sep[i] = 4.6 + 4.2 * k;
        const [ddx, ddy] = fg.fgDir(x, y);
        const l = Math.hypot(ddx, ddy) || 1;
        d1x[i] = ddx / l; d1y[i] = ddy / l;
        G.dist[i] = 40 + (H - y) * 0.2;
        continue;
      }
    }
    if (d === 0) { region[i] = R.SKY; sep[i] = 4.2; continue; }
    const X = G.wx[i], Y = G.wy[i], z = G.wz[i];
    const lam = G.lam[i];
    const fog = 1 - Math.exp(-d / 24000);
    const near = Math.exp(-d / 700);
    sep[i] = 3.2 + 4.6 * near + 0.5 * Math.exp(-d / 4000);
    const snowZ = 2430 + 160 * (fbm(X / 900, Y / 900) - 0.5) + (G.slope[i] > 0.75 ? 400 : 0);
    let reg, t;
    let dx = G.cdx[i], dy = G.cdy[i];
    const cw = G.cw[i];
    if (z > snowZ) {
      reg = R.SNOW;
      t = clamp((0.62 - lam) * 0.75, 0, 0.5) + (G.shade[i] > 0.3 ? 0.12 : 0);
    } else if (G.slope[i] > 0.85 || (z > 2250 && G.forest[i] < 0.35) || (z > 2050 && G.slope[i] > 0.6)) {
      reg = R.ROCK;
      t = 0.12 + 0.62 * Math.pow(1 - lam, 1.3);
      dx = G.fdx[i]; dy = G.fdy[i];
    } else if (G.water[i] > 0.5 && d > 1500) {
      reg = R.WATER; t = 0.16; dx = 1; dy = 0;
    } else if (G.forest[i] > (z < 1320 ? 0.8 : 0.55)) {
      reg = R.FOREST;
      t = 0.5 + 0.38 * (1 - lam);
    } else if (z < 1300 && G.slope[i] < 0.14 && d > 350) {
      const P = parcelAt(X, Y);
      reg = R.FIELD0 + (P.id % 1000000);
      fieldMask[i] = 1; fieldKind[i] = P.kind;
      t = fieldTone(P.kind) + 0.18 * (1 - lam) - 0.05;
      // world hatch direction -> screen
      const eps = Math.max(2, d * 0.004);
      const p0 = cam.project(X, Y, z), p1 = cam.project(X + Math.cos(P.ang) * eps, Y + Math.sin(P.ang) * eps, z);
      dx = p1[0] - p0[0]; dy = p1[1] - p0[1];
      const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    } else {
      reg = R.MEADOW;
      t = 0.1 + 0.55 * Math.pow(1 - lam, 1.4);
    }
    if (reg !== R.ROCK && !(reg >= R.FIELD0) && reg !== R.WATER) {
      // flat ground: contour direction is undefined, lean to horizontal
      const k = clamp(cw, 0, 1);
      dx = dx * k + (1 - k) * (dx >= 0 ? 1 : -1); dy = dy * k;
      const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
    }
    // atmosphere: distance lightens and flattens
    t = t * (1 - 0.45 * fog) + 0.03 * fog;
    // foreground repoussoir weight
    t += 0.1 * near;
    tone[i] = clamp(t, 0, 1);
    region[i] = reg;
    d1x[i] = dx; d1y[i] = dy;
  }
  lap('tone');

  // ---------------- the Segre and its tributaries, the lake by Puigcerdà
  const bankStrokes = [];
  {
    const fillQuad = (q, dref) => {
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let k = 0; k < q.length; k += 2) { x0 = Math.min(x0, q[k]); x1 = Math.max(x1, q[k]); y0 = Math.min(y0, q[k + 1]); y1 = Math.max(y1, q[k + 1]); }
      for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(H - 1, Math.ceil(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(W - 1, Math.ceil(x1)); x++) {
        let inside = false;
        for (let a = 0, b = q.length / 2 - 1; a < q.length / 2; b = a++) {
          const ax = q[b * 2], ay = q[b * 2 + 1], bx = q[a * 2], by = q[a * 2 + 1];
          if ((ay > y + 0.5) !== (by > y + 0.5) && x + 0.5 < ((bx - ax) * (y + 0.5 - ay)) / (by - ay) + ax) inside = !inside;
        }
        if (!inside) continue;
        const i = y * W + x;
        if (region[i] === R.FG || region[i] === R.PATH || region[i] === R.SKY) continue;
        if (Math.abs(G.dist[i] - dref) > dref * 0.07 + 30) continue;
        region[i] = R.WATER; tone[i] = 0.12; d1x[i] = 1; d1y[i] = 0; fieldMask[i] = 1;
      }
    };
    const net = riverNetwork(T, 26000);
    for (const pts of net) {
      const S = [];
      for (let k = 0; k < pts.length; k++) {
        const P = pts[k], a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)];
        let tx = b.X - a.X, ty = b.Y - a.Y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        const z = G.height(P.X, P.Y) + 1;
        const c = cam.project(P.X, P.Y, z);
        const d = c[2];
        if (d < 800) { S.push(null); continue; }
        const E = clamp(d / 2000, 1.6, 4.2);
        const wm = (5 + 24 * Math.sqrt(P.acc / 100000)) * Math.min(E, 3.2);
        let L = cam.project(P.X - ty * wm / 2, P.Y + tx * wm / 2, z), Rr = cam.project(P.X + ty * wm / 2, P.Y - tx * wm / 2, z);
        // keep at least a hair of water visible when seen edge-on
        const th = Math.abs(L[1] - Rr[1]);
        
        const xi = Math.round(c[0]), yi = Math.round(c[1]);
        const vis = xi >= 0 && yi >= 0 && xi < W && yi < H && Math.abs(G.dist[yi * W + xi] - d) < d * 0.06 + 30 && region[yi * W + xi] !== R.FG;
        S.push(vis ? { c, L, R: Rr, d, E } : null);
      }
      let run = [];
      const flushRun = () => {
        if (run.length >= 3) {
          // smooth the projected centreline, then offset it on screen by the foreshortened half-width
          const n = run.length;
          const C = run.map((q, k) => {
            let sx = 0, sy = 0, c = 0;
            for (let j = Math.max(0, k - 2); j <= Math.min(n - 1, k + 2); j++) { sx += run[j].c[0]; sy += run[j].c[1]; c++; }
            return [sx / c, sy / c];
          });
          const Lp = [], Rp = [];
          for (let k = 0; k < n; k++) {
            const a2 = C[Math.max(0, k - 1)], b2 = C[Math.min(n - 1, k + 1)];
            let tx = b2[0] - a2[0], ty = b2[1] - a2[1]; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
            const q = run[k];
            const ht = Math.max(1.3, Math.hypot(q.L[0] - q.R[0], q.L[1] - q.R[1]) / 2);
            Lp.push([C[k][0] + ty * ht, C[k][1] - tx * ht]); Rp.push([C[k][0] - ty * ht, C[k][1] + tx * ht]);
          }
          for (let k = 0; k + 1 < n; k++) fillQuad([Lp[k][0], Lp[k][1], Lp[k + 1][0], Lp[k + 1][1], Rp[k + 1][0], Rp[k + 1][1], Rp[k][0], Rp[k][1]], (run[k].d + run[k + 1].d) / 2);
          for (const [side, P2] of [['L', Lp], ['R', Rp]]) {
            const pp = [], ww = [];
            P2.forEach((pt, k) => { pp.push(pt[0], pt[1]); ww.push((side === 'L' ? 0.45 : 0.75) * (1 - 0.4 * (1 - Math.exp(-run[k].d / 24000)))); });
            let qk = 0;
            for (const st of emitLine(Float32Array.from(pp), () => ww[Math.min(ww.length - 1, qk++)], { seed: 4242 + pp.length, wMin: 0.3 })) bankStrokes.push({ ...st, layer: 11 });
          }
        }
        run = [];
      };
      for (const q of S) { if (q) run.push(q); else flushRun(); }
      flushRun();
    }
    for (const lk of lakes(T)) {
      const z = G.height(lk.X, lk.Y) + 1;
      const poly = [];
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const X = lk.X + Math.cos(a) * lk.rx * Math.cos(lk.ang) - Math.sin(a) * lk.ry * Math.sin(lk.ang);
        const Y = lk.Y + Math.cos(a) * lk.rx * Math.sin(lk.ang) + Math.sin(a) * lk.ry * Math.cos(lk.ang);
        const p = cam.project(X, Y, z); poly.push(p[0], p[1]);
      }
      const d = Math.hypot(lk.X - cam.X, lk.Y - cam.Y);
      fillQuad(poly, d);
      const pp = poly.concat(poly.slice(0, 2));
      for (const st of emitLine(Float32Array.from(pp), () => 0.55, { seed: 77, wMin: 0.3 })) bankStrokes.push({ ...st, layer: 11 });
    }
  }
  lap('rivers');

  const strokes = [];
  const brk = (i0, i1) => {
    const a = G.dist[i0], b = G.dist[i1];
    return Math.abs(a - b) > 0.035 * Math.min(a, b) + 3;
  };
  const sepAt = (x, y) => sep[(Math.min(H - 1, y | 0)) * W + Math.min(W - 1, x | 0)];
  const toneAt = (x, y) => tone[(Math.min(H - 1, y | 0)) * W + Math.min(W - 1, x | 0)];

  // ---------------- objects, front to back, with an occlusion mask
  const mask = new Mask(W, H, 2);
  const objStrokes = [];
  // the great firs: painted into the tone/direction fields, hatched later with the land
  const heroPix = [];
  fg.heroes.forEach((t, k) => {
    for (const st of t.strokes) for (const c of mask.clip(st)) objStrokes.push({ ...c, layer: 10 });
    const [x0, y0, x1, y1] = t.bbox.map(Math.round);
    const claimed = [];
    for (let y = Math.max(0, y0); y < Math.min(H, y1); y++) for (let x = Math.max(0, x0); x < Math.min(W, x1); x++) {
      const i = y * W + x;
      if (mask.at(x + 0.5, y + 0.5)) continue;
      const p = t.paint(x + 0.5, y + 0.5);
      if (!p) continue;
      region[i] = 20 + k; tone[i] = p.tone; d1x[i] = p.dx; d1y[i] = p.dy;
      sep[i] = 3.1 + t.h * 0.0011; G.dist[i] = 5 + k;
      claimed.push(i);
    }
    for (const i of claimed) { const x = i % W, y = (i / W) | 0; mask.fillDisc(x + 0.5, y + 0.5, 0.75); heroPix.push(i); }
  });
  lap('great firs');
  const items = [];
  const rT = rng(99);
  for (const t of forestTrees(G, region, R.FOREST, { seed: 5, minH: 2.3, minDist: 600 })) {
    const fog = 1 - Math.exp(-t.d / 24000);
    const shade = clamp((1 - G.lam[t.i]) * 0.9 * (1 - fog * 0.5) + 0.15, 0, 1);
    items.push({ d: t.d, make: () => fir(t.x, t.y, t.h, shade, rT), fade: 1 - 0.45 * fog });
  }
  // the foreground: ledge, great firs, fence, cows, grass
  for (const it of fg.items) items.push(it);
  // flocks of sheep and a few cows on the open meadows beyond the ledge
  {
    const rr = rng(808);
    const flock = (tx, ty, n, spread, kind) => {
      let best = -1, bd = 1e9;
      for (let y = ty - 60; y < ty + 60; y += 2) for (let x = tx - 80; x < tx + 80; x += 2) {
        const i = y * W + x;
        if (region[i] !== R.MEADOW && !(region[i] >= R.FIELD0)) continue;
        const dd = Math.hypot(x - tx, y - ty);
        if (dd < bd) { bd = dd; best = i; }
      }
      if (best < 0) return;
      const cx = best % W, cy = (best / W) | 0;
      for (let k = 0; k < n; k++) {
        const x = cx + (rr() - 0.5) * spread * 2, y = cy + (rr() - 0.5) * spread * 0.5;
        const i = (y | 0) * W + (x | 0);
        if (region[i] !== R.MEADOW && !(region[i] >= R.FIELD0)) continue;
        const d = G.dist[i];
        const L = (kind === 'cow' ? 3.2 : 2.2) * cam.fy / d * 1.6;
        if (L < 2.5) continue;
        const f = rr() < 0.5 ? 1 : -1;
        items.push({ d, make: () => (kind === 'cow' ? cow(x, y, L, f, rr() < 0.7, rng(k + 9)) : sheep(x, y, L, f, rng(k + 99))) });
      }
    };
    flock(300, 1735, 22, 55, 'sheep');
    flock(120, 1640, 9, 30, 'sheep');
    flock(640, 1590, 5, 30, 'cow');
    flock(470, 1510, 4, 25, 'cow');
  }
  // villages
  const villageTops = [];
  {
    let vs = 300;
    for (const f of places()) {
      const P = f.properties;
      const [X, Y] = lngLatToWorld(T, ...f.geometry.coordinates);
      const z = G.height(X, Y);
      const [sx, sy, d] = cam.project(X, Y, z);
      if (sx < -30 || sx > W + 30 || sy < 0 || sy > H) continue;
      const isTown = P.priority >= 4;
      const far = d > 12000;
      const n = isTown ? 80 : P.priority >= 3 ? 28 : P.priority >= 2 ? (far ? 9 : 13) : far ? 2 : P.kind === 'neighbourhood' ? 5 : P.kind === 'isolated_dwelling' ? 1 : 4;
      const v = village(G, X, Y, n, vs++, { church: P.priority >= 2, towerH: isTown ? 30 : 17, towerW: isTown ? 10 : 7, spread: isTown ? 1.05 : 1 });
      let top = sy;
      for (const part of v.parts) {
        const pz = G.height(part.x, part.y);
        const [px, py, pd] = cam.project(part.x, part.y, pz);
        if (px < -20 || px > W + 20 || py < 0 || py >= H) continue;
        const gi = Math.min(H - 1, Math.round(py)) * W + Math.min(W - 1, Math.max(0, Math.round(px)));
        const gd = G.dist[gi];
        if (!gd || gd < pd * 0.95 - 40) continue; // hidden behind nearer ground
        const fog = 1 - Math.exp(-pd / 24000);
        items.push({ d: pd, fade: 1 - 0.35 * fog, make: () => {
          const b = building(G, part.x, part.y, part.ang, part.L, part.D, part.Hw, part.Hr, { pyramid: part.kind === 'tower' });
          top = Math.min(top, b.top);
          return b;
        }, house: true });
      }
      villageTops.push({ name: P.name, get top() { return top; }, sy });
    }
  }
  items.sort((a, b) => a.d - b.d);
  const paints = [];
  for (const it of items) {
    const o = it.make();
    if (o.paint) for (const pp of o.paint) paints.push({ ...pp, d: it.d });
    for (const st of o.strokes) {
      if (it.fade && it.fade !== 1) st.w = st.w.map((v) => v * it.fade);
      for (const c of mask.clip(st)) objStrokes.push(c);
    }
    if (o.sils) for (const sp of o.sils) mask.fill(sp); else if (o.sil) mask.fill(o.sil);
  }
  const covered = mask.toUnits();
  const keep = new Int32Array(heroPix.length);
  heroPix.forEach((i, k) => { keep[k] = region[i]; });
  for (let i = 0; i < N; i++) if (covered[i]) region[i] = 0;
  heroPix.forEach((i, k) => { region[i] = keep[k]; });
  for (const st of objStrokes) strokes.push(st);
  for (const st of bankStrokes) for (const c of mask.clip(st)) strokes.push(c);
  lap(`objects ${items.length}`);
  // ---------------- silhouettes (ridge lines against farther ground or sky)
  {
    const sil = new Uint8Array(N);
    for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, d = G.dist[i];
      if (!d || covered[i]) continue;
      const a = G.dist[i - W];
      if (a === 0 || a > d * 1.06 + 30) sil[i] = 1;
    }
    const used = new Uint8Array(N);
    for (let y = 1; y < H; y++) for (let x = 0; x < W; x++) {
      if (!sil[y * W + x] || used[y * W + x]) continue;
      const p = [], ww = [];
      let cx = x, cy = y;
      for (;;) {
        used[cy * W + cx] = 1;
        const d = G.dist[cy * W + cx];
        p.push(cx + 0.5, cy + 0.2);
        const fog = 1 - Math.exp(-d / 24000);
        ww.push((0.35 + 1.1 * Math.exp(-d / 3000)) * (1 - 0.4 * fog));
        let nx = -1, ny = -1;
        for (const dy of [0, -1, 1, -2, 2, -3, 3]) {
          const qx = cx + 1, qy = cy + dy;
          if (qx >= W || qy < 1 || qy >= H) continue;
          const j = qy * W + qx;
          if (sil[j] && !used[j] && Math.abs(G.dist[j] - d) < d * 0.08 + 20) { nx = qx; ny = qy; break; }
        }
        if (nx < 0) break;
        cx = nx; cy = ny;
      }
      if (p.length >= 4) {
        for (const r of emitLine(Float32Array.from(p), (px, py) => ww[Math.min(ww.length - 1, Math.round(px - x))], { seed: 77 + x + y, wMin: 0.3, taper: 4 })) {
          for (const c of mask.clip({ ...r, layer: 6 })) strokes.push(c);
        }
      }
    }
    lap('silhouettes');
  }
  // ---------------- layer 1: form-following hatching
  const f1 = lineField(W, H, d1x, d1y, null, 0);
  {
    const fb = lineField(W, H, d1x, d1y, null, 2);
    for (let i = 0; i < N; i++) if (!fieldMask[i]) { f1.c[i] = fb.c[i]; f1.s[i] = fb.s[i]; }
  }
  const L1 = traceLayer({ W, H, field: f1, region, sep, brk, seedStep: 7, maxSteps: 700, minLen: 4, rnd: rng(11) });
  lap(`layer1 ${L1.length}`);
  let seed = 1;
  for (const ln of L1) {
    for (const r of emitLine(ln, (x, y) => sepAt(x, y) * Math.min(toneAt(x, y), 0.52) * 1.0, { seed: seed++ })) strokes.push({ ...r, layer: 1 });
  }
  // ---------------- layer 2: cross-hatching in the shadows
  const reg2 = new Int32Array(N);
  const rot = (deg) => {
    const a = (deg * Math.PI) / 90; // doubled angle
    const c = new Float32Array(N), s = new Float32Array(N);
    const ca = Math.cos(a), sa = Math.sin(a);
    for (let i = 0; i < N; i++) { c[i] = f1.c[i] * ca - f1.s[i] * sa; s[i] = f1.c[i] * sa + f1.s[i] * ca; }
    return { c, s };
  };
  for (let i = 0; i < N; i++) reg2[i] = tone[i] > 0.4 && region[i] !== R.SKY ? region[i] : 0;
  const L2 = traceLayer({ W, H, field: rot(58), region: reg2, sep: sep.map((v) => v * 1.12), brk, seedStep: 9, maxSteps: 400, minLen: 4, rnd: rng(23) });
  lap(`layer2 ${L2.length}`);
  for (const ln of L2) {
    for (const r of emitLine(ln, (x, y) => sepAt(x, y) * 1.12 * clamp((toneAt(x, y) - 0.4) * 1.4, 0, 0.42), { seed: seed++ })) strokes.push({ ...r, layer: 2 });
  }
  // ---------------- layer 3: deepest darks
  const reg3 = new Int32Array(N);
  for (let i = 0; i < N; i++) reg3[i] = tone[i] > 0.7 && region[i] !== R.SKY ? region[i] : 0;
  const L3 = traceLayer({ W, H, field: rot(-52), region: reg3, sep: sep.map((v) => v * 1.25), brk, seedStep: 11, maxSteps: 300, minLen: 4, rnd: rng(31) });
  lap(`layer3 ${L3.length}`);
  for (const ln of L3) {
    for (const r of emitLine(ln, (x, y) => sepAt(x, y) * 1.25 * clamp((toneAt(x, y) - 0.7) * 1.6, 0, 0.4), { seed: seed++ })) strokes.push({ ...r, layer: 3 });
  }
  // ---------------- sky
  for (const st of sky.strokes(emitLine)) strokes.push(st);
  lap('sky');

  // ---------------- the ledge's edge
  {
    const p = [], w = [];
    for (let x = -2; x <= W + 2; x += 2) { p.push(x, fg.edge(x) + 0.5); w.push(0.9 + 0.5 * Math.sin(x / 37)); }
    for (const r of emitLine(Float32Array.from(p), (x) => (fg.isPath(x, fg.edge(x) + 4) ? 0 : 1.0 + 0.4 * Math.sin(x / 37)), { seed: 5150, taper: 6 })) for (const c of mask.clip({ ...r, layer: 9 })) strokes.push(c);
  }
  // ---------------- engraved border: a strong rule and a hairline
  {
    const rect = (m, w) => {
      const pts = [[-m, -m], [W + m, -m], [W + m, H + m], [-m, H + m], [-m, -m]];
      for (let k = 0; k < 4; k++) strokes.push(line(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], w, w, 2, 7));
    };
    rect(3.5, 2.6); rect(12, 0.7);
  }
  // ---------------- labels
  const labels = [];
  const extra = [
    { name: 'Puig Carlit', lng: 1.9306, lat: 42.5706, pri: 3, kind: 'cim', altitude: 2921, description: 'El sostre de la Cerdanya i de tot el Capcir: un massís granític esquitxat d\'estanys, nevat bona part de l\'any.' },
  ];
  const src = places().map((f) => ({ name: f.properties.name, lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], pri: f.properties.priority, kind: f.properties.kind, altitude: f.properties.altitude, description: f.properties.description })).concat(extra);
  for (const P of src) {
    const [X, Y] = lngLatToWorld(T, P.lng, P.lat);
    const z = G.height(X, Y);
    const [sx, sy, d] = cam.project(X, Y, z);
    if (sx < 20 || sx > W - 20 || sy < 20 || sy > H - 20) continue;
    const gi = Math.round(sy) * W + Math.round(sx);
    const gd = G.dist[gi];
    if (!(gd > 0) || Math.abs(gd - d) > d * 0.06 + 40) { if (P.kind !== 'cim') continue; }
    const first = (P.description || '').split(/(?<=\.)\s/)[0];
    const vt = villageTops.find((v) => v.name === P.name);
    const lift = vt ? Math.max(0, Math.min(60, vt.sy - vt.top)) : 0;
    labels.push({ name: P.name, x: +sx.toFixed(1), y: +sy.toFixed(1), lift: Math.round(lift), pri: P.pri, alt: P.altitude ?? Math.round(z / 10) * 10, desc: first, kind: P.kind, d: Math.round(d) });
  }
  labels.sort((a, b) => b.pri - a.pri || a.d - b.d);
  // ---------------- simplify + encode
  const fin = [];
  let raw = 0;
  const inRect = (x, y) => x >= 0.6 && y >= 0.6 && x <= W - 0.6 && y <= H - 0.6;
  const clipped = [];
  for (const st of strokes) {
    if (st.layer === 7) { clipped.push(st); continue; }
    let cur = null;
    const n = st.w.length;
    const flushR = () => { if (cur && cur.w.length >= 2) clipped.push(cur); cur = null; };
    for (let i = 0; i < n; i++) {
      const x = st.p[i * 2], y = st.p[i * 2 + 1];
      if (i > 0) {
        const px = st.p[i * 2 - 2], py = st.p[i * 2 - 1];
        const k = Math.max(1, Math.ceil(Math.hypot(x - px, y - py) / 0.75));
        for (let s2 = 1; s2 < k; s2++) {
          const t = s2 / k, qx = px + (x - px) * t, qy = py + (y - py) * t;
          if (inRect(qx, qy)) { (cur ??= { p: [], w: [], layer: st.layer }).p.push(qx, qy); cur.w.push(st.w[i - 1] + (st.w[i] - st.w[i - 1]) * t); } else flushR();
        }
      }
      if (inRect(x, y)) { (cur ??= { p: [], w: [], layer: st.layer }).p.push(x, y); cur.w.push(st.w[i]); } else flushR();
    }
    flushR();
  }
  strokes.length = 0;
  for (const st of clipped) strokes.push(st);
  for (const st of strokes) {
    raw += st.w.length;
    const s = simplify(st.p, st.w, 0.1, 6);
    fin.push({ p: s.p, w: s.w, layer: st.layer });
  }
  const byL = {};
  for (const st of fin) byL[st.layer] = (byL[st.layer] || 0) + st.w.length;
  console.log('points by layer', byL);
  const enc = encode(fin);
  lap(`encoded raw ${raw} -> ${enc.nPoints}`);

  if (prevDir) {
    fs.mkdirSync(prevDir, { recursive: true });
    fs.writeFileSync(path.join(prevDir, 'full.png'), rasterPreview(fin, W, H).toBuffer('image/png'));
    fs.writeFileSync(path.join(prevDir, 'crop.png'), rasterPreview(fin, 1000, 1000, { scale: 4, ox: 600, oy: 980 }).toBuffer('image/png'));
    // tone map
    const { createCanvas } = await import('@napi-rs/canvas');
    const cv = createCanvas(W, H), ctx = cv.getContext('2d'), im = ctx.createImageData(W, H);
    for (let i = 0; i < N; i++) { const v = 255 * (1 - tone[i]); im.data[i * 4] = v; im.data[i * 4 + 1] = v; im.data[i * 4 + 2] = region[i] === 0 ? 255 : v; im.data[i * 4 + 3] = 255; }
    ctx.putImageData(im, 0, 0);
    fs.writeFileSync(path.join(prevDir, 'tone.png'), cv.toBuffer('image/png'));
    lap('previews');
  }
  const wash = await makeWash({ W, H, G, region, tone, fieldKind, sky, R, paints });
  lap('wash');
  if (prevDir) fs.writeFileSync(path.join(prevDir, 'wash.webp'), wash);
  return { bin: enc.buf, wash, meta: { W, H, nStrokes: enc.nStrokes, nPoints: enc.nPoints, labels } };
}
