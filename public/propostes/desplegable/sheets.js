// The standing sheets: one per east–west band of the DEM. The skyline of the band is the cut of the paper.
import * as THREE from './vendor/three.module.min.js';
import { K, OFF, ZN, clamp, lerp, rng, vnoise, fbm, canvas, rgb, pageY, grain } from './util.js';
import { cumulusPuffs, drawCumulus } from './clouds.js';

const PPU = 2048 / 10, PAD = 14, THICK = 0.022;

export function buildSheets(book) {
  const W = book.w, U = book.unit, NB = book.bands.length;
  // heights in world units per data column, cleaned into runs
  const rows = book.bands.map((b, bi) => {
    const h = new Float32Array(W);
    for (let c = 0; c < W; c++) h[c] = b.sky[c] > 0 ? K * Math.max(0, b.sky[c] - book.floor[c] - OFF) : 0;
    const s = h.slice(); for (let c = 1; c < W - 1; c++) if (h[c] > 0) s[c] = (h[c - 1] + 2 * h[c] + h[c + 1]) / 4;
    const runs = [];
    for (let c = 0; c < W;) { if (s[c] <= 0.012) { s[c] = 0; c++; continue; } let e = c, mx = 0; while (e < W && s[e] > 0.012) { mx = Math.max(mx, s[e]); e++; } if (mx < 0.17 || (e - c) * U < 0.4) for (let k = c; k < e; k++) s[k] = 0; else runs.push([c, e - 1]); c = e; }
    // round the shoulders where a sheet ends, so the paper reads as a hill and not as a box
    for (const [c0, c1] of runs) { const n = Math.min(Math.round(0.2 / U), (c1 - c0) >> 1); for (let k = 0; k < n; k++) { const f = Math.pow(Math.sin(((k + 0.5) / n) * Math.PI / 2), 0.8); s[c0 + k] *= f; s[c1 - k] *= f; } }
    let hmax = 0; for (const v of s) hmax = Math.max(hmax, v);
    let z = (b.zS + b.zN) / 2; z = Math.max(z, ZN + 0.2 + hmax);
    return { i: bi, z, h: s, hmax, runs, band: b };
  }).filter((r) => r.runs.length);
  const hAt = (row, x) => { const f = clamp((x + 5) / U - 0.5, 0, W - 1.001), c = f | 0; return lerp(row.h[c], row.h[c + 1], f - c); };

  // pack the rows into atlases (2048 px wide each), tallest canvases first come first served
  const atlases = []; let cur = null;
  for (const r of rows) {
    const hp = Math.ceil(r.hmax * PPU) + 2 * PAD + 4;
    if (!cur || cur.y + hp > 2048) { cur = { y: 12, rows: [] }; atlases.push(cur); }
    r.atlas = atlases.length - 1; r.y0 = cur.y; r.base = cur.y + hp - PAD - 2; cur.y += hp; cur.rows.push(r);
  }
  const tex = atlases.map((a) => {
    const cv = canvas(2048, a.y + 2), g = cv.getContext('2d');
    g.fillStyle = '#fffdf5'; g.fillRect(0, 0, 2048, 12); // paper swatch for the cut edges
    for (const r of a.rows) paintRow(g, r, book, rows.length, hAt);
    g.globalCompositeOperation = 'multiply'; g.fillStyle = g.createPattern(grain(128, 9, 9, 244), 'repeat'); g.fillRect(0, 12, 2048, cv.height); g.globalCompositeOperation = 'source-over';
    a.cv = cv; const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.generateMipmaps = true; return t;
  });
  const mats = tex.map((t) => new THREE.MeshLambertMaterial({ map: t, side: THREE.DoubleSide }));

  // geometry: a strip per run and side of the gutter, plus the white cut edge on top
  const meshes = [], tabs = [];
  for (const r of rows) {
    const CH = atlases[r.atlas].cv.height;
    for (const side of [-1, 1]) {
      const pos = [], nor = [], uv = [], idx = [];
      for (const [c0, c1] of r.runs) {
        let xa = (c0 + 0.5) * U - 5, xb = (c1 + 0.5) * U - 5;
        if (side < 0) xb = Math.min(xb, 0); else xa = Math.max(xa, 0);
        if (xb - xa < 0.02) continue;
        tabs.push({ x0: xa, x1: xb, z: r.z });
        const n = Math.max(2, Math.ceil((xb - xa) / U)), v0 = pos.length / 3;
        for (let k = 0; k <= n; k++) {
          const x = lerp(xa, xb, k / n), h = Math.max(0.004, hAt(r, x)), y0 = pageY(x), u = (x + 5) / 10;
          const vy = (y) => 1 - (r.base - y * PPU) / CH;
          pos.push(x, y0, 0, x, y0 + h, 0, x, y0 + h, 0, x, y0 + h, -THICK);
          nor.push(0, 0, 1, 0, 0, 1, 0, 1, 0, 0, 1, 0);
          uv.push(u, vy(0), u, vy(h), u, 1 - 5 / CH, u, 1 - 7 / CH);
          if (k < n) { const a = v0 + k * 4, b = a + 4; idx.push(a, b, a + 1, b, b + 1, a + 1, a + 2, b + 2, a + 3, b + 2, b + 3, a + 3); }
        }
      }
      if (!idx.length) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
      const m = new THREE.Mesh(geo, mats[r.atlas]); m.position.set(0, 0, r.z); m.castShadow = m.receiveShadow = true; m.userData = { row: r.i, side, z: r.z };
      meshes.push(m);
    }
  }
  return { rows, meshes, tabs, atlases, hAt };
}

