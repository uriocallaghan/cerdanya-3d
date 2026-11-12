// Plastilina — the hand-rolled props: every shape starts from a ball or a block of clay
// and keeps soft, slightly lumpy edges. Each geometry carries `aMix` (0..1) so one
// instanced mesh can hold two clay colours (foliage + trunk, wall + window, ...).
import * as THREE from './three.module.min.js';
import { rng } from './clay.js';

const R = rng(99);

export function setMix(g, v) {
  const n = g.attributes.position.count; const a = new Float32Array(n).fill(v);
  g.setAttribute('aMix', new THREE.BufferAttribute(a, 1)); return g;
}

export function merge(list) {
  const gs = list.map((g) => (g.index ? g : indexify(g)));
  let nv = 0, ni = 0; for (const g of gs) { nv += g.attributes.position.count; ni += g.index.count; }
  const pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), mix = new Float32Array(nv), idx = new Uint32Array(ni);
  let ov = 0, oi = 0;
  for (const g of gs) {
    const c = g.attributes.position.count;
    pos.set(g.attributes.position.array, ov * 3); nor.set(g.attributes.normal.array, ov * 3);
    if (g.attributes.aMix) mix.set(g.attributes.aMix.array, ov);
    const I = g.index.array; for (let k = 0; k < I.length; k++) idx[oi + k] = I[k] + ov;
    ov += c; oi += I.length;
  }
  const m = new THREE.BufferGeometry();
  m.setAttribute('position', new THREE.BufferAttribute(pos, 3)); m.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  m.setAttribute('aMix', new THREE.BufferAttribute(mix, 1)); m.setIndex(new THREE.BufferAttribute(nv > 65535 ? idx : Uint16Array.from(idx), 1));
  m.computeBoundingSphere(); return m;
}
function indexify(g) { const n = g.attributes.position.count; g.setIndex(Array.from({ length: n }, (_, i) => i)); return g; }

// lumpy displacement: hand-made imperfection
function lump(g, amt, freq = 2.3, seed = 1) {
  const p = g.attributes.position, v = new THREE.Vector3();
  const a = seed * 1.7, b = seed * 2.9, c = seed * 0.6;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = Math.sin(v.x * freq + a) * Math.sin(v.y * freq * 1.3 + b) * Math.sin(v.z * freq * 0.9 + c) + 0.5 * Math.sin(v.x * freq * 2.1 + v.z * freq * 1.7 + a);
    const len = v.length() || 1; v.multiplyScalar(1 + (n * amt) / len); p.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

// a block of clay with rounded edges
export function roundedBox(w, h, d, r, seg = 4, lumpAmt = 0) {
  const g = new THREE.BoxGeometry(w, h, d, seg, seg, seg);
  const p = g.attributes.position, nrm = g.attributes.normal; const hw = w / 2 - r, hh = h / 2 - r, hd = d / 2 - r;
  const v = new THREE.Vector3(), inner = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    inner.set(Math.max(-hw, Math.min(hw, v.x)), Math.max(-hh, Math.min(hh, v.y)), Math.max(-hd, Math.min(hd, v.z)));
    n.subVectors(v, inner); if (n.lengthSq() < 1e-9) n.fromBufferAttribute(nrm, i); n.normalize();
    v.copy(inner).addScaledVector(n, r); p.setXYZ(i, v.x, v.y, v.z); nrm.setXYZ(i, n.x, n.y, n.z);
  }
  const m = mergeVerts(g);
  if (lumpAmt) { lump(m, lumpAmt, 3.1, R() * 9); }
  m.computeVertexNormals();
  return m;
}
// weld duplicate vertices so normals smooth across the rounded box seams
function mergeVerts(g) {
  const p = g.attributes.position, map = new Map(), pos = [], remap = new Uint32Array(p.count);
  for (let i = 0; i < p.count; i++) { const k = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
    let j = map.get(k); if (j === undefined) { j = pos.length / 3; map.set(k, j); pos.push(p.getX(i), p.getY(i), p.getZ(i)); } remap[i] = j; }
  const idx = g.index ? g.index.array : Array.from({ length: p.count }, (_, i) => i), ni = []; for (let k = 0; k < idx.length; k += 3) { const a = remap[idx[k]], b = remap[idx[k + 1]], c = remap[idx[k + 2]]; if (a !== b && b !== c && a !== c) ni.push(a, b, c); }
  const m = new THREE.BufferGeometry(); m.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); m.setIndex(ni); m.computeVertexNormals(); return m;
}

