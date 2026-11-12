// «Ceres» — the things a child draws: houses, churches, firs, cows, sheep, the sun…
// Every function draws with the sketch engine in world units; (x, y) is the foot of the thing.
import { layout, drawText } from './font.js';

const TAU = Math.PI * 2;
export const C = {
  ink: '#3b3247', sky: '#4a9be8', sky2: '#7dbcf2', sun: '#ffd21f', orange: '#ff9a1f',
  lime: '#c3dc6a', green: '#8fc65a', fresh: '#5fae5a', fir: '#2f6b4f', firDark: '#1f5546', olive: '#b9c46a',
  yellow: '#f6d544', wheat: '#eab543', ochre: '#d9953a', red: '#e2452e', poppy: '#e8372c', brown: '#8a5a3a',
  rock: '#9189bd', rock2: '#a79bd0', rockDark: '#6a62a2', lilac: '#b9a9dc', violet: '#7a5fb0', river: '#2f7fd8', water: '#6fb4ee',
  pink: '#f48fb1', cream: '#f6e3b4', peach: '#f7c9a0', white: '#ffffff', grey: '#8c8aa0', black: '#2b2530', far: '#a9b6e2',
};
// outline strokes are tagged so the opening can draw them first
const OL = (sk, pts, col, w, o) => { sk.tag = 1; sk.line(pts, col, w, o); sk.tag = 0; };

export function house(sk, x, y, s, wall, roof, chimney) {
  const h = s * 0.6, rh = s * 0.52, ov = s * 0.14, lean = (sk.R() - 0.5) * s * 0.12, x0 = x - s / 2, x1 = x + s / 2, yt = y - h;
  const ax = x + lean + (sk.R() - 0.5) * s * 0.14, pw = Math.max(0.5, s * 0.075), px = s * sk.zoom;
  const body = [x0, y, x0 + lean, yt, x1 + lean, yt, x1, y];
  const rf = [x0 + lean - ov, yt + 0.1, ax, yt - rh, x1 + lean + ov, yt + 0.1];
  sk.erase([x0 - 0.3, y + 0.3, x0 + lean - ov - 0.3, yt + 0.3, ax, yt - rh - 0.5, x1 + lean + ov + 0.3, yt + 0.3, x1 + 0.3, y + 0.3]);
  if (wall) sk.fill(body, wall, { ang: 1.25, gap: s * 0.17, w: s * 0.13, kind: 's', alpha: 0.9 });
  sk.fill(rf, roof, { ang: -0.95 + sk.R() * 0.5, gap: Math.max(0.55, s * 0.12), w: Math.max(0.8, s * 0.15), over: s * 0.05, chunk: 9 });
  if (chimney) {
    const cx = ax + s * 0.2, cy = yt - rh * 0.55;
    OL(sk, [cx, cy + s * 0.12, cx, cy - s * 0.16, cx + s * 0.13, cy - s * 0.16, cx + s * 0.13, cy + s * 0.2], C.ink, pw, { passes: 1, over: 0.4 });
  }
  if (px > 11) {
    sk.sub(1);
    const dx = x - s * 0.3 + sk.R() * s * 0.1, dw = s * 0.2, dh = h * 0.6;
    sk.fill([dx, y, dx, y - dh, dx + dw, y - dh, dx + dw, y], C.brown, { ang: 1.57, gap: s * 0.06, w: s * 0.07, over: 0, chunk: 9 });
    OL(sk, [dx, y, dx, y - dh, dx + dw, y - dh, dx + dw, y], C.ink, pw * 0.7, { passes: 1, over: 0.3 });
    const wx = x + s * 0.1, wy = yt + h * 0.22, ws = s * 0.21;
    sk.fill([wx, wy, wx + ws, wy, wx + ws, wy + ws, wx, wy + ws], C.sky2, { ang: 0.6, gap: s * 0.06, w: s * 0.06, over: 0, chunk: 9 });
    OL(sk, [wx, wy, wx + ws, wy, wx + ws, wy + ws, wx, wy + ws], C.ink, pw * 0.7, { passes: 1, close: true, over: 0.3 });
    if (px > 22) { OL(sk, [wx + ws / 2, wy, wx + ws / 2, wy + ws], C.ink, pw * 0.5, { passes: 1, over: 0.2 }); OL(sk, [wx, wy + ws / 2, wx + ws, wy + ws / 2], C.ink, pw * 0.5, { passes: 1, over: 0.2 }); }
    if (px > 30) sk.dots([dx + dw * 0.75, y - dh * 0.45], C.sun, s * 0.022, { kind: 'p' });
  }
  sk.sub(2);
  OL(sk, body, C.ink, pw, { passes: 2, over: 0.8 });
  OL(sk, rf, C.ink, pw, { passes: 2, close: true, over: 0.9 });
}

