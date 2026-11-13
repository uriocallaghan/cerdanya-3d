// Labels, village card, wind ladder, wind rose and the round minimap.
import * as THREE from '../vendor/three.module.min.js';
import { EXAG, W, H, PX } from './world.js';
import { BANDS, bandOf } from './wind.js';

export const fmt = (n) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
const firstSentence = (s) => { const m = s.match(/^.*?[.!?](\s|$)/); return (m ? m[0] : s).trim(); };

export class Labels {
  constructor(world, onTap) {
    this.world = world;
    this.root = document.getElementById('labels');
    this.items = world.places.map((p) => {
      const el = document.createElement('div');
      el.className = `lbl p${Math.min(4, p.priority)}${p.landmark ? ' mark ' + p.kind : ''}`;
      el.textContent = p.name;
      el.style.opacity = '0';
      el.addEventListener('pointerdown', (e) => { e.stopPropagation(); onTap(p); });
      this.root.appendChild(el);
      const fs = p.priority >= 4 ? 22 : p.priority === 3 ? 18 : p.priority === 2 ? 15 : 13;
      return { p, el, w: p.name.length * fs * 0.5 + 10, h: fs + 14, shown: false, occ: false, occT: Math.random() * 10, x: 0, y: 0 };
    });
    this.v = new THREE.Vector3();
    this.frame = 0;
    this.rects = [];
  }
  occluded(cam, it) {
    const p = it.p, hw = this.world;
    const tx = p.x, ty = p.ground * EXAG + (p.landmark ? 90 : 30), tz = p.z;
    const N = 18;
    for (let k = 1; k < N; k++) {
      const t = k / N;
      const x = cam.x + (tx - cam.x) * t, y = cam.y + (ty - cam.y) * t, z = cam.z + (tz - cam.z) * t;
      if (hw.heightAt(x, z) * EXAG > y + 8) return true;
    }
    return false;
  }
  update(camera, vw, vh, occ) {
    this.frame++;
    const cam = camera.position, v = this.v;
    const cands = [];
    for (const it of this.items) {
      const p = it.p;
      const dx = p.x - cam.x, dz = p.z - cam.z, dist = Math.hypot(dx, dz);
      const need = p.priority >= 2 ? 42000 : 4500;
      it.vis = false;
      if (dist > need) continue;
      v.set(p.x, p.ground * EXAG + (p.landmark ? 90 : 30), p.z).project(camera);
      if (v.z > 1 || v.z < -1) continue;
      const sx = (v.x * 0.5 + 0.5) * vw, sy = (-v.y * 0.5 + 0.5) * vh;
      if (sx < -60 || sx > vw + 60 || sy < -20 || sy > vh + 20) continue;
      if ((this.frame + (it.occT | 0)) % 8 === 0) it.occ = this.occluded(cam, it);
      if (it.occ) continue;
      if (occ) {
        const ex = (sx - occ.x) / occ.rx, ey = (sy - occ.y) / occ.ry;
        if (ex * ex + ey * ey < 1.1 || (Math.abs(sx - occ.x) < occ.rx * 0.3 && sy > occ.y && sy < occ.by)) continue;
      }
      it.sx = sx; it.sy = sy; it.dist = dist;
      it.score = p.priority * 10 - dist / 2500;
      cands.push(it);
    }
    cands.sort((a, b) => b.score - a.score);
    const rects = this.rects; rects.length = 0;
    // keep clear of the page chrome (measured every ~half second, before any writes)
    if (!this.chrome || this.frame % 30 === 1) {
      this.chrome = [];
      for (const sel of ['.top', '#mapBtn', '#ladder', '#rose', '#burner', '#viewBtn', '#mini:not([hidden])']) {
        const el = document.querySelector(sel); if (!el) continue;
        const b = el.getBoundingClientRect(); if (!b.width) continue;
        this.chrome.push([b.left, b.top, b.right, b.bottom]);
      }
    }
    for (const r of this.chrome) rects.push(r);
    for (const it of cands) {
      const sc = Math.max(0.78, Math.min(1.18, 3500 / Math.max(1, it.dist) + 0.75));
      const w = it.w * sc, h = it.h * sc;
      const r = [it.sx - w / 2, it.sy - h, it.sx + w / 2, it.sy];
      let hit = false;
      for (const q of rects) if (r[0] < q[2] + 4 && r[2] > q[0] - 4 && r[1] < q[3] + 2 && r[3] > q[1] - 2) { hit = true; break; }
      if (hit) continue;
      rects.push(r);
      it.vis = true;
      it.el.style.transform = `translate(${(it.sx - w / 2).toFixed(1)}px, ${(it.sy - h).toFixed(1)}px) scale(${sc.toFixed(3)})`;
      it.el.style.transformOrigin = '0 0';
      it.el.classList.toggle('near', it.dist < 2500);
    }
    for (const it of this.items) {
      if (it.vis !== it.shown) { it.shown = it.vis; it.el.style.opacity = it.vis ? '1' : '0'; it.el.style.pointerEvents = it.vis ? 'auto' : 'none'; }
    }
  }
}

