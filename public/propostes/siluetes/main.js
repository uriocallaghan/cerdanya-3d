// Siluetes — the Cerdanya as backlit cut-outs.
// Real skylines (precomputed from the z11 DEM by scripts/propostes/siluetes/skylines.mjs)
// are split into depth bands; each band is one flat colour, one Path2D per 10° chunk,
// that also carries its trees, farms and villages, so a whole layer is a single fill.
// Three stacked canvases: sky (gradient, glow, rays, clouds, stars), layers (static until
// the view or the hour changes) and the near meadow (swaying grass, fireflies, birds).
import * as S from './shapes.js';
import { palette, css, mix } from './palette.js';
import { buildSky, drawSky } from './sky.js';

const EX = 3;                       // vertical exaggeration of terrain (and object scale)
const R2D = 180 / Math.PI;
const CH = 10, XMIN = -60, XMAX = 420;
const NCH = Math.ceil((XMAX - XMIN) / CH);
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const DPR = Math.min(window.devicePixelRatio || 1, 2);

const $ = (s) => document.querySelector(s);
const cvSky = $('#sky'), cvLay = $('#layers'), cvFg = $('#fg');
const gSky = cvSky.getContext('2d'), gLay = cvLay.getContext('2d'), gFg = cvFg.getContext('2d');
const labelsEl = $('#labels'), card = $('#card');

let W = 0, H = 0, basePpd = 14;
const cam = { az: 236, zoom: 1, yc: 6 };
let tod = 0.24;                     // 0 golden hour … 1 blue hour
let meta, view, V;                  // V = built view
let lean = 0, leanV = 0;            // parallax sway while panning
let dirtyLayers = true;
const wrap360 = (a) => ((a % 360) + 360) % 360;
const near = (x, ref) => x + 360 * Math.round((ref - x) / 360);

// ------------------------------------------------------------------ data
async function loadView(id) {
  const v = meta.views.find((q) => q.id === id);
  const buf = await (await fetch(`./data/${id}.bin`)).arrayBuffer();
  const NB = meta.bands.length - 1, NAZ = meta.naz;
  const ang = new Int16Array(buf, 0, NAZ * NB);
  const dist = new Uint16Array(buf, NAZ * NB * 2, NAZ * NB);
  const forest = new Uint8Array(buf, NAZ * NB * 4, NAZ * NB);
  const exitB = buf.slice(NAZ * NB * 5, NAZ * NB * 5 + NAZ * 2);
  const exit = new Uint16Array(exitB);
  return { v, NB, NAZ, ang, dist, forest, exit };
}

// ------------------------------------------------------------------ build
const CFG = {
  bellver: { az0: 265.5, t0: 0.24, camOff: 8, dawn: false, midDist: 210, nearDist: 75 },
  llivia: { az0: 80, t0: 0.1, dawn: true, midDist: 200, nearDist: 72 },
  fontromeu: { az0: 239.5, t0: 0.24, dawn: false, midDist: 220, nearDist: 75 },
};

