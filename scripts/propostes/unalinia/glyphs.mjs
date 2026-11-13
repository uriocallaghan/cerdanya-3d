// "Drawn objects" — little one-stroke figures spliced into the ink tours.
// Point flags: 0 = smooth (spline through), 1 = curl (scribble loop), 2 = sharp corner.
export const SMOOTH = 0, CURL = 1, SHARP = 2;

// One-stroke house: walls, roof, door. Base centre (bx,by), wall w×h, roof rh.
export function house(bx, by, w, h, rh, rand, door = true) {
  const l = bx - w / 2, r = bx + w / 2, t = by - h, eave = w * 0.12;
  const P = [[l, by], [l, t], [l - eave, t], [bx, t - rh], [r + eave, t], [r, t], [r, by]];
  if (door) {
    const dx = bx + (rand() - 0.5) * w * 0.3, dw = w * 0.22, dh = h * 0.58;
    P.push([dx + dw / 2, by], [dx + dw / 2, by - dh], [dx - dw / 2, by - dh], [dx - dw / 2, by]);
  }
  P.push([l, by]);
  return P.map(([x, y]) => [x, y, SHARP]);
}

// Bell tower with a pyramid spire and an arched window; base centre.
export function tower(bx, by, w, h, spire) {
  const l = bx - w / 2, r = bx + w / 2, t = by - h;
  const P = [[l, by, 2], [l, t, 2], [l - w * 0.1, t, 2], [bx, t - spire, 2], [bx, t - spire - w * 0.5, 2], [bx, t - spire, 2], [r + w * 0.1, t, 2], [r, t, 2]];
  // arched belfry window drawn on the way down the right wall
  const wy = t + h * 0.12, ww = w * 0.32, wh = h * 0.16;
  P.push([r, wy + wh, 2], [bx + ww / 2, wy + wh, 2], [bx + ww / 2, wy + ww / 2, 0]);
  for (let a = 1; a <= 5; a++) { const th = (a / 6) * Math.PI; P.push([bx + Math.cos(th) * ww / 2, wy + ww / 2 - Math.sin(th) * ww / 2, 0]); }
  P.push([bx - ww / 2, wy + ww / 2, 2], [bx - ww / 2, wy + wh, 2], [r, wy + wh, 2], [r, by, 2], [l, by, 2]);
  return P;
}

// Village: cluster of houses (and a church for bigger places), as one stroke.
export function village(cx, cy, scale, nHouses, church, rand) {
  const P = [];
  const spots = [];
  for (let i = 0; i < nHouses; i++) {
    const a = rand() * Math.PI * 2, rr = Math.sqrt(rand()) * scale * (0.6 + nHouses * 0.18);
    spots.push([cx + Math.cos(a) * rr * 1.5, cy + Math.sin(a) * rr * 0.55]);
  }
  spots.sort((a, b) => a[1] - b[1] || a[0] - b[0]); // back rows first
  let churchDone = !church;
  for (let i = 0; i < spots.length; i++) {
    const [x, y] = spots[i];
    if (!churchDone && i >= Math.floor(spots.length / 2) - 1) {
      // nave + tower
      const tw = scale * 0.55;
      P.push(...house(x, y, scale * 1.5, scale * 0.8, scale * 0.45, rand, true));
      P.push(...tower(x + scale * 0.75 + tw / 2, y, tw, scale * 1.9, scale * 0.9));
      P.push([x - scale * 0.75, y, 2]);
      churchDone = true; continue;
    }
    const w = scale * (0.8 + rand() * 0.45), h = w * (0.65 + rand() * 0.3);
    P.push(...house(x, y, w, h, w * (0.42 + rand() * 0.15), rand, rand() < 0.7));
  }
  return P;
}

