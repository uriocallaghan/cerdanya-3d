// Teatret — Canvas 2D painters for the paper flats.
// Everything is painted at runtime: bold ink outlines, flat hand-coloured tints, hatched shading and the
// cream cutting margin that a paper-theatre sheet keeps around every piece.

export const INK = '#3b2838';
export const CREAM = '#fbf2dc';
export const SERIF = '"Bodoni 72", "Didot", "Iowan Old Style", "Palatino", Georgia, serif';

export function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function mk(w, h) { const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h); return c; }
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const mix2 = (a, b, k) => css(mix(hex(a), hex(b), k));
const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
export function shadeHex(h, k) { const c = hex(h); return css(k > 0 ? mix(c, [255, 250, 235], k) : mix(c, [40, 30, 70], -k)); }

// --- value noise ---
const NT = new Float32Array(256 * 256); { const r = rng(7); for (let i = 0; i < NT.length; i++) NT[i] = r(); }
export function noise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const i = (xi & 255), j = (yi & 255), i1 = (i + 1) & 255, j1 = (j + 1) & 255;
  const a = NT[j * 256 + i], b = NT[j * 256 + i1], c = NT[j1 * 256 + i], d = NT[j1 * 256 + i1];
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
const hash = (x, y) => { let h = (x * 374761393 + y * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };

// --- silhouette helpers: ink outline + cream cutting margin around whatever is painted on `src` ---
function silhouette(src, col) {
  const t = mk(src.width, src.height), g = t.getContext('2d');
  g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = col; g.fillRect(0, 0, t.width, t.height); return t;
}
export function cutout(src, { ink = 2.4, margin = 6, inkCol = INK, cream = CREAM } = {}) {
  const c = mk(src.width, src.height), g = c.getContext('2d');
  if (margin > 0) {
    const cr = silhouette(src, cream);
    for (const r of [margin, margin * 0.55]) for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2; g.drawImage(cr, Math.cos(a) * r, Math.sin(a) * r); }
    // a whisper of cardboard edge shadow under the margin
    g.globalCompositeOperation = 'destination-over'; g.globalAlpha = 0.25;
    const sh = silhouette(src, '#6b5a4a');
    for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2; g.drawImage(sh, Math.cos(a) * (margin + 1.2), Math.sin(a) * (margin + 1.2) + 1); }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
  }
  if (ink > 0) { const ik = silhouette(src, inkCol); for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; g.drawImage(ik, Math.cos(a) * ink, Math.sin(a) * ink); } }
  g.drawImage(src, 0, 0);
  return c;
}
// paper grain + a few fibres, only where already painted
export function paperize(c, amt = 0.07, seed = 1) {
  const g = c.getContext('2d'), r = rng(seed);
  const t = mk(c.width, c.height), tg = t.getContext('2d');
  const n = (c.width * c.height) / 90;
  for (let i = 0; i < n; i++) { tg.fillStyle = r() < 0.5 ? `rgba(80,50,30,${amt * r()})` : `rgba(255,250,235,${amt * 1.4 * r()})`; tg.fillRect(r() * c.width, r() * c.height, 1 + r() * 2, 1 + r() * 1.5); }
  tg.strokeStyle = `rgba(120,90,60,${amt * 0.6})`; tg.lineWidth = 0.6;
  for (let i = 0; i < n / 60; i++) { const x = r() * c.width, y = r() * c.height, a = r() * 6.28, l = 4 + r() * 10; tg.beginPath(); tg.moveTo(x, y); tg.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + r() * 3, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); tg.stroke(); }
  g.save(); g.globalCompositeOperation = 'source-atop'; g.drawImage(t, 0, 0); g.restore();
  return c;
}
// hatch the current clip region (call between save/clip/restore)
export function hatch(g, x0, y0, x1, y1, { gap = 5, angle = -0.9, col = 'rgba(60,50,120,0.35)', lw = 1 } = {}) {
  g.strokeStyle = col; g.lineWidth = lw; g.beginPath();
  const dx = Math.cos(angle), dy = Math.sin(angle), L = Math.hypot(x1 - x0, y1 - y0) + 10;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  for (let s = -L; s <= L; s += gap) { const px = cx - dy * s, py = cy + dx * s; g.moveTo(px - dx * L, py - dy * L); g.lineTo(px + dx * L, py + dy * L); }
  g.stroke();
}

// ---------------------------------------------------------------- moods & palettes
export const MOODS = {
  morning: { tint: [1, 1, 1], haze: '#d9e8f3', fog: [0.0, 0.13, 0.3, 0.5], ink: [59, 40, 56], hatch: [70, 70, 140], sky: ['#3f8fe0', '#8fc1ee', '#fdf0cf'], cloudLit: '#ffffff', cloudShade: '#b9b4e2', sun: 'sun' },
  noon: { tint: [1, 1, 0.98], haze: '#d6e6f5', fog: [0.0, 0.12, 0.28, 0.48], ink: [59, 40, 56], hatch: [70, 70, 140], sky: ['#3a88de', '#86bdf0', '#f6f2dc'], cloudLit: '#ffffff', cloudShade: '#b3b4e6', sun: null },
  afternoon: { tint: [1.03, 1.0, 0.93], haze: '#e8e0e2', fog: [0.0, 0.12, 0.3, 0.5], ink: [59, 40, 56], hatch: [80, 66, 140], sky: ['#3f86da', '#9cc6ee', '#fbe8c4'], cloudLit: '#fffaf0', cloudShade: '#c4b6e0', sun: null },
  golden: { tint: [1.05, 0.98, 0.88], haze: '#f2d3b4', fog: [0.0, 0.16, 0.34, 0.55], ink: [70, 40, 50], hatch: [110, 60, 120], sky: ['#4a7fd0', '#e7b9b8', '#ffdc9c'], cloudLit: '#fff0d0', cloudShade: '#d9a3b8', sun: 'low' },
  dusk: { tint: [0.68, 0.68, 0.92], haze: '#9f8fc4', fog: [0.0, 0.2, 0.4, 0.6], ink: [40, 28, 60], hatch: [40, 30, 90], sky: ['#26306b', '#7a5a9e', '#f3a58a'], cloudLit: '#ffc2a8', cloudShade: '#7b6aa8', sun: 'moonless', glow: true },
};
const PAL = {
  1: ['#c8de78', '#97c95e', '#62a85c'], // meadow
  2: null, // fields (patchwork below)
  3: ['#58a066', '#2f6b4f', '#1f5546'], // forest
  4: ['#e6dccf', '#c0b2b0', '#9285a6'], // rock
  5: ['#d8dc90', '#b4c47e', '#8ba287'], // alpine grass
  6: ['#ffffff', '#eef2ff', '#c3cdf0'], // snow
  7: ['#94ccf2', '#5ea6e0', '#4282c4'], // water
};
const FIELDS = [['#efd47e', '#dcbb64', '#b99c5a'], ['#d2e18c', '#acce68', '#83ac60'], ['#eac78c', '#d2a76c', '#ab8862'], ['#dbe59c', '#bad47c', '#8fb26a'], ['#c3dc74', '#9ccb60', '#73ac5c']];
const PALRGB = {}; for (const k in PAL) if (PAL[k]) PALRGB[k] = PAL[k].map(hex);
const FIELDRGB = FIELDS.map((f) => f.map(hex));

// ---------------------------------------------------------------- the real-view band flats
// lab: ImageData of the label map (R: class | 0x80 ridge, G: sun shade, B: distance in band, A: covered)
export function paintBand(lab, band, mood, places, opts) {
  const S = opts.scale ?? 1.5;
  const cols = lab.width, rows = lab.height, L = lab.data;
  const W = Math.round(cols * S), H = Math.round(rows * S);
  const c = mk(W, H), g = c.getContext('2d');
  const out = g.createImageData(W, H), O = out.data;
  const M = MOODS[mood], haze = hex(M.haze), fog0 = M.fog[band], fog1 = band === 3 ? 0.18 : 0.1;
  const hatchC = M.hatch, tint = M.tint;
  const top = new Float32Array(W).fill(-1);
  const nf = 0.07;
  for (let y = 0; y < H; y++) {
    const ly = y / S, lyi = Math.min(rows - 1, Math.round(ly));
    for (let x = 0; x < W; x++) {
      const lxi = Math.min(cols - 1, Math.round(x / S));
      const a = L[(lyi * cols + lxi) * 4 + 3];
      if (!a) continue;
      if (top[x] < 0) top[x] = y;
      const n1 = noise(x * nf, y * nf), n2 = noise(x * nf + 31.7, y * nf + 11.3);
      let jx = Math.round(x / S + (n1 - 0.5) * 2.2), jy = Math.round(ly + (n2 - 0.5) * 2.2);
      jx = jx < 0 ? 0 : jx >= cols ? cols - 1 : jx; jy = jy < 0 ? 0 : jy >= rows ? rows - 1 : jy;
      let li = (jy * cols + jx) * 4; if (!L[li + 3]) li = (lyi * cols + lxi) * 4;
      const cls = L[li] & 15, dist = L[li + 2] / 255;
      const sh = L[li + 1] / 255 + (noise(x * 0.21, y * 0.21) - 0.5) * 0.14;
      const tone = sh > 0.83 ? 0 : sh > 0.62 ? 1 : 2;
      let col;
      if (cls === 2) {
        const v = Math.floor(hash(Math.floor((jx + (L[li + 2] >> 4) * 13) / (band === 0 ? 34 : 46)), L[li + 2] >> 4) * FIELDRGB.length);
        col = FIELDRGB[v][Math.min(tone, 1)];
        if (band < 2 && (y + v * 3) % 5 === 0) col = mix(col, [120, 100, 60], 0.12);
      } else col = (PALRGB[cls] || PALRGB[1])[tone];
      // hatched shading instead of dark paint
      if (tone === 2 && ((x + y) % 6) < 1.6) col = mix(col, hatchC, 0.42);
      else if (tone === 1 && (cls === 4 || cls === 6) && (x % 5) < 1.2) col = mix(col, hatchC, 0.22);
      if (cls === 1 && band === 0 && hash(x, y) < 0.004) col = hash(y, x) < 0.5 ? [255, 250, 240] : [250, 210, 90];
      if (cls === 7 && hash(x >> 2, y) < 0.05) col = [240, 250, 255];
      // dusk alpenglow on the highest lit faces
      if (M.glow && band >= 2 && (cls === 6 || cls === 4) && tone === 0) col = mix(col, [255, 170, 150], 0.45);
      col = [col[0] * tint[0], col[1] * tint[1], col[2] * tint[2]];
      col = mix(col, haze, Math.min(0.8, fog0 + dist * fog1));
      const o = (y * W + x) * 4;
      O[o] = col[0]; O[o + 1] = col[1]; O[o + 2] = col[2]; O[o + 3] = 255;
    }
  }
  g.putImageData(out, 0, 0);
  const inkA = band === 3 ? 0.42 : band === 2 ? 0.55 : 0.7;
  const inkC = band >= 2 ? mix(M.ink, haze, band === 3 ? 0.45 : 0.25) : M.ink;
  // inner ridge lines (where a farther crest of the same band rises behind a nearer one)
  {
    const ed = []; for (let x = 0; x < cols; x++) ed.push([]);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (L[(y * cols + x) * 4] & 0x80) ed[x].push(y);
    g.strokeStyle = css(inkC, inkA * 0.85); g.lineWidth = band >= 2 ? 1.2 : 1.6; g.lineCap = 'round'; g.beginPath();
    for (let x = 0; x < cols - 1; x++) for (const y of ed[x]) {
      let best = null; for (const y2 of ed[x + 1]) if (Math.abs(y2 - y) < 7 && (best === null || Math.abs(y2 - y) < Math.abs(best - y))) best = y2;
      if (best !== null) { g.moveTo(x * S, y * S); g.lineTo((x + 1) * S, best * S); }
    }
    g.stroke();
  }
  // trees on forest (real forest cover), back to front
  if (band <= 2) {
    const sp = [11, 8, 5][band] * S / 1.5, th = [26, 15, 8][band] * S / 1.5;
    const r = rng(band * 101 + 7), trees = [];
    for (let y = 0; y < H; y += sp * 0.7) for (let x = 0; x < W; x += sp) {
      const tx = x + (r() - 0.5) * sp, ty = y + (r() - 0.5) * sp * 0.6;
      const lx = Math.round(tx / S), ly = Math.round(ty / S);
      if (lx < 0 || ly < 0 || lx >= cols || ly >= rows) continue;
      const i = (ly * cols + lx) * 4; if (!L[i + 3] || (L[i] & 15) !== 3) continue;
      if (ty < top[Math.round(tx)] + th * 0.5) continue;
      trees.push([tx, ty, th * (0.75 + r() * 0.5) * (0.7 + 0.3 * (ty / H)), r(), L[i + 1] / 255]);
    }
    trees.sort((a, b) => a[1] - b[1]);
    for (const [x, y, h, k, sh] of trees) {
      const dark = css(mix(mix(PALRGB[3][2].map((v, j) => v * tint[j]), haze, fog0), M.ink, 0.15));
      const mid = css(mix(PALRGB[3][1].map((v, j) => v * tint[j]), haze, fog0));
      const lit = css(mix(PALRGB[3][0].map((v, j) => v * tint[j]), haze, fog0 + (sh < 0.6 ? 0.1 : 0)));
      if (k < 0.82 || band > 0) fir(g, x, y, h, { dark, mid, lit, ink: css(inkC, inkA), lw: band === 0 ? 1.1 : 0.8 });
      else roundTree(g, x, y, h * 0.9, { dark, mid, lit, ink: css(inkC, inkA), lw: 1.1 });
    }
  }
  // villages painted where they really are (only if that spot is the visible surface)
  for (const p of places) {
    const X = (p.x / opts.picW + 0.5) * W, Y = H - p.y * opts.px * S;
    const lx = Math.round(X / S), ly = Math.round(Y / S);
    if (lx < 1 || ly < 1 || lx >= cols - 1 || ly >= rows - 1) continue;
    const i = (ly * cols + lx) * 4; if (!L[i + 3]) continue;
    const dn = (p.d - opts.near) / (opts.far - opts.near);
    if (Math.abs(L[i + 2] / 255 - dn) > 0.2) continue;
    village(g, X, Y, [16, 10, 6.5, 4.5][band] * S / 1.5, p, mood, rng(p.name.length * 31 + band));
  }
  // top silhouette: ink line, then the cream cutting margin behind it
  const path = new Path2D(); let started = false;
  for (let x = 0; x < W; x += 2) { const t = top[x]; if (t < 0) { started = false; continue; } if (!started) { path.moveTo(x, t); started = true; } else path.lineTo(x, t); }
  g.lineJoin = 'round'; g.lineCap = 'round';
  g.strokeStyle = css(inkC, Math.min(1, inkA + 0.2)); g.lineWidth = band >= 2 ? 2.2 : 3; g.stroke(path);
  g.globalCompositeOperation = 'destination-over';
  g.strokeStyle = band >= 2 ? css(mix(hex(CREAM), haze, 0.35)) : CREAM; g.lineWidth = band >= 2 ? 9 : 13; g.stroke(path);
  g.globalCompositeOperation = 'source-over';
  paperize(c, 0.06, band + 3);
  return c;
}

