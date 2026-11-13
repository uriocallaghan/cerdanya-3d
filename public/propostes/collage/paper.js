// Painted-paper generator: a library of tileable, hand-painted tissue sheets.
// Each sheet = a wash of two colours + layered marks (brush dabs with bristles,
// combed swirls, sponged dots, finger prints, long strokes, splatter) + paper fibre
// and grain. Everything is drawn with wrap-around so the sheet tiles seamlessly.

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
function jit(c, R, a) { const [r, g, b] = hex(c), k = (R() - 0.5) * a; return `rgb(${clamp(r + k + (R() - 0.5) * a * 0.5)},${clamp(g + k + (R() - 0.5) * a * 0.5)},${clamp(b + k + (R() - 0.5) * a * 0.5)})`; }
export const SHEET = 512;
// a canvas that works both in the page and inside the composing worker
export function newCanvas(w, h) {
  if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  return new OffscreenCanvas(w, h);
}

// wrap-around helper: call fn for each copy of a mark whose bbox touches the tile.
// Every copy gets an identically seeded RNG so the copies match exactly (seamless).
let WR = null;
function wrap(ctx, x, y, r, fn) {
  const S = SHEET, seed = (WR() * 4294967296) >>> 0;
  for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
    if (x + ox + r < 0 || x + ox - r > S || y + oy + r < 0 || y + oy - r > S) continue;
    ctx.save(); ctx.translate(ox, oy); fn(rng(seed)); ctx.restore();
  }
}

