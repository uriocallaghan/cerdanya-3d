// The collage composer: cuts the world's shapes out of the painted sheets and glues
// them, layer by layer, into a canvas at device resolution for a given view.
// It is a generator so it can be spread over several frames (yield = "let the
// page breathe"); the caller swaps the finished canvas in.
import { rng } from './paper.js';
import { TILT, LEVELS, lift, proj, NORTH_BOOST } from './world.js';
import { pat, rims, tree, village, flock, herd, flowers, SHADOW } from './sprites.js';

const SHEET_PAPER = ['meadow', 'lime', 'fresh', 'mid', 'grass', 'olive', 'lime', 'lilac', 'snow'];
const FOREST_PAPER = (i) => (i <= 1 ? 'emerald' : i <= 3 ? 'forest' : 'pine');

const hash1 = (n) => { n = (n * 374761393) | 0; n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const vn = (x, seed) => { const i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f); return hash1(i + seed * 7919) * (1 - s) + hash1(i + 1 + seed * 7919) * s; };

// ---- path building in screen space ----------------------------------------------
// Every sheet is a flat paper at its level, but the projection lifts northern levels
// more (F), so pieces are built once at level 0 and shifted per vertex for each sheet.
const sx = (V, gx) => (gx - V.x0) * V.s;
const sy0 = (V, gy) => (proj(gy, 0) - V.y0) * V.s;
const dsh = (V, gy, lvl) => (proj(gy, lvl) - proj(gy, 0)) * V.s;
function boxVisible(b, V, rect, lvl) {
  return !((b[2] - V.x0) * V.s < rect[0] || (b[0] - V.x0) * V.s > rect[2] || (proj(b[3], lvl) - V.y0) * V.s < rect[1] || (proj(b[1], lvl) - V.y0) * V.s > rect[3]);
}
function cutPath(rings, V, rect, lvl) {
  const p = new Path2D(); let any = false;
  for (const r of rings) {
    if (!boxVisible(r.box, V, rect, lvl)) continue;
    const q = r.p; any = true;
    p.moveTo(sx(V, q[0]), (proj(q[1], lvl) - V.y0) * V.s);
    for (let i = 2; i < q.length; i += 2) p.lineTo(sx(V, q[i]), (proj(q[i + 1], lvl) - V.y0) * V.s);
    p.closePath();
  }
  return any ? p : null;
}
// torn paper: ragged inner edge + white fibrous fringe outside it (level-0 screen
// coords, each point remembers its grid y so it can be lifted onto any sheet)
function tornGeom(rings, V, rect, amp, seed, signed = false) {
  const out = [];
  const step = 2.4 * V.dpr, fib = V.dpr;
  let t = seed * 100;
  for (const r of rings) {
    if (!boxVisible(r.box, V, rect, 0)) continue;
    const q = r.p, n = q.length / 2, inner = [], fringe = [];
    let sg = 1;
    if (signed) { let a = 0; for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += q[i * 2] * q[j * 2 + 1] - q[j * 2] * q[i * 2 + 1]; } sg = a >= 0 ? 1 : -1; }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const x0 = sx(V, q[i * 2]), y0 = sy0(V, q[i * 2 + 1]), x1 = sx(V, q[j * 2]), y1 = sy0(V, q[j * 2 + 1]);
      const dx = x1 - x0, dy = y1 - y0, L = Math.hypot(dx, dy) || 1e-6;
      const vis = !((x0 < rect[0] && x1 < rect[0]) || (x0 > rect[2] && x1 > rect[2]) || (y0 < rect[1] && y1 < rect[1]) || (y0 > rect[3] && y1 > rect[3]));
      const m = vis ? Math.max(1, Math.ceil(L / step)) : 1;
      const nx = (dy / L) * sg, ny = (-dx / L) * sg; // outward
      const g0 = q[i * 2 + 1], g1 = q[j * 2 + 1];
      for (let k = 0; k < m; k++) {
        const f = k / m, x = x0 + dx * f, y = y0 + dy * f, gy = g0 + (g1 - g0) * f; t += L / m;
        const o = amp * ((vn(t / (9 * V.dpr), seed) - 0.5) * 1.6 + (vn(t / (3 * V.dpr), seed + 1) - 0.5) * 0.7);
        const fo = o + fib * (0.9 + 1.5 * vn(t / (1.3 * V.dpr), seed + 2) + (hash1((t | 0) + seed) < 0.06 ? 1.6 : 0));
        inner.push(x + nx * o, y + ny * o, gy); fringe.push(x + nx * fo, y + ny * fo, gy);
      }
    }
    out.push({ box: r.box, lo: r.lo ?? -1e9, hi: r.hi ?? 1e9, inner: Float32Array.from(inner), fringe: Float32Array.from(fringe), lvl: r.lvl, paper: r.paper, seed: r.seed });
  }
  return out;
}
function geomPath(geom, which, V, lvl, filter) {
  const p = new Path2D(); let any = false;
  for (const g of geom) {
    if (filter && !filter(g)) continue;
    const a = g[which]; if (a.length < 9) continue; any = true;
    for (let i = 0; i < a.length; i += 3) { const y = a[i + 1] + dsh(V, a[i + 2], lvl); i ? p.lineTo(a[i], y) : p.moveTo(a[i], y); }
    p.closePath();
  }
  return any ? p : null;
}
function riverGeom(rv, V, rect) {
  const out = [];
  for (const r of rv) {
    if (!boxVisible(r.box, V, [rect[0] - 50, rect[1] - 50, rect[2] + 50, rect[3] + 50], 0)) continue;
    const q = r.p, n = q.length / 2, L = [], Rr = [], C = [];
    let t = 0, px = 0, py = 0;
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - 1), c = Math.min(n - 1, i + 1), gy = q[i * 2 + 1];
      const x = sx(V, q[i * 2]), y = sy0(V, gy);
      const dx = sx(V, q[c * 2]) - sx(V, q[a * 2]), dy = sy0(V, q[c * 2 + 1]) - sy0(V, q[a * 2 + 1]), l = Math.hypot(dx, dy) || 1;
      if (i) t += Math.hypot(x - px, y - py); px = x; py = y;
      const w = Math.max(1.9 * V.dpr, (0.6 + r.wid[i]) * V.s * 0.75) * (1 + 0.18 * Math.sin(t / (11 * V.dpr) + i));
      const wob = Math.sin(t / (17 * V.dpr)) * w * 0.35, nx = -dy / l, ny = dx / l;
      L.push(x + nx * (w + wob), y + ny * (w + wob), gy); Rr.push(x - nx * (w - wob), y - ny * (w - wob), gy); C.push((x * 1.6 + (x + nx * (w + wob)) * 0.4) / 2, (y * 1.6 + (y + ny * (w + wob)) * 0.4) / 2, gy);
    }
    const out1 = []; for (let i = 0; i < L.length; i += 3) out1.push(L[i], L[i + 1], L[i + 2]); for (let i = Rr.length - 3; i >= 0; i -= 3) out1.push(Rr[i], Rr[i + 1], Rr[i + 2]);
    out.push({ inner: Float32Array.from(out1), hi: Float32Array.from(C) });
  }
  return out;
}
function linePath(geom, V, lvl) {
  const p = new Path2D();
  for (const g of geom) { const a = g.hi; for (let i = 0; i < a.length; i += 3) { const y = a[i + 1] + dsh(V, a[i + 2], lvl); i ? p.lineTo(a[i], y) : p.moveTo(a[i], y); } }
  return p;
}

