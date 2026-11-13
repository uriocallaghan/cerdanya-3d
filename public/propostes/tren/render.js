// Tren Groc — the view out of the window.
// Terrain: a column ray-caster over the real elevation grid ("voxel space"), coloured from the painted ground,
// rendered at low resolution and softened when scaled up, so every ridge, slope and field is the real one but reads
// like a gouache wash. Atmospheric perspective, valley mist and drifting cloud shadows are applied per sample.
// Things (trees, cows, hay, poles, villages, the station) are painted sprites placed at real positions and projected
// with the same camera, so every layer slides at its own true parallax speed.
import { SUN_AZ, SUN_EL, hash2, NOISE } from './world.js';
import { makeSprites, cumulus, grassChunk, hedgeChunk, initHedge, enamelSign, mix } from './sprites.js';

const A0 = 0.22;
const EXM = 3.0; // far ranges loom larger than near hills (distance-dependent vertical exaggeration)
const sm = (u) => u * u * (3 - 2 * u);
const TMAX = 42000;
const asinh = Math.asinh;

export class Renderer {
  constructor(W, canvas) {
    this.W = W; this.cv = canvas; this.ctx = canvas.getContext('2d');
    this.low = document.createElement('canvas'); this.lctx = this.low.getContext('2d');
    this.S = makeSpritesCache();
    this.clouds = [0, 1, 2, 3, 4, 5].map((i) => cumulus(i + 1));
    this.cloudPos = Array.from({ length: 13 }, (_, i) => ({ az: (i / 13) * Math.PI * 2 + hash2(i, 3) * 0.2, el: i % 3 === 0 ? -0.05 + hash2(i, 5) * 0.04 : 0.04 + hash2(i, 5) * 0.16, img: i % 6, sc: i % 3 === 0 ? 0.9 + hash2(i, 7) * 0.4 : 0.5 + hash2(i, 7) * 0.6 }));
    initHedge();
    this.grass = new Map(); this.hedge = new Map(); this.signs = new Map();
    this.objects = buildObjects(W);
    this.vis = []; this.labels = [];
    this.shadowTex = new Float32Array(256 * 256);
    for (let k = 0; k < 65536; k++) { const n = NOISE[k], v = Math.min(1, Math.max(0, (n - 0.56) / 0.08)); this.shadowTex[k] = 1 - v * 0.3; }
  }

  resize(cssW, cssH, dpr, layout) {
    this.cssW = cssW; this.cssH = cssH; this.dpr = dpr; this.L = layout;
    this.cv.width = Math.round(cssW * dpr); this.cv.height = Math.round(cssH * dpr);
    const ap = layout.ap, f = layout.lowScale;
    this.lw = Math.max(80, Math.round(ap.w / f)); this.lh = Math.max(60, Math.round(ap.h / f));
    this.low.width = this.lw; this.low.height = this.lh;
    this.img = this.lctx.createImageData(this.lw, this.lh);
    this.pix = new Uint32Array(this.img.data.buffer);
    this.depth = new Float32Array(this.lw * this.lh);
    this.colAz = new Float32Array(this.lw); this.colCos = new Float32Array(this.lw);
    this.grass.clear(); this.hedge.clear(); this.signs.clear();
    this.skyGrad = null;
  }

  // ------------------------------------------------------------------ camera projection
  setCamera(cam) {
    this.cam = cam;
    const L = this.L;
    this.sa = Math.sin(cam.az); this.ca = Math.cos(cam.az);
    this.FX = L.FX; this.KV = L.KV; this.y0 = L.ap.y + L.ap.h * L.horizon + cam.pitch; this.cx = L.ap.x + L.ap.w / 2;
  }
  proj(x, y, z, out) {
    const dx = x - this.cam.x, dy = y - this.cam.y;
    const f = dx * this.sa + dy * this.ca; if (f < 2) return false;
    const r = dx * this.ca - dy * this.sa;
    out.f = f; out.t = Math.hypot(dx, dy);
    if (out.t < 160 && !this.noCap) z = nearCap(z, out.t, this.cam.rail);
    out.x = this.cx + this.FX * r / f;
    const t = out.t, ex = t < 600 ? 1 : t > 9000 ? EXM : 1 + (EXM - 1) * sm((t - 600) / 8400);
    out.y = this.y0 - this.KV * A0 * asinh((z - this.cam.eye) / f / A0 * ex);
    return true;
  }

  // ------------------------------------------------------------------ terrain
  // per-step tables: every column marches through the same distances, so all distance-only terms are precomputed
  stepTables(colAng) {
    if (this._st && this._st.colAng === colAng) return this._st;
    const T = [];
    for (let t = 4.5; t < TMAX; t += t < 60 ? 1.5 : t < 3000 ? t * 0.018 : t * 0.021) T.push(t);
    const n = T.length, st = { colAng, n, T: Float32Array.from(T), INV: new Float32Array(n), EX: new Float32Array(n), BL: new Float32Array(n), HZ: new Float32Array(n), MT: new Float32Array(n), DL: new Uint8Array(n), PL: new Uint8Array(n), BLEND: new Float32Array(n) };
    for (let k = 0; k < n; k++) {
      const t = T[k], dt = t < 60 ? 1.5 : t < 3000 ? t * 0.018 : t * 0.021, foot = Math.max(dt, t * colAng);
      st.INV[k] = 1 / t;
      st.EX[k] = t < 600 ? 1 : t > 9000 ? EXM : 1 + (EXM - 1) * sm((t - 600) / 8400);
      st.BL[k] = 0.66 * (1 - Math.exp(-t / 15000));
      st.HZ[k] = 0.34 * (1 - Math.exp(-t / 24000));
      st.MT[k] = Math.min(1, Math.max(0, (t - 2500) / 8000)) * 0.18;
      st.DL[k] = foot < 70 ? 0 : foot < 140 ? 1 : foot < 280 ? 2 : foot < 560 ? 3 : 4;
      st.PL[k] = foot < 40 ? 0 : foot < 80 ? 1 : foot < 160 ? 2 : foot < 320 ? 3 : foot < 640 ? 4 : 5;
      st.BLEND[k] = t <= 350 ? 0 : t >= 650 ? 1 : (t - 350) / 300;
    }
    return (this._st = st);
  }

