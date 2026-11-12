// Siluetes — the glowing sky: gradient, sun glow and rays, cumulus lit from below,
// a crescent moon, the evening star and the first stars.
import { css, mix } from './palette.js';
import { rng } from './shapes.js';

let clouds = [], stars = [], cloudKey = '', moon = null, rimCv = null, rayCv = null;
let K = 16; // cloud bitmap pixels per world unit (follows the zoom)

export function buildSky(V) {
  const R = rng(V.v.id.length * 131 + 7);
  const a0 = V.cfg.hero;
  const defs = [
    { x: a0 - 6.5, y: 14.5, w: 8.5, type: 'cu', tall: 0.95 },
    { x: a0 + 6.2, y: 12, w: 7.5, type: 'cu', tall: 0.7 },
    { x: a0 + 1.2, y: 21, w: 7, type: 'cu', tall: 0.55 },
    { x: a0 - 4, y: 10.2, w: 14, type: 'st' },
    { x: a0 + 5, y: 17.5, w: 12, type: 'st' },
    { x: a0 + 0.5, y: 6.3, w: 9, type: 'st' },
    { x: a0 - 19, y: 19, w: 13, type: 'cu', tall: 0.8 },
    { x: a0 + 19, y: 24, w: 14, type: 'cu', tall: 0.6 },
    { x: a0 - 30, y: 12, w: 16, type: 'st' },
    { x: a0 + 32, y: 14, w: 12, type: 'cu', tall: 0.5 },
    { x: a0 + 4, y: 34, w: 16, type: 'ci' },
    { x: a0 - 14, y: 30, w: 14, type: 'ci' },
  ];
  for (let x = a0 + 48; x < a0 + 312; x += 22 + R() * 26) defs.push({ x, y: 10 + R() * 26, w: 10 + R() * 12, type: R() < 0.65 ? 'cu' : 'st', tall: 0.4 + R() * 0.6 });
  clouds = defs.map((d, i) => makeCloud(d, rng(i * 97 + 5 + V.v.id.length)));
  stars = [];
  for (let i = 0; i < 2600; i++) stars.push({ x: R() * 360, y: 4 + Math.pow(R(), 0.9) * 70, m: Math.pow(R(), 2.4), ph: R() * 6.28 });
  moon = { x: V.cfg.hero + (V.cfg.dawn ? 5 : -3.6), y: V.cfg.dawn ? 22 : 23.2 };
  cloudKey = '';
}

