// Tren Groc — the railway, hand-picked through the real stations and then nudged onto a steady grade
// (a mountain railway follows the contours), smoothed, and written to data/route.json in the local metric frame.
// Run from the repo root after build.mjs:  node scripts/propostes/tren/route.mjs
import sharp from 'sharp';
import fs from 'node:fs';

const g = JSON.parse(fs.readFileSync('public/propostes/tren/data/grid.json'));
const { data } = await sharp('public/propostes/tren/data/dem.webp').raw().toBuffer({ resolveWithObject: true });
const H = (x, y) => {
  const fi = (x - g.X0) / g.DC, fj = (g.Y1 - y) / g.DC, i = Math.floor(fi), j = Math.floor(fj), u = fi - i, v = fj - j;
  const e = (ii, jj) => { const k = (jj * g.DW + ii) * 3; return (data[k] * 256 + data[k + 1]) / 4; };
  return (e(i, j) * (1 - u) + e(i + 1, j) * u) * (1 - v) + (e(i, j + 1) * (1 - u) + e(i + 1, j + 1) * u) * v;
};
const P = (lng, lat) => [(lng - g.LNG0) * g.KX, (lat - g.LAT0) * g.KY];

// [lng, lat, station name | null, target altitude (m) | null]
const way = [
  [2.1060, 42.4990, null, null],
  [2.0855, 42.4975, 'Bolquera – Eina', 1592],
  [2.0700, 42.4945, null, null],
  [2.0580, 42.4932, null, null],
  [2.0460, 42.4912, 'Font-romeu – Odelló – Vià', 1533],
  [2.0330, 42.4875, null, null],
  [2.0200, 42.4810, null, null],
  [2.0085, 42.4740, 'Estavar', 1355],
  [2.0110, 42.4680, null, null],
  [2.0220, 42.4635, null, null],
  [2.0345, 42.4600, 'Sallagosa', 1305],
  [2.0350, 42.4520, null, null],
  [2.0300, 42.4462, 'Er', 1335],
  [2.0200, 42.4430, null, null],
  [2.0060, 42.4400, 'Santa Llocaia', 1305],
  [1.9950, 42.4330, null, null],
  [1.9835, 42.4255, 'Oceja', 1245],
  [1.9680, 42.4285, null, null],
  [1.9470, 42.4335, 'la Guingueta d’Ix', 1145],
  [1.9420, 42.4460, null, null],
  [1.9390, 42.4590, 'Ur – les Escaldes', 1195],
  [1.9270, 42.4610, null, null],
  [1.9150, 42.4585, 'Enveig', 1215],
  [1.9030, 42.4585, null, null],
  [1.8935, 42.4600, 'la Tor de Querol – Enveig', 1232],
];
const pts = way.map(([lng, lat, name, alt]) => ({ p: P(lng, lat), name, alt }));
// target altitude along the line: stations fixed, waypoints interpolated by distance
let acc = 0; pts.forEach((w, i) => { if (i) acc += Math.hypot(w.p[0] - pts[i - 1].p[0], w.p[1] - pts[i - 1].p[1]); w.s = acc; });
pts[0].alt = 1570;
const st = pts.filter((w) => w.alt != null);
for (const w of pts) if (w.alt == null) {
  const a = st.filter((q) => q.s <= w.s).at(-1), b = st.find((q) => q.s >= w.s);
  w.alt = a.alt + (b.alt - a.alt) * (w.s - a.s) / (b.s - a.s);
}
// Catmull-Rom densify (every ~25 m)
const dense = [];
for (let i = 0; i < pts.length - 1; i++) {
  const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
  const len = Math.hypot(p2.p[0] - p1.p[0], p2.p[1] - p1.p[1]), n = Math.max(2, Math.round(len / 25));
  for (let k = 0; k < n; k++) {
    const t = k / n, t2 = t * t, t3 = t2 * t;
    const cr = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
    dense.push({ x: cr(p0.p[0], p1.p[0], p2.p[0], p3.p[0]), y: cr(p0.p[1], p1.p[1], p2.p[1], p3.p[1]),
      alt: p1.alt + (p2.alt - p1.alt) * t, station: k === 0 ? p1.name : null, fixed: k === 0 && !!p1.name });
  }
}
const last = pts.at(-1); dense.push({ x: last.p[0], y: last.p[1], alt: last.alt, station: last.name, fixed: true });
// nudge each free point along its normal toward the target altitude (contour following), limited and smoothed
for (let it = 0; it < 3; it++) {
  const off = dense.map((d, i) => {
    if (d.fixed) return 0;
    const a = dense[Math.max(0, i - 1)], b = dense[Math.min(dense.length - 1, i + 1)];
    let tx = b.x - a.x, ty = b.y - a.y; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
    let best = 0, be = 1e9;
    for (let o = -350; o <= 350; o += 10) { const e = Math.abs(H(d.x - ty * o, d.y + tx * o) - d.alt) + Math.abs(o) * 0.05; if (e < be) { be = e; best = o; } }
    d.nx = -ty; d.ny = tx; return best;
  });
  // smooth offsets, pin stations
  const sm = off.map((_, i) => { let s = 0, w = 0; for (let k = -12; k <= 12; k++) { const j = i + k; if (j < 0 || j >= off.length) continue; const ww = 1 - Math.abs(k) / 13; s += off[j] * ww; w += ww; } return s / w; });
  dense.forEach((d, i) => {
    if (d.fixed) return;
    let pin = 1; for (let k = -16; k <= 16; k++) { const j = i + k; if (dense[j]?.fixed) pin = Math.min(pin, Math.abs(k) / 16); }
    d.x += d.nx * sm[i] * pin * 0.5; d.y += d.ny * sm[i] * pin * 0.5;
  });
  // positional smoothing
  const cp = dense.map((d) => [d.x, d.y]);
  dense.forEach((d, i) => { if (d.fixed || i < 2 || i > dense.length - 3) return; d.x = (cp[i - 2][0] + cp[i - 1][0] * 2 + cp[i][0] * 3 + cp[i + 1][0] * 2 + cp[i + 2][0]) / 9; d.y = (cp[i - 2][1] + cp[i - 1][1] * 2 + cp[i][1] * 3 + cp[i + 1][1] * 2 + cp[i + 2][1]) / 9; });
}
for (let pass = 0; pass < 8; pass++) {
  const cp = dense.map((d) => [d.x, d.y]);
  dense.forEach((d, i) => { if (d.fixed || i < 3 || i > dense.length - 4) return; let sx = 0, sy = 0, w = 0; for (let k = -3; k <= 3; k++) { const ww = 4 - Math.abs(k); sx += cp[i + k][0] * ww; sy += cp[i + k][1] * ww; w += ww; } d.x = sx / w; d.y = sy / w; });
}
const out = { points: [], stations: [] };
dense.forEach((d, i) => {
  out.points.push([Math.round(d.x * 10) / 10, Math.round(d.y * 10) / 10, Math.round(d.alt)]);
  if (d.station) out.stations.push({ name: d.station, i, alt: Math.round(d.alt) });
});
fs.writeFileSync('public/propostes/tren/data/route.json', JSON.stringify(out));
let s = 0, dev = 0;
dense.forEach((d, i) => { if (i) s += Math.hypot(d.x - dense[i - 1].x, d.y - dense[i - 1].y); dev = Math.max(dev, Math.abs(H(d.x, d.y) - d.alt)); if (d.station) console.log(d.station, Math.round(s), 'm  dem', Math.round(H(d.x, d.y)), 'target', Math.round(d.alt)); });
console.log('length', Math.round(s), 'points', dense.length, 'max |dem-target|', Math.round(dev));
