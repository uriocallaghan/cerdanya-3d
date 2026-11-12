// The object itself: two cover boards, two halves of the page block, the spine, and the table underneath.
import * as THREE from './vendor/three.module.min.js';
import { PW, PD, ZN, ZS, BLOCK, COVER_T, OVER, YH, pageY, rng, vnoise, canvas, grain } from './util.js';
import { SERIF } from './page.js';

const tex = (cv, repeat) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); } return t; };

function clothCanvas() {
  const c = canvas(128, 128), g = c.getContext('2d'), R = rng(3);
  g.fillStyle = '#a5413a'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 128; i += 2) { g.fillStyle = `rgba(255,220,200,${0.03 + R() * 0.06})`; g.fillRect(i, 0, 1, 128); g.fillStyle = `rgba(60,10,20,${0.03 + R() * 0.07})`; g.fillRect(0, i, 128, 1); }
  return c;
}
function edgeCanvas() { // the fore-edge: a few thick card leaves
  const c = canvas(64, 64), g = c.getContext('2d'), R = rng(8);
  g.fillStyle = '#f1e7cd'; g.fillRect(0, 0, 64, 64);
  for (let k = 1; k < 7; k++) { const y = Math.round((k * 64) / 7); g.fillStyle = 'rgba(120,96,80,0.55)'; g.fillRect(0, y, 64, 1.2); g.fillStyle = 'rgba(255,255,255,0.5)'; g.fillRect(0, y + 1.2, 64, 1); }
  for (let k = 0; k < 60; k++) { g.fillStyle = `rgba(150,120,90,${R() * 0.08})`; g.fillRect(R() * 64, R() * 64, 6 + R() * 20, 1); }
  return c;
}
function woodCanvas() { // a table top: long boards, quiet grain, tiles in both directions
  const S = 1024, c = canvas(S, S), g = c.getContext('2d'), R = rng(21), NP = 4, ph = S / NP;
  for (let p = 0; p < NP; p++) {
    const y0 = p * ph, tone = R(); g.fillStyle = `rgb(${150 + tone * 18},${104 + tone * 15},${68 + tone * 12})`; g.fillRect(0, y0, S, ph);
    const f1 = 1 + ((R() * 2) | 0), f2 = 2 + ((R() * 3) | 0), a1 = 3 + R() * 7, a2 = 2 + R() * 3, o1 = R() * 7, o2 = R() * 7;
    for (let k = 0; k < 60; k++) {
      const yy = y0 + ((k + R() * 0.6) / 60) * ph, dark = R() < 0.6; g.strokeStyle = dark ? `rgba(92,56,34,${0.06 + R() * 0.14})` : `rgba(226,180,128,${0.05 + R() * 0.11})`; g.lineWidth = 0.8 + R() * 2.4;
      g.beginPath(); for (let x = 0; x <= S; x += 16) { const y = yy + Math.sin((x / S) * Math.PI * 2 * f1 + o1) * a1 * (0.4 + k / 80) + Math.sin((x / S) * Math.PI * 2 * f2 + o2) * a2; x ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
    }
    g.fillStyle = 'rgba(52,28,18,0.6)'; g.fillRect(0, y0, S, 2); g.fillStyle = 'rgba(240,200,150,0.16)'; g.fillRect(0, y0 + 2, S, 1.5);
  }
  g.globalCompositeOperation = 'multiply'; g.fillStyle = g.createPattern(grain(128, 4, 10, 240), 'repeat'); g.fillRect(0, 0, S, S);
  return c;
}
function coverCanvas() {
  const W = 640, H = Math.round((W * (PD + 2 * OVER)) / (PW + OVER)), c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = g.createPattern(clothCanvas(), 'repeat'); g.fillRect(0, 0, W, H);
  const gold = '#e8c878';
  g.strokeStyle = gold; g.lineWidth = 3; g.strokeRect(34, 34, W - 68, H - 68); g.lineWidth = 1.2; g.strokeRect(44, 44, W - 88, H - 88);
  // a little emblem: sun, three peaks, a river
  g.save(); g.translate(W / 2, H * 0.36); g.fillStyle = gold; g.strokeStyle = gold; g.lineWidth = 3; g.lineJoin = 'round';
  g.beginPath(); g.arc(70, -74, 24, 0, 7); g.fill(); for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; g.beginPath(); g.moveTo(70 + Math.cos(a) * 32, -74 + Math.sin(a) * 32); g.lineTo(70 + Math.cos(a) * 44, -74 + Math.sin(a) * 44); g.stroke(); }
  g.beginPath(); g.moveTo(-150, 60); g.lineTo(-84, -40); g.lineTo(-52, 4); g.lineTo(-6, -84); g.lineTo(44, -6); g.lineTo(78, -44); g.lineTo(150, 60); g.stroke();
  g.beginPath(); g.moveTo(-22, -54); g.lineTo(-6, -36); g.lineTo(8, -56); g.moveTo(-96, -22); g.lineTo(-84, -8); g.lineTo(-74, -24); g.stroke();
  g.beginPath(); g.moveTo(-150, 92); g.bezierCurveTo(-70, 70, -30, 116, 40, 92); g.bezierCurveTo(90, 76, 120, 100, 150, 92); g.stroke();
  g.restore();
  g.fillStyle = gold; g.textAlign = 'center';
  g.font = `italic 700 96px ${SERIF}`; g.fillText('La Cerdanya', W / 2, H * 0.6);
  g.font = `400 26px ${SERIF}`; g.letterSpacing = '7px'; g.fillText('LLIBRE DESPLEGABLE', W / 2, H * 0.6 + 62);
  g.letterSpacing = '0px'; g.font = `italic 400 25px ${SERIF}`; g.fillText('una vall dels Pirineus que s’aixeca del paper', W / 2, H * 0.86);
  return c;
}

