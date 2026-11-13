// 2027 calendar data: day grid (Monday first), moon phases (Meeus, ch. 49, main terms), holidays, saints.
export const YEAR = 2027;
export const MONTHS = ['Gener', 'Febrer', 'Març', 'Abril', 'Maig', 'Juny', 'Juliol', 'Agost', 'Setembre', 'Octubre', 'Novembre', 'Desembre'];
export const WEEK = ['Dl', 'Dt', 'Dc', 'Dj', 'Dv', 'Ds', 'Dg'];

// public holidays in Catalonia, 2027 (month index → days)
export const HOLIDAYS = { 0: [1, 6], 2: [26, 29], 4: [1], 5: [24], 7: [15], 8: [11], 9: [12], 10: [1], 11: [6, 8, 25, 26] };

export const SAINTS = [
  [[17, 'Sant Antoni Abat, beneïda dels animals'], [20, 'Sant Sebastià']],
  [[2, 'la Candelera'], [3, 'Sant Blai'], [5, 'Santa Àgata']],
  [[19, 'Sant Josep'], [28, 'Pasqua Florida']],
  [[23, 'Sant Jordi'], [27, 'Mare de Déu de Montserrat']],
  [[15, 'Sant Isidre, patró dels pagesos'], [16, 'Pasqua Granada']],
  [[24, 'Sant Joan'], [29, 'Sant Pere']],
  [[25, 'Sant Jaume'], [26, 'Santa Anna']],
  [[10, 'Sant Llorenç'], [15, "l'Assumpció"], [16, 'Sant Roc']],
  [[8, 'la Mare de Déu'], [11, 'la Diada'], [29, 'Sant Miquel']],
  [[12, 'el Pilar'], [18, 'Sant Lluc'], [28, 'Sant Simó']],
  [[1, 'Tots Sants'], [11, 'Sant Martí'], [30, 'Sant Andreu']],
  [[13, 'Santa Llúcia'], [25, 'Nadal'], [26, 'Sant Esteve']],
];

const rad = (d) => (d * Math.PI) / 180;
function phaseJDE(k) {
  const T = k / 1236.85;
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T;
  const E = 1 - 0.002516 * T;
  const M = rad(2.5534 + 29.1053567 * k), Mp = rad(201.5643 + 385.81693528 * k), F = rad(160.7108 + 390.67050284 * k);
  const fr = ((k % 1) + 1) % 1;
  if (fr < 0.01) {
    jde += -0.4072 * Math.sin(Mp) + 0.17241 * E * Math.sin(M) + 0.01608 * Math.sin(2 * Mp) + 0.01039 * Math.sin(2 * F) + 0.00739 * E * Math.sin(Mp - M) - 0.00514 * E * Math.sin(Mp + M) + 0.00208 * E * E * Math.sin(2 * M);
  } else if (Math.abs(fr - 0.5) < 0.01) {
    jde += -0.40614 * Math.sin(Mp) + 0.17302 * E * Math.sin(M) + 0.01614 * Math.sin(2 * Mp) + 0.01043 * Math.sin(2 * F) + 0.00734 * E * Math.sin(Mp - M) - 0.00515 * E * Math.sin(Mp + M) + 0.00209 * E * E * Math.sin(2 * M);
  } else {
    jde += -0.62801 * Math.sin(Mp) + 0.17172 * E * Math.sin(M) - 0.01183 * E * Math.sin(Mp + M) + 0.00862 * Math.sin(2 * Mp) + 0.00804 * Math.sin(2 * F) + 0.00454 * E * Math.sin(Mp - M) + 0.00204 * E * E * Math.sin(2 * M);
    const W = 0.00306 - 0.00038 * E * Math.cos(M) + 0.00026 * Math.cos(Mp) - 0.00002 * Math.cos(Mp - M) + 0.00002 * Math.cos(Mp + M) + 0.00002 * Math.cos(2 * F);
    jde += fr < 0.5 ? W : -W;
  }
  return jde;
}
// local date (Europe/Madrid) of each phase in 2027 → { 'm-d': phase } with phase 0 new, 1 first q, 2 full, 3 last q
export function moonPhases() {
  const out = {};
  const k0 = Math.floor((YEAR - 2000) * 12.3685) - 2;
  for (let k = k0; k < k0 + 16; k++) for (let q = 0; q < 4; q++) {
    const jde = phaseJDE(k + q / 4) - 69 / 86400;
    const ms = (jde - 2440587.5) * 86400000;
    const utc = new Date(ms);
    // CET / CEST (last Sunday of March 01:00 UTC → last Sunday of October 01:00 UTC)
    const dstStart = Date.UTC(YEAR, 2, 28, 1), dstEnd = Date.UTC(YEAR, 9, 31, 1);
    const local = new Date(ms + (ms >= dstStart && ms < dstEnd ? 2 : 1) * 3600000);
    if (local.getUTCFullYear() !== YEAR) continue;
    out[`${local.getUTCMonth()}-${local.getUTCDate()}`] = q;
    void utc;
  }
  return out;
}
export function monthGrid(m) {
  const first = new Date(Date.UTC(YEAR, m, 1)).getUTCDay(); // 0 Sunday
  const lead = (first + 6) % 7, days = new Date(Date.UTC(YEAR, m + 1, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(d);
  return { cells, rows: Math.ceil(cells.length / 7), lead };
}
