// The flock: boids (separation, alignment, cohesion), fear of the dog with
// alarm spreading through the flock, attraction to fresh grass, slope cost,
// obstacle avoidance on a potential field (forest, big river, lakes, villages,
// cliffs), lambs that keep to their ewes, and a bell-wether who knows the
// drove road. Runs at 30 Hz on a spatial grid; posts snapshots to the page.
'use strict';
const DT = 1 / 30;
let W, H, block, pot, slopeU8, road, N = 0;
let GW, GH, grass, grassQ; // grass map at 2 units/cell
let flow = null, flowW, flowH; // Int8 dx,dy per 2-unit cell toward the destination
let dest = null; // {x, y, r}
let arrivedSent = false;
// sheep state
let X, Y, VX, VY, AR, FACE, PH, ST, STT, KIND, MOM, POSE, GX, GY, BELLT;
// dog
const dog = { x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, held: false, face: 1, ph: 0, pose: 4, still: 0, speed: 0 };
let running = true, timer = null, tickN = 0;
const pool = [];
let stats = { cx: 0, cy: 0, r: 10, inDest: 0 };

function rnd(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const R = rnd(12345);

function blurBox(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) { let s = 0; const row = y * w;
    for (let x = -r; x < w; x++) { if (x + r < w) s += src[row + x + r]; if (x - r - 1 >= 0) s -= src[row + x - r - 1]; if (x >= 0) tmp[row + x] = s / (2 * r + 1); } }
  for (let x = 0; x < w; x++) { let s = 0;
    for (let y = -r; y < h; y++) { if (y + r < h) s += tmp[(y + r) * w + x]; if (y - r - 1 >= 0) s -= tmp[(y - r - 1) * w + x]; if (y >= 0) out[y * w + x] = s / (2 * r + 1); } }
  return out;
}
function potAt(x, y) {
  x -= 0.5; y -= 0.5;
  if (x < 0 || y < 0 || x >= W - 1 || y >= H - 1) return 1;
  const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = y0 * W + x0;
  return (pot[i] * (1 - fx) + pot[i + 1] * fx) * (1 - fy) + (pot[i + W] * (1 - fx) + pot[i + W + 1] * fx) * fy;
}
function blockAt(x, y) { const xi = x | 0, yi = y | 0; if (xi < 0 || yi < 0 || xi >= W || yi >= H) return 255; return block[yi * W + xi]; }
function slopeAt(x, y) { const xi = x | 0, yi = y | 0; if (xi < 0 || yi < 0 || xi >= W || yi >= H) return 0; return slopeU8[yi * W + xi] / 170; }
function grassAt(x, y) { const xi = (x / 2) | 0, yi = (y / 2) | 0; if (xi < 0 || yi < 0 || xi >= GW || yi >= GH) return 0; const i = yi * GW + xi; return grass[i] * grassQ[i] / 65025; }

