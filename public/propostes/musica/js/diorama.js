// The round painted diorama of the Cerdanya on the turning platform, with its automata.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { soilTexture } from './textures.js';

export const VS = 1.55e-4; // vertical scale (≈3.5× exaggeration)
const H0 = 950;

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function colorGeo(geo, col) {
  const n = geo.attributes.position.count, c = new Float32Array(n * 3), C = new THREE.Color(col);
  for (let i = 0; i < n; i++) { c[i * 3] = C.r; c[i * 3 + 1] = C.g; c[i * 3 + 2] = C.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}
// vertex colour by height within the geometry (dark base → light tip)
function gradientGeo(geo, c0, c1, y0, y1) {
  const p = geo.attributes.position, n = p.count, c = new Float32Array(n * 3), A = new THREE.Color(c0), B = new THREE.Color(c1), T = new THREE.Color();
  for (let i = 0; i < n; i++) { T.copy(A).lerp(B, ss(y0, y1, p.getY(i))); c[i * 3] = T.r; c[i * 3 + 1] = T.g; c[i * 3 + 2] = T.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}
const strip = (g) => { const o = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(o.attributes)) if (!['position', 'normal', 'color'].includes(k)) o.deleteAttribute(k); return o; };

export function buildDiorama({ data, paint, baseY, maxAniso = 4 }) {
  const { heightAt, scene } = data;
  const group = new THREE.Group();
  const BASE = baseY + 0.11, RIMY = BASE + 0.075;
  // terrain height in world units at disk coords, including the rounded rim
  const yAt = (u, v) => {
    const r = Math.hypot(u, v);
    let y = BASE + (heightAt(u, v) - H0) * VS;
    const t = ss(0.9, 0.995, r);
    return y * (1 - t) + RIMY * t;
  };
  const posOf = (u, v, lift = 0) => new THREE.Vector3(u, yAt(u, v) + lift, v);

  // ---- terrain: concentric rings zipped together (even triangle size, clean round edge)
  {
    const NR = 104, rings = [], pos = [], uv = [];
    for (let i = 0; i <= NR; i++) {
      const r = i / NR, n = i === 0 ? 1 : Math.max(6, Math.round(2 * Math.PI * i * 1.05));
      rings.push({ start: pos.length / 3, n });
      for (let j = 0; j < n; j++) {
        const a = (j / n) * Math.PI * 2; const u = r * Math.cos(a), v = r * Math.sin(a);
        pos.push(u, yAt(u, v), v); uv.push((u + 1) / 2, 1 - (v + 1) / 2);
      }
    }
    const idx = [];
    for (let i = 1; i <= NR; i++) {
      const A = rings[i - 1], B = rings[i];
      if (A.n === 1) { for (let j = 0; j < B.n; j++) idx.push(A.start, B.start + ((j + 1) % B.n), B.start + j); continue; }
      let ja = 0, jb = 0;
      while (ja < A.n || jb < B.n) {
        const a0 = A.start + (ja % A.n), b0 = B.start + (jb % B.n);
        const advanceA = jb >= B.n || (ja < A.n && (ja + 1) / A.n <= (jb + 1) / B.n);
        if (advanceA) { idx.push(a0, A.start + ((ja + 1) % A.n), b0); ja++; }
        else { idx.push(a0, B.start + ((jb + 1) % B.n), b0); jb++; }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    paint.colorSpace = THREE.SRGBColorSpace; paint.anisotropy = maxAniso;
    const mat = new THREE.MeshStandardMaterial({ map: paint, roughness: 0.95, metalness: 0, color: 0xeeeeee });
    // painterly light: wrap the diffuse a little and push shadowed sides towards cool violet
    mat.onBeforeCompile = (sh) => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', `
        float lum = dot(outgoingLight, vec3(0.299, 0.587, 0.114));
        outgoingLight = mix(vec3(lum), outgoingLight, 1.22); // gouache-rich colour
        vec3 cool = outgoingLight * vec3(0.8, 0.88, 1.22) + vec3(0.01, 0.01, 0.035);
        outgoingLight = mix(cool, outgoingLight, smoothstep(0.06, 0.5, lum));
        #include <opaque_fragment>`);
    };
    const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.name = 'terrain';
    group.add(mesh);
    group.userData.terrain = mesh;
  }
  // ---- the cake side, turf lip and a brass band
  {
    const side = new THREE.CylinderGeometry(1.0, 1.0, RIMY - baseY, 160, 1, true);
    side.translate(0, (RIMY + baseY) / 2, 0);
    const mat = new THREE.MeshStandardMaterial({ map: soilTexture(), roughness: 1 });
    const m = new THREE.Mesh(side, mat); m.receiveShadow = true; m.userData.keepInMirror = true; group.add(m);
    const lip = new THREE.TorusGeometry(1.0, 0.012, 6, 160); lip.rotateX(Math.PI / 2); lip.translate(0, RIMY - 0.004, 0);
    const lm = new THREE.Mesh(lip, new THREE.MeshStandardMaterial({ color: 0x7fb85a, roughness: 1 })); lm.userData.keepInMirror = true; group.add(lm);
  }

  // ---- instanced firs (clumps of the forest)
  const dummy = new THREE.Object3D();
  {
    const trunk = colorGeo(new THREE.CylinderGeometry(0.0016, 0.002, 0.008, 4, 1, true).translate(0, 0.004, 0), '#5b3d2a');
    const c1 = gradientGeo(new THREE.ConeGeometry(0.0105, 0.022, 7, 1, true).translate(0, 0.016, 0), '#1c4a3c', '#2f6b4f', 0.005, 0.027);
    const c2 = gradientGeo(new THREE.ConeGeometry(0.0082, 0.018, 7, 1, true).translate(0, 0.026, 0), '#245a45', '#3f8058', 0.017, 0.035);
    const c3 = gradientGeo(new THREE.ConeGeometry(0.0055, 0.014, 6, 1, true).translate(0, 0.035, 0), '#2e6a4e', '#5c9a60', 0.028, 0.042);
    const geo = mergeGeometries([strip(trunk), strip(c1), strip(c2), strip(c3)]);
    const t = scene.trees, n = t.length / 3;
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const inst = new THREE.InstancedMesh(geo, mat, n);
    const r = rng(4), col = new THREE.Color();
    for (let k = 0; k < n; k++) {
      const u = t[k * 3], v = t[k * 3 + 1], s = t[k * 3 + 2] * 1.15;
      dummy.position.set(u, yAt(u, v) - 0.002, v); dummy.rotation.set((r() - 0.5) * 0.1, r() * 6.28, (r() - 0.5) * 0.1);
      const h = heightAt(u, v); const alt = ss(1900, 2300, h);
      dummy.scale.set(s * (1 - alt * 0.25), s * (1 - alt * 0.3), s * (1 - alt * 0.25)); dummy.updateMatrix(); inst.setMatrixAt(k, dummy.matrix);
      col.setHSL(0.36 + (r() - 0.5) * 0.06, 0.55 + r() * 0.2, 0.42 + r() * 0.16 - alt * 0.06); inst.setColorAt(k, col);
    }
    inst.castShadow = true; inst.receiveShadow = true;
    group.add(inst);
  }

  // ---- villages: houses (walls + roofs), churches with towers
  const villages = scene.villages;
  {
    const wallG = new THREE.BoxGeometry(1, 0.75, 0.8).translate(0, 0.375, 0);
    const roofShape = new THREE.Shape(); roofShape.moveTo(-0.5, 0); roofShape.lineTo(0.5, 0); roofShape.lineTo(0, 0.5); roofShape.closePath();
    const roofG = new THREE.ExtrudeGeometry(roofShape, { depth: 1.0, bevelEnabled: false }); roofG.translate(0, 0.75, -0.5); roofG.scale(1.12, 1, 1.0);
    roofG.rotateY(Math.PI / 2); // ridge along x
    const towerG = new THREE.BoxGeometry(1, 2.6, 1).translate(0, 1.3, 0);
    const spireG = new THREE.ConeGeometry(0.78, 1.3, 4).rotateY(Math.PI / 4).translate(0, 2.6 + 0.65, 0);
    const houses = [], churches = [];
    const r = rng(12);
    for (const vl of villages) {
      const count = [0, 3, 6, 10, 20][vl.pr], rad = [0, 0.008, 0.013, 0.02, 0.03][vl.pr];
      const baseAng = r() * Math.PI;
      for (let k = 0; k < count; k++) {
        const a = r() * Math.PI * 2, d = Math.sqrt(r()) * rad + (k ? 0.004 : 0);
        const u = vl.u + Math.cos(a) * d, v = vl.v + Math.sin(a) * d;
        const s = 0.0075 + r() * 0.0035;
        houses.push({ u, v, s, rot: baseAng + (r() < 0.5 ? 0 : Math.PI / 2) + (r() - 0.5) * 0.3, slate: r() < 0.22 });
      }
      if (vl.pr >= 2) churches.push({ u: vl.u + 0.004, v: vl.v - 0.003, s: vl.pr >= 3 ? 0.0085 : 0.007, rot: baseAng });
    }
    const n = houses.length + churches.length;
    const wallM = new THREE.InstancedMesh(wallG, new THREE.MeshLambertMaterial(), n);
    const roofM = new THREE.InstancedMesh(roofG, new THREE.MeshLambertMaterial(), houses.length);
    const towerM = new THREE.InstancedMesh(towerG, new THREE.MeshLambertMaterial(), churches.length);
    const spireM = new THREE.InstancedMesh(spireG, new THREE.MeshLambertMaterial(), churches.length);
    const col = new THREE.Color();
    houses.forEach((h, k) => {
      dummy.position.set(h.u, yAt(h.u, h.v) - 0.001, h.v); dummy.rotation.set(0, h.rot, 0); dummy.scale.set(h.s * 1.3, h.s, h.s); dummy.updateMatrix();
      wallM.setMatrixAt(k, dummy.matrix); roofM.setMatrixAt(k, dummy.matrix);
      col.setHSL(0.11 + (r() - 0.5) * 0.04, 0.35 + r() * 0.2, 0.84 + r() * 0.08); wallM.setColorAt(k, col);
      if (h.slate) col.setHSL(0.62, 0.15, 0.42 + r() * 0.08); else col.setHSL(0.012 + r() * 0.025, 0.72 + r() * 0.15, 0.39 + r() * 0.07);
      roofM.setColorAt(k, col);
    });
    churches.forEach((c, k) => {
      // nave as a long house
      dummy.position.set(c.u, yAt(c.u, c.v) - 0.001, c.v); dummy.rotation.set(0, c.rot, 0);
      dummy.scale.set(c.s * 1.9, c.s * 1.1, c.s * 1.1); dummy.updateMatrix(); wallM.setMatrixAt(houses.length + k, dummy.matrix);
      col.setHSL(0.1, 0.25, 0.8); wallM.setColorAt(houses.length + k, col);
      const off = new THREE.Vector3(c.s * 1.2, 0, 0).applyAxisAngle(new THREE.Vector3(0, 1, 0), c.rot);
      dummy.position.set(c.u + off.x, yAt(c.u, c.v) - 0.001, c.v + off.z); dummy.scale.setScalar(c.s); dummy.updateMatrix();
      towerM.setMatrixAt(k, dummy.matrix); spireM.setMatrixAt(k, dummy.matrix);
      col.setHSL(0.09, 0.22, 0.74); towerM.setColorAt(k, col);
      col.setHSL(0.62, 0.18, 0.36); spireM.setColorAt(k, col);
    });
    for (const m of [wallM, roofM, towerM, spireM]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
  }

  // ---- sheep flocks (bob with the mechanism) and cows
  const animals = { sheep: null, sheepData: [], cows: null };
  {
    const body = colorGeo(new THREE.IcosahedronGeometry(0.0042, 0).scale(1.35, 0.95, 1).translate(0, 0.0045, 0), '#fbf6e8');
    const head = colorGeo(new THREE.SphereGeometry(0.0021, 4, 3).scale(1.2, 1, 1).translate(0.0062, 0.0062, 0), '#3b3030');
    const legs = colorGeo(new THREE.BoxGeometry(0.006, 0.003, 0.004).translate(0, 0.0012, 0), '#3b3030');
    const geo = mergeGeometries([strip(body), strip(head), strip(legs)]);
    const r = rng(31), list = [];
    for (const [fu, fv] of scene.flocks) {
      const n = 9 + Math.floor(r() * 7);
      for (let k = 0; k < n; k++) { const a = r() * 6.28, d = Math.sqrt(r()) * 0.028; list.push({ u: fu + Math.cos(a) * d * 1.4, v: fv + Math.sin(a) * d, rot: r() * 6.28, ph: r() * 6.28 }); }
    }
    // the shepherd's hut gets a flock too
    if (scene.hut) for (let k = 0; k < 8; k++) { const a = r() * 6.28, d = 0.012 + r() * 0.02; list.push({ u: scene.hut[0] + Math.cos(a) * d, v: scene.hut[1] + Math.sin(a) * d, rot: r() * 6.28, ph: r() * 6.28 }); }
    const inst = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), list.length);
    inst.castShadow = true;
    list.forEach((s) => { s.y = yAt(s.u, s.v); });
    animals.sheep = inst; animals.sheepData = list; group.add(inst);

    const cbody = colorGeo(new THREE.BoxGeometry(0.011, 0.0055, 0.005).translate(0, 0.0058, 0), '#f3ece0');
    const patch = colorGeo(new THREE.BoxGeometry(0.0062, 0.0058, 0.0053).translate(-0.0015, 0.0059, 0), '#7a4a2a');
    const chead = colorGeo(new THREE.BoxGeometry(0.0038, 0.0036, 0.0036).translate(0.0068, 0.0072, 0), '#e9dccb');
    const cleg = colorGeo(new THREE.BoxGeometry(0.0095, 0.0032, 0.004).translate(0, 0.0016, 0), '#4a3424');
    const cgeo = mergeGeometries([strip(cbody), strip(patch), strip(chead), strip(cleg)]);
    const clist = [];
    for (const [cu, cv] of scene.cows) for (let k = 0; k < 5; k++) { const a = r() * 6.28, d = Math.sqrt(r()) * 0.02; clist.push({ u: cu + Math.cos(a) * d, v: cv + Math.sin(a) * d, rot: r() * 6.28, ph: r() * 6.28 }); }
    const cinst = new THREE.InstancedMesh(cgeo, new THREE.MeshLambertMaterial({ vertexColors: true }), clist.length);
    clist.forEach((c, k) => { dummy.position.set(c.u, yAt(c.u, c.v), c.v); dummy.rotation.set(0, c.rot, 0); dummy.scale.setScalar(1.1); dummy.updateMatrix(); cinst.setMatrixAt(k, dummy.matrix); });
    cinst.castShadow = true; group.add(cinst); animals.cows = cinst;
  }

  // ---- the mill with its waterwheel on the Segre
  const mill = new THREE.Group();
  {
    const [mu, mv, dir] = scene.mill;
    const y = yAt(mu, mv);
    mill.position.set(mu, y, mv);
    mill.rotation.y = -dir; // x along the river
    const stone = new THREE.MeshLambertMaterial({ color: 0xe8dcc0 }), roof = new THREE.MeshLambertMaterial({ color: 0xb4482e }), wood = new THREE.MeshLambertMaterial({ color: 0x7a5232 });
    const house = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.014, 0.016).translate(0, 0.007, -0.016), stone); house.castShadow = true; mill.add(house);
    const rs = new THREE.Shape(); rs.moveTo(-0.0115, 0); rs.lineTo(0.0115, 0); rs.lineTo(0, 0.009); rs.closePath();
    const rg = new THREE.ExtrudeGeometry(rs, { depth: 0.019, bevelEnabled: false }).translate(0, 0.014, -0.0255);
    const rm = new THREE.Mesh(rg, roof); rm.castShadow = true; mill.add(rm);
    const wheel = new THREE.Group(); wheel.position.set(0, 0.009, -0.004);
    const wparts = [new THREE.TorusGeometry(0.009, 0.0011, 5, 18), new THREE.TorusGeometry(0.009, 0.0011, 5, 18).translate(0, 0, 0.004)];
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      wparts.push(new THREE.BoxGeometry(0.0035, 0.0012, 0.0052).rotateZ(a).translate(Math.cos(a) * 0.0095, Math.sin(a) * 0.0095, 0.002));
      wparts.push(new THREE.BoxGeometry(0.009, 0.0006, 0.0006).rotateZ(a).translate(Math.cos(a) * 0.0045, Math.sin(a) * 0.0045, 0.002));
    }
    wheel.add(new THREE.Mesh(mergeGeometries(wparts.map((g) => { const o = g.index ? g.toNonIndexed() : g; o.deleteAttribute('uv'); return o; })), wood));
    wheel.traverse((o) => { o.castShadow = true; });
    mill.add(wheel); mill.userData.wheel = wheel;
    group.add(mill);
  }
  // ---- the shepherd's hut (no shepherd at home)
  if (scene.hut) {
    const [hu, hv] = scene.hut; const hut = new THREE.Group(); hut.position.set(hu, yAt(hu, hv) - 0.001, hv); hut.rotation.y = 0.7;
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.008, 0.01).translate(0, 0.004, 0), new THREE.MeshLambertMaterial({ color: 0xcfc4ae }));
    const rs = new THREE.Shape(); rs.moveTo(-0.0085, 0); rs.lineTo(0.0085, 0); rs.lineTo(0, 0.0065); rs.closePath();
    const rf = new THREE.Mesh(new THREE.ExtrudeGeometry(rs, { depth: 0.016, bevelEnabled: false }).rotateY(Math.PI / 2).translate(-0.008, 0.008, 0), new THREE.MeshLambertMaterial({ color: 0x6d6a7c }));
    const ch = new THREE.Mesh(new THREE.BoxGeometry(0.002, 0.005, 0.002).translate(0.004, 0.013, 0.002), new THREE.MeshLambertMaterial({ color: 0xb8ad98 }));
    for (const m of [st, rf, ch]) { m.castShadow = true; hut.add(m); }
    group.add(hut);
  }

  // ---- the little yellow train
  const train = { cars: [], path: null, len: 0 };
  {
    const pts = scene.trainPath.map(([u, v]) => new THREE.Vector3(u, yAt(u, v) + 0.0015, v));
    train.path = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    train.len = train.path.getLength();
    const yellow = new THREE.MeshLambertMaterial({ color: 0xf2c230 }), red = new THREE.MeshLambertMaterial({ color: 0xb8352a }), dark = new THREE.MeshLambertMaterial({ color: 0x3a3440 });
    for (let k = 0; k < 3; k++) {
      const car = new THREE.Group();
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.0055, 0.0055).translate(0, 0.0042, 0), yellow);
      const roofm = new THREE.Mesh(new THREE.BoxGeometry(0.0146, 0.0012, 0.006).translate(0, 0.0075, 0), k === 0 ? red : dark);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.0142, 0.0012, 0.0057).translate(0, 0.0022, 0), red);
      for (const m of [b, roofm, stripe]) { m.castShadow = true; car.add(m); }
      group.add(car); train.cars.push(car);
    }
  }

  // small things are drawn in the main view only (layer 1), not in the lid's mirror
  group.traverse((o) => { if (o.isMesh && o.name !== 'terrain' && o !== group.userData.terrain && !o.userData.keepInMirror) o.layers.set(1); });
  // label anchors (platform-local)
  const anchors = villages.map((v) => posOf(v.u, v.v, 0.004));
  return { group, yAt, posOf, anchors, animals, mill, train, BASE, RIMY };
}

