// Estacions — the year as data. Every value is given at mid-month (index 0 = mid-January)
// and interpolated with a periodic Catmull-Rom so the year has no seams.

export const MESOS = ['gener', 'febrer', 'març', 'abril', 'maig', 'juny', 'juliol', 'agost', 'setembre', 'octubre', 'novembre', 'desembre'];
export const MESOS_A = ['al gener', 'al febrer', 'al març', "a l'abril", 'al maig', 'al juny', 'al juliol', "a l'agost", 'al setembre', "a l'octubre", 'al novembre', 'al desembre'];

const hex = (s) => [parseInt(s.slice(1, 3), 16) / 255, parseInt(s.slice(3, 5), 16) / 255, parseInt(s.slice(5, 7), 16) / 255];

// periodic Catmull-Rom over 12 samples; m in months [0,12), sample k sits at k+0.5
export function cyc(vals, m) {
  const t = m - 0.5, i = Math.floor(t), f = t - i;
  const g = (k) => vals[((k % 12) + 12) % 12];
  const p0 = g(i - 1), p1 = g(i), p2 = g(i + 1), p3 = g(i + 2);
  if (typeof p1 === 'number') {
    return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f + (-p0 + 3 * p1 - 3 * p2 + p3) * f * f * f);
  }
  return p1.map((_, c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * f + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * f * f + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * f * f * f));
}
const C = (...a) => a.map(hex);

