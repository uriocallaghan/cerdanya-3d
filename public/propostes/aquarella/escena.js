// Aquarel·la — the scene: what gets painted, where, in which order.
import { decodeTerrain, buildView, project, visible, unproject, bilinear } from './projeccio.js';
import { analyse, packLayers } from './terreny.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const dens = (rgb, k = 1) => rgb.map((c) => -Math.log(c) * k);
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

async function pixels(url) {
  const img = new Image(); img.decoding = 'async'; img.src = url; await img.decode();
  const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
  return x.getImageData(0, 0, c.width, c.height);
}

/** Everything that does not depend on the sheet: the valley itself. */
export async function loadValley(base) {
  const [t, o, meta] = await Promise.all([pixels(base + 'terreny.webp'), pixels(base + 'orto.webp'), fetch(base + 'vall.json').then((r) => r.json())]);
  const terrain = decodeTerrain(t.data, t.width, t.height);
  const layers = analyse(terrain, o.data, meta.mpp);
  return { terrain, layers, map: { w: t.width, h: t.height, ...packLayers(layers) }, meta };
}

/** The sheet of paper for this screen. Units: sheet width = 1. */
export function layout(vw, vh) {
  const a = vw / vh;
  if (a < 0.95) {
    // a tall page: we look down the valley towards the west, the plain running up the sheet
    const aspect = clamp(a * 1.07, 0.48, 0.66), Hs = 1 / aspect, margin = 0.05, foot = 0.19;
    return { aspect, Hs, margin, foot, az: 246, k: clamp(0.2 + 0.52 * Hs, 0.62, 0.86), e: 0.030, sub: 'la vall, mirant a ponent',
      box: { x0: margin + 0.012, x1: 1 - margin - 0.012, y0: margin + 0.25 * Hs, y1: Hs - margin - foot } };
  }
  // a wide page: we look south across the valley, to the wall of the Cadí and the Puigmal
  const aspect = clamp(a * 0.86, 1.1, 1.5), Hs = 1 / aspect, margin = 0.034, foot = 0.075;
  return { aspect, Hs, margin, foot, az: 157, k: 0.62, e: 0.034, sub: 'la vall, mirant a migdia',
    box: { x0: margin + 0.03, x1: 1 - margin - 0.03, y0: margin + 0.27 * Hs, y1: Hs - margin - foot } };
}

const SERIF = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';

