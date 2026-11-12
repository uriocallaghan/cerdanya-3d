// Small shared helpers between the page and the offline renderer.
import { STEPS } from './tune.js';
export function indexTune(tune) {
  tune.byStep = Array.from({ length: STEPS }, () => []);
  for (const e of tune.events) tune.byStep[e.step].push(e);
  tune.bellBySlot = new Map(tune.bells.map((b) => [b.pos, b]));
  return tune;
}
