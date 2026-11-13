// Builds one printed almanac page (600 × 1000 units) as an SVG string.
import * as A from './art.js';
import { COMPOSE, TEXT, palette } from './months.js';
import { MONTHS, WEEK, HOLIDAYS, SAINTS, YEAR, monthGrid } from './calendar.js';

export const PW = 600, PH = 1000;
const FX = 30, FY = 44, FW = 540, FH = 470;
const FOG = [0, 0.04, 0.09, 0.15, 0.22, 0.3, 0.4, 0.5];
const f1 = (v) => Math.round(v * 10) / 10;

function hex(c) { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
function mix(a, b, t) { const A1 = hex(a), B1 = hex(b); return '#' + A1.map((v, i) => Math.round(v + (B1[i] - v) * t).toString(16).padStart(2, '0')).join(''); }

// landscape layer path: smoothed closed rings with a hint of hand wobble
function ringsPath(rings, seed) {
  let d = '';
  for (const r of rings) {
    const pts = r.split(' ').map((p) => p.split(',').map(Number));
    if (pts.length < 3) continue;
    d += A.smooth(A.wobble(pts, 0.5, seed), true, 0.42);
  }
  return d;
}

export function landscape(m, S, pal, data) {
  let out = '';
  const id = `m${m}`;
  out += `<defs><linearGradient id="sky${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${pal.sky[0]}"/><stop offset="0.42" stop-color="${pal.sky[1]}"/><stop offset="0.62" stop-color="${pal.sky[2]}"/></linearGradient></defs>`;
  out += `<rect x="-5" y="-5" width="${FW + 10}" height="${FH + 10}" fill="url(#sky${id})"/>`;
  return out;
}

function layersSvg(S, pal) {
  let out = '';
  const tones = [...pal.tones, ...pal.fields];
  const snowy = pal.snowTrees;
  for (const L of S.layers) {
    const fog = FOG[L.b] ?? 0.65;
    if (L.trees) {
      const dk = mix(pal.tones[3], pal.haze, fog), lt = mix(pal.tones[2], pal.haze, fog), hi = mix(mix(pal.tones[2], pal.tones[0], 0.35), pal.haze, fog);
      let a = '', b = '', c = '', sn = '';
      for (const t of L.trees.split(' ')) {
        const [x, y, z, l] = t.split(',').map(Number), w = z * 0.42, h = z * 1.45;
        a += `M${f1(x - w)},${f1(y)}L${f1(x)},${f1(y - h)}L${f1(x + w)},${f1(y)}Z`;
        if (l) b += `M${f1(x)},${f1(y - h)}L${f1(x + w)},${f1(y)}L${f1(x + w * 0.1)},${f1(y)}Z`;
        if (snowy) sn += `M${f1(x - w * 0.45)},${f1(y - h * 0.55)}L${f1(x)},${f1(y - h)}L${f1(x + w * 0.45)},${f1(y - h * 0.55)}Z`;
        void c;
      }
      out += `<path d="${a}" fill="${L.trees.length ? dk : lt}"/><path d="${b}" fill="${hi}"/>`;
      if (snowy) out += `<path d="${sn}" fill="${mix(snowy, pal.haze, fog)}"/>`;
      continue;
    }
    const col = mix(tones[L.t], pal.haze, fog);
    const d = ringsPath(L.d, L.b * 7 + L.t);
    if (!d) continue;
    if (L.base) {
      const line = mix(mix(tones[L.t], pal.ink, 0.45), pal.haze, fog * 0.9);
      out += `<path d="${d}" fill="${col}" fill-rule="evenodd" stroke="${line}" stroke-width="${L.b > 4 ? 0.6 : 0.9}" stroke-linejoin="round"/>`;
    } else out += `<path d="${d}" fill="${col}" fill-rule="evenodd"/>`;
  }
  return out;
}

function villages(m, S, pal, comp, labels) {
  const winter = m === 0 || m === 1 || m === 11;
  const night = m === 11;
  let out = '';
  const top = comp.top;
  const list = S.places.filter((p) => (p.p >= 2 || (p.p === 1 && p.dist < 3500 && p.k !== 'neighbourhood')) && !comp.skip.includes(p.n)).sort((a, b) => b.dist - a.dist);
  for (const p of list) {
    if (p.y > A.yAt(top, p.x) - 4) continue;
    const s = Math.max(0.18, Math.min(0.8, 1400 / p.dist));
    out += A.hamlet(p.x, p.y + 1, s, { n: p.p >= 3 ? 6 : p.p === 2 ? 4 : 2, church: p.p >= 2, snow: winter ? '#f6f4f0' : null, lit: night, smoke: winter, seed: p.n.length * 7 + p.x | 0, roof: night ? '#3d4366' : undefined, wall: night ? '#a7a9c6' : undefined, side: night ? '#8a8cae' : undefined });
    labels.push({ n: p.n, x: p.x, y: p.y - 8 - s * 16, pr: p.p, kind: 'place', ax: p.x, ay: p.y });
  }
  for (const L of comp.labels || []) labels.push({ n: L.n, x: L.x, y: L.y, pr: 5, kind: 'place' });
  return out;
}

function labelSvg(labels, S, ink, halo, peakInk) {
  const placed = [];
  const fits = (b) => b.x0 > 2 && b.x1 < FW - 2 && b.y0 > 4 && !placed.some((o) => b.x0 < o.x1 + 3 && b.x1 > o.x0 - 3 && b.y0 < o.y1 + 2 && b.y1 > o.y0 - 2);
  let out = '';
  // summits first
  for (const p of S.peaks) {
    const w = p.n.length * 6.6 + 6, y = p.y - 14;
    let x = Math.min(FW - w / 2 - 4, Math.max(w / 2 + 4, p.x));
    const b = { x0: x - w / 2, x1: x + w / 2, y0: y - 12, y1: y + 3 };
    if (!fits(b)) continue;
    placed.push(b);
    out += `<g class="lbl" data-peak="${p.n}"><rect x="${f1(b.x0 - 4)}" y="${f1(b.y0 - 6)}" width="${f1(w + 8)}" height="30" fill="transparent"/><path d="M${f1(p.x)},${f1(p.y - 2)} L${f1(p.x)},${f1(y + 3)}" stroke="${peakInk}" stroke-width="0.7" opacity="0.7"/><text x="${f1(x)}" y="${f1(y)}" text-anchor="middle" font-family="IM Fell English" font-style="italic" font-size="13" fill="${peakInk}" stroke="${halo}" stroke-width="2.6" paint-order="stroke" stroke-linejoin="round">${p.n}</text></g>`;
  }
  labels.sort((a, b) => b.pr - a.pr);
  for (const l of labels) {
    const fs = l.pr >= 4 ? 15 : l.pr >= 3 ? 13.5 : 12;
    const w = l.n.length * fs * 0.56 + 4;
    const x = Math.min(FW - w / 2 - 4, Math.max(w / 2 + 4, l.x));
    const b = { x0: x - w / 2, x1: x + w / 2, y0: l.y - fs, y1: l.y + 3 };
    if (!fits(b)) continue;
    placed.push(b);
    out += `<g class="lbl" data-place="${l.n}"><rect x="${f1(b.x0 - 4)}" y="${f1(b.y0 - 6)}" width="${f1(w + 8)}" height="${f1(fs + 14)}" fill="transparent"/><text x="${f1(x)}" y="${f1(l.y)}" text-anchor="middle" font-family="IM Fell English SC" font-size="${fs}" letter-spacing="0.4" fill="${ink}" stroke="${halo}" stroke-width="3" paint-order="stroke" stroke-linejoin="round">${l.n}</text></g>`;
  }
  return out;
}

// ------------------------------------------------------------------ inset map
function insetMap(m, data, x, y, w, h, accent, sc) {
  const B = { w: 1.55, e: 2.19, s: 2.25 + 40, n: 42.65 };
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  const k = Math.cos((42.45 * Math.PI) / 180);
  for (const r of data.inset.outline) for (const [lng, lat] of r) { minX = Math.min(minX, lng * k); maxX = Math.max(maxX, lng * k); minY = Math.min(minY, lat); maxY = Math.max(maxY, lat); }
  void B;
  const s = Math.min((w - 10) / (maxX - minX), (h - 10) / (maxY - minY));
  const ox = x + (w - (maxX - minX) * s) / 2, oy = y + (h - (maxY - minY) * s) / 2;
  const P = (lng, lat) => [ox + (lng * k - minX) * s, oy + (maxY - lat) * s];
  let out = `<g class="inset">`;
  out += `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="#f6ecd2" stroke="#5a4636" stroke-width="0.8"/><rect x="${x + 3}" y="${y + 3}" width="${w - 6}" height="${h - 6}" rx="2" fill="none" stroke="#5a4636" stroke-width="0.4"/>`;
  for (const r of data.inset.outline) out += `<path d="${A.smooth(r.map(([a, b]) => P(a, b)), true, 0.4)}" fill="#e3dcb4" stroke="#6a5444" stroke-width="0.7"/>`;
  for (const rv of data.inset.rivers) {
    if (rv.w < 9000) continue;
    const pts = rv.p.map(([a, b]) => P(a, b));
    out += `<path d="${A.smooth(pts, false, 0.4)}" fill="none" stroke="#5b8fc0" stroke-width="${rv.w > 60000 ? 1.5 : 0.8}" stroke-linecap="round"/>`;
  }
  // main towns
  for (const t of data.towns) { const [px, py] = P(t.lng, t.lat); out += `<circle cx="${f1(px)}" cy="${f1(py)}" r="1.3" fill="#6a5444"/>`; }
  // viewpoint and view cone
  const [cx, cy] = P(sc.lng, sc.lat);
  const a = (sc.heading * Math.PI) / 180, half = (sc.hfov * Math.PI) / 360, L = 22;
  const p1 = [cx + Math.sin(a - half) * L, cy - Math.cos(a - half) * L], p2 = [cx + Math.sin(a + half) * L, cy - Math.cos(a + half) * L];
  out += `<path d="M${f1(cx)},${f1(cy)} L${f1(p1[0])},${f1(p1[1])} A${L},${L} 0 0 1 ${f1(p2[0])},${f1(p2[1])}Z" fill="${accent}" opacity="0.28"/>`;
  out += `<circle cx="${f1(cx)}" cy="${f1(cy)}" r="3.4" fill="${accent}" stroke="#fff6e0" stroke-width="1"/>`;
  out += `<text x="${x + w / 2}" y="${y + h + 13}" text-anchor="middle" font-family="IM Fell English" font-style="italic" font-size="12" fill="#5a4636">${sc.place}</text>`;
  // compass
  out += `<path d="M${x + w - 10},${y + 18} l3,-9 l3,9 l-3,-2Z" fill="#5a4636"/><text x="${x + w - 7}" y="${y + 25}" text-anchor="middle" font-family="IM Fell English SC" font-size="7" fill="#5a4636">N</text>`;
  return out + '</g>';
}

// ------------------------------------------------------------------ moon glyphs
function moonGlyph(x, y, q, c) {
  const r = 4.2;
  if (q === 0) return `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
  if (q === 2) return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff6dc" stroke="${c}" stroke-width="0.9"/>`;
  const sweep = q === 1 ? 1 : 0;
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff6dc" stroke="${c}" stroke-width="0.9"/><path d="M${x},${y - r} A${r},${r} 0 0 ${sweep} ${x},${y + r}Z" fill="${c}"/>`;
}

const gy0 = (v) => v;
// ------------------------------------------------------------------ the page
export function buildPage(m, data, grainUrl) {
  const S = data.scenes[m], pal = palette(m), T = TEXT[m], sc = data.cams[m];
  const comp = COMPOSE[m](S, pal);
  const accent = T.accent, ink = '#3b2a20';
  const labels = [];
  let ill = landscape(m, S, pal, data);
  ill += comp.sky;
  ill += layersSvg(S, pal);
  ill += villages(m, S, pal, comp, labels);
  ill += comp.front;
  const night = m === 11;
  ill += labelSvg(labels, S, night ? '#fff3d6' : '#3b2a20', night ? '#1b2444' : 'rgba(255,248,230,0.85)', night ? '#e9eefc' : '#3d3550');

  let o = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PW} ${PH}" width="${PW}" height="${PH}">`;
  o += `<defs><clipPath id="fr${m}"><rect x="0" y="0" width="${FW}" height="${FH}" rx="2"/></clipPath>`;
  o += `<radialGradient id="age${m}" cx="0.5" cy="0.45" r="0.75"><stop offset="0.55" stop-color="#f7ecd2" stop-opacity="0"/><stop offset="1" stop-color="#c9a46a" stop-opacity="0.38"/></radialGradient>`;
  o += `<pattern id="gr${m}" width="256" height="256" patternUnits="userSpaceOnUse"><image href="${grainUrl}" width="256" height="256"/></pattern></defs>`;
  // paper
  o += `<rect width="${PW}" height="${PH}" fill="#f5ead0"/>`;
  o += `<rect width="${PW}" height="${PH}" fill="url(#gr${m})" opacity="0.5" style="mix-blend-mode:multiply" pointer-events="none"/>`;
  // binding holes
  for (let i = 0; i < 17; i++) { const x = 60 + i * 30; if (i === 8) continue; o += `<rect x="${x - 3.5}" y="9" width="7" height="9" rx="3" fill="#4a3a30"/>`; }
  o += `<path d="M285,9 q15,-12 30,0 v9 h-30Z" fill="#4a3a30"/>`;
  // illustration
  o += `<g transform="translate(${FX},${FY})"><g clip-path="url(#fr${m})">${ill}<rect width="${FW}" height="${FH}" fill="url(#gr${m})" opacity="0.55" style="mix-blend-mode:multiply" pointer-events="none"/></g></g>`;
  // frame: double rule + corner flowers
  o += `<rect x="${FX - 0.5}" y="${FY - 0.5}" width="${FW + 1}" height="${FH + 1}" fill="none" stroke="${ink}" stroke-width="2"/><rect x="${FX - 6}" y="${FY - 6}" width="${FW + 12}" height="${FH + 12}" fill="none" stroke="${ink}" stroke-width="0.7"/>`;
  for (const [cx, cy] of [[FX - 6, FY - 6], [FX + FW + 6, FY - 6], [FX - 6, FY + FH + 6], [FX + FW + 6, FY + FH + 6]]) o += `<circle cx="${cx}" cy="${cy}" r="4.2" fill="${accent}" stroke="${ink}" stroke-width="0.6"/><circle cx="${cx}" cy="${cy}" r="1.4" fill="#f5ead0"/>`;
  // caption ribbon
  const cap = T.caption, cw = cap.length * 7.4 + 60, cx0 = PW / 2 - cw / 2, cy0 = FY + FH - 6;
  o += `<g><path d="M${cx0 - 14},${cy0 + 4} l14,-2 v20 l-14,2 l7,-10Z" fill="${mix(accent, '#000000', 0.25)}"/><path d="M${cx0 + cw + 14},${cy0 + 4} l-14,-2 v20 l14,2 l-7,-10Z" fill="${mix(accent, '#000000', 0.25)}"/><rect x="${cx0}" y="${cy0}" width="${cw}" height="22" fill="${accent}" stroke="${ink}" stroke-width="0.6"/><text x="${PW / 2}" y="${cy0 + 15.5}" text-anchor="middle" font-family="IM Fell English" font-style="italic" font-size="14.5" fill="#fbf1d8">${cap}</text></g>`;
  // month title, year, inset map
  const name = MONTHS[m];
  o += `<text x="${FX + 2}" y="${FY + FH + 96}" font-family="Berkshire Swash" font-size="82" fill="${mix(accent, '#f5ead0', 0.55)}" transform="translate(2.4,2.2)">${name}</text>`;
  o += `<text x="${FX + 2}" y="${FY + FH + 96}" font-family="Berkshire Swash" font-size="82" fill="${accent}">${name}</text>`;
  o += `<text x="${FX + 6}" y="${FY + FH + 134}" font-family="IM Fell English SC" font-size="14" letter-spacing="2.6" fill="${ink}">Any ${YEAR} · Almanac de pagès de la Cerdanya</text>`;
  o += insetMap(m, data, 452, FY + FH + 26, 118, 96, accent, sc);
  // proverb with fleurons
  const prov = T.proverb, ps = prov.length > 52 ? 17 : 20.5;
 o += `<path d="M${FX + 10},${FY + FH + 148} h${FW - 20}" stroke="${ink}" stroke-width="0.6"/><path d="M${PW / 2 - 8},${FY + FH + 148} l8,-4 l8,4 l-8,4Z" fill="${accent}"/>`;
  o += `<text x="${PW / 2}" y="${FY + FH + 176}" text-anchor="middle" font-family="IM Fell English" font-style="italic" font-size="${ps}" fill="${ink}">«${prov}»</text>`;
  // calendar grid
  const g = monthGrid(m), gx = FX + 4, gw = (FW - 8) / 7, gy = FY + FH + 198, rowH = Math.min(42, (PH - 62 - gy0(FY + FH + 198)) / g.rows);
  const hol = HOLIDAYS[m] || [], moons = data.moons;
  o += `<g font-family="IM Fell English">`;
  WEEK.forEach((wd, i) => { o += `<text x="${f1(gx + gw * i + gw / 2)}" y="${gy + 4}" text-anchor="middle" font-family="IM Fell English SC" font-size="15" fill="${i === 6 ? '#a8322a' : ink}">${wd}</text>`; });
  o += `<path d="M${gx},${gy + 12} h${FW - 8}" stroke="${ink}" stroke-width="0.8"/>`;
  g.cells.forEach((d, i) => {
    if (!d) return;
    const col = i % 7, row = Math.floor(i / 7), cx = gx + gw * col, cy = gy + 16 + row * rowH;
    const red = col === 6 || hol.includes(d);
    const saint = SAINTS[m].some(([sd]) => sd === d);
    if (saint) o += `<rect x="${f1(cx + 3)}" y="${f1(cy + 2)}" width="${f1(gw - 6)}" height="${rowH - 4}" rx="3" fill="${mix(accent, '#f5ead0', 0.82)}"/>`;
     o += `<text x="${f1(cx + gw / 2 - 2)}" y="${f1(cy + rowH * 0.72)}" text-anchor="middle" font-size="${rowH > 36 ? 24 : 22}" fill="${red ? '#a8322a' : ink}">${d}</text>`;
    const q = moons[`${m}-${d}`];
    if (q !== undefined) o += moonGlyph(f1(cx + gw - 9), f1(cy + 10), q, '#3b3550');
  });
  o += `</g>`;
  // saints line
  const sy = gy + 16 + g.rows * rowH + 18;
  const st = SAINTS[m].map(([d, n]) => `${d} ${n}`).join('  ·  ');
  o += `<path d="M${FX + 10},${sy - 14} h${FW - 20}" stroke="${ink}" stroke-width="0.5"/>`;
  o += `<text x="${PW / 2}" y="${sy + 2}" text-anchor="middle" font-family="IM Fell English" font-style="italic" font-size="${st.length > 70 ? 13.5 : 15}" fill="${ink}">${st}</text>`;
  // aging and a few foxing spots
  const r = A.rng(m * 97 + 5);
  for (let i = 0; i < 7; i++) o += `<circle cx="${f1(r() * PW)}" cy="${f1(r() * PH)}" r="${f1(2 + r() * 5)}" fill="#b88a4a" opacity="${f1(0.05 + r() * 0.07)}"/>`;
  o += `<rect width="${PW}" height="${PH}" fill="url(#age${m})" pointer-events="none"/>`;
  o += `</svg>`;
  return o;
}
