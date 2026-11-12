// An orbit camera over a world that gently rolls away from the viewer, so the
// horizon and its clouds are in the picture even when looking well down.
//   touch: one finger drags the ground · two fingers pinch, twist and (moving
//          together up or down) tilt
//   mouse: drag pans · wheel zooms · right-drag / ctrl-drag orbits
import { EXAG, SEA } from './terrain.js';

const RAD = Math.PI / 180;
const PITCH_MIN = 24 * RAD, PITCH_MAX = 79 * RAD, DIST_MIN = 4.5;

export function createCamera(stage, valley) {
  const s = { tx: 0, tz: 0, ty: 1.1 * EXAG, dist: 100, bearing: 0, pitch: 52 * RAD };
  const c = {
    s, eye: new Float32Array(3), vp: new Float32Array(16), vpRot: new Float32Array(16),
    fwdH: new Float32Array(2), right: new Float32Array(3), up: new Float32Array(3), fwd: new Float32Array(3), camR: new Float32Array(3), camU: new Float32Array(3),
    bend: 0, shift: 0, tanY: 0, aspect: 1, width: 1, height: 1, horizon: 1, distMax: 400, seaY: SEA * EXAG, moving: false,
  };
  const view = new Float32Array(16), proj = new Float32Array(16), pt = [0, 0], hitA = [0, 0], hitB = [0, 0];
  let distGoal = s.dist, zoomAt = null, vx = 0, vz = 0, coast = false, dirty = true;
  let home = null, flight = null;

  function mul(o, a, b) {
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) o[i * 4 + j] = a[j] * b[i * 4] + a[4 + j] * b[i * 4 + 1] + a[8 + j] * b[i * 4 + 2] + a[12 + j] * b[i * 4 + 3];
  }

  c.resize = (w, h) => { c.width = w; c.height = h; c.aspect = w / h; dirty = true; };

  // everything derived from the state: eye, matrices, the bend of the world
  c.compute = () => {
    const portrait = Math.max(0, Math.min(1, (1.25 - c.aspect) / 0.7));
    const fovy = (30 + 8 * portrait) * RAD;
    c.tanY = Math.tan(fovy / 2); c.shift = -(0.1 + 0.14 * portrait); c.horizonNdc = 0.5 - 0.1 * portrait;
    // never let the eye sink into a mountain: ease the pitch up if it would
    // from far away the flattest views are just cloud; allow them only when close
    let p = Math.min(s.pitch, PITCH_MAX - 12 * RAD * Math.max(0, Math.min(1, (s.dist - 30) / Math.max(1, c.distMax * 0.8 - 30))));
    const sb = Math.sin(s.bearing), cb = Math.cos(s.bearing);
    for (let k = 0; k < 24; k++) {
      const ex = s.tx - sb * Math.sin(p) * s.dist, ez = s.tz + cb * Math.sin(p) * s.dist;
      if (s.ty + Math.cos(p) * s.dist > valley.heightAt(ex, ez) * EXAG + 0.35 || p <= PITCH_MIN) break;
      p -= 2 * RAD;
    }
    const sp = Math.sin(p), cp = Math.cos(p), e = c.eye;
    e[0] = s.tx - sb * sp * s.dist; e[2] = s.tz + cb * sp * s.dist; e[1] = s.ty + cp * s.dist;
    // The ground falls away as distance⁴: nearly flat where you look, then rolling
    // off, so that the horizon sits at a chosen height in the picture.
    const off = Math.atan(c.tanY * (c.horizonNdc - c.shift));
    const dip = Math.max(2 * RAD, Math.min(42 * RAD, Math.PI / 2 - p - off)), Ht = cp * s.dist;
    c.bend = Ht / (3 * Math.pow(((4 / 3) * Ht) / Math.tan(dip), 4));
    const dh = sp * s.dist, tyB = s.ty - c.bend * dh * dh * dh * dh;   // the target, as bent
    let fx = s.tx - e[0], fy = tyB - e[1], fz = s.tz - e[2], l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;
    let rx = -fz, rz = fx; l = Math.hypot(rx, rz); rx /= l; rz /= l;                // right = fwd × up
    const ux = -rz * fy, uy = rz * fx - rx * fz, uz = rx * fy;                      // up = right × fwd
    c.fwdH[0] = sb; c.fwdH[1] = -cb;
    c.fwd[0] = fx; c.fwd[1] = fy; c.fwd[2] = fz; c.right[0] = rx; c.right[1] = 0; c.right[2] = rz; c.up[0] = ux; c.up[1] = uy; c.up[2] = uz;
    view[0] = rx; view[1] = ux; view[2] = -fx; view[4] = 0; view[5] = uy; view[6] = -fy; view[8] = rz; view[9] = uz; view[10] = -fz;
    view[12] = view[13] = view[14] = 0; view[15] = 1;
    const near = Math.max(0.15, s.dist * 0.04), far = s.dist * 8 + 300, f = 1 / c.tanY;
    proj[0] = f / c.aspect; proj[5] = f; proj[9] = -c.shift; proj[10] = (far + near) / (near - far); proj[11] = -1; proj[14] = (2 * far * near) / (near - far);
    mul(c.vpRot, proj, view);
    view[12] = -(rx * e[0] + rz * e[2]); view[13] = -(ux * e[0] + uy * e[1] + uz * e[2]); view[14] = fx * e[0] + fy * e[1] + fz * e[2];
    mul(c.vp, proj, view);
    for (let i = 0; i < 3; i++) { c.camR[i] = c.right[i] * c.tanY * c.aspect; c.camU[i] = c.up[i] * c.tanY; }
    const Hs = Math.max(0.05, e[1] - c.seaY);
    c.horizon = Math.pow(Hs / (3 * c.bend), 0.25); c.horizonSlope = ((4 / 3) * Hs) / c.horizon;
  };

  // world → screen (CSS px). Returns false when behind the eye or behind the curve of the world.
  c.project = (x, y, z, out) => {
    const e = c.eye, d = (x - e[0]) * c.fwdH[0] + (z - e[2]) * c.fwdH[1], d2 = d * d, yb = y - c.bend * d2 * d2, m = c.vp;
    const w = m[3] * x + m[7] * yb + m[11] * z + m[15];
    if (w <= 0.01) return false;
    const Hs = e[1] - c.seaY, sl = (Hs - (y - c.seaY) + c.bend * d2 * d2) / Math.max(d, 1e-3), st = Math.cbrt(Math.max(sl, 0) / (4 * c.bend));
    if (d > 0 && st < d && 0.75 * sl * st > Hs) return false;
    out[0] = ((m[0] * x + m[4] * yb + m[8] * z + m[12]) / w * 0.5 + 0.5) * c.width;
    out[1] = (0.5 - (m[1] * x + m[5] * yb + m[9] * z + m[13]) / w * 0.5) * c.height;
    out[2] = d / c.horizon;
    return true;
  };

  // screen → the (bent) ground at the target's level
  function ground(px, py, out) {
    const nx = (px / c.width) * 2 - 1, ny = 1 - (py / c.height) * 2 - c.shift;
    const dx = c.fwd[0] + nx * c.camR[0] + ny * c.camU[0], dz = c.fwd[2] + nx * c.camR[2] + ny * c.camU[2];
    const dy = c.fwd[1] + nx * c.camR[1] + ny * c.camU[1];
    const q = Math.max(1e-4, Math.abs(dx * c.fwdH[0] + dz * c.fwdH[1])), Hh = Math.max(0.05, c.eye[1] - s.ty), k = c.bend, sh = Math.pow(Hh / (3 * k), 0.25);
    const m = Math.max(-dy / q, ((4 / 3) * Hh) / sh * 1.08 + 0.01);   // above the horizon: hold on to its edge
    let d = Hh / m;
    for (let i = 0; i < 8; i++) { const s3 = d * d * d; d = Math.min(sh, d + (k * s3 * d - m * d + Hh) / Math.max(m - 4 * k * s3, 1e-5)); }
    out[0] = c.eye[0] + (dx / q) * d; out[1] = c.eye[2] + (dz / q) * d;
  }
  function moveTarget(dx, dz) { pt[0] = s.tx + dx; pt[1] = s.tz + dz; valley.clampInside(pt); s.tx = pt[0]; s.tz = pt[1]; }
  // change something about the camera while keeping the ground under (px,py) still
  function about(px, py, change) {
    ground(px, py, hitA); change(); c.compute(); ground(px, py, hitB);
    moveTarget(hitA[0] - hitB[0], hitA[1] - hitB[1]); c.compute(); dirty = true;
  }
  const clampDist = (d) => Math.max(DIST_MIN, Math.min(c.distMax, d));

  // frame the whole valley from a given side
  c.frame = (bearing, pitch) => {
    s.bearing = bearing; s.pitch = pitch;
    let cx = 0, cz = 0; const n = valley.rim.length / 3;
    for (let i = 0; i < n; i++) { cx += valley.rim[i * 3]; cz += valley.rim[i * 3 + 2]; }
    s.tx = cx / n; s.tz = cz / n; s.ty = valley.heightAt(s.tx, s.tz) * EXAG;
    c.compute();
    const o = [0, 0, 0], side = c.width * 0.03, top = c.height * (1 - c.horizonNdc) * 0.5 + 6, bottom = c.height - Math.max(14, c.height * 0.03);
    let lo = 20, hi = 900;
    for (let k = 0; k < 22; k++) {
      s.dist = (lo + hi) / 2; c.compute();
      let ok = true;
      for (let i = 0; i < n && ok; i++) {
        ok = c.project(valley.rim[i * 3], valley.rim[i * 3 + 1], valley.rim[i * 3 + 2], o) && o[0] > side && o[0] < c.width - side && o[1] > top && o[1] < bottom;
      }
      if (ok) hi = s.dist; else lo = s.dist;
    }
    s.dist = hi; c.distMax = hi * 1.25; distGoal = s.dist; c.compute();
    home = { ...s }; dirty = true;
  };
  c.jump = (o) => { Object.assign(s, o); s.dist = clampDist(s.dist); distGoal = s.dist; pt[0] = s.tx; pt[1] = s.tz; valley.clampInside(pt); s.tx = pt[0]; s.tz = pt[1]; s.ty = valley.heightAt(s.tx, s.tz) * EXAG; c.compute(); dirty = true; };
  c.flyHome = () => { if (home) flight = { from: { ...s }, to: home, t: 0 }; };

  // ── gestures ──
  const pointers = new Map();
  let last = null, two = null, moved = 0, lastT = 0, downOn = null;
  const xy = (e) => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  stage.addEventListener('contextmenu', (e) => e.preventDefault());
  stage.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button === 1) return;
    try { stage.setPointerCapture(e.pointerId); } catch { /* synthetic or already-released pointer */ }
    const [x, y] = xy(e);
    pointers.set(e.pointerId, { x, y, orbit: e.pointerType === 'mouse' && (e.button === 2 || e.ctrlKey || e.shiftKey) });
    coast = false; flight = null; vx = vz = 0; moved = 0; two = null; zoomAt = null; distGoal = s.dist;
    if (pointers.size === 1) downOn = e.target;
    if (pointers.size === 1) { ground(x, y, hitA); last = { x, y, gx: hitA[0], gz: hitA[1] }; lastT = performance.now(); }
    stage.classList.add('dragging');
  });
  stage.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId); if (!p) return;
    const [x, y] = xy(e), dx = x - p.x, dy = y - p.y; p.x = x; p.y = y; moved += Math.abs(dx) + Math.abs(dy);
    if (pointers.size === 1 && last) {
      if (p.orbit) {
        s.bearing -= dx * 0.005; s.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, s.pitch - dy * 0.004));
      } else {
        ground(x, y, hitB);
        const ox = s.tx, oz = s.tz, now = performance.now(), dt = Math.max(4, now - lastT) / 1000; lastT = now;
        moveTarget(last.gx - hitB[0], last.gz - hitB[1]);
        const k = Math.min(1, dt * 18); vx += ((s.tx - ox) / dt - vx) * k; vz += ((s.tz - oz) / dt - vz) * k;
      }
      c.compute(); dirty = true;
    } else if (pointers.size === 2) {
      const it = pointers.values(), a = it.next().value, b = it.next().value, cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      const dd = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x);
      if (!two) { two = { cx, cy, dd, ang, mode: '', acc: [0, 0, 0] }; return; }
      let da = ang - two.ang; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
      if (!two.mode) {                                  // decide once: tilt, or pinch-and-twist
        two.acc[0] += Math.abs(dd - two.dd) + Math.abs(da) * dd * 0.5; two.acc[1] += cy - two.cy; two.acc[2] += Math.abs(cx - two.cx);
        const flat = Math.abs(Math.sin(ang)) < 0.6;
        if (two.acc[0] + Math.abs(two.acc[1]) + two.acc[2] > 12) two.mode = flat && Math.abs(two.acc[1]) > two.acc[0] * 1.4 + two.acc[2] ? 'tilt' : 'pinch';
      }
      if (two.mode === 'tilt') {
        s.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, s.pitch - (cy - two.cy) * 0.006)); c.compute(); dirty = true;
      } else if (two.mode === 'pinch') {
        ground(two.cx, two.cy, hitA);
        s.dist = clampDist(s.dist * (two.dd / Math.max(dd, 1))); s.bearing -= da; distGoal = s.dist;
        c.compute(); ground(cx, cy, hitB); moveTarget(hitA[0] - hitB[0], hitA[1] - hitB[1]); c.compute(); dirty = true;
      }
      two.cx = cx; two.cy = cy; two.dd = dd; two.ang = ang;
    }
  });
  const release = (e) => {
    if (!pointers.delete(e.pointerId)) return;
    two = null;
    if (pointers.size === 1) { const p = [...pointers.values()][0]; ground(p.x, p.y, hitA); last = { x: p.x, y: p.y, gx: hitA[0], gz: hitA[1] }; vx = vz = 0; lastT = performance.now(); }
    if (pointers.size === 0) {
      stage.classList.remove('dragging'); last = null;
      if (performance.now() - lastT < 60 && Math.hypot(vx, vz) > s.dist * 0.04) coast = true; else vx = vz = 0;
      if (moved < 6) c.onTap?.(e, downOn);
    }
  };
  stage.addEventListener('pointerup', release); stage.addEventListener('pointercancel', release);
  stage.addEventListener('wheel', (e) => {
    e.preventDefault(); flight = null;
    const [x, y] = xy(e), dy = e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY;
    if (e.ctrlKey && Math.abs(dy) < 40) distGoal = clampDist(distGoal * Math.exp(dy * 0.012));   // trackpad pinch
    else distGoal = clampDist(distGoal * Math.exp(dy * 0.0016));
    zoomAt = [x, y];
  }, { passive: false });
  stage.addEventListener('dblclick', (e) => { const [x, y] = xy(e); distGoal = clampDist(s.dist * 0.5); zoomAt = [x, y]; });
  let lastTap = 0;
  c.doubleTap = (e) => {                               // touch double-tap: zoom in there
    const now = performance.now(), dbl = now - lastTap < 320; lastTap = now;
    if (dbl && e.pointerType !== 'mouse') { const [x, y] = xy(e); distGoal = clampDist(s.dist * 0.5); zoomAt = [x, y]; }
  };
  addEventListener('keydown', (e) => {
    const k = e.key, step = s.dist * 0.08, sb = Math.sin(s.bearing), cb = Math.cos(s.bearing);
    if (k === 'ArrowUp') moveTarget(sb * step, -cb * step); else if (k === 'ArrowDown') moveTarget(-sb * step, cb * step);
    else if (k === 'ArrowLeft') moveTarget(-cb * step, -sb * step); else if (k === 'ArrowRight') moveTarget(cb * step, sb * step);
    else if (k === '+' || k === '=') { distGoal = clampDist(s.dist * 0.7); zoomAt = [c.width / 2, c.height * 0.6]; }
    else if (k === '-') { distGoal = clampDist(s.dist * 1.4); zoomAt = [c.width / 2, c.height * 0.6]; }
    else if (k === 'Home' || k === '0') c.flyHome(); else return;
    c.compute(); dirty = true;
  });

  // advance inertia and easing; true when the picture has to be redrawn at full rate
  c.update = (dt) => {
    let busy = dirty || pointers.size > 0; dirty = false;
    if (flight) {
      flight.t = Math.min(1, flight.t + dt / 1.4); const k = flight.t * flight.t * (3 - 2 * flight.t), a = flight.from, b = flight.to;
      let db = (b.bearing - a.bearing) % (2 * Math.PI); if (db > Math.PI) db -= 2 * Math.PI; if (db < -Math.PI) db += 2 * Math.PI;
      s.tx = a.tx + (b.tx - a.tx) * k; s.tz = a.tz + (b.tz - a.tz) * k; s.pitch = a.pitch + (b.pitch - a.pitch) * k;
      s.bearing = a.bearing + db * k; s.dist = Math.exp(Math.log(a.dist) + (Math.log(b.dist) - Math.log(a.dist)) * k); distGoal = s.dist;
      if (flight.t >= 1) flight = null; busy = true;
    }
    if (coast) {
      moveTarget(vx * dt, vz * dt); const f = Math.exp(-dt * 4.2); vx *= f; vz *= f;
      if (Math.hypot(vx, vz) < s.dist * 0.01) coast = false; busy = true;
    }
    if (Math.abs(Math.log(distGoal / s.dist)) > 0.002) {
      const k = 1 - Math.exp(-dt * 12), nd = s.dist * Math.exp(Math.log(distGoal / s.dist) * k);
      if (zoomAt) about(zoomAt[0], zoomAt[1], () => { s.dist = nd; }); else s.dist = nd; busy = true;
    }
    const goalY = valley.heightAt(s.tx, s.tz) * EXAG;
    if (Math.abs(goalY - s.ty) > 0.003) { s.ty += (goalY - s.ty) * (1 - Math.exp(-dt * 5)); busy = true; }
    if (busy) c.compute();
    c.moving = busy;
    return busy;
  };
  c.touch = () => { dirty = true; };
  return c;
}
