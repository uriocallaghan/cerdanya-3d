// «Camí» — the painters: each function turns a stretch of the world into SVG markup.
//   groundSection  the valley floor: fields, river, road, trees, herds, villages
//   slopeSection   the valley sides: real cross-sections stacked like stage flats
//   panorama       the far skyline ahead, in four depth bands, with snow
//   cloudStrip     the sky's cumulus · flyby: grasses that brush past the walker
import {
  clamp, lerp, smooth, noise, hash, rngFrom, paletteAt, mix, poly, line, soft, softOpen, blob, blobPts, dot, P, S,
  shadow, fir, firD, firLightD, roundTree, poplar, bush, house, church, cow, sheep, haystack, bale, fence, rock,
  flowersD, grassD, signpost, bridge, lake, cumulus, smoke,
} from './art.js';
import { W, DW, K, S0, SEC, F_SLOPE, KZ, elevAt, X, roadX, floorX, floorD, yOf, kmOf, fieldPts } from './world.js';

const r1 = (v) => Math.round(v * 10) / 10;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const nfmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
export const fmtAlt = (n) => nfmt(n) + ' m';
const kmTxt = (d) => (Math.abs(d) < 1 ? Math.round(Math.abs(d) * 10) * 100 + ' m' : Math.abs(d).toFixed(1).replace('.', ',') + ' km');

// ───────────────────────── river and road as functions of the walk ─────────────────────────
function riverAt(km) {
  for (const r of W.rivers) {
    const f = km / 0.15 - r.i0;
    if (f < 0 || f > r.d.length - 1) continue;
    const i = Math.min(r.d.length - 2, Math.floor(f)), t = f - i, d = lerp(r.d[i], r.d[i + 1], t), a = lerp(r.a[i], r.a[i + 1], t);
    const end = Math.min(f, r.d.length - 1 - f), w = clamp(2.6 + Math.sqrt(a) / 4.2, 3.2, 10.5) * clamp(end / 2 + 0.25, 0.25, 1);
    return { x: X(km, d) + 3.5 * Math.sin(km * 21) + 2.5 * noise(km * 6, 13), w, d };
  }
  return null;
}
const isPath = (km) => km > 48.9; // beyond the Bollosa the road becomes a footpath
const roadW = (km) => (isPath(km) ? 3.6 : 8);
const nearRoad = (x, y, m = 9) => Math.abs(x - roadX(kmOf(y))) < m;
function nearRiver(x, y, m = 4) { const r = riverAt(kmOf(y)); return r && Math.abs(x - r.x) < r.w / 2 + m; }
function inside(pts, x, y) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const a = pts[i], b = pts[j]; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) c = !c; }
  return c;
}

