// Llana — the wool itself: one tileable texture, drawn fibre by fibre on a 2D canvas.
//   R: fibre seeds. Each dot is one upright hair, its value is how tall that hair stands
//      (a shell at height h keeps the hair if value > h) → the classic shell-fur alpha test.
//   G: long lying strands, the matted surface of needle felt and the wisps at colour borders.
//   B: soft clumps (tileable value noise), for tufts and wobbly felt edges.
import { rng } from './gl.js';

export function makeFibre(size = 512) {
  const rnd = rng(7);
  const mk = () => { const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = '#000'; x.fillRect(0, 0, size, size); x.globalCompositeOperation = 'lighten'; return x; };

  // R — hairs, in loose tufts so the fuzz clumps like carded wool
  const r = mk();
  const dot = (x, y, rad, v) => { r.fillStyle = `rgb(${v},${v},${v})`; r.beginPath(); r.arc(x, y, rad, 0, 6.2832); r.fill(); };
  const hairs = Math.round(size * size * 0.105);
  for (let i = 0; i < hairs; i++) {
    const x = rnd() * size, y = rnd() * size, rad = 0.75 + rnd() * 0.85, v = Math.round(38 + Math.pow(rnd(), 0.8) * 217);
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const px = x + ox * size, py = y + oy * size;
      if (px > -3 && py > -3 && px < size + 3 && py < size + 3) dot(px, py, rad, v);
    }
  }

  // G — strands
  const g = mk();
  g.lineCap = 'round';
  const strands = Math.round(size * size * 0.021);
  for (let i = 0; i < strands; i++) {
    const x = rnd() * size, y = rnd() * size, a = rnd() * 6.2832, len = 14 + rnd() * rnd() * 90, bend = (rnd() - 0.5) * len * 0.9;
    const dx = Math.cos(a) * len, dy = Math.sin(a) * len, cx = x + dx / 2 - Math.sin(a) * bend, cy = y + dy / 2 + Math.cos(a) * bend;
    const v = Math.round(70 + rnd() * 185);
    g.strokeStyle = `rgb(${v},${v},${v})`; g.lineWidth = 0.7 + rnd() * 1.1;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const px = x + ox * size, py = y + oy * size;
      if (px < -len || py < -len || px > size + len || py > size + len) continue;
      g.beginPath(); g.moveTo(px, py); g.quadraticCurveTo(cx + ox * size, cy + oy * size, px + dx, py + dy); g.stroke();
    }
  }

  // B — tileable clumps
  const lattice = (n) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; };
  const octs = [[6, 0.5, lattice(6)], [13, 0.3, lattice(13)], [29, 0.2, lattice(29)]];
  const rd = r.getImageData(0, 0, size, size).data, gd = g.getImageData(0, 0, size, size).data;
  const out = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    let b = 0;
    for (const [n, amp, lat] of octs) {
      const fx = (x / size) * n, fy = (y / size) * n, x0 = Math.floor(fx), y0 = Math.floor(fy);
      let tx = fx - x0, ty = fy - y0; tx = tx * tx * (3 - 2 * tx); ty = ty * ty * (3 - 2 * ty);
      const x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
      b += amp * ((lat[y0 * n + x0] * (1 - tx) + lat[y0 * n + x1] * tx) * (1 - ty) + (lat[y1 * n + x0] * (1 - tx) + lat[y1 * n + x1] * tx) * ty);
    }
    const i = (y * size + x) * 4;
    out[i] = rd[i]; out[i + 1] = gd[i]; out[i + 2] = Math.min(255, Math.max(0, (b - 0.5) * 1.9 + 0.5) * 255); out[i + 3] = 255;
  }
  return new ImageData(out, size, size);
}
