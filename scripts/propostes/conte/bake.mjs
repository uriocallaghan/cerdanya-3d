// «Mapa de conte» — offline bake.
//   node scripts/propostes/conte/bake.mjs [--preview <dir>] [--scale 4]
// Reads the elevation mosaic, the orthophoto (as information only) and the places, and writes into
// public/propostes/conte/art/: the overview painting, the ground tiles, the stamps and the map data.
import { createCanvas, ImageData } from '@napi-rs/canvas';
import sharp from 'sharp';
import { writeFileSync, readFileSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { buildTerrain } from './terrain.mjs';
import { makeProjection, resolve, chainEdges, WORLD_W, MX0, MY0, MY1, S } from './project.mjs';
import { prepareGround, paintGround } from './ground.mjs';
import { placeStamps } from './stamps.mjs';
import { lngLatToPx, PUB } from './load.mjs';
import { bil, clamp, mulberry, vnoise } from './util.mjs';
import * as D from '../../../public/propostes/conte/draw.js';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SCALE = Number(arg('--scale', 6)), PREVIEW = arg('--preview', null);
const OUT = path.join(PUB, 'propostes/conte/art');
let t0 = Date.now(); const lap = (s) => { console.log(String(Date.now() - t0).padStart(6), 'ms ', s); t0 = Date.now(); };

const T = await buildTerrain(); lap('terrain');
const places = JSON.parse(readFileSync(PUB + '/data/places.geojson', 'utf8')).features.map((f) => { const [mx, my] = lngLatToPx(...f.geometry.coordinates); return { ...f.properties, mx, my }; });
const P = makeProjection(T);
const WORLD_H = P.WORLD_H;
const R = resolve(T, P, SCALE); lap(`resolve ${R.W}×${R.Hh}`);
const chains = chainEdges(R, P, T); lap(`chains ${chains.ridges.length}`);
const G = prepareGround(T, places);
const px = paintGround(T, P, G, R); lap('paint');

// --- ink lines ------------------------------------------------------------------------------------
function simplify(pts, tol) {       // Ramer–Douglas–Peucker on [x,y,w] triplets
  const n = pts.length / 3, keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const st = [0, n - 1];
  while (st.length) {
    const b = st.pop(), a = st.pop(); let md = 0, mi = -1;
    const ax = pts[a * 3], ay = pts[a * 3 + 1], bx = pts[b * 3], by = pts[b * 3 + 1], l = Math.hypot(bx - ax, by - ay) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i * 3] - ax) * (by - ay) - (pts[i * 3 + 1] - ay) * (bx - ax)) / l; if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push(a, mi, mi, b); }
  }
  const o = []; for (let i = 0; i < n; i++) if (keep[i]) o.push(pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]); return o;
}
const lines = [];
for (const ch of chains.ridges) {
  const n = ch.length / 4; let len = 0, gap = 0, my = 0;
  for (let i = 0; i < n; i++) { gap += ch[i * 4 + 2]; my += ch[i * 4 + 3]; if (i) len += Math.hypot(ch[i * 4] - ch[i * 4 - 4], ch[i * 4 + 1] - ch[i * 4 - 3]); }
  gap /= n; my /= n;
  if (len < 7 || (gap < 1.3 && len < 22)) continue;
  // smooth away the pixel staircase, then thin
  const sm = []; const win = Math.max(2, Math.round(SCALE * 1.2));
  for (let i = 0; i < n; i++) {
    let sy = 0, sg = 0, c = 0; for (let k = -win; k <= win; k++) { const j = clamp(i + k, 0, n - 1); sy += ch[j * 4 + 1]; sg += ch[j * 4 + 2]; c++; }
    const taper = Math.pow(clamp(Math.min(i, n - 1 - i) / (n * 0.22 + 4 * SCALE), 0, 1), 0.7);
    const pen = 0.8 + 0.4 * vnoise(ch[i * 4] * 0.06, ch[i * 4 + 1] * 0.06, 91);
    sm.push(ch[i * 4], sy / c, clamp(0.36 + 0.075 * (sg / c), 0.4, 1.35) * (0.35 + 0.65 * taper) * pen);
  }
  const p = simplify(sm, 0.32).map((v, i) => (i % 3 === 2 ? Math.round(v * 20) / 20 : Math.round(v * 10) / 10));
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (let i = 0; i < p.length; i += 3) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
  const far = clamp(1 - (my - MY0) / (MY1 - MY0), 0, 1);
  lines.push({ c: far < 0.4 ? 0 : far < 0.62 ? 1 : far < 0.82 ? 2 : 3, b: [Math.floor(x0), Math.floor(y0), Math.ceil(x1), Math.ceil(y1)], p });
}
lap(`ink lines ${lines.length}, ${lines.reduce((a, l) => a + l.p.length / 3, 0)} points`);

