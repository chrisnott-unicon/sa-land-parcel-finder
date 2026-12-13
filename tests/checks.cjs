// Quick browser checks, about two minutes against the live CSG: the area note, links off the globe,
// coordinate and UTM search, multi-polygon farms, suggestions, the share link, keyboard focus,
// My location, print, the CSG being down, offline use (https only, where the service worker runs)
// and phone screens. Args: <base url> [screenshot dir].
const { chromium, devices } = require('playwright');
const assert = require('assert');
const fs = require('fs');

const BASE = process.argv[2] || 'http://127.0.0.1:8080/';
const OUT = process.argv[3] || 'shots-checks';
fs.mkdirSync(OUT, { recursive: true });
const BLANK_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGP49P4lVsQwtCQAwROygWeIL24AAAAASUVORK5CYII=', 'base64');
const TILE_HOSTS = /tile\.openstreetmap\.org|server\.arcgisonline\.com|tile\.opentopomap\.org|nominatim\.openstreetmap\.org/;
const HILTON = '#map=18/-29.55495/30.30495';

let pass = 0, fail = 0;
async function step(name, fn) {
  const t0 = Date.now();
  try { await fn(); pass++; console.log(`ok   ${name} (${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
  catch (e) { fail++; console.log(`FAIL ${name}: ${String(e.message).split('\n').slice(0, 6).join(' | ')}`); }
}

async function context(browser, opts = {}) {
  const ctx = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], serviceWorkers: 'block', ...opts });
  await ctx.route(TILE_HOSTS, (r) => (r.request().url().includes('nominatim')
    ? r.fulfill({ status: 200, contentType: 'application/json', body: '[]' })
    : r.fulfill({ status: 200, contentType: 'image/png', body: BLANK_PNG })));
  return ctx;
}
async function page(ctx, hash = HILTON) {
  const p = await ctx.newPage();
  p.errors = [];
  p.on('pageerror', (e) => p.errors.push(e.message));
  await p.goto(BASE + hash, { waitUntil: 'domcontentloaded' });
  await p.waitForSelector('#search-input');
  return p;
}
async function search(p, q) {
  await p.fill('#search-input', q);
  await p.press('#search-input', 'Enter');
}
const toastText = (p) => p.waitForFunction(() => document.querySelector('#toast')?.textContent.trim() || null, null, { timeout: 20000 }).then((h) => h.jsonValue());
const hashView = (p) => p.evaluate(() => (new URLSearchParams(location.hash.slice(1)).get('map') || '').split('/').map(Number));

(async () => {
  const browser = await chromium.launch();

  await step('Portion 1 Erf 648 Hilton: no area warning; the CSG area is explained as worked out in degrees', async () => {
    const ctx = await context(browser);
    const p = await page(ctx);
    await search(p, 'N0FT01400000064800001');
    await p.waitForSelector('#prop-title', { timeout: 30000 });
    await p.waitForFunction(() => /Portion 1/.test(document.querySelector('#prop-title').textContent), null, { timeout: 30000 });
    assert.equal(await p.locator('#pane-property .warn').count(), 0, 'area warning shown');
    // One area on the card; the CSG's stored figure is explained in All CSG attributes.
    assert.equal(await p.locator('#pane-property dl.facts dt', { hasText: /^Area$/ }).count(), 1);
    const dd = await p.locator('#pane-property tr', { hasText: 'GEOM_AREA' }).locator('.attr-note').textContent();
    assert.match(dd.replace(/\u00a0/g, ' '), /5 968,8\d m².*worked out in degrees, so 15,\d % too large/);
    await p.screenshot({ path: `${OUT}/area-hilton.png` });
    await ctx.close();
  });

  await step('a map link off the globe opens a working map', async () => {
    const ctx = await context(browser);
    const p = await page(ctx, '#map=99/999/-999');
    await p.waitForTimeout(1500);
    const [z, lat, lon] = await hashView(p);
    assert.ok(z >= 5 && z <= 21 && Math.abs(lat) <= 85 && Math.abs(lon) <= 180, `hash ${z}/${lat}/${lon}`);
    assert.ok(lat < -20 && lat > -36 && lon > 15 && lon < 34, `not over South Africa: ${lat} ${lon}`);
    assert.ok(await p.locator('.leaflet-tile-loaded').count() > 0, 'no tiles');
    const p2 = await page(ctx, '#map=12/-29.5/NaN&pt=95,30');
    await p2.waitForTimeout(1000);
    assert.equal(p2.errors.length, 0, p2.errors.join(' '));
    await ctx.close();
  });

  await step('search: London is outside the SADC states; a GPS height is left out; UTM is read', async () => {
    const ctx = await context(browser);
    const p = await page(ctx);
    await search(p, '51.5, -0.12');
    assert.match(await toastText(p), /outside the SADC member states/);
    await p.evaluate(() => { document.querySelector('#toast').textContent = ''; });
    await search(p, '-29.5550, 30.3050, 1100');
    assert.match(await toastText(p), /Read as 29°33′18,00″S 30°18′18,00″E/);
    await p.waitForFunction(() => /^map=18\/-29\.555\d*\/30\.305/.test(location.hash.slice(1)), null, { timeout: 10000 });
    await p.evaluate(() => { document.querySelector('#toast').textContent = ''; });
    await search(p, 'UTM 36S E 254 123 N 6 727 456');
    const msg = await toastText(p);
    assert.match(msg, /Read as 29°33′3\d,\d\d″S 30°27′4\d,\d\d″E/);
    await p.waitForSelector('#pane-results button.result', { state: 'attached' });
    assert.match((await p.locator('#pane-results').textContent()).replace(/\u00a0/g, ' '), /UTM 36S E 254 123,0 · N 6 727 456,0/);
    await ctx.close();
  });

  await step('878 FT lists 44 properties: the farm\'s seven polygons are one row', async () => {
    const ctx = await context(browser);
    const p = await page(ctx);
    await search(p, '878 FT');
    await p.waitForFunction(() => /\d+ found/.test(document.querySelector('#pane-results')?.innerText || ''), null, { timeout: 40000 });
    const txt = (await p.locator('#pane-results').innerText()).replace(/\u00a0/g, ' ');
    assert.match(txt, /44 found/);
    assert.match(txt, /7 parts/);
    await p.locator('#pane-results button.result', { hasText: '7 parts' }).first().click();
    await p.waitForSelector('#prop-title', { timeout: 30000 });
    await p.waitForFunction(() => /separate polygons/.test(document.querySelector('#pane-property').innerText), null, { timeout: 30000 });
    const note = (await p.locator('#pane-property p.note', { hasText: 'separate polygons' }).innerText()).replace(/\u00a0/g, ' ');
    assert.match(note, /as 7 separate polygons with one SG code, 2 554,2879 ha \(25 542 879 m²\) together/);
    await p.screenshot({ path: `${OUT}/farm-878-parts.png` });
    await ctx.close();
  });

  await step('suggestions for "648 Hilton" leave out farm 648 elsewhere', async () => {
    const ctx = await context(browser);
    const p = await page(ctx);
    await p.fill('#search-input', '648 Hilton');
    await p.waitForTimeout(3000);
    const txt = await p.locator('#suggestions').innerText();
    assert.doesNotMatch(txt, /ALBANY|BETHLEHEM|BOSHOF/);
    assert.match(txt, /Erf 648/);
    await p.fill('#search-input', '648 Hil');
    await p.waitForTimeout(3000);
    const t2 = await p.locator('#suggestions').innerText();
    assert.doesNotMatch(t2, /ALBANY/);
    await ctx.close();
  });

  await step('Link copies a clean address; Summary cites it', async () => {
    const ctx = await context(browser);
    const p = await ctx.newPage();
    await p.goto(`${BASE}index.html?fbclid=XYZ&utm_source=test${HILTON}&tab=help&junk=1`, { waitUntil: 'domcontentloaded' });
    await search(p, 'N0FT01400000064800000');
    await p.waitForSelector('#copy-menu');
    await p.click('#copy-menu');
    await p.click('#copy-qcLink');
    await p.waitForTimeout(100);
    const url = await p.evaluate(() => navigator.clipboard.readText());
    assert.match(url, new RegExp(`^${BASE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}#map=\\d+/-29\\.\\d+/30\\.\\d+&p=N0FT01400000064800000$`), url);
    await ctx.close();
  });

  await step('after a map click, focus stays on the map and the arrow and + keys still work', async () => {
    const ctx = await context(browser, { viewport: { width: 1280, height: 800 } });
    const p = await page(ctx);
    const box = await p.locator('#map').boundingBox();
    await p.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2);
    await p.waitForSelector('#prop-title', { timeout: 30000 });
    await p.waitForFunction(() => document.querySelector('#pane-property h2')?.textContent && !/Searching/.test(document.querySelector('#pane-property').innerText), null, { timeout: 30000 });
    assert.ok(await p.evaluate(() => !!document.activeElement.closest('#map')), `focus on ${await p.evaluate(() => document.activeElement.outerHTML.slice(0, 80))}`);
    const before = await hashView(p);
    await p.keyboard.press('ArrowRight');
    await p.waitForTimeout(800);
    await p.keyboard.press('Minus');
    await p.waitForTimeout(800);
    const after = await hashView(p);
    assert.ok(after[2] > before[2], `lon ${before[2]} → ${after[2]}`);
    assert.equal(after[0], before[0] - 1, `zoom ${before[0]} → ${after[0]}`);
    assert.ok((await p.locator('#sr-status').textContent()).length > 0, 'not announced');
    // From the search box, the card still takes focus.
    await search(p, 'N0FT01400000064800000');
    await p.waitForFunction(() => document.activeElement?.id === 'prop-title', null, { timeout: 30000 });
    assert.equal(await p.locator('h1').count(), 1);
    assert.match(await p.locator('h1').textContent(), /Bheka/);
    await ctx.close();
  });

  await step('My location: allowed, then refused', async () => {
    const ctx = await context(browser, { geolocation: { latitude: -29.55495, longitude: 30.30495, accuracy: 12 }, permissions: ['geolocation', 'clipboard-read', 'clipboard-write'] });
    const p = await page(ctx, '#map=8/-29/30');
    await p.click('#btn-locate');
    await p.waitForFunction(() => /^map=18\/-29\.5549\d\/30\.3049\d/.test(location.hash.slice(1)), null, { timeout: 15000 });
    await p.waitForFunction(() => /Erf 648 Hilton/.test(document.querySelector('#prop-title')?.textContent || ''), null, { timeout: 30000 });
    assert.equal(await p.locator('path.leaflet-interactive[stroke="#1a73e8"], .leaflet-overlay-pane path[stroke="#1a73e8"]').count(), 1, 'accuracy circle');
    await p.screenshot({ path: `${OUT}/locate-allowed.png` });
    await ctx.close();
    const ctx2 = await context(browser, { permissions: [] });
    const p2 = await page(ctx2, '#map=8/-29/30');
    await p2.click('#btn-locate');
    await p2.waitForFunction(() => /could not|couldn|not find|failed/i.test(document.querySelector('#toast')?.textContent || ''), null, { timeout: 20000 });
    console.log('     refused:', (await p2.locator('#toast').textContent()).trim());
    await ctx2.close();
  });

  await step('print: the property card and map on A4, controls hidden', async () => {
    const ctx = await context(browser, { viewport: { width: 1280, height: 900 } });
    const p = await page(ctx);
    await search(p, 'N0FT01400000064800000');
    await p.waitForSelector('#copy-menu');
    await p.waitForFunction(() => !document.querySelector('#pane-property .skeleton'), null, { timeout: 30000 });
    await p.emulateMedia({ media: 'print' });
    const hidden = await p.evaluate(() => ['.tabbar', '.map-tools', '#search-form', '.copy-btn', '.leaflet-control-zoom'].map((s) => [s, [...document.querySelectorAll(s)].every((e) => getComputedStyle(e).display === 'none')]));
    for (const [s, ok] of hidden) assert.ok(ok, `${s} shows in print`);
    assert.ok(await p.locator('#pane-property').isVisible(), 'card hidden in print');
    const mapH = await p.evaluate(() => document.querySelector('.map-wrap').getBoundingClientRect().height);
    assert.ok(mapH > 400, `printed map ${mapH.toFixed(0)} px high`);
    await p.screenshot({ path: `${OUT}/print-media.png`, fullPage: true });
    // A real print switches to print media once, at the paper's size.
    await p.emulateMedia({ media: null });
    await p.waitForTimeout(500);
    await p.pdf({ path: `${OUT}/print.pdf`, format: 'A4', printBackground: true });
    const pages = (fs.readFileSync(`${OUT}/print.pdf`, 'latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
    console.log(`     print.pdf: ${pages} page(s), ${(fs.statSync(`${OUT}/print.pdf`).size / 1024).toFixed(0)} kB`);
    assert.ok(pages >= 1 && pages <= 4, `${pages} pages`);
    await ctx.close();
  });

  await step('CSG down: the banner says so, Retry works once it is back', async () => {
    const ctx = await context(browser);
    let down = true;
    await ctx.route(/csggis\.dlrrd\.gov\.za/, (r) => (down ? r.abort('connectionrefused') : r.continue()));
    const p = await page(ctx);
    await p.waitForSelector('#service-banner:not([hidden])', { timeout: 30000 });
    const banner = await p.locator('#service-banner').innerText();
    console.log('     banner:', banner.replace(/\s+/g, ' ').trim());
    await search(p, 'Erf 648 Hilton');
    await p.waitForFunction(() => /could not|not answer|try again|unavailable|down/i.test(document.querySelector('#pane-results')?.innerText || ''), null, { timeout: 60000 });
    console.log('     results:', (await p.locator('#pane-results').innerText()).replace(/\s+/g, ' ').slice(0, 160));
    await p.screenshot({ path: `${OUT}/csg-down.png` });
    const box = await p.locator('#map').boundingBox();
    await p.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2);
    await p.waitForSelector('#pane-property button.btn', { timeout: 60000 });
    down = false;
    await p.locator('#pane-property button.btn', { hasText: /Retry|Try again/ }).click();
    await p.waitForFunction(() => /Erf|Portion|Remainder/.test(document.querySelector('#prop-title')?.textContent || ''), null, { timeout: 60000 });
    await p.waitForSelector('#service-banner', { state: 'hidden', timeout: 30000 });
    await ctx.close();
  });

  await step('Nominatim down: place search answers from Bheka\'s own list and says so', async () => {
    const ctx = await context(browser);
    await ctx.route(/nominatim\.openstreetmap\.org/, (r) => r.abort('connectionrefused'));
    const p = await page(ctx);
    await p.fill('#search-input', 'Pietermaritzburg');
    await p.locator('[role=option]', { hasText: /Search places/ }).click();
    await p.waitForSelector('#pane-results button.result', { timeout: 30000 });
    assert.match(await p.locator('#pane-results button.result').first().innerText(), /^Pietermaritzburg\s+City · uMgungundlovu District Municipality, KwaZulu-Natal$/);
    await p.waitForSelector('#service-banner:not([hidden])', { timeout: 10000 });
    const banner = await p.locator('#service-banner').innerText();
    console.log('     banner:', banner.replace(/\s+/g, ' ').trim());
    assert.match(banner, /own list of towns and suburbs/);
    await p.screenshot({ path: `${OUT}/places-fallback.png` });
    await p.locator('#pane-results button.result').first().click();
    await p.waitForFunction(() => /[#&]map=12\//.test(location.hash), null, { timeout: 10000 });
    const [, lat, lon] = await hashView(p);
    assert.ok(Math.abs(lat + 29.6) < 0.05 && Math.abs(lon - 30.379) < 0.05, `${lat}, ${lon}`);
    // The other SADC states: their towns from anywhere, and a village once its country is named.
    for (const [q, want] of [['Kitwe', /^Kitwe\s+City · Kitwe District, Copperbelt Province, Zambia$/], ['Chichele, Zambia', /^Chichele\s+Village · Ndola District, Copperbelt Province, Zambia$/]]) {
      await p.fill('#search-input', q);
      await p.locator('[role=option]', { hasText: /Search places/ }).click();
      await p.waitForFunction((t) => document.querySelector('#pane-results button.result')?.innerText.startsWith(t), q.split(',')[0], { timeout: 30000 });
      assert.match(await p.locator('#pane-results button.result').first().innerText(), want);
    }
    assert.deepEqual(p.errors, []);
    await ctx.close();
  });

  await step('street tiles down: the map switches to Topographic and says so; Retry goes back', async () => {
    const ctx = await context(browser);
    let down = true;
    await ctx.route(/tile\.openstreetmap\.org/, (r) => (down ? r.fulfill({ status: 503, body: '' }) : r.fulfill({ status: 200, contentType: 'image/png', body: BLANK_PNG })));
    const p = await page(ctx);
    await p.waitForSelector('.basemap-topo', { state: 'attached', timeout: 30000 });
    const banner = await p.locator('#service-banner').innerText();
    console.log('     banner:', banner.replace(/\s+/g, ' ').trim());
    assert.match(banner, /The Streets map is not loading, so Bheka switched to Topographic\./);
    assert.equal(await p.locator('.basemap-streets').count(), 0);
    // The link and the saved setting keep the user's choice.
    assert.doesNotMatch(await p.evaluate(() => location.hash), /[#&]b=/);
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('slpf.v1.set.basemap') || '"streets"')), 'streets');
    await p.click('#tab-layers');
    assert.equal(await p.locator('input[name=basemap][value=topo]').isChecked(), true);
    await p.screenshot({ path: `${OUT}/basemap-fallback.png` });
    down = false;
    await p.click('#service-retry');
    await p.waitForSelector('.basemap-streets', { state: 'attached', timeout: 10000 });
    await p.waitForFunction(() => !/not loading/.test(document.querySelector('#service-banner').innerText), null, { timeout: 10000 });
    assert.deepEqual(p.errors, []);
    await ctx.close();
  });

  await step('missing street tiles at high zoom only: the map stays on Streets', async () => {
    const ctx = await context(browser);
    await ctx.route(/tile\.openstreetmap\.org/, (r) => (Number(r.request().url().match(/\/(\d+)\/\d+\/\d+\.png/)[1]) >= 15 ? r.fulfill({ status: 404, body: '' }) : r.fulfill({ status: 200, contentType: 'image/png', body: BLANK_PNG })));
    const p = await page(ctx);
    await p.waitForTimeout(4000);
    assert.equal(await p.locator('.basemap-streets').count(), 1);
    assert.equal(await p.locator('.basemap-topo').count(), 0);
    assert.doesNotMatch(await p.locator('#service-banner').innerText(), /not loading/);
    await ctx.close();
  });

  await step('Open-Meteo down: a point height comes from the terrain tiles and says so', async () => {
    const ctx = await context(browser);
    await ctx.route(/api\.open-meteo\.com/, (r) => r.abort('connectionrefused'));
    const p = await page(ctx);
    await p.waitForFunction(() => !!window.__slpf?.session, null, { timeout: 15000 });
    await p.evaluate(() => window.__slpf.session.addPoint(-29.55495, 30.30495, 'Erf 648 Hilton'));
    await p.click('#tab-session');
    await p.click('#sess-elev');
    await p.waitForSelector('#sess-elev-fallback', { timeout: 30000 });
    const dd = await p.locator('#sess-detail dt', { hasText: /^Elevation$/ }).locator('xpath=following-sibling::dd[1]').innerText();
    const m = Number(dd.replace(/\s| /g, '').replace(',', '.').replace(/m$/, ''));
    console.log(`     elevation: ${dd}`);
    assert.ok(m > 900 && m < 1300, dd);
    await ctx.close();
  });

  if (BASE.startsWith('https:')) await step('offline: the app shell opens from the service worker and says it is offline', async () => {
    const ctx = await browser.newContext({ serviceWorkers: 'allow' });
    await ctx.route(TILE_HOSTS, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: BLANK_PNG }));
    const p = await ctx.newPage();
    await p.goto(BASE + HILTON, { waitUntil: 'load' });
    await p.waitForFunction(() => navigator.serviceWorker?.controller || navigator.serviceWorker.ready.then(() => true), null, { timeout: 30000 });
    await p.reload({ waitUntil: 'load' });
    await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
    await p.waitForTimeout(2000);
    await ctx.setOffline(true);
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.waitForSelector('#search-input', { timeout: 15000 });
    await p.waitForSelector('#service-banner:not([hidden])', { timeout: 30000 });
    console.log('     banner:', (await p.locator('#service-banner').innerText()).replace(/\s+/g, ' ').trim());
    await p.screenshot({ path: `${OUT}/offline.png` });
    await ctx.setOffline(false);
    await p.waitForSelector('#service-banner', { state: 'hidden', timeout: 30000 });
    await ctx.close();
  });

  for (const name of ['iPhone SE', 'iPhone 13', 'Pixel 7', 'iPad Mini']) {
    await step(`${name}: page fits the screen in every tab; search, card and sheet work`, async () => {
      const { defaultBrowserType, ...dev } = devices[name];
      const ctx = await context(browser, { ...dev, permissions: ['clipboard-read', 'clipboard-write'] });
      const p = await page(ctx);
      // A phone widens its layout to fit anything too wide and then zooms out, so compare with the
      // device's width, not with the page's own.
      const fits = async (where) => {
        const r = await p.evaluate((w) => ({ inner: innerWidth, scroll: document.documentElement.scrollWidth, wide: [...document.querySelectorAll('body *')].filter((e) => { const b = e.getBoundingClientRect(); return b.width && b.right > w + 1 && getComputedStyle(e).position !== 'fixed'; }).slice(0, 4).map((e) => `${e.tagName}${e.id ? '#' + e.id : ''}.${String(e.className).split(' ')[0]} R${e.getBoundingClientRect().right.toFixed(0)}`) }), dev.viewport.width);
        assert.ok(r.inner === dev.viewport.width && r.scroll <= dev.viewport.width, `${where}: layout ${r.inner} px, content ${r.scroll} px on a ${dev.viewport.width} px screen; ${r.wide.join(', ')}`);
      };
      await fits('start');
      await search(p, 'N0FT01400000064800000');
      await p.waitForFunction(() => /Erf 648 Hilton/.test(document.querySelector('#prop-title')?.textContent || ''), null, { timeout: 40000 });
      await p.waitForFunction(() => !document.querySelector('#pane-property .skeleton'), null, { timeout: 30000 });
      await fits('property card');
      for (const tab of ['results', 'layers', 'session', 'tenders', 'saved', 'help']) {
        await p.click(`#tab-${tab}`);
        await p.waitForTimeout(tab === 'tenders' ? 2500 : 400);
        await fits(`${tab} tab`);
      }
      await p.click('#tab-property');
      const small = await p.evaluate(() => [...document.querySelectorAll('button, a[href], input, select')].filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && (r.width < 24 || r.height < 24);
      }).map((e) => e.id || e.className || e.textContent.trim().slice(0, 20)));
      if (small.length) console.log(`     targets under 24 px: ${small.slice(0, 8).join(', ')}${small.length > 8 ? ` (+${small.length - 8})` : ''}`);
      console.log(`     sheet ${await p.evaluate(() => document.querySelector('#panel').dataset.state)}, ${dev.viewport.width}×${dev.viewport.height}`);
      await p.screenshot({ path: `${OUT}/${name.replace(/\s+/g, '-')}.png` });
      assert.equal(p.errors.length, 0, p.errors.join(' | '));
      await ctx.close();
    });
  }

  await browser.close();
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
