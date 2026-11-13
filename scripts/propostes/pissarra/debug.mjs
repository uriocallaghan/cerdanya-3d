import { createCanvas } from '@napi-rs/canvas';
import fs from 'fs';
import { loadTerrain, landCover, slopeAspect, lonLatToGrid, bilinear, W } from './terrain.mjs';
import { makeCamera, rasterize } from './project.mjs';
const [az, phi, exag, out] = process.argv.slice(2);
const T = await loadTerrain();
const LC = landCover(T); const SA = slopeAspect(T.elev);
const cam = makeCamera({ azimuth: +az, phi: +phi, exag: +exag });
const R = rasterize(T, cam, 1);
console.log(R.RW, R.RH);
const c = createCanvas(R.RW, R.RH), g = c.getContext('2d');
const id = g.createImageData(R.RW, R.RH);
for (let i = 0; i < R.RW * R.RH; i++) {
  if (isNaN(R.gx[i])) { id.data[i*4]=40;id.data[i*4+1]=70;id.data[i*4+2]=55;id.data[i*4+3]=255; continue; }
  const x=R.gx[i], y=R.gy[i];
  const sx=bilinear(SA.sx,x,y), sy=bilinear(SA.sy,x,y);
  const nl = Math.max(0, (sx*0.6 - sy*0.4 + 1)/Math.hypot(sx,sy,1)/1.3);
  const f = bilinear(LC.forest,x,y), h=R.hh[i];
  let col = h>2500?[240,240,250]: f>0.4?[40,110,80]:[170,210,110];
  const below = i+R.RW < R.RW*R.RH ? R.dep[i+R.RW] : NaN;
  const sil = isNaN(R.dep[i-R.RW]) || (R.dep[i-R.RW]-R.dep[i] > 8);
  for (let k=0;k<3;k++) id.data[i*4+k]= sil?255:col[k]*(0.5+0.6*nl);
  id.data[i*4+3]=255;
}
g.putImageData(id,0,0);
const P = JSON.parse(fs.readFileSync('public/data/places.geojson'));
g.fillStyle='#f33'; g.font='11px sans-serif';
for (const f of P.features) { const p=f.properties; if (p.priority<2) continue;
  const [x,y]=lonLatToGrid(...f.geometry.coordinates); const h=bilinear(T.elev,x,y);
  const [sx,sy]=cam.project(x,y,h); const X=(sx-R.sxMin)*R.S, Y=(sy-R.syMin)*R.S;
  g.fillRect(X-2,Y-2,4,4); g.fillText(p.name,X+3,Y-2); }
fs.writeFileSync(out, c.toBuffer('image/png'));