// --- stamps ---------------------------------------------------------------------------------------
const { stamps, placed } = placeStamps(T, P, G, R, places); lap(`stamps ${stamps.length}`);
if (PREVIEW) { const sh = stamps.filter((s) => D.SPRITES[s[2]].name.startsWith('sheep')), cw = stamps.filter((s) => D.SPRITES[s[2]].name.startsWith('cow')); console.log('sheep', sh.length, sh.filter((_, i) => i % 60 === 0).map((s) => [Math.round(s[0]), Math.round(s[1])]).join(' | '), 'cows', cw.length, cw.filter((_, i) => i % 50 === 0).map((s) => [Math.round(s[0]), Math.round(s[1])]).join(' | ')); }
const packed = new Uint16Array(stamps.length * 3);
stamps.forEach((s, i) => { packed[i * 3] = Math.round(clamp(s[0], 0, 4095) * D.STAMP_Q); packed[i * 3 + 1] = Math.round(clamp(s[1], 0, 4095) * D.STAMP_Q); packed[i * 3 + 2] = s[2] | (Math.round(clamp(s[3], 0.3, 3.9) * 64) << 8); });

// --- cloud puffs around the rim of the land ----------------------------------------------------------
const puffs = []; {
  const rnd = mulberry(77);
  const bottom = (wx) => { const c = Math.floor(wx * SCALE); for (let y = R.Hh - 1; y >= 0; y--) if (px[(y * R.W + c) * 4 + 3] > 128) return y / SCALE; return -1; };
  const top = (wx) => { const c = Math.floor(wx * SCALE); for (let y = 0; y < R.Hh; y++) if (px[(y * R.W + c) * 4 + 3] > 128) return y / SCALE; return -1; };
  for (let x = 60; x < WORLD_W - 40; x += 70 + rnd() * 70) {
    const b = bottom(x); if (b < 0) continue;
    const w = 110 + rnd() * 120;
    puffs.push({ x: Math.round(x), y: Math.round(b + 18 + rnd() * 26), w: Math.round(w), h: Math.round(w * (0.3 + rnd() * 0.16)), s: Math.floor(rnd() * 1e4) });
  }
  // a few on the flanks
  for (const x of [130, 2000, 1930, 60]) { const a = top(clamp(x, 80, WORLD_W - 80)), b = bottom(clamp(x, 80, WORLD_W - 80)); if (a < 0) continue; const w = 150 + rnd() * 90; puffs.push({ x, y: Math.round(a + (b - a) * (0.5 + rnd() * 0.3)), w: Math.round(w), h: Math.round(w * 0.4), s: Math.floor(rnd() * 1e4) }); }
  // never over a village or a summit, and never cut by the edge of the sheet
  const taken = (p) => placed.some((v) => v.x > p.x - p.w / 2 - 10 && v.x < p.x + p.w / 2 + 10 && v.y > p.y - p.h - 8 && v.y < p.y + 10);
  for (let i = puffs.length - 1; i >= 0; i--) {
    const p = puffs[i]; p.x = Math.round(clamp(p.x, p.w / 2 + 6, WORLD_W - p.w / 2 - 6));
    for (let k = 0; k < 4 && taken(p); k++) p.y += 22;
    if (taken(p) || p.y > WORLD_H - 6) puffs.splice(i, 1);
  }
  puffs.sort((a, b) => a.y - b.y);
}

