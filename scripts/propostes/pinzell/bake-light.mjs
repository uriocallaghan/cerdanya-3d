// Pinzell — la paleta i la llum del quadre.
//
// Una sola imatge RGBA que MapLibre estén sobre el relleu, per damunt de
// l'ortofoto, perquè el pintor trobi el quadre ja plantejat:
//
//  · un vel de color per alçada i orientació — prat groc-verd a la plana,
//    verd fresc als solells, avetosa fonda a les obagues, prat alpí, roca
//    lila i neu als cims — a mitja opacitat, que deixa passar els camps;
//  · la llum: sol de tarda d'estiu (ponent-mestral, baix), ombres projectades
//    de les serres sobre les valls i només tres valors — llum de crema,
//    color local, ombra blava — amb vores suaus.
//
//   node scripts/propostes/pinzell/bake-light.mjs
//
// Llegeix public/propostes/pinzell/dem/11 (relleu estès, vegeu bake-dem.mjs)
// i public/tiles/v2/inset/11 (màscara del territori) i escriu
// public/propostes/pinzell/llum.webp i en diu les cantonades (lng/lat).
import { readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const DEM = join(root, 'public/propostes/pinzell/dem/11');
const INSET = join(root, 'public/tiles/v2/inset/11');
const OUT = join(root, 'public/propostes/pinzell/llum.webp');
const T = 256;
const Z = 11;
const EXAG = 2; // el mateix que el relleu del mapa
const PX = (40075016.686 * Math.cos((42.45 * Math.PI) / 180)) / (T * 2 ** Z);
const SUN_AZ = 293; // graus des del nord, en sentit horari
const SUN_ALT = 35;

const xs = readdirSync(DEM).map(Number).sort((a, b) => a - b);
const ys = readdirSync(join(DEM, String(xs[0]))).map((f) => parseInt(f, 10)).sort((a, b) => a - b);
const W = xs.length * T;
const H = ys.length * T;

async function mosaic(dir) {
  const out = new Float32Array(W * H);
  for (const x of xs) {
    for (const y of ys) {
      const { data, info } = await sharp(join(dir, String(x), `${y}.webp`)).raw().toBuffer({ resolveWithObject: true });
      const ch = info.channels;
      for (let j = 0; j < T; j++) {
        for (let i = 0; i < T; i++) {
          const k = (j * T + i) * ch;
          out[((y - ys[0]) * T + j) * W + (x - xs[0]) * T + i] = data[k] * 256 + data[k + 1] + data[k + 2] / 256 - 32768;
        }
      }
    }
  }
  return out;
}
const elev = await mosaic(DEM);
const inset = await mosaic(INSET);

const at = (x, y) => {
  x = Math.min(W - 1.001, Math.max(0, x));
  y = Math.min(H - 1.001, Math.max(0, y));
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const k = j * W + i;
  return (elev[k] * (1 - fx) + elev[k + 1] * fx) * (1 - fy) + (elev[k + W] * (1 - fx) + elev[k + W + 1] * fx) * fy;
};

// Llum directa (Lambert) i ombra projectada, amb una mica de penombra.
const rad = Math.PI / 180;
const lambert = new Float32Array(W * H);
const obaga = new Float32Array(W * H); // 1 = obaga (mira al nord), -1 = solell
const steep = new Float32Array(W * H); // pendent real, sense exagerar
const shadow = new Float32Array(W * H);
const suns = [];
for (const [da, dl] of [[0, 0], [-4, -2.5], [4, -2.5], [-4, 2.5], [4, 2.5]]) {
  const az = (SUN_AZ + da) * rad;
  const alt = (SUN_ALT + dl) * rad;
  suns.push({ dx: Math.sin(az), dy: -Math.cos(az), tan: Math.tan(alt) });
}
const sunE = Math.sin(SUN_AZ * rad) * Math.cos(SUN_ALT * rad);
const sunN = Math.cos(SUN_AZ * rad) * Math.cos(SUN_ALT * rad);
const sunU = Math.sin(SUN_ALT * rad);
const TOP = 2950 * EXAG;
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const k = y * W + x;
    const dzde = ((at(x + 1, y) - at(x - 1, y)) / (2 * PX)) * EXAG;
    const dzdn = ((at(x, y - 1) - at(x, y + 1)) / (2 * PX)) * EXAG;
    const len = Math.hypot(dzde, dzdn, 1);
    lambert[k] = Math.max(0, (-dzde * sunE - dzdn * sunN + sunU) / len);
    obaga[k] = -dzdn / len;
    steep[k] = Math.hypot(dzde, dzdn) / EXAG;
    const h0 = elev[k] * EXAG + 12;
    let dark = 0;
    for (const s of suns) {
      for (let t = 1.5; t < 320; t += t < 24 ? 1 : 2) {
        const ray = h0 + t * PX * s.tan;
        if (ray > TOP) break;
        if (at(x + s.dx * t, y + s.dy * t) * EXAG > ray) {
          dark++;
          break;
        }
      }
    }
    shadow[k] = dark / suns.length;
  }
}

