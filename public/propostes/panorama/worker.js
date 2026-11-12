// Paints landscape tiles off the main thread.
import { makeView, paintTile } from './paint.js';

let view = null, viewId = null;
self.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'view') {
    view = makeView(m.meta, m.v, new Uint8Array(m.gb), new Uint8Array(m.rg));
    viewId = m.v.id;
    self.postMessage({ type: 'view', id: viewId });
  } else if (m.type === 'tile') {
    if (m.id !== viewId) return;
    const { parts, AH } = paintTile(view, m.lod, m.tx, m.V);
    self.postMessage({ type: 'tile', id: m.id, key: m.key, lod: m.lod, tx: m.tx, AH, parts: parts.map((p) => ({ g: p.g, y0: p.y0, h: p.h, data: p.data.buffer })) }, parts.map((p) => p.data.buffer));
  }
};
