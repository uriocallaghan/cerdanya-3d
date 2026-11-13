// Oblique bird's-eye projection of the DEM into "world" units (the line-art space).
// Raster at paint resolution (1 px = 2 world units): per pixel the map coords it shows.
export const VIEW = {
  FLIP: true, // look south (towards the Cadí wall) instead of north
  MX0: 240, MX1: 1115, MY0: 110, MY1: 810, K: 3.8, THETA: (18 * Math.PI) / 180, EXAG: 1.8, MPP: 56.4, E0: 900,
  PADX: 50, PADTOP: 560, PX: 2, // world units per paint pixel
};
VIEW.SIN = Math.sin(VIEW.THETA); VIEW.COS = Math.cos(VIEW.THETA);

export function toWorld(x, y, elev) {
  const hz = ((elev - VIEW.E0) * VIEW.EXAG) / VIEW.MPP;
  const u = VIEW.FLIP ? VIEW.MX1 - x : x - VIEW.MX0, v = VIEW.FLIP ? VIEW.MY1 - y : y - VIEW.MY0;
  return [u * VIEW.K + VIEW.PADX, (v * VIEW.SIN - hz * VIEW.COS) * VIEW.K + VIEW.PADTOP];
}
export const mapX = (wx) => (VIEW.FLIP ? VIEW.MX1 - (wx - VIEW.PADX) / VIEW.K : (wx - VIEW.PADX) / VIEW.K + VIEW.MX0);
// distance from the viewer (map px), larger = farther
export const depthOf = (y, H) => (VIEW.FLIP ? y : H - y);

export function bilinear(f, W, H, x, y) {
  x = Math.max(0, Math.min(W - 1.001, x)); y = Math.max(0, Math.min(H - 1.001, y));
  const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, i = yi * W + xi;
  return (f[i] * (1 - fx) + f[i + 1] * fx) * (1 - fy) + (f[i + W] * (1 - fx) + f[i + W + 1] * fx) * fy;
}

// Voxel-space column scan. Returns per paint pixel: mx,my (map coords, -1 = sky), elev.
export function projectRaster(dem, inside, PW, PH) {
  const { W, H, e } = dem;
  const mx = new Float32Array(PW * PH).fill(-1), my = new Float32Array(PW * PH).fill(-1), el = new Float32Array(PW * PH), dp = new Float32Array(PW * PH);
  const insF = new Float32Array(W * H); for (let i = 0; i < W * H; i++) insF[i] = inside[i];
  const step = 0.12;
  for (let X = 0; X < PW; X++) {
    const wx = (X + 0.5) * VIEW.PX;
    const x = mapX(wx);
    if (x < 1 || x > W - 2) continue;
    let out = false;
    let ymin = -1; // smallest screen row painted so far (rows grow downward)
    for (let k = 0, n = Math.floor((H - 3) / step); k <= n; k++) {
      const y = VIEW.FLIP ? 1 + k * step : H - 2 - k * step;
      if (bilinear(insF, W, H, x, y) < 0.5) { out = true; continue; }
      const h = bilinear(e, W, H, x, y);
      const wy = toWorld(x, y, h)[1];
      let Y = Math.floor(wy / VIEW.PX);
      if (ymin < 0 || out) ymin = Math.min(ymin < 0 ? PH : ymin, Y + 1);
      out = false;
      if (Y < ymin) {
        for (let r = Math.max(0, Y); r < ymin; r++) { const i = r * PW + X; mx[i] = x; my[i] = y; el[i] = h; dp[i] = depthOf(y, H); }
        ymin = Math.max(0, Y);
      }
    }
  }
  return { mx, my, el, dp };
}