// per-frame automata
const _d = new THREE.Object3D(), _t = new THREE.Vector3(), _p = new THREE.Vector3();
export function animateDiorama(D, mech, time) {
  // mech: mechanism phase (advances only while the box turns)
  const { sheep, sheepData } = D.animals;
  for (let k = 0; k < sheepData.length; k++) {
    const s = sheepData[k];
    const b = Math.max(0, Math.sin(mech * 6.0 + s.ph));
    _d.position.set(s.u, s.y + b * 0.0022, s.v);
    _d.rotation.set(0, s.rot + Math.sin(mech * 0.7 + s.ph) * 0.25, Math.sin(mech * 6.0 + s.ph) * 0.12);
    _d.scale.setScalar(1); _d.updateMatrix(); sheep.setMatrixAt(k, _d.matrix);
  }
  sheep.instanceMatrix.needsUpdate = true;
  D.mill.userData.wheel.rotation.z = -mech * 2.2;
  // train: back and forth along the line, cars spaced
  const L = D.train.len, gap = 0.0165 / L;
  const cyc = (mech * 0.006) % 2, f = cyc < 1 ? cyc : 2 - cyc, dirSign = cyc < 1 ? 1 : -1;
  const e = 0.03 + 0.94 * (0.5 - 0.5 * Math.cos(Math.PI * f));
  D.train.cars.forEach((car, k) => {
    const s = Math.max(0, Math.min(1, e - dirSign * k * gap));
    D.train.path.getPointAt(s, _p); D.train.path.getTangentAt(s, _t);
    car.position.copy(_p); car.rotation.set(0, Math.atan2(-_t.z, _t.x), 0);
  });
}
