// Herba al vent — the land: elevation mosaic, land cover, villages.
export const DW = 1280, DH = 1024, TX0 = 1032, TY0 = 755;
export const M = (40075016.686 / (256 * 2048)) * Math.cos((42.45 * Math.PI) / 180); // metres per DEM px
export const VE = 2.0;            // vertical exaggeration on screen
export const HMIN = 600, HRANGE = 2600;

export const lngToX = (lng) => (((lng + 180) / 360) * 2048 * 256 - TX0 * 256 - DW / 2) * M;
export const latToZ = (lat) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2048 * 256 - TY0 * 256 - DH / 2) * M;
};

export const W = { H: null, valid: null, edge: null, lake: null, cover: null, cw: 0, ch: 0, cx0: 0, cy0: 0, places: [] };

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// elevation in true metres, cubic B-spline (the same surface the shaders draw)
export function elevAt(x, z) {
  const H = W.H;
  const fx = x / M + DW / 2 - 0.5, fy = z / M + DH / 2 - 0.5;
  let ix = Math.floor(fx), iy = Math.floor(fy);
  const tx = fx - ix, ty = fy - iy;
  if (ix < 1) ix = 1; else if (ix > DW - 3) ix = DW - 3;
  if (iy < 1) iy = 1; else if (iy > DH - 3) iy = DH - 3;
  const tx2 = tx * tx, tx3 = tx2 * tx, ty2 = ty * ty, ty3 = ty2 * ty;
  const a0 = (1 - 3 * tx + 3 * tx2 - tx3) / 6, a1 = (4 - 6 * tx2 + 3 * tx3) / 6, a3 = tx3 / 6, a2 = 1 - a0 - a1 - a3;
  const b0 = (1 - 3 * ty + 3 * ty2 - ty3) / 6, b1 = (4 - 6 * ty2 + 3 * ty3) / 6, b3 = ty3 / 6, b2 = 1 - b0 - b1 - b3;
  let i = (iy - 1) * DW + ix - 1;
  let s = b0 * (a0 * H[i] + a1 * H[i + 1] + a2 * H[i + 2] + a3 * H[i + 3]); i += DW;
  s += b1 * (a0 * H[i] + a1 * H[i + 1] + a2 * H[i + 2] + a3 * H[i + 3]); i += DW;
  s += b2 * (a0 * H[i] + a1 * H[i + 1] + a2 * H[i + 2] + a3 * H[i + 3]); i += DW;
  s += b3 * (a0 * H[i] + a1 * H[i + 1] + a2 * H[i + 2] + a3 * H[i + 3]);
  return s;
}
// cheap bilinear, for culling
export function elevFast(x, z) {
  const H = W.H;
  let fx = x / M + DW / 2 - 0.5, fy = z / M + DH / 2 - 0.5;
  if (fx < 0) fx = 0; else if (fx > DW - 1.001) fx = DW - 1.001;
  if (fy < 0) fy = 0; else if (fy > DH - 1.001) fy = DH - 1.001;
  const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, i = iy * DW + ix;
  return (H[i] * (1 - tx) + H[i + 1] * tx) * (1 - ty) + (H[i + DW] * (1 - tx) + H[i + DW + 1] * tx) * ty;
}
// distance (in DEM px) from the edge of the territory; 0 outside
export function edgeAt(x, z) {
  const ix = Math.round(x / M + DW / 2 - 0.5), iy = Math.round(z / M + DH / 2 - 0.5);
  if (ix < 0 || iy < 0 || ix >= DW || iy >= DH) return 0;
  return W.edge[iy * DW + ix];
}
// land cover channel (0 forest, 1 tone, 2 bare, 3 village) as 0..1
export function coverAt(x, z, ch) {
  const px = (x / M + DW / 2) * 2 - W.cx0, py = (z / M + DH / 2) * 2 - W.cy0;
  const ix = Math.max(0, Math.min(W.cw - 1, px | 0)), iy = Math.max(0, Math.min(W.ch - 1, py | 0));
  return W.cover[(iy * W.cw + ix) * 4 + ch] / 255;
}

