// Floració — the plate: paper, watercolour base, rivers, ink-and-wash villages, italic lettering.
import { rng } from './flora.js';

export const PAPER = '#f4ecd6';
const SERIF = '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif';

// procedural paper tooth: fibres + speckles, tiled
export function makeGrain() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'), id = g.createImageData(256, 256), r = rng(11);
  for (let i = 0; i < 256 * 256; i++) { const v = 236 + r() * 19; id.data[i * 4] = v; id.data[i * 4 + 1] = v - 2; id.data[i * 4 + 2] = v - 8; id.data[i * 4 + 3] = 255; }
  g.putImageData(id, 0, 0);
  g.globalAlpha = 0.08; g.strokeStyle = '#8a7350'; g.lineWidth = 0.6;
  for (let k = 0; k < 140; k++) { const x = r() * 256, y = r() * 256, a = r() * Math.PI, l = 4 + r() * 14; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * l * 0.5 + r() * 3, y + Math.sin(a) * l * 0.5, x + Math.cos(a) * l, y + Math.sin(a) * l); g.stroke(); }
  g.globalAlpha = 0.18; g.fillStyle = '#9b8458';
  for (let k = 0; k < 60; k++) { g.beginPath(); g.arc(r() * 256, r() * 256, 0.4 + r() * 0.6, 0, 7); g.fill(); }
  return c;
}

// --- villages: a cluster of tiny houses per place, deterministic ---
export function makeVillages(places) {
  const out = [];
  for (const p of places) {
    const r = rng(Math.round(p.x * 977 + p.y * 131));
    const n = p.p >= 4 ? 15 : p.p === 3 ? 10 : p.p === 2 ? 6 : p.k === 'neighbourhood' || p.k === 'isolated_dwelling' ? 2 : 3;
    const hs = [];
    const R = 1.2 + Math.sqrt(n) * 1.35;
    let tries = 0;
    while (hs.length < n && tries++ < 200) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * R, x = Math.cos(a) * d, y = Math.sin(a) * d * 0.75;
      if (hs.some((h) => Math.abs(h.x - x) < 2.3 && Math.abs(h.y - y) < 1.5)) continue;
      hs.push({ x, y, w: 1.9 + r() * 0.9, h: 1.3 + r() * 0.5, roof: r() < 0.82 ? 0 : 1, tone: r() });
    }
    if (p.p >= 2) hs.push({ x: (r() - 0.5) * R * 0.6, y: -0.6, w: 1.9, h: 1.7, church: 1, tone: 0.5 });
    hs.sort((a, b) => a.y - b.y);
    out.push({ ...p, houses: hs });
  }
  return out;
}

const ROOFS = ['#c8553d', '#b8492f', '#d0684a', '#a9533f'];
const WALLS = ['#efe4cf', '#e6d6bb', '#ddd0bd'];
export function drawVillage(g, v, sx, sy, k, detail) {
  // k = css px per world unit (already × houseScale)
  const ink = 'rgba(58,46,34,0.85)';
  g.lineJoin = 'round';
  for (const h of v.houses) {
    const x = sx + h.x * k, y = sy + h.y * k, w = h.w * k, hh = h.h * k;
    // shadow wash
    g.fillStyle = 'rgba(110,110,160,0.22)'; g.beginPath(); g.ellipse(x + w * 0.25, y + 0.5, w * 0.7, hh * 0.25, 0, 0, 7); g.fill();
    g.fillStyle = WALLS[(h.tone * 3) | 0];
    if (h.church) {
      const tw = w * 0.5;
      g.fillRect(x - w / 2, y - hh, w, hh); g.fillRect(x + w * 0.1, y - hh * 2.3, tw, hh * 2.3);
      g.fillStyle = ROOFS[1]; g.beginPath(); g.moveTo(x + w * 0.05, y - hh * 2.3); g.lineTo(x + w * 0.35, y - hh * 3.1); g.lineTo(x + w * 0.65, y - hh * 2.3); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(x - w * 0.6, y - hh); g.lineTo(x - w * 0.15, y - hh * 1.55); g.lineTo(x + w * 0.1, y - hh); g.closePath(); g.fill();
      if (detail) { g.strokeStyle = ink; g.lineWidth = 0.7; g.strokeRect(x - w / 2, y - hh, w, hh); g.strokeRect(x + w * 0.1, y - hh * 2.3, tw, hh * 2.3);
        g.beginPath(); g.moveTo(x + w * 0.05, y - hh * 2.3); g.lineTo(x + w * 0.35, y - hh * 3.1); g.lineTo(x + w * 0.65, y - hh * 2.3); g.stroke();
        g.fillStyle = ink; g.fillRect(x + w * 0.3, y - hh * 1.9, w * 0.1, hh * 0.3); }
      continue;
    }
    g.fillRect(x - w / 2, y - hh, w, hh);
    // lit wall on the left, shade on the right
    g.fillStyle = 'rgba(120,110,160,0.18)'; g.fillRect(x + w * 0.1, y - hh, w * 0.4, hh);
    g.fillStyle = ROOFS[(h.tone * 4) | 0];
    g.beginPath();
    if (h.roof) { g.moveTo(x - w * 0.6, y - hh); g.lineTo(x, y - hh * 1.75); g.lineTo(x + w * 0.6, y - hh); }
    else { g.moveTo(x - w * 0.62, y - hh); g.lineTo(x - w * 0.3, y - hh * 1.6); g.lineTo(x + w * 0.3, y - hh * 1.6); g.lineTo(x + w * 0.62, y - hh); }
    g.closePath(); g.fill();
    if (detail) {
      g.strokeStyle = ink; g.lineWidth = 0.6; g.stroke(); g.strokeRect(x - w / 2, y - hh, w, hh);
      g.fillStyle = 'rgba(58,46,34,0.7)'; g.fillRect(x - w * 0.22, y - hh * 0.62, w * 0.14, hh * 0.24); g.fillRect(x + w * 0.12, y - hh * 0.62, w * 0.14, hh * 0.24);
    }
  }
}

