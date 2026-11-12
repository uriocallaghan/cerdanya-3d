// Stage C: the "cartoon" — what each point of the window depicts (a region key per pixel),
// before it is cut into glass pieces. Sky bands, cumulus, far ranges, land facets,
// field parcels, rivers, lakes, villages and sheep.
import fs from 'node:fs';
import { W, H, lngToPx, latToPx } from './load.mjs';
import { C, fbm, hash2, vnoise, boxBlur } from './terrain.mjs';
import { WW, WH, BORDER, BAND, ARCH_R, SPRING, LAND_BOTTOM, project, VIEW, SCALE } from './oblique.mjs';

// ---- kinds ---------------------------------------------------------------------------
export const K = {
  STONE: 0, SKY: 1, CLOUD: 2, FAR: 3, SNOW: 4, ROCK: 5, ALPINE: 6, MEADOW: 7, FOREST: 8, FIELD: 9,
  RIVER: 10, LAKE: 11, ROOF: 12, WALL: 13, TOWER: 14, SHEEP: 15, JEWEL: 16, PEARL: 17, BANDG: 18, SUN: 19, TREE: 20, TRUNK: 21,
};
export const KIND_NAMES = Object.fromEntries(Object.entries(K).map(([k, v]) => [v, k]));

// signed distance to the lancet outline (negative inside), in px
export function lancetSDF(x, y) {
  if (y >= SPRING) {
    return Math.max(-x, x - WW, y - WH);
  }
  const dl = Math.hypot(x - ARCH_R, y - SPRING) - ARCH_R;     // left arc (centre right of midline)
  const dr = Math.hypot(x - (WW - ARCH_R), y - SPRING) - ARCH_R;
  return Math.max(dl, dr, -x, x - WW);
}

