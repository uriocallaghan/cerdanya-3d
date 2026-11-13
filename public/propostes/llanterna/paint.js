// Paints one hand-coloured glass lantern slide from a real viewpoint of the valley.
// 1) column ray-cast of the real DEM from the viewpoint (depth + world position per pixel)
// 2) transparent-oil colouring from land classes, sun, atmospheric perspective, brush texture
// 3) black ink ridge lines, firs, poplars, villages, figures, lettering
// 4) glass: bubbles, scratches, painted border ring and hand-lettered title ribbon
import { GW, GH, MPP, lngToX, latToY, rng, hash2, noise, fbm, clamp, smooth, lerp, mkCanvas } from './util.js';
import { paintExtras } from './figures.js';

const SERIF = '"Baskerville","Hoefler Text","Iowan Old Style","Palatino","Georgia",serif';

// ---------------------------------------------------------------- ray cast
export function castView(T, cam, W, H) {
  const cx = lngToX(cam.lng), cy = latToY(cam.lat);
  const camH = cam.alt ?? T.heightAt(cx, cy) + cam.agl;
  const hd = cam.heading * Math.PI / 180;
  const fx = Math.sin(hd), fy = -Math.cos(hd), rx = Math.cos(hd), ry = Math.sin(hd);
  const f = (W / 2) / Math.tan(cam.fov * Math.PI / 360);
  const hor = H * cam.horizon, ex0 = cam.ex || 1.5, ex1 = cam.exFar || 2.3;
  const EX = (z) => ex0 + (ex1 - ex0) * smooth(40, 420, z);
  const N = W * H, zb = new Float32Array(N).fill(Infinity), wxb = new Float32Array(N), wyb = new Float32Array(N);
  const zmax = cam.far || 1100, k = 1 / (2 * 6371000) * 0.87 * MPP * MPP;
  for (let i = 0; i < W; i++) {
    const sx = (i + 0.5 - W / 2) / f, dx = fx + rx * sx, dy = fy + ry * sx;
    let ytop = H, pz = 0.05, px = cx, py = cy, psy = H * 4, z = cam.near || 0.25;
    while (z < zmax && ytop > 0) {
      const X = cx + dx * z, Y = cy + dy * z;
      if (X < 0 || Y < 0 || X >= GW - 1 || Y >= GH - 1) break;
      const hm = T.heightAt(X, Y) - z * z * k;
      const sy = hor - (hm - camH) * EX(z) / MPP * f / z;
      if (sy < ytop) {
        const top = Math.max(0, Math.ceil(sy)), span = psy - sy;
        for (let r = ytop - 1; r >= top; r--) {
          const a = span > 1e-6 ? clamp((r - sy) / span, 0, 1) : 0, o = r * W + i;
          zb[o] = z + (pz - z) * a; wxb[o] = X + (px - X) * a; wyb[o] = Y + (py - Y) * a;
        }
        ytop = top;
      }
      pz = z; px = X; py = Y; psy = sy;
      z += Math.max(0.1, z * 0.0045);
    }
  }
  const project = (X, Y, hm, out) => {
    const qx = X - cx, qy = Y - cy, z = qx * fx + qy * fy; if (z < 0.2) return false;
    const s = qx * rx + qy * ry; out.x = W / 2 + s / z * f; out.z = z;
    out.y = hor - (hm - z * z * k - camH) * EX(z) / MPP * f / z; return true;
  };
  return { zb, wx: wxb, wy: wyb, W, H, f, hor, cx, cy, camH, fx, fy, rx, ry, project };
}

// ---------------------------------------------------------------- palettes
const C = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const P = {
  golden: C('#e9bf4c'), straw: C('#eed58a'), light: C('#a6d05c'), fresh: C('#6dbb52'), deep: C('#3f9a4e'), plough: C('#c9946a'),
  forest: C('#2f7a52'), forestDeep: C('#1d5a4a'), alpine: C('#c3c66c'), alpGold: C('#d7be72'),
  rock: C('#c4ad9f'), rockShade: C('#8a7aa8'), snow: C('#fdfcff'), water: C('#3f9ee0'), lakeDeep: C('#2a78c8'),
};
function mix3(o, a, b, t) { o[0] = a[0] + (b[0] - a[0]) * t; o[1] = a[1] + (b[1] - a[1]) * t; o[2] = a[2] + (b[2] - a[2]) * t; }
function to3(o, a) { o[0] = a[0]; o[1] = a[1]; o[2] = a[2]; }
function toward(o, b, t) { o[0] += (b[0] - o[0]) * t; o[1] += (b[1] - o[1]) * t; o[2] += (b[2] - o[2]) * t; }

const SKY = {
  day: { top: C('#1f56c0'), mid: C('#4b95ea'), hor: C('#f6ecc6'), haze: C('#9fb0e6') },
  night: { top: C('#060c34'), mid: C('#13246a'), hor: C('#3a4f96'), haze: C('#2c3f86') },
  winter: { top: C('#3a6fcc'), mid: C('#7eaee6'), hor: C('#fbe0cf'), haze: C('#c4d2ee') },
};

// ---------------------------------------------------------------- aperture shapes (shared with the shader)
export function shapePath(g, sh, W, H, inset = 0) {
  const cx = sh.cx * W, cy = sh.cy * H, hw = sh.hw * W - inset, hh = sh.hh * H - inset;
  g.beginPath();
  if (sh.type === 'ellipse') { g.ellipse(cx, cy, hw, hh, 0, 0, Math.PI * 2); return; }
  const rt = Math.max(0, Math.min(sh.rt * W - inset, hw)), rb = Math.max(0, Math.min(sh.rb * W - inset, hw));
  const l = cx - hw, r = cx + hw, t = cy - hh, b = cy + hh;
  g.moveTo(l + rt, t); g.lineTo(r - rt, t); g.arc(r - rt, t + rt, rt, -Math.PI / 2, 0);
  g.lineTo(r, b - rb); g.arc(r - rb, b - rb, rb, 0, Math.PI / 2); g.lineTo(l + rb, b);
  g.arc(l + rb, b - rb, rb, Math.PI / 2, Math.PI); g.lineTo(l, t + rt); g.arc(l + rt, t + rt, rt, Math.PI, Math.PI * 1.5); g.closePath();
}

// ---------------------------------------------------------------- hand lettering
export function letter(g, text, x, y, size, opt = {}) {
  const r = rng(opt.seed ?? text.length * 977 + text.charCodeAt(0));
  g.save();
  g.font = `${opt.italic === false ? '' : 'italic '}${opt.weight || 400} ${size}px ${SERIF}`;
  g.textBaseline = 'alphabetic';
  const sp = opt.spacing ?? 0.02 * size;
  let w = 0; const ws = [];
  for (const ch of text) { const cw = g.measureText(ch).width + sp; ws.push(cw); w += cw; }
  w -= sp;
  let xx = opt.align === 'left' ? x : x - w / 2;
  const curve = opt.curve || 0; let i = 0;
  for (const ch of text) {
    const cw = ws[i++]; const u = (xx + cw / 2 - x) / Math.max(1, w / 2);
    const yy = y + (r() - 0.5) * 0.06 * size + curve * u * u * size;
    g.save(); g.translate(xx + cw / 2, yy); g.rotate((r() - 0.5) * 0.07 + curve * u * 0.35);
    if (opt.halo) { g.lineJoin = 'round'; g.lineWidth = opt.halo; g.strokeStyle = opt.haloColor || 'rgba(255,248,225,.85)'; g.strokeText(ch, -cw / 2 + sp / 2, 0); }
    g.fillStyle = opt.color || '#17110d'; g.fillText(ch, -cw / 2 + sp / 2, 0); g.restore();
    xx += cw;
  }
  g.restore();
  return w;
}

