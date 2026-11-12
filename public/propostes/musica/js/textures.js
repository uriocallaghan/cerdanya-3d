// Procedural material textures, painted on canvases at start-up (no image files).
import * as THREE from 'three';

function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
function noise2(seed) {
  const r = rng(seed), P = new Float32Array(256 * 256); for (let i = 0; i < P.length; i++) P[i] = r();
  const n = (x, y) => { const ix = Math.floor(x), iy = Math.floor(y); let fx = x - ix, fy = y - iy; fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
    const a = P[((iy & 255) << 8) | (ix & 255)], b = P[((iy & 255) << 8) | ((ix + 1) & 255)], c = P[(((iy + 1) & 255) << 8) | (ix & 255)], d = P[(((iy + 1) & 255) << 8) | ((ix + 1) & 255)];
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy; };
  return { n, fbm: (x, y, o = 4) => { let v = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { v += a * n(x * f, y * f); a *= 0.5; f *= 2.02; } return v; } };
}
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function tex(c, { repeat = false, srgb = true, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

// Walnut with figured grain; `border` draws marquetry stringing (boxwood + ebony lines) round the edge.
export function woodTexture({ w = 512, h = 512, seed = 1, base = [112, 62, 32], border = true, medallion = false, grainScale = 1 } = {}) {
  const c = canvas(w, h), ctx = c.getContext('2d'), id = ctx.createImageData(w, h), N = noise2(seed);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const u = x / w, v = y / h;
    const warp = N.fbm(u * 3, v * 9) * 2.2 + N.fbm(u * 0.8 + 5, v * 2) * 1.5;
    const g = Math.sin((v * 46 * grainScale + warp * 4.5) * Math.PI);
    const ring = 0.5 + 0.5 * g, fine = N.n(u * 160, v * 6 + warp * 3);
    const fig = N.fbm(u * 6 + 11, v * 2.5);
    let k = 0.78 + ring * 0.2 + (fine - 0.5) * 0.16 + (fig - 0.5) * 0.25;
    const pore = N.n(u * 380, v * 40) > 0.86 ? 0.82 : 1;
    k *= pore;
    const i = (y * w + x) * 4;
    id.data[i] = Math.min(255, base[0] * k * 1.05); id.data[i + 1] = Math.min(255, base[1] * k); id.data[i + 2] = Math.min(255, base[2] * k * 0.95); id.data[i + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  if (border) {
    const m = Math.round(w * 0.055);
    const line = (inset, col, lw) => { ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.strokeRect(inset, inset * (h / w), w - 2 * inset, h - 2 * inset * (h / w)); };
    line(m, '#2a170c', 5); line(m, '#e9cf96', 3); line(m + 6, '#2a170c', 1.5);
    // corner fans
    ctx.fillStyle = '#e4c88c';
    for (const [cx, cy, a] of [[m, m * h / w, 0], [w - m, m * h / w, Math.PI / 2], [w - m, h - m * h / w, Math.PI], [m, h - m * h / w, -Math.PI / 2]]) {
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(a);
      for (let k = 0; k < 5; k++) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, w * 0.06, (k * Math.PI) / 10 + 0.04, ((k + 1) * Math.PI) / 10 - 0.04); ctx.closePath(); ctx.globalAlpha = k % 2 ? 0.9 : 0.6; ctx.fill(); }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
  if (medallion) { // an inlaid edelweiss-like star flower in boxwood and holly
    ctx.save(); ctx.translate(w / 2, h / 2);
    ctx.fillStyle = '#3a2210'; ctx.beginPath(); ctx.ellipse(0, 0, w * 0.2, h * 0.2, 0, 0, 7); ctx.fill();
    ctx.strokeStyle = '#e9cf96'; ctx.lineWidth = 3; ctx.stroke();
    for (let k = 0; k < 10; k++) { ctx.rotate(Math.PI / 5); ctx.fillStyle = k % 2 ? '#f1e2bd' : '#e1c68c'; ctx.beginPath(); ctx.ellipse(0, -w * 0.09, w * 0.025, w * 0.075, 0, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#c8a050'; ctx.beginPath(); ctx.arc(0, 0, w * 0.03, 0, 7); ctx.fill();
    ctx.restore();
  }
  return tex(c);
}

export function velvetTexture(color = [120, 22, 38], seed = 3) {
  const w = 256, c = canvas(w, w), ctx = c.getContext('2d'), id = ctx.createImageData(w, w), N = noise2(seed), r = rng(seed);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const k = 0.82 + N.fbm(x / 24, y / 24) * 0.25 + (r() - 0.5) * 0.12;
    const i = (y * w + x) * 4; id.data[i] = color[0] * k; id.data[i + 1] = color[1] * k; id.data[i + 2] = color[2] * k; id.data[i + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  return tex(c, { repeat: true });
}

// The side of the diorama "cake": turf lip, rich soil strata with pebbles and roots.
export function soilTexture() {
  const w = 1024, h = 128, c = canvas(w, h), ctx = c.getContext('2d'), N = noise2(8), r = rng(8);
  const id = ctx.createImageData(w, h);
  const layers = [[0.0, [96, 150, 70]], [0.13, [78, 120, 58]], [0.2, [118, 84, 52]], [0.42, [140, 104, 66]], [0.6, [112, 78, 50]], [0.8, [92, 64, 44]], [1.01, [80, 56, 40]]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = y / h + (N.fbm(x / 60, y / 30) - 0.5) * 0.08;
    let a = layers[0], b = layers[1];
    for (let k = 0; k < layers.length - 1; k++) if (v >= layers[k][0] && v < layers[k + 1][0]) { a = layers[k]; b = layers[k + 1]; }
    const t = Math.min(1, Math.max(0, (v - a[0]) / (b[0] - a[0])));
    const tt = t < 0.8 ? 0 : (t - 0.8) / 0.2;
    const k = 0.9 + N.n(x / 3, y / 3) * 0.2;
    const i = (y * w + x) * 4;
    for (let ch = 0; ch < 3; ch++) id.data[i + ch] = (a[1][ch] * (1 - tt) + b[1][ch] * tt) * k;
    id.data[i + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  for (let k = 0; k < 420; k++) { // pebbles
    const x = r() * w, y = h * (0.25 + r() * 0.75), s = 1 + r() * 3.2;
    { const g = 120 + r() * 70; ctx.fillStyle = `rgb(${g + 8},${g},${g - 10})`; }
    ctx.beginPath(); ctx.ellipse(x, y, s * 1.3, s, r() * 3, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,240,0.35)'; ctx.beginPath(); ctx.ellipse(x - s * 0.3, y - s * 0.3, s * 0.5, s * 0.35, 0, 0, 7); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(60,40,24,0.5)'; ctx.lineWidth = 0.8; // roots
  for (let k = 0; k < 90; k++) { let x = r() * w, y = h * 0.16; ctx.beginPath(); ctx.moveTo(x, y); for (let s = 0; s < 6; s++) { x += (r() - 0.5) * 6; y += r() * 4; ctx.lineTo(x, y); } ctx.stroke(); }
  // grass fringe over the lip
  for (let x = 0; x < w; x += 1.2) { const hh = 4 + r() * 9; ctx.strokeStyle = `rgba(${110 + r() * 60},${170 + r() * 40},${70 + r() * 30},0.9)`; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + (r() - 0.5) * 3, hh); ctx.stroke(); }
  const t = tex(c, { repeat: true }); t.repeat.set(3, 1); return t;
}

// Cherry table top with soft planks
export function tableTexture() {
  const w = 1024, c = canvas(w, w), ctx = c.getContext('2d'), id = ctx.createImageData(w, w), N = noise2(21);
  for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
    const plank = Math.floor(y / 128), py = (y % 128) / 128;
    const warp = N.fbm(x / 300 + plank * 7, py * 2 + plank) * 3;
    const g = 0.5 + 0.5 * Math.sin((py * 9 + warp * 2.4 + x / 900) * Math.PI * 2);
    let k = 0.8 + g * 0.14 + (N.n(x / 2, y / 40) - 0.5) * 0.12 + (N.fbm(x / 160 + plank * 3, y / 60) - 0.5) * 0.25;
    if (py < 0.012 || py > 0.988) k *= 0.55;
    const i = (y * w + x) * 4; id.data[i] = 172 * k; id.data[i + 1] = 112 * k; id.data[i + 2] = 64 * k; id.data[i + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  const t = tex(c, { repeat: true, aniso: 8 }); t.repeat.set(3, 3); return t;
}

// A crocheted doily (lace) as an alpha texture: concentric scallops and holes.
export function doilyTexture() {
  const w = 1024, c = canvas(w, w), ctx = c.getContext('2d'); const cx = w / 2;
  ctx.translate(cx, cx);
  ctx.fillStyle = '#fbf6ea';
  ctx.beginPath(); for (let a = 0; a <= 2 * Math.PI + 0.01; a += 0.01) { const r = cx * 0.94 + Math.cos(a * 36) * cx * 0.035; ctx.lineTo(r * Math.cos(a), r * Math.sin(a)); } ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  for (const [rr, n, s] of [[0.86, 36, 0.032], [0.76, 48, 0.02], [0.66, 30, 0.035], [0.55, 40, 0.018], [0.45, 24, 0.03], [0.34, 30, 0.016], [0.24, 12, 0.035]]) {
    for (let k = 0; k < n; k++) { const a = (k / n) * Math.PI * 2 + rr; ctx.beginPath(); ctx.ellipse(rr * cx * Math.cos(a), rr * cx * Math.sin(a), s * cx * 1.4, s * cx * 0.7, a, 0, 7); ctx.fill(); }
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.strokeStyle = 'rgba(200,190,170,0.6)'; ctx.lineWidth = 2;
  for (const rr of [0.81, 0.71, 0.6, 0.5, 0.4, 0.29, 0.19]) { ctx.beginPath(); ctx.arc(0, 0, rr * cx, 0, 7); ctx.stroke(); }
  return tex(c);
}

// Engraved brass plaque text (for the front plate)
export function plaqueTexture(text, sub) {
  const w = 512, h = 128, c = canvas(w, h), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#f0d58c'); g.addColorStop(0.5, '#c79a46'); g.addColorStop(1, '#9c7130');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#7a5622'; ctx.lineWidth = 4; ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = 'italic 600 54px Georgia, "Iowan Old Style", Palatino, serif';
  ctx.fillStyle = 'rgba(255,240,200,0.6)'; ctx.fillText(text, w / 2 + 1, h / 2 - 8 + 2);
  ctx.fillStyle = '#4a3212'; ctx.fillText(text, w / 2, h / 2 - 8);
  if (sub) { ctx.font = '600 20px Georgia, serif'; ctx.fillStyle = '#5a3d16'; ctx.fillText(sub, w / 2, h - 26); }
  return tex(c);
}

// The room: warm plaster wall with a window of summer sky (seen soft, out of focus) for the backdrop + env.
export function roomTexture() {
  const w = 1024, h = 512, c = canvas(w, h), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#8a6a4c'); g.addColorStop(0.45, '#c8a27a'); g.addColorStop(0.62, '#a37b56'); g.addColorStop(1, '#3a2418');
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  return tex(c);
}

// The lid lining: velvet with a couched gold-thread border and little embroidered stars at the corners.
export function lidVelvetTexture() {
  const w = 512, h = 512, c = canvas(w, h), ctx = c.getContext('2d'), id = ctx.createImageData(w, h), N = noise2(14), r = rng(14);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const k = 0.8 + N.fbm(x / 40, y / 40) * 0.3 + (r() - 0.5) * 0.1;
    const i = (y * w + x) * 4; id.data[i] = 92 * k; id.data[i + 1] = 16 * k; id.data[i + 2] = 30 * k; id.data[i + 3] = 255;
  }
  ctx.putImageData(id, 0, 0);
  const m = 34;
  for (const [off, lw, col] of [[0, 5, '#6e4a14'], [0, 3, '#e8c46a'], [10, 1.5, '#d2a94e']]) {
    ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); ctx.roundRect(m + off, m + off, w - 2 * (m + off), h - 2 * (m + off), 16); ctx.stroke();
  }
  ctx.setLineDash([3, 4]); ctx.strokeStyle = 'rgba(255,230,160,.5)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect(m - 3, m - 3, w - 2 * m + 6, h - 2 * m + 6, 18); ctx.stroke(); ctx.setLineDash([]);
  for (const [x, y] of [[m + 26, m + 26], [w - m - 26, m + 26], [m + 26, h - m - 26], [w - m - 26, h - m - 26]]) {
    ctx.save(); ctx.translate(x, y);
    for (let k = 0; k < 8; k++) { ctx.rotate(Math.PI / 4); ctx.fillStyle = k % 2 ? '#f3e7c8' : '#e2cf9e'; ctx.beginPath(); ctx.ellipse(0, -7, 2.4, 6.5, 0, 0, 7); ctx.fill(); }
    ctx.fillStyle = '#e8b84a'; ctx.beginPath(); ctx.arc(0, 0, 3, 0, 7); ctx.fill(); ctx.restore();
  }
  return tex(c);
}

// Sunlight from a four-paned window falling across the table, with a few leaf dapples.
export function sunPatchTexture() {
  const w = 1024, c = canvas(w, w), ctx = c.getContext('2d'), r = rng(31);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, w);
  const pane = (x, y, pw, ph) => {
    const g = ctx.createLinearGradient(x, y, x + pw, y + ph); g.addColorStop(0, 'rgba(255,214,150,0.9)'); g.addColorStop(1, 'rgba(255,190,120,0.75)');
    ctx.fillStyle = g; ctx.fillRect(x, y, pw, ph);
  };
  ctx.save(); ctx.translate(w / 2, w / 2); ctx.transform(1, 0.0, -0.35, 1, 0, 0);
  const PW = 330, PH = 300, M = 26;
  pane(-PW - M / 2, -PH - M / 2, PW, PH); pane(M / 2, -PH - M / 2, PW, PH); pane(-PW - M / 2, M / 2, PW, PH); pane(M / 2, M / 2, PW, PH);
  ctx.restore();
  // leaves of a tree outside breaking the light
  ctx.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 70; k++) { const x = 600 + r() * 420, y = r() * 520, s = 10 + r() * 34; ctx.fillStyle = `rgba(0,0,0,${0.35 + r() * 0.5})`; ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.6, r() * 3, 0, 7); ctx.fill(); }
  ctx.globalCompositeOperation = 'source-over';
  // soften: draw scaled down and back up
  const s2 = canvas(128, 128); s2.getContext('2d').drawImage(c, 0, 0, 128, 128);
  const out = canvas(512, 512); const o = out.getContext('2d'); o.imageSmoothingQuality = 'high'; o.drawImage(s2, 0, 0, 512, 512);
  return tex(out);
}
