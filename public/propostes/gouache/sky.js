// The sky behind the map: towering cumulus painted once on a 2D canvas as a
// seamless horizontal tile. Crisp white tops, blue-lilac undersides.

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lerp = (a, b, t) => a + (b - a) * t;
const rgb = (c) => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

const WHITE = [255, 255, 255],
  CREAM = [255, 251, 236],
  SHADE = [198, 212, 246],
  UNDER = [150, 170, 230],
  LILAC = [176, 168, 228];
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * A cumulus is a heap of small puffs filling a silhouette (a broad body plus
 * one or more towers). Every puff is drawn top to bottom as a shaded disc
 * with a lit disc pushed towards the sun (upper left), which leaves a crisp
 * crescent of shadow: that is what makes the cauliflower. A blue-lilac wash
 * then darkens the flat underside.
 */
function cumulus(ctx, cx, base, width, height, r, opts = {}) {
  const bumps = [{ x: 0, w: 0.62, h: 0.42 + r() * 0.1 }];
  const towers = opts.towers ?? 1 + Math.floor(r() * 2.2);
  for (let k = 0; k < towers; k++)
    bumps.push({ x: (r() - 0.5) * 0.5, w: 0.2 + r() * 0.16, h: k ? 0.55 + r() * 0.3 : 1 });
  const topAt = (t) => {
    let m = 0;
    for (const b of bumps) {
      const d = (t - b.x) / b.w;
      m = Math.max(m, b.h * Math.max(0, 1 - d * d));
    }
    return m * smooth(0.5, 0.36, Math.abs(t));
  };
  const unit = Math.max(4, height * (opts.puff ?? 0.092)),
    puffs = [];
  for (let t = -0.5; t <= 0.5; t += (unit * 0.62) / width) {
    const H = topAt(t) * height;
    if (H < unit * 0.5) continue;
    for (let y = unit * 0.75; y < H; y += unit * 0.62) {
      const crown = y > H - unit * 1.1; // the outline is made of bigger, rounder heads
      puffs.push({
        x: cx + t * width + (r() - 0.5) * unit * 0.7,
        y: base - y + (r() - 0.5) * unit * 0.4,
        r: unit * (crown ? 0.95 + r() * 0.55 : 0.75 + r() * 0.45),
        crown: crown || r() < 0.1,
      });
    }
  }
  if (!puffs.length) return;
  // small heads budding on the outline
  for (const p of puffs.slice()) {
    if (!p.crown || r() > 0.55) continue;
    const a = -Math.PI * (0.15 + r() * 0.7);
    puffs.push({ x: p.x + Math.cos(a) * p.r * 0.85, y: p.y + Math.sin(a) * p.r * 0.85, r: p.r * (0.38 + r() * 0.22), crown: true });
  }
  puffs.sort((a, b) => a.y - b.y);
  const top = Math.min(...puffs.map((p) => p.y - p.r)),
    span = Math.max(1, base - top),
    tint = opts.tint ?? 0;
  ctx.save();
  // body first, flat; then the heads with their crescents of shadow on top
  for (const p of puffs) {
    if (p.crown) continue;
    const h = (base - p.y) / span;
    ctx.fillStyle = rgb(mix(mix(WHITE, CREAM, h * 0.6), SHADE, Math.pow(1 - h, 2.2) * 0.75 + tint * 0.15));
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, 7);
    ctx.fill();
  }
  for (const p of puffs) {
    if (!p.crown) continue;
    const h = (base - p.y) / span, // 0 at the base, 1 at the crown
      side = (p.x - cx) / width + 0.5, // 0 sunny side, 1 far side
      k = Math.min(1, 0.3 + Math.pow(1 - h, 1.5) * 0.6 + side * 0.3 + tint * 0.25);
    ctx.fillStyle = rgb(mix(WHITE, mix(SHADE, UNDER, 1 - h), k));
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, 7);
    ctx.fill();
    ctx.fillStyle = rgb(mix(mix(WHITE, CREAM, h * 0.6), SHADE, Math.pow(1 - h, 2.2) * 0.75 + tint * 0.15));
    ctx.beginPath();
    ctx.arc(p.x - p.r * 0.17, p.y - p.r * 0.22, p.r * 0.9, 0, 7);
    ctx.fill();
  }
  // the underside
  ctx.beginPath();
  for (const p of puffs) {
    ctx.moveTo(p.x + p.r, p.y);
    ctx.arc(p.x, p.y, p.r, 0, 7);
  }
  ctx.clip();
  const g = ctx.createLinearGradient(0, base - span * (0.36 + tint * 0.2), 0, base);
  const u = mix(UNDER, LILAC, 0.25 + tint * 0.3);
  g.addColorStop(0, `rgba(${u[0] | 0},${u[1] | 0},${u[2] | 0},0)`);
  g.addColorStop(0.55, `rgba(${u[0] | 0},${u[1] | 0},${u[2] | 0},0.42)`);
  g.addColorStop(1, `rgba(${u[0] | 0},${u[1] | 0},${u[2] | 0},0.8)`);
  ctx.fillStyle = g;
  ctx.fillRect(cx - width, top, width * 2, span);
  ctx.restore();
}