// Una mica de difuminat perquè les vores siguin de pinzell, no de píxel.
function blur(src, radius) {
  const tmp = new Float32Array(W * H);
  const out = new Float32Array(W * H);
  const w = [];
  let sum = 0;
  for (let i = -radius; i <= radius; i++) { w.push(Math.exp((-i * i) / (radius * radius * 0.5))); sum += w[w.length - 1]; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let i = -radius; i <= radius; i++) s += src[y * W + Math.min(W - 1, Math.max(0, x + i))] * w[i + radius];
    tmp[y * W + x] = s / sum;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0;
    for (let i = -radius; i <= radius; i++) s += tmp[Math.min(H - 1, Math.max(0, y + i)) * W + x] * w[i + radius];
    out[y * W + x] = s / sum;
  }
  return out;
}
const lit = new Float32Array(W * H);
for (let k = 0; k < W * H; k++) lit[k] = (lambert[k] * (1 - shadow[k])) / sunU; // 1 = pla al sol
const litSoft = blur(lit, 3);
// La màscara: el territori de l'inset, amb els forats tapats (hi ha petits
// enclavaments sense dades) i tres píxels més enfora, fins al contorn real.
const insideRaw = new Uint8Array(W * H);
for (let k = 0; k < W * H; k++) insideRaw[k] = inset[k] > 850 ? 1 : 0;
const outside = new Uint8Array(W * H);
const stack = [];
for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
while (stack.length) {
  const k = stack.pop();
  if (outside[k] || insideRaw[k]) continue;
  outside[k] = 1;
  const x = k % W;
  if (x > 0) stack.push(k - 1);
  if (x < W - 1) stack.push(k + 1);
  if (k >= W) stack.push(k - W);
  if (k < W * (H - 1)) stack.push(k + W);
}
const mask = new Float32Array(W * H);
for (let k = 0; k < W * H; k++) mask[k] = outside[k] ? 0 : 1;
const maskSoft = blur(mask, 3);
const northSoft = blur(obaga, 3);
const steepSoft = blur(steep, 2);
const elevSoft = blur(elev, 1);

// La paleta per alçada (graons de pintor, units amb suavitat).
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const rampOf = (stops) => {
  const s = stops.map(([e, c]) => [e, hex(c)]);
  return (e) => {
    if (e <= s[0][0]) return s[0][1];
    for (let i = 1; i < s.length; i++) {
      if (e <= s[i][0]) {
        const t = (e - s[i - 1][0]) / (s[i][0] - s[i - 1][0]);
        return [0, 1, 2].map((c) => s[i - 1][1][c] + (s[i][1][c] - s[i - 1][1][c]) * t);
      }
    }
    return s[s.length - 1][1];
  };
};
// Solell: prats i boscos clars. Obaga: avetosa fonda.
const sunny = rampOf([[900, '#bcd96c'], [1200, '#b2d564'], [1400, '#8fc65a'], [1700, '#6db257'], [2050, '#5a9e55'], [2300, '#9bb866'], [2450, '#b9b3c4'], [2700, '#d6d2e4'], [2850, '#ffffff']]);
const shady = rampOf([[900, '#aed164'], [1200, '#9ccc5c'], [1400, '#4f9a56'], [1650, '#2f7450'], [2050, '#1f5a48'], [2300, '#6f9a66'], [2450, '#a29fc0'], [2650, '#cfcce2'], [2780, '#ffffff']]);

