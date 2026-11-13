// dev helper: list water blobs (centroid, size, elevation)
import { loadDEM, x2lng, y2lat } from './geo.mjs';
import { landcover, CL } from './landcover.mjs';
const dem = await loadDEM(); const lc = await landcover(dem);
const seen = new Uint8Array(lc.W * lc.H); const out = [];
for (let i = 0; i < lc.W * lc.H; i++) {
  if (lc.cls[i] !== CL.WATER || seen[i]) continue;
  const st = [i]; seen[i] = 1; let n = 0, sx = 0, sy = 0;
  while (st.length) { const j = st.pop(); n++; const x = j % lc.W, y = (j / lc.W) | 0; sx += x; sy += y;
    for (const k of [j - 1, j + 1, j - lc.W, j + lc.W]) if (k >= 0 && k < lc.cls.length && !seen[k] && lc.cls[k] === CL.WATER) { seen[k] = 1; st.push(k); } }
  if (n < 25) continue;
  const lng = x2lng(2064 + sx / n / 256, 12), lat = y2lat(1510 + sy / n / 256, 12);
  out.push([n, lng.toFixed(4), lat.toFixed(4), Math.round(dem.sample(lng, lat))]);
}
console.log(out.sort((a, b) => b[0] - a[0]).slice(0, 15).map((r) => r.join(' ')).join('\n'));
