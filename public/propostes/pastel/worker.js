// «Pastel» painting worker: paints the whole sheet at LOD 0 (streaming the build-up), then tiles on demand.
import { createWorld, makeTooth, paintRegion, placeVisibility, SHEET_W, SHEET_H } from './paint.js';

let world = null, T = null, queue = [], busy = false, wantK = -1;
const painted = new Set(); // tiles already sent (main holds or is decoding them)
const TILE = 512;

self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'init') init(m);
  else if (m.type === 'want') { queue = m.list.filter((t) => !painted.has(`${t.k}/${t.tx}/${t.ty}`)); wantK = m.k; pump(); }
  else if (m.type === 'forget') for (const k of m.keys) painted.delete(k);
};

function init(m) {
  T = makeTooth();
  world = createWorld({ height: m.height, ground: m.ground, rivers: m.rivers, places: m.places });
  placeVisibility(world);
  self.postMessage({ type: 'meta', w: SHEET_W, h: SHEET_H, places: world.places.map((p) => ({ name: p.name, pri: p.pri, kind: p.kind, alt: p.alt, altEst: p.altEst, desc: p.desc, muni: p.muni, x: p.x, y: p.y, vis: p.vis })) });
  const t0 = performance.now();
  busy = true;
  const final = paintRegion(world, T, 0, 0, 0, SHEET_W, SHEET_H, (f, composeFn) => {
    if (!composeFn) return;
    if (m.reduced && f < 1) return;
    const out = new Uint8ClampedArray(SHEET_W * SHEET_H * 4);
    composeFn(out);
    self.postMessage({ type: 'stage', f, buf: out.buffer }, [out.buffer]);
  });
  self.postMessage({ type: 'stage', f: 1, buf: final.buffer }, [final.buffer]);
  busy = false;
  self.postMessage({ type: 'log', msg: `lod0 ${Math.round(performance.now() - t0)} ms` });
  pump();
}

function pump() {
  if (busy || !queue.length || !world) return;
  busy = true;
  setTimeout(() => {
    const job = queue.shift();
    if (job && !painted.has(`${job.k}/${job.tx}/${job.ty}`)) {
      painted.add(`${job.k}/${job.tx}/${job.ty}`);
      const s = 2 ** job.k, x = job.tx * TILE, y = job.ty * TILE;
      const w = Math.min(TILE, SHEET_W * s - x), h = Math.min(TILE, SHEET_H * s - y);
      if (w > 0 && h > 0) {
        const t0 = performance.now();
        const px = paintRegion(world, T, job.k, x, y, w, h);
        self.postMessage({ type: 'tile', k: job.k, tx: job.tx, ty: job.ty, w, h, ms: performance.now() - t0, buf: px.buffer }, [px.buffer]);
      }
    }
    busy = false;
    pump();
  }, 0);
}