export function church(sk, x, y, s) {
  // nave to the right, bell tower to the left
  const tw = s * 0.44, th = s * 1.45, tx = x - s * 0.62, pw = Math.max(0.55, s * 0.07), px = s * sk.zoom;
  house(sk, x + s * 0.18, y, s * 1.05, C.cream, C.brown, false);
  sk.sub(7);
  const t0 = tx - tw / 2, t1 = tx + tw / 2, lean = (sk.R() - 0.5) * s * 0.1, top = y - th;
  const tower = [t0, y, t0 + lean, top, t1 + lean, top, t1, y];
  const cap = [t0 + lean - s * 0.07, top, tx + lean, top - s * 0.5, t1 + lean + s * 0.07, top];
  sk.erase([t0 - 0.3, y + 0.3, t0 + lean - s * 0.1, top, tx + lean, top - s * 0.55, t1 + lean + s * 0.1, top, t1 + 0.3, y + 0.3]);
  sk.fill(tower, C.peach, { ang: 1.45, gap: s * 0.15, w: s * 0.12, kind: 's' });
  sk.fill(cap, C.red, { ang: -0.8, gap: Math.max(0.55, s * 0.1), w: Math.max(0.8, s * 0.13), over: s * 0.04, chunk: 9 });
  // belfry opening
  const by = top + s * 0.2, bw = tw * 0.36;
  sk.fill([tx + lean - bw / 2, by + s * 0.26, tx + lean - bw / 2, by + s * 0.04, tx + lean, by - s * 0.02, tx + lean + bw / 2, by + s * 0.04, tx + lean + bw / 2, by + s * 0.26], C.ink, { ang: 1.5, gap: s * 0.06, w: s * 0.07, over: 0, kind: 'p', chunk: 9 });
  if (px > 16) sk.dots([tx + lean, by + s * 0.17], C.sun, s * 0.05, { kind: 'p', jit: 0 });
  OL(sk, tower, C.ink, pw, { passes: 2, over: 0.8 });
  OL(sk, cap, C.ink, pw, { passes: 2, close: true, over: 0.8 });
  // cross
  const cy = top - s * 0.5;
  OL(sk, [tx + lean, cy + s * 0.02, tx + lean, cy - s * 0.3], C.ink, pw, { passes: 1, over: 0.3 });
  OL(sk, [tx + lean - s * 0.09, cy - s * 0.2, tx + lean + s * 0.09, cy - s * 0.2], C.ink, pw, { passes: 1, over: 0.3 });
}

export function tower(sk, x, y, s) { // a round castle tower with battlements
  const w = s * 0.55, h = s * 1.15, x0 = x - w / 2, x1 = x + w / 2, t = y - h, pw = Math.max(0.55, s * 0.07), m = w / 5;
  const body = [x0, y, x0, t, x0 + m, t, x0 + m, t + m, x0 + 2 * m, t + m, x0 + 2 * m, t, x0 + 3 * m, t, x0 + 3 * m, t + m, x0 + 4 * m, t + m, x0 + 4 * m, t, x1, t, x1, y];
  sk.erase(body);
  sk.fill(body, C.grey, { ang: 1.3, gap: s * 0.13, w: s * 0.11, kind: 's' });
  OL(sk, body, C.ink, pw, { passes: 2, over: 0.6, wob: s * 0.02 });
  sk.fill([x - s * 0.07, y, x - s * 0.07, y - s * 0.3, x + s * 0.07, y - s * 0.3, x + s * 0.07, y], C.ink, { ang: 1.5, gap: s * 0.05, w: s * 0.06, over: 0, kind: 'p' });
}

