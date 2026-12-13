import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { statSync } from 'node:fs';
import { norm, prepare, combine, countriesFor, searchPlaces, PLACES_URL, SADC_PLACES, sadcPlacesUrl } from '../js/places.js';
import { inSadc } from '../js/search.js';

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

const read = (url) => JSON.parse(readFileSync(new URL(`../${url}`, import.meta.url), 'utf8'));
const cat = read(SADC_PLACES);
const file = (f) => read(sadcPlacesUrl(f));

test('the other SADC states: one file each, OpenStreetMap only, every place inside its state and the index true to the files', () => {
  assert.equal(cat.countries.length, 15);
  assert.ok(!cat.countries.some((c) => c.name === 'South Africa'));
  let total = 0;
  for (const c of cat.countries) {
    const ix = file(`${c.code}.json`);
    assert.equal(ix.country, c.name);
    assert.match(ix.credit, /OpenStreetMap contributors \(ODbL\)/);
    assert.equal(ix.places.length, c.count, c.name);
    assert.equal(statSync(new URL(`../${sadcPlacesUrl(`${c.code}.json`)}`, import.meta.url)).size, c.bytes, c.name);
    for (const [name, lat, lon, kind, ctx] of ix.places) {
      assert.ok(inSadc(lat, lon), `${c.name}: ${name} ${lat} ${lon}`);
      assert.doesNotMatch(name, /\bWard\s*\d+/i);
      assert.ok(ix.kinds[kind] && typeof ix.contexts[ctx] === 'string', name);
    }
    total += c.count;
  }
  assert.ok(total > 60000, String(total));
  // The towns file holds cities and towns only, each context ending in its country.
  const towns = file(cat.towns);
  const names = new Set(cat.countries.map((c) => c.name));
  for (const [name, , , kind, ctx] of towns.places) {
    assert.ok(['city', 'town'].includes(towns.kinds[kind]), name);
    assert.ok(names.has(towns.contexts[ctx].split(', ').at(-1)), `${name}: ${towns.contexts[ctx]}`);
  }
});

test('a search loads the country in view or named, and finds its places from anywhere by name and country', () => {
  const codes = (q, center) => countriesFor(cat, q, center);
  assert.deepEqual(codes('Kitwe, Zambia', null), ['zm']);
  assert.deepEqual(codes('kinshasa drc', null), ['cd']);
  assert.deepEqual(codes('Mbabane, Swaziland', null), ['sz']);
  assert.deepEqual(codes('Hilton', { lat: -29.55, lon: 30.3 }), []);
  assert.ok(codes('Chipata', { lat: -13.6, lon: 32.6 }).includes('zm'));
  const za = prepare(index);
  const towns = prepare(file(cat.towns));
  const zm = prepare(file('zm.json'));
  // From South Africa's view, the towns file alone finds Kitwe, with its country.
  const [k] = searchPlaces(combine([za, towns]), 'Kitwe');
  assert.match(`${k.name} (${k.kind}) ${k.context}`, /^Kitwe \(city\) Kitwe District, Copperbelt Province, Zambia$/);
  // A village needs its country's file; once loaded, it is not listed twice.
  const all = combine([za, towns, zm]);
  assert.equal(all.places.length, za.places.length + towns.places.length + zm.places.length - towns.places.filter((p) => p.context.endsWith('Zambia')).length);
  for (const q of ['Kitwe, Zambia', 'kitwe zambia']) assert.equal(searchPlaces(all, q)[0].name, 'Kitwe', q);
  // South Africa still comes first for its own names.
  assert.match(searchPlaces(all, 'Howick')[0].context, /KwaZulu-Natal$/);
});
