// Herba al vent — everything painted on the CPU once at start: noise, clouds, the little map.
import { W, DW, DH, M } from './world.js';

export const rng = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// rank-equalise a field so thresholds mean "this fraction of the ground"
function equalise(f) {
  const n = f.length, idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  idx.sort((a, b) => f[a] - f[b]);
  const o = new Float32Array(n);
  for (let i = 0; i < n; i++) o[idx[i]] = i / (n - 1);
  return o;
}
function fbm(size, r, basePeriod, octaves) {
  const f = new Float32Array(size * size);
  let amp = 1;
  for (let o = 0, cells = basePeriod; o < octaves && cells <= size; o++, cells *= 2, amp *= 0.5) {
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i++) g[i] = r();
    const k = cells / size;
    for (let y = 0; y < size; y++) {
      const fy = y * k, iy = Math.floor(fy), ty = fy - iy, sy = ty * ty * (3 - 2 * ty), y0 = iy % cells, y1 = (iy + 1) % cells;
      for (let x = 0; x < size; x++) {
        const fx = x * k, ix = Math.floor(fx), tx = fx - ix, sx = tx * tx * (3 - 2 * tx), x0 = ix % cells, x1 = (ix + 1) % cells;
        f[y * size + x] += amp * ((g[y0 * cells + x0] * (1 - sx) + g[y0 * cells + x1] * sx) * (1 - sy) + (g[y1 * cells + x0] * (1 - sx) + g[y1 * cells + x1] * sx) * sy);
      }
    }
  }
  return f;
}

export function makeNoise() {
  const S = 256, r = rng(7);
  const a = equalise(fbm(S, r, 4, 5)), b = equalise(fbm(S, r, 4, 5)), g = equalise(fbm(S, r, 32, 3));
  // brush dabs: short loaded strokes laid over each other, wrapped so the texture tiles
  const c = document.createElement('canvas'); c.width = c.height = S;
  const x = c.getContext('2d');
  x.fillStyle = '#808080'; x.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) {
    const px = r() * S, py = r() * S, len = 5 + r() * 12, wd = 2 + r() * 3.5, ang = (r() - 0.5) * 1.3 + (r() < 0.2 ? 1.2 : 0);
    const v = Math.round(r() * 255);
    x.fillStyle = `rgb(${v},${v},${v})`;
    for (let ox = -S; ox <= S; ox += S) for (let oy = -S; oy <= S; oy += S) {
      if (px + ox < -20 || px + ox > S + 20 || py + oy < -20 || py + oy > S + 20) continue;
      x.beginPath(); x.ellipse(px + ox, py + oy, len, wd, ang, 0, 6.2832); x.fill();
    }
  }
  const dabs = x.getImageData(0, 0, S, S).data;
  const df = new Float32Array(S * S);
  for (let i = 0; i < S * S; i++) df[i] = dabs[i * 4] + r() * 0.5;
  const de = equalise(df);
  const out = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S; i++) {
    out[i * 4] = a[i] * 255; out[i * 4 + 1] = b[i] * 255; out[i * 4 + 2] = de[i] * 255; out[i * 4 + 3] = g[i] * 255;
  }
  return out;
}

