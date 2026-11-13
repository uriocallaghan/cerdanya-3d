// The cross-section block: real DEM profile (front cut face) + rows behind (oblique top surface),
// vegetation belts, animals, villages, rivers, geology — all as culled drawables in chart units.
import { rng, hash, tint, rgb, mix3, css, fillBlob, smoothPath } from './paint.js';
import * as F from './figures.js';

export const SPECIES = [
  { id: 'poplar', n: 'Pollancre', l: 'Populus nigra', fig: 'poplar', s: 0.42 },
  { id: 'alder', n: 'Vern', l: 'Alnus glutinosa', fig: 'alder', s: 0.4 },
  { id: 'heron', n: 'Bernat pescaire', l: 'Ardea cinerea', fig: 'heron', s: 0.9 },
  { id: 'trout', n: 'Truita de riu', l: 'Salmo trutta', fig: 'trout', s: 1.4 },
  { id: 'stork', n: 'Cigonya blanca', l: 'Ciconia ciconia', fig: 'stork', s: 0.9 },
  { id: 'wheat', n: 'Blat i pallers', l: 'Triticum aestivum', fig: 'haystack', s: 0.55 },
  { id: 'poppy', n: 'Rosella', l: 'Papaver rhoeas', fig: 'poppy', s: 1.6 },
  { id: 'narcissus', n: 'Narcís dels prats', l: 'Narcissus poeticus', fig: 'narcissus', s: 1.5 },
  { id: 'cow', n: 'Vaca bruna dels Pirineus', l: 'Bos taurus', fig: 'cow', s: 0.62 },
  { id: 'horse', n: 'Cavall pirinenc', l: 'Equus caballus', fig: 'horse', s: 0.58 },
  { id: 'oak', n: 'Roure martinenc', l: 'Quercus pubescens', fig: 'oak', s: 0.42 },
  { id: 'pine', n: 'Pi roig', l: 'Pinus sylvestris', fig: 'scotsPine', s: 0.42 },
  { id: 'squirrel', n: 'Esquirol', l: 'Sciurus vulgaris', fig: 'squirrel', s: 1.5 },
  { id: 'deer', n: 'Cabirol', l: 'Capreolus capreolus', fig: 'roeDeer', s: 0.75 },
  { id: 'fox', n: 'Guineu', l: 'Vulpes vulpes', fig: 'fox', s: 0.9 },
  { id: 'fir', n: 'Avet', l: 'Abies alba', fig: 'fir', s: 0.42 },
  { id: 'mpine', n: 'Pi negre', l: 'Pinus uncinata', fig: 'mountainPine', s: 0.42 },
  { id: 'grouse', n: 'Gall fer', l: 'Tetrao urogallus', fig: 'capercaillie', s: 1.05 },
  { id: 'rhodo', n: 'Neret', l: 'Rhododendron ferrugineum', fig: 'bush', s: 1.4 },
  { id: 'gentian', n: 'Genciana', l: 'Gentiana acaulis', fig: 'gentian', s: 1.6 },
  { id: 'edelweiss', n: 'Flor de neu', l: 'Leontopodium alpinum', fig: 'edelweiss', s: 1.6 },
  { id: 'butterfly', n: 'Papallona apol·lo', l: 'Parnassius apollo', fig: 'butterfly', s: 2.2 },
  { id: 'marmot', n: 'Marmota', l: 'Marmota marmota', fig: 'marmot', s: 1.25 },
  { id: 'sheep', n: "Ramat d'ovelles", l: 'Ovis aries', fig: 'sheep', s: 1.1 },
  { id: 'chamois', n: 'Isard', l: 'Rupicapra pyrenaica', fig: 'chamois', s: 0.85 },
  { id: 'chough', n: 'Gralla de bec groc', l: 'Pyrrhocorax graculus', fig: 'chough', s: 1.6 },
  { id: 'eagle', n: 'Àliga daurada', l: 'Aquila chrysaetos', fig: 'eagle', s: 0.36 },
  { id: 'vulture', n: 'Trencalòs', l: 'Gypaetus barbatus', fig: 'vulture', s: 0.3 },
];
export const SPN = Object.fromEntries(SPECIES.map((s, i) => [s.id, i + 1]));

export const FONTS = {
  title: '"Futura","Century Gothic","Avenir Next","Trebuchet MS",Arial,sans-serif',
  serif: '"Baskerville","Hoefler Text","Big Caslon","Georgia","Times New Roman",serif',
  sans: '"Gill Sans","Gill Sans MT","Avenir Next","Helvetica Neue",Arial,sans-serif',
};
const INK = '#3a2c24';
const fmtM = (m) => String(Math.round(m)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

function vnoise(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y); let u = x - xi, v = y - yi;
  u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
  const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed), c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

const LAND = { SNOW: 0, ROCK: 1, ALPH: 2, ALP: 3, ALPL: 4, SUB: 5, MONT: 6, MEAD: 7, FIELD: 8, SCREE: 9 };
const FIELD_COLS = ['#a9cd62', '#93c25a', '#c6d779', '#e0c46a', '#d8c584', '#b99566', '#b5d56c', '#e7cf7c', '#9fc960'];
const LAND_COLS = ['#f6f7f4', '#a99fa4', '#b8b58e', '#b4c86a', '#a7c662', '#2f604c', '#467e4c', '#9cc65c', null, '#beb3ac'];

