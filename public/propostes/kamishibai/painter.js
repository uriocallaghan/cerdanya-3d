// The card painter: a true view of the terrain from a real viewpoint (column ray casting
// of the z11 DEM, front to back, with a depth buffer), restyled as flat gouache masses:
// three tones per material, warm light / violet shade, haze by distance, crisp ridge
// silhouettes with a sunlit rim, then trees, villages, signs and props painted on top.
import { GW, GH, MPP, EXAG, lonToX, latToY, hash2, vnoise } from './terrain.js';

const R_EARTH = 6371000;
const D2R = Math.PI / 180;

// ---------- colour helpers ----------
export const hex = (s) => { const n = parseInt(s.slice(1), 16); return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mul = (a, b) => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
export const css = (c, a = 1) => `rgba(${Math.round(Math.min(1, Math.max(0, c[0])) * 255)},${Math.round(Math.min(1, Math.max(0, c[1])) * 255)},${Math.round(Math.min(1, Math.max(0, c[2])) * 255)},${a})`;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// ---------- palettes ----------
// per material: [shadow, mid, lit] in neutral daylight
const MAT = {
  meadow: ['#4f8a62', '#7dbb57', '#b8d66a'],
  meadow2: ['#46805c', '#6aaa52', '#9fcb5e'],
  forest: ['#16413f', '#1f5546', '#2f6b4f'],
  rock: ['#7d7aa0', '#b3a7a6', '#e2d3b8'],
  snow: ['#a9b6e0', '#dfe6f6', '#fffaf0'],
  field: ['#98a06c', '#cfcf6c', '#e8e088'],
  water: ['#4d79b8', '#6f9fd6', '#a9d2f0'],
};
for (const k in MAT) MAT[k] = MAT[k].map(hex);
const MATS = ['meadow', 'meadow', 'forest', 'rock', 'meadow', 'water', 'field', 'meadow2'];

// time-of-day light presets
export const LIGHTS = {
  dawn: { sunAz: 82, sunEl: 5, sky: ['#5b6fb8', '#c99ac6', '#ffc9a0'], sun: '#ffd0a0', tint: '#ffd0b0', shade: '#a07ab8', haze: '#dcb4c8', vis: 9000, shadeK: 0.32, bright: 1, rim: '#ffe2c2' },
  morning: { sunAz: 115, sunEl: 26, sky: ['#3f8fe0', '#86bff0', '#fbf1d6'], sun: '#fff3c4', tint: '#fff6dc', shade: '#6d6eb4', haze: '#a8c2ea', vis: 16000, shadeK: 0.32, bright: 1, rim: '#fff6d0' },
  noon: { sunAz: 175, sunEl: 60, sky: ['#2f7fdc', '#72b2ee', '#e6f2f6'], sun: '#fffbe6', tint: '#fffaf0', shade: '#6670b6', haze: '#a6c0ec', vis: 19000, shadeK: 0.3, bright: 1.03, rim: '#fffbe0' },
  afternoon: { sunAz: 235, sunEl: 38, sky: ['#3a88dc', '#80bdf0', '#fff0d0'], sun: '#fff0c0', tint: '#fff2d6', shade: '#6c68b0', haze: '#abc0e8', vis: 16000, shadeK: 0.33, bright: 1, rim: '#fff3c8' },
  golden: { sunAz: 282, sunEl: 7, sky: ['#5a76c4', '#e8a07c', '#ffd27c'], sun: '#ffc070', tint: '#ffc47a', shade: '#c4889e', haze: '#f2b48c', vis: 9000, shadeK: 0.5, bright: 0.98, rim: '#ffd890' },
  night: { sunAz: 200, sunEl: 35, sky: ['#0b1636', '#1d2f66', '#3d4f8a'], sun: '#a8bce8', tint: '#5d72b8', shade: '#1b2350', haze: '#2a3a70', vis: 16000, shadeK: 0.8, bright: 0.42, rim: '#8ea6e0' },
};

// ---------- the camera / view ----------
export class View {
  constructor(terrain, spec, W, H) {
    this.T = terrain; this.W = W; this.H = H; this.spec = spec;
    let heading = spec.heading;
    if (spec.target) { // stand `dist` metres from the target, on bearing `from`, looking at it
      const [tl, tb] = spec.target, tx = lonToX(tl), ty = latToY(tb), b = spec.from * D2R;
      this.cx = tx + (Math.sin(b) * spec.dist) / MPP; this.cy = ty - (Math.cos(b) * spec.dist) / MPP;
      heading = (spec.from + 180 + (spec.aim ?? 0)) % 360;
      this.ground = terrain.height(this.cx, this.cy);
      // raise the eye until the target (plus some metres) is in clear sight
      const th = terrain.height(tx, ty) + (spec.clear ?? 15);
      let eye = spec.eye ?? 10;
      for (let k = 1; k < 60; k++) {
        const t = k / 60, h = terrain.height(this.cx + (tx - this.cx) * t, this.cy + (ty - this.cy) * t);
        const need = (h + 3 - th * t) / (1 - t) - this.ground;
        if (need > eye) eye = need;
      }
      this.camH = this.ground + eye; this.eye = eye;
    } else {
      this.cx = lonToX(spec.lon); this.cy = latToY(spec.lat);
      this.ground = terrain.height(this.cx, this.cy);
      this.camH = (spec.alt ?? this.ground) + (spec.eye ?? 25);
    }
    this.heading = heading;
    this.head = heading * D2R;
    this.f = (W / 2) / Math.tan((spec.fov ?? 60) * D2R / 2);
    this.hy = H * (spec.horizon ?? 0.4);
    this.Z = new Float32Array(W * H).fill(Infinity);
    this.dirX = new Float32Array(W); this.dirY = new Float32Array(W); this.cosO = new Float32Array(W);
    for (let c = 0; c < W; c++) {
      const off = Math.atan((c + 0.5 - W / 2) / this.f), a = this.head + off;
      this.dirX[c] = Math.sin(a); this.dirY[c] = -Math.cos(a); this.cosO[c] = Math.cos(off);
    }
  }
  // world (grid px, metres) → screen
  projectXY(gx, gy, h) {
    const dx = (gx - this.cx) * MPP, dy = (gy - this.cy) * MPP;
    const fw = Math.sin(this.head), fh = -Math.cos(this.head);
    const z = dx * fw + dy * fh; // forward depth
    if (z < 1) return null;
    const side = dx * Math.cos(this.head) + dy * Math.sin(this.head);
    const x = this.W / 2 + (side / z) * this.f;
    const drop = (z * z * 0.87) / (2 * R_EARTH);
    const y = this.hy - ((h - drop - this.camH) * this.f) / z;
    return { x, y, z, s: this.f / z };
  }
  project(lon, lat, above = 0, h) {
    const gx = lonToX(lon), gy = latToY(lat);
    return this.projectXY(gx, gy, (h ?? this.T.height(gx, gy)) + above);
  }
  // grid position a forward/side offset (metres) from the camera
  offset(fwd, side) {
    const fw = Math.sin(this.head), fh = -Math.cos(this.head);
    return [this.cx + (fw * fwd + Math.cos(this.head) * side) / MPP, this.cy + (fh * fwd + Math.sin(this.head) * side) / MPP];
  }
  zAt(x, y) { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= this.W || y >= this.H) return Infinity; return this.Z[y * this.W + x]; }
  visible(p, slack = 0.08) { // is the projected ground point p unoccluded?
    if (!p || p.x < -40 || p.x > this.W + 40 || p.y < 0) return false;
    if (p.y >= this.H) return true;
    const z = this.zAt(p.x, p.y - 1.5);
    return z >= p.z * (1 - slack);
  }
}

