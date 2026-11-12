// Villages at their true positions: stone houses with red roofs, a bell tower, lit windows
// at night; and the hand-lettered wooden signs with the names.
import { hex, mix, css, rng } from './painter.js';
import { lonToX, latToY, MPP, hash2 } from './terrain.js';

const SIZE = { 4: [46, 420], 3: [26, 260], 2: [13, 150], 1: [6, 80] };

export function paintVillages(g, view, light, places, spec) {
  const { W } = view;
  const night = spec.light === 'night';
  const houses = [];
  const centres = [];
  const sunRight = Math.sin(((light.sunAz - view.heading) * Math.PI) / 180) > 0;
  for (const p of places) {
    const [lon, lat] = p.coords;
    const pr = p.priority;
    const c = view.project(lon, lat, 0);
    if (!c || c.x < -60 || c.x > W + 60) continue;
    const maxD = pr >= 3 ? 30000 : pr === 2 ? 22000 : 9000;
    if (c.z > maxD || c.z < 60) continue;
    const [n0, rad] = SIZE[pr] || SIZE[1];
    const R = rng(hash2(Math.round(lon * 1e4), Math.round(lat * 1e4)) * 1e9);
    const gx = lonToX(lon), gy = latToY(lat);
    const feat = spec.featured === p.name;
    const n = feat ? Math.round(n0 * 1.5) : n0;
    let vis = 0;
    for (let k = 0; k < n; k++) {
      const a = R() * Math.PI * 2, rr = Math.sqrt(R()) * rad * (feat ? 0.75 : 1) * (k === 0 ? 0 : 1);
      const hx = gx + (Math.cos(a) * rr) / MPP, hy = gy + (Math.sin(a) * rr) / MPP;
      const h = view.T.height(hx, hy);
      const q = view.projectXY(hx, hy, h);
      if (!q) continue;
      const top = view.projectXY(hx, hy, h + (k === 0 && pr >= 2 ? 22 : 7));
      if (!view.visible(q, 0.1) && !view.visible(top, 0.06)) continue;
      vis++;
      houses.push({ q, R: R(), R2: R(), church: k === 0 && pr >= 2, tall: pr >= 3 && k === 1, place: p });
    }
    if (vis) centres.push({ p, c });
  }
  // draw each village on its own layer, then let nearer terrain hide what it should
  const byV = new Map();
  for (const hs of houses) { if (!byV.has(hs.place)) byV.set(hs.place, []); byV.get(hs.place).push(hs); }
  const layer = new OffscreenCanvas(view.W, view.H), lg = layer.getContext('2d', { willReadFrequently: true });
  const vs = [...byV.values()].sort((a, b) => b[0].q.z - a[0].q.z);
  for (const list of vs) {
    list.sort((a, b) => b.q.z - a.q.z);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, zmin = 1e9;
    for (const hs of list) { const s = hs.q.s * 40; x0 = Math.min(x0, hs.q.x - s); x1 = Math.max(x1, hs.q.x + s); y0 = Math.min(y0, hs.q.y - s); y1 = Math.max(y1, hs.q.y + 4); zmin = Math.min(zmin, hs.q.z); }
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(view.W, Math.ceil(x1)); y1 = Math.min(view.H, Math.ceil(y1));
    if (x1 <= x0 || y1 <= y0) continue;
    lg.clearRect(x0, y0, x1 - x0, y1 - y0);
    for (const hs of list) drawHouse(lg, hs, light, night, sunRight, view);
    const id = lg.getImageData(x0, y0, x1 - x0, y1 - y0), d = id.data, w = x1 - x0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) {
      if (view.Z[yy * view.W + xx] < zmin * 0.96) d[((yy - y0) * w + (xx - x0)) * 4 + 3] = 0;
    }
    lg.putImageData(id, x0, y0);
    g.drawImage(layer, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0);
  }
  return centres;
}

