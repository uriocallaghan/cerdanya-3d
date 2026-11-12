// The printing press: everything that is "printed" on the paper is drawn here with the 2D canvas when the
// page loads — small tileable blocks of repeated motifs (firs, grass and flowers, field rows, rock, snow,
// water) and the paper's own fibres. The streams printed across the whole sheet come baked, as distance fields.
import { rng } from './glu.js';

export const TILE = 512;      // px per pattern tile
export const CELLS = 8;       // motifs per tile side
export const LAYERS = 8;      // 0 firs, 1 meadow, 2 field rows, 3 field dots, 4 rock, 5 snow, 6 water, 7 fibres

function canvas(w, h) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  return c;
}

/** Draw `fn` nine times so that whatever crosses the edge of the tile comes back in on the other side. */
function wrapped(ctx, fn) {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    ctx.save(); ctx.translate(dx * TILE, dy * TILE); fn(); ctx.restore();
  }
}

const DARK = '#ff0000', PALE = '#00ff00', ACCENT = '#0000ff';

function firs(ink, gate, r) {
  const c = TILE / CELLS;
  for (let j = 0; j < CELLS; j++) for (let i = 0; i < CELLS; i++) {
    const x = (i + 0.5 + (j % 2 ? 0.25 : -0.25)) * c + (r() - 0.5) * 7, y = (j + 0.14) * c + (r() - 0.5) * 6;
    const s = c * (0.74 + r() * 0.2), w = s * (0.5 + r() * 0.1), level = Math.floor(r() * 256), lean = (r() - 0.5) * 0.12;
    gate.fillStyle = `rgb(${level},${level},${level})`;
    wrapped(gate, () => gate.fillRect(x - c * 0.52, y - c * 0.1, c * 1.04, c * 1.02));
    wrapped(ink, () => {
      ink.save(); ink.translate(x, y); ink.transform(1, 0, lean, 1, 0, 0);
      ink.globalCompositeOperation = 'lighter';
      // three stacked tiers, cut by hand: nothing is quite symmetrical
      ink.fillStyle = DARK;
      for (let k = 0; k < 3; k++) {
        const y0 = s * (0.16 + k * 0.2), y1 = s * (0.56 + k * 0.22), half = w * (0.5 - k * 0.11);
        ink.beginPath(); ink.moveTo(-half * (0.96 + r() * 0.08), y0); ink.lineTo(half * (0.96 + r() * 0.08), y0 + (r() - 0.5) * 2); ink.lineTo((r() - 0.5) * 2, Math.min(y1, s)); ink.closePath(); ink.fill();
      }
      ink.fillRect(-w * 0.07, 0, w * 0.14, s * 0.2);
      // second colour, printed slightly off register: the sunny side
      ink.fillStyle = PALE;
      for (let k = 0; k < 3; k++) {
        const y0 = s * (0.18 + k * 0.2), y1 = s * (0.52 + k * 0.22), half = w * (0.5 - k * 0.11);
        ink.beginPath(); ink.moveTo(half * 0.98 + 2, y0 + 1); ink.lineTo(half * 0.25 + 2, y0 + 1); ink.lineTo(2, Math.min(y1, s) - 2); ink.closePath(); ink.fill();
      }
      ink.restore();
    });
  }
}

function meadow(ink, gate, r) {
  gate.fillStyle = '#000'; gate.fillRect(0, 0, TILE, TILE);
  ink.lineCap = 'round'; ink.globalCompositeOperation = 'lighter';
  const n = 9, c = TILE / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * c + (r() - 0.5) * c * 0.8, y = (j + 0.5) * c + (r() - 0.5) * c * 0.8;
    const what = r();
    if (what < 0.5) { // a tuft of grass
      wrapped(ink, () => {
        ink.strokeStyle = r() < 0.7 ? DARK : PALE; ink.lineWidth = 3.6;
        for (let b = -1; b <= 1; b++) { ink.beginPath(); ink.moveTo(x + b * 3, y); ink.lineTo(x + b * 9 + (r() - 0.5) * 3, y + 13 + r() * 6 - Math.abs(b) * 4); ink.stroke(); }
      });
    } else if (what < 0.86) { // a flower: five petals and a heart
      const level = Math.floor(40 + r() * 215), rad = 4.2 + r() * 2.2, turn = r() * 6.28;
      gate.fillStyle = `rgb(${level},${level},${level})`;
      wrapped(gate, () => { gate.beginPath(); gate.arc(x, y, rad * 3.2, 0, 6.3); gate.fill(); });
      wrapped(ink, () => {
        ink.fillStyle = ACCENT;
        for (let p = 0; p < 5; p++) { ink.beginPath(); ink.arc(x + Math.cos(turn + p * 1.2566) * rad, y + Math.sin(turn + p * 1.2566) * rad, rad * 0.74, 0, 6.3); ink.fill(); }
        ink.globalCompositeOperation = 'source-over'; ink.fillStyle = '#ff6000';
        ink.beginPath(); ink.arc(x, y, rad * 0.55, 0, 6.3); ink.fill();
        ink.globalCompositeOperation = 'lighter';
      });
    }
  }
}