// ───────────────────────── one field of the patchwork ─────────────────────────
const fieldCache = new Map();
function fieldArt(f) {
  let art = fieldCache.get(f.id);
  if (art) return art;
  if (fieldCache.size > 260) fieldCache.clear();
  const rng = rngFrom(f.seed), km = clamp((f.sa + f.sb) / 2, 0, W.LEN), pal = paletteAt(km), e = elevAt(km), pts = fieldPts(f);
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
  x0 = Math.max(x0, -8); x1 = Math.min(x1, DW + 8);
  const w = x1 - x0, h = y1 - y0, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, sprites = [];
  let flat = '', fill;
  const t = f.tone, high = e > 1500;
  if (f.type === 'gold') fill = [pal.gold, pal.wheat, mix(pal.gold2, pal.earth, 0.5), mix(pal.wheat, pal.meadowL, 0.55)][t];
  else if (f.type === 'grove') fill = mix(pal.meadow, pal.meadowD, 0.7);
  else if (f.type === 'forest') fill = mix(pal.forest, pal.meadowD, 0.38);
  else if (f.type === 'rock') fill = mix(pal.rockD, pal.meadow, e > 2200 ? 0.5 : 0.62);
  else fill = [pal.meadowL, mix(pal.meadowL, pal.meadow, 0.55), pal.meadow, mix(pal.meadow, pal.meadowD, 0.4)][t];
  if (w < 4) { art = { flat: '', sprites }; fieldCache.set(f.id, art); return art; }
  const organic = e > 1480 || f.type === 'forest' || f.type === 'rock' || f.type === 'grove';
  if (organic) { // up here nobody ploughs: soft patches of wood, grass and scree instead of a patchwork
    const base = mix(pal.meadow, pal.meadowD, 0.4), grow = f.type === 'forest' || f.type === 'grove' ? 1.12 : 1;
    const shrink = f.type === 'rock' ? 0.74 : grow, plain = f.type !== 'forest' && f.type !== 'rock' && f.type !== 'grove';
    if (plain) fill = mix(fill, base, 0.6);
    if (plain ? f.tone < 2 : f.type !== 'rock' || f.tone < 3) flat += P(soft(pts.map((q) => [cx + (q[0] - cx) * shrink + (rng() - 0.5) * 12, cy + (q[1] - cy) * shrink + (rng() - 0.5) * 12])), fill);
  } else flat += `<path d="${poly(pts)}" fill="${fill}" stroke="${mix(fill, pal.meadowD, 0.45)}" stroke-width=".9" stroke-linejoin="round"/>`;
  // a few dry-brush streaks so the colour is not dead flat
  const nd = 2 + Math.floor(rng() * 3);
  for (let i = 0; i < nd; i++) {
    const sx = x0 + w * (0.15 + rng() * 0.7), sy = y0 + h * (0.15 + rng() * 0.7), sl = w * (0.14 + rng() * 0.2), th = 1.2 + rng() * 2.2, tilt = (rng() - 0.5) * 5;
    flat += P(soft([[sx - sl, sy - tilt], [sx - sl * 0.3, sy - th - tilt * 0.3], [sx + sl * 0.5, sy - th * 0.7 + tilt * 0.5], [sx + sl, sy + tilt], [sx + sl * 0.3, sy + th + tilt * 0.3], [sx - sl * 0.5, sy + th * 0.8 - tilt * 0.5]]), i % 2 ? mix(fill, pal.meadowD, 0.4) : mix(fill, pal.cloud, 0.5), ' fill-opacity=".38"');
  }
  const spot = (m = 5, tries = 12) => { for (let i = 0; i < tries; i++) { const x = x0 + m + rng() * Math.max(1, w - 2 * m), y = y0 + m + rng() * Math.max(1, h - 2 * m); if (x > -6 && x < DW + 6 && inside(pts, x, y) && !nearRoad(x, y, 11) && !nearRiver(x, y, 5)) return [x, y]; } return null; };
  const add = (y, s) => sprites.push({ y, s });
  const left = pts.slice(0, 5), right = [pts[9], pts[8], pts[7], pts[6], pts[5]];

  if (f.type === 'gold') {
    if (t !== 3) { // furrows
      let d = '';
      const n = Math.max(3, Math.round(w / 11));
      for (let i = 1; i < n; i++) { const u = i / n; d += softOpen(left.map((p, k) => [lerp(p[0], right[k][0], u), lerp(p[1], right[k][1], u)])); }
      flat += S(d, mix(fill, t === 2 ? pal.trunk : pal.gold2, 0.5), 0.8, ' stroke-opacity=".5"');
    }
    if (rng() < 0.4) { const n = 3 + Math.floor(rng() * 4); for (let i = 0; i < n; i++) { const p = spot(6); if (p) add(p[1], bale(p[0], p[1], 0.9 + rng() * 0.2, pal)); } }
    else if (rng() < 0.2) { const p = spot(8); if (p) add(p[1], haystack(p[0], p[1], 1.05, pal, rng)); }
    if (rng() < 0.3) { const p = spot(8); if (p) add(p[1], roundTree(p[0], p[1], 5.5 + rng() * 2.5, pal, rng)); }
  } else if (f.type === 'forest') { // a wood: firs painted in three rows, each row one stroke of the brush
    const list = [], n = Math.round((w * h) / 250) + 4, side = pal.shx > 0 ? -1 : 1;
    for (let i = 0; i < n; i++) { const q = spot(1, 5); if (q) list.push([q[0], q[1], 14 + rng() * 10]); }
    list.sort((a, b) => a[1] - b[1]);
    for (let b = 0; b < 3; b++) {
      const part = list.slice(Math.floor((b * list.length) / 3), Math.floor(((b + 1) * list.length) / 3)); if (!part.length) continue;
      let d1 = '', d2 = '', dl = '';
      for (const [x, y, hh] of part) { if (rng() < 0.38) d2 += firD(x, y, hh, rng); else d1 += firD(x, y, hh, rng); dl += firLightD(x, y, hh, side); }
      add(part[part.length - 1][1], (d2 ? P(d2, pal.forestD) : '') + (d1 ? P(d1, pal.forest) : '') + P(dl, pal.forestL, ' fill-opacity=".7"'));
    }
  } else if (f.type === 'grove') {
    const n = Math.round((w * h) / 800) + 2;
    for (let i = 0; i < n; i++) {
      const p = spot(3); if (!p) continue;
      add(p[1], high || rng() < 0.22 ? fir(p[0], p[1], 15 + rng() * 10, pal, rng, rng() < 0.35) : rng() < 0.3 ? poplar(p[0], p[1], 20 + rng() * 9, pal, rng) : roundTree(p[0], p[1], 5 + rng() * 3.5, pal, rng, rng() < 0.3 ? 1 : 0));
    }
  } else if (f.type === 'rock') {
    const n = 2 + Math.floor(rng() * 4);
    for (let i = 0; i < n; i++) { const p = spot(5); if (p) add(p[1], rock(p[0], p[1], 3.5 + rng() * 5, pal, rng)); }
    if (e > 2200 && f.tone % 2) flat += P(blob(cx + (rng() - 0.5) * w * 0.3, cy, w * 0.15, h * 0.1, rng, 8, 0.3), mix(pal.snow, pal.snowD, 0.55), ' fill-opacity=".9"');
    if (e < 2300 && rng() < 0.7) { const p = spot(5); if (p) add(p[1], fir(p[0], p[1], 10 + rng() * 6, pal, rng, true)); }
    flat += P(flowersD(cx, cy, w * 0.7, h * 0.7, 5, rng, 0.7), pal.flowerC);
  } else {
    // meadow (and farm, lake): grass ticks and flowers
    flat += S(grassD(cx, cy, w * 0.8, h * 0.75, 5 + Math.floor(rng() * 6), rng), mix(fill, pal.meadowD, 0.7), 0.6, ' stroke-opacity=".7"');
    const fl = e > 1250 && e < 2250 ? 13 : 6;
    if (rng() < 0.8) flat += P(flowersD(x0 + w * (0.3 + rng() * 0.4), y0 + h * (0.3 + rng() * 0.4), w * 0.5, h * 0.5, fl, rng), pal.flowerA);
    if (rng() < 0.65) flat += P(flowersD(x0 + w * (0.3 + rng() * 0.4), y0 + h * (0.3 + rng() * 0.4), w * 0.45, h * 0.45, fl, rng), pal.flowerB);
    if (rng() < 0.4) flat += P(flowersD(x0 + w * (0.3 + rng() * 0.4), y0 + h * (0.3 + rng() * 0.4), w * 0.35, h * 0.4, Math.ceil(fl * 0.6), rng), pal.flowerC);
    if (f.type === 'lake') flat += lake(cx, cy, w * 0.36, h * 0.3, pal, rng);
    else if (f.type === 'farm') {
      const p = spot(12) || [cx, cy];
      if (!nearRoad(p[0], p[1], 14)) {
        add(p[1], house(p[0], p[1], 13 + rng() * 3, pal, rng, { stone: true, chimney: true, smoke: rng() < 0.4, flip: rng() < 0.5 }));
        add(p[1] + 3, house(p[0] + 15, p[1] + 3, 8, pal, rng, { flip: rng() < 0.5 }));
        add(p[1] + 1, roundTree(p[0] - 14, p[1] + 1, 6, pal, rng));
      }
    } else {
      const u = rng();
      if (e < 1380 && u < 0.24) { const p = spot(12); if (p) { const n = 2 + Math.floor(rng() * 4); for (let i = 0; i < n; i++) { const x = p[0] + (rng() - 0.5) * 34, y = p[1] + (rng() - 0.5) * 20; if (inside(pts, x, y) && !nearRoad(x, y, 12)) add(y, cow(x, y, 1, pal, rng)); } } }
      else if (e > 1220 && e < 2200 && u < 0.26) { const p = spot(12); if (p) { const n = 5 + Math.floor(rng() * 5); for (let i = 0; i < n; i++) { const x = p[0] + (rng() - 0.5) * 30, y = p[1] + (rng() - 0.5) * 18; if (inside(pts, x, y) && !nearRoad(x, y, 10)) add(y, sheep(x, y, 0.95, pal, rng)); } } }
      else if (u > 0.9 && e < 1500) { const p = spot(8); if (p) add(p[1], haystack(p[0], p[1], 1, pal, rng)); }
      const nt = high ? Math.floor(rng() * 3.2) : rng() < 0.45 ? 1 + Math.floor(rng() * 2) : 0;
      for (let i = 0; i < nt; i++) { const p = spot(6); if (p) add(p[1], high ? (e > 2100 ? fir(p[0], p[1], 9 + rng() * 6, pal, rng, true) : fir(p[0], p[1], 14 + rng() * 9, pal, rng)) : roundTree(p[0], p[1], 5 + rng() * 3.5, pal, rng, rng() < 0.25 ? 1 : 0)); }
      if (km > 38.6 && km < 41.6) for (let i = 0; i < 2; i++) { const p = spot(6); if (p) add(p[1], rock(p[0], p[1], 4 + rng() * 5, pal, rng)); } // the granite chaos of Targasona
      if (e > 2000 && rng() < 0.5) { const p = spot(6); if (p) add(p[1], rock(p[0], p[1], 3 + rng() * 4, pal, rng)); }
    }
  }
  if (f.hedge && e < 1500 && w > 30) { // a hedge along the near edge
    const a = left[0], b = right[0], hp = [];
    for (let i = 0; i <= 6; i++) hp.push([lerp(a[0], b[0], i / 6), lerp(a[1], b[1], i / 6) + (rng() - 0.5) * 2]);
    flat += S(softOpen(hp), mix(pal.forest, pal.meadowD, 0.45), 2.8, ' stroke-opacity=".85"');
    for (let i = 0; i < 2; i++) { const u = 0.15 + rng() * 0.7, x = lerp(a[0], b[0], u), y = lerp(a[1], b[1], u); if (!nearRoad(x, y, 11) && !nearRiver(x, y, 5) && x > 0 && x < DW) add(y, roundTree(x, y, 4.5 + rng() * 2.5, pal, rng, 1)); }
  }
  art = { flat, sprites };
  fieldCache.set(f.id, art);
  return art;
}

