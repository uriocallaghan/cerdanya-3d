// Turns the baked JSON into Path2D objects and draws the whole spread.
// Everything is a closed path with a flat fill and an even ink outline.
import { INK, rng, fir, roundTree, bush, house, church, cow, sheep, haystack } from './glyphs.js';
import { buildSky, drawSky, drawForeground, SKY_TOP } from './sky.js';

export { SKY_TOP };
export const LOD_S = [0.86, 1.95]; // css px per world unit where detail level steps up

const PAL = {
  layer: { 1: '#dcebd2', 2: '#e2eddc', 3: '#bcd96c', 4: '#acd566', 5: '#86c45f', 6: '#d9e592', 7: '#d6cfe3', 8: '#ffffff' },
  field: ['#f2d36b', '#f8e9a6', '#cfe27c', '#9ccf5e', '#63b05a', '#b9d88e'],
  shade: { 3: '#7fb383', 4: '#72ad88', 5: '#5a9a80', 6: '#97bdae', 7: '#a79fd8', 8: '#c6d0f7' }, forestShade: '#1e5352',
  forest: '#2f6f52', forestLite: '#57a165', forestSh: '#1e5352', forestShLite: '#2f7466',
  round: '#5aa955', roundLite: '#8fcd67',
  water: '#63b4ec',
  wall: '#fff4d8', roofs: ['#dc5a3c', '#c94a36', '#e2714a', '#dc5a3c', '#7d8aa6'], slate: '#66769a',
};

function decode(a, Q) { const n = a.length >> 1, o = new Float32Array(n * 2); let x = 0, y = 0; for (let i = 0; i < n; i++) { x += a[2 * i]; y += a[2 * i + 1]; o[2 * i] = x / Q; o[2 * i + 1] = y / Q; } return o; }
function smoothClosed(p, c) { const n = c.length >> 1; if (n < 3) return; let mx = (c[2 * n - 2] + c[0]) / 2, my = (c[2 * n - 1] + c[1]) / 2; p.moveTo(mx, my); for (let i = 0; i < n; i++) { const j = (i + 1) % n; p.quadraticCurveTo(c[2 * i], c[2 * i + 1], (c[2 * i] + c[2 * j]) / 2, (c[2 * i + 1] + c[2 * j + 1]) / 2); } p.closePath(); }
function smoothOpen(p, c) { const n = c.length >> 1; if (n < 2) return; p.moveTo(c[0], c[1]); if (n === 2) { p.lineTo(c[2], c[3]); return; } p.lineTo((c[0] + c[2]) / 2, (c[1] + c[3]) / 2); for (let i = 1; i < n - 1; i++) p.quadraticCurveTo(c[2 * i], c[2 * i + 1], (c[2 * i] + c[2 * i + 2]) / 2, (c[2 * i + 1] + c[2 * i + 3]) / 2); p.lineTo(c[2 * n - 2], c[2 * n - 1]); }
function straightClosed(p, c) { const n = c.length >> 1; p.moveTo(c[0], c[1]); for (let i = 1; i < n; i++) p.lineTo(c[2 * i], c[2 * i + 1]); p.closePath(); }
const ringsPath = (rings, Q) => { const p = new Path2D(); for (const r of rings) smoothClosed(p, decode(r, Q)); return p; };

