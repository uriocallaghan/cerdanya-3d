// Figures painted on the fixed glass, and the second "slipping" glass whose lever makes them move.
import { rng } from './util.js';

const INK = 'rgba(16,11,9,.92)';
function outline(g, w) { g.lineWidth = w; g.strokeStyle = INK; g.lineJoin = 'round'; g.lineCap = 'round'; g.stroke(); }

function shepherd(g, x, y, s, v) {
  const night = v === 'night', lw = Math.max(1, s * 0.022);
  g.save(); g.translate(x, y);
  // crook
  g.beginPath(); g.moveTo(s * 0.26, 0); g.lineTo(s * 0.3, -s * 1.08); g.arc(s * 0.36, -s * 1.08, s * 0.06, Math.PI, 0); outline(g, lw * 1.6);
  g.beginPath(); g.moveTo(s * 0.26, 0); g.lineTo(s * 0.3, -s * 1.08); g.strokeStyle = '#7a5230'; g.lineWidth = lw * 0.8; g.stroke();
  // legs, boots
  g.beginPath(); g.moveTo(-s * 0.08, -s * 0.36); g.lineTo(-s * 0.1, -s * 0.02); g.lineTo(-s * 0.02, -s * 0.02); g.lineTo(-s * 0.01, -s * 0.36);
  g.moveTo(s * 0.03, -s * 0.36); g.lineTo(s * 0.05, -s * 0.02); g.lineTo(s * 0.13, -s * 0.02); g.lineTo(s * 0.1, -s * 0.36); g.fillStyle = '#4a3a3a'; g.fill(); outline(g, lw);
  // cloak (capa) — warm brown with a blue shadow side
  g.beginPath(); g.moveTo(-s * 0.05, -s * 0.84); g.quadraticCurveTo(-s * 0.24, -s * 0.6, -s * 0.2, -s * 0.3); g.lineTo(s * 0.2, -s * 0.3); g.quadraticCurveTo(s * 0.22, -s * 0.62, s * 0.06, -s * 0.84); g.closePath();
  g.fillStyle = night ? '#2a2650' : '#9a6a3c'; g.fill(); outline(g, lw);
  g.beginPath(); g.moveTo(s * 0.02, -s * 0.8); g.quadraticCurveTo(s * 0.2, -s * 0.6, s * 0.2, -s * 0.3); g.lineTo(s * 0.06, -s * 0.3); g.closePath(); g.fillStyle = night ? 'rgba(10,10,40,.4)' : 'rgba(70,60,120,.35)'; g.fill();
  // arm holding the crook
  g.beginPath(); g.moveTo(s * 0.1, -s * 0.72); g.quadraticCurveTo(s * 0.26, -s * 0.66, s * 0.29, -s * 0.74); outline(g, lw * 4); g.strokeStyle = night ? '#2a2650' : '#8a5c32'; g.lineWidth = lw * 2.4; g.stroke();
  // head, beard, red barretina
  g.beginPath(); g.arc(0, -s * 0.91, s * 0.075, 0, 7); g.fillStyle = night ? '#6a6070' : '#f0c8a0'; g.fill(); outline(g, lw);
  g.beginPath(); g.moveTo(-s * 0.07, -s * 0.93); g.quadraticCurveTo(-s * 0.02, -s * 1.08, s * 0.12, -s * 1.02); g.quadraticCurveTo(s * 0.17, -s * 0.97, s * 0.14, -s * 0.94); g.quadraticCurveTo(s * 0.02, -s * 0.97, s * 0.07, -s * 0.94); g.closePath();
  g.fillStyle = night ? '#4a1830' : '#c8321e'; g.fill(); outline(g, lw);
  g.restore();
}
function girl(g, x, y, s, v) {
  const lw = Math.max(1, s * 0.022);
  g.save(); g.translate(x, y);
  g.beginPath(); g.moveTo(-s * 0.06, -s * 0.3); g.lineTo(-s * 0.06, -s * 0.02); g.moveTo(s * 0.05, -s * 0.3); g.lineTo(s * 0.05, -s * 0.02); outline(g, lw * 2.2);
  // red skirt + white apron
  g.beginPath(); g.moveTo(-s * 0.1, -s * 0.62); g.quadraticCurveTo(-s * 0.26, -s * 0.36, -s * 0.24, -s * 0.26); g.quadraticCurveTo(0, -s * 0.22, s * 0.24, -s * 0.26); g.quadraticCurveTo(s * 0.24, -s * 0.38, s * 0.1, -s * 0.62); g.closePath();
  g.fillStyle = '#d23a26'; g.fill(); outline(g, lw);
  g.beginPath(); g.moveTo(-s * 0.06, -s * 0.58); g.lineTo(-s * 0.11, -s * 0.3); g.lineTo(s * 0.11, -s * 0.3); g.lineTo(s * 0.06, -s * 0.58); g.closePath(); g.fillStyle = '#fbf3df'; g.fill(); outline(g, lw * 0.7);
  // bodice and blouse
  g.beginPath(); g.moveTo(-s * 0.1, -s * 0.62); g.lineTo(-s * 0.09, -s * 0.8); g.quadraticCurveTo(0, -s * 0.85, s * 0.09, -s * 0.8); g.lineTo(s * 0.1, -s * 0.62); g.closePath(); g.fillStyle = '#2c3a6a'; g.fill(); outline(g, lw);
  // left arm resting
  g.beginPath(); g.moveTo(-s * 0.09, -s * 0.78); g.quadraticCurveTo(-s * 0.16, -s * 0.66, -s * 0.13, -s * 0.56); outline(g, lw * 3.4); g.strokeStyle = '#fbf3df'; g.lineWidth = lw * 2; g.stroke();
  // head, braids
  g.beginPath(); g.arc(0, -s * 0.92, s * 0.08, 0, 7); g.fillStyle = '#f2cca6'; g.fill(); outline(g, lw);
  g.beginPath(); g.arc(0, -s * 0.95, s * 0.085, Math.PI * 1.05, Math.PI * 1.95); g.lineTo(s * 0.05, -s * 0.93); g.closePath(); g.fillStyle = '#8a4a22'; g.fill(); outline(g, lw * 0.8);
  for (const d of [-1, 1]) { g.beginPath(); g.moveTo(d * s * 0.07, -s * 0.93); g.quadraticCurveTo(d * s * 0.13, -s * 0.84, d * s * 0.1, -s * 0.76); outline(g, lw * 3); g.strokeStyle = '#8a4a22'; g.lineWidth = lw * 1.8; g.stroke(); }
  g.restore();
}
function girlArm(g, x, y, s) {
  const lw = Math.max(1, s * 0.022);
  g.save(); g.translate(x, y);
  g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(s * 0.14, -s * 0.08, s * 0.16, -s * 0.24); outline(g, lw * 3.6); g.strokeStyle = '#fbf3df'; g.lineWidth = lw * 2.1; g.stroke();
  g.beginPath(); g.arc(s * 0.165, -s * 0.27, s * 0.032, 0, 7); g.fillStyle = '#f2cca6'; g.fill(); outline(g, lw * 0.8);
  // a little white kerchief waving
  g.beginPath(); g.moveTo(s * 0.18, -s * 0.29); g.quadraticCurveTo(s * 0.26, -s * 0.36, s * 0.3, -s * 0.3); g.quadraticCurveTo(s * 0.25, -s * 0.27, s * 0.2, -s * 0.24); g.closePath(); g.fillStyle = '#ffffff'; g.fill(); outline(g, lw * 0.7);
  g.restore();
}
function cow(g, x, y, s, R, v) {
  const lw = Math.max(0.8, s * 0.035);
  g.save(); g.translate(x, y); if (R() < 0.5) g.scale(-1, 1);
  g.beginPath(); for (const lx of [-0.36, -0.22, 0.22, 0.34]) { g.moveTo(lx * s, -s * 0.3); g.lineTo(lx * s, 0); } outline(g, lw * 2.2);
  g.beginPath(); g.moveTo(-s * 0.45, -s * 0.55); g.quadraticCurveTo(0, -s * 0.66, s * 0.4, -s * 0.56); g.quadraticCurveTo(s * 0.48, -s * 0.4, s * 0.38, -s * 0.28); g.quadraticCurveTo(0, -s * 0.24, -s * 0.42, -s * 0.28); g.quadraticCurveTo(-s * 0.5, -s * 0.4, -s * 0.45, -s * 0.55); g.closePath();
  g.fillStyle = v === 'night' ? '#3a3050' : '#b8743e'; g.fill(); outline(g, lw);
  g.beginPath(); g.ellipse(-s * 0.05, -s * 0.44, s * 0.14, s * 0.09, 0.3, 0, 7); g.fillStyle = v === 'night' ? '#6a6a90' : '#fbf3e4'; g.fill();
  g.beginPath(); g.ellipse(-s * 0.55, -s * 0.5, s * 0.1, s * 0.13, -0.5, 0, 7); g.fillStyle = v === 'night' ? '#3a3050' : '#c8844a'; g.fill(); outline(g, lw);
  g.beginPath(); g.moveTo(-s * 0.6, -s * 0.62); g.lineTo(-s * 0.66, -s * 0.7); g.moveTo(-s * 0.5, -s * 0.63); g.lineTo(-s * 0.46, -s * 0.71); outline(g, lw);
  g.beginPath(); g.arc(-s * 0.5, -s * 0.36, s * 0.045, 0, 7); g.fillStyle = '#e8c04a'; g.fill(); outline(g, lw * 0.7); // the bell
  g.restore();
}
function dog(g, x, y, s) {
  const lw = Math.max(0.8, s * 0.04);
  g.save(); g.translate(x, y);
  g.beginPath(); g.moveTo(-s * 0.3, 0); g.lineTo(-s * 0.28, -s * 0.25); g.moveTo(s * 0.22, 0); g.lineTo(s * 0.2, -s * 0.25); outline(g, lw * 2);
  g.beginPath(); g.ellipse(0, -s * 0.33, s * 0.34, s * 0.13, 0, 0, 7); g.fillStyle = '#231a18'; g.fill(); outline(g, lw);
  g.beginPath(); g.ellipse(s * 0.05, -s * 0.28, s * 0.14, s * 0.06, 0, 0, 7); g.fillStyle = '#f4ecdc'; g.fill();
  g.beginPath(); g.ellipse(s * 0.38, -s * 0.45, s * 0.12, s * 0.09, 0.2, 0, 7); g.fillStyle = '#231a18'; g.fill(); outline(g, lw);
  g.beginPath(); g.moveTo(-s * 0.32, -s * 0.36); g.quadraticCurveTo(-s * 0.5, -s * 0.5, -s * 0.48, -s * 0.62); outline(g, lw * 2.6);
  g.restore();
}
function train(g, x, y, s, ang, v) {
  // the little yellow train of the Cerdanya: motor car + two carriages, painted in profile
  const night = v === 'night', lw = Math.max(1, s * 0.03);
  g.save(); g.translate(x, y); g.rotate(ang);
  for (let k = 0; k < 3; k++) {
    const x0 = k * s * 1.08, L = s;
    g.beginPath(); g.rect(x0, -s * 0.36, L, s * 0.3); g.fillStyle = night ? '#6a5a20' : '#f4c62c'; g.fill(); outline(g, lw);
    g.beginPath(); g.rect(x0, -s * 0.13, L, s * 0.06); g.fillStyle = night ? '#401810' : '#9c2c1c'; g.fill(); outline(g, lw * 0.6);
    g.beginPath(); g.moveTo(x0 - s * 0.02, -s * 0.36); g.quadraticCurveTo(x0 + L / 2, -s * 0.44, x0 + L + s * 0.02, -s * 0.36); g.closePath(); g.fillStyle = night ? '#1a1a2a' : '#5a5560'; g.fill(); outline(g, lw * 0.8);
    for (let wdw = 0; wdw < 5; wdw++) { g.fillStyle = night ? '#ffd45e' : '#3a3550'; g.fillRect(x0 + s * (0.08 + wdw * 0.18), -s * 0.31, s * 0.12, s * 0.12); }
    if (k === 0) { g.beginPath(); g.moveTo(x0 + s * 0.35, -s * 0.42); g.lineTo(x0 + s * 0.5, -s * 0.56); g.lineTo(x0 + s * 0.65, -s * 0.42); outline(g, lw * 0.8); }
    for (const wx of [0.15, 0.32, 0.68, 0.85]) { g.beginPath(); g.arc(x0 + wx * L, -s * 0.05, s * 0.055, 0, 7); g.fillStyle = '#1a1414'; g.fill(); }
  }
  if (night) { g.save(); g.globalCompositeOperation = 'lighter'; const gr = g.createRadialGradient(-s * 0.05, -s * 0.2, 0, -s * 0.05, -s * 0.2, s * 0.6); gr.addColorStop(0, 'rgba(255,220,120,.6)'); gr.addColorStop(1, 'rgba(255,200,100,0)'); g.fillStyle = gr; g.fillRect(-s * 0.7, -s * 0.8, s * 1.3, s * 1.2); g.restore(); }
  g.restore();
}

