// Lakes: flat connected regions of the DEM (lake surfaces are perfectly level in the model).
export function findLakes(T, seeds = []) {
  const { W, H, h, inside } = T;
  const lake = new Uint8Array(W * H), seen = new Uint8Array(W * H);
  const flat = (k) => {
    const x = k % W, y = (k / W) | 0; if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2) return false;
    let mn = 1e9, mx = -1e9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const v = h[k + j * W + i]; mn = Math.min(mn, v); mx = Math.max(mx, v); }
    return mx - mn < 0.6;
  };
  const regions = [];
  const grow = (k0, minSize, maxDh) => {
    const h0 = h[k0], st = [k0], cells = []; seen[k0] = 1;
    while (st.length) {
      const k = st.pop(); cells.push(k);
      for (const d of [1, -1, W, -W]) { const n = k + d; if (seen[n] || !inside[n] || Math.abs(h[n] - h0) > maxDh) continue; seen[n] = 1; st.push(n); }
      if (cells.length > 4000) break;
    }
    if (cells.length >= minSize && cells.length < 4000) { for (const k of cells) lake[k] = 1; regions.push({ n: cells.length, h: h0, cells }); }
  };
  for (let k = 0; k < W * H; k++) if (inside[k] && !seen[k] && h[k] > 1500 && flat(k)) grow(k, 12, 0.5);
  for (const [x, y] of seeds) { const k = (y | 0) * W + (x | 0); seen[k] = 0; grow(k, 1, 1.5); }
  return { lake, regions };
}