export function fir(sk, x, y, s, col, hi) {
  const px = s * sk.zoom, lean = (sk.R() - 0.5) * s * 0.16;
  sk.line([x, y, x + lean * 0.3, y - s * 0.3], C.brown, Math.max(0.6, s * 0.1), { passes: 1, kind: 'c', over: 0.2 });
  const n = 5, pts = [x + lean, y - s];
  const side = sk.R() < 0.5 ? 1 : -1;
  for (let i = 1; i <= n; i++) {
    const t = i / n, hw = (0.1 + 0.36 * t) * s;
    pts.push(x + lean * (1 - t) + side * (i % 2 ? hw : -hw), y - s + t * s * 0.82);
  }
  sk.line(pts, col, Math.max(0.9, s * 0.2), { passes: 2, kind: 'c', wob: s * 0.05, over: 0.25, alpha: 0.95, seg: 99 });
  if (hi && px > 9) { sk.sub(1); sk.line([x + lean + s * 0.05, y - s * 0.8, x + s * 0.2, y - s * 0.5, x + s * 0.1, y - s * 0.45, x + s * 0.3, y - s * 0.22], hi, Math.max(0.6, s * 0.09), { passes: 1, kind: 'c', alpha: 0.8, seg: 99 }); }
  if (px > 13) { sk.sub(2); OL(sk, [x - s * 0.44, y - s * 0.16, x + lean, y - s * 1.02, x + s * 0.44, y - s * 0.16], C.firDark, Math.max(0.35, s * 0.045), { passes: 1, close: true, over: 0.6, wob: s * 0.035 }); }
}

export function tree(sk, x, y, s, col, apples) { // lollipop tree
  const px = s * sk.zoom, r = s * 0.36, cx = x + (sk.R() - 0.5) * s * 0.1, cy = y - s * 0.66;
  sk.line([x, y, cx, cy], C.brown, Math.max(0.6, s * 0.11), { passes: 2, kind: 'c', over: 0.2 });
  sk.spiral(cx, cy, r, 2.6, col, Math.max(0.9, s * 0.17), { squash: 0.92, wob: r * 0.1 });
  if (px > 9) { sk.sub(1); sk.tag = 1; sk.line(sk.ell(cx, cy, r * 1.08, r * 1.02, 9, 0.07), C.fir, Math.max(0.4, s * 0.05), { passes: 1, close: true, smooth: true, over: 0.6 }); sk.tag = 0; }
  if (apples && px > 14) { sk.sub(2); sk.dots([cx - r * 0.4, cy - r * 0.1, cx + r * 0.35, cy + r * 0.3, cx + r * 0.1, cy - r * 0.45], C.poppy, s * 0.05, { jit: r * 0.12 }); }
}

export function cow(sk, x, y, s, dir, spot) {
  const px = s * sk.zoom, pw = Math.max(0.45, s * 0.06), d = dir, bx0 = x - s * 0.42, bx1 = x + s * 0.42, by0 = y - s * 0.62, by1 = y - s * 0.24;
  const body = [bx0, by1, bx0 - s * 0.02, by0 + s * 0.05, bx0 + s * 0.1, by0, bx1 - s * 0.1, by0 - s * 0.02, bx1 + s * 0.02, by0 + s * 0.06, bx1, by1];
  const hx = x + d * s * 0.5, hy = by0 + s * 0.02;
  sk.erase([bx0 - 0.4, y + 0.2, bx0 - 0.5, by0 - 0.4, bx1 + 0.5, by0 - 0.4, bx1 + 0.4, y + 0.2]);
  // legs
  for (const lx of [-0.34, -0.22, 0.22, 0.34]) OL(sk, [x + lx * s, by1 - 0.2, x + lx * s + (sk.R() - 0.5) * s * 0.05, y], C.ink, pw * 1.1, { passes: 1, over: 0.2 });
  // spots
  sk.fill(sk.ell(x - d * s * 0.16, by0 + s * 0.15, s * 0.13, s * 0.1, 7, 0.2), spot, { ang: 0.4, gap: s * 0.06, w: s * 0.08, over: 0.1, chunk: 9, kind: 'c' });
  sk.fill(sk.ell(x + d * s * 0.2, by0 + s * 0.24, s * 0.1, s * 0.08, 7, 0.2), spot, { ang: 1.1, gap: s * 0.06, w: s * 0.08, over: 0.1, chunk: 9, kind: 'c' });
  OL(sk, body, C.ink, pw, { passes: 2, close: true, over: 0.5, wob: s * 0.025 });
  // head
  const head = sk.ell(hx, hy, s * 0.13, s * 0.16, 8, 0.06);
  sk.erase(head);
  OL(sk, head, C.ink, pw, { passes: 1, close: true, smooth: true, over: 0.4 });
  sk.dots([hx + d * s * 0.02, hy + s * 0.1], C.pink, s * 0.055, { jit: 0 });
  OL(sk, [hx - s * 0.1, hy - s * 0.13, hx - s * 0.16, hy - s * 0.24], C.ink, pw, { passes: 1, over: 0.2 });
  OL(sk, [hx + s * 0.1, hy - s * 0.13, hx + s * 0.16, hy - s * 0.24], C.ink, pw, { passes: 1, over: 0.2 });
  // tail
  OL(sk, [x - d * s * 0.42, by0 + s * 0.06, x - d * s * 0.54, by0 + s * 0.2, x - d * s * 0.5, by1 + s * 0.04], C.ink, pw, { passes: 1, smooth: true, over: 0.3 });
  if (px > 12) { sk.sub(1); sk.dots([hx - s * 0.05, hy - s * 0.03, hx + s * 0.05, hy - s * 0.03], C.ink, s * 0.022, { kind: 'p', jit: 0 }); sk.dots([x + d * s * 0.05, by1 + s * 0.03], C.pink, s * 0.05, { jit: 0 }); }
}

