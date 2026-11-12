// Layout of the leaf and the miniature's viewpoint.
export const LEAF = { W: 1800, H: 2700 };
export const MINI = { x: 214, y: 214, w: 1290, h: 1420, band: 30, arch: 150 };
export const MINI_OPTS = {
  MW: MINI.w - MINI.band * 2,
  MH: MINI.h - MINI.band * 2,
  view: { beta: -0.42, kv: 1.15, kvNear: 0.95, curve: -0.0012, ex: 2.0, exNear: 1.3, exFar: 5.0, fmin: -330, fmax: 480, Y0: 990, X0: 615, cx: 736, cy: 515, s: 1.5, hbase: 1100 },
  sun: [235, 215, 56],
  clouds: [{ x: 860, y: 540, w: 380, h: 360 }, { x: 420, y: 560, w: 240, h: 210 }, { x: 1140, y: 560, w: 190, h: 180 }],
};
