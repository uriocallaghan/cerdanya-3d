// The six posters: view windows, palettes, lettering and foreground illustrations.
import * as F from './fg.js';

const BASE = {
  paper: '#f1e3c3', ink: '#2a2740', accent: '#d9543a', labelHalo: '#f8efd8',
  haze: '#e2e3f0', fogMax: 0.4, mist: 0.45, mistReach: 0.45, rim: '#fff4d2',
  bands: [['#b8d66a', '#5fae5a'], ['#8cc265', '#4f8f62'], ['#6fa58a', '#93b9b4'], ['#7f8ad6', '#b9bfea'], ['#9ea4e2', '#d6d6f2']],
  meadow: '#a6cf6a', meadowBase: '#6aa863', field: '#ecc75c', fieldBase: '#d9a548', forest: '#2f6b4f', forestLit: '#4f8f5a', forestBase: '#1f5546', rock: '#c9b3a4', water: '#4aa6dc', snow: '#fffaf0',
  shadow: '#5f58b0', shadeA: 0.46, light: '#ffe9a6', lightA: 0.34,
  sky: [[0, '#2f7fd6'], [0.55, '#7fbbea'], [1, '#f6ead0']],
  sun: '#fff6d8', sunHalo: '#ffe9a8', ray: '#fff4cf',
  cloud: '#fffdf6', cloudMid: '#e6e1f1', cloudShade: '#b8b2da',
  title: '#fff6e0', titleShadow: '#c8462e', band: '#24357a', bandInk: '#f6e9c8',
};
const pal = (o) => ({ ...BASE, ...o });

// shared lettering scheme: kicker + big title + subtitle on top, railway band at the foot
function lettering({ kicker, title, sub, place = 'top', subColor }) {
  return (g, env, T) => {
    const { a, pal } = env;
    const W = a.w;
    // foot band
    const bh = Math.max(46, a.h * 0.085);
    const by = a.h - bh;
    g.fillStyle = pal.band; g.fillRect(0, by, W, bh);
    g.fillStyle = pal.bandInk; g.fillRect(0, by + 3, W, 1.2);
    // stepped deco corners on the band edge
    for (const s of [-1, 1]) {
      const x = s < 0 ? 0 : W;
      g.beginPath(); g.moveTo(x, by); g.lineTo(x - s * bh * 0.9, by); g.lineTo(x - s * bh * 0.9, by - bh * 0.12); g.lineTo(x - s * bh * 0.55, by - bh * 0.12);
      g.lineTo(x - s * bh * 0.55, by - bh * 0.24); g.lineTo(x, by - bh * 0.24); g.closePath(); g.fillStyle = pal.band; g.fill();
    }
    const l1 = 'FERROCARRILS · LÍNIA DE LA CERDANYA';
    let fs = Math.min(bh * 0.24, (W * 0.86) / T.measure(l1, 'display', 0.14));
    T.drawText(g, l1, W / 2, by + bh * 0.52, fs, { align: 'center', color: pal.bandInk, track: 0.14 });
    const l2 = 'BARCELONA · PUIGCERDÀ · LA TOR DE QUEROL · VILAFRANCA';
    const fs2 = Math.min(bh * 0.13, (W * 0.84) / T.measure(l2, 'light', 0.22));
    T.drawText(g, l2, W / 2, by + bh * 0.8, fs2, { align: 'center', color: T.rgba(pal.bandInk, 0.85), weight: 'light', track: 0.22 });

    // title block
    const lines = title.split('\n');
    const maxW = W * 0.9;
    let ts = Math.min(a.h * 0.088, W * 0.2);
    for (const ln of lines) ts = Math.min(ts, maxW / T.measure(ln, 'bold', 0.06));
    const ks = Math.max(7.5, Math.min(ts * 0.26, (W * 0.8) / T.measure(kicker, 'light', 0.32)));
    const ss = Math.max(7, Math.min(ts * 0.26, (W * 0.74) / T.measure(sub, 'display', 0.2)));
    const top = place === 'top' ? a.h * 0.045 : by - (ks * 2.2 + lines.length * ts * 1.22 + ss * 2.2) - a.h * 0.02;
    let y = top + ks * 1.5;
    T.drawText(g, kicker, W / 2, y, ks, { align: 'center', weight: 'light', track: 0.32, color: pal.kickerInk || pal.ink });
    // little rules either side of the kicker
    const kw = T.measure(kicker, 'light', 0.32) * ks;
    g.fillStyle = pal.kickerInk || pal.ink;
    if (W / 2 - kw / 2 - ks * 3.4 > 6) { g.fillRect(W / 2 - kw / 2 - ks * 3.2, y - ks * 0.55, ks * 2.2, 1); g.fillRect(W / 2 + kw / 2 + ks * 1, y - ks * 0.55, ks * 2.2, 1); }
    y += ks * 0.9;
    for (const ln of lines) {
      y += ts * 1.18;
      T.drawText(g, ln, W / 2, y, ts, { align: 'center', weight: 'bold', track: 0.06, color: pal.title, shadow: [ts * 0.055, ts * 0.055], shadowColor: pal.titleShadow });
    }
    y += ss * 2.1;
    // subtitle on a ribbon plate with notched ends
    const sw = T.measure(sub, 'display', 0.2) * ss, pw = sw + ss * 2.6, ph = ss * 2.1, px = W / 2 - pw / 2, py = y - ss * 1.55;
    g.fillStyle = pal.plate || pal.titleShadow;
    g.beginPath(); g.moveTo(px - ss * 0.9, py); g.lineTo(px + pw + ss * 0.9, py); g.lineTo(px + pw + ss * 0.2, py + ph / 2); g.lineTo(px + pw + ss * 0.9, py + ph);
    g.lineTo(px - ss * 0.9, py + ph); g.lineTo(px - ss * 0.2, py + ph / 2); g.closePath(); g.fill();
    g.fillStyle = T.rgba(pal.plateInk || '#fff6e0', 0.9); g.fillRect(px, py + ss * 0.22, pw, 0.8); g.fillRect(px, py + ph - ss * 0.22 - 0.8, pw, 0.8);
    T.drawText(g, sub, W / 2, y, ss, { align: 'center', track: 0.2, color: subColor || pal.plateInk || '#fff6e0' });
  };
}

