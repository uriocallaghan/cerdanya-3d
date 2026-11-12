// Debug: what does the DEM hold around each gazetteer summit?
import { loadDem, toPx, toLngLat, MPP } from './lib.mjs';
import { SUMMITS } from './views.mjs';
const { dem, W } = await loadDem();
for (const s of SUMMITS) {
  const [px, py] = toPx(s.lng, s.lat);
  const out = [];
  for (const R of [600, 1200, 2000, 3000]) {
    let bz = 0, bx = 0, by = 0; const r = R / MPP;
    for (let y = Math.floor(py - r); y <= py + r; y++) for (let x = Math.floor(px - r); x <= px + r; x++) {
      if (Math.hypot(x - px, y - py) > r) continue;
      if (dem[y * W + x] > bz) { bz = dem[y * W + x]; bx = x; by = y; }
    }
    const [lng, lat] = toLngLat(bx + 0.5, by + 0.5);
    out.push(`${R}m: ${Math.round(bz)} @${lng.toFixed(4)},${lat.toFixed(4)}`);
  }
  console.log(s.name.padEnd(26), s.alt, 'here', Math.round(dem[(py | 0) * W + (px | 0)]), '|', out.join(' | '));
}
