// «Tauler» — the box of pieces. Every tile, tree, house and cloud is drawn here as plain SVG markup,
// once, inside <defs>; the board then places them with <use>.
// Light comes from the upper left; shadows are blue-violet; outlines are thick, dark tones of the fill.

export const K = 1;               // vertical squash of the hexes: 1 = regular tiles, seen from straight above;
                                  // the pieces themselves stand up, so the board still reads as seen from the south
export const HW = 8.66;           // half width of a hex (centre → flat side)
export const COLW = 2 * HW;       // column step
export const ROWH = 15 * K;       // row step
export const DZ = 4.6;            // how much a height level lifts a piece
export const BASE = 3;            // thickness of the wooden base under the board

export const HEX = [[0, -10 * K], [HW, -5 * K], [HW, 5 * K], [0, 10 * K], [-HW, 5 * K], [-HW, -5 * K]];
// edge midpoints, in the board's neighbour order: E, SE, SW, W, NW, NE
export const EDGE = [[HW, 0], [HW / 2, 7.5 * K], [-HW / 2, 7.5 * K], [-HW, 0], [-HW / 2, -7.5 * K], [HW / 2, -7.5 * K]];

const n = (v) => Math.round(v * 100) / 100;
const pts = (a) => a.map(([x, y]) => `${n(x)},${n(y)}`).join(' ');
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ------------------------------------------------------------------ palette
export const C = {
  ink: '#1d4a3a', inkWarm: '#6b3a26', inkRock: '#5d5890', shade: '#3b3f8f',
  cream: '#fff3c4', roof: ['#cf5a3c', '#c24e36', '#d96a45'],
};
// per tile type: face, face outline, lighter dab, darker dab, wall (lit facet), wall outline
export const TYPES = [
  { name: 'Prat', face: '#aad464', line: '#6f9f3f', hi: '#c3e07a', lo: '#93c658', wall: '#7fae4a', wline: '#4f7d33' },
  { name: 'Prat florit', face: '#bcdb6f', line: '#7aa844', hi: '#d2e886', lo: '#a5d062', wall: '#86b44e', wline: '#527f35' },
  { name: 'Camp de blat', face: '#efd57c', line: '#b8963f', hi: '#f8e59c', lo: '#e2c266', wall: '#cfa94f', wline: '#8f6f2c' },
  { name: 'Conreu', face: '#9fd162', line: '#679f42', hi: '#b9de78', lo: '#84c257', wall: '#74a84a', wline: '#4a7a33' },
  { name: 'Camp llaurat', face: '#d3ad76', line: '#9a7446', hi: '#e2c391', lo: '#bf9762', wall: '#b08752', wline: '#7a5a33' },
  { name: 'Bosc d’avets', face: '#3f8358', line: '#22553f', hi: '#4f9764', lo: '#33744f', wall: '#2a6249', wline: '#173f33' },
  { name: 'Bosc', face: '#63a857', line: '#3a7a40', hi: '#7dbb62', lo: '#529a50', wall: '#45864a', wline: '#2a5f36' },
  { name: 'Turó', face: '#9eca60', line: '#679a40', hi: '#b6da74', lo: '#88bb55', wall: '#76a64a', wline: '#4a7a33' },
  { name: 'Pastura alta', face: '#80bf62', line: '#4c8f48', hi: '#9bd173', lo: '#6cb05a', wall: '#5c9c50', wline: '#356f3c' },
  { name: 'Roca', face: '#bdb8d3', line: '#7c77a8', hi: '#d3cfe4', lo: '#a9a4c6', wall: '#9590bb', wline: '#5d5890' },
  { name: 'Cim nevat', face: '#e8edfa', line: '#9a9cc8', hi: '#ffffff', lo: '#d3dbf4', wall: '#a39fc6', wline: '#5d5890' },
  { name: 'Estany', face: '#93cb62', line: '#5f9a42', hi: '#b0da76', lo: '#7fbc58', wall: '#6fa64a', wline: '#467a33' },
  { name: 'Poble', face: '#b4d86a', line: '#74a441', hi: '#cbe482', lo: '#9fcb5e', wall: '#82b04c', wline: '#4f7d33' },  { name: 'Prat alpí', face: '#a8cf7c', line: '#6c9c56', hi: '#c2df92', lo: '#93bf70', wall: '#8a9fa0', wline: '#56708a' },
];

