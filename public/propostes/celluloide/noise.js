// Procedural textures for the brush: nothing here is loaded, everything is made.

export function rng(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Tileable value noise, four independent channels. Each channel is one main
// octave plus a little of the next, so the shader can stack its own octaves.
export function makeNoise(size = 256) {
  const out = new Uint8Array(size * size * 4);
  const chans = [[16, 11], [16, 23], [16, 37], [32, 51]];
  const layer = (period, seed) => {
    const r = rng(seed * 7919), lat = new Float32Array(period * period);
    for (let i = 0; i < lat.length; i++) lat[i] = r();
    const cell = size / period;
    return (x, y) => {
      const fx = x / cell, fy = y / cell, ix = Math.floor(fx), iy = Math.floor(fy);
      let tx = fx - ix, ty = fy - iy;
      tx = tx * tx * tx * (tx * (tx * 6 - 15) + 10); ty = ty * ty * ty * (ty * (ty * 6 - 15) + 10);
      const x0 = ix % period, x1 = (ix + 1) % period, y0 = (iy % period) * period, y1 = ((iy + 1) % period) * period;
      const a = lat[y0 + x0], b = lat[y0 + x1], c = lat[y1 + x0], d = lat[y1 + x1];
      return a + (b - a) * tx + (c - a + (a - b - c + d) * tx) * ty;
    };
  };
  chans.forEach(([period, seed], ch) => {
    const n1 = layer(period, seed), n2 = layer(period * 2, seed + 101);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const v = 0.5 + (n1(x, y) * 0.72 + n2(x, y) * 0.28 - 0.5) * 1.7;
      out[(y * size + x) * 4 + ch] = Math.max(0, Math.min(255, Math.round(v * 255)));
    }
  });
  return out;
}

// Tileable cellular texture ("dabs"): for every texel, where the nearest dab
// centre is. RG = offset from that centre (cell units, ±1 → 0..1), B = distance
// to it, A = a random number owned by the dab. Tree crowns, flowers, roofs and
// the billows of the cloud sea are all read from this one texture.
export function makeDabs(size = 512, n = 20) {
  const out = new Uint8Array(size * size * 4), r = rng(977);
  const px = new Float32Array(n * n), py = new Float32Array(n * n), pv = new Float32Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    px[j * n + i] = i + 0.18 + 0.64 * r(); py[j * n + i] = j + 0.18 + 0.64 * r(); pv[j * n + i] = r();
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const fx = ((x + 0.5) / size) * n, fy = ((y + 0.5) / size) * n, cx = Math.floor(fx), cy = Math.floor(fy);
    let best = 9, bx = 0, by = 0, bv = 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      const ii = cx + di, jj = cy + dj, k = ((jj + n) % n) * n + ((ii + n) % n);
      const ox = fx - (px[k] + ii - ((ii + n) % n)), oy = fy - (py[k] + jj - ((jj + n) % n)), d = ox * ox + oy * oy;
      if (d < best) { best = d; bx = ox; by = oy; bv = pv[k]; }
    }
    const o = (y * size + x) * 4;
    out[o] = Math.round((bx * 0.5 + 0.5) * 255); out[o + 1] = Math.round((by * 0.5 + 0.5) * 255);
    out[o + 2] = Math.round(Math.min(1, Math.sqrt(best)) * 255); out[o + 3] = Math.round(bv * 255);
  }
  return out;
}