export function sheep(sk, x, y, s, dir, hop) {
  const pw = Math.max(0.45, s * 0.07), cy = y - s * 0.42 - (hop || 0), hx = x + dir * s * 0.4;
  sk.erase(sk.ell(x, cy, s * 0.42, s * 0.3, 9, 0.05));
  OL(sk, [x - s * 0.18, cy + s * 0.2, x - s * 0.19, y - (hop || 0) * 0.5], C.black, pw, { passes: 1, over: 0.2 });
  OL(sk, [x + s * 0.16, cy + s * 0.2, x + s * 0.18, y - (hop || 0) * 0.5], C.black, pw, { passes: 1, over: 0.2 });
  sk.tag = 1; sk.spiral(x, cy, s * 0.36, 2.4, C.grey, pw * 1.1, { squash: 0.72, kind: 'p', wob: s * 0.04, passes: 1 }); sk.tag = 0;
  sk.dots([hx, cy - s * 0.04], C.black, s * 0.12, { jit: 0, kind: 'p' });
}

export function dog(sk, x, y, s, dir) {
  const pw = Math.max(0.5, s * 0.09);
  sk.line([x - s * 0.3, y - s * 0.36, x + s * 0.3, y - s * 0.36], C.brown, s * 0.3, { passes: 1, kind: 'c', over: 0.1 });
  sk.dots([x + dir * s * 0.42, y - s * 0.55], C.brown, s * 0.15, { jit: 0 });
  OL(sk, [x - s * 0.24, y - s * 0.3, x - s * 0.26, y], C.ink, pw, { passes: 1, over: 0.2 });
  OL(sk, [x + s * 0.24, y - s * 0.3, x + s * 0.26, y], C.ink, pw, { passes: 1, over: 0.2 });
  OL(sk, [x - dir * s * 0.32, y - s * 0.42, x - dir * s * 0.5, y - s * 0.72], C.ink, pw, { passes: 1, over: 0.2 });
  OL(sk, [x + dir * s * 0.36, y - s * 0.68, x + dir * s * 0.3, y - s * 0.82], C.ink, pw, { passes: 1, over: 0.2 });
}

export function bale(sk, x, y, s) {
  const r = s * 0.5, cy = y - r;
  sk.erase(sk.ell(x, cy, r, r, 9, 0.03));
  sk.spiral(x, cy, r * 0.95, 3, C.wheat, Math.max(0.8, s * 0.16), { wob: r * 0.06 });
  if (s * sk.zoom > 8) { sk.sub(1); sk.tag = 1; sk.line(sk.ell(x, cy, r, r, 9, 0.05), C.ochre, Math.max(0.4, s * 0.07), { passes: 1, close: true, smooth: true, over: 0.5 }); sk.tag = 0; }
}

