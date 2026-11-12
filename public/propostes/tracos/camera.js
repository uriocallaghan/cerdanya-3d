// Orbit camera over the painted valley + touch / mouse navigation with a little inertia.
const D = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class Camera {
  constructor(heightAt, pivotAt, bounds) {
    this.heightAt = heightAt; this.pivotAt = pivotAt; this.bounds = bounds;           // bounds: [x0, z0, x1, z1] of the island
    this.tx = 0; this.tz = 0; this.ty = 1.8;
    this.yaw = 0; this.pitch = 30 * D; this.dist = 60; this.fov = 45 * D;
    this.minDist = 5; this.maxDist = 190; this.minPitch = 7 * D; this.maxPitch = 80 * D;
    this.eye = [0, 0, 0]; this.fwd = [0, 0, -1]; this.right = [1, 0, 0];
    this.view = new Float32Array(16); this.proj = new Float32Array(16); this.vp = new Float32Array(16);
    this.w = 1; this.h = 1; this.focal = 1;
  }
  /** Recompute matrices for a w×h (CSS px) viewport. */
  update(w, h) {
    this.w = w; this.h = h;
    this.pitch = clamp(this.pitch, this.minPitch, this.maxPitch);
    this.dist = clamp(this.dist, this.minDist, this.maxDist);
    const b = this.bounds;
    this.tx = clamp(this.tx, b[0], b[2]); this.tz = clamp(this.tz, b[1], b[3]);
    this.ty = this.pivotAt(this.tx, this.tz);                // the pivot rides a smoothed relief, so panning does not bob
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const f = this.fwd; f[0] = sy * cp; f[1] = -sp; f[2] = -cy * cp;
    const e = this.eye; e[0] = this.tx - f[0] * this.dist; e[1] = this.ty - f[1] * this.dist; e[2] = this.tz - f[2] * this.dist;
    const ground = this.heightAt(e[0], e[2]) + 0.45;          // never dive into a mountain
    if (e[1] < ground) e[1] = ground;
    lookAt(this.view, e, [this.tx, this.ty, this.tz]);
    const r = this.right; r[0] = this.view[0]; r[1] = this.view[4]; r[2] = this.view[8];
    f[0] = -this.view[2]; f[1] = -this.view[6]; f[2] = -this.view[10];
    perspective(this.proj, this.fov, w / h, Math.max(0.3, this.dist * 0.04), this.dist * 6 + 400);
    multiply(this.vp, this.proj, this.view);
    this.focal = h / 2 / Math.tan(this.fov / 2);
  }
  /** World → CSS px. Returns false behind the camera. `out` = [x, y, depth]. */
  project(x, y, z, out) {
    const m = this.vp, w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (w < 0.2) return false;
    out[0] = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * this.w;
    out[1] = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * this.h;
    out[2] = w;
    return true;
  }
  /** Where a screen point (CSS px) hits the horizontal plane y = plane. */
  ground(sx, sy, plane, out) {
    const t = Math.tan(this.fov / 2), nx = (sx / this.w * 2 - 1) * t * this.w / this.h, ny = (1 - sy / this.h * 2) * t;
    const v = this.view;
    // ray = right*nx + up*ny + fwd
    let dx = v[0] * nx + v[1] * ny - v[2], dy = v[4] * nx + v[5] * ny - v[6], dz = v[8] * nx + v[9] * ny - v[10];
    const hl = Math.hypot(dx, dz);
    if (dy > -0.07 * hl) dy = -0.07 * hl;                      // rays into the sky land far away instead of nowhere
    const k = (plane - this.eye[1]) / dy;
    out[0] = this.eye[0] + dx * k; out[1] = this.eye[2] + dz * k;
    return out;
  }
}

