// The sprite atlas, painted at load with Canvas 2D: sheep (ewes, lambs, black
// sheep, the horned bell-wether), the sheepdog, trees, stone houses with red
// roofs, a church, the shepherd's hut, the shepherd, puffs of dust and smoke.
// Light comes from the west-south-west (screen left, slightly toward the viewer).
export const ATLAS = 2048;

function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const mix = (a, b, t) => a + (b - a) * t;

export function paintAtlas() {
  const cv = document.createElement('canvas'); cv.width = cv.height = ATLAS;
  const g = cv.getContext('2d');
  const sprites = {};
  let cx = 0, cy = 0, rowH = 0;
  // allocate a cell, paint with fn(g, w, h) in local coords, register
  function cell(name, w, h, worldH, ax, ay, fn) {
    if (cx + w > ATLAS) { cx = 0; cy += rowH; rowH = 0; }
    g.save(); g.translate(cx, cy); g.beginPath(); g.rect(0, 0, w, h); g.clip(); fn(g, w, h); g.restore();
    sprites[name] = { u0: (cx + 0.5) / ATLAS, v0: (cy + 0.5) / ATLAS, u1: (cx + w - 0.5) / ATLAS, v1: (cy + h - 0.5) / ATLAS, w: (worldH * w) / h, h: worldH, ax, ay };
    cx += w; rowH = Math.max(rowH, h);
  }

  // ---------------------------------------------------------------- sheep
  const WOOL = {
    ewe: { hi: '#fffdf6', mid: '#f7f1e4', lo: '#ddd5e4', line: '#9d93b0', face: '#3b2d2a', speck: '#e9dfd2', leg: '#4a3a34' },
    lamb: { hi: '#ffffff', mid: '#faf6ee', lo: '#dcd6e6', line: '#9a90ad', face: '#efe4d8', speck: '#5b4740', leg: '#e2d4c6' },
    black: { hi: '#8b7a70', mid: '#5f514b', lo: '#3c3443', line: '#272130', face: '#211a19', speck: '#3e322f', leg: '#2a201d' },
  };
  function woolBlob(g, R, cxp, cyp, rx, ry, col, seed, puffs = 26) {
    const r = rng(seed);
    const pts = [];
    for (let i = 0; i < puffs; i++) {
      const a = (i / puffs) * Math.PI * 2 + r() * 0.2, k = 0.82 + r() * 0.12;
      pts.push([cxp + Math.cos(a) * rx * k, cyp + Math.sin(a) * ry * k, R * (0.75 + r() * 0.45)]);
    }
    for (let i = 0; i < puffs * 0.6; i++) pts.push([cxp + (r() - 0.5) * rx * 1.2, cyp + (r() - 0.5) * ry * 1.1, R * (0.8 + r() * 0.5)]);
    // outline
    g.fillStyle = col.line; for (const [x, y, s] of pts) { g.beginPath(); g.arc(x, y, s + 1.3, 0, 7); g.fill(); }
    // shade base
    g.fillStyle = col.lo; for (const [x, y, s] of pts) { g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); }
    // mid, offset toward the light (up-left)
    g.fillStyle = col.mid; for (const [x, y, s] of pts) { if (y > cyp + ry * 0.55) continue; g.beginPath(); g.arc(x - s * 0.18, y - s * 0.28, s * 0.84, 0, 7); g.fill(); }
    // highlights: small curls
    g.fillStyle = col.hi; for (const [x, y, s] of pts) { if (y > cyp + ry * 0.1 || x > cxp + rx * 0.7) continue; g.beginPath(); g.arc(x - s * 0.32, y - s * 0.42, s * 0.5, 0, 7); g.fill(); }
    // curl strokes
    g.strokeStyle = col.lo; g.lineWidth = 1.1; g.globalAlpha = 0.55;
    for (let i = 0; i < 18; i++) { const x = cxp + (r() - 0.5) * rx * 1.5, y = cyp + (r() - 0.6) * ry * 1.2; g.beginPath(); g.arc(x, y, 2.2 + r() * 1.5, r() * 3, r() * 3 + 3.5); g.stroke(); }
    g.globalAlpha = 1;
  }
  function leg(g, x0, y0, x1, y1, col, w) {
    g.strokeStyle = col.line; g.lineCap = 'round'; g.lineWidth = w + 2.2; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.strokeStyle = col.leg; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    g.fillStyle = '#2a1f1c'; g.beginPath(); g.ellipse(x1 + 0.6, y1, w * 0.62, w * 0.4, 0, 0, 7); g.fill();
  }
  function head(g, x, y, ang, col, opt) {
    g.save(); g.translate(x, y); g.rotate(ang);
    // ear behind
    g.fillStyle = col.line; g.beginPath(); g.ellipse(-4, -3, 8, 3.6, -0.5, 0, 7); g.fill();
    g.fillStyle = col.face; g.beginPath(); g.ellipse(-4, -3, 6.8, 2.6, -0.5, 0, 7); g.fill();
    // face
    g.fillStyle = col.line; g.beginPath(); g.ellipse(4, 2, 11.5, 7.8, 0.35, 0, 7); g.fill();
    g.fillStyle = col.face; g.beginPath(); g.ellipse(4, 2, 10.2, 6.6, 0.35, 0, 7); g.fill();
    // speckles (Ripollesa-like face)
    const r = rng(77); g.fillStyle = col.speck; g.globalAlpha = 0.85;
    for (let i = 0; i < 7; i++) { g.beginPath(); g.arc(-1 + r() * 12, -1 + r() * 7, 0.9 + r() * 1.1, 0, 7); g.fill(); }
    g.globalAlpha = 1;
    // light on the brow
    g.fillStyle = 'rgba(255,240,210,0.25)'; g.beginPath(); g.ellipse(1, -1.5, 6, 3, 0.3, 0, 7); g.fill();
    // eye + glint
    g.fillStyle = '#120c0b'; g.beginPath(); g.arc(3, -0.5, 1.7, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(2.5, -1.1, 0.65, 0, 7); g.fill();
    // nose
    g.fillStyle = 'rgba(20,10,10,0.6)'; g.beginPath(); g.arc(13, 5, 1.1, 0, 7); g.fill();
    // ear front
    g.fillStyle = col.line; g.beginPath(); g.ellipse(-6, 1, 7.5, 3.2, 0.5, 0, 7); g.fill();
    g.fillStyle = col.face; g.beginPath(); g.ellipse(-6, 1, 6.2, 2.2, 0.5, 0, 7); g.fill();
    if (opt.horns) {
      g.lineCap = 'round';
      g.strokeStyle = '#6d5a43'; g.lineWidth = 6.2; g.beginPath(); g.arc(-7, -2, 6.5, -2.2, 2.4); g.stroke();
      g.strokeStyle = '#e8dcc0'; g.lineWidth = 4.2; g.beginPath(); g.arc(-7, -2, 6.5, -2.2, 2.4); g.stroke();
      g.strokeStyle = '#b9a98a'; g.lineWidth = 1; for (let a = -2; a < 2.3; a += 0.5) { g.beginPath(); g.moveTo(-7 + Math.cos(a) * 4.5, -2 + Math.sin(a) * 4.5); g.lineTo(-7 + Math.cos(a) * 8.5, -2 + Math.sin(a) * 8.5); g.stroke(); }
    }
    // wool cap
    if (!opt.lamb || true) woolBlob(g, 3.6, -1, -6.5, 4.5, 2.2, col, 9, 7);
    g.restore();
  }
  function bell(g, x, y, big) {
    const s = big ? 1.35 : 1;
    g.strokeStyle = '#5b3a24'; g.lineWidth = 2.2 * s; g.beginPath(); g.moveTo(x - 6 * s, y - 5 * s); g.quadraticCurveTo(x, y + 1, x + 5 * s, y - 6 * s); g.stroke();
    g.fillStyle = '#4a3418'; g.beginPath(); g.moveTo(x - 3.6 * s, y); g.lineTo(x + 3.6 * s, y); g.lineTo(x + 4.6 * s, y + 8 * s); g.lineTo(x - 4.6 * s, y + 8 * s); g.closePath(); g.fill();
    g.fillStyle = '#d6a43c'; g.beginPath(); g.moveTo(x - 2.8 * s, y + 0.8); g.lineTo(x + 2.8 * s, y + 0.8); g.lineTo(x + 3.7 * s, y + 7.2 * s); g.lineTo(x - 3.7 * s, y + 7.2 * s); g.closePath(); g.fill();
    g.fillStyle = '#ffe7a0'; g.fillRect(x - 2.4 * s, y + 1.5, 1.4 * s, 5 * s);
  }
  function sheep(g, w, h, pose, frame, kind, opt = {}) {
    const col = WOOL[kind === 'lamb' ? 'lamb' : kind === 'black' ? 'black' : 'ewe'];
    const ground = h - 10;
    g.save();
    if (kind === 'lamb') { g.translate(w * 0.5, ground); g.scale(0.66, 0.66); g.translate(-w * 0.5, -ground); }
    const ph = (frame / 4) * Math.PI * 2;
    const lying = pose === 'lie';
    const bob = pose === 'walk' ? Math.abs(Math.sin(ph)) * 2.2 : 0;
    const bx = 58, by = (lying ? ground - 16 : ground - (kind === 'lamb' ? 40 : 33)) - bob;
    const rx = 34, ry = lying ? 15 : 18;
    // ground contact shadow (violet)
    g.fillStyle = 'rgba(70,60,120,0.0)';
    if (!lying) {
      const legLen = ground - (by + ry * 0.55);
      const sw = pose === 'walk' ? 7 : 0;
      const legs = [[bx + 20, ph], [bx + 26, ph + Math.PI], [bx - 20, ph + Math.PI], [bx - 14, ph]];
      const lw = kind === 'lamb' ? 4.4 : 4.6;
      // far legs (darker) first
      for (const k of [1, 3]) { const [lx, p] = legs[k]; leg(g, lx, by + ry * 0.5, lx + Math.sin(p) * sw, by + ry * 0.5 + legLen - Math.max(0, Math.cos(p)) * (pose === 'walk' ? 2.5 : 0), { ...col, leg: kind === 'black' ? '#1d1614' : '#3a2c28' }, lw); }
      for (const k of [0, 2]) { const [lx, p] = legs[k]; leg(g, lx, by + ry * 0.5, lx + Math.sin(p) * sw, by + ry * 0.5 + legLen - Math.max(0, Math.cos(p)) * (pose === 'walk' ? 2.5 : 0), col, lw); }
    } else {
      g.fillStyle = col.line; g.beginPath(); g.ellipse(bx + 22, ground - 3, 9, 3, 0, 0, 7); g.fill();
    }
    // tail
    g.fillStyle = col.line; g.beginPath(); g.ellipse(bx - rx - 1, by - 2, 5, 7, 0.4, 0, 7); g.fill();
    g.fillStyle = col.mid; g.beginPath(); g.ellipse(bx - rx - 1, by - 2, 3.6, 5.6, 0.4, 0, 7); g.fill();
    woolBlob(g, kind === 'lamb' ? 8 : 9, bx, by, rx, ry, col, 11 + (kind === 'black' ? 3 : 0));
    // head
    let hx, hy, ha;
    if (pose === 'graze') { hx = bx + rx + 2; hy = ground - 12 + (frame % 2) * 1.5; ha = 1.15; }
    else if (lying) { hx = bx + rx - 2; hy = by - 12; ha = -0.15; }
    else if (pose === 'stand') { hx = bx + rx + 1; hy = by - 18; ha = -0.25; }
    else { hx = bx + rx + 3; hy = by - 10 + Math.sin(ph) * 1.2; ha = 0.15; }
    // neck wool
    woolBlob(g, 6, mix(bx + rx - 6, hx, 0.45), mix(by - 4, hy, 0.45), 7, 6, col, 21, 9);
    if (opt.bell && pose !== 'lie') bell(g, mix(bx + rx - 4, hx, 0.55), mix(by + 4, hy + 6, 0.6) + (pose === 'graze' ? -4 : 2), opt.horns);
    head(g, hx, hy, ha, col, { horns: opt.horns, lamb: kind === 'lamb' });
    g.restore();
  }
  const SH_W = 128, SH_H = 96, SH_WORLD = 2.3;
  const sheepKinds = [['ewe', {}], ['black', {}], ['lamb', {}], ['bell', { bell: true }], ['wether', { bell: true, horns: true }]];
  const poses = [['walk', 0], ['walk', 1], ['walk', 2], ['walk', 3], ['graze', 0], ['graze', 1], ['stand', 0], ['lie', 0]];
  for (const [kname, opt] of sheepKinds) poses.forEach(([pose, fr], k) => {
    cell(`sheep_${kname}_${k}`, SH_W, SH_H, SH_WORLD, 0.45, 1 - 10 / SH_H, (g, w, h) => sheep(g, w, h, pose, fr, kname === 'bell' || kname === 'wether' ? 'ewe' : kname, opt));
  });

  // ---------------------------------------------------------------- dog
  function dog(g, w, h, pose, frame) {
    const ground = h - 10;
    const ph = (frame / 4) * Math.PI * 2;
    const blk = '#1d1a22', blk2 = '#3a3644', wht = '#fbf6ec', wsh = '#cbc4d8', line = '#0d0b10';
    g.lineCap = 'round'; g.lineJoin = 'round';
    let bx = 60, by = ground - 30, tilt = 0, legs;
    const L = (x0, y0, x1, y1, x2, y2, c, wdt = 4.6) => {
      g.strokeStyle = line; g.lineWidth = wdt + 2; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x1, y1, x2, y2); g.stroke();
      g.strokeStyle = c; g.lineWidth = wdt; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x1, y1, x2, y2); g.stroke();
      g.fillStyle = wht; g.beginPath(); g.ellipse(x2 + 1.5, y2, 3.2, 2, 0, 0, 7); g.fill();
    };
    if (pose === 'run') {
      const ext = [1, 0.3, -0.8, 0.2][frame];
      by = ground - 30 - [3, 6, 2, 0][frame]; tilt = [-0.06, 0.02, 0.08, 0][frame];
      legs = () => {
        // hind legs
        L(bx - 18, by + 6, bx - 26 - ext * 8, by + 18, bx - 30 - ext * 14, ground - Math.max(0, ext) * 6, blk2);
        L(bx - 14, by + 6, bx - 20 - ext * 6, by + 18, bx - 22 - ext * 10, ground - Math.max(0, ext) * 4, wht);
        // front legs
        L(bx + 18, by + 6, bx + 26 + ext * 9, by + 18, bx + 30 + ext * 16, ground - Math.max(0, -ext) * 6 - 2, blk2);
        L(bx + 22, by + 6, bx + 28 + ext * 7, by + 18, bx + 33 + ext * 13, ground - Math.max(0, -ext) * 4, wht);
      };
    } else if (pose === 'lie') {
      by = ground - 12;
      legs = () => { L(bx + 22, by + 6, bx + 34, by + 10, bx + 44, ground - 1, wht); L(bx + 18, by + 6, bx + 30, by + 9, bx + 40, ground - 2, wht); };
    } else if (pose === 'crouch') {
      by = ground - 20;
      legs = () => { L(bx - 16, by + 4, bx - 22, by + 14, bx - 14, ground, blk2); L(bx + 20, by + 4, bx + 28, by + 12, bx + 24, ground, wht); L(bx + 16, by + 4, bx + 20, by + 12, bx + 18, ground, wht); };
    } else { // stand / sit
      by = ground - 30;
      legs = () => { L(bx - 18, by + 6, bx - 20, by + 18, bx - 20, ground, blk2); L(bx - 13, by + 6, bx - 14, by + 18, bx - 13, ground, wht); L(bx + 18, by + 6, bx + 19, by + 18, bx + 19, ground, wht); L(bx + 23, by + 6, bx + 24, by + 18, bx + 25, ground, wht); };
    }
    g.save(); g.translate(bx, by); g.rotate(tilt); g.translate(-bx, -by);
    // tail (feathered, white tip)
    const tw = pose === 'run' ? Math.sin(ph) * 4 : 0;
    g.strokeStyle = line; g.lineWidth = 9; g.beginPath(); g.moveTo(bx - 26, by - 2); g.quadraticCurveTo(bx - 44, by + 2 + tw, bx - 50, by - 8 + tw); g.stroke();
    g.strokeStyle = blk; g.lineWidth = 7; g.beginPath(); g.moveTo(bx - 26, by - 2); g.quadraticCurveTo(bx - 44, by + 2 + tw, bx - 50, by - 8 + tw); g.stroke();
    g.fillStyle = wht; g.beginPath(); g.ellipse(bx - 50, by - 9 + tw, 4.5, 3.5, -0.7, 0, 7); g.fill();
    g.restore();
    legs();
    g.save(); g.translate(bx, by); g.rotate(tilt); g.translate(-bx, -by);
    // body
    g.fillStyle = line; g.beginPath(); g.ellipse(bx, by, 30, 12.5, 0, 0, 7); g.fill();
    g.fillStyle = blk; g.beginPath(); g.ellipse(bx, by, 28.5, 11, 0, 0, 7); g.fill();
    g.fillStyle = blk2; g.beginPath(); g.ellipse(bx - 6, by - 5, 20, 4.5, -0.05, 0, 7); g.fill();
    g.fillStyle = 'rgba(160,180,255,0.18)'; g.beginPath(); g.ellipse(bx - 8, by - 7, 14, 2.5, -0.05, 0, 7); g.fill();
    // white chest & collar
    g.fillStyle = wsh; g.beginPath(); g.ellipse(bx + 20, by + 3, 10, 9, 0.4, 0, 7); g.fill();
    g.fillStyle = wht; g.beginPath(); g.ellipse(bx + 19, by + 1, 8.5, 8, 0.4, 0, 7); g.fill();
    g.fillStyle = wht; g.beginPath(); g.ellipse(bx + 24, by - 8, 7, 9, -0.3, 0, 7); g.fill();
    // head
    const hx = bx + 32, hy = by - (pose === 'crouch' ? 6 : pose === 'lie' ? 12 : 16) + (pose === 'run' ? [0, -2, 1, 0][frame] : 0);
    g.fillStyle = line; g.beginPath(); g.ellipse(hx, hy, 11, 9.5, 0, 0, 7); g.fill();
    g.fillStyle = blk; g.beginPath(); g.ellipse(hx, hy, 9.8, 8.4, 0, 0, 7); g.fill();
    // muzzle
    g.fillStyle = line; g.beginPath(); g.ellipse(hx + 11, hy + 3, 8, 4.6, 0.15, 0, 7); g.fill();
    g.fillStyle = wht; g.beginPath(); g.ellipse(hx + 11, hy + 3, 7, 3.6, 0.15, 0, 7); g.fill();
    g.fillStyle = wht; g.beginPath(); g.moveTo(hx + 2, hy - 8); g.lineTo(hx + 6, hy + 1); g.lineTo(hx + 1, hy + 1); g.closePath(); g.fill(); // blaze
    g.fillStyle = '#0a0808'; g.beginPath(); g.arc(hx + 18, hy + 1.8, 1.9, 0, 7); g.fill();
    if (pose === 'run' || pose === 'crouch') { g.fillStyle = '#d8606a'; g.beginPath(); g.ellipse(hx + 12, hy + 8, 3, 1.8, 0.3, 0, 7); g.fill(); }
    // eye
    g.fillStyle = '#c99a4a'; g.beginPath(); g.arc(hx + 5, hy - 2, 1.9, 0, 7); g.fill();
    g.fillStyle = '#000'; g.beginPath(); g.arc(hx + 5.4, hy - 2, 1, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(hx + 4.6, hy - 2.8, 0.6, 0, 7); g.fill();
    // ears (semi-erect, tipped)
    g.fillStyle = line; g.beginPath(); g.moveTo(hx - 6, hy - 5); g.lineTo(hx - 3, hy - 16); g.lineTo(hx + 3, hy - 7); g.closePath(); g.fill();
    g.fillStyle = blk2; g.beginPath(); g.moveTo(hx - 4.5, hy - 6); g.lineTo(hx - 2.5, hy - 13.5); g.lineTo(hx + 1.5, hy - 7); g.closePath(); g.fill();
    g.restore();
  }
  ['run0', 'run1', 'run2', 'run3', 'stand', 'crouch', 'lie'].forEach((p, k) => {
    cell(`dog_${k}`, 128, 96, 2.5, 0.47, 1 - 10 / 96, (g, w, h) => dog(g, w, h, p.startsWith('run') ? 'run' : p, p.startsWith('run') ? +p[3] : 0));
  });

  // ---------------------------------------------------------------- trees
  function dabs(g, r, x, y, rx, ry, n, cols, size) {
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r());
      const px = x + Math.cos(a) * rx * d, py = y + Math.sin(a) * ry * d;
      g.fillStyle = cols[(r() * cols.length) | 0];
      g.beginPath(); g.ellipse(px, py, size * (0.6 + r() * 0.6), size * (0.4 + r() * 0.4), r() * 3, 0, 7); g.fill();
    }
  }
  function fir(g, w, h, seed, tall) {
    const r = rng(seed), base = h - 12, top = tall ? 10 : 22, cxp = w / 2;
    g.fillStyle = '#4b3328'; g.fillRect(cxp - 3, base - 14, 6, 14);
    const tiers = 7;
    for (let pass = 0; pass < 3; pass++) for (let t = 0; t < tiers; t++) {
      const f = t / (tiers - 1), y = mix(base - 8, top + 10, f), hw = mix(w * 0.42, w * 0.09, f) * (0.9 + r() * 0.2);
      const cols = pass === 0 ? ['#0f2f2e'] : pass === 1 ? ['#1f5546', '#235a49', '#1b4c44'] : ['#2f6b4f', '#3d7a52', '#5b9358'];
      g.fillStyle = cols[(r() * cols.length) | 0];
      g.beginPath();
      const grow = pass === 0 ? 2 : 0, sh = pass === 2 ? -0.35 : 0;
      g.moveTo(cxp - hw - grow, y + 6 + grow);
      g.quadraticCurveTo(cxp - hw * 0.4, y - 4, cxp + hw * sh, y - (base - top) / tiers * 1.5 - grow);
      g.quadraticCurveTo(cxp + hw * (pass === 2 ? -0.1 : 0.4), y - 4, pass === 2 ? cxp - hw * 0.05 : cxp + hw + grow, y + 6 + grow);
      g.quadraticCurveTo(cxp, y + 2 + r() * 4, cxp - hw - grow, y + 6 + grow);
      g.fill();
    }
    // sunlit dabs on the left, cool on the right
    dabs(g, r, cxp - w * 0.12, mix(base, top, 0.45), w * 0.16, (base - top) * 0.35, 26, ['#6aa35e', '#8fbf68', '#4f8a5c'], 2.6);
    dabs(g, r, cxp + w * 0.16, mix(base, top, 0.35), w * 0.12, (base - top) * 0.3, 16, ['#163f3c', '#24485a'], 2.6);
    g.fillStyle = '#0f2f2e'; g.beginPath(); g.moveTo(cxp - 1.5, top - 2); g.lineTo(cxp + 1.5, top - 2); g.lineTo(cxp, top - 9); g.fill();
  }
  function pine(g, w, h, seed) { // pi roig: orange trunk, umbrella clumps
    const r = rng(seed), base = h - 12, cxp = w / 2;
    g.strokeStyle = '#3d2a24'; g.lineWidth = 7; g.beginPath(); g.moveTo(cxp, base); g.quadraticCurveTo(cxp - 4, base - 40, cxp + 2, base - 70); g.stroke();
    g.strokeStyle = '#c8714a'; g.lineWidth = 4.4; g.beginPath(); g.moveTo(cxp - 0.5, base); g.quadraticCurveTo(cxp - 4.5, base - 40, cxp + 1.5, base - 70); g.stroke();
    const clumps = [[0, -86, 30, 16], [-16, -70, 20, 11], [18, -66, 18, 10], [2, -104, 22, 12]];
    for (const [pass, cols, gr] of [[0, ['#123432'], 2.5], [1, ['#245b4b', '#2b6450'], 0], [2, ['#4f8a5c', '#78ac62', '#3f7a55'], 0]]) for (const [dx, dy, rx, ry] of clumps) {
      if (pass === 2) { dabs(g, r, cxp + dx - rx * 0.3, base + dy - ry * 0.35, rx * 0.6, ry * 0.5, 14, cols, 3.2); continue; }
      g.fillStyle = cols[(r() * cols.length) | 0];
      g.beginPath(); g.ellipse(cxp + dx, base + dy, rx + gr, ry + gr, 0, 0, 7); g.fill();
      if (pass === 1) dabs(g, r, cxp + dx + rx * 0.2, base + dy + ry * 0.3, rx * 0.7, ry * 0.5, 10, ['#1a4542', '#1f4a55'], 3);
    }
  }
  function broad(g, w, h, seed, poplar) {
    const r = rng(seed), base = h - 12, cxp = w / 2;
    g.strokeStyle = '#5e4a44'; g.lineWidth = 5.5; g.beginPath(); g.moveTo(cxp, base); g.lineTo(cxp + 1, base - (poplar ? 30 : 40)); g.stroke();
    g.strokeStyle = '#8d7a70'; g.lineWidth = 2.6; g.beginPath(); g.moveTo(cxp - 1, base); g.lineTo(cxp, base - (poplar ? 30 : 40)); g.stroke();
    const top = poplar ? 10 : 30, rx = poplar ? w * 0.2 : w * 0.38, cyp = poplar ? mix(base - 24, top, 0.5) : base - 66, ry = poplar ? (base - 24 - top) / 2 : 36;
    const lobes = [];
    for (let i = 0; i < 16; i++) { const a = r() * 7, d = Math.sqrt(r()) * 0.75; lobes.push([cxp + Math.cos(a) * rx * d, cyp + Math.sin(a) * ry * d, rx * (0.35 + r() * 0.2), ry * (poplar ? 0.22 : 0.35) + r() * 4]); }
    g.fillStyle = '#1d4a3c'; for (const [x, y, a, b] of lobes) { g.beginPath(); g.ellipse(x, y, a + 2.5, b + 2.5, 0, 0, 7); g.fill(); }
    g.fillStyle = poplar ? '#5f9a4e' : '#3f7f4a'; for (const [x, y, a, b] of lobes) { g.beginPath(); g.ellipse(x, y, a, b, 0, 0, 7); g.fill(); }
    g.fillStyle = poplar ? '#86b85a' : '#5fae5a'; for (const [x, y, a, b] of lobes) { if (x > cxp + rx * 0.2) continue; g.beginPath(); g.ellipse(x - a * 0.2, y - b * 0.25, a * 0.75, b * 0.7, 0, 0, 7); g.fill(); }
    dabs(g, r, cxp - rx * 0.3, cyp - ry * 0.25, rx * 0.55, ry * 0.5, 30, poplar ? ['#b8d66a', '#a6cc62', '#d3e27a'] : ['#8fc65a', '#a7d168', '#b8d66a'], 3.4);
    dabs(g, r, cxp + rx * 0.35, cyp + ry * 0.25, rx * 0.45, ry * 0.45, 18, ['#2f6b4f', '#2c5d5a'], 3.2);
  }
  for (let i = 0; i < 4; i++) cell(`fir_${i}`, 72, 132, 5.6 + (i % 2) * 0.8, 0.5, 1 - 12 / 132, (g, w, h) => fir(g, w, h, 100 + i * 7, i % 2 === 1));
  for (let i = 0; i < 2; i++) cell(`pine_${i}`, 96, 132, 6.0, 0.5, 1 - 12 / 132, (g, w, h) => pine(g, w, h, 200 + i * 13));
  for (let i = 0; i < 3; i++) cell(`broad_${i}`, 104, 120, 5.0, 0.5, 1 - 12 / 120, (g, w, h) => broad(g, w, h, 300 + i * 17, false));
  for (let i = 0; i < 2; i++) cell(`poplar_${i}`, 60, 132, 6.2, 0.5, 1 - 12 / 132, (g, w, h) => broad(g, w, h, 400 + i * 19, true));

  // ---------------------------------------------------------------- buildings
  function stoneWall(g, r, x, y, w, h, lit) {
    g.fillStyle = lit ? '#e6d6b4' : '#a99db4'; g.fillRect(x, y, w, h);
    for (let i = 0; i < w * h / 26; i++) {
      const sx = x + r() * w, sy = y + r() * h;
      g.fillStyle = lit ? ['#d4c09c', '#efe2c4', '#cbb898', '#dccaa6'][(r() * 4) | 0] : ['#958aa5', '#b6abbe', '#8d8299'][(r() * 3) | 0];
      g.beginPath(); g.ellipse(sx, sy, 2 + r() * 2.5, 1.3 + r() * 1.2, 0, 0, 7); g.fill();
    }
  }
  function house(g, w, h, seed, opt) {
    const r = rng(seed), base = h - 12;
    const fw = opt.fw, sw = opt.sw, wh = opt.wh, rh = opt.rh; // front width, side depth (drawn), wall height, roof height
    const x0 = (w - fw - sw) / 2;
    const line = '#3b2a2e';
    // side wall (east, shade)
    g.fillStyle = line; g.beginPath(); g.moveTo(x0 + fw, base); g.lineTo(x0 + fw + sw, base - sw * 0.5); g.lineTo(x0 + fw + sw, base - sw * 0.5 - wh); g.lineTo(x0 + fw, base - wh); g.closePath(); g.fill();
    g.save(); g.beginPath(); g.moveTo(x0 + fw + 1, base - 1); g.lineTo(x0 + fw + sw - 1, base - sw * 0.5 - 1); g.lineTo(x0 + fw + sw - 1, base - sw * 0.5 - wh + 1); g.lineTo(x0 + fw + 1, base - wh + 1); g.closePath(); g.clip();
    stoneWall(g, r, x0 + fw, base - wh - sw, sw, wh + sw, false); g.restore();
    // front wall (south, lit)
    g.fillStyle = line; g.fillRect(x0 - 1.5, base - wh - 1, fw + 3, wh + 2);
    stoneWall(g, r, x0, base - wh, fw, wh, true);
    // windows & door
    const winCol = '#2d2633', shutter = opt.shutter;
    const nwin = Math.max(1, Math.round(fw / 22));
    for (let i = 0; i < nwin; i++) {
      const wx = x0 + (fw / (nwin + 1)) * (i + 1) - 3.5, wy = base - wh + wh * 0.22;
      g.fillStyle = winCol; g.fillRect(wx, wy, 7, 9);
      g.fillStyle = shutter; g.fillRect(wx - 3.5, wy, 3, 9); g.fillRect(wx + 7.5, wy, 3, 9);
      g.fillStyle = '#efe2c4'; g.fillRect(wx - 1, wy - 2, 9, 1.6);
      if (wh > 30 && i !== Math.floor(nwin / 2)) { g.fillStyle = winCol; g.fillRect(wx, wy + wh * 0.42, 7, 8); }
    }
    if (opt.door) { const dx = x0 + fw * 0.5 - 5; g.fillStyle = '#5a3a2a'; g.beginPath(); g.moveTo(dx, base); g.lineTo(dx, base - 15); g.arc(dx + 5, base - 15, 5, Math.PI, 0); g.lineTo(dx + 10, base); g.fill(); g.fillStyle = '#7a5038'; g.fillRect(dx + 1.5, base - 14, 2, 14); }
    if (opt.balcony) { g.fillStyle = '#6b4a34'; g.fillRect(x0 + 2, base - wh * 0.55, fw - 4, 3); for (let i = x0 + 4; i < x0 + fw - 3; i += 4) g.fillRect(i, base - wh * 0.55 - 8, 1.6, 8); g.fillRect(x0 + 2, base - wh * 0.55 - 9, fw - 4, 2); }
    // roof: gable along the front (eaves at front), seen from the south
    const ov = 5, ry0 = base - wh, rcol = opt.roof;
    g.fillStyle = line;
    g.beginPath(); g.moveTo(x0 - ov - 1.5, ry0 + 2); g.lineTo(x0 + fw + ov + 1.5, ry0 + 2); g.lineTo(x0 + fw + sw + ov * 0.5, ry0 - sw * 0.5 - rh * 0.25); g.lineTo(x0 + fw + sw * 0.5 + ov * 0.2, ry0 - rh - 1.5); g.lineTo(x0 + sw * 0.5 - ov * 0.2 - 1, ry0 - rh - 1.5); g.closePath(); g.fill();
    // front slope (lit, tiles)
    g.save(); g.beginPath(); g.moveTo(x0 - ov, ry0 + 0.5); g.lineTo(x0 + fw + ov, ry0 + 0.5); g.lineTo(x0 + fw + sw * 0.5, ry0 - rh); g.lineTo(x0 + sw * 0.5, ry0 - rh); g.closePath(); g.clip();
    g.fillStyle = rcol[0]; g.fillRect(x0 - ov, ry0 - rh, fw + 2 * ov + sw, rh + 2);
    for (let yy = ry0 - rh; yy < ry0 + 2; yy += 4) { g.fillStyle = rcol[1]; g.fillRect(x0 - ov, yy, fw + 2 * ov + sw, 1.2); }
    for (let i = 0; i < 40; i++) { g.fillStyle = r() < 0.5 ? rcol[2] : rcol[3]; g.fillRect(x0 - ov + r() * (fw + sw + ov), ry0 - rh + r() * rh, 3 + r() * 4, 1.6); }
    g.fillStyle = 'rgba(255,240,200,0.18)'; g.fillRect(x0 - ov, ry0 - rh, (fw + sw) * 0.35, rh + 2);
    g.restore();
    // side gable (shade)
    g.fillStyle = rcol[4]; g.beginPath(); g.moveTo(x0 + fw + ov - 0.5, ry0 + 0.5); g.lineTo(x0 + fw + sw + ov * 0.4, ry0 - sw * 0.5 - rh * 0.25); g.lineTo(x0 + fw + sw * 0.5, ry0 - rh); g.closePath(); g.fill();
    if (opt.chimney) {
      const chx = x0 + fw * 0.7; g.fillStyle = line; g.fillRect(chx - 1, ry0 - rh - 11, 9, 13); stoneWall(g, r, chx, ry0 - rh - 10, 7, 11, true);
      g.fillStyle = '#4a4050'; g.fillRect(chx - 1.5, ry0 - rh - 13, 10, 3);
    }
  }
  function church(g, w, h, seed) {
    const r = rng(seed), base = h - 12;
    house(g, w, h, seed, { fw: 50, sw: 18, wh: 30, rh: 16, shutter: '#5a3a2a', roof: ['#c4523a', '#9b3d33', '#d8694a', '#b14836', '#7e3236'], door: true });
    // tower (left)
    const tx = 18, tw = 22, th = 74, line = '#3b2a2e';
    g.fillStyle = line; g.fillRect(tx - 1.5, base - th - 1, tw + 3, th + 1);
    stoneWall(g, r, tx, base - th, tw, th, true);
    g.fillStyle = '#a99db4'; g.fillRect(tx + tw, base - th, 6, th); stoneWall(g, r, tx + tw, base - th, 6, th, false);
    for (const yy of [base - th + 8, base - th + 26]) { g.fillStyle = '#2d2633'; g.beginPath(); g.moveTo(tx + 6, yy + 11); g.lineTo(tx + 6, yy + 4); g.arc(tx + 11, yy + 4, 5, Math.PI, 0); g.lineTo(tx + 16, yy + 11); g.fill(); }
    g.fillStyle = '#d6a43c'; g.beginPath(); g.arc(tx + 11, base - th + 17, 2.2, 0, 7); g.fill();
    g.fillStyle = line; g.beginPath(); g.moveTo(tx - 4, base - th + 1); g.lineTo(tx + tw / 2 + 3, base - th - 18); g.lineTo(tx + tw + 9, base - th + 1); g.fill();
    g.fillStyle = '#c4523a'; g.beginPath(); g.moveTo(tx - 2, base - th); g.lineTo(tx + tw / 2 + 3, base - th - 16); g.lineTo(tx + tw / 2 + 3, base - th); g.fill();
    g.fillStyle = '#8e3a3a'; g.beginPath(); g.moveTo(tx + tw / 2 + 3, base - th - 16); g.lineTo(tx + tw + 7, base - th); g.lineTo(tx + tw / 2 + 3, base - th); g.fill();
  }
  const ROOF = [['#c4523a', '#9b3d33', '#d8694a', '#b14836', '#7e3236'], ['#b8483a', '#8e3a33', '#cc5e45', '#a8463a', '#733036'], ['#cf6440', '#a34a36', '#e07a52', '#bf5a3e', '#82383a'], ['#5f6476', '#4a4e60', '#71768a', '#565b6e', '#3c3f50']];
  const HOUSES = [
    { fw: 40, sw: 22, wh: 26, rh: 16, shutter: '#4f6b54', roof: ROOF[0], door: true, chimney: true },
    { fw: 62, sw: 24, wh: 30, rh: 18, shutter: '#6a4630', roof: ROOF[1], door: true, balcony: true, chimney: true },
    { fw: 34, sw: 30, wh: 38, rh: 18, shutter: '#4f6b54', roof: ROOF[2], door: true },
    { fw: 52, sw: 26, wh: 24, rh: 15, shutter: '#6a4630', roof: ROOF[0], balcony: true },
    { fw: 44, sw: 22, wh: 28, rh: 16, shutter: '#56708a', roof: ROOF[3], door: true, chimney: true },
  ];
  HOUSES.forEach((o, i) => cell(`house_${i}`, 112, 104, 4.3, 0.42, 1 - 12 / 104, (g, w, h) => house(g, w, h, 500 + i, o)));
  cell('church', 112, 120, 5.6, 0.45, 1 - 12 / 120, (g, w, h) => church(g, w, h, 600));
  // shepherd's hut: dry stone, slate roof, chimney
  cell('hut', 104, 96, 5.2, 0.45, 1 - 12 / 96, (g, w, h) => house(g, w, h, 700, { fw: 38, sw: 22, wh: 20, rh: 14, shutter: '#6a4630', roof: ROOF[3], door: true, chimney: true }));
  // the shepherd: hat, cloak, crook
  cell('shepherd', 56, 104, 3.4, 0.45, 1 - 10 / 104, (g, w, h) => {
    const b = h - 10, x = w * 0.45, line = '#2a2026';
    g.lineCap = 'round';
    g.strokeStyle = line; g.lineWidth = 4; g.beginPath(); g.moveTo(x + 14, b); g.lineTo(x + 14, b - 66); g.arc(x + 9, b - 66, 5, 0, Math.PI, true); g.stroke();
    g.strokeStyle = '#a07a4a'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(x + 14, b); g.lineTo(x + 14, b - 66); g.arc(x + 9, b - 66, 5, 0, Math.PI, true); g.stroke();
    g.fillStyle = line; g.fillRect(x - 6, b - 22, 5, 22); g.fillRect(x + 1, b - 22, 5, 22);
    g.fillStyle = '#4a3a34'; g.fillRect(x - 5, b - 21, 3.5, 20); g.fillRect(x + 2, b - 21, 3.5, 20);
    g.fillStyle = line; g.beginPath(); g.moveTo(x - 13, b - 16); g.lineTo(x - 8, b - 52); g.lineTo(x + 8, b - 52); g.lineTo(x + 13, b - 16); g.closePath(); g.fill();
    g.fillStyle = '#7a5a8a'; g.beginPath(); g.moveTo(x - 11.5, b - 17.5); g.lineTo(x - 7, b - 50.5); g.lineTo(x + 7, b - 50.5); g.lineTo(x + 11.5, b - 17.5); g.closePath(); g.fill();
    g.fillStyle = '#9c7aa8'; g.beginPath(); g.moveTo(x - 11.5, b - 17.5); g.lineTo(x - 7, b - 50.5); g.lineTo(x - 1, b - 50.5); g.lineTo(x - 3, b - 17.5); g.closePath(); g.fill();
    g.fillStyle = '#e0b48e'; g.beginPath(); g.arc(x, b - 58, 6.5, 0, 7); g.fill();
    g.fillStyle = '#c99a78'; g.beginPath(); g.arc(x + 2, b - 57, 4.5, -1, 1.5); g.fill();
    g.fillStyle = line; g.beginPath(); g.ellipse(x, b - 63, 13, 3.6, 0, 0, 7); g.fill();
    g.fillStyle = '#5b4632'; g.beginPath(); g.ellipse(x, b - 63.5, 11.5, 2.6, 0, 0, 7); g.fill();
    g.fillStyle = '#5b4632'; g.beginPath(); g.ellipse(x, b - 67, 7, 5, 0, Math.PI, 0); g.fill();
    g.fillStyle = '#c4523a'; g.fillRect(x - 7, b - 66, 14, 1.8);
  });
  // cairn / pennant at the destination (a wooden pole with a red-and-cream flag)
  cell('flag', 56, 104, 3.6, 0.3, 1 - 10 / 104, (g, w, h) => {
    const b = h - 10, x = 16, r = rng(5);
    for (let i = 0; i < 9; i++) { g.fillStyle = ['#cfc3b0', '#a99db4', '#e6d6b4'][i % 3]; g.beginPath(); g.ellipse(x + (r() - 0.5) * 14, b - 3 - i * 2.4, 7 - i * 0.5, 3.4, 0, 0, 7); g.fill(); g.strokeStyle = '#4a4050'; g.lineWidth = 0.8; g.stroke(); }
    g.strokeStyle = '#3b2a2e'; g.lineWidth = 3.4; g.beginPath(); g.moveTo(x, b - 6); g.lineTo(x, b - 88); g.stroke();
    g.strokeStyle = '#a07a4a'; g.lineWidth = 1.8; g.beginPath(); g.moveTo(x, b - 6); g.lineTo(x, b - 88); g.stroke();
    g.fillStyle = '#3b2a2e'; g.beginPath(); g.moveTo(x + 1, b - 88); g.quadraticCurveTo(x + 18, b - 92, x + 34, b - 80); g.quadraticCurveTo(x + 18, b - 76, x + 1, b - 70); g.closePath(); g.fill();
    g.fillStyle = '#d4453a'; g.beginPath(); g.moveTo(x + 2, b - 86.5); g.quadraticCurveTo(x + 18, b - 90, x + 31, b - 80); g.quadraticCurveTo(x + 18, b - 77.5, x + 2, b - 71.5); g.closePath(); g.fill();
    g.fillStyle = '#ffe9a8'; g.beginPath(); g.moveTo(x + 2, b - 81); g.quadraticCurveTo(x + 16, b - 83, x + 26, b - 80); g.quadraticCurveTo(x + 16, b - 79, x + 2, b - 77); g.closePath(); g.fill();
  });
  // meadow details: shrubs, flowering broom (ginesta), boulders, wildflowers
  function bush(g, w, h, seed, broom) {
    const r = rng(seed), base = h - 8, cxp = w / 2;
    const lobes = []; for (let i = 0; i < 9; i++) lobes.push([cxp + (r() - 0.5) * w * 0.5, base - 10 - r() * 14, 7 + r() * 6]);
    g.fillStyle = '#1d4a3c'; for (const [x, y, s] of lobes) { g.beginPath(); g.arc(x, y, s + 2, 0, 7); g.fill(); }
    g.fillStyle = broom ? '#5f8f3e' : '#3f7f4a'; for (const [x, y, s] of lobes) { g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); }
    g.fillStyle = broom ? '#86ab4a' : '#5fae5a'; for (const [x, y, s] of lobes) { if (x > cxp + 4) continue; g.beginPath(); g.arc(x - s * 0.25, y - s * 0.3, s * 0.6, 0, 7); g.fill(); }
    if (broom) dabs(g, r, cxp - 2, base - 18, w * 0.3, 12, 60, ['#ffd83a', '#ffe36a', '#f2c21c', '#fff09a'], 2.4);
    else dabs(g, r, cxp - 4, base - 18, w * 0.22, 9, 14, ['#8fc65a', '#a7d168'], 2.6);
  }
  for (let i = 0; i < 2; i++) cell(`bush_${i}`, 56, 40, 1.5, 0.5, 1 - 8 / 40, (g, w, h) => bush(g, w, h, 800 + i, false));
  for (let i = 0; i < 2; i++) cell(`broom_${i}`, 56, 40, 1.5, 0.5, 1 - 8 / 40, (g, w, h) => bush(g, w, h, 810 + i, true));
  for (let i = 0; i < 2; i++) cell(`rock_${i}`, 56, 40, 1.3, 0.5, 1 - 8 / 40, (g, w, h) => {
    const r = rng(820 + i), b = h - 8, cxp = w / 2;
    g.fillStyle = '#4a4058'; g.beginPath(); g.ellipse(cxp, b - 9, 20, 12, 0, 0, 7); g.fill();
    g.fillStyle = '#a89cae'; g.beginPath(); g.ellipse(cxp, b - 9, 18.5, 10.5, 0, 0, 7); g.fill();
    g.fillStyle = '#d9cfc4'; g.beginPath(); g.ellipse(cxp - 4, b - 12, 13, 7, -0.2, 0, 7); g.fill();
    g.fillStyle = '#f0e8dc'; g.beginPath(); g.ellipse(cxp - 7, b - 14, 6, 3, -0.2, 0, 7); g.fill();
    dabs(g, r, cxp + 6, b - 7, 8, 3, 6, ['#8e8296', '#7e7290'], 2);
    if (i) { g.fillStyle = '#86ab4a'; g.beginPath(); g.ellipse(cxp + 12, b - 16, 6, 2.5, 0.3, 0, 7); g.fill(); }
  });
  for (let i = 0; i < 2; i++) cell(`flowers_${i}`, 48, 32, 0.9, 0.5, 1 - 6 / 32, (g, w, h) => {
    const r = rng(830 + i), cols = i ? ['#ffffff', '#fff6c8', '#f6d24a'] : ['#e58fb8', '#ffffff', '#b98ad8'];
    for (let k = 0; k < 16; k++) { const x = w / 2 + (r() - 0.5) * w * 0.7, y = h - 8 - r() * 14; g.strokeStyle = '#4f8a3c'; g.lineWidth = 1.2; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 2, h - 6); g.stroke(); g.fillStyle = cols[(r() * cols.length) | 0]; g.beginPath(); g.arc(x, y, 2.2 + r() * 1.2, 0, 7); g.fill(); }
  });
  // soft puffs (dust, smoke)
  const puff = (col) => (g, w, h) => {
    const r = rng(col.length * 31);
    for (let i = 0; i < 9; i++) {
      const x = w / 2 + (r() - 0.5) * w * 0.4, y = h / 2 + (r() - 0.5) * h * 0.35, rr = w * (0.16 + r() * 0.12);
      const gr = g.createRadialGradient(x - rr * 0.3, y - rr * 0.3, 0, x, y, rr);
      gr.addColorStop(0, col[0]); gr.addColorStop(0.6, col[1]); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill();
    }
  };
  cell('dust', 64, 64, 2.4, 0.5, 0.75, puff(['rgba(236,214,168,0.75)', 'rgba(214,188,140,0.45)']));
  cell('smoke', 64, 64, 2.6, 0.5, 0.6, puff(['rgba(250,248,250,0.85)', 'rgba(200,196,220,0.5)']));
  cell('sparkle', 32, 32, 0.9, 0.5, 0.5, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(0.3, 'rgba(255,230,150,0.6)'); gr.addColorStop(1, 'rgba(255,220,120,0)');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  return { canvas: cv, sprites };
}