// ------------------------------------------------------------------ small geometry helpers
// keep the part of a convex polygon where nx·x + ny·y ≤ c
export function clipPoly(poly, nx, ny, c) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const da = nx * a[0] + ny * a[1] - c, db = nx * b[0] + ny * b[1] - c;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) { const t = da / (da - db); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); }
  }
  return out;
}
// parallel rows inside a convex polygon → one path
function rows(poly, angle, gap, inset = 0.9) {
  const dx = Math.cos(angle), dy = Math.sin(angle), nx = -dy, ny = dx; let d = '';
  for (let o = -14; o <= 14; o += gap) {
    let t0 = -1e9, t1 = 1e9, ok = true;
    for (let i = 0; i < poly.length && ok; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const ex = b[0] - a[0], ey = b[1] - a[1], inx = -ey, iny = ex;                 // inward normal for clockwise polygons (y down)
      const px = nx * o, py = ny * o;
      const num = inx * (a[0] - px) + iny * (a[1] - py), den = inx * dx + iny * dy;
      if (Math.abs(den) < 1e-9) { if (num > 0) ok = false; continue; }
      const t = num / den; if (den > 0) t0 = Math.max(t0, t); else t1 = Math.min(t1, t);
    }
    if (!ok || t1 - t0 < 2 * inset + 0.8) continue;
    t0 += inset; t1 -= inset;
    d += `M${n(nx * o + dx * t0)},${n(ny * o + dy * t0)}L${n(nx * o + dx * t1)},${n(ny * o + dy * t1)}`;
  }
  return d;
}
const ell = (x, y, rx, ry, rot = 0) => {                                             // ellipse as a path piece
  const c = Math.cos(rot) * rx, s = Math.sin(rot) * rx, deg = n((rot * 180) / Math.PI);
  return `M${n(x - c)},${n(y - s)}A${n(rx)},${n(ry)} ${deg} 1 0 ${n(x + c)},${n(y + s)}A${n(rx)},${n(ry)} ${deg} 1 0 ${n(x - c)},${n(y - s)}`;
};
const dot = (x, y, r) => `M${n(x - r)},${n(y)}a${r},${r} 0 1 0 ${2 * r},0a${r},${r} 0 1 0 ${-2 * r},0`;
const SH = `fill="${C.shade}" opacity=".26"`;
// class "d" marks fine detail: the page hides it while a piece is only a few pixels wide
const SHD = `class="d" ${SH}`;

// ------------------------------------------------------------------ the little drawn things
function face(t, r) {
  const T = TYPES[t];
  let s = `<polygon points="${pts(HEX)}" fill="${T.face}" stroke="${T.line}" stroke-width=".5" stroke-linejoin="round"/>`;
  if (r) {                                                                           // gouache dabs: a lighter and a darker stroke of the brush
    let hi = '', lo = '';
    for (let i = 0; i < 2; i++) hi += ell(-3.5 + r() * 5, -3.6 + r() * 4.5, 2 + r() * 1.8, 0.7 + r() * 0.5, -0.5 + r() * 0.6);
    for (let i = 0; i < 2; i++) lo += ell(-1 + r() * 5.5, 0.5 + r() * 4, 2 + r() * 1.6, 0.7 + r() * 0.5, -0.4 + r() * 0.6);
    s += `<path class="d" d="${hi}" fill="${T.hi}" opacity=".75"/><path class="d" d="${lo}" fill="${T.lo}" opacity=".8"/>`;
  }
  return s;
}
const firShape = (x, y, s) => ({
  sh: ell(x + 1.5 * s, y + 0.1 * s, 2.7 * s, 0.9 * s),
  trunk: `M${n(x - 0.4 * s)},${n(y - 1.1 * s)}h${n(0.8 * s)}v${n(1.2 * s)}h${n(-0.8 * s)}z`,
  body: `<path d="M${n(x)},${n(y - 7.6 * s)}L${n(x + 2.3 * s)},${n(y - 3.7 * s)}L${n(x + 1.2 * s)},${n(y - 3.7 * s)}L${n(x + 3.1 * s)},${n(y - 0.8 * s)}L${n(x - 3.1 * s)},${n(y - 0.8 * s)}L${n(x - 1.2 * s)},${n(y - 3.7 * s)}L${n(x - 2.3 * s)},${n(y - 3.7 * s)}Z" fill="#2b684d" stroke="#143a30" stroke-width=".42" stroke-linejoin="round"/>`
    + `<path d="M${n(x - 0.1 * s)},${n(y - 6.6 * s)}L${n(x - 1.9 * s)},${n(y - 4.1 * s)}L${n(x - 0.7 * s)},${n(y - 4 * s)}L${n(x - 2.4 * s)},${n(y - 1.3 * s)}L${n(x - 0.8 * s)},${n(y - 1.3 * s)}L${n(x - 0.2 * s)},${n(y - 3.8 * s)}Z" class="d" fill="#4f9a63"/>`,
});
const treeShape = (x, y, s, tone = 0) => ({
  sh: ell(x + 1.4 * s, y + 0.1 * s, 2.6 * s, 0.9 * s),
  trunk: `M${n(x - 0.4 * s)},${n(y - 2 * s)}h${n(0.8 * s)}v${n(2.1 * s)}h${n(-0.8 * s)}z`,
  body: `<path d="M${n(x - 2.3 * s)},${n(y - 2.2 * s)}a${n(1.9 * s)},${n(1.9 * s)} 0 0 1 ${n(0.7 * s)},${n(-2.9 * s)}a${n(2.2 * s)},${n(2.2 * s)} 0 0 1 ${n(3.6 * s)},${n(0.3 * s)}a${n(1.9 * s)},${n(1.9 * s)} 0 0 1 ${n(0.1 * s)},${n(3.2 * s)}a${n(2.4 * s)},${n(1.6 * s)} 0 0 1 ${n(-4.4 * s)},${n(-0.6 * s)}z" fill="${tone ? '#5aa650' : '#4b9a4f'}" stroke="#215c36" stroke-width=".42" stroke-linejoin="round"/>`
    + `<path class="d" d="${ell(x - 0.7 * s, y - 4.3 * s, 1.25 * s, 0.9 * s, -0.5)}" fill="${tone ? '#9ad264' : '#86c65c'}"/>`,
});
const tuft = (x, y, s = 1) => `M${n(x - 0.9 * s)},${n(y)}l${n(0.35 * s)},${n(-1.3 * s)}M${n(x)},${n(y)}l0,${n(-1.8 * s)}M${n(x + 0.9 * s)},${n(y)}l${n(-0.35 * s)},${n(-1.3 * s)}`;
const rockShape = (x, y, s) => `<path d="${ell(x + 1.1 * s, y, 1.9 * s, 0.6 * s)}" ${SHD}/><path d="M${n(x - 1.6 * s)},${n(y)}L${n(x - 1.1 * s)},${n(y - 1.6 * s)}L${n(x + 0.3 * s)},${n(y - 2.1 * s)}L${n(x + 1.6 * s)},${n(y - 1 * s)}L${n(x + 1.7 * s)},${n(y)}Z" fill="#a9a4c6" stroke="${C.inkRock}" stroke-width=".38" stroke-linejoin="round"/><path d="M${n(x - 1.2 * s)},${n(y - 0.3 * s)}L${n(x - 0.9 * s)},${n(y - 1.4 * s)}L${n(x + 0.2 * s)},${n(y - 1.8 * s)}L${n(x + 0.1 * s)},${n(y - 0.4 * s)}Z" fill="#d6d2e6"/>`;
const haystack = (x, y, s) => `<path d="${ell(x + 1.2 * s, y, 2 * s, 0.65 * s)}" ${SHD}/><path d="M${n(x - 1.7 * s)},${n(y)}Q${n(x - 1.8 * s)},${n(y - 2.6 * s)} ${n(x)},${n(y - 3 * s)}Q${n(x + 1.8 * s)},${n(y - 2.6 * s)} ${n(x + 1.7 * s)},${n(y)}Z" fill="#edc95c" stroke="#9a7228" stroke-width=".38" stroke-linejoin="round"/><path d="M${n(x - 0.9 * s)},${n(y - 0.4 * s)}q${n(0.1 * s)},${n(-1.4 * s)} ${n(0.7 * s)},${n(-2 * s)}" fill="none" stroke="#fbe58e" stroke-width=".5" stroke-linecap="round"/>`;

