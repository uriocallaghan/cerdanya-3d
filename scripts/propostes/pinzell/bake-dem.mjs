// Pinzell — relleu sense cingle.
//
// El relleu del lloc (`public/tiles/v2/dem`) cau a 0 m fora del territori, i
// MapLibre hi aixeca una paret de quilòmetres que el pintor no sap pintar bé.
// Aquest guió estén cap enfora l'alçada de la vora (cada píxel de fora pren
// la dels veïns ja omplerts), de manera que el model acaba en un full net i és
// el pintor qui dibuixa el gruix de terra de la vall que sura.
//
//   node scripts/propostes/pinzell/bake-dem.mjs
//
// Llegeix public/tiles/v2/dem/11 i escriu public/propostes/pinzell/dem/{z}/{x}/{y}.webp
// (terrarium, WebP sense pèrdua) per als mateixos z/x/y que l'original.
import { readdirSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const SRC = join(root, 'public/tiles/v2/dem');
const OUT = join(root, 'public/propostes/pinzell/dem');
const Z = 11;
const T = 256;

const xs = readdirSync(join(SRC, String(Z))).map(Number).sort((a, b) => a - b);
const ys = readdirSync(join(SRC, String(Z), String(xs[0]))).map((f) => parseInt(f, 10)).sort((a, b) => a - b);
const X0 = xs[0];
const Y0 = ys[0];
const W = xs.length * T;
const H = ys.length * T;
const elev = new Float32Array(W * H);

for (const x of xs) {
  for (const y of ys) {
    const file = join(SRC, String(Z), String(x), `${y}.webp`);
    if (!existsSync(file)) continue;
    const { data, info } = await sharp(file).raw().toBuffer({ resolveWithObject: true });
    const ch = info.channels;
    for (let j = 0; j < T; j++) {
      for (let i = 0; i < T; i++) {
        const k = (j * T + i) * ch;
        elev[(y - Y0) * T * W + j * W + (x - X0) * T + i] = data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768;
      }
    }
  }
}

// Omple cap enfora, anell a anell, amb la mitjana dels veïns ja omplerts.
const filled = new Uint8Array(W * H);
let frontier = [];
let inside = 0;
// La vora original té alguns píxels a mig caure (0–850 m): també són «fora».
for (let i = 0; i < W * H; i++) if (elev[i] > 850) { filled[i] = 1; inside++; }
const neighbours = [-1, 1, -W, W, -W - 1, -W + 1, W - 1, W + 1];
const near = (i) => {
  const x = i % W;
  const out = [];
  for (const d of neighbours) {
    const n = i + d;
    if (n < 0 || n >= W * H) continue;
    const nx = n % W;
    if (Math.abs(nx - x) > 1) continue;
    out.push(n);
  }
  return out;
};
const queued = new Uint8Array(W * H);
for (let i = 0; i < W * H; i++) {
  if (!filled[i]) continue;
  for (const n of near(i)) if (!filled[n] && !queued[n]) { queued[n] = 1; frontier.push(n); }
}
let rings = 0;
while (frontier.length) {
  const values = new Float32Array(frontier.length);
  frontier.forEach((i, k) => {
    let s = 0;
    let c = 0;
    for (const n of near(i)) if (filled[n]) { s += elev[n]; c++; }
    values[k] = s / c;
  });
  const next = [];
  frontier.forEach((i, k) => { elev[i] = values[k]; filled[i] = 1; });
  for (const i of frontier) for (const n of near(i)) if (!filled[n] && !queued[n]) { queued[n] = 1; next.push(n); }
  frontier = next;
  rings++;
}
console.log(`z${Z}: ${W}×${H}, ${inside} píxels dins, ${rings} anells omplerts`);

const at = (x, y) => elev[Math.min(H - 1, Math.max(0, y)) * W + Math.min(W - 1, Math.max(0, x))];
let total = 0;
let count = 0;
for (const zs of readdirSync(SRC)) {
  const z = Number(zs);
  if (!(z <= Z)) continue;
  const f = 2 ** (Z - z); // píxels de z11 per píxel d'aquest zoom
  for (const xsd of readdirSync(join(SRC, zs))) {
    for (const yf of readdirSync(join(SRC, zs, xsd))) {
      const x = Number(xsd);
      const y = parseInt(yf, 10);
      const buf = Buffer.alloc(T * T * 3);
      // Origen d'aquesta tessel·la en píxels del mosaic de z11.
      const ox = x * f * T - X0 * T;
      const oy = y * f * T - Y0 * T;
      const step = Math.max(1, Math.min(f, 8));
      for (let j = 0; j < T; j++) {
        for (let i = 0; i < T; i++) {
          let s = 0;
          let c = 0;
          for (let b = 0; b < step; b++) {
            for (let a = 0; a < step; a++) {
              s += at(ox + Math.floor((i + (a + 0.5) / step) * f), oy + Math.floor((j + (b + 0.5) / step) * f));
              c++;
            }
          }
          const v = s / c + 32768;
          const k = (j * T + i) * 3;
          buf[k] = Math.floor(v / 256);
          buf[k + 1] = Math.floor(v) % 256;
          buf[k + 2] = Math.floor((v - Math.floor(v)) * 256);
        }
      }
      const dir = join(OUT, zs, xsd);
      mkdirSync(dir, { recursive: true });
      const info = await sharp(buf, { raw: { width: T, height: T, channels: 3 } }).webp({ lossless: true, effort: 6 }).toFile(join(dir, `${y}.webp`));
      total += info.size;
      count++;
    }
  }
}
console.log(`${count} tessel·les, ${(total / 1024).toFixed(0)} KB a ${OUT}`);
