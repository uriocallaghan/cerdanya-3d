// Villages as engraved clusters of stone houses with red roofs, churches and bell towers.
import { rng } from './hatch.mjs';
import { SUN } from './gbuffer.mjs';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const S = (p, w, layer = 8) => ({ p, w, layer });

// hatch a convex polygon with parallel lines along (dx,dy), spacing sp, width w
export function hatchPoly(poly, dx, dy, sp, w, layer = 8, o = {}) {
  const out = [];
  const n = poly.length / 2;
  const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  const nx = -dy, ny = dx; // offset direction
  let a = Infinity, b = -Infinity;
  for (let i = 0; i < n; i++) { const t = poly[i * 2] * nx + poly[i * 2 + 1] * ny; a = Math.min(a, t); b = Math.max(b, t); }
  const ph = o.phase ?? 0.5;
  for (let t = a + sp * ph; t < b; t += sp) {
    // intersect the line {p: p·n = t} with the polygon
    const xs = [];
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const ax = poly[j * 2], ay = poly[j * 2 + 1], bx = poly[i * 2], by = poly[i * 2 + 1];
      const ta = ax * nx + ay * ny, tb = bx * nx + by * ny;
      if ((ta <= t && tb > t) || (tb <= t && ta > t)) {
        const k = (t - ta) / (tb - ta);
        const x = ax + (bx - ax) * k, y = ay + (by - ay) * k;
        xs.push(x * dx + y * dy, x, y);
      }
    }
    if (xs.length < 6) continue;
    // sort intersections along the line; fill between pairs (even-odd)
    const idx = [];
    for (let k = 0; k < xs.length; k += 3) idx.push(k);
    idx.sort((p, q) => xs[p] - xs[q]);
    for (let m = 0; m + 1 < idx.length; m += 2) {
      const x0 = xs[idx[m] + 1], y0 = xs[idx[m] + 2], x1 = xs[idx[m + 1] + 1], y1 = xs[idx[m + 1] + 2];
      const L = Math.hypot(x1 - x0, y1 - y0);
      if (L < (o.minL ?? 0.6)) continue;
      const inset = Math.min(L * 0.1, o.inset ?? 0.15);
      const ux = (x1 - x0) / L, uy = (y1 - y0) / L;
      out.push(S([x0 + ux * inset, y0 + uy * inset, x1 - ux * inset, y1 - uy * inset], [w * (o.w0 ?? 1), w * (o.w1 ?? 1)], layer));
    }
  }
  return out;
}

function hull(pts) {
  const P = [];
  for (let i = 0; i < pts.length; i += 2) P.push([pts[i], pts[i + 1]]);
  P.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const p of P) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
  for (let i = P.length - 1; i >= 0; i--) { const p = P[i]; while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); }
  up.pop(); lo.pop();
  return lo.concat(up).flat();
}

