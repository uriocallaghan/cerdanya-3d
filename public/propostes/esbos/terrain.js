// Esbós — reads the valley: elevation and outline from the shared z11 tiles, then prepares what the
// renderer wants: a mesh (the island with a short earth edge) and a "relief" texture.

export const CROP = { x: 196, y: 52, w: 960, h: 816 }; // window into the 1280×1024 z11 mosaic (tiles 1032..1036 × 755..758)
export const KM_PER_PX = (76.437 * Math.cos((42.45 * Math.PI) / 180)) / 1000; // ground km per DEM pixel
export const EXAG = 1.8;
export const BASE_M = 1000; // elevation drawn at y = 0
export const SD_RANGE = 40; // the relief texture's alpha spans ±20 px of distance to the outline
const WALL_PX = 3.0, WALL_DROP = 0.8; // the earth edge: how far out (px) and how far down (km)

const TX0 = 1032, TY0 = 755;

export const lngToPx = (lng) => ((lng + 180) / 360) * 2048 * 256 - TX0 * 256 - CROP.x;
export const latToPx = (lat) => {
  const s = Math.sin((lat * Math.PI) / 180);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2048 * 256 - TY0 * 256 - CROP.y;
};
export const pxToWorldX = (px) => (px - CROP.w / 2) * KM_PER_PX;
export const pxToWorldZ = (py) => (py - CROP.h / 2) * KM_PER_PX;
export const metresToY = (m) => ((m - BASE_M) * EXAG) / 1000;

/** Blob → something drawable, with no colour management or premultiplication where the browser lets us say so. */
export async function decode(blob) {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); } catch { /* older Safari: no options */ }
    try { return await createImageBitmap(blob); } catch { /* fall through */ }
  }
  const url = URL.createObjectURL(blob), img = new Image();
  img.src = url;
  try { await img.decode(); } finally { URL.revokeObjectURL(url); }
  return img;
}

async function mosaic(kind) {
  const cv = document.createElement('canvas');
  cv.width = CROP.w; cv.height = CROP.h;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingEnabled = false;
  const jobs = [];
  for (let tx = 0; tx < 5; tx++) for (let ty = 0; ty < 4; ty++) {
    const dx = tx * 256 - CROP.x, dy = ty * 256 - CROP.y;
    if (dx >= CROP.w || dy >= CROP.h || dx + 256 <= 0 || dy + 256 <= 0) continue;
    jobs.push(
      fetch(`/tiles/v2/${kind}/11/${TX0 + tx}/${TY0 + ty}.webp`)
        .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(`tile ${kind} ${tx},${ty}`))))
        .then(decode)
        .then((bmp) => { ctx.drawImage(bmp, dx, dy); bmp.close?.(); }),
    );
  }
  await Promise.all(jobs);
  return ctx.getImageData(0, 0, CROP.w, CROP.h).data;
}

function boxBlur(src, w, h, r, passes) {
  let a = Float32Array.from(src), b = new Float32Array(src.length);
  const k = 1 / (2 * r + 1);
  for (let p = 0; p < passes; p++) {
    for (let y = 0; y < h; y++) {
      const row = y * w; let acc = 0;
      for (let x = -r; x <= r; x++) acc += a[row + Math.min(w - 1, Math.max(0, x))];
      for (let x = 0; x < w; x++) { b[row + x] = acc * k; acc += a[row + Math.min(w - 1, x + r + 1)] - a[row + Math.max(0, x - r)]; }
    }
    for (let x = 0; x < w; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += b[Math.min(h - 1, Math.max(0, y)) * w + x];
      for (let y = 0; y < h; y++) { a[y * w + x] = acc * k; acc += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x]; }
    }
  }
  return a;
}

/** Chamfer distance (px) to the nearest cell where `mask` is 0. */
function distanceTo(zero, w, h, limit) {
  const d = new Float32Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = zero[i] ? 0 : limit;
  const A = 1, B = 1.4142;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x; let v = d[i];
    if (!v) continue;
    if (x > 0) v = Math.min(v, d[i - 1] + A);
    if (y > 0) { v = Math.min(v, d[i - w] + A); if (x > 0) v = Math.min(v, d[i - w - 1] + B); if (x < w - 1) v = Math.min(v, d[i - w + 1] + B); }
    d[i] = v;
  }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
    const i = y * w + x; let v = d[i];
    if (!v) continue;
    if (x < w - 1) v = Math.min(v, d[i + 1] + A);
    if (y < h - 1) { v = Math.min(v, d[i + w] + A); if (x < w - 1) v = Math.min(v, d[i + w + 1] + B); if (x > 0) v = Math.min(v, d[i + w - 1] + B); }
    d[i] = v;
  }
  return d;
}

