// The twelve plates: words, palettes and the hand-composed foreground vignette of each month.
import * as A from './art.js';

const { ground, yAt, scatter, rng } = A;
const W = 540, H = 470;

export const TEXT = [
  { proverb: 'Al gener, tanca la porta i encén el braser.', caption: 'Trineus a Llívia, sota el Puigmal', accent: '#a8322a' },
  { proverb: 'Febrer el curt, brau i tossut.', caption: "Patinant a l'estany de Puigcerdà", accent: '#2f5d8a' },
  { proverb: 'Març, marçot, mata la vella a la vora del foc i la jove si pot.', caption: 'Llaurant la plana sota el Cadí nevat', accent: '#7a5a2a' },
  { proverb: "A l'abril, cada gota en val mil.", caption: 'Fruiters florits vora el Segre', accent: '#b2476a' },
  { proverb: 'Al maig, cada dia un raig.', caption: 'Les vaques pugen entre roselles', accent: '#b8352a' },
  { proverb: 'Pel juny, la falç al puny.', caption: 'Revetlla de Sant Joan i dall dels prats', accent: '#c25a20' },
  { proverb: 'Pel juliol, ni dona ni caragol.', caption: 'Pastors als estanys de Malniu', accent: '#2f6b4f' },
  { proverb: "L'aigua d'agost, safrà, mel i most.", caption: 'Garbes al camp i festa major a Das', accent: '#b07a1a' },
  { proverb: "Setembre, o eixuga les fonts o s'emporta els ponts.", caption: 'La transhumància baixa per la carrerada', accent: '#6a5a8a' },
  { proverb: "Octubre, octubret, s'enduu la calor i ens porta el fred.", caption: 'Pollancres daurats i boletaires', accent: '#b5651d' },
  { proverb: 'Per Sant Martí, la neu al pi; per Sant Andreu, la neu al peu.', caption: 'Fira de cavalls a Puigcerdà', accent: '#7a3b2a' },
  { proverb: 'Per Nadal, cada ovella al seu corral.', caption: 'Nit de Nadal sobre Bellver', accent: '#2a3f7a' },
];

// --------------------------------------------------------------------------- palettes
// tones: meadow, meadow-shade, forest, forest-shade, rock, rock-shade, snow, snow-shade
const P = [
  { sky: ['#86acd8', '#c9d9ea', '#f6e6cf'], haze: '#dfe5ef', tones: ['#f3eee4', '#c6cde2', '#56756c', '#415a63', '#cdc2b8', '#9b97ad', '#fbf7ef', '#c2cce6'], ink: '#4c5a74', fields: ['#f6f3ec', '#eef0f3', '#f2eee7'], snowTrees: '#f6f4ef' },
  { sky: ['#5f97d6', '#b9d2ec', '#f4ead8'], haze: '#d8e2ee', tones: ['#eef0ea', '#bfcbe2', '#4a6e60', '#3a5660', '#cdbfb2', '#9a94ad', '#fbf8f1', '#bccae6'], ink: '#46597a', fields: ['#f3f2ee', '#e9eef3', '#f5f1ea'], snowTrees: '#f6f4ef' },
  { sky: ['#5b97d8', '#a8cbe9', '#f2e9d2'], haze: '#d4e0e6', tones: ['#c7bd7b', '#a39b78', '#3f6a52', '#2f5150', '#cbb8a1', '#9a8ba2', '#fbf6ec', '#bdc9e6'], ink: '#4f5a48', fields: ['#bdb26f', '#a8885c', '#cfc88a'] },
  { sky: ['#4d93e0', '#a3cdf0', '#f4f0d8'], haze: '#cfe0e8', tones: ['#b4d468', '#86ad62', '#3b7552', '#2c5a4f', '#cdbaa4', '#9a8ca6', '#fbf7f0', '#c0cce8'], ink: '#3f5a3c', fields: ['#c6de76', '#98c25c', '#e0d872'] },
  { sky: ['#418fe0', '#9ccbf2', '#f3f2da'], haze: '#cde0e6', tones: ['#a6d05e', '#79a65c', '#367050', '#285a4d', '#cbb9a3', '#998ba6', '#fbf8f1', '#c0cde9'], ink: '#3a5838', fields: ['#bddc68', '#8ec058', '#e8d468'] },
  { sky: ['#4e5fa8', '#d98c8a', '#ffd79a'], haze: '#e9b9a3', tones: ['#c4c36a', '#8e8a78', '#4b6a4a', '#384c52', '#e5ad8c', '#9c7f99', '#ffdcc6', '#b9a6cc'], ink: '#4d3d52', fields: ['#d8c878', '#aab466', '#c9a660'] },
  { sky: ['#3f8fe0', '#98c9f2', '#eef4dc'], haze: '#cde2e4', tones: ['#9ccb58', '#6f9f5c', '#2f6b4f', '#245446', '#cfbea6', '#9a8ea8', '#fbf8f0', '#c2cee8'], ink: '#35553a', fields: ['#bcd66a', '#88bd58', '#dccf70'] },
  { sky: ['#4a95e0', '#a6d0f0', '#f8efcf'], haze: '#d8e2da', tones: ['#a9c45e', '#7f9e5e', '#3c6e4c', '#2b5448', '#d2bea2', '#9c8ea4', '#fbf8f0', '#c2cce6'], ink: '#4f5a36', fields: ['#e8cf72', '#d6b45a', '#acc062'] },
  { sky: ['#5a98d8', '#acd0ee', '#f6ead0'], haze: '#d9e0de', tones: ['#b6be62', '#8b9862', '#3c684c', '#2c4f48', '#cdb9a1', '#998aa3', '#fbf8f0', '#c2cce6'], ink: '#4a5638', fields: ['#d0c172', '#a8b862', '#bc9c5c'] },
  { sky: ['#6a9bd2', '#b6cfe6', '#f8e2c0'], haze: '#e2dccf', tones: ['#c9ae62', '#9e8a62', '#3d6148', '#2e4945', '#cdb59f', '#9a87a0', '#fbf6ec', '#c0c8e2'], ink: '#5a4a32', fields: ['#bd985a', '#dab96a', '#a8a262'] },
  { sky: ['#7d9cc4', '#bfcde0', '#efe2cd'], haze: '#dcdcdc', tones: ['#a99d6c', '#857e72', '#3c5a4a', '#2f4544', '#c4b4a4', '#928aa0', '#f8f5ee', '#bcc5df'], ink: '#4f4a44', fields: ['#9c8c62', '#b8a87a', '#8c8c60'] },
  { sky: ['#101a40', '#26386c', '#4a5b92'], haze: '#3a4b80', tones: ['#aab5da', '#7a86b6', '#34466a', '#2a3a5c', '#8a8db2', '#5f6290', '#b9c4e6', '#7f8bbf'], ink: '#1b2444', fields: ['#b4bee0', '#a9b4da', '#bac3e2'], snowTrees: '#c9d2ee' },
];
export function palette(m) { return P[m]; }

// --------------------------------------------------------------------------- helpers
const snowC = '#fbf8f2', snowS = '#cdd5ea';
function fgLine(pts) { return pts; }
const tufts = (top, x0, x1, n, c, seed, h) => A.grassTufts(x0, x1, (x) => yAt(top, x) + 6, n, c, seed, h);

