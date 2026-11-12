// The melody of the valley.
// One turn of the platform = one turn of the pinned cylinder = 16 bars of 3/4 in eighths (96 steps).
// At step k the direction of the valley facing the front of the box is α_k = π/2 + 2πk/96 (platform coords).
//  · melody   = the highest crest in that direction (the ridgeline the box shows you as it turns),
//               mapped onto D major pentatonic; summits make notes, flat ridges make rests;
//  · harmony  = the plain's field pattern on a ring around Puigcerdà (brightness → chord, hedges → rhythm);
//  · bells    = villages of priority ≥ 2, struck by pegs on the rim as they pass the front.

export const STEPS = 96;
export const BAR = 6;
export const frontAngle = (pos) => Math.PI / 2 + (2 * Math.PI * pos) / STEPS;

const MEL = [71, 74, 76, 78, 81, 83, 86, 88, 90, 93]; // B4 … A6, D major pentatonic
const CHORDS = {
  D: { pcs: [2, 6, 9], bass: 50, dy: [[66, 69], [62, 66]] },
  G: { pcs: [7, 11, 2], bass: 55, dy: [[67, 71], [62, 67]] },
  Bm: { pcs: [11, 2, 6], bass: 59, dy: [[62, 66], [66, 71]] },
  Em: { pcs: [4, 7, 11], bass: 52, dy: [[64, 67], [67, 71]] },
  A: { pcs: [9, 1, 4], bass: 57, dy: [[64, 69], [61, 64]] },
};

