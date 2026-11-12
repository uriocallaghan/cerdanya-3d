// Procedural canvas paintings: the window view behind, the windowsill wood,
// the brass plaque and the particle atlas. Everything is generated here.

export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

// Gaussian-ish blur by progressive down/up sampling (works everywhere, no ctx.filter)
function softBlur(src, levels) {
  let cur = src; const chain = [src];
  for (let i = 0; i < levels; i++) { const n = canvas(Math.max(2, cur.width >> 1), Math.max(2, cur.height >> 1)); const g = n.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, n.width, n.height); chain.push(n); cur = n; }
  for (let i = levels - 1; i >= 0; i--) { const n = canvas(chain[i].width, chain[i].height); const g = n.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(cur, 0, 0, n.width, n.height); cur = n; }
  return cur;
}

function cloud(g, r, x, y, s) {
  // towering cumulus on its own layer: brilliant white tops, blue-lilac flat underside
  const W = Math.ceil(s * 3.2), H = Math.ceil(s * 2.0), L = canvas(W, H), q = L.getContext('2d');
  const ox = W / 2, oy = H * 0.86;
  const puffs = [];
  for (let i = 0; i < 30; i++) {
    const t = i / 30;
    puffs.push([ox + (r() - 0.5) * s * (1.5 - t * 0.95), oy - t * s * 1.15 - r() * s * 0.15, s * (0.2 + r() * 0.2) * (1 - t * 0.45)]);
  }
  for (let i = 0; i < 10; i++) puffs.push([ox + (i / 9 - 0.5) * s * 1.6, oy - s * 0.05, s * (0.16 + r() * 0.07)]);
  puffs.sort((a, b) => b[1] - a[1]);
  for (const [px, py, pr] of puffs) {
    const gr = q.createRadialGradient(px - pr * 0.35, py - pr * 0.4, pr * 0.05, px, py, pr);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.65, '#fefeff'); gr.addColorStop(1, '#eceaf6');
    q.fillStyle = gr; q.beginPath(); q.arc(px, py, pr, 0, Math.PI * 2); q.fill();
  }
  q.save(); q.globalCompositeOperation = 'source-atop';
  const sh = q.createLinearGradient(0, oy - s * 0.45, 0, oy + s * 0.1);
  sh.addColorStop(0, 'rgba(176,170,222,0)'); sh.addColorStop(1, 'rgba(165,160,216,0.5)');
  q.fillStyle = sh; q.fillRect(0, 0, W, H);
  const side = q.createLinearGradient(ox - s, 0, ox + s, 0);
  side.addColorStop(0, 'rgba(255,248,226,0.35)'); side.addColorStop(0.5, 'rgba(255,255,255,0)'); side.addColorStop(1, 'rgba(170,165,215,0.25)');
  q.fillStyle = side; q.fillRect(0, 0, W, H);
  q.restore();
  g.drawImage(L, x - ox, y - oy);
}

