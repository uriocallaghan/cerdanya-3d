// Loads the baked valley: height grid (metres) + scene description.
export async function loadData(base = './data/') {
  const [hb, scene] = await Promise.all([
    fetch(base + 'height.bin').then((r) => r.arrayBuffer()),
    fetch(base + 'scene.json').then((r) => r.json()),
  ]);
  const H = new Uint16Array(hb), N = scene.hn, E = scene.hext;
  // bilinear height (m) at disk coords u (east), v (south)
  const heightAt = (u, v) => {
    let x = ((u + E) / (2 * E)) * (N - 1), y = ((v + E) / (2 * E)) * (N - 1);
    x = Math.max(0, Math.min(N - 1.0001, x)); y = Math.max(0, Math.min(N - 1.0001, y));
    const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, i = iy * N + ix;
    return (H[i] * (1 - fx) + H[i + 1] * fx) * (1 - fy) + (H[i + N] * (1 - fx) + H[i + N + 1] * fx) * fy;
  };
  return { H, N, E, scene, heightAt };
}
