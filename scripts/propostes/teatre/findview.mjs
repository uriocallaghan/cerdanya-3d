// Search a belvedere: the point (near a guess) from which the most distant landscape is visible in a given view.
// node scripts/propostes/teatre/findview.mjs lng lat az0 fov radiusKm eye
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
const [lng0, lat0, az0, fov, rad, eye] = process.argv.slice(2).map(Number);
const TX0 = 1032, TY0 = 755;
const merc = (lng, lat) => { const s = 256 * 2048, r = lat * Math.PI / 180; return [((lng + 180) / 360) * s - TX0 * 256, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * s - TY0 * 256]; };
const c = createCanvas(1280, 1024), g = c.getContext('2d');
for (let x = 0; x < 5; x++) for (let y = 0; y < 4; y++) g.drawImage(await loadImage(fs.readFileSync(`public/tiles/v2/dem/11/${TX0 + x}/${TY0 + y}.webp`)), x * 256, y * 256);
const D = g.getImageData(0, 0, 1280, 1024).data; const dem = new Float32Array(1280 * 1024);
for (let i = 0; i < dem.length; i++) { const m = D[i * 4] * 256 + D[i * 4 + 1] + D[i * 4 + 2] / 256 - 32768; dem[i] = m < 100 ? 0 : m; }
const at = (px, py) => { const x = Math.round(px), y = Math.round(py); return x < 0 || y < 0 || x >= 1280 || y >= 1024 ? 0 : dem[y * 1280 + x]; };
const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110574;
function score(lng, lat) {
  const [vx, vy] = merc(lng, lat); const h0 = at(vx, vy); if (!h0) return -1; const E = h0 + eye; let tot = 0, nearMaxSum = 0;
  for (let c = 0; c < 48; c++) {
    const az = (az0 + ((c + 0.5) / 48 - 0.5) * fov) * Math.PI / 180, sx = Math.sin(az), sy = Math.cos(az);
    let run = -1, vis = 0;
    for (let d = 60; d < 40000; d *= 1.02) {
      const [px, py] = merc(lng + sx * d / kx, lat + sy * d / ky); const h = at(px, py); if (!h) continue;
      const a = Math.atan2(h - E - d * d * 0.87 / 12742000, d);
      if (d < 2500) { if (a > run) run = a; continue; }
      if (a > run) { vis += (a - run) * Math.min(1, d / 8000); run = a; }
    }
    tot += vis; nearMaxSum += run;
  }
  return tot / 48 * 57.3;
}
console.log("probe", merc(lng0, lat0), at(...merc(lng0, lat0)), score(lng0, lat0));
const res = [];
for (let dy = -rad; dy <= rad; dy += 0.25) for (let dx = -rad; dx <= rad; dx += 0.25) {
  const lng = lng0 + dx * 1000 / kx, lat = lat0 + dy * 1000 / ky; const s = score(lng, lat); if (s > 0) res.push([s, lng, lat]);
}
res.sort((a, b) => b[0] - a[0]);
for (const r of res.slice(0, 6)) { const [vx, vy] = merc(r[1], r[2]); console.log(r[0].toFixed(2), r[1].toFixed(4), r[2].toFixed(4), Math.round(at(vx, vy)) + 'm'); }
