// Foreground illustrations: bold flat Art Deco motifs with hard-edged light and shade.
import { rng } from './sky.js';

const TAU = Math.PI * 2;
const footY = (a) => a.h - Math.max(46, a.h * 0.085);
const unit = (a) => Math.min(a.w, a.h * 0.6);
const lightSide = (S) => (S.sun.x < 0.5 ? -1 : 1);
const findPlace = (D, n) => D.places.find((p) => p.n === n) || D.peaks.find((p) => p.n === n);

function lin(g, x0, y0, x1, y1, stops) { const gr = g.createLinearGradient(x0, y0, x1, y1); stops.forEach(([t, c]) => gr.addColorStop(t, c)); return gr; }

// ---------------------------------------------------------------- ground
// a big rolling meadow edge: points across the width, filled down past the bottom
export function mound(g, env, pts, colors, o = {}) {
  const { a, P } = env;
  const bottom = a.h + P + 20;
  const path = () => {
    g.beginPath(); g.moveTo(-P - 10, bottom); g.lineTo(-P - 10, pts[0][1]);
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      g.bezierCurveTo(x0 + (x1 - x0) * 0.5, y0, x0 + (x1 - x0) * 0.5, y1, x1, y1);
    }
    g.lineTo(a.w + P + 10, pts[pts.length - 1][1]); g.lineTo(a.w + P + 10, bottom); g.closePath();
  };
  const top = Math.min(...pts.map((p) => p[1]));
  path(); g.fillStyle = lin(g, 0, top, 0, a.h, [[0, colors[0]], [1, colors[1]]]); g.fill();
  if (o.stripes) { // mown swathes following the slope
    g.save(); path(); g.clip();
    const R = rng(o.seed || 5);
    for (let i = 0; i < o.stripes; i++) {
      const off = top + (i + 1) * (a.h - top) / (o.stripes + 1) * (0.6 + 0.08 * i);
      g.beginPath(); g.moveTo(-P - 10, pts[0][1] + off - top);
      for (let k = 0; k < pts.length - 1; k++) {
        const [x0, y0] = pts[k], [x1, y1] = pts[k + 1];
        g.bezierCurveTo(x0 + (x1 - x0) * 0.5, y0 + off - top, x0 + (x1 - x0) * 0.5, y1 + off - top, x1, y1 + off - top);
      }
      g.lineWidth = (a.h - top) * (0.025 + 0.02 * R()); g.strokeStyle = o.stripeColor; g.stroke();
    }
    g.restore();
  }
  if (o.rim) { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 0; i < pts.length - 1; i++) { const [x0, y0] = pts[i], [x1, y1] = pts[i + 1]; g.bezierCurveTo(x0 + (x1 - x0) * 0.5, y0, x0 + (x1 - x0) * 0.5, y1, x1, y1); } g.lineWidth = o.rimW || 2; g.strokeStyle = o.rim; g.stroke(); }
  return path;
}

export function flowers(g, env, region, n, seed, palette) {
  const R = rng(seed);
  for (let i = 0; i < n; i++) {
    const x = region[0] + R() * region[2], y = region[1] + R() * region[3];
    const s = (0.6 + 0.8 * R()) * (0.5 + (y - region[1]) / region[3]) * unit(env.a) * 0.008;
    const c = palette[(R() * palette.length) | 0];
    g.fillStyle = c;
    if (R() < 0.35) { // gentian spike
      g.beginPath(); g.moveTo(x, y - s * 3.4); g.lineTo(x + s * 0.9, y - s * 0.6); g.lineTo(x - s * 0.9, y - s * 0.6); g.closePath(); g.fill();
    } else {
      for (let k = 0; k < 5; k++) { const an = (k / 5) * TAU; g.beginPath(); g.arc(x + Math.cos(an) * s, y - s * 1.4 + Math.sin(an) * s, s * 0.75, 0, TAU); g.fill(); }
      g.fillStyle = '#ffd84a'; g.beginPath(); g.arc(x, y - s * 1.4, s * 0.55, 0, TAU); g.fill();
    }
  }
}

// ---------------------------------------------------------------- trees
export function fir(g, x, y, h, ls, o = {}) {
  const tiers = o.tiers || 5, w = h * (o.slim || 0.36);
  const lit = o.lit || '#4c9a5c', sh = o.shade || '#1f5a4a', deep = o.deep || '#163f3c';
  g.fillStyle = '#5a3a2a'; g.fillRect(x - h * 0.025, y - h * 0.12, h * 0.05, h * 0.14);
  for (let i = 0; i < tiers; i++) {
    const u = i / tiers;
    const by = y - h * 0.08 - u * h * 0.78, ty = by - h * (0.34 - u * 0.12);
    const tw = w * (1 - u * 0.78);
    const tier = () => { g.beginPath(); g.moveTo(x - tw, by); g.quadraticCurveTo(x - tw * 0.35, by - (by - ty) * 0.35, x, ty); g.quadraticCurveTo(x + tw * 0.35, by - (by - ty) * 0.35, x + tw, by); g.quadraticCurveTo(x, by - h * 0.05, x - tw, by); g.closePath(); };
    tier(); g.fillStyle = sh; g.fill();
    g.save(); tier(); g.clip();
    g.beginPath(); g.moveTo(x, ty - 2); g.lineTo(x + ls * tw * 1.2, by + 4); g.lineTo(x + ls * tw * 1.2, ty - 2); g.closePath(); g.fillStyle = lit; g.fill();
    g.fillStyle = deep; g.fillRect(x - tw - 2, by - h * 0.03, tw * 2 + 4, h * 0.05);
    g.restore();
  }
}

