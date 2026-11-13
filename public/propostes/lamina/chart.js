// The whole wall chart: paper, rods & cord, title, the section panel, the numbered key with
// painted vignettes, the inset map and the reading notes. Everything is a culled drawable in chart units.
import { rng, hash, tint, fillBlob, smoothPath } from './paint.js';
import * as F from './figures.js';
import { buildSection, SPECIES, FONTS, spaced, drawMarker } from './section.js';

export const CW = 2000, CHH = 3130;
export const WORLD = { x0: -120, y0: -330, x1: CW + 120, y1: CHH + 80 };
export const PANEL = { x0: 60, y0: 345, x1: CW - 60, y1: 1490 };
const LEG = { x0: 60, y0: 1530, x1: CW - 60, y1: 2405 };
const MAP = { x0: 60, y0: 2445, x1: 1020, y1: 3015 };
const TXT = { x0: 1060, y0: 2445, x1: CW - 60, y1: 3015 };
const INK = '#3a2c24';
const PAPER = '#efe3c4';

const SECTION_LABELS = {
  bellver: "Tall per Bellver de Cerdanya · del Cadí al Puig Pedrós",
  puigcerda: "Tall per Puigcerdà · de la Tosa d'Alp al Carlit",
  llivia: 'Tall per Llívia · del Puigmal als replans de Dorres',
};

