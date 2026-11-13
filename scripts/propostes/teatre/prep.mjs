// Teatret — offline preprocessing.
// For every scene of the play: a real viewpoint in the Cerdanya, ray-cast the DEM by azimuth and split the
// view into depth bands (each band = one painted cardboard flat). For each band we write a small "label map"
// (land-cover class, sun shading, distance, inner ridge lines) that the browser paints in toy-theatre style,
// plus the projected positions of the villages.
// Run from the repo root:  node scripts/propostes/teatre/prep.mjs [debugDir]
import { createCanvas, loadImage } from '@napi-rs/canvas';
import sharp from 'sharp';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = 'public';
const OUT = 'public/propostes/teatre/data';
const DEBUG = process.argv[2] || null;
fs.mkdirSync(OUT, { recursive: true });

// ---------- geo helpers ----------
const TX0 = 1032, TY0 = 755, TW = 5, TH = 4;
const merc = (lng, lat, z) => {
  const s = 256 * 2 ** z, r = (lat * Math.PI) / 180;
  return [((lng + 180) / 360) * s, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * s];
};

async function mosaic(kind, z, scale) {
  const n = 2 ** (z - 11);
  const W = TW * 256 * n, H = TH * 256 * n;
  const c = createCanvas(W, H), g = c.getContext('2d');
  for (let x = TX0 * n; x < (TX0 + TW) * n; x++) for (let y = TY0 * n; y < (TY0 + TH) * n; y++) {
    const p = `${ROOT}/tiles/v2/${kind}/${z}/${x}/${y}.webp`;
    if (!fs.existsSync(p)) continue;
    g.drawImage(await loadImage(fs.readFileSync(p)), (x - TX0 * n) * 256, (y - TY0 * n) * 256);
  }
  return { W, H, data: g.getImageData(0, 0, W, H).data, z };
}

// ---------- DEM ----------
const demImg = await mosaic('dem', 11);
const DW = demImg.W, DH = demImg.H;
const dem = new Float32Array(DW * DH);
for (let i = 0; i < DW * DH; i++) {
  const r = demImg.data[i * 4], gg = demImg.data[i * 4 + 1], b = demImg.data[i * 4 + 2];
  const m = r * 256 + gg + b / 256 - 32768;
  dem[i] = m < 100 ? 0 : m;
}
const demPx = (lng, lat) => { const [x, y] = merc(lng, lat, 11); return [x - TX0 * 256, y - TY0 * 256]; };
function demAt(px, py) {
  if (px < 0 || py < 0 || px >= DW - 1 || py >= DH - 1) return 0;
  const x0 = px | 0, y0 = py | 0, fx = px - x0, fy = py - y0, i = y0 * DW + x0;
  const a = dem[i], b = dem[i + 1], c = dem[i + DW], d = dem[i + DW + 1];
  if (!a || !b || !c || !d) return Math.max(a, b, c, d) > 0 ? (a + b + c + d) / ((a > 0) + (b > 0) + (c > 0) + (d > 0)) : 0;
  return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
}

// ---------- flow accumulation (rivers) ----------
// priority-flood fill then D8 accumulation on the z11 grid
const filled = Float32Array.from(dem);
{
  const done = new Uint8Array(DW * DH);
  // simple binary heap
  const heap = []; const push = (v, i) => { heap.push([v, i]); let k = heap.length - 1; while (k) { const p = (k - 1) >> 1; if (heap[p][0] <= heap[k][0]) break; [heap[p], heap[k]] = [heap[k], heap[p]]; k = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let k = 0; for (;;) { const l = 2 * k + 1, r = l + 1; let m = k; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === k) break; [heap[m], heap[k]] = [heap[k], heap[m]]; k = m; } } return top; };
  for (let i = 0; i < DW * DH; i++) {
    if (!dem[i]) { done[i] = 1; continue; }
    const x = i % DW, y = (i / DW) | 0;
    let edge = x === 0 || y === 0 || x === DW - 1 || y === DH - 1;
    if (!edge) for (const o of [-1, 1, -DW, DW]) if (!dem[i + o]) edge = true;
    if (edge) { done[i] = 1; push(dem[i], i); }
  }
  while (heap.length) {
    const [v, i] = pop(); const x = i % DW;
    for (const o of [-1, 1, -DW, DW, -DW - 1, -DW + 1, DW - 1, DW + 1]) {
      const j = i + o; if (j < 0 || j >= DW * DH || done[j]) continue;
      const xj = j % DW; if (Math.abs(xj - x) > 1) continue;
      done[j] = 1; filled[j] = Math.max(dem[j], v + 0.01); push(filled[j], j);
    }
  }
}
const acc = new Float32Array(DW * DH);
{
  const order = [...Array(DW * DH).keys()].filter((i) => dem[i]).sort((a, b) => filled[b] - filled[a]);
  for (const i of order) acc[i] += 1;
  for (const i of order) {
    const x = i % DW; let best = -1, drop = 0;
    for (const o of [-1, 1, -DW, DW, -DW - 1, -DW + 1, DW - 1, DW + 1]) {
      const j = i + o; if (j < 0 || j >= DW * DH || !dem[j]) continue; if (Math.abs((j % DW) - x) > 1) continue;
      const d = (filled[i] - filled[j]) / (o === -1 || o === 1 || o === DW || o === -DW ? 1 : 1.414);
      if (d > drop) { drop = d; best = j; }
    }
    if (best >= 0) acc[best] += acc[i];
  }
}
const accAt = (px, py) => { const x = Math.round(px), y = Math.round(py); return x < 0 || y < 0 || x >= DW || y >= DH ? 0 : acc[y * DW + x]; };

