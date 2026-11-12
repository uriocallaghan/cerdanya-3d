// Paints the cards off the main thread so pulling cards never stutters.
import { Terrain, EXAG, lonToX, latToY } from './terrain.js';
import { CARDS, paintCard, loadPlaces } from './cards.js';
const ready = Promise.all([new Terrain().load(), loadPlaces()]);
let chain = Promise.resolve();
self.onmessage = (e) => {
  const { i, w, h, cssW } = e.data;
  chain = chain.then(async () => {
    const [T, places] = await ready;
    const t0 = performance.now();
    const out = paintCard(T, places, CARDS[i], w, h, cssW);
    for (const h of out.hits) if (h.place && !h.place.altitude) h.place = { ...h.place, altitude: Math.round(1000 + (T.height(lonToX(h.place.coords[0]), latToY(h.place.coords[1])) - 1000) / EXAG) };
    const bmp = out.canvas.transferToImageBitmap();
    self.postMessage({ i, bmp, hits: out.hits, ms: Math.round(performance.now() - t0) }, [bmp]);
  }).catch((err) => self.postMessage({ i, error: String(err && err.stack || err) }));
};