export function broadleaf(g, x, y, h, ls, o = {}) {
  const R = rng(o.seed || 3);
  const cr = h * (o.crown || 0.3), cy = y - h + cr;
  // trunk
  const tw = h * 0.045;
  g.fillStyle = o.bark || '#d9c9a8'; g.fillRect(x - tw / 2, cy, tw, y - cy);
  g.fillStyle = o.barkShade || '#8f7f78'; g.fillRect(ls < 0 ? x : x - tw / 2, cy, tw / 2, y - cy);
  const blobs = [[0, 0, 1]];
  for (let i = 0; i < 6; i++) { const an = (i / 6) * TAU + R() * 0.5; blobs.push([Math.cos(an) * cr * 0.62, Math.sin(an) * cr * 0.5, 0.55 + R() * 0.2]); }
  const path = (dx = 0, dy = 0, k = 1) => { g.beginPath(); for (const [bx, by, r] of blobs) { g.moveTo(x + bx + dx + r * cr * 0.62 * k, cy + by + dy); g.arc(x + bx + dx, cy + by + dy, r * cr * 0.62 * k, 0, TAU); } };
  path(); g.fillStyle = o.shade || '#2a6a4c'; g.fill();
  g.save(); path(); g.clip();
  path(ls * cr * 0.22, -cr * 0.22, 0.92); g.fillStyle = o.lit || '#5fa75c'; g.fill();
  path(ls * cr * 0.42, -cr * 0.42, 0.75); g.fillStyle = o.top || '#93c766'; g.fill();
  g.restore();
}

// ---------------------------------------------------------------- creatures & people
export function sheep(g, x, y, s, dir = 1, o = {}) {
  const wool = o.wool || '#fbf6e8', shade = o.shade || '#cfc5dd', dark = o.dark || '#3b3242';
  g.fillStyle = dark;
  for (const lx of [-0.42, -0.2, 0.18, 0.4]) g.fillRect(x + lx * s * dir - s * 0.04, y - s * 0.32, s * 0.08, s * 0.32);
  const body = () => { g.beginPath(); for (const [bx, by, r] of [[-0.35, -0.55, 0.3], [0, -0.66, 0.34], [0.32, -0.56, 0.3], [-0.12, -0.42, 0.3], [0.18, -0.42, 0.3]]) { g.moveTo(x + bx * s * dir + r * s, y + by * s); g.arc(x + bx * s * dir, y + by * s, r * s, 0, TAU); } };
  body(); g.fillStyle = shade; g.fill();
  g.save(); body(); g.clip();
  g.beginPath(); for (const [bx, by, r] of [[-0.38, -0.66, 0.3], [-0.03, -0.78, 0.34], [0.3, -0.68, 0.3]]) { g.moveTo(x + bx * s * dir + r * s, y + by * s); g.arc(x + bx * s * dir, y + by * s, r * s, 0, TAU); }
  g.fillStyle = wool; g.fill(); g.restore();
  // head
  g.fillStyle = dark; g.beginPath(); g.ellipse(x + 0.62 * s * dir, y - 0.62 * s, s * 0.15, s * 0.21, dir * 0.5, 0, TAU); g.fill();
  g.beginPath(); g.ellipse(x + 0.5 * s * dir, y - 0.74 * s, s * 0.12, s * 0.05, -dir * 0.4, 0, TAU); g.fill();
}

export function cow(g, x, y, s, dir = 1, o = {}) {
  const c = o.coat || '#a8643a', cl = o.coatLit || '#c98a52', dark = '#3a2a2a';
  g.fillStyle = dark; for (const lx of [-0.5, -0.32, 0.28, 0.46]) g.fillRect(x + lx * s * dir - s * 0.05, y - s * 0.42, s * 0.1, s * 0.42);
  const body = () => { g.beginPath(); g.roundRect(x - s * 0.62, y - s * 0.92, s * 1.24, s * 0.56, s * 0.22); };
  body(); g.fillStyle = c; g.fill();
  g.save(); body(); g.clip(); g.fillStyle = cl; g.fillRect(x - s, y - s * 1.1, s * 2, s * 0.32); g.restore();
  // head
  const hx = x + dir * s * 0.7, hy = y - s * 0.82;
  g.fillStyle = c; g.beginPath(); g.ellipse(hx, hy, s * 0.17, s * 0.24, dir * 0.6, 0, TAU); g.fill();
  g.fillStyle = '#e9d2b8'; g.beginPath(); g.ellipse(hx + dir * s * 0.08, hy + s * 0.14, s * 0.11, s * 0.08, 0, 0, TAU); g.fill();
  g.strokeStyle = '#f2e6cf'; g.lineWidth = s * 0.05; g.lineCap = 'round';
  g.beginPath(); g.moveTo(hx - s * 0.1, hy - s * 0.2); g.quadraticCurveTo(hx - s * 0.22, hy - s * 0.38, hx - s * 0.08, hy - s * 0.42); g.stroke();
  g.beginPath(); g.moveTo(hx + s * 0.1, hy - s * 0.2); g.quadraticCurveTo(hx + s * 0.22, hy - s * 0.38, hx + s * 0.1, hy - s * 0.44); g.stroke();
  g.lineCap = 'butt';
  // bell
  g.fillStyle = '#e8b33a'; g.beginPath(); g.moveTo(hx - dir * s * 0.1, hy + s * 0.2); g.lineTo(hx - dir * s * 0.02, hy + s * 0.38); g.lineTo(hx - dir * s * 0.2, hy + s * 0.38); g.closePath(); g.fill();
  // tail
  g.strokeStyle = c; g.lineWidth = s * 0.04; g.beginPath(); g.moveTo(x - dir * s * 0.6, y - s * 0.86); g.quadraticCurveTo(x - dir * s * 0.75, y - s * 0.6, x - dir * s * 0.7, y - s * 0.4); g.stroke();
}