function makeCloud(d, r) {
  const blobs = [];
  const w = d.w;
  if (d.type === 'cu') {
    const h = w * (0.32 + 0.4 * (d.tall ?? 0.6));
    // outline of the heap: a dome with bulges; fill it with many small billows
    const bul = [r() * 6, r() * 6, r() * 6];
    const prof = (t) => { // t in [-0.5,0.5] → height
      const dome = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t) * 2, 2.4)), 0.55);
      return h * dome * (0.8 + 0.12 * Math.sin(t * 9 + bul[0]) + 0.08 * Math.sin(t * 17 + bul[1]));
    };
    const N = 70;
    for (let i = 0; i < N; i++) {
      const t = (r() - 0.5) * 0.96, top = prof(t);
      const yy = Math.pow(r(), 0.6) * top;
      const edge = yy > top * 0.7;
      const rr = w * (edge ? 0.035 + r() * 0.035 : 0.05 + r() * 0.05) * (0.7 + 0.5 * (yy / h));
      blobs.push({ x: t * w, y: Math.max(rr * 0.5, yy), rx: rr, ry: rr * 0.92 });
    }
    // solid core so the heap has no holes
    const core = [];
    for (let i = 0; i <= 24; i++) { const t = (i / 24 - 0.5) * 0.9; core.push([t * w, Math.max(0.05, prof(t) * 0.86)]); }
    blobs.core = core;
    // crisp billows along the top edge
    for (let i = 0; i < 26; i++) { const t = (i / 25 - 0.5) * 0.92 + (r() - 0.5) * 0.02, rr = w * (0.025 + r() * 0.03); blobs.push({ x: t * w, y: Math.max(rr * 0.6, prof(t) - rr * 0.6), rx: rr, ry: rr }); }
    // flat base
    for (let i = 0; i < 12; i++) { const t = (i / 11 - 0.5) * 0.85, rr = w * (0.05 + r() * 0.02); blobs.push({ x: t * w, y: rr * 0.55, rx: rr * 1.4, ry: rr * 0.55, base: true }); }
  } else if (d.type === 'st') {
    const n = 14 + Math.floor(r() * 8);
    for (let i = 0; i < n * 2; i++) { const t = r() - 0.5; const taper = 1 - Math.pow(Math.abs(t) * 2, 2); const rr = w * (0.02 + r() * 0.03) * (0.35 + 0.65 * taper); blobs.push({ x: t * w, y: (r() - 0.5) * w * 0.03 * taper + Math.cos(t * 3 + i * 0) * w * 0.015, rx: rr * (2.2 + r() * 1.8), ry: rr * 0.55 }); }
  } else {
    const n = 9;
    for (let i = 0; i < n; i++) { const t = i / (n - 1) - 0.5; blobs.push({ x: t * w + (r() - 0.5), y: Math.sin(t * 4) * w * 0.05 + (r() - 0.5) * 0.6, rx: w * (0.08 + r() * 0.06), ry: w * 0.012, wisp: true }); }
  }
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const b of blobs) { x0 = Math.min(x0, b.x - b.rx); x1 = Math.max(x1, b.x + b.rx); y0 = Math.min(y0, b.y - b.ry); y1 = Math.max(y1, b.y + b.ry); }
  const pad = 0.6;
  return { ...d, blobs, bx0: x0 - pad, bx1: x1 + pad, by0: y0 - pad, by1: y1 + pad, cv: null, drift: (r() - 0.3) * 0.6 };
}