// ---------------------------------------------------------------------------------------------
const COL = {
  sun: [196, 222, 112], mid: [152, 204, 96], fresh: [108, 182, 94], alpine: [208, 219, 146], alpineD: [176, 204, 124],
  forest: [44, 104, 78], rock: [196, 187, 220], rockL: [226, 218, 236], rockD: [160, 150, 200], snow: [255, 255, 255], snowS: [214, 224, 246],
};
let firs = null;
function firStamps() {
  if (firs) return firs; firs = [];
  for (const [body, lit] of [[[30, 84, 70], [84, 150, 96]], [[38, 96, 74], [104, 168, 100]], [[48, 110, 80], [126, 184, 104]], [[26, 76, 68], [70, 136, 92]]]) for (const s of [1, 1.3]) {
    const w = Math.round(13 * s), h = Math.round(21 * s), c = canvas(w, h), q = c.getContext('2d'); q.scale(w / 13, h / 21);
    q.fillStyle = rgb(body); q.beginPath(); q.moveTo(6.5, 0); q.lineTo(10.6, 7.5); q.lineTo(8.6, 7.5); q.lineTo(12, 14); q.lineTo(9.4, 14); q.lineTo(13, 21); q.lineTo(0, 21); q.lineTo(3.6, 14); q.lineTo(1, 14); q.lineTo(4.4, 7.5); q.lineTo(2.4, 7.5); q.closePath(); q.fill();
    q.fillStyle = rgb(lit, 0.9); q.beginPath(); q.moveTo(6.3, 1.2); q.lineTo(3, 7.2); q.lineTo(5, 7); q.lineTo(1.8, 13.4); q.lineTo(4, 13.2); q.lineTo(1, 20.4); q.lineTo(3.6, 20.4); q.lineTo(5.2, 13); q.lineTo(4.6, 12.6); q.lineTo(6, 7.4); q.lineTo(5.4, 7); q.closePath(); q.fill();
    firs.push(c);
  }
  return firs;
}

