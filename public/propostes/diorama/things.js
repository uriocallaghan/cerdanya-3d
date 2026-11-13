// The little things that live on the island — pines, firs, poplars, stone houses, churches,
// sheep, cows, haystacks, boulders — each modelled from a handful of triangles and
// drawn thousands of times with InstancedMesh.
import * as THREE from './vendor/three.module.min.js';
import { paint, hex } from './paint.js';

// ───────────── a tiny modelling kit: triangles with normals and colours ─────────────
export class Kit {
  constructor() { this.p = []; this.n = []; this.c = []; }
  tri(a, b, c, na, nb, nc, ca, cb = ca, cc = ca) { this.p.push(...a, ...b, ...c); this.n.push(...na, ...nb, ...nc); this.c.push(...ca, ...cb, ...cc); }
  flat(a, b, c, col) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]; const l = Math.hypot(...n) || 1; n = n.map((v) => v / l);
    this.tri(a, b, c, n, n, n, col);
  }
  quad(a, b, c, d, col) { this.flat(a, b, c, col); this.flat(a, c, d, col); }
  cone({ r, h, y = 0, seg = 6, base, tip, x = 0, z = 0, turn = 0 }) {
    for (let i = 0; i < seg; i++) {
      const a0 = turn + (i / seg) * Math.PI * 2, a1 = turn + ((i + 1) / seg) * Math.PI * 2, am = (a0 + a1) / 2, k = r / h;
      const nn = (a) => { const l = Math.hypot(1, k); return [Math.cos(a) / l, k / l, Math.sin(a) / l]; };
      this.tri([x + Math.cos(a1) * r, y, z + Math.sin(a1) * r], [x + Math.cos(a0) * r, y, z + Math.sin(a0) * r], [x, y + h, z], nn(a1), nn(a0), nn(am), base, base, tip);
    }
  }
  tube({ r, r2 = r, h, y = 0, seg = 6, col, col2 = col, x = 0, z = 0, cap = false }) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
      const p = (a, rr, yy) => [x + Math.cos(a) * rr, yy, z + Math.sin(a) * rr], n0 = [Math.cos(a0), 0.2, Math.sin(a0)], n1 = [Math.cos(a1), 0.2, Math.sin(a1)];
      this.tri(p(a1, r, y), p(a0, r, y), p(a0, r2, y + h), n1, n0, n0, col, col, col2);
      this.tri(p(a1, r, y), p(a0, r2, y + h), p(a1, r2, y + h), n1, n0, n1, col, col2, col2);
      if (cap) this.tri(p(a1, r2, y + h), p(a0, r2, y + h), [x, y + h, z], [0, 1, 0], [0, 1, 0], [0, 1, 0], col2);
    }
  }
  box({ x = 0, y = 0, z = 0, w, h, d, col, top = col, bottom = false }) { // x,z centre; y bottom
    const x0 = x - w / 2, x1 = x + w / 2, y1 = y + h, z0 = z - d / 2, z1 = z + d / 2;
    this.quad([x0, y, z1], [x1, y, z1], [x1, y1, z1], [x0, y1, z1], col);
    this.quad([x1, y, z0], [x0, y, z0], [x0, y1, z0], [x1, y1, z0], col);
    this.quad([x1, y, z1], [x1, y, z0], [x1, y1, z0], [x1, y1, z1], col);
    this.quad([x0, y, z0], [x0, y, z1], [x0, y1, z1], [x0, y1, z0], col);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top);
    if (bottom) this.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], col);
  }
  // gable roof along x: ridge at y + h; the two gable triangles take the wall colour
  roof({ x = 0, y, z = 0, w, d, h, col, wall, over = 0.06 }) {
    const x0 = x - w / 2 - over, x1 = x + w / 2 + over, z0 = z - d / 2 - over, z1 = z + d / 2 + over, yr = y + h, ye = y - over * (h / (d / 2));
    this.quad([x0, ye, z1], [x1, ye, z1], [x1, yr, z], [x0, yr, z], col);
    this.quad([x1, ye, z0], [x0, ye, z0], [x0, yr, z], [x1, yr, z], col);
    this.flat([x - w / 2, y, z - d / 2], [x - w / 2, y, z + d / 2], [x - w / 2, yr - 0.02, z], wall);
    this.flat([x + w / 2, y, z + d / 2], [x + w / 2, y, z - d / 2], [x + w / 2, yr - 0.02, z], wall);
  }
  pyramid({ x = 0, y, z = 0, w, h, col }) {
    const s = w / 2, t = [x, y + h, z], c = [[x - s, y, z + s], [x + s, y, z + s], [x + s, y, z - s], [x - s, y, z - s]];
    for (let i = 0; i < 4; i++) this.flat(c[i], c[(i + 1) % 4], t, col);
  }
  blob({ x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, detail = 1, colour }) { // colour(normalY) → rgb
    const g = new THREE.IcosahedronGeometry(1, detail), a = g.getAttribute('position');
    for (let i = 0; i < a.count; i += 3) {
      const v = [0, 1, 2].map((k) => [a.getX(i + k), a.getY(i + k), a.getZ(i + k)]);
      const P = v.map((q) => [x + q[0] * sx, y + q[1] * sy, z + q[2] * sz]);
      const Nn = v.map((q) => { const n = [q[0] / sx, q[1] / sy, q[2] / sz], l = Math.hypot(...n); return n.map((e) => e / l); });
      const mid = [(v[0][0] + v[1][0] + v[2][0]) / 3, (v[0][1] + v[1][1] + v[2][1]) / 3, (v[0][2] + v[1][2] + v[2][2]) / 3];
      this.tri(P[0], P[1], P[2], Nn[0], Nn[1], Nn[2], colour(v[0][1], mid), colour(v[1][1], mid), colour(v[2][1], mid));
    }
    g.dispose();
  }
  build() { // weld identical corners (smooth surfaces share them) so the vertex shader runs less often
    const seen = new Map(), P = [], N = [], C = [], index = [];
    for (let i = 0; i < this.p.length; i += 3) {
      const key = `${Math.round(this.p[i] * 2e3)},${Math.round(this.p[i + 1] * 2e3)},${Math.round(this.p[i + 2] * 2e3)},${Math.round(this.n[i] * 50)},${Math.round(this.n[i + 1] * 50)},${Math.round(this.n[i + 2] * 50)},${Math.round(this.c[i] * 99)},${Math.round(this.c[i + 1] * 99)},${Math.round(this.c[i + 2] * 99)}`;
      let j = seen.get(key);
      if (j === undefined) { j = P.length / 3; seen.set(key, j); P.push(this.p[i], this.p[i + 1], this.p[i + 2]); N.push(this.n[i], this.n[i + 1], this.n[i + 2]); C.push(this.c[i], this.c[i + 1], this.c[i + 2]); }
      index.push(j);
    }
    const g = new THREE.BufferGeometry(), n = P.length / 3;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(N), 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(C), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    g.setAttribute('aShade', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
    g.setIndex(index);
    return g;
  }
}
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const W = [1, 1, 1];

