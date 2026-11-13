// Tren Groc — the clatter of the rails, synthesised (no audio files). Starts only after a tap.
export class Clatter {
  constructor() { this.ctx = null; this.muted = false; try { this.muted = localStorage.getItem('tren-mute') === '1'; } catch {} }
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    const c = (this.ctx = new AC());
    this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : 0.8; this.master.connect(c.destination);
    // brown-ish noise buffer
    const len = c.sampleRate * 2, buf = c.createBuffer(1, len, c.sampleRate), d = buf.getChannelData(0);
    let last = 0; for (let i = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; }
    const wbuf = c.createBuffer(1, len, c.sampleRate), w = wbuf.getChannelData(0); for (let i = 0; i < len; i++) w[i] = Math.random() * 2 - 1;
    this.white = wbuf;
    const rum = c.createBufferSource(); rum.buffer = buf; rum.loop = true;
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 220;
    this.rumble = c.createGain(); this.rumble.gain.value = 0;
    rum.connect(lp).connect(this.rumble).connect(this.master); rum.start();
    const hs = c.createBufferSource(); hs.buffer = wbuf; hs.loop = true;
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.6;
    this.hiss = c.createGain(); this.hiss.gain.value = 0;
    hs.connect(bp).connect(this.hiss).connect(this.master); hs.start();
    // wind
    const wn = c.createBufferSource(); wn.buffer = buf; wn.loop = true; wn.playbackRate.value = 0.5;
    const wf = c.createBiquadFilter(); wf.type = 'bandpass'; wf.frequency.value = 600; wf.Q.value = 0.4;
    this.wind = c.createGain(); this.wind.gain.value = 0;
    wn.connect(wf).connect(this.wind).connect(this.master); wn.start();
  }
  setMuted(m) { this.muted = m; try { localStorage.setItem('tren-mute', m ? '1' : '0'); } catch {} if (this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.8, this.ctx.currentTime, 0.05); }
  speed(v) {
    if (!this.ctx) return; const a = Math.min(1, Math.abs(v) / 18), t = this.ctx.currentTime;
    this.rumble.gain.setTargetAtTime(0.32 * a, t, 0.2); this.hiss.gain.setTargetAtTime(0.012 * a, t, 0.2); this.wind.gain.setTargetAtTime(0.05 * Math.min(1, Math.abs(v) / 30), t, 0.3);
  }
  clack(strength = 1) {
    if (!this.ctx || this.muted) return; const c = this.ctx, t = c.currentTime + 0.005;
    const src = c.createBufferSource(); src.buffer = this.white; src.playbackRate.value = 0.8 + Math.random() * 0.3;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1300 + Math.random() * 500; f.Q.value = 1.4;
    const g = c.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.32 * strength, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.07);
    src.connect(f).connect(g).connect(this.master); src.start(t, Math.random() * 1.5, 0.1);
    const o = c.createOscillator(); o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(55, t + 0.08);
    const og = c.createGain(); og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.4 * strength, t + 0.006); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
    o.connect(og).connect(this.master); o.start(t); o.stop(t + 0.13);
  }
  whistle() {
    if (!this.ctx || this.muted) return; const c = this.ctx, t = c.currentTime + 0.02;
    for (const [fr, dl] of [[880, 0], [1108, 0]]) {
      const o = c.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(fr * 0.97, t + dl); o.frequency.linearRampToValueAtTime(fr, t + dl + 0.15);
      const g = c.createGain(); g.gain.setValueAtTime(0.0001, t + dl); g.gain.exponentialRampToValueAtTime(0.06, t + dl + 0.08); g.gain.setValueAtTime(0.06, t + dl + 0.5); g.gain.exponentialRampToValueAtTime(0.0001, t + dl + 0.9);
      o.connect(g).connect(this.master); o.start(t + dl); o.stop(t + dl + 1);
    }
  }
}