/** Paints the cloud tile. `w`,`h` tile size and `vw` viewport width in CSS px; returns a canvas (w·s × h·s). */
export function paintSky(w, h, vw, scale, seed = 5) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale);
  c.height = Math.round(h * scale);
  const ctx = c.getContext('2d');
  ctx.scale(scale, scale);
  const r = rng(seed);
  const u = Math.min(vw, h * 0.62); // a unit that keeps clouds sensible on any screen
  const wrap = (fn, x, half) => {
    fn(x);
    if (x - half < 0) fn(x + w);
    if (x + half > w) fn(x - w);
  };
  // far, small fair-weather clouds high in the blue
  const far = Math.max(4, Math.round(w / (u * 0.45)));
  for (let i = 0; i < far; i++) {
    const x = ((i + r()) / far) * w,
      y = h * (0.07 + r() * 0.2),
      ww = u * (0.14 + r() * 0.14);
    wrap((xx) => cumulus(ctx, xx, y, ww, ww * 0.42, rng(200 + i), { towers: 1, tint: 0.35, puff: 0.2 }), x, ww);
  }
  // the great towers, standing behind the mountains, with smaller company
  const n = Math.max(2, Math.round(w / (u * 0.95)));
  for (let i = 0; i < n; i++) {
    const x0 = ((i + 0.3 + r() * 0.4) / n) * w,
      ww0 = u * (0.26 + r() * 0.14),
      y0 = h * (0.36 + r() * 0.1);
    wrap((xx) => cumulus(ctx, xx, y0, ww0, ww0 * 0.6, rng(250 + i), { towers: 1, tint: 0.2, puff: 0.15 }), x0 + (w / n) * 0.5, ww0);
    const ww = u * (0.56 + r() * 0.26),
      hh = u * (0.5 + r() * 0.3),
      y = h * (0.4 + r() * 0.09);
    wrap((xx) => cumulus(ctx, xx, y, ww, hh, rng(300 + i)), x0, ww);
  }
  // a low sea of cloud under the land
  const low = Math.max(4, Math.round(w / (u * 0.4)));
  for (let i = 0; i < low; i++) {
    const x = ((i + r()) / low) * w,
      ww = u * (0.6 + r() * 0.45),
      y = h * (1.02 + r() * 0.05);
    wrap((xx) => cumulus(ctx, xx, y, ww, ww * 0.3, rng(400 + i), { towers: 2, tint: 0.4, puff: 0.2 }), x, ww);
  }
  return c;
}

/**
 * Cloud shadows for the ground: a tile of soft violet shapes, seamless in both
 * directions, laid in three washes so the edge is stepped like gouache.
 */
export function paintShadows(w, h, seed = 9) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const r = rng(seed);
  const blobs = [];
  for (let i = 0; i < 6; i++) {
    const cx = ((i % 3) + 0.2 + r() * 0.6) * (w / 3),
      cy = (Math.floor(i / 3) + 0.2 + r() * 0.6) * (h / 2),
      rx = w * (0.07 + r() * 0.06),
      n = 5 + Math.floor(r() * 4),
      parts = [];
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n - 0.5;
      parts.push({ x: cx + t * rx * 2.2 + (r() - 0.5) * rx * 0.3, y: cy + (r() - 0.5) * rx * 0.5, r: rx * (0.34 + r() * 0.3) * (1 - Math.abs(t) * 0.7) });
    }
    blobs.push(parts);
  }
  for (const [grow, alpha] of [
    [1.14, 0.1],
    [1.0, 0.14],
    [0.84, 0.13],
  ]) {
    ctx.fillStyle = `rgba(52, 62, 150, ${alpha})`;
    for (const parts of blobs)
      for (let ox = -w; ox <= w; ox += w)
        for (let oy = -h; oy <= h; oy += h) {
          ctx.beginPath();
          for (const p of parts) {
            ctx.moveTo(p.x + ox + p.r * grow, p.y + oy);
            ctx.arc(p.x + ox, p.y + oy, p.r * grow, 0, 7);
          }
          ctx.fill();
        }
  }
  return c;
}
