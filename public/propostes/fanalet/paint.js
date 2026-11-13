// Paints the lantern's paper: a 360° panorama of the real Cerdanya skyline (from pano.json,
// computed from the DEM), as layered coloured tissue, black cut-out silhouettes and pinholes.
// The canvas stores TRANSMISSION: how much candle light passes (pure white = a hole cut through).
// Texture u = angle around the lantern (= bearing on the paper), v = 0 top .. 1 bottom.

export const TEX_W = 4096, TEX_H = 1536;
export const STRUTS = 6;

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
const css = (r, g, b, a = 1) => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
const mix = (a, b, t) => a.map((x, i) => x + (b[i] - x) * t);
// smooth 1D value noise
function noise1(seed) {
  const r = rng(seed), N = 512, v = new Float32Array(N);
  for (let i = 0; i < N; i++) v[i] = r() * 2 - 1;
  return (x) => {
    const i = Math.floor(x), f = x - i, a = v[((i % N) + N) % N], b = v[(((i + 1) % N) + N) % N];
    const t = f * f * (3 - 2 * f);
    return a + (b - a) * t;
  };
}

export function paintLantern(pano) {
  const W = TEX_W, H = TEX_H;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  const R = rng(20261113);

  // ---- azimuth warp: give more paper to the bearings crowded with villages ----
  const NB = 3600, dens = new Float64Array(NB).fill(1);
  const vill = pano.places.filter((p) => p.pr >= 2);
  for (const p of vill) for (let i = 0; i < NB; i++) {
    let db = Math.abs(i / 10 - p.br); if (db > 180) db = 360 - db;
    dens[i] += 0.9 * Math.exp(-0.5 * (db / 3.6) ** 2);
  }
  const cum = new Float64Array(NB + 1);
  for (let i = 0; i < NB; i++) cum[i + 1] = cum[i] + dens[i];
  const tot = cum[NB];
  const START = 200; // bearing placed at u = 0 (seam hidden in an empty sector)
  const Xraw = (b) => {
    let bb = (((b - START) % 360) + 360) % 360;
    const f = bb * 10, i = Math.min(NB - 1, Math.floor(f));
    return ((cum[i] + (f - i) * dens[i]) / tot) * W;
  };
  // centre the crowded Alta Cerdanya sector in one of the six paper panels
  const SHIFT = Math.round((2 / STRUTS) * W - Xraw(63));
  const X = (b) => ((((Xraw(b) + SHIFT) % W) + W) % W); // bearing (deg) -> canvas x
  const BinvRaw = new Float32Array(W + 1);
  { let i = 0; for (let x = 0; x <= W; x++) { const c = (x / W) * tot; while (i < NB - 1 && cum[i + 1] < c) i++; BinvRaw[x] = (START + (i + (c - cum[i]) / dens[i]) / 10) % 360; } }
  const Binv = new Float32Array(W + 1); // canvas x -> bearing
  for (let x = 0; x <= W; x++) Binv[x] = BinvRaw[((((x - SHIFT) % W) + W) % W)];

  // ---- vertical layout ----
  const YH = 0.50 * H;           // the horizon (0° elevation)
  const EPX = 31;                // px per degree of elevation (vertical exaggeration)
  const off = (d) => (0.205 / (1 + d / 1700)) * H; // pseudo-perspective ground offset
  const NA = pano.na;
  const sampleBand = (arr, k, b) => {
    const f = (b / 360) * NA, i = Math.floor(f), t = f - i;
    const a0 = arr[k][((i % NA) + NA) % NA], a1 = arr[k][(((i + 1) % NA) + NA) % NA];
    return a0 + (a1 - a0) * t;
  };
  const NBand = pano.ang.length;
  const FG = (x) => 0.705 * H + 14 * jit(x / 60 + 300) + 7 * jit(x / 13 + 800); // foreground ground line
  const ridge = []; // per band: Float32Array(W+1) of canvas y; and elevation
  const relev = [];
  const jit = noise1(7);
  for (let k = 0; k < NBand; k++) {
    const ry = new Float32Array(W + 1), re = new Float32Array(W + 1);
    for (let x = 0; x <= W; x++) {
      const b = Binv[x];
      let an = sampleBand(pano.ang, k, b) / 100;
      const dd = sampleBand(pano.dist, k, b) * 100;
      const el = sampleBand(pano.el, k, b);
      if (an < -50) { an = -1.5; }
      ry[x] = YH - EPX * an + off(Math.max(dd, pano.bands[k] + 300)) + jit(x / 9 + k * 50) * 1.2;
      re[x] = el;
    }
    ridge.push(ry); relev.push(re);
  }
  const forestAt = (k, x) => {
    const b = Binv[Math.max(0, Math.min(W, Math.round(x)))];
    const i = Math.round((b / 360) * NA) % NA;
    return +pano.forest[k][i];
  };

  // ---- palette (transmission) ----
  const SKY_TOP = [0.10, 0.12, 0.33], SKY_MID = [0.26, 0.26, 0.58], SKY_ROSE = [0.70, 0.50, 0.64], SKY_GOLD = [1.0, 0.90, 0.62];
  const BAND = [
    [0.64, 0.86, 0.48],  // 0: near meadows, warm yellow-green
    [0.46, 0.76, 0.50],  // 1: fresh green
    [0.26, 0.52, 0.52],  // 2: forest blue-green
    [0.27, 0.38, 0.68],  // 3: blue
    [0.42, 0.44, 0.78],  // 4: far lavender
  ];
  const DARK = 'rgb(6,8,10)';        // black cut card
  const HOLE = '#ffffff';            // cut through

  // ---- sky ----
  const sg = g.createLinearGradient(0, 0, 0, YH + 40);
  sg.addColorStop(0, css(...SKY_TOP)); sg.addColorStop(0.30, css(...SKY_MID));
  sg.addColorStop(0.62, css(...SKY_ROSE)); sg.addColorStop(0.86, css(...SKY_GOLD)); sg.addColorStop(1, css(1, 0.94, 0.72));
  g.fillStyle = sg; g.fillRect(0, 0, W, H);

  // wrap helper: draw something at x, also at x±W near the seam
  const wrap = (x, w, fn) => { fn(x); if (x - w < 0) fn(x + W); if (x + w > W) fn(x - W); };

  // stars: pinholes (more towards the top), a few cut four-point stars
  for (let i = 0; i < 900; i++) {
    const y = 50 + Math.pow(R(), 1.7) * (YH - 330);
    const x = R() * W, r = 0.9 + R() * R() * 2.6;
    g.fillStyle = css(1, 1, 1, 0.55 + R() * 0.45);
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
  }
  const star4 = (x, y, s) => {
    g.beginPath();
    for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, rr = i % 2 ? s * 0.28 : s; g.lineTo(x + Math.sin(a) * rr, y - Math.cos(a) * rr); }
    g.closePath(); g.fill();
  };
  g.fillStyle = HOLE;
  for (let i = 0; i < 46; i++) { const x = R() * W, y = 70 + R() * 300; wrap(x, 20, (xx) => star4(xx, y, 7 + R() * 9)); }

  // moon: a cut crescent with a thin-tissue halo
  const moon = (mx, my, r) => {
    const hg = g.createRadialGradient(mx, my, r, mx, my, r * 4.2);
    hg.addColorStop(0, css(0.85, 0.80, 0.85, 0.75)); hg.addColorStop(1, css(0.5, 0.45, 0.7, 0));
    g.fillStyle = hg; g.beginPath(); g.arc(mx, my, r * 4.2, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(mx, my, r, 0, 7); g.arc(mx + r * 0.55, my - r * 0.25, r * 0.86, 0, 7, true); g.fillStyle = HOLE; g.fill('evenodd'); g.restore();
  };
  moon(X(300), 250, 34);

  // towering cumulus: thin cream tissue with lilac bellies, rising behind the mountains
  const cloud = (cx, base, w, h, seed) => {
    const r2 = rng(seed);
    const puffs = [];
    const n = 16;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1), lev = Math.pow(r2(), 0.8);
      const px = cx + (r2() - 0.5) * w * (1 - 0.55 * lev), py = base - lev * h;
      puffs.push([px, py, (0.16 + 0.12 * r2()) * w * (1 - 0.45 * lev)]);
    }
    puffs.push([cx, base - h, 0.2 * w]);
    const grd = g.createLinearGradient(0, base - h, 0, base);
    grd.addColorStop(0, css(0.90, 0.86, 0.80)); grd.addColorStop(0.55, css(0.86, 0.80, 0.78)); grd.addColorStop(1, css(0.56, 0.52, 0.80));
    g.fillStyle = grd;
    for (const [px, py, pr] of puffs) wrap(px, pr, (xx) => { g.beginPath(); g.arc(xx, py, pr, 0, 7); g.fill(); });
    // flat base
    g.fillRect(cx - w * 0.45, base - 10, w * 0.9, 40);
  };
  for (const [b, w, h, s] of [[18, 330, 250, 1], [118, 280, 210, 2], [168, 360, 270, 3], [238, 260, 190, 4], [300, 280, 180, 5], [62, 240, 160, 6]]) {
    const x = X(b);
    cloud(x, ridge[4][Math.round(x)] ? Math.min(...[3, 4].map((k) => ridge[k][Math.max(0, Math.min(W, Math.round(x)))])) + 30 : YH, w, h, s * 31);
  }

  // ---- mountain & meadow bands, far to near ----
  const villagesByBand = Array.from({ length: NBand }, () => []);
  const placeX = (p) => X(p.br);
  const bandOf = (d) => { let k = 0; for (let i = 0; i < NBand; i++) if (d >= pano.bands[i]) k = i; return k; };
  const vplaces = pano.places.filter((p) => p.pr >= 2 || p.kind === 'village' || p.kind === 'town');
  for (const p of vplaces) villagesByBand[bandOf(p.d)].push(p);

  const fillBand = (k) => {
    const ry = ridge[k];
    const col = BAND[k];
    const top = Math.min(...ry), grd = g.createLinearGradient(0, top, 0, Math.max(...ry) + 260);
    grd.addColorStop(0, css(...mix(col, [1, 1, 0.9], k >= 3 ? 0.10 : 0.06)));
    grd.addColorStop(1, css(...mix(col, [0.05, 0.08, 0.1], 0.35)));
    g.fillStyle = grd;
    g.beginPath(); g.moveTo(0, H);
    for (let x = 0; x <= W; x += 2) g.lineTo(x, ry[x]);
    g.lineTo(W, H); g.closePath(); g.fill();
    // snow caps (real elevation of the ridge point)
    if (k >= 2) {
      g.fillStyle = css(0.93, 0.94, 1.0);
      const nz = noise1(100 + k);
      let open = false;
      g.beginPath();
      const pts = [];
      for (let x = 0; x <= W; x += 3) {
        const s = Math.max(0, Math.min(1, (relev[k][x] - 2280) / 480));
        pts.push([x, ry[x], s * (34 - k * 3) * (0.7 + 0.5 * nz(x / 18))]);
      }
      for (let i = 0; i < pts.length; i++) {
        const [x, y, dpt] = pts[i];
        if (dpt > 1.5) {
          if (!open) { g.moveTo(x, y); open = true; }
          g.lineTo(x, y);
        } else if (open) {
          // close back along lower edge
          let j = i - 1; while (j >= 0 && pts[j][2] > 1.5) j--;
          for (let q = i - 1; q > j; q--) g.lineTo(pts[q][0], pts[q][1] + pts[q][2]);
          g.closePath(); open = false;
        }
      }
      g.fill();
    }
    // a lighter rim along the crest: thinner paper where it was folded
    g.strokeStyle = css(...mix(col, [1, 1, 0.92], 0.35), 0.8);
    g.lineWidth = 3;
    g.beginPath();
    for (let x = 0; x <= W; x += 2) g.lineTo(x, ry[x] + 2);
    g.stroke();
  };

  // fir tree silhouette
  const fir = (x, y, h, col = DARK) => {
    const w = h * 0.42;
    g.fillStyle = col;
    g.beginPath();
    g.moveTo(x, y - h);
    const tiers = 4;
    for (let i = 1; i <= tiers; i++) {
      const ty = y - h + (h * 0.92 * i) / tiers, tw = (w * i) / tiers;
      g.lineTo(x + tw * 0.55, ty - h * 0.10); g.lineTo(x + tw, ty);
    }
    g.lineTo(x + h * 0.06, y); g.lineTo(x + h * 0.06, y + h * 0.08); g.lineTo(x - h * 0.06, y + h * 0.08); g.lineTo(x - h * 0.06, y);
    for (let i = tiers; i >= 1; i--) {
      const ty = y - h + (h * 0.92 * i) / tiers, tw = (w * i) / tiers;
      g.lineTo(x - tw, ty); g.lineTo(x - tw * 0.55, ty - h * 0.10);
    }
    g.closePath(); g.fill();
  };
  const roundTree = (x, y, h, col = DARK) => {
    g.fillStyle = col;
    g.beginPath(); g.ellipse(x, y - h * 0.62, h * 0.36, h * 0.42, 0, 0, 7); g.fill();
    g.fillRect(x - h * 0.05, y - h * 0.3, h * 0.1, h * 0.32);
  };

  const forestRow = (k, hBase, density) => {
    const ry = ridge[k];
    let x = R() * 10;
    while (x < W) {
      const f = forestAt(k, x);
      const xi = Math.round(x);
      const step = hBase * (0.35 + R() * 0.35);
      if (f >= 4 && R() < 0.35 + f * 0.07 * density) {
        const h = hBase * (0.7 + R() * 0.6);
        fir(x, ry[xi] + h * 0.25, h);
        // a few more trees down the slope (until the next nearer ridge)
        const below = k > 0 ? ridge[k - 1][xi] : H;
        const room = below - ry[xi];
        for (let j = 0; j < Math.min(3, room / (hBase * 0.7)); j++) if (R() < 0.45 * density) fir(x + (R() - 0.5) * hBase, ry[xi] + h * (0.6 + j * 0.65), h * (0.9 + R() * 0.3));
      } else if (k <= 1 && R() < 0.07) {
        roundTree(x, ry[xi] + 3, hBase * 0.75);
      }
      x += step;
    }
  };

  // village silhouette: houses with steep roofs, a church with a bell tower, lit pinhole windows
  const villageDrawn = [];
  const drawVillage = (p, x, y, s) => {
    const r2 = rng(Math.round(p.br * 1000) + p.d);
    const nH = p.pr >= 4 ? 9 : p.pr >= 3 ? 7 : p.kind === 'village' && p.pr >= 2 ? 5 : 3;
    const span = s * (0.9 + nH * 0.48);
    let topY = y;
    // church first (centre-ish)
    const cx = x + (r2() - 0.5) * span * 0.25;
    const houses = [];
    for (let i = 0; i < nH; i++) houses.push([x + (r2() - 0.5) * span, s * (0.55 + r2() * 0.35), s * (0.55 + r2() * 0.4)]);
    houses.sort((a, b) => b[2] - a[2]);
    // tower
    const tw = s * 0.32, th = s * (p.pr >= 3 ? 1.85 : 1.45);
    g.fillStyle = DARK;
    g.fillRect(cx - tw / 2, y - th, tw, th + 4);
    g.beginPath(); g.moveTo(cx - tw * 0.62, y - th); g.lineTo(cx, y - th - tw * (p.name === 'Puigcerdà' ? 0.6 : 1.5)); g.lineTo(cx + tw * 0.62, y - th); g.fill();
    topY = Math.min(topY, y - th - tw * 1.5);
    // nave
    g.fillRect(cx - s * 0.1, y - s * 0.7, s * 0.85, s * 0.72);
    g.beginPath(); g.moveTo(cx - s * 0.14, y - s * 0.68); g.lineTo(cx + s * 0.3, y - s * 1.0); g.lineTo(cx + s * 0.8, y - s * 0.68); g.fill();
    for (const [hx, hw, hh] of houses) {
      g.fillStyle = DARK;
      g.fillRect(hx - hw / 2, y - hh, hw, hh + 4);
      g.beginPath(); g.moveTo(hx - hw * 0.62, y - hh + 1); g.lineTo(hx, y - hh - hw * 0.5); g.lineTo(hx + hw * 0.62, y - hh + 1); g.fill();
      if (r2() < 0.5) g.fillRect(hx + hw * 0.18, y - hh - hw * 0.42, hw * 0.1, hw * 0.25); // chimney
      // lit windows
      const ww = Math.max(1.6, s * 0.075);
      for (let w = 0; w < 2; w++) if (r2() < 0.75) {
        g.fillStyle = css(1, 0.93, 0.62);
        g.fillRect(hx - hw * 0.3 + w * hw * 0.4, y - hh * (0.45 + r2() * 0.2), ww, ww * 1.3);
      }
      topY = Math.min(topY, y - hh - hw * 0.5);
    }
    // bell-tower opening (a warm hole)
    g.fillStyle = css(1, 0.9, 0.6);
    g.beginPath(); g.arc(cx, y - th * 0.82, tw * 0.18, Math.PI, 0); g.lineTo(cx + tw * 0.18, y - th * 0.7); g.lineTo(cx - tw * 0.18, y - th * 0.7); g.fill();
    // ground under the village
    g.fillStyle = DARK;
    g.beginPath(); g.ellipse(x, y + 2, span * 0.62, s * 0.16, 0, 0, 7); g.fill();
    villageDrawn.push({ p, x, y, top: topY - 4, s });
  };

  // patchwork of fields and pastures on the plain, rows narrowing with distance
  const FIELD = [[0.95, 0.88, 0.50], [0.66, 0.90, 0.52], [0.56, 0.82, 0.50], [0.78, 0.90, 0.50], [0.86, 0.76, 0.50], [0.50, 0.76, 0.48]];
  function fields(k) {
    const n = k === 0 ? 7 : 4;
    const top = (x) => ridge[k][x] + 5, bot = (x) => (k === 0 ? FG(x) + 10 : ridge[k - 1][x] + 30);
    const tb = Array.from({ length: n + 1 }, (_, i) => Math.pow(i / n, 1.5));
    for (let i = 0; i < n; i++) {
      let x = R() * 40;
      while (x < W) {
        const w = (k === 0 ? 70 : 40) + R() * (k === 0 ? 260 : 140) * (0.5 + tb[i + 1]);
        const xa = Math.round(x), xb = Math.min(W, Math.round(x + w));
        const c = FIELD[Math.floor(R() * FIELD.length)].map((v) => v * (k === 0 ? 1 : 0.92));
        g.fillStyle = css(...c, 0.85);
        g.beginPath();
        for (let xx = xa; xx <= xb; xx += 8) g.lineTo(xx, top(xx) + (bot(xx) - top(xx)) * tb[i] + 1);
        for (let xx = xb; xx >= xa; xx -= 8) g.lineTo(xx, top(xx) + (bot(xx) - top(xx)) * tb[i + 1] + 1);
        g.closePath(); g.fill();
        // furrows on some fields
        if (R() < 0.3) {
          g.strokeStyle = css(...c.map((v) => v * 0.82), 0.6); g.lineWidth = 1.2;
          for (let f = 0.2; f < 1; f += 0.2) { g.beginPath(); for (let xx = xa; xx <= xb; xx += 8) g.lineTo(xx, top(xx) + (bot(xx) - top(xx)) * (tb[i] + (tb[i + 1] - tb[i]) * f)); g.stroke(); }
        }
        x += w;
      }
      // the hedge between rows
      g.strokeStyle = css(0.18, 0.32, 0.18, 0.9); g.lineWidth = k === 0 ? 3 : 2;
      g.beginPath();
      for (let xx = 0; xx <= W; xx += 6) g.lineTo(xx, top(xx) + (bot(xx) - top(xx)) * tb[i + 1] + 2 * jit(xx / 25 + i * 31));
      g.stroke();
    }
  }
  for (let k = NBand - 1; k >= 0; k--) {
    fillBand(k);
    if (k <= 1) fields(k);
    if (k === 2) forestRow(2, 15, 1);
    if (k === 1) forestRow(1, 24, 1);
    if (k === 0) forestRow(0, 38, 0.5);
    // the villages that belong to this band
    for (const p of villagesByBand[k]) {
      const x = placeX(p), xi = Math.round(x);
      let y = YH - EPX * Math.max(p.an, -1.2) + off(p.d);
      y = Math.max(y, ridge[k][xi] + 6);
      if (k > 0) y = Math.min(y, ridge[k - 1][xi] - 1);
      const s = Math.max(8, Math.min(34, 30 * Math.pow(2600 / p.d, 0.55))) * (p.pr >= 3 ? 1.15 : 1);
      wrap(x, 80, (xx) => drawVillage(p, xx, y, s));
    }
  }

  // ---- the Segre: a pale silver ribbon winding across the plain, with moon glints ----
  {
    const b0 = 55, b1 = 250; // from Llívia side, passing south of us, to Martinet
    g.lineCap = 'round';
    const pts = [];
    for (let i = 0; i <= 140; i++) {
      const t = i / 140, b = b0 + (b1 - b0) * t;
      const x = X(b), xi = Math.max(0, Math.min(W, Math.round(x)));
      const d = 900 + 1800 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.7 + 6000 * Math.max(0, t - 0.8);
      let y = YH + off(d) + 4 * Math.sin(t * 40);
      y = Math.min(y, ridge[0][xi] + 70 + 25 * Math.sin(t * 13));
      pts.push([x, Math.max(y, ridge[0][xi] + 12)]);
    }
    for (const [lw, c] of [[9, css(0.75, 0.85, 1.0)], [3.5, css(0.97, 0.98, 1.0)]]) {
      g.strokeStyle = c; g.lineWidth = lw; g.beginPath();
      let px = null;
      for (const [x, y] of pts) { if (px !== null && Math.abs(x - px) > W / 2) { g.stroke(); g.beginPath(); } g.lineTo(x, y); px = x; }
      g.stroke();
    }
    g.fillStyle = HOLE;
    for (let i = 0; i < pts.length; i += 3) { const [x, y] = pts[i]; g.fillRect(x - 3, y - 1, 6, 2); }
    // poplars along the banks
    g.fillStyle = DARK;
    for (let i = 2; i < pts.length - 1; i += 2) if (R() < 0.55) {
      const [x, y] = pts[i], h2 = 22 + R() * 14;
      g.beginPath(); g.ellipse(x + (R() - 0.5) * 8, y - h2 * 0.55 - 3, h2 * 0.16, h2 * 0.55, 0, 0, 7); g.fill();
    }
  }

  // masies: farmhouses on the plain with a lit window
  for (let i = 0; i < 26; i++) {
    const x = R() * W, xi = Math.round(x), top = ridge[0][xi] + 10, t = 0.15 + R() * 0.6, y = top + (FG(x) - top) * t, s2 = 16 + t * 34;
    g.fillStyle = DARK;
    g.fillRect(x - s2 * 0.5, y - s2 * 0.5, s2, s2 * 0.52);
    g.beginPath(); g.moveTo(x - s2 * 0.62, y - s2 * 0.46); g.lineTo(x - s2 * 0.1, y - s2 * 0.85); g.lineTo(x + s2 * 0.62, y - s2 * 0.46); g.fill();
    g.fillRect(x + s2 * 0.5, y - s2 * 0.32, s2 * 0.45, s2 * 0.34); // barn
    g.fillStyle = css(1, 0.9, 0.55); g.fillRect(x - s2 * 0.2, y - s2 * 0.32, Math.max(2, s2 * 0.12), Math.max(2, s2 * 0.14));
    if (R() < 0.5) roundTree(x - s2 * 0.9, y + 2, s2 * 1.1);
  }
  // ---- the near meadow: hedgerows, haystacks; foreground cut-outs: grass, flocks, shepherds ----
  // round trees dotted along the hedges
  for (let i = 0; i < 70; i++) {
    const x = R() * W, xi = Math.round(x), top = ridge[0][xi] + 10;
    const t = 0.12 + R() * 0.55, y = top + (FG(x) - top) * t;
    if (R() < 0.6) roundTree(x, y, 14 + t * 30); else fir(x, y, 18 + t * 34);
  }
  // fireflies / meadow flowers as pinholes in the near field
  for (let i = 0; i < 260; i++) {
    const x = R() * W, xi = Math.round(x), top = ridge[0][xi] + 20, y = top + (FG(x) - top) * R();
    g.fillStyle = css(1, 0.98, 0.8, 0.8); g.beginPath(); g.arc(x, y, 1 + R() * 1.4, 0, 7); g.fill();
  }

  // foreground: black card ground with grass tufts
  g.fillStyle = DARK;
  g.beginPath(); g.moveTo(0, H);
  for (let x = 0; x <= W; x += 4) g.lineTo(x, FG(x));
  g.lineTo(W, H); g.closePath(); g.fill();
  for (let x = 0; x < W; x += 5 + R() * 8) {
    const y = FG(x) + 2, h = 14 + R() * 34, lean = (R() - 0.5) * 14;
    g.beginPath(); g.moveTo(x - 2.5, y); g.quadraticCurveTo(x + lean * 0.3, y - h * 0.6, x + lean, y - h); g.quadraticCurveTo(x + lean * 0.3 + 1, y - h * 0.5, x + 2.5, y); g.fill();
  }
  // flowers on stalks (cut holes for the petals)
  const flower = (x, y, h) => {
    g.strokeStyle = DARK; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 4, y - h / 2, x, y - h); g.stroke();
    g.fillStyle = DARK; g.beginPath(); g.arc(x, y - h, 7, 0, 7); g.fill();
    g.fillStyle = css(1, 0.95, 0.75);
    for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.283; g.beginPath(); g.ellipse(x + Math.cos(a) * 4, y - h + Math.sin(a) * 4, 2.6, 1.5, a, 0, 7); g.fill(); }
  };
  for (let i = 0; i < 60; i++) { const x = R() * W; flower(x, FG(x) + 4, 34 + R() * 44); }

  // a sheep: woolly cloud body of thin cream tissue, black head and legs
  const sheep = (x, y, s, dir = 1) => {
    g.fillStyle = DARK;
    for (const lx of [-0.32, -0.12, 0.16, 0.34]) g.fillRect(x + lx * s * dir - s * 0.04, y - s * 0.32, s * 0.08, s * 0.34);
    g.beginPath(); g.ellipse(x - s * 0.02, y - s * 0.55, s * 0.56, s * 0.34, 0, 0, 7); g.fill();
    g.fillStyle = css(0.98, 0.93, 0.78);
    for (let i = 0; i < 7; i++) { const a = (i / 7) * 6.283; g.beginPath(); g.arc(x + Math.cos(a) * s * 0.3, y - s * 0.57 + Math.sin(a) * s * 0.15, s * 0.2, 0, 7); g.fill(); }
    g.beginPath(); g.ellipse(x, y - s * 0.57, s * 0.38, s * 0.2, 0, 0, 7); g.fill();
    g.fillStyle = DARK;
    g.beginPath(); g.ellipse(x + dir * s * 0.55, y - s * 0.66, s * 0.17, s * 0.12, dir * 0.5, 0, 7); g.fill();
    g.beginPath(); g.ellipse(x + dir * s * 0.47, y - s * 0.76, s * 0.09, s * 0.04, dir * -0.6, 0, 7); g.fill();
  };
  const shepherd = (x, y, s, dir = 1) => {
    g.fillStyle = DARK;
    // cape (bell shape)
    g.beginPath(); g.moveTo(x - s * 0.28, y - s * 0.05); g.quadraticCurveTo(x - s * 0.22, y - s * 0.75, x, y - s * 0.82); g.quadraticCurveTo(x + s * 0.22, y - s * 0.75, x + s * 0.3, y - s * 0.05); g.closePath(); g.fill();
    g.fillRect(x - s * 0.12, y - s * 0.08, s * 0.08, s * 0.1); g.fillRect(x + s * 0.06, y - s * 0.08, s * 0.08, s * 0.1);
    g.beginPath(); g.arc(x, y - s * 0.9, s * 0.11, 0, 7); g.fill();
    g.beginPath(); g.ellipse(x, y - s * 0.97, s * 0.22, s * 0.05, 0, 0, 7); g.fill(); // hat brim
    g.beginPath(); g.ellipse(x, y - s * 1.02, s * 0.1, s * 0.08, 0, 0, 7); g.fill();
    // crook
    g.strokeStyle = DARK; g.lineWidth = Math.max(2, s * 0.035);
    g.beginPath(); g.moveTo(x + dir * s * 0.34, y); g.lineTo(x + dir * s * 0.34, y - s * 1.1); g.arc(x + dir * s * 0.27, y - s * 1.1, s * 0.07, 0, Math.PI, true); g.stroke();
  };
  const dog = (x, y, s, dir = 1) => {
    g.fillStyle = DARK;
    g.beginPath(); g.ellipse(x, y - s * 0.42, s * 0.36, s * 0.16, 0, 0, 7); g.fill();
    for (const lx of [-0.25, -0.12, 0.15, 0.27]) g.fillRect(x + lx * s * dir - s * 0.035, y - s * 0.35, s * 0.07, s * 0.36);
    g.beginPath(); g.ellipse(x + dir * s * 0.38, y - s * 0.62, s * 0.14, s * 0.11, 0, 0, 7); g.fill();
    g.beginPath(); g.moveTo(x + dir * s * 0.32, y - s * 0.7); g.lineTo(x + dir * s * 0.36, y - s * 0.86); g.lineTo(x + dir * s * 0.44, y - s * 0.7); g.fill();
    g.beginPath(); g.moveTo(x + dir * s * 0.48, y - s * 0.62); g.lineTo(x + dir * s * 0.62, y - s * 0.56); g.lineTo(x + dir * s * 0.46, y - s * 0.52); g.fill();
    g.lineWidth = s * 0.07; g.strokeStyle = DARK; g.beginPath(); g.moveTo(x - dir * s * 0.33, y - s * 0.45); g.quadraticCurveTo(x - dir * s * 0.55, y - s * 0.55, x - dir * s * 0.5, y - s * 0.75); g.stroke();
  };
  const cow = (x, y, s, dir = 1) => {
    g.fillStyle = DARK;
    g.beginPath(); g.roundRect(x - s * 0.5, y - s * 0.72, s, s * 0.42, s * 0.12); g.fill();
    for (const lx of [-0.42, -0.28, 0.3, 0.42]) g.fillRect(x + lx * s * dir - s * 0.04, y - s * 0.35, s * 0.08, s * 0.36);
    g.beginPath(); g.ellipse(x + dir * s * 0.6, y - s * 0.68, s * 0.16, s * 0.12, dir * 0.6, 0, 7); g.fill();
    g.beginPath(); g.moveTo(x + dir * s * 0.55, y - s * 0.8); g.lineTo(x + dir * s * 0.62, y - s * 0.95); g.lineTo(x + dir * s * 0.66, y - s * 0.8); g.fill();
    // patches = thin tissue
    g.fillStyle = css(0.98, 0.9, 0.72);
    g.beginPath(); g.ellipse(x - s * 0.15, y - s * 0.55, s * 0.17, s * 0.11, 0.3, 0, 7); g.fill();
    g.beginPath(); g.ellipse(x + s * 0.22, y - s * 0.5, s * 0.12, s * 0.09, -0.2, 0, 7); g.fill();
    // the bell: a pinhole
    g.fillStyle = css(1, 0.92, 0.6); g.beginPath(); g.arc(x + dir * s * 0.48, y - s * 0.45, s * 0.05, 0, 7); g.fill();
  };
  const haystack = (x, y, s) => {
    g.fillStyle = DARK;
    g.beginPath(); g.moveTo(x - s * 0.4, y); g.quadraticCurveTo(x - s * 0.45, y - s * 0.9, x, y - s); g.quadraticCurveTo(x + s * 0.45, y - s * 0.9, x + s * 0.4, y); g.fill();
    g.fillRect(x - 1.5, y - s * 1.25, 3, s * 0.3);
  };
  const borda = (x, y, s) => {
    g.fillStyle = DARK;
    g.fillRect(x - s * 0.5, y - s * 0.55, s, s * 0.58);
    g.beginPath(); g.moveTo(x - s * 0.66, y - s * 0.5); g.lineTo(x - s * 0.1, y - s * 1.0); g.lineTo(x + s * 0.66, y - s * 0.5); g.fill();
    g.fillStyle = css(1, 0.9, 0.55); g.fillRect(x - s * 0.25, y - s * 0.38, s * 0.14, s * 0.16); g.fillRect(x + s * 0.12, y - s * 0.38, s * 0.14, s * 0.16);
    g.fillStyle = DARK; g.fillRect(x - s * 0.19, y - s * 0.38, s * 0.02, s * 0.16);
    // smoke from the chimney, a thin tissue wisp
    g.fillRect(x + s * 0.25, y - s * 0.95, s * 0.09, s * 0.25);
    g.strokeStyle = css(0.85, 0.82, 0.9, 0.8); g.lineWidth = s * 0.05;
    g.beginPath(); g.moveTo(x + s * 0.3, y - s * 0.98); g.bezierCurveTo(x + s * 0.5, y - s * 1.3, x + s * 0.1, y - s * 1.5, x + s * 0.4, y - s * 1.85); g.stroke();
  };
  const fence = (x0, x1) => {
    g.fillStyle = DARK;
    for (let x = x0; x < x1; x += 52) g.fillRect(x - 4, FG(x) - 66, 8, 70);
    g.lineWidth = 5; g.strokeStyle = DARK;
    for (const hh of [54, 30]) { g.beginPath(); for (let x = x0; x <= x1; x += 26) g.lineTo(x, FG(x) - hh); g.stroke(); }
  };

  // glow-worms and daisies cut in the dark grass (they land on the floor around the bed)
  for (let i = 0; i < 420; i++) {
    const x = R() * W, y = FG(x) + 30 + Math.pow(R(), 0.8) * (H - 60 - FG(x) - 30);
    g.fillStyle = css(1, 0.95, 0.7, 0.55 + R() * 0.45); g.beginPath(); g.arc(x, y, 1.2 + R() * 2.2, 0, 7); g.fill();
  }
  for (let i = 0; i < 70; i++) {
    const x = R() * W, y = FG(x) + 50 + R() * (H - 120 - FG(x) - 50), r = 5 + R() * 6;
    g.fillStyle = css(1, 0.96, 0.82);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * 6.283 + i; g.beginPath(); g.ellipse(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.55, r * 0.28, a, 0, 7); g.fill(); }
  }
  // scenes along the foreground, placed by bearing so they are spread around
  const fgy = (x) => FG(x) + 3;
  const scene = (b, fn) => { const x = X(b); wrap(x, 260, (xx) => fn(xx)); };
  scene(205, (x) => { shepherd(x, fgy(x), 165, 1); dog(x - 110, fgy(x - 110), 84, 1); for (let i = 0; i < 6; i++) sheep(x + 110 + i * 86 + (i % 2) * 18, fgy(x + 110 + i * 86) - (i % 3) * 4, 78 + (i % 3) * 8, i % 4 ? 1 : -1); });
  scene(320, (x) => { for (let i = 0; i < 5; i++) sheep(x + i * 84, fgy(x + i * 84), 74 + (i % 2) * 10, i % 3 ? -1 : 1); haystack(x - 140, fgy(x - 140), 100); });
  scene(88, (x) => { fence(x - 220, x + 380); cow(x, fgy(x), 130, -1); cow(x + 190, fgy(x + 190), 118, 1); });
  scene(140, (x) => { borda(x, fgy(x), 150); fir(x + 140, fgy(x + 140), 190); fir(x + 200, fgy(x + 200), 140); haystack(x - 150, fgy(x - 150), 90); });
  scene(270, (x) => { shepherd(x, fgy(x), 150, -1); for (let i = 0; i < 4; i++) sheep(x - 110 - i * 84, fgy(x - 110 - i * 84), 76, -1); });
  scene(30, (x) => { fir(x, fgy(x), 230); fir(x + 80, fgy(x + 80), 170); fir(x - 70, fgy(x - 70), 190); haystack(x + 200, fgy(x + 200), 90); haystack(x + 290, fgy(x + 290), 76); });
  scene(175, (x) => { fir(x, fgy(x), 210); fir(x + 64, fgy(x + 64), 150); });
  scene(352, (x) => { fence(x - 180, x + 240); cow(x, fgy(x), 120, 1); });
  scene(240, (x) => { fir(x, fgy(x), 180); roundTree(x - 100, fgy(x - 100), 130); });
  scene(110, (x) => { for (let i = 0; i < 3; i++) sheep(x + i * 80, fgy(x + i * 80), 70, 1); });
  scene(60, (x) => { roundTree(x, fgy(x), 150); fir(x + 90, fgy(x + 90), 160); });

  // ---- lettering: names cut out of little black-card ribbons, threads of pinholes down to each village ----
  const strutX = Array.from({ length: STRUTS }, (_, i) => ((i + 0.5) / STRUTS) * W);
  const boxes = [];
  const labels = [];
  const overlaps = (a) => boxes.some((b) => {
    for (const sh of [-W, 0, W]) if (a.x0 + sh < b.x1 && a.x1 + sh > b.x0 && a.y0 < b.y1 && a.y1 > b.y0) return true;
    return false;
  });
  const hitsStrut = (x0, x1) => strutX.some((s) => { for (const sh of [-W, 0, W]) if (x0 < s + sh + 14 && x1 > s + sh - 14) return true; return false; });
  const font = (px, w = 700) => `${w} ${px}px "Palatino Linotype", Palatino, "Book Antiqua", "Iowan Old Style", Georgia, serif`;
  // villages as obstacles so ribbons don't hide them
  for (const v of villageDrawn) boxes.push({ x0: v.x - v.s * 1.6, x1: v.x + v.s * 1.6, y0: v.top, y1: v.y + 4 });
  const order = villageDrawn.filter((v) => v.p.pr >= 2).sort((a, b) => b.p.pr - a.p.pr || a.p.d - b.p.d);
  const seen = new Set();
  for (const pass of [0, 1]) for (const v of order) {
    if (seen.has(v.p.name)) continue;
    const px = pass ? 24 : v.p.pr >= 4 ? 50 : v.p.pr >= 3 ? 41 : 31;
    g.font = font(px);
    const tw = g.measureText(v.p.name).width;
    const bw = tw + px * 1.1, bh = px * 1.28;
    let placed = null;
    for (let row = 0; row < 15 && !placed; row++) {
      for (const dx of [0, -0.3, 0.3, -0.6, 0.6, -0.9, 0.9]) {
        const cx = v.x + dx * bw, by = v.top - 16 - row * (bh * 0.62) - bh;
        if (by < 120) break;
        const box = { x0: cx - bw / 2 - 6, x1: cx + bw / 2 + 6, y0: by - 4, y1: by + bh + 4 };
        if (overlaps(box) || hitsStrut(box.x0, box.x1)) continue;
        placed = { cx, by, box }; break;
      }
    }
    for (let row = 0; row < 8 && !placed; row++) {
      for (const dx of [0, -0.4, 0.4, -0.8, 0.8]) {
        const cx = v.x + dx * bw, by = v.y + 22 + row * (bh * 0.62);
        if (by + bh > H - 200) break;
        const box = { x0: cx - bw / 2 - 6, x1: cx + bw / 2 + 6, y0: by - 4, y1: by + bh + 4 };
        if (overlaps(box) || hitsStrut(box.x0, box.x1)) continue;
        placed = { cx, by, box, below: true }; break;
      }
    }
    if (!placed) continue;
    seen.add(v.p.name);
    boxes.push(placed.box);
    const { cx, by } = placed;
    const draw = (sx) => {
      const x = cx + sx;
      // thread of pinholes from the ribbon down to the village
      g.fillStyle = css(1, 0.94, 0.7);
      const y0 = placed.below ? by - 6 : by + bh + 6, y1 = placed.below ? v.y + 4 : v.top - 2, vx = v.x + sx;
      const n = Math.max(0, Math.floor((y1 - y0) / 9));
      for (let i = 0; i <= n; i++) { const t = n ? i / n : 0; g.beginPath(); g.arc(x + (vx - x) * t, y0 + (y1 - y0) * t, 1.5, 0, 7); g.fill(); }
      // ribbon with swallowtail ends
      g.fillStyle = DARK;
      const l = x - bw / 2, r = x + bw / 2, t = by, b = by + bh, notch = bh * 0.32;
      g.beginPath(); g.moveTo(l - notch * 0.9, t); g.lineTo(r + notch * 0.9, t); g.lineTo(r + notch * 0.1, (t + b) / 2); g.lineTo(r + notch * 0.9, b); g.lineTo(l - notch * 0.9, b); g.lineTo(l - notch * 0.1, (t + b) / 2); g.closePath(); g.fill();
      // cut letters
      g.fillStyle = HOLE; g.font = font(px); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(v.p.name, x, by + bh * 0.54);
      // tiny cut stars at the ribbon ends
      star4(l + px * 0.08, (t + b) / 2, px * 0.14); star4(r - px * 0.08, (t + b) / 2, px * 0.14);
    };
    draw(0); if (cx - bw < 0) draw(W); if (cx + bw > W) draw(-W);
    labels.push({ name: v.p.name, u: (((cx % W) + W) % W) / W, v: (by + bh / 2) / H, p: v.p });
  }

  // ---- frame: struts and the decorated borders ----
  g.fillStyle = DARK;
  for (const s of strutX) g.fillRect(s - 7, 0, 14, H);
  g.fillRect(0, 0, W, 44); g.fillRect(0, H - 22, W, 22);
  // border cut patterns: little stars above, scallops of light below
  g.fillStyle = css(1, 0.92, 0.62);
  for (let x = 20; x < W; x += 46) { star4(x, 22, 8); }
  for (let x = 0; x < W; x += 40) { g.beginPath(); g.arc(x + 20, H - 22, 7, 0, Math.PI); g.fill(); }

  return { canvas: cv, labels, X, YH };
}
