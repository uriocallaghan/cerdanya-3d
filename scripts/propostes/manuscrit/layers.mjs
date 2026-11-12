// A set of aligned canvases: what the eye sees (albedo) plus the material channels the page's
// WebGL shader lights: burnished gold on gesso, tooling (punches, incised lines), shell gold.
import { createCanvas } from '@napi-rs/canvas';

export const BOLE = '#9b4a2c';      // red bole under the gold, shows through where worn
export const SHELL_BASE = '#b38a3c'; // powdered "shell" gold as seen under flat light

export class Layers {
  constructor(w, h) {
    this.w = w; this.h = h;
    this.cA = createCanvas(w, h); this.A = this.cA.getContext('2d');
    this.cG = createCanvas(w, h); this.G = this.cG.getContext('2d'); // burnished gold (raised)
    this.cP = createCanvas(w, h); this.P = this.cP.getContext('2d'); // tooling depth
    this.cS = createCanvas(w, h); this.S = this.cS.getContext('2d'); // shell gold
    for (const c of [this.G, this.P, this.S]) { c.fillStyle = '#000'; c.fillRect(0, 0, w, h); }
  }
  all() { return [this.A, this.G, this.P, this.S]; }
  // Raised burnished gold: albedo gets the bole, mask gets white
  gold(path, rule = 'nonzero') {
    this.A.fillStyle = BOLE; this.A.fill(path, rule);
    this.G.fillStyle = '#fff'; this.G.fill(path, rule);
  }
  goldStroke(path, width) {
    for (const [c, col] of [[this.A, BOLE], [this.G, '#fff']]) { c.save(); c.strokeStyle = col; c.lineWidth = width; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(path); c.restore(); }
  }
  // remove gold (e.g. painted over it)
  ungold(path) { this.G.fillStyle = '#000'; this.G.fill(path); }
  // Tooling: punched dot
  punch(x, y, r, depth = 1) {
    const g = this.P.createRadialGradient(x, y, 0, x, y, r);
    const v = Math.round(255 * depth);
    g.addColorStop(0, `rgb(${v},${v},${v})`); g.addColorStop(0.65, `rgb(${(v * 0.7) | 0},${(v * 0.7) | 0},${(v * 0.7) | 0})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    this.P.fillStyle = g; this.P.beginPath(); this.P.arc(x, y, r, 0, Math.PI * 2); this.P.fill();
  }
  // incised line (stylus drawn into the gold)
  incise(path, width = 2, depth = 0.8) {
    const v = Math.round(255 * depth);
    this.P.save(); this.P.strokeStyle = `rgb(${v},${v},${v})`; this.P.lineWidth = width; this.P.lineCap = 'round'; this.P.lineJoin = 'round'; this.P.stroke(path); this.P.restore();
  }
  shell(path, alpha = 1) {
    this.A.save(); this.A.globalAlpha = alpha; this.A.fillStyle = SHELL_BASE; this.A.fill(path); this.A.restore();
    this.S.save(); this.S.globalAlpha = alpha; this.S.fillStyle = '#fff'; this.S.fill(path); this.S.restore();
  }
  shellStroke(path, width, alpha = 1) {
    for (const [c, col] of [[this.A, SHELL_BASE], [this.S, '#fff']]) { c.save(); c.globalAlpha = alpha; c.strokeStyle = col; c.lineWidth = width; c.lineCap = 'round'; c.stroke(path); c.restore(); }
  }
  // paint over everything: erase gold and shell under the painted shape
  cover(path) { this.G.fillStyle = '#000'; this.G.fill(path); this.S.fillStyle = '#000'; this.S.fill(path); }
  // Paint something opaque over existing work: whatever gold/shell lies beneath its silhouette is
  // removed first (fn is run once off-screen to find the silhouette, then for real).
  over(x, y, w, h, fn) {
    x = Math.floor(x); y = Math.floor(y); w = Math.ceil(w); h = Math.ceil(h);
    const tmp = createCanvas(w, h), t = tmp.getContext('2d'); t.translate(-x, -y);
    const junk = createCanvas(w, h), j = junk.getContext('2d'); j.translate(-x, -y);
    const sv = [this.A, this.G, this.S, this.P];
    this.A = t; this.G = j; this.S = j; this.P = j;
    fn();
    [this.A, this.G, this.S, this.P] = sv;
    for (const c of [this.G, this.S]) { c.save(); c.globalCompositeOperation = 'destination-out'; c.drawImage(tmp, x, y); c.restore(); }
    fn();
  }
  // draw another Layers on top (with an optional clip path)
  composite(src, x, y, clip) {
    for (const [d, s] of [[this.A, src.cA], [this.G, src.cG], [this.P, src.cP], [this.S, src.cS]]) {
      d.save(); if (clip) { d.beginPath(); clip(d); d.clip(); }
      if (d !== this.A) { d.fillStyle = '#000'; d.fillRect(x, y, src.w, src.h); }
      d.drawImage(s, x, y); d.restore();
    }
  }
}
