// «Paper retallat» — the cut-outs. Everything here is original and drawn as a handful of flat paper shapes:
// fir rows, little red-roofed villages, cows and sheep, layered cumulus, a sun and far blue ranges.
// Each builder returns { w, h, svg } in map units (1 unit ≈ 56 m on the ground; the toys are, of course, far bigger).

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const n = (v) => +v.toFixed(2);
const pts = (a) => a.map((v) => n(v)).join(' ');
const wrap = (w, h, body) => ({ w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(w)} ${n(h)}" preserveAspectRatio="none">${body}</svg>` });

const FIR_DARK = '#1e5647', FIR_MID = '#2c6f52', FIR_LIGHT = '#4c9a62', TRUNK = '#7a5236';

function fir(cx, base, hgt, hw, tone) {
  const t1 = base - hgt * 0.62, t2 = base - hgt * 0.31, top = base - hgt;
  const right = [cx, top, cx + hw * 0.46, t1, cx + hw * 0.2, t1, cx + hw * 0.76, t2, cx + hw * 0.4, t2, cx + hw, base];
  const left = [cx - hw, base, cx - hw * 0.4, t2, cx - hw * 0.76, t2, cx - hw * 0.2, t1, cx - hw * 0.46, t1];
  return `<rect x="${n(cx - 0.45)}" y="${n(base - 0.2)}" width=".9" height="1.5" fill="${TRUNK}"/>` +
    `<polygon points="${pts([...right, ...left])}" fill="${tone ? FIR_MID : FIR_DARK}"/>` +
    `<polygon points="${pts([cx, top, cx, base, ...left])}" fill="${FIR_LIGHT}"/>`;
}

/** A strip of two to four firs, cut from one piece. */
export function firRow(seed) {
  const r = rng(seed * 7919 + 13), count = 2 + Math.floor(r() * 3), h = 14.5, base = h - 1.3;
  let x = 0.4, body = '';
  const trees = [];
  for (let i = 0; i < count; i++) {
    const hgt = 7.5 + r() * 5.5, hw = hgt * (0.3 + r() * 0.06);
    trees.push({ cx: x + hw, hgt, hw, tone: r() < 0.4 });
    x += hw * (1.25 + r() * 0.5);
  }
  const w = trees.at(-1).cx + trees.at(-1).hw + 0.4;
  for (const t of [...trees].sort((a, b) => a.hgt - b.hgt)) body += fir(t.cx, base, t.hgt, t.hw, t.tone);
  return wrap(w, h, body);
}

/** One to three round broad-leaved trees, for the plain. */
export function grove(seed) {
  const r = rng(seed * 4099 + 17), count = 1 + Math.floor(r() * 3), h = 9.5;
  let x = 0.3, body = '';
  for (let i = 0; i < count; i++) {
    const rad = 2 + r() * 1.3, cx = x + rad, cy = h - 2.2 - rad - r() * 1.2;
    body += `<rect x="${n(cx - 0.4)}" y="${n(cy)}" width=".8" height="${n(h - cy)}" fill="${TRUNK}"/>` +
      `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(rad)}" fill="#4fa548"/><circle cx="${n(cx - rad * 0.22)}" cy="${n(cy - rad * 0.2)}" r="${n(rad * 0.72)}" fill="#7cc653"/>`;
    x += rad * (1.5 + r() * 0.5);
  }
  return wrap(x + 0.6, h, body);
}

const WALL = '#fff3d6', WALL_SHADE = '#eedcb6', ROOFS = ['#cf5a41', '#c24e38', '#d96a4a', '#b9472f'], ROOF_DARK = '#9c3b2a', SLATE = '#6f6a94', WINDOW = '#7b5a68';

function house(x, base, w, wallH, roofH, r) {
  const col = ROOFS[Math.floor(r() * ROOFS.length)], gable = r() < 0.45, y = base - wallH;
  let s = `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(wallH)}" fill="${WALL}"/>` +
    `<rect x="${n(x + w * 0.68)}" y="${n(y)}" width="${n(w * 0.32)}" height="${n(wallH)}" fill="${WALL_SHADE}"/>`;
  s += gable
    ? `<polygon points="${pts([x - 0.5, y + 0.1, x + w / 2, y - roofH, x + w + 0.5, y + 0.1])}" fill="${col}"/><polygon points="${pts([x + w / 2, y - roofH, x + w + 0.5, y + 0.1, x + w * 0.62, y + 0.1])}" fill="${ROOF_DARK}"/>`
    : `<polygon points="${pts([x - 0.55, y + 0.1, x + 0.5, y - roofH * 0.8, x + w - 0.5, y - roofH * 0.8, x + w + 0.55, y + 0.1])}" fill="${col}"/><rect x="${n(x + w * 0.7)}" y="${n(y - roofH * 0.8 - 0.9)}" width=".7" height="1.1" fill="${WALL_SHADE}"/>`;
  const wy = y + wallH * 0.28;
  s += `<rect x="${n(x + w * 0.2)}" y="${n(wy)}" width=".7" height=".85" fill="${WINDOW}"/>`;
  if (w > 3.6) s += `<rect x="${n(x + w * 0.52)}" y="${n(wy)}" width=".7" height=".85" fill="${WINDOW}"/>`;
  return s;
}
function tower(x, base, w, hgt) {
  const y = base - hgt;
  return `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(hgt)}" fill="${WALL}"/>` +
    `<rect x="${n(x + w * 0.66)}" y="${n(y)}" width="${n(w * 0.34)}" height="${n(hgt)}" fill="${WALL_SHADE}"/>` +
    `<polygon points="${pts([x - 0.4, y + 0.1, x + w / 2, y - w * 1.15, x + w + 0.4, y + 0.1])}" fill="${SLATE}"/>` +
    `<rect x="${n(x + w / 2 - 0.4)}" y="${n(y + 0.8)}" width=".8" height="1.3" rx=".4" fill="${WINDOW}"/>` +
    `<rect x="${n(x + w / 2 - 0.3)}" y="${n(y + hgt * 0.5)}" width=".6" height=".8" fill="${WINDOW}"/>`;
}

/** A little cluster of houses; bigger and with a bell tower as the place's priority grows. */
export function village(priority, seed) {
  const r = rng(seed * 104729 + 7), count = priority >= 4 ? 6 : priority === 3 ? 4 : priority === 2 ? 2 + (r() < 0.4 ? 1 : 0) : 1;
  const h = priority >= 4 ? 15 : priority === 3 ? 12 : priority === 2 ? 9.5 : 6.2, base = h;
  let x = 0.7, back = '', front = '';
  const towerAt = priority >= 3 ? Math.floor(count / 2) : priority === 2 && r() < 0.55 ? 1 : -1;
  for (let i = 0; i < count; i++) {
    const k = priority === 1 ? 0.82 : 1, w = (3.3 + r() * 1.6) * k, wallH = (2.6 + r() * 1.5) * k, roofH = (1.7 + r() * 0.9) * k;
    if (i === towerAt) { const tw = priority >= 4 ? 3 : 2.4, th = priority >= 4 ? 10.5 : priority === 3 ? 8.2 : 6; back += tower(x - 0.6, base, tw, th); x += tw * 0.55; }
    front += house(x, base, w, wallH, roofH, r);
    x += w * (0.78 + r() * 0.2);
  }
  return wrap(x + 1.2, h, back + front);
}

/** Two or three cows (kind 0) or sheep (kind 1) grazing. */
export function herd(kind, seed) {
  const r = rng(seed * 31337 + 3), count = 2 + Math.floor(r() * 2), h = kind ? 3.6 : 4.6;
  let x = 0.3, body = '';
  for (let i = 0; i < count; i++) {
    const flip = r() < 0.5, s = 0.85 + r() * 0.3, w = (kind ? 4.4 : 6) * s, by = h;
    let a = '';
    if (kind) { // sheep: a woolly cloud on four sticks
      a += `<rect x="1.1" y="2.3" width=".45" height="1.3" fill="#54434f"/><rect x="2.9" y="2.3" width=".45" height="1.3" fill="#54434f"/>`;
      a += `<circle cx="1.5" cy="1.7" r="1.05" fill="#fffbf0"/><circle cx="2.5" cy="1.35" r="1.15" fill="#fffbf0"/><circle cx="3.3" cy="1.8" r=".95" fill="#fffbf0"/><circle cx="2.3" cy="2.1" r="1" fill="#f3ecdf"/>`;
      a += `<ellipse cx=".75" cy="1.75" rx=".62" ry=".5" fill="#54434f"/>`;
    } else { // cow: cream body, chestnut patches
      a += `<rect x="1.3" y="2.5" width=".5" height="2.1" fill="#8a5a3c"/><rect x="2.1" y="2.5" width=".5" height="2.1" fill="#6f4630"/><rect x="4.2" y="2.5" width=".5" height="2.1" fill="#8a5a3c"/><rect x="4.9" y="2.5" width=".5" height="2.1" fill="#6f4630"/>`;
      a += `<rect x="1" y=".9" width="4.7" height="2.3" rx="1" fill="#fff6e2"/><path d="M2.4.9h1.9c.2.9-.4 1.6-1 1.5-.7 0-1.1-.7-.9-1.5zM4.9 3.2c0-.8.5-1.2.8-1.1v.3c0 .5-.3.8-.8.8z" fill="#9a6a48"/>`;
      a += `<path d="M1.5 1.2c-.2.6-.6 1.3-1.3 1.2C-.1 2.3 0 1.4.5.9c.3-.3.8-.2 1 .3z" fill="#9a6a48"/><rect x="5.6" y="1.2" width=".3" height="1.6" fill="#8a5a3c"/>`;
    }
    body += `<g transform="translate(${n(flip ? x + w : x)} ${n(by - h * s)}) scale(${n(flip ? -s : s)} ${n(s)})">${a}</g>`;
    x += w + 0.6 + r() * 1.6;
  }
  return wrap(x, h, body);
}

/** One sheet of a cumulus: heaped round tops over a flat base. `tuck` pulls the sheet in a little (the white one in front). */
function cumulus(r, w, h, tuck, fill) {
  const base = h * 0.88, k = tuck ? 0.9 : 1, dx = tuck ? -w * 0.012 : 0, dy = tuck ? -h * 0.03 : 0;
  const circle = (cx, cy, rad) => `<circle cx="${n(cx + dx)}" cy="${n(Math.max(rad * k + 0.4, cy + dy))}" r="${n(rad * k)}" fill="${fill}"/>`;
  let s = `<rect x="${n(w * 0.06)}" y="${n(base - h * 0.26)}" width="${n(w * 0.88)}" height="${n(h * (tuck ? 0.17 : 0.3))}" rx="${n(h * 0.13)}" fill="${fill}"/>`;
  const n1 = 5 + Math.floor(r() * 2);
  for (let i = 0; i < n1; i++) { const t = i / (n1 - 1), rad = w * (0.095 + r() * 0.03); s += circle(w * (0.13 + 0.74 * t), base - h * 0.2 - rad * 0.3, rad); }
  const n2 = 3 + Math.floor(r() * 2), lean = (r() - 0.5) * 0.16;
  for (let i = 0; i < n2; i++) { const t = i / (n2 - 1), rad = w * (0.12 + r() * 0.045); s += circle(w * (0.3 + lean * 0.5 + 0.4 * t), base - h * (0.44 + r() * 0.1), rad); }
  const rt = w * (0.125 + r() * 0.03);
  s += circle(w * (0.44 + lean + r() * 0.12), base - h * 0.66, rt);
  s += circle(w * (0.36 + lean + r() * 0.3), base - h * 0.56, rt * 0.9);
  return s;
}
/** A cumulus as two sheets of paper: a blue-lilac one behind (the underside) and a brilliant white one in front. */
export function cloud(seed, w, h) {
  const back = cumulus(rng(seed * 911 + 5), w, h, false, '#b4c3ee') + cumulus(rng(seed * 911 + 5), w, h, true, '#e1e9fb');
  const front = cumulus(rng(seed * 911 + 5), w, h, true, '#fffdf7');
  return { back: wrap(w, h, back), front: wrap(w, h, `<g transform="translate(${n(-w * 0.012)} ${n(-h * 0.035)})">${front}</g>`) };
}

/** The paper sun: a scalloped ray sheet and a warm disc. */
export function sun(size) {
  const c = size / 2, rays = [];
  for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2, rad = i % 2 ? c * 0.72 : c * 0.98; rays.push(c + Math.cos(a) * rad, c + Math.sin(a) * rad); }
  return wrap(size, size, `<polygon points="${pts(rays)}" fill="#ffe89a"/><circle cx="${c}" cy="${c}" r="${n(c * 0.6)}" fill="#fff1b8"/><circle cx="${c}" cy="${c}" r="${n(c * 0.5)}" fill="#ffd257"/>`);
}

