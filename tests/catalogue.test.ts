import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import {
  filterPlaces,
  labelCandidates,
  normalize,
  intersects,
  type Places,
  type Municipalities,
} from '../lib/catalogue.ts';
const places: Places = JSON.parse(
  fs.readFileSync('public/data/places.geojson', 'utf8'),
);
const municipalities: Municipalities = JSON.parse(
  fs.readFileSync('public/data/municipalities.geojson', 'utf8'),
);
test('All 17 Baixa municipalities and 27 historical Alta municipalities have villages', () => {
  assert.equal(
    municipalities.features.filter((m) => m.properties.sector === 'baixa')
      .length,
    17,
  );
  assert.equal(
    municipalities.features.filter((m) => m.properties.sector === 'alta')
      .length,
    27,
  );
  for (const m of municipalities.features)
    assert.ok(
      places.features.some(
        (p) => p.properties.municipalityId === m.properties.id,
      ),
      m.properties.name,
    );
});
test('Every village has a unique ID, valid coordinates, source and correct municipal polygon', () => {
  const ids = new Set<string>();
  for (const p of places.features) {
    assert.ok(!ids.has(p.properties.id));
    ids.add(p.properties.id);
    assert.match(
      p.properties.sourceUrl,
      /^https:\/\/www.openstreetmap.org\/(node|way|relation)\/\d+$/,
    );
    const m = municipalities.features.find(
      (m) => m.properties.id === p.properties.municipalityId,
    );
    assert.ok(m);
    assert.ok(booleanPointInPolygon(p, m), p.properties.name);
    assert.equal(m.properties.sector, p.properties.sector);
    assert.ok(p.geometry.coordinates.every(Number.isFinite));
    if (p.properties.altitude !== null) {
      assert.ok(p.properties.altitude > 500 && p.properties.altitude < 3000);
      assert.ok(p.properties.altitudeSource);
    }
  }
});
test('Every inhabited Idescat compact nucleus can be searched inside its own municipality', () => {
  const official = JSON.parse(
    fs.readFileSync('data/official-nuclei.json', 'utf8'),
  );
  for (const entry of official.filter(
    (e: { level: string; population: number }) =>
      e.level === 'Nucli' && e.population > 0,
  )) {
    const m = municipalities.features.find(
      (m) =>
        (m.properties as Record<string, unknown>).code ===
        entry.municipalityCode,
    );
    assert.ok(m, entry.municipalityCode);
    const matches = filterPlaces(places.features, entry.name, 'baixa');
    assert.ok(
      matches.some((p) => p.properties.municipalityId === m.properties.id),
      entry.name,
    );
  }
});
test('Llívia is Baixa and its villages remain inside its enclave', () => {
  const results = filterPlaces(places.features, 'llivia', 'all');
  assert.ok(results.some((p) => p.properties.name === 'Llívia'));
  assert.ok(results.some((p) => p.properties.name === 'Cereja'));
  assert.ok(results.every((p) => p.properties.sector === 'baixa'));
  assert.equal(filterPlaces(places.features, 'llivia', 'alta').length, 0);
});
test('Statistical zero in a compact nucleus does not remove inhabited Estana', () => {
  assert.ok(
    filterPlaces(places.features, 'estana', 'all').some(
      (p) => p.properties.name === 'Estana',
    ),
  );
  assert.ok(filterPlaces(places.features, 'ventajola', 'all').length > 0);
});
test('Search tolerates accents, apostrophes, French aliases and empty results', () => {
  assert.equal(normalize('  Llívia  '), 'llivia');
  assert.equal(normalize('d’Aravó'), normalize("d'Aravo"));
  assert.ok(
    filterPlaces(places.features, 'Saillagouse', 'alta').some(
      (p) => p.properties.name === 'Sallagosa',
    ),
  );
  assert.ok(
    filterPlaces(places.features, 'Font-Romeu', 'alta').some(
      (p) => p.properties.name === 'Font-romeu',
    ),
  );
  assert.equal(
    filterPlaces(places.features, 'no-existeix-xyz', 'all').length,
    0,
  );
});
test('Administrative compound names do not become fictitious villages', () => {
  assert.ok(
    !places.features.some((p) =>
      [
        'Angostrina i Vilanova de les Escaldes',
        'Font-romeu, Odelló i Vià',
      ].includes(p.properties.name),
    ),
  );
});
test('Selected labels have priority and collision edges are stable', () => {
  const selected = places.features.find((p) => p.properties.name === 'Cereja')!;
  assert.equal(
    labelCandidates(places.features, selected.properties.id)[0],
    selected,
  );
  assert.equal(intersects([0, 0, 100, 20], [90, 10, 120, 30]), true);
  assert.equal(intersects([0, 0, 100, 20], [100, 0, 150, 20]), false);
});

test('Official settlement categories always carry an Idescat source; OSM-only localities remain unclassified', () => {
  for (const { properties: p } of places.features) {
    if (p.statisticalKind) {
      assert.ok(
        ['Nucli de població', 'Entitat singular de població'].includes(
          p.statisticalKind,
        ),
      );
      assert.equal(
        new URL(p.classificationSource!).hostname,
        'www.idescat.cat',
      );
      assert.equal(p.sector, 'baixa');
    } else assert.equal(p.classificationSource, null);
  }
  const ventajola = places.features.find(
    (p) => p.properties.name === 'Ventajola',
  )!;
  assert.equal(
    ventajola.properties.statisticalKind,
    'Entitat singular de població',
  );
});