  terrain() {
    const W = this.W, cam = this.cam, lw = this.lw, lh = this.lh, pix = this.pix, depth = this.depth;
    const L = this.L, ap = L.ap, sr = ap.h / lh, sc = ap.w / lw;
    const KVr = this.KV * A0 / sr, y0r = (this.y0 - ap.y) / sr, iA0 = 1 / A0;
    const { X0, Y1, LC } = W.grid;
    const dms = W.demMips, sms = W.surfMips, pms = W.paint, cls = W.cls, lum = W.lum, LGW = W.grid.LW;
    const shadowTex = this.shadowTex;
    const windX = cam.time * 6, eye = cam.eye, rail = cam.rail;
    pix.fill(0); depth.fill(1e9);
    const ST = this.stepTables(sc / this.FX), NS = ST.n, T = ST.T, INV = ST.INV, EXs = ST.EX, BL = ST.BL, HZ = ST.HZ, MT = ST.MT, DL = ST.DL, PL = ST.PL, BLEND = ST.BLEND;
    const topH = (3000 - eye) * EXM * iA0;
    for (let c = 0; c < lw; c++) {
      const dxs = (c + 0.5) * sc - ap.w / 2, off = Math.atan(dxs / this.FX);
      const az = cam.az + off, icos = 1 / Math.cos(off), sx = Math.sin(az), sy = Math.cos(az);
      // haze colour for this direction: warm toward the sun, blue-lilac away from it
      const sunF = Math.max(0, Math.cos(az - SUN_AZ)); const sw = sunF * sunF;
      const hr = 184 + 66 * sw, hg = 200 + 34 * sw, hb = 236 - 40 * sw;
      let ybuf = lh, prevA = 0, aThr = Math.sinh((y0r - lh) / KVr);
      for (let k = 0; k < NS; k++) {
        const t = T[k], x = cam.x + sx * t, y = cam.y + sy * t;
        // elevation (mip by footprint): bare ground close by, forest canopy surface far away
        const lv = DL[k], bw = BLEND[k];
        const dm = bw >= 1 ? sms[lv] : dms[lv];
        const fi = (x - X0) / dm.c, fj = (Y1 - y) / dm.c;
        if (fi < 0 || fj < 0 || fi > dm.w - 2 || fj > dm.h - 2) break;
        const i0 = fi | 0, j0 = fj | 0, u = fi - i0, v = fj - j0, q0 = j0 * dm.w + i0, D = dm.d, dw = dm.w;
        let h = (D[q0] * (1 - u) + D[q0 + 1] * u) * (1 - v) + (D[q0 + dw] * (1 - u) + D[q0 + dw + 1] * u) * v;
        if (bw > 0 && bw < 1) { const D2 = sms[lv].d; const h2 = (D2[q0] * (1 - u) + D2[q0 + 1] * u) * (1 - v) + (D2[q0 + dw] * (1 - u) + D2[q0 + dw + 1] * u) * v; h += (h2 - h) * bw; }
        if (t < 160) h = nearCap(h, t, rail);
        const aa = (h - eye) * INV[k] * icos * EXs[k] * iA0;
        if (aa > aThr) {
          const yr = y0r - KVr * asinh(aa);
          // paint (mip by footprint), bilinear
          const pl = PL[k], pm = pms[pl], pc = LC * (1 << pl);
          let pi = (x - X0) / pc, pj = (Y1 - y) / pc;
          if (pi < 0) pi = 0; if (pj < 0) pj = 0; if (pi > pm.w - 2) pi = pm.w - 2; if (pj > pm.h - 2) pj = pm.h - 2;
          const a = pi | 0, bq = pj | 0, uu = pi - a, vv = pj - bq, q = (bq * pm.w + a) * 4, s = pm.src, w4 = pm.w * 4;
          const w00 = (1 - uu) * (1 - vv), w10 = uu * (1 - vv), w01 = (1 - uu) * vv, w11 = uu * vv;
          let r = s[q] * w00 + s[q + 4] * w10 + s[q + w4] * w01 + s[q + w4 + 4] * w11;
          let g = s[q + 1] * w00 + s[q + 5] * w10 + s[q + w4 + 1] * w01 + s[q + w4 + 5] * w11;
          let b = s[q + 2] * w00 + s[q + 6] * w10 + s[q + w4 + 2] * w01 + s[q + w4 + 6] * w11;
          // cloud shadows drifting over the ground
          const cs = sampleTex(shadowTex, (x + windX) * 0.0105, y * 0.0105);
          r *= cs; g *= cs; b *= cs + (1 - cs) * 0.6;
          if (t < 420) {
            // painted meadow close by: soft strokes of light and dark green
            if (t < 240) {
              const fade = 1 - t / 240;
              const n1 = sampleTex(NOISE, x * 1.82, y * 1.82) - 0.5, n2 = sampleTex(NOISE, x * 0.385 + 77, y * 0.385 + 31) - 0.5;
              const sN = 1 + (n1 * 0.32 + n2 * 0.4) * fade; r *= sN; g *= sN; b *= sN * 0.96;
              if (n2 > 0.12) { const w = (n2 - 0.12) * 2.2 * fade; r += (226 - r) * w * 0.35; g += (232 - g) * w * 0.3; b += (120 - b) * w * 0.2; }
            }
            // mown stripes in the fields
            const ci = ((x - X0) / LC + 0.5) | 0, cj = ((Y1 - y) / LC + 0.5) | 0, kk = cj * LGW + ci;
            if (cls[kk] === 1) { const ph = lum[kk] * 0.37 + 1.3, stp = Math.sin((x * Math.cos(ph) + y * Math.sin(ph)) * 0.52); const f = 1 + stp * 0.075 * (1 - t / 420); r *= f; g *= f; b *= f; }
          }
          // atmospheric perspective: distance turns blue-violet, then pale; low valleys keep a little mist
          const bl = BL[k];
          r += (128 - r) * bl; g += (146 - g) * bl; b += (212 - b) * bl;
          let hz = HZ[k];
          if (h < 1300) { const m = (1300 - h) / 240; hz += (m > 1 ? 1 : m) * MT[k]; }
          r += (hr - r) * hz; g += (hg - g) * hz; b += (hb - b) * hz;
          const col = (255 << 24) | ((b > 255 ? 255 : b) << 16) | ((g > 255 ? 255 : g) << 8) | (r > 255 ? 255 : r);
          let top = Math.ceil(yr); if (top < 0) top = 0;
          let row = ybuf - 1;
          if (row >= top && prevA) { const qq = row * lw + c; const old = pix[qq]; pix[qq] = old !== 0 ? blend(old, col, prevA) : col; depth[qq] = t; row--; }
          for (; row >= top; row--) { const qq = row * lw + c; pix[qq] = col; depth[qq] = t; }
          // anti-aliased top edge
          if (top > 0) { const cov = top - yr; const qq = (top - 1) * lw + c; pix[qq] = (((cov * 255) | 0) << 24) | (col & 0xffffff); depth[qq] = t; prevA = 1 - cov; } else prevA = 0;
          ybuf = top;
          if (ybuf <= 0) break;
          aThr = Math.sinh((y0r - ybuf) / KVr);
        }
        if ((k & 7) === 7 && topH * INV[k] * icos < aThr) break;
      }
    }
    this.lctx.putImageData(this.img, 0, 0);
  }