function drawHouse(g, { q, R: r1, R2: r2, church, tall }, light, night, sunRight, view) {
  const s = q.s; // px per metre
  const hz = (1 - Math.exp(-q.z / light.vis)) * 0.9;
  const haze = mix(hex(light.haze), hex(light.sky[2]), 0.4);
  const tint = hex(light.tint), shade = hex(light.shade);
  const k = light.bright;
  const fin = (c) => css(mix(c.map((v) => v * k), haze, hz));
  const wallLit = mix(hex(r1 > 0.5 ? '#f4e6c8' : '#ead2a8'), mix(hex('#f4e6c8'), tint, 0.5), 0.4);
  const wallSh = mix(hex('#b7a48e'), shade, light.shadeK * 0.8);
  const roof = hex(r2 > 0.7 ? '#c4553a' : r2 > 0.35 ? '#d0603e' : '#b84a36');
  const roofSh = mix(roof, shade, 0.45);
  const x = q.x, y = q.y;
  const w = (9 + r1 * 7) * s, hgt = (6 + r2 * 3) * s;
  if (w < 1.6) {
    g.fillStyle = fin(roof); g.fillRect(x - 1, y - 2, 2, 1.2);
    g.fillStyle = fin(wallLit); g.fillRect(x - 1, y - 0.8, 2, 1);
    if (night && r1 > 0.4) { g.fillStyle = 'rgba(255,214,120,0.95)'; g.fillRect(x - 0.6, y - 1.4, 1.3, 1.3); }
    return;
  }
  if (church) {
    // nave
    const nw = 22 * s, nh = 9 * s;
    box(g, x - nw * 0.2, y, nw, nh, 7 * s, fin(wallLit), fin(wallSh), fin(roof), fin(roofSh), sunRight);
    // tower
    const tw = 6 * s, th = 24 * s;
    const tx = x - nw * 0.45;
    g.fillStyle = fin(sunRight ? wallSh : wallLit); g.fillRect(tx - tw / 2, y - th, tw / 2, th);
    g.fillStyle = fin(sunRight ? wallLit : wallSh); g.fillRect(tx, y - th, tw / 2, th);
    // belfry openings
    if (tw > 3) { g.fillStyle = fin(hex('#3a2f44')); const ow = tw * 0.22; g.fillRect(tx - tw * 0.32, y - th * 0.86, ow, th * 0.1); g.fillRect(tx + tw * 0.1, y - th * 0.86, ow, th * 0.1); }
    // pyramid roof
    g.fillStyle = fin(roof); g.beginPath(); g.moveTo(tx - tw * 0.62, y - th); g.lineTo(tx, y - th - tw * 1.1); g.lineTo(tx + tw * 0.62, y - th); g.closePath(); g.fill();
    g.fillStyle = fin(roofSh); g.beginPath(); g.moveTo(sunRight ? tx - tw * 0.62 : tx + tw * 0.62, y - th); g.lineTo(tx, y - th - tw * 1.1); g.lineTo(tx, y - th); g.closePath(); g.fill();
    if (night) { g.fillStyle = 'rgba(255,214,130,0.9)'; g.fillRect(tx - tw * 0.1, y - th * 0.55, tw * 0.2, th * 0.1); }
    return;
  }
  const H = tall ? hgt * 1.4 : hgt;
  box(g, x, y, w, H, (5 + r2 * 3) * s, fin(wallLit), fin(wallSh), fin(roof), fin(roofSh), sunRight);
  // windows
  if (w > 7) {
    const nw = Math.max(1, Math.round(w / (4.5 * s * 1.3)));
    const ww = Math.max(1, 1.1 * s), wh = Math.max(1, 1.4 * s);
    for (let j = 0; j < nw; j++) for (let fl = 0; fl < (tall ? 3 : 2); fl++) {
      const wx = x - w / 2 + (w * (j + 0.5)) / nw - ww / 2, wy = y - H * (0.35 + fl * 0.3);
      if (night) g.fillStyle = hash2(j * 9 + fl, Math.round(x)) > 0.35 ? 'rgba(255,208,110,0.95)' : 'rgba(30,30,60,0.8)';
      else g.fillStyle = fin(hex('#5a4a52'));
      g.fillRect(wx, wy, ww, wh);
    }
  } else if (night && r1 > 0.3) { g.fillStyle = 'rgba(255,214,120,0.95)'; g.fillRect(x - 0.8, y - H * 0.6, 1.6, 1.6); }
}

// a house seen front-on: wall + side wall + gable roof
function box(g, x, y, w, h, rh, lit, sh, roof, roofSh, sunRight) {
  const side = w * 0.32;
  const sx = sunRight ? x - w / 2 - side * 0.5 : x + w / 2;
  g.fillStyle = sh; g.fillRect(sx, y - h + side * 0.12, side * 0.5, h - side * 0.12);
  g.fillStyle = lit; g.fillRect(x - w / 2, y - h, w, h);
  g.fillStyle = roof;
  g.beginPath(); g.moveTo(x - w / 2 - w * 0.06, y - h); g.lineTo(x - w * 0.36, y - h - rh); g.lineTo(x + w * 0.36, y - h - rh); g.lineTo(x + w / 2 + w * 0.06, y - h); g.closePath(); g.fill();
  g.fillStyle = roofSh;
  g.beginPath();
  if (sunRight) { g.moveTo(x - w / 2 - w * 0.06, y - h); g.lineTo(x - w * 0.36, y - h - rh); g.lineTo(x - w / 2 - side * 0.55, y - h - rh * 0.4); g.lineTo(x - w / 2 - side * 0.55, y - h + 1); }
  else { g.moveTo(x + w / 2 + w * 0.06, y - h); g.lineTo(x + w * 0.36, y - h - rh); g.lineTo(x + w / 2 + side * 0.55, y - h - rh * 0.4); g.lineTo(x + w / 2 + side * 0.55, y - h + 1); }
  g.closePath(); g.fill();
  g.fillStyle = 'rgba(60,30,40,0.25)'; g.fillRect(x - w / 2, y - h, w, Math.max(0.6, h * 0.08));
}

