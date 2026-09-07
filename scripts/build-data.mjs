import fs from 'node:fs';
import osmToGeoJSON from 'osmtogeojson';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
const low = [
  'Alp',
  'Bellver de Cerdanya',
  'Bolvir',
  'Das',
  'Fontanals de Cerdanya',
  'Ger',
  'Guils de Cerdanya',
  'Isòvol',
  'Lles de Cerdanya',
  'Llívia',
  'Meranges',
  'Montellà i Martinet',
  'Prats i Sansor',
  'Prullans',
  'Puigcerdà',
  'Riu de Cerdanya',
  'Urús',
];
// Historical Cerdanya, including the five municipalities around the Perxa pass.
const high = [
  'Angoustrine-Villeneuve-des-Escaldes',
  'Bolquère',
  'Bourg-Madame',
  'Dorres',
  'Égat',
  'Enveitg',
  'Err',
  'Estavar',
  'Eyne',
  'Font-Romeu-Odeillo-Via',
  'La Cabanasse',
  'La Llagonne',
  'Latour-de-Carol',
  'Llo',
  'Mont-Louis',
  'Nahuja',
  'Osséja',
  'Palau-de-Cerdagne',
  'Planès',
  'Porta',
  'Porté-Puymorens',
  'Saillagouse',
  'Saint-Pierre-dels-Forcats',
  'Sainte-Léocadie',
  'Targasonne',
  'Ur',
  'Valcebollère',
];
const raw = JSON.parse(fs.readFileSync('data/sources/osm-boundaries.json'));
const fr = JSON.parse(fs.readFileSync('data/sources/fr-communes.json'));
const converted = osmToGeoJSON(raw);
const municipalities = converted.features
  .filter(
    (f) =>
      ['Polygon', 'MultiPolygon'].includes(f.geometry.type) &&
      [...low, ...high].includes(f.properties.name),
  )
  .map((f) => {
    const t = f.properties;
    const official = fr.features.find((x) => x.properties.nom === t.name);
    return {
      type: 'Feature',
      id: String(f.id),
      properties: {
        id: String(f.id),
        name: t['name:ca'] || t.name,
        officialName: t.name,
        sector: low.includes(t.name) ? 'baixa' : 'alta',
        code:
          t['ref:INSEE'] ||
          t['ref:ine']?.slice(0, 5) ||
          official?.properties.code,
        source: low.includes(t.name)
          ? 'OpenStreetMap'
          : 'IGN / API Découpage administratif',
        sourceUrl: low.includes(t.name)
          ? `https://www.openstreetmap.org/${f.id}`
          : `https://geo.api.gouv.fr/communes/${official?.properties.code}`,
      },
      geometry: official?.geometry || f.geometry,
    };
  });
