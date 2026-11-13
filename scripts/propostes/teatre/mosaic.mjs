// quick look: stitch z11 imagery into one PNG (scratch)
import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'node:fs';
const [z, x0, x1, y0, y1, out] = [11, 1032, 1036, 755, 758, process.argv[2]];
const c = createCanvas((x1 - x0 + 1) * 256, (y1 - y0 + 1) * 256), g = c.getContext('2d');
g.fillStyle = '#888'; g.fillRect(0, 0, c.width, c.height);
for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
  const p = `public/tiles/v2/imagery/${z}/${x}/${y}.webp`;
  if (fs.existsSync(p)) g.drawImage(await loadImage(p), (x - x0) * 256, (y - y0) * 256);
}
fs.writeFileSync(out, c.toBuffer('image/png'));
