// Village names: DOM labels in a storybook serif, each with a tiny painted
// house, projected onto the valley. Transforms are only written when a label
// actually moves, and labels that would pile up give way to the bigger place.

const FONT = '"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua","URW Palladio L",Georgia,serif';
const SIZE = [0, 11.5, 12.5, 14.5, 17], WEIGHT = [0, 'italic 500', '600', '700', '700'];
const fmt = { format: (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') };

export function createLabels(root, places) {
  const meas = document.createElement('canvas').getContext('2d'), out = [0, 0, 0];
  const items = places.map((p, i) => {
    const el = document.createElement('button');
    el.type = 'button'; el.className = `lb p${p.prio}`; el.dataset.i = i;
    const alt = p.alt != null ? `${fmt.format(p.alt)} m` : `≈ ${fmt.format(Math.round((p.hm * 1000) / 10) * 10)} m`;
    el.setAttribute('aria-label', `${p.name}, ${alt}`);
    el.innerHTML = '<span class="in"><span class="alt"></span><span class="nm"></span><i class="hs"></i></span>';
    el.querySelector('.nm').textContent = p.name; el.querySelector('.alt').textContent = alt;
    root.appendChild(el);
    meas.font = `${WEIGHT[p.prio]} ${SIZE[p.prio]}px ${FONT}`;
    return { p, el, w: meas.measureText(p.name).width + 8, h: SIZE[p.prio] + 3, hs: [0, 10, 13, 15, 17][p.prio], on: false, x: -1e4, y: -1e4, sx: 0, sy: 0 };
  });
  // biggest places first; ties keep a fixed order so nothing flickers
  const order = items.slice().sort((a, b) => b.p.prio - a.p.prio || a.p.name.localeCompare(b.p.name, 'ca'));
  const boxes = new Float32Array(items.length * 4);
  let selected = null;

  function place(it, cam, W, H, state) {
    let ok = cam.project(it.p.x, it.p.y, it.p.z, out) && out[2] < 0.8 && out[0] > -20 && out[0] < W + 20 && out[1] > 34 && out[1] < H + 10;
    if (ok) {
      const x0 = out[0] - it.w / 2, y0 = out[1] - it.h - it.hs - (it === selected ? 20 : 0), x1 = out[0] + it.w / 2, y1 = out[1] + 4;
      for (let k = 0; k < state.n && ok; k++) if (x0 < boxes[k * 4 + 2] && x1 > boxes[k * 4] && y0 < boxes[k * 4 + 3] && y1 > boxes[k * 4 + 1]) ok = false;
      if (ok) { const k = state.n++ * 4; boxes[k] = x0; boxes[k + 1] = y0; boxes[k + 2] = x1; boxes[k + 3] = y1; it.sx = out[0]; it.sy = out[1]; }
    }
    it.next = ok;
  }
  const state = { n: 0 };
  function update(cam) {
    const W = cam.width, H = cam.height, near = cam.s.dist < 60, close = cam.s.dist < 26, limit = W < 600 ? 28 : 64;
    state.n = 0;
    if (selected) place(selected, cam, W, H, state);
    for (const it of order) {
      if (it === selected) continue;
      if (state.n >= limit || !(it.p.prio >= 2 || (near && (close || it.p.kind !== 'neighbourhood')))) { it.next = false; continue; }
      place(it, cam, W, H, state);
    }
    for (const it of items) {
      if (it.next) {
        const x = Math.round(it.sx * 2) / 2, y = Math.round(it.sy * 2) / 2;
        if (x !== it.x || y !== it.y) { it.x = x; it.y = y; it.el.style.transform = `translate3d(${x}px,${y}px,0)`; }
      }
      if (it.next !== it.on) { it.on = it.next; it.el.classList.toggle('on', it.on); }
    }
  }

  function select(el) {
    const it = el ? items[+el.dataset.i] : null;
    if (selected) selected.el.classList.remove('sel');
    selected = it && it !== selected ? it : null;
    if (selected) selected.el.classList.add('sel');
    return selected;
  }
  return { update, select };
}