// ───────────────────────── a village: houses round their church ─────────────────────────
function villageArt(p) {
  const rng = rngFrom(hash(p.idx, 555)), pal = paletteAt(p.km), big = p.kind === 'town', k = (big ? 1.32 : p.kind === 'village' ? 1.16 : 1.04) * (1 - 0.22 * (p.far || 0));
  const n = p.p >= 4 ? 26 : big ? 14 : p.kind === 'village' ? 7 : 3;
  const rx = (8 + n * 2.05) * k, ry = Math.max(7, rx * 0.4), x = p.x, y = p.y, alta = p.c === 1;
  let s = P(blob(x, y - ry * 0.25, rx * 1.3, ry * 1.5, rng, 10, 0.14), mix(pal.meadowD, pal.road, 0.45), ' fill-opacity=".32"');
  if (p.n === 'Bellver de Cerdanya' || p.n === 'Llívia') { // both sit under a rocky hill
    const hx = x + (p.n === 'Llívia' ? rx * 0.5 : -rx * 0.15), hy = y - ry * 0.9, hw = rx * 0.9, hh = 30 * k, c = mix(pal.meadowD, pal.forest, 0.3);
    s += P(soft([[hx - hw, hy + 8], [hx - hw * 0.6, hy - hh * 0.55], [hx - hw * 0.1, hy - hh], [hx + hw * 0.35, hy - hh * 0.85], [hx + hw * 0.8, hy - hh * 0.3], [hx + hw, hy + 8]]), c)
      + P(soft([[hx - hw * 0.55, hy - hh * 0.5], [hx - hw * 0.1, hy - hh * 0.96], [hx + hw * 0.3, hy - hh * 0.8], [hx - hw * 0.05, hy - hh * 0.55]]), mix(c, pal.meadowL, 0.5), ' fill-opacity=".7"');
    if (p.n === 'Llívia') s += P(poly([[hx - 5 * k, hy - hh * 0.92], [hx - 5 * k, hy - hh - 6 * k], [hx - 3 * k, hy - hh - 6 * k], [hx - 3 * k, hy - hh - 4.4 * k], [hx - 1 * k, hy - hh - 4.4 * k], [hx - 1 * k, hy - hh - 7.5 * k], [hx + 2.4 * k, hy - hh - 7.5 * k], [hx + 2.4 * k, hy - hh - 3.6 * k], [hx + 5 * k, hy - hh - 3.6 * k], [hx + 5 * k, hy - hh * 0.9]]), pal.stone, ` stroke="${pal.ink}" stroke-width=".5" stroke-opacity=".5"`);
  }
  if (p.p >= 4) s += lake(x + rx * 0.72, y - ry * 1.5, 17 * k, 6.5 * k, pal, rng); // the town pond
  const items = [], used = [];
  const place = (min) => { for (let i = 0; i < 16; i++) { const a = rng() * 6.283, r = Math.sqrt(rng()), hx = x + Math.cos(a) * rx * r, hy = y + Math.sin(a) * ry * r - ry * 0.2; if (used.every((u) => Math.hypot((u[0] - hx) * 0.8, (u[1] - hy) * 2) > min)) { used.push([hx, hy]); return [hx, hy]; } } return null; };
  if (p.kind !== 'hamlet' || rng() < 0.3) {
    const cxp = x + (rng() - 0.5) * rx * 0.3, cyp = y - ry * 0.35;
    used.push([cxp, cyp], [cxp - 10 * k, cyp]);
    items.push({ y: cyp, s: church(cxp, cyp, (big ? 1.05 : 0.8) * k * (p.kind === 'hamlet' ? 0.75 : 1), pal, rng, { tall: p.p >= 4, slate: alta && rng() < 0.6 }) });
  }
  let smoked = 0;
  for (let i = 0; i < n; i++) {
    const q = place(7.5 * k); if (!q) continue;
    const sm = smoked < (big ? 2 : 1) && rng() < 0.3; if (sm) smoked++;
    items.push({ y: q[1], s: house(q[0], q[1], (8.5 + rng() * 5.5) * k, pal, rng, { slate: alta && rng() < 0.5, flip: rng() < 0.5, chimney: sm || rng() < 0.4, smoke: sm, stone: rng() < 0.18 }) });
  }
  const nt = big ? 5 : 3;
  for (let i = 0; i < nt; i++) { const a = rng() * 6.283, tx = x + Math.cos(a) * rx * 1.12, ty = y + Math.sin(a) * ry * 1.15 - ry * 0.2; items.push({ y: ty, s: roundTree(tx, ty, (4 + rng() * 3) * k, pal, rng, rng() < 0.3 ? 1 : 0) }); }
  items.sort((a, b) => a.y - b.y);
  for (const it of items) s += it.s;
  return { y: y + ry, s };
}
const TRAINS = [26.55, 35.55, 39.9]; // where the little yellow train crosses our road
export const trainKms = TRAINS;