// ---------- the main render ----------
export function renderTerrain(view, light) {
  const { T, W, H, Z, f, hy, camH, cx, cy, dirX, dirY, cosO } = view;
  const zFar = view.spec.zFar ?? 46000;
  const maxH = 3300;
  for (let c = 0; c < W; c++) {
    const dx = dirX[c] / MPP, dy = dirY[c] / MPP, co = cosO[c];
    let ybuf = H, z = 3, prevSy = H * 4, prevZ = z;
    while (z < zFar && ybuf > 0) {
      const d = z / co;
      const h = T.height(cx + dx * d, cy + dy * d) - (z * z * 0.87) / (2 * R_EARTH);
      const sy = hy - ((h - camH) * f) / z;
      if (sy < ybuf) {
        const top = sy < 0 ? 0 : Math.ceil(sy);
        const span = prevSy - sy;
        for (let r = ybuf - 1; r >= top; r--) {
          let t = span > 1e-3 ? (prevSy - r) / span : 1;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          Z[r * W + c] = prevZ + (z - prevZ) * t;
        }
        ybuf = top;
      }
      prevSy = sy; prevZ = z;
      z += z < 300 ? 1.2 + z * 0.004 : z * 0.0062;
      if (hy - ((maxH - camH) * f) / z > ybuf + 1) break;
    }
  }
}

