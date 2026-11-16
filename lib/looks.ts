/**
 * Ways of dreaming the same valley.
 *
 * The Cerdanya as a storybook: a green, pastoral place of meadows, flocks
 * and mountain light, painted rather than photographed. Every look is mixed
 * from a handful of ingredients already on the page, so switching is only a
 * change of paint and never rebuilds the map:
 *
 * - `sky`: a gradient from the zenith to the horizon, and a haze that
 *   softens the far side of the valley the way distance does in a painting.
 * - `under`: a wash of colour by height, beneath the photograph.
 * - `photo`: the orthophoto, tinted; `soft` swaps it for the zoom-12
 *   photograph enlarged, so it reads as brushwork rather than as detail.
 * - `relief`: a second wash by height, over the photograph.
 * - `shade`: light and shadow by slope, each in its own colour: painters
 *   put warm light against cool shade, never grey against white.
 * - `grain` and `glow`: paper texture and a bloom of sunlight, laid over
 *   the canvas by the page.
 *
 * The elevation model is cut at the territory's outline and reads 0 m
 * outside it, so every ramp keeps everything below 900 m transparent (the
 * valley floor starts around 950 m at Martinet).
 */

export type Ramp = [elevation: number, color: string][];

export type Sky = {
  /** Zenith colour. */
  top: string;
  horizon: string;
  /** Colour of the haze over distant ground. */
  haze: string;
  /** Where the haze begins, from 0 (the centre of the view) to 1 (the
   * horizon). Lower is mistier. */
  depth?: number;
  /** How far the zenith colour reaches down to the horizon, 0–1. */
  blend?: number;
  /** Colour of the soft clouds painted behind the valley. */
  clouds?: string;
  /** A night sky. */
  stars?: boolean;
};