export function buildScene(t, o) {
  const N = WW * WH;
  const key = new Int32Array(N);         // region key (kind * 1e5 + sub)
  const tone = new Float32Array(N);      // 0..1 light value used for palette + matting
  const depth = new Float32Array(N);     // 0 near .. 1 far (atmospheric)
  const haze = new Uint8Array(N);        // outside the territory
  const meta = new Map();                // key -> {kind, tone, ...}
  const mk = (kind, sub, info = {}) => { const k = kind * 100000 + sub; if (!meta.has(k)) meta.set(k, { kind, ...info }); return k; };

  // ---------- sky: graded bands with gentle wavy edges
  const SKY_T = [0, 0.16, 0.33, 0.52, 0.72, 0.88];
  const skyBand = (x, y) => {
    const v = y / 1050 + (fbm(x / 260, y / 120, 5, 3) - 0.5) * 0.12;
    let b = 0; for (let i = 0; i < SKY_T.length; i++) if (v >= SKY_T[i]) b = i;
    return b;
  };
  // ---------- cumulus: unions of puffs
  const clouds = [];
  const addCloud = (cx, cy, w, h, seed) => {
    const puffs = [];
    // a flat-bottomed heap: a row of base puffs, then fewer, larger towers
    const n = Math.max(2, Math.round(w / 62));
    for (let i = 0; i < n; i++) {
      const fx = (i + 0.5) / n, px = cx - w / 2 + fx * w;
      const tower = Math.pow(Math.sin(Math.PI * fx), 1.2) * h * (0.6 + 0.4 * hash2(i, seed, 3));
      const r0 = 34 + 14 * hash2(i, seed, 4);
      puffs.push([px, cy - r0 * 0.5, r0]);
      let yy = cy - r0 * 0.5, k = 0, r = r0;
      while (cy - yy + r * 0.3 < tower && k < 4) {
        r = r * (0.92 + 0.22 * hash2(i, k + seed, 5)); yy -= r * 0.95; k++;
        puffs.push([px + (hash2(i, k, seed) - 0.5) * r * 0.8, yy, r]);
      }
    }
    clouds.push({ cx, cy, w, h, puffs, base: cy + 4 });
  };
  addCloud(330, 600, 440, 300, 1);   // towering cumulus at left, over the arch
  addCloud(770, 470, 300, 190, 2);
  addCloud(560, 270, 230, 110, 3);   // small high one under the apex
  addCloud(140, 880, 250, 80, 4);
  addCloud(905, 790, 240, 100, 5);
  const cloudAt = (x, y) => {
    for (let ci = 0; ci < clouds.length; ci++) {
      const c = clouds[ci];
      if (y > c.base) continue;
      const wob = (fbm(x / 26, y / 26, 11 + ci, 2) - 0.5) * 8;
      let best = -1, bp = 1e18, inside = false;
      for (let k = 0; k < c.puffs.length; k++) {
        const [px, py, r] = c.puffs[k];
        const d2 = (x - px) ** 2 + (y - py) ** 2;
        if (Math.sqrt(d2) - r + wob < 0) inside = true;
        const pw = d2 - r * r; // power distance: convex cells, arcs on the outside
        if (pw < bp) { bp = pw; best = k; }
      }
      if (!inside) continue;
      // the flat, shaded underside is its own band of pieces
      if (y > c.base - 22) return { ci, puff: 100 + Math.floor((x - c.cx + c.w) / 95), lit: -0.2 };
      const [px, py, r] = c.puffs[best];
      const up = (c.base - py) / (c.h + 50);
      const side = (px - c.cx) / (c.w * 0.5);
      return { ci, puff: best, lit: 0.25 + 0.85 * up + 0.25 * side + (hash2(best, ci, 77) - 0.5) * 0.3 };
    }
    return null;
  };
  // ---------- far ranges + hazy hills (also fill any void under the land)
  const farLine = (k, x) => {
    const base = [900, 985, 1130][k];
    const amp = [150, 110, 60][k];
    const r = 1 - Math.abs(fbm(x / [260, 190, 150][k], k * 7.3, 21 + k, 4) * 2 - 1);
    return base - amp * r * r - 40 * vnoise(x / 70, k, 33);
  };

  // ---------- land shading buckets
  const shadeBucket = (s) => (s < 0.5 ? 0 : s < 0.69 ? 1 : 2);

  // field parcels: jittered grid aligned with the valley axis in map space
  const ang = (-24 * Math.PI) / 180, ca = Math.cos(ang), sa = Math.sin(ang);
  const PARC = 22;
  const parcelOf = (mx, my) => {
    const u = (mx * ca - my * sa) / PARC, v = (mx * sa + my * ca) / (PARC * 0.72);
    const ui = Math.floor(u), vi = Math.floor(v);
    let best = 0, bd = 1e9;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const gu = ui + a + 0.15 + 0.7 * hash2(ui + a, vi + b, 61), gv = vi + b + 0.15 + 0.7 * hash2(ui + a, vi + b, 62);
      const d = (u - gu) ** 2 + (v - gv) ** 2;
      if (d < bd) { bd = d; best = (ui + a + 500) * 1000 + (vi + b + 500); }
    }
    return best;
  };

  // smoothed shading (normalised over land only)
  const landM = new Float32Array(N), shM = new Float32Array(N);
  for (let i = 0; i < N; i++) if (o.cls[i] !== 255) { landM[i] = 1; shM[i] = o.shade[i]; }
  const bl = boxBlur(landM, WW, WH, 4, 2), bs = boxBlur(shM, WW, WH, 4, 2);
  const shadeS = new Float32Array(N);
  for (let i = 0; i < N; i++) shadeS[i] = bl[i] > 0.01 ? bs[i] / bl[i] : 0.8;
  const myNear = latToPx(VIEW.latNear), myFar = latToPx(42.62);
  for (let y = 0; y < WH; y++) for (let x = 0; x < WW; x++) {
    const i = y * WW + x;
    const sdf = lancetSDF(x + 0.5, y + 0.5);
    if (sdf > 8) { key[i] = 0; continue; }
    const c = o.cls[i];
    const d = Math.max(0, Math.min(1, (myNear - o.my[i]) / (myNear - myFar)));
    depth[i] = c === 255 ? 1 : d;
    if (c === 255) {
      // sky / far ranges / clouds
      let far = -1;
      for (let k = 0; k < 3; k++) if (y > farLine(k, x)) far = k;
      if (far >= 0) {
        const lit = vnoise(x / 60, y / 40, 90 + far) > 0.5 ? 1 : 0;
        key[i] = mk(K.FAR, far * 2 + lit, { tone: far, lit }); tone[i] = 0.5 + 0.3 * lit; continue;
      }
      const cl = cloudAt(x, y);
      if (cl) {
        const tb = cl.lit > 0.62 ? 2 : cl.lit > 0.25 ? 1 : 0;
        key[i] = mk(K.CLOUD, cl.ci * 1000 + cl.puff, { tone: tb, cloud: cl.ci }); tone[i] = Math.max(0, Math.min(1, cl.lit)); continue;
      }
      const b = skyBand(x, y);
      key[i] = mk(K.SKY, b, { tone: b }); tone[i] = b / 5; continue;
    }
    const s = shadeS[i];
    const sb = shadeBucket(s);
    tone[i] = s;
    haze[i] = o.inside[i] ? 0 : 1;
    const hz = haze[i] ? 50 : 0;
    switch (c) {
      case C.SNOW: key[i] = mk(K.SNOW, sb + hz, { tone: sb, haze: haze[i] }); break;
      case C.ROCK: key[i] = mk(K.ROCK, sb + hz, { tone: sb, haze: haze[i] }); break;
      case C.ALPINE: key[i] = mk(K.ALPINE, sb + hz, { tone: sb, haze: haze[i] }); break;
      case C.FOREST: key[i] = mk(K.FOREST, sb + hz, { tone: sb, haze: haze[i] }); break;
      case C.LAKE: key[i] = mk(K.LAKE, 0, { tone: 1 }); break;
      case C.FIELD: {
        const p = parcelOf(o.mx[i], o.my[i]);
        key[i] = mk(K.FIELD, p % 99991, { tone: 1, parcel: p }); break;
      }
      default: key[i] = mk(K.MEADOW, sb + hz, { tone: sb, haze: haze[i] });
    }
  }

  // ---------- mode filter on land keys (smoother, glazier-friendly outlines)
  {
    const src = Int32Array.from(key);
    const R = 4;
    const counts = new Map();
    for (let y = 0; y < WH; y++) for (let x = 0; x < WW; x++) {
      const i = y * WW + x; const k0 = src[i];
      if (!k0) continue;
      const kind = Math.floor(k0 / 100000);
      if (kind === K.SKY) continue;
      counts.clear(); let best = k0, bn = 0;
      for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dy * dy > R * R + 1) continue;
        const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= WW || yy >= WH) continue;
        const k = src[yy * WW + xx]; if (!k) continue;
        const n = (counts.get(k) || 0) + 1; counts.set(k, n);
        if (n > bn) { bn = n; best = k; }
      }
      key[i] = best;
    }
  }

  // ---------- rivers (from flow accumulation), drawn as ribbons on visible ground
  const overlays = []; // drawn later on top: {kind, poly|ellipse, ...}
  const rivers = traceRivers(t);
  const visible = (mx, my, X, Y) => {
    const xi = Math.round(X), yi = Math.round(Y);
    if (xi < 0 || yi < 0 || xi >= WW || yi >= WH) return false;
    const j = yi * WW + xi; if (o.cls[j] === 255) return false;
    return Math.abs(o.my[j] - my) < 4 && Math.abs(o.mx[j] - mx) < 4;
  };
  const riverPolys = [];
  for (const r of rivers) {
    let cur = [];
    for (const [mx, my, acc] of r) {
      const e = sampleElev(t, mx, my);
      const [X, Y] = project(mx, my, e);
      if (visible(mx, my, X, Y)) cur.push([X, Y, acc]);
      else if (cur.length) { if (cur.length > 4) riverPolys.push(cur); cur = []; }
    }
    if (cur.length > 4) riverPolys.push(cur);
  }
  // ---------- Estany de Puigcerdà (small lake by the town)
  const estany = project(lngToPx(1.9268), latToPx(42.4375), 1190);

  // ---------- villages
  const places = JSON.parse(fs.readFileSync('public/data/places.geojson', 'utf8')).features;
  const villages = [];
  for (const f of places) {
    const p = f.properties; const [lng, lat] = f.geometry.coordinates;
    const mx = lngToPx(lng), my = latToPx(lat);
    const e = sampleElev(t, mx, my);
    const [X, Y] = project(mx, my, e);
    const vis = visible(mx, my, X, Y);
    if (X < BORDER + 8 || X > WW - BORDER - 8) continue;
    villages.push({ name: p.name, priority: p.priority, kind: p.kind, altitude: p.altitude ?? Math.round(e), altEstimated: p.altitude == null,
      description: p.description, x: X, y: Y, visible: vis, municipality: p.municipality });
  }
  return { key, tone, depth, haze, meta, mk, clouds, riverPolys, estany, villages, farLine };
}