// Puigcerdà: a long row of town houses up on its hill and the big bell tower.
export function puigcerda(cx, cy, scale, rand) {
  const P = [];
  const row = [];
  for (let i = 0; i < 9; i++) row.push([cx - scale * 4.6 + i * scale * 1.05 + (rand() - 0.5) * scale * 0.2, cy + Math.abs(i - 4) * scale * 0.12]);
  for (let i = 0; i < row.length; i++) {
    const [x, y] = row[i];
    if (i === 4) { P.push(...tower(x, y, scale * 0.95, scale * 3.6, scale * 1.4)); continue; }
    const w = scale * (0.95 + rand() * 0.2), h = scale * (1.0 + rand() * 0.5);
    P.push(...house(x, y, w, h, w * 0.45, rand, true));
  }
  // second row in front
  for (let i = 0; i < 6; i++) {
    const x = cx - scale * 3 + i * scale * 1.2, y = cy + scale * 1.1 + (rand() - 0.5) * scale * 0.2;
    const w = scale * (0.85 + rand() * 0.25);
    P.push(...house(x, y, w, w * 0.8, w * 0.45, rand, rand() < 0.6));
  }
  return P;
}

// Sheep: scalloped wool body, head, four legs — facing dir (±1).
export function sheep(x, y, s, dir, rand) {
  const P = [];
  const bw = s, bh = s * 0.55;
  const legs = [-0.32, -0.12, 0.14, 0.32];
  P.push([x - dir * bw * 0.45, y, 2]);
  for (const lx of dir > 0 ? legs : legs.slice().reverse()) {
    const px = x + lx * bw;
    P.push([px - dir * 0.05 * s, y, 2], [px - dir * 0.05 * s, y + s * 0.38, 2], [px + dir * 0.05 * s, y + s * 0.38, 2], [px + dir * 0.05 * s, y, 2]);
  }
  // head
  const hx = x + dir * bw * 0.62, hy = y - bh * 0.55;
  P.push([x + dir * bw * 0.48, y - bh * 0.2, 0]);
  for (let a = 0; a <= 8; a++) {
    const th = (a / 8) * Math.PI * 2 + Math.PI * 0.5;
    P.push([hx + dir * Math.sin(th) * s * 0.16, hy - Math.cos(th) * s * 0.12 + s * 0.1 - s * 0.1, 0]);
  }
  // fleecy top: bumps from front to back
  const n = 6;
  for (let i = 0; i <= n; i++) {
    const u = i / n, th = Math.PI * u;
    const ex = x + dir * Math.cos(th) * bw * 0.5, ey = y - bh * 0.35 - Math.sin(th) * bh * 0.75;
    P.push([ex, ey, i === 0 || i === n ? 0 : 1]);
  }
  P.push([x - dir * bw * 0.5, y - bh * 0.1, 0], [x - dir * bw * 0.45, y, 2]);
  return P;
}

// Fir: zigzag tiers from the tip, then trunk.
export function fir(x, y, h, rand) {
  const w = h * (0.34 + rand() * 0.08), tiers = 4;
  const P = [[x, y - h, 2]];
  for (let i = 1; i <= tiers; i++) {
    const v = i / tiers, yy = y - h + v * h * 0.82, ww = w * (0.35 + 0.65 * v);
    P.push([x - ww, yy, 2], [x - ww * 0.35, yy - h * 0.06, 2]);
  }
  P.push([x - w * 0.12, y - h * 0.18, 2], [x - w * 0.08, y, 2], [x + w * 0.08, y, 2], [x + w * 0.12, y - h * 0.18, 2]);
  for (let i = tiers; i >= 1; i--) {
    const v = i / tiers, yy = y - h + v * h * 0.82, ww = w * (0.35 + 0.65 * v);
    P.push([x + ww * 0.35, yy - h * 0.06, 2], [x + ww, yy, 2]);
  }
  P.push([x, y - h, 2]);
  return P;
}

