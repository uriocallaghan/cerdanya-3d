// Llana — the felt slab: baked maps → a softened, clipped height mesh in chunks, its cut edge, and
// the samplers everything else uses to stand on it.
import { clamp, mix, sstep } from './gl.js';

export const FUR = 0.8;          // km: the longest wool (fir woods)
const E0 = 900, Y0 = 0.8;        // metres that sit at Y0 above the mat

async function image(url) {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => createImageBitmap(blob));
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
  return { bmp, w: bmp.width, h: bmp.height, data: x.getImageData(0, 0, bmp.width, bmp.height).data };
}

export async function loadSet(base) {
  const [set, relief, cover, light] = await Promise.all([fetch(`${base}set.json`).then((r) => r.json()), image(`${base}relief.webp`), image(`${base}cover.webp`), image(`${base}light.webp`)]);
  const { w: W, h: H, kmPerPx: KM, hMin, hRange } = set, EX = set.ex * 1.5;
  const wKm = W * KM, hKm = H * KM, rw = relief.w, rh = relief.h, RN = rw * rh;
  const elev = new Float32Array(RN), sdf = new Float32Array(RN);
  for (let i = 0; i < RN; i++) { elev[i] = hMin + ((relief.data[i * 4] * 256 + relief.data[i * 4 + 1]) / 65535) * hRange; sdf[i] = (relief.data[i * 4 + 2] - 128) / set.sdfScale; }
  const bil = (f, fw, fh, u, v) => {
    const x = clamp(u * fw - 0.5, 0, fw - 1.001), y = clamp(v * fh - 0.5, 0, fh - 1.001), x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * fw + x0;
    return (f[i] * (1 - fx) + f[i + 1] * fx) * (1 - fy) + (f[i + fw] * (1 - fx) + f[i + fw + 1] * fx) * fy;
  };
  const chan = (img, c) => (u, v) => {
    const x = clamp(u * img.w - 0.5, 0, img.w - 1.001), y = clamp(v * img.h - 0.5, 0, img.h - 1.001), x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = (y0 * img.w + x0) * 4 + c, d = img.data, s = img.w * 4;
    return ((d[i] * (1 - fx) + d[i + 4] * fx) * (1 - fy) + (d[i + s] * (1 - fx) + d[i + s + 4] * fx) * fy) / 255;
  };
  const U = (x) => x / wKm + 0.5, V = (z) => z / hKm + 0.5;
  const T = {
    set, wKm, hKm, EX, relief, cover, light,
    map: [1 / wKm, 1 / hKm, 0, 0],
    elevK: [1000 / EX, E0 - (Y0 * 1000) / EX],          // world y → metres
    yOf: (m) => Y0 + ((m - E0) / 1000) * EX,
    px: (px, py) => [(px - W / 2) * KM, (py - H / 2) * KM],
    elev: (x, z) => bil(elev, rw, rh, U(x), V(z)),
    height: (x, z) => T.yOf(bil(elev, rw, rh, U(x), V(z))),
    sdf: (x, z) => bil(sdf, rw, rh, U(x), V(z)) * KM,   // km, + inside
    forest: (x, z) => chan(cover, 0)(U(x), V(z)),
    plain: (x, z) => chan(cover, 2)(U(x), V(z)),
    ao: (x, z) => chan(light, 0)(U(x), V(z)),
    sun: (x, z) => chan(light, 1)(U(x), V(z)),
    ground: (x, z) => (T.sdf(x, z) > 0 ? T.height(x, z) : 0),
    normal(x, z, out) {
      const e = 0.12, gx = (T.height(x + e, z) - T.height(x - e, z)) / (2 * e), gz = (T.height(x, z + e) - T.height(x, z - e)) / (2 * e), l = Math.hypot(gx, 1, gz);
      out[0] = -gx / l; out[1] = 1 / l; out[2] = -gz / l; return out;
    },
    // wool length (0..1) where the shader's felt has the same logic, minus the wisps
    fur(x, z) {
      const m = T.elev(x, z); let f = 0.5;
      f = mix(f, 0.15, sstep(0.44, 0.52, T.plain(x, z)));
      f = mix(f, 0.85, sstep(0.4, 0.56, T.forest(x, z)));
      f = mix(f, 0.22, sstep(2170, 2260, m));
      f = mix(f, 0.8, sstep(2440, 2510, m));
      return f;
    },
  };
  return T;
}