// ---------------------------------------------------------------- little painted things
export function fir(g, x, y, h, { dark, mid, lit, ink, lw = 1, slim = 0.42 }) {
  const w = h * slim;
  g.beginPath();
  g.moveTo(x, y - h);
  for (let t = 1; t <= 3; t++) { const yy = y - h + (h * 0.88 * t) / 3, ww = (w * t) / 3; g.lineTo(x + ww, yy); g.lineTo(x + ww * 0.45, yy - h * 0.06); }
  g.lineTo(x + w * 0.12, y); g.lineTo(x - w * 0.12, y);
  for (let t = 3; t >= 1; t--) { const yy = y - h + (h * 0.88 * t) / 3, ww = (w * t) / 3; g.lineTo(x - ww * 0.45, yy - h * 0.06); g.lineTo(x - ww, yy); }
  g.closePath();
  g.fillStyle = mid; g.fill();
  g.save(); g.clip();
  g.fillStyle = dark; g.fillRect(x + w * 0.08, y - h, w, h);
  g.fillStyle = lit; g.beginPath(); g.ellipse(x - w * 0.42, y - h * 0.45, w * 0.32, h * 0.5, 0, 0, 7); g.fill();
  g.restore();
  g.strokeStyle = ink; g.lineWidth = lw; g.stroke();
}
export function roundTree(g, x, y, h, { dark, mid, lit, ink, lw = 1 }) {
  const r = h * 0.34;
  g.strokeStyle = ink; g.lineWidth = lw; g.fillStyle = '#7a5a40';
  g.fillRect(x - h * 0.04, y - h * 0.4, h * 0.08, h * 0.4); g.strokeRect(x - h * 0.04, y - h * 0.4, h * 0.08, h * 0.4);
  const circles = []; for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; circles.push([x + Math.cos(a) * r * 0.6, y - h * 0.62 + Math.sin(a) * r * 0.55, r * 0.55]); }
  circles.push([x, y - h * 0.62, r * 0.7]);
  const p = new Path2D(); for (const [cx, cy, rr] of circles) { p.moveTo(cx + rr, cy); p.arc(cx, cy, rr, 0, 7); }
  // outline only the outside of the crown: stroke wide, then fill over it
  g.lineWidth = lw * 2; g.stroke(p);
  g.fillStyle = mid; g.fill(p);
  g.save(); g.clip(p); g.fillStyle = dark; g.beginPath(); g.ellipse(x + r * 0.55, y - h * 0.55, r * 0.75, r * 0.8, 0, 0, 7); g.fill();
  g.fillStyle = lit; g.beginPath(); g.arc(x - r * 0.35, y - h * 0.72, r * 0.55, 0, 7); g.fill();
  hatch(g, x, y - h, x + r * 1.4, y, { gap: 4, col: 'rgba(40,40,100,0.25)' });
  g.strokeStyle = 'rgba(59,40,56,0.35)'; g.lineWidth = lw * 0.7; for (const [cx, cy, rr] of circles.slice(0, 4)) { g.beginPath(); g.arc(cx, cy, rr * 0.8, 3.6, 5.2); g.stroke(); }
  g.restore();
}
export function poplar(g, x, y, h, { dark, mid, lit, ink, lw = 1.4 }, r) {
  const w = h * 0.068;
  const p = new Path2D(); p.moveTo(x, y - h);
  const N = 9;
  for (let k = 1; k <= N; k++) { const t = k / N, ww = w * Math.sin(Math.PI * Math.min(1, t * 1.08)) * (1 + (r() - 0.5) * 0.2); p.quadraticCurveTo(x + ww * 1.25, y - h + h * 0.86 * (t - 0.5 / N), x + ww * 0.85, y - h + h * 0.86 * t); }
  for (let k = N; k >= 1; k--) { const t = k / N, ww = w * Math.sin(Math.PI * Math.min(1, t * 1.08)) * (1 + (r() - 0.5) * 0.2); p.quadraticCurveTo(x - ww * 1.25, y - h + h * 0.86 * (t - 0.5 / N), x - ww * 0.85, y - h + h * 0.86 * (t - 1 / N)); }
  p.closePath();
  g.fillStyle = '#7a5a40'; g.fillRect(x - w * 0.12, y - h * 0.16, w * 0.24, h * 0.16); g.strokeStyle = ink; g.lineWidth = lw; g.strokeRect(x - w * 0.12, y - h * 0.16, w * 0.24, h * 0.16);
  g.fillStyle = mid; g.fill(p);
  g.save(); g.clip(p);
  g.fillStyle = dark; g.fillRect(x + w * 0.1, y - h, w * 2, h);
  g.fillStyle = lit; for (let k = 0; k < 14; k++) { g.beginPath(); g.ellipse(x - w * 0.45 + (r() - 0.5) * w * 0.4, y - h * (0.15 + r() * 0.75), w * 0.28, w * 0.5, 0, 0, 7); g.fill(); }
  hatch(g, x + w * 0.1, y - h, x + w * 1.4, y, { gap: 4, col: 'rgba(40,40,100,0.28)' });
  g.restore();
  g.strokeStyle = ink; g.lineWidth = lw; g.stroke(p);
}

// a cluster of houses with a bell tower (naive, warm)
const ROOFS = ['#c4553f', '#b4483c', '#7d6f8a', '#cf6a48', '#6e6a86'];
export function village(g, x, y, s, p, mood, r) {
  const n = { town: 11, village: 6, hamlet: 4, neighbourhood: 3, isolated_dwelling: 1 }[p.kind] ?? 3;
  const tint = MOODS[mood].tint, lit = mood === 'dusk' || mood === 'golden';
  const wall = css([248 * tint[0], 238 * tint[1], 214 * tint[2]]), wallS = css([214 * tint[0], 196 * tint[1], 190 * tint[2]]);
  const houses = [];
  for (let k = 0; k < n; k++) houses.push([x + (r() - 0.5) * s * Math.sqrt(n) * 1.5, y + (r() - 0.5) * s * 0.5, s * (0.7 + r() * 0.5)]);
  houses.sort((a, b) => a[1] - b[1]);
  const church = n >= 4 ? houses[Math.floor(n / 2)] : null;
  g.lineWidth = Math.max(0.6, s * 0.08); g.strokeStyle = INK; g.lineJoin = 'round';
  for (const h of houses) {
    const [hx, hy, hs] = h, w = hs * 1.15, hh = hs * 0.75;
    if (h === church) {
      const tw = hs * 0.5, th = hs * 2.0;
      g.fillStyle = wall; g.fillRect(hx - tw / 2, hy - th, tw, th); g.strokeRect(hx - tw / 2, hy - th, tw, th);
      g.fillStyle = wallS; g.fillRect(hx, hy - th, tw / 2, th);
      g.fillStyle = ROOFS[2]; g.beginPath(); g.moveTo(hx - tw * 0.65, hy - th); g.lineTo(hx, hy - th - hs * 0.8); g.lineTo(hx + tw * 0.65, hy - th); g.closePath(); g.fill(); g.stroke();
      g.fillStyle = lit ? '#ffd27a' : INK; g.fillRect(hx - tw * 0.15, hy - th * 0.8, tw * 0.3, th * 0.14);
      continue;
    }
    g.fillStyle = wall; g.fillRect(hx - w / 2, hy - hh, w, hh); g.strokeRect(hx - w / 2, hy - hh, w, hh);
    g.fillStyle = wallS; g.fillRect(hx + w * 0.15, hy - hh, w * 0.35, hh);
    g.fillStyle = ROOFS[Math.floor(r() * ROOFS.length)];
    g.beginPath(); g.moveTo(hx - w * 0.62, hy - hh); g.lineTo(hx - w * 0.2, hy - hh - hs * 0.55); g.lineTo(hx + w * 0.2, hy - hh - hs * 0.55); g.lineTo(hx + w * 0.62, hy - hh); g.closePath(); g.fill(); g.stroke();
    if (s > 5) { g.fillStyle = lit ? '#ffcf6a' : '#5a4a6a'; g.fillRect(hx - w * 0.25, hy - hh * 0.65, w * 0.14, hh * 0.3); g.fillRect(hx + w * 0.05, hy - hh * 0.65, w * 0.14, hh * 0.3); }
  }
}

