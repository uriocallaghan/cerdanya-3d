// Music-box sound: every comb tooth is synthesised once into an AudioBuffer (additive synthesis of a
// clamped steel cantilever: tuned fundamental + a slightly detuned twin for shimmer, the inharmonic
// 2nd/3rd bending modes with fast decays, and the pin's tiny click), then played by
// AudioBufferSourceNodes scheduled on the WebAudio clock. playbackRate gives the spring's pitch sag.
// The wooden case is a couple of filters and a short synthetic room reverb.
import { midiToHz } from './tune.js';

function rngf(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export function synthTooth(sr, midi, seed = 1, kind = 'comb') {
  const f = midiToHz(midi), r = rngf(seed * 977 + midi);
  const detune = 2 ** (((r() - 0.5) * 6) / 1200); // ±3 cents: no two teeth perfectly in tune
  const f0 = f * detune;
  let partials, dur;
  if (kind === 'bell') {
    // a small cast bell: hum, prime, tierce-ish and bright inharmonic upper partials
    const T = Math.min(3.2, Math.max(1.4, 2.6 * (1200 / f) ** 0.35));
    partials = [[1, 1, T], [2.0, 0.45, T * 0.7], [2.42, 0.32, T * 0.5], [3.0, 0.18, T * 0.35], [4.16, 0.22, T * 0.22], [5.43, 0.12, T * 0.15], [6.8, 0.06, 0.12]];
    dur = T * 1.15;
  } else {
    const T = Math.min(3.6, Math.max(0.75, 1.5 * (880 / f) ** 0.62)); // ~-60 dB time of the fundamental
    partials = [
      [1, 1, T], [1.0016 + r() * 0.0008, 0.32, T * 0.82], [2.0, 0.045, T * 0.28],
      [5.93 + r() * 0.12, 0.2, 0.22], [9.6, 0.05, 0.09], [13.8 + r() * 0.3, 0.07, 0.045], [17.5, 0.025, 0.03],
    ];
    dur = T * 1.02;
  }
  const n = Math.ceil(dur * sr), out = new Float32Array(n);
  for (const [ratio, amp, t60] of partials) {
    const fr = f0 * ratio; if (fr > sr * 0.45) continue;
    const w = (2 * Math.PI * fr) / sr, k = Math.exp(-6.9 / (t60 * sr)), ph = r() * 6.28;
    // recursive oscillator (rotation) for speed
    let c = Math.cos(ph), s = Math.sin(ph); const cw = Math.cos(w), sw = Math.sin(w); let a = amp;
    const m = Math.min(n, Math.ceil(t60 * 1.2 * sr));
    for (let i = 0; i < m; i++) {
      out[i] += a * s;
      const c2 = c * cw - s * sw; s = s * cw + c * sw; c = c2; a *= k;
    }
  }
  // attack: 1.5 ms rise (the pin lifts the tooth, then lets it go) + a filtered click
  const att = Math.floor(0.0015 * sr);
  for (let i = 0; i < att; i++) out[i] *= i / att;
  if (kind !== 'bell') {
    let lp = 0, hp = 0; const nc = Math.floor(0.008 * sr);
    for (let i = 0; i < nc; i++) {
      const x = (r() * 2 - 1) * Math.exp(-i / (0.0016 * sr));
      lp += 0.35 * (x - lp); const y = x - lp; hp = y; // crude high-pass
      out[i] += hp * 0.18;
    }
  } else {
    // the hammer: a soft thump
    for (let i = 0; i < Math.floor(0.01 * sr); i++) out[i] += (r() * 2 - 1) * 0.05 * Math.exp(-i / (0.002 * sr));
  }
  // fade out the tail
  const fo = Math.floor(0.05 * sr);
  for (let i = 0; i < fo; i++) out[n - 1 - i] *= i / fo;
  // normalise to a common loudness (fundamental amplitude ~ 1)
  return out;
}

function makeIR(ctx, seconds = 2.1) {
  const sr = ctx.sampleRate, n = Math.floor(seconds * sr), b = ctx.createBuffer(2, n, sr), r = rngf(5);
  for (let ch = 0; ch < 2; ch++) {
    const d = b.getChannelData(ch); let lp = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, x = r() * 2 - 1;
      const cut = 0.55 * Math.exp(-t * 2.2) + 0.05; // brighter early, darker late
      lp += cut * (x - lp);
      d[i] = lp * Math.exp(-t * 3.1) * (t < 0.012 ? t / 0.012 : 1);
    }
    // a few early reflections off a tabletop and walls
    for (const [tt, g] of [[0.011, 0.5], [0.019, 0.35], [0.031, 0.25], [0.047, 0.18]]) d[Math.floor((tt + ch * 0.002) * sr)] += g;
  }
  return b;
}