// ---------------------------------------------------------------- sprites
function fir(g, x, y, h, v, R, sunLeft) {
  const w = h * (0.36 + R() * 0.1), tiers = h > 14 ? 3 : 2;
  const night = v === 'night', winter = v === 'winter';
  const body = night ? '#0d1c3a' : winter ? '#1e4a45' : (R() < 0.5 ? '#235f4c' : '#1f5a49');
  const lit = night ? '#3b5c8a' : winter ? '#3c6f5c' : (R() < 0.5 ? '#4f9a5c' : '#5aa65e');
  g.beginPath();
  for (let k = 0; k < tiers; k++) {
    const ty = y - h * (k / tiers) * 0.8, tw = w * (1 - k / (tiers + 0.6)), tt = y - h * ((k + 1.4) / (tiers + 0.4));
    g.moveTo(x - tw / 2, ty); g.lineTo(x, Math.min(tt, y - h * 0.3)); g.lineTo(x + tw / 2, ty); g.closePath();
  }
  g.fillStyle = body; g.fill();
  if (h > 6) { g.lineWidth = Math.max(0.6, h * 0.045); g.strokeStyle = 'rgba(14,10,12,.75)'; g.stroke(); }
  // sunny side
  g.beginPath(); const s = sunLeft ? -1 : 1;
  for (let k = 0; k < tiers; k++) {
    const ty = y - h * (k / tiers) * 0.8, tw = w * (1 - k / (tiers + 0.6)), tt = y - h * ((k + 1.4) / (tiers + 0.4));
    g.moveTo(x, Math.min(tt, y - h * 0.3) + h * 0.06); g.lineTo(x + s * tw / 2 * 0.85, ty - h * 0.03); g.lineTo(x + s * tw * 0.12, ty - h * 0.05); g.closePath();
  }
  g.fillStyle = lit; g.fill();
  if (winter && h > 5) { g.fillStyle = 'rgba(250,250,255,.9)'; for (let k = 0; k < tiers; k++) { const ty = y - h * (k / tiers) * 0.8, tw = w * (1 - k / (tiers + 0.6)); g.fillRect(x - tw * 0.35, ty - h * 0.06, tw * 0.7, h * 0.05); } }
  if (night && h > 8 && R() < 0.15) { g.fillStyle = 'rgba(180,200,255,.5)'; g.fillRect(x - 0.5, y - h * 0.9, 1, h * 0.3); }
}
function tuft(g, x, y, s, v, R) {
  const night = v === 'night', winter = v === 'winter';
  if (winter && R() < 0.75) return;
  g.lineCap = 'round';
  g.strokeStyle = night ? 'rgba(10,20,50,.7)' : winter ? 'rgba(120,110,90,.7)' : (R() < 0.5 ? 'rgba(40,110,52,.85)' : 'rgba(70,140,50,.8)');
  g.lineWidth = Math.max(0.8, s * 0.11);
  g.beginPath();
  for (let k = 0; k < 4; k++) { const a = (k - 1.5) * 0.35 + (R() - 0.5) * 0.3; g.moveTo(x, y); g.quadraticCurveTo(x + Math.sin(a) * s * 0.4, y - s * 0.5, x + Math.sin(a) * s * 0.75, y - s * (0.7 + R() * 0.3)); }
  g.stroke();
  if (!night && !winter && R() < 0.38) {
    const cols = ['#fffdf2', '#ffe25a', '#f6a8c8', '#9cb8ff', '#ffffff', '#ffd23a'];
    g.fillStyle = cols[(R() * cols.length) | 0];
    g.beginPath(); g.arc(x + (R() - 0.5) * s * 0.6, y - s * (0.75 + R() * 0.3), Math.max(1, s * 0.16), 0, 7); g.fill();
    g.lineWidth = 0.6; g.strokeStyle = 'rgba(30,20,10,.5)'; g.stroke();
  }
}
function boulder(g, x, y, s, v, R) {
  g.beginPath(); g.moveTo(x - s * 0.5, y); g.quadraticCurveTo(x - s * 0.5, y - s * 0.5, x - s * 0.1, y - s * 0.55); g.quadraticCurveTo(x + s * 0.45, y - s * 0.5, x + s * 0.5, y); g.closePath();
  g.fillStyle = v === 'night' ? '#2a3058' : v === 'winter' ? '#f2f2ff' : '#c9b8ac'; g.fill(); g.lineWidth = Math.max(0.7, s * 0.06); g.strokeStyle = 'rgba(18,12,10,.8)'; g.stroke();
  g.beginPath(); g.moveTo(x + s * 0.05, y - s * 0.5); g.quadraticCurveTo(x + s * 0.4, y - s * 0.4, x + s * 0.45, y); g.lineTo(x + s * 0.1, y); g.closePath(); g.fillStyle = v === 'night' ? 'rgba(5,8,30,.4)' : 'rgba(110,100,160,.45)'; g.fill();
}
function poplar(g, x, y, h, v, R) {
  const w = h * 0.26; const night = v === 'night', winter = v === 'winter';
  g.beginPath(); g.ellipse(x, y - h * 0.55, w / 2, h * 0.5, 0, 0, Math.PI * 2);
  g.fillStyle = night ? '#16264c' : winter ? 'rgba(120,96,96,.75)' : (R() < 0.5 ? '#9cc84e' : '#b8cf52'); g.fill();
  g.lineWidth = Math.max(0.6, h * 0.04); g.strokeStyle = 'rgba(16,12,10,.7)'; g.stroke();
  if (!night && !winter) { g.beginPath(); g.ellipse(x - w * 0.14, y - h * 0.62, w * 0.22, h * 0.36, 0, 0, Math.PI * 2); g.fillStyle = 'rgba(232,240,140,.55)'; g.fill(); }
  g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - h * 0.12); g.strokeStyle = '#3a2a20'; g.lineWidth = Math.max(0.6, h * 0.05); g.stroke();
}
function house(g, x, y, s, v, R, church) {
  const night = v === 'night', winter = v === 'winter';
  const w = s * (0.9 + R() * 0.5), hgt = s * (0.55 + R() * 0.25), roofH = s * 0.42, dep = w * 0.45;
  const wall = night ? '#26305a' : '#f4e3bd', wallSh = night ? '#1a2246' : '#d9b89a';
  const roofCol = winter ? '#f6f6ff' : night ? '#141a38' : (R() < 0.72 ? (R() < 0.5 ? '#c4513a' : '#b84634') : '#5e6488');
  const roofSh = winter ? '#bcc6ec' : night ? '#0c1028' : '#8a3226';
  const ink = 'rgba(18,12,10,.85)', lw = Math.max(0.5, s * 0.07);
  g.lineWidth = lw; g.strokeStyle = ink; g.lineJoin = 'round';
  // side wall (shaded)
  g.beginPath(); g.moveTo(x + w / 2, y); g.lineTo(x + w / 2 + dep, y - dep * 0.35); g.lineTo(x + w / 2 + dep, y - hgt - dep * 0.35); g.lineTo(x + w / 2, y - hgt); g.closePath();
  g.fillStyle = wallSh; g.fill(); g.stroke();
  g.beginPath(); g.rect(x - w / 2, y - hgt, w, hgt); g.fillStyle = wall; g.fill(); g.stroke();
  // roof
  g.beginPath(); g.moveTo(x - w / 2 - s * 0.08, y - hgt); g.lineTo(x, y - hgt - roofH); g.lineTo(x + w / 2 + s * 0.08, y - hgt); g.closePath();
  g.fillStyle = roofCol; g.fill(); g.stroke();
  g.beginPath(); g.moveTo(x, y - hgt - roofH); g.lineTo(x + dep, y - hgt - roofH - dep * 0.35); g.lineTo(x + w / 2 + dep + s * 0.08, y - hgt - dep * 0.35); g.lineTo(x + w / 2 + s * 0.08, y - hgt); g.closePath();
  g.fillStyle = roofSh; g.fill(); g.stroke();
  if (s > 5) { // windows
    const lit = night && R() < 0.75;
    g.fillStyle = lit ? '#ffd45e' : night ? '#0b0f26' : '#3b3340';
    const ww = Math.max(1, s * 0.13);
    g.fillRect(x - w * 0.25 - ww / 2, y - hgt * 0.62, ww, ww * 1.3);
    if (w > s) g.fillRect(x + w * 0.22 - ww / 2, y - hgt * 0.62, ww, ww * 1.3);
    if (lit) { g.save(); g.globalCompositeOperation = 'lighter'; const gr = g.createRadialGradient(x, y - hgt * 0.5, 0, x, y - hgt * 0.5, s * 1.6); gr.addColorStop(0, 'rgba(255,190,80,.35)'); gr.addColorStop(1, 'rgba(255,170,60,0)'); g.fillStyle = gr; g.fillRect(x - s * 2, y - hgt * 0.5 - s * 2, s * 4, s * 4); g.restore(); }
  } else if (night && R() < 0.7) { g.fillStyle = '#ffd45e'; g.fillRect(x - 0.6, y - hgt * 0.6, 1.3, 1.3); }
}
function church(g, x, y, s, v) {
  const night = v === 'night', winter = v === 'winter';
  const tw = s * 0.62, th = s * 1.9, ink = 'rgba(18,12,10,.9)';
  g.lineWidth = Math.max(0.6, s * 0.07); g.strokeStyle = ink;
  // nave
  g.beginPath(); g.rect(x - s * 0.2, y - s * 0.8, s * 1.5, s * 0.8); g.fillStyle = night ? '#232c55' : '#efd9b0'; g.fill(); g.stroke();
  g.beginPath(); g.moveTo(x - s * 0.28, y - s * 0.8); g.lineTo(x + s * 0.55, y - s * 1.2); g.lineTo(x + s * 1.38, y - s * 0.8); g.closePath(); g.fillStyle = winter ? '#f2f4ff' : night ? '#121735' : '#5d6386'; g.fill(); g.stroke();
  // bell tower
  g.beginPath(); g.rect(x - tw / 2, y - th, tw, th); g.fillStyle = night ? '#2a3462' : '#f6e6c4'; g.fill(); g.stroke();
  g.beginPath(); g.moveTo(x - tw / 2 - s * 0.06, y - th); g.lineTo(x, y - th - s * 0.75); g.lineTo(x + tw / 2 + s * 0.06, y - th); g.closePath();
  g.fillStyle = winter ? '#f2f4ff' : night ? '#121735' : '#4f5578'; g.fill(); g.stroke();
  if (s > 4) { g.fillStyle = night ? '#ffcf5a' : '#2c2430'; g.beginPath(); g.arc(x, y - th * 0.78, tw * 0.2, 0, Math.PI * 2); g.fill(); }
}
function cumulus(g, x, y, s, R, v) {
  // towering cumulus: flat lilac base, cauliflower lobes rising into a tower, outlined by a fine ink line
  const night = v === 'night';
  const blobs = [];
  const rows = 4 + (R() * 2 | 0);
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1), width = s * (1.25 - t * 0.8) * (0.85 + R() * 0.3), cy = y - s * 0.15 - t * s * 1.2;
    const n = Math.max(2, Math.round(6 - t * 4));
    const off = (R() - 0.5) * s * 0.2 + t * s * 0.12;
    for (let k = 0; k < n; k++) { const u = k / (n - 1) - 0.5; blobs.push([x + off + u * width * 1.3 + (R() - 0.5) * s * 0.1, cy + (R() - 0.5) * s * 0.08 + Math.abs(u) * s * 0.12, s * (0.36 - t * 0.12) * (0.8 + R() * 0.35) * (1 - Math.abs(u) * 0.75)]); }
  }
  const base = y + s * 0.02;
  g.save();
  const clipBase = () => { g.beginPath(); g.rect(x - s * 3, y - s * 4, s * 6, base - (y - s * 4)); g.clip(); };
  clipBase();
  const pathAll = () => { g.beginPath(); for (const [bx, by, br] of blobs) { g.moveTo(bx + br, by); g.arc(bx, by, br, 0, Math.PI * 2); } };
  pathAll(); g.lineWidth = Math.max(2, s * 0.03); g.strokeStyle = night ? 'rgba(8,10,30,.7)' : 'rgba(64,52,86,.7)'; g.stroke();
  const gr = g.createLinearGradient(0, y - s * 1.7, 0, base);
  if (night) { gr.addColorStop(0, '#c4cdf0'); gr.addColorStop(0.55, '#6a78b8'); gr.addColorStop(1, '#36427e'); }
  else { gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.5, '#fffaf0'); gr.addColorStop(0.78, '#e6dcf0'); gr.addColorStop(1, '#b0a8da'); }
  pathAll(); g.fillStyle = gr; g.fill();
  // cauliflower rims on the upper side of the lobes, sunlit dabs
  for (const [bx, by, br] of blobs) {
    if (by > y - s * 0.35) continue;
    g.beginPath(); g.arc(bx, by, br * 0.98, Math.PI * 1.05, Math.PI * 1.75); g.lineWidth = Math.max(1, s * 0.012); g.strokeStyle = night ? 'rgba(20,26,70,.35)' : 'rgba(150,135,190,.42)'; g.stroke();
    g.beginPath(); g.arc(bx - br * 0.25, by - br * 0.3, br * 0.45, 0, Math.PI * 2); g.fillStyle = night ? 'rgba(220,228,255,.16)' : 'rgba(255,253,240,.55)'; g.fill();
  }
  g.fillStyle = night ? 'rgba(20,24,70,.3)' : 'rgba(150,140,205,.28)';
  for (let i = 0; i < 5; i++) { g.beginPath(); g.ellipse(x + (R() - 0.5) * s * 1.6, base - s * 0.08, s * (0.25 + R() * 0.3), s * 0.07, 0, 0, Math.PI * 2); g.fill(); }
  g.restore();
}
function sheep(g, x, y, s, R, v) {
  const ink = '#15100e';
  g.save(); g.translate(x, y); if (R() < 0.5) g.scale(-1, 1);
  g.lineWidth = Math.max(0.6, s * 0.06); g.strokeStyle = ink;
  g.beginPath(); for (const [lx] of [[-0.32], [-0.12], [0.18], [0.36]]) { g.moveTo(lx * s, 0); g.lineTo(lx * s + (R() - 0.5) * s * 0.06, -s * 0.3); } g.stroke();
  g.beginPath();
  for (let i = 0; i < 7; i++) { const a = i / 7 * Math.PI * 2; g.moveTo(Math.cos(a) * s * 0.42 + s * 0.2, -s * 0.48 + Math.sin(a) * s * 0.2); g.arc(Math.cos(a) * s * 0.36, -s * 0.48 + Math.sin(a) * s * 0.18, s * 0.2, 0, Math.PI * 2); }
  g.fillStyle = v === 'winter' ? '#efe9dc' : '#fbf6e6'; g.fill(); g.stroke();
  g.beginPath(); g.ellipse(-s * 0.08, -s * 0.56, s * 0.34, s * 0.12, 0, 0, Math.PI * 2); g.fillStyle = 'rgba(255,255,255,.85)'; g.fill();
  g.beginPath(); g.ellipse(-s * 0.58, -s * 0.55, s * 0.13, s * 0.17, -0.5, 0, Math.PI * 2); g.fillStyle = '#2a201c'; g.fill();
  g.restore();
}

