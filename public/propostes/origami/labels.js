// Village names: DOM text projected from the model, thinned so names never pile up. A tap shows the altitude.

export class Labels {
  /**
   * @param {HTMLElement} root
   * @param {{name:string, x:number, y:number, z:number, priority:number, altitude:number, measured:boolean}[]} places
   */
  constructor(root, places) {
    this.root = root; this.open = null; this.rects = [];
    this.items = places.map((p, i) => {
      const el = document.createElement('div');
      el.className = `name p${p.priority}`;
      const b = document.createElement('span'); b.textContent = p.name;
      const alt = document.createElement('i'); alt.textContent = `${p.measured ? '' : '≈ '}${Math.round(p.altitude).toLocaleString('ca-ES')} m`;
      el.append(b, alt); root.append(el);
      return { ...p, el, i, w: 0, h: 0, on: false, sx: 0, sy: 0, shown: false };
    });
    this.measure();
    this.order = [...this.items].sort((a, b) => b.priority - a.priority || a.i - b.i);
  }

  measure() { for (const it of this.items) { it.w = it.el.offsetWidth; it.h = it.el.offsetHeight; } }

  /** Place the names for the current camera. `zoom` is 1 at the opening view; `lift(x, y)` is how far that spot has folded. */
  layout(camera, zoom, lift) {
    const out = this._p ?? (this._p = [0, 0, 0]), W = camera.width, H = camera.height, taken = this.rects; taken.length = 0;
    const floor = zoom > 2.4 ? 1 : 2;
    // names that were visible keep their place before newcomers of the same rank
    const order = this.order.sort((a, b) => (b === this.open) - (a === this.open) || b.priority - a.priority || b.on - a.on || a.i - b.i);
    for (const it of order) {
      let show = it.priority >= floor || it === this.open;
      if (show) {
        const f = lift(it.x, it.y), pop = Math.min(1, Math.max(0, (f - 0.5) / 0.5));
        show = camera.project(it.x, it.y, it.z * f + 0.07 + (0.34 + 0.12 * it.priority) * pop, out) && out[0] > -40 && out[0] < W + 40 && out[1] > 40 && out[1] < H + 10;
      }
      if (show) {
        const x0 = out[0] - it.w / 2 - 3, y0 = out[1] - it.h - 3, x1 = out[0] + it.w / 2 + 3, y1 = out[1] + 1;
        if (it !== this.open) for (let k = 0; k < taken.length; k += 4) if (x0 < taken[k + 2] && x1 > taken[k] && y0 < taken[k + 3] && y1 > taken[k + 1]) { show = false; break; }
        if (show) { taken.push(x0, y0, x1, y1); it.sx = out[0]; it.sy = out[1]; }
      }
      if (show) it.el.style.transform = `translate3d(${Math.round(it.sx - it.w / 2)}px, ${Math.round(it.sy - it.h - 2)}px, 0)`;
      if (show !== it.on) { it.on = show; it.el.classList.toggle('on', show); }
    }
  }

  /** A tap at CSS pixel (x, y): open the name under it (or close the open one). Returns true when something changed. */
  tap(x, y) {
    let hit = null;
    for (const it of this.items) if (it.on && Math.abs(x - it.sx) < it.w / 2 + 8 && y > it.sy - it.h - 10 && y < it.sy + 10 && (!hit || it.priority > hit.priority)) hit = it;
    if (this.open) { this.open.el.classList.remove('open'); }
    const was = this.open; this.open = hit && hit !== was ? hit : null;
    if (this.open) this.open.el.classList.add('open');
    for (const it of [was, this.open]) if (it) { it.w = it.el.offsetWidth; it.h = it.el.offsetHeight; }
    return was !== this.open;
  }
}
