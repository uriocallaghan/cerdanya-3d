// Offline: compute the real 360° skyline of the Cerdanya seen from the middle of the plain,
// in depth bands, plus bearings of the villages. Output: public/propostes/fanalet/pano.json
// Run from repo root: node scripts/propostes/fanalet/pano.mjs [lng lat]
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';

const Z = 11, X0 = 1032, X1 = 1036, Y0 = 755, Y1 = 758;
const W = (X1 - X0 + 1) * 256, H = (Y1 - Y0 + 1) * 256;
const dem = new Float32Array(W * H);
for (let x = X0; x <= X1; x++) for (let y = Y0; y <= Y1; y++) {
  const img = await loadImage(`public/tiles/v2/dem/${Z}/${x}/${y}.webp`);
  const c = createCanvas(256, 256), g = c.getContext('2d');
  g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, 256, 256).data;
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
    const k = (j * 256 + i) * 4;
    dem[((y - Y0) * 256 + j) * W + (x - X0) * 256 + i] = d[k] * 256 + d[k + 1] + d[k + 2] / 256 - 32768;
  }
}
const img = new Uint8ClampedArray(W * H * 4);
for (let x = X0; x <= X1; x++) for (let y = Y0; y <= Y1; y++) {
  const im = await loadImage(`public/tiles/v2/imagery/${Z}/${x}/${y}.webp`);
  const c = createCanvas(256, 256), g = c.getContext('2d');
  g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, 256, 256).data;
  for (let j = 0; j < 256; j++) img.set(d.subarray(j * 1024, j * 1024 + 1024), (((y - Y0) * 256 + j) * W + (x - X0) * 256) * 4);
}
const isForest = (px, py) => {
  const k = (Math.round(py) * W + Math.round(px)) * 4;
  const r = img[k], g = img[k + 1], b = img[k + 2], a = img[k + 3];
  if (a < 128) return -1;
  const l = (r + g + b) / 3;
  return l < 78 && g >= r - 4 ? 1 : 0;
};
const n = 2 ** Z * 256;
const toPx = (lng, lat) => {
  const x = ((lng + 180) / 360) * n - X0 * 256;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - Y0 * 256;
  return [x, y];
};
const elev = (px, py) => {
  if (px < 0 || py < 0 || px >= W - 1 || py >= H - 1) return -1;
  const x0 = Math.floor(px), y0 = Math.floor(py), fx = px - x0, fy = py - y0, k = y0 * W + x0;
  return (dem[k] * (1 - fx) + dem[k + 1] * fx) * (1 - fy) + (dem[k + W] * (1 - fx) + dem[k + W + 1] * fx) * fy;
};
const LNG = Number(process.argv[2] ?? 1.905), LAT = Number(process.argv[3] ?? 42.425);
const mPerDegLat = 111320, mPerDegLng = 111320 * Math.cos((LAT * Math.PI) / 180);
const lngLatAt = (east, north) => [LNG + east / mPerDegLng, LAT + north / mPerDegLat];
const [vx, vy] = toPx(LNG, LAT);
const ground = elev(vx, vy), eye = ground + 6;
console.log('viewpoint ground', ground.toFixed(0));

const NA = 1024;                 // azimuth samples (bearing clockwise from north)
const BANDS = [[250, 2200], [2200, 5000], [5000, 9500], [9500, 16000], [16000, 60000]];
const out = { lng: LNG, lat: LAT, ground: Math.round(ground), na: NA, bands: BANDS.map(b => b[0]), ridge: [], hidx: [] };
// per band: angle (deg*100 int), elevation of ridge point (m), distance (100 m units)
const fo = BANDS.map(() => new Array(NA)); const ang = BANDS.map(() => new Array(NA)), el = BANDS.map(() => new Array(NA)), di = BANDS.map(() => new Array(NA));
const Rk = 2 * 6371000 / 0.87;
for (let a = 0; a < NA; a++) {
  const b = (a / NA) * 2 * Math.PI, se = Math.sin(b), ce = Math.cos(b);
  const best = BANDS.map(() => [-90, 0, 0]); const samp = BANDS.map(() => []);
  for (let d = 150; d < 60000; d += d < 3000 ? 20 : d < 12000 ? 40 : 60) {
    const [lng, lat] = lngLatAt(se * d, ce * d);
    const [px, py] = toPx(lng, lat);
    const h = elev(px, py);
    if (h < 0) break;
    if (h < 1) continue;           // outside territory
    const he = h - (d * d) / Rk;
    const an = (Math.atan2(he - eye, d) * 180) / Math.PI;
    for (let k = 0; k < BANDS.length; k++) if (d >= BANDS[k][0] && d < BANDS[k][1]) {
      if (an > best[k][0]) best[k] = [an, h, d];
      samp[k].push(an, isForest(px, py));
    }
  }
  for (let k = 0; k < BANDS.length; k++) {
    ang[k][a] = Math.round(best[k][0] * 100); el[k][a] = Math.round(best[k][1]); di[k][a] = Math.round(best[k][2] / 100);
    let nf = 0, nt = 0; const sm = samp[k];
    for (let i = 0; i < sm.length; i += 2) if (sm[i] > best[k][0] - 1.2 && sm[i + 1] >= 0) { nt++; nf += sm[i + 1]; }
    fo[k][a] = nt ? Math.round((9 * nf) / nt) : 0;
  }
}
out.ang = ang; out.forest = fo.map(b => b.join('')); out.el = el; out.dist = di;
// villages
const places = JSON.parse(fs.readFileSync('public/data/places.geojson', 'utf8')).features;
out.places = [];
for (const f of places) {
  const p = f.properties, [lng, lat] = f.geometry.coordinates;
  const e = (lng - LNG) * mPerDegLng, nn = (lat - LAT) * mPerDegLat;
  const d = Math.hypot(e, nn);
  let br = (Math.atan2(e, nn) * 180) / Math.PI; if (br < 0) br += 360;
  const h = elev(...toPx(lng, lat));
  const an = (Math.atan2(h - (d * d) / Rk - eye, d) * 180) / Math.PI;
  out.places.push({ name: p.name, pr: p.priority, kind: p.kind, alt: p.altitude ?? (h > 1 ? Math.round(h / 5) * 5 : null), altKnown: p.altitude != null,
    desc: p.description, br: +br.toFixed(2), d: Math.round(d), an: +an.toFixed(2), sector: p.sector, mun: p.municipality });
}
fs.writeFileSync('public/propostes/fanalet/pano.json', JSON.stringify(out));
// summary
for (let a = 0; a < NA; a += 32) console.log(((a / NA) * 360).toFixed(0).padStart(4), ang.map((b, k) => (b[a] / 100).toFixed(1).padStart(6) + '@' + String(el[k][a]).padStart(4)+'f'+fo[k][a]).join(' '));
const pr2 = out.places.filter(p => p.pr >= 2).sort((a, b) => a.br - b.br);
console.log(pr2.map(p => `${p.br.toFixed(0)}° ${p.name} ${(p.d / 1000).toFixed(1)}km ${p.an}°`).join('\n'));