function buildView(D) {
  const { v, NB, NAZ, ang, dist, forest, exit } = D;
  const cfg = { ...CFG[v.id] };
  // where the sun stands at the opening hour: the hand-made foreground is composed around it
  cfg.hero = cfg.az0 + (cfg.dawn ? 1 : -1) * (7 - 17 * cfg.t0) * 0.92 - 1.5 + (cfg.camOff || 0);
  const idx = (x) => ((Math.round(x * 10) % NAZ) + NAZ) % NAZ;
  const profRaw = (b, a) => { const e = ang[a * NB + b]; return e === -32768 ? NaN : (e / 1000) * EX; };
  const prof = (b, x) => {
    const f = x * 10, a0 = Math.floor(f), t = f - a0;
    const i0 = ((a0 % NAZ) + NAZ) % NAZ, i1 = (i0 + 1) % NAZ;
    const y0 = profRaw(b, i0), y1 = profRaw(b, i1);
    if (Number.isNaN(y0)) return y1; if (Number.isNaN(y1)) return y0;
    return y0 + (y1 - y0) * t;
  };
  // max of nearer bands at each azimuth (for visibility of an edge)
  const nearMax = [];
  for (let b = 0; b < NB; b++) {
    const arr = new Float32Array(NAZ).fill(-999);
    for (let a = 0; a < NAZ; a++) for (let k = 0; k < b; k++) { const y = profRaw(k, a); if (y > arr[a]) arr[a] = y; }
    nearMax.push(arr);
  }
  const top = new Float32Array(NAZ).fill(-999); // overall skyline
  for (let a = 0; a < NAZ; a++) for (let k = 0; k < NB; k++) { const y = profRaw(k, a); if (y > top[a]) top[a] = y; }

  // foreground bases: keep the valley floor and its villages in view
  const sector = [];
  for (let x = cfg.az0 - 22; x <= cfg.az0 + 22; x += 0.5) {
    let m = 999; for (let b = 3; b <= 5; b++) { const y = prof(b, x); if (!Number.isNaN(y) && y > -90) m = Math.min(m, Math.max(y, nearMax[b][idx(x)])); }
    if (m < 999) sector.push(m);
  }
  sector.sort((a, b) => a - b);
  let low = sector[Math.floor(sector.length * 0.3)] ?? -6;
  for (const p of v.places) if (p.vis && p.pr >= 2 && Math.abs(near(p.az, cfg.az0) - cfg.az0) < 16 && p.d > 1500) low = Math.min(low, p.el * EX - 0.3);
  const midBase = Math.min(low - 1.6, -5.5);
  const nearBase = midBase - 3.2;

  const layers = [];
  const mkLayer = (name, d, opts = {}) => {
    const L = { name, d, fills: [], vils: [], ext: [], wins: [], tops: new Float32Array(NAZ), ...opts };
    for (let c = 0; c < NCH; c++) { L.fills.push(null); L.vils.push(null); L.ext.push([XMIN + c * CH, XMIN + (c + 1) * CH]); }
    return L;
  };
  const chunkOf = (x) => Math.max(0, Math.min(NCH - 1, Math.floor((x - XMIN) / CH)));
  const getFill = (L, c) => (L.fills[c] ||= new Path2D());
  const getVil = (L, c) => (L.vils[c] ||= new Path2D());
  // ground polygon for a profile function, chunked
  const addGround = (L, yf) => {
    for (let c = 0; c < NCH; c++) {
      const x0 = XMIN + c * CH - 0.15, x1 = XMIN + (c + 1) * CH + 0.15;
      const p = getFill(L, c);
      p.moveTo(x0, -400);
      let any = false;
      for (let x = x0; x <= x1 + 1e-6; x += 0.1) {
        let y = yf(x);
        if (Number.isNaN(y)) y = -400; else any = true;
        p.lineTo(x, y);
      }
      p.lineTo(x1, -400); p.closePath();
      if (!any) L.fills[c] = null;
    }
    for (let a = 0; a < NAZ; a++) { const y = yf(a / 10); L.tops[a] = Number.isNaN(y) ? -400 : y; }
  };
  // place an item for x in [0,360) and duplicate across the seam
  const place = (L, sh, x, y, s, flip, toVil = false) => {
    for (const off of [-360, 0, 360]) {
      const xx = x + off; if (xx < XMIN - 5 || xx > XMAX + 5) continue;
      const c = chunkOf(xx);
      S.emit(toVil ? getVil(L, c) : getFill(L, c), sh, xx, y, s, flip);
      const e = L.ext[c], a1 = xx + sh.x0 * s * (flip ? -1 : 1), a2 = xx + sh.x1 * s * (flip ? -1 : 1);
      e[0] = Math.min(e[0], a1, a2); e[1] = Math.max(e[1], a1, a2);
    }
  };
  const R = S.rng(v.id.length * 977 + 13);
  const firCache = { 0: [], 1: [], 2: [] }, leafCache = [], pineCache = [], popCache = [];
  for (let i = 0; i < 10; i++) { firCache[0].push(S.fir(100 + i, 0)); firCache[1].push(S.fir(200 + i, 1)); firCache[2].push(S.fir(300 + i, 2)); }
  for (let i = 0; i < 8; i++) { leafCache.push(S.broadleaf(400 + i, i < 4 ? 0 : 1)); pineCache.push(S.pine(500 + i)); popCache.push(S.poplar(600 + i)); }
  const tooth = { rings: [new Float32Array([-0.18, 0, 0, 1, 0.18, 0])], x0: -0.18, x1: 0.18, top: 1 };
  const tree = (size, forestF) => {
    const r = R();
    if (size < 0.12) return tooth;
    const lod = size < 0.7 ? 2 : size < 2.5 ? 1 : 0;
    if (forestF > 0.35 || r < 0.6) return r < 0.82 ? firCache[lod][Math.floor(R() * 10)] : pineCache[Math.floor(R() * 8)];
    return r < 0.85 ? leafCache[(lod === 0 ? 0 : 4) + Math.floor(R() * 4)] : popCache[Math.floor(R() * 8)];
  };

  // --- beyond the territory: low distant ranges (the DEM stops at the outline)
  {
    const L = mkLayer('beyond', 60000, { band: NB });
    const h0 = v.h0;
    const yb = (x) => {
      const a = idx(x); const ex = exit[a] * 100;
      if (!ex) return NaN;
      const D = ex + 16000 + 6000 * Math.sin(x * 0.05 + 1.3);
      const Hb = 1850 + 380 * Math.sin(x * 0.11 + 0.7) + 220 * Math.sin(x * 0.29 + 2.1) + 90 * Math.sin(x * 0.83) + 40 * Math.sin(x * 2.3);
      return Math.atan2(Hb - h0 - (D * D) / (2 * 6371000) * 0.87, D) * R2D * EX;
    };
    addGround(L, yb);
    layers.push(L);
  }
  // --- DEM bands, far to near
  const repDist = [280, 1000, 2600, 5500, 9800, 15500, 23000, 40000];
  for (let b = NB - 1; b >= 0; b--) {
    const L = mkLayer('band' + b, repDist[b], { band: b });
    addGround(L, (x) => prof(b, x));
    // trees, comb of forest on the ridges, farms
    if (b <= 5) {
      let x = 0;
      while (x < 360) {
        const a = idx(x), y = prof(b, x);
        const dm = Math.max(200, dist[a * NB + b]);
        const unit = (R2D * EX) / dm;            // world units per metre at that distance
        const fo = forest[a * NB + b] / 255;
        const vis = Number.isNaN(y) ? -99 : y - nearMax[b][a];
        const h = 16 + 14 * R();
        const hero = Math.abs(near(x, cfg.hero) - cfg.hero) < 16;
        const size = Math.min(h * unit, b === 0 ? (hero ? 1.6 : 4) : b === 1 ? (hero ? 2.2 : 5) : 99);
        if (vis > -size * 0.7 && !Number.isNaN(y)) {
          const pr = (fo > 0.45 ? 0.97 : fo > 0.2 ? 0.55 : 0.07) * (hero && b <= 1 ? 0.35 : 1);
          if (R() < pr) {
            const sh = tree(size, fo);
            const yy = Math.min(y, prof(b, x - size * 0.15), prof(b, x + size * 0.15)) - size * 0.04;
            place(L, sh, x, yy, size, R() < 0.5);
            x += size * (fo > 0.45 ? 0.18 + 0.22 * R() : 0.4 + 1.6 * R());
            continue;
          }
          // occasional farm, barn or haystack on open land
          if (fo < 0.15 && b >= 1 && b <= 3 && R() < 0.012) {
            const q = R();
            const sh = q < 0.5 ? S.village(Math.floor(R() * 1e6), 'farm') : q < 0.75 ? S.haystack(Math.floor(R() * 1e6)) : S.barn(Math.floor(R() * 1e6));
            place(L, sh, x, y - 0.4 * unit, unit, R() < 0.5);
          }
        }
        x += Number.isNaN(y) ? 0.3 : Math.max(0.03, size * 0.5);
      }
    }
    layers.push(L);
  }
  // --- villages (as a slightly darker sub-layer of their band)
  for (const p of v.places) {
    if (!p.vis || p.d < 900 || p.d > 32000) continue;
    if (!['town', 'village', 'hamlet'].includes(p.kind)) continue;
    const L = layers.find((q) => q.band === p.band); if (!L) continue;
    const VS = Math.max(1, Math.min(3, Math.sqrt(p.d / 2500)));
    const unit = (R2D * EX) / p.d * VS;
    const seed = [...p.name].reduce((s, ch) => s * 31 + ch.charCodeAt(0), 7) >>> 0;
    const sh = S.village(seed, p.kind === 'town' ? 'town' : p.kind === 'village' ? 'village' : 'hamlet');
    const y = p.el * EX - 0.12;
    place(L, sh, p.az, y, unit, false, true);
    if (p.kind === 'town') place(L, S.belltowerAlone(1), p.az + 0.1 * unit * 30, y, unit, false, true);
    p.topY = y + sh.top * unit * (p.kind === 'town' ? 1.2 : 1);
    for (let i = 0; i < sh.wins.length; i += 2) L.wins.push(p.az + sh.wins[i] * unit, y + sh.wins[i + 1] * unit);
  }

  // --- foreground: the meadow at ~200 m with the flock, fences, haystacks, firs
  const midD = cfg.midDist, nearD = cfg.nearDist;
  const mu = (R2D * EX) / midD;                 // world units per metre
  const midY = (x) => midBase - 3.4 * Math.exp(-(((near(x, cfg.hero) - cfg.hero) / 10) ** 2)) + 0.9 * Math.sin(x * 0.09 + 0.4) + 0.5 * Math.sin(x * 0.23 + 2) + 0.25 * Math.sin(x * 0.71 + 1);
  {
    const L = mkLayer('mid', midD, { fg: 1 });
    addGround(L, midY);
    // grass fringe
    for (let x = 0; x < 360; x += 0.06 + R() * 0.12) {
      const h = (0.25 + R() * 0.45) * mu, w = 0.03 * mu, lx = (R() - 0.5) * 0.25 * h, y = midY(x);
      const sh = { rings: [new Float32Array([-w, -0.05, lx, h, w, -0.05])], x0: -w, x1: w, top: h };
      place(L, sh, x, y, 1, false);
    }
    // forests & copses around the ring (denser away from the sun)
    for (let x = 0; x < 360; ) {
      const away = Math.abs(near(x, cfg.hero) - cfg.hero);
      const dense = away > 34 ? 0.5 : away > 22 ? 0.18 : 0;
      if (R() < dense) {
        const n = 2 + Math.floor(R() * 6);
        let xx = x;
        for (let i = 0; i < n; i++) {
          const h = (12 + 16 * R()) * mu;
          xx += h * (0.12 + 0.16 * R());
          if (Math.abs(near(xx, cfg.hero) - cfg.hero) < 15) continue;
          const sh = R() < 0.75 ? firCache[h > 3 ? 0 : 1][Math.floor(R() * 10)] : leafCache[(h > 3 ? 0 : 4) + Math.floor(R() * 4)];
          place(L, sh, xx, midY(xx) - 0.2 * mu, h, R() < 0.5);
        }
        x = xx + 2 + R() * 3;
      } else x += 2 + R() * 4;
    }
    // hero: flock with shepherd and dog, haystacks, a barn with a weathervane, fences
    const a0 = cfg.hero;
    const flockX = a0 - 3.2;
    for (let i = 0; i < 26; i++) {
      const xx = flockX + (R() - 0.5) * 9 + (R() - 0.5) * 3;
      const sh = S.sheep(1000 + i, R() < 0.6 ? 'graze' : 'stand');
      const s = mu * (0.85 + R() * 0.25) * (R() < 0.2 ? 0.7 : 1);
      place(L, sh, xx, midY(xx) - 0.1 * mu - R() * 0.25 * mu, s, R() < 0.5);
    }
    place(L, S.shepherd(1), flockX + 5.2, midY(flockX + 5.2) - 0.1 * mu, mu, true);
    place(L, S.dog(2), flockX - 5.4, midY(flockX - 5.4) - 0.05 * mu, mu, false);
    for (const [dx, k] of [[a0 + 7.5, 1], [a0 + 9.6, 2], [a0 - 11, 3]]) place(L, S.haystack(k), dx, midY(dx) - 0.15 * mu, mu * 0.95, k === 2);
    place(L, S.barn(7), a0 + 15.5, midY(a0 + 15.5) - 0.3 * mu, mu * 0.9, false);
    for (const dx of [a0 + 13.5, a0 + 19.5, a0 - 19]) place(L, leafCache[Math.floor(R() * 4)], dx, midY(dx) - 0.2 * mu, mu * (9 + R() * 4), R() < 0.5);
    // a wooden fence wandering along the meadow
    const fence = (xa, xb, s) => {
      for (let x = xa; x <= xb; x += 2.6 * s) {
        const y = midY(x);
        place(L, { rings: [new Float32Array([-0.06, 1.25, 0, 1.35, 0.06, 1.25, 0.07, -0.1, -0.07, -0.1])], x0: -0.07, x1: 0.07, top: 1.35 }, x, y, s, false);
        const x2 = Math.min(xb, x + 2.6 * s), y2 = midY(x2);
        if (x2 > x) for (const hh of [0.55, 1.05]) {
          const rail = new Float32Array([0, y + hh * s + 0.035 * s, x2 - x, y2 + hh * s + 0.035 * s, x2 - x, y2 + hh * s - 0.03 * s, 0, y + hh * s - 0.03 * s]);
          place(L, { rings: [rail], x0: 0, x1: x2 - x, top: hh }, x, 0, 1, false);
        }
      }
    };
    // framing trees: a tall fir group on one side, a big broadleaf on the other
    for (const [x, h, kind] of [[a0 - 27, 24, 'fir'], [a0 - 24.5, 17, 'fir'], [a0 - 30, 20, 'pine'], [a0 - 11.5, 11, 'fir'], [a0 - 13, 7, 'fir'], [a0 + 27, 15, 'leaf'], [a0 + 31, 21, 'fir'], [a0 + 60, 22, 'fir'], [a0 - 60, 16, 'leaf'], [a0 + 120, 22, 'fir'], [a0 + 200, 15, 'leaf']]) {
      const sh = kind === 'fir' ? S.fir(Math.floor(x * 10), 0) : kind === 'pine' ? S.pine(Math.floor(x * 7)) : S.broadleaf(Math.floor(x * 3), 0);
      place(L, sh, x, midY(x) - 0.3 * mu, h * mu, x > a0);
    }
    fence(a0 - 16, a0 - 7.5, mu);
    fence(a0 + 4, a0 + 13, mu);
    layers.push(L);
  }

  // --- the near meadow (~40 m): ground, cows, big trees. Grass is drawn live.
  const nu = (R2D * EX) / nearD;
  const nearY = (x) => nearBase - 1.4 * Math.exp(-(((near(x, cfg.hero) - cfg.hero) / 9) ** 2)) + 1.1 * Math.sin(x * 0.075 + 2.2) + 0.6 * Math.sin(x * 0.19 + 0.5) + 0.3 * Math.sin(x * 0.53 + 1.7);
  const NL = mkLayer('near', nearD, { fg: 2 });
  addGround(NL, nearY);
  {
    const a0 = cfg.hero;
    const cows = [[a0 - 6.2, 'graze', false], [a0 + 4.6, 'stand', true], [a0 + 13, 'graze', true], [a0 - 30, 'stand', false], [a0 + 32, 'graze', true], [a0 + 170, 'stand', false]];
    cows.forEach(([x, pose, flip], i) => place(NL, S.cow(30 + i, pose), x, nearY(x) - 0.06 * nu, nu, flip));
    // a few fence posts with sagging wire close by
    for (let k = 0; k < 4; k++) {
      const x = a0 + 11.5 + k * 3.1 * (nu / 4.1), y = nearY(x);
      place(NL, { rings: [new Float32Array([-0.05, 1.18, 0.0, 1.27, 0.055, 1.2, 0.06, -0.2, -0.06, -0.2])], x0: -0.06, x1: 0.06, top: 1.27 }, x, y, nu, false);
    }
  }
  return { layers, NL, nearY, midY, nu, mu, cfg, nearMax, top, prof, NB, NAZ, idx, midBase, nearBase, v };
}

