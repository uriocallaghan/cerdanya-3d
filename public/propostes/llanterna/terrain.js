// Real terrain of the Cerdanya on the z11 grid (1280x1024, ~56 m/px), baked offline from the shared DEM + orthophoto.
import { GW, GH, MPP, lngToX, latToY, clamp, mkCanvas } from './util.js';

async function pixels(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = mkCanvas(bmp.width, bmp.height);
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
  return g.getImageData(0, 0, bmp.width, bmp.height).data;
}

export class Terrain {
  static async load(base) {
    const [h, l, places] = await Promise.all([pixels(base + 'data/height.webp'), pixels(base + 'data/land.webp'), fetch('/data/places.geojson').then((r) => r.json())]);
    return new Terrain(h, l, places);
  }
  constructor(hp, lp, places) {
    const N = GW * GH;
    this.h = new Float32Array(N); this.f = new Float32Array(N); this.r = new Float32Array(N);
    this.t = new Float32Array(N); this.ins = new Uint8Array(N); this.real = new Uint8Array(N); this.lake = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      this.h[i] = hp[o] * 256 + hp[o + 1];
      this.ins[i] = lp[o + 3] === 255 ? 1 : 0; this.real[i] = lp[o + 3] >= 254 ? 1 : 0;
      this.f[i] = lp[o] / 255;
      const la = lp[o + 1] / 14; // log2 of upstream cells
      this.r[i] = this.ins[i] ? clamp((la - 8.5) / 6, 0, 1) : 0;
      this.t[i] = lp[o + 2] / 200 + 0.5;
    }
    // high lakes: perfectly flat patches of the DEM above 1500 m (Bulloses, Lanós, Camporells…)
    const H = this.h, flat = new Uint8Array(N);
    for (let y = 2; y < GH - 2; y++) for (let x = 2; x < GW - 2; x++) {
      const i = y * GW + x; if (!this.real[i] || H[i] < 1500) continue;
      let mn = 1e9, mx = -1e9;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const v = H[i + dy * GW + dx]; if (v < mn) mn = v; if (v > mx) mx = v; }
      if (mx - mn < 0.75) flat[i] = 1;
    }
    for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
      const i = y * GW + x; let n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) n += flat[i + dy * GW + dx];
      this.lake[i] = n >= 5 ? 1 : n >= 3 ? 0.5 : 0;
    }
    this.shades = new Map();
    this.places = places.features.map((f) => {
      const [lng, lat] = f.geometry.coordinates; const p = f.properties;
      const x = lngToX(lng), y = latToY(lat);
      return { name: p.name, prio: p.priority, kind: p.kind, desc: p.description || '', alt: p.altitude ?? Math.round(this.heightAt(x, y)), x, y, lng, lat };
    });
  }
  heightAt(x, y) {
    x = clamp(x, 0, GW - 1.001); y = clamp(y, 0, GH - 1.001);
    const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * GW + xi, H = this.h;
    return (H[i] * (1 - fx) + H[i + 1] * fx) * (1 - fy) + (H[i + GW] * (1 - fx) + H[i + GW + 1] * fx) * fy;
  }
  // lambert shade for a sun azimuth (deg, direction the light comes FROM, clockwise from north) and elevation
  shade(az, el) {
    const key = az + ':' + el; if (this.shades.has(key)) return this.shades.get(key);
    const a = az * Math.PI / 180, e = el * Math.PI / 180;
    const lx = Math.sin(a) * Math.cos(e), ly = -Math.cos(a) * Math.cos(e), lz = Math.sin(e);
    const S = new Float32Array(GW * GH), SL = this.slope || (this.slope = new Float32Array(GW * GH)), H = this.h;
    for (let y = 1; y < GH - 1; y++) for (let x = 1; x < GW - 1; x++) {
      const i = y * GW + x;
      const dx = (H[i + 1] - H[i - 1]) / (2 * MPP) * 1.35, dy = (H[i + GW] - H[i - GW]) / (2 * MPP) * 1.35;
      const n = 1 / Math.hypot(dx, dy, 1);
      S[i] = Math.max(0, (-dx * lx - dy * ly + lz) * n);
      SL[i] = Math.hypot(dx, dy) / 1.35;
    }
    this.shades.set(key, S); return S;
  }
}