export function ball(r, detail = 2, lumpAmt = 0.04, seed = 1) {
  const g = mergeVerts(new THREE.IcosahedronGeometry(r, detail));
  if (lumpAmt) lump(g, lumpAmt, 2.7 / r, seed);
  g.computeVertexNormals(); return g;
}

// fir: three stacked clay cones with tool-cut notches on each rim, on a little trunk
export function firGeometry(lod = 0) {
  const seg = lod ? 6 : 10, parts = [];
  const tiers = [ // [bottom y, top y, radius]
    [0.55, 2.0, 1.0], [1.35, 2.75, 0.78], [2.1, 3.45, 0.55],
  ];
  tiers.forEach(([y0, y1, r], t) => {
    const prof = lod
      ? [new THREE.Vector2(0.001, y1), new THREE.Vector2(r, y0 + 0.04), new THREE.Vector2(r * 0.3, y0 - 0.02)]
      : [new THREE.Vector2(0.001, y1), new THREE.Vector2(r * 0.42, y1 - (y1 - y0) * 0.35), new THREE.Vector2(r * 0.97, y0 + 0.1), new THREE.Vector2(r * 0.88, y0 - 0.05), new THREE.Vector2(r * 0.3, y0 - 0.02)];
    const g = mergeVerts(new THREE.LatheGeometry(prof, seg, t * 0.7));
    if (!lod) {
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) { // notches: the modelling knife pressed in round each rim
        const x = p.getX(i), z = p.getZ(i), y = p.getY(i); const rr = Math.hypot(x, z); if (rr < r * 0.6) continue;
        const ang = Math.atan2(z, x) - t * 0.7; const k = Math.pow(Math.max(0, Math.cos(ang * 5)), 6) * 0.24;
        p.setXYZ(i, x * (1 - k), y + k * 0.2, z * (1 - k));
      }
    }
    g.computeVertexNormals(); parts.push(setMix(g, 0));
  });
  const trunk = new THREE.CylinderGeometry(0.15, 0.2, 0.75, lod ? 5 : 7, 1, true); trunk.translate(0, 0.37, 0); parts.push(setMix(trunk, 1));
  return merge(parts);
}

export function ballTreeGeometry() {
  const crown = ball(0.95, 2, 0.08, 3); crown.scale(1, 1.08, 1); crown.translate(0, 1.55, 0);
  const trunk = new THREE.CylinderGeometry(0.13, 0.19, 1.0, 6, 1, true); trunk.translate(0, 0.5, 0);
  return merge([setMix(crown, 0), setMix(trunk, 1)]);
}

