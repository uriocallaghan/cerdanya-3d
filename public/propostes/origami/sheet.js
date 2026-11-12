// The sheet: reads the baked triangulation and turns it into paper facets — each with its printed colour,
// its pattern and the folds along its three edges — plus the thin white rim where the paper was cut.
import { rng } from './glu.js';

export const FIELD = 0, MEADOW = 1, FOREST = 2, ROCK = 3, SNOW = 4, WATER = 5;
export const BASE_M = 850;      // elevation (m) that lies on the table
export const LIFT = 0.07;       // km the sheet floats above the table
export const THICK = 0.11;      // km of paper thickness
export const STRIDE = 18;       // floats per sheet vertex

const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

const GREENS = ['#b8d66a', '#a9d163', '#97ca5c', '#c6dc78', '#88c35e', '#d0e086', '#a2cf6c'].map(hex);
const GOLDS = ['#efd97c', '#e8cb68', '#f3e6a6', '#e0c463', '#ecd491'].map(hex);
const MEADOW_LOW = hex('#93ca5b'), MEADOW_HIGH = hex('#bdd76c'), MEADOW_MID = hex('#62b05b'), MEADOW_STONY = hex('#cdd89c');
const FIR_A = hex('#2f6f51'), FIR_B = hex('#1f5747'), FIR_SUN = hex('#3d8158');
const ROCK_A = hex('#b9b2d1'), ROCK_B = hex('#a59fc3'), ROCK_WARM = hex('#cac2d6');
const SNOW_A = hex('#ffffff'), SNOW_B = hex('#eef2fb'), LAKE = hex('#5aa8e6');

/** Printed colour and pattern of one facet. */
function print(cls, forest, gold, seed, elev, stony, r) {
  let col, layer;
  if (cls === FIELD) {
    const golden = r() < 0.16 + 0.6 * gold;
    const set = golden ? GOLDS : GREENS;
    col = set[Math.floor(r() * set.length)];
    layer = r() < 0.6 ? 2 : 3;
  } else if (cls === MEADOW) {
    col = mix(MEADOW_LOW, MEADOW_HIGH, smooth(1250, 2250, elev) * 0.8 + r() * 0.2);
    col = mix(col, MEADOW_MID, Math.min(0.75, Math.max(0, forest - 0.15) * 1.9));
    col = mix(col, MEADOW_STONY, Math.min(0.7, stony * 1.3));
    layer = 1;
  } else if (cls === FOREST) {
    col = mix(mix(FIR_A, FIR_B, r()), FIR_SUN, r() * 0.35);
    layer = 0;
  } else if (cls === ROCK) {
    col = mix(mix(ROCK_A, ROCK_B, r()), ROCK_WARM, r() * 0.5);
    layer = 4;
  } else if (cls === SNOW) { col = mix(SNOW_A, SNOW_B, r()); layer = 5; }
  else { col = LAKE; layer = 6; }
  const v = 0.955 + 0.09 * r();
  return { col: [col[0] * v, col[1] * v, col[2] * v], layer };
}

/**
 * @param {ArrayBuffer} buf baked mesh  @param {object} extras baked extras.json
 */