function paintCloud(c, st) {
  const { P, sun } = st;
  const bw = c.bx1 - c.bx0, bh = c.by1 - c.by0;
  const k = Math.min(K, 1400 / bw, 900 / bh);
  const wpx = Math.ceil(bw * k), hpx = Math.ceil(bh * k);
  if (!c.cv) c.cv = document.createElement('canvas');
  c.cv.width = wpx; c.cv.height = hpx;
  const g = c.cv.getContext('2d');
  g.clearRect(0, 0, wpx, hpx);
  const cx = (c.bx0 + c.bx1) / 2, cy = (c.by0 + c.by1) / 2;
  // light direction (world, y up), and how strongly this cloud is lit
  let lx = st.near(sun.x, c.x) - c.x, ly = sun.y - (c.y + cy);
  const ll = Math.hypot(lx, ly) || 1; lx /= ll; ly /= ll;
  const prox = Math.exp(-Math.abs(st.near(sun.x, c.x) - c.x) / 45);
  const below = sun.y < c.y ? 1 : 0;
  const lit = mix(P.cShade, P.cLit, 0.35 + 0.65 * prox);
  const shade = mix(mix(P.cShade, P.up, 0.2), P.rose, 0.22);
  const span = Math.max(c.bx1 - c.bx0, c.by1 - c.by0) / 2;
  const P2 = (b) => [(b.x - c.bx0) * k, (c.by1 - b.y) * k];
  const wisp = c.blobs[0].wisp;
  // 1. the body: one flat silhouette of all billows
  g.save();
  g.filter = wisp ? 'blur(1.5px)' : 'blur(0.7px)';
  g.fillStyle = css(shade, wisp ? 0.55 : 1);
  g.beginPath();
  if (c.blobs.core) {
    const cr = c.blobs.core;
    g.moveTo((cr[0][0] - c.bx0) * k, (c.by1 - 0.1) * k);
    for (const [x, y] of cr) g.lineTo((x - c.bx0) * k, (c.by1 - y) * k);
    g.lineTo((cr[cr.length - 1][0] - c.bx0) * k, (c.by1 - 0.1) * k);
    g.closePath();
  }
  for (const b of c.blobs) { const [X, Y] = P2(b); g.moveTo(X + b.rx * k, Y); g.ellipse(X, Y, b.rx * k, b.ry * k, 0, 0, 6.2832); }
  g.fill();
  g.restore();
  g.globalCompositeOperation = 'source-atop';
  // 2. large-scale light across the body, from the shaded side to the lit side
  const gx = lx * wpx * 0.55, gy = -ly * hpx * 0.55;
  let L = g.createLinearGradient(wpx / 2 - gx, hpx / 2 - gy, wpx / 2 + gx, hpx / 2 + gy);
  L.addColorStop(0, css(shade, 0)); L.addColorStop(0.55, css(mix(shade, lit, 0.4), 0.22)); L.addColorStop(1, css(lit, 0.6));
  g.fillStyle = L; g.fillRect(0, 0, wpx, hpx);
  if (below) {
    // sunset: the undersides glow
    L = g.createLinearGradient(0, hpx, 0, hpx * 0.55);
    L.addColorStop(0, css(mix(lit, P.glow, 0.45), 0.8 * prox + 0.2)); L.addColorStop(0.35, css(lit, 0.3 * prox + 0.08)); L.addColorStop(1, css(lit, 0));
    g.fillStyle = L; g.fillRect(0, 0, wpx, hpx);
  }
  // 3. billows: soft highlights on the side facing the light, soft shade on the far side
  if (!wisp) {
    for (const b of c.blobs) {
      if (b.base) continue;
      const [X, Y] = P2(b), rr = Math.max(b.rx, b.ry) * k;
      const d = ((b.x - cx) * lx + (b.y - cy) * ly) / span;
      const hx = X + lx * rr * 0.5, hy = Y - ly * rr * 0.5;
      const gr = g.createRadialGradient(hx, hy, 0, hx, hy, rr * 1.05);
      const a = 0.05 + 0.12 * Math.max(0, d + 0.3);
      gr.addColorStop(0, css(mix(lit, [255, 250, 236], 0.35), a)); gr.addColorStop(1, css(lit, 0));
      g.fillStyle = gr; g.fillRect(hx - rr, hy - rr, rr * 2, rr * 2);
    }
  }
  g.globalCompositeOperation = 'source-over';
  // silver lining: the edge facing the sun catches the light
  if (!c.blobs[0].wisp) {
    if (!rimCv) rimCv = document.createElement('canvas');
    rimCv.width = wpx; rimCv.height = hpx;
    const q = rimCv.getContext('2d');
    q.clearRect(0, 0, wpx, hpx);
    q.drawImage(c.cv, 0, 0);
    q.globalCompositeOperation = 'source-in';
    q.fillStyle = css(mix(P.rim, [255, 252, 240], 0.5), 1); q.fillRect(0, 0, wpx, hpx);
    q.globalCompositeOperation = 'destination-out';
    const sh = 1.6 + 3.4 * prox;
    q.drawImage(c.cv, -lx * sh, ly * sh);
    q.globalCompositeOperation = 'source-over';
    const ra = (0.45 + 0.55 * prox) * (0.12 + 0.88 * P.golden);
    g.save(); g.globalCompositeOperation = 'source-atop';
    g.globalAlpha = ra * 0.6; g.filter = 'blur(3px)'; g.drawImage(rimCv, 0, 0);
    g.globalAlpha = ra; g.filter = 'blur(0.6px)'; g.drawImage(rimCv, 0, 0);
    g.restore();
  }
  // warm light on the side facing the sun (and the flat bases at sunset)
  g.globalCompositeOperation = 'source-atop';
  L = g.createLinearGradient(wpx / 2 - lx * wpx * 0.5, hpx / 2 + ly * hpx * 0.5, wpx / 2 + lx * wpx * 0.5, hpx / 2 - ly * hpx * 0.5);
  L.addColorStop(0, css(P.cShade, 0.06)); L.addColorStop(0.6, css(P.cLit, 0)); L.addColorStop(1, css(P.rim, 0.3 * prox));
  g.fillStyle = L; g.fillRect(0, 0, wpx, hpx);
  g.globalCompositeOperation = 'source-over';
}

