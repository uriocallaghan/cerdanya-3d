// «Camí» — the world along the road, derived from the baked data: where the road
// bends, how wide the valley floor is, where the river runs, the patchwork of fields
// and where every village, hamlet and signpost stands. Units: kilometres along the
// route and "du" (design units; the page is 390 du wide).
import { clamp, lerp, noise, hash, rngFrom } from './art.js';

export const DW = 390;
export const K = 440;          // du per kilometre walked
export const S0 = 0.4;         // the walk starts half a kilometre before Martinet
export const SEC = 420;        // height of one virtual section, du
export const F_SLOPE = 0.72;   // the slopes slide slower than the valley floor
export const KZ = 0.13;        // du per metre of height on the slopes

export const W = { ready: false };

export function initWorld(data) {
  const D = (W.D = data);
  W.LEN = data.len / 1000;
  W.SEND = W.LEN + 0.9;        // the strips run a little past the last lake
  W.SBEG = -0.7;
  const nx = data.xs.length;

  // valley floor: how far from the road the ground stays within 45 m of it
  const floor = [new Float32Array(nx), new Float32Array(nx)];
  for (let i = 0; i < nx; i++) {
    const e = elevAt(i * 0.15);
    [data.xs[i].L, data.xs[i].R].forEach((h, s) => {
      let d = 6;
      for (let k = 0; k < h.length; k++) if (h[k] && h[k] - e > 45) { const d0 = k ? data.lat[k - 1] : 0.05, e0 = k ? h[k - 1] - e : 0; d = lerp(d0, data.lat[k], clamp((45 - e0) / Math.max(1, h[k] - e - e0))); break; }
      floor[s][i] = Math.max(0.16, d);
    });
  }
  W.floor = floor.map((a) => a.map((_, i) => (a[Math.max(0, i - 1)] + a[i] * 2 + a[Math.min(nx - 1, i + 1)]) / 4));

  // the river: keep it on one side of the road until it truly crosses
  const riv = new Array(nx).fill(null), racc = new Float32Array(nx);
  let prev = null;
  for (let i = 0; i < nx; i++) {
    const rv = data.xs[i].rv;
    if (!rv) { prev = null; continue; }
    let d = rv[0];
    if (prev != null && Math.abs(d - prev) > 0.8) prev = null; // a different stream: the ribbon breaks here
    if (Math.abs(d) < 0.16) d = (prev != null ? Math.sign(prev) : d >= 0 ? 1 : -1) * 0.16;
    riv[i] = d; racc[i] = rv[1]; prev = d;
  }
  // runs of consecutive stations
  W.rivers = [];
  let run = null;
  for (let i = 0; i < nx; i++) {
    const brk = i > 0 && riv[i] != null && riv[i - 1] != null && Math.abs(riv[i] - riv[i - 1]) > 0.8;
    if (riv[i] == null || brk) { if (run && run.d.length > 3) W.rivers.push(run); run = null; if (riv[i] == null) continue; }
    if (!run) run = { i0: i, d: [], a: [] };
    run.d.push(riv[i]); run.a.push(racc[i]);
  }
  if (run && run.d.length > 3) W.rivers.push(run);
  for (const r of W.rivers) {
    r.d = r.d.map((v, k) => { const a = r.d[Math.max(0, k - 1)], b = r.d[Math.min(r.d.length - 1, k + 1)]; return Math.sign(a) === Math.sign(v) && Math.sign(b) === Math.sign(v) ? (a + 2 * v + b) / 4 : v; });
    r.bridges = [];
    for (let k = 1; k < r.d.length; k++) if (Math.sign(r.d[k]) !== Math.sign(r.d[k - 1])) r.bridges.push((r.i0 + k - 0.5) * 0.15);
  }

  buildFields();
  layoutPlaces();
  W.ready = true;
}