function strokePts(x, y, ang, len, curve, n = 10) {
  const pts = []; let a = ang;
  for (let i = 0; i <= n; i++) { pts.push([x, y]); x += Math.cos(a) * len / n; y += Math.sin(a) * len / n; a += curve / n; }
  return pts;
}
// a brush stroke made of bristles, some running dry before the end
function bristle(ctx, pts, width, color, alpha, R) {
  const n = Math.max(3, Math.round(width / 1.7)), m = pts.length;
  const nor = pts.map((p, i) => { const q = pts[Math.min(m - 1, i + 1)], o = pts[Math.max(0, i - 1)]; const dx = q[0] - o[0], dy = q[1] - o[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; });
  for (let b = 0; b < n; b++) {
    const off = (b / (n - 1) - 0.5) * width * (0.85 + R() * 0.3);
    const s = R() < 0.3 ? Math.floor(R() * m * 0.3) : 0, e = R() < 0.45 ? m - Math.floor(R() * m * 0.45) : m;
    ctx.globalAlpha = alpha * (0.45 + R() * 0.65);
    ctx.strokeStyle = jit(color, R, 26);
    ctx.lineWidth = (width / n) * (1.2 + R() * 1.1);
    ctx.beginPath();
    const wob = R() * 0.8;
    for (let i = s; i < e; i++) {
      // taper: bristles pinch together at the ends
      const t = i / (m - 1), taper = Math.min(1, Math.sin(Math.PI * Math.min(1, t * 1.02)) * 1.6 + 0.25);
      const o = off * taper + Math.sin(i * 1.3 + b) * wob;
      const x = pts[i][0] + nor[i][0] * o, y = pts[i][1] + nor[i][1] * o;
      i === s ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

const MARKS = {
  wash(ctx, R, m) {
    const x = R() * SHEET, y = R() * SHEET, r = (m.size || 140) * (0.6 + R() * 0.8);
    wrap(ctx, x, y, r, (Q) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r), c = jit(m.colors[Math.floor(Q() * m.colors.length)], Q, 18);
      g.addColorStop(0, c); g.addColorStop(1, c.replace('rgb', 'rgba').replace(')', ',0)'));
      ctx.globalAlpha = m.alpha ?? 0.35; ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    });
  },
  dab(ctx, R, m) {
    const w = (m.size || 14) * (0.6 + R() * 0.8), len = w * (1.2 + R() * 1.6), x = R() * SHEET, y = R() * SHEET;
    const ang = m.angle != null ? m.angle + (R() - 0.5) * (m.spread ?? 0.8) : R() * 6.28;
    const pts = strokePts(x, y, ang, len, (R() - 0.5) * 1.2, 7), c = m.colors[Math.floor(R() * m.colors.length)];
    wrap(ctx, x, y, len + w, (Q) => bristle(ctx, pts, w, c, m.alpha ?? 0.8, Q));
  },
  stroke(ctx, R, m) {
    const w = (m.size || 10) * (0.6 + R() * 0.8), len = (m.len || 120) * (0.5 + R()), x = R() * SHEET, y = R() * SHEET;
    const ang = m.angle != null ? m.angle + (R() - 0.5) * (m.spread ?? 0.5) : R() * 6.28;
    const pts = strokePts(x, y, ang, len, (R() - 0.5) * (m.curve ?? 1.5), 16), c = m.colors[Math.floor(R() * m.colors.length)];
    wrap(ctx, x + Math.cos(ang) * len / 2, y + Math.sin(ang) * len / 2, len, (Q) => bristle(ctx, pts, w, c, m.alpha ?? 0.7, Q));
  },
  swirl(ctx, R, m) {
    const x = R() * SHEET, y = R() * SHEET, r1 = (m.size || 40) * (0.6 + R() * 0.8), turns = 1.2 + R() * 1.4, tines = 4 + Math.floor(R() * 4), dir = R() < 0.5 ? 1 : -1;
    const c = m.colors[Math.floor(R() * m.colors.length)], gap = 2.2 + R() * 1.8;
    wrap(ctx, x, y, r1 + tines * gap + 4, (Q) => {
      for (let t = 0; t < tines; t++) {
        ctx.globalAlpha = (m.alpha ?? 0.6) * (0.5 + Q() * 0.6); ctx.strokeStyle = jit(c, Q, 22); ctx.lineWidth = 0.9 + Q() * 1.3;
        ctx.beginPath();
        const N = 60;
        for (let i = 0; i <= N; i++) {
          const f = i / N, a = dir * f * turns * 6.283, rr = 3 + f * r1 + t * gap;
          const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr * (m.squash ?? 1);
          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.stroke();
      }
    });
  },
  comb(ctx, R, m) { // long wavy combed lines across the sheet (period divides SHEET so it tiles)
    const y0 = R() * SHEET, tines = 4 + Math.floor(R() * 4), gap = 2.5 + R() * 2, amp = (m.amp ?? 10) * (0.5 + R()), k = (Math.floor(R() * 3) + 1) * 2 * Math.PI / SHEET, ph = R() * 6.28;
    const c = m.colors[Math.floor(R() * m.colors.length)], ang = m.vertical;
    wrap(ctx, SHEET / 2, y0, SHEET / 2 + amp + tines * gap, (Q) => {
      for (let t = 0; t < tines; t++) {
        ctx.globalAlpha = (m.alpha ?? 0.5) * (0.5 + Q() * 0.6); ctx.strokeStyle = jit(c, Q, 22); ctx.lineWidth = 0.9 + Q() * 1.2;
        ctx.beginPath();
        for (let x = -4; x <= SHEET + 4; x += 4) {
          const yy = y0 + t * gap + Math.sin(x * k + ph) * amp + Math.sin(x * k * 3 + ph * 2) * amp * 0.15;
          ang ? (x < 0 ? ctx.moveTo(yy, x) : ctx.lineTo(yy, x)) : (x < 0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy));
        }
        ctx.stroke();
      }
    });
  },
  sponge(ctx, R, m) {
    const x = R() * SHEET, y = R() * SHEET, r = (m.size || 18) * (0.6 + R() * 0.8), c = m.colors[Math.floor(R() * m.colors.length)];
    const dots = Array.from({ length: 30 + Math.floor(R() * 40) }, () => { const a = R() * 6.28, d = Math.sqrt(R()) * r; return [x + Math.cos(a) * d, y + Math.sin(a) * d, 0.6 + R() * 2.4]; });
    wrap(ctx, x, y, r + 4, (Q) => {
      ctx.fillStyle = jit(c, Q, 20);
      for (const [px, py, s] of dots) { ctx.globalAlpha = (m.alpha ?? 0.6) * (0.4 + Q() * 0.7); ctx.beginPath(); ctx.ellipse(px, py, s, s * (0.6 + Q() * 0.6), Q() * 3, 0, 6.28); ctx.fill(); }
    });
  },
  finger(ctx, R, m) {
    const x = R() * SHEET, y = R() * SHEET, rx = (m.size || 11) * (0.8 + R() * 0.4), ry = rx * (1.25 + R() * 0.3), rot = R() * 6.28, c = m.colors[Math.floor(R() * m.colors.length)];
    wrap(ctx, x, y, ry + 2, (Q) => {
      ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
      ctx.globalAlpha = (m.alpha ?? 0.5) * 0.55; ctx.fillStyle = jit(c, Q, 18); ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, 6.28); ctx.fill();
      ctx.strokeStyle = jit(c, Q, 30); ctx.lineWidth = 1.1;
      for (let k = 1; k < 6; k++) { ctx.globalAlpha = (m.alpha ?? 0.5) * (0.4 + Q() * 0.4); ctx.beginPath(); ctx.ellipse(0, ry * 0.15, rx * k / 6, ry * k / 6, 0, Math.PI * (0.9 + Q() * 0.2), Math.PI * (2.1 + Q() * 0.2)); ctx.stroke(); }
      ctx.restore();
    });
  },
  splat(ctx, R, m) {
    const c = m.colors[Math.floor(R() * m.colors.length)];
    for (let i = 0; i < 8; i++) {
      const x = R() * SHEET, y = R() * SHEET, s = (m.size || 2) * (0.3 + R() * R() * 2);
      wrap(ctx, x, y, s + 1, (Q) => { ctx.globalAlpha = (m.alpha ?? 0.6) * (0.5 + Q() * 0.5); ctx.fillStyle = jit(c, Q, 20); ctx.beginPath(); ctx.arc(x, y, s, 0, 6.28); ctx.fill(); });
    }
  },
};

let FIBRE = null;
function fibre() {
  if (FIBRE) return FIBRE;
  const c = newCanvas(SHEET, SHEET);
  const g = c.getContext('2d'), R = rng(77); WR = R;
  for (let i = 0; i < 900; i++) {
    const x = R() * SHEET, y = R() * SHEET, len = 3 + R() * R() * 26, a = R() * 6.28, cv = (R() - 0.5) * 2, light = R() < 0.6;
    wrap(g, x, y, len, (Q) => {
      g.globalAlpha = light ? 0.22 + Q() * 0.25 : 0.08 + Q() * 0.12; g.strokeStyle = light ? '#fffef4' : '#3a3020'; g.lineWidth = 0.4 + Q() * 0.7;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + cv) * len / 2, y + Math.sin(a + cv) * len / 2, x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
    });
  }
  FIBRE = c; return c;
}

