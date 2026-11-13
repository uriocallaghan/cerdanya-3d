// «Cartell de viatge» baker: for each poster viewpoint, ray-cast the real DEM into a
// cylindrical view (x = azimuth°, y = exaggerated elevation°), split the visible terrain
// into distance bands, and vectorise each band into stencil shapes (silhouette, land-cover
// patches, posterised light/shadow) for the runtime to paint with airbrushed gradients.
// usage: node scripts/propostes/cartell/build.mjs [debugDir]
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { PUB, loadDEM } from './geo.mjs';
import { landcover, CL } from './landcover.mjs';
import { blur, contours, simplify, simplifyRing, ringArea } from './contour.mjs';
import { POSTERS } from './posters.mjs';

const DEBUG = process.argv[2];
const OUT = path.join(PUB, 'propostes/cartell/data');
const RES = process.env.PREVIEW ? 5 : 16; // grid px per design degree
const R_EARTH = 6371000, REFR = 0.87;

const dem = await loadDEM();
const lc = await landcover(dem);
const places = JSON.parse(fs.readFileSync(path.join(PUB, 'data/places.geojson'))).features;

const MLAT = 111320;
function makeCam(p) {
  const eyeGround = dem.sample(p.lng, p.lat);
  const eye = p.eyeAbs ?? eyeGround + p.eyeH;
  const mlng = MLAT * Math.cos((p.lat * Math.PI) / 180);
  const toLL = (az, d) => [p.lng + (Math.sin(az) * d) / mlng, p.lat + (Math.cos(az) * d) / MLAT];
  const elevAngle = (h, d) => Math.atan2(h - eye - (REFR * d * d) / (2 * R_EARTH), d);
  return { eye, eyeGround, mlng, toLL, elevAngle };
}

function normalAt(lng, lat, step, mlng) {
  const dl = step / mlng, dp = step / MLAT;
  const hx = (dem.sample(lng + dl, lat) - dem.sample(lng - dl, lat)) / (2 * step);
  const hy = (dem.sample(lng, lat + dp) - dem.sample(lng, lat - dp)) / (2 * step);
  const n = [-hx, -hy, 1], L = Math.hypot(...n);
  return [n[0] / L, n[1] / L, n[2] / L]; // east, north, up
}

const q = (v) => Math.round(v * 100); // design units → ints (1/100 degree)