// ───────────────────────── the valley floor, one section ─────────────────────────
export function groundSection(k) {
  const y0 = k * SEC, y1 = y0 + SEC, kmTop = kmOf(y0), kmBot = kmOf(y1), pal = paletteAt((kmTop + kmBot) / 2);
  let flat = '', top = '', labels = '';
  const sprites = [], trains = [];
  // floor base
  const L = [], R = [];
  for (let s = kmBot - 0.06; s <= kmTop + 0.06; s += 0.03) { L.push([floorX(s, -1), yOf(s)]); R.push([floorX(s, 1), yOf(s)]); }
  const base = mix(pal.meadow, pal.meadowD, 0.4);
  flat += `<path d="${poly([...L, ...R.reverse()])}" fill="${base}" stroke="${mix(pal.meadowD, pal.forest, 0.5)}" stroke-width="3" stroke-linejoin="round"/>`;
  // fields
  for (const row of W.rows) {
    if (row.sb < kmBot - 0.02 || row.sa > kmTop + 0.02) continue;
    for (let i = 0; i < row.n; i++) { const a = fieldArt(W.fields[row.first + i]); flat += a.flat; for (const s of a.sprites) if (s.y >= y0 && s.y < y1) sprites.push(s); }
  }
  // railway of the yellow train
  for (const tk of TRAINS) {
    const ty = yOf(tk);
    if (ty < y0 - 40 || ty > y1 + 40) continue;
    let d = `M-10 ${r1(ty + 14)}L${DW + 10} ${r1(ty - 14)}`, sl = '';
    for (let x = -6; x < DW + 8; x += 5) { const yy = ty + 14 - ((x + 10) / (DW + 20)) * 28; sl += `M${r1(x - 0.4)} ${r1(yy - 2.2)}l0.8 4.4`; }
    flat += S(d, mix(pal.earth, pal.rockD, 0.4), 4.6, ' stroke-opacity=".8"') + S(sl, mix(pal.trunk, pal.ink, 0.3), 1) + S(d, pal.wallD, 0.5, ' transform="translate(0 -1.3)"') + S(d, pal.wallD, 0.5, ' transform="translate(0 1.3)"');
    if (ty >= y0 && ty < y1) trains.push({ y: ty, km: tk });
  }
  // river
  {
    const A = [], B = [], C = [];
    const flush = () => {
      if (A.length > 2) {
        const d = softOpen(A) + 'L' + softOpen(B.reverse()).slice(1) + 'Z';
        flat += `<path d="${d}" fill="${pal.water}" stroke="${mix(pal.meadowD, pal.ink, 0.25)}" stroke-width=".9" stroke-opacity=".6"/>` + S(softOpen(C), pal.waterL, 1.1, ' stroke-opacity=".85" stroke-dasharray="7 9"');
      }
      A.length = B.length = C.length = 0;
    };
    for (let s = kmBot - 0.06; s <= kmTop + 0.06; s += 0.025) {
      const r = riverAt(s);
      if (!r) { flush(); continue; }
      A.push([r.x - r.w / 2, yOf(s)]); B.push([r.x + r.w / 2, yOf(s)]); C.push([r.x - r.w * 0.12, yOf(s)]);
    }
    flush();
  }
  // road
  {
    const pts = [], footpath = isPath((kmTop + kmBot) / 2);
    for (let s = kmBot - 0.05; s <= Math.min(kmTop + 0.05, W.LEN + 0.3); s += 0.022) pts.push([roadX(s), yOf(s)]);
    const d = pts.length > 2 ? softOpen(pts) : 'M0 0', w = footpath ? 3.6 : 8;
    flat += S(d, pal.roadD, w + 1.8) + S(d, pal.road, w, footpath ? ' stroke-dasharray="9 3"' : '');
    if (!footpath) flat += S(d, mix(pal.road, pal.cloud, 0.5), 1.6, ' stroke-opacity=".55" transform="translate(-1.6 0)"');
  }
  for (const r of W.rivers) for (const bk of r.bridges) { const by = yOf(bk); if (by > y0 - 10 && by < y1 + 10) flat += bridge(roadX(bk), by, roadW(bk) + 1.5, pal); }
  // trees along the banks, poplars and fences along the road
  const i0 = Math.floor(kmBot / 0.03), i1 = Math.ceil(kmTop / 0.03);
  for (let i = i0; i <= i1; i++) {
    const s = i * 0.03, y = yOf(s);
    if (y < y0 || y >= y1 || s < W.SBEG + 0.05) continue;
    const rng = rngFrom(hash(i, 4242)), sp = paletteAt(s), e = elevAt(clamp(s, 0, W.LEN));
    const r = riverAt(s);
    if (r && noise(s * 2.3, 31) > -0.35) {
      for (const sd of [-1, 1]) {
        if (rng() < 0.42) continue;
        const x = r.x + sd * (r.w / 2 + 3.5 + rng() * 5);
        if (Math.abs(x - roadX(s)) < 10 || x < -5 || x > DW + 5) continue;
        sprites.push({ y: y + rng() * 6, s: rng() < 0.3 ? poplar(x, y, 19 + rng() * 9, sp, rng) : roundTree(x, y, 4.2 + rng() * 3, sp, rng, rng() < 0.5 ? 1 : 0) });
      }
    }
    if (e < 1380 && noise(s * 0.8, 11) > 0.3 && i % 2 === 0) { const sd = noise(s * 0.4, 12) > 0 ? 1 : -1, x = roadX(s) + sd * 10.5; if (!nearRiver(x, y, 4)) sprites.push({ y, s: poplar(x, y, 24 + rng() * 6, sp, rng) }); }
    if (e < 1700 && noise(s * 1.1, 21) > 0.42 && i % 5 === 0 && !isPath(s)) { const sd = noise(s * 0.3, 22) > 0 ? 1 : -1, fp = []; for (let q = 0; q <= 5; q++) { const ss = s + q * 0.03; fp.push([roadX(ss) + sd * 7.2, yOf(ss)]); } top += fence(fp, sp); }
  }
  // edge of the floor: bushes and firs where the slopes begin
  for (let i = i0; i <= i1; i++) {
    const s = i * 0.03, y = yOf(s); if (y < y0 || y >= y1) continue;
    const rng = rngFrom(hash(i, 777)), sp = paletteAt(s), e = elevAt(clamp(s, 0, W.LEN));
    for (const sd of [-1, 1]) {
      if (floorD(clamp(s, 0, W.LEN), sd) > 4.2 || rng() < 0.25) continue;
      const x = floorX(s, sd) - sd * (2 + rng() * 6); if (x < -4 || x > DW + 4 || nearRoad(x, y, 10)) continue;
      sprites.push({ y: y + rng() * 5, s: e > 1150 || rng() < 0.5 ? fir(x, y, 13 + rng() * 9, sp, rng, rng() < 0.4) : rng() < 0.5 ? bush(x, y, 4 + rng() * 2.5, sp, rng) : roundTree(x, y, 4.5 + rng() * 3, sp, rng) });
    }
  }
  // lakes under the Carlit
  for (const l of W.lakes) {
    if (l.y < y0 - 40 || l.y > y1 + 40) continue;
    flat += lake(l.x, l.y, l.rx, l.ry, paletteAt(l.km), rngFrom(hash(l.km * 100, 5)));
  }
  for (const l of W.lakes) if (l.ly >= y0 && l.ly < y1) labels += `<text class="pl lk" data-lake="${W.lakes.indexOf(l)}" x="${r1(l.lx)}" y="${r1(l.ly)}" font-size="${l.fs}">${esc(l.n)}</text>`;
  // villages, hamlets, signposts
  for (const p of W.places) {
    if (p.kind === 'sign') {
      if (p.y >= y0 && p.y < y1) sprites.push({ y: p.y, s: signpost(p.x, p.y, (p.side < 0 ? '← ' : '') + esc(p.n) + ' ' + kmTxt(p.d) + (p.side > 0 ? ' →' : ''), p.side, paletteAt(p.km), ` data-i="${p.idx}"`) });
      continue;
    }
    const baseY = p.y + 12;
    if (baseY >= y0 && baseY < y1) sprites.push(villageArt(p));
    if (p.ly >= y0 && p.ly < y1) labels += `<text class="pl ${p.kind}" data-i="${p.idx}" x="${r1(p.lx)}" y="${r1(Math.min(p.ly, y1 - 3))}" font-size="${p.fs}">${esc(p.n)}</text>`;
  }
  sprites.sort((a, b) => a.y - b.y);
  let up = '';
  for (const s of sprites) up += s.s;
  const html = `<svg class="sec" viewBox="0 ${y0} ${DW} ${SEC}" style="top:calc(var(--u)*${y0});height:calc(var(--u)*${SEC});z-index:${k}"><svg x="0" y="${y0}" width="${DW}" height="${SEC}" viewBox="0 ${y0} ${DW} ${SEC}">${flat}${top}</svg>${up}${labels}</svg>`;
  return { html, trains };
}

