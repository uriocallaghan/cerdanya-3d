// Synthesised summer-shower soundscape (WebAudio, starts only after a user gesture).
export class Sound {
  constructor() { this.ctx = null; this.muted = false; this.lastDrip = 0; }
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.9; this.master.connect(ctx.destination);
    // 3 s of pink-ish noise, looped
    const len = ctx.sampleRate * 3, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526;
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.16;
    }
    const src = (rate = 1, offset = 0) => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.playbackRate.value = rate; s.start(0, offset); return s; };
    // soft hiss
    const h = src(1, 0), hp = ctx.createBiquadFilter(), lp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = 500; lp.type = 'lowpass'; lp.frequency.value = 5200;
    this.hiss = ctx.createGain(); this.hiss.gain.value = 0;
    h.connect(hp).connect(lp).connect(this.hiss).connect(this.master);
    // patter on leaves
    const p = src(1.37, 1.1), bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 0.8;
    this.patter = ctx.createGain(); this.patter.gain.value = 0;
    p.connect(bp).connect(this.patter).connect(this.master);
    // the river murmur (after the rain)
    const r = src(0.6, 2), rl = ctx.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 420;
    this.river = ctx.createGain(); this.river.gain.value = 0;
    r.connect(rl).connect(this.river).connect(this.master);
  }
  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.9, this.ctx.currentTime, 0.08);
  }
  update(rain, flow) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.hiss.gain.setTargetAtTime(rain * 0.42, t, 0.25);
    this.patter.gain.setTargetAtTime(rain * 0.22, t, 0.35);
    this.river.gain.setTargetAtTime(Math.min(0.5, flow * 0.5), t, 0.8);
  }
  drip(strength = 1) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime; if (t - this.lastDrip < 0.05) return; this.lastDrip = t;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    const f = 900 + Math.random() * 1900;
    o.type = 'sine'; o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.55, t + 0.09);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.05 * strength, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.14);
  }
  chirp() { // a small bird when the sun comes back
    if (!this.ctx || this.muted) return;
    const t0 = this.ctx.currentTime + Math.random() * 0.2, n = 2 + Math.floor(Math.random() * 3), base = 2600 + Math.random() * 1400;
    for (let k = 0; k < n; k++) {
      const t = t0 + k * (0.11 + Math.random() * 0.05);
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = 'sine'; o.frequency.setValueAtTime(base, t); o.frequency.exponentialRampToValueAtTime(base * 1.45, t + 0.04); o.frequency.exponentialRampToValueAtTime(base * 0.9, t + 0.08);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.035, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.1);
    }
  }
}
