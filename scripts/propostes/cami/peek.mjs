// Quick look at DEM values at a few coordinates (debug helper).
import { loadDem, toPx, bilinear, MPP } from './lib.mjs';
const { dem, W, H } = await loadDem();
console.log('MPP', MPP);
const pts = { carlit: [1.9319, 42.5697], bollosa: [2.0010, 42.5600], sobirans: [1.9480, 42.5750], viver: [1.9775, 42.57], start: [1.6850, 42.3585], puigmal: [2.1167, 42.3833], puigpedros: [1.772, 42.497], tosa: [1.8914, 42.3206], cadi: [1.6736, 42.2867], moixero: [1.8156, 42.3075], tossaplana: [1.6658, 42.4739], cambradase: [2.1339, 42.4556], peric: [2.0553, 42.6117] };
for (const [n, [lng, lat]] of Object.entries(pts)) {
  const [x, y] = toPx(lng, lat);
  let best = 0, bx = 0, by = 0;
  for (let dy = -25; dy <= 25; dy++) for (let dx = -25; dx <= 25; dx++) { const v = dem[((y | 0) + dy) * W + (x | 0) + dx] || 0; if (v > best) { best = v; bx = dx; by = dy; } }
  console.log(n, x.toFixed(0), y.toFixed(0), bilinear(dem, W, H, x, y).toFixed(0), 'max±25px', best.toFixed(0), bx, by);
}
