// Turns the baked control points of one ink into the drawn polyline:
// centripetal Catmull-Rom through tour points, little scribble loops where
// flagged, straight strokes for glyph corners. Per vertex: x, y, width, ink, s.
export const STRIDE = 5;

function hash(i) { let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; }

export function decodeInk(buf, meta, ink) {
  const n = ink.n, dv = new DataView(buf, ink.off, n * 5);
  const X = new Float32Array(n), Y = new Float32Array(n), F = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    X[i] = dv.getUint16(i * 4, true) / meta.q - meta.ox;
    Y[i] = dv.getUint16(i * 4 + 2, true) / meta.q - meta.oy;
    F[i] = dv.getUint8(n * 4 + i);
  }
  return { X, Y, F, n };
}

// returns { v: Float32Array (STRIDE per vertex), count, ctrl: Int32Array map control index -> first vertex }
export function expand({ X, Y, F, n }, seed = 1) {
  let cap = n * 8 + 64, v = new Float32Array(cap * STRIDE), m = 0;
  const ctrl = new Int32Array(n + 1);
  let s = 0, px = X[0], py = Y[0];
  const push = (x, y, w, a) => {
    if (m >= cap) { cap = Math.ceil(cap * 1.5); const nv = new Float32Array(cap * STRIDE); nv.set(v); v = nv; }
    if (m > 0) s += Math.hypot(x - px, y - py);
    px = x; py = y;
    const o = m * STRIDE; v[o] = x; v[o + 1] = y; v[o + 2] = w; v[o + 3] = a; v[o + 4] = s; m++;
  };
  let wob = 0;
  for (let i = 0; i < n - 1; i++) {
    ctrl[i] = m;
    const x1 = X[i], y1 = Y[i], x2 = X[i + 1], y2 = Y[i + 1];
    const len = Math.hypot(x2 - x1, y2 - y1);
    // pen speed model: long strokes are fast (thin, pale), short ones slow (thick, dark)
    const speed = Math.min(1, len / 26);
    const flick = len > 40 ? Math.max(0.025, (40 / len) ** 2.6) : 1; // long pen jumps become faint hairlines
    const wBase = (1.18 - 0.42 * speed) * (0.55 + 0.45 * flick), aBase = (0.98 - 0.3 * speed) * flick;
    wob += 0.07 + hash(i + seed) * 0.05;
    const press = 0.9 + 0.12 * Math.sin(wob) + 0.05 * Math.sin(wob * 2.7);
    const sharp = F[i] === 2 || F[i + 1] === 2;
    if (sharp) {
      // corner: ink pools a little where the pen stops and turns
      let turn = 0;
      if (i > 0) {
        const ax = x1 - X[i - 1], ay = y1 - Y[i - 1];
        const la = Math.hypot(ax, ay) || 1;
        turn = 1 - (ax * (x2 - x1) + ay * (y2 - y1)) / (la * (len || 1)); // 0 straight .. 2 reverse
      }
      const pool = Math.min(0.35, turn * 0.22);
      const k = Math.max(1, Math.ceil(len / 3));
      for (let j = 0; j < k; j++) {
        const t = j / k;
        const end = j === 0 ? pool : 0;
        push(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, (wBase * press) * (1 + end * 0.6), Math.min(1, aBase + end));
      }
      if (flick < 1) push(x2, y2, wBase * press, aBase); // keep the whole jump faint
      continue;
    }
    let x0 = i > 0 ? X[i - 1] : x1 - (x2 - x1), y0 = i > 0 ? Y[i - 1] : y1 - (y2 - y1);
    let x3 = i < n - 2 ? X[i + 2] : x2 + (x2 - x1), y3 = i < n - 2 ? Y[i + 2] : y2 + (y2 - y1);
    // a far neighbour (a pen jump) must not swing this segment into a big arc
    if (Math.hypot(x1 - x0, y1 - y0) > 3 * len + 6) { x0 = x1 - (x2 - x1); y0 = y1 - (y2 - y1); }
    if (Math.hypot(x3 - x2, y3 - y2) > 3 * len + 6) { x3 = x2 + (x2 - x1); y3 = y2 + (y2 - y1); }
    if (len > 45) { x0 = x1 - (x2 - x1); y0 = y1 - (y2 - y1); x3 = x2 + (x2 - x1); y3 = y2 + (y2 - y1); }
    // centripetal Catmull-Rom
    const d01 = Math.sqrt(Math.hypot(x1 - x0, y1 - y0)) || 1e-3, d12 = Math.sqrt(len) || 1e-3, d23 = Math.sqrt(Math.hypot(x3 - x2, y3 - y2)) || 1e-3;
    const m1x = (x1 - x0) / d01 - (x2 - x0) / (d01 + d12) + (x2 - x1) / d12, m1y = (y1 - y0) / d01 - (y2 - y0) / (d01 + d12) + (y2 - y1) / d12;
    const m2x = (x2 - x1) / d12 - (x3 - x1) / (d12 + d23) + (x3 - x2) / d23, m2y = (y2 - y1) / d12 - (y3 - y1) / (d12 + d23) + (y3 - y2) / d23;
    const t1x = m1x * d12, t1y = m1y * d12, t2x = m2x * d12, t2y = m2y * d12;
    const curl = F[i] === 1 && len < 22;
    const k = curl ? Math.max(8, Math.min(16, Math.ceil(len * 1.2))) : Math.max(2, Math.min(16, Math.ceil(len / 2.2)));
    const r = curl ? len * (0.3 + hash(i * 7 + seed) * 0.2) + 0.6 : 0;
    const dir = curl ? (hash(i * 3 + seed) < 0.85 ? 1 : -1) : 0;
    for (let j = 0; j < k; j++) {
      const t = j / k, t2 = t * t, t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1, h10 = t3 - 2 * t2 + t, h01 = -2 * t3 + 3 * t2, h11 = t3 - t2;
      let x = h00 * x1 + h10 * t1x + h01 * x2 + h11 * t2x;
      let y = h00 * y1 + h10 * t1y + h01 * y2 + h11 * t2y;
      if (curl) {
        const tx = (x2 - x1) / (len || 1), ty = (y2 - y1) / (len || 1);
        const th = t * Math.PI * 2, sn = Math.sin(th), cs = 1 - Math.cos(th);
        x += r * (-sn * tx - dir * cs * ty);
        y += r * (-sn * ty + dir * cs * tx);
        push(x, y, wBase * press * 1.04, Math.min(1, aBase + 0.04));
      } else push(x, y, wBase * press, aBase);
    }
    if (flick < 1) push(x2, y2, wBase * press, aBase);
  }
  ctrl[n - 1] = m;
  push(X[n - 1], Y[n - 1], 1, 1);
  ctrl[n] = m;
  return { v: v.subarray(0, m * STRIDE), count: m, ctrl, length: s };
}
