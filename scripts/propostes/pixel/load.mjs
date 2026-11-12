// Reads the valley's source data (elevation, inside/outside mask, orthophoto)
// and resamples it onto the "ground grid" the pixel painting is drawn from:
// GW x GH cells, north up, one cell ~ 58 m.
import sharp from 'sharp';
import fs from 'node:fs';

export const ROOT = new URL('../../../', import.meta.url).pathname;
export const BOUNDS = { west: 1.55, south: 42.25, east: 2.19, north: 42.65 };
export const GW = 960;
const merc = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
const MN = merc(BOUNDS.north), MS = merc(BOUNDS.south);
export const GH = Math.round((GW * (MN - MS)) / (((BOUNDS.east - BOUNDS.west) * Math.PI) / 180));
export const lngToGx = (lng) => ((lng - BOUNDS.west) / (BOUNDS.east - BOUNDS.west)) * GW;
export const latToGy = (lat) => ((MN - merc(lat)) / (MN - MS)) * GH;

// global pixel coordinates at zoom z for a ground cell centre
const gxToWorld = (gx, z) => (((BOUNDS.west + (gx / GW) * (BOUNDS.east - BOUNDS.west) + 180) / 360) * 2 ** z) * 256;
const gyToWorld = (gy, z) => {
  const m = MN - (gy / GH) * (MN - MS); // mercator y in radians
  return ((1 - m / Math.PI) / 2) * 2 ** z * 256;
};

async function mosaic(kind, z, channels) {
  const dir = `${ROOT}public/tiles/v2/${kind}/${z}/`;
  const xs = fs.readdirSync(dir).filter((d) => /^\d+$/.test(d)).map(Number).sort((a, b) => a - b);
  let y0 = Infinity, y1 = -Infinity;
  for (const x of xs) for (const f of fs.readdirSync(dir + x)) { const y = parseInt(f); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const x0 = xs[0], x1 = xs[xs.length - 1];
  const W = (x1 - x0 + 1) * 256, H = (y1 - y0 + 1) * 256;
  const data = new Uint8Array(W * H * channels);
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const p = `${dir}${x}/${y}.webp`;
    if (!fs.existsSync(p)) continue;
    let img = sharp(p);
    img = channels === 4 ? img.ensureAlpha() : img.removeAlpha();
    const { data: px, info } = await img.raw().toBuffer({ resolveWithObject: true });
    if (info.width !== 256 || info.channels !== channels) throw new Error('unexpected tile ' + p);
    for (let r = 0; r < 256; r++) data.set(px.subarray(r * 256 * channels, (r + 1) * 256 * channels), (((y - y0) * 256 + r) * W + (x - x0) * 256) * channels);
  }
  return { data, W, H, ox: x0 * 256, oy: y0 * 256, z, channels };
}

export async function loadGround(cacheDir) {
  const cache = cacheDir && `${cacheDir}/ground-${GW}x${GH}.bin`;
  const N = GW * GH;
  if (cache && fs.existsSync(cache)) {
    const b = fs.readFileSync(cache);
    const height = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + N * 4));
    const inside = new Uint8Array(b.buffer.slice(b.byteOffset + N * 4, b.byteOffset + N * 5));
    const photo = new Uint8Array(b.buffer.slice(b.byteOffset + N * 5, b.byteOffset + N * 8));
    return { height, inside, photo };
  }
  const dem = await mosaic('dem', 11, 3), ins = await mosaic('inset', 11, 3), img = await mosaic('imagery', 12, 4);
  const metres = (m, i) => m.data[i * 3] * 256 + m.data[i * 3 + 1] + m.data[i * 3 + 2] / 256 - 32768;
  const height = new Float32Array(N), inside = new Uint8Array(N), photo = new Uint8Array(N * 3);
  for (let gy = 0; gy < GH; gy++) for (let gx = 0; gx < GW; gx++) {
    const i = gy * GW + gx;
    // elevation: bilinear in the z11 mosaic
    const wx = gxToWorld(gx + 0.5, 11) - dem.ox - 0.5, wy = gyToWorld(gy + 0.5, 11) - dem.oy - 0.5;
    const x0 = Math.max(0, Math.min(dem.W - 2, Math.floor(wx))), y0 = Math.max(0, Math.min(dem.H - 2, Math.floor(wy)));
    const fx = Math.min(1, Math.max(0, wx - x0)), fy = Math.min(1, Math.max(0, wy - y0));
    const a = y0 * dem.W + x0;
    const inA = metres(ins, a) > 1, inB = metres(ins, a + 1) > 1, inC = metres(ins, a + dem.W) > 1, inD = metres(ins, a + dem.W + 1) > 1;
    const near = (fy < 0.5 ? (fx < 0.5 ? inA : inB) : (fx < 0.5 ? inC : inD));
    inside[i] = near ? 1 : 0;
    // inside the outline take the wider-margin DEM so edges interpolate cleanly
    const hA = metres(dem, a), hB = metres(dem, a + 1), hC = metres(dem, a + dem.W), hD = metres(dem, a + dem.W + 1);
    height[i] = (hA * (1 - fx) + hB * fx) * (1 - fy) + (hC * (1 - fx) + hD * fx) * fy;
    // photo: box average of the z12 pixels under this cell
    const px0 = gxToWorld(gx, 12) - img.ox, px1 = gxToWorld(gx + 1, 12) - img.ox, py0 = gyToWorld(gy, 12) - img.oy, py1 = gyToWorld(gy + 1, 12) - img.oy;
    let r = 0, g = 0, b = 0, n = 0;
    for (let y = Math.floor(py0); y < Math.ceil(py1); y++) for (let x = Math.floor(px0); x < Math.ceil(px1); x++) {
      if (x < 0 || y < 0 || x >= img.W || y >= img.H) continue;
      const k = (y * img.W + x) * 4; if (img.data[k + 3] < 200) continue;
      r += img.data[k]; g += img.data[k + 1]; b += img.data[k + 2]; n++;
    }
    if (n) { photo[i * 3] = r / n; photo[i * 3 + 1] = g / n; photo[i * 3 + 2] = b / n; }
  }
  if (cache) fs.writeFileSync(cache, Buffer.concat([Buffer.from(height.buffer), Buffer.from(inside.buffer), Buffer.from(photo.buffer)]));
  return { height, inside, photo };
}