// ---------- land cover (z12 imagery, normalised per national side) ----------
const img = await mosaic('imagery', 12);
const IW = img.W, IH = img.H;
const side = new Uint8Array(IW * IH); // 1 = baixa (ICGC), 2 = alta (IGN)
{
  const muni = JSON.parse(fs.readFileSync(`${ROOT}/data/municipalities.geojson`));
  const c = createCanvas(IW, IH), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, IW, IH);
  for (const f of muni.features) {
    g.fillStyle = f.properties.sector === 'baixa' ? '#010000' : '#020000';
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    g.beginPath();
    for (const poly of polys) for (const ring of poly) ring.forEach(([lng, lat], k) => { const [x, y] = merc(lng, lat, 12); const X = x - TX0 * 512, Y = y - TY0 * 512; k ? g.lineTo(X, Y) : g.moveTo(X, Y); });
    g.fill('evenodd');
  }
  const d = g.getImageData(0, 0, IW, IH).data;
  for (let i = 0; i < IW * IH; i++) side[i] = d[i * 4];
}
// per-side luminance percentiles
const lumArr = new Float32Array(IW * IH);
const stats = {};
for (const s of [1, 2]) {
  const L = [];
  for (let i = 0; i < IW * IH; i++) {
    if (img.data[i * 4 + 3] < 200) continue;
    const r = img.data[i * 4], gg = img.data[i * 4 + 1], b = img.data[i * 4 + 2];
    const l = 0.3 * r + 0.59 * gg + 0.11 * b; lumArr[i] = l;
    if (side[i] === s && (i % 7 === 0)) L.push(l);
  }
  L.sort((a, b) => a - b);
  stats[s] = { p: (q) => L[Math.floor(q * (L.length - 1))] };
}
// classes
const C = { NONE: 0, MEADOW: 1, FIELD: 2, FOREST: 3, ROCK: 4, ALPINE: 5, SNOW: 6, WATER: 7 };
const cover = new Uint8Array(IW * IH);
{
  const th = { 1: { forest: stats[1].p(0.34), bright: stats[1].p(0.86) }, 2: { forest: stats[2].p(0.30), bright: stats[2].p(0.86) } };
  // smoothed luminance (3x3 box) to reduce speckle
  const sm = new Float32Array(IW * IH);
  for (let y = 1; y < IH - 1; y++) for (let x = 1; x < IW - 1; x++) {
    let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += lumArr[(y + dy) * IW + x + dx]; sm[y * IW + x] = s / 9;
  }
  for (let y = 0; y < IH; y++) for (let x = 0; x < IW; x++) {
    const i = y * IW + x;
    if (img.data[i * 4 + 3] < 200) continue;
    const s = side[i] || 1;
    const px = x / 2, py = y / 2, h = demAt(px, py);
    if (!h) continue;
    const gx = (demAt(px + 1, py) - demAt(px - 1, py)) / 113, gy = (demAt(px, py + 1) - demAt(px, py - 1)) / 113;
    const slope = Math.hypot(gx, gy);
    const l = sm[i] || lumArr[i];
    const r = img.data[i * 4], gg = img.data[i * 4 + 1], b = img.data[i * 4 + 2];
    let c;
    if (l < th[s].forest && h < 2350) c = C.FOREST;
    else if (h > 2350 && (l > th[s].bright || slope > 0.75)) c = C.ROCK;
    else if (h > 2200) c = C.ALPINE;
    else if (h < 1350 && slope < 0.12 && (r > gg * 0.98 || l > th[s].bright * 0.9)) c = C.FIELD;
    else c = C.MEADOW;
    if (l < th[s].forest * 0.55 && slope < 0.05 && b >= r * 0.9) c = C.WATER; // dark flat → lake
    if (h > 2620 && (gy > -0.05 || h > 2780) && slope < 0.9) c = C.SNOW;
    cover[i] = c;
  }
}
const coverAt = (dpx, dpy) => { const x = Math.round(dpx * 2), y = Math.round(dpy * 2); return x < 0 || y < 0 || x >= IW || y >= IH ? 0 : cover[y * IW + x]; };

