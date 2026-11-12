// Everything piped, moulded or sprinkled on the cake.
import * as THREE from 'three';
import { Builder, compose, rng } from './util.js';
import { GLSL_NOISE } from './glsl.js';

const V3 = THREE.Vector3;
const col = (h) => new THREE.Color(h);

// ---------- instancing split between the cake body and the slice
export function splitInstances(geo, mat, items, inSlice, { cast = true, receive = true } = {}) {
  const groups = [[], []];
  for (const it of items) groups[inSlice(it.px, it.py) ? 1 : 0].push(it);
  return groups.map((list) => {
    const im = new THREE.InstancedMesh(geo, mat, Math.max(1, list.length));
    im.count = list.length;
    list.forEach((it, i) => { im.setMatrixAt(i, it.m); if (it.c) im.setColorAt(i, it.c); });
    if (list.length && list[0].c) im.instanceColor.needsUpdate = true;
    im.castShadow = cast; im.receiveShadow = receive;
    im.computeBoundingSphere();
    im.frustumCulled = false;
    return im;
  });
}

// ---------- piped star-tip fir
export function firGeometry() {
  const b = new Builder();
  const tiers = [[0.0, 0.058, 0.037], [0.03, 0.084, 0.029], [0.056, 0.112, 0.02]];
  const PTS = 5, RING = PTS * 2;
  for (const [y0, y1, r0] of tiers) {
    const rings = [0, 0.45, 0.82];
    const base = b.count;
    rings.forEach((t, ri) => {
      const r = r0 * Math.pow(1 - t, 0.95) * (ri === 0 ? 1.0 : 1.04);
      const y = y0 + (y1 - y0) * t - (ri === 0 ? 0.004 : 0);
      for (let k = 0; k < RING; k++) {
        const a = (k / RING) * Math.PI * 2 + t * 0.7;
        const outer = k % 2 === 0;
        const rr = r * (outer ? 1 : 0.74);
        const shade = (outer ? 1.0 : 0.8) * (0.82 + 0.25 * t);
        b.vert(Math.cos(a) * rr, y, Math.sin(a) * rr, Math.cos(a), 0.6, Math.sin(a), shade, shade, shade);
      }
    });
    const apex = b.vert(0, y1, 0, 0, 1, 0, 1.08, 1.08, 1.08);
    for (let ri = 0; ri < rings.length - 1; ri++) for (let k = 0; k < RING; k++) {
      const a = base + ri * RING + k, a2 = base + ri * RING + ((k + 1) % RING);
      b.tri(a, a + RING, a2 + RING); b.tri(a, a2 + RING, a2);
    }
    const last = base + (rings.length - 1) * RING;
    for (let k = 0; k < RING; k++) b.tri(last + k, apex, last + ((k + 1) % RING));
    if (y0 === 0) {
      const under = b.vert(0, y0 + 0.006, 0, 0, -1, 0, 0.5, 0.5, 0.5);
      for (let k = 0; k < RING; k++) b.tri(base + k, base + ((k + 1) % RING), under);
    }
  }
  const g = b.geometry(); g.computeVertexNormals();
  return g;
}

// ---------- piped rosette tree on a chocolate stick (plain hedgerows)
export function rosetteGeometry() {
  const b = new Builder();
  const trunk = new THREE.CylinderGeometry(0.0045, 0.0055, 0.03, 5, 1, true);
  b.add(trunk, compose(0, 0.012, 0), col('#4a2c1d'));
  const s = new THREE.SphereGeometry(0.026, 12, 8);
  const p = s.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const v = new V3().fromBufferAttribute(p, i);
    const th = Math.atan2(v.z, v.x), ph = Math.acos(Math.max(-1, Math.min(1, v.y / 0.026)));
    const k = 1 + 0.13 * Math.sin(7 * th + ph * 5) * Math.sin(ph);
    v.multiplyScalar(k); v.y *= 1.1; p.setXYZ(i, v.x, v.y, v.z);
  }
  s.computeVertexNormals();
  const cs = [];
  for (let i = 0; i < p.count; i++) { const y = p.getY(i); const sh = 0.75 + 0.3 * (y / 0.03 + 1) / 2; cs.push(sh, sh, sh); }
  s.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
  b.add(s, compose(0, 0.05, 0));
  return b.geometry();
}