// a shepherd in a red barretina with cape and crook
export function shepherd(g, x, y, h, dir = 1, o = {}) {
  const cape = o.cape || '#7b3a2c', capeLit = o.capeLit || '#a95238', skin = '#e9b48c', dark = '#2e2838';
  g.fillStyle = dark; g.fillRect(x - h * 0.07, y - h * 0.3, h * 0.055, h * 0.3); g.fillRect(x + h * 0.02, y - h * 0.3, h * 0.055, h * 0.3);
  // cape (trapezoid with flare)
  const capeP = () => { g.beginPath(); g.moveTo(x - h * 0.08, y - h * 0.8); g.lineTo(x + h * 0.09, y - h * 0.8); g.lineTo(x + h * 0.2, y - h * 0.26); g.quadraticCurveTo(x, y - h * 0.2, x - h * 0.2, y - h * 0.26); g.closePath(); };
  capeP(); g.fillStyle = cape; g.fill();
  g.save(); capeP(); g.clip(); g.fillStyle = capeLit; g.fillRect(dir > 0 ? x - h * 0.3 : x, y - h, h * 0.3, h); g.restore();
  // head + barretina
  g.fillStyle = skin; g.beginPath(); g.arc(x, y - h * 0.87, h * 0.075, 0, TAU); g.fill();
  g.fillStyle = '#c8302a'; g.beginPath(); g.moveTo(x - h * 0.08, y - h * 0.9); g.quadraticCurveTo(x - h * 0.02, y - h * 1.02, x - dir * h * 0.16, y - h * 0.95); g.lineTo(x + h * 0.08, y - h * 0.9); g.closePath(); g.fill();
  // crook
  g.strokeStyle = '#5a3a26'; g.lineWidth = Math.max(1.2, h * 0.025); g.lineCap = 'round';
  const cx = x + dir * h * 0.24;
  g.beginPath(); g.moveTo(cx, y); g.lineTo(cx, y - h * 1.02); g.arc(cx - dir * h * 0.06, y - h * 1.02, h * 0.06, 0, Math.PI, dir > 0); g.stroke();
  g.lineCap = 'butt';
  // arm to crook
  g.strokeStyle = cape; g.lineWidth = h * 0.06; g.beginPath(); g.moveTo(x + dir * h * 0.05, y - h * 0.7); g.lineTo(cx, y - h * 0.6); g.stroke();
}

export function hiker(g, x, y, h, dir = 1, o = {}) {
  const shirt = o.shirt || '#c8402e', shirtLit = o.shirtLit || '#e2643f', pants = o.pants || '#6a4a34', sack = o.sack || '#d39a3a', skin = '#e5ad85', dark = '#2a2436';
  const stride = o.stride ?? 0.16;
  g.lineCap = 'round';
  // legs (knickerbockers + socks)
  for (const [k, c] of [[-1, pants], [1, pants]]) {
    const fx = x + k * stride * h * dir;
    g.strokeStyle = c; g.lineWidth = h * 0.1; g.beginPath(); g.moveTo(x, y - h * 0.45); g.lineTo(x + (fx - x) * 0.5, y - h * 0.24); g.stroke();
    g.strokeStyle = o.socks || '#f1e6d0'; g.lineWidth = h * 0.07; g.beginPath(); g.moveTo(x + (fx - x) * 0.5, y - h * 0.24); g.lineTo(fx, y - h * 0.04); g.stroke();
    g.fillStyle = dark; g.beginPath(); g.ellipse(fx + dir * h * 0.03, y - h * 0.02, h * 0.06, h * 0.03, 0, 0, TAU); g.fill();
  }
  // rucksack behind
  g.fillStyle = sack; g.beginPath(); g.roundRect(x - dir * h * 0.2, y - h * 0.82, h * 0.18, h * 0.32, h * 0.06); g.fill();
  g.fillStyle = 'rgba(80,40,30,.35)'; g.fillRect(x - dir * h * 0.2 + (dir > 0 ? 0 : h * 0.09), y - h * 0.82, h * 0.09, h * 0.32);
  // torso
  g.fillStyle = shirt; g.beginPath(); g.roundRect(x - h * 0.09, y - h * 0.8, h * 0.18, h * 0.38, h * 0.05); g.fill();
  g.fillStyle = shirtLit; g.fillRect(dir > 0 ? x : x - h * 0.09, y - h * 0.79, h * 0.06, h * 0.36);
  // head + cap
  g.fillStyle = skin; g.beginPath(); g.arc(x + dir * h * 0.02, y - h * 0.88, h * 0.07, 0, TAU); g.fill();
  g.fillStyle = o.cap || '#2a3b6b'; g.beginPath(); g.arc(x + dir * h * 0.02, y - h * 0.9, h * 0.075, Math.PI, 0); g.fill(); g.fillRect(x + dir * h * 0.02, y - h * 0.905, dir * h * 0.12, h * 0.022);
  // arm + alpenstock
  const sx = x + dir * h * 0.3;
  g.strokeStyle = '#6b4a2e'; g.lineWidth = Math.max(1.2, h * 0.025); g.beginPath(); g.moveTo(sx, y + h * 0.02); g.lineTo(sx - dir * h * 0.08, y - h * 1.0); g.stroke();
  g.strokeStyle = shirt; g.lineWidth = h * 0.06;
  if (o.point) { g.beginPath(); g.moveTo(x + dir * h * 0.04, y - h * 0.72); g.lineTo(x + dir * h * 0.36, y - h * 0.92); g.stroke(); }
  g.beginPath(); g.moveTo(x + dir * h * 0.04, y - h * 0.7); g.lineTo(sx - dir * h * 0.05, y - h * 0.62); g.stroke();
  g.lineCap = 'butt';
}

