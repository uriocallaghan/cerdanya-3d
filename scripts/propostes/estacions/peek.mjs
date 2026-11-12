import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';
const out = process.argv[2];
const c = createCanvas(1280, 1024), g = c.getContext('2d');
g.fillStyle='#888';g.fillRect(0,0,1280,1024);
for (let x = 1032; x <= 1036; x++) for (let y = 755; y <= 758; y++) {
  const im = await loadImage(fs.readFileSync(`public/tiles/v2/imagery/11/${x}/${y}.webp`));
  g.drawImage(im, (x - 1032) * 256, (y - 755) * 256);
}
fs.writeFileSync(out, c.toBuffer('image/png'));