// ------------------------------------------------------------------ camera
function resize() {
  W = innerWidth; H = innerHeight;
  for (const c of [cvSky, cvLay, cvFg]) { c.width = Math.round(W * DPR); c.height = Math.round(H * DPR); c.style.width = W + 'px'; c.style.height = H + 'px'; }
  const hfov = Math.max(19, Math.min(72, (W / H) * 44));
  basePpd = W / hfov;
  clampCam();
  dirtyLayers = true;
}
const ppd = () => basePpd * cam.zoom;
function defaultCam() {
  cam.zoom = 1;
  cam.az = V.cfg.hero + (W < H ? 0 : 1.5);
  // bottom of the screen just under the near meadow
  cam.yc = V.nearBase - 5.2 + H / 2 / basePpd;
  cam.yc = Math.min(cam.yc, 14);
}
function clampCam() {
  if (!V) return;
  cam.zoom = Math.max(1, Math.min(7, cam.zoom));
  const p = ppd();
  const bottom = V.nearBase - 9, topY = 60;
  const half = H / 2 / p;
  cam.yc = Math.max(bottom + half, Math.min(topY - half, cam.yc));
  cam.az = wrap360(cam.az);
}
const toScreen = (x, y) => [(near(x, cam.az) - cam.az) * ppd() + W / 2, H / 2 - (y - cam.yc) * ppd()];
const setWorld = (g, shift = 0) => { const p = ppd() * DPR; g.setTransform(p, 0, 0, -p, (W / 2 - (cam.az + shift) * ppd()) * DPR, (H / 2 + cam.yc * ppd()) * DPR); };