export function buildScene(D) {
  const Q = D.Q, W = D.W, H = D.H, S = { W, H, places: D.places };
  S.sky = buildSky(W, H, D.bot);
  S.layers = D.layers.map((l) => ({ c: l.c, path: ringsPath(l.rings, Q) }));
  S.forest = ringsPath(D.forest, Q); S.shadow = ringsPath(D.shadow, Q); S.lakes = ringsPath(D.lakes, Q);
  // ink lines by weight (0 fine … 3 skyline), inside / outland
  S.lines = []; for (let w = 0; w < 4; w++) for (let o = 0; o < 2; o++) S.lines.push({ w, o, path: new Path2D(), core: new Path2D() });
  S.struct = [0, 1, 2, 3].map(() => ({ path: new Path2D(), core: new Path2D() })); // ridge fine, ridge strong, crease
  for (const l of D.lines) {
    const c = decode(l.p, Q), L = l.t ? S.struct[l.t === 2 ? 2 : l.w] : S.lines[l.w * 2 + l.o]; smoothOpen(L.path, c);
    // slight taper: the middle 70 % of each stroke is re-inked a touch heavier
    const n = c.length >> 1; if (n >= 6) { const a = Math.floor(n * 0.16), b = Math.ceil(n * 0.84); smoothOpen(L.core, c.subarray(a * 2, b * 2)); }
  }
  S.rivers = [0, 1, 2, 3].map(() => new Path2D()); for (const r of D.rivers) smoothOpen(S.rivers[r.w], decode(r.p, Q));

  // fields: tiles of flat fills + one ink path
  const TILE = 260;
  S.fields = D.fields.map((polys) => {
    const tiles = new Map();
    for (const f of polys) {
      const c = decode(f.slice(1), D.QF); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < c.length; i += 2) { x0 = Math.min(x0, c[i]); x1 = Math.max(x1, c[i]); y0 = Math.min(y0, c[i + 1]); y1 = Math.max(y1, c[i + 1]); }
      const key = Math.floor((x0 + x1) / 2 / TILE) + ',' + Math.floor((y0 + y1) / 2 / TILE); let t = tiles.get(key);
      if (!t) tiles.set(key, (t = { x0: 1e9, y0: 1e9, x1: -1e9, y1: -1e9, fills: PAL.field.map(() => null), ink: new Path2D() }));
      t.x0 = Math.min(t.x0, x0); t.y0 = Math.min(t.y0, y0); t.x1 = Math.max(t.x1, x1); t.y1 = Math.max(t.y1, y1);
      straightClosed((t.fills[f[0]] ||= new Path2D()), c); straightClosed(t.ink, c);
    }
    return [...tiles.values()];
  });

  // grass ticks + flower dots
  S.tufts = D.tufts.map((a, li) => { const tiles = new Map(), u = [3.4, 2.1][li];
    for (let i = 0; i < a.length; i += 3) { const x = a[i] / 2, y = a[i + 1] / 2, k = a[i + 2], key = Math.floor(x / TILE) + ',' + Math.floor(y / TILE); let t = tiles.get(key);
      if (!t) { const tx = Math.floor(x / TILE) * TILE, ty = Math.floor(y / TILE) * TILE; tiles.set(key, (t = { x0: tx - 6, y0: ty - 6, x1: tx + TILE + 6, y1: ty + TILE + 6, ink: new Path2D(), f: [new Path2D(), new Path2D(), new Path2D()] })); }
      if (k === 0) { t.ink.moveTo(x - u * 0.7, y - u * 0.9); t.ink.lineTo(x - u * 0.25, y); t.ink.lineTo(x, y - u * 1.25); t.ink.moveTo(x + u * 0.3, y); t.ink.lineTo(x + u * 0.8, y - u * 0.8); }
      else { const f = t.f[k - 1], r = u * 0.3; for (const [dx, dy] of [[0, 0], [u * 1.1, -u * 0.5], [-u * 0.9, -u * 0.7], [u * 0.3, -u * 1.3]]) { f.moveTo(x + dx + r, y + dy); f.arc(x + dx, y + dy, r, 0, Math.PI * 2); } } }
    return [...tiles.values()]; });

  // row items per level of detail, back to front
  S.items = [0, 1, 2].map((lod) => buildItems(D, lod));
  return S;
}

