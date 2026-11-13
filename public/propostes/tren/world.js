// Tren Groc — the world: elevation, painted ground, the railway, villages and the things along the line.
// Everything lives in a local metric frame (x east, y north, metres) around 1.87E 42.45N.

export const SUN_AZ = (245 * Math.PI) / 180; // afternoon sun, WSW
export const SUN_EL = (34 * Math.PI) / 180;

const loadPixels = async (url) => {
  const blob = await (await fetch(url)).blob();
  const bmp = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(bmp, 0, 0);
  return { w: bmp.width, h: bmp.height, d: x.getImageData(0, 0, bmp.width, bmp.height).data };
};

export function hash2(i, j) { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function hash1(i) { return hash2(i, 91283); }

// tileable value noise, 256x256
const NS = 256;
function makeNoise(seed, cell) {
  const n = new Float32Array(NS * NS), g = NS / cell;
  for (let j = 0; j < NS; j++) for (let i = 0; i < NS; i++) {
    const fx = i / cell, fy = j / cell, x0 = Math.floor(fx), y0 = Math.floor(fy), u = fx - x0, v = fy - y0;
    const su = u * u * (3 - 2 * u), sv = v * v * (3 - 2 * v);
    const h = (a, b) => hash2(((a % g) + g) % g + seed * 131, ((b % g) + g) % g + seed * 71);
    n[j * NS + i] = (h(x0, y0) * (1 - su) + h(x0 + 1, y0) * su) * (1 - sv) + (h(x0, y0 + 1) * (1 - su) + h(x0 + 1, y0 + 1) * su) * sv;
  }
  return n;
}
export const NOISE = (() => { const a = makeNoise(1, 32), b = makeNoise(2, 16), c = makeNoise(3, 8), o = new Float32Array(NS * NS); for (let k = 0; k < o.length; k++) o[k] = a[k] * 0.55 + b[k] * 0.3 + c[k] * 0.15; return o; })();
export const noiseAt = (x, y) => NOISE[((y & 255) << 8) | (x & 255)];

export async function loadWorld(base) {
  const [grid, demP, landP, route, places] = await Promise.all([
    fetch(base + 'data/grid.json').then((r) => r.json()),
    loadPixels(base + 'data/dem.webp'),
    loadPixels(base + 'data/land.webp'),
    fetch(base + 'data/route.json').then((r) => r.json()),
    fetch('/data/places.geojson').then((r) => r.json()),
  ]);
  const W = { grid };
  const { DW, DH, DC, LW, LH, LC, X0, Y1, LNG0, LAT0, KX, KY } = grid;
  // elevation
  const dem = new Float32Array(DW * DH);
  for (let k = 0; k < dem.length; k++) dem[k] = (demP.d[k * 4] * 256 + demP.d[k * 4 + 1]) / 4;
  W.dem = dem;
  W.height = (x, y) => {
    let fi = (x - X0) / DC, fj = (Y1 - y) / DC;
    if (fi < 0) fi = 0; else if (fi > DW - 1.001) fi = DW - 1.001;
    if (fj < 0) fj = 0; else if (fj > DH - 1.001) fj = DH - 1.001;
    const i = fi | 0, j = fj | 0, u = fi - i, v = fj - j, k = j * DW + i;
    return (dem[k] * (1 - u) + dem[k + 1] * u) * (1 - v) + (dem[k + DW] * (1 - u) + dem[k + DW + 1] * u) * v;
  };
  W.toLocal = (lng, lat) => [(lng - LNG0) * KX, (lat - LAT0) * KY];

  // land classes + luminance
  const N = LW * LH, cls = new Uint8Array(N), lum = new Uint8Array(N);
  for (let k = 0; k < N; k++) { cls[k] = landP.d[k * 4]; lum[k] = landP.d[k * 4 + 1]; }
  W.cls = cls; W.lum = lum;
  W.classAt = (x, y) => { const i = Math.round((x - X0) / LC), j = Math.round((Y1 - y) / LC); if (i < 0 || j < 0 || i >= LW || j >= LH) return 0; return cls[j * LW + i]; };
  W.lumAt = (x, y) => { const i = Math.round((x - X0) / LC), j = Math.round((Y1 - y) / LC); if (i < 0 || j < 0 || i >= LW || j >= LH) return 0; return lum[j * LW + i]; };

  buildPaint(W);
  buildRoute(W, route);
  buildPlaces(W, places.features);
  return W;
}

// ---------- the painted ground (albedo × afternoon light), with a mip pyramid ----------
const FIELD = [
  [219, 205, 118], [201, 214, 112], [186, 214, 104], [166, 206, 96], [146, 198, 90], [122, 186, 86], [98, 174, 88], [134, 176, 82],
  [228, 214, 140], [176, 204, 98],
];
function buildPaint(W) {
  const { DW, DH, DC, LW, LH, LC, X0, Y1 } = W.grid;
  // hillshade on the 50 m grid
  const sx = Math.sin(SUN_AZ) * Math.cos(SUN_EL), sy = Math.cos(SUN_AZ) * Math.cos(SUN_EL), sz = Math.sin(SUN_EL);
  const shade = new Float32Array(DW * DH), north = new Float32Array(DW * DH);
  for (let j = 1; j < DH - 1; j++) for (let i = 1; i < DW - 1; i++) {
    const k = j * DW + i, d = W.dem;
    const gx = (d[k + 1] - d[k - 1]) / (2 * DC), gy = (d[k - DW] - d[k + DW]) / (2 * DC); // dz/dx (east), dz/dy (north)
    const nx = -gx, ny = -gy, nz = 1, l = Math.hypot(nx, ny, nz);
    shade[k] = (nx * sx + ny * sy + nz * sz) / l / sz;
    north[k] = Math.max(0, gy) / (Math.hypot(gx, gy) + 1e-3) * Math.min(1, Math.hypot(gx, gy) * 3);
  }
  const shadeAt = (fi, fj) => { const i = Math.min(DW - 2, fi | 0), j = Math.min(DH - 2, fj | 0), u = fi - i, v = fj - j, k = j * DW + i; return (shade[k] * (1 - u) + shade[k + 1] * u) * (1 - v) + (shade[k + DW] * (1 - u) + shade[k + DW + 1] * u) * v; };
  const paint = new Uint8ClampedArray(LW * LH * 4);
  const { cls, lum } = W;
  for (let j = 0; j < LH; j++) for (let i = 0; i < LW; i++) {
    const k = j * LW + i, x = X0 + i * LC, y = Y1 - j * LC;
    const fi = i * LC / DC, fj = j * LC / DC;
    const h = W.height(x, y);
    let c = cls[k];
    const ln = lum[k] / 255;
    const n1 = noiseAt(i, j), n2 = noiseAt(i * 3 + 17, j * 3 + 5), n3 = noiseAt((i >> 2) + 101, (j >> 2) + 33);
    let r, g, b;
    if (c === 0) c = h > 2250 ? 3 : n3 > 0.48 ? 2 : 1;
    if (c === 1 || c === 6 && h > 1700) {
      if (h < 1650) {
        const lvl = Math.round(ln * 15), reg = Math.floor(hash2(Math.floor(x / 900), Math.floor(y / 900)) * 10);
        let p = FIELD[(lvl * 3 + reg) % 10];
        if (ln < 0.35) p = FIELD[5 + (lvl & 1)];
        [r, g, b] = p;
        const t = (n2 - 0.5) * 18; r += t; g += t; b += t * 0.5;
        if (i < LW - 1 && j < LH - 1) {
          const k2 = k + 1, k3 = k + LW;
          const e = (cls[k2] === 1 && Math.abs(lum[k2] - lum[k]) >= 34) || (cls[k3] === 1 && Math.abs(lum[k3] - lum[k]) >= 34);
          if (e && hash2(i >> 2, j >> 2) < 0.55) { r = r * 0.45 + 52 * 0.55; g = g * 0.45 + 112 * 0.55; b = b * 0.45 + 72 * 0.55; }
        }
      } else {
        const a = Math.min(1, (h - 1650) / 750);
        r = 168 - a * 18 + (ln - 0.5) * 30; g = 196 - a * 30 + (ln - 0.5) * 24; b = 92 - a * 4;
        if (h > 2150 && n2 > 0.62) { r = 176; g = 168; b = 150; }
      }
    } else if (c === 2) {
      const d = n2 > 0.6 ? 1 : 0;
      r = 30 + d * 30 + n1 * 16; g = 84 + d * 34 + n1 * 18; b = 70 + d * 8 + n1 * 10;
      if (h > 1900) { r -= 4; g -= 8; b += 2; }
    } else if (c === 3) {
      const t = n2 * 30 + ln * 30;
      r = 160 + t; g = 152 + t; b = 160 + t * 0.9;
      if (n1 > 0.62 && h < 2600) { r = 150; g = 170; b = 104; }
    } else if (c === 4 || (c === 6 && h <= 1700)) {
      r = 92 + n1 * 30; g = 156 + n1 * 30; b = 214 + n1 * 20;
    } else { // built
      const t = hash2(i, j);
      if (t < 0.45) { r = 196; g = 176; b = 150; } else if (t < 0.7) { r = 178; g = 96; b = 72; } else if (t < 0.85) { r = 118; g = 116; b = 128; } else { r = 150; g = 190; b = 96; }
    }
    // afternoon light: warm on sunlit slopes, blue-violet in shade
    let s = shadeAt(fi, fj);
    if (c === 4 || c === 6 && h <= 1700) s = 1;
    s = Math.max(0.05, Math.min(1.7, s));
    let m = 0.42 + 0.58 * Math.min(1.3, s);
    r *= m; g *= m; b *= m;
    if (s < 1) { const q = Math.min(1, (1 - s) * 0.9); r = r * (1 - q) + r * 0.72 * q; g = g * (1 - q) + g * 0.78 * q; b = b * (1 - q) + Math.min(255, b * 1.25 + 18) * q; }
    else { const q = (s - 1); r += q * 40; g += q * 26; b -= q * 12; }
    // summer névés on high north faces
    const nf = north[Math.min(DH - 1, fj | 0) * DW + Math.min(DW - 1, fi | 0)];
    if (h > 2520 && nf > 0.45 && n1 + (h - 2520) / 800 > 0.72) { r = 236; g = 240; b = 252; }
    paint[k * 4] = r; paint[k * 4 + 1] = g; paint[k * 4 + 2] = b; paint[k * 4 + 3] = 255;
  }
  // mip pyramid (packed RGB in Uint32 for fast lookup)
  const levels = [];
  let w = LW, hh = LH, src = paint;
  for (let L = 0; L < 6; L++) {
    const u32 = new Uint32Array(src.buffer.slice(0));
    levels.push({ w, h: hh, d: u32, src });
    const nw = Math.max(1, w >> 1), nh = Math.max(1, hh >> 1), dst = new Uint8ClampedArray(nw * nh * 4);
    for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) for (let c = 0; c < 4; c++) {
      const a = ((j * 2) * w + i * 2) * 4 + c, bq = a + 4 * (i * 2 + 1 < w ? 1 : 0), cq = a + w * 4 * (j * 2 + 1 < hh ? 1 : 0), dq = cq + 4 * (i * 2 + 1 < w ? 1 : 0);
      dst[(j * nw + i) * 4 + c] = (src[a] + src[bq] + src[cq] + src[dq]) >> 2;
    }
    w = nw; hh = nh; src = dst;
  }
  W.paint = levels;
  // forest canopy (blurred forest share × ~15 m) → a "surface" elevation for distant ridges
  const can = new Float32Array(DW * DH);
  for (let j = 0; j < DH; j++) for (let i = 0; i < DW; i++) {
    let f = 0, n = 0;
    for (let dj = 0; dj < 2; dj++) for (let di = 0; di < 2; di++) { const li = i * 2 + di, lj = j * 2 + dj; if (li < LW && lj < LH) { f += cls[lj * LW + li] === 2 ? 1 : 0; n++; } }
    can[j * DW + i] = n ? f / n : 0;
  }
  const can2 = new Float32Array(DW * DH);
  for (let j = 1; j < DH - 1; j++) for (let i = 1; i < DW - 1; i++) { let s2 = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) s2 += can[(j + dj) * DW + i + di]; can2[j * DW + i] = s2 / 9; }
  const surf = new Float32Array(DW * DH);
  for (let k = 0; k < surf.length; k++) surf[k] = W.dem[k] + Math.min(1, can2[k] * 1.4) * 15 * (0.75 + NOISE[k & 65535] * 0.5);
  const pyramid = (base) => {
    const dl = [{ w: DW, h: DH, d: base, c: DC }];
    for (let L = 1; L < 5; L++) {
      const p = dl[L - 1], nw = p.w >> 1, nh = p.h >> 1, d = new Float32Array(nw * nh);
      for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) { const a = j * 2 * p.w + i * 2; d[j * nw + i] = Math.max((p.d[a] + p.d[a + 1] + p.d[a + p.w] + p.d[a + p.w + 1]) / 4, Math.max(p.d[a], p.d[a + 1], p.d[a + p.w], p.d[a + p.w + 1]) - 25); }
      dl.push({ w: nw, h: nh, d, c: p.c * 2 });
    }
    return dl;
  };
  W.demMips = pyramid(W.dem);
  W.surfMips = pyramid(surf);
}

