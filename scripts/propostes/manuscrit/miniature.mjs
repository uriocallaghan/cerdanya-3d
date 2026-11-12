// The miniature: the Cerdanya in summer, painted like a 15th-century calendar picture.
// Data-driven: an oblique "bird's-eye" raster of the z11 DEM decides where every pixel of ground
// is; the orthophoto only says forest / open land; rivers come from flow accumulation.
import { createCanvas, Path2D } from '@napi-rs/canvas';
import { Layers } from './layers.mjs';
import { makeView, rasterTerrain, sampleH } from './terrain.mjs';
import { findLakes } from './lakes.mjs';
import { lonLatToDem } from './data.mjs';
import { rng, fbm, vnoise, clamp, lerp, smooth, hex, mix3, rgb } from './noise.mjs';

const C = Object.fromEntries(Object.entries({
  meadowLit: '#c4dc72', meadow: '#94c75c', meadowMid: '#62ad58', meadowSh: '#3d8458', meadowDeep: '#2d6a55',
  highLit: '#c9d37a', high: '#9fbd66', highSh: '#5f8a66',
  forest: '#2f6b4f', forestSh: '#1d4c4a',
  rockLit: '#f3e2cd', rock: '#d0af9c', rockSh: '#96819c', rockDeep: '#5f5478',
  snow: '#fdfcf7', snowSh: '#b3c3ea',
  wheat: '#e3b947', wheat2: '#d5a43a', stubble: '#ecdca0', green: '#a3cd5c', hay: '#c9d26c', plough: '#b88a5e', flax: '#8fb2d8',
  water: '#2c5bc4', waterLit: '#6d9ce6', haze: '#a8c0ec', hazeFar: '#9fb6e6',
  skyTop: '#16297f', skyMid: '#2a55bb', skyLow: '#6d9de2', skyHor: '#d6e6f4',
  bark: '#6b4a32', firDark: '#1b4d45', fir: '#2c6a50', firLit: '#4f8f5a', firHi: '#9cc77a',
  wall: '#f1e4c6', wallSh: '#c3ae8e', wallDeep: '#9a8a8c', roof: '#d8462c', roofSh: '#a52e25', roofLit: '#ec6a44',
  ink: '#2b1d14', lead: '#fffdf4',
}).map(([k, v]) => [k, hex(v)]));

export function paintMiniature(T, places, o) {
  const { MW, MH } = o;
  const R0 = rng(1177);
  const L = new Layers(MW, MH);
  const A = L.A;
  const view = makeView({ mpp: T.mpp, ...o.view });
  const ras = rasterTerrain(T, view, MW, MH);
  const fmin = view.fmin, fmax = view.fmax;
  const cb = Math.cos(view.beta), sb = Math.sin(view.beta);
  const { lake } = findLakes(T, []);

  // ------------------------------------------------------------------ sky
  let horizonMin = MH;
  for (let X = 0; X < MW; X++) horizonMin = Math.min(horizonMin, ras.horizon[X]);
  paintSky(L, MW, MH, ras, R0, o);

  // ------------------------------------------------------------------ ground, per pixel
  const tc = createCanvas(MW, MH), tx = tc.getContext('2d');
  const id = tx.createImageData(MW, MH), d = id.data;
  const fieldAt = makeFields(T);
  const Lu = -0.62, Lf = -0.28, Lz = 0.73;
  const N = MW * MH;
  const info = { lit: new Float32Array(N), cls: new Uint8Array(N) }; // cls: 0 sky,1 meadow,2 field,3 forest,4 rock,5 snow,6 water
  for (let y = 0; y < MH; y++) for (let X = 0; X < MW; X++) {
    const k = y * MW + X, gx = ras.gx[k];
    if (Number.isNaN(gx)) continue;
    const gy = ras.gy[k], hm = ras.h[k], f = ras.f[k];
    const e1 = 1.2;
    const dhx = (sampleH(T.h, gx + e1, gy) - sampleH(T.h, gx - e1, gy)) / (2 * e1 * T.mpp);
    const dhy = (sampleH(T.h, gx, gy + e1) - sampleH(T.h, gx, gy - e1)) / (2 * e1 * T.mpp);
    const dhe = dhx, dhn = -dhy;
    const slope = Math.hypot(dhe, dhn);
    const du = dhe * cb - dhn * sb, df = dhe * sb + dhn * cb;
    const ex = 2.6;
    let nx = -du * ex, ny = -df * ex, nz = 1; const nl = Math.hypot(nx, ny, nz); nx /= nl; ny /= nl; nz /= nl;
    const lam = nx * Lu + ny * Lf + nz * Lz;
    let lit = clamp(lam * 1.05 + 0.08);
    // painterly posterisation: layered tones with soft edges
    const q = Math.floor(lit * 4.5) / 4.5, qf = lit * 4.5 - Math.floor(lit * 4.5);
    lit = lerp(lit, q + smooth(0.75, 1, qf) / 4.5, 0.72);
    info.lit[k] = lit;
    const ix = (gy * 2) | 0, iy = (gx * 2) | 0;
    let fo = T.cls.forest[clamp(ix, 0, T.cls.IH - 1) * T.cls.IW + clamp(iy, 0, T.cls.IW - 1)];
    if (fo < 0) fo = 0;
    const nn = fbm(gx / 9, gy / 9, 3, 5), nf = vnoise(gx * 1.3, gy * 1.3, 9);
    const inside = T.inside[(gy | 0) * T.W + (gx | 0)];
    // classes
    const rockiness = clamp(smooth(2150, 2500, hm + (nn - 0.5) * 260) * 0.85 + smooth(0.62, 1.05, slope + (nn - 0.5) * 0.25));
    const snow = smooth(2470, 2600, hm + (nn - 0.5) * 260 + (ny > 0 ? 60 : -40) + (nf - 0.5) * 80);
    let col;
    let cls = 1;
    const water = lake[(gy | 0) * T.W + (gx | 0)] && inside;
    if (water) {
      col = mix3(C.water, C.waterLit, 0.25 + 0.35 * Math.sin(gy * 2.2 + gx * 0.4) ** 8); cls = 6;
    } else if (snow > 0.5) {
      col = mix3(C.snowSh, C.snow, smooth(0.3, 0.75, lit)); cls = 5;
    } else if (rockiness > 0.5) {
      // stylised rock ledges: elevation bands, each face lit on top, dark at its foot
      const far0 = smooth(fmin, fmax, f);
      const band = (hm + (nn - 0.5) * 90) / (70 + far0 * 50);
      const fr = band - Math.floor(band);
      let t = lit * 0.75 + fr * 0.45 - 0.1;
      if (fr > 0.9 && lit > 0.35) t = 1.15;
      if (fr < 0.07) t = Math.min(t, 0.12);
      t = clamp(t);
      col = t < 0.33 ? mix3(C.rockDeep, C.rockSh, t / 0.33) : t < 0.7 ? mix3(C.rockSh, C.rock, (t - 0.33) / 0.37) : mix3(C.rock, C.rockLit, (t - 0.7) / 0.3);
      if (snow > 0.2) col = mix3(col, C.snow, (snow - 0.2) * 1.4 * (fr > 0.45 ? 1 : 0.4));
      cls = 4;
    } else {
      const fld = inside && hm < 1290 && slope < 0.11 && fo < 0.4 ? fieldAt(gx, gy, hm) : null;
      if (fld) {
        col = fld.col; cls = 2;
        col = mix3(col, [col[0] * 0.78, col[1] * 0.86, col[2] * 0.98], (1 - lit) * 0.9);
        col = mix3(col, [255, 250, 225], Math.max(0, lit - 0.75) * 0.6);
      } else {
        const hi = smooth(1650, 2100, hm);
        const lt = mix3(C.meadowLit, C.highLit, hi), md = mix3(C.meadow, C.high, hi), sh = mix3(C.meadowSh, C.highSh, hi);
        const t = clamp(lit + (nn - 0.5) * 0.28);
        col = t < 0.45 ? mix3(C.meadowDeep, sh, t / 0.45) : t < 0.75 ? mix3(sh, md, (t - 0.45) / 0.3) : mix3(md, lt, (t - 0.75) / 0.25);
        if (fo > 0.18) { const ft = smooth(0.18, 0.5, fo); col = mix3(col, mix3(C.forestSh, C.forest, lit), ft * 0.9); cls = ft > 0.5 ? 3 : 1; }
      }
      if (rockiness > 0.25) col = mix3(col, mix3(C.rockSh, C.rock, lit), (rockiness - 0.25) * 1.6);
    }
    // aerial perspective (bluer, paler far away) — the Limbourg way
    const far = smooth(fmin + (fmax - fmin) * 0.35, fmax, f);
    const alt = smooth(1500, 2900, hm) * far;
    col = mix3(col, C.haze, far * 0.5 + alt * 0.16);
    // outside the territory: a touch more distant, dreamy
    if (!inside) col = mix3(col, C.hazeFar, 0.12);
    // pigment grain
    const gr = (vnoise(X * 0.9, y * 0.9, 3) - 0.5) * 6 + (Math.random() - 0.5) * 3;
    const i = k * 4;
    d[i] = clamp(col[0] + gr, 0, 255); d[i + 1] = clamp(col[1] + gr, 0, 255); d[i + 2] = clamp(col[2] + gr * 0.8, 0, 255); d[i + 3] = 255;
    info.cls[k] = cls;
  }
  // soften the silhouette edge (one px feather) so the ground sits in the sky like paint
  tx.putImageData(id, 0, 0);
  A.drawImage(tc, 0, 0);
  // the ground covers the gold of the sky
  L.G.save(); L.G.globalCompositeOperation = 'destination-out'; L.G.drawImage(tc, 0, 0); L.G.restore();
  L.S.save(); L.S.globalCompositeOperation = 'destination-out'; L.S.drawImage(tc, 0, 0); L.S.restore();

  // dark outline along ridgelines (miniaturists outline the hills)
  outlineRidges(A, ras, MW, MH);
  hatchShadows(A, ras, info, MW, MH, R0);

  // ------------------------------------------------------------------ water
  drawRivers(L, T, view, ras, MW, MH);
  drawLakeRims(A, ras, lake, T, MW, MH);

  // ------------------------------------------------------------------ objects, far → near
  const vis = (gx, gy) => {
    const hm = sampleH(T.h, gx, gy); const [X, Y] = view.screen(gx, gy, hm);
    const xi = Math.round(X), yi = Math.round(Y) - 1;
    if (xi < 0 || yi < 0 || xi >= MW || yi >= MH) return null;
    const [, f] = view.uf(gx, gy);
    const kf = ras.f[yi * MW + xi];
    if (Number.isNaN(ras.gx[yi * MW + xi]) || Math.abs(kf - f) > 5) return null;
    return { X, Y, f, hm };
  };
  const objs = [];
  const depthScale = (f) => lerp(1.12, 0.62, smooth(fmin, fmax, f));
  // trees, sampled on screen
  const step = 8.4;
  for (let y = 4; y < MH; y += step * 0.62) for (let X0 = 2; X0 < MW; X0 += step) {
    const X = X0 + (R0() - 0.5) * step, yy = y + (R0() - 0.5) * step * 0.6;
    const xi = X | 0, yi = yy | 0; if (xi < 0 || xi >= MW || yi >= MH) continue;
    const k = yi * MW + xi; if (Number.isNaN(ras.gx[k])) continue;
    const gx = ras.gx[k], gy = ras.gy[k], hm = ras.h[k];
    let fo = T.cls.forest[clamp((gy * 2) | 0, 0, T.cls.IH - 1) * T.cls.IW + clamp((gx * 2) | 0, 0, T.cls.IW - 1)];
    if (fo < 0) fo = 0;
    const c = info.cls[k];
    if (c === 4 || c === 5 || c === 6) continue;
    if (hm > 2350) continue;
    const pr = smooth(0.2, 0.55, fo) * (1 - smooth(2150, 2350, hm));
    const lone = c === 1 && R0() < 0.012; // scattered single trees in the meadows
    if (R0() > pr && !lone) continue;
    const f = ras.f[k];
    const sc = depthScale(f) * (0.85 + R0() * 0.35);
    const kind = hm > 1350 || R0() < 0.25 ? (R0() < 0.7 ? 'fir' : 'pine') : (R0() < 0.6 ? 'round' : 'fir');
    objs.push({ f, X, Y: yy + 1, kind, sc, lit: info.lit[k], far: smooth(fmin + (fmax - fmin) * 0.3, fmax, f), r: R0() });
  }
  // hedgerow trees and poplars along the rivers on the plain
  for (const p of riverTrees(T, view, ras, MW, MH, R0)) objs.push({ ...p, kind: 'poplar', sc: depthScale(p.f) * (0.9 + R0() * 0.3), lit: 0.7, far: smooth(fmin + (fmax - fmin) * 0.3, fmax, p.f), r: R0() });

  // villages
  const anchors = [];
  for (const p of places) {
    const v = vis(p.dx, p.dy);
    const hm = sampleH(T.h, p.dx, p.dy);
    const [X, Y] = view.screen(p.dx, p.dy, hm);
    const [, f] = view.uf(p.dx, p.dy);
    anchors.push({ name: p.name, priority: p.priority, kind: p.kind, X, Y, f, visible: !!v, alt: p.altitude ?? Math.round(hm / 5) * 5, description: p.description || '', municipality: p.municipality || '' });
    if (!v) continue;
    objs.push({ f: f + 0.5, X, Y, kind: 'village', p, sc: depthScale(f), far: smooth(fmin + (fmax - fmin) * 0.3, fmax, f), r: R0() });
  }
  // summer labours, flocks, herds — placed with the land classes
  for (const lab of labours(T, view, ras, info, places, MW, MH, R0)) objs.push({ ...lab, sc: depthScale(lab.f) * (lab.sc || 1), far: smooth(fmin + (fmax - fmin) * 0.3, fmax, lab.f) });

  objs.sort((a, b) => b.f - a.f || a.Y - b.Y);
  // remove trees inside villages
  const villages = objs.filter((o) => o.kind === 'village');
  const clear = (o) => villages.some((v) => Math.abs(v.X - o.X) < 30 * v.sc * (v.p.priority >= 3 ? 2.2 : 1) && o.Y < v.Y + 8 && o.Y > v.Y - 30);
  for (const ob of objs) {
    if ((ob.kind === 'fir' || ob.kind === 'pine' || ob.kind === 'round') && clear(ob)) continue;
    drawObject(L, ob, R0);
  }

  // final: miniature varnish-like unity — a faint warm glaze over the ground
  return { L, anchors, view, horizonMin };
}

