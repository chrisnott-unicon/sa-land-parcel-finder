// Offline shell: the app's own files are cached; CSG data, tiles and search
// always go to the network so nothing stale is shown as current.
const VERSION = 'slpf-v24';
const SHELL = [
  './', 'index.html', 'css/app.css', 'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css',
  'vendor/leaflet.markercluster/leaflet.markercluster.js', 'vendor/leaflet.markercluster/MarkerCluster.css',
  'js/app.js', 'js/config.js', 'js/arcgis.js', 'js/search.js', 'js/parcel.js', 'js/geo.js', 'js/export.js',
  'js/csg-layer.js', 'js/measure.js', 'js/store.js', 'js/i18n.js', 'js/dom.js', 'js/procurement.js', 'js/procurement-data.js',
  'js/tender-sites.js', 'js/tender-sites-data.js', 'js/refs.js', 'js/refs-data.js', 'js/session.js', 'js/session-data.js',
  'js/project.js', 'js/project-data.js', 'js/install.js', 'js/copy-text.js', 'js/water.js', 'js/open-tenders.js', 'js/open-tenders-data.js', 'js/muni-finance-data.js', 'js/declutter.js', 'js/presets.js', 'js/site-report.js', 'js/places.js', 'js/fallback.js', 'icons/apple-touch-icon.png',
];
// Reference layer files carry their set's version (?v=), so a cached copy is right until
// the version changes. They keep their own cache across releases, the oldest dropped
// beyond DATA_MAX files.
const DATA = 'slpf-data';
const DATA_MAX = 1500;
let puts = 0;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k !== DATA).map((k) => caches.delete(k)))).then(() => self.clients.claim()),
  );
});

async function trim(cache) {
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - DATA_MAX)).map((k) => cache.delete(k)));
}

async function versionedData(e) {
  const cache = await caches.open(DATA);
  const hit = await cache.match(e.request);
  if (hit) return hit;
  const res = await fetch(e.request);
  if (res.ok) {
    e.waitUntil(cache.put(e.request, res.clone()).then(() => {
      puts += 1;
      return puts % 50 ? undefined : trim(cache);
    }));
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.includes('/data/') && url.searchParams.has('v')) {
    e.respondWith(versionedData(e));
    return;
  }
  // Network first so a new release is picked up at once; the cache covers offline use.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html'))),
  );
});