// ---------------------------------------------------------------- flow field (Dijkstra)
function buildFlow(tx, ty) {
  flowW = W >> 1; flowH = H >> 1; const n = flowW * flowH;
  const dist = new Float64Array(n).fill(Infinity);
  const cost = new Float32Array(n);
  for (let y = 0; y < flowH; y++) for (let x = 0; x < flowW; x++) {
    const i = (2 * y) * W + 2 * x;
    const b = Math.max(block[i], block[i + 1], block[i + W], block[i + W + 1]) / 255;
    const s = slopeU8[i] / 170, rd = road[i] / 255;
    cost[y * flowW + x] = b > 0.6 ? 400 : 1 + 10 * s * s + b * 12 - rd * 0.6;
  }
  let hk = new Float64Array(1 << 16), hv = new Int32Array(1 << 16), hn = 0;
  const push = (k, v) => { if (hn === hk.length) { const a = new Float64Array(hn * 2), b = new Int32Array(hn * 2); a.set(hk); b.set(hv); hk = a; hv = b; }
    let i = hn++; while (i) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; } hk[i] = k; hv[i] = v; };
  const pop = () => { const v = hv[0]; const k = hk[--hn], vv = hv[hn]; let i = 0;
    for (;;) { const l = 2 * i + 1; if (l >= hn) break; const r = l + 1, m = r < hn && hk[r] < hk[l] ? r : l; if (hk[m] >= k) break; hk[i] = hk[m]; hv[i] = hv[m]; i = m; } hk[i] = k; hv[i] = vv; return v; };
  const sx = Math.max(0, Math.min(flowW - 1, (tx / 2) | 0)), sy = Math.max(0, Math.min(flowH - 1, (ty / 2) | 0));
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const j = (sy + dy) * flowW + sx + dx; dist[j] = 0; push(0, j); }
  const D8 = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
  while (hn) {
    const i = pop(); const d = dist[i]; const x = i % flowW, y = (i / flowW) | 0;
    for (const [dx, dy, l] of D8) {
      const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= flowW || ny >= flowH) continue;
      const j = ny * flowW + nx, nd = d + (cost[i] + cost[j]) * 0.5 * l;
      if (nd < dist[j]) { dist[j] = nd; push(nd, j); }
    }
  }
  const f = new Int8Array(n * 2);
  for (let y = 1; y < flowH - 1; y++) for (let x = 1; x < flowW - 1; x++) {
    const i = y * flowW + x; let best = dist[i], bx = 0, by = 0;
    for (const [dx, dy] of D8) { const v = dist[i + dy * flowW + dx]; if (v < best) { best = v; bx = dx; by = dy; } }
    // smooth with the gradient of the distance for less zig-zag
    let gx = (dist[i + 1] - dist[i - 1]), gy = (dist[i + flowW] - dist[i - flowW]);
    if (!isFinite(gx) || !isFinite(gy) || Math.abs(gx) > 2000 || Math.abs(gy) > 2000) { gx = -bx; gy = -by; }
    let vx = -gx * 0.5 + bx * 0.7, vy = -gy * 0.5 + by * 0.7; const l = Math.hypot(vx, vy) || 1;
    f[i * 2] = Math.round((vx / l) * 127); f[i * 2 + 1] = Math.round((vy / l) * 127);
  }
  flow = f;
}
function flowAt(x, y, out) {
  if (!flow) { out[0] = 0; out[1] = 0; return; }
  const xi = (x / 2) | 0, yi = (y / 2) | 0; if (xi < 0 || yi < 0 || xi >= flowW || yi >= flowH) { out[0] = out[1] = 0; return; }
  const i = (yi * flowW + xi) * 2; out[0] = flow[i] / 127; out[1] = flow[i + 1] / 127;
}

// ---------------------------------------------------------------- init
function init(m) {
  W = m.W; H = m.H; block = m.block; slopeU8 = m.slope; road = m.road;
  const b = new Float32Array(W * H); for (let i = 0; i < W * H; i++) b[i] = block[i] / 255;
  pot = blurBox(blurBox(b, W, H, 1), W, H, 2);
  for (let i = 0; i < W * H; i++) pot[i] = Math.max(pot[i], b[i]);
  GW = W >> 1; GH = H >> 1; grass = new Uint8Array(GW * GH); grassQ = new Uint8Array(GW * GH);
  for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
    const i = (2 * y) * W + 2 * x; grass[y * GW + x] = 255;
    grassQ[y * GW + x] = Math.max(0, Math.min(255, m.meadow[i]));
  }
  N = m.n;
  X = new Float32Array(N); Y = new Float32Array(N); VX = new Float32Array(N); VY = new Float32Array(N);
  AR = new Float32Array(N); FACE = new Float32Array(N); PH = new Float32Array(N); ST = new Uint8Array(N); STT = new Float32Array(N);
  KIND = new Uint8Array(N); MOM = new Int32Array(N).fill(-1); POSE = new Uint8Array(N); GX = new Float32Array(N); GY = new Float32Array(N); BELLT = new Float32Array(N);
  // kinds: 0 ewe, 1 black, 2 lamb, 3 belled ewe, 4 bell-wether
  for (let i = 0; i < N; i++) {
    let k = 0; const r = R();
    if (i === 0) k = 4; else if (r < 0.025) k = 1; else if (r < 0.19) k = 2; else if (r < 0.33) k = 3;
    KIND[i] = k;
  }
  placeFlock(m.sx, m.sy, 1);
  dog.x = m.sx + 26; dog.y = m.sy + 17; dog.tx = dog.x; dog.ty = dog.y; dog.still = 6; dog.pose = 6;
}
function placeFlock(sx, sy, spread) {
  let tries = 0;
  for (let i = 0; i < N; i++) {
    for (;;) {
      const a = R() * Math.PI * 2, wob = 1 + 0.35 * Math.sin(a * 3 + 1.3) + 0.2 * Math.sin(a * 5 + 0.4), d = Math.sqrt(R()) * 16 * spread * wob;
      const x = sx + Math.cos(a) * d * 1.35, y = sy + Math.sin(a) * d * 0.85;
      if (potAt(x, y) < 0.12 || ++tries > 20000) { X[i] = x; Y[i] = y; break; }
    }
    VX[i] = VY[i] = 0; FACE[i] = R() < 0.5 ? -1 : 1; PH[i] = R() * 10;
    ST[i] = R() < 0.75 ? 1 : R() < 0.5 ? 0 : 3; STT[i] = R() * 6; AR[i] = 0;
  }
  for (let i = 0; i < N; i++) if (KIND[i] === 2) { // lambs next to a ewe
    let best = 1e9, bj = -1; for (let j = 0; j < N; j++) { if (KIND[j] === 2 || KIND[j] === 4 || j === i) continue; const d = Math.hypot(X[j] - X[i], Y[j] - Y[i]); if (d < best) { best = d; bj = j; } }
    MOM[i] = bj; if (bj >= 0) { X[i] = X[bj] + (R() - 0.5) * 3; Y[i] = Y[bj] + (R() - 0.5) * 2; }
  }
}