export function paintExtras(g, sg, view, variant, W, H, geom, T, kit) {
  const fig = view.fig || {};
  const R = rng((view.seed || 1) * 7 + 1);
  let info = null;
  // fixed props
  if (variant !== 'winter') for (const c of fig.cows || []) cow(g, c[0] * W, c[1] * H, c[2] * W, rng(c[0] * 1000 | 0), variant);
  if (fig.shepherd) shepherd(g, fig.shepherd[0] * W, fig.shepherd[1] * H, fig.shepherd[2] * W, variant);
  if (fig.dog) dog(g, fig.dog[0] * W, fig.dog[1] * H, fig.dog[2] * W);
  if (fig.track) {
    const [x0, y0, x1, y1, s] = fig.track; const ang = Math.atan2((y1 - y0) * H, (x1 - x0) * W);
    g.save(); g.lineCap = 'round';
    g.beginPath(); g.moveTo(x0 * W, y0 * H); g.lineTo(x1 * W, y1 * H); g.lineWidth = s * W * 0.16; g.strokeStyle = 'rgba(150,120,90,.85)'; g.stroke();
    for (let u = 0; u <= 1; u += 0.012) { const x = (x0 + (x1 - x0) * u) * W, y = (y0 + (y1 - y0) * u) * H; g.save(); g.translate(x, y); g.rotate(ang); g.fillStyle = 'rgba(60,40,30,.8)'; g.fillRect(-1, -s * W * 0.07, 2.2, s * W * 0.14); g.restore(); }
    g.beginPath(); g.moveTo(x0 * W, y0 * H - s * W * 0.04); g.lineTo(x1 * W, y1 * H - s * W * 0.04); g.lineWidth = 1.4; g.strokeStyle = INK; g.stroke();
    g.restore();
  }
  if (fig.girl) girl(g, fig.girl[0] * W, fig.girl[1] * H, fig.girl[2] * W, variant);
  if (!sg) return info;
  // the slipping glass
  if (view.slip === 'clouds') {
    for (const c of view.clouds || []) kit.cumulus(sg, c[0] * W, c[1] * geom.hor, c[2] * W, rng(c[3] || 5), variant);
    info = { kind: 1, motion: 'clouds', pivot: [0.5, 0.5] };
  } else if (view.slip === 'sheep' && fig.flock) {
    const [x0, y0, x1, y1, s] = fig.flock;
    const pts = [];
    for (let i = 0; i < 16; i++) pts.push([x0 + (x1 - x0) * R(), y0 + (y1 - y0) * R()]);
    pts.sort((a, b) => a[1] - b[1]);
    for (const [x, y] of pts) kit.sheep(sg, x * W, y * H, s * W * (0.8 + (y - y0) / (y1 - y0 + 1e-6) * 0.4), R, variant);
    info = { kind: 2, motion: 'sheep', pivot: [0.5, 0.5] };
  } else if (view.slip === 'train' && fig.track) {
    const [x0, y0, x1, y1, s] = fig.track; const ang = Math.atan2((y1 - y0) * H, (x1 - x0) * W);
    const u = fig.trainAt ?? 0.55;
    const ts = s * W * 1.0;
    train(sg, (x0 + (x1 - x0) * u) * W, (y0 + (y1 - y0) * u) * H - s * W * 0.04, ts, ang, variant);
    info = { kind: 2, motion: 'train', pivot: [0.5, 0.5], dir: [(x1 - x0), (y1 - y0)] };
  } else if (view.slip === 'wave' && fig.girl) {
    const [x, y, s] = fig.girl;
    const px = x * W + s * W * 0.09, py = y * H - s * W * 0.77;
    girlArm(sg, px, py, s * W);
    info = { kind: 2, motion: 'wave', pivot: [px / W, py / H] };
  }
  return info;
}