// ───────────────────────── the valley sides, one section ─────────────────────────
export function slopeSection(k) {
  const D = W.D, y0 = k * SEC, y1 = y0 + SEC, F = F_SLOPE;
  const iA = Math.ceil(kmOf(y1, F) / 0.15), iB = Math.floor(kmOf(y0, F) / 0.15);
  let out = '';
  for (let i = Math.min(iB, D.xs.length + 5); i >= Math.max(iA, -4); i--) {
    const km = i * 0.15, base = yOf(km, F);
    if (base < y0 || base >= y1) continue;
    const ci = clamp(i, 0, D.xs.length - 1), ckm = ci * 0.15, x = D.xs[ci], e0 = elevAt(ckm), pal = paletteAt(ckm);
    const haze = (c) => mix(c, pal.far1, 0.13);
    for (const side of [-1, 1]) {
      const rng = rngFrom(hash(i, side + 9)), hs = side < 0 ? x.L : x.R, cs = side < 0 ? x.cl : x.cr;
      const pts = [[X(ckm, side * 0.02), base + 2, 0, e0]];
      let lastH = e0, lastC = 0;
      for (let j = 0; j < hs.length; j++) {
        const h = hs[j] || lastH; lastH = h;
        let c = +cs[j]; if (c === 7) c = lastC; lastC = c;
        const paint = h > 2620 ? 5 : c === 3 || c === 6 || h > 2380 ? 3 : c === 2 ? 2 : c === 1 ? 1 : h > 2100 ? 4 : 0;
        const rel = Math.max(0, h - e0);
        pts.push([X(ckm, side * D.lat[j]) + (rng() - 0.5) * 3, base - rel * KZ - (paint === 3 || paint === 5 ? rng() * 5 : rng() * 1.5), paint, h]);
      }
      const l = pts[pts.length - 1];
      pts.push([side < 0 ? Math.min(-26, l[0] - 12) : Math.max(DW + 26, l[0] + 12), l[1] - 5, l[2], l[3]]);
      // the side that faces the sun is warmer, the other one sinks into blue shade
      const sunK = 1 - smooth(45, 52.5, ckm), lit = (side < 0) === (pal.shx < 0), tone = (c) => haze(lit ? mix(c, pal.meadowL, 0.2 * sunK) : mix(c, pal.shadow, 0.12));
      const col = (pt) => tone([mix(pal.meadow, pal.meadowD, 0.55), mix(pal.gold, pal.meadow, 0.6), pal.forest, pal.rock, mix(pal.meadow, pal.rock, 0.5), mix(pal.rock, pal.snow, 0.7)][pt]);
      const rim = (pt) => [pal.meadowL, pal.wheat, pal.forestL, mix(pal.rock, pal.snow, 0.5), mix(pal.meadowL, pal.rock, 0.3), pal.snow][pt];
      const cnt = [0, 0, 0, 0, 0, 0]; for (let q = 1; q < pts.length; q++) cnt[pts[q][2]]++;
      const dom = cnt[2] >= cnt[0] + cnt[1] + cnt[4] ? 2 : cnt[4] > cnt[0] + cnt[1] ? 4 : cnt[1] > cnt[0] ? 1 : 0;
      const all = pts.map((q) => [q[0], q[1]]), edge = all[all.length - 1][0];
      out += P(softOpen(all) + `L${r1(edge)} ${r1(base + 300)}L${r1(all[0][0])} ${r1(base + 300)}Z`, col(dom));
      out += P(softOpen(all) + 'L' + all.slice().reverse().map((q) => r1(q[0]) + ' ' + r1(q[1] + 3 + rng() * 2.5)).join('L') + 'Z', rim(dom), ` fill-opacity="${lit ? 0.25 + 0.37 * sunK : 0.25}"`);
      let firs = '', firsF = '', firsL = '', firs2 = '', extra = '';
      const rx0 = pts[0][0];
      for (let a = 1; a < pts.length;) {
        let b = a; while (b + 1 < pts.length && pts[b + 1][2] === pts[a][2]) b++;
        const pt = pts[a][2], crest = pts.slice(a - 1, b + 1).map((q) => [q[0], q[1] + 0.8]);
        const xa = crest[0][0], xb = crest[crest.length - 1][0], ya = crest[0][1], yb = crest[crest.length - 1][1], wr = xb - xa;
        if (pt !== dom) {
          if (pt === 3 || pt === 5) { // rock and snow follow the crest, ragged below
            const low = crest.slice().reverse().map((q, n, arr) => [q[0], q[1] + (n === 0 || n === arr.length - 1 ? 3 : (n % 2 ? 15 : 22) + rng() * 8)]);
            out += P(softOpen(crest) + 'L' + low.map((q) => r1(q[0]) + ' ' + r1(q[1])).join('L') + 'Z', col(pt));
            out += P(softOpen(crest) + 'L' + crest.slice().reverse().map((q) => r1(q[0]) + ' ' + r1(q[1] + 3 + rng() * 2)).join('L') + 'Z', rim(pt), ' fill-opacity=".6"');
          } else { // a clearing or a wood: a soft patch hanging from the crest
            const dp = Math.min(18 + rng() * 16, Math.abs(wr) * 0.8 + 5), patch = [...crest, [xb - wr * 0.04, yb + dp * 0.5], [xb - wr * 0.22, yb + dp], [(xa + xb) / 2, (ya + yb) / 2 + dp * (1.1 + rng() * 0.3)], [xa + wr * 0.22, ya + dp], [xa + wr * 0.04, ya + dp * 0.5]];
            if (b > a || Math.abs(wr) > 22) out += P(softOpen(patch) + 'Z', mix(col(pt), col(dom), 0.3));
          }
        }
        const yAt = (px) => { for (let q = 1; q < crest.length; q++) { const p0 = crest[q - 1], p1 = crest[q]; if ((px - p0[0]) * (px - p1[0]) <= 0) return lerp(p0[1], p1[1], (px - p0[0]) / (p1[0] - p0[0] || 1)); } return crest[0][1]; };
        const lo = Math.min(xa, xb), hi = Math.max(xa, xb);
        if (pt === 2) {
          for (let px = lo + rng() * 5; px < hi; px += 5.5 + rng() * 4.5) {
            if (px < -12 || px > DW + 12) continue;
            // firs shrink and pale with distance from the road: the slope climbs away from us
            const yy = yAt(px), far = clamp(Math.abs(px - rx0) / 190), h = lerp(19, 8.5, far) * (0.85 + rng() * 0.3), hs = lerp(15, 7.5, far);
            if (far > 0.6) firsF += firD(px, yy + 3, h, rng); else firs += firD(px, yy + 3, h, rng);
            firsL += firLightD(px, yy + 3, h, pal.shx > 0 ? -1 : 1);
            if (rng() < 0.75) firs2 += firD(px + 3 - rng() * 6, yy + 15 + rng() * 10, hs * (0.85 + rng() * 0.3), rng);
            if (dom === 2 && rng() < 0.5) firs2 += firD(px + 3 - rng() * 6, yy + 32 + rng() * 14, hs * (0.85 + rng() * 0.3), rng);
          }
        } else if (pt === 0 || pt === 1 || pt === 4) {
          for (let px = lo + rng() * 20; px < hi; px += 16 + rng() * 26) {
            if (px < -8 || px > DW + 8 || yAt(px) > base - 5) continue;
            const yy = yAt(px) + 8 + rng() * 14;
            if (pt !== 4 && rng() < 0.5) firs2 += blob(px, yy, 3 + rng() * 2.5, 2.6 + rng() * 2, rng, 7, 0.2);
            else if (rng() < 0.4) extra += P(flowersD(px, yy, 16, 9, 6, rng, 0.7), rng() < 0.5 ? pal.flowerA : pal.flowerB);
            else if (pt === 4 || rng() < 0.3) extra += P(blob(px, yy, 2.5 + rng() * 2, 1.6 + rng(), rng, 6, 0.3), pal.rock);
          }
        } else {
          for (let px = lo + rng() * 10; px < hi; px += 12 + rng() * 16) {
            const yy = yAt(px) + 6 + rng() * 14;
            extra += P(blob(px, yy, 4 + rng() * 5, 1.8 + rng() * 2, rng, 7, 0.3), pt === 5 || pts[a][3] > 2450 ? pal.snow : pal.rockD, ' fill-opacity=".8"');
          }
        }
        a = b + 1;
      }
      if (firs2) out += P(firs2, haze(pal.forestD), ' fill-opacity=".7"');
      if (firsF) out += P(firsF, mix(pal.forestD, pal.far1, 0.3));
      if (firs) out += P(firs, haze(pal.forestD));
      if (firsL) out += P(firsL, pal.forestL, ' fill-opacity=".7"');
      out += extra;
    }
  }
  return { html: `<svg class="sec" viewBox="0 ${y0} ${DW} ${SEC}" style="top:calc(var(--u)*${y0});height:calc(var(--u)*${SEC});z-index:${k}">${out}</svg>` };
}