// ---------------------------------------------------------------- spatial grid
const CELL = 4; let gW = 0, gH = 0, gx0 = 0, gy0 = 0, head = new Int32Array(1), next = new Int32Array(1);
function buildGrid() {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < N; i++) { if (X[i] < x0) x0 = X[i]; if (Y[i] < y0) y0 = Y[i]; if (X[i] > x1) x1 = X[i]; if (Y[i] > y1) y1 = Y[i]; }
  gx0 = x0 - CELL; gy0 = y0 - CELL; gW = Math.ceil((x1 - gx0) / CELL) + 2; gH = Math.ceil((y1 - gy0) / CELL) + 2;
  if (head.length < gW * gH) head = new Int32Array(gW * gH * 2);
  if (next.length < N) next = new Int32Array(N);
  head.fill(-1, 0, gW * gH);
  for (let i = 0; i < N; i++) { const c = (((Y[i] - gy0) / CELL) | 0) * gW + (((X[i] - gx0) / CELL) | 0); next[i] = head[c]; head[c] = i; }
}

// ---------------------------------------------------------------- step
const tmp2 = [0, 0];
function step() {
  tickN++;
  buildGrid();
  // flock stats
  let cx = 0, cy = 0; for (let i = 0; i < N; i++) { cx += X[i]; cy += Y[i]; } cx /= N; cy /= N;
  let rr = 0, inD = 0; for (let i = 0; i < N; i++) { rr += Math.hypot(X[i] - cx, Y[i] - cy); if (dest && Math.hypot(X[i] - dest.x, Y[i] - dest.y) < dest.r) inD++; }
  rr = (rr / N) * 1.45 + 2;
  stats.cx = cx; stats.cy = cy; stats.r = rr; stats.inDest = inD / N;
  stepDog(cx, cy, rr);
  const dogSp = Math.hypot(dog.vx, dog.vy);
  const fearR = dog.pose === 6 ? 7 : 14 + Math.min(1, dogSp / 10) * 10;
  for (let i = 0; i < N; i++) {
    const x = X[i], y = Y[i], kind = KIND[i];
    // neighbours
    let sx = 0, sy = 0, ax = 0, ay = 0, ccx = 0, ccy = 0, nc = 0, arMax = 0;
    const gxi = ((x - gx0) / CELL) | 0, gyi = ((y - gy0) / CELL) | 0;
    const sepR = kind === 2 ? 1.0 : (AR[i] > 0.3 ? 1.85 : 1.75 + (i % 7) * 0.17), inFold = dest && Math.hypot(x - dest.x, y - dest.y) < dest.r;
    const sr = inFold && AR[i] < 0.2 ? sepR * 0.85 : sepR;
    for (let cyi = gyi - 1; cyi <= gyi + 1; cyi++) for (let cxi = gxi - 1; cxi <= gxi + 1; cxi++) {
      if (cxi < 0 || cyi < 0 || cxi >= gW || cyi >= gH) continue;
      for (let j = head[cyi * gW + cxi]; j >= 0; j = next[j]) {
        if (j === i) continue;
        const dx = X[j] - x, dy = Y[j] - y, d2 = dx * dx + dy * dy;
        if (d2 > 36) continue;
        const d = Math.sqrt(d2) + 1e-4;
        const sj = KIND[j] === 2 ? Math.min(sr, 1.1) : sr;
        if (d < sj) { const f = (sj - d) / d; sx -= dx * f; sy -= dy * f; }
        ax += VX[j]; ay += VY[j]; ccx += X[j]; ccy += Y[j]; nc++;
        if (AR[j] > arMax) arMax = AR[j];
      }
    }
    // fear of the dog
    const ddx = x - dog.x, ddy = y - dog.y, dd = Math.hypot(ddx, ddy) + 1e-3;
    let threat = 0; if (dd < fearR) threat = 1 - dd / fearR;
    let ar = AR[i];
    ar = Math.max(ar, threat * 1.25);
    if (arMax * 0.8 > ar) ar += (arMax * 0.8 - ar) * 0.12;
    ar -= DT * (threat > 0 ? 0.04 : 0.11); if (ar < 0) ar = 0; if (ar > 1) ar = 1;
    AR[i] = ar;
    let dvx = 0, dvy = 0, maxSp;
    if (ar > 0.12) {
      // flight: away from dog, with the flock, forward along the drove road
      let fx = 0, fy = 0;
      if (threat > 0) { fx = (ddx / dd) * threat * 2.2; fy = (ddy / dd) * threat * 2.2; }
      if (nc) { const al = Math.hypot(ax, ay) || 1; fx += (ax / al) * 0.9 * ar; fy += (ay / al) * 0.9 * ar;
        fx += (ccx / nc - x) * 0.18 * ar; fy += (ccy / nc - y) * 0.18 * ar; }
      // pull toward flock centre (bunching under pressure)
      fx += (cx - x) * 0.012 * ar; fy += (cy - y) * 0.012 * ar;
      flowAt(x, y, tmp2);
      const fl = Math.hypot(fx, fy) || 1;
      const along = (tmp2[0] * fx + tmp2[1] * fy) / fl;
      const fw = kind === 4 ? 1.3 : along > -0.4 ? 0.7 * ar : 0.15 * ar;
      fx += tmp2[0] * fw * fl; fy += tmp2[1] * fw * fl;
      const l = Math.hypot(fx, fy) || 1;
      maxSp = 1.6 + 5.6 * ar;
      dvx = (fx / l) * maxSp; dvy = (fy / l) * maxSp;
      ST[i] = 2;
    } else {
      // calm: graze, wander to greener grass, rest
      STT[i] -= DT;
      if (ST[i] === 2) { ST[i] = 0; STT[i] = 1 + R() * 2; }
      if (STT[i] <= 0) {
        const r = R();
        if (ST[i] === 3) { ST[i] = 1; STT[i] = 4 + R() * 6; }
        else if (r < 0.45) { // look for greener grass nearby
          let best = -1, bx = x, by = y;
          for (let k = 0; k < 6; k++) { const a = R() * 6.283, d = 2 + R() * 7; const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d;
            const q = grassAt(px, py) - potAt(px, py) * 2 + (R() * 0.05); if (q > best) { best = q; bx = px; by = py; } }
          GX[i] = bx; GY[i] = by; ST[i] = 0; STT[i] = 2 + R() * 3;
        } else if (r < 0.93 || kind === 2) { ST[i] = 1; STT[i] = 3 + R() * 7; }
        else { ST[i] = 3; STT[i] = 10 + R() * 20; }
      }
      if (ST[i] === 0) { const gx = GX[i] - x, gy = GY[i] - y, gl = Math.hypot(gx, gy); if (gl > 0.4) { dvx = (gx / gl) * 0.75; dvy = (gy / gl) * 0.75; } else { ST[i] = 1; STT[i] = 3 + R() * 5; } }
      maxSp = 1.2;
      // isolation: stay in touch with the flock
      if (nc < 3) { const gx = cx - x, gy = cy - y, gl = Math.hypot(gx, gy) || 1; if (gl > rr * 0.6) { dvx += (gx / gl) * 1.1; dvy += (gy / gl) * 1.1; ST[i] = 0; } }
      else if (nc) { dvx += (ccx / nc - x) * 0.02; dvy += (ccy / nc - y) * 0.02; }
      { // stragglers drift back toward the flock
        const gx = cx - x, gy = cy - y, gl = Math.hypot(gx, gy) || 1;
        if (gl > rr * 1.05) { const k = Math.min(1.4, 0.35 + (gl - rr) * 0.06); dvx += (gx / gl) * k; dvy += (gy / gl) * k; if (ST[i] === 3) ST[i] = 0; }
      }
      // at the pasture, keep inside
      if (dest && arrivedSent) { const gx = dest.x - x, gy = dest.y - y, gl = Math.hypot(gx, gy); if (gl > dest.r * 0.8) { dvx += (gx / gl) * 0.8; dvy += (gy / gl) * 0.8; ST[i] = 0; } }
    }
    // lambs keep close to their ewe
    if (kind === 2 && MOM[i] >= 0) { const m = MOM[i], gx = X[m] - x, gy = Y[m] - y, gl = Math.hypot(gx, gy); if (gl > 2.6) { const k = Math.min(1.5, (gl - 2.6) * 0.6); dvx += (gx / gl) * k * (1 + ar * 3); dvy += (gy / gl) * k * (1 + ar * 3); if (ST[i] !== 2) ST[i] = 0; } }
    // separation
    dvx += sx * 4.2; dvy += sy * 4.2;
    // obstacles: potential gradient
    const p = potAt(x, y);
    if (p > 0.04) { const gx = potAt(x + 1, y) - potAt(x - 1, y), gy = potAt(x, y + 1) - potAt(x, y - 1); dvx -= gx * 14 * (0.4 + p); dvy -= gy * 14 * (0.4 + p); }
    // slope: slower uphill on steep ground
    const sl = slopeAt(x, y); const slow = 1 / (1 + sl * 1.8);
    // steer
    const acc = ar > 0.12 ? 5 : 2.2;
    VX[i] += (dvx * slow - VX[i]) * Math.min(1, DT * acc);
    VY[i] += (dvy * slow - VY[i]) * Math.min(1, DT * acc);
    let sp = Math.hypot(VX[i], VY[i]); const cap = (maxSp + 1) * slow;
    if (sp > cap) { VX[i] *= cap / sp; VY[i] *= cap / sp; sp = cap; }
    // move with hard obstacle sliding
    let nx = x + VX[i] * DT, ny = y + VY[i] * DT;
    if (blockAt(nx, ny) > 190) {
      const gx = potAt(x + 1, y) - potAt(x - 1, y), gy = potAt(x, y + 1) - potAt(x, y - 1), gl = Math.hypot(gx, gy) || 1;
      const dot = (VX[i] * gx + VY[i] * gy) / gl; if (dot > 0) { VX[i] -= (gx / gl) * dot * 1.2; VY[i] -= (gy / gl) * dot * 1.2; }
      nx = x + VX[i] * DT; ny = y + VY[i] * DT;
      if (blockAt(nx, ny) > 190) { nx = x - (gx / gl) * 0.05; ny = y - (gy / gl) * 0.05; VX[i] *= 0.5; VY[i] *= 0.5; }
    }
    X[i] = nx; Y[i] = ny;
    // facing with hysteresis
    if (VX[i] > 0.25) FACE[i] = 1; else if (VX[i] < -0.25) FACE[i] = -1;
    // grazing eats grass
    if (ST[i] === 1 || (ST[i] === 0 && sp < 0.5)) {
      const gi = ((ny / 2) | 0) * GW + ((nx / 2) | 0);
      if (gi >= 0 && gi < grass.length && grass[gi] > 70 && R() < 0.12) grass[gi] -= 1;
    }
    // animation
    PH[i] += DT * (sp * 2.4 + 0.3);
    let pose;
    if (sp > 0.35) pose = (PH[i] | 0) & 3;
    else if (ST[i] === 3) pose = 7;
    else if (ST[i] === 1) pose = 4 + ((PH[i] * 0.35) | 0) % 2;
    else if (ar > 0.05) pose = 6;
    else pose = 4;
    POSE[i] = pose;
  }
  // grass regrows slowly
  if (tickN % 15 === 0) { const off = (tickN / 15) % 4; for (let i = off; i < grass.length; i += 4) if (grass[i] < 255) grass[i]++; }
  if (dest && !arrivedSent && stats.inDest >= 0.75) { arrivedSent = true; postMessage({ type: 'arrived' }); }
}