// trees given as [kind, x, y, scale] are painted back to front, shadows and trunks first
function wood(list) {
  list.sort((a, b) => a[2] - b[2]);
  let sh = '', tr = '', body = '';
  for (const [kind, x, y, s, tone] of list) { const o = kind === 'fir' ? firShape(x, y, s) : treeShape(x, y, s, tone); sh += o.sh; tr += o.trunk; body += o.body; }
  return `<path d="${sh}" ${SHD}/><path class="d" d="${tr}" fill="#7a5233"/>${body}`;
}
export const loneTree = (kind, x, y, s, tone) => wood([[kind, x, y, s, tone]]);
export const loneRock = rockShape;

function flowers(r, count) {
  const cols = ['#ffffff', '#ffe46b', '#f59ab5', '#ef6a4c', '#b79be8'], d = cols.map(() => '');
  for (let i = 0; i < count; i++) {
    const a = r() * 6.283, q = Math.sqrt(r()) * 6.6, x = Math.cos(a) * q, y = Math.sin(a) * q * K;
    d[(r() * cols.length) | 0] += dot(x, y, 0.5);
  }
  return d.map((p, i) => (p ? `<path class="d" d="${p}" fill="${cols[i]}" stroke="#5c7f33" stroke-width=".12"/>` : '')).join('');
}
function tufts(r, count, col = '#5e9f45', spread = 6.4) {
  let d = '';
  for (let i = 0; i < count; i++) { const a = r() * 6.283, q = Math.sqrt(r()) * spread; d += tuft(Math.cos(a) * q, Math.sin(a) * q * K + 0.6, 0.8 + r() * 0.4); }
  return `<path class="d" d="${d}" fill="none" stroke="${col}" stroke-width=".4" stroke-linecap="round"/>`;
}

