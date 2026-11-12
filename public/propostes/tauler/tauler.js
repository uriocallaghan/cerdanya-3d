// «Tauler» — the Cerdanya as a board of illustrated hexagonal tiles.
// One static SVG document, generated here from board.json. Navigation never touches the tiles:
// while a finger moves, the whole <svg> element is moved with a CSS transform (compositor only);
// when the gesture ends the viewBox is rewritten so the browser re-rasterises the vectors crisp.
import { K, HW, COLW, ROWH, DZ, BASE, HEX, EDGE, TYPES, VARIANTS, FLAT, buildDefs, villagePiece, loneTree, loneRock, plaque, compass, sun, rng } from './art.js';

const NS = 'http://www.w3.org/2000/svg';
const stage = document.getElementById('stage');
const svg = document.getElementById('board');
const card = document.getElementById('card');
const n = (v) => Math.round(v * 100) / 100;
const hash = (a, b = 0) => { let h = (a * 374761393 + b * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const metres = (m) => String(Math.round(m)).replace(/\B(?=(\d{3})+$)/g, '.');

const T0 = performance.now();
const data = await (await fetch('./board.json')).json();

const DEFS = buildDefs();            // must come first: it also fills VARIANTS / FLAT

// ------------------------------------------------------------------ the pieces
const H = data.hexes.map(([c, r, t, l, e], i) => ({ i, c, r, t, l, e, x: COLW * (c + 0.5 * (r & 1)), y: ROWH * r, lift: l * DZ, ins: [], out: -2, rw: 0, place: null }));
const at = new Map(H.map((h) => [h.r * 1000 + h.c, h]));
const NB = [[[1, 0], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1]], [[1, 0], [1, 1], [0, 1], [-1, 0], [0, -1], [1, -1]]];
const nb = (h, d) => at.get((h.r + NB[h.r & 1][d][1]) * 1000 + h.c + NB[h.r & 1][d][0]);
data.places.forEach((p, j) => { p.j = j; H[p.h].place = p; });
for (const [i, dir, w] of data.rivers) { const h = H[i]; h.out = dir; h.rw = w; }
for (const h of H) if (h.out >= 0) { const d = nb(h, h.out); if (d) { d.ins.push({ dir: (h.out + 3) % 6, w: h.rw, from: h }); if (d.out === -2) { d.out = -1; d.rw = h.rw; } } }

const RW = [0, 1.5, 2.4, 3.5];
// inward normals of the six edges (E, SE, SW, W, NW, NE): a river crosses an edge square to it, so the
// ribbons of two neighbouring pieces meet flush
const EN = EDGE.map(([x, y], i) => { if (i % 3 === 0) return [-Math.sign(x), 0]; const nx = -Math.sign(x) * 5 * K, ny = -Math.sign(y) * HW, l = Math.hypot(nx, ny); return [nx / l, ny / l]; });
// the curves of the river inside one piece: [p0, c0, c1, p1, width]; `push` bends them to one side
function riverCurves(h, push) {
  const out = [], D = 4.4, jx = (hash(h.c, h.r + 50) - 0.5) * 2.2 + push[0], jy = (hash(h.c + 50, h.r) - 0.5) * 2 + push[1];
  const ex = h.out >= 0 ? EDGE[h.out] : null, mid = [jx, jy];
  const c1 = ex ? [ex[0] + EN[h.out][0] * D + jx, ex[1] + EN[h.out][1] * D + jy] : mid, end = ex || mid;
  if (!h.ins.length) out.push([mid, mid, c1, end, h.rw]);
  for (const q of h.ins) { const e = EDGE[q.dir], nn = EN[q.dir]; out.push([e, [e[0] + nn[0] * D + jx, e[1] + nn[1] * D + jy], c1, end, Math.min(q.w, h.rw)]); }
  return out;
}
function riverMarkup(h, curves) {
  const byW = new Map(); let caps = '';
  for (const [p0, c0, c1, p1, w] of curves) byW.set(w, (byW.get(w) || '') + `M${n(p0[0])},${n(p0[1])}C${n(c0[0])},${n(c0[1])} ${n(c1[0])},${n(c1[1])} ${n(p1[0])},${n(p1[1])}`);
  const dotAt = (p) => `<circle cx="${n(p[0])}" cy="${n(p[1])}" r="${n(RW[h.rw] / 2 + 0.2)}" fill="#69b9ee" stroke="#2f78b8" stroke-width=".45"/>`;
  if (!h.ins.length) caps += dotAt(curves[0][0]);
  if (h.out < 0) caps += dotAt(curves[0][3]);
  let a = '', b = '', main = '';
  for (const [w, d] of [...byW].sort((p, q) => p[0] - q[0])) {
    a += `<path d="${d}" stroke="#2f78b8" stroke-width="${RW[w] + 0.9}"/>`;
    b += `<path d="${d}" stroke="#69b9ee" stroke-width="${RW[w]}" stroke-linecap="round"/>`;
    main = d;
  }
  return `<g fill="none">${a}${caps}${b}<path d="M${main.split('M')[1]}" class="d" stroke="#d9f0ff" stroke-width="${h.rw > 1 ? 0.6 : 0.4}" stroke-dasharray="1.4 2.6" stroke-linecap="round" opacity=".9"/></g>`;
}
const fall = (x, y, drop, w) => `<g fill="none"><path d="M${n(x)},${n(y - 0.2)}v${n(drop + 0.4)}" stroke="#2f78b8" stroke-width="${RW[w] + 0.9}"/><path d="M${n(x)},${n(y - 0.2)}v${n(drop + 0.4)}" stroke="#bfe4fb" stroke-width="${RW[w]}"/><path d="M${n(x - RW[w] * 0.2)},${n(y)}v${n(drop)}M${n(x + RW[w] * 0.25)},${n(y + 0.4)}v${n(drop - 0.6)}" stroke="#ffffff" stroke-width=".35" stroke-dasharray="1.2 .9"/></g>`;
const riverDist = (curves, x, y) => {
  let best = 1e9;
  for (const [p0, c0, c1, p1] of curves) for (let t = 0; t <= 1.001; t += 0.1) {
    const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    best = Math.min(best, Math.hypot(a * p0[0] + b * c0[0] + c * c1[0] + d * p1[0] - x, (a * p0[1] + b * c0[1] + c * c1[1] + d * p1[1] - y) / K));
  }
  return best;
};

function hexMarkup(h, overlays) {
  const T = h.place ? 12 : h.t, sw = nb(h, 2), se = nb(h, 1), w = nb(h, 3), nw = nb(h, 4);
  const edge = !sw || !se;
  const k = edge ? h.l : Math.max(0, h.l - Math.min(sw.l, se.l));
  h.k = k; h.T = T;
  let s = `<g data-i="${h.i}" transform="translate(${n(h.x)} ${n(h.y - h.lift)})">`;
  if (edge) s += `<use href="#bs" y="${n(h.lift)}"/>`;
  if (k > 0) s += `<use href="#w${k}" class="w${T}"/>`;
  const river = h.out > -2 && h.t !== 11;
  const rnd = hash(h.c, h.r), pick = (list) => list[(rnd * list.length) | 0];
  let push = [0, 0], off = [0, 0];
  if (river && h.place) {
    // the river keeps to one side of the tile and the houses to the other
    const a = h.out >= 0 ? EDGE[h.out] : [0, 0], b = h.ins.length ? EDGE[h.ins[0].dir] : [0, 0];
    let px = -(a[1] - b[1]), py = a[0] - b[0]; const L = Math.hypot(px, py) || 1; px /= L; py /= L; if (py > 0) { px = -px; py = -py; }
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, far = Math.hypot(mx, my / K);     // a straight crossing needs the biggest push
    push = [px * (3.6 - far * 0.35), py * (3.6 - far * 0.35) * K];
    off = [-px * 2.6, -py * 2.6 * K + 0.8];
  }
  const curves = river ? riverCurves(h, push) : null;
  if (h.place) {
    s += `<use href="#t12_${(rnd * VARIANTS[12]) | 0}"/>`;
    if (river) s += riverMarkup(h, curves);
    if (h.t === 5 || h.t === 6) s += loneTree('fir', -5.6, -1.2, 0.7) + loneTree(h.t === 5 ? 'fir' : 'tree', 5.4, -1.6, 0.72);
    s += villagePiece(h.place, 7 + h.i, off[0], off[1], river ? 0.82 : 1);
  } else if (!river) {
    s += `<use href="#t${T}_${T === 9 && h.l >= 5 ? (rnd * 4) | 0 : (rnd * VARIANTS[T]) | 0}"/>`;       // the highest rock is always a summit
  } else {
    const base = T === 7 ? 0 : T;
    if (FLAT[base] && FLAT[base].length) s += `<use href="#t${base}_${pick(FLAT[base])}"/>` + riverMarkup(h, curves);
    else {
      s += `<use href="#f${T}"/>` + riverMarkup(h, curves);
      const r = rng(900 + h.i), spots = [[-5, -2.2], [0, -4.2], [5, -2], [-3, 1.2], [3, 1.6], [-5.6, 2.6], [0, 5.4], [5.6, 3]];
      const things = [];
      for (const [x0, y0] of spots) {
        const x = x0 + (r() - 0.5) * 1.6, y = y0 * K + 1.2 + (r() - 0.5);
        if (riverDist(curves, x, y - 0.4) < RW[h.rw] / 2 + 2.3) continue;
        things.push([x, y, r()]);
      }
      things.sort((p, q) => p[1] - q[1]);
      for (const [x, y, q] of things) s += T === 5 ? loneTree('fir', x, y, 0.78 + q * 0.25) : T === 6 ? loneTree(q > 0.4 ? 'tree' : 'fir', x, y, 0.8 + q * 0.25, q > 0.7 ? 1 : 0) : q > 0.45 ? loneRock(x, y, 0.7 + q * 0.5) : '';
    }
  }
  // shadows thrown by taller neighbours to the west and north-west
  if (T !== 9 && T !== 10) {
    if (w && w.l > h.l) s += `<use href="#cw${w.l - h.l > 1 ? 2 : 1}"/>`;
    if (nw && nw.l > h.l) s += `<use href="#cn${nw.l - h.l > 1 ? 2 : 1}"/>`;
  }
  // waterfalls where the river steps down to a lower piece
  if (river && h.out >= 0) {
    const d = nb(h, h.out);
    if (d && d.l < h.l) {
      const drop = h.lift - d.lift, e = EDGE[h.out];
      if (h.out === 1 || h.out === 2) s += fall(e[0], e[1], drop, h.rw);
      else if (h.out === 0 || h.out === 3) overlays.push(fall(h.x + e[0], h.y - h.lift, drop, h.rw));
    }
  }
  return s + '</g>';
}

// ------------------------------------------------------------------ build the document
let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
for (const h of H) { x0 = Math.min(x0, h.x - HW); x1 = Math.max(x1, h.x + HW); y0 = Math.min(y0, h.y - h.lift - 10 * K - (h.t >= 9 ? 6 : 0)); y1 = Math.max(y1, h.y + 10 * K + BASE); }
const B = { x0, x1, y0, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };

{
  const css = TYPES.map((T, t) => `.w${t}{fill:${T.wall};stroke:${T.wline}}`).join('');
  let board = '', shadow = '';
  let row = -1, overlays = [];
  for (const h of H) {
    if (h.r !== row) { board += overlays.join(''); overlays = []; row = h.r; }
    board += hexMarkup(h, overlays);
    if (!nb(h, 0) || !nb(h, 1) || !nb(h, 2) || !nb(h, 3)) shadow += 'M' + HEX.map(([x, y]) => `${n(h.x + x + 9)},${n(h.y + y + BASE + 12)}`).join('L') + 'Z';
  }
  board += overlays.join('');
  const pad = 2600;
  svg.innerHTML = `<defs><style>${css}</style>
    <linearGradient id="sky" gradientUnits="userSpaceOnUse" x1="0" y1="${n(B.y0 - 520)}" x2="0" y2="${n(B.y1 + 520)}"><stop offset="0" stop-color="#3a86dd"/><stop offset=".45" stop-color="#55a2ea"/><stop offset="1" stop-color="#9bd0f4"/></linearGradient>
    <pattern id="paper" patternUnits="userSpaceOnUse" width="160" height="160"><image href="./paper.png" width="160" height="160"/></pattern>
    ${DEFS}</defs>
    <rect x="${n(B.x0 - pad)}" y="${n(B.y0 - pad)}" width="${n(B.w + 2 * pad)}" height="${n(B.h + 2 * pad)}" fill="url(#sky)"/>
    <g id="clouds"></g>
    <path d="${shadow}" fill="#27408f" opacity=".3"/>
    <g id="hexes">${board}</g>
    <g id="deco"></g>
    <g id="labels"></g>
    <rect id="grain" x="${n(B.x0 - pad)}" y="${n(B.y0 - pad)}" width="${n(B.w + 2 * pad)}" height="${n(B.h + 2 * pad)}" fill="url(#paper)" pointer-events="none"/>`;
}
const gHex = new Array(H.length);
for (const g of svg.querySelectorAll('#hexes > g[data-i]')) gHex[+g.dataset.i] = g;
const gLabels = svg.querySelector('#labels'), gDeco = svg.querySelector('#deco'), gClouds = svg.querySelector('#clouds'), paper = svg.querySelector('#paper');

// ------------------------------------------------------------------ labels: small banners, constant size on screen
const FONT = [0, 10.5, 11, 12.5, 14];
const labels = data.places.map((p) => {
  const h = H[p.h], fs = FONT[p.pr];
  const g = document.createElementNS(NS, 'g'); g.setAttribute('class', `lb p${p.pr}`); g.dataset.p = p.j;
  g.innerHTML = `<path class="bn"/><text y="${n(fs * 0.34)}" font-size="${fs}" text-anchor="middle">${p.name.replace(/&/g, '&amp;')}</text>`;
  gLabels.appendChild(g);
  return { p, h, g, fs, w: 0, hh: fs + 5, shown: false };
});
for (const L of labels) {
  L.w = L.g.lastChild.getComputedTextLength() || L.p.name.length * L.fs * 0.5;
  const a = L.w / 2 + 7, b = L.hh / 2, nt = 3.2;
  L.g.firstChild.setAttribute('d', `M${n(-a)},${-b}H${n(a)}L${n(a - nt)},0L${n(a)},${b}H${n(-a)}L${n(-a + nt)},0Z`);
}
labels.sort((a, b) => b.p.pr - a.p.pr || (b.p.kind === 'village') - (a.p.kind === 'village') || a.p.j - b.p.j);

const RISE = [0, 5.2, 9.6, 11.2, 13.4];      // how far above the tile centre the roofs of a place reach
function layoutLabels(z) {
  const hexPx = COLW * z, placed = [];
  const f = Math.min(1.08, Math.max(0.8, 0.8 + (hexPx - 7) / 60));   // banners are a little smaller on the overview
  // the towns' own pieces are never covered by somebody else's banner
  for (const L of labels) if (L.p.pr >= 3 && hexPx > 16) placed.push([L.h.x * z, (L.h.y - L.h.lift - 2.5) * z, 5.5 * z, 6.5 * z]);
  for (const L of labels) {
    let ok = L.p.pr >= 2 || hexPx >= 24 || L.h === selected;
    if (ok) {
      const sx = L.h.x * z, sy = (L.h.y - L.h.lift) * z, a = (L.w / 2 + 8) * f, b = (L.hh / 2 + 1) * f;
      const up = -(RISE[L.p.pr] * z) - b - 1, down = 6.4 * z + b + 1;
      ok = false;
      for (const dy of [up, down]) {
        const cx = sx, cy = sy + dy; let hit = false;
        for (const q of placed) if (Math.abs(q[0] - cx) < q[2] + a && Math.abs(q[1] - cy) < q[3] + b) { hit = true; break; }
        if (hit) continue;
        placed.push([cx, cy, a, b]); ok = true;
        L.g.setAttribute('transform', `translate(${n(L.h.x)} ${n(L.h.y - L.h.lift + dy / z)}) scale(${+(f / z).toFixed(5)})`);
        break;
      }
    }
    if (ok !== L.shown) { L.shown = ok; L.g.style.display = ok ? '' : 'none'; }
  }
}
for (const L of labels) L.g.style.display = 'none';

// ------------------------------------------------------------------ decorations: clouds, title plaque, compass, scale, loose pieces
let fit = { z: 1, cx: B.cx, cy: B.cy };
function layoutDeco(vw, vh) {
  const portrait = vh > vw * 1.15;
  const zf = portrait ? (vw * 0.965) / B.w : Math.min((vw * 0.95) / B.w, (vh * 0.9) / B.h);
  const px = (v) => v / zf;                                     // screen px at the opening zoom → board units
  let s = '', comp;
  const barLen = (10 / data.hexKm) * COLW;
  const scaleBar = (x, y) => {
    const t = px(5), f = px(portrait ? 10.5 : 12);
    let b = `<g transform="translate(${n(x)} ${n(y)})" font-size="${n(f)}" fill="#17376b"><rect x="0" y="0" width="${n(barLen)}" height="${n(t)}" fill="#fff3c4" stroke="#17376b" stroke-width="${n(px(1.2))}"/>`;
    for (let i = 0; i < 5; i += 2) b += `<rect x="${n((barLen * i) / 5)}" y="0" width="${n(barLen / 5)}" height="${n(t)}" fill="#17376b"/>`;
    return b + `<text x="0" y="${n(-px(5))}" font-weight="700">0</text><text x="${n(barLen)}" y="${n(-px(5))}" text-anchor="end" font-weight="700">10 km</text><text x="${n(barLen / 2)}" y="${n(t + f * 1.25)}" text-anchor="middle" font-style="italic">1 hexàgon ≈ 1 km</text></g>`;
  };
  if (portrait) {
    const ps = px(vw * 0.8) / 444, pcx = B.cx, pcy = B.y0 - px(34);
    s += `<g transform="translate(${n(pcx)} ${n(pcy)}) scale(${n(ps)})">${plaque()}</g>`;
    const cs = px(vw * 0.17) / 100;
    s += `<g transform="translate(${n(B.x0 + B.w * 0.86)} ${n(B.y1 - px(2))}) scale(${n(cs)})">${compass()}</g>`;
    s += scaleBar(B.x0 + B.w * 0.05, B.y1 + px(38));
    // a few loose pieces lying on the table: the legend
    const pieces = [[0, 'prat'], [2, 'conreu'], [5, 'bosc'], [8, 'pastura'], [10, 'cim'], [12, 'poble']], ts = px(vw * 0.118) / COLW, ly = B.y1 + px(118);
    pieces.forEach(([t, name], i) => {
      const x = B.x0 + B.w * (0.09 + i * 0.164), rot = [-5, 4, -3, 6, -4, 3][i];
      s += `<g transform="translate(${n(x)} ${n(ly)}) scale(${n(ts)}) rotate(${rot})"><polygon points="${HEX.map(([a, b]) => `${n(a + 2.2)},${n(b + 5.6)}`).join(' ')}" fill="#27408f" opacity=".3"/><use href="#w1" class="w${t}"/><use href="#t${t}_${t === 8 ? 2 : t === 2 ? 1 : 0}"/>${t === 12 ? villagePiece({ pr: 2, kind: 'village' }, 5) : ''}</g>`;
      s += `<text x="${n(x)}" y="${n(ly + (10 * K + DZ) * ts + px(14))}" text-anchor="middle" font-size="${n(px(11))}" font-style="italic" font-weight="600" fill="#17376b">${name}</text>`;
    });
    const top = pcy - 60 * ps - px(64), bottom = ly + px(80);
    comp = { cx: B.cx, cy: (top + bottom) / 2, w: B.w, h: bottom - top };
  } else {
    const ps = px(Math.min(340, vw * 0.27)) / 444;
    s += `<g transform="translate(${n(B.x0 + B.w * 0.175)} ${n(B.y0 + B.h * 0.17)}) scale(${n(ps)})">${plaque()}</g>`;
    const cs = px(Math.min(92, vh * 0.12)) / 100;
    s += `<g transform="translate(${n(B.x0 + B.w * 0.91)} ${n(B.y1 - B.h * 0.1)}) scale(${n(cs)})">${compass()}</g>`;
    s += scaleBar(B.x0 + B.w * 0.62, B.y1 - B.h * 0.045);
    comp = { cx: B.cx, cy: B.cy, w: B.w, h: B.h };
  }
  gDeco.innerHTML = s;
  fit = { z: Math.min(zf, (vh * 0.93) / comp.h), cx: comp.cx, cy: comp.cy, portrait };
  // clouds: [x, y] as fractions of the opening screen, width in px at the opening zoom, shape
  const C = portrait
    ? [[0.8, 0.135, 190, 1], [0.2, 0.185, 120, 2], [0.56, 0.05, 110, 0], [-0.02, 0.4, 100, 0], [1.02, 0.52, 110, 2], [0.2, 0.955, 210, 3], [0.86, 0.9, 150, 1], [0.6, 0.71, 70, 2],
      [-0.5, 0.2, 200, 3], [1.5, 0.3, 220, 1], [-0.4, 0.8, 180, 0], [1.45, 0.85, 200, 3], [0.4, -0.2, 240, 1], [0.5, 1.2, 260, 3]]
    : [[0.1, 0.27, 190, 1], [0.34, 0.07, 130, 2], [0.94, 0.13, 230, 3], [0.03, 0.78, 190, 0], [0.9, 0.93, 250, 1], [0.6, 0.99, 150, 2], [0.99, 0.5, 120, 0],
      [-0.2, 0.4, 260, 3], [1.2, 0.3, 280, 1], [0.3, -0.15, 260, 0], [0.7, 1.2, 280, 3], [-0.15, 1.1, 240, 1], [1.2, 1.0, 220, 2]];
  const W = [300, 380, 240, 440];
  const sunAt = portrait ? [0.16, 0.115, 76] : [0.07, 0.16, 96];
  gClouds.innerHTML = `<g transform="translate(${n(fit.cx + ((sunAt[0] - 0.5) * vw) / fit.z)} ${n(fit.cy + ((sunAt[1] - 0.5) * vh) / fit.z)}) scale(${n(sunAt[2] / fit.z / 124)})">${sun()}</g>` + C.map(([fx, fy, wpx, i]) => {
    const sc = wpx / fit.z / W[i], x = fit.cx + ((fx - 0.5) * vw) / fit.z, y = fit.cy + ((fy - 0.5) * vh) / fit.z;
    return `<g transform="translate(${n(x)} ${n(y)}) scale(${n(sc)})"><use href="#cl${i}" fill="#a9b8ee" transform="translate(5 15)"/><use href="#cl${i}" fill="#dde5fb" transform="translate(2 6)"/><use href="#cl${i}" fill="#ffffff"/></g>`;
  }).join('');
}

// ------------------------------------------------------------------ view: committed (viewBox) + pending (CSS transform)
let vw = 0, vh = 0, mx = 0, my = 0;
const view = { cx: B.cx, cy: B.cy, z: 1 };
const pend = { tx: 0, ty: 0, s: 1 };
let zMin = 0.2; const Z_MAX = 9;
let dirty = false;

function applyPending() {
  svg.style.transform = pend.s === 1 && !pend.tx && !pend.ty ? '' : `translate(${pend.tx + mx * (1 - pend.s)}px,${pend.ty + my * (1 - pend.s)}px) scale(${pend.s})`;
}
// keep the pending view inside the limits (zoom range, centre near the board)
function clampPending(ax, ay) {
  const zs = Math.min(Z_MAX, Math.max(zMin, view.z * pend.s)) / view.z;
  if (zs !== pend.s) { pend.tx = ax - ((ax - pend.tx) / pend.s) * zs; pend.ty = ay - ((ay - pend.ty) / pend.s) * zs; pend.s = zs; }
  const z = view.z * pend.s;
  let cx = view.cx + ((vw / 2 - pend.tx) / pend.s - vw / 2) / view.z, cy = view.cy + ((vh / 2 - pend.ty) / pend.s - vh / 2) / view.z;
  const padX = Math.max(0, (vw / z - B.w) / 2) + 40, padY = Math.max(0, (vh / z - B.h) / 2) + 40 + (fit.portrait ? 120 : 0);
  const ccx = Math.min(B.x1 + padX - Math.min(B.w, vw / z) / 2 + 0, Math.max(B.x0 - padX + Math.min(B.w, vw / z) / 2, cx));
  const ccy = Math.min(B.y1 + padY - Math.min(B.h, vh / z) / 2, Math.max(B.y0 - padY + Math.min(B.h, vh / z) / 2, cy));
  if (ccx !== cx || ccy !== cy) { pend.tx = vw / 2 - pend.s * ((ccx - view.cx) * view.z + vw / 2); pend.ty = vh / 2 - pend.s * ((ccy - view.cy) * view.z + vh / 2); return true; }
  return false;
}
function covered() {
  const l = pend.tx - pend.s * mx, t = pend.ty - pend.s * my;
  return l <= 0 && t <= 0 && l + pend.s * (vw + 2 * mx) >= vw && t + pend.s * (vh + 2 * my) >= vh;
}
// fold the pending transform into the viewBox: this is the only moment the vectors are re-rasterised
function commit() {
  view.cx += ((vw / 2 - pend.tx) / pend.s - vw / 2) / view.z;
  view.cy += ((vh / 2 - pend.ty) / pend.s - vh / 2) / view.z;
  view.z *= pend.s; pend.tx = pend.ty = 0; pend.s = 1;
  const w = (vw + 2 * mx) / view.z, h = (vh + 2 * my) / view.z;
  svg.setAttribute('viewBox', `${n(view.cx - w / 2)} ${n(view.cy - h / 2)} ${+w.toFixed(3)} ${+h.toFixed(3)}`);
  svg.style.transform = '';
  paper.setAttribute('patternTransform', `scale(${+(1 / view.z).toFixed(5)})`);
  svg.classList.toggle('far', COLW * view.z < 11);            // tiny pieces: drop the fine detail, it only costs raster time
  layoutLabels(view.z);
  dirty = false;
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight, first = !vw, wasPortrait = fit.portrait;
  vw = w; vh = h;
  const dpr = window.devicePixelRatio || 1, m = dpr > 2 ? 0.3 : dpr > 1 ? 0.4 : 0.5;
  mx = Math.round(vw * m); my = Math.round(vh * m);
  svg.style.left = -mx + 'px'; svg.style.top = -my + 'px'; svg.style.width = vw + 2 * mx + 'px'; svg.style.height = vh + 2 * my + 'px';
  svg.setAttribute('width', vw + 2 * mx); svg.setAttribute('height', vh + 2 * my);
  layoutDeco(vw, vh);
  zMin = fit.z * 0.8;
  if (first || wasPortrait !== fit.portrait) { view.cx = fit.cx; view.cy = fit.cy; view.z = fit.z; }
  pend.tx = pend.ty = 0; pend.s = 1; clampPending(vw / 2, vh / 2);
  commit();
}

// ------------------------------------------------------------------ gestures
const ptr = new Map(); let moved = 0, downAt = 0, downTarget = null, lastTap = { t: 0, x: 0, y: 0 };
let vel = { x: 0, y: 0 }, lastMove = 0, raf = 0, anim = null, wheelTimer = 0;
const stopAnim = () => { if (raf) cancelAnimationFrame(raf); raf = 0; anim = null; };
function afterMove(ax, ay) {
  clampPending(ax, ay);
  if (!covered() || pend.s > 2.6 || pend.s < 0.5) commit(); else { applyPending(); dirty = true; }
}
stage.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  stopAnim(); clearTimeout(wheelTimer);
  stage.setPointerCapture(e.pointerId);
  ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (ptr.size === 1) { moved = 0; downAt = e.timeStamp; downTarget = e.target; vel.x = vel.y = 0; lastMove = e.timeStamp; } else moved = 99;
});
stage.addEventListener('pointermove', (e) => {
  const p = ptr.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  if (ptr.size === 1) {
    moved += Math.abs(dx) + Math.abs(dy);
    if (moved < 6) return;
    pend.tx += dx; pend.ty += dy;
    const dt = Math.max(1, e.timeStamp - lastMove); lastMove = e.timeStamp;
    const k = Math.min(1, dt / 60); vel.x += (dx / dt - vel.x) * k; vel.y += (dy / dt - vel.y) * k;
    p.x = e.clientX; p.y = e.clientY;
    afterMove(e.clientX, e.clientY);
  } else if (ptr.size === 2) {
    const [a, b] = [...ptr.values()], o = a === p ? b : a;
    const d0 = Math.hypot(p.x - o.x, p.y - o.y), m0x = (p.x + o.x) / 2, m0y = (p.y + o.y) / 2;
    p.x = e.clientX; p.y = e.clientY;
    const d1 = Math.hypot(p.x - o.x, p.y - o.y), m1x = (p.x + o.x) / 2, m1y = (p.y + o.y) / 2;
    const k = d0 > 4 ? d1 / d0 : 1;
    pend.tx = m1x - (m0x - pend.tx) * k; pend.ty = m1y - (m0y - pend.ty) * k; pend.s *= k;
    afterMove(m1x, m1y);
  }
});
function release(e) {
  if (!ptr.has(e.pointerId)) return;
  ptr.delete(e.pointerId);
  if (ptr.size > 0) return;
  const quick = e.timeStamp - downAt < 450 && moved < 8;
  if (quick && e.type === 'pointerup') {
    const dbl = e.timeStamp - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 36;
    lastTap = { t: dbl ? 0 : e.timeStamp, x: e.clientX, y: e.clientY };
    if (dbl) return zoomTo(e.clientX, e.clientY, 2);
    if (dirty) commit();
    return tap(e.clientX, e.clientY, downTarget);
  }
  const sp = Math.hypot(vel.x, vel.y);
  if (e.timeStamp - lastMove < 60 && sp > 0.08 && moved < 90000) {
    let t0 = performance.now();
    const step = (t) => {
      const dt = Math.min(40, t - t0); t0 = t;
      pend.tx += vel.x * dt; pend.ty += vel.y * dt;
      const f = Math.exp(-dt / 300); vel.x *= f; vel.y *= f;
      const hitEdge = clampPending(vw / 2, vh / 2);
      if (!covered()) commit(); else applyPending();
      if (hitEdge || Math.hypot(vel.x, vel.y) < 0.02) { raf = 0; commit(); } else raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  } else if (dirty) commit();
}
stage.addEventListener('pointerup', release);
stage.addEventListener('pointercancel', release);
stage.addEventListener('wheel', (e) => {
  e.preventDefault(); stopAnim();
  const k = Math.exp(-(e.deltaMode ? e.deltaY * 30 : e.deltaY) * (e.ctrlKey ? 0.01 : 0.0016));
  pend.tx = e.clientX - (e.clientX - pend.tx) * k; pend.ty = e.clientY - (e.clientY - pend.ty) * k; pend.s *= k;
  afterMove(e.clientX, e.clientY);
  clearTimeout(wheelTimer); wheelTimer = setTimeout(() => dirty && commit(), 140);
}, { passive: false });
function zoomTo(ax, ay, factor) {
  stopAnim(); if (dirty) commit();
  const t0 = performance.now(), dur = 260;
  const step = (t) => {
    const u = Math.min(1, (t - t0) / dur), e = 1 - (1 - u) ** 3, s = factor ** e;
    pend.s = s; pend.tx = ax - ax * s; pend.ty = ay - ay * s;
    clampPending(ax, ay); applyPending();
    if (u < 1) raf = requestAnimationFrame(step); else { raf = 0; commit(); }
  };
  raf = requestAnimationFrame(step);
}
window.addEventListener('keydown', (e) => {
  if (e.key === '+' || e.key === '=') zoomTo(vw / 2, vh / 2, 1.6);
  else if (e.key === '-') zoomTo(vw / 2, vh / 2, 1 / 1.6);
  else if (e.key === 'Escape') select(null);
});
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault());

