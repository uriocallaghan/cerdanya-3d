// Villages: tiny clusters of cream walls and red-brown or slate roofs, a church
// tower, a few round trees and a thread of smoke. One small sprite per place,
// drawn the first time it comes into view.
import { rng } from './sky.js';

const TAU = Math.PI * 2;
const ROOFS = [['#c9573b', '#e58a5c'], ['#b84c38', '#d9744e'], ['#d06a42', '#eb9a66'], ['#74809f', '#9aa6c4']];

function house(ctx, x, base, w, wall, roofH, roof, R) {
  const side = w * 0.3;
  // shadow side, sunny front
  ctx.fillStyle = '#cfc0c8'; ctx.fillRect(x - w / 2 - side, base - wall, side + 1, wall);
  ctx.fillStyle = R() > 0.3 ? '#fbf0d6' : '#f4e2c0'; ctx.fillRect(x - w / 2, base - wall, w, wall);
  // roof: a gable seen from the front-quarter
  ctx.fillStyle = roof[0];
  ctx.beginPath(); ctx.moveTo(x - w / 2 - side - 1.5, base - wall + 0.5); ctx.lineTo(x - w / 2 - side * 0.4, base - wall - roofH); ctx.lineTo(x + w / 2 - side * 0.5, base - wall - roofH); ctx.lineTo(x + w / 2 + 1.5, base - wall + 0.5); ctx.fill();
  ctx.fillStyle = roof[1];
  ctx.beginPath(); ctx.moveTo(x - w / 2 - side * 0.4, base - wall - roofH); ctx.lineTo(x + w / 2 - side * 0.5, base - wall - roofH); ctx.lineTo(x + w / 2 - side * 0.2, base - wall - roofH * 0.55); ctx.lineTo(x - w / 2 - side * 0.1, base - wall - roofH * 0.55); ctx.fill();
  if (w > 13) {
    ctx.fillStyle = '#7d6a80';
    const n = w > 18 ? 3 : 2;
    for (let i = 0; i < n; i++) ctx.fillRect(x - w / 2 + ((i + 0.5) * w) / n - 1.2, base - wall * 0.62, 2.4, 3);
  }
}
function tree(ctx, x, base, r) {
  ctx.fillStyle = '#255f4c'; ctx.beginPath(); ctx.arc(x, base - r, r, 0, TAU); ctx.fill();
  ctx.fillStyle = '#3f8558'; ctx.beginPath(); ctx.arc(x + r * 0.25, base - r * 1.25, r * 0.62, 0, TAU); ctx.fill();
  ctx.fillStyle = '#69aa62'; ctx.beginPath(); ctx.arc(x + r * 0.4, base - r * 1.45, r * 0.3, 0, TAU); ctx.fill();
}

/** size: 0 farmstead … 4 town */
export function villageSprite(name, size) {
  let seed = 7;
  for (let i = 0; i < name.length; i++) seed = (Math.imul(seed, 31) + name.charCodeAt(i)) | 0;
  const R = rng(seed);
  const n = [2, 4, 8, 14, 30][size], W = [70, 110, 170, 230, 330][size], H = [54, 60, 72, 82, 100][size];
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d'), things = [];
  for (let i = 0; i < n; i++) {
    const t = R(), u = (R() + R() + R()) / 3; // bunched towards the middle
    things.push({ k: 'h', x: 14 + u * (W - 28), t, w: 11 + R() * 9, roof: ROOFS[R() < 0.7 ? Math.floor(R() * 3) : 3] });
  }
  for (let i = 0; i < Math.ceil(n * 0.7) + 1; i++) things.push({ k: 't', x: 8 + R() * (W - 16), t: R(), r: 4 + R() * 4 });
  if (size >= 2) things.push({ k: 'c', x: W * (0.38 + R() * 0.24), t: 0.5 });
  things.sort((a, b) => b.t - a.t);
  const depth = H * (size === 4 ? 0.4 : 0.3);
  for (const o of things) {
    const s = 1 - o.t * 0.22, base = H - 3 - o.t * depth;
    if (o.k === 'h') house(ctx, o.x, base, o.w * s, (8 + R() * 4) * s, (6 + R() * 3) * s, o.roof, R);
    else if (o.k === 't') tree(ctx, o.x, base, o.r * s);
    else {
      // the church: nave and bell tower with a slate cap
      const tw = 8 * s, th = (size === 4 ? 40 : 32) * s;
      house(ctx, o.x + 12 * s, base, 20 * s, 12 * s, 8 * s, ROOFS[3], R);
      ctx.fillStyle = '#d2c3ca'; ctx.fillRect(o.x - tw / 2 - 2.5, base - th, 3, th);
      ctx.fillStyle = '#fdf3da'; ctx.fillRect(o.x - tw / 2, base - th, tw, th);
      ctx.fillStyle = '#6b7697'; ctx.beginPath(); ctx.moveTo(o.x - tw / 2 - 3.5, base - th + 0.5); ctx.lineTo(o.x - 0.5, base - th - 12 * s); ctx.lineTo(o.x + tw / 2 + 1, base - th + 0.5); ctx.fill();
      ctx.fillStyle = '#7d6a80'; ctx.fillRect(o.x - 1.4, base - th + 4, 2.8, 5);
    }
  }
  // smoke
  const sx = W * (0.3 + R() * 0.4), sy = H - 3 - depth * 0.5 - 20;
  ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineCap = 'round'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(sx, sy); ctx.bezierCurveTo(sx + 2, sy - 9, sx - 5, sy - 14, sx + 3, sy - 24); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.5)'; ctx.lineWidth = 3.4;
  ctx.beginPath(); ctx.moveTo(sx + 3, sy - 24); ctx.quadraticCurveTo(sx + 9, sy - 30, sx + 7, sy - 36); ctx.stroke();
  return cv;
}
