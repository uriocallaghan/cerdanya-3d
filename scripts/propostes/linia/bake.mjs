// «Línia clara» — offline vectorisation. DEM + orthophoto → one compact JSON of
// clean closed paths (public/propostes/linia/linia.json).
//   node scripts/propostes/linia/bake.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { PUB, loadMosaic, boxBlur, despeckle, vectorise, smoothLine, enc, mulberry, ringArea, sampleBil } from './lib.mjs';
import { buildSource, GW, GH, CW, CH, CX0, CY0, C, toG } from './source.mjs';
import { project, toScreen, K, E } from './project.mjs';
import { streams } from './hydro.mjs';
import { slic, mergeSmall, tracePolys } from './fields.mjs';

const T0 = Date.now(), log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1) + 's', ...a);
const Q = 4; // output quantisation: 1/4 px
const S = await buildSource(); log('source');
const P = project(S.hG); const { SW, SH, src } = P; log('projected', SW, SH);
const N = SW * SH;

// ------------------------------------------------------------------ terrain stack
const clsS = toScreen(P, S.cls, C.SKY);
const layers = [];
for (let c = C.OUT_LO; c <= C.SNOW; c++) {
  const m = new Uint8Array(N); for (let i = 0; i < N; i++) m[i] = clsS[i] >= c ? 1 : 0;
  despeckle(m, SW, SH, c >= C.ROCK ? 60 : 220);
  const rings = vectorise(m, SW, SH, { win: c === C.OUT_LO ? 3 : 4, tol: c <= C.OUT_HI ? 0.8 : 0.55, minArea: 40 });
  layers.push({ c, rings: rings.map((r) => enc(r, Q)) });
  log('layer', c, rings.length, rings.reduce((a, r) => a + r.length, 0));
}
const insideS = new Uint8Array(N); for (let i = 0; i < N; i++) insideS[i] = clsS[i] >= C.PLAIN ? 1 : 0;

// ------------------------------------------------------------------ overlays
const forestS = toScreen(P, S.forest); despeckle(forestS, SW, SH, 260);
const forest = vectorise(forestS, SW, SH, { win: 3, tol: 0.5, minArea: 120 });
log('forest rings', forest.length, forest.reduce((a, r) => a + r.length, 0));

const shS = toScreen(P, S.shadow);
const shIn = new Uint8Array(N); // the outland stays flat: no shadow shapes there
for (let i = 0; i < N; i++) if (shS[i] && insideS[i]) shIn[i] = 1;
despeckle(shIn, SW, SH, 300);
const shadow = vectorise(shIn, SW, SH, { win: 4, tol: 0.55, minArea: 150 });
log('shadow rings', shadow.length);

const lakeS = toScreen(P, S.lake); despeckle(lakeS, SW, SH, 30);
const lakes = vectorise(lakeS, SW, SH, { win: 3, tol: 0.4, minArea: 30 });
log('lakes', lakes.length);

