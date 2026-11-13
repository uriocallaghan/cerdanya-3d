// Shared loaders for the «Transhumància» preprocessing (run from the repo root).
import sharp from 'sharp';
import fs from 'node:fs';

export const Z = 11, X0 = 1032, Y0 = 755, TX = 5, TY = 4, W = TX * 256, H = TY * 256;
export const lngToX = (lng) => ((lng + 180) / 360) * 2 ** Z * 256 - X0 * 256;
export const latToY = (lat) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** Z * 256 - Y0 * 256;
};

async function rgba(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, w: info.width, h: info.height };
}

// Heights (m) at z11 as Float32Array W×H, plus inside mask from the inset tiles.
export async function loadDem() {
  const h = new Float32Array(W * H), inside = new Uint8Array(W * H);
  for (let ty = 0; ty < TY; ty++) for (let tx = 0; tx < TX; tx++) {
    for (const [dir, tgt] of [['dem', 'h'], ['inset', 'm']]) {
      const f = `public/tiles/v2/${dir}/${Z}/${X0 + tx}/${Y0 + ty}.webp`;
      if (!fs.existsSync(f)) continue;
      const { data } = await rgba(f);
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
        const i = (y * 256 + x) * 4, o = (ty * 256 + y) * W + tx * 256 + x;
        const m = data[i] * 256 + data[i + 1] + data[i + 2] / 256 - 32768;
        if (tgt === 'h') h[o] = m; else inside[o] = m > 100 ? 1 : 0;
      }
    }
  }
  return { h, inside };
}

// Orthophoto mosaic at zoom z (scale = 2^(z-11) px per unit), RGBA.
export async function loadImagery(z) {
  const s = 2 ** (z - Z), w = W * s, hh = H * s, out = new Uint8ClampedArray(w * hh * 4);
  for (let ty = 0; ty < TY * s; ty++) for (let tx = 0; tx < TX * s; tx++) {
    const f = `public/tiles/v2/imagery/${z}/${X0 * s + tx}/${Y0 * s + ty}.webp`;
    if (!fs.existsSync(f)) continue;
    const { data } = await rgba(f);
    for (let y = 0; y < 256; y++) {
      const row = ((ty * 256 + y) * w + tx * 256) * 4;
      out.set(data.subarray(y * 1024, y * 1024 + 1024), row);
    }
  }
  return { data: out, w, h: hh };
}

export function loadJSON(f) { return JSON.parse(fs.readFileSync(f, 'utf8')); }
export { sharp };