// ── cumulus: piles of round puffs, crisp white tops, lilac-blue undersides ──
function paintCloud(x, ox, oy, S, r, kind) {
  const baseY = oy + S * (kind === 3 ? 0.7 : 0.88);
  const humps = [];
  if (kind === 0) {
    humps.push({ c: 0.42 + r() * 0.16, w: 0.15 + r() * 0.04, a: 0.98 });
    humps.push({ c: 0.2 + r() * 0.12, w: 0.12, a: 0.42 + r() * 0.2 }, { c: 0.7 + r() * 0.12, w: 0.13, a: 0.5 + r() * 0.22 });
  } else if (kind === 1) {
    for (let i = 0; i < 4; i++) humps.push({ c: 0.16 + i * 0.22 + r() * 0.08, w: 0.1 + r() * 0.05, a: 0.34 + r() * 0.32 });
  } else if (kind === 2) {
    for (let i = 0; i < 3; i++) humps.push({ c: 0.25 + i * 0.25 + r() * 0.06, w: 0.1 + r() * 0.04, a: 0.22 + r() * 0.2 });
  } else {
    for (let i = 0; i < 6; i++) humps.push({ c: 0.1 + i * 0.16 + r() * 0.05, w: 0.06 + r() * 0.03, a: 0.1 + r() * 0.14 });
  }
  const env = (u) => {
    let e = 0.1 * (1 - Math.pow(2 * u - 1, 4));
    for (const h of humps) e = Math.max(e, h.a * Math.exp(-(((u - h.c) / h.w) ** 2)));
    return e * (1 - Math.pow(Math.abs(2 * u - 1), 6));
  };
  const puffs = [];
  const N = kind === 0 ? 210 : kind === 1 ? 150 : kind === 2 ? 90 : 110;
  const HH = S * 0.84;
  for (let i = 0; i < N; i++) {
    const u = 0.07 + 0.86 * r(), e = env(u);
    if (e < 0.03) continue;
    const v = Math.pow(r(), 0.75);
    let rad = S * (0.028 + 0.05 * r()) * (0.7 + 0.6 * (1 - v)) * (kind === 3 ? 0.6 : kind === 2 ? 0.8 : 1);
    let px = ox + u * S, py = baseY - v * e * HH;
    rad = Math.min(rad, px - ox - 4, ox + S - 4 - px, py - oy - 4);
    if (rad < 3) continue;
    puffs.push({ x: px, y: py, r: rad, v: (baseY - py) / HH });
  }
  // a broad flat keel so the base reads as one mass
  for (let i = 0; i < 16; i++) {
    const u = 0.14 + 0.72 * (i / 15), e = env(u);
    if (e < 0.06) continue;
    puffs.push({ x: ox + u * S, y: baseY - S * 0.02, r: S * 0.045, v: 0 });
  }
  puffs.sort((a, b) => a.y - b.y);
  const disc = (cx, cy, rr, fill) => { x.fillStyle = fill; x.beginPath(); x.arc(cx, cy, rr, 0, 6.2832); x.fill(); };
  x.save();
  x.beginPath(); x.rect(ox, oy, S, baseY - oy); x.clip();
  for (const p of puffs) {
    const sh = Math.min(1, p.v * 1.6);
    disc(p.x, p.y, p.r, `rgb(${Math.round(150 + 48 * sh)},${Math.round(166 + 44 * sh)},${Math.round(222 + 22 * sh)})`);
    if (p.v > 0.06) disc(p.x - p.r * 0.1, p.y - p.r * 0.14, p.r * 0.93, `rgb(${Math.round(214 + 22 * sh)},${Math.round(224 + 18 * sh)},${Math.round(248 + 5 * sh)})`);
    if (p.v > 0.12) disc(p.x - p.r * 0.24, p.y - p.r * 0.3, p.r * 0.8, '#fffef8');
  }
  // the whole underside sinks into blue-lilac shadow
  x.globalCompositeOperation = 'source-atop';
  const g = x.createLinearGradient(0, baseY - HH * 0.42, 0, baseY);
  g.addColorStop(0, 'rgba(132,150,214,0)'); g.addColorStop(0.55, 'rgba(132,150,214,0.34)'); g.addColorStop(1, 'rgba(120,138,208,0.78)');
  x.fillStyle = g; x.fillRect(ox, oy, S, S);
  // and dissolves at the very bottom
  x.globalCompositeOperation = 'destination-out';
  const g2 = x.createLinearGradient(0, baseY - S * 0.035, 0, baseY);
  g2.addColorStop(0, 'rgba(0,0,0,0)'); g2.addColorStop(1, 'rgba(0,0,0,1)');
  x.fillStyle = g2; x.fillRect(ox, baseY - S * 0.035, S, S * 0.04);
  x.restore();
}

export function makeCloudAtlas() {
  const S = 512, c = document.createElement('canvas');
  c.width = S * 4; c.height = S * 2;
  const x = c.getContext('2d');
  const r = rng(2026);
  const kinds = [0, 0, 1, 1, 0, 2, 2, 3];
  for (let i = 0; i < 8; i++) paintCloud(x, (i % 4) * S, ((i / 4) | 0) * S, S, r, kinds[i]);
  return c;
}

