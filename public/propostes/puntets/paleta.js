// Puntillisme — the painter's box.
// A fixed set of pure pigments and, for every kind of ground, a "recipe":
// which pigments are laid side by side, and in which proportion, in the light
// and in the shade. No dot ever carries a mixed, average colour: the mixing
// happens in the eye.

export const PIGMENTS = [
  /* 0 */ '#ffffff', // white
  /* 1 */ '#fff0bd', // cream
  /* 2 */ '#ffe736', // lemon yellow
  /* 3 */ '#ffbf12', // cadmium yellow
  /* 4 */ '#ff861a', // orange
  /* 5 */ '#f0452a', // vermilion
  /* 6 */ '#d21f52', // crimson
  /* 7 */ '#ff85ae', // rose
  /* 8 */ '#ffd0de', // pale pink
  /* 9 */ '#7446c2', // violet
  /* 10 */ '#b096ea', // lilac
  /* 11 */ '#dcd1f8', // pale lilac
  /* 12 */ '#2a3ccf', // ultramarine
  /* 13 */ '#2c70e6', // cobalt
  /* 14 */ '#25a3ee', // cerulean
  /* 15 */ '#a6d7fa', // pale blue
  /* 16 */ '#1fc2b0', // turquoise
  /* 17 */ '#0c8f6d', // viridian
  /* 18 */ '#1dba55', // emerald
  /* 19 */ '#a4de38', // yellow-green
  /* 20 */ '#0b6a48', // deep green
  /* 21 */ '#1c2c8c', // Prussian blue
  /* 22 */ '#f0a92a', // golden ochre
  /* 23 */ '#c9eea0', // pale green
  /* 24 */ '#e4f1ff', // ice
];
const W = 0, CREAM = 1, LEMON = 2, CAD = 3, ORANGE = 4, VERM = 5, CRIM = 6, ROSE = 7, PPINK = 8, VIOLET = 9, LILAC = 10,
  PLILAC = 11, ULTRA = 12, COBALT = 13, CERUL = 14, PBLUE = 15, TURQ = 16, VIRID = 17, EMER = 18, YGREEN = 19, DGREEN = 20,
  PRUSS = 21, OCHRE = 22, PGREEN = 23, ICE = 24;

// land-cover ids written by scripts/propostes/puntets/bake.mjs
export const C = { OUT: 0, MEADOW: 1, ALPINE: 2, DRY: 3, FIR: 4, WOOD: 5, ROCK: 6, SNOW: 7, WATER: 8, ROOF: 9, SCREE: 10, FIELD: 16, MIST: 40 };

