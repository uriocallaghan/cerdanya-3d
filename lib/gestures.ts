import maplibregl from 'maplibre-gl';

/**
 * Direct-manipulation camera controls for the terrain map: touch, mouse,
 * wheel and trackpad.
 *
 * MapLibre 5.21 handles input well on a flat map, but with terrain it pans in
 * the plane through the middle of the view and, once a gesture is under way,
 * zooms and rotates about the middle of the screen instead of the pointer.
 * The ground under the cursor slides away from it -- barely moving near the
 * camera, racing near the horizon -- and a wheel notch zooms towards a point
 * nobody pointed at.
 *
 * The model here is the one Google and Apple Maps use: the ground point under
 * the pointer, or under the midpoint of two fingers, is pinned at the start of
 * the gesture and every frame the camera is solved so it stays there.
 *
 * - Drag (one finger or the mouse) pans; a fling coasts to a stop.
 * - Two fingers pinch, twist and pan at once; sliding up or down together
 *   tilts.
 * - The wheel, a trackpad pinch or a double click zooms about the pointer.
 * - Right drag, Ctrl drag or Option/Alt drag orbits about the point under
 *   the pointer: sideways turns, up and down tilts.
 * - Taps, double taps, two-finger taps and double-tap-and-drag zoom, the
 *   keyboard and Shift-drag box zoom stay with MapLibre.
 */

/** Pixels a finger may wander before a touch counts as a drag. */
const TAP_SLOP = 6;
/** Pixels two fingers travel before choosing between tilt and pinch. */
const DECIDE_SLOP = 10;
/** A twist must pass this before the map turns, so a pinch stays straight. */
const ROTATE_THRESHOLD = 6;
/** Once the fingers have clearly pinched, a stray twist needs more. */
const ROTATE_THRESHOLD_PINCHING = 16;
const TILT_DEGREES_PER_PIXEL = 0.4;
/** A touch this soon after a tap, and this close, is a double-tap-and-drag
 * zoom, which MapLibre owns. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP = 40;
/** The fling speed comes from this much recent history... */
const SAMPLE_MS = 100;
/** ...and a finger that held still this long before lifting does not fling. */
const STALE_MS = 60;
/** Decay time constants, in milliseconds, for the coast after a fling. */
const PAN_DECAY = 330;
const ZOOM_DECAY = 160;
const SPIN_DECAY = 260;
const MAX_PAN_SPEED = 1.8; // px per ms
const MAX_ZOOM_SPEED = 0.003; // zoom levels per ms
const MAX_SPIN_SPEED = 0.35; // degrees per ms
/** Pixels the mouse may wander before a press counts as a drag. */
const CLICK_SLOP = 3;
/** Orbit speed: degrees per pixel of mouse travel. */
const ORBIT_TURN = 0.35;
const ORBIT_TILT = 0.3;
/** Zoom levels per pixel of wheel travel: a notch of a mouse wheel reports
 * 100, a trackpad a stream of small steps, a trackpad pinch smaller ones. */
const WHEEL_RATE = 1 / 200;
const TRACKPAD_RATE = 1 / 300;
const PINCH_RATE = 1 / 80;
/** Time constant, in milliseconds, of the glide towards a wheel's target. */
const WHEEL_EASE = 90;
/** A wheel event this long after the last one starts a fresh zoom. */
const WHEEL_IDLE = 250;
/** The anchor may sit at most this many times farther from the camera than
 * the centre of the view; beyond it, near the horizon, a finger's pixel is
 * kilometres of ground and dragging it would hurl the camera away. */
const FAR_ANCHOR = 3;

