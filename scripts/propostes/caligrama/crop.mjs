// dev helper: node crop.mjs in.png out.png x y w h [scale]
import sharp from 'sharp';
const [i, o, x, y, w, h, s = '1'] = process.argv.slice(2);
let p = sharp(i).extract({ left: +x, top: +y, width: +w, height: +h });
if (+s !== 1) p = p.resize(Math.round(w * s));
await p.toFile(o);