function paintRow(g, r, book, NR, hAt) {
  const R = rng(100 + r.i * 17), base = r.base, far = r.i / (book.bands.length - 1);
  const U = book.unit, W = book.w;
  // per-pixel-column arrays
  const H = new Float32Array(2048), E0 = new Float32Array(2048), F = new Float32Array(2048);
  for (let i = 0; i < 2048; i++) { const x = -5 + (i + 0.5) / PPU, f = clamp((x + 5) / U - 0.5, 0, W - 1.001), c = f | 0; H[i] = hAt(r, x) * PPU; E0[i] = lerp(book.floor[c], book.floor[c + 1], f - c) + OFF; let s = 0, n = 0; for (let k = -8; k <= 8; k++) { const cc = clamp(c + k, 0, W - 1); s += +r.band.forest[cc]; n++; } F[i] = s / n / 9; }
  const yE = (i, e) => base - (e - E0[i]) * K * PPU;
  const spans = r.runs.map(([c0, c1]) => [Math.max(0, Math.floor((c0 + 0.5) * U * PPU)), Math.min(2047, Math.ceil((c1 + 0.5) * U * PPU))]);
  const sil = new Path2D();
  for (const [a, b] of spans) { sil.moveTo(a, base + PAD); for (let i = a; i <= b; i++) sil.lineTo(i, base - Math.max(1, H[i])); sil.lineTo(b, base + PAD); sil.closePath(); }
  // region above a wobbly elevation line
  const above = (fn) => { const p = new Path2D(); for (const [a, b] of spans) { p.moveTo(a, r.y0 - 4); for (let i = a; i <= b; i += 2) p.lineTo(i, fn(i)); p.lineTo(b, fn(b)); p.lineTo(b, r.y0 - 4); p.closePath(); } return p; };
  const nz = (i, f, s) => (vnoise(i / f + r.i * 13.7, s + r.i) - 0.5);
  const saw = (i, p) => Math.abs(((i / p) % 1) - 0.5) * 2; // triangle wave 0..1
  g.save(); g.clip(sil);
  // meadow
  const y0 = r.y0, y1 = base + PAD;
  g.fillStyle = rgb(COL.mid); g.fillRect(0, y0, 2048, y1 - y0);
  // sunny foot of the slope: lighter band with a wavy top
  { const p = new Path2D(); for (const [a, b] of spans) { p.moveTo(a, y1); for (let i = a; i <= b; i += 3) p.lineTo(i, base - (0.07 + 0.05 * (nz(i, 60, 1) + 0.5)) * PPU - 6 * nz(i, 9, 2)); p.lineTo(b, y1); p.closePath(); } g.fillStyle = rgb(COL.sun); g.fill(p); }
  for (let k = 0; k < 420; k++) { const i = (R() * 2048) | 0, y = base - R() * Math.min(H[i], 0.6 * PPU); g.fillStyle = rgb(R() < 0.5 ? COL.fresh : [214, 230, 130], 0.35); g.beginPath(); g.ellipse(i, y, 8 + R() * 22, 2.5 + R() * 4, (R() - 0.5) * 0.5, 0, 7); g.fill(); }
  // alpine pasture above the trees
  const alpY = (i) => yE(i, 2030 + nz(i, 70, 3) * 160) + nz(i, 10, 4) * 5;
  g.fillStyle = rgb(COL.alpine); g.fill(above(alpY));
  for (let k = 0; k < 160; k++) { const i = (R() * 2048) | 0, ya = alpY(i), yt = base - H[i]; if (yt > ya - 6) continue; g.fillStyle = rgb(COL.alpineD, 0.5); g.beginPath(); g.ellipse(i, lerp(ya, yt, R()), 10 + R() * 20, 2 + R() * 3, -0.2, 0, 7); g.fill(); }
  // forest belt: a dark mass, then little firs over it, back rows first
  const fTop = (i) => yE(i, 2170 + nz(i, 50, 5) * 150) + nz(i, 7, 6) * 6;
  const fBot = (i) => yE(i, 1430 + (1 - F[i]) * 520 + nz(i, 40, 7) * 130);
  { const p = new Path2D(); for (const [a, b] of spans) { p.moveTo(a, fBot(a)); for (let i = a; i <= b; i += 2) p.lineTo(i, Math.min(fTop(i), fBot(i))); for (let i = b; i >= a; i -= 2) p.lineTo(i, fBot(i)); p.closePath(); } g.fillStyle = rgb(COL.forest); g.fill(p); }
  const st = firStamps();
  const rowStep = 6.5;
  for (let y = y0 - 8; y < base + 4; y += rowStep) for (let fi = R() * 9; fi < 2048; fi += 7 + R() * 5) {
    const i = fi | 0; if (H[i] < 6) continue; const yt = fTop(i), yb = fBot(i), ys = base - H[i];
    if (y < ys + 5) continue;
    let p = 0; if (y >= yt - 4 && y <= yb + 2) p = 0.93; else if (y > yb && y < yb + 34) p = 0.32 * (1 - (y - yb) / 34) + 0.05; else if (y > yb) p = 0.035 * (0.4 + F[i]); else if (y < yt && y > yt - 26) p = 0.16 * (1 - (yt - y) / 26);
    if (R() > p) continue; const s = st[(R() * st.length) | 0], sc = 0.8 + R() * 0.45;
    g.drawImage(s, i - (s.width * sc) / 2, y - s.height * sc + 3, s.width * sc, s.height * sc);
  }
  // rock, with scree fingers running down, and snow on the highest tops
  const rockE = r.i === 0 ? 2060 : r.i === 1 ? 2170 : 2290;
  const rockY = (i) => yE(i, rockE + nz(i, 46, 8) * 170) + (saw(i, 23) - 0.5) * 16 + nz(i, 5, 9) * 6;
  const rockP = above(rockY); g.fillStyle = rgb(COL.rock); g.fill(rockP);
  const snowY = (i) => yE(i, 2655 + nz(i, 60, 10) * 70) + (saw(i + 7, 15) - 0.5) * 13 + nz(i, 4, 11) * 4;
  g.save(); g.clip(rockP);
  for (let k = 0; k < 700; k++) { const i = (R() * 2048) | 0, yt = base - H[i], yr = rockY(i); if (yr - yt < 8) continue; const y = lerp(yt, yr, R()), len = 6 + R() * 18; g.strokeStyle = R() < 0.55 ? rgb(COL.rockL, 0.75) : rgb(COL.rockD, 0.55); g.lineWidth = 1.6 + R() * 2.4; g.lineCap = 'round'; g.beginPath(); g.moveTo(i, y); g.lineTo(i - len * 0.45, y + len); g.stroke(); }
  g.fillStyle = rgb(COL.snow); g.fill(above(snowY));
  g.restore();
  // light and shade: every summit gets a blue-violet side away from the sun, split by a zig-zag ridge
  const sm = new Float32Array(2048); for (let i = 0; i < 2048; i++) { let s = 0, n = 0; for (let k = -5; k <= 5; k++) { s += H[clamp(i + k, 0, 2047)]; n++; } sm[i] = s / n; }
  const peaks = [];
  for (let i = 8; i < 2040; i++) { if (sm[i] < 0.16 * PPU) continue; let top = true; for (let k = -28; k <= 28 && top; k++) if (sm[clamp(i + k, 0, 2047)] > sm[i]) top = false; if (top) { peaks.push(i); i += 28; } }
  g.globalCompositeOperation = 'multiply';
  for (const ip of peaks) {
    const hp = sm[ip]; let ir = ip + 6; while (ir < 2047 && ir - ip < 1.4 * PPU && sm[ir + 1] <= sm[ir] + 0.3 && sm[ir] > 4) ir++;
    const yt = base - H[ip], yc = base - H[ir], span = ir - ip, foot = ip + (0.3 + R() * 0.3) * span, lean = (y1 - yc) * (0.25 + R() * 0.3);
    const p = new Path2D(); p.moveTo(ip, yt - 6); for (let i = ip; i <= ir; i += 3) p.lineTo(i, base - H[i] - 6);
    const st2 = Math.max(2, Math.round((y1 - yc) / 22)); for (let s = 1; s <= st2; s++) { const t = s / st2; p.lineTo(ir + lean * t + (s % 2 ? 6 : -5) * (s < st2), lerp(yc, y1, t)); }
    const steps = Math.max(3, Math.round(hp / 20)); p.lineTo(foot, y1);
    for (let s = 1; s < steps; s++) { const t = s / steps; p.lineTo(lerp(foot, ip, t) + (s % 2 ? 10 : -8) * (0.5 + R() * 0.9), lerp(y1, yt, t)); }
    p.closePath();
    const gr = g.createLinearGradient(0, yt, 0, base); gr.addColorStop(0, 'rgba(150,152,222,0.9)'); gr.addColorStop(0.5, 'rgba(158,168,226,0.74)'); gr.addColorStop(1, 'rgba(186,198,232,0.4)');
    g.fillStyle = gr; g.fill(p);
  }
  g.globalCompositeOperation = 'source-over';
  // warm rim light on the sunny side of each summit
  for (const ip of peaks) { let il = ip - 4; while (il > 0 && ip - il < 0.5 * PPU && sm[il - 1] <= sm[il] + 0.3 && sm[il] > 4) il--; g.strokeStyle = 'rgba(255,246,204,0.55)'; g.lineWidth = 7; g.lineCap = 'round'; g.beginPath(); for (let i = il; i <= ip; i += 3) { const y = base - H[i] + 9; i === il ? g.moveTo(i, y) : g.lineTo(i, y); } g.stroke(); }
  // flowers at the foot
  for (let k = 0; k < 520; k++) { const i = (R() * 2048) | 0; if (H[i] < 10) continue; const y = base - R() * Math.min(H[i] - 6, 0.12 * PPU) + 6; g.fillStyle = ['rgba(255,255,250,0.95)', 'rgba(255,226,96,0.95)', 'rgba(246,150,170,0.95)'][(R() * 3) | 0]; g.beginPath(); g.arc(i, y, 1.5, 0, 7); g.fill(); }
  // atmospheric perspective: far rows go paler and bluer
  g.fillStyle = `rgba(204,222,248,${(0.04 + 0.4 * far).toFixed(3)})`; g.fillRect(0, y0 - 6, 2048, y1 - y0 + 12);
  // the white cut edge
  g.strokeStyle = '#fffef6'; g.lineWidth = 9; g.lineJoin = 'round'; g.stroke(sil);
  g.restore();
}