// house: plaster/stone block with a door and windows (aMix=1) and a chimney
export function houseBodyGeometry() {
  const body = setMix(roundedBox(1.6, 1.15, 1.15, 0.13, 3, 0.02), 0); body.translate(0, 0.575, 0);
  const parts = [body];
  const win = (x, y, z, w, h, axis) => { const g = roundedBox(axis === 'z' ? w : 0.1, h, axis === 'z' ? 0.1 : w, 0.03, 1); g.translate(x, y, z); parts.push(setMix(g, 1)); };
  win(-0.35, 0.72, 0.56, 0.22, 0.26, 'z'); win(0.38, 0.72, 0.56, 0.22, 0.26, 'z'); win(0.0, 0.32, 0.56, 0.26, 0.5, 'z');
  win(-0.35, 0.72, -0.56, 0.22, 0.26, 'z'); win(0.38, 0.72, -0.56, 0.22, 0.26, 'z');
  win(0.78, 0.7, 0.0, 0.24, 0.26, 'x');
  const ch = setMix(roundedBox(0.24, 0.6, 0.24, 0.06, 2), 1); ch.translate(0.48, 1.55, -0.18); parts.push(ch);
  return merge(parts);
}
export function roofGeometry() {
  const g = roundedBox(1.9, 0.78, 1.5, 0.09, 4, 0.0);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); const t = Math.max(0, Math.min(1, (y + 0.39) / 0.78)); p.setZ(i, p.getZ(i) * (1 - t * 0.94)); }
  g.computeVertexNormals(); g.translate(0, 1.15 + 0.36, 0); return setMix(g, 0);
}
export function towerGeometry() {
  const body = setMix(roundedBox(1.05, 3.4, 1.05, 0.12, 4, 0.03), 0); body.translate(0, 1.7, 0);
  const parts = [body];
  for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2; const g = roundedBox(0.3, 0.42, 0.1, 0.05, 2); g.rotateY(a); g.translate(Math.sin(a) * 0.52, 2.85, Math.cos(a) * 0.52); parts.push(setMix(g, 1)); }
  const door = roundedBox(0.3, 0.5, 0.1, 0.05, 2); door.translate(0, 0.25, 0.52); parts.push(setMix(door, 1));
  return merge(parts);
}
export function towerRoofGeometry() {
  const g = mergeVerts(new THREE.ConeGeometry(0.86, 1.15, 4, 3)); g.rotateY(Math.PI / 4); g.computeVertexNormals(); g.translate(0, 3.4 + 0.55, 0); return setMix(g, 0);
}

