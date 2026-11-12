// Every sprite of the map, drawn by hand as tiny pixel bitmaps.
// Each character is a palette key from palette.js ('.' = nothing).
// Light comes from the top-left; outlines are the dark wood brown 'm'.
import { INDEX } from '../../../public/propostes/pixel/palette.js';

// turn rows of palette keys into { w, h, px: Uint8Array of palette indices }
export function sprite(rows, remap) {
  const h = rows.length, w = Math.max(...rows.map((r) => r.length));
  const px = new Uint8Array(w * h);
  rows.forEach((row, y) => { for (let x = 0; x < row.length; x++) { let k = row[x]; if (k === '.' || k === ' ') continue; if (remap && remap[k]) k = remap[k]; const i = INDEX[k]; if (!i) throw new Error('unknown colour key ' + k); px[y * w + x] = i; } });
  return { w, h, px };
}

// ---- firs: L light dab, M body, D shade, O deep edge, T trunk ----
const FIRS = [
  ['...L...', '..LMD..', '..LMD..', '.LMMDD.', '.LMMDO.', 'LLMMDDO', '.LMMDO.', 'LLMMDDO', 'LMMMDDO', '.OOTOO.'],
  ['..L..', '.LMD.', '.LMD.', 'LMMDO', '.LMD.', 'LMMDO', '.OTO.'],
  ['...L...', '..LMD..', '.LLMDD.', '..LMD..', '.LMMDD.', 'LLMMDDO', '.OMMDO.', '..OTO..'],
  ['..L..', '..M..', '.LMD.', '.LMD.', 'LMMDO', '.LMD.', 'LMMDO', '.OTO.'],
  ['.L.', 'LMD', '.M.', 'LMD', 'LMO', '.T.'],
];
const FIR_TONES = [
  { L: 'f', M: 'g', D: 'h', O: 'h', T: 'h' }, // shady slope
  { L: 'e', M: 'f', D: 'g', O: 'h', T: 'h' }, // ordinary
  { L: 'd', M: 'e', D: 'f', O: 'g', T: 'g' }, // sunny slope
];
export const firs = FIR_TONES.map((tone) => FIRS.map((rows) => sprite(rows, tone)));

// ---- broadleaf trees of the plain and the river banks ----
export const trees = [
  sprite(['..bcc..', '.bbccd.', 'bbccddd', 'bccddde', '.cddee.', '..eme..']),
  sprite(['.bc..', 'bccd.', 'bcdde', '.dee.', '..m..']),
  sprite(['.bcc.', 'bccdd', 'ccdde', '.dee.', '..m..']),
  sprite(['bc.', 'cde', '.e.']),
];

// ---- houses: red roofs, cream walls ----
export const houses = [
  sprite(['.RRRRR.', 'mrrrrRm', 'mrrrrRm', 'mRRRRRm', 'mCCmCym', 'mCnCCym', '.mmmmm.']),
  sprite(['.RRRRRRR.', 'mrrrrrrRm', 'mrrrrrrRm', 'mRRRRRRRm', 'mCmCCmCym', 'mCCCnCCym', '.mmmmmmm.']),
  sprite(['...R...', '..RrR..', '.RrrRR.', 'mrrrRRm', 'mRRRRRm', 'mCmCmym', 'mCCnCym', '.mmmmm.']),
  sprite(['.RRRR.', 'mrrrRm', 'mRRRRm', 'mCmCym', 'mCnCym', '.mmmm.']),
  sprite(['.RRR.', 'mrrRm', 'mRRRm', 'mCnym', '.mmm.']), // hut
];
// a few roofs are slate, as in the upper valley
export const slateHouses = [
  sprite(['.44444.', 'm33334m', 'm33334m', 'm44444m', 'mCCmCym', 'mCnCCym', '.mmmmm.']),
  sprite(['.4444.', 'm3334m', 'm4444m', 'mCmCym', 'mCnCym', '.mmmm.']),
];
export const barn = sprite(['.mmmmm.', 'mkkkknm', 'mnnnnnm', 'myymyym', 'myymyym', '.mmmmm.']);
export const church = sprite([
  '..m........',
  '.mRm.......',
  '.mrm.......',
  'mrrRm......',
  'mCCym......',
  'mCmym......',
  'mCCym......',
  'mCCyRRRRRR.',
  'mCCmrrrrrRm',
  'mCCmrrrrrRm',
  'mCCmRRRRRRm',
  'mCmmCmCmCym',
  'mCCmCCnCCym',
  '.mmmmmmmmm.',
]);
// the bell tower of the capital
export const tower = sprite([
  '..m..',
  '.mRm.',
  'mrrRm',
  'mRRRm',
  'mCCym',
  'mCmym',
  'mCCym',
  'mCCym',
  'mCmym',
  'mCCym',
  'mCCym',
  'mCnym',
  '.mmm.',
]);

// ---- animals, two frames each (grazing: head up / head down) ----
export const sheep = [sprite(['WWWm', 'WWs.', 'm.m.']), sprite(['WWW.', 'WWsm', 'm.m.'])];
export const cowBrown = [sprite(['nnCnnm', 'nCCnk.', 'm..m..']), sprite(['nnCnn.', 'nCCnkm', 'm..m..'])];
export const cowWhite = [sprite(['CCnCCm', 'CnnCy.', 'm..m..']), sprite(['CCnCC.', 'CnnCym', 'm..m..'])];

// ---- hay ----
export const haystack = sprite(['..y..', '.yyo.', '.yook', 'yyook', '.kkk.']);
export const bale = sprite(['yyo', 'yok']);

// ---- rocks ----
export const boulders = [sprite(['.12.', '1223', '.34.']), sprite(['12', '34']), sprite(['.1.', '123', '.4.'])];

// ---- chimney smoke, two frames ----
export const smoke = [sprite(['..W', '...', 'W..', 'W..']), sprite(['.W.', '.WW', '...', 'W..'])];

// ---- a little boat for the lake ----
export const boat = [sprite(['.C.', 'mnm']), sprite(['.C.', 'mnm'])];

// ---- things that drift over the valley (drawn by the viewer) ----
const BALLOON = [
  '...mmmmm...',
  '..mrCrCrm..',
  '.mrrCrCrRm.',
  'mrrCCrCCrRm',
  'mrrCCrCCrRm',
  'mrrCCrCCrRm',
  'mrrCCrCCrRm',
  '.mrCCrCCRm.',
  '.mrrCrCrRm.',
  '..mrCrCRm..',
  '...mrCRm...',
  '....mmm....',
  '....m.m....',
  '....nnn....',
  '....nkn....',
  '....mmm....',
];
export const balloons = [sprite(BALLOON), sprite(BALLOON, { r: 'v', R: 'w', C: 'y' })];
export const balloonShadow = sprite(['.5.5.5.', '5555555', '.5.5.5.']);
// a small flight of birds, wings up / wings down
const flight = (up) => { const rows = Array.from({ length: 6 }, () => Array(15).fill('.')); for (const [x, y] of [[6, 0], [3, 2], [9, 2], [0, 4], [12, 4]]) { if (up) { rows[y][x] = 'm'; rows[y][x + 2] = 'm'; rows[y + 1][x + 1] = 'm'; } else { rows[y][x + 1] = 'm'; rows[y + 1][x] = 'm'; rows[y + 1][x + 2] = 'm'; } } return sprite(rows.map((r) => r.join(''))); };
export const birds = [flight(true), flight(false)];