export function drawSky(g, st) {
  const { W, H, DPR, cam, ppd, sun, P, time, near } = st;
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  const sy = (y) => H / 2 - (y - cam.yc) * ppd;
  const sxf = (x) => (near(x, cam.az) - cam.az) * ppd + W / 2;
  // base gradient, cooler away from the sun
  const top = sy(60), bot = sy(-12);
  const gr = g.createLinearGradient(0, top, 0, bot);
  const stop = (y, c) => gr.addColorStop(Math.max(0, Math.min(1, (sy(y) - top) / (bot - top))), css(c));
  stop(60, P.zen); stop(30, P.up); stop(17, P.rose); stop(8, P.mid); stop(1, mix(P.hor, P.mid, 0.3)); stop(-12, P.hor);
  g.fillStyle = gr; g.fillRect(0, 0, W, H);
  const sx = sxf(sun.x), ssy = sy(sun.y);
  // great soft glow around the sun and along the horizon
  const R = 34 * ppd;
  const glowA = 0.55 + 0.45 * Math.max(0, Math.min(1, (sun.el + 9) / 9));
  let rg = g.createRadialGradient(sx, ssy, 0, sx, ssy, R);
  rg.addColorStop(0, css(P.glow, glowA)); rg.addColorStop(0.06, css(P.glow, glowA * 0.8)); rg.addColorStop(0.22, css(mix(P.glow, P.mid, 0.5), glowA * 0.42)); rg.addColorStop(0.55, css(P.mid, glowA * 0.12)); rg.addColorStop(1, css(P.mid, 0));
  g.fillStyle = rg; g.fillRect(0, 0, W, H);
  g.save();
  g.translate(sx, sy(0)); g.scale(3.2, 1);
  const hr = 11 * ppd;
  rg = g.createRadialGradient(0, 0, 0, 0, 0, hr);
  rg.addColorStop(0, css(P.glow, 0.7 * glowA)); rg.addColorStop(0.5, css(P.glow, 0.25 * glowA)); rg.addColorStop(1, css(P.glow, 0));
  g.fillStyle = rg; g.fillRect(-hr, -hr, hr * 2, hr * 2);
  g.restore();

  // stars
  if (P.night > 0.02) {
    const t = time / 1000;
    g.fillStyle = '#fff';
    for (const s of stars) {
      const x = sxf(s.x), y = sy(s.y);
      if (x < -2 || x > W + 2 || y < -2 || y > H) continue;
      const tw = 0.75 + 0.25 * Math.sin(t * (1.5 + s.m * 3) + s.ph);
      const a = P.night * (0.35 + 0.65 * s.m) * tw * Math.min(1, (s.y - 4) / 10);
      if (a < 0.03) continue;
      const z = 0.9 + s.m * 1.6;
      g.globalAlpha = a; g.fillRect(x - z / 2, y - z / 2, z, z);
    }
    g.globalAlpha = 1;
  }

  // god rays from the sun: painted small and blurred, then laid over the sky
  const rayK = (0.3 + 0.7 * P.golden) * Math.max(0, Math.min(1, (sun.el + 6) / 5));
  if (rayK > 0.02) {
    const q = 4, rw = Math.ceil(W / q), rh = Math.ceil(H / q);
    if (!rayCv) { rayCv = document.createElement('canvas'); }
    if (rayCv.width !== rw || rayCv.height !== rh) { rayCv.width = rw; rayCv.height = rh; }
    const r = rayCv.getContext('2d');
    r.clearRect(0, 0, rw, rh);
    r.filter = 'blur(2.5px)';
    const L = Math.max(rw, rh) * 1.5, ox = sx / q, oy = ssy / q;
    const t = time / 1000;
    for (let i = 0; i < 15; i++) {
      const base = -Math.PI * (0.02 + 0.96 * (i / 14)) + Math.sin(i * 12.9898) * 0.1;
      const wdt = 0.02 + 0.035 * Math.abs(Math.sin(i * 78.233));
      const a = (0.25 + 0.5 * Math.abs(Math.sin(i * 3.7))) * (0.55 + 0.45 * Math.sin(t * 0.22 + i * 1.7));
      const rgr = r.createRadialGradient(ox, oy, 0, ox, oy, L);
      rgr.addColorStop(0, css(P.rim, a)); rgr.addColorStop(0.15, css(P.rim, a * 0.7)); rgr.addColorStop(0.5, css(P.rim, a * 0.15)); rgr.addColorStop(1, css(P.rim, 0));
      r.fillStyle = rgr;
      r.beginPath(); r.moveTo(ox, oy);
      r.lineTo(ox + Math.cos(base - wdt) * L, oy + Math.sin(base - wdt) * L);
      r.lineTo(ox + Math.cos(base + wdt) * L, oy + Math.sin(base + wdt) * L);
      r.closePath(); r.fill();
    }
    r.filter = 'none';
    g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.3 * rayK;
    g.drawImage(rayCv, 0, 0, W, H);
    g.restore();
  }

  // moon and evening star
  const moonA = Math.max(0, Math.min(1, (1.5 - sun.el) / 5));
  if (moonA > 0.01 && moon) {
    const mx = sxf(moon.x), my = sy(moon.y), r = Math.max(7, 0.75 * ppd);
    const ang = Math.atan2(ssy - my, sx - mx);
    g.save(); g.translate(mx, my); g.rotate(ang);
    const halo = g.createRadialGradient(0, 0, r, 0, 0, r * 5);
    halo.addColorStop(0, css([255, 244, 220], 0.18 * moonA)); halo.addColorStop(1, css([255, 244, 220], 0));
    g.fillStyle = halo; g.fillRect(-r * 5, -r * 5, r * 10, r * 10);
    g.fillStyle = css(mix(P.up, [255, 255, 255], 0.2), 0.35 * moonA);
    g.beginPath(); g.arc(0, 0, r, 0, 6.2832); g.fill();
    g.fillStyle = css([255, 248, 226], moonA);
    g.beginPath(); g.arc(0, 0, r, -Math.PI / 2, Math.PI / 2); g.ellipse(0, 0, r * 0.62, r, 0, Math.PI / 2, -Math.PI / 2, true); g.fill();
    g.restore();
    const vx = mx + (st.V.cfg.dawn ? -1 : 1) * 3.2 * ppd, vy = my + 2.4 * ppd;
    const va = moonA * 0.95;
    const vg = g.createRadialGradient(vx, vy, 0, vx, vy, 9);
    vg.addColorStop(0, css([255, 255, 245], va)); vg.addColorStop(0.25, css([255, 250, 220], va * 0.5)); vg.addColorStop(1, css([255, 250, 220], 0));
    g.fillStyle = vg; g.fillRect(vx - 9, vy - 9, 18, 18);
  }

  // the sun itself
  if (sun.el > -1.5) {
    const r = Math.max(10, 0.95 * ppd);
    const h = g.createRadialGradient(sx, ssy, 0, sx, ssy, r * 5);
    h.addColorStop(0, css(P.sun, 0.9)); h.addColorStop(0.2, css(P.sun, 0.75)); h.addColorStop(0.32, css(P.glow, 0.35)); h.addColorStop(1, css(P.glow, 0));
    g.fillStyle = h; g.fillRect(sx - r * 5, ssy - r * 5, r * 10, r * 10);
    const flat = 1 - Math.max(0, Math.min(0.12, (1.5 - sun.el) * 0.04));
    g.fillStyle = css(mix(P.sun, [255, 255, 250], 0.5));
    g.beginPath(); g.ellipse(sx, ssy, r, r * flat, 0, 0, 6.2832); g.fill();
  }
  // clouds (repainted when the light changes)
  const kWant = [14, 20, 28, 40, 56].find((q) => q >= ppd * DPR * 0.9) || 56;
  const key = `${Math.round(sun.el * 4)}|${Math.round(sun.x)}|${kWant}`;
  if (key !== cloudKey) { K = kWant; for (const c of clouds) paintCloud(c, st); cloudKey = key; }
  const drift = time * 0.00003;
  for (const c of clouds) {
    const cx = near(c.x + drift * (1 + c.drift), cam.az);
    const x0 = sxf(cx + c.bx0), x1 = sxf(cx + c.bx1);
    if (x1 < -10 || x0 > W + 10) continue;
    const y0 = sy(c.y + c.by1), y1 = sy(c.y + c.by0);
    if (y1 < -10 || y0 > H) continue;
    g.drawImage(c.cv, x0, y0, x1 - x0, y1 - y0);
  }

}
