// «Ceres» — turns the baked information (elevation, forest, rivers, peaks, places) into a list of
// things to draw on a sheet of paper SW × SH units. Nothing here paints: every item only knows how
// to draw itself with the sketch engine, so the viewer can redraw any part at any zoom and seed.
import { hash2, h01 } from './sketch.js';
import * as T from './things.js';
import { layout, drawText } from './font.js';

const C = T.C, TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function vnoise(x, y, seed) {
  const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = h01(seed, ix * 7919 + iy * 104729), b = h01(seed, (ix + 1) * 7919 + iy * 104729), c = h01(seed, ix * 7919 + (iy + 1) * 104729), d = h01(seed, (ix + 1) * 7919 + (iy + 1) * 104729);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const SKY = 1, OUT = 2, MEADOW = 3, WOOD = 4, ALP = 5, ROCK = 6, FIELD = 7, FORE = 8;

export function buildScene(data, grid, SW, SH, portrait) {
  const items = [], sprites = [], villages = [];
  const add = (layer, ykey, x0, y0, x1, y1, minZ, draw) => { const it = { layer, ykey, x0, y0, x1, y1, minZ, seed: hash2(items.length + 1, 4711), draw, order: 0 }; items.push(it); return it; };

  // ---------- where the map sits on the sheet ----------
  const rot = (portrait ? -50 : 20) * Math.PI / 180, cr = Math.cos(rot), sr = Math.sin(rot);
  const horizon = Math.round(SH * (portrait ? 0.2 : 0.185));
  const k = portrait ? 1 : SH / 820, kb = Math.max(k, 0.66);   // small landscape screens get a smaller sheet
  let rx0 = 1e9, ry0 = 1e9, rx1 = -1e9, ry1 = -1e9;
  for (const [px, py] of data.hull) { const x = px * cr - py * sr, y = px * sr + py * cr; rx0 = Math.min(rx0, x); rx1 = Math.max(rx1, x); ry0 = Math.min(ry0, y); ry1 = Math.max(ry1, y); }
  const bx0 = portrait ? 3 : SW * 0.12, bx1 = portrait ? SW - 3 : SW * 0.88, by0 = horizon + (portrait ? 20 : -2), by1 = SH - (portrait ? SH * 0.07 : 16 * k);
  const m = Math.min((bx1 - bx0) / (rx1 - rx0), (by1 - by0) / (ry1 - ry0));
  const ox = (bx0 + bx1) / 2 - m * (rx0 + rx1) / 2, oy = (by0 + by1) / 2 - m * (ry0 + ry1) / 2;
  const toW = (px, py) => [ox + m * (px * cr - py * sr), oy + m * (px * sr + py * cr)];
  const U = clamp(m / 0.6, 1, 1.5);                 // size of things
  const Q = Math.sqrt(U) * 1.2;                     // weight of the crayon
  const north = [sr, -cr];                          // direction of north on the sheet (unit)

  // ---------- information lookups ----------
  const gd = grid.data, GWI = grid.width, GHI = grid.height;
  const info = (x, y) => { // world → [elev, forest, warm] or null outside
    const dx = (x - ox) / m, dy = (y - oy) / m, gx = ((dx * cr + dy * sr) / 2) | 0, gy = ((-dx * sr + dy * cr) / 2) | 0;
    if (gx < 0 || gy < 0 || gx >= GWI || gy >= GHI) return null;
    const j = (gy * GWI + gx) * 4;
    return gd[j] ? j : null;
  };
  const elevAt = (x, y) => { const j = info(x, y); return j === null ? 0 : 880 + gd[j] * 8; };

  // ---------- the sky furniture (decided first: the sky is scribbled around it) ----------
  const sunR = portrait ? 21 : 38 * kb, sun = { x: SW - sunR * 1.7, y: sunR * 1.7, r: sunR };
  const title = layout('LA CERDANYA');
  const tcap = portrait ? Math.min(31, (SW - sunR * 3.9 - 16) / title.w) : 44 * kb;
  const tx = portrait ? 11 : (SW - title.w * tcap) / 2, ty = (portrait ? 13 : 20 * k) + tcap;
  const clouds = portrait
    ? [{ x: SW * 0.17, y: horizon * 0.56, w: 78 }, { x: SW * 0.55, y: horizon * 0.7, w: 96 }, { x: SW * 0.86, y: horizon * 0.6 + 14, w: 54 }]
    : [{ x: SW * 0.09, y: 58 * k, w: 140 * kb }, { x: SW * 0.255, y: 108 * k, w: 100 * kb }, { x: SW * 0.735, y: 64 * k, w: 130 * kb }, { x: SW * 0.83, y: 126 * k, w: 96 * kb }, { x: SW * 0.44, y: 122 * k, w: 76 * kb }];
  const inHole = (x, y) => {
    if ((x - sun.x) ** 2 + (y - sun.y) ** 2 < (sun.r * 2.1) ** 2) return true;
    if (x > tx - 7 && x < tx + title.w * tcap + 7 && y > ty - tcap - 7 + 3 * Math.sin(x * 0.11) && y < ty + 8 + 3 * Math.sin(x * 0.07 + 1)) return true;
    for (const c of clouds) if (((x - c.x) / (c.w * 0.58)) ** 2 + ((y - c.y) / (c.w * 0.25)) ** 2 < 1) return true;
    return false;
  };

  // ---------- the ground raster: every cell belongs to one scribble patch ----------
  const res = 2, GW = Math.ceil(SW / res), GH = Math.ceil(SH / res);
  const G = { data: new Uint16Array(GW * GH), w: GW, h: GH, res }, cls = new Uint8Array(GW * GH);
  const patches = [null], pid = new Map();
  const fAng = portrait ? -1.32 : -0.45;            // the fields follow the valley
  const fca = Math.cos(fAng), fsa = Math.sin(fAng), FW = 15 * U, FH = 10.5 * U;
  const BLK = { [SKY]: 74, [OUT]: 86, [FORE]: 60, [MEADOW]: 44, [WOOD]: 48, [ALP]: 46, [ROCK]: 42 };
  const fore = SH - (portrait ? SH * 0.06 : 0);
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    const x = (gx + 0.5) * res, y = (gy + 0.5) * res, j = info(x, y);
    let c = 0, key = 0;
    if (j !== null) {
      const e = 880 + gd[j] * 8, f = gd[j + 1] / 255;
      if (e >= 2640) c = 0;
      else if (e >= 2300) c = ROCK;
      else if (f > 0.4) c = WOOD;
      else if (e < 1400) {
        // flat enough? compare with neighbours 3 grid cells away
        const a = gd[j + 12] || gd[j], b = gd[j - 12] || gd[j], cc = gd[j + GWI * 12] || gd[j], d = gd[j - GWI * 12] || gd[j];
        c = Math.abs(a - b) + Math.abs(cc - d) < (e < 1300 ? 30 : 20) ? FIELD : MEADOW;
      } else c = e > 1960 ? ALP : MEADOW;
    } else if (y < horizon + 5 * vnoise(x / 30, 3, 9) && !inHole(x, y)) c = SKY;
    else if (y >= horizon) c = y > fore + 6 * vnoise(x / 24, 7, 5) ? FORE : OUT;
    if (!c) continue;
    if (c === FIELD) {
      let a = x * fca + y * fsa + 5 * vnoise(x / 23, y / 23, 21), b = -x * fsa + y * fca + 5 * vnoise(x / 23, y / 23, 22);
      const row = Math.floor(b / FH); a += h01(31, row) * FW;
      const col = Math.floor(a / FW), fa = a - col * FW, fb = b - row * FH;
      if (fa < 1.3 || fb < 1.3) continue;         // paper left between the fields
      key = 7e6 + (col + 500) * 1000 + row + 500;
    } else {
      const s = BLK[c], wx = x + s * 0.5 * vnoise(x / s, y / s, 40 + c), wy = y + s * 0.5 * vnoise(x / s, y / s, 60 + c);
      key = c * 1e6 + (Math.floor(wx / s) + 100) * 1000 + Math.floor(wy / (s * 0.8)) + 100;
    }
    let id = pid.get(key);
    if (!id) { id = patches.length; pid.set(key, id); patches.push({ cls: c, key, x0: x, y0: y, x1: x, y1: y, n: 0, warm: 0, e: 0 }); }
    const p = patches[id];
    if (x < p.x0) p.x0 = x; if (x > p.x1) p.x1 = x; if (y < p.y0) p.y0 = y; if (y > p.y1) p.y1 = y; p.n++;
    if (j !== null) { p.warm += gd[j + 2]; p.e += gd[j]; }
    G.data[gy * GW + gx] = id; cls[gy * GW + gx] = c;
  }
  const clsAt = (x, y) => (x < 0 || y < 0 || x >= SW || y >= SH ? 0 : cls[((y / res) | 0) * GW + ((x / res) | 0)]);
  const PAL = {
    [SKY]: [C.sky, C.sky, C.sky2], [OUT]: ['#dbe98f', '#e2ec9c', '#d3e486'], [FORE]: [C.green, '#9fd060'],
    [MEADOW]: [C.green, '#a2cf63', C.lime, '#7fbf5c'], [WOOD]: ['#6fb95c', '#62ad5a', '#7cc060'], [ALP]: [C.olive, '#cdd77a', '#a9c66a'], [ROCK]: [C.rock2, C.lilac, '#b4b0dc'],
  };
  const FCOL = { cold: [C.green, C.lime, C.fresh, '#a2cf63', '#d5e27a'], warm: [C.yellow, C.wheat, '#f0c64f', C.ochre, '#e6dc6e'] };
  for (let id = 1; id < patches.length; id++) {
    const p = patches[id], h = hash2(p.key | 0, 17), r1 = h01(h, 1), r2 = h01(h, 2), r3 = h01(h, 3);
    const box = [p.x0 - res, p.y0 - res, p.x1 + res, p.y1 + res];
    let col, o, layer = 22;
    if (p.cls === FIELD) {
      const warm = p.warm / p.n / 255;
      col = (r1 < 0.2 + warm * 1.5 ? FCOL.warm : FCOL.cold)[(r2 * 5) | 0];
      o = { ang: fAng + [0, 1.5708, 0.7, -0.7, 0, 1.5708][(r3 * 6) | 0] + (r1 - 0.5) * 0.3, gap: (2.2 + r2 * 1.1) * Q, w: 1.9 * Q, over: 0.8, chunk: 6 };
      layer = 24;
    } else if (p.cls === SKY) {
      col = (p.y0 + p.y1) / 2 > horizon * 0.62 ? (r1 < 0.6 ? C.sky2 : C.sky) : (r1 < 0.8 ? C.sky : C.sky2);
      o = { ang: -0.55 + (r2 - 0.5) * 0.5, gap: 2.7 * Q, w: 2.9 * Q, over: 2.2, chunk: 4 }; layer = 10;
    } else if (p.cls === OUT || p.cls === FORE) {
      col = PAL[p.cls][(r1 * PAL[p.cls].length) | 0];
      o = { ang: -0.75 + (r2 - 0.5) * 0.9, gap: (p.cls === OUT ? 4.2 : 2.8) * Q, w: 3.2 * Q, over: 2.4, kind: p.cls === OUT ? 's' : 'c', chunk: 4 }; layer = 20;
    } else {
      col = PAL[p.cls][(r1 * PAL[p.cls].length) | 0];
      o = { ang: -0.8 + (r2 - 0.5) * 1.5, gap: (p.cls === WOOD ? 2.3 : 2.7) * Q, w: 2.5 * Q, over: 1.6, kind: p.cls === ROCK || p.cls === ALP ? 's' : 'c', chunk: 4 };
    }
    p.col = col;
    add(layer, id, box[0] - 4, box[1] - 4, box[2] + 4, box[3] + 4, 0, (sk) => sk.patch(G, id, box, col, o));
  }

  // things must not sit on top of each other: a coarse "taken" mask
  const taken = new Uint8Array(GW * GH);
  const mark = (x, y, r) => { for (let yy = Math.max(0, ((y - r) / res) | 0); yy <= Math.min(GH - 1, ((y + r) / res) | 0); yy++) for (let xx = Math.max(0, ((x - r) / res) | 0); xx <= Math.min(GW - 1, ((x + r) / res) | 0); xx++) taken[yy * GW + xx] = 1; };
  const markBox = (x0, y0, x1, y1) => { for (let yy = Math.max(0, (y0 / res) | 0); yy <= Math.min(GH - 1, (y1 / res) | 0); yy++) for (let xx = Math.max(0, (x0 / res) | 0); xx <= Math.min(GW - 1, (x1 / res) | 0); xx++) taken[yy * GW + xx] = 1; };
  const isFree = (x, y, r) => { for (const [dx, dy] of [[0, 0], [-r, 0], [r, 0], [0, -r], [0, r]]) { const xx = ((x + dx) / res) | 0, yy = ((y + dy) / res) | 0; if (xx < 0 || yy < 0 || xx >= GW || yy >= GH || taken[yy * GW + xx]) return false; } return true; };

  // ---------- sky: title, sun, rainbow, far mountains ----------
  const TCOLS = [C.red, C.orange, C.fresh, C.sky, C.violet, C.pink, C.sun, C.river, C.poppy, C.fir, C.orange];
  add(18, 0, tx - 6, ty - tcap - 8, tx + title.w * tcap + 8, ty + 10, 0, (sk) => { sk.tag = 1; drawText(sk, title, tx, ty, tcap, C.red, tcap * 0.115, { cols: TCOLS, kind: 'c', passes: 2, wonk: 0.09, wob: tcap * 0.02 }); sk.tag = 0; });
  add(16, 0, sun.x - sun.r * 1.2, sun.y - sun.r * 1.2, sun.x + sun.r * 1.2, sun.y + sun.r * 1.2, 0, (sk) => T.sunDisc(sk, sun.x, sun.y, sun.r));
  sprites.push({ x0: sun.x - sun.r * 2.3, y0: sun.y - sun.r * 2.3, x1: sun.x + sun.r * 2.3, y1: sun.y + sun.r * 2.3, minZ: 0, seed: 501, draw: (sk, tk) => T.sunRays(sk, sun.x, sun.y, sun.r, tk >> 1) });
  const rb = { x: SW * (portrait ? 0.36 : 0.25), y: horizon + (portrait ? 26 : 34 * k), r: portrait ? 96 : 150 * k };
  add(12, 0, rb.x - rb.r - 6, rb.y - rb.r - 6, rb.x + rb.r + 6, rb.y + 4, 0, (sk) => T.rainbow(sk, rb.x, rb.y, rb.r, horizon - 3));
  clouds.forEach((c, i) => sprites.push({ x0: c.x - c.w * 0.7 - 8, y0: c.y - c.w * 0.5, x1: c.x + c.w * 0.7 + 8, y1: c.y + c.w * 0.3, minZ: 0, seed: 601 + i, draw: (sk, tk) => T.cloud(sk, c.x + Math.sin(tk * 0.021 + i * 2.1) * c.w * 0.07, c.y, c.w, true) }));
  // far, pale mountains along the horizon
  for (let x = -10, k = 0; x < SW + 20; k++) {
    const h = (17 + 17 * h01(71, k)) * U, hw = h * (0.75 + 0.4 * h01(72, k)), cx = x + hw * 0.8, by = horizon + 9;
    x += hw * (1.1 + 0.5 * h01(73, k));
    add(14, k, cx - hw - 3, by - h - 3, cx + hw + 3, by + 3, 0, (sk) => {
      const ax = cx + sk.J(hw * 0.15), tri = [cx - hw, by, ax - hw * 0.3, by - h * 0.62, ax, by - h, ax + hw * 0.35, by - h * 0.55, cx + hw, by];
      sk.erase([cx - hw, by + 2, ax, by - h, cx + hw, by + 2], 0.85);
      sk.fill(tri, k % 2 ? C.far : '#b9b2e6', { ang: -1 + sk.R() * 0.4, gap: 2.5, w: 2.3, kind: 's', over: 1 });
      const s0 = [ax - hw * 0.2, by - h * 0.72, ax, by - h, ax + hw * 0.22, by - h * 0.7, ax + hw * 0.08, by - h * 0.78, ax, by - h * 0.66, ax - hw * 0.1, by - h * 0.8];
      sk.erase(s0, 0.95);
      sk.tag = 1; sk.line(tri, '#7f8fd0', 0.9, { passes: 2, wob: 0.6, over: 0.8, alpha: 0.85 }); sk.tag = 0;
    });
  }

  // ---------- rivers and lakes ----------
  const riverPts = []; // for trees/fish along the Segre
  for (const rv of data.rivers) {
    const pts = rv.map(([px, py, a]) => { const w = toW(px, py); return [w[0], w[1], a]; });
    // smooth the staircase of the flow grid
    for (let pass = 0; pass < 2; pass++) for (let i = 1; i < pts.length - 1; i++) { pts[i][0] = (pts[i - 1][0] + 2 * pts[i][0] + pts[i + 1][0]) / 4; pts[i][1] = (pts[i - 1][1] + 2 * pts[i][1] + pts[i + 1][1]) / 4; }
    for (let i = 0; i < pts.length - 1; i += 6) {
      const seg = pts.slice(i, i + 7); if (seg.length < 2) break;
      const acc = seg[seg.length - 1][2], big = acc >= 9000, mid = acc >= 3200, shown = acc >= 5200;
      const flat = []; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, len = 0;
      // resample and make it wavy like a child's river
      for (let k = 0; k < seg.length - 1; k++) {
        const [ax, ay] = seg[k], [bx, by] = seg[k + 1], d = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(d / 2.5));
        for (let s = 0; s < n; s++) {
          const t = s / n, wv = big ? Math.sin((len + d * t) * 0.75 + i) * 1.1 * U : mid ? Math.sin((len + d * t) * 0.9) * 0.5 : 0;
          const x = ax + (bx - ax) * t - ((by - ay) / d) * wv, y = ay + (by - ay) * t + ((bx - ax) / d) * wv;
          flat.push(x, y); x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
        }
        len += d;
      }
      const last = seg[seg.length - 1]; flat.push(last[0], last[1]);
      if (flat.length < 4) continue;
      const w = big ? clamp(1.7 + Math.sqrt(acc) / 130, 2.2, 4.6) * Q : mid ? 1.25 * Q : 0.75;
      if (big) { for (let k = 0; k < flat.length; k += 6) { riverPts.push([flat[k], flat[k + 1], w]); mark(flat[k], flat[k + 1], w * 0.7); } }
      add(30, big ? 2 : mid ? 1 : 0, x0 - 6, y0 - 6, x1 + 6, y1 + 6, big || shown ? 0 : mid ? 1.35 : 1.9, (sk) => {
        if (big) {
          sk.eraseLine(flat, w * 1.5, 0.85);
          sk.line(flat, C.water, w * 1.25, { passes: 2, smooth: true, kind: 'c', wob: 0.4, over: 0.5, alpha: 0.95 });
          sk.tag = 1; sk.line(flat, C.river, w * 0.42, { passes: 2, smooth: true, kind: 'c', wob: w * 0.3, over: 0.4 }); sk.tag = 0;
        } else if (mid) { sk.tag = 1; sk.line(flat, C.river, w, { passes: 2, smooth: true, kind: 'c', wob: 0.45, over: 0.5, alpha: 0.9 }); sk.tag = 0; }
        else { sk.tag = 1; sk.line(flat, C.river, w, { passes: 1, smooth: true, wob: 0.3, over: 0.4, alpha: 0.85 }); sk.tag = 0; }
      });
    }
  }
  const lake = (x, y, rx, ry, minZ) => {
    mark(x, y, Math.max(rx, ry));
    add(31, y, x - rx - 4, y - ry - 4, x + rx + 4, y + ry + 4, minZ, (sk) => {
      const ring = sk.ell(x, y, rx, ry, 11, 0.1);
      sk.erase(ring, 0.9);
      sk.fill(ring, C.water, { ang: 0.05, gap: Math.max(0.9, ry * 0.2), w: Math.max(1, ry * 0.22), over: 0.4, chunk: 7 });
      sk.tag = 1; sk.line(ring, C.river, Math.max(0.6, ry * 0.11), { passes: 2, close: true, smooth: true, kind: 'c', over: 0.6 }); sk.tag = 0;
    });
  };
  for (const [px, py, w, h] of data.lakes) { const [x, y] = toW(px, py); lake(x, y, Math.max(3.5, (Math.max(w, h) * m) / 2 * 0.8), Math.max(2.4, (Math.min(w, h) * m) / 2 * 0.8), 0); }

  // ---------- villages (pushed apart a little, as on any picture map) ----------
  const RAD = [0, 3.6 * U, 7.8 * U, 14 * U, 23.5 * U];
  const vs = data.places.map((p, i) => { const [x, y] = toW(p.x, p.y); return { i, p, x, y, hx: x, hy: y, r: RAD[p.p], pr: p.p }; }).sort((a, b) => b.pr - a.pr || a.i - b.i);
  for (let it = 0; it < 40; it++) for (let a = 0; a < vs.length; a++) for (let b = a + 1; b < vs.length; b++) {
    const A = vs[a], B = vs[b], dx = B.x - A.x, dy = (B.y - A.y) * 1.25, d = Math.hypot(dx, dy) || 0.01, min = (A.r + B.r) * (B.pr === 1 ? 0.92 : 1.02);
    if (d >= min) continue;
    const push = (min - d) * 0.5, ux = dx / d, uy = dy / d / 1.25;
    if (A.pr > B.pr) { B.x += ux * push * 2; B.y += uy * push * 2; } else { A.x -= ux * push; A.y -= uy * push; B.x += ux * push; B.y += uy * push; }
  }
  const WALLS = [C.cream, C.peach, null, C.cream, '#f3d9ea', null], ROOFS = [C.red, C.red, '#d8402a', '#ee5a34', C.brown, '#c9452f'];
  for (const v of vs) {
    // keep a displaced village within reach of its true spot
    const dd = Math.hypot(v.x - v.hx, v.y - v.hy), lim = v.pr === 1 ? 9 * U : 13 * U;
    if (dd > lim) { v.x = v.hx + ((v.x - v.hx) / dd) * lim; v.y = v.hy + ((v.y - v.hy) / dd) * lim; }
    const h = hash2(v.i + 1, 991), pr = v.pr, B = [];
    const s = [0, 4.1, 6.3, 7.3, 8.2][pr] * U;
    if (pr === 4) {
      B.push(['church', 0.1, -0.55, 1.15]);
      for (const [dx, dy] of [[-1.95, -0.5], [1.75, -0.6], [-2.6, 0.2], [-1.2, 0.3], [0.05, 0.5], [1.2, 0.35], [2.45, 0.15], [-0.6, 0.95], [0.8, 1.0]]) B.push(['house', dx, dy, 0.92 + 0.2 * h01(h, B.length)]);
    } else if (pr === 3) {
      B.push(['church', 0, -0.3, 1]);
      for (const [dx, dy] of [[-1.4, 0.05], [1.3, 0.1], [-0.5, 0.6], [0.7, 0.62]]) B.push(['house', dx, dy, 0.9 + 0.2 * h01(h, B.length)]);
    } else if (pr === 2) {
      const k = h % 3;
      if (k === 0) B.push(['church', 0.35, -0.1, 0.72], ['house', -0.5, 0.25, 1]);
      else if (k === 1) B.push(['house', -0.55, -0.05, 1], ['house', 0.55, 0.12, 0.9], ['house', 0.05, 0.6, 0.85]);
      else B.push(['house', -0.5, 0, 1], ['house', 0.55, 0.15, 0.95]);
    } else B.push(['house', 0, 0, 1]);
    if (v.p.n === 'Llívia') B.push(['tower', 1.9, -0.75, 1.1]);
    if (v.p.n === 'Bellver de Cerdanya') B.push(['tower', -1.9, -0.6, 1.2]);
    if (v.p.n === 'Montlluís') B.push(['tower', 1.0, -0.35, 0.9], ['tower', -1.15, -0.3, 0.9]);
    B.sort((a, b) => a[2] - b[2]);
    const top = pr === 4 ? s * 3.1 : pr === 3 ? s * 2.5 : pr === 2 ? s * 1.9 : s * 1.3;
    v.s = s; v.top = top; v.minZ = pr === 1 ? 2.1 : 0;
    v.cx = v.x; v.cy = v.y - top * 0.35;
    const ch = B.find((b) => b[0] === 'house') || B[0];
    v.smoke = [v.x + (ch[1] + 0.26 * ch[3]) * s, v.y + ch[2] * s * 0.62 - 1.12 * s * ch[3]];
    v.draw = (sk) => {
      B.forEach(([kind, dx, dy, k], bi) => {
        sk.item(v.seed + bi * 7919);
        const x = v.x + dx * s, y = v.y + dy * s * 0.62;
        if (kind === 'church') T.church(sk, x, y, s * k);
        else if (kind === 'tower') T.tower(sk, x, y, s * k);
        else T.house(sk, x, y, s * k, WALLS[hash2(h, bi) % WALLS.length], ROOFS[hash2(h, bi + 50) % ROOFS.length], bi === B.indexOf(ch));
      });
    };
    v.seed = hash2(v.i + 7, 31337);
    add(50, v.y, v.x - v.r - s, v.y - top - 3, v.x + v.r + s, v.y + s + 2, v.minZ, v.draw);
    if (pr >= 2) mark(v.x, v.y - top * 0.3, v.r + 1.5);
    sprites.push({ x0: v.smoke[0] - s, y0: v.smoke[1] - s * 2.2, x1: v.smoke[0] + s * 2, y1: v.smoke[1] + 1, minZ: pr === 1 ? 2.6 : 0, seed: 700 + v.i, draw: (sk, tk) => T.smoke(sk, v.smoke[0], v.smoke[1], s * (pr >= 3 ? 1.35 : 1.55), tk * 0.55 + v.i) });
    villages.push(v);
  }
  // Puigcerdà: its lake and a duck
  const pc = vs.find((v) => v.pr === 4);
  if (pc) {
    const lx = pc.x + north[0] * 19 * U - 4 * U, ly = pc.y - pc.top * 0.4 + north[1] * 17 * U;
    lake(lx, ly, 7.5 * U, 4.2 * U, 0);
    add(41, ly + 1, lx - 5 * U, ly - 6 * U, lx + 5 * U, ly + 3 * U, 0, (sk) => T.duck(sk, lx + 1.5 * U, ly + 1.2 * U, 5 * U, -1));
    add(41, ly + 2, lx - 7 * U, ly - 6 * U, lx + 7 * U, ly + 3 * U, 2, (sk) => T.duck(sk, lx - 3.5 * U, ly + 0.6 * U, 2.6 * U, 1));
  }

  // ---------- the little yellow train ----------
  const stops = ['Enveig', 'Ur', "la Guingueta d'Ix", 'Oceja', 'Santa Llocaia', 'Er', 'Sallagosa', 'Estavar', 'Odelló', 'Bolquera', 'la Cabanassa', 'Planès']
    .map((n) => vs.find((v) => v.p.n === n)).filter(Boolean).map((v) => [v.x + 0.5 * v.r, v.y + 3.2 * U + (v.pr >= 3 ? 4 * U : 0)]);
  const track = [];
  if (stops.length > 3) {
    for (let i = 0; i < stops.length - 1; i++) {
      const p0 = stops[Math.max(0, i - 1)], p1 = stops[i], p2 = stops[i + 1], p3 = stops[Math.min(stops.length - 1, i + 2)];
      const n = Math.max(2, Math.round(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 3));
      for (let s = 0; s < n; s++) {
        const t = s / n, t2 = t * t, t3 = t2 * t;
        track.push([0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
          0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3)]);
      }
    }
    track.push(stops[stops.length - 1]);
    for (let i = 0; i < track.length - 1; i += 8) {
      const seg = track.slice(i, i + 9), flat = seg.flat();
      let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const [x, y] of seg) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
      add(32, 0, x0 - 3, y0 - 3, x1 + 3, y1 + 3, 0, (sk) => {
        sk.eraseLine(flat, 2.2 * U, 0.7);
        sk.tag = 1; sk.line(flat, C.brown, 0.8 * Q, { passes: 1, smooth: true, wob: 0.2, over: 0.2 });
        for (let k = 0; k < seg.length - 1; k++) {
          const [ax, ay] = seg[k], [bx, by] = seg[k + 1], d = Math.hypot(bx - ax, by - ay) || 1, nx = (-(by - ay) / d) * 1.1 * U, ny = ((bx - ax) / d) * 1.1 * U;
          sk.line([ax - nx, ay - ny, ax + nx, ay + ny], C.brown, 0.65, { passes: 1, over: 0.3, wob: 0.15 });
        }
        sk.tag = 0;
      });
    }
    sprites.push({ x0: 0, y0: 0, x1: SW, y1: SH, minZ: 0, seed: 811, draw: (sk, tk) => {
      const period = 520, ph = (tk % period) / period, f = ph < 0.5 ? ph * 2 : 2 - ph * 2, pos = clamp(f * 1.1 - 0.05, 0, 1) * (track.length - 2);
      const i = Math.floor(pos), t = pos - i, a = track[i], b = track[Math.min(track.length - 1, i + 1)], dir = ph < 0.5 ? 1 : -1;
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      if (!sk.sees(x - 20, y - 12, x + 20, y + 6)) return;
      T.train(sk, x, y - 0.3 * U, 3.6 * U, dir * (b[0] - a[0]) >= 0 ? 0 : Math.PI, 3);
    } });
  }

  // ---------- names ----------
  const labels = [];
  const hitBox = (b, list) => { for (const o of list) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) return true; return false; };
  const vboxes = vs.filter((v) => v.pr >= 2).map((v) => [v.x - v.r * 0.95, v.y - v.top * 0.85, v.x + v.r * 0.95, v.y + 1, v]);
  const hboxes = vs.filter((v) => v.pr === 1).map((v) => [v.x - v.r, v.y - v.top, v.x + v.r, v.y + 0.5, v]);
  const placed = [];
  const LS = portrait ? 1 : 1.5, SIZES = [null, [2.5, 1.9, 1.45, 1.1], [5.7, 5.2, 4.4, 3.5, 2.7, 2.1], [7, 6.3, 5.7, 5.2], [9, 7.5]], LCOL = [null, '#5a5560', '#4a2f5a', '#1f4fa0', '#c8281e'];
  const STAR = ['Montlluís', "la Guingueta d'Ix", 'Alp', 'Oceja', 'Martinet', 'Ger', 'Das', 'Meranges', 'Lles de Cerdanya'];   // written first among their peers
  for (const v of [...vs].sort((a, b) => b.pr - a.pr || STAR.includes(b.p.n) - STAR.includes(a.p.n))) {
    const name = v.p.n, words = name.split(' ');
    let lines = [name];
    if (name.length > 10 && words.length > 1) { let best = 1, bd = 1e9; for (let k = 1; k < words.length; k++) { const d = Math.abs(words.slice(0, k).join(' ').length - words.slice(k).join(' ').length); if (d < bd) { bd = d; best = k; } } lines = [words.slice(0, best).join(' '), words.slice(best).join(' ')]; }
    const lays = lines.map((l) => layout(l)), wEm = Math.max(...lays.map((l) => l.w));
    let done = null;
    const sizes = SIZES[v.pr];
    for (let si = 0; si < sizes.length && !done; si++) {
      const cap = sizes[si] * LS, W = wEm * cap, lh = cap * 1.5, H = lh * lines.length - cap * 0.3, pad = cap * 0.28;
      const below = v.y + cap * 0.55, above = v.y - v.top - H - cap * 0.5, mid = v.y - v.top * 0.45 - H / 2, right = v.x + v.r + cap * 0.3, left = v.x - v.r - cap * 0.3 - W;
      const cands = [[v.x - W / 2, below], [right, mid], [left, mid], [v.x - W / 2, above],
        [v.x - W * 0.2, below], [v.x - W * 0.8, below], [v.x - W * 0.2, above], [v.x - W * 0.8, above],
        [right, mid + H * 0.8], [left, mid + H * 0.8], [right, mid - H * 0.8], [left, mid - H * 0.8],
        [v.x + v.r * 0.4, below], [v.x - v.r * 0.4 - W, below], [v.x + v.r * 0.6, above + H * 0.4], [v.x - v.r * 0.6 - W, above + H * 0.4],
        [v.x - W / 2, below + cap * 0.9], [v.x - W / 2, above - cap * 0.9], [right + cap, mid], [left - cap, mid]];
      for (const [lx, ly] of cands) {
        const b = [lx - pad, ly - pad, lx + W + pad, ly + H + pad];
        if (b[0] < 2 || b[2] > SW - 2 || b[3] > SH - 3 || b[1] < horizon - 10) continue;
        if (hitBox(b, placed)) continue;
        if (hitBox(b, vboxes.filter((o) => o[4] !== v))) continue;
        if (v.pr === 1 && hitBox(b, hboxes.filter((o) => o[4] !== v))) continue;
        done = { x: lx, y: ly, cap, W, H, lh, b, first: si === 0 };
        break;
      }
    }
    if (!done) { const cap = sizes[sizes.length - 1] * LS * 0.8, W = wEm * cap, lh = cap * 1.5, H = lh * lines.length - cap * 0.3; done = { x: v.x - W / 2, y: v.y + cap * 0.5, cap, W, H, lh, b: [v.x - W / 2, v.y, v.x + W / 2, v.y + H] }; }
    placed.push(done.b);
    const minZ = done.first && v.pr >= 2 ? 0 : Math.max(v.minZ, 4.9 / done.cap), col = LCOL[v.pr], L = done;
    if (minZ < 1.2) markBox(L.b[0], L.b[1], L.b[2], L.b[3]);
    v.label = { box: L.b, minZ };
    const lw = Math.max(0.45, L.cap * 0.125);
    add(60, v.pr * 1000 + v.y / 100, L.b[0] - 2, L.b[1] - 3, L.b[2] + 2, L.b[3] + 2, minZ, (sk) => {
      lays.forEach((lay, li) => {
        const lx = L.x + (L.W - lay.w * L.cap) / 2, by = L.y + L.cap + li * L.lh;
        sk.line([lx + L.cap * 0.2, by - L.cap * 0.45, lx + lay.w * L.cap - L.cap * 0.2, by - L.cap * 0.45], '#fffdf6', L.cap * 1.42, { passes: 2, kind: 'w', over: 0.12, wob: L.cap * 0.05, alpha: 0.85 });
      });
      sk.tag = 1;
      lays.forEach((lay, li) => drawText(sk, lay, L.x + (L.W - lay.w * L.cap) / 2, L.y + L.cap + li * L.lh, L.cap, col, lw, { passes: v.pr >= 3 ? 2 : 1, wonk: 0.06 }));
      sk.tag = 0;
    });
  }

  // ---------- mountains: the real summits, drawn as a child draws mountains ----------
  const kH = 0.031 * (m / 0.6);
  const peaks = [];
  for (const [px, py, e] of data.peaks) {
    const [x, y] = toW(px, py);
    const rocky = e >= 2180;
    if (!rocky && e < 1650) continue;
    const h = rocky ? clamp((e - 1560) * kH, 14 * U, 46 * U) : clamp((e - 1250) * kH * 0.62, 9 * U, 22 * U);
    const hw = h * (rocky ? 0.56 + 0.22 * h01(px, py) : 1.05 + 0.3 * h01(px, py));
    const cand = { x, y: y + h * 0.36, h, hw, e, rocky, seed: hash2(px * 1000 + py, 5) };
    let ok = true;
    for (const p of peaks) { const dx = (cand.x - p.x) / (0.74 * (hw + p.hw)), dy = (cand.y - p.y) / (0.36 * (h + p.h)); if (dx * dx + dy * dy < 1) { ok = false; break; } }
    if (!ok) continue;
    // a hill must not bury a village
    if (!rocky || e < 2450) { for (const v of vs) if (v.pr >= 2 && Math.abs(v.x - cand.x) < hw * 0.8 + v.r && v.y > cand.y - h - 2 && v.y - v.top < cand.y + 2) { ok = false; break; } }
    if (ok) peaks.push(cand);
  }
  for (const p of peaks) {
    const { x, y, h, hw, e } = p, snow = e >= 2520, wooded = clsAt(x, y - h * 0.36) === WOOD;
    add(40, y, x - hw * 1.25 - 3, y - h - 5, x + hw * 1.25 + 3, y + 4, 0, (sk) => {
      if (p.rocky) {
        const ax = x + (sk.R() - 0.5) * hw * 0.3, ay = y - h, lx = x - hw * (0.95 + sk.R() * 0.25), rx = x + hw * (0.95 + sk.R() * 0.25), ly = y + sk.R() * 2 - 1, ry = y + sk.R() * 2 - 1;
        const tl = 0.42 + sk.R() * 0.2, tr = 0.4 + sk.R() * 0.25;
        const klx = ax + (lx - ax) * tl - hw * (0.02 + sk.R() * 0.12), kly = ay + (ly - ay) * tl, krx = ax + (rx - ax) * tr + hw * (sk.R() * 0.14 - 0.02), kry = ay + (ry - ay) * tr;
        const poly = [lx, ly, klx, kly, ax, ay, krx, kry, rx, ry];
        sk.erase([lx - 0.5, ly + 1, klx - 0.5, kly, ax, ay - 0.5, krx + 0.5, kry, rx + 0.5, ry + 1], 0.9);
        sk.fill(poly, [C.rock, C.rock2, '#8a8fc4'][(p.seed >>> 3) % 3], { ang: -1.05 + sk.R() * 0.3, gap: 2.1 * Q, w: 2.2 * Q, over: 0.7 });
        sk.fill([lx, ly, klx, kly, ax, ay, x + hw * 0.1, y], C.rockDark, { ang: 1.0 + sk.R() * 0.3, gap: 2.9 * Q, w: 1.9 * Q, kind: 's', over: 0.4 });
        // a green foot so it grows out of the meadows
        const f = 0.24 + sk.R() * 0.1;
        sk.fill([lx, ly, lx + (klx - lx) * f * 1.6, ly + (kly - ly) * f * 1.6, x - hw * 0.3, y - h * f * 0.7, x, y - h * f, x + hw * 0.35, y - h * f * 0.75, rx + (krx - rx) * f * 1.6, ry + (kry - ry) * f * 1.6, rx, ry], wooded ? C.fir : C.fresh, { ang: -0.3 + sk.R() * 0.5, gap: 2.4 * Q, w: 2.1 * Q, kind: wooded ? 'c' : 's', over: 0.9 });
        if (snow) {
          const t = clamp(0.3 + (e - 2520) / 1400, 0.3, 0.52);
          const at = (tt, left) => { const kt = left ? tl : tr, kx = left ? klx : krx, ky = left ? kly : kry, ex = left ? lx : rx, ey = left ? ly : ry; return tt <= kt ? [ax + (kx - ax) * (tt / kt), ay + (ky - ay) * (tt / kt)] : [kx + (ex - kx) * ((tt - kt) / (1 - kt)), ky + (ey - ky) * ((tt - kt) / (1 - kt))]; };
          const a = at(t, true), b = at(t * (0.85 + sk.R() * 0.3), false), cap = [a[0], a[1]];
          const nz = 4;
          for (let i = 1; i < nz; i++) { const tt = i / nz, zx = a[0] + (b[0] - a[0]) * tt, zy = a[1] + (b[1] - a[1]) * tt + (i % 2 ? h * 0.1 : -h * 0.07) + (sk.R() - 0.5) * h * 0.05; cap.push(zx, zy); }
          cap.push(b[0], b[1]);
          const full = cap.concat([ax + 0.3, ay - 0.3]);
          sk.erase(full, 0.97);
          sk.fill([a[0], a[1], cap[2], cap[3], ax, ay], C.sky2, { ang: 1.1, gap: 2.6 * Q, w: 1.3 * Q, kind: 's', over: 0.2 });
          sk.tag = 1; sk.line(cap, C.rockDark, 0.8 * Q, { passes: 1, wob: 0.3, over: 0.3, seg: 99 }); sk.tag = 0;
        }
        sk.tag = 1; sk.line(poly, C.ink, 1.05 * Q, { passes: 2, wob: 0.75 * Q, over: 1.2, seg: 6 * U }); sk.tag = 0;
      } else {
        const ring = [];
        for (let i = 0; i <= 8; i++) { const a = Math.PI + (i / 8) * Math.PI; ring.push(x + Math.cos(a) * hw * (1 + (sk.R() - 0.5) * 0.08), y - Math.pow(Math.abs(Math.sin(a)), 0.75) * h * (1 + (sk.R() - 0.5) * 0.12)); }
        sk.erase(ring, 0.75);
        sk.fill(ring, wooded ? C.fresh : [C.green, '#7fbf5c', '#9ccd62'][(p.seed >>> 3) % 3], { ang: -0.9 + sk.R() * 1.4, gap: 2.3 * Q, w: 2.4 * Q, over: 0.9 });
        sk.fill([ring[8], ring[9], ring[12], ring[13], ring[16], ring[17], x + hw * 0.3, y], C.lime, { ang: 0.9, gap: 3 * Q, w: 2 * Q, kind: 's', over: 0.3 });
        sk.tag = 1; sk.line(ring, C.fir, 0.95 * Q, { passes: 2, smooth: true, wob: 0.5, over: 1 }); sk.tag = 0;
      }
    });
  }

  // ---------- firs on the wooded slopes, lollipop trees on the plain ----------
  const firRow = (sx, sy, off, size, minZ, salt) => {
    for (let gy = 0, y = horizon; y < SH; y += sy, gy++) for (let x = (gy % 2) * sx * 0.5 + off; x < SW; x += sx) {
      const k = hash2((x * 13) | 0, ((y * 7) | 0) + salt), fx = x + (h01(k, 1) - 0.5) * sx * 0.6, fy = y + (h01(k, 2) - 0.5) * sy * 0.5;
      if (clsAt(fx, fy) !== WOOD || !isFree(fx, fy - size * 0.4, size * 0.3)) continue;
      const s = size * (0.8 + 0.45 * h01(k, 3)), col = h01(k, 4) < 0.6 ? C.fir : C.firDark;
      add(40, fy, fx - s * 0.55, fy - s * 1.1, fx + s * 0.55, fy + 1.5, minZ, (sk) => T.fir(sk, fx, fy, s, col, C.fresh));
    }
  };
  firRow(10.4 * U, 8.4 * U, 0, 10 * U, 0, 0);
  firRow(10.4 * U, 8.4 * U, 5.2 * U, 5.6 * U, 1.9, 99);
  // trees along the Segre and dotted over the low meadows
  riverPts.forEach(([x, y, w], i) => {
    if (i % 2) return;
    const side = i % 4 ? 1 : -1, tx2 = x + side * (w + 3.4 * U) + (h01(i, 5) - 0.5) * 3, ty2 = y + (h01(i, 6) - 0.2) * 3 * U, s = (6 + 3 * h01(i, 7)) * U;
    if (clsAt(tx2, ty2) === 0 || !isFree(tx2, ty2 - s * 0.4, s * 0.3)) return;
    const big = i % 8 < 2;
    if (big) mark(tx2, ty2 - s * 0.5, s * 0.3);
    add(40, ty2, tx2 - s * 0.5, ty2 - s * 1.1, tx2 + s * 0.5, ty2 + 1.5, big ? 0 : 1.5, (sk) => T.tree(sk, tx2, ty2, s, i % 3 ? C.fresh : C.green, i % 5 === 0));
  });
  const scatter = (step, salt, fn) => { for (let y = horizon + 4; y < SH - 4; y += step) for (let x = 4; x < SW - 4; x += step) { const k = hash2(((x * 31) | 0) + salt, (y * 17) | 0); fn(x + (h01(k, 1) - 0.5) * step * 0.8, y + (h01(k, 2) - 0.5) * step * 0.8, k); } };
  scatter(21 * U, 1, (x, y, k) => {
    const c = clsAt(x, y); if (c !== MEADOW && c !== FIELD) return; if (elevAt(x, y) > 1650 || h01(k, 3) > 0.42) return;
    const s = (5.5 + 3 * h01(k, 4)) * U; if (!isFree(x, y - s * 0.4, s * 0.35)) return;
    const big = h01(k, 5) < 0.4;
    if (big) mark(x, y - s * 0.5, s * 0.3);
    add(40, y, x - s * 0.5, y - s * 1.1, x + s * 0.5, y + 1.5, big ? 0 : 1.6, (sk) => T.tree(sk, x, y, s, h01(k, 6) < 0.5 ? C.fresh : '#6fb85a', h01(k, 7) < 0.3));
  });

  // ---------- animals, bales, flowers ----------
  const SPOT = [C.black, C.brown, C.black, '#b5632e'];
  const herd = (step, salt, size, minZ, chance) => scatter(step, salt, (x, y, k) => {
    const c = clsAt(x, y); if ((c !== MEADOW && c !== ALP && c !== FIELD) || h01(k, 3) > chance) return;
    const s = size * (0.85 + 0.3 * h01(k, 4)); if (!isFree(x, y - s * 0.35, s * 0.5)) return;
    mark(x, y - s * 0.35, s * 0.55);
    const e = elevAt(x, y), woolly = e > 1500 && h01(k, 5) < 0.55;
    if (woolly) {
      const n = 2 + (hash2(k, 6) % 3), dir = h01(k, 7) < 0.5 ? 1 : -1, ss = s * 0.62;
      for (let i = 0; i < n; i++) {
        const sx = x + (i - (n - 1) / 2) * ss * 1.15 + (h01(k, 10 + i) - 0.5) * ss * 0.4, sy = y + (h01(k, 20 + i) - 0.5) * ss * 0.9;
        if (i === 0 && minZ === 0) sprites.push({ x0: sx - ss, y0: sy - ss * 1.6, x1: sx + ss, y1: sy + 1, minZ, seed: k + i, draw: (sk, tk) => { const ph = (tk + (k % 23)) % 23; T.sheep(sk, sx, sy, ss, dir, ph < 4 ? [0.25, 0.55, 0.5, 0.2][ph] * ss : 0); } });
        else add(40, sy, sx - ss * 0.7, sy - ss, sx + ss * 0.7, sy + 1, minZ, (sk) => T.sheep(sk, sx, sy, ss, dir, 0));
      }
      if (h01(k, 8) < 0.5) add(40, y + ss * 0.5, x - ss * 2.2 - ss, y - ss, x - ss * 1.2, y + ss, minZ, (sk) => T.dog(sk, x - (n / 2 + 0.9) * ss * 1.15, y + ss * 0.4, ss * 0.8, 1));
    } else {
      const dir = h01(k, 7) < 0.5 ? 1 : -1;
      add(40, y, x - s * 0.75, y - s * 0.95, x + s * 0.75, y + 1.5, minZ, (sk) => T.cow(sk, x, y, s, dir, SPOT[hash2(k, 9) % 4]));
    }
  });
  herd(40 * U, 3, 10 * U, 0, 0.62);
  herd(26 * U, 4, 6 * U, 1.8, 0.4);
  herd(13 * U, 5, 3.4 * U, 3.6, 0.22);
  const bales = (step, salt, size, minZ, chance) => scatter(step, salt, (x, y, k) => {
    if (clsAt(x, y) !== FIELD || h01(k, 3) > chance) return;
    const p = patches[G.data[((y / res) | 0) * GW + ((x / res) | 0)]]; if (!p || !FCOL.warm.includes(p.col)) return;
    const s = size * (0.85 + 0.3 * h01(k, 4)); if (!isFree(x, y - s * 0.5, s * 0.5)) return;
    mark(x, y - s * 0.5, s * 0.5);
    add(40, y, x - s * 0.7, y - s * 1.1, x + s * 0.7, y + 1, minZ, (sk) => T.bale(sk, x, y, s));
  });
  bales(15 * U, 6, 4.6 * U, 0, 0.55);
  bales(8 * U, 7, 2.6 * U, 2.2, 0.5);
  // flowers: handfuls of bright dots from afar, real flowers from close
  const FLO = [C.poppy, C.white, C.sun, C.pink, C.violet, C.white, C.poppy];
  scatter(13 * U, 8, (x, y, k) => {
    const c = clsAt(x, y); if (c !== MEADOW && c !== ALP && c !== OUT && c !== FORE && c !== FIELD) return;
    if (h01(k, 3) > (c === FIELD ? 0.2 : c === OUT ? 0.22 : 0.55) || !isFree(x, y, 2)) return;
    const col = FLO[hash2(k, 4) % FLO.length], n = 3 + (hash2(k, 5) % 4), pts = [];
    for (let i = 0; i < n; i++) pts.push(x + (h01(k, 10 + i) - 0.5) * 8 * U, y + (h01(k, 20 + i) - 0.5) * 5 * U);
    add(42, y, x - 6 * U, y - 4 * U, x + 6 * U, y + 4 * U, 0, (sk) => { if (col === C.white) sk.dots(pts, '#fffdf6', 0.95 * Q, { kind: 'w' }); else sk.dots(pts, col, 0.85 * Q); if (col === C.white && sk.zoom > 1.6) sk.dots(pts, C.sun, 0.3 * Q, { jit: 0.05 }); });
  });
  scatter(7 * U, 9, (x, y, k) => {
    const c = clsAt(x, y); if (c !== MEADOW && c !== ALP && c !== OUT && c !== FORE) return;
    if (h01(k, 3) > 0.42 || !isFree(x, y - 1.5, 1.2)) return;
    const kind = hash2(k, 4) % 3, col = kind === 0 ? (h01(k, 5) < 0.6 ? C.white : C.pink) : kind === 1 ? C.poppy : [C.violet, C.pink, C.orange][hash2(k, 6) % 3], s = (3 + 1.6 * h01(k, 7)) * U;
    add(42, y, x - s * 0.6, y - s * 1.1, x + s * 0.6, y + 1, 2.6, (sk) => T.flower(sk, x, y, s, kind, col));
  });

  // a hot-air balloon drifting over the meadows
  const bl = portrait ? { x: SW * 0.12, y: horizon + 62, s: 40 } : { x: SW * 0.075, y: horizon + 140 * k, s: 76 * kb };
  sprites.push({ x0: bl.x - bl.s, y0: bl.y - bl.s * 1.4, x1: bl.x + bl.s, y1: bl.y + bl.s * 1.4, minZ: 0, seed: 960, draw: (sk, tk) => T.balloon(sk, bl.x + Math.sin(tk * 0.031) * bl.s * 0.12, bl.y + Math.sin(tk * 0.047) * bl.s * 0.1, bl.s) });
  mark(bl.x, bl.y, bl.s * 0.9);

  // ---------- big things in the margins and along the bottom (outside the map) ----------
  const D = portrait ? 1.2 : 1.6 * kb;
  const farFrom = (x, y, r) => { for (let a = 0; a < 8; a++) if (info(x + Math.cos(a * 0.785) * r, y + Math.sin(a * 0.785) * r) !== null) return false; return info(x, y) === null; };
  scatter(portrait ? 34 : 62 * kb, 11, (x, y, k) => {
    const c = clsAt(x, y); if (c !== OUT && c !== FORE) return;
    if (y < horizon + 30 * D || !farFrom(x, y, 16 * D) || h01(k, 3) > (c === FORE ? 0.95 : 0.6)) return;
    const pick = hash2(k, 4) % 10, s = D * (c === FORE ? 1.25 : 1);
    if (!isFree(x, y - 6 * s, 9 * s)) return;
    mark(x, y - 6 * s, 10 * s);
    if (pick < 4) {
      const kinds = [0, 1, 2, 0, 1];
      for (let i = 0; i < 3; i++) {
        const fx = x + (i - 1) * 8 * s + (h01(k, 30 + i) - 0.5) * 3 * s, fy = y + (h01(k, 40 + i) - 0.5) * 5 * s, fs = (13 + 6 * h01(k, 50 + i)) * s, kd = kinds[(hash2(k, 60 + i)) % 5];
        const col = kd === 0 ? (i % 2 ? C.pink : C.white) : kd === 1 ? C.poppy : [C.violet, C.orange, C.pink][hash2(k, 70 + i) % 3];
        add(70, fy, fx - fs * 0.6, fy - fs * 1.1, fx + fs * 0.6, fy + 1, 0, (sk) => T.flower(sk, fx, fy, fs, kd, col));
      }
    } else if (pick < 6) add(70, y, x - 13 * s, y - 28 * s, x + 13 * s, y + 2, 0, (sk) => T.tree(sk, x, y, 25 * s, C.fresh, true));
    else if (pick < 7) add(70, y, x - 14 * s, y - 16 * s, x + 14 * s, y + 2, 0, (sk) => T.cow(sk, x, y, 19 * s, h01(k, 8) < 0.5 ? 1 : -1, SPOT[hash2(k, 9) % 4]));
    else if (pick < 8) add(70, y, x - 8 * s, y - 14 * s, x + 8 * s, y + 1, 0, (sk) => T.bale(sk, x, y, 12 * s));
    else if (pick < 9) { for (let i = 0; i < 3; i++) { const sx = x + (i - 1) * 10 * s, sy = y + ((i * 37) % 5 - 2) * s; add(70, sy, sx - 7 * s, sy - 9 * s, sx + 7 * s, sy + 1, 0, (sk) => T.sheep(sk, sx, sy, 9.5 * s, 1, 0)); } }
    else { for (let i = 0; i < 2; i++) { const fx = x + (i - 0.5) * 12 * s, fs = 15 * s; add(70, y, fx - fs * 0.6, y - fs * 1.1, fx + fs * 0.6, y + 1, 0, (sk) => T.fir(sk, fx, y, fs, C.fir, C.fresh)); } }
  });
  // compass, bottom-left
  const cmp = { x: (portrait ? 24 : 54 * kb), y: SH - (portrait ? 30 : 56 * kb), r: portrait ? 11 : 20 * kb };
  add(72, 0, cmp.x - cmp.r * 2.6, cmp.y - cmp.r * 2.6, cmp.x + cmp.r * 2.6, cmp.y + cmp.r * 2.6, 0, (sk) => T.compass(sk, cmp.x, cmp.y, cmp.r, north[0], north[1]));

  // ---------- fish in the Segre ----------
  riverPts.forEach(([x, y, w], i) => {
    if (i % 9 !== 4) return;
    const big = i % 27 === 4, s = (big ? 5.2 : 2.8) * U;
    add(33, y, x - s, y - s * 0.6, x + s, y + s * 0.6, big ? 0 : 2, (sk) => T.fish(sk, x, y, s, i % 2 ? 1 : -1));
  });

  // ---------- live little things: butterflies, birds, a kite ----------
  scatter(70 * U, 12, (x, y, k) => {
    const c = clsAt(x, y); if (c !== MEADOW && c !== OUT && c !== FORE && c !== FIELD) return; if (h01(k, 3) > 0.5) return;
    const col = [C.pink, C.orange, C.violet, C.sun, C.sky][hash2(k, 4) % 5], s = 4.4 * U * (0.8 + 0.5 * h01(k, 5));
    sprites.push({ x0: x - s * 3, y0: y - s * 3, x1: x + s * 3, y1: y + s * 3, minZ: 0, seed: k, draw: (sk, tk) => T.butterfly(sk, x + Math.sin(tk * 0.13 + k) * s * 1.2, y + Math.cos(tk * 0.17 + k) * s * 0.8, s, col, (tk + k) % 2) });
  });
  const birds = portrait ? [[0.3, 0.86, 5], [0.42, 0.74, 4], [0.7, 0.5, 4.5], [0.2, 1.5, 4], [0.8, 1.9, 3.6]] : [[0.2, 0.9, 8], [0.24, 0.66, 6], [0.62, 0.8, 7], [0.4, 0.86, 6], [0.84, 0.5, 6], [0.07, 1.9, 6], [0.93, 2.6, 6]];
  birds.forEach(([fx, fy, s], i) => sprites.push({ x0: SW * fx - s * 3, y0: horizon * fy - s * 3, x1: SW * fx + s * 3, y1: horizon * fy + s * 3, minZ: 0, seed: 900 + i, draw: (sk, tk) => T.bird(sk, SW * fx + Math.sin(tk * 0.05 + i) * s, horizon * fy + Math.cos(tk * 0.07 + i * 2) * s * 0.5, s, ((tk + i) >> 1) % 2) }));
  const kt = portrait ? { x: SW * 0.83, y: horizon * 0.98, s: 12, gx: SW - 3, gy: horizon + 74 } : { x: SW * 0.8, y: 50 * k, s: 19 * kb, gx: SW * 0.775, gy: horizon + 44 * k };
  sprites.push({ x0: kt.x - kt.s * 3, y0: kt.y - kt.s * 2, x1: Math.max(kt.gx, kt.x) + kt.s * 3, y1: kt.gy + 4, minZ: 0, seed: 950, draw: (sk, tk) => T.kite(sk, kt.x + Math.sin(tk * 0.09) * kt.s * 0.25, kt.y + Math.cos(tk * 0.07) * kt.s * 0.18, kt.s, kt.gx, kt.gy, tk * 0.35) });

  // ---------- drawing order ----------
  items.sort((a, b) => a.layer - b.layer || a.ykey - b.ykey || a.seed - b.seed);
  items.forEach((it, i) => { it.order = i; });
  return { items, sprites, villages, SW, SH, horizon, m, U, toW, stats: { patches: patches.length - 1, peaks: peaks.length, m: +m.toFixed(3) } };
}
