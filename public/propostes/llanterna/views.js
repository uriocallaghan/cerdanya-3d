// The programme of the show: real viewpoints of the valley, each painted on a glass slide.
export function makeShape(kind, W, H) {
  const m = Math.min(W, H);
  if (kind === 'circle') { const r = 0.475 * m; return { type: 'round', cx: 0.5, cy: 0.5, hw: r / W, hh: r / H, rt: r / W, rb: r / W }; }
  if (kind === 'oval') return { type: 'ellipse', cx: 0.5, cy: 0.5, hw: 0.475, hh: 0.475 };
  if (kind === 'arch') return { type: 'round', cx: 0.5, cy: 0.5, hw: 0.475, hh: 0.475, rt: 0.475, rb: 0.07 * m / W };
  return { type: 'round', cx: 0.5, cy: 0.5, hw: 0.475, hh: 0.475, rt: 0.15 * m / W, rb: 0.15 * m / W }; // cushion
}

export const PEAKS = {
  carlit: { name: 'Carlit', lng: 1.932, lat: 42.571, alt: 2921 },
  puigmal: { name: 'Puigmal', lng: 2.117, lat: 42.383, alt: 2910 },
  tosa: { name: "Tosa d'Alp", lng: 1.884, lat: 42.322, alt: 2536 },
  puigpedros: { name: 'Puigpedrós', lng: 1.82, lat: 42.496, alt: 2915 },
  cadi: { name: 'Serra del Cadí', lng: 1.70, lat: 42.30, alt: 0 },
  tossaplana: { name: 'Tossa Plana de Lles', lng: 1.684, lat: 42.468, alt: 2916 },
  peric: { name: 'Pic Peric', lng: 2.06, lat: 42.556, alt: 2810 },
};

export const VIEWS = [
  {
    id: 'plana', title: 'La plana de Puigcerdà', titles: { night: 'Nit a la vall' }, shape: 'arch', ring: '#7e2c1e', seed: 3,
    cam: { lng: 1.895, lat: 42.362, agl: 650, heading: 24, fov: 50, horizon: 0.36 },
    sun: { az: 215, el: 36 }, peaks: ['carlit', 'puigpedros'], variants: ['day', 'night'], slip: 'clouds',
    clouds: [[0.22, 0.8, 0.09, 3], [0.8, 0.74, 0.1, 8]],
  },
  {
    id: 'bellver', title: 'El Segre a Bellver', shape: 'oval', ring: '#23407a', seed: 5,
    cam: { lng: 1.795, lat: 42.392, agl: 300, heading: 220, fov: 50, horizon: 0.36 },
    sun: { az: 200, el: 40 }, peaks: ['cadi', 'tossaplana'], variants: ['day'], slip: 'wave',
    fig: { girl: [0.76, 0.83, 0.15] },
    clouds: [[0.3, 0.62, 0.09, 4], [0.74, 0.7, 0.08, 9]],
  },
  {
    id: 'llivia', title: 'Llívia', shape: 'circle', ring: '#2c6a3e', seed: 7,
    cam: { lng: 1.958, lat: 42.452, agl: 170, heading: 62, fov: 46, horizon: 0.36 },
    sun: { az: 200, el: 38 }, peaks: ['puigmal'], variants: ['day'], slip: 'clouds',
    clouds: [[0.36, 0.72, 0.09, 2], [0.72, 0.58, 0.07, 14]],
  },
  {
    id: 'pastures', title: 'Les pastures', titles: { winter: "L'hivern a les pastures" }, shape: 'cushion', ring: '#6a3a7a', seed: 9,
    cam: { lng: 2.07, lat: 42.392, agl: 60, heading: 285, fov: 60, horizon: 0.36 },
    sun: { az: 255, el: 38 }, peaks: ['carlit', 'cadi', 'puigpedros'], variants: ['day', 'winter'], slip: 'sheep',
    fig: { flock: [0.05, 0.72, 0.4, 0.82, 0.05], shepherd: [0.74, 0.84, 0.17], dog: [0.58, 0.835, 0.05], cows: [[0.2, 0.62, 0.05], [0.33, 0.6, 0.04]] },
    clouds: [[0.24, 0.6, 0.08, 6], [0.76, 0.5, 0.1, 1]],
  },
  { id: 'chromatrope', title: 'Cromatrop', chromatrope: true, shape: 'circle' },
  {
    id: 'tren', title: 'El tren groc', shape: 'arch', ring: '#9a6a18', seed: 13,
    cam: { lng: 1.99, lat: 42.476, agl: 160, heading: 132, fov: 62, horizon: 0.40 },
    sun: { az: 220, el: 38 }, peaks: ['puigmal'], variants: ['day'], slip: 'train',
    fig: { track: [0.04, 0.74, 0.96, 0.69, 0.07], trainAt: 0.5 },
    clouds: [[0.28, 0.66, 0.08, 12], [0.74, 0.55, 0.1, 15]],
  },
  {
    id: 'carlit', title: 'El Carlit', shape: 'oval', ring: '#1f5a6a', seed: 17,
    cam: { lng: 1.975, lat: 42.515, agl: 250, heading: 332, fov: 48, horizon: 0.38 },
    sun: { az: 215, el: 42 }, peaks: ['carlit', 'peric'], variants: ['day'], slip: 'clouds',
    clouds: [[0.3, 0.78, 0.09, 21], [0.74, 0.62, 0.1, 22]],
  },
];

// the running order: each step shows one painted glass; 'dissolve' = biunial lantern cross-fade
export const SEQUENCE = [];
for (const v of VIEWS) {
  if (v.chromatrope) { SEQUENCE.push({ view: v, variant: 'chromo', trans: 'push' }); continue; }
  v.variants.forEach((variant, i) => SEQUENCE.push({ view: v, variant, trans: i ? 'dissolve' : 'push' }));
}
