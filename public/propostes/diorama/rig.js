// Camera rig and gestures. The camera looks at a point on the ground from a
// distance, with a compass turn and a tilt.
//   touch: one finger pans the ground · pinch zooms · twist turns · two fingers up/down tilts
//   mouse: drag pans · wheel zooms at the cursor · right-drag (or ctrl/shift-drag) turns and tilts
import * as THREE from './vendor/three.module.min.js';

const GROUND = 1.3; // height of the plane the fingers hold on to
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export function makeRig(camera, el, bounds, surface = () => GROUND) {
  const s = { x: 0, z: 0, dist: 100, az: 0, pitch: 0.7 };      // current state
  const lim = { minDist: 3, maxDist: 400, minPitch: 0.16, maxPitch: 1.42 };
  const vel = { x: 0, z: 0, az: 0 };
  let goal = null;                                            // animated destination (wheel zoom, fly-to)
  let dirty = true, lastMove = 0;
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), hit = new THREE.Vector3(), plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -GROUND);

  function place() {
    s.pitch = clamp(s.pitch, lim.minPitch, lim.maxPitch); s.dist = clamp(s.dist, lim.minDist, lim.maxDist);
    // keep the point we look at on the island; the closer we are, the further we may wander
    const k = clamp(1.05 - (s.dist - lim.minDist) / (lim.maxDist - lim.minDist), 0.25, 1), ex = bounds.x * k, ez = bounds.z * k;
    const e = Math.hypot(s.x / ex, s.z / ez); if (e > 1) { s.x /= e; s.z /= e; }
    const cp = Math.cos(s.pitch);
    camera.position.set(s.x + Math.sin(s.az) * cp * s.dist, GROUND + Math.sin(s.pitch) * s.dist, s.z + Math.cos(s.az) * cp * s.dist);
    const floor = surface(camera.position.x, camera.position.z) + 0.8; // never fly into a mountain
    if (camera.position.y < floor) camera.position.y = floor;
    camera.lookAt(s.x, GROUND, s.z);
    camera.near = Math.max(0.5, s.dist * 0.15); camera.far = s.dist + 400; camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    dirty = true;
  }
  function ground(cx, cy, out, h = GROUND) { // screen point → point on the level plane at height h
    const r = el.getBoundingClientRect(); plane.constant = -h;
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (ray.ray.direction.y > -0.03) { ray.ray.direction.y = -0.03; ray.ray.direction.normalize(); }
    return ray.ray.intersectPlane(plane, out) || out.set(s.x, h, s.z);
  }
  function pick(cx, cy, out) { // the point of the land under a screen point: plane, then height, a few rounds
    let h = GROUND;
    for (let i = 0; i < 4; i++) { ground(cx, cy, out, h); h = surface(out.x, out.z); }
    ground(cx, cy, out, h); out.y = h; return out;
  }
  function holdOn(g, cx, cy) { // move the target so the grabbed point g stays under the screen point
    ground(cx, cy, hit, g.y); s.x += g.x - hit.x; s.z += g.z - hit.z; place();
  }

  // ── pointers ──
  const pts = new Map(); let grab = new THREE.Vector3(), two = null, mode = 'pan', lastT = 0;
  const pair = () => { const [a, b] = [...pts.values()]; return { cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1, ang: Math.atan2(b.y - a.y, b.x - a.x), ay: a.y, by: b.y }; };
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('pointerdown', (e) => {
    el.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    goal = null; vel.x = vel.z = vel.az = 0;
    if (pts.size === 1) { mode = e.pointerType === 'mouse' && (e.button === 2 || e.ctrlKey || e.shiftKey) ? 'orbit' : 'pan'; pick(e.clientX, e.clientY, grab); lastT = performance.now(); }
    if (pts.size === 2) { const p = pair(); two = { ...p, dist: s.dist, az: s.az, pitch: s.pitch, kind: null, g: pick(p.cx, p.cy, new THREE.Vector3()) }; }
  });
  el.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
    const now = performance.now(), dt = Math.max(1, now - lastT); lastT = now; lastMove = now;
    if (pts.size === 1) {
      if (mode === 'orbit') { s.az -= dx * 0.006; s.pitch += dy * 0.005; vel.az = (-dx * 0.006) / dt; place(); return; }
      const ox = s.x, oz = s.z; holdOn(grab, e.clientX, e.clientY);
      vel.x = vel.x * 0.5 + ((s.x - ox) / dt) * 0.5; vel.z = vel.z * 0.5 + ((s.z - oz) / dt) * 0.5;
    } else if (pts.size === 2 && two) {
      const q = pair();
      if (!two.kind) { // decide once what this gesture is: a tilt (both fingers travel up/down together) or a pinch/twist
        const lift = Math.abs(q.cy - two.cy), spread = Math.abs(q.d - two.d), turn = Math.abs(Math.atan2(Math.sin(q.ang - two.ang), Math.cos(q.ang - two.ang))) * q.d * 0.5;
        const together = (q.ay - two.ay) * (q.by - two.by) > 0;
        if (lift > 9 && together && lift > 1.6 * Math.max(spread, turn)) two.kind = 'tilt'; else if (Math.max(spread, turn) > 7 || lift > 22) two.kind = 'pinch';
        if (!two.kind) return;
      }
      if (two.kind === 'tilt') { s.pitch = two.pitch + (q.cy - two.cy) * 0.006; place(); return; }
      s.dist = two.dist * (two.d / q.d);
      s.az = two.az + Math.atan2(Math.sin(q.ang - two.ang), Math.cos(q.ang - two.ang)); // the land turns with the fingers
      place(); holdOn(two.g, q.cx, q.cy);
    }
  });
  const end = (e) => {
    if (!pts.delete(e.pointerId)) return;
    if (performance.now() - lastMove > 90) vel.x = vel.z = vel.az = 0; // the finger rested before lifting: no fling
    two = null;
    if (pts.size === 1) { const [p] = [...pts.values()]; pick(p.x, p.y, grab); mode = 'pan'; vel.x = vel.z = 0; }
  };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  function zoomAt(cx, cy, f, k = 0.012) { // glide to a new distance, keeping the ground under (cx, cy) where it is
    const base = goal || s;
    goal = { ...s, dist: clamp(base.dist * f, lim.minDist, lim.maxDist), anchor: pick(cx, cy, new THREE.Vector3()), cx, cy, k };
  }
  el.addEventListener('wheel', (e) => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(clamp(e.deltaY, -120, 120) * (e.ctrlKey ? 0.012 : 0.0028))); }, { passive: false });

  return {
    state: s, lim, zoomAt,
    set(v) { Object.assign(s, v); goal = null; place(); },
    flyTo(v) { goal = { ...s, ...v, k: 0.004 }; },
    get busy() { return pts.size > 0 || !!goal || Math.abs(vel.x) + Math.abs(vel.z) + Math.abs(vel.az) > 1e-5; },
    /** advance inertia/animation; returns true if the camera moved since the last call */
    update(dt) {
      if (goal) {
        const t = 1 - Math.exp(-dt * goal.k);
        s.dist += (goal.dist - s.dist) * t; s.az += (goal.az - s.az) * t; s.pitch += (goal.pitch - s.pitch) * t;
        if (goal.anchor) { place(); holdOn(goal.anchor, goal.cx, goal.cy); } else { s.x += (goal.x - s.x) * t; s.z += (goal.z - s.z) * t; place(); }
        if (Math.abs(goal.dist - s.dist) < s.dist * 0.002 && Math.abs(goal.az - s.az) < 0.002 && Math.abs(goal.pitch - s.pitch) < 0.002 && (goal.anchor || Math.hypot(goal.x - s.x, goal.z - s.z) < 0.02)) goal = null;
      } else if (!pts.size && Math.abs(vel.x) + Math.abs(vel.z) + Math.abs(vel.az) > 1e-5) {
        s.x += vel.x * dt; s.z += vel.z * dt; s.az += vel.az * dt;
        const f = Math.exp(-dt * 0.0045); vel.x *= f; vel.z *= f; vel.az *= f;
        if (Math.abs(vel.x) + Math.abs(vel.z) < 2e-4 * (s.dist / 50)) vel.x = vel.z = 0;
        if (Math.abs(vel.az) < 2e-5) vel.az = 0;
        place();
      }
      const d = dirty; dirty = false; return d;
    },
    place,
  };
}