export class Card {
  constructor() {
    this.el = document.getElementById('card');
    this.h = this.el.querySelector('h2'); this.a = this.el.querySelector('.alt'); this.d = this.el.querySelector('.desc');
    this.cur = null; this.pinUntil = 0;
  }
  show(p, pinned, now) {
    if (pinned) this.pinUntil = now + 7;
    if (this.cur === p) return;
    this.cur = p;
    if (!p) { this.el.hidden = true; return; }
    this.h.textContent = p.name;
    this.a.textContent = p.kind === 'river' ? 'el riu de la vall' : `${fmt(p.alt)} m d’altitud${p.kind === 'town' ? ' · vila' : p.kind === 'village' ? ' · poble' : p.kind === 'peak' ? ' · cim' : ''}`;
    this.d.textContent = firstSentence(p.desc);
    this.el.hidden = false;
    this.el.style.animation = 'none'; void this.el.offsetWidth; this.el.style.animation = '';
  }
  update(world, bx, bz, now) {
    if (now < this.pinUntil) return;
    let best = null, bd = 1e9;
    for (const p of world.places) {
      if (p.landmark) continue;
      const lim = p.priority >= 3 ? 2000 : p.priority === 2 ? 1300 : 600;
      const d = Math.hypot(p.x - bx, p.z - bz);
      if (d < lim && d - p.priority * 300 < bd) { bd = d - p.priority * 300; best = p; }
    }
    this.show(best, false, now);
  }
}

const ARROW = '<svg viewBox="0 0 26 26"><circle cx="13" cy="13" r="11.5" fill="#fffdf4" stroke="#2c4a3e" stroke-opacity=".25"/><path d="M13 4.5l5 9h-3.2v7.5h-3.6v-7.5H8z" fill="#2c4a3e"/></svg>';

