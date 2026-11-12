// Hand-designed glyphs, clear-line style: every glyph is a couple of closed paths
// (a flat fill, an optional flat light/shadow facet) and one ink outline.
// All builders append to Path2D objects in world units; (x, y) is the foot of the glyph.

export const INK = '#2b1b14';

export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const poly = (p, pts, x, y, s, flip = 1) => { p.moveTo(x + pts[0] * s * flip, y + pts[1] * s); for (let i = 2; i < pts.length; i += 2) p.lineTo(x + pts[i] * s * flip, y + pts[i + 1] * s); p.closePath(); };

// ---- firs: three variants. unit height 1, tip at (0,-1) ----
const FIRS = [
  { // three tiers
    body: [0, -1, 0.2, -0.64, 0.1, -0.64, 0.31, -0.32, 0.17, -0.32, 0.42, -0.04, 0.07, -0.04, 0.07, 0.06, -0.07, 0.06, -0.07, -0.04, -0.42, -0.04, -0.17, -0.32, -0.31, -0.32, -0.1, -0.64, -0.2, -0.64],
    lite: [0, -1, -0.2, -0.64, -0.1, -0.64, -0.31, -0.32, -0.17, -0.32, -0.42, -0.04, -0.07, -0.04, 0.0, -0.3, -0.03, -0.62],
  },
  { // two tiers, stout
    body: [0, -0.9, 0.24, -0.5, 0.12, -0.5, 0.4, -0.04, 0.07, -0.04, 0.07, 0.06, -0.07, 0.06, -0.07, -0.04, -0.4, -0.04, -0.12, -0.5, -0.24, -0.5],
    lite: [0, -0.9, -0.24, -0.5, -0.12, -0.5, -0.4, -0.04, -0.06, -0.04, 0.0, -0.45],
  },
  { // tall and slim, four tiers
    body: [0, -1.12, 0.15, -0.82, 0.08, -0.82, 0.23, -0.55, 0.12, -0.55, 0.3, -0.29, 0.15, -0.29, 0.36, -0.04, 0.06, -0.04, 0.06, 0.06, -0.06, 0.06, -0.06, -0.04, -0.36, -0.04, -0.15, -0.29, -0.3, -0.29, -0.12, -0.55, -0.23, -0.55, -0.08, -0.82, -0.15, -0.82],
    lite: [0, -1.12, -0.15, -0.82, -0.08, -0.82, -0.23, -0.55, -0.12, -0.55, -0.3, -0.29, -0.15, -0.29, -0.36, -0.04, -0.06, -0.04, 0.0, -0.3, -0.02, -0.8],
  },
];
export function fir(body, lite, x, y, h, v) { const g = FIRS[v % 3]; poly(body, g.body, x, y, h); poly(lite, g.lite, x, y, h); }

// ---- round (broadleaf) tree ----
export function roundTree(body, lite, x, y, h, v) {
  const r = h * (0.34 + 0.05 * (v % 3)), cy = y - h * 0.58;
  body.moveTo(x + r, cy); body.arc(x, cy, r, 0, Math.PI * 2); body.closePath();
  body.rect(x - h * 0.045, y - h * 0.26, h * 0.09, h * 0.3);
  lite.moveTo(x - r * 0.2 + r * 0.55, cy - r * 0.22); lite.arc(x - r * 0.2, cy - r * 0.22, r * 0.55, 0, Math.PI * 2); lite.closePath();
}

// ---- bush ----
export function bush(body, x, y, h) { body.moveTo(x - h * 0.6, y); body.bezierCurveTo(x - h * 0.75, y - h * 0.7, x - h * 0.1, y - h * 0.8, x, y - h * 0.55); body.bezierCurveTo(x + h * 0.2, y - h * 0.95, x + h * 0.85, y - h * 0.6, x + h * 0.6, y); body.closePath(); }

