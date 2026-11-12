// Esbós — orbit camera over the valley floor.
// One finger pans the ground (the point under the finger stays under it), pinch zooms, twist turns,
// two fingers dragged up or down tilt. Mouse: drag pans, wheel zooms, right-drag (or shift-drag) turns and tilts.

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class Camera {
  constructor(el, { bounds, onChange, onTap }) {
    this.el = el;
    this.bounds = bounds; // [halfX, halfZ] km the target may wander
    this.onChange = onChange;
    this.onTap = onTap;
    this.target = [0, 0];
    this.groundY = 0.25; // the plane the fingers hold on to (≈ the valley floor)
    this.dist = 90;
    this.yaw = 0; // 0 = looking north from the south
    this.pitch = 34 * DEG; // angle above the ground
    this.minDist = 8; this.maxDist = 190;
    this.minPitch = 14 * DEG; this.maxPitch = 82 * DEG;
    this.w = 1; this.h = 1;
    this.view = new Float32Array(16); this.proj = new Float32Array(16); this.viewProj = new Float32Array(16);
    this.eye = [0, 0, 0]; this.fwd = [0, 0, -1]; this.right = [1, 0, 0]; this.up = [0, 1, 0];
    this.tanY = 0.3; this.tanX = 0.3; this.near = 1; this.far = 100;
    this.vel = [0, 0]; this.zoomTarget = null; this.zoomAnchor = null;
    this.pointers = new Map();
    this.moving = false;
    this._bind();
  }

  resize(w, h) {
    this.w = w; this.h = h;
    this.tanY = Math.min(0.27 * Math.max(1, h / w), 0.44);
    this.tanX = (this.tanY * w) / h;
    this.update();
  }

  update() {
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch), sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    const t = [this.target[0], this.groundY, this.target[1]];
    const e = this.eye;
    e[0] = t[0] + this.dist * sy * cp; e[1] = t[1] + this.dist * sp; e[2] = t[2] + this.dist * cy * cp;
    const f = this.fwd; f[0] = -sy * cp; f[1] = -sp; f[2] = -cy * cp;
    const r = this.right; r[0] = cy; r[1] = 0; r[2] = -sy;
    const u = this.up; u[0] = r[1] * f[2] - r[2] * f[1]; u[1] = r[2] * f[0] - r[0] * f[2]; u[2] = r[0] * f[1] - r[1] * f[0];
    const v = this.view;
    v[0] = r[0]; v[4] = r[1]; v[8] = r[2]; v[12] = -(r[0] * e[0] + r[1] * e[1] + r[2] * e[2]);
    v[1] = u[0]; v[5] = u[1]; v[9] = u[2]; v[13] = -(u[0] * e[0] + u[1] * e[1] + u[2] * e[2]);
    v[2] = -f[0]; v[6] = -f[1]; v[10] = -f[2]; v[14] = f[0] * e[0] + f[1] * e[1] + f[2] * e[2];
    v[3] = 0; v[7] = 0; v[11] = 0; v[15] = 1;
    this.near = Math.max(0.2, this.dist * 0.06);
    this.far = this.dist * 3.2 + 90;
    const p = this.proj, n = this.near, fa = this.far;
    p.fill(0);
    p[0] = 1 / this.tanX; p[5] = 1 / this.tanY; p[10] = (fa + n) / (n - fa); p[11] = -1; p[14] = (2 * fa * n) / (n - fa);
    const o = this.viewProj;
    for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += p[k * 4 + rr] * v[c * 4 + k];
      o[c * 4 + rr] = s;
    }
  }

  /** km of ground per CSS pixel at the target. */
  get kmPerPx() { return (2 * this.dist * this.tanY) / this.h; }

  /** World → CSS pixels. Returns false when behind the camera. `out` = [x, y, depth]. */
  project(x, y, z, out) {
    const m = this.viewProj;
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (w <= 0.001) return false;
    out[0] = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / w * 0.5 + 0.5) * this.w;
    out[1] = (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w * 0.5) * this.h;
    out[2] = w;
    return true;
  }

  /** Ground point (plane y = groundY) under a CSS pixel. */
  ground(px, py, out) {
    const nx = (px / this.w) * 2 - 1, ny = 1 - (py / this.h) * 2;
    const { fwd: f, right: r, up: u, eye: e } = this;
    let dx = f[0] + r[0] * nx * this.tanX + u[0] * ny * this.tanY;
    let dy = f[1] + r[1] * nx * this.tanX + u[1] * ny * this.tanY;
    let dz = f[2] + r[2] * nx * this.tanX + u[2] * ny * this.tanY;
    if (dy > -0.04) dy = -0.04; // rays at or above the horizon: pretend they land far away
    const t = (this.groundY - e[1]) / dy;
    out[0] = e[0] + dx * t; out[1] = e[2] + dz * t;
    return out;
  }

  _clampTarget() {
    this.target[0] = clamp(this.target[0], -this.bounds[0], this.bounds[0]);
    this.target[1] = clamp(this.target[1], -this.bounds[1], this.bounds[1]);
  }

  /** Change distance / yaw while keeping the ground under (px,py) where it is. */
  _about(px, py, fn) {
    const a = this.ground(px, py, [0, 0]);
    fn();
    this.dist = clamp(this.dist, this.minDist, this.maxDist);
    this.pitch = clamp(this.pitch, this.minPitch, this.maxPitch);
    this.update();
    const b = this.ground(px, py, [0, 0]);
    this.target[0] += a[0] - b[0]; this.target[1] += a[1] - b[1];
    this._clampTarget();
    this.update();
  }

  _changed() { this.onChange?.(); }

  _bind() {
    const el = this.el, P = this.pointers;
    const pos = (e) => { const r = el.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    let grab = null, last = null, lastT = 0, moved = 0, downAt = null, two = null, mouseTurn = false;

    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest?.('a')) return;
      el.setPointerCapture?.(e.pointerId);
      const p = pos(e);
      P.set(e.pointerId, p);
      this.vel[0] = this.vel[1] = 0; this.zoomTarget = null;
      if (P.size === 1) {
        mouseTurn = e.pointerType === 'mouse' && (e.button === 2 || e.shiftKey || e.ctrlKey);
        grab = this.ground(p[0], p[1], [0, 0]); last = p; lastT = performance.now(); moved = 0; downAt = { p, target: e.target, t: lastT };
      } else if (P.size === 2) {
        two = this._twoState(); downAt = null;
      }
    });
    el.addEventListener('pointermove', (e) => {
      if (!P.has(e.pointerId)) return;
      const p = pos(e);
      P.set(e.pointerId, p);
      if (P.size === 1 && last) {
        const dx = p[0] - last[0], dy = p[1] - last[1];
        moved += Math.hypot(dx, dy);
        if (mouseTurn) {
          this.yaw -= dx * 0.006; this.pitch = clamp(this.pitch + dy * 0.005, this.minPitch, this.maxPitch);
          this.update();
        } else if (moved > 3) {
          const g = this.ground(p[0], p[1], [0, 0]);
          const mx = grab[0] - g[0], mz = grab[1] - g[1];
          const now = performance.now(), dt = Math.max(1, now - lastT);
          this.target[0] += mx; this.target[1] += mz;
          this._clampTarget(); this.update();
          const k = 0.6; // smoothed release velocity, km per ms
          this.vel[0] = this.vel[0] * (1 - k) + (mx / dt) * k; this.vel[1] = this.vel[1] * (1 - k) + (mz / dt) * k;
          lastT = now;
        }
        last = p;
        this._changed();
      } else if (P.size === 2 && two) {
        const s = this._twoState();
        const dDist = s.d - two.d0, dMid = s.my - two.my0;
        let dAng = s.a - two.a0; dAng = Math.atan2(Math.sin(dAng), Math.cos(dAng));
        if (!two.mode) {
          const pinchAmt = Math.abs(dDist) + Math.abs(dAng) * s.d * 0.5;
          if (Math.abs(dMid) > 12 && Math.abs(dMid) > pinchAmt * 1.6 && Math.abs(s.ax) > Math.abs(s.ay) * 0.6) two.mode = 'tilt';
          else if (pinchAmt > 9) two.mode = 'pinch';
        }
        if (two.mode === 'tilt') {
          this.pitch = clamp(this.pitch + (s.my - two.my) * 0.0045, this.minPitch, this.maxPitch);
          this.update();
        } else if (two.mode === 'pinch') {
          let da = s.a - two.a; da = Math.atan2(Math.sin(da), Math.cos(da));
          const ratio = two.d / Math.max(20, s.d);
          this._about(s.mx, s.my, () => { this.dist *= ratio; this.yaw -= da; });
          // and let the midpoint drag the ground along
          const g0 = this.ground(two.mx, two.my, [0, 0]), g1 = this.ground(s.mx, s.my, [0, 0]);
          this.target[0] += g0[0] - g1[0]; this.target[1] += g0[1] - g1[1];
          this._clampTarget(); this.update();
        }
        two.d = s.d; two.a = s.a; two.mx = s.mx; two.my = s.my;
        this._changed();
      }
    });
    const end = (e) => {
      if (!P.has(e.pointerId)) return;
      P.delete(e.pointerId);
      if (P.size === 1) {
        const p = [...P.values()][0];
        grab = this.ground(p[0], p[1], [0, 0]); last = p; lastT = performance.now(); moved = 99; two = null; mouseTurn = false;
        this.vel[0] = this.vel[1] = 0;
      } else if (P.size === 0) {
        two = null; last = null;
        if (downAt && moved < 7 && performance.now() - downAt.t < 600) { this.vel[0] = this.vel[1] = 0; this.onTap?.(downAt.target, downAt.p); }
        else if (performance.now() - lastT > 70 || mouseTurn) this.vel[0] = this.vel[1] = 0;
        downAt = null;
        this._changed();
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
    el.addEventListener('wheel', (e) => {
      e.preventDefault();
      const p = pos(e);
      const k = Math.exp(clamp(e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.0016), -0.5, 0.5));
      this.zoomTarget = clamp((this.zoomTarget ?? this.dist) * k, this.minDist, this.maxDist);
      this.zoomAnchor = p;
      this._changed();
    }, { passive: false });
  }

  _twoState() {
    const [a, b] = [...this.pointers.values()];
    const ax = b[0] - a[0], ay = b[1] - a[1];
    const s = { d: Math.hypot(ax, ay), a: Math.atan2(ay, ax), mx: (a[0] + b[0]) / 2, my: (a[1] + b[1]) / 2, ax, ay };
    s.d0 = s.d; s.a0 = s.a; s.my0 = s.my; s.mode = null;
    return s;
  }

  /** Advance inertia. Returns true while something is still moving. */
  tick(dt) {
    let busy = false;
    if (this.pointers.size === 0) {
      const sp = Math.hypot(this.vel[0], this.vel[1]);
      if (sp * this.h / (2 * this.dist * this.tanY) > 0.012) { // faster than ~12 css px per second
        this.target[0] += this.vel[0] * dt; this.target[1] += this.vel[1] * dt;
        const f = Math.exp(-dt / 240);
        this.vel[0] *= f; this.vel[1] *= f;
        this._clampTarget(); this.update(); busy = true;
      } else this.vel[0] = this.vel[1] = 0;
    }
    if (this.zoomTarget != null) {
      const k = 1 - Math.exp(-dt / 90);
      const next = this.dist + (this.zoomTarget - this.dist) * k;
      const [px, py] = this.zoomAnchor;
      this._about(px, py, () => { this.dist = next; });
      if (Math.abs(this.zoomTarget - this.dist) < this.dist * 0.002) this.zoomTarget = null;
      busy = true;
    }
    return busy;
  }
}