// a gabled box in world space. cx,cy centre (m), ang orientation, L along ridge, D across, Hw walls, Hr ridge above walls
// opts: tower (pyramid roof instead of gable)
export function building(G, cx, cy, ang, L, D, Hw, Hr, o = {}) {
  const { cam, height } = G;
  const z0 = o.z0 ?? height(cx, cy) - 1;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const dc = Math.hypot(cx - cam.X, cy - cam.Y);
  const tilt = o.tilt ?? 0.42; // the engraver looks at houses from higher than he stands
  const P = (u, v, h) => {
    const X = cx + u * ca - v * sa, Y = cy + u * sa + v * ca;
    const p = cam.project(X, Y, z0 + h);
    p[1] -= (Math.hypot(X - cam.X, Y - cam.Y) - dc) * (cam.fy / dc) * tilt;
    return p;
  };
  const hl = L / 2, hd = D / 2;
  const base = [[-hl, -hd], [hl, -hd], [hl, hd], [-hl, hd]];
  const B = base.map(([u, v]) => P(u, v, 0)), T = base.map(([u, v]) => P(u, v, Hw));
  const pyramid = !!o.pyramid;
  const R = pyramid ? [P(0, 0, Hw + Hr)] : [P(-hl, 0, Hw + Hr), P(hl, 0, Hw + Hr)];
  const d = B[0][2];
  const camX = cam.X, camY = cam.Y;
  const strokes = [];
  const paint = [];
  const roofCol = o.pyramid ? '#c27c64' : ['#cf7a5c', '#c4735a', '#d4866a', '#c07a62'][Math.floor(Math.abs(Math.sin(cx * 0.013 + cy * 0.007)) * 4) % 4];
  const unit = Math.max(0.6, L * cam.fx / d * 0.08); // scale of marks
  const lw = clamp(unit * 0.35, 0.28, 0.9);
  const sp = clamp(unit * 0.95, 0.75, 2.2);
  // walls: k -> between base[k] and base[k+1]
  const walls = [];
  for (let k = 0; k < 4; k++) {
    const a = base[k], b = base[(k + 1) % 4];
    const mu = (a[0] + b[0]) / 2, mv = (a[1] + b[1]) / 2;
    // outward normal in local frame
    const nl = [mu === 0 ? 0 : Math.sign(mu), mv === 0 ? 0 : Math.sign(mv)];
    const nX = nl[0] * ca - nl[1] * sa, nY = nl[0] * sa + nl[1] * ca;
    const wX = cx + mu * ca - mv * sa, wY = cy + mu * sa + mv * ca;
    const vis = nX * (camX - wX) + nY * (camY - wY) > 0;
    if (!vis) continue;
    const lit = clamp(nX * SUN.x + nY * SUN.y, -1, 1);
    const gable = !pyramid && nl[0] !== 0; // the short walls carry the gable
    const poly = [B[k][0], B[k][1], B[(k + 1) % 4][0], B[(k + 1) % 4][1], T[(k + 1) % 4][0], T[(k + 1) % 4][1]];
    if (gable) { const r = nl[0] > 0 ? R[1] : R[0]; poly.push(r[0], r[1]); }
    poly.push(T[k][0], T[k][1]);
    walls.push({ poly, lit, gable, k });
  }
  for (const w of walls) {
    const poly = w.poly, n = poly.length / 2;
    paint.push({ poly, color: w.lit > 0.15 ? '#efe2c0' : '#d9cba8' });
    // outline
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const bottom = i === 0;
      strokes.push(S([poly[i * 2], poly[i * 2 + 1], poly[j * 2], poly[j * 2 + 1]], [lw * (bottom ? 1.3 : 0.8), lw * (bottom ? 1.3 : 0.8)]));
    }
    if (w.lit < 0.15) {
      // shaded wall: vertical hatching, crossed when deep
      for (const s of hatchPoly(poly, 0, 1, sp, lw * (1.0 + (0.15 - w.lit) * 0.9))) strokes.push(s);
      if (w.lit < -0.35) for (const s of hatchPoly(poly, 1, 0.25, sp * 1.3, lw * 0.6)) strokes.push(s);
    } else if (w.lit < 0.55) {
      for (const s of hatchPoly(poly, 0, 1, sp * 1.6, lw * 0.55)) strokes.push(s);
    }
    // openings on big enough walls: a door and windows as dark nicks
    const wlen = Math.hypot(poly[2] - poly[0], poly[3] - poly[1]);
    if (wlen > 7 && !o.noOpenings) {
      const nwin = Math.max(1, Math.floor(wlen / 5));
      for (let q = 0; q < nwin; q++) {
        const t = (q + 0.5) / nwin;
        const bx = poly[0] + (poly[2] - poly[0]) * t, by = poly[1] + (poly[3] - poly[1]) * t;
        const hgt = Math.hypot(poly[(n - 1) * 2] - poly[0], poly[(n - 1) * 2 + 1] - poly[1]);
        const yy = by - hgt * 0.62;
        strokes.push(S([bx, yy, bx, yy + hgt * 0.22], [lw * 2.2, lw * 2.2]));
      }
    }
  }
  // roof planes
  const roofLines = [];
  if (pyramid) {
    const apex = R[0];
    for (let k = 0; k < 4; k++) {
      const a = T[k], b = T[(k + 1) % 4];
      const mu = (base[k][0] + base[(k + 1) % 4][0]) / 2, mv = (base[k][1] + base[(k + 1) % 4][1]) / 2;
      const nl = [mu === 0 ? 0 : Math.sign(mu), mv === 0 ? 0 : Math.sign(mv)];
      const nX = nl[0] * ca - nl[1] * sa, nY = nl[0] * sa + nl[1] * ca;
      const wX = cx + mu * ca - mv * sa, wY = cy + mu * sa + mv * ca;
      if (nX * (camX - wX) + nY * (camY - wY) <= 0) continue;
      const lit = nX * SUN.x + nY * SUN.y;
      const poly = [a[0], a[1], b[0], b[1], apex[0], apex[1]];
      paint.push({ poly, color: roofCol });
      roofLines.push(...[0, 1, 2].map((i) => S([poly[i * 2], poly[i * 2 + 1], poly[((i + 1) % 3) * 2], poly[((i + 1) % 3) * 2 + 1]], [lw, lw])));
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      for (const s of hatchPoly(poly, apex[0] - mx, apex[1] - my, sp * (lit > 0.2 ? 1.5 : 0.9), lw * (lit > 0.2 ? 0.6 : 1.2))) roofLines.push(s);
    }
  } else {
    for (const side of [-1, 1]) {
      // slope from ridge (v=0) to eave (v = side*hd)
      const nY0 = side, nlX = 0;
      const nX = nlX * ca - nY0 * sa, nY = nlX * sa + nY0 * ca;
      const pitch = Math.atan2(Hr, hd);
      // 3D normal of the roof plane
      const n3 = [nX * Math.sin(pitch), nY * Math.sin(pitch), Math.cos(pitch)];
      const ex = cx + 0 * ca - side * hd * 0.5 * sa, ey = cy + 0 * sa + side * hd * 0.5 * ca;
      const vx = camX - ex, vy = camY - ey, vz = cam.eye - (z0 + Hw + Hr / 2);
      if (n3[0] * vx + n3[1] * vy + n3[2] * vz * 0.3 <= 0) continue; // seen from below: hidden
      const lit = n3[0] * SUN.x + n3[1] * SUN.y + n3[2] * SUN.z;
      const e0 = side < 0 ? T[0] : T[3], e1 = side < 0 ? T[1] : T[2];
      // overhang a touch beyond the walls
      const poly = [R[0][0], R[0][1], R[1][0], R[1][1], e1[0], e1[1], e0[0], e0[1]];
      paint.push({ poly, color: roofCol });
      for (let i = 0; i < 4; i++) roofLines.push(S([poly[i * 2], poly[i * 2 + 1], poly[((i + 1) % 4) * 2], poly[((i + 1) % 4) * 2 + 1]], [lw * (i === 2 ? 1.4 : 0.9), lw * (i === 2 ? 1.4 : 0.9)]));
      const mx = (e0[0] + e1[0]) / 2 - (R[0][0] + R[1][0]) / 2, my = (e0[1] + e1[1]) / 2 - (R[0][1] + R[1][1]) / 2;
      // tiles: lines down the slope, more and heavier in shade
      for (const s of hatchPoly(poly, mx, my, sp * (lit > 0.45 ? 0.95 : 0.7), lw * (lit > 0.45 ? 0.75 : 1.3))) roofLines.push(s);
      if (lit < 0.3) for (const s of hatchPoly(poly, R[1][0] - R[0][0], R[1][1] - R[0][1], sp * 1.4, lw * 0.6)) roofLines.push(s);
    }
  }
  // the roof sits on top of the walls: walls clipped by roof silhouette is not needed for these small
  // marks; emit roof after walls (later strokes overdraw)
  const all = [];
  for (const p of B) all.push(p[0], p[1]);
  for (const p of T) all.push(p[0], p[1]);
  for (const p of R) all.push(p[0], p[1]);
  return { strokes: strokes.concat(roofLines), paint, sil: hull(all), d, top: Math.min(...R.map((p) => p[1]), ...T.map((p) => p[1])) };
}