// ---------- places ----------
const places = JSON.parse(fs.readFileSync(`${ROOT}/data/places.geojson`)).features.map((f) => {
  const [lng, lat] = f.geometry.coordinates; const [px, py] = demPx(lng, lat);
  return { name: f.properties.name, kind: f.properties.kind, pr: f.properties.priority, alt: f.properties.altitude ?? Math.round(demAt(px, py) / 5) * 5, desc: f.properties.description, lng, lat };
});

// ---------- scenes ----------
// az0/fov in degrees (clockwise from north). bands: distances in metres.
const SCENES = [
  { id: 'plana', lng: 1.8061, lat: 42.3900, eye: 30, az0: 58, fov: 80, upTarget: 1.2, groundY: 0.3 },
  { id: 'cadi', lng: 1.7109, lat: 42.3176, eye: 25, az0: 22, fov: 86, upTarget: 1.2, groundY: 0.3 },
  { id: 'tren', lng: 1.9945, lat: 42.5095, eye: 30, az0: 110, fov: 80, upTarget: 1.2, groundY: 0.3 },
  { id: 'festa', lng: 1.7745, lat: 42.3702, eye: 15, az0: 128, fov: 86, upTarget: 1.2, groundY: 0.32 },
  { id: 'llivia', lng: 1.9267, lat: 42.4786, eye: 30, az0: 95, fov: 80, upTarget: 1.38, groundY: 0.3 },
];
const BANDS = [[500, 1800], [1800, 5000], [5000, 12000], [12000, 60000]];
const COLS = 1024;           // label-map width = picture width
const PIC_W = 2.4;           // picture-plane width (stage units)
const PX = COLS / PIC_W;     // label-map pixels per stage unit
const R_EARTH = 6371000;
const mPerDeg = (lat) => [111320 * Math.cos((lat * Math.PI) / 180), 110574];

