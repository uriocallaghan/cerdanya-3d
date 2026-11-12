// Siluetes — offline skyline extraction.
// For each viewpoint, casts a ray every 0.1° of azimuth over the z11 terrarium DEM,
// and records, per depth band, the highest elevation angle reached (with earth
// curvature + refraction), the distance where it happens, and how forested that
// point looks on the orthophoto. Also computes the apparent position and visibility
// of every place in places.geojson.
// Run from the repo root:  node scripts/propostes/siluetes/skylines.mjs
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const OUT = path.join(ROOT, 'public/propostes/siluetes/data');
fs.mkdirSync(OUT, { recursive: true });

const Z = 11, X0 = 1032, Y0 = 755, NX = 5, NY = 4, W = NX * 256, H = NY * 256;
const dem = new Float32Array(W * H);
const img = new Float32Array(W * H * 3);
const alpha = new Uint8Array(W * H);
for (let ty = 0; ty < NY; ty++) for (let tx = 0; tx < NX; tx++) {
  const f = path.join(ROOT, `public/tiles/v2/dem/${Z}/${X0 + tx}/${Y0 + ty}.webp`);
  const { data, info } = await sharp(f).raw().toBuffer({ resolveWithObject: true });
  const c = info.channels;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const i = (y * 256 + x) * c;
    dem[(ty * 256 + y) * W + tx * 256 + x] = data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
  }
  const fi = path.join(ROOT, `public/tiles/v2/imagery/${Z}/${X0 + tx}/${Y0 + ty}.webp`);
  if (fs.existsSync(fi)) {
    const r = await sharp(fi).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      const i = (y * 256 + x) * 4, o = (ty * 256 + y) * W + tx * 256 + x;
      img[o * 3] = r.data[i] / 255; img[o * 3 + 1] = r.data[i + 1] / 255; img[o * 3 + 2] = r.data[i + 2] / 255;
      alpha[o] = r.data[i + 3];
    }
  }
}

const toPx = (lng, lat) => {
  const n = 2 ** Z * 256;
  const px = ((lng + 180) / 360) * n - X0 * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  const py = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - Y0 * 256;
  return [px, py];
};
const sampleDem = (px, py) => {
  if (px < 0 || py < 0 || px >= W - 1 || py >= H - 1) return 0;
  const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0, i = y0 * W + x0;
  const a = dem[i], b = dem[i + 1], c = dem[i + W], d = dem[i + W + 1];
  if (a <= 0 || b <= 0 || c <= 0 || d <= 0) return Math.max(a, b, c, d) > 0 ? Math.min(...[a, b, c, d].filter((v) => v > 0)) : 0;
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
};
// forest-ness: dark, greenish, not too blue; normalised per source (north vs south of ~42.43)
const forestAt = (px, py) => {
  let acc = 0, n = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const xx = Math.round(px) + dx, yy = Math.round(py) + dy;
    if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
    const o = yy * W + xx; if (alpha[o] < 128) continue;
    const r = img[o * 3], g = img[o * 3 + 1], b = img[o * 3 + 2];
    const L = 0.3 * r + 0.55 * g + 0.15 * b;
    const dark = Math.min(1, Math.max(0, (0.36 - L) / 0.16));
    const green = g >= r * 0.95 ? 1 : 0.4;
    acc += dark * green; n++;
  }
  return n ? acc / n : 0;
};