// ------------------------------------------------------------------ sun & palette
let P, sun = { x: 0, y: 0, el: 0 };
function updateLight() {
  const el = 7 - 17 * tod;
  const dawn = V.cfg.dawn;
  const az = V.cfg.az0 + (dawn ? 1 : -1) * el * 0.92;
  sun = { x: az, y: el * EX, el };
  P = palette(el, dawn);
}

// ------------------------------------------------------------------ layer rendering
const parallaxOf = (L) => (L.fg === 2 ? 1 : L.fg === 1 ? 0.45 : Math.min(0.3, 300 / L.d));
function hazeF(d) { return Math.min(0.78, 0.84 * (1 - Math.exp(-d / 15000))); }

function layerGrad(g, L, sx, kind) {
  // horizontal gradient: warmer and paler towards the sun
  const f = L.fg ? (L.fg === 2 ? 0 : 0.035) : hazeF(L.d) + (L.band === V.NB ? 0.02 : 0);
  const gr = g.createLinearGradient(sx - 100, 0, sx + 100, 0);
  const base = L.fg === 2 || L.d < 1500 ? mix(P.sil, P.silG, 0.55) : P.sil;
  const stops = [0, 0.3, 0.42, 0.5, 0.58, 0.7, 1];
  for (const s of stops) {
    const k = Math.abs(s - 0.5) * 2; // 0 at sun → 1 far
    const hz = mix(mix(mix(P.glow, P.hor, Math.min(1, k * 3.2)), mix(P.rose, P.up, 0.4), Math.max(0, k - 0.3)), P.rose, 0.22 * (1 - k));
    let c;
    if (kind === 'fill') c = mix(base, hz, f * (1 - 0.25 * k));
    else if (kind === 'vil') c = mix(base, hz, f * 0.5 * (1 - 0.25 * k));
    else { const a = Math.max(0, 1 - k * 2.2); gr.addColorStop(s, css(P.rim, a)); continue; }
    gr.addColorStop(s, css(c));
  }
  return gr;
}

function visibleChunks(L, shift) {
  const half = W / 2 / ppd() + 0.5, a = cam.az + shift;
  const out = [];
  for (let c = 0; c < NCH; c++) {
    if (!L.fills[c] && !L.vils[c]) continue;
    const e = L.ext[c];
    for (const off of [0]) if (e[1] + off >= a - half && e[0] + off <= a + half) out.push(c);
  }
  return out;
}

function drawLayer(g, L, sx, rimA, rimW) {
  const shift = -lean * parallaxOf(L);
  setWorld(g, shift);
  const vis = visibleChunks(L, shift);
  const p = ppd() * DPR;
  if (rimA > 0.01) {
    g.strokeStyle = layerGrad(g, L, sx, 'rim');
    g.lineJoin = 'round';
    g.globalAlpha = rimA * 0.35; g.lineWidth = (rimW * 3.2) / p;
    for (const c of vis) if (L.fills[c]) g.stroke(L.fills[c]);
    g.globalAlpha = rimA; g.lineWidth = rimW / p;
    for (const c of vis) if (L.fills[c]) g.stroke(L.fills[c]);
    g.globalAlpha = 1;
  }
  g.fillStyle = layerGrad(g, L, sx, 'fill');
  for (const c of vis) if (L.fills[c]) g.fill(L.fills[c]);
}

function drawVils(g, L, sx, rimA) {
  const shift = -lean * parallaxOf(L);
  setWorld(g, shift);
  const vis = visibleChunks(L, shift);
  const p = ppd() * DPR;
  let anyV = false;
  for (const c of vis) if (L.vils[c]) { anyV = true; break; }
  if (anyV) {
    if (rimA > 0.01) {
      g.strokeStyle = layerGrad(g, L, sx, 'rim'); g.globalAlpha = rimA * 0.8; g.lineWidth = 1.1 / p;
      for (const c of vis) if (L.vils[c]) g.stroke(L.vils[c]);
      g.globalAlpha = 1;
    }
    g.fillStyle = layerGrad(g, L, sx, 'vil');
    for (const c of vis) if (L.vils[c]) g.fill(L.vils[c]);
  }
}

function layerMedianTop(L, shift) {
  const half = W / 2 / ppd(); let acc = [];
  for (let i = 0; i <= 16; i++) { const x = cam.az + shift - half + (i / 16) * half * 2; const y = L.tops[V.idx(x)]; if (y > -300) acc.push(y); }
  if (!acc.length) return null;
  acc.sort((a, b) => a - b);
  return acc[Math.floor(acc.length * 0.35)];
}

