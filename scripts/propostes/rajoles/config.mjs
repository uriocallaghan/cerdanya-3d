// Panel layout and painted view
export const TILE = 128, COLS = 16, ROWS = 30;            // whole panel incl. border
export const PX0 = 1, PY0 = 2, PCOLS = 14, PROWS = 27;      // painting area in tiles
export const PW = PCOLS * TILE, PH = PROWS * TILE;          // 1792 x 3456
export const GW = PW / 2, GH = PH / 2;
export const CAM = { lng: 1.885, lat: 42.43, az: 58, pitch: 42, dist: 40, fov: 52, aspect: PW / PH, ex: 1.8, shift: 0.2 };