export const elevAt = (km) => { const e = W.D.elev, f = clamp(km, 0, W.LEN) * 10, i = Math.min(e.length - 2, Math.floor(f)); return lerp(e[i], e[i + 1], f - i); };
const bendAt = (km) => { const b = W.D.bend, f = clamp(km, 0, W.LEN) * 10, i = Math.min(b.length - 2, Math.floor(f)); return lerp(b[i], b[i + 1], f - i); };
/** Sideways sway of the road ribbon, du from the middle of the page. */
export const sway = (km) => 34 * Math.tanh(bendAt(km) / 650) + 15 * Math.sin(km * 3.1) + 9 * Math.sin(km * 7.3 + 1) + 6 * noise(km * 1.9, 7);
/** Lateral distance (km from the road) → du from the road, compressed with distance. */
export const fmap = (d) => (246 * d) / (d + 0.9);
export const finv = (px) => (0.9 * px) / Math.max(1, 246 - px);
/** Page x of a point `d` km to the side (− left, + right) of the road at `km`. */
export function X(km, d) { const f = fmap(Math.abs(d)); return DW / 2 + sway(km) * (1 - Math.min(1, f / 230) * 0.85) + Math.sign(d) * f; }
export const roadX = (km) => DW / 2 + sway(km);
export const xsIndex = (km) => clamp(Math.round(km / 0.15), 0, W.D.xs.length - 1);
export function floorD(km, side) { const a = W.floor[side < 0 ? 0 : 1], f = clamp(km / 0.15, 0, a.length - 1), i = Math.min(a.length - 2, Math.floor(f)); return lerp(a[i], a[i + 1], f - i); }
/** Page x of the edge of the valley floor (ragged like a brush edge). */
export function floorX(km, side) {
  const d = floorD(km, side);
  if (d > 4.4) return side < 0 ? -40 : DW + 40;
  return X(km, side * d) + side * (4 + 5 * noise(km * 9, side + 3) + 3 * noise(km * 31, side + 5));
}
export function coverAt(km, d) {
  const x = W.D.xs[xsIndex(km)], lat = W.D.lat, a = Math.abs(d);
  let j = 0; while (j < lat.length - 1 && lat[j] < a) j++;
  return +(d < 0 ? x.cl : x.cr)[j];
}
/** Strip-local y (du) of kilometre `km` on a strip of speed `f`. */
export const yOf = (km, f = 1) => (W.SEND - km) * K * f;
export const kmOf = (y, f = 1) => W.SEND - y / (K * f);

// ───────────────────────── patchwork of fields ─────────────────────────
function buildFields() {
  const rng = rngFrom(20261112), fields = (W.fields = []), rows = (W.rows = []);
  let s = W.SBEG;
  while (s < W.SEND) {
    const h = 0.13 + rng() * 0.16, sa = s, sb = s + h, sm = (sa + sb) / 2;
    const xl = Math.max(-30, floorX(sm, -1)), xr = Math.min(DW + 30, floorX(sm, 1)), w = xr - xl;
    const n = Math.max(1, Math.round(w / (64 + rng() * 60)));
    const cuts = [[0, 0]];
    for (let i = 1; i < n; i++) { const u = (i + (rng() - 0.5) * 0.5) / n; cuts.push([clamp(u + (rng() - 0.5) * 0.09, 0.04, 0.96), clamp(u + (rng() - 0.5) * 0.09, 0.04, 0.96)]); }
    cuts.push([1, 1]);
    const row = { sa, sb, first: fields.length, n };
    for (let i = 0; i < n; i++) {
      const um = (cuts[i][0] + cuts[i + 1][0] + cuts[i][1] + cuts[i + 1][1]) / 4, xm = xl + um * w, off = xm - roadX(sm);
      const km = clamp(sm, 0, W.LEN), d = Math.sign(off) * finv(Math.min(240, Math.abs(off))), cov = coverAt(km, d), e = elevAt(km);
      let type;
      if (cov === 5) type = 'lake';
      else if (cov === 3 || cov === 6) type = e > 1900 ? 'rock' : 'meadow';
      else if (cov === 2) type = e > 2230 ? 'meadow' : e > 2060 ? (rng() < 0.35 ? 'forest' : 'meadow') : e > 1500 ? (rng() < 0.82 ? 'forest' : 'meadow') : rng() < 0.42 ? 'grove' : 'meadow';
      else if (cov === 1) type = e < 1650 ? 'gold' : 'meadow';
      else if (cov === 4) type = rng() < 0.5 ? 'farm' : 'meadow';
      else type = e < 1300 && rng() < 0.22 ? 'gold' : 'meadow';
      if (e > 2050 && type === 'meadow' && rng() < 0.3) type = 'rock';
      fields.push({ id: fields.length, sa, sb, u0: cuts[i], u1: cuts[i + 1], type, tone: Math.floor(rng() * 4), seed: hash(fields.length, 91), first: i === 0, last: i === n - 1, hedge: rng() < 0.3 });
    }
    rows.push(row);
    s = sb;
  }
}
/** Outline of a field as page points [x, stripY]. */
export function fieldPts(f) {
  const pts = [], n = 4;
  const edge = (u, t) => { const s = lerp(f.sa, f.sb, t), xl = Math.max(-30, floorX(s, -1)), xr = Math.min(DW + 30, floorX(s, 1)), uu = lerp(u[0], u[1], t); return [xl + uu * (xr - xl), yOf(s)]; };
  for (let i = 0; i <= n; i++) pts.push(edge(f.u0, i / n));
  for (let i = n; i >= 0; i--) pts.push(edge(f.u1, i / n));
  return pts;
}

