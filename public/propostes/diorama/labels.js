// Village names: little paper tags pinned to the land. They are plain DOM,
// re-placed only when the camera moves, and never allowed to pile up.
import * as THREE from './vendor/three.module.min.js';

const fmt = (m) => String(Math.round(m)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + ' m';

export function makeLabels(host, places, camera) {
  const v = new THREE.Vector3(), tags = [];
  let open = null;
  for (const p of places) {
    const el = document.createElement('div');
    el.className = `tag p${p.priority}`;
    const where = p.municipality && p.municipality !== p.name ? ` · ${p.municipality}` : '';
    el.innerHTML = `<b></b><i></i>`;
    el.firstChild.textContent = p.name; el.lastChild.textContent = (p.exact ? '' : '≈ ') + fmt(p.metres) + where;
    host.appendChild(el);
    tags.push({ p, el, w: 0, h: 0, x: 0, y: 0, on: false, shown: false, order: p.priority * 1000 + (p.kind === 'village' || p.kind === 'town' ? 500 : 0) + (p.name.length % 7) });
  }
  const measure = (t) => { t.w = t.el.offsetWidth; t.h = t.el.offsetHeight; };
  tags.forEach(measure);

  function update(pxPerKm) {
    const W = host.clientWidth, H = host.clientHeight, kept = [];
    const minP = pxPerKm > 58 ? 1 : 2;
    for (const t of tags) {
      v.set(t.p.x, t.p.y + 0.34, t.p.z).project(camera);
      t.on = v.z < 1 && Math.abs(v.x) < 1.05 && Math.abs(v.y) < 1.05 && (t.p.priority >= minP || t === open);
      t.x = (v.x * 0.5 + 0.5) * W; t.y = (-v.y * 0.5 + 0.5) * H;
    }
    // the open tag first, then by importance; a tag already on screen keeps its place before a newcomer
    const list = tags.filter((t) => t.on).sort((a, b) => (b === open) - (a === open) || (b.order + (b.shown ? 400 : 0)) - (a.order + (a.shown ? 400 : 0)));
    for (const t of tags) t.keep = false;
    for (const t of list) {
      const x0 = t.x - t.w / 2 - 3, x1 = t.x + t.w / 2 + 3, y0 = t.y - t.h - 9, y1 = t.y + 2;
      let free = true;
      for (const k of kept) if (x0 < k[1] && x1 > k[0] && y0 < k[3] && y1 > k[2]) { free = false; break; }
      if (!free && t !== open) continue;
      kept.push([x0, x1, y0, y1]); t.keep = true;
    }
    for (const t of tags) {
      if (t.keep) t.el.style.transform = `translate3d(${t.x.toFixed(1)}px,${t.y.toFixed(1)}px,0) translate(-50%,-100%) translateY(-7px)`;
      if (t.keep !== t.shown) { t.shown = t.keep; t.el.classList.toggle('on', t.keep); }
    }
  }
  const at = (x, y) => tags.find((t) => t.shown && Math.abs(x - t.x) < t.w / 2 + 6 && y > t.y - t.h - 14 && y < t.y + 6) || null;
  return {
    update, at,
    /** tap at a screen point: opens the tag under it (or closes the open one). Returns true if something changed. */
    tap(x, y) {
      const t = at(x, y);
      if (!t && !open) return false;
      if (open) { open.el.classList.remove('open'); measure(open); }
      open = t && t !== open ? t : null;
      if (open) { open.el.classList.add('open'); measure(open); }
      return true;
    },
  };
}
