// Stage 4 — the drawn things. Everything is placed in picture space (so it is evenly spaced on the
// page and only ever stands on ground that is actually visible), then sorted back to front.
import { clamp, mulberry, sstep, vnoise } from './util.mjs';
import { MX0, MY0, MY1, S } from './project.mjs';
import { landAt, toneAt, fieldAt } from './ground.mjs';
import { KIND } from '../../../public/propostes/conte/draw.js';

export function placeStamps(T, P, G, R, places) {
  const W = R.W / R.scale, Hh = R.Hh / R.scale, rnd = mulberry(20261112);
  const mapAt = (wx, wy) => {       // world → map point seen there (or null)
    const x = Math.floor(wx * R.scale), y = Math.floor(wy * R.scale);
    if (x < 0 || y < 0 || x >= R.W || y >= R.Hh) return null;
    const my = R.src[y * R.W + x]; if (Number.isNaN(my)) return null;
    const mx = MX0 + wx / S; if (P.dout(mx, my) > 0.3) return null;
    return [mx, my];
  };
  const out = [];   // [x, y, kind, size]
  // occupancy grid for spacing
  const CS = 2, gw = Math.ceil(W / CS), gh = Math.ceil(Hh / CS), grid = new Float32Array(gw * gh * 3).fill(-1);   // x,y,r per cell (one point per cell is enough at this cell size)
  const free = (x, y, r) => {
    const R2 = Math.ceil((r + 8) / CS), cx = Math.floor(x / CS), cy = Math.floor(y / CS);
    for (let j = Math.max(0, cy - R2); j <= Math.min(gh - 1, cy + R2); j++) for (let i = Math.max(0, cx - R2); i <= Math.min(gw - 1, cx + R2); i++) {
      const o = (j * gw + i) * 3; if (grid[o + 2] < 0) continue;
      const d = Math.hypot(grid[o] - x, (grid[o + 1] - y) * 1.25), need = Math.max(r, grid[o + 2]);
      if (d < need) return false;
    }
    return true;
  };
  const occupy = (x, y, r) => { const o = (Math.floor(y / CS) * gw + Math.floor(x / CS)) * 3; grid[o] = x; grid[o + 1] = y; grid[o + 2] = r; };
  const put = (x, y, kind, size) => out.push([x, y, kind, size]);
  const far = (my) => clamp(1 - (my - MY0) / (MY1 - MY0), 0, 1);

  // --- villages ------------------------------------------------------------------------------
  const placed = [];
  for (const p of [...places].sort((a, b) => b.priority - a.priority)) {
    // foot of the village on the page; if a ridge hides it, slide south until it shows
    let mx = p.mx, my = p.my, wx = P.wx(mx), wy = P.wy(mx, my), ok = false;
    for (let k = 0; k < 60; k++) { const m = mapAt(wx, wy); if (m && Math.abs(m[1] - my) < 0.8) { ok = true; break; } my += 0.25; wy = P.wy(mx, my); }
    if (!ok) { my = p.my; wy = P.wy(mx, my); }
    const n = [0, 3, 6, 11, 26][p.priority], rad = [0, 5.5, 8, 11.5, 21][p.priority];
    const hs = [];
    if (p.priority === 4) { put(wx - 3, wy - rad * 0.62, KIND.pond, 1.15); occupy(wx - 3, wy - rad * 0.62 - 2, 8); }
    if (p.priority >= 2) { const big = p.priority >= 3; hs.push([wx, wy, big ? KIND.church : KIND.chapel, p.priority === 4 ? 1.12 : big ? 0.95 : 0.9]); }
    let tries = 0;
    while (hs.length < n + (p.priority >= 2 ? 1 : 0) && tries++ < 400) {
      const a = rnd() * 6.2832, d = Math.sqrt(rnd()) * rad, x = wx + Math.cos(a) * d, y = wy + Math.sin(a) * d * 0.62;
      const m = mapAt(x, y); if (!m) continue;
      const L = landAt(T, G, m[0], m[1]); if (L.kind >= 3) continue;
      if (Math.abs(m[1] - my) > rad * 0.9) continue;      // not across a ridge
      let clash = false; for (const h of hs) if (Math.abs(h[0] - x) < 4.6 && Math.abs(h[1] - y) < 2.5) { clash = true; break; }
      if (clash) continue;
      const kind = rnd() < 0.5 ? 0 : rnd() < 0.75 ? 1 : 2, roof = rnd() < 0.5 ? 0 : rnd() < 0.5 ? 2 : rnd() < 0.65 ? 1 : 3, flip = rnd() < 0.5 ? 1 : 0;
      hs.push([x, y, KIND[`house${kind}${roof}${flip}`], 0.82 + rnd() * 0.3]);
    }
    for (const h of hs) { put(h[0], h[1], h[2], h[3]); occupy(h[0], h[1] - 1.5, 4.2); }
    placed.push({ ...p, x: wx, y: wy, rad });
  }

  // --- everything that grows -----------------------------------------------------------------
  const darts = (count, fn) => { for (let i = 0; i < count; i++) { const x = rnd() * W, y = rnd() * Hh, m = mapAt(x, y); if (m) fn(x, y, m[0], m[1]); } };
  const firKind = (mx, my, shape) => { const f = far(my), t = toneAt(T, G, mx, my); const tone = f > 0.72 && rnd() < (f - 0.72) * 3.2 ? 3 : t >= 2 ? 0 : t === 1 ? 1 : 2; return KIND[`fir${shape}${tone}`]; };
  const leafKind = (mx, my) => { const t = toneAt(T, G, mx, my); return KIND[`tree${rnd() < 0.5 ? 0 : 1}${far(my) > 0.75 ? 2 : t >= 1 ? 0 : 1}`]; };
  // forests
  darts(Math.round(W * Hh * 1.15), (x, y, mx, my) => {
    const L = landAt(T, G, mx, my); if (L.kind !== 2) return;
    const dense = sstep(0.5, 0.85, L.forest), r = 3.9 - dense * 0.75;
    if (!free(x, y, r)) return;
    const high = sstep(1900, 2350, L.h), low = L.h < 1300;
    const size = (0.78 + rnd() * 0.36) * (1 - 0.25 * high);
    if (low && rnd() < 0.6) put(x, y, leafKind(mx, my), size * 0.95);
    else put(x, y, firKind(mx, my, rnd() < 0.5 ? 0 : rnd() < 0.6 ? 1 : 2), size);
    occupy(x, y, r);
  });
  // trees along the rivers of the plain, and bushes on the hedges
  darts(Math.round(W * Hh * 0.6), (x, y, mx, my) => {
    const L = landAt(T, G, mx, my);
    if (L.kind === 1 || L.kind === 0) {
      if (L.bank > 0.25 && L.h < 1500 && rnd() < 0.5) { if (free(x, y, 3.6)) { put(x, y, leafKind(mx, my), 0.72 + rnd() * 0.3); occupy(x, y, 3.6); } return; }
    }
    if (L.kind === 1) { const f = fieldAt(T, G, mx, my); if (f.edge < 0.32 && f.hedge && free(x, y, 2.7)) { if (rnd() < 0.3) put(x, y, leafKind(mx, my), 0.6 + rnd() * 0.2); else put(x, y, KIND[`bush${rnd() < 0.6 ? 0 : 1}`], 0.8 + rnd() * 0.4); occupy(x, y, 2.7); } }
  });
  // lone trees on the meadows, boulders up high, haystacks on the stubble
  darts(Math.round(W * Hh * 0.12), (x, y, mx, my) => {
    const L = landAt(T, G, mx, my);
    if (L.kind === 0 && L.hs < 2150) {
      const r = 9 + 14 * vnoise(mx * 0.08, my * 0.08, 61);
      if (!free(x, y, r)) return;
      if (L.h < 1350 && rnd() < 0.55) put(x, y, leafKind(mx, my), 0.8 + rnd() * 0.3); else put(x, y, firKind(mx, my, rnd() < 0.5 ? 0 : 2), 0.75 + rnd() * 0.3);
      occupy(x, y, r);
    } else if (L.kind === 3 && rnd() < 0.25) { if (free(x, y, 9)) { put(x, y, KIND.boulder, 0.7 + rnd() * 0.5); occupy(x, y, 9); } }
    else if (L.kind === 1) { const f = fieldAt(T, G, mx, my); if ((f.cls === 2 || f.cls === 3) && f.edge > 0.7 && free(x, y, 7)) { put(x, y, KIND.hay, 0.8 + rnd() * 0.3); occupy(x, y, 7); } }
  });
  // flocks on the high pastures, cattle on the valley meadows
  const herd = (count, okFn, make, n0, n1, spread) => {
    let done = 0, tries = 0; const centres = [];
    while (done < count && tries++ < count * 400) {
      const x = rnd() * W, y = rnd() * Hh, m = mapAt(x, y); if (!m) continue;
      const L = landAt(T, G, m[0], m[1]); if (!okFn(L, m)) continue;
      if (!free(x, y, 6) || centres.some((c) => Math.hypot(c[0] - x, c[1] - y) < 70)) continue;
      const n = n0 + Math.floor(rnd() * (n1 - n0 + 1)); let k = 0;
      for (let i = 0; i < n * 6 && k < n; i++) {
        const xx = x + (rnd() - 0.5) * spread * 2, yy = y + (rnd() - 0.5) * spread, mm = mapAt(xx, yy); if (!mm) continue;
        const LL = landAt(T, G, mm[0], mm[1]); if (!okFn(LL, mm) || !free(xx, yy, 3.2)) continue;
        put(xx, yy, make(), 1.2 + rnd() * 0.35); occupy(xx, yy, 3.2); k++;
      }
      if (k) { centres.push([x, y]); done++; }
    }
  };
  herd(70, (L) => L.kind === 0 && L.h > 1550 && L.hs < 2420 && L.slope < 24, () => KIND[`sheep${rnd() < 0.5 ? 0 : 1}${rnd() < 0.12 ? 1 : 0}`], 5, 10, 11);
  herd(60, (L, m) => (L.kind === 0 && L.h < 1550 && L.slope < 14) || (L.kind === 1 && [0, 1, 5].includes(fieldAt(T, G, m[0], m[1]).cls) && fieldAt(T, G, m[0], m[1]).edge > 0.5), () => KIND[`cow${rnd() < 0.5 ? 0 : 1}${rnd() < 0.45 ? 1 : 0}`], 3, 6, 11);
  // flowers in the sun
  darts(Math.round(W * Hh * 0.2), (x, y, mx, my) => {
    const L = landAt(T, G, mx, my); if (L.kind !== 0 || L.hs > 2380) return;
    const patch = vnoise(mx * 0.16, my * 0.16, 71); if (patch < 0.48) return;
    if (!free(x, y, 3.4)) return;
    const c = patch > 0.75 ? (rnd() < 0.6 ? 2 : 4) : rnd() < 0.5 ? 0 : rnd() < 0.75 ? 1 : 3;
    put(x, y, KIND[`flowers${c}`], 0.75 + rnd() * 0.4); occupy(x, y, 3.4);
  });

  // pen marks: tufts of grass on the meadows, little crags on the rock
  darts(Math.round(W * Hh * 0.5), (x, y, mx, my) => {
    const L = landAt(T, G, mx, my);
    if (L.kind === 0) {
      if (!free(x, y, 5)) return;
      const t = toneAt(T, G, mx, my);
      put(x, y, KIND[`tuft${L.hs > 2020 ? 2 : t >= 2 ? (rnd() < 0.5 ? 1 : 0) : 0}${rnd() < 0.5 ? 0 : 1}`], 0.8 + rnd() * 0.5); occupy(x, y, 5);
    } else if (L.kind === 3) { if (!free(x, y, 4.6)) return; put(x, y, KIND[`crag${rnd() < 0.5 ? 0 : 1}`], 0.8 + rnd() * 0.7); occupy(x, y, 4.6); }
  });

  out.sort((a, b) => a[1] - b[1]);
  return { stamps: out, placed };
}
