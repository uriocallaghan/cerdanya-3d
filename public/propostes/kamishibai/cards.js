// The story cards: real viewpoints, light, clouds, and per-card props.
import { View, LIGHTS, renderTerrain, paintTerrain, paintSky, cumulus, paintTrees, finishCard, rng } from './painter.js';
import { paintVillages, paintSigns } from './villages.js';
import { PROPS } from './props.js';
import { paintMapCard } from './mapcard.js';

export async function loadPlaces() {
  const r = await fetch(new URL('/data/places.geojson', location.href));
  const j = await r.json();
  return j.features.map((f) => ({ ...f.properties, coords: f.geometry.coordinates }));
}

export const CARDS = [
  {
    id: 'portada', kind: 'title', title: 'La Cerdanya', where: 'Portada',
    lon: 2.034, lat: 42.4115, eye: 12, heading: 288, fov: 66, horizon: 0.46, light: 'morning', zFar: 52000, maxSigns: 3, alpine: true,
    clouds: [[0.16, 0.2, 0.3, 0.2], [0.62, 0.13, 0.4, 0.26], [0.93, 0.24, 0.22, 0.12]],
    text: 'Atenció, atenció! Seieu a la plaça, que el teatre de paper comença. Avui seguirem la Laia i el seu gos Rovell, que travessen la vall de punta a punta: des que surt el sol fins que s’encenen els estels.',
  },
  {
    id: 'martinet', title: 'L’alba a Martinet', where: 'Martinet', featured: 'Martinet',
    target: [1.6944, 42.3605], from: 68, dist: 1900, eye: 30, aim: 6, fov: 62, horizon: 0.42, light: 'dawn', sunEl: 6,
    mist: { top: 1130, thick: 120, col: "#fbe6e4", k: 0.75 },
    clouds: [[0.2, 0.22, 0.26, 0.1], [0.75, 0.16, 0.3, 0.12]],
    text: 'Encara no ha sortit el sol i el Segre dorm sota una manta de boira. A Martinet, la Laia es carrega la motxilla: avui ha de portar una esquella nova al seu avi, que guarda les ovelles allà dalt, a la muntanya. —Som-hi, Rovell!',
  },
  {
    id: 'bellver', title: 'El campanar de Bellver', where: 'Bellver de Cerdanya', featured: 'Bellver de Cerdanya',
    target: [1.7745, 42.3702], from: 165, dist: 1100, eye: 8, aim: -4, fov: 56, horizon: 0.42, light: 'morning',
    clouds: [[0.15, 0.16, 0.26, 0.16], [0.72, 0.16, 0.34, 0.36]],
    text: 'El camí segueix el riu. Dalt del turó, el campanar de Bellver toca les vuit i les orenetes hi fan voltes, com si juguessin a fet i amagar. Des del pont, un pescador els saluda: —Bon dia, matiners!',
  },
  {
    id: 'alp', title: 'Els prats d’Alp', where: 'Alp', featured: 'Alp',
    lon: 1.8795, lat: 42.3865, eye: 10, heading: 176, fov: 60, horizon: 0.46, light: 'morning', zFar: 50000,
    clouds: [[0.25, 0.16, 0.4, 0.34], [0.82, 0.2, 0.26, 0.14]],
    text: 'Als prats d’Alp l’herba és alta i fa olor de mel. Les vaques fan dring-dring amb les esquelles, i la Clavellina, la més xafardera, mira l’esquella nova de la Laia amb una mica d’enveja.',
  },
  {
    id: 'puigcerda', title: 'Mercat a Puigcerdà', where: 'Puigcerdà', featured: 'Puigcerdà',
    lon: 1.9262, lat: 42.4392, eye: 12, heading: 178, fov: 58, horizon: 0.43, light: 'morning', sunAz: 135, sunEl: 40,
    clouds: [[0.2, 0.12, 0.3, 0.18], [0.72, 0.1, 0.42, 0.26]],
    text: 'És dia de mercat a Puigcerdà! Formatges, pomes, pa de pagès i flors de tots colors. Vora l’estany, els ànecs fan cua per si cau alguna molla. La Laia compra una coca de llardons per a l’avi.',
  },
  {
    id: 'llivia', title: 'Les pedres de Llívia', where: 'Llívia', featured: 'Llívia',
    lon: 1.9625, lat: 42.4735, eye: 18, heading: 126, fov: 56, horizon: 0.42, light: 'noon',
    clouds: [[0.22, 0.14, 0.3, 0.18], [0.76, 0.2, 0.34, 0.38]],
    text: 'A Llívia, les pedres velles de la muralla expliquen històries a qui les vol escoltar. Diuen que aquí hi ha una farmàcia tan antiga que guardava remeis per al mal de panxa dels cavallers.',
  },
  {
    id: 'pastures', title: 'Les pastures d’estiu', where: 'Pastures del Cadí',
    lon: 1.818, lat: 42.3065, eye: 8, heading: 8, fov: 64, horizon: 0.4, light: 'afternoon', sunAz: 215, sunEl: 48, alpine: true,
    clouds: [[0.18, 0.15, 0.36, 0.22], [0.6, 0.08, 0.3, 0.2], [0.9, 0.2, 0.24, 0.14]],
    text: 'Muntanya amunt, entre núvols que semblen ovelles i ovelles que semblen núvols, l’avi espera amb el ramat. —Ja era hora, Laia! L’esquella nova sona com una cançó, i el Rovell corre a aplegar els xais.',
  },
  {
    id: 'tren', title: 'El Tren Groc', where: 'Sallagosa', featured: 'Sallagosa',
    lon: 2.026, lat: 42.4715, eye: 22, heading: 150, fov: 58, horizon: 0.4, light: 'afternoon',
    clouds: [[0.25, 0.18, 0.36, 0.4], [0.82, 0.1, 0.26, 0.16]],
    text: 'A la tarda, l’avi i la Laia pugen al Tren Groc. Txuc-txuc-txuc: el trenet groc i vermell travessa el pont de pedra tan a poc a poc que les papallones l’avancen.',
  },
  {
    id: 'estanys', title: 'Els estanys del Carlit', where: 'Estanys de les Bulloses',
    lon: 1.988, lat: 42.5445, eye: 25, heading: 300, fov: 70, horizon: 0.5, light: 'golden', sunEl: 11, sunAz: 284, alpine: true, maxSigns: 2,
    clouds: [[0.62, 0.16, 0.3, 0.12], [0.9, 0.24, 0.2, 0.08]],
    text: 'Als estanys, sota el Carlit, l’aigua s’encén com un mirall d’or. L’avi diu que, quan el sol es pon, les muntanyes es tornen de color de préssec perquè també estan cansades i contentes.',
  },
  {
    id: 'nit', title: 'La nit estelada', where: 'La plana', featured: 'Puigcerdà',
    lon: 2.037, lat: 42.4985, eye: 140, heading: 228, fov: 64, horizon: 0.36, light: 'night', zFar: 50000,
    clouds: [],
    text: 'I quan es fa fosc, tota la plana s’omple de finestres enceses, com si algú hi hagués escampat estels. La Laia s’adorm somrient amb el Rovell als peus. Conte contat, conte acabat!',
  },
  {
    id: 'mapa', kind: 'map', title: 'On érem?', where: 'Mapa',
    text: 'On érem? Aquest és el camí de la Laia. Toca el mapa per apropar-t’hi, un número per tornar a la seva làmina, o un poble per saber-ne l’alçada i una mica d’història.',
  },
];
CARDS.forEach((c, i) => (c.n = i));