// paint the terrain colours into an ImageData (sky pixels stay transparent)
export function paintTerrain(view, light, opts = {}) {
  const { T, W, H, Z, cx, cy, dirX, dirY, cosO, hy } = view;
  const img = new ImageData(W, H), px = img.data;
  const C = new Uint8Array(W * H);      // material index per pixel
  const Lt = new Uint8Array(W * H);     // light level 0..255
  view.C = C; view.Lt = Lt;
  const L = light;
  const se = L.sunEl * D2R, sa = L.sunAz * D2R;
  const sx = Math.sin(sa) * Math.cos(se), sy = -Math.cos(sa) * Math.cos(se), sz = Math.sin(se);
  const tint = hex(L.tint), shadeTint = hex(L.shade), haze = hex(L.haze), rim = hex(L.rim);
  const skyH = hex(L.sky[2]), skyM = hex(L.sky[1]), skyT = hex(L.sky[0]);
  const lam0 = Math.sin(se);
  const lo1 = Math.max(0.02, lam0 * 0.42), hi1 = Math.min(0.62, lam0 + 0.1);
  // the sky colour at screen row y (same gradient as paintSky), for reflections
  const skyAt = (y) => { const t = Math.max(0, Math.min(1, y / (hy + H * 0.08))); return t < 0.55 ? mix(skyT, skyM, t / 0.55) : mix(skyM, skyH, (t - 0.55) / 0.45); };
  const sunCol = hex(L.sun);
  const bright = L.bright;
  // material colours graded for this light
  const graded = {};
  for (const k in MAT) {
    const [s, m, l] = MAT[k];
    graded[k] = [mix(mul(s, [0.85, 0.85, 0.95]), shadeTint, L.shadeK).map((v) => v * bright), mul(mix(m, mul(m, tint), 0.6), [bright, bright, bright]), mul(mix(l, mul(l, tint), 0.75), [bright * 1.02, bright * 1.02, bright])];
  }
  const mist = opts.mist; // {top, thick, col, k}
  const mistCol = mist ? hex(mist.col) : null;
  const shadow = opts.shadow ? castShadows(view, sx, sy, sz) : null;
  const vis = L.vis;
  const night = !!opts.night;
  for (let c = 0; c < W; c++) {
    let farRun = 0, edgeZ = 0; // for aerial glow above near ridges
    for (let r = H - 1; r >= 0; r--) {
      const i = r * W + c, z = Z[i];
      if (z === Infinity) continue;
      const d = z / cosO[c];
      const gx = cx + (dirX[c] * d) / MPP, gy = cy + (dirY[c] * d) / MPP;
      const h = T.height(gx, gy, T.hs);
      // normal from smoothed DEM
      const e = 0.8;
      const hx = (T.height(gx + e, gy, T.hs) - T.height(gx - e, gy, T.hs)) / (2 * e * MPP);
      const hyy = (T.height(gx, gy + e, T.hs) - T.height(gx, gy - e, T.hs)) / (2 * e * MPP);
      const inv = 1 / Math.sqrt(hx * hx + hyy * hyy + 1);
      const nx = -hx * inv, ny = -hyy * inv, nz = inv;
      let lam = nx * sx + ny * sy + nz * sz;
      if (shadow) lam = Math.min(lam, shadow[(r >> 1) * ((W + 1) >> 1) + (c >> 1)] ? -0.2 : 1);
      // organic jitter of land-cover edges
      const jn = vnoise(gx * 0.35, gy * 0.35) - 0.5;
      let cls = T.coverAt(gx + jn * 1.4, gy - jn * 1.2);
      let mat = MATS[cls] || 'meadow';
      if (cls === 6 && (h > 1400 || nz < 0.985)) mat = 'meadow';
      const slope = 1 - nz;
      if (cls === 0) { // outside the territory: far ranges
        mat = h > 2300 ? 'rock' : (vnoise(gx * 0.08, gy * 0.08) > 0.55 ? 'forest' : 'meadow2');
      }
      const nn = vnoise(gx * 0.06 + 3, gy * 0.06);
      const hr = 1000 + (h - 1000) / EXAG;
      if (hr > 2250 + nn * 200 && slope > 0.12 && mat !== 'water') mat = 'rock';
      if (hr > 2680 + nn * 140 && (ny < -0.15 || slope < 0.25) && vnoise(gx * 0.5, gy * 0.5) > 0.45) mat = 'snow';
      // tone: three flat levels with crisp transitions
      const t1 = sstep(lo1, lo1 + 0.07, lam), t2 = sstep(hi1, hi1 + 0.08, lam + (nn - 0.5) * 0.12);
      const g = graded[mat];
      let col = t1 < 1 ? mix(g[0], g[1], t1) : mix(g[1], g[2], t2);
      Lt[i] = Math.round(Math.max(0, Math.min(1, t1 * 0.5 + t2 * 0.5)) * 255);
      C[i] = mat === 'forest' ? 2 : mat === 'water' ? 5 : mat === 'field' ? 6 : mat === 'rock' ? 3 : mat === 'snow' ? 8 : 1;
      // painterly variation: broad world patches + horizontal brush drag
      const bn = vnoise(gx * 0.9, gy * 0.9) - 0.5;
      const br = vnoise(c * 0.035 + r * 0.004, r * 0.42) - 0.5;
      let v = 1 + bn * 0.07 + br * 0.05;
      if (mat === 'forest') {
        const dab = vnoise(gx * 2.2, gy * 2.2);
        if (dab > 0.62 && t1 > 0.5) col = mix(col, g[2], 0.6); else if (dab < 0.3) col = mix(col, g[0], 0.5);
        if (z > 3000 && dab > 0.7) col = mix(col, MAT.forest[2], 0.4);
      }
      if (mat === 'field') { v += (vnoise(gx * 3.1, gy * 3.1) - 0.5) * 0.08; if (z < 2500) v += (Math.sin((gx * 0.8 + gy * 0.5) * 9) > 0.3 ? 0.05 : -0.02) * (1 - z / 2500); }
      if (z < 900 && mat !== 'water') { // brushed grass close to the eye
        const k = 1 - z / 900;
        v += ((vnoise(c * 0.05, r * 0.35) - 0.5) * 0.12 + (vnoise(c * 0.02 + r * 0.01, r * 0.08) - 0.5) * 0.14) * k;
        if (mat !== 'forest') col = mix(col, hex('#d6dc78'), Math.max(0, vnoise(gx * 0.7 + 9, gy * 0.7) - 0.6) * 0.9 * k);
      }
      if (mat === 'water') {
        const rf = skyAt(Math.max(0, hy - (r - hy) * 0.35));
        col = mix(rf, night ? hex('#1a2a5a') : hex('#4a7cc4'), 0.22 + Math.min(0.3, (r - hy) / H));
        const st = vnoise(c * 0.015, r * 0.7);
        if (st > 0.66) col = mix(col, night ? hex('#8ea0d8') : [1, 1, 1], 0.35);
        if (view.sunX !== undefined && L.sunEl < 20) { // glitter path under a low sun
          const dx = Math.abs(c - view.sunX) / (W * 0.06 + (r - hy) * 0.25);
          if (dx < 1 && st > 0.4) col = mix(col, sunCol, (1 - dx) * 0.85);
        }
        if (night) col = mul(col, [0.5, 0.55, 0.8]);
      }
      col = [col[0] * v, col[1] * v, col[2] * v];
      if (night) { // moonlit: values kept, hues pushed to blue
        const l = (col[0] * 0.3 + col[1] * 0.55 + col[2] * 0.15) / bright;
        col = mix(mix([0.05, 0.08, 0.2], [0.34, 0.44, 0.72], Math.min(1, l * 1.35)), col, 0.18);
      }
      // mist pooling in the valley
      if (mist && z > 120) {
        const m = sstep(mist.top, mist.top - mist.thick, h + (vnoise(gx * 0.12, gy * 0.12) - 0.5) * 50) * mist.k * sstep(500, 1600, z);
        if (m > 0) col = mix(col, mistCol, m);
      }
      // aerial perspective (bluer, paler with distance) + glow above near ridges
      const zAbove = r > 0 ? Z[i - W] : Infinity;
      if (z > edgeZ * 1.35 && farRun < 0) { farRun = 0; }
      const zBelow = r < H - 1 ? Z[i + W] : z;
      if (z > zBelow * 1.35 && zBelow < Infinity) { farRun = 1; edgeZ = zBelow; }
      let hz = 1 - Math.exp(-z / vis);
      hz = hz * 0.92;
      if (farRun > 0 && farRun < 14) { hz = Math.min(0.95, hz + 0.16 * (1 - farRun / 14)); farRun++; }
      const hcol = mix(haze, skyH, 0.15 + hz * 0.25);
      col = mix(col, hcol, hz);
      // crisp silhouette rim on top of a ridge
      if (zAbove > z * 1.18) col = mix(col, mix(rim, hcol, hz), 0.55);
      else if (r > 1 && Z[i - 2 * W] > z * 1.18) col = mix(col, mix(rim, hcol, hz), 0.22);
      const o = i * 4;
      px[o] = Math.min(255, col[0] * 255); px[o + 1] = Math.min(255, col[1] * 255); px[o + 2] = Math.min(255, col[2] * 255); px[o + 3] = 255;
    }
  }
  return img;
}