// ---------- the railway ----------
function buildRoute(W, route) {
  const P = route.points, n = P.length;
  const xs = new Float32Array(n), ys = new Float32Array(n), al = new Float32Array(n), ss = new Float32Array(n);
  for (let i = 0; i < n; i++) { xs[i] = P[i][0]; ys[i] = P[i][1]; al[i] = P[i][2]; if (i) ss[i] = ss[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]); }
  // smooth altitude (steady grade) and heading
  // the rails ride the steady grade, but never below the real ground (no buried camera)
  const dmh = new Float32Array(n); for (let i = 0; i < n; i++) dmh[i] = W.height(P[i][0], P[i][1]);
  const al2 = al.map((a, i) => { let s = 0; for (let k = -6; k <= 6; k++) s += dmh[Math.max(0, Math.min(n - 1, i + k))]; return Math.max(a, s / 13 - 1.5); });
  const alS = al2.map((_, i) => { let s = 0, w = 0; for (let k = -8; k <= 8; k++) { const j = Math.max(0, Math.min(n - 1, i + k)); s += al2[j]; w++; } return s / w; });
  const hd = new Float32Array(n);
  for (let i = 0; i < n; i++) { const a = Math.max(0, i - 3), b = Math.min(n - 1, i + 3); hd[i] = Math.atan2(xs[b] - xs[a], ys[b] - ys[a]); }
  const R = { n, xs, ys, al: alS, ss, hd, length: ss[n - 1] };
  R.stations = route.stations.map((st) => ({ ...st, s: ss[st.i], x: xs[st.i], y: ys[st.i] }));
  R.stations[0].alt = 1592; // highest station of the line
  const idxAt = (s) => { let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ss[m] <= s) lo = m; else hi = m; } return lo; };
  R.idxAt = idxAt;
  R.at = (s, out) => {
    s = Math.max(0, Math.min(R.length - 0.01, s));
    const i = idxAt(s), t = (s - ss[i]) / (ss[i + 1] - ss[i] || 1);
    out.x = xs[i] + (xs[i + 1] - xs[i]) * t; out.y = ys[i] + (ys[i + 1] - ys[i]) * t; out.alt = alS[i] + (alS[i + 1] - alS[i]) * t;
    let dh = hd[i + 1] - hd[i]; if (dh > Math.PI) dh -= 2 * Math.PI; if (dh < -Math.PI) dh += 2 * Math.PI; out.hd = hd[i] + dh * t;
    out.look = interpAngle(R.look, i, t); out.side = R.side[i];
    return out;
  };
  // which side shows the valley, leg by leg (between stations): left on the high balcony from Bolquera to Estavar,
  // right through the loops of Sallagosa, Er and Santa Llocaia, left again from Oceja toward Puigcerdà and the Cadí
  const LEG_SIDE = [1, 1, 1, -1, -1, -1, -1, 1, 1, 1, 1, 1];
  const target = W.toLocal(1.92, 42.39);
  const side = new Int8Array(n);
  for (let i = 0, leg = 0; i < n; i++) { while (leg < R.stations.length && R.stations[leg].s + 450 <= ss[i]) leg++; side[i] = LEG_SIDE[Math.min(leg, LEG_SIDE.length - 1)]; }
  // look direction: the side's normal, turned a little toward the heart of the valley, then smoothed
  const look = new Float32Array(n), raw = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let a = hd[i] - side[i] * Math.PI / 2;
    const bt = Math.atan2(target[0] - xs[i], target[1] - ys[i]);
    let d = bt - a; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    const lim = side[i] > 0 && ss[i] < R.stations[2].s ? 0.75 : 0.4; a += Math.max(-lim, Math.min(lim, d * 0.7));
    // never stare into a hillside: turn (within ±50°) toward the most open view
    let best = a, bs = 1e9;
    for (let dv = -0.87; dv <= 0.871; dv += 0.087) {
      const az = a + dv, sa = Math.sin(az), ca = Math.cos(az); let blk = -1;
      for (const dd of [200, 400, 700, 1100, 1700, 2600, 4000]) blk = Math.max(blk, (W.height(xs[i] + sa * dd, ys[i] + ca * dd) - alS[i]) / dd);
      const sc = blk + Math.abs(dv) * 0.05; if (sc < bs) { bs = sc; best = az; }
    }
    raw[i] = best;
  }
  for (let i = 0; i < n; i++) {
    let cx = 0, cy = 0; for (let k = -24; k <= 24; k++) { const j = Math.max(0, Math.min(n - 1, i + k)), w = 1 - Math.abs(k) / 25; cx += Math.sin(raw[j]) * w; cy += Math.cos(raw[j]) * w; }
    look[i] = Math.atan2(cx, cy);
  }
  // at the stations, look square out of the window so the platform and its sign stand in front of you
  for (let i = 0; i < n; i++) {
    let w = 0; for (const st of R.stations) w = Math.max(w, 1 - Math.abs(ss[i] - st.s) / 420);
    if (w <= 0) continue; w = w * w * (3 - 2 * w);
    const nrm = hd[i] - side[i] * Math.PI / 2; let d = nrm - look[i]; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    look[i] += d * w;
  }
  R.look = look; R.side = side;
  // tunnels / cuttings where the ground rises well above the rails
  const cover = new Float32Array(n);
  for (let i = 0; i < n; i++) cover[i] = W.height(xs[i], ys[i]) - alS[i];
  R.cover = cover;
  W.route = R;
}
function interpAngle(arr, i, t) { const a = arr[i], b = arr[Math.min(arr.length - 1, i + 1)]; let d = b - a; if (d > Math.PI) d -= 2 * Math.PI; if (d < -Math.PI) d += 2 * Math.PI; return a + d * t; }

