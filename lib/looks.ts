/**
 * Twenty ways of looking at the same valley.
 *
 * Every look is drawn from the same three ingredients, all already on the
 * page: the orthophoto, the elevation model coloured by height
 * (`color-relief`) and the elevation model shaded by slope (`hillshade`).
 * A look only sets paint properties and visibility, so switching is instant
 * and never rebuilds the style; a look without photography also stops every
 * photo request, which makes the cartographic ones the lightest to load.
 *
 * The elevation model is clipped to the territory and reads 0 m outside it,
 * so every ramp keeps 0 m transparent and starts colouring well below the
 * lowest point of the valley floor (about 950 m at Martinet).
 */

export type Ramp = [elevation: number, color: string][];

export type Look = {
  id: string;
  /** Catalan name, as shown in the picker. */
  name: string;
  /** One line on what the look is for. */
  note: string;
  /** Sky, fog and the ground around the territory. */
  ground: string;
  /** Village names: light text over photography and dark grounds. */
  ink: 'light' | 'dark';
  photo?: {
    saturation?: number;
    contrast?: number;
    brightnessMin?: number;
    brightnessMax?: number;
    hue?: number;
  };
  relief?: { ramp: Ramp; opacity?: number };
  shade?: {
    shadow: string;
    highlight: string;
    accent?: string;
    /** 0–1: how hard the slopes are shaded. */
    strength?: number;
    /** Direction the light comes from, degrees clockwise from north. */
    sun?: number;
    method?: 'standard' | 'basic' | 'combined' | 'igor';
  };
};

const CLEAR = 'rgba(0,0,0,0)';
/** One flat colour over the whole territory, transparent outside it. */
const solid = (color: string): Ramp => [
  [0, CLEAR],
  [899, CLEAR],
  [900, color],
  [4000, color],
];
/** Hard-edged bands every `step` metres, alternating or walking a palette.
 * color-relief only interpolates, so each edge is two stops a metre apart. */
const bands = (step: number, palette: string[], from = 900, to = 3000) => {
  const ramp: Ramp = [
    [0, CLEAR],
    [from - 1, CLEAR],
  ];
  let i = 0;
  for (let e = from; e < to; e += step, i++) {
    const color = palette[i % palette.length];
    ramp.push([e, color], [e + step - 1, color]);
  }
  return ramp;
};
/** Bands that walk through a palette once, from the valley to the summits. */
const ladder = (palette: string[], from = 900, to = 2950) =>
  bands(Math.ceil((to - from) / palette.length), palette, from, to);