type Point = { x: number; y: number };
type Mercator = { x: number; y: number; z: number };
/** The parts of MapLibre's transform this module drives. */
type Transform = {
  center: maplibregl.LngLat;
  centerPoint: Point;
  elevation: number;
  pitch: number;
  setCenter: (center: maplibregl.LngLat) => void;
  setZoom: (zoom: number) => void;
  setBearing: (bearing: number) => void;
  setPitch: (pitch: number) => void;
  setFov: (degrees: number) => void;
  isPointOnMapSurface: (point: Point) => boolean;
  /** Despite the name, `z` is a height in metres above the centre of the
   * view: the pixel matrix scales its vertical axis by pixels per metre and
   * leaves out the centre's own elevation. */
  screenPointToMercatorCoordinateAtZ: (point: Point, z: number) => Mercator;
  getCameraLngLat: () => maplibregl.LngLat;
  getCameraAltitude: () => number;
  recalculateZoomAndCenter: (terrain: unknown) => void;
  clone: () => Transform;
};
type Toggle = { disable: () => void; enable: () => void };
type Internals = {
  _getTransformForUpdate: () => Transform;
  _applyUpdatedTransform: (tr: Transform) => void;
  _elevationFreeze: boolean;
  _requestedCameraState?: Transform;
  _update: () => void;
  dragPan: { _touchPan: Toggle; _mousePan: Toggle };
  touchZoomRotate: { _touchZoom: Toggle; _touchRotate: Toggle };
  doubleClickZoom: { _clickZoom: Toggle };
};
type Terrain = {
  pointCoordinate: (point: Point) => maplibregl.MercatorCoordinate | null;
};

/** A ground point pinned to the screen: the camera is solved so that the
 * point `anchor`, `height` metres up, appears at the finger plus `offset`. */
type Pin = { anchor: Point; height: number; offset: Point };
type Sample = {
  t: number;
  x: number;
  y: number;
  zoom: number;
  bearing: number;
};
type Fling = { vx: number; vy: number; vz: number; vb: number };

export type Gestures = {
  /** True while a gesture is moving the camera or its motion is coasting. */
  moving: () => boolean;
  /** True when the latest touch landed on a coasting map and stopped it, so
   * that touch should not also count as a tap on a village. */
  stoppedFling: () => boolean;
};

const mercatorOf = (lngLat: maplibregl.LngLat, altitude: number): Mercator =>
  maplibregl.MercatorCoordinate.fromLngLat(lngLat, altitude);

