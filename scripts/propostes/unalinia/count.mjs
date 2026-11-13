import fs from 'node:fs';
import { decodeInk, expand } from '../../../public/propostes/unalinia/curve.js';
const meta = JSON.parse(fs.readFileSync('public/propostes/unalinia/line.json'));
const b = fs.readFileSync('public/propostes/unalinia/line.bin'); const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
let tot = 0; for (const ink of meta.inks) { const e = expand(decodeInk(buf, meta, ink)); tot += e.count; console.log(ink.name, ink.n, e.count, Math.round(e.length)); }
console.log('total', tot);
