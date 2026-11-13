// dev preview: stack the baked planes at the hero view (crop = phone window if 'phone')
import fs from 'node:fs'; import { createCanvas, loadImage } from './data.mjs';
const [dir, out, mode] = process.argv.slice(2);
const sc = JSON.parse(fs.readFileSync('public/propostes/multipla/scene.json', 'utf8'));
const { w, h, cx, cy, f } = sc.hero;
const c = createCanvas(w, h), g = c.getContext('2d');
const gr = g.createLinearGradient(0, 0, 0, 700); gr.addColorStop(0, '#3f8fe0'); gr.addColorStop(1, '#cfe4f4'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
for (const p of [...sc.planes].reverse()) g.drawImage(await loadImage(fs.readFileSync(`${dir}/${p.id}.png`)), 0, p.top);
let oc = c;
if (mode === 'phone') { const hw = Math.tan(20 * Math.PI / 180) * f, hh = Math.tan(38 * Math.PI / 180) * f; oc = createCanvas(Math.round(hw * 2), Math.round(hh * 2)); oc.getContext('2d').drawImage(c, -(cx - hw), -(cy - hh)); }
fs.writeFileSync(out, oc.toBuffer('image/png'));
