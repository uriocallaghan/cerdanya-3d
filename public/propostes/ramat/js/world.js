// World data: the real z11 DEM (shared tiles) + the offline land/lines maps.
// World unit = one z11 DEM pixel (~56 m). x → east, y → south, z → up (units).
export const W = 1280, H = 1024, X0 = 1032, Y0 = 755;
export const EXAG = 1.45;            // vertical exaggeration of the painted relief
export const M_PER_U = 56;
export const zOf = (m) => ((m - 1000) / M_PER_U) * EXAG;

async function bitmapData(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url);
  const bmp = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0);
  return x.getImageData(0, 0, bmp.width, bmp.height).data;
}

function pushPull(val, mask) {
  const levels = [{ v: val, m: mask, w: W, h: H }];
  while (levels[levels.length - 1].w > 4) {
    const p = levels[levels.length - 1], w = p.w >> 1, h = p.h >> 1, v = new Float32Array(w * h), m = new Float32Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let sv = 0, sm = 0;
      for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) { const j = (2 * y + dy) * p.w + 2 * x + dx; sv += p.v[j] * p.m[j]; sm += p.m[j]; }
      v[y * w + x] = sm ? sv / sm : 0; m[y * w + x] = Math.min(1, sm);
    }
    levels.push({ v, m, w, h });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const p = levels[l], c = levels[l + 1];
    for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
      const j = y * p.w + x; if (p.m[j] >= 1) continue;
      const fx = Math.min(c.w - 1.001, Math.max(0, x / 2 - 0.25)), fy = Math.min(c.h - 1.001, Math.max(0, y / 2 - 0.25)), x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, k = y0 * c.w + x0;
      const cv = (c.v[k] * (1 - ax) + c.v[Math.min(k + 1, c.v.length - 1)] * ax) * (1 - ay) + (c.v[Math.min(k + c.w, c.v.length - 1)] * (1 - ax) + c.v[Math.min(k + c.w + 1, c.v.length - 1)] * ax) * ay;
      p.v[j] = p.v[j] * p.m[j] + cv * (1 - p.m[j]); p.m[j] = 1;
    }
  }
  return levels[0].v;
}

export async function loadWorld(base, onProgress) {
  const jobs = [];
  const hm = new Float32Array(W * H);
  let done = 0; const total = 20 + 3;
  const tick = () => onProgress && onProgress(++done / total);
  for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 5; tx++) {
    jobs.push(bitmapData(`/tiles/v2/dem/11/${X0 + tx}/${Y0 + ty}.webp`).then((d) => {
      for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
        const i = (y * 256 + x) * 4;
        hm[(ty * 256 + y) * W + tx * 256 + x] = d[i] * 256 + d[i + 1] + d[i + 2] / 256 - 32768;
      }
      tick();
    }).catch(() => tick()));
  }
  const landP = bitmapData(base + 'data/land.webp').then((d) => { tick(); return d; });
  const linesP = bitmapData(base + 'data/lines.webp').then((d) => { tick(); return d; });
  const maskP = bitmapData(base + 'data/mask.webp');
  const metaP = fetch(base + 'data/meta.json').then((r) => r.json()).then((d) => { tick(); return d; });
  await Promise.all(jobs);
  const land = await landP, lines = await linesP, meta = await metaP, mk = await maskP;
  for (let i = 0; i < W * H; i++) { land[i * 4 + 3] = mk[i * 4]; lines[i * 4 + 3] = mk[i * 4 + 1]; }
  // inside mask from land.A; heights outside filled for a soft continuation into the haze
  const mask = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) mask[i] = land[i * 4 + 3] > 127 && hm[i] > 100 ? 1 : 0;
  const h = pushPull(hm, mask);
  // gentle 3×3 smoothing of the DEM (removes the stair-steps when painted big)
  const hs = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
      const wgt = dx || dy ? (dx && dy ? 1 : 2) : 4; s += h[yy * W + xx] * wgt; n += wgt;
    }
    hs[y * W + x] = s / n;
  }
  // normals (exaggerated) + slope, packed for the GPU
  const shade = new Uint8Array(W * H * 4), slope = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const l = hs[y * W + Math.max(0, x - 1)], r = hs[y * W + Math.min(W - 1, x + 1)];
    const u = hs[Math.max(0, y - 1) * W + x], d = hs[Math.min(H - 1, y + 1) * W + x];
    const gx = (r - l) / (2 * M_PER_U), gy = (d - u) / (2 * M_PER_U);
    slope[i] = Math.hypot(gx, gy);
    const ex = 1.8; let nx = -gx * ex, ny = -gy * ex, nz = 1; const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl;
    shade[i * 4] = Math.round((nx * 0.5 + 0.5) * 255);
    shade[i * 4 + 1] = Math.round((ny * 0.5 + 0.5) * 255);
    shade[i * 4 + 2] = Math.max(0, Math.min(255, Math.round((hs[i] - 900) / 2100 * 255)));
    shade[i * 4 + 3] = land[i * 4 + 3];
  }
  const heightAt = (x, y) => { // bilinear, metres
    x = Math.max(0, Math.min(W - 1.001, x - 0.5)); y = Math.max(0, Math.min(H - 1.001, y - 0.5));
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * W + x0;
    return (hs[i] * (1 - fx) + hs[i + 1] * fx) * (1 - fy) + (hs[i + W] * (1 - fx) + hs[i + W + 1] * fx) * fy;
  };
  return { h: hs, slope, shade, land, lines, meta, heightAt, zAt: (x, y) => zOf(heightAt(x, y)) };
}
