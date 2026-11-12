// Offline render of a full wind of the box (for testing): returns {L, R, sr, log}.
import { loadData } from './data.js';
import { buildTune, STEPS } from './tune.js';
import { BoxAudio, makeRun, scheduleWindow } from './audio.js';
import { indexTune } from './engine.js';

export async function renderOffline({ seconds = 30, steps = 96, startPos = 0, base = 0.24, sr = 44100 } = {}) {
  const d = await loadData();
  const tune = indexTune(buildTune({ heightAt: d.heightAt, fieldRing: d.scene.fieldRing, fieldEdges: d.scene.fieldEdges, villages: d.scene.villages }));
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * sr), sr);
  const audio = new BoxAudio(ctx, tune.teeth, tune.bells.map((b) => b.midi));
  const run = makeRun(startPos, 0.3, steps, base);
  const log = [];
  for (let p = Math.ceil(startPos * 2) / 2; p <= startPos + steps; p += 0.5) {
    const t = run.timeOf(p); if (t < 0 || t > seconds) continue;
    const s = ((p % STEPS) + STEPS) % STEPS;
    if (Number.isInteger(s)) for (const e of tune.byStep[s]) log.push([+t.toFixed(4), e.midi, e.voice, +run.rateAt(p).toFixed(4)]);
    const b = tune.bellBySlot.get(s); if (b) log.push([+(t + 0.004).toFixed(4), b.midi, 'bell:' + b.names.join('/'), +run.rateAt(p).toFixed(4)]);
  }
  scheduleWindow(audio, tune, run, 0, seconds, STEPS);
  const buf = await ctx.startRendering();
  return { L: buf.getChannelData(0), R: buf.getChannelData(1), sr, log, teeth: tune.teeth, chord: tune.chord, end: run.end };
}
