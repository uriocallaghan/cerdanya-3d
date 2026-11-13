// debug: draw the line classes in colour around a place
import fs from 'node:fs';
import { createCanvas } from '@napi-rs/canvas';
const [out, name, half = 400] = process.argv.slice(2);
const a = JSON.parse(fs.readFileSync('public/propostes/pintar/data/art.json'));
const p = a.places.find((q) => q.n === name);
const c = createCanvas(half * 2, half * 2), x = c.getContext('2d');
x.fillStyle = '#fff'; x.fillRect(0, 0, half * 2, half * 2); x.translate(half - p.x, half - p.y);
const col = { sil: 'red', edge: 'black', reg: 'green', parcel: 'orange', ridge: 'blue', hach: 'purple', river: 'cyan' };
const dec = (d) => { const o = []; let X = 0, Y = 0; for (let i = 0; i < d.length; i += 2) { X += d[i]; Y += d[i + 1]; o.push(X / 2, Y / 2); } return o; };
const draw = (cls, d) => { const q = dec(d); x.strokeStyle = col[cls]; x.lineWidth = 1.5; x.beginPath(); for (let i = 0; i < q.length; i += 2) i ? x.lineTo(q[i], q[i + 1]) : x.moveTo(q[i], q[i + 1]); x.stroke(); };
for (const [cls, , d] of a.lines) draw(cls, d);
for (const d of a.ridges) draw('ridge', d); for (const d of a.hach) draw('hach', d); for (const d of a.rivers) draw('river', d);
fs.writeFileSync(out, c.toBuffer('image/png'));