// ───────────── the models (about one unit tall; scaled when placed) ─────────────
// trees of the Cerdanya: mountain pine and fir up high, Scots pine on the middle slopes,
// ash, oak and birch low down, poplars in rows along the rivers
export function fir() { // pi negre / avet: slender, dark
  const k = new Kit(), dark = hex('#1b4f43'), mid = hex('#2a6a50'), light = hex('#4a9160'), trunk = hex('#6e4a33');
  k.tube({ r: 0.06, r2: 0.045, h: 0.22, seg: 3, col: trunk });
  k.cone({ r: 0.3, h: 0.5, y: 0.14, seg: 6, base: dark, tip: mid });
  k.cone({ r: 0.23, h: 0.46, y: 0.42, seg: 6, base: dark, tip: mixc(mid, light, 0.5), turn: 0.5 });
  k.cone({ r: 0.15, h: 0.44, y: 0.7, seg: 6, base: mid, tip: light, turn: 1 });
  return k.build();
}
function pine() { // pi roig: a tall orange trunk under a loose, flat-topped crown
  const k = new Kit(), trunk = hex('#b0673e'), trunk2 = hex('#d08a52');
  const crown = (ny) => mixc(hex('#24573f'), hex('#4f8f58'), ny * 0.5 + 0.5);
  k.tube({ r: 0.05, r2: 0.035, h: 0.78, seg: 4, col: trunk, col2: trunk2 });
  k.blob({ y: 0.8, sx: 0.3, sy: 0.18, sz: 0.28, detail: 0, colour: crown });
  k.blob({ x: 0.1, y: 0.96, z: -0.05, sx: 0.21, sy: 0.13, sz: 0.19, detail: 0, colour: crown });
  return k.build();
}
function leaf() { // white-ish so the instance colour decides the green
  const k = new Kit(), trunk = hex('#7a5a40');
  k.tube({ r: 0.06, r2: 0.045, h: 0.4, seg: 4, col: trunk });
  k.blob({ y: 0.62, sx: 0.4, sy: 0.38, sz: 0.4, detail: 1, colour: (ny) => mixc([0.8, 0.86, 0.84], [1.06, 1.06, 1.0], ny * 0.5 + 0.5) });
  return k.build();
}
function poplar() { // pollancre: a tall narrow flame
  const k = new Kit(), trunk = hex('#8c8270');
  k.tube({ r: 0.04, r2: 0.03, h: 0.25, seg: 4, col: trunk });
  k.blob({ y: 0.62, sx: 0.15, sy: 0.5, sz: 0.15, detail: 1, colour: (ny) => mixc([0.8, 0.86, 0.84], [1.06, 1.06, 1.0], ny * 0.5 + 0.5) });
  return k.build();
}
// stone and slate: the walls are granite and schist (grey-ochre), the roofs dark slate (pissarra),
// wooden balconies (balconades) under the eaves
const STONE = hex('#c9bca4'), STONE2 = hex('#b3a68f'), SLATE = hex('#575a63'), SLATE2 = hex('#6a6d76'), WOOD = hex('#6b4a32'), HOLE = hex('#3a3236');
function house() {
  const k = new Kit();
  k.box({ y: -0.5, w: 1.3, h: 1.3, d: 0.9, col: STONE, top: STONE2 });                // walls, with a foot that sinks into the slope
  k.roof({ y: 0.8, w: 1.3, d: 0.9, h: 0.42, col: SLATE, wall: STONE, over: 0.08 });
  k.box({ x: 0.36, y: 0.95, z: -0.18, w: 0.16, h: 0.4, d: 0.16, col: STONE2, top: HOLE }); // chimney
  k.box({ y: 0.5, z: 0.5, w: 1.0, h: 0.06, d: 0.16, col: WOOD });                     // balcony floor
  k.box({ y: 0.56, z: 0.575, w: 1.0, h: 0.16, d: 0.02, col: WOOD });                  // balcony rail
  k.box({ x: -0.2, y: 0, z: 0.455, w: 0.2, h: 0.36, d: 0.02, col: WOOD });            // door
  for (const x of [0.25, -0.2, 0.3]) k.box({ x, y: x === 0.25 ? 0.08 : 0.6, z: 0.455, w: 0.13, h: 0.17, d: 0.02, col: HOLE }); // small windows
  return k.build();
}
function barn() { // borda: a stone ground floor, a wooden hay loft open under a big slate roof
  const k = new Kit(), wood = hex('#8a6440');
  k.box({ y: -0.5, w: 1.4, h: 1.0, d: 0.95, col: STONE2, top: STONE2 });
  k.box({ y: 0.5, w: 1.3, h: 0.32, d: 0.88, col: wood, top: wood });
  k.roof({ y: 0.82, w: 1.4, d: 0.95, h: 0.5, col: SLATE2, wall: wood, over: 0.1 });
  k.box({ x: 0.71, y: 0.52, w: 0.02, h: 0.26, d: 0.5, col: HOLE });                    // the open loft
  k.box({ x: -0.15, y: 0, z: 0.48, w: 0.4, h: 0.42, d: 0.02, col: WOOD });             // stable door
  return k.build();
}
function church() { // romanesque: nave, apse and a square bell tower with a slate spire
  const k = new Kit(), dark = HOLE;
  k.box({ y: -0.5, w: 1.7, h: 1.4, d: 0.95, col: STONE });
  k.roof({ y: 0.9, w: 1.7, d: 0.95, h: 0.5, col: SLATE, wall: STONE, over: 0.07 });
  k.tube({ x: 0.85, y: -0.5, r: 0.42, h: 1.25, seg: 8, col: STONE, cap: false });    // apse
  k.cone({ x: 0.85, y: 0.75, r: 0.46, h: 0.38, seg: 8, base: SLATE, tip: SLATE2 });
  k.box({ x: -0.95, y: -0.5, w: 0.62, h: 2.8, d: 0.62, col: STONE2 });               // bell tower
  for (const z of [0.315, -0.315]) k.box({ x: -0.95, y: 1.75, z, w: 0.22, h: 0.32, d: 0.02, col: dark });
  for (const x of [-0.635, -1.265]) k.box({ x, y: 1.75, w: 0.02, h: 0.32, d: 0.22, col: dark });
  k.pyramid({ x: -0.95, y: 2.3, w: 0.74, h: 0.7, col: SLATE });
  k.box({ x: 0.2, y: 0, z: 0.48, w: 0.24, h: 0.46, d: 0.02, col: dark });
  return k.build();
}
function chapel() { // a village church with a bell gable (espadanya) on the west front
  const k = new Kit(), dark = HOLE;
  k.box({ y: -0.5, w: 1.6, h: 1.35, d: 0.9, col: STONE });
  k.roof({ y: 0.85, w: 1.6, d: 0.9, h: 0.45, col: SLATE, wall: STONE, over: 0.07 });
  k.tube({ x: 0.8, y: -0.5, r: 0.4, h: 1.2, seg: 8, col: STONE });                   // apse
  k.cone({ x: 0.8, y: 0.7, r: 0.44, h: 0.34, seg: 8, base: SLATE, tip: SLATE2 });
  k.box({ x: -0.78, y: 0.6, w: 0.14, h: 1.25, d: 0.8, col: STONE2 });                // the gable wall rising above the roof
  k.pyramid({ x: -0.78, y: 1.85, w: 0.8, h: 0.3, col: STONE2 });
  for (const z of [-0.18, 0.18]) k.box({ x: -0.78, y: 1.35, z, w: 0.16, h: 0.3, d: 0.18, col: dark }); // two bell openings
  k.box({ x: -0.86, y: 0, w: 0.02, h: 0.46, d: 0.26, col: dark });
  return k.build();
}
function sheep() {
  const k = new Kit(), dark = hex('#3b3440');
  k.blob({ y: 0.5, sx: 0.62, sy: 0.44, sz: 0.44, detail: 1, colour: (ny) => mixc([0.86, 0.86, 0.9], W, ny * 0.5 + 0.5) });
  k.box({ x: 0.62, y: 0.46, w: 0.26, h: 0.24, d: 0.24, col: dark });             // head
  for (const x of [-0.3, 0.3]) k.box({ x, y: -0.1, w: 0.1, h: 0.35, d: 0.42, col: dark }); // legs, a pair at a time
  return k.build();
}
function cow() { // white-ish body so the instance colour decides brown / cream / dark
  const k = new Kit(), body = [1, 1, 1], horn = hex('#fff3d6');
  k.box({ y: 0.32, w: 1.1, h: 0.5, d: 0.5, col: body, top: [1.05, 1.05, 1.05] });
  k.box({ x: 0.68, y: 0.5, w: 0.34, h: 0.36, d: 0.34, col: [0.92, 0.9, 0.9] });  // head
  k.box({ x: 0.86, y: 0.5, w: 0.1, h: 0.16, d: 0.26, col: [1.25, 1.1, 1.1] });   // muzzle
  k.box({ x: 0.66, y: 0.86, z: 0.2, w: 0.07, h: 0.12, d: 0.07, col: horn }); k.box({ x: 0.66, y: 0.86, z: -0.2, w: 0.07, h: 0.12, d: 0.07, col: horn });
  for (const [x, z] of [[-0.42, 0.17], [-0.42, -0.17], [0.42, 0.17], [0.42, -0.17]]) k.box({ x, z, y: -0.15, w: 0.13, h: 0.5, d: 0.13, col: [0.8, 0.78, 0.78] });
  return k.build();
}
function hay() {
  const k = new Kit(), a = hex('#e8c35a'), b = hex('#f6dd86'), c = hex('#c79a3e');
  k.tube({ r: 0.5, r2: 0.44, h: 0.5, seg: 7, col: c, col2: a });
  k.cone({ r: 0.5, h: 0.62, y: 0.46, seg: 7, base: a, tip: b });
  return k.build();
}
function rock() { // a faceted lump: an icosahedron knocked out of shape
  const k = new Kit(), g = new THREE.IcosahedronGeometry(1, 0), a = g.getAttribute('position'), bump = new Map();
  const at = (i) => {
    const key = `${a.getX(i).toFixed(2)},${a.getY(i).toFixed(2)},${a.getZ(i).toFixed(2)}`;
    if (!bump.has(key)) bump.set(key, 0.7 + ((bump.size * 0.618) % 1) * 0.6);
    const b = bump.get(key); return [a.getX(i) * 0.62 * b, 0.22 + a.getY(i) * 0.42 * b, a.getZ(i) * 0.5 * b];
  };
  for (let i = 0; i < a.count; i += 3) { const p = [at(i), at(i + 1), at(i + 2)], top = (p[0][1] + p[1][1] + p[2][1]) / 3; k.flat(p[0], p[1], p[2], mixc([0.82, 0.8, 0.9], [1.04, 1.03, 1.02], Math.min(1, Math.max(0, top * 1.6)))); }
  g.dispose();
  return k.build();
}