export function buildSection(data, si, P) {
  // P: panel layout {x0,x1,y0,y1}
  const S = data.sections[si];
  const L = S.lengthKm, depth = S.depthKm;
  const hs = 50.5, vs = (3 * hs) / 1000, base = 400, dyk = 21, dxk = 5;
  const Lw = L * hs;
  const avail0 = P.x0 + 150, avail1 = P.x1 - 210;
  const x0 = avail0 + Math.max(0, (avail1 - avail0 - (Lw + depth * dxk)) / 2);
  const yBase = P.y1 - 150;
  const X = (t, d) => x0 + t * Lw + d * dxk;
  const Y = (h, d) => yBase - (h - base) * vs - d * dyk;
  const NS = S.rows[0].h.length - 1;
  const NF = S.front.length - 1;
  const frontAt = (t) => { const f = Math.max(0, Math.min(NF, t * NF)); const i = Math.min(NF - 1, f | 0), u = f - i; return S.front[i] * (1 - u) + S.front[i + 1] * u; };
  const rowsH = [Array.from({ length: NS + 1 }, (_, k) => frontAt(k / NS)), ...S.rows.map((r) => r.h)];
  const rowsD = [0, ...S.rows.map((r) => r.d)];
  const NR = rowsH.length - 1; const spacing = rowsD[1];
  const hAt = (t, d) => {
    const jf = Math.max(0, Math.min(NR, d / spacing)); const j = Math.min(NR - 1, jf | 0), v = jf - j;
    const kf = Math.max(0, Math.min(NS, t * NS)); const k = Math.min(NS - 1, kf | 0), u = kf - k;
    const a = rowsH[j][k], b = rowsH[j][k + 1], c = rowsH[j + 1][k], e = rowsH[j + 1][k + 1];
    return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + e * u) * v;
  };
  const haze = (d) => Math.min(0.78, 0.04 + 0.62 * Math.pow(d / depth, 1.25));
  const hazeCol = '#dde6e4';
  const T0 = tint(0, hazeCol);
  const minFront = Math.min(...S.front), plainTop = Math.max(1270, minFront + 170);
  const segre = S.crossings.length ? S.crossings.reduce((a, b) => (b.acc > a.acc ? b : a)) : null;

  const items = []; // drawables {x0,y0,x1,y1,draw(g,p)}
  const hits = []; // tappable things
  const markers = [];
  const labelReq = [];
  const add = (x0, y0, x1, y1, draw) => items.push({ x0, y0, x1, y1, draw });

  // ---------------- sky ----------------
  const skyBottom = Y(1500, depth) + 40;
  add(P.x0, P.y0, P.x1, P.y1, (g) => {
    const gr = g.createLinearGradient(0, P.y0, 0, skyBottom);
    gr.addColorStop(0, '#6aa6dc'); gr.addColorStop(0.45, '#a9cbe6'); gr.addColorStop(0.85, '#e9ecd8'); gr.addColorStop(1, '#f6eccc');
    g.fillStyle = gr; g.fillRect(P.x0, P.y0, P.x1 - P.x0, P.y1 - P.y0);
    // sun
    const sx = P.x0 + 190, sy = P.y0 + 150;
    const rg = g.createRadialGradient(sx, sy, 10, sx, sy, 260);
    rg.addColorStop(0, 'rgba(255,248,214,0.95)'); rg.addColorStop(0.25, 'rgba(255,244,200,0.45)'); rg.addColorStop(1, 'rgba(255,244,200,0)');
    g.fillStyle = rg; g.fillRect(sx - 260, sy - 260, 520, 520);
    g.strokeStyle = 'rgba(236,196,96,0.55)'; g.lineCap = 'round';
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2 + 0.1, r0 = 52, r1 = i % 2 ? 78 : 96; g.lineWidth = i % 2 ? 3 : 4.5; g.beginPath(); g.moveTo(sx + Math.cos(a) * r0, sy + Math.sin(a) * r0); g.lineTo(sx + Math.cos(a) * r1, sy + Math.sin(a) * r1); g.stroke(); }
    g.beginPath(); g.arc(sx, sy, 40, 0, Math.PI * 2); g.fillStyle = '#fff1b8'; g.fill();
    g.beginPath(); g.arc(sx - 6, sy - 6, 30, 0, Math.PI * 2); g.fillStyle = '#fff8da'; g.fill();
  });
  // cumulus
  const R0 = rng(91 + si * 7);
  const cloudSpecs = [
    [P.x0 + 520, skyBottom - 120, 330, 1], [P.x0 + 1220, skyBottom - 175, 430, 1.25], [P.x0 + 1700, skyBottom - 70, 230, 0.8],
    [P.x0 + 900, skyBottom - 40, 220, 0.55], [P.x0 + 160, skyBottom - 30, 200, 0.5],
  ];
  for (const [cx, cy, w, hh] of cloudSpecs) {
    const seed = (R0() * 1e9) | 0;
    add(cx - w * 0.65, cy - w * 0.9 * hh, cx + w * 0.65, cy + 30, (g, p) => cumulus(g, cx, cy, w, hh, seed, p));
  }

  // ---------------- top surface rows ----------------
  const lightV = (() => { const v = [-0.62, 0.68, -0.38]; const l = Math.hypot(...v); return v.map((c) => c / l); })();
  const dxm = (L * 1000) / NS; // metres between samples
  const land = new Uint8Array((NR + 1) * NS);
  const shadeArr = new Float32Array((NR + 1) * NS);
  const belt = new Uint8Array((NR + 1) * NS), dens = new Float32Array((NR + 1) * NS);
  const densAt = (t, d, b) => { const v = vnoise((t * L) / 0.55, d / 0.5, 5) * 0.75 + vnoise((t * L) / 0.18, d / 0.17, 8) * 0.25; const thr = b === 2 ? 0.7 : 0.62; return Math.max(0, Math.min(1, (thr - v) / 0.07 + 0.5)); };
  for (let j = 1; j <= NR; j++) for (let k = 0; k < NS; k++) {
    const hA = rowsH[j][k], hB = rowsH[j][k + 1], hN = rowsH[j - 1][k];
    const hm = (hA + hB + hN + rowsH[j - 1][k + 1]) / 4;
    const gx = (hB - hA) / dxm, gz = (hA - hN) / (spacing * 1000); // + = rises going back
    const slope = Math.hypot(gx, gz);
    const n = [-gx * 1.6, 1, -gz * 1.6]; const nl = Math.hypot(...n);
    let diff = (n[0] * lightV[0] + n[1] * lightV[1] + n[2] * lightV[2]) / nl;
    shadeArr[j * NS + k] = diff;
    const t = (k + 0.5) / NS, d = rowsD[j];
    const nz = vnoise((t * L) / 1.6, d / 1.3, 3), nz2 = vnoise((t * L) / 0.55, d / 0.5, 5);
    let c;
    if ((hm > 2660 + (nz - 0.5) * 200 && slope < 0.55) || (hm > 2520 + (nz - 0.5) * 200 && diff < 0.45 && slope < 0.4)) c = LAND.SNOW;
    else if (hm > 2000 && slope > 0.95) c = LAND.ROCK;
    else if (hm > 2470 + (nz - 0.5) * 180) c = slope > 0.5 ? LAND.SCREE : LAND.ALPH;
    else if (hm > 2230 + (nz - 0.5) * 170) c = LAND.ALP;
    else if (hm > 1660 + (nz - 0.5) * 140) { belt[j * NS + k] = 2; dens[j * NS + k] = densAt(t, d, 2); c = dens[j * NS + k] > 0.5 ? LAND.SUB : LAND.ALPL; }
    else if (hm > plainTop + (nz - 0.5) * 90 || slope > 0.22) { belt[j * NS + k] = 1; dens[j * NS + k] = densAt(t, d, 1); c = dens[j * NS + k] > 0.5 ? LAND.MONT : LAND.MEAD; }
    else c = LAND.FIELD;
    land[j * NS + k] = c;
  }
  { // de-speckle the land classes (no single-quad flips → no stripes)
    const tmp = Uint8Array.from(land);
    for (let j = 1; j <= NR; j++) for (let k = 1; k < NS - 1; k++) {
      const a = tmp[j * NS + k - 1], b = tmp[j * NS + k + 1];
      if (a === b && a !== tmp[j * NS + k]) land[j * NS + k] = a;
    }
  }
  { // soften the faceted lighting (painterly, not low-poly)
    const tmp = Float32Array.from(shadeArr);
    for (let j = 1; j <= NR; j++) for (let k = 0; k < NS; k++) {
      let s = 0, w = 0;
      for (let dj = -1; dj <= 1; dj++) for (let dk = -2; dk <= 2; dk++) { const jj = j + dj, kk = k + dk; if (jj < 1 || jj > NR || kk < 0 || kk >= NS) continue; const ww = (dj ? 0.6 : 1) * (dk ? 1 / (1 + Math.abs(dk)) : 1.4); s += tmp[jj * NS + kk] * ww; w += ww; }
      shadeArr[j * NS + k] = s / w;
    }
  }
  const fieldCol = (t, d) => {
    const cx = Math.floor((t * L) / 0.5); const cz = Math.floor(d / 0.42 + hash(cx, 9) * 0.9);
    return FIELD_COLS[(hash(cx, cz, 17) * FIELD_COLS.length) | 0];
  };
  const quadCol = (j, k) => {
    const c = land[j * NS + k]; const t = (k + 0.5) / NS, d = rowsD[j];
    let base = c === LAND.FIELD ? fieldCol(t, d) : LAND_COLS[c];
    const diff = shadeArr[j * NS + k];
    let col = rgb(base);
    const bt = belt[j * NS + k];
    if (bt) { const de = dens[j * NS + k]; col = mix3(rgb(bt === 2 ? '#a7c662' : '#9cc65c'), mix3(rgb(bt === 2 ? '#2f604c' : '#467e4c'), rgb('#86a85c'), 0.3), Math.min(1, de * 1.15)); }
    const jit = (hash(j, k, 31) - 0.5) * (c <= LAND.ALPH || c === LAND.SCREE ? 0.02 : 0.06);
    if (c === LAND.SNOW) col = mix3(rgb('#b9c6e2'), col, Math.max(0.15, Math.min(1, 0.35 + (diff - 0.3) * 1.2)));
    else {
      const lit = 0.66 + 0.5 * Math.max(0, diff) + jit;
      col = [col[0] * lit, col[1] * lit, col[2] * lit];
      if (diff < 0.35) col = mix3(col, rgb('#5a5f9a'), (0.35 - diff) * 0.35);
      else col = mix3(col, rgb('#fff1c0'), (diff - 0.35) * 0.18);
    }
    return css(mix3(col, rgb(hazeCol), haze(d)));
  };

  // rivers projected onto the section frame
  const frame = sectionFrame(S);
  const riverSegs = []; // {j, pts:[[x,y]], w}
  for (const rv of data.rivers) {
    let cur = null;
    for (let i = 0; i < rv.length; i++) {
      const [gx, gy, acc] = rv[i];
      if (acc < 2500) { cur = null; continue; }
      const q = frame.proj(gx, gy);
      if (q.t <= 0.001 || q.t >= 0.999 || q.d < 0.02 || q.d > depth * 0.97) { cur = null; continue; }
      const j = Math.ceil(q.d / spacing);
      const pt = [X(q.t, q.d), Y(hAt(q.t, q.d), q.d) + 0.6];
      if (!cur || cur.j !== j) { const prev = cur; cur = { j, pts: prev ? [prev.pts[prev.pts.length - 1]] : [], w: 0.6 + 2.6 * Math.sqrt(acc / 300000), d: q.d }; riverSegs.push(cur); }
      cur.pts.push(pt);
    }
  }

  // surface items (trees, villages, animals) per row
  const rowItems = Array.from({ length: NR + 1 }, () => []);
  const R1 = rng(1234 + si);
  const forestish = (c) => c === LAND.SUB || c === LAND.MONT;
  // mid/far tree dabs are drawn inside the quad loop; near-ranks get real figures
  for (const jr of [3, 2, 1]) {
    if (jr > NR) continue;
    const d = rowsD[jr] - spacing * 0.5;
    const step = 8.5;
    for (let x = 4; x < Lw - 4; x += step * (0.7 + R1() * 0.6)) {
      const t = x / Lw; const k = Math.min(NS - 1, (t * NS) | 0); const c = land[jr * NS + k];
      if (!forestish(c)) continue;
      const h = hAt(t, d); const s = (0.3 + R1() * 0.07) * (1 - jr * 0.06);
      const fig = c === LAND.SUB ? (h > 1950 || R1() < 0.4 ? 'mountainPine' : 'fir') : (h < 1430 && R1() < 0.5 ? 'oak' : R1() < 0.82 ? 'scotsPine' : 'birch');
      rowItems[jr].push({ x: X(t, d), y: Y(h, d), s, fig, flip: R1() < 0.5, hz: haze(d), seed: (R1() * 1e9) | 0 });
    }
  }
  // villages: on the line → front; behind → on their row
  const villFront = [];
  for (const v of S.villages) {
    if (v.onLine) { villFront.push(v); continue; }
    const j = Math.max(1, Math.ceil(v.d / spacing));
    const h = hAt(v.t, v.d); const sc = 0.95 * (1 - 0.45 * (v.d / depth));
    const x = X(v.t, v.d), y = Y(h, v.d);
    rowItems[Math.min(NR, j)].push({ x, y, s: sc, village: v, hz: haze(v.d), seed: (hash(v.t * 1e4, 7) * 1e9) | 0 });
    labelReq.push({ text: v.name, x, y: y - 26 * sc, size: v.prio >= 3 ? 17 : 14, prio: v.prio, place: v.name, h: v.h, hz: haze(v.d) * 0.6, ax: x, ay: y - 12 * sc });
  }
  // behind: little herds on plains and flocks on alpine meadows
  for (let j = 2; j <= NR * 0.75; j++) {
    for (let k = 3; k < NS - 3; k += 7) {
      const c = land[j * NS + k]; const hr = hash(j, k, 77);
      if (c === LAND.MEAD || (c === LAND.FIELD && hr < 0.35)) {
        if (hr < 0.035 && c === LAND.MEAD || hr < 0.012) { const t = (k + 0.5) / NS, d = rowsD[j] - spacing * 0.5; const sc = 0.27 * (1 - 0.5 * d / depth); rowItems[j].push({ x: X(t, d), y: Y(hAt(t, d), d), s: sc, fig: hr < 0.02 ? 'cow' : 'horse', flip: hr < 0.008, hz: haze(d), seed: k * 31 + j }); }
      } else if ((c === LAND.ALP || c === LAND.ALPL) && hr < 0.035) {
        const t = (k + 0.5) / NS, d = rowsD[j] - spacing * 0.5; const sc = 0.34 * (1 - 0.5 * d / depth);
        rowItems[j].push({ x: X(t, d), y: Y(hAt(t, d), d), s: sc, flock: 4 + ((hr * 400) | 0) % 5, hz: haze(d), seed: k * 13 + j });
      }
    }
  }

  // row chunks, back to front
  const CH = 24;
  for (let j = NR; j >= 1; j--) {
    const d = rowsD[j], dn = rowsD[j - 1];
    const T = tint(haze(d), hazeCol);
    for (let k0 = 0; k0 < NS; k0 += CH) {
      const k1 = Math.min(NS, k0 + CH);
      let yMin = Infinity, yMax = -Infinity;
      for (let k = k0; k <= k1; k++) { yMin = Math.min(yMin, Y(rowsH[j][k], d)); yMax = Math.max(yMax, Y(rowsH[j - 1][k], dn), Y(rowsH[j][k], d)); }
      const xa = X(k0 / NS, d) - 2, xb = X(k1 / NS, dn) + 2;
      const its = rowItems[j].filter((it) => it.x >= X(k0 / NS, d) - 0.01 && it.x < X(k1 / NS, d));
      const rv = riverSegs.filter((r) => r.j === j && r.pts.some((q) => q[0] >= xa - 4 && q[0] <= xb + 4));
      let iy0 = yMin; for (const it of its) iy0 = Math.min(iy0, it.y - 60 * it.s);
      add(xa - 20, iy0 - 4, xb + 20, yMax + 2, (g, p) => {
        // quads
        for (let k = k0; k < k1; k++) {
          const ax = X(k / NS, d), bx = X((k + 1) / NS, d), cx = X((k + 1) / NS, dn), ex = X(k / NS, dn);
          const ay = Y(rowsH[j][k], d), by = Y(rowsH[j][k + 1], d), cy = Y(rowsH[j - 1][k + 1], dn), ey = Y(rowsH[j - 1][k], dn);
          if (cy <= by && ey <= ay) continue; // faces away
          g.beginPath(); g.moveTo(ax - 0.25, ay); g.lineTo(bx + 0.25, by); g.lineTo(cx + 0.25, Math.max(cy, by) + 0.6); g.lineTo(ex - 0.25, Math.max(ey, ay) + 0.6); g.closePath();
          g.fillStyle = quadCol(j, k); g.fill();
        }
        // texture dabs (painted trees, grass ticks, stones, snow)
        const sc = 1 - 0.5 * (d / depth);
        for (let k = k0; k < k1; k++) {
          const c = land[j * NS + k]; const hr = hash(j, k, 5);
          const t = (k + 0.5) / NS; const yT = Y((rowsH[j][k] + rowsH[j][k + 1]) / 2, d), yN = Y((rowsH[j - 1][k] + rowsH[j - 1][k + 1]) / 2, dn);
          const strip = Math.max(0, yN - yT);
          const x = X(t, d);
          const bt = belt[j * NS + k];
          if (bt && j > 2) {
            const n = 3;
            for (let q = 0; q < n; q++) {
              const ox = (hash(j, k, 40 + q) - 0.5) * 7, oy = hash(j, k, 50 + q) * strip * 0.9 + 1;
              if (densAt(t + ox / Lw, d - (oy / Math.max(1, strip)) * (d - dn), bt) < hash(j, k, 140 + q) * 0.9 + 0.05) continue;
              const s = (4.2 + hash(j, k, 60 + q) * 4) * sc; const xx = x + ox, yy = yT + oy;
              const cone = bt === 2 ? hash(j, k, 70 + q) < 0.85 : hash(j, k, 70 + q) < 0.35;
              const big = p * s > 2.2;
              if (cone) {
                g.beginPath(); g.moveTo(xx, yy - s * 1.6); g.lineTo(xx + s * 0.45, yy); g.lineTo(xx - s * 0.45, yy); g.closePath(); g.fillStyle = T.c(bt === 2 ? '#1d4b40' : '#2a5e46'); g.fill();
                if (big) { g.beginPath(); g.moveTo(xx, yy - s * 1.6); g.lineTo(xx - s * 0.45, yy); g.lineTo(xx - s * 0.08, yy - s * 0.1); g.closePath(); g.fillStyle = T.c(bt === 2 ? '#3d7862' : '#4f8a5a'); g.fill(); }
              } else {
                g.beginPath(); g.ellipse(xx, yy - s * 0.55, s * 0.55, s * 0.6, 0, 0, 6.283); g.fillStyle = T.c(hr < 0.3 ? '#3f7a44' : '#2f6448'); g.fill();
                if (big) { g.beginPath(); g.ellipse(xx - s * 0.18, yy - s * 0.78, s * 0.28, s * 0.26, 0, 0, 6.283); g.fillStyle = T.c(hr < 0.5 ? '#7cae62' : '#6a9e5a'); g.fill(); }
              }
            }
          } else if (c === LAND.FIELD) {
            const t1 = (k + 1.5) / NS;
            if (fieldCol(t, d) !== fieldCol(t1, d) && hr < 0.6) { // hedgerows along field borders
              for (let q = 0; q < 2; q++) {
                const s = (3.6 + hash(j, k, 80 + q) * 1.6) * sc; const yy = yT + hash(j, k, 90 + q) * strip;
                g.beginPath(); g.ellipse(x + 2.4, yy - s * 0.6, s * 0.55, s * 0.7, 0, 0, 6.283); g.fillStyle = T.c('#4a7f40'); g.fill();
                if (p * s > 2.4) { g.beginPath(); g.ellipse(x + 1.8, yy - s * 0.85, s * 0.25, s * 0.3, 0, 0, 6.283); g.fillStyle = T.c('#8ab65a'); g.fill(); }
              }
            } else if (hr > 0.95 && p * sc > 0.6) { g.beginPath(); g.ellipse(x, yT + strip * 0.5 + 1, 1.7 * sc + 0.4, 1.6 * sc + 0.4, 0, Math.PI, 0); g.fillStyle = T.c('#d6b058'); g.fill(); }
            else if (p > 1.6 && hr < 0.5) { g.fillStyle = T.c(hr < 0.25 ? '#c2a050' : '#8fb850'); g.fillRect(x - 1.6, yT + strip * hr * 1.6, 3.2, 0.6); }
          }
          if ((c === LAND.MEAD || c === LAND.ALP || c === LAND.ALPL || c === LAND.ALPH) && p > 1.2) {
            g.strokeStyle = T.c(hr < 0.5 ? '#6f9a44' : '#cfe08a'); g.lineWidth = 0.5;
            g.beginPath(); for (let q = 0; q < 3; q++) { const xx = x + (hash(j, k, 100 + q) - 0.5) * 5, yy = yT + hash(j, k, 110 + q) * strip + 1; g.moveTo(xx, yy); g.lineTo(xx + 0.5, yy - 1.8); } g.stroke();
            if (c === LAND.ALPH && hr < 0.4) { g.beginPath(); g.ellipse(x, yT + strip * 0.5, 1.8 * sc, 1.1 * sc, 0, 0, 6.283); g.fillStyle = T.c('#a69aa0'); g.fill(); }
          } else if ((c === LAND.SCREE || c === LAND.ROCK) && p > 0.7) {
            for (let q = 0; q < 2; q++) { const h2 = hash(j, k, 120 + q); const xx = x + (h2 - 0.5) * 5, yy = yT + hash(j, k, 130 + q) * strip + 1; g.beginPath(); g.moveTo(xx - 2.2 * sc, yy); g.lineTo(xx - 0.6 * sc, yy - 2.4 * sc); g.lineTo(xx + 1.8 * sc, yy - 1.2 * sc); g.lineTo(xx + 2 * sc, yy); g.closePath(); g.fillStyle = T.c(h2 < 0.5 ? '#d8d0ca' : '#857a8c'); g.fill(); }
          } else if (c === LAND.SNOW && p > 0.7 && hr < 0.4) {
            g.beginPath(); g.ellipse(x, yT + strip * 0.6 + 1, 3 * sc, 0.9 * sc, 0, 0, 6.283); g.fillStyle = T.c(hr < 0.2 ? '#c3cde6' : '#ffffff'); g.fill();
          }
        }
        // rivers
        for (const r of rv) {
          g.beginPath(); smoothPath(g, r.pts); g.lineCap = 'round'; g.lineJoin = 'round';
          g.strokeStyle = T.c('#4f8fb8'); g.lineWidth = r.w * sc + 0.9; g.stroke();
          g.strokeStyle = T.c('#8fcbe2'); g.lineWidth = r.w * sc * 0.55; g.stroke();
        }
        // items
        for (const it of its) drawSurfaceItem(g, it, p);
      });
    }
  }

  // ---------------- right end face ----------------
  {
    const pts = [[X(1, 0), Y(rowsH[0][NS], 0)]];
    for (let j = 1; j <= NR; j++) { // smoothed end heights (a cut face, not a comb of spikes)
      let hs2 = 0, w = 0; for (let q = -3; q <= 3; q++) { const jj = Math.max(0, Math.min(NR, j + q)); const ww = 4 - Math.abs(q); hs2 += rowsH[jj][NS] * ww; w += ww; }
      pts.push([X(1, rowsD[j]), Y(Math.min(hs2 / w, rowsH[j][NS] + 40), rowsD[j])]);
    }
    const bx = X(1, depth), by = yBase - depth * dyk;
    let ymin = Infinity; for (const q of pts) ymin = Math.min(ymin, q[1]);
    add(X(1, 0) - 2, ymin - 2, bx + 2, yBase + 2, (g) => {
      g.beginPath(); g.moveTo(X(1, 0), yBase); for (const q of pts) g.lineTo(q[0], q[1]); g.lineTo(bx, by); g.closePath();
      const gr = g.createLinearGradient(0, ymin, 0, yBase); gr.addColorStop(0, '#bba8a4'); gr.addColorStop(1, '#9a8a94');
      g.fillStyle = gr; g.fill();
      g.save(); g.clip();
      g.beginPath(); for (let i = 0; i < pts.length; i++) (i ? g.lineTo : g.moveTo).call(g, pts[i][0], pts[i][1] + 3);
      g.strokeStyle = '#6a5040'; g.lineWidth = 5; g.stroke();
      g.strokeStyle = 'rgba(70,60,80,0.35)'; g.lineWidth = 0.8;
      for (let i = 1; i < 14; i++) { g.beginPath(); g.moveTo(X(1, 0), yBase - i * 26); g.lineTo(bx, by - i * 26); g.stroke(); }
      g.restore();
      g.beginPath(); g.moveTo(X(1, 0), yBase); for (const q of pts) g.lineTo(q[0], q[1]); g.lineTo(bx, by); g.closePath();
      g.strokeStyle = INK; g.lineWidth = 1.3; g.stroke();
    });
  }

  // ---------------- front cut face with geology ----------------
  const fx = (i) => X(i / NF, 0), fy = (i) => Y(S.front[i], 0);
  const segI = segre ? Math.round(segre.t * NF) : Math.round(NF / 2);
  let ia = segI, ib = segI;
  while (ia > 0 && S.front[ia - 1] < plainTop + 40) ia--;
  while (ib < NF && S.front[ib + 1] < plainTop + 40) ib++;
  const basin = { a: ia, b: ib };
  const sec = SECTION_GEO[S.id] || {};
  add(X(0, 0) - 2, Y(Math.max(...S.front), 0) - 4, X(1, 0) + 2, yBase + 4, (g, p, rect) => drawFrontFace(g, p, rect, { S, NF, fx, fy, X, Y, yBase, basin, sec, segre, vs }));

  // ---------------- front vegetation & figures ----------------
  const front = planFront({ S, NF, frontAt, Lw, X, Y, plainTop, segre, villFront, land, NS, R: rng(777 + si) });
  for (const f of front.items) {
    const h = f.h ?? 100;
    const bx0 = f.x - (f.w ?? 60) * f.s, bx1 = f.x + (f.w ?? 60) * f.s, by0 = f.y - h * f.s - 4, by1 = f.y + 8;
    add(bx0, by0, bx1, by1, (g, p) => drawFrontItem(g, f, p));
    if (f.mark) markers.push({ sp: f.mark, x: f.x + (f.mx ?? 10) * f.s, y: f.y - (f.my ?? h) * f.s, ax: f.x, ay: f.y - h * f.s * 0.5 });
    if (f.mark2) markers.push({ sp: f.mark2, x: f.x - 22 * f.s, y: f.y - 70 * f.s, ax: f.x, ay: f.y - 54 * f.s });
  }
  for (const b of front.burrows) {
    add(b.x - 30, b.y - 4, b.x + 30, b.y + 40, (g, p) => drawBurrow(g, b.x, b.y, p));
  }
  if (segre) { const x = X(segre.t, 0), y = Y(frontAt(segre.t), 0); markers.push({ sp: 'trout', x: x - 30, y: y + 26, ax: x - 4, ay: y + 8 }); }
  for (const v of villFront) {
    const t = v.t, x = X(t, 0), y = Y(frontAt(t), 0);
    labelReq.push({ text: v.name, x, y: y - (v.name === 'Puigcerdà' ? 92 : 58), size: v.prio >= 3 ? 22 : 17, prio: v.prio + 1, place: v.name, h: v.h, hz: 0, ax: x, ay: y - 28, bold: v.prio >= 3 });
  }

  // ---------------- sky creatures ----------------
  const hiT = (() => { let best = 0, bh = 0; for (let i = 0; i <= NF; i++) if (S.front[i] > bh) { bh = S.front[i]; best = i / NF; } return best; })();
  const sky = [];
  {
    const vx = X(Math.min(0.85, Math.max(0.15, hiT > 0.5 ? hiT - 0.12 : hiT + 0.12)), 0), vy = Y(Math.max(...S.front), 0) - 190;
    sky.push({ fig: 'vulture', x: vx, y: vy, s: 0.42, mark: 'vulture', rot: -0.06 });
    const ex = X(hiT > 0.5 ? 0.28 : 0.72, 0), ey = vy - 70;
    sky.push({ fig: 'eagle', x: ex, y: ey, s: 0.42, mark: 'eagle', rot: 0.05 });
    const cx = X(hiT, 0) + (hiT > 0.5 ? -40 : 40), cy = Y(Math.max(...S.front), 0) - 70;
    for (let i = 0; i < 4; i++) sky.push({ fig: 'chough', x: cx + i * 16 - 20, y: cy - (i % 2) * 10 - i * 4, s: 0.9, mark: i === 0 ? 'chough' : null, rot: (i - 1.5) * 0.1 });
    // a white stork flying over the plain
    if (segre) sky.push({ fig: 'storkFly', x: X(segre.t, 0) + 70, y: Y(plainTop, 0) - 150, s: 0.7, rot: -0.05 });
  }
  for (const b of sky) {
    add(b.x - 60 * b.s, b.y - 40 * b.s, b.x + 60 * b.s, b.y + 40 * b.s, (g, p) => { g.save(); g.translate(b.x, b.y); g.rotate(b.rot); g.scale(b.s, b.s); if (b.fig === 'storkFly') storkFly(g, T0); else F[b.fig](g, T0, rng(5), p * b.s > 1 ? 1 : 0.4); g.restore(); });
    if (b.mark) markers.push({ sp: b.mark, x: b.x + 22, y: b.y - 22, ax: b.x, ay: b.y });
  }

  // ---------------- labels: peaks, river, villages ----------------
  const labels = [];
  for (const pk of S.peaks) {
    const d = pk.d; const t = pk.t;
    // find the local maximum near t on that row
    let bt = t, bh = -1; for (let q = -12; q <= 12; q++) { const tt = Math.max(0, Math.min(1, t + q / NS)); const hh = hAt(tt, d); if (hh > bh) { bh = hh; bt = tt; } }
    const x = X(bt, d), y = Y(bh, d);
    const edge = bt < 0.04 ? 1 : bt > 0.96 ? -1 : 0;
    labels.push({ kind: 'peak', text: pk.name, sub: pk.alt ? fmtM(pk.alt) + ' m' : null, x: x + edge * 58, y: y - (d < 1 ? 30 : 14), size: d < 1 ? 19 : 15, hz: haze(d) * 0.7, ax: x, ay: y - 3 });
  }
  if (segre) {
    const x = X(segre.t, 0), y = Y(frontAt(segre.t), 0);
    labels.push({ kind: 'river', text: 'el Segre', x: x + 4, y: y + 30, size: 18 });
  }
  for (const c of S.crossings) {
    if (c === segre) continue;
    const name = RIVER_NAMES[S.id]?.[c.t.toFixed(2)];
    if (!name) continue;
    labels.push({ kind: 'river', text: name, x: X(c.t, 0), y: Y(frontAt(c.t), 0) + 26, size: 14 });
  }
  // greedy village label placement
  labelReq.sort((a, b) => b.prio - a.prio);
  const boxes = labels.map((l) => labelBox(l));
  for (const r of labelReq) {
    let placed = null;
    for (const dy of [0, -14, -28, 12, -42, -56]) {
      for (const dx of [0, 30, -30]) {
        const cand = { ...r, kind: 'village', x: r.x + dx, y: r.y + dy };
        const b = labelBox(cand);
        if (!boxes.some((o) => !(b.x1 < o.x0 || b.x0 > o.x1 || b.y1 < o.y0 || b.y0 > o.y1))) { placed = cand; boxes.push(b); break; }
      }
      if (placed) break;
    }
    if (!placed && r.prio >= 2) { placed = { ...r, kind: 'village', y: r.y - 70 }; boxes.push(labelBox(placed)); }
    if (placed) labels.push(placed);
  }
  for (const l of labels) {
    const b = labelBox(l);
    add(Math.min(b.x0, l.ax ?? b.x0) - 2, b.y0 - 2, Math.max(b.x1, l.ax ?? b.x1) + 2, Math.max(b.y1, l.ay ?? b.y1) + 2, (g) => drawLabel(g, l));
    if (l.kind === 'village') hits.push({ kind: 'place', name: l.place, x0: b.x0 - 6, y0: b.y0 - 6, x1: b.x1 + 6, y1: b.y1 + 6, cx: l.ax, cy: l.ay });
  }

  // ---------------- markers ----------------
  for (const m of markers) {
    const n = SPN[m.sp];
    add(Math.min(m.x, m.ax) - 14, Math.min(m.y, m.ay) - 14, Math.max(m.x, m.ax) + 14, Math.max(m.y, m.ay) + 14, (g) => drawMarker(g, m.x, m.y, n, m.ax, m.ay));
    hits.push({ kind: 'marker', sp: m.sp, n, x: m.x, y: m.y, r: 16, ax: m.ax, ay: m.ay });
  }

  // ---------------- altitude scale, belts, legend strip ----------------
  add(P.x0, P.y0, P.x1, P.y1, (g) => drawScaleAndBelts(g, { P, X, Y, x0, Lw, depth, dxk, yBase, S, plainTop, sec }));

  return { items, hits, markers, geo: { X, Y, x0, Lw, yBase, hs, vs }, frame };
}

