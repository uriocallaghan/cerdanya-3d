// «Multiplà» — glass sheets painted at load time (they depend on the screen's shape):
// the overhanging fir branches + wildflowers, the drifting mist and the towering cumulus.
// Each returns a canvas; the caller uploads it as a premultiplied texture.

export function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const rgba = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;

// ---------------------------------------------------------------- cumulus
// Union of sphere caps rasterised into a height buffer → normals → soft-cel gouache light.
export function paintClouds(w, h, clouds, seed = 7) {
  const rnd = rng(seed);
  const hb = new Float32Array(w * h).fill(-1); // cap height (px) — smooth union of the caps
  const acc = new Float64Array(w * h); const KS = 1 / 9; // smooth-max softness (px)
  const base = new Float32Array(w * h); // flat-bottom shading factor
  const sphere = (cx, cy, r, baseY) => {
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(w - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(h - 1, Math.ceil(Math.min(cy + r, baseY)));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x - cx, dy = y - cy, d2 = r * r - dx * dx - dy * dy; if (d2 <= 0) continue;
      const z = Math.sqrt(d2) + r * 0.35; const i = y * w + x;
      acc[i] += Math.exp(KS * z);
      if (z > hb[i]) { hb[i] = z; base[i] = Math.max(0, 1 - (baseY - y) / (r * 0.9)); }
    }
  };
  for (const c of clouds) {
    // c: { x, base, width, height } in canvas px — a towering cumulus grown as a cauliflower:
    // big core spheres, then generations of smaller puffs budding on the upper surface.
    const sp = [];
    const R = c.width * 0.13;
    // body: spheres packed densely inside a dome profile with a leaning turret → a solid mass
    const turretX = (rnd() - 0.3) * c.width * 0.18;
    const prof = (fx) => { const a = Math.max(0, 1 - fx * fx); const dome = Math.pow(a, 0.55) * 0.62; const tw = Math.exp(-((fx - turretX / (c.width / 2)) ** 2) / 0.09); return Math.max(dome, tw); };
    for (let k = 0; k < 70; k++) {
      const fx = rnd() * 2 - 1; const hmax = prof(fx) * c.height;
      const y = c.base - R * 0.4 - rnd() * Math.max(0, hmax - R * 0.9);
      const hy = (c.base - y) / c.height;
      sp.push({ x: c.x + fx * c.width * 0.5 * (1 - hy * 0.15), y, r: R * (0.7 + rnd() * 0.45) * (1 - hy * 0.3) });
    }
    const gens = [[26, 0.55], [44, 0.32]];
    for (const [n, f] of gens) {
      const cur = sp.length;
      for (let k = 0; k < n; k++) {
        // prefer high and outer parents
        let p = sp[(rnd() * cur) | 0]; for (let t = 0; t < 2; t++) { const q = sp[(rnd() * cur) | 0]; if (q.y - q.r < p.y - p.r) p = q; }
        const a = -Math.PI / 2 + (rnd() - 0.5) * Math.PI * 1.25;
        const r = R * f * (0.7 + rnd() * 0.6);
        sp.push({ x: p.x + Math.cos(a) * p.r * 0.86, y: p.y + Math.sin(a) * p.r * 0.86, r });
      }
    }
    for (const q of sp) sphere(q.x, q.y, q.r, c.base);
  }
  for (let i = 0; i < w * h; i++) if (hb[i] >= 0) hb[i] = Math.log(acc[i]) / KS;
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d'); const img = g.createImageData(w, h); const d = img.data;
  const L = [-0.55, -0.62, 0.56]; const ll = Math.hypot(...L); L[0] /= ll; L[1] /= ll; L[2] /= ll;
  const sm = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x; const z = hb[i]; if (z < 0) continue;
    const zl = hb[i - 1] < 0 ? z - 3 : hb[i - 1], zr = hb[i + 1] < 0 ? z - 3 : hb[i + 1];
    const zu = hb[i - w] < 0 ? z - 3 : hb[i - w], zd = hb[i + w] < 0 ? z - 3 : hb[i + w];
    let nx = (zl - zr) * 0.5, ny = (zu - zd) * 0.5, nz = 1; const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    const ndl = nx * L[0] + ny * L[1] + nz * L[2];
    let lit = sm(0.12, 0.42, ndl) * (1 - base[i] * 0.9);
    const rim = sm(0.5, 0.15, nz) * sm(0.1, 0.5, ndl);
    // shadow: blue-lilac; mid: pale; lit: warm white
    const sh = [140, 150, 208], mid = [214, 220, 242], li = [255, 252, 240];
    let r, gg, b;
    if (lit < 0.5) { const t = lit * 2; r = sh[0] + (mid[0] - sh[0]) * t; gg = sh[1] + (mid[1] - sh[1]) * t; b = sh[2] + (mid[2] - sh[2]) * t; }
    else { const t = (lit - 0.5) * 2; r = mid[0] + (li[0] - mid[0]) * t; gg = mid[1] + (li[1] - mid[1]) * t; b = mid[2] + (li[2] - mid[2]) * t; }
    r += rim * 12; gg += rim * 8; b -= rim * 10;
    // undersides fade toward horizon haze
    const a = Math.min(1, (z - Math.log(1) ) / 2.2);
    const o = i * 4; d[o] = r; d[o + 1] = gg; d[o + 2] = b; d[o + 3] = a * 255;
  }
  g.putImageData(img, 0, 0);
  // dry-brush texture: a few light strokes on the sunlit faces
  g.globalCompositeOperation = 'source-atop';
  for (let k = 0; k < 1400; k++) {
    const x = rnd() * w, y = rnd() * h; const i = (y | 0) * w + (x | 0); if (hb[i] < 0) continue;
    g.fillStyle = rnd() < 0.5 ? 'rgba(255,253,245,0.25)' : 'rgba(160,168,220,0.18)';
    g.beginPath(); g.ellipse(x, y, 3 + rnd() * 6, 1 + rnd() * 2, -0.3, 0, Math.PI * 2); g.fill();
  }
  g.globalCompositeOperation = 'source-over';
  return cv;
}

