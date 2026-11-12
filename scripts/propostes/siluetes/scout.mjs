// Scout open viewpoints: for candidate points around a centre, score how much of the
// valley is visible in a sector (far terrain over near terrain, plus visible villages).
import sharp from 'sharp';
import fs from 'node:fs';
const Z = 11, X0 = 1032, Y0 = 755, W = 1280, H = 1024, dem = new Float32Array(W * H);
for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 5; tx++) {
  const { data, info } = await sharp(`public/tiles/v2/dem/11/${X0 + tx}/${Y0 + ty}.webp`).raw().toBuffer({ resolveWithObject: true });
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const i = (y * 256 + x) * info.channels; dem[(ty * 256 + y) * W + tx * 256 + x] = data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768; }
}
const toPx = (lng, lat) => { const n = 2 ** Z * 256, s = Math.sin(lat * Math.PI / 180); return [((lng + 180) / 360) * n - X0 * 256, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n - Y0 * 256]; };
const smp = (px, py) => { const x = Math.round(px), y = Math.round(py); if (x < 0 || y < 0 || x >= W || y >= H) return 0; return dem[y * W + x]; };
const places = JSON.parse(fs.readFileSync('public/data/places.geojson')).features.filter((f) => f.properties.priority >= 2);
const [clng, clat, az0, az1, rad] = process.argv.slice(2).map(Number);
const m = 156543.03392 * Math.cos(clat * Math.PI / 180) / 2 ** Z;
const res = [];
for (let dy = -rad; dy <= rad; dy += 0.004) for (let dx = -rad; dx <= rad; dx += 0.005) {
  const lng = clng + dx, lat = clat + dy; const [px0, py0] = toPx(lng, lat); const g = smp(px0, py0); if (g <= 0) continue; const h0 = g + 6;
  let score = 0, n = 0;
  for (let a = az0; a <= az1; a += 2) {
    const az = a * Math.PI / 180, sx = Math.sin(az), sy = -Math.cos(az); let near = -90, far = -90;
    for (let d = 30; d < 40000; d += Math.max(30, d * 0.01)) { const h = smp(px0 + sx * d / m, py0 + sy * d / m); if (h <= 0) break; const e = Math.atan2(h - h0 - d * d / 14.6e6, d) * 57.3; if (d < 2500) near = Math.max(near, e); else far = Math.max(far, e); }
    score += Math.max(-1, Math.min(4, far - near)); n++;
  }
  let vis = 0;
  for (const f of places) { const [px, py] = toPx(...f.geometry.coordinates); const ddx = (px - px0) * m, ddy = (py - py0) * m, d = Math.hypot(ddx, ddy); if (d < 500 || d > 35000) continue;
    let a = Math.atan2(ddx, -ddy) * 57.3; a = (a + 360) % 360; if (a < az0 - 30 || a > az1 + 30) continue;
    const e = Math.atan2(smp(px, py) + 8 - h0 - d * d / 14.6e6, d); let ok = true;
    for (let t = 60; t < d - 250; t += Math.max(30, t * 0.01)) { const hh = smp(px0 + ddx / d * t / m, py0 + ddy / d * t / m); if (Math.atan2(hh - h0 - t * t / 14.6e6, t) > e) { ok = false; break; } }
    if (ok) vis++; }
  res.push({ lng: +lng.toFixed(4), lat: +lat.toFixed(4), g: Math.round(g), score: +(score / n).toFixed(2), vis });
}
res.sort((a, b) => (b.score + b.vis * 0.25) - (a.score + a.vis * 0.25));
console.log(res.slice(0, 12).map((r) => JSON.stringify(r)).join('\n'));