export function buildChart(data, si, assets) {
  const items = [], hits = [];
  const add = (x0, y0, x1, y1, draw) => items.push({ x0, y0, x1, y1, draw });

  // ---- wall shadow, cord & nail ----
  add(-60, -320, CW + 80, CHH + 80, (g, p) => {
    g.save(); g.shadowColor = 'rgba(60,50,40,0.35)'; g.shadowBlur = 38 * p; g.shadowOffsetX = 10 * p; g.shadowOffsetY = 16 * p;
    g.fillStyle = PAPER; g.fillRect(0, 10, CW, CHH - 20); g.restore();
  });
  add(-10, -320, CW + 10, 40, (g) => {
    const nx = CW / 2, ny = -290;
    g.strokeStyle = '#6a5440'; g.lineWidth = 4; g.lineCap = 'round';
    for (const ex of [70, CW - 70]) { g.beginPath(); g.moveTo(ex, -6); g.quadraticCurveTo((ex + nx) / 2, (ny - 6) / 2 + 14, nx, ny + 4); g.stroke(); }
    g.strokeStyle = 'rgba(255,240,210,0.35)'; g.lineWidth = 1.2;
    for (const ex of [70, CW - 70]) { g.beginPath(); g.moveTo(ex, -7); g.quadraticCurveTo((ex + nx) / 2, (ny - 6) / 2 + 13, nx, ny + 3); g.stroke(); }
    g.beginPath(); g.ellipse(nx + 5, ny + 9, 12, 5, 0, 0, 6.283); g.fillStyle = 'rgba(60,50,40,0.25)'; g.fill();
    const gr = g.createRadialGradient(nx - 3, ny - 3, 1, nx, ny, 11); gr.addColorStop(0, '#f2dc9a'); gr.addColorStop(1, '#8a6a30');
    g.beginPath(); g.arc(nx, ny, 10, 0, 6.283); g.fillStyle = gr; g.fill();
  });

  // ---- paper ----
  add(0, 0, CW, CHH, (g, p, rect) => {
    g.fillStyle = PAPER; g.fillRect(0, 0, CW, CHH);
    // yellowing towards the edges
    const e = 220;
    for (const [x, y, w, h, gx0, gy0, gx1, gy1] of [[0, 0, e, CHH, 0, 0, e, 0], [CW - e, 0, e, CHH, CW, 0, CW - e, 0], [0, 0, CW, e, 0, 0, 0, e], [0, CHH - e, CW, e, 0, CHH, 0, CHH - e]]) {
      if (x > rect.x1 || x + w < rect.x0 || y > rect.y1 || y + h < rect.y0) continue;
      const gr = g.createLinearGradient(gx0, gy0, gx1, gy1); gr.addColorStop(0, 'rgba(196,160,92,0.32)'); gr.addColorStop(1, 'rgba(196,160,92,0)');
      g.fillStyle = gr; g.fillRect(x, y, w, h);
    }
    // stains and foxing
    const R = rng(4242);
    for (let i = 0; i < 26; i++) {
      const x = R() * CW, y = R() * CHH, r = 40 + R() * 160, a = 0.03 + R() * 0.05;
      if (x + r < rect.x0 || x - r > rect.x1 || y + r < rect.y0 || y - r > rect.y1) continue;
      const gr = g.createRadialGradient(x, y, r * 0.2, x, y, r); gr.addColorStop(0, `rgba(180,140,80,${a})`); gr.addColorStop(0.85, `rgba(180,140,80,${a * 0.6})`); gr.addColorStop(1, 'rgba(180,140,80,0)');
      g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 260; i++) {
      const edge = R() < 0.7; const x = edge ? (R() < 0.5 ? R() * 140 : CW - R() * 140) : R() * CW, y = R() * CHH;
      if (x < rect.x0 - 5 || x > rect.x1 + 5 || y < rect.y0 - 5 || y > rect.y1 + 5) continue;
      g.beginPath(); g.arc(x, y, 0.8 + R() * 2.4, 0, 6.283); g.fillStyle = `rgba(150,100,50,${0.1 + R() * 0.2})`; g.fill();
    }
    // binding tape along the long edges
    g.fillStyle = 'rgba(150,120,80,0.16)'; g.fillRect(0, 0, 14, CHH); g.fillRect(CW - 14, 0, 14, CHH);
  });

  // ---- title block ----
  add(60, 40, CW - 60, 335, (g) => {
    g.fillStyle = INK; g.textAlign = 'left'; g.font = `600 21px ${FONTS.sans}`; spaced(g, 'CIÈNCIES NATURALS', 90, 92, 4, 'left');
    g.textAlign = 'right'; spaced(g, 'LÀMINA 14', CW - 90, 92, 4, 'right');
    g.font = `italic 18px ${FONTS.serif}`; g.textAlign = 'left'; g.fillText('Geografia de Catalunya', 90, 118);
    g.textAlign = 'right'; g.fillText('Sèrie: Les comarques', CW - 90, 118);
    g.textAlign = 'center'; g.fillStyle = '#26312b'; g.font = `700 148px ${FONTS.title}`;
    spaced(g, 'LA CERDANYA', CW / 2, 238, 16, 'center');
    g.fillStyle = '#8c2e22'; g.font = `italic 58px ${FONTS.serif}`;
    g.fillText('— Estatges de vegetació —', CW / 2, 305);
    // double rule
    g.strokeStyle = INK; g.lineWidth = 2.4; g.beginPath(); g.moveTo(90, 132); g.lineTo(CW - 90, 132); g.stroke();
    g.lineWidth = 0.9; g.beginPath(); g.moveTo(90, 138); g.lineTo(CW - 90, 138); g.stroke();
    // ornaments
    for (const x of [300, CW - 300]) { g.beginPath(); g.arc(x, 290, 5, 0, 6.283); g.fillStyle = '#8c2e22'; g.fill(); }
  });

  // ---- section panel ----
  const sec = buildSection(data, si, PANEL);
  items.push(...sec.items);
  hits.push(...sec.hits);
  add(PANEL.x0 - 6, PANEL.y0 - 6, PANEL.x1 + 6, PANEL.y1 + 6, (g) => {
    // cartouche with the section name + frame
    const label = SECTION_LABELS[data.sections[si].id];
    g.font = `600 22px ${FONTS.sans}`; const w = Math.min(PANEL.x1 - PANEL.x0 - 100, g.measureText(label.toUpperCase()).width + 2.2 * label.length + 70);
    const cx = (PANEL.x0 + PANEL.x1) / 2, cy = PANEL.y0 + 42;
    g.fillStyle = 'rgba(246,238,214,0.94)'; g.fillRect(cx - w / 2, cy - 24, w, 44);
    g.strokeStyle = INK; g.lineWidth = 1.2; g.strokeRect(cx - w / 2, cy - 24, w, 44); g.lineWidth = 0.6; g.strokeRect(cx - w / 2 + 4, cy - 20, w - 8, 36);
    g.fillStyle = INK; g.textAlign = 'center'; spaced(g, label.toUpperCase(), cx, cy + 6, 2.2, 'center');
    g.strokeStyle = INK; g.lineWidth = 2.6; g.strokeRect(PANEL.x0, PANEL.y0, PANEL.x1 - PANEL.x0, PANEL.y1 - PANEL.y0);
    g.lineWidth = 0.8; g.strokeRect(PANEL.x0 - 6, PANEL.y0 - 6, PANEL.x1 - PANEL.x0 + 12, PANEL.y1 - PANEL.y0 + 12);
  });

  // ---- key ----
  const legend = buildLegend(add, hits);

  // ---- inset map ----
  buildMap(add, hits, data, si, assets);

  // ---- reading notes ----
  buildNotes(add);

  // ---- footer ----
  add(60, CHH - 110, CW - 60, CHH - 38, (g) => {
    g.strokeStyle = INK; g.lineWidth = 0.9; g.beginPath(); g.moveTo(90, CHH - 95); g.lineTo(CW - 90, CHH - 95); g.stroke();
    g.font = `600 17px ${FONTS.sans}`; g.fillStyle = INK; g.textAlign = 'left'; spaced(g, 'LÀMINES ESCOLARS PUIGVERT · BARCELONA', 90, CHH - 64, 2.5, 'left');
    g.font = `italic 17px ${FONTS.serif}`; g.textAlign = 'right';
    g.fillText('Escala horitzontal 1:40.000 · altures ×3 · dades del relleu reals', CW - 90, CHH - 64);
  });

  // ---- fold marks (on top of everything) ----
  add(0, 0, CW, CHH, (g, p, rect) => {
    const folds = [[0, CHH / 3, CW, CHH / 3], [0, (2 * CHH) / 3, CW, (2 * CHH) / 3], [CW / 2, 0, CW / 2, CHH]];
    for (const [x0, y0, x1, y1] of folds) {
      const v = x0 === x1;
      if (v ? x0 + 8 < rect.x0 || x0 - 8 > rect.x1 : y0 + 8 < rect.y0 || y0 - 8 > rect.y1) continue;
      const gr = v ? g.createLinearGradient(x0 - 7, 0, x0 + 7, 0) : g.createLinearGradient(0, y0 - 7, 0, y0 + 7);
      gr.addColorStop(0, 'rgba(120,90,50,0)'); gr.addColorStop(0.45, 'rgba(120,90,50,0.09)'); gr.addColorStop(0.5, 'rgba(255,250,235,0.32)'); gr.addColorStop(0.58, 'rgba(120,90,50,0.05)'); gr.addColorStop(1, 'rgba(120,90,50,0)');
      g.fillStyle = gr; if (v) g.fillRect(x0 - 7, 0, 14, CHH); else g.fillRect(0, y0 - 7, CW, 14);
    }
  });

  // ---- rods (over the paper ends) ----
  for (const y of [-2, CHH + 2]) add(-110, y - 34, CW + 110, y + 34, (g) => drawRod(g, y, assets.tex.wood));

  return { items, hits, markers: sec.markers, sec, legend };
}

