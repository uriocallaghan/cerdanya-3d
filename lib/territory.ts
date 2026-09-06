import type { Municipalities } from './catalogue';

/** Normalized Web Mercator, shared by every tile source's geographic mask. */
export function mercator(lng: number, lat: number): [number, number] {
  const sin = Math.sin((lat * Math.PI) / 180);
  return [
    (lng + 180) / 360,
    0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI),
  ];
}
export function territoryPolygons(data: Municipalities) {
  return data.features
    .flatMap((f) =>
      f.geometry.type === 'Polygon'
        ? [f.geometry.coordinates]
        : f.geometry.coordinates,
    )
    .map((polygon) =>
      polygon.map((ring) => ring.map(([lng, lat]) => mercator(lng, lat))),
    );
}
export const TERRITORY_BOUNDS: [number, number, number, number] = [
  1.55, 42.25, 2.19, 42.65,
];