const RIVER_NAMES = {
  puigcerda: { '0.19': "riu d'Alp", '0.58': 'riu de Querol' },
};
const SECTION_GEO = {
  bellver: { leftCap: true, ends: ['SUD', 'NORD'] },
  puigcerda: { leftCap: true, ends: ['SUD', 'NORD'] },
  llivia: { leftCap: false, ends: ['SUD-EST', 'NORD-OEST'] },
};

// grid px (z11) → (t along 0..1, d km behind) for a section polyline
export function sectionFrame(S) {
  const P = S.linePx; const lat0 = S.line[1][1];
  const mpp = (40075016.686 * Math.cos((lat0 * Math.PI) / 180)) / (2 ** 11 * 256);
  const segPx = []; let Lp = 0;
  for (let i = 0; i < P.length - 1; i++) { const l = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); segPx.push(l); Lp += l; }
  const dx = P[P.length - 1][0] - P[0][0], dy = P[P.length - 1][1] - P[0][1], dl = Math.hypot(dx, dy);
  const ux = dx / dl, uy = dy / dl, bx = uy, by = -ux;
  return {
    bx, by, mpp,
    proj(x, y) {
      let best = { dist: 1e9, t: 0, d: 0 }; let acc = 0;
      for (let i = 0; i < P.length - 1; i++) {
        const ax = P[i][0], ay = P[i][1], vx = P[i + 1][0] - ax, vy = P[i + 1][1] - ay; const vl2 = vx * vx + vy * vy;
        let f = ((x - ax) * vx + (y - ay) * vy) / vl2; const fr = f; f = Math.max(0, Math.min(1, f));
        const qx = ax + vx * f, qy = ay + vy * f; const ddx = x - qx, ddy = y - qy; const dist = Math.hypot(ddx, ddy);
        if (dist < best.dist) best = { dist, t: (acc + fr * segPx[i]) / Lp, d: ((ddx * bx + ddy * by) * mpp) / 1000 };
        acc += segPx[i];
      }
      return best;
    },
  };
}