// colour variants (multiplied with the model's own colours)
const TINT = {
  fir: ['#ffffff', '#eaf6ee', '#f2fae6', '#dff0f0'].map(hex),
  pine: ['#ffffff', '#f4f8ea', '#e8f2ee', '#fbf6e8'].map(hex),
  leaf: ['#6aae4c', '#7fbd55', '#5a9e4a', '#94c25c'].map(hex),          // ash, oak, birch: greens only
  poplar: ['#8cc65a', '#9fd060', '#7ab852', '#d6c752'].map(hex),          // the odd one already turning
  house: ['#ffffff', '#f3eee6', '#fff6e8', '#e9e6e2', '#f6efe0', '#fffaf2', '#ece4d8', '#ffffff'].map(hex),
  barn: ['#ffffff', '#f2ebe0', '#e8e2da'].map(hex),
  church: ['#ffffff'].map(hex), chapel: ['#ffffff', '#f6efe4'].map(hex),
  sheep: ['#fffdf4', '#5a4a44'].map(hex),
  cow: ['#a8623c', '#f4e8cf', '#6b4433'].map(hex),
  hay: ['#ffffff'].map(hex),
  rock: ['#bdb6d4', '#eef0fb'].map(hex),
};
// world size of one model unit, in km (the bake uses the same table): small, so the valley reads wide
const SIZE = { fir: 0.2, pine: 0.2, leaf: 0.15, poplar: 0.2, house: 0.085, barn: 0.085, church: 0.1, chapel: 0.1, sheep: 0.04, cow: 0.05, hay: 0.06, rock: 0.07 };
const MODEL = { fir, pine, leaf, poplar, house, barn, church, chapel, sheep, cow, hay, rock };
const TREES = new Set(['fir', 'pine', 'leaf', 'poplar']);
// animals graze in a loop: walk for a part of each period, then stand with the head down
const GRAZE = { sheep: { period: 11, walk: 0.28, speed: 0.55 }, cow: { period: 17, walk: 0.24, speed: 0.4 } }; // speed in body sizes per second
const CHUNKS = { fir: 4, pine: 4, leaf: 3 }; // these are split into n × n tiles so the camera can skip most of them when close