// ───────────────────────── morning mist in the low valley ─────────────────────────
export const F_MIST = 1.25;
export function mistSection(k) {
  const y0 = k * SEC, y1 = y0 + SEC, km = kmOf((y0 + y1) / 2, F_MIST), a = 1 - smooth(2.5, 9.5, km);
  if (a <= 0.02) return { html: '' };
  const rng = rngFrom(hash(k, 31337));
  let out = '';
  for (let i = 0; i < 3; i++) out += `<ellipse cx="${r1(rng() * DW)}" cy="${r1(y0 + rng() * SEC)}" rx="${r1(100 + rng() * 110)}" ry="${r1(16 + rng() * 20)}" fill="url(#fog)" opacity="${r1(a * (0.45 + rng() * 0.4))}"/>`;
  return { html: `<svg class="sec" viewBox="0 ${y0} ${DW} ${SEC}" style="top:calc(var(--u)*${y0});height:calc(var(--u)*${SEC})">${out}</svg>` };
}

// ───────────────────────── far skyline ahead ─────────────────────────
const gAng = (a) => 225 * (1 - Math.exp(-a / 12));
export const PANO_TOP = 230, PANO_BELOW = 6;
export function panorama(j) {
  const D = W.D, p = D.panos[j], pal = paletteAt(p.s / 1000), n = D.cols, cw = DW / n;
  const cols = [pal.far0, pal.far1, pal.far2, pal.far3], sunLeft = pal.shx > 0;
  let out = '';
  for (let b = 3; b >= 0; b--) {
    const A = p.bands[b].a, E = p.bands[b].e, rng = rngFrom(hash(j, b + 1)), crest = [];
    const amp = b === 0 ? 0.6 : 1.4;
    for (let c = 0; c < n; c++) crest.push([(c + 0.5) * cw, -gAng(A[c] / 20) + (rng() - 0.5) * amp]);
    crest.unshift([-8, crest[0][1]]); crest.push([DW + 8, crest[crest.length - 1][1]]);
    const elev = (c) => E[clamp(c, 0, n - 1)] * 10;
    const body = cols[b];
    out += P((b === 0 ? softOpen(crest) : line(crest)) + `L${DW + 8} ${PANO_BELOW}L-8 ${PANO_BELOW}Z`, body);
    // shaded flanks under each summit, on the side away from the sun
    let fac = '';
    for (let c = 2; c < n - 2; c++) {
      const y = crest[c + 1][1];
      if (y > crest[c][1] || y > crest[c + 2][1] || y > -8) continue;
      const dir = sunLeft ? 1 : -1, pts = [[crest[c + 1][0], y]];
      let m = c, drop = 0;
      for (let q = 1; q < 9; q++) { const cc = c + q * dir; if (cc < 0 || cc >= n) break; const yy = crest[cc + 1][1]; if (yy < pts[pts.length - 1][1] - 0.5) break; pts.push([crest[cc + 1][0], yy]); m = cc; drop = yy - y; }
      if (drop < 5) continue;
      const lx = pts[pts.length - 1][0], ly = pts[pts.length - 1][1];
      fac += poly([...pts, [lx - dir * cw * 0.5, ly + drop * 0.7 + 5], [crest[c + 1][0] + dir * cw * 0.9, y + drop * 1.15 + 6]]);
    }
    if (fac) out += P(fac, mix(body, pal.shadow, 0.3), ' fill-opacity=".55"');
    // bare rock and snow on the high crests: one ragged cap per run of high columns
    const kk = b === 3 ? 0.03 : b === 2 ? 0.04 : 0.055;
    const cap = (thr, add, maxd) => {
      let d = '';
      for (let c = 0; c < n; c++) {
        if (elev(c) <= thr) continue;
        let c2 = c; while (c2 + 1 < n && elev(c2 + 1) > thr) c2++;
        const top = [], bot = [];
        for (let q = c; q <= c2; q++) {
          const x = crest[q + 1][0], y = crest[q + 1][1], dd = Math.min(maxd, (elev(q) - thr) * kk + add) * (0.45 + rng() * 0.65);
          top.push([x, y - 0.4]); bot.push([x + (rng() - 0.5) * cw * 0.5, y + dd]);
        }
        d += line([[crest[c + 1][0] - cw * 0.6, lerp(crest[c + 1][1], crest[c][1], 0.6) + 0.3], ...top, [crest[c2 + 1][0] + cw * 0.6, lerp(crest[c2 + 1][1], crest[c2 + 2][1], 0.6) + 0.3]]) + 'L' + bot.reverse().map((q) => r1(q[0]) + ' ' + r1(q[1])).join('L') + 'Z';
        c = c2;
      }
      return d;
    };
    const rockD = b < 3 ? cap(2250, 3, 26) : '', snowD = cap(2560, 3, 20);
    if (rockD) out += P(rockD, mix(body, pal.glow, 0.72));
    if (snowD) out += P(snowD, mix(pal.snow, body, b === 3 ? 0.12 : 0.04));
    if (b === 0 || b === 1) { // dark firs standing on the near crests
      let fd = '';
      for (let c = 0; c < n; c++) { if (elev(c) > 2250 || crest[c + 1][1] > -5) continue; for (let q = 0; q < (b === 0 ? 2 : 1); q++) { const x = crest[c + 1][0] + (rng() - 0.5) * cw, hgt = (b === 0 ? 7 : 4) + rng() * 4; fd += firD(x, crest[c + 1][1] + 2.5, hgt, rng); } }
      out += P(fd, mix(body, pal.forestD, b === 0 ? 0.55 : 0.3));
      // sunlit patches of pasture between the woods
      let md = '';
      for (let q = 0; q < 7; q++) { const c = 2 + Math.floor(rng() * (n - 4)), y = crest[c + 1][1]; if (y > -16) continue; md += blob(crest[c + 1][0], y * (0.3 + rng() * 0.45), 9 + rng() * 14, 2.5 + rng() * 3, rng, 7, 0.3); }
      if (md) out += P(md, mix(body, pal.meadowL, 0.5), ' fill-opacity=".6"');
    }
    // one soft veil between the bands: distance
    if (b > 0) out += `<rect x="-8" y="-64" width="${DW + 16}" height="${64 + PANO_BELOW}" fill="url(#veil${j})" opacity="${b === 3 ? 0.55 : 0.4}"/>`;
  }
  let lab = '';
  for (const pk of p.peaks) {
    const x = clamp((pk.c / n) * DW, 30, DW - 30), y = -gAng(pk.a) - 7;
    lab += `<text class="peak" x="${r1(x)}" y="${r1(y)}" fill="${pal.ink}">${esc(pk.n)}</text>`;
  }
  const defs = `<defs><linearGradient id="veil${j}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pal.haze}" stop-opacity="0"/><stop offset="1" stop-color="${pal.haze}"/></linearGradient></defs>`;
  return `<svg class="pano" viewBox="0 ${-PANO_TOP} ${DW} ${PANO_TOP + PANO_BELOW}">${defs}${out}<g class="peaks">${lab}</g></svg>`;
}