// ---------------------------------------------------------------- sky backcloth
function cloud(W, H, r, lit, shade, inkCol, hatchCol) {
  const c = mk(W, H), g = c.getContext('2d');
  const base = H * 0.9;
  const blobs = [];
  // towering cumulus: a rounded base row, then tiers that narrow upward
  const tiers = 4 + Math.floor(r() * 2);
  for (let t = 0; t < tiers; t++) {
    const frac = t / tiers, rr0 = Math.min(H * (0.12 + 0.05 * (1 - frac)), W * 0.14), ww = Math.max(0, W * (0.5 - frac * 0.3) - rr0 * 1.3) * (0.85 + r() * 0.15);
    const cy = base - rr0 * 0.8 - (H * 0.66) * frac;
    const n = 3 + Math.floor((1 - frac) * 4);
    for (let k = 0; k < n; k++) { const rr = rr0 * (0.8 + r() * 0.45); blobs.push([W / 2 + (k / (n - 1 || 1) - 0.5) * ww * 2 + (r() - 0.5) * W * 0.04, Math.min(cy + (r() - 0.5) * H * 0.04, base - rr * 0.75), rr]); }
  }
  const p = new Path2D();
  for (const [x, y, rr] of blobs) { p.moveTo(x + rr, y); p.arc(x, y, rr, 0, Math.PI * 2); }
  const m = mk(W, H), mg = m.getContext('2d');
  mg.fillStyle = lit; mg.fill(p);
  mg.globalCompositeOperation = 'source-atop';
  const gr = mg.createLinearGradient(0, base - H * 0.42, 0, base);
  gr.addColorStop(0, shade + '00'); gr.addColorStop(0.55, shade + '40'); gr.addColorStop(1, shade + 'ff');
  mg.fillStyle = gr; mg.fillRect(0, 0, W, H);
  // shaded lobes on the right, sunlit puffs on the left
  mg.fillStyle = mix2(lit, shade, 0.45);
  for (const [x, y, rr] of blobs) if (x > W * 0.58 && r() < 0.8) { mg.beginPath(); mg.arc(x + rr * 0.35, y + rr * 0.3, rr * 0.72, 0, 7); mg.fill(); }
  mg.fillStyle = lit;
  for (const [x, y, rr] of blobs) if (x < W * 0.62 && y < base - H * 0.3) { mg.beginPath(); mg.arc(x - rr * 0.2, y - rr * 0.22, rr * 0.6, 0, 7); mg.fill(); }
  mg.save(); mg.beginPath(); mg.rect(0, base - H * 0.2, W, H * 0.2); mg.clip();
  hatch(mg, 0, base - H * 0.2, W, base, { gap: 4.5, angle: -0.5, col: hatchCol, lw: 1 }); mg.restore();
  mg.strokeStyle = inkCol; mg.globalAlpha = 0.3; mg.lineWidth = 1.3;
  for (const [x, y, rr] of blobs) if (r() < 0.45) { mg.beginPath(); mg.arc(x, y, rr * 0.9, Math.PI * 1.05, Math.PI * 1.6); mg.stroke(); }
  mg.globalAlpha = 1;
  g.drawImage(cutout(m, { ink: 2, margin: 0, inkCol }), 0, 0);
  return c;
}
export function paintSky(mood, W, H, horizonPx, seed) {
  const M = MOODS[mood], c = mk(W, H), g = c.getContext('2d'), r = rng(seed);
  const gr = g.createLinearGradient(0, 0, 0, horizonPx);
  gr.addColorStop(0, M.sky[0]); gr.addColorStop(0.55, M.sky[1]); gr.addColorStop(1, M.sky[2]);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = M.sky[2]; g.fillRect(0, horizonPx, W, H - horizonPx);
  // ruled engraving lines in the upper sky, like a hand-coloured print
  g.strokeStyle = mood === 'dusk' ? 'rgba(20,20,60,0.22)' : 'rgba(30,60,140,0.13)'; g.lineWidth = 1.2;
  for (let y = 4; y < horizonPx * 0.62; y += 5 + (y / horizonPx) * 6) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + (r() - 0.5) * 2); g.stroke(); }
  if (mood === 'dusk') {
    g.fillStyle = '#fff6d8';
    for (let k = 0; k < 70; k++) { const x = r() * W, y = r() * horizonPx * 0.6, s = 1 + r() * 2.6; star(g, x, y, s); }
  }
  if (M.sun === 'sun' || M.sun === 'low') {
    const sx = W * (M.sun === 'low' ? 0.18 : 0.24), sy = M.sun === 'low' ? horizonPx * 0.62 : H * 0.14, sr = W * 0.035;
    const halo = g.createRadialGradient(sx, sy, sr, sx, sy, sr * 5); halo.addColorStop(0, 'rgba(255,246,210,0.75)'); halo.addColorStop(1, 'rgba(255,246,210,0)');
    g.fillStyle = halo; g.fillRect(sx - sr * 5, sy - sr * 5, sr * 10, sr * 10);
    g.strokeStyle = 'rgba(240,180,60,0.55)'; g.lineWidth = 2.2;
    for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, l = k % 2 ? 1.5 : 2.1; g.beginPath(); g.moveTo(sx + Math.cos(a) * sr * 1.25, sy + Math.sin(a) * sr * 1.25); g.lineTo(sx + Math.cos(a) * sr * l, sy + Math.sin(a) * sr * l); g.stroke(); }
    g.fillStyle = '#fff3c4'; g.strokeStyle = '#d9962e'; g.lineWidth = 2.4; g.beginPath(); g.arc(sx, sy, sr, 0, 7); g.fill(); g.stroke();
  }
  // towering cumulus sitting on the horizon, a few smaller ones above
  const hatchCol = mood === 'dusk' ? 'rgba(60,40,110,0.35)' : 'rgba(90,80,170,0.3)';
  const inkCol = mood === 'dusk' ? '#4a3a6e' : '#6c5e92';
  const n = mood === 'dusk' ? 3 : 5;
  for (let k = 0; k < n; k++) {
    const big = k < 3, cw = W * (big ? 0.26 + r() * 0.12 : 0.12 + r() * 0.06), ch = cw * (big ? 0.9 + r() * 0.3 : 0.55);
    const cx = W * (0.08 + (k / n) * 0.9 + (r() - 0.5) * 0.08), cy = big ? horizonPx + ch * 0.05 - r() * H * 0.04 : horizonPx * (0.35 + r() * 0.2);
    const cl = cloud(Math.round(cw), Math.round(ch), r, M.cloudLit, M.cloudShade, inkCol, hatchCol);
    g.drawImage(cl, cx - cw / 2, cy - ch);
  }
  // birds
  if (mood !== 'dusk') { g.strokeStyle = 'rgba(60,40,70,0.7)'; g.lineWidth = 1.6; for (let k = 0; k < 5; k++) { const x = W * (0.55 + r() * 0.3), y = horizonPx * (0.3 + r() * 0.25), s = 5 + r() * 4; g.beginPath(); g.moveTo(x - s, y - s * 0.3); g.quadraticCurveTo(x - s * 0.5, y - s * 0.7, x, y); g.quadraticCurveTo(x + s * 0.5, y - s * 0.7, x + s, y - s * 0.3); g.stroke(); } }
  paperize(c, 0.05, seed);
  return c;
}
function star(g, x, y, s) { g.beginPath(); g.moveTo(x, y - s * 2); g.lineTo(x + s * 0.4, y - s * 0.4); g.lineTo(x + s * 2, y); g.lineTo(x + s * 0.4, y + s * 0.4); g.lineTo(x, y + s * 2); g.lineTo(x - s * 0.4, y + s * 0.4); g.lineTo(x - s * 2, y); g.lineTo(x - s * 0.4, y - s * 0.4); g.closePath(); g.fill(); }

