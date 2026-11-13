// The wooden frame and chalk ledge, painted procedurally on a 2D canvas.
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function drawFrame(cv, m, dpr) {
  const W = Math.round(innerWidth * dpr), H = Math.round(innerHeight * dpr);
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, W, H);
  const s = m.side * dpr, t = m.top * dpr, b = m.bottom * dpr;
  const r = rng(7);
  // inner board edge
  const ix0 = s, iy0 = t, ix1 = W - s, iy1 = H - b;

  // shadows cast by the frame onto the slate
  const sh = 10 * dpr;
  const grad = (x0, y0, x1, y1) => { const gr = g.createLinearGradient(x0, y0, x1, y1); gr.addColorStop(0, 'rgba(0,0,0,0.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); return gr; };
  g.fillStyle = grad(0, iy0, 0, iy0 + sh); g.fillRect(ix0, iy0, ix1 - ix0, sh);
  g.fillStyle = grad(ix0, 0, ix0 + sh * 0.8, 0); g.fillRect(ix0, iy0, sh, iy1 - iy0);
  g.fillStyle = grad(ix1, 0, ix1 - sh * 0.6, 0); g.fillRect(ix1 - sh, iy0, sh, iy1 - iy0);
  g.fillStyle = grad(0, iy1, 0, iy1 - sh * 1.6); g.fillRect(ix0, iy1 - sh * 1.6, ix1 - ix0, sh * 1.6);
  // chalk dust settled along the bottom of the board
  for (let k = 0; k < 700; k++) {
    const x = ix0 + r() * (ix1 - ix0), y = iy1 - Math.pow(r(), 3) * 26 * dpr;
    g.fillStyle = `rgba(235,235,225,${0.05 + r() * 0.12})`;
    g.fillRect(x, y, (0.6 + r()) * dpr, (0.6 + r()) * dpr);
  }

  // four mitred wooden bands
  const bands = [
    { poly: [[0, 0], [W, 0], [ix1, iy0], [ix0, iy0]], dir: 'h', light: 1.08 },
    { poly: [[0, H], [ix0, iy1], [ix1, iy1], [W, H]], dir: 'h', light: 0.96 },
    { poly: [[0, 0], [ix0, iy0], [ix0, iy1], [0, H]], dir: 'v', light: 1.0 },
    { poly: [[W, 0], [W, H], [ix1, iy1], [ix1, iy0]], dir: 'v', light: 0.9 },
  ];
  for (const band of bands) {
    g.save();
    g.beginPath(); band.poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); g.clip();
    const base = g.createLinearGradient(0, 0, band.dir === 'h' ? 0 : W, band.dir === 'h' ? H : 0);
    const L = band.light;
    const c = (rr, gg, bb) => `rgb(${Math.min(255, rr * L) | 0},${Math.min(255, gg * L) | 0},${Math.min(255, bb * L) | 0})`;
    base.addColorStop(0, c(122, 80, 46)); base.addColorStop(0.5, c(108, 69, 38)); base.addColorStop(1, c(118, 76, 42));
    g.fillStyle = base; g.fillRect(0, 0, W, H);
    // grain: long wavy lines along the band
    const len = band.dir === 'h' ? W : H, across = band.dir === 'h' ? H : W;
    const n = Math.round(across / (1.6 * dpr));
    for (let k = 0; k < n; k++) {
      const off = (k / n) * across + r() * 2;
      const a = 0.04 + r() * 0.14, dark = r() < 0.7;
      g.strokeStyle = dark ? `rgba(45,24,10,${a})` : `rgba(210,160,110,${a * 0.6})`;
      g.lineWidth = (0.5 + r() * 1.4) * dpr;
      g.beginPath();
      const ph = r() * 10, amp = (0.5 + r() * 2.5) * dpr, fr = 0.002 + r() * 0.004;
      for (let p = 0; p <= len; p += 12 * dpr) {
        const q = off + Math.sin(p * fr / dpr + ph) * amp + Math.sin(p * fr * 3.1 / dpr + ph * 2) * amp * 0.3;
        band.dir === 'h' ? (p ? g.lineTo(p, q) : g.moveTo(p, q)) : p ? g.lineTo(q, p) : g.moveTo(q, p);
      }
      g.stroke();
    }
    // a couple of knots
    for (let k = 0; k < 2; k++) {
      const p = r() * len, q = r() * across;
      const [x, y] = band.dir === 'h' ? [p, q] : [q, p];
      const rad = (3 + r() * 4) * dpr;
      const kg = g.createRadialGradient(x, y, 0, x, y, rad * 2);
      kg.addColorStop(0, 'rgba(50,25,10,0.55)'); kg.addColorStop(0.5, 'rgba(70,38,16,0.25)'); kg.addColorStop(1, 'rgba(70,38,16,0)');
      g.fillStyle = kg; g.beginPath(); g.ellipse(x, y, band.dir === 'h' ? rad * 2.6 : rad, band.dir === 'h' ? rad : rad * 2.6, 0, 0, 7); g.fill();
    }
    g.restore();
  }
  // bevels: light on the outer top, dark lip at the inner edge
  g.lineWidth = 1.5 * dpr;
  g.strokeStyle = 'rgba(255,220,170,0.25)';
  g.strokeRect(0.75 * dpr, 0.75 * dpr, W - 1.5 * dpr, H - 1.5 * dpr);
  g.strokeStyle = 'rgba(20,10,4,0.7)'; g.lineWidth = 2 * dpr;
  g.strokeRect(ix0 - dpr, iy0 - dpr, ix1 - ix0 + 2 * dpr, iy1 - iy0 + 2 * dpr);
  g.strokeStyle = 'rgba(255,215,160,0.18)'; g.lineWidth = 1 * dpr;
  g.strokeRect(ix0 - 3 * dpr, iy0 - 3 * dpr, ix1 - ix0 + 6 * dpr, iy1 - iy0 + 6 * dpr);
  // mitre seams
  g.strokeStyle = 'rgba(30,15,5,0.5)'; g.lineWidth = 1 * dpr;
  for (const [a, c] of [[[0, 0], [ix0, iy0]], [[W, 0], [ix1, iy0]], [[0, H], [ix0, iy1]], [[W, H], [ix1, iy1]]]) { g.beginPath(); g.moveTo(...a); g.lineTo(...c); g.stroke(); }
  // the ledge: a lip in front of the bottom band with chalk dust on it
  const ly = iy1 + 6 * dpr;
  const lg = g.createLinearGradient(0, ly, 0, ly + 12 * dpr);
  lg.addColorStop(0, 'rgba(255,225,180,0.25)'); lg.addColorStop(0.2, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(0,0,0,0.25)');
  g.fillStyle = lg; g.fillRect(0, ly, W, 12 * dpr);
  for (let k = 0; k < 900; k++) {
    const x = r() * W, y = iy1 + 2 * dpr + r() * (b - 14 * dpr);
    g.fillStyle = `rgba(240,240,232,${0.04 + r() * 0.12})`;
    g.fillRect(x, y, (0.6 + r() * 1.4) * dpr, (0.5 + r()) * dpr);
  }
  // nails
  for (const [x, y] of [[s / 2, t / 2 + 6 * dpr], [W - s / 2, t / 2 + 6 * dpr], [s / 2, H - b / 2], [W - s / 2, H - b / 2]]) {
    const ng = g.createRadialGradient(x - dpr, y - dpr, 0, x, y, 2.6 * dpr);
    ng.addColorStop(0, '#d8d0c0'); ng.addColorStop(1, '#3a3028');
    g.fillStyle = ng; g.beginPath(); g.arc(x, y, 2.2 * dpr, 0, 7); g.fill();
  }
}
