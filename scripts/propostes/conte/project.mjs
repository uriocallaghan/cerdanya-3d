// Stage 2 — the drawing convention. Plan position comes straight from the map; every point is then
// pushed up the page by its height, and the picture is resolved from the front (south) to the back
// so nearer ground hides farther ground. The result is a "what is seen here" buffer: for every pixel
// of the painting, the map row that shows through, plus the silhouette edges where one ridge
// overlaps the land behind it (those become the ink lines).
import { bil, clamp, sstep, fbm, vnoise } from './util.mjs';

export const WORLD_W = 2048;       // width of the land painting in world units (= px of the overview)
export const K = 0.8;              // foreshortening of north–south distances
export const E = 0.028;            // map px of lift per metre above the datum
export const DATUM = 900;
export const BAND = 9;             // how far past the outline the paint is allowed to trail off (map px)
export const MX0 = 243, MX1 = 1111;   // map columns shown (territory x 257..1097 plus a margin)
export const MY0 = 127, MY1 = 791;
export const S = WORLD_W / (MX1 - MX0);   // world px per map px (2.25)

export function makeProjection(T) {
  const { W2, Hh2, H2, dOut, DW, DH } = T;
  // elevation with a little hand tremor: craggier high up, calm on the plain
  const elev = (mx, my) => {
    const h = bil(H2, W2, Hh2, mx * 2 - 0.5, my * 2 - 0.5);
    const rough = sstep(1250, 2500, h);
    return h + (fbm(mx * 0.45, my * 0.45, 2, 5) - 0.5) * (8 + 60 * rough) + (vnoise(mx * 1.6, my * 1.6, 9) - 0.5) * (2 + 9 * rough);
  };
  // peaks get an extra push so the summits read as little painted mountains
  const lift = (h) => (h - DATUM) * E + 15 * Math.pow(sstep(1900, 2950, h), 1.6);
  const dout = (mx, my) => bil(dOut, DW, DH, mx - 0.5, my - 0.5);
  // how much paint there is: solid inside the outline, a ragged dry-brush edge just beyond it
  const cover = (mx, my) => {
    const d = dout(mx, my); if (d >= BAND) return 0; if (d <= 0) return 1;
    const a = 1 - sstep(1.0, BAND - 1.0, d + (fbm(mx * 0.42, my * 0.42, 3, 77) - 0.5) * 7.5);
    return sstep(0.3, 0.7, a);
  };
  // world y before the vertical offset
  const rawY = (mx, my) => ((my - MY0) * K - lift(elev(mx, my))) * S;
  // find the vertical extent
  let top = 1e9, bottom = -1e9;
  for (let mx = MX0; mx <= MX1; mx += 1.5) for (let my = MY0 - BAND; my <= MY1 + BAND; my += 1.5) {
    if (cover(mx, my) <= 0) continue;
    const y = rawY(mx, my); if (y < top) top = y; if (y > bottom) bottom = y;
  }
  const OY = Math.ceil(-top + 14);
  const WORLD_H = Math.ceil((bottom + OY + 70) / 64) * 64;
  const wx = (mx) => (mx - MX0) * S;
  const wy = (mx, my) => rawY(mx, my) + OY;
  return { elev, lift, dout, cover, wx, wy, OY, WORLD_H };
}

// Resolve visibility at `scale` px per world unit. Returns src (map row seen at each pixel, NaN = nothing)
// and the silhouette edges per column.
export function resolve(T, P, scale) {
  const W = Math.round(WORLD_W * scale), Hh = Math.round(P.WORLD_H * scale);
  const src = new Float32Array(W * Hh).fill(NaN);
  const edges = [];                                 // per column: [y, gap, my, ...]
  const sky = new Float32Array(W).fill(NaN), skyMy = new Float32Array(W);
  const dmy = 1 / (S * scale * K * 2.2);
  for (let c = 0; c < W; c++) {
    const mx = MX0 + (c + 0.5) / (S * scale);
    let ymin = Hh, prevY = NaN, prevMy = 0, hidden = false, owner = NaN;
    const col = [];
    for (let my = MY1 + BAND; my >= MY0 - BAND; my -= dmy) {
      if (P.cover(mx, my) <= 0) { prevY = NaN; hidden = false; continue; }
      const ys = P.wy(mx, my) * scale;
      if (ys < ymin) {
        if (!Number.isNaN(prevY)) {
          const r0 = Math.max(0, Math.ceil(ys - 0.5)), r1 = Math.min(Hh - 1, Math.ceil(ymin - 0.5) - 1);
          const span = prevY - ys;
          for (let r = r1; r >= r0; r--) { const t = span > 1e-6 ? clamp((r + 0.5 - ys) / span, 0, 1) : 0; src[r * W + c] = my + t * (prevMy - my); }
          if (hidden && !Number.isNaN(owner)) col.push(ymin, owner - my, owner);
        }
        ymin = ys; owner = my; hidden = false;
      } else hidden = true;
      prevY = ys; prevMy = my;
    }
    edges.push(col);
    if (!Number.isNaN(owner)) { sky[c] = ymin; skyMy[c] = owner; }
  }
  return { W, Hh, src, edges, sky, skyMy, scale };
}

// Link the per-column silhouette points into polylines (in world units).
export function chainEdges(R, P, T) {
  const { W, edges, scale } = R;
  const minGap = 0.55, tol = 1.8;
  let open = [];   // chains still growing: {pts:[x,y,gap,my...], y}
  const done = [];
  const finish = (ch) => { if (ch.pts.length >= 4 * 5) done.push(ch.pts); };
  for (let c = 0; c < W; c++) {
    const col = edges[c], used = new Uint8Array(open.length), next = [];
    for (let k = 0; k < col.length; k += 3) {
      const y = col[k], gap = col[k + 1], my = col[k + 2];
      if (gap < minGap) continue;
      let best = -1, bd = tol;
      for (let o = 0; o < open.length; o++) { if (used[o]) continue; const d = Math.abs(open[o].y - y); if (d < bd) { bd = d; best = o; } }
      if (best >= 0) { used[best] = 1; const ch = open[best]; ch.pts.push((c + 0.5) / scale, y / scale, gap, my); ch.y = y; ch.miss = 0; next.push(ch); }
      else next.push({ pts: [(c + 0.5) / scale, y / scale, gap, my], y, miss: 0 });
    }
    for (let o = 0; o < open.length; o++) if (!used[o]) { const ch = open[o]; if (++ch.miss <= 2) next.push(ch); else finish(ch); }
    open = next;
  }
  open.forEach(finish);
  // the skyline against the paper/sky, split where the land trails off
  const skies = []; let cur = null;
  for (let c = 0; c < W; c++) {
    const y = R.sky[c], mx = MX0 + (c + 0.5) / (S * scale);
    const ok = !Number.isNaN(y) && P.dout(mx, R.skyMy[c]) < 0.6;
    if (ok && cur && Math.abs(y - cur.y) < 3.5) { cur.pts.push((c + 0.5) / scale, y / scale, 8, R.skyMy[c]); cur.y = y; }
    else { if (cur && cur.pts.length >= 4 * 6) skies.push(cur.pts); cur = ok ? { pts: [(c + 0.5) / scale, y / scale, 8, R.skyMy[c]], y } : null; }
  }
  if (cur && cur.pts.length >= 4 * 6) skies.push(cur.pts);
  return { ridges: done, skies };
}