// a proper flower with stem and petals; kind: 0 daisy, 1 poppy, 2 tulip-ish bell
export function flower(sk, x, y, s, kind, col) {
  const pw = Math.max(0.4, s * 0.07), hx = x + (sk.R() - 0.5) * s * 0.3, hy = y - s * 0.72, r = s * 0.26;
  sk.line([x, y, (x + hx) / 2 + (sk.R() - 0.5) * s * 0.2, (y + hy) / 2, hx, hy], C.fresh, Math.max(0.6, s * 0.09), { passes: 1, smooth: true, kind: 'c', over: 0.1 });
  sk.line([x + s * 0.02, y - s * 0.25, x + s * 0.24, y - s * 0.42], C.fresh, Math.max(0.6, s * 0.1), { passes: 1, kind: 'c', over: 0.2 });
  if (kind === 1) {
    sk.spiral(hx, hy, r * 1.05, 2.2, col, Math.max(0.8, s * 0.17), { wob: r * 0.12 });
    sk.dots([hx, hy], C.black, s * 0.07, { jit: 0, kind: 'p' });
  } else if (kind === 2) {
    sk.fill([hx - r * 0.8, hy + r * 0.6, hx - r * 0.9, hy - r * 0.7, hx - r * 0.3, hy - r * 0.2, hx, hy - r * 0.9, hx + r * 0.3, hy - r * 0.2, hx + r * 0.9, hy - r * 0.7, hx + r * 0.8, hy + r * 0.6], col, { ang: 1.4, gap: s * 0.09, w: s * 0.12, over: 0.1, chunk: 9 });
  } else {
    const n = 7, ph = sk.R() * TAU;
    for (let i = 0; i < n; i++) {
      const a = ph + (i / n) * TAU;
      sk.line([hx + Math.cos(a) * r * 0.25, hy + Math.sin(a) * r * 0.25, hx + Math.cos(a) * r * 1.15, hy + Math.sin(a) * r * 1.15], col, Math.max(0.7, s * 0.15), { passes: 1, kind: 'w', over: 0.15, wob: s * 0.02 });
    }
    if (s * sk.zoom > 10 && col === C.white) { sk.tag = 1; sk.line(sk.ell(hx, hy, r * 1.3, r * 1.3, 8, 0.1), C.grey, pw * 0.6, { passes: 1, close: true, smooth: true, alpha: 0.6 }); sk.tag = 0; }
    sk.dots([hx, hy], C.sun, s * 0.1, { jit: 0 });
  }
}

export function butterfly(sk, x, y, s, col, f) {
  const w = s * (0.25 + 0.3 * f), pw = Math.max(0.4, s * 0.07);
  sk.fill(sk.ell(x - w * 0.9, y - s * 0.1, w, s * 0.36, 7, 0.1), col, { ang: 0.5, gap: s * 0.11, w: s * 0.12, over: 0.1, chunk: 9 });
  sk.fill(sk.ell(x + w * 0.9, y - s * 0.1, w, s * 0.36, 7, 0.1), col, { ang: -0.5, gap: s * 0.11, w: s * 0.12, over: 0.1, chunk: 9 });
  sk.line([x, y - s * 0.34, x, y + s * 0.3], C.ink, pw * 1.3, { passes: 1, over: 0.2 });
  sk.line([x, y - s * 0.34, x - s * 0.14, y - s * 0.6], C.ink, pw * 0.7, { passes: 1, over: 0.2 });
  sk.line([x, y - s * 0.34, x + s * 0.14, y - s * 0.6], C.ink, pw * 0.7, { passes: 1, over: 0.2 });
}

export function bird(sk, x, y, s, f) {
  const up = s * (0.25 + 0.4 * f);
  sk.line([x - s, y + up * 0.3, x - s * 0.5, y - up, x, y, x + s * 0.5, y - up, x + s, y + up * 0.3], C.ink, Math.max(0.6, s * 0.14), { passes: 1, smooth: true, over: 0.2, wob: s * 0.04 });
}

export function fish(sk, x, y, s, dir) {
  const pw = Math.max(0.35, s * 0.07), b = sk.ell(x, y, s * 0.42, s * 0.2, 8, 0.05);
  sk.erase(b, 0.8);
  sk.fill(b, C.orange, { ang: 0.3, gap: s * 0.08, w: s * 0.1, over: 0.05, chunk: 9 });
  OL(sk, b, C.ink, pw, { passes: 1, close: true, smooth: true, over: 0.4 });
  OL(sk, [x - dir * s * 0.4, y, x - dir * s * 0.62, y - s * 0.2, x - dir * s * 0.62, y + s * 0.2], C.ink, pw, { passes: 1, close: true, over: 0.3 });
  sk.dots([x + dir * s * 0.24, y - s * 0.04], C.ink, s * 0.035, { kind: 'p', jit: 0 });
}