// The wall behind with a big window open onto a sunny pastoral valley (out of focus).
// Mapped onto a cylinder segment: u spans `arc` radians, v spans the wall height.
export function paintBackdrop(W = 2048, H = 1024) {
  const r = rng(7);
  const c = canvas(W, H), g = c.getContext('2d');
  // window aperture in canvas px
  const wx0 = W * 0.318, wx1 = W * 0.682, wy0 = H * 0.17, wy1 = H * 0.995; // wy1 = sill line (table)
  // ---- plaster wall
  const wall = g.createLinearGradient(0, 0, W, 0);
  wall.addColorStop(0, '#b9a58f'); wall.addColorStop(0.22, '#e3d3b8'); wall.addColorStop(0.33, '#f1e4c9');
  wall.addColorStop(0.67, '#ecdcc0'); wall.addColorStop(0.8, '#d7c3a5'); wall.addColorStop(1, '#a8927c');
  g.fillStyle = wall; g.fillRect(0, 0, W, H);
  const vg = g.createLinearGradient(0, 0, 0, H); vg.addColorStop(0, 'rgba(120,100,120,0.25)'); vg.addColorStop(0.5, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(120,90,70,0.15)');
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  // warm sun patch on the wall (from the side window)
  const sp = g.createRadialGradient(W * 0.22, H * 0.45, 10, W * 0.22, H * 0.45, W * 0.16);
  sp.addColorStop(0, 'rgba(255,236,190,0.55)'); sp.addColorStop(1, 'rgba(255,236,190,0)');
  g.fillStyle = sp; g.fillRect(0, 0, W, H);

  // ---- the view outside (painted sharp, then blurred: depth of field)
  const vw = 1024, vh = 768, v = canvas(vw, vh), q = v.getContext('2d');
  const sky = q.createLinearGradient(0, 0, 0, vh);
  sky.addColorStop(0, '#3a86dc'); sky.addColorStop(0.45, '#64a8ea'); sky.addColorStop(0.72, '#acd3f2'); sky.addColorStop(0.84, '#f6eedb'); sky.addColorStop(1, '#fbefd6');
  q.fillStyle = sky; q.fillRect(0, 0, vw, vh);
  cloud(q, r, vw * 0.22, vh * 0.66, vh * 0.34);
  cloud(q, r, vw * 0.68, vh * 0.62, vh * 0.46);
  cloud(q, r, vw * 0.94, vh * 0.72, vh * 0.2);
  cloud(q, r, vw * 0.04, vh * 0.74, vh * 0.16);
  // far mountains, blue and pale, snow on top
  const ridge = (y0, amp, col, seed, snow) => {
    const rr = rng(seed); q.fillStyle = col; q.beginPath(); q.moveTo(0, vh);
    let y = y0; const pts = [];
    for (let x = 0; x <= vw; x += 8) { y += (rr() - 0.5) * amp * 0.35 + (y0 - y) * 0.06; const yy = y - Math.sin(x * 0.006 + seed) * amp * 0.5 - Math.max(0, Math.sin(x * 0.013 + seed * 2)) * amp * 0.6; pts.push([x, yy]); q.lineTo(x, yy); }
    q.lineTo(vw, vh); q.closePath(); q.fill();
    if (snow) { q.fillStyle = 'rgba(248,248,255,0.85)'; for (const [x, yy] of pts) if (yy < y0 - amp * 0.55) { q.beginPath(); q.ellipse(x, yy + 6, 7, 10, 0, 0, Math.PI * 2); q.fill(); } }
  };
  ridge(vh * 0.80, 64, '#9fb4d8', 3, true);
  ridge(vh * 0.84, 34, '#87a6c6', 9, false);
  // green hills, sunlit
  const hill = (y0, amp, c0, c1, seed) => {
    const rr = rng(seed); const gr = q.createLinearGradient(0, y0 - amp, 0, vh); gr.addColorStop(0, c0); gr.addColorStop(1, c1);
    q.fillStyle = gr; q.beginPath(); q.moveTo(0, vh);
    for (let x = 0; x <= vw; x += 16) q.lineTo(x, y0 - Math.sin(x * 0.004 + seed) * amp - Math.sin(x * 0.011 + seed * 3) * amp * 0.3 - rr() * 3);
    q.lineTo(vw, vh); q.closePath(); q.fill();
  };
  hill(vh * 0.865, 20, '#9fc86a', '#6fa857', 1);
  // fir clumps on the hills
  for (let i = 0; i < 70; i++) {
    const x = r() * vw, y = vh * (0.865 + r() * 0.05), s = 5 + r() * 9;
    q.fillStyle = r() < 0.5 ? '#2f6b4f' : '#24594a'; q.beginPath(); q.moveTo(x, y - s * 2.2); q.lineTo(x - s * 0.7, y); q.lineTo(x + s * 0.7, y); q.fill();
  }
  hill(vh * 0.915, 16, '#b8d66a', '#8fc65a', 4);
  // a farmhouse with a red roof far away
  q.fillStyle = '#f3ead8'; q.fillRect(vw * 0.6, vh * 0.895, 26, 15); q.fillStyle = '#c4553d'; q.beginPath(); q.moveTo(vw * 0.6 - 4, vh * 0.895); q.lineTo(vw * 0.6 + 13, vh * 0.88); q.lineTo(vw * 0.6 + 30, vh * 0.895); q.fill();
  hill(vh * 0.965, 10, '#c5dc77', '#a5cd60', 6);
  // bokeh: sun glints in the foliage
  for (let i = 0; i < 26; i++) { const x = r() * vw, y = vh * (0.86 + r() * 0.13), s = 8 + r() * 20; const b = q.createRadialGradient(x, y, 0, x, y, s); b.addColorStop(0, 'rgba(255,250,215,0.55)'); b.addColorStop(0.7, 'rgba(255,245,200,0.35)'); b.addColorStop(1, 'rgba(255,245,200,0)'); q.fillStyle = b; q.beginPath(); q.arc(x, y, s, 0, 7); q.fill(); }
  const view = softBlur(v, 3);
  g.drawImage(view, wx0, wy0, wx1 - wx0, wy1 - wy0);
  // glass sheen
  const sheen = g.createLinearGradient(wx0, wy0, wx1, wy1); sheen.addColorStop(0, 'rgba(255,255,255,0.10)'); sheen.addColorStop(0.5, 'rgba(255,255,255,0)'); sheen.addColorStop(1, 'rgba(255,250,235,0.08)');
  g.fillStyle = sheen; g.fillRect(wx0, wy0, wx1 - wx0, wy1 - wy0);

  // ---- window frame (cream painted wood), slightly soft
  const f = canvas(W >> 1, H >> 1), fg = f.getContext('2d'); const s = 0.5;
  const fw = 34 * s, mw = 20 * s;
  fg.fillStyle = '#f4ecdc';
  const X0 = wx0 * s, X1 = wx1 * s, Y0 = wy0 * s, Y1 = wy1 * s, XM = (X0 + X1) / 2, YM = Y0 + (Y1 - Y0) * 0.38;
  fg.fillRect(X0 - fw, Y0 - fw, X1 - X0 + 2 * fw, fw); fg.fillRect(X0 - fw, Y0 - fw, fw, Y1 - Y0 + fw);
  fg.fillRect(X1, Y0 - fw, fw, Y1 - Y0 + fw); fg.fillRect(XM - mw / 2, Y0, mw, YM - Y0); fg.fillRect(X0, YM - mw / 2, X1 - X0, mw);
  fg.fillRect(X0, Y1 - mw * 0.8, X1 - X0, mw * 0.8);
  // shading of the frame: sunlit left faces, lilac shade on the right
  fg.fillStyle = 'rgba(150,130,170,0.35)'; fg.fillRect(X1, Y0 - fw, fw * 0.45, Y1 - Y0 + fw); fg.fillRect(XM + mw * 0.15, Y0, mw * 0.35, YM - Y0); fg.fillRect(X0, YM + mw * 0.15, X1 - X0, mw * 0.35);
  fg.fillStyle = 'rgba(255,248,225,0.6)'; fg.fillRect(X0 - fw, Y0 - fw, fw * 0.3, Y1 - Y0 + fw);
  // reveal (wall thickness) around the frame
  fg.strokeStyle = 'rgba(140,110,90,0.25)'; fg.lineWidth = 6; fg.strokeRect(X0 - fw - 3, Y0 - fw - 3, X1 - X0 + 2 * fw + 6, Y1 - Y0 + fw + 6);
  g.drawImage(softBlur(f, 1), 0, 0, W, H);

  // ---- a potted geranium silhouette on the left of the sill (out of focus), and a curtain on the right
  const p = canvas(W >> 2, H >> 2), pg = p.getContext('2d'); const k = 0.25;
  pg.fillStyle = '#b8623d'; pg.beginPath(); pg.moveTo(W * 0.27 * k, H * 0.86 * k); pg.lineTo(W * 0.255 * k, H * 0.74 * k); pg.lineTo(W * 0.315 * k, H * 0.74 * k); pg.lineTo(W * 0.30 * k, H * 0.86 * k); pg.fill();
  for (let i = 0; i < 40; i++) { pg.fillStyle = r() < 0.7 ? (r() < 0.5 ? '#3f7d4a' : '#5c9a52') : '#e0485a'; pg.beginPath(); pg.arc((W * 0.285 + (r() - 0.5) * W * 0.07) * k, (H * 0.68 + (r() - 0.6) * H * 0.12) * k, (6 + r() * 10) * k * 2, 0, 7); pg.fill(); }
  const cur = pg.createLinearGradient(W * 0.67 * k, 0, W * 0.76 * k, 0); cur.addColorStop(0, 'rgba(250,244,232,0.0)'); cur.addColorStop(0.25, 'rgba(250,244,232,0.85)'); cur.addColorStop(1, 'rgba(232,220,205,0.9)');
  pg.fillStyle = cur; pg.beginPath(); pg.moveTo(W * 0.672 * k, 0); pg.bezierCurveTo(W * 0.69 * k, H * 0.3 * k, W * 0.66 * k, H * 0.6 * k, W * 0.70 * k, H * 0.87 * k); pg.lineTo(W * 0.78 * k, H * 0.87 * k); pg.lineTo(W * 0.78 * k, 0); pg.fill();
  pg.strokeStyle = 'rgba(200,185,170,0.5)'; pg.lineWidth = 3; for (let i = 0; i < 6; i++) { pg.beginPath(); pg.moveTo((W * 0.69 + i * 14) * k, 0); pg.bezierCurveTo((W * 0.70 + i * 14) * k, H * 0.4 * k, (W * 0.68 + i * 14) * k, H * 0.6 * k, (W * 0.71 + i * 14) * k, H * 0.87 * k); pg.stroke(); }
  g.drawImage(softBlur(p, 2), 0, 0, W, H);
  // paper/plaster grain
  const id = g.getImageData(0, 0, W, H), d = id.data; const rr = rng(3);
  for (let i = 0; i < d.length; i += 4) { const n = (rr() - 0.5) * 7; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(id, 0, 0);
  return c;
}

// Honey-coloured windowsill planks (grain along u)
export function paintWood(W = 1024, H = 512, tone = 'sill') {
  const r = rng(tone === 'sill' ? 11 : 23);
  const c = canvas(W, H), g = c.getContext('2d');
  const base = tone === 'sill' ? [196, 146, 92] : [120, 66, 36];
  const dark = tone === 'sill' ? [158, 106, 62] : [82, 42, 22];
  const id = g.createImageData(W, H), d = id.data;
  const planks = tone === 'sill' ? 4 : 1;
  for (let y = 0; y < H; y++) {
    const pk = Math.floor((y / H) * planks), py = (y / H) * planks - pk;
    const pr = rng(pk * 31 + 5); const off = pr() * 100, warp = 0.4 + pr() * 0.8, tint = (pr() - 0.5) * 18;
    for (let x = 0; x < W; x++) {
      const u = x / W, w = Math.sin(u * 6.283 * 2 + off) * warp * 0.08 + Math.sin(u * 6.283 * 5 + off * 2) * 0.02;
      const ring = Math.sin((py + w) * 70 + Math.sin(u * 6.283 * 3 + off) * 2.5);
      const fine = Math.sin((py + w * 1.3) * 260 + u * 3) * 0.5;
      let t = 0.5 + 0.35 * ring + 0.15 * fine; t = Math.max(0, Math.min(1, t));
      t = Math.pow(t, 3);
      const o = (y * W + x) * 4;
      d[o] = base[0] + (dark[0] - base[0]) * t + tint; d[o + 1] = base[1] + (dark[1] - base[1]) * t + tint * 0.7; d[o + 2] = base[2] + (dark[2] - base[2]) * t + tint * 0.4; d[o + 3] = 255;
      if (planks > 1 && (py < 0.012 || py > 0.988)) { d[o] *= 0.62; d[o + 1] *= 0.58; d[o + 2] *= 0.58; }
    }
  }
  g.putImageData(id, 0, 0);
  // a few knots
  for (let i = 0; i < (tone === 'sill' ? 5 : 2); i++) { const x = r() * W, y = r() * H, s = 6 + r() * 10; const k = g.createRadialGradient(x, y, 0, x, y, s * 2); k.addColorStop(0, 'rgba(90,50,25,0.6)'); k.addColorStop(0.4, 'rgba(110,65,35,0.3)'); k.addColorStop(1, 'rgba(110,65,35,0)'); g.fillStyle = k; g.beginPath(); g.ellipse(x, y, s * 3, s, 0, 0, 7); g.fill(); }
  return c;
}

// Brass plaque with engraved letters
export function paintPlaque(text = 'LA CERDANYA', W = 1024, H = 192) {
  const c = canvas(W, H), g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 0, H);
  gr.addColorStop(0, '#f6e3a0'); gr.addColorStop(0.22, '#e2bf63'); gr.addColorStop(0.55, '#b8892f'); gr.addColorStop(0.8, '#d9b45a'); gr.addColorStop(1, '#8c6522');
  const rr = 26; g.fillStyle = gr; g.beginPath(); g.roundRect(4, 4, W - 8, H - 8, rr); g.fill();
  // brushed lines
  const r = rng(5); for (let i = 0; i < 400; i++) { g.strokeStyle = `rgba(${r() < 0.5 ? '255,245,210' : '120,80,20'},${0.05 + r() * 0.06})`; g.lineWidth = 1; const y = r() * H; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + (r() - 0.5) * 4); g.stroke(); }
  // bevel
  g.lineWidth = 6; g.strokeStyle = 'rgba(255,240,190,0.75)'; g.beginPath(); g.roundRect(9, 9, W - 18, H - 18, rr - 6); g.stroke();
  g.lineWidth = 3; g.strokeStyle = 'rgba(110,75,20,0.6)'; g.beginPath(); g.roundRect(18, 18, W - 36, H - 36, rr - 12); g.stroke();
  // engraved text: dark recess + light lower lip
  g.font = '600 92px "Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  if ('letterSpacing' in g) g.letterSpacing = '14px';
  g.fillStyle = 'rgba(255,240,190,0.85)'; g.fillText(text, W / 2 + 2, H / 2 + 6);
  g.fillStyle = '#4a3110'; g.fillText(text, W / 2, H / 2 + 3);
  // screws
  for (const x of [52, W - 52]) { const s = g.createRadialGradient(x - 4, H / 2 - 4, 1, x, H / 2, 16); s.addColorStop(0, '#fff3c4'); s.addColorStop(0.6, '#b8892f'); s.addColorStop(1, '#6b4a14'); g.fillStyle = s; g.beginPath(); g.arc(x, H / 2, 15, 0, 7); g.fill(); g.strokeStyle = 'rgba(70,45,10,0.8)'; g.lineWidth = 3; g.beginPath(); g.moveTo(x - 10, H / 2 + 4); g.lineTo(x + 10, H / 2 - 4); g.stroke(); }
  return c;
}