// ───────────────────────── villages, hamlets, signposts ─────────────────────────
function layoutPlaces() {
  const D = W.D, stops = new Set(D.stops.map((s) => s.n));
  const out = (W.places = []);
  let lastSign = -9;
  D.places.forEach((p, idx) => {
    const km = p.s / 1000, ad = Math.abs(p.d);
    let kind;
    if (stops.has(p.n) || p.p >= 3) kind = 'town';
    else if (p.p === 2) kind = 'village';
    else kind = ad <= 1.25 ? 'hamlet' : 'sign';
    const o = { ...p, idx, km, kind, stop: stops.has(p.n) };
    if (kind === 'sign') {
      o.km = Math.max(km, lastSign + 0.11); lastSign = o.km;
      o.side = p.d < 0 ? -1 : 1;
      o.x = roadX(o.km) + o.side * (11 + (idx % 3) * 3);
    } else {
      // keep the big ones from sitting on top of the road
      const minOff = kind === 'town' ? 0 : kind === 'village' ? 30 : 24;
      let x = X(km, p.d);
      const rx = roadX(km), sgn = p.d < 0 ? -1 : 1;
      if (kind !== 'town' && Math.abs(x - rx) < minOff) x = rx + sgn * minOff;
      if (kind === 'town') x = rx + sgn * Math.max(Math.abs(x - rx), p.p >= 4 ? 4 : 26) * (p.p >= 4 ? 0.4 : 1);
      o.x = clamp(x, 30, DW - 30);
      o.far = clamp((ad - 1.2) / 2.4, 0, 1); // drawn a little smaller when far to the side
    }
    o.y = yOf(o.km);
    out.push(o);
  });
  // extra waypoints that are not in the catalogue: the lakes under the Carlit
  W.lakes = [
    { n: 'Llac de la Bollosa', km: 48.75, d: 0.5, rx: 62, ry: 26, a: 2017 },
    { n: 'Estany del Viver', km: 50.6, d: -0.3, rx: 30, ry: 12, a: 2140 },
    { n: 'Estany Negre', km: 51.3, d: 0.28, rx: 26, ry: 11, a: 2145 },
    { n: 'Estany de la Comassa', km: 51.9, d: -0.34, rx: 34, ry: 13, a: 2160 },
    { n: 'Estany Llong', km: 52.5, d: 0.3, rx: 40, ry: 12, a: 2200 },
    { n: 'Estany de Vallell', km: 53.1, d: -0.3, rx: 28, ry: 11, a: 2230 },
    { n: 'Estany de Sobirans', km: 53.97, d: 0.04, rx: 80, ry: 25, a: 2320 }, // the walk ends on its shore
  ].map((l) => ({ ...l, x: X(l.km, l.d), y: yOf(l.km) }));
  // names sit under their village; nudge them apart where they would pile up
  const boxes = [];
  const all = [...out.filter((p) => p.kind !== 'sign'), ...W.lakes].sort((a, b) => a.y - b.y);
  for (const p of all) {
    const big = p.kind === 'town', fs = p.rx ? 8.4 : big ? (p.p >= 4 ? 14 : 12) : p.kind === 'village' ? 9.4 : 7.8, w = p.n.length * fs * 0.5 + 6;
    const drop = p.rx ? p.ry + 9 : (p.p >= 4 ? 36 : big ? 22 : p.kind === 'village' ? 13 : 9) * (1 - 0.22 * (p.far || 0)) + fs + 2;
    let lx = clamp(p.x, w / 2 + 3, DW - w / 2 - 3), ly = p.y + drop;
    for (let tries = 0; tries < 8; tries++) {
      const hit = boxes.find((b) => Math.abs(b.x - lx) < (b.w + w) / 2 && Math.abs(b.y - ly) < (b.h + fs) / 2 + 1);
      if (!hit) break;
      ly = hit.y + (hit.h + fs) / 2 + 2;
    }
    p.lx = lx; p.ly = ly; p.fs = fs;
    boxes.push({ x: lx, y: ly - fs * 0.35, w, h: fs });
  }
}