// [pigment, weight, pigment, weight, …]
const R = {};
R[C.MEADOW] = {
  sun: [LEMON, 30, YGREEN, 36, EMER, 18, ORANGE, 6, CREAM, 10],
  shade: [VIRID, 30, EMER, 20, COBALT, 18, ULTRA, 10, VIOLET, 14, LILAC, 8],
};
R[C.ALPINE] = {
  sun: [LEMON, 27, YGREEN, 30, CREAM, 12, EMER, 16, ORANGE, 8, PPINK, 7],
  shade: [VIRID, 27, LILAC, 22, COBALT, 20, EMER, 16, VIOLET, 15],
};
R[C.DRY] = {
  sun: [CAD, 20, LEMON, 24, YGREEN, 27, ORANGE, 10, EMER, 12, CREAM, 7],
  shade: [VIOLET, 24, VIRID, 26, COBALT, 20, CRIM, 7, EMER, 23],
};
R[C.FIR] = {
  sun: [VIRID, 32, DGREEN, 28, EMER, 16, ULTRA, 8, YGREEN, 9, PRUSS, 3, ORANGE, 4],
  shade: [DGREEN, 28, ULTRA, 26, PRUSS, 17, VIRID, 13, VIOLET, 10, CRIM, 6],
};
R[C.WOOD] = {
  sun: [EMER, 40, YGREEN, 22, VIRID, 20, LEMON, 10, ORANGE, 8],
  shade: [VIRID, 36, DGREEN, 22, COBALT, 16, ULTRA, 10, VIOLET, 16],
};
R[C.ROCK] = {
  sun: [PLILAC, 30, CREAM, 25, PPINK, 15, PBLUE, 12, LILAC, 10, ORANGE, 8],
  shade: [LILAC, 35, VIOLET, 20, COBALT, 20, PLILAC, 15, ULTRA, 10],
};
R[C.SCREE] = {
  sun: [PLILAC, 20, CREAM, 20, YGREEN, 20, LEMON, 12, PPINK, 10, EMER, 10, LILAC, 8],
  shade: [LILAC, 30, VIRID, 20, COBALT, 20, VIOLET, 20, EMER, 10],
};
R[C.SNOW] = {
  sun: [W, 60, ICE, 15, PPINK, 10, CREAM, 15],
  shade: [PBLUE, 40, PLILAC, 30, COBALT, 10, W, 20],
};
R[C.WATER] = {
  sun: [CERUL, 34, COBALT, 30, W, 22, PBLUE, 14],
  shade: [COBALT, 40, ULTRA, 30, CERUL, 20, W, 10],
};
R[C.ROOF] = {
  sun: [VERM, 30, ORANGE, 18, CREAM, 24, W, 12, CRIM, 8, ROSE, 4, LILAC, 4],
  shade: [CRIM, 30, VIOLET, 30, ULTRA, 20, VERM, 20],
};
R[C.MIST] = {
  sun: [PBLUE, 30, PLILAC, 26, W, 18, ICE, 16, LILAC, 10],
  shade: [PLILAC, 34, PBLUE, 32, LILAC, 24, COBALT, 4, W, 6],
};
// fields: 5 kinds × 3 variants in the light, one shade recipe per kind
const FIELD_SUN = [
  // lush green
  [[EMER, 62, YGREEN, 20, VIRID, 10, LEMON, 8], [EMER, 40, VIRID, 34, YGREEN, 18, ORANGE, 4, LEMON, 4], [YGREEN, 34, EMER, 52, LEMON, 14]],
  // yellow-green
  [[YGREEN, 64, LEMON, 20, EMER, 12, CREAM, 4], [YGREEN, 48, LEMON, 34, EMER, 8, ORANGE, 5, CREAM, 5], [YGREEN, 56, PGREEN, 22, EMER, 14, LEMON, 8]],
  // gold
  [[CAD, 56, LEMON, 22, ORANGE, 14, YGREEN, 8], [LEMON, 60, CAD, 18, CREAM, 12, YGREEN, 10], [OCHRE, 46, CAD, 26, ORANGE, 14, LEMON, 8, ROSE, 6]],
  // straw
  [[CREAM, 58, LEMON, 22, CAD, 10, PPINK, 10], [CREAM, 46, W, 18, LEMON, 20, YGREEN, 10, ORANGE, 6], [LEMON, 46, CREAM, 34, PGREEN, 14, ROSE, 6]],
  // earth
  [[ORANGE, 48, OCHRE, 26, ROSE, 12, VIOLET, 6, CREAM, 8], [OCHRE, 50, VERM, 12, ORANGE, 18, LILAC, 10, CREAM, 10], [ROSE, 30, ORANGE, 34, OCHRE, 22, CREAM, 14]],
];
const FIELD_SHADE = [
  [VIRID, 35, ULTRA, 25, EMER, 25, VIOLET, 15],
  [EMER, 30, VIRID, 30, COBALT, 20, VIOLET, 20],
  [VIOLET, 30, EMER, 20, ORANGE, 20, COBALT, 20, CRIM, 10],
  [LILAC, 40, PBLUE, 20, VIOLET, 15, CAD, 15, EMER, 10],
  [VIOLET, 40, CRIM, 20, ULTRA, 20, ORANGE, 20],
];
for (let k = 0; k < 5; k++) for (let v = 0; v < 3; v++) R[C.FIELD + k * 3 + v] = { sun: FIELD_SUN[k][v], shade: FIELD_SHADE[k] };
export const RECIPES = R;

// little accents: wild flowers in the grass (they ignore the light)
export const FLOWERS = [W, 30, ROSE, 18, LEMON, 16, VIOLET, 12, PPINK, 12, VERM, 6, CAD, 6];
// what distance does to colour: a far dot is, more and more often, one of these
export const HAZE = [PBLUE, 40, PLILAC, 26, ICE, 18, LILAC, 10, PPINK, 6];