// ---------- hand-lettered wooden signs ----------
export const HAND = '"Chalkboard SE","Marker Felt","Segoe Print","Comic Sans MS","Bradley Hand",cursive';

export function paintSigns(g, view, centres, spec, places, opts = {}) {
  const { W, H } = view;
  const k = W / 720;
  const night = spec.light === 'night';
  const list = centres.filter((c) => c.p.priority >= 2 || c.p.name === spec.featured || (spec.extraSigns || []).includes(c.p.name))
    .filter((c) => !(spec.noSigns || []).includes(c.p.name))
    .filter((c) => c.p.name === spec.featured || c.c.z < (spec.signDist ?? (c.p.priority >= 3 ? 16000 : 8000)))
    .sort((a, b) => (b.p.name === spec.featured) - (a.p.name === spec.featured) || b.p.priority - a.p.priority || a.c.z - b.c.z)
    .slice(0, spec.maxSigns ?? 4);
  const rects = [...(opts.avoid || [])];
  const hits = [];
  for (const { p, c } of list) {
    const feat = p.name === spec.featured;
    const ui = W / (view.cssW || W), css0 = Math.max(10.5, Math.min(14, (view.cssW || W) * 0.03));
    const fs = Math.round(css0 * ui * (feat ? 1.3 : 1));
    g.font = `${fs}px ${HAND}`;
    const tw = g.measureText(p.name).width;
    const bw = tw + fs * 1.1, bh = fs * 1.55;
    // stand the sign a little above the village
    const top = c.y - (feat ? 34 : 22) * k * Math.min(1.6, Math.max(0.7, c.s * 120));
    let x = Math.min(W - bw - 6 * k, Math.max(6 * k, c.x - bw / 2)), y = top - bh;
    let ok = false;
    for (let tries = 0; tries < 6 && !ok; tries++) {
      ok = !rects.some((r) => x < r.x + r.w + 4 && x + bw + 4 > r.x && y < r.y + r.h + 3 && y + bh + 3 > r.y);
      if (!ok) y -= bh * 0.8;
    }
    if (!ok || y < 4) continue;
    rects.push({ x, y, w: bw, h: bh });
    // post
    g.strokeStyle = night ? '#3b2e3a' : '#6b4a32'; g.lineWidth = Math.max(1.5, 2.2 * k);
    g.beginPath(); g.moveTo(x + bw / 2, y + bh); g.lineTo(c.x, c.y - 4 * k); g.stroke();
    // plank
    const wood = feat ? (night ? '#d8b878' : '#f2d79c') : (night ? '#b8a07a' : '#ecd5a6');
    g.fillStyle = 'rgba(40,20,30,0.25)'; roundRect(g, x + 2 * k, y + 2.5 * k, bw, bh, 4 * k); g.fill();
    g.fillStyle = wood; roundRect(g, x, y, bw, bh, 4 * k); g.fill();
    g.strokeStyle = '#7a5434'; g.lineWidth = Math.max(1, 1.4 * k); roundRect(g, x, y, bw, bh, 4 * k); g.stroke();
    if (feat) { g.fillStyle = '#c4553a'; g.beginPath(); g.arc(x + fs * 0.32, y + bh / 2, fs * 0.13, 0, 7); g.arc(x + bw - fs * 0.32, y + bh / 2, fs * 0.13, 0, 7); g.fill(); }
    g.fillStyle = '#4a2c22'; g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillText(p.name, x + bw / 2, y + bh / 2 + fs * 0.04);
    hits.push({ x, y, w: bw, h: bh, place: p });
  }
  return hits;
}

export function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.lineTo(x + w - r, y); g.quadraticCurveTo(x + w, y, x + w, y + r); g.lineTo(x + w, y + h - r);
  g.quadraticCurveTo(x + w, y + h, x + w - r, y + h); g.lineTo(x + r, y + h); g.quadraticCurveTo(x, y + h, x, y + h - r); g.lineTo(x, y + r); g.quadraticCurveTo(x, y, x + r, y); g.closePath();
}