const CHUNK = 240;
function buildItems(D, lod) {
  const items = [];
  // --- tree rows, chunked in x so zoomed-in views only touch what they show
  const th = [14.5, 9.2, 5.8][lod];
  for (const row of D.trees[lod]) {
    const y = row[0] / 2, chunks = new Map();
    const get = (x) => { const k = Math.floor(x / CHUNK); let c = chunks.get(k); if (!c) chunks.set(k, (c = { y: y + th * 0.3, x0: k * CHUNK - th, x1: (k + 1) * CHUNK + th, y0: y - th * 1.7, y1: y + th, t: 0, p: [new Path2D(), new Path2D(), new Path2D(), new Path2D(), new Path2D(), new Path2D()] })); return c; };
    for (let kind = 0; kind < 3; kind++) { const a = row[kind + 1]; let ax = 0;
      for (let i = 0; i < a.length; i += 2) { ax += a[i]; const x = ax / 2, yy = y + a[i + 1] / 2, v = (ax * 7 + row[0] * 13) >>> 0, c = get(x), h = th * (0.86 + ((v % 7) / 6) * 0.3);
        if (kind === 2) roundTree(c.p[4], c.p[5], x, yy, h * 0.82, v); else fir(c.p[kind * 2], c.p[kind * 2 + 1], x, yy, h, v); } }
    for (const c of chunks.values()) items.push(c);
  }
  // --- extras
  const u = [12.5, 8.4, 5.4][lod];
  D.extras.forEach((e, i) => {
    const [t, x, y, v] = e; if (lod === 0 && (i % 5 > 2 || t === 3 || t === 5)) return;
    const flip = v === 1 ? -1 : 1, it = { y, x0: x - u, x1: x + u, y0: y - u * 1.4, y1: y + u * 0.2, t: 1, kind: t, a: new Path2D(), b: new Path2D() };
    if (t === 0) fir(it.a, it.b, x, y, u * 1.12, v); else if (t === 1) roundTree(it.a, it.b, x, y, u * 0.95, v); else if (t === 2) { cow(it.a, it.b, x, y, u * (lod ? 0.66 : 0.9), flip); it.brown = v === 2; } else if (t === 3) sheep(it.a, it.b, x, y, u * (lod ? 0.6 : 0.85), flip); else if (t === 4) haystack(it.a, x, y, u * 0.46); else bush(it.a, x, y, u * 0.42);
    items.push(it);
  });
  // --- villages
  const hw = [11.5, 7.6, 5][lod];
  D.places.forEach((p, pi) => {
    const r = rng(1000 + pi * 97), big = p.k === 'village' || p.k === 'town';
    const n = p.p >= 4 ? [10, 17, 28][lod] : p.p === 3 ? [5, 8, 12][lod] : p.p === 2 ? [3, 5, 7][lod] : big ? [2, 3, 4][lod] : [1, 2, 3][lod];
    const w0 = hw * (p.p >= 4 ? 1.12 : p.p === 3 ? 1.05 : p.p === 2 ? 1 : 0.88);
    const rx = Math.sqrt(n) * w0 * 0.78, ry = Math.sqrt(n) * w0 * 0.36, pts = [];
    const hasChurch = p.p >= 3 || (p.p === 2 && lod >= 1);
    if (hasChurch) pts.push([0, 0, 2]);
    for (let k = 0; k < 400 && pts.length < n + (hasChurch ? 1 : 0); k++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()), x = Math.cos(a) * d * rx, y = Math.sin(a) * d * ry; let ok = true;
      for (const q of pts) if (Math.abs(q[0] - x) < w0 * (q[2] === 2 ? 1.25 : 0.92) && Math.abs(q[1] - y) < w0 * 0.34) { ok = false; break; }
      if (ok) pts.push([x, y, r() < 0.42 ? 1 : 0]);
    }
    p.top = [p.top?.[0] ?? 0, p.top?.[1] ?? 0, p.top?.[2] ?? 0]; p.top[lod] = ry + w0 * (hasChurch ? 1.9 : 0.9);
    if (p.p >= 4) { // the lake of Puigcerdà, north of the old town
      const it = { y: p.y - ry - w0 * 0.9, x0: p.x - rx, x1: p.x + rx, y0: p.y - ry - w0 * 2, y1: p.y, t: 3, a: new Path2D() };
      it.a.ellipse(p.x - rx * 0.1, p.y - ry - w0 * 0.75, w0 * 2.1, w0 * 0.72, 0, 0, Math.PI * 2); items.push(it);
    }
    for (const [dx, dy, kind] of pts) {
      const x = p.x + dx, y = p.y + dy, w = w0 * (kind === 2 ? (p.p >= 4 ? 1.25 : 1.05) : 0.85 + r() * 0.3), flip = r() < 0.5 ? -1 : 1;
      const it = { y, x0: x - w * 1.1, x1: x + w * 1.1, y0: y - w * 2.1, y1: y + 1, t: 2, wall: new Path2D(), roof: new Path2D(), dark: new Path2D(), slate: null, rc: Math.floor(r() * 5), detail: lod > 0 || p.p >= 3 };
      if (kind === 2) { it.slate = new Path2D(); church(it.wall, it.roof, it.slate, it.dark, x, y, w, flip); } else house(it.wall, it.roof, it.dark, x, y, w, kind, flip);
      items.push(it);
    }
  });
  items.sort((a, b) => a.y - b.y);
  return items;
}

let dotPattern = null;
function dots(ctx, s, dpr) {
  if (!dotPattern) { const c = document.createElement('canvas'); c.width = c.height = 16; const g = c.getContext('2d'); g.fillStyle = 'rgba(44,48,150,0.24)'; for (const [x, y] of [[4, 4], [12, 12]]) { g.beginPath(); g.arc(x, y, 2.1, 0, Math.PI * 2); g.fill(); } dotPattern = ctx.createPattern(c, 'repeat'); }
  // constant pitch on screen: undo the world scale on the pattern
  const k = 0.2 / s; // 16 px tile → 3.2 css px pitch, whatever the zoom dotPattern.setTransform(new DOMMatrix([k, 0, 0, k, 0, 0]));
  return dotPattern;
}