  // sky, sun, clouds, beams
  sky(ctx) {
    const L = this.L, ap = L.ap, cam = this.cam;
    const top = ap.y - 20, bottom = this.y0 + 40;
    const g = ctx.createLinearGradient(0, top, 0, bottom);
    g.addColorStop(0, '#3a86dc'); g.addColorStop(0.45, '#6eaee8'); g.addColorStop(0.8, '#b4d6ee'); g.addColorStop(1, '#f2ead6');
    ctx.fillStyle = g; ctx.fillRect(ap.x - 40, top, ap.w + 80, ap.h + 80);
    // sun glow (the sun itself sits high above the window)
    let dSun = SUN_AZ - cam.az; while (dSun > Math.PI) dSun -= 2 * Math.PI; while (dSun < -Math.PI) dSun += 2 * Math.PI;
    const sunVis = Math.max(0, Math.cos(dSun));
    const sx = this.cx + this.FX * Math.tan(Math.max(-1.25, Math.min(1.25, dSun))), sy = this.y0 - this.FX * Math.tan(SUN_EL) * 0.9;
    this.sunX = sx; this.sunY = sy; this.sunVis = sunVis;
    if (sunVis > 0.05) {
      const rg = ctx.createRadialGradient(sx, sy, 0, sx, sy, ap.h * 0.75);
      rg.addColorStop(0, `rgba(255,246,214,${0.7 * sunVis})`); rg.addColorStop(0.2, `rgba(255,232,180,${0.22 * sunVis})`); rg.addColorStop(1, 'rgba(255,230,190,0)');
      ctx.fillStyle = rg; ctx.fillRect(ap.x - 40, top, ap.w + 80, ap.h + 80);
    }
    // horizon warmth
    const hg = ctx.createLinearGradient(0, this.y0 - ap.h * 0.25, 0, this.y0 + 30);
    hg.addColorStop(0, 'rgba(255,236,200,0)'); hg.addColorStop(1, `rgba(255,228,186,${0.18 + 0.18 * sunVis})`);
    ctx.fillStyle = hg; ctx.fillRect(ap.x - 40, this.y0 - ap.h * 0.25, ap.w + 80, ap.h * 0.25 + 30);
    // cumulus: far away, they only turn with the view and drift slowly
    const scale = Math.min(0.95, (ap.w / 520) * 0.55 + 0.2);
    for (const cp of this.cloudPos) {
      let d = cp.az + cam.time * 0.0012 - cam.az; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
      if (Math.abs(d) > 1.2) continue;
      const img = this.clouds[cp.img], w = img.width / 1.5 * scale * cp.sc, h = img.height / 1.5 * scale * cp.sc;
      const x = this.cx + this.FX * Math.tan(d) - w / 2, y = this.y0 - this.FX * cp.el * (1 + cp.sc) - h * 0.86 - ap.h * 0.06;
      if (x > ap.x + ap.w || x + w < ap.x) continue;
      ctx.drawImage(img, x, y, w, h);
    }
  }

  beams(ctx) {
    if (this.sunVis < 0.15) return;
    const ap = this.L.ap, t = this.cam.time;
    ctx.save(); ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const a = 1.2 + i * 0.16 + Math.sin(t * 0.07 + i) * 0.03, len = ap.h * 1.6, w = 0.025 + hash2(i, 9) * 0.03;
      const g = ctx.createLinearGradient(this.sunX, this.sunY, this.sunX + Math.cos(a) * len, this.sunY + Math.sin(a) * len);
      const al = (0.025 + 0.02 * Math.sin(t * 0.21 + i * 2)) * this.sunVis;
      g.addColorStop(0, `rgba(255,236,190,${al})`); g.addColorStop(1, 'rgba(255,236,190,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(this.sunX, this.sunY);
      ctx.lineTo(this.sunX + Math.cos(a - w) * len, this.sunY + Math.sin(a - w) * len); ctx.lineTo(this.sunX + Math.cos(a + w) * len, this.sunY + Math.sin(a + w) * len); ctx.fill();
    }
    ctx.restore();
  }

  // ------------------------------------------------------------------ things
  occluded(sx, sy, t) {
    const ap = this.L.ap, c = Math.floor((sx - ap.x) / ap.w * this.lw), r = Math.floor((sy - ap.y) / ap.h * this.lh) - 1;
    if (c < 0 || c >= this.lw || r < 0 || r >= this.lh) return false;
    return this.depth[r * this.lw + c] < t * 0.93;
  }