// ---------------------------------------------------------------- main painter
export function paintSlide(T, view, variant, W, H, geomCache) {
  const geom = geomCache || castView(T, view.cam, W, H);
  const { zb, wx, wy, hor } = geom;
  const cv = mkCanvas(W, H);
  const g = cv.getContext('2d', { willReadFrequently: true });
  const img = g.createImageData(W, H), d = img.data;
  const sun = view.sun || { az: 225, el: 38 };
  const S = T.shade(sun.az, sun.el), SL = T.slope;
  const sky = SKY[variant];
  const c = [0, 0, 0], tmp = [0, 0, 0];
  const night = variant === 'night', winter = variant === 'winter';
  const hazeD = view.haze || 330;
  // sky gradient rows
  const skyTop = Math.min(hor, H * 0.05);
  for (let y = 0; y < H; y++) {
    const t = clamp((hor - y) / Math.max(1, hor - skyTop), 0, 1);
    const row = y * W;
    for (let x = 0; x < W; x++) {
      const o = row + x; const z = zb[o];
      if (z === Infinity) {
        if (t < 0.35) mix3(c, sky.hor, sky.mid, smooth(0, 0.35, t)); else mix3(c, sky.mid, sky.top, smooth(0.35, 1, t));
        // horizontal brush streaks of the glass painter
        const st = noise(x * 0.012 + 3, y * 0.09) - 0.5, st2 = noise(x * 0.05, y * 0.3) - 0.5;
        const m = 1 + st * 0.07 + st2 * 0.03; c[0] *= m; c[1] *= m; c[2] *= m;
        d[o * 4] = c[0] * 255; d[o * 4 + 1] = c[1] * 255; d[o * 4 + 2] = c[2] * 255; d[o * 4 + 3] = 255;
        continue;
      }
      const X = wx[o], Y = wy[o];
      const xi = clamp(X | 0, 0, GW - 2), yi = clamp(Y | 0, 0, GH - 2), ax = X - xi, ay = Y - yi, i0 = yi * GW + xi;
      const w00 = (1 - ax) * (1 - ay), w10 = ax * (1 - ay), w01 = (1 - ax) * ay, w11 = ax * ay;
      const smp = (A) => A[i0] * w00 + A[i0 + 1] * w10 + A[i0 + GW] * w01 + A[i0 + GW + 1] * w11;
      const hg = smp(T.h), s = smp(S), fo = smp(T.f) * smooth(2420, 2200, hg), riv = smp(T.r), tone = smp(T.t), sl = smp(SL), lk = smp(T.lake);
      const nz = fbm(X * 0.45, Y * 0.45, 3), nz2 = noise(X * 2.2, Y * 2.2);
      // meadows and fields
      const tt = clamp((tone - 0.82) / 0.42 + (nz - 0.5) * 0.5, 0, 1);
      if (tt < 0.6) mix3(c, P.deep, P.fresh, tt / 0.6); else mix3(c, P.fresh, P.light, (tt - 0.6) / 0.4 * 0.7);
      const plain = smooth(1420, 1230, hg) * smooth(0.25, 0.08, sl);
      if (plain > 0) {
        // patchwork of the plain: real field brightness quantised into strips of hay, stubble and grass
        const q = Math.floor(tone * 7 + nz2 * 1.4) % 4;
        const q5 = Math.floor(tone * 9 + nz2 * 1.7) % 5;
        const fc = q5 === 0 ? P.golden : q5 === 1 ? P.straw : q5 === 2 ? P.fresh : q5 === 3 ? P.plough : P.deep;
        toward(c, fc, plain * 0.75 * smooth(0.8, 1.1, tone + nz2 * 0.25) * smooth(6, 30, z));
      }
      toward(c, P.alpine, smooth(1850, 2250, hg) * 0.85);
      toward(c, P.alpGold, smooth(2250, 2500, hg) * 0.5 * (0.6 + nz * 0.8));
      const rock = clamp(smooth(0.5, 0.95, sl) * smooth(1900, 2350, hg) + smooth(2550, 2800, hg) * 0.55 * nz * 1.6, 0, 1);
      toward(c, P.rock, rock * 0.9);
      // forest: deep blue-green clumps, light dabs on the sunny side
      if (fo > 0.05) { mix3(tmp, P.forestDeep, P.forest, clamp(s * 1.3 + (nz2 - 0.5) * 0.6, 0, 1)); toward(c, tmp, clamp(fo * 1.25, 0, 0.95)); }
      // light
      const band = 0.22 + 0.5 * smooth(0.3, 0.36, s) + 0.36 * smooth(0.6, 0.66, s);
      const li = (s * 0.45 + band * 0.55) * 1.05;
      let r = c[0] * (0.9 * li + 0.3), gg = c[1] * (0.88 * li + 0.36), b = c[2] * (0.78 * li + 0.56);
      c[0] = r; c[1] = gg; c[2] = b;
      // snow
      let snow = smooth(2620, 2800, hg) * (0.5 + nz * 0.9) * (1 - s * 0.45) + smooth(2780, 2880, hg) * 0.6;
      if (winter) snow = Math.max(snow, smooth(1050, 1180, hg) * (1 - fo * 0.75) * (1 - lk));
      if (snow > 0) { mix3(tmp, [0.62, 0.68, 0.94], P.snow, clamp(s * 1.25, 0, 1)); toward(c, tmp, clamp(snow, 0, 1)); }
      // water
      const wv = Math.max(riv > 0 ? smooth(0.4, 0.62, riv) : 0, lk);
      if (wv > 0) { mix3(tmp, P.lakeDeep, P.water, clamp(0.5 + (nz2 - 0.5), 0, 1)); if (winter) to3(tmp, [0.36, 0.48, 0.74]); toward(c, tmp, wv * 0.95); }
      // aerial perspective
      const at = 1 - Math.exp(-z / hazeD);
      toward(c, sky.haze, at * 0.74);
      if (night) {
        const lum = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15;
        c[0] = lum * 0.22 + 0.015; c[1] = lum * 0.32 + 0.03; c[2] = lum * 0.62 + 0.09;
        if (wv > 0) { c[0] += 0.05 * wv; c[1] += 0.08 * wv; c[2] += 0.16 * wv; }
      }
      // engraved hatching in the shadows (the slide's base drawing under the colour)
      if (s < 0.44 && z < 320 && !night) {
        const u = (x * 0.5 + y * 0.866) / 6.2 + (noise(x * 0.05, y * 0.05) - 0.5) * 0.9;
        const dl = Math.abs(u - Math.floor(u) - 0.5) * 2; // 1 at the line
        let ha = smooth(0.72, 0.9, dl) * smooth(0.44, 0.22, s) * smooth(320, 120, z) * 0.55;
        if (s < 0.2) { const u2 = (x * 0.5 - y * 0.866) / 6.2; const d2 = Math.abs(u2 - Math.floor(u2) - 0.5) * 2; ha = Math.max(ha, smooth(0.78, 0.92, d2) * smooth(0.2, 0.08, s) * smooth(320, 120, z) * 0.45); }
        c[0] *= 1 - ha * 0.8; c[1] *= 1 - ha * 0.8; c[2] *= 1 - ha * 0.65;
      }
      // brush texture: oil glaze unevenness + short dabs following the slope
      { const l = c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15, k = night ? 1 : 1.18; c[0] = l + (c[0] - l) * k; c[1] = l + (c[1] - l) * k; c[2] = l + (c[2] - l) * k; }
      const bt = 1 + (noise(x * 0.03, y * 0.11) - 0.5) * 0.09 + (noise(x * 0.18 + X, y * 0.5) - 0.5) * 0.05;
      d[o * 4] = clamp(c[0] * bt, 0, 1) * 255; d[o * 4 + 1] = clamp(c[1] * bt, 0, 1) * 255; d[o * 4 + 2] = clamp(c[2] * bt, 0, 1) * 255; d[o * 4 + 3] = 255;
    }
  }
  // ink: ridge and skyline outlines from depth discontinuities
  const ink = night ? [0.02, 0.02, 0.06] : [0.08, 0.06, 0.07];
  for (let x = 0; x < W; x++) {
    for (let y = 1; y < H; y++) {
      const z1 = zb[y * W + x]; if (z1 === Infinity) continue;
      const z0 = zb[(y - 1) * W + x];
      if (!(z0 === Infinity || z0 > z1 * 1.1 + 1.5)) continue;
      const near = z1 < 30 ? 3.2 : z1 < 90 ? 2.4 : z1 < 260 ? 1.7 : 1.2;
      const th = near * (0.75 + noise(x * 0.04, y * 0.01 + z1 * 0.01) * 0.6);
      const strength = (z0 === Infinity ? 0.95 : 0.8) * (z1 > 500 ? 0.55 : 1);
      for (let k = 0; k < th + 1 && y + k < H; k++) {
        const a = strength * clamp(th - k, 0, 1), o = ((y + k) * W + x) * 4;
        d[o] += (ink[0] * 255 - d[o]) * a; d[o + 1] += (ink[1] * 255 - d[o + 1]) * a; d[o + 2] += (ink[2] * 255 - d[o + 2]) * a;
      }
    }
  }
  g.putImageData(img, 0, 0);

  // sky mask canvas (to keep clouds behind mountains)
  const skyCv = mkCanvas(W, H);
  { const sg = skyCv.getContext('2d'); const si = sg.createImageData(W, H); for (let o = 0; o < W * H; o++) si.data[o * 4 + 3] = zb[o] === Infinity ? 255 : 0; sg.putImageData(si, 0, 0); }
  const R = rng(view.seed || 11);
  // celestial + clouds
  {
    const cl = mkCanvas(W, H); const cg = cl.getContext('2d');
    if (night) {
      const Rs = rng(99);
      for (let i = 0; i < 260; i++) { const x = Rs() * W, y = Rs() * hor * 0.95, r = Rs() < 0.08 ? 2.2 : 0.6 + Rs() * 1.1; cg.fillStyle = `rgba(255,${235 + Rs() * 20 | 0},${190 + Rs() * 60 | 0},${0.5 + Rs() * 0.5})`; cg.beginPath(); cg.arc(x, y, r, 0, 7); cg.fill(); if (r > 2) { cg.fillRect(x - 6, y - 0.4, 12, 0.8); cg.fillRect(x - 0.4, y - 6, 0.8, 12); } }
      const mx = W * (view.moon?.[0] ?? 0.74), my = hor * (view.moon?.[1] ?? 0.32), mr = W * 0.045;
      const halo = cg.createRadialGradient(mx, my, mr * 0.8, mx, my, mr * 5); halo.addColorStop(0, 'rgba(255,240,190,.45)'); halo.addColorStop(1, 'rgba(255,240,190,0)');
      cg.fillStyle = halo; cg.fillRect(mx - mr * 5, my - mr * 5, mr * 10, mr * 10);
      cg.beginPath(); cg.arc(mx, my, mr, 0, 7); cg.fillStyle = '#fff4c8'; cg.fill(); cg.lineWidth = 1.5; cg.strokeStyle = '#2a2018'; cg.stroke();
      cg.beginPath(); cg.arc(mx + mr * 0.35, my - mr * 0.1, mr * 0.9, 0, 7); cg.fillStyle = 'rgba(30,40,100,.0)'; cg.fill();
      cg.fillStyle = 'rgba(200,180,120,.35)'; for (const [a, b, r] of [[-0.3, -0.2, 0.22], [0.25, 0.15, 0.16], [-0.05, 0.35, 0.12]]) { cg.beginPath(); cg.arc(mx + a * mr, my + b * mr, r * mr, 0, 7); cg.fill(); }
    } else {
      const sx = W * (view.sunPos?.[0] ?? 0.2), sy = hor * (view.sunPos?.[1] ?? 0.3);
      const gl = cg.createRadialGradient(sx, sy, 0, sx, sy, W * 0.35); gl.addColorStop(0, winter ? 'rgba(255,236,210,.55)' : 'rgba(255,246,200,.6)'); gl.addColorStop(1, 'rgba(255,246,200,0)');
      cg.fillStyle = gl; cg.fillRect(0, 0, W, H);
    }
    if (view.slip !== 'clouds') for (const cdef of view.clouds || []) cumulus(cg, cdef[0] * W, cdef[1] * hor, cdef[2] * W, rng(cdef[3] || 5), variant);
    cg.globalCompositeOperation = 'destination-in'; cg.drawImage(skyCv, 0, 0);
    g.drawImage(cl, 0, 0);
  }

  // ------------------------------------------------ objects (trees, villages) z-sorted
  const objs = []; const P2 = { x: 0, y: 0, z: 0 };
  const visible = (px, py, z) => { const xi = px | 0, yi = (py | 0) + 1; if (xi < 0 || xi >= W || yi < 0 || yi >= H) return false; const zz = zb[yi * W + xi]; return zz !== Infinity && zz > z * 0.93 - 0.4; };
  const treeMax = view.treeMax || 300;
  {
    const { cx, cy, fx, fy, rx, ry, f } = geom; const tanH = (W / 2) / f * 1.05;
    const pts = [[cx, cy], [cx + (fx - rx * tanH) * treeMax, cy + (fy - ry * tanH) * treeMax], [cx + (fx + rx * tanH) * treeMax, cy + (fy + ry * tanH) * treeMax]];
    const x0 = Math.max(1, Math.floor(Math.min(...pts.map((p) => p[0])))), x1 = Math.min(GW - 2, Math.ceil(Math.max(...pts.map((p) => p[0]))));
    const y0 = Math.max(1, Math.floor(Math.min(...pts.map((p) => p[1])))), y1 = Math.min(GH - 2, Math.ceil(Math.max(...pts.map((p) => p[1]))));
    const step = 0.42;
    for (let Y = y0; Y < y1; Y += step) for (let X = x0; X < x1; X += step) {
      const gx = Math.round(X / step), gy = Math.round(Y / step);
      const jx = X + (hash2(gx, gy) - 0.5) * step, jy = Y + (hash2(gy + 7, gx - 3) - 0.5) * step;
      const i = (jy | 0) * GW + (jx | 0);
      const hgt = T.h[i]; const fo = T.f[i] * smooth(2350, 2150, hgt);
      const pr = hash2(gx * 3 + 1, gy * 5 + 2);
      let kind = 0;
      const plainK = hgt < 1260 ? 0.35 : 1;
      const tp = smooth(0.42, 0.92, fo); 
      if (tp > 0 && pr < tp * tp * 0.9 * plainK) kind = 1;
      else if (T.r[i] > 0.35 && hgt < 1300 && pr < 0.22) kind = 2;
      else if (fo < 0.3 && hgt < 1900 && pr < 0.006) kind = 1;
      if (!kind) continue;
      const hm = T.heightAt(jx, jy);
      if (!geom.project(jx, jy, hm, P2)) continue;
      if (P2.x < -20 || P2.x > W + 20 || P2.y < -20 || P2.y > H + 40) continue;
      const hs = (kind === 2 ? 24 : 17) * 2.8 / MPP * f / P2.z;
      if (hs < 2.2 || (hs < 4 && pr > tp * 0.5)) continue;
      if (!visible(P2.x, P2.y, P2.z)) continue;
      objs.push({ k: kind, x: P2.x, y: P2.y + hs * 0.08, z: P2.z, s: Math.min(hs, 80), seed: gx * 131 + gy });
    }
  }
  // near meadow: grass tufts and flowers painted with the tip of the brush
  {
    const { cx, cy, fx, fy, rx, ry, f } = geom; const tanH = (W / 2) / f * 1.05; const zN = view.nearMax || 26;
    const pts = [[cx, cy], [cx + (fx - rx * tanH) * zN, cy + (fy - ry * tanH) * zN], [cx + (fx + rx * tanH) * zN, cy + (fy + ry * tanH) * zN]];
    const x0 = Math.max(1, Math.floor(Math.min(...pts.map((p) => p[0])))), x1 = Math.min(GW - 2, Math.ceil(Math.max(...pts.map((p) => p[0]))));
    const y0 = Math.max(1, Math.floor(Math.min(...pts.map((p) => p[1])))), y1 = Math.min(GH - 2, Math.ceil(Math.max(...pts.map((p) => p[1]))));
    const st = 0.11;
    for (let Y = y0; Y < y1; Y += st) for (let X = x0; X < x1; X += st) {
      const gx = Math.round(X / st), gy = Math.round(Y / st); const pr = hash2(gx * 7 + 3, gy * 11 + 5);
      if (pr > 0.5) continue;
      const jx = X + (hash2(gx, gy + 9) - 0.5) * st, jy = Y + (hash2(gy, gx + 4) - 0.5) * st;
      const i = (jy | 0) * GW + (jx | 0);
      if (T.f[i] > 0.45 || T.r[i] > 0.35 || T.lake[i] > 0.3 || T.h[i] > 2650) continue;
      const hm = T.heightAt(jx, jy); if (!geom.project(jx, jy, hm, P2)) continue;
      if (P2.x < -10 || P2.x > W + 10 || P2.y < 0 || P2.y > H + 10) continue;
      const sz = Math.min(15, 1.4 * 3 / MPP * f / P2.z); if (sz < 3) continue;
      if (!visible(P2.x, P2.y, P2.z)) continue;
      objs.push({ k: T.h[i] > 2150 && pr < 0.018 ? 6 : 5, x: P2.x, y: P2.y, z: P2.z, s: sz, seed: gx * 977 + gy });
    }
  }
  const labels = [];
  for (const p of T.places) {
    if (!geom.project(p.x, p.y, T.heightAt(p.x, p.y), P2)) continue;
    if (P2.x < 0 || P2.x > W || P2.y < 0 || P2.y > H || P2.z > (view.villageMax || 420)) continue;
    if (!visible(P2.x, P2.y, P2.z)) continue;
    const base = { x: P2.x, y: P2.y, z: P2.z };
    const n = p.prio === 4 ? 30 : p.prio === 3 ? 16 : p.prio === 2 ? 9 : 4;
    const rad = p.prio === 4 ? 7 : p.prio === 3 ? 4 : p.prio === 2 ? 2.6 : 1.5;
    const Rv = rng(Math.round(p.x * 1000 + p.y));
    const s0 = 15 * 3.4 / MPP * geom.f / P2.z;
    if (s0 < 1.6) { if (p.prio >= 2) labels.push({ p, ...base }); continue; }
    for (let k = 0; k < n; k++) {
      const a = Rv() * Math.PI * 2, rr = Math.sqrt(Rv()) * rad, X = p.x + Math.cos(a) * rr, Y = p.y + Math.sin(a) * rr * 0.8;
      if (!geom.project(X, Y, T.heightAt(X, Y), P2)) continue;
      if (!visible(P2.x, P2.y, P2.z)) continue;
      const s = Math.min(26, 14 * 3.4 / MPP * geom.f / P2.z);
      objs.push({ k: 3, x: P2.x, y: P2.y, z: P2.z, s, seed: (Rv() * 1e9) | 0 });
    }
    if (p.prio >= 2) objs.push({ k: 4, x: base.x, y: base.y, z: base.z - 0.01, s: Math.min(24, s0 * 1.1), seed: 1 });
    labels.push({ p, ...base });
  }
  objs.sort((a, b) => b.z - a.z); 
  const sunLeft = Math.sin((sun.az - view.cam.heading) * Math.PI / 180) < 0;
  for (const o of objs) {
    const Ro = rng(o.seed);
    if (o.k === 1) fir(g, o.x, o.y, o.s, variant, Ro, sunLeft);
    else if (o.k === 2) poplar(g, o.x, o.y, o.s, variant, Ro);
    else if (o.k === 3) house(g, o.x, o.y, o.s, variant, Ro);
    else if (o.k === 5) tuft(g, o.x, o.y, o.s, variant, Ro);
    else if (o.k === 6) boulder(g, o.x, o.y, o.s * 1.6, variant, Ro);
    else church(g, o.x, o.y, o.s, variant);
  }
  // fixed foreground figures and painted props + the slipping glass
  const slip = view.slip ? mkCanvas(W, H) : null;
  const slipInfo = paintExtras(g, slip && slip.getContext('2d'), view, variant, W, H, geom, T, { sheep, cumulus, letter, fir });

  // ------------------------------------------------ lettering: villages + peaks
  const hits = []; const taken = [];
  const fs = Math.round(W * 0.027);
  const sh = view.shape;
  const insideAp = (x, y) => { g.save(); shapePath(g, sh, W, H, W * 0.07); const r = g.isPointInPath(x, y); g.restore(); return r; };
  labels.sort((a, b) => (b.p.prio - a.p.prio) || (a.z - b.z));
  const maxL = view.maxLabels || 7;
  const inkCol = night ? '#f6e6b0' : '#1a120e', halo = night ? 'rgba(10,16,50,.7)' : 'rgba(255,247,222,.78)';
  for (const L of labels) {
    if (hits.length >= maxL) break;
    if (L.p.prio < 2 && hits.length >= 3) continue;
    const size = Math.round(fs * (L.p.prio >= 3 ? 1.18 : 1) * (L.p.prio === 4 ? 1.12 : 1));
    g.font = `italic 400 ${size}px ${SERIF}`;
    const tw = g.measureText(L.p.name).width + size * 0.4;
    const lift = size * 1.35 + Math.min(30, 600 / L.z);
    const bx = L.x - tw / 2, by = L.y - lift - size, bw = tw, bh = size * 1.35;
    if (!insideAp(bx, by) || !insideAp(bx + bw, by + bh)) continue;
    if (taken.some((t) => bx < t[0] + t[2] && bx + bw > t[0] && by < t[1] + t[3] && by + bh > t[1])) continue;
    taken.push([bx, by, bw, bh]);
    g.strokeStyle = inkCol; g.lineWidth = 1.1; g.beginPath(); g.moveTo(L.x, L.y - 2); g.lineTo(L.x, by + bh + 1); g.stroke();
    g.beginPath(); g.arc(L.x, L.y - 1.5, 2.2, 0, 7); g.fillStyle = inkCol; g.fill();
    letter(g, L.p.name, L.x, by + size, size, { color: inkCol, halo: size * 0.28, haloColor: halo, seed: L.p.name.length * 31 });
    hits.push({ p: L.p, x0: bx / W, y0: by / H, x1: (bx + bw) / W, y1: (L.y + 4) / H });
  }
  for (const pk of view.peaks || []) {
    const X = lngToX(pk.lng), Y = latToY(pk.lat);
    // snap to the true summit nearby
    let bx = X, by = Y, bh = -1; for (let dy = -10; dy <= 10; dy++) for (let dx = -10; dx <= 10; dx++) { const hh = T.h[((Y + dy) | 0) * GW + ((X + dx) | 0)]; if (hh > bh) { bh = hh; bx = X + dx; by = Y + dy; } }
    if (!geom.project(bx, by, bh, P2)) continue;
    if (P2.x < 0 || P2.x > W) continue;
    const size = Math.round(fs * 0.92);
    const ty = P2.y - size * 1.1 + (pk.dy || 0) * size;
    if (!insideAp(P2.x, ty - size)) continue;
    letter(g, pk.name.toUpperCase(), P2.x, ty, size, { color: night ? '#f2e2ae' : '#2a1d18', italic: false, spacing: size * 0.16, halo: size * 0.25, haloColor: night ? 'rgba(10,16,50,.6)' : 'rgba(255,250,235,.7)' });
    if (pk.alt) letter(g, `${pk.alt.toLocaleString('ca')} m`, P2.x, ty + size * 0.95, size * 0.66, { color: night ? '#e6d6a4' : '#3a2a22', halo: size * 0.2, haloColor: night ? 'rgba(10,16,50,.6)' : 'rgba(255,250,235,.7)' });
  }

  // ------------------------------------------------ glass: bubbles, scratches, pigment pooling
  {
    const Rg = rng((view.seed || 3) * 17 + (variant === 'day' ? 0 : 0));
    for (let i = 0; i < 34; i++) {
      const x = Rg() * W, y = Rg() * H, r = 1.2 + Rg() * Rg() * 6;
      g.beginPath(); g.arc(x, y, r, 0, 7); g.lineWidth = Math.max(0.6, r * 0.28); g.strokeStyle = 'rgba(20,16,20,.32)'; g.stroke();
      g.beginPath(); g.arc(x - r * 0.25, y - r * 0.25, r * 0.4, 0, 7); g.fillStyle = 'rgba(255,255,240,.45)'; g.fill();
    }
    for (let i = 0; i < 9; i++) {
      const x = Rg() * W, y = Rg() * H, a = Rg() * Math.PI, l = 30 + Rg() * 160;
      g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + (Rg() - 0.5) * 20, y + Math.sin(a) * l * 0.5 + (Rg() - 0.5) * 20, x + Math.cos(a) * l, y + Math.sin(a) * l);
      g.lineWidth = 0.5 + Rg() * 0.7; g.strokeStyle = Rg() < 0.5 ? 'rgba(20,14,14,.22)' : 'rgba(255,255,245,.25)'; g.stroke();
    }
  }

  // ------------------------------------------------ painted border ring + title ribbon
  const bw = W * 0.034;
  drawBand(g, sh, W, H, bw, view.ring || '#7e2c1e', night);
  drawTitle(g, view, variant, W, H);

  // ------------------------------------------------ alpha: 254 = sky (clouds may slip behind mountains), 255 = solid paint
  const out = g.getImageData(0, 0, W, H), od = out.data;
  const bandMask = mkCanvas(W, H);
  { const bg = bandMask.getContext('2d'); bg.fillStyle = '#fff'; shapePath(bg, sh, W, H, bw * 1.05); bg.fill(); }
  const bmd = bandMask.getContext('2d').getImageData(0, 0, W, H).data;
  for (let o = 0; o < W * H; o++) od[o * 4 + 3] = zb[o] === Infinity && bmd[o * 4 + 3] > 250 && !ribbonHit(view, W, H, o % W, (o / W) | 0) ? 254 : 255;
  g.putImageData(out, 0, 0);
  return { canvas: cv, slip, slipInfo, hits, geom };
}