export function duck(sk, x, y, s, dir) {
  const pw = Math.max(0.35, s * 0.07), b = sk.ell(x, y - s * 0.2, s * 0.4, s * 0.22, 8, 0.05), hx = x + dir * s * 0.34, hy = y - s * 0.52;
  sk.erase(b);
  sk.fill(b, C.sun, { ang: 0.2, gap: s * 0.08, w: s * 0.1, over: 0.05, chunk: 9 });
  OL(sk, b, C.ink, pw, { passes: 1, close: true, smooth: true, over: 0.4 });
  const h = sk.ell(hx, hy, s * 0.17, s * 0.17, 7, 0.04);
  sk.erase(h); sk.fill(h, C.sun, { ang: 0.9, gap: s * 0.08, w: s * 0.1, over: 0.02, chunk: 9 });
  OL(sk, h, C.ink, pw, { passes: 1, close: true, smooth: true, over: 0.4 });
  sk.line([hx + dir * s * 0.15, hy + s * 0.02, hx + dir * s * 0.36, hy + s * 0.06], C.orange, s * 0.1, { passes: 1, kind: 'c', over: 0.1 });
  sk.dots([hx + dir * s * 0.04, hy - s * 0.04], C.ink, s * 0.03, { kind: 'p', jit: 0 });
}

// the little yellow train: n cars heading along (dx, dy)
export function train(sk, x, y, s, ang, n) {
  const ca = Math.cos(ang), sa = Math.sin(ang), pw = Math.max(0.4, s * 0.07);
  for (let i = 0; i < n; i++) {
    const cx = x - ca * i * s * 1.15, cy = y - sa * i * s * 1.15, hw = s * 0.5, hh = s * 0.52;
    const box = [cx - hw, cy, cx - hw, cy - hh, cx + hw, cy - hh, cx + hw, cy];
    sk.erase([cx - hw - 0.3, cy + 0.3, cx - hw - 0.3, cy - hh - 0.3, cx + hw + 0.3, cy - hh - 0.3, cx + hw + 0.3, cy + 0.3]);
    sk.fill(box, C.sun, { ang: 1.57, gap: s * 0.1, w: s * 0.13, over: 0.05, chunk: 9 });
    sk.line([cx - hw, cy - hh * 0.28, cx + hw, cy - hh * 0.28], C.red, s * 0.13, { passes: 1, kind: 'c', over: 0 });
    OL(sk, box, C.ink, pw, { passes: 1, close: true, over: 0.5 });
    if (s * sk.zoom > 9) sk.dots([cx - hw * 0.45, cy - hh * 0.66, cx + hw * 0.45, cy - hh * 0.66], C.sky2, s * 0.1, { jit: 0 });
    sk.dots([cx - hw * 0.55, cy + s * 0.04, cx + hw * 0.55, cy + s * 0.04], C.ink, s * 0.1, { jit: 0, kind: 'p' });
  }
}

export function kite(sk, x, y, s, gx, gy, sway) {
  const a = [x, y - s * 0.7, x + s * 0.45, y, x, y + s * 0.8, x - s * 0.45, y];
  sk.erase(a);
  sk.fill([a[0], a[1], a[2], a[3], x, y, a[6], a[7]], C.red, { ang: 0.4, gap: s * 0.1, w: s * 0.14, over: 0.05, chunk: 9 });
  sk.fill([a[2], a[3], a[4], a[5], a[6], a[7], x, y], C.sun, { ang: -0.6, gap: s * 0.1, w: s * 0.14, over: 0.05, chunk: 9 });
  OL(sk, a, C.ink, Math.max(0.5, s * 0.06), { passes: 2, close: true, over: 0.6 });
  // tail with bows
  const pts = [];
  for (let i = 0; i <= 6; i++) pts.push(x + Math.sin(i * 1.3 + sway) * s * 0.3 - i * s * 0.08, y + s * 0.8 + i * s * 0.3);
  sk.line(pts, C.ink, Math.max(0.4, s * 0.05), { passes: 1, smooth: true, over: 0.2 });
  for (let i = 2; i <= 6; i += 2) sk.dots([pts[i * 2], pts[i * 2 + 1]], [C.sky, C.pink, C.fresh][i / 2 - 1], s * 0.11, { jit: 0 });
  // string
  sk.line([x, y + s * 0.1, (x + gx) / 2 + s * 0.6, (y + gy) / 2 + s * 0.4, gx, gy], C.ink, Math.max(0.35, s * 0.035), { passes: 1, smooth: true, over: 0.1, alpha: 0.8 });
}

