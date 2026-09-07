import type {
  Feature,
  FeatureCollection,
  Point,
  Polygon,
  MultiPolygon,
} from 'geojson';
export type Sector = 'alta' | 'baixa';
export type PlaceProperties = {
  id: string;
  name: string;
  aliases: string[];
  municipality: string;
  municipalityId: string;
  sector: Sector;
  kind: string;
  statisticalKind: string | null;
  classificationSource: string | null;
  altitude: number | null;
  altitudeSource: string | null;
  sourceUrl: string;
  priority: number;
  description?: string;
};
export type Place = Feature<Point, PlaceProperties>;
export type Places = FeatureCollection<Point, PlaceProperties>;
export type Municipality = Feature<
  Polygon | MultiPolygon,
  {
    id: string;
    name: string;
    officialName: string;
    sector: Sector;
    sourceUrl: string;
  }
>;
export type Municipalities = FeatureCollection<
  Polygon | MultiPolygon,
  Municipality['properties']
>;
export const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’'·-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
/** Normalising a name costs four passes over the string. Every locality is
 * searched on every keystroke, so the searchable text is folded just once. */
const haystacks = new WeakMap<Place, string>();
const haystack = (place: Place) => {
  let text = haystacks.get(place);
  if (text === undefined) {
    text = normalize(
      [
        place.properties.name,
        place.properties.municipality,
        ...place.properties.aliases,
      ].join(' '),
    );
    haystacks.set(place, text);
  }
  return text;
};
/** One reusable collator; building one per comparison dominates a sort. */
export const collator = new Intl.Collator('ca');
export function filterPlaces(
  places: Place[],
  query: string,
  sector: Sector | 'all',
) {
  const q = normalize(query);
  if (!q)
    return sector === 'all'
      ? places
      : places.filter((p) => p.properties.sector === sector);
  return places.filter(
    (p) =>
      (sector === 'all' || p.properties.sector === sector) &&
      haystack(p).includes(q),
  );
}
export function labelCandidates(places: Place[], selected: string | null) {
  return [...places].sort(
    (a, b) =>
      Number(b.properties.id === selected) -
        Number(a.properties.id === selected) ||
      b.properties.priority - a.properties.priority ||
      collator.compare(a.properties.name, b.properties.name),
  );
}
export function intersects(a: number[], b: number[]) {
  return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
}
export const sectorName = (sector: Sector) =>
  sector === 'alta' ? 'Alta Cerdanya' : 'Baixa Cerdanya';
