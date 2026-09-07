import type { Place } from './catalogue';

/** Every catalogued locality carries its curated text inside
 * `public/data/places.geojson`, written there by `scripts/build-data.mjs` from
 * `data/descriptions.json`. Shipping that table to the browser a second time
 * would add ~30 KB of duplicate JavaScript to the first paint, so the client
 * only resolves what the catalogue already delivered. */
export function getPlaceDescription(place: Place | null | undefined): string {
  if (!place?.properties) return '';
  if (place.properties.description) return place.properties.description;
  return `Localitat de ${place.properties.name}, situada al terme municipal de ${place.properties.municipality}, a la comarca de la Cerdanya.`;
}
