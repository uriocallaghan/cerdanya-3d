// Village names: DOM labels pinned to their real positions, thinned so they never pile up.
const nf = new Intl.NumberFormat('ca-ES');

export class Labels {
  /** places: [{name, x, y, z, priority, kind, altitude}] in world km. */
  constructor(root, places, heightAt) {
    this.root = root; this.heightAt = heightAt; this.active = null;
    const rank = { town: 0, village: 1, hamlet: 2, neighbourhood: 3, isolated_dwelling: 4 };
    this.items = places
      .sort((a, b) => b.priority - a.priority || (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9) || a.name.localeCompare(b.name, 'ca'))
      .map((p) => {
        const el = document.createElement('div');
        el.className = `nom p${p.priority}`;
        const b = document.createElement('b'); b.textContent = p.name;
        const s = document.createElement('small'); s.textContent = `${p.exact ? '' : '≈ '}${nf.format(p.altitude)} m`;
        el.append(b, s, document.createElement('i'));
        root.append(el);
        return { ...p, el, w: 0, h: 0, shown: false, sx: 0, sy: 0, box: [0, 0, 0, 0] };
      });
    this.measure();
    this.out = [0, 0, 0]; this.kept = [];
  }
  measure() { for (const it of this.items) { it.w = it.el.offsetWidth; it.h = it.el.offsetHeight; } }

  /** Place the labels for the current camera. */
  update(cam) {
    const out = this.out, kept = this.kept, e = cam.eye;
    kept.length = 0;
    const minP = cam.dist > 26 ? 2 : 1;
    const pad = 3;
    for (const it of this.items) {
      let show = it.priority >= minP || it === this.active;
      if (show) show = cam.project(it.x, it.y + 0.12, it.z, out);
      let x = 0, y = 0;
      if (show) {
        x = out[0]; y = out[1];
        show = x > -20 && x < cam.w + 20 && y > 30 && y < cam.h + 10;
      }
      if (show && it.priority < 2 && out[2] > 15) show = false;       // hamlets only where the eye is close
      if (show) {
        // hidden behind a mountain? walk the sight line
        const dx = it.x - e[0], dy = it.y + 0.12 - e[1], dz = it.z - e[2];
        for (let k = 1; k < 14; k++) {
          const t = 0.3 + (0.68 * k) / 14;
          if (this.heightAt(e[0] + dx * t, e[2] + dz * t) > e[1] + dy * t + 0.12) { show = false; break; }
        }
      }
      const box = it.box;
      if (show) {
        box[0] = x - it.w / 2 - pad; box[1] = y - it.h - pad; box[2] = x + it.w / 2 + pad; box[3] = y + pad;
        if (it !== this.active) for (const k of kept) if (box[0] < k[2] && box[2] > k[0] && box[1] < k[3] && box[3] > k[1]) { show = false; break; }
      }
      if (show) {
        kept.push(box);
        const rx = Math.round(x * 2) / 2, ry = Math.round(y * 2) / 2;
        if (rx !== it.sx || ry !== it.sy) { it.sx = rx; it.sy = ry; it.el.style.transform = `translate(${rx}px,${ry}px) translate(-50%,-100%)`; }
      }
      if (show !== it.shown) { it.shown = show; it.el.classList.toggle('es-veu', show); }
    }
  }
  /** A tap at CSS px (x, y): toggles the altitude of the name under it. Returns true if something changed. */
  tap(x, y) {
    let hit = null;
    for (const it of this.items) if (it.shown && x > it.box[0] - 8 && x < it.box[2] + 8 && y > it.box[1] - 8 && y < it.box[3] + 10) { hit = it; break; }
    const prev = this.active;
    this.active = hit && hit !== prev ? hit : null;
    if (prev) { prev.el.classList.remove('tocat'); prev.w = prev.el.offsetWidth; prev.h = prev.el.offsetHeight; prev.sx = NaN; }
    if (this.active) { const a = this.active; a.el.classList.add('tocat'); a.w = a.el.offsetWidth; a.h = a.el.offsetHeight; a.sx = NaN; }
    return prev !== this.active;
  }
}