function drawRod(g, y, wood) {
  const r = 22;
  g.save();
  g.fillStyle = 'rgba(60,40,20,0.25)'; g.fillRect(-60, y + r - 4, CW + 120, 10);
  const gr = g.createLinearGradient(0, y - r, 0, y + r);
  gr.addColorStop(0, '#7a4e2c'); gr.addColorStop(0.25, '#c28a52'); gr.addColorStop(0.42, '#e2b07a'); gr.addColorStop(0.7, '#9a6034'); gr.addColorStop(1, '#4e2e18');
  g.fillStyle = gr; g.fillRect(-40, y - r, CW + 80, r * 2);
  if (wood) { const pat = g.createPattern(wood, 'repeat'); pat.setTransform(new DOMMatrix().translate(0, y - r).scale(2.2, r * 2 / 32)); g.globalAlpha = 0.35; g.globalCompositeOperation = 'multiply'; g.fillStyle = pat; g.fillRect(-40, y - r, CW + 80, r * 2); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
  // turned knobs
  for (const s of [-1, 1]) {
    const x = s < 0 ? -40 : CW + 40;
    const kg = g.createLinearGradient(0, y - 30, 0, y + 30); kg.addColorStop(0, '#5a3418'); kg.addColorStop(0.35, '#d8a26a'); kg.addColorStop(1, '#3a2010');
    g.fillStyle = kg;
    g.beginPath(); g.ellipse(x + s * 10, y, 12, 26, 0, 0, 6.283); g.fill();
    g.beginPath(); g.ellipse(x + s * 34, y, 22, 30, 0, 0, 6.283); g.fill();
    g.beginPath(); g.ellipse(x + s * 56, y, 9, 16, 0, 0, 6.283); g.fill();
    g.fillStyle = 'rgba(255,240,200,0.35)'; g.beginPath(); g.ellipse(x + s * 30, y - 14, 10, 5, 0, 0, 6.283); g.fill();
  }
  g.restore();
}

// ---------------- key (numbered legend with painted vignettes) ----------------
const VIG = {
  poplar: [0.78, 0], alder: [0.95, 0], heron: [2.1, 0], trout: [2.8, -16], stork: [2.2, 0], haystack: [1.6, 0], poppy: [4.2, 0], narcissus: [4.2, 0],
  cow: [2.05, 0], horse: [1.75, 0], oak: [0.92, 0], scotsPine: [0.8, 0], squirrel: [3.6, 0], roeDeer: [1.9, 0], fox: [2.4, 0], fir: [0.8, 0],
  mountainPine: [0.84, 0], capercaillie: [2.9, 0], bush: [3.4, 0], gentian: [4.5, 0], edelweiss: [4.5, 0], butterfly: [5.2, -30], marmot: [4.6, 0],
  sheep: [3, 0], chamois: [2.2, 0], chough: [3, -40], eagle: [1.05, -40], vulture: [0.95, -42],
};
function buildLegend(add, hits) {
  const cols = 4, rows = Math.ceil(SPECIES.length / cols);
  const cw = (LEG.x1 - LEG.x0 - 40) / cols, rh = (LEG.y1 - LEG.y0 - 70) / rows;
  const cells = [];
  add(LEG.x0, LEG.y0, LEG.x1, LEG.y0 + 60, (g) => {
    g.fillStyle = INK; g.font = `700 30px ${FONTS.title}`; g.textAlign = 'center'; spaced(g, 'PLANTES I ANIMALS', (LEG.x0 + LEG.x1) / 2, LEG.y0 + 34, 8, 'center');
    g.strokeStyle = INK; g.lineWidth = 1; g.beginPath(); g.moveTo(LEG.x0 + 40, LEG.y0 + 48); g.lineTo(LEG.x1 - 40, LEG.y0 + 48); g.stroke();
  });
  SPECIES.forEach((sp, i) => {
    const c = i % cols, r = (i / cols) | 0; // fill row by row
    const x = LEG.x0 + 20 + c * cw, y = LEG.y0 + 64 + r * rh;
    const cell = { x0: x, y0: y, x1: x + cw, y1: y + rh, sp: sp.id, n: i + 1 };
    cells.push(cell);
    add(x, y, x + cw, y + rh, (g, p) => {
      // vignette: soft oval of painted ground
      const vx = x + 78, vy = y + rh - 18; const T = tint(0); const R = rng(100 + i);
      const sky = sp.fig === 'vulture' || sp.fig === 'eagle' || sp.fig === 'chough' || sp.fig === 'butterfly';
      g.save(); g.beginPath(); g.ellipse(vx, y + rh / 2 + 2, 66, rh / 2 - 6, 0, 0, 6.283); g.clip();
      const bg = g.createLinearGradient(0, y, 0, y + rh);
      if (sp.fig === 'trout') { bg.addColorStop(0, '#9fd0e2'); bg.addColorStop(1, '#4f95ba'); }
      else if (sky) { bg.addColorStop(0, '#9cc4e4'); bg.addColorStop(1, '#eef0dc'); }
      else { bg.addColorStop(0, '#d9e8e4'); bg.addColorStop(0.62, '#f2ecd2'); bg.addColorStop(0.7, '#a9c96a'); bg.addColorStop(1, '#7fa850'); }
      g.fillStyle = bg; g.fillRect(vx - 70, y, 140, rh);
      if (!sky && sp.fig !== 'trout') { g.fillStyle = '#93b85c'; g.beginPath(); g.ellipse(vx, vy + 4, 70, 12, 0, 0, 6.283); g.fill(); }
      const [s, oy] = VIG[sp.fig] || [1, 0];
      g.translate(vx, vy + oy);
      g.scale(s, s);
      const lod = 1;
      if (sp.id === 'sheep') { for (const [ox, oy2, fl] of [[-9, 0, 0], [7, 1, 1], [-1, 3, 0]]) { g.save(); g.translate(ox, oy2); if (fl) g.scale(-1, 1); F.sheep(g, T, R, lod); g.restore(); } }
      else if (sp.id === 'wheat') { F.wheatPatch(g, T, R, 60, lod); g.translate(-8, 0); F.haystack(g, T, R, lod); }
      else if (sp.id === 'rhodo') F.bush(g, T, R, lod);
      else if (sp.id === 'chough') { F.chough(g, T, R); g.translate(14, 8); F.chough(g, T, R); }
      else F[sp.fig](g, T, R, lod);
      g.restore();
      g.strokeStyle = 'rgba(58,44,36,0.6)'; g.lineWidth = 1; g.beginPath(); g.ellipse(vx, y + rh / 2 + 2, 66, rh / 2 - 6, 0, 0, 6.283); g.stroke();
      drawMarker(g, x + 160, y + rh / 2 - 12, i + 1);
      g.textAlign = 'left'; g.fillStyle = INK; g.font = `600 21px ${FONTS.serif}`;
      wrapText(g, sp.n, x + 178, y + rh / 2 - 5, cw - 190, 22);
      g.font = `italic 15.5px ${FONTS.serif}`; g.fillStyle = '#6a5446'; g.fillText(sp.l, x + 178, y + rh / 2 + (sp.n.length > 20 ? 38 : 18));
    });
    hits.push({ kind: 'legend', sp: sp.id, n: i + 1, x0: x, y0: y, x1: x + cw, y1: y + rh });
  });
  return cells;
}
function wrapText(g, text, x, y, w, lh) {
  if (g.measureText(text).width <= w) { g.fillText(text, x, y); return; }
  const words = text.split(' '); let line = '', yy = y;
  for (const wd of words) { const t = line ? line + ' ' + wd : wd; if (g.measureText(t).width > w && line) { g.fillText(line, x, yy); line = wd; yy += lh; } else line = t; }
  g.fillText(line, x, yy);
}

// ---------------- inset map ----------------
function buildMap(add, hits, data, si, assets) {
  const { relief, places, munis, bbox } = assets.map; // bbox in grid px
  const pad = 40; const mw = MAP.x1 - MAP.x0 - pad * 2, mh = MAP.y1 - MAP.y0 - 110;
  const sc = Math.min(mw / (bbox.x1 - bbox.x0), mh / (bbox.y1 - bbox.y0));
  const ox = MAP.x0 + pad + (mw - (bbox.x1 - bbox.x0) * sc) / 2, oy = MAP.y0 + 74 + (mh - (bbox.y1 - bbox.y0) * sc) / 2;
  const M = (gx, gy) => [ox + (gx - bbox.x0) * sc, oy + (gy - bbox.y0) * sc];
  const outlinePath = (g) => { g.beginPath(); for (const ring of munis) { ring.forEach(([gx, gy], i) => { const [x, y] = M(gx, gy); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); } };
  add(MAP.x0, MAP.y0, MAP.x1, MAP.y1, (g, p) => {
    g.fillStyle = INK; g.font = `700 26px ${FONTS.title}`; g.textAlign = 'center'; spaced(g, 'SITUACIÓ DELS TALLS', (MAP.x0 + MAP.x1) / 2, MAP.y0 + 32, 6, 'center');
    g.font = `italic 17px ${FONTS.serif}`; g.fillText('mapa de la vall, amb la línia de cada tall', (MAP.x0 + MAP.x1) / 2, MAP.y0 + 56);
    g.strokeStyle = INK; g.lineWidth = 1.6; g.strokeRect(MAP.x0 + 10, MAP.y0 + 66, MAP.x1 - MAP.x0 - 20, MAP.y1 - MAP.y0 - 76);
    // outline halo
    outlinePath(g); g.strokeStyle = 'rgba(160,52,40,0.22)'; g.lineWidth = 14; g.lineJoin = 'round'; g.stroke();
    outlinePath(g); g.fillStyle = '#e8dfba'; g.fill();
    g.save(); outlinePath(g); g.clip();
    g.imageSmoothingQuality = 'high';
    g.drawImage(relief, ox, oy, (bbox.x1 - bbox.x0) * sc, (bbox.y1 - bbox.y0) * sc);
    // rivers
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const rv of data.rivers) {
      const big = rv[rv.length - 1][2]; if (big < 1500) continue;
      g.beginPath(); rv.forEach(([gx, gy], i) => { const [x, y] = M(gx, gy); i ? g.lineTo(x, y) : g.moveTo(x, y); });
      g.strokeStyle = '#3f7fae'; g.lineWidth = 0.7 + 2.4 * Math.sqrt(big / 300000); g.stroke();
    }
    g.restore();
    // municipal borders (faint) & outline
    g.strokeStyle = 'rgba(90,70,60,0.25)'; g.lineWidth = 0.6; outlinePath(g); g.stroke();
    // sections
    data.sections.forEach((S, k) => {
      const pts = S.linePx.map(([gx, gy]) => M(gx, gy)); const cur = k === si;
      g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.setLineDash(cur ? [] : [8, 6]); g.strokeStyle = cur ? '#b0281c' : 'rgba(120,40,30,0.55)'; g.lineWidth = cur ? 4 : 2; g.stroke(); g.setLineDash([]);
      const [ax, ay] = pts[0], [bx, by] = pts[pts.length - 1];
      for (const [x, y, t] of [[ax, ay, 'A'], [bx, by, 'B']]) {
        g.beginPath(); g.arc(x, y, cur ? 9 : 6, 0, 6.283); g.fillStyle = cur ? '#b0281c' : '#f4ead0'; g.fill(); g.strokeStyle = '#b0281c'; g.lineWidth = 1.2; g.stroke();
        if (cur) { g.fillStyle = '#fff'; g.font = `700 11px ${FONTS.sans}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y + 0.5); g.textBaseline = 'alphabetic'; }
      }
      const mid = pts[Math.floor(pts.length / 2)];
      g.font = `${cur ? 700 : 600} ${cur ? 15 : 12}px ${FONTS.sans}`; g.fillStyle = cur ? '#b0281c' : 'rgba(120,40,30,0.7)'; g.textAlign = 'left';
    });
    // peaks
    for (const pk of data.peaks) {
      if (!pk.alt) continue; const [x, y] = M(...pk.px);
      g.beginPath(); g.moveTo(x, y - 7); g.lineTo(x - 6, y + 4); g.lineTo(x + 6, y + 4); g.closePath(); g.fillStyle = '#5a4a40'; g.fill();
      g.font = `italic 13px ${FONTS.serif}`; g.fillStyle = INK; g.textAlign = 'center'; g.fillText(pk.name, x, y + 18);
    }
    // villages (labels placed greedily)
    for (const pl of places.placed) {
      g.beginPath(); g.arc(pl.x, pl.y, pl.prio >= 3 ? 4.6 : 3, 0, 6.283); g.fillStyle = '#b0281c'; g.fill(); g.strokeStyle = '#fbf3dc'; g.lineWidth = 1; g.stroke();
      if (!pl.lab) continue;
      g.font = `${pl.prio >= 3 ? '700 ' : ''}${pl.prio >= 4 ? 17 : pl.prio >= 3 ? 14 : 11.5}px ${FONTS.sans}`; g.textAlign = pl.lab.align; g.lineJoin = 'round';
      g.strokeStyle = 'rgba(248,240,214,0.9)'; g.lineWidth = 3; g.strokeText(pl.name, pl.lab.x, pl.lab.y); g.fillStyle = INK; g.fillText(pl.name, pl.lab.x, pl.lab.y);
    }
    // north arrow & scale
    const nx = MAP.x1 - 60, ny = MAP.y0 + 120;
    g.beginPath(); g.moveTo(nx, ny - 26); g.lineTo(nx + 9, ny + 10); g.lineTo(nx, ny + 4); g.closePath(); g.fillStyle = INK; g.fill();
    g.beginPath(); g.moveTo(nx, ny - 26); g.lineTo(nx - 9, ny + 10); g.lineTo(nx, ny + 4); g.closePath(); g.strokeStyle = INK; g.lineWidth = 1; g.stroke();
    g.font = `700 16px ${FONTS.sans}`; g.textAlign = 'center'; g.fillStyle = INK; g.fillText('N', nx, ny + 28);
    const kmPx = (1000 / 56.4) * sc; const sx = MAP.x0 + 40, sy = MAP.y1 - 30;
    for (let k = 0; k < 5; k++) { g.fillStyle = k % 2 ? '#f6efd8' : INK; g.fillRect(sx + k * kmPx, sy - 5, kmPx, 5); }
    g.strokeStyle = INK; g.strokeRect(sx, sy - 5, kmPx * 5, 5);
    g.font = `13px ${FONTS.sans}`; g.textAlign = 'left'; g.fillText('5 km', sx + kmPx * 5 + 6, sy);
  });
  for (const pl of places.placed) hits.push({ kind: 'place', name: pl.name, x0: pl.x - 9, y0: pl.y - 9, x1: pl.x + 9, y1: pl.y + 9, cx: pl.x, cy: pl.y, map: true, lab: pl.lab });
  return { M };
}

// place map village labels (called once, needs a measuring context)
export function placeMapLabels(placesRaw, bbox, toGrid) {
  const pad = 40; const mw = MAP.x1 - MAP.x0 - pad * 2, mh = MAP.y1 - MAP.y0 - 110;
  const sc = Math.min(mw / (bbox.x1 - bbox.x0), mh / (bbox.y1 - bbox.y0));
  const ox = MAP.x0 + pad + (mw - (bbox.x1 - bbox.x0) * sc) / 2, oy = MAP.y0 + 74 + (mh - (bbox.y1 - bbox.y0) * sc) / 2;
  const mc = document.createElement('canvas').getContext('2d');
  const list = placesRaw.filter((p) => p.priority >= 2).sort((a, b) => b.priority - a.priority).map((p) => {
    const [gx, gy] = toGrid(p.lng, p.lat); return { name: p.name, prio: p.priority, x: ox + (gx - bbox.x0) * sc, y: oy + (gy - bbox.y0) * sc };
  });
  const boxes = list.map((p) => ({ x0: p.x - 4, x1: p.x + 4, y0: p.y - 4, y1: p.y + 4 }));
  for (const p of list) {
    const fs = p.prio >= 4 ? 17 : p.prio >= 3 ? 14 : 11.5;
    mc.font = `${p.prio >= 3 ? '700 ' : ''}${fs}px ${FONTS.sans}`; const w = mc.measureText(p.name).width;
    const cands = [[7, 4, 'left'], [-7, 4, 'right'], [0, -8, 'center'], [0, fs + 5, 'center'], [6, -6, 'left'], [-6, -6, 'right'], [6, fs + 2, 'left'], [-6, fs + 2, 'right']];
    for (const [dx, dy, al] of cands) {
      const x = p.x + dx, y = p.y + dy; const x0 = al === 'left' ? x : al === 'right' ? x - w : x - w / 2;
      const b = { x0: x0 - 1, x1: x0 + w + 1, y0: y - fs * 0.8, y1: y + fs * 0.2 };
      if (!boxes.some((o) => !(b.x1 < o.x0 || b.x0 > o.x1 || b.y1 < o.y0 || b.y0 > o.y1))) { boxes.push(b); p.lab = { x, y, align: al, box: b }; break; }
    }
  }
  return list;
}

// ---------------- reading notes ----------------
function buildNotes(add) {
  const paras = [
    ['Muntanya amunt, l’aire es refreda uns 0,6 °C cada 100 metres. Per això les plantes i els animals s’ordenen en franges, com els pisos d’una casa: són els ', 'estatges de vegetació', '.'],
    ['Al fons de la vall, el Segre i els seus afluents travessen una plana de conreus de blat i prats de dall. Als vessants hi ha rouredes i boscos de pi roig: és l’', 'estatge montà', '.'],
    ['Més amunt, fins a uns 2.300 m, creixen els boscos foscos de pi negre i d’avet, amb sotabosc de neret i nabius: l’', 'estatge subalpí', '. Hi viu el gall fer.'],
    ['Per sobre del bosc hi ha prats d’herba curta, flors de muntanya i roca: l’', 'estatge alpí', '. A l’estiu hi pugen els ramats; hi viuen la marmota i l’isard.'],
    ['El tall de la làmina és real: s’ha dibuixat amb les altituds del terreny mesurades, i les altures s’han exagerat tres vegades perquè es vegin millor.', '', ''],
  ];
  add(TXT.x0, TXT.y0, TXT.x1, TXT.y1, (g) => {
    g.fillStyle = INK; g.font = `700 26px ${FONTS.title}`; g.textAlign = 'center';
    spaced(g, 'COM LLEGIR LA LÀMINA', (TXT.x0 + TXT.x1) / 2, TXT.y0 + 32, 6, 'center');
    g.strokeStyle = INK; g.lineWidth = 1.6; g.strokeRect(TXT.x0 + 10, TXT.y0 + 66, TXT.x1 - TXT.x0 - 20, TXT.y1 - TXT.y0 - 76);
    let y = TXT.y0 + 112; const x = TXT.x0 + 44, w = TXT.x1 - TXT.x0 - 88; const lh = 29;
    g.textAlign = 'left';
    paras.forEach(([a, b, c], i) => {
      // runs: plain + bold-italic term + plain, word-wrapped
      const runs = [];
      for (const [txt, st] of [[a, 0], [b, 1], [c, 0]]) for (const wd of txt.split(/(\s+)/)) if (wd) runs.push([wd, st]);
      let cx = x;
      if (i === 0) { g.font = `700 62px ${FONTS.serif}`; g.fillStyle = '#8c2e22'; g.fillText('M', x, y + 30); cx = x + 58; }
      let lineStart = cx; let lines = 0;
      for (const [wd, st] of runs) {
        g.font = st ? `italic 700 21px ${FONTS.serif}` : `21px ${FONTS.serif}`;
        const ww = g.measureText(wd).width;
        if (/^\s+$/.test(wd)) { cx += ww; continue; }
        if (cx + ww > x + w) { y += lh; lines++; cx = i === 0 && lines < 2 ? x + 58 : x; lineStart = cx; }
        g.fillStyle = st ? '#8c2e22' : INK; g.fillText(i === 0 && lines === 0 && cx === lineStart && wd.startsWith('Mu') ? wd.slice(1) : wd, cx, y);
        cx += g.measureText(i === 0 && lines === 0 && cx === lineStart && wd.startsWith('Mu') ? wd.slice(1) : wd).width;
      }
      y += lh + 14;
    });
  });
}
