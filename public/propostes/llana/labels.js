// Llana — village names: little embroidered fabric tags, projected from the set and kept from piling up.
const fmt = new Intl.NumberFormat('ca-ES');

export function createLabels(root, T, cam) {
  const items = T.set.places.map((p, i) => {
    const [x, z] = T.px(p.x, p.y), el = document.createElement('button');
    el.type = 'button'; el.className = `tag p${p.p}`; el.style.setProperty('--tilt', `${(((i * 37) % 7) - 3) * 0.6}deg`);
    el.innerHTML = `<b></b><i></i>`; el.firstChild.textContent = p.n; el.lastChild.textContent = `${fmt.format(p.a)} m`;
    el.setAttribute('aria-label', `${p.n}, ${fmt.format(p.a)} metres`);
    root.appendChild(el);
    return { p, el, x, y: T.height(x, z) + (p.p >= 3 ? 1.75 : 1.0), z, w: 0, h: 0, on: false, sx: 0, sy: 0, order: -p.p * 1000 + i };
  }).filter((it) => T.sdf(it.x, it.z) > 0 || (it.el.remove(), false));
  let open = null;
  const close = () => { if (open) { open.el.classList.remove('open'); open = null; } };
  for (const it of items) it.el.addEventListener('click', (e) => {
    e.stopPropagation(); if (!cam.wasTap()) return;
    const was = open === it; close(); if (!was) { open = it; it.el.classList.add('open'); it.w = 0; }
    api.dirty = true;
  });
  root.parentElement.addEventListener('click', () => { if (open && cam.wasTap()) { close(); api.dirty = true; } });
  items.sort((a, b) => a.order - b.order);

  const s = [0, 0, 0], placed = [];
  const hidden = (it) => {                       // is a hill between the lens and the village?
    const e = cam.eye;
    for (let k = 1; k <= 14; k++) { const t = 1 - Math.pow(k / 14, 1.5) * 0.75, x = e[0] + (it.x - e[0]) * t, z = e[2] + (it.z - e[2]) * t, y = e[1] + (it.y - e[1]) * t; if (T.ground(x, z) > y + 0.3) return true; }   // denser near the village
    return false;
  };
  const api = {
    dirty: true, top: 54,
    update() {
      const zoom = cam.dist / cam.fit, minP = zoom > 0.17 ? 2 : 1, topSafe = api.top;
      placed.length = 0;
      const pass = (it) => {
        let show = (it.p.p >= minP || it === open) && cam.project(it.x, it.y, it.z, s) && s[0] > -40 && s[0] < cam.w + 40 && s[1] > topSafe && s[1] < cam.h + 20 && !hidden(it);
        if (show) {
          if (!it.w) { it.w = it.el.offsetWidth; it.h = it.el.offsetHeight; }
          const x0 = s[0] - it.w / 2 - 3, x1 = s[0] + it.w / 2 + 3, y0 = s[1] - it.h - 9, y1 = s[1] + 2;
          if (it !== open) for (const r of placed) if (x0 < r[2] && x1 > r[0] && y0 < r[3] && y1 > r[1]) { show = false; break; }
          if (show) { placed.push([x0, y0, x1, y1]); it.el.style.transform = `translate3d(${(s[0] - it.w / 2).toFixed(1)}px,${(s[1] - it.h - 7).toFixed(1)}px,0) rotate(var(--tilt))`; }
        }
        if (show !== it.on) { it.on = show; it.el.classList.toggle('on', show); }
      };
      if (open) pass(open);
      for (const it of items) if (it !== open) pass(it);
      api.dirty = false;
    },
  };
  return api;
}
