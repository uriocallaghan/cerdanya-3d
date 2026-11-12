// Esbós — village names, written in pencil next to a tiny house mark. DOM labels projected from the terrain,
// thinned so they never pile up; a tap pencils in the altitude.

const HOUSE = {
  // small pencil marks, drawn a little crooked on purpose
  1: '<svg viewBox="0 0 12 11" width="10" height="9"><path class="w" d="M2 10V5.6L6 2l4.1 3.5V10z"/><path d="M1.9 10.2V5.5M1 6.3 6 1.8l5.2 4.4M10.1 5.4v4.9M1.6 10.1l8.9-.2"/></svg>',
  2: '<svg viewBox="0 0 12 11" width="12" height="11"><path class="w" d="M2 10V5.6L6 2l4.1 3.5V10z"/><path d="M1.9 10.2V5.5M1 6.3 6 1.8l5.2 4.4M10.1 5.4v4.9M1.6 10.1l8.9-.2M5.2 10V7.6h1.7V10"/></svg>',
  3: '<svg viewBox="0 0 22 13" width="20" height="12"><path class="w" d="M2 12V7.6L5.8 4.2 9.6 7.5V12zM11 12V6.3l4-3.6 4.2 3.6V12z"/><path d="M1.9 12.2V7.5M1 8.3l4.8-4.3 4.7 4M9.7 7.6v4.6M11 12.2V6.2M10.2 6.9 15 2.5l5 4.3M19.1 6.2v6M1.5 12.1l18.4-.2"/></svg>',
  4: '<svg viewBox="0 0 26 18" width="26" height="18"><path class="w" d="M2 17v-4.4l3.8-3.4 3.8 3.3V17zM11.2 17V5.2L13.5 1l2.4 4.2V17zM17.5 17v-5l3.4-3 3.5 3v5z"/><path d="M1.9 17.2v-4.7M1 13.3 5.8 9l4.5 3.9M9.7 12.6V17M11.2 17.2V5.1L13.5.9l2.5 4.3v12M12.6 8.1h1.9M16.9 12.6 20.9 9l4.2 3.6M17.6 12v5.1M24.3 12v5.1M1.4 17.1l23.6-.2"/></svg>',
};

const fmt = (m) => `${Math.round(m).toLocaleString('ca-ES')} m`.replace(/^(\d)(\d{3}) m$/, '$1.$2 m');

export class Labels {
  constructor(root, places, terrain, world) {
    this.root = root;
    this.items = [];
    this.selected = null;
    const rnd = (i) => { const x = Math.sin(i * 91.7 + 3.1) * 43758.5453; return x - Math.floor(x); };
    places.forEach((f, i) => {
      const p = f.properties, [lng, lat] = f.geometry.coordinates;
      const [x, z] = world(lng, lat);
      if (!terrain.insideAt(x, z)) return;
      const metres = p.altitude ?? terrain.metresAt(x, z);
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `lloc p${p.priority}`;
      el.style.setProperty('--tilt', `${(rnd(i) - 0.5) * 5}deg`);
      el.innerHTML = `<i class="casa">${HOUSE[p.priority] ?? HOUSE[1]}</i><span class="nom">${p.name}</span><span class="alt">${p.altitude == null ? '≈ ' : ''}${fmt(metres)}</span>`;
      el.setAttribute('aria-label', `${p.name}, ${fmt(metres)}`);
      root.appendChild(el);
      this.items.push({ el, x, z, y: terrain.heightAt(x, z), priority: p.priority, name: p.name, w: 0, h: 0, shown: false, left: false });
    });
    // most important first; ties broken by name so the choice is stable
    this.items.sort((a, b) => b.priority - a.priority || a.name.localeCompare(b.name, 'ca'));
    this.measure();
    this._p = [0, 0, 0];
  }

  measure() {
    for (const it of this.items) { it.w = it.el.offsetWidth; it.h = it.el.offsetHeight; }
  }

  select(el) {
    const it = this.items.find((i) => i.el === el || i.el.contains(el)) ?? null;
    if (this.selected) this.selected.el.classList.remove('triat');
    this.selected = it && it !== this.selected ? it : null;
    if (this.selected) this.selected.el.classList.add('triat');
    return this.selected;
  }

  /** Re-project and thin out. `frame` = [left, top, right, bottom] css px of the drawing area. */
  update(cam, terrain, frame) {
    const kmpx = cam.kmPerPx;
    const minPriority = kmpx < 0.03 ? 1 : 2;
    const taken = [];
    const p = this._p;
    for (const it of this.items) {
      let show = it.priority >= minPriority || it === this.selected;
      if (show) show = cam.project(it.x, it.y + 0.03, it.z, p);
      if (show) {
        const sx = p[0], sy = p[1];
        // the mark sits on the place, the name to its right — or to its left when the page ends there
        let x0 = sx - 8, x1 = sx + it.w - 6;
        const y0 = sy - it.h * 0.62, y1 = sy + it.h * 0.38;
        const left = x1 > frame[2] - 2;
        if (left) { x0 = sx - it.w + 6; x1 = sx + 8; }
        if (x0 < frame[0] + 2 || x1 > frame[2] - 2 || y0 < frame[1] + 2 || y1 > frame[3] - 2) show = false;
        // hidden behind a mountain?
        if (show && this._hidden(cam, terrain, it)) show = false;
        if (show && it !== this.selected) {
          const pad = it.priority >= 3 ? 3 : 2;
          for (const t of taken) if (x0 < t[2] + pad && x1 > t[0] - pad && y0 < t[3] + pad && y1 > t[1] - pad) { show = false; break; }
        }
        if (show) {
          taken.push([x0, y0, x1, y1]);
          if (left !== it.left) { it.left = left; it.el.classList.toggle('esq', left); }
          it.el.style.transform = `translate3d(${(left ? sx - it.w + 7 : sx - 7).toFixed(1)}px,${y0.toFixed(1)}px,0) rotate(var(--tilt))`;
        }
      }
      if (show !== it.shown) { it.shown = show; it.el.classList.toggle('vist', show); }
    }
  }

  _hidden(cam, terrain, it) {
    const e = cam.eye, tx = it.x, ty = it.y + 0.12, tz = it.z;
    for (let k = 1; k <= 14; k++) {
      const t = 1 - (k / 15) * 0.5; // only the half of the ray nearest the place can be in the way
      const x = e[0] + (tx - e[0]) * t, y = e[1] + (ty - e[1]) * t, z = e[2] + (tz - e[2]) * t;
      if (terrain.heightAt(x, z) > y + 0.02 && terrain.insideAt(x, z)) return true;
    }
    return false;
  }
}
