// Synthesised sound: the burner's roar, a soft breeze, a far-off bell now and then.
export class Sound {
  constructor() { this.ctx = null; this.burn = 0; }
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; b = 0.97 * b + 0.03 * w; d[i] = w * 0.5 + b * 2.5; }
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.start(); return s; };
    this.master = ctx.createGain(); this.master.gain.value = 0.9; this.master.connect(ctx.destination);
    // burner: two filtered noise bands + a low rumble
    const n1 = noise();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.5;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1800;
    this.burnGain = ctx.createGain(); this.burnGain.gain.value = 0;
    n1.connect(bp); bp.connect(lp); lp.connect(this.burnGain); this.burnGain.connect(this.master);
    const n2 = noise();
    const lp2 = ctx.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 160;
    this.rumble = ctx.createGain(); this.rumble.gain.value = 0;
    n2.connect(lp2); lp2.connect(this.rumble); this.rumble.connect(this.master);
    this.hiss = bp;
    // breeze
    const n3 = noise();
    const bp3 = ctx.createBiquadFilter(); bp3.type = 'bandpass'; bp3.frequency.value = 380; bp3.Q.value = 1.2;
    const g3 = ctx.createGain(); g3.gain.value = 0.035;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07; const lg = ctx.createGain(); lg.gain.value = 0.025;
    lfo.connect(lg); lg.connect(g3.gain); lfo.start();
    const lfo2 = ctx.createOscillator(); lfo2.frequency.value = 0.05; const lg2 = ctx.createGain(); lg2.gain.value = 140;
    lfo2.connect(lg2); lg2.connect(bp3.frequency); lfo2.start();
    n3.connect(bp3); bp3.connect(g3); g3.connect(this.master);
    this.nextBell = ctx.currentTime + 6;
  }
  setBurn(on) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.burnGain.gain.cancelScheduledValues(t); this.rumble.gain.cancelScheduledValues(t);
    this.burnGain.gain.setTargetAtTime(on ? 0.5 : 0, t, on ? 0.04 : 0.12);
    this.rumble.gain.setTargetAtTime(on ? 0.9 : 0, t, on ? 0.06 : 0.18);
    if (on) { this.hiss.frequency.setValueAtTime(380, t); this.hiss.frequency.linearRampToValueAtTime(560, t + 0.25); }
  }
  // occasional sheep/cow bell when flying low over pastures
  tick(nearFlock) {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const t = this.ctx.currentTime;
    if (t < this.nextBell) return;
    this.nextBell = t + 1.2 + Math.random() * (nearFlock ? 3 : 14);
    if (!nearFlock && Math.random() < 0.7) return;
    const f = 620 + Math.random() * 380;
    for (const [mul, gain, dec] of [[1, 0.05, 1.2], [2.76, 0.025, 0.6], [5.4, 0.012, 0.3]]) {
      const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * mul;
      const g = this.ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * (nearFlock ? 1 : 0.5), t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dec);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dec + 0.05);
    }
  }
  pause(p) { if (!this.ctx) return; p ? this.ctx.suspend() : this.ctx.resume(); }
}