// view: {s, x, y} → screen = (world − [x,y])·s ; w,h in css px
export function drawScene(ctx, S, view, w, h, dpr) {
  const s = view.s, lod = s < LOD_S[0] ? 0 : s < LOD_S[1] ? 1 : 2;
  const vis = { x0: view.x, y0: view.y, x1: view.x + w / s, y1: view.y + h / s };
  const px = (base) => (base * Math.min(2.1, Math.max(0.78, Math.pow(s / 0.6, 0.36)))) / s; // ink weight in world units
  ctx.setTransform(dpr * s, 0, 0, dpr * s, -view.x * s * dpr, -view.y * s * dpr);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  drawSky(ctx, S.sky, S.W, px(1.1), vis);

  for (const l of S.layers) { ctx.fillStyle = PAL.layer[l.c]; ctx.fill(l.path); }
  // territory edge
  ctx.strokeStyle = INK; ctx.lineWidth = px(1.0); ctx.stroke(S.layers[2].path);
  // rock / snow edges: fine line
  ctx.lineWidth = px(0.55); ctx.strokeStyle = 'rgba(43,27,20,0.55)'; ctx.stroke(S.layers[6].path); ctx.stroke(S.layers[7].path);

  // forest masses, then the shadow side: one flat, hard-edged shape per mountain mass in which
  // every tone is swapped for its blue-violet counterpart, plus a faint print-dot screen
  ctx.fillStyle = PAL.forest; ctx.fill(S.forest);
  ctx.save(); ctx.clip(S.shadow);
  for (const l of S.layers) if (PAL.shade[l.c]) { ctx.fillStyle = PAL.shade[l.c]; ctx.fill(l.path); }
  ctx.fillStyle = PAL.forestShade; ctx.fill(S.forest);
  ctx.restore();

  // fields
  const F = S.fields[lod < 2 ? 0 : 1];
  for (const t of F) { if (t.x1 < vis.x0 || t.x0 > vis.x1 || t.y1 < vis.y0 || t.y0 > vis.y1) continue; for (let c = 0; c < t.fills.length; c++) if (t.fills[c]) { ctx.fillStyle = PAL.field[c]; ctx.fill(t.fills[c]); } }
  ctx.strokeStyle = lod === 0 ? 'rgba(43,27,20,0.42)' : 'rgba(43,27,20,0.7)'; ctx.lineWidth = px(lod === 0 ? 0.4 : 0.5);
  for (const t of F) { if (t.x1 < vis.x0 || t.x0 > vis.x1 || t.y1 < vis.y0 || t.y0 > vis.y1) continue; ctx.stroke(t.ink); }

  ctx.fillStyle = dots(ctx, s, dpr); ctx.fill(S.shadow);
  ctx.strokeStyle = INK; ctx.lineWidth = px(0.8); ctx.stroke(S.forest);

  // water: flat blue ribbons with ink banks
  const rw = [0.6, 1.0, 1.6, 2.5], r0 = lod === 0 ? 2 : lod === 1 ? 1 : 0;
  for (let i = r0; i < 4; i++) { ctx.strokeStyle = INK; ctx.lineWidth = px(rw[i] + 1.3); ctx.stroke(S.rivers[i]); }
  for (let i = r0; i < 4; i++) { ctx.strokeStyle = PAL.water; ctx.lineWidth = px(rw[i]); ctx.stroke(S.rivers[i]); }
  ctx.fillStyle = PAL.water; ctx.fill(S.lakes); ctx.strokeStyle = INK; ctx.lineWidth = px(0.9); ctx.stroke(S.lakes);

  // ink: silhouettes and creases; foreground heavier than background, outland in pale blue line
  const wt = [0.6, 0.85, 1.25, 1.6];
  for (const L of S.lines) {
    if (L.w === 0 && lod === 0) continue;
    ctx.strokeStyle = L.o ? (L.w === 3 ? '#4a6792' : 'rgba(74,103,146,0.6)') : INK;
    ctx.lineWidth = px(wt[L.w] * (L.o ? 0.8 : 1)); ctx.stroke(L.path);
    if (!L.o && L.w >= 1) { ctx.lineWidth = px(wt[L.w] * 1.45); ctx.stroke(L.core); }
  }

  // structure: ridgelines and gully creases, thin with a slightly heavier middle
  if (lod >= 0) { const st = S.struct; ctx.strokeStyle = INK;
    ctx.lineWidth = px(0.5); ctx.stroke(st[1].path); ctx.lineWidth = px(0.85); ctx.stroke(st[1].core);
    if (lod >= 1) { ctx.lineWidth = px(0.42); ctx.stroke(st[0].path); ctx.stroke(st[2].path); ctx.lineWidth = px(0.68); ctx.stroke(st[0].core); ctx.stroke(st[2].core); } }

  // meadow ticks and flowers
  if (lod >= 1) { const T = S.tufts[lod - 1]; ctx.strokeStyle = 'rgba(43,27,20,0.75)'; ctx.lineWidth = px(0.5);
    for (const t of T) { if (t.x1 < vis.x0 || t.x0 > vis.x1 || t.y1 < vis.y0 || t.y0 > vis.y1) continue; ctx.stroke(t.ink); ctx.fillStyle = '#ffffff'; ctx.fill(t.f[0]); ctx.fillStyle = '#ffd94f'; ctx.fill(t.f[1]); ctx.fillStyle = '#f08aa0'; ctx.fill(t.f[2]); } }

  // glyph rows, back to front
  const items = S.items[lod], lwT = px(0.62), lwH = px(0.8);
  for (let i = 0; i < items.length; i++) {
    const it = items[i]; if (it.y1 < vis.y0 || it.y0 > vis.y1 || it.x1 < vis.x0 || it.x0 > vis.x1) continue;
    if (it.t === 0) { const p = it.p; ctx.lineWidth = lwT; ctx.strokeStyle = INK;
      ctx.fillStyle = PAL.forestSh; ctx.fill(p[2]); ctx.fillStyle = PAL.forestShLite; ctx.fill(p[3]); ctx.stroke(p[2]);
      ctx.fillStyle = PAL.forest; ctx.fill(p[0]); ctx.fillStyle = PAL.forestLite; ctx.fill(p[1]); ctx.stroke(p[0]);
      ctx.fillStyle = PAL.round; ctx.fill(p[4]); ctx.fillStyle = PAL.roundLite; ctx.fill(p[5]); ctx.stroke(p[4]);
    } else if (it.t === 1) { ctx.lineWidth = lwT; ctx.strokeStyle = INK; const k = it.kind;
      if (k === 0) { ctx.fillStyle = PAL.forest; ctx.fill(it.a); ctx.fillStyle = PAL.forestLite; ctx.fill(it.b); ctx.stroke(it.a); }
      else if (k === 1) { ctx.fillStyle = PAL.round; ctx.fill(it.a); ctx.fillStyle = PAL.roundLite; ctx.fill(it.b); ctx.stroke(it.a); }
      else if (k === 2) { ctx.fillStyle = it.brown ? '#c98a4e' : '#fffaf0'; ctx.fill(it.a); ctx.fillStyle = it.brown ? '#fffaf0' : '#6b4a36'; ctx.fill(it.b); ctx.stroke(it.a); }
      else if (k === 3) { ctx.fillStyle = '#fffdf6'; ctx.fill(it.a); ctx.stroke(it.a); ctx.fillStyle = INK; ctx.fill(it.b); }
      else if (k === 4) { ctx.fillStyle = '#f0c75a'; ctx.fill(it.a); ctx.stroke(it.a); }
      else { ctx.fillStyle = '#4c9a58'; ctx.fill(it.a); ctx.stroke(it.a); }
    } else if (it.t === 2) { ctx.lineWidth = lwH; ctx.strokeStyle = INK;
      ctx.fillStyle = PAL.wall; ctx.fill(it.wall); ctx.stroke(it.wall);
      ctx.fillStyle = PAL.roofs[it.rc]; ctx.fill(it.roof); ctx.stroke(it.roof);
      if (it.slate) { ctx.fillStyle = PAL.slate; ctx.fill(it.slate); ctx.stroke(it.slate); }
      if (it.detail) { ctx.fillStyle = INK; ctx.fill(it.dark); }
    } else { ctx.fillStyle = PAL.water; ctx.fill(it.a); ctx.strokeStyle = INK; ctx.lineWidth = lwH; ctx.stroke(it.a); }
  }
  drawForeground(ctx, S.sky, S.H, px(1.1), vis);
  return lod;
}