function chamfer(dist, src) {
  const D = 1.4142;
  const relax = (i, j, c) => { if (dist[j] + c < dist[i]) { dist[i] = dist[j] + c; if (src) src[i] = src[j]; } };
  for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
    const i = y * DW + x;
    if (x > 0) relax(i, i - 1, 1);
    if (y > 0) { relax(i, i - DW, 1); if (x > 0) relax(i, i - DW - 1, D); if (x < DW - 1) relax(i, i - DW + 1, D); }
  }
  for (let y = DH - 1; y >= 0; y--) for (let x = DW - 1; x >= 0; x--) {
    const i = y * DW + x;
    if (x < DW - 1) relax(i, i + 1, 1);
    if (y < DH - 1) { relax(i, i + DW, 1); if (x < DW - 1) relax(i, i + DW + 1, D); if (x > 0) relax(i, i + DW - 1, D); }
  }
}

const canvas2d = (w, h) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })];
};
const bitmap = async (url) => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ' ' + r.status);
  return createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
};

export async function loadWorld() {
  // ── elevation
  const [, ctx] = canvas2d(DW, DH);
  const jobs = [];
  for (let x = 0; x < 5; x++) for (let y = 0; y < 4; y++) {
    jobs.push(bitmap(`/tiles/v2/dem/11/${TX0 + x}/${TY0 + y}.webp`).then((b) => { ctx.drawImage(b, x * 256, y * 256); b.close(); }));
  }
  const coverJob = Promise.all([fetch('./cover.json').then((r) => r.json()), bitmap('./cover.webp')]);
  const placesJob = fetch('/data/places.geojson').then((r) => r.json());
  await Promise.all(jobs);
  const d = ctx.getImageData(0, 0, DW, DH).data;
  const n = DW * DH;
  const H = new Float32Array(n), valid = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const h = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
    if (h > 100 && d[i * 4 + 3] > 0) { H[i] = h; valid[i] = 1; }
  }
  // distance to the nearest valid pixel (outside) and to the nearest invalid one (inside)
  const dOut = new Float32Array(n), src = new Int32Array(n), edge = new Float32Array(n);
  for (let i = 0; i < n; i++) edge[i] = valid[i] ? 1e9 : 0;
  chamfer(edge, null);
  // the outermost pixels of the mosaic are blended towards zero: trim them, or the valley ends in a cliff
  for (let i = 0; i < n; i++) { if (edge[i] < 3) valid[i] = 0; edge[i] = Math.max(0, edge[i] - 3); }
  for (let i = 0; i < n; i++) { dOut[i] = valid[i] ? 0 : 1e9; src[i] = i; }
  chamfer(dOut, src);
  // beyond the valley: let the ground roll away into low blue hills instead of a cliff
  const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vnoise = (x, y) => {
    const ix = Math.floor(x), iy = Math.floor(y), tx = x - ix, ty = y - iy, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    return (hash(ix, iy) * (1 - sx) + hash(ix + 1, iy) * sx) * (1 - sy) + (hash(ix, iy + 1) * (1 - sx) + hash(ix + 1, iy + 1) * sx) * sy;
  };
  for (let i = 0; i < n; i++) if (!valid[i]) {
    const x = i % DW, y = (i / DW) | 0, t = smooth(1, 80, dOut[i]);
    const roll = 1250 + 700 * (vnoise(x / 60, y / 60) * 0.65 + vnoise(x / 23, y / 23) * 0.35);
    H[i] = H[src[i]] * (1 - t) + roll * t;
  }
  const tmp = new Float32Array(n);
  for (let it = 0; it < 4; it++) {
    tmp.set(H);
    for (let y = 1; y < DH - 1; y++) for (let x = 1; x < DW - 1; x++) {
      const i = y * DW + x;
      if (valid[i]) continue;
      H[i] = (tmp[i - 1] + tmp[i + 1] + tmp[i - DW] + tmp[i + DW] + tmp[i] * 2) / 6;
    }
  }
  // lakes: the DEM is dead flat there
  const flat = new Uint8Array(n), lake = new Uint8Array(n);
  for (let y = 1; y < DH - 1; y++) for (let x = 1; x < DW - 1; x++) {
    const i = y * DW + x, h = H[i];
    if (!valid[i] || h < 1500) continue;
    let ok = 1;
    for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1; dx++) if (Math.abs(H[i + dy * DW + dx] - h) > 0.3) { ok = 0; break; }
    flat[i] = ok;
  }
  for (let y = 2; y < DH - 2; y++) for (let x = 2; x < DW - 2; x++) {
    const i = y * DW + x;
    let c = 0;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) c += flat[i + dy * DW + dx];
    if (c >= 9) lake[i] = 1;
  }
  W.H = H; W.valid = valid; W.edge = edge; W.lake = lake;

  // normals of the smoothed, exaggerated surface + masks
  const S = new Float32Array(n);
  for (let y = 1; y < DH - 1; y++) for (let x = 1; x < DW - 1; x++) {
    const i = y * DW + x;
    S[i] = (H[i - DW - 1] + H[i - DW + 1] + H[i + DW - 1] + H[i + DW + 1] + 4 * (H[i - 1] + H[i + 1] + H[i - DW] + H[i + DW]) + 16 * H[i]) / 36;
  }
  const norm = new Uint8Array(n * 4);
  for (let y = 0; y < DH; y++) for (let x = 0; x < DW; x++) {
    const i = y * DW + x, xx = Math.min(DW - 3, Math.max(2, x)), yy = Math.min(DH - 3, Math.max(2, y)), j = yy * DW + xx;
    const nx = (-(S[j + 1] - S[j - 1]) / (2 * M)) * VE, nz = (-(S[j + DW] - S[j - DW]) / (2 * M)) * VE;
    const l = 1 / Math.hypot(nx, 1, nz);
    norm[i * 4] = Math.round((nx * l * 0.5 + 0.5) * 255);
    norm[i * 4 + 1] = Math.round((nz * l * 0.5 + 0.5) * 255);
    norm[i * 4 + 2] = valid[i] ? 255 : 0;
    norm[i * 4 + 3] = lake[i] ? 255 : 0;
  }
  const hnorm = new Float32Array(n);
  for (let i = 0; i < n; i++) hnorm[i] = (H[i] - HMIN) / HRANGE;

  // ── land cover (three grey panels side by side → rgb), alpha is filled with the villages below
  const [cj, cb] = await coverJob;
  const cw = cj.w, ch = cj.h;
  const [, c2] = canvas2d(cw, ch);
  const cover = new Uint8Array(cw * ch * 4);
  for (let k = 0; k < 3; k++) {
    c2.drawImage(cb, k * cw, 0, cw, ch, 0, 0, cw, ch);
    const p = c2.getImageData(0, 0, cw, ch).data;
    for (let i = 0; i < cw * ch; i++) cover[i * 4 + k] = p[i * 4];
  }
  cb.close();
  W.cover = cover; W.cw = cw; W.ch = ch; W.cx0 = cj.x0; W.cy0 = cj.y0;

  // ── places
  const gj = await placesJob;
  W.places = gj.features.map((f, idx) => {
    const p = f.properties, [lng, lat] = f.geometry.coordinates;
    const x = lngToX(lng), z = latToZ(lat);
    return { idx, name: p.name, x, z, prio: p.priority || 1, kind: p.kind, alt: Math.round(p.altitude ?? elevAt(x, z)), g: elevAt(x, z) * VE, r: 0 };
  }).filter((p) => edgeAt(p.x, p.z) > 0);
  return { norm, hnorm };
}

// stamp the villages into the cover alpha so grass and trees keep out of the streets
export function stampVillages() {
  const { cover, cw, ch } = W;
  const s = M / 2; // metres per cover px
  for (const p of W.places) {
    const cx = (p.x / M + DW / 2) * 2 - W.cx0, cy = (p.z / M + DH / 2) * 2 - W.cy0;
    const r0 = (p.r * 0.9) / s, r1 = (p.r * 1.4 + 25) / s, R = Math.ceil(r1) + 1;
    for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(ch - 1, Math.ceil(cy + R)); y++) {
      for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(cw - 1, Math.ceil(cx + R)); x++) {
        const dd = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
        const v = Math.round(255 * (1 - smooth(r0, r1, dd)));
        const i = (y * cw + x) * 4 + 3;
        if (v > cover[i]) cover[i] = v;
      }
    }
  }
}