export function buildBook(pageTexture) {
  const cloth = tex(clothCanvas(), [10, 16]), edge = tex(edgeCanvas(), [30, 1]);
  const clothMat = new THREE.MeshLambertMaterial({ map: cloth }), edgeMat = new THREE.MeshLambertMaterial({ map: edge, side: THREE.DoubleSide });
  const pageMat = new THREE.MeshLambertMaterial({ map: pageTexture });
  const halves = [-1, 1].map((s) => {
    const grp = new THREE.Group();
    // page surface, curving down into the gutter
    const NX = 22, pos = [], nor = [], uv = [], idx = [];
    for (let j = 0; j <= NX; j++) {
      const x = s * PW * Math.pow(j / NX, 2.2), y = pageY(x), dy = (pageY(x + 0.01) - pageY(x - 0.01)) / 0.02, l = Math.hypot(dy, 1);
      for (const z of [ZN, ZS]) { pos.push(x, y, z); nor.push(-dy / l, 1 / l, 0); uv.push((x + PW) / (2 * PW), 1 - (z - ZN) / PD); }
      if (j < NX) { const a = j * 2; s > 0 ? idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2) : idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); pg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); pg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); pg.setIndex(idx);
    const page = new THREE.Mesh(pg, pageMat); page.receiveShadow = true; grp.add(page);
    // the three visible sides of the block
    const sides = new THREE.BufferGeometry(), sp = [], sn = [], su = [], si = [];
    const quad = (a, b, n, len) => { // wound so the front face looks along n
      const v = sp.length / 3; sp.push(a[0], 0, a[1], b[0], 0, b[1], a[0], -BLOCK, a[1], b[0], -BLOCK, b[1]); for (let k = 0; k < 4; k++) sn.push(...n); su.push(0, 1, len / 12, 1, 0, 0, len / 12, 0);
      const ex = b[0] - a[0], ez = b[1] - a[1], out = ez * n[0] - ex * n[2]; // ((b-a) × down) · n
      out > 0 ? si.push(v, v + 1, v + 2, v + 1, v + 3, v + 2) : si.push(v, v + 2, v + 1, v + 1, v + 2, v + 3);
    };
    quad([s * PW, ZS], [s * PW, ZN], [s, 0, 0], PD); quad([0, ZS], [s * PW, ZS], [0, 0, 1], PW); quad([s * PW, ZN], [0, ZN], [0, 0, -1], PW);
    sides.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sides.setAttribute('normal', new THREE.Float32BufferAttribute(sn, 3)); sides.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2)); sides.setIndex(si);
    const blk = new THREE.Mesh(sides, edgeMat); blk.castShadow = blk.receiveShadow = true; grp.add(blk);
    // cover board
    const cw = PW + OVER, cd = PD + 2 * OVER, board = new THREE.Mesh(new THREE.BoxGeometry(cw, COVER_T, cd), clothMat);
    board.position.set((s * cw) / 2, -BLOCK - COVER_T / 2, (ZN + ZS) / 2); board.castShadow = board.receiveShadow = true; grp.add(board);
    return grp;
  });
  // front cover art, on the outside of the left board (it faces up while the book is closed)
  {
    const cw = PW + OVER, cd = PD + 2 * OVER, y = -YH - 0.002, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, y, ZN - OVER, -cw, y, ZN - OVER, 0, y, ZS + OVER, -cw, y, ZS + OVER], 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0], 2)); g.setIndex([0, 2, 1, 1, 2, 3]);
    const art = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ map: tex(coverCanvas()), side: THREE.DoubleSide })); art.receiveShadow = true; halves[0].add(art);
  }
  // spine: a strip of cloth between the two boards, bent while the book is partly open
  const NS = 8, spGeo = new THREE.BufferGeometry(), spPos = new Float32Array((NS + 1) * 6), spNor = new Float32Array((NS + 1) * 6), spUv = new Float32Array((NS + 1) * 4), spIdx = [];
  for (let k = 0; k <= NS; k++) { spUv.set([0, k / NS, 16, k / NS], k * 4); if (k < NS) { const a = k * 2; spIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
  spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3)); spGeo.setAttribute('normal', new THREE.BufferAttribute(spNor, 3)); spGeo.setAttribute('uv', new THREE.BufferAttribute(spUv, 2)); spGeo.setIndex(spIdx);
  const spineMat = clothMat.clone(); spineMat.side = THREE.DoubleSide;
  const spine = new THREE.Mesh(spGeo, spineMat); spine.castShadow = true; spine.frustumCulled = false;
  const cd = PD + 2 * OVER;
  function setSpine(alpha) { // alpha: 0 open … π closed; world coordinates
    const bx = -YH * Math.sin(alpha), by = YH - YH * Math.cos(alpha), bulge = 0.5 * YH * Math.sin(alpha / 2);
    for (let k = 0; k <= NS; k++) {
      const t = k / NS, x = 2 * (1 - t) * t * (bx / 2 - bulge) + t * t * bx - 0.004, y = 2 * (1 - t) * t * (by / 2) + t * t * by + 0.002;
      spPos.set([x, y, ZS + OVER, x, y, ZN - OVER], k * 6); spNor.set([-1, 0, 0, -1, 0, 0], k * 6);
    }
    spGeo.attributes.position.needsUpdate = true;
  }
  // table
  const wood = tex(woodCanvas(), [8, 8]);
  const table = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshLambertMaterial({ map: wood })); table.rotation.x = -Math.PI / 2; table.receiveShadow = true;
  // soft contact shadow + vignette, one transparent quad just above the wood
  const sc = canvas(256, 256), sg = sc.getContext('2d');
  { const im = sg.createImageData(256, 256); for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) { const u = (x - 127.5) / 127.5, v = (y - 127.5) / 127.5; const bx = Math.max(Math.abs(u) - 0.46, 0), by = Math.max(Math.abs(v) - 0.4, 0), d = Math.hypot(bx, by); const a = 0.62 * Math.exp(-d * d * 190) + 0.3 * Math.exp(-d * 9); const i = (y * 256 + x) * 4; im.data[i] = 46; im.data[i + 1] = 28; im.data[i + 2] = 40; im.data[i + 3] = Math.min(255, a * 255); } sg.putImageData(im, 0, 0); }
  const blob = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex(sc), transparent: true, depthWrite: false })); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.006; blob.renderOrder = 1;
  const vg = canvas(256, 256), vgg = vg.getContext('2d'); { const gr = vgg.createRadialGradient(128, 128, 30, 128, 128, 128); gr.addColorStop(0, 'rgba(60,34,26,0)'); gr.addColorStop(0.45, 'rgba(60,34,26,0.12)'); gr.addColorStop(1, 'rgba(48,26,22,0.92)'); vgg.fillStyle = gr; vgg.fillRect(0, 0, 256, 256); }
  const vignette = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), new THREE.MeshBasicMaterial({ map: tex(vg), transparent: true, depthWrite: false })); vignette.rotation.x = -Math.PI / 2; vignette.position.y = 0.004;
  return { halves, spine, setSpine, table, blob, vignette };
}

