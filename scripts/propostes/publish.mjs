// usage: node publish.mjs slug=/abs/screenshot.png [slug=...]   (run from the repo root)
// Adds finished proposals to the gallery: writes the capture and the list.
import fs from 'node:fs/promises';
import sharp from 'sharp';
const master = JSON.parse(await fs.readFile(new URL('./master.json', import.meta.url), 'utf8'));
const listFile = 'public/propostes/propostes.json';
let live = [];
try { live = JSON.parse(await fs.readFile(listFile, 'utf8')).map((p) => p.slug); } catch {}
await fs.mkdir('public/propostes/_captures', { recursive: true });
for (const arg of process.argv.slice(2)) {
  const [slug, shot] = arg.split('=');
  if (!master.find((m) => m.slug === slug)) throw Error(`unknown ${slug}`);
  const meta = await sharp(shot).metadata();
  const h = Math.min(meta.height, Math.round(meta.width * 1.25));
  await sharp(shot).extract({ left: 0, top: Math.round((meta.height - h) * 0.35), width: meta.width, height: h }).resize(640).webp({ quality: 78 }).toFile(`public/propostes/_captures/${slug}.webp`);
  if (!live.includes(slug)) live.push(slug);
}
const out = master.filter((m) => live.includes(m.slug));
await fs.writeFile(listFile, JSON.stringify(out, null, 2) + '\n');
console.log(out.map((p) => p.slug).join(' '), `(${out.length})`);
