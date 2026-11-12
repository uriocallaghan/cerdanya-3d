// Cal·ligrama — the typesetting engine.
// Everything visible is a word. Given a view (world window + zoom) it lays out:
// peak captions, villages (houses made of words), the Segre ribbon, flocks,
// spiral clouds, word-trees, and then fills every remaining region with lines of
// text that follow evenly-spaced streamlines of the terrain's contour field
// (Jobard–Lefer), choosing only words that fit — never cut at a region edge.
import { LEX, TREE, HOUSE, FLOCK } from './lexicon.js';

const REF = 20; // fonts are set once at 20 px and scaled by the transform
const SANS = '"Avenir Next Condensed","Roboto Condensed","Arial Narrow","sans-serif-condensed","Helvetica Neue",Arial,sans-serif';
const SERIF = '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif';
export const FONTS = [
  `500 ${REF}px ${SANS}`, // 0 sans regular (shade)
  `600 ${REF}px ${SANS}`, // 1 sans demi
  `700 ${REF}px ${SANS}`, // 2 sans bold (sun)
  `italic 400 ${REF}px ${SERIF}`, // 3 serif italic
  `700 ${REF}px ${SERIF}`, // 4 serif bold
  `400 ${REF}px ${SERIF}`, // 5 serif regular
  `italic 600 ${REF}px ${SERIF}`, // 6 serif italic semibold
  `800 ${REF}px ${SANS}`, // 7 sans heavy
];
const F = { SANS: 0, SANS6: 1, SANSB: 2, SERIFI: 3, SERIFB: 4, SERIF: 5, SERIFIB: 6, SANSH: 7 };

// ---------------------------------------------------------------- colour
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
const VIOLET = hex('#4a4c93'), CREAM = hex('#fff1bf'), HAZE = hex('#a9c6e8');
// ramps: [deep shade, shade, mid, sun, highlight]
const RAMP = { // perceived colours (what the eye should see from afar); inks are derived
  meadow: ['#6f86b4', '#6c9e88', '#6db464', '#9fcd5c', '#c6dc70'],
  alpine: ['#8a92c2', '#98a882', '#b6bf6e', '#d0cb74', '#e4d78c'],
  scrub: ['#7f87b2', '#8c9874', '#a6a866', '#bcb06e', '#d0c07e'],
  rock: ['#7c7db6', '#958fb6', '#ae9eb0', '#c6ada0', '#d8bfa8'],
  snow: ['#94a2da', '#acb9e6', '#c4cfee', '#d8dff3', '#e8ebf3'],
  water: ['#3d74c2', '#4887d2', '#5a9ee0', '#78b4ea', '#9ccaf0'],
  forest: ['#3f5a80', '#3a6a66', '#3d7a5a', '#58955c', '#7aae62'],
  roof: ['#b05e70', '#c8685a', '#dc7850', '#e8935a', '#f0aa6a'],
  wall: ['#9a98ba', '#ada4aa', '#c0b09e', '#d0bea0', '#ddcaa8'],
  crop0: ['#a8907a', '#cf9f40', '#e2b448', '#ecc45a', '#f2d278'],
  crop1: ['#a0a098', '#c0b478', '#d4c27c', '#e0cf88', '#eadb9c'],
  crop2: ['#6f9a9e', '#6aa47c', '#76b35e', '#94c45c', '#b4d474'],
  crop3: ['#7a88a2', '#7c9072', '#8c9f62', '#a2ae66', '#b8be76'],
  crop4: ['#a49ab2', '#c8a872', '#d8b878', '#e4c688', '#ecd49c'],
  crop5: ['#6f9aaa', '#68ac7a', '#7abb66', '#a0cc62', '#c0dc78'],
  crop6: ['#9a7c9c', '#b8846a', '#c89272', '#d4a07c', '#e0b08c'],
};
for (const k in RAMP) RAMP[k] = RAMP[k].map(hex);
const COLORS = [];
const colorIndex = new Map();
function colorId(rgb) {
  const key = ((rgb[0] >> 2) << 12) | ((rgb[1] >> 2) << 6) | (rgb[2] >> 2);
  let i = colorIndex.get(key);
  if (i === undefined) { i = COLORS.length; COLORS.push(css([(rgb[0] >> 2) << 2, (rgb[1] >> 2) << 2, (rgb[2] >> 2) << 2])); colorIndex.set(key, i); }
  return i;
}
export { COLORS };
function ramp(r, L) { // L 0..1
  const t = Math.max(0, Math.min(0.999, L)) * (r.length - 1); const i = t | 0; return mix(r[i], r[i + 1], t - i);
}
const PAPER = hex('#fbf7ee');
let INK_K = 0.52;
export function setInk(k) { INK_K = k; }
function ink(c, k = INK_K) { // the colour a thin letter must have so that, mixed with paper, it reads as c
  return [0, 1, 2].map((i) => Math.max(0, Math.min(255, (c[i] - PAPER[i] * (1 - k)) / k)));
}
function shade(rampName, L, far, jitter) {
  let c = ramp(RAMP[rampName], L + jitter);
  if (L > 0.78) c = mix(c, CREAM, (L - 0.78) * 0.9);
  if (L < 0.3) c = mix(c, VIOLET, (0.3 - L) * 0.9);
  if (far > 0) c = mix(c, HAZE, far);
  return ink(c);
}

