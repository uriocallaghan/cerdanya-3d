// Paints the flat illustrated map that is "printed" on the two pages: one canvas for the whole spread.
import { PW, PD, ZN, ZS, clamp, lerp, sstep, rng, vnoise, fbm, canvas, rgb, mix, grain } from './util.js';

export const SERIF = '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua","URW Palladio L",Georgia,serif';
const INK = [70, 52, 44];
const C = {
  paper: [246, 237, 214], sun: [190, 219, 110], mid: [150, 203, 96], fresh: [104, 180, 94], alpine: [205, 217, 146],
  forest: [47, 107, 79], forestD: [33, 88, 72], rock: [193, 184, 216], rockL: [222, 214, 232], snow: [252, 253, 255],
  water: [84, 162, 228], waterL: [196, 228, 250],
};
const FIELDS = [[201, 222, 120], [168, 208, 101], [143, 198, 90], [181, 212, 107], [125, 186, 88], [214, 226, 136], [232, 216, 132], [224, 200, 112], [239, 226, 160], [206, 176, 108]];

export function paintPage(book, T, tabs) {
  const ppu = Math.min(2048 / (2 * PW), 2048 / PD), CW = Math.round(2 * PW * ppu), CH = Math.round(PD * ppu);
  const cv = canvas(CW, CH), g = cv.getContext('2d');
  const X = (x) => (x + PW) * ppu, Z = (z) => (z - ZN) * ppu;
  const R = rng(11);

  // ---- paper ----
  g.fillStyle = rgb(C.paper); g.fillRect(0, 0, CW, CH);
  for (let i = 0; i < 90; i++) { // faint blotches
    const x = R() * CW, y = R() * CH, r = 60 + R() * 220; const gr = g.createRadialGradient(x, y, 0, x, y, r);
    const warm = R() < 0.5; gr.addColorStop(0, warm ? 'rgba(232,214,176,0.16)' : 'rgba(255,252,240,0.2)'); gr.addColorStop(1, 'rgba(240,228,200,0)');
    g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r);
  }

  // a thin double frame on each page, and page numbers
  for (const s of [-1, 1]) {
    const x0 = s < 0 ? X(-PW + 0.17) : X(0.2), x1 = s < 0 ? X(-0.2) : X(PW - 0.17), y0 = Z(ZN + 0.17), y1 = Z(ZS - 0.17);
    g.strokeStyle = rgb(INK, 0.5); g.lineWidth = 1.6; g.strokeRect(x0, y0, x1 - x0, y1 - y0); g.lineWidth = 0.7; g.strokeRect(x0 + 5, y0 + 5, x1 - x0 - 10, y1 - y0 - 10);
  }

  // ---- the territory, as flat gouache masses, at twice the data resolution ----
  const U = book.unit, W2 = T.w * 2, H2 = T.h * 2, im = new ImageData(W2, H2), d = im.data;
  const elev = new Float32Array(W2 * H2);
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) elev[y * W2 + x] = T.bil(T.elev, -5 + (x + 0.5) * U, -T.zh / 2 + (y + 0.5) * U);
  const L = [-0.76, 0.42, 0.5]; { const l = Math.hypot(...L); L[0] /= l; L[1] /= l; L[2] /= l; }
  for (let y = 0; y < H2; y++) for (let x = 0; x < W2; x++) {
    const i = y * W2 + x, ux = -5 + (x + 0.5) * U, uz = -T.zh / 2 + (y + 0.5) * U;
    const m = T.bil(T.maskSoft, ux, uz), mw = T.bil(T.maskWide, ux, uz);
    let col, a = 1;
    if (m < 0.5) { // a pale wash hugging the outline, like the sea on old maps
      const t = sstep(0.0, 0.5, mw); col = [196, 222, 214]; a = t * 0.75 * (0.75 + 0.25 * vnoise(x / 9, y / 9));
      if (a < 0.01) { d[i * 4 + 3] = 0; continue; }
    } else {
      const e = elev[i], f = T.bil(T.forest, ux, uz), pl = T.bil(T.plain, ux, uz);
      const n1 = fbm(x / 46, y / 46), n2 = vnoise(x / 6.5 + 31, y / 6.5), n3 = vnoise(x / 17 - 5, y / 17 + 3);
      const xl = x > 0 ? i - 1 : i, xr = x < W2 - 1 ? i + 1 : i, yu = y > 0 ? i - W2 : i, yd = y < H2 - 1 ? i + W2 : i;
      const gx = ((elev[xr] - elev[xl]) / 113) * 1.5, gy = ((elev[yd] - elev[yu]) / 113) * 1.5, nl = Math.hypot(gx, gy, 1);
      const sh = (-gx * L[0] - gy * L[1] + L[2]) / nl; // 1 = facing the light
      const ej = e + (n1 - 0.5) * 160 + (n2 - 0.5) * 50;
      if (ej > 2660) col = C.snow;
      else if (ej > 2290) col = n3 > 0.6 ? C.rockL : C.rock;
      else if (f > 0.46 + (n2 - 0.5) * 0.2) col = n3 > 0.52 ? C.forest : C.forestD;
      else if (ej > 2040) col = C.alpine;
      else if (pl > 0.5) col = n3 > 0.5 ? C.sun : mix(C.sun, C.mid, 0.45);
      else col = n1 > 0.52 ? (n3 > 0.45 ? C.mid : C.sun) : n3 > 0.55 ? C.fresh : C.mid;
      // two-tone light: a blue-violet shade on slopes facing away, a little warmth on the lit ones
      if (sh < 0.36 + (n3 - 0.5) * 0.1) col = [col[0] * 0.7 + 16, col[1] * 0.75 + 14, col[2] * 0.88 + 42];
      else if (sh > 0.83) col = [Math.min(255, col[0] * 1.05 + 6), Math.min(255, col[1] * 1.03 + 4), col[2] * 0.96];
      if (m < 0.62) col = mix(col, [86, 70, 56], 0.75); // inked outline
    }
    d[i * 4] = col[0]; d[i * 4 + 1] = col[1]; d[i * 4 + 2] = col[2]; d[i * 4 + 3] = a * 255;
  }
  const base = canvas(W2, H2); base.getContext('2d').putImageData(im, 0, 0);
  g.imageSmoothingQuality = 'high';
  g.drawImage(base, X(-5), Z(-T.zh / 2), W2 * U * ppu, H2 * U * ppu);
  const colAt = (x, z) => { const px = clamp(((x + 5) / U) | 0, 0, W2 - 1), py = clamp(((z + T.zh / 2) / U) | 0, 0, H2 - 1), i = (py * W2 + px) * 4; return [d[i], d[i + 1], d[i + 2]]; };

  // ---- brush dabs that follow the slopes: breaks the pixel look into strokes ----
  g.lineCap = 'round';
  for (let k = 0; k < 15000; k++) {
    const x = -5 + R() * 10, z = (R() - 0.5) * T.zh; if (!T.inside(x, z) || T.bil(T.maskSoft, x, z) < 0.9) continue;
    if (T.at(T.plain, x, z) > 0.5) continue;
    const e0 = T.bil(T.elev, x, z), gx = T.bil(T.elev, x + 0.03, z) - e0, gz = T.bil(T.elev, x, z + 0.03) - e0, gl = Math.hypot(gx, gz) + 1e-3;
    const c = colAt(x, z), t = R() < 0.5 ? 1.06 : 0.95, len = (0.035 + R() * 0.05) * ppu, ax = (-gz / gl) * len, az = (gx / gl) * len;
    g.strokeStyle = rgb([c[0] * t, c[1] * t, c[2] * t], 0.55); g.lineWidth = 2.2 + R() * 3.2;
    g.beginPath(); g.moveTo(X(x) - ax, Z(z) - az); g.quadraticCurveTo(X(x) + (R() - 0.5) * 4, Z(z) + (R() - 0.5) * 4, X(x) + ax, Z(z) + az); g.stroke();
  }

  // ---- the plain: a patchwork of fields ----
  const gs = 0.135;
  for (let gz = -T.zh / 2; gz < T.zh / 2; gz += gs) for (let gx = -5; gx < 5; gx += gs) {
    const x = gx + R() * gs, z = gz + R() * gs; if (!T.inside(x, z)) continue;
    if (T.bil(T.plain, x, z) < 0.62 || T.bil(T.forest, x, z) > 0.4 || T.bil(T.maskSoft, x, z) < 0.98) continue;
    const ang = -0.42 + (fbm(x * 0.9 + 3, z * 0.9) - 0.5) * 1.5 + (R() - 0.5) * 0.25, w = gs * (0.62 + R() * 0.5) * ppu, h = gs * (0.42 + R() * 0.38) * ppu;
    const gold = clamp((T.at(T.warm, x, z) + 6) / 26, 0.12, 0.6); const c = R() < gold ? FIELDS[6 + ((R() * 4) | 0)] : FIELDS[(R() * 6) | 0];
    g.save(); g.translate(X(x), Z(z)); g.rotate(ang);
    g.beginPath(); const j = () => (R() - 0.5) * 3; g.moveTo(-w + j(), -h + j()); g.lineTo(w + j(), -h + j()); g.lineTo(w + j(), h + j()); g.lineTo(-w + j(), h + j()); g.closePath();
    g.fillStyle = rgb(c, 0.96); g.fill(); g.strokeStyle = 'rgba(78,128,66,0.5)'; g.lineWidth = 1.1; g.stroke();
    if (R() < 0.45) { g.strokeStyle = rgb([c[0] * 0.86, c[1] * 0.88, c[2] * 0.8], 0.7); g.lineWidth = 0.9; g.beginPath(); for (let s = -h + 3; s < h - 1; s += 3.6) { g.moveTo(-w + 2, s); g.lineTo(w - 2, s + (R() - 0.5)); } g.stroke(); }
    g.restore();
  }

  // ---- paths between neighbouring villages (a spanning tree of short hops) ----
  const P = book.places, used = new Uint8Array(P.length), best = new Float32Array(P.length).fill(1e9), from = new Int32Array(P.length).fill(-1);
  used[0] = 1; for (let i = 1; i < P.length; i++) { best[i] = Math.hypot(P[i].x - P[0].x, P[i].z - P[0].z); from[i] = 0; }
  g.setLineDash([5, 4.5]); g.lineWidth = 1.7; g.strokeStyle = 'rgba(168,104,62,0.9)';
  for (let n = 1; n < P.length; n++) {
    let b = -1; for (let i = 0; i < P.length; i++) if (!used[i] && (b < 0 || best[i] < best[b])) b = i;
    used[b] = 1; const a = P[from[b]], c = P[b], len = best[b];
    if (len < 1.25) { const mx = (a.x + c.x) / 2 + (c.z - a.z) * (R() - 0.5) * 0.3, mz = (a.z + c.z) / 2 - (c.x - a.x) * (R() - 0.5) * 0.3; g.beginPath(); g.moveTo(X(a.x), Z(a.z)); g.quadraticCurveTo(X(mx), Z(mz), X(c.x), Z(c.z)); g.stroke(); }
    for (let i = 0; i < P.length; i++) if (!used[i]) { const dd = Math.hypot(P[i].x - c.x, P[i].z - c.z); if (dd < best[i]) { best[i] = dd; from[i] = b; } }
  }
  g.setLineDash([]);

  // ---- rivers: pale bank, blue ribbon, a light thread in the big ones ----
  g.lineJoin = 'round';
  const wOf = (s) => 1.3 + Math.pow(s / 559, 0.62) * 8.5;
  for (const pass of [0, 1, 2]) for (const r of book.rivers) {
    for (let k = 0; k + 5 < r.length; k += 3) {
      const w = wOf((r[k + 2] + r[k + 5]) / 2); if (pass === 2 && w < 4.2) continue;
      const x0 = X(r[k]), y0 = Z(r[k + 1]), x1 = X(r[k + 3]), y1 = Z(r[k + 4]);
      const px = k >= 3 ? X(r[k - 3]) : x0, py = k >= 3 ? Z(r[k - 2]) : y0;
      g.strokeStyle = pass === 0 ? 'rgba(244,250,244,0.85)' : pass === 1 ? rgb(C.water) : rgb(C.waterL, 0.9);
      g.lineWidth = pass === 0 ? w + 2.6 : pass === 1 ? w : w * 0.28;
      g.beginPath(); g.moveTo((px + x0) / 2, (py + y0) / 2); g.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2); g.stroke();
    }
  }

  // ---- tiny printed trees and flowers ----
  const fir = [0, 1, 2].map((v) => { const c = canvas(12, 16), q = c.getContext('2d'); q.fillStyle = rgb([[31, 85, 70], [40, 98, 74], [52, 116, 82]][v]); q.beginPath(); q.moveTo(6, 0); q.lineTo(11, 9); q.lineTo(8, 9); q.lineTo(12, 15); q.lineTo(0, 15); q.lineTo(4, 9); q.lineTo(1, 9); q.closePath(); q.fill(); q.fillStyle = 'rgba(126,186,104,0.75)'; q.beginPath(); q.moveTo(6, 1); q.lineTo(2, 9); q.lineTo(4.4, 8.6); q.lineTo(0.8, 14.6); q.lineTo(3.4, 14.6); q.closePath(); q.fill(); return c; });
  const bush = [0, 1].map((v) => { const c = canvas(14, 13), q = c.getContext('2d'); q.fillStyle = rgb(v ? [70, 146, 84] : [86, 160, 86]); q.beginPath(); q.arc(7, 6.5, 6, 0, 7); q.fill(); q.fillStyle = 'rgba(170,214,120,0.8)'; q.beginPath(); q.arc(5, 4.6, 3, 0, 7); q.fill(); q.fillStyle = 'rgba(60,84,120,0.35)'; q.beginPath(); q.ellipse(8, 12, 5, 1.2, 0, 0, 7); q.fill(); return c; });
  const pts = [];
  for (let k = 0; k < 26000; k++) { const x = -5 + R() * 10, z = (R() - 0.5) * T.zh; if (!T.inside(x, z) || T.bil(T.maskSoft, x, z) < 0.97) continue; const f = T.bil(T.forest, x, z), pl = T.bil(T.plain, x, z); if (f > 0.5 && R() < 0.62) pts.push([x, z, 0, R()]); else if (pl > 0.6 && R() < 0.05) pts.push([x, z, 1, R()]); else if (f < 0.3 && R() < 0.06 && T.bil(T.elev, x, z) < 2200) pts.push([x, z, 2, R()]); }
  pts.sort((a, b) => a[1] - b[1]);
  for (const [x, z, kind, r] of pts) {
    if (kind === 0) { const s = 0.75 + r * 0.55; g.drawImage(fir[(r * 3) | 0], X(x) - 6 * s, Z(z) - 14 * s, 12 * s, 16 * s); }
    else if (kind === 1) { const s = 0.7 + r * 0.5; g.drawImage(bush[(r * 2) | 0], X(x) - 7 * s, Z(z) - 11 * s, 14 * s, 13 * s); }
    else { g.fillStyle = r < 0.4 ? 'rgba(255,255,250,0.95)' : r < 0.75 ? 'rgba(255,226,96,0.95)' : 'rgba(246,150,170,0.95)'; for (let q = 0; q < 3; q++) { g.beginPath(); g.arc(X(x) + (q - 1) * 4 + r * 3, Z(z) + ((q * 7) % 5) - 2, 1.25, 0, 7); g.fill(); } }
  }

  // ---- glue tabs under the standing pieces ----
  for (const t of tabs) {
    const x0 = X(t.x0), x1 = X(t.x1), y0 = Z(t.z), dep = (t.d ?? 0.05) * ppu;
    g.fillStyle = 'rgba(70,60,110,0.14)'; g.fillRect(x0 + 2, y0 + 2, x1 - x0, dep);
    g.fillStyle = 'rgba(251,246,230,0.8)'; g.fillRect(x0, y0 - 1, x1 - x0, dep);
    g.strokeStyle = 'rgba(120,98,78,0.28)'; g.lineWidth = 1; g.strokeRect(x0 + 0.5, y0 - 0.5, x1 - x0 - 1, dep - 1);
  }

  // ---- lettering and ornaments in the margins ----
  const text = (s, x, z, size, o = {}) => {
    g.save(); g.translate(X(x), Z(z)); g.rotate(o.rot ?? 0); g.font = `${o.style ?? 'italic'} ${o.weight ?? 400} ${size * ppu}px ${SERIF}`; g.textAlign = o.align ?? 'center'; g.textBaseline = 'middle';
    if (o.spacing) g.letterSpacing = `${o.spacing * size * ppu}px`;
    g.fillStyle = o.color ?? rgb(INK, 0.55); g.fillText(s, 0, 0); g.restore();
  };
  // the band below the map, nearest to the reader: title on the right page, a few lines of story on the left
  {
    g.save(); g.translate(X(2.72), Z(5.12)); g.rotate(-0.02);
    g.font = `italic 700 ${0.78 * ppu}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.fillStyle = 'rgba(214,170,92,0.55)'; g.fillText('La Cerdanya', 3, 4);
    g.fillStyle = '#8d2f2a'; g.fillText('La Cerdanya', 0, 0);
    const tw = g.measureText('La Cerdanya').width;
    g.strokeStyle = '#8d2f2a'; g.lineWidth = 2.6; g.lineCap = 'round'; g.beginPath(); g.moveTo(-tw / 2 + 6, 24); g.bezierCurveTo(-tw / 4, 38, tw / 4, 10, tw / 2 - 4, 26); g.stroke();
    g.font = `400 ${0.16 * ppu}px ${SERIF}`; g.letterSpacing = `${0.034 * ppu}px`; g.fillStyle = rgb(INK, 0.82); g.fillText('UNA VALL DELS PIRINEUS', 0, 0.36 * ppu);
    g.font = `italic 400 ${0.145 * ppu}px ${SERIF}`; g.letterSpacing = '0px'; g.fillStyle = rgb(INK, 0.62); g.fillText('de la serra del Cadí al Carlit, seguint el Segre', 0, 0.6 * ppu);
    g.restore();
    const lines = ['ntre la serra del Cadí i el Carlit s’obre', 'una vall ampla i assolellada: prats, camps', 'de tots els verds, pobles de teulada vermella', 'i el Segre, que hi fa camí sense pressa.'];
    const fs = 0.2 * ppu, lx = X(-4.72), ly = Z(4.98);
    g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.fillStyle = '#8d2f2a'; g.font = `700 ${fs * 2.5}px ${SERIF}`; g.fillText('E', lx, ly + fs * 1.18); const cap = g.measureText('E').width + 5;
    g.fillStyle = rgb(INK, 0.86); g.font = `italic 400 ${fs}px ${SERIF}`;
    lines.forEach((t, i) => g.fillText(t, lx + (i < 2 ? cap : 0), ly + i * fs * 1.36));
    // scale bar in the empty corner by the Puigmal: 10 km
    const u10 = (10 / 82.0 / 0.64) * 10 * ppu, sx = X(3.0), sy = Z(3.7);
    g.strokeStyle = rgb(INK, 0.7); g.lineWidth = 1.4; g.strokeRect(sx, sy, u10, 5); g.fillStyle = rgb(INK, 0.7); g.fillRect(sx, sy, u10 / 4, 5); g.fillRect(sx + u10 / 2, sy, u10 / 4, 5);
    g.font = `400 ${0.1 * ppu}px ${SERIF}`; g.textAlign = 'center'; g.fillStyle = rgb(INK, 0.7); g.fillText('0', sx, sy - 5); g.fillText('5', sx + u10 / 2, sy - 5); g.fillText('10 km', sx + u10, sy - 5);
  }
  // compass rose, far left corner
  {
    const cx = X(-4.2), cy = Z(-3.45), r = 0.56 * ppu; g.save(); g.translate(cx, cy); g.rotate(0.04);
    g.strokeStyle = rgb(INK, 0.7); g.lineWidth = 1.6; g.beginPath(); for (let a = 0; a <= 6.4; a += 0.2) { const rr = r * 0.74 + Math.sin(a * 5) * 1.2; a === 0 ? g.moveTo(rr, 0) : g.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); } g.stroke();
    g.lineWidth = 0.9; g.beginPath(); g.arc(0, 0, r * 0.66, 0, 7); g.stroke();
    for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4 - Math.PI / 2, long = k % 2 === 0, len = long ? r : r * 0.56, wd = long ? r * 0.15 : r * 0.1; g.save(); g.rotate(a); g.beginPath(); g.moveTo(len, 0); g.lineTo(0, -wd); g.lineTo(0, 0); g.closePath(); g.fillStyle = k === 0 ? '#8d2f2a' : rgb(INK, 0.82); g.fill(); g.beginPath(); g.moveTo(len, 0); g.lineTo(0, wd); g.lineTo(0, 0); g.closePath(); g.fillStyle = 'rgba(250,244,226,0.9)'; g.fill(); g.strokeStyle = rgb(INK, 0.8); g.lineWidth = 1; g.beginPath(); g.moveTo(len, 0); g.lineTo(0, -wd); g.lineTo(0, wd); g.closePath(); g.stroke(); g.restore(); }
    g.fillStyle = '#8d2f2a'; g.font = `700 ${0.24 * ppu}px ${SERIF}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', 0, -r - 0.17 * ppu);
    g.restore();
  }
  // the neighbours
  for (const [s, x, z, rot] of [['ANDORRA', -3.55, -2.2, -0.5], ['ALT URGELL', -4.62, 0.62, -1.45], ['BERGUEDÀ', 0.9, 4.0, 0.04], ['RIPOLLÈS', 4.35, 2.45, 0.9], ['CONFLENT', 4.75, -0.9, 1.5], ['CAPCIR', 3.75, -3.2, 0.5], ['ARIEJA', -0.75, -3.75, -0.12]]) text(s, x, z, 0.135, { rot, style: 'normal', spacing: 0.32, color: rgb(INK, 0.42) });
  for (const s of [-1, 1]) text(s < 0 ? '12' : '13', s < 0 ? -PW + 0.42 : PW - 0.42, ZS - 0.36, 0.11, { style: 'normal', color: rgb(INK, 0.6) });
  // gutter shade and paper tooth
  const gg = g.createLinearGradient(X(-0.5), 0, X(0.5), 0); gg.addColorStop(0, 'rgba(96,74,84,0)'); gg.addColorStop(0.42, 'rgba(96,74,84,0.10)'); gg.addColorStop(0.5, 'rgba(70,52,66,0.42)'); gg.addColorStop(0.58, 'rgba(96,74,84,0.10)'); gg.addColorStop(1, 'rgba(96,74,84,0)');
  g.fillStyle = gg; g.fillRect(X(-0.5), 0, ppu, CH);
  g.globalCompositeOperation = 'multiply'; g.globalAlpha = 1; g.fillStyle = g.createPattern(grain(160, 5, 9, 244), 'repeat'); g.fillRect(0, 0, CW, CH);
  g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
  return cv;
}