// ---------- gingerbread atlas (walls, roofs, gables, tower)
export function gingerAtlas() {
  const S = 512, c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d'); const r = rng(5);
  const ginger = (x, y, w, h) => {
    g.fillStyle = '#b8743f'; g.fillRect(x, y, w, h);
    for (let i = 0; i < w * h / 30; i++) { g.fillStyle = r() < 0.5 ? 'rgba(90,45,15,0.18)' : 'rgba(255,210,150,0.14)'; g.fillRect(x + r() * w, y + r() * h, 2, 2); }
  };
  const icing = (w) => { g.strokeStyle = '#fffaf2'; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; };
  const pipe = (fn, w) => { g.save(); g.translate(1.5, 2); icing(w); g.strokeStyle = 'rgba(120,70,40,0.35)'; fn(); g.restore(); icing(w); fn(); };
  const windowAt = (x, y, w, h) => {
    g.fillStyle = '#f7c64e'; g.fillRect(x, y, w, h); // candy-glass window
    g.fillStyle = 'rgba(255,255,255,0.4)'; g.fillRect(x + 3, y + 3, w * 0.3, h * 0.4);
    pipe(() => { g.strokeRect(x, y, w, h); g.beginPath(); g.moveTo(x + w / 2, y); g.lineTo(x + w / 2, y + h); g.moveTo(x, y + h / 2); g.lineTo(x + w, y + h / 2); g.stroke(); }, 5);
    pipe(() => { g.beginPath(); for (let k = 0; k <= 4; k++) { const xx = x - 4 + (k * (w + 8)) / 4; g.moveTo(xx, y + h + 6); g.arc(xx, y + h + 6, 0.5, 0, 6.3); } g.stroke(); }, 6);
  };
  // A: front wall (door + window)
  ginger(0, 0, 256, 256);
  g.fillStyle = '#7a3f22'; g.beginPath(); g.roundRect(150, 120, 64, 136, [32, 32, 0, 0]); g.fill();
  pipe(() => { g.beginPath(); g.roundRect(150, 120, 64, 136, [32, 32, 0, 0]); g.stroke(); }, 6);
  g.fillStyle = '#f2b23e'; g.beginPath(); g.arc(200, 195, 6, 0, 7); g.fill();
  windowAt(36, 92, 74, 70);
  pipe(() => { g.beginPath(); for (let x = 6; x < 256; x += 22) { g.moveTo(x, 10); g.quadraticCurveTo(x + 11, 26, x + 22, 10); } g.stroke(); }, 6);
  // candy dots
  for (const [x, y, cc] of [[30, 210, '#ef6f8a'], [110, 222, '#7dc8e8'], [70, 230, '#9ad07a']]) { g.fillStyle = cc; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); g.fillStyle = 'rgba(255,255,255,0.6)'; g.beginPath(); g.arc(x - 3, y - 3, 3, 0, 7); g.fill(); }
  // B: side wall (two windows)
  ginger(256, 0, 256, 256);
  windowAt(290, 80, 66, 66); windowAt(408, 80, 66, 66);
  pipe(() => { g.beginPath(); for (let x = 262; x < 512; x += 22) { g.moveTo(x, 10); g.quadraticCurveTo(x + 11, 26, x + 22, 10); } g.stroke(); }, 6);
  pipe(() => { g.beginPath(); g.moveTo(266, 236); g.lineTo(502, 236); g.stroke(); }, 5);
  // C: roof (red sugar glaze, scalloped tiles, white icing drip at the eave)
  const rg = g.createLinearGradient(0, 256, 0, 384);
  rg.addColorStop(0, '#e2483f'); rg.addColorStop(1, '#c9302c');
  g.fillStyle = rg; g.fillRect(0, 256, 512, 128);
  g.strokeStyle = 'rgba(120,20,20,0.45)'; g.lineWidth = 3;
  for (let y = 270; y < 372; y += 16) { g.beginPath(); for (let x = ((y / 16) % 2) * 12; x < 512; x += 24) { g.moveTo(x, y); g.arc(x + 12, y, 12, Math.PI, 0, true); } g.stroke(); }
  g.fillStyle = 'rgba(255,255,255,0.22)'; g.fillRect(0, 262, 512, 10);
  // icing drips along the bottom edge
  g.fillStyle = '#fffaf2';
  g.fillRect(0, 366, 512, 18);
  for (let x = 0; x < 512; x += 18) { const d = 6 + r() * 14; g.beginPath(); g.roundRect(x + 3, 372, 10, d + 6, 5); g.fill(); }
  // D: gable (round window) + E: plain gingerbread
  ginger(0, 384, 256, 128);
  windowAt(104, 430, 48, 44);
  ginger(256, 384, 128, 128);
  // F: tower face (bell openings + clock)
  ginger(384, 384, 128, 128);
  g.fillStyle = '#5a2c18'; g.beginPath(); g.roundRect(420, 396, 22, 36, [11, 11, 0, 0]); g.roundRect(454, 396, 22, 36, [11, 11, 0, 0]); g.fill();
  pipe(() => { g.beginPath(); g.roundRect(420, 396, 22, 36, [11, 11, 0, 0]); g.roundRect(454, 396, 22, 36, [11, 11, 0, 0]); g.stroke(); }, 4);
  g.fillStyle = '#fffaf2'; g.beginPath(); g.arc(448, 466, 18, 0, 7); g.fill();
  g.strokeStyle = '#6b3a20'; g.lineWidth = 3; g.beginPath(); g.moveTo(448, 466); g.lineTo(448, 454); g.moveTo(448, 466); g.lineTo(457, 468); g.stroke();
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.flipY = false;
  return tex;
}
const UV = { front: [0, 0, 0.5, 0.5], side: [0.5, 0, 0.5, 0.5], roof: [0, 0.5, 1, 0.25], gable: [0, 0.75, 0.5, 0.25], plain: [0.5, 0.75, 0.25, 0.25], tower: [0.75, 0.75, 0.25, 0.25] };