// ---------------------------------------------------------------- buildings
export function house(g, x, y, w, h, ls, o = {}) {
  const wall = o.wall || '#f3e2c0', wallSh = o.wallShade || '#c9ad9c', roof = o.roof || '#58607e', roofLit = o.roofLit || '#7d86a6';
  const side = w * 0.42;
  // front face
  g.fillStyle = ls < 0 ? wall : wallSh; g.fillRect(x - w / 2, y - h, w, h);
  // side face
  const sx = ls < 0 ? x + w / 2 : x - w / 2 - side;
  g.fillStyle = ls < 0 ? wallSh : wall; g.fillRect(sx, y - h, side, h);
  // roof: gable on the front face, slope on the side
  g.fillStyle = roofLit; g.beginPath(); g.moveTo(x - w / 2 - 1, y - h); g.lineTo(x, y - h - w * 0.42); g.lineTo(x + w / 2 + 1, y - h); g.closePath(); g.fill();
  g.fillStyle = roof; g.beginPath();
  if (ls < 0) { g.moveTo(x, y - h - w * 0.42); g.lineTo(x + side, y - h - w * 0.42); g.lineTo(x + w / 2 + side + 1, y - h); g.lineTo(x + w / 2, y - h); }
  else { g.moveTo(x, y - h - w * 0.42); g.lineTo(x - side, y - h - w * 0.42); g.lineTo(x - w / 2 - side - 1, y - h); g.lineTo(x - w / 2, y - h); }
  g.closePath(); g.fill();
  // windows
  g.fillStyle = o.win || '#3b3550';
  const n = Math.max(1, Math.round(w / (h * 0.5)));
  for (let i = 0; i < n; i++) g.fillRect(x - w / 2 + ((i + 0.5) * w) / n - w * 0.05, y - h * 0.68, w * 0.1, h * 0.2);
}

export function tower(g, x, y, w, h, ls, o = {}) {
  const lit = o.lit || '#f0d8ad', sh = o.shade || '#b5917c', roof = o.roof || '#4c5476', roofLit = o.roofLit || '#7881a6';
  g.fillStyle = lit; g.fillRect(x - w / 2, y - h, w, h);
  g.fillStyle = sh; g.fillRect(ls < 0 ? x + w * 0.12 : x - w / 2, y - h, w * 0.38, h);
  // cornice + belfry openings
  g.fillStyle = sh; g.fillRect(x - w * 0.56, y - h * 0.79, w * 1.12, h * 0.02);
  g.fillStyle = o.dark || '#3a3150';
  for (const k of [-0.22, 0.22]) { g.beginPath(); const bx = x + k * w - w * 0.1; g.moveTo(bx, y - h * 0.83); g.lineTo(bx, y - h * 0.93); g.arc(bx + w * 0.1, y - h * 0.93, w * 0.1, Math.PI, 0); g.lineTo(bx + w * 0.2, y - h * 0.83); g.closePath(); g.fill(); }
  g.fillRect(x - w * 0.05, y - h * 0.5, w * 0.1, h * 0.08);
  if (o.crenel) {
    g.fillStyle = lit; for (let i = 0; i < 4; i++) g.fillRect(x - w / 2 + (i * w) / 3.6, y - h - w * 0.14, w * 0.16, w * 0.14);
  } else {
    // pyramidal slate spire
    g.fillStyle = roof; g.beginPath(); g.moveTo(x - w * 0.56, y - h); g.lineTo(x, y - h - w * (o.spire || 0.9)); g.lineTo(x + w * 0.56, y - h); g.closePath(); g.fill();
    g.fillStyle = roofLit; g.beginPath(); g.moveTo(x, y - h - w * (o.spire || 0.9)); g.lineTo(x - ls * w * 0.56, y - h); g.lineTo(x, y - h); g.closePath(); g.fill();
    g.strokeStyle = '#2a2740'; g.lineWidth = 1; g.beginPath(); g.moveTo(x, y - h - w * (o.spire || 0.9)); g.lineTo(x, y - h - w * (o.spire || 0.9) - w * 0.25); g.moveTo(x - w * 0.08, y - h - w * (o.spire || 0.9) - w * 0.17); g.lineTo(x + w * 0.08, y - h - w * (o.spire || 0.9) - w * 0.17); g.stroke();
  }
}

export function church(g, x, y, s, ls) {
  // nave
  house(g, x - ls * s * 0.25, y, s * 0.55, s * 0.32, ls, { roof: '#5b6282', roofLit: '#8088aa', wall: '#efd6aa', wallShade: '#b99683' });
  // apse
  g.fillStyle = '#d9b991'; g.beginPath(); g.arc(x - ls * s * 0.65, y - s * 0.001, s * 0.17, Math.PI, 0); g.fill();
  tower(g, x + ls * s * 0.18, y, s * 0.24, s * 0.62, ls, { crenel: true });
}

// ---------------------------------------------------------------- water, boats, train
export function lake(g, env, y0, y1, o = {}) {
  const { a, P, pal } = env;
  g.fillStyle = lin(g, 0, y0, 0, y1, [[0, o.top || '#bfe3ef'], [0.35, o.mid || '#6fb6df'], [1, o.deep || '#2f7bbf']]);
  g.fillRect(-P, y0, a.w + 2 * P, y1 - y0 + P);
  const R = rng(o.seed || 9);
  g.fillStyle = o.glint || 'rgba(255,250,230,.55)';
  for (let i = 0; i < (o.n || 26); i++) {
    const t = R(), y = y0 + (y1 - y0) * (0.04 + t * 0.92);
    const l = a.w * (0.04 + 0.18 * R()) * (0.4 + t), x = R() * a.w - l / 2;
    g.fillRect(x, y, l, Math.max(1, (y1 - y0) * 0.006 * (0.5 + t)));
  }
}

