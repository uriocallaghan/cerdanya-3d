// Small painting toolkit: seeded randomness, colour mixing with aerial haze, gouache blobs, paper textures.

export function rng(seed) {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function hash(a, b = 0, c = 0) {
  let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function seedOf(str) { let h = 2166136261; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619); return h >>> 0; }

const parsed = new Map();
export function rgb(hex) {
  let v = parsed.get(hex);
  if (!v) { const n = parseInt(hex.slice(1), 16); v = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; parsed.set(hex, v); }
  return v;
}
export const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const css = (c, a = 1) => (a >= 1 ? `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})` : `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`);
export const mixHex = (a, b, t) => css(mix3(rgb(a), rgb(b), t));

// A tint = aerial perspective amount; c('#hex') returns the hazed colour (cached).
const tints = new Map();
export function tint(h, haze = '#d6e2e6') {
  const k = Math.round(h * 40);
  const key = k + haze;
  let T = tints.get(key);
  if (!T) {
    const hz = rgb(haze), amt = k / 40, cache = new Map();
    T = {
      h: amt,
      c(hex, a = 1) {
        const ck = a === 1 ? hex : hex + a;
        let s = cache.get(ck);
        if (!s) { s = css(mix3(rgb(hex), hz, amt), a); cache.set(ck, s); }
        return s;
      },
    };
    tints.set(key, T);
  }
  return T;
}

// Irregular soft blob path (gouache dab). Adds to current path.
export function blob(g, x, y, rx, ry, R, n = 7, j = 0.16) {
  const pts = [];
  const a0 = R() * 6.283;
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * 6.283;
    const k = 1 + (R() - 0.5) * 2 * j;
    pts.push([x + Math.cos(a) * rx * k, y + Math.sin(a) * ry * k]);
  }
  const m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
  let s = m(pts[n - 1], pts[0]);
  g.moveTo(s[0], s[1]);
  for (let i = 0; i < n; i++) { const p = pts[i], q = m(p, pts[(i + 1) % n]); g.quadraticCurveTo(p[0], p[1], q[0], q[1]); }
  g.closePath();
}
export function fillBlob(g, x, y, rx, ry, R, col, n, j) { g.beginPath(); blob(g, x, y, rx, ry, R, n, j); g.fillStyle = col; g.fill(); }

// Smooth closed/open curve through points (Catmull-Rom → bezier)
export function smoothPath(g, P, closed = false, move = true) {
  const n = P.length; if (n < 2) return;
  if (move) g.moveTo(P[0][0], P[0][1]); else g.lineTo(P[0][0], P[0][1]);
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    const a = closed || i > 0 ? p0 : p1, d = closed || i < n - 2 ? p3 : p2;
    g.bezierCurveTo(p1[0] + (p2[0] - a[0]) / 6, p1[1] + (p2[1] - a[1]) / 6, p2[0] - (d[0] - p1[0]) / 6, p2[1] - (d[1] - p1[1]) / 6, p2[0], p2[1]);
  }
  if (closed) g.closePath();
}

// ---------- texture canvases (generated once) ----------
function mk(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }

// value-noise helper
function noiseField(w, h, cell, seed) {
  const R = rng(seed); const gw = Math.ceil(w / cell) + 1, gh = Math.ceil(h / cell) + 1;
  const v = new Float32Array(gw * gh); for (let i = 0; i < v.length; i++) v[i] = R();
  // wrap so the tile is seamless
  const gx = Math.round(w / cell), gy = Math.round(h / cell);
  for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) v[y * gw + x] = v[(y % gy) * gw + (x % gx)];
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const fx = x / cell, fy = y / cell, x0 = fx | 0, y0 = fy | 0; let tx = fx - x0, ty = fy - y0;
    tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
    const a = v[y0 * gw + x0], b = v[y0 * gw + x0 + 1], c = v[(y0 + 1) * gw + x0], d = v[(y0 + 1) * gw + x0 + 1];
    out[y * w + x] = a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
  }
  return out;
}

export function makeTextures() {
  // linen weave: warp & weft threads with irregular thickness (seamless 128px)
  const S = 128; const lin = mk(S, S); {
    const g = lin.getContext('2d'); const im = g.createImageData(S, S); const R = rng(7);
    const rowJ = Array.from({ length: S }, () => R()), colJ = Array.from({ length: S }, () => R());
    const n = noiseField(S, S, 16, 11);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const wy = Math.sin((y / 4) * Math.PI * 2) * 0.5 + 0.5, wx = Math.sin((x / 4) * Math.PI * 2) * 0.5 + 0.5;
      const over = ((x >> 2) + (y >> 2)) & 1;
      let v = over ? wy * 0.7 + 0.3 * rowJ[y] : wx * 0.7 + 0.3 * colJ[x];
      v = 0.55 + 0.45 * v + (n[y * S + x] - 0.5) * 0.25;
      const i = (y * S + x) * 4; const c = Math.max(0, Math.min(255, v * 255));
      im.data[i] = c; im.data[i + 1] = c * 0.97; im.data[i + 2] = c * 0.9; im.data[i + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }
  // paper/gouache mottling: multi-octave soft noise (seamless 256px), centred around mid-grey
  const P = 256; const mot = mk(P, P); {
    const g = mot.getContext('2d'); const im = g.createImageData(P, P);
    const a = noiseField(P, P, 64, 3), b = noiseField(P, P, 16, 5), c = noiseField(P, P, 4, 9);
    for (let i = 0; i < P * P; i++) {
      const v = 0.5 + (a[i] - 0.5) * 0.5 + (b[i] - 0.5) * 0.35 + (c[i] - 0.5) * 0.3;
      const k = Math.max(0, Math.min(255, v * 255)); const j = i * 4;
      im.data[j] = k; im.data[j + 1] = k; im.data[j + 2] = k; im.data[j + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }
  // brush grain: fine directional streaks (for gouache body)
  const B = 128; const brush = mk(B, B); {
    const g = brush.getContext('2d'); const im = g.createImageData(B, B); const R = rng(21);
    const n = noiseField(B, B, 8, 13), m = noiseField(B, B, 32, 17);
    for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) {
      const v = 0.5 + (n[y * B + x] - 0.5) * 0.55 + (m[y * B + x] - 0.5) * 0.45;
      const k = Math.max(0, Math.min(255, v * 255)); const j = (y * B + x) * 4;
      im.data[j] = k; im.data[j + 1] = k; im.data[j + 2] = k; im.data[j + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }
  // wood grain for the rods (horizontal)
  const wood = mk(256, 32); {
    const g = wood.getContext('2d'); const im = g.createImageData(256, 32); const n = noiseField(256, 32, 32, 41), m = noiseField(256, 32, 4, 43);
    for (let y = 0; y < 32; y++) for (let x = 0; x < 256; x++) {
      const i = y * 256 + x; const v = Math.sin((y + n[i] * 9) * 1.3) * 0.5 + 0.5; const k = 0.75 + v * 0.2 + (m[i] - 0.5) * 0.1;
      const j = i * 4; im.data[j] = 190 * k; im.data[j + 1] = 132 * k; im.data[j + 2] = 82 * k; im.data[j + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }
  return { lin, mot, brush, wood };
}