export const SERIES = [
  {
    id: 'sol', no: 1, title: 'LA CERDANYA', imprint: 'LITOGRAFIA DE LA PLANA · PUIGCERDÀ',
    view: { xc: 0, yTop: 30, V: 60 },
    pal: pal({ sky: [[0, '#2e78cf'], [0.5, '#86bde8'], [0.86, '#f9e6b8'], [1, '#fbd99a']], titleShadow: '#c8462e', band: '#23366f', subInk: '#b2402c' }),
    sun: { x: 0.18, y: 0.3, r: 0.07 }, rays: { n: 36, alpha: 0.34, reach: 0.9, rot: 3 },
    clouds: [{ x: 0.78, y: 0.36, s: 0.42, seed: 3, n: 7 }, { x: 0.3, y: 0.42, s: 0.26, seed: 9, n: 5 }],
    reserve: [[0, 0, 1, 0.25], [0, 0.9, 1, 0.1]],
    letter: lettering({ kicker: 'VISITEU', title: 'LA CERDANYA', sub: 'EL SOL DELS PIRINEUS' }),
    fg: F.fgSol,
  },
  {
    id: 'estany', no: 2, title: 'PUIGCERDÀ', imprint: 'LITOGRAFIA DE LA PLANA · PUIGCERDÀ',
    view: { xc: 0, yTop: 33, V: 62 },
    pal: pal({ sky: [[0, '#3a8ee0'], [0.6, '#9fd0f0'], [1, '#eef3e2']], titleShadow: '#1f4e8c', title: '#fff6e0', band: '#b23a2a', accent: '#2f6fb8', subInk: '#1f4e8c' }),
    sun: { x: 0.82, y: 0.2, r: 0.055 }, rays: null,
    clouds: [{ x: 0.25, y: 0.33, s: 0.5, seed: 21, n: 8, tower: 1 }, { x: 0.86, y: 0.4, s: 0.3, seed: 5, n: 5, dir: -1 }],
    reserve: [[0, 0, 1, 0.25], [0, 0.9, 1, 0.1]],
    letter: lettering({ kicker: 'ESTIUEJEU A', title: 'PUIGCERDÀ', sub: 'I EL SEU ESTANY' }),
    fg: F.fgEstany,
  },
  {
    id: 'llivia', no: 3, title: 'LLÍVIA', imprint: 'LITOGRAFIA DE LA PLANA · PUIGCERDÀ',
    view: { xc: 0, yTop: 30, V: 58 },
    pal: pal({ sky: [[0, '#4a86d6'], [0.55, '#a9cbe9'], [0.9, '#fbe3c0'], [1, '#f7cf9c']], titleShadow: '#2c6b45', band: '#2c5a3e', accent: '#d9543a', subInk: '#2c5a3e' }),
    sun: { x: 0.8, y: 0.27, r: 0.06 }, rays: { n: 28, alpha: 0.26, reach: 0.8, rot: 0 },
    clouds: [{ x: 0.2, y: 0.38, s: 0.36, seed: 13, n: 6 }],
    streaks: [{ y: 0.29, x0: 0.0, x1: 0.55, h: 0.012 }, { y: 0.315, x0: 0.08, x1: 0.45, h: 0.008 }],
    reserve: [[0, 0, 1, 0.25], [0, 0.9, 1, 0.1]],
    letter: lettering({ kicker: 'LA VILA DE', title: 'LLÍVIA', sub: 'ANTIGA CAPITAL DE LA CERDANYA' }),
    fg: F.fgLlivia,
  },
  {
    id: 'puigmal', no: 4, title: 'PUIGMAL', imprint: 'LITOGRAFIA DE LA PLANA · PUIGCERDÀ',
    view: { xc: 0, yTop: 30, V: 62 },
    pal: pal({ sky: [[0, '#1f63c4'], [0.55, '#68aee8'], [1, '#e6f0f4']], titleShadow: '#d9822b', band: '#1d2f63', title: '#fffaf0', accent: '#e0902c' }),
    sun: { x: 0.12, y: 0.17, r: 0.05 }, rays: null,
    clouds: [{ x: 0.72, y: 0.44, s: 0.62, seed: 31, n: 8, tower: 3, puff: 1.05 }, { x: 0.12, y: 0.45, s: 0.26, seed: 2, n: 6 }],
    reserve: [[0, 0, 1, 0.25], [0, 0.9, 1, 0.1]],
    letter: lettering({ kicker: 'PUGEU AL', title: 'PUIGMAL', sub: 'EL SOSTRE DE LA CERDANYA · 2913 M' }),
    fg: F.fgPuigmal,
  },
  {
    id: 'tren', no: 5, title: 'EL TREN GROC', imprint: 'LITOGRAFIA DE LA PLANA · PUIGCERDÀ',
    view: { xc: 0, yTop: 31, V: 60 },
    pal: pal({ sky: [[0, '#2f86d8'], [0.6, '#93cdea'], [1, '#fff1cf']], titleShadow: '#c8462e', title: '#ffd23a', band: '#b0302a', accent: '#ffcf33' }),
    sun: { x: 0.85, y: 0.31, r: 0.06 }, rays: { n: 32, alpha: 0.22, reach: 0.7, rot: 5 },
    clouds: [{ x: 0.3, y: 0.38, s: 0.44, seed: 44, n: 7, tower: 1 }, { x: 0.9, y: 0.43, s: 0.22, seed: 8, n: 5, dir: -1 }],
    reserve: [[0, 0, 1, 0.25], [0, 0.9, 1, 0.1]],
    letter: lettering({ kicker: 'AMB EL', title: 'TREN GROC', sub: 'PER LES PRADES DE LA CERDANYA' }),
    fg: F.fgTren,
  },
  {
    id: 'pletes', no: 6, title: 'LES PLETES', imprint: 'LITOGRAFIA DE LA PLANA · PUIGCERDÀ',
    view: { xc: 0, yTop: 30, V: 58 },
    pal: pal({ sky: [[0, '#2a7ccc'], [0.55, '#86c6e6'], [1, '#e9f4e8']], titleShadow: '#2a5f8f', band: '#3b2f6b', accent: '#e46d3a', water: '#3f9fd6' }),
    sun: { x: 0.25, y: 0.22, r: 0.05 }, rays: { n: 40, alpha: 0.2, reach: 0.65, rot: 0 },
    clouds: [{ x: 0.72, y: 0.36, s: 0.5, seed: 61, n: 8, tower: 2 }],
    reserve: [[0, 0, 1, 0.25], [0, 0.9, 1, 0.1]],
    letter: lettering({ kicker: 'ESTIU A', title: 'LES PLETES', sub: 'ELS ESTANYS DEL CARLIT' }),
    fg: F.fgPletes,
  },
];