// ---------------------------------------------------------------------------------------------
// The sky: one tall sheet at the far edge of the spread, cut along the tops of two towering cumulus.
// It lies face down over the map while the book is shut and is the first thing to rise.
export function buildSky() {
  const HW = 5.2, PPUS = 2048 / (2 * HW), CH = 1180, BASE = CH - 6, z = ZN + 0.13;
  const cv = canvas(2048, CH), g = cv.getContext('2d');
  const X = (x) => (x + HW) * PPUS, Y = (y) => BASE - y * PPUS;
  // clouds that break the top edge (their puffs are part of the cut), and painted ones inside
  const mk = (x, y, w, h, seed, lv) => ({ x, y, w, h, puffs: cumulusPuffs(w * PPUS, h * PPUS, seed, lv) });
  const crown = [mk(-2.3, 2.9, 4.4, 2.85, 3, 5), mk(2.95, 2.55, 3.6, 2.4, 14, 4)];
  const inner = [mk(0.5, 1.95, 2.8, 1.5, 8, 4), mk(-4.3, 1.6, 1.6, 0.95, 21, 3), mk(4.5, 1.45, 1.3, 0.8, 30, 3), mk(0.9, 3.75, 1.2, 0.55, 41, 2)];
  const arch = (x) => 4.3 - 0.8 * Math.pow(Math.abs(x) / HW, 2.4);
  const top = (x) => {
    let h = arch(x);
    for (const c of crown) for (const p of c.puffs) { const dx = (x - c.x) * PPUS - p.x; if (Math.abs(dx) < p.r) h = Math.max(h, c.y + (-p.y + Math.sqrt(p.r * p.r - dx * dx)) / PPUS); }
    const e = HW - Math.abs(x); if (e < 0.4) h *= Math.sqrt(Math.max(0.02, 1 - Math.pow(1 - e / 0.4, 2)));
    return Math.min(h, (BASE - 8) / PPUS);
  };
  const sil = new Path2D(); sil.moveTo(0, BASE + 6); for (let i = 0; i <= 2048; i += 2) sil.lineTo(i, Y(top(i / PPUS - HW))); sil.lineTo(2048, BASE + 6); sil.closePath();
  g.save(); g.clip(sil);
  const sg = g.createLinearGradient(0, Y(5.3), 0, Y(0)); sg.addColorStop(0, '#2f7ddb'); sg.addColorStop(0.38, '#4f9be6'); sg.addColorStop(0.66, '#8fc4ee'); sg.addColorStop(0.84, '#d3e9f1'); sg.addColorStop(0.95, '#f8efd2'); sg.addColorStop(1, '#f8efd2');
  g.fillStyle = sg; g.fillRect(0, 0, 2048, CH);
  const R = rng(5); g.lineCap = 'round';
  for (let k = 0; k < 900; k++) { const x = R() * 2048, y = R() * (BASE - 150), l = 30 + R() * 110; g.strokeStyle = R() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(30,90,190,0.05)'; g.lineWidth = 4 + R() * 9; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + l / 2, y - 3 + R() * 6, x + l, y + (R() - 0.5) * 8); g.stroke(); }
  // far ranges, paler the farther
  for (const [amp, lift, col, sd] of [[0.55, 0.78, 'rgb(176,204,236)', 1], [0.5, 0.5, 'rgb(150,186,228)', 2]]) {
    g.fillStyle = col; g.beginPath(); g.moveTo(0, BASE + 6);
    for (let i = 0; i <= 2048; i += 4) { const x = i / PPUS; g.lineTo(i, Y(lift + amp * (fbm(x * 0.7 + sd * 9, sd) - 0.25) + 0.12 * Math.abs(Math.sin(x * 3.1 + sd)) )); }
    g.lineTo(2048, BASE + 6); g.closePath(); g.fill();
  }
  for (const c of [...inner.slice(1), inner[0], ...crown]) { g.save(); g.translate(X(c.x), Y(c.y)); drawCumulus(g, c.puffs, c.h * PPUS); g.restore(); }
  // a few birds
  g.strokeStyle = 'rgba(40,60,110,0.75)'; g.lineWidth = 2.2; for (const [bx, by, s] of [[-0.2, 3.5, 1], [0.15, 3.36, 0.7], [-0.45, 3.28, 0.6], [-4.2, 3.0, 0.8]]) { const x = X(bx), y = Y(by); g.beginPath(); g.moveTo(x - 11 * s, y - 4 * s); g.quadraticCurveTo(x - 5 * s, y - 9 * s, x, y); g.quadraticCurveTo(x + 5 * s, y - 9 * s, x + 11 * s, y - 4 * s); g.stroke(); }
  g.globalCompositeOperation = 'multiply'; g.fillStyle = g.createPattern(grain(128, 9, 8, 245), 'repeat'); g.fillRect(0, 0, 2048, CH); g.globalCompositeOperation = 'source-over';
  g.strokeStyle = '#fffef6'; g.lineWidth = 10; g.lineJoin = 'round'; g.stroke(sil);
  g.restore();
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
  const meshes = [-1, 1].map((side) => {
    const pos = [], nor = [], uv = [], idx = [], n = 240;
    for (let k = 0; k <= n; k++) {
      const x = side * HW * (k / n), h = Math.max(0.01, top(x)), y0 = pageY(x), u = (x + HW) / (2 * HW), v = (y) => 1 - (BASE - y * PPUS) / CH;
      pos.push(x, y0, 0, x, y0 + h, 0); nor.push(0, 0, 1, 0, 0, 1); uv.push(u, v(0), u, v(h));
      if (k < n) { const a = k * 2; side > 0 ? idx.push(a, a + 2, a + 1, a + 2, a + 3, a + 1) : idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
    const m = new THREE.Mesh(geo, mat); m.position.set(0, 0, z); m.castShadow = m.receiveShadow = true; m.userData = { side, sky: true };
    return m;
  });
  return { meshes, z, canvas: cv, tab: { x0: -HW, x1: HW, z, d: 0.06 } };
}
