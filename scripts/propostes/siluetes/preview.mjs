import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
const D = 'public/propostes/siluetes/data/';
const meta = JSON.parse(fs.readFileSync(D + 'views.json'));
const NB = meta.bands.length - 1, NAZ = meta.naz;
for (const v of meta.views) {
  const buf = fs.readFileSync(D + v.id + '.bin');
  const ang = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + NAZ * NB * 2));
  const W = 3600, H = 700, sc = 30; // px per degree vertical
  const c = createCanvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#f4c27a'; g.fillRect(0, 0, W, H);
  for (let b = NB - 1; b >= 0; b--) {
    const t = b / (NB - 1);
    g.fillStyle = `rgb(${40 + 170 * t},${30 + 120 * t},${50 + 110 * t})`;
    g.beginPath(); g.moveTo(0, H);
    for (let a = 0; a < NAZ; a++) { const e = ang[a * NB + b]; g.lineTo(a, e === -32768 ? H : H * 0.6 - (e / 1000) * sc); }
    g.lineTo(W, H); g.fill();
  }
  g.fillStyle = '#000'; g.font = '22px sans-serif';
  for (let a = 0; a < 360; a += 30) g.fillText(a + '°', a * 10, 30);
  for (const p of v.places.filter((p) => p.pr >= 2)) {
    g.fillStyle = p.vis ? '#fff' : '#f00';
    g.fillText(p.name, p.az * 10, H * 0.6 - p.el * sc - 40 - (p.pr * 7));
    g.fillRect(p.az * 10, H * 0.6 - p.el * sc - 30, 2, 30);
  }
  fs.writeFileSync(`${process.argv[2]}/${v.id}.png`, c.toBuffer('image/png'));
}
