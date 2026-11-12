// Cache the slow terrain preparation in the scratch dir (or ./.cache) so bake iterations are fast.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { prepareTerrain } from './terrain.mjs';

const DIR = process.env.MANUSCRIT_CACHE || path.join(os.tmpdir(), 'manuscrit-cache');

const F32 = ['h', 'dist'], U8 = ['inside', 'side'];
export async function terrain() {
  const f = path.join(DIR, 'terrain.bin');
  if (fs.existsSync(f)) {
    const buf = fs.readFileSync(f), meta = JSON.parse(fs.readFileSync(f + '.json', 'utf8'));
    const T = { ...meta.scalars, cls: { IW: meta.IW, IH: meta.IH }, riv: {} };
    for (const [k, off, len, type] of meta.parts) {
      const C = type === 'f32' ? Float32Array : type === 'i32' ? Int32Array : Uint8Array;
      const arr = new C(buf.buffer.slice(buf.byteOffset + off, buf.byteOffset + off + len));
      if (k.startsWith('cls.')) T.cls[k.slice(4)] = arr; else if (k.startsWith('riv.')) T.riv[k.slice(4)] = arr; else T[k] = arr;
    }
    return T;
  }
  const T = await prepareTerrain();
  fs.mkdirSync(DIR, { recursive: true });
  const parts = [], bufs = []; let off = 0;
  const add = (k, a, type) => { const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength); parts.push([k, off, b.length, type]); bufs.push(b); off += b.length; };
  for (const k of F32) add(k, T[k], 'f32');
  for (const k of U8) add(k, T[k], 'u8');
  add('cls.forest', T.cls.forest, 'f32'); add('cls.bright', T.cls.bright, 'f32');
  add('riv.acc', T.riv.acc, 'f32'); add('riv.to', T.riv.to, 'i32');
  fs.writeFileSync(f, Buffer.concat(bufs));
  fs.writeFileSync(f + '.json', JSON.stringify({ parts, IW: T.cls.IW, IH: T.cls.IH, scalars: { W: T.W, H: T.H, mpp: T.mpp } }));
  return T;
}