// cast shadows from a low sun, on a half-resolution grid
function castShadows(view, sx, sy, sz) {
  const { T, W, H, Z, cx, cy, dirX, dirY, cosO } = view;
  const w2 = (W + 1) >> 1, h2 = (H + 1) >> 1, out = new Uint8Array(w2 * h2);
  const hl = Math.hypot(sx, sy), ux = sx / hl, uy = sy / hl, tanEl = sz / hl;
  for (let r = 0; r < h2; r++) for (let c = 0; c < w2; c++) {
    const C = Math.min(W - 1, c * 2), R = Math.min(H - 1, r * 2), z = Z[R * W + C];
    if (z === Infinity) continue;
    const d = z / cosO[C];
    const gx = cx + (dirX[C] * d) / MPP, gy = cy + (dirY[C] * d) / MPP;
    const h0 = T.height(gx, gy, T.hs) + 6;
    let t = 60, sh = 0;
    while (t < 9000) {
      const hh = T.height(gx + (ux * t) / MPP, gy + (uy * t) / MPP, T.hs);
      if (hh > h0 + t * tanEl) { sh = 1; break; }
      t *= 1.18;
    }
    out[r * w2 + c] = sh;
  }
  return out;
}

// ---------- sky ----------
export function paintSky(g, view, light, spec, R) {
  const { W, H, hy } = view;
  const s = light.sky.map(hex);
  const gr = g.createLinearGradient(0, 0, 0, hy + H * 0.08);
  gr.addColorStop(0, css(s[0])); gr.addColorStop(0.55, css(s[1])); gr.addColorStop(1, css(s[2]));
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  // sun / moon glow
  const rel = ((light.sunAz - view.heading + 540) % 360) - 180;
  const sunX = W / 2 + Math.tan(rel * D2R) * view.f;
  const sunY = hy - Math.tan(light.sunEl * D2R) * view.f;
  view.sunX = sunX; view.sunY = sunY; view.sunVisible = Math.abs(rel) < 70;
  if (Math.abs(rel) < 80 && spec.light !== 'night') {
    const rg = g.createRadialGradient(sunX, sunY, 0, sunX, sunY, W * 0.7);
    rg.addColorStop(0, css(hex(light.sun), 0.75)); rg.addColorStop(0.25, css(hex(light.sun), 0.25)); rg.addColorStop(1, css(hex(light.sun), 0));
    g.fillStyle = rg; g.fillRect(0, 0, W, H);
  }
  // brushed sky: soft horizontal strokes
  for (let i = 0; i < 70; i++) {
    const y = R() * hy * 1.05, x = R() * W, w = W * (0.15 + R() * 0.35), hh = 2 + R() * 5;
    g.fillStyle = css(R() > 0.5 ? hex('#ffffff') : s[0], 0.035 + R() * 0.04);
    g.beginPath(); g.ellipse(x, y, w / 2, hh, 0, 0, Math.PI * 2); g.fill();
  }
}

