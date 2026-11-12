// Terrain: the z11 DEM (1280×1024 px on the tile grid 1032..1036 × 755..758), filled
// outside the territory with plausible far ranges, plus the offline land-cover map.
export const GW = 1280, GH = 1024, TX0 = 1032, TY0 = 755;
export const EXAG = 1.45;
export const MPP = (156543.034 * Math.cos((42.43 * Math.PI) / 180)) / 2048; // metres per z11 px
const WORLD = 2048 * 256;

export const lonToX = (lon) => ((lon + 180) / 360) * WORLD - TX0 * 256;
export const latToY = (lat) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD - TY0 * 256;
};
export const xToLon = (x) => ((x + TX0 * 256) / WORLD) * 360 - 180;
export const yToLat = (y) => { const n = Math.PI - (2 * Math.PI * (y + TY0 * 256)) / WORLD; return (180 / Math.PI) * Math.atan(Math.sinh(n)); };

async function bitmap(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return createImageBitmap(await r.blob());
}
function pixels(img, w, h) {
  const c = new OffscreenCanvasOr(w, h), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, w, h).data;
}
function OffscreenCanvasOr(w, h) {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}

function hash2(x, y) { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy), b = hash2(ix + 1, iy), c = hash2(ix, iy + 1), d = hash2(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
export { hash2, vnoise };

export class Terrain {
  async load(base = '/tiles/v2/dem/11') {
    const jobs = [];
    for (let tx = 0; tx < 5; tx++) for (let ty = 0; ty < 4; ty++)
      jobs.push(bitmap(`${base}/${TX0 + tx}/${TY0 + ty}.webp`).then((b) => ({ b, tx, ty })));
    const coverP = bitmap(new URL('./cover.png', import.meta.url));
    const c = new OffscreenCanvasOr(GW, GH), g = c.getContext('2d', { willReadFrequently: true });
    for (const { b, tx, ty } of await Promise.all(jobs)) g.drawImage(b, tx * 256, ty * 256);
    const d = g.getImageData(0, 0, GW, GH).data;
    const h = new Float32Array(GW * GH), inside = new Uint8Array(GW * GH);
    for (let i = 0; i < h.length; i++) {
      const v = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
      if (v > 1) { h[i] = v; inside[i] = 1; }
    }
    this.inside = inside;
    const raw = this.fillOutside(h, inside);
    // painter's licence: mountains a little taller than life (relief ×EXAG above the plain)
    for (let i = 0; i < raw.length; i++) raw[i] = 1000 + (raw[i] - 1000) * EXAG;
    this.h = raw;
    this.hs = this.blurred(this.h, 2);
    const cb = await coverP;
    const cd = pixels(cb, cb.width, cb.height);
    this.CW = cb.width; this.CH = cb.height;
    this.cover = new Uint8Array(this.CW * this.CH);
    for (let i = 0; i < this.cover.length; i++) this.cover[i] = Math.round(cd[i * 4] / 32);
    return this;
  }

  // push-pull fill of the outside (0 m) area, then far ranges of noise so no view looks into a hole
  fillOutside(h, inside) {
    let w = GW, hh = GH;
    const levels = [{ v: h.slice(), m: Float32Array.from(inside), w, h: hh }];
    while (w > 4) {
      const p = levels[levels.length - 1], nw = Math.ceil(p.w / 2), nh = Math.ceil(p.h / 2);
      const v = new Float32Array(nw * nh), m = new Float32Array(nw * nh);
      for (let y = 0; y < nh; y++) for (let x = 0; x < nw; x++) {
        let sv = 0, sm = 0;
        for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
          const xx = Math.min(p.w - 1, 2 * x + dx), yy = Math.min(p.h - 1, 2 * y + dy), k = yy * p.w + xx;
          sv += p.v[k] * p.m[k]; sm += p.m[k];
        }
        v[y * nw + x] = sm > 0 ? sv / sm : 0; m[y * nw + x] = Math.min(1, sm);
      }
      levels.push({ v, m, w: nw, h: nh }); w = nw; hh = nh;
    }
    for (let l = levels.length - 2; l >= 0; l--) {
      const p = levels[l], q = levels[l + 1];
      for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
        const k = y * p.w + x; if (p.m[k] >= 1) continue;
        const fx = Math.min(q.w - 1.001, Math.max(0, x / 2 - 0.25)), fy = Math.min(q.h - 1.001, Math.max(0, y / 2 - 0.25));
        const ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, j = iy * q.w + ix;
        const up = (q.v[j] * (1 - ax) + q.v[j + 1] * ax) * (1 - ay) + (q.v[j + q.w] * (1 - ax) + q.v[j + q.w + 1] * ax) * ay;
        p.v[k] = p.v[k] * p.m[k] + up * (1 - p.m[k]); p.m[k] = 1;
      }
    }
    const out = levels[0].v;
    // distance (px) from the territory, chamfer
    const dist = new Float32Array(GW * GH);
    for (let i = 0; i < dist.length; i++) dist[i] = inside[i] ? 0 : 1e9;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; let d = dist[i];
      if (x) d = Math.min(d, dist[i - 1] + 1); if (y) d = Math.min(d, dist[i - GW] + 1);
      if (x && y) d = Math.min(d, dist[i - GW - 1] + 1.414); if (y && x < GW - 1) d = Math.min(d, dist[i - GW + 1] + 1.414); dist[i] = d; }
    for (let y = GH - 1; y >= 0; y--) for (let x = GW - 1; x >= 0; x--) { const i = y * GW + x; let d = dist[i];
      if (x < GW - 1) d = Math.min(d, dist[i + 1] + 1); if (y < GH - 1) d = Math.min(d, dist[i + GW] + 1);
      if (x < GW - 1 && y < GH - 1) d = Math.min(d, dist[i + GW + 1] + 1.414); if (y < GH - 1 && x) d = Math.min(d, dist[i + GW - 1] + 1.414); dist[i] = d; }
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const i = y * GW + x; if (inside[i]) continue;
      const t = Math.min(1, dist[i] / 25);
      let n = 0, a = 1, f = 1 / 40;
      for (let o = 0; o < 5; o++) { n += a * (1 - Math.abs(vnoise(x * f + 17, y * f - 9) * 2 - 1)); a *= 0.5; f *= 2.1; }
      const ridge = (n / 1.94 - 0.45) * 900;
      out[i] = Math.max(900, out[i] * (1 - t * 0.15) + ridge * t);
    }
    this.dist = dist;
    return out;
  }

  blurred(a, r) {
    const t = new Float32Array(a.length), o = new Float32Array(a.length), n = 2 * r + 1;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      let s = 0; for (let k = -r; k <= r; k++) s += a[y * GW + Math.min(GW - 1, Math.max(0, x + k))]; t[y * GW + x] = s / n; }
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      let s = 0; for (let k = -r; k <= r; k++) s += t[Math.min(GH - 1, Math.max(0, y + k)) * GW + x]; o[y * GW + x] = s / n; }
    return o;
  }

  // bilinear height at grid coords (z11 px)
  height(x, y, arr = this.h) {
    if (x < 0) x = 0; else if (x > GW - 1.001) x = GW - 1.001;
    if (y < 0) y = 0; else if (y > GH - 1.001) y = GH - 1.001;
    const ix = x | 0, iy = y | 0, ax = x - ix, ay = y - iy, i = iy * GW + ix;
    return (arr[i] * (1 - ax) + arr[i + 1] * ax) * (1 - ay) + (arr[i + GW] * (1 - ax) + arr[i + GW + 1] * ax) * ay;
  }
  // land cover class at grid coords (cover is 2× the DEM grid)
  coverAt(x, y) {
    const cx = (x * 2) | 0, cy = (y * 2) | 0;
    if (cx < 0 || cy < 0 || cx >= this.CW || cy >= this.CH) return 0;
    return this.cover[cy * this.CW + cx];
  }
  isInside(x, y) {
    const ix = Math.round(x), iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= GW || iy >= GH) return false;
    return this.inside[iy * GW + ix] === 1;
  }
}