function bake(P) {
  const cam = makeCam(P);
  const ex = P.ex, X = P.halfW, yTop = P.yTop, yBot = P.yBot;
  const W = Math.round(2 * X * RES), H = Math.round((yTop - yBot) * RES);
  const bands = P.bands; // distance thresholds (m), near → far, last = Infinity
  const NB = bands.length;
  const band = new Uint8Array(W * H).fill(255);
  const cls = new Uint8Array(W * H);
  const shade = new Float32Array(W * H);
  const elev = new Float32Array(W * H);
  const sil = Array.from({ length: NB }, () => new Float32Array(W)); // cumulative horizon (design y) per band end
  const sunAz = (P.sun.az * Math.PI) / 180, sunEl = (P.sun.el * Math.PI) / 180;
  const sun = [Math.sin(sunAz) * Math.cos(sunEl), Math.cos(sunAz) * Math.cos(sunEl), Math.sin(sunEl)];
  const head = (P.heading * Math.PI) / 180;
  const rowOf = (yd) => (yTop - yd) * RES;
  for (let c = 0; c < W; c++) {
    const xd = -X + (c + 0.5) / RES;
    const az = head + (xd * Math.PI) / 180;
    let top = H; // current top row filled (exclusive above)
    let maxY = -1e9, b = 0;
    let d = P.dNear ?? 40;
    while (d < P.dMax) {
      while (b < NB - 1 && d > bands[b]) { sil[b][c] = maxY; b++; }
      const [lng, lat] = cam.toLL(az, d);
      const h = dem.sample(lng, lat);
      if (h > 200) {
        const yd = (ex * cam.elevAngle(h, d) * 180) / Math.PI;
        if (yd > maxY) {
          maxY = yd;
          const r = Math.max(0, Math.ceil(rowOf(yd) - 0.5));
          if (r < top) {
            const n = normalAt(lng, lat, Math.max(45, d * 0.006), cam.mlng);
            let s = n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2];
            const k = lc.at(lng, lat);
            for (let rr = r; rr < top; rr++) {
              if (rr >= H) continue;
              const i = rr * W + c;
              band[i] = b; cls[i] = k; shade[i] = s; elev[i] = h;
            }
            top = r;
          }
        }
      }
      d += Math.max(12, d * 0.0035);
    }
    for (; b < NB; b++) sil[b][c] = maxY;
    // rows below the first visible sample belong to the nearest band
    let last = -1;
    for (let r = 0; r < H; r++) { const i = r * W + c; if (band[i] !== 255) last = i; else if (last >= 0) { band[i] = band[last]; cls[i] = cls[last]; shade[i] = shade[last]; elev[i] = elev[last]; } }
  }

  if (process.env.PREVIEW) { debugImg(); return { id: P.id, bands: [], places: [] }; }
  // --- vectorise ---
  const out = { id: P.id, halfW: X, yTop, yBot, bands: [] };
  const colTop = new Int32Array(W), colBot = new Int32Array(W);
  for (let k = 0; k < NB; k++) {
    // silhouette (design y per column) → polyline
    const s = [];
    for (let c = 0; c < W; c++) s.push([-X + (c + 0.5) / RES, Math.max(yBot - 5, sil[k][c])]);
    const sp = simplify(s, 0.4 / RES);
    const bandOut = { d: bands[k], sil: sp.flatMap(([x, y]) => [q(x), q(y)]), shapes: {} };
    // per-column extent of this band's visible pixels; fill outside by vertical extension
    for (let c = 0; c < W; c++) {
      colTop[c] = -1; colBot[c] = -1;
      for (let r = 0; r < H; r++) if (band[r * W + c] === k) { if (colTop[c] < 0) colTop[c] = r; colBot[c] = r; }
    }
    const any = colTop.some((v) => v >= 0);
    if (!any) { out.bands.push(bandOut); continue; }
    // source-pixel map: every grid pixel → nearest band-k pixel in its column (above, else below)
    const src = new Int32Array(W * H).fill(-1);
    for (let c = 0; c < W; c++) {
      if (colTop[c] < 0) continue;
      let last = colTop[c] * W + c;
      for (let r = 0; r < H; r++) { const i = r * W + c; if (band[i] === k) last = i; src[i] = last; }
    }
    let lastC = -1;
    for (let c = 0; c < W; c++) if (colTop[c] >= 0) lastC = c; else if (lastC >= 0) for (let r = 0; r < H; r++) src[r * W + c] = src[r * W + lastC];
    const firstC = colTop.findIndex((v) => v >= 0);
    for (let c = 0; c < firstC; c++) for (let r = 0; r < H; r++) src[r * W + c] = src[r * W + firstC];
    const field = (fn) => { const f = new Float32Array(W * H); for (let p = 0; p < W * H; p++) f[p] = fn(src[p]); return f; };
    // Poster simplification: few, large, smooth, opaque planes per band.
    const far = k >= NB - 2;
    const tk = k / Math.max(1, NB - 1);
    const R = (deg) => Math.max(1, Math.round(RES * deg));
    const shapes = (fn, t, minArea, bx, by, tolDeg = 0.05) => {
      const f = blur(field(fn), W, H, [R(bx), R(by)], 3);
      return contours(f, W, H, t)
        .filter((r) => ringArea(r) > minArea * RES * RES) // positive = solid masses; holes and islands dropped
        .map((r) => simplifyRing(r, RES * tolDeg).flatMap(([x, y]) => [q(-X + x / RES), q(yTop - y / RES)]))
        .filter((r) => r.length >= 8);
    };
    const S = bandOut.shapes;
    const lit = P.light ?? [0.42, 0.72];
    const big = 0.5 + 1.6 * tk; // minimum mass area (deg²) grows with distance
    // one shade plane per band (relief), broad and calm
    S.shade = shapes((i) => (shade[i] < lit[0] ? 1 : 0), 0.5, big * 0.8, 0.55 + 0.5 * tk, 0.35 + 0.3 * tk);
    if (!far || P.coverFar) {
      // forests: big rounded masses
      S.forest = shapes((i) => (cls[i] === CL.FOREST ? 1 : 0), 0.5, big * 0.7, 0.5 + 0.4 * tk, 0.28 + 0.2 * tk);
      // fields: calm horizontal strips (strong sideways blur follows the perspective of the plain)
      S.field = shapes((i) => (cls[i] === CL.FIELD ? 1 : 0), 0.42, big * 0.35, 1.3 + tk, 0.07 + 0.05 * tk, 0.03);
      S.rock = shapes((i) => (cls[i] === CL.ROCK ? 1 : 0), 0.5, big, 0.5 + 0.4 * tk, 0.3 + 0.2 * tk);
      S.water = shapes((i) => (cls[i] === CL.WATER ? 1 : 0), 0.45, 0.01, 0.2, 0.08, 0.03);
      if (P.coverFar) S.meadow = shapes((i) => (cls[i] === CL.MEADOW || cls[i] === CL.FIELD || cls[i] === CL.NONE ? 1 : 0), 0.5, big, 0.9 + 0.6 * tk, 0.35 + 0.2 * tk);
    } else {
      S.rock = shapes((i) => (elev[i] > 2200 ? 1 : 0), 0.5, big, 0.6, 0.4);
    }
    if (P.snow) S.snow = shapes((i) => (elev[i] > P.snow + 120 && shade[i] < 0.5 ? 1 : 0), 0.55, 0.03, 0.1, 0.06, 0.03);
    out.bands.push(bandOut);
  }

  // --- places ---
  out.places = [];
  for (const f of places) {
    const pr = f.properties.priority;
    const [lng, lat] = f.geometry.coordinates;
    const dx = (lng - P.lng) * cam.mlng, dy = (lat - P.lat) * MLAT;
    const d = Math.hypot(dx, dy);
    let daz = (Math.atan2(dx, dy) - head) * 180 / Math.PI;
    daz = ((daz + 540) % 360) - 180;
    if (Math.abs(daz) > X - 0.5 || d < 250 || d > (P.placeMax ?? 30000)) continue;
    const g = dem.sample(lng, lat);
    const yd = (ex * cam.elevAngle(g + 20, d) * 180) / Math.PI;
    // occlusion: march the ray up to the place
    const az = Math.atan2(dx, dy);
    let maxY = -1e9;
    for (let s = 40; s < d - 150; s += Math.max(15, s * 0.004)) {
      const [lo, la] = cam.toLL(az, s);
      const h = dem.sample(lo, la);
      maxY = Math.max(maxY, (ex * cam.elevAngle(h, s) * 180) / Math.PI);
    }
    if (yd < maxY - 0.15 * ex) continue;
    let b = 0; while (b < NB - 1 && d > bands[b]) b++;
    out.places.push({ n: f.properties.name, x: q(daz), y: q(yd), b, d: Math.round(d), alt: f.properties.altitude ?? Math.round(g / 5) * 5, pr, desc: f.properties.description || '' });
  }
  // peaks named in the config
  out.peaks = [];
  for (const pk of P.peaks || []) {
    const dx = (pk.lng - P.lng) * cam.mlng, dy = (pk.lat - P.lat) * MLAT, d = Math.hypot(dx, dy);
    let daz = (Math.atan2(dx, dy) - head) * 180 / Math.PI; daz = ((daz + 540) % 360) - 180;
    if (Math.abs(daz) > X) continue;
    const g = dem.sample(pk.lng, pk.lat);
    let b = 0; while (b < NB - 1 && d > bands[b]) b++;
    out.peaks.push({ n: pk.n, x: q(daz), y: q((ex * cam.elevAngle(g, d) * 180) / Math.PI), b, alt: pk.alt ?? Math.round(g), d: Math.round(d), desc: pk.desc || '' });
  }
  // sun position (design coords) if requested
  out.sun = { x: P.sunDraw?.x ?? 0, y: P.sunDraw?.y ?? yTop - 8 };
  out.eye = Math.round(cam.eye);

  if (DEBUG) debugImg();
  function debugImg() {
    const pal = [[0, 0, 0], [140, 200, 90], [230, 200, 90], [30, 85, 70], [170, 160, 170], [40, 120, 230], [200, 80, 60]];
    const img = Buffer.alloc(W * H * 3);
    for (let i = 0; i < W * H; i++) {
      if (band[i] === 255) { img[i * 3] = 150; img[i * 3 + 1] = 200; img[i * 3 + 2] = 250; continue; }
      const p = pal[cls[i]], s = 0.45 + 0.6 * Math.max(0, shade[i]), fog = Math.min(0.7, band[i] / NB);
      for (let ch = 0; ch < 3; ch++) img[i * 3 + ch] = Math.min(255, (p[ch] * s) * (1 - fog) + [190, 205, 235][ch] * fog);
    }
    sharp(img, { raw: { width: W, height: H, channels: 3 } }).png().toFile(path.join(DEBUG, `g-${P.id}.png`));
  }
  return out;
}

fs.mkdirSync(OUT, { recursive: true });
const only = process.env.ONLY;
const VAR = process.env.VAR ? JSON.parse(process.env.VAR) : [];
for (const P0 of POSTERS) {
  for (const v of (VAR.length ? VAR : [{}])) {
  const P = { ...P0, ...v, id: P0.id + (v.tag ?? '') };
  if (only && !only.split(',').includes(P0.id)) continue;
  const t = Date.now();
  const o = bake(P);
  const json = JSON.stringify(o);
  if (!process.env.PREVIEW) fs.writeFileSync(path.join(OUT, `${P.id}.json`), json);
  console.log(P.id, 'eye', o.eye, 'm', (json.length / 1024).toFixed(0) + ' KB', o.places.length, 'places', Date.now() - t, 'ms');
}
}