// --- compose ---------------------------------------------------------------------------------------
function downsample(src, w, h, f) {
  if (f === 1) return src;
  const W = w / f, Hh = h / f, out = new Uint8ClampedArray(W * Hh * 4), n = f * f;
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < f; j++) for (let i = 0; i < f; i++) { const o = ((y * f + j) * w + x * f + i) * 4, al = src[o + 3]; r += src[o] * al; g += src[o + 1] * al; b += src[o + 2] * al; a += al; }
    const o = (y * W + x) * 4; if (a > 0) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; } out[o + 3] = a / n;
  }
  return out;
}
const BS = SCALE % 3 === 0 ? 3 : Math.min(2, SCALE);          // ground tiles: 3 px per world unit
const bW = WORLD_W * BS, bH = WORLD_H * BS;
const bpx = downsample(px, R.W, R.Hh, SCALE / BS); lap('downsample');
const bc = createCanvas(bW, bH), bg = bc.getContext('2d');
bg.putImageData(new ImageData(bpx, bW, bH), 0, 0);
// the overview = ground + ink + stamps + puffs, drawn at 2× and reduced
const full = createCanvas(bW, bH), fg = full.getContext('2d');
fg.drawImage(bc, 0, 0);
D.drawInk(fg, lines, BS, 0, 0, -1e9, -1e9, 1e9, 1e9);
const atlas = D.buildAtlas(createCanvas, BS);
D.drawStamps(fg, atlas, packed, 0, stamps.length, BS, 0, 0, -1e9, 1e9);
for (const p of puffs) { fg.save(); fg.translate(p.x * BS, p.y * BS); fg.scale(BS, BS); D.drawCloud(fg, p.w, p.h, p.s, { lobes: 12 }); fg.restore(); }
const ac = createCanvas(WORLD_W, WORLD_H), ag = ac.getContext('2d');
ag.imageSmoothingQuality = 'high'; ag.drawImage(full, 0, 0, WORLD_W, WORLD_H); lap('compose');

if (PREVIEW) {
  const pc = createCanvas(bW, bH), pg = pc.getContext('2d'); pg.fillStyle = '#f8eed6'; pg.fillRect(0, 0, bW, bH); pg.drawImage(full, 0, 0);
  writeFileSync(path.join(PREVIEW, 'full.png'), pc.toBuffer('image/png'));
  const oc = createCanvas(WORLD_W, WORLD_H), og = oc.getContext('2d'); og.fillStyle = '#f8eed6'; og.fillRect(0, 0, WORLD_W, WORLD_H); og.drawImage(ac, 0, 0);
  writeFileSync(path.join(PREVIEW, 'overview.png'), oc.toBuffer('image/png'));
  const crop = (name, x, y, w, h, zoom) => { const c = createCanvas(w * zoom, h * zoom), g = c.getContext('2d'); g.fillStyle = '#f8eed6'; g.fillRect(0, 0, w * zoom, h * zoom); g.drawImage(pc, x * BS, y * BS, w * BS, h * BS, 0, 0, w * zoom, h * zoom); writeFileSync(path.join(PREVIEW, name), c.toBuffer('image/png')); };
  const pc0 = placed.find((p) => p.name === 'Puigcerdà');
  crop('crop-puigcerda.png', pc0.x - 220, pc0.y - 150, 440, 300, 2);
  crop('crop-nw.png', 500, 250, 440, 300, 2);
  lap('preview');
}