// A few things left on the table by whoever made the book: coloured pencils and spare cut-outs.
export function buildDesk(propsMat, spr) {
  const grp = new THREE.Group();
  const pos = [], nor = [], col = [], idx = [], m4 = new THREE.Matrix4(), v = new THREE.Vector3(), c = new THREE.Color();
  const add = (geo, mat4, hex) => {
    const p = geo.attributes.position, n = geo.attributes.normal, base = pos.length / 3, nm = new THREE.Matrix3().getNormalMatrix(mat4); c.set(hex);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(mat4); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); nor.push(v.x, v.y, v.z); col.push(c.r, c.g, c.b); }
    const ix = geo.index.array; for (let i = 0; i < ix.length; i++) idx.push(base + ix[i]);
  };
  const r = 0.085, body = new THREE.CylinderGeometry(r, r, 1, 6), cone = new THREE.CylinderGeometry(0.02, r, 1, 6), lead = new THREE.CylinderGeometry(0, 0.022, 1, 6);
  const pencil = (x, z, rot, len, hex) => {
    const base = new THREE.Matrix4().makeTranslation(x, r * 0.87, z).multiply(new THREE.Matrix4().makeRotationY(rot)).multiply(new THREE.Matrix4().makeRotationZ(-Math.PI / 2));
    add(body, m4.copy(base).multiply(new THREE.Matrix4().makeScale(1, len, 1)), hex);
    add(cone, m4.copy(base).multiply(new THREE.Matrix4().makeTranslation(0, len / 2 + 0.17, 0)).multiply(new THREE.Matrix4().makeScale(1, 0.34, 1)), 0xe8c79a);
    add(lead, m4.copy(base).multiply(new THREE.Matrix4().makeTranslation(0, len / 2 + 0.385, 0)).multiply(new THREE.Matrix4().makeScale(1, 0.1, 1)), hex);
    add(body, m4.copy(base).multiply(new THREE.Matrix4().makeTranslation(0, -len / 2 - 0.06, 0)).multiply(new THREE.Matrix4().makeScale(1.02, 0.12, 1.02)), 0xd8d2c8);
  };
  pencil(-3.3, 8.15, 0.16, 3.3, 0x3f86c9); pencil(-2.6, 8.75, -0.1, 3.0, 0xd0473a); pencil(7.2, 2.4, 1.32, 3.1, 0x4f9a52);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  const pencils = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true })); pencils.castShadow = pencils.receiveShadow = true; grp.add(pencils);
  // spare paper cut-outs lying flat
  const sp = [], sn = [], su = [], si = [];
  const scrap = (name, x, z, rot, sc = 1) => {
    const s = spr[name], w = s.w * sc, h = s.h * sc, cs = Math.cos(rot), sn_ = Math.sin(rot), b = sp.length / 3, y = 0.012 + b * 0.0004;
    for (const [lx, lz, u, vv] of [[-w / 2, h / 2, s.u0, s.v0], [w / 2, h / 2, s.u1, s.v0], [-w / 2, -h / 2, s.u0, s.v1], [w / 2, -h / 2, s.u1, s.v1]]) { sp.push(x + lx * cs + lz * sn_, y, z - lx * sn_ + lz * cs); sn.push(0, 1, 0); su.push(u, vv); }
    si.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  };
  scrap('c2', 3.0, 8.2, 0.22, 0.95); scrap('firs', 4.7, 7.8, -0.3, 1.5); scrap('fir', 5.5, 8.4, 0.5, 1.6); scrap('v20', 6.8, 5.6, 1.2, 1.2);
  const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3)); sg.setAttribute('normal', new THREE.Float32BufferAttribute(sn, 3)); sg.setAttribute('uv', new THREE.Float32BufferAttribute(su, 2)); sg.setIndex(si);
  const scraps = new THREE.Mesh(sg, propsMat); scraps.receiveShadow = true; grp.add(scraps);
  return grp;
}
