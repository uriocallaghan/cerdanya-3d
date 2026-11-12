// Debug helper: composite a view's three layers over a flat sky into one PNG.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
const [id, out, x0 = 0, w = 0] = process.argv.slice(2);
const L = await Promise.all(['far', 'mid', 'near'].map(l => loadImage(fs.readFileSync(`public/propostes/llac/pano/${id}-${l}.webp`))));
const W = +w || L[0].width, H = L[0].height;
const c = createCanvas(W, H), g = c.getContext('2d');
const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#3f8fe0'); gr.addColorStop(1, '#dfe8f2'); g.fillStyle = gr; g.fillRect(0, 0, W, H);
for (const im of L) g.drawImage(im, -x0, 0);
fs.writeFileSync(out, c.encodeSync('png'));
