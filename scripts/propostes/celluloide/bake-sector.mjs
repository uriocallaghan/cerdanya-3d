// Bakes a tiny mask telling which orthophoto source covers each spot
// (white = Baixa Cerdanya imagery, black = Alta Cerdanya imagery), so the
// land-cover reading can balance the two photos. Output: public/propostes/celluloide/sector.png
// usage: node scripts/propostes/celluloide/bake-sector.mjs
import { createCanvas } from '@napi-rs/canvas';
import fs from 'node:fs';
const root = new URL('../../../', import.meta.url).pathname;
const geo = JSON.parse(fs.readFileSync(root + 'public/data/municipalities.geojson', 'utf8'));
const W = 320, H = 256, Z = 11, X0 = 1032, Y0 = 755, PX = 1280;
const mx = (lng) => (((lng + 180) / 360) * 2 ** Z - X0) * 256 * (W / PX);
const my = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return ((0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * 2 ** Z - Y0) * 256 * (W / PX); };
const cv = createCanvas(W, H), ctx = cv.getContext('2d');
ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
for (const pass of ['alta', 'baixa']) {
  ctx.fillStyle = ctx.strokeStyle = pass === 'baixa' ? '#fff' : '#000'; ctx.lineWidth = 1.2;
  for (const f of geo.features) {
    if (f.properties.sector !== pass) continue;
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) { ctx.beginPath(); for (const ring of poly) { ring.forEach(([lng, lat], i) => (i ? ctx.lineTo(mx(lng), my(lat)) : ctx.moveTo(mx(lng), my(lat)))); ctx.closePath(); } ctx.fill('evenodd'); if (pass === 'baixa') ctx.stroke(); }
  }
}
fs.writeFileSync(root + 'public/propostes/celluloide/sector.png', cv.toBuffer('image/png'));
console.log('sector.png written');
