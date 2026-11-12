// The viewpoints (real places) and a small hand-typed gazetteer of summits.
// `open` moves the viewpoint, within r metres, to the spot whose near ground
// falls away most over the given sector of azimuths (an open balcony).
// `rim` is the elevation angle of the far edge of the meadow you stand on (the
// foreground hides everything below it); `herd` is who grazes there.
// A summit name is only used when the DEM has a top of matching altitude next
// to its coordinates; every other peak is labelled by altitude alone.
export const VIEWS = [
  { id: 'guils', name: 'Prats de Guils', sub: 'sobre Puigcerdà', lng: 1.878, lat: 42.452, open: { r: 900, a0: 100, a1: 220 }, look: 113, rim: -10.6, herd: 'cow' },
  { id: 'bellver', name: 'Bellver', sub: 'davant la paret del Cadí', lng: 1.775, lat: 42.383, open: { r: 1000, a0: 130, a1: 250 }, look: 196, rim: -11.5, herd: 'sheep' },
  { id: 'llivia', name: 'Castell de Llívia', sub: 'al mig de la plana', lng: 1.982, lat: 42.468, open: { r: 700, a0: 120, a1: 280 }, look: 215, rim: -9.5, herd: 'sheep' },
  { id: 'fontromeu', name: 'Font-romeu', sub: 'mirant al Puigmal', lng: 2.040, lat: 42.508, open: { r: 900, a0: 120, a1: 240 }, look: 166, rim: -9.5, herd: 'cow' },
  { id: 'masella', name: 'La Molina', sub: 'l’obaga de la Tosa', lng: 1.90, lat: 42.342, open: { r: 900, a0: 300, a1: 60 }, look: 10, rim: -11.5, herd: 'cow' },
];
export const SUMMITS = [
  { name: 'Puigmal', alt: 2913, lng: 2.1173, lat: 42.3831 },
  { name: 'Carlit', alt: 2921, lng: 1.9319, lat: 42.5705 },
  { name: 'Puigpedrós', alt: 2914, lng: 1.7623, lat: 42.4875 },
  { name: 'Tossa Plana de Lles', alt: 2916, lng: 1.6572, lat: 42.4678 },
  { name: 'Tosa d’Alp', alt: 2536, lng: 1.8934, lat: 42.3207 },
  { name: 'Comabona', alt: 2548, lng: 1.7273, lat: 42.2832 },
  { name: 'Cambra d’Ase', alt: 2711, lng: 2.1317, lat: 42.4511 },
  // ranges: named generically at their highest point inside the territory
  { name: 'Serra del Cadí', alt: null, lng: 1.6613, lat: 42.2816 },
  { name: 'Serra de Moixeró', alt: null, lng: 1.8433, lat: 42.3065 },
];