// crisp gouache cumulus: a cauliflower of lobes, each lit from the sun side with a lilac
// crescent of shade, a flat hazy base
export function cumulus(g, x, y, w, h, light, R, opts = {}) {
  const lit = hex(opts.lit ?? '#fffdf4'), mid = hex(opts.mid ?? '#f1e9f2'), sh = hex(opts.shade ?? '#aeb0dc'), base = hex(opts.base ?? '#9a9ad0');
  const warm = hex(light.sun);
  const lobes = [];
  const n = Math.round(7 + w / 40);
  // the outline: a dome, tallest a bit off-centre, with a tower or two
  const peak = 0.35 + R() * 0.3;
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n, px = x - w / 2 + t * w;
    const env = Math.exp(-Math.pow((t - peak) / 0.32, 2));
    const top = h * (0.22 + env * (0.78 + R() * 0.12)) * (0.85 + R() * 0.25);
    const r = w * (0.07 + R() * 0.05) * (0.8 + env * 0.6);
    lobes.push([px, y - top + r * 0.5, r]);
    // fill the body under the outline
    for (let yy = y - top + r * 1.4; yy < y - r * 0.4; yy += r * 1.1) lobes.push([px + (R() - 0.5) * r, yy, r * (0.9 + R() * 0.3)]);
  }
  // side shoulders
  lobes.push([x - w * 0.5, y - h * 0.12, w * 0.09], [x + w * 0.5, y - h * 0.14, w * 0.1]);
  const pad = w * 0.3;
  const off = new OffscreenCanvas(Math.ceil(w + pad * 2), Math.ceil(h * 1.6 + pad)), o = off.getContext('2d');
  const ox = x - w / 2 - pad, oy = y - h * 1.5 - pad * 0.5;
  o.translate(-ox, -oy);
  const sdx = opts.sunDx ?? -0.35, sdy = -0.5;
  o.fillStyle = css(sh);
  for (const [px, py, r] of lobes) { o.beginPath(); o.arc(px, py, r, 0, Math.PI * 2); o.fill(); }
  o.globalCompositeOperation = 'source-atop';
  // vertical gradient of shade toward the base
  const gb = o.createLinearGradient(0, y - h * 0.45, 0, y);
  gb.addColorStop(0, css(sh, 0)); gb.addColorStop(1, css(base, 0.9));
  o.fillStyle = gb; o.fillRect(x - w, y - h, w * 2, h * 1.2);
  // one lit mass: every lobe shifted toward the sun, so only the far side of the outer
  // lobes keeps a lilac crescent; a second warmer cap on the upper lobes
  o.fillStyle = css(mid);
  for (const [px, py, r] of lobes) { o.beginPath(); o.arc(px + sdx * r * 0.3, py + sdy * r * 0.3, r * 0.86, 0, Math.PI * 2); o.fill(); }
  o.fillStyle = css(lit);
  for (const [px, py, r] of lobes) { if (py > y - h * 0.35) continue; o.beginPath(); o.arc(px + sdx * r * 0.42, py + sdy * r * 0.42, r * 0.74, 0, Math.PI * 2); o.fill(); }
  o.fillStyle = css(mix(lit, warm, 0.22));
  for (const [px, py, r] of lobes) { if (py > y - h * 0.6) continue; o.beginPath(); o.arc(px + sdx * r * 0.55, py + sdy * r * 0.55, r * 0.5, 0, Math.PI * 2); o.fill(); }
  // flat base
  o.globalCompositeOperation = 'destination-out';
  o.fillRect(x - w, y, w * 2, h);
  g.globalAlpha = opts.alpha ?? 1;
  g.drawImage(off, ox, oy);
  g.globalAlpha = 1;
}