// ---------------------------------------------------------------- mist
export function paintMist(w, h, seed = 3) {
  const rnd = rng(seed);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  for (let k = 0; k < 46; k++) {
    const band = (k % 3) / 3; const x = rnd() * w, y = h * (0.18 + band * 0.62 + rnd() * 0.12), rx = w * (0.06 + rnd() * 0.16), ry = h * (0.02 + rnd() * 0.045);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    const a = 0.22 + rnd() * 0.3;
    gr.addColorStop(0, `rgba(250,250,255,${a})`); gr.addColorStop(0.6, `rgba(240,244,255,${a * 0.45})`); gr.addColorStop(1, 'rgba(235,240,255,0)');
    for (const dx of [0, -w, w]) { // tile horizontally
      g.save(); g.translate(x + dx, y); g.scale(rx, ry); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill(); g.restore();
    }
  }
  return cv;
}

// ---------------------------------------------------------------- foreground: fir branches + wildflowers
// frame: the visible rectangle at the start in canvas px {x0,y0,x1,y1}
export function paintBranches(w, h, frame, portrait, seed = 11) {
  const rnd = rng(seed);
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.lineCap = 'round'; g.lineJoin = 'round';
  const fw = frame.x1 - frame.x0, fh = frame.y1 - frame.y0;
  const S = portrait ? Math.max(fw * 0.9, Math.min(fw * 1.3, fh * 0.75)) : fw * 0.62;
  const dark = [22, 52, 58], mid = [34, 82, 66], lit = [96, 140, 80], rim = [236, 226, 150];
  // a fir bough: a gently drooping main twig with flat sprays of needles
  function bough(x, y, ang, len, depth, shade) {
    const pts = []; let cx = x, cy = y, a = ang;
    const steps = 26;
    for (let k = 0; k <= steps; k++) { pts.push([cx, cy, a]); const st = len / steps; cx += Math.cos(a) * st; cy += Math.sin(a) * st; a += (Math.PI / 2 - a) * 0.012 + (rnd() - 0.5) * 0.03; }
    // twig
    g.strokeStyle = rgba(48, 40, 46, 0.9); g.lineWidth = Math.max(1, len * 0.008 * (depth === 0 ? 1.4 : 0.8));
    g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (const p of pts) g.lineTo(p[0], p[1]); g.stroke();
    // needles along both sides, shorter towards the tip: a dark mass first, then needle texture
    for (let k = 1; k < pts.length; k++) {
      const [px, py] = pts[k]; const nl = len * (depth ? 0.13 : 0.1) * (1.15 - (k / steps) * 0.7);
      g.fillStyle = rgba(dark[0], dark[1], dark[2], 0.9); g.beginPath(); g.ellipse(px, py + nl * 0.15, nl * 0.95, nl * 0.62, pts[k][2], 0, Math.PI * 2); g.fill();
    }
    for (let k = 1; k < pts.length; k++) {
      const [px, py, pa] = pts[k]; const tFrac = k / steps; const nl = len * (depth ? 0.13 : 0.1) * (1.15 - tFrac * 0.7);
      for (const sd of [-1, 1]) {
        for (let m = 0; m < 7; m++) {
          const na = pa + sd * (0.7 + rnd() * 0.8) + (rnd() - 0.5) * 0.3;
          const ln = nl * (0.6 + rnd() * 0.5);
          const ox = px + Math.cos(pa) * (rnd() - 0.5) * nl * 0.6, oy = py + Math.sin(pa) * (rnd() - 0.5) * nl * 0.6;
          const ex = ox + Math.cos(na) * ln, ey = oy + Math.sin(na) * ln;
          const top = Math.sin(na) < -0.2; // needles pointing up catch the sun
          const c = shade > 0.5 ? (top && rnd() < 0.4 ? mid : dark) : top ? (rnd() < 0.65 ? lit : mid) : rnd() < 0.5 ? dark : mid;
          g.strokeStyle = rgba(c[0], c[1], c[2], 0.95); g.lineWidth = Math.max(1.1, ln * 0.085);
          g.beginPath(); g.moveTo(ox, oy); g.quadraticCurveTo((ox + ex) / 2, (oy + ey) / 2 + ln * 0.12, ex, ey); g.stroke();
          if (top && shade < 0.5 && rnd() < 0.22) { g.strokeStyle = rgba(rim[0], rim[1], rim[2], 0.85); g.lineWidth = Math.max(0.9, ln * 0.06); g.beginPath(); g.moveTo((ox + ex) / 2, (oy + ey) / 2); g.lineTo(ex, ey); g.stroke(); }
        }
      }
      if (depth < 1 && k % 4 === 2 && k < steps - 3) bough(px, py, pa + ((k / 4) % 2 ? -1 : 1) * (0.55 + rnd() * 0.3), len * (0.22 + rnd() * 0.12), depth + 1, shade);
    }
  }
  // left bough sweeping in from the upper-left corner, a second one darker behind it
  const yTop = frame.y0 - S * 0.06;
  bough(frame.x0 - S * 0.12, yTop + S * 0.16, -0.05, S * 0.62, 0, 1);
  bough(frame.x0 - S * 0.1, yTop + S * 0.04, 0.12, S * 0.78, 0, 0);
  if (portrait) bough(frame.x0 - S * 0.08, frame.y0 + fh * 0.2, 0.28, S * 0.3, 0, 0);
  // right bough from the upper-right
  g.save(); g.translate(frame.x1, 0); g.scale(-1, 1); g.translate(-frame.x0, 0);
  bough(frame.x0 - S * 0.12, yTop + S * (portrait ? 0.02 : 0.0), 0.18, S * (portrait ? 0.5 : 0.56), 0, 0);
  bough(frame.x0 - S * 0.14, yTop + S * 0.14, 0.32, S * 0.36, 0, 1);
  g.restore();
  // wildflowers and grass in the bottom corners
  const yb = frame.y1 + fh * 0.045;
  function tuft(x0, spread, hgt) {
    for (let k = 0; k < 220; k++) {
      const x = x0 + (rnd() - 0.5) * spread * (0.6 + rnd() * 0.4), hh = hgt * (0.3 + rnd() * 0.75) * (1 - Math.abs(x - x0) / spread * 0.6), lean = (rnd() - 0.5) * hh * 0.6;
      const c = rnd() < 0.5 ? mid : rnd() < 0.5 ? [70, 120, 70] : [120, 160, 80];
      g.strokeStyle = rgba(c[0], c[1], c[2], 0.95); g.lineWidth = Math.max(1, hgt * 0.011);
      g.beginPath(); g.moveTo(x, yb + hgt * 0.1); g.quadraticCurveTo(x + lean * 0.3, yb - hh * 0.5, x + lean, yb - hh); g.stroke();
    }
    const FL = [[255, 255, 245], [250, 214, 80], [126, 120, 230], [240, 170, 200], [255, 255, 245]];
    for (let k = 0; k < 26; k++) {
      const x = x0 + (rnd() - 0.5) * spread * 0.8, y = yb - hgt * (0.3 + rnd() * 0.6), r = hgt * (0.022 + rnd() * 0.02);
      const c = FL[(rnd() * FL.length) | 0];
      g.strokeStyle = rgba(70, 110, 66, 0.9); g.lineWidth = Math.max(1, hgt * 0.012); g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * r * 2, yb + hgt * 0.1); g.stroke();
      if (c[2] > 200 && c[0] < 200) { // gentian bells
        g.fillStyle = rgba(c[0], c[1], c[2]); g.beginPath(); g.ellipse(x, y, r * 0.7, r * 1.1, 0, 0, Math.PI * 2); g.fill();
      } else {
        g.fillStyle = rgba(c[0], c[1], c[2]);
        for (let p = 0; p < 7; p++) { const a = (p / 7) * Math.PI * 2; g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.9, y + Math.sin(a) * r * 0.5, r * 0.6, r * 0.3, a, 0, Math.PI * 2); g.fill(); }
        g.fillStyle = 'rgb(240,190,60)'; g.beginPath(); g.arc(x, y, r * 0.35, 0, Math.PI * 2); g.fill();
      }
    }
  }
  const th = Math.min(fh * 0.2, fw * 0.3);
  tuft(frame.x0 + fw * 0.06, Math.min(fw * 0.32, th * 1.6), th);
  tuft(frame.x1 - fw * 0.05, Math.min(fw * 0.28, th * 1.3), th * 0.8);
  return cv;
}