// ---------------------------------------------------------------- wings (side flats)
// Painted for the LEFT side with the stage edge on the right of the canvas; the right wing is mirrored in 3D.
export function paintWing(type, mood, W, H, seed) {
  const c = mk(W, H), g = c.getContext('2d'), r = rng(seed), M = MOODS[mood];
  const t = M.tint;
  const tc = (h, k = 0) => { const v = hex(h).map((x, j) => x * t[j]); return css(k ? mix(v, k > 0 ? [255, 250, 235] : [30, 25, 60], Math.abs(k)) : v); };
  const greens = { dark: tc('#1f5546'), mid: tc('#2f6b4f'), lit: tc('#5fae5a'), ink: INK };
  const poplarC = { dark: tc('#3f7f4a'), mid: tc('#6aa84f'), lit: tc('#b8d66a'), ink: INK };
  const ground = H * 0.97;
  if (type === 'pollancres' || type === 'cases-nit') {
    const night = type === 'cases-nit';
    const pc = night ? { dark: tc('#24464a'), mid: tc('#3c6658'), lit: tc('#6f9a74'), ink: INK } : poplarC;
    const variant = seed % 4;
    if (!night && variant === 1) masia(g, W * 0.0, ground, W * 0.86, mood, r);
    if (night) townHouse(g, W * 0.0, ground, W * 0.7, H * (0.36 + r() * 0.12), mood, r, true);
    const n = night ? 2 : variant === 1 ? 1 : 2;
    for (let k = 0; k < n; k++) poplar(g, W * (n === 1 ? 0.2 : 0.22 + k * 0.42) + (r() - 0.5) * W * 0.08, ground - r() * H * 0.02, H * (0.8 + r() * 0.16), pc, r);
    if (!night && variant !== 1) { roundTree(g, W * 0.62, ground, H * 0.3, { ...greensBush(tc), ink: INK, lw: 2 }); roundTree(g, W * 0.3, ground, H * 0.2, { ...greensBush(tc), ink: INK, lw: 2 }); }
    grassTufts(g, 0, ground, W, H * 0.06, tc('#7fb85a'), r);
  } else if (type === 'avets' || type === 'pins') {
    rock(g, W * 0.02, ground, W * 0.75, H * 0.2, tc, r);
    const cols = type === 'pins' ? { dark: tc('#25503e'), mid: tc('#3a7050'), lit: tc('#78ad60'), ink: INK } : greens;
    // a tall fir at the back, smaller ones staggered towards the stage edge
    const firs = [[0.22, 0.9], [0.62, 0.62], [0.42, 0.42], [0.8, 0.34], [0.12, 0.3]];
    for (const [fx, fh] of firs) fir(g, W * (fx + (r() - 0.5) * 0.06), ground - H * 0.04 * r(), H * fh * (0.9 + r() * 0.15), { ...cols, lw: 2.2, slim: 0.25 });
    grassTufts(g, 0, ground, W, H * 0.07, tc('#8fc65a'), r);
    flowers(g, 0, ground - H * 0.02, W * 0.8, H * 0.04, r, 14);
  } else if (type === 'cases') {
    townHouse(g, 0, ground, W * 0.92, H * (0.62 + r() * 0.12), mood, r, false);
    grassTufts(g, 0, ground, W * 0.5, H * 0.03, tc('#8fc65a'), r);
  }
  const out = cutout(c, { ink: 2.6, margin: 7 });
  // keep the offstage (left) edge straight: the flat is cut there by the wing frame
  paperize(out, 0.07, seed);
  return out;
}
function greensBush(tc) { return { dark: tc('#3f7f4a'), mid: tc('#6aa84f'), lit: tc('#b8d66a') }; }
function grassTufts(g, x0, y, w, h, col, r) {
  g.fillStyle = col; g.strokeStyle = 'rgba(59,40,56,0.8)'; g.lineWidth = 1.1;
  g.beginPath(); g.moveTo(x0, y);
  for (let x = x0; x <= x0 + w; x += 7) { g.lineTo(x + 2, y - h * (0.4 + r() * 0.6)); g.lineTo(x + 4, y - h * 0.2); }
  g.lineTo(x0 + w, y + 6); g.lineTo(x0, y + 6); g.closePath(); g.fill(); g.stroke();
}
function flowers(g, x0, y, w, h, r, n) {
  for (let k = 0; k < n; k++) {
    const x = x0 + r() * w, yy = y - r() * h, s = 3 + r() * 3;
    g.fillStyle = ['#ffffff', '#f6d04d', '#5b7fe0', '#e86a8a'][Math.floor(r() * 4)]; g.strokeStyle = INK; g.lineWidth = 1;
    g.beginPath(); for (let p = 0; p < 5; p++) { const a = (p / 5) * Math.PI * 2; g.moveTo(x + Math.cos(a) * s + s * 0.5, yy + Math.sin(a) * s); g.arc(x + Math.cos(a) * s, yy + Math.sin(a) * s, s * 0.5, 0, 7); } g.fill(); g.stroke();
    g.fillStyle = '#f4b73a'; g.beginPath(); g.arc(x, yy, s * 0.35, 0, 7); g.fill();
  }
}
function rock(g, x, y, w, h, tc, r) {
  const p = new Path2D(); p.moveTo(x, y);
  const n = 6; for (let k = 0; k <= n; k++) p.lineTo(x + (w * k) / n, y - h * (0.4 + r() * 0.6) * Math.sin((Math.PI * (k + 0.5)) / (n + 1)));
  p.lineTo(x + w, y); p.closePath();
  g.fillStyle = tc('#c4b8b4'); g.fill(p);
  g.save(); g.clip(p); g.fillStyle = tc('#9a8fae'); g.fillRect(x + w * 0.55, y - h, w, h); hatch(g, x, y - h, x + w, y, { gap: 5, angle: -1.2, col: 'rgba(60,50,110,0.35)' }); g.restore();
  g.strokeStyle = INK; g.lineWidth = 2; g.stroke(p);
}
function masia(g, x, y, w, mood, r) {
  const t = MOODS[mood].tint, tc = (h) => css(hex(h).map((v, j) => v * t[j]));
  const hh = w * 0.62, roofH = w * 0.32;
  g.lineWidth = 2.2; g.strokeStyle = INK; g.lineJoin = 'round';
  g.fillStyle = tc('#efe2c6'); g.fillRect(x, y - hh, w, hh); g.strokeRect(x, y - hh, w, hh);
  // stones
  g.strokeStyle = 'rgba(120,90,70,0.45)'; g.lineWidth = 1;
  for (let k = 0; k < 26; k++) { const sx = x + r() * w, sy = y - r() * hh; g.beginPath(); g.ellipse(sx, sy, 4 + r() * 4, 2.5 + r() * 2, 0, 0, 7); g.stroke(); }
  g.fillStyle = tc('#d4bfa8'); g.fillRect(x + w * 0.62, y - hh, w * 0.38, hh);
  g.strokeStyle = INK; g.lineWidth = 2.2;
  g.fillStyle = tc('#b9503c'); g.beginPath(); g.moveTo(x - w * 0.08, y - hh); g.lineTo(x + w * 0.5, y - hh - roofH); g.lineTo(x + w * 1.08, y - hh); g.closePath(); g.fill(); g.stroke();
  g.save(); g.clip(); hatch(g, x, y - hh - roofH, x + w * 1.1, y - hh, { gap: 4, angle: 0.15, col: 'rgba(90,30,30,0.35)' }); g.restore();
  // wooden balcony & door & windows
  g.fillStyle = tc('#8a5a3a'); g.fillRect(x + w * 0.12, y - hh * 0.62, w * 0.6, hh * 0.06); g.strokeRect(x + w * 0.12, y - hh * 0.62, w * 0.6, hh * 0.06);
  for (let k = 0; k < 8; k++) { const bx = x + w * (0.14 + k * 0.08); g.beginPath(); g.moveTo(bx, y - hh * 0.56); g.lineTo(bx, y - hh * 0.44); g.stroke(); }
  g.fillStyle = tc('#7a4a30'); g.beginPath(); g.moveTo(x + w * 0.38, y); g.lineTo(x + w * 0.38, y - hh * 0.32); g.arc(x + w * 0.48, y - hh * 0.32, w * 0.1, Math.PI, 0); g.lineTo(x + w * 0.58, y); g.fill(); g.stroke();
  for (const [wx, wy] of [[0.15, 0.85], [0.45, 0.85], [0.75, 0.85], [0.78, 0.4]]) { g.fillStyle = mood === 'dusk' ? '#ffcf6a' : tc('#4a5a7a'); g.fillRect(x + w * wx, y - hh * wy, w * 0.11, hh * 0.15); g.strokeRect(x + w * wx, y - hh * wy, w * 0.11, hh * 0.15); g.fillStyle = tc('#5a8a5a'); g.fillRect(x + w * wx - 3, y - hh * wy, 3, hh * 0.15); }
  // geraniums
  for (let k = 0; k < 6; k++) { g.fillStyle = '#e04a4a'; g.beginPath(); g.arc(x + w * (0.16 + k * 0.1), y - hh * 0.64, 3, 0, 7); g.fill(); }
}
function townHouse(g, x, y, w, h, mood, r, night) {
  const t = MOODS[mood].tint, tc = (hh) => css(hex(hh).map((v, j) => v * t[j]));
  g.lineWidth = 2.2; g.strokeStyle = INK; g.lineJoin = 'round';
  const wallC = night ? tc('#d9c8b0') : ['#f2e2c4', '#efd2b4', '#f4e8cf'][Math.floor(r() * 3)];
  g.fillStyle = night ? wallC : tc(wallC); g.fillRect(x, y - h, w, h); g.strokeRect(x, y - h, w, h);
  g.strokeStyle = 'rgba(120,90,70,0.4)'; g.lineWidth = 1;
  for (let k = 0; k < 30; k++) { const sx = x + r() * w, sy = y - r() * h; g.beginPath(); g.ellipse(sx, sy, 5 + r() * 4, 3 + r() * 2, 0, 0, 7); g.stroke(); }
  g.fillStyle = 'rgba(80,60,120,0.18)'; g.fillRect(x + w * 0.72, y - h, w * 0.28, h);
  g.strokeStyle = INK; g.lineWidth = 2.2;
  g.fillStyle = night ? tc('#6e6a86') : tc('#c4553f'); g.beginPath(); g.moveTo(x - 6, y - h); g.lineTo(x + w * 0.35, y - h - w * 0.3); g.lineTo(x + w + 8, y - h - w * 0.06); g.lineTo(x + w + 8, y - h); g.closePath(); g.fill(); g.stroke();
  const floors = Math.max(2, Math.round(h / (w * 0.42)));
  for (let f = 0; f < floors; f++) {
    const fy = y - h + (f + 0.3) * (h / floors);
    for (let k = 0; k < 2; k++) {
      const wx = x + w * (0.18 + k * 0.42), ww = w * 0.2, wh = (h / floors) * 0.45;
      const lit = night && r() < 0.75;
      g.fillStyle = lit ? '#ffcf6a' : tc('#4b5878'); g.fillRect(wx, fy, ww, wh); g.strokeRect(wx, fy, ww, wh);
      if (lit) { g.fillStyle = 'rgba(255,220,140,0.35)'; g.fillRect(wx - 4, fy - 4, ww + 8, wh + 8); }
      g.fillStyle = night ? tc('#4a6a5a') : tc('#5f9a6a'); g.fillRect(wx - 5, fy, 5, wh); g.fillRect(wx + ww, fy, 5, wh); g.strokeRect(wx - 5, fy, 5, wh); g.strokeRect(wx + ww, fy, 5, wh);
      if (f > 0 && f < floors - 1 && k === 0) { // balcony with flowers
        g.fillStyle = tc('#7a5038'); g.fillRect(wx - 10, fy + wh, ww + 20, 5); g.strokeRect(wx - 10, fy + wh, ww + 20, 5);
        for (let b = 0; b < 4; b++) { g.fillStyle = ['#e04a4a', '#f08ab0', '#ffffff'][b % 3]; g.beginPath(); g.arc(wx - 6 + b * (ww + 12) / 3, fy + wh - 2, 4, 0, 7); g.fill(); }
      }
    }
  }
  // door
  g.fillStyle = tc('#6a4028'); g.beginPath(); g.moveTo(x + w * 0.58, y); g.lineTo(x + w * 0.58, y - h * 0.2); g.arc(x + w * 0.7, y - h * 0.2, w * 0.12, Math.PI, 0); g.lineTo(x + w * 0.82, y); g.fill(); g.stroke();
}

// ---------------------------------------------------------------- borders (hanging from the flies)
export function paintBorder(type, mood, W, H, seed) {
  const c = mk(W, H), g = c.getContext('2d'), r = rng(seed), t = MOODS[mood].tint;
  const tc = (h) => css(hex(h).map((v, j) => v * t[j]));
  if (type === 'fullatge' || type === 'pins' || type === 'nit') {
    const night = type === 'nit';
    const cols = night ? ['#1e3a3e', '#2c5050', '#3e6a5e'] : type === 'pins' ? ['#24503c', '#3a7050', '#6ea85a'] : ['#2f6b4f', '#5fae5a', '#a6cf62'];
    // a hanging bough: scalloped clumps, outlined only on the outside, lit from the left
    const clumps = [];
    for (let x = -20; x < W + 40; x += 34 + r() * 22) {
      const depth = H * (0.32 + 0.22 * (0.5 + 0.5 * Math.sin((x / W) * Math.PI * 2.4 + seed)) + r() * 0.08);
      clumps.push([x, depth, H * (0.11 + r() * 0.06)]);
    }
    const p = new Path2D(); p.rect(0, 0, W, H * 0.22);
    for (const [x, d, rr] of clumps) { for (let y = H * 0.18; y < d; y += rr * 0.9) { p.moveTo(x + rr, y); p.arc(x + (r() - 0.5) * rr * 0.5, y, rr, 0, 7); } }
    g.strokeStyle = INK; g.lineWidth = 4; g.stroke(p);
    g.fillStyle = tc(cols[1]); g.fill(p);
    g.save(); g.clip(p);
    g.fillStyle = tc(cols[0]); g.fillRect(0, 0, W, H * 0.2);
    for (const [x, d, rr] of clumps) { g.fillStyle = tc(cols[0]); g.beginPath(); g.ellipse(x + rr * 0.5, d * 0.7, rr * 0.8, d * 0.35, 0, 0, 7); g.fill(); g.fillStyle = tc(cols[2]); g.beginPath(); g.arc(x - rr * 0.35, d - rr * 0.6, rr * 0.55, 0, 7); g.fill(); }
    hatch(g, 0, 0, W, H, { gap: 5, col: night ? 'rgba(10,10,40,0.35)' : 'rgba(30,40,90,0.22)' });
    g.restore();
    // a few ivy strands
    for (let k = 0; k < 7; k++) {
      const x = r() * W, y0 = H * 0.45, L = H * (0.15 + r() * 0.3);
      g.strokeStyle = INK; g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, y0); g.quadraticCurveTo(x + 8, y0 + L * 0.5, x - 4, y0 + L); g.stroke();
      for (let j = 0; j < 5; j++) { const yy = y0 + (L * (j + 0.5)) / 5, xx = x + Math.sin(j) * 5; g.fillStyle = tc(cols[2]); g.beginPath(); g.moveTo(xx, yy); g.quadraticCurveTo(xx + (j % 2 ? 12 : -12), yy - 4, xx + (j % 2 ? 4 : -4), yy + 9); g.closePath(); g.fill(); g.lineWidth = 1.1; g.stroke(); }
    }
    if (night) { g.fillStyle = '#fff3c0'; for (let k = 0; k < 10; k++) star(g, r() * W, H * (0.25 + r() * 0.3), 1.6); }
  } else if (type === 'nuvols') {
    for (let k = 0; k < 9; k++) { const cw = W * (0.14 + r() * 0.1), ch = cw * 0.55; const cl = cloud(Math.round(cw), Math.round(ch), r, '#ffffff', '#c3c4ec', '#6c5e92', 'rgba(90,80,170,0.25)'); g.save(); g.translate((k / 8) * W + (r() - 0.5) * 30, H * 0.05); g.scale(1, -1); g.drawImage(cl, -cw / 2, -ch * 1.05); g.restore(); }
    g.fillStyle = '#e8eef8'; g.fillRect(0, 0, W, H * 0.12);
  } else if (type === 'fanalets') {
    g.fillStyle = tc('#8a2a2a'); g.fillRect(0, 0, W, H * 0.16);
    g.fillStyle = tc('#d9a441'); g.fillRect(0, H * 0.16, W, H * 0.04);
    // bunting
    const flags = ['#d8443a', '#f2c64a', '#3f8fe0', '#ffffff', '#5fae5a'];
    for (let row = 0; row < 2; row++) {
      const y0 = H * (0.22 + row * 0.24), sag = H * 0.14, n = 22;
      g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath();
      for (let k = 0; k <= 60; k++) { const x = (k / 60) * W, y = y0 + sag * Math.sin(((k / 60) * W / (W / 2.5)) * Math.PI) ** 2; k ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke();
      for (let k = 0; k < n; k++) {
        const x = ((k + 0.5 + row * 0.3) / n) * W, y = y0 + sag * Math.sin(((x / W) * W / (W / 2.5)) * Math.PI) ** 2;
        if (row === 0) { g.fillStyle = flags[k % flags.length]; g.beginPath(); g.moveTo(x - 9, y); g.lineTo(x + 9, y); g.lineTo(x, y + 22); g.closePath(); g.fill(); g.stroke(); }
        else if (k % 2 === 0) lantern(g, x, y, 15, ['#ffb84a', '#ff7a5a', '#ffe07a'][k % 3]);
      }
    }
  } else if (type === 'cel') {
    g.fillStyle = tc('#3f8fe0'); g.fillRect(0, 0, W, H * 0.5);
  }
  const out = cutout(c, { ink: 2.4, margin: 6 });
  paperize(out, 0.06, seed);
  return out;
}
export function lantern(g, x, y, s, col) {
  g.strokeStyle = INK; g.lineWidth = 1.4;
  g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + s * 0.3); g.stroke();
  const gl = g.createRadialGradient(x, y + s * 1.1, 1, x, y + s * 1.1, s * 2.2); gl.addColorStop(0, 'rgba(255,220,140,0.55)'); gl.addColorStop(1, 'rgba(255,220,140,0)');
  g.fillStyle = gl; g.fillRect(x - s * 2.2, y - s * 1.1, s * 4.4, s * 4.4);
  g.fillStyle = col; g.beginPath(); g.ellipse(x, y + s * 1.1, s * 0.62, s * 0.8, 0, 0, 7); g.fill(); g.stroke();
  g.strokeStyle = 'rgba(120,50,30,0.6)'; g.lineWidth = 1; for (const k of [-0.3, 0, 0.3]) { g.beginPath(); g.ellipse(x, y + s * 1.1, s * 0.62 * Math.abs(k) + 0.5, s * 0.8, 0, 0, 7); g.stroke(); }
  g.fillStyle = INK; g.fillRect(x - s * 0.3, y + s * 0.26, s * 0.6, s * 0.08); g.fillRect(x - s * 0.3, y + s * 1.86, s * 0.6, s * 0.08);
}