// ───────────────────────── clouds ─────────────────────────
export const SKY_SPAN = 290; // du of sky the strips are designed for
export function cloudStrip(travel, far) {
  const H = travel + SKY_SPAN + 80, rng = rngFrom(far ? 9001 : 4004);
  let out = '';
  const palFor = (Y) => { const p = clamp((Y - SKY_SPAN * 0.45) / travel); const pal = paletteAt(S0 + p * (W.LEN - S0)); return far ? { ...pal, cloud: mix(pal.cloud, pal.skyLow, 0.25), cloudD: mix(pal.cloudD, pal.skyLow, 0.3) } : pal; };
  if (!far) { // the first sky of the walk: two warm cumulus peeping over the gorge walls
    const pal = palFor(120);
    out += cumulus(52, 150, 120, 62, pal, rng) + cumulus(338, 172, 150, 84, pal, rng);
  }
  let Y = far ? 150 : 290, side = rng() < 0.5 ? -1 : 1;
  while (Y < H - 20) {
    const pal = palFor(Y), km = pal.km, early = km < 5, late = km > 49;
    if (far) {
      const w = 60 + rng() * 80, x = rng() * DW;
      out += early || late ? stratus(x, Y, w * 1.8, pal, rng) : cumulus(x, Y, w, w * (0.34 + rng() * 0.16), pal, rng);
      Y += 34 + rng() * 60;
    } else {
      side = -side;
      const w = early ? 120 + rng() * 60 : late ? 130 + rng() * 80 : 170 + rng() * 130, x = DW / 2 + side * (60 + rng() * 120);
      if (early && rng() < 0.5) out += stratus(x, Y, w * 1.6, pal, rng);
      else out += cumulus(x, Y, w, w * (late ? 0.36 : 0.5 + rng() * 0.22), pal, rng);
      if (late && rng() < 0.7) out += stratus(DW - x, Y - 30, w * 1.3, pal, rng);
      Y += (early ? 90 : 120) + rng() * 110;
    }
  }
  return `<svg class="cl" viewBox="0 0 ${DW} ${H}" style="height:calc(var(--u)*${H})">${out}</svg>`;
}
function stratus(x, y, w, pal, rng) {
  const h = 5 + rng() * 5;
  return P(soft([[x - w / 2, y], [x - w * 0.2, y - h], [x + w * 0.25, y - h * 0.8], [x + w / 2, y - h * 0.1], [x + w * 0.2, y + h * 0.5], [x - w * 0.25, y + h * 0.45]]), pal.cloudD, ' fill-opacity=".8"')
    + P(soft([[x - w * 0.42, y - h * 0.2], [x - w * 0.15, y - h * 1.05], [x + w * 0.22, y - h * 0.9], [x + w * 0.42, y - h * 0.3], [x, y - h * 0.15]]), pal.cloud);
}
export function stars() {
  const rng = rngFrom(77); let d = '';
  for (let i = 0; i < 46; i++) d += dot(rng() * DW, rng() * 210, 0.45 + rng() * 0.7);
  return `<svg viewBox="0 0 ${DW} 240" preserveAspectRatio="xMidYMin slice">${P(d, '#fff6e6')}<path d="M300 58a13 13 0 1 0 12 19a10.5 10.5 0 0 1 -12 -19Z" fill="#fff1dc"/></svg>`;
}