function quad(b, p0, p1, p2, p3, uv, flipU = false) {
  // p0 bottom-left, p1 bottom-right, p2 top-right, p3 top-left (as seen from outside)
  const n = new V3().subVectors(p1, p0).cross(new V3().subVectors(p3, p0)).normalize();
  const [u0, v0, du, dv] = uv;
  const U = (s, t) => [u0 + (flipU ? 1 - s : s) * du, v0 + (1 - t) * dv];
  const ids = [[p0, 0, 0], [p1, 1, 0], [p2, 1, 1], [p3, 0, 1]].map(([p, s, t]) => b.vert(p.x, p.y, p.z, n.x, n.y, n.z, 1, 1, 1, ...U(s, t)));
  b.tri(ids[0], ids[1], ids[2]); b.tri(ids[0], ids[2], ids[3]);
}
function triFace(b, p0, p1, p2, uv) {
  const n = new V3().subVectors(p1, p0).cross(new V3().subVectors(p2, p0)).normalize();
  const [u0, v0, du, dv] = uv;
  const a = b.vert(p0.x, p0.y, p0.z, n.x, n.y, n.z, 1, 1, 1, u0, v0 + dv);
  const c = b.vert(p1.x, p1.y, p1.z, n.x, n.y, n.z, 1, 1, 1, u0 + du, v0 + dv);
  const d = b.vert(p2.x, p2.y, p2.z, n.x, n.y, n.z, 1, 1, 1, u0 + du / 2, v0);
  b.tri(a, c, d);
}
// box walls with a gabled roof. returns {walls, roof} builders filled
function gableHouse(bw, br, w, d, h, rh, o = 0.0045, wallUV = [UV.front, UV.side]) {
  const x = w / 2, z = d / 2, P = (a, b2, c) => new V3(a, b2, c);
  quad(bw, P(-x, -0.006, z), P(x, -0.006, z), P(x, h, z), P(-x, h, z), wallUV[0]);
  quad(bw, P(x, -0.006, -z), P(-x, -0.006, -z), P(-x, h, -z), P(x, h, -z), wallUV[0], true);
  quad(bw, P(x, -0.006, z), P(x, -0.006, -z), P(x, h, -z), P(x, h, z), wallUV[1]);
  quad(bw, P(-x, -0.006, -z), P(-x, -0.006, z), P(-x, h, z), P(-x, h, -z), wallUV[1]);
  triFace(bw, P(-x, h, z), P(x, h, z), P(0, h + rh, z), UV.gable);
  triFace(bw, P(x, h, -z), P(-x, h, -z), P(0, h + rh, -z), UV.gable);
  // roof slabs (ridge along x... here ridge along z so gables face ±z)
  const t = 0.004;
  const eL = P(-x - o, h - o * 0.9, 0), ridge = P(0, h + rh + t, 0);
  for (const s of [-1, 1]) {
    const ex = s * (x + o), ey = h - o * 0.9;
    const a = P(ex, ey, z + o), b2 = P(ex, ey, -z - o), c = P(0, h + rh + t, -z - o), dd = P(0, h + rh + t, z + o);
    if (s > 0) quad(br, a, b2, c, dd, UV.roof, false); else quad(br, b2, a, dd, c, UV.roof, false);
    // eave thickness strip
    quad(br, P(ex, ey - t, z + o), P(ex, ey - t, -z - o), P(ex, ey, -z - o), P(ex, ey, z + o).setX(ex), [0, 0.74, 1, 0.01]);
  }
  void eL; void ridge;
}
export function houseGeometries() {
  const bw = new Builder(), br = new Builder();
  gableHouse(bw, br, 0.034, 0.044, 0.026, 0.024);
  // chimney
  const ch = new THREE.BoxGeometry(0.007, 0.016, 0.007);
  bw.add(ch, compose(0.009, 0.046, -0.01), null, UV.plain);
  return { walls: bw.geometry(), roof: br.geometry() };
}
export function churchGeometries(bell = false) {
  const bw = new Builder(), br = new Builder();
  gableHouse(bw, br, 0.04, 0.074, 0.034, 0.028, 0.005, [UV.gable, UV.side]);
  // tower at the front
  const tw = bell ? 0.034 : 0.026, th = bell ? 0.13 : 0.09, tz = 0.037 + tw / 2 - 0.004;
  const P = (a, b2, c) => new V3(a, b2, c), x = tw / 2;
  const faces = [[0, 1], [1, 0], [0, -1], [-1, 0]];
  for (const [fx, fz] of faces) {
    // build each side as a quad facing (fx,fz)
    const rx = -fz, rz = fx; // right vector
    const c0 = P(fx * x + rx * x, -0.006, tz + fz * x + rz * x), c1 = P(fx * x - rx * x, -0.006, tz + fz * x - rz * x);
    const c2 = c1.clone().setY(th), c3 = c0.clone().setY(th);
    quad(bw, c0, c1, c2, c3, UV.tower);
  }
  // pyramid spire with red glaze
  const sh = bell ? 0.05 : 0.045, o = 0.004;
  const apex = P(0, th + sh, tz);
  for (const [fx, fz] of faces) {
    const rx = -fz, rz = fx;
    const a = P(fx * (x + o) - rx * (x + o), th - 0.002, tz + fz * (x + o) - rz * (x + o));
    const b2 = P(fx * (x + o) + rx * (x + o), th - 0.002, tz + fz * (x + o) + rz * (x + o));
    triFace(br, b2, a, apex, UV.roof);
  }
  // a little sugar-pearl on top
  br.add(new THREE.SphereGeometry(0.004, 8, 6), compose(0, th + sh + 0.003, tz), null, [0, 0.74, 0.1, 0.01]);
  return { walls: bw.geometry(), roof: br.geometry() };
}