// ---------- trees ----------
export function conifer(g, x, y, h, dark, mid, lit, R) {
  const w = h * (0.34 + R() * 0.08);
  g.fillStyle = dark;
  g.beginPath(); g.moveTo(x, y - h);
  const tiers = h > 18 ? 4 : 3;
  for (let k = 1; k <= tiers; k++) { const t = k / tiers; g.lineTo(x + w * t * 0.62 + w * 0.12, y - h + h * t * 0.92); g.lineTo(x + w * t * 0.38, y - h + h * t * 0.86); }
  g.lineTo(x + w * 0.5, y - h * 0.06); g.lineTo(x - w * 0.5, y - h * 0.06);
  for (let k = tiers; k >= 1; k--) { const t = k / tiers; g.lineTo(x - w * t * 0.38, y - h + h * t * 0.86); g.lineTo(x - w * t * 0.62 - w * 0.12, y - h + h * t * 0.92); }
  g.closePath(); g.fill();
  if (h > 7) { // sunlit side
    g.fillStyle = lit;
    g.beginPath(); g.moveTo(x + w * 0.04, y - h * 0.94);
    for (let k = 1; k <= tiers; k++) { const t = k / tiers; g.lineTo(x + w * t * 0.58 + w * 0.1, y - h + h * t * 0.9); g.lineTo(x + w * t * 0.2, y - h + h * t * 0.84); }
    g.lineTo(x + w * 0.1, y - h * 0.12); g.closePath(); g.fill();
    if (h > 16) { g.fillStyle = mid; g.fillRect(x - 0.6, y - h * 0.08, 1.2, h * 0.08); }
  }
}
export function roundTree(g, x, y, h, dark, mid, lit, R) {
  const r = h * 0.36;
  g.fillStyle = '#5a4636'; g.fillRect(x - Math.max(0.6, h * 0.03), y - h * 0.32, Math.max(1.2, h * 0.06), h * 0.32);
  g.fillStyle = dark;
  g.beginPath();
  g.arc(x, y - h * 0.58, r, 0, Math.PI * 2); g.arc(x - r * 0.55, y - h * 0.45, r * 0.7, 0, Math.PI * 2); g.arc(x + r * 0.55, y - h * 0.47, r * 0.72, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = mid;
  g.beginPath(); g.arc(x + r * 0.12, y - h * 0.63, r * 0.78, 0, Math.PI * 2); g.arc(x + r * 0.5, y - h * 0.5, r * 0.5, 0, Math.PI * 2); g.fill();
  if (h > 8) { g.fillStyle = lit; g.beginPath(); g.arc(x + r * 0.3, y - h * 0.7, r * 0.42, 0, Math.PI * 2); g.fill(); }
}
export function poplar(g, x, y, h, dark, mid, lit) {
  const w = h * 0.2;
  g.fillStyle = dark; g.beginPath(); g.ellipse(x, y - h * 0.52, w, h * 0.5, 0, 0, Math.PI * 2); g.fill();
  g.fillStyle = mid; g.beginPath(); g.ellipse(x + w * 0.25, y - h * 0.56, w * 0.6, h * 0.42, 0, 0, Math.PI * 2); g.fill();
  if (h > 10) { g.fillStyle = lit; g.beginPath(); g.ellipse(x + w * 0.4, y - h * 0.62, w * 0.3, h * 0.28, 0, 0, Math.PI * 2); g.fill(); }
}

export function treeColours(light, z, lt) {
  const L = light, tint = hex(L.tint), shade = hex(L.shade);
  const hz = (1 - Math.exp(-z / L.vis)) * 0.92;
  const haze = mix(hex(L.haze), hex(L.sky[2]), 0.4);
  const f = (c, k) => css(mix(c.map((v) => v * L.bright), haze, hz));
  const lit = lt > 0.5;
  const dark = mix(mix(MAT.forest[0], shade, L.shadeK * 0.6), hex('#0e2a30'), 0.2);
  const mid = lit ? mix(MAT.forest[1], mul(MAT.forest[2], tint), 0.3) : mix(MAT.forest[1], shade, L.shadeK * 0.5);
  const top = lit ? mix(hex('#4f8a55'), mul(hex('#8fbf5a'), tint), 0.45) : mix(MAT.forest[2], shade, 0.25);
  return [f(dark), f(mid), f(top)];
}
export function decidColours(light, z, lt) {
  const L = light, tint = hex(L.tint), shade = hex(L.shade);
  const hz = (1 - Math.exp(-z / L.vis)) * 0.92;
  const haze = mix(hex(L.haze), hex(L.sky[2]), 0.4);
  const f = (c) => css(mix(c.map((v) => v * L.bright), haze, hz));
  return [f(mix(hex('#2e5a3e'), shade, L.shadeK * 0.5)), f(mix(hex('#4f8f4a'), mul(hex('#4f8f4a'), tint), 0.5)), f(mul(hex('#9fcf62'), tint))];
}

// scatter trees over forest pixels (and hedgerows, river poplars), far to near.
// Probability per pixel = world area of the pixel × density, capped by screen spacing.
export function paintTrees(g, view, light, R, opts = {}) {
  const { W, H, Z, C, Lt } = view;
  const zMax = opts.zMax ?? 6000, treeH = opts.treeH ?? 16;
  const dForest = (opts.density ?? 1) * 0.006, dHedge = (opts.hedge ?? 1) * 0.0007, dLone = (opts.lone ?? 1) * 0.00003;
  let count = 0;
  for (let r = 0; r < H - 1; r++) {
    for (let c = 0; c < W; c++) {
      const i = r * W + c, z = Z[i];
      if (z > zMax || z < 20) continue;
      const hpx = (treeH * view.f) / z;
      if (hpx < 2.4) continue;
      const cls = C[i];
      if (cls !== 2 && cls !== 1 && cls !== 6 && cls !== 5) continue;
      if (cls !== 2 && z < (opts.nearClear ?? 160)) continue;
      const dz = Math.max(0.2, Z[i] - Z[i + W]);
      const area = dz * (z / view.f);
      const cap = 1 / Math.pow(Math.max(1, hpx * (cls === 2 ? 0.42 : 0.8)), 2);
      let dens;
      if (cls === 2) dens = dForest;
      else if (cls === 5) dens = dHedge * 2.5;
      else {
        const edge = (c > 0 && C[i - 1] !== cls && C[i - 1] !== 2) || (c < W - 1 && C[i + 1] !== cls && C[i + 1] !== 2) || (r > 0 && C[i - W] !== cls && C[i - W] !== 2);
        dens = edge ? dHedge : dLone;
      }
      const p = Math.min(cap, area * dens);
      const rr = hash2(c * 7 + 1, r * 13 + 5);
      if (rr >= p) continue;
      const lt = Lt[i] / 255, j = hash2(c, r * 3);
      if (cls === 2) {
        const [d, m, l] = treeColours(light, z, lt);
        conifer(g, c, r + 1, hpx * (0.75 + j * 0.55), d, m, l, R);
      } else if (cls === 5) {
        const [d, m, l] = decidColours(light, z, lt);
        poplar(g, c, r + 1, hpx * (1.2 + j * 0.5), d, m, l);
      } else {
        const [d, m, l] = decidColours(light, z, lt);
        if (view.alpine) { const [d2, m2, l2] = treeColours(light, z, lt); conifer(g, c, r + 1, hpx * (0.7 + j * 0.5), d2, m2, l2, R); }
        else roundTree(g, c, r + 1, hpx * (0.8 + j * 0.5), d, m, l, R);
      }
      count++;
    }
  }
  return count;
}

// ---------- paper finish ----------
let paperTex = null;
export function paperTexture() {
  if (paperTex) return paperTex;
  const n = 256, c = new OffscreenCanvas(n, n), g = c.getContext('2d'), d = g.createImageData(n, n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = (vnoise(x * 0.5, y * 0.5) * 0.5 + vnoise(x * 0.11, y * 0.13) * 0.3 + hash2(x, y) * 0.2);
    const k = (y * n + x) * 4, t = v > 0.5 ? 255 : 0;
    d.data[k] = d.data[k + 1] = d.data[k + 2] = t; d.data[k + 3] = Math.abs(v - 0.5) * 2 * 26;
  }
  g.putImageData(d, 0, 0);
  // a few fibres
  const R = rng(99);
  for (let i = 0; i < 60; i++) { g.strokeStyle = `rgba(120,90,60,${0.05 + R() * 0.06})`; g.lineWidth = 0.6; g.beginPath(); const x = R() * n, y = R() * n, a = R() * 6.28; g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * 8, y + Math.sin(a) * 8 + 3, x + Math.cos(a) * 16, y + Math.sin(a) * 16); g.stroke(); }
  paperTex = c; return c;
}
export function finishCard(g, W, H, warm = '#fff6e0') {
  g.save();
  g.globalCompositeOperation = 'soft-light';
  g.fillStyle = g.createPattern(paperTexture(), 'repeat'); g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'multiply';
  const vg = g.createRadialGradient(W / 2, H * 0.48, Math.min(W, H) * 0.45, W / 2, H / 2, Math.max(W, H) * 0.78);
  vg.addColorStop(0, 'rgba(255,255,255,0)'); vg.addColorStop(1, 'rgba(150,110,90,0.35)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
  // thin painted border, like a card's edge
  g.strokeStyle = 'rgba(255,248,230,0.85)'; g.lineWidth = Math.max(3, W * 0.008);
  g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, W - g.lineWidth, H - g.lineWidth);
  g.restore();
}
