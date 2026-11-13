// Synthesised sound (WebAudio, created on the first tap): many small sheep
// bells mixed through one bus, the bell-wether's deeper bell, the shepherd's
// whistle, a short bark, and a faint breeze.
export class Sound {
  constructor() { this.ctx = null; this.on = true; this.lastHit = 0; }
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.on ? 0.9 : 0; this.master.connect(c.destination);
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 4; comp.connect(this.master);
    this.bus = c.createGain(); this.bus.gain.value = 0.5; this.bus.connect(comp);
    // a little room: short feedback delay
    const dl = c.createDelay(0.5); dl.delayTime.value = 0.11; const fb = c.createGain(); fb.gain.value = 0.25; const lp = c.createBiquadFilter(); lp.frequency.value = 2600;
    this.bus.connect(dl); dl.connect(lp); lp.connect(fb); fb.connect(dl); lp.connect(comp);
    // breeze
    const len = c.sampleRate * 2, nb = c.createBuffer(1, len, c.sampleRate), d = nb.getChannelData(0);
    let b = 0; for (let i = 0; i < len; i++) { b = b * 0.985 + (Math.random() * 2 - 1) * 0.015; d[i] = b * 3; }
    const ns = c.createBufferSource(); ns.buffer = nb; ns.loop = true;
    const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 500; nf.Q.value = 0.6;
    this.wind = c.createGain(); this.wind.gain.value = 0.05;
    const lfo = c.createOscillator(), lg = c.createGain(); lfo.frequency.value = 0.07; lg.gain.value = 0.035; lfo.connect(lg); lg.connect(this.wind.gain); lfo.start();
    ns.connect(nf); nf.connect(this.wind); this.wind.connect(comp); ns.start();
    this.noise = nb;
  }
  setOn(v) { this.on = v; if (this.master) this.master.gain.setTargetAtTime(v ? 0.9 : 0, this.ctx.currentTime, 0.1); }
  get ready() { return this.ctx && this.ctx.state === 'running' && this.on; }
  // one clank of a sheep bell: inharmonic partials with fast decay
  bell(freq, gain, pan, big) {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime + Math.random() * 0.02;
    const out = c.createGain(); out.gain.value = gain;
    const p = c.createStereoPanner ? c.createStereoPanner() : null;
    if (p) { p.pan.value = Math.max(-1, Math.min(1, pan)); out.connect(p); p.connect(this.bus); } else out.connect(this.bus);
    const parts = big ? [[1, 1, 1.4], [2.02, 0.5, 0.9], [2.76, 0.4, 0.6], [5.4, 0.15, 0.25]] : [[1, 1, 0.45], [2.76, 0.55, 0.22], [5.4, 0.3, 0.1], [8.9, 0.12, 0.05]];
    for (const [m, a, dec] of parts) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.value = freq * m * (1 + (Math.random() - 0.5) * 0.004);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0008, t + dec);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + dec + 0.05);
    }
    // clapper click
    const s = c.createBufferSource(); s.buffer = this.noise; const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 3000;
    const g = c.createGain(); g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random()); s.stop(t + 0.05);
  }
  whistle() {
    if (!this.ready) return;
    const c = this.ctx, t = c.currentTime;
    const o = c.createOscillator(), g = c.createGain(); o.type = 'sine';
    o.frequency.setValueAtTime(1700, t); o.frequency.exponentialRampToValueAtTime(2700, t + 0.16); o.frequency.setValueAtTime(2700, t + 0.2); o.frequency.exponentialRampToValueAtTime(2100, t + 0.42);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.03); g.gain.setValueAtTime(0.09, t + 0.17); g.gain.linearRampToValueAtTime(0.02, t + 0.2); g.gain.linearRampToValueAtTime(0.08, t + 0.24); g.gain.exponentialRampToValueAtTime(0.001, t + 0.46);
    const vib = c.createOscillator(), vg = c.createGain(); vib.frequency.value = 9; vg.gain.value = 25; vib.connect(vg); vg.connect(o.frequency);
    o.connect(g); g.connect(this.bus); o.start(t); vib.start(t); o.stop(t + 0.5); vib.stop(t + 0.5);
  }
  bark() {
    if (!this.ready) return;
    const c = this.ctx;
    for (let k = 0; k < 2; k++) {
      const t = c.currentTime + k * 0.22;
      const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter(); o.type = 'sawtooth';
      o.frequency.setValueAtTime(520, t); o.frequency.exponentialRampToValueAtTime(300, t + 0.12);
      f.type = 'bandpass'; f.frequency.value = 1100; f.Q.value = 2.2;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.012); g.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
      o.connect(f); f.connect(g); g.connect(this.bus); o.start(t); o.stop(t + 0.16);
    }
  }
  chord() { [880, 1108, 1318, 1760].forEach((f, k) => setTimeout(() => this.bell(f, 0.16, (k - 1.5) * 0.4, k === 0), k * 140)); }
}
