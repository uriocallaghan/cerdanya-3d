// The foreground: the flowery meadow you stand on. All of it is drawn here,
// procedurally — the ground, tufts of tall grass, poppies, daisies, gentians,
// a fence, a few grazing animals, a fir at the edge of the frame, a signpost.
import { vn, hash2 } from './paint.js';
import { rng } from './sky.js';

const TAU = Math.PI * 2;
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// ---- sprites ----------------------------------------------------------------
function blade(ctx, x, base, h, lean, w, col) {
  ctx.fillStyle = col;
  ctx.beginPath();
  ctx.moveTo(x - w / 2, base);
  ctx.quadraticCurveTo(x - w * 0.3 + lean * 0.35, base - h * 0.62, x + lean, base - h);
  ctx.quadraticCurveTo(x + w * 0.45 + lean * 0.5, base - h * 0.55, x + w / 2, base);
  ctx.fill();
}
const GRASS = ['#3d8a5e', '#5fae5a', '#8fc65a', '#b8d66a', '#d3e67c'];
function tuft(seed, lush) {
  const W = 130, H = 160, cv = mk(W, H), ctx = cv.getContext('2d'), R = rng(seed), n = 10 + Math.floor(R() * 5);
  const blades = [];
  for (let i = 0; i < n; i++) {
    const x = W / 2 + (R() - 0.5) * 50, h = 62 + R() * 92;
    blades.push({ x, h, lean: (R() - 0.5) * 56 + (x - W / 2) * 0.9, w: 7 + R() * 6, c: R() });
  }
  blades.sort((a, b) => b.h - a.h);
  blades.forEach((b, i) => {
    const k = i / n; // tall ones at the back are darker
    const ci = Math.min(4, Math.max(0, Math.floor(k * 3.2 + b.c * 1.3 + (lush ? 0 : 0.8))));
    blade(ctx, b.x, H - 2 - (1 - k) * 16 * b.c, b.h, b.lean, b.w, GRASS[ci]);
  });
  return cv;
}
function stem(ctx, x0, y0, x1, y1, bend, col = '#4c9a58', w = 2.6) {
  ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo((x0 + x1) / 2 + bend, (y0 + y1) / 2, x1, y1); ctx.stroke();
}
function petals(ctx, x, y, n, rx, ry, col, rot = 0, squash = 0.8) {
  ctx.fillStyle = col;
  for (let i = 0; i < n; i++) {
    const a = rot + (i / n) * TAU;
    ctx.beginPath();
    ctx.ellipse(x + Math.cos(a) * rx * 0.78, y + Math.sin(a) * rx * 0.78 * squash, rx, ry, Math.atan2(Math.sin(a) * squash, Math.cos(a)), 0, TAU);
    ctx.fill();
  }
}
function flower(kind, seed) {
  const W = 84, H = 170, cv = mk(W, H), ctx = cv.getContext('2d'), R = rng(seed), base = H - 2;
  const heads = kind === 'poppy' ? 2 : kind === 'daisy' ? 2 + (R() > 0.5) : kind === 'gentian' ? 3 : 3;
  // a few blades at the foot
  for (let i = 0; i < 4; i++) blade(ctx, W / 2 + (R() - 0.5) * 30, base, 30 + R() * 40, (R() - 0.5) * 30, 6, GRASS[1 + Math.floor(R() * 2)]);
  for (let i = 0; i < heads; i++) {
    const tall = kind === 'gentian' ? 46 + R() * 30 : kind === 'buttercup' ? 70 + R() * 50 : 88 + R() * 62;
    const x = W / 2 + (R() - 0.5) * 44, y = base - tall, x0 = W / 2 + (R() - 0.5) * 12;
    stem(ctx, x0, base, x, y, (R() - 0.5) * 16);
    if (kind === 'poppy') {
      const r = 11 + R() * 4;
      petals(ctx, x, y, 4, r * 0.8, r * 0.72, '#d9321f', R() * 2, 0.8);
      petals(ctx, x - 1, y - 2, 4, r * 0.62, r * 0.5, '#f25232', 0.8 + R(), 0.75);
      ctx.fillStyle = '#ff8a5a'; ctx.beginPath(); ctx.ellipse(x - 3, y - 6, r * 0.5, r * 0.26, -0.3, 0, TAU); ctx.fill();
      ctx.fillStyle = '#33203a'; ctx.beginPath(); ctx.arc(x, y, 3.2, 0, TAU); ctx.fill();
    } else if (kind === 'daisy') {
      const r = 6 + R() * 2;
      petals(ctx, x, y, 11, r, r * 0.42, '#dfe5f6', R(), 0.72);
      petals(ctx, x, y - 1, 11, r * 0.92, r * 0.36, '#ffffff', R(), 0.72);
      ctx.fillStyle = '#f2b830'; ctx.beginPath(); ctx.ellipse(x, y - 1, 4.4, 3.4, 0, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffd95a'; ctx.beginPath(); ctx.ellipse(x - 1, y - 2, 2.4, 1.8, 0, 0, TAU); ctx.fill();
    } else if (kind === 'buttercup') {
      const r = 4.6 + R() * 1.5;
      petals(ctx, x, y, 5, r, r * 0.8, '#f2c21e', R(), 0.8);
      petals(ctx, x, y - 1, 5, r * 0.7, r * 0.55, '#ffe04a', R(), 0.8);
      ctx.fillStyle = '#e59a12'; ctx.beginPath(); ctx.arc(x, y, 2, 0, TAU); ctx.fill();
    } else if (kind === 'gentian') {
      // deep blue trumpet seen from the side, five-pointed mouth
      const r = 9 + R() * 3, tilt = (R() - 0.5) * 0.7;
      ctx.save(); ctx.translate(x, y); ctx.rotate(tilt);
      ctx.fillStyle = '#2b3fb8';
      ctx.beginPath(); ctx.moveTo(-3, 10); ctx.quadraticCurveTo(-r * 0.8, -2, -r, -r); ctx.lineTo(-r * 0.45, -r * 0.6); ctx.lineTo(0, -r * 1.15); ctx.lineTo(r * 0.45, -r * 0.6); ctx.lineTo(r, -r); ctx.quadraticCurveTo(r * 0.8, -2, 3, 10); ctx.fill();
      ctx.fillStyle = '#4a66e6';
      ctx.beginPath(); ctx.moveTo(-1, 8); ctx.quadraticCurveTo(-r * 0.3, 0, -r * 0.5, -r * 0.75); ctx.lineTo(0, -r * 1.1); ctx.lineTo(r * 0.2, -r * 0.6); ctx.quadraticCurveTo(r * 0.2, 0, 1, 8); ctx.fill();
      ctx.fillStyle = '#9fb6ff'; ctx.beginPath(); ctx.ellipse(0, -r * 0.72, 2.2, 1.3, 0, 0, TAU); ctx.fill();
      ctx.restore();
    } else {
      // clover / thrift: a pink ball
      const r = 6 + R() * 2;
      ctx.fillStyle = '#d65f9a'; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      ctx.fillStyle = '#f08fbc'; ctx.beginPath(); ctx.arc(x - 1.5, y - 2, r * 0.62, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffc4dc'; ctx.beginPath(); ctx.arc(x - 2.5, y - 3.2, r * 0.26, 0, TAU); ctx.fill();
    }
  }
  return cv;
}
function sheep(seed) {
  const W = 150, H = 110, cv = mk(W, H), ctx = cv.getContext('2d'), R = rng(seed);
  ctx.fillStyle = '#4b4152';
  for (const lx of [44, 56, 92, 104]) ctx.fillRect(lx, 70, 7, 32);
  const puff = (col, dy, k) => {
    ctx.fillStyle = col;
    for (let i = 0; i < 11; i++) { const t = i / 10, x = 38 + t * 76, r = (16 + 9 * Math.sin(Math.PI * t) + (hash2(i, seed) - 0.5) * 5) * k; ctx.beginPath(); ctx.arc(x, 58 + dy - Math.sin(Math.PI * t) * 6, r, 0, TAU); ctx.fill(); }
  };
  puff('#c3c9e6', 7, 1); puff('#fbf6e8', 0, 1); puff('#ffffff', -6, 0.62);
  // head down, grazing
  ctx.fillStyle = '#4b4152';
  ctx.beginPath(); ctx.ellipse(24, 80, 12, 9, 0.9, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(33, 68, 5, 9, -0.9, 0, TAU); ctx.fill();
  ctx.fillStyle = '#fbf6e8'; ctx.beginPath(); ctx.arc(34, 62, 9, 0, TAU); ctx.fill();
  if (R() > 2) ctx.fillRect(0, 0, 1, 1);
  return cv;
}
function cow(seed) {
  const W = 190, H = 124, cv = mk(W, H), ctx = cv.getContext('2d'), R = rng(seed);
  const body = R() > 0.45 ? '#b5683a' : '#8a5a44', dark = '#6d4030';
  ctx.fillStyle = dark;
  for (const lx of [58, 72, 128, 142]) ctx.fillRect(lx, 74, 9, 44);
  ctx.strokeStyle = dark; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(158, 44); ctx.quadraticCurveTo(170, 60, 164, 86); ctx.stroke();
  ctx.fillStyle = body;
  ctx.beginPath(); ctx.moveTo(52, 44); ctx.quadraticCurveTo(100, 30, 152, 40); ctx.quadraticCurveTo(166, 58, 156, 82); ctx.quadraticCurveTo(104, 96, 56, 84); ctx.quadraticCurveTo(44, 62, 52, 44); ctx.fill();
  // neck and head down in the grass
  ctx.beginPath(); ctx.moveTo(60, 44); ctx.quadraticCurveTo(36, 52, 26, 86); ctx.lineTo(44, 96); ctx.quadraticCurveTo(54, 74, 70, 70); ctx.fill();
  ctx.beginPath(); ctx.ellipse(30, 96, 15, 10, 0.5, 0, TAU); ctx.fill();
  ctx.fillStyle = '#f7ecd6';
  ctx.beginPath(); ctx.ellipse(104, 52, 22, 12, 0.2, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(140, 70, 12, 9, -0.3, 0, TAU); ctx.fill();
  ctx.beginPath(); ctx.ellipse(22, 100, 8, 6, 0.5, 0, TAU); ctx.fill();
  ctx.fillStyle = 'rgba(70,60,130,0.28)';
  ctx.beginPath(); ctx.moveTo(56, 84); ctx.quadraticCurveTo(104, 96, 156, 82); ctx.quadraticCurveTo(150, 70, 104, 78); ctx.quadraticCurveTo(70, 80, 56, 72); ctx.fill();
  return cv;
}
function firTree(seed) {
  const W = 320, H = 700, cv = mk(W, H), ctx = cv.getContext('2d'), R = rng(seed);
  ctx.fillStyle = '#5a4034'; ctx.fillRect(W / 2 - 9, H - 120, 18, 120);
  const tiers = 15;
  for (let pass = 0; pass < 3; pass++)
    for (let i = tiers - 1; i >= 0; i--) {
      const t = i / (tiers - 1), y = 26 + (1 - t) * 0 + t * (H - 150), half = 14 + Math.pow(t, 0.85) * (W / 2 - 22), drop = 34 + t * 34;
      const cx = W / 2 + (hash2(i, seed) - 0.5) * 10;
      if (pass === 0) {
        ctx.fillStyle = '#1b4a44';
        ctx.beginPath(); ctx.moveTo(cx, y - drop * 0.9);
        ctx.quadraticCurveTo(cx + half * 0.5, y, cx + half, y + drop * (0.75 + hash2(i, 3) * 0.3));
        ctx.quadraticCurveTo(cx + half * 0.3, y + drop * 0.55, cx, y + drop * 0.72);
        ctx.quadraticCurveTo(cx - half * 0.3, y + drop * 0.55, cx - half, y + drop * (0.75 + hash2(i, 4) * 0.3));
        ctx.quadraticCurveTo(cx - half * 0.5, y, cx, y - drop * 0.9); ctx.fill();
      } else if (pass === 1) {
        // mid green on the sunny (right) side
        ctx.fillStyle = '#2c6c50';
        ctx.beginPath(); ctx.moveTo(cx + 2, y - drop * 0.8);
        ctx.quadraticCurveTo(cx + half * 0.5, y - 4, cx + half * 0.94, y + drop * 0.62);
        ctx.quadraticCurveTo(cx + half * 0.4, y + drop * 0.32, cx + half * 0.1, y + drop * 0.42); ctx.fill();
      } else {
        ctx.fillStyle = '#4f9460';
        ctx.beginPath(); ctx.moveTo(cx + half * 0.28, y - drop * 0.32);
        ctx.quadraticCurveTo(cx + half * 0.62, y + 2, cx + half * 0.9, y + drop * 0.5);
        ctx.quadraticCurveTo(cx + half * 0.55, y + drop * 0.2, cx + half * 0.34, y + drop * 0.14); ctx.fill();
      }
    }
  if (R() > 2) ctx.fillRect(0, 0, 1, 1);
  return cv;
}
function fence(seed) {
  const W = 1100, H = 110, cv = mk(W, H), ctx = cv.getContext('2d'), R = rng(seed), n = 12, step = (W - 40) / (n - 1);
  const top = [];
  for (let i = 0; i < n; i++) top.push(18 + R() * 10);
  ctx.lineCap = 'round';
  for (const [dy, col, lw] of [[20, '#7b5a48', 9], [50, '#7b5a48', 9], [18, '#b48a62', 5], [48, '#b48a62', 5]]) {
    ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath();
    for (let i = 0; i < n; i++) { const x = 20 + i * step, y = top[i] + dy; if (!i) ctx.moveTo(x, y); else ctx.quadraticCurveTo(x - step / 2, (top[i - 1] + top[i]) / 2 + dy + 5, x, y); }
    ctx.stroke();
  }
  for (let i = 0; i < n; i++) {
    const x = 20 + i * step, lean = (R() - 0.5) * 8;
    ctx.fillStyle = '#6d4e40'; ctx.beginPath(); ctx.moveTo(x - 8, H); ctx.lineTo(x - 7 + lean, top[i]); ctx.lineTo(x + 7 + lean, top[i] - 4); ctx.lineTo(x + 8, H); ctx.fill();
    ctx.fillStyle = '#c59a6e'; ctx.beginPath(); ctx.moveTo(x + 1, H); ctx.lineTo(x + 2 + lean, top[i] - 1); ctx.lineTo(x + 7 + lean, top[i] - 4); ctx.lineTo(x + 8, H); ctx.fill();
  }
  return cv;
}
function signpost() {
  const W = 230, H = 360, cv = mk(W, H), ctx = cv.getContext('2d');
  ctx.fillStyle = '#6d4e40'; ctx.fillRect(W / 2 - 9, 26, 18, H - 26);
  ctx.fillStyle = '#b48a62'; ctx.fillRect(W / 2 + 1, 26, 8, H - 26);
  const board = (y, dir, len, col) => {
    const x0 = W / 2 - dir * 22, x1 = W / 2 + dir * len, tip = x1 + dir * 22;
    ctx.fillStyle = '#7b5a48'; ctx.beginPath(); ctx.moveTo(x0, y + 4); ctx.lineTo(x1, y + 4); ctx.lineTo(tip, y + 24); ctx.lineTo(x1, y + 44); ctx.lineTo(x0, y + 44); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.lineTo(tip, y + 19); ctx.lineTo(x1, y + 38); ctx.lineTo(x0, y + 38); ctx.fill();
    ctx.strokeStyle = 'rgba(80,55,40,0.75)'; ctx.lineWidth = 3.4; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(Math.min(x0, x1) + 14, y + 14); ctx.lineTo(Math.max(x0, x1) - 12, y + 14); ctx.moveTo(Math.min(x0, x1) + 14, y + 25); ctx.lineTo(Math.max(x0, x1) - 34, y + 25); ctx.stroke();
  };
  board(40, 1, 78, '#f1dfb4'); board(92, -1, 84, '#ecd5a4'); board(144, 1, 62, '#f1dfb4');
  return cv;
}

// ---- the meadow -------------------------------------------------------------
export const RIM_UP = 1.5, GROUND_DEPTH = 29; // the ground texture spans rim+1.5° … rim−29°
const GP = 1536 / 90; // ground texture px per degree; the texture repeats every 90°

/** Elevation (deg) of the meadow's far edge at azimuth az; 90°-periodic. */
function rimAt(az, ph) {
  const a = (az * Math.PI) / 180;
  return 0.62 * Math.sin(4 * a + ph) + 0.34 * Math.sin(12 * a + ph * 2.3) + 0.16 * Math.sin(28 * a + ph * 4.1);
}

export function makeMeadow(seed, V, flora, herd, rimEl) {
  const R = rng(seed * 31 + 3), ph = R() * 6;
  const rim = (az) => rimEl + rimAt(az, ph);
  const RIM_TOP = rimEl + RIM_UP, GROUND_BOT = rimEl - GROUND_DEPTH;
  const tufts = [], lushT = [];
  for (let i = 0; i < 6; i++) { tufts.push(tuft(seed * 7 + i, false)); lushT.push(tuft(seed * 7 + 50 + i, true)); }
  const kinds = ['poppy', 'daisy', 'buttercup', 'gentian', 'pink'];
  const flowers = {};
  for (const k of kinds) flowers[k] = [flower(k, seed + 11), flower(k, seed + 12), flower(k, seed + 13)];
  const pick = (h) => { let acc = 0; for (const k of kinds) { acc += flora[k] || 0; if (h < acc) return k; } return null; };

  // ---- ground texture -----------------------------------------------------
  const GW = 1536, GH = Math.ceil((RIM_TOP - GROUND_BOT) * GP * V), ground = mk(GW, GH), g = ground.getContext('2d');
  {
    const img = g.createImageData(GW, GH), D = img.data, far = [190, 220, 108], mid = [150, 205, 92], near = [104, 176, 80], sh = [86, 156, 100];
    const KX = 256 / GW;
    for (let x = 0; x < GW; x++) {
      const yr = (RIM_TOP - rim(x / GP)) * GP * V;
      for (let y = Math.max(0, Math.floor(yr) - 1); y < GH; y++) {
        const t = Math.min(1, (y - yr) / (GH * 0.62)), o = (y * GW + x) * 4;
        const n = vn(x * KX * 5, y * 0.012 + 3), n2 = vn(x * KX * 14 + 40, y * 0.05), n3 = vn(x * KX * 40, y * 0.5);
        let c0, c1, c2;
        if (t < 0.4) { const k = t / 0.4; c0 = far[0] + (mid[0] - far[0]) * k; c1 = far[1] + (mid[1] - far[1]) * k; c2 = far[2] + (mid[2] - far[2]) * k; }
        else { const k = (t - 0.4) / 0.6; c0 = mid[0] + (near[0] - mid[0]) * k; c1 = mid[1] + (near[1] - mid[1]) * k; c2 = mid[2] + (near[2] - mid[2]) * k; }
        // broad darker swathes, like wind on tall grass, in flat steps
        const sw = n * 0.7 + n2 * 0.3;
        if (sw < 0.4) { c0 += (sh[0] - c0) * 0.5; c1 += (sh[1] - c1) * 0.5; c2 += (sh[2] - c2) * 0.5; }
        else if (sw > 0.63) { c0 = c0 * 1.045 + 4; c1 = c1 * 1.045 + 4; c2 = c2 * 1.045 + 4; }
        const m = n3 > 0.62 ? 1.03 : n3 < 0.34 ? 0.97 : 1;
        D[o] = c0 * m; D[o + 1] = c1 * m; D[o + 2] = c2 * m;
        D[o + 3] = y < yr ? 0 : y < yr + 1 ? 255 * (1 - (yr - Math.floor(yr))) : 255;
      }
    }
    g.putImageData(img, 0, 0);
    // dabs: grass ticks and far flowers, growing towards you
    const dabs = ['#ffffff', '#ffffff', '#ffe14d', '#ffe14d', '#f2603a', '#5a78ee', '#f08fbc'];
    for (let i = 0; i < 5200; i++) {
      const x = R() * GW, yr = (RIM_TOP - rim(x / GP)) * GP * V, t = Math.pow(R(), 1.5), y = yr + 3 + t * (GH - yr - 3), s = 1 + t * 5;
      const patch = vn(x * (256 / GW) * 9 + 7, y * 0.02);
      for (const xx of [x, x - GW, x + GW]) {
        if (i % 3 === 0 && patch > 0.42) {
          g.fillStyle = dabs[Math.floor(R() * dabs.length)];
          g.beginPath(); g.ellipse(xx, y, s * 1.15, s * 0.8, 0, 0, TAU); g.fill();
        } else {
          g.strokeStyle = R() > 0.5 ? 'rgba(215,235,130,0.75)' : 'rgba(70,140,90,0.55)'; g.lineWidth = 0.8 + s * 0.45; g.lineCap = 'round';
          g.beginPath(); g.moveTo(xx, y); g.lineTo(xx + (R() - 0.5) * s * 2, y - s * 3.2); g.stroke();
        }
      }
    }
    // a fringe of small tufts and flowers along the far edge
    for (let i = 0; i < 230; i++) {
      const az = (i + R() * 0.8) * (90 / 230), x = az * GP, y = (RIM_TOP - rim(az)) * GP * V + 4 + R() * 26, k = pick(R() * 1.6);
      const sp = k ? flowers[k][i % 3] : tufts[i % 6], w = (k ? 1.1 : 1.9) * GP * (0.8 + R() * 0.5), h = (w * sp.height) / sp.width;
      for (const xx of [x, x - GW, x + GW]) g.drawImage(sp, xx - w / 2, y - h, w, h);
    }
  }

  // ---- things standing in the meadow ---------------------------------------
  // rows of grass and flowers; f = how far down between the meadow's edge and
  // the bottom of the frame they stand, sizes in degrees of azimuth
  const rows = [
    { step: 1.15, f: 0.2, jit: 0.9, tw: [2.6, 3.8], fw: [1.6, 2.3], par: 0.9, fl: 0.42, lush: false, sway: 0.7 },
    { step: 1.7, f: 0.52, jit: 1.2, tw: [5.5, 8], fw: [3.2, 4.6], par: 1.5, fl: 0.46, lush: true, sway: 1.0 },
    { step: 2.6, f: 1.06, jit: 1.6, tw: [13, 19], fw: [7.5, 10], par: 2.6, fl: 0.48, lush: true, sway: 1.25 },
  ];
  const sheepS = [sheep(seed + 1), sheep(seed + 2)], cowS = [cow(seed + 3), cow(seed + 4)];
  const fir = firTree(seed + 5), fen = fence(seed + 6), sign = signpost();
  const animals = [];
  {
    const n = herd.n, c0 = herd.az;
    for (let i = 0; i < n; i++) {
      const az = c0 + (i - (n - 1) / 2) * 7.5 + (R() - 0.5) * 5, depth = R();
      animals.push({ sp: (herd.kind === 'cow' ? cowS : sheepS)[i % 2], az, el: -0.75 - depth * 1.5, wd: (herd.kind === 'cow' ? 4.4 : 3.1) * (0.8 + depth * 0.5), flip: R() > 0.5 });
    }
    animals.sort((a, b) => b.el - a.el);
  }

  const wrap = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
  /**
   * cam: { W, H, az, ppd, V, y0 (screen y of elevation 0), hx (sway px) }
   * props: { firs: [az…], fence: az, sign: az }
   */
  function draw(ctx, cam, t, props, reduce) {
    const { W, H, az, ppd, y0 } = cam, pv = ppd * V, half = W / ppd / 2;
    const X = (a) => W / 2 + wrap(a - az) * ppd, Y = (e) => y0 - e * pv;
    // ground
    {
      const pw = 90 * ppd, yt = Math.round(Y(RIM_TOP)), yb = Math.round(Y(GROUND_BOT)), ox = cam.hx * 0.5;
      if (yt < H) {
        const first = Math.floor((az - half - 2) / 90), last = Math.floor((az + half + 2) / 90);
        for (let k = first; k <= last; k++) {
          const xa = Math.round(W / 2 + (k * 90 - az) * ppd + ox), xb = Math.round(W / 2 + ((k + 1) * 90 - az) * ppd + ox);
          ctx.drawImage(ground, 0, 0, GW, GH, xa, yt, xb - xa, yb - yt);
        }
        if (yb < H) { ctx.fillStyle = '#68b050'; ctx.fillRect(0, yb - 1, W, H - yb + 1); }
      }
    }
    const put = (sp, a, e, wd, par, k, flip) => {
      const x = X(a) + cam.hx * par, w = wd * ppd, s = w / sp.width, h = sp.height * s, y = Y(e);
      if (x < -w || x > W + w || y - h > H || y < -h) return;
      ctx.setTransform(flip ? -s : s, 0, -k * s, s, x, y);
      ctx.drawImage(sp, -sp.width / 2, -sp.height);
    };
    // animals, fence, signpost, firs
    for (const a of animals) put(a.sp, a.az, rim(a.az) + a.el, a.wd, 0.6, 0, a.flip);
    if (props.fence != null) {
      const wd = 34, fa = props.fence;
      const x = X(fa) + cam.hx * 0.7, w = wd * ppd, s = w / fen.width;
      if (x > -w && x < W + w) { ctx.setTransform(s, 0, 0, s, x, Y(rim(fa) - 1.5)); ctx.drawImage(fen, -fen.width / 2, -fen.height); }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    const span = Math.min(-4, cam.bottomEl - rimEl), sk = cam.sizeK;
    for (let ri = 0; ri < rows.length; ri++) {
      const r = rows[ri], rowEl = rimEl + span * r.f;
      if (ri === 1) {
        if (props.sign != null) put(sign, props.sign, rimEl + span * 0.42, 10 * sk, 1.3, 0.006 * Math.sin(t * 0.9), false);
        for (const fa of props.firs) put(fir, fa, rimEl + span * 0.36, 23 * sk, 1.2, 0.012 * Math.sin(t * 0.8 + fa), false);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
      }
      const i0 = Math.floor((az - half - 12) / r.step), i1 = Math.ceil((az + half + 12) / r.step), n = Math.round(360 / r.step);
      for (let i = i0; i <= i1; i++) {
        const j = ((i % n) + n) % n, h1 = hash2(j, ri * 17 + seed), h2 = hash2(j, ri * 17 + seed + 1), h3 = hash2(j, ri * 17 + seed + 2);
        const a = (j + h1 * r.jit) * r.step, isF = h2 < r.fl, k = isF ? pick(h3) : null;
        const sp = k ? flowers[k][j % 3] : (r.lush ? lushT : tufts)[j % 6];
        const wd = (k ? r.fw[0] + h1 * (r.fw[1] - r.fw[0]) : r.tw[0] + h3 * (r.tw[1] - r.tw[0])) * sk;
        const wind = reduce ? 0 : (0.07 * Math.sin(t * 1.25 + a * 0.21) + 0.035 * Math.sin(t * 2.3 + a * 0.83 + h1 * 6)) * r.sway * (k ? 1.25 : 1);
        put(sp, a, rowEl + (ri === 0 ? rim(a) - rimEl : 0) + h2 * span * 0.07, wd, r.par, wind, h3 > 0.5);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0);
    }
  }
  /** Screen rect of the in-scene signpost (for taps). */
  function signRect(cam, props) {
    if (props.sign == null) return null;
    const x = cam.W / 2 + wrap(props.sign - cam.az) * cam.ppd + cam.hx * 1.3, w = 10 * cam.sizeK * cam.ppd, h = (w * sign.height) / sign.width, y = cam.y0 - (rimEl + Math.min(-4, cam.bottomEl - rimEl) * 0.42) * cam.ppd * V;
    return { x: x - w / 2, y: y - h, w, h };
  }
  return { draw, rim, signRect, bottom: GROUND_BOT };
}