// ------------------------------------------------------------------ ink: occlusion contours
// wherever two vertically adjacent screen pixels come from far-apart ground rows a
// nearer ridge hides what lies behind it: that edge is a silhouette line.
const lines = [], occ = new Uint8Array(N);
{
  const THR = 9; let active = [];
  const done = [];
  for (let x = 0; x < SW; x++) {
    const pts = [];
    for (let y = 1; y < SH; y++) { const s1 = src[y * SW + x]; if (s1 < 0) continue; const s0 = src[(y - 1) * SW + x]; const D = s0 < 0 ? 400 : s1 - s0; if (D > THR) pts.push({ y, D, sky: s0 < 0, in: insideS[y * SW + x] }); }
    const next = [];
    for (const ch of active) { let best = null, bd = 2.6; for (const p of pts) { if (p.used) continue; const d = Math.abs(p.y - ch.y); if (d < bd && p.sky === ch.sky) { bd = d; best = p; } }
      if (best) { best.used = 1; ch.pts.push([x + 0.5, best.y]); ch.y = best.y; ch.D += best.D; ch.inN += best.in; next.push(ch); } else done.push(ch); }
    for (const p of pts) if (!p.used) next.push({ pts: [[x + 0.5, p.y]], y: p.y, D: p.D, inN: p.in, sky: p.sky });
    active = next;
  }
  done.push(...active);
  for (const ch of done) {
    const n = ch.pts.length; if (n < 12) continue;
    const D = ch.D / n, inside = ch.inN / n > 0.5;
    if (!ch.sky && n < 26 && D < 20) continue;
    const w = ch.sky ? 3 : D > 55 ? 2 : D > 22 ? 1 : 0;
    lines.push({ w, o: inside ? 0 : 1, t: 0, p: enc(smoothLine(ch.pts, 3, 0.5), Q) });
    for (const [px, py] of ch.pts) for (let dy = -4; dy <= 4; dy++) for (let dx = -2; dx <= 2; dx++) { const xx = Math.round(px + dx), yy = Math.round(py + dy); if (xx >= 0 && yy >= 0 && xx < SW && yy < SH) occ[yy * SW + xx] = 1; }
  }
  log('occlusion lines', lines.length, lines.reduce((a, l) => a + l.p.length / 2, 0));
}

// ------------------------------------------------------------------ rivers, gully creases, ridgelines
const rivers = [];
{
  const toRuns = (pts, tolVis, avoidOcc, keep) => { // DEM-px polyline → visible screen runs
    const g = pts.map(([x, y]) => [x * 2 + 1, y * 2 + 1]);
    const sm = g.map((p, i) => { if (i === 0 || i === g.length - 1) return p; const a = g[Math.max(0, i - 2)], b = g[Math.max(0, i - 1)], c = g[Math.min(g.length - 1, i + 1)], d = g[Math.min(g.length - 1, i + 2)]; return [(a[0] + b[0] + p[0] + c[0] + d[0]) / 5, (a[1] + b[1] + p[1] + c[1] + d[1]) / 5]; });
    const runs = []; let run = [];
    const flush = () => { if (run.length >= 3) runs.push(run); run = []; };
    for (const [gx, gy] of sm) { const y = P.Y(gx, gy); let ok = P.visible(gx, gy, tolVis) && (!keep || keep(gx, gy)); if (ok && avoidOcc && occ[Math.round(y) * SW + Math.round(gx)]) ok = false; if (ok) run.push([gx, y]); else flush(); }
    flush(); return runs;
  };
  const { segs } = streams(S.h, CW, CH, S.inside, 110);
  let amax = 0; for (const s of segs) amax = Math.max(amax, s.acc);
  const notPlain = (gx, gy) => !S.plain[Math.round(gy) * GW + Math.round(gx)] && S.slopeL[Math.round(gy) * GW + Math.round(gx)] > 0.12;
  let nc = 0, nr = 0;
  for (const s of segs) {
    if (s.acc >= 1000) continue;
    if (s.pts.length >= 7) for (const run of toRuns(s.pts, 3, true, notPlain)) if (run.length >= 10) { lines.push({ w: 0, o: 0, t: 2, p: enc(smoothLine(run, 2, 0.5), Q) }); nc++; }
  }
  for (const s of streams(S.h, CW, CH, S.inside, 1000).segs) { const w = s.acc > 70000 ? 3 : s.acc > 18000 ? 2 : s.acc > 4500 ? 1 : 0; for (const run of toRuns(s.pts, 5, false)) rivers.push({ w, p: enc(smoothLine(run, 1, 0.45), Q) }); }
  // ridgelines: the streams of the upside-down relief
  const neg = new Float32Array(CW * CH); for (let i = 0; i < CW * CH; i++) neg[i] = 5000 - S.h[i];
  const rid = streams(neg, CW, CH, S.inside, 70);
  for (const s of rid.segs) { if (s.pts.length < 6) continue; for (const run of toRuns(s.pts, 3, true, notPlain)) if (run.length >= 9) { lines.push({ w: s.acc > 900 ? 1 : 0, o: 0, t: 1, p: enc(smoothLine(run, 2, 0.5), Q) }); nr++; } }
  log('rivers', rivers.length, 'max acc', amax, 'creases', nc, 'ridges', nr);
}