/** Flatten the wool (vertex fur length) round every [x, z, radius] spot. */
export function pressFur(verts, spots) {
  const grid = new Map(), key = (x, z) => Math.floor(x / 1.5) * 1024 + Math.floor(z / 1.5);
  for (const sp of spots) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = key(sp[0] + a * 1.5, sp[1] + b * 1.5); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(sp); }
  for (let i = 0; i < verts.length; i += 9) {
    const l = grid.get(key(verts[i], verts[i + 2])); if (!l) continue;
    let f = 1;
    for (const sp of l) f = Math.min(f, sstep(sp[2] * 0.75, sp[2] * 1.9, Math.hypot(sp[0] - verts[i], sp[1] - verts[i + 2])));
    verts[i + 6] *= 0.14 + 0.86 * f;
  }
}

/** Soft shadows of the things on the wool: darken the lamp term of the vertices behind each [x, z, radius, height]. */
export function castShadows(verts, casters, sun) {
  const sx = -sun[0] / sun[1], sz = -sun[2] / sun[1];
  const grid = new Map(), key = (x, z) => Math.floor(x / 2) * 1024 + Math.floor(z / 2), spots = [];
  for (const c of casters) for (const f of [0.22, 0.55]) spots.push([c[0] + sx * c[3] * f, c[1] + sz * c[3] * f, c[2] * (f < 0.4 ? 1.15 : 0.85), f < 0.4 ? 0.5 : 0.3]);
  for (const sp of spots) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const k = key(sp[0] + a * 2, sp[1] + b * 2); let l = grid.get(k); if (!l) grid.set(k, (l = [])); l.push(sp); }
  for (let i = 0; i < verts.length; i += 9) {
    const l = grid.get(key(verts[i], verts[i + 2])); if (!l) continue;
    let lit = 1;
    for (const sp of l) lit *= 1 - sp[3] * (1 - sstep(sp[2] * 0.45, sp[2] * 1.5, Math.hypot(sp[0] - verts[i], sp[1] - verts[i + 2])));
    lit = Math.max(lit, 0.3);
    verts[i + 8] *= lit; verts[i + 7] *= 0.75 + 0.25 * lit;
  }
}