export function sunDisc(sk, x, y, r) {
  sk.spiral(x, y, r * 0.96, 4.2, C.sun, r * 0.2, { wob: r * 0.04 });
  sk.spiral(x, y, r * 0.9, 3.1, C.orange, r * 0.1, { wob: r * 0.05, kind: 's' });
  sk.tag = 1; sk.line(sk.ell(x, y, r, r, 12, 0.03), C.orange, r * 0.09, { passes: 2, close: true, smooth: true, kind: 'c', over: 0.5 }); sk.tag = 0;
  sk.dots([x - r * 0.32, y - r * 0.18, x + r * 0.3, y - r * 0.2], C.ink, r * 0.07, { kind: 'p', jit: r * 0.02 });
  OL(sk, [x - r * 0.42, y + r * 0.18, x - r * 0.2, y + r * 0.44, x + r * 0.16, y + r * 0.46, x + r * 0.42, y + r * 0.16], C.ink, r * 0.07, { passes: 1, smooth: true, over: 0.3 });
  sk.dots([x - r * 0.52, y + r * 0.14, x + r * 0.52, y + r * 0.12], C.pink, r * 0.12, { kind: 's', jit: r * 0.02 });
}
export function sunRays(sk, x, y, r, tw) {
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + 0.1, long = i % 2 === 0, l0 = r * 1.22, l1 = r * (long ? 1.95 : 1.6) + ((i + tw) % 3 === 0 ? r * 0.16 : 0);
    sk.line([x + Math.cos(a) * l0, y + Math.sin(a) * l0, x + Math.cos(a) * l1, y + Math.sin(a) * l1], long ? C.orange : C.sun, r * 0.13, { passes: 1, kind: 'c', over: 0.6, wob: r * 0.04 });
  }
}

export function cloud(sk, x, y, w, paper) {
  const h = w * 0.36, nb = 5 + ((w / 14) | 0), ring = [];
  const N = nb * 6;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU - Math.PI, bump = 1 + 0.2 * Math.abs(Math.sin((a * nb) / 2)), sy = Math.sin(a);
    ring.push(x + Math.cos(a) * w * 0.5 * bump * (sy > 0 ? 1.02 : 1), y + (sy > 0 ? sy * h * 0.42 : sy * h * bump * 1.1));
  }
  if (paper) sk.erase(ring, 1);
  sk.loops(x - w * 0.3, y + h * 0.16, x + w * 0.32, y + h * 0.18, h * 0.2, C.lilac, Math.max(1, w * 0.045), { squash: 0.7, kind: 's', pitch: 1.3 });
  sk.loops(x - w * 0.2, y + h * 0.02, x + w * 0.1, y + h * 0.04, h * 0.16, C.sky2, Math.max(0.9, w * 0.035), { squash: 0.7, kind: 's', pitch: 1.5, alpha: 0.7 });
  sk.tag = 1; sk.line(ring, C.sky, Math.max(0.7, w * 0.028), { passes: 2, close: true, smooth: true, wob: w * 0.008, over: 0.6, alpha: 0.9 }); sk.tag = 0;
}

