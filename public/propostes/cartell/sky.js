// Sky, sun rays and crisp geometric cumulus for the «cartell» posters.

export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export function drawSky(g, gc, env) {
  const { a, pal, S, horizon, mix, rgba, P } = env;
  const H = Math.max(a.h * 0.3, horizon + 10);
  // airbrushed gradient: deep zenith → pale warm horizon
  const gr = g.createLinearGradient(0, -P, 0, H);
  pal.sky.forEach(([t, c]) => gr.addColorStop(t, c));
  g.fillStyle = gr; g.fillRect(-P, -P, a.w + 2 * P, a.h + 2 * P);

  // sun and radiating stripes
  const sx = S.sun.x * a.w, sy = S.sun.y * a.h, R = S.sun.r * a.w;
  if (S.rays) {
    const n = S.rays.n || 30, reach = Math.hypot(a.w, a.h) * 1.1;
    const rg = g.createRadialGradient(sx, sy, R, sx, sy, reach * (S.rays.reach || 0.75));
    rg.addColorStop(0, rgba(pal.ray, S.rays.alpha || 0.3)); rg.addColorStop(1, rgba(pal.ray, 0));
    g.fillStyle = rg; g.beginPath();
    const rot = (S.rays.rot || 0) * Math.PI / 180;
    for (let i = 0; i < n; i += 2) {
      const a0 = rot + (i / n) * Math.PI * 2, a1 = rot + ((i + 1) / n) * Math.PI * 2;
      g.moveTo(sx, sy); g.lineTo(sx + Math.cos(a0) * reach, sy + Math.sin(a0) * reach); g.lineTo(sx + Math.cos(a1) * reach, sy + Math.sin(a1) * reach); g.closePath();
    }
    g.fill();
  }
  if (S.sun.r > 0) {
    const hg = g.createRadialGradient(sx, sy, R * 0.8, sx, sy, R * 4.2);
    hg.addColorStop(0, rgba(pal.sunHalo, 0.55)); hg.addColorStop(1, rgba(pal.sunHalo, 0));
    g.fillStyle = hg; g.fillRect(sx - R * 5, sy - R * 5, R * 10, R * 10);
    // concentric deco rings
    g.fillStyle = rgba(pal.sunHalo, 0.35); g.beginPath(); g.arc(sx, sy, R * 1.45, 0, 7); g.fill();
    g.fillStyle = rgba(pal.sunHalo, 0.45); g.beginPath(); g.arc(sx, sy, R * 1.18, 0, 7); g.fill();
    const dg = g.createLinearGradient(0, sy - R, 0, sy + R);
    dg.addColorStop(0, pal.sun); dg.addColorStop(1, mix(pal.sun, pal.sunHalo, 0.5));
    g.fillStyle = dg; g.beginPath(); g.arc(sx, sy, R, 0, 7); g.fill();
  }
  // high streaks (speed lines of the age of the railway)
  for (const st of S.streaks || []) {
    const y = st.y * a.h, x0 = st.x0 * a.w, x1 = st.x1 * a.w, h = st.h * a.w;
    const lg = g.createLinearGradient(x0, 0, x1, 0);
    lg.addColorStop(0, rgba(pal.cloud, 0)); lg.addColorStop(0.3, rgba(pal.cloud, st.a || 0.7)); lg.addColorStop(1, rgba(pal.cloud, 0.05));
    g.fillStyle = lg; g.beginPath(); g.roundRect(x0, y - h / 2, x1 - x0, h, h / 2); g.fill();
  }
  for (const c of S.clouds || []) cumulus(gc, c, env);
}

// crisp stencil cumulus: union of circles on a flat base, shaded by shifted copies
export function cumulus(g, c, env) {
  const { a, pal, mix } = env;
  const R = rng(c.seed || 7);
  const W = c.s * a.w, x0 = c.x * a.w - W / 2, base = c.y * a.h;
  const tower = c.tower || 0;
  const circles = [];
  const n = c.n || 7;
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const dome = Math.sin(Math.PI * u) ** (tower ? 0.6 : 1);
    const r = W * (0.09 + 0.1 * dome + 0.04 * R()) * (c.puff || 1);
    circles.push([x0 + u * W, base - r * 0.55 - dome * W * 0.08, r]);
  }
  // towering heaps stacked above the middle
  for (let k = 1; k <= tower; k++) {
    const m = 3 + (R() * 2) | 0;
    for (let i = 0; i < m; i++) {
      const u = 0.5 + (i - (m - 1) / 2) * (0.16 - k * 0.012) + (R() - 0.5) * 0.05;
      const r = W * (0.13 - k * 0.012 + R() * 0.03);
      circles.push([x0 + u * W, base - W * (0.12 + k * 0.17) - r * 0.2, r]);
    }
  }
  const path = (dx = 0, dy = 0, grow = 0) => {
    g.beginPath();
    for (const [x, y, r] of circles) { g.moveTo(x + dx + r + grow, y + dy); g.arc(x + dx, y + dy, r + grow, 0, Math.PI * 2); }
    g.rect(x0 + dx, base - W * 0.06 + dy, W, W * 0.06);
  };
  const top = Math.min(...circles.map(([, y, r]) => y - r));
  const hgt = base - top, dir = c.dir || 1;
  // soft airbrushed glow behind
  path(0, 0, W * 0.025); g.fillStyle = env.rgba(pal.cloud, 0.22); g.fill('nonzero');
  g.save();
  path(); g.clip('nonzero');
  // deep shade everywhere, then mid tone and light from up-shifted copies of the puffs
  const sh = c.shade || [0.22, 0.5];
  const lg = g.createLinearGradient(0, top, 0, base);
  lg.addColorStop(0, pal.cloudMid); lg.addColorStop(1, pal.cloudShade);
  g.fillStyle = lg; g.fillRect(x0 - W, top - W, 3 * W, 3 * W);
  path(-W * 0.02 * dir, -hgt * sh[0] * 0.55); g.fillStyle = pal.cloudMid; g.fill('nonzero');
  path(-W * 0.035 * dir, -hgt * sh[1] * 0.55);
  const wg = g.createLinearGradient(0, top, 0, base);
  wg.addColorStop(0, pal.cloud); wg.addColorStop(1, mix(pal.cloud, pal.cloudMid, 0.35));
  g.fillStyle = wg; g.fill('nonzero');
  g.restore();
}