// ---------- villages ----------
function buildPlaces(W, feats) {
  W.places = feats.map((f, n) => {
    const p = f.properties, [x, y] = W.toLocal(...f.geometry.coordinates);
    const ground = W.height(x, y);
    const pr = p.priority, rnd = (k) => hash2(n * 17 + 3, k);
    const count = p.name === 'Puigcerdà' ? 90 : pr >= 3 ? 34 : pr === 2 ? 15 : p.kind === 'isolated_dwelling' ? 2 : 6;
    const rad = p.name === 'Puigcerdà' ? 430 : pr >= 3 ? 210 : pr === 2 ? 120 : 70;
    const houses = [];
    for (let k = 0; k < count; k++) {
      const a = rnd(k * 3) * Math.PI * 2, r = Math.sqrt(rnd(k * 3 + 1)) * rad;
      const hx = x + Math.cos(a) * r, hy = y + Math.sin(a) * r;
      houses.push({ x: hx, y: hy, z: W.height(hx, hy), w: 9 + rnd(k * 3 + 2) * 9, h: 6 + rnd(k + 50) * 6, roof: rnd(k + 90), wall: rnd(k + 130), rot: rnd(k + 170) });
    }
    houses.sort((a, b) => a.y - b.y);
    const church = pr >= 2 || p.name === 'Vià' || p.name === 'Odelló' ? { x: x + 18, y: y - 10, z: W.height(x + 18, y - 10) } : null;
    return { name: p.name, pr, kind: p.kind, desc: p.description || '', alt: p.altitude ?? Math.round(ground / 5) * 5, altKnown: p.altitude != null, x, y, z: ground, houses, church, vis: 0, losT: -1, seen: false, rad };
  });
}