// ---------- rows of the seasonal look-up texture (sampled per pixel at a *local* month) ----------
// each row: 12 colours + 12 scalars (alpha channel)
export const LUT_ROWS = [
  // 0 valley meadow, a = flower density
  [C('#a49a6c', '#a39c6a', '#aaa964', '#b9d76a', '#a3d361', '#72b756', '#9fc35a', '#b6ba5e', '#97bd5c', '#a9a25a', '#9d8a5c', '#9b9068'),
    [0, 0, 0.06, 0.6, 0.85, 0.6, 0.22, 0.05, 0.16, 0, 0, 0]],
  // 1 valley flower colour, a = (unused)
  [C('#f6f0d8', '#f6f0d8', '#f5eaa2', '#ffd63a', '#ec4a2e', '#9c6ad6', '#f4f1e6', '#f2e2a2', '#bd8ce0', '#f0e8c8', '#f6f0d8', '#f6f0d8'),
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  // 2 alpine pasture, a = flower density
  [C('#a99e74', '#a99e74', '#a89f72', '#a9a070', '#a8b46a', '#b6d66a', '#8fc65a', '#a8be5e', '#b5ad5c', '#ba9054', '#a28262', '#9c8c6c'),
    [0, 0, 0, 0, 0.12, 0.5, 0.7, 0.25, 0.05, 0, 0, 0]],
  // 3 alpine flower colour
  [C('#f4f0e0', '#f4f0e0', '#f4f0e0', '#f4f0e0', '#f6e27a', '#ffe14a', '#8a6ee0', '#d95fa0', '#f2efe2', '#f4f0e0', '#f4f0e0', '#f4f0e0'),
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  // 4 cereal parcel, a = furrow contrast
  [C('#8b7c5c', '#8f8158', '#929c5a', '#90c158', '#6db350', '#98ba56', '#e3c25c', '#e4d49a', '#9c7650', '#8f7652', '#8a7756', '#897b5b'),
    [0.55, 0.55, 0.35, 0.22, 0.16, 0.14, 0.2, 0.42, 0.7, 0.68, 0.6, 0.55]],
  // 5 hay parcel (mown meadow), a = mown windrows
  [C('#9f966a', '#a19b68', '#aaa965', '#b8d66a', '#a6d264', '#7cbd58', '#dcc66a', '#c9c47a', '#9cc060', '#aca05a', '#a08b5c', '#9b9068'),
    [0, 0, 0, 0, 0, 0, 0.85, 0.55, 0.22, 0, 0, 0]],
  // 6 ploughed / root parcel, a = row contrast
  [C('#8b7758', '#8b7758', '#96714c', '#8b6a48', '#8f9a5a', '#6fa850', '#78a852', '#8ba553', '#a28658', '#96714c', '#8b7354', '#8b7758'),
    [0.55, 0.55, 0.75, 0.75, 0.6, 0.55, 0.55, 0.5, 0.45, 0.75, 0.65, 0.55]],
  // 7 deciduous foliage, a = leafiness (1 full crown, 0 bare)
  [C('#8c7884', '#8c7884', '#a58c80', '#bfe07c', '#93cf62', '#5faf5a', '#519c52', '#5a9a4e', '#86a24c', '#e8a232', '#c8682f', '#8c7884'),
    [0, 0, 0.1, 0.55, 0.92, 1, 1, 1, 1, 0.95, 0.4, 0.02]],
  // 8 deciduous variant colour, a = blossom amount
  [C('#8c7884', '#8c7884', '#b49a84', '#a9d872', '#acd56e', '#6bb85e', '#62a858', '#6aa356', '#a6ad4c', '#f4cf3c', '#b24a2c', '#8c7884'),
    [0, 0, 0.12, 0.85, 0.12, 0, 0, 0, 0, 0, 0, 0]],
  // 9 conifer
  [C('#2a5a4d', '#2a5a4d', '#2c5d4c', '#31664f', '#357150', '#2f6b4f', '#2d684d', '#2c654b', '#2c634b', '#2b5f4b', '#2a5b4b', '#2a594d'),
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  // 10 rock tint
  [C('#b2a8a6', '#b2a8a6', '#b6aaa2', '#b9ab9e', '#bcac9c', '#bdac9a', '#bfad98', '#bdab98', '#bba99a', '#b8a79c', '#b4a8a2', '#b2a8a6'),
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  // 11 river, a = width factor
  [C('#5f8fb4', '#6292b6', '#6aa4c8', '#74b4d6', '#6eb0d4', '#62a6d0', '#5a9ccc', '#5494c4', '#5290be', '#568cb4', '#5e8eb4', '#5e8eb4'),
    [0.8, 0.85, 1.05, 1.4, 1.55, 1.3, 1.0, 0.85, 0.82, 0.92, 1.0, 0.85]],
];
export const LUT_W = 192;
export function buildLUT() {
  const H = LUT_ROWS.length, d = new Uint8Array(LUT_W * H * 4);
  for (let r = 0; r < H; r++) for (let x = 0; x < LUT_W; x++) {
    const m = ((x + 0.5) / LUT_W) * 12;
    const c = cyc(LUT_ROWS[r][0], m), a = cyc(LUT_ROWS[r][1], m);
    const o = (r * LUT_W + x) * 4;
    for (let k = 0; k < 3; k++) d[o + k] = Math.max(0, Math.min(255, Math.round(c[k] * 255)));
    d[o + 3] = Math.max(0, Math.min(255, Math.round((r === 11 ? a / 2 : a) * 255)));
  }
  return { data: d, w: LUT_W, h: H };
}

// ---------- global per-month state ----------
const G = {
  snowline: [940, 1000, 1480, 1950, 2300, 2640, 2950, 3200, 3150, 2550, 1800, 1000],
  meltAspect: [0.3, 0.5, 1, 1, 1, 1, 0.9, 0.4, 0, 0.15, 0.3, 0.3],
  sunElev: [23, 29, 37, 45, 51, 55, 53, 47, 39, 31, 25, 22],
  sunAz: [140, 138, 134, 130, 127, 128, 130, 128, 124, 118, 122, 136],
  sunCol: C('#fff2df', '#fff2d8', '#fff2cc', '#fff3c4', '#fff2bc', '#ffefb4', '#ffecac', '#ffe6a8', '#ffe4b0', '#ffe0ae', '#ffe2c0', '#fff0e2'),
  shadeCol: C('#8798dc', '#8a98d8', '#9298d2', '#9a98d0', '#9c96cc', '#9892c8', '#9690c6', '#9a8ec2', '#9e8cbc', '#a088b6', '#9a8cc4', '#8898de'),
  zenith: C('#3a80da', '#3c84da', '#4a8edc', '#5a98de', '#4a92e0', '#3f8fe0', '#3b8ce0', '#4a90da', '#5290d4', '#5a8ccc', '#5286cc', '#3a7fd8'),
  horizon: C('#e2edf6', '#e6eff5', '#eaf1f2', '#ecf3f2', '#eef4f0', '#eef3ec', '#f0f2e8', '#f2efe4', '#f2ece2', '#f2e8dc', '#e8e6e4', '#e2ecf6'),
  fog: C('#c4d6ee', '#c8d8ec', '#cadbea', '#c8dbea', '#cadcea', '#ccdcea', '#d0dce8', '#d6dce2', '#dad8d6', '#dfd6cc', '#d4d6de', '#c4d6ee'),
  fogDensity: [0.55, 0.6, 0.75, 0.8, 0.85, 0.9, 1.0, 1.0, 0.95, 1.0, 0.85, 0.55],
  mist: [0.12, 0.08, 0.1, 0.0, 0.0, 0.0, 0.0, 0.0, 0.3, 0.85, 0.7, 0.2],
  cumulus: [0.22, 0.26, 0.42, 0.62, 0.86, 1.0, 1.1, 1.0, 0.62, 0.36, 0.3, 0.2],
  tower: [0.35, 0.4, 0.6, 0.75, 0.95, 1.1, 1.25, 1.1, 0.75, 0.4, 0.35, 0.3],
  shower: [0, 0, 0.3, 1, 0.55, 0.1, 0.1, 0.25, 0, 0, 0, 0],
  rainbow: [0, 0, 0.15, 1, 0.45, 0, 0, 0, 0, 0, 0, 0],
  cloudShadow: [0.15, 0.15, 0.3, 0.6, 0.55, 0.55, 0.62, 0.5, 0.3, 0.15, 0.15, 0.12],
  smoke: [1, 1, 0.75, 0.3, 0, 0, 0, 0, 0.05, 0.4, 0.8, 1],
  petals: [0, 0, 0.2, 1, 0.65, 0.05, 0, 0, 0, 0, 0, 0],
  fluff: [0, 0, 0, 0, 0.25, 0.65, 0.85, 0.5, 0.1, 0, 0, 0],
  butterflies: [0, 0, 0, 0.1, 0.35, 0.85, 1, 0.75, 0.2, 0, 0, 0],
  leaves: [0, 0, 0, 0, 0, 0, 0, 0.05, 0.25, 1, 0.75, 0.05],
  snow: [1, 0.75, 0.2, 0, 0, 0, 0, 0, 0, 0, 0.35, 0.85],
  seaLit: C('#fdfdff', '#fdfdff', '#fefefc', '#fffffb', '#fffffa', '#fffff8', '#fffef6', '#fffdf4', '#fffcf2', '#fffaf0', '#fbfbfb', '#fcfdff'),
  seaShade: C('#adb6e4', '#b0b6e2', '#b4b8e0', '#b6b8de', '#b8b8dc', '#bab8da', '#bcb6d8', '#bcb4d4', '#bcb2d0', '#bcb0cc', '#b4b4d8', '#acb6e4'),
  grade: C('#f6f8ff', '#f8f9fe', '#fdfdfa', '#fffffa', '#fffff8', '#fffef6', '#fffdf4', '#fffcf2', '#fffbf0', '#fffaee', '#fbfafa', '#f6f8ff'),
};
export function globalsAt(m) {
  const o = {};
  for (const k in G) o[k] = cyc(G[k], m);
  for (const k of ['mist', 'shower', 'rainbow', 'smoke', 'petals', 'fluff', 'butterflies', 'leaves', 'snow', 'cloudShadow', 'meltAspect']) o[k] = Math.max(0, Math.min(1, o[k]));
  // haystacks: appear with the mid-July cut, gone by October
  const hay = (x) => Math.max(0, Math.min(1, x));
  o.hay = m < 6.3 ? 0 : m < 7.2 ? hay((m - 6.3) / 0.9) : m < 8.6 ? 1 : hay(1 - (m - 8.6) / 1.2);
  // transhumance: 0 = flocks down in the valley, 1 = up on the high pastures
  o.trans = m < 5.0 ? 0 : m < 6.1 ? (m - 5.0) / 1.1 : m < 9.2 ? 1 : m < 10.1 ? 1 - (m - 9.2) / 0.9 : 0;
  // grazing in the valley (spring and late autumn) — stabled in deep winter
  o.lowGraze = m < 3.0 ? 0 : m < 3.6 ? (m - 3) / 0.6 : m < 10.6 ? 1 : m < 11.2 ? 1 - (m - 10.6) / 0.6 : 0;
  return o;
}

// ---------- words ----------
export const FRASES = [
  'gener · la plana sota la neu, ombres blaves i fumerals',
  'febrer · neu dura, cels nets i fred de llenya',
  'març · la neu es retira de la plana, els salzes treuen borrissol',
  "abril · ruixats, arc de Sant Martí i prats plens de pixallits",
  'maig · roselles als marges, els cirerers ja han florit',
  'juny · herba alta i fosca; els ramats pugen a la muntanya',
  "juliol · dalla i fenàs: la plana es torna d'or",
  'agost · paller a cada prat i cúmuls de tarda sobre el Cadí',
  'setembre · rebrot verd i boira prima sobre el Segre',
  "octubre · pollancres d'or, boires de matí, baixen els ramats",
  'novembre · fulles al vent i la primera neu als cims',
  'desembre · tot blanc; fum blau de les xemeneies',
];

// seasonal notes for the place card — [low/plain villages, high villages]
export const NOTES = [
  [['els carrers fan olor de llenya i les teulades porten barret de neu', 'les petjades a la neu expliquen qui ha passat de bon matí', 'el sol de migdia escalfa just els bancs de pedra de la plaça'],
    ['la neu arriba a mitja porta i el silenci es pot tallar', 'el fum de les xemeneies puja recte en el cel glaçat', 'els esquiadors baixen quan els pagesos encara dormen']],
  [['el gebre dibuixa falgueres als vidres de les finestres', 'el Segre corre fosc entre marges blancs', 'les vaques remuguen a l\'estable i esperen la primavera'],
    ['els carenals brillen com sucre sota el sol de febrer', 'les cornises de neu pengen de les teulades de pissarra', 'el vent escombra la neu dels colls cap a les obagues']],
  [['els prats treuen el cap de sota la neu, grocs i adormits', 'els salzes del riu s\'omplen de borrissol de plata', 'les primeres orenetes tornen al campanar'],
    ['la neu es fon primer a les solanes i aguanta a les obagues', 'els torrents baixen cantant de desglaç', 'el gall fer canta a la clariana del bosc']],
  [['els prats esclaten de pixallits i dents de lleó', 'un ruixat de tarda i, de sobte, l\'arc de Sant Martí', 'els cirerers i les pomeres floreixen rosa i blanc als horts'],
    ['les clapes de neu es fan petites a les obagues', 'els primers verds pugen tímids pels vessants', 'el desglaç fa córrer aigua per tots els recs']],
  [['les roselles encenen els marges dels camps de blat', 'el blat verd fa onades quan bufa el vent', 'les orenetes fan niu sota els ràfecs'],
    ['els prats de dalt s\'omplen de narcisos i botons d\'or', 'les vaques ensumen l\'herba nova al camí del poble', 'les últimes neus només queden a les canals']],
  [['l\'herba ja arriba al genoll i és plena de flors liles', 'els ramats surten de matinada cap a les pletes de dalt', 'per Sant Joan s\'encenen fogueres a les eres'],
    ['les esquelles tornen a sonar a les pletes', 'els gencianes pinten de blau els prats alts', 'el pastor obre la cabana i ventila l\'hivern']],
  [['es dalla l\'herba i la plana fa olor de fenc', 'el blat madur es torna d\'or abans de la sega', 'les tempestes de tarda refresquen el poble'],
    ['les vaques pasturen a l\'ombra dels pins negres', 'els núvols de tarda creixen com torres sobre els cims', 'l\'aigua dels estanys és freda fins i tot al migdia']],
  [['els pallers rodons s\'arrengleren als prats segats', 'les festes majors omplen les places de música', 'les nits ja són fresques i les estrelles molt a prop'],
    ['els ramats pugen fins als colls més alts', 'els nabius maduren entre els rododèndrons', 'el bestiar busca els darrers prats verds de la carena']],
  [['l\'herba rebrota verda després de la dalla', 'la boira de matí s\'aixeca a poc a poc del riu', 'les pomes es cullen a les eres dels masos'],
    ['els bolets surten al bosc després de les pluges', 'el pastor compta les ovelles abans de baixar', 'les nits glacen ja l\'herba de les pletes']],
  [['els pollancres del Segre s\'encenen d\'or', 'baixen els ramats i les esquelles omplen el carrer', 'la boira dorm a la plana fins a mig matí'],
    ['els vessants es tornen de bronze i de rovell', 'els primers gebres blanquegen els prats', 'les vaques baixen del port amb el pelatge espès']],
  [['les fulles volen pels carrers i s\'amunteguen als portals', 'les xemeneies tornen a fumar a la tarda', 'els camps llaurats esperen la neu'],
    ['la primera neu enfarina els cims del voltant', 'els bedolls del bosc cremen de groc i coure', 'els camins de muntanya queden en silenci']],
  [['tot el poble és blanc i les ombres són blaves', 'el pessebre il·lumina l\'església a la vesprada', 'la llenya cruix a les llars i el fum puja dret'],
    ['la neu tapa els camins i les tanques', 'els avets semblen ensucrats', 'les pistes s\'obren i el poble es desperta d\'hora']],
];