// Al doble de resolució, retallat al territori, i tres valors.
const S = 2;
const BOUNDS = [1.55, 42.25, 2.19, 42.65];
const tileX = (lng) => ((lng + 180) / 360) * 2 ** Z;
const tileY = (lat) => ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** Z;
const CX0 = Math.max(0, Math.floor((tileX(BOUNDS[0]) - xs[0]) * T) - 2);
const CX1 = Math.min(W, Math.ceil((tileX(BOUNDS[2]) - xs[0]) * T) + 2);
const CY0 = Math.max(0, Math.floor((tileY(BOUNDS[3]) - ys[0]) * T) - 2);
const CY1 = Math.min(H, Math.ceil((tileY(BOUNDS[1]) - ys[0]) * T) + 2);
const OW = (CX1 - CX0) * S;
const OH = (CY1 - CY0) * S;
const sample = (f, x, y) => {
  x = Math.min(W - 1.001, Math.max(0, x));
  y = Math.min(H - 1.001, Math.max(0, y));
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const k = j * W + i;
  return (f[k] * (1 - fx) + f[k + 1] * fx) * (1 - fy) + (f[k + W] * (1 - fx) + f[k + W + 1] * fx) * fy;
};
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const out = Buffer.alloc(OW * OH * 4);
for (let y = 0; y < OH; y++) {
  for (let x = 0; x < OW; x++) {
    const sx = CX0 + (x + 0.5) / S - 0.5;
    const sy = CY0 + (y + 0.5) / S - 0.5;
    const v = sample(litSoft, sx, sy);
    const m = smooth(0.12, 0.3, sample(maskSoft, sx, sy));
    const e = sample(elevSoft, sx, sy);
    const nn = sample(northSoft, sx, sy);
    const st = sample(steepSoft, sx, sy);
    // El vel: color per alçada, entre solell i obaga.
    const ob = smooth(-0.04, 0.2, nn);
    const cs = sunny(e);
    const co = shady(e);
    let vr = cs[0] + (co[0] - cs[0]) * ob;
    let vg = cs[1] + (co[1] - cs[1]) * ob;
    let vb = cs[2] + (co[2] - cs[2]) * ob;
    // Roca lila als pendents drets de l'alta muntanya.
    const rock = smooth(0.55, 0.85, st) * smooth(1900, 2300, e) * (1 - smooth(2700, 2850, e));
    vr += (168 - vr) * rock;
    vg += (162 - vg) * rock;
    vb += (190 - vb) * rock;
    // A la plana el vel és fi i deixa passar els camps; amunt cobreix més.
    let va = 0.42 + 0.26 * smooth(1250, 1600, e) + 0.14 * smooth(2300, 2700, e);
    // La llum, per sobre.
    const shade = smooth(0.56, 0.42, v); // ombra
    const deep = smooth(0.2, 0.08, v); // ombra fonda
    const sun = smooth(1.22, 1.4, v); // vessant de cara al sol
    let lr;
    let lg;
    let lb;
    let la;
    if (shade > 0.001) {
      lr = 58 + (44 - 58) * deep;
      lg = 84 + (58 - 84) * deep;
      lb = 150 + (128 - 150) * deep;
      la = shade * (0.46 + 0.14 * deep);
    } else {
      lr = 255;
      lg = 240;
      lb = 180;
      la = sun * 0.3;
    }
    const a = la + va * (1 - la);
    const k = (y * OW + x) * 4;
    out[k] = Math.round((lr * la + vr * va * (1 - la)) / a);
    out[k + 1] = Math.round((lg * la + vg * va * (1 - la)) / a);
    out[k + 2] = Math.round((lb * la + vb * va * (1 - la)) / a);
    out[k + 3] = Math.round(a * m * 255);
  }
}
const info = await sharp(out, { raw: { width: OW, height: OH, channels: 4 } }).webp({ quality: 82, alphaQuality: 85, effort: 6 }).toFile(OUT);
const lng = (x) => (x / 2 ** Z) * 360 - 180;
const lat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / 2 ** Z))) * 180) / Math.PI;
const west = lng(xs[0] + CX0 / T);
const east = lng(xs[0] + CX1 / T);
const north = lat(ys[0] + CY0 / T);
const south = lat(ys[0] + CY1 / T);
console.log(`${OW}×${OH}, ${(info.size / 1024).toFixed(0)} KB → ${OUT}`);
console.log('coordinates:', JSON.stringify([[west, north], [east, north], [east, south], [west, south]]));