export function buildScene(valley, L, simW) {
  const { terrain, layers, meta } = valley;
  const GW = Math.min(simW, L.Hs > 1 ? 1100 : 1700), GH = Math.round(GW * L.Hs);
  const view = buildView(terrain, { az: L.az, k: L.k, e: L.e / 1, width: GW, height: GH, box: { x0: L.box.x0 * GW, x1: L.box.x1 * GW, y0: L.box.y0 * GW, y1: L.box.y1 * GW } });
  const n = GW * GH, depth = new Float32Array(n), cov = new Float32Array(n);
  // fill holes down/up each column so interpolation near the rim stays sane
  for (let x = 0; x < GW; x++) {
    let last = NaN;
    for (let y = 0; y < GH; y++) { const d = view.depth[y * GW + x]; if (!Number.isNaN(d)) { last = d; cov[y * GW + x] = 1; } depth[y * GW + x] = Number.isNaN(last) ? 0 : last; }
    last = NaN;
    for (let y = GH - 1; y >= 0; y--) { if (cov[y * GW + x]) last = depth[y * GW + x]; else if (!Number.isNaN(last) && depth[y * GW + x] === 0) depth[y * GW + x] = last; }
  }
  // the horizon: where the far rim of the valley meets the sky, on average
  let hs = 0, hn = 0, top = GH;
  for (let x = 0; x < GW; x++) if (view.skyline[x] < GH) { hs += view.skyline[x]; hn++; top = Math.min(top, view.skyline[x]); }
  const horizon = (0.45 * (hs / hn) + 0.55 * top) / GW + 0.02;
  const U = (gx, gy) => [gx / GW, gy / GW];           // G px → sheet units
  const rand = rng(20261112);

  // ---- auxiliary fields: clouds (R), their undersides (G), water (B) ----
  const aux = document.createElement('canvas'); aux.width = GW; aux.height = GH;
  const ax = aux.getContext('2d', { willReadFrequently: true });
  ax.fillStyle = '#000'; ax.fillRect(0, 0, GW, GH);
  const skyTop = L.margin, skyH = horizon - skyTop;
  const clouds = [
    { x: 0.70, base: horizon - 0.02, w: 0.46, h: skyH * 0.62 },
    { x: 0.22, base: horizon - 0.10, w: 0.30, h: skyH * 0.34 },
    { x: 0.43, base: horizon - 0.30 * skyH - 0.08, w: 0.16, h: skyH * 0.13 },
    { x: 0.90, base: skyTop + skyH * 0.24, w: 0.17, h: skyH * 0.12 },
  ];
  ax.globalCompositeOperation = 'lighter';
  for (const c of clouds) {
    const puffs = [], nb = Math.max(4, Math.round(c.w / 0.05));
    for (let i = 0; i < nb; i++) { const u = (i + 0.5) / nb, env = Math.pow(Math.sin(Math.PI * clamp(u * 0.9 + 0.05, 0, 1)), 0.8); puffs.push({ x: c.x + (u - 0.5) * c.w * 0.84, y: c.base - 0.026 - rand() * 0.012, r: (0.03 + 0.02 * rand()) * (0.75 + 0.45 * env) * (c.w / 0.3) ** 0.5 }); }
    // the tower: heaps climbing towards one side of the middle
    const lean = (rand() - 0.5) * 0.3, levels = Math.max(2, Math.round(c.h / 0.045));
    for (let j = 1; j <= levels; j++) {
      const v = j / levels, width = c.w * (0.72 - 0.5 * v), cnt = Math.max(1, Math.round(width / 0.06));
      for (let i = 0; i < cnt; i++) puffs.push({ x: c.x + lean * c.w * v + (cnt === 1 ? 0 : (i / (cnt - 1) - 0.5) * width) + (rand() - 0.5) * 0.02, y: c.base - 0.02 - v * c.h * 0.86 + (rand() - 0.5) * 0.015, r: (0.034 + 0.03 * rand()) * (1.12 - 0.5 * v) * (c.w / 0.3) ** 0.5 });
    }
    ax.save(); ax.beginPath(); ax.rect(0, 0, GW, (c.base + 0.004) * GW); ax.clip();
    ax.fillStyle = 'rgb(255,0,0)';
    for (const p of puffs) { ax.beginPath(); ax.arc(p.x * GW, p.y * GW, p.r * GW, 0, 6.2832); ax.fill(); }
    // underside: strongest along the flat base, fading upwards, and in the creases between heaps
    const own = new Path2D();                          // only under this cloud's own heaps, not its neighbours'
    for (const p of puffs) { own.moveTo((p.x + p.r) * GW, p.y * GW); own.arc(p.x * GW, p.y * GW, p.r * GW, 0, 6.2832); }
    ax.clip(own);
    const g = ax.createLinearGradient(0, (c.base - c.h * 0.55) * GW, 0, c.base * GW);
    g.addColorStop(0, 'rgb(0,0,0)'); g.addColorStop(1, 'rgb(0,230,0)');
    ax.fillStyle = g; ax.fillRect((c.x - c.w) * GW, (c.base - c.h) * GW, 2 * c.w * GW, c.h * GW + 4);
    ax.restore();
  }
  // water
  ax.globalCompositeOperation = 'lighter'; ax.strokeStyle = 'rgb(0,0,255)'; ax.fillStyle = 'rgb(0,0,255)'; ax.lineCap = 'round'; ax.lineJoin = 'round';
  const proj = (mx, my) => project(view, terrain, mx, my);
  for (const r of meta.rivers) {
    let pen = false; ax.beginPath();
    for (let i = 0; i < r.length; i += 3) {
      const p = proj(r[i], r[i + 1]);
      if (r[i + 2] < 120 || !visible(view, p)) { pen = false; continue; }
      if (!pen) { ax.stroke(); ax.beginPath(); ax.lineWidth = clamp(r[i + 2] / 230, 1.15, 2.2) * Math.max(1, GW / 800); ax.moveTo(p.x, p.y); pen = true; } else ax.lineTo(p.x, p.y);
    }
    ax.stroke();
  }
  for (const l of meta.lakes) {
    if (l.n < 15) continue;
    const p = proj(l.x, l.y); if (!visible(view, p)) continue;
    // principal axes of the lake in map space, squashed by the view
    const th = 0.5 * Math.atan2(2 * l.sxy, l.sxx - l.syy), tr = (l.sxx + l.syy) / 2, df = Math.hypot((l.sxx - l.syy) / 2, l.sxy);
    const ra = Math.sqrt(tr + df) * 1.9 * view.s, rb = Math.sqrt(Math.max(0.3, tr - df)) * 1.9 * view.s;
    const ex = Math.cos(th), ey = Math.sin(th);
    const sa = Math.atan2((ex * view.Fx + ey * view.Fy) * view.k, ex * view.Rx + ey * view.Ry);
    ax.fillStyle = 'rgb(0,0,150)'; ax.beginPath(); ax.ellipse(p.x, p.y, ra, Math.max(1.2, rb * (0.55 + 0.45 * view.k)), sa, 0, 6.2832); ax.fill();
  }
  // soften the cloud fields so their thresholds give round, hand-drawn shapes
  { const im = ax.getImageData(0, 0, GW, Math.ceil((horizon + 0.05) * GW)), d = im.data, w = im.width, h = im.height, r = Math.max(2, Math.round(GW / 300));
    for (const ch of [0, 1]) for (let pass = 0; pass < (ch ? 4 : 2); pass++) {
      const tmp = new Float32Array(w * h);
      for (let y = 0; y < h; y++) { let s = 0; for (let k2 = -r; k2 <= r; k2++) s += d[(y * w + clamp(k2, 0, w - 1)) * 4 + ch]; for (let x = 0; x < w; x++) { tmp[y * w + x] = s / (2 * r + 1); s += d[(y * w + Math.min(w - 1, x + r + 1)) * 4 + ch] - d[(y * w + Math.max(0, x - r)) * 4 + ch]; } }
      for (let x = 0; x < w; x++) { let s = 0; for (let k2 = -r; k2 <= r; k2++) s += tmp[clamp(k2, 0, h - 1) * w + x]; for (let y = 0; y < h; y++) { d[(y * w + x) * 4 + ch] = s / (2 * r + 1); s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; } }
    }
    ax.putImageData(im, 0, 0); }

  // ---- places ----
  const places = meta.places.map((p) => { const q = proj(p.x, p.y); return { name: p.n, pr: p.p, alt: p.a, kind: p.k, x: q.x / GW, y: q.y / GW, seen: visible(view, q), mx: p.x, my: p.y }; });

  // ---- pencil ----
  const PW = Math.min(2048, Math.round(simW * 1.6)), PH = Math.round(PW * L.Hs);
  const pc = document.createElement('canvas'); pc.width = PW; pc.height = PH;
  const px = pc.getContext('2d'); px.lineCap = 'round'; px.lineJoin = 'round';
  const col = (clock, t) => `rgb(${clock ? 255 : 0},${Math.round(clamp(t, 0, 1) * 255)},0)`;
  const line = (pts, { clock = 0, t0 = 0, t1 = 1, alpha = 0.6, width = 1, wobble = 0.0007 } = {}) => {
    // pts: sheet units. Drawn in short runs so the reveal time can travel along the stroke.
    const runs = Math.max(1, Math.ceil(pts.length / 5));
    for (let pass = 0; pass < 2; pass++) {
      const ox = (rand() - 0.5) * wobble, oy = (rand() - 0.5) * wobble;
      px.globalAlpha = Math.min(1, alpha * (pass ? 0.55 : 0.9)); px.lineWidth = width * (PW / 1150) * (pass ? 1.5 : 1);
      for (let r = 0; r < runs; r++) {
        const a = Math.floor((r * (pts.length - 1)) / runs), b = Math.floor(((r + 1) * (pts.length - 1)) / runs);
        if (b <= a) continue;
        px.strokeStyle = col(clock, t0 + ((t1 - t0) * (r + 0.5)) / runs);
        px.beginPath(); px.moveTo((pts[a][0] + ox) * PW, (pts[a][1] + oy) * PW);
        for (let i = a + 1; i <= b; i++) { const m = i < b ? [(pts[i][0] + pts[i + 1][0]) / 2, (pts[i][1] + pts[i + 1][1]) / 2] : pts[i]; px.quadraticCurveTo((pts[i][0] + ox) * PW, (pts[i][1] + oy) * PW, (m[0] + ox) * PW, (m[1] + oy) * PW); }
        px.stroke();
      }
    }
  };
  // ridgelines: chains of occlusion edges
  { const chains = []; let active = [];
    for (let x = 0; x < GW; x++) {
      const next = [];
      for (let y = 0; y < GH; y++) { const s = view.ridge[y * GW + x]; if (s <= 0) continue;
        let best = null; for (const c of active) { const dy = Math.abs(c.y - y); if (dy <= 2.5 && (!best || dy < Math.abs(best.y - y)) && !c.used) best = c; }
        if (best) { best.used = true; best.pts.push([x, y]); best.str += s; best.y = y; next.push(best); } else { const c = { pts: [[x, y]], str: s, y, used: true }; chains.push(c); next.push(c); } }
      for (const c of next) c.used = false; active = next;
    }
    for (const c of chains) {
      if (c.pts.length < 7) continue;
      const str = c.str / c.pts.length, pts = []; for (let i = 0; i < c.pts.length; i += 3) pts.push(U(c.pts[i][0] + 0.5, c.pts[i][1] + 0.5)); pts.push(U(...c.pts[c.pts.length - 1]));
      if (pts.length < 3) continue;
      const ym = pts[(pts.length / 2) | 0][1], t = clamp((ym - L.box.y0 + 0.1) / (L.box.y1 - L.box.y0 + 0.1), 0, 1) * 0.8 + rand() * 0.08;
      line(pts, { t0: t, t1: t + 0.1, alpha: 0.42 + 0.45 * Math.min(1, str * 1.6), width: 1.0 + 0.6 * Math.min(1, str * 2) });
    }
    // the skyline
    let run = [];
    const flush = () => { if (run.length > 4) line(run.filter((_, i) => i % 3 === 0 || i === run.length - 1), { t0: 0.02, t1: 0.3, alpha: 0.5, width: 1.1 }); run = []; };
    for (let x = 0; x < GW; x++) { const y = view.skyline[x]; if (y >= GH) { flush(); continue; } if (run.length && Math.abs(run[run.length - 1][1] * GW - y) > 5) flush(); run.push(U(x + 0.5, y)); }
    flush();
    // the near edge of the valley, looser
    const flush2 = () => { if (run.length > 6) line(run.filter((_, i) => i % 5 === 0 || i === run.length - 1), { t0: 0.7, t1: 0.98, alpha: 0.32, width: 0.9, wobble: 0.002 }); run = []; };
    for (let x = 0; x < GW; x++) { const y = view.rim[x]; if (y < 0) { flush2(); continue; } if (run.length && Math.abs(run[run.length - 1][1] * GW - y) > 7) flush2(); run.push(U(x + 0.5, y + 1)); }
    flush2();
    // the course of the river
    for (const r of meta.rivers) { let seg = [];
      const end = () => { if (seg.length > 3) line(seg, { t0: 0.45, t1: 0.75, alpha: 0.4, width: 0.9, wobble: 0.001 }); seg = []; };
      for (let i = 0; i < r.length; i += 6) { if (r[i + 2] < 150) { end(); continue; } const p = proj(r[i], r[i + 1]); if (!visible(view, p)) { end(); continue; } seg.push(U(p.x, p.y)); }
      end(); }
  }
  // villages: a few tiny houses in pencil, and the dabs of their roofs
  const roofs = [], roofCols = [dens([0.88, 0.34, 0.20], 1.0), dens([0.86, 0.42, 0.26], 0.95), dens([0.92, 0.48, 0.28], 0.9), dens([0.78, 0.32, 0.26], 0.95)];
  const hu = (0.5 * view.s) / GW;         // houses and roofs are sized on the ground, not on the sheet
  const house = (x, y, w, h, t) => {
    px.globalAlpha = 0.8; px.lineWidth = 0.75 * (PW / 1500); px.strokeStyle = col(1, t); px.beginPath();
    const X = (v) => (x + v) * PW, Y = (v) => (y + v) * PW;
    px.moveTo(X(-w), Y(-h * 0.1)); px.lineTo(X(-w), Y(h)); px.lineTo(X(w), Y(h)); px.lineTo(X(w), Y(-h * 0.1));
    px.moveTo(X(-w * 1.3), Y(-h * 0.05)); px.lineTo(X(0), Y(-h * 1.15)); px.lineTo(X(w * 1.3), Y(-h * 0.05)); px.stroke();
  };
  for (const p of meta.places) {
    const cnt = p.p >= 4 ? 16 : p.p === 3 ? 8 : p.p === 2 ? 5 : 2, rad = p.p >= 4 ? 5.5 : p.p === 3 ? 3.6 : p.p === 2 ? 2.6 : 1.5;
    const tV = 0.05 + 0.5 * rand();
    for (let i = 0; i < cnt; i++) {
      const a = rand() * 6.2832, rr = Math.sqrt(rand()) * rad, q = proj(p.x + Math.cos(a) * rr, p.y + Math.sin(a) * rr);
      if (!visible(view, q)) continue;
      const x = q.x / GW, y = q.y / GW, s = (2.3 + 1.2 * rand()) * (p.p >= 3 ? 1.15 : 1);
      const c = roofCols[(rand() * roofCols.length) | 0];
      roofs.push(x, y - s * hu * 0.5, s * hu * 1.05, s * hu * 0.62, (rand() - 0.5) * 0.5, rand(), c[0], c[1], c[2], 0.35, 0.05 + 0.9 * rand());
      // walls: three sides of a little box under the roof
      const w = s * hu, h = s * hu * 0.9;
      house(x, y, w, h, tV);
    }
  }
  // title, written along the foot of the sheet
  { const fy = L.Hs - L.margin - L.foot;
    const write = (text, x, y, size, t0, t1, alpha, style = 'italic') => {
      px.font = `${style} ${Math.round(size * PW)}px ${SERIF}`; px.textBaseline = 'alphabetic';
      let cx = x * PW; const chars = [...text];
      chars.forEach((ch, i) => { px.globalAlpha = alpha; px.fillStyle = col(1, t0 + ((t1 - t0) * i) / chars.length); px.fillText(ch, cx, y * PW); cx += px.measureText(ch).width; });
      return cx / PW;
    };
    const ty = fy + L.foot * 0.56;
    const end = write('La Cerdanya', L.margin + 0.035, ty, Math.min(0.105, L.foot * 0.55), 0.55, 0.85, 0.86);
    write(L.sub, L.margin + 0.04, ty + L.foot * 0.2, Math.min(0.026, L.foot * 0.2), 0.8, 1.0, 0.7);
    line([[L.margin + 0.03, ty + L.foot * 0.065], [(L.margin + 0.03 + end) / 2, ty + L.foot * 0.075], [end + 0.01, ty + L.foot * 0.06]], { clock: 1, t0: 0.85, t1: 0.92, alpha: 0.5, width: 1 });
    // north arrow
    const nx = view.Rx * 0 + -1 * view.Ry, nd = -view.Fy;            // north = map (0,−1): across, towards viewer
    const vx = nx, vy = nd * view.k, vl = Math.hypot(vx, vy), ux = vx / vl, uy = vy / vl;
    const len = Math.min(0.05, L.foot * 0.4), c0 = L.Hs > 1 ? [1 - L.margin - 0.105, fy + L.foot * 0.36] : [1 - L.margin - 0.46 * Math.min(1, L.foot / 0.19 * 1.6) - 0.05, fy + L.foot * 0.62];
    const tip = [c0[0] + ux * len, c0[1] + uy * len], tail = [c0[0] - ux * len * 0.6, c0[1] - uy * len * 0.6];
    line([tail, c0, tip], { clock: 1, t0: 0.9, t1: 0.95, alpha: 0.75, width: 1.1 });
    line([[tip[0] - ux * 0.016 - uy * 0.008, tip[1] - uy * 0.016 + ux * 0.008], tip, [tip[0] - ux * 0.016 + uy * 0.008, tip[1] - uy * 0.016 - ux * 0.008]], { clock: 1, t0: 0.95, t1: 0.97, alpha: 0.75, width: 1.1 });
    write('N', tip[0] + ux * 0.012 - 0.008, tip[1] + uy * 0.012 + 0.012, Math.min(0.03, L.foot * 0.3), 0.97, 1.0, 0.8);
  }

  // ---- forest dabs ----
  const trees = [], step = Math.max(2.5, 2.9 * view.s);
  const LW = layers.w, LH = layers.h;
  const darkA = dens([0.16, 0.40, 0.34], 0.5), darkB = dens([0.18, 0.36, 0.42], 0.5), midA = dens([0.28, 0.52, 0.32], 0.45), sunA = dens([0.50, 0.66, 0.28], 0.4);
  for (let gy = 0; gy < GH; gy += step) for (let gx = 0; gx < GW; gx += step) {
    const X = Math.round(gx + rand() * step), Y = Math.round(gy + rand() * step);
    if (X >= GW || Y >= GH || !cov[Y * GW + X]) continue;
    const d = view.depth[Y * GW + X], m = unproject(view, X, d);
    const f = bilinear(layers.forest, LW, LH, m.x, m.y);
    if (rand() > Math.pow(clamp((f - 0.3) / 0.5, 0, 1), 0.8) * 0.7) continue;
    const sh = bilinear(layers.shadeC, LW, LH, m.x, m.y), far = clamp((view.d1 - d) / (view.d1 - view.d0), 0, 1);
    const dark = sh < 0.5, c = dark ? (rand() < 0.5 ? darkA : darkB) : rand() < 0.65 ? midA : sunA;
    const k = (0.75 + 0.5 * rand()) * (1 - 0.4 * far), sz = (1.9 + 2.0 * rand()) * (1 - 0.3 * far) * view.s / GW;
    trees.push(X / GW, Y / GW, sz * 0.8, sz * 1.25, (rand() - 0.5) * 0.5, rand(), c[0] * k, c[1] * k, c[2] * k, 0.28, clamp(0.75 * (X / GW) + 0.25 * rand(), 0.01, 1));
  }

  return {
    G: { w: GW, h: GH, depth, cov }, map: valley.map, aux, pencil: pc, places, view, horizon,
    uniforms: { ox: view.ox, oy: view.oy, s: view.s, Rx: view.Rx, Ry: view.Ry, Fx: view.Fx, Fy: view.Fy, cx: view.cx, cy: view.cy, d0: view.d0, d1: view.d1, margin: L.margin, horizon, tape: L.Hs > 1 ? 1 : 0.6 },
    dabs: { trees: new Float32Array(trees), roofs: new Float32Array(roofs) },
  };
}

