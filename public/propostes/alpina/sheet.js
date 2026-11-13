// The printed sheet: neatline with graduated border, title cartouche with scale bar,
// legend in Catalan, a shepherd vignette, north arrow and age spots. World units = z11 px.
export const FOXING = [];
const X0T = 1032, Y0T = 755;
export const lonToX = (lon) => ((lon + 180) / 360 * 2048 - X0T) * 256;
export const latToY = (lat) => { const s = Math.sin(lat * Math.PI / 180); return ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2048 - Y0T) * 256; };
const xToLon = (x) => (x / 256 + X0T) / 2048 * 360 - 180;
const yToLat = (y) => { const n = Math.PI - 2 * Math.PI * (y / 256 + Y0T) / 2048; return Math.atan(Math.sinh(n)) * 180 / Math.PI; };
const ll = (lon, lat) => [lonToX(lon), latToY(lat)];
const KM = 1000 / 56.3; // world units per km
const INK = 'rgb(40,32,30)', BROWN = 'rgb(92,64,46)', RED = 'rgb(196,58,40)', BLUE = 'rgb(46,100,160)';

function riverStretch(vec, lon, lat, half) {
  const [px, py] = ll(lon, lat); let best = null, bd = 1e9, bi = 0;
  for (const r of vec.rivers) { for (let i = 0; i < r.length; i += 3) { const d = Math.hypot(r[i] - px, r[i + 1] - py) - Math.log2(r[i + 2]) * 0.8; if (d < bd) { bd = d; best = r; bi = i / 3; } } }
  if (!best) return null; const n = best.length / 3; const a = Math.max(0, bi - half), b = Math.min(n - 1, bi + half);
  const raw = []; for (let i = a; i <= b; i++) raw.push([best[i * 3], best[i * 3 + 1]]);
  // heavy smoothing so lettering flows
  let p = raw; for (let it = 0; it < 6; it++) p = p.map((q, i) => i === 0 || i === p.length - 1 ? q : [(p[i - 1][0] + 2 * q[0] + p[i + 1][0]) / 4, (p[i - 1][1] + 2 * q[1] + p[i + 1][1]) / 4]);
  const out = []; for (let i = 0; i < p.length; i += 3) out.push(p[i]); out.push(p[p.length - 1]);
  if (out[0][0] > out[out.length - 1][0]) out.reverse();
  return out;
}