export const LOOKS: Look[] = [
  {
    id: 'natural',
    name: 'Natural',
    note: 'L’ortofoto, tal com és.',
    ground: '#e8ebea',
    ink: 'light',
    photo: { saturation: -0.08, contrast: 0.04 },
  },
  {
    id: 'estiu',
    name: 'Estiu',
    note: 'Prats verds i cel net, color a plena llum.',
    ground: '#e6ece6',
    ink: 'light',
    photo: { saturation: 0.28, contrast: 0.12, brightnessMin: 0.02 },
  },
  {
    id: 'posta',
    name: 'Posta',
    note: 'Llum rasant de ponent sobre el Cadí.',
    ground: '#f1d9c4',
    ink: 'light',
    photo: { saturation: 0.08, contrast: 0.1, brightnessMax: 0.92, hue: -6 },
    relief: { ramp: solid('rgba(255,128,48,1)'), opacity: 0.16 },
    shade: {
      shadow: 'rgba(58,22,74,0.65)',
      highlight: 'rgba(255,196,128,0.7)',
      strength: 0.55,
      sun: 270,
    },
  },
  {
    id: 'hora-blava',
    name: 'Hora blava',
    note: 'Després de la posta, abans de la nit.',
    ground: '#c7d0e2',
    ink: 'light',
    photo: { saturation: -0.45, brightnessMax: 0.82, contrast: 0.06 },
    relief: { ramp: solid('rgba(38,74,160,1)'), opacity: 0.24 },
    shade: { shadow: 'rgba(8,20,48,0.5)', highlight: 'rgba(214,226,255,0.25)', strength: 0.35 },
  },
  {
    id: 'nit',
    name: 'Nit',
    note: 'La vall sota la lluna.',
    ground: '#0d1015',
    ink: 'light',
    photo: { saturation: -0.75, brightnessMax: 0.42, contrast: 0.12 },
    relief: { ramp: solid('rgba(18,34,82,1)'), opacity: 0.32 },
    shade: { shadow: 'rgba(0,0,0,0.6)', highlight: 'rgba(170,190,255,0.3)', strength: 0.5, sun: 135 },
  },
  {
    id: 'nevada',
    name: 'Nevada',
    note: 'Neu a partir dels 1.900 m, com un febrer bo.',
    ground: '#eef1f4',
    ink: 'light',
    photo: { saturation: -0.2, contrast: 0.06 },
    relief: {
      ramp: [
        [0, CLEAR],
        [1850, 'rgba(250,252,255,0)'],
        [2050, 'rgba(250,252,255,0.7)'],
        [2400, 'rgba(255,255,255,0.9)'],
        [3000, 'rgba(255,255,255,0.94)'],
      ],
    },
    shade: { shadow: 'rgba(52,66,96,0.55)', highlight: 'rgba(255,255,255,0.4)', strength: 0.45 },
  },
  {
    id: 'boira',
    name: 'Mar de núvols',
    note: 'Boira d’hivern al fons de la plana; els cims, al sol.',
    ground: '#eef0f1',
    ink: 'light',
    photo: { saturation: -0.05, contrast: 0.08 },
    relief: {
      ramp: [
        [0, CLEAR],
        [700, CLEAR],
        [701, 'rgba(246,247,248,0.96)'],
        [1180, 'rgba(246,247,248,0.92)'],
        [1330, 'rgba(246,247,248,0.35)'],
        [1450, 'rgba(246,247,248,0)'],
      ],
    },
  },
  {
    id: 'tardor',
    name: 'Tardor',
    note: 'Bedolls i pollancres de color coure.',
    ground: '#efe4d6',
    ink: 'light',
    photo: { saturation: 0.3, contrast: 0.1, hue: -14 },
    relief: { ramp: solid('rgba(214,118,28,1)'), opacity: 0.2 },
  },
  {
    id: 'grisos',
    name: 'Grisos',
    note: 'Blanc i negre, tota la forma.',
    ground: '#e4e4e4',
    ink: 'light',
    photo: { saturation: -1, contrast: 0.26 },
  },
  {
    id: 'sepia',
    name: 'Sèpia',
    note: 'Com una postal de 1920.',
    ground: '#ebe1cf',
    ink: 'light',
    photo: { saturation: -1, contrast: 0.04, brightnessMin: 0.08 },
    relief: { ramp: solid('rgba(150,98,40,1)'), opacity: 0.3 },
  },
  {
    id: 'negatiu',
    name: 'Negatiu',
    note: 'La fotografia invertida: el bosc es torna llum.',
    ground: '#f1f1f1',
    ink: 'dark',
    photo: { saturation: -1, contrast: 0.12, brightnessMin: 1, brightnessMax: 0 },
  },
  {
    id: 'relleu',
    name: 'Relleu',
    note: 'Només la forma del terreny.',
    ground: '#f3f3f1',
    ink: 'dark',
    relief: { ramp: solid('#f3f3f1') },
    shade: { shadow: 'rgba(28,28,30,0.9)', highlight: 'rgba(255,255,255,0.9)', strength: 0.6 },
  },
  {
    id: 'gravat',
    name: 'Gravat',
    note: 'Tinta sobre paper, com un gravat a l’aiguafort.',
    ground: '#efe8da',
    ink: 'dark',
    relief: { ramp: solid('#efe8da') },
    shade: {
      shadow: 'rgba(24,20,16,0.95)',
      highlight: 'rgba(255,252,244,0.6)',
      accent: 'rgba(24,20,16,0.8)',
      strength: 0.8,
    },
  },
  {
    id: 'atles',
    name: 'Atles',
    note: 'Tintes hipsomètriques d’atles escolar.',
    ground: '#eef0e6',
    ink: 'dark',
    relief: {
      ramp: [
        [0, CLEAR],
        [899, CLEAR],
        [900, '#9fc092'],
        [1200, '#c4d79e'],
        [1500, '#e4e1ab'],
        [1800, '#e6cb98'],
        [2100, '#d6ad86'],
        [2450, '#c49f8a'],
        [2750, '#e6dfd8'],
        [2950, '#ffffff'],
      ],
    },
    shade: { shadow: 'rgba(60,44,30,0.6)', highlight: 'rgba(255,255,255,0.45)', strength: 0.5 },
  },
  {
    id: 'suis',
    name: 'Suís',
    note: 'A la manera dels mapes de relleu d’Eduard Imhof.',
    ground: '#e9ece6',
    ink: 'dark',
    relief: {
      ramp: [
        [0, CLEAR],
        [899, CLEAR],
        [900, '#b6c6ad'],
        [1400, '#ccd5b6'],
        [1900, '#e3dec3'],
        [2400, '#eee6d8'],
        [2950, '#fbf8f2'],
      ],
    },
    shade: {
      shadow: 'rgba(56,70,110,0.85)',
      highlight: 'rgba(255,238,180,0.85)',
      accent: 'rgba(48,58,90,0.7)',
      strength: 0.75,
      method: 'combined',
    },
  },
  {
    id: 'corbes',
    name: 'Corbes',
    note: 'Una franja cada 100 metres de desnivell.',
    ground: '#f4f3ef',
    ink: 'dark',
    relief: { ramp: bands(100, ['#f2f1ec', '#d9d6cb']) },
    shade: { shadow: 'rgba(40,38,34,0.55)', highlight: 'rgba(255,255,255,0.6)', strength: 0.45 },
  },
  {
    id: 'risograf',
    name: 'Risograf',
    note: 'Pisos d’altitud en tintes planes.',
    ground: '#f4ede4',
    ink: 'dark',
    relief: {
      ramp: ladder([
        '#f4e4c1',
        '#f3c06f',
        '#ee8a52',
        '#d8504a',
        '#9a3a6a',
        '#4b3f86',
        '#22305e',
      ]),
    },
    shade: { shadow: 'rgba(20,16,30,0.35)', highlight: 'rgba(255,255,255,0.2)', strength: 0.3 },
  },
  {
    id: 'planol',
    name: 'Plànol',
    note: 'Cianotípia d’enginyer: línies blanques sobre blau.',
    ground: '#103a70',
    ink: 'light',
    relief: { ramp: bands(100, ['#124383', '#164b8f']) },
    shade: {
      shadow: 'rgba(4,22,52,0.7)',
      highlight: 'rgba(232,242,255,0.75)',
      strength: 0.55,
    },
  },
  {
    id: 'alba',
    name: 'Alba',
    note: 'Rosa i lila: el primer sol a les carenes.',
    ground: '#ebe5f1',
    ink: 'dark',
    relief: {
      ramp: [
        [0, CLEAR],
        [899, CLEAR],
        [900, '#d8d1e8'],
        [1600, '#ecd3e0'],
        [2300, '#f7dbcd'],
        [2950, '#fff4ea'],
      ],
    },
    shade: {
      shadow: 'rgba(84,62,122,0.7)',
      highlight: 'rgba(255,214,190,0.8)',
      strength: 0.55,
      sun: 100,
    },
  },
  {
    id: 'terra',
    name: 'Terra',
    note: 'Argila, ocre i pissarra.',
    ground: '#ebe3d6',
    ink: 'dark',
    relief: {
      ramp: [
        [0, CLEAR],
        [899, CLEAR],
        [900, '#cdbda1'],
        [1400, '#bf9468'],
        [1900, '#a8704b'],
        [2400, '#8c5c45'],
        [2950, '#e9dccb'],
      ],
    },
    shade: { shadow: 'rgba(50,32,20,0.7)', highlight: 'rgba(255,236,210,0.4)', strength: 0.55 },
  },
];