function stepDog(cx, cy, rr) {
  let tx = dog.tx, ty = dog.ty;
  let dx = tx - dog.x, dy = ty - dog.y; const d = Math.hypot(dx, dy);
  let desx = 0, desy = 0;
  const maxSp = 15;
  if (d > 0.6) {
    const sp = Math.min(maxSp, d * 2.2);
    desx = (dx / d) * sp; desy = (dy / d) * sp;
    // flank around the flock instead of ploughing through it
    const ox = dog.x - cx, oy = dog.y - cy, od = Math.hypot(ox, oy), Rf = rr + 3;
    if (od > Rf * 0.75) {
      // does the straight run cross the flock disc?
      const t = Math.max(0, Math.min(1, -((ox) * dx + (oy) * dy) / (d * d)));
      const px = ox + dx * t, py = oy + dy * t;
      if (t > 0.02 && t < 0.92 && Math.hypot(px, py) < Rf && Math.hypot(tx - cx, ty - cy) > Rf * 0.9) {
        let tnx = -oy / od, tny = ox / od; if (tnx * dx + tny * dy < 0) { tnx = -tnx; tny = -tny; }
        const out = Math.max(0, Rf - od) * 0.8;
        desx = tnx * sp + (ox / od) * out; desy = tny * sp + (oy / od) * out;
        const l = Math.hypot(desx, desy) || 1; desx = (desx / l) * sp; desy = (desy / l) * sp;
      }
    }
  }
  // the dog weaves between sheep it bumps into
  const a = 34 * DT;
  let ex = desx - dog.vx, ey = desy - dog.vy; const el = Math.hypot(ex, ey);
  if (el > a) { ex *= a / el; ey *= a / el; }
  dog.vx += ex; dog.vy += ey;
  if (blockAt(dog.x + dog.vx * DT, dog.y + dog.vy * DT) === 255) { dog.vx *= -0.3; dog.vy *= -0.3; }
  dog.x += dog.vx * DT; dog.y += dog.vy * DT;
  const sp = Math.hypot(dog.vx, dog.vy); dog.speed = sp;
  if (dog.vx > 0.5) dog.face = 1; else if (dog.vx < -0.5) dog.face = -1;
  if (sp > 1.2) { dog.ph += DT * (2.2 + sp * 0.32); dog.pose = (dog.ph | 0) & 3; dog.still = 0; }
  else { dog.still += DT; dog.pose = dog.held ? 5 : dog.still < 2.5 ? 5 : dog.still < 5 ? 4 : 6; if (dog.held && dog.still > 6) dog.pose = 6; }
}