// ───────────────────────── grasses and flowers brushing past ─────────────────────────
export function flyby(i, km) {
  const rng = rngFrom(hash(i, 2468)), pal = paletteAt(km), e = elevAt(clamp(km, 0, W.LEN));
  const dark = mix(pal.meadowD, pal.forest, 0.55), mid = mix(pal.meadowD, pal.meadow, 0.3), lit = pal.meadowL;
  let s = '';
  const blade = (x, h, lean, c, w) => S(`M${r1(x)} 0Q${r1(x + lean * 0.3)} ${r1(-h * 0.6)} ${r1(x + lean)} ${r1(-h)}`, c, w);
  const type = e > 2050 ? (rng() < 0.5 ? 'rock' : 'grass') : e > 1500 ? (rng() < 0.45 ? 'fir' : 'grass') : km > 8 && km < 36 && rng() < 0.3 ? 'wheat' : 'grass';
  if (type === 'fir') {
    const side = pal.shx > 0 ? -1 : 1;
    for (const [x, h] of [[-26, 70], [14, 104], [40, 58]]) s += `<path d="M${x - 2} ${-h * 0.08}h4V4h-4Z" fill="${pal.trunk}"/>` + P(firD(x, 0, h, rng), pal.forestD) + P(firLightD(x, 0, h, side), pal.forestL, ' fill-opacity=".75"');
  } else if (type === 'rock') {
    s += P(poly([[-34, 4], [-30, -20], [-12, -34], [12, -30], [30, -14], [36, 4]]), pal.rockD) + P(poly([[-12, -34], [12, -30], [30, -14], [6, -16], [-14, -22]]), mix(pal.rock, pal.snow, 0.4));
    for (let q = 0; q < 7; q++) { const x = -52 + rng() * 104, h = 16 + rng() * 18; s += blade(x, h, (rng() - 0.5) * 10, dark, 1.4) + P(dot(x + 1, -h - 2, 2.6), pal.flowerA); }
  } else if (type === 'wheat') {
    for (let q = 0; q < 16; q++) { const x = -48 + rng() * 96, h = 52 + rng() * 40, lean = (rng() - 0.5) * 22; s += blade(x, h, lean, mix(pal.gold2, pal.earth, 0.3), 1.6) + `<ellipse cx="${r1(x + lean)}" cy="${r1(-h - 6)}" rx="2.6" ry="8" fill="${pal.gold}" transform="rotate(${r1(lean)} ${r1(x + lean)} ${r1(-h)})"/>`; }
    for (let q = 0; q < 3; q++) { const x = -40 + rng() * 80, h = 40 + rng() * 30; s += blade(x, h, 3, dark, 1.3) + P(blob(x + 3, -h - 3, 5.5, 4.6, rng, 7, 0.25), '#e2543e') + P(dot(x + 3, -h - 3, 1.4), pal.ink); }
  } else {
    s += P(soft([[-56, 5], [-44, -9], [-12, -15], [22, -13], [48, -8], [56, 5]]), dark);
    for (let q = 0; q < 20; q++) { const x = -52 + rng() * 104, h = 26 + rng() * 54; s += blade(x, h, (rng() - 0.5) * 30, q % 3 === 0 ? lit : q % 3 === 1 ? mid : dark, 1.6 + rng() * 1.6); }
    const kinds = e > 1700 ? ['gentian', 'daisy', 'butter'] : ['daisy', 'butter', 'poppy', 'daisy'];
    for (let q = 0; q < 6; q++) {
      const x = -44 + rng() * 88, h = 44 + rng() * 46, kd = kinds[Math.floor(rng() * kinds.length)], fx = x + (rng() - 0.5) * 8, fy = -h;
      s += blade(x, h - 3, fx - x, dark, 1.3);
      if (kd === 'daisy') { let d = ''; for (let a = 0; a < 7; a++) d += dot(fx + Math.cos(a * 0.9) * 4.2, fy + Math.sin(a * 0.9) * 3.6, 2.5); s += P(d, pal.flowerA) + P(dot(fx, fy, 2.3), pal.flowerB); }
      else if (kd === 'butter') s += P(blob(fx, fy, 4.6, 4, rng, 6, 0.2), pal.flowerB) + P(dot(fx, fy, 1.3), mix(pal.flowerB, pal.roof, 0.5));
      else if (kd === 'poppy') s += P(blob(fx, fy, 6, 5, rng, 7, 0.25), '#e2543e') + P(dot(fx, fy + 0.5, 1.6), pal.ink);
      else s += P(soft([[fx - 3, fy - 5], [fx + 3, fy - 5], [fx + 2, fy + 4], [fx - 2, fy + 4]]), '#4b62c8') + P(dot(fx, fy - 4.5, 1.2), pal.flowerA);
    }
  }
  return `<svg viewBox="-60 -110 120 116">${s}</svg>`;
}

/** The little yellow train of the upper valley (an original drawing): three cars. */
export function trainSVG(km) {
  const pal = paletteAt(km), yel = mix('#f4c531', pal.gold, 0.15), red = mix('#d2452e', pal.roof, 0.3), ink = pal.ink;
  let s = '';
  for (let c = 0; c < 3; c++) {
    const x = c * 21;
    s += `<rect x="${x}" y="1.2" width="19.4" height="8.2" rx="1.4" fill="${yel}" stroke="${ink}" stroke-width=".5" stroke-opacity=".6"/>`
      + `<rect x="${x}" y="6.3" width="19.4" height="1.5" fill="${red}"/><rect x="${x + 1}" y="0" width="17.4" height="1.9" rx=".9" fill="${mix(pal.wallD, ink, 0.3)}"/>`;
    for (let w = 0; w < 4; w++) s += `<rect x="${x + 1.8 + w * 4.2}" y="2.9" width="3" height="2.6" rx=".4" fill="${mix(ink, pal.waterL, 0.35)}"/>`;
    s += `<circle cx="${x + 4}" cy="10" r="1.3" fill="${ink}"/><circle cx="${x + 15.4}" cy="10" r="1.3" fill="${ink}"/>`;
    if (c < 2) s += `<rect x="${x + 19.2}" y="5.4" width="2" height="1" fill="${ink}"/>`;
  }
  s += `<path d="M27 0l2 -3.2h4l2 3.2" fill="none" stroke="${ink}" stroke-width=".5"/>`;
  return `<svg viewBox="-1 -4 64 16">${s}</svg>`;
}

/** Slow cloud shadows that drift over the plain. */
export function cloudShadows() {
  const rng = rngFrom(606); let out = '';
  for (let i = 0; i < 4; i++) out += `<ellipse cx="${r1(60 + i * 150 + rng() * 60)}" cy="${r1(60 + rng() * 300)}" rx="${r1(90 + rng() * 60)}" ry="${r1(34 + rng() * 24)}" fill="url(#shade)"/>`;
  return `<svg viewBox="0 0 ${DW * 1.6} 420" preserveAspectRatio="none">${out}</svg>`;
}
/** A pale painted landscape for the margins of wide screens. */
export function marginArt() {
  const rng = rngFrom(31), pal = paletteAt(22), paper = '#f1e8d0', Wd = 1600, H = 520;
  let out = '';
  [[pal.far3, 0.62, 170, 46], [pal.far1, 0.6, 110, 34], [pal.meadow, 0.62, 64, 20], [pal.meadowD, 0.6, 26, 12]].forEach(([c, t, lift, amp], k) => {
    const pts = [];
    for (let x = -20; x <= Wd + 20; x += 40) pts.push([x, H - lift - amp * (noise(x / 190, k + 3) + 0.5 * noise(x / 70, k + 9))]);
    out += P(softOpen(pts) + `L${Wd + 20} ${H}L-20 ${H}Z`, mix(c, paper, t));
    if (k >= 2) { let fd = ''; for (let i = 0; i < 46; i++) { const x = rng() * Wd, q = pts[Math.min(pts.length - 1, Math.max(0, Math.round((x + 20) / 40)))]; fd += firD(x, q[1] + 6 + rng() * 30, 16 + rng() * 22, rng); } out += P(fd, mix(pal.forest, paper, 0.55 - k * 0.04)); }
  });
  const cp = { ...pal, cloud: '#fffdf4', cloudD: mix(pal.cloudD, paper, 0.55) };
  let cl = '';
  for (let i = 0; i < 5; i++) cl += cumulus(120 + i * 340 + rng() * 80, 150 + rng() * 120, 190 + rng() * 120, 100 + rng() * 60, cp, rng);
  return `<svg class="mhills" viewBox="0 0 ${Wd} ${H}" preserveAspectRatio="xMidYMax slice">${out}</svg><svg class="mclouds" viewBox="0 0 ${Wd} 420" preserveAspectRatio="xMidYMin slice">${cl}</svg>`;
}