const names = {
  'Font-Romeu': 'Font-romeu',
  Odeillo: 'Odelló',
  Via: 'Vià',
  Superbolquère: 'Superbolquera',
  'Pyrénées 2000': 'Pirineus 2000',
  'Sainte-Léocadie': 'Santa Llocaia',
};
const official = JSON.parse(fs.readFileSync('data/official-nuclei.json'));
const places = [
  ...JSON.parse(fs.readFileSync('data/sources/osm-places.json')).elements,
  ...JSON.parse(
    fs.readFileSync('data/sources/extra-places.json'),
  ).elements.filter((p) => p.tags?.name === 'Ventajola' && p.tags.place),
];
const features = [];
for (const p of places) {
  const t = p.tags;
  if (!t?.name) continue;
  const reference = official.find((r) => r.code === t['ref:idescat']);
  const entity = official.find(
    (r) =>
      r.level === 'Entitat singular' &&
      r.code.slice(0, 11) === t['ref:idescat']?.slice(0, 11),
  );
  if (
    ['suburb', 'neighbourhood'].includes(t.place) &&
    !(reference?.population > 0 || entity?.population > 0)
  )
    continue;
  if (
    ['Angoustrine-Villeneuve-des-Escaldes', 'Font-Romeu-Odeillo-Via'].includes(
      t.name,
    )
  )
    continue;
  const c = p.center || p;
  const coordinate = [c.lon, c.lat];
  const m = municipalities.find((f) => booleanPointInPolygon(coordinate, f));
  if (!m) continue;
  if (
    t.abandoned === 'yes' ||
    t['abandoned:place'] ||
    (t.population === '0' && !(entity?.population > 0))
  )
    continue;
  const name = t['name:ca'] || names[t.name] || t.name;
  if (
    features.some(
      (f) =>
        f.properties.name === name &&
        Math.hypot(
          f.geometry.coordinates[0] - c.lon,
          f.geometry.coordinates[1] - c.lat,
        ) < 0.008,
    )
  )
    continue;
  const altitude = Number.parseFloat(t.ele);
  features.push({
    type: 'Feature',
    id: `${p.type}/${p.id}`,
    properties: {
      id: `${p.type}/${p.id}`,
      name,
      aliases: [
        ...new Set(
          [
            t.name,
            t['name:ca'],
            t['name:fr'],
            t['alt_name'],
            t['official_name'],
            m.properties.officialName,
            reference?.name?.replace(/ -Disseminat-$/, ''),
            entity?.name,
          ].filter(Boolean),
        ),
      ],
      municipality: m.properties.name,
      municipalityId: m.id,
      sector: m.properties.sector,
      kind: t.place,
      statisticalKind:
        reference?.level === 'Nucli'
          ? 'Nucli de població'
          : reference?.level === 'Entitat singular' || entity
            ? 'Entitat singular de població'
            : null,
      classificationSource: reference?.sourceUrl || entity?.sourceUrl || null,
      altitude: Number.isFinite(altitude) ? altitude : null,
      altitudeSource: Number.isFinite(altitude) ? 'OpenStreetMap (ele)' : null,
      sourceUrl: `https://www.openstreetmap.org/${p.type}/${p.id}`,
      referenceUrl: reference?.sourceUrl || entity?.sourceUrl || null,
      priority:
        t.place === 'town'
          ? 4
          : [
                'Sallagosa',
                'Llívia',
                'Bellver de Cerdanya',
                'Font-romeu',
              ].includes(name)
            ? 3
            : t.place === 'village'
              ? 2
              : 1,
      description:
        fs.existsSync('data/descriptions.json')
          ? JSON.parse(fs.readFileSync('data/descriptions.json', 'utf8'))[
              `${name}::${m.properties.name}`
            ] || null
          : null,
    },
    geometry: { type: 'Point', coordinates: coordinate },
  });
}
features.sort((a, b) =>
  a.properties.name.localeCompare(b.properties.name, 'ca'),
);
fs.mkdirSync('work', { recursive: true });
const fc = (features) => ({
  type: 'FeatureCollection',
  metadata: {
    retrievedAt: '2026-09-06',
    sources: '/data/sources.json',
    licence:
      'ODbL-1.0 for OSM-derived data; Licence Ouverte 2.0 for French boundaries',
  },
  features,
});
fs.writeFileSync(
  'public/data/municipalities.geojson',
  JSON.stringify(fc(municipalities)),
);
fs.writeFileSync('public/data/places.geojson', JSON.stringify(fc(features)));
fs.writeFileSync(
  'work/catalogue.txt',
  municipalities
    .map(
      (m) =>
        `${m.properties.name} [${m.properties.sector}]\n  ${features
          .filter((p) => p.properties.municipalityId === m.id)
          .map((p) => p.properties.name)
          .join(', ')}`,
    )
    .join('\n'),
);
console.log(
  `${municipalities.length} municipis; ${features.length} localitats`,
);
console.log(
  'Missing municipalities:',
  [...low, ...high].filter(
    (n) => !municipalities.some((m) => m.properties.officialName === n),
  ),
);
console.log(
  'Municipalities with no places:',
  municipalities
    .filter((m) => !features.some((f) => f.properties.municipalityId === m.id))
    .map((m) => m.properties.name),
);
