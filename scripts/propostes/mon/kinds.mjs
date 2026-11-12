// The sprite kinds, in the order their ids are written to things.bin (the atlas uses the same names).
export const KINDS = [
  ...[0, 1, 2].flatMap((c) => [0, 1, 2, 3, 4, 5].map((v) => `m${c}${v}`)),
  'hill0', 'hill1', 'hill2', 'hill3',
  'fir0', 'fir1', 'fir2', 'leaf0', 'leaf1', 'poplar0', 'poplar1', 'bush', 'rock0', 'rock1',
  'hamlet0', 'hamlet1', 'hamlet2', 'village0', 'village1', 'village2', 'town0', 'town1', 'puigcerda', 'chapel',
  'cows0', 'cows1', 'sheep0', 'sheep1', 'hay0', 'hay1', 'sign',
  'mist0', 'mist1',
];
export const kindId = (name) => { const i = KINDS.indexOf(name); if (i < 0) throw new Error('unknown kind ' + name); return i; };
