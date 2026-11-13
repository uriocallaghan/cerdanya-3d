import { createCanvas, loadImage } from '@napi-rs/canvas';
import fs from 'fs';
const [dir, out, cols = 3, ...names] = process.argv.slice(2);
const ims = await Promise.all(names.map((n) => loadImage(`${dir}/${n}`)));
const W = ims[0].width, H = ims[0].height, C = +cols, R = Math.ceil(ims.length / C);
const c = createCanvas(W * C, H * R), g = c.getContext('2d');
ims.forEach((im, i) => g.drawImage(im, (i % C) * W, Math.floor(i / C) * H));
fs.writeFileSync(out, c.toBuffer('image/png'));