export function boat(g, x, y, s, dir = 1, o = {}) {
  const hull = o.hull || '#c8402e', hullLit = o.hullLit || '#f1e3c3';
  // reflection
  g.fillStyle = o.refl || 'rgba(40,70,120,.35)';
  for (let i = 0; i < 4; i++) g.fillRect(x - s * (0.55 - i * 0.1), y + s * (0.06 + i * 0.07), s * (1.1 - i * 0.2), s * 0.035);
  // oars
  g.strokeStyle = '#6b4a2e'; g.lineWidth = Math.max(1, s * 0.035); g.lineCap = 'round';
  g.beginPath(); g.moveTo(x - s * 0.05, y - s * 0.28); g.lineTo(x - s * 0.62, y + s * 0.05); g.moveTo(x + s * 0.05, y - s * 0.28); g.lineTo(x + s * 0.58, y + s * 0.04); g.stroke();
  // rower
  g.fillStyle = o.shirt || '#f1e3c3'; g.beginPath(); g.roundRect(x - s * 0.08, y - s * 0.5, s * 0.16, s * 0.3, s * 0.05); g.fill();
  g.fillStyle = '#e5ad85'; g.beginPath(); g.arc(x, y - s * 0.56, s * 0.065, 0, TAU); g.fill();
  g.fillStyle = o.hat || '#e8c35a'; g.beginPath(); g.ellipse(x, y - s * 0.6, s * 0.13, s * 0.03, 0, 0, TAU); g.fill(); g.fillRect(x - s * 0.06, y - s * 0.66, s * 0.12, s * 0.06);
  if (o.passenger) {
    const px = x + dir * s * 0.32;
    g.fillStyle = o.passenger; g.beginPath(); g.moveTo(px - s * 0.1, y - s * 0.18); g.lineTo(px + s * 0.1, y - s * 0.18); g.lineTo(px + s * 0.06, y - s * 0.44); g.lineTo(px - s * 0.06, y - s * 0.44); g.closePath(); g.fill();
    g.fillStyle = '#e5ad85'; g.beginPath(); g.arc(px, y - s * 0.5, s * 0.06, 0, TAU); g.fill();
    // parasol
    g.fillStyle = o.parasol || '#f2c84b'; g.beginPath(); g.arc(px + dir * s * 0.05, y - s * 0.68, s * 0.2, Math.PI, 0); g.fill();
    g.strokeStyle = '#3a2f3a'; g.lineWidth = 1; g.beginPath(); g.moveTo(px + dir * s * 0.05, y - s * 0.68); g.lineTo(px + dir * s * 0.02, y - s * 0.4); g.stroke();
  }
  g.lineCap = 'butt';
  // hull
  g.fillStyle = hull; g.beginPath(); g.moveTo(x - s * 0.6, y - s * 0.22); g.lineTo(x + s * 0.6, y - s * 0.22); g.quadraticCurveTo(x + s * 0.5, y + s * 0.04, x + s * 0.3, y + s * 0.05); g.lineTo(x - s * 0.34, y + s * 0.05); g.quadraticCurveTo(x - s * 0.52, y + s * 0.04, x - s * 0.6, y - s * 0.22); g.fill();
  g.fillStyle = hullLit; g.fillRect(x - s * 0.58, y - s * 0.22, s * 1.16, s * 0.05);
}

export function train(g, x, y, len, s, slope, o = {}) {
  // the little yellow train: two coaches seen side-on along a gentle diagonal
  g.save(); g.transform(1, slope, 0, 1, x, y);
  const yel = '#f6c626', yelLit = '#ffe27a', red = '#c03a2c', roof = '#5a5a6e', win = '#2f3a5a';
  const h = s;
  // track & embankment
  g.fillStyle = o.bank || '#c9a874'; g.beginPath(); g.moveTo(-len, h * 0.18); g.lineTo(len * 2, h * 0.18); g.lineTo(len * 2, h * 0.5); g.lineTo(-len, h * 0.5); g.closePath(); g.fill();
  g.fillStyle = '#5a4a46'; g.fillRect(-len, h * 0.1, len * 3, h * 0.07);
  const car = (cx, w, nose) => {
    g.fillStyle = '#2e2a36'; g.fillRect(cx + w * 0.1, h * 0.02, w * 0.18, h * 0.1); g.fillRect(cx + w * 0.72, h * 0.02, w * 0.18, h * 0.1);
    g.beginPath(); g.moveTo(cx, 0); g.lineTo(cx, -h * 0.8); g.lineTo(cx + w - (nose ? h * 0.35 : 0), -h * 0.8);
    if (nose) g.quadraticCurveTo(cx + w, -h * 0.78, cx + w, -h * 0.4); else g.lineTo(cx + w, -h * 0.8);
    g.lineTo(cx + w, 0); g.closePath(); g.fillStyle = yel; g.fill();
    g.fillStyle = yelLit; g.fillRect(cx, -h * 0.8, w - (nose ? h * 0.3 : 0), h * 0.1);
    g.fillStyle = red; g.fillRect(cx, -h * 0.26, w, h * 0.12);
    g.fillStyle = roof; g.beginPath(); g.roundRect(cx + 2, -h * 0.92, w - (nose ? h * 0.38 : 4), h * 0.13, h * 0.06); g.fill();
    g.fillStyle = win; const n = Math.max(3, Math.round(w / (h * 0.55)));
    for (let i = 0; i < n; i++) { const wx = cx + w * 0.06 + (i * (w * (nose ? 0.78 : 0.88))) / n; g.fillRect(wx, -h * 0.66, (w * 0.62) / n, h * 0.28); }
    if (nose) { g.fillStyle = win; g.beginPath(); g.moveTo(cx + w - h * 0.32, -h * 0.66); g.lineTo(cx + w - h * 0.08, -h * 0.66); g.lineTo(cx + w - h * 0.03, -h * 0.42); g.lineTo(cx + w - h * 0.32, -h * 0.42); g.closePath(); g.fill(); }
  };
  car(0, len * 0.48, false); car(len * 0.5, len * 0.5, true);
  // pantograph
  g.strokeStyle = '#2e2a36'; g.lineWidth = 1.2; const px = len * 0.7;
  g.beginPath(); g.moveTo(px - h * 0.2, -h * 0.92); g.lineTo(px, -h * 1.22); g.lineTo(px + h * 0.2, -h * 0.92); g.moveTo(px - h * 0.18, -h * 1.22); g.lineTo(px + h * 0.18, -h * 1.22); g.stroke();
  g.restore();
}