// --- write ------------------------------------------------------------------------------------------
if (!process.argv.includes('--no-write')) {
  rmSync(OUT, { recursive: true, force: true }); mkdirSync(path.join(OUT, 'g'), { recursive: true });
  const araw = ag.getImageData(0, 0, WORLD_W, WORLD_H).data;
  await sharp(Buffer.from(araw.buffer), { raw: { width: WORLD_W, height: WORLD_H, channels: 4 } }).webp({ quality: 86, alphaQuality: 92, effort: 6, smartSubsample: true }).toFile(path.join(OUT, 'overview.webp'));
  const TS = BS === 3 ? 1536 : 1024;
  for (let ty = 0; ty * TS < bH; ty++) for (let tx = 0; tx * TS < bW; tx++) {
    const w = Math.min(TS, bW - tx * TS), h = Math.min(TS, bH - ty * TS), d = bg.getImageData(tx * TS, ty * TS, w, h).data;
    let any = false; for (let i = 3; i < d.length; i += 4) if (d[i]) { any = true; break; }
    if (!any) continue;
    const f = path.join(OUT, 'g', `${tx}_${ty}.webp`);
    await sharp(Buffer.from(d.buffer), { raw: { width: w, height: h, channels: 4 } }).webp({ quality: 78, alphaQuality: 88, effort: 6 }).toFile(f);
  }
  writeFileSync(path.join(OUT, 'stamps.bin'), Buffer.from(packed.buffer));
  // peaks and a few names of the land, snapped to the elevation model
  const PEAKS = [['Carlit', 1.9319, 42.5697, 2921], ['Puigmal', 2.1167, 42.3833, 2910], ['Puigpedrós', 1.7623, 42.4875, 2914], ['Tossa Plana de Lles', 1.6778, 42.4744, 2916], ['la Tosa', 1.8872, 42.3197, 2536], ['Cambre d’Aze', 2.1247, 42.4533, 2750], ['Pic de Finestrelles', 2.132, 42.413, 2828]];
  const peaks = [];
  for (const [n, lng, lat, alt] of PEAKS) {
    const [cx, cy] = lngLatToPx(lng, lat); let best = -1, bx = 0, by = 0;
    for (let y = Math.round(cy) - 22; y <= cy + 22; y++) for (let x = Math.round(cx) - 22; x <= cx + 22; x++) { if (!T.inside[y * T.DW + x]) continue; if (Math.hypot(x - cx, y - cy) > 22) continue; const h = T.H[y * T.DW + x]; if (h > best) { best = h; bx = x + 0.5; by = y + 0.5; } }
    const ok = best > 0 && Math.abs(best - alt) < 130 && Math.hypot(bx - cx, by - cy) < 12.5;   // the model is smoothed, so summits read a little low
    console.log('  peak', n, ok ? 'ok' : 'SKIPPED', Math.round(best), 'vs', alt, 'moved', Math.hypot(bx - cx, by - cy).toFixed(1), 'px');
    if (ok) peaks.push({ n, x: Math.round(P.wx(bx) * 10) / 10, y: Math.round(P.wy(bx, by) * 10) / 10, a: alt });
  }
  // a few names of the land itself
  const areas = [['Serra del Cadí', 1.672, 42.292], ['Serra de Moixeró', 1.815, 42.318], ['Vall de Querol', 1.862, 42.508]].map(([n, lng, lat]) => { const [mx, my] = lngLatToPx(lng, lat); return { n, x: Math.round(P.wx(mx)), y: Math.round(P.wy(mx, my)), ok: T.inside[Math.round(my) * T.DW + Math.round(mx)] }; }).filter((a) => a.ok).map(({ n, x, y }) => ({ n, x, y }));
  console.log('  areas', areas.map((a) => a.n).join(', '));
  // the main stem of the river, for its name
  const stem = T.rivers.reduce((a, b) => (b[b.length - 1][2] > a[a.length - 1][2] ? b : a));
  const river = stem.filter((_, i) => i % 3 === 0).map((p) => [Math.round(P.wx(p[0]) * 10) / 10, Math.round(P.wy(p[0], p[1]) * 10) / 10]);
  const data = {
    w: WORLD_W, h: WORLD_H, tile: TS, groundScale: BS, stamps: stamps.length,
    places: placed.map((p) => ({ n: p.name, x: Math.round(p.x * 10) / 10, y: Math.round(p.y * 10) / 10, p: p.priority, r: p.rad, a: p.altitude ?? Math.round(bil(T.H, T.DW, T.DH, p.mx - 0.5, p.my - 0.5) / 5) * 5, e: p.altitude == null ? 1 : 0, m: p.municipality })),
    peaks, areas, river, lakes: T.lakes.filter((l) => l.area > 90).map((l) => ({ x: Math.round(P.wx(l.mx)), y: Math.round(P.wy(l.mx, l.my)) })),
    puffs, lines,
  };
  writeFileSync(path.join(OUT, 'map.json'), JSON.stringify(data));
  lap('written');
}