export function rainbow(sk, x, y, r, floor) {
  const cols = [C.red, C.orange, C.sun, C.fresh, C.sky, C.violet], bw = r * 0.062;
  cols.forEach((col, k) => {
    const rr = r - k * bw * 1.02, pts = [], da = Math.asin(Math.min(1, Math.max(0, y - floor) / rr)), a0 = Math.PI + da, a1 = 2 * Math.PI - da;
    for (let i = 0; i <= 14; i++) { const a = a0 + ((a1 - a0) * i) / 14; pts.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
    sk.line(pts, col, bw * 1.15, { passes: 2, smooth: true, kind: 'c', wob: r * 0.006, over: 0.4, alpha: 0.8 });
  });
}

// smoke: a curl that climbs; ph moves it
export function smoke(sk, x, y, s, ph) {
  const pts = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, a = t * 9 - ph * 1.3, r = s * (0.06 + 0.2 * t);
    pts.push(x + s * 0.25 * t + Math.sin(a) * r + Math.sin(ph * 0.7 + t * 2) * s * 0.06, y - t * s * 1.05 + Math.cos(a) * r * 0.55);
  }
  sk.line(pts, C.grey, Math.max(0.45, s * 0.06), { passes: 1, smooth: true, wob: s * 0.015, over: 0.2, alpha: 0.75 });
}

export function compass(sk, x, y, r, nx, ny) {
  const N = layout('N');
  sk.erase(sk.ell(x, y, r * 1.1, r * 1.1, 10, 0));
  OL(sk, sk.ell(x, y, r, r, 12, 0.03), C.ink, r * 0.07, { passes: 2, close: true, smooth: true, over: 0.5 });
  const px = -ny, py = nx;
  sk.fill([x + nx * r * 0.85, y + ny * r * 0.85, x + px * r * 0.26, y + py * r * 0.26, x - px * r * 0.26, y - py * r * 0.26], C.red, { ang: 0.3, gap: r * 0.09, w: r * 0.11, over: 0.03, chunk: 9 });
  OL(sk, [x + nx * r * 0.85, y + ny * r * 0.85, x + px * r * 0.26, y + py * r * 0.26, x - nx * r * 0.85, y - ny * r * 0.85, x - px * r * 0.26, y - py * r * 0.26], C.ink, r * 0.07, { passes: 1, close: true, over: 0.4 });
  sk.tag = 1; drawText(sk, N, x + nx * r * 1.55 - r * 0.22, y + ny * r * 1.55 + r * 0.28, r * 0.56, C.red, r * 0.1, { passes: 2 }); sk.tag = 0;
}

// a hot-air balloon, as they fly over the valley on still mornings
export function balloon(sk, x, y, s) {
  const r = s * 0.5, cols = [C.red, C.sun, C.sky, C.orange, C.violet], n = 5, top = y - r * 1.05, neck = y + r * 0.95, pw = Math.max(0.5, s * 0.03);
  const edge = (t, k) => { // k from -1..1 across the envelope, t 0..1 from top to neck
    const a = t * Math.PI * 0.92, w = Math.sin(a) * r * (1 - 0.35 * t * t) + r * 0.13 * t;
    return [x + k * w, top + t * (neck - top)];
  };
  const ring = [];
  for (let i = 0; i <= 10; i++) ring.push(...edge(i / 10, -1));
  for (let i = 10; i >= 0; i--) ring.push(...edge(i / 10, 1));
  sk.erase(ring, 1);
  for (let g = 0; g < n; g++) {
    const k0 = -1 + (2 * g) / n, k1 = -1 + (2 * (g + 1)) / n, gore = [];
    for (let i = 0; i <= 8; i++) gore.push(...edge(i / 8, k0));
    for (let i = 8; i >= 0; i--) gore.push(...edge(i / 8, k1));
    sk.fill(gore, cols[g], { ang: 1.45 + (g - 2) * 0.12, gap: s * 0.045, w: s * 0.055, over: s * 0.01, chunk: 7 });
  }
  sk.tag = 1; sk.line(ring, C.ink, pw, { passes: 2, close: true, smooth: true, wob: s * 0.008, over: 0.6 }); sk.tag = 0;
  const bw = r * 0.34, by = neck + r * 0.42;
  const box = [x - bw / 2, by, x - bw / 2, by + bw * 0.8, x + bw / 2, by + bw * 0.8, x + bw / 2, by];
  sk.erase(box, 1);
  sk.fill(box, C.brown, { ang: 0.1, gap: s * 0.03, w: s * 0.035, over: 0, chunk: 9 });
  OL(sk, box, C.ink, pw, { passes: 1, close: true, over: 0.4 });
  OL(sk, [x - r * 0.13, neck, x - bw / 2, by], C.ink, pw * 0.8, { passes: 1, over: 0.2 });
  OL(sk, [x + r * 0.13, neck, x + bw / 2, by], C.ink, pw * 0.8, { passes: 1, over: 0.2 });
}
