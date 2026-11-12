// Builds the stacked, jigsawed board: one slab per contour band, sanded round edges, end grain at the cut.
// Marching triangles on a coarse grid of the (smoothed) DEM: each slab's top is the clipped region
// {field ≥ 0}; its cut edge is extruded down from the contour with a quarter-round bevel.

export const THRESH = [-1e9, 1080, 1240, 1400, 1560, 1720, 1880, 2040, 2200, 2360, 2520, 2680, 2820];

export function buildBoard(H, Mk, GW, GH, opt) {
  const { step, U, T, R } = opt; // grid step (px), world units per px, slab thickness, bevel radius
  const NX = Math.floor((GW - 1) / step) + 1, NY = Math.floor((GH - 1) / step) + 1, NV = NX * NY;
  const hv = new Float32Array(NV), mv = new Float32Array(NV);
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const s = (j * step) * GW + i * step;
    hv[j * NX + i] = H[s]; mv[j * NX + i] = Mk[s];
  }
  const NL = THRESH.length;
  const field = (k, out) => {
    for (let v = 0; v < NV; v++) {
      const m = (mv[v] - 0.5) * 500;
      out[v] = k === 0 ? m : Math.min(hv[v] - THRESH[k], m);
    }
    return out;
  };
  const wx = (i) => (i * step - GW / 2) * U, wz = (j) => (j * step - GH / 2) * U;

  const pos = [], nor = [], att = [], idx = [];
  let nv = 0;
  const pushV = (x, y, z, nx, ny, nz, layer, paint) => { pos.push(x, y, z); nor.push(nx, ny, nz); att.push(layer, paint); return nv++; };

  // level map for placing toys: highest slab whose field is ≥ 0 at each grid vertex
  const level = new Int8Array(NV).fill(-1);
  let f = new Float32Array(NV), fn = new Float32Array(NV);
  field(0, f);
  const deep = new Uint8Array(NV), tmp = new Uint8Array(NV);
  const NB = 2; // bevel steps

  for (let k = 0; k < NL; k++) {
    if (k + 1 < NL) field(k + 1, fn); else fn.fill(-1);
    for (let v = 0; v < NV; v++) if (f[v] >= 0) level[v] = k;
    // "deep inside the next slab": erode (fn ≥ 0) by 2 vertices; caps there are hidden
    for (let v = 0; v < NV; v++) deep[v] = fn[v] >= 0 ? 1 : 0;
    for (let it = 0; it < 2; it++) {
      tmp.set(deep);
      for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
        const v = j * NX + i; if (!tmp[v]) continue;
        if (i === 0 || j === 0 || i === NX - 1 || j === NY - 1 || !tmp[v - 1] || !tmp[v + 1] || !tmp[v - NX] || !tmp[v + NX]) deep[v] = 0;
      }
    }
    const top = (k + 1) * T, bot = k === 0 ? 0 : k * T - 0.004;
    const capMap = new Map();
    const gridVert = (v) => {
      let id = capMap.get(v);
      if (id === undefined) { id = pushV(wx(v % NX), top, wz((v / NX) | 0), 0, 1, 0, k, 1); capMap.set(v, id); }
      return id;
    };
    const grad = (v) => {
      const i = v % NX, j = (v / NX) | 0;
      const gx = f[j * NX + Math.min(NX - 1, i + 1)] - f[j * NX + Math.max(0, i - 1)];
      const gz = f[Math.min(NY - 1, j + 1) * NX + i] - f[Math.max(0, j - 1) * NX + i];
      return [gx, gz];
    };
    const edgeMap = new Map(); // edge key → { cap id, wall base id }
    const edgeVert = (a, b) => {
      const key = a < b ? a * NV + b : b * NV + a;
      let e = edgeMap.get(key);
      if (e) return e;
      const t = f[a] / (f[a] - f[b]);
      const ax = wx(a % NX), az = wz((a / NX) | 0), bx = wx(b % NX), bz = wz((b / NX) | 0);
      const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
      const ga = grad(a), gb = grad(b);
      let nx = -(ga[0] + (gb[0] - ga[0]) * t), nz = -(ga[1] + (gb[1] - ga[1]) * t);
      const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
      const cap = pushV(x, top, z, 0, 1, 0, k, 1);
      // bevel + wall profile
      const wall = nv;
      for (let s = 0; s <= NB; s++) {
        const ph = (s / NB) * Math.PI * 0.5, sn = Math.sin(ph), cs = Math.cos(ph);
        pushV(x + nx * R * sn, top - R + R * cs, z + nz * R * sn, nx * sn, cs, nz * sn, k, 1 - s / NB);
      }
      pushV(x + nx * R, bot, z + nz * R, nx, 0, nz, k, 0);
      e = { cap, wall };
      edgeMap.set(key, e);
      return e;
    };
    const tri = (a, b, c) => {
      const fa = f[a], fb = f[b], fc = f[c];
      if (fa < 0 && fb < 0 && fc < 0) return;
      if (deep[a] && deep[b] && deep[c]) return;
      if (fa >= 0 && fb >= 0 && fc >= 0) { idx.push(gridVert(a), gridVert(b), gridVert(c)); return; }
      const vs = [a, b, c], poly = [], cross = [];
      for (let q = 0; q < 3; q++) {
        const p0 = vs[q], p1 = vs[(q + 1) % 3];
        if (f[p0] >= 0) poly.push(gridVert(p0));
        if ((f[p0] >= 0) !== (f[p1] >= 0)) { const e = edgeVert(p0, p1); poly.push(e.cap); cross.push(e); }
      }
      for (let q = 1; q + 1 < poly.length; q++) idx.push(poly[0], poly[q], poly[q + 1]);
      if (cross.length === 2) {
        const [e0, e1] = cross;
        for (let s = 0; s <= NB; s++) idx.push(e0.wall + s, e1.wall + s, e1.wall + s + 1, e0.wall + s, e1.wall + s + 1, e0.wall + s + 1);
      }
    };
    for (let j = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++) {
      const a = j * NX + i, b = a + 1, c = a + NX + 1, d = a + NX;
      if ((i + j) & 1) { tri(a, b, c); tri(a, c, d); } else { tri(a, b, d); tri(b, c, d); }
    }
    const t = f; f = fn; fn = t;
  }
  return {
    pos: new Float32Array(pos), nor: new Float32Array(nor), att: new Float32Array(att),
    idx: new Uint32Array(idx), level, NX, NY, nv,
  };
}