/** The order of work. Times in seconds of painting; the simulation runs 120 steps per second. */
export function timeline(L) {
  const fy = L.Hs - L.margin - L.foot;
  const azure = dens([0.20, 0.50, 0.90], 0.95), cerulean = dens([0.45, 0.72, 0.92], 0.6), warm = dens([0.99, 0.93, 0.80], 0.5);
  const violet = dens([0.42, 0.42, 0.74], 0.66), lilac = dens([0.70, 0.70, 0.86], 0.6), rockWarm = dens([0.88, 0.78, 0.72], 1.3), rockCool = dens([0.72, 0.72, 0.84], 1.3);
  const ygreen = dens([0.80, 0.90, 0.46], 0.9), green = dens([0.46, 0.72, 0.42], 0.8), olive = dens([0.82, 0.80, 0.50], 0.7);
  const forest = dens([0.40, 0.64, 0.42], 0.62), forestDark = dens([0.22, 0.48, 0.46], 0.62), river = dens([0.22, 0.48, 0.86], 1.2), farBlue = dens([0.62, 0.74, 0.92], 0.7);
  const su = Math.min(1, L.foot / 0.19 * 1.6);
  const sw = (i) => [1 - L.margin - (0.40 - i * 0.066) * su, fy + L.foot * 0.80, 0.027 * su, 0.016 * su];
  return {
    end: 10.2, sketch: [0.0, 1.0], details: [8.6, 9.8], dryFrom: 9.5,
    gran: [[0, 0.7], [3.2, 0.8], [4.2, 0.5], [9, 0.5]],
    strokes: [
      { kind: 0, t0: 0.55, t1: 0.95, water: 0.5, par: [0, 0, 0, 0], seed: 2, soft: 1 },
      { kind: 1, t0: 0.8, t1: 2.1, water: 1.0, col: azure, col2: warm, seed: 3, front: 0.12, soft: 1 },
      { kind: 2, t0: 1.3, t1: 2.0, water: 1.0, col: dens([0.16, 0.36, 0.86], 0.5), seed: 4, soft: 1 },
      { kind: 0, t0: 1.9, t1: 2.2, water: 0.5, par: [1, 0, 0, 0], seed: 5, soft: 1 },
      { kind: 3, t0: 2.1, t1: 2.6, water: 0.6, col: lilac, seed: 6, soft: 1 },
      { kind: 4, t0: 2.5, t1: 2.9, water: 0.7, col: farBlue, par: [-0.02, 0.11, 5.0, 0.17], seed: 7, soft: 1 },
      { kind: 4, t0: 3.1, t1: 3.5, water: 0.7, col: dens([0.50, 0.62, 0.88], 0.75), par: [0.05, 0.09, 8.0, 0.2], seed: 11, soft: 1 },
      { kind: 5, t0: 3.0, t1: 3.8, water: 0.7, col: rockCool, col2: rockWarm, seed: 8 },
      { kind: 6, t0: 3.6, t1: 4.5, water: 0.7, col: ygreen, col2: green, par: [0.5, 0, 0, 0], seed: 9 },
      { kind: 7, t0: 4.2, t1: 4.7, water: 0.5, col: olive, seed: 10 },
      { kind: 10, t0: 5.2, t1: 5.9, water: 0.6, col: forest, col2: forestDark, par: [0.5, 0, 0, 0], seed: 14 },
      { kind: 9, t0: 5.9, t1: 6.9, water: 0.45, par: [12, 0.06, 0, 0], seed: 13, front: 0.05 },
      { kind: 8, t0: 6.4, t1: 7.2, water: 0.6, col: violet, par: [0.5, 0.45, 0.35, 0.55], seed: 12 },
      { kind: 8, t0: 7.3, t1: 7.8, water: 0.4, col: dens([0.34, 0.36, 0.70], 0.6), par: [0.3, 0.1, 0.5, 0.6], seed: 15 },
      { dabs: 'trees', t0: 7.8, t1: 8.8, dry: 0.5 },
      { kind: 11, t0: 8.4, t1: 8.8, water: 0.4, col: river, seed: 16 },
      { dabs: 'roofs', t0: 8.8, t1: 9.3, dry: 0 },
      ...[azure, violet, ygreen, forestDark, dens([0.95, 0.80, 0.36], 0.95), dens([0.84, 0.30, 0.18], 1.1)].map((c, i) => ({ kind: 12, t0: 8.3 + i * 0.12, t1: 8.6 + i * 0.12, water: 0.8, col: c, par: sw(i), seed: 20 + i, front: 0.3 })),
    ],
  };
}