function renderLayers() {
  const g = gLay;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, cvLay.width, cvLay.height);
  const sx = near(sun.x, cam.az);
  const p = ppd() * DPR;
  const glowK = 0.25 + 0.75 * P.golden;
  for (const L of V.layers) {
    const isFar = !L.fg && L.d > 4000;
    const rimA = (L.fg ? 0.95 : Math.max(0.12, 1 - hazeF(L.d) * 1.05)) * glowK;
    const rimW = L.fg ? 1.8 : L.d < 3000 ? 1.5 : 1.1;
    drawLayer(g, L, sx, rimA, rimW);
    if (!L.fg) {
      // valley mist at the foot of this layer: lightens everything already drawn
      const m = layerMedianTop(L, -lean * parallaxOf(L));
      if (m !== null) {
        setWorld(g, 0);
        g.globalCompositeOperation = 'source-atop';
        const depth = isFar ? 2.4 : 3.5;
        const gr = g.createLinearGradient(0, m - 0.2, 0, m - depth);
        const a = (L.d > 8000 ? 0.32 : L.d > 2000 ? 0.26 : 0.18) * (0.6 + 0.4 * P.golden) + 0.06;
        gr.addColorStop(0, css(P.mist, 0)); gr.addColorStop(1, css(P.mist, a));
        g.fillStyle = gr;
        g.fillRect(cam.az - 200, m - 200, 400, 200);
        g.globalCompositeOperation = 'source-over';
      }
    }
    drawVils(g, L, sx, rimA);
    // lit windows at dusk
    if (P.night > 0.05 && L.wins.length) {
      setWorld(g, -lean * parallaxOf(L));
      g.fillStyle = css([255, 196, 110], Math.min(1, P.night * 1.6));
      const s = Math.max(1.1, Math.min(3, 0.6 * cam.zoom + 0.6)) / p;
      for (let i = 0; i < L.wins.length; i += 2) {
        const x = near(L.wins[i], cam.az);
        if (Math.abs(x - cam.az) > W / 2 / ppd() + 1) continue;
        g.fillRect(x - s / 2, L.wins[i + 1] - s / 2, s, s * 1.3);
      }
    }
    if (L.band === 3) sunVeil(g, sx);
  }
  bloom(g, sx, 0.16);
}

// light bleeding over the silhouettes around the sun
function bloom(g, sx, k) {
  const a = k * (0.25 + 0.75 * P.golden) * Math.max(0, Math.min(1, (sun.el + 5) / 4));
  if (a < 0.01) return;
  setWorld(g, 0);
  g.globalCompositeOperation = 'source-atop';
  const r = 26;
  const gr = g.createRadialGradient(sx, sun.y, 0, sx, sun.y, r);
  gr.addColorStop(0, css(P.glow, a)); gr.addColorStop(0.3, css(P.glow, a * 0.4)); gr.addColorStop(1, css(P.glow, 0));
  g.fillStyle = gr; g.fillRect(sx - r, sun.y - r, r * 2, r * 2);
  g.globalCompositeOperation = 'source-over';
}

// light scattering over the distant layers: a soft bloom and shafts towards the viewer
function sunVeil(g, sx) {
  setWorld(g, 0);
  g.globalCompositeOperation = 'source-atop';
  const r = 46, a = 0.42 * P.golden + 0.06;
  const gr = g.createRadialGradient(sx, sun.y, 0, sx, sun.y, r);
  gr.addColorStop(0, css(P.glow, a)); gr.addColorStop(0.25, css(P.glow, a * 0.45)); gr.addColorStop(1, css(P.glow, 0));
  g.fillStyle = gr;
  g.fillRect(sx - r, sun.y - r, r * 2, r * 2);
  g.globalCompositeOperation = 'source-over';
}

// ------------------------------------------------------------------ near meadow (live)
function hash(i) { let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return (h >>> 0) / 4294967296; }

function renderFg(time) {
  const g = gFg;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, cvFg.width, cvFg.height);
  const L = V.NL;
  const sx = near(sun.x, cam.az);
  const glowK = 0.25 + 0.75 * P.golden;
  drawBirds(g, time);
  drawLayer(g, L, sx, 0.95 * glowK, 2);
  // grass & flowers in one path
  const shift = -lean;
  setWorld(g, shift);
  const p = ppd() * DPR;
  const half = W / 2 / ppd() + 1;
  const xa = cam.az + shift - half, xb = cam.az + shift + half;
  const nu = V.nu;
  const wind = reduceMotion ? 0 : time * 0.0012;
  g.beginPath();
  // blade spacing: ~1.6 device px, quantised to keep positions stable
  let step = 0.04;
  while (step * p < 1.4) step *= 2;
  const i0 = Math.floor(xa / step), i1 = Math.ceil(xb / step);
  for (let i = i0; i <= i1; i++) {
    const h1 = hash(i * 7 + 1), h2 = hash(i * 13 + 5), h3 = hash(i * 17 + 9);
    const x = i * step + (h1 - 0.5) * step;
    const y = V.nearY(x) - 0.1;
    const tall = h2 < 0.08 ? 1.9 : 1;
    const h = (0.12 + 0.42 * h2 * h2 + 0.1 * h3) * nu * tall;
    const sway = (Math.sin(wind * 1.7 + x * 0.9) * 0.6 + Math.sin(wind * 3.1 + x * 2.3) * 0.3) * 0.12 * h + (h3 - 0.5) * 0.35 * h;
    const w = Math.max(0.6 / p, 0.012 * nu);
    g.moveTo(x - w, y);
    g.quadraticCurveTo(x + sway * 0.3, y + h * 0.6, x + sway, y + h);
    g.quadraticCurveTo(x + sway * 0.3 + w * 0.4, y + h * 0.6, x + w, y);
  }
  // flowers & seed heads every ~0.5 m
  const fstep = 0.55 * nu / 4;
  const j0 = Math.floor(xa / fstep), j1 = Math.ceil(xb / fstep);
  for (let j = j0; j <= j1; j++) {
    const k = hash(j * 31 + 3);
    if (k > 0.42) continue;
    const x = j * fstep + (hash(j * 5 + 11) - 0.5) * fstep;
    const y = V.nearY(x) - 0.1;
    const kind = Math.floor(hash(j * 3 + 7) * 6);
    const h = (0.35 + 0.45 * hash(j * 19 + 2)) * nu;
    const sway = (Math.sin(wind * 1.3 + x * 0.7 + j) * 0.5 + Math.sin(wind * 2.6 + x * 1.9) * 0.2) * 0.1 * h;
    const tx = x + sway, ty = y + h;
    const sw = Math.max(0.5 / p, 0.006 * nu);
    // stem
    g.moveTo(x - sw, y); g.quadraticCurveTo(x + sway * 0.4, y + h * 0.5, tx - sw * 0.6, ty); g.lineTo(tx + sw * 0.6, ty); g.quadraticCurveTo(x + sway * 0.4 + sw, y + h * 0.5, x + sw, y);
    const u = 0.04 * nu;
    if (kind === 0) {
      // umbel (wild carrot / yarrow): rays and a flat dome of florets
      for (let q = 0; q < 9; q++) {
        const a = Math.PI * (0.12 + 0.76 * (q / 8)), ex = tx + Math.cos(a) * u * 1.6, ey = ty + Math.sin(a) * u * 0.8 + u * 0.2;
        g.moveTo(tx, ty); g.lineTo(ex - sw * 0.5, ey); g.lineTo(ex + sw * 0.5, ey); g.closePath();
        g.moveTo(ex + u * 0.22, ey); g.arc(ex, ey, u * 0.22, 0, 6.283);
      }
    } else if (kind === 1) {
      // dandelion clock: fine spokes with seeds, the light shines through it
      const rr = u * 1.5;
      g.moveTo(tx + u * 0.25, ty); g.arc(tx, ty, u * 0.25, 0, 6.283);
      for (let q = 0; q < 22; q++) {
        const a = (q / 22) * 6.283, ex = tx + Math.cos(a) * rr, ey = ty + Math.sin(a) * rr;
        g.moveTo(tx, ty); g.lineTo(ex, ey + sw * 0.4); g.lineTo(ex, ey - sw * 0.4); g.closePath();
        g.moveTo(ex + u * 0.09, ey); g.arc(ex, ey, u * 0.09, 0, 6.283);
      }
    } else if (kind === 2) {
      // oat / brome: drooping spikelets
      for (let q = 0; q < 7; q++) {
        const yy = ty - q * u * 0.75, side = q % 2 ? 1 : -1, ex = tx + side * u * 0.9, ey = yy - u * 0.9;
        g.moveTo(tx, yy); g.lineTo(ex, ey); g.lineTo(ex + side * u * 0.12, ey - u * 0.5); g.lineTo(ex - side * u * 0.15, ey + u * 0.05); g.closePath();
      }
    } else if (kind === 3) {
      // thistle: spiky head on a cup
      g.moveTo(tx - u * 0.45, ty); g.lineTo(tx - u * 0.6, ty + u * 0.8); g.lineTo(tx + u * 0.6, ty + u * 0.8); g.lineTo(tx + u * 0.45, ty); g.closePath();
      for (let q = 0; q < 11; q++) { const a = Math.PI * (0.1 + 0.8 * q / 10); g.moveTo(tx + Math.cos(a) * u * 0.45, ty + u * 0.8); g.lineTo(tx + Math.cos(a) * u * 1.1, ty + u * 0.8 + Math.sin(a) * u * 0.9); g.lineTo(tx + Math.cos(a + 0.08) * u * 0.45, ty + u * 0.8); }
      for (let q = 0; q < 6; q++) { const yy = ty - u * 0.2; g.moveTo(tx - u * 0.4, yy); g.lineTo(tx - u * 1.1, yy - u * 0.25); g.lineTo(tx - u * 0.4, yy - u * 0.3); }
    } else if (kind === 4) {
      // harebell: nodding bells on thin pedicels
      for (let q = 0; q < 2; q++) {
        const bx = tx + (q ? 1 : -0.6) * u * 1.4, by = ty - q * u * 1.6;
        g.moveTo(tx, by + u * 0.3); g.lineTo(bx, by + u * 0.2); g.lineTo(bx, by + u * 0.1); g.closePath();
        g.moveTo(bx - u * 0.18, by + u * 0.1); g.lineTo(bx + u * 0.18, by + u * 0.1); g.lineTo(bx + u * 0.45, by - u * 0.9); g.lineTo(bx + u * 0.25, by - u * 0.75); g.lineTo(bx, by - u * 0.95); g.lineTo(bx - u * 0.25, by - u * 0.75); g.lineTo(bx - u * 0.45, by - u * 0.9); g.closePath();
      }
    } else {
      // ox-eye daisy seen from the side
      g.moveTo(tx + u * 0.3, ty); g.ellipse(tx, ty + u * 0.1, u * 0.3, u * 0.22, 0, 0, 6.283);
      for (let q = 0; q < 12; q++) { const a = Math.PI * (q / 11) * 1.0 - 0.05; const cx = Math.cos(a), cy = Math.sin(a) * 0.35; g.moveTo(tx + cx * u * 0.25, ty + cy * u * 0.25); g.lineTo(tx + cx * u * 1.1, ty + cy * u * 1.1 - u * 0.04); g.lineTo(tx + cx * u * 1.1, ty + cy * u * 1.1 + u * 0.06); g.closePath(); }
    }
  }
  g.lineJoin = 'round';
  g.strokeStyle = layerGrad(g, L, sx, 'rim');
  g.globalAlpha = 0.95 * glowK * 0.35; g.lineWidth = 4.5 / p; g.stroke();
  g.globalAlpha = 0.95 * glowK; g.lineWidth = 1.5 / p; g.stroke();
  g.globalAlpha = 1;
  g.fillStyle = layerGrad(g, L, sx, 'fill');
  g.fill();
  bloom(g, sx, 0.1);
  drawFireflies(g, time);
}