export async function buildThings(meta, land) {
  const buf = await (await fetch(new URL('./data/things.bin', import.meta.url))).arrayBuffer();
  const dv = new DataView(buf), group = new THREE.Group();
  const [sx, sz] = meta.sizeKm; let o = 0, triangles = 0; const herds = [];
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), P = new THREE.Vector3(), S = new THREE.Vector3();
  for (const [kind, count] of Object.entries(meta.things)) {
    const geo = MODEL[kind](), n = CHUNKS[kind] || 1, tiles = Array.from({ length: n * n }, () => []);
    for (let i = 0; i < count; i++, o += 8) {
      const x = dv.getInt16(o, true) / 1000, z = dv.getInt16(o + 2, true) / 1000;
      const tx = Math.min(n - 1, Math.max(0, Math.floor((x / sx + 0.5) * n))), tz = Math.min(n - 1, Math.max(0, Math.floor((z / sz + 0.5) * n)));
      tiles[tz * n + tx].push(x, z, (dv.getUint8(o + 4) / 255) * Math.PI * 2, dv.getUint8(o + 5) / 100, dv.getUint8(o + 6));
    }
    const mat = paint({ vertexColors: true, sway: TREES.has(kind), grain: 0.02, graze: GRAZE[kind] });
    for (const t of tiles) {
      const c = t.length / 5; if (!c) continue;
      const mesh = new THREE.InstancedMesh(geo, mat, c), tint = new Float32Array(c * 3), shade = new Float32Array(c);
      const herd = GRAZE[kind] && { ...GRAZE[kind], mesh, ox: new Float32Array(c), oz: new Float32Array(c), x: new Float32Array(c), z: new Float32Array(c), rot: new Float32Array(c), aim: new Float32Array(c), s: new Float32Array(c), phase: new Float32Array(c), cycle: new Float64Array(c).fill(-1) };
      // instances go in a shuffled order, so drawing only the first part of the list thins the forest evenly
      const order = Array.from({ length: c }, (_, i) => i); let seed = c * 7919 + 13;
      for (let i = c - 1; i > 0; i--) { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; const j = seed % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
      for (let k = 0; k < c; k++) {
        const i = order[k];
        const x = t[i * 5], z = t[i * 5 + 1], s = t[i * 5 + 3] * SIZE[kind], v = TINT[kind][t[i * 5 + 4] % TINT[kind].length];
        P.set(x, land.heightAt(x, z), z); q.setFromAxisAngle(up, t[i * 5 + 2]); S.set(s, s, s);
        mesh.setMatrixAt(k, m4.compose(P, q, S));
        tint.set(v, k * 3); shade[k] = land.shadeAt(x, z);
        if (herd) { herd.ox[k] = herd.x[k] = x; herd.oz[k] = herd.z[k] = z; herd.rot[k] = herd.aim[k] = t[i * 5 + 2]; herd.s[k] = s; herd.phase[k] = ((i * 0.618034) % 1 + (x * 3.7 + z * 1.3)) % 1; }
      }
      mesh.instanceColor = new THREE.InstancedBufferAttribute(tint, 3);
      const g = geo.clone(); // per-instance sun shade lives on the geometry, so each tile gets its own copy
      g.setAttribute('aShade', new THREE.InstancedBufferAttribute(shade, 1)); mesh.geometry = g;
      if (herd) { g.setAttribute('aPhase', new THREE.InstancedBufferAttribute(herd.phase, 1)); herds.push(herd); }
      mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); mesh.matrixAutoUpdate = false;
      mesh.userData = { full: c, thinnable: TREES.has(kind) };
      group.add(mesh); triangles += (geo.index.count / 3) * c;
    }
  }
  group.userData.triangles = triangles;
  /** walk the animals: the shader lowers their heads on the same timetable (uTime, period, phase) */
  let before = null;
  group.userData.graze = (time) => {
    const sec = before === null ? 0 : Math.min(0.25, Math.max(0, time - before)); before = time;
    for (const h of herds) {
      for (let k = 0; k < h.x.length; k++) {
        const u = time / h.period + h.phase[k], cyc = Math.floor(u), f = u - cyc;
        if (cyc !== h.cycle[k]) { // a new walk: wander a little, drift back if it strayed from the flock
          h.cycle[k] = cyc;
          const r = Math.sin(cyc * 12.9898 + k * 78.233) * 43758.5453, rnd = r - Math.floor(r);
          const dx = h.ox[k] - h.x[k], dz = h.oz[k] - h.z[k], far = Math.hypot(dx, dz) / (h.s[k] * 5);
          // rotation θ faces the model's +x along (cos θ, −sin θ) in world x/z
          h.aim[k] = far > 1 ? Math.atan2(-dz, dx) + (rnd - 0.5) * 0.8 : h.aim[k] + (rnd - 0.5) * 1.8;
        }
        let d = h.aim[k] - h.rot[k]; d = Math.atan2(Math.sin(d), Math.cos(d)); h.rot[k] += d * Math.min(1, sec * 2.5);
        let bob = 0;
        if (f < h.walk) {
          const step = h.speed * h.s[k] * sec * Math.sin((Math.PI * f) / h.walk); // ease in and out of the walk
          h.x[k] += Math.cos(h.rot[k]) * step; h.z[k] -= Math.sin(h.rot[k]) * step;
          bob = Math.abs(Math.sin(time * 9 + k)) * 0.04 * h.s[k];
        }
        P.set(h.x[k], land.heightAt(h.x[k], h.z[k]) + bob, h.z[k]); q.setFromAxisAngle(up, h.rot[k]); S.set(h.s[k], h.s[k], h.s[k]);
        h.mesh.setMatrixAt(k, m4.compose(P, q, S));
      }
      h.mesh.instanceMatrix.needsUpdate = true;
    }
  };
  /** draw only a fraction of the trees (for devices that struggle) */
  group.userData.thin = (k) => { for (const m of group.children) if (m.userData.thinnable) m.count = Math.max(1, Math.round(m.userData.full * k)); };
  return group;
}
