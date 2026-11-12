// Looking at a paper model on a table: the camera orbits a point of the sheet.
// One finger (or the mouse) turns the model, two fingers pinch, twist and slide it; wheel zooms; right-drag slides.
import { perspective, lookAt, multiply, mat4 } from './glu.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class Camera {
  constructor(canvas, onChange) {
    this.canvas = canvas; this.onChange = onChange;
    this.target = [0, 0, 1.2]; this.heading = 0; this.pitch = 0.75; this.dist = 120;
    this.minDist = 14; this.maxDist = 260; this.minPitch = 0.26; this.maxPitch = 1.5; this.reach = 30;
    this.fov = (26 * Math.PI) / 180;
    this.shift = 0; // lens shift: how far below the middle of the picture the target sits (in half-heights)
    this.eye = [0, 0, 0];
    this.proj = mat4(); this.view = mat4(); this.vp = mat4();
    this.width = 1; this.height = 1;
    // inertia
    this.vh = 0; this.vp_ = 0; this.vx = 0; this.vy = 0; this.vz = 0;
    this.pointers = new Map(); this.gesture = null; this.lastT = 0;
    this.bind();
  }

  resize(w, h) { this.width = w; this.height = h; }

  update() {
    const { target: t, heading: h, pitch: p, dist: d } = this;
    const cp = Math.cos(p), sp = Math.sin(p);
    this.eye[0] = t[0] - Math.sin(h) * cp * d; this.eye[1] = t[1] - Math.cos(h) * cp * d; this.eye[2] = t[2] + sp * d;
    lookAt(this.view, this.eye[0], this.eye[1], this.eye[2], t[0], t[1], t[2], 0, 0, 1);
    perspective(this.proj, this.fov, this.width / this.height, Math.max(2, d * 0.08), d + 420);
    this.proj[9] = this.shift;
    multiply(this.vp, this.proj, this.view);
  }

  /** World point → CSS pixels; returns false when behind the camera. `out` = [x, y, depth]. */
  project(x, y, z, out) {
    const m = this.vp, w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (w <= 0) return false;
    out[0] = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * this.width;
    out[1] = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * this.height;
    out[2] = w;
    return true;
  }

  limit() {
    this.pitch = clamp(this.pitch, this.minPitch, this.maxPitch);
    this.dist = clamp(this.dist, this.minDist, this.maxDist);
    const r = Math.hypot(this.target[0], this.target[1]);
    if (r > this.reach) { this.target[0] *= this.reach / r; this.target[1] *= this.reach / r; }
  }

  /** Slide the model under the fingers by a screen delta. */
  pan(dx, dy) {
    const k = (2 * this.dist * Math.tan(this.fov / 2)) / this.height;
    const sh = Math.sin(this.heading), ch = Math.cos(this.heading), up = k / Math.max(0.35, Math.sin(this.pitch));
    this.target[0] += -dx * k * ch + dy * up * sh;
    this.target[1] += dx * k * sh + dy * up * ch;
  }

  /** Advance inertia. Returns true while still moving. */
  step(dt) {
    if (this.pointers.size) return false;
    const speed = Math.abs(this.vh) + Math.abs(this.vp_) + (Math.abs(this.vx) + Math.abs(this.vy)) * 0.004 + Math.abs(this.vz);
    if (speed < 0.002) { this.vh = this.vp_ = this.vx = this.vy = this.vz = 0; return false; }
    this.heading += this.vh * dt; this.pitch += this.vp_ * dt;
    this.pan(this.vx * dt, this.vy * dt);
    this.dist *= Math.exp(this.vz * dt);
    const k = Math.exp(-dt * 4.2);
    this.vh *= k; this.vp_ *= k; this.vx *= k; this.vy *= k; this.vz *= Math.exp(-dt * 7);
    this.limit();
    return true;
  }

  bind() {
    const c = this.canvas, P = this.pointers;
    const touch = () => this.onChange();
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture?.(e.pointerId);
      P.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey });
      this.vh = this.vp_ = this.vx = this.vy = this.vz = 0; this.gesture = null; this.lastT = performance.now();
      c.classList.add('grabbing');
    });
    const up = (e) => {
      if (!P.has(e.pointerId)) return;
      P.delete(e.pointerId); this.gesture = null;
      if (!P.size) { c.classList.remove('grabbing'); if (performance.now() - this.lastT > 90) this.vh = this.vp_ = this.vx = this.vy = 0; touch(); }
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
    c.addEventListener('pointermove', (e) => {
      const p = P.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
      const now = performance.now(), dt = Math.max(0.004, (now - this.lastT) / 1000);
      if (P.size === 1) {
        this.lastT = now;
        if (p.button === 2 || p.button === 1 || p.shift) {
          this.pan(dx, dy);
          this.vx = this.vx * 0.5 + (dx / dt) * 0.5; this.vy = this.vy * 0.5 + (dy / dt) * 0.5;
        } else {
          const kh = 3.3 / Math.max(320, Math.min(this.width, 900)), kp = 2.6 / Math.max(320, Math.min(this.height, 900));
          this.heading += dx * kh; this.pitch += dy * kp;
          this.vh = this.vh * 0.5 + ((dx * kh) / dt) * 0.5; this.vp_ = this.vp_ * 0.5 + ((dy * kp) / dt) * 0.5;
        }
      } else if (P.size === 2) {
        const [a, b] = [...P.values()];
        const g = { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x) };
        if (this.gesture) {
          this.lastT = now;
          this.dist *= this.gesture.d / Math.max(1, g.d);
          let da = g.a - this.gesture.a; if (da > Math.PI) da -= 2 * Math.PI; if (da < -Math.PI) da += 2 * Math.PI;
          this.heading -= da;
          this.pan(g.cx - this.gesture.cx, g.cy - this.gesture.cy);
        }
        this.gesture = g;
      }
      this.limit(); touch();
    });
    c.addEventListener('wheel', (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 32 : 1, d = clamp(e.deltaY * unit, -240, 240);
      if (e.ctrlKey) this.dist *= Math.exp(d * 0.012);       // trackpad pinch
      else { this.dist *= Math.exp(d * 0.0016); this.vz = clamp(this.vz + d * 0.004, -3, 3); }
      this.limit(); touch();
    }, { passive: false });
  }
}
