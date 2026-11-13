// Veneer species used by the panel. Index order is shared with the bake (1..16) and the shaders.
// [name, light colour, dark (latewood) colour, ring spacing (texels), ring contrast, figure, figure strength]
// figure: 0 plain · 1 fiddleback · 2 burl · 3 ribbon · 4 flowing · 5 cathedral · 6 bird's-eye
export const SPECIES = [
  ['none', '#000000', '#000000', 6, 0, 0, 0],
  ['meadowSun', '#cad470', '#a1ae4c', 7, 0.34, 1, 0.55], // green-dyed sycamore, sunny side
  ['meadowShade', '#8db55f', '#678c45', 6.5, 0.34, 1, 0.5], // green-dyed sycamore, shady side
  ['alpSun', '#bcc07a', '#959a55', 8, 0.32, 5, 0.4], // olive ash, high pasture
  ['alpShade', '#8e9f70', '#6c7d55', 8, 0.32, 5, 0.4],
  ['hay', '#e8c574', '#cc9e47', 5, 0.32, 3, 0.45], // satinwood
  ['pear', '#e2b593', '#c79574', 9, 0.2, 0, 0.0], // pear
  ['cherry', '#c98a5c', '#a3633f', 7, 0.42, 5, 0.3], // cherry
  ['lime', '#cad77c', '#a7b85b', 6, 0.3, 1, 0.45], // lime-dyed sycamore
  ['poplarSun', '#629f60', '#3a704a', 8, 0.3, 2, 0.6], // green-dyed poplar burl
  ['poplarShade', '#386f58', '#224a3d', 8, 0.3, 2, 0.6],
  ['walnut', '#7c5638', '#4c3221', 6, 0.5, 5, 0.45],
  ['rockSun', '#c4bdae', '#9f978b', 6, 0.25, 1, 0.8], // grey-stained maple (harewood)
  ['rockShade', '#a5a7b3', '#80838f', 6, 0.25, 1, 0.8],
  ['snow', '#f6f1e4', '#e3dccb', 9, 0.12, 0, 0.0], // holly
  ['water', '#7eb0d2', '#5689b6', 4, 0.42, 4, 0.5], // blue-dyed sycamore
  ['lake', '#6599c8', '#41719f', 4, 0.42, 4, 0.6],
  ['skyA', '#f3cf82', '#dcaa58', 5, 0.32, 3, 0.45], // satinwood rays
  ['skyB', '#f8e6b6', '#ecd093', 6, 0.25, 1, 0.4], // pale sycamore rays
  ['sun', '#f7c048', '#d98a22', 5, 0.35, 2, 0.6], // amboyna-like burl
  ['cloud', '#fbf6ea', '#ebe2d0', 9, 0.15, 1, 0.25], // pale ash / holly
  ['cloudShade', '#d9d3e2', '#bfb7cd', 8, 0.2, 1, 0.3], // lilac-dyed
  ['crossband', '#9a6640', '#6a4126', 4, 0.5, 5, 0.35], // walnut crossbanding
  ['holly', '#f4eedf', '#e2d8c3', 10, 0.1, 0, 0.0],
  ['ebony', '#2e2420', '#1a1411', 3, 0.4, 0, 0.0],
  ['boxwood', '#eed48f', '#d8b56b', 9, 0.18, 0, 0.0],
  ['roof', '#c3573a', '#963a25', 4, 0.35, 0, 0.0], // red-dyed cherry roofs
  ['oak', '#8a6745', '#5f442c', 6, 0.5, 5, 0.3], // workbench
  ['moulding', '#6a4128', '#432818', 5, 0.45, 5, 0.3],
  ['fanA', '#efd194', '#d7b06a', 5, 0.25, 1, 0.5],
  ['fanB', '#dca17c', '#bc7d5a', 5, 0.3, 1, 0.45], // tulipwood
  ['roofShade', '#a54630', '#7b2f1e', 4, 0.35, 0, 0.0],
  ['slate', '#6f7389', '#4f5268', 4, 0.3, 0, 0.0],
  ['fir', '#2f6d50', '#1d4c39', 5, 0.3, 0, 0.0],
  ['firLight', '#4f8f5a', '#33704a', 5, 0.3, 0, 0.0],
  ['tree', '#8db85a', '#6a9643', 5, 0.3, 2, 0.4],
  ['treeLight', '#b2cf6a', '#8fb04f', 5, 0.3, 2, 0.4],
  ['wallShade', '#d9b77a', '#bf9a5c', 9, 0.18, 0, 0.0],
  ['cow', '#9a5f3c', '#74432a', 4, 0.3, 0, 0.0],
  ['tulip', '#d8a184', '#b98063', 6, 0.3, 3, 0.3],
  ['skyBlue', '#bdd5e6', '#97b6cf', 6, 0.28, 1, 0.45], // blue-dyed sycamore rays
  ['mount', '#e8d9a4', '#c9b276', 6, 0.42, 1, 0.8], // figured olive ash, book-matched
];
export const SP = Object.fromEntries(SPECIES.map((s, i) => [s[0], i]));

const hex = (h) => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16) / 255);
const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(+x.toFixed(4)));
export function speciesGLSL() {
  const n = SPECIES.length;
  const v3 = (i) => SPECIES.map((s) => `vec3(${hex(s[i]).map(f).join(',')})`).join(',\n  ');
  const p = SPECIES.map((s) => `vec4(${f(s[3])},${f(s[4])},${f(s[5])},${f(s[6])})`).join(',\n  ');
  const defs = SPECIES.map((s, i) => `#define S_${s[0].toUpperCase()} ${i}`).join('\n');
  return `${defs}
const int NS = ${n};
const vec3 SB[NS] = vec3[NS](
  ${v3(1)});
const vec3 SD[NS] = vec3[NS](
  ${v3(2)});
const vec4 SPRM[NS] = vec4[NS](
  ${p});
`;
}