// ---------- marzipan animals
export function sheepGeometry() {
  const b = new Builder();
  const wool = col('#fffaf0'), dark = col('#3b2a22');
  const s = new THREE.SphereGeometry(0.0085, 7, 5);
  const r = rng(3);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    b.add(s, compose(Math.cos(a) * 0.0075 * 1.4, 0.019 + (i % 2) * 0.004, Math.sin(a) * 0.0065, 0, 0, 0, 0.8 + r() * 0.3), wool);
  }
  b.add(s, compose(0, 0.025, 0, 0, 0, 0, 1.05), wool);
  b.add(new THREE.SphereGeometry(0.0062, 7, 5), compose(0.0175, 0.021, 0, 0, 0, 0, 1.2, 0.95, 0.85), dark);
  b.add(new THREE.SphereGeometry(0.0034, 6, 5), compose(0.016, 0.0255, 0.0058, 0, 0, 0, 1, 0.5, 1), dark);
  b.add(new THREE.SphereGeometry(0.0034, 6, 5), compose(0.016, 0.0255, -0.0058, 0, 0, 0, 1, 0.5, 1), dark);
  const leg = new THREE.CylinderGeometry(0.0022, 0.002, 0.014, 4, 1, true);
  for (const [x, z] of [[0.008, 0.005], [0.008, -0.005], [-0.008, 0.005], [-0.008, -0.005]]) b.add(leg, compose(x, 0.006, z), dark);
  return b.geometry();
}
export function cowGeometry() {
  const b = new Builder();
  const body = new THREE.SphereGeometry(0.0125, 12, 8);
  // chocolate patches baked into vertex colours
  const p = body.attributes.position, cs = [];
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n = Math.sin(x * 520 + 1.3) * Math.sin(z * 610 + y * 300) + Math.sin(y * 480 - x * 200);
    const c = n > 0.75 ? col('#5a3424') : col('#fff8ee');
    cs.push(c.r, c.g, c.b);
  }
  body.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
  b.add(body, compose(0, 0.024, 0, 0, 0, 0, 1.75, 1.0, 1.0));
  b.add(new THREE.SphereGeometry(0.0085, 8, 6), compose(0.026, 0.03, 0, 0, 0, 0, 1.0, 0.95, 0.85), col('#fff8ee'));
  b.add(new THREE.SphereGeometry(0.0055, 10, 8), compose(0.033, 0.026, 0, 0, 0, 0, 0.9, 0.8, 1.1), col('#f4a3a8'));
  const horn = new THREE.ConeGeometry(0.0016, 0.007, 5);
  b.add(horn, compose(0.025, 0.04, 0.005, 0.5, 0, 0), col('#fff1cf'));
  b.add(horn, compose(0.025, 0.04, -0.005, -0.5, 0, 0), col('#fff1cf'));
  b.add(new THREE.SphereGeometry(0.0028, 8, 6), compose(0.021, 0.019, 0), col('#f0c04a')); // cowbell
  const leg = new THREE.CylinderGeometry(0.0032, 0.0028, 0.016, 5, 1, true);
  for (const [x, z] of [[0.013, 0.006], [0.013, -0.006], [-0.013, 0.006], [-0.013, -0.006]]) b.add(leg, compose(x, 0.007, z), col('#fff8ee'));
  for (const [x, z] of [[0.013, 0.006], [0.013, -0.006], [-0.013, 0.006], [-0.013, -0.006]]) b.add(new THREE.CylinderGeometry(0.0034, 0.0034, 0.004, 6), compose(x, 0.001, z), col('#4a2c20'));
  b.add(new THREE.CylinderGeometry(0.0012, 0.0012, 0.016, 4), compose(-0.022, 0.02, 0, 0, 0, 0.5), col('#fff8ee'));
  return b.geometry();
}