export class BoxAudio {
  constructor(ctx, teeth, bellMidis) {
    this.ctx = ctx;
    const sr = ctx.sampleRate;
    // tooth and bell samples are synthesised lazily (warm() spreads the work over frames)
    this.buffers = new Array(teeth.length).fill(null);
    this.bellBuffers = new Map();
    this.bellTodo = [...new Set(bellMidis)];
    this.teeth = teeth;
    // chain: voices → case (body) → [dry, reverb] → compressor → master
    const body = ctx.createBiquadFilter(); body.type = 'peaking'; body.frequency.value = 280; body.Q.value = 0.9; body.gain.value = 2.5;
    const lid = ctx.createBiquadFilter(); lid.type = 'highshelf'; lid.frequency.value = 7000; lid.gain.value = -4;
    const low = ctx.createBiquadFilter(); low.type = 'highpass'; low.frequency.value = 90;
    body.connect(lid); lid.connect(low);
    const dry = ctx.createGain(); dry.gain.value = 0.82;
    const wet = ctx.createGain(); wet.gain.value = 0.3;
    const conv = ctx.createConvolver(); conv.buffer = makeIR(ctx);
    low.connect(dry); low.connect(conv); conv.connect(wet);
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 3; comp.attack.value = 0.004; comp.release.value = 0.25; comp.knee.value = 8;
    dry.connect(comp); wet.connect(comp);
    this.master = ctx.createGain(); this.master.gain.value = 0.9;
    comp.connect(this.master); this.master.connect(ctx.destination);
    this.input = body;
    this.live = []; // scheduled sources (for cancelling)
    this.noise = this.toBuffer((() => { const n = Math.floor(sr * 0.03), a = new Float32Array(n), r = rngf(9); for (let i = 0; i < n; i++) a[i] = (r() * 2 - 1) * Math.exp(-i / (sr * 0.004)); return a; })());
  }
  tooth(i) { return this.buffers[i] || (this.buffers[i] = this.toBuffer(synthTooth(this.ctx.sampleRate, this.teeth[i], i + 3))); }
  bellBuf(m) { if (!this.bellBuffers.has(m)) this.bellBuffers.set(m, this.toBuffer(synthTooth(this.ctx.sampleRate, m, 77, 'bell'))); return this.bellBuffers.get(m); }
  warm(n = 2) { // synthesise up to n missing samples; returns true when everything is ready
    for (let i = 0; i < this.buffers.length && n > 0; i++) if (!this.buffers[i]) { this.tooth(i); n--; }
    while (n > 0 && this.bellTodo.length) { this.bellBuf(this.bellTodo.pop()); n--; }
    return n > 0;
  }
  toBuffer(arr) { const b = this.ctx.createBuffer(1, arr.length, this.ctx.sampleRate); b.copyToChannel(arr, 0); return b; }
  play(buf, t, vel, rate = 1, pan = 0) {
    const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = buf; src.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = vel;
    let node = g;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); node = p; }
    src.connect(g); node.connect(this.input);
    src.start(Math.max(t, ctx.currentTime));
    const rec = { src, t };
    this.live.push(rec);
    src.onended = () => { const i = this.live.indexOf(rec); if (i >= 0) this.live.splice(i, 1); src.disconnect(); g.disconnect(); if (node !== g) node.disconnect(); };
    return src;
  }
  note(tooth, t, vel, rate = 1) {
    const pan = (tooth / Math.max(1, this.teeth.length - 1) - 0.5) * 0.7;
    return this.play(this.tooth(tooth), t, vel * 0.3, rate, pan);
  }
  bell(midi, t, vel, rate = 1) { return this.play(this.bellBuf(midi), t, vel * 0.16, rate, 0.15); }
  click(t, vel = 0.2) { return this.play(this.noise, t, vel, 0.8 + Math.random() * 0.4, 0.3); }
  cancelAfter(t) {
    for (const rec of this.live.slice()) if (rec.t > t + 0.005) { try { rec.src.stop(); } catch { /* not started */ } }
  }
  setMuted(m) { const g = this.master.gain, now = this.ctx.currentTime; g.cancelScheduledValues(now); g.setTargetAtTime(m ? 0 : 0.9, now, 0.05); }
}