export function makeLayout(vec, aspect) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const l of vec.outline) for (let i = 0; i < l.length; i += 2) { x0 = Math.min(x0, l[i]); x1 = Math.max(x1, l[i]); y0 = Math.min(y0, l[i + 1]); y1 = Math.max(y1, l[i + 1]); }
  const F = { x0: Math.floor(x0 - 18), y0: Math.floor(y0 - 18), x1: Math.ceil(x1 + 18), y1: Math.ceil(y1 + 18) };
  const portrait = aspect < 0.9;
  const L = { frame: F, portrait, massifs: [], waters: [], reserved: [] };
  const cx = portrait ? lonToX(1.862) : (F.x0 + F.x1) / 2;
  if (portrait) {
    L.title = { x0: cx - 300, y0: F.y0 - 262, x1: cx + 300, y1: F.y0 - 30 };
    L.legend = { x0: cx - 310, y0: F.y1 + 34, x1: cx + 310, y1: F.y1 + 330, cols: 2 };
    L.vignette = { x0: F.x0 + 4, y0: F.y1 + 50, x1: cx - 322, y1: F.y1 + 316 };
    L.sheet = { x0: F.x0 - 42, y0: L.title.y0 - 44, x1: F.x1 + 42, y1: L.legend.y1 + 44 };
    L.initCx = cx; L.initWidth = 680;
  } else {
    const P = { x0: F.x1 + 40, x1: F.x1 + 350 };
    L.title = { x0: P.x0, y0: F.y0, x1: P.x1, y1: F.y0 + 232 };
    L.legend = { x0: P.x0, y0: F.y0 + 248, x1: P.x1, y1: F.y0 + 612, cols: 1 };
    L.vignette = { x0: P.x0 + 10, y0: F.y0 + 622, x1: P.x1 - 10, y1: Math.max(F.y1, F.y0 + 770) };
    L.sheet = { x0: F.x0 - 48, y0: F.y0 - 52, x1: P.x1 + 40, y1: Math.max(F.y1, L.vignette.y1) + 52 };
    L.initCx = (L.sheet.x0 + L.sheet.x1) / 2; L.initWidth = L.sheet.x1 - L.sheet.x0;
  }
  const S = L.sheet;
  L.reserved.push([L.title.x0, L.title.y0, L.title.x1, L.title.y1], [L.legend.x0, L.legend.y0, L.legend.x1, L.legend.y1]);
  // age spots
  let seed = 977; const R = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  FOXING.length = 0;
  for (let i = 0; i < 46; i++) { const r = 2 + R() ** 2 * 13; FOXING.push({ x: S.x0 + R() * (S.x1 - S.x0), y: S.y0 + R() * (S.y1 - S.y0), r, a: 0.12 + R() * 0.32 }); }
  for (let i = 0; i < 14; i++) { const e = R() * 4 | 0; const t = R(); const x = e === 0 ? S.x0 + 6 + R() * 30 : e === 1 ? S.x1 - 6 - R() * 30 : S.x0 + t * (S.x1 - S.x0); const y = e === 2 ? S.y0 + 6 + R() * 30 : e === 3 ? S.y1 - 6 - R() * 30 : S.y0 + t * (S.y1 - S.y0); FOXING.push({ x, y, r: 4 + R() * 16, a: 0.25 + R() * 0.3 }); }
  // massif lettering (world polylines)
  const M = (text, pts, size, minS, maxS) => L.massifs.push({ text, pts: pts.map((p) => ll(...p)), size, minS, maxS });
  M('SERRA DEL CADÍ', [[1.585, 42.318], [1.64, 42.309], [1.70, 42.306], [1.75, 42.304]], 11);
  M('SERRA DE MOIXERÓ', [[1.775, 42.318], [1.82, 42.322], [1.865, 42.334]], 10, 0.75);
  M('MASSÍS DEL CARLIT', [[1.875, 42.598], [1.92, 42.596], [1.97, 42.590]], 10.5);
  M('PUIGMAL', [[2.07, 42.398], [2.10, 42.395], [2.13, 42.394]], 11);
  M('C E R D A N Y A', [[1.79, 42.398], [1.86, 42.410], [1.94, 42.425], [2.01, 42.448]], 15, 0, 1.5);
  M('SERRA DEL PUIGPEDRÓS', [[1.72, 42.513], [1.76, 42.515], [1.80, 42.512]], 9, 0.9);
  M('TOSSA PLANA', [[1.62, 42.476], [1.66, 42.471], [1.70, 42.470]], 9, 1.0);
  M('VALL DE QUEROL', [[1.86, 42.53], [1.88, 42.505], [1.895, 42.48]], 8.5, 1.4);
  L.massifs = L.massifs.filter((m) => m.text !== 'C E R D A N Y A').concat(L.massifs.filter((m) => m.text === 'C E R D A N Y A'));
  const Wt = (text, pts, size, minS) => L.waters.push({ text, pts, size, minS });
  const segre = riverStretch(vec, 1.825, 42.383, 60); if (segre) Wt('Segre', segre, 12);
  const segre2 = riverStretch(vec, 2.005, 42.455, 40); if (segre2) Wt('Segre', segre2, 11, 1.6);
  const querol = riverStretch(vec, 1.893, 42.488, 40); if (querol) Wt('Riu de Querol', querol, 10, 1.1);
  const lk = vec.lakes || [];
  if (lk[0]) Wt('Estany de Lanós', [[lk[0].x - 34, lk[0].y + 4]], 10, 0.5);
  if (lk[1]) Wt('les Bulloses', [[lk[1].x + 4, lk[1].y + 12]], 10, 0.8);
  Wt('Estany de Puigcerdà', [ll(1.9306, 42.4385)], 9, 2.2);
  return L;
}

function rectHit(r, u0, v0, tw, m = 4) { return r.x1 >= u0 - m && r.x0 <= u0 + tw + m && r.y1 >= v0 - m && r.y0 <= v0 + tw + m; }