// a whole village around (X,Y) metres
export function village(G, X, Y, nHouses, seed, o = {}) {
  const r = rng(seed);
  const { cam } = G;
  const d = Math.hypot(X - cam.X, Y - cam.Y);
  const E = clamp(d / 2300, 1.4, 4.6) * (o.scale ?? 1);
  const items = [];
  const streets = [];
  const ns = nHouses > 30 ? 5 : nHouses > 10 ? 3 : 2;
  for (let k = 0; k < ns; k++) streets.push(r() * Math.PI);
  const R = Math.sqrt(nHouses) * 13 * Math.pow(E, 0.8) * (o.spread ?? 1);
  for (let h = 0; h < nHouses; h++) {
    const st = streets[h % ns];
    const t = (r() - 0.5) * 2 * R * (0.4 + 0.6 * r());
    const off = (r() < 0.5 ? -1 : 1) * (9 + r() * 6) * E * 0.6 + (r() - 0.5) * R * 0.25;
    const x = X + Math.cos(st) * t - Math.sin(st) * off, y = Y + Math.sin(st) * t + Math.cos(st) * off;
    const L = (11 + r() * 8) * E, D = (8.5 + r() * 3.5) * E, Hw = (4.5 + r() * 3) * E * 0.9, Hr = (3.2 + r() * 1.6) * E;
    items.push({ x, y, ang: st + (r() - 0.5) * 0.25 + (r() < 0.3 ? Math.PI / 2 : 0), L, D, Hw, Hr });
  }
  const out = [];
  for (const it of items) out.push({ kind: 'house', ...it });
  if (o.church) {
    const ang = r() * Math.PI;
    out.push({ kind: 'house', x: X + 4 * E, y: Y, ang, L: 24 * E, D: 11 * E, Hw: 11 * E, Hr: 5 * E });
    const tx = X + 4 * E + Math.cos(ang) * 14 * E, ty = Y + Math.sin(ang) * 14 * E;
    out.push({ kind: 'tower', x: tx, y: ty, ang, L: (o.towerW ?? 7) * E, D: (o.towerW ?? 7) * E, Hw: (o.towerH ?? 20) * E, Hr: (o.towerW ?? 7) * 0.7 * E });
  }
  return { parts: out, E, d };
}
