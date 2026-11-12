// Stage G: grisaille — the vitreous paint fired onto the glass. Trace lines (crisp, dark)
// on a 2× canvas, plus a soft "matting" layer (badgered shading) and a silver-stain mask.
import { createCanvas } from '@napi-rs/canvas';
import { hash2, fbm, chamfer } from './terrain.mjs';
import { WW, WH, BORDER, BAND } from './oblique.mjs';
import { K } from './scene.mjs';

const S = 2; // trace canvas scale

// broad-nib capitals for the inscription (designed here, not a font)
const arc = (cx, cy, rx, ry, a0, a1, n = 24) => Array.from({ length: n + 1 }, (_, i) => { const a = ((a0 + ((a1 - a0) * i) / n) * Math.PI) / 180; return [cx + rx * Math.cos(a), cy + ry * Math.sin(a)]; });
const GLYPHS = {
  L: { w: 0.7, s: [[[0.18, 0], [0.18, 1]], [[0.18, 1], [0.66, 1], [0.7, 0.86]], [[0.0, 0.0], [0.34, 0.0]]] },
  A: { w: 0.86, s: [[[0.04, 1], [0.43, 0]], [[0.43, 0], [0.82, 1]], [[0.22, 0.62], [0.66, 0.62]], [[-0.04, 1], [0.16, 1]], [[0.72, 1], [0.92, 1]]] },
  C: { w: 0.8, s: [arc(0.5, 0.5, 0.42, 0.5, -55, -300)] },
  E: { w: 0.78, s: [arc(0.5, 0.5, 0.42, 0.5, -60, -300), [[0.14, 0.5], [0.58, 0.5]], [[0.74, 0.08], [0.74, 0.28]]] },
  R: { w: 0.82, s: [[[0.16, 0], [0.16, 1]], [[0.16, 0], [0.48, 0], ...arc(0.48, 0.25, 0.26, 0.25, -90, 90).slice(1), [0.16, 0.5]], [[0.4, 0.5], [0.8, 1]], [[0.0, 1], [0.32, 1]]] },
  D: { w: 0.86, s: [[[0.16, 0], [0.16, 1]], [[0.0, 0], [0.3, 0], ...arc(0.3, 0.5, 0.5, 0.5, -90, 90).slice(1), [0.0, 1]]] },
  N: { w: 0.86, s: [[[0.12, 1], [0.12, 0]], [[0.12, 0], [0.76, 1]], [[0.76, 1], [0.76, 0]], [[-0.02, 1], [0.26, 1]], [[0.62, 0], [0.9, 0]]] },
  Y: { w: 0.82, s: [[[0.04, 0], [0.42, 0.52]], [[0.8, 0], [0.42, 0.52]], [[0.42, 0.52], [0.42, 1]], [[0.24, 1], [0.6, 1]]] },
  ' ': { w: 0.5, s: [] },
};
function nibStroke(ctx, pts, ox, oy, h, nibW, ang = -0.6) {
  const nx = Math.cos(ang) * nibW, ny = Math.sin(ang) * nibW;
  for (let k = 0; k <= 10; k++) {
    const f = k / 10 - 0.5;
    ctx.beginPath();
    pts.forEach(([x, y], i) => { const X = ox + x * h + nx * f, Y = oy + y * h + ny * f; i ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y); });
    ctx.stroke();
  }
}

// x positions of the rosettes in the inscription band (the band's glass joints run through them)
export function bandRosettes() {
  const txt = 'LA CERDANYA', h = BAND * 0.5;
  let tw = 0; for (const ch of txt) tw += GLYPHS[ch].w * h + h * 0.14;
  tw -= h * 0.14;
  const xA = WW / 2 - tw / 2 + 2 * (GLYPHS.L.w * h + h * 0.14) - h * 0.05;
  return [BORDER + 46, xA - h * 0.1, WW - BORDER - 46];
}