// Each composer returns { sky, mid, front, top, skip } — sky: drawn behind the landscape; mid: after the
// landscape but before the generic villages; front: the vignette; top: polyline of the main foreground
// (labels below it are hidden); skip: place names drawn by hand in the vignette.
export const COMPOSE = [
  // GENER — snowy Llívia, sledges and smoking chimneys, the Puigmal behind
  (S, pal) => {
    const top = fgLine([[-10, 372], [80, 366], [170, 382], [260, 404], [360, 414], [450, 404], [550, 396]]);
    const mid = [[-10, 336], [120, 330], [230, 334], [330, 342], [440, 338], [550, 344]];
    let sky = A.cumulus(110, 120, 0.9, { seed: 3, rows: 3, top: '#fffaf2', under: '#d4d6ea' }) + A.cloud(430, 92, 0.7, { top: '#fff8ee', under: '#d8d8ea' }) + A.sun(470, 150, 14, { color: '#ffe9b0' });
    let front = '';
    front += ground(mid, '#eef0f2', { seed: 5 });
    // Llívia: houses around the church on its low hill
    const vx = 278, vy = 352;
    front += A.church(vx + 6, vy - 6, 0.95, { snow: snowC, tower: 36, spire: 6, wall: '#e6d3ae' });
    const hs = [[-70, 4, 0.8, 0], [-48, -4, 0.9, 1], [-24, 6, 1, 0], [40, -2, 0.85, 1], [64, 6, 1, 0], [92, 2, 0.8, 1], [-96, 8, 0.75, 1], [118, 8, 0.72, 0]];
    for (const [dx, dy, s, fl] of hs) front += A.house(vx + dx, vy + dy, s, { snow: snowC, smoke: true, flip: !!fl, balcony: s > 0.9, smokeColor: '#f2efea' });
    front += A.fir(vx - 128, vy + 10, 0.9, { snow: snowC, color: '#3f6258', light: '#5d8174' }) + A.fir(vx + 146, vy + 12, 1, { snow: snowC, color: '#3f6258', light: '#5d8174' });
    front += ground(top, snowC, { seed: 7 });
    front += A.ground(top.map(([x, y]) => [x, y + 26]), '#e3e7ef', { seed: 8, op: 0.7 });
    // sledging slope: tracks
    front += `<path d="M60,392 Q170,410 300,440" stroke="#c9d1e6" stroke-width="2" fill="none"/><path d="M66,398 Q176,416 306,446" stroke="#c9d1e6" stroke-width="2" fill="none"/>`;
    front += A.fir(20, 400, 1.6, { snow: snowC, color: '#35594f', light: '#557a6c' }) + A.fir(48, 384, 1.25, { snow: snowC, color: '#35594f', light: '#557a6c' }) + A.fir(510, 420, 1.5, { snow: snowC, color: '#35594f', light: '#557a6c', flip: true });
    front += A.fence(380, 470, (x) => yAt(top, x) + 10, 12, '#8a6a52');
    // snowman
    front += `<g transform="translate(420,440)"><ellipse cx="0" cy="0" rx="14" ry="3" fill="#cfd6ea"/><circle cx="0" cy="-10" r="11" fill="#fdfbf6" stroke="#9aa6c6" stroke-width="0.6"/><circle cx="0" cy="-27" r="8" fill="#fdfbf6" stroke="#9aa6c6" stroke-width="0.6"/><path d="M0,-27 l7,1.5 l-7,1.2Z" fill="#e8823a"/><circle cx="-2.6" cy="-29.5" r="0.9" fill="#3a2a22"/><circle cx="2.6" cy="-29.5" r="0.9" fill="#3a2a22"/><path d="M-6,-33 Q-5,-40 1,-39.5 Q6,-39 6.4,-33.6Z M-1,-39 Q-9,-42 -11,-35 Q-7,-36 -4.6,-36.4Z" fill="#c2392b"/><path d="M-8,-20 Q0,-17 8,-20 L8,-17.6 Q0,-15 -8,-17.6Z" fill="#3f6aa8"/><path d="M-10,-12 L-20,-20 M10,-12 L19,-19" stroke="#6b4129" stroke-width="1.1"/></g>`;
    // children: one sledging down, one pulling a sledge, one throwing snow
    front += A.sledge(226, 428, 1.5, { color: '#c2392b' }) + A.person(222, 424, 1.15, { pose: 'skate', arms: [100, 100], coat: '#3f6aa8', hat: 'wool', wool: '#c2392b', scarf: '#f0c03a', child: true, legs: '#4a3a33' });
    front += A.person(132, 404, 1.25, { pose: 'walk', coat: '#c2392b', hat: 'wool', wool: '#2f6b4f', scarf: '#f3ead6', child: true, flip: true, arms: [20, 70] }) + A.sledge(104, 408, 1.2, { color: '#e2b33f', flip: true }) + `<path d="M116,392 L140,388" stroke="#6b4129" stroke-width="0.7"/>`;
    front += A.person(338, 446, 1.35, { pose: 'wave', coat: '#2f6b4f', hat: 'wool', wool: '#e2b33f', scarf: '#c2392b', child: true, flip: true });
    front += A.dog(372, 450, 1.3, { color: '#4a423d', light: '#d8cfc2' });
    front += A.person(470, 452, 1.45, { pose: 'hold', coat: '#7a4e33', hat: 'beret', skirt: false, legs: '#3e3a48', item: 'stick', flip: true });
    front += A.bird(170, 150, 1.2) + A.bird(186, 140, 0.9) + A.bird(200, 152, 1);
    return { sky, front, top: mid, skip: ['Llívia'], labels: [{ n: 'Llívia', x: 278, y: 286 }] };
  },
  // FEBRER — the frozen Estany de Puigcerdà with skaters, the town and the Tosa d'Alp behind
  (S, pal) => {
    const bank = [[-10, 352], [100, 346], [220, 350], [340, 344], [450, 350], [550, 346]];
    let sky = A.cumulus(120, 132, 0.85, { seed: 9, rows: 3, top: '#fffaf2', under: '#cfd4ea' }) + A.cloud(470, 84, 0.6, { top: '#fffaf2', under: '#d3d6ea' }) + A.sun(70, 70, 13, { color: '#fff0c0' });
    let front = '';
    // town on the far shore: houses + the tall bell tower
    front += ground([[-10, 338], [80, 330], [200, 322], [300, 330], [400, 336], [550, 340]], '#e9ece9', { seed: 2 });
    const tx = 205, ty = 336;
    const hs = [[-150, 6, 0.8], [-126, 2, 0.9], [-100, 0, 1], [-74, -4, 1.05], [-46, -6, 1.1], [-20, -8, 1], [24, -6, 1.1], [52, -2, 1], [80, 0, 0.95], [108, 4, 0.9], [138, 6, 0.85], [170, 8, 0.8]];
    hs.forEach(([dx, dy, s], i) => { if (i === 6) return; front += A.house(tx + dx, ty + dy, s, { snow: snowC, smoke: i % 3 === 0, flip: i % 2 === 1, balcony: i % 4 === 1, w: 16 + (i % 3) * 3, h: 14 + (i % 2) * 5 }); });
    front += A.bigTower(tx + 4, ty - 2, 1.1, { snow: snowC });
    // bare trees around the lake
    for (const [x, s] of [[30, 1.2], [70, 1], [380, 1.1], [420, 1.3], [470, 1], [515, 1.2]]) front += A.poplar(x, 352, s, { bare: true });
    // the lake: ice
    front += `<path d="${A.smooth(A.wobble([[-20, 362], [120, 352], [270, 356], [420, 350], [560, 360], [560, 430], [400, 440], [250, 446], [80, 440], [-20, 432]], 2, 4))}" fill="#c9dcec" stroke="#9fb7d4" stroke-width="1.2"/>`;
    front += `<path d="${A.smooth(A.wobble([[40, 372], [200, 366], [380, 368], [520, 374], [470, 400], [280, 408], [90, 400]], 2, 6))}" fill="#e3eef7" opacity="0.8"/>`;
    // skate scratches
    front += `<g stroke="#f7fbff" stroke-width="0.9" fill="none" opacity="0.9"><path d="M80,410 q60,-20 120,0 t120,-4"/><path d="M150,392 q50,14 100,-2 q40,-12 80,6"/><path d="M300,420 q40,-12 90,0 q30,8 60,-6"/><ellipse cx="370" cy="396" rx="40" ry="9"/></g>`;
    front += `<g fill="#b0c6dd" opacity="0.7"><ellipse cx="195" cy="432" rx="16" ry="2.5"/><ellipse cx="320" cy="430" rx="14" ry="2"/><ellipse cx="420" cy="424" rx="12" ry="2"/></g>`;
    // skaters
    front += A.person(190, 430, 1.55, { pose: 'skate', coat: '#c2392b', skirt: '#2f5d8a', hat: 'wool', wool: '#f3ead6', scarf: '#f0c03a', legs: '#3a3240' });
    front += A.person(222, 426, 1.5, { pose: 'skate', coat: '#2f5d8a', hat: 'beret', scarf: '#c2392b', flip: false, arms: [110, 40] });
    front += A.person(318, 428, 1.25, { pose: 'skate', coat: '#e2b33f', hat: 'wool', wool: '#c2392b', child: true, flip: true, arms: [100, 100] });
    front += A.person(345, 430, 1.25, { pose: 'skate', coat: '#2f6b4f', hat: 'wool', wool: '#3f6aa8', child: true, flip: true, arms: [100, 100] });
    front += A.person(418, 422, 1.3, { pose: 'skate', coat: '#7a4e33', skirt: '#a8322a', hat: 'kerchief', kerchief: '#e2b33f', flip: true });
    front += A.person(108, 422, 1.1, { pose: 'skate', coat: '#6a5a8a', hat: 'wool', wool: '#f0c03a', child: true, arms: [150, 150] });
    // near snowy bank with a bench and a brazier seller
    const near = [[-10, 448], [120, 452], [260, 462], [400, 456], [550, 448]];
    front += ground(near, snowC, { seed: 12 });
    front += `<g transform="translate(470,452)"><rect x="-14" y="-8" width="28" height="2.4" fill="#8a5a3a"/><path d="M-12,-6 v6 M12,-6 v6" stroke="#6b4129" stroke-width="1.4"/><rect x="-14" y="-15" width="28" height="2" fill="#8a5a3a"/></g>`;
    front += `<g transform="translate(60,460)"><path d="M-6,0 l2,-10 h8 l2,10Z" fill="#5a4a44"/><ellipse cx="0" cy="-10" rx="7" ry="2" fill="#3a2e2a"/><circle cx="-2" cy="-11" r="1.4" fill="#e8823a"/><circle cx="2" cy="-11.4" r="1.3" fill="#f0a040"/>${A.smoke(0, -14, 0.7, { color: '#ece6e0' })}</g>`;
    front += A.person(80, 462, 1.5, { pose: 'hold', coat: '#8a5a3a', hat: 'barretina', legs: '#3e3a48', flip: true });
    return { sky, front, top: bank, skip: ['Puigcerdà'], labels: [{ n: 'Puigcerdà', x: 150, y: 300 }] };
  },
  // MARÇ — ploughing the plain, the Cadí wall still white
  (S, pal) => {
    const top = [[-10, 340], [120, 346], [260, 352], [400, 350], [550, 342]];
    let sky = A.cumulus(430, 150, 0.75, { seed: 13, rows: 3 }) + A.cloud(130, 110, 0.85, {}) + A.cloud(300, 70, 0.55, {});
    let front = '';
    // farmhouse with smoke at left
    front += ground([[-10, 334], [120, 330], [260, 338], [550, 336]], '#a9b46a', { seed: 3 });
    front += A.house(70, 336, 1.5, { balcony: true, smoke: true, w: 22, h: 15, rh: 11 }) + A.barn(118, 338, 1.1, {});
    front += A.roundTree(30, 338, 1.3, { color: '#8a7a5a', light: '#a99a6a' }) + A.roundTree(162, 340, 1.1, { color: '#7d8a55', light: '#a5b26a' });
    // ploughed field: furrows converging
    front += ground(top, '#a0794e', { seed: 9 });
    let furrows = '';
    for (let i = -12; i <= 24; i++) {
      const xb = 270 + i * 34, xt = 270 + i * 13;
      furrows += `M${xt},${yAt(top, xt) + 3} Q${(xt + xb) / 2 + 6},${(yAt(top, xt) + 470) / 2} ${xb},476 `;
    }
    front += `<path d="${furrows}" stroke="#7d5a3a" stroke-width="2.2" fill="none" opacity="0.8"/>`;
    // un-ploughed strip (stubble, pale) on the right
    front += `<path d="${A.smooth(A.wobble([[330, 352], [550, 342], [560, 480], [440, 480], [380, 420]], 2, 3))}" fill="#c9b67a"/>`;
    front += A.grassTufts(340, 540, (x) => 360 + (x - 340) * 0.5, 40, '#a39258', 5, 4);
    // snow patch and bare tree
    front += `<path d="M430,470 q30,-14 70,-10 q30,6 50,0 v12 h-120Z" fill="${snowC}" opacity="0.95"/>`;
    front += A.poplar(500, 420, 1.6, { bare: true }) + A.poplar(526, 432, 1.3, { bare: true });
    // the plough team
    front += A.plough(250, 440, 1.6, { coat: '#6f7f5a' });
    // birds following the plough
    front += A.bird(200, 400, 1.3, '#3a3a3a') + A.bird(176, 388, 1.1, '#3a3a3a') + A.bird(214, 380, 0.9, '#3a3a3a');
    front += `<g fill="#f2efe8"><path d="M150,430 q4,-6 8,0 q-4,2 -8,0Z"/><path d="M128,446 q4,-6 8,0 q-4,2 -8,0Z"/></g>`;
    // a child scattering seed with a basket
    front += A.person(430, 412, 1.35, { pose: 'carry', coat: '#c2392b', skirt: '#4c4a5e', hat: 'kerchief', kerchief: '#e2b33f', item: 'basket', basketFill: '#e2c46a', flip: true });
    return { sky, front, top: [[-10, 330], [550, 330]], skip: ['Bolvir'] };
  },
  // ABRIL — fruit trees in blossom by the Segre
  (S, pal) => {
    const top = [[-10, 300], [110, 296], [220, 302], [330, 304], [440, 298], [550, 300]];
    let sky = A.cumulus(110, 120, 0.95, { seed: 21, rows: 4 }) + A.cumulus(440, 104, 0.7, { seed: 22, rows: 3 }) + A.bird(300, 110, 1);
    let front = ground(top, '#a8cf62', { seed: 4 });
    // rows of fruit trees on the far bank
    for (let i = 0; i < 9; i++) front += A.roundTree(250 + i * 34, 312 + (i % 2) * 3, 0.9, { blossom: i % 2 ? '#f6c6d4' : '#fbeaf0', seed: i + 1, color: '#6f9a52', light: '#9dc069' });
    // the river: from the right-middle meandering to the bottom-left
    const river = [[560, 318], [440, 324], [330, 332], [250, 346], [210, 366], [230, 392], [200, 424], [120, 452], [40, 470], [-20, 480]];
    const bankR = river.map(([x, y], i) => [x + 6 + i * 4.5, y + 4 + i * 1.5]);
    front += `<path d="${A.smooth([...river, ...bankR.reverse()], true, 0.4)}" fill="#6fa6d6"/>`;
    front += `<path d="${A.smooth(river.slice(1, 8).map(([x, y], i) => [x + 3 + i * 2, y + 2]), false)}" stroke="#d6ecf8" stroke-width="1.4" fill="none" opacity="0.9"/>`;
    // near meadow (left bank) and (right bank)
    const nearL = [[-10, 372], [60, 366], [150, 372], [196, 384], [190, 420], [120, 448], [40, 466], [-10, 470]];
    front += `<path d="${A.smooth(nearL)}" fill="#9ccb58"/>`;
    const nearR = [[268, 362], [360, 352], [460, 348], [560, 352], [560, 480], [150, 480], [210, 450], [250, 410], [262, 384]];
    front += `<path d="${A.smooth(A.wobble(nearR, 1.5, 3))}" fill="#a6d05e"/>`;
    // big blossoming trees in the foreground
    front += A.roundTree(70, 380, 2.4, { blossom: '#f7c7d6', seed: 31, color: '#5f8f4c', light: '#8fbc62' }) + A.roundTree(150, 386, 1.8, { blossom: '#fff0f4', seed: 32, color: '#5f8f4c', light: '#8fbc62' });
    front += A.roundTree(440, 372, 2.6, { blossom: '#fbe6ee', seed: 33, color: '#5f8f4c', light: '#8fbc62' }) + A.roundTree(510, 392, 2, { blossom: '#f4b8cb', seed: 34, color: '#5f8f4c', light: '#8fbc62' });
    front += A.poplar(300, 362, 1.4, { color: '#86b85a', light: '#b5d877' }) + A.poplar(330, 358, 1.2, { color: '#86b85a', light: '#b5d877' });
    // petals drifting
    const r = rng(41); let petals = '';
    for (let i = 0; i < 40; i++) petals += `<ellipse cx="${(r() * 540).toFixed(1)}" cy="${(320 + r() * 150).toFixed(1)}" rx="1.4" ry="0.8" fill="${r() < 0.5 ? '#fbd5e0' : '#fff6f8'}" transform="rotate(${(r() * 180).toFixed(0)} 0 0)"/>`;
    // ewes and lambs, a woman with a basket, a boy fishing
    front += A.sheep(380, 430, 1.6, {}) + A.sheep(410, 444, 1.1, { flip: true }) + A.sheep(470, 450, 1.5, { flip: true }) + A.sheep(350, 452, 1, {});
    front += A.person(300, 444, 1.6, { pose: 'carry', coat: '#3f6aa8', skirt: '#b2476a', apron: '#f3ead6', hat: 'kerchief', kerchief: '#f3ead6', item: 'basket', basketFill: '#fbe6ee' });
    front += A.person(170, 412, 1.3, { pose: 'reach', coat: '#e2b33f', hat: 'straw', child: true, flip: true }) + `<path d="M158,392 Q190,370 214,400" stroke="#6b4129" stroke-width="0.7" fill="none"/><path d="M214,400 v12" stroke="#f4f4f4" stroke-width="0.4"/>`;
    front += A.flowers(scatter(40, 0, 540, (x) => (x < 200 ? 440 : 420), 50, 43), '#f6e27a', 1.3, null) + A.flowers(scatter(30, 260, 540, () => 400, 70, 44), '#fff6e8', 1.2);
    front += petals;
    return { sky, front, top, skip: ['All'] };
  },
  // MAIG — poppies and cows going up to the pastures
  (S, pal) => {
    const top = [[-10, 318], [100, 322], [200, 334], [300, 348], [400, 354], [550, 350]];
    let sky = A.cumulus(450, 150, 1.0, { seed: 51, rows: 4 }) + A.cumulus(90, 120, 0.7, { seed: 52, rows: 3 }) + A.bird(250, 100, 1) + A.bird(266, 92, 0.8);
    let front = ground(top, '#a9d460', { seed: 6 });
    // birches and a stone borda at left
    front += A.barn(64, 330, 1.4, { wall: '#d6c19c' }) + A.roundTree(20, 330, 1.4, { color: '#5f9a4e', light: '#9cc461' }) + A.poplar(116, 336, 1.3, { color: '#7bb35a', light: '#b3d878' });
    // poppy meadow
    const near = [[-10, 380], [140, 372], [280, 384], [420, 398], [550, 404]];
    front += ground(near, '#9ccb58', { seed: 8 });
    front += A.flowers(scatter(160, 0, 540, (x) => yAt(top, x) + 6, 60, 53), '#d8402c', 1.4, null);
    front += A.flowers(scatter(220, 0, 540, (x) => yAt(near, x) + 4, 90, 54), '#e0442e', 2.2, '#3a2a22');
    front += A.flowers(scatter(50, 0, 540, (x) => yAt(near, x) + 10, 80, 55), '#fff3d6', 1.5);
    // the path going up from bottom-right to the left
    front += `<path d="M560,470 Q430,452 360,424 Q300,400 220,382 Q160,368 100,352" stroke="#d9c79a" stroke-width="14" fill="none" stroke-linecap="round" opacity="0.95"/><path d="M560,470 Q430,452 360,424 Q300,400 220,382 Q160,368 100,352" stroke="#c9b47f" stroke-width="2" fill="none" stroke-dasharray="3 9" opacity="0.8"/>`;
    // cows along the path
    const cows = [[130, 362, 0.9], [176, 374, 1.0], [232, 390, 1.15], [296, 408, 1.3], [366, 432, 1.5]];
    cows.forEach(([x, y, s], i) => { front += A.cow(x, y, s, { flip: true, color: i % 2 ? '#9a6a44' : '#b38457', light: i % 2 ? '#bd8c5f' : '#d2a777', spots: i === 2 ? '#f3ead6' : null }); });
    front += A.person(440, 452, 1.6, { pose: 'walk', coat: '#2f6b4f', hat: 'barretina', item: 'stick', flip: true, legs: '#4f4436' });
    front += A.dog(470, 462, 1.4, { flip: true, color: '#6b5f55', light: '#e0d6c8' });
    front += A.person(500, 466, 1.25, { pose: 'wave', coat: '#c2392b', skirt: '#3f6aa8', hat: 'kerchief', kerchief: '#f3ead6', child: true, flip: true });
    return { sky, front, top: near, skip: [] };
  },
  // JUNY — Sant Joan bonfire and haymaking at dusk
  (S, pal) => {
    const top = [[-10, 330], [120, 336], [250, 344], [380, 338], [550, 330]];
    let sky = A.cloud(120, 120, 0.9, { top: '#ffd0b0', under: '#b07aa0' }) + A.cloud(420, 90, 0.7, { top: '#ffc7a8', under: '#a87299' }) + A.cumulus(300, 170, 0.6, { seed: 61, rows: 3, top: '#ffd9b4', under: '#b07aa0' });
    for (const [x, y] of [[60, 40], [140, 26], [220, 54], [330, 30], [500, 44], [420, 20]]) sky += A.star(x, y, 1.6, '#fff1d0');
    sky += A.moon(470, 70, 9, { color: '#fff4d6' });
    let front = ground(top, '#b5b866', { seed: 3 });
    // tiny distant bonfires on the slopes
    for (const [x, y] of [[90, 296], [330, 290], [470, 300], [214, 310]]) front += `<circle cx="${x}" cy="${y}" r="5" fill="#ffb347" opacity="0.35"/><circle cx="${x}" cy="${y}" r="1.6" fill="#ffd36a"/>`;
    // hay rows and pallers
    const near = [[-10, 372], [150, 366], [300, 374], [430, 380], [550, 376]];
    front += ground(near, '#c3bf68', { seed: 5 });
    let rows = '';
    for (let i = 0; i < 6; i++) { const y = 382 + i * 15; rows += `M-10,${y} Q200,${y - 10 + i * 2} 560,${y + 4}`; }
    front += `<path d="${rows}" stroke="#d9c26a" stroke-width="5" fill="none" stroke-linecap="round" opacity="0.9"/><path d="${rows}" stroke="#a89a50" stroke-width="1" fill="none" opacity="0.6" transform="translate(0,2.5)"/>`;
    front += A.haystack(60, 372, 1.5, { color: '#e2c060', dark: '#b8933e' }) + A.haystack(150, 366, 1.1, { color: '#e2c060', dark: '#b8933e' }) + A.haystack(250, 372, 0.8, { color: '#e2c060', dark: '#b8933e' });
    front += A.haycart(110, 438, 1.4) + A.horse(160, 444, 1.25, { flip: false, color: '#5e3c2c' });
    front += A.person(56, 452, 1.5, { pose: 'pitch', coat: '#f0e2c4', hat: 'straw', item: 'fork' }) + A.person(220, 450, 1.4, { pose: 'hold', coat: '#c7563f', skirt: '#4c4a5e', hat: 'straw', item: 'rake', flip: true });
    // the bonfire on the right with a ring of dancers
    front += `<ellipse cx="410" cy="444" rx="110" ry="30" fill="#ffb347" opacity="0.18"/>`;
    front += A.bonfire(410, 432, 1.5, { seed: 7 });
    const dancers = 9;
    let back = '', fore = '';
    for (let i = 0; i < dancers; i++) {
      const a = (i / dancers) * Math.PI * 2 + 0.3, x = 410 + Math.cos(a) * 64, y = 440 + Math.sin(a) * 15;
      const fig = A.person(x, y, 1.15 + Math.sin(a) * 0.15, { pose: 'dance', coat: ['#c2392b', '#3f6aa8', '#f0e2c4', '#2f6b4f', '#e2b33f'][i % 5], skirt: i % 2 ? '#7a3b5a' : null, hat: i % 3 === 0 ? 'barretina' : i % 3 === 1 ? 'kerchief' : 'none', hair: '#6b4129', flip: Math.cos(a) > 0 });
      if (Math.sin(a) < 0) back += fig; else fore += fig;
    }
    front = front.replace(A.bonfire(410, 432, 1.5, { seed: 7 }), back + A.bonfire(410, 432, 1.5, { seed: 7 })) + fore;
    return { sky, front, top: near, skip: [] };
  },
  // JULIOL — shepherds on the high pastures by the Malniu lakes
  (S, pal) => {
    const top = [[-10, 300], [100, 292], [220, 300], [300, 318], [420, 310], [550, 296]];
    let sky = A.cumulus(140, 160, 1.15, { seed: 71, rows: 5 }) + A.cumulus(430, 150, 0.95, { seed: 72, rows: 4 }) + A.cloud(300, 60, 0.5, {});
    let front = ground(top, '#9fcd5a', { seed: 2 });
    // mountain pines
    for (const [x, y, s] of [[20, 300, 1.4], [44, 304, 1.1], [500, 300, 1.3], [528, 306, 1.6], [470, 304, 1]]) front += A.pine(x, y, s, { color: '#2f5f45', light: '#4f8a5c' });
    // the lake
    const lake = [[110, 340], [170, 330], [236, 334], [300, 324], [370, 328], [446, 342], [420, 356], [360, 360], [300, 370], [220, 366], [150, 362]];
    front += `<path d="${A.smooth(A.wobble(lake, 1.5, 9))}" fill="#4f8fca" stroke="#7a9a6a" stroke-width="1.6"/><path d="${A.smooth([[140, 340], [230, 336], [300, 328], [380, 332], [430, 343], [350, 346], [240, 348], [160, 350]])}" fill="#7fb6e2" opacity="0.85"/>`;
    front += `<g stroke="#e4f2fb" stroke-width="1" opacity="0.9"><path d="M190,346 h30 M260,340 h40 M320,352 h24 M220,358 h20"/></g>`;
    // reflection of the cumulus in the lake
    front += `<ellipse cx="260" cy="344" rx="34" ry="5" fill="#f2f7fb" opacity="0.6"/>`;
    // granite boulders
    front += `<path d="M90,352 q6,-12 20,-10 q10,2 10,12Z" fill="#b6aea6" stroke="#8a8090" stroke-width="0.5"/><path d="M452,354 q4,-10 16,-9 q12,2 12,10Z" fill="#c2b9ae" stroke="#8a8090" stroke-width="0.5"/>`;
    // near pasture
    const near = [[-10, 370], [120, 380], [260, 392], [400, 384], [550, 378]];
    front += ground(near, '#94c656', { seed: 6 });
    front += A.flowers(scatter(60, 0, 540, (x) => yAt(near, x) + 8, 70, 73), '#4f6fd0', 1.6, null) + A.flowers(scatter(60, 0, 540, (x) => yAt(near, x) + 8, 70, 74), '#fff3d6', 1.3) + A.flowers(scatter(30, 0, 540, (x) => yAt(near, x) + 8, 70, 75), '#f6d24a', 1.4, null);
    // stone shepherd's hut (cabana) with a slate roof
    front += `<g transform="translate(70,392) scale(1.6)"><path d="M-14,0 v-12 q14,-6 28,0 v12Z" fill="#b8ad9e" stroke="#4a3326" stroke-width="0.5"/><path d="M-16,-11 Q0,-24 16,-11 Q0,-15 -16,-11Z" fill="#6a6d80" stroke="#4a3326" stroke-width="0.5"/><path d="M-3,0 v-7 a3,3 0 0 1 6,0 v7Z" fill="#5a3a2a"/><path d="M-12,-6 h4 M8,-8 h5 M-9,-2 h6" stroke="#8f8576" stroke-width="0.6"/></g>${A.smoke(80, 362, 0.9)}`;
    // the flock
    const r = rng(77);
    const sheepPts = [];
    for (let i = 0; i < 22; i++) sheepPts.push([140 + r() * 380, 392 + r() * 70]);
    sheepPts.sort((a, b) => a[1] - b[1]);
    for (const [x, y] of sheepPts) front += A.sheep(x, y, 0.9 + (y - 380) / 70, { flip: r() < 0.5, bell: r() < 0.3 });
    front += A.person(150, 452, 1.7, { pose: 'hold', coat: '#7a4e33', cape: '#5a4a44', hat: 'beret', item: 'crook', legs: '#4f4436' });
    front += A.dog(190, 458, 1.4, { color: '#3e3836', light: '#e8e0d4' });
    front += A.person(104, 448, 1.2, { pose: 'wave', coat: '#c2392b', skirt: '#2f5d8a', hat: 'kerchief', kerchief: '#f0c03a', child: true, braid: true, hair: '#8a5a35' });
    return { sky, front, top: [[-10, 330], [550, 330]], skip: [] };
  },
  // AGOST — harvest with sheaves, and the festa major with a little band
  (S, pal) => {
    const top = [[-10, 300], [130, 296], [270, 304], [410, 298], [550, 302]];
    let sky = A.cumulus(430, 150, 1.0, { seed: 81, rows: 5 }) + A.cloud(140, 70, 0.6, {}) + A.sun(70, 60, 14);
    let front = ground(top.map(([x, y]) => [x, y + 30]), '#b9c460', { seed: 5 });
    // golden fields with sheaves on the left
    const near = [[-10, 352], [120, 344], [250, 352], [330, 362], [330, 480], [-10, 480]];
    front += `<path d="${A.smooth(A.wobble(near, 1.5, 4))}" fill="#e6c55e"/>`;
    let stub = ''; for (let i = 0; i < 9; i++) stub += `M-10,${364 + i * 12} Q160,${358 + i * 13} 330,${370 + i * 12}`;
    front += `<path d="${stub}" stroke="#cfa94a" stroke-width="1.2" fill="none" opacity="0.8"/>`;
    // uncut wheat strip
    front += `<path d="${A.smooth([[-10, 350], [120, 342], [250, 350], [260, 362], [130, 362], [-10, 372]])}" fill="#ecc85a"/>`;
    let ears = ''; const r = rng(83);
    for (let i = 0; i < 90; i++) { const x = r() * 260 - 10, y = 352 + r() * 14 - (x / 260) * 4; ears += `M${x.toFixed(1)},${(y + 6).toFixed(1)} l${(r() * 1.4).toFixed(1)},-7`; }
    for (const [x, y, s] of [[40, 404, 1.2], [96, 396, 1], [150, 416, 1.3], [210, 400, 1], [60, 448, 1.5]]) front += `<g transform="translate(${x},${y}) scale(${s})"><path d="M-6,0 L-3,-14 L0,-16 L3,-14 L6,0Z" fill="#e9c35a" stroke="#4a3326" stroke-width="0.5"/><path d="M-4,-7 h8" stroke="#a8322a" stroke-width="1.2"/><path d="M-3,-14 l-2,-4 M0,-16 v-4 M3,-14 l2,-4" stroke="#c99a3a" stroke-width="0.8"/></g>`;
    front += A.person(186, 440, 1.6, { pose: 'reach', coat: '#f3ead6', hat: 'straw', item: 'sickle', legs: '#4f4436', flip: true }) + A.person(118, 456, 1.5, { pose: 'carry', coat: '#c7563f', skirt: '#3f6aa8', hat: 'kerchief', kerchief: '#f3ead6', item: 'basket', basketFill: '#f3ead6' });
    front += `<g transform="translate(260,434) scale(1.3)"><path d="M-8,0 h16 l-2,-6 h-12Z" fill="#c99a5a" stroke="#4a3326" stroke-width="0.4"/><path d="M-4,-6 q4,-5 8,0" stroke="#4a3326" stroke-width="0.5" fill="none"/><rect x="3" y="-9" width="3" height="5" rx="1" fill="#8a3a4a"/></g>`;
    // village square with bunting and the band on the right
    front += `<path d="${A.smooth(A.wobble([[330, 362], [420, 352], [560, 354], [560, 480], [320, 480]], 1.5, 2))}" fill="#e3d2a8"/>`;
    front += A.house(500, 360, 1.7, { balcony: true, w: 22, h: 18, rh: 10, roof: '#5f6478', flip: true }) + A.church(372, 358, 1.25, { tower: 40, spire: 7 });
    front += A.roundTree(452, 362, 1.5, { color: '#4f8a4a', light: '#86b75c' });
    front += A.bunting(330, 330, 540, 322, 14, ['#c2392b', '#f0c03a', '#3f6aa8', '#2f6b4f', '#f3ead6'], 14) + A.bunting(360, 344, 520, 344, 10, ['#f0c03a', '#c2392b', '#f3ead6'], 9);
    // stage + band
    front += `<rect x="440" y="404" width="96" height="8" fill="#9a6a44" stroke="#4a3326" stroke-width="0.5"/><path d="M446,412 v14 M528,412 v14" stroke="#6b4129" stroke-width="2"/>`;
    front += A.person(456, 404, 1.25, { pose: 'play', coat: '#2f5d8a', hat: 'cap', item: 'flute' }) + A.person(484, 404, 1.3, { pose: 'play', coat: '#2f5d8a', hat: 'cap', item: 'tuba' }) + A.person(512, 404, 1.25, { pose: 'play', coat: '#2f5d8a', hat: 'cap', item: 'drum', flip: true });
    front += `<g fill="#4a3326"><path d="M470,380 q2,-4 4,0 v-8" stroke="#4a3326" stroke-width="0.7" fill="none"/><circle cx="470" cy="380" r="1.4"/><circle cx="500" cy="372" r="1.4"/><path d="M501.4,372 v-8 l4,1.4" stroke="#4a3326" stroke-width="0.7" fill="none"/></g>`;
    // a ring of sardana dancers in front of the stage
    let back = '', fore = '';
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2, x = 420 + Math.cos(a) * 44, y = 444 + Math.sin(a) * 11;
      const fig = A.person(x, y, 1.2 + Math.sin(a) * 0.12, { pose: 'dance', coat: ['#f3ead6', '#c2392b', '#3f6aa8', '#e2b33f'][i % 4], skirt: i % 2 ? '#2f6b4f' : null, hat: i % 2 ? 'none' : 'barretina', hair: '#6b4129', flip: Math.cos(a) > 0 });
      if (Math.sin(a) < 0) back += fig; else fore += fig;
    }
    front += back + fore;
    return { sky, front, top, skip: [] };
  },
  // SETEMBRE — the transhumance comes down the drove road
  (S, pal) => {
    const top = [[-10, 250], [80, 262], [180, 290], [300, 320], [420, 330], [550, 326]];
    let sky = A.cumulus(120, 120, 0.9, { seed: 91, rows: 4 }) + A.cumulus(450, 100, 0.8, { seed: 92, rows: 3 }) + A.bird(300, 90, 1) + A.bird(320, 84, 0.8) + A.bird(336, 96, 0.9);
    let front = ground(top, '#a7b85e', { seed: 4 });
    // drove road between dry-stone walls, zig-zagging down
    const road = [[-10, 270], [90, 290], [200, 318], [300, 344], [330, 366], [250, 392], [200, 420], [260, 452], [380, 476]];
    front += `<path d="${A.smooth(road, false)}" stroke="#d8c59a" stroke-width="22" fill="none" stroke-linecap="round"/>`;
    const wallL = road.map(([x, y]) => [x - 2, y - 11]), wallR = road.map(([x, y]) => [x + 2, y + 11]);
    front += `<path d="${A.smooth(wallL, false)}" stroke="#a49a8a" stroke-width="3" fill="none" stroke-dasharray="4 1.5" stroke-linecap="round"/><path d="${A.smooth(wallR, false)}" stroke="#958a7a" stroke-width="3.2" fill="none" stroke-dasharray="4 1.5" stroke-linecap="round"/>`;
    // autumn-touched trees
    for (const [x, y, s, c] of [[40, 300, 1.4, '#c9a24a'], [120, 330, 1.2, '#7da04e'], [400, 360, 1.5, '#d0a540'], [470, 350, 1.3, '#8aa852'], [520, 372, 1.7, '#c98a3a']]) front += A.roundTree(x, y, s, { color: c, light: '#e6c76a' });
    front += A.fir(360, 330, 1.2, { color: '#2f5f45' }) + A.fir(500, 336, 1.1, { color: '#2f5f45' });
    // meadows below
    const near = [[-10, 420], [120, 430], [200, 470], [-10, 480]];
    front += `<path d="${A.smooth(near)}" fill="#9cb85a"/>`;
    // the flock along the road
    const r = rng(93);
    const along = (t) => { const i = Math.min(road.length - 2, Math.floor(t)), u = t - i; return [road[i][0] + (road[i + 1][0] - road[i][0]) * u, road[i][1] + (road[i + 1][1] - road[i][1]) * u]; };
    const items = [];
    for (let k = 0; k < 34; k++) { const t = 0.6 + k * 0.17 + r() * 0.05; const [x, y] = along(Math.min(7.6, t)); items.push(['s', x + (r() - 0.5) * 14, y + (r() - 0.5) * 8]); }
    items.push(['p', ...along(7.75)]); items.push(['d', ...along(7.2)]); items.push(['p2', ...along(1.9)]); items.push(['m', ...along(5.6)]);
    items.sort((a, b) => a[2] - b[2]);
    for (const [k, x, y] of items) {
      const s = 0.7 + (y - 260) / 260;
      if (k === 's') front += A.sheep(x, y, s * 1.05, { flip: x < 240 && y > 380 ? true : false, bell: r() < 0.2 });
      if (k === 'p') front += A.person(x + 14, y, s * 1.2, { pose: 'walk', coat: '#7a4e33', cape: '#5a4a44', hat: 'beret', item: 'crook', flip: false });
      if (k === 'p2') front += A.person(x, y, s * 1.1, { pose: 'walk', coat: '#6a5a8a', hat: 'beret', item: 'crook', cape: '#4f4436' });
      if (k === 'd') front += A.dog(x - 16, y + 6, s * 1.2, { color: '#3e3836' });
      if (k === 'm') front += A.horse(x + 4, y, s * 0.9, { color: '#7d6a5a', mane: '#3e3430', blanket: '#a8322a' });
    }
    front += A.flowers(scatter(30, 0, 200, (x) => 440 + x * 0.1, 30, 94), '#a88ad0', 1.4, null);
    return { sky, front, top: [[-10, 262], [180, 292], [300, 322], [550, 330]], skip: [] };
  },
  // OCTUBRE — golden poplars along the Segre and mushroom pickers in the pine wood
  (S, pal) => {
    const top = [[-10, 318], [120, 316], [260, 320], [400, 314], [550, 318]];
    let sky = A.cumulus(440, 140, 0.9, { seed: 101, rows: 4, top: '#fff6e6', under: '#d6c6d6' }) + A.cloud(120, 90, 0.7, { top: '#fff4e2', under: '#d6c6d6' });
    let front = ground(top, '#cdb466', { seed: 2 });
    // the river with golden poplars
    const riv = [[180, 330], [300, 326], [420, 334], [560, 330], [560, 344], [420, 348], [300, 340], [190, 340]];
    front += `<path d="${A.smooth(riv)}" fill="#6f9fc8"/><path d="M220,334 h40 M330,333 h30 M450,339 h40" stroke="#dcebf4" stroke-width="1"/>`;
    for (let i = 0; i < 14; i++) { const x = 190 + i * 27, s = 1.15 + (i % 3) * 0.12; front += A.poplar(x, 330 - (i % 2) * 2, s, { color: i % 4 === 0 ? '#e0a531' : '#ecbd3c', light: '#f8de7a', dots: '#fff0b0' }); }
    for (let i = 0; i < 12; i++) { const x = 204 + i * 30, s = 1.35 + (i % 2) * 0.15; front += A.poplar(x, 356 + (i % 3), s, { color: i % 3 === 0 ? '#d88a2a' : '#e8b03a', light: '#f6d46a' }); }
    // meadow in front
    const near = [[-10, 380], [200, 372], [380, 380], [550, 376]];
    front += ground(near, '#b7a860', { seed: 7 });
    // pine wood on the left
    const wood = [[-10, 250], [60, 262], [130, 290], [200, 340], [230, 400], [250, 480], [-10, 480]];
    front += `<path d="${A.smooth(wood)}" fill="#2f5446"/>`;
    for (const [x, y, s] of [[10, 300, 2], [60, 316, 1.8], [100, 344, 1.9], [150, 372, 1.7], [30, 360, 2.2], [190, 408, 1.6], [120, 420, 2.1], [70, 400, 1.8]]) front += A.pine(x, y, s, { color: '#2b5a45', light: '#4d855c' });
    front += `<path d="${A.smooth([[-10, 430], [80, 420], [180, 436], [240, 470], [-10, 480]])}" fill="#6a5a3a"/>`;
    front += A.flowers(scatter(30, 0, 220, (x) => 440 + (x / 220) * 10, 30, 103), '#c9a04a', 1.4, null);
    // mushrooms and the pickers
    for (const [x, y, s, c] of [[40, 452, 1.6, '#e07a2a'], [70, 462, 1.2, '#d86a24'], [150, 448, 1.4, '#e07a2a'], [196, 462, 1.1, '#9a5a3a'], [300, 456, 1.2, '#b5452f']]) front += A.mushroom(x, y, s, c);
    front += A.person(100, 452, 1.6, { pose: 'reach', coat: '#c7563f', hat: 'beret', item: 'basket', basketFill: '#e07a2a', flip: true, arms: [20, 110] });
    front += A.person(230, 446, 1.4, { pose: 'hold', coat: '#2f6b4f', skirt: '#7a3b2a', hat: 'kerchief', kerchief: '#e2b33f', item: 'stick' });
    front += A.person(262, 454, 1.1, { pose: 'wave', coat: '#e2b33f', hat: 'wool', wool: '#c2392b', child: true, item: 'basket', basketFill: '#9a5a3a', flip: true });
    // falling leaves
    const r = rng(107); let leaves = '';
    for (let i = 0; i < 46; i++) leaves += `<ellipse cx="${(180 + r() * 360).toFixed(1)}" cy="${(250 + r() * 210).toFixed(1)}" rx="1.8" ry="1" fill="${r() < 0.5 ? '#f0b83a' : '#e08a2a'}"/>`;
    front += leaves;
    front += A.bird(360, 120, 1.1) + A.bird(380, 112, 0.9);
    return { sky, front, top, skip: [] };
  },
  // NOVEMBRE — the horse fair at Puigcerdà, first snow on the Carlit
  (S, pal) => {
    const top = [[-10, 300], [130, 304], [270, 300], [400, 306], [550, 302]];
    let sky = A.cloud(380, 110, 1.0, { top: '#f6f1ea', under: '#c6c4d6' }) + A.cloud(140, 80, 0.8, { top: '#f6f1ea', under: '#c6c4d6' }) + A.cloud(500, 60, 0.6, { top: '#f6f1ea', under: '#c6c4d6' });
    let front = ground(top, '#ab9e6a', { seed: 3 });
    for (let i = 0; i < 10; i++) front += A.poplar(150 + i * 38, 312, 1.1, { bare: i % 3 !== 0, color: '#c9a04a', light: '#e2c06a' });
    // fairground
    const near = [[-10, 340], [140, 336], [300, 344], [450, 340], [550, 344]];
    front += ground(near, '#c8b48a', { seed: 5 });
    // the town and its bell tower at left
    front += A.house(26, 348, 1.6, { balcony: true, w: 22, h: 20, smoke: true }) + A.bigTower(84, 352, 1.45, {}) + A.house(126, 350, 1.3, { flip: true, smoke: true });
    // stalls
    front += A.stall(200, 372, 1.5, { color: '#c2392b', goods: '<circle cx="-8" cy="-11" r="2.6" fill="#e2b33f"/><circle cx="-2" cy="-11" r="2.6" fill="#d86a24"/><circle cx="5" cy="-11" r="2.6" fill="#e2b33f"/>' });
    front += A.stall(300, 366, 1.3, { color: '#2f5d8a', goods: '<rect x="-10" y="-14" width="6" height="5" fill="#e9dcc0"/><rect x="-2" y="-14" width="6" height="5" fill="#c99a5a"/><rect x="6" y="-14" width="5" height="5" fill="#e9dcc0"/>' });
    front += A.stall(410, 370, 1.4, { color: '#2f6b4f', goods: '<ellipse cx="-6" cy="-11" rx="4" ry="2.4" fill="#f3ead6"/><ellipse cx="5" cy="-11" rx="4" ry="2.4" fill="#e9c35a"/>' });
    front += A.bunting(150, 334, 470, 330, 16, ['#c2392b', '#f0c03a', '#3f6aa8', '#f3ead6'], 16);
    // horses and their dealers
    front += `<path d="M10,420 L240,412" stroke="#7a5236" stroke-width="2"/><path d="M20,412 v12 M120,408 v14 M230,404 v12" stroke="#6b4129" stroke-width="2"/>`;
    front += A.horse(70, 432, 1.5, { color: '#5e3c2c', mane: '#2a1e1a', blanket: '#c2392b' }) + A.horse(150, 428, 1.35, { color: '#2f2522', mane: '#1a1412', flip: true, ribbon: '#f0c03a' }) + A.horse(210, 440, 1.6, { color: '#7a4a30', mane: '#3a2420', ribbon: '#3f6aa8' });
    front += A.person(256, 452, 1.6, { pose: 'hold', coat: '#3d3a48', hat: 'beret', item: 'stick', flip: true, scarf: '#a8322a' }) + A.person(296, 456, 1.55, { pose: 'wave', coat: '#7a4e33', hat: 'beret', scarf: '#2f6b4f' });
    front += A.person(350, 448, 1.4, { pose: 'carry', coat: '#a8322a', skirt: '#3f3a4a', hat: 'kerchief', kerchief: '#f3ead6', item: 'basket', basketFill: '#e07a2a', flip: true });
    front += A.person(380, 452, 1.1, { pose: 'wave', coat: '#3f6aa8', hat: 'wool', wool: '#f0c03a', child: true, flip: true });
    front += A.cow(470, 452, 1.4, { flip: true, color: '#8a6a52', light: '#b08a6a' }) + A.person(520, 458, 1.4, { pose: 'hold', coat: '#5a6a4a', hat: 'barretina', item: 'stick', flip: true });
    front += `<g transform="translate(330,470)"><rect x="-10" y="-8" width="20" height="8" fill="#b88a5a" stroke="#4a3326" stroke-width="0.4"/><path d="M-10,-4 h20 M-5,-8 v8 M0,-8 v8 M5,-8 v8" stroke="#8a6040" stroke-width="0.5"/><circle cx="-3" cy="-10" r="2.4" fill="#f3ead6"/><path d="M-3,-12.4 l1,-1.4 l1,1.4" fill="#c2392b"/></g>`;
    return { sky, front, top: near, skip: ['Puigcerdà'], labels: [{ n: 'Puigcerdà', x: 84, y: 254 }] };
  },
  // DESEMBRE — Christmas night over Bellver: lanterns walking to midnight mass, the nativity in a stable
  (S, pal) => {
    const top = [[-10, 330], [120, 326], [260, 320], [400, 328], [550, 334]];
    let sky = '';
    const r = rng(121);
    for (let i = 0; i < 90; i++) sky += A.star(r() * 540, r() * 200, 0.5 + r() * 1.3, r() < 0.2 ? '#ffe9a8' : '#e9eefc');
    sky += A.moon(80, 70, 12, { color: '#fff4cf' });
    // the guiding star with a tail
    sky += `<path d="M320,46 Q380,30 470,16" stroke="#fff1b8" stroke-width="2" opacity="0.35" fill="none"/><path d="M320,46 Q390,36 480,30" stroke="#fff1b8" stroke-width="1" opacity="0.3" fill="none"/>` + A.star(320, 46, 9, '#fff4c4') + `<circle cx="320" cy="46" r="18" fill="#fff4c4" opacity="0.15"/>`;
    let front = ground(top, '#a9b5da', { seed: 4 });
    // Bellver on its hill: houses climbing to the church, warm windows
    const bx = 260, by = 318;
    front += `<path d="${A.smooth([[150, 340], [210, 318], [250, 300], [290, 302], [330, 320], [380, 344]])}" fill="#b4bfdf"/>`;
    front += A.church(bx + 6, by - 14, 1.1, { lit: true, snow: '#e4eaf8', roof: '#3d4366', wall: '#a7a9c6', side: '#8a8cae', tower: 36 });
    for (const [dx, dy, s, fl] of [[-80, 18, 0.9, 0], [-58, 8, 1, 1], [-34, 2, 1, 0], [44, 0, 1, 1], [68, 10, 0.95, 0], [92, 20, 0.9, 1], [-104, 26, 0.8, 1], [118, 28, 0.8, 0], [-10, 20, 0.9, 1], [20, 24, 0.85, 0]]) front += A.house(bx + dx, by + dy, s, { lit: true, snow: '#e4eaf8', roof: '#3d4366', roofL: '#55608a', wall: '#a7a9c6', side: '#8a8cae', smoke: dx % 3 === 0, smokeColor: '#8a95c0', flip: !!fl });
    // snowy foreground
    const near = [[-10, 380], [140, 372], [300, 386], [440, 380], [550, 374]];
    front += ground(near, '#c9d2ee', { seed: 9 });
    // path with lantern-bearers walking to the church
    front += `<path d="M560,470 Q440,440 400,410 Q360,384 300,360" stroke="#e3e8f8" stroke-width="10" fill="none" stroke-linecap="round" opacity="0.8"/>`;
    for (const [x, y, s, c, h, k] of [[330, 372, 0.8, '#5a4a6a', 'beret', 0], [358, 386, 0.95, '#7a3b2a', 'kerchief', 1], [392, 404, 1.1, '#2f4f6a', 'barretina', 0], [420, 418, 1.0, '#6a3a4a', 'kerchief', 1], [452, 436, 1.3, '#3d3a48', 'beret', 0], [474, 444, 0.95, '#a8322a', 'wool', 0]]) front += A.person(x, y, s, { pose: 'hold', coat: c, hat: h, skirt: k ? '#3a3a5a' : null, item: 'lantern', flip: true, child: s < 1 && h === 'wool' });
    // the stable with the nativity, warm light
    front += `<g transform="translate(96,440)"><ellipse cx="0" cy="-10" rx="70" ry="34" fill="#ffd56a" opacity="0.12"/><path d="M-46,0 v-30 L0,-50 L46,-30 v30Z" fill="#6a5a6a" stroke="#2a2438" stroke-width="0.6"/><path d="M-50,-29 L0,-52 L50,-29 Q0,-44 -50,-29Z" fill="#e4eaf8"/><path d="M-36,0 v-26 h72 v26Z" fill="#ffcf6a"/><path d="M-36,-26 h72" stroke="#8a6a4a" stroke-width="2"/><path d="M-30,0 v-26 M30,0 v-26" stroke="#8a6a4a" stroke-width="1.6"/><path d="M-6,-2 q6,-6 12,0Z" fill="#c99a5a"/><path d="M-4,-6 h8" stroke="#e9c35a" stroke-width="1.6"/></g>`;
    front += A.person(78, 438, 0.95, { pose: 'sit', coat: '#3f6aa8', hat: 'kerchief', kerchief: '#f3ead6', skirt: '#3f6aa8' }) + A.person(118, 438, 1.05, { pose: 'hold', coat: '#7a4e33', cape: '#5a4a44', item: 'stick', flip: true });
    front += A.cow(64, 430, 0.6, { color: '#8a6a52', bell: false }) + `<g transform="translate(140,430) scale(0.62)">${A.horse(0, 0, 0.9, { color: '#7a7070', mane: '#3e3838' })}</g>`;
    front += A.sheep(30, 452, 1.2, {}) + A.sheep(170, 456, 1.1, { flip: true });
    front += A.fir(520, 380, 1.6, { snow: '#e4eaf8', color: '#24344f', light: '#34486a' }) + A.fir(26, 380, 1.3, { snow: '#e4eaf8', color: '#24344f', light: '#34486a' });
    return { sky, front, top, skip: ['Bellver de Cerdanya'], labels: [{ n: 'Bellver de Cerdanya', x: 266, y: 248 }] };
  },
];
