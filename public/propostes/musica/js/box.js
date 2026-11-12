// The music box: walnut case with marquetry, brass corners and feet, a glazed front showing the movement
// (pinned brass cylinder, steel comb, spring barrel, gear train, air-brake fly), and an open lid lined
// with velvet holding a small mirror.
import * as THREE from 'three';
import { Reflector } from '../vendor/Reflector.js';
import { woodTexture, velvetTexture, plaqueTexture, lidVelvetTexture } from './textures.js';

export const BW = 2.52, BD = 2.42, Y0 = 0.1, YT = 1.15, TH = 0.07;
export const CYL = { x0: -0.72, x1: 0.72, y: 0.7, z: 0.8, r: 0.13 };
export const COMB = { y: 0.7 - 0.09, tipZ: 0.8 + Math.sqrt(0.13 ** 2 - 0.09 ** 2) - 0.004 };

function roundedRect(w, h, r, cx = 0, cy = 0) {
  const s = new THREE.Shape(), x = cx - w / 2, y = cy - h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h); s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
}
function remapUV(geo, x0, x1, y0, y1) {
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - x0) / (x1 - x0), (p.getY(i) - y0) / (y1 - y0));
  uv.needsUpdate = true; return geo;
}

export function buildBox({ renderer, envMap, mirrorRes = 384, quality = 1 }) {
  const box = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({ color: 0xd6a952, metalness: 1, roughness: 0.3, envMap, envMapIntensity: 1.25 });
  const brassDark = new THREE.MeshStandardMaterial({ color: 0xa8792e, metalness: 1, roughness: 0.42, envMap });
  const steel = new THREE.MeshStandardMaterial({ color: 0xaeb4bf, metalness: 1, roughness: 0.26, envMap, envMapIntensity: 1.0 });
  const woodSide = new THREE.MeshStandardMaterial({ map: woodTexture({ seed: 2 }), roughness: 0.42, metalness: 0, envMap, envMapIntensity: 0.55 });
  const woodFront = new THREE.MeshStandardMaterial({ map: woodTexture({ seed: 5, border: false }), roughness: 0.42, envMap, envMapIntensity: 0.55 });
  const woodTop = new THREE.MeshStandardMaterial({ map: woodTexture({ seed: 9, w: 512, h: 512, grainScale: 1.2 }), roughness: 0.4, envMap, envMapIntensity: 0.55 });
  const woodDark = new THREE.MeshStandardMaterial({ map: woodTexture({ seed: 7, border: false, base: [72, 38, 20] }), roughness: 0.45, envMap, envMapIntensity: 0.5 });
  const woodLid = new THREE.MeshStandardMaterial({ map: woodTexture({ seed: 13, medallion: true }), roughness: 0.4, envMap, envMapIntensity: 0.55 });
  const velvet = new THREE.MeshStandardMaterial({ map: velvetTexture([92, 16, 30]), roughness: 0.95, color: 0xffffff });
  const velvetDeep = new THREE.MeshStandardMaterial({ map: velvetTexture([70, 14, 24], 4), roughness: 1 });

  const H = YT - Y0;
  // ---- case walls
  const sideL = new THREE.Mesh(new THREE.BoxGeometry(TH, H, BD), [woodSide, woodSide, woodTop, woodTop, woodSide, woodSide]);
  sideL.position.set(-BW / 2 + TH / 2, Y0 + H / 2, 0); const sideR = sideL.clone(); sideR.position.x = BW / 2 - TH / 2;
  const back = new THREE.Mesh(new THREE.BoxGeometry(BW - 2 * TH, H, TH), woodSide); back.position.set(0, Y0 + H / 2, -BD / 2 + TH / 2);
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(BW, TH, BD), woodDark); bottom.position.set(0, Y0 + TH / 2, 0);
  const top = new THREE.Mesh(new THREE.BoxGeometry(BW, TH, BD), [woodDark, woodDark, woodTop, woodDark, woodDark, woodDark]); top.position.set(0, YT - TH / 2, 0);
  // front with the window
  const WIN = { w: 1.95, h: 0.64, cy: 0.66 };
  const fs = roundedRect(BW, H, 0.002, 0, Y0 + H / 2);
  fs.holes.push(roundedRect(WIN.w, WIN.h, 0.06, 0, WIN.cy));
  const frontG = new THREE.ExtrudeGeometry(fs, { depth: TH, bevelEnabled: false, curveSegments: 6 });
  remapUV(frontG, -BW / 2, BW / 2, Y0, YT);
  const front = new THREE.Mesh(frontG, woodSide); front.position.z = BD / 2 - TH;
  for (const m of [sideL, sideR, back, bottom, top, front]) { m.castShadow = true; m.receiveShadow = true; box.add(m); }
  // mouldings: plinth and cornice (darker, slightly proud)
  const mould = (y, h, out) => { const m = new THREE.Mesh(new THREE.BoxGeometry(BW + out * 2, h, BD + out * 2), woodDark); m.position.y = y; m.castShadow = true; m.receiveShadow = true; box.add(m); return m; };
  mould(Y0 + 0.045, 0.09, 0.035); mould(YT - 0.03, 0.06, 0.03);
  const bead = (y) => { const g = new THREE.BoxGeometry(BW + 0.07, 0.012, BD + 0.07); const m = new THREE.Mesh(g, brassDark); m.position.y = y; box.add(m); };
  bead(Y0 + 0.094); bead(YT - 0.064);
  // inner lining (velvet) seen through the glass
  const lin = new THREE.Mesh(new THREE.PlaneGeometry(BW - 2 * TH, H - 2 * TH), velvetDeep); lin.position.set(0, Y0 + H / 2, -BD / 2 + TH + 0.001); box.add(lin);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(BW - 2 * TH, BD - 2 * TH), velvetDeep); floor.rotation.x = -Math.PI / 2; floor.position.y = Y0 + TH + 0.001; box.add(floor);
  // window bezel and glass
  const bz = roundedRect(WIN.w + 0.09, WIN.h + 0.09, 0.09, 0, WIN.cy); bz.holes.push(roundedRect(WIN.w - 0.01, WIN.h - 0.01, 0.055, 0, WIN.cy));
  const bezel = new THREE.Mesh(new THREE.ExtrudeGeometry(bz, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2, curveSegments: 8 }), brass);
  bezel.position.z = BD / 2 - 0.004; bezel.castShadow = true; box.add(bezel);
  const glass = new THREE.Mesh(new THREE.ShapeGeometry(roundedRect(WIN.w, WIN.h, 0.06, 0, WIN.cy), 6), new THREE.MeshPhysicalMaterial({
    color: 0xffffff, metalness: 0, roughness: 0.04, transmission: 0, transparent: true, opacity: 0.05, envMap, envMapIntensity: 0.8, clearcoat: 0.6, clearcoatRoughness: 0.08, depthWrite: false,
  }));
  glass.position.z = BD / 2 - TH / 2; glass.renderOrder = 5; box.add(glass);
  // a soft streak of reflected window light on the glass
  {
    const c = document.createElement('canvas'); c.width = 256; c.height = 64; const g = c.getContext('2d');
    const gr = g.createLinearGradient(0, 0, 256, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.18, 'rgba(255,250,235,0.0)'); gr.addColorStop(0.24, 'rgba(255,250,235,0.32)'); gr.addColorStop(0.3, 'rgba(255,250,235,0.0)');
    gr.addColorStop(0.36, 'rgba(255,250,235,0.14)'); gr.addColorStop(0.42, 'rgba(255,250,235,0)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 256, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const sg = new THREE.ShapeGeometry(roundedRect(WIN.w, WIN.h, 0.06, 0, WIN.cy), 6); remapUV(sg, -WIN.w / 2, WIN.w / 2, WIN.cy - WIN.h / 2, WIN.cy + WIN.h / 2);
    const streak = new THREE.Mesh(sg, new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    streak.position.z = BD / 2 - TH / 2 + 0.002; streak.renderOrder = 6; box.add(streak);
  }
  // engraved brass plaque below the window
  const plaque = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.105), new THREE.MeshStandardMaterial({ map: plaqueTexture('Cerdanya', 'MELODIA DE LA VALL'), metalness: 0.85, roughness: 0.35, envMap }));
  plaque.position.set(0, 0.248, BD / 2 + 0.003); box.add(plaque);
  for (const sx of [-1, 1]) { const sc = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), brass); sc.position.set(sx * 0.195, 0.248, BD / 2 + 0.006); box.add(sc); }
  // brass corner guards (top and bottom of each vertical edge) and bun feet
  const cornerG = new THREE.BoxGeometry(0.16, 0.16, 0.16);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    for (const [y, h] of [[YT - 0.06, 0.13], [Y0 + 0.07, 0.15]]) {
      const c = new THREE.Mesh(cornerG, brass); c.scale.set(1, h / 0.16, 1);
      c.position.set(sx * (BW / 2 + 0.01 - 0.07), y, sz * (BD / 2 + 0.01 - 0.07)); c.castShadow = true; box.add(c);
    }
    const foot = new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 10), brass); foot.scale.y = 0.75;
    foot.position.set(sx * (BW / 2 - 0.12), 0.06, sz * (BD / 2 - 0.12)); foot.castShadow = true; box.add(foot);
  }

  // ---- the movement
  const mech = new THREE.Group(); box.add(mech);
  const bed = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.035, 0.86), new THREE.MeshStandardMaterial({ color: 0x2f3a33, metalness: 0.5, roughness: 0.45, envMap })); bed.position.set(0, 0.36, 0.72); bed.receiveShadow = true; mech.add(bed);
  for (const sx of [-1, 1]) { // cylinder bridges
    const br = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.1), brassDark); br.position.set(sx * (CYL.x1 + 0.06), 0.53, CYL.z); mech.add(br);
  }
  const cylinder = new THREE.Group(); cylinder.position.set(0, CYL.y, CYL.z); mech.add(cylinder);
  const cylLen = CYL.x1 - CYL.x0;
  const cylG = new THREE.CylinderGeometry(CYL.r, CYL.r, cylLen, 48, 1, false); cylG.rotateZ(Math.PI / 2);
  cylinder.add(new THREE.Mesh(cylG, new THREE.MeshStandardMaterial({ color: 0xc99a48, metalness: 1, roughness: 0.42, envMap, envMapIntensity: 0.9 })));
  for (const fx of [-0.46, 0.46]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(CYL.r + 0.001, 0.0025, 4, 48).rotateY(Math.PI / 2), brassDark); ring.position.x = fx * cylLen; cylinder.add(ring); }
  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, cylLen + 0.25, 10).rotateZ(Math.PI / 2), steel); cylinder.add(axle);
  for (const sx of [-1, 1]) { const cap = new THREE.Mesh(new THREE.TorusGeometry(CYL.r - 0.004, 0.008, 6, 40).rotateY(Math.PI / 2), brassDark); cap.position.x = sx * cylLen / 2; cylinder.add(cap); }
  // gear on the cylinder end + spring barrel
  const gearShape = (r, teeth, depth) => {
    const s = new THREE.Shape(); for (let k = 0; k <= teeth * 4; k++) { const a = (k / (teeth * 4)) * Math.PI * 2, rr = (k % 4 < 2) ? r : r - depth; k ? s.lineTo(rr * Math.cos(a), rr * Math.sin(a)) : s.moveTo(rr * Math.cos(a), rr * Math.sin(a)); }
    const h = new THREE.Path(); h.absarc(0, 0, r * 0.35, 0, Math.PI * 2, true); s.holes.push(h); return s;
  };
  const gear = new THREE.Mesh(new THREE.ExtrudeGeometry(gearShape(0.18, 40, 0.012), { depth: 0.02, bevelEnabled: false }).rotateY(Math.PI / 2), brass);
  gear.position.x = -cylLen / 2 - 0.05; cylinder.add(gear);
  const barrel = new THREE.Group(); barrel.position.set(-0.98, 0.62, 0.52); mech.add(barrel);
  barrel.add(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.3, 40).rotateZ(Math.PI / 2), brass));
  const bgear = new THREE.Mesh(new THREE.ExtrudeGeometry(gearShape(0.23, 54, 0.012), { depth: 0.02, bevelEnabled: false }).rotateY(Math.PI / 2), brassDark); bgear.position.x = 0.17; barrel.add(bgear);
  for (let k = 0; k < 6; k++) { const sp = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.36, 0.03), brassDark); sp.rotation.x = (k / 6) * Math.PI; sp.position.x = -0.152; barrel.add(sp); }
  // the fly (air brake) on the right: a worm shaft with two vanes spinning fast
  const fly = new THREE.Group(); fly.position.set(0.95, 0.4, 0.8); mech.add(fly);
  fly.add(new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.55, 8).translate(0, 0.27, 0), steel));
  const worm = new THREE.Mesh(new THREE.TorusKnotGeometry(0.03, 0.006, 40, 5, 1, 7), steel); worm.scale.set(1, 3, 1); worm.position.y = 0.12; fly.add(worm);
  const vanes = new THREE.Group(); vanes.position.y = 0.48; fly.add(vanes);
  for (const s of [-1, 1]) { const v = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.08, 0.006), brass); v.position.x = s * 0.09; vanes.add(v); }
  const flyBridge = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.12), brassDark); flyBridge.position.set(0.95, 0.96, 0.8); mech.add(flyBridge);

  // the comb: a steel root block (diagonal front edge) and teeth whose tips meet the cylinder
  const comb = { teeth: null, n: 0, x: [], len: [], pluck: [] };
  mech.userData.comb = comb;
  const combGroup = new THREE.Group(); mech.add(combGroup);
  comb.build = (teeth) => {
    combGroup.clear();
    const n = teeth.length; comb.n = n; comb.x = []; comb.len = []; comb.pluck = new Float32Array(n).fill(-99);
    const x0 = CYL.x0 + 0.05, x1 = CYL.x1 - 0.05, pitch = (x1 - x0) / (n - 1), w = pitch * 0.56;
    for (let k = 0; k < n; k++) { comb.x.push(x0 + k * pitch); comb.len.push(0.2 - 0.08 * (k / (n - 1))); }
    const rootZ0 = COMB.tipZ;
    const sh = new THREE.Shape();
    sh.moveTo(x0 - w, rootZ0 + comb.len[0]); sh.lineTo(x1 + w, rootZ0 + comb.len[n - 1]); sh.lineTo(x1 + w, rootZ0 + 0.27); sh.lineTo(x0 - w, rootZ0 + 0.27); sh.closePath();
    const rootG = new THREE.ExtrudeGeometry(sh, { depth: 0.035, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
    rootG.rotateX(Math.PI / 2); rootG.translate(0, COMB.y + 0.02, 0);
    const root = new THREE.Mesh(rootG, steel); root.castShadow = true; combGroup.add(root);
    for (const sx of [x0 - w * 0.4, (x0 + x1) / 2, x1 + w * 0.4]) { const sc = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.012, 10), brass); sc.position.set(sx, COMB.y + 0.026, rootZ0 + 0.235); combGroup.add(sc); }
    const toothG = new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5); // origin at the root, extends to -z (towards the tip)
    const inst = new THREE.InstancedMesh(toothG, steel, n); inst.castShadow = true;
    comb.teeth = inst; comb.w = w; combGroup.add(inst);
    // lead weights under the bass teeth
    for (let k = 0; k < Math.min(6, n); k++) {
      const lw = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.02, 0.06), new THREE.MeshStandardMaterial({ color: 0x5a5e66, roughness: 0.6, metalness: 0.4 }));
      lw.position.set(comb.x[k], COMB.y - 0.016, rootZ0 + comb.len[k] * 0.35); combGroup.add(lw); comb['lead' + k] = lw;
    }
    comb.update(0);
  };
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();
  comb.update = (t) => {
    for (let k = 0; k < comb.n; k++) {
      const age = t - comb.pluck[k];
      let a = 0;
      if (age >= 0 && age < 1.2) a = -Math.exp(-age * 5) * Math.cos(age * 2 * Math.PI * 9) * 0.07; // lifted by the pin, then ringing
      else if (age < 0 && age > -0.08) a = (1 + age / 0.08) * -0.06; // the pin bending it just before release
      _p.set(comb.x[k], COMB.y, COMB.tipZ + comb.len[k]); _e.set(a, 0, 0); _q.setFromEuler(_e); _s.set(comb.w, 0.009, comb.len[k]);
      _m.compose(_p, _q, _s); comb.teeth.setMatrixAt(k, _m);
    }
    if (comb.teeth) comb.teeth.instanceMatrix.needsUpdate = true;
  };
  // pins on the cylinder: built from the tune
  const pinsHolder = new THREE.Group(); cylinder.add(pinsHolder);
  const buildPins = (events, steps) => {
    pinsHolder.clear();
    const g = new THREE.CylinderGeometry(0.0046, 0.0052, 0.022, 6).translate(0, CYL.r + 0.007, 0);
    const inst = new THREE.InstancedMesh(g, steel, events.length);
    events.forEach((e, k) => {
      // contact angle (around +x axis): the comb tips touch the cylinder at the front-bottom
      // radial direction (0, cosψ, sinψ); the comb tips sit at ψc (front-bottom). The cylinder turns by
      // +2π·pos/steps, so the pin of step k is set at ψc − 2πk/steps and reaches the tip exactly on time.
      const psiC = Math.atan2(COMB.tipZ - CYL.z, COMB.y - CYL.y);
      _e.set(psiC - (2 * Math.PI * e.step) / steps, 0, 0); _q.setFromEuler(_e); _p.set(comb.x[e.tooth], 0, 0); _s.set(1, 1, 1);
      _m.compose(_p, _q, _s); inst.setMatrixAt(k, _m);
    });
    pinsHolder.add(inst);
  };
  // little interior lamp so the brass glows behind the glass
  const lamp = new THREE.PointLight(0xffc98a, 1.3, 3.0, 1.6); lamp.position.set(0.2, 1.0, 1.0); mech.add(lamp);

  // ---- the winding key on the right side
  const key = new THREE.Group(); key.position.set(BW / 2 + 0.03, 0.6, 0.1); box.add(key);
  const esc = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.02, 24).rotateZ(Math.PI / 2), brass); key.add(esc);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.16, 10).rotateZ(Math.PI / 2).translate(0.08, 0, 0), brass); key.add(stem);
  const wing = new THREE.Group(); wing.position.x = 0.17; key.add(wing);
  const ws = new THREE.Shape(); ws.moveTo(0, -0.03); ws.bezierCurveTo(0.18, -0.2, 0.26, 0.0, 0.0, 0.03); ws.bezierCurveTo(-0.26, 0.0, -0.18, -0.2, 0, -0.03);
  const wg = new THREE.ExtrudeGeometry(ws, { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2 }); wg.rotateY(Math.PI / 2); wg.translate(0, 0.09, 0);
  const wm = new THREE.Mesh(wg, brass); wm.castShadow = true; wing.add(wm);
  const wm2 = wm.clone(); wm2.rotation.x = Math.PI; wing.add(wm2);

  // ---- lid: a deep tray hinged at the back, open ~102°, lined with velvet and a mirror
  const LH = 0.55;
  const lid = new THREE.Group(); lid.position.set(0, YT, -BD / 2); box.add(lid);
  const lidIn = new THREE.Group(); lid.add(lidIn);
  const lidLining = new THREE.MeshStandardMaterial({ map: lidVelvetTexture(), roughness: 0.92 });
  const lidTop = new THREE.Mesh(new THREE.BoxGeometry(BW, TH, BD), [woodDark, woodDark, woodLid, lidLining, woodDark, woodDark]);
  lidTop.position.set(0, LH + TH / 2, BD / 2); lidIn.add(lidTop);
  const lw = (w, d, x, z, mats) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, LH, d), mats); m.position.set(x, LH / 2, z); lidIn.add(m); m.castShadow = true; m.receiveShadow = true; return m; };
  lw(TH, BD, -BW / 2 + TH / 2, BD / 2, [velvet, woodSide, woodSide, woodSide, woodSide, woodSide]);
  lw(TH, BD, BW / 2 - TH / 2, BD / 2, [woodSide, velvet, woodSide, woodSide, woodSide, woodSide]);
  lw(BW - 2 * TH, TH, 0, TH / 2, [woodSide, woodSide, woodSide, woodSide, velvet, woodSide]);
  lw(BW - 2 * TH, TH, 0, BD - TH / 2, [woodSide, woodSide, woodSide, woodSide, woodSide, velvet]);
  lidTop.castShadow = true; lidTop.receiveShadow = true;
  const lb = new THREE.Mesh(new THREE.BoxGeometry(BW + 0.05, 0.05, BD + 0.05), woodDark); lb.position.set(0, LH + TH + 0.012, BD / 2); lidIn.add(lb);
  for (const [w, d, x, z] of [[BW + 0.06, 0.03, 0, -0.015], [BW + 0.06, 0.03, 0, BD + 0.015], [0.03, BD + 0.06, -BW / 2 - 0.015, BD / 2], [0.03, BD + 0.06, BW / 2 + 0.015, BD / 2]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.014, d), brassDark); b.position.set(x, 0.007, z); lidIn.add(b);
  }
  // the lid's own brass corners
  for (const sx of [-1, 1]) for (const sz of [0, 1]) {
    const c = new THREE.Mesh(cornerG, brass); c.scale.set(1, 0.8, 1); c.position.set(sx * (BW / 2 + 0.01 - 0.07), LH + TH - 0.05, sz ? BD - 0.06 : 0.06); lidIn.add(c);
  }
  // mirror (oval, bevelled brass frame) on the velvet
  const MW = 1.55, MH = 1.12, mz = 1.5;
  const mirrorGeo = new THREE.CircleGeometry(0.5, 48); mirrorGeo.scale(MW, MH, 1);
  const mirror = new Reflector(mirrorGeo, { textureWidth: mirrorRes, textureHeight: Math.round(mirrorRes * MH / MW), color: 0xc9c4b8, clipBias: 0.003 });
  mirror.rotation.x = Math.PI / 2; // facing down (-y) in the closed lid
  mirror.position.set(0, LH - 0.004, mz); lidIn.add(mirror);
  const frameG = new THREE.TorusGeometry(0.5, 0.022, 8, 64); frameG.scale(MW, MH, 1);
  const frame = new THREE.Mesh(frameG, brass); frame.rotation.x = Math.PI / 2; frame.position.set(0, LH - 0.008, mz); lidIn.add(frame);
  // a little brass stay arm from the right wall to the lid
  const stay = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.0, 8), brass); box.add(stay); stay.userData.isStay = true;
  lid.userData.stay = stay;
  const setLid = (deg) => {
    lid.rotation.x = -THREE.MathUtils.degToRad(deg);
    // stay from (BW/2-0.12, YT, -BD/2+0.75) to a point on the lid side wall
    const a = new THREE.Vector3(BW / 2 - 0.1, YT + 0.02, -BD / 2 + 0.8);
    const b = new THREE.Vector3(BW / 2 - 0.1, 0.12, 0.62).applyAxisAngle(new THREE.Vector3(1, 0, 0), lid.rotation.x).add(lid.position);
    stay.position.copy(a).add(b).multiplyScalar(0.5); stay.scale.y = a.distanceTo(b);
    stay.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  };
  setLid(93);

  // ---- the bell at the front of the platform and its hammer
  const bell = new THREE.Group(); bell.position.set(0.2, YT, BD / 2 - 0.045); box.add(bell);
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.016, 0.2, 8).translate(0, 0.1, 0), brassDark); bell.add(post);
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6).rotateZ(Math.PI / 2).translate(0.06, 0.2, 0), brassDark); bell.add(arm);
  const pts = []; for (let k = 0; k <= 12; k++) { const t = k / 12; pts.push(new THREE.Vector2(0.012 + 0.06 * Math.pow(t, 1.6) + (t > 0.9 ? 0.008 * (t - 0.9) * 10 : 0), -0.09 * t)); }
  const bellG = new THREE.LatheGeometry(pts, 24); bellG.translate(0, 0.21, 0);
  const bellM = new THREE.Mesh(bellG, brass); bellM.castShadow = true; bellM.position.x = 0.12; bell.add(bellM);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), brass); knob.position.set(0.12, 0.215, 0); bell.add(knob);
  const hammer = new THREE.Group(); hammer.position.set(-0.03, 0.1, 0); bell.add(hammer);
  const hArm = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.17, 6).rotateZ(-1.0).translate(0.07, 0.05, 0), steel); hammer.add(hArm);
  const hHead = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), brassDark); hHead.position.set(0.145, 0.095, 0); hammer.add(hHead);

  return { box, mech, cylinder, comb, buildPins, fly: vanes, barrel, key: wing, lid, mirror, bell: { hammer, bell: bellM }, setLid };
}