export function buildTune({ heightAt, fieldRing, fieldEdges, villages }) {
  // ---- ridge profile: 4 samples per step
  const FINE = STEPS * 4, prof = new Float32Array(FINE);
  for (let j = 0; j < FINE; j++) {
    const a = frontAngle(j / 4); let mx = 0;
    for (let r = 0.2; r <= 0.93; r += 0.01) mx = Math.max(mx, heightAt(r * Math.cos(a), r * Math.sin(a)));
    prof[j] = mx;
  }
  const sorted = Array.from(prof).sort((a, b) => a - b);
  const lo = sorted[Math.floor(FINE * 0.04)], hi = sorted[Math.floor(FINE * 0.97)];
  const norm = (h) => Math.max(0, Math.min(1, (h - lo) / (hi - lo)));
  const P = new Float32Array(STEPS), summit = new Uint8Array(STEPS), rough = new Float32Array(STEPS);
  for (let k = 0; k < STEPS; k++) {
    let s = 0; for (let q = 0; q < 4; q++) s += prof[k * 4 + q]; P[k] = norm(s / 4);
    for (let q = 0; q < 4; q++) {
      const j = k * 4 + q, a = prof[(j - 1 + FINE) % FINE], b = prof[j], c = prof[(j + 1) % FINE];
      rough[k] += Math.abs(a - 2 * b + c);
      // a summit: local max with some prominence within ±6 samples
      if (b >= a && b >= c) {
        let m = Infinity; for (let d = -6; d <= 6; d++) m = Math.min(m, prof[(j + d + FINE) % FINE]);
        if (b - m > 45) summit[k]++;
      }
    }
  }
  const rs = Array.from(rough).sort((a, b) => a - b), rMed = rs[48], r75 = rs[72];

  // ---- chords from the field ring (one per bar), shaped into phrases
  const bars = STEPS / BAR, chord = [];
  const pick = ['Bm', 'G', 'D', 'Em', 'G', 'D'];
  for (let b = 0; b < bars; b++) {
    let s = 0; for (let k = 0; k < BAR; k++) s += fieldRing[b * BAR + k]; s /= BAR;
    chord.push(pick[Math.max(0, Math.min(pick.length - 1, Math.floor((s - 0.35) / 0.1)))]);
  }
  chord[0] = 'D'; chord[3] = 'A'; chord[7] = 'D'; chord[8] = 'G'; chord[11] = 'A'; chord[14] = 'A'; chord[15] = 'D';
  for (let b = 1; b < bars; b++) if (chord[b] === chord[b - 1] && chord[b] !== 'D' && b % 4 !== 3) chord[b] = chord[b] === 'G' ? 'Em' : 'G';

  const events = []; // {step, midi, vel, voice:'mel'|'acc'}
  // ---- melody
  let prev = 4;
  const nearestChordTone = (idx, pcs) => {
    let best = idx, bd = 99;
    for (let i = 0; i < MEL.length; i++) if (pcs.includes(MEL[i] % 12)) { const d = Math.abs(i - idx) + (i < idx ? 0.1 : 0); if (d < bd) { bd = d; best = i; } }
    return best;
  };
  for (let k = 0; k < STEPS; k++) {
    const b = Math.floor(k / BAR), pos = k % BAR, ch = CHORDS[chord[b]];
    const phraseEnd = b % 4 === 3, last = b === bars - 1;
    let play;
    if (pos === 0) play = true;
    else if (last) play = false;
    else if (phraseEnd) play = pos === 2;
    else if (pos === 2 || pos === 4) play = summit[k] > 0 || Math.abs(P[k] - P[k - 1]) > 0.07 || rough[k] > rMed;
    else play = summit[k] > 0 && rough[k] > r75;
    if (!play) continue;
    // the crest height sets the register; its local shape (detail against a ±8-step mean) the contour
    let m8 = 0; for (let d = -8; d <= 8; d++) m8 += P[(k + d + STEPS) % STEPS]; m8 /= 17;
    const val = 0.55 * P[k] + 0.25 + 2.6 * (P[k] - m8);
    let idx = Math.round(Math.max(0, Math.min(1, val)) * (MEL.length - 1));
    while (idx - prev > 4) idx -= 5; while (prev - idx > 4) idx += 5; // stay within a fifth: fold by octaves
    idx = Math.max(0, Math.min(MEL.length - 1, idx));
    if (pos === 0 || phraseEnd) idx = nearestChordTone(idx, ch.pcs);
    if (idx === prev && pos !== 0) { // no droning: step the way the ridge is going
      const slope = P[k] - P[(k - 1 + STEPS) % STEPS];
      let dir = slope > 0.004 ? 1 : slope < -0.004 ? -1 : (k % 4 < 2 ? 1 : -1);
      if (idx + dir < 0 || idx + dir >= MEL.length) dir = -dir;
      idx += dir;
      if (phraseEnd) idx = nearestChordTone(idx, ch.pcs);
    }
    if (last) idx = prev >= 4 ? 6 : 1; // home: D6 or D5
    prev = idx;
    events.push({ step: k, midi: MEL[idx], vel: pos === 0 ? 1 : 0.82, voice: 'mel' });
  }
  // ---- accompaniment (waltz: bass on 1, dyads on 2 and 3; hedges add pickup notes)
  for (let b = 0; b < bars; b++) {
    const ch = CHORDS[chord[b]], k0 = b * BAR;
    let edges = 0; for (let k = 0; k < BAR; k++) edges += fieldEdges[k0 + k];
    const dy = ch.dy[b % 2];
    events.push({ step: k0, midi: ch.bass, vel: 0.5, voice: 'acc' });
    if (b === bars - 1) { events.push({ step: k0, midi: 62, vel: 0.5, voice: 'acc' }); continue; }
    for (const m of dy) events.push({ step: k0 + 2, midi: m, vel: 0.32, voice: 'acc' });
    if (edges >= 2 || b % 4 !== 3) for (const m of dy) events.push({ step: k0 + 4, midi: m, vel: 0.27, voice: 'acc' });
    if (fieldEdges[k0 + 5] >= 2 && b % 4 !== 3) events.push({ step: k0 + 5, midi: ch.bass + 7 <= 59 ? ch.bass + 7 : ch.bass - 5 + 12, vel: 0.28, voice: 'acc' });
  }
  // de-duplicate identical pitch on the same step
  const seen = new Set();
  const ev = events.filter((e) => { const key = e.step * 200 + e.midi; if (seen.has(key)) return false; seen.add(key); return true; });
  ev.sort((a, b) => a.step - b.step || a.midi - b.midi);

  // ---- the comb: every distinct pitch used gets a tooth, low notes on the left
  const teeth = [...new Set(ev.map((e) => e.midi))].sort((a, b) => a - b);
  for (const e of ev) e.tooth = teeth.indexOf(e.midi);

  // ---- bells for the villages (priority ≥ 2), quantised to sixteenths
  const vs = villages.filter((v) => v.pr >= 2);
  const alts = vs.map((v) => v.alt).sort((a, b) => a - b);
  const slots = new Map();
  for (const v of vs) {
    let a = Math.atan2(v.v, v.u) - Math.PI / 2; a = ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
    let pos = Math.round((a / (2 * Math.PI)) * STEPS * 2) / 2;
    if (pos >= STEPS) pos -= STEPS;
    const b = Math.floor(pos / BAR), ch = CHORDS[chord[b]];
    // bell pitch: a chord tone between A5 and A7, higher for higher villages
    const cand = []; for (let m = 81; m <= 105; m++) if (ch.pcs.includes(m % 12)) cand.push(m);
    const rank = alts.indexOf(v.alt) / Math.max(1, alts.length - 1);
    const midi = cand[Math.min(cand.length - 1, Math.floor(rank * (cand.length - 0.01)))];
    v.bellMidi = midi; v.bellPos = pos;
    const s = slots.get(pos);
    if (s) { s.names.push(v.name); s.pr = Math.max(s.pr, v.pr); if (v.pr > s.prMidi) { s.midi = midi; s.prMidi = v.pr; } }
    else slots.set(pos, { pos, midi, pr: v.pr, prMidi: v.pr, names: [v.name] });
  }
  const bells = [...slots.values()].sort((a, b) => a.pos - b.pos);
  return { events: ev, teeth, bells, chord, profile: P, summit };
}

export const midiToHz = (m) => 440 * 2 ** ((m - 69) / 12);