// ---------------------------------------------------------------------------------------------
function paintSky(L, MW, MH, ras, R, o) {
  const A = L.A;
  let hmin = MH; for (let X = 0; X < MW; X++) hmin = Math.min(hmin, ras.horizon[X]);
  const g = A.createLinearGradient(0, 0, 0, hmin + 160);
  g.addColorStop(0, rgb(C.skyTop)); g.addColorStop(0.28, rgb(C.skyMid)); g.addColorStop(0.7, rgb(C.skyLow)); g.addColorStop(1, rgb(C.skyHor));
  A.fillStyle = g; A.fillRect(0, 0, MW, MH);
  // ultramarine grain: lapis particles
  const id = A.getImageData(0, 0, MW, Math.min(MH, hmin + 200)), d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 16, sp = Math.random() < 0.012 ? -28 : 0;
    d[i] += n * 0.6 + sp; d[i + 1] += n * 0.7 + sp; d[i + 2] += n + sp * 0.6;
  }
  A.putImageData(id, 0, 0);
  // gold stars in the upper heavens
  const starTop = hmin * 0.5;
  for (let i = 0; i < 46; i++) {
    const x = 30 + R() * (MW - 60), y = 20 + Math.pow(R(), 1.4) * starTop;
    if (Math.hypot(x - o.sun[0], y - o.sun[1]) < o.sun[2] * 2.4) continue;
    star(L, x, y, 5 + R() * 6, R() * Math.PI);
  }
  sun(L, ...o.sun);
  // towering cumulus behind the mountains
  for (const cl of o.clouds) cloud(L, cl, R);
}

function star(L, x, y, r, rot) {
  const p = new Path2D();
  for (let i = 0; i < 16; i++) {
    const a = rot + (i * Math.PI) / 8, rr = i % 2 ? r * 0.38 : i % 4 ? r * 0.72 : r;
    i ? p.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : p.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
  }
  p.closePath();
  L.gold(p);
  L.punch(x, y, r * 0.22, 0.6);
}

