import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  TS_GROUPS, groupOf, prepareSites, pointDetail, crsKind, emptySiteFilter, filterSites, siteOrder, siteBounds,
} from '../js/tender-sites-data.js';
import { ETYPES, RESTRICTED_COLOR } from '../js/procurement-data.js';

const text = (f) => readFileSync(new URL(`../data/tender_sites/${f}`, import.meta.url), 'utf8');
const SITES = JSON.parse(text('sites.json'));
const POINTS = JSON.parse(text('points.json'));
const META = SITES.meta;
const D = prepareSites(SITES, POINTS);

test('counts reconcile with the bundle summary', () => {
  assert.equal(D.sites.filter((s) => s.located).length, META.located);
  assert.equal(D.sites.filter((s) => !s.located).length, META.approximate);
  assert.equal(D.points.length, META.points);
  assert.equal(META.located + META.approximate + META.not_located, META.projects);
  for (const s of D.sites) assert.equal(s.pts.length, s.located ? s.points : 0, s.project);
  assert.equal(META.points_published_wgs84 + META.points_converted_lo, META.points);
  assert.equal(Object.values(META.confidence).reduce((a, b) => a + b, 0), META.points);

  const rows = text('projects.csv').trim().split(/\r?\n/).slice(1);
  assert.equal(rows.length, META.projects);
  const count = (status) => rows.filter((r) => r.startsWith(`${status},`)).length;
  assert.deepEqual([count('Located from documents'), count('Approximate only'), count('Not located')], [META.located, META.approximate, META.not_located]);
  assert.equal(text('points.csv').trim().split(/\r?\n/).length - 1, META.points);
});

test('every point is in a South African municipality and has a known type', () => {
  const types = new Set(TS_GROUPS.flatMap((g) => g.types));
  assert.equal(types.size, 15);
  for (const p of D.points) {
    assert.ok(types.has(p.type), p.type);
    assert.ok(p.lat > -35 && p.lat < -22 && p.lon > 16 && p.lon < 33, `${p.lat}, ${p.lon}`);
    assert.match(p.municipality_code, /^[A-Z]{2,3}\d{0,3}$/);
  }
  for (const s of D.sites) assert.match(s.municipality_code, /^[A-Z]{2,3}\d{0,3}$/, s.project);
});

test('no private links, folder ids, e-mail addresses or phone numbers are published', () => {
  for (const f of ['sites.json', 'points.json', 'points.csv', 'projects.csv']) {
    const s = text(f);
    assert.doesNotMatch(s, /https?:\/\//i, f);
    assert.doesNotMatch(s, /drive\.google|folder/i, f);
    assert.doesNotMatch(s, /\b1[\w-]{32}\b/, `${f} holds something shaped like a Drive id`);
    assert.doesNotMatch(s, /[\w.+-]+@[\w-]+\.[\w.-]+/, f);
  }
  for (const p of D.points) {
    for (const v of [p.label, p.raw, p.source_file]) {
      assert.doesNotMatch(String(v), /(?:\+27\s?|\b0)[1-8]\d[ -]?\d{3}[ -]?\d{4}\b/, v);
      assert.doesNotMatch(String(v), /\b(?:Mr|Mrs|Ms|Dr|Prof)\.?\s+[A-Z]/, v);
    }
  }
});

test('point types fold into four colours and a hollow group, apart from the award colours', () => {
  assert.equal(groupOf('Borehole'), 'water');
  assert.equal(groupOf('Setting-out point'), 'survey');
  assert.equal(groupOf('Bridge / culvert'), 'linear');
  assert.equal(groupOf('Substation / tower / line'), 'building');
  assert.equal(groupOf('Site meeting point'), 'general');
  assert.equal(groupOf('Something new'), 'general');
  const colours = TS_GROUPS.map((g) => g.color).filter(Boolean);
  assert.equal(colours.length, 4);
  const taken = new Set([...ETYPES.map((e) => e.color), RESTRICTED_COLOR]);
  for (const c of colours) assert.ok(!taken.has(c), c);
});

test('point labels and coordinate sources', () => {
  assert.equal(pointDetail({ type: 'Setting-out point', label: 'Setting-out point: PI57' }), 'PI57');
  assert.equal(pointDetail({ type: 'Borehole', label: 'Borehole' }), '');
  assert.equal(pointDetail({ type: 'Borehole', label: 'Borehole: Borehole' }), '');
  assert.equal(pointDetail({ type: 'Point (unclassified)', label: 'BH 4' }), 'BH 4');
  assert.equal(crsKind('WGS84 (as published)'), 'published');
  assert.equal(crsKind('Hartebeesthoek94 Lo31 (converted)'), 'converted');
  assert.equal(crsKind('Hartebeesthoek94 Lo27 (converted; zone inferred from town, not stated)'), 'inferred');
  assert.equal(D.points.filter((p) => crsKind(p.crs) === 'inferred').length, META.points_zone_inferred);
});

test('project search and order', () => {
  const all = filterSites(D.sites, emptySiteFilter());
  assert.equal(all.length, D.sites.length);
  const water = filterSites(D.sites, { q: '', library: 'Water' });
  assert.ok(water.length > 0 && water.every((s) => s.library === 'Water'));
  const s0 = D.sites.find((s) => s.located);
  assert.ok(filterSites(D.sites, { q: s0.tender_no.toUpperCase(), library: '' }).includes(s0));
  const sorted = [...D.sites].sort(siteOrder);
  assert.ok(sorted.findIndex((s) => !s.located) === META.located);
});

test('bounds cover a project’s points', () => {
  const s = D.sites.filter((x) => x.located).sort((a, b) => b.points - a.points)[0];
  const [[south, west], [north, east]] = siteBounds(s);
  for (const p of s.pts) assert.ok(p.lat >= south && p.lat <= north && p.lon >= west && p.lon <= east);
  const a = D.sites.find((x) => !x.located);
  assert.deepEqual(siteBounds(a), [[a.lat, a.lon], [a.lat, a.lon]]);
});
