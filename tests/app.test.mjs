import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { detectPlatform, canInstall, isStandalone, OPENS } from '../js/install.js';

const root = new URL('../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, root), 'utf8');
const exists = (rel) => fs.existsSync(new URL(rel, root));

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  macFirefox: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:133.0) Gecko/20100101 Firefox/133.0',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  winChrome: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  winFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0',
  android: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  samsung: 'Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36',
  chromebook: 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};

test('the install steps follow the platform and browser', () => {
  const d = (ua, touch = 0) => detectPlatform({ ua, maxTouchPoints: touch });
  assert.deepEqual(d(UA.iphone, 5), { os: 'ios', browser: 'safari' });
  assert.deepEqual(d(UA.iphoneChrome, 5), { os: 'ios', browser: 'chrome' });
  // iPadOS asks for the desktop site and says it is a Mac; touch points give it away.
  assert.deepEqual(d(UA.ipad, 5), { os: 'ios', browser: 'safari' });
  assert.deepEqual(d(UA.macSafari), { os: 'mac', browser: 'safari' });
  assert.deepEqual(d(UA.macChrome), { os: 'mac', browser: 'chrome' });
  assert.deepEqual(d(UA.winEdge), { os: 'windows', browser: 'edge' });
  assert.deepEqual(d(UA.winChrome), { os: 'windows', browser: 'chrome' });
  assert.deepEqual(d(UA.android, 5), { os: 'android', browser: 'chrome' });
  assert.deepEqual(d(UA.samsung, 5), { os: 'android', browser: 'samsung' });
  assert.deepEqual(d(UA.chromebook), { os: 'linux', browser: 'chrome' });
  for (const k of ['iphone', 'iphoneChrome', 'macSafari', 'macChrome', 'winEdge', 'winChrome', 'android', 'samsung', 'chromebook']) {
    assert.ok(canInstall(d(UA[k], /iphone|android|samsung/i.test(k) ? 5 : 0)), k);
  }
  assert.equal(canInstall(d(UA.macFirefox)), false);
  assert.equal(canInstall(d(UA.winFirefox)), false);
  assert.equal(isStandalone({ matchMedia: (q) => ({ matches: q === '(display-mode: standalone)' }) }), true);
  assert.equal(isStandalone({ matchMedia: () => ({ matches: false }), navigator: { standalone: true } }), true);
  assert.equal(isStandalone({ matchMedia: () => ({ matches: false }), navigator: {} }), false);
});

test('the manifest makes an installable app on every platform', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.equal(m.id, './');
  assert.equal(m.start_url, './');
  assert.equal(m.display, 'standalone');
  assert.ok(m.short_name.length <= 12);
  const sizes = m.icons.map((i) => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  for (const i of [...m.icons, ...m.screenshots, ...m.shortcuts.flatMap((s) => s.icons)]) assert.ok(exists(i.src), i.src);
  assert.deepEqual(m.screenshots.map((s) => s.form_factor).sort(), ['narrow', 'wide']);
  for (const s of m.screenshots) {
    const png = fs.readFileSync(new URL(s.src, root));
    assert.equal(`${png.readUInt32BE(16)}x${png.readUInt32BE(20)}`, s.sizes, s.src);
  }
  assert.deepEqual(m.shortcuts.map((s) => s.url), ['./#tab=session', './#tab=tenders']);
  const accepted = Object.values(m.file_handlers[0].accept).flat().sort();
  assert.deepEqual(accepted, [...OPENS].sort());
});

test('the page links the manifest, the Apple icon and the terrain tiles', () => {
  const html = read('index.html');
  assert.ok(html.includes('<link rel="manifest" href="manifest.webmanifest">'));
  assert.ok(html.includes('<meta name="apple-mobile-web-app-capable" content="yes">'));
  const apple = /<link rel="apple-touch-icon" sizes="180x180" href="([^"]+)">/.exec(html)[1];
  const png = fs.readFileSync(new URL(apple, root));
  assert.equal(png.readUInt32BE(16), 180);
  // Colour type 2 is RGB without alpha: iOS shows transparency as black.
  assert.equal(png[25], 2);
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(html)[1];
  assert.match(csp, /connect-src [^;]*https:\/\/s3\.amazonaws\.com/);
  assert.ok(html.includes('id="install-btn"') && html.includes('<template id="page-install">'));
  for (const os of ['windows', 'mac', 'ios', 'android', 'linux']) assert.ok(html.includes(`data-os="${os}"`), os);
});

test('the service worker caches every file the app loads', () => {
  const sw = read('sw.js');
  const list = /const SHELL = \[([\s\S]*?)\];/.exec(sw)[1];
  const shell = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter((f) => f !== './');
  for (const f of shell) assert.ok(exists(f), f);
  const modules = fs.readdirSync(new URL('js/', root)).filter((f) => f.endsWith('.js'));
  for (const f of modules) assert.ok(shell.includes(`js/${f}`), `sw.js does not cache js/${f}`);
});