// ------------------------------------------------------------------ tiles
function meadow(r, v) {
  let s = face(0, r) + tufts(r, 5 + ((r() * 3) | 0));
  if (v === 1) s += wood([['tree', -2.5 + r() * 5, 1 + r() * 2, 0.95]]);
  if (v === 2) s += haystack(-2.5 + r() * 4, 1.5 + r() * 2, 0.9) + haystack(2 + r() * 2, -1 + r() * 2, 0.75);
  if (v === 3) s += flowers(r, 5);
  return s;
}
const flowerMeadow = (r) => face(1, r) + tufts(r, 4, '#6aa84a') + flowers(r, 15 + ((r() * 5) | 0));
function field(t, r, v) {
  const T = TYPES[t], rowCol = t === 2 ? '#d2a945' : t === 3 ? '#6bb04c' : '#a47c4b';
  const ang = [0.35, -0.6, 1.3, -1.15][v % 4] + (r() - 0.5) * 0.2;
  let s = `<polygon points="${pts(HEX)}" fill="${T.face}" stroke="${T.line}" stroke-width=".5" stroke-linejoin="round"/>`;
  if (v >= 2) {
    // two parcels: the patchwork of the plain
    const a2 = ang + 1.2, nx = Math.cos(a2), ny = Math.sin(a2), half = clipPoly(HEX, nx, ny, 0.4), other = clipPoly(HEX, -nx, -ny, -0.4);
    const o = t === 2 ? TYPES[3] : t === 3 ? TYPES[2] : TYPES[0], oc = t === 2 ? '#6bb04c' : t === 3 ? '#d2a945' : '#7fb650';
    s += `<polygon points="${pts(other)}" fill="${o.face}" stroke="${T.line}" stroke-width=".4" stroke-linejoin="round"/>`;
    s += `<path d="${rows(half, ang, 1.7)}" fill="none" stroke="${rowCol}" stroke-width=".55" stroke-linecap="round"/>`;
    s += `<path d="${rows(other, ang + 1.45, 1.7)}" fill="none" stroke="${oc}" stroke-width=".5" stroke-linecap="round" opacity="${t === 4 ? 0.5 : 1}"/>`;
  } else s += `<path d="${rows(HEX, ang, 1.7)}" fill="none" stroke="${rowCol}" stroke-width=".55" stroke-linecap="round"/>`;
  if (t === 2 && v === 1) s += haystack(-2, 2, 0.85) + haystack(2.6, -0.6, 0.8);
  return s;
}
function firForest(r) {
  const list = [], spots = [[-4.6, -1.6], [0, -3.6], [4.5, -1.4], [-2.4, 1.5], [2.5, 1.9], [-5.2, 2.6], [0.2, 5.2], [5.3, 3]];
  for (const [x, y] of spots) if (r() > 0.14) list.push(['fir', x + (r() - 0.5) * 1.8, y * K + 1.3 + (r() - 0.5) * 1.2, 0.8 + r() * 0.3]);
  return face(5, r) + wood(list);
}
function mixedWood(r) {
  const list = [], spots = [[-4.4, -1.8], [0.4, -3.2], [4.6, -1], [-2, 2], [3, 2.8], [-5, 3.2], [0.4, 5.4]];
  for (const [x, y] of spots) if (r() > 0.2) list.push([r() > 0.4 ? 'tree' : 'fir', x + (r() - 0.5) * 1.6, y * K + 1.2 + (r() - 0.5), 0.82 + r() * 0.3, r() > 0.5 ? 1 : 0]);
  return face(6, r) + tufts(r, 2, '#3f8a45') + wood(list);
}
function foothill(r) {
  const T = TYPES[7], px = -1 + r() * 2;
  let s = face(7, r);
  s += `<path d="${ell(1.6, 3.2, 6.2, 1.6)}" ${SH}/>`;
  s += `<path d="M-6.6,2.8Q-5.4,-4.2 ${n(px)},-5Q5.6,-4.6 6.8,2.9Q0,6.4 -6.6,2.8Z" fill="#8cbd58" stroke="${T.line}" stroke-width=".45" stroke-linejoin="round"/>`;
  s += `<path d="M-5.6,1.6Q-4.6,-3.2 ${n(px - 0.4)},-4.1Q-2.6,-1.6 -3,2.6Z" fill="#b3d970"/><path d="M6.2,2.6Q5.4,-2.8 2.6,-4Q4,-0.6 2.4,4.2Z" fill="#6fa550" opacity=".75"/>`;
  const list = [[r() > 0.5 ? 'fir' : 'tree', 2.6 + r() * 1.5, 1.4 + r() * 2, 0.7 + r() * 0.2, 1]];
  if (r() > 0.4) list.push(['fir', -3.6 + r() * 2, 2.8 + r(), 0.62]);
  s += wood(list) + tufts(r, 3, '#5e9f45', 4);
  if (r() > 0.5) s += rockShape(-1 + r() * 2, 5 + r() * 0.8, 0.7);
  return s;
}
const sheep = (x, y, flip) => `<g transform="translate(${n(x)} ${n(y)})${flip ? ' scale(-1 1)' : ''}"><path d="${ell(0.6, 0, 1.9, 0.55)}" ${SHD}/><path d="M-0.9,0v-1M0.8,0v-1" stroke="#4a3b33" stroke-width=".42" stroke-linecap="round"/><path d="${ell(0, -1.55, 1.65, 1.1)}" fill="#fffaf0" stroke="#6b5a4a" stroke-width=".34"/><path d="${ell(-1.65, -1.95, 0.62, 0.55)}" fill="#4a3b33"/></g>`;
const cow = (x, y, flip) => `<g transform="translate(${n(x)} ${n(y)})${flip ? ' scale(-1 1)' : ''}"><path d="${ell(0.8, 0, 2.6, 0.65)}" ${SHD}/><path d="M-1.4,0v-1.1M1.4,0v-1.1M-0.6,0v-1M0.7,0v-1" stroke="#5a3420" stroke-width=".45" stroke-linecap="round"/><rect x="-2" y="-2.9" width="4.1" height="2" rx=".8" fill="#b8683c" stroke="#5a3420" stroke-width=".36"/><path d="${ell(0.5, -2.1, 0.9, 0.6, 0.3)}" fill="#fff3d8"/><rect x="-3.1" y="-3.3" width="1.4" height="1.25" rx=".45" fill="#b8683c" stroke="#5a3420" stroke-width=".34"/><path d="M-3,-3.3l-.3,-.5M-1.9,-3.3l.3,-.5" stroke="#fff3d8" stroke-width=".3" stroke-linecap="round"/></g>`;
function pasture(r, v, t = 8) {
  let s = face(t, r) + tufts(r, t === 13 ? 4 : 5, t === 13 ? '#5f9450' : '#3f8748');
  if (v === 1 || v === 5 || (t === 13 && v === 6)) s += flowers(r, 6);
  if (r() > (t === 13 ? 0.15 : 0.45)) s += rockShape(-4 + r() * 8, -2 + r() * 5, 0.6 + r() * 0.4);
  if (t === 13 && r() > 0.4) s += rockShape(-4 + r() * 8, -3 + r() * 6, 0.5 + r() * 0.3);
  if (t === 13 && v === 7) s += `<path d="M-4.4,1.2q1.6,-2 3.6,-1.2t3.4,-.6q1,1.6 -.8,2.4t-3.2,.4t-3,-1z" fill="#ffffff" stroke="#b9c3ea" stroke-width=".3"/>`;
  if (v === 2) s += sheep(-2.6, 0.2, false) + sheep(2.2, 2.6, true) + (r() > 0.4 ? sheep(1.4, -2, false) : '');
  if (v === 3) s += cow(-1.5, 1.6, false) + (r() > 0.5 ? cow(2.6, -1.4, true) : '');
  if (v === 4 && t === 8) s += wood([['fir', -3 + r() * 6, 1 + r() * 2, 0.75]]);
  return s;
}
function crag(r, snowy) {
  const T = TYPES[snowy ? 10 : 9];
  const px = -1.6 + r() * 3.2, py = snowy ? -11 - r() * 2.6 : -7.4 - r() * 2.6, fx = (r() - 0.5) * 1.5;
  const L = [-6.8, 2.6], F = [fx, 6.5], Rt = [6.8, 2.6];
  const lsh = [-4.4 - r(), -1.6 - r() * 1.6], lno = [-3 - r() * 0.6, -0.6 - r()], rno = [px + 2.2 + r() * 0.6, py + 4 + r()], rsh = [px + 3.6 + r() * 0.5, py + 3 + r() * 0.8];
  const ridge = [px + 0.5 + r() * 0.6, py + 5.5];
  const left = [L, lsh, lno, [px, py], ridge, F], right = [[px, py], rno, rsh, Rt, F, ridge];
  let s = face(snowy ? 10 : 9, r);
  s += `<path d="${ell(2.6, 4.2, 6.4, 1.8)}" ${SH}/>`;
  s += `<polygon points="${pts(left)}" fill="${snowy ? '#dedbec' : '#d9d5e8'}"/><polygon points="${pts(right)}" fill="${snowy ? '#aaa6cc' : '#a09bc4'}"/>`;
  // creases in the rock
  s += `<path d="M${n(lsh[0] + 1.1)},${n(lsh[1] + 2.4)}l1.1,2.2M${n(px - 1.2)},${n(py + 4.2)}l-.5,2.6M${n(rsh[0] - 0.3)},${n(rsh[1] + 2.2)}l.8,2" class="d" fill="none" stroke="#8a85b3" stroke-width=".4" stroke-linecap="round"/>`;
  const snowLine = py + (snowy ? 9.5 + r() * 2 : 2.6);
  if (snowy || r() > 0.55) {
    const cl = clipPoly(left, 0, 1, snowLine), cr = clipPoly(right, 0, 1, snowLine);
    if (cl.length > 2) s += `<polygon points="${pts(cl)}" fill="#ffffff"/>`;
    if (cr.length > 2) s += `<polygon points="${pts(cr)}" fill="#d3dcf6"/>`;
    // snow tongues running down the gullies
    s += `<path d="M${n(px - 1.7)},${n(snowLine - 0.1)}l.7,1.7l.7,-1.7zM${n(px - 0.2)},${n(snowLine - 0.1)}l.5,1.2l.5,-1.2z" fill="#ffffff"/><path d="M${n(px + 1.5)},${n(snowLine - 0.1)}l.6,1.4l.6,-1.4z" fill="#d3dcf6"/>`;
  }
  s += `<polygon points="${pts([L, lsh, lno, [px, py], rno, rsh, Rt, F])}" fill="none" stroke="${C.inkRock}" stroke-width=".5" stroke-linejoin="round"/>`;
  s += `<path d="M${n(px)},${n(py)}L${n(ridge[0])},${n(ridge[1])}L${n(F[0])},${n(F[1])}" class="d" fill="none" stroke="${C.inkRock}" stroke-width=".3" opacity=".6"/>`;
  return s;
}
// a boulder field: rock without a summit, so the high ground is not a comb of identical peaks
function scree(r) {
  let s = face(9, r), list = [];
  for (const [x, y] of [[-3.6, -2.4], [2.8, -3], [-0.6, 0.4], [4.2, 1.6], [-4, 3], [0.8, 4.6]]) if (r() > 0.25) list.push([x + (r() - 0.5) * 1.6, y * K + (r() - 0.5), 0.9 + r() * 0.9]);
  list.sort((a, b) => a[1] - b[1]);
  for (const [x, y, q] of list) s += rockShape(x, y, q);
  return s + tufts(r, 2, '#7f9a6a', 6);
}
function lakeTile(r) {
  let d = '';
  const m = 9; const P = [];
  for (let i = 0; i < m; i++) { const a = (i / m) * 6.283, q = 5.6 + r() * 1.3; P.push([Math.cos(a) * q, Math.sin(a) * q * K]); }
  for (let i = 0; i < m; i++) { const a = P[i], b = P[(i + 1) % m], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; d += i ? `Q${n(a[0])},${n(a[1])} ${n(mx)},${n(my)}` : `M${n(mx)},${n(my)}`; }
  const a0 = P[0], b0 = P[1]; d += `Q${n(a0[0])},${n(a0[1])} ${n((a0[0] + b0[0]) / 2)},${n((a0[1] + b0[1]) / 2)}Z`;
  return face(11, r) + `<path d="${d}" fill="#5fb3ec" stroke="#2f78b8" stroke-width=".5" stroke-linejoin="round"/><path d="M-3.4,-1.4q1,-.6 2,0t2,0M0.4,1.4q1,-.6 2,0t2,0M-2.6,2.8q.8,-.5 1.6,0" fill="none" stroke="#d6efff" stroke-width=".45" stroke-linecap="round"/>` + tufts(r, 3, '#4f8f45', 7.4);
}
function villageFace(r) {
  return face(12, r) + `<path d="${ell(0.3, 1.2, 5.6, 3.1)}" fill="#ecdc9c" opacity=".9"/>` + tufts(r, 3, '#5e9f45', 7);
}

