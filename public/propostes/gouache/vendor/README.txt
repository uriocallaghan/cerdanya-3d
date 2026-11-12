MapLibre GL JS 5.21.0 (BSD-3-Clause, see LICENSE.txt), copied from node_modules by
scripts/propostes/gouache/vendor.mjs with one change to the terrain fragment shader: fog is multiplied by the
surface alpha (the transparent ground outside the territory is not fogged) and rises early
instead of with the square of the depth, so the far side of the valley goes pale.