/** A far mountain range, cut with a few decisive snips. `snow` adds white caps on the tallest summits. */
export function range(seed, w, h, fill, snow) {
  const r = rng(seed * 2671 + 11), p = [0, h];
  const peaks = [];
  let x = -w * 0.02;
  while (x < w * 1.02) {
    const ph = h * (0.55 + r() * 0.42) * (0.8 + 0.2 * Math.sin((x / w) * Math.PI)), half = w * (0.018 + r() * 0.024);
    p.push(x - half * 0.15, h - ph * (0.56 + r() * 0.16));
    p.push(x + half * 0.55, h - ph * (0.72 + r() * 0.1), x + half, h - ph);
    peaks.push([x + half, h - ph, half]);
    p.push(x + half * 1.5, h - ph * (0.7 + r() * 0.12));
    x += half * (2 + r() * 0.9);
  }
  p.push(w, h);
  let s = `<polygon points="${pts(p)}" fill="${fill}"/>`;
  for (const [px, py, half] of peaks) s += `<polygon points="${pts([px, py, px + half * 1.5, h, px + half * 0.2, h])}" fill="rgba(52,84,170,.1)"/>`; // the shaded face of each summit
  if (snow) for (const [px, py, half] of peaks) if (h - py > h * 0.62) {
    const d = (h - py) * 0.2;
    s += `<polygon points="${pts([px, py, px + half * 0.42, py + d * 0.9, px + half * 0.16, py + d * 0.75, px - half * 0.05, py + d * 1.15, px - half * 0.2, py + d * 0.7, px - half * 0.4, py + d])}" fill="${snow}"/>`;
  }
  return wrap(w, h, s);
}