function sun(L, x, y, r) {
  // rays: alternating straight and flame-like, all raised gold
  const rays = new Path2D();
  const n = 24;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, a0 = a - Math.PI / n * 0.55, a1 = a + Math.PI / n * 0.55;
    const len = i % 2 ? r * 1.75 : r * 2.3;
    if (i % 2) {
      rays.moveTo(x + Math.cos(a0) * r * 0.95, y + Math.sin(a0) * r * 0.95);
      rays.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
      rays.lineTo(x + Math.cos(a1) * r * 0.95, y + Math.sin(a1) * r * 0.95);
    } else {
      // flame ray: wavy
      const pts = [];
      for (let t = 0; t <= 1.0001; t += 0.1) {
        const rr = r * 0.95 + (len - r * 0.95) * t, w = (1 - t) * 0.12 + 0.012;
        pts.push([a + Math.sin(t * Math.PI * 2.2) * 0.06 * t, rr, w]);
      }
      pts.forEach(([aa, rr, w], k) => { const xx = x + Math.cos(aa - w) * rr, yy = y + Math.sin(aa - w) * rr; k ? rays.lineTo(xx, yy) : rays.moveTo(xx, yy); });
      for (let k = pts.length - 1; k >= 0; k--) { const [aa, rr, w] = pts[k]; rays.lineTo(x + Math.cos(aa + w) * rr, y + Math.sin(aa + w) * rr); }
    }
    rays.closePath();
  }
  L.gold(rays);
  const disc = new Path2D(); disc.arc(x, y, r, 0, Math.PI * 2);
  L.gold(disc);
  // tooling: concentric rings of punches and an incised circle
  for (const [rr, cnt, pr] of [[r * 0.84, 34, 2.4], [r * 0.6, 22, 2.2], [r * 0.36, 12, 2.0]]) for (let i = 0; i < cnt; i++) { const a = (i / cnt) * Math.PI * 2; L.punch(x + Math.cos(a) * rr, y + Math.sin(a) * rr, pr, 0.9); }
  const ring = new Path2D(); ring.arc(x, y, r * 0.96, 0, Math.PI * 2); L.incise(ring, 1.6, 0.7);
  L.punch(x, y, 5, 0.8);
  // rays incised down their middle
  const mid = new Path2D();
  for (let i = 1; i < n; i += 2) { const a = (i / n) * Math.PI * 2; mid.moveTo(x + Math.cos(a) * r * 1.08, y + Math.sin(a) * r * 1.08); mid.lineTo(x + Math.cos(a) * r * 1.6, y + Math.sin(a) * r * 1.6); }
  L.incise(mid, 1.2, 0.6);
}

function cloud(L, cl, R) {
  const A = L.A;
  const { x, y, w, h } = cl;
  // lobes: a towering stack, wider at the base, cauliflower top
  const lobes = [];
  const rows = 5;
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1);
    const rowW = w * (1 - t * 0.6) * (0.9 + R() * 0.2);
    const cy = y - t * h * 0.82;
    const n = Math.max(2, Math.round(rowW / (h * 0.22)));
    for (let i = 0; i < n; i++) {
      const cx = x - rowW / 2 + (rowW * (i + 0.5)) / n + (R() - 0.5) * 14 + Math.sin(t * 3 + x) * w * 0.05;
      const rr = h * (0.15 + R() * 0.07) * (1 - t * 0.2);
      lobes.push([cx, cy + (R() - 0.5) * 12, rr]);
    }
  }
  const shape = (grow) => {
    const p = new Path2D();
    for (const [cx, cy, rr] of lobes) { p.moveTo(cx + rr + grow, cy); p.arc(cx, cy, rr + grow, 0, Math.PI * 2); }
    p.rect(x - w * 0.5 - grow, y - h * 0.06 - grow, w + grow * 2, h * 0.1 + grow * 2);
    return p;
  };
  const p = shape(0), outer = shape(1.6);
  L.cover(outer);
  // silhouette line: the slightly grown shape in a fine blue, then the cloud over it
  A.fillStyle = 'rgba(78,88,170,0.8)'; A.fill(outer);
  A.save();
  A.clip(p);
  const g = A.createLinearGradient(0, y - h * 1.05, 0, y + h * 0.05);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#fbfaff'); g.addColorStop(0.78, '#dcd8f2'); g.addColorStop(1, '#aba8dc');
  A.fillStyle = g; A.fillRect(x - w, y - h * 1.3, w * 2, h * 1.5);
  // modelling: lilac shadow under each lobe (stronger low in the cloud), lead-white light on top-left
  for (const [cx, cy, rr] of lobes) {
    const low = clamp((cy - (y - h)) / h);
    const sh = A.createRadialGradient(cx + rr * 0.35, cy + rr * 0.75, rr * 0.2, cx + rr * 0.25, cy + rr * 0.6, rr * 1.1);
    sh.addColorStop(0, `rgba(140,132,205,${0.15 + low * 0.45})`); sh.addColorStop(1, 'rgba(140,132,205,0)');
    A.fillStyle = sh; A.beginPath(); A.arc(cx, cy, rr * 1.2, 0, Math.PI * 2); A.fill();
  }
  for (const [cx, cy, rr] of lobes) {
    const hl = A.createRadialGradient(cx - rr * 0.3, cy - rr * 0.45, 0, cx - rr * 0.3, cy - rr * 0.45, rr * 0.75);
    hl.addColorStop(0, 'rgba(255,255,255,1)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
    A.fillStyle = hl; A.beginPath(); A.arc(cx, cy, rr, 0, Math.PI * 2); A.fill();
  }
  // a few fine inner contour lines, the miniaturist's way of drawing billows
  A.strokeStyle = 'rgba(120,115,190,0.45)'; A.lineWidth = 1;
  for (let i = 0; i < lobes.length; i++) {
    const [cx, cy, rr] = lobes[i]; const low = (cy - (y - h)) / h;
    if (low < 0.35 || R() < 0.4) continue;
    A.beginPath(); A.arc(cx, cy, rr * 0.92, Math.PI * 0.05, Math.PI * 0.75); A.stroke();
  }
  A.restore();
}

// ---------------------------------------------------------------------------------------------
function makeFields(T) {
  const crops = [['wheat', 0.36], ['wheat2', 0.18], ['stubble', 0.14], ['green', 0.1], ['hay', 0.12], ['plough', 0.04], ['flax', 0.03], ['meadow', 0.03]];
  const pick = (u) => { let s = 0; for (const [k, w] of crops) { s += w; if (u < s) return k; } return 'wheat'; };
  const H = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
  return (gx, gy) => {
    const B = 32;
    const bx = Math.floor(gx / B + vnoise(gx / 20, gy / 20, 4) * 0.6), by = Math.floor(gy / B + vnoise(gx / 20, gy / 20, 8) * 0.6);
    const th = (H(bx, by) - 0.5) * 2.4;
    const c = Math.cos(th), s = Math.sin(th);
    const a = gx * c + gy * s, b = -gx * s + gy * c;
    const sw = 3.4 + H(bx + 3, by) * 2.6, sl = 9 + H(bx, by + 5) * 7;
    const ia = Math.floor(a / sw), ib = Math.floor(b / sl + (ia % 2) * 0.5);
    const fa = a / sw - ia, fb = b / sl + (ia % 2) * 0.5 - ib;
    const u = H(ia + bx * 31, ib + by * 17);
    const kind = pick(u);
    let col = kind === 'meadow' ? C.meadow : C[kind];
    // furrows / windrows inside each field
    const fr = (a / sw) * (kind === 'plough' ? 9 : 6);
    const lineT = Math.abs((fr % 1) - 0.5);
    if (kind === 'wheat' || kind === 'wheat2') col = mix3(col, [190, 140, 50], lineT < 0.08 ? 0.35 : 0);
    else if (kind === 'plough') col = mix3(col, [120, 80, 55], lineT < 0.18 ? 0.5 : 0);
    else if (kind === 'hay' || kind === 'stubble') col = mix3(col, [150, 170, 70], lineT < 0.1 ? 0.35 : 0);
    // hedge-lines between fields: thin dark green edge
    const edge = Math.min(fa, 1 - fa) * sw, edgeB = Math.min(fb, 1 - fb) * sl;
    if (edge < 0.32 || edgeB < 0.32) col = mix3(col, [70, 120, 70], 0.55);
    return { col, kind };
  };
}

function outlineRidges(A, ras, MW, MH) {
  // where the depth jumps (a near ridge in front of far ground) draw a fine dark line
  const id = A.getImageData(0, 0, MW, MH), d = id.data;
  for (let y = 1; y < MH; y++) for (let X = 0; X < MW; X++) {
    const k = y * MW + X, ku = k - MW;
    const a = ras.f[k], b = ras.f[ku];
    const skyAbove = Number.isNaN(ras.gx[ku]) && !Number.isNaN(ras.gx[k]);
    if (skyAbove || (!Number.isNaN(ras.gx[k]) && b - a > 6)) {
      const i = k * 4, t = skyAbove ? 0.45 : 0.55;
      d[i] = d[i] * (1 - t) + 60 * t; d[i + 1] = d[i + 1] * (1 - t) + 66 * t; d[i + 2] = d[i + 2] * (1 - t) + 96 * t;
      // a lead-white rim just below on the lit crest
      if (y + 1 < MH) { const j = i + MW * 4; d[j] = d[j] * 0.7 + 255 * 0.3; d[j + 1] = d[j + 1] * 0.7 + 250 * 0.3; d[j + 2] = d[j + 2] * 0.7 + 235 * 0.3; }
    }
  }
  A.putImageData(id, 0, 0);
}

function hatchShadows(A, ras, info, MW, MH, R) {
  // fine diagonal hatching in the shadowed slopes (meadow and rock), like a miniaturist's brush
  A.save();
  A.lineWidth = 0.8;
  for (let y = 2; y < MH; y += 3) for (let X = (y * 7) % 5; X < MW; X += 5) {
    const k = y * MW + X; const c = info.cls[k];
    if (!(c === 1 || c === 4 || c === 3) || info.lit[k] > 0.36) continue;
    if (R() > 0.35) continue;
    A.strokeStyle = c === 4 ? 'rgba(70,55,100,0.3)' : 'rgba(20,60,60,0.26)';
    A.beginPath(); A.moveTo(X, y); A.lineTo(X + 3.2, y + 2.4); A.stroke();
  }
  A.restore();
}