function rows(ink, gate, r) {
  gate.fillStyle = '#000'; gate.fillRect(0, 0, TILE, TILE);
  ink.globalCompositeOperation = 'lighter'; ink.lineCap = 'round';
  const n = 16, step = TILE / n;
  for (let j = 0; j < n; j++) {
    const y = (j + 0.5) * step, pale = j % 2 === 1;
    ink.strokeStyle = pale ? PALE : DARK; ink.lineWidth = pale ? 4.5 : 6;
    // a hand-cut line: it wanders a little and the ink skips
    for (let x = -8; x < TILE + 8;) {
      const len = 50 + r() * 150, gap = r() < 0.35 ? 6 + r() * 12 : 0;
      ink.beginPath(); ink.moveTo(x, y + (r() - 0.5) * 2.4); ink.lineTo(Math.min(TILE + 8, x + len), y + (r() - 0.5) * 2.4); ink.stroke();
      x += len + gap;
    }
  }
}

function dots(ink, gate, r) {
  gate.fillStyle = '#000'; gate.fillRect(0, 0, TILE, TILE);
  ink.globalCompositeOperation = 'lighter';
  const n = 12, step = TILE / n;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5 + (j % 2) * 0.5) * step + (r() - 0.5) * 3, y = (j + 0.5) * step + (r() - 0.5) * 3;
    const bale = r() < 0.16;
    wrapped(ink, () => {
      ink.fillStyle = bale ? PALE : DARK;
      ink.beginPath();
      if (bale) ink.arc(x, y, 6.5, 0, 6.3); else ink.ellipse(x, y, 8.5, 3.6, 0, 0, 6.3);
      ink.fill();
    });
  }
}

function rock(ink, gate, r) {
  gate.fillStyle = '#000'; gate.fillRect(0, 0, TILE, TILE);
  ink.globalCompositeOperation = 'lighter'; ink.lineJoin = 'miter'; ink.lineCap = 'round';
  for (let k = 0; k < 46; k++) {
    const x = r() * TILE, y = r() * TILE, a = (r() - 0.5) * 1.2 + 1.2, len = 16 + r() * 30;
    wrapped(ink, () => {
      if (r() < 0.72) { // a crack
        ink.strokeStyle = DARK; ink.lineWidth = 3.4;
        ink.beginPath(); ink.moveTo(x, y);
        ink.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
        ink.lineTo(x + Math.cos(a) * len + Math.cos(a - 1.1) * len * 0.6, y + Math.sin(a) * len + Math.sin(a - 1.1) * len * 0.6); ink.stroke();
      } else { // a chip of light
        ink.fillStyle = PALE;
        ink.beginPath(); ink.moveTo(x, y); ink.lineTo(x + len * 0.7, y + len * 0.2); ink.lineTo(x + len * 0.3, y + len * 0.6); ink.closePath(); ink.fill();
      }
    });
  }
}

function snow(ink, gate, r) {
  gate.fillStyle = '#000'; gate.fillRect(0, 0, TILE, TILE);
  ink.globalCompositeOperation = 'lighter'; ink.lineCap = 'round';
  for (let k = 0; k < 22; k++) {
    const x = r() * TILE, y = r() * TILE, len = 14 + r() * 26;
    wrapped(ink, () => { ink.strokeStyle = DARK; ink.lineWidth = 3.2; ink.beginPath(); ink.moveTo(x, y); ink.quadraticCurveTo(x + len * 0.5, y + 6, x + len, y + 1); ink.stroke(); });
  }
}

