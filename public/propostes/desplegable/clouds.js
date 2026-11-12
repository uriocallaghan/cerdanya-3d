// Cumulus, the way a background painter cuts them: heaped round puffs, brilliant tops,
// a lilac-blue crescent under each one, and a flat base.
import { rng } from './util.js';

// puffs in local coordinates: origin at the middle of the flat base, y negative upwards, inside w × h
export function cumulusPuffs(w, h, seed, levels = 4) {
  const R = rng(seed), puffs = []; let cx = 0;
  const span0 = Math.max(0.05 * w, 0.5 * w - 0.36 * h);
  for (let l = 0; l < levels; l++) {
    const t = levels > 1 ? l / (levels - 1) : 0, span = span0 * (1 - 0.66 * t), n = Math.max(1, Math.round(1 + (span * 2) / (h * 0.3)));
    cx += (R() - 0.5) * w * 0.1;
    for (let k = 0; k < n; k++) {
      const u = n > 1 ? k / (n - 1) - 0.5 : 0, r = h * (0.27 - 0.09 * t) * (0.82 + R() * 0.36);
      puffs.push({ x: cx * t + u * 2 * span + (R() - 0.5) * h * 0.08, y: -h * (0.14 + 0.6 * t) + Math.abs(u) * h * 0.16 * t + (R() - 0.5) * h * 0.05, r, l });
    }
  }
  for (const p of puffs) p.y = Math.max(p.y, -h + p.r + 1);
  // back to front: highest first
  return puffs.sort((a, b) => b.l - a.l || Math.abs(b.x) - Math.abs(a.x));
}

export function drawCumulus(q, puffs, h, o = {}) {
  const shade = o.shade ?? 'rgb(170,184,236)', deep = o.deep ?? 'rgba(132,150,222,0.9)', light = o.light ?? '#ffffff';
  const union = new Path2D(); for (const p of puffs) { union.moveTo(p.x + p.r, p.y); union.arc(p.x, p.y, p.r, 0, 7); }
  q.save(); q.beginPath(); q.rect(-1e4, -1e4, 2e4, 1e4); q.clip(); // flat base at y = 0
  for (const p of puffs) {
    q.save(); q.beginPath(); q.arc(p.x, p.y, p.r, 0, 7); q.clip();
    q.fillStyle = shade; q.fillRect(p.x - p.r, p.y - p.r, 2 * p.r, 2 * p.r);
    q.fillStyle = light; q.beginPath(); q.arc(p.x - p.r * 0.2, p.y - p.r * 0.26, p.r * 0.9, 0, 7); q.fill();
    q.restore();
  }
  q.clip(union);
  const g = q.createLinearGradient(0, -h * 0.3, 0, 0); g.addColorStop(0, 'rgba(150,166,228,0)'); g.addColorStop(0.55, 'rgba(150,166,228,0.5)'); g.addColorStop(1, deep);
  q.fillStyle = g; q.fillRect(-1e4, -h * 0.3, 2e4, h * 0.3);
  q.restore();
}