// ---------------- drawing helpers ----------------
function cumulus(g, cx, cy, w, hh, seed, p) {
  const R = rng(seed);
  const puffs = [];
  const n = 13;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1); const x = cx + (u - 0.5) * w * 0.92;
    const top = Math.sin(u * Math.PI) ** 0.9;
    const r = w * (0.085 + 0.07 * top + R() * 0.04);
    puffs.push([x, cy - r * 0.5 - top * w * 0.3 * hh * (0.55 + R() * 0.5), r]);
  }
  for (let i = 0; i < 9; i++) { const u = 0.2 + R() * 0.6; const top = Math.sin(u * Math.PI); puffs.push([cx + (u - 0.5) * w * 0.78, cy - w * (0.1 + top * 0.34 * R() + 0.1) * hh, w * (0.08 + R() * 0.08)]); }
  puffs.sort((a, b) => a[1] - b[1]); // upper puffs first, lower ones overlap them
  g.save();
  g.beginPath(); g.rect(cx - w, cy - w * 2, w * 2, w * 2 + 1); g.clip(); // flat base
  for (const [x, y, r] of puffs) {
    const gr = g.createRadialGradient(x - r * 0.38, y - r * 0.45, r * 0.1, x - r * 0.1, y - r * 0.1, r * 1.12);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.6, '#fbfaf5'); gr.addColorStop(0.86, '#e1dfee'); gr.addColorStop(1, '#c6c7e3');
    g.beginPath(); g.arc(x, y, r, 0, 6.283); g.fillStyle = gr; g.fill();
  }
  const gr = g.createLinearGradient(0, cy - w * 0.14, 0, cy);
  gr.addColorStop(0, 'rgba(170,172,214,0)'); gr.addColorStop(1, 'rgba(160,162,208,0.7)');
  g.fillStyle = gr; g.beginPath(); for (const [x, y, r] of puffs) { if (y + r < cy - w * 0.14) continue; g.moveTo(x + r, y); g.arc(x, y, r, 0, 6.283); } g.fill();
  g.restore();
}