// ---------------------------------------------------------------------------------------------
function riverPolylines(T, thr) {
  const { W, H } = T, acc = T.riv.acc, to = T.riv.to;
  const isR = (k) => acc[k] > thr && T.inside[k];
  const up = new Uint8Array(W * H);
  for (let k = 0; k < W * H; k++) if (isR(k) && to[k] >= 0 && isR(to[k])) up[to[k]]++;
  const lines = [], used = new Uint8Array(W * H);
  for (let k = 0; k < W * H; k++) {
    if (!isR(k) || up[k] > 0) continue;
    const line = []; let c = k;
    while (c >= 0 && isR(c)) { line.push([c % W + 0.5, ((c / W) | 0) + 0.5, acc[c]]); if (used[c]) break; used[c] = 1; c = to[c]; }
    if (line.length > 3) lines.push(line);
  }
  // Chaikin smoothing
  return lines.map((l) => {
    let p = l;
    for (let it = 0; it < 3; it++) {
      const q = [p[0]];
      for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25, a[2]], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75, b[2]]); }
      q.push(p.at(-1)); p = q;
    }
    return p;
  });
}

function drawRivers(L, T, view, ras, MW, MH) {
  const A = L.A, thr = 1600;
  const lines = riverPolylines(T, thr);
  const segs = [];
  for (const l of lines) {
    let run = [];
    for (const [gx, gy, acc] of l) {
      const hm = sampleH(T.h, gx, gy); const [X, Y] = view.screen(gx, gy, hm); const [, f] = view.uf(gx, gy);
      const xi = Math.round(X), yi = Math.round(Y);
      const ok = xi >= 0 && yi >= 0 && xi < MW && yi < MH && Math.abs(ras.f[yi * MW + xi] - f) < 4;
      if (ok) run.push([X, Y, acc, f]); else { if (run.length > 1) segs.push(run); run = []; }
    }
    if (run.length > 1) segs.push(run);
  }
  const width = (acc) => clamp(0.9 + Math.log2(acc / thr) * 0.95, 0.9, 6.5);
  // banks, body, light, ripples
  for (const [pass, col, wmul, add] of [['bank', 'rgba(40,80,70,0.55)', 1, 2.2], ['body', '#2a58c2', 1, 0], ['light', '#7aa6ea', 0.38, 0]]) {
    A.save(); A.lineCap = 'round'; A.lineJoin = 'round'; A.strokeStyle = col;
    for (const s of segs) for (let i = 0; i < s.length - 1; i++) {
      const w = width(s[i][2]) * wmul + add;
      A.lineWidth = w; A.beginPath(); A.moveTo(s[i][0], s[i][1] - (pass === 'light' ? w * 0.4 : 0)); A.lineTo(s[i + 1][0], s[i + 1][1] - (pass === 'light' ? w * 0.4 : 0)); A.stroke();
    }
    A.restore();
  }
  A.save(); A.strokeStyle = 'rgba(255,255,250,0.85)'; A.lineWidth = 0.7;
  for (const s of segs) for (let i = 2; i < s.length - 2; i += 5) {
    const w = width(s[i][2]); if (w < 2.2) continue;
    const [x, y] = s[i]; A.beginPath(); A.moveTo(x - w * 0.6, y); A.quadraticCurveTo(x, y - w * 0.4, x + w * 0.6, y); A.stroke();
  }
  A.restore();
  L.riverSegs = segs;
}

function drawLakeRims(A, ras, lake, T, MW, MH) {
  const id = A.getImageData(0, 0, MW, MH), d = id.data;
  const isL = (k) => !Number.isNaN(ras.gx[k]) && lake[(ras.gy[k] | 0) * T.W + (ras.gx[k] | 0)] && T.inside[(ras.gy[k] | 0) * T.W + (ras.gx[k] | 0)];
  for (let y = 1; y < MH - 1; y++) for (let X = 1; X < MW - 1; X++) {
    const k = y * MW + X; if (!isL(k)) continue;
    const edge = !isL(k - 1) || !isL(k + 1) || !isL(k - MW) || !isL(k + MW);
    const i = k * 4;
    if (edge) { d[i] = 250; d[i + 1] = 250; d[i + 2] = 240; }
    else if ((y + Math.round(X * 0.15)) % 4 === 0 && (X * 7 + y) % 9 < 5) { d[i] = d[i] * 0.5 + 125; d[i + 1] = d[i + 1] * 0.5 + 125; d[i + 2] = d[i + 2] * 0.5 + 125; }
  }
  A.putImageData(id, 0, 0);
}

