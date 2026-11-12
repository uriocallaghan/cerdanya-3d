// Land-cover classes from the z11 orthophoto, as information only.
// 0 meadow/pasture · 1 dry/crop (gold) · 2 forest · 3 rock/bare · 4 built · 5 water · 6 snow · 7 outside
export function classify(ortho, dem, W, H) {
  const cls = new Uint8Array(W * H);
  const d = ortho.data;
  // water must also lie flat: shaded north faces look just as blue from above
  const flat = (x, y) => {
    if (x < 2 || y < 2 || x > W - 3 || y > H - 3) return false;
    const e = dem[y * W + x];
    for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) if (Math.abs(dem[(y + dy) * W + x + dx] - e) > 2.5) return false;
    return true;
  };
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      // 3×3 mean colour
      let r = 0, g = 0, b = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const j = (yy * W + xx) * 4;
          if (d[j + 3] < 128) continue;
          r += d[j]; g += d[j + 1]; b += d[j + 2]; n++;
        }
      const i = y * W + x;
      if (!n) { cls[i] = 7; continue; }
      r /= n; g /= n; b /= n;
      const lum = 0.3 * r + 0.59 * g + 0.11 * b, mx = Math.max(r, g, b), mn = Math.min(r, g, b), sat = mx ? (mx - mn) / mx : 0;
      const e = dem[i];
      let c;
      if (lum > 205 && sat < 0.12) c = 6;
      else if (b > r + 6 && b >= g - 4 && lum < 110 && flat(x, y)) c = 5;
      else if (lum < 78 && g >= r - 4) c = 2;
      else if (sat < 0.16 && lum > 105) c = e > 1900 ? 3 : 4;
      else if (r > g + 2 && lum > 95) c = e > 2150 ? 3 : 1;
      else if (lum < 95 && g >= r - 6) c = 2;
      else c = e > 2500 ? 3 : 0;
      cls[i] = c;
    }
  return cls;
}
export const COVER_RGB = [[150, 200, 90], [225, 200, 110], [40, 100, 70], [170, 165, 185], [230, 120, 100], [60, 120, 220], [255, 255, 255], [0, 0, 0]];