// ---- houses ----
// kind 0: eaves to the viewer (long roof), kind 1: gable to the viewer. Returns nothing; fills wall/roof/dark paths.
export function house(wall, roof, dark, x, y, w, kind, flip) {
  const hw = w * 0.42, hr = w * 0.36, o = w * 0.07;
  if (kind === 0) {
    wall.rect(x - w / 2, y - hw, w, hw);
    poly(roof, [-0.5 - 0.07, -0.42, 0.5 + 0.07, -0.42, 0.5 - 0.1, -0.42 - 0.36, -0.5 + 0.1, -0.42 - 0.36], x, y, w);
    dark.rect(x - w * 0.08 + flip * w * 0.2, y - hw * 0.62, w * 0.16, hw * 0.62); // door
    dark.rect(x - w * 0.07 - flip * w * 0.22, y - hw * 0.72, w * 0.14, hw * 0.3); // window
  } else {
    const g = w * 0.62; // gable front, narrower, with the roof slope receding to one side
    poly(wall, [-0.31, 0, 0.31, 0, 0.31, -0.44, 0, -0.8, -0.31, -0.44], x, y, w);
    poly(roof, [0, -0.8, 0.31 + 0.05, -0.44 + 0.04, 0.31 + 0.05 + 0.34, -0.5, 0.36, -0.86], x, y, w, flip);
    poly(wall, [0.31, 0, 0.31 + 0.34, -0.07, 0.31 + 0.34, -0.47, 0.31, -0.44], x, y, w, flip);
    dark.rect(x - g * 0.12, y - w * 0.26, g * 0.24, w * 0.26);
    dark.rect(x - g * 0.09, y - w * 0.52, g * 0.18, w * 0.14);
  }
  return hw + hr + o;
}

// church: nave + pointed tower. w = nave width
export function church(wall, roof, slate, dark, x, y, w, flip) {
  house(wall, roof, dark, x, y, w, 0, flip);
  const tx = x + flip * w * 0.62, tw = w * 0.34, th = w * 1.05;
  wall.rect(tx - tw / 2, y - th, tw, th);
  poly(slate, [-0.24, -1.05, 0.24, -1.05, 0, -1.78], tx, y, w);
  dark.rect(tx - tw * 0.16, y - th * 0.86, tw * 0.32, th * 0.2);
  // little cross
  dark.rect(tx - w * 0.012, y - w * 1.95, w * 0.024, w * 0.2); dark.rect(tx - w * 0.06, y - w * 1.9, w * 0.12, w * 0.024);
}

// ---- animals & hay ----
export function cow(body, patch, x, y, s, flip) {
  // body
  poly(body, [-0.5, -0.62, 0.34, -0.62, 0.42, -0.74, 0.62, -0.72, 0.66, -0.5, 0.5, -0.44, 0.44, -0.28, 0.42, 0, 0.32, 0, 0.3, -0.26, -0.26, -0.26, -0.28, 0, -0.38, 0, -0.42, -0.28, -0.52, -0.4], x, y, s, flip);
  poly(patch, [-0.3, -0.62, 0.06, -0.62, 0.1, -0.44, -0.12, -0.36, -0.3, -0.46], x, y, s, flip);
  poly(patch, [0.42, -0.74, 0.62, -0.72, 0.64, -0.6, 0.46, -0.6], x, y, s, flip);
}
export function sheep(body, dark, x, y, s, flip) {
  const c = [[-0.2, -0.42, 0.24], [0.08, -0.46, 0.25], [0.28, -0.38, 0.2], [-0.02, -0.3, 0.22]];
  for (const [cx, cy, r] of c) { body.moveTo(x + (cx * flip + r) * s, y + cy * s); body.arc(x + cx * flip * s, y + cy * s, r * s, 0, Math.PI * 2); }
  poly(dark, [0.4, -0.52, 0.6, -0.5, 0.62, -0.34, 0.44, -0.3], x, y, s, flip);
  dark.rect(x - 0.24 * s, y - 0.16 * s, 0.07 * s, 0.16 * s); dark.rect(x + 0.14 * s, y - 0.16 * s, 0.07 * s, 0.16 * s);
}
export function haystack(body, x, y, s) { body.moveTo(x - 0.5 * s, y); body.bezierCurveTo(x - 0.52 * s, y - 0.75 * s, x - 0.2 * s, y - 0.95 * s, x, y - 0.95 * s); body.bezierCurveTo(x + 0.2 * s, y - 0.95 * s, x + 0.52 * s, y - 0.75 * s, x + 0.5 * s, y); body.closePath(); }