/** Height mesh clipped to the outline by marching squares, in chunks; plus the wall along the cut. */
export function buildSlab(T, cols = 264) {
  const cell = T.wKm / cols, rows = Math.round(T.hKm / cell), x0 = -T.wKm / 2, z0 = -T.hKm / 2, cz = T.hKm / rows;
  const nx = cols + 1, nz = rows + 1;
  const d = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) d[j * nx + i] = T.sdf(x0 + i * cell, z0 + j * cz);
  const verts = [], nrm = [0, 0, 0];
  const add = (x, z) => {
    T.normal(x, z, nrm);
    verts.push(x, T.height(x, z), z, nrm[0], nrm[1], nrm[2], T.fur(x, z) * FUR, T.ao(x, z), T.sun(x, z));
    return verts.length / 9 - 1;
  };
  const gridId = new Int32Array(nx * nz).fill(-1), edgeId = new Map();
  const corner = (i, j) => { const k = j * nx + i; if (gridId[k] < 0) gridId[k] = add(x0 + i * cell, z0 + j * cz); return gridId[k]; };
  const cross = (i0, j0, i1, j1) => {
    const a = j0 * nx + i0, b = j1 * nx + i1, key = Math.min(a, b) * 2 + (Math.abs(a - b) === 1 ? 0 : 1);
    let id = edgeId.get(key);
    if (id === undefined) { const t = d[a] / (d[a] - d[b]); id = add(x0 + mix(i0, i1, t) * cell, z0 + mix(j0, j1, t) * cz); edgeId.set(key, id); }
    return id;
  };
  const CH = 24, chunks = new Map(), wall = [];
  const C = [[0, 0], [1, 0], [1, 1], [0, 1]], poly = [], exits = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    let m = 0; for (let c = 0; c < 4; c++) if (d[(j + C[c][1]) * nx + i + C[c][0]] > 0) m |= 1 << c;
    if (!m) continue;
    const key = ((j / CH) | 0) * 64 + ((i / CH) | 0);
    let ch = chunks.get(key); if (!ch) chunks.set(key, (ch = []));
    poly.length = 0; exits.length = 0;
    for (let c = 0; c < 4; c++) {
      const ai = i + C[c][0], aj = j + C[c][1], bi = i + C[(c + 1) & 3][0], bj = j + C[(c + 1) & 3][1], ina = (m >> c) & 1, inb = (m >> ((c + 1) & 3)) & 1;
      if (ina) poly.push(corner(ai, aj));
      if (ina !== inb) { if (ina) exits.push(poly.length); poly.push(cross(ai, aj, bi, bj)); }
    }
    for (const k of exits) wall.push(poly[k], poly[(k + 1) % poly.length]);   // leaving the felt → the cut runs to the next vertex
    for (let k = 1; k < poly.length - 1; k++) ch.push(poly[0], poly[k], poly[k + 1]);
  }
  const V = new Float32Array(verts);
  const index = [], parts = [];
  for (const ch of chunks.values()) {
    let cx = 0, cy = 0, czz = 0; for (const v of ch) { cx += V[v * 9]; cy += V[v * 9 + 1]; czz += V[v * 9 + 2]; }
    cx /= ch.length; cy /= ch.length; czz /= ch.length;
    let r = 0; for (const v of ch) r = Math.max(r, Math.hypot(V[v * 9] - cx, V[v * 9 + 1] - cy, V[v * 9 + 2] - czz));
    parts.push({ first: index.length, count: ch.length, c: [cx, cy, czz], r: r + FUR, depth: 0 });
    for (const v of ch) index.push(v);
  }
  // the cut edge: a quad per contour segment, from the surface down to the mat
  const wv = [], wi = []; let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
  for (let k = 0; k < wall.length; k++) { const p = wall[k] * 9; bx0 = Math.min(bx0, V[p]); bx1 = Math.max(bx1, V[p]); bz0 = Math.min(bz0, V[p + 2]); bz1 = Math.max(bz1, V[p + 2]); }
  const centre = [(bx0 + bx1) / 2, (bz0 + bz1) / 2]; let maxR = 0;
  for (let k = 0; k < wall.length; k += 2) {
    const a = wall[k] * 9, b = wall[k + 1] * 9, n = wv.length / 7;
    for (const p of [a, b]) {
      const x = V[p], z = V[p + 2], e = 0.15;
      let gx = T.sdf(x + e, z) - T.sdf(x - e, z), gz = T.sdf(x, z + e) - T.sdf(x, z - e); const l = Math.hypot(gx, gz) || 1; gx /= -l; gz /= -l;
      const u = x * -gz + z * gx;
      wv.push(x, V[p + 1] - 0.03, z, gx, 0.12, gz, u, x, 0, z, gx, 0, gz, u);
      maxR = Math.max(maxR, Math.hypot(x - centre[0], z - centre[1]));
    }
    wi.push(n, n + 1, n + 2, n + 1, n + 3, n + 2);
  }
  return { verts: V, index: new Uint32Array(index), parts, wallVerts: new Float32Array(wv), wallIndex: new Uint32Array(wi), maxR, centre, triangles: index.length / 3 };
}