export function rocks(g, x, y, s, ls, seed, o = {}) {
  const R = rng(seed);
  const n = o.n || 4;
  for (let i = 0; i < n; i++) {
    const cx = x + (R() - 0.5) * s * 1.6, w = s * (0.35 + R() * 0.5), h = w * (0.5 + R() * 0.5), by = y + R() * s * 0.15;
    const pk = cx + (R() - 0.5) * w * 0.5;
    g.fillStyle = o.shade || '#8e86ab'; g.beginPath(); g.moveTo(cx - w, by); g.lineTo(cx - w * 0.6, by - h * 0.7); g.lineTo(pk, by - h); g.lineTo(cx + w * 0.7, by - h * 0.55); g.lineTo(cx + w, by); g.closePath(); g.fill();
    g.fillStyle = o.lit || '#d9cbbd'; g.beginPath();
    if (ls < 0) { g.moveTo(cx - w, by); g.lineTo(cx - w * 0.6, by - h * 0.7); g.lineTo(pk, by - h); g.lineTo(pk - w * 0.1, by); }
    else { g.moveTo(cx + w, by); g.lineTo(cx + w * 0.7, by - h * 0.55); g.lineTo(pk, by - h); g.lineTo(pk + w * 0.1, by); }
    g.closePath(); g.fill();
  }
}

export function orri(g, x, y, s, ls) {
  g.fillStyle = '#9d8f9f'; g.beginPath(); g.ellipse(x, y, s * 0.6, s * 0.65, 0, Math.PI, 0); g.fill();
  g.save(); g.beginPath(); g.ellipse(x, y, s * 0.6, s * 0.65, 0, Math.PI, 0); g.clip();
  g.fillStyle = '#d6c7b4'; g.beginPath(); g.ellipse(x + ls * s * 0.25, y + s * 0.05, s * 0.55, s * 0.7, 0, 0, TAU); g.fill();
  g.strokeStyle = 'rgba(90,70,90,.45)'; g.lineWidth = 1;
  for (let i = 1; i < 6; i++) { g.beginPath(); g.moveTo(x - s, y - i * s * 0.11); g.lineTo(x + s, y - i * s * 0.11); g.stroke(); }
  g.restore();
  g.fillStyle = '#7fae5a'; g.beginPath(); g.ellipse(x, y - s * 0.6, s * 0.2, s * 0.08, 0, 0, TAU); g.fill();
  g.fillStyle = '#2e2838'; g.beginPath(); g.moveTo(x - ls * s * 0.2 - s * 0.08, y); g.lineTo(x - ls * s * 0.2 - s * 0.08, y - s * 0.22); g.arc(x - ls * s * 0.2, y - s * 0.22, s * 0.08, Math.PI, 0); g.lineTo(x - ls * s * 0.2 + s * 0.08, y); g.fill();
}

// ================================================================ the six compositions
export function fgSol(g, env) {
  const { a, S } = env, U = unit(a), fy = footY(a), ls = lightSide(S);
  const path = mound(g, env, [[-20, a.h * 0.74], [a.w * 0.45, a.h * 0.8], [a.w + 20, a.h * 0.86]], ['#b7d86a', '#4f9a4c'], { stripes: 5, stripeColor: 'rgba(255,240,170,.22)', seed: 4, rim: 'rgba(255,248,200,.7)', rimW: 1.5 });
  // haystacks in the golden meadow
  for (const [fx, fyr, sc] of [[0.66, 0.845, 1], [0.84, 0.86, 1.2], [0.52, 0.83, 0.8]]) {
    const x = a.w * fx, y = a.h * fyr, s = U * 0.07 * sc;
    g.fillStyle = '#d9a03a'; g.beginPath(); g.moveTo(x - s, y); g.quadraticCurveTo(x - s, y - s * 1.3, x, y - s * 1.45); g.quadraticCurveTo(x + s, y - s * 1.3, x + s, y); g.closePath(); g.fill();
    g.save(); g.clip(); g.fillStyle = '#f6d26a'; g.fillRect(ls < 0 ? x - s : x - s * 0.2, y - s * 2, s * 1.2, s * 2);
    g.strokeStyle = 'rgba(150,90,30,.45)'; g.lineWidth = 1; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x - s, y - i * s * 0.32); g.lineTo(x + s, y - i * s * 0.32); g.stroke(); }
    g.restore();
  }
  fir(g, a.w * 0.06, a.h * 0.83, U * 0.62, ls, { tiers: 6 });
  fir(g, a.w * 0.2, a.h * 0.8, U * 0.42, ls, { tiers: 5 });
  fir(g, -a.w * 0.04, a.h * 0.9, U * 0.5, ls, { tiers: 5 });
  shepherd(g, a.w * 0.34, a.h * 0.865, U * 0.15, 1);
  const R = rng(17);
  for (let i = 0; i < 6; i++) sheep(g, a.w * (0.42 + R() * 0.32), a.h * (0.87 + R() * 0.03), U * (0.045 + R() * 0.012), R() < 0.5 ? 1 : -1);
  flowers(g, env, [0, a.h * 0.86, a.w, fy - a.h * 0.86], 50, 9, ['#f6efe0', '#e85a4a', '#5b6fd6', '#f6c94a']);
}