// houses, at unit size with the door at (0,0)
const houseA = (roof) => `<path d="${ell(1.6, 0, 3, 0.8)}" ${SHD}/><rect x="-2" y="-2.4" width="4" height="2.4" fill="#fff1c9" stroke="${C.inkWarm}" stroke-width=".36" stroke-linejoin="round"/><rect x="0.7" y="-2.4" width="1.3" height="2.4" fill="#e9d09a" opacity=".8"/><rect x="0.9" y="-5.2" width=".7" height="1.3" fill="#f1dfae" stroke="${C.inkWarm}" stroke-width=".3"/><polygon points="-2.5,-2.3 2.5,-2.3 1.9,-4.4 -1.9,-4.4" fill="${roof}" stroke="${C.inkWarm}" stroke-width=".36" stroke-linejoin="round"/><g class="d"><path d="M-2.2,-3L2.2,-3" stroke="#8f3524" stroke-width=".25" opacity=".55"/><rect x="-.4" y="-1.35" width=".8" height="1.35" fill="#8a5a3a"/><path d="M-1.55,-1.75h.65v.65h-.65zM0.95,-1.75h.65v.65h-.65z" fill="#5b79a8"/></g>`;
const houseB = (roof) => `<path d="${ell(1.4, 0, 2.6, 0.75)}" ${SHD}/><polygon points="-1.6,0 1.6,0 1.6,-2.4 0,-4.2 -1.6,-2.4" fill="#fff1c9" stroke="${C.inkWarm}" stroke-width=".36" stroke-linejoin="round"/><polygon points="0.5,0 1.6,0 1.6,-2.4 0.5,-3.6" fill="#e9d09a" opacity=".8"/><polygon points="-2.3,-2 0,-4.9 2.3,-2 1.75,-1.55 0,-3.75 -1.75,-1.55" fill="${roof}" stroke="${C.inkWarm}" stroke-width=".34" stroke-linejoin="round"/><g class="d"><rect x="-.35" y="-1.2" width=".7" height="1.2" fill="#8a5a3a"/><rect x="-.35" y="-2.8" width=".7" height=".7" fill="#5b79a8"/></g>`;
const church = (big) => {
  const h = big ? 8.2 : 6.4;
  return `<path d="${ell(1.8, 0, 4.2, 1)}" ${SHD}/>` +
    `<rect x="-1" y="-2.8" width="4.6" height="2.8" fill="#fff1c9" stroke="${C.inkWarm}" stroke-width=".36" stroke-linejoin="round"/><rect x="2.3" y="-2.8" width="1.3" height="2.8" fill="#e9d09a" opacity=".8"/><polygon points="-1.4,-2.7 4.1,-2.7 3.4,-4.9 -0.8,-4.9" fill="${C.roof[1]}" stroke="${C.inkWarm}" stroke-width=".36" stroke-linejoin="round"/><path d="M0.9,-1.5a.55,.55 0 0 1 1.1,0v1.5h-1.1z" fill="#8a5a3a"/>` +
    `<rect x="-3.2" y="${-h}" width="2.3" height="${h}" fill="#f6e6b6" stroke="${C.inkWarm}" stroke-width=".36" stroke-linejoin="round"/><rect x="-1.7" y="${-h}" width=".8" height="${h}" fill="#dcc48e" opacity=".8"/><path d="M-2.45,${-h + 1.9}a.4,.4 0 0 1 .8,0v1h-.8z" fill="#5a4a6a"/><polygon points="-3.6,${-h + 0.1} -2.05,${-h - 2.9} -0.5,${-h + 0.1}" fill="#6f7fa8" stroke="#3f4a70" stroke-width=".36" stroke-linejoin="round"/><polygon points="-2.05,${-h - 2.9} -0.5,${-h + 0.1} -1.6,${-h + 0.1}" fill="#56658f" opacity=".8"/><path d="M-2.05,${-h - 2.9}v-1.3M-2.5,${-h - 3.7}h.9" stroke="${C.inkWarm}" stroke-width=".3" stroke-linecap="round"/>`;
};
const smoke = `<path class="d" d="${dot(0, -0.6, 0.45)}${dot(0.5, -1.7, 0.6)}${dot(1.3, -2.9, 0.75)}" fill="#ffffff" opacity=".9"/>`;