/** Soft rounded hills, for the middle distance. */
export function hills(seed, w, h, fill) {
  const r = rng(seed * 577 + 1), a = r() * 6, b = r() * 6, step = w / 90;
  let d = `M0 ${n(h)}`;
  for (let i = 0; i <= 90; i++) { const x = i * step, y = h * (0.3 - 0.14 * Math.sin(x * 0.011 + a) - 0.09 * Math.sin(x * 0.027 + b) - 0.05 * Math.sin(x * 0.061 + a * 2)); d += `L${n(x)} ${n(y)}`; }
  return wrap(w, h, `<path d="${d}L${n(w)} ${n(h)}Z" fill="${fill}"/>`);
}

/** The backdrop: azure paper strips, paling towards a warm horizon, over a pale mist. Stretched to the viewport. */
export function skyBands() {
  const bands = [[12, '#4f9ae6'], [23, '#66abec'], [33, '#84bdf2'], [42, '#a6d0f6'], [50, '#c9e2f9'], [57, '#e6eff8'], [63.5, '#f8efd8']];
  let s = `<rect width="100" height="100" fill="#3f8fe0"/>`;
  bands.forEach(([y, fill], i) => {
    let d = `M-2 ${y}`;
    for (let x = 0; x <= 104; x += 4) d += ` Q${x - 2} ${n(y + Math.sin(x * 0.21 + i * 1.9) * 0.9 + Math.sin(x * 0.07 + i) * 0.7 - 0.6)} ${x} ${n(y + Math.sin((x + 2) * 0.21 + i * 1.9) * 0.9 + Math.sin((x + 2) * 0.07 + i) * 0.7)}`;
    d += ' V102 H-2Z';
    s += `<path d="${d}" fill="#23408f" opacity=".13" transform="translate(0 -.55)"/><path d="${d}" fill="${fill}"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" preserveAspectRatio="none">${s}</svg>`;
}