// ------------------------------------------------------------------ birds & fireflies
const flocks = [];
let nextFlock = 2500;
function drawBirds(g, time) {
  if (reduceMotion) return;
  if (time > nextFlock) {
    const dir = Math.random() < 0.5 ? 1 : -1, n = 3 + Math.floor(Math.random() * 6);
    const half = W / 2 / ppd();
    flocks.push({ t0: time, dir, x: cam.az - dir * (half + 3), y: cam.yc + 2 + Math.random() * 10, n, sp: 1.2 + Math.random() * 0.8, seed: Math.random() * 100 });
    nextFlock = time + 14000 + Math.random() * 16000;
  }
  const p = ppd();
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.fillStyle = css(mix(P.sil, P.hor, 0.18));
  for (let f = flocks.length - 1; f >= 0; f--) {
    const F = flocks[f], dt = (time - F.t0) / 1000;
    const cx = F.x + F.dir * dt * F.sp;
    if (Math.abs(near(cx, cam.az) - cam.az) > W / 2 / p + 8 && dt > 3) { flocks.splice(f, 1); continue; }
    g.beginPath();
    for (let i = 0; i < F.n; i++) {
      const ox = -F.dir * (i * 0.55 + Math.sin(i * 7.1 + F.seed) * 0.3), oy = (i % 2 ? 1 : -1) * Math.ceil(i / 2) * 0.32 + Math.sin(dt * 0.8 + i) * 0.08;
      const [sx, sy] = toScreen(cx + ox, F.y + oy + Math.sin(dt * 0.5) * 0.4);
      const sc = 4.5 + cam.zoom * 1.2;
      const pts = S.bird(dt * 2.6 + i * 0.37 + F.seed);
      g.moveTo(sx + pts[0] * sc, sy - pts[1] * sc);
      for (let k = 2; k < pts.length; k += 2) g.lineTo(sx + pts[k] * sc * F.dir, sy - pts[k + 1] * sc);
      g.closePath();
    }
    g.fill();
  }
}