function water(ink, gate, r) {
  gate.fillStyle = '#000'; gate.fillRect(0, 0, TILE, TILE);
  ink.globalCompositeOperation = 'lighter'; ink.lineCap = 'round';
  for (let j = 0; j < 8; j++) for (let i = 0; i < 4; i++) {
    const x = (i + 0.5 + (j % 2) * 0.5) * (TILE / 4) + (r() - 0.5) * 20, y = (j + 0.5) * (TILE / 8);
    wrapped(ink, () => {
      ink.strokeStyle = ACCENT; ink.lineWidth = 4;
      ink.beginPath(); ink.moveTo(x - 30, y); ink.quadraticCurveTo(x - 15, y - 9, x, y); ink.quadraticCurveTo(x + 15, y + 9, x + 30, y); ink.stroke();
    });
  }
}

function fibres(ink, r) {
  // red: fine fibres; green: slow mottling of the pulp
  const img = ink.createImageData(TILE, TILE), d = img.data;
  const blobs = Array.from({ length: 40 }, () => [r() * TILE, r() * TILE, 30 + r() * 70, r() < 0.5 ? -1 : 1]);
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    let m = 0;
    for (const [bx, by, br, s] of blobs) {
      let dx = Math.abs(x - bx), dy = Math.abs(y - by); if (dx > TILE / 2) dx = TILE - dx; if (dy > TILE / 2) dy = TILE - dy;
      const q = (dx * dx + dy * dy) / (br * br); if (q < 1) m += s * (1 - q) * (1 - q);
    }
    const i = (y * TILE + x) * 4;
    d[i] = 128 + (r() - 0.5) * 70; d[i + 1] = Math.max(0, Math.min(255, 128 + m * 60 + (r() - 0.5) * 24)); d[i + 2] = 0; d[i + 3] = 255;
  }
  ink.putImageData(img, 0, 0);
  ink.globalCompositeOperation = 'lighter'; ink.lineCap = 'round';
  for (let k = 0; k < 2600; k++) {
    const x = r() * TILE, y = r() * TILE, a = r() * 6.28, len = 3 + r() * 9, bright = r() < 0.5;
    ink.globalCompositeOperation = bright ? 'lighter' : 'multiply';
    ink.strokeStyle = bright ? 'rgba(110,0,0,0.6)' : 'rgba(130,255,255,0.7)'; ink.lineWidth = 0.9 + r() * 0.8;
    wrapped(ink, () => { ink.beginPath(); ink.moveTo(x, y); ink.quadraticCurveTo(x + Math.cos(a) * len * 0.5 + (r() - 0.5) * 3, y + Math.sin(a) * len * 0.5 + (r() - 0.5) * 3, x + Math.cos(a) * len, y + Math.sin(a) * len); ink.stroke(); });
  }
}

/** The pattern blocks as a mip-mapped texture array: red = dark ink, green = pale ink, blue = accent, alpha = gate. */
export function printAtlas(gl) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
  gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.log2(TILE) + 1, gl.RGBA8, TILE, TILE, LAYERS);
  const blocks = [firs, meadow, rows, dots, rock, snow, water];
  for (let l = 0; l < LAYERS; l++) {
    const a = canvas(TILE, TILE), b = canvas(TILE, TILE);
    const ink = a.getContext('2d', { willReadFrequently: true }), gate = b.getContext('2d', { willReadFrequently: true });
    ink.fillStyle = '#000'; ink.fillRect(0, 0, TILE, TILE);
    const r = rng(1000 + l * 77);
    if (l < blocks.length) blocks[l](ink, gate, r); else fibres(ink, r);
    const px = ink.getImageData(0, 0, TILE, TILE).data, g = gate.getImageData(0, 0, TILE, TILE).data;
    for (let i = 0; i < px.length; i += 4) px[i + 3] = g[i];
    gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, l, TILE, TILE, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  }
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  if (aniso) gl.texParameterf(gl.TEXTURE_2D_ARRAY, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
  return tex;
}

/** What was printed across the flat sheet (streams, village marks): baked distance fields, crisp at any zoom. */
export function printLines(gl, image) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

/** The shape of the sheet, small and blurred by its mip-maps: the soft dark it leaves on the table. */
export function printFootprint(gl, sheet) {
  const [x0, y0, w, h] = sheet.rect, W = 256, H = 256, c = canvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff'; ctx.beginPath();
  // leave a margin so the blur can spread: the footprint texture covers the sheet's rectangle grown by 25 %
  const X = (x) => ((x - x0) / w * 0.8 + 0.1) * W, Y = (y) => (1 - ((y - y0) / h * 0.8 + 0.1)) * H;
  sheet.outline.forEach(([x, y], i) => (i ? ctx.lineTo(X(x), Y(y)) : ctx.moveTo(X(x), Y(y))));
  ctx.closePath(); ctx.fill();
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, c);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}
