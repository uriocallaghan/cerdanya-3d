// The six viewpoints. heading/sun in degrees from north; ex = vertical exaggeration;
// halfW / yTop / yBot = baked design window (x = azimuth°, y = ex·elevation°).
const PK = {
  puigmal: { n: 'Puigmal', lng: 2.1173, lat: 42.3831, alt: 2913, desc: 'El gran sostre de la Cerdanya oriental, a la carena fronterera amb el Ripollès.' },
  carlit: { n: 'Carlit', lng: 1.9319, lat: 42.5705, alt: 2921, desc: 'El cim més alt de la Cerdanya, guardià dels estanys de granit.' },
  puigpedros: { n: 'Puigpedrós', lng: 1.7623, lat: 42.4875, alt: 2914, desc: 'Cim de Meranges, on neixen les aigües de la vall de la Llosa.' },
  tossa: { n: 'Tossa Plana de Lles', lng: 1.6572, lat: 42.4678, alt: 2916, desc: 'Altiplà rodó sobre els estanys de la Pera i de Lles.' },
  vulturo: { n: 'Vulturó', lng: 1.6613, lat: 42.2816, alt: 2648, desc: 'Sostre de la serra del Cadí, damunt la gran paret calcària.' },
  tosa: { n: "Tosa d'Alp", lng: 1.8934, lat: 42.3207, alt: 2536, desc: 'Cim arrodonit de la serra del Moixeró, mirador de tota la plana.' },
  cambra: { n: "Cambra d'Ase", lng: 2.1317, lat: 42.4511, alt: 2750, desc: "Muntanya d'Eina, amb la vall florida als seus peus." },
  finestrelles: { n: 'Finestrelles', lng: 2.1468, lat: 42.4338, alt: 2826, desc: 'Cim de la carena de Núria, sobre la vall de Planès.' },
};

export const POSTERS = [
  {
    id: 'sol', lng: 1.79, lat: 42.40, eyeH: 30, heading: 115, ex: 2.6, halfW: 24, yTop: 36, yBot: -42,
    bands: [900, 2600, 6000, 11000, 19000, Infinity], dMax: 45000,
    sun: { az: 70, el: 28 }, snow: 2600, peaks: [PK.tosa, PK.puigmal, PK.vulturo],
  },
  {
    id: 'estany', lng: 1.9262, lat: 42.4372, eyeH: 3, heading: 188, ex: 2.6, halfW: 24, yTop: 34, yBot: -40,
    bands: [700, 2500, 6500, 12000, Infinity], dMax: 40000,
    sun: { az: 110, el: 30 }, snow: 2450, peaks: [PK.tosa, PK.vulturo],
  },
  {
    id: 'llivia', lng: 1.9835, lat: 42.4465, eyeH: 6, heading: 352, ex: 2.4, halfW: 24, yTop: 34, yBot: -40,
    bands: [700, 2400, 5000, 9500, Infinity], dMax: 40000,
    sun: { az: 100, el: 32 }, snow: 2600, peaks: [PK.carlit],
  },
  {
    id: 'puigmal', lng: 2.1173, lat: 42.3836, eyeH: 2, heading: 295, ex: 2.9, halfW: 24, yTop: 34, yBot: -44, coverFar: true,
    bands: [600, 2500, 7000, 15000, 26000, Infinity], dMax: 55000,
    sun: { az: 200, el: 28 }, snow: 2650, peaks: [PK.tosa, PK.puigpedros, PK.tossa, PK.carlit, PK.vulturo],
  },
  {
    id: 'tren', lng: 2.0205, lat: 42.4635, eyeH: 4, heading: 142, ex: 2.3, halfW: 24, yTop: 34, yBot: -40,
    bands: [800, 2500, 5500, 10000, Infinity], dMax: 40000,
    sun: { az: 230, el: 28 }, snow: 2600, peaks: [PK.puigmal, PK.finestrelles, PK.cambra],
  },
  {
    id: 'pletes', lng: 1.895, lat: 42.592, eyeH: 5, heading: 133, ex: 2.1, halfW: 24, yTop: 34, yBot: -40,
    bands: [500, 1800, 4500, 9000, Infinity], dMax: 35000,
    sun: { az: 215, el: 28 }, snow: 2650, peaks: [PK.carlit],
  },
];