export function paint(sc, sg, pieces) {
  const N = WW * WH;
  const label = sg.label;
  const byId = new Map(pieces.map((p) => [p.id, p]));
  const kindAt = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= WW || y >= WH) return -1; const l = label[y * WW + x]; return l ? byId.get(l).kind : -1; };
  const idAt = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= WW || y >= WH) return 0; return label[y * WW + x]; };
  // distance to piece boundary
  const bmask = new Uint8Array(N);
  for (let y = 0; y < WH; y++) for (let x = 0; x < WW; x++) {
    const i = y * WW + x, a = label[i];
    if ((x < WW - 1 && label[i + 1] !== a) || (y < WH - 1 && label[i + WW] !== a) || (x > 0 && label[i - 1] !== a) || (y > 0 && label[i - WW] !== a)) bmask[i] = 1;
  }
  const bd = chamfer(bmask, WW, WH);
  const dAt = (x, y) => { x = Math.round(x); y = Math.round(y); if (x < 0 || y < 0 || x >= WW || y >= WH) return 0; return bd[y * WW + x]; };

  const cv = createCanvas(WW * S, WH * S), ctx = cv.getContext('2d');
  ctx.scale(S, S);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const ink = (a) => `rgba(0,0,0,${a})`;
  const R = (a, b, c) => hash2(Math.floor(a * 7.13), Math.floor(b * 3.71), c);

  // ---------------- forests: little firs, darker on the shaded (left) flank
  for (let gy = 0; gy < WH; gy += 6.5) for (let gx = 0; gx < WW; gx += 6) {
    const x = gx + (R(gx, gy, 1) - 0.5) * 5 + ((gy / 6.5) % 2) * 3, y = gy + (R(gx, gy, 2) - 0.5) * 4;
    if (kindAt(x, y) !== K.FOREST) continue;
    if (dAt(x, y) < 4.2) continue;
    const p = byId.get(idAt(x, y)); const hz = p.haze ? 0.55 : 1;
    const hgt = 6.5 + R(gx, gy, 3) * 3, wid = hgt * 0.42;
    ctx.fillStyle = ink(0.42 * hz);
    ctx.beginPath(); ctx.moveTo(x, y - hgt); ctx.lineTo(x - wid, y); ctx.lineTo(x, y - 0.6); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = ink(0.7 * hz); ctx.lineWidth = 0.55;
    ctx.beginPath(); ctx.moveTo(x - wid, y); ctx.lineTo(x, y - hgt); ctx.lineTo(x + wid, y);
    ctx.moveTo(x - wid * 0.7, y - hgt * 0.4); ctx.lineTo(x, y - hgt * 0.62); ctx.lineTo(x + wid * 0.7, y - hgt * 0.4);
    ctx.stroke();
  }
  // ---------------- meadows & alpine pasture: grass tufts and stipple
  for (let gy = 0; gy < WH; gy += 9) for (let gx = 0; gx < WW; gx += 9) {
    const x = gx + R(gx, gy, 4) * 9, y = gy + R(gx, gy, 5) * 9; const k = kindAt(x, y);
    if (k !== K.MEADOW && k !== K.ALPINE) continue;
    if (dAt(x, y) < 3.5) continue;
    const p = byId.get(idAt(x, y)); const hz = p.haze ? 0.5 : 1;
    if (R(gx, gy, 6) < 0.55) {
      ctx.strokeStyle = ink(0.5 * hz); ctx.lineWidth = 0.5;
      ctx.beginPath(); ctx.moveTo(x - 1.6, y - 1.8); ctx.lineTo(x, y + 0.6); ctx.lineTo(x + 0.4, y - 2.6); ctx.moveTo(x, y + 0.6); ctx.lineTo(x + 1.9, y - 1.5); ctx.stroke();
    } else {
      ctx.fillStyle = ink(0.45 * hz); ctx.beginPath(); ctx.arc(x, y, 0.55, 0, 7); ctx.fill();
    }
  }
  // ---------------- rock: fissures running down the slope + stipple in the shade
  for (let gy = 0; gy < WH; gy += 8) for (let gx = 0; gx < WW; gx += 7) {
    let x = gx + R(gx, gy, 7) * 7, y = gy + R(gx, gy, 8) * 8; const k = kindAt(x, y);
    if (k !== K.ROCK && k !== K.SNOW) continue;
    if (dAt(x, y) < 3) continue;
    const p = byId.get(idAt(x, y)); const id = p.id;
    if (k === K.ROCK && R(gx, gy, 9) < 0.5) {
      ctx.strokeStyle = ink(0.62); ctx.lineWidth = 0.5 + R(gx, gy, 10) * 0.5;
      ctx.beginPath(); ctx.moveTo(x, y);
      const len = 6 + R(gx, gy, 11) * 12; const lean = (R(gx, gy, 12) - 0.5) * 0.9;
      for (let s = 0; s < len; s += 2) { x += lean + (R(x, y, 13) - 0.5) * 1.6; y += 2; if (idAt(x, y) !== id || dAt(x, y) < 2.5) break; ctx.lineTo(x, y); }
      ctx.stroke();
    } else if (p.tone < 0.75) {
      ctx.fillStyle = ink(k === K.SNOW ? 0.22 : 0.4);
      for (let s = 0; s < 3; s++) { const xx = x + (R(x, s, 14) - 0.5) * 6, yy = y + (R(y, s, 15) - 0.5) * 6; if (idAt(xx, yy) === id && dAt(xx, yy) > 2) { ctx.beginPath(); ctx.arc(xx, yy, 0.45, 0, 7); ctx.fill(); } }
    }
  }
  // ---------------- fields: furrows parallel to the parcel
  for (const p of pieces) {
    if (p.kind !== K.FIELD) continue;
    const ang = -0.42 + (hash2(p.parcel % 9973, 9, 1) > 0.5 ? Math.PI / 2 : 0) + (hash2(p.id, 2, 2) - 0.5) * 0.2;
    const dx = Math.cos(ang), dy = Math.sin(ang) * 0.75, nx = -dy, ny = dx;
    const sp = 2.6 + hash2(p.id, 3, 3) * 1.6;
    const [x0, y0, x1, y1] = p.bbox; const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rad = Math.hypot(x1 - x0, y1 - y0) / 2 + 2;
    ctx.strokeStyle = ink(0.32 + hash2(p.id, 4, 4) * 0.18); ctx.lineWidth = 0.45;
    for (let o = -rad; o <= rad; o += sp) {
      ctx.beginPath(); let pen = false;
      for (let t = -rad; t <= rad; t += 0.8) {
        const x = cx + dx * t + nx * o, y = cy + dy * t + ny * o;
        const ok = idAt(x, y) === p.id && dAt(x, y) > 2.4;
        if (ok) { pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; } else pen = false;
      }
      ctx.stroke();
    }
    // a haystack or two on golden fields
    if (p.col[2] < 0.45 && p.area > 260 && hash2(p.id, 5, 5) < 0.5) {
      const x = p.cx, y = p.cy;
      if (dAt(x, y) > 4) { ctx.fillStyle = ink(0.5); ctx.beginPath(); ctx.ellipse(x, y, 2.3, 1.6, 0, Math.PI, 0); ctx.fill(); }
    }
  }
  // ---------------- water: ripple dashes
  for (let gy = 0; gy < WH; gy += 3) for (let gx = 0; gx < WW; gx += 7) {
    const x = gx + R(gx, gy, 16) * 7, y = gy; const k = kindAt(x, y);
    if (k !== K.RIVER && k !== K.LAKE) continue;
    if (dAt(x, y) < 2.2 || R(gx, gy, 17) < 0.45) continue;
    ctx.strokeStyle = ink(0.35); ctx.lineWidth = 0.45;
    ctx.beginPath(); ctx.moveTo(x - 1.6, y); ctx.quadraticCurveTo(x, y - 0.8, x + 1.6, y); ctx.stroke();
  }
  // ---------------- clouds: cauliflower contours inside each puff
  for (const c of sc.clouds) for (const [px, py, r] of c.puffs) {
    ctx.strokeStyle = ink(0.45); ctx.lineWidth = 0.95;
    const rr = r - 8;
    ctx.beginPath(); let pen = false;
    for (let a = 190; a <= 300; a += 4) {
      const x = px + rr * Math.cos((a * Math.PI) / 180), y = py + rr * Math.sin((a * Math.PI) / 180) * 0.92;
      const ok = kindAt(x, y) === K.CLOUD && dAt(x, y) > 3;
      if (ok) { pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; } else pen = false;
    }
    ctx.stroke();
  }
  // a few swallows
  for (const [x, y, s] of [[640, 640, 1], [668, 626, 0.8], [612, 660, 0.7], [205, 330, 0.9]]) {
    ctx.strokeStyle = ink(0.8); ctx.lineWidth = 1.1 * s;
    ctx.beginPath(); ctx.moveTo(x - 7 * s, y - 2 * s); ctx.quadraticCurveTo(x - 3 * s, y - 4 * s, x, y); ctx.quadraticCurveTo(x + 3 * s, y - 4 * s, x + 7 * s, y - 2.5 * s); ctx.stroke();
  }
  // ---------------- far ranges: ridge hatching
  for (let gx = 0; gx < WW; gx += 5) for (let k = 0; k < 3; k++) {
    const y = sc.farLine(k, gx);
    if (kindAt(gx, y + 3) !== K.FAR || dAt(gx, y + 3) < 2.5) continue;
    if (R(gx, k, 18) < 0.4) continue;
    ctx.strokeStyle = ink(0.3); ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(gx, y + 3); ctx.lineTo(gx - 2.5, y + 9 + R(gx, k, 19) * 6); ctx.stroke();
  }
  // ---------------- villages
  for (const v of sg.villages) for (const part of v.glyph) {
    const xs = part.poly.map((p) => p[0]), ys = part.poly.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const w = x1 - x0, h = y1 - y0;
    if (part.kind === K.WALL) {
      ctx.fillStyle = ink(0.85);
      const n = Math.max(1, Math.floor(w / 5));
      for (let i = 0; i < n; i++) { const wx = x0 + 2.5 + i * ((w - 4) / n); ctx.fillRect(wx, y0 + h * 0.3, 1.4, 1.8); }
      ctx.fillRect(x0 + w * 0.55, y1 - 3.2, 1.8, 3);
    } else if (part.kind === K.TOWER) {
      ctx.fillStyle = ink(0.88);
      ctx.beginPath(); ctx.moveTo(x0 + w * 0.3, y0 + 5); ctx.lineTo(x0 + w * 0.3, y0 + 2.6); ctx.arc(x0 + w * 0.5, y0 + 2.6, w * 0.2, Math.PI, 0); ctx.lineTo(x0 + w * 0.7, y0 + 5); ctx.fill();
      ctx.fillRect(x0 + w * 0.42, y0 + h * 0.55, w * 0.16, 2.2);
    } else if (part.kind === K.ROOF) {
      ctx.strokeStyle = ink(0.55); ctx.lineWidth = 0.45;
      for (let yy = y1 - 1.6; yy > y0 + 0.8; yy -= 1.7) { ctx.beginPath(); ctx.moveTo(x0 + 1, yy); ctx.lineTo(x1 - 1, yy); ctx.stroke(); }
      if (part.tower) { // cross on the spire (stained gold)
        const cx = (x0 + x1) / 2; ctx.strokeStyle = ink(0.9); ctx.lineWidth = 0.7;
        ctx.beginPath(); ctx.moveTo(cx, y0); ctx.lineTo(cx, y0 - 4.5); ctx.moveTo(cx - 1.6, y0 - 3.2); ctx.lineTo(cx + 1.6, y0 - 3.2); ctx.stroke();
      }
    }
  }
  // priority-1 hamlets: tiny painted houses on whatever glass they sit on
  for (const v of sc.villages) {
    if (v.priority !== 1 || !v.visible) continue;
    if (![K.MEADOW, K.ALPINE, K.FIELD, K.FOREST].includes(kindAt(v.x, v.y))) continue;
    if (dAt(v.x, v.y) < 4) continue;
    ctx.strokeStyle = ink(0.8); ctx.fillStyle = ink(0.55); ctx.lineWidth = 0.55;
    for (let i = 0; i < 2; i++) {
      const x = v.x - 3 + i * 5, y = v.y - i * 1.2;
      ctx.beginPath(); ctx.rect(x - 1.8, y - 2.4, 3.6, 2.4); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(x - 2.4, y - 2.4); ctx.lineTo(x, y - 4.4); ctx.lineTo(x + 2.4, y - 2.4); ctx.closePath(); ctx.fill();
    }
  }
  // ---------------- foreground firs: drooping needle sprays along each tier
  for (const p of pieces) {
    if (p.kind !== K.TREE) continue;
    const [x0, y0, x1, y1] = p.bbox;
    ctx.strokeStyle = ink(p.tone > 0.5 ? 0.5 : 0.62); ctx.lineWidth = 0.7;
    for (let yy = y0 + 6; yy < y1 - 2; yy += 4.2) for (let xx = x0 + 3; xx < x1 - 3; xx += 5) {
      const jx = xx + (R(xx, yy, 31) - 0.5) * 3, jy = yy + (R(xx, yy, 32) - 0.5) * 2;
      if (idAt(jx, jy) !== p.id || dAt(jx, jy) < 3) continue;
      const cx = (x0 + x1) / 2, side = jx < cx ? -1 : 1;
      ctx.beginPath(); ctx.moveTo(jx, jy); ctx.quadraticCurveTo(jx + side * 2.2, jy + 0.6, jx + side * 3.6, jy + 2.6); ctx.stroke();
    }
  }
  // ---------------- sheep: head, legs, fleece curls
  for (const [x, y, dir] of sg.sheep) {
    ctx.fillStyle = ink(0.9);
    ctx.beginPath(); ctx.ellipse(x + dir * 5.2, y - 1.2, 1.9, 1.5, dir * 0.4, 0, 7); ctx.fill();
    ctx.strokeStyle = ink(0.45); ctx.lineWidth = 0.4;
    for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.arc(x - 3 + i * 1.8 - dir, y - 0.6 + (i % 2) * 1.4, 0.8, 0, 7); ctx.stroke(); }
  }
  // ---------------- border jewels: painted rosettes on the coloured pieces
  for (const p of pieces) {
    if (p.kind === K.JEWEL) {
      ctx.strokeStyle = ink(0.55); ctx.lineWidth = 0.8; ctx.fillStyle = ink(0.45);
      const r = BORDER * 0.16;
      for (let k = 0; k < 4; k++) { const a = (k * Math.PI) / 2 + Math.PI / 4; ctx.beginPath(); ctx.ellipse(p.cx + Math.cos(a) * r, p.cy + Math.sin(a) * r, r * 0.75, r * 0.42, a, 0, 7); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(p.cx, p.cy, 1.6, 0, 7); ctx.fill();
    } else if (p.kind === K.PEARL) {
      ctx.strokeStyle = ink(0.5); ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.arc(p.cx, p.cy, BORDER * 0.16, 0, 7); ctx.stroke();
    }
  }
  // ---------------- inscription band: black ground, reserved (scraped) letters
  const bandTop = WH - BORDER - BAND;
  const stain = createCanvas(WW, WH), sctx = stain.getContext('2d');
  {
    const txt = 'LA CERDANYA';
    const h = BAND * 0.5; const nib = h * 0.17;
    let tw = 0; for (const ch of txt) tw += GLYPHS[ch].w * h + h * 0.14;
    tw -= h * 0.14;
    const y = bandTop + (BAND - h) / 2;
    const letters = (c, lw) => {
      let x = WW / 2 - tw / 2;
      c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = lw;
      for (const ch of txt) { const g = GLYPHS[ch]; for (const st of g.s) nibStroke(c, st, x, y, h, nib); x += g.w * h + h * 0.14; }
      // rosettes at the ends and between the words
      for (const dx of bandRosettes()) for (let k = 0; k < 6; k++) {
        const a = (k / 6) * Math.PI * 2; c.beginPath(); c.arc(dx + Math.cos(a) * 6.5, bandTop + BAND / 2 + Math.sin(a) * 6.5, 3.1, 0, 7); c.fill();
      }
      c.fillRect(BORDER + 4, bandTop + 10, WW - 2 * BORDER - 8, 2.2);
      c.fillRect(BORDER + 4, WH - BORDER - 12.2, WW - 2 * BORDER - 8, 2.2);
    };
    ctx.save();
    ctx.beginPath(); ctx.rect(BORDER, bandTop, WW - 2 * BORDER, BAND); ctx.clip();
    ctx.fillStyle = ink(0.92); ctx.fillRect(BORDER, bandTop, WW - 2 * BORDER, BAND);
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = '#000'; ctx.fillStyle = '#000';
    letters(ctx, h * 0.035);
    ctx.restore();
    sctx.strokeStyle = '#fff'; sctx.fillStyle = '#fff';
    letters(sctx, h * 0.035);
  }
  // tower crosses get silver stain too
  for (const v of sg.villages) for (const part of v.glyph) if (part.tower) {
    const xs = part.poly.map((p) => p[0]), y0 = Math.min(...part.poly.map((p) => p[1]));
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2; sctx.fillStyle = '#fff'; sctx.fillRect(cx - 2, y0 + 1, 4, 3);
  }

  // ---------------- matting (soft shading), computed per pixel at 1×
  const matte = new Uint8Array(N), st = sctx.getImageData(0, 0, WW, WH).data, stainA = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    stainA[i] = st[i * 4 + 3];
    const l = label[i]; if (!l) continue;
    const p = byId.get(l); const d = bd[i]; const tn = sc.tone[i];
    const x = i % WW, y = (i / WW) | 0;
    const brush = 0.85 + 0.3 * fbm(x / 9, y / 3, 71, 3); // badger-brush streaks
    let m = 0;
    switch (p.kind) {
      case K.SNOW: case K.ROCK: case K.ALPINE: case K.MEADOW: case K.FOREST: case K.FIELD:
        m = Math.max(0, Math.min(0.36, (0.74 - tn) * 0.95)) * brush + 0.24 * Math.exp(-d / 4.5); break;
      case K.SKY: m = 0.12 * Math.exp(-d / 9); break;
      case K.CLOUD: {
        // model each puff: shade its lower side, keep the crown clean
        let lo = 0;
        for (const c of sc.clouds) { if (y > c.base + 2 || x < c.cx - c.w || x > c.cx + c.w) continue;
          let bp = 1e18, by = 0, br = 1; for (const [px, py, r] of c.puffs) { const pw = (x - px) ** 2 + (y - py) ** 2 - r * r; if (pw < bp) { bp = pw; by = py; br = r; } }
          lo = Math.max(0, Math.min(1, (y - by) / br + 0.15)); }
        m = Math.max(0, Math.min(0.42, 0.3 - tn * 0.4)) * brush + 0.2 * lo * lo * brush + 0.12 * Math.exp(-d / 6); break;
      }
      case K.FAR: m = 0.22 * Math.exp(-d / 7) + 0.08 * brush; break;
      case K.JEWEL: m = 0.42 * Math.exp(-d / 5); break;
      case K.PEARL: m = 0.25 * Math.exp(-d / 3); break;
      case K.RIVER: case K.LAKE: m = 0.2 * Math.exp(-d / 3); break;
      case K.BANDG: m = 0; break;
      default: m = 0.25 * Math.exp(-d / 3);
    }
    matte[i] = Math.max(0, Math.min(255, Math.round(m * 255)));
  }
  // trace alpha
  const tr = ctx.getImageData(0, 0, WW * S, WH * S).data, trace = new Uint8Array(WW * S * WH * S);
  for (let i = 0; i < trace.length; i++) trace[i] = tr[i * 4 + 3];
  return { trace, traceW: WW * S, traceH: WH * S, matte, stain: stainA };
}

