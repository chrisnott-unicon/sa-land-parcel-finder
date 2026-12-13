// Browser test against the live CSG service. Serve the site first:
//   python3 -m http.server 8080
// then: node tests/e2e.cjs [baseUrl] [screenshotDir]
// Base-map tiles are replaced with blank tiles so the test does not depend
// on third-party tile servers.

const { chromium, devices } = require('playwright');
const assert = require('assert/strict');
const fs = require('fs');

const BASE = process.argv[2] || 'http://127.0.0.1:8080/';
// The procurement data is refreshed on a schedule, so expected figures come from its meta.json.
const META = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'data', 'procurement', 'meta.json'), 'utf8'));
// Values flagged as probable capture errors are left out of the totals and the largest awards.
const AWARDS = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'data', 'procurement', 'awards.json'), 'utf8')).features.map((f) => f.properties);
const FLAGGED_VALUE = AWARDS.filter((a) => a.value_check).reduce((s, a) => s + a.award_value, 0);
const TOP_CLEAN = [...AWARDS].filter((a) => !a.value_check).sort((a, b) => b.award_value - a.award_value)[0];
const SITES = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'data', 'tender_sites', 'sites.json'), 'utf8'));
const KZN = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'data', 'kzn', 'index.json'), 'utf8'));
const SA = JSON.parse(fs.readFileSync(require('path').join(__dirname, '..', 'data', 'sa', 'index.json'), 'utf8'));
const group = (n, sep = ' ') => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
const dateText = (iso) => { const [y, m, d] = iso.split('-').map(Number); return `${d} ${'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')[m - 1]} ${y}`; };
const rand = (v) => { const [i, c] = v.toFixed(2).split('.'); return `R ${group(i)},${c}`; };
const SHOTS = process.argv[3] || null;
const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGP49P4lVsQwtCQAwROygWeIL24AAAAASUVORK5CYII=', 'base64'); // plain map-coloured tile
const TILE_HOSTS = /tile\.openstreetmap\.org|server\.arcgisonline\.com|tile\.opentopomap\.org|nominatim\.openstreetmap\.org/;

// A Terrarium elevation tile for a made-up hillside that falls 0,3 m per pixel
// southward, continuous across tiles, so contours do not depend on AWS.
function terrariumTile(z, x, y) {
  const zlib = require('zlib');
  const W = 256, row = 1 + W * 4, raw = Buffer.alloc(row * W);
  for (let j = 0; j < W; j++) {
    raw[j * row] = 0;
    for (let i = 0; i < W; i++) {
      const gy = (y * W + j) / 2 ** (z - 15);
      const v = 1150 - 0.3 * (gy - 4915000) + 32768;
      const o = j * row + 1 + i * 4;
      raw[o] = Math.floor(v / 256); raw[o + 1] = Math.floor(v) % 256; raw[o + 2] = Math.floor((v % 1) * 256); raw[o + 3] = 255;
    }
  }
  return pngOf(W, raw, zlib);
}

// An RGBA PNG from filtered scanlines (a 0 filter byte, then the pixels, per row).
function pngOf(W, raw, zlib) {
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(W, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// A surface water tile where every pixel saw water in 40 % of observations (alpha 102).
function waterTile() {
  const zlib = require('zlib');
  const W = 256, row = 1 + W * 4, raw = Buffer.alloc(row * W);
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) raw.set([153, 0, 102, 102], j * row + 1 + i * 4);
  return pngOf(W, raw, zlib);
}

async function newPage(browser, opts) {
  const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], ...opts, serviceWorkers: 'block' });
  await ctx.route(TILE_HOSTS, (route) => {
    if (route.request().url().includes('nominatim')) return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    return route.fulfill({ status: 200, contentType: 'image/png', body: BLANK_PNG });
  });
  // Elevations are made up, so the test does not depend on the elevation service.
  await ctx.route(/api\.open-meteo\.com/, (route) => {
    const n = new URL(route.request().url()).searchParams.get('latitude').split(',').length;
    return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ elevation: Array.from({ length: n }, (_, i) => 1000 + 40 * Math.sin(i / 10)) }) });
  });
  const WATER_PNG = waterTile();
  await ctx.route(/global-surface-water\/tiles2021\/occurrence/, (route) => route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: WATER_PNG }));
  const tileRequests = [];
  await ctx.route(/elevation-tiles-prod\/terrarium/, (route) => {
    const [z, x, y] = route.request().url().match(/(\d+)\/(\d+)\/(\d+)\.png/).slice(1).map(Number);
    tileRequests.push(`${z}/${x}/${y}`);
    return route.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: terrariumTile(z, x, y) });
  });
  const page = await ctx.newPage();
  page.tileRequests = tileRequests;
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  return { ctx, page, errors };
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
}

async function search(page, text) {
  await page.fill('#search-input', text);
  await page.press('#search-input', 'Enter');
}

async function waitCsgImage(page) {
  await page.waitForFunction(() => [...document.querySelectorAll('.leaflet-pane img')].some((i) => (i.dataset.src || i.src).includes('/export?') && i.complete && i.naturalWidth > 0), null, { timeout: 60000 });
}

