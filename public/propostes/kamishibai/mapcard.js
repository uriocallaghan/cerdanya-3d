// The last card: a little illustrated map of the valley, painted from the same DEM and
// land cover, with Laia's route (numbered spots = the cards) and every village name.
import { GW, GH, MPP, EXAG, lonToX, latToY, hash2, vnoise } from './terrain.js';
import { hex, mix, css, rng, conifer } from './painter.js';
import { HAND, roundRect } from './villages.js';

const X0 = 225, X1 = 1125, Y0 = 95, Y1 = 790; // grid crop around the territory

export function paintMapCard(g, T, places, cards, W, H) {
  const k = W / 720;
  // fit the crop into the card keeping proportions
  const sc = Math.min(W / (X1 - X0), H / (Y1 - Y0)) * 0.97;
  const ox = (W - (X1 - X0) * sc) / 2, oy = (H - (Y1 - Y0) * sc) / 2 + 6 * k;
  const toS = (gx, gy) => [ox + (gx - X0) * sc, oy + (gy - Y0) * sc];
  const toG = (sx, sy) => [X0 + (sx - ox) / sc, Y0 + (sy - oy) / sc];
  // paper
  g.fillStyle = '#f6ead0'; g.fillRect(0, 0, W, H);
  const R = rng(42);
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(150,110,70,${0.03 + R() * 0.04})`; g.fillRect(R() * W, R() * H, 1 + R() * 2, 1); }
  // terrain, per pixel, three tones per material
  const img = g.getImageData(0, 0, W, H), d = img.data;
  const sun = [-0.55, -0.6, 0.58];
  const C = {
    meadow: ['#6fa860', '#9cc85e', '#c4dc78'], forest: ['#2a5e4e', '#3a7656', '#58905a'], rock: ['#a49cb4', '#c8bcb0', '#eadcc0'],
    field: ['#c4b46c', '#e0cc7c', '#f0e09a'], snow: ['#c4cce8', '#eef0f8', '#ffffff'],
  };
  for (const kk in C) C[kk] = C[kk].map(hex);
  for (let sy = 0; sy < H; sy++) for (let sx = 0; sx < W; sx++) {
    const [gx, gy] = toG(sx + 0.5, sy + 0.5);
    if (gx < 1 || gy < 1 || gx > GW - 2 || gy > GH - 2 || !T.isInside(gx, gy)) continue;
    const e = 1;
    const hx = (T.height(gx + e, gy, T.hs) - T.height(gx - e, gy, T.hs)) / (2 * MPP), hy = (T.height(gx, gy + e, T.hs) - T.height(gx, gy - e, T.hs)) / (2 * MPP);
    const inv = 1 / Math.sqrt(hx * hx * 4 + hy * hy * 4 + 1);
    const lam = (-hx * 2 * sun[0] - hy * 2 * sun[1] + sun[2]) * inv;
    const h = 1000 + (T.height(gx, gy) - 1000) / EXAG;
    const cls = T.coverAt(gx + (vnoise(gx * 0.4, gy * 0.4) - 0.5) * 1.2, gy);
    let mat = cls === 2 ? 'forest' : cls === 6 ? 'field' : 'meadow';
    if (h > 2250 + vnoise(gx * 0.1, gy * 0.1) * 200) mat = 'rock';
    if (h > 2720 && vnoise(gx * 0.6, gy * 0.6) > 0.4) mat = 'snow';
    const sm = (a, x) => { const t = Math.min(1, Math.max(0, (x - a) / 0.05)); return t * t * (3 - 2 * t); };
    const t1 = sm(0.4, lam), t2 = sm(0.64, lam);
    let col = t1 < 1 ? mix(C[mat][0], C[mat][1], t1) : mix(C[mat][1], C[mat][2], t2);
    if (cls === 5) col = hex('#5a9ae0');
    const v = 1 + (vnoise(sx * 0.08, sy * 0.5) - 0.5) * 0.06;
    const o = (sy * W + sx) * 4;
    d[o] = col[0] * 255 * v; d[o + 1] = col[1] * 255 * v; d[o + 2] = col[2] * 255 * v; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  // a few painted trees on the forests
  for (let i = 0; i < 1400; i++) {
    const sx = R() * W, sy = R() * H, [gx, gy] = toG(sx, sy);
    if (!T.isInside(gx, gy) || T.coverAt(gx, gy) !== 2) continue;
    conifer(g, sx, sy, (6 + R() * 4) * k, '#1f4a40', '#2f6a4f', '#5a9a5a', R);
  }
  // outline of the territory: a brown dashed border
  g.save();
  g.strokeStyle = 'rgba(120,70,40,0.75)'; g.lineWidth = 1.6 * k; g.setLineDash([5 * k, 4 * k]);
  g.beginPath();
  for (let sy = 0; sy < H; sy += 2) for (let sx = 0; sx < W; sx += 2) {
    const [a, b] = toG(sx, sy), [c, dd] = toG(sx + 2, sy);
    if (T.isInside(a, b) !== T.isInside(c, dd)) g.rect(sx + 1, sy, 0.6, 0.6);
  }
  g.stroke(); g.restore();
  // peaks
  const peaks = [['Carlit', 1.9339, 42.5717], ['Puigmal', 2.1167, 42.3833], ['Tosa d’Alp', 1.8857, 42.3233], ['Serra del Cadí', 1.715, 42.305]];
  g.font = `italic ${Math.round(11 * k)}px ${HAND}`; g.textAlign = 'center';
  for (const [n, lo, la] of peaks) {
    const [x, y] = toS(lonToX(lo), latToY(la));
    g.fillStyle = '#7a6a8a'; g.beginPath(); g.moveTo(x - 7 * k, y + 4 * k); g.lineTo(x, y - 8 * k); g.lineTo(x + 7 * k, y + 4 * k); g.closePath(); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x - 2.5 * k, y - 3.5 * k); g.lineTo(x, y - 8 * k); g.lineTo(x + 2.5 * k, y - 3.5 * k); g.closePath(); g.fill();
    g.fillStyle = 'rgba(70,50,70,0.85)'; g.fillText(n, x, y + 15 * k);
  }
  // Laia's route: a dotted red path linking the viewpoints
  const spots = [];
  for (const c of cards) if (c.lon || c.target) {
    let lo = c.lon, la = c.lat;
    if (c.target) { lo = c.target[0]; la = c.target[1]; }
    if (c.kind === 'title') continue;
    const [x, y] = toS(lonToX(lo), latToY(la));
    spots.push({ x, y, n: c.n, c });
  }
  g.strokeStyle = 'rgba(200,50,40,0.85)'; g.lineWidth = 2.2 * k; g.setLineDash([2 * k, 5 * k]); g.lineCap = 'round';
  g.beginPath(); spots.forEach((s, i) => { if (!i) g.moveTo(s.x, s.y); else { const p = spots[i - 1]; g.quadraticCurveTo((p.x + s.x) / 2 + (s.y - p.y) * 0.15, (p.y + s.y) / 2 - (s.x - p.x) * 0.15, s.x, s.y); } }); g.stroke();
  g.setLineDash([]);
  const hits = [];
  // village names (priority ≥ 2), placed greedily to avoid pile-ups
  const rects = spots.map((s) => ({ x: s.x - 11 * k, y: s.y - 11 * k, w: 22 * k, h: 22 * k }));
  const list = places.filter((p) => p.priority >= 2).sort((a, b) => b.priority - a.priority);
  const free = (r) => r.x > 2 && r.y > 2 && r.x + r.w < W - 2 && r.y + r.h < H - 2 && !rects.some((q) => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y);
  const placed = [];
  for (const p of list) {
    const [x, y] = toS(lonToX(p.coords[0]), latToY(p.coords[1]));
    const fs = Math.round((p.priority >= 4 ? 15 : p.priority >= 3 ? 13 : 10.5) * k);
    g.font = `${p.priority >= 3 ? 'bold ' : ''}${fs}px ${HAND}`;
    const tw = g.measureText(p.name).width, th = fs * 1.15;
    const cands = [[x + 5 * k, y - th / 2], [x - 5 * k - tw, y - th / 2], [x - tw / 2, y - th - 5 * k], [x - tw / 2, y + 5 * k], [x + 5 * k, y - th], [x - 5 * k - tw, y], [x + 4 * k, y + 2 * k], [x - tw - 4 * k, y - th - 2 * k]];
    for (const m of [2, 3]) cands.push([x + 5 * k * m, y - th / 2], [x - 5 * k * m - tw, y - th / 2], [x - tw / 2, y - th - 5 * k * m], [x - tw / 2, y + 5 * k * m], [x + 4 * k * m, y + 4 * k * m], [x - tw - 4 * k * m, y - th - 4 * k * m], [x + 4 * k * m, y - th - 4 * k * m], [x - tw - 4 * k * m, y + 4 * k * m]);
    let pos = null;
    for (const [cx, cy] of cands) { const r = { x: cx - 2, y: cy - 1, w: tw + 4, h: th + 2 }; if (free(r)) { pos = [cx, cy, r]; break; } }
    if (!pos) { const r = { x: x + 5 * k, y: y - th / 2, w: tw + 4, h: th + 2 }; pos = [x + 5 * k, y - th / 2, r]; }
    rects.push(pos[2]);
    placed.push({ p, x, y, pos, tw, th, fs });
  }
  for (const { x, y } of placed) { // house dots first, so no dot covers a name
    g.fillStyle = '#fff4dc'; g.fillRect(x - 3 * k, y - 2 * k, 6 * k, 5 * k);
    g.fillStyle = '#c4553a'; g.beginPath(); g.moveTo(x - 4 * k, y - 1.5 * k); g.lineTo(x, y - 5.5 * k); g.lineTo(x + 4 * k, y - 1.5 * k); g.closePath(); g.fill();
  }
  for (const { p, x, y, pos, tw, th, fs } of placed) {
    g.font = `${p.priority >= 3 ? 'bold ' : ''}${fs}px ${HAND}`;
    g.textAlign = 'left'; g.textBaseline = 'top';
    if (Math.hypot(pos[0] + tw / 2 - x, pos[1] + th / 2 - y) > tw / 2 + 12 * k) { g.strokeStyle = 'rgba(90,52,36,0.6)'; g.lineWidth = 1 * k; g.beginPath(); g.moveTo(x, y); g.lineTo(Math.max(pos[0], Math.min(pos[0] + tw, x)), Math.max(pos[1], Math.min(pos[1] + th, y))); g.stroke(); }
    g.fillStyle = 'rgba(255,248,230,0.8)'; roundRect(g, pos[0] - 2, pos[1] - 1, tw + 4, th + 2, 3 * k); g.fill();
    g.fillStyle = '#4a2c22'; g.fillText(p.name, pos[0], pos[1] + fs * 0.05);
    hits.push({ x: Math.min(pos[2].x, x - 6 * k), y: Math.min(pos[2].y, y - 6 * k), w: Math.max(pos[2].x + pos[2].w, x + 6 * k) - Math.min(pos[2].x, x - 6 * k), h: Math.max(pos[2].y + pos[2].h, y + 6 * k) - Math.min(pos[2].y, y - 6 * k), place: p, card: cards.find((c) => c.featured === p.name && c.kind !== 'title' && c.id !== 'nit')?.n });
  }
  // numbered spots on top
  for (const s of spots) {
    g.fillStyle = 'rgba(60,20,20,0.3)'; g.beginPath(); g.arc(s.x + 1.5 * k, s.y + 2 * k, 10 * k, 0, 7); g.fill();
    g.fillStyle = '#d8443a'; g.beginPath(); g.arc(s.x, s.y, 10 * k, 0, 7); g.fill();
    g.strokeStyle = '#fff4dc'; g.lineWidth = 2 * k; g.stroke();
    g.fillStyle = '#fff'; g.font = `bold ${Math.round(12 * k)}px ${HAND}`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(String(s.n), s.x, s.y + 1 * k);
    hits.unshift({ x: s.x - 14 * k, y: s.y - 14 * k, w: 28 * k, h: 28 * k, card: s.n, spot: true, title: s.c.title });
  }
  // compass and a little title cartouche
  const cx = W - 34 * k, cy = 40 * k;
  g.strokeStyle = '#7a5434'; g.lineWidth = 1.4 * k; g.beginPath(); g.arc(cx, cy, 16 * k, 0, 7); g.stroke();
  g.fillStyle = '#c4553a'; g.beginPath(); g.moveTo(cx, cy - 20 * k); g.lineTo(cx + 5 * k, cy); g.lineTo(cx - 5 * k, cy); g.closePath(); g.fill();
  g.fillStyle = '#7a5434'; g.beginPath(); g.moveTo(cx, cy + 20 * k); g.lineTo(cx + 5 * k, cy); g.lineTo(cx - 5 * k, cy); g.closePath(); g.fill();
  g.font = `bold ${Math.round(11 * k)}px ${HAND}`; g.fillStyle = '#4a2c22'; g.fillText('N', cx, cy - 27 * k);
  const tt = 'El camí de la Laia';
  g.font = `bold ${Math.round(17 * k)}px ${HAND}`;
  const tw = g.measureText(tt).width + 26 * k;
  g.fillStyle = 'rgba(60,30,30,0.25)'; roundRect(g, 14 * k, H - 44 * k, tw, 30 * k, 6 * k); g.fill();
  g.fillStyle = '#d8443a'; roundRect(g, 12 * k, H - 46 * k, tw, 30 * k, 6 * k); g.fill();
  g.fillStyle = '#fff6e0'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(tt, 25 * k, H - 30 * k);
  return hits;
}