// sky recipes
export const SKY = {
  zenith: [COBALT, 46, CERUL, 32, ULTRA, 10, PBLUE, 7, VIOLET, 5],
  mid: [CERUL, 46, COBALT, 24, PBLUE, 22, W, 4, LILAC, 4],
  low: [PBLUE, 40, W, 18, CREAM, 14, PPINK, 10, CERUL, 18],
  cloudTop: [W, 72, CREAM, 18, PPINK, 6, ICE, 4],
  cloudMid: [W, 38, PLILAC, 24, CREAM, 14, PPINK, 14, PBLUE, 10],
  cloudLow: [LILAC, 34, PBLUE, 30, PLILAC, 20, VIOLET, 8, COBALT, 8],
  glow: [LEMON, 30, CREAM, 30, W, 20, CAD, 12, PPINK, 8],
  sun: [W, 50, LEMON, 40, CAD, 10],
  // far ranges, from the farthest (0) to the nearest (3): light flank, shaded flank
  ridgeLight: [
    [PLILAC, 30, PPINK, 22, CREAM, 18, PBLUE, 20, W, 10],
    [PLILAC, 34, PBLUE, 30, PPINK, 20, CREAM, 8, W, 8],
    [PLILAC, 32, PBLUE, 30, LILAC, 16, PPINK, 16, W, 6],
    [LILAC, 24, PBLUE, 26, PLILAC, 22, PPINK, 14, PGREEN, 14],
  ],
  ridgeShade: [
    [PBLUE, 44, PLILAC, 36, LILAC, 12, W, 8],
    [PBLUE, 38, LILAC, 36, PLILAC, 16, COBALT, 10],
    [LILAC, 40, PBLUE, 30, COBALT, 16, PLILAC, 14],
    [LILAC, 38, COBALT, 26, PBLUE, 18, VIOLET, 12, TURQ, 6],
  ],
  mist: [PBLUE, 34, PLILAC, 28, ICE, 16, W, 10, LILAC, 9, CERUL, 3],
  deep: [PBLUE, 36, LILAC, 22, PLILAC, 24, COBALT, 7, W, 11],
};

/**
 * pick a pigment from a recipe with a uniform random number r in [0,1).
 * pow > 1 favours the dominant pigments: broad dabs seen from afar carry the main hues,
 * the small accents arrive with the finer dots.
 */
export function pick(recipe, r, pow = 1) {
  let tot = 0;
  for (let i = 1; i < recipe.length; i += 2) tot += pow === 1 ? recipe[i] : Math.pow(recipe[i], pow);
  let t = r * tot;
  for (let i = 0; i < recipe.length; i += 2) { t -= pow === 1 ? recipe[i + 1] : Math.pow(recipe[i + 1], pow); if (t < 0) return recipe[i]; }
  return recipe[recipe.length - 2];
}

export const rgb = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
/** the colour a recipe gives from afar (used only for the ground tone under the dots) */
export function average(recipe) {
  let tot = 0; const o = [0, 0, 0];
  for (let i = 0; i < recipe.length; i += 2) { const c = rgb(PIGMENTS[recipe[i]]), w = recipe[i + 1]; tot += w; o[0] += c[0] * w; o[1] += c[1] * w; o[2] += c[2] * w; }
  return o.map((v) => v / tot);
}

// geometry shared by the worker and the page
export const GEO = {
  W1: 1280, H1: 1024, // z11 mosaic
  M: 56.44, // metres per z11 pixel at 42.45° N
  X0: 1032, Y0: 755, Z: 11,
  EXAG: 1.8,
  E: 40000, // world x,z are stored as u16 over [-E, E]
  YMAX: 8000, // world y as u16 over [0, YMAX]
  D0: 560, // diameter in metres of a level-0 dot; level L is D0 / 2^L
  MIST_Y: 780, // metres: the level of the sea of mist around the valley
  APRON: 104, // z11 pixels of ground invented outside the outline (≈ 5.9 km)
  SUN_AZ: 170, SUN_EL: 40, // degrees; compass azimuth
};
