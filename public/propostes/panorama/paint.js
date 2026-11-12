// The landscape painter. Pure code (no DOM) so it runs in a worker.
//
// A viewpoint comes baked as (a) a G-buffer over 360° — for every direction
// and elevation angle: how far the ground is, what grows on it, how the sun
// hits it — and (b) the precise ridgeline of each depth layer. From those the
// painter makes gouache: flat colour masses per layer, a lit and a violet
// shadow side, brushy edges, fir tops along the wooded crests, mist pooled
// behind every ridge and a strong blue distance.
//
// Art space: x = azimuth (P px per degree), y = elevation, stretched by V.
// Tiles are TILE px wide; lod n doubles P n times.

export const TILE = 512;
export const P0 = 4096 / 360;
export const MARGIN = 18; // under-fill below each depth group, for the parallax sway
export const C = { NONE: 0, MEADOW: 1, ALPINE: 2, FOREST: 3, ROCK: 4, SNOW: 5, VILLAGE: 6, WATER: 7, F_GOLD: 8, F_GREEN: 9, F_LIGHT: 10, F_EARTH: 11, SCRUB: 12 };

// ---- noise ---------------------------------------------------------------
const NT = new Float32Array(65536);
{
  let a = 20240611;
  for (let i = 0; i < 65536; i++) {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    NT[i] = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
}
/** Smooth value noise, period 256 on both axes. */
export function vn(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let fx = x - xi, fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const r0 = (yi & 255) << 8, r1 = ((yi + 1) & 255) << 8, c0 = xi & 255, c1 = (xi + 1) & 255;
  const a = NT[r0 | c0], b = NT[r0 | c1], c = NT[r1 | c0], d = NT[r1 | c1];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
export function hash2(i, j) {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const AZK = 256 / 360; // azimuth → noise units so that 360° wraps seamlessly

// ---- palette --------------------------------------------------------------
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
// per cover: [shadow, mid, light]
const PAL = {
  [C.MEADOW]: ['#4f9470', '#8fc65a', '#bcd968'],
  [C.ALPINE]: ['#6f9a80', '#b0c868', '#d6da7c'],
  [C.SCRUB]: ['#688c72', '#a4b25e', '#c8c874'],
  [C.FOREST]: ['#1c4f4a', '#2f6f50', '#57995c'],
  [C.ROCK]: ['#8588c4', '#c3bad8', '#f3e9dc'],
  [C.SNOW]: ['#b4c4f0', '#f2f5ff', '#ffffff'],
  [C.VILLAGE]: ['#b9a3a6', '#f0dfba', '#fbf0d2'],
  [C.WATER]: ['#5a9ad8', '#8accf2', '#d4f0fc'],
  [C.F_GOLD]: ['#b29f72', '#efd673', '#f8e68e'],
  [C.F_GREEN]: ['#428c6a', '#6fb854', '#8fcb5c'],
  [C.F_LIGHT]: ['#62a070', '#a9d766', '#c6e678'],
  [C.F_EARTH]: ['#9c8880', '#dcba7c', '#ecd092'],
};
PAL[C.NONE] = PAL[C.MEADOW];
// where colours go with distance: the shadow sides to a clear blue, the lit
// sides to a pale lilac — and the shadows get there sooner
const FAR = [hex('#6f8cd6'), hex('#9fb9ea'), hex('#dbe4f6')];
const FARK = [1.25, 1, 0.82];
const MIST = hex('#eaf0f6');
const atmos = (km) => 1 - Math.exp(-Math.pow(km / 23, 1.35));

/** LUT[cover][tone][distCode] → rgb. */
function buildLut(d0, dmax) {
  const lut = new Uint8Array(13 * 3 * 256 * 3), lr = Math.log(dmax / d0);
  for (let c = 0; c < 13; c++) {
    const pal = PAL[c].map(hex);
    for (let t = 0; t < 3; t++)
      for (let d = 0; d < 256; d++) {
        const km = (d0 * Math.exp((d / 255) * lr)) / 1000;
        let f = Math.min(0.94, atmos(km) * FARK[t]);
        if (c === C.SNOW && t > 0) f *= 0.6; // snow stays bright far away
        if (c === C.ROCK && t === 2) f *= 0.7;
        const o = ((c * 3 + t) * 256 + d) * 3;
        for (let k = 0; k < 3; k++) lut[o + k] = Math.round(pal[t][k] + (FAR[t][k] - pal[t][k]) * f);
      }
  }
  return lut;
}

// ---- view ---------------------------------------------------------------
/**
 * @param meta  global meta from views.json (cols, gcols, rowDeg, d0, dmax)
 * @param v     the viewpoint entry (rows, top, bottom, aOff, thr)
 * @param gb    RGBA bytes of the G-buffer (gcols × rows)
 * @param rg    RGBA bytes of the ridge image (cols × 2·layers)
 */
export function makeView(meta, v, gb, rg) {
  const GC = meta.gcols, NC = meta.cols, ROWS = v.rows, NL = v.thr.length + 1;
  const gd = new Uint8Array(GC * ROWS), gc = new Uint8Array(GC * ROWS), gs = new Uint8Array(GC * ROWS);
  for (let i = 0; i < GC * ROWS; i++) { gd[i] = gb[i * 4]; gc[i] = gb[i * 4 + 1]; gs[i] = gb[i * 4 + 2]; }
  const sky = [], gap = [], rc = [], rd = [], rs = [];
  for (let l = 0; l < NL; l++) {
    const s = new Float32Array(NC + 1), g0 = new Float32Array(NC), c = new Uint8Array(NC), d = new Uint8Array(NC), sh = new Uint8Array(NC);
    for (let x = 0; x < NC; x++) {
      let o = (l * 2 * NC + x) * 4;
      s[x] = (rg[o] * 256 + rg[o + 1]) / 500 - v.aOff;
      g0[x] = rg[o + 2];
      o = ((l * 2 + 1) * NC + x) * 4;
      c[x] = rg[o]; d[x] = rg[o + 1]; sh[x] = rg[o + 2];
    }
    s[NC] = s[0];
    // smooth the depth jump along the ridge so the mist does not flicker
    const g = new Uint8Array(NC), R = 26;
    let acc = 0;
    for (let k = -R; k <= R; k++) acc += g0[(k + NC) % NC];
    for (let x = 0; x < NC; x++) { g[x] = acc / (2 * R + 1); acc += g0[(x + R + 1) % NC] - g0[(x - R + NC) % NC]; }
    sky.push(s); gap.push(g); rc.push(c); rd.push(d); rs.push(sh);
  }
  const lr = Math.log(meta.dmax / meta.d0);
  const enc = (m) => Math.max(1, Math.min(254, Math.round((255 * Math.log(m / meta.d0)) / lr)));
  const thrEnc = v.thr.map(enc); thrEnc.push(254);
  // three depth groups for the parallax: near slopes / middle ground / far massifs
  const nearest = (m) => { let b = 0, bd = 1e9; v.thr.forEach((t, i) => { const d = Math.abs(Math.log(t / m)); if (d < bd) { bd = d; b = i; } }); return b; };
  const i1 = nearest(2300), i2 = Math.max(i1 + 1, nearest(9000));
  const gOf = new Uint8Array(NL);
  for (let l = 0; l < NL; l++) gOf[l] = l <= i1 ? 0 : l <= i2 ? 1 : 2;
  // tree width (degrees) per layer, from its typical distance
  const treeW = new Float32Array(NL);
  for (let l = 0; l < NL; l++) {
    const a = l ? v.thr[l - 1] : 250, b = l < NL - 1 ? v.thr[l] : v.thr[l - 1] * 1.6;
    const d = Math.sqrt(a * b);
    treeW[l] = Math.max(0.19, (Math.atan(8 / d) * 180) / Math.PI);
  }
  return { GC, NC, ROWS, NL, top: v.top, bottom: v.bottom, rowDeg: meta.rowDeg, gd, gc, gs, sky, gap, rc, rd, rs, thrEnc, gOf, treeW, lut: buildLut(meta.d0, meta.dmax), groupEnd: [i1, i2, NL - 1] };
}

/** Height (degrees) of the firs / crags standing on the ridge of layer l at azimuth az. */
function ridgeBump(view, l, az, col, V) {
  const cov = view.rc[l][col];
  if (cov === C.FOREST) {
    const w = view.treeW[l], t = az / w, i = Math.floor(t);
    let best = 0;
    for (let k = i - 1; k <= i + 1; k++) {
      const h1 = hash2(k, l * 131 + 7), h2 = hash2(k, l * 131 + 8);
      if (h1 < 0.12) continue;
      const c = k + 0.5 + (h2 - 0.5) * 0.5, hw = 0.5 + h1 * 0.22;
      const u = 1 - Math.abs(t - c) / hw;
      if (u <= 0) continue;
      // is there forest under that tree?
      const tc = Math.round(((c * w) / 360) * view.NC) % view.NC;
      if (view.rc[l][tc < 0 ? tc + view.NC : tc] !== C.FOREST) continue;
      const h = (w * (2.0 + 1.5 * h2)) / V * Math.pow(u, 0.85);
      if (h > best) best = h;
    }
    return best;
  }
  if (cov === C.ROCK || cov === C.SNOW) {
    const n = vn(az * AZK * 24, l * 9.3), n2 = vn(az * AZK * 67, l * 5.1 + 40);
    return (Math.abs(n - 0.5) * 0.09 + Math.abs(n2 - 0.5) * 0.045) / Math.max(1, V * 0.6);
  }
  return 0;
}

/**
 * Paint one tile. Returns, per depth group that has anything in it,
 * { g, y0, h, data } with data = RGBA rows y0…y0+h of the TILE-wide tile.
 */
export function paintTile(view, lod, tx, V) {
  const { GC, NC, ROWS, NL, top, bottom, rowDeg, gd, gc, gs, thrEnc, gOf, lut, groupEnd } = view;
  const P = P0 * (1 << lod), PV = P * V;
  const AH = Math.ceil((top - bottom) * PV);
  const yS = new Float32Array(NL * TILE);
  const gTop = [1e9, 1e9, 1e9], gBot = [0, 0, 0];
  for (let x = 0; x < TILE; x++) {
    const az = (tx * TILE + x + 0.5) / P, cf = (az / 360) * NC, c0 = Math.floor(cf) % NC, f = cf - Math.floor(cf);
    let prev = -90;
    for (let l = 0; l < NL; l++) {
      const s = view.sky[l];
      let a = s[c0] + (s[c0 + 1] - s[c0]) * f;
      if (a > bottom - 1) a += ridgeBump(view, l, az, c0, V);
      if (a < prev) a = prev;
      prev = a;
      let y = (top - a) * PV;
      if (y > AH) y = AH;
      if (y < 0) y = 0;
      yS[l * TILE + x] = y;
    }
    for (let g = 0; g < 3; g++) {
      const yt = yS[groupEnd[g] * TILE + x], yb = g === 0 ? AH : Math.min(AH, yS[groupEnd[g - 1] * TILE + x] + MARGIN);
      if (yt < AH - 0.5) { if (yt < gTop[g]) gTop[g] = yt; if (yb > gBot[g]) gBot[g] = yb; }
    }
  }
  const parts = [];
  const bufs = [null, null, null], y0s = [0, 0, 0], hs = [0, 0, 0];
  for (let g = 0; g < 3; g++) {
    if (gTop[g] > 1e8) continue;
    y0s[g] = Math.max(0, Math.floor(gTop[g]) - 1);
    hs[g] = Math.min(AH, Math.ceil(gBot[g]) + 1) - y0s[g];
    if (hs[g] <= 0) continue;
    bufs[g] = new Uint8ClampedArray(TILE * hs[g] * 4);
    parts.push({ g, y0: y0s[g], h: hs[g], data: bufs[g] });
  }

  const invRow = 1 / (PV * rowDeg), nearK = 1 / PV;
  for (let x = 0; x < TILE; x++) {
    const az = (tx * TILE + x + 0.5) / P, cf = (az / 360) * NC, c0 = Math.floor(cf) % NC;
    const guF = (az / 360) * GC, nax = az * AZK;
    for (let l = NL - 1; l >= 0; l--) {
      const g = gOf[l], buf = bufs[g];
      if (!buf) continue;
      const ya = yS[l * TILE + x], yb = l > 0 ? yS[(l - 1) * TILE + x] : AH;
      if (yb - ya < 0.02) continue;
      const lo = l > 0 ? thrEnc[l - 1] : 0, hi = thrEnc[l];
      const yFrom = Math.floor(ya), yTo = Math.min(y0s[g] + hs[g] - 1, Math.floor(yb));
      const tw = view.treeW[l];
      const below = l > 0 ? view.gap[l - 1][c0] : 0;
      const mistK = below > 22 && hi > 132 ? Math.min(1, (below - 22) / 80) * Math.min(1, (hi - 132) / 40) : 0;
      const mistH = (0.5 + 0.035 * hi) * PV * 0.5;
      const rcov = view.rc[l][c0], rdist = view.rd[l][c0], rsh = view.rs[l][c0];
      const cw = Math.max(0.46, tw * 1.7), dabs = hi < 215;
      for (let y = yFrom; y <= yTo; y++) {
        const el = y * nearK; // degrees below the top
        const ny = el * V * AZK; // noise space, isotropic on screen with nax
        // --- brushy lookup into the G-buffer: two octaves of wobble -----------
        const n1 = vn(nax * 1.5 + 11, ny * 1.5), n2 = vn(nax * 1.5 + 80, ny * 1.5 + 30), n3 = vn(nax * 5.5, ny * 5.5 + 7), n4 = vn(nax * 5.5 + 50, ny * 5.5);
        const gyf = (y + 0.5) * invRow - 0.5 + (n2 - 0.5) * 2.4 + (n4 - 0.5) * 0.7, gxf = guF - 0.5 + (n1 - 0.5) * 2.4 + (n3 - 0.5) * 0.7;
        let i0 = Math.floor(gyf), j0 = Math.floor(gxf);
        const fy = gyf - i0, fx = gxf - j0;
        if (i0 < 0) i0 = 0; else if (i0 > ROWS - 2) i0 = ROWS - 2;
        j0 = ((j0 % GC) + GC) % GC;
        const j1 = j0 + 1 === GC ? 0 : j0 + 1, A = i0 * GC + j0, B = i0 * GC + j1, Cc = A + GC, E = B + GC;
        // the four texels around, each counted only if it belongs to this layer
        const dA = gd[A], dB = gd[B], dC = gd[Cc], dE = gd[E];
        const wA = dA > lo && dA <= hi ? (1 - fx) * (1 - fy) : 0, wB = dB > lo && dB <= hi ? fx * (1 - fy) : 0, wC = dC > lo && dC <= hi ? (1 - fx) * fy : 0, wE = dE > lo && dE <= hi ? fx * fy : 0;
        const tot = wA + wB + wC + wE;
        let cov, sh, d, sure = 1, other = 0;
        if (tot > 0.02) {
          // majority vote on the cover → smooth, brush-like borders
          const cA = gc[A], cB = gc[B], cC = gc[Cc], cE = gc[E];
          const sA = wA + (cB === cA ? wB : 0) + (cC === cA ? wC : 0) + (cE === cA ? wE : 0);
          const sB = wB + (cA === cB ? wA : 0) + (cC === cB ? wC : 0) + (cE === cB ? wE : 0);
          const sC = wC + (cA === cC ? wA : 0) + (cB === cC ? wB : 0) + (cE === cC ? wE : 0);
          const sE = wE + (cA === cE ? wA : 0) + (cB === cE ? wB : 0) + (cC === cE ? wC : 0);
          let best = sA; cov = cA;
          if (sB > best) { best = sB; cov = cB; }
          if (sC > best) { best = sC; cov = cC; }
          if (sE > best) { best = sE; cov = cE; }
          sure = best / tot;
          if (sure < 0.99) other = cA !== cov && wA > 0 ? cA : cB !== cov && wB > 0 ? cB : cC !== cov && wC > 0 ? cC : cE;
          sh = (wA * gs[A] + wB * gs[B] + wC * gs[Cc] + wE * gs[E]) / tot;
          d = Math.round((wA * dA + wB * dB + wC * dC + wE * dE) / tot);
        } else {
          // nothing of this layer here: look up or down the column for it
          let gi = fy < 0.5 ? i0 : i0 + 1;
          const gj = fx < 0.5 ? j0 : j1;
          let idx = gi * GC + gj, ok = false;
          d = gd[idx];
          const dir = d > hi ? 1 : -1;
          for (let k = 1; k <= 4; k++) {
            const r = gi + dir * k;
            if (r < 0 || r >= ROWS) break;
            const dd = gd[r * GC + gj];
            if (dd > lo && dd <= hi) { idx = r * GC + gj; d = dd; ok = true; break; }
            if ((dd > hi ? 1 : -1) !== dir) break;
          }
          if (ok || !rcov) { cov = gc[idx]; sh = gs[idx]; if (d === 255) { d = hi; cov = rcov || C.MEADOW; sh = rsh; } else if (!ok) d = d > hi ? hi : lo + 1; }
          else { cov = rcov; d = rdist; sh = rsh; }
        }
        if (cov > 12 || cov === 0) cov = C.MEADOW;

        // --- tone: light, mid or violet shadow ---------------------------------
        const sv = sh / 255 + (n1 - 0.5) * 0.09 + (n3 - 0.5) * 0.025;
        let tone = sv > 0.74 ? 2 : sv > 0.34 ? 1 : 0, mul = 1, r, gg, b;
        if (cov === C.FOREST) {
          // clumps of crowns: a light dab on the sunny side, a dark foot
          if (dabs) {
            // the nearest of the scattered crowns
            const u = az / cw + (n3 - 0.5) * 0.3, w = (el * V) / (cw * 0.8) + (n4 - 0.5) * 0.3, ci = Math.floor(u), cj = Math.floor(w);
            let best = 9, bx = 0, by = 0, bh = 0;
            for (let jj = cj - 1; jj <= cj + 1; jj++)
              for (let ii = ci - 1; ii <= ci + 1; ii++) {
                const h1 = hash2(ii, jj + l * 57), h2 = hash2(ii + 71, jj + l * 57 + 13);
                const dx = u - (ii + 0.5 + (h1 - 0.5) * 0.85), dy = w - (jj + 0.5 + (h2 - 0.5) * 0.85), dd = dx * dx + dy * dy;
                if (dd < best) { best = dd; bx = dx; by = dy; bh = h1; }
              }
            const lx = bx - 0.1, ly = by + 0.17, dab = lx * lx + ly * ly < 0.03 + bh * 0.035;
            if (tone > 0) tone = bh > 0.3 && dab ? 2 : by > 0.2 + bh * 0.2 && bh < 0.62 ? 0 : 1;
            else if (bh > 0.72 && dab) tone = 1;
          } else if (tone === 2) tone = 1;
        } else if (cov === C.ROCK) {
          const q = vn(nax * 9 + ny * 3, ny * 6 + 9);
          mul = q > 0.62 ? 1.05 : q < 0.36 ? 0.94 : 1;
        } else if (cov === C.VILLAGE) {
          const ci = Math.floor(az / 0.22 + n3), cj = Math.floor((el * V) / 0.14 + n4), h = hash2(ci, cj + 900);
          tone = h > 0.8 ? 2 : 1;
          if (h < 0.16) { r = 210; gg = 112; b = 84; }
        } else if (cov === C.WATER) {
          if (n3 > 0.76) tone = 2;
        } else if (cov >= C.F_GOLD && cov <= C.F_EARTH) {
          // hedgerows between different fields
          if (d < 170 && sure < 0.64 && other >= C.F_GOLD && other <= C.F_EARTH) { cov = C.FOREST; tone = 1; }
          const q = vn(nax * 3, ny * 12);
          mul = q > 0.64 ? 1.035 : q < 0.32 ? 0.97 : 1;
        } else {
          const q = vn(nax * 3 + 5, ny * 9);
          mul = q > 0.63 ? 1.045 : q < 0.31 ? 0.96 : 1;
        }
        if (r === undefined) {
          const o = ((cov * 3 + tone) * 256 + d) * 3;
          r = lut[o] * mul; gg = lut[o + 1] * mul; b = lut[o + 2] * mul;
        } else {
          const f = d > 90 ? Math.min(0.75, (d - 90) / 150) : 0;
          r += (FAR[1][0] - r) * f; gg += (FAR[1][1] - gg) * f; b += (FAR[1][2] - b) * f;
        }
        // --- mist pooled behind the ridge in front ---------------------------
        if (mistK > 0) {
          const m = mistK * (0.28 + 0.0017 * hi) * Math.exp(-(yb - y) / mistH);
          if (m > 0.01) { r += (MIST[0] - r) * m; gg += (MIST[1] - gg) * m; b += (MIST[2] - b) * m; }
        }
        const o = ((y - y0s[g]) * TILE + x) * 4;
        if (o < 0) continue;
        if (y === yFrom) {
          const a = 1 - (ya - yFrom), ia = 1 - a, da = buf[o + 3] / 255;
          if (da > 0) { buf[o] = buf[o] * ia + r * a; buf[o + 1] = buf[o + 1] * ia + gg * a; buf[o + 2] = buf[o + 2] * ia + b * a; buf[o + 3] = 255 * (da + a * (1 - da)); }
          else { buf[o] = r; buf[o + 1] = gg; buf[o + 2] = b; buf[o + 3] = 255 * a; }
        } else { buf[o] = r; buf[o + 1] = gg; buf[o + 2] = b; buf[o + 3] = 255; }
      }
    }
    // under-fill: smear each group's lowest colour a little way down, so the
    // parallax sway never opens a hole
    for (let g = 1; g < 3; g++) {
      const buf = bufs[g];
      if (!buf) continue;
      const yb = Math.floor(yS[groupEnd[g - 1] * TILE + x]), r0 = yb - y0s[g];
      if (r0 < 1 || r0 >= hs[g]) continue;
      let s = ((r0 - 1) * TILE + x) * 4;
      if (buf[s + 3] < 250) { s += TILE * 4; if (buf[s + 3] === 0) continue; } // a sliver thinner than a pixel
      const cr = buf[s], cg = buf[s + 1], cb = buf[s + 2];
      for (let k = 0; k <= MARGIN && r0 + k < hs[g]; k++) {
        const o = ((r0 + k) * TILE + x) * 4;
        buf[o] = cr; buf[o + 1] = cg; buf[o + 2] = cb; buf[o + 3] = 255;
      }
    }
  }
  return { parts, AH };
}
