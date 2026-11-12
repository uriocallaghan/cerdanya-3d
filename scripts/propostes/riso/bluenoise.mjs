// Void-and-cluster blue noise (Ulichney) -> print/grano.png, the riso grain threshold map.
import sharp from 'sharp';
import path from 'node:path';
import { PUB } from './data.mjs';
const N = 128, NN = N * N, SIG = 1.6;
const K = new Float32Array(NN);
for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const dx = Math.min(x, N - x), dy = Math.min(y, N - y); K[y * N + x] = Math.exp(-(dx * dx + dy * dy) / (2 * SIG * SIG)); }
let s = 7; const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const bits = new Uint8Array(NN), E = new Float32Array(NN);
const splat = (i, sign) => { const ix = i % N, iy = (i / N) | 0; for (let y = 0; y < N; y++) { const ry = ((y - iy + N) % N) * N; for (let x = 0; x < N; x++) E[y * N + x] += sign * K[ry + ((x - ix + N) % N)]; } };
const argmax = (want) => { let b = -1, bv = -1e9; for (let i = 0; i < NN; i++) if (bits[i] === want && E[i] > bv) { bv = E[i]; b = i; } return b; };
const argmin = (want) => { let b = -1, bv = 1e9; for (let i = 0; i < NN; i++) if (bits[i] === want && E[i] < bv) { bv = E[i]; b = i; } return b; };
const ones0 = Math.floor(NN * 0.1);
for (let k = 0; k < ones0;) { const i = Math.floor(rnd() * NN); if (!bits[i]) { bits[i] = 1; splat(i, 1); k++; } }
for (let it = 0; it < 20000; it++) { const c = argmax(1); bits[c] = 0; splat(c, -1); const v = argmin(0); if (v === c) { bits[c] = 1; splat(c, 1); break; } bits[v] = 1; splat(v, 1); }
const rank = new Int32Array(NN), proto = bits.slice(), protoE = E.slice();
for (let r = ones0 - 1; r >= 0; r--) { const c = argmax(1); bits[c] = 0; splat(c, -1); rank[c] = r; }
bits.set(proto); E.set(protoE);
for (let r = ones0; r < NN; r++) { const v = argmin(0); bits[v] = 1; splat(v, 1); rank[v] = r; }
const out = new Uint8Array(NN); for (let i = 0; i < NN; i++) out[i] = Math.floor((rank[i] + 0.5) / NN * 256);
await sharp(Buffer.from(out), { raw: { width: N, height: N, channels: 1 } }).png({ compressionLevel: 9 }).toFile(path.join(PUB, 'propostes/riso/print/grano.png'));
console.log('blue noise ok');
