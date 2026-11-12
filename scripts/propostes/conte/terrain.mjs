// Stage 1 — everything that lives in map space (z11 mosaic pixels): filled elevation, the territory
// mask and its distance field, land-cover hints read from the orthophoto, lakes, and the stream
// network derived from the elevation model by flow accumulation.
import { loadSources, DW, DH } from './load.mjs';
import { blur, up2, distanceTo, clamp, sstep } from './util.mjs';

export const CELL = 56.4;          // metres per z11 pixel at this latitude

export async function buildTerrain() {
  const { dem, inset, photo, PW, PH } = await loadSources();
  const N = DW * DH;

  // --- mask: inside the outline, holes filled ---------------------------------------------
  const inside = new Uint8Array(N);
  for (let i = 0; i < N; i++) inside[i] = inset[i] > 10 ? 1 : 0;
  { // flood the outside from the image border; whatever is left unreached is a hole → inside
    const out = new Uint8Array(N), st = [];
    for (let x = 0; x < DW; x++) st.push(x, (DH - 1) * DW + x);
    for (let y = 0; y < DH; y++) st.push(y * DW, y * DW + DW - 1);
    while (st.length) { const i = st.pop(); if (out[i] || inside[i]) continue; out[i] = 1; const x = i % DW, y = (i / DW) | 0; if (x > 0) st.push(i - 1); if (x < DW - 1) st.push(i + 1); if (y > 0) st.push(i - DW); if (y < DH - 1) st.push(i + DW); }
    for (let i = 0; i < N; i++) if (!out[i]) inside[i] = 1;
  }
  const dOut = distanceTo(inside, DW, DH);                       // 0 inside, grows outwards
  const outside = new Uint8Array(N); for (let i = 0; i < N; i++) outside[i] = inside[i] ? 0 : 1;
  const dIn = distanceTo(outside, DW, DH);                       // 0 outside, grows inwards

  // --- elevation: extend the surface a little beyond the outline so the painted edge can fade ---
  const H = new Float32Array(N); const known = new Uint8Array(N);
  for (let i = 0; i < N; i++) { if (dem[i] > 10 && dOut[i] <= 3.5) { H[i] = dem[i]; known[i] = 1; } }   // the outer rim of the tiles is blended towards 0 m: do not trust it
  for (let ring = 0; ring < 34; ring++) {
    const add = [];
    for (let y = 1; y < DH - 1; y++) for (let x = 1; x < DW - 1; x++) {
      const i = y * DW + x; if (known[i]) continue;
      let s = 0, n = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const j = i + dy * DW + dx; if (known[j]) { s += H[j]; n++; } }
      if (n >= 2) add.push(i, s / n);
    }
    for (let a = 0; a < add.length; a += 2) { H[add[a]] = add[a + 1]; known[add[a]] = 1; }
  }
  for (let i = 0; i < N; i++) if (!known[i]) H[i] = 1500;
  const Hs = blur(H, DW, DH, 0.75);
  const H2 = up2(Hs, DW, DH);                                    // 2560×2048, fine relief
  const HB2 = up2(blur(H, DW, DH, 2.6), DW, DH);                 // broad forms, for the big light/shade masses
  const W2 = DW * 2, Hh2 = DH * 2;

  // --- orthophoto hints (2 px per z11 px) ----------------------------------------------------
  const lum = new Float32Array(W2 * Hh2), has = new Uint8Array(W2 * Hh2), warm = new Float32Array(W2 * Hh2);
  for (let i = 0; i < W2 * Hh2; i++) {
    const r = photo.data[i * 4], g = photo.data[i * 4 + 1], b = photo.data[i * 4 + 2], a = photo.data[i * 4 + 3];
    has[i] = a > 200 ? 1 : 0; lum[i] = 0.3 * r + 0.59 * g + 0.11 * b; warm[i] = (r - b) / (lum[i] + 1);
  }
  // slope (degrees) at 2×
  const slope = new Float32Array(W2 * Hh2);
  for (let y = 1; y < Hh2 - 1; y++) for (let x = 1; x < W2 - 1; x++) {
    const i = y * W2 + x, gx = (H2[i + 1] - H2[i - 1]) / CELL, gy = (H2[i + W2] - H2[i - W2]) / CELL;   // 2 samples apart = 1 z11 px
    slope[i] = (Math.atan(Math.hypot(gx, gy)) * 180) / Math.PI;
  }
  const slopeS = blur(slope, W2, Hh2, 2.5);
  // the farmed plain: gentle ground below ~1650 m
  const plainRaw = new Float32Array(W2 * Hh2);
  for (let i = 0; i < W2 * Hh2; i++) plainRaw[i] = sstep(9.5, 5.5, slopeS[i]) * sstep(1700, 1560, H2[i]);
  const plain = blur(plainRaw, W2, Hh2, 3);
  // forest: dark canopy in the photograph, under the tree line, off the farmed plain
  // (the southern half of the photograph is a darker, browner survey than the northern one: tell them apart
  //  by their broad warmth and move the threshold accordingly)
  const warmBroad = blur(warm, W2, Hh2, 9);
  const forestRaw = new Float32Array(W2 * Hh2);
  for (let i = 0; i < W2 * Hh2; i++) {
    if (!has[i]) continue;
    const south = sstep(0.2, 0.3, warmBroad[i]);
    const dark = sstep(80 - 21 * south, 58 - 20 * south, lum[i]);
    forestRaw[i] = dark * sstep(2400, 2230, H2[i]) * (1 - 0.85 * plain[i]);
  }
  const forest = blur(forestRaw, W2, Hh2, 1.6);
  const lumS = blur(lum, W2, Hh2, 1.2);
  const warmS = blur(warm, W2, Hh2, 1.2);

  // --- lakes: very dark, bluish, perfectly level patches up in the mountains ------------------------------
  const lakeRaw = new Float32Array(W2 * Hh2);
  for (let y = 2; y < Hh2 - 2; y++) for (let x = 2; x < W2 - 2; x++) {
    const i = y * W2 + x; if (!has[i]) continue;
    const r = photo.data[i * 4], b = photo.data[i * 4 + 2];
    if (lum[i] < 52 && b >= r - 2 && slope[i] < 2.2 && H2[i] > 1500) lakeRaw[i] = 1;
  }
  { // keep only sizeable connected patches
    const seen = new Uint8Array(W2 * Hh2);
    for (let s = 0; s < W2 * Hh2; s++) {
      if (!lakeRaw[s] || seen[s]) continue;
      const comp = [s], st = [s]; seen[s] = 1;
      while (st.length) { const i = st.pop(); for (const d of [-1, 1, -W2, W2]) { const j = i + d; if (lakeRaw[j] && !seen[j]) { seen[j] = 1; st.push(j); comp.push(j); } } }
      if (comp.length < 60) for (const i of comp) lakeRaw[i] = 0;
    }
  }
  const lake = blur(lakeRaw, W2, Hh2, 1.1);
  const lakes = []; // centroids, for naming
  {
    const seen = new Uint8Array(W2 * Hh2);
    for (let s = 0; s < W2 * Hh2; s++) {
      if (!lakeRaw[s] || seen[s]) continue;
      let sx = 0, sy = 0, n = 0; const st = [s]; seen[s] = 1;
      while (st.length) { const i = st.pop(); sx += i % W2; sy += (i / W2) | 0; n++; for (const d of [-1, 1, -W2, W2]) { const j = i + d; if (lakeRaw[j] && !seen[j]) { seen[j] = 1; st.push(j); } } }
      lakes.push({ mx: sx / n / 2, my: sy / n / 2, area: n / 4 });
    }
  }

  // --- streams: priority-flood from the rim of the territory, then accumulate ------------------
  const flowTo = new Int32Array(N).fill(-1), order = [], acc = new Float32Array(N), visited = new Uint8Array(N);
  { // binary heap of [level, index]
    const hk = [], hi = [];
    const push = (k, i) => { let n = hk.length; hk.push(k); hi.push(i); while (n > 0) { const p = (n - 1) >> 1; if (hk[p] <= k) break; hk[n] = hk[p]; hi[n] = hi[p]; n = p; } hk[n] = k; hi[n] = i; };
    const pop = () => { const top = hi[0], k = hk.pop(), i = hi.pop(); const len = hk.length; if (len) { let n = 0; for (;;) { let c = n * 2 + 1; if (c >= len) break; if (c + 1 < len && hk[c + 1] < hk[c]) c++; if (hk[c] >= k) break; hk[n] = hk[c]; hi[n] = hi[c]; n = c; } hk[n] = k; hi[n] = i; } return top; };
    const level = new Float32Array(N);
    for (let y = 1; y < DH - 1; y++) for (let x = 1; x < DW - 1; x++) {
      const i = y * DW + x; if (!inside[i]) continue;
      if (!inside[i - 1] || !inside[i + 1] || !inside[i - DW] || !inside[i + DW]) { visited[i] = 1; level[i] = Hs[i]; push(Hs[i], i); }
    }
    const nb = [-1, 1, -DW, DW, -DW - 1, -DW + 1, DW - 1, DW + 1], nd = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];
    while (hk.length) {
      const i = pop(); order.push(i);
      for (let q = 0; q < 8; q++) { const j = i + nb[q]; if (!inside[j] || visited[j]) continue; visited[j] = 1; flowTo[j] = i; level[j] = Math.max(Hs[j], level[i]); push(level[j] + nd[q] * 0.001, j); }
    }
    for (let i = 0; i < N; i++) if (inside[i]) acc[i] = 1;
    for (let q = order.length - 1; q >= 0; q--) { const i = order[q]; if (flowTo[i] >= 0) acc[flowTo[i]] += acc[i]; }
  }
  const T = 1700;
  const kids = new Int32Array(N);   // number of stream children
  for (let i = 0; i < N; i++) if (acc[i] >= T && flowTo[i] >= 0) kids[flowTo[i]]++;
  const claimed = new Uint8Array(N), heads = [];
  for (let i = 0; i < N; i++) if (acc[i] >= T && kids[i] === 0) heads.push(i);
  // longest first, so main stems stay in one piece
  const lenOf = (i) => { let n = 0; while (i >= 0) { n++; i = flowTo[i]; } return n; };
  heads.sort((a, b) => lenOf(b) - lenOf(a));
  const rivers = [];
  for (const hd of heads) {
    const pts = []; let i = hd;
    while (i >= 0) { pts.push([(i % DW) + 0.5, ((i / DW) | 0) + 0.5, acc[i]]); if (claimed[i]) break; claimed[i] = 1; i = flowTo[i]; }
    if (pts.length < 6) continue;
    // smooth the staircase of cell centres
    let p = pts;
    for (let it = 0; it < 3; it++) { const q = p.map((v) => v.slice()); for (let k = 1; k < p.length - 1; k++) { q[k][0] = (p[k - 1][0] + 2 * p[k][0] + p[k + 1][0]) / 4; q[k][1] = (p[k - 1][1] + 2 * p[k][1] + p[k + 1][1]) / 4; } p = q; }
    rivers.push(p);
  }

  return { DW, DH, W2, Hh2, warmBroad, inside, dOut, dIn, H, Hs, H2, HB2, slope: slopeS, plain, forest, lum: lumS, warm: warmS, has, lake, lakes, rivers, acc, photo };
}