export function buildSheet(buf, extras) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x3147524f) throw new Error('not an origami mesh');
  const nV = dv.getUint32(4, true), nT = dv.getUint32(8, true), tOff = dv.getUint32(12, true);
  const raw = new Uint16Array(buf, 16, nV * 3), aoRaw = new Uint8Array(buf, 16 + nV * 6, nV);
  const tri = new Uint16Array(buf, tOff, nT * 3), attr = new Uint8Array(buf, tOff + nT * 6, nT * 6);
  const k = extras.kmPerPx, [bx0, by0, bx1, by1] = extras.bounds, cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2;
  const exag = extras.exaggeration;
  const toWorld = (lx, ly) => [(lx - cx) * k, -(ly - cy) * k];
  const X = new Float32Array(nV), Y = new Float32Array(nV), Z = new Float32Array(nV), M = new Float32Array(nV);
  let radius = 0;
  for (let i = 0; i < nV; i++) {
    X[i] = (raw[i * 3] - cx) * k; Y[i] = -(raw[i * 3 + 1] - cy) * k; M[i] = raw[i * 3 + 2] / 10;
    Z[i] = ((M[i] - BASE_M) / 1000) * exag;
    radius = Math.max(radius, Math.hypot(X[i], Y[i]));
  }

  // facet planes
  const gx = new Float32Array(nT), gy = new Float32Array(nT), nrm = new Float32Array(nT * 3), area = new Float32Array(nT);
  const elev = new Float32Array(nT), cls = new Uint8Array(nT), forest = new Float32Array(nT);
  for (let t = 0; t < nT; t++) {
    const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
    const e1x = X[b] - X[a], e1y = Y[b] - Y[a], e1z = Z[b] - Z[a], e2x = X[c] - X[a], e2y = Y[c] - Y[a], e2z = Z[c] - Z[a];
    const det = e1x * e2y - e1y * e2x;
    gx[t] = (e1z * e2y - e2z * e1y) / det; gy[t] = (e1x * e2z - e2x * e1z) / det;
    const l = Math.hypot(gx[t], gy[t], 1);
    nrm[t * 3] = -gx[t] / l; nrm[t * 3 + 1] = -gy[t] / l; nrm[t * 3 + 2] = 1 / l;
    area[t] = det / 2;
    elev[t] = (M[a] + M[b] + M[c]) / 3; cls[t] = attr[t * 6]; forest[t] = attr[t * 6 + 1] / 255;
  }

  // folds: for every edge, is it a mountain or a valley, and how sharp
  const fold = new Float32Array(nT * 3), edge = new Map(), rim = [];
  for (let t = 0; t < nT; t++) for (let i = 0; i < 3; i++) {
    const a = tri[t * 3 + (i + 1) % 3], b = tri[t * 3 + (i + 2) % 3], key = a < b ? a * 65536 + b : b * 65536 + a;
    const other = edge.get(key);
    if (other === undefined) { edge.set(key, t * 3 + i); continue; }
    edge.delete(key);
    const u = (other / 3) | 0, p = tri[other]; // corner of the other facet that is off the edge
    const side = nrm[t * 3] * (X[p] - X[a]) + nrm[t * 3 + 1] * (Y[p] - Y[a]) + nrm[t * 3 + 2] * (Z[p] - Z[a]);
    const cos = nrm[t * 3] * nrm[u * 3] + nrm[t * 3 + 1] * nrm[u * 3 + 1] + nrm[t * 3 + 2] * nrm[u * 3 + 2];
    const f = Math.min(1, Math.acos(Math.min(1, cos)) / 1.0) * (side < 0 ? 1 : -1);
    fold[t * 3 + i] = f; fold[other] = f;
  }
  for (const at of edge.values()) { // edges with a single facet: the cut
    const t = (at / 3) | 0, i = at % 3;
    fold[at] = 2; rim.push(tri[t * 3 + (i + 1) % 3], tri[t * 3 + (i + 2) % 3]);
  }

  // vertex data: three corners per facet (flat shaded, nothing shared)
  const data = new Float32Array(nT * 3 * STRIDE);
  const colour = new Float32Array(nT * 3);
  for (let t = 0; t < nT; t++) {
    const r = rng(t * 7919 + attr[t * 6 + 4] * 131 + 17);
    const slope = Math.hypot(gx[t], gy[t]);
    const P = print(cls[t], forest[t], attr[t * 6 + 2] / 255, attr[t * 6 + 4], elev[t], attr[t * 6 + 5] / 255, r);
    colour.set(P.col, t * 3);
    const v = [tri[t * 3], tri[t * 3 + 1], tri[t * 3 + 2]];
    const area3 = area[t] * Math.sqrt(1 + slope * slope);
    const alt = [0, 1, 2].map((i) => {
      const a = v[(i + 1) % 3], b = v[(i + 2) % 3];
      return (2 * area3) / Math.hypot(X[b] - X[a], Y[b] - Y[a], Z[b] - Z[a]);
    });
    const firs = cls[t] === FOREST ? 0.42 + 0.58 * forest[t] : cls[t] === ROCK || cls[t] === SNOW || cls[t] === WATER ? 0 : forest[t];
    const seed = r();
    for (let i = 0; i < 3; i++) {
      const o = (t * 3 + i) * STRIDE, p = v[i];
      data[o] = X[p]; data[o + 1] = Y[p]; data[o + 2] = Z[p];
      data[o + 3] = gx[t]; data[o + 4] = gy[t];
      data[o + 5] = alt[0]; data[o + 6] = alt[1]; data[o + 7] = alt[2];
      data[o + 8] = fold[t * 3]; data[o + 9] = fold[t * 3 + 1]; data[o + 10] = fold[t * 3 + 2];
      data[o + 11] = P.col[0]; data[o + 12] = P.col[1]; data[o + 13] = P.col[2];
      data[o + 14] = P.layer; data[o + 15] = firs; data[o + 16] = seed; data[o + 17] = aoRaw[p] / 255;
    }
  }

  // the rim: a quad hanging from every cut edge. floats: x, y, z, drop
  const side = new Float32Array(rim.length * 12);
  for (let e = 0, o = 0; e < rim.length; e += 2) {
    const a = rim[e], b = rim[e + 1];
    for (const [p, d] of [[a, 0], [b, 0], [b, 1], [a, 0], [b, 1], [a, 1]]) { side[o++] = X[p]; side[o++] = Y[p]; side[o++] = Z[p]; side[o++] = d; }
  }

  // outline as an ordered loop (for the footprint texture)
  const nextOf = new Map(); for (let e = 0; e < rim.length; e += 2) nextOf.set(rim[e], rim[e + 1]);
  const outline = []; for (let p = rim[0], n = 0; n < rim.length / 2; n++) { outline.push([X[p], Y[p]]); p = nextOf.get(p); if (p === rim[0] || p === undefined) break; }

  // point location: facets bucketed on a coarse grid
  const G = 56, gx0 = (bx0 - cx) * k, gy0 = -(by1 - cy) * k, gw = (bx1 - bx0) * k, gh = (by1 - by0) * k;
  const cells = Array.from({ length: G * G }, () => []);
  for (let t = 0; t < nT; t++) {
    const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
    const i0 = Math.max(0, Math.floor(((Math.min(X[a], X[b], X[c]) - gx0) / gw) * G)), i1 = Math.min(G - 1, Math.floor(((Math.max(X[a], X[b], X[c]) - gx0) / gw) * G));
    const j0 = Math.max(0, Math.floor(((Math.min(Y[a], Y[b], Y[c]) - gy0) / gh) * G)), j1 = Math.min(G - 1, Math.floor(((Math.max(Y[a], Y[b], Y[c]) - gy0) / gh) * G));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) cells[j * G + i].push(t);
  }
  /** Facet under a point of the plan, or -1. */
  const facetAt = (x, y) => {
    const i = Math.floor(((x - gx0) / gw) * G), j = Math.floor(((y - gy0) / gh) * G);
    if (i < 0 || j < 0 || i >= G || j >= G) return -1;
    for (const t of cells[j * G + i]) {
      const a = tri[t * 3], b = tri[t * 3 + 1], c = tri[t * 3 + 2];
      const d0 = (X[b] - X[a]) * (y - Y[a]) - (Y[b] - Y[a]) * (x - X[a]);
      const d1 = (X[c] - X[b]) * (y - Y[b]) - (Y[c] - Y[b]) * (x - X[b]);
      const d2 = (X[a] - X[c]) * (y - Y[c]) - (Y[a] - Y[c]) * (x - X[c]);
      if (d0 >= 0 && d1 >= 0 && d2 >= 0) return t;
    }
    return -1;
  };
  /** Folded height (km) of the paper under a point, or null outside the sheet. */
  const heightAt = (x, y, t = facetAt(x, y)) => {
    if (t < 0) return null;
    const a = tri[t * 3];
    return Z[a] + gx[t] * (x - X[a]) + gy[t] * (y - Y[a]);
  };

  return {
    nT, nV, tri, X, Y, Z, gx, gy, area, elev, cls, forest, colour, data, side, outline, radius, toWorld, facetAt, heightAt,
    rect: [gx0, gy0, gw, gh], exag,
    /** world x, y from longitude, latitude */
    project(lng, lat) {
      const world = 256 * 2 ** extras.tiles.zoom, rad = (lat * Math.PI) / 180;
      const px = ((lng + 180) / 360) * world - extras.tiles.x * 256;
      const py = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * world - extras.tiles.y * 256;
      return toWorld(px, py);
    },
  };
}
