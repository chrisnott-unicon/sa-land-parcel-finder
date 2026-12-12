import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { norm, prepare, searchPlaces, PLACES_URL } from '../js/places.js';

const index = JSON.parse(readFileSync(new URL(`../${PLACES_URL}`, import.meta.url), 'utf8'));
const P = prepare(index);
const names = (q, n) => searchPlaces(P, q, n).map((x) => `${x.name} (${x.kind}) ${x.context}`);

test('the place index is OpenStreetMap only, inside South Africa, with no ward names', () => {
  assert.match(index.credit, /OpenStreetMap contributors \(ODbL\)/);
  assert.ok(index.places.length > 7000, String(index.places.length));
  for (const [name, lat, lon, kind, ctx] of index.places) {
    // The mainland, or the Prince Edward Islands (Marion Base).
    assert.ok((lat > -35.2 && lat < -22 && lon > 16.2 && lon < 33.2) || (lat > -47.2 && lat < -46.5 && lon > 37.4 && lon < 38.2), name);
    assert.doesNotMatch(name, /\bWard\s*\d+/i);
    assert.ok(index.kinds[kind] && typeof index.contexts[ctx] === 'string', name);
  }
});

test('names compare without case, accents or apostrophes', () => {
  assert.equal(norm('Môreson'), 'moreson');
  assert.equal(norm("McDougall's Bay"), 'mcdougalls bay');
  assert.equal(norm('  Hout-Bay '), 'hout bay');
});

test('a town comes before a suburb of the same name, and a comma narrows by province', () => {
  assert.match(names('Howick')[0], /^Howick \(town\) uMgungundlovu District Municipality, KwaZulu-Natal$/);
  assert.match(names('soweto')[0], /^Soweto \(city\) City of Johannesburg/);
  const hilton = names('Hilton');
  assert.ok(hilton.length >= 3, hilton.join(' | '));
  assert.deepEqual(names('Hilton, KwaZulu-Natal').map((x) => x.split(' (')[0]), ['Hilton', ...names('Hilton, KwaZulu-Natal').slice(1).map((x) => x.split(' (')[0])]);
  for (const x of names('Hilton, KwaZulu-Natal', 10)) assert.match(x, /KwaZulu-Natal$/);
  for (const x of names('hilton free state', 10)) assert.match(x, /Free State$/);
});

test('the start of a word finds a place, and nothing is found for nonsense', () => {
  assert.ok(names('Bay').some((x) => /^Hout Bay/.test(x)) || names('Hout').some((x) => /^Hout Bay/.test(x)));
  assert.deepEqual(searchPlaces(P, 'zzqqxx'), []);
  assert.deepEqual(searchPlaces(P, ' , '), []);
  assert.equal(searchPlaces(P, 'a', 6).length, 6);
});