  things(ctx, fast) {
    const W = this.W, cam = this.cam, S = this.S, ap = this.L.ap, p = { x: 0, y: 0, f: 0, t: 0 };
    const flip = Math.sin(SUN_AZ - cam.az) < 0;
    const list = this.vis; list.length = 0;
    const near = this.nearList || (this.nearList = []); near.length = 0;
    const SX = (f) => 1 + Math.min(1, Math.max(0, (f - 250) / 2500)) * 1.1;
    // world sprites from the spatial grid
    if (!fast) {
      const og = this.objects, R = 760, gi0 = Math.floor((cam.x - R - og.x0) / og.cell), gi1 = Math.floor((cam.x + R - og.x0) / og.cell), gj0 = Math.floor((cam.y - R - og.y0) / og.cell), gj1 = Math.floor((cam.y + R - og.y0) / og.cell);
      for (let gj = gj0; gj <= gj1; gj++) for (let gi = gi0; gi <= gi1; gi++) {
        const cellList = og.map.get(gj * 100000 + gi); if (!cellList) continue;
        for (const o of cellList) {
          if (!this.proj(o.x, o.y, o.z, p)) continue;
          if (p.t > 720) continue;
          const spr = o.spr, hpx = this.FX * spr.h * o.s / p.f;
          const wpx = hpx * spr.c.width / spr.c.height;
          if (p.x + wpx < ap.x || p.x - wpx > ap.x + ap.w || hpx < 1.2) continue;
          list.push({ k: 0, f: p.f, t: p.t, x: p.x, y: p.y, o, hpx, wpx });
        }
      }
      // telegraph poles and fence posts along the line
      for (const o of this.objects.line) {
        if (Math.abs(o.s - cam.s) > 420) continue;
        if (!this.proj(o.x, o.y, o.z, p)) continue;
        const spr = o.spr, hpx = this.FX * spr.h / p.f, wpx = hpx * spr.c.width / spr.c.height;
        if (p.x + wpx < ap.x - 200 || p.x - wpx > ap.x + ap.w + 200) continue;
        near.push({ k: 1, f: p.f, t: p.t, x: p.x, y: p.y, o, hpx, wpx });
      }
    }
    // villages
    for (const pl of W.places) {
      const dx = pl.x - cam.x, dy = pl.y - cam.y, f = dx * this.sa + dy * this.ca;
      if (f < 30 || f > 26000) continue;
      const r = dx * this.ca - dy * this.sa; if (Math.abs(r / f) * this.FX > ap.w * 0.5 + 60 + pl.rad * this.FX / f) continue;
      list.push({ k: 2, f, t: Math.hypot(dx, dy), pl });
    }
    // stations (building with the far things, platform sign with the near ones)
    for (const st of W.route.stations) {
      if (Math.abs(st.s - cam.s) > 300) continue;
      near.push({ k: 3, f: 24, t: 24, st });
      near.push({ k: 4, f: 6, t: 6, st });
    }
    list.sort((a, b) => b.f - a.f || b.t - a.t);
    this.labelsCand = [];
    for (const it of list) {
      if (it.k === 2) { this.village(ctx, it.pl, SX); continue; }
      if (it.k === 3) { this.station(ctx, it.st, false); continue; }
      if (it.k === 0 && it.t > 120 && this.occluded(it.x, it.y, it.t)) continue;
      const o = it.o, spr = o.spr, sx = SX(it.f) * (it.k === 0 ? 1 : 1);
      const h = it.hpx * sx, w = it.wpx * sx;
      let a = 1; if (it.k === 0 && it.t > 560) a = 1 - (it.t - 560) / 160;
      ctx.globalAlpha = a;
      if (flip !== !!o.mirror) { ctx.save(); ctx.translate(it.x, 0); ctx.scale(-1, 1); ctx.drawImage(spr.c, -w * spr.ax / spr.c.width, it.y - h, w, h); ctx.restore(); }
      else ctx.drawImage(spr.c, it.x - w * spr.ax / spr.c.width, it.y - h, w, h);
      if (o.kind === 'pole') { o.tx = it.x + (flip ? 1 : -1) * 0; o.ty = it.y - h * (1 - spr.top); o.tw = w; o.seen = this.frame; }
    }
    ctx.globalAlpha = 1;
  }

  // poles, fence posts and the platform sign: in front of the hedgerow
  pole(ctx, x, y, h, w, o) {
    // a weathered wooden telegraph pole, drawn crisp at any size; its crossarm runs across the track
    { const q = this._pq || (this._pq = { x: 0, y: 0, f: 0, t: 0 }), cam = this.cam; this.noCap = true; if (this.proj(o.x, o.y, nearCap(o.z, Math.hypot(o.x - cam.x, o.y - cam.y), cam.rail) + 7.5, q)) h = y - q.y; this.noCap = false; }
    const tw = w * 0.16, top = y - h;
    ctx.fillStyle = '#5e4a3e'; ctx.fillRect(x - tw / 2, top + h * 0.04, tw, h);
    ctx.fillStyle = '#9a7c62'; ctx.fillRect(x - tw * 0.05, top + h * 0.04, tw * 0.4, h);
    ctx.fillStyle = 'rgba(40,30,40,0.25)'; for (let k = 1; k < 6; k++) ctx.fillRect(x - tw / 2, top + h * (0.1 + k * 0.15), tw, Math.max(1, tw * 0.06));
    const p = this._pp || (this._pp = { x: 0, y: 0, f: 0, t: 0 }), cam = this.cam;
    const zt = nearCap(o.z, Math.hypot(o.x - cam.x, o.y - cam.y), cam.rail) + 7.1;
    this.noCap = true;
    const ends = [];
    for (const k of [-0.75, 0.75]) if (this.proj(o.x + o.nx * k, o.y + o.ny * k, zt - 0.08, p)) ends.push([p.x, p.y, p.f]);
    if (ends.length === 2) { ctx.strokeStyle = '#4e3c32'; ctx.lineWidth = Math.max(2, this.FX * 0.1 / Math.min(ends[0][2], ends[1][2])); ctx.beginPath(); ctx.moveTo(ends[0][0], ends[0][1]); ctx.lineTo(ends[1][0], ends[1][1]); ctx.stroke(); }
    for (const k of [-0.62, -0.32, 0.32, 0.62]) {
      if (!this.proj(o.x + o.nx * k, o.y + o.ny * k, zt, p)) continue;
      const iw = Math.max(2, this.FX * 0.07 / p.f), ih = Math.max(3, this.FX * 0.13 / p.f);
      ctx.fillStyle = '#e8f2f6'; ctx.fillRect(p.x - iw / 2, p.y - ih * 0.7, iw, ih); ctx.fillStyle = '#9fb6c4'; ctx.fillRect(p.x - iw / 2, p.y, iw, ih * 0.3);
    }
    this.noCap = false;
  }