function perspective(o, fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  o.fill(0); o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = (2 * far * near) / (near - far);
}
function lookAt(o, e, t) {
  let zx = e[0] - t[0], zy = e[1] - t[1], zz = e[2] - t[2]; let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
  let xx = zz, xy = 0, xz = -zx; l = Math.hypot(xx, xz); xx /= l; xz /= l;       // up × z
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  o[0] = xx; o[1] = yx; o[2] = zx; o[3] = 0; o[4] = xy; o[5] = yy; o[6] = zy; o[7] = 0; o[8] = xz; o[9] = yz; o[10] = zz; o[11] = 0;
  o[12] = -(xx * e[0] + xy * e[1] + xz * e[2]); o[13] = -(yx * e[0] + yy * e[1] + yz * e[2]); o[14] = -(zx * e[0] + zy * e[1] + zz * e[2]); o[15] = 1;
}
function multiply(o, a, b) {
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
}

/**
 * Navigation. One finger pans the ground; two fingers pinch (zoom), twist (rotate) and, moved together
 * up or down, tilt. Mouse: drag pans, wheel zooms, right-drag (or shift-drag) rotates and tilts.
 */
export function attachControls(el, cam, onChange, onTap) {
  const pts = new Map();                  // pointerId → {x, y}
  const g = [0, 0], g2 = [0, 0];
  let grab = null;                        // ground point held under the finger
  let two = null;                         // state of a two-finger gesture
  let rotating = false, moved = 0, downAt = 0, downX = 0, downY = 0;
  const vel = { x: 0, z: 0, t: 0 };       // pan inertia (km/ms)
  let coasting = false;
  const rect = () => el.getBoundingClientRect();
  const local = (e) => { const r = rect(); return [e.clientX - r.left, e.clientY - r.top]; };

  function panTo(sx, sy) {                // keep `grab` under the screen point
    cam.ground(sx, sy, cam.ty, g);
    const dx = grab[0] - g[0], dz = grab[1] - g[1];
    cam.tx += dx; cam.tz += dz;
    const now = performance.now(), dt = Math.max(1, now - vel.t);
    vel.x = vel.x * 0.5 + (dx / dt) * 0.5; vel.z = vel.z * 0.5 + (dz / dt) * 0.5; vel.t = now;
    cam.update(cam.w, cam.h);
  }
  function zoomAt(sx, sy, factor) {
    cam.ground(sx, sy, cam.ty, g);
    const before = [g[0], g[1]];
    cam.dist = clamp(cam.dist * factor, cam.minDist, cam.maxDist);
    cam.update(cam.w, cam.h);
    cam.ground(sx, sy, cam.ty, g2);
    cam.tx += before[0] - g2[0]; cam.tz += before[1] - g2[1];
    cam.update(cam.w, cam.h);
  }
  function startTwo() {
    const [a, b] = [...pts.values()];
    two = { d: Math.hypot(b.x - a.x, b.y - a.y), ang: Math.atan2(b.y - a.y, b.x - a.x), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, ay: a.y, by: b.y, mode: null, acc: 0, tilt: 0 };
    cam.ground(two.cx, two.cy, cam.ty, g); grab = [g[0], g[1]];
  }

  el.addEventListener('pointerdown', (e) => {
    try { el.setPointerCapture(e.pointerId); } catch { /* synthetic or already-released pointer */ }
    const [x, y] = local(e);
    pts.set(e.pointerId, { x, y });
    coasting = false; vel.x = vel.z = 0; vel.t = performance.now();
    if (pts.size === 1) {
      rotating = e.pointerType === 'mouse' && (e.button === 2 || e.shiftKey || e.ctrlKey);
      moved = 0; downAt = performance.now(); downX = x; downY = y;
      cam.ground(x, y, cam.ty, g); grab = [g[0], g[1]];
      el.classList.add('arrossega');
    } else if (pts.size === 2) startTwo();
    e.preventDefault();
  });
  el.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    const [x, y] = local(e), dx = x - p.x, dy = y - p.y;
    p.x = x; p.y = y; moved += Math.abs(dx) + Math.abs(dy);
    if (pts.size === 1) {
      if (rotating) { cam.yaw -= dx * 0.3 * D; cam.pitch += dy * 0.25 * D; cam.update(cam.w, cam.h); }
      else if (moved > 3) panTo(x, y);
    } else if (pts.size === 2 && two) {
      const [a, b] = [...pts.values()];
      const d = Math.hypot(b.x - a.x, b.y - a.y), ang = Math.atan2(b.y - a.y, b.x - a.x), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
      if (!two.mode) {                    // decide once: both fingers travelling up/down together = tilt
        const da = a.y - two.ay, db = b.y - two.by;
        two.acc += Math.abs(dx) + Math.abs(dy);
        if (two.acc > 14) two.mode = da * db > 0 && Math.abs(da + db) > 16 && Math.abs(d - two.d) < 12 && Math.abs(cx - two.cx) < 14 ? 'tilt' : 'pinch';
        if (two.mode) { two.d = d; two.ang = ang; two.cx = cx; two.cy = cy; cam.ground(cx, cy, cam.ty, g); grab = [g[0], g[1]]; }
      } else if (two.mode === 'tilt') {
        cam.pitch += (cy - two.cy) * 0.28 * D; two.cy = cy; cam.update(cam.w, cam.h);
      } else {
        let da = ang - two.ang; if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
        cam.dist = clamp(cam.dist * (two.d / Math.max(8, d)), cam.minDist, cam.maxDist);
        cam.yaw -= da; two.d = d; two.ang = ang;
        cam.update(cam.w, cam.h);
        panTo(cx, cy);
      }
    }
    onChange();
    e.preventDefault();
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    const p = pts.get(e.pointerId);
    pts.delete(e.pointerId);
    if (pts.size === 1) {                 // from two fingers back to one: re-grab, no jump
      const q = [...pts.values()][0]; two = null; moved = 99;
      cam.ground(q.x, q.y, cam.ty, g); grab = [g[0], g[1]]; vel.x = vel.z = 0;
    } else if (pts.size === 0) {
      el.classList.remove('arrossega'); two = null;
      const quick = performance.now() - downAt < 450 && Math.hypot(p.x - downX, p.y - downY) < 9 && moved < 18;
      if (quick && e.type === 'pointerup') onTap(p.x, p.y);
      else if (!rotating && performance.now() - vel.t < 60 && Math.hypot(vel.x, vel.z) > 0.002) coasting = true;
      rotating = false;
    }
    onChange();
  };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [x, y] = local(e);
    const k = e.deltaMode === 1 ? 16 : 1;
    coasting = false;
    zoomAt(x, y, Math.exp(clamp(e.deltaY * k, -240, 240) * (e.ctrlKey ? 0.008 : 0.0016)));
    onChange();
  }, { passive: false });
  el.addEventListener('dblclick', (e) => { const [x, y] = local(e); zoomAt(x, y, 0.6); onChange(); });
  // Safari: stop the page from pinch-zooming under our own gesture
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) el.addEventListener(t, (e) => e.preventDefault());
  el.tabIndex = 0;
  el.addEventListener('keydown', (e) => {
    const s = cam.dist * 0.06, sy = Math.sin(cam.yaw), cy = Math.cos(cam.yaw);
    const k = e.key;
    if (k === 'ArrowLeft') { if (e.shiftKey) cam.yaw -= 6 * D; else { cam.tx -= cy * s; cam.tz -= sy * s; } }
    else if (k === 'ArrowRight') { if (e.shiftKey) cam.yaw += 6 * D; else { cam.tx += cy * s; cam.tz += sy * s; } }
    else if (k === 'ArrowUp') { if (e.shiftKey) cam.pitch -= 4 * D; else { cam.tx += sy * s; cam.tz -= cy * s; } }
    else if (k === 'ArrowDown') { if (e.shiftKey) cam.pitch += 4 * D; else { cam.tx -= sy * s; cam.tz += cy * s; } }
    else if (k === '+' || k === '=') cam.dist *= 0.85;
    else if (k === '-') cam.dist /= 0.85;
    else return;
    e.preventDefault(); cam.update(cam.w, cam.h); onChange();
  });

  return {
    /** Advance inertia; true while the view is still moving on its own. */
    step(dt) {
      if (!coasting) return false;
      cam.tx += vel.x * dt; cam.tz += vel.z * dt;
      const k = Math.exp(-dt / 280); vel.x *= k; vel.z *= k;
      cam.update(cam.w, cam.h);
      if (Math.hypot(vel.x, vel.z) * 1000 < cam.dist * 0.004) coasting = false;
      return true;
    },
    get busy() { return pts.size > 0 || coasting; },
  };
}