function ribbonHit(view, W, H, x, y) { const r = view._ribbon; return r && x > r[0] && x < r[0] + r[2] && y > r[1] && y < r[1] + r[3]; }

function drawBand(g, sh, W, H, bw, col, night) {
  g.save();
  g.beginPath(); shapePathInto(g, sh, W, H, 0); shapePathInto(g, sh, W, H, bw);
  g.fillStyle = col; g.fill('evenodd');
  // gilt lines and pearls
  g.lineWidth = 2; g.strokeStyle = '#e8c56a'; shapePath(g, sh, W, H, bw * 0.18); g.stroke(); shapePath(g, sh, W, H, bw * 0.82); g.stroke();
  g.lineWidth = 2.2; g.strokeStyle = '#120c0a'; shapePath(g, sh, W, H, bw); g.stroke(); shapePath(g, sh, W, H, 1); g.stroke();
  // pearls along the band centre
  const per = perimeterPoints(sh, W, H, bw * 0.5, 74);
  for (let i = 0; i < per.length; i++) { const [x, y] = per[i]; g.beginPath(); g.arc(x, y, i % 2 ? bw * 0.1 : bw * 0.16, 0, 7); g.fillStyle = i % 2 ? '#f6e3a0' : '#e0b04a'; g.fill(); g.lineWidth = 1; g.strokeStyle = 'rgba(20,10,6,.7)'; g.stroke(); }
  g.restore();
}
function shapePathInto(g, sh, W, H, inset) {
  // like shapePath but without beginPath, to compose band subpaths
  const cx = sh.cx * W, cy = sh.cy * H, hw = sh.hw * W - inset, hh = sh.hh * H - inset;
  if (sh.type === 'ellipse') { g.moveTo(cx + hw, cy); g.ellipse(cx, cy, hw, hh, 0, 0, Math.PI * 2); return; }
  const rt = Math.max(0, Math.min(sh.rt * W - inset, hw)), rb = Math.max(0, Math.min(sh.rb * W - inset, hw));
  const l = cx - hw, r = cx + hw, t = cy - hh, b = cy + hh;
  g.moveTo(l + rt, t); g.lineTo(r - rt, t); g.arc(r - rt, t + rt, rt, -Math.PI / 2, 0);
  g.lineTo(r, b - rb); g.arc(r - rb, b - rb, rb, 0, Math.PI / 2); g.lineTo(l + rb, b);
  g.arc(l + rb, b - rb, rb, Math.PI / 2, Math.PI); g.lineTo(l, t + rt); g.arc(l + rt, t + rt, rt, Math.PI, Math.PI * 1.5); g.closePath();
}
export function perimeterPoints(sh, W, H, inset, n) {
  const pts = [];
  const cx = sh.cx * W, cy = sh.cy * H, hw = sh.hw * W - inset, hh = sh.hh * H - inset;
  if (sh.type === 'ellipse') { for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; pts.push([cx + Math.cos(a) * hw, cy + Math.sin(a) * hh]); } return pts; }
  // sample the rounded rectangle uniformly along its length
  const rt = Math.max(0, Math.min(sh.rt * W - inset, hw)), rb = Math.max(0, Math.min(sh.rb * W - inset, hw));
  const segs = [];
  const l = cx - hw, r = cx + hw, t = cy - hh, b = cy + hh;
  const line = (x0, y0, x1, y1) => segs.push({ len: Math.hypot(x1 - x0, y1 - y0), at: (u) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * u] });
  const arc = (ax, ay, rr, a0, a1) => segs.push({ len: Math.abs(a1 - a0) * rr, at: (u) => [ax + Math.cos(a0 + (a1 - a0) * u) * rr, ay + Math.sin(a0 + (a1 - a0) * u) * rr] });
  line(l + rt, t, r - rt, t); arc(r - rt, t + rt, rt, -Math.PI / 2, 0); line(r, t + rt, r, b - rb); arc(r - rb, b - rb, rb, 0, Math.PI / 2);
  line(r - rb, b, l + rb, b); arc(l + rb, b - rb, rb, Math.PI / 2, Math.PI); line(l, b - rb, l, t + rt); arc(l + rt, t + rt, rt, Math.PI, Math.PI * 1.5);
  const total = segs.reduce((s, q) => s + q.len, 0);
  for (let i = 0; i < n; i++) { let d = i / n * total; for (const q of segs) { if (d <= q.len || q === segs[segs.length - 1]) { pts.push(q.at(q.len ? Math.min(1, d / q.len) : 0)); break; } d -= q.len; } }
  return pts;
}

