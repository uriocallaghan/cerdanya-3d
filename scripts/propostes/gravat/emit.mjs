// Turning traced centre-lines + tone into burin strokes: swelling width, tapers,
// lines broken into flicks and dots where the tone lightens. Plus encoding + preview raster.
import { createCanvas } from '@napi-rs/canvas';

const hash1 = (n) => { n = (n ^ 61) ^ (n >>> 16); n = (n + (n << 3)) | 0; n ^= n >>> 4; n = Math.imul(n, 0x27d4eb2d); n ^= n >>> 15; return (n >>> 0) / 4294967296; };

// pts: Float32Array [x,y,...]; widthAt(x,y) -> width (units, may be 0)
// returns array of {p: number[], w: number[]}
export function emitLine(pts, widthAt, o = {}) {
  const wMin = o.wMin ?? 0.42;   // below this the line breaks into flicks/dots
  const taper = o.taper ?? 3.0;
  const seed = o.seed ?? 1;
  const n = pts.length / 2;
  if (n < 2) return [];
  // arc length + raw widths
  const s = new Float32Array(n), w = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (i) s[i] = s[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
    w[i] = widthAt(pts[i * 2], pts[i * 2 + 1]);
  }
  const L = s[n - 1];
  // pressure wobble along the line
  const ph = hash1(seed) * 100, fr = 0.05 + hash1(seed + 7) * 0.05;
  for (let i = 0; i < n; i++) w[i] *= 0.88 + 0.24 * (0.5 + 0.5 * Math.sin(ph + s[i] * fr) * Math.sin(ph * 0.7 + s[i] * fr * 2.3));
  // split into runs: solid where w >= wMin, dash pattern where lighter
  const out = [];
  let cur = null;
  const period = o.period ?? 3.2;
  const off = hash1(seed + 3) * period;
  const flush = () => { if (cur && cur.p.length >= 4) out.push(cur); cur = null; };
  for (let i = 0; i < n; i++) {
    let wi = w[i];
    let on;
    if (wi >= wMin) on = true;
    else {
      const duty = wi / wMin;
      if (duty < 0.06) on = false;
      else {
        const k = Math.floor((s[i] + off) / period);
        const fr2 = (s[i] + off) / period - k;
        const jitter = hash1(seed * 131 + k) * 0.3;
        on = fr2 < duty * 0.9 + jitter * duty;
        wi = wMin * (0.75 + 0.25 * duty);
      }
    }
    if (on) {
      if (!cur) cur = { p: [], w: [] };
      cur.p.push(pts[i * 2], pts[i * 2 + 1]); cur.w.push(wi);
    } else flush();
  }
  flush();
  // tapers at both ends of every run (burin entry and exit)
  for (const r of out) {
    const m = r.w.length;
    let acc = 0;
    const sl = [0];
    for (let i = 1; i < m; i++) { acc += Math.hypot(r.p[i * 2] - r.p[i * 2 - 2], r.p[i * 2 + 1] - r.p[i * 2 - 1]); sl.push(acc); }
    const tl = Math.min(taper, acc * 0.45);
    for (let i = 0; i < m; i++) {
      const a = Math.min(1, sl[i] / tl, (acc - sl[i]) / tl);
      r.w[i] *= 0.25 + 0.75 * Math.sqrt(Math.max(0, a));
    }
    if (m === 2 || acc < 1.2) { // a dot: give it body
      for (let i = 0; i < m; i++) r.w[i] = Math.max(r.w[i], 0.5);
    }
  }
  return out;
}

// Douglas-Peucker on (x,y,w) with max segment length
export function simplify(p, w, tol = 0.12, maxSeg = 6) {
  const n = w.length;
  if (n <= 2) return { p, w };
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b <= a + 1) continue;
    const ax = p[a * 2], ay = p[a * 2 + 1], bx = p[b * 2], by = p[b * 2 + 1];
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9;
    let worst = -1, wd = 0;
    for (let i = a + 1; i < b; i++) {
      const t = Math.max(0, Math.min(1, ((p[i * 2] - ax) * dx + (p[i * 2 + 1] - ay) * dy) / l2));
      const ex = ax + dx * t - p[i * 2], ey = ay + dy * t - p[i * 2 + 1];
      const ew = (w[a] + (w[b] - w[a]) * t - w[i]) * 2;
      const d = Math.hypot(ex, ey, ew);
      if (d > wd) { wd = d; worst = i; }
    }
    if (wd > tol || Math.sqrt(l2) > maxSeg) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
  }
  const P = [], Wd = [];
  for (let i = 0; i < n; i++) if (keep[i]) { P.push(p[i * 2], p[i * 2 + 1]); Wd.push(w[i]); }
  return { p: P, w: Wd };
}