// walls: the darker lower edge that makes a piece stand up. Fill and outline come from the <use>.
function wall(h, levels = 1) {
  const y0 = 5 * K, y1 = 10 * K;
  let strata = '';
  for (let i = 1; i < levels; i++) { const d = (h * i) / levels; strata += `M${-HW},${n(y0 + d)}L0,${n(y1 + d)}L${HW},${n(y0 + d)}`; }
  return `<path d="M${-HW},${n(y0)}L0,${n(y1)}L${HW},${n(y0)}V${n(y0 + h)}L0,${n(y1 + h)}L${-HW},${n(y0 + h)}Z" stroke-width=".5" stroke-linejoin="round"/>` +
    `<path d="M0,${n(y1)}L${HW},${n(y0)}V${n(y0 + h)}L0,${n(y1 + h)}Z" fill="#2d2f86" opacity=".3" stroke="none"/><path class="d" d="M0,${n(y1)}v${n(h)}${strata}" fill="none" stroke-width=".3" opacity=".55"/>`;
}

// shadows a taller neighbour throws on a tile: along the W edge, along the NW edge
const castW = (d) => `<polygon points="${pts(clipPoly(HEX, 1, 0, -HW + d))}" ${SH}/>`;
const castNW = (d) => { const nx = 0.5, ny = 0.866 / K, l = Math.hypot(nx, ny); return `<polygon points="${pts(clipPoly(HEX, nx / l, ny / l, (nx * -HW + ny * -5 * K) / l + d))}" ${SH}/>`; };

