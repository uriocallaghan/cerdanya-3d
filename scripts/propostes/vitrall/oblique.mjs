// Stage B: oblique (orthographic, from the south, looking north) projection of the
// terrain into the window "cartoon" frame. North stays up, so the map stays a map, while
// exaggerated relief makes the Carlit, Puigmal and Cadí stand up against the sky.
import { W, H, lngToPx, latToPx } from './load.mjs';
import { C } from './terrain.mjs';

export const WW = 1024, WH = 1800; // cartoon size (window space, px)
export const BORDER = 46;          // jewelled border width
export const BAND = 112;           // inscription band height
export const ARCH_R = 0.85 * WW;   // radius of the pointed arch
export const SPRING = Math.sqrt(ARCH_R * ARCH_R - (ARCH_R - WW / 2) ** 2); // apex→springing height
export const VIEW = {
  lng0: 1.635, lng1: 2.175, latNear: 42.295,
  tilt: 1.0,    // screen-y per unit of map depth
  exag: 3.8,    // vertical exaggeration
  base: 1000,   // reference elevation (m)
};
export const LAND_BOTTOM = WH - BORDER - BAND - 6;
const mx0 = lngToPx(VIEW.lng0), mx1 = lngToPx(VIEW.lng1), my0 = latToPx(VIEW.latNear);
const innerL = BORDER, innerR = WW - BORDER;
export const SCALE = (innerR - innerL) / (mx1 - mx0);
const MPP = 56; // metres per map px

// window-space position of a map point (mx,my) at elevation e
export function project(mx, my, e) {
  return [innerL + (mx - mx0) * SCALE, LAND_BOTTOM - (my0 - my) * SCALE * VIEW.tilt - ((e - VIEW.base) / MPP) * SCALE * VIEW.exag];
}
export function projectLngLat(lng, lat, e) { return project(lngToPx(lng), latToPx(lat), e); }

function bilin(a, x, y) {
  x = Math.max(0, Math.min(W - 1.001, x)); y = Math.max(0, Math.min(H - 1.001, y));
  const xi = x | 0, yi = y | 0, tx = x - xi, ty = y - yi, i = yi * W + xi;
  return (a[i] * (1 - tx) + a[i + 1] * tx) * (1 - ty) + (a[i + W] * (1 - tx) + a[i + W + 1] * tx) * ty;
}

// returns per-cartoon-pixel buffers: cls (255 = sky), mx, my, elev, shade, nx,ny
export function renderOblique(t) {
  const N = WW * WH;
  const cls = new Uint8Array(N).fill(255), mxB = new Float32Array(N), myB = new Float32Array(N);
  const eB = new Float32Array(N), shade = new Float32Array(N), inside = new Uint8Array(N);
  const skyline = new Float32Array(WW).fill(WH);
  // light from the east-south-east, fairly high (pictorial)
  const L = [0.62, 0.38, 0.69]; const ln = Math.hypot(...L); L[0] /= ln; L[1] /= ln; L[2] /= ln;
  const step = 0.2;
  for (let X = 0; X < WW; X++) {
    const mx = mx0 + (X + 0.5 - innerL) / SCALE;
    let yTop = LAND_BOTTOM + 40; // fill below land bottom too (covered by band)
    let entered = false, prevDrawn = true;
    for (let my = my0 + 160; my > 0; my -= step) {
      const ci0 = Math.round(Math.max(0, Math.min(W - 1, mx))) + Math.round(Math.max(0, Math.min(H - 1, my))) * W;
      if (t.inside[ci0]) entered = true;
      else if ((entered && t.dist[ci0] > 3) || (!entered && t.distS[ci0] > 140 && t.dist[ci0] > 22)) { prevDrawn = false; continue; }
      const e = bilin(t.elev, mx, my);
      const Y = LAND_BOTTOM - (my0 - my) * SCALE * VIEW.tilt - ((e - VIEW.base) / MPP) * SCALE * VIEW.exag;
      if (Y < yTop) {
        // normal of exaggerated surface
        const ex = (bilin(t.elev, mx + 1, my) - bilin(t.elev, mx - 1, my)) / (2 * MPP) * VIEW.exag * 0.55;
        const ey = (bilin(t.elev, mx, my + 1) - bilin(t.elev, mx, my - 1)) / (2 * MPP) * VIEW.exag * 0.55;
        // surface normal (x east, y north, z up); map y grows south
        let nx = -ex, ny = ey, nz = 1; const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
        const lam = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        const ci = Math.round(Math.max(0, Math.min(W - 1, mx))) + Math.round(Math.max(0, Math.min(H - 1, my))) * W;
        const y0 = Math.max(0, Math.ceil(Y)), y1 = Math.min(WH, Math.ceil(prevDrawn ? yTop : Math.min(yTop, Y + 2)));
        prevDrawn = true;
        for (let y = y0; y < y1; y++) {
          const o = y * WW + X;
          cls[o] = t.cls[ci]; mxB[o] = mx; myB[o] = my; eB[o] = e; shade[o] = lam; inside[o] = t.inside[ci];
        }
        yTop = Y;
      }
    }
    skyline[X] = yTop;
  }
  return { cls, mx: mxB, my: myB, elev: eB, shade, inside, skyline };
}