// ------------------------------------------------------------------ fields (z13 segmentation of the plain)
const fields = [];
{
  // plain bbox in G
  let x0 = GW, y0 = GH, x1 = 0, y1 = 0;
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) if (S.plain[y * GW + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const FW = (x1 - x0 + 1) * 2, FH = (y1 - y0 + 1) * 2;
  const or = await loadMosaic('imagery', 13);
  const R = new Float32Array(FW * FH), G = new Float32Array(FW * FH), B = new Float32Array(FW * FH), mask = new Uint8Array(FW * FH);
  for (let y = 0; y < FH; y++) for (let x = 0; x < FW; x++) {
    const gx = x0 + (x >> 1), gy = y0 + (y >> 1), i = y * FW + x, j = ((y + (y0 + CY0 * 2) * 2) * or.W + x + (x0 + CX0 * 2) * 2) * 4;
    R[i] = or.data[j]; G[i] = or.data[j + 1]; B[i] = or.data[j + 2];
    mask[i] = S.plain[gy * GW + gx] && !S.forest[gy * GW + gx] && or.data[j + 3] > 200 ? 1 : 0;
  }
  const Rb = boxBlur(R, FW, FH, 1, 2), Gb = boxBlur(G, FW, FH, 1, 2), Bb = boxBlur(B, FW, FH, 1, 2);
  const seg = slic(Rb, Gb, Bb, mask, FW, FH, 15, 40);
  const lods = [mergeSmall(seg, Rb, Gb, Bb, mask, FW, FH, 1000), mergeSmall(seg, Rb, Gb, Bb, mask, FW, FH, 70)];
  for (const [li, m] of lods.entries()) {
    // mean colour per region → flat palette index
    const st = Array.from({ length: m.count }, () => [0, 0, 0, 0, 0, 0]);
    for (let i = 0; i < FW * FH; i++) { const l = m.labels[i]; if (l < 0) continue; const s = st[l]; s[0] += R[i]; s[1] += G[i]; s[2] += B[i]; s[3]++; s[4] += i % FW; s[5] += (i / FW) | 0; }
    const polys = tracePolys(m.labels, FW, FH, li === 0 ? 4.2 : 2.8);
    const out = [];
    for (const p of polys) {
      const a = ringArea(p.ring); if (a < 8) continue; // holes come out negative
      const s = st[p.label], r = s[0] / s[3], g = s[1] / s[3], b = s[2] / s[3], lum = 0.3 * r + 0.59 * g + 0.11 * b, red = r - g;
      const gx = x0 + s[4] / s[3] / 2, gy = y0 + s[5] / s[3] / 2, es = S.es[Math.round(gy) * GW + Math.round(gx)];
      const ring = p.ring.map(([fx, fy]) => { const X = x0 + fx / 2, Yg = y0 + fy / 2; return [X, P.Y(X, Yg)]; });
      if (!P.visible(gx, gy, 6)) continue;
      out.push({ a, es, red, lum, ring, col: 3 });
    }
    // flat palette by rank within each orthophoto (they are graded differently):
    // 0 gold, 1 straw, 2 light green, 3 fresh green, 4 deep green, 5 sage
    for (const side of [0, 1]) {
      const fs = out.filter((f) => f.es === side).sort((p, q) => q.red - p.red), ng = Math.round(fs.length * 0.27);
      const golds = fs.slice(0, ng).sort((p, q) => q.lum - p.lum); golds.forEach((f, i) => (f.col = i < golds.length * 0.36 ? 1 : 0));
      const greens = fs.slice(ng).sort((p, q) => q.lum - p.lum); greens.forEach((f, i) => { const t = i / greens.length; f.col = t < 0.3 ? 2 : t < 0.5 ? 5 : t < 0.86 ? 3 : 4; });
    }
    out.sort((p, q) => q.a - p.a);
    fields.push(out.map((p) => [p.col, ...enc(p.ring, 2)]));
    log('fields lod', li, out.length, out.reduce((a, p) => a + p.ring.length, 0));
  }
}

// ------------------------------------------------------------------ trees: rows of glyph anchors
const places = JSON.parse(readFileSync(path.join(PUB, 'data/places.geojson'), 'utf8')).features.map((f) => {
  const [gx, gy] = toG(f.geometry.coordinates[0], f.geometry.coordinates[1]);
  // a place hidden behind nearer relief peeks over the ridge that hides it; one that falls just
  // outside the outline is pulled back onto the territory's edge
  const sx = Math.min(SW - 1, Math.max(0, Math.round(gx - 0.5))); let sy = Math.min(SH - 1, Math.max(0, Math.round(P.Y(gx, gy) - 0.5))), moved = 0;
  if (!P.visible(gx, gy, 4)) { moved = 1; while (sy > 1 && !(src[sy * SW + sx] >= 0 && src[sy * SW + sx] < gy + 2)) sy--; }
  if (!insideS[sy * SW + sx]) { moved = 1; let u = sy, d = sy; while (u > 0 && !insideS[u * SW + sx]) u--; while (d < SH - 1 && !insideS[d * SW + sx]) d++; sy = insideS[u * SW + sx] && (sy - u < 160 || !insideS[d * SW + sx]) ? u - 2 : d + 2; }
  const p = f.properties, el = Math.round(sampleBil(S.hG, GW, GH, gx, gy));
  return { n: p.name, x: Math.round(gx * 10) / 10, y: moved ? sy : Math.round(P.Y(gx, gy) * 10) / 10, a: p.altitude ?? el, ax: p.altitude == null ? 1 : 0, p: p.priority, k: p.kind, m: p.municipality, d: p.description, hid: moved };
});
log('places', places.length, 'moved', places.filter((p) => p.hid).length);

const elevS = new Float32Array(N); for (let i = 0; i < N; i++) { const s = src[i]; elevS[i] = s < 0 ? 0 : S.hS[Math.min(GH - 1, Math.round(s)) * GW + (i % SW)]; }
const plainS = toScreen(P, S.plain);
const trees = [];
{
  const specs = [{ dx: 15, dy: 9.5 }, { dx: 8.6, dy: 5.6 }, { dx: 5, dy: 3.3 }];
  for (const [li, sp] of specs.entries()) {
    const rnd = mulberry(77 + li), rows = [];
    let r = 0;
    for (let y = sp.dy; y < SH - 2; y += sp.dy, r++) {
      const row = [[], [], []], last = [0, 0, 0]; // lit firs, shadow firs, round trees (x delta-coded)
      for (let x = (r % 2) * sp.dx * 0.5 + 2; x < SW - 2; x += sp.dx) {
        const jx = x + (rnd() - 0.5) * sp.dx * 0.55, jy = y + (rnd() - 0.5) * sp.dy * 0.5, i = Math.round(jy) * SW + Math.round(jx);
        if (!forestS[i]) continue;
        let near = false; for (const p of places) if (Math.abs(p.x - jx) < 9 + p.p * 4 && Math.abs(p.y - jy) < 6 + p.p * 2.5) { near = true; break; }
        if (near) continue;
        const kind = elevS[i] < 1290 && rnd() < 0.8 ? 2 : shIn[i] ? 1 : 0;
        const xq = Math.round(jx * 2); row[kind].push(xq - last[kind], Math.round((jy - y) * 2)); last[kind] = xq;
      }
      if (row[0].length + row[1].length + row[2].length) rows.push([Math.round(y * 2), row[0], row[1], row[2]]);
    }
    trees.push(rows);
    log('trees lod', li, rows.reduce((a, r) => a + (r[1].length + r[2].length + r[3].length) / 2, 0));
  }
}

// grass ticks and flower dots on the open meadows (two finer levels of detail)
const tufts = [];
{
  for (const [li, sp] of [{ dx: 27, dy: 15 }, { dx: 13, dy: 7.6 }].entries()) {
    const rnd = mulberry(909 + li), o = [];
    for (let y = sp.dy; y < SH - 2; y += sp.dy) for (let x = sp.dx / 2; x < SW - 2; x += sp.dx) {
      const jx = x + (rnd() - 0.5) * sp.dx * 0.9, jy = y + (rnd() - 0.5) * sp.dy * 0.9, i = Math.round(jy) * SW + Math.round(jx), u = rnd(), v = rnd();
      if (!insideS[i] || forestS[i] || shIn[i]) continue; const c = clsS[i]; if (c < C.FOOT || c > C.ALP || u > 0.62) continue;
      let near = false; for (const p of places) if (Math.abs(p.x - jx) < 12 + p.p * 4 && Math.abs(p.y - jy) < 8 + p.p * 2.5) { near = true; break; }
      if (near) continue;
      o.push(Math.round(jx * 2), Math.round(jy * 2), v < 0.58 ? 0 : 1 + Math.floor(rnd() * 3));
    }
    tufts.push(o); log('tufts lod', li + 1, o.length / 3);
  }
}

// scattered extras on open ground: lone trees, cows, sheep, haystacks (anchors only; drawn by the runtime)
const extras = [];
{
  const rnd = mulberry(4242);
  for (let k = 0; k < 9000 && extras.length < 520; k++) {
    const x = 20 + rnd() * (SW - 40), y = 20 + rnd() * (SH - 40), i = Math.round(y) * SW + Math.round(x);
    if (!insideS[i] || forestS[i]) continue; const c = clsS[i]; if (c >= C.ROCK) continue;
    let near = false; for (const p of places) if (Math.abs(p.x - x) < 16 + p.p * 5 && Math.abs(p.y - y) < 10 + p.p * 3) { near = true; break; }
    if (near) continue; for (const e of extras) if (Math.abs(e[1] - x) < 13 && Math.abs(e[2] - y) < 8) { near = true; break; } if (near) continue;
    const u = rnd(); let t; // 0 lone fir, 1 round tree, 2 cow, 3 sheep, 4 haystack, 5 bush
    if (c === C.PLAIN) t = u < 0.4 ? 1 : u < 0.62 ? 2 : u < 0.8 ? 4 : 5; else if (c === C.FOOT) t = u < 0.35 ? 1 : u < 0.6 ? 0 : u < 0.8 ? 2 : 5; else if (c === C.MONT) t = u < 0.55 ? 0 : u < 0.75 ? 3 : u < 0.9 ? 2 : 5; else t = u < 0.5 ? 3 : u < 0.7 ? 2 : 5;
    extras.push([t, Math.round(x * 2) / 2, Math.round(y * 2) / 2, rnd() < 0.35 ? 0 : rnd() < 0.5 ? 1 : 2]);
  }
  log('extras', extras.length);
}

// ------------------------------------------------------------------ write
const bot = []; for (let x = 0; x < SW; x += 16) { let m = 0; for (let xx = x; xx < Math.min(SW, x + 16); xx++) for (let y = SH - 1; y > m; y--) if (insideS[y * SW + xx]) { m = y; break; } bot.push(m); }
const out = { W: SW, H: SH, Q, QF: 2, bot, k: K, e: E, layers, forest: forest.map((r) => enc(r, Q)), shadow: shadow.map((r) => enc(r, Q)), lakes: lakes.map((r) => enc(r, Q)), lines, rivers, fields, trees, tufts, extras, places };
const json = JSON.stringify(out);
writeFileSync(path.join(PUB, 'propostes/linia/linia.json'), json);
log('written', (json.length / 1024).toFixed(0) + ' KB');
for (const k of Object.keys(out)) console.log('  ', k, (JSON.stringify(out[k]).length / 1024).toFixed(1) + ' KB');
