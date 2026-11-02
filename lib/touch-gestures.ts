import maplibregl from 'maplibre-gl';

/**
 * Direct-manipulation touch gestures for the terrain map.
 *
 * MapLibre 5.21 handles touch well on a flat map, but with terrain it pans in
 * the sea-level plane and, once a gesture is under way, rotates and zooms
 * about the middle of the screen instead of the fingers. On a valley whose
 * floor sits a kilometre up that makes the ground slide away from the finger
 * and a twist swing the map around a point nobody touched.
 *
 * The model here is the one Google and Apple Maps use: the ground point under
 * the finger, or under the midpoint of two fingers, is pinned at the start of
 * the gesture and every frame the camera is solved so it stays there. Pinch,
 * twist and drag all happen at once around that point. Two fingers sliding
 * up or down together tilt instead. Lifting the fingers lets the motion coast
 * to a stop. Taps, double taps, two-finger taps and double-tap-and-drag zoom
 * stay with MapLibre.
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
  setCenter: (center: maplibregl.LngLat) => void;
  setZoom: (zoom: number) => void;
  setBearing: (bearing: number) => void;
  setPitch: (pitch: number) => void;
  isPointOnMapSurface: (point: Point) => boolean;
  /** Despite the name, `z` is a height in metres above the centre of the
   * view: the pixel matrix scales its vertical axis by pixels per metre and
   * leaves out the centre's own elevation. */
  screenPointToMercatorCoordinateAtZ: (point: Point, z: number) => Mercator;
  getCameraLngLat: () => maplibregl.LngLat;
  getCameraAltitude: () => number;
  recalculateZoomAndCenter: (terrain: unknown) => void;
};
type Toggle = { disable: () => void; enable: () => void };
type Internals = {
  _getTransformForUpdate: () => Transform;
  _applyUpdatedTransform: (tr: Transform) => void;
  _elevationFreeze: boolean;
  _requestedCameraState?: Transform;
  _update: () => void;
  dragPan: { _touchPan: Toggle };
  touchZoomRotate: { _touchZoom: Toggle; _touchRotate: Toggle };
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

export type TouchGestures = {
  /** True while a finger is moving the camera or a fling is coasting. */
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

export function attachTouchGestures(
  map: maplibregl.Map,
  container: HTMLElement,
  reduced: boolean,
): TouchGestures {
  const internals = map as unknown as Internals;
  // Keep MapLibre's tap gestures and its touch-action CSS; turn off only the
  // drag, pinch, twist and tilt that this module replaces.
  internals.dragPan._touchPan.disable();
  internals.touchZoomRotate._touchZoom.disable();
  internals.touchZoomRotate._touchRotate.disable();
  map.touchPitch.disable();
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
    moving = false,
    coastFrame = 0,
    stopped = false,
    lastTap = { t: 0, x: 0, y: 0 },
    /** The fling of a pinch whose second finger lifted a moment ago. */
    pinchRelease: { t: number; fling: Fling; pin: Pin; at: Point } | null =
      null;

  const local = (touch: Touch): Point => {
    const rect = canvas.getBoundingClientRect();
    return { x: touch.clientX - rect.left, y: touch.clientY - rect.top };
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
    // after its own gestures, without moving the picture.
    internals._elevationFreeze = false;
    const tr = internals._getTransformForUpdate();
    if (map.terrain && map.getCenterClampedToGround())
      tr.recalculateZoomAndCenter(map.terrain);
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

  const stopCoast = () => {
    if (!coastFrame) return false;
    cancelAnimationFrame(coastFrame);
    coastFrame = 0;
    return true;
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
    // MapLibre keeps the camera it last asked for until a `moveend`, and
    // the renderer has since moved the real one to the ground under the
    // centre. Starting from that stale copy would pin the fingers to a
    // plane at the wrong height, off by more the farther from the centre.
    if (!moving) delete internals._requestedCameraState;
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
    stopped = stopCoast();
    if (map.isEasing()) {
      stopped = true;
      map.stop();
    }
    pinchRelease = null;
    if (touches.length === 1) {
      const point = local(touches[0]);
      const now = performance.now();
      const doubleTap =
        now - lastTap.t < DOUBLE_TAP_MS &&
        Math.hypot(point.x - lastTap.x, point.y - lastTap.y) < DOUBLE_TAP_SLOP;
      if (stopped) finish();
      track(touches, doubleTap ? 'ignored' : 'pending');
      return;
    }
    // A second finger: whatever the first was doing becomes a two-finger
    // gesture pinned at their midpoint, with no jump.
    if (gesture?.mode === 'ignored') return;
    const wasMoving = moving;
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

  const blur = () => {
    gesture = null;
    stopCoast();
    finish();
  };

  const options = { capture: true, passive: false } as const;
  container.addEventListener('touchstart', onStart, options);
  container.addEventListener('touchmove', onMove, options);
  container.addEventListener('touchend', onEnd, options);
  container.addEventListener('touchcancel', onEnd, options);
  window.addEventListener('blur', blur);
  map.on('remove', () => {
    stopCoast();
    container.removeEventListener('touchstart', onStart, options);
    container.removeEventListener('touchmove', onMove, options);
    container.removeEventListener('touchend', onEnd, options);
    container.removeEventListener('touchcancel', onEnd, options);
    window.removeEventListener('blur', blur);
  });

  return {
    moving: () => moving,
    stoppedFling: () => stopped,
  };
}