export function fgEstany(g, env) {
  const { a, S, D, pr } = env, U = unit(a), fy = footY(a), ls = lightSide(S);
  const shoreY = a.h * 0.64;
  // town on its rise beyond the lake: real azimuth of Puigcerdà
  const pc = findPlace(D, 'Puigcerdà');
  const tx = pc ? Math.min(a.w * 0.8, Math.max(a.w * 0.3, pr.X(pc.x / 100))) : a.w * 0.55;
  const R = rng(5);
  g.fillStyle = '#6aa15a'; g.beginPath(); g.moveTo(-40, shoreY + 4); g.quadraticCurveTo(tx, shoreY - a.h * 0.07, a.w + 40, shoreY + 2); g.lineTo(a.w + 40, shoreY + 10); g.lineTo(-40, shoreY + 10); g.fill();
  for (let i = 0; i < 9; i++) {
    const hx = tx + (i - 4) * U * 0.075 + (R() - 0.5) * U * 0.03, hy = shoreY - a.h * 0.03 + Math.abs(i - 4) * a.h * 0.006;
    house(g, hx, hy, U * (0.05 + R() * 0.03), U * (0.045 + R() * 0.035), ls, { roof: R() < 0.3 ? '#b8553a' : '#535b7c', roofLit: R() < 0.3 ? '#d97a52' : '#7c86a8' });
  }
  tower(g, tx + U * 0.02, shoreY - a.h * 0.04, U * 0.07, U * 0.36, ls, { spire: 0.5 });
  // plane trees along the shore promenade
  for (let i = 0; i < 7; i++) { const x = a.w * (i / 6) + (i % 2 ? 6 : -4); if (Math.abs(x - tx) < U * 0.1) continue; broadleaf(g, x, shoreY + 4, U * (0.3 + (i % 3) * 0.04), ls, { seed: 11 + i }); }
  lake(g, env, shoreY + 2, a.h, { seed: 3 });
  // the trees' reflection
  g.fillStyle = 'rgba(40,90,80,.25)'; g.fillRect(-20, shoreY + 2, a.w + 40, a.h * 0.03);
  boat(g, a.w * 0.3, a.h * 0.76, U * 0.2, 1, { passenger: '#f1e3c3', parasol: '#e94f3a' });
  boat(g, a.w * 0.76, a.h * 0.7, U * 0.12, -1, { hull: '#2f5f9a', hat: '#f1e3c3' });
  // shore with a lantern and reeds in the foreground
  mound(g, env, [[-20, a.h * 0.86], [a.w * 0.35, a.h * 0.88], [a.w + 20, a.h * 0.92]], ['#8cc35a', '#3f7f4a']);
  g.strokeStyle = '#3f7a3e'; g.lineWidth = 2; for (let i = 0; i < 14; i++) { const x = a.w * 0.62 + i * U * 0.018; g.beginPath(); g.moveTo(x, a.h * 0.91); g.quadraticCurveTo(x - 4, a.h * 0.87, x - 2 + (i % 3) * 3, a.h * (0.83 + (i % 4) * 0.008)); g.stroke(); }
  flowers(g, env, [0, a.h * 0.885, a.w * 0.6, fy - a.h * 0.885], 22, 4, ['#f6efe0', '#e85a4a', '#f6c94a']);
}

export function fgLlivia(g, env) {
  const { a, S, D, pr } = env, U = unit(a), fy = footY(a), ls = lightSide(S);
  const lv = findPlace(D, 'Llívia');
  const hx = lv ? Math.min(a.w * 0.75, Math.max(a.w * 0.25, pr.X(lv.x / 100))) : a.w * 0.5;
  const hy = lv ? Math.min(a.h * 0.7, pr.Y(lv.y / 100)) : a.h * 0.6;
  // the village hill (puig) rising from the plain, houses climbing to the fortified church
  const hw = U * 0.5, top = hy - U * 0.2;
  g.fillStyle = '#7fb85a'; g.beginPath(); g.moveTo(hx - hw * 1.3, hy + U * 0.05); g.bezierCurveTo(hx - hw * 0.6, hy, hx - hw * 0.3, top, hx, top); g.bezierCurveTo(hx + hw * 0.3, top, hx + hw * 0.6, hy, hx + hw * 1.3, hy + U * 0.05); g.closePath(); g.fill();
  g.save(); g.clip(); g.fillStyle = '#5c9a52'; g.fillRect(ls < 0 ? hx + hw * 0.1 : hx - hw * 1.4, top - 10, hw * 1.3, U * 0.4); g.restore();
  const R = rng(23);
  const rows = [[-0.12, 3, 0.4], [-0.065, 5, 0.66], [0.0, 7, 0.92]];
  for (const [dy, n, spread] of rows) for (let i = 0; i < n; i++) {
    const x = hx + (i - (n - 1) / 2) * hw * spread * 2 / n + (R() - 0.5) * U * 0.03, y = hy + dy * U + U * 0.01 + (R() - 0.5) * U * 0.012 + Math.abs(i - (n - 1) / 2) * U * 0.008;
    house(g, x, y, U * (0.04 + R() * 0.03), U * (0.03 + R() * 0.025), ls, { roof: R() < 0.25 ? '#b8553a' : '#58607e', roofLit: R() < 0.25 ? '#d97a52' : '#7d86a6' });
  }
  church(g, hx + U * 0.02, top + U * 0.03, U * 0.22, ls);
  // foreground meadow, flock and shepherd
  mound(g, env, [[-20, a.h * 0.8], [a.w * 0.5, a.h * 0.77], [a.w + 20, a.h * 0.82]], ['#b9d96a', '#5a9c48'], { stripes: 3, stripeColor: 'rgba(255,240,170,.2)', rim: 'rgba(255,248,200,.6)' });
  const R2 = rng(41);
  for (let i = 0; i < 11; i++) sheep(g, a.w * (0.1 + R2() * 0.65), a.h * (0.83 + R2() * 0.05), U * (0.04 + R2() * 0.02), R2() < 0.6 ? 1 : -1);
  shepherd(g, a.w * 0.82, a.h * 0.88, U * 0.17, -1, { cape: '#3f4f7a', capeLit: '#5d70a3' });
  broadleaf(g, a.w * 0.96, a.h * 0.86, U * 0.55, ls, { seed: 2, crown: 0.36 });
  flowers(g, env, [0, a.h * 0.86, a.w, fy - a.h * 0.86], 40, 12, ['#f6efe0', '#e85a4a', '#f6c94a']);
}