// az (rad, 0 = north, clockwise), base elevation, width, height, atlas cell, drift, haze
export function cloudField() {
  const r = rng(11), list = [];
  const add = (az, el, w, h, cell, drift, haze) => list.push([az, el, w, h, (cell % 4) * 0.25, ((cell / 4) | 0) * 0.5, drift, haze]);
  for (let i = 0; i < 12; i++) add(i * 0.52 + r() * 0.3, 0.012 + r() * 0.02, 0.2 + r() * 0.12, 0.2 + r() * 0.1, r() < 0.5 ? 7 : 6, 0.0012, 0.5 + r() * 0.12);   // far rows
  for (let i = 0; i < 9; i++) add(i * 0.7 + r() * 0.35, 0.03 + r() * 0.05, 0.26 + r() * 0.14, 0.26 + r() * 0.12, [2, 3, 5, 6][i % 4], 0.002, 0.24 + r() * 0.12);  // middle
  const giants = [3.75, 5.15, 0.55, 2.55, 1.5];                                                                                 // the towers
  giants.forEach((az, i) => add(az + r() * 0.15, 0.05 + r() * 0.03, 0.44 + r() * 0.12, 0.46 + r() * 0.12, [0, 1, 4][i % 3], 0.003, 0.04));
  for (let i = 0; i < 5; i++) add(i * 1.26 + r() * 0.5, 0.34 + r() * 0.22, 0.2 + r() * 0.1, 0.16 + r() * 0.06, [5, 6][i % 2], 0.004, 0.0);          // overhead puffs
  return new Float32Array(list.flat());
}

// ── the mini-map: the valley as a small painted cut-out ──
export function paintMiniMap(width) {
  const { cover, cw, ch, cx0, cy0, H, valid, lake } = W;
  const height = Math.round((width * ch) / cw);
  const c = document.createElement('canvas'); c.width = width; c.height = height;
  const x = c.getContext('2d'), img = x.createImageData(width, height), o = img.data;
  const k = cw / width;
  const inside = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let xx = 0; xx < width; xx++) {
    const px = Math.min(cw - 1, (xx * k) | 0), py = Math.min(ch - 1, (y * k) | 0);
    const dx = Math.min(DW - 2, Math.max(1, ((px + cx0) / 2) | 0)), dy = Math.min(DH - 2, Math.max(1, ((py + cy0) / 2) | 0)), di = dy * DW + dx;
    const j = (y * width + xx) * 4;
    if (!valid[di]) continue;
    inside[y * width + xx] = 1;
    const h = H[di], f = cover[(py * cw + px) * 4] / 255, t = cover[(py * cw + px) * 4 + 1] / 255;
    const sl = (H[di - 1] - H[di + 1]) * 0.9 + (H[di + DW] - H[di - DW]) * 0.45;   // light from the east-south-east
    let r, g, b;
    if (t < 0.3) { r = 96; g = 172; b = 92; } else if (t < 0.5) { r = 143; g = 198; b = 90; } else if (t < 0.66) { r = 184; g = 214; b = 106; } else { r = 232; g = 210; b = 122; }
    if (h > 1800) { r = 170; g = 196; b = 112; }
    if (f > 0.48 && h < 2380) { r = 44; g = 106; b = 80; }
    if (h > 2330) { r = 186; g = 180; b = 212; }
    if (h > 2700) { r = 252; g = 252; b = 255; }
    if (lake[di]) { r = 70; g = 140; b = 220; }
    const lit = sl > 6 ? 1.06 : sl < -22 ? 0.74 : 1;
    o[j] = Math.min(255, r * lit); o[j + 1] = Math.min(255, g * lit); o[j + 2] = Math.min(255, b * (lit < 1 ? 0.9 : lit)); o[j + 3] = 255;
  }
  // a dark green contour around the cut-out
  for (let y = 1; y < height - 1; y++) for (let xx = 1; xx < width - 1; xx++) {
    const i = y * width + xx;
    if (!inside[i]) continue;
    if (!inside[i - 1] || !inside[i + 1] || !inside[i - width] || !inside[i + width] || !inside[i - 2] || !inside[i + 2] || !inside[Math.max(0, i - 2 * width)] || !inside[Math.min(width * height - 1, i + 2 * width)]) {
      o[i * 4] = 38; o[i * 4 + 1] = 78; o[i * 4 + 2] = 62;
    }
  }
  x.putImageData(img, 0, 0);
  return c;
}
// world → fraction of the mini-map
export const mapU = (x) => ((x / M + DW / 2) * 2 - W.cx0) / W.cw;
export const mapV = (z) => ((z / M + DH / 2) * 2 - W.cy0) / W.ch;