// ---- sprite cache ---------------------------------------------------------------
const cache = new Map();
function cached(key, make) { let s = cache.get(key); if (!s) { s = make(); cache.set(key, s); if (cache.size > 900) cache.delete(cache.keys().next().value); } return s; }
const q = (v) => Math.round(Math.log(v) / Math.log(1.12));
const uq = (b) => Math.pow(1.12, b);

export const sizes = (sc) => {
  const z = sc / 1.7;
  return {
    tree: 13.5 * Math.pow(z, 0.55), lod: Math.min(1, 0.075 * Math.pow(z, 1.45)),
    house: 7.4 * Math.pow(z, 0.6), sheep: 4.4 * Math.pow(z, 0.6), smallVillages: sc >= 2.6,
  };
};

// villageSprite exposed for the "pop" animation
export function villageSprite(place, sc, dpr) {
  const u = uq(q(sizes(sc).house * (place.prio >= 2 ? 1 : 0.8) * dpr));
  return cached('v:' + place.name + ':' + q(u), () => village(place, u));
}

export function* composeLand(world, lib, cv, V) {
  let tY = performance.now(); const tick = () => { const n = performance.now(); if (n - tY > 9) { tY = n; return true; } return false; };
  const g = cv.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
  const k = V.dpr, R = rng(99), W = cv.width, H = cv.height;
  const liftMax = lift(LEVELS.length - 1) * (1 + NORTH_BOOST) * V.s;
  const rect = [-20, -20, W + 20, H + 20], rectTall = [-20, -20, W + 20, H + 20 + liftMax];
  const ps = 0.55 * V.dpr * Math.pow(V.sc / 1.7, 0.3);
  // shared torn pieces, built once at level 0 and lifted onto each sheet
  const forest = tornGeom(world.forestRings, V, rectTall, 1.6 * k, 3); yield;
  const rock = tornGeom(world.rockRings, V, rectTall, 2.0 * k, 5);
  const fields = tornGeom(world.fields, V, rectTall, 1.0 * k, 11, true); yield;
  const rivers = riverGeom(world.rivers, V, rectTall);
  const shade = tornGeom(world.shadeRings, V, rectTall, 1.2 * k, 17); yield;
  const lit = tornGeom(world.litRings, V, rectTall, 1.2 * k, 23);
  yield;

  for (let i = 0; i < LEVELS.length; i++) {
    const sp = cutPath(world.sheets[i].rings, V, rect, i);
    if (!sp) continue;
    const L0 = LEVELS[i], L1 = LEVELS[i + 1] ?? 9999;
    g.save();
    // the sheet itself, scissor-cut, lifted a little off the one below
    g.save();
    g.shadowColor = SHADOW; g.shadowBlur = 5 * k; g.shadowOffsetX = 1.4 * k; g.shadowOffsetY = 2.4 * k;
    g.fillStyle = pat(SHEET_PAPER[i], ps, R() * 512, R() * 512, (R() - 0.5) * 30);
    g.globalAlpha = 0.95; g.fill(sp, 'evenodd');
    g.restore();
    g.save(); g.clip(sp, 'evenodd');
    // meadow quilt on the plain
    for (const f of fields) {
      if (f.lvl !== i && f.lvl !== i + 1) continue;
      const fr = geomPath([f], 'fringe', V, i), inn = geomPath([f], 'inner', V, i); if (!fr) continue;
      g.save(); g.shadowColor = SHADOW; g.shadowBlur = 2 * k; g.shadowOffsetX = 0.5 * k; g.shadowOffsetY = 0.9 * k;
      g.fillStyle = 'rgba(255,252,236,0.9)'; g.fill(fr); g.restore();
      g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.92;
      g.fillStyle = pat(f.paper, ps, f.seed * 4000, f.seed * 7000, f.seed * 90 - 45); g.fill(inn);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
      if (tick()) yield;
    }
    const band = (r) => r.hi >= L0 && r.lo <= L1;
    if (i >= 7) {
      const fr = geomPath(rock, 'fringe', V, i, band);
      if (fr) {
        g.save(); g.shadowColor = SHADOW; g.shadowBlur = 2.5 * k; g.shadowOffsetX = 0.6 * k; g.shadowOffsetY = 1.2 * k;
        g.fillStyle = 'rgba(255,253,244,0.92)'; g.fill(fr); g.restore();
        g.globalAlpha = 0.93; g.fillStyle = pat(i >= 7 ? 'lavender' : 'lilac', ps, R() * 512, R() * 512); g.fill(geomPath(rock, 'inner', V, i, band)); g.globalAlpha = 1;
      }
    }
    const ff = geomPath(forest, 'fringe', V, i, band);
    if (ff) {
      g.save(); g.shadowColor = SHADOW; g.shadowBlur = 3 * k; g.shadowOffsetX = 0.8 * k; g.shadowOffsetY = 1.5 * k;
      g.fillStyle = 'rgba(250,252,236,0.9)'; g.fill(ff); g.restore();
      g.globalAlpha = 0.94; g.fillStyle = pat(FOREST_PAPER(i), ps, R() * 512, R() * 512, (R() - 0.5) * 30); g.fill(geomPath(forest, 'inner', V, i, band)); g.globalAlpha = 1;
    }
    // translucent tissues: sunny yellow on slopes facing the light, lilac in the shade
    const lp = geomPath(lit, 'inner', V, i, band);
    if (lp) { g.globalAlpha = 0.26; g.fillStyle = pat('sun', ps, R() * 512, R() * 512); g.fill(lp); g.globalAlpha = 1; }
    const dp = geomPath(shade, 'inner', V, i, band);
    if (dp) {
      g.save(); g.globalCompositeOperation = 'multiply'; g.globalAlpha = 0.5; g.fillStyle = pat('cloudlilac', ps, R() * 512, R() * 512); g.fill(dp); g.restore();
      g.save(); g.globalAlpha = 0.5; g.lineWidth = 0.9 * k; g.strokeStyle = 'rgba(255,253,240,0.6)'; g.stroke(geomPath(shade, 'fringe', V, i, band)); g.restore();
    }
    const lakes = cutPath(world.lakeRings, V, rect, i);
    if (lakes) {
      g.save(); g.shadowColor = SHADOW; g.shadowBlur = 2 * k; g.shadowOffsetY = 1 * k;
      g.fillStyle = pat('water', ps, R() * 512, R() * 512); g.fill(lakes); g.restore(); rims(g, lakes, k);
    }
    if (rivers.length && i <= 4) {
      const rp = geomPath(rivers, 'inner', V, i);
      g.save(); g.shadowColor = SHADOW; g.shadowBlur = 2 * k; g.shadowOffsetX = 0.4 * k; g.shadowOffsetY = 1 * k;
      g.fillStyle = 'rgba(250,252,255,0.95)'; g.lineWidth = 1.6 * k; g.strokeStyle = 'rgba(250,252,255,0.95)'; g.stroke(rp); g.fill(rp); g.restore();
      g.fillStyle = pat('water', ps, R() * 512, R() * 512); g.fill(rp);
      g.strokeStyle = 'rgba(235,248,255,0.75)'; g.lineWidth = 0.9 * k; g.setLineDash([5 * k, 4 * k]); g.stroke(linePath(rivers, V, i)); g.setLineDash([]);
    }
    // glue wrinkles
    if (i <= 3) {
      g.lineCap = 'round';
      for (let w = 0; w < 6; w++) {
        const x = R() * W, y = R() * H, l = (20 + R() * 50) * k, a = R() * 3.14;
        g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a + 0.4) * l / 2, y + Math.sin(a + 0.4) * l / 2, x + Math.cos(a) * l, y + Math.sin(a) * l);
        g.strokeStyle = 'rgba(255,253,235,0.35)'; g.lineWidth = 1.2 * k; g.stroke();
        g.translate(0.8 * k, 0.8 * k); g.strokeStyle = 'rgba(50,40,100,0.12)'; g.stroke(); g.translate(-0.8 * k, -0.8 * k);
      }
    }
    g.restore();
    rims(g, sp, k * 1.1);
    g.restore();
    yield;
  }

  // upright things, back to front
  const S = sizes(V.sc);
  let n = 0;
  for (const o of world.objects) {
    if (o.kind === 'village') { if (o.place.prio < 2 && !S.smallVillages) continue; }
    else if (o.rank > S.lod && o.kind !== 'flowers') continue;
    const x = (o.gx - V.x0) * V.s, y = (o.py - V.y0) * V.s;
    if (x < -80 * k || x > W + 80 * k || y < -10 * k || y > H + 140 * k) continue;
    let sp;
    if (o.kind === 'village') { if (V.skip && V.skip === o.place.name) continue; sp = villageSprite(o.place, V.sc, k); }
    else if (o.kind === 'flock') { const u = uq(q(S.sheep * k)); sp = cached('f:' + (o.v % 6) + ':' + q(u), () => flock(o.v % 6, u)); }
    else if (o.kind === 'flowers') { if (o.rank > S.lod * 0.9) continue; const u = uq(q(S.sheep * 0.9 * k)); sp = cached('fl:' + o.v + ':' + q(u), () => flowers(o.v, u)); }
    else if (o.kind === 'herd') { const u = uq(q(S.sheep * 1.05 * k)); sp = cached('h:' + (o.v % 6) + ':' + q(u), () => herd(o.v % 6, u)); }
    else { const h = uq(q(S.tree * o.s * k * (o.kind === 'pine' || o.kind === 'poplar' ? 1.1 : 1))); sp = cached(o.kind + ':' + o.v + ':' + q(h), () => tree(o.kind, o.v, h)); }
    g.drawImage(sp.c, Math.round(x - sp.ax), Math.round(y - sp.ay));
    if ((++n & 15) === 0 && tick()) yield;
  }
  // atmospheric perspective: far = paler and bluer (only over the paper)
  g.globalCompositeOperation = 'source-atop';
  const y0 = (-40 - V.y0) * V.s, y1 = (95 - V.y0) * V.s;
  const hz = g.createLinearGradient(0, y0, 0, y1);
  hz.addColorStop(0, 'rgba(206,224,248,0.3)'); hz.addColorStop(0.45, 'rgba(214,228,246,0.12)'); hz.addColorStop(1, 'rgba(220,232,246,0)');
  g.fillStyle = hz; g.fillRect(0, 0, W, H);
  // warm sunlight from the top-left
  const sl = g.createRadialGradient(-W * 0.1, -H * 0.1, 0, -W * 0.1, -H * 0.1, Math.max(W, H) * 1.1);
  sl.addColorStop(0, 'rgba(255,240,180,0.20)'); sl.addColorStop(1, 'rgba(255,240,180,0)');
  g.fillStyle = sl; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'source-over';
}

