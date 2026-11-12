// «Reflex» — the small lives of the lake: lily pads, reeds, fish under the surface, a fish that
// leaps now and then, dragonflies that touch the water, and the wandering breeze.
// Everything lives in world metres around the viewer (x right of the panorama centre, z ahead).
export const LIFE = {};
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

export function makeLife(V, idx) {
  const r = rng(1234 + idx * 977);
  const deg = Math.PI / 180;
  const rel = (V.sun[0] - V.az) * deg, el = V.sun[1] * deg;
  const L = {
    sun: new Float32Array([Math.sin(rel) * Math.cos(el), Math.sin(el), Math.cos(rel) * Math.cos(el)]),
    wind: new Float32Array([0.35, 0.12]), breeze: 0.5,
    padsU: new Float32Array(64), nPads: 0,
    reedsU: new Float32Array(24), nReeds: 0,
    fishU: new Float32Array(12), jumpU: new Float32Array([0, 0, -1, 0]), flyU: new Float32Array(8),
  };
  const a0 = V.start != null ? V.start - V.az : 0;
  const sh = V.shoreScale || 1;
  const polar = (a, d) => [Math.sin((a + a0) * deg) * d * sh, Math.cos((a + a0) * deg) * d * sh];
  // lily pads in a few loose rafts
  const nP = Math.round(16 * Math.min(1, V.lily + 0.25));
  const rafts = [[-13 + r() * 4, 4.2 + r() * 1.2], [12 + r() * 6, 6 + r() * 2], [-4 + r() * 8, 11 + r() * 4], [45 + r() * 10, 4 + r()], [-45 - r() * 10, 5 + r()]];
  let k = 0;
  for (let i = 0; i < nP && k < 16; i++) {
    const [a, d] = rafts[i % rafts.length];
    const [x, z] = polar(a, d);
    const R = 0.11 + r() * 0.12;
    const px = x + (r() - 0.5) * 1.3, pz = z + (r() - 0.5) * 1.6;
    if (Math.hypot(px, pz) < 3.2 * sh) continue;
    const flower = r() < 0.28 && V.lily > 0.3;
    L.padsU.set([px, pz, flower ? -R : R, r() * 6.283], k * 4); k++;
  }
  L.nPads = k;
  // reeds rooted near the shore, mostly framing the bottom corners
  const reeds = [[-15 - r() * 3, 3.0, 1.05], [-40 - r() * 8, 4.2, 1.25], [17 + r() * 3, 3.4, 0.95], [55 + r() * 10, 3.6, 1.2], [-70 - r() * 10, 3.3, 1.1], [33 + r() * 6, 4.8, 1.2]];
  reeds.forEach(([a, d, h], i) => { const [x, z] = polar(a, d); L.reedsU.set([x, z, h, 1 + i * 3.7 + idx], i * 4); });
  L.nReeds = reeds.length;
  // fish
  const fish = [0, 1, 2].map(i => ({ x: (r() - 0.5) * 4, z: 3.8 + r() * 3, h: r() * 6.28, v: 0.12 + r() * 0.1, s: 0.09 + r() * 0.06, t: r() * 10 }));
  // dragonflies
  const flies = [0, 1].map(i => ({ x: (r() - 0.5) * 3, y: 0.5 + r() * 0.4, z: 3.2 + r() * 2.5, tx: 0, ty: 0.6, tz: 4, wait: r() * 3, dip: 0, hd: 0 }));
  let jump = { t: -1, next: 6 + r() * 8, x: 0, z: 0, h: 0 }, windA = r() * 6.28, gust = 0, T = 0;

  L.forceJump = () => { jump = { t: -1, next: 0 }; };
  L.update = (dt, S, dropWorld, plip) => {
    T += dt;
    if (REDUCED) dt *= 0.5;
    // breeze: slowly veering, with gusts that come and go
    windA += (Math.sin(T * 0.05) * 0.02) * dt;
    gust = 0.42 + 0.3 * Math.sin(T * 0.13) + 0.18 * Math.sin(T * 0.31 + 1.3);
    L.breeze = REDUCED ? 0.3 : Math.max(0.15, gust);
    const ws = 0.55;
    L.wind[0] = Math.cos(windA) * ws; L.wind[1] = Math.sin(windA) * ws;
    // fish wander under the surface
    fish.forEach((f, i) => {
      f.t += dt;
      f.h += (Math.sin(f.t * 0.7 + i * 3) * 0.6 + (Math.random() - 0.5) * 0.6) * dt;
      const d = Math.hypot(f.x, f.z);
      if (d < 3.4) f.h += (Math.atan2(f.x, f.z) - f.h) * 0.05; // turn away from the shore
      if (d > 8) f.h += (Math.atan2(-f.x, -f.z) - f.h) * 0.04;
      f.x += Math.sin(f.h) * f.v * dt; f.z += Math.cos(f.h) * f.v * dt;
      L.fishU.set([f.x, f.z, -f.h, f.s], i * 4);
    });
    // a fish leaps now and then (somewhere in front of you)
    if (!REDUCED) {
      if (jump.t < 0) {
        jump.next -= dt;
        if (jump.next <= 0) {
          const a = S.yaw + (Math.random() - 0.5) * 0.6, d = 6 + Math.random() * 12;
          jump = { t: 0, next: 0, x: Math.sin(a) * d, z: Math.cos(a) * d, h: a + (Math.random() < 0.5 ? 1.57 : -1.57) };
          const dir = [Math.sin(jump.h), Math.cos(jump.h)];
          dropWorld(jump.x - dir[0] * 0.27, jump.z - dir[1] * 0.27, 0.11, 0.8); plip(0.8, d);
        }
      } else {
        jump.t += dt / 0.75;
        if (jump.t >= 1) {
          const dir = [Math.sin(jump.h), Math.cos(jump.h)];
          dropWorld(jump.x + dir[0] * 0.27, jump.z + dir[1] * 0.27, 0.13, 1.3); plip(1.2, Math.hypot(jump.x, jump.z));
          jump = { t: -1, next: 9 + Math.random() * 16 };
        }
      }
      L.jumpU.set(jump.t >= 0 ? [jump.x, jump.z, jump.t, jump.h] : [0, 0, -1, 0]);
    }
    // dragonflies: dart, hover, and now and then kiss the water
    flies.forEach((f, i) => {
      if (REDUCED) { L.flyU.set([f.x, f.y, f.z, 0], i * 4); return; }
      f.wait -= dt;
      if (f.wait <= 0) {
        const a = S.yaw + (Math.random() - 0.5) * 0.9, d = 2.6 + Math.random() * 4;
        f.tx = Math.sin(a) * d; f.tz = Math.cos(a) * d; f.ty = 0.25 + Math.random() * 0.6;
        f.dip = Math.random() < 0.35 ? 1 : 0; f.wait = 1.5 + Math.random() * 3.5;
      }
      const k = 1 - Math.exp(-dt * 2.2);
      const ty = f.dip && f.wait < 0.9 && f.wait > 0.5 ? 0.012 : f.ty;
      const px = f.x;
      f.x += (f.tx - f.x) * k; f.z += (f.tz - f.z) * k; f.y += (ty - f.y) * (1 - Math.exp(-dt * 6));
      f.x += Math.sin(T * 7 + i) * 0.004; f.y += Math.sin(T * 9 + i * 2) * 0.002;
      if (f.dip && f.y < 0.03) { dropWorld(f.x, f.z, 0.04, 0.35); f.dip = 0; }
      f.hd += ((f.x - px) / Math.max(dt, 1e-3) * 0.25 - f.hd) * 0.1;
      L.flyU.set([f.x, Math.max(0.02, f.y), f.z, Math.max(-0.6, Math.min(0.6, f.hd))], i * 4);
    });
  };
  return L;
}
