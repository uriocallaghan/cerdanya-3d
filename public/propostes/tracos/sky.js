// The sky, painted with the same brush: broad azure strokes and towering cumulus.
// Strokes live on a panorama (azimuth, elevation in degrees); main.js rolls it behind the land.
const D = Math.PI / 180;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const hex = (h) => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// elevation (degrees) → sky colour: pale and warm at the horizon, clean azure above
const GRAD = [[-3, '#efe6cf'], [0, '#f5edd6'], [2.2, '#dcebf0'], [5.5, '#a9d0f0'], [10, '#70aeeb'], [17, '#4d98e5'], [30, '#3f8fe0'], [64, '#2f7fd8']].map(([e, c]) => [e, hex(c)]);
function skyColour(el) {
  if (el <= GRAD[0][0]) return GRAD[0][1];
  for (let k = 1; k < GRAD.length; k++) if (el < GRAD[k][0]) return mix(GRAD[k - 1][1], GRAD[k][1], (el - GRAD[k - 1][0]) / (GRAD[k][0] - GRAD[k - 1][0]));
  return GRAD[GRAD.length - 1][1];
}

export const SKY_FLOATS = 12;   // az, el, len, wid | roll, shape, alpha, order | r, g, b, pad

export function makeSky(sunFromRight = true) {
  const R = rng(4242), S = [];
  const put = (az, el, len, wid, roll, shape, alpha, col) => S.push(az * D, el * D, len * D, wid * D, roll * D, shape, alpha, S.length / SKY_FLOATS, col[0], col[1], col[2], 0);

  // 1 — the blue: broad, loose strokes laid across each other, bigger towards the zenith
  for (let el = 62; el > -3.2; ) {
    const step = 1.5 + Math.max(0, el) * 0.07;
    const len0 = 11 + Math.max(0, el) * 0.3;
    const lean = (R() - 0.5) * 22;                                                    // each pass of the brush has its own slant
    for (let az = R() * 4; az < 360; ) {
      const len = len0 * (0.7 + R() * 0.8), e = el + (R() - 0.5) * step * 1.5;
      let col = skyColour(e + (R() - 0.5) * 2);
      const v = 1 + (R() - 0.5) * 0.05; col = [col[0] * v, col[1] * v, Math.min(1, col[2] * (v + 0.01))];
      if (R() < 0.14 && e > 3) col = mix(col, [1, 1, 1], 0.08 + R() * 0.1);           // a lighter drag of the brush
      if (R() < 0.12 && e > 6) col = mix(col, hex('#5a7fe0'), 0.16);                  // a cooler one
      const alpha = e < 0.4 ? (R() < 0.5 + e * 0.25 ? 0.78 : 0) : 1;                  // the sky thins out, raggedly, onto bare canvas
      if (alpha) put(az, e, len, step * (2.1 + R() * 0.9), lean + (R() - 0.5) * 26, R() < 0.5 ? 7 : R() < 0.6 ? 4 : 0, alpha, col);
      az += len * (0.55 + R() * 0.2);
    }
    el -= step * 0.95;
  }
  // a little visible brushwork on top
  for (let k = 0; k < 700; k++) {
    const el = 1.5 + R() * R() * 50, az = R() * 360;
    let col = skyColour(el);
    col = R() < 0.6 ? mix(col, [1, 1, 1], 0.06 + R() * 0.09) : mix(col, hex('#3b78d8'), 0.1 + R() * 0.1);
    put(az, el, 5 + R() * 8 + el * 0.12, 1.1 + R() * 1.4 + el * 0.03, (R() - 0.5) * 40, R() < 0.5 ? 2 : 3, 0.78, col);
  }

  // 2 — clouds
  const lx = sunFromRight ? 0.58 : -0.58, ly = 0.81;
  const WHITE = hex('#ffffff'), WARM = hex('#fffbef'), PEARL = hex('#eef0fa'), LILAC = hex('#c9cdf0'), BLUE = hex('#a3b1e2'), UNDER = hex('#8b9dd6');
  /** One cumulus: a heap of round puffs with a flat base. `far` = small, pale, low contrast. */
  function cumulus(az0, base, width, heightDeg, far = 0) {
    // silhouette: one or two towers over a broad shoulder
    const towers = [{ x: (R() - 0.5) * width * 0.3, h: 1, w: width * (0.2 + R() * 0.1) }];
    if (width > 9) towers.push({ x: towers[0].x + (R() < 0.5 ? -1 : 1) * width * (0.24 + R() * 0.1), h: 0.55 + R() * 0.25, w: width * 0.2 });
    if (width > 16) towers.push({ x: towers[0].x + (R() - 0.5) * width * 0.7, h: 0.4 + R() * 0.3, w: width * 0.16 });
    const top = (x) => {
      let t = 0.26 * Math.max(0, 1 - (Math.abs(x) / (width * 0.5)) ** 2.2);        // shoulder
      for (const w of towers) t = Math.max(t, w.h * Math.max(0, 1 - ((x - w.x) / w.w) ** 2) ** 0.7);
      return t * heightDeg;
    };
    const puffs = [];
    const n = Math.round(20 + width * 1.9);
    for (let k = 0; k < n; k++) {
      const x = (R() - 0.5) * width * 0.96, t = top(x);
      if (t < heightDeg * 0.06) continue;
      const onTop = R() < 0.42;                                   // many puffs sit right on the outline: the cauliflower edge
      const r = (0.07 + R() * 0.08) * heightDeg * (onTop ? 0.85 : 1.25) + 0.25;
      const y = onTop ? t - r * (0.55 + R() * 0.3) : r * 0.4 + R() * Math.max(0, t - r * 1.6);
      puffs.push({ x, y: Math.max(r * 0.25, y), r });
    }
    puffs.sort((a, b) => b.y - a.y);                              // high ones first, the lower bulges overlap them
    // the flat, shaded base first
    for (let x = -width * 0.46; x < width * 0.46; x += 0.5 + R() * 0.5) {
      if (top(x) < heightDeg * 0.1) continue;
      const col = mix(UNDER, BLUE, R());
      put(az0 + x, base + 0.25 + R() * 0.5, 1.6 + R() * 1.6, 0.5 + R() * 0.3, (R() - 0.5) * 6, 4, 1, far ? mix(col, skyColour(base + 1), 0.5) : col);
    }
    for (const p of puffs) {
      const dabs = [];
      const m = Math.max(6, Math.round(p.r * p.r * (far ? 5.5 : 6.5)));
      for (let k = 0; k < m; k++) {
        const a = R() * Math.PI * 2, q = Math.sqrt(R()), rho = p.r * q;
        const x = p.x + Math.cos(a) * rho, y = p.y + Math.sin(a) * rho;
        if (y < 0.1) continue;
        const lit = (Math.cos(a) * lx + Math.sin(a) * ly) * q * 0.62 + (y / heightDeg) * 0.5 + 0.12 + (R() - 0.5) * 0.14;
        dabs.push({ x, y, a, lit, q });
      }
      dabs.sort((a, b) => a.lit - b.lit);                         // darks first, whites last
      for (const d of dabs) {
        let col = d.lit < 0.12 ? mix(UNDER, BLUE, clamp(d.lit / 0.12 + 0.5)) : d.lit < 0.36 ? mix(BLUE, LILAC, (d.lit - 0.12) / 0.24) : d.lit < 0.58 ? mix(LILAC, PEARL, (d.lit - 0.36) / 0.22) : d.lit < 0.78 ? mix(PEARL, WARM, (d.lit - 0.58) / 0.2) : WHITE;
        if (far) col = mix(col, skyColour(base + d.y), 0.42);
        const len = p.r * (0.7 + R() * 0.5) * (d.lit > 0.58 ? 0.9 : 1.1);
        // dabs follow the roundness of the puff
        put(az0 + d.x, base + d.y, len, len * (0.5 + R() * 0.2), (d.a / D) + 90 + (R() - 0.5) * 40, d.lit > 0.58 ? 1 : R() < 0.5 ? 1 : 3, 1, col);
      }
    }
  }
  // distant, pale ones along the horizon
  for (let az = R() * 20; az < 360; az += 14 + R() * 22) cumulus(az, 0.6 + R() * 0.6, 5 + R() * 6, 1.6 + R() * 1.6, 1);
  // the big ones. The first two frame the opening view.
  cumulus(243, 2.0, 16, 17);
  cumulus(224, 2.8, 10, 9);
  cumulus(268, 2.5, 13, 11);
  for (let az = 296; az < 566; az += 20 + R() * 16) cumulus(az + (R() - 0.5) * 6, 1.8 + R() * 1.4, 9 + R() * 12, 6 + R() * 9);
  return new Float32Array(S);
}
