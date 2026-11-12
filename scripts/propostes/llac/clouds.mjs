// «Reflex» — paints the towering cumulus strip (wraps horizontally) in gouache tones.
// Each cloud is a pile of round lobes on a flat base, painted lobe by lobe from the top down:
// a lilac shade disc, a cream body disc shifted toward the sun, a brilliant crown, so every bump
// of the cauliflower reads; the flat underside gets a cool blue-lilac band.
// Run from the repo root:  node scripts/propostes/llac/clouds.mjs [preview.png]
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';

const W = 2400, H = 720;
let seed = 23;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;

const c = createCanvas(W, H), g = c.getContext('2d');
const SHADE = [176, 178, 220], UNDER = [160, 168, 216], BODY = [247, 240, 228], CROWN = [255, 254, 250], WARM = [255, 238, 214];
const SUN = [0.55, -0.83]; // up and to the right

function cloud(cx, base, w, h, haze = 0) {
  // lobes: a dome profile, more lobes near the top edge
  const lobes = [];
  const n = Math.round(10 + w / 14);
  for (let i = 0; i < n; i++) {
    const u = rnd() * 2 - 1; // -1..1 across
    const prof = Math.pow(1 - Math.abs(u), 0.65); // dome
    const top = base - h * prof * (0.75 + rnd() * 0.25);
    const y = top + (base - top) * Math.pow(rnd(), 1.8);
    const r = (w * 0.08 + rnd() * w * 0.09) * (0.7 + 0.5 * prof);
    lobes.push({ x: cx + u * w * 0.5, y: Math.min(y + r * 0.6, base - r * 0.2), r });
  }
  // a few big core lobes so the tower is solid
  for (let i = 0; i < 4; i++) lobes.push({ x: cx + (rnd() - 0.5) * w * 0.35, y: base - h * (0.25 + rnd() * 0.3), r: w * (0.2 + rnd() * 0.08) });
  // a row along the base
  for (let i = 0; i < 6; i++) lobes.push({ x: cx + (rnd() - 0.5) * w * 0.95, y: base - w * 0.05, r: w * (0.07 + rnd() * 0.05) });
  lobes.sort((a, b) => (a.y - a.r) - (b.y - b.r)); // highest first, lower lobes overlap them
  const tint = (col) => mix(col, [206, 220, 242], haze);
  for (const dx of [-W, 0, W]) {
    g.save();
    g.beginPath(); g.rect(cx + dx - w, 0, w * 2, base); g.clip(); // flat base
    for (const L of lobes) {
      const x = L.x + dx, y = L.y, r = L.r;
      const f = Math.min(1, Math.max(0, (base - (y - r * 0.5)) / h)); // height in the cloud
      const exposed = !lobes.some(o => o !== L && o.r > r * 0.5 && Math.hypot(o.x - L.x - SUN[0] * r * 0.6, o.y - L.y - SUN[1] * r * 0.6) < o.r * 0.7 && (o.y - o.r) < (L.y - L.r));
      const body = mix(mix([220, 220, 240], BODY, Math.min(1, f * 3.2)), WARM, 0.25 * f);
      g.fillStyle = css(tint(mix(SHADE, body, 0.25))); g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      g.fillStyle = css(tint(body)); g.beginPath(); g.arc(x + SUN[0] * r * 0.14, y + SUN[1] * r * 0.14, r * 0.88, 0, 7); g.fill();
      if (exposed && f > 0.18) { g.fillStyle = css(tint(CROWN)); g.beginPath(); g.arc(x + SUN[0] * r * 0.3, y + SUN[1] * r * 0.3, r * 0.62, 0, 7); g.fill(); }
    }
    // cool flat underside
    const gr = g.createLinearGradient(0, base - h * 0.22, 0, base);
    gr.addColorStop(0, css(tint(UNDER), 0)); gr.addColorStop(0.55, css(tint(UNDER), 0.75)); gr.addColorStop(1, css(tint(UNDER), 0.95));
    g.globalCompositeOperation = 'source-atop';
    g.fillStyle = gr; g.fillRect(cx + dx - w, base - h * 0.22, w * 2, h * 0.22);
    g.globalCompositeOperation = 'source-over';
    g.restore();
  }
}
// distant low clouds first, then the towers
for (let i = 0; i < 14; i++) cloud(rnd() * W, 690 + rnd() * 20, 90 + rnd() * 140, 26 + rnd() * 22, 0.45);
for (let i = 0; i < 7; i++) cloud(rnd() * W, 360 + rnd() * 260, 50 + rnd() * 90, 30 + rnd() * 40, 0.12);
for (const [x, b, w, h] of [[260, 610, 420, 420], [930, 560, 300, 260], [1560, 620, 460, 470], [2120, 575, 300, 300]]) cloud(x, b, w, h, 0);

// paper grain
const img = g.getImageData(0, 0, W, H), P = img.data;
for (let i = 0; i < W * H; i++) { if (!P[i * 4 + 3]) continue; const n = ((i * 2654435761) >>> 0) / 4294967296 - 0.5; P[i * 4] += n * 6; P[i * 4 + 1] += n * 6; P[i * 4 + 2] += n * 5; }
g.putImageData(img, 0, 0);
fs.writeFileSync('public/propostes/llac/pano/clouds.webp', c.encodeSync('webp', 86));
if (process.argv[2]) {
  const p = createCanvas(W, H), pg = p.getContext('2d'); const gr = pg.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#3f8fe0'); gr.addColorStop(1, '#cfe0f2'); pg.fillStyle = gr; pg.fillRect(0, 0, W, H); pg.drawImage(c, 0, 0);
  fs.writeFileSync(process.argv[2], p.encodeSync('png'));
}
console.log('clouds ok', (fs.statSync('public/propostes/llac/pano/clouds.webp').size / 1024).toFixed(0), 'KB');