function storkFly(g, T) {
  F.ell(g, 0, 0, 12, 3, T.c('#f7f5ee'));
  for (const s of [-1, 1]) {
    g.beginPath(); g.moveTo(-2, -1); g.quadraticCurveTo(s * 10 - 2, -10, s * 30 - 2, -6); g.quadraticCurveTo(s * 16, -1, 2, 1); g.closePath(); g.fillStyle = T.c('#f7f5ee'); g.fill();
    g.beginPath(); g.moveTo(s * 18, -7); g.quadraticCurveTo(s * 25, -9, s * 30 - 2, -6); g.quadraticCurveTo(s * 22, -3, s * 15, -3); g.closePath(); g.fillStyle = T.c('#26232a'); g.fill();
  }
  F.line(g, [11, -0.5, 18, -1], T.c('#f7f5ee'), 2); F.line(g, [18, -1, 23, 0], T.c('#d8463a'), 1.1);
  F.line(g, [-11, 0, -20, 1], T.c('#d8463a'), 0.9);
}

function drawSurfaceItem(g, it, p) {
  const T = tint(it.hz, '#dde6e4'); const R = rng(it.seed);
  g.save(); g.translate(it.x, it.y);
  const lod = p * it.s > 0.9 ? 1 : 0.4;
  if (it.village) {
    const n = it.village.prio >= 4 ? 9 : it.village.prio >= 3 ? 6 : 4;
    g.scale(it.s, it.s); F.village(g, T, R, n, lod);
  } else if (it.flock) {
    for (let i = 0; i < it.flock; i++) { g.save(); g.translate((R() - 0.5) * 30 * it.s, (R() - 0.5) * 4 * it.s); g.scale(it.s * 0.7, it.s * 0.7); F.sheep(g, T, R, lod); g.restore(); }
  } else {
    if (it.flip) g.scale(-it.s, it.s); else g.scale(it.s, it.s);
    F[it.fig](g, T, R, lod);
  }
  g.restore();
}

function drawFrontItem(g, f, p) {
  const T = tint(0, '#dde6e4'); const R = rng(f.seed);
  const lod = p * f.s > 0.9 ? 1 : 0.4;
  g.save(); g.translate(f.x, f.y);
  if (f.flip) g.scale(-f.s, f.s); else g.scale(f.s, f.s);
  if (f.fig === 'village') F.village(g, T, R, f.n, lod, { tower: f.tower });
  else if (f.fig === 'wheat') F.wheatPatch(g, T, R, f.w, lod);
  else if (f.fig === 'grass') { F.grassTufts(g, T, R, f.w, f.col, lod); if (f.flowers) F.flowers(g, T, R, f.w, f.flowers, lod); }
  else if (f.fig === 'rock') F.rock(g, T, R, f.w, f.rh, lod);
  else if (f.fig === 'flock') { for (const q of f.sheep) { g.save(); g.translate(q[0], q[1]); if (q[2]) g.scale(-1, 1); F.sheep(g, T, R, lod); g.restore(); } }
  else if (f.fig === 'squirrelPine') { F.scotsPine(g, T, R, lod); g.save(); g.translate(1.5, -56); g.rotate(-1.45); g.scale(1.6, 1.6); F.squirrel(g, T, R, lod); g.restore(); }
  else F[f.fig](g, T, R, lod, f.v);
  g.restore();
}