function drawTitle(g, view, variant, W, H) {
  const sh = view.shape, night = variant === 'night';
  const title = (variant !== 'day' && view.titles?.[variant]) || view.title;
  const size = Math.round(Math.min(W, H) * 0.05);
  g.font = `italic 400 ${size}px ${SERIF}`;
  const tw = Math.max(Math.min(W, H) * 0.36, g.measureText(title).width + size * 1.6);
  const cx = W / 2, cy = (sh.cy + sh.hh) * H - W * 0.034 - size * 1.25;
  view._ribbon = [cx - tw / 2 - size * 1.2, cy - size * 1.1, tw + size * 2.4, size * 2.4];
  g.save();
  const rh = size * 1.45, sag = size * 0.28;
  // ribbon tails
  const tail = (dir) => {
    const x0 = cx + dir * tw / 2;
    g.beginPath(); g.moveTo(x0 - dir * size * 0.2, cy - rh * 0.25); g.lineTo(x0 + dir * size * 1.1, cy - rh * 0.1); g.lineTo(x0 + dir * size * 0.75, cy + rh * 0.3); g.lineTo(x0 + dir * size * 1.1, cy + rh * 0.72); g.lineTo(x0 - dir * size * 0.2, cy + rh * 0.62); g.closePath();
    g.fillStyle = night ? '#b99a56' : '#d9b36a'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#1a100a'; g.stroke();
  };
  tail(-1); tail(1);
  g.beginPath(); g.moveTo(cx - tw / 2, cy - rh / 2); g.quadraticCurveTo(cx, cy - rh / 2 + sag, cx + tw / 2, cy - rh / 2);
  g.lineTo(cx + tw / 2, cy + rh / 2); g.quadraticCurveTo(cx, cy + rh / 2 + sag, cx - tw / 2, cy + rh / 2); g.closePath();
  const gr = g.createLinearGradient(0, cy - rh / 2, 0, cy + rh / 2); gr.addColorStop(0, night ? '#efdca0' : '#fff3cc'); gr.addColorStop(1, night ? '#cdb070' : '#f0d58e');
  g.fillStyle = gr; g.fill(); g.lineWidth = 2.2; g.strokeStyle = '#1a100a'; g.stroke();
  g.lineWidth = 1; g.strokeStyle = 'rgba(120,60,30,.6)';
  g.beginPath(); g.moveTo(cx - tw / 2 + size * 0.3, cy - rh / 2 + size * 0.2); g.quadraticCurveTo(cx, cy - rh / 2 + sag + size * 0.2, cx + tw / 2 - size * 0.3, cy - rh / 2 + size * 0.2); g.stroke();
  letter(g, title, cx, cy + size * 0.32 + sag * 0.7, size, { color: '#5a1a10', curve: 0.06, seed: title.length * 7 + 3 });
  g.restore();
}