// clouds: flat cumulus, brilliant white on top, blue-lilac underneath
function cloud(r, w, h) {
  let s = '';
  const count = 5 + ((r() * 2) | 0), tower = 0.3 + r() * 0.4;                         // where the cloud towers highest
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count, x = (t - 0.5) * w * 0.84, near = Math.max(0, 1 - Math.abs(t - tower) * 2.6);
    const rad = h * (0.2 + 0.1 * Math.sin(Math.PI * t) + 0.08 * r());
    s += `<circle cx="${n(x)}" cy="${n(-rad * 0.8 - h * 0.05)}" r="${n(rad)}"/>`;
    if (near > 0.2) { const r2 = h * (0.2 + 0.16 * near); s += `<circle cx="${n(x + (r() - 0.5) * w * 0.06)}" cy="${n(-h * 0.28 - near * h * 0.42)}" r="${n(r2)}"/>`; }
  }
  s += `<circle cx="${n((tower - 0.5) * w * 0.84)}" cy="${n(-h * 0.5)}" r="${n(h * 0.3)}"/>`;
  s += `<rect x="${n(-w / 2)}" y="${n(-h * 0.3)}" width="${n(w)}" height="${n(h * 0.3)}" rx="${n(h * 0.15)}"/>`;
  return s;
}

// ------------------------------------------------------------------ assemble <defs>
export const VARIANTS = {};       // type → number of variants;   FLAT[type] → variants with nothing standing on them
export const FLAT = {};
export function buildDefs() {
  const out = [];
  const add = (id, body) => out.push(`<g id="${id}">${body}</g>`);
  const make = (t, count, fn, flat = []) => { VARIANTS[t] = count; FLAT[t] = flat; for (let v = 0; v < count; v++) add(`t${t}_${v}`, fn(rng(1000 + t * 97 + v * 13), v)); };
  make(0, 6, (r, v) => meadow(r, v), [0, 3, 4, 5]);
  make(1, 4, (r) => flowerMeadow(r), [0, 1, 2, 3]);
  make(2, 5, (r, v) => field(2, r, v), [0, 2, 3, 4]);
  make(3, 4, (r, v) => field(3, r, v), [0, 1, 2, 3]);
  make(4, 4, (r, v) => field(4, r, v), [0, 1, 2, 3]);
  make(5, 7, (r) => firForest(r));
  make(6, 6, (r) => mixedWood(r));
  make(7, 5, (r) => foothill(r));
  make(8, 8, (r, v) => pasture(r, v), [0, 1, 5, 6, 7]);
  make(9, 7, (r, v) => (v >= 4 ? scree(r) : crag(r, false)));
  make(10, 5, (r) => crag(r, true));
  make(11, 3, (r) => lakeTile(r));
  make(12, 3, (r) => villageFace(r), [0, 1, 2]);
  make(13, 8, (r, v) => pasture(r, v, 13), [0, 1, 4, 5, 6, 7]);
  for (let t = 0; t < TYPES.length; t++) add(`f${t}`, face(t, rng(77 + t)));
  for (let k = 1; k <= 6; k++) add(`w${k}`, wall(k * DZ, k));
  add('wv', wall(DZ * 0.95));
  out.push(`<g id="bs" fill="#b9854f" stroke="#6b4425" transform="translate(0 0)">${wall(BASE)}</g>`);
  add('cw1', castW(2.4)); add('cw2', castW(3.8)); add('cn1', castNW(2.2)); add('cn2', castNW(3.6));
  C.roof.forEach((c, i) => { add(`hA${i}`, houseA(c)); add(`hB${i}`, houseB(c)); });
  add('ch', church(false)); add('chT', church(true)); add('smoke', smoke);
  add('ring', `<polygon points="${pts(HEX)}" fill="#fff3c4" fill-opacity=".22" stroke="#fff3c4" stroke-width="1" stroke-linejoin="round"/>`);
  for (let i = 0; i < 4; i++) add(`cl${i}`, cloud(rng(40 + i * 7), [300, 380, 240, 440][i], [150, 200, 125, 170][i]));
  return out.join('');
}