  sign(ctx) { if (this.signLater) { this.station(ctx, this.signLater, true); this.signLater = null; } }

  nearThings(ctx, fast) {
    const near = this.nearList; if (!near) return;
    const flip = Math.sin(SUN_AZ - this.cam.az) < 0;
    near.sort((a, b) => b.f - a.f);
    for (const it of near) {
      if (it.k === 4) { this.signLater = it.st; continue; }
      if (it.k === 3) { this.station(ctx, it.st, false); continue; }
      if (fast) continue;
      const o = it.o, spr = o.spr, h = it.hpx, w = it.wpx;
      if (o.kind === 'pole') { this.pole(ctx, it.x, it.y, h, w, o); continue; }
      ctx.drawImage(spr.c, it.x - w * spr.ax / spr.c.width, it.y - h, w, h);
    }
    if (!fast) this.wires(ctx);
  }

  wires(ctx) {
    // telegraph wires sampled in 3D between consecutive poles (they swoop toward the window as the poles flash by)
    const cam = this.cam, p = { x: 0, y: 0, f: 0, t: 0 }, poles = this.objects.poles;
    ctx.strokeStyle = 'rgba(58,48,66,0.62)'; ctx.lineWidth = 1.1;
    const R = this.W.route;
    for (let n = 0; n < poles.length - 1; n++) {
      const a = poles[n], b = poles[n + 1];
      if (b.s < cam.s - 200 || a.s > cam.s + 200) continue;
      if (a.side !== b.side) continue;
      const za = nearCap(a.z, Math.hypot(a.x - cam.x, a.y - cam.y), cam.rail) + 7.1, zb = nearCap(b.z, Math.hypot(b.x - cam.x, b.y - cam.y), cam.rail) + 7.1;
      for (const k of [-0.62, -0.32, 0.32, 0.62]) {
        // crossarm runs across the track
        const ax = a.x + a.nx * k, ay = a.y + a.ny * k, bx = b.x + b.nx * k, by = b.y + b.ny * k;
        ctx.beginPath(); let started = false;
        for (let i = 0; i <= 16; i++) {
          const u = i / 16, x = ax + (bx - ax) * u, y = ay + (by - ay) * u, z = za + (zb - za) * u - 0.7 * 4 * u * (1 - u);
          this.noCap = true; const ok = this.proj(x, y, z, p); this.noCap = false;
          if (!ok) { started = false; continue; }
          if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
    }
  }

  village(ctx, pl, SX) {
    const p = { x: 0, y: 0, f: 0, t: 0 }, cam = this.cam;
    const sunR = Math.sin(SUN_AZ - cam.az) > 0;
    const hazeOf = (t) => Math.min(0.85, (1 - Math.exp(-t / 15000)) * 1.1);
    let anyVis = false, top = 1e9, cxs = 0, n = 0;
    const hc = [182, 196, 226];
    for (const hs of pl.houses) {
      if (!this.proj(hs.x, hs.y, hs.z, p)) continue;
      const k = this.FX / p.f * SXV(p.f);
      const w = hs.w * k, h = hs.h * k;
      if (w < 0.5) continue;
      if (this.occluded(p.x, p.y, p.t)) continue;
      const hz = hazeOf(p.t);
      const wallBase = hs.wall < 0.6 ? [236, 222, 196] : hs.wall < 0.85 ? [214, 196, 168] : [244, 236, 222];
      const roofBase = hs.roof < 0.55 ? [196, 92, 66] : hs.roof < 0.8 ? [172, 78, 60] : [104, 108, 126];
      const wall = mix(wallBase, hc, hz), wallS = mix(mix(wallBase, [120, 120, 170], 0.38), hc, hz), roof = mix(roofBase, hc, hz), roofS = mix(mix(roofBase, [70, 60, 110], 0.35), hc, hz);
      const x = p.x - w / 2, y = p.y;
      // wall: sunny face + shaded face
      const sw = w * (0.55 + hs.rot * 0.25);
      ctx.fillStyle = `rgb(${wall[0] | 0},${wall[1] | 0},${wall[2] | 0})`;
      ctx.fillRect(sunR ? x + w - sw : x, y - h, sw, h);
      ctx.fillStyle = `rgb(${wallS[0] | 0},${wallS[1] | 0},${wallS[2] | 0})`;
      ctx.fillRect(sunR ? x : x + sw, y - h, w - sw, h);
      // roof
      const rh = h * 0.55;
      ctx.fillStyle = `rgb(${roof[0] | 0},${roof[1] | 0},${roof[2] | 0})`;
      ctx.beginPath(); ctx.moveTo(x - w * 0.06, y - h); ctx.lineTo(x + w * 0.5, y - h - rh); ctx.lineTo(x + w * 1.06, y - h); ctx.fill();
      ctx.fillStyle = `rgb(${roofS[0] | 0},${roofS[1] | 0},${roofS[2] | 0})`;
      ctx.beginPath(); ctx.moveTo(x + w * 0.5, y - h - rh); ctx.lineTo(sunR ? x - w * 0.06 : x + w * 1.06, y - h); ctx.lineTo(x + w * 0.5, y - h); ctx.fill();
      if (w > 9) { // windows
        ctx.fillStyle = `rgba(70,64,96,${0.75 * (1 - hz)})`;
        const ww = Math.max(1, w * 0.1), wh = Math.max(1.2, h * 0.2);
        for (let i = 0; i < 3; i++) ctx.fillRect(x + w * (0.18 + i * 0.28), y - h * 0.7, ww, wh);
        ctx.fillRect(x + w * 0.45, y - h * 0.32, ww * 1.2, h * 0.32);
      }
      anyVis = true; top = Math.min(top, y - h - rh); cxs += p.x; n++;
    }
    if (pl.church && this.proj(pl.church.x, pl.church.y, pl.church.z, p) && !this.occluded(p.x, p.y, p.t)) {
      const k = this.FX / p.f * SXV(p.f), w = 7 * k, h = 24 * k, hz = hazeOf(p.t);
      if (w > 0.6) {
        const stone = mix([214, 196, 166], hc, hz), stoneS = mix([150, 140, 168], hc, hz), roof = mix([96, 100, 120], hc, hz);
        // nave
        ctx.fillStyle = `rgb(${stoneS[0] | 0},${stoneS[1] | 0},${stoneS[2] | 0})`; ctx.fillRect(p.x - w * 2.2, p.y - h * 0.4, w * 2.4, h * 0.4);
        ctx.fillStyle = `rgb(${roof[0] | 0},${roof[1] | 0},${roof[2] | 0})`; ctx.beginPath(); ctx.moveTo(p.x - w * 2.4, p.y - h * 0.4); ctx.lineTo(p.x - w * 1, p.y - h * 0.62); ctx.lineTo(p.x + w * 0.4, p.y - h * 0.4); ctx.fill();
        // bell tower
        ctx.fillStyle = `rgb(${stone[0] | 0},${stone[1] | 0},${stone[2] | 0})`; ctx.fillRect(p.x - w / 2, p.y - h, w, h);
        ctx.fillStyle = `rgb(${stoneS[0] | 0},${stoneS[1] | 0},${stoneS[2] | 0})`; ctx.fillRect(sunR ? p.x - w / 2 : p.x, p.y - h, w / 2, h);
        if (w > 3) { ctx.fillStyle = `rgba(60,50,80,${0.8 * (1 - hz)})`; ctx.fillRect(p.x - w * 0.18, p.y - h * 0.86, w * 0.36, h * 0.12); }
        ctx.fillStyle = `rgb(${roof[0] | 0},${roof[1] | 0},${roof[2] | 0})`; ctx.beginPath(); ctx.moveTo(p.x - w * 0.62, p.y - h); ctx.lineTo(p.x, p.y - h - w * 1.3); ctx.lineTo(p.x + w * 0.62, p.y - h); ctx.fill();
        anyVis = true; top = Math.min(top, p.y - h - w * 1.3); cxs += p.x * 3; n += 3;
      }
    }
    // the village's own centre decides whether its name shows
    if (this.proj(pl.x, pl.y, pl.z, p)) {
      const vis = anyVis && !this.occluded(p.x, p.y, p.t * 0.98);
      if (vis && (pl.pr >= 2 || p.t < 2600)) this.labelsCand.push({ pl, x: n ? cxs / n : p.x, y: Math.min(top, p.y - 6), t: p.t });
    }
  }

  station(ctx, st, signOnly) {
    // station building across the platform and the enamel sign, on the window side of the track
    const cam = this.cam, W = this.W, p = { x: 0, y: 0, f: 0, t: 0 };
    this.noCap = true;
    const i = W.route.idxAt(st.s), hd = W.route.hd[i];
    const side = Math.sin(cam.az - hd) < 0 ? 1 : -1; // +1: view is on the left of the track
    const nx = Math.sin(hd - side * Math.PI / 2), ny = Math.cos(hd - side * Math.PI / 2);
    const tx = Math.sin(hd), ty = Math.cos(hd);
    const bx = st.x + nx * 24 + tx * 4, by = st.y + ny * 24 + ty * 4;
    if (!signOnly && this.proj(bx, by, W.route.al[i] - 0.5, p)) {
      const spr = this.S.station, h = this.FX * spr.h / p.f, w = h * spr.c.width / spr.c.height;
      ctx.drawImage(spr.c, p.x - w / 2, p.y - h, w, h);
    }
    // platform edge
    const a = { x: 0, y: 0, f: 0, t: 0 }, b = { x: 0, y: 0, f: 0, t: 0 };
    const z = W.route.al[i] - 2.4;
    if (!signOnly && this.proj(st.x + nx * 5 - tx * 60, st.y + ny * 5 - ty * 60, z, a) && this.proj(st.x + nx * 5 + tx * 60, st.y + ny * 5 + ty * 60, z, b)) {
      ctx.strokeStyle = 'rgba(214,200,176,0.9)'; ctx.lineWidth = Math.max(1, this.FX * 0.3 / Math.max(a.f, b.f)); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    // the sign on two posts
    const sx = st.x + nx * 6.5 - tx * 1.2, sy = st.y + ny * 6.5 - ty * 1.2;
    const ok = signOnly && this.proj(sx, sy, W.route.al[i] + 2.2, p); this.noCap = false;
    if (ok) {
      let sg = this.signs.get(st.name);
      if (!sg) { sg = enamelSign(st.name, st.alt, this.dpr); this.signs.set(st.name, sg); }
      const w = this.FX * 2.4 / p.f, h = w * sg.h / sg.w;
      if (w > 4) ctx.drawImage(sg.c, p.x - w / 2, p.y - h, w, h);
    }
  }

  drawLabels(ctx, now) {
    const placed = [];
    const cands = this.labelsCand.sort((a, b) => b.pl.pr - a.pl.pr || a.t - b.t);
    const shown = new Set();
    const ap = this.L.ap;
    for (const c of cands) {
      const pl = c.pl, fs = pl.pr >= 4 ? 19 : pl.pr === 3 ? 16.5 : pl.pr === 2 ? 14.5 : 12.5;
      ctx.font = `${fs}px ${LABEL_FONT}`;
      const w = ctx.measureText(pl.name).width + 10, h = fs + 6;
      const y = c.y - 10 - h * 0.5;
      const box = [c.x - w / 2, y - h / 2, c.x + w / 2, y + h / 2];
      if (box[1] < ap.y + 6 || box[0] < ap.x + 4 || box[2] > ap.x + ap.w - (this.L.portrait ? 34 : 50)) continue;
      if (placed.some((b) => !(box[2] < b[0] || box[0] > b[2] || box[3] < b[1] || box[1] > b[3]))) continue;
      if (this.L.posts.some((f) => { const px = ap.x + ap.w * f; return box[0] < px + 12 && box[2] > px - 12; })) continue;
      placed.push(box); shown.add(pl);
      pl.lx = c.x; pl.ly = y; pl.lfs = fs; pl.lbox = box; pl.anchorY = c.y;
    }
    this.hit = [];
    for (const pl of this.W.places) {
      const target = shown.has(pl) ? 1 : 0;
      pl.vis += (target - pl.vis) * 0.08;
      if (pl.vis < 0.02 || !pl.lbox) { if (!target) pl.lbox = null; continue; }
      if (!target && !this.labelsCand.some((c) => c.pl === pl)) { pl.vis *= 0.85; }
      const a = pl.vis;
      ctx.globalAlpha = a;
      ctx.font = `${pl.lfs}px ${LABEL_FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.strokeStyle = 'rgba(60,46,50,0.55)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(pl.lx, pl.ly + pl.lfs * 0.55); ctx.lineTo(pl.lx, pl.anchorY - 2); ctx.stroke();
      ctx.lineJoin = 'round'; ctx.strokeStyle = 'rgba(255,248,230,0.92)'; ctx.lineWidth = 4; ctx.strokeText(pl.name, pl.lx, pl.ly);
      ctx.fillStyle = '#3b2b33'; ctx.fillText(pl.name, pl.lx, pl.ly);
      ctx.globalAlpha = 1;
      if (shown.has(pl)) this.hit.push({ pl, box: pl.lbox });
    }
  }

  // foreground grass and wildflowers on the embankment (pre-painted chunks, true parallax at ~4 m)
  foreground(ctx, off) {
    const ap = this.L.ap, h = this.L.grassH, cw = 512, y = ap.y + ap.h - h;
    const i0 = Math.floor(off / cw), x0 = -(off - i0 * cw);
    for (let k = 0; ap.x + x0 + k * cw < ap.x + ap.w; k++) {
      const idx = i0 + k; let ch = this.grass.get(idx);
      if (!ch) { ch = grassChunk(((idx % 100000) + 100000) % 100000, cw, h, this.dpr); this.grass.set(idx, ch); if (this.grass.size > 24) this.grass.delete(this.grass.keys().next().value); }
      ctx.drawImage(ch, ap.x + x0 + k * cw, y, cw, h);
    }
  }

  hedgerow(ctx, off, alpha) {
    if (alpha <= 0.01) return;
    const ap = this.L.ap, h = this.L.hedgeH, cw = 640, y = ap.y + ap.h - this.L.grassH * 0.72 - h;
    const i0 = Math.floor(off / cw), x0 = -(off - i0 * cw);
    ctx.globalAlpha = alpha;
    for (let k = 0; ap.x + x0 + k * cw < ap.x + ap.w; k++) {
      const idx = i0 + k; let ch = this.hedge.get(idx);
      if (!ch) {
        const cam = this.cam, lx = cam.x + Math.sin(cam.az) * 14, ly = cam.y + Math.cos(cam.az) * 14;
        ch = hedgeChunk(((idx % 100000) + 100000) % 100000, cw, h, this.dpr, this.W.classAt(lx, ly) === 2 || this.W.classAt(lx + 30, ly) === 2); this.hedge.set(idx, ch); if (this.hedge.size > 16) this.hedge.delete(this.hedge.keys().next().value); }
      ctx.drawImage(ch, ap.x + x0 + k * cw, y, cw, h);
    }
    ctx.globalAlpha = 1;
  }

  trainShadow(ctx, rock) {
    // the carriage's own shadow running on the embankment: soft violet band with the bright gaps of the open sides
    const ap = this.L.ap, h = this.L.grassH * 1.15, y = ap.y + ap.h - h + rock;
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(80,70,150,0)'); g.addColorStop(0.35, 'rgba(80,70,150,0.2)'); g.addColorStop(1, 'rgba(80,70,150,0.3)');
    ctx.fillStyle = g; ctx.fillRect(ap.x, y, ap.w, h);
    const per = 170, o = ((this.shadowOff || 0) % per + per) % per;
    for (let x = ap.x - per + o; x < ap.x + ap.w; x += per) {
      const gg = ctx.createLinearGradient(0, y + h * 0.25, 0, y + h * 0.7);
      gg.addColorStop(0, 'rgba(255,236,190,0)'); gg.addColorStop(0.5, 'rgba(255,236,190,0.16)'); gg.addColorStop(1, 'rgba(255,236,190,0)');
      ctx.fillStyle = gg; ctx.fillRect(x + 26, y + h * 0.25, per - 46, h * 0.45);
    }
  }
}

const SXV = (f) => 1 + Math.min(1, Math.max(0, (f - 300) / 3500)) * 2.2;
const LABEL_FONT = '"Noteworthy", "Bradley Hand", "Segoe Print", "Comic Neue", cursive';
export { LABEL_FONT };

// the embankment: close to the rails the ground always falls away below the window
function nearCap(h, t, rail) {
  if (t >= 160) return h;
  const cap = rail - 0.6 - Math.min(t, 28) * 0.22 - t * 0.02; const w = t < 25 ? 1 : 1 - (t - 25) / 135;
  const hc = Math.min(h, cap); h = hc * w + h * (1 - w);
  if (h > cap + (t - 25) * 0.2) h = cap + (t - 25) * 0.2;
  return h;
}
function sampleTex(tex, fx, fy) {
  const ix = Math.floor(fx), iy = Math.floor(fy), u = fx - ix, v = fy - iy, x0 = ix & 255, x1 = (ix + 1) & 255, y0 = (iy & 255) << 8, y1 = ((iy + 1) & 255) << 8;
  return (tex[y0 | x0] * (1 - u) + tex[y0 | x1] * u) * (1 - v) + (tex[y1 | x0] * (1 - u) + tex[y1 | x1] * u) * v;
}
function blend(under, over, a) {
  // over has alpha a (coverage) on top of under
  const r = (over & 255) * a + (under & 255) * (1 - a), g = ((over >> 8) & 255) * a + ((under >> 8) & 255) * (1 - a), b = ((over >> 16) & 255) * a + ((under >> 16) & 255) * (1 - a);
  return (255 << 24) | (b << 16) | (g << 8) | r;
}

// ------------------------------------------------------------------ the things along the line
function buildObjects(W) {
  const S = makeSpritesCache();
  const R = W.route, cell = 22, out = [];
  const seen = new Set();
  const x0 = W.grid.X0, y0 = W.grid.Y0;
  const near = new Map(); // cell → distance to track
  for (let i = 0; i < R.n; i += 1) {
    const cx = R.xs[i], cy = R.ys[i];
    const r = 640, i0 = Math.floor((cx - r - x0) / cell), i1 = Math.floor((cx + r - x0) / cell), j0 = Math.floor((cy - r - y0) / cell), j1 = Math.floor((cy + r - y0) / cell);
    if (i % 2) continue;
    for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
      const px = x0 + (ii + 0.5) * cell, py = y0 + (j + 0.5) * cell, d = Math.hypot(px - cx, py - cy);
      if (d > r) continue;
      const key = j * 100000 + ii, old = near.get(key);
      if (old === undefined || d < old) near.set(key, d);
    }
  }
  for (const [key, d] of near) {
    if (d < 9) continue;
    const ii = key % 100000, j = Math.floor(key / 100000);
    const rr = (k) => hash2(ii * 3 + k * 7919, j * 5 + k * 104729);
    const px = x0 + (ii + rr(1)) * cell, py = y0 + (j + rr(2)) * cell;
    const c = W.classAt(px, py), z = W.height(px, py);
    const tall = (spr) => spr.h > 5;
    const add = (spr, x, y, s = 1, kind = '') => { if (tall(spr) && d < (c === 2 ? 30 : 48)) return; out.push({ spr, x, y, z: W.height(x, y), s, mirror: rr(9) < 0.5, kind }); };
    if (c === 2) {
      const n = 1 + (rr(3) < 0.75) + (rr(4) < 0.4);
      for (let k = 0; k < n; k++) {
        const x = x0 + (ii + rr(10 + k)) * cell, y = y0 + (j + rr(20 + k)) * cell;
        const t = rr(30 + k);
        add(t < 0.62 ? S.fir[(rr(40 + k) * 4) | 0] : S.pine[(rr(40 + k) * 4) | 0], x, y, 0.8 + rr(50 + k) * 0.5);
      }
    } else if (c === 1 || c === 6) {
      const lm = W.lumAt(px, py);
      const riv = c === 6 || W.classAt(px + 35, py) === 6 || W.classAt(px - 35, py) === 6 || W.classAt(px, py + 35) === 6 || W.classAt(px, py - 35) === 6;
      const edge = Math.abs(W.lumAt(px + 25, py) - lm) >= 34 || Math.abs(W.lumAt(px, py + 25) - lm) >= 34;
      const forestNear = W.classAt(px + 30, py) === 2 || W.classAt(px - 30, py) === 2 || W.classAt(px, py + 30) === 2 || W.classAt(px, py - 30) === 2;
      const r0 = rr(5);
      if (d < 140 && rr(15) < 0.5 - d / 300) add(S.tuft[(rr(16) * S.tuft.length) | 0], x0 + (ii + rr(17)) * cell, y0 + (j + rr(18)) * cell, 0.8 + rr(19) * 0.6);
      if (riv && z < 1700) { if (r0 < 0.6) add(S.poplar[(rr(6) * 4) | 0], px, py, 0.85 + rr(7) * 0.4); }
      else if (forestNear && r0 < 0.3) add(rr(6) < 0.5 ? S.fir[(rr(7) * 4) | 0] : S.round[(rr(7) * 4) | 0], px, py, 0.7 + rr(8) * 0.4);
      else if (edge && r0 < 0.2 && z < 1750) add(rr(6) < 0.45 ? S.poplar[(rr(7) * 4) | 0] : S.round[(rr(7) * 4) | 0], px, py, 0.8 + rr(8) * 0.4);
      else if (r0 < 0.03 && z < 1950) { // a small herd
        const n = 2 + ((rr(11) * 4) | 0);
        for (let k = 0; k < n; k++) add(S.cow[(rr(12 + k) * 8) | 0], px + (rr(20 + k) - 0.5) * 22, py + (rr(30 + k) - 0.5) * 22, 1, 'cow');
      } else if (r0 < 0.06 && z < 1650) { // hay
        const n = 2 + ((rr(11) * 4) | 0), round = rr(13) < 0.6;
        for (let k = 0; k < n; k++) add(S.hay[round ? 1 + 2 * ((rr(14 + k) * 2) | 0) : 2 * ((rr(14 + k) * 2) | 0)], px + k * 9 + rr(20 + k) * 3, py + (rr(30 + k) - 0.5) * 8);
      } else if (r0 < 0.08) add(S.round[(rr(6) * 4) | 0], px, py, 0.7 + rr(8) * 0.5);
      else if (r0 < 0.12) add(S.bush[(rr(6) * 4) | 0], px, py, 0.8 + rr(8) * 0.6);
      else if (r0 < 0.13 && z > 1650) add(S.rock[(rr(6) * 4) | 0], px, py, 1 + rr(8));
    } else if (c === 3) {
      if (rr(5) < 0.06) add(S.rock[(rr(6) * 4) | 0], px, py, 1 + rr(8) * 2);
    }
  }
  // spatial grid
  const G = { cell: 200, x0, y0, map: new Map() };
  for (const o of out) { const key = Math.floor((o.y - y0) / G.cell) * 100000 + Math.floor((o.x - x0) / G.cell); let a = G.map.get(key); if (!a) G.map.set(key, (a = [])); a.push(o); }
  // poles and fence along the line, on the valley side
  G.line = []; G.poles = [];
  for (let s = 20; s < R.length; s += 48) {
    const i = R.idxAt(s), hd = R.hd[i], side = R.side[i];
    const nx = Math.sin(hd - side * Math.PI / 2), ny = Math.cos(hd - side * Math.PI / 2);
    const x = R.xs[i] + nx * 5.5, y = R.ys[i] + ny * 5.5;
    const o = { spr: S.pole, x, y, z: R.al[i] - 1.6, s, kind: 'pole', mirror: false, side, nx, ny };
    G.line.push(o); G.poles.push(o);
  }
  for (let s = 10; s < R.length; s += 3.2) {
    const i = R.idxAt(s); if (hash2(Math.floor(s / 260), 77) < 0.45) continue;
    const hd = R.hd[i], side = R.side[i];
    const nx = Math.sin(hd - side * Math.PI / 2), ny = Math.cos(hd - side * Math.PI / 2);
    G.line.push({ spr: S.post, x: R.xs[i] + nx * 9, y: R.ys[i] + ny * 9, z: R.al[i] - 2.6, s, kind: 'post', mirror: false });
  }
  return G;
}
let _spr;
function makeSpritesCache() { if (!_spr) _spr = makeSprites(); return _spr; }