export function drawSheet(g, L, d, u0, v0, tw, SERIF) {
  const px = 1 / d; const F = L.frame;
  g.lineCap = 'butt'; g.lineJoin = 'miter';
  // ---- neatline + graduated border ----
  if (rectHit({ x0: F.x0 - 30, y0: F.y0 - 30, x1: F.x1 + 30, y1: F.y1 + 30 }, u0, v0, tw) && !(u0 > F.x0 + 10 && u0 + tw < F.x1 - 10 && v0 > F.y0 + 10 && v0 + tw < F.y1 - 10)) {
    const B = 6;
    g.strokeStyle = INK; g.lineWidth = Math.max(0.7 * px, 0.35); g.strokeRect(F.x0, F.y0, F.x1 - F.x0, F.y1 - F.y0);
    g.lineWidth = Math.max(1.6 * px, 1.1); g.strokeRect(F.x0 - B - 2.5, F.y0 - B - 2.5, F.x1 - F.x0 + 2 * B + 5, F.y1 - F.y0 + 2 * B + 5);
    g.lineWidth = Math.max(0.6 * px, 0.3); g.strokeRect(F.x0 - B, F.y0 - B, F.x1 - F.x0 + 2 * B, F.y1 - F.y0 + 2 * B);
    // minute bars
    g.fillStyle = INK;
    const lonA = xToLon(F.x0), lonB = xToLon(F.x1);
    for (let m = Math.ceil(lonA * 60); m < lonB * 60; m++) { if (m % 2) continue; const xa = lonToX(m / 60), xb = Math.min(F.x1, lonToX((m + 1) / 60)); g.fillRect(xa, F.y0 - B, xb - xa, B * 0.5); g.fillRect(xa, F.y1 + B * 0.5, xb - xa, B * 0.5); }
    const latA = yToLat(F.y1), latB = yToLat(F.y0);
    for (let m = Math.ceil(latA * 60); m < latB * 60; m++) { if (m % 2) continue; const ya = latToY(m / 60), yb = Math.max(F.y0, latToY((m + 1) / 60)); g.fillRect(F.x0 - B, yb, B * 0.5, ya - yb); g.fillRect(F.x1 + B * 0.5, yb, B * 0.5, ya - yb); }
    // labels every 5'
    g.font = `italic 9px ${SERIF}`; g.textBaseline = 'alphabetic';
    const fmt = (v) => { const deg = Math.floor(v + 1e-9); const mi = Math.round((v - deg) * 60); return `${deg}° ${String(mi).padStart(2, '0')}′`; };
    g.textAlign = 'center';
    for (let m = Math.ceil(lonA * 12); m <= lonB * 12; m++) { const x = lonToX(m / 12); g.fillText(fmt(m / 12) + ' E', x, F.y0 - B - 7); g.fillRect(x - 0.3, F.y0 - B - 4, 0.6, 4); g.fillText(fmt(m / 12) + ' E', x, F.y1 + B + 15); }
    for (let m = Math.ceil(latA * 12); m <= latB * 12; m++) { const y = latToY(m / 12); g.save(); g.translate(F.x0 - B - 6, y); g.rotate(-Math.PI / 2); g.fillText(fmt(m / 12) + ' N', 0, 0); g.restore(); g.save(); g.translate(F.x1 + B + 6, y); g.rotate(Math.PI / 2); g.fillText(fmt(m / 12) + ' N', 0, 0); g.restore(); }
  }
  if (rectHit(L.title, u0, v0, tw)) drawTitle(g, L.title, px, SERIF, L.portrait);
  if (rectHit(L.legend, u0, v0, tw)) drawLegend(g, L.legend, px, SERIF);
  if (rectHit(L.vignette, u0, v0, tw)) drawVignette(g, L.vignette, px);
}