const angleBetween = (a: Point, b: Point) =>
  (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;

/** Wraps a difference of angles into (-180, 180]. */
const wrap = (degrees: number) => {
  const d = (((degrees + 180) % 360) + 360) % 360;
  return d === 0 ? 180 : d - 180;
};

const clampMagnitude = (value: number, limit: number) =>
  Math.max(-limit, Math.min(limit, value));

export function attachGestures(
  map: maplibregl.Map,
  container: HTMLElement,
  options: {
    reduced: boolean;
    /** The lens for a tilt, so a gesture that tilts sets both together. */
    fieldOfView: (pitch: number) => number;
  },
): Gestures {
  const { reduced, fieldOfView } = options;
  const internals = map as unknown as Internals;
  // Keep MapLibre's taps, keyboard, box zoom and touch-action CSS; turn off
  // only the drags, pinches, twists, tilts and zooms this module replaces.
  internals.dragPan._touchPan.disable();
  internals.dragPan._mousePan.disable();
  internals.touchZoomRotate._touchZoom.disable();
  internals.touchZoomRotate._touchRotate.disable();
  internals.doubleClickZoom._clickZoom.disable();
  map.touchPitch.disable();
  map.dragRotate.disable();
  map.scrollZoom.disable();
  const canvas = map.getCanvas();

  type Gesture = {
    ids: number[];
    mode: 'pending' | 'pan' | 'pinch' | 'tilt' | 'ignored';
    start: Point[];
    startedAt: number;
    zoom: number;
    bearing: number;
    pitch: number;
    pin: Pin;
    /** Unwrapped twist since the start, and the slack it took to engage. */
    twist: number;
    lastAngle: number;
    rotating: boolean;
    rotateSlack: number;
    samples: Sample[];
  };
  let gesture: Gesture | null = null,
    wheel: {
      pin: Pin;
      at: Point;
      zoom: number;
      target: number;
      bearing: number;
      pitch: number;
      ease: number;
      last: number;
    } | null = null,
    moving = false,
    coastFrame = 0,
    stopped = false,
    lastTap = { t: 0, x: 0, y: 0 },
    /** The fling of a pinch whose second finger lifted a moment ago. */
    pinchRelease: { t: number; fling: Fling; pin: Pin; at: Point } | null =
      null;

  const local = (event: { clientX: number; clientY: number }): Point => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const ours = (event: TouchEvent) =>
    Array.from(event.touches).filter((t) =>
      container.contains(t.target as Node),
    );
  const midpoint = (points: Point[]): Point =>
    points.length === 1
      ? points[0]
      : {
          x: (points[0].x + points[1].x) / 2,
          y: (points[0].y + points[1].y) / 2,
        };

  /** Pins the ground under `point`, or a safe stand-in when there is none. */
  const pinAt = (point: Point): Pin => {
    const tr = internals._getTransformForUpdate();
    const center = tr.centerPoint;
    const centerGround = mercatorOf(tr.center, tr.elevation);
    const camera = mercatorOf(tr.getCameraLngLat(), tr.getCameraAltitude());
    const distance = (m: Mercator) =>
      Math.hypot(m.x - camera.x, m.y - camera.y, m.z - camera.z);
    if (tr.isPointOnMapSurface(point)) {
      const ground = (
        map.terrain as unknown as Terrain | null
      )?.pointCoordinate(point);
      // The picking buffer finds the spot but rounds its height to the tile
      // grid; take the height the renderer itself draws there.
      const spot = ground?.toLngLat();
      const height = spot
        ? (map.queryTerrainElevation(spot) ?? ground!.z)
        : tr.elevation;
      const anchor = spot
        ? ground!
        : tr.screenPointToMercatorCoordinateAtZ(point, 0);
      if (
        Number.isFinite(anchor.x) &&
        Number.isFinite(anchor.y) &&
        distance(
          mercatorOf(
            new maplibregl.MercatorCoordinate(anchor.x, anchor.y).toLngLat(),
            height,
          ),
        ) <=
          FAR_ANCHOR * distance(centerGround)
      )
        return { anchor, height, offset: { x: 0, y: 0 } };
    }
    // Near the horizon: move the middle of the view by the finger's pixels.
    return {
      anchor: centerGround,
      height: tr.elevation,
      offset: { x: center.x - point.x, y: center.y - point.y },
    };
  };

  const begin = () => {
    if (moving) return;
    moving = true;
    internals._elevationFreeze = true;
    map.fire('movestart');
    map.fire('dragstart');
  };
  const finish = () => {
    if (!moving) return;
    moving = false;
    // Hand the camera back to the ground under the centre, as MapLibre does
    // after its own gestures, so later moves see the right height. It must
    // leave the camera where it is, and it does not when the relief under
    // the new centre has not loaded (it reads as sea level) or that centre
    // lies outside the bounds it is clamped to. Then keep the height frozen,
    // as it was during the gesture, rather than let the picture jump.
    const tr = internals._getTransformForUpdate();
    if (map.terrain && map.getCenterClampedToGround()) {
      const grounded = tr.clone();
      grounded.recalculateZoomAndCenter(map.terrain);
      const camera = mercatorOf(tr.getCameraLngLat(), tr.getCameraAltitude()),
        moved = mercatorOf(
          grounded.getCameraLngLat(),
          grounded.getCameraAltitude(),
        );
      const metres =
        Math.hypot(camera.x - moved.x, camera.y - moved.y, camera.z - moved.z) /
        maplibregl.MercatorCoordinate.fromLngLat(
          tr.center,
        ).meterInMercatorCoordinateUnits();
      const bound = map.transformCameraUpdate?.(
        grounded as unknown as Parameters<
          NonNullable<maplibregl.Map['transformCameraUpdate']>
        >[0],
      )?.center;
      if (
        grounded.elevation > 1 &&
        metres < 1 &&
        (!bound || bound.distanceTo(grounded.center) < 1)
      ) {
        tr.recalculateZoomAndCenter(map.terrain);
        internals._elevationFreeze = false;
      }
    } else internals._elevationFreeze = false;
    internals._applyUpdatedTransform(tr);
    map.fire('dragend');
    map.fire('moveend');
  };

  /** Sets the camera so the pinned ground point sits under `at`. */
  const place = (
    zoom: number,
    bearing: number,
    pitch: number,
    pin: Pin,
    at: Point,
  ) => {
    // A flight that began after the fingers landed (a village tapped a
    // moment before) must not fight them.
    if (map.isEasing()) map.stop();
    const tr = internals._getTransformForUpdate();
    tr.setZoom(zoom);
    tr.setBearing(bearing);
    tr.setPitch(pitch);
    // The lens follows the tilt; set it before solving, or the ground would
    // be pinned through last frame's lens and slip for a frame.
    tr.setFov(fieldOfView(tr.pitch));
    const target = { x: at.x + pin.offset.x, y: at.y + pin.offset.y };
    // Above the horizon there is no ground to hold; keep the turn and zoom.
    if (tr.isPointOnMapSurface(target)) {
      // Sliding the camera sideways moves every point at one height the
      // same distance, so one step is exact; the second only mops up the
      // latitude scale.
      for (let i = 0; i < 2; i++) {
        const seen = tr.screenPointToMercatorCoordinateAtZ(
          target,
          pin.height - tr.elevation,
        );
        if (!Number.isFinite(seen.x) || !Number.isFinite(seen.y)) break;
        const center = mercatorOf(tr.center, 0);
        tr.setCenter(
          new maplibregl.MercatorCoordinate(
            center.x + pin.anchor.x - seen.x,
            center.y + pin.anchor.y - seen.y,
          ).toLngLat(),
        );
      }
    }
    internals._applyUpdatedTransform(tr);
    internals._update();
    map.fire('move');
  };

  /** Stops a coast or a wheel glide; true if one was running. */
  const stopCoast = () => {
    wheel = null;
    if (!coastFrame) return false;
    cancelAnimationFrame(coastFrame);
    coastFrame = 0;
    return true;
  };
  /** Starts a gesture from wherever the camera is now. */
  const takeOver = () => {
    const interrupted = stopCoast() || map.isEasing();
    if (map.isEasing()) map.stop();
    // MapLibre keeps the camera it last asked for until a `moveend`, and
    // the renderer has since moved the real one to the ground under the
    // centre. Starting from that stale copy would pin the pointer to a
    // plane at the wrong height, off by more the farther from the centre.
    if (moving) finish();
    delete internals._requestedCameraState;
    return interrupted;
  };

  const flingFrom = (samples: Sample[], now: number): Fling | null => {
    const last = samples[samples.length - 1];
    if (reduced || !last || now - last.t > STALE_MS) return null;
    const first = samples.find((s) => last.t - s.t <= SAMPLE_MS) ?? last;
    const dt = last.t - first.t;
    if (dt < 8) return null;
    return {
      vx: clampMagnitude((last.x - first.x) / dt, MAX_PAN_SPEED),
      vy: clampMagnitude((last.y - first.y) / dt, MAX_PAN_SPEED),
      vz: clampMagnitude((last.zoom - first.zoom) / dt, MAX_ZOOM_SPEED),
      vb: clampMagnitude((last.bearing - first.bearing) / dt, MAX_SPIN_SPEED),
    };
  };

  /** Lets the camera carry on along the fling, slowing to a stop. */
  const coast = (fling: Fling, pin: Pin, from: Point) => {
    const at = { ...from };
    let zoom = map.getZoom(),
      bearing = map.getBearing(),
      { vx, vy, vz, vb } = fling,
      before = performance.now();
    const pitch = map.getPitch();
    const step = () => {
      coastFrame = 0;
      // The frame's own timestamp can predate the release, which would
      // run the first step backwards; a long stall must not lurch either.
      const now = performance.now(),
        dt = Math.max(0, Math.min(48, now - before));
      before = now;
      at.x += vx * dt;
      at.y += vy * dt;
      zoom += vz * dt;
      bearing += vb * dt;
      vx *= Math.exp(-dt / PAN_DECAY);
      vy *= Math.exp(-dt / PAN_DECAY);
      vz *= Math.exp(-dt / ZOOM_DECAY);
      vb *= Math.exp(-dt / SPIN_DECAY);
      place(zoom, bearing, pitch, pin, at);
      const done =
        Math.hypot(vx, vy) < 0.02 &&
        Math.abs(vz) < 0.00005 &&
        Math.abs(vb) < 0.003;
      if (done) finish();
      else coastFrame = requestAnimationFrame(step);
    };
    coastFrame = requestAnimationFrame(step);
  };

  /** Starts tracking the given fingers from where they are now. */
  const track = (touches: Touch[], mode: Gesture['mode']) => {
    const fingers = touches.slice(0, 2);
    const points = fingers.map(local);
    gesture = {
      ids: fingers.map((t) => t.identifier),
      mode,
      start: points,
      startedAt: performance.now(),
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      pin: pinAt(midpoint(points)),
      twist: 0,
      lastAngle: points.length === 2 ? angleBetween(points[0], points[1]) : 0,
      rotating: false,
      rotateSlack: 0,
      samples: [],
    };
  };

  const record = (g: Gesture, at: Point, zoom: number, bearing: number) => {
    const t = performance.now();
    g.samples.push({ t, x: at.x, y: at.y, zoom, bearing });
    while (g.samples.length > 2 && t - g.samples[0].t > SAMPLE_MS * 2)
      g.samples.shift();
  };

  const onStart = (event: TouchEvent) => {
    const touches = ours(event);
    if (!touches.length) return;
    pinchRelease = null;
    if (touches.length === 1) {
      stopped = takeOver();
      const point = local(touches[0]);
      const now = performance.now();
      const doubleTap =
        now - lastTap.t < DOUBLE_TAP_MS &&
        Math.hypot(point.x - lastTap.x, point.y - lastTap.y) < DOUBLE_TAP_SLOP;
      track(touches, doubleTap ? 'ignored' : 'pending');
      return;
    }
    // A second finger: whatever the first was doing becomes a two-finger
    // gesture pinned at their midpoint, with no jump.
    if (gesture?.mode === 'ignored') return;
    const wasMoving = moving;
    stopCoast();
    track(touches, 'pending');
    if (wasMoving && gesture) gesture.mode = 'pinch';
  };

  const onMove = (event: TouchEvent) => {
    const g = gesture;
    if (!g || g.mode === 'ignored') return;
    const touches = ours(event);
    const fingers = g.ids.map((id) => touches.find((t) => t.identifier === id));
    if (fingers.some((t) => !t)) return;
    event.preventDefault();
    const points = (fingers as Touch[]).map(local);
    const at = midpoint(points),
      from = midpoint(g.start);

    if (points.length === 1) {
      if (g.mode === 'pending') {
        if (Math.hypot(at.x - from.x, at.y - from.y) < TAP_SLOP) return;
        g.mode = 'pan';
        begin();
      }
      place(g.zoom, g.bearing, g.pitch, g.pin, at);
      record(g, at, g.zoom, g.bearing);
      return;
    }

    const spread = Math.hypot(
        points[1].x - points[0].x,
        points[1].y - points[0].y,
      ),
      startSpread = Math.max(
        1,
        Math.hypot(g.start[1].x - g.start[0].x, g.start[1].y - g.start[0].y),
      );
    const angle = angleBetween(points[0], points[1]);
    g.twist += wrap(angle - g.lastAngle);
    g.lastAngle = angle;

    if (g.mode === 'pending') {
      const travel = [0, 1].map((i) => ({
        x: points[i].x - g.start[i].x,
        y: points[i].y - g.start[i].y,
      }));
      const twistPixels = (Math.abs(g.twist) * Math.PI * spread) / 360;
      const pinch = Math.abs(spread - startSpread);
      const slide = Math.hypot(at.x - from.x, at.y - from.y);
      if (Math.max(pinch, twistPixels, slide) < DECIDE_SLOP) return;
      // Tilt is two fingers side by side sliding the same way up or down,
      // without spreading or turning: the gesture of Google and Apple Maps.
      const sideBySide =
        Math.abs(g.start[1].x - g.start[0].x) >
        Math.abs(g.start[1].y - g.start[0].y);
      const together =
        Math.sign(travel[0].y) === Math.sign(travel[1].y) &&
        Math.abs(travel[0].y) > Math.abs(travel[0].x) &&
        Math.abs(travel[1].y) > Math.abs(travel[1].x);
      if (sideBySide && together && slide > Math.max(pinch, twistPixels)) {
        g.mode = 'tilt';
        // Tilt from here, so the decision costs no jump in the angle.
        g.start = points;
      } else g.mode = 'pinch';
      begin();
    }

    if (g.mode === 'tilt') {
      const pitch = Math.max(
        0,
        Math.min(
          map.getMaxPitch(),
          g.pitch + (from.y - at.y) * TILT_DEGREES_PER_PIXEL,
        ),
      );
      // The ground the fingers first touched stays where it was on screen.
      place(g.zoom, g.bearing, pitch, g.pin, midpoint(g.start));
      return;
    }

    const zoom = g.zoom + Math.log2(spread / startSpread);
    if (!g.rotating) {
      const threshold =
        Math.abs(Math.log2(spread / startSpread)) > 0.25
          ? ROTATE_THRESHOLD_PINCHING
          : ROTATE_THRESHOLD;
      if (Math.abs(g.twist) > threshold) {
        g.rotating = true;
        // Start turning from the threshold rather than snapping past it.
        g.rotateSlack = Math.sign(g.twist) * threshold;
      }
    }
    const bearing = g.rotating
      ? g.bearing - (g.twist - g.rotateSlack)
      : g.bearing;
    place(zoom, bearing, g.pitch, g.pin, at);
    record(g, at, zoom, bearing);
  };

  const onEnd = (event: TouchEvent) => {
    const g = gesture;
    if (!g) return;
    const touches = ours(event);
    const now = performance.now();
    if (event.type === 'touchcancel') {
      gesture = null;
      finish();
      return;
    }
    if (g.ids.every((id) => touches.some((t) => t.identifier === id))) return;
    if (g.mode === 'ignored') {
      if (!touches.length) gesture = null;
      return;
    }
    if (g.ids.length === 1 && g.mode === 'pending') {
      // A tap: remember it so a second touch can become MapLibre's
      // double-tap-and-drag zoom.
      if (now - g.startedAt < DOUBLE_TAP_MS) {
        const point = g.start[0];
        lastTap = { t: now, x: point.x, y: point.y };
      }
      gesture = null;
      return;
    }
    if (touches.length) {
      // One of two fingers lifted: carry on panning with the other, but
      // remember the pinch in case its partner follows straight away.
      if (g.ids.length === 2 && g.mode === 'pinch') {
        const fling = flingFrom(g.samples, now);
        const last = g.samples[g.samples.length - 1];
        if (fling && last)
          pinchRelease = {
            t: now,
            fling,
            pin: g.pin,
            at: { x: last.x, y: last.y },
          };
      }
      track(touches, moving ? 'pan' : 'pending');
      return;
    }
    gesture = null;
    if (!moving) return;
    let fling: Fling | null = null,
      pin = g.pin,
      at = g.samples.length
        ? {
            x: g.samples[g.samples.length - 1].x,
            y: g.samples[g.samples.length - 1].y,
          }
        : midpoint(g.start);
    if (pinchRelease && now - pinchRelease.t < SAMPLE_MS) {
      ({ fling, pin, at } = pinchRelease);
    } else if (g.mode !== 'tilt') fling = flingFrom(g.samples, now);
    pinchRelease = null;
    if (fling) coast(fling, pin, at);
    else finish();
  };

  type Drag = {
    pointerId: number;
    orbit: boolean;
    active: boolean;
    start: Point;
    zoom: number;
    bearing: number;
    pitch: number;
    /** Pinned only once the press turns into a drag: a click needs none. */
    pin: Pin | null;
    samples: Sample[];
  };
  let drag: Drag | null = null,
    /** A drag that began on a village name must not also open it. */
    swallowClick = false;

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'touch' || drag) return;
    const orbit =
      event.button === 2 ||
      (event.button === 0 && (event.altKey || event.ctrlKey));
    // Shift-drag is MapLibre's box zoom; the middle button does nothing.
    if (!orbit && (event.button !== 0 || event.shiftKey)) return;
    swallowClick = false;
    if (orbit) {
      // Nothing else may act on an orbit, not even a name under the cursor.
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    takeOver();
    const start = local(event);
    drag = {
      pointerId: event.pointerId,
      orbit,
      active: false,
      start,
      zoom: map.getZoom(),
      bearing: map.getBearing(),
      pitch: map.getPitch(),
      pin: null,
      samples: [],
    };
  };

  const onPointerMove = (event: PointerEvent) => {
    const d = drag;
    if (!d || event.pointerId !== d.pointerId) return;
    const at = local(event);
    const dx = at.x - d.start.x,
      dy = at.y - d.start.y;
    if (!d.active) {
      if (Math.hypot(dx, dy) < CLICK_SLOP) return;
      d.active = true;
      swallowClick = true;
      // Keep the drag when the pointer leaves the map or crosses a panel.
      container.setPointerCapture(event.pointerId);
      container.dataset.dragging = 'true';
      d.pin = pinAt(d.start);
      begin();
    }
    const pin = d.pin!;
    event.preventDefault();
    if (d.orbit) {
      const pitch = Math.max(
        0,
        Math.min(map.getMaxPitch(), d.pitch - dy * ORBIT_TILT),
      );
      place(d.zoom, d.bearing + dx * ORBIT_TURN, pitch, pin, d.start);
      return;
    }
    place(d.zoom, d.bearing, d.pitch, pin, at);
    const t = performance.now();
    d.samples.push({ t, x: at.x, y: at.y, zoom: d.zoom, bearing: d.bearing });
    while (d.samples.length > 2 && t - d.samples[0].t > SAMPLE_MS * 2)
      d.samples.shift();
  };

  const onPointerUp = (event: PointerEvent) => {
    const d = drag;
    if (!d || event.pointerId !== d.pointerId) return;
    drag = null;
    if (!d.active) return;
    delete container.dataset.dragging;
    if (container.hasPointerCapture(d.pointerId))
      container.releasePointerCapture(d.pointerId);
    const fling =
      d.orbit || event.type === 'pointercancel'
        ? null
        : flingFrom(d.samples, performance.now());
    const last = d.samples[d.samples.length - 1];
    if (fling && last && d.pin) coast(fling, d.pin, { x: last.x, y: last.y });
    else finish();
  };

  const onClick = (event: MouseEvent) => {
    if (!swallowClick) return;
    swallowClick = false;
    event.preventDefault();
    event.stopImmediatePropagation();
  };

  /** Glides the zoom towards the wheel's target, holding its ground point. */
  const glide = () => {
    let before = performance.now();
    const step = () => {
      coastFrame = 0;
      const w = wheel;
      if (!w) return;
      const now = performance.now(),
        dt = Math.max(0, Math.min(48, now - before));
      before = now;
      w.zoom =
        w.ease > 0
          ? w.zoom + (w.target - w.zoom) * (1 - Math.exp(-dt / w.ease))
          : w.target;
      if (Math.abs(w.target - w.zoom) < 0.001) w.zoom = w.target;
      place(w.zoom, w.bearing, w.pitch, w.pin, w.at);
      if (w.zoom === w.target && now - w.last > 120) {
        wheel = null;
        finish();
      } else coastFrame = requestAnimationFrame(step);
    };
    if (!coastFrame) coastFrame = requestAnimationFrame(step);
  };

  /** Zooms by `delta` levels about `at`, gliding when `ease` is above 0. */
  const zoomAbout = (at: Point, delta: number, ease: number) => {
    const now = performance.now();
    const w = wheel;
    if (
      !w ||
      now - w.last > WHEEL_IDLE ||
      Math.hypot(at.x - w.at.x, at.y - w.at.y) > CLICK_SLOP
    ) {
      // A new zoom, or the pointer moved: pin the ground under it afresh.
      const zoom = w ? w.zoom : map.getZoom();
      if (w) {
        wheel = null;
        if (coastFrame) cancelAnimationFrame(coastFrame);
        coastFrame = 0;
      } else takeOver();
      wheel = {
        pin: pinAt(at),
        at,
        zoom,
        target: zoom,
        bearing: map.getBearing(),
        pitch: map.getPitch(),
        ease,
        last: now,
      };
      begin();
    }
    const current = wheel!;
    current.ease = reduced ? 0 : ease;
    current.last = now;
    current.target = Math.max(
      map.getMinZoom(),
      Math.min(map.getMaxZoom(), current.target + delta),
    );
    glide();
  };

  const onWheel = (event: WheelEvent) => {
    if (!container.contains(event.target as Node)) return;
    event.preventDefault();
    if (drag?.active || gesture) return;
    const pixels =
      event.deltaY *
      (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 800 : 1);
    if (!pixels) return;
    // A pinch on a trackpad arrives as a wheel with Ctrl held. A mouse
    // wheel moves in whole notches; a trackpad streams small fractions.
    const pinch = event.ctrlKey;
    const notch =
      !pinch &&
      (event.deltaMode !== 0 ||
        (Math.abs(pixels) >= 50 && Number.isInteger(pixels)) ||
        pixels % 4.000244140625 === 0);
    const rate = pinch ? PINCH_RATE : notch ? WHEEL_RATE : TRACKPAD_RATE;
    const delta = Math.max(-1, Math.min(1, -pixels * rate));
    zoomAbout(local(event), delta, notch ? WHEEL_EASE : 0);
  };

  const onDoubleClick = (event: MouseEvent) => {
    if (!container.contains(event.target as Node)) return;
    event.preventDefault();
    zoomAbout(local(event), event.shiftKey ? -1 : 1, WHEEL_EASE * 1.5);
  };

  // The right button belongs to the orbit, never to a context menu.
  const onContextMenu = (event: MouseEvent) => event.preventDefault();

  const blur = () => {
    gesture = null;
    if (drag?.active) delete container.dataset.dragging;
    drag = null;
    stopCoast();
    finish();
  };

  // Capturing on the container sees a gesture before MapLibre or a village
  // name does, so starting a drag on a name moves the map like anywhere else.
  const listeners: [string, (event: never) => void][] = [
    ['touchstart', onStart],
    ['touchmove', onMove],
    ['touchend', onEnd],
    ['touchcancel', onEnd],
    ['pointerdown', onPointerDown],
    ['pointermove', onPointerMove],
    ['pointerup', onPointerUp],
    ['pointercancel', onPointerUp],
    ['lostpointercapture', onPointerUp],
    ['click', onClick],
    ['wheel', onWheel],
    ['dblclick', onDoubleClick],
    ['contextmenu', onContextMenu],
  ];
  const capture = { capture: true, passive: false } as const;
  for (const [type, listener] of listeners)
    container.addEventListener(type, listener as EventListener, capture);
  window.addEventListener('blur', blur);
  map.on('remove', () => {
    stopCoast();
    for (const [type, listener] of listeners)
      container.removeEventListener(type, listener as EventListener, capture);
    window.removeEventListener('blur', blur);
  });

  return {
    moving: () => moving,
    stoppedFling: () => stopped,
  };
}