export function fgPuigmal(g, env) {
  const { a, S } = env, U = unit(a), fy = footY(a), ls = lightSide(S);
  // summit ridge: faceted rock & alpine turf
  const ridge = [[-20, a.h * 0.7], [a.w * 0.3, a.h * 0.76], [a.w * 0.7, a.h * 0.83], [a.w + 20, a.h * 0.88]];
  mound(g, env, ridge, ['#a7b77a', '#6a8c5a'], { rim: 'rgba(255,248,215,.8)', rimW: 1.6 });
  rocks(g, a.w * 0.12, a.h * 0.8, U * 0.22, ls, 7, { n: 5 });
  rocks(g, a.w * 0.82, a.h * 0.9, U * 0.18, ls, 9, { n: 4 });
  // a summit cairn
  const cx = a.w * 0.2, cy = a.h * 0.735;
  for (let i = 0; i < 5; i++) { g.fillStyle = i % 2 ? '#cfc2b6' : '#a99db5'; g.beginPath(); g.ellipse(cx, cy - i * U * 0.022, U * (0.05 - i * 0.008), U * 0.014, 0, 0, TAU); g.fill(); }
  hiker(g, a.w * 0.44, a.h * 0.8, U * 0.25, 1, { point: true });
  hiker(g, a.w * 0.62, a.h * 0.835, U * 0.21, 1, { shirt: '#2f6fb8', shirtLit: '#5a93d6', sack: '#c8402e', cap: '#c8402e', stride: 0.2 });
  flowers(g, env, [0, a.h * 0.86, a.w, fy - a.h * 0.86], 26, 31, ['#5b6fd6', '#f6efe0', '#f6c94a']);
}

export function fgTren(g, env) {
  const { a, S } = env, U = unit(a), fy = footY(a), ls = lightSide(S);
  mound(g, env, [[-20, a.h * 0.7], [a.w * 0.6, a.h * 0.72], [a.w + 20, a.h * 0.7]], ['#a9d265', '#6aa84f']);
  // telegraph poles along the line
  const slope = -0.12, x0 = -a.w * 0.1, y0 = a.h * 0.79;
  g.strokeStyle = '#5a3a2a'; g.lineWidth = 1.6;
  for (let i = 0; i < 5; i++) { const x = a.w * (0.05 + i * 0.26), y = y0 + slope * (x - x0) - U * 0.04; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - U * 0.2); g.moveTo(x - U * 0.03, y - U * 0.18); g.lineTo(x + U * 0.03, y - U * 0.18); g.stroke(); }
  g.strokeStyle = 'rgba(60,40,40,.5)'; g.lineWidth = 0.7; g.beginPath();
  for (let i = 0; i < 4; i++) { const xa = a.w * (0.05 + i * 0.26), xb = xa + a.w * 0.26; const ya = y0 + slope * (xa - x0) - U * 0.22, yb = y0 + slope * (xb - x0) - U * 0.22; g.moveTo(xa, ya); g.quadraticCurveTo((xa + xb) / 2, (ya + yb) / 2 + 6, xb, yb); }
  g.stroke();
  train(g, x0, y0, a.w * 0.95, U * 0.13, slope);
  mound(g, env, [[-20, a.h * 0.87], [a.w * 0.5, a.h * 0.85], [a.w + 20, a.h * 0.86]], ['#c3de72', '#5f9f4a'], { rim: 'rgba(255,248,200,.6)' });
  cow(g, a.w * 0.25, a.h * 0.895, U * 0.11, 1);
  cow(g, a.w * 0.68, a.h * 0.885, U * 0.09, -1, { coat: '#8a4e2e', coatLit: '#b4743f' });
  flowers(g, env, [0, a.h * 0.87, a.w, fy - a.h * 0.87], 46, 5, ['#f6efe0', '#e85a4a', '#f6c94a', '#5b6fd6']);
}

export function fgPletes(g, env) {
  const { a, S } = env, U = unit(a), fy = footY(a), ls = lightSide(S);
  lake(g, env, a.h * 0.66, a.h, { top: '#d6eef0', mid: '#5fb0d8', deep: '#2a6fae', seed: 8, n: 18 });
  // granite shore with a stone hut and the flock
  mound(g, env, [[-20, a.h * 0.81], [a.w * 0.4, a.h * 0.83], [a.w + 20, a.h * 0.8]], ['#9fcb62', '#4f8a48'], { rim: 'rgba(255,248,210,.7)' });
  rocks(g, a.w * 0.9, a.h * 0.82, U * 0.2, ls, 3, { n: 4 });
  orri(g, a.w * 0.72, a.h * 0.815, U * 0.16, ls);
  fir(g, a.w * 0.04, a.h * 0.83, U * 0.5, ls, { tiers: 6, slim: 0.3 });
  fir(g, a.w * 0.15, a.h * 0.82, U * 0.32, ls, { tiers: 5, slim: 0.3 });
  const R = rng(8);
  for (let i = 0; i < 9; i++) sheep(g, a.w * (0.26 + R() * 0.4), a.h * (0.84 + R() * 0.04), U * (0.04 + R() * 0.014), R() < 0.5 ? 1 : -1);
  shepherd(g, a.w * 0.58, a.h * 0.87, U * 0.16, -1);
  flowers(g, env, [0, a.h * 0.86, a.w, fy - a.h * 0.86], 30, 2, ['#f6efe0', '#5b6fd6', '#f6c94a']);
}
