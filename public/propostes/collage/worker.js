// The collage is cut and glued here, off the main thread: the page keeps panning and
// zooming the previous cut while a new, sharper one is being composed.
import { buildLibrary } from './paper.js';
import { World } from './world.js';
import { setLib } from './sprites.js';
import { composeLand, composeFar } from './compose.js';

let lib = null, world = null, latest = 0;
const landC = new OffscreenCanvas(1, 1), farC = new OffscreenCanvas(1, 1);
const PLACE_KEYS = ['name', 'prio', 'kind', 'gx', 'gy', 'lvl', 'py', 'alt', 'approx', 'desc', 'muni', 'hidden'];

onmessage = async (e) => {
  const m = e.data;
  if (m.type === 'init') {
    const t0 = performance.now();
    lib = buildLibrary(new OffscreenCanvas(1, 1).getContext('2d')); setLib(lib);
    const w = new World(); await w.load(m.base); w.analyze(); world = w;
    postMessage({ type: 'world', places: world.places.map((p) => Object.fromEntries(PLACE_KEYS.map((k) => [k, p[k]]))), ms: performance.now() - t0 });
  } else if (m.type === 'compose') {
    latest = m.id;
    run(m);
  }
};

async function run(m) {
  // wait until the world is ready
  while (!world) { await new Promise((r) => setTimeout(r, 20)); if (latest !== m.id) return; }
  landC.width = m.Vl.cw; landC.height = m.Vl.ch; farC.width = m.Vf.cw; farC.height = m.Vf.ch;
  const gen = (function* () { yield* composeFar(lib, farC, m.Vf); yield* composeLand(world, lib, landC, m.Vl); })();
  let t = performance.now();
  for (;;) {
    if (gen.next().done) break;
    if (performance.now() - t > 40) {
      await new Promise((r) => setTimeout(r, 0)); t = performance.now();
      if (latest !== m.id) return; // superseded by a newer view
    }
  }
  const land = landC.transferToImageBitmap(), far = farC.transferToImageBitmap();
  postMessage({ type: 'done', id: m.id, land, far, Vl: m.Vl, Vf: m.Vf }, [land, far]);
}