// ---------------------------------------------------------------- rng
function rngOf(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hashStr = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

// ---------------------------------------------------------------- classes
export const SKY = 100, CLOUD = 101;
const GROUP_OF = new Uint8Array(256); // 0 = not a line domain
// natural group: meadow 3, alpine 5, rock 6, snow 7, scrub 8
for (const c of [3, 5, 6, 7, 8]) GROUP_OF[c] = 1;
GROUP_OF[2] = 2; // water
for (let c = 16; c < 23; c++) GROUP_OF[c] = c; // each crop its own block
GROUP_OF[SKY] = 3; GROUP_OF[CLOUD] = 4;
const LEX_OF = { 3: 'meadow', 5: 'alpine', 6: 'rock', 7: 'snow', 8: 'scrub', 2: 'water' };

export class Engine {
  constructor(meta, cls, lit, dir) {
    this.m = meta; this.C = cls; this.lit = lit; this.dir = dir;
    this.W = meta.W; this.H = meta.H;
    this.SKYH = 340;
    this.sil = Float32Array.from(meta.silhouette);
    // smooth silhouette a touch for the sky boundary
    const s2 = new Float32Array(this.W);
    for (let x = 0; x < this.W; x++) { let m = 1e9; for (let d = -2; d <= 2; d++) { const k = Math.min(this.W - 1, Math.max(0, x + d)); m = Math.min(m, this.sil[k]); } s2[x] = m; }
    // the sky comes down to the mountains, but not into the narrow gaps at the territory's ragged edges
    const env = new Float32Array(this.W);
    for (let x = 0; x < this.W; x++) { let m = 1e9; for (let d = -140; d <= 140; d += 2) { const k = x + d; if (k < 0 || k >= this.W) continue; m = Math.min(m, this.sil[k]); } env[x] = m; }
    for (let x = 0; x < this.W; x++) s2[x] = Math.min(s2[x], env[x] + 70);
    this.silS = s2;
    this.skyTop = new Float32Array(this.W);
    for (let x = 0; x < this.W; x++) { const t = (x - this.W / 2) / (this.W / 2); this.skyTop[x] = -this.SKYH + 110 * t * t + 18 * Math.sin(x * 0.013) ; }
    this.cos2 = new Float32Array(256); this.sin2 = new Float32Array(256);
    for (let b = 0; b < 256; b++) { const a = (b / 255) * Math.PI; this.cos2[b] = Math.cos(2 * a); this.sin2[b] = Math.sin(2 * a); }
    const mc = document.createElement('canvas').getContext('2d'); this.mctx = mc; this.wcache = FONTS.map(() => new Map());
    this.buildClouds();
    this.places = meta.places.filter((p) => p.kind !== 'isolated_dwelling');
  }

  width(fi, t) { const m = this.wcache[fi]; let w = m.get(t); if (w === undefined) { this.mctx.font = FONTS[fi]; w = this.mctx.measureText(t).width; m.set(t, w); } return w; }

  buildClouds() {
    const r = rngOf(11), W = this.W, lobes = [];
    // [x fraction, width, height]
    const clusters = [[0.1, 160, 170], [0.37, 200, 250], [0.68, 230, 290], [0.93, 150, 190]];
    clusters.forEach(([fx, wid, hgt], ci) => {
      const cx = fx * W; let sil = 1e9; for (let x = Math.max(0, cx - wid / 2) | 0; x < Math.min(W, cx + wid / 2); x++) sil = Math.min(sil, this.sil[x]);
      const base = sil - 14 - r() * 20;
      const top = Math.max(this.skyTop[Math.min(W - 1, cx | 0)] + 40, base - hgt);
      const rows = Math.max(3, Math.round((base - top) / 38));
      for (let k = 0; k < rows; k++) {
        const t = k / (rows - 1); // 0 base .. 1 top
        const rw = wid * (1 - 0.55 * Math.pow(t, 1.3));
        const y = base - t * (base - top - 30) - 10;
        const n = Math.max(1, Math.round(rw / 58));
        const rad = (rw / n) * 0.66 * (1 + 0.25 * t);
        const shift = Math.sin(ci * 3 + t * 2.2) * 14 * t;
        for (let i = 0; i < n; i++) lobes.push({ x: cx - rw / 2 + (i + 0.5) * (rw / n) + shift + (r() - 0.5) * 16, y: y - r() * 10, r: rad * (0.85 + r() * 0.3), c: ci, base });
      }
    });
    const ext = {};
    for (const l of lobes) { const e = ext[l.c] || (ext[l.c] = { top: 1e9, bot: -1e9 }); e.top = Math.min(e.top, l.y - l.r); e.bot = Math.max(e.bot, l.y + l.r); }
    for (const l of lobes) { l.top = ext[l.c].top; l.bot = Math.min(ext[l.c].bot, l.base); }
    lobes.sort((a, b) => a.y - b.y); // upper lobes first: the billowing tops stay whole
    this.clouds = lobes;
    // a coarse mask (2 world units) of cloud and its light
    this.cmW = Math.ceil(W / 2); this.cmH = Math.ceil((this.SKYH + this.H) / 2);
    this.cmask = new Uint8Array(this.cmW * this.cmH); this.clit = new Uint8Array(this.cmW * this.cmH);
    for (const l of lobes) {
      for (let my = Math.max(0, ((l.y - l.r + this.SKYH) / 2) | 0); my <= Math.min(this.cmH - 1, (l.y + l.r + this.SKYH) / 2); my++) {
        const wy = my * 2 - this.SKYH + 1; if (wy > l.base) continue;
        for (let mx = Math.max(0, ((l.x - l.r) / 2) | 0); mx <= Math.min(this.cmW - 1, (l.x + l.r) / 2); mx++) {
          const wx = mx * 2 + 1, dx = (wx - l.x) / l.r, dy = (wy - l.y) / l.r; if (dx * dx + dy * dy > 1) continue;
          const k = my * this.cmW + mx; this.cmask[k] = 1;
          const vy = (wy - l.top) / Math.max(1, l.base - l.top);
          const li = Math.max(0, Math.min(1, (0.55 + 0.45 * (-0.62 * dx - 0.78 * dy)) * (1.1 - 0.7 * vy) + 0.1));
          this.clit[k] = Math.max(this.clit[k], Math.round(li * 255));
        }
      }
    }
  }

  // world-space class lookup
  classW(wx, wy) {
    const W = this.W; const col = wx | 0;
    if (col < 0 || col >= W) return 0;
    if (wy < this.silS[col] - this.skyGap) {
      if (wy <= this.skyTop[col]) return 0;
      const mx = col >> 1, my = ((wy + this.SKYH) / 2) | 0;
      if (my >= 0 && my < this.cmH && this.cmask[my * this.cmW + mx]) return CLOUD;
      return SKY;
    }
    if (wy < 0 || wy >= this.H) return 0;
    return this.C[(wy | 0) * W + col];
  }
  litW(wx, wy) { const col = Math.max(0, Math.min(this.W - 1, wx | 0)), row = Math.max(0, Math.min(this.H - 1, wy | 0)); return this.lit[row * this.W + col] / 255; }

  // ---------------------------------------------------------------- the layout
  typeset(view) {
    const t0 = performance.now();
    const { z, ox, oy, w, h, fs } = view;
    this.v = view; this.iz = 1 / z; this.zoomRel = view.rel || 1;
    this.skyGap = (fs * 0.55) / z + 1;
    const out = (this.out = { items: [], hits: [] });
    // occupancy grid
    const oc = Math.max(1.1, fs * 0.42); this.oc = oc;
    const M = Math.ceil(fs * 6); this.M = M; // margin
    this.gw = Math.ceil((w + 2 * M) / oc); this.gh = Math.ceil((h + 2 * M) / oc);
    this.occ = new Uint8Array(this.gw * this.gh);
    this.rnd = rngOf(hashStr(`${Math.round(ox)}:${Math.round(oy)}:${Math.round(z * 100)}`));
    this.fs = fs;
    const tm = {};
    let t = performance.now();
    this.layPeaks(); tm.peaks = performance.now() - t; t = performance.now();
    this.layVillages(3);
    this.layRivers(); tm.rivers = performance.now() - t; t = performance.now();
    this.layVillages(0, 2); tm.villages = performance.now() - t; t = performance.now();
    this.layFlocks(); tm.flocks = performance.now() - t; t = performance.now();
    this.layClouds(); tm.clouds = performance.now() - t; t = performance.now();
    this.layTrees(); tm.trees = performance.now() - t; t = performance.now();
    this.layStreams(); tm.streams = performance.now() - t;
    out.ms = performance.now() - t0; out.tm = tm;
    return out;
  }

  // screen <-> world
  sx(wx) { return (wx - this.v.ox) * this.v.z; }
  sy(wy) { return (wy - this.v.oy) * this.v.z; }
  clsAt(x, y) { return this.classW(this.v.ox + x * this.iz, this.v.oy + y * this.iz); }
  inView(x, y, pad) { return x > -pad && y > -pad && x < this.v.w + pad && y < this.v.h + pad; }

  // occupancy
  occAt(x, y) { const gx = ((x + this.M) / this.oc) | 0, gy = ((y + this.M) / this.oc) | 0; if (gx < 0 || gy < 0 || gx >= this.gw || gy >= this.gh) return 1; return this.occ[gy * this.gw + gx]; }
  rectFree(x0, y0, x1, y1) {
    const oc = this.oc, M = this.M;
    const a = Math.max(0, ((x0 + M) / oc) | 0), b = Math.min(this.gw - 1, ((x1 + M) / oc) | 0), c = Math.max(0, ((y0 + M) / oc) | 0), d = Math.min(this.gh - 1, ((y1 + M) / oc) | 0);
    for (let gy = c; gy <= d; gy++) for (let gx = a; gx <= b; gx++) if (this.occ[gy * this.gw + gx]) return false;
    return true;
  }
  markRect(x0, y0, x1, y1, v = 1) {
    const oc = this.oc, M = this.M;
    const a = Math.max(0, ((x0 + M) / oc) | 0), b = Math.min(this.gw - 1, ((x1 + M) / oc) | 0), c = Math.max(0, ((y0 + M) / oc) | 0), d = Math.min(this.gh - 1, ((y1 + M) / oc) | 0);
    for (let gy = c; gy <= d; gy++) for (let gx = a; gx <= b; gx++) this.occ[gy * this.gw + gx] = v;
  }
  // a rotated word box: start point, unit dir, length, half height
  wordFree(x, y, dx, dy, len, hh) {
    const st = this.oc * 0.7, nx = -dy, ny = dx;
    for (let s = 0; s <= len; s += st) for (let o = -hh; o <= hh; o += st) { if (this.occAt(x + dx * s + nx * o, y + dy * s + ny * o)) return false; }
    return true;
  }
  markWord(x, y, dx, dy, len, hh) {
    const st = this.oc * 0.6, nx = -dy, ny = dx, oc = this.oc, M = this.M;
    for (let s = 0; s <= len; s += st) for (let o = -hh; o <= hh; o += st) {
      const gx = ((x + dx * s + nx * o + M) / oc) | 0, gy = ((y + dy * s + ny * o + M) / oc) | 0;
      if (gx >= 0 && gy >= 0 && gx < this.gw && gy < this.gh) this.occ[gy * this.gw + gx] = 1;
    }
  }

  // push a word: (x,y) = start of baseline-middle, angle via dx,dy, size px, x-stretch
  push(text, fi, col, x, y, dx, dy, size, sx = 1, outline = -1) {
    const s = size / REF;
    this.out.items.push({ t: text, f: fi, c: col, a: dx * s * sx, b: dy * s * sx, cc: -dy * s, d: dx * s, x, y, o: outline });
  }

  // ---------------------------------------------------------------- peaks: captions in the sky
  layPeaks() {
    const fs = this.fs, z = this.v.z;
    const minAlt = this.zoomRel < 1.5 ? 2700 : this.zoomRel < 3 ? 2400 : 0;
    const peaks = [...this.m.peaks].sort((a, b) => (b.alt || 2000) - (a.alt || 2000));
    this.peakLabels = [];
    for (const p of peaks) {
      if ((p.alt || 2000) < minAlt) continue;
      const x = this.sx(p.x), y = this.sy(p.y);
      if (!this.inView(x, y, 200)) continue;
      const big = p.alt >= 2900;
      const size = fs * (big ? 2.5 : 1.8);
      const name = p.name, alt = p.alt ? `${String(p.alt).replace(/(\d)(\d{3})$/, '$1.$2')} m` : '';
      const wN = this.width(F.SERIFB, name) * size / REF, wA = alt ? this.width(F.SERIFI, alt) * size * 0.62 / REF : 0;
      // leader of dots up into the sky
      const lead = Math.max(fs * 4, 26 * z);
      const ty = y - lead, bx = x - wN / 2;
      if (!this.rectFree(bx - 2, ty - size * 1.2, bx + wN + 2, ty + size * 0.9)) continue;
      if (this.peakLabels.some((q) => Math.abs(q.x - x) < (q.w + wN) / 2 + fs * 2 && Math.abs(q.y - ty) < size * 2)) continue;
      const ink = colorId(hex('#3b3d78'));
      this.push(name, F.SERIFB, ink, bx, ty - size * 0.25, 1, 0, size);
      if (alt) this.push(alt, F.SERIFI, colorId(hex('#5a5d98')), x - wA / 2, ty + size * 0.62, 1, 0, size * 0.62);
      this.markRect(bx - fs, ty - size * 1.1, bx + wN + fs, ty + size * 1.05);
      // the leader: a column of tiny "·"
      const dotS = Math.max(3, fs * 0.9);
      for (let yy = ty + size * 1.15; yy < y - fs * 0.6; yy += dotS * 0.75) {
        this.push('·', F.SERIFB, ink, x - dotS * 0.12, yy, 1, 0, dotS);
        this.markRect(x - 1, yy - 1, x + 1, yy + 1);
      }
      this.peakLabels.push({ x, y: ty, w: wN });
    }
  }

  // ---------------------------------------------------------------- words along a polyline
  // pts: screen-space [x,y,...] flat; returns placed count. opts: {fi, size, color(fn s->colorIdx), words(gen), reverse, mark, fit}
  setAlong(pts, opts) {
    const n = pts.length / 2; if (n < 2) return 0;
    const cum = new Float32Array(n); for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
    const L = cum[n - 1];
    let seg = 0;
    const at = (s, o) => { // o: output [x,y]
      if (s <= 0) { o[0] = pts[0]; o[1] = pts[1]; return; }
      if (s >= L) { o[0] = pts[2 * n - 2]; o[1] = pts[2 * n - 1]; return; }
      if (cum[seg] > s) seg = 0;
      while (seg < n - 2 && cum[seg + 1] < s) seg++;
      const d = cum[seg + 1] - cum[seg] || 1, f = (s - cum[seg]) / d;
      o[0] = pts[2 * seg] + (pts[2 * seg + 2] - pts[2 * seg]) * f; o[1] = pts[2 * seg + 1] + (pts[2 * seg + 3] - pts[2 * seg + 1]) * f;
    };
    const p0 = [0, 0], p1 = [0, 0];
    const { fi, size, gen, s0 = 0, s1 = L, reverse = false, mark = false, gap = size * 0.3, view = true } = opts;
    let s = s0 + (opts.lead || 0), placed = 0;
    const scale = size / REF;
    let guard = 0;
    while (s < s1 && guard++ < 5000) {
      let word = gen.next();
      let ww = this.width(fi, word) * scale;
      if (s + ww > s1) { word = gen.fit((s1 - s) / scale, fi, this); if (!word) break; ww = this.width(fi, word) * scale; }
      const sa = reverse ? s1 + s0 - s : s, sb = reverse ? sa - ww : sa + ww;
      at(sa, p0); at(sb, p1);
      let dx = p1[0] - p0[0], dy = p1[1] - p0[1]; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      if (opts.avoid && !this.wordFree(p0[0], p0[1], dx, dy, dl, size * 0.28)) { s += ww + gap; continue; }
      if (!view || this.inView(p0[0], p0[1], ww + size)) {
        const col = opts.color(p0[0] + dx * ww * 0.5, p0[1] + dy * ww * 0.5, word);
        if (col >= 0) { this.push(word, opts.fontOf ? opts.fontOf(word) : fi, col, p0[0], p0[1], dx, dy, size, (ww / dl) > 1.25 ? 1 : 1, opts.outline ?? -1); placed++; }
        if (mark) this.markWord(p0[0], p0[1], dx, dy, dl, size * 0.46);
        if (opts.later) opts.later.push([p0[0], p0[1], dx, dy, dl, size * 0.46]);
      }
      s += ww + gap;
    }
    return placed;
  }

  // ---------------------------------------------------------------- rivers
  layRivers() {
    const fs = this.fs, z = this.v.z, rel = this.zoomRel;
    this.segreLines = [];
    for (const r of this.m.rivers) {
      if (!r.main && r.acc < (rel < 1.5 ? 9000 : rel < 3 ? 4000 : 0)) continue;
      // to screen; reading direction: west -> east
      let P = r.pts; if (P[0][0] > P[P.length - 1][0]) P = [...P].reverse();
      const pts = new Float32Array(P.length * 2);
      let any = false;
      for (let i = 0; i < P.length; i++) { const x = this.sx(P[i][0]), y = this.sy(P[i][1]); pts[2 * i] = x; pts[2 * i + 1] = y; if (this.inView(x, y, 40)) any = true; }
      if (!any) continue;
      if (r.main) {
        const size = fs * 1.18;
        const lines = 2;
        const text = LEX.segre; const later = [];
        for (let k = 0; k < lines; k++) {
          const off = (k - (lines - 1) / 2) * size * 1.02;
          const q = offsetPolyline(pts, off);
          const gen = sentenceGen(text, k * 37);
          const blues = [hex('#2a63b0'), hex('#3a82cf'), hex('#4f97de')];
          const col = colorId(blues[k % 3]), col2 = colorId(mix(blues[k % 3], hex('#ffffff'), 0.25));
          this.setAlong(q, { fi: F.SERIFIB, size, gen, avoid: true, later, gap: size * 0.26, color: (x, y, wd) => (wd.length > 6 ? col : col2) });
          this.segreLines.push(q);
        }
        for (const w of later) this.markWord(...w);
        this.segreSize = size;
      } else {
        const size = fs * (r.acc > 15000 ? 0.92 : 0.8);
        const gen = wordGen(LEX.stream, [], 0, hashStr(String(r.acc)));
        const col = colorId(hex('#3f86c8'));
        this.setAlong(pts, { fi: F.SERIFI, size, gen, mark: true, avoid: true, gap: size * 0.3, lead: size * 2, color: () => col });
      }
    }
    // poplars along the Segre: vertical «pollancre» words, here and there
    if (this.segreLines.length) {
      const q = this.segreLines[0]; const size = fs * 0.85, rnd = this.rnd;
      const word = 'pollancre', ww = this.width(F.SANSB, word) * size / REF;
      for (let i = 0; i < q.length / 2 - 1; i += 1) {
        if (rnd() > 0.035) continue;
        const x = q[2 * i], y = q[2 * i + 1] - this.segreSize * 1.6;
        if (!this.inView(x, y, 20)) continue;
        for (let k = 0; k < 3; k++) {
          const xx = x + k * size * 1.05, yb = y + (k % 2) * size * 0.3;
          if (!this.rectFree(xx - size * 0.5, yb - ww, xx + size * 0.5, yb)) continue;
          const L = 0.75 + rnd() * 0.2;
          this.push(word, F.SANSB, colorId(shade('crop5', L, 0, 0)), xx, yb, 0, -1, size);
          this.markRect(xx - size * 0.5, yb - ww, xx + size * 0.5, yb);
        }
      }
    }
  }

  // ---------------------------------------------------------------- villages
  layVillages(onlyMin = 0, onlyMax = 9) {
    const fs = this.fs, rel = this.zoomRel, rnd = this.rnd;
    const minPr = rel < 1.7 ? 2 : rel < 3.2 ? 1 : 0;
    const list = this.places.filter((p) => p.pr >= Math.max(1, minPr, onlyMin) && p.pr <= onlyMax).sort((a, b) => b.pr - a.pr || a.y - b.y);
    const labels = (this.labels = onlyMin ? [] : this.labels || []);
    for (const p of list) {
      const cx = this.sx(p.x), cy = this.sy(p.y);
      if (!this.inView(cx, cy, 80)) continue;
      // houses
      const hs = fs * (p.pr >= 3 ? 0.95 : 0.85) * Math.min(1.5, 0.9 + 0.1 * rel);
      const nH = Math.max(1, Math.round(({ 4: 6, 3: 3, 2: 1.4, 1: 0.8 }[p.pr] || 0.6) * Math.min(1.5, Math.sqrt(rel))));
      const shortName = p.name.replace(/^(la |el |les |els |l')/i, '').split(/ de | d'| del | dels /)[0];
      const placed = this.layHouses(p, cx, cy, hs, nH, shortName);
      if (!placed) continue;
      // label above the houses
      const lsz = fs * ({ 4: 4.1, 3: 3.25, 2: 2.45, 1: 1.85 }[p.pr] || 1.6) * (0.85 + 0.15 * Math.min(rel, 2)) / Math.pow(Math.max(1, rel), 0.25);
      const wN = this.width(F.SERIFB, p.name) * lsz / REF;
      const up = placed.top - lsz * 0.62, dn = placed.bot + lsz * 0.62;
      const cands = [[cx - wN / 2, up], [cx - wN / 2, dn], [placed.right + lsz * 0.3, cy], [placed.left - wN - lsz * 0.3, cy], [cx - wN * 0.15, up - lsz * 0.3], [cx - wN * 0.85, up - lsz * 0.3], [cx - wN * 0.15, dn + lsz * 0.3], [cx - wN * 0.85, dn + lsz * 0.3], [cx - wN / 2, up - lsz * 1.1], [cx - wN / 2, dn + lsz * 1.1]];
      let ok = null;
      for (const [lx, ly] of cands) {
        const r = [lx - lsz * 0.15, ly - lsz * 0.55, lx + wN + lsz * 0.15, ly + lsz * 0.5];
        if (labels.some((q) => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1])) continue;
        if (!this.rectFree(r[0], r[1], r[2], r[3])) continue;
        ok = r; this.push(p.name, F.SERIFB, colorId(hex(p.pr >= 3 ? '#251d33' : p.pr === 2 ? '#2f2640' : '#4a3f58')), lx, ly, 1, 0, lsz);
        this.markRect(r[0], r[1], r[2], r[3]); labels.push(r); break;
      }
      this.out.hits.push({ p, x: cx, y: cy, r: Math.max(placed.right - placed.left, ok ? ok[2] - ok[0] : 0) * 0.6 + 10, label: ok });
      // a line of its description, under the village, when it can be read
      if (ok && fs >= 6.5 && p.pr >= 1 && p.desc) {
        const sent = p.desc.split(/(?<=\.)\s/)[0].replace(/\.$/, '');
        const size = fs * 0.8, R = Math.max(80, size * 26);
        const ww = this.width(F.SERIFI, sent) * size / REF;
        const arc = Math.min(ww, R * 1.6);
        const y0 = placed.bot + size * 1.2;
        const pts = []; const N = 24;
        for (let i = 0; i <= N; i++) { const a = (-arc / R / 2) + (i / N) * (arc / R); pts.push(cx + Math.sin(a) * R, y0 - R + Math.cos(a) * R); }
        // free?
        let free = true; for (let i = 0; i < pts.length; i += 6) if (!this.rectFree(pts[i] - size * 0.5, pts[i + 1] - size * 0.5, pts[i] + size * 0.5, pts[i + 1] + size * 0.5)) { free = false; break; }
        if (free) {
          const gen = sentenceGen(sent + ' · ', 0, true);
          const ink = colorId(hex('#5a4a5e'));
          this.setAlong(new Float32Array(pts), { fi: F.SERIFI, size, gen, mark: true, gap: size * 0.28, color: () => ink });
        }
      }
    }
  }

  layHouses(p, cx, cy, hs, n, name) {
    const rnd = rngOf(hashStr(p.name)), L = this.litW(p.x, p.y);
    const hw = hs * 3.3, rh = hs * 0.8; // house width, row height
    const placed = []; let top = 1e9, bot = -1e9, left = 1e9, right = -1e9;
    const golden = 2.39996;
    const wantChurch = p.pr >= 3 || (p.pr >= 2 && this.zoomRel > 1.6);
    for (let k = 0, tries = 0; placed.length < n && tries < n * 14; tries++, k++) {
      const rad = hw * 0.5 * Math.sqrt(k + 0.3);
      const a = k * golden + rnd() * 0.3;
      const bx = cx + Math.cos(a) * rad - hw / 2, by = cy + Math.sin(a) * rad * 0.62;
      const w = hw * (0.85 + rnd() * 0.35), roofRows = 2, wallRows = rnd() < 0.3 ? 1 : 2;
      const H = (roofRows + wallRows) * rh;
      const x0 = bx, y0 = by - H, x1 = bx + w, y1 = by;
      if (!this.rectFree(x0, y0, x1, y1)) continue;
      const c = this.clsAt(bx + w / 2, by);
      if (c === 0 || c === SKY) continue;
      placed.push({ x0, y0, w, H, roofRows, wallRows });
      this.markRect(x0 - hs * 0.15, y0 - hs * 0.1, x1 + hs * 0.15, y1 + hs * 0.15);
      top = Math.min(top, y0); bot = Math.max(bot, y1); left = Math.min(left, x0); right = Math.max(right, x1);
    }
    if (!placed.length) return null;
    placed.sort((a, b) => a.y0 + a.H - (b.y0 + b.H));
    const roofCol = (r) => colorId(shade('roof', Math.min(1, L * 0.9 + 0.15 + r * 0.1 + (rnd() - 0.5) * 0.15), 0, 0));
    const wallCol = () => colorId(shade('wall', Math.min(1, L * 0.85 + 0.1 + (rnd() - 0.5) * 0.12), 0, 0));
    placed.forEach((hq, i) => {
      const { x0, y0, w, roofRows, wallRows } = hq;
      // roof: a triangle of rows
      for (let r = 0; r < roofRows; r++) {
        const rw = w * (r === 0 ? 0.55 : 1.04), word = HOUSE.roof[(i + r) % HOUSE.roof.length];
        this.fitRow(word, F.SANSH, roofCol(r), x0 + (w - rw) / 2, y0 + rh * (r + 0.5), rw, rh * 1.02);
      }
      for (let r = 0; r < wallRows; r++) {
        const ww = w * 0.86, word = r === 0 ? name : (i % 2 ? 'casa' : 'pedra');
        this.fitRow(word, F.SANSB, wallCol(), x0 + (w - ww) / 2, y0 + rh * (roofRows + r + 0.5), ww, rh * 1.0);
      }
    });
    // church: a bell tower made of the word «campanar», read upwards
    if (wantChurch) {
      const th = hs * 4.6, tw = hs * 1.0;
      const tx = left - tw * 1.3, ty = cy + hs * 0.6;
      if (this.rectFree(tx - tw * 0.6, ty - th - hs * 1.6, tx + tw * 0.6, ty)) {
        const word = HOUSE.church, ww = this.width(F.SANSH, word) * tw / REF;
        this.push(word, F.SANSH, wallCol(), tx, ty, 0, -1, tw, th / ww);
        // roof cap
        this.fitRow('teula', F.SANSH, roofCol(0), tx - tw * 0.85, ty - th - hs * 0.45, tw * 1.7, hs * 0.75);
        this.markRect(tx - tw * 0.9, ty - th - hs * 1.0, tx + tw * 0.9, ty);
        if (this.fs >= 6) { this.push(HOUSE.bell, F.SERIFI, colorId(hex('#b07a1e')), tx + tw * 0.9, ty - th * 0.82, 1, 0, hs * 0.55); }
        left = Math.min(left, tx - tw); top = Math.min(top, ty - th - hs);
      }
    }
    return { top, bot, left, right };
  }
  // set a word stretched to an exact row width (the calligram trick)
  fitRow(word, fi, col, x, y, w, size) {
    const nat = this.width(fi, word) * size / REF;
    let sx = w / nat;
    if (sx < 0.45 && word.length > 2) { // too long: try shorter versions
      const short = word.slice(0, Math.max(2, Math.min(word.length - 1, Math.floor(word.length * sx / 0.6))));
      return this.fitRow(short, fi, col, x, y, w, size);
    }
    sx = Math.max(0.4, Math.min(sx, 2.4));
    this.push(word, fi, col, x + (w - nat * sx) / 2, y, 1, 0, size, sx);
  }

  // ---------------------------------------------------------------- flocks and cows
  layFlocks() {
    const fs = this.fs, rel = this.zoomRel;
    for (const f of this.m.flocks) {
      const cx = this.sx(f.x), cy = this.sy(f.y);
      if (!this.inView(cx, cy, 40)) continue;
      const rnd = rngOf(hashStr(`${f.x},${f.y}`));
      const sheep = f.kind === 'ovelles';
      const n = Math.round((sheep ? 9 : 5) * Math.min(2, Math.sqrt(rel)) + rnd() * 4);
      const size = fs * (sheep ? 0.95 : 1.0);
      const words = sheep ? FLOCK.sheep : FLOCK.cow;
      const fill = sheep ? colorId(hex('#fffaf0')) : -1;
      const ink = colorId(hex('#5e4f68'));
      let k = 0;
      for (let i = 0; i < n * 3 && k < n; i++) {
        const a = i * 2.39996, r = size * 0.95 * Math.sqrt(i + 0.5);
        const x = cx + Math.cos(a) * r * 1.6 - size, y = cy + Math.sin(a) * r * 0.8;
        const word = words[(i + (rnd() * 3) | 0) % words.length];
        const ww = this.width(F.SANSH, word) * size / REF;
        if (!this.rectFree(x - 1, y - size * 0.55, x + ww + 1, y + size * 0.55)) continue;
        const cl = this.clsAt(x + ww / 2, y);
        if (!(cl === 3 || cl === 5 || cl === 8)) continue;
        if (sheep) this.push(word, F.SANSH, fill, x, y, 1, 0, size, 1, ink);
        else {
          const cows = [hex('#7a4630'), hex('#3d3340'), hex('#a0623a')];
          if (rnd() < 0.4) this.push(word, F.SANSH, colorId(hex('#fffaf0')), x, y, 1, 0, size, 1, colorId(hex('#3d3340')));
          else this.push(word, F.SANSH, colorId(cows[(rnd() * 3) | 0]), x, y, 1, 0, size);
        }
        this.markRect(x - size * 0.2, y - size * 0.55, x + ww + size * 0.2, y + size * 0.55);
        k++;
        // bells
        if (!sheep && rnd() < 0.6) {
          const bs = size * 0.6, bw = this.width(F.SERIFI, 'dring') * bs / REF, bx = x + ww + bs * 0.2, by = y - size * 0.5;
          if (this.rectFree(bx, by - bs * 0.5, bx + bw, by + bs * 0.5)) { this.push(FLOCK.bell[(rnd() * 3) | 0], F.SERIFIB, colorId(hex('#c08a1c')), bx, by, 1, 0, bs); this.markRect(bx, by - bs * 0.5, bx + bw, by + bs * 0.5); }
        }
      }
      if (sheep && k > 3 && rel > 1.3) { // a shepherd and the dog
        for (const [word, col, dxm] of [['pastor', '#2f3f7a', 1], ['gos', '#6b4a2e', 1.9]]) {
          const x = cx + size * 5 * dxm, y = cy + size * 1.2, ww = this.width(F.SERIFIB, word) * size / REF;
          if (this.rectFree(x, y - size * 0.55, x + ww, y + size * 0.55)) { this.push(word, F.SERIFIB, colorId(hex(col)), x, y, 1, 0, size); this.markRect(x, y - size * 0.55, x + ww, y + size * 0.55); }
        }
      }
    }
  }

  // ---------------------------------------------------------------- clouds: spirals of «núvol»
  layClouds() {
    // each cumulus lobe gets a rim of «núvol» curling round its outline; the inside is filled later
    // with soft horizontal lines of cloud words (class CLOUD), so the billows read crisp from afar
    const fs = this.fs, z = this.v.z;
    const size = fs * 1.1, b = size * 1.02, fi = F.SERIFIB;
    const rimLit = hex('#d6b46a'), rimMid = hex('#b9b6dc'), rimSh = hex('#7c84c8');
    const sun = [-0.62, -0.78];
    const scale = size / REF;
    // front lobes are the lower ones: each lobe shows the top of its billow above the ones in front of it
    const lobes = [...this.clouds].sort((a, b) => b.y - a.y);
    lobes.forEach((L, li0) => {
      const cx = this.sx(L.x), cy = this.sy(L.y), R = L.r * z;
      if (!this.inView(cx, cy, R)) return;
      const gen = wordGen(LEX.cloud.core, LEX.cloud.rare, LEX.cloud.rareP, hashStr(`${L.x | 0}`));
      const insideOther = (x, y) => { const wx = this.v.ox + x * this.iz, wy = this.v.oy + y * this.iz; if (wy > L.base) return true; for (let k = 0; k < li0; k++) { const o = lobes[k]; if (o.c !== L.c) continue; if (Math.hypot(wx - o.x, wy - o.y) < o.r - 0.4 * b * this.iz) return true; } return false; };
      const rings = R > b * 4 ? [R - b * 0.55, R - b * 1.55] : [R - b * 0.55];
      rings.forEach((r, ri) => {
        let th = Math.PI * 0.92;
        const end = Math.PI * 2.08;
        let guard = 0;
        while (th < end && guard++ < 600) {
          const word = gen.next(); const ww = this.width(fi, word) * scale;
          const a1 = th + ww / r;
          const x0 = cx + Math.cos(th) * r, y0 = cy + Math.sin(th) * r, x1 = cx + Math.cos(a1) * r, y1 = cy + Math.sin(a1) * r;
          let dx = x1 - x0, dy = y1 - y0; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
          const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
          const ok = !insideOther(x0, y0) && !insideOther(x1, y1) && !insideOther(mx, my) && this.clsAt(mx, my) === CLOUD && this.clsAt(x0, y0) === CLOUD && this.clsAt(x1, y1) === CLOUD && this.wordFree(x0, y0, dx, dy, dl, size * 0.3);
          if (ok) {
            const nx = (mx - cx) / R, ny = (my - cy) / R;
            let li = Math.max(0, Math.min(1, 0.5 + 0.6 * (nx * sun[0] + ny * sun[1])));
            let c = li > 0.5 ? mix(rimMid, rimLit, (li - 0.5) * 2) : mix(rimSh, rimMid, li * 2);
            if (ri) c = mix(c, hex('#e9e2cf'), 0.35);
            this.push(word, fi, colorId(ink(c)), x0, y0, dx, dy, size);
            this.markWord(x0, y0, dx, dy, dl, size * 0.42);
          }
          th = a1 + (size * 0.22) / r;
        }
      });
    });
  }
  markDisc(cx, cy, R, maxY = 1e9) {
    const oc = this.oc, M = this.M;
    const a = Math.max(0, ((cx - R + M) / oc) | 0), bb = Math.min(this.gw - 1, ((cx + R + M) / oc) | 0), c = Math.max(0, ((cy - R + M) / oc) | 0), d = Math.min(this.gh - 1, ((cy + R + M) / oc) | 0);
    for (let gy = c; gy <= d; gy++) for (let gx = a; gx <= bb; gx++) { const x = gx * oc - M + oc / 2 - cx, y = gy * oc - M + oc / 2 - cy; if (x * x + y * y < R * R && gy * oc - M < maxY && this.clsAt(gx * oc - M, gy * oc - M) === SKY) this.occ[gy * this.gw + gx] = 1; }
  }

  // ---------------------------------------------------------------- forests: little trees made of stacked words
  layTrees() {
    // front to back: near trees are whole, the ones behind only show the crowns that peek above
    const fs = this.fs, rnd = this.rnd, v = this.v;
    const rh0 = fs * 0.74, tw0 = fs * 2.4;
    const stepY = rh0 * 0.95, stepX = tw0 * 0.5;
    const far = (y) => { const wy = v.oy + y * this.iz; return Math.max(0, 0.32 * Math.pow(1 - Math.max(0, Math.min(1, wy / this.H)), 1.8)); };
    const M = fs * 2;
    let row = 0;
    for (let y = v.h + M; y > -M; y -= stepY, row++) {
      const wy = v.oy + y * this.iz; const depth = Math.max(0, Math.min(1, wy / this.H));
      const sm = 0.86 + 0.28 * depth;
      for (let x = -M + ((row * 0.618) % 1) * stepX; x < v.w + M; x += stepX * sm * (0.8 + rnd() * 0.45)) {
        const bx = x + (rnd() - 0.5) * stepX * 0.3, by = y + (rnd() - 0.5) * stepY * 0.4;
        const c = this.clsAt(bx, by - rh0), c2 = this.clsAt(bx, by - rh0 * 3 * sm);
        if (c !== 4 || c2 !== 4) continue;
        const kind = rnd();
        const shape = kind < 0.62 ? TREE.fir : kind < 0.9 ? TREE.pine : TREE.leafy;
        const rows = shape.length;
        const rh = rh0 * sm * (0.9 + rnd() * 0.25), tw = tw0 * sm * (0.8 + rnd() * 0.35);
        const top = by - rows * rh;
        // which rows are free (bottom first); a tree needs its crown
        const free = []; const widths = [];
        let crown = true;
        for (let r = rows - 1; r >= 0; r--) {
          const f = shape === TREE.leafy ? [0.55, 0.85, 1, 0.8][r] : (r + 1.2) / (rows + 0.2);
          const w = tw * f; widths[r] = w;
          free[r] = this.rectFree(bx - w / 2, top + r * rh + 0.3, bx + w / 2, top + (r + 1) * rh - 0.3);
        }
        if (!free[0] || !free[1]) continue;
        // only contiguous rows from the top down
        let last = 0; while (last + 1 < rows && free[last + 1]) last++;
        const L = this.litW(v.ox + bx * this.iz, wy);
        const fr = far(by);
        const jit = (rnd() - 0.5) * 0.2;
        const rareRow = rnd() < 0.012 && fs > 5 ? (rnd() * (last + 1)) | 0 : -1;
        for (let r = 0; r <= last; r++) {
          const opts = shape[r]; let word = opts[(rnd() * opts.length) | 0];
          let col = colorId(shade('forest', Math.min(1, L * 0.85 + 0.02 + (rows - r) * 0.06 + jit), fr, 0));
          if (r === rareRow) { word = TREE.rareRow[(rnd() * TREE.rareRow.length) | 0]; col = colorId(hex('#a5512c')); }
          this.fitRow(word, L > 0.6 ? F.SANSH : F.SANSB, col, bx - widths[r] / 2, top + (r + 0.5) * rh, widths[r], rh * 1.08);
          this.markRect(bx - widths[r] / 2, top + r * rh + 0.3, bx + widths[r] / 2, top + (r + 1) * rh - 0.3);
        }
      }
    }
  }

  // ---------------------------------------------------------------- the streamline engine (Jobard–Lefer)
  dirAt(x, y) { // returns angle in [0, PI) bilinear in doubled-angle space
    const wx = this.v.ox + x * this.iz - 0.5, wy = this.v.oy + y * this.iz - 0.5;
    const W = this.W, H = this.H;
    if (wy < 0 || wy >= H - 1 || wx < 0 || wx >= W - 1) return 0;
    const x0 = wx | 0, y0 = wy | 0, fx = wx - x0, fy = wy - y0, k = y0 * W + x0, d = this.dir, cls = this.C;
    let c = 0, s = 0, wsum = 0;
    const acc = (kk, w) => { if (cls[kk] < 2) return; const b = d[kk]; c += this.cos2[b] * w; s += this.sin2[b] * w; wsum += w; };
    acc(k, (1 - fx) * (1 - fy)); acc(k + 1, fx * (1 - fy)); acc(k + W, (1 - fx) * fy); acc(k + W + 1, fx * fy);
    if (!wsum) return 0;
    return Math.atan2(s, c) / 2;
  }

  dirNear(x, y) { const wx = (this.v.ox + x * this.iz) | 0, wy = (this.v.oy + y * this.iz) | 0; if (wx < 0 || wy < 0 || wx >= this.W || wy >= this.H) return 0; return (this.dir[wy * this.W + wx] / 255) * Math.PI; }
  layStreams() {
    const v = this.v, fs = this.fs, rnd = this.rnd;
    const M = fs * 2;
    // size / spacing by group & depth
    const sizeAt = (g, x, y) => {
      const wy = v.oy + y * this.iz;
      if (g === 3) { // sky: bigger high up
        const col = Math.max(0, Math.min(this.W - 1, (v.ox + x * this.iz) | 0));
        const t = Math.max(0, Math.min(1, (this.silS[col] - wy) / (this.silS[col] - this.skyTop[col])));
        return fs * (0.95 + 0.75 * t);
      }
      if (g === 4) return fs * 1.0;
      const depth = Math.max(0, Math.min(1, wy / this.H));
      const base = g === 1 ? 1 : g === 2 ? 0.9 : 0.86;
      return fs * base * (0.84 + 0.32 * depth);
    };
    const lead = 0.94, skyLead = 1.12;
    // spatial hash of streamline points
    const cell = fs * 1.2;
    const hw = Math.ceil((v.w + 2 * M) / cell) + 1, hh = Math.ceil((v.h + 2 * M) / cell) + 1;
    const head = new Int32Array(hw * hh).fill(-1);
    let cap = 1 << 16; let PX = new Float32Array(cap), PY = new Float32Array(cap), PL = new Int32Array(cap), NX = new Int32Array(cap); let np = 0;
    const addPt = (x, y, line) => {
      if (np >= cap) { cap *= 2; const a = new Float32Array(cap); a.set(PX); PX = a; const b2 = new Float32Array(cap); b2.set(PY); PY = b2; const c = new Int32Array(cap); c.set(PL); PL = c; const d = new Int32Array(cap); d.set(NX); NX = d; }
      const gx = ((x + M) / cell) | 0, gy = ((y + M) / cell) | 0; if (gx < 0 || gy < 0 || gx >= hw || gy >= hh) return;
      const k = gy * hw + gx; PX[np] = x; PY[np] = y; PL[np] = line; NX[np] = head[k]; head[k] = np; np++;
    };
    const tooClose = (x, y, d, line, selfFrom) => {
      const r = Math.ceil(d / cell); const gx = ((x + M) / cell) | 0, gy = ((y + M) / cell) | 0; const d2 = d * d;
      for (let j = gy - r; j <= gy + r; j++) { if (j < 0 || j >= hh) continue; for (let i = gx - r; i <= gx + r; i++) { if (i < 0 || i >= hw) continue;
        for (let p = head[j * hw + i]; p >= 0; p = NX[p]) { if (PL[p] === line && p >= selfFrom) continue; const dx = PX[p] - x, dy = PY[p] - y; if (dx * dx + dy * dy < d2) return true; } } }
      return false;
    };
    const groupAt = (x, y) => GROUP_OF[this.clsAt(x, y)];
    const outside = (x, y) => x < -M || y < -M || x > v.w + M || y > v.h + M;

    const lines = [];
    let lineId = 0;
    const trace = (sx0, sy0, g) => {
      const size = sizeAt(g, sx0, sy0), dsep = size * (g === 3 ? skyLead : lead), dtest = dsep * 0.64, h = Math.max(0.6, size * 0.4);
      const startNp = np;
      const half = (sign) => {
        const pts = [];
        const dfn = g >= 16 && g < 100 ? this.dirNear : this.dirAt; let x = sx0, y = sy0; let a = dfn.call(this, x, y); let dx = Math.cos(a) * sign, dy = Math.sin(a) * sign;
        if (g === 3 || g === 2 || g === 4) { dx = sign; dy = 0; }
        for (let i = 0; i < 4000; i++) {
          // RK2
          let a1 = g === 3 || g === 2 || g === 4 ? 0 : dfn.call(this, x + dx * h * 0.5, y + dy * h * 0.5);
          let ex = Math.cos(a1), ey = Math.sin(a1); if (ex * dx + ey * dy < 0) { ex = -ex; ey = -ey; }
          if (ex * dx + ey * dy < 0.72) break; // too sharp a turn
          const nx = x + ex * h, ny = y + ey * h;
          if (outside(nx, ny) || groupAt(nx, ny) !== g || this.occAt(nx, ny)) break;
          if (tooClose(nx, ny, dtest, lineId, startNp)) break;
          x = nx; y = ny; dx = ex; dy = ey; pts.push(x, y);
        }
        return pts;
      };
      const f = half(1), bk = half(-1);
      const pts = [];
      for (let i = bk.length - 2; i >= 0; i -= 2) pts.push(bk[i], bk[i + 1]);
      pts.push(sx0, sy0);
      for (let i = 0; i < f.length; i += 2) pts.push(f[i], f[i + 1]);
      const n = pts.length / 2;
      if (n * h < size * 1.6) return null;
      for (let i = 0; i < n; i++) addPt(pts[2 * i], pts[2 * i + 1], lineId);
      const L = { pts, g, size, dsep, h, id: lineId++ };
      lines.push(L);
      return L;
    };
    const queue = [];
    const seedOk = (x, y, g, dsep) => !outside(x, y) && groupAt(x, y) === g && !this.occAt(x, y) && !tooClose(x, y, dsep * 0.8, -1, 0);
    const spawn = (L) => {
      const { pts, dsep } = L; const n = pts.length / 2; const step = Math.max(1, Math.round((dsep * 0.9) / L.h));
      for (let i = 0; i < n - 1; i += step) {
        const x = pts[2 * i], y = pts[2 * i + 1]; let tx = pts[2 * i + 2] - x, ty = pts[2 * i + 3] - y; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
        queue.push(x - ty * dsep, y + tx * dsep, L.g, x + ty * dsep, y - tx * dsep, L.g);
      }
    };
    // coarse seed grid
    const gs = fs * 2;
    const seeds = [];
    for (let y = -M; y < v.h + M; y += gs) for (let x = -M; x < v.w + M; x += gs) seeds.push(x + rnd() * gs * 0.5, y + rnd() * gs * 0.5);
    for (let s = 0; s < seeds.length; s += 2) {
      const x = seeds[s], y = seeds[s + 1]; const g = groupAt(x, y); if (!g) continue;
      const dsep = sizeAt(g, x, y) * (g === 3 ? skyLead : lead);
      if (!seedOk(x, y, g, dsep)) continue;
      const L = trace(x, y, g); if (!L) continue; spawn(L);
      while (queue.length) {
        const g2 = queue.pop(), y2 = queue.pop(), x2 = queue.pop();
        if (groupAt(x2, y2) !== g2) continue;
        const d2 = sizeAt(g2, x2, y2) * (g2 === 3 ? skyLead : lead);
        if (!seedOk(x2, y2, g2, d2)) continue;
        const L2 = trace(x2, y2, g2); if (L2) spawn(L2);
      }
    }
    this.lines = lines;
    // ---------------- words on the lines
    for (const L of lines) this.wordsOnLine(L);
  }

  wordsOnLine(L) {
    const { pts, size } = L; const n = pts.length / 2; const v = this.v, rnd = this.rnd;
    // runs of equal class
    const cl = new Uint8Array(n); for (let i = 0; i < n; i++) cl[i] = this.clsAt(pts[2 * i], pts[2 * i + 1]);
    const cum = new Float32Array(n); for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(pts[2 * i] - pts[2 * i - 2], pts[2 * i + 1] - pts[2 * i - 1]);
    // merge flickering short runs into their neighbours (only within the natural group)
    if (L.g === 1) {
      const minRun = size * 3;
      for (let pass = 0; pass < 3; pass++) {
        let a = 0;
        while (a < n) {
          let b = a; while (b + 1 < n && cl[b + 1] === cl[a]) b++;
          const len = cum[b] - cum[a];
          if (len < minRun && (a > 0 || b < n - 1)) {
            const left = a > 0 ? cl[a - 1] : -1, right = b < n - 1 ? cl[b + 1] : -1;
            const nc = left < 0 ? right : right < 0 ? left : (a > 0 && b < n - 1 && left === right ? left : (rnd() < 0.5 ? left : right));
            for (let k = a; k <= b; k++) cl[k] = nc;
          }
          a = b + 1;
        }
      }
    }
    let i0 = 0;
    for (let i = 1; i <= n; i++) {
      if (i < n && cl[i] === cl[i0]) continue;
      const c = cl[i0]; const s0 = cum[i0] + (i0 ? size * 0.12 : 0), s1 = cum[i - 1] - (i < n ? size * 0.12 : 0);
      if (s1 - s0 > size * 1.2) {
        // reading direction for this run
        const ax = pts[2 * (i - 1)] - pts[2 * i0], ay = pts[2 * (i - 1) + 1] - pts[2 * i0 + 1];
        const reverse = ax < -0.15 * Math.abs(ay) || (Math.abs(ax) <= 0.15 * Math.abs(ay) && ay > 0);
        const mi = (i0 + i - 1) >> 1; const mx = pts[2 * mi], my = pts[2 * mi + 1];
        const gen = this.genFor(c, mx, my);
        const fi = this.fontFor(c, mx, my);
        const colorFn = this.colorFn(c);
        this.setAlong(pts, { fi, size, gen, s0, s1, reverse, lead: rnd() * size * 0.6, gap: size * (c >= 16 ? 0.3 : 0.2), color: colorFn });
      }
      i0 = i;
    }
  }

  fontFor(c, x, y) {
    if (c === SKY || c === CLOUD) return F.SERIFI;
    if (c === 2) return F.SERIFI;
    if (c >= 16) return F.SANSH;
    const L = this.litW(this.v.ox + x * this.iz, this.v.oy + y * this.iz);
    if (c === 6 || c === 7) return L > 0.5 ? F.SERIFB : F.SERIF;
    return L > 0.6 ? F.SANSH : L > 0.35 ? F.SANSB : F.SANS6;
  }

  genFor(c, x, y) {
    const seed = (this.rnd() * 1e9) | 0;
    if (c === SKY) return wordGen(LEX.sky.core, LEX.sky.rare, LEX.sky.rareP, seed);
    if (c === CLOUD) return wordGen(LEX.cloud.core, LEX.cloud.rare, LEX.cloud.rareP, seed);
    if (c >= 16) { const k = LEX.crop[c - 16]; return wordGen(k.core, k.rare, k.rareP, seed); }
    if (c === 6 || c === 7) {
      // mountains are made of their own names
      const wx = this.v.ox + x * this.iz, wy = this.v.oy + y * this.iz;
      let best = null, bd = 1e9;
      for (const p of this.m.peaks) { const d = Math.hypot(p.x - wx, (p.y - wy) * 1.4); if (d < bd) { bd = d; best = p; } }
      const base = c === 6 ? LEX.rock : LEX.snow;
      if (best && bd < 120) {
        const alt = best.alt ? String(best.alt).replace(/(\d)(\d{3})$/, '$1.$2') : null;
        const core = c === 6 ? [best.name, ...(alt ? [alt] : []), best.name, 'roca', best.name, 'pedra'] : ['neu', 'neu', best.name, 'neu', ...(alt ? [alt] : [])];
        return wordGen(core, base.rare, base.rareP, seed);
      }
      return wordGen(base.core, base.rare, base.rareP, seed);
    }
    const lx = LEX[LEX_OF[c]] || LEX.meadow;
    return wordGen(lx.core, lx.rare, lx.rareP, seed);
  }

  colorFn(c) {
    const v = this.v, H = this.H;
    const far = (wy) => 0.34 * Math.pow(1 - Math.max(0, Math.min(1, wy / H)), 1.8);
    if (c === SKY) {
      const zen = hex('#3f8ade'), midc = hex('#62a0e6'), hor = hex('#93bfea'), warm = hex('#c4d8e6');
      return (x, y, word) => {
        const wx = v.ox + x * this.iz, wy = v.oy + y * this.iz; const col = Math.max(0, Math.min(this.W - 1, wx | 0));
        const t = Math.max(0, Math.min(1, (this.silS[col] - wy) / (this.silS[col] - this.skyTop[col]))); // 0 horizon .. 1 top
        let cc = t > 0.45 ? mix(midc, zen, (t - 0.45) / 0.55) : mix(hor, midc, t / 0.45);
        if (t < 0.07) cc = mix(warm, cc, t / 0.07);
        if (word.length > 8) cc = mix(cc, hex('#2d4f9a'), 0.3);
        return colorId(ink(cc));
      };
    }
    if (c === CLOUD) {
      const lit = hex('#ece0bc'), mid = hex('#c8cbec'), sh = hex('#8e97d6');
      return (x, y) => {
        const wx = v.ox + x * this.iz, wy = v.oy + y * this.iz;
        const mx = Math.max(0, Math.min(this.cmW - 1, (wx / 2) | 0)), my = Math.max(0, Math.min(this.cmH - 1, ((wy + this.SKYH) / 2) | 0));
        const li = this.clit[my * this.cmW + mx] / 255;
        return colorId(ink(li > 0.5 ? mix(mid, lit, (li - 0.5) * 2) : mix(sh, mid, li * 2)));
      };
    }
    const rampName = c >= 16 && c < 100 ? 'crop' + (c - 16) : LEX_OF[c] || 'meadow';
    return (x, y, word) => {
      const wx = v.ox + x * this.iz, wy = v.oy + y * this.iz;
      const L = this.litW(wx, wy);
      let Lr = c === 7 ? 0.25 + L * 0.85 : L * 1.05 - 0.05;
      const j = (this.rnd() - 0.5) * 0.12;
      let col = shade(rampName, Lr, far(wy), j);
      if (word.length > 9 && c < 16) col = mix(col, hex('#2c2a4a'), 0.18); // rare phrases a touch darker
      return colorId(col);
    };
  }
}

// ---------------------------------------------------------------- word generators
function wordGen(core, rare, rareP, seed) {
  const r = rngOf(seed);
  let pending = [];
  const all = [...core];
  const shortest = [...new Set(core)].sort((a, b) => a.length - b.length);
  return {
    next() {
      if (pending.length) return pending.shift();
      if (rare.length && r() < rareP) { const ph = rare[(r() * rare.length) | 0]; pending = ph.split(' '); return pending.shift(); }
      return all[(r() * all.length) | 0];
    },
    fit(maxW, fi, eng) { // longest core word that fits
      pending = [];
      let best = null, bw = 0;
      for (const w of shortest) { const ww = eng.width(fi, w); if (ww <= maxW && ww > bw) { best = w; bw = ww; } }
      return best;
    },
  };
}
function sentenceGen(text, offset, once = false) {
  const words = text.split(' ').filter(Boolean); let i = offset % words.length; let done = false;
  return {
    next() { if (once && done) return ''; const w = words[i]; i = (i + 1) % words.length; if (i === 0) done = true; return w; },
    fit() { return null; },
  };
}
function offsetPolyline(pts, off) {
  const n = pts.length / 2, out = new Float32Array(pts.length);
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
    let tx = pts[2 * b] - pts[2 * a], ty = pts[2 * b + 1] - pts[2 * a + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    out[2 * i] = pts[2 * i] - ty * off; out[2 * i + 1] = pts[2 * i + 1] + tx * off;
  }
  return out;
}

// ---------------------------------------------------------------- drawing
export function drawItems(ctx, items, dpr, ox = 0, oy = 0) {
  // bucket by font & colour
  const buckets = new Map();
  for (let i = 0; i < items.length; i++) { const it = items[i]; const k = it.f * 65536 + it.c; let b = buckets.get(k); if (!b) buckets.set(k, (b = [])); b.push(it); }
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  // outlines first (sheep etc.)
  ctx.lineJoin = 'round';
  for (const [k, arr] of buckets) {
    const f = (k / 65536) | 0, c = k & 65535;
    ctx.font = FONTS[f]; ctx.fillStyle = COLORS[c];
    for (const it of arr) {
      ctx.setTransform(it.a * dpr, it.b * dpr, it.cc * dpr, it.d * dpr, (it.x + ox) * dpr, (it.y + oy) * dpr);
      if (it.o >= 0) { ctx.strokeStyle = COLORS[it.o]; ctx.lineWidth = 6; ctx.strokeText(it.t, 0, 0); }
      ctx.fillText(it.t, 0, 0);
    }
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}