function ornamentBox(g, r, px) {
  const w = r.x1 - r.x0, h = r.y1 - r.y0;
  g.fillStyle = 'rgba(250,244,226,0.55)'; g.fillRect(r.x0, r.y0, w, h);
  g.strokeStyle = INK; g.lineWidth = Math.max(1.4 * px, 1.2); g.strokeRect(r.x0, r.y0, w, h);
  g.lineWidth = Math.max(0.6 * px, 0.4); g.strokeRect(r.x0 + 4, r.y0 + 4, w - 8, h - 8);
  // corner fleurons
  for (const [cx, cy, sx, sy] of [[r.x0 + 4, r.y0 + 4, 1, 1], [r.x1 - 4, r.y0 + 4, -1, 1], [r.x0 + 4, r.y1 - 4, 1, -1], [r.x1 - 4, r.y1 - 4, -1, -1]]) {
    g.beginPath(); g.moveTo(cx + sx * 14, cy); g.quadraticCurveTo(cx + sx * 6, cy + sy * 6, cx, cy + sy * 14); g.stroke();
    g.beginPath(); g.arc(cx + sx * 6, cy + sy * 6, 1.6, 0, 6.283); g.fillStyle = INK; g.fill();
  }
}

function drawTitle(g, r, px, SERIF, portrait) {
  ornamentBox(g, r, px);
  const cx = (r.x0 + r.x1) / 2; const w = r.x1 - r.x0; let y = r.y0 + 34;
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = INK;
  g.font = `600 ${portrait ? 15 : 11.5}px ${SERIF}`; letterSpaced(g, 'MAPA D’EXCURSIONISTA', cx, y, portrait ? 6 : 3.2);
  y += portrait ? 58 : 46;
  g.font = `700 ${portrait ? 54 : 37}px ${SERIF}`; letterSpaced(g, 'CERDANYA', cx, y, portrait ? 7 : 3.5);
  // rule with diamond
  y += 16; g.strokeStyle = INK; g.lineWidth = Math.max(0.7 * px, 0.6);
  g.beginPath(); g.moveTo(cx - w * 0.3, y); g.lineTo(cx - 8, y); g.moveTo(cx + 8, y); g.lineTo(cx + w * 0.3, y); g.stroke();
  g.beginPath(); g.moveTo(cx, y - 4); g.lineTo(cx + 5, y); g.lineTo(cx, y + 4); g.lineTo(cx - 5, y); g.closePath(); g.fillStyle = RED; g.fill();
  y += 24; g.fillStyle = INK;
  g.font = `italic ${portrait ? 16 : 13}px ${SERIF}`; g.fillText('Puigmal · Carlit · Serra del Cadí', cx, y);
  y += portrait ? 21 : 18; g.font = `${portrait ? 12 : 10.5}px ${SERIF}`; g.fillStyle = BROWN;
  g.fillText('Alta i Baixa Cerdanya — Full de la vall del Segre', cx, y);
  // scale bar 0..10 km
  y += portrait ? 30 : 26; const len = 10 * KM, bx = cx - len / 2;
  g.fillStyle = INK; g.strokeStyle = INK; g.lineWidth = Math.max(0.6 * px, 0.5);
  for (let k = 0; k < 10; k++) { g.strokeRect(bx + k * KM, y, KM, 4); if (k % 2 === 0) g.fillRect(bx + k * KM, y, KM, 4); }
  g.font = `${portrait ? 10.5 : 9.5}px ${SERIF}`; g.textAlign = 'center';
  for (const k of [0, 2, 4, 6, 8, 10]) g.fillText(String(k), bx + k * KM, y - 3);
  g.textAlign = 'left'; g.fillText('km', bx + len + 5, y + 5);
  y += 20; g.textAlign = 'center'; g.font = `italic ${portrait ? 11 : 9.5}px ${SERIF}`;
  g.fillText('Escala aproximada 1 : 100.000 · Corbes de nivell cada 100 m', cx, y);
  y += portrait ? 16 : 14; g.fillText('Relleu en plumejat i ombra obliqua · Edició de 1954', cx, y);
  // north arrow
  const nx = r.x1 - (portrait ? 44 : 30), ny = r.y0 + (portrait ? 70 : 166);
  g.fillStyle = INK; g.beginPath(); g.moveTo(nx, ny - 26); g.lineTo(nx + 7, ny + 8); g.lineTo(nx, ny + 2); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(nx, ny - 26); g.lineTo(nx - 7, ny + 8); g.lineTo(nx, ny + 2); g.closePath(); g.lineWidth = Math.max(0.6 * px, 0.5); g.stroke();
  g.font = `600 12px ${SERIF}`; g.textAlign = 'center'; g.fillText('N', nx, ny - 30);
  g.beginPath(); g.arc(nx, ny - 4, 15, 0, 6.283); g.stroke();
  // little sprig on the left
  const sx = r.x0 + (portrait ? 46 : 26), sy = r.y0 + (portrait ? 72 : 172);
  if (portrait) { drawFir(g, sx, sy, 22, px); drawFir(g, sx + 14, sy + 6, 15, px); }
}
function letterSpaced(g, t, cx, y, sp) {
  const ws = [...t].map((c) => g.measureText(c).width); const tot = ws.reduce((a, b) => a + b, 0) + sp * (ws.length - 1);
  let x = cx - tot / 2; const al = g.textAlign; g.textAlign = 'left';
  [...t].forEach((c, i) => { g.fillText(c, x, y); x += ws[i] + sp; }); g.textAlign = al;
}
function drawFir(g, x, y, h, px) {
  g.strokeStyle = 'rgb(62,110,66)'; g.lineWidth = Math.max(0.8 * px, 0.7);
  g.beginPath(); g.moveTo(x, y - h); g.lineTo(x, y + h * 0.35);
  for (let i = 0; i < 6; i++) { const yy = y - h + (i + 1) * h * 0.2, ww = (i + 1) * h * 0.07; g.moveTo(x - ww, yy + ww * 0.6); g.lineTo(x, yy); g.lineTo(x + ww, yy + ww * 0.6); }
  g.stroke();
}