// Sun: an outward spiral followed by a ring of rays (zigzag star).
export function sunGlyph(cx, cy, R) {
  const P = [];
  const turns = 6.5, n = 260;
  for (let i = 0; i <= n; i++) {
    const u = i / n, th = u * turns * Math.PI * 2, r = 1.5 + u * R;
    P.push([cx + Math.cos(th) * r, cy + Math.sin(th) * r, 0]);
  }
  const rays = 18, th0 = turns * Math.PI * 2;
  for (let i = 0; i <= rays * 2; i++) {
    const th = th0 + (i / (rays * 2)) * Math.PI * 2;
    const r = i % 2 ? R * 1.75 : R * 1.18;
    P.push([cx + Math.cos(th) * r, cy + Math.sin(th) * r, 2]);
  }
  return P;
}

// Marching-squares contour of a binary mask (W×H), returns closed polylines.
export function contours(mask, W, H, step = 2) {
  const gw = Math.floor(W / step), gh = Math.floor(H / step);
  const v = (x, y) => (x < 0 || y < 0 || x >= gw || y >= gh ? 0 : mask[(y * step) * W + x * step] ? 1 : 0);
  const segs = new Map();
  const key = (x, y) => `${x},${y}`;
  const add = (a, b) => { const ka = key(...a); if (!segs.has(ka)) segs.set(ka, []); segs.get(ka).push(b); };
  for (let y = -1; y < gh; y++) for (let x = -1; x < gw; x++) {
    const c = v(x, y) | (v(x + 1, y) << 1) | (v(x + 1, y + 1) << 2) | (v(x, y + 1) << 3);
    if (c === 0 || c === 15) continue;
    const T = [x * 2 + 1, y * 2], R = [x * 2 + 2, y * 2 + 1], B = [x * 2 + 1, y * 2 + 2], L = [x * 2, y * 2 + 1];
    const tbl = { 1: [[L, T]], 2: [[T, R]], 3: [[L, R]], 4: [[R, B]], 5: [[L, T], [R, B]], 6: [[T, B]], 7: [[L, B]], 8: [[B, L]], 9: [[B, T]], 10: [[T, R], [B, L]], 11: [[B, R]], 12: [[R, L]], 13: [[R, T]], 14: [[T, L]] };
    for (const [a, b] of tbl[c]) add(a, b);
  }
  const lines = [];
  for (const [k0] of segs) {
    let k = k0; const pl = [];
    while (segs.has(k) && segs.get(k).length) {
      const [hx, hy] = k.split(',').map(Number); pl.push([(hx / 2) * step, (hy / 2) * step]);
      const nx = segs.get(k).pop(); if (!segs.get(k).length) segs.delete(k);
      k = key(...nx);
    }
    if (pl.length > 8) lines.push(pl);
  }
  return lines;
}

// Resample a polyline at a fixed spacing.
export function resample(pl, d, closed = false) {
  const src = closed ? [...pl, pl[0]] : pl;
  const out = [src[0].slice(0, 2)]; let acc = 0;
  for (let i = 1; i < src.length; i++) {
    let [x0, y0] = src[i - 1]; const [x1, y1] = src[i];
    let seg = Math.hypot(x1 - x0, y1 - y0);
    while (acc + seg >= d) {
      const t = (d - acc) / seg; x0 += (x1 - x0) * t; y0 += (y1 - y0) * t; seg = Math.hypot(x1 - x0, y1 - y0);
      out.push([x0, y0]); acc = 0;
    }
    acc += seg;
  }
  return out;
}

// Chaikin smoothing
export function chaikin(pl, it = 2) {
  let p = pl;
  for (let k = 0; k < it; k++) {
    const q = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const [ax, ay] = p[i], [bx, by] = p[i + 1];
      q.push([ax * 0.75 + bx * 0.25, ay * 0.75 + by * 0.25], [ax * 0.25 + bx * 0.75, ay * 0.25 + by * 0.75]);
    }
    q.push(p[p.length - 1]); p = q;
  }
  return p;
}