export function sampleElev(t, x, y) {
  x = Math.max(0, Math.min(W - 1.001, x)); y = Math.max(0, Math.min(H - 1.001, y));
  const xi = x | 0, yi = y | 0, tx = x - xi, ty = y - yi, i = yi * W + xi, a = t.elev;
  return (a[i] * (1 - tx) + a[i + 1] * tx) * (1 - ty) + (a[i + W] * (1 - tx) + a[i + W + 1] * tx) * ty;
}

// main stem of the Segre and the larger tributaries, as map-space polylines (downstream order)
function traceRivers(t) {
  const N = W * H;
  // exit: max accumulation inside the territory
  let exit = -1, ea = 0;
  for (let i = 0; i < N; i++) if (t.inside[i] && t.acc[i] > ea) { ea = t.acc[i]; exit = i; }
  const up = new Map(); // i -> list of upstream i
  for (let i = 0; i < N; i++) { const d = t.down[i]; if (d >= 0 && t.inside[i]) { if (!up.has(d)) up.set(d, []); up.get(d).push(i); } }
  const T_MAIN = 1500, T_TRIB = 9000;
  const lines = [];
  const trace = (start, minAcc) => {
    const line = []; let i = start;
    while (i >= 0 && t.acc[i] >= minAcc) {
      line.push(i);
      const ups = up.get(i) || []; let best = -1, ba = 0;
      for (const j of ups) if (t.acc[j] > ba) { ba = t.acc[j]; best = j; }
      // spawn tributaries
      for (const j of ups) if (j !== best && t.acc[j] >= T_TRIB) lines.push(...[trace(j, T_MAIN)].filter((l) => l.length > 15));
      i = best;
    }
    return line;
  };
  const main = trace(exit, T_MAIN);
  lines.unshift(main);
  // downstream order + smoothing; output [mx,my,acc]
  return lines.map((l) => {
    const pts = l.slice().reverse().map((i) => [i % W + 0.5, Math.floor(i / W) + 0.5, t.acc[i]]);
    for (let it = 0; it < 4; it++) for (let k = 1; k < pts.length - 1; k++) {
      pts[k][0] = (pts[k - 1][0] + 2 * pts[k][0] + pts[k + 1][0]) / 4; pts[k][1] = (pts[k - 1][1] + 2 * pts[k][1] + pts[k + 1][1]) / 4;
    }
    // resample at 0.5 px
    const out = [];
    for (let k = 0; k < pts.length - 1; k++) for (let s = 0; s < 1; s += 0.5) out.push([pts[k][0] + (pts[k + 1][0] - pts[k][0]) * s, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * s, pts[k][2]]);
    return out;
  });
}