// ---------------------------------------------------------------- loop + messages
const SNAP = 8; // per sheep: x, y, face, pose, speed, kind, arousal, -
function post() {
  const len = N * SNAP + 16;
  let buf = pool.pop(); if (!buf || buf.length !== len) buf = new Float32Array(len);
  for (let i = 0; i < N; i++) {
    const o = i * SNAP; buf[o] = X[i]; buf[o + 1] = Y[i]; buf[o + 2] = FACE[i]; buf[o + 3] = POSE[i];
    buf[o + 4] = Math.hypot(VX[i], VY[i]); buf[o + 5] = KIND[i]; buf[o + 6] = AR[i]; buf[o + 7] = PH[i];
  }
  const o = N * SNAP;
  buf[o] = dog.x; buf[o + 1] = dog.y; buf[o + 2] = dog.face; buf[o + 3] = dog.pose; buf[o + 4] = dog.speed;
  buf[o + 5] = stats.cx; buf[o + 6] = stats.cy; buf[o + 7] = stats.r; buf[o + 8] = stats.inDest; buf[o + 9] = tickN;
  postMessage({ type: 'snap', buf }, [buf.buffer]);
  if (tickN % 15 === 0) { const g = grass.slice(); postMessage({ type: 'grass', g, w: GW, h: GH }, [g.buffer]); }
}
let last = 0, accT = 0;
function loop() {
  const now = performance.now(); accT += Math.min(200, now - last); last = now;
  let n = 0; while (accT >= 1000 / 30 && n < 4) { step(); accT -= 1000 / 30; n++; }
  if (n) post();
}
function start() { if (timer) return; last = performance.now(); accT = 0; timer = setInterval(loop, 1000 / 60); }
function stop() { clearInterval(timer); timer = null; }
onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') { init(m); post(); start(); }
  else if (m.type === 'dog') { dog.tx = m.x; dog.ty = m.y; dog.held = m.held; }
  else if (m.type === 'dest') { dest = m.dest; arrivedSent = false; flow = null; if (dest) buildFlow(dest.x, dest.y); postMessage({ type: 'flowReady' }); }
  else if (m.type === 'recycle') pool.push(m.buf);
  else if (m.type === 'pause') stop();
  else if (m.type === 'resume') start();
  else if (m.type === 'warp') { // debug/testing: jump the flock
    placeFlock(m.x, m.y, 1); dog.x = m.x + 16; dog.y = m.y + 10; dog.tx = dog.x; dog.ty = dog.y;
  }
};