// ---------------------------------------------------------------- ground rows (low strips across the stage)
export function paintRow(type, mood, W, H, seed) {
  const c = mk(W, H), g = c.getContext('2d'), r = rng(seed), t = MOODS[mood].tint;
  const tc = (h) => css(hex(h).map((v, j) => v * t[j]));
  const base = H - 2;
  const wavy = (amp, yb, n = 40) => { const p = new Path2D(); p.moveTo(0, base + 4); p.lineTo(0, yb); for (let k = 0; k <= n; k++) { const x = (k / n) * W; p.lineTo(x, yb - amp * (0.5 + 0.5 * Math.sin(k * 0.9 + seed) * Math.sin(k * 0.37 + seed * 2))); } p.lineTo(W, base + 4); p.closePath(); return p; };
  if (type === 'blat') {
    const p = wavy(H * 0.18, H * 0.42);
    g.fillStyle = tc('#e9cc6e'); g.fill(p);
    g.save(); g.clip(p);
    for (let x = 0; x < W; x += 5) { g.strokeStyle = r() < 0.5 ? tc('#c9a24a') : tc('#f7e08e'); g.lineWidth = 1.6; g.beginPath(); g.moveTo(x, base); g.lineTo(x + (r() - 0.5) * 6, H * 0.25 + r() * H * 0.2); g.stroke(); }
    hatch(g, W * 0.0, 0, W, H, { gap: 7, angle: -1.1, col: 'rgba(150,90,40,0.18)' });
    for (let k = 0; k < 40; k++) { g.fillStyle = '#e0402e'; g.beginPath(); g.arc(r() * W, H * (0.35 + r() * 0.5), 3 + r() * 2.5, 0, 7); g.fill(); }
    for (let k = 0; k < 25; k++) { g.fillStyle = '#5b7fe0'; g.beginPath(); g.arc(r() * W, H * (0.4 + r() * 0.5), 2.5, 0, 7); g.fill(); }
    g.restore();
    g.strokeStyle = INK; g.lineWidth = 2.4; g.stroke(p);
  } else if (type === 'tanca' || type === 'herba' || type === 'prat') {
    const p = wavy(H * 0.12, H * (type === 'tanca' ? 0.55 : 0.5));
    g.fillStyle = tc(type === 'prat' ? '#a9cf62' : '#8fc65a'); g.fill(p);
    g.save(); g.clip(p); g.fillStyle = tc('#5fae5a'); for (let k = 0; k < 60; k++) { g.beginPath(); g.ellipse(r() * W, H * (0.65 + r() * 0.35), 18 + r() * 20, 6, 0, 0, 7); g.fill(); } hatch(g, 0, H * 0.6, W, H, { gap: 6, col: 'rgba(40,60,100,0.2)' }); g.restore();
    g.strokeStyle = INK; g.lineWidth = 2.4; g.stroke(p);
    grassTufts(g, 0, base, W, H * 0.12, tc('#7ab85a'), r);
    if (type === 'tanca') {
      g.strokeStyle = INK; g.lineWidth = 2; g.fillStyle = tc('#a7774a');
      for (let x = W * 0.03; x < W; x += W * 0.07) { if (x > W * 0.36 && x < W * 0.64) continue; g.fillRect(x, H * 0.22, 7, H * 0.62); g.strokeRect(x, H * 0.22, 7, H * 0.62); }
      for (const yy of [0.32, 0.52]) for (const [a, b] of [[0.02, 0.37], [0.63, 0.98]]) { g.fillRect(W * a, H * yy, W * (b - a), 6); g.strokeRect(W * a, H * yy, W * (b - a), 6); }
    }
    if (type === 'herba') { for (let k = 0; k < 5; k++) rock(g, r() * W * 0.9, base, W * (0.04 + r() * 0.04), H * (0.3 + r() * 0.3), tc, r); }
    flowers(g, 0, base - H * 0.08, W, H * 0.3, r, type === 'prat' ? 30 : 45);
  } else if (type === 'via') {
    const p = wavy(H * 0.06, H * 0.5, 20);
    g.fillStyle = tc('#a9cf62'); g.fill(p);
    g.save(); g.clip(p); hatch(g, 0, 0, W, H, { gap: 6, col: 'rgba(40,60,100,0.18)' }); g.restore();
    g.strokeStyle = INK; g.lineWidth = 2.4; g.stroke(p);
    // embankment and rails
    g.fillStyle = tc('#b9a58e'); g.fillRect(0, H * 0.5, W, H * 0.16); g.strokeRect(-4, H * 0.5, W + 8, H * 0.16);
    g.fillStyle = tc('#7a5a40'); for (let x = 4; x < W; x += 16) { g.fillRect(x, H * 0.5, 7, H * 0.08); }
    g.strokeStyle = '#4a4a5a'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, H * 0.5); g.lineTo(W, H * 0.5); g.stroke();
    grassTufts(g, 0, base, W, H * 0.14, tc('#8fc65a'), r);
    flowers(g, 0, base - H * 0.05, W, H * 0.2, r, 26);
  } else if (type === 'placa') {
    g.fillStyle = tc('#d9c7a8'); g.fillRect(0, H * 0.35, W, H * 0.65);
    g.strokeStyle = 'rgba(110,80,60,0.55)'; g.lineWidth = 1.2;
    for (let y = H * 0.4; y < H; y += 9) for (let x = (y / 9) % 2 ? 0 : 7; x < W; x += 14) { g.beginPath(); g.ellipse(x, y, 6, 3.5, 0, 0, 7); g.stroke(); }
    // low wall with flower pots on the sides
    for (const [a, b] of [[0, 0.3], [0.7, 1]]) {
      g.fillStyle = tc('#efe0c4'); g.strokeStyle = INK; g.lineWidth = 2.2; g.fillRect(W * a, H * 0.3, W * (b - a), H * 0.5); g.strokeRect(W * a - 3, H * 0.3, W * (b - a) + 6, H * 0.5);
      for (let x = W * a + 20; x < W * b - 10; x += 46) { g.fillStyle = '#b8603c'; g.fillRect(x, H * 0.18, 18, H * 0.12); g.strokeRect(x, H * 0.18, 18, H * 0.12); g.fillStyle = '#e04a4a'; for (let k = 0; k < 4; k++) { g.beginPath(); g.arc(x + 3 + k * 4, H * 0.14, 4, 0, 7); g.fill(); g.stroke(); } }
    }
    g.strokeStyle = INK; g.lineWidth = 2.4; g.beginPath(); g.moveTo(0, H * 0.35); g.lineTo(W, H * 0.35); g.stroke();
  } else if (type === 'facanes') {
    // the square of Bellver: a row of house fronts with arcades and the bell tower in the middle
    const tw = W * 0.07, tx = W * 0.5 - tw / 2;
    g.lineWidth = 2.4; g.strokeStyle = INK;
    g.fillStyle = tc('#e8d6b4'); g.fillRect(tx, H * 0.02, tw, H); g.strokeRect(tx, H * 0.02, tw, H);
    g.fillStyle = tc('#cdb898'); g.fillRect(tx + tw * 0.55, H * 0.02, tw * 0.45, H);
    g.fillStyle = tc('#6e6a86'); g.beginPath(); g.moveTo(tx - 6, H * 0.04); g.lineTo(tx + tw / 2, -2); g.lineTo(tx + tw + 6, H * 0.04); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = INK; g.beginPath(); g.arc(tx + tw / 2, H * 0.16, tw * 0.18, Math.PI, 0); g.lineTo(tx + tw * 0.68, H * 0.24); g.lineTo(tx + tw * 0.32, H * 0.24); g.fill();
    g.fillStyle = '#d9a441'; g.beginPath(); g.arc(tx + tw / 2, H * 0.2, tw * 0.08, 0, 7); g.fill();
    let x = 0;
    while (x < W) {
      const w = W * (0.09 + r() * 0.05), h = H * (0.62 + r() * 0.3);
      if (x + w > tx - 4 && x < tx + tw + 4) { x = tx + tw + 8; continue; }
      townHouse(g, x, H, Math.min(w, x < tx ? tx - x : W - x + 10), h, mood, r, false);
      // arcade (porxos) at street level
      g.fillStyle = tc('#5a4038'); const aw = w / 3;
      for (let k = 0; k < 3; k++) { const ax = x + k * aw + aw * 0.15; if (ax + aw * 0.7 > W) break; g.beginPath(); g.moveTo(ax, H); g.lineTo(ax, H * 0.86); g.arc(ax + aw * 0.35, H * 0.86, aw * 0.35, Math.PI, 0); g.lineTo(ax + aw * 0.7, H); g.fill(); g.stroke(); }
      x += w;
    }
    // strings of lanterns across the square
    for (let row = 0; row < 2; row++) {
      const y0 = H * (0.12 + row * 0.12); g.strokeStyle = INK; g.lineWidth = 1.4; g.beginPath();
      for (let k = 0; k <= 60; k++) { const xx = (k / 60) * W, yy = y0 + H * 0.08 * Math.sin(((k / 60) * 4 + row) * Math.PI) ** 2; k ? g.lineTo(xx, yy) : g.moveTo(xx, yy); } g.stroke();
      for (let k = 0; k < 14; k++) { const xx = ((k + 0.5 + row * 0.5) / 14) * W, yy = y0 + H * 0.08 * Math.sin(((xx / W) * 4 + row) * Math.PI) ** 2; lantern(g, xx, yy, 8, ['#ffb84a', '#ff7a5a', '#ffe07a'][k % 3]); }
    }
  } else if (type === 'mur') {
    const p = wavy(H * 0.1, H * 0.55);
    g.fillStyle = tc('#5f8a5a'); g.fill(p); g.strokeStyle = INK; g.lineWidth = 2.4; g.stroke(p);
    g.fillStyle = tc('#bfae98'); g.fillRect(0, H * 0.45, W * 0.34, H * 0.55); g.fillRect(W * 0.66, H * 0.45, W * 0.34, H * 0.55);
    g.strokeStyle = 'rgba(60,40,60,0.6)'; g.lineWidth = 1.3;
    for (const [a, b] of [[0, 0.34], [0.66, 1]]) for (let y = H * 0.48; y < H; y += 12) for (let x = W * a + ((y / 12) % 2) * 9; x < W * b; x += 20) { g.beginPath(); g.ellipse(x, y, 8, 5, 0, 0, 7); g.stroke(); }
    g.strokeStyle = INK; g.lineWidth = 2.4; g.strokeRect(-3, H * 0.45, W * 0.34 + 3, H * 0.6); g.strokeRect(W * 0.66, H * 0.45, W * 0.34 + 3, H * 0.6);
    for (let k = 0; k < 50; k++) { const x = r() * W, y = H * (0.35 + r() * 0.15); g.strokeStyle = '#3e5a4a'; g.lineWidth = 1.4; g.beginPath(); g.moveTo(x, y + 14); g.lineTo(x, y); g.stroke(); g.fillStyle = '#9a7ad0'; g.beginPath(); g.ellipse(x, y, 2.4, 5, 0, 0, 7); g.fill(); }
  }
  const out = cutout(c, { ink: 0, margin: 6 });
  paperize(out, 0.06, seed);
  return out;
}