const meta = { picW: PIC_W, cols: COLS, scenes: [] };
for (const S of SCENES) {
  const [kx, ky] = mPerDeg(S.lat);
  const [vpx, vpy] = demPx(S.lng, S.lat);
  const eyeH = demAt(vpx, vpy) + S.eye;
  const fovR = (S.fov * Math.PI) / 180;
  const sun = [Math.sin(((S.az0 - 150) * Math.PI) / 180), Math.cos(((S.az0 - 150) * Math.PI) / 180), 0.9]; // sun roughly behind-left of viewer, high
  { const l = Math.hypot(...sun); sun.forEach((v, k) => (sun[k] = v / l)); }
  // pass 1: per column, per band max elevation angle (to fit vertical mapping)
  const samples = []; // per column: list of {d, a, h, px, py}
  let aMax = 0.01, aMin = -0.01;
  for (let c = 0; c < COLS; c++) {
    const az = ((S.az0 + ((c + 0.5) / COLS - 0.5) * S.fov) * Math.PI) / 180;
    const sx = Math.sin(az), sy = Math.cos(az);
    const col = [];
    for (let d = BANDS[0][0]; d < BANDS[3][1]; d *= 1.0035) {
      const lng = S.lng + (sx * d) / kx, lat = S.lat + (sy * d) / ky;
      const [px, py] = demPx(lng, lat); const h = demAt(px, py);
      if (!h) continue;
      const a = Math.atan2(h - eyeH - (d * d * 0.87) / (2 * R_EARTH), d);
      col.push(d, a, h, px, py);
      if (d > 1000 && a > aMax) aMax = a;
      if (d < 700 && a < aMin) aMin = a;
    }
    samples.push(col);
  }
  // vertical mapping: picture y = yH + f(a); a>0 scaled by exUp, a<0 by exDn
  // fit: aMax → upTarget; near ground (aMin) → groundY; horizon yH chosen so plain reads well
  const radPerUnit = fovR / PIC_W; // horizontal radians per unit
  let exUp = Math.min(4.2, Math.max(2.2, (S.upTarget - 0.62) * radPerUnit / aMax));
  const yH = Math.min(1.0, Math.max(0.5, S.upTarget - (aMax * exUp) / radPerUnit));
  exUp = (S.upTarget - yH) * radPerUnit / aMax;
  const exDn = (yH - S.groundY) * radPerUnit / -aMin;
  const fy = (a) => yH + (a >= 0 ? a * exUp : a * exDn) / radPerUnit;
  S.exUp = +exUp.toFixed(2); S.exDn = +exDn.toFixed(2);
  const ROWS = Math.ceil((S.upTarget + 0.08) * PX);
  const bandsOut = [];
  for (let b = 0; b < BANDS.length; b++) {
    const [dn, df] = BANDS[b];
    const lab = new Uint8Array(COLS * ROWS * 4);
    const top = new Float32Array(COLS).fill(-1);
    for (let c = 0; c < COLS; c++) {
      const col = samples[c];
      let ymax = -1e9, prevY = -1e9, first = true;
      for (let k = 0; k < col.length; k += 5) {
        const d = col[k]; if (d < dn || d >= df) continue;
        const a = col[k + 1], h = col[k + 2], px = col[k + 3], py = col[k + 4];
        const y = fy(a) * PX;
        if (y > ymax) {
          // inner ridge: this sample was hidden behind a nearer crest of the same band and now emerges
          const emerge = !first && prevY < ymax - 1.5;
          const gx = (demAt(px + 1, py) - demAt(px - 1, py)) / 113, gy = (demAt(px, py + 1) - demAt(px, py - 1)) / 113;
          const n = [-gx, gy, 1]; const nl = Math.hypot(...n);
          const shade = Math.max(0, (n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]) / nl);
          let cls = coverAt(px, py) || C.MEADOW;
          if (accAt(px, py) > 2600 && h < 1500) cls = C.WATER;
          const y0 = Math.max(0, Math.ceil(first ? 0 : ymax)), y1 = Math.min(ROWS - 1, Math.floor(y));
          for (let yy = y0; yy <= y1; yy++) {
            const o = ((ROWS - 1 - yy) * COLS + c) * 4;
            lab[o] = cls; lab[o + 1] = Math.round(shade * 15) * 17; lab[o + 2] = Math.round(((d - dn) / (df - dn)) * 15) * 17; lab[o + 3] = 255;
          }
          if (emerge && ymax > 0 && ymax < ROWS) { const o = ((ROWS - 1 - Math.floor(ymax)) * COLS + c) * 4; lab[o] |= 0x80; }
          ymax = y; first = false;
        }
        prevY = y;
      }
      top[c] = ymax > -1e8 ? ymax / PX : -1;
    }
    const file = `${S.id}_${b}.webp`;
    await sharp(Buffer.from(lab), { raw: { width: COLS, height: ROWS, channels: 4 } }).webp({ lossless: true, effort: 6 }).toFile(path.join(OUT, file));
    bandsOut.push({ near: dn, far: df, img: file });
  }
  // villages: projected positions
  const pls = [];
  for (const p of places) {
    const dx = (p.lng - S.lng) * kx, dy = (p.lat - S.lat) * ky, d = Math.hypot(dx, dy);
    let az = (Math.atan2(dx, dy) * 180) / Math.PI; let rel = az - S.az0; rel = ((rel + 540) % 360) - 180;
    if (Math.abs(rel) > S.fov / 2 - 2 || d < 250 || d > 40000) continue;
    const [px, py] = demPx(p.lng, p.lat); const h = demAt(px, py); if (!h) continue;
    const a = Math.atan2(h - eyeH - (d * d * 0.87) / (2 * R_EARTH), d);
    const band = BANDS.findIndex(([n, f]) => d >= n && d < f);
    const c = Math.max(0, Math.min(COLS - 1, Math.round((rel / S.fov + 0.5) * COLS - 0.5)));
    let occ = -1e9; const col = samples[c];
    for (let k = 0; k < col.length; k += 5) if (col[k] < d - 250 && col[k + 1] > occ) occ = col[k + 1];
    const vis = a >= occ - 0.0015;
    pls.push({ name: p.name, pr: p.pr, kind: p.kind, d: Math.round(d), band, vis, x: +(((rel / S.fov) * PIC_W)).toFixed(4), y: +fy(a).toFixed(4), occ: +fy(Math.max(occ, -0.6)).toFixed(4) });
  }
  meta.scenes.push({ id: S.id, view: { lng: S.lng, lat: S.lat, eyeH: Math.round(eyeH), az0: S.az0, fov: S.fov }, rows: ROWS, yH, bands: bandsOut, places: pls });
  console.log(S.id, 'eye', Math.round(eyeH), 'aMax°', (aMax * 57.3).toFixed(2), 'aMin°', (aMin * 57.3).toFixed(2), 'ex', S.exUp, S.exDn, 'places', pls.length);

  if (DEBUG) {
    const W = COLS, H = ROWS; const c = createCanvas(W, H), g = c.getContext('2d');
    g.fillStyle = '#9cc8f0'; g.fillRect(0, 0, W, H);
    const pal = [[0, 0, 0], [120, 190, 90], [210, 200, 110], [40, 100, 70], [160, 150, 140], [150, 180, 100], [250, 250, 255], [70, 130, 210]];
    const out = g.getImageData(0, 0, W, H);
    for (let b = 3; b >= 0; b--) {
      const buf = await sharp(path.join(OUT, `${S.id}_${b}.webp`)).ensureAlpha().raw().toBuffer();
      for (let i = 0; i < W * H; i++) {
        if (!buf[i * 4 + 3]) continue;
        const cl = buf[i * 4] & 15, e = buf[i * 4] & 0x80, sh = buf[i * 4 + 1] / 255;
        const fog = b * 0.18;
        for (let k = 0; k < 3; k++) out.data[i * 4 + k] = e ? 30 : (pal[cl][k] * (0.55 + 0.6 * sh)) * (1 - fog) + 200 * fog;
      }
    }
    g.putImageData(out, 0, 0);
    g.fillStyle = '#000'; g.font = '12px sans-serif';
    for (const p of pls) { const X = (p.x / PIC_W + 0.5) * W, Y = H - p.y * PX; g.fillRect(X - 2, Y - 2, 4, 4); if (p.pr >= 2) g.fillText(`${p.name} ${p.band}`, X + 3, Y - 3); }
    fs.writeFileSync(path.join(DEBUG, `dbg_${S.id}.png`), c.toBuffer('image/png'));
  }
}
// assign every priority>=2 place to the one scene where it reads best; priority-1 visible ones become minor signs
{
  const best = {};
  for (const sc of meta.scenes) for (const p of sc.places) {
    if (p.pr < 2) continue;
    const sco = (p.vis ? 3 : 0) + (p.d > 1200 && p.d < 14000 ? 2 : p.d < 26000 ? 1 : 0) + (1 - Math.abs(p.x) / 1.0) + (p.band >= 0 && p.band <= 2 ? 0.5 : 0);
    if (!best[p.name] || best[p.name].sco < sco) best[p.name] = { sco, id: sc.id };
  }
  for (const sc of meta.scenes) {
    for (const p of sc.places) { p.sign = p.pr >= 2 && best[p.name].id === sc.id; p.minor = !p.sign && p.pr < 2 && p.vis && p.d < 9000 && Math.abs(p.x) < 0.95; }
    sc.places = sc.places.filter((p) => p.sign || p.minor || (p.vis && p.d < 20000));
    console.log(sc.id, 'signs:', sc.places.filter((p) => p.sign).map((p) => p.name + (p.vis ? '' : '*')).join(', '), '| minor', sc.places.filter((p) => p.minor).length);
  }
}
// places table for the cards (priority >= 1 inside some scene)
const used = new Set(meta.scenes.flatMap((s) => s.places.map((p) => p.name)));
meta.placeInfo = Object.fromEntries(places.filter((p) => used.has(p.name)).map((p) => [p.name, { alt: p.alt, desc: p.desc, kind: p.kind }]));
fs.writeFileSync(path.join(OUT, 'scenes.json'), JSON.stringify(meta));
if (DEBUG) {
  // cover map debug
  const c = createCanvas(IW / 2, IH / 2), g = c.getContext('2d'); const o = g.createImageData(IW / 2, IH / 2);
  const pal = [[128, 128, 128], [120, 190, 90], [210, 200, 110], [40, 100, 70], [160, 150, 140], [150, 180, 100], [250, 250, 255], [70, 130, 210]];
  for (let y = 0; y < IH / 2; y++) for (let x = 0; x < IW / 2; x++) { const cl = cover[y * 2 * IW + x * 2]; const i = (y * IW / 2 + x) * 4; o.data.set([...pal[cl], 255], i); if (acc[y * DW + x] > 2600) o.data.set([0, 0, 255, 255], i); }
  g.putImageData(o, 0, 0); fs.writeFileSync(path.join(DEBUG, 'cover.png'), c.toBuffer('image/png'));
}