// --- the sheet library -----------------------------------------------------
// base: [colour A, colour B] mixed by soft washes; marks: list of mark layers.
const L = (type, colors, count, o = {}) => ({ type, colors, count, ...o });
export const SPECS = {
  // greens
  meadow: { base: ['#c4dc70', '#acd062'], marks: [L('wash', ['#d8e98a', '#9fca55'], 14, { size: 150 }), L('dab', ['#9cc850', '#d9ea86', '#b3d55e'], 260, { size: 13 }), L('sponge', ['#86bd4e', '#e6f09a'], 40, { size: 16 }), L('splat', ['#7cb24a'], 6)] },
  lime: { base: ['#d3e67a', '#bddb68'], marks: [L('wash', ['#e8f09a', '#a9d25a'], 12), L('sponge', ['#9bcd52', '#f0f2a4', '#b9dd62'], 120, { size: 18 }), L('finger', ['#8fc24e'], 26, { size: 10 })] },
  fresh: { base: ['#93c85c', '#7dbd56'], marks: [L('wash', ['#a8d468', '#62ad55'], 12), L('swirl', ['#b9de7c', '#5ea551'], 34, { size: 34 }), L('dab', ['#6fb458', '#a6d36a'], 140, { size: 12 })] },
  mid: { base: ['#6cb45a', '#5aa653'], marks: [L('wash', ['#7fc062', '#4c9a4e'], 12), L('finger', ['#4a984c', '#8ccf6a'], 80, { size: 11 }), L('dab', ['#8ccf6a', '#4f9c4f'], 140, { size: 11 })] },
  grass: { base: ['#a3cf5e', '#8cc35a'], marks: [L('stroke', ['#79b352', '#c2df78', '#9acb5a'], 120, { size: 7, len: 70, angle: -1.45, spread: 0.5, curve: 0.5 }), L('dab', ['#b8db70'], 60, { size: 10 })] },
  olive: { base: ['#a9b65a', '#97ab52'], marks: [L('wash', ['#c0bf62', '#7f9c4c'], 12), L('dab', ['#c6b85e', '#87a64e', '#b4c46a'], 200, { size: 12 }), L('sponge', ['#d2c06a'], 30)] },
  forest: { base: ['#2f6b4f', '#245e48'], marks: [L('wash', ['#1f5546', '#3a7a55'], 12), L('dab', ['#3f8a5a', '#4f9a62', '#1b4c3e'], 220, { size: 11, angle: -1.57, spread: 0.6 }), L('swirl', ['#173f33', '#5aa86a'], 16, { size: 26 })] },
  pine: { base: ['#24604f', '#1f5546'], marks: [L('stroke', ['#2f7458', '#163f35', '#3d8660'], 140, { size: 6, len: 50, angle: -1.57, spread: 0.3, curve: 0.3 }), L('sponge', ['#4d9a66'], 40, { size: 14 })] },
  emerald: { base: ['#3b8a58', '#2f7a50'], marks: [L('finger', ['#5aa86a', '#256447'], 70, { size: 10 }), L('dab', ['#c9d86a', '#78bb62'], 60, { size: 9, alpha: 0.6 }), L('splat', ['#1e5040'], 8)] },
  // yellows / ochres
  sun: { base: ['#f6d64a', '#f2c63c'], marks: [L('wash', ['#fbe479', '#ecb238'], 12), L('dab', ['#f3a93a', '#fff09a', '#e9b83c'], 160, { size: 12 }), L('swirl', ['#e59a2e'], 12, { size: 30 })] },
  straw: { base: ['#ecd474', '#e2c564'], marks: [L('comb', ['#d1a948', '#f6e59a', '#c99a3c'], 26, { amp: 6 }), L('splat', ['#b88a3a'], 5)] },
  cream: { base: ['#f8eab0', '#f2e0a0'], marks: [L('wash', ['#fff6cc', '#ead592'], 12), L('dab', ['#ecd890', '#fff8d8'], 110, { size: 12, alpha: 0.5 }), L('sponge', ['#e3c97a'], 20)] },
  ochre: { base: ['#d9a845', '#cf9a3e'], marks: [L('wash', ['#e7bd5a', '#b9823a'], 12), L('stroke', ['#b8782f', '#efc76a'], 70, { size: 9, len: 90 }), L('finger', ['#a96d2c'], 20)] },
  wheat: { base: ['#e8c25a', '#dcb04c'], marks: [L('stroke', ['#c8953a', '#f4d77a', '#e0a845'], 140, { size: 5, len: 60, angle: -1.2, spread: 0.3, curve: 0.4 })] },
  // sky
  sky: { base: ['#4a96e2', '#3f8fe0'], marks: [L('wash', ['#66aaee', '#2f7cd6'], 14, { size: 180 }), L('swirl', ['#8cc0f4', '#d8ecff', '#2c74cc'], 40, { size: 46, alpha: 0.55 }), L('dab', ['#6eb0f0', '#3482d8'], 60, { size: 16, alpha: 0.5 })] },
  skypale: { base: ['#a6cff2', '#b8d9f4'], marks: [L('swirl', ['#e6f3ff', '#86bbec'], 36, { size: 42, alpha: 0.5 }), L('wash', ['#cfe6fa'], 10)] },
  water: { base: ['#3d86d6', '#3478c8'], marks: [L('comb', ['#9fd0ff', '#ffffff', '#2464b4'], 30, { amp: 5, alpha: 0.65 }), L('dab', ['#5aa0e8'], 40, { size: 10, alpha: 0.5 })] },
  // rock / lilac / snow
  lilac: { base: ['#a99ad6', '#9b8ecd'], marks: [L('wash', ['#beb0e2', '#8a7fc2'], 12), L('dab', ['#8579c0', '#c8bce8', '#9fb0e0'], 160, { size: 12 }), L('stroke', ['#7b70b6'], 30, { size: 6, len: 60 })] },
  rock: { base: ['#8f9cd0', '#8592c6'], marks: [L('wash', ['#a6b2de', '#737fba'], 12), L('finger', ['#6e78b0', '#b4bfe6'], 60, { size: 11 }), L('dab', ['#9a8fcf'], 80, { size: 11 })] },
  lavender: { base: ['#c7bbe6', '#bdb0e0'], marks: [L('swirl', ['#a596d2', '#e6dcf6'], 30, { size: 32 }), L('sponge', ['#9d8fcb'], 30)] },
  snow: { base: ['#fbfcff', '#f1f5fc'], marks: [L('swirl', ['#b9d0f2', '#d6e2f8'], 26, { size: 34, alpha: 0.5 }), L('dab', ['#c8d8f4', '#ffffff'], 80, { size: 12, alpha: 0.5 })] },
  white: { base: ['#fffdf6', '#f8f6f0'], marks: [L('wash', ['#eef2fb', '#fffff8'], 10), L('dab', ['#e4ebf8', '#ffffff'], 70, { size: 14, alpha: 0.5 }), L('comb', ['#dfe7f6'], 8, { amp: 8, alpha: 0.4 })] },
  cloudlilac: { base: ['#c9c6ec', '#bcb9e6'], marks: [L('wash', ['#d8d6f4', '#aaa6dc'], 12), L('swirl', ['#e2e0fa', '#a7a2d8'], 26, { size: 34, alpha: 0.45 })] },
  // reds / browns
  red: { base: ['#e2502e', '#d84528'], marks: [L('wash', ['#ec6a38', '#c43a26'], 12), L('dab', ['#f08a3a', '#c8342a', '#f2a24a'], 170, { size: 11 })] },
  roof: { base: ['#d9452e', '#cc3c2a'], marks: [L('comb', ['#b02e24', '#ee7a42'], 24, { amp: 2 }), L('splat', ['#9a2a20'], 6)] },
  orange: { base: ['#f39a3a', '#f08a32'], marks: [L('wash', ['#f8b34a', '#e2702a'], 12), L('swirl', ['#fcd060', '#e0602a'], 22, { size: 30 }), L('dab', ['#ffd36a'], 50, { size: 10 })] },
  brown: { base: ['#8a5a3a', '#7d5034'], marks: [L('stroke', ['#6b4228', '#a8744a'], 90, { size: 6, len: 70, angle: -1.57, spread: 0.2, curve: 0.2 })] },
  bark: { base: ['#6b4a33', '#5e412d'], marks: [L('dab', ['#86603f', '#4a3222'], 120, { size: 8 })] },
  ink: { base: ['#2a2630', '#34303a'], marks: [L('dab', ['#46404e', '#1c1a22'], 60, { size: 9 })] },
  pink: { base: ['#f2a4b8', '#ec94ac'], marks: [L('sponge', ['#fbd0dc', '#e07a98'], 60, { size: 14 })] },
  blue: { base: ['#3f6fd0', '#3564c4'], marks: [L('dab', ['#6a92e4', '#2a52a8'], 120, { size: 11 })] },
};