function drawLegend(g, r, px, SERIF) {
  ornamentBox(g, r, px);
  const cx = (r.x0 + r.x1) / 2; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.fillStyle = INK;
  const big = r.cols === 2;
  g.font = `600 ${big ? 16 : 14}px ${SERIF}`; letterSpaced(g, 'LLEGENDA', cx, r.y0 + (big ? 34 : 30), 5);
  const items = [
    ['town', 'Vila, poble i església'], ['road', 'Camí ramader / carretera vella'], ['path', 'Sender i corriol'],
    ['river', 'Riu i torrent'], ['lake', 'Estany'], ['forest', 'Bosc'], ['meadow', 'Prats i conreus'],
    ['rock', 'Roca, tartera i cingle'], ['snow', 'Congesta de neu'], ['contour', 'Corba de nivell (100 m)'],
    ['hach', 'Relleu en plumejat'], ['peak', 'Cim i cota'], ['border', 'Límit de la Cerdanya'], ['front', 'Frontera d’estat'],
  ];
  const cols = r.cols, rowH = big ? 31 : 21.5, colW = (r.x1 - r.x0 - 30) / cols; const top = r.y0 + (big ? 58 : 52);
  const rows = Math.ceil(items.length / cols);
  items.forEach(([kind, label], i) => {
    const c = Math.floor(i / rows), rr = i % rows; const x = r.x0 + 22 + c * colW, y = top + rr * rowH;
    legendSymbol(g, kind, x, y, px, big ? 42 : 36);
    g.fillStyle = INK; g.textAlign = 'left'; g.font = `${big ? 16.5 : 12.5}px ${SERIF}`; g.fillText(label, x + (big ? 54 : 44), y + 5.5);
  });
}
function legendSymbol(g, kind, x, y, px, w) {
  const h = 13; g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  const box = () => { g.fillRect(x, y - h / 2, w, h); };
  if (kind === 'town') { g.fillStyle = INK; for (const [a, b, c, d] of [[2, -3, 5, 3], [8, -4, 4, 4], [13, -2, 6, 3], [9, 1, 5, 3], [21, -1, 4, 3]]) g.fillRect(x + a, y + b, c, d); g.strokeStyle = INK; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x + 32, y - 6); g.lineTo(x + 32, y + 4); g.moveTo(x + 29, y - 3); g.lineTo(x + 35, y - 3); g.stroke(); }
  if (kind === 'road') { g.strokeStyle = RED; g.lineWidth = 1.6; g.setLineDash([6, 3.5]); g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.stroke(); }
  if (kind === 'path') { g.strokeStyle = RED; g.lineWidth = 1.5; g.setLineDash([1.5, 2.6]); g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.stroke(); }
  if (kind === 'river') { g.strokeStyle = BLUE; g.lineWidth = 3.6; g.beginPath(); g.moveTo(x, y + 2); g.bezierCurveTo(x + 12, y - 5, x + 24, y + 6, x + w, y - 2); g.stroke(); g.strokeStyle = 'rgb(190,222,236)'; g.lineWidth = 1.8; g.stroke(); g.lineWidth = 0.9; g.strokeStyle = BLUE; g.beginPath(); g.moveTo(x, y + 6); g.lineTo(x + w * 0.5, y + 5); g.stroke(); }
  if (kind === 'lake') { g.fillStyle = 'rgb(176,212,228)'; g.beginPath(); g.ellipse(x + w / 2, y, w / 2, h / 2, 0, 0, 6.283); g.fill(); g.strokeStyle = BLUE; g.lineWidth = 1; g.stroke(); g.lineWidth = 0.5; g.beginPath(); g.ellipse(x + w / 2, y, w / 2 - 2.5, h / 2 - 2.5, 0, 0, 6.283); g.stroke(); g.beginPath(); g.ellipse(x + w / 2, y, w / 2 - 5, h / 2 - 4.6, 0, 0, 6.283); g.stroke(); }
  if (kind === 'forest') { g.fillStyle = 'rgb(168,202,140)'; box(); g.strokeStyle = 'rgb(70,122,72)'; g.lineWidth = 0.8; for (let i = 0; i < 5; i++) { const tx = x + 4 + i * 8, ty = y + (i % 2 ? 2 : -1); g.beginPath(); g.moveTo(tx - 2.2, ty + 2); g.lineTo(tx, ty - 3.5); g.lineTo(tx + 2.2, ty + 2); g.moveTo(tx, ty + 2); g.lineTo(tx, ty + 4); g.stroke(); } }
  if (kind === 'meadow') { g.fillStyle = 'rgb(229,233,186)'; box(); g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 0.4; g.strokeRect(x, y - h / 2, w, h); }
  if (kind === 'rock') { g.fillStyle = 'rgb(222,212,196)'; box(); g.fillStyle = 'rgb(64,48,44)'; for (let i = 0; i < 7; i++) { const tx = x + 3 + i * 5.5; g.beginPath(); g.moveTo(tx, y - 6); g.lineTo(tx + 2.4, y - 6); g.lineTo(tx + 0.8, y + 5); g.closePath(); g.fill(); } }
  if (kind === 'snow') { g.fillStyle = 'rgb(240,244,244)'; box(); g.fillStyle = BLUE; for (let i = 0; i < 18; i++) { g.fillRect(x + i * (w / 18), y - h / 2, 0.9, 0.9); g.fillRect(x + i * (w / 18), y + h / 2 - 1, 0.9, 0.9); } }
  if (kind === 'contour') { g.strokeStyle = 'rgba(150,100,60,0.9)'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(x, y + 3); g.bezierCurveTo(x + 14, y - 6, x + 26, y + 6, x + w, y - 3); g.stroke(); }
  if (kind === 'hach') { g.fillStyle = 'rgb(96,72,58)'; for (let i = 0; i < 12; i++) { const tx = x + 2 + i * 3.3, ww = 1.6 - (i / 12) * 0.9; g.beginPath(); g.moveTo(tx - ww / 2, y - 6); g.lineTo(tx + ww / 2, y - 6); g.lineTo(tx + 0.15, y + 6); g.lineTo(tx - 0.15, y + 6); g.closePath(); g.fill(); } }
  if (kind === 'peak') { g.strokeStyle = INK; g.fillStyle = INK; g.lineWidth = 0.9; g.beginPath(); g.arc(x + 8, y, 1.6, 0, 6.283); g.fill(); g.beginPath(); g.moveTo(x + 8, y - 4.5); g.lineTo(x + 12, y + 2.5); g.lineTo(x + 4, y + 2.5); g.closePath(); g.stroke(); g.font = `italic 10px serif`; g.textAlign = 'left'; g.fillText('2910', x + 15, y + 4); }
  if (kind === 'border') { g.strokeStyle = 'rgba(214,120,128,0.35)'; g.lineWidth = 7; g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.stroke(); g.strokeStyle = 'rgba(70,52,60,0.9)'; g.lineWidth = 1.7; g.setLineDash([0.1, 3.2]); g.stroke(); }
  if (kind === 'front') { g.strokeStyle = 'rgba(60,44,52,0.85)'; g.lineWidth = 1.1; g.setLineDash([7, 2.5, 1, 2.5]); g.beginPath(); g.moveTo(x, y); g.lineTo(x + w, y); g.stroke(); }
  g.restore();
}