// Particle atlas, 4×2 cells: 0 flake, 1 sparkle, 2 cherry petal, 3 small flower, 4 leaf, 5 round petal
export function paintAtlas(S = 128) {
  const c = canvas(S * 4, S * 2), g = c.getContext('2d');
  const cell = (i) => [(i % 4) * S, Math.floor(i / 4) * S];
  // 0 flake: a soft solid tuft of snow
  { const [x, y] = cell(0); const cx = x + S / 2, cy = y + S / 2;
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, S * 0.46); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,1)'); gr.addColorStop(0.72, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, S * 0.46, 0, 7); g.fill(); }
  // 1 sparkle: four-point star with glow
  { const [x, y] = cell(1); const cx = x + S / 2, cy = y + S / 2;
    const gr = g.createRadialGradient(cx, cy, 0, cx, cy, S * 0.5); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.15, 'rgba(255,255,255,0.8)'); gr.addColorStop(0.4, 'rgba(255,255,255,0.15)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(x, y, S, S);
    g.fillStyle = '#fff'; g.beginPath(); for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4, rr = k % 2 ? S * 0.07 : S * 0.48; g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } g.fill(); }
  // 2 cherry petal: rounded with a notch, darker at the base
  { const [x, y] = cell(2); const cx = x + S / 2, cy = y + S / 2;
    g.save(); g.translate(cx, cy);
    const gr = g.createLinearGradient(0, S * 0.42, 0, -S * 0.42); gr.addColorStop(0, 'rgb(205,205,205)'); gr.addColorStop(0.5, 'rgb(250,250,250)'); gr.addColorStop(1, 'rgb(255,255,255)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, S * 0.44);
    g.bezierCurveTo(S * 0.42, S * 0.2, S * 0.40, -S * 0.36, S * 0.12, -S * 0.42); g.lineTo(0, -S * 0.30); g.lineTo(-S * 0.12, -S * 0.42);
    g.bezierCurveTo(-S * 0.40, -S * 0.36, -S * 0.42, S * 0.2, 0, S * 0.44); g.fill();
    g.strokeStyle = 'rgba(180,180,180,0.35)'; g.lineWidth = S * 0.012; for (const a of [-0.25, 0, 0.25]) { g.beginPath(); g.moveTo(0, S * 0.4); g.quadraticCurveTo(a * S * 0.6, 0, a * S * 0.8, -S * 0.3); g.stroke(); }
    g.restore(); }
  // 3 small five-petal flower
  { const [x, y] = cell(3); const cx = x + S / 2, cy = y + S / 2;
    for (let k = 0; k < 5; k++) { const a = (k * Math.PI * 2) / 5 - Math.PI / 2; g.fillStyle = 'rgb(250,250,250)'; g.beginPath(); g.ellipse(cx + Math.cos(a) * S * 0.2, cy + Math.sin(a) * S * 0.2, S * 0.2, S * 0.13, a, 0, 7); g.fill(); }
    g.fillStyle = 'rgb(140,140,140)'; g.beginPath(); g.arc(cx, cy, S * 0.09, 0, 7); g.fill(); }
  // 4 leaf (birch / poplar): pointed oval, midrib and veins
  { const [x, y] = cell(4); const cx = x + S / 2, cy = y + S / 2;
    g.save(); g.translate(cx, cy);
    const gr = g.createLinearGradient(-S * 0.3, 0, S * 0.3, 0); gr.addColorStop(0, 'rgb(225,225,225)'); gr.addColorStop(0.5, 'rgb(255,255,255)'); gr.addColorStop(1, 'rgb(215,215,215)');
    g.fillStyle = gr; g.beginPath(); g.moveTo(0, -S * 0.46); g.bezierCurveTo(S * 0.36, -S * 0.2, S * 0.3, S * 0.25, 0, S * 0.38); g.bezierCurveTo(-S * 0.3, S * 0.25, -S * 0.36, -S * 0.2, 0, -S * 0.46); g.fill();
    g.strokeStyle = 'rgba(150,150,150,0.75)'; g.lineWidth = S * 0.025; g.beginPath(); g.moveTo(0, -S * 0.4); g.lineTo(0, S * 0.46); g.stroke();
    g.lineWidth = S * 0.012; for (let k = -3; k <= 3; k++) { if (!k) continue; const yy = k * S * 0.08; g.beginPath(); g.moveTo(0, yy + S * 0.04); g.lineTo(Math.sign(k) * S * 0.2, yy - S * 0.06); g.moveTo(0, yy + S * 0.04); g.lineTo(-Math.sign(k) * S * 0.2, yy - S * 0.06); g.stroke(); }
    g.restore(); }
  // 5 round petal (meadow flowers)
  { const [x, y] = cell(5); const cx = x + S / 2, cy = y + S / 2;
    const gr = g.createRadialGradient(cx, cy + S * 0.3, 0, cx, cy, S * 0.4); gr.addColorStop(0, 'rgb(215,215,215)'); gr.addColorStop(1, 'rgb(255,255,255)');
    g.fillStyle = gr; g.beginPath(); g.ellipse(cx, cy, S * 0.28, S * 0.4, 0, 0, 7); g.fill(); }
  return c;
}