// ---------- sugar flowers
export function flowerGeometry(kind) {
  const b = new Builder();
  const petals = kind === 0 ? 9 : 5;
  const pc = kind === 0 ? col('#ffffff') : kind === 1 ? col('#ef3b3b') : col('#c7a8f0');
  const cc = kind === 0 ? col('#ffd23f') : kind === 1 ? col('#2b1a1a') : col('#ffe27a');
  const L = kind === 0 ? 0.0085 : 0.0075, Wd = kind === 0 ? 0.0028 : 0.0048, cup = kind === 1 ? 0.004 : 0.0015;
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    const P = (r, s, y) => new V3(ca * r - sa * s, y, sa * r + ca * s);
    const p0 = P(0.0015, 0, 0.006), p1 = P(L * 0.5, Wd, 0.006 + cup * 0.5), p2 = P(L, 0, 0.006 + cup), p3 = P(L * 0.5, -Wd, 0.006 + cup * 0.5);
    const ids = [p0, p1, p2, p3].map((p) => b.vert(p.x, p.y, p.z, 0, 1, 0, pc.r, pc.g, pc.b));
    b.tri(ids[0], ids[2], ids[1]); b.tri(ids[0], ids[3], ids[2]);
  }
  b.add(new THREE.SphereGeometry(kind === 0 ? 0.0032 : 0.0026, 5, 3), compose(0, 0.0065, 0, 0, 0, 0, 1, 0.6, 1), cc);
    return b.geometry();
}