// Vignette: a shepherd with his crook and a little flock under the mountains, engraved in brown ink.
function drawVignette(g, r, px) {
  const w = r.x1 - r.x0, h = r.y1 - r.y0; const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2;
  const sc = Math.min(w / 210, h / 150); if (sc <= 0.2) return;
  g.save(); g.translate(cx - 105 * sc, cy - 75 * sc); g.scale(sc, sc);
  const lw = Math.max(0.55, 0.8 * px / sc);
  // oval frame
  g.beginPath(); g.ellipse(105, 75, 100, 70, 0, 0, 6.283); g.fillStyle = 'rgba(250,244,226,0.6)'; g.fill();
  g.save(); g.clip();
  g.strokeStyle = 'rgba(92,64,46,0.55)'; g.lineWidth = lw * 0.7;
  for (let y = 10; y < 60; y += 3.2) { g.beginPath(); g.moveTo(0, y); g.lineTo(210, y); g.stroke(); } // sky ruling
  // cloud knocked out of the sky
  g.fillStyle = 'rgb(248,241,222)'; g.beginPath(); for (const [x, y, rr] of [[140, 28, 9], [151, 23, 11], [163, 28, 8], [130, 32, 6], [172, 32, 6]]) { g.moveTo(x + rr, y); g.arc(x, y, rr, 0, 6.283); } g.fill(); g.fillRect(124, 30, 54, 6);
  // mountains (Cadí-like wall) with hachure
  const ridge = [[0, 70], [18, 58], [30, 62], [44, 46], [56, 52], [70, 40], [84, 47], [98, 36], [112, 44], [126, 38], [140, 50], [160, 45], [182, 56], [210, 52]];
  g.beginPath(); g.moveTo(0, 150); for (const [x, y] of ridge) g.lineTo(x, y); g.lineTo(210, 150); g.closePath(); g.fillStyle = 'rgb(246,238,214)'; g.fill();
  g.strokeStyle = 'rgb(92,64,46)'; g.lineWidth = lw; g.beginPath(); ridge.forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.stroke();
  for (let i = 0; i < ridge.length - 1; i++) { const [x0, y0] = ridge[i], [x1, y1] = ridge[i + 1]; for (let t = 0; t < 1; t += 0.12) { const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t; const shade = y1 > y0 ? 1 : 0.5; g.lineWidth = lw * (0.6 + shade * 0.7); g.beginPath(); g.moveTo(x, y + 1); g.lineTo(x + (y1 > y0 ? 2 : -1), y + 7 + shade * 6); g.stroke(); } }
  // meadow
  g.beginPath(); g.moveTo(0, 96); g.bezierCurveTo(60, 86, 140, 92, 210, 84); g.lineTo(210, 150); g.lineTo(0, 150); g.closePath(); g.fillStyle = 'rgb(214,226,170)'; g.fill();
  g.strokeStyle = 'rgba(92,64,46,0.7)'; g.lineWidth = lw * 0.8; g.beginPath(); g.moveTo(0, 96); g.bezierCurveTo(60, 86, 140, 92, 210, 84); g.stroke();
  for (let i = 0; i < 40; i++) { const x = (i * 53) % 205 + 3, y = 100 + ((i * 37) % 40); g.beginPath(); g.moveTo(x, y); g.lineTo(x - 1, y - 3); g.moveTo(x + 2, y); g.lineTo(x + 3, y - 3); g.stroke(); }
  // firs
  for (const [x, y, s] of [[22, 92, 22], [34, 96, 17], [188, 88, 20]]) { g.fillStyle = 'rgb(120,160,104)'; g.beginPath(); g.moveTo(x, y - s); g.lineTo(x + s * 0.35, y); g.lineTo(x - s * 0.35, y); g.closePath(); g.fill(); g.strokeStyle = 'rgb(56,92,58)'; g.lineWidth = lw; g.stroke(); g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 4); g.stroke(); }
  // sheep
  const sheep = (x, y, s, flip) => {
    g.save(); g.translate(x, y); g.scale(flip ? -s : s, s);
    g.fillStyle = 'rgb(252,248,236)'; g.strokeStyle = 'rgb(60,44,36)'; g.lineWidth = lw / s;
    g.beginPath(); for (let a = 0; a < 10; a++) { const t = a / 10 * Math.PI * 2; const bx = Math.cos(t) * 9, by = Math.sin(t) * 5.5 - 6; g.moveTo(bx + 3, by); g.arc(bx, by, 3, 0, 6.283); } g.fill();
    g.beginPath(); g.ellipse(0, -6, 10, 6.5, 0, 0, 6.283); g.fill(); g.stroke();
    g.fillStyle = 'rgb(48,36,30)'; g.beginPath(); g.ellipse(11, -8, 3.2, 2.3, 0.4, 0, 6.283); g.fill();
    g.lineWidth = 1.3 / s * lw; g.beginPath(); for (const lx of [-6, -3, 4, 7]) { g.moveTo(lx, -1); g.lineTo(lx, 4); } g.stroke(); g.restore();
  };
  sheep(120, 122, 1, false); sheep(146, 116, 0.85, true); sheep(165, 128, 1.05, false); sheep(98, 132, 0.8, true);
  // shepherd
  g.save(); g.translate(70, 128);
  g.strokeStyle = 'rgb(48,34,28)'; g.lineWidth = lw * 1.1;
  g.fillStyle = 'rgb(120,82,58)'; g.beginPath(); g.moveTo(-8, -6); g.lineTo(-3, -34); g.lineTo(5, -34); g.lineTo(10, -6); g.closePath(); g.fill(); g.stroke(); // cape
  g.fillStyle = 'rgb(232,206,170)'; g.beginPath(); g.arc(1, -39, 4.4, 0, 6.283); g.fill(); g.stroke(); // head
  g.fillStyle = 'rgb(70,50,40)'; g.beginPath(); g.ellipse(1, -43, 8, 2, 0, 0, 6.283); g.fill(); g.beginPath(); g.ellipse(1, -45, 4, 3, 0, Math.PI, 0); g.fill(); // hat
  g.fillStyle = RED; g.fillRect(-2, -32, 7, 3); // red sash
  g.beginPath(); g.moveTo(-3, -6); g.lineTo(-4, 4); g.moveTo(5, -6); g.lineTo(6, 4); g.stroke(); // legs
  g.lineWidth = lw * 1.3; g.beginPath(); g.moveTo(14, 4); g.lineTo(12, -48); g.arc(16, -48, 4, Math.PI, Math.PI * 2.1); g.stroke(); // crook
  g.beginPath(); g.moveTo(5, -27); g.lineTo(12.5, -24); g.stroke(); // arm
  g.restore();
  // dog
  g.save(); g.translate(46, 132); g.fillStyle = 'rgb(60,44,36)'; g.beginPath(); g.ellipse(0, -5, 7, 3.4, 0, 0, 6.283); g.fill(); g.beginPath(); g.arc(7, -9, 2.8, 0, 6.283); g.fill(); g.strokeStyle = 'rgb(60,44,36)'; g.lineWidth = lw * 1.2; g.beginPath(); g.moveTo(-5, -3); g.lineTo(-6, 2); g.moveTo(4, -3); g.lineTo(5, 2); g.moveTo(-7, -6); g.quadraticCurveTo(-12, -10, -11, -4); g.stroke(); g.restore();
  g.restore();
  g.strokeStyle = 'rgb(48,34,28)'; g.lineWidth = Math.max(1.2 * px / sc, 1); g.beginPath(); g.ellipse(105, 75, 100, 70, 0, 0, 6.283); g.stroke();
  g.lineWidth = Math.max(0.5 * px / sc, 0.4); g.beginPath(); g.ellipse(105, 75, 104, 74, 0, 0, 6.283); g.stroke();
  g.font = 'italic 9px serif'; g.fillStyle = 'rgb(48,34,28)'; g.textAlign = 'center'; g.fillText('Pastor a les pletes d’estiu', 105, 160);
  g.restore();
}
