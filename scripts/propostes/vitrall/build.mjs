// Builds the cartoon of the «Vitrall» window: run from the repo root with
//   node scripts/propostes/vitrall/build.mjs
// Outputs go to public/propostes/vitrall/data/.
import fs from 'node:fs';
import sharp from 'sharp';
import { analyse } from './terrain.mjs';
import { renderOblique, WW, WH, BORDER, BAND, ARCH_R, SPRING } from './oblique.mjs';
import { buildScene, K } from './scene.mjs';
import { segment } from './segment.mjs';
import { pieceAttributes } from './pieces.mjs';
import { traceLeads } from './leads.mjs';
import { paint } from './paint.mjs';

const OUT = 'public/propostes/vitrall/data';
fs.mkdirSync(OUT, { recursive: true });
const t0 = Date.now();
const lap = (s) => console.log(s, ((Date.now() - t0) / 1000).toFixed(1) + 's');

const terrain = await analyse(); lap('terrain');
const obl = renderOblique(terrain); lap('oblique');
const sc = buildScene(terrain, obl); lap('scene');
const sg = segment(sc, obl); lap('segment');
const pieces = pieceAttributes(sc, sg); lap('pieces');
const leads = traceLeads(sg.label, pieces); lap('leads ' + leads.chains.length);
const pt = paint(sc, sg, pieces); lap('paint');

// ---- labels (16-bit piece id in R,G)
{
  const buf = Buffer.alloc(WW * WH * 3);
  for (let i = 0; i < WW * WH; i++) { const l = sg.label[i]; buf[i * 3] = l >> 8; buf[i * 3 + 1] = l & 255; }
  await sharp(buf, { raw: { width: WW, height: WH, channels: 3 } }).png({ compressionLevel: 9, palette: false }).toFile(`${OUT}/labels.png`);
}
// ---- piece table: 2 texels per piece, 64 pieces per row
{
  const rows = Math.ceil((sg.count + 1) / 64);
  const buf = Buffer.alloc(128 * rows * 4);
  for (const p of pieces) {
    const o = ((Math.floor(p.id / 64) * 128) + (p.id % 64) * 2) * 4;
    buf[o] = Math.round(p.col[0] * 255); buf[o + 1] = Math.round(p.col[1] * 255); buf[o + 2] = Math.round(p.col[2] * 255); buf[o + 3] = p.type * 32 + p.kind;
    let a = p.angle % Math.PI; if (a < 0) a += Math.PI;
    buf[o + 4] = Math.round((a / Math.PI) * 255); buf[o + 5] = p.seed; buf[o + 6] = p.village; buf[o + 7] = p.haze ? 255 : 0;
  }
  await sharp(buf, { raw: { width: 128, height: rows, channels: 4 } }).png().toFile(`${OUT}/pieces.png`);
}
// ---- grisaille
await sharp(Buffer.from(pt.trace), { raw: { width: pt.traceW, height: pt.traceH, channels: 1 } }).webp({ quality: 80, effort: 6 }).toFile(`${OUT}/trace.webp`);
await sharp(Buffer.from(pt.matte), { raw: { width: WW, height: WH, channels: 1 } }).webp({ quality: 80, effort: 6 }).toFile(`${OUT}/matte.webp`);
await sharp(Buffer.from(pt.stain), { raw: { width: WW, height: WH, channels: 1 } }).resize(WW / 2, WH / 2).png({ compressionLevel: 9 }).toFile(`${OUT}/stain.png`);
// ---- leads (Uint16, coordinates ×16)
{
  const arr = [leads.chains.length];
  for (const c of leads.chains) { arr.push(c.pts.length, Math.round(c.w * 10)); for (const [x, y] of c.pts) arr.push(Math.round(x * 16), Math.round(y * 16)); }
  arr.push(leads.junctions.length); for (const [x, y] of leads.junctions) arr.push(Math.round(x * 16), Math.round(y * 16));
  fs.writeFileSync(`${OUT}/leads.bin`, Buffer.from(new Uint16Array(arr).buffer));
}
// ---- meta
{
  const villages = sc.villages.filter((v) => v.visible || v.priority >= 2).map((v) => {
    const g = sg.villages.find((x) => x.name === v.name && x.priority === v.priority);
    let bbox = null;
    if (g && g.glyph) { const xs = g.glyph.flatMap((p) => p.poly.map((q) => q[0])), ys = g.glyph.flatMap((p) => p.poly.map((q) => q[1])); bbox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map((n) => Math.round(n * 10) / 10); }
    const desc = (v.description || '').split(/(?<=\.)\s/)[0];
    return { name: v.name, p: v.priority, alt: v.altitude, est: v.altEstimated, x: Math.round(v.x * 10) / 10, y: Math.round(v.y * 10) / 10, i: g ? g.index : 0, bbox, d: desc, m: v.municipality };
  });
  // saddle bars: horizontal iron bars, avoiding village glyphs as best we can
  const bars = [];
  for (let y = 300; y < WH - BAND - BORDER - 60; y += 236) bars.push(y);
  const meta = { WW, WH, BORDER, BAND, ARCH_R, SPRING, pieces: sg.count, villages, bars };
  fs.writeFileSync(`${OUT}/meta.json`, JSON.stringify(meta));
}
lap('written');
for (const f of fs.readdirSync(OUT)) console.log(f, (fs.statSync(`${OUT}/${f}`).size / 1024).toFixed(0) + ' KB');