let flySprite = null;
const flies = [];
function drawFireflies(g, time) {
  const k = V.cfg.dawn ? 0 : Math.max(0, (P.night - 0.15) / 0.6);
  if (k <= 0.01) return;
  if (!flySprite) {
    flySprite = document.createElement('canvas'); flySprite.width = flySprite.height = 32;
    const c = flySprite.getContext('2d'), gr = c.createRadialGradient(16, 16, 0, 16, 16, 16);
    gr.addColorStop(0, 'rgba(255,255,210,1)'); gr.addColorStop(0.18, 'rgba(230,255,140,0.9)'); gr.addColorStop(0.45, 'rgba(190,240,90,0.25)'); gr.addColorStop(1, 'rgba(160,220,60,0)');
    c.fillStyle = gr; c.fillRect(0, 0, 32, 32);
    for (let i = 0; i < 70; i++) flies.push({ x: Math.random(), y: Math.random(), ph: Math.random() * 6.28, sp: 0.4 + Math.random() });
  }
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.globalCompositeOperation = 'lighter';
  const t = reduceMotion ? 0 : time / 1000;
  const [, yTop] = toScreen(cam.az, V.midBase + 1);
  const [, yBot] = toScreen(cam.az, V.nearBase - 3);
  for (const f of flies) {
    const blink = Math.max(0, Math.sin(t * f.sp * 1.3 + f.ph * 3)) ** 3;
    if (blink < 0.02) continue;
    const x = ((f.x * W + Math.sin(t * 0.3 * f.sp + f.ph) * 30 - lean * 4) % W + W) % W;
    const y = yTop + (yBot - yTop) * f.y + Math.sin(t * 0.5 * f.sp + f.ph * 2) * 14;
    const s = (6 + 10 * f.y) * (0.6 + 0.4 * cam.zoom ** 0.3);
    g.globalAlpha = blink * k;
    g.drawImage(flySprite, x - s / 2, y - s / 2, s, s);
  }
  g.globalAlpha = 1;
  g.globalCompositeOperation = 'source-over';
}

// ------------------------------------------------------------------ labels
const labels = [];
function buildLabels() {
  labelsEl.textContent = '';
  labels.length = 0;
  for (const p of V.v.places) {
    if (p.d > 40000) continue;
    const el = document.createElement('button');
    el.className = 'lab' + (p.vis ? '' : ' hid') + (p.pr >= 3 ? ' big' : '');
    el.type = 'button';
    el.innerHTML = `<span class="nm"></span><i></i>`;
    el.firstChild.textContent = p.name;
    el.addEventListener('click', (e) => { e.stopPropagation(); showCard(p); });
    labelsEl.appendChild(el);
    const a = V.idx(p.az);
    const anchorY = p.vis ? (p.topY ?? p.el * EX + 0.3) : Math.max(V.top[a], p.el * EX);
    labels.push({ p, el, anchorY, w: 0, shown: false });
  }
}
function layoutLabels() {
  const placed = [];
  const z = cam.zoom;
  const order = labels.slice().sort((a, b) => b.p.pr - a.p.pr || a.p.d - b.p.d);
  for (const L of order) {
    const p = L.p;
    const minPr = z > 3.2 ? 1 : z > 1.8 ? 1.5 : 2;
    let ok = p.pr >= minPr && (p.vis || (z > 1.8 && p.pr >= 2));
    let sx = 0, sy = 0;
    if (ok) {
      const par = p.band <= 1 ? 0.3 : Math.min(0.3, 300 / p.d);
      [sx, sy] = toScreen(p.az - lean * par, L.anchorY);
      ok = sx > 4 && sx < W - 4 && sy > 30 && sy < H;
    }
    if (!ok) { if (L.shown) { L.el.style.display = 'none'; L.shown = false; } continue; }
    if (!L.w) { L.el.style.display = 'block'; L.w = L.el.firstChild.offsetWidth + 6 || 70; if (!L.shown) L.el.style.display = 'none'; }
    const w = L.w, h = 17;
    let lead = 16, fit = false;
    const bx = Math.max(6, Math.min(W - w - 6, sx - w / 2));
    for (let tries = 0; tries < 6; tries++, lead += 18) {
      const by = sy - lead - h;
      if (by < 54) break;
      if (!placed.some((q) => bx < q[0] + q[2] && bx + w > q[0] && by < q[1] + q[3] && by + h > q[1])) { placed.push([bx, by, w, h]); fit = true; break; }
    }
    if (!fit) { if (L.shown) { L.el.style.display = 'none'; L.shown = false; } continue; }
    if (!L.shown) { L.el.style.display = 'block'; L.shown = true; }
    L.el.style.transform = `translate(${bx.toFixed(1)}px,${(sy - lead - h).toFixed(1)}px)`;
    L.el.style.setProperty('--lead', lead + 'px');
    L.el.style.setProperty('--lx', (sx - bx).toFixed(1) + 'px');
  }
}
const dirName = (az) => ['nord', 'nord-est', 'est', 'sud-est', 'sud', 'sud-oest', 'oest', 'nord-oest'][Math.round(wrap360(az) / 45) % 8];
function showCard(p) {
  const alt = p.alt ? `${p.alt.toLocaleString('ca')} m` : '';
  const km = (p.d / 1000).toLocaleString('ca', { maximumFractionDigits: 1 });
  const first = (p.desc || '').split(/(?<=\.)\s/)[0] || '';
  card.querySelector('.cn').textContent = p.name;
  card.querySelector('.ca').textContent = [alt, `a ${km} km cap al ${dirName(p.az)}`, p.vis ? '' : 'amagat darrere la carena'].filter(Boolean).join(' · ');
  card.querySelector('.cd').textContent = first;
  card.classList.add('on');
}

// ------------------------------------------------------------------ frame loop
let last = 0, needFg = true, rafId = 0, lastSkyT = -1;
function frame(now) {
  rafId = 0;
  // inertia + parallax spring
  if (Math.abs(velAz) > 0.0005 && !drag) { cam.az = wrap360(cam.az + velAz); velAz *= 0.92; dirtyLayers = true; }
  const targetLean = drag ? Math.max(-1.6, Math.min(1.6, -velAz * 9)) : 0;
  const nl = lean + (targetLean - lean) * 0.12;
  if (Math.abs(nl - lean) > 0.0008) { lean = nl; dirtyLayers = true; } else if (!drag && lean !== 0 && Math.abs(lean) < 0.003) { lean = 0; dirtyLayers = true; }
  updateLight();
  if (dirtyLayers) { renderLayers(); layoutLabels(); dirtyLayers = false; drawSky(gSky, skyState(now)); lastSkyT = now; }
  else if (!reduceMotion && now - lastSkyT > 90) { drawSky(gSky, skyState(now)); lastSkyT = now; }
  renderFg(now);
  updateUi();
  if (!document.documentElement.dataset.ready) document.documentElement.dataset.ready = 'true';
  if (!reduceMotion || dirtyLayers || drag || Math.abs(velAz) > 0.0005 || lean !== 0) schedule();
}
function schedule() { if (!rafId && !document.hidden) rafId = requestAnimationFrame(frame); }
const skyState = (now) => ({ W, H, DPR, cam, ppd: ppd(), sun, P, V, EX, time: reduceMotion ? 0 : now, near, lean });