// ---------------------------------------------------------------- chromatrope disc (two of these counter-rotate)
export function paintChromatrope(W, H, seed) {
  const cv = mkCanvas(W, H); const g = cv.getContext('2d');
  g.fillStyle = '#1a120e'; g.fillRect(0, 0, W, H); g.beginPath(); g.arc(W / 2, H / 2, Math.min(W, H) * 0.49, 0, 7); g.fillStyle = '#fff6dc'; g.fill();
  const cx = W / 2, cy = H / 2, R0 = Math.min(W, H) * 0.49; const R = rng(seed);
  const cols = ['#79c255', '#ecc85a', '#3f9ee0', '#c4513a', '#2f7a52', '#f2d98a', '#1f56c0', '#bcd968'];
  const n = 12;
  for (let ring = 0; ring < 5; ring++) {
    const r1 = R0 * (1 - ring * 0.19), r0 = r1 - R0 * 0.2;
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2 + ring * 0.4, a1 = a0 + Math.PI * 2 / n * (seed % 2 ? 0.62 : 0.5);
      g.beginPath();
      for (let s = 0; s <= 16; s++) { const u = s / 16, a = a0 + (a1 - a0) * u + u * (seed % 2 ? 0.9 : -0.7); g.lineTo(cx + Math.cos(a) * (r0 + (r1 - r0) * Math.sin(u * Math.PI)), cy + Math.sin(a) * (r0 + (r1 - r0) * Math.sin(u * Math.PI))); }
      g.lineTo(cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0);
      g.fillStyle = cols[(k + ring * 3 + seed) % cols.length]; g.globalAlpha = 0.85; g.fill(); g.globalAlpha = 1;
      g.lineWidth = 1.5; g.strokeStyle = '#1a120e'; g.stroke();
    }
  }
  for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R0, cy + Math.sin(a) * R0); g.lineWidth = 1; g.strokeStyle = 'rgba(26,18,14,.35)'; g.stroke(); }
  g.beginPath(); g.arc(cx, cy, R0 * 0.08, 0, 7); g.fillStyle = '#fff3c4'; g.fill(); g.stroke();
  return cv;
}