(async () => {
  const browser = await chromium.launch();
  const results = [];
  const step = async (name, fn) => {
    const t0 = Date.now();
    try {
      await fn();
      results.push(`ok   ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    } catch (e) {
      results.push(`FAIL ${name}: ${e.message.split('\n')[0]}`);
    }
  };

  // ---------------- desktop
  const d = await newPage(browser, { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await d.page.goto(BASE);

  await step('desktop: CSG service reachable and boundaries drawn', async () => {
    await d.page.waitForSelector('#service-status.ok', { timeout: 60000 });
    await waitCsgImage(d.page);
  });

  await step('search "Erf 648 Hilton" lists both parts of the erf', async () => {
    await search(d.page, 'Erf 648 Hilton');
    await d.page.waitForSelector('#pane-results .result', { timeout: 60000 });
    const titles = await d.page.$$eval('#pane-results .result .t', (els) => els.map((e) => e.textContent));
    assert.ok(titles.includes('Remainder of Erf 648 Hilton'), titles.join(' | '));
    assert.ok(titles.includes('Portion 1 of Erf 648 Hilton'), titles.join(' | '));
  });

  await step('select a result shows the property card with context', async () => {
    await d.page.click('#pane-results .result >> text=Remainder of Erf 648 Hilton');
    await d.page.waitForSelector('#prop-title', { timeout: 60000 });
    assert.equal(await d.page.textContent('#prop-title'), 'Remainder of Erf 648 Hilton');
    await d.page.waitForFunction(() => !document.querySelector('#f-local')?.classList.contains('skeleton'), null, { timeout: 60000 });
    assert.match(await d.page.textContent('#f-local'), /uMngeni/);
    await d.page.waitForFunction(() => !document.querySelector('#servitudes .skeleton'), null, { timeout: 60000 });
    const card = await d.page.textContent('#pane-property');
    assert.match(card, /N0FT01400000064800000/);
    assert.match(card, /4 614,15 m²/);
    // The CSG worked this erf's area out in degrees, 15,4 % too large at Hilton's latitude: noted, not warned about.
    assert.match(card.replace(/\u00a0/g, ' '), /worked out in degrees, so 15,4 % too large/);
    assert.equal(await d.page.locator('#pane-property .warn').count(), 0);
    assert.match(card, /Lo31/);
    await waitCsgImage(d.page);
    await d.page.waitForTimeout(600);
    await shot(d.page, 'desktop-erf');
  });

  await step('the property card reads the surface water on the parcel', async () => {
    await d.page.waitForFunction(() => !document.querySelector('#f-water')?.classList.contains('skeleton'), null, { timeout: 30000 });
    const w = (await d.page.textContent('#f-water')).replace(/\u00a0/g, ' ');
    // Every stub pixel saw water 40 % of the time: all of the parcel, never half the time.
    assert.match(w, /^[\d ]+ m², 100 % of the parcel, in up to about 40 % of observations Source: EC JRC\/Google/, w);
    assert.doesNotMatch(w, /half the time/);
  });

  await step('quick copy puts the property details on the clipboard', async () => {
    const copied = async (label) => {
      await d.page.click('#copy-menu');
      await d.page.locator('#pane-property .menu-list [role="menuitem"]', { hasText: label }).first().click();
      await d.page.waitForTimeout(100);
      return d.page.evaluate(() => navigator.clipboard.readText());
    };
    assert.equal(await copied('SG code'), 'N0FT01400000064800000');
    const sum = await copied('Summary');
    assert.ok(sum.startsWith('Remainder of Erf 648 Hilton\n'), sum.slice(0, 80));
    assert.match(sum, /SG code \(21-digit\): N0FT01400000064800000/);
    assert.match(sum, /Local municipality: uMngeni/);
    assert.match(sum, /Surface water seen 1984–2021: [\d ]+ m², 100 % of the parcel/);
    assert.match(sum, /\nSource: Chief Surveyor-General.*Check against the SG diagram/);
    assert.doesNotMatch(sum, /[\u00a0\u202f]/); // plain spaces paste cleanly everywhere
    const row = (await copied('Spreadsheet row')).split('\n');
    assert.equal(row.length, 2);
    assert.equal(row[0].split('\t').length, row[1].split('\t').length);
    assert.ok(row[1].startsWith('Remainder of Erf 648 Hilton\tN0FT01400000064800000\t'), row[1].slice(0, 80));
    // Numbers go in columns of their own, with the unit in the header, so a spreadsheet can add and sort them.
    const cols = Object.fromEntries(row[0].split('\t').map((k, i) => [k, row[1].split('\t')[i]]));
    assert.match(cols['Area (m²)'], /^\d+,\d{2}$/);
    assert.match(cols['Perimeter (m)'], /^\d+,\d{2}$/);
    assert.match(cols.Latitude, /^-29,\d{6}$/);
    assert.match(cols.Longitude, /^30,\d{6}$/);
    assert.match(cols['Y (Lo31)'], /^-?\d+,\d{2}$/);
    assert.match(cols['X (Lo31)'], /^\d+,\d{2}$/);
    assert.match(cols['E (UTM 36S)'], /^\d+,\d$/);
    assert.match(cols['N (UTM 36S)'], /^\d+,\d$/);
    const yx = (await copied('Boundary Y, X')).split('\n');
    assert.equal(yx[0], 'Corner\tY (Lo31)\tX (Lo31)');
    assert.match(yx[1], /^A\t-?\d+,\d{2}\t\d+,\d{2}$/);
    const sides = (await copied('Sides')).split('\n');
    assert.equal(sides[0], 'Side\tLength (m)\tDirection');
    assert.equal(sides.length, yx.length);
    assert.match(await copied('Link'), /#.*p=N0FT01400000064800000/);
    await d.page.locator('#pane-property dl.facts dt', { hasText: 'Local municipality' }).locator('xpath=following-sibling::dd[1]').locator('.copy-btn').click();
    await d.page.waitForTimeout(100);
    assert.match(await d.page.evaluate(() => navigator.clipboard.readText()), /^uMngeni \(KZN222\)$/);
  });

  await step('SG code search selects the parcel directly', async () => {
    await search(d.page, 'N0FT00000000087800002');
    await d.page.waitForFunction(() => document.querySelector('#prop-title')?.textContent.includes('Portion 2 of the Farm Stocklands and Oatlands No. 878'), null, { timeout: 60000 });
    assert.match(d.page.url(), /p=N0FT00000000087800002/);
  });

  await step('Back and Forward move between parcels, and a pasted link opens its parcel', async () => {
    const title = (x) => d.page.waitForFunction((x) => document.querySelector('#prop-title')?.textContent.startsWith(x), x, { timeout: 60000 });
    await d.page.goBack();
    await title('Remainder of Erf 648 Hilton');
    await d.page.goForward();
    await title('Portion 2 of the Farm Stocklands');
    await d.page.evaluate(() => { location.hash = '#p=N0FT01400000064800000'; });
    await title('Remainder of Erf 648 Hilton');
    assert.match(d.page.url(), /p=N0FT01400000064800000/);
  });

  await step('each card section copies as one block', async () => {
    await d.page.waitForSelector('#servitudes table, #servitudes p.note', { timeout: 30000 });
    const heads = await d.page.locator('#pane-property .section-head .section-title').allTextContents();
    for (const want of ['More details', 'Location', 'Servitudes']) assert.ok(heads.includes(want), JSON.stringify(heads));
    await d.page.click('#pane-property .section-copy[aria-label="Copy section: Location"]');
    await d.page.waitForTimeout(100);
    const loc = await d.page.evaluate(() => navigator.clipboard.readText());
    assert.match(loc, /^Location: Remainder of Erf 648 Hilton\nLatitude, longitude: [−-]29,5\d+; 30,30\d+\n/, JSON.stringify(loc));
    assert.match(loc, /\nLo coordinates: Lo31 Y /, JSON.stringify(loc));
    await d.page.click('#pane-property .section-copy[aria-label="Copy section: Servitudes"]');
    await d.page.waitForTimeout(100);
    assert.match(await d.page.evaluate(() => navigator.clipboard.readText()), /^Servitudes: Remainder of Erf 648 Hilton\n\S/);
    await d.page.click('#pane-property .section-copy[aria-label="Copy section: More details"]');
    await d.page.waitForTimeout(100);
    assert.match(await d.page.evaluate(() => navigator.clipboard.readText()), /\nProvince: KwaZulu-Natal\n/);
  });

  await step('a task switches its layers on and the card gives a site report', async () => {
    await d.page.locator('#site-report summary').click();
    await d.page.locator('#site-report .preset[data-preset="buy"]').click();
    await d.page.waitForSelector('#site-report .rep-rows', { timeout: 30000 });
    await d.page.waitForFunction(() => {
      const r = document.querySelector('#site-report')?.innerText || '';
      return /Nearest school\s+\S/.test(r) && /Audit outcome\s+\S/.test(r) && !/Loading/.test(r);
    }, null, { timeout: 60000 });
    const rep = (await d.page.textContent('#site-report')).replace(/\u00a0/g, ' ');
    assert.match(rep, /Laddsworth Primary School, \d+ m/);
    assert.match(rep, /uMngeni Ward 6/);
    assert.match(rep, /uMngeni \(KZN222\)/);
    assert.match(rep, /Not in Bheka, and where to get it/);
    // Each nearest-facility row cites its layer and a date, never a bare publisher name.
    assert.match(rep, /Public and independent schools \(KwaZulu-Natal\): Q3 2023/);
    assert.match(rep, /Police stations \(KwaZulu-Natal\): Source date not published/);
    const on = await d.page.evaluate(() => ({ kzn: [...window.__slpf.refs[0].state.on], water: window.__slpf.state.water, preset: window.__slpf.state.preset }));
    assert.ok(on.kzn.includes('schools') && on.water && on.preset === 'buy', JSON.stringify(on));
    await d.page.click('#rep-copy');
    await d.page.waitForTimeout(100);
    assert.match(await d.page.evaluate(() => navigator.clipboard.readText()), /^Site report: Check a property before buying or renting\nRemainder of Erf 648 Hilton/);
    await shot(d.page, 'desktop-site-report');
    // SASSA pay points and post offices come from national services that now reach into KZN.
    await d.page.click('#rep-change');
    await d.page.locator('#site-report .preset[data-preset="community"]').click();
    await d.page.waitForFunction(() => {
      const r = document.querySelector('#site-report')?.innerText || '';
      return /Nearest SASSA pay point\s+\S/.test(r) && /Nearest post office\s+\S/.test(r) && !/Loading|Reading/.test(r);
    }, null, { timeout: 60000 });
    const com = (await d.page.textContent('#site-report')).replace(/\u00a0/g, ' ');
    assert.match(com, /Nearest SASSA pay point[^\n]*?[A-Z][^,\n]*, [\d,]+ k?m/);
    assert.match(com, /Nearest post office[^\n]*?[A-Z][^,\n]*, [\d,]+ k?m/);
    assert.doesNotMatch(com, /no source for these in KwaZulu-Natal/);
    const sa = await d.page.evaluate(() => [...window.__slpf.refs[1].state.on]);
    assert.ok(sa.includes('sassa') && sa.includes('post-offices'), JSON.stringify(sa));
    // The task's layers follow the map out of KwaZulu-Natal without a property being tapped.
    assert.ok(!sa.includes('schools'), JSON.stringify(sa));
    await d.page.evaluate(() => { location.hash = '#map=13/-26.2041/28.0473'; });
    await d.page.waitForFunction(() => window.__slpf.refs[1].state.on.has('schools') && window.__slpf.state.presetRegion === 'both', null, { timeout: 30000 });
    await d.page.evaluate(() => { location.hash = '#p=N0FT01400000064800000'; });
    await d.page.waitForFunction(() => document.querySelector('#prop-title')?.textContent.startsWith('Remainder of Erf 648 Hilton'), null, { timeout: 60000 });
    // Back to the usual layers for the steps that follow.
    await d.page.click('#tab-layers');
    await d.page.click('#layers-reset');
    await d.page.click('#tab-property');
    assert.equal(await d.page.evaluate(() => window.__slpf.state.preset), null);
    assert.equal(await d.page.locator('#site-report details.rep-pick').count(), 1);
  });

  await step('farm portion search by division', async () => {
    await search(d.page, 'Portion 23 of farm 878 FT');
    await d.page.waitForFunction(() => document.querySelector('#prop-title')?.textContent.startsWith('Portion 23 of the Farm'), null, { timeout: 60000 });
  });

  await step('name search finds townships and farms', async () => {
    await search(d.page, 'Hilton');
    await d.page.waitForSelector('#pane-results .result-group', { timeout: 60000 });
    const txt = await d.page.textContent('#pane-results');
    assert.match(txt, /Townships/);
    assert.match(txt, /Hilton/);
  });

  await step('map click identifies the parcel under the pointer', async () => {
    await d.page.evaluate(() => { window.__slpf.map.setView([-29.55495, 30.30495], 18, { animate: false }); });
    await d.page.waitForTimeout(300);
    const box = await d.page.locator('#map').boundingBox();
    await d.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await d.page.waitForFunction(() => document.querySelector('#prop-title')?.textContent.includes('Erf 648 Hilton'), null, { timeout: 60000 });
  });

  await step('downloads produce KML, DXF, GeoJSON and CSV', async () => {
    for (const [label, ext] of [['KML', 'kml'], ['DXF', 'dxf'], ['GeoJSON', 'geojson'], ['CSV', 'csv']]) {
      await d.page.click('#export-menu');
      const [dl] = await Promise.all([d.page.waitForEvent('download'), d.page.click(`#pane-property .menu-list button:has-text("${label}")`)]);
      assert.ok(dl.suggestedFilename().endsWith(`.${ext}`), dl.suggestedFilename());
    }
  });

  await step('save, then list in the Saved tab', async () => {
    await d.page.click('#pane-property .actions button:has-text("Save")');
    await d.page.click('#tab-saved');
    assert.match(await d.page.textContent('#pane-saved'), /Erf 648 Hilton/);
  });

  await step('Lo text copied from the property searches back to the same point', async () => {
    const [lo, dec] = await d.page.evaluate(() => {
      const texts = [...document.querySelectorAll('#pane-property *')].filter((e) => !e.children.length).map((e) => e.textContent);
      return [texts.find((s) => /^Lo\d\d Y .+ · X /.test(s)), texts.find((s) => /^[−-]?\d+,\d{6}; \d+,\d{6}$/.test(s))];
    });
    assert.ok(lo && dec, `${lo} | ${dec}`);
    const [lat, lon] = dec.replace('−', '-').split('; ').map((s) => Number(s.replace(',', '.')));
    await d.page.evaluate(() => { window.__slpf.map.setView([-26.2, 28.0], 10, { animate: false }); });
    await search(d.page, lo);
    await d.page.waitForFunction(() => document.querySelector('#tab-results .count')?.textContent === '1', null, { timeout: 10000 });
    const c = await d.page.evaluate(() => window.__slpf.map.getCenter());
    assert.ok(Math.abs(c.lat - lat) < 2e-6 && Math.abs(c.lng - lon) < 2e-6, `${JSON.stringify(c)} vs ${dec} from ${lo}`);
    await d.page.waitForFunction(() => document.querySelector('#prop-title')?.textContent.includes('Erf 648 Hilton'), null, { timeout: 60000 });
  });

  await step('a search with no match clears the Results count', async () => {
    await search(d.page, 'Qqzxv Wwyyk');
    await d.page.waitForFunction(() => /No matching property|did not answer/.test(document.querySelector('#pane-results')?.textContent || ''), null, { timeout: 90000 });
    assert.equal(await d.page.locator('#tab-results .count').count(), 0);
  });

  await step('coordinates and Lo search', async () => {
    await search(d.page, 'Lo31 Y 67360.91 X 3270981.73');
    await d.page.waitForFunction(() => document.querySelector('#prop-title'), null, { timeout: 60000 });
    const c = await d.page.evaluate(() => window.__slpf.map.getCenter());
    assert.ok(Math.abs(c.lat + 29.55495) < 0.002 && Math.abs(c.lng - 30.30495) < 0.002, JSON.stringify(c));
    // The help example lands on a surveyed parcel, not on open ground.
    await d.page.waitForFunction(() => /Erf 648 Hilton/.test(document.querySelector('#prop-title')?.textContent || ''), null, { timeout: 60000 });
  });

  await step('measure tool gives a distance', async () => {
    await d.page.click('#btn-measure');
    const box = await d.page.locator('#map').boundingBox();
    await d.page.mouse.click(box.x + 300, box.y + 300);
    await d.page.mouse.click(box.x + 600, box.y + 300);
    assert.match(await d.page.textContent('#measure-distance'), /Distance: [\d ,]+ m/);
    // A double-click ends the line without adding a zero-length side.
    await d.page.mouse.dblclick(box.x + 600, box.y + 450);
    const labels = await d.page.locator('.measure-label').allTextContents();
    assert.equal(labels.length, 2, labels.join(' | '));
    assert.ok(!labels.some((s) => /^0,00/.test(s)), labels.join(' | '));
    await d.page.click('#measure-copy');
    await d.page.waitForTimeout(100);
    const m = (await d.page.evaluate(() => navigator.clipboard.readText())).split('\n');
    assert.match(m[0], /^Distance: [\d ,]+ m/);
    assert.match(m[1], /^#\tY \(Lo\d\d\)\tX \(Lo\d\d\)$/);
    assert.equal(m.length, 2 + 3);
    await d.page.click('#measure-done');
  });

  await step('Afrikaans interface', async () => {
    await d.page.selectOption('#lang-select', 'af');
    assert.equal(await d.page.textContent('#tab-layers span'), 'Lae');
    assert.equal(await d.page.textContent('#prop-title'), 'Restant van Erf 648 Hilton');
    assert.match(await d.page.textContent('#data-date'), /^(LG nasionale opsomming|$)/);
    const guides = d.page.locator('.footer-links a[data-i18n="footerGuides"]');
    if (await guides.count()) assert.equal(await guides.textContent(), 'Gidse');
    await d.page.selectOption('#lang-select', 'en');
  });

  await step('About page opens and closes', async () => {
    await d.page.click('.footer-links [data-page="about"]');
    assert.match(await d.page.textContent('#page-body'), /not affiliated/);
    await d.page.keyboard.press('Escape');
  });

  await step('layers tab', async () => {
    await d.page.click('#tab-layers');
    await d.page.waitForTimeout(400);
    await shot(d.page, 'desktop-layers');
  });

  await step('surface water layer: tiles load, the footer credits EC JRC/Google', async () => {
    await d.page.check('#water-layer');
    await d.page.waitForSelector('.gsw-layer img.leaflet-tile-loaded', { timeout: 15000 });
    assert.match(await d.page.textContent('footer .credits'), /EC JRC\/Google/);
    await d.page.uncheck('#water-layer');
    await d.page.waitForFunction(() => !document.querySelector('.gsw-layer') && !/JRC/.test(document.querySelector('footer .credits').textContent));
  });

  await step('tenders tab loads the procurement layers', async () => {
    await d.page.evaluate(() => { window.__slpf.map.setView([-29.0, 25.0], 6, { animate: false }); });
    await d.page.click('#tab-tenders');
    await d.page.waitForSelector('#proc-summary', { timeout: 30000 });
    const sum = (await d.page.textContent('#proc-summary')).replace(/\u00a0/g, ' ');
    assert.ok(sum.includes(`${group(META.awards_placed)} awards worth ${rand(Math.round((META.awards_value_placed - FLAGGED_VALUE) * 100) / 100)}`), sum);
    assert.equal(await d.page.textContent('#proc-top .result .t >> nth=0'), TOP_CLEAN.supplier);
    await d.page.waitForSelector('.proc-cluster');
    assert.equal(await d.page.locator('.leaflet-procMuni-pane path').count(), META.municipalities);
    assert.equal((await d.page.textContent('.proc-legend .lg-updated')).replace(/\u00a0/g, ' '), `Data updated ${dateText(META.updated || META.published || META.built)}`);
    assert.ok(await d.page.locator('.proc-rs').count() > 0);
    await d.page.waitForTimeout(500);
    await shot(d.page, 'desktop-tenders');
  });

  await step('procurement filters narrow the awards', async () => {
    await d.page.check('#proc-restricted');
    await d.page.waitForFunction((want) => (document.querySelector('#proc-summary .big')?.textContent || '').startsWith(want),
      `${group(META.awards_to_restricted, '\u00a0')} award`);
    await d.page.uncheck('#proc-restricted');
    await d.page.selectOption('#proc-province', 'KwaZulu-Natal');
    const all = `${group(META.awards_placed, '\u00a0')} awards`;
    await d.page.waitForFunction((want) => !(document.querySelector('#proc-summary .big')?.textContent || '').startsWith(want), all);
    const n = Number((await d.page.textContent('#proc-summary .big')).split(' award')[0].replace(/\D/g, ''));
    assert.ok(n > 0 && n < META.awards_placed, String(n));
    await d.page.click('button:has-text("Clear filters")');
    await d.page.waitForFunction((want) => (document.querySelector('#proc-summary .big')?.textContent || '').startsWith(want), all);
  });

  await step('award popup shows the value and date in SA format', async () => {
    await d.page.click('#proc-top .result >> nth=0');
    await d.page.waitForSelector('.proc-pop', { timeout: 15000 });
    const txt = (await d.page.textContent('.proc-pop')).replace(/\u00a0/g, ' ');
    assert.match(txt, /R \d{1,3}( \d{3})*,\d{2}/);
    assert.match(txt, /\d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 20\d\d/);
    assert.match(txt, /often the client office|Client municipality/);
    await d.page.waitForTimeout(400);
    await shot(d.page, 'desktop-award-popup');
    await d.page.click('.proc-pop .quick-copy .chip-btn:has-text("Details")');
    await d.page.waitForTimeout(100);
    const award = (await d.page.evaluate(() => navigator.clipboard.readText())).replace(/\u00a0/g, ' ');
    assert.ok(award.startsWith('Tender '), award.slice(0, 80));
    assert.match(award, /\nValue: R \d{1,3}( \d{3})*,\d{2}/);
    assert.match(award, /\nSource: .*eTenders/);
    await d.page.keyboard.press('Escape');
  });

  await step('open tenders: list, popup and copied details', async () => {
    await d.page.click('#ot-section summary');
    await d.page.waitForSelector('#ot-list .result', { timeout: 15000 });
    const intro = (await d.page.textContent('#ot-inner')).replace(/\u00a0/g, ' ');
    assert.match(intro, /\d+ construction tenders open for bids on eTenders/);
    await d.page.evaluate(() => { const m = window.__slpf.map; m.closePopup(); m.setView([-29.0, 25.0], 6, { animate: false }); });
    await d.page.click('#ot-list .result >> nth=0');
    await d.page.waitForSelector('.proc-pop .ot-kicker', { timeout: 15000 });
    assert.equal(await d.page.evaluate(() => window.__slpf.map.getZoom()), 11); // town scale, not a spiderfied cluster
    await d.page.waitForTimeout(400);
    await shot(d.page, 'desktop-open-tender');
    await d.page.click('.proc-pop .quick-copy .chip-btn:has-text("Details")');
    await d.page.waitForTimeout(100);
    const txt = (await d.page.evaluate(() => navigator.clipboard.readText())).replace(/\u00a0/g, ' ');
    assert.ok(txt.startsWith('Tender '), txt.slice(0, 80));
    assert.match(txt, /\nCloses: \d{1,2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) 20\d\d, \d\d:\d\d/);
    await d.page.evaluate(() => { window.__slpf.map.closePopup(); });
    await d.page.click('#ot-section summary');
  });

  await step('clicking a municipality opens its figures', async () => {
    // Award points and project sites sit on top of the shading; switch them off so the click lands on the municipality.
    await d.page.uncheck('#proc-layer-awards');
    await d.page.uncheck('#proc-layer-sites');
    await d.page.evaluate(() => { const m = window.__slpf.map; m.closePopup(); m.setView([-29.62, 30.38], 9, { animate: false }); });
    await d.page.waitForTimeout(500);
    const p = await d.page.evaluate(() => window.__slpf.map.latLngToContainerPoint([-29.75, 30.25]));
    const box = await d.page.locator('#map').boundingBox();
    await d.page.mouse.click(box.x + p.x, box.y + p.y);
    await d.page.waitForSelector('#proc-muni-title', { timeout: 10000 });
    const title = await d.page.textContent('#proc-muni-title');
    assert.equal(title, 'Richmond', `selected ${title}`);
    assert.equal(await d.page.locator('#proc-muni-card .bar-chart text.lbl').count(), 3); // one label per financial year
    assert.match(await d.page.getAttribute('#proc-muni-card .bar-chart', 'aria-label'), /2023\/24 R/);
    await d.page.waitForFunction(() => /Capital spending against budget/.test(document.querySelector('#proc-muni-fin')?.textContent || ''), null, { timeout: 15000 });
    const fin = (await d.page.textContent('#proc-muni-fin')).replace(/\u00a0/g, ' ');
    assert.match(fin, /R \d{1,3}( \d{3})*/);
    assert.match(fin, /Municipal Money/);
    await d.page.check('#proc-layer-awards');
    await d.page.check('#proc-layer-sites');
    await d.page.waitForTimeout(500);
    await shot(d.page, 'desktop-municipality');
  });

  await step('restricted register search', async () => {
    await d.page.click('#proc-register summary');
    await d.page.fill('#proc-register-q', 'ALUOGY');
    await d.page.waitForFunction(() => document.querySelectorAll('#proc-register-list li').length === 1);
  });

  await step('project sites: anchors, project list, points and popups', async () => {
    const TS = SITES.meta;
    assert.ok(await d.page.isChecked('#proc-layer-sites'));
    await d.page.evaluate(() => { const m = window.__slpf.map; m.closePopup(); m.setView([-29.0, 25.0], 6, { animate: false }); });
    await d.page.waitForSelector('.ts-cluster');
    await d.page.waitForTimeout(400);
    // Leaflet places every marker absolutely; a marker style that changes that stacks them and pushes them out to sea.
    const adrift = await d.page.evaluate(() => {
      const map = window.__slpf.map;
      const box = map.getContainer().getBoundingClientRect();
      return [...document.querySelectorAll('.leaflet-marker-icon')].filter((el) => {
        const r = el.getBoundingClientRect();
        if (!r.width) return false;
        const at = map.containerPointToLatLng([r.left + r.width / 2 - box.left, r.top + r.height / 2 - box.top]);
        return getComputedStyle(el).position !== 'absolute' || at.lat < -35.3;
      }).map((el) => el.className);
    });
    assert.deepEqual(adrift, []);
    assert.match(await d.page.textContent('.proc-legend'), /Project sites.*Located from its documents.*Approximate/);
    await d.page.click('#ts-section summary');
    await d.page.waitForSelector('#ts-list .result');
    const intro = (await d.page.textContent('#ts-inner')).replace(/\u00a0/g, ' ');
    assert.ok(intro.includes(`${group(TS.located)} projects located from coordinates in the documents, with ${group(TS.points)} points`), intro.slice(0, 300));
    assert.ok(intro.includes(`Showing ${group(TS.located + TS.approximate)} of ${group(TS.located + TS.approximate)} projects`));

    const big = SITES.features.map((f) => f.properties).filter((p) => p.located).sort((a, b) => b.points - a.points)[0];
    await d.page.fill('#ts-q', big.project);
    await d.page.waitForFunction(() => document.querySelectorAll('#ts-list .result').length >= 1 && document.querySelectorAll('#ts-list .result').length < 5);
    await d.page.locator('#ts-list .result', { hasText: big.project }).first().click();
    await d.page.waitForFunction(() => window.__slpf.map.getZoom() >= 11);
    await d.page.waitForSelector('.ts-pt');
    await d.page.waitForTimeout(600);
    await shot(d.page, 'desktop-project-points');
    await d.page.locator('.ts-pt').first().click();
    await d.page.waitForSelector('.proc-pop');
    const pop = (await d.page.textContent('.proc-pop')).replace(/\u00a0/g, ' ');
    assert.ok(pop.includes(big.project) && pop.includes('As published') && pop.includes('Coordinate system') && pop.includes('Source'), pop);
    assert.doesNotMatch(pop, /drive\.google/);
    await d.page.waitForTimeout(400);
    await shot(d.page, 'desktop-project-point-popup');

    const approx = SITES.features.map((f) => f.properties).find((p) => !p.located);
    await d.page.fill('#ts-q', approx.project);
    await d.page.waitForFunction(() => document.querySelectorAll('#ts-list .result').length >= 1 && document.querySelectorAll('#ts-list .result').length < 5);
    await d.page.locator('#ts-list .result', { hasText: approx.project }).first().click();
    await d.page.waitForFunction(() => (document.querySelector('.proc-pop .pop-kicker')?.textContent || '') === 'Project site, approximate', null, { timeout: 15000 });
    assert.match(await d.page.textContent('.proc-pop'), /the documents give no coordinates/);
    await d.page.fill('#ts-q', '');
    await d.page.evaluate(() => { window.__slpf.map.closePopup(); });
  });

  await step('zoomed in, a click still identifies the parcel under the shading', async () => {
    await d.page.evaluate(() => { window.__slpf.map.setView([-29.55495, 30.30495], 18, { animate: false }); });
    await d.page.waitForTimeout(400);
    const box = await d.page.locator('#map').boundingBox();
    await d.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await d.page.waitForFunction(() => document.querySelector('#prop-title')?.textContent.includes('Erf 648 Hilton'), null, { timeout: 60000 });
  });

  await step('KZN layers: switch on, the card lists the ward, clicks still reach the parcel', async () => {
    await d.page.click('#tab-layers');
    await d.page.waitForSelector('#kzn-layers details.kzn-theme');
    assert.equal(await d.page.locator('#kzn-layers details.kzn-theme').count(), KZN.themes.length);
    assert.match((await d.page.textContent('#kzn-layers')).replace(/\u00a0/g, ' '), new RegExp(`${group(KZN.features)} features in ${KZN.layers.length} layers`));
    // A theme opened earlier (the site report step switched some of these layers on) stays open,
    // so a click on its heading could close it: open it outright.
    const openTheme = (id) => d.page.$eval(`#kzn-layers details[data-theme-id="${id}"]`, (el) => { el.open = true; });
    await openTheme('boundaries');
    await d.page.check('#kzn-wards');
    await d.page.check('#kzn-local-municipalities');
    await openTheme('roads');
    await d.page.check('#kzn-roads');
    await d.page.waitForSelector('#kzn-layers .kzn-classes');
    await openTheme('education');
    await d.page.check('#kzn-schools');
    await d.page.waitForFunction(() => ['wards', 'local-municipalities', 'roads', 'schools'].every((id) => window.__slpf.kzn.state.layers.get(id)?.status === 'ready'), null, { timeout: 60000 });

    const box = await d.page.locator('#map').boundingBox();
    await d.page.evaluate(() => { window.__slpf.map.setView([-29.55495, 30.30495], 18, { animate: false }); });
    await d.page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await d.page.waitForFunction(() => document.querySelector('#prop-title')?.textContent.includes('Erf 648 Hilton'), null, { timeout: 60000 });
    await d.page.waitForSelector('#kzn-here li');
    const here = await d.page.textContent('#kzn-here');
    assert.match(here, /Wards 2026 \(KwaZulu-Natal\): uMngeni Ward 6/);
    assert.match(here, /Local municipalities and metro: uMngeni \(KZN222\)/);
    // The nearest classified road, the N3, is about 500 m away: beyond reach.
    assert.doesNotMatch(here, /Provincial road network/);
    await d.page.locator('#kzn-here button', { hasText: 'uMngeni Ward 6' }).click();
    await d.page.waitForFunction(() => document.querySelector('.proc-pop .pop-kicker')?.textContent === 'Wards 2026 (KwaZulu-Natal)');
    assert.match(await d.page.textContent('.proc-pop'), /Ward ID/);
    await d.page.evaluate(() => { window.__slpf.map.closePopup(); });

    await d.page.evaluate(() => { window.__slpf.map.setView([-29.5503, 30.3010], 16, { animate: false }); });
    await d.page.waitForSelector('.kzn-pt');
    await d.page.waitForTimeout(400);
    await d.page.locator('.kzn-pt').first().click();
    await d.page.waitForFunction(() => document.querySelector('.proc-pop .pop-kicker')?.textContent === 'Public and independent schools (KwaZulu-Natal)');
    await d.page.waitForTimeout(400);
    await shot(d.page, 'desktop-kzn');
    await d.page.evaluate(() => { window.__slpf.map.closePopup(); });

    await d.page.click('#tab-layers');
    await d.page.click('#kzn-layers .actions button');
    assert.equal(await d.page.isChecked('#kzn-wards'), false);
    assert.equal(await d.page.evaluate(() => window.__slpf.kzn.state.on.size), 0);
  });

  await step('My map: add the parcel, draw, profile, export and import again', async () => {
    const os = require('os'), path = require('path');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bheka-e2e-'));
    const count = () => d.page.evaluate(() => window.__slpf.session.state.features.length);
    await d.page.click('#tab-property');
    // Adding keeps the property card open, so several parcels can be collected.
    await d.page.click('#export-menu');
    await d.page.click('#add-to-map');
    assert.equal(await count(), 1);
    await d.page.click('#tab-session');
    await d.page.waitForSelector('#pane-session:not([hidden]) #sess-list');
    assert.match(await d.page.textContent('#sess-list'), /Erf 648 Hilton/);
    const box = await d.page.locator('#map').boundingBox();
    const at = (dx, dy) => [box.x + box.width / 2 + dx, box.y + box.height / 2 + dy];
    await d.page.click('#draw-line');
    for (const [dx, dy] of [[-300, 200], [0, 150], [250, 220]]) await d.page.mouse.click(...at(dx, dy));
    await d.page.click('#draw-finish');
    await d.page.click('#draw-circle');
    // Clear of the tenders legend, which covers the right of the map.
    await d.page.mouse.click(...at(100, -200));
    await d.page.mouse.click(...at(160, -200));
    await d.page.click('#draw-point');
    await d.page.mouse.click(...at(-350, -250));
    // Clicking the first corner closes a polygon without adding a fifth corner.
    await d.page.click('#draw-polygon');
    for (const [dx, dy] of [[-250, -60], [-120, -60], [-120, 40], [-250, 40], [-250, -60]]) await d.page.mouse.click(...at(dx, dy));
    const drawn = await d.page.evaluate(() => window.__slpf.session.state.features.map((f) => ({ kind: f.kind, color: f.color, radius: f.radius ?? null, ring: f.geometry.type === 'Polygon' ? f.geometry.coordinates[0].length : null })));
    await shot(d.page, 'desktop-my-map-drawn');
    assert.deepEqual(drawn.map((f) => f.kind), ['polygon', 'line', 'circle', 'point', 'polygon'], `drew ${drawn.map((f) => f.kind).join(', ')}`);
    assert.equal(drawn[4].ring, 5, `closed ring of ${drawn[4].ring} points`);
    assert.equal(await d.page.evaluate(() => window.__slpf.session.drawing), false);
    assert.match((await d.page.textContent('#sess-totals')).replace(/\u00a0/g, ' '), /^5 features · paths [\d ,]+ (m|km) · areas [\d ,]+ (m²|ha)/);
    await d.page.locator('#sess-list .sess-name').nth(1).click();
    await d.page.click('#sess-profile-btn');
    await d.page.waitForSelector('svg.profile');
    await shot(d.page, 'desktop-my-map');
    const files = [];
    for (const fmt of ['kml', 'geojson', 'gpx', 'dxf', 'csv']) {
      const [dl] = await Promise.all([d.page.waitForEvent('download'), d.page.click(`[data-format="${fmt}"]`)]);
      assert.match(dl.suggestedFilename(), new RegExp(`^bheka-my-map-\\d{4}-\\d{2}-\\d{2}\\.${fmt}$`));
      const file = path.join(tmp, `my-map.${fmt}`);
      await dl.saveAs(file);
      files.push(file);
    }
    assert.match(fs.readFileSync(files[3], 'utf8'), /AC1009[\s\S]*CIRCLE[\s\S]*EOF/);
    // Untitled features go out under the numbered names the list shows.
    // The copied parcel has its own name; the drawn polygon is the second polygon, with four corners.
    const csv = fs.readFileSync(files[4], 'utf8');
    assert.match(csv, /\r\nRemainder of Erf 648 Hilton,polygon,[\s\S]*\r\nPath 1,line,1,1,[\s\S]*\r\nCircle 1,circle r=[\s\S]*\r\nPlacemark 1,point,[\s\S]*\r\nPolygon 2,polygon,1,4,/);
    assert.doesNotMatch(csv, /\r\nPolygon 2,polygon,1,5,/);
    await d.page.setInputFiles('#sess-file', files.slice(0, 3));
    await d.page.waitForFunction(() => window.__slpf.session.state.features.length === 20, null, { timeout: 10000 });
    assert.match(await d.page.textContent('#toast'), /^Added 5 features from my-map\.kml\.\nAdded 5 features from my-map\.geojson\.\nAdded 5 features from my-map\.gpx\.$/);
    // KML and GeoJSON bring back each feature's kind, colour and circle radius.
    const back = await d.page.evaluate(() => window.__slpf.session.state.features.map((f) => [f.kind, f.color, f.radius ?? null]));
    const want = drawn.map((f) => [f.kind, f.color, f.radius]);
    assert.deepEqual(back.slice(5, 10), want, 'KML round trip');
    assert.deepEqual(back.slice(10, 15), want, 'GeoJSON round trip');
    d.page.once('dialog', (dlg) => dlg.accept());
    await d.page.click('#sess-clear');
    assert.equal(await count(), 0);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  await step('Quick project: area from the parcel, 5 m contours, parcels and a clipped export', async () => {
    const os = require('os'), path = require('path');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bheka-e2e-'));
    const toastText = () => d.page.textContent('#toast');
    await d.page.click('#tab-property');
    await d.page.click('#export-menu');
    await d.page.click('#project-from-parcel');
    await d.page.waitForSelector('#pane-session:not([hidden]) #proj-facts');
    assert.match((await d.page.textContent('#proj-facts')).replace(/\u00a0/g, ' '), /Area[\d ,]+m²Across[\d ,]+mLo zoneLo31/);
    // A placemark outside the area is left out of the export; a path across it is cut.
    const box = await d.page.locator('#map').boundingBox();
    await d.page.evaluate(() => { const S = window.__slpf.session; const c = window.__slpf.session.project.ring; S.addPoint(c[0][1] + 0.01, c[0][0] + 0.01, 'Far away'); });
    await d.page.evaluate(() => { const r = window.__slpf.session.project.state.info.bbox; const mid = (r[1] + r[3]) / 2; window.__slpf.session.addMeasured([{ lat: mid, lng: r[0] - 0.001 }, { lat: mid, lng: r[2] + 0.001 }], false); });
    await d.page.selectOption('#contour-interval', '5');
    await d.page.click('#contour-run');
    await d.page.waitForFunction(() => /contours every 5 m/.test(document.querySelector('#contour-status')?.textContent || ''), null, { timeout: 30000 });
    const status = (await d.page.textContent('#contour-status')).replace(/\u00a0/g, ' ');
    assert.match(status, /^\d+ contours every 5 m, index contour every 25 m\. Heights [\d ]+ m to [\d ]+ m\. Grid 4,\d\d m from SRTM 30 m via Terrain Tiles, zoom 15\.$/);
    assert.ok(d.page.tileRequests.length >= 1 && d.page.tileRequests.length <= 40, `${d.page.tileRequests.length} tiles`);
    assert.ok(d.page.tileRequests.every((k) => k.startsWith('15/')));
    // A second interval reuses the tiles already loaded.
    const before = d.page.tileRequests.length;
    await d.page.selectOption('#contour-interval', '2');
    await d.page.click('#contour-run');
    await d.page.waitForFunction(() => /contours every 2 m/.test(document.querySelector('#contour-status')?.textContent || ''), null, { timeout: 30000 });
    assert.equal(d.page.tileRequests.length, before);
    await d.page.click('#project-parcels');
    await d.page.waitForFunction(() => { const s = document.querySelector('#parcel-status')?.textContent || ''; return s && !/Loading/.test(s); }, null, { timeout: 60000 });
    assert.match(await d.page.textContent('#parcel-status'), /One parcel|\d+ parcels/);
    await shot(d.page, 'desktop-project');
    const file = {};
    for (const fmt of ['kml', 'dxf', 'geojson']) {
      const [dl] = await Promise.all([d.page.waitForEvent('download'), d.page.click(`[data-format="${fmt}"]`)]);
      assert.match(dl.suggestedFilename(), new RegExp(`^bheka-project-\\d{4}-\\d{2}-\\d{2}\\.${fmt}$`));
      file[fmt] = path.join(tmp, `project.${fmt}`);
      await dl.saveAs(file[fmt]);
    }
    assert.match(await toastText(), /Exported the project as GeoJSON, with 1 of your shapes cut to the area\./);
    const kml = fs.readFileSync(file.kml, 'utf8');
    assert.ok(kml.includes('<name>Project area</name>') && kml.includes('<name>Contours (2 m)</name>') && kml.includes('<name>Parcels</name>'));
    assert.ok(!kml.includes('Far away'));
    const dxf = fs.readFileSync(file.dxf, 'utf8');
    for (const layer of ['PROJECT_AREA', 'CONTOUR_MINOR', 'CONTOUR_MAJOR', 'PARCELS']) assert.ok(dxf.includes(`\n${layer}\r\n`) || dxf.includes(`\n${layer}\n`), layer);
    const gj = JSON.parse(fs.readFileSync(file.geojson, 'utf8'));
    const layers = new Set(gj.features.map((f) => f.properties.layer));
    assert.deepEqual([...layers].sort(), ['contour', 'my_map', 'parcel', 'project_area']);
    // Every exported coordinate lies inside the project area's bounding box.
    const [w, s, e, n] = await d.page.evaluate(() => window.__slpf.session.project.state.info.bbox);
    const coords = JSON.stringify(gj.features.map((f) => f.geometry.coordinates)).match(/-?\d+\.\d+,-?\d+\.\d+/g).map((p) => p.split(',').map(Number));
    assert.ok(coords.every(([x, y]) => x >= w - 1e-6 && x <= e + 1e-6 && y >= s - 1e-6 && y <= n + 1e-6), 'a coordinate lies outside the area');
    // An area under the minimum is refused and the drawing stays open.
    await d.page.click('#project-clear');
    await d.page.click('#project-draw');
    const at = (dx, dy) => [box.x + box.width / 2 + dx, box.y + box.height / 2 + dy];
    for (const [dx, dy] of [[-120, 120], [-110, 120], [-110, 130]]) await d.page.mouse.click(...at(dx, dy));
    await d.page.click('#draw-finish');
    assert.match(await toastText(), /A project area must be at least 0,1 ha/);
    assert.equal(await d.page.evaluate(() => window.__slpf.session.state.tool), 'area');
    await d.page.click('#draw-box button:has-text("Cancel")');
    assert.equal(await d.page.evaluate(() => window.__slpf.session.state.tool), null);
    // Clearing My map closes the project too, and then there is nothing to warn about on leaving.
    await d.page.click('#tab-property');
    await d.page.click('#export-menu');
    await d.page.click('#project-from-parcel');
    await d.page.waitForSelector('#pane-session:not([hidden]) #proj-facts');
    let asked = '';
    d.page.once('dialog', (dlg) => { asked = dlg.message(); dlg.accept(); });
    await d.page.click('#sess-clear');
    assert.match(asked, /close the project/);
    assert.deepEqual(await d.page.evaluate(() => [window.__slpf.session.project.active, window.__slpf.session.unsaved]), [false, false]);
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  await step('other provinces and SADC: layers load by view, the card lists a Johannesburg ward and Botswana', async () => {
    // A tiled layer: its level, cell size and the files the view wants; a point layer: its parts.
    const refState = (set, id) => d.page.evaluate(([s, l]) => {
      const L = window.__slpf.refs.find((r) => r.id === s).state.layers.get(l);
      if (!L) return null;
      if (!L.files) return { status: L.status, parts: [...L.parts.keys()].sort() };
      const level = L.levels.find((lv) => lv.id === L.level);
      return { status: L.status, level: L.level, grid: level?.grid, want: [...L.want].sort(), drawn: [...L.files.values()].filter((F) => F.layer && L.group.hasLayer(F.layer)).length };
    }, [set, id]);
    // [west, south] of each wanted cell.
    const corners = (r) => r.want.map((k) => k.split('/')[1].split('_').map((n) => Number(n) * r.grid));
    await d.page.evaluate(() => { window.__slpf.map.setView([-26.2041, 28.0473], 8, { animate: false }); });
    await d.page.click('#tab-layers');
    await d.page.waitForSelector('#sa-layers details.kzn-theme');
    await d.page.waitForSelector('#sadc-layers details.kzn-theme');
    assert.equal(await d.page.locator('#sa-layers details.kzn-theme').count(), SA.themes.length);
    assert.match((await d.page.textContent('#sa-layers')).replace(/\u00a0/g, ' '), new RegExp(`${group(SA.features)} features in ${SA.layers.length} layers`));
    assert.match(await d.page.textContent('#sa-layers'), /stop at the KwaZulu-Natal border.*cover KwaZulu-Natal too/s);
    // A theme opened earlier (by a task's layers) stays open, so open rather than toggle.
    await d.page.$eval('#sa-layers details[data-theme-id="boundaries"]', (e) => { e.open = true; });
    // Wards wait for zoom 9.
    await d.page.check('#sa-wards');
    await d.page.waitForFunction(() => window.__slpf.refs[1].state.layers.get('wards')?.status === 'zoom');
    assert.match(await d.page.textContent('#sa-layers'), /Zoom in to load/);
    await d.page.check('#sa-local-municipalities');
    await d.page.$eval('#sa-layers details[data-theme-id="roads"]', (e) => { e.open = true; });
    await d.page.check('#sa-main-roads');
    await d.page.waitForSelector('#sa-layers .kzn-classes');
    await d.page.waitForFunction(() => ['local-municipalities', 'main-roads'].every((id) => window.__slpf.refs[1].state.layers.get(id)?.status === 'ready'), null, { timeout: 60000 });
    // Zoomed out, the overview of the provinces in view only: nothing from the Western or Eastern Cape.
    const munis = await refState('sa', 'local-municipalities');
    assert.equal(munis.level, 'a');
    assert.ok(munis.want.includes('a/gt') && !munis.want.includes('a/wc') && !munis.want.includes('a/ec'), munis.want.join());
    assert.equal(munis.drawn, munis.want.length);

    await d.page.evaluate(() => { window.__slpf.map.setView([-26.2041, 28.0473], 15, { animate: false }); });
    await d.page.waitForFunction(() => window.__slpf.refs[1].state.layers.get('wards')?.status === 'ready', null, { timeout: 60000 });
    // Zoomed in, a few full-detail cells around Johannesburg.
    const wards = await refState('sa', 'wards');
    assert.equal(wards.level, 'c');
    assert.ok(wards.want.length >= 1 && wards.want.length <= 6, wards.want.join());
    for (const [x, y] of corners(wards)) assert.ok(x >= 27 && x <= 29 && y >= -27 && y <= -25.5, `${x} ${y}`);
    assert.equal((await refState('sa', 'local-municipalities')).level, 'c');
    // The map corner keeps the basemap and OpenStreetMap credits; the layers' sources are in the footer, each once.
    await d.page.waitForFunction(() => /Wards|Demarcation/.test(document.querySelector('.statusbar .credits').textContent));
    const credit = await d.page.evaluate(() => ({
      map: document.querySelector('.leaflet-control-attribution').textContent,
      foot: document.querySelector('.statusbar .credits').textContent,
    }));
    assert.doesNotMatch(credit.map, /Surveyor|Demarcation|Leaflet/, credit.map);
    assert.match(credit.map, /OpenStreetMap/, credit.map);
    // The footer line keeps the cadastre credit; the others are listed behind Other sources (n).
    assert.match(credit.foot, /^Cadastre: Chief Surveyor-General, DLRRD · Other sources \(\d+\)Layers: /, credit.foot);
    await d.page.click('.statusbar .credits-more');
    assert.ok(await d.page.isVisible('#credits-list'), 'sources list hidden');
    assert.match(await d.page.textContent('#credits-list'), /Municipal Demarcation Board/);
    await d.page.mouse.click(5, 5);
    assert.ok(!(await d.page.isVisible('#credits-list')), 'sources list stays open');
    assert.equal(credit.foot.match(/Municipal Demarcation Board(?! via)/g)?.length, 1, credit.foot);
    await d.page.evaluate(() => { window.__slpf.identifyAt(window.L.latLng(-26.2041, 28.0473)); });
    await d.page.waitForSelector('#sa-here li', { timeout: 60000 });
    const here = await d.page.textContent('#sa-here');
    // The card speaks for the parcel found at the point, so the ward is the one at its centre.
    assert.match(here, /Local and metro municipalities: City of Johannesburg \(JHB\)/, here);
    assert.match(here, /Wards 2026 \(outside KwaZulu-Natal\): City of Johannesburg Ward \d+/, here);
    assert.match(here, /Main roads \(motorway to secondary\): \w/, here);
    // The SADC set has nothing on, so it says nothing.
    assert.equal((await d.page.textContent('#sadc-here')).trim(), '');
    await d.page.locator('#sa-here button', { hasText: 'City of Johannesburg Ward' }).click();
    await d.page.waitForFunction(() => document.querySelector('.proc-pop .pop-kicker')?.textContent === 'Wards 2026 (outside KwaZulu-Natal)');
    assert.match(await d.page.textContent('.proc-pop'), /MDB date\s*4 Nov 2026/);
    await d.page.evaluate(() => { window.__slpf.map.closePopup(); });

    await d.page.click('#tab-layers');
    await d.page.$eval('#sa-layers details[data-theme-id="energy"]', (e) => { e.open = true; });
    await d.page.check('#sa-hv-lines');
    await d.page.$eval('#sa-layers details[data-theme-id="education"]', (e) => { e.open = true; });
    await d.page.check('#sa-schools');
    await d.page.evaluate(() => { window.__slpf.map.setView([-26.19, 28.04], 13, { animate: false }); });
    await d.page.waitForFunction(() => ['hv-lines', 'schools'].every((id) => window.__slpf.refs[1].state.layers.get(id)?.status === 'ready'), null, { timeout: 60000 });
    await d.page.waitForSelector('.kzn-pt, .kzn-cluster');
    await d.page.waitForTimeout(500);
    await shot(d.page, 'desktop-sa');

    await d.page.click('#tab-layers');
    await d.page.$eval('#sadc-layers details[data-theme-id="boundaries"]', (e) => { e.open = true; });
    await d.page.check('#sadc-states');
    await d.page.$eval('#sadc-layers details[data-theme-id="roads"]', (e) => { e.open = true; });
    await d.page.check('#sadc-main-roads');
    await d.page.evaluate(() => { window.__slpf.map.setView([-24.6541, 25.9087], 9, { animate: false }); });
    await d.page.waitForFunction(() => ['states', 'main-roads'].every((id) => window.__slpf.refs[2].state.layers.get(id)?.status === 'ready'), null, { timeout: 60000 });
    // Medium detail around Gaborone, nothing from Tanzania.
    const roads = await refState('sadc', 'main-roads');
    assert.equal(roads.level, 'b');
    for (const [x, y] of corners(roads)) assert.ok(y >= -32 && y <= -16 && x >= 16 && x <= 32, `${x} ${y}`);
    await d.page.evaluate(() => { window.__slpf.identifyAt(window.L.latLng(-24.6541, 25.9087)); });
    await d.page.waitForSelector('#sadc-here li', { timeout: 60000 });
    assert.match(await d.page.textContent('#sadc-here'), /Member states: Botswana/);
    await d.page.waitForTimeout(400);
    await shot(d.page, 'desktop-sadc');

    // Outside South Africa the card names the country, region and district, and drops South Africa's Lo grid.
    // Typed coordinates there open the spot, as in South Africa.
    await search(d.page, '-12.81, 28.21');
    await d.page.waitForFunction(() => /ZMB\.002\.004/.test(document.querySelector('#pane-property dl.facts')?.textContent || ''), null, { timeout: 60000 });
    const card = await d.page.textContent('#pane-property dl.facts');
    assert.match(card, /Country\s*Zambia/);
    assert.match(card, /Province or region\s*Copperbelt \(ZMB\.002\)/);
    assert.match(card, /District\s*Kitwe \(ZMB\.002\.004\)/);
    assert.match(card, /Datum\s*WGS 84/);
    const labels = await d.page.$$eval('#pane-property dl.facts dt', (dts) => dts.map((x) => x.textContent.trim()));
    assert.ok(!labels.includes('Lo coordinates') && !labels.includes('Local municipality'), labels.join(', '));
    await d.page.click('#tab-layers');
    await d.page.click('#sa-layers .actions button');
    await d.page.click('#sadc-layers .actions button');
    assert.deepEqual(await d.page.evaluate(() => window.__slpf.refs.map((r) => r.state.on.size)), [0, 0, 0]);
    await d.page.click('#tab-property');
    // The site report there comes from the SADC layers, with the gaps named for that country.
    await d.page.locator('#site-report summary').click();
    await d.page.locator('#site-report .preset[data-preset="buy"]').click();
    await d.page.waitForFunction(() => {
      const r = document.querySelector('#site-report')?.innerText || '';
      return /Nearest public clinic or hospital\s+\S/.test(r) && !/Loading|Reading/.test(r);
    }, null, { timeout: 60000 });
    const rep = (await d.page.textContent('#site-report')).replace(/\u00a0/g, ' ');
    assert.match(rep, /Country, region and district\s*Zambia · Copperbelt · Kitwe/);
    assert.match(rep, /Nearest public clinic or hospital\s*[A-Z][^,]*, [\d,]+ k?m/);
    assert.match(rep, /land registry in Zambia/);
    assert.doesNotMatch(rep, /Deeds Office|Eskom|municipality’s|KwaZulu-Natal only/);
    await d.page.click('#rep-close');
    assert.equal(await d.page.evaluate(() => window.__slpf.state.preset), null);
  });

  await step('desktop: install button opens the steps for this platform', async () => {
    await d.page.click('#install-btn');
    await d.page.waitForSelector('#page-dialog[open] .install-list');
    assert.equal(await d.page.getAttribute('.install-list li:first-child', 'data-os'), 'linux');
    assert.match(await d.page.getAttribute('.install-list li:first-child', 'class'), /here/);
    await d.page.keyboard.press('Escape');
    const manifest = await d.page.evaluate(async () => (await fetch(document.querySelector('link[rel=manifest]').href)).json());
    assert.equal(manifest.file_handlers[0].action, './');
  });

  await step('desktop: no script errors', async () => {
    const bad = d.errors.filter((e) => !/Failed to load resource/.test(e));
    assert.deepEqual(bad, []);
  });
  await d.ctx.close();

  // ---------------- phone
  const m = await newPage(browser, { ...devices['iPhone 13'] });
  await step('phone: deep link opens the parcel in the bottom sheet', async () => {
    await m.page.goto(`${BASE}#p=N0FT01400000064800000`);
    await m.page.waitForFunction(() => document.querySelector('#prop-title')?.textContent === 'Remainder of Erf 648 Hilton', null, { timeout: 60000 });
    assert.equal(await m.page.getAttribute('#panel', 'data-state'), 'half');
    await waitCsgImage(m.page);
    await m.page.waitForTimeout(800);
    await shot(m.page, 'phone-erf');
  });
  await step('phone: sheet expands to full', async () => {
    await m.page.click('#sheet-handle');
    assert.equal(await m.page.getAttribute('#panel', 'data-state'), 'full');
    await m.page.waitForTimeout(400);
    await shot(m.page, 'phone-full');
  });
  await step('phone: no horizontal overflow', async () => {
    const over = await m.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 0, `overflow ${over}px`);
  });
  await step('phone: dark mode', async () => {
    await m.page.click('#sheet-handle');
    await m.page.click('#theme-btn');
    await m.page.waitForTimeout(500);
    await shot(m.page, 'phone-dark');
  });
  await step('phone: tenders tab fits the screen', async () => {
    await m.page.click('#theme-btn');
    await m.page.click('#tab-tenders');
    await m.page.waitForSelector('#proc-summary', { timeout: 30000 });
    const tabs = await m.page.evaluate(() => { const t = document.querySelector('.tabs'); return t.scrollWidth - t.clientWidth; });
    assert.ok(tabs <= 0, `tab bar overflows by ${tabs}px`);
    const over = await m.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(over <= 0, `overflow ${over}px`);
    await m.page.waitForTimeout(600);
    await shot(m.page, 'phone-tenders');
  });
  await step('phone: isiZulu tabs scroll, with an arrow to show there are more', async () => {
    await m.page.selectOption('#lang-select', 'zu');
    await m.page.waitForSelector('.tabbar.more-next .tab-more.next', { state: 'visible' });
    await m.page.click('.tab-more.next');
    await m.page.waitForFunction(() => document.querySelector('.tabs').scrollLeft > 0);
    await m.page.waitForSelector('.tabbar.more-prev .tab-more.prev', { state: 'visible' });
    await m.page.click('#tab-help');
    const inView = await m.page.evaluate(() => { const t = document.querySelector('.tabs').getBoundingClientRect(), h = document.querySelector('#tab-help').getBoundingClientRect(); return h.left >= t.left - 1 && h.right <= t.right + 1; });
    assert.ok(inView, 'Help tab not scrolled into view');
    await shot(m.page, 'phone-zu-tabs');
    await m.page.selectOption('#lang-select', 'en');
    await m.page.click('#tab-property');
  });
  await step('phone: install steps for iPhone, and the My map shortcut', async () => {
    assert.equal(await m.page.isVisible('#install-btn'), true);
    await m.page.click('#install-btn');
    await m.page.waitForSelector('#page-dialog[open] .install-list');
    assert.equal(await m.page.getAttribute('.install-list li:first-child', 'data-os'), 'ios');
    assert.match(await m.page.textContent('.install-list li:first-child'), /Add to Home Screen/);
    await shot(m.page, 'phone-install');
    await m.page.keyboard.press('Escape');
    await m.page.goto(`${BASE}#tab=session`);
    await m.page.reload();
    await m.page.waitForSelector('#pane-session:not([hidden]) #project summary', { timeout: 30000 });
  });
  await step('phone: no script errors', async () => {
    const bad = m.errors.filter((e) => !/Failed to load resource/.test(e));
    assert.deepEqual(bad, []);
  });
  await m.ctx.close();

  // ---------------- tablet
  const tb = await newPage(browser, { ...devices['iPad (gen 7)'] });
  await step('tablet portrait renders the search and map', async () => {
    await tb.page.goto(`${BASE}#map=16/-29.55495/30.30495`);
    await waitCsgImage(tb.page);
    await tb.page.waitForTimeout(500);
    await shot(tb.page, 'tablet');
  });
  await tb.ctx.close();

  await browser.close();
  console.log(results.join('\n'));
  if (results.some((r) => r.startsWith('FAIL'))) process.exit(1);
})();