function planFront({ S, NF, frontAt, Lw, X, Y, plainTop, segre, villFront, R }) {
  const items = [];
  const busy = []; // [x0,x1]
  const isBusy = (a, b) => busy.some(([u, v]) => !(b < u || a > v));
  const take = (a, b) => busy.push([a, b]);
  const at = (x) => { const t = x / Lw; const h = frontAt(t); return { t, h, X: X(t, 0), Y: Y(h, 0) }; };
  const slopeAt = (x) => { const a = frontAt((x - 6) / Lw), b = frontAt((x + 6) / Lw); return (b - a) / ((12 / Lw) * S.lengthKm * 1000); };
  const put = (x, fig, s, o = {}) => { const q = at(x); items.push({ x: q.X, y: Y(q.h, 0) + (o.dy ?? 0) + 1, s, fig, seed: (R() * 1e9) | 0, ...o, h: o.h ?? 100 }); };
  const marked = new Set();
  const mark = (sp) => (marked.has(sp) ? null : (marked.add(sp), sp));

  // villages on the line
  for (const v of villFront) {
    const x = v.t * Lw; const n = v.prio >= 4 ? 11 : v.prio >= 3 ? 8 : 5;
    take(x - n * 5.5, x + n * 5.5);
    put(x, 'village', 1.15, { n, tower: v.name === 'Puigcerdà', h: 80, w: n * 6 });
  }
  // the Segre: poplars & alders, heron, stork
  if (segre) {
    const xs = segre.t * Lw;
    take(xs - 10, xs + 10);
    put(xs + 15, 'heron', 1.15, { mark: mark('heron'), h: 36, mx: 8, my: 44 });
    take(xs + 8, xs + 22);
    const side = [[-24, 'poplar'], [-40, 'alder'], [-56, 'poplar'], [30, 'alder'], [46, 'poplar'], [62, 'poplar'], [-72, 'alder']];
    for (const [o, fig] of side) { const x = xs + o; if (isBusy(x - 5, x + 5)) continue; take(x - 7, x + 7); put(x, fig, fig === 'poplar' ? 0.48 : 0.4, { mark: mark(fig === 'poplar' ? 'poplar' : 'alder'), mx: 14, my: 104 }); }
  }
  // other rivers: a few alders
  for (const c of S.crossings) { if (c === segre) continue; const xs = c.t * Lw; for (const o of [-14, 14]) { const x = xs + o; if (isBusy(x - 4, x + 4)) continue; take(x - 6, x + 6); put(x, 'alder', 0.33); } }

  // classify runs along the profile in 4-unit cells
  const STEP = 4; const cells = [];
  for (let x = 2; x < Lw - 2; x += STEP) {
    const q = at(x); const sl = Math.abs(slopeAt(x));
    let z;
    if (q.h < plainTop && sl < 0.2) z = 'plain';
    else if (q.h < 1640) z = 'mont';
    else if (q.h < 2260) z = 'sub';
    else if (q.h < 2620 && sl < 0.85) z = 'alp';
    else z = 'rock';
    cells.push({ x, z, h: q.h, sl });
  }
  const runs = []; for (const c of cells) { const r = runs[runs.length - 1]; if (r && r.z === c.z) { r.x1 = c.x; r.cells.push(c); } else runs.push({ z: c.z, x0: c.x, x1: c.x, cells: [c] }); }
  const longest = (z, min = 0) => runs.filter((r) => r.z === z && r.x1 - r.x0 >= min).sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0));
  // scan the preferred run finely, then every other run of the same zone
  const freeSpot = (r, w, pref = 0.5) => {
    const cands = [];
    for (const rr of [r, ...runs.filter((q) => q !== r && q.z === r.z)]) {
      const span = rr.x1 - rr.x0 - w; if (span < 0) continue;
      for (let x = rr.x0 + w / 2; x <= rr.x1 - w / 2; x += 3) cands.push([x, (rr === r ? 0 : 1e4) + Math.abs((x - rr.x0 - w / 2) / Math.max(1, span) - pref) * 100]);
    }
    cands.sort((a, b) => a[1] - b[1]);
    for (const [x] of cands) if (!isBusy(x - w / 2, x + w / 2)) return x;
    return null;
  };

  // plain: pastures with cows & horses, wheat with haystacks
  const plains = longest('plain', 6);
  const lowMont = longest('mont', 6).filter((r) => r.cells.some((c) => c.h < 1500));
  const pastures = plains.concat(lowMont);
  const spot = (w, pref) => { for (const r of pastures) { const x = freeSpot(r, w, pref); if (x != null) return x; } return null; };
  if (pastures.length) {
    let x = spot(56, 0.3);
    if (x != null) { take(x - 30, x + 30); put(x - 18, 'cow', 0.62, { mark: mark('cow'), h: 34, w: 30, mx: 0, my: 46 }); put(x + 6, 'cow', 0.6, { v: 1, flip: true, h: 34, w: 30 }); put(x + 24, 'cow', 0.56, { h: 34, w: 30 }); put(x - 34, 'narcissus', 0.75, { mark: mark('narcissus'), h: 12, w: 8, mx: -14, my: 26 }); }
    if (!marked.has('horse')) { x = spot(40, 0.75); if (x != null) { take(x - 22, x + 22); put(x - 8, 'horse', 0.6, { mark: mark('horse'), h: 44, w: 30, mx: 2, my: 56 }); put(x + 14, 'horse', 0.56, { v: 1, flip: true, h: 44, w: 30 }); } }
    x = spot(52, 0.55);
    if (x != null) { take(x - 28, x + 28); put(x, 'wheat', 1, { w: 54, h: 14, mark: null }); put(x - 16, 'haystack', 0.62, { mark: mark('wheat'), h: 44, w: 20, mx: 0, my: 58 }); put(x + 18, 'haystack', 0.55, { h: 44, w: 20 }); put(x + 3, 'poppy', 0.75, { mark: mark('poppy'), h: 14, w: 8, mx: 4, my: 22 }); }
    if (!marked.has('stork')) { x = spot(16, 0.55); if (x != null) { take(x - 8, x + 8); put(x, 'stork', 0.9, { mark: mark('stork'), h: 34, w: 14, mx: 6, my: 44 }); } }
  }
  // montane: squirrel on a pine, roe deer, fox
  const monts = longest('mont', 10);
  if (monts.length) {
    let x = freeSpot(monts[0], 14, 0.4); if (x != null) { take(x - 7, x + 7); put(x, 'squirrelPine', 0.46, { mark: mark('pine'), h: 100, w: 30, mx: 18, my: 108 }); markers2(items, 'squirrel', mark); }
    x = freeSpot(monts[0], 22, 0.7); if (x != null) { take(x - 12, x + 12); put(x, 'roeDeer', 0.78, { mark: mark('deer'), h: 40, w: 22, mx: 6, my: 52 }); }
    const m2 = monts[1] || monts[0];
    x = freeSpot(m2, 18, 0.5); if (x != null) { take(x - 10, x + 10); put(x, 'fox', 0.8, { mark: mark('fox'), h: 16, w: 22, mx: 2, my: 28 }); }
  }
  // subalpine: capercaillie, rhododendron
  const subs = longest('sub', 20);
  if (subs.length) {
    let x = freeSpot(subs[0], 18, 0.5); if (x != null) { take(x - 10, x + 10); put(x, 'capercaillie', 1, { mark: mark('grouse'), h: 26, w: 14, mx: 2, my: 36 }); put(x + 14, 'bush', 0.9, { mark: mark('rhodo'), h: 18, w: 16, mx: 6, my: 28 }); }
  }
  // alpine: flock with shepherd & dog, marmots, gentians, edelweiss, butterfly
  const alps = longest('alp', 8);
  if (alps.length) {
    const r = alps[0];
    let x = freeSpot(r, 78, 0.5);
    if (x != null) {
      take(x - 40, x + 40);
      const sh = []; for (let i = 0; i < 9; i++) sh.push([(i - 4) * 7 + (R() - 0.5) * 4, (R() - 0.5) * 2, R() < 0.3]);
      put(x, 'flock', 0.95, { sheep: sh, mark: mark('sheep'), h: 16, w: 40, mx: -14, my: 28 });
      put(x + 38, 'shepherd', 0.95, { h: 36, w: 10 }); put(x - 38, 'dog', 0.95, { h: 12, w: 10 });
    }
    const r2 = alps[1] || r;
    x = freeSpot(r2, 34, 0.35);
    if (x != null) { take(x - 18, x + 18); put(x - 8, 'marmot', 1.2, { mark: mark('marmot'), h: 16, w: 8, mx: 0, my: 26 }); put(x + 6, 'marmot', 1.1, { v: 1, flip: true, h: 10, w: 10 }); put(x + 16, 'rock', 1, { w: 16, rh: 9, h: 9 }); items.push({ burrow: true, x: X((x - 2) / Lw, 0), y: Y(frontAt((x - 2) / Lw), 0) }); }
    x = freeSpot(r, 12, 0.15); if (x != null) { take(x - 6, x + 6); put(x, 'gentian', 0.8, { mark: mark('gentian'), h: 12, w: 8, mx: 0, my: 22 }); }
    x = freeSpot(r2, 12, 0.85); if (x != null) { take(x - 6, x + 6); put(x, 'edelweiss', 0.8, { mark: mark('edelweiss'), h: 12, w: 8, mx: 0, my: 22 }); }
    const q = at(((r.x0 + r.x1) / 2) + 20); items.push({ x: q.X, y: q.Y - 26, s: 1.1, fig: 'butterfly', seed: 3, h: 6, w: 6, mark: mark('butterfly'), mx: 6, my: 8 });
  }
  // rock: chamois on steep high ground
  const rocks = longest('rock', 8).concat(longest('alp', 8));
  if (rocks.length) {
    const r = rocks[0]; const x = freeSpot(r, 16, 0.5);
    if (x != null) { take(x - 9, x + 9); put(x + 10, 'rock', 1.3, { w: 22, rh: 12, h: 12 }); put(x - 2, 'chamois', 0.85, { mark: mark('chamois'), h: 36, w: 18, mx: 8, my: 46, dy: -5 }); }
  }
  // fill the rest: belts of trees / grass / rocks / snow
  for (const c of cells) {
    if (isBusy(c.x - 2, c.x + 2)) {
      if (c.z === 'plain' || c.z === 'alp') put(c.x, 'grass', 1, { w: STEP + 1, col: c.z === 'alp' ? '#8fae52' : '#6f9e44', h: 6, w2: 1 });
      continue;
    }
    const r = R();
    if (c.z === 'plain') {
      put(c.x, 'grass', 1, { w: STEP + 1.5, col: '#6f9e44', h: 6, flowers: ['#f6f1dc', '#f0d24a', '#d9463a'] });
      if (r < 0.06) put(c.x, 'oak', 0.3, { h: 100, w: 30 });
    } else if (c.z === 'mont') {
      if (r < 0.42) { const fig = c.h < 1420 && R() < 0.5 ? 'oak' : R() < 0.85 ? 'scotsPine' : 'birch'; put(c.x, fig, 0.36 + R() * 0.1, { flip: R() < 0.5, mark: fig === 'oak' ? mark('oak') : null, mx: 16, my: 104 }); }
      else put(c.x, 'grass', 1, { w: STEP + 1, col: '#5d8f40', h: 6 });
    } else if (c.z === 'sub') {
      if (r < 0.5) { const fig = c.h > 1950 || R() < 0.35 ? 'mountainPine' : 'fir'; put(c.x, fig, 0.34 + R() * 0.1, { mark: mark(fig === 'fir' ? 'fir' : 'mpine'), mx: 12, my: 108 }); }
      else if (r < 0.6) put(c.x, 'bush', 0.7, { h: 18, w: 16 });
      else if (r < 0.66) put(c.x, 'bilberry', 0.9, { h: 10, w: 10 });
    } else if (c.z === 'alp') {
      put(c.x, 'grass', 1, { w: STEP + 1.5, col: '#8fae52', h: 6, flowers: ['#3a5ed0', '#f4f2ea', '#e9c43a', '#c85aa0'] });
      if (r < 0.05) put(c.x, 'rock', 1, { w: 10, rh: 6, h: 6 });
    } else {
      if (r < 0.22) put(c.x, 'rock', 1, { w: 10 + R() * 10, rh: 5 + R() * 6, h: 10 });
    }
  }
  // draw order: small ground stuff first, then figures
  const order = (f) => (f.fig === 'grass' ? 0 : f.fig === 'wheat' ? 1 : f.burrow ? -1 : /poplar|alder|oak|scotsPine|mountainPine|fir|birch|squirrelPine/.test(f.fig) ? 2 : 3);
  items.sort((a, b) => order(a) - order(b));
  return { items: items.filter((f) => !f.burrow), burrows: items.filter((f) => f.burrow) };
}
function drawBurrow(g, x, y, p) {
  const T = tint(0);
  g.save();
  g.beginPath(); g.moveTo(x - 3, y + 1); g.bezierCurveTo(x - 6, y + 12, x + 2, y + 18, x + 12, y + 22); g.bezierCurveTo(x + 16, y + 24, x + 16, y + 30, x + 10, y + 31);
  g.strokeStyle = '#3e2e26'; g.lineWidth = 5.5; g.lineCap = 'round'; g.stroke();
  g.beginPath(); g.ellipse(x + 6, y + 30, 13, 7, 0, 0, 6.283); g.fillStyle = '#3e2e26'; g.fill();
  g.beginPath(); g.ellipse(x + 6, y + 31, 11, 5.4, 0, 0, 6.283); g.fillStyle = '#c9a874'; g.fill();
  // two curled sleeping marmots
  for (const [ox, k] of [[1, 1], [11, -1]]) { g.beginPath(); g.ellipse(x + ox, y + 30.5, 4.6, 3.2, 0, 0, 6.283); g.fillStyle = '#9a7650'; g.fill(); g.beginPath(); g.ellipse(x + ox + k * 2.6, y + 29.6, 2, 1.7, 0, 0, 6.283); g.fillStyle = '#7a5a3c'; g.fill(); }
  if (p > 1) { g.fillStyle = '#4a3a2a'; g.font = 'italic 4px serif'; g.fillText('z', x + 18, y + 25); g.fillText('z', x + 21, y + 22); }
  g.restore();
}
function markers2(items, sp, mark) { const it = items[items.length - 1]; it.mark2 = mark(sp); }

