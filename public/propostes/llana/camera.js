// Llana — the camera on its tripod: orbit a table-top set, pinch from the whole set to a macro shot.
import { m4, clamp, mix } from './gl.js';

export function createCamera(el, T, onChange) {
  const cam = {
    yaw: 0.32, pitch: 0.72, dist: 100, target: [0, 1.4, 0], eye: [0, 0, 0],
    view: new Float32Array(16), proj: new Float32Array(16), vp: new Float32Array(16),
    fovy: 0.5, aspect: 1, w: 1, h: 1, fit: 100, minDist: 3.4, maxDist: 200, moving: false,
  };
  const vel = { yaw: 0, pitch: 0, x: 0, z: 0, zoom: 0 };
  const LIM = T.modelR - 3;

  cam.resize = (w, h) => {
    cam.w = w; cam.h = h; cam.aspect = w / h;
    const MIN_FOV = (25 * Math.PI) / 180;                        // across the short side: a longish lens
    cam.fovy = cam.aspect >= 1 ? MIN_FOV : 2 * Math.atan(Math.tan(MIN_FOV / 2) / cam.aspect);
    const hf = cam.aspect >= 1 ? 2 * Math.atan(Math.tan(cam.fovy / 2) * cam.aspect) : MIN_FOV;
    cam.fit = Math.max((T.modelR * 1.04) / Math.tan(hf / 2), (T.modelR * 0.8) / Math.tan(cam.fovy / 2));
    cam.maxDist = cam.fit * (cam.aspect < 1 ? 0.92 : 1.12);
    cam.dist = Math.min(cam.dist, cam.maxDist);
  };
  cam.update = () => {
    cam.pitch = clamp(cam.pitch, 0.2, 1.42); cam.dist = clamp(cam.dist, cam.minDist, cam.maxDist);
    { const ox = cam.target[0] - T.matC[0], oz = cam.target[2] - T.matC[1], r = Math.hypot(ox, oz); if (r > LIM) { cam.target[0] = T.matC[0] + (ox / r) * LIM; cam.target[2] = T.matC[1] + (oz / r) * LIM; } }
    const g = T.ground(cam.target[0], cam.target[2]), ty = g > 0 ? g + 0.25 : 0.3;      // the pivot rides on the wool
    cam.settling = Math.abs(ty - cam.target[1]) > 0.004;
    cam.target[1] = cam.settling ? mix(cam.target[1], ty, 0.22) : ty;
    for (let it = 0; it < 4; it++) {
      const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
      cam.eye[0] = cam.target[0] + cam.dist * cp * Math.sin(cam.yaw); cam.eye[1] = cam.target[1] + cam.dist * sp; cam.eye[2] = cam.target[2] + cam.dist * cp * Math.cos(cam.yaw);
      const floor = Math.max(T.ground(cam.eye[0], cam.eye[2]), 0) + 0.9;
      if (cam.eye[1] >= floor || cam.pitch >= 1.4) break;
      cam.pitch += 0.04;                                        // never dip into the wool or under the table
    }
    const near = Math.max(0.15, cam.dist * 0.08), far = 1400;
    m4.perspective(cam.proj, cam.fovy, cam.aspect, near, far);
    // on the wide shot, lower the set in the frame so the sky cloth shows above it
    const wide = clamp((cam.dist / cam.fit - 0.35) / 0.5, 0, 1);
    cam.proj[9] = (cam.aspect < 1 ? 0.34 : 0.32) * wide;
    m4.lookAt(cam.view, cam.eye, cam.target);
    m4.mul(cam.vp, cam.proj, cam.view);
  };
  /** world → css px; returns false when behind the camera. */
  cam.project = (x, y, z, out) => {
    const m = cam.vp, w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (w <= 0.01) return false;
    out[0] = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * cam.w;
    out[1] = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * cam.h;
    out[2] = w; return true;
  };
  const kmPerPx = () => (2 * cam.dist * Math.tan(cam.fovy / 2)) / cam.h;
  const pan = (dx, dy) => {
    const s = kmPerPx(), c = Math.cos(cam.yaw), sn = Math.sin(cam.yaw), f = dy * s / Math.max(Math.sin(cam.pitch), 0.4), r = dx * s;
    const mx = -c * r - sn * f, mz = sn * r - c * f;
    cam.target[0] += mx; cam.target[2] += mz; return [mx, mz];
  };
  const zoomAt = (k, cx, cy) => {
    const before = cam.dist; cam.dist = clamp(cam.dist * k, cam.minDist, cam.maxDist);
    const real = cam.dist / before;
    if (cx != null) { const ox = cx - cam.w / 2, oy = cy - cam.h / 2; pan(-ox * (1 - real) / real, -oy * (1 - real) / real); }
  };

  // ---- input ----
  const pts = new Map(); let last = 0, pinch = null, moved = 0;
  const touch = () => { cam.moving = true; onChange(); };
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('pointerdown', (e) => {
    if (e.target.closest && e.target.closest('a')) return;
    if (e.target.tagName === 'CANVAS') el.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey });
    vel.yaw = vel.pitch = vel.x = vel.z = vel.zoom = 0; pinch = null; moved = 0; last = performance.now();
    el.classList.add('grabbing');
  });
  el.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
    const now = performance.now(), dt = Math.max(4, now - last) / 1000; last = now;
    if (pts.size === 1) {
      if (p.button === 2 || p.shift) { const [mx, mz] = pan(dx, dy); vel.x = mix(vel.x, mx / dt, 0.5); vel.z = mix(vel.z, mz / dt, 0.5); }
      else { const a = -dx * 0.0062, b = dy * 0.0045; cam.yaw += a; cam.pitch += b; vel.yaw = mix(vel.yaw, a / dt, 0.5); vel.pitch = mix(vel.pitch, b / dt, 0.5); }
    } else if (pts.size === 2) {
      const [a, b] = [...pts.values()], d = Math.hypot(a.x - b.x, a.y - b.y), ang = Math.atan2(b.y - a.y, b.x - a.x), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      if (pinch) {
        zoomAt(pinch.d / Math.max(d, 1), mx, my);
        let da = ang - pinch.ang; da -= Math.PI * 2 * Math.round(da / (Math.PI * 2)); cam.yaw -= da;
        const [vx, vz] = pan(mx - pinch.mx, my - pinch.my); vel.x = mix(vel.x, vx / dt, 0.4); vel.z = mix(vel.z, vz / dt, 0.4);
      }
      pinch = { d, ang, mx, my };
    }
    touch();
  });
  const up = (e) => {
    if (!pts.delete(e.pointerId)) return;
    pinch = null; if (!pts.size) el.classList.remove('grabbing');
    if (performance.now() - last > 90) vel.yaw = vel.pitch = vel.x = vel.z = 0;   // held still before letting go
    touch();
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', (e) => {
    e.preventDefault();
    const k = Math.exp(clamp(e.deltaY, -160, 160) * (e.ctrlKey ? 0.011 : 0.0016));
    zoomAt(k, e.clientX, e.clientY); touch();
  }, { passive: false });
  addEventListener('keydown', (e) => {
    const k = e.key; let hit = true;
    if (k === 'ArrowLeft') cam.yaw -= 0.12; else if (k === 'ArrowRight') cam.yaw += 0.12; else if (k === 'ArrowUp') cam.pitch += 0.06; else if (k === 'ArrowDown') cam.pitch -= 0.06;
    else if (k === '+' || k === '=') zoomAt(0.85); else if (k === '-') zoomAt(1.18); else hit = false;
    if (hit) { e.preventDefault(); touch(); }
  });
  cam.wasTap = () => moved < 8;

  /** inertia; returns true while the camera is still drifting */
  cam.step = (dt) => {
    if (pts.size) return true;
    const sp = Math.abs(vel.yaw) + Math.abs(vel.pitch) + (Math.abs(vel.x) + Math.abs(vel.z)) / Math.max(cam.dist, 1);
    if (sp < 0.004) { vel.yaw = vel.pitch = vel.x = vel.z = 0; cam.moving = false; return false; }
    cam.yaw += vel.yaw * dt; cam.pitch += vel.pitch * dt; cam.target[0] += vel.x * dt; cam.target[2] += vel.z * dt;
    const k = Math.exp(-dt * 4.2); vel.yaw *= k; vel.pitch *= k; vel.x *= k; vel.z *= k;
    return true;
  };
  return cam;
}