export function makeSheet(spec, seed) {
  const c = newCanvas(SHEET, SHEET);
  const g = c.getContext('2d', { willReadFrequently: true }), R = rng(seed); WR = R;
  g.fillStyle = spec.base[0]; g.fillRect(0, 0, SHEET, SHEET);
  for (let i = 0; i < 10; i++) MARKS.wash(g, R, { colors: [spec.base[1]], size: 170, alpha: 0.5 });
  g.lineCap = 'round'; g.lineJoin = 'round';
  for (const m of spec.marks) for (let i = 0; i < m.count; i++) MARKS[m.type](g, R, m);
  g.globalAlpha = 1;
  // paper fibre + grain
  g.globalCompositeOperation = 'soft-light'; g.drawImage(fibre(), 0, 0);
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.5; g.drawImage(fibre(), 0, 0); g.globalAlpha = 1;
  const id = g.getImageData(0, 0, SHEET, SHEET), d = id.data;
  for (let i = 0; i < d.length; i += 4) { const n = (R() - 0.5) * 14; d[i] = clamp(d[i] + n); d[i + 1] = clamp(d[i + 1] + n); d[i + 2] = clamp(d[i + 2] + n); }
  g.putImageData(id, 0, 0);
  return c;
}

// Build the whole library. Returns { name: { canvas, pattern, mean } }.
export function buildLibrary(ctx, only = null) {
  const lib = {}; let seed = 11;
  for (const [name, spec] of Object.entries(SPECS)) {
    seed += 97;
    if (only && !only.includes(name)) continue;
    const canvas = makeSheet(spec, seed);
    lib[name] = { canvas, pattern: ctx.createPattern(canvas, 'repeat'), base: spec.base[0] };
  }
  return lib;
}