// binary 'GRV2' (column streams, gzip-friendly):
// header u32 magic, u32 nStrokes, u32 nPoints; then streams:
// [u16 n]*S, [u8 layer]*S, [u16 x0*16, u16 y0*16]*S, [i8 dx*16]*(P-S), [i8 dy*16]*(P-S), [u8 w*40]*P
export function encode(strokes) {
  const S = [];
  let np = 0;
  for (const st of strokes) {
    const p = [], w = [];
    for (let i = 0; i < st.w.length; i++) {
      if (i) {
        const dx = st.p[i * 2] - p[p.length - 2], dy = st.p[i * 2 + 1] - p[p.length - 1];
        const k = Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 7.5);
        for (let j = 1; j < k; j++) { p.push(p[p.length - 2] + dx / k, p[p.length - 1] + dy / k); w.push(w[w.length - 1] + (st.w[i] - w[w.length - 1]) / (k - j + 1)); }
      }
      p.push(st.p[i * 2], st.p[i * 2 + 1]); w.push(st.w[i]);
    }
    for (let a = 0; a < w.length - 1; a += 65000) {
      const b = Math.min(w.length, a + 65001);
      S.push({ p: p.slice(a * 2, b * 2), w: w.slice(a, b), layer: st.layer | 0 });
      np += b - a;
    }
  }
  const nS = S.length;
  const buf = Buffer.alloc(12 + nS * 2 + nS + nS * 4 + (np - nS) * 2 + np);
  buf.write('GRV2', 0, 'latin1'); buf.writeUInt32LE(nS, 4); buf.writeUInt32LE(np, 8);
  let oN = 12, oL = oN + nS * 2, oF = oL + nS, oX = oF + nS * 4, oY = oX + (np - nS), oW = oY + (np - nS);
  for (const st of S) {
    const n = st.w.length;
    buf.writeUInt16LE(n, oN); oN += 2; buf[oL++] = st.layer;
    let qx = Math.max(0, Math.min(65535, Math.round((st.p[0] + 128) * 16))), qy = Math.max(0, Math.min(65535, Math.round((st.p[1] + 128) * 16)));
    buf.writeUInt16LE(qx, oF); buf.writeUInt16LE(qy, oF + 2); oF += 4;
    buf[oW++] = Math.max(0, Math.min(255, Math.round(st.w[0] * 40)));
    for (let i = 1; i < n; i++) {
      const tx = Math.round((st.p[i * 2] + 128) * 16), ty = Math.round((st.p[i * 2 + 1] + 128) * 16);
      const dx = Math.max(-127, Math.min(127, tx - qx)), dy = Math.max(-127, Math.min(127, ty - qy));
      qx += dx; qy += dy;
      buf.writeInt8(dx, oX++); buf.writeInt8(dy, oY++);
      buf[oW++] = Math.max(0, Math.min(255, Math.round(st.w[i] * 40)));
    }
  }
  return { buf, nStrokes: nS, nPoints: np };
}

// raster preview of strokes (variable-width ribbons) at scale/offset
export function rasterPreview(strokes, W, H, { scale = 1, ox = 0, oy = 0, bg = '#f3ead2', ink = '#1e1915', under } = {}) {
  const cv = createCanvas(Math.round(W), Math.round(H)), ctx = cv.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  if (under) under(ctx);
  ctx.fillStyle = ink;
  for (const st of strokes) {
    const n = st.w.length;
    if (n < 2) continue;
    const L = [], R = [];
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
      let tx = st.p[b * 2] - st.p[a * 2], ty = st.p[b * 2 + 1] - st.p[a * 2 + 1];
      const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
      const hw = Math.max(st.w[i] * scale, 0.35) / 2;
      const x = (st.p[i * 2] - ox) * scale, y = (st.p[i * 2 + 1] - oy) * scale;
      L.push(x - ty * hw, y + tx * hw); R.push(x + ty * hw, y - tx * hw);
    }
    ctx.beginPath();
    ctx.moveTo(L[0], L[1]);
    for (let i = 1; i < n; i++) ctx.lineTo(L[i * 2], L[i * 2 + 1]);
    for (let i = n - 1; i >= 0; i--) ctx.lineTo(R[i * 2], R[i * 2 + 1]);
    ctx.closePath();
    ctx.globalAlpha = Math.min(1, (st.w.reduce((a, b) => Math.max(a, b), 0) * scale) / 0.35);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  return cv;
}