// ---- the spring: a run of N steps from a starting position; speed holds, then sags and stops
export function makeRun(startPos, t0, steps, base, opts = {}) {
  const T = new Float64Array(steps + 1), rate = new Float32Array(steps + 1);
  T[0] = t0;
  for (let k = 0; k < steps; k++) {
    const f = 1 - k / steps; // remaining spring
    let sp = f < 0.16 ? Math.max(0.2, (f / 0.16) ** 0.7) : 1;
    sp *= 0.95 + 0.05 * f; // the slow overall decline
    if (k < 2 && !opts.noRamp) sp *= 0.6 + 0.2 * k; // the governor catching up
    rate[k] = 1 - 0.018 * (1 - Math.min(1, sp)); // pitch sag
    T[k + 1] = T[k] + base / sp;
  }
  rate[steps] = rate[steps - 1];
  return {
    startPos, steps, T, rate, t0, end: T[steps],
    timeOf(pos) { // absolute pos → time
      const x = pos - startPos; if (x < 0) return -1; const k = Math.floor(x); if (k >= steps) return -1;
      return T[k] + (x - k) * (T[k + 1] - T[k]);
    },
    rateAt(pos) { const k = Math.max(0, Math.min(steps, Math.floor(pos - startPos))); return rate[k]; },
    posAt(t) {
      if (t <= T[0]) return startPos;
      if (t >= T[steps]) return startPos + steps;
      let lo = 0, hi = steps; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (T[m] <= t) lo = m; else hi = m; }
      const fr = (t - T[lo]) / (T[lo + 1] - T[lo]);
      // ease within the final step so it settles instead of halting
      return startPos + lo + fr;
    },
  };
}

// Schedule all tune events of a run in [from, to) seconds. Returns number scheduled.
export function scheduleWindow(audio, tune, run, fromT, toT, STEPS, opts = {}) {
  let count = 0;
  const p0 = Math.floor(run.posAt(fromT) * 2) / 2, p1 = run.posAt(toT);
  for (let p = Math.ceil(p0 * 2) / 2; p <= p1 + 1e-9; p += 0.5) {
    const t = run.timeOf(p); if (t < fromT || t >= toT) continue;
    const s = ((p % STEPS) + STEPS) % STEPS, rate = run.rateAt(p);
    if (Number.isInteger(s)) for (const e of tune.byStep[s]) { audio.note(e.tooth, t, e.vel, rate); count++; }
    const b = tune.bellBySlot.get(s);
    if (b && !opts.noBells) { audio.bell(b.midi, t + 0.004, b.pr >= 3 ? 0.95 : 0.6, rate); count++; }
  }
  return count;
}