function riverTrees(T, view, ras, MW, MH, R) {
  const out = [];
  const lines = riverPolylines(T, 9000);
  for (const l of lines) for (let i = 0; i < l.length; i += 7) {
    const [gx, gy] = l[i];
    for (const side of [-1, 1]) {
      if (R() < 0.45) continue;
      const ox = gx + side * (1.3 + R()), oy = gy + (R() - 0.5) * 2;
      const hm = sampleH(T.h, ox, oy); if (hm > 1350) continue;
      const [X, Y] = view.screen(ox, oy, hm); const [, f] = view.uf(ox, oy);
      const xi = Math.round(X), yi = Math.round(Y);
      if (xi < 0 || yi < 0 || xi >= MW || yi >= MH || Math.abs(ras.f[yi * MW + xi] - f) > 4) continue;
      out.push({ X, Y, f });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Summer labours: sheaves, haystacks, threshing floors, flocks, cows, carts, a mill.
function labours(T, view, ras, info, places, MW, MH, R) {
  const out = [];
  // sample candidate screen points by class
  for (let i = 0; i < 26000; i++) {
    const X = R() * MW, Y = R() * MH, k = (Y | 0) * MW + (X | 0);
    if (Number.isNaN(ras.gx[k])) continue;
    const c = info.cls[k], hm = ras.h[k], f = ras.f[k];
    const inside = T.inside[(ras.gy[k] | 0) * T.W + (ras.gx[k] | 0)];
    if (!inside) continue;
    if (c === 2) {
      const u = R();
      if (u < 0.05) out.push({ kind: 'stooks', X, Y, f, r: R() });
      else if (u < 0.062) out.push({ kind: 'haystack', X, Y, f, r: R() });
      else if (u < 0.066) out.push({ kind: 'reaper', X, Y, f, r: R() });
    } else if (c === 1) {
      const u = R();
      if (hm > 1700 && hm < 2350 && u < 0.012) out.push({ kind: 'flock', X, Y, f, r: R(), n: 6 + ((R() * 12) | 0) });
      else if (hm < 1600 && u < 0.008) out.push({ kind: 'cow', X, Y, f, r: R() });
      else if (hm < 1500 && u < 0.014) out.push({ kind: 'haystack', X, Y, f, r: R() });
    }
  }
  // a threshing floor (era) beside each village on the plain
  for (const p of places) {
    if (p.priority < 2) continue;
    const ang = R() * Math.PI * 2;
    const gx = p.dx + Math.cos(ang) * 4, gy = p.dy + Math.sin(ang) * 4;
    const hm = sampleH(T.h, gx, gy); if (hm > 1500) continue;
    const [X, Y] = view.screen(gx, gy, hm); const [, f] = view.uf(gx, gy);
    const xi = X | 0, yi = Y | 0; if (xi < 0 || yi < 0 || xi >= MW || yi >= MH || Math.abs(ras.f[yi * MW + xi] - f) > 4) continue;
    out.push({ kind: 'era', X, Y, f, r: R() });
  }
  // a mill on the Segre near Bellver and one by Puigcerdà, carts on the plain
  for (const [lon, lat, kind] of [[1.772, 42.373, 'mill'], [1.915, 42.425, 'mill'], [1.86, 42.39, 'cart'], [1.95, 42.445, 'cart'], [1.80, 42.38, 'cart']]) {
    const [gx, gy] = lonLatToDem(lon, lat); const hm = sampleH(T.h, gx, gy);
    const [X, Y] = view.screen(gx, gy, hm); const [, f] = view.uf(gx, gy);
    out.push({ kind, X, Y, f, r: R(), sc: 1.2 });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
function drawObject(L, o, R) {
  const A = L.A;
  const s = o.sc;
  const haze = (c) => mix3(c, C.haze, (o.far || 0) * 0.45);
  switch (o.kind) {
    case 'fir': return fir(L, o.X, o.Y, (20 + o.r * 9) * s, haze, o.r);
    case 'pine': return pine(L, o.X, o.Y, (16 + o.r * 6) * s, haze, o.r);
    case 'round': return roundTree(L, o.X, o.Y, (14 + o.r * 6) * s, haze, o.r);
    case 'poplar': return poplar(L, o.X, o.Y, (16 + o.r * 6) * s, haze, o.r);
    case 'village': return village(L, o, haze, R);
    case 'stooks': return stooks(A, o.X, o.Y, s, haze, o.r);
    case 'haystack': return haystack(L, o.X, o.Y, s, haze, o.r);
    case 'reaper': return reaper(A, o.X, o.Y, s, haze, o.r);
    case 'flock': return flock(A, o.X, o.Y, s, haze, o.r, o.n, R);
    case 'cow': return cow(L, o.X, o.Y, s, haze, o.r);
    case 'era': return era(L, o.X, o.Y, s, haze, o.r);
    case 'mill': return mill(L, o.X, o.Y, s, haze, o.r);
    case 'cart': return cart(L, o.X, o.Y, s, haze, o.r);
  }
}

function fir(L, x, y, h, hz, r) {
  const A = L.A, w = h * 0.36;
  A.fillStyle = rgb(hz(C.bark)); A.fillRect(x - 0.7, y - h * 0.12, 1.4, h * 0.14);
  const tiers = 4;
  const p = new Path2D(); p.moveTo(x, y - h);
  for (let i = 1; i <= tiers; i++) { const t = i / tiers; p.lineTo(x + w * t * 1.05, y - h + h * t * 0.9); p.lineTo(x + w * t * 0.55, y - h + h * t * 0.9 - h * 0.05); }
  for (let i = tiers; i >= 1; i--) { const t = i / tiers; p.lineTo(x - w * t * 0.55, y - h + h * t * 0.9 - h * 0.05); p.lineTo(x - w * t * 1.05, y - h + h * t * 0.9); }
  p.closePath();
  A.fillStyle = rgb(hz(C.firDark)); A.fill(p);
  // lit left half
  A.save(); A.clip(p);
  A.fillStyle = rgb(hz(C.fir)); A.beginPath(); A.moveTo(x - w * 1.2, y); A.lineTo(x - w * 1.2, y - h); A.lineTo(x + w * 0.05, y - h); A.lineTo(x - w * 0.1, y); A.fill();
  A.restore();
  // tier highlights: short light strokes on the left of each tier
  A.strokeStyle = rgb(hz(C.firLit)); A.lineWidth = Math.max(0.8, h * 0.07); A.lineCap = 'round';
  A.beginPath();
  for (let i = 1; i <= tiers; i++) { const t = i / tiers; const yy = y - h + h * t * 0.9 - h * 0.03; A.moveTo(x - w * t * 0.95, yy); A.lineTo(x - w * t * 0.25, yy - h * 0.12); }
  A.stroke();
  if (h > 12) {
    A.strokeStyle = rgb(hz(C.firHi)); A.lineWidth = 0.7; A.beginPath();
    for (let i = 1; i <= tiers; i++) { const t = i / tiers; const yy = y - h + h * t * 0.9 - h * 0.06; A.moveTo(x - w * t * 0.75, yy); A.lineTo(x - w * t * 0.4, yy - h * 0.06); }
    A.stroke();
  }
  // shell-gold hatching on some trees
  if (r < 0.22) { const g = new Path2D(); g.moveTo(x - w * 0.5, y - h * 0.45); g.lineTo(x - w * 0.15, y - h * 0.6); g.moveTo(x - w * 0.7, y - h * 0.22); g.lineTo(x - w * 0.3, y - h * 0.36); L.shellStroke(g, 0.9, 0.9); }
}

function pine(L, x, y, h, hz, r) {
  const A = L.A;
  A.strokeStyle = rgb(hz(C.bark)); A.lineWidth = Math.max(1, h * 0.09);
  A.beginPath(); A.moveTo(x, y); A.lineTo(x + h * 0.04, y - h * 0.6); A.stroke();
  const cy = y - h * 0.72, rw = h * 0.42, rh = h * 0.3;
  const p = new Path2D();
  const n = 9;
  for (let i = 0; i <= n; i++) { const a = Math.PI + (i / n) * Math.PI; const rr = 1 + (i % 2 ? 0.18 : 0); const px = x + Math.cos(a) * rw * rr, py = cy + Math.sin(a) * rh * rr; i ? p.lineTo(px, py) : p.moveTo(px, py); }
  p.quadraticCurveTo(x, cy + rh * 0.7, x - rw, cy); p.closePath();
  A.fillStyle = rgb(hz(C.firDark)); A.fill(p);
  A.save(); A.clip(p); A.fillStyle = rgb(hz(C.fir)); A.beginPath(); A.ellipse(x - rw * 0.3, cy - rh * 0.3, rw * 0.7, rh * 0.75, 0, 0, Math.PI * 2); A.fill(); A.restore();
  A.fillStyle = rgb(hz(C.firHi));
  for (let i = 0; i < 4; i++) { A.beginPath(); A.arc(x - rw * 0.6 + i * rw * 0.28, cy - rh * 0.55 + Math.abs(i - 1.5) * rh * 0.2, Math.max(0.6, h * 0.035), 0, Math.PI * 2); A.fill(); }
  if (r < 0.25) { const g = new Path2D(); g.arc(x - rw * 0.35, cy - rh * 0.4, Math.max(0.8, h * 0.05), 0, Math.PI * 2); L.shell(g, 0.95); }
}

function roundTree(L, x, y, h, hz, r) {
  const A = L.A;
  A.strokeStyle = rgb(hz(C.bark)); A.lineWidth = Math.max(1, h * 0.1);
  A.beginPath(); A.moveTo(x, y); A.lineTo(x, y - h * 0.5); A.stroke();
  const cy = y - h * 0.68, rr = h * 0.36;
  const p = new Path2D();
  for (const [dx, dy, k] of [[-0.45, 0.15, 0.7], [0.45, 0.15, 0.7], [0, -0.35, 0.75], [0, 0.1, 0.85]]) { p.moveTo(x + dx * rr + k * rr, cy + dy * rr); p.arc(x + dx * rr, cy + dy * rr, k * rr, 0, Math.PI * 2); }
  A.fillStyle = rgb(hz([38, 92, 66])); A.fill(p);
  A.save(); A.clip(p); A.fillStyle = rgb(hz([86, 150, 82])); A.beginPath(); A.arc(x - rr * 0.35, cy - rr * 0.35, rr * 0.85, 0, Math.PI * 2); A.fill(); A.restore();
  // leaf dabs: lead-green dots and shell gold
  A.fillStyle = rgb(hz([176, 214, 120]));
  for (let i = 0; i < 6; i++) { const a = Math.PI * (0.9 + i * 0.22); A.beginPath(); A.arc(x + Math.cos(a) * rr * 0.75 - rr * 0.1, cy + Math.sin(a) * rr * 0.6 - rr * 0.1, Math.max(0.6, rr * 0.11), 0, Math.PI * 2); A.fill(); }
  if (r < 0.4) { const g = new Path2D(); for (let i = 0; i < 4; i++) { const a = Math.PI * (1.0 + i * 0.25); g.moveTo(x + Math.cos(a) * rr * 0.5 + 0.9, cy + Math.sin(a) * rr * 0.5); g.arc(x + Math.cos(a) * rr * 0.5, cy + Math.sin(a) * rr * 0.5, Math.max(0.7, rr * 0.09), 0, Math.PI * 2); } L.shell(g, 1); }
}

function poplar(L, x, y, h, hz, r) {
  const A = L.A, w = h * 0.17;
  const p = new Path2D(); p.moveTo(x, y - h); p.quadraticCurveTo(x + w * 1.4, y - h * 0.55, x + w * 0.3, y - h * 0.08); p.lineTo(x - w * 0.3, y - h * 0.08); p.quadraticCurveTo(x - w * 1.4, y - h * 0.55, x, y - h); p.closePath();
  A.strokeStyle = rgb(hz(C.bark)); A.lineWidth = 1; A.beginPath(); A.moveTo(x, y); A.lineTo(x, y - h * 0.2); A.stroke();
  A.fillStyle = rgb(hz([52, 112, 70])); A.fill(p);
  A.save(); A.clip(p); A.fillStyle = rgb(hz([120, 176, 92])); A.fillRect(x - w * 1.5, y - h, w * 1.45, h); A.restore();
  A.strokeStyle = rgb(hz([190, 225, 140])); A.lineWidth = 0.6; A.beginPath();
  for (let i = 0; i < 4; i++) { const yy = y - h * (0.3 + i * 0.15); A.moveTo(x - w * 0.7, yy); A.lineTo(x - w * 0.1, yy - h * 0.05); }
  A.stroke();
  if (r < 0.3) { const g = new Path2D(); g.moveTo(x - w * 0.5, y - h * 0.55); g.lineTo(x - w * 0.1, y - h * 0.62); L.shellStroke(g, 0.8, 0.9); }
}

// --- buildings
function house(L, x, y, w, hgt, hz, r, opts = {}) {
  const A = L.A, d = w * 0.45; // depth (side face to the right)
  const roofH = w * 0.42;
  // side face (shadow, violet-tinted)
  A.fillStyle = rgb(hz(C.wallSh));
  A.beginPath(); A.moveTo(x + w, y); A.lineTo(x + w + d, y - d * 0.5); A.lineTo(x + w + d, y - d * 0.5 - hgt); A.lineTo(x + w, y - hgt); A.closePath(); A.fill();
  // front face
  A.fillStyle = rgb(hz(opts.wall || C.wall)); A.fillRect(x, y - hgt, w, hgt);
  // roof: front slope as parallelogram (lit vermilion), gable to the right
  A.fillStyle = rgb(hz(C.roof));
  A.beginPath(); A.moveTo(x - w * 0.06, y - hgt); A.lineTo(x + w + w * 0.02, y - hgt); A.lineTo(x + w + d * 0.5, y - hgt - roofH); A.lineTo(x + d * 0.5 - w * 0.06, y - hgt - roofH); A.closePath(); A.fill();
  A.fillStyle = rgb(hz(C.roofSh));
  A.beginPath(); A.moveTo(x + w, y - hgt); A.lineTo(x + w + d, y - hgt - d * 0.5); A.lineTo(x + w + d * 0.5, y - hgt - roofH); A.closePath(); A.fill();
  // tile strokes
  A.strokeStyle = rgb(hz([150, 40, 30])); A.lineWidth = 0.5; A.beginPath();
  for (let i = 1; i < 4; i++) { const t = i / 4; A.moveTo(x + d * 0.5 * t - w * 0.06, y - hgt - roofH * t); A.lineTo(x + w + d * 0.5 * t, y - hgt - roofH * t); }
  A.stroke();
  // ridge highlight in shell gold
  const g = new Path2D(); g.moveTo(x + d * 0.5 - w * 0.02, y - hgt - roofH); g.lineTo(x + w + d * 0.5, y - hgt - roofH);
  L.shellStroke(g, Math.max(0.6, w * 0.08), 0.9);
  // door & windows
  A.fillStyle = rgb(hz([70, 50, 50]));
  if (w > 6) {
    A.beginPath(); A.moveTo(x + w * 0.42, y); A.lineTo(x + w * 0.42, y - hgt * 0.45); A.arc(x + w * 0.52, y - hgt * 0.45, w * 0.1, Math.PI, 0); A.lineTo(x + w * 0.62, y); A.fill();
    A.fillRect(x + w * 0.15, y - hgt * 0.8, w * 0.1, hgt * 0.18); A.fillRect(x + w * 0.75, y - hgt * 0.8, w * 0.1, hgt * 0.18);
  }
  A.strokeStyle = rgb(hz([90, 70, 60])); A.lineWidth = 0.5; A.strokeRect(x, y - hgt, w, hgt);
}

function tower(L, x, y, w, hgt, hz, roof = 'pyr', lightTop = false) {
  const A = L.A, d = w * 0.45;
  A.fillStyle = rgb(hz(C.wallSh)); A.beginPath(); A.moveTo(x + w, y); A.lineTo(x + w + d, y - d * 0.5); A.lineTo(x + w + d, y - d * 0.5 - hgt); A.lineTo(x + w, y - hgt); A.fill();
  A.fillStyle = rgb(hz(C.wall)); A.fillRect(x, y - hgt, w, hgt);
  // belfry openings
  A.fillStyle = rgb(hz([60, 50, 70]));
  const ow = w * 0.22;
  for (const ox of [0.2, 0.58]) { A.beginPath(); A.moveTo(x + w * ox, y - hgt * 0.72); A.lineTo(x + w * ox, y - hgt * 0.84); A.arc(x + w * ox + ow / 2, y - hgt * 0.84, ow / 2, Math.PI, 0); A.lineTo(x + w * ox + ow, y - hgt * 0.72); A.fill(); }
  A.fillRect(x + w * 0.4, y - hgt * 0.42, w * 0.12, hgt * 0.1);
  A.strokeStyle = rgb(hz([110, 90, 80])); A.lineWidth = 0.5; A.strokeRect(x, y - hgt, w, hgt);
  // string course
  A.beginPath(); A.moveTo(x, y - hgt * 0.62); A.lineTo(x + w, y - hgt * 0.62); A.stroke();
  if (roof === 'pyr') {
    const top = [x + w * 0.5 + d * 0.5, y - hgt - w * 1.1];
    A.fillStyle = rgb(hz(C.roof)); A.beginPath(); A.moveTo(x - w * 0.08, y - hgt); A.lineTo(x + w + w * 0.04, y - hgt); A.lineTo(...top); A.fill();
    A.fillStyle = rgb(hz(C.roofSh)); A.beginPath(); A.moveTo(x + w + w * 0.04, y - hgt); A.lineTo(x + w + d, y - hgt - d * 0.5); A.lineTo(...top); A.fill();
    const g = new Path2D(); g.arc(top[0], top[1] - 1.5, Math.max(1, w * 0.12), 0, Math.PI * 2); L.gold(g);
  } else if (roof === 'cren') {
    A.fillStyle = rgb(hz(C.wall));
    for (let i = 0; i < 3; i++) A.fillRect(x + (w * i) / 3 + w * 0.04, y - hgt - w * 0.18, w * 0.2, w * 0.18);
  }
}

function wallSeg(A, x0, y0, x1, y1, hgt, hz) {
  A.fillStyle = rgb(hz(C.wall));
  A.beginPath(); A.moveTo(x0, y0); A.lineTo(x1, y1); A.lineTo(x1, y1 - hgt); A.lineTo(x0, y0 - hgt); A.closePath(); A.fill();
  A.strokeStyle = rgb(hz([150, 130, 110])); A.lineWidth = 0.5; A.stroke();
  // crenellations
  const n = Math.max(2, Math.round(Math.hypot(x1 - x0, y1 - y0) / (hgt * 0.5)));
  A.fillStyle = rgb(hz(C.wall));
  for (let i = 0; i < n; i += 2) { const t = i / n, t1 = (i + 1) / n; A.beginPath(); A.moveTo(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - hgt); A.lineTo(x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1 - hgt); A.lineTo(x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1 - hgt * 1.25); A.lineTo(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - hgt * 1.25); A.fill(); }
  // stone courses
  A.strokeStyle = rgb(hz([200, 185, 160])); A.lineWidth = 0.4; A.beginPath();
  for (let k = 1; k < 3; k++) { A.moveTo(x0, y0 - (hgt * k) / 3); A.lineTo(x1, y1 - (hgt * k) / 3); } A.stroke();
}

function village(L, o, hz, R) {
  const A = L.A, p = o.p, s = o.sc;
  const x = o.X, y = o.Y;
  if (p.name === 'Puigcerdà') return puigcerda(L, x, y, s, hz, R);
  if (p.name === 'Llívia') return llivia(L, x, y, s, hz, R);
  if (p.name === 'Montlluís') return montlluis(L, x, y, s, hz, R);
  const n = p.priority >= 3 ? 9 : p.priority === 2 ? 5 : p.kind === 'isolated_dwelling' ? 1 : 3;
  const spread = (p.priority >= 3 ? 26 : p.priority === 2 ? 16 : 9) * s;
  const hs = [];
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2, rr = Math.sqrt(R()) * spread;
    hs.push({ x: x + Math.cos(a) * rr * 1.25 - 5 * s, y: y + Math.sin(a) * rr * 0.45, w: (6 + R() * 4) * s, h: (5 + R() * 3) * s });
  }
  // church with tower for priority ≥ 2
  if (p.priority >= 2) hs.push({ x: x - 4 * s, y: y - 2 * s, church: true });
  hs.sort((a, b) => a.y - b.y);
  for (const hh of hs) {
    if (hh.church) {
      house(L, hh.x - 6 * s, hh.y, 13 * s, 8 * s, hz, R());
      // apse
      A.fillStyle = rgb(hz(C.wall)); A.beginPath(); A.arc(hh.x - 6 * s, hh.y - 4 * s, 4 * s, Math.PI * 0.5, Math.PI * 1.5); A.fill();
      tower(L, hh.x + 3 * s, hh.y + 0.5 * s, 5 * s, 17 * s, hz, p.priority >= 3 || R() < 0.5 ? 'pyr' : 'cren');
    } else house(L, hh.x, hh.y, hh.w, hh.h, hz, R());
  }
}

function puigcerda(L, x, y, s, hz, R) {
  const A = L.A;
  s *= 1.15;
  // the lake (estany) to the north-west, behind the town
  const lx = x - 34 * s, ly = y - 26 * s;
  A.fillStyle = rgb(C.water); A.beginPath(); A.ellipse(lx, ly, 20 * s, 6.5 * s, -0.08, 0, Math.PI * 2); A.fill();
  A.strokeStyle = rgb(C.lead); A.lineWidth = 1.2; A.stroke();
  A.strokeStyle = 'rgba(255,255,255,0.8)'; A.lineWidth = 0.6;
  for (let i = 0; i < 4; i++) { A.beginPath(); A.moveTo(lx - 10 * s + i * 6 * s, ly - 1 + (i % 2) * 2); A.quadraticCurveTo(lx - 7 * s + i * 6 * s, ly - 2.5 + (i % 2) * 2, lx - 4 * s + i * 6 * s, ly - 1 + (i % 2) * 2); A.stroke(); }
  // trees around the lake
  for (let i = 0; i < 7; i++) roundTree(L, lx - 22 * s + i * 7 * s, ly - 6 * s + (i % 2) * 2, 9 * s, hz, 0.1);
  // the hill
  A.fillStyle = rgb(hz([150, 190, 92]));
  A.beginPath(); A.moveTo(x - 46 * s, y + 6 * s); A.quadraticCurveTo(x, y - 30 * s, x + 46 * s, y + 6 * s); A.fill();
  // back walls
  const W0 = 40 * s, hw = 9 * s;
  wallSeg(A, x - W0, y - 10 * s, x + W0, y - 14 * s, hw, hz);
  // houses inside, rows
  for (let row = 0; row < 3; row++) for (let i = 0; i < 7; i++) {
    const hx = x - W0 + 6 * s + i * 10.5 * s + (row % 2) * 4 * s, hy = y - 10 * s + row * 6 * s;
    if (Math.abs(hx - x - 2 * s) < 7 * s && row < 2) continue;
    house(L, hx, hy, (7 + R() * 2) * s, (6 + R() * 2) * s, hz, R());
  }
  // church of Santa Maria and its tall bell tower
  house(L, x - 14 * s, y - 2 * s, 18 * s, 11 * s, hz, 0.1);
  tower(L, x + 1 * s, y + 2 * s, 9 * s, 46 * s, hz, 'pyr');
  // front walls with gate and towers
  wallSeg(A, x - W0 - 4 * s, y + 10 * s, x + W0 + 4 * s, y + 6 * s, hw, hz);
  tower(L, x - W0 - 8 * s, y + 12 * s, 8 * s, 18 * s, hz, 'cren');
  tower(L, x + W0, y + 8 * s, 8 * s, 18 * s, hz, 'cren');
  tower(L, x - 4 * s, y + 10 * s, 9 * s, 15 * s, hz, 'pyr');
  // gate
  A.fillStyle = rgb([60, 45, 50]); A.beginPath(); A.moveTo(x - 1 * s, y + 10 * s); A.lineTo(x - 1 * s, y + 4.5 * s); A.arc(x + 0.5 * s, y + 4.5 * s, 1.5 * s, Math.PI, 0); A.lineTo(x + 2 * s, y + 10 * s); A.fill();
  // little pennant on the bell tower in gold
  const g = new Path2D(); g.moveTo(x + 5.5 * s, y - 54 * s); g.lineTo(x + 5.5 * s, y - 61 * s); g.lineTo(x + 11 * s, y - 59 * s); g.lineTo(x + 5.5 * s, y - 57 * s); g.closePath(); L.gold(g);
}

function llivia(L, x, y, s, hz, R) {
  const A = L.A;
  // castle hill behind the town
  const hx = x + 10 * s, hy = y - 8 * s;
  A.fillStyle = rgb(hz([140, 176, 90])); A.beginPath(); A.moveTo(hx - 34 * s, hy + 10 * s); A.quadraticCurveTo(hx - 12 * s, hy - 40 * s, hx, hy - 38 * s); A.quadraticCurveTo(hx + 14 * s, hy - 40 * s, hx + 34 * s, hy + 10 * s); A.fill();
  // rock ledges on the hill
  A.strokeStyle = rgb(hz([110, 100, 120])); A.lineWidth = 0.8;
  for (let i = 0; i < 5; i++) { A.beginPath(); A.moveTo(hx - 18 * s + i * 7 * s, hy - 20 * s + (i % 2) * 6 * s); A.lineTo(hx - 12 * s + i * 7 * s, hy - 22 * s + (i % 2) * 6 * s); A.stroke(); }
  // castle on top
  wallSeg(A, hx - 12 * s, hy - 30 * s, hx + 12 * s, hy - 32 * s, 7 * s, hz);
  tower(L, hx - 4 * s, hy - 30 * s, 8 * s, 20 * s, hz, 'cren');
  tower(L, hx + 9 * s, hy - 31 * s, 6 * s, 13 * s, hz, 'cren');
  // the town & fortified church below
  for (let i = 0; i < 7; i++) house(L, x - 24 * s + i * 8 * s, y + (i % 2) * 3 * s, (7 + R() * 2) * s, (6 + R() * 2) * s, hz, R());
  house(L, x - 8 * s, y + 6 * s, 15 * s, 10 * s, hz, 0.1);
  tower(L, x + 7 * s, y + 7 * s, 7 * s, 20 * s, hz, 'cren');
}

function montlluis(L, x, y, s, hz, R) {
  const A = L.A;
  // star fort: pointed bastions
  const pts = [];
  const n = 5;
  for (let i = 0; i < n * 2; i++) { const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2; const r = i % 2 ? 18 * s : 28 * s; pts.push([x + Math.cos(a) * r, y + Math.sin(a) * r * 0.42]); }
  A.fillStyle = rgb(hz([170, 200, 110])); A.beginPath(); pts.forEach(([px, py], i) => (i ? A.lineTo(px, py + 4 * s) : A.moveTo(px, py + 4 * s))); A.closePath(); A.fill();
  A.fillStyle = rgb(hz(C.wallSh)); A.beginPath(); pts.forEach(([px, py], i) => (i ? A.lineTo(px, py) : A.moveTo(px, py))); A.closePath(); A.fill();
  A.strokeStyle = rgb(hz([140, 120, 110])); A.lineWidth = 0.7; A.stroke();
  A.fillStyle = rgb(hz([150, 180, 96])); A.beginPath(); pts.forEach(([px, py], i) => (i ? A.lineTo(x + (px - x) * 0.82, y + (py - y) * 0.82 - 3 * s) : A.moveTo(x + (px - x) * 0.82, y + (py - y) * 0.82 - 3 * s))); A.closePath(); A.fill();
  for (let i = 0; i < 6; i++) house(L, x - 16 * s + i * 6 * s, y - 2 * s + (i % 2) * 3 * s, 6 * s, 5 * s, hz, R());
  tower(L, x - 2 * s, y + 1 * s, 5 * s, 14 * s, hz, 'pyr');
}

// --- labours & beasts
function stooks(A, x, y, s, hz, r) {
  // rows of sheaves standing in the stubble
  const n = 3 + ((r * 4) | 0);
  for (let i = 0; i < n; i++) {
    const sx = x + (i - n / 2) * 5.5 * s, sy = y + (i % 2) * 1.2 * s;
    A.fillStyle = rgb(hz([214, 170, 64])); A.beginPath(); A.moveTo(sx - 2.2 * s, sy); A.lineTo(sx, sy - 6 * s); A.lineTo(sx + 2.2 * s, sy); A.closePath(); A.fill();
    A.fillStyle = rgb(hz([246, 220, 128])); A.beginPath(); A.moveTo(sx - 2.2 * s, sy); A.lineTo(sx, sy - 6 * s); A.lineTo(sx - 0.2 * s, sy); A.closePath(); A.fill();
    A.strokeStyle = rgb(hz([150, 105, 40])); A.lineWidth = 0.5; A.beginPath(); A.moveTo(sx - 1.4 * s, sy - 2.6 * s); A.lineTo(sx + 1.4 * s, sy - 2.6 * s); A.stroke();
  }
}

function haystack(L, x, y, s, hz, r) {
  const A = L.A, h = (10 + r * 4) * s, w = h * 0.45;
  // the pole
  A.strokeStyle = rgb(hz(C.bark)); A.lineWidth = 0.8; A.beginPath(); A.moveTo(x, y - h); A.lineTo(x, y - h - 3 * s); A.stroke();
  const p = new Path2D(); p.moveTo(x, y - h); p.quadraticCurveTo(x + w * 1.1, y - h * 0.45, x + w, y); p.lineTo(x - w, y); p.quadraticCurveTo(x - w * 1.1, y - h * 0.45, x, y - h); p.closePath();
  A.fillStyle = rgb(hz([184, 156, 70])); A.fill(p);
  A.save(); A.clip(p); A.fillStyle = rgb(hz([232, 204, 112])); A.beginPath(); A.ellipse(x - w * 0.5, y - h * 0.5, w * 0.8, h * 0.7, 0, 0, Math.PI * 2); A.fill(); A.restore();
  A.strokeStyle = rgb(hz([140, 110, 50])); A.lineWidth = 0.5; A.beginPath();
  for (let i = 1; i < 4; i++) { const t = i / 4; A.moveTo(x - w * (0.3 + t * 0.7), y - h * (1 - t) + 0.5); A.quadraticCurveTo(x, y - h * (1 - t) + 2 * s, x + w * (0.3 + t * 0.7), y - h * (1 - t) + 0.5); }
  A.stroke();
  const g = new Path2D(); g.moveTo(x - w * 0.55, y - h * 0.35); g.lineTo(x - w * 0.15, y - h * 0.75); L.shellStroke(g, 0.7, 0.9);
}

function reaper(A, x, y, s, hz, r) {
  // tiny figure bending with a sickle, in a blue or red tunic
  const col = r < 0.5 ? [52, 84, 170] : [180, 52, 40];
  A.fillStyle = rgb(hz(col)); A.beginPath(); A.moveTo(x - 2 * s, y); A.lineTo(x - 1 * s, y - 5 * s); A.lineTo(x + 2.5 * s, y - 6.5 * s); A.lineTo(x + 2 * s, y); A.fill();
  A.fillStyle = rgb(hz([236, 196, 160])); A.beginPath(); A.arc(x + 3.2 * s, y - 6.4 * s, 1.3 * s, 0, Math.PI * 2); A.fill();
  A.fillStyle = rgb(hz([240, 230, 200])); A.beginPath(); A.arc(x + 3.2 * s, y - 7.2 * s, 1.5 * s, Math.PI, 0); A.fill();
  A.strokeStyle = rgb(hz([90, 90, 100])); A.lineWidth = 0.6; A.beginPath(); A.arc(x + 4.5 * s, y - 3 * s, 2 * s, -Math.PI * 0.6, Math.PI * 0.4); A.stroke();
  stooks(A, x - 9 * s, y + 1, s * 0.9, hz, 0.1);
}

function flock(A, x, y, s, hz, r, n, R) {
  for (let i = 0; i < n; i++) {
    const sx = x + (R() - 0.5) * 22 * s, sy = y + (R() - 0.5) * 7 * s;
    A.fillStyle = rgb(hz([250, 246, 232])); A.beginPath(); A.ellipse(sx, sy - 1.6 * s, 2.2 * s, 1.4 * s, 0, 0, Math.PI * 2); A.fill();
    A.fillStyle = rgb(hz([60, 50, 50])); A.beginPath(); A.arc(sx + (r < 0.5 ? 2.1 : -2.1) * s, sy - 2 * s, 0.7 * s, 0, Math.PI * 2); A.fill();
    A.strokeStyle = rgb(hz([150, 140, 130])); A.lineWidth = 0.4; A.beginPath(); A.ellipse(sx, sy - 1.6 * s, 2.2 * s, 1.4 * s, 0, 0, Math.PI * 2); A.stroke();
  }
  // the shepherd with his crook
  const sx = x + 12 * s, sy = y + 2 * s;
  A.fillStyle = rgb(hz([150, 60, 40])); A.beginPath(); A.moveTo(sx - 1.6 * s, sy); A.lineTo(sx, sy - 7 * s); A.lineTo(sx + 1.6 * s, sy); A.fill();
  A.fillStyle = rgb(hz([236, 196, 160])); A.beginPath(); A.arc(sx, sy - 7.5 * s, 1.1 * s, 0, Math.PI * 2); A.fill();
  A.strokeStyle = rgb(hz([90, 60, 40])); A.lineWidth = 0.6; A.beginPath(); A.moveTo(sx + 2 * s, sy); A.lineTo(sx + 2 * s, sy - 9 * s); A.arc(sx + 3 * s, sy - 9 * s, 1 * s, Math.PI, 0); A.stroke();
}

function cow(L, x, y, s, hz, r) {
  const A = L.A;
  const col = r < 0.4 ? [150, 88, 52] : r < 0.75 ? [196, 150, 100] : [240, 232, 216];
  const dir = r < 0.5 ? 1 : -1;
  A.fillStyle = rgb(hz(col)); A.beginPath(); A.ellipse(x, y - 3 * s, 4 * s, 2 * s, 0, 0, Math.PI * 2); A.fill();
  A.beginPath(); A.ellipse(x + dir * 4.5 * s, y - 4 * s, 1.5 * s, 1.1 * s, 0, 0, Math.PI * 2); A.fill();
  A.strokeStyle = rgb(hz([80, 60, 50])); A.lineWidth = 0.7; A.beginPath();
  for (const lx of [-2.6, -1.4, 1.6, 2.8]) { A.moveTo(x + lx * s, y - 2 * s); A.lineTo(x + lx * s, y); }
  A.stroke();
  // a gold bell
  const g = new Path2D(); g.arc(x + dir * 3.6 * s, y - 2.2 * s, Math.max(0.7, 0.75 * s), 0, Math.PI * 2); L.gold(g);
}

function era(L, x, y, s, hz, r) {
  const A = L.A;
  A.fillStyle = rgb(hz([238, 222, 170])); A.beginPath(); A.ellipse(x, y, 11 * s, 4 * s, 0, 0, Math.PI * 2); A.fill();
  A.strokeStyle = rgb(hz([170, 150, 110])); A.lineWidth = 0.6; A.stroke();
  // scattered straw and a pile of sheaves; a horse treading the grain
  A.strokeStyle = rgb(hz([214, 176, 80])); A.lineWidth = 0.5;
  for (let i = 0; i < 14; i++) { const a = i * 2.4, rr = (i % 5) * 1.8 * s; A.beginPath(); A.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.35); A.lineTo(x + Math.cos(a) * rr + 2 * s, y + Math.sin(a) * rr * 0.35 - 0.6); A.stroke(); }
  haystack(L, x - 7 * s, y + 1, s * 0.7, hz, 0.2);
  // horse
  const hx = x + 3 * s, hy = y + 0.5 * s;
  A.fillStyle = rgb(hz([120, 80, 50])); A.beginPath(); A.ellipse(hx, hy - 3.4 * s, 3.4 * s, 1.6 * s, 0, 0, Math.PI * 2); A.fill();
  A.beginPath(); A.moveTo(hx + 2.6 * s, hy - 4 * s); A.lineTo(hx + 4.6 * s, hy - 7 * s); A.lineTo(hx + 5.6 * s, hy - 6.2 * s); A.lineTo(hx + 3.6 * s, hy - 3.4 * s); A.fill();
  A.strokeStyle = rgb(hz([90, 60, 40])); A.lineWidth = 0.7; A.beginPath();
  for (const lx of [-2.4, -1.2, 1.4, 2.4]) { A.moveTo(hx + lx * s, hy - 2.4 * s); A.lineTo(hx + lx * s + 0.3, hy); }
  A.stroke();
}

function mill(L, x, y, s, hz, r) {
  house(L, x - 6 * s, y, 12 * s, 9 * s, hz, 0.1);
  const A = L.A;
  // water wheel on its side
  const wx = x - 8 * s, wy = y - 3 * s, wr = 5 * s;
  A.strokeStyle = rgb(hz([110, 75, 45])); A.lineWidth = 1.1; A.beginPath(); A.arc(wx, wy, wr, 0, Math.PI * 2); A.stroke();
  A.lineWidth = 0.7; A.beginPath();
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; A.moveTo(wx, wy); A.lineTo(wx + Math.cos(a) * wr * 1.15, wy + Math.sin(a) * wr * 1.15); }
  A.stroke();
  A.strokeStyle = 'rgba(255,255,255,0.9)'; A.lineWidth = 0.8; A.beginPath(); A.moveTo(wx - wr, wy + wr * 0.6); A.quadraticCurveTo(wx, wy + wr * 1.3, wx + wr, wy + wr * 0.7); A.stroke();
}

function cart(L, x, y, s, hz, r) {
  const A = L.A;
  // hay-cart drawn by an ox
  A.fillStyle = rgb(hz([226, 196, 104])); A.beginPath(); A.moveTo(x - 9 * s, y - 4 * s); A.quadraticCurveTo(x - 9 * s, y - 13 * s, x - 2 * s, y - 13 * s); A.quadraticCurveTo(x + 5 * s, y - 13 * s, x + 4 * s, y - 4 * s); A.closePath(); A.fill();
  A.fillStyle = rgb(hz([246, 226, 150])); A.beginPath(); A.ellipse(x - 4 * s, y - 10 * s, 4 * s, 2.5 * s, 0, 0, Math.PI * 2); A.fill();
  A.fillStyle = rgb(hz([120, 80, 50])); A.fillRect(x - 10 * s, y - 4.5 * s, 15 * s, 1.6 * s);
  A.strokeStyle = rgb(hz([90, 60, 40])); A.lineWidth = 1; A.beginPath(); A.arc(x - 6 * s, y - 2 * s, 2.4 * s, 0, Math.PI * 2); A.arc(x + 2 * s, y - 2 * s, 2.4 * s, 0, Math.PI * 2); A.stroke();
  A.beginPath(); A.moveTo(x + 5 * s, y - 4 * s); A.lineTo(x + 9 * s, y - 4 * s); A.stroke();
  cow(L, x + 13 * s, y, s, hz, 0.8);
}