// metres per pixel at z11 for a latitude
const mpp = (lat) => (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** Z;
const R = 6371000, K = 0.13; // refraction coefficient

const BANDS = [0, 500, 1600, 3800, 7500, 12500, 19000, 28000, 70000];
const NB = BANDS.length - 1;
const STEP = 0.1, NAZ = Math.round(360 / STEP);

function cast(vp) {
  const [px0, py0] = toPx(vp.lng, vp.lat);
  const ground = sampleDem(px0, py0);
  const h0 = ground + vp.eye;
  const m = mpp(vp.lat);
  const ang = new Int16Array(NAZ * NB).fill(-32768); // 0.001° units
  const dist = new Uint16Array(NAZ * NB);            // metres (clamped)
  const forest = new Uint8Array(NAZ * NB);
  const exit = new Uint16Array(NAZ);                 // distance (100 m) where data ends; 0 = never
  for (let a = 0; a < NAZ; a++) {
    const az = ((a * STEP) * Math.PI) / 180;
    const sx = Math.sin(az), sy = -Math.cos(az); // pixel y grows to the south
    let d = 25;
    let best = new Float64Array(NB).fill(-1e9), bestD = new Float64Array(NB), bestPx = new Float64Array(NB * 2);
    while (d < BANDS[NB]) {
      const px = px0 + (sx * d) / m, py = py0 + (sy * d) / m;
      const h = sampleDem(px, py);
      if (h <= 0) { exit[a] = Math.min(65535, Math.round(d / 100)); break; }
      const drop = ((d * d) / (2 * R)) * (1 - K);
      const e = Math.atan2(h - h0 - drop, d);
      let b = 0; while (BANDS[b + 1] <= d) b++;
      if (e > best[b]) { best[b] = e; bestD[b] = d; bestPx[b * 2] = px; bestPx[b * 2 + 1] = py; }
      d += Math.max(12, d * 0.006);
    }
    for (let b = 0; b < NB; b++) {
      if (best[b] < -1e8) continue;
      ang[a * NB + b] = Math.round((best[b] * 180) / Math.PI * 1000);
      dist[a * NB + b] = Math.min(65535, Math.round(bestD[b]));
      forest[a * NB + b] = Math.round(forestAt(bestPx[b * 2], bestPx[b * 2 + 1]) * 255);
    }
  }
  return { ground, h0, ang, dist, forest, exit, px0, py0, m };
}

const places = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/places.geojson'))).features;

function placesFor(vp, res) {
  const out = [];
  for (const f of places) {
    const p = f.properties; const [lng, lat] = f.geometry.coordinates;
    const [px, py] = toPx(lng, lat);
    const dx = (px - res.px0) * res.m, dy = (py - res.py0) * res.m;
    const d = Math.hypot(dx, dy);
    if (d < 400 || d > 45000) continue;
    const az = (Math.atan2(dx, -dy) * 180) / Math.PI;
    const azn = (az + 360) % 360;
    const h = sampleDem(px, py); if (h <= 0) continue;
    const drop = ((d * d) / (2 * R)) * (1 - K);
    const e = (Math.atan2(h + 8 - res.h0 - drop, d) * 180) / Math.PI;
    // occlusion: max angle of terrain closer than the village (minus 250 m)
    let occ = -90; const sx = dx / d, sy = dy / d;
    for (let t = 30; t < d - 250; t += Math.max(15, t * 0.006)) {
      const hh = sampleDem(res.px0 + (sx * t) / res.m, res.py0 + (sy * t) / res.m); if (hh <= 0) break;
      const ee = (Math.atan2(hh - res.h0 - (t * t) / (2 * R) * (1 - K), t) * 180) / Math.PI;
      if (ee > occ) occ = ee;
    }
    let b = 0; while (b < NB - 1 && BANDS[b + 1] <= d) b++;
    out.push({ name: p.name, kind: p.kind, pr: p.priority, alt: p.altitude ?? Math.round(h), desc: p.description, muni: p.municipality,
      az: +azn.toFixed(3), el: +e.toFixed(3), occ: +occ.toFixed(3), vis: e >= occ - 0.02, d: Math.round(d), band: b });
  }
  return out;
}

const VIEWS = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/propostes/siluetes/views.json')));
const meta = { bands: BANDS, step: STEP, naz: NAZ, views: [] };
for (const vp of VIEWS) {
  const res = cast(vp);
  const buf = Buffer.alloc(NAZ * NB * 5 + NAZ * 2);
  let o = 0;
  for (let i = 0; i < NAZ * NB; i++) { buf.writeInt16LE(res.ang[i], o); o += 2; }
  for (let i = 0; i < NAZ * NB; i++) { buf.writeUInt16LE(res.dist[i], o); o += 2; }
  for (let i = 0; i < NAZ * NB; i++) { buf.writeUInt8(res.forest[i], o); o += 1; }
  for (let i = 0; i < NAZ; i++) { buf.writeUInt16LE(res.exit[i], o); o += 2; }
  fs.writeFileSync(path.join(OUT, `${vp.id}.bin`), buf);
  const pl = placesFor(vp, res);
  meta.views.push({ ...vp, ground: Math.round(res.ground), h0: Math.round(res.h0), places: pl });
  console.log(vp.id, 'ground', res.ground.toFixed(0), 'places', pl.length, 'visible', pl.filter((p) => p.vis).length);
}
fs.writeFileSync(path.join(OUT, 'views.json'), JSON.stringify(meta));
