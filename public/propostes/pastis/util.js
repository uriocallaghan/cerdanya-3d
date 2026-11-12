// Small shared helpers: seeded random, geometry building/merging, data loading, terrain sampling.
import * as THREE from 'three';

export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

// ---------- geometry assembly
// A Builder collects triangles with position / normal / color / uv and produces a BufferGeometry.
export class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.idx = []; }
  get count() { return this.p.length / 3; }
  vert(x, y, z, nx, ny, nz, r = 1, g = 1, b = 1, u = 0, v = 0) {
    this.p.push(x, y, z); this.n.push(nx, ny, nz); this.c.push(r, g, b); this.uv.push(u, v);
    return this.count - 1;
  }
  tri(a, b, c) { this.idx.push(a, b, c); }
  // append a geometry (non-indexed or indexed) transformed by matrix m, tinted with colour
  add(geo, m, color, uvOff) {
    const base = this.count;
    const P = geo.attributes.position, N = geo.attributes.normal, UV = geo.attributes.uv, CO = geo.attributes.color;
    const v = new THREE.Vector3(), n = new THREE.Vector3();
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    for (let i = 0; i < P.count; i++) {
      v.fromBufferAttribute(P, i).applyMatrix4(m);
      n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      let r = 1, g = 1, b = 1;
      if (color) { r = color.r; g = color.g; b = color.b; }
      if (CO) { r *= CO.getX(i); g *= CO.getY(i); b *= CO.getZ(i); }
      let u = UV ? UV.getX(i) : 0, w = UV ? UV.getY(i) : 0;
      if (uvOff) { u = uvOff[0] + u * uvOff[2]; w = uvOff[1] + w * uvOff[3]; }
      this.vert(v.x, v.y, v.z, n.x, n.y, n.z, r, g, b, u, w);
    }
    if (geo.index) for (let i = 0; i < geo.index.count; i++) this.idx.push(base + geo.index.getX(i));
    else for (let i = 0; i < P.count; i++) this.idx.push(base + i);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}

export const M4 = () => new THREE.Matrix4();
export const compose = (x, y, z, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), new THREE.Vector3(sx, sy, sz));

// ---------- loading
async function bitmap(url) {
  const blob = await (await fetch(url)).blob();
  try { return await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }
  catch {
    const img = new Image(); img.src = URL.createObjectURL(blob); await img.decode(); return img;
  }
}
function pixels(img) {
  const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, c.width, c.height).data;
}

export async function loadData(base) {
  const [relief, cover, info, scatter, places] = await Promise.all([
    bitmap(base + 'data/relief.webp'), bitmap(base + 'data/cover.webp'), bitmap(base + 'data/info.webp'),
    fetch(base + 'data/scatter.json').then((r) => r.json()),
    fetch('/data/places.geojson').then((r) => r.json()),
  ]);
  const { CW, CH } = scatter.meta;
  const px = pixels(relief);
  const elev = new Float32Array(CW * CH), mask = new Float32Array(CW * CH);
  for (let i = 0; i < CW * CH; i++) { elev[i] = (px[i * 4] * 256 + px[i * 4 + 1]) / 16; mask[i] = px[i * 4 + 2] / 255; }
  return { meta: scatter.meta, scatter, places, elev, mask, cover, info, terrain: new Terrain(scatter.meta, elev, mask) };
}

// ---------- terrain sampling in z11-crop pixel space and world space
export class Terrain {
  constructor(meta, elev, mask) { Object.assign(this, meta); this.elev = elev; this.mask = mask; }
  bil(a, x, y) {
    const W = this.CW, H = this.CH;
    x = Math.max(0, Math.min(W - 1.001, x)); y = Math.max(0, Math.min(H - 1.001, y));
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * W + x0;
    return (a[i] * (1 - fx) + a[i + 1] * fx) * (1 - fy) + (a[i + W] * (1 - fx) + a[i + W + 1] * fx) * fy;
  }
  e(px, py) { return this.bil(this.elev, px, py); }
  m(px, py) { return this.bil(this.mask, px, py); }
  yOfE(e) { return this.BASE + (e - this.EMIN) * this.EX; }
  y(px, py) { return this.yOfE(this.e(px, py)); }
  wx(px) { return (px - this.CW / 2) * this.S; }
  wz(py) { return (py - this.CH / 2) * this.S; }
  px(wx) { return wx / this.S + this.CW / 2; }
  py(wz) { return wz / this.S + this.CH / 2; }
  yw(x, z) { return this.y(this.px(x), this.py(z)); }
  mw(x, z) { return this.m(this.px(x), this.py(z)); }
  // world-space normal of the heightfield
  normal(px, py, out = new THREE.Vector3()) {
    const d = 1;
    const hx = (this.y(px + d, py) - this.y(px - d, py)) / (2 * d * this.S);
    const hz = (this.y(px, py + d) - this.y(px, py - d)) / (2 * d * this.S);
    return out.set(-hx, 1, -hz).normalize();
  }
  lngLat(lng, lat) {
    const n = 2048;
    const x = ((lng + 180) / 360) * n, y = ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * n;
    return [(x - 1032) * 256 - this.CX0, (y - 755) * 256 - this.CY0];
  }
}