export type Look = {
  id: string;
  /** Catalan name, as shown in the picker. */
  name: string;
  /** One line on the mood. */
  note: string;
  /** Village names: light text on dark or busy grounds. */
  ink: 'light' | 'dark';
  /** The ground around the territory; also the page behind the map. */
  ground: string;
  sky: Sky;
  under?: Ramp;
  photo?: {
    saturation?: number;
    contrast?: number;
    brightnessMin?: number;
    brightnessMax?: number;
    hue?: number;
    opacity?: number;
    soft?: boolean;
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
  /** Opacity of the paper grain over the map, 0–1. */
  grain?: number;
  /** Colour of the sunlight bloom from the top of the view. */
  glow?: string;
  /** The earth on the territory's sides, where it floats above the sky. */
  cliff?: string;
};

const CLEAR = 'rgba(0,0,0,0)';
/** The flat ground the floating territory stands on, in metres; must match
 * `FLOOR` in scripts/bake-walls.mjs. */
const FLOOR = 700;
/** `a` blended towards `b` by `t`, both `#rrggbb`. */
const mix = (a: string, b: string, t: number) => {
  const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `#${[0, 1, 2]
    .map((i) =>
      Math.round(channel(a, i) + (channel(b, i) - channel(a, i)) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
};
/** A smooth wash through the given heights; nothing below the valley. */
const wash = (stops: Ramp): Ramp => [[0, CLEAR], [899, CLEAR], ...stops];
/** One colour over the whole territory. */
const solid = (color: string): Ramp =>
  wash([
    [900, color],
    [4000, color],
  ]);
/** Flat bands, like cel paint or a screen print: each colour of the palette
 * covers an equal slice of the valley's height. color-relief only
 * interpolates, so each edge is two stops a metre apart. */
const cel = (palette: string[], from = 900, to = 2950) => {
  const step = Math.ceil((to - from) / palette.length);
  const ramp: Ramp = [
    [0, CLEAR],
    [from - 1, CLEAR],
  ];
  palette.forEach((color, i) => {
    ramp.push([from + i * step, color], [from + (i + 1) * step - 1, color]);
  });
  return ramp;
};
/** Flat bands at a fixed interval, alternating through a palette. */
const bands = (step: number, palette: string[], from = 900, to = 3000) => {
  const ramp: Ramp = [
    [0, CLEAR],
    [from - 1, CLEAR],
  ];
  for (let e = from, i = 0; e < to; e += step, i++) {
    const color = palette[i % palette.length];
    ramp.push([e, color], [e + step - 1, color]);
  }
  return ramp;
};

export const LOOKS: Look[] = [
  // ------------------------------------------------ painted over the photo
  {
    id: 'prat-encantat',
    name: 'Prat encantat',
    note: 'Prats d’un verd impossible i un cel que no s’acaba.',
    ink: 'light',
    ground: '#dcebe6',
    sky: { top: '#7fb6e6', horizon: '#f4f1df', haze: '#dcebe6', depth: 0.35, blend: 0.7, clouds: 'rgba(255,255,255,0.85)' },
    under: wash([
      [900, '#8fd26a'],
      [1300, '#7cc463'],
      [1700, '#3f9a62'],
      [2200, '#9cc970'],
      [2600, '#e9e1c8'],
      [2900, '#ffffff'],
    ]),
    photo: { soft: true, saturation: -0.75, contrast: 0.25, brightnessMin: 0.12, opacity: 0.5 },
    relief: {
      ramp: wash([
        [900, 'rgba(150,220,90,0.35)'],
        [1700, 'rgba(60,150,100,0.25)'],
        [2500, 'rgba(255,248,230,0.2)'],
      ]),
    },
    shade: {
      shadow: 'rgba(40,70,130,0.55)',
      highlight: 'rgba(255,246,200,0.8)',
      strength: 0.55,
      sun: 250,
      method: 'combined',
    },
    grain: 0.22,
    glow: 'rgba(255,240,190,0.55)',
  },
  {
    id: 'estiu-pastors',
    name: 'Estiu dels pastors',
    note: 'Juliol a les pletes: herba alta, ramats i núvols de cotó.',
    ink: 'light',
    ground: '#e3eef3',
    sky: { top: '#4f9be0', horizon: '#ffffff', haze: '#e3eef3', depth: 0.45, blend: 0.6, clouds: 'rgba(255,255,255,0.95)' },
    under: wash([
      [900, '#b5dc6a'],
      [1250, '#d9d27a'],
      [1550, '#5fa866'],
      [2050, '#a8d070'],
      [2500, '#dfe3b0'],
      [2900, '#fffdf4'],
    ]),
    photo: { soft: true, saturation: -0.7, contrast: 0.2, brightnessMin: 0.1, opacity: 0.45 },
    relief: { ramp: solid('rgba(255,245,170,1)'), opacity: 0.12 },
    shade: { shadow: 'rgba(30,60,120,0.5)', highlight: 'rgba(255,250,215,0.75)', strength: 0.5 },
    grain: 0.18,
    glow: 'rgba(255,255,230,0.5)',
  },
  {
    id: 'tarda-daurada',
    name: 'Tarda daurada',
    note: 'L’última hora de sol, quan tot el Cadí es torna d’or.',
    ink: 'light',
    ground: '#f6dcc4',
    sky: { top: '#f3a87a', horizon: '#fff0c9', haze: '#f6d7bd', depth: 0.3, blend: 0.8, clouds: 'rgba(255,226,190,0.8)' },
    under: wash([
      [900, '#c7c66a'],
      [1400, '#d9a85a'],
      [2000, '#c98a6a'],
      [2500, '#f2b98a'],
      [2900, '#ffe6c4'],
    ]),
    photo: { soft: true, saturation: -0.8, contrast: 0.2, brightnessMin: 0.12, opacity: 0.45 },
    relief: { ramp: solid('rgba(255,175,80,1)'), opacity: 0.18 },
    shade: {
      shadow: 'rgba(90,40,120,0.65)',
      highlight: 'rgba(255,210,120,0.9)',
      strength: 0.65,
      sun: 265,
      method: 'combined',
    },
    grain: 0.2,
    glow: 'rgba(255,190,110,0.6)',
  },
  {
    id: 'aquarella',
    name: 'Aquarel·la',
    note: 'Aigua i pigment sobre paper de cotó.',
    ink: 'dark',
    ground: '#f6f1e6',
    sky: { top: '#a9cfe8', horizon: '#f8f3e8', haze: '#f6f1e6', depth: 0.3, blend: 0.6, clouds: 'rgba(255,255,255,0.7)' },
    under: wash([
      [900, '#b9dba0'],
      [1400, '#8cc3a4'],
      [1900, '#a8c7e0'],
      [2400, '#e4cfe0'],
      [2900, '#fbf6ef'],
    ]),
    photo: { soft: true, opacity: 0.45, saturation: 0.2, contrast: -0.15, brightnessMin: 0.2 },
    shade: {
      shadow: 'rgba(70,90,150,0.45)',
      highlight: 'rgba(255,255,245,0.6)',
      strength: 0.4,
      method: 'igor',
    },
    grain: 0.45,
  },
  {
    id: 'gouache',
    name: 'Gouache',
    note: 'Pintura espessa, pinzellada a pinzellada.',
    ink: 'light',
    ground: '#e9e4d2',
    sky: { top: '#6aa7d8', horizon: '#f2ead0', haze: '#e9e4d2', depth: 0.35, blend: 0.65, clouds: 'rgba(255,250,235,0.85)' },
    under: cel(['#9ccf6e', '#6fb066', '#3f8a63', '#86b06c', '#d8c79a', '#f6f1e6']),
    photo: { soft: true, saturation: -0.6, contrast: 0.35, opacity: 0.4 },
    shade: {
      shadow: 'rgba(28,48,110,0.6)',
      highlight: 'rgba(255,236,170,0.8)',
      strength: 0.65,
      method: 'combined',
    },
    grain: 0.35,
  },
  {
    id: 'primavera',
    name: 'Primavera florida',
    note: 'Cirerers en flor a la plana i neu encara als cims.',
    ink: 'light',
    ground: '#f4e6ec',
    sky: { top: '#9cc8f0', horizon: '#ffe6ef', haze: '#f4e6ec', depth: 0.35, blend: 0.6, clouds: 'rgba(255,240,246,0.9)' },
    under: wash([
      [900, '#a6dc86'],
      [1150, '#f4b9cf'],
      [1400, '#9fd38a'],
      [1900, '#66b07a'],
      [2300, '#c5dca0'],
      [2450, '#ffffff'],
    ]),
    photo: { soft: true, saturation: -0.7, contrast: 0.2, brightnessMin: 0.15, opacity: 0.4 },
    shade: { shadow: 'rgba(90,70,150,0.5)', highlight: 'rgba(255,240,245,0.75)', strength: 0.5 },
    grain: 0.2,
    glow: 'rgba(255,220,235,0.55)',
  },
  {
    id: 'boira-fades',
    name: 'Boira de fades',
    note: 'Una boira lila que dorm al fons de la vall.',
    ink: 'light',
    ground: '#e6def0',
    sky: { top: '#b6a6e0', horizon: '#fbe6f0', haze: '#e6def0', depth: 0.2, blend: 0.7, clouds: 'rgba(255,240,250,0.8)' },
    photo: { soft: true, saturation: 0.25, brightnessMin: 0.1 },
    relief: {
      ramp: [
        [0, CLEAR],
        [700, CLEAR],
        [701, 'rgba(240,226,250,0.95)'],
        [1170, 'rgba(244,228,248,0.9)'],
        [1330, 'rgba(250,236,248,0.35)'],
        [1480, 'rgba(250,236,248,0)'],
        [2300, 'rgba(200,170,240,0)'],
        [2900, 'rgba(200,170,240,0.35)'],
      ],
    },
    shade: { shadow: 'rgba(70,50,130,0.5)', highlight: 'rgba(255,230,250,0.6)', strength: 0.5 },
    grain: 0.2,
    glow: 'rgba(255,225,245,0.6)',
  },
  {
    id: 'lluna-pastor',
    name: 'Lluna de pastor',
    note: 'Lluna plena sobre les cledes i el ramat adormit.',
    ink: 'light',
    ground: '#1b2a4a',
    sky: { top: '#0b1736', horizon: '#3d5a8c', haze: '#22355c', depth: 0.25, blend: 0.6, stars: true },
    photo: { soft: true, saturation: -0.3, brightnessMax: 0.55, hue: 12 },
    relief: { ramp: solid('rgba(30,50,120,1)'), opacity: 0.45 },
    shade: {
      shadow: 'rgba(5,10,35,0.7)',
      highlight: 'rgba(190,225,255,0.7)',
      strength: 0.65,
      sun: 120,
      method: 'combined',
    },
    grain: 0.25,
    glow: 'rgba(200,225,255,0.35)',
  },
  {
    id: 'cuques-llum',
    name: 'Cuques de llum',
    note: 'Un vespre d’agost, quan s’encenen els prats.',
    ink: 'light',
    ground: '#3b3560',
    sky: { top: '#2d2a5c', horizon: '#f2a46b', haze: '#5b4a78', depth: 0.3, blend: 0.55, stars: true },
    under: wash([
      [900, '#d9b25a'],
      [1250, '#3f7f7a'],
      [1800, '#3d4f8a'],
      [2400, '#6a4f98'],
      [2900, '#f0a490'],
    ]),
    photo: { soft: true, saturation: -1, contrast: 0.2, brightnessMax: 0.7, opacity: 0.35 },
    shade: {
      shadow: 'rgba(20,10,50,0.65)',
      highlight: 'rgba(255,190,120,0.65)',
      strength: 0.6,
      sun: 280,
    },
    grain: 0.25,
    glow: 'rgba(255,170,100,0.5)',
  },
  {
    id: 'cel-coto',
    name: 'Cel de cotó',
    note: 'Rosa de núvol de fira, blau de dia d’estiu.',
    ink: 'light',
    ground: '#f6dfea',
    sky: { top: '#a8d4f5', horizon: '#ffd3e6', haze: '#f6dfea', depth: 0.3, blend: 0.75, clouds: 'rgba(255,235,245,0.9)' },
    photo: { soft: true, saturation: 0.1, brightnessMin: 0.15, hue: -20 },
    relief: {
      ramp: wash([
        [900, 'rgba(255,170,205,0.4)'],
        [1700, 'rgba(200,170,240,0.4)'],
        [2600, 'rgba(170,215,250,0.45)'],
      ]),
    },
    shade: { shadow: 'rgba(110,70,150,0.45)', highlight: 'rgba(255,255,255,0.7)', strength: 0.45 },
    grain: 0.2,
    glow: 'rgba(255,230,240,0.6)',
  },
  {
    id: 'maragda',
    name: 'Vall maragda',
    note: 'Tota la vall en verd de joia.',
    ink: 'light',
    ground: '#d8efe9',
    sky: { top: '#49b6c9', horizon: '#ecfbf2', haze: '#d8efe9', depth: 0.35, blend: 0.65, clouds: 'rgba(240,255,250,0.8)' },
    under: wash([
      [900, '#4fd08a'],
      [1400, '#22a77a'],
      [1900, '#137a6a'],
      [2400, '#7fd0a8'],
      [2900, '#e6fbf0'],
    ]),
    photo: { soft: true, saturation: -0.9, contrast: 0.25, opacity: 0.4 },
    shade: { shadow: 'rgba(5,50,70,0.6)', highlight: 'rgba(230,255,220,0.7)', strength: 0.6 },
    grain: 0.15,
    glow: 'rgba(230,255,235,0.5)',
  },
  {
    id: 'oli',
    name: 'Oli sobre tela',
    note: 'El paisatge com un quadre a l’oli d’un pintor de muntanya.',
    ink: 'light',
    ground: '#efe2c8',
    sky: { top: '#5d8fc4', horizon: '#f4dfb4', haze: '#efe2c8', depth: 0.35, blend: 0.7, clouds: 'rgba(255,244,220,0.8)' },
    under: wash([
      [900, '#9bbf62'],
      [1400, '#6e9a55'],
      [1900, '#4f7a64'],
      [2400, '#b9a77a'],
      [2900, '#f2e6d0'],
    ]),
    photo: { soft: true, saturation: -0.5, contrast: 0.4, opacity: 0.5 },
    shade: {
      shadow: 'rgba(40,40,120,0.7)',
      highlight: 'rgba(255,214,140,0.9)',
      accent: 'rgba(60,30,90,0.55)',
      strength: 0.8,
      sun: 240,
      method: 'combined',
    },
    grain: 0.4,
    glow: 'rgba(255,215,150,0.45)',
  },
  {
    id: 'fotocrom',
    name: 'Fotocrom',
    note: 'Una postal de 1900 acolorida a mà, d’abans dels turistes.',
    ink: 'light',
    ground: '#efe8d4',
    sky: { top: '#8fbcd6', horizon: '#f7eed6', haze: '#efe8d4', depth: 0.35, blend: 0.7, clouds: 'rgba(255,250,236,0.75)' },
    photo: { soft: true, saturation: -1, contrast: 0.2, brightnessMin: 0.08 },
    relief: {
      ramp: wash([
        [900, 'rgba(150,200,90,0.6)'],
        [1500, 'rgba(70,140,90,0.55)'],
        [2000, 'rgba(190,170,110,0.5)'],
        [2500, 'rgba(180,160,200,0.45)'],
        [2900, 'rgba(255,250,240,0.6)'],
      ]),
    },
    shade: { shadow: 'rgba(60,70,120,0.4)', highlight: 'rgba(255,240,210,0.5)', strength: 0.4 },
    grain: 0.4,
    glow: 'rgba(255,230,190,0.45)',
  },
  {
    id: 'nevada',
    name: 'Nevada',
    note: 'Neu a partir dels 1.900 m, com un febrer bo.',
    ink: 'light',
    ground: '#eef1f4',
    sky: { top: '#eef1f4', horizon: '#eef1f4', haze: '#eef1f4', depth: 0, blend: 0 },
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

  // ------------------------------------------------- painted from scratch
  {
    id: 'conte',
    name: 'Conte de fades',
    note: 'La primera pàgina d’un llibre per anar a dormir.',
    ink: 'dark',
    ground: '#eef2df',
    sky: { top: '#8ec5ec', horizon: '#fbf5df', haze: '#eef2df', depth: 0.35, blend: 0.65, clouds: 'rgba(255,255,255,0.9)' },
    under: wash([
      [900, '#9fd27a'],
      [1250, '#b7da82'],
      [1550, '#6fae6a'],
      [1950, '#a7c97c'],
      [2350, '#d6cf9a'],
      [2650, '#e6dccf'],
      [2900, '#ffffff'],
    ]),
    shade: {
      shadow: 'rgba(60,70,140,0.55)',
      highlight: 'rgba(255,250,215,0.75)',
      strength: 0.55,
      method: 'combined',
    },
    grain: 0.3,
    glow: 'rgba(255,248,210,0.5)',
  },
  {
    id: 'llibre-illustrat',
    name: 'Llibre il·lustrat',
    note: 'Colors plans, com les làmines d’un àlbum infantil.',
    ink: 'dark',
    ground: '#f2efdf',
    sky: { top: '#9ed0ef', horizon: '#fdf8e6', haze: '#f2efdf', depth: 0.4, blend: 0.6, clouds: 'rgba(255,255,255,0.9)' },
    under: cel(['#a5d77c', '#86c36f', '#5da66b', '#7fb878', '#c3d48b', '#efe2b6', '#ffffff']),
    shade: {
      shadow: 'rgba(40,70,110,0.45)',
      highlight: 'rgba(255,255,230,0.6)',
      strength: 0.45,
      method: 'igor',
    },
    grain: 0.3,
  },
  {
    id: 'cartell',
    name: 'Cartell de 1930',
    note: 'Un cartell de viatge del Transpirinenc, en tintes planes.',
    ink: 'dark',
    ground: '#f3e6cc',
    sky: { top: '#f0b48a', horizon: '#f8ebcf', haze: '#f3e6cc', depth: 0.45, blend: 0.7, clouds: 'rgba(255,236,210,0.8)' },
    under: cel(['#9db87a', '#6f9a6b', '#c9a865', '#c97a52', '#f2e5c8']),
    shade: {
      shadow: 'rgba(70,40,60,0.6)',
      highlight: 'rgba(255,240,200,0.5)',
      strength: 0.6,
      method: 'basic',
    },
    grain: 0.45,
  },
  {
    id: 'linoleum',
    name: 'Linòleum',
    note: 'Gravat a mà i estampat amb tres tintes.',
    ink: 'dark',
    ground: '#f4efe2',
    sky: { top: '#f4efe2', horizon: '#f4efe2', haze: '#f4efe2', depth: 0.6, blend: 0 },
    under: cel(['#2f6b4f', '#5f9a5c', '#e8d9a8', '#f7f2e6']),
    shade: {
      shadow: 'rgba(20,40,30,0.85)',
      highlight: 'rgba(255,255,240,0.5)',
      strength: 0.8,
      method: 'basic',
    },
    grain: 0.5,
  },
  {
    id: 'xilografia',
    name: 'Xilografia',
    note: 'Blau de Prússia i verds tous, com un gravat en fusta japonès.',
    ink: 'dark',
    ground: '#f1ead8',
    sky: { top: '#2f5d8f', horizon: '#f1ead8', haze: '#f1ead8', depth: 0.4, blend: 0.45, clouds: 'rgba(244,240,228,0.8)' },
    under: wash([
      [900, '#c7d6a3'],
      [1500, '#93b48a'],
      [2100, '#5d7f8f'],
      [2500, '#2f5d8f'],
      [2750, '#f4efe4'],
    ]),
    shade: {
      shadow: 'rgba(25,45,90,0.65)',
      highlight: 'rgba(255,250,235,0.55)',
      strength: 0.55,
    },
    grain: 0.4,
  },
  {
    id: 'menta-pressec',
    name: 'Menta i préssec',
    note: 'Gelat d’estiu: menta a la plana, préssec als cims.',
    ink: 'dark',
    ground: '#eaf6ef',
    sky: { top: '#a7e3d4', horizon: '#ffe8d6', haze: '#eaf6ef', depth: 0.35, blend: 0.7, clouds: 'rgba(255,246,236,0.85)' },
    under: wash([
      [900, '#bfe8cf'],
      [1600, '#9fd8c4'],
      [2200, '#ffd2b5'],
      [2900, '#fff1e6'],
    ]),
    shade: { shadow: 'rgba(60,110,120,0.45)', highlight: 'rgba(255,255,245,0.7)', strength: 0.5 },
    grain: 0.2,
  },
  {
    id: 'lavanda',
    name: 'Camps de lavanda',
    note: 'Faixes liles entre els prats, i l’olor que puja.',
    ink: 'dark',
    ground: '#efeaf6',
    sky: { top: '#b9a9e6', horizon: '#fff3e8', haze: '#efeaf6', depth: 0.35, blend: 0.65, clouds: 'rgba(255,246,250,0.85)' },
    under: wash([
      [900, '#c6dba0'],
      [1250, '#b8a4e0'],
      [1550, '#8ebf8c'],
      [2100, '#cbb8e8'],
      [2900, '#fbf6ff'],
    ]),
    shade: { shadow: 'rgba(80,60,140,0.55)', highlight: 'rgba(255,245,230,0.7)', strength: 0.5 },
    grain: 0.25,
    glow: 'rgba(250,235,255,0.5)',
  },
  {
    id: 'sol-juny',
    name: 'Sol de juny',
    note: 'Migdia de Sant Joan: verds tendres i llum de mel.',
    ink: 'dark',
    ground: '#f6f4d6',
    sky: { top: '#7ec4f2', horizon: '#fffbe0', haze: '#f6f4d6', depth: 0.45, blend: 0.6, clouds: 'rgba(255,255,240,0.9)' },
    under: wash([
      [900, '#c8e66a'],
      [1400, '#9fd067'],
      [1900, '#d9e27a'],
      [2400, '#f2d98a'],
      [2900, '#fff9e8'],
    ]),
    shade: {
      shadow: 'rgba(60,90,60,0.45)',
      highlight: 'rgba(255,255,210,0.85)',
      strength: 0.5,
      sun: 200,
    },
    grain: 0.2,
    glow: 'rgba(255,250,200,0.65)',
  },
  {
    id: 'ombres-blaves',
    name: 'Ombres blaves',
    note: 'Com els impressionistes: llum càlida, ombra de cobalt.',
    ink: 'dark',
    ground: '#f1ecdf',
    sky: { top: '#6b9fe0', horizon: '#fcefd6', haze: '#f1ecdf', depth: 0.35, blend: 0.6, clouds: 'rgba(255,248,232,0.85)' },
    under: wash([
      [900, '#d4e3a8'],
      [1600, '#bfd79b'],
      [2300, '#efe0bf'],
      [2900, '#fff8ee'],
    ]),
    shade: {
      shadow: 'rgba(30,60,190,0.7)',
      highlight: 'rgba(255,190,110,0.8)',
      accent: 'rgba(50,40,170,0.6)',
      strength: 0.75,
      sun: 250,
      method: 'combined',
    },
    grain: 0.3,
  },
  {
    id: 'tinta-aiguada',
    name: 'Tinta i aiguada',
    note: 'Pinzell d’índigo sobre paper, amb una aigua verda a la plana.',
    ink: 'dark',
    ground: '#f6f1e4',
    sky: { top: '#f6f1e4', horizon: '#f6f1e4', haze: '#f6f1e4', depth: 0.3, blend: 0 },
    under: wash([
      [900, '#d7e6c6'],
      [1300, '#f2eedf'],
      [2900, '#f6f1e4'],
    ]),
    shade: {
      shadow: 'rgba(28,44,96,0.9)',
      highlight: 'rgba(255,255,255,0)',
      accent: 'rgba(28,44,96,0.6)',
      strength: 0.7,
      method: 'igor',
    },
    grain: 0.5,
  },
  {
    id: 'jardi-secret',
    name: 'Jardí secret',
    note: 'Verds fondos i un esclat de roses a mitja muntanya.',
    ink: 'light',
    ground: '#e9dfe3',
    sky: { top: '#d9a6c4', horizon: '#f7ece2', haze: '#e9dfe3', depth: 0.35, blend: 0.6, clouds: 'rgba(255,240,244,0.8)' },
    under: wash([
      [900, '#5f9b6c'],
      [1400, '#3f7a5d'],
      [1800, '#e7a0b8'],
      [2200, '#6f9f74'],
      [2900, '#f6e8ee'],
    ]),
    shade: { shadow: 'rgba(30,30,60,0.55)', highlight: 'rgba(255,225,235,0.6)', strength: 0.55 },
    grain: 0.25,
  },
  {
    id: 'mel-farigola',
    name: 'Mel i farigola',
    note: 'Ocres de bresca i verd de farigola seca.',
    ink: 'dark',
    ground: '#f7ead0',
    sky: { top: '#f2c46b', horizon: '#fff4dc', haze: '#f7ead0', depth: 0.4, blend: 0.7, clouds: 'rgba(255,244,220,0.85)' },
    under: wash([
      [900, '#b7c27a'],
      [1400, '#d9b55c'],
      [1900, '#e8a24c'],
      [2400, '#c98d5a'],
      [2900, '#fbefd8'],
    ]),
    shade: { shadow: 'rgba(110,60,30,0.55)', highlight: 'rgba(255,240,190,0.7)', strength: 0.55 },
    grain: 0.3,
    glow: 'rgba(255,215,130,0.55)',
  },
  {
    id: 'albada',
    name: 'Albada rosa',
    note: 'El primer sol encén les carenes de rosa.',
    ink: 'dark',
    ground: '#f6e4e6',
    sky: { top: '#f7b4c4', horizon: '#ffe9d2', haze: '#f6e4e6', depth: 0.35, blend: 0.7, clouds: 'rgba(255,226,220,0.85)' },
    under: wash([
      [900, '#cfdcc0'],
      [1600, '#e8c6d4'],
      [2300, '#f7c3b8'],
      [2900, '#fff3ea'],
    ]),
    shade: {
      shadow: 'rgba(100,70,140,0.55)',
      highlight: 'rgba(255,190,170,0.85)',
      strength: 0.6,
      sun: 95,
    },
    grain: 0.2,
    glow: 'rgba(255,200,200,0.6)',
  },
  {
    id: 'crepuscle',
    name: 'Crepuscle violeta',
    note: 'Magenta, taronja i un violeta que no és d’aquest món.',
    ink: 'light',
    ground: '#5a3f74',
    sky: { top: '#3d2c6e', horizon: '#ff9d7a', haze: '#7b4f86', depth: 0.3, blend: 0.6, clouds: 'rgba(255,170,150,0.55)', stars: true },
    under: wash([
      [900, '#7b5a9e'],
      [1500, '#a35c94'],
      [2100, '#e07a7f'],
      [2600, '#ffb38a'],
      [2950, '#ffe1c4'],
    ]),
    shade: {
      shadow: 'rgba(30,15,60,0.7)',
      highlight: 'rgba(255,190,140,0.7)',
      strength: 0.6,
      sun: 280,
    },
    grain: 0.25,
    glow: 'rgba(255,150,120,0.45)',
  },
  {
    id: 'nit-estelada',
    name: 'Nit estelada',
    note: 'Blau profund, cims de plata i els pobles com estels.',
    ink: 'light',
    ground: '#14234a',
    sky: { top: '#060d26', horizon: '#2c4a86', haze: '#1b2e5c', depth: 0.3, blend: 0.6, stars: true },
    under: wash([
      [900, '#2c4f8a'],
      [1500, '#1f3a73'],
      [2200, '#2f4f8f'],
      [2900, '#b9c9ef'],
    ]),
    shade: {
      shadow: 'rgba(3,8,30,0.75)',
      highlight: 'rgba(170,210,255,0.75)',
      strength: 0.65,
      sun: 140,
    },
    grain: 0.25,
  },
  {
    id: 'aurora',
    name: 'Aurora',
    note: 'Una nit de llegenda, amb el cel encès de verd i lila.',
    ink: 'light',
    ground: '#132b33',
    sky: { top: '#3a1f6b', horizon: '#3fe0a5', haze: '#163b40', depth: 0.3, blend: 0.55, stars: true },
    under: wash([
      [900, '#173c42'],
      [1600, '#1d5450'],
      [2200, '#2e3f78'],
      [2900, '#8ff0c8'],
    ]),
    shade: {
      shadow: 'rgba(5,15,25,0.75)',
      highlight: 'rgba(120,255,200,0.6)',
      strength: 0.65,
      sun: 20,
    },
    grain: 0.2,
    glow: 'rgba(120,255,200,0.3)',
  },
  {
    id: 'sorbet',
    name: 'Sorbet',
    note: 'Llimona, préssec, gerds i menta, en pisos.',
    ink: 'dark',
    ground: '#fff2e6',
    sky: { top: '#ffd0dc', horizon: '#fff7e8', haze: '#fff2e6', depth: 0.45, blend: 0.6, clouds: 'rgba(255,255,255,0.85)' },
    under: cel(['#bfeccf', '#fff2a6', '#ffcf9e', '#ffa9b8', '#e2b6f2', '#fff7f2']),
    shade: { shadow: 'rgba(120,80,130,0.4)', highlight: 'rgba(255,255,255,0.6)', strength: 0.4 },
    grain: 0.2,
  },
  {
    id: 'ceres',
    name: 'Ceres de colors',
    note: 'Pintat amb ceres per un nen que l’estima molt.',
    ink: 'dark',
    ground: '#fbf7ec',
    sky: { top: '#5fb5f0', horizon: '#fbf7ec', haze: '#fbf7ec', depth: 0.45, blend: 0.55, clouds: 'rgba(255,255,255,0.95)' },
    under: cel(['#8fd14f', '#4fb35a', '#2f8f57', '#9ccf4a', '#f4d35e', '#ffffff']),
    shade: {
      shadow: 'rgba(30,60,140,0.5)',
      highlight: 'rgba(255,255,220,0.5)',
      strength: 0.5,
      method: 'basic',
    },
    grain: 0.6,
  },
  {
    id: 'bosc-profund',
    name: 'Bosc profund',
    note: 'Molsa, avets i llum que es filtra entre les branques.',
    ink: 'light',
    ground: '#cfdcc6',
    sky: { top: '#7fa98a', horizon: '#eef2d8', haze: '#cfdcc6', depth: 0.3, blend: 0.6, clouds: 'rgba(240,248,228,0.75)' },
    under: wash([
      [900, '#7fae5c'],
      [1300, '#3f7a46'],
      [1800, '#24583c'],
      [2300, '#6f9a5c'],
      [2900, '#e8ecd6'],
    ]),
    shade: {
      shadow: 'rgba(5,30,20,0.65)',
      highlight: 'rgba(230,255,170,0.65)',
      strength: 0.6,
      method: 'combined',
    },
    grain: 0.25,
    glow: 'rgba(240,255,200,0.45)',
  },
  {
    id: 'estiu-infinit',
    name: 'Estiu infinit',
    note: 'Turquesa, llima i blanc: les vacances que no s’acaben.',
    ink: 'dark',
    ground: '#e6f7f4',
    sky: { top: '#2ec4d6', horizon: '#f2fff6', haze: '#e6f7f4', depth: 0.45, blend: 0.6, clouds: 'rgba(255,255,255,0.95)' },
    under: wash([
      [900, '#b6ee5a'],
      [1500, '#6fd36f'],
      [2100, '#3fbfa0'],
      [2600, '#cdeee4'],
      [2900, '#ffffff'],
    ]),
    shade: { shadow: 'rgba(0,80,110,0.45)', highlight: 'rgba(255,255,230,0.75)', strength: 0.5 },
    grain: 0.15,
    glow: 'rgba(255,255,220,0.55)',
  },
  {
    id: 'porcellana',
    name: 'Porcellana',
    note: 'Cobalt pintat a mà sobre blanc de rajola antiga.',
    ink: 'dark',
    ground: '#f7f8fb',
    sky: { top: '#d7e2f5', horizon: '#ffffff', haze: '#f7f8fb', depth: 0.4, blend: 0.6, clouds: 'rgba(255,255,255,0.9)' },
    under: bands(150, ['#fbfcff', '#e5ecf8']),
    shade: {
      shadow: 'rgba(18,52,150,0.85)',
      highlight: 'rgba(255,255,255,0.6)',
      accent: 'rgba(18,52,150,0.7)',
      strength: 0.7,
    },
    grain: 0.15,
  },
  {
    id: 'herbari',
    name: 'Herbari',
    note: 'Flors premsades: sàlvia, rosa empolsada i mostassa.',
    ink: 'dark',
    ground: '#f3ede0',
    sky: { top: '#d8c7b8', horizon: '#f7f2e6', haze: '#f3ede0', depth: 0.4, blend: 0.6, clouds: 'rgba(250,246,236,0.75)' },
    under: cel(['#b7c6a0', '#9fb08e', '#d9a9a4', '#d9b866', '#ece2cc', '#f9f5ec']),
    shade: { shadow: 'rgba(70,60,60,0.5)', highlight: 'rgba(255,250,240,0.6)', strength: 0.45 },
    grain: 0.45,
  },
  {
    id: 'somni',
    name: 'Somni',
    note: 'Un arc de Sant Martí desfet en pastel.',
    ink: 'dark',
    ground: '#f4eefb',
    sky: { top: '#c9b8f3', horizon: '#fff0f5', haze: '#f4eefb', depth: 0.3, blend: 0.75, clouds: 'rgba(255,246,255,0.9)' },
    under: wash([
      [900, '#bdf0d8'],
      [1400, '#bfe3fb'],
      [1900, '#d8c8fa'],
      [2400, '#ffc9df'],
      [2900, '#fff2df'],
    ]),
    shade: {
      shadow: 'rgba(110,80,170,0.45)',
      highlight: 'rgba(255,255,255,0.8)',
      strength: 0.5,
      method: 'igor',
    },
    grain: 0.15,
    glow: 'rgba(255,240,255,0.6)',
  },
  {
    id: 'pastures',
    name: 'Pastures d’altura',
    note: 'Or d’herba seca i verd d’oliva, on pasturen les vaques.',
    ink: 'dark',
    ground: '#eef0dc',
    sky: { top: '#8fc3e8', horizon: '#fbf7e2', haze: '#eef0dc', depth: 0.4, blend: 0.6, clouds: 'rgba(255,255,245,0.9)' },
    under: bands(120, ['#c9cf86', '#b5c178', '#d8cd8c', '#a9bb72']),
    shade: {
      shadow: 'rgba(60,70,40,0.55)',
      highlight: 'rgba(255,250,210,0.7)',
      strength: 0.55,
      method: 'combined',
    },
    grain: 0.3,
  },
  {
    id: 'sobre-nuvols',
    name: 'Per damunt dels núvols',
    note: 'Un mar de núvols blancs i els cims surant al sol.',
    ink: 'dark',
    ground: '#eaf2fb',
    sky: { top: '#5aa6ec', horizon: '#ffffff', haze: '#eaf2fb', depth: 0.3, blend: 0.6, clouds: 'rgba(255,255,255,0.95)' },
    under: wash([
      [900, '#9fcf8a'],
      [1900, '#7fb57f'],
      [2400, '#d3d8b4'],
      [2900, '#ffffff'],
    ]),
    relief: {
      ramp: [
        [0, CLEAR],
        [700, CLEAR],
        [701, 'rgba(255,255,255,1)'],
        [1500, 'rgba(255,255,255,0.97)'],
        [1700, 'rgba(255,255,255,0.4)'],
        [1850, 'rgba(255,255,255,0)'],
      ],
    },
    shade: {
      shadow: 'rgba(60,90,150,0.5)',
      highlight: 'rgba(255,250,225,0.8)',
      strength: 0.55,
    },
    grain: 0.15,
    glow: 'rgba(255,255,240,0.6)',
  },
  {
    id: 'pomes-verdes',
    name: 'Pomes verdes',
    note: 'Verd poma, crema i un toc de vermell de fruita.',
    ink: 'dark',
    ground: '#f4f6e4',
    sky: { top: '#a4dcc4', horizon: '#fffbe8', haze: '#f4f6e4', depth: 0.4, blend: 0.6, clouds: 'rgba(255,255,248,0.9)' },
    under: cel(['#cde88a', '#a9d86e', '#82c25e', '#e8e3a4', '#f0a58f', '#fff8ee']),
    shade: { shadow: 'rgba(50,80,50,0.45)', highlight: 'rgba(255,255,230,0.7)', strength: 0.5 },
    grain: 0.25,
  },
  {
    id: 'matinada',
    name: 'Matinada blava',
    note: 'L’hora blava abans del primer gall.',
    ink: 'light',
    ground: '#9fb1d6',
    sky: { top: '#4a5f9e', horizon: '#f2c9c4', haze: '#a3b2d8', depth: 0.3, blend: 0.6, clouds: 'rgba(255,220,225,0.6)' },
    under: wash([
      [900, '#6f86bf'],
      [1600, '#5a6fae'],
      [2300, '#8d93cf'],
      [2900, '#f0d6e0'],
    ]),
    shade: {
      shadow: 'rgba(20,25,70,0.6)',
      highlight: 'rgba(255,215,215,0.6)',
      strength: 0.55,
      sun: 95,
    },
    grain: 0.25,
    glow: 'rgba(255,210,210,0.4)',
  },
];

export const DEFAULT_LOOK = LOOKS[0];
export const lookById = (id: string | null | undefined) =>
  LOOKS.find((l) => l.id === id) ?? DEFAULT_LOOK;

/** The paint every layer of a look needs, in style-spec form. Shared by the
 * initial style, so the first frame already wears the chosen look, and by
 * the controller, so switching never rebuilds the style. */
export function lookPaint(look: Look) {
  const p = look.photo;
  const photo = {
    'raster-saturation': p?.saturation ?? 0,
    'raster-contrast': p?.contrast ?? 0,
    'raster-brightness-min': p?.brightnessMin ?? 0,
    'raster-brightness-max': p?.brightnessMax ?? 1,
    'raster-hue-rotate': p?.hue ?? 0,
    'raster-opacity': p?.opacity ?? 1,
  };
  const ramp = (r: Ramp | undefined) => [
    'interpolate',
    ['linear'],
    ['elevation'],
    ...(r ?? solid(CLEAR)).flat(),
  ];
  const under = { 'color-relief-color': ramp(look.under), 'color-relief-opacity': 1 };
  const cliffColor = look.cliff ?? mix(look.sky.haze, '#6e5a46', 0.5);
  const cliff = {
    // The terrain lies flat at FLOOR around the territory and its walls stand
    // on a foot one metre above it (scripts/bake-walls.mjs): only the floor
    // is clear.
    'color-relief-color': ramp([
      [FLOOR, CLEAR],
      [FLOOR + 1, cliffColor],
      [4000, cliffColor],
    ]),
    'color-relief-opacity': 1,
  };
  const relief = {
    'color-relief-color': ramp(look.relief?.ramp),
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
    cliff,
    under,
    relief,
    shade,
    visible: {
      photo: !!p && !p.soft,
      soft: !!p?.soft,
      under: !!look.under,
      relief: !!look.relief,
      shade: !!s,
    },
  };
}

/** Sky and haze for the style. */
export function skyFor(look: Look) {
  const s = look.sky;
  return {
    'sky-color': s.top,
    'horizon-color': s.horizon,
    'fog-color': s.haze,
    'sky-horizon-blend': s.blend ?? 0.6,
    'horizon-fog-blend': 0.5,
    'fog-ground-blend': s.depth ?? 0.4,
  };
}