// ------------------------------------------------------------------ tapping a piece
let selected = null;
const KIND = { town: 'vila', village: 'poble', hamlet: 'veïnat', neighbourhood: 'barri', isolated_dwelling: 'mas' };
function hexAtScreen(sx, sy) {
  const wx = view.cx + (sx - vw / 2) / view.z, wy = view.cy + (sy - vh / 2) / view.z;
  for (let i = H.length - 1; i >= 0; i--) {
    const h = H[i], dx = Math.abs(wx - h.x), dy = wy - (h.y - h.lift);
    if (dx > HW || dy > 10 * K || dy < -10 * K - 7) continue;
    if (Math.abs(dy) <= K * (10 - 0.5774 * dx)) return h;
    if (h.place && dy < 0 && dy > -10 * K - 6 && dx < 5) return h;           // the roofs stand a little above the tile
  }
  return null;
}
function select(h) {
  if (selected === h) return;
  if (selected && selected.pc) selected.pc.classList.remove('up');
  selected = h;
  if (!h) { card.classList.remove('on'); layoutLabels(view.z); return; }
  if (!h.pc) {
    const g = gHex[h.i], pc = document.createElementNS(NS, 'g'); pc.setAttribute('class', 'pc');
    while (g.firstChild) pc.appendChild(g.firstChild);
    const xw = document.createElementNS(NS, 'use'); xw.setAttribute('href', `#w${Math.min(6, h.k + 1)}`); xw.setAttribute('class', `xw w${h.T}`);
    const base = pc.firstChild && pc.firstChild.getAttribute('href') === '#bs' ? pc.firstChild.nextSibling : pc.firstChild;
    pc.insertBefore(xw, base);
    const ring = document.createElementNS(NS, 'use'); ring.setAttribute('href', '#ring'); ring.setAttribute('class', 'ring'); pc.appendChild(ring);
    g.appendChild(pc); h.pc = pc; pc.getBoundingClientRect();
  }
  requestAnimationFrame(() => h.pc.classList.add('up'));
  const p = h.place;
  card.querySelector('h2').textContent = p ? p.name : TYPES[h.t].name;
  card.querySelector('.meta').textContent = p
    ? `${p.approx ? '≈ ' : ''}${metres(p.alt)} m · ${KIND[p.kind] || 'nucli'}${p.name === p.mun ? '' : ' · ' + p.mun}`
    : `≈ ${metres(Math.round(h.e / 10) * 10)} m · nivell ${h.l}`;
  card.querySelector('.desc').textContent = p ? p.desc + (p.also.length ? ` També: ${p.also.join(', ')}.` : '') : '';
  card.classList.toggle('place', !!p);
  card.classList.add('on');
  layoutLabels(view.z);
}
function tap(sx, sy, target) {
  const lb = target && target.closest ? target.closest('.lb') : null;
  if (lb) return select(H[data.places[+lb.dataset.p].h]);
  if (target && target.closest && target.closest('#card')) return;
  const h = hexAtScreen(sx, sy);
  select(h === selected ? null : h);
}

// ------------------------------------------------------------------ go
resize();
let rz = 0; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(resize, 80); });
window.__tauler = { view, commit, H, places: data.places, select, buildMs: Math.round(performance.now() - T0) };   // handy when testing from the console
requestAnimationFrame(() => requestAnimationFrame(() => { document.documentElement.dataset.ready = 'true'; }));
