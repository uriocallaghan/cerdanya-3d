// The island: a rounded height-field cut to the outline of the Cerdanya, its
// sun shadows, and the chunk of earth and rock that hangs underneath.
import * as THREE from './vendor/three.module.min.js';
import { paint, U } from './paint.js';

export const EXAG = 1.7;          // vertical exaggeration: enough to read the mountains, low enough to keep the plain wide
export const BASE = 950;          // metres that sit at y = 0
export const metresToY = (m) => ((m - BASE) / 1000) * EXAG;
export const yToMetres = (y) => (y / EXAG) * 1000 + BASE;

const hash = (x, y, s = 0) => { let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s + 1, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const vnoise = (x, y, s = 0) => {
  const xi = Math.floor(x), yi = Math.floor(y), u = x - xi, v = y - yi, su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * su + (c - a) * sv + (a - b - c + d) * su * sv;
};

export async function loadPixels(url) {
  const blob = await (await fetch(url)).blob();
  // heights are stored in the colour channels: ask for the pixels untouched (older browsers ignore or reject the options)
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(() => createImageBitmap(blob));
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  return ctx.getImageData(0, 0, bmp.width, bmp.height);
}

export async function buildTerrain(meta, groundTexture) {
  const [GW, GH] = meta.grid, cell = meta.cellKm, N = GW * GH;
  const px = (await loadPixels(new URL('./data/terra.png', import.meta.url))).data;
  const h = new Float32Array(N), inside = new Uint8Array(N);
  for (let i = 0; i < N; i++) { inside[i] = px[i * 4 + 2] > 127 ? 1 : 0; h[i] = inside[i] ? metresToY((px[i * 4] * 256 + px[i * 4 + 1]) / meta.heightScale) : NaN; }
  // extend the heights a few cells past the edge so sampling near the cliff is sane
  for (let pass = 0; pass < 8; pass++) {
    const add = [];
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const i = y * GW + x; if (!Number.isNaN(h[i])) continue;
      let s = 0, n = 0;
      if (x > 0 && !Number.isNaN(h[i - 1])) { s += h[i - 1]; n++; } if (x < GW - 1 && !Number.isNaN(h[i + 1])) { s += h[i + 1]; n++; }
      if (y > 0 && !Number.isNaN(h[i - GW])) { s += h[i - GW]; n++; } if (y < GH - 1 && !Number.isNaN(h[i + GW])) { s += h[i + GW]; n++; }
      if (n) add.push(i, s / n);
    }
    for (let k = 0; k < add.length; k += 2) h[add[k]] = add[k + 1];
  }
  for (let i = 0; i < N; i++) if (Number.isNaN(h[i])) h[i] = 0;

  const x0 = -((GW - 1) / 2) * cell, z0 = -((GH - 1) / 2) * cell;
  const sample = (f, x, z) => {
    let gx = (x - x0) / cell, gy = (z - z0) / cell;
    gx = Math.min(GW - 1.001, Math.max(0, gx)); gy = Math.min(GH - 1.001, Math.max(0, gy));
    const xi = gx | 0, yi = gy | 0, fx = gx - xi, fy = gy - yi, i = yi * GW + xi;
    return f[i] * (1 - fx) * (1 - fy) + f[i + 1] * fx * (1 - fy) + f[i + GW] * (1 - fx) * fy + f[i + GW + 1] * fx * fy;
  };
  const heightAt = (x, z) => sample(h, x, z);

  // ── sun shadows: march from every cell towards the sun over the height-field ──
  const sun = U.uSun.value, shadeG = new Float32Array(N).fill(1);
  {
    const hl = Math.hypot(sun.x, sun.z), dx = sun.x / hl, dz = sun.z / hl, rise = sun.y / hl;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      const i = y * GW + x; if (!inside[i]) continue;
      let s = 1; const wx = x0 + x * cell, wz = z0 + y * cell, wy = h[i];
      for (let k = 1; k < 70; k++) {
        const t = k * cell * 0.85, ry = wy + t * rise + 0.02;
        if (ry > 6.2) break;
        const th = heightAt(wx + dx * t, wz + dz * t);
        s = Math.min(s, 0.5 + (ry - th) / (0.06 + t * 0.11));
        if (s <= 0) { s = 0; break; }
      }
      shadeG[i] = Math.min(1, s);
    }
  }
  const shadeAt = (x, z) => sample(shadeG, x, z);

  // ── which grid squares are land ──
  const quad = new Uint8Array(N); // square (x, y)–(x+1, y+1)
  for (let y = 0; y < GH - 1; y++) for (let x = 0; x < GW - 1; x++) { const i = y * GW + x; quad[i] = inside[i] & inside[i + 1] & inside[i + GW] & inside[i + GW + 1]; }
  const isQuad = (x, y) => x >= 0 && y >= 0 && x < GW - 1 && y < GH - 1 && quad[y * GW + x] === 1;
  const vid = new Int32Array(N).fill(-1); let nv = 0;
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) if (isQuad(x, y) || isQuad(x - 1, y) || isQuad(x, y - 1) || isQuad(x - 1, y - 1)) vid[y * GW + x] = nv++;
  const pos = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), shade = new Float32Array(nv), nor = new Float32Array(nv * 3);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = y * GW + x, v = vid[i]; if (v < 0) continue;
    pos[v * 3] = x0 + x * cell; pos[v * 3 + 1] = h[i]; pos[v * 3 + 2] = z0 + y * cell;
    uv[v * 2] = x / (GW - 1); uv[v * 2 + 1] = y / (GH - 1); shade[v] = shadeG[i];
    const xl = Math.max(0, x - 1), xr = Math.min(GW - 1, x + 1), yu = Math.max(0, y - 1), yd = Math.min(GH - 1, y + 1);
    const nx = -(h[y * GW + xr] - h[y * GW + xl]) / ((xr - xl) * cell), nz = -(h[yd * GW + x] - h[yu * GW + x]) / ((yd - yu) * cell), l = Math.hypot(nx, 1, nz);
    nor[v * 3] = nx / l; nor[v * 3 + 1] = 1 / l; nor[v * 3 + 2] = nz / l;
  }
  const index = []; const edges = []; // edges: [va, vb] along the outline
  for (let y = 0; y < GH - 1; y++) for (let x = 0; x < GW - 1; x++) {
    if (!quad[y * GW + x]) continue;
    const a = vid[y * GW + x], b = vid[y * GW + x + 1], c = vid[(y + 1) * GW + x], d = vid[(y + 1) * GW + x + 1];
    if ((x + y) & 1) index.push(a, c, b, b, c, d); else index.push(a, c, d, a, d, b);
    if (!isQuad(x, y - 1)) edges.push(a, b); if (!isQuad(x, y + 1)) edges.push(c, d);
    if (!isQuad(x - 1, y)) edges.push(a, c); if (!isQuad(x + 1, y)) edges.push(b, d);
  }
  // soften the staircase of the outline
  const nb = new Map();
  for (let k = 0; k < edges.length; k += 2) { const a = edges[k], b = edges[k + 1]; (nb.get(a) || nb.set(a, []).get(a)).push(b); (nb.get(b) || nb.set(b, []).get(b)).push(a); }
  for (let it = 0; it < 5; it++) {
    const moved = [];
    for (const [v, ns] of nb) { if (ns.length !== 2) continue; moved.push(v, pos[v * 3] * 0.5 + (pos[ns[0] * 3] + pos[ns[1] * 3]) * 0.25, pos[v * 3 + 2] * 0.5 + (pos[ns[0] * 3 + 2] + pos[ns[1] * 3 + 2]) * 0.25); }
    for (let k = 0; k < moved.length; k += 3) { pos[moved[k] * 3] = moved[k + 1]; pos[moved[k] * 3 + 2] = moved[k + 2]; }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aShade', new THREE.BufferAttribute(shade, 1));
  geo.setIndex(index);
  const land = new THREE.Mesh(geo, paint({ map: groundTexture, grain: 0.14, lit: 0.3, hi: 0.76 }));
  land.matrixAutoUpdate = false;

  // ── the underside ──
  // distance from the outline, in km (two-pass chamfer over the land vertices)
  const dist = new Float32Array(N).fill(1e6);
  const gridOf = new Int32Array(nv); for (let i = 0; i < N; i++) if (vid[i] >= 0) gridOf[vid[i]] = i;
  for (const v of nb.keys()) dist[gridOf[v]] = 0;
  const relax = (i, j, w) => { if (vid[j] >= 0 && dist[j] + w < dist[i]) dist[i] = dist[j] + w; };
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; if (vid[i] < 0) continue; if (x > 0) relax(i, i - 1, 1); if (y > 0) { relax(i, i - GW, 1); if (x > 0) relax(i, i - GW - 1, 1.414); if (x < GW - 1) relax(i, i - GW + 1, 1.414); } }
  for (let y = GH - 1; y >= 0; y--) for (let x = GW - 1; x >= 0; x--) { const i = y * GW + x; if (vid[i] < 0) continue; if (x < GW - 1) relax(i, i + 1, 1); if (y < GH - 1) { relax(i, i + GW, 1); if (x > 0) relax(i, i + GW - 1, 1.414); if (x < GW - 1) relax(i, i + GW + 1, 1.414); } }
  const dKm = (gx, gy) => { const i = gy * GW + gx; return gx < 0 || gy < 0 || gx >= GW || gy >= GH || vid[i] < 0 ? 0 : dist[i] * cell; };

  // a coarse, faceted keel: depths on a sparse grid, joined by flat triangles
  const CO = 9, cw = Math.ceil((GW - 1) / CO) + 1, chh = Math.ceil((GH - 1) / CO) + 1, keel = new Float32Array(cw * chh);
  for (let cy = 0; cy < chh; cy++) for (let cx = 0; cx < cw; cx++) {
    const gx = Math.min(GW - 1, cx * CO), gy = Math.min(GH - 1, cy * CO), d = dKm(gx, gy);
    const big = vnoise(cx / 3.1, cy / 3.1, 5), small = hash(cx, cy, 9);
    keel[cy * cw + cx] = 14 * (1 - Math.exp(-d / 5.2)) * (0.5 + 0.8 * big) + (small - 0.3) * 1.5 * Math.min(1, d / 3) + (small > 0.86 ? 2.6 * Math.min(1, d / 5) : 0);
  }
  const keelAt = (gx, gy) => {
    const fx = gx / CO, fy = gy / CO, cx = Math.min(cw - 2, fx | 0), cy = Math.min(chh - 2, fy | 0), u = fx - cx, v = fy - cy, i = cy * cw + cx;
    const a = keel[i], b = keel[i + 1], c = keel[i + cw], d = keel[i + cw + 1];
    if ((cx + cy) & 1) return u + v < 1 ? a + u * (b - a) + v * (c - a) : d + (1 - u) * (c - d) + (1 - v) * (b - d);
    return u > v ? a + u * (b - a) + v * (d - b) : a + u * (d - c) + v * (c - a);
  };
  const waist = (x, z) => -0.75 - vnoise(x / 7 + 3, z / 7, 2) * 0.7;

  // wall rings hang from every outline vertex; the lowest ring is shared with the keel
  const RINGS = 5, up = [], ud = [], uidx = [];
  const out = new Map(); // outline vertex → outward direction
  for (let k = 0; k < edges.length; k += 2) {
    const a = edges[k], b = edges[k + 1];
    let ex = pos[b * 3] - pos[a * 3], ez = pos[b * 3 + 2] - pos[a * 3 + 2]; const l = Math.hypot(ex, ez) || 1; let ox = -ez / l, oz = ex / l;
    // outward = away from land: test the grid cell on that side
    const mx = (pos[a * 3] + pos[b * 3]) / 2 + ox * cell * 0.7, mz = (pos[a * 3 + 2] + pos[b * 3 + 2]) / 2 + oz * cell * 0.7;
    const gx = Math.round((mx - x0) / cell - 0.5), gy = Math.round((mz - z0) / cell - 0.5);
    if (isQuad(gx, gy)) { ox = -ox; oz = -oz; }
    for (const v of [a, b]) { const o = out.get(v) || out.set(v, [0, 0]).get(v); o[0] += ox; o[1] += oz; }
  }
  let spout = null; // the lowest point of the outline: where the river leaves the island
  for (const [v, o] of out) if (!spout || pos[v * 3 + 1] < spout.y) { const l = Math.hypot(o[0], o[1]) || 1; spout = { x: pos[v * 3], y: pos[v * 3 + 1], z: pos[v * 3 + 2], ox: o[0] / l, oz: o[1] / l }; }
  const ringBase = new Map(); // outline vertex → first index of its ring column
  for (const [v, o] of out) {
    const l = Math.hypot(o[0], o[1]) || 1, ox = o[0] / l, oz = o[1] / l, x = pos[v * 3], yTop = pos[v * 3 + 1], z = pos[v * 3 + 2], yBot = waist(x, z);
    ringBase.set(v, up.length / 3);
    for (let r = 0; r <= RINGS; r++) {
      const t = r / RINGS, y = yTop + (yBot - yTop) * Math.pow(t, 0.85);
      const bulge = r === 0 ? 0 : (vnoise(x * 0.8 + z * 0.3, y * 1.4 + z * 0.5, 7) - 0.42) * 0.55 * Math.sin(Math.PI * Math.min(1, t * 0.9 + 0.1)) + (r === RINGS ? -0.12 : 0);
      up.push(x + ox * bulge, y, z + oz * bulge); ud.push(yTop - y);
    }
  }
  for (let k = 0; k < edges.length; k += 2) {
    const a = ringBase.get(edges[k]), b = ringBase.get(edges[k + 1]);
    for (let r = 0; r < RINGS; r++) uidx.push(a + r, a + r + 1, b + r, b + r, a + r + 1, b + r + 1);
  }
  const kv = new Int32Array(nv).fill(-1);
  for (let v = 0; v < nv; v++) {
    if (ringBase.has(v)) { kv[v] = ringBase.get(v) + RINGS; continue; }
    const g = gridOf[v], gx = g % GW, gy = (g / GW) | 0, x = pos[v * 3], z = pos[v * 3 + 2], d = dist[g] * cell;
    const depth = Math.min(keelAt(gx, gy), d * 2.3 + 0.1);
    kv[v] = up.length / 3; up.push(x, waist(x, z) - depth, z); ud.push(9);
  }
  for (let k = 0; k < index.length; k += 3) uidx.push(kv[index[k]], kv[index[k + 2]], kv[index[k + 1]]);
  const ugeo = new THREE.BufferGeometry();
  ugeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(up), 3));
  ugeo.setAttribute('aDepth', new THREE.BufferAttribute(new Float32Array(ud), 1));
  ugeo.setAttribute('aShade', new THREE.BufferAttribute(new Float32Array(up.length / 3).fill(1), 1));
  ugeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(up.length), 3));
  ugeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array((up.length / 3) * 2), 2));
  ugeo.setIndex(uidx);
  const under = new THREE.Mesh(ugeo, paint({ flat: true, under: true, side: THREE.DoubleSide, grain: 0.0, lit: 0.05, hi: 0.7 }));
  under.matrixAutoUpdate = false;

  const outline = new Float32Array(nb.size * 3); { let k = 0; for (const v of nb.keys()) { outline[k++] = pos[v * 3]; outline[k++] = pos[v * 3 + 1]; outline[k++] = pos[v * 3 + 2]; } }
  return { land, under, outline, spout, heightAt, shadeAt, GW, GH, cell, x0, z0, inside, isLand: (x, z) => { const gx = Math.round((x - x0) / cell), gy = Math.round((z - z0) / cell); return gx >= 0 && gy >= 0 && gx < GW && gy < GH && vid[gy * GW + gx] >= 0; } };
}
