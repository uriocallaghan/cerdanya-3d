// Gentle synthesised sounds (WebAudio, created only after a tap): the storyteller's
// wooden clappers, and the soft hiss of a card sliding out of the frame.
let ctx = null, master = null, noiseBuf = null;
export let soundOn = true;
export function setSound(v) { soundOn = v; if (master) master.gain.value = v ? 0.9 : 0; }

export function unlock() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = soundOn ? 0.9 : 0; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

// one clack of two hardwood sticks: a bright resonant knock plus a short click of noise
function clack(t, gain = 1, pitch = 1) {
  const o = ctx.createOscillator(), og = ctx.createGain();
  o.type = 'sine'; o.frequency.setValueAtTime(1650 * pitch, t); o.frequency.exponentialRampToValueAtTime(1180 * pitch, t + 0.05);
  og.gain.setValueAtTime(0.0001, t); og.gain.exponentialRampToValueAtTime(0.55 * gain, t + 0.002); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
  o.connect(og).connect(master); o.start(t); o.stop(t + 0.1);
  const o2 = ctx.createOscillator(), g2 = ctx.createGain();
  o2.type = 'triangle'; o2.frequency.setValueAtTime(3900 * pitch, t);
  g2.gain.setValueAtTime(0.0001, t); g2.gain.exponentialRampToValueAtTime(0.18 * gain, t + 0.001); g2.gain.exponentialRampToValueAtTime(0.0001, t + 0.035);
  o2.connect(g2).connect(master); o2.start(t); o2.stop(t + 0.05);
  const n = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), ng = ctx.createGain();
  n.buffer = noiseBuf; bp.type = 'bandpass'; bp.frequency.value = 2600 * pitch; bp.Q.value = 3;
  ng.gain.setValueAtTime(0.5 * gain, t); ng.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
  n.connect(bp).connect(ng).connect(master); n.start(t); n.stop(t + 0.04);
}

// the opening call: slow, slow, then quicker and quicker
export function hyoshigi() {
  if (!unlock() || !soundOn) return;
  const t0 = ctx.currentTime + 0.05;
  const gaps = [0, 0.62, 0.5, 0.36, 0.25, 0.17, 0.12, 0.09, 0.07];
  let t = t0;
  gaps.forEach((g, i) => { t += g; clack(t, i < 2 ? 1 : 0.75 - i * 0.04, 1 + (i % 2) * 0.03); });
}
export function tick() { if (ctx && soundOn) clack(ctx.currentTime + 0.01, 0.35, 1.1); }

// paper sliding against wood
export function swish(dur = 0.45) {
  if (!ctx || !soundOn) return;
  const t = ctx.currentTime;
  const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  n.buffer = noiseBuf; n.loop = true; f.type = 'bandpass'; f.Q.value = 0.8;
  f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(2600, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.12, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  n.connect(f).connect(g).connect(master); n.start(t); n.stop(t + dur + 0.05);
}

// read the caption aloud with a Catalan voice, when the device has one
export function speak(text) {
  if (!soundOn || !('speechSynthesis' in window)) return false;
  const s = window.speechSynthesis;
  if (s.speaking) { s.cancel(); return false; }
  const v = s.getVoices().find((x) => /^ca(-|_|$)/i.test(x.lang));
  if (!v) return false;
  const u = new SpeechSynthesisUtterance(text.replace(/—/g, ', '));
  u.voice = v; u.lang = v.lang; u.rate = 0.92; u.pitch = 1.05;
  s.speak(u);
  return true;
}
export function hush() { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); }