// ------------------------------------------------------------------ interaction
let drag = null, velAz = 0;
const pts = new Map();
cvFg.addEventListener('pointerdown', (e) => {
  $('#hint').classList.remove('on');
  cvFg.setPointerCapture(e.pointerId);
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  velAz = 0;
  if (pts.size === 1) drag = { mode: null, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, t: performance.now(), moved: 0 };
  else if (pts.size === 2) {
    const [a, b] = [...pts.values()];
    drag = { mode: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.zoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, moved: 99 };
  }
  schedule();
});
cvFg.addEventListener('pointermove', (e) => {
  if (!pts.has(e.pointerId) || !drag) return;
  pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (drag.mode === 'pinch' && pts.size >= 2) {
    const [a, b] = [...pts.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    zoomAt(drag.mx, drag.my, (drag.z * d) / drag.d / cam.zoom);
    // two-finger pan
    cam.az -= (mx - drag.mx) / ppd(); cam.yc += (my - drag.my) / ppd();
    drag.mx = mx; drag.my = my; drag.z = cam.zoom; drag.d = d;
    clampCam(); dirtyLayers = true; schedule();
    return;
  }
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.moved += Math.abs(dx) + Math.abs(dy);
  if (!drag.mode && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) > 9) drag.mode = Math.abs(e.clientX - drag.x0) >= Math.abs(e.clientY - drag.y0) * 0.9 ? 'pan' : 'time';
  if (drag.mode === 'pan') {
    const now = performance.now(), dAz = -dx / ppd();
    cam.az = wrap360(cam.az + dAz);
    if (cam.zoom > 1.05) cam.yc += dy / ppd();
    velAz = velAz * 0.5 + (dAz / Math.max(8, now - drag.t)) * 16 * 0.5;
    drag.t = now; clampCam(); dirtyLayers = true;
  } else if (drag.mode === 'time') {
    setTod(tod + dy / (H * 0.9));
  }
  drag.x = e.clientX; drag.y = e.clientY;
  schedule();
});
const endPtr = (e) => {
  if (!pts.has(e.pointerId)) return;
  pts.delete(e.pointerId);
  if (drag && drag.mode !== 'pinch' && drag.moved < 8) {
    card.classList.remove('on');
  }
  if (pts.size === 0) { drag = null; }
  else if (pts.size === 1) { const [a] = [...pts.values()]; drag = { mode: 'pan', x: a.x, y: a.y, x0: a.x, y0: a.y, t: performance.now(), moved: 99 }; }
  schedule();
};
cvFg.addEventListener('pointerup', endPtr);
cvFg.addEventListener('pointercancel', endPtr);
function zoomAt(mx, my, f) {
  const before = { x: cam.az + (mx - W / 2) / ppd(), y: cam.yc - (my - H / 2) / ppd() };
  cam.zoom = Math.max(1, Math.min(7, cam.zoom * f));
  cam.az = before.x - (mx - W / 2) / ppd();
  cam.yc = before.y + (my - H / 2) / ppd();
  clampCam(); dirtyLayers = true;
}
cvFg.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)));
  else { cam.az = wrap360(cam.az + e.deltaX / ppd()); dirtyLayers = true; }
  schedule();
}, { passive: false });
addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') { cam.az -= 2 / cam.zoom; dirtyLayers = true; }
  else if (e.key === 'ArrowRight') { cam.az += 2 / cam.zoom; dirtyLayers = true; }
  else if (e.key === 'ArrowUp') setTod(tod - 0.04);
  else if (e.key === 'ArrowDown') setTod(tod + 0.04);
  else if (e.key === '+' || e.key === '=') zoomAt(W / 2, H / 2, 1.25);
  else if (e.key === '-') zoomAt(W / 2, H / 2, 0.8);
  else return;
  clampCam(); schedule();
});

// time slider
const track = $('#tod'), knob = $('#tod .knob');
function setTod(t) { tod = Math.max(0, Math.min(1, t)); dirtyLayers = true; schedule(); }
let todDrag = false;
const todFromEvent = (e) => { const r = track.getBoundingClientRect(); setTod((e.clientY - r.top - 10) / (r.height - 20)); };
track.addEventListener('pointerdown', (e) => { todDrag = true; track.setPointerCapture(e.pointerId); todFromEvent(e); e.stopPropagation(); });
track.addEventListener('pointermove', (e) => { if (todDrag) todFromEvent(e); });
track.addEventListener('pointerup', () => { todDrag = false; });
track.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp') setTod(tod - 0.05); if (e.key === 'ArrowDown') setTod(tod + 0.05); e.stopPropagation(); });

let lastUi = '';
function updateUi() {
  const key = tod.toFixed(3) + cam.az.toFixed(1);
  if (key === lastUi) return; lastUi = key;
  knob.style.top = `calc(${(tod * 100).toFixed(2)}% - ${(tod * 20).toFixed(1)}px)`;
  knob.classList.toggle('moon', tod > 0.62);
  track.setAttribute('aria-valuenow', Math.round(tod * 100));
  const card8 = ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'][Math.round(wrap360(cam.az) / 45) % 8];
  $('#heading').textContent = `${card8} · ${Math.round(wrap360(cam.az))}°`;
  const el = 7 - 17 * tod;
  $('#hour').textContent = V.cfg.dawn
    ? (el > 2.5 ? 'primer sol' : el > -1 ? 'surt el sol' : el > -5 ? 'alba' : 'hora blava')
    : (el > 2.5 ? 'hora daurada' : el > -1 ? 'posta de sol' : el > -5 ? 'capvespre' : 'hora blava');
}

// viewpoint switch
async function switchView(id, first = false) {
  for (const b of document.querySelectorAll('#views button')) b.setAttribute('aria-pressed', b.dataset.id === id);
  const D = await loadView(id);
  view = D;
  V = buildView(D);
  $('#vtitle').textContent = D.v.title;
  flocks.length = 0;
  tod = V.cfg.t0;
  defaultCam();
  if (first) { const q = new URLSearchParams(location.search); if (q.has('t')) tod = +q.get('t'); if (q.has('az')) cam.az = +q.get('az'); if (q.has('z')) { cam.zoom = +q.get('z'); } }
  buildSkyForView();
  buildLabels();
  card.classList.remove('on');
  clampCam();
  dirtyLayers = true; schedule();
}
function buildSkyForView() { updateLight(); buildSky(V, EX); }
document.querySelectorAll('#views button').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); switchView(b.dataset.id); }));
card.addEventListener('click', () => card.classList.remove('on'));

document.addEventListener('visibilitychange', () => { if (!document.hidden) { dirtyLayers = true; schedule(); } });
addEventListener('resize', () => { resize(); defaultCamKeepAz(); schedule(); });
function defaultCamKeepAz() { if (!V) return; const az = cam.az, z = cam.zoom; defaultCam(); cam.az = az; cam.zoom = z; clampCam(); }

// ------------------------------------------------------------------ boot
(async () => {
  meta = await (await fetch('./data/views.json')).json();
  resize();
  const q = new URLSearchParams(location.search);
  await switchView(q.get('v') || 'fontromeu', true);
  const hint = $('#hint');
  let seen = false; try { seen = !!sessionStorage.getItem('silHint'); sessionStorage.setItem('silHint', '1'); } catch {}
  if (!seen) { hint.classList.add('on'); setTimeout(() => hint.classList.remove('on'), 4200); }
  window.__sil = { redraw: () => { dirtyLayers = true; schedule(); }, cam, setTod, switchView, get V() { return V; } };
})();