// ---------------------------------------------------------------- figures (cut-outs on wire slides)
export function paintFigure(kind, mood) {
  const sz = { vaca: [300, 210], carro: [460, 260], ovelles: [520, 220], pastor: [180, 320], gos: [150, 110], tren: [760, 220], cavall: [300, 240], dansaires: [140, 260], cobla: [380, 260], lluna: [220, 220], fanaler: [170, 300], aliga: [260, 130], esglesia: [420, 520] }[kind];
  const [W, H] = sz, c = mk(W + 24, H + 24), g = c.getContext('2d'), r = rng(kind.length * 17);
  g.translate(12, 12); g.lineJoin = 'round'; g.lineCap = 'round'; g.strokeStyle = INK; g.lineWidth = 2.6;
  const t = MOODS[mood].tint, tc = (h) => css(hex(h).map((v, j) => v * t[j]));
  const E = (x, y, rx, ry, fill, rot = 0) => { g.fillStyle = fill; g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, 7); g.fill(); g.stroke(); };
  const R = (x, y, w, h, fill) => { g.fillStyle = fill; g.fillRect(x, y, w, h); g.strokeRect(x, y, w, h); };
  const poly = (pts, fill) => { g.fillStyle = fill; g.beginPath(); pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.fill(); g.stroke(); };
  if (kind === 'vaca') {
    const body = tc('#a8693e'), dark = tc('#6e3f26'), cream = tc('#f4e6cc');
    for (const lx of [60, 90, 190, 220]) R(lx, 120, 16, 75, lx < 120 ? dark : body);
    E(150, 105, 105, 55, body);
    g.save(); g.beginPath(); g.ellipse(150, 105, 105, 55, 0, 0, 7); g.clip(); g.fillStyle = dark; g.fillRect(150, 50, 120, 120); hatch(g, 150, 50, 260, 170, { gap: 6, col: 'rgba(40,20,40,0.3)' }); g.restore();
    g.beginPath(); g.ellipse(150, 105, 105, 55, 0, 0, 7); g.stroke();
    E(48, 85, 38, 30, body, -0.3); E(28, 102, 20, 15, cream, -0.3);
    poly([[40, 58], [26, 36], [52, 52]], cream); poly([[66, 60], [82, 38], [74, 62]], cream);
    E(48, 78, 5, 5, INK);
    R(54, 112, 14, 18, '#e8c04a'); // bell
    g.beginPath(); g.moveTo(255, 90); g.quadraticCurveTo(285, 120, 272, 170); g.stroke();
  } else if (kind === 'cavall') {
    const body = tc('#7a4a2e'), dark = tc('#3e2418');
    for (const lx of [70, 98, 200, 228]) R(lx, 125, 14, 100, dark);
    E(150, 115, 100, 45, body);
    poly([[60, 110], [38, 30], [62, 18], [96, 92]], body); E(40, 40, 30, 18, body, 0.7);
    poly([[58, 22], [80, 10], [100, 90], [86, 96]], dark);
    g.beginPath(); g.moveTo(248, 100); g.quadraticCurveTo(290, 130, 270, 200); g.lineWidth = 10; g.strokeStyle = dark; g.stroke(); g.lineWidth = 2.6; g.strokeStyle = INK;
    E(40, 32, 4, 4, INK);
  } else if (kind === 'carro') {
    // mule + hay cart + farmer
    R(250, 70, 190, 90, tc('#9a6a3e'));
    g.fillStyle = tc('#f0d27a'); g.beginPath(); g.moveTo(245, 72); g.quadraticCurveTo(250, -10, 345, 0); g.quadraticCurveTo(445, -6, 445, 72); g.closePath(); g.fill(); g.stroke();
    g.save(); g.clip(); hatch(g, 240, -10, 450, 75, { gap: 5, angle: -1.3, col: 'rgba(160,110,40,0.5)' }); g.restore();
    for (const wx of [290, 400]) { E(wx, 180, 42, 42, tc('#c8955a')); for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI; g.beginPath(); g.moveTo(wx + Math.cos(a) * 40, 180 + Math.sin(a) * 40); g.lineTo(wx - Math.cos(a) * 40, 180 - Math.sin(a) * 40); g.stroke(); } E(wx, 180, 8, 8, INK); }
    g.beginPath(); g.moveTo(250, 130); g.lineTo(150, 125); g.lineWidth = 6; g.stroke(); g.lineWidth = 2.6;
    const mule = tc('#8a7a72');
    for (const lx of [60, 82, 150, 172]) R(lx, 120, 13, 95, mule);
    E(120, 110, 75, 38, mule); poly([[60, 100], [30, 40], [52, 30], [82, 92]], mule); E(32, 50, 26, 16, mule, 0.6);
    poly([[40, 32], [36, 4], [50, 30]], mule); E(34, 44, 3.5, 3.5, INK);
    // farmer walking alongside
    R(196, 150, 12, 70, tc('#4a4a6a')); R(214, 150, 12, 70, tc('#4a4a6a'));
    poly([[190, 90], [232, 90], [236, 158], [186, 158]], tc('#c84a3a'));
    E(211, 72, 17, 19, tc('#f2c8a0')); poly([[188, 62], [234, 62], [222, 48], [200, 48]], tc('#c84a3a'));
  } else if (kind === 'ovelles') {
    for (let k = 0; k < 7; k++) {
      const x = 40 + k * 66 + (r() - 0.5) * 20, y = 130 + (k % 2) * 40, s = 0.8 + r() * 0.3;
      for (const lx of [-22, -8, 14, 26]) R(x + lx * s, y + 20 * s, 7, 34 * s, INK);
      g.fillStyle = tc('#fbf6ea'); g.beginPath(); for (let p = 0; p < 9; p++) { const a = (p / 9) * Math.PI * 2; g.moveTo(x + Math.cos(a) * 30 * s + 14 * s, y + Math.sin(a) * 18 * s); g.arc(x + Math.cos(a) * 30 * s, y + Math.sin(a) * 18 * s, 14 * s, 0, 7); } g.fill(); g.stroke();
      E(x - 40 * s, y - 6 * s, 13 * s, 10 * s, tc('#4a3a3a'), -0.3);
    }
  } else if (kind === 'pastor') {
    R(60, 230, 18, 85, tc('#5a4a3a')); R(96, 230, 18, 85, tc('#5a4a3a'));
    poly([[45, 110], [130, 110], [150, 245], [28, 245]], tc('#8a3a3a'));
    g.save(); g.beginPath(); g.moveTo(45, 110); g.lineTo(130, 110); g.lineTo(150, 245); g.lineTo(28, 245); g.closePath(); g.clip(); hatch(g, 90, 100, 160, 250, { gap: 6, col: 'rgba(40,20,40,0.35)' }); g.restore();
    E(88, 86, 26, 28, tc('#f2c8a0'));
    E(88, 64, 46, 10, tc('#5a4030')); poly([[66, 62], [72, 30], [106, 30], [112, 62]], tc('#5a4030'));
    g.lineWidth = 6; g.strokeStyle = tc('#7a5a3a'); g.beginPath(); g.moveTo(160, 315); g.lineTo(150, 40); g.arc(140, 40, 10, 0, Math.PI, true); g.stroke(); g.lineWidth = 2.6; g.strokeStyle = INK;
    E(140, 150, 14, 12, tc('#f2c8a0'));
  } else if (kind === 'gos') {
    for (const lx of [30, 46, 100, 114]) R(lx, 60, 9, 42, tc('#2e2a2e'));
    E(75, 55, 50, 22, tc('#2e2a2e')); E(118, 58, 16, 12, '#ffffff');
    E(28, 36, 22, 17, tc('#2e2a2e')); poly([[18, 24], [22, 2], [34, 22]], tc('#2e2a2e')); E(14, 44, 8, 6, '#ffffff');
    g.beginPath(); g.moveTo(125, 45); g.quadraticCurveTo(145, 20, 140, 10); g.stroke();
  } else if (kind === 'tren') {
    // the little yellow train: two cars, red band, pantographs
    for (let car = 0; car < 2; car++) {
      const x0 = car * 380, w = 360;
      R(x0 + 10, 40, w, 130, tc('#f6c732'));
      g.fillStyle = tc('#c8402e'); g.fillRect(x0 + 10, 132, w, 18); g.strokeRect(x0 + 10, 132, w, 18);
      g.fillStyle = tc('#f6c732'); g.beginPath(); g.moveTo(x0 + 10, 40); g.quadraticCurveTo(x0 + 10 + w / 2, 18, x0 + 10 + w, 40); g.fill(); g.stroke();
      for (let k = 0; k < 6; k++) { const wx = x0 + 32 + k * 56; g.fillStyle = mood === 'dusk' ? '#ffd27a' : tc('#bfe0f0'); g.fillRect(wx, 62, 40, 46); g.strokeRect(wx, 62, 40, 46); g.strokeStyle = 'rgba(255,255,255,0.8)'; g.beginPath(); g.moveTo(wx + 6, 100); g.lineTo(wx + 22, 68); g.stroke(); g.strokeStyle = INK; }
      for (const wx of [x0 + 70, x0 + 120, x0 + 270, x0 + 320]) E(wx, 182, 22, 22, tc('#3a3a4a'));
      g.beginPath(); g.moveTo(x0 + 150, 26); g.lineTo(x0 + 190, 0); g.lineTo(x0 + 230, 26); g.moveTo(x0 + 160, 0); g.lineTo(x0 + 220, 0); g.stroke();
    }
    R(370, 120, 20, 20, tc('#5a5a6a'));
    E(14, 120, 9, 9, '#fff6c0');
  } else if (kind === 'dansaires') {
    // one dancer of the sardana: arms raised, espardenyes, barretina or a ribbon
    const girl = r() < 0.5;
    R(50, 190, 14, 62, tc('#f4e6cc')); R(76, 190, 14, 62, tc('#f4e6cc'));
    E(56, 254, 12, 6, '#ffffff'); E(84, 254, 12, 6, '#ffffff');
    if (girl) poly([[38, 100], [102, 100], [124, 210], [16, 210]], tc(['#3f8fe0', '#e86a8a', '#5fae5a'][Math.floor(r() * 3)]));
    else { poly([[40, 100], [100, 100], [104, 200], [36, 200]], '#ffffff'); g.fillStyle = tc('#c8402e'); g.fillRect(36, 160, 68, 14); g.strokeRect(36, 160, 68, 14); }
    g.lineWidth = 9; g.strokeStyle = tc('#f2c8a0'); g.beginPath(); g.moveTo(42, 110); g.lineTo(8, 40); g.moveTo(98, 110); g.lineTo(132, 40); g.stroke(); g.lineWidth = 2.6; g.strokeStyle = INK;
    g.beginPath(); g.moveTo(42, 110); g.lineTo(8, 40); g.moveTo(98, 110); g.lineTo(132, 40); g.stroke();
    E(70, 74, 22, 25, tc('#f2c8a0'));
    if (!girl) poly([[48, 64], [92, 64], [104, 30], [70, 44]], tc('#c8402e')); else { E(70, 54, 24, 12, tc('#6a4028')); }
  } else if (kind === 'cobla') {
    // a little band on a wooden stage
    R(0, 200, 380, 40, tc('#9a6a3e'));
    for (let k = 0; k < 4; k++) {
      const x = 50 + k * 90;
      R(x - 14, 150, 10, 50, INK); R(x + 4, 150, 10, 50, INK);
      poly([[x - 26, 80], [x + 26, 80], [x + 30, 160], [x - 30, 160]], k % 2 ? tc('#3a4a7a') : tc('#2e2e3e'));
      E(x, 62, 18, 20, tc('#f2c8a0')); g.fillStyle = INK; g.fillRect(x - 20, 40, 40, 8);
      g.lineWidth = 5; g.strokeStyle = '#d9a441'; g.beginPath(); g.moveTo(x + 6, 80); g.lineTo(x + 34, 140); g.stroke(); g.lineWidth = 2.6; g.strokeStyle = INK;
      E(x + 36, 146, 9, 7, '#d9a441');
    }
  } else if (kind === 'lluna') {
    g.fillStyle = 'rgba(255,240,190,0.25)'; g.beginPath(); g.arc(110, 110, 104, 0, 7); g.fill();
    g.fillStyle = '#fff1c0'; g.beginPath(); g.arc(110, 110, 80, 0, 7); g.fill(); g.stroke();
    g.fillStyle = 'rgba(200,170,120,0.45)'; for (const [x, y, s] of [[80, 90, 14], [130, 130, 18], [120, 70, 9], [80, 140, 8]]) { g.beginPath(); g.arc(x, y, s, 0, 7); g.fill(); }
  } else if (kind === 'fanaler') {
    R(60, 220, 16, 80, tc('#3a3048')); R(90, 220, 16, 80, tc('#3a3048'));
    poly([[44, 110], [118, 110], [128, 230], [36, 230]], tc('#3e5a8a'));
    E(82, 86, 22, 25, tc('#f2c8a0')); E(82, 64, 34, 8, tc('#2e2a3e')); poly([[64, 62], [70, 36], [96, 36], [100, 62]], tc('#2e2a3e'));
    g.lineWidth = 7; g.strokeStyle = tc('#3e5a8a'); g.beginPath(); g.moveTo(112, 130); g.lineTo(140, 170); g.stroke(); g.lineWidth = 2.6; g.strokeStyle = INK;
    lantern(g, 146, 168, 16, '#ffd27a');
  } else if (kind === 'aliga') {
    g.fillStyle = tc('#6a4a3a'); g.beginPath(); g.moveTo(0, 50); g.quadraticCurveTo(70, 0, 120, 55); g.quadraticCurveTo(190, 0, 260, 50); g.quadraticCurveTo(190, 40, 140, 80); g.lineTo(120, 80); g.quadraticCurveTo(70, 40, 0, 50); g.fill(); g.stroke();
    E(130, 68, 22, 16, tc('#8a6a4a')); E(130, 92, 14, 18, tc('#5a3a2a'));
  } else if (kind === 'esglesia') {
    // Llívia: the fortified church on its hill, among houses
    const hill = new Path2D(); hill.moveTo(0, 520); hill.quadraticCurveTo(80, 330, 210, 310); hill.quadraticCurveTo(340, 330, 420, 520); hill.closePath();
    g.fillStyle = tc('#4f7a5a'); g.fill(hill); g.stroke(hill);
    g.save(); g.clip(hill); hatch(g, 200, 300, 420, 520, { gap: 6, col: 'rgba(30,20,70,0.35)' }); g.restore();
    const wall = tc('#d8c4a4'), shade = tc('#b49c88');
    R(150, 150, 70, 180, wall); g.fillStyle = shade; g.fillRect(185, 150, 35, 180); g.strokeRect(150, 150, 70, 180); // tower
    for (let k = 0; k < 5; k++) R(146 + k * 16, 136, 10, 14, wall);
    R(220, 220, 130, 110, wall); poly([[214, 220], [285, 180], [356, 220]], tc('#6e6a86'));
    R(176, 186, 16, 26, '#ffcf6a'); R(240, 250, 16, 26, '#ffcf6a'); R(300, 250, 16, 26, '#ffcf6a');
    for (const [x, w, h] of [[60, 80, 70], [100, 60, 90], [330, 70, 80], [20, 60, 60]]) { R(x, 330 - h + 40, w, h, wall); poly([[x - 6, 330 - h + 40], [x + w / 2, 330 - h + 10], [x + w + 6, 330 - h + 40]], tc('#6e6a86')); R(x + w * 0.35, 330 - h + 60, 12, 18, '#ffcf6a'); }
  }
  return cutout(c, { ink: 0, margin: 7 });
}

