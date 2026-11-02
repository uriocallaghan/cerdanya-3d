/** Which photography provider owns a part of the valley. */
export const SOUTH = 1;
export const NORTH = 2;
/** A coarse raster of the territory in normalised Web Mercator, one byte per
 * cell holding the SOUTH/NORTH flags. It answers, for any tile at any zoom,
 * "is this entirely inside, entirely outside, and whose imagery do I need?"
 * without rebuilding the municipal outline for every single tile. */
export type Coverage = {
  size: number;
  bits: Uint8Array;
  x0: number;
  y0: number;
  spanX: number;
  spanY: number;
};
export type TileCoverage = {
  /** Flags of every provider whose area touches the tile. */
  providers: number;
  /** True when the territory covers the whole tile, so no mask is needed. */
  full: boolean;
};
/** Rasterisation only tells us about cell centres, so both answers are taken
 * one cell wider than the tile: never call a tile empty or unmasked unless its
 * neighbourhood agrees. A tile wrongly called "edge" just takes the slow path. */
export function classifyTile(
  coverage: Coverage,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): TileCoverage {
  const { size, bits, spanX, spanY } = coverage;
  const cx0 = Math.floor(((x0 - coverage.x0) / spanX) * size) - 1,
    cx1 = Math.floor(((x1 - coverage.x0) / spanX) * size) + 1,
    cy0 = Math.floor(((y0 - coverage.y0) / spanY) * size) - 1,
    cy1 = Math.floor(((y1 - coverage.y0) / spanY) * size) + 1;
  let providers = 0,
    full = true;
  for (let cy = cy0; cy <= cy1; cy++) {
    const inside = cy >= 0 && cy < size;
    for (let cx = cx0; cx <= cx1; cx++) {
      const value =
        inside && cx >= 0 && cx < size ? bits[cy * size + cx] : 0;
      providers |= value;
      if (value === 0) full = false;
    }
  }
  return { providers, full };
}
