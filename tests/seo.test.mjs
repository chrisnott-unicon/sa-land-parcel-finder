import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build, esc, slug, mapLink } from '../tools/seo/build.mjs';
import { GUIDES } from '../tools/seo/guides.mjs';
import { readLayer, REF_SETS } from '../js/refs-data.js';

const SITE = 'https://example.org/bheka/';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bheka-seo-'));
const { pages, urls } = build(dir, SITE);
const read = (rel) => fs.readFileSync(path.join(dir, rel), 'utf8');
const html = new Map(pages.map((p) => [p.loc, fs.readFileSync(p.file, 'utf8')]));
const munis = JSON.parse(fs.readFileSync(new URL('../data/procurement/municipalities.json', import.meta.url), 'utf8')).features;
const readData = (f) => JSON.parse(fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const KZN_CAT = readData('data/kzn/index.json');
const wards = readLayer(readData, REF_SETS[0], KZN_CAT.layers.find((l) => l.id === 'wards'));

test('helpers', () => {
  assert.equal(esc('<a href="x">&\'</a>'), '&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;');
  assert.equal(slug('KwaZulu-Natal'), 'kwazulu-natal');
  assert.equal(slug('Dr Beyers Naudé'), 'dr-beyers-naude');
  assert.equal(slug('Emalahleni (Mp)'), 'emalahleni-mp');
  // Fits the box, within the app's zoom range.
  assert.equal(mapLink([30.2, -29.6, 30.4, -29.5], '../'), '../#map=11/-29.55000/30.30000');
  assert.match(mapLink([16, -35, 33, -22], ''), /^#map=6\//);
  assert.match(mapLink([30.3, -29.5, 30.3, -29.5], ''), /^#map=17\//);
  assert.throws(() => build(dir, 'https://example.org/no-slash'), /end in/);
});

test('a page for every guide, province, municipality and KwaZulu-Natal ward', () => {
  const kzn = munis.filter((m) => /kwazulu/i.test(m.properties.province)).length;
  assert.equal(pages.length, 1 + GUIDES.length + 1 + 9 + munis.length + wards.length);
  assert.equal(new Set(pages.map((p) => p.loc)).size, pages.length);
  assert.equal(pages.filter((p) => /\/kwazulu-natal\/[^/]+\/$/.test(p.loc)).length, kzn);
  assert.equal(pages.filter((p) => /\/ward-\d+\/$/.test(p.loc)).length, wards.length);
});

test('every page has its own title, a description of at most 160 characters and a canonical link', () => {
  const titles = new Set();
  for (const [loc, page] of html) {
    const title = /<title>([^<]+)<\/title>/.exec(page)[1];
    assert.ok(!titles.has(title), `duplicate title ${title}`);
    titles.add(title);
    const desc = /<meta name="description" content="([^"]+)">/.exec(page)[1].replace(/&[a-z#0-9]+;/g, 'x');
    assert.ok(desc.length >= 70 && desc.length <= 160, `${loc}: description is ${desc.length} characters`);
    assert.ok(page.includes(`<link rel="canonical" href="${loc}">`), loc);
    assert.equal((page.match(/<h1>/g) || []).length, 1, loc);
    assert.ok(page.includes(`<meta property="og:image" content="${SITE}icons/og.png">`));
    for (const m of page.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
  }
});

test('internal links and assets resolve to files', () => {
  let n = 0;
  for (const p of pages) {
    for (const m of html.get(p.loc).matchAll(/(?:href|src)="([^"#]*)(?:#[^"]*)?"/g)) {
      const u = m[1].replace(/&amp;/g, '&');
      if (/^(https?:|mailto:)/.test(u) && !u.startsWith(SITE)) continue;
      const target = u.startsWith(SITE) ? path.join(dir, u.slice(SITE.length)) : path.resolve(path.dirname(p.file), u);
      const file = u === '' || u.endsWith('/') ? path.join(target, 'index.html') : target;
      const exists = fs.existsSync(file) || fs.existsSync(path.join(new URL('..', import.meta.url).pathname, path.relative(dir, file)));
      assert.ok(exists, `${p.loc} links to missing ${m[1]}`);
      n++;
    }
  }
  assert.ok(n > 10000);
});

test('sitemap, robots.txt and 404 page', () => {
  const sitemap = read('sitemap.xml');
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  assert.equal(locs.length, urls.length);
  assert.equal(locs[0], SITE);
  assert.ok(sitemap.includes(`<url><loc>${SITE}guides/sg-code/</loc><lastmod>`));
  assert.ok([...sitemap.matchAll(/<lastmod>([^<]+)</g)].every((m) => /^\d{4}-\d{2}-\d{2}$/.test(m[1])));
  assert.equal(read('robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}sitemap.xml\n`);
  const notFound = read('404.html');
  assert.ok(notFound.includes('<meta name="robots" content="noindex">'));
  assert.ok(notFound.includes(`href="${SITE}guides/"`));
});

test('the map page gets its canonical link, structured data and links to the pages', () => {
  const index = read('index.html');
  assert.ok(!index.includes('seo:head') && !index.includes('seo:links'));
  assert.ok(index.includes(`<link rel="canonical" href="${SITE}">`));
  const ld = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(index)[1]);
  assert.deepEqual(ld.map((x) => x['@type']), ['WebSite', 'WebApplication']);
  assert.equal(ld[1].offers.price, '0');
  assert.ok(index.includes('href="guides/"') && index.includes('href="municipalities/"'));
  // Built twice on the same folder is refused rather than doubling the tags.
  assert.throws(() => build(dir, SITE, { root: dir }), /already built/);
});

test('municipality and ward pages carry the data', () => {
  const msunduzi = html.get(`${SITE}municipalities/kwazulu-natal/kzn225-msunduzi/`);
  assert.ok(msunduzi.includes('<h1>Msunduzi (KZN225)</h1>'));
  assert.ok(msunduzi.includes('uMgungundlovu'));
  const nWards = wards.filter((w) => /\(KZN225\)/.test(w.properties.Municipality)).length;
  assert.equal((msunduzi.match(/<li><a href="ward-\d+\/">/g) || []).length, nWards);
  // Wards whose source tag names a neighbour are filed under their MDB municipality.
  assert.ok(html.has(`${SITE}municipalities/kwazulu-natal/kzn292-kwadukuza/ward-1/`));
  assert.ok(html.has(`${SITE}municipalities/kwazulu-natal/kzn293-ndwedwe/ward-1/`));
  assert.ok(html.has(`${SITE}municipalities/kwazulu-natal/kzn285-mthonjaneni/ward-1/`));
  const ward = html.get(`${SITE}municipalities/kwazulu-natal/kzn225-msunduzi/ward-24/`);
  assert.ok(ward.includes('<h1>Msunduzi Ward 24</h1>'));
  assert.match(ward, /#map=1[0-6]\/-29\.\d{5}\/30\.\d{5}/);
});

test('ECD centres are counted on ward pages, never named', () => {
  const ecd = JSON.parse(fs.readFileSync(new URL('../data/kzn/ecd.json', import.meta.url), 'utf8')).features
    .map((f) => f.properties.name).filter((n) => n && n.length > 12 && !/school|church|clinic|hall|community|centre$/i.test(n));
  const wardPages = [...html].filter(([loc]) => /\/ward-\d+\/$/.test(loc)).map(([, page]) => page).join('\n');
  const sample = ecd.filter((_, i) => i % 50 === 0);
  assert.ok(sample.length > 50);
  for (const name of sample) assert.ok(!wardPages.includes(`<li>${esc(name)}`), `ECD centre named: ${name}`);
  assert.ok(wardPages.includes('<dt>ECD centres</dt>'));
});
