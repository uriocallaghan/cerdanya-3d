// Land-cover hints from the orthophoto (z12): forest / open / rock / water / built, normalised per sector
// (the two imagery sources differ in colour), in a 2560×2048 grid (2× the DEM grid).
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';
import { GW, GH, X0, Y0, lngLatToGrid, blur } from './terrain.mjs';

export async function loadCover(ter) {
  const W2 = GW * 2, H2 = GH * 2, N2 = W2 * H2;
  const c = createCanvas(W2, H2), g = c.getContext('2d');
  for (let x = 0; x < 10; x++) for (let y = 0; y < 8; y++) {
    const p = `public/tiles/v2/imagery/12/${X0 * 2 + x}/${Y0 * 2 + y}.webp`;
    if (fs.existsSync(p)) g.drawImage(await loadImage(fs.readFileSync(p)), x * 256, y * 256);
  }
  const img = g.getImageData(0, 0, W2, H2).data;
  // sector mask
  const mc = createCanvas(W2, H2), mg = mc.getContext('2d');
  mg.fillStyle = '#000'; mg.fillRect(0, 0, W2, H2);
  const M = JSON.parse(fs.readFileSync('public/data/municipalities.geojson'));
  for (const f of M.features) {
    mg.fillStyle = f.properties.sector === 'alta' ? '#f00' : '#0f0';
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    mg.beginPath();
    for (const poly of polys) for (const ring of poly) ring.forEach(([lng, lat], k) => { const [x, y] = lngLatToGrid(lng, lat); k ? mg.lineTo(x * 2, y * 2) : mg.moveTo(x * 2, y * 2); });
    mg.fill('evenodd');
  }
  const sm = mg.getImageData(0, 0, W2, H2).data;
  const sector = new Uint8Array(N2); // 0 none, 1 alta (FR), 2 baixa (ES)
  const L = new Float32Array(N2), Gr = new Float32Array(N2), Sat = new Float32Array(N2), Bl = new Float32Array(N2);
  for (let i = 0; i < N2; i++) {
    sector[i] = img[i * 4 + 3] < 128 ? 0 : sm[i * 4] > 128 ? 1 : sm[i * 4 + 1] > 128 ? 2 : 0;
    const r = img[i * 4], gg = img[i * 4 + 1], b = img[i * 4 + 2];
    L[i] = 0.3 * r + 0.55 * gg + 0.15 * b;
    Gr[i] = (gg - (r + b) / 2);
    Bl[i] = b - r;
    Sat[i] = Math.max(r, gg, b) - Math.min(r, gg, b);
  }
  // per-sector percentile normalisation of luma
  const pct = (arr, sec, qs) => { const v = []; for (let i = 0; i < N2; i += 3) if (sector[i] === sec) v.push(arr[i]); v.sort((a, b) => a - b); return qs.map((q) => v[Math.floor(q * (v.length - 1))]); };
  const Ln = new Float32Array(N2);
  for (const sec of [1, 2]) {
    const [p10, p50, p90] = pct(L, sec, [0.1, 0.5, 0.9]);
    for (let i = 0; i < N2; i++) if (sector[i] === sec) Ln[i] = (L[i] - p50) / (p90 - p10);
  }
  const Lb = blur(Ln, W2, H2, 3, 2); // de-noise
  const Lloc = blur(Ln, W2, H2, 60, 2);
  const forest = new Float32Array(N2), rock = new Float32Array(N2), water = new Float32Array(N2), built = new Float32Array(N2);
  const Sb = blur(Sat, W2, H2, 2, 1);
  for (let i = 0; i < N2; i++) {
    if (!sector[i]) continue;
    const gx = (i % W2) / 2, gy = Math.floor(i / W2) / 2;
    const e = ter.E[(gy | 0) * GW + (gx | 0)];
    const dark = -(Lb[i] - 0.4 * Lloc[i]);
    let fo = 1 / (1 + Math.exp(-(dark - 0.12) * 12));
    const gi = (gy | 0) * GW + (gx | 0);
    const sl = Math.hypot(ter.E[gi + 1] - ter.E[gi - 1], ter.E[gi + GW] - ter.E[gi - GW]) / 113;
    if (e < 1350 && sl < 0.12) fo *= 0.55;
    if (e > 2250) fo *= Math.max(0, 1 - (e - 2250) / 250);
    forest[i] = fo;
    rock[i] = Math.max(0, Math.min(1, (Lb[i] - 0.35) * 2.2)) * Math.min(1, Math.max(0, (e - 2100) / 300)) * (Sb[i] < 40 ? 1 : 0.5);
    built[i] = 0;
  }
  return { W2, H2, sector, forest, rock, Ln: Lb };
}