// ---------------------------------------------------------------- village sign (painted board on a post)
export function paintSign(name, minor) {
  const fs = minor ? 30 : 40, pad = fs * 0.55;
  const m = mk(10, 10).getContext('2d'); m.font = `italic 700 ${fs}px ${SERIF}`;
  const tw = m.measureText(name).width;
  const W = Math.ceil(tw + pad * 2 + 20), H = Math.ceil(fs * 1.55 + 20);
  const c = mk(W, H), g = c.getContext('2d');
  g.translate(10, 10);
  const w = W - 20, h = H - 20;
  g.fillStyle = minor ? '#f3e7cc' : '#fbf2dc'; g.strokeStyle = INK; g.lineWidth = 3;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(w - h * 0.35, 0); g.lineTo(w, h / 2); g.lineTo(w - h * 0.35, h); g.lineTo(0, h); g.closePath(); g.fill(); g.stroke();
  g.strokeStyle = minor ? '#6a8a5a' : '#b33b32'; g.lineWidth = 2; g.beginPath(); g.moveTo(5, 5); g.lineTo(w - h * 0.35 - 2, 5); g.lineTo(w - 7, h / 2); g.lineTo(w - h * 0.35 - 2, h - 5); g.lineTo(5, h - 5); g.closePath(); g.stroke();
  g.fillStyle = INK; g.font = `italic 700 ${fs}px ${SERIF}`; g.textBaseline = 'middle'; g.fillText(name, pad * 0.8, h / 2 + 2);
  return { canvas: c, aspect: W / H };
}