// ---- distant ranges (own parallax layer) ------------------------------------------
export function* composeFar(lib, cv, V) {
  const g = cv.getContext('2d');
  g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height);
  const k = V.dpr, ps = 0.6 * V.dpr * Math.pow(V.sc / 1.7, 0.3);
  // far → near: snowy ranges, then green rolling hills with little fir woods
  const rows = [
    { base: -40, amp: 70, per: 62, paper: 'skypale', alpha: 0.86, haze: 0.42, seed: 3, peak: true },
    { base: -26, amp: 60, per: 52, paper: 'lavender', alpha: 0.93, haze: 0.28, seed: 8, peak: true },
    { base: -12, amp: 50, per: 44, paper: 'lilac', alpha: 0.97, haze: 0.16, seed: 13, peak: true },
    { base: 6, amp: 40, per: 46, paper: 'olive', alpha: 1, haze: 0.2, seed: 21, peak: false },
    { base: 30, amp: 34, per: 40, paper: 'grass', alpha: 1, haze: 0.1, seed: 27, peak: false },
    { base: 56, amp: 28, per: 34, paper: 'fresh', alpha: 1, haze: 0.03, seed: 33, peak: false },
  ];
  const X = (x) => (x - V.x0) * V.s, Y = (y) => (y - V.y0) * V.s;
  const x0 = V.x0 - 10, x1 = V.x0 + cv.width / V.s + 10;
  const ymin = V.y0, ymax = V.y0 + cv.height / V.s;
  for (const r of rows) {
    if (r.base - r.amp > ymax || r.base + 400 < ymin) continue;
    const R = rng(r.seed * 31);
    const peaks = [];
    for (let x = -120; x < 760; x += r.per * (0.7 + R() * 0.6)) { const h = r.amp * (0.45 + R() * 0.55); peaks.push({ x, h, w: h * (r.peak ? 1.0 + R() * 0.7 : 1.6 + R() * 0.8), sk: (R() - 0.5) * 0.3 }); }
    const prof = (x) => { let m = 0; for (const p of peaks) { let u = (x - p.x) / p.w; u = u < 0 ? u * (1 + p.sk) : u * (1 - p.sk); const a = Math.abs(u); if (a < 1) { const v = r.peak ? p.h * Math.pow(1 - a, 1.35) * (1 - 0.12 * Math.exp(-a * a * 60)) : p.h * (0.5 + 0.5 * Math.cos(Math.PI * a)); if (v > m) m = v; } } return m + (r.peak ? 2.5 * Math.sin(x * 0.9 + r.seed) : 0); };
    const p = new Path2D(), st = Math.max(0.4, 2 * k / V.s);
    p.moveTo(X(x0), Y(r.base + 400));
    for (let x = x0; x <= x1; x += st) p.lineTo(X(x), Y(r.base - prof(x)));
    p.lineTo(X(x1), Y(r.base + 400)); p.closePath();
    g.save(); g.shadowColor = SHADOW; g.shadowBlur = 6 * k; g.shadowOffsetX = 1.5 * k; g.shadowOffsetY = 2 * k;
    g.globalAlpha = r.alpha; g.fillStyle = pat(r.paper, ps, R() * 512, R() * 512); g.fill(p); g.restore();
    g.save(); g.clip(p);
    for (const pk of peaks) {
      if (X(pk.x + pk.w) < 0 || X(pk.x - pk.w) > cv.width) continue;
      const ax = pk.x, ay = r.base - prof(pk.x);
      // shaded right flank (light comes from the top-left)
      const sh = new Path2D(), pf = (x) => { let u = (x - pk.x) / pk.w; u = u < 0 ? u * (1 + pk.sk) : u * (1 - pk.sk); const a = Math.min(1, Math.abs(u)); return r.peak ? pk.h * Math.pow(1 - a, 1.35) : pk.h * (0.5 + 0.5 * Math.cos(Math.PI * a)); };
      if (r.peak) {
        sh.moveTo(X(ax), Y(ay)); for (let x = ax; x <= ax + pk.w; x += Math.max(0.5, st * 2)) sh.lineTo(X(x), Y(r.base - pf(x))); sh.lineTo(X(ax + pk.w), Y(r.base + 60)); sh.lineTo(X(ax + pk.w * 0.08), Y(r.base + 60)); sh.closePath();
        g.fillStyle = 'rgba(58,48,128,0.17)'; g.fill(sh);
      }
      if (r.peak && pk.h > r.amp * 0.62) {
        // snow cap cut from white paper with a wavy lower edge
        const depth = pk.h * (0.26 + R() * 0.1), cap = new Path2D();
        cap.moveTo(X(ax - pk.w), Y(ay - 30));
        const n = 9;
        let px0 = X(ax - pk.w * 0.75), py0 = Y(ay + depth * 0.8);
        cap.lineTo(px0, py0);
        for (let j = 1; j <= n; j++) { const f = j / n, xx = ax - pk.w * 0.75 + f * pk.w * 1.5, yy = ay + depth * (0.75 + 0.3 * Math.sin(f * 9 + pk.x)); const mx = (px0 + X(xx)) / 2; cap.quadraticCurveTo(mx, Y(yy + depth * (0.28 + 0.12 * Math.sin(j * 2.3 + pk.x))), X(xx), Y(yy)); px0 = X(xx); }
        cap.lineTo(X(ax + pk.w), Y(ay - 30)); cap.closePath();
        g.save(); g.shadowColor = SHADOW; g.shadowBlur = 3 * k; g.shadowOffsetX = 0.8 * k; g.shadowOffsetY = 1.4 * k;
        g.fillStyle = pat('snow', ps, R() * 512, R() * 512); g.fill(cap); g.restore();
        g.fillStyle = 'rgba(120,140,210,0.2)'; g.beginPath(); g.moveTo(X(ax), Y(ay)); g.lineTo(X(ax + pk.w), Y(ay + depth * 1.6)); g.lineTo(X(ax + pk.w * 0.1), Y(ay + depth * 1.6)); g.closePath(); g.fill();
      }
    }
    g.restore();
    rims(g, p, k);
    if (!r.peak) {
      // little fir woods stamped along the hill tops
      const th = uq(q(sizes(V.sc).tree * 0.8 * k * (0.7 + r.base / 160)));
      const stamps = [];
      for (const pk of peaks) {
        if (R() < 0.35) continue;
        const n = 2 + Math.floor(R() * 6), c = pk.x + (R() - 0.5) * pk.w * 0.6;
        for (let j = 0; j < n; j++) { const x = c + (R() - 0.5) * pk.w * 0.5; stamps.push([x, r.base - prof(x) + 2 + R() * 6]); }
      }
      stamps.sort((a, b) => a[1] - b[1]);
      for (const [x, y] of stamps) { const v = Math.floor(R() * 4), sp = cached('fir:' + v + ':' + q(th), () => tree('fir', v, th)); const xx = X(x), yy = Y(y); if (xx < -40 || xx > cv.width + 40) continue; g.drawImage(sp.c, Math.round(xx - sp.ax), Math.round(yy - sp.ay)); }
    }
    g.save(); g.clip(p); g.fillStyle = `rgba(214,230,250,${r.haze})`; g.fillRect(0, 0, cv.width, cv.height); g.restore();
    yield;
  }
}