// --- rivers: pale wash + fine blue ink, width from flow ---
export function drawRivers(g, rivers, cam, W, H, k) {
  g.lineCap = 'round'; g.lineJoin = 'round';
  const minA = k > 2.2 ? 0 : k > 1.2 ? 22 : 30;
  for (let pass = 0; pass < 2; pass++) {
    for (const r of rivers) {
      const aEnd = r[r.length - 1][2];
      if (aEnd < minA) continue;
      for (let i = 0; i < r.length - 1; i += 6) {
        const j = Math.min(r.length - 1, i + 6);
        const a = r[Math.min(r.length - 1, i + 3)][2];
        if (a < minA) continue;
        const wW = Math.min(1.7, a / 300 + 0.12);
        let w = wW * k;
        if (pass === 0) { g.strokeStyle = 'rgba(150,196,222,0.55)'; g.lineWidth = Math.max(1.4, w * 2.6); }
        else { g.strokeStyle = a > 120 ? 'rgba(52,112,168,0.85)' : 'rgba(70,128,176,0.6)'; g.lineWidth = Math.max(0.5, w * 0.9); }
        g.beginPath();
        g.moveTo((r[i][0] - cam.x) * k + W / 2, (r[i][1] - cam.y) * k + H / 2);
        for (let q = i + 1; q <= j; q++) g.lineTo((r[q][0] - cam.x) * k + W / 2, (r[q][1] - cam.y) * k + H / 2);
        g.stroke();
      }
    }
  }
}

// --- labels: italic serif with paper halo, collision-culled ---
export function placeLabels(g, villages, cam, W, H, k, rects, frame) {
  const vis = [];
  const minP = k > 2.6 ? 1 : 2;
  for (const v of villages) {
    if (v.p < minP) continue;
    const sx = (v.x - cam.x) * k + W / 2, sy = (v.y - cam.y) * k + H / 2;
    if (sx < frame.x0 - 80 || sx > frame.x1 + 80 || sy < frame.y0 - 20 || sy > frame.y1 + 20) continue;
    vis.push([v, sx, sy]);
  }
  vis.sort((a, b) => b[0].p - a[0].p);
  const out = [];
  for (const [v, sx, sy] of vis) {
    const fs = v.p >= 4 ? 16 : v.p === 3 ? 14 : v.p === 2 ? 12 : 11;
    g.font = `italic ${v.p >= 3 ? 600 : 500} ${fs}px ${SERIF}`;
    const tw = g.measureText(v.n).width;
    const cands = [[sx + 8, sy - 4], [sx - 8 - tw, sy - 4], [sx - tw / 2, sy + 12], [sx - tw / 2, sy - 22]];
    for (const [x, y] of cands) {
      const rc = [x - 2, y - fs * 0.8, x + tw + 2, y + fs * 0.3];
      if (rc[0] < frame.x0 + 2 || rc[2] > frame.x1 - 2 || rc[1] < frame.y0 + 2 || rc[3] > frame.y1 - 2) continue;
      if (rects.some((o) => rc[0] < o[2] && rc[2] > o[0] && rc[1] < o[3] && rc[3] > o[1])) continue;
      rects.push(rc); out.push({ v, x, y, fs, rc }); break;
    }
  }
  for (const l of out) {
    g.font = `italic ${l.v.p >= 3 ? 600 : 500} ${l.fs}px ${SERIF}`;
    g.lineJoin = 'round'; g.strokeStyle = 'rgba(246,239,220,0.9)'; g.lineWidth = 3.2; g.strokeText(l.v.n, l.x, l.y);
    g.fillStyle = l.v.p >= 3 ? '#3a2a1c' : '#4e3d2a'; g.fillText(l.v.n, l.x, l.y);
  }
  return out;
}

// --- double-ruled plate border with corner sprigs ---
export function drawFrame(g, f) {
  g.strokeStyle = 'rgba(92,70,46,0.85)'; g.lineWidth = 1.3;
  g.strokeRect(f.x0 - 4.5, f.y0 - 4.5, f.x1 - f.x0 + 9, f.y1 - f.y0 + 9);
  g.lineWidth = 0.6; g.strokeRect(f.x0 + 0.5, f.y0 + 0.5, f.x1 - f.x0 - 1, f.y1 - f.y0 - 1);
  // tiny corner rosettes
  g.fillStyle = 'rgba(92,70,46,0.85)';
  for (const [x, y] of [[f.x0 - 2, f.y0 - 2], [f.x1 + 2, f.y0 - 2], [f.x0 - 2, f.y1 + 2], [f.x1 + 2, f.y1 + 2]]) { g.beginPath(); g.arc(x, y, 1.6, 0, 7); g.fill(); }
}

export { SERIF };