export async function loadTerrain() {
  const { w: W, h: H } = CROP, N = W * H;
  const [dem, ins] = await Promise.all([mosaic('dem'), mosaic('inset')]);
  const elev = new Float32Array(N), inside = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const k = i * 4;
    elev[i] = dem[k] * 256 + dem[k + 1] + dem[k + 2] / 256 - 32768;
    inside[i] = ins[k] * 256 + ins[k + 1] + ins[k + 2] / 256 - 32768 > 1 ? 1 : 0;
  }
  // The outline has pin-holes where municipal polygons do not quite meet. Outside = connected to the border.
  {
    const out = new Uint8Array(N), stack = [];
    for (let x = 0; x < W; x++) stack.push(x, (H - 1) * W + x);
    for (let y = 0; y < H; y++) stack.push(y * W, y * W + W - 1);
    while (stack.length) {
      const i = stack.pop();
      if (out[i] || inside[i]) continue;
      out[i] = 1;
      const x = i % W;
      if (x > 0) stack.push(i - 1);
      if (x < W - 1) stack.push(i + 1);
      if (i >= W) stack.push(i - W);
      if (i < N - W) stack.push(i + W);
    }
    for (let i = 0; i < N; i++) inside[i] = out[i] ? 0 : 1;
  }
  // Carry the edge elevations outwards so the earth edge has something to hang from.
  {
    const valid = new Uint8Array(N);
    for (let i = 0; i < N; i++) valid[i] = elev[i] > 200 ? 1 : 0;
    for (let pass = 0; pass < 16; pass++) {
      const frontier = [];
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x;
        if (!valid[i] && (valid[i - 1] || valid[i + 1] || valid[i - W] || valid[i + W])) frontier.push(i);
      }
      if (!frontier.length) break;
      const vals = frontier.map((i) => {
        let s = 0, n = 0;
        for (const j of [i - 1, i + 1, i - W, i + W, i - W - 1, i - W + 1, i + W - 1, i + W + 1]) if (valid[j]) { s += elev[j]; n++; }
        return s / n;
      });
      frontier.forEach((i, k) => { elev[i] = vals[k]; valid[i] = 1; });
    }
    for (let i = 0; i < N; i++) if (!valid[i]) elev[i] = 1000;
  }
  const outside = new Uint8Array(N);
  for (let i = 0; i < N; i++) outside[i] = inside[i] ? 0 : 1;
  const dIn = distanceTo(outside, W, H, SD_RANGE), dOut = distanceTo(inside, W, H, SD_RANGE);
  const sd = new Float32Array(N); // > 0 inside, px
  for (let i = 0; i < N; i++) sd[i] = inside[i] ? dIn[i] - 0.5 : 0.5 - dOut[i];

  const soft = boxBlur(elev, W, H, 1, 1), broad = boxBlur(elev, W, H, 5, 2);

  // ---- relief texture: RG = surface normal (x,z), B = how much the ground stands above its surroundings, A = distance to the outline
  const relief = new Uint8Array(N * 4);
  const kx = EXAG / (2 * KM_PER_PX * 1000);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const xl = x > 0 ? i - 1 : i, xr = x < W - 1 ? i + 1 : i, yu = y > 0 ? i - W : i, yd = y < H - 1 ? i + W : i;
    const gx = (soft[xr] - soft[xl]) * kx, gz = (soft[yd] - soft[yu]) * kx;
    const inv = 1 / Math.hypot(gx, 1, gz);
    relief[i * 4] = Math.round((-gx * inv * 0.5 + 0.5) * 255);
    relief[i * 4 + 1] = Math.round((-gz * inv * 0.5 + 0.5) * 255);
    relief[i * 4 + 2] = Math.max(0, Math.min(255, Math.round((0.5 + (elev[i] - broad[i]) / 320) * 255)));
    relief[i * 4 + 3] = Math.max(0, Math.min(255, Math.round((sd[i] / SD_RANGE + 0.5) * 255)));
  }

  const sample = (field, px, py) => {
    const x = Math.max(0, Math.min(W - 1.001, px)), y = Math.max(0, Math.min(H - 1.001, py));
    const x0 = x | 0, y0 = y | 0, tx = x - x0, ty = y - y0, i = y0 * W + x0;
    return (field[i] * (1 - tx) + field[i + 1] * tx) * (1 - ty) + (field[i + W] * (1 - tx) + field[i + W + 1] * tx) * ty;
  };

  // ---- mesh
  const GX = 420, GY = 357;
  const pos = new Float32Array((GX + 1) * (GY + 1) * 4);
  const vsd = new Float32Array((GX + 1) * (GY + 1));
  for (let gy = 0; gy <= GY; gy++) for (let gx = 0; gx <= GX; gx++) {
    const px = (gx / GX) * (W - 1), py = (gy / GY) * (H - 1), k = gy * (GX + 1) + gx;
    const m = sample(soft, px, py), s = sample(sd, px, py);
    const t = Math.max(0, Math.min(1, -s / WALL_PX)), drop = t * t * (3 - 2 * t) * WALL_DROP;
    pos[k * 4] = pxToWorldX(px + 0.5);
    pos[k * 4 + 1] = metresToY(m) - drop;
    pos[k * 4 + 2] = pxToWorldZ(py + 0.5);
    pos[k * 4 + 3] = m;
    vsd[k] = s;
  }
  const idx = [];
  for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) {
    const a = gy * (GX + 1) + gx, b = a + 1, c = a + GX + 1, d = c + 1;
    if (Math.max(vsd[a], vsd[b], vsd[c], vsd[d]) < -WALL_PX - 2.5) continue;
    idx.push(a, c, b, b, c, d);
  }

  return {
    W, H, relief,
    mesh: { positions: pos, indices: new Uint32Array(idx) },
    sizeKm: [W * KM_PER_PX, H * KM_PER_PX],
    /** Elevation in metres at a world position (km). */
    metresAt(x, z) { return sample(elev, x / KM_PER_PX + W / 2 - 0.5, z / KM_PER_PX + H / 2 - 0.5); },
    /** World height (km, exaggerated) at a world position. */
    heightAt(x, z) { return metresToY(sample(soft, x / KM_PER_PX + W / 2 - 0.5, z / KM_PER_PX + H / 2 - 0.5)); },
    insideAt(x, z) { return sample(sd, x / KM_PER_PX + W / 2 - 0.5, z / KM_PER_PX + H / 2 - 0.5) > 0; },
  };
}