// sheep: a woolly ball and a black head on four black legs
export function sheepBodyGeometry() {
  const g = ball(0.5, 2, 0.07, 7); g.scale(1.15, 0.85, 0.85); g.translate(0, 0.62, 0); return setMix(g, 0);
}
export function sheepHeadGeometry() {
  const head = ball(0.2, 1, 0.01, 2); head.scale(1.25, 0.95, 0.9); head.translate(0.62, 0.78, 0);
  const earL = ball(0.08, 1, 0); earL.scale(1.6, 0.6, 1); earL.translate(0.58, 0.9, 0.18);
  const earR = earL.clone(); earR.translate(0, 0, -0.36);
  const legs = []; for (const [x, z] of [[0.3, 0.2], [0.3, -0.2], [-0.3, 0.2], [-0.3, -0.2]]) { const l = new THREE.CylinderGeometry(0.07, 0.06, 0.42, 6, 1, true); l.translate(x, 0.21, z); legs.push(l); }
  return merge([setMix(head, 0), setMix(earL, 0), setMix(earR, 0), ...legs.map((l) => setMix(l, 0))]);
}
// cow: white block with spots (shader), head with a pink muzzle (aMix=1), legs
export function cowBodyGeometry() {
  const body = setMix(roundedBox(1.45, 0.72, 0.72, 0.26, 4, 0.02), 0); body.translate(0, 0.86, 0);
  const parts = [body];
  for (const [x, z] of [[0.48, 0.22], [0.48, -0.22], [-0.48, 0.22], [-0.48, -0.22]]) { const l = roundedBox(0.2, 0.62, 0.2, 0.08, 2); l.translate(x, 0.31, z); parts.push(setMix(l, 0)); }
  const tail = new THREE.CylinderGeometry(0.035, 0.04, 0.6, 5, 1, true); tail.rotateZ(-0.25); tail.translate(-0.78, 0.82, 0); parts.push(setMix(tail, 0));
  return merge(parts);
}
export function cowHeadGeometry() {
  const head = roundedBox(0.46, 0.42, 0.4, 0.15, 3); head.translate(0.9, 1.12, 0);
  const muzzle = roundedBox(0.2, 0.26, 0.36, 0.1, 2); muzzle.translate(1.13, 1.04, 0);
  const hornL = new THREE.ConeGeometry(0.05, 0.22, 6); hornL.rotateX(-0.9); hornL.translate(0.88, 1.38, 0.2);
  const hornR = new THREE.ConeGeometry(0.05, 0.22, 6); hornR.rotateX(0.9); hornR.translate(0.88, 1.38, -0.2);
  const bell = ball(0.08, 1, 0); bell.translate(0.95, 0.82, 0);
  return merge([setMix(head, 0), setMix(muzzle, 1), setMix(hornL, 1), setMix(hornR, 1), setMix(bell, 1)]);
}
// haystack: a golden dome
export function stackGeometry() {
  const g = mergeVerts(new THREE.SphereGeometry(0.75, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.62));
  lump(g, 0.03, 4, 4); g.scale(1, 1.25, 1); g.computeVertexNormals(); g.translate(0, -0.2, 0); return setMix(g, 0);
}
// cumulus: lumps of white clay, flattened underneath
export function cloudGeometry(seed) {
  const r = rng(seed); const parts = [];
  const n = 9 + Math.floor(r() * 5);
  for (let k = 0; k < n; k++) {
    const t = k / (n - 1) - 0.5; const rad = (1 - Math.abs(t) * 1.1) * (9 + r() * 6) + 4;
    const b = ball(rad, 2, rad * 0.04, k + seed);
    b.translate(t * 46 + (r() - 0.5) * 6, rad * 0.55 + r() * 5 + (1 - Math.abs(t) * 2) * 6, (r() - 0.5) * 10);
    parts.push(b);
  }
  for (let k = 0; k < 4; k++) { const rad = 6 + r() * 4; const b = ball(rad, 2, rad * 0.05, 50 + k + seed); b.translate((r() - 0.5) * 24, rad + 14 + r() * 8, (r() - 0.5) * 8); parts.push(b); }
  const g = merge(parts.map((p) => setMix(p, 0)));
  const p = g.attributes.position; // flat base
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); if (y < 2) p.setY(i, 2 - (2 - y) * 0.25); }
  g.computeVertexNormals();
  // aMix = height factor for the lilac underside
  const mix = g.attributes.aMix; let ymax = 0; for (let i = 0; i < p.count; i++) ymax = Math.max(ymax, p.getY(i));
  for (let i = 0; i < p.count; i++) mix.setX(i, 1 - Math.min(1, Math.max(0, (p.getY(i) - 1) / (ymax * 0.55))));
  return g;
}
export function puffGeometry() { return setMix(ball(0.5, 1, 0.04, 11), 0); }
// tiny train car: yellow body with a red band and dark windows (shader), roof
export function carGeometry(engine) {
  const L = engine ? 2.1 : 2.3;
  const body = roundedBox(L, 0.95, 0.9, 0.2, 4); body.translate(0, 0.72, 0);
  const roof = roundedBox(L + 0.1, 0.18, 1.0, 0.08, 2); roof.translate(0, 1.24, 0);
  const wheels = []; for (const x of [-L * 0.32, L * 0.32]) for (const z of [0.36, -0.36]) { const w = new THREE.CylinderGeometry(0.2, 0.2, 0.1, 10); w.rotateX(Math.PI / 2); w.translate(x, 0.2, z); wheels.push(setMix(w, 1)); }
  const parts = [setMix(body, 0), setMix(roof, 1), ...wheels];
  if (engine) { const pan = roundedBox(0.12, 0.5, 0.12, 0.04, 2); pan.translate(0.3, 1.5, 0); parts.push(setMix(pan, 1)); }
  return merge(parts);
}
export function postGeometry() { const g = new THREE.CylinderGeometry(0.06, 0.07, 3.2, 6, 1); g.translate(0, 1.6, 0); return setMix(g, 0); }