export function paintCard(T, places, spec, W, H, cssW = W) {
  const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const g = canvas.getContext('2d');
  if (spec.kind === 'map') {
    const hits = paintMapCard(g, T, places, CARDS, W, H);
    finishCard(g, W, H);
    return { canvas, hits };
  }
  const L0 = LIGHTS[spec.light];
  const light = { ...L0, sunAz: spec.sunAz ?? L0.sunAz, sunEl: spec.sunEl ?? L0.sunEl };
  const R = rng(1234 + spec.n * 77);
  const view = new View(T, spec, W, H);
  view.alpine = !!spec.alpine;
  view.places = places;
  view.cssW = cssW;
  paintSky(g, view, light, spec, R);
  const P = PROPS[spec.id] || {};
  P.sky?.(g, view, light, R);
  for (const [x, y, w, h] of spec.clouds || []) cumulus(g, x * W, y * H + h * H * 0.5, w * W, h * H, light, R, P.cloudOpts);
  renderTerrain(view, light);
  P.beforePaint?.(view, light);
  const img = paintTerrain(view, light, { mist: spec.mist, shadow: spec.shadow, night: spec.light === 'night' });
  const tc = new OffscreenCanvas(W, H);
  tc.getContext('2d').putImageData(img, 0, 0);
  g.drawImage(tc, 0, 0);
  P.afterTerrain?.(g, view, light, R);
  paintTrees(g, view, light, R, P.trees);
  P.mid?.(g, view, light, R);
  const centres = paintVillages(g, view, light, places.filter((p) => !view.signAt?.[p.name]), spec);
  for (const [name, v] of Object.entries(view.signAt || {})) centres.push({ p: places.find((p) => p.name === name), c: { x: v.x, y: v.y, z: 500, s: 0.012 } });
  P.fg?.(g, view, light, R);
  const hits = paintSigns(g, view, centres, spec, places, { avoid: view.avoid });
  P.top?.(g, view, light, R);
  finishCard(g, W, H);
  return { canvas, hits, view };
}