function labelBox(l) {
  const w = l.text.length * l.size * 0.52 + 8;
  if (l.kind === 'peak') return { x0: l.x - w / 2, x1: l.x + w / 2, y0: l.y - 8 - l.size * (l.sub ? 2.15 : 1.1), y1: l.y - 2 };
  return { x0: l.x - w / 2, x1: l.x + w / 2, y0: l.y - l.size, y1: l.y + l.size * 0.25 };
}
function drawLabel(g, l) {
  const T = tint(l.hz ?? 0, '#efe3c4');
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  if (l.kind === 'peak') {
    g.beginPath(); g.moveTo(l.ax, l.ay); g.lineTo(l.ax - 4, l.ay - 7); g.lineTo(l.ax + 4, l.ay - 7); g.closePath(); g.fillStyle = T.c('#8a3a2a'); g.fill();
    g.font = `600 ${l.size}px ${FONTS.sans}`; halo(g, l.text, l.x, l.y - 8, T.c('#2c2420'), l.size);
    if (l.sub) { g.font = `italic ${l.size * 0.8}px ${FONTS.serif}`; halo(g, l.sub, l.x, l.y - 8 - l.size * 1.05, T.c('#5a4a40'), l.size); }
  } else if (l.kind === 'river') {
    g.font = `italic ${l.size}px ${FONTS.serif}`; g.fillStyle = '#2f6f9a'; g.fillText(l.text, l.x, l.y);
  } else {
    if (l.ax != null) { g.beginPath(); g.moveTo(l.x, l.y + 3); g.lineTo(l.ax, l.ay); g.strokeStyle = T.c('#5a4a40', 0.7); g.lineWidth = 0.8; g.stroke(); }
    g.font = `${l.bold ? '600 ' : ''}italic ${l.size}px ${FONTS.serif}`; halo(g, l.text, l.x, l.y, T.c(INK), l.size);
  }
}
function halo(g, text, x, y, col, size) {
  g.strokeStyle = 'rgba(248,240,214,0.85)'; g.lineWidth = Math.max(2, size * 0.22); g.strokeText(text, x, y);
  g.fillStyle = col; g.fillText(text, x, y);
}
export function drawMarker(g, x, y, n, ax, ay, hl = false) {
  if (ax != null) { g.beginPath(); g.moveTo(x, y); g.lineTo(ax, ay); g.strokeStyle = 'rgba(58,44,36,0.75)'; g.lineWidth = 0.9; g.stroke(); }
  g.beginPath(); g.arc(x, y, 9, 0, 6.283); g.fillStyle = hl ? '#a8342a' : '#fbf6e6'; g.fill();
  g.lineWidth = 1.4; g.strokeStyle = hl ? '#fbf6e6' : INK; g.stroke();
  g.fillStyle = hl ? '#fff' : INK; g.font = `700 ${n > 9 ? 10 : 11.5}px ${FONTS.sans}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), x, y + 0.5);
  g.textBaseline = 'alphabetic';
}

function drawFrontFace(g, p, rect, { S, NF, fx, fy, X, Y, yBase, basin, sec, segre, vs }) {
  const i0 = Math.max(0, Math.floor(((rect.x0 - fx(0)) / (fx(NF) - fx(0))) * NF) - 4);
  const i1 = Math.min(NF, Math.ceil(((rect.x1 - fx(0)) / (fx(NF) - fx(0))) * NF) + 4);
  const face = () => { g.beginPath(); g.moveTo(fx(i0), yBase); for (let i = i0; i <= i1; i++) g.lineTo(fx(i), fy(i)); g.lineTo(fx(i1), yBase); g.closePath(); };
  face();
  g.fillStyle = '#a59cab'; g.fill(); // schist base
  g.save(); face(); g.clip();
  const R = rng(55);
  const xL = fx(0), xR = fx(NF), segX = segre ? fx(Math.round(segre.t * NF)) : (xL + xR) / 2;
  // schist foliation
  g.strokeStyle = 'rgba(80,70,96,0.35)'; g.lineWidth = 1;
  for (let y = yBase + 20; y > fy(0) - 400; y -= 9) { g.beginPath(); g.moveTo(Math.max(rect.x0, xL) - 10, y); for (let x = Math.max(rect.x0, xL) - 10; x < Math.min(rect.x1, xR) + 10; x += 24) g.lineTo(x, y - (x - xL) * 0.22 + Math.sin(x * 0.05 + y) * 2.5); g.stroke(); }
  // granite: right part beyond basin
  const gx0 = fx(basin.b) + 30;
  g.beginPath(); g.moveTo(gx0, fy(basin.b) - 10); g.bezierCurveTo(gx0 + 30, yBase - 60, gx0 - 20, yBase - 20, gx0 + 10, yBase + 4); g.lineTo(xR + 4, yBase + 4); g.lineTo(xR + 4, fy(NF) - 300); g.lineTo(gx0 + 200, fy(NF) - 300); g.closePath();
  g.fillStyle = '#d4b7ab'; g.fill();
  g.save(); g.clip();
  if (p > 0.35) {
    for (let x = Math.max(gx0 - 20, rect.x0 - 5); x < Math.min(xR, rect.x1 + 5); x += 5.5) for (let y = Math.max(rect.y0 - 5, fy(NF) - 300); y < Math.min(yBase, rect.y1 + 5); y += 5.5) {
      const h = hash(x * 3, y * 7, 3); if (h < 0.62) continue;
      g.fillStyle = h > 0.9 ? 'rgba(70,60,70,0.5)' : h > 0.76 ? 'rgba(246,234,228,0.85)' : 'rgba(176,130,120,0.5)';
      g.beginPath(); g.ellipse(x + hash(x, y, 1) * 4, y + hash(y, x, 2) * 4, 0.6 + h * 0.7, 0.5 + h * 0.4, h * 6, 0, 6.283); g.fill();
    }
  }
  g.strokeStyle = 'rgba(120,90,90,0.35)'; g.lineWidth = 1;
  for (let k = 1; k < 8; k++) { g.beginPath(); for (let i = basin.b; i <= NF; i += 6) { const yy = fy(i) + k * 16; (i === basin.b ? g.moveTo : g.lineTo).call(g, fx(i), yy); } g.stroke(); }
  g.restore();
  // limestone cap on the left (Cadí / Moixeró)
  if (sec.leftCap) {
    const iEnd = Math.round(NF * 0.2);
    g.beginPath(); g.moveTo(fx(0) - 4, fy(0)); for (let i = 0; i <= iEnd; i++) g.lineTo(fx(i), fy(i));
    for (let i = iEnd; i >= 0; i--) { const u = i / iEnd; g.lineTo(fx(i), fy(i) + 3 + 55 * Math.pow(1 - u, 0.8)); }
    g.closePath(); g.fillStyle = '#ddd5c2'; g.fill();
    g.save(); g.clip();
    for (let k = 0; k < 40; k++) { g.beginPath(); g.moveTo(fx(0) - 10, fy(0) + k * 6 - 4); g.lineTo(fx(iEnd) + 10, fy(0) + k * 6 + 30); g.strokeStyle = k % 3 ? 'rgba(150,140,120,0.45)' : 'rgba(200,188,160,0.9)'; g.lineWidth = k % 3 ? 0.9 : 3; g.stroke(); }
    g.restore();
  }
  // sediment basin (Neogene fill of the Cerdanya graben)
  {
    const a = basin.a, b = basin.b; const span = Math.max(1, b - a);
    const bot = (i) => { const u = (i - a) / span; return fy(i) + Math.min(yBase - fy(i) - 6, 12 + 110 * Math.pow(Math.max(0, Math.sin(u * Math.PI)), 0.6)); };
    g.beginPath(); g.moveTo(fx(a) - 20, fy(a)); for (let i = a; i <= b; i++) g.lineTo(fx(i), fy(i)); g.lineTo(fx(b) + 20, fy(b));
    for (let i = b; i >= a; i--) g.lineTo(fx(i), bot(i)); g.closePath();
    g.fillStyle = '#dcc590'; g.fill();
    g.save(); g.clip();
    for (let k = 1; k < 9; k++) { g.beginPath(); for (let i = a; i <= b; i += 4) { const yy = fy(i) + (bot(i) - fy(i)) * (k / 9); (i === a ? g.moveTo : g.lineTo).call(g, fx(i), yy); } g.strokeStyle = k % 2 ? 'rgba(170,130,80,0.45)' : 'rgba(240,222,170,0.8)'; g.lineWidth = k % 2 ? 1 : 2.5; g.stroke(); }
    if (p > 0.35) for (let x = Math.max(fx(a), rect.x0 - 4); x < Math.min(fx(b), rect.x1 + 4); x += 4) for (let y = Math.max(rect.y0 - 4, fy(a) - 120); y < Math.min(yBase, rect.y1 + 4); y += 4) {
      const h = hash(x * 5, y * 3, 9); if (h < 0.86) continue;
      g.beginPath(); g.ellipse(x + h * 3, y + hash(x, y, 4) * 3, 1.3 + h, 0.9 + h * 0.6, h * 3, 0, 6.283); g.fillStyle = h > 0.95 ? '#a08a6a' : '#c2a676'; g.fill();
    }
    g.restore();
  }
  // soil: subsoil + dark topsoil along the surface (thin on rock/snow)
  g.lineJoin = 'round';
  const band = (off, w, col) => { g.beginPath(); for (let i = i0; i <= i1; i++) { const h = S.front[i]; const k = h > 2600 ? 0.35 : 1; (i === i0 ? g.moveTo : g.lineTo).call(g, fx(i), fy(i) + off * k); } g.strokeStyle = col; g.lineWidth = w; g.stroke(); };
  band(7, 9, '#a07a50'); band(2.5, 5.5, '#5e4433'); band(0.4, 1.5, '#3e2e24');
  // roots & stones in the soil
  if (p > 0.5) {
    g.strokeStyle = 'rgba(70,50,36,0.6)'; g.lineWidth = 0.7;
    for (let i = i0; i < i1; i += 3) { if (hash(i, 3, 1) < 0.6) continue; const x = fx(i), y = fy(i); g.beginPath(); g.moveTo(x, y + 2); g.quadraticCurveTo(x + 3, y + 7, x + 1 + hash(i, 4) * 6, y + 11); g.stroke(); }
  }
  // river lens at the Segre with a trout
  if (segre) {
    const i = Math.round(segre.t * NF); const x = fx(i);
    let iy = fy(i); for (let q = -8; q <= 8; q++) iy = Math.max(iy, fy(Math.max(0, Math.min(NF, i + q))));
    const wy = iy - 1;
    g.beginPath(); g.ellipse(x, wy, 18, 10, 0, 0, Math.PI); g.closePath();
    const gr = g.createLinearGradient(0, wy, 0, wy + 10); gr.addColorStop(0, '#7cc0dc'); gr.addColorStop(1, '#3f86b0');
    g.fillStyle = gr; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 0.8; g.beginPath(); g.moveTo(x - 12, wy + 2.5); g.lineTo(x - 4, wy + 2.5); g.moveTo(x + 2, wy + 4.5); g.lineTo(x + 10, wy + 4.5); g.stroke();
    g.save(); g.translate(x + 2, wy + 6); g.scale(0.62, 0.62); F.trout(g, tint(0), rng(1)); g.restore();
    g.strokeStyle = INK; g.lineWidth = 0.9; g.beginPath(); g.ellipse(x, wy, 18, 10, 0, 0, Math.PI); g.stroke();
  }
  // gentle depth shading toward the base
  const sg = g.createLinearGradient(0, yBase - 260, 0, yBase);
  sg.addColorStop(0, 'rgba(60,50,90,0)'); sg.addColorStop(1, 'rgba(60,50,90,0.22)');
  g.fillStyle = sg; g.fillRect(rect.x0 - 2, yBase - 262, rect.x1 - rect.x0 + 4, 264);
  g.restore();
  // outline
  face(); g.strokeStyle = INK; g.lineWidth = 1.3; g.stroke();
}

function drawScaleAndBelts(g, { P, X, Y, x0, Lw, depth, dxk, yBase, S, sec }) {
  g.save();
  // altitude scale (left)
  const sx = x0 - 34;
  g.strokeStyle = INK; g.lineWidth = 1.4; g.beginPath(); g.moveTo(sx, Y(400, 0)); g.lineTo(sx, Y(3000, 0)); g.stroke();
  for (let m = 500; m <= 3000; m += 100) {
    const y = Y(m, 0); const big = m % 500 === 0;
    g.beginPath(); g.moveTo(sx - (big ? 10 : 4), y); g.lineTo(sx, y); g.lineWidth = big ? 1.4 : 0.8; g.stroke();
    if (big) { g.font = `600 17px ${FONTS.sans}`; g.textAlign = 'right'; g.fillStyle = INK; g.fillText(fmtM(m), sx - 14, y + 6); }
  }
  g.font = `italic 15px ${FONTS.serif}`; g.textAlign = 'center'; g.fillStyle = INK; g.fillText('metres', sx - 34, Y(3000, 0) - 22);
  // dashed guide lines into the face
  g.setLineDash([3, 5]); g.strokeStyle = 'rgba(58,44,36,0.28)'; g.lineWidth = 0.8;
  for (let m = 1000; m <= 3000; m += 500) { g.beginPath(); g.moveTo(sx, Y(m, 0)); g.lineTo(x0 - 2, Y(m, 0)); g.stroke(); }
  g.setLineDash([]);
  // belts (right)
  const bx = X(1, depth) + 24;
  const belts = [
    { a: 2300, b: 3000, n: 'ESTATGE ALPÍ', c: '#c9cf8a', sub: 'prats i roca' },
    { a: 1600, b: 2300, n: 'ESTATGE SUBALPÍ', c: '#3f7560', sub: 'pi negre i avet' },
    { a: 1000, b: 1600, n: 'ESTATGE MONTÀ', c: '#7fae5a', sub: 'pi roig, roures, conreus' },
  ];
  for (const b of belts) {
    const ya = Y(b.b, 0), yb = Y(b.a, 0);
    g.fillStyle = b.c; g.fillRect(bx, ya + 1.5, 12, yb - ya - 3);
    g.strokeStyle = INK; g.lineWidth = 1; g.strokeRect(bx, ya + 1.5, 12, yb - ya - 3);
    const cy = (ya + yb) / 2; const w = 168, h = 30, rx = bx + 22;
    ribbon(g, rx, cy - h / 2, w, h);
    g.font = `700 14.5px ${FONTS.sans}`; g.textAlign = 'center'; g.fillStyle = '#7a2a20';
    spaced(g, b.n, rx + w / 2, cy + 5, 1.6);
    g.font = `italic 14px ${FONTS.serif}`; g.fillStyle = INK; g.fillText(b.sub, rx + w / 2, cy + h / 2 + 17);
    g.font = `13px ${FONTS.sans}`; g.fillStyle = '#5a4a40'; g.fillText(`${fmtM(b.a)} – ${fmtM(b.b)} m`, rx + w / 2, cy - h / 2 - 7);
  }
  // under the block: orientation, scale bar, geology key
  const yb = yBase + 28;
  g.font = `700 16px ${FONTS.sans}`; g.fillStyle = INK; g.textAlign = 'left'; spaced(g, sec.ends?.[0] ?? 'SUD', X(0, 0), yb, 2, 'left');
  g.textAlign = 'right'; spaced(g, sec.ends?.[1] ?? 'NORD', X(1, 0), yb, 2, 'right');
  // scale bar 0-5 km
  const kmW = Lw / S.lengthKm; const sbx = X(0.5, 0) - kmW * 2.5;
  for (let k = 0; k < 5; k++) { g.fillStyle = k % 2 ? '#f6efd8' : INK; g.fillRect(sbx + k * kmW, yb - 8, kmW, 6); }
  g.strokeStyle = INK; g.lineWidth = 1; g.strokeRect(sbx, yb - 8, kmW * 5, 6);
  g.font = `13px ${FONTS.sans}`; g.fillStyle = INK; g.textAlign = 'center';
  g.fillText('0', sbx, yb + 10); g.fillText('5 km', sbx + kmW * 5, yb + 10);
  g.font = `italic 14px ${FONTS.serif}`; g.fillText('altures exagerades tres vegades', sbx + kmW * 2.5, yb + 28);
  // geology key
  const keys = [['#5e4433', 'Terra vegetal'], ['#dcc590', 'Argiles, sorres i graves'], ['#a59cab', 'Pissarres i esquists'], ['#ddd5c2', 'Calcàries'], ['#d4b7ab', 'Granit']];
  let kx = P.x0 + 150; const ky = P.y1 - 22;
  g.font = `italic 15px ${FONTS.serif}`; g.textAlign = 'left';
  for (const [c, n] of keys) {
    g.fillStyle = c; g.fillRect(kx, ky - 13, 30, 17); g.strokeStyle = INK; g.lineWidth = 1; g.strokeRect(kx, ky - 13, 30, 17);
    g.fillStyle = INK; g.fillText(n, kx + 38, ky); kx += 38 + g.measureText(n).width + 34;
  }
  g.restore();
}
function ribbon(g, x, y, w, h) {
  const n = 12;
  g.fillStyle = '#c9b48a';
  g.beginPath(); g.moveTo(x - n, y + 5); g.lineTo(x + 8, y + 5); g.lineTo(x + 8, y + h + 5); g.lineTo(x - n, y + h + 5); g.lineTo(x - n + 7, y + h / 2 + 5); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(x + w + n, y + 5); g.lineTo(x + w - 8, y + 5); g.lineTo(x + w - 8, y + h + 5); g.lineTo(x + w + n, y + h + 5); g.lineTo(x + w + n - 7, y + h / 2 + 5); g.closePath(); g.fill();
  g.fillStyle = '#f4ead0'; g.fillRect(x, y, w, h);
  g.strokeStyle = '#7a2a20'; g.lineWidth = 1; g.strokeRect(x + 3, y + 3, w - 6, h - 6);
  g.strokeStyle = INK; g.lineWidth = 1.1; g.strokeRect(x, y, w, h);
}
export function spaced(g, text, x, y, sp, align) {
  if ('letterSpacing' in g) { const a = g.textAlign; g.letterSpacing = sp + 'px'; if (align) g.textAlign = align; g.fillText(text, x + (g.textAlign === 'center' ? sp / 2 : 0), y); g.letterSpacing = '0px'; g.textAlign = a; return; }
  g.fillText(text, x, y);
}
