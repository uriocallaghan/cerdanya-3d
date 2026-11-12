// Names. Summits are printed flat on the page (their own little atlas keeps the type crisp).
// Villages get a caption floating just above their pop-up: DOM text, so it is always legible,
// thinned out by priority and hidden when a sheet of mountains stands in front of the village.
import * as THREE from './vendor/three.module.min.js';
import { YH, clamp, canvas, pageY } from './util.js';
import { SERIF } from './page.js';

const FS = 46, RH = 66;

export function buildPeakLabels(book, sheets) {
  const defs = book.peaks.map((pk) => {
    let row = sheets.rows[0]; for (const r of sheets.rows) if (Math.abs(r.z - pk.z) < Math.abs(row.z - pk.z)) row = r;
    return { text: pk.n.toUpperCase(), x: clamp(pk.x, -4.3, 4.3), z: row.z + 0.2 };
  });
  const m = canvas(8, 8).getContext('2d'); let x = 2, y = 2;
  for (const d of defs) { m.font = `400 ${FS * 0.74}px ${SERIF}`; m.letterSpacing = '5px'; d.tw = Math.ceil(m.measureText(d.text).width) + 22; if (x + d.tw > 1022) { x = 2; y += RH; } d.ax = x; d.ay = y; x += d.tw + 2; }
  const AH = y + RH + 2, cv = canvas(1024, AH), g = cv.getContext('2d');
  g.fillStyle = 'rgba(250,244,226,0.03)'; g.fillRect(0, 0, 1024, AH); g.textBaseline = 'alphabetic'; g.lineJoin = 'round';
  for (const d of defs) { g.font = `400 ${FS * 0.74}px ${SERIF}`; g.letterSpacing = '5px'; g.strokeStyle = 'rgba(250,244,226,0.9)'; g.lineWidth = 9; g.strokeText(d.text, d.ax + 11, d.ay + RH * 0.7); g.fillStyle = '#5d5490'; g.fillText(d.text, d.ax + 11, d.ay + RH * 0.7); }
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const mat = new THREE.MeshLambertMaterial({ map: tex, transparent: true, alphaTest: 0.06, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const meshes = [-1, 1].map((side) => {
    const pos = [], uv = [], nor = [], idx = [];
    for (const d of defs) {
      if ((d.x < 0 ? -1 : 1) !== side) continue;
      const dep = 0.2, w = (dep * d.tw) / RH; let cx = d.x; cx = side > 0 ? Math.max(cx, w / 2 + 0.5) : Math.min(cx, -w / 2 - 0.5);
      const x0 = cx - w / 2, x1 = cx + w / 2, z0 = d.z + dep / 2, z1 = d.z - dep / 2, v = pos.length / 3;
      pos.push(x0, pageY(x0) + 0.006, z0, x1, pageY(x1) + 0.006, z0, x0, pageY(x0) + 0.006, z1, x1, pageY(x1) + 0.006, z1); nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      const u0 = d.ax / 1024, u1 = (d.ax + d.tw) / 1024, v1 = 1 - d.ay / AH, v0 = 1 - (d.ay + RH) / AH; uv.push(u0, v0, u1, v0, u0, v1, u1, v1); idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.renderOrder = 2; mesh.userData.side = side; return mesh;
  });
  return { meshes };
}

export function buildNames(villages, sheets, host) {
  const names = villages.map((it) => {
    const p = it.place, el = document.createElement('span'); el.className = `poble p${p.p}`; el.textContent = p.n; host.appendChild(el);
    return { it, pr: p.p, el, w: 0, h: 0, on: false, x: 0, y: 0, k: 0 };
  });
  for (const n of names) { n.w0 = n.el.offsetWidth; n.h0 = n.el.offsetHeight; n.w = n.w0; n.h = n.h0; }
  const v = new THREE.Vector3();
  // is the point hidden behind one of the mountain sheets, seen from the camera?
  const hidden = (cam, x, y, z) => {
    for (const r of sheets.rows) {
      const t = (r.z - cam.z) / (z - cam.z); if (t <= 0.02 || t >= 0.995) continue;
      const hx = cam.x + (x - cam.x) * t, hy = cam.y + (y - cam.y) * t - YH; if (Math.abs(hx) > 5) continue;
      if (hy < sheets.hAt(r, hx) - 0.02) return true;
    }
    return false;
  };
  // candidate spots for a caption: underneath, to the right, to the left, above the roofs
  const r = new Float32Array(4), placed = new Float32Array(4 * (names.length + 1)), order = names.slice();
  const rect = (n, k) => {
    const g = 3;
    if (k === 0) { r[0] = n.bx - n.w / 2; r[1] = n.by + 1; r[2] = n.bx + n.w / 2; r[3] = n.by + 1 + n.h; }
    else if (k === 1) { r[0] = n.bx + n.hw + g; r[1] = n.my - n.h / 2; r[2] = r[0] + n.w; r[3] = n.my + n.h / 2; }
    else if (k === 2) { r[2] = n.bx - n.hw - g; r[0] = r[2] - n.w; r[1] = n.my - n.h / 2; r[3] = n.my + n.h / 2; }
    else { r[0] = n.tx - n.w / 2; r[1] = n.ty - n.h - 1; r[2] = n.tx + n.w / 2; r[3] = n.ty - 1; }
  };
  const byRank = (a, b) => b.pr - a.pr || (b.on - a.on) || a.it.z - b.it.z;
  function update(camera, W, H, unitPerPx, open, keepOut) {
    let np = 0; if (keepOut) { placed.set(keepOut, 0); np = 1; }
    const cam = camera.position, close = unitPerPx < 0.0088;
    // captions shrink a little when the whole book is on a small screen
    const sc = Math.round(clamp(0.0245 / unitPerPx, 0.84, 1) * 50) / 50, st = sc === 1 ? '' : ` scale(${sc})`;
    order.sort(byRank);
    for (const n of order) {
      let on = open && (n.pr >= 2 || close);
      if (on) {
        const it = n.it, hgt = it.y1 - it.y0, wy = YH + hgt + 0.02; n.w = n.w0 * sc; n.h = n.h0 * sc;
        v.set(it.x, wy, it.z).project(camera); n.tx = (v.x * 0.5 + 0.5) * W; n.ty = (-v.y * 0.5 + 0.5) * H;
        if (v.z > 1 || n.tx < -20 || n.tx > W + 20 || n.ty < 40 || n.ty > H) on = false;
        else if (hidden(cam, it.x, wy - 0.05, it.z)) on = false;
        else {
          v.set(it.x, YH, it.z).project(camera); n.bx = (v.x * 0.5 + 0.5) * W; n.by = (-v.y * 0.5 + 0.5) * H; n.my = (n.ty + n.by) / 2;
          v.set(it.x + (it.x1 - it.x0) * 0.42, YH + hgt * 0.4, it.z).project(camera); n.hw = Math.abs((v.x * 0.5 + 0.5) * W - n.bx);
          on = false;
          for (let j = 0; j < (n.pr >= 2 ? 4 : 2) && !on; j++) {
            const k = (n.k + j) % 4; rect(n, k);
            if (r[0] < 4 || r[2] > W - 4 || r[1] < 44 || r[3] > H - 6) continue;
            let free = true; for (let q = 0; q < np * 4; q += 4) if (r[0] - 3 < placed[q + 2] && r[2] + 3 > placed[q] && r[1] + 2.5 < placed[q + 3] && r[3] - 2.5 > placed[q + 1]) { free = false; break; }
            if (free) { on = true; n.k = k; }
          }
          if (on) { placed.set(r, np * 4); np++; n.x = (r[0] + r[2]) / 2; n.y = r[3]; const px = Math.round(r[0] * 2) / 2, py = Math.round(r[1] * 2) / 2; if (px !== n.px || py !== n.py || sc !== n.sc) { n.px = px; n.py = py; n.sc = sc; n.el.style.transform = `translate(${px}px,${py}px)${st}`; } }
        }
      }
      if (on !== n.on) { n.on = on; n.el.classList.toggle('on', on); if (!on) n.k = 0; }
    }
  }
  return { names, update };
}
