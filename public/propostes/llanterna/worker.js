// Paints the glass slides off the main thread (OffscreenCanvas), so the lamp keeps flickering meanwhile.
import { Terrain } from './terrain.js';
import { VIEWS, PEAKS, makeShape } from './views.js';
import { paintSlide, paintChromatrope } from './paint.js';

let T = null;
const ready = (async () => { T = await Terrain.load(new URL('./', import.meta.url).href); })();

export async function paintJob({ id, variant, W, H }) {
  await ready;
  const v = VIEWS.find((x) => x.id === id);
  const view = { ...v, shape: makeShape(v.shape, W, H), peaks: (v.peaks || []).map((k) => PEAKS[k]) };
  if (v.chromatrope) return { canvas: paintChromatrope(W, H, 3), slip: null, slipInfo: null, hits: [], shape: view.shape };
  const r = paintSlide(T, view, variant, W, H);
  return { canvas: r.canvas, slip: r.slip, slipInfo: r.slipInfo, hits: r.hits, shape: view.shape };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
  self.onmessage = async (e) => {
    const m = e.data;
    try {
      const r = await paintJob(m);
      const bmp = r.canvas.transferToImageBitmap();
      const slip = r.slip ? r.slip.transferToImageBitmap() : null;
      self.postMessage({ key: m.key, bmp, slip, slipInfo: r.slipInfo, hits: r.hits, shape: r.shape }, slip ? [bmp, slip] : [bmp]);
    } catch (err) { self.postMessage({ key: m.key, error: String(err && err.stack || err) }); }
  };
}