// ---------- cotton candy cloud: many soft puffs, smooth-shaded, pink to white
export function cloudGeometry(seed) {
  const r = rng(seed);
  const b = new Builder();
  const blobs = [];
  for (let i = 0; i < 22; i++) {
    const a = r() * Math.PI * 2, d = Math.pow(r(), 0.7) * 0.55;
    const rad = 0.13 + r() * 0.13 + (0.55 - d) * 0.18;
    blobs.push([Math.cos(a) * d * 1.35, rad * 0.7 + (0.55 - d) * 0.42 + r() * 0.08, Math.sin(a) * d * 0.75, rad]);
  }
  const pink = col('#ffb3d1'), white = col('#fffafc'), lilac = col('#f3c6e4'), peach = col('#ffd9cc');
  for (const [x, y, z, rad] of blobs) {
    const s = new THREE.SphereGeometry(rad, 22, 16);
    const p = s.attributes.position, cs = [];
    for (let i = 0; i < p.count; i++) {
      const v = new V3().fromBufferAttribute(p, i);
      const w = v.clone().add(new V3(x, y, z));
      const n = Math.sin(w.x * 19 + w.y * 23) * Math.sin(w.z * 21 - w.y * 15) * 0.5 + Math.sin(w.x * 47 + w.z * 41 + w.y * 13) * 0.3;
      v.multiplyScalar(1 + n * 0.05);
      if (v.y + y < 0.03) v.y = 0.03 - y + (v.y + y - 0.03) * 0.3;
      p.setXYZ(i, v.x, v.y, v.z);
      const hgt = Math.min(1, Math.max(0, (v.y + y) / 0.75));
      const swirl = 0.5 + 0.5 * Math.sin(w.x * 7 + w.y * 11 + w.z * 5);
      const c = lilac.clone().lerp(pink, Math.min(1, 0.35 + hgt * 1.2)).lerp(white, Math.min(1, Math.max(0, hgt - 0.3) * 1.5 * (0.5 + swirl * 0.6))).lerp(peach, 0.12 * (1 - swirl));
      cs.push(c.r, c.g, c.b);
    }
    s.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
    s.computeVertexNormals();
    b.add(s, compose(x, y, z));
  }
  return b.geometry();
}
// ---------- piped meringue kiss with toasted tips
export function meringueGeometry() {
  const b = new Builder();
  const PTS = 7, RING = PTS * 2, RINGS = 7, R0 = 0.04, Hh = 0.048;
  for (let ri = 0; ri < RINGS; ri++) {
    const t = ri / (RINGS - 1);
    const r = R0 * Math.pow(Math.max(0, 1 - t * t), 0.55) * (ri === 0 ? 0.9 : 1) * (1 - 0.65 * t) + 0.002;
    const y = t * Hh;
    for (let k = 0; k < RING; k++) {
      const a = (k / RING) * Math.PI * 2 + t * 0.9;
      const outer = k % 2 === 0;
      const rr = r * (outer ? 1 : 0.86);
      const toast = Math.max(0, (t - 0.45) / 0.55) * (outer ? 1 : 0.4);
      const c = col('#ffffff').lerp(col('#e9b06a'), toast * 0.7);
      const sh = outer ? 1 : 0.93;
      b.vert(Math.cos(a) * rr + (t * t) * 0.006, y, Math.sin(a) * rr, Math.cos(a), 0.4, Math.sin(a), c.r * sh, c.g * sh, c.b * sh);
    }
  }
  const tip = b.vert(0.0075, Hh + 0.008, 0, 0, 1, 0, 0.8, 0.55, 0.3);
  for (let ri = 0; ri < RINGS - 1; ri++) for (let k = 0; k < RING; k++) {
    const a = ri * RING + k, a2 = ri * RING + ((k + 1) % RING);
    b.tri(a, a + RING, a2 + RING); b.tri(a, a2 + RING, a2);
  }
  const last = (RINGS - 1) * RING;
  for (let k = 0; k < RING; k++) b.tri(last + k, tip, last + ((k + 1) % RING));
  const g = b.geometry(); g.computeVertexNormals();
  return g;
}
export function cloudMaterial() {
  const m = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, sheen: 1, sheenRoughness: 0.35, sheenColor: col('#ffe6f2'), emissive: col('#3a2030') });
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc;\n' + GLSL_NOISE)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{ // spun-sugar fibres
  float h = vnoise3(vLoc*vec3(160.0, 40.0, 160.0)) * 0.6 + vnoise3(vLoc*420.0) * 0.4;
  vec3 dpx = dFdx(-vViewPosition), dpy = dFdy(-vViewPosition);
  float dhx = dFdx(h*0.004), dhy = dFdy(h*0.004);
  vec3 r1 = cross(dpy, normal), r2 = cross(normal, dpx); float det = dot(dpx, r1);
  normal = normalize(abs(det)*normal - sign(det)*(dhx*r1 + dhy*r2));
}`);
  };
  return m;
}
export function stickGeometry(len) {
  const g = new THREE.CylinderGeometry(0.011, 0.011, len, 10, 24);
  const p = g.attributes.position, cs = [];
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)), y = p.getY(i);
    const st = Math.sin(a * 1 + y * 70) > 0.4;
    const c = st ? col('#f48fb1') : col('#fffdf8'); cs.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3));
  g.translate(0, len / 2, 0);
  return g;
}

// ---------- the Segre and its streams as royal icing
export function riverGeometry(T, rivers, inSlice) {
  const out = [new Builder(), new Builder()];
  const MAXA = 306506;
  for (const line of rivers) {
    let P = simplify(line.map(([x, y, a]) => [x, y, a]), 1.6);
    for (let it = 0; it < 4; it++) {
      const Q = [P[0]];
      for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], b = P[i + 1];
        Q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2]], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, b[2]]);
      }
      Q.push(P[P.length - 1]); P = Q;
    }
    // runs of points by piece
    let cur = null, curSide = -1;
    const flush = () => { if (cur && cur.length > 2) ribbon(out[curSide], cur); cur = null; };
    for (const p of P) {
      if (T.m(p[0], p[1]) < 0.55) { flush(); curSide = -1; continue; }
      const side = inSlice(p[0], p[1]) ? 1 : 0;
      if (side !== curSide) { flush(); curSide = side; cur = []; }
      cur.push(p);
    }
    flush();
  }
  function ribbon(b, pts) {
    const prof = [[-1, 0], [-0.7, 0.55], [0, 0.85], [0.7, 0.55], [1, 0]];
    const base = b.count;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)];
      let tx = c[0] - a[0], ty = c[1] - a[1]; const L = Math.hypot(tx, ty) || 1; tx /= L; ty /= L;
      const nx = -ty, ny = tx;
      const w = Math.min(0.036, 0.009 + 0.03 * Math.sqrt(pts[i][2] / MAXA)) / T.S; // in px
      const taper = Math.min(1, i / 6);
      for (const [s, h] of prof) {
        const px = pts[i][0] + nx * s * w * 0.5 * taper, py = pts[i][1] + ny * s * w * 0.5 * taper;
        const y = T.y(px, py) + 0.0035 + h * w * T.S * 0.32 * taper;
        b.vert(T.wx(px), y, T.wz(py), 0, 1, 0);
      }
    }
    const K = prof.length;
    for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < K - 1; k++) {
      const a = base + i * K + k, c = a + K;
      b.tri(a, a + 1, c); b.tri(a + 1, c + 1, c);
    }
  }
  return out.map((b) => { const g = b.geometry(); g.computeVertexNormals(); return g; });
}

function simplify(pts, tol) { // Douglas–Peucker
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let md = 0, mi = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b]; const L = Math.hypot(bx - ax, by - ay) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

// ---------- sprinkles (jimmies) on the stand
export function sprinkleGeometry() { const g = new THREE.CylinderGeometry(0.009, 0.009, 0.048, 6, 1); g.rotateZ(Math.PI / 2); return g; }
export const SPRINKLE_COLS = ['#f7a1c4', '#fbe07c', '#a6e0c4', '#c8b5f5', '#9fd2f5', '#ffffff', '#f9b98a', '#ef6f8a'].map(col);

// ---------- sugar-paste plaque "LA CERDANYA"
export function plaque() {
  const W = 1.9, H = 0.62, R = 0.28;
  const shape = new THREE.Shape();
  shape.moveTo(-W / 2 + R, -H / 2); shape.lineTo(W / 2 - R, -H / 2); shape.quadraticCurveTo(W / 2, -H / 2, W / 2, -H / 2 + R);
  shape.lineTo(W / 2, H / 2 - R); shape.quadraticCurveTo(W / 2, H / 2, W / 2 - R, H / 2); shape.lineTo(-W / 2 + R, H / 2);
  shape.quadraticCurveTo(-W / 2, H / 2, -W / 2, H / 2 - R); shape.lineTo(-W / 2, -H / 2 + R); shape.quadraticCurveTo(-W / 2, -H / 2, -W / 2 + R, -H / 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 4, curveSegments: 16 });
  const c = document.createElement('canvas'); c.width = 1024; c.height = Math.round(1024 * (H / W));
  const g = c.getContext('2d'); const cw = c.width, chh = c.height;
  g.fillStyle = '#fff6ec'; g.fillRect(0, 0, cw, chh);
  // piped pink bead border
  const inset = 30;
  const bead = (x, y) => {
    const gr = g.createRadialGradient(x - 3, y - 4, 1, x, y, 11);
    gr.addColorStop(0, '#ffe3ee'); gr.addColorStop(0.5, '#f6a6c1'); gr.addColorStop(1, '#d97798');
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, 10, 0, 7); g.fill();
  };
  const rr = (R / W) * cw - inset;
  const per = [];
  const x0 = inset, y0 = inset, x1 = cw - inset, y1 = chh - inset;
  for (let t = 0; t < 1; t += 0.0001) per.push(t);
  const pathPt = (s) => { // walk rounded rect perimeter by fraction
    const L1 = x1 - x0 - 2 * rr, L2 = y1 - y0 - 2 * rr, arc = (Math.PI / 2) * rr, tot = 2 * L1 + 2 * L2 + 4 * arc;
    let d = s * tot;
    const segs = [
      [L1, (u) => [x0 + rr + u, y0]], [arc, (u) => { const a = -Math.PI / 2 + u / rr; return [x1 - rr + Math.cos(a) * rr, y0 + rr + Math.sin(a) * rr]; }],
      [L2, (u) => [x1, y0 + rr + u]], [arc, (u) => { const a = u / rr; return [x1 - rr + Math.cos(a) * rr, y1 - rr + Math.sin(a) * rr]; }],
      [L1, (u) => [x1 - rr - u, y1]], [arc, (u) => { const a = Math.PI / 2 + u / rr; return [x0 + rr + Math.cos(a) * rr, y1 - rr + Math.sin(a) * rr]; }],
      [L2, (u) => [x0, y1 - rr - u]], [arc, (u) => { const a = Math.PI + u / rr; return [x0 + rr + Math.cos(a) * rr, y0 + rr + Math.sin(a) * rr]; }],
    ];
    for (const [len, f] of segs) { if (d <= len) return f(d); d -= len; }
    return [x0 + rr, y0];
  };
  const nb = 96;
  for (let i = 0; i < nb; i++) { const [x, y] = pathPt(i / nb); bead(x, y); }
  // piped chocolate lettering
  const text = 'La Cerdanya';
  g.font = 'italic 700 150px "Snell Roundhand", "Brush Script MT", "Segoe Script", "Apple Chancery", cursive';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.lineJoin = 'round'; g.lineCap = 'round';
  const tx = cw / 2, ty = chh / 2 + 8;
  g.strokeStyle = 'rgba(80,40,20,0.35)'; g.lineWidth = 16; g.strokeText(text, tx + 3, ty + 5);
  g.strokeStyle = '#5a2e1a'; g.lineWidth = 12; g.strokeText(text, tx, ty);
  g.fillStyle = '#6e3a22'; g.fillText(text, tx, ty);
  g.strokeStyle = 'rgba(255,220,190,0.55)'; g.lineWidth = 3; g.strokeText(text, tx - 2, ty - 3);
  // little sugar flowers
  for (const [x, y] of [[70, chh / 2], [cw - 70, chh / 2]]) {
    for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(x + Math.cos(a) * 14, y + Math.sin(a) * 14, 12, 8, a, 0, 7); g.fill(); }
    g.fillStyle = '#ffd23f'; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill();
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  tex.repeat.set(1 / W, 1 / H); tex.offset.set(0.5, 0.5);
  const face = new THREE.MeshPhysicalMaterial({ map: tex, roughness: 0.7, sheen: 0.5, sheenColor: col('#fff0e0') });
  const side = new THREE.MeshPhysicalMaterial({ color: '#fff3e6', roughness: 0.7, sheen: 0.5 });
  const mesh = new THREE.Mesh(geo, [face, side]);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}

// ---------- knife and cake server
export function knife(L = 4.6) {
  const grp = new THREE.Group();
  const s = new THREE.Shape();
  const H = 0.46;
  s.moveTo(0, 0); s.lineTo(L * 0.82, 0); s.quadraticCurveTo(L, 0.02, L, H * 0.55); s.lineTo(L * 0.9, H); s.lineTo(0, H); s.lineTo(0, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 1 });
  g.translate(0, 0, -0.007);
  const blade = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: '#f4f5f8', metalness: 0.85, roughness: 0.22, envMapIntensity: 2.2 }));
  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 1.3, 6, 14), new THREE.MeshPhysicalMaterial({ color: '#fbf1df', roughness: 0.35, clearcoat: 0.8 }));
  handle.rotation.z = Math.PI / 2; handle.position.set(-0.72, H * 0.62, 0); handle.scale.set(1, 1, 0.75);
  const rivet = new THREE.MeshStandardMaterial({ color: '#d8b25c', metalness: 1, roughness: 0.25 });
  for (const x of [-0.35, -0.75, -1.15]) { const rv = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.18, 10), rivet); rv.rotation.x = Math.PI / 2; rv.position.set(x, H * 0.62, 0); grp.add(rv); }
  grp.add(blade, handle);
  grp.traverse((o) => { o.castShadow = true; });
  grp.userData.length = L;
  return grp;
}
export function server() {
  const grp = new THREE.Group();
  const s = new THREE.Shape();
  s.moveTo(-0.35, 0); s.lineTo(0.35, 0); s.lineTo(0.7, 1.7); s.quadraticCurveTo(0, 1.95, -0.7, 1.7); s.lineTo(-0.35, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.02, bevelEnabled: false });
  g.rotateX(Math.PI / 2);
  const m = new THREE.MeshStandardMaterial({ color: '#f1f1f5', metalness: 1, roughness: 0.2, side: THREE.DoubleSide });
  const blade = new THREE.Mesh(g, m);
  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 1.2, 6, 12), new THREE.MeshPhysicalMaterial({ color: '#fbf1df', roughness: 0.35, clearcoat: 0.8 }));
  handle.rotation.x = Math.PI / 2; handle.position.set(0, 0.08, -0.75);
  grp.add(blade, handle);
  grp.traverse((o) => { o.castShadow = true; });
  return grp;
}