// ---------------------------------------------------------------- proscenium, floor, table
export function paintProscenium(W, H, geom) {
  // geom in stage units: { w, h, y0, ow, oh } – opening ow x oh with its bottom at stage y=0; canvas covers y0..y0+h
  const c = mk(W, H), g = c.getContext('2d'), s = W / geom.w;
  const X = (x) => (x + geom.w / 2) * s, Y = (y) => H - (y - geom.y0) * s;
  const gold = (y0, y1) => { const gr = g.createLinearGradient(0, y0, 0, y1); gr.addColorStop(0, '#f8e08a'); gr.addColorStop(0.45, '#d9a441'); gr.addColorStop(1, '#8a5a1a'); return gr; };
  const red = '#a3283a', redD = '#7a1a2c', cream = '#f3e3c0';
  g.lineJoin = 'round'; g.lineCap = 'round';
  // main body
  g.fillStyle = red; g.fillRect(0, 0, W, H);
  // damask on the red
  g.fillStyle = 'rgba(255,200,160,0.07)';
  for (let y = 10; y < H; y += 46) for (let x = (y / 46) % 2 ? 0 : 23; x < W; x += 46) { g.beginPath(); g.moveTo(x, y - 12); g.quadraticCurveTo(x + 10, y, x, y + 12); g.quadraticCurveTo(x - 10, y, x, y - 12); g.fill(); }
  const ox0 = X(-geom.ow / 2), ox1 = X(geom.ow / 2), oy0 = Y(geom.oh), oy1 = Y(0);
  // pilasters
  for (const side of [-1, 1]) {
    const px0 = side < 0 ? X(-geom.w / 2) + s * 0.03 : ox1 + s * 0.02, px1 = side < 0 ? ox0 - s * 0.02 : X(geom.w / 2) - s * 0.03;
    const top = Y(geom.oh + 0.12), bot = Y(-0.05);
    g.fillStyle = cream; g.fillRect(px0, top, px1 - px0, bot - top);
    const mg = g.createLinearGradient(px0, 0, px1, 0); mg.addColorStop(0, 'rgba(230,180,170,0.6)'); mg.addColorStop(0.5, 'rgba(255,245,230,0)'); mg.addColorStop(1, 'rgba(200,160,170,0.5)');
    g.fillStyle = mg; g.fillRect(px0, top, px1 - px0, bot - top);
    // marble veins
    g.strokeStyle = 'rgba(170,120,130,0.45)'; g.lineWidth = 1.4;
    const r = rng(side + 5); for (let k = 0; k < 9; k++) { g.beginPath(); let x = px0 + r() * (px1 - px0), y = top + r() * (bot - top); g.moveTo(x, y); for (let j = 0; j < 5; j++) { x += (r() - 0.5) * 24; y += 20 + r() * 30; g.lineTo(x, y); } g.stroke(); }
    // fluting
    g.strokeStyle = 'rgba(140,100,90,0.35)'; g.lineWidth = 2; for (let k = 1; k < 4; k++) { const x = px0 + ((px1 - px0) * k) / 4; g.beginPath(); g.moveTo(x, top + 40); g.lineTo(x, bot - 40); g.stroke(); }
    g.strokeStyle = gold(top, bot); g.lineWidth = 7; g.strokeRect(px0, top, px1 - px0, bot - top);
    g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(px0 - 3.5, top - 3.5, px1 - px0 + 7, bot - top + 7);
    // capital & base
    const cx = (px0 + px1) / 2;
    for (const [yy, hh] of [[top, 26], [bot - 26, 26]]) { g.fillStyle = gold(yy, yy + hh); g.fillRect(px0 - 8, yy, px1 - px0 + 16, hh); g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(px0 - 8, yy, px1 - px0 + 16, hh); }
    for (const dx of [-1, 1]) { g.fillStyle = gold(top - 10, top + 30); g.beginPath(); g.arc(cx + dx * (px1 - px0) * 0.3, top + 12, 10, 0, 7); g.fill(); g.stroke(); }
    // flower garland down the pilaster
    for (let k = 0; k < 7; k++) { const yy = top + 70 + k * ((bot - top - 140) / 6); flower5(g, cx, yy, 9, ['#ffffff', '#5b7fe0', '#f6d04d', '#e86a8a'][k % 4]); g.fillStyle = '#5fae5a'; g.strokeStyle = INK; g.lineWidth = 1.2; for (const dx of [-1, 1]) { g.beginPath(); g.ellipse(cx + dx * 14, yy + 8, 9, 4, dx * 0.6, 0, 7); g.fill(); g.stroke(); } }
  }
  // arch top: scalloped valance of painted drapery + gold scroll frame
  const vy = oy0, vh = s * 0.17;
  // cut the opening
  g.save(); g.globalCompositeOperation = 'destination-out'; g.fillRect(ox0, oy0, ox1 - ox0, oy1 - oy0 + 2); g.restore();
  // gold inner frame around opening
  g.strokeStyle = gold(oy0 - 20, oy1); g.lineWidth = 10; g.strokeRect(ox0 - 5, oy0 - 5, ox1 - ox0 + 10, oy1 - oy0 + 6);
  g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(ox0 - 10, oy0 - 10, ox1 - ox0 + 20, oy1 - oy0 + 12);
  // valance swags (painted, in front of the curtain)
  const n = 5, sw = (ox1 - ox0) / n;
  for (let k = 0; k < n; k++) {
    const x0 = ox0 + k * sw, x1 = x0 + sw;
    g.fillStyle = k % 2 ? '#b33040' : '#a3283a'; g.strokeStyle = INK; g.lineWidth = 2.4;
    g.beginPath(); g.moveTo(x0, vy - 4); g.lineTo(x1, vy - 4); g.quadraticCurveTo((x0 + x1) / 2, vy + vh * 1.5, x0, vy - 4); g.fill(); g.stroke();
    g.strokeStyle = 'rgba(60,10,20,0.45)'; g.lineWidth = 1.5; for (const f of [0.35, 0.65, 0.9]) { g.beginPath(); g.moveTo(x0 + sw * 0.1, vy); g.quadraticCurveTo((x0 + x1) / 2, vy + vh * 1.5 * f, x1 - sw * 0.1, vy); g.stroke(); }
    // gold fringe along swag
    g.strokeStyle = '#e2b24f'; g.lineWidth = 2;
    for (let t = 0.04; t < 0.97; t += 0.035) { const x = x0 + (x1 - x0) * t, y = vy - 4 + 2 * t * (1 - t) * (vh * 1.5 + 4); g.beginPath(); g.moveTo(x, y - 2); g.lineTo(x, y + 9); g.stroke(); }
    // tassel
    g.fillStyle = gold(vy, vy + 40); g.strokeStyle = INK; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x1, vy - 2); g.lineTo(x1 - 7, vy + 32); g.lineTo(x1 + 7, vy + 32); g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.arc(x1, vy + 4, 6, 0, 7); g.fill(); g.stroke();
  }
  // upper frieze with scrollwork
  const fy0 = Y(geom.oh + 0.12), top = 0;
  g.fillStyle = cream; g.fillRect(X(-geom.w / 2) + 6, fy0 - s * 0.16, W - 12, s * 0.12);
  g.strokeStyle = gold(fy0 - s * 0.16, fy0); g.lineWidth = 5; g.strokeRect(X(-geom.w / 2) + 6, fy0 - s * 0.16, W - 12, s * 0.12);
  // running scrolls
  g.strokeStyle = '#c99234'; g.lineWidth = 4;
  for (let x = X(-geom.w / 2) + 40; x < W - 40; x += 64) { const yy = fy0 - s * 0.1; g.beginPath(); g.arc(x, yy, 14, Math.PI * 0.2, Math.PI * 1.8); g.stroke(); g.beginPath(); g.moveTo(x + 13, yy + 6); g.quadraticCurveTo(x + 32, yy + 20, x + 50, yy); g.stroke(); flower5(g, x, yy, 4, '#5b7fe0'); }
  // crown: cartouche "LA CERDANYA" with scrolls, sun & moon medallions, little sheep and cow
  const cy = Y(geom.oh + 0.12) - s * 0.16;
  const cw = s * 1.15, chh = s * 0.32, ccx = W / 2;
  // pediment shape
  g.fillStyle = red; g.strokeStyle = INK; g.lineWidth = 2.5;
  g.beginPath(); g.moveTo(X(-geom.w / 2) + 6, cy); g.bezierCurveTo(X(-0.6), cy - s * 0.02, X(-0.55), top + s * 0.12, ccx, top + s * 0.04); g.bezierCurveTo(X(0.55), top + s * 0.12, X(0.6), cy - s * 0.02, X(geom.w / 2) - 6, cy); g.closePath(); g.fill();
  g.strokeStyle = gold(top, cy); g.lineWidth = 8; g.stroke(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
  // big scrolls flanking the cartouche
  for (const d of [-1, 1]) {
    g.strokeStyle = gold(cy - chh, cy); g.lineWidth = 12;
    g.beginPath(); g.moveTo(ccx + d * cw * 0.45, cy - chh * 0.55); g.bezierCurveTo(ccx + d * cw * 0.7, cy - chh * 1.2, ccx + d * cw * 0.95, cy - chh * 0.1, ccx + d * cw * 0.78, cy - chh * 0.2); g.stroke();
    g.beginPath(); g.arc(ccx + d * cw * 0.74, cy - chh * 0.32, 16, 0, 7); g.stroke();
    g.strokeStyle = INK; g.lineWidth = 2; g.beginPath(); g.arc(ccx + d * cw * 0.74, cy - chh * 0.32, 22, 0, 7); g.stroke();
    // medallions: sun (left) moon (right)
    const mx = ccx + d * s * 0.98, my = cy - s * 0.06;
    g.fillStyle = cream; g.beginPath(); g.arc(mx, my, s * 0.085, 0, 7); g.fill(); g.strokeStyle = gold(my - 40, my + 40); g.lineWidth = 7; g.stroke(); g.strokeStyle = INK; g.lineWidth = 2; g.stroke();
    if (d < 0) { g.fillStyle = '#f6c34a'; g.beginPath(); g.arc(mx, my, s * 0.04, 0, 7); g.fill(); g.stroke(); g.strokeStyle = '#d9962e'; g.lineWidth = 2.5; for (let k = 0; k < 10; k++) { const a = (k / 10) * 6.283; g.beginPath(); g.moveTo(mx + Math.cos(a) * s * 0.05, my + Math.sin(a) * s * 0.05); g.lineTo(mx + Math.cos(a) * s * 0.068, my + Math.sin(a) * s * 0.068); g.stroke(); } }
    else { g.fillStyle = '#2f3f7a'; g.beginPath(); g.arc(mx, my, s * 0.07, 0, 7); g.fill(); g.fillStyle = '#fff1c0'; g.beginPath(); g.arc(mx - s * 0.008, my, s * 0.045, 0, 7); g.fill(); g.fillStyle = '#2f3f7a'; g.beginPath(); g.arc(mx + s * 0.012, my - s * 0.01, s * 0.04, 0, 7); g.fill(); g.fillStyle = '#fff1c0'; star(g, mx + s * 0.04, my + s * 0.03, 2.5); }
  }
  // cartouche
  g.fillStyle = cream; g.strokeStyle = INK; g.lineWidth = 2.5;
  const cartouche = () => { g.beginPath(); g.moveTo(ccx - cw * 0.45, cy - chh * 0.5); g.bezierCurveTo(ccx - cw * 0.5, cy - chh * 1.05, ccx - cw * 0.2, cy - chh * 0.95, ccx, cy - chh * 1.18); g.bezierCurveTo(ccx + cw * 0.2, cy - chh * 0.95, ccx + cw * 0.5, cy - chh * 1.05, ccx + cw * 0.45, cy - chh * 0.5); g.bezierCurveTo(ccx + cw * 0.5, cy + chh * 0.05, ccx + cw * 0.2, cy - chh * 0.05, ccx, cy + chh * 0.12); g.bezierCurveTo(ccx - cw * 0.2, cy - chh * 0.05, ccx - cw * 0.5, cy + chh * 0.05, ccx - cw * 0.45, cy - chh * 0.5); g.closePath(); };
  cartouche(); g.fill(); g.strokeStyle = gold(cy - chh * 1.2, cy + chh * 0.1); g.lineWidth = 11; g.stroke(); g.strokeStyle = INK; g.lineWidth = 2.2; g.stroke();
  g.fillStyle = '#a3283a'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 ${Math.round(s * 0.115)}px ${SERIF}`;
  if (g.letterSpacing !== undefined) g.letterSpacing = `${Math.round(s * 0.012)}px`;
  g.fillText('LA CERDANYA', ccx, cy - chh * 0.52);
  if (g.letterSpacing !== undefined) g.letterSpacing = '0px';
  g.font = `italic 600 ${Math.round(s * 0.042)}px ${SERIF}`; g.fillStyle = '#6a4a2a';
  g.fillText('teatre de la vall · en cinc actes', ccx, cy - chh * 0.12);
  // crest flower bouquet on top
  for (let k = -3; k <= 3; k++) flower5(g, ccx + k * 16, cy - chh * 1.22 - Math.abs(k) * -3 - 10, 7, ['#e86a8a', '#ffffff', '#5b7fe0', '#f6d04d'][(k + 4) % 4]);
  // stage front (apron face) and box base
  const ay0 = Y(0), ay1 = H;
  g.fillStyle = '#5a2a2e'; g.fillRect(0, ay0 + 2, W, ay1 - ay0);
  g.fillStyle = gold(ay0, ay0 + 16); g.fillRect(0, ay0 + 2, W, 14); g.strokeStyle = INK; g.lineWidth = 2; g.strokeRect(-2, ay0 + 2, W + 4, 14);
  // panel with garland
  const py0 = ay0 + 30, py1 = ay1 - 22;
  g.fillStyle = '#7a2a34'; g.fillRect(X(-0.95), py0, X(0.95) - X(-0.95), py1 - py0);
  g.strokeStyle = gold(py0, py1); g.lineWidth = 6; g.strokeRect(X(-0.95), py0, X(0.95) - X(-0.95), py1 - py0);
  g.strokeStyle = INK; g.lineWidth = 1.8; g.strokeRect(X(-0.95) - 4, py0 - 4, X(0.95) - X(-0.95) + 8, py1 - py0 + 8);
  for (let k = 0; k < 6; k++) { const x0 = X(-0.95) + ((X(0.95) - X(-0.95)) * k) / 6, x1 = x0 + (X(0.95) - X(-0.95)) / 6; g.strokeStyle = '#5fae5a'; g.lineWidth = 6; g.beginPath(); g.moveTo(x0 + 8, py0 + 10); g.quadraticCurveTo((x0 + x1) / 2, py1 - 8, x1 - 8, py0 + 10); g.stroke(); flower5(g, x1 - 8, py0 + 12, 8, '#f6d04d'); }
  g.fillStyle = '#f3d27a'; g.font = `italic 700 ${Math.round(s * 0.06)}px ${SERIF}`; g.textAlign = 'center';
  g.fillText('Teatret', W / 2, (py0 + py1) / 2 + 4);
  // outer gold edge of the whole front
  g.strokeStyle = gold(0, H); g.lineWidth = 6; g.strokeRect(3, cy, W - 6, H - cy - 3);
  paperize(c, 0.06, 9);
  return c;
}
function flower5(g, x, y, s, col) {
  g.fillStyle = col; g.strokeStyle = INK; g.lineWidth = 1.2; g.beginPath();
  for (let p = 0; p < 5; p++) { const a = (p / 5) * Math.PI * 2 - 1.57; g.moveTo(x + Math.cos(a) * s + s * 0.55, y + Math.sin(a) * s); g.arc(x + Math.cos(a) * s, y + Math.sin(a) * s, s * 0.55, 0, 7); }
  g.fill(); g.stroke(); g.fillStyle = '#f4b73a'; g.beginPath(); g.arc(x, y, s * 0.4, 0, 7); g.fill();
}
export function paintFloor(W, H, grooves) {
  // grooves: list of v (0..1 from front to back) where wing grooves cross the stage
  const c = mk(W, H), g = c.getContext('2d'), r = rng(3);
  g.fillStyle = '#b98a5a'; g.fillRect(0, 0, W, H);
  const n = 14;
  for (let k = 0; k < n; k++) {
    const x0 = (k / n) * W; g.fillStyle = ['#c4935e', '#b5854f', '#bd8e5a', '#ad7f4c'][k % 4]; g.fillRect(x0, 0, W / n, H);
    g.strokeStyle = 'rgba(90,50,30,0.25)'; g.lineWidth = 1.2; for (let j = 0; j < 6; j++) { const x = x0 + r() * (W / n); g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 6, H * 0.3, x - 6, H * 0.6, x + 3, H); g.stroke(); }
    g.strokeStyle = 'rgba(60,30,20,0.7)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x0, 0); g.lineTo(x0, H); g.stroke();
  }
  for (const v of grooves) { const y = (1 - v) * H; g.fillStyle = 'rgba(40,20,15,0.75)'; g.fillRect(0, y - 3, W, 6); g.fillStyle = 'rgba(255,220,170,0.25)'; g.fillRect(0, y + 3, W, 2); }
  return c;
}
export function paintTable(W, H) {
  const c = mk(W, H), g = c.getContext('2d'), r = rng(11);
  g.fillStyle = '#6a3e26'; g.fillRect(0, 0, W, H);
  for (let k = 0; k < 7; k++) {
    const y0 = (k / 7) * H; g.fillStyle = ['#6e4128', '#653a23', '#73452a'][k % 3]; g.fillRect(0, y0, W, H / 7);
    g.strokeStyle = 'rgba(40,20,10,0.35)'; g.lineWidth = 1.5; for (let j = 0; j < 10; j++) { const y = y0 + r() * (H / 7); g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= W; x += W / 8) g.lineTo(x, y + (r() - 0.5) * 6); g.stroke(); }
    g.strokeStyle = 'rgba(25,12,6,0.8)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, y0); g.lineTo(W, y0); g.stroke();
  }
  return c;
}
export function paintRoom(W, H) {
  const c = mk(W, H), g = c.getContext('2d');
  const gr = g.createRadialGradient(W / 2, H * 0.5, 10, W / 2, H * 0.5, W * 0.7);
  gr.addColorStop(0, '#5a2e2a'); gr.addColorStop(0.5, '#3a1d1d'); gr.addColorStop(1, '#170c0e');
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  g.fillStyle = 'rgba(255,200,150,0.05)';
  for (let y = 0; y < H; y += 60) for (let x = (y / 60) % 2 ? 0 : 30; x < W; x += 60) { g.beginPath(); g.moveTo(x, y - 18); g.quadraticCurveTo(x + 14, y, x, y + 18); g.quadraticCurveTo(x - 14, y, x, y - 18); g.fill(); }
  return c;
}