// a village: houses placed around (ox, oy); bigger places get a church
export function villagePiece(p, seed, ox = 0, oy = 0, squeeze = 1) {
  const r = rng(seed), items = [];
  const big = p.pr >= 3, mid = p.pr === 2 || (p.pr === 1 && p.kind === 'village');
  const spots = p.pr >= 4 ? [[-5, -1.4], [-1.2, -3], [3.4, -2.2], [-3.6, 2.2], [4.6, 1.4], [-0.4, 4.6], [3, 4.4]]
    : big ? [[-4.6, -0.8], [3.6, -1.6], [-2.6, 2.8], [3.8, 2.6], [0.4, 4.6]]
      : mid ? [[-3.4, 0], [3.4, 0.6], [-0.4, 3.4]] : [[-2.4, 0.4], [2.4, 2]];
  const sc = (p.pr >= 4 ? 0.92 : big ? 0.88 : 0.84) * squeeze;
  spots.forEach(([x, y], i) => items.push({ x: ox + x * squeeze + (r() - 0.5), y: oy + y * K * squeeze + 1.2 + (r() - 0.5) * 0.6, id: `h${r() > 0.5 ? 'A' : 'B'}${(r() * 3) | 0}`, s: sc * (0.9 + r() * 0.2), smoke: i === 1 }));
  if (p.pr >= 2) items.push({ x: ox + 0.4 * squeeze, y: oy + (p.pr >= 3 ? 0.9 : 1.6) * squeeze, id: p.pr >= 4 ? 'chT' : 'ch', s: (p.pr >= 4 ? 1.02 : p.pr === 3 ? 0.9 : 0.74) * squeeze });
  items.sort((a, b) => a.y - b.y);
  return items.map((it) => `<use href="#${it.id}" transform="translate(${n(it.x)} ${n(it.y)}) scale(${n(it.s)})"/>` + (it.smoke && it.id[1] === 'A' ? `<use href="#smoke" transform="translate(${n(it.x + 1.25 * it.s)} ${n(it.y - 5.2 * it.s)}) scale(${n(it.s)})"/>` : '')).join('');
}

// decorations around the board, drawn at their own size around (0,0) and scaled when placed
export function plaque() {
  return `<g>
    <path d="M-186,-14 l-34,-6 12,22 -12,22 46,-6z M186,-14 l34,-6 -12,22 12,22 -46,-6z" fill="#b84c33" stroke="#6b2a1c" stroke-width="2" stroke-linejoin="round"/>
    <path d="M-174,-20v40l-12,4v-38z M174,-20v40l12,4v-38z" fill="#7d2f20"/>
    <rect x="-176" y="-46" width="352" height="84" rx="12" fill="#3b3f8f" opacity=".25" transform="translate(5 7)"/>
    <rect x="-176" y="-46" width="352" height="84" rx="12" fill="#fff3c4" stroke="#6b3a26" stroke-width="2.6"/>
    <rect x="-168" y="-38" width="336" height="68" rx="7" fill="none" stroke="#d9b56a" stroke-width="1.4"/>
    <text y="6" text-anchor="middle" font-size="50" font-style="italic" font-weight="700" fill="#5a2f1c" letter-spacing=".5">La Cerdanya</text>
    <text y="24" text-anchor="middle" font-size="10.5" font-weight="700" fill="#a0522d" letter-spacing="3.2">TAULER DE LA VALL</text>
  </g>`;
}
export function sun() {
  let rays = '';
  for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, c = Math.cos(a), q = Math.sin(a), w = 0.12; rays += `M${n(c * 64)},${n(q * 64)}L${n(Math.cos(a - w) * 47)},${n(Math.sin(a - w) * 47)}L${n(Math.cos(a + w) * 47)},${n(Math.sin(a + w) * 47)}Z`; }
  return `<g><circle r="92" fill="#fff3c4" opacity=".13"/><circle r="70" fill="#fff3c4" opacity=".2"/><path d="${rays}" fill="#fff0b0" opacity=".9"/><circle r="38" fill="#ffe89a"/><circle r="38" fill="none" stroke="#f6c95a" stroke-width="3"/><path d="M-22,-12a26,26 0 0 1 20,-16" fill="none" stroke="#fffbe6" stroke-width="5" stroke-linecap="round"/></g>`;
}
export function compass() {
  return `<g>
    <circle r="44" fill="#3b3f8f" opacity=".22" transform="translate(4 6)"/>
    <circle r="44" fill="#fff3c4" stroke="#6b3a26" stroke-width="2.4"/>
    <circle r="36" fill="none" stroke="#d9b56a" stroke-width="1.2"/>
    <path d="M0,-34L7,-7L34,0L7,7L0,34L-7,7L-34,0L-7,-7Z" fill="#f3d98c" stroke="#6b3a26" stroke-width="1.4" stroke-linejoin="round"/>
    <path d="M0,-34L7,-7L0,0Z M34,0L7,7L0,0Z M0,34L-7,7L0,0Z M-34,0L-7,-7L0,0Z" fill="#b84c33"/>
    <path d="M20,-20L5,-5M20,20L5,5M-20,20L-5,5M-20,-20L-5,-5" stroke="#6b3a26" stroke-width="1.6" stroke-linecap="round"/>
    <circle r="3.2" fill="#6b3a26"/>
    <circle cy="-52" r="10.5" fill="#b84c33" stroke="#6b2a1c" stroke-width="1.6"/>
    <text y="-47.3" text-anchor="middle" font-size="14" font-weight="700" fill="#fff3c4">N</text>
  </g>`;
}