export const DEFAULT_LOOK = LOOKS[0];
export const lookById = (id: string | null | undefined) =>
  LOOKS.find((l) => l.id === id) ?? DEFAULT_LOOK;

/** The paint every layer of a look needs, in style-spec form. Shared by the
 * initial style, so the first frame already wears the chosen look, and by
 * `applyLook`, so switching never rebuilds the style. */
export function lookPaint(look: Look) {
  const p = look.photo;
  const photo = {
    'raster-saturation': p?.saturation ?? 0,
    'raster-contrast': p?.contrast ?? 0,
    'raster-brightness-min': p?.brightnessMin ?? 0,
    'raster-brightness-max': p?.brightnessMax ?? 1,
    'raster-hue-rotate': p?.hue ?? 0,
  };
  const relief = {
    'color-relief-color': [
      'interpolate',
      ['linear'],
      ['elevation'],
      ...(look.relief?.ramp ?? solid(CLEAR)).flat(),
    ],
    'color-relief-opacity': look.relief?.opacity ?? 1,
  };
  const s = look.shade;
  const shade = {
    'hillshade-shadow-color': s?.shadow ?? CLEAR,
    'hillshade-highlight-color': s?.highlight ?? CLEAR,
    'hillshade-accent-color': s?.accent ?? s?.shadow ?? CLEAR,
    'hillshade-exaggeration': s?.strength ?? 0.5,
    'hillshade-illumination-direction': s?.sun ?? 315,
    'hillshade-method': s?.method ?? 'standard',
  };
  return {
    photo,
    relief,
    shade,
    visible: { photo: !!p, relief: !!look.relief, shade: !!s },
  };
}