export class Ladder {
  constructor() {
    this.rows = document.querySelector('#ladder .rows');
    this.mark = document.querySelector('#ladder .mark');
    this.alt = document.getElementById('alt');
    this.rowEls = [];
    for (let i = BANDS.length - 1; i >= 0; i--) {
      const b = BANDS[i];
      const r = document.createElement('div');
      r.className = 'row';
      r.innerHTML = `${ARROW}<span>${b.name}<small>${b.lo ? fmt(b.lo) : '·'}–${b.hi < 9000 ? fmt(b.hi) : ''} m</small></span>`;
      this.rows.appendChild(r);
      this.rowEls[i] = r;
    }
    this.lastBand = -1;
    this.roseDial = document.getElementById('roseDial');
    this.roseWind = document.getElementById('roseWind');
    this.windName = document.getElementById('windName');
  }
  update(alt, headingDeg) {
    const b = bandOf(alt);
    for (let i = 0; i < 4; i++) this.rowEls[i].querySelector('svg').style.transform = `rotate(${(BANDS[i].dir - headingDeg).toFixed(1)}deg)`;
    if (b !== this.lastBand) {
      this.rowEls.forEach((r, i) => r.classList.toggle('on', i === b));
      this.windName.textContent = BANDS[b].name.toLowerCase();
      this.lastBand = b;
    }
    // marker position: each band is a quarter of the ladder
    const lo = b === 0 ? 950 : BANDS[b].lo, hi = b === 3 ? 3700 : BANDS[b].hi;
    const f = (b + Math.max(0, Math.min(1, (alt - lo) / (hi - lo)))) / 4;
    const box = this.rows.getBoundingClientRect(), pbox = this.rows.parentElement.getBoundingClientRect();
    const y = box.top - pbox.top + box.height * (1 - f);
    this.mark.style.top = `${y.toFixed(1)}px`;
    this.alt.textContent = `${fmt(Math.round(alt / 5) * 5)} m`;
    this.roseDial.style.transform = `rotate(${(-headingDeg).toFixed(1)}deg)`;
    this.roseWind.style.transform = `rotate(${(BANDS[b].dir - headingDeg).toFixed(1)}deg)`;
  }
}

export class Minimap {
  constructor(world) {
    this.world = world;
    this.wrap = document.getElementById('mini');
    this.c = this.wrap.querySelector('canvas');
    this.g = this.c.getContext('2d');
    this.btn = document.getElementById('mapBtn');
    this.btn.addEventListener('click', () => {
      const on = this.wrap.hidden;
      this.wrap.hidden = !on; this.btn.setAttribute('aria-pressed', String(on));
    });
    this.frame = 0;
  }
  // grid px -> canvas px: the mini image covers grid 256..1536 × 256..1280
  update(bx, bz, headingDeg, windDeg) {
    if (this.wrap.hidden || (this.frame++ % 4)) return;
    const g = this.g, S = this.c.width;
    g.clearRect(0, 0, S, S);
    g.fillStyle = '#cfe1ef'; g.fillRect(0, 0, S, S);
    const scale = S / 960; // grid px -> canvas
    const gx0 = 935 - 480, gy0 = 712 - 480;     // view window centred on the territory
    const toC = (x, z) => [((x / PX + W / 2) - gx0) * scale, ((z / PX + H / 2) - gy0) * scale];
    if (this.world.miniImg) g.drawImage(this.world.miniImg, (256 - gx0) * scale, (256 - gy0) * scale, 1280 * scale, 1024 * scale);
    g.font = '600 17px system-ui, sans-serif'; g.textAlign = 'center';
    for (const p of this.world.places) {
      if (p.priority < 3 || p.kind === 'river') continue;
      const [x, y] = toC(p.x, p.z);
      const nm = p.name.replace(' de Cerdanya', '').replace('Serra del ', '');
      g.fillStyle = p.landmark ? '#4a3f7a' : '#7a2e1e'; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill();
      g.lineWidth = 4; g.strokeStyle = 'rgba(255,250,236,.9)'; g.strokeText(nm, x, y - 9);
      g.fillStyle = '#2c4a3e'; g.fillText(nm, x, y - 9);
    }
    const [x, y] = toC(bx, bz);
    const h = headingDeg * Math.PI / 180;
    // view cone
    g.fillStyle = 'rgba(255,240,180,.45)';
    g.beginPath(); g.moveTo(x, y); g.arc(x, y, 60, h - Math.PI / 2 - 0.5, h - Math.PI / 2 + 0.5); g.closePath(); g.fill();
    // wind arrow
    const wv = windDeg * Math.PI / 180;
    g.strokeStyle = '#2f6fae'; g.lineWidth = 4; g.lineCap = 'round';
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.sin(wv) * 40, y - Math.cos(wv) * 40); g.stroke();
    g.fillStyle = '#e0533d'; g.strokeStyle = '#fff8e8'; g.lineWidth = 2;
    g.lineWidth = 3; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill(); g.stroke();
  }
}
