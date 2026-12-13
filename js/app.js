import { CSG, LYR, PARCEL_LAYERS, LAYER_GROUPS, BASEMAPS, CSG_CREDIT, OSM_CREDIT, SA_BOUNDS, NOMINATIM } from './config.js';
import { queryAtPoint, queryWhere, queryByPolygon, extentOf, countWhere, outlinesOf, suggest, findCandidate, serviceHealth, nationalMetadata } from './arcgis.js';
import { parseQuery, buildQueries, describeIntent, nameWords } from './search.js';
import { describeParcel, legalStatusKey, fmtDate, areaCheck, titleCase } from './parcel.js';
import { toLo, toUtm, loZone, polygonArea, boundarySchedule, fmtNum, fmtArea, fmtLength, fmtDms, fmtAngle, centroidOfRing } from './geo.js';
import { toGeoJSON, toKML, toDXF, toCSV, savedToCSV, safeFileName, ringsToGeoJSON } from './export.js';
import { createCsgLayer } from './csg-layer.js';
import { createMeasure } from './measure.js';
import { settings, saved, recent } from './store.js';
import { t, setLang, getLang, LANGS, translateDom } from './i18n.js';
import { h, fill, icon, download, debounce, copyText as copyToClipboard, copyButton, copyChip } from './dom.js';
import { summaryText, sheetRow, verticesSheet, sidesSheet, sheetNum, plain } from './copy-text.js';
import { createProcurement } from './procurement.js';
import { createRefSet } from './refs.js';
import { REF_SETS } from './refs-data.js';
import { createSession } from './session.js';
import { arcgisRing, MAX_PARCELS } from './project-data.js';
import { detectPlatform, canInstall, isStandalone } from './install.js';
import { GSW, GSW_CREDIT, parcelWater } from './water.js';
import { presetById, presetRefs, viewRegion } from './presets.js';
import { createSiteReport, presetButtons } from './site-report.js';
import { PLACES_URL, SADC_PLACES, sadcPlacesUrl, prepare as preparePlaces, combine as combinePlaces, countriesFor, searchPlaces } from './places.js';
import { nextBasemap, createTileWatch, createBreaker, withTimeout } from './fallback.js';

const LF = window.L;
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const isMobile = () => window.matchMedia('(max-width: 899px)').matches;

// ---------------------------------------------------------------- DOM helpers

let toastTimer;
function toast(msg, ms = 3200) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}

const copyText = (text, label = t('copied')) => copyToClipboard(text, label);
window.addEventListener('bheka:toast', (e) => toast(e.detail || t('copied')));

function copyBtn(text, what) {
  return copyButton(text, `${t('copy')} ${what}`, t('copy'));
}

/** The label and shown value of each row of one fact list. */
function dlPairs(dl) {
  return [...dl.querySelectorAll(':scope > dt')].map((dt) => {
    const dd = dt.nextElementSibling;
    return [dt.textContent, (dd?.querySelector('.val') || dd)?.textContent || ''];
  });
}

/** The label and shown value of each row of the fact lists in a pane, read when the button is pressed. */
function shownFacts(root) {
  return [...root.querySelectorAll('dl.facts')].flatMap(dlPairs);
}

/**
 * A section heading with a button that copies the whole section: its name and the property's,
 * then a "label: value" line per row as shown, then the source. pairs is read when pressed.
 */
function sectionHead(title, pairs) {
  return h('div', { class: 'section-head' },
    h('h3', { class: 'section-title' }, title),
    h('button', {
      type: 'button', class: 'section-copy no-print', 'aria-label': `${t('copySection')}: ${title}`, title: `${t('copySection')}: ${title}`,
      onclick: () => copyText(summaryText(`${title}: ${state.selected?.title || t('pointInfo')}`, pairs(), copySource()), t('copiedWhat', { what: title })),
    }, icon('i-copy'), h('span', null, t('copySection'))));
}

/** The servitude table's rows as pairs, or what the section says instead. */
function servitudePairs() {
  const el = $('#servitudes');
  const rows = [...(el?.querySelectorAll('tbody tr') || [])].map((r) => [r.cells[0].textContent, r.cells[1].textContent]);
  return rows.length ? rows : [[t('servitudes'), el?.querySelector('p')?.textContent || '']];
}

/**
 * The fact rows as spreadsheet columns: a row that carries plain numbers (data-sheet) gives
 * those, one column each with the unit in the header; the others give their text.
 */
function sheetFacts(root) {
  const pairs = [];
  for (const dl of root.querySelectorAll('dl.facts')) {
    for (const dt of dl.querySelectorAll(':scope > dt')) {
      const dd = dt.nextElementSibling;
      if (dd?.dataset.sheet) pairs.push(...JSON.parse(dd.dataset.sheet));
      else pairs.push([dt.textContent, (dd?.querySelector('.val') || dd)?.textContent || '']);
    }
  }
  return pairs;
}

/** Spreadsheet columns for a position: latitude, longitude, Lo Y and X, UTM E and N, as plain numbers. */
function positionSheet(lat, lon, lo, utm) {
  return {
    deg: [[t('sheetLat'), sheetNum(lat, 6)], [t('sheetLon'), sheetNum(lon, 6)]],
    lo: [[`Y (Lo${lo.lo})`, sheetNum(lo.y)], [`X (Lo${lo.lo})`, sheetNum(lo.x)]],
    utm: [[`E (UTM ${utm.zone}${utm.hemi})`, sheetNum(utm.e, 1)], [`N (UTM ${utm.zone}${utm.hemi})`, sheetNum(utm.n, 1)]],
  };
}

const copySource = () => t('copySource', { url: shareUrl(), date: fmtDate(Date.now()) });

/** Servitude numbers and the reference-layer lines (ward, nearest school…) as they stand in the pane. */
function extraFacts(root) {
  const pairs = [];
  const sv = [...root.querySelectorAll('#servitudes tbody tr')].map((r) => `${r.cells[0].textContent} (${r.cells[1].textContent})`);
  if (sv.length) pairs.push([t('servitudes'), sv.join('; ')]);
  for (const li of root.querySelectorAll('#ref-here li')) {
    const [k, ...v] = li.textContent.split(': ');
    pairs.push([k, v.join(': ')]);
  }
  return pairs;
}

/** A row of labelled copy buttons: [labelKey, text or function] pairs, null entries skipped. */
function quickCopy(items) {
  return h('div', { class: 'quick-copy no-print', role: 'group', 'aria-label': t('quickCopy') },
    h('span', { class: 'qc-label' }, t('quickCopy')),
    items.filter(Boolean).map(([key, text, message]) => copyChip(t(key), text, message || t('copiedWhat', { what: t(key) }))));
}

/**
 * A button that opens a short menu of { label, run } or { label, href } items ('-' draws a rule).
 * A choice, Escape or a click elsewhere closes it; Escape gives focus back to the button.
 */
function menuButton(label, iconName, items, { id } = {}) {
  const list = h('ul', { class: 'menu-list', role: 'menu', hidden: true });
  const btn = h('button', { type: 'button', class: 'btn', id, 'aria-haspopup': 'menu', 'aria-expanded': 'false' },
    icon(iconName), label, h('span', { class: 'caret', 'aria-hidden': 'true' }, '▾'));
  const wrap = h('div', { class: 'menu' }, btn, list);
  const close = (focus) => { list.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (focus) btn.focus(); };
  const entries = () => [...list.querySelectorAll('[role="menuitem"]')];
  fill(list, items.filter(Boolean).map((it) => (it === '-'
    ? h('li', { role: 'separator', class: 'menu-sep' })
    : h('li', { role: 'none' }, it.href
      ? h('a', { role: 'menuitem', href: it.href, target: '_blank', rel: 'noopener', onclick: () => close() }, it.label)
      : h('button', { type: 'button', role: 'menuitem', id: it.id, onclick: () => { close(); it.run(); } }, it.label)))));
  btn.addEventListener('click', () => {
    const opening = list.hidden;
    closeMenus();
    if (!opening) return close();
    list.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    // Opens leftwards when there is no room on the right, as for the last button in a row.
    const room = (btn.closest('.pane, .panel') || document.body).getBoundingClientRect().right - btn.getBoundingClientRect().left;
    list.classList.toggle('right', room < list.offsetWidth);
    entries()[0]?.focus();
  });
  list.addEventListener('keydown', (e) => {
    const all = entries();
    const i = all.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.stopPropagation(); close(true); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); all[(i + 1) % all.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); all[(i - 1 + all.length) % all.length].focus(); }
  });
  return wrap;
}

function closeMenus() {
  for (const m of document.querySelectorAll('.menu-list')) {
    m.hidden = true;
    m.parentElement.querySelector('[aria-haspopup="menu"]')?.setAttribute('aria-expanded', 'false');
  }
}

/** The quick-copy items as a Copy menu: [i18n key, text or function, message]. */
function copyMenu(items) {
  return menuButton(t('copyMenu'), 'i-copy', items.filter(Boolean).map(([key, text, message]) => ({
    label: t(key), id: `copy-${key}`,
    run: () => copyText(typeof text === 'function' ? text() : text, message || t('copiedWhat', { what: t(key) })),
  })), { id: 'copy-menu' });
}

// ---------------------------------------------------------------- state

const state = {
  selected: null,
  layersOn: new Set(settings.get('layers', null) ?? LAYER_GROUPS.flatMap((g) => g.layers.filter((l) => l.on).map((l) => l.id))),
  basemap: settings.get('basemap', 'streets'),
  opacity: settings.get('opacity', 0.9),
  water: settings.get('water', false),
  vertexLabels: false,
  lastResults: null,
  // The task chosen under "What do you want to do?", and the region its reference layers were set for.
  preset: presetById(settings.get('preset', null)) ? settings.get('preset', null) : null,
  presetRegion: settings.get('presetRegion', null),
  subjectKzn: null,
};
let identifyCtl = null;
let searchCtl = null;
let suggestCtl = null;

// ---------------------------------------------------------------- theme and language

function applyTheme() {
  const pref = settings.get('theme', 'auto');
  const dark = pref === 'dark' || (pref === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
applyTheme();
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);
$('#theme-btn').addEventListener('click', () => {
  settings.set('theme', document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  applyTheme();
});

const langSelect = $('#lang-select');
for (const l of LANGS) langSelect.append(h('option', { value: l.code, title: l.name }, l.name));
const narrow = window.matchMedia('(max-width: 899px)');
const labelLangs = () => [...langSelect.options].forEach((o) => { o.textContent = narrow.matches ? o.value.toUpperCase() : o.title; });
labelLangs();
narrow.addEventListener('change', labelLangs);
const browserLang = (navigator.language || 'en').slice(0, 2);
setLang(settings.get('lang', LANGS.some((l) => l.code === browserLang) ? browserLang : 'en'));
langSelect.value = getLang();
translateDom();
langSelect.addEventListener('change', () => {
  settings.set('lang', setLang(langSelect.value));
  translateDom();
  markTabOverflow();
  showSelectedTab();
  renderLayersPane();
  renderHelpPane();
  renderSavedPane();
  if (state.selected?.attributes) {
    state.selected.desc = describeParcel(state.selected.attributes, state.selected.layer, getLang());
    state.selected.title = state.selected.desc.title;
  }
  if (state.selected) renderProperty(state.selected);
  else renderWelcome();
  if (state.lastResults) renderResults(state.lastResults);
  proc.render();
  session.render();
  updateServiceStatus();
  showDataDate();
});

// ---------------------------------------------------------------- map

const map = LF.map('map', {
  zoomControl: true,
  minZoom: 5,
  maxZoom: 21,
  keyboard: true,
  keyboardPanDelta: 120,
  preferCanvas: false,
});
// The map corner keeps the basemap and OpenStreetMap credits, which their licences ask
// for on the map; the sources of everything else are named in the footer, counted here
// from the `credit` option of the layers on the map.
map.attributionControl.setPrefix(false);
const credits = new Map();
let creditsQueued = false;
function renderCredits() {
  creditsQueued = false;
  const layers = [...credits].filter(([, n]) => n > 0).map(([c]) => c);
  const cadastre = `${t('creditCadastre')}: ${CSG_CREDIT}`;
  const full = `${cadastre}${layers.length ? ` · ${t('tabLayers')}: ${layers.join(', ')}` : ''}`;
  document.querySelectorAll('.credits').forEach((el) => {
    // The footer keeps one line: the cadastre credit, and the sources of the other layers on the map one click away.
    if (!el.closest('.statusbar')) { el.innerHTML = full; return; }
    const open = el.querySelector('.credits-more')?.getAttribute('aria-expanded') === 'true';
    el.innerHTML = cadastre + (layers.length
      ? ` · <button type="button" class="link credits-more" aria-expanded="${open}" aria-controls="credits-list">${t('creditsMore', { n: layers.length })}</button>`
        + `<span class="credits-list" id="credits-list"${open ? '' : ' hidden'}>${t('tabLayers')}: ${layers.join(' · ')}</span>`
      : '');
  });
}
document.addEventListener('click', (e) => {
  const btn = e.target.closest('.credits-more');
  const list = $('#credits-list');
  if (!list) return;
  if (btn) {
    const open = btn.getAttribute('aria-expanded') !== 'true';
    btn.setAttribute('aria-expanded', String(open));
    list.hidden = !open;
  } else if (!e.target.closest('.credits-list') && !list.hidden) {
    list.hidden = true;
    $('.credits-more')?.setAttribute('aria-expanded', 'false');
  }
});
function queueCredits() {
  if (!creditsQueued) { creditsQueued = true; requestAnimationFrame(renderCredits); }
}
map.on('layeradd', (e) => {
  const list = [].concat(e.layer.options?.credit || []);
  if (!list.length) return;
  for (const c of list) credits.set(c, (credits.get(c) || 0) + 1);
  e.layer.once('remove', () => {
    for (const c of list) credits.set(c, credits.get(c) - 1);
    queueCredits();
  });
  queueCredits();
});
const osmCredit = LF.layerGroup([], { attribution: OSM_CREDIT });
map.createPane('csg').style.zIndex = 350;
map.createPane('highlight').style.zIndex = 450;
LF.control.scale({ metric: true, imperial: false, position: 'bottomleft', maxWidth: 140 }).addTo(map);

// ---------------------------------------------------------------- notices

// Services that are down, each with the line the banner shows and how to try it again.
// `text` is a function so the banner follows a change of language.
const notices = new Map();
function setNotice(key, notice) {
  if (notice) notices.set(key, notice);
  else if (!notices.delete(key)) return;
  renderNotices();
}
function renderNotices() {
  const texts = navigator.onLine ? [...notices.values()].map((n) => n.text()) : [t('offline')];
  $('#service-banner').hidden = !texts.length;
  fill($('#service-banner-text'), ...texts.map((x) => h('span', { class: 'notice' }, x)));
}
function retryNotices() {
  for (const n of [...notices.values()]) n.retry?.();
}

// ---------------------------------------------------------------- basemap

let baseLayer = null;
// The user's choice; the map shown differs while that one is down.
let basemapWanted = state.basemap;
let basemapFailed = [];
const basemapName = (id) => t(BASEMAPS.find((b) => b.id === id).key);
function setBasemap(id, { fallback = false } = {}) {
  const def = BASEMAPS.find((b) => b.id === id) || BASEMAPS[0];
  if (baseLayer) map.removeLayer(baseLayer);
  baseLayer = null;
  if (def.osm) osmCredit.addTo(map);
  else map.removeLayer(osmCredit);
  if (def.url) {
    const layer = LF.tileLayer(def.url, {
      maxZoom: 21,
      maxNativeZoom: def.maxNativeZoom,
      subdomains: def.subdomains || 'abc',
      attribution: def.attribution,
      className: `basemap-${def.id}`,
      crossOrigin: false,
    });
    const watch = createTileWatch();
    let probing = false;
    layer.on('tileload', () => watch.load());
    // Offline every tile fails; the offline notice covers that, and the map comes back by itself.
    // Missing tiles at high zoom are not an outage (imagery of rural land can stop short of zoom 19),
    // so a coarse tile of the same map must fail too.
    layer.on('tileerror', () => {
      if (probing || !navigator.onLine || !watch.error() || baseLayer !== layer) return;
      probing = true;
      probeTile(def).then((ok) => {
        probing = false;
        if (ok) watch.load();
        else if (baseLayer === layer) basemapDown(def.id);
      });
    });
    baseLayer = layer.addTo(map);
  }
  state.basemap = def.id;
  if (fallback) return;
  basemapWanted = def.id;
  basemapFailed = [];
  settings.set('basemap', def.id);
  setNotice('basemap', null);
}
/** Whether the zoom 10 tile under the map centre loads, within 10 s. */
function probeTile(def) {
  const { x, y } = map.project(map.getCenter(), 10).divideBy(256).floor();
  const url = LF.Util.template(def.url, { s: (def.subdomains || 'abc')[0], z: 10, x, y });
  return new Promise((resolve) => {
    const img = new Image();
    const done = (ok) => { clearTimeout(timer); img.onload = img.onerror = null; resolve(ok); };
    const timer = setTimeout(() => done(false), 10000);
    img.onload = () => done(true);
    img.onerror = () => done(false);
    img.src = url;
  });
}
function basemapDown(id) {
  basemapFailed.push(id);
  const next = nextBasemap(basemapWanted, basemapFailed);
  setBasemap(next, { fallback: true });
  setNotice('basemap', {
    text: () => (next === 'none' ? t('basemapNone', { map: basemapName(basemapWanted) }) : t('basemapFallback', { map: basemapName(basemapWanted), shown: basemapName(next) })),
    retry: () => setBasemap(basemapWanted),
  });
  renderLayersPane();
}
setBasemap(state.basemap);

// The CSG takes 2 to 10 s for an image; say so when it is slow, so a switched layer does not look ignored.
let busyTimer = 0;
function showCsgBusy(on) {
  clearTimeout(busyTimer);
  if (on) busyTimer = setTimeout(() => { $('#map-busy').hidden = false; }, 400);
  else $('#map-busy').hidden = true;
}
const csgLayer = createCsgLayer({
  getLayers: () => [...state.layersOn],
  opacity: state.opacity,
  onLoad: () => setServiceState(true),
  onError: () => setServiceState(false),
  onBusy: showCsgBusy,
});
csgLayer.addTo(map);

// Above the basemap, under the cadastre.
const waterLayer = LF.tileLayer(GSW.url, {
  maxZoom: 21,
  maxNativeZoom: GSW.maxZoom,
  opacity: 0.85,
  zIndex: 2,
  className: 'gsw-layer',
  credit: GSW_CREDIT,
});
function setWater(on) {
  state.water = on;
  settings.set('water', on);
  if (on) waterLayer.addTo(map); else map.removeLayer(waterLayer);
}
if (state.water) waterLayer.addTo(map);

const highlight = LF.featureGroup().addTo(map);
const labels = LF.layerGroup().addTo(map);
const marks = LF.layerGroup().addTo(map);
// Where the listed search results are, so the map shows them as the list does.
const resultMarks = LF.featureGroup().addTo(map);

const measure = createMeasure(map, {
  onChange: ({ distanceText, areaText }) => {
    $('#measure-distance').textContent = distanceText ? `${t('measureDistance')}: ${distanceText}` : '';
    $('#measure-area').textContent = areaText ? ` · ${t('measureArea')}: ${areaText}` : '';
  },
});

// ---------------------------------------------------------------- URL state

const onGlobe = (lat, lon) => Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 85 && Math.abs(lon) <= 180;

/** A view from a link or from storage: null when it is off the globe, the zoom held to the map's range. */
function validView(v) {
  if (!v || !onGlobe(v.lat, v.lon) || !Number.isFinite(v.zoom)) return null;
  return { lat: v.lat, lon: v.lon, zoom: Math.min(map.getMaxZoom(), Math.max(map.getMinZoom(), Math.round(v.zoom))) };
}

function readHash() {
  const p = new URLSearchParams(location.hash.slice(1));
  const out = {};
  const m = (p.get('map') || '').split('/').map(Number);
  const view = m.length === 3 ? validView({ zoom: m[0], lat: m[1], lon: m[2] }) : null;
  if (view) out.view = view;
  if (p.get('p')) out.code = p.get('p');
  if (p.get('pt')) {
    const [lat, lon] = p.get('pt').split(',').map(Number);
    if (onGlobe(lat, lon)) out.point = { lat, lon };
  }
  if (p.get('b')) out.basemap = p.get('b');
  if (TABS.includes(p.get('tab'))) out.tab = p.get('tab');
  return out;
}

// Choosing a parcel adds a history entry, so Back and Forward step between parcels; moving the map
// only updates the current entry.
let shownHash = location.hash;
function writeHash({ push = false } = {}) {
  const c = map.getCenter();
  const p = new URLSearchParams();
  p.set('map', `${map.getZoom()}/${c.lat.toFixed(5)}/${c.lng.toFixed(5)}`);
  const s = state.selected;
  if (s?.attributes.ID) p.set('p', s.attributes.ID);
  else if (s) p.set('pt', `${s.lat.toFixed(6)},${s.lon.toFixed(6)}`);
  if (basemapWanted !== 'streets') p.set('b', basemapWanted);
  const next = `#${p.toString().replace(/%2F/g, '/').replace(/%2C/g, ',')}`;
  const was = new URLSearchParams(location.hash.slice(1));
  if (push && (was.get('p') || was.get('pt') || '') !== (p.get('p') || p.get('pt') || '')) history.pushState(null, '', next);
  else history.replaceState(null, '', next);
  shownHash = location.hash;
}

/** Show what the address names: at start, for a link pasted into an open tab, and on Back or Forward. */
function applyHash(hash, { initial = false } = {}) {
  // At start the basemap and view are set before the panes are drawn.
  if (!initial) {
    const b = BASEMAPS.some((x) => x.id === hash.basemap) ? hash.basemap : 'streets';
    if (basemapWanted !== b) { setBasemap(b); renderLayersPane(); }
    if (hash.view) map.setView([hash.view.lat, hash.view.lon], hash.view.zoom);
  }
  if (hash.tab) showPanel(hash.tab);
  if (hash.code) {
    if (state.selected?.attributes?.ID === hash.code) return;
    runSgSearch(hash.code).then((hits) => {
      if (hits.length) selectParcel(hits[0].layer, hits[0].feature, { zoom: !hash.view, history: 'replace' });
    });
  } else if (hash.point) {
    identifyAt(LF.latLng(hash.point.lat, hash.point.lon), { history: 'replace' });
  } else if (!initial && state.selected) {
    state.selected = null;
    highlight.clearLayers();
    labels.clearLayers();
    renderWelcome();
  }
}

function onAddressChange() {
  if (location.hash === shownHash) return;
  shownHash = location.hash;
  applyHash(readHash());
}
window.addEventListener('hashchange', onAddressChange);
window.addEventListener('popstate', onAddressChange);
map.on('moveend', debounce(() => {
  writeHash();
  settings.set('view', { lat: map.getCenter().lat, lon: map.getCenter().lng, zoom: map.getZoom() });
}, 300));

/** The link to this view: the page and the hash the app writes, without anything else the address bar holds. */
function shareUrl() {
  writeHash();
  return `${location.origin}${location.pathname.replace(/index\.html$/, '')}${location.hash}`;
}

// ---------------------------------------------------------------- service status

let serviceOk = null;
function setServiceState(ok) {
  if (ok === serviceOk) return;
  serviceOk = ok;
  updateServiceStatus();
}
function updateServiceStatus() {
  const wrap = $('#service-status');
  wrap.classList.toggle('ok', serviceOk === true);
  wrap.classList.toggle('down', serviceOk === false);
  $('#service-status-text').textContent = serviceOk === false ? t('serviceOffline') : t('serviceOnline');
  setNotice('csg', serviceOk === false ? { text: () => `${t('serviceOffline')} ${t('serviceStillWorks')}`, retry: retryCsg } : null);
  renderNotices();
}
function retryCsg() {
  csgLayer.redraw({ now: true });
  checkService();
}
async function checkService() {
  try {
    await serviceHealth();
    setServiceState(true);
  } catch {
    setServiceState(false);
  }
}
$('#service-retry').addEventListener('click', () => { if (!notices.has('csg')) retryCsg(); retryNotices(); });
window.addEventListener('online', () => { renderNotices(); if (!notices.has('csg')) retryCsg(); retryNotices(); });
window.addEventListener('offline', renderNotices);

let dataInfo = null;
// The date of the CSG's national summary, not a cut-off: parcels loaded after it are already on the map.
function showDataDate() {
  if (dataInfo?.date) $('#data-date').textContent = t('dataDate', { date: dataInfo.dateMs !== null ? fmtDate(dataInfo.dateMs) : dataInfo.date });
}
nationalMetadata()
  .then((info) => {
    dataInfo = info;
    showDataDate();
  })
  .catch(() => {});

// ---------------------------------------------------------------- panel, tabs, sheet

/** Read out by screen readers, not shown. */
function announce(msg) {
  const el = $('#sr-status');
  el.textContent = '';
  setTimeout(() => { el.textContent = msg; }, 50);
}

const panel = $('#panel');
const TABS = ['property', 'results', 'layers', 'session', 'tenders', 'saved', 'help'];

function setTab(name, { focus = false } = {}) {
  const opening = name === 'tenders' && $('#tab-tenders').getAttribute('aria-selected') !== 'true';
  for (const n of TABS) {
    const tab = $(`#tab-${n}`);
    const on = n === name;
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    $(`#pane-${n}`).hidden = !on;
  }
  $('.panes').scrollTop = 0;
  if (focus) $(`#tab-${name}`).focus();
  showSelectedTab();
  if (opening) proc.open();
}

// Long labels (isiZulu, narrow phones) make the tab bar scroll; mark the cut edges so the hidden tabs are not missed.
const tabbar = $('.tabbar');
const tabList = $('.tabs');
function markTabOverflow() {
  const max = tabList.scrollWidth - tabList.clientWidth;
  tabbar.classList.toggle('more-prev', max > 1 && tabList.scrollLeft > 1);
  tabbar.classList.toggle('more-next', max > 1 && tabList.scrollLeft < max - 1);
}
function showSelectedTab() {
  const tab = $('.tabs [aria-selected="true"]');
  if (!tab || tabList.scrollWidth <= tabList.clientWidth) return;
  const edge = 30;
  const left = tab.offsetLeft - tabList.offsetLeft;
  if (left - edge < tabList.scrollLeft) tabList.scrollLeft = Math.max(0, left - edge);
  else if (left + tab.offsetWidth + edge > tabList.scrollLeft + tabList.clientWidth) tabList.scrollLeft = left + tab.offsetWidth + edge - tabList.clientWidth;
}
tabList.addEventListener('scroll', markTabOverflow, { passive: true });
// The tabs themselves are watched too: a results count or a language change alters their width, not the bar's.
const tabsRO = new ResizeObserver(() => { markTabOverflow(); showSelectedTab(); });
tabsRO.observe(tabList);
for (const tab of tabList.children) tabsRO.observe(tab);
$$('.tab-more').forEach((b) => b.addEventListener('click', () => {
  tabList.scrollBy({ left: (b.classList.contains('next') ? 1 : -1) * Math.round(tabList.clientWidth * 0.6) });
}));
$$('.tabs [role="tab"]').forEach((tab, i, all) => {
  tab.addEventListener('click', () => {
    setTab(tab.id.slice(4));
    if (isMobile() && panel.dataset.state === 'peek') setSheet('half');
  });
  tab.addEventListener('keydown', (e) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const next = all[(i + d + all.length) % all.length];
    setTab(next.id.slice(4), { focus: true });
  });
});

const SHEET = ['peek', 'half', 'full'];
function setSheet(s) {
  panel.dataset.state = s;
  const handle = $('#sheet-handle');
  handle.setAttribute('aria-expanded', String(s !== 'peek'));
  handle.setAttribute('aria-label', s === 'full' ? t('collapsePanel') : t('expandPanel'));
}
(() => {
  const handle = $('#sheet-handle');
  let startY = null;
  handle.addEventListener('pointerdown', (e) => { startY = e.clientY; handle.setPointerCapture(e.pointerId); });
  handle.addEventListener('pointerup', (e) => {
    if (startY === null) return;
    const dy = e.clientY - startY;
    startY = null;
    const i = SHEET.indexOf(panel.dataset.state);
    if (dy < -30) setSheet(SHEET[Math.min(2, i + 1)]);
    else if (dy > 30) setSheet(SHEET[Math.max(0, i - 1)]);
    else setSheet(SHEET[(i + 1) % 3]);
  });
  handle.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setSheet(SHEET[(SHEET.indexOf(panel.dataset.state) + 1) % 3]);
    }
  });
})();

const proc = createProcurement({
  map,
  pane: $('#pane-tenders'),
  showTab: () => showPanel('tenders'),
  focusMap: () => { if (isMobile()) setSheet('peek'); },
  isMobile,
  baseLegend: () => propertyLegend(),
});

/** Key to the property lines: the CSG layers that are on and drawn at this zoom, in the CSG's own colours. */
function propertyLegend() {
  const scale = scaleAt(map.getZoom());
  const shown = LAYER_GROUPS.flatMap((g) => g.layers).filter((l) => state.layersOn.has(l.id) && (!l.minScale || scale <= l.minScale));
  if (!shown.length) return null;
  const numbered = shown.some((l) => l.id === LYR.ERVEN || l.id === LYR.FARM_PORTION);
  return h('div', { class: 'lg-block' },
    h('div', { class: 'lg-title' }, t('legendProperty')),
    shown.map((l) => h('div', { class: 'lg-row' },
      h('span', { class: `swatch${l.hatch ? ' hatch' : ''}${l.dash ? ' dash' : ''}${l.point ? ' point' : ''}`, style: `color:${l.color}`, 'aria-hidden': 'true' }),
      t(l.key))),
    numbered ? h('div', { class: 'lg-note' }, t('legendLabels')) : null);
}

// KwaZulu-Natal, the other eight provinces and the SADC region.
const refs = REF_SETS.map((set) => createRefSet({ map, isMobile, set, heading: (title, pairs) => sectionHead(title, pairs) }));
const kzn = refs[0];
const refHere = () => h('div', { id: 'ref-here' }, refs.map((r) => h('div', { id: `${r.id}-here` })));
const fillRefCards = (lat, lon) => refs.forEach((r) => r.fillCard(lat, lon));

const report = createSiteReport({
  refs,
  proc,
  getPreset: () => state.preset,
  onPick: (id) => applyPreset(id),
  onClose: () => clearPreset(),
  onRegion: (inKzn) => syncPresetRegion(inKzn),
  // The facility and the property in one view, with the facility's popup open.
  showFeature: (hit, p) => {
    const [x, y] = hit.feature.geometry.coordinates;
    if (isMobile()) setSheet('peek');
    map.fitBounds(LF.latLngBounds([[p.lat, p.lon], [y, x]]), { ...fitOptions(17), animate: false });
    refs.find((r) => r.id === hit.set)?.showPoint(hit.layer, hit.feature);
  },
  showTender: (r) => proc.openTender(r),
});

const session = createSession({
  map,
  pane: $('#pane-session'),
  isMobile,
  showTab: () => showPanel('session'),
  focusMap: () => { if (isMobile()) setSheet('peek'); },
  toast,
  stopOthers: () => { if (measure.active) setMeasure(false); },
  // While measuring, a click on a drawn shape is a measuring point.
  forwardClick: (latlng) => { if (!measure.active) return false; map.fire('click', { latlng }); return true; },
  queryParcels: parcelsInArea,
  fitOptions: (maxZoom) => fitOptions(maxZoom),
});
session.render();

// Fields differ by layer, and the CSG refuses a query that names a field the layer lacks.
const NAME_FIELDS = 'ID,PRCL_TYPE,TAG_VALUE,PROVINCE,MAJ_REGION,PARCEL_NO,PORTION,SS_NAME,SS_NO,SR_NO,DSG_NO';
const AREA_LAYERS = [
  [LYR.ERVEN, `${NAME_FIELDS},MIN_REGION,FARM_NAME`],
  [LYR.HOLDING, `${NAME_FIELDS},MIN_REGION,FARM_NAME`],
  [LYR.FARM_PORTION, `${NAME_FIELDS},FARM_NAME`],
  [LYR.PUBLIC_PLACE, `${NAME_FIELDS},MIN_REGION`],
  [LYR.STATE_LAND, 'ID,PRCL_TYPE,TAG_VALUE'],
];

/** The registered parcels touching a project area, at most MAX_PARCELS of them. */
async function parcelsInArea(ring) {
  const rings = [arcgisRing(ring)];
  const results = await Promise.allSettled(AREA_LAYERS.map(([layer, outFields]) => queryByPolygon(layer, rings, {
    outFields, returnGeometry: 'true', outSR: 4326, geometryPrecision: 7, resultRecordCount: MAX_PARCELS,
  }).then((r) => ({ layer, r }))));
  const ok = results.filter((x) => x.status === 'fulfilled').map((x) => x.value);
  if (!ok.length) throw results[0].reason;
  const seen = new Set();
  const parcels = [];
  let truncated = false;
  for (const { layer, r } of ok) {
    if (r.exceededTransferLimit) truncated = true;
    for (const f of r.features || []) {
      const a = f.attributes || {};
      if (!f.geometry?.rings?.length) continue;
      const key = a.ID ? `${a.ID}` : `${layer}/${parcels.length}`;
      if (seen.has(key)) continue;
      seen.add(key);
      parcels.push({ name: describeParcel(a, layer, getLang()).title, code: a.ID || '', geometry: ringsToGeoJSON(f.geometry.rings) });
    }
  }
  if (parcels.length > MAX_PARCELS) truncated = true;
  return { parcels: parcels.slice(0, MAX_PARCELS), truncated, partial: ok.length < results.length };
}

function showPanel(tab, sheet = 'half') {
  setTab(tab);
  if (isMobile() && SHEET.indexOf(panel.dataset.state) < SHEET.indexOf(sheet)) setSheet(sheet);
}

/** Padding so fitted features are not hidden under the mobile sheet. */
function fitOptions(maxZoom = 19) {
  const pad = 24;
  if (!isMobile()) return { paddingTopLeft: [pad, pad], paddingBottomRight: [pad + 56, pad], maxZoom };
  const sheet = panel.dataset.state === 'peek' ? 132 : panel.getBoundingClientRect().height;
  return { paddingTopLeft: [pad, pad], paddingBottomRight: [pad + 56, sheet + pad], maxZoom };
}

// ---------------------------------------------------------------- pages (About, Privacy, ...)

const dialog = $('#page-dialog');
function openPage(name) {
  const tpl = $(`#page-${name}`);
  if (!tpl) return;
  const body = $('#page-body');
  fill(body, tpl.content.cloneNode(true));
  $('#page-title').textContent = body.querySelector('h2')?.textContent || '';
  if (getLang() !== 'en') body.prepend(h('p', { class: 'note' }, t('englishOnly')));
  if (name === 'data') fillDataCounts(body.querySelector('#data-counts'));
  if (name === 'install') fillInstall(body);
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-page]');
  if (b) openPage(b.dataset.page);
});

async function fillDataCounts(el) {
  if (!el) return;
  try {
    const info = dataInfo || (await nationalMetadata());
    const rows = Object.entries(info.counts);
    fill(el, 
      h('p', null, info.date ? `National counts published by the CSG for ${info.date}:` : 'National counts published by the CSG:'),
      h('table', { class: 'data' }, h('tbody', null, rows.map(([k, v]) => h('tr', null, h('td', null, k), h('td', null, fmtNum(v)))))),
    );
  } catch {
    fill(el, h('p', { class: 'note' }, t('loadFailed')));
  }
}

// ---------------------------------------------------------------- welcome pane

const EXAMPLES = ['Erf 648 Hilton', 'Portion 2 of farm 878 FT', 'N0FT01400000064800000', 'Elands Kop', '-29.5550, 30.3050', 'Lo31 Y 67360.91 X 3270981.73'];

function exampleButtons() {
  return h('div', { class: 'examples' }, EXAMPLES.map((ex) => h('button', { type: 'button', onclick: () => { $('#search-input').value = ex; syncClear(); runSearch(ex); } }, ex)));
}

function renderWelcome() {
  const pane = $('#pane-property');
  state.subjectKzn = null;
  const rec = recent.all();
  fill(pane, 
    h('div', { class: 'welcome' },
      h('h2', null, t('welcomeTitle')),
      h('p', null, t('welcomeBody')),
      h('ol', { class: 'steps', 'aria-label': t('stepsLabel') },
        ['step1', 'step2', 'step3'].map((k) => h('li', null, t(k)))),
      h('h3', { class: 'section-title' }, t('presetsTitle')),
      h('p', { class: 'note' }, t('presetsIntro')),
      presetButtons(state.preset, applyPreset),
      h('h3', { class: 'section-title' }, t('tryExamples')),
      exampleButtons(),
      rec.length ? [
        h('h3', { class: 'section-title' }, t('recentSearches')),
        h('ul', { class: 'list-plain' }, rec.map((r) => h('li', null, h('button', { type: 'button', class: 'link', onclick: () => { $('#search-input').value = r; syncClear(); runSearch(r); } }, r)))),
        h('button', { type: 'button', class: 'btn small', onclick: () => { recent.clear(); renderWelcome(); } }, t('clearRecent')),
      ] : null,
      h('p', { class: 'disclaimer' }, t('disclaimerShort')),
    ),
  );
}

// ---------------------------------------------------------------- property card

const statusChip = (code) => {
  const key = legalStatusKey(code);
  if (!key) return null;
  return h('span', { class: `chip ${code === 'R' ? 'reg' : 'srv'}`, title: t(`${key}Help`) }, t(key));
};

// Every row can be copied: by default the text as shown, or a machine form given as copy.
// An info text sits behind an (i) beside the value, out of the copied text.
function factRow(label, value, { copy, mono, id, sheet, info } = {}) {
  const val = h('span', { class: `val${mono ? ' mono' : ''}` }, value);
  const note = info ? h('span', { class: 'info-note', hidden: true }, info) : null;
  const infoBtn = info ? h('button', {
    type: 'button', class: 'info-btn', 'aria-expanded': 'false', 'aria-label': t('aboutThis', { what: label }), title: t('aboutThis', { what: label }),
    onclick: (e) => { note.hidden = !note.hidden; e.currentTarget.setAttribute('aria-expanded', String(!note.hidden)); },
  }, 'i') : null;
  return [
    h('dt', null, label),
    h('dd', { id, 'data-sheet': sheet ? JSON.stringify(sheet) : null },
      info ? h('span', { class: 'val-wrap' }, val, infoBtn) : val, copyBtn(copy ?? (() => val.textContent), label), note),
  ];
}

function renderProperty(p) {
  const pane = $('#pane-property');
  state.subjectKzn = null;
  const a = p.attributes;
  const d = p.desc;
  const gridArea = p.rings.length ? polygonArea(p.rings, { grid: true }) : null;
  const recorded = Number.isFinite(a.GEOM_AREA) ? a.GEOM_AREA : null;
  const check = areaCheck(recorded, gridArea, p.lat);
  const { mismatch } = check;
  const perimeter = p.rings.length ? boundarySchedule(p.rings[0]).sides.reduce((s, x) => s + x.length, 0) : null;
  const lo = toLo(p.lat, p.lon);
  const utm = toUtm(p.lat, p.lon);
  const isSaved = saved.has(p.key);
  const placeBits = [
    d.divisionIsCode ? `${t('division')} ${d.division}` : d.division ? titleCase(d.division) : null,
    d.province || null,
  ].filter(Boolean);

  const file = (ext) => `${safeFileName(p.title, a.ID)}.${ext}`;
  const exportMenu = menuButton(t('exportMenu'), 'i-download', [
    { label: t('dlKML'), run: () => download(file('kml'), toKML(p), 'application/vnd.google-earth.kml+xml') },
    { label: t('dlGeoJSON'), run: () => download(file('geojson'), toGeoJSON(p), 'application/geo+json') },
    { label: t('dlDXF'), run: () => download(file('dxf'), toDXF(p), 'application/dxf') },
    { label: t('dlCSV'), run: () => download(file('csv'), toCSV(p), 'text/csv') },
    { label: t('print'), id: 'print-report', run: printReport },
    '-',
    p.rings.length ? { label: t('sessAddParcel'), id: 'add-to-map', run: () => session.addParcel(p) } : null,
    p.rings.length ? { label: t('projStart'), id: 'project-from-parcel', run: () => session.projectFromParcel(p) } : null,
    { label: t('directions'), href: `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(6)},${p.lon.toFixed(6)}` },
  ], { id: 'export-menu' });

  // One area: the boundary's own, on the Lo grid. The CSG's stored figure is under All CSG attributes;
  // the warning below compares the two when they differ for a reason other than the degree artefact.
  const areaRow = gridArea
    ? factRow(t('area'), fmtArea(gridArea), { sheet: [[`${t('area')} (m²)`, sheetNum(gridArea)]], info: t('areaNote', { lo: lo.lo }) })
    : recorded !== null ? factRow(t('area'), fmtArea(recorded), { sheet: [[`${t('area')} (m²)`, sheetNum(recorded)]], info: t('areaCsgOnly') }) : null;
  // What most people came for, above the buttons.
  const keyFacts = h('dl', { class: 'facts' },
    a.ID ? factRow(t('sgCode'), a.ID, { copy: a.ID, mono: true }) : null,
    areaRow,
    factRow(t('localMunic'), h('span', { class: 'skeleton', id: 'f-local' }, t('loading'))),
  );
  const facts = h('dl', { class: 'facts' },
    perimeter ? factRow(t('perimeter'), fmtLength(perimeter), { sheet: [[`${t('perimeter')} (m)`, sheetNum(perimeter)]] }) : null,
    p.rings.length ? factRow(t('waterSeen'), h('span', { class: 'skeleton', id: 'f-water' }, t('loading'))) : null,
    d.place && (p.layer === LYR.FARM_PORTION) ? factRow(t('farm'), d.place) : null,
    d.place && [LYR.ERVEN, LYR.HOLDING, LYR.PUBLIC_PLACE, LYR.STREET].includes(p.layer) ? factRow(t('township'), d.place) : null,
    d.division ? factRow(d.divisionIsCode ? t('division') : t('adminDistrict'), d.divisionIsCode ? d.division : titleCase(d.division)) : null,
    factRow(t('districtMunic'), h('span', { class: 'skeleton', id: 'f-district' }, t('loading'))),
    factRow(t('province'), h('span', { id: 'f-province' }, d.province || '–')),
    d.scheme ? factRow(t('scheme'), [d.scheme.name, d.scheme.number ? ` (SS ${d.scheme.number})` : ''].join('')) : null,
    a.DATE_STAMP ? factRow(t('modified'), fmtDate(a.DATE_STAMP)) : null,
    a.DATE_PROCESSED ? factRow(t('processed'), fmtDate(a.DATE_PROCESSED)) : null,
  );

  const pos = positionSheet(p.lat, p.lon, lo, utm);
  const location = h('dl', { class: 'facts' },
    factRow(t('decimalDeg'), `${fmtNum(p.lat, 6)}; ${fmtNum(p.lon, 6)}`, { copy: `${p.lat.toFixed(6)}, ${p.lon.toFixed(6)}`, mono: true, sheet: pos.deg }),
    factRow(t('dms'), `${fmtDms(p.lat, 'N', 'S')} ${fmtDms(p.lon, 'E', 'W')}`, { mono: true }),
    factRow(t('loCoordsLabel'), `Lo${lo.lo} Y ${fmtNum(lo.y, 2)} · X ${fmtNum(lo.x, 2)}`, { copy: `Lo${lo.lo} Y ${lo.y.toFixed(2)} X ${lo.x.toFixed(2)}`, mono: true, sheet: pos.lo }),
    factRow(t('utm', { zone: utm.zone, hemi: utm.hemi }), `E ${fmtNum(utm.e, 1)} · N ${fmtNum(utm.n, 1)}`, { mono: true, sheet: pos.utm }),
  );

  const sched = p.rings.length ? boundarySchedule(p.rings[0]) : null;
  const labelsToggle = h('input', { type: 'checkbox', id: 'vertex-toggle', checked: state.vertexLabels || null, onchange: (e) => { state.vertexLabels = e.target.checked; drawVertexLabels(); } });

  const lr = state.lastResults;
  const nResults = lr && !lr.loading ? lr.groups.reduce((n, g) => n + g.items.length, 0) : 0;
  fill(pane, 
    nResults > 1 ? h('button', { type: 'button', class: 'back-link', id: 'back-to-results', onclick: () => {
      showPanel('results');
      if (lr.bounds) map.fitBounds(lr.bounds, fitOptions(16));
      $('#pane-results .result')?.focus();
    } }, h('span', { 'aria-hidden': 'true' }, '← '), t('backToResults', { n: nResults })) : null,
    h('div', { class: 'prop-head' },
      h('div', { class: 'chips' }, h('span', { class: 'chip' }, t(d.kindKey)), statusChip(a.LSTATUS), d.scheme ? h('span', { class: 'chip' }, t('scheme')) : null),
      h('h2', { id: 'prop-title', tabindex: '-1' }, p.title),
      placeBits.length ? h('p', { class: 'note' }, placeBits.join(' · ')) : null,
    ),
    p.parts ? h('p', { class: 'note', role: 'note' }, t('partsNote', { n: p.parts.n, area: Number.isFinite(p.parts.area) ? fmtArea(p.parts.area) : '–' })) : null,
    Math.abs(mismatch) > 0.01 ? h('div', { class: 'warn', role: 'note' }, icon('i-warn'), h('span', null, t('areaMismatch', { pct: `${fmtNum(Math.abs(mismatch) * 100, 1)} %`, dir: mismatch > 0 ? t('larger') : t('smaller'), rec: fmtArea(recorded) }))) : null,
    keyFacts,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => zoomToSelected() }, icon('i-zoom'), t('zoomTo')),
      h('button', { type: 'button', class: 'btn', 'aria-pressed': String(isSaved), onclick: (e) => toggleSaved(p, e.currentTarget) }, icon(isSaved ? 'i-star-fill' : 'i-star'), h('span', null, isSaved ? t('saved') : t('save'))),
      h('button', { type: 'button', class: 'btn', onclick: () => share(p) }, icon('i-share'), t('share')),
      copyMenu([
        ['qcDescription', p.title],
        a.ID ? ['qcSgCode', a.ID] : null,
        ['qcSummary', () => summaryText(p.title, [...shownFacts(pane), ...extraFacts(pane)], copySource())],
        ['qcSheetRow', () => sheetRow([[t('qcDescription'), p.title], ...sheetFacts(pane)])],
        sched ? ['qcVertices', verticesSheet(sched, { vertex: t('vertex') })] : null,
        sched ? ['qcSides', sidesSheet(sched, { side: t('side'), length: t('length'), direction: t('direction') }, fmtAngle)] : null,
        ['qcLink', () => shareUrl(), t('linkCopied')],
      ]),
      exportMenu,
    ),
    report.element(p),
    sectionHead(t('moreFacts'), () => dlPairs(facts)),
    facts,
    sectionHead(t('location'), () => dlPairs(location)),
    location,
    refHere(),
    sectionHead(t('servitudes'), servitudePairs),
    h('div', { id: 'servitudes' }, h('p', { class: 'skeleton' }, t('loading'))),
    h('div', { id: 'also-here' }),
    sched ? h('details', { id: 'boundary-details' },
      h('summary', null, `${t('boundary')} (Lo${sched.lo})`),
      h('div', { class: 'inner' },
        h('p', { class: 'note' }, t('boundaryNote')),
        h('label', { class: 'layer-row no-print' }, labelsToggle, t('showLabels')),
        h('table', { class: 'data' },
          h('thead', null, h('tr', null, h('th', null, t('vertex')), h('th', null, `Y (Lo${sched.lo})`), h('th', null, `X (Lo${sched.lo})`))),
          h('tbody', null, sched.vertices.map((v) => h('tr', null, h('td', null, v.label), h('td', { class: 'mono' }, fmtNum(v.y, 2)), h('td', { class: 'mono' }, fmtNum(v.x, 2)))))),
        h('table', { class: 'data', style: 'margin-top:10px' },
          h('thead', null, h('tr', null, h('th', null, t('side')), h('th', null, t('length')), h('th', null, t('direction')))),
          h('tbody', null, sched.sides.map((s) => h('tr', null, h('td', null, `${s.from}${s.to}`), h('td', { class: 'mono' }, fmtNum(s.length, 2)), h('td', { class: 'mono' }, fmtAngle(s.direction)))))),
        p.rings.length > 1 ? h('p', { class: 'note' }, `+ ${p.rings.length - 1} more ring(s): see the CSV or DXF download.`) : null,
      )) : null,
    h('details', null,
      h('summary', null, t('allAttributes')),
      h('div', { class: 'inner' }, h('table', { class: 'data' }, h('tbody', null,
        Object.entries(a).filter(([k]) => !/^SHAPE|^TAG_(SIZE|ANGLE|JUST)$/.test(k)).map(([k, v]) =>
          h('tr', null, h('td', null, k), h('td', { class: 'mono' }, v === null || v === undefined ? '' : /^DATE_/.test(k) ? fmtDate(v) : String(v),
            // The CSG's stored area, explained where it is shown.
            k === 'GEOM_AREA' && recorded !== null ? h('span', { class: 'attr-note' }, ` = ${fmtArea(recorded)}${check.inDegrees ? ` ${t('areaInDegrees', { pct: `${fmtNum((check.stretch - 1) * 100, 1)} %` })}` : ''}`) : null))))))),
    h('h3', { class: 'section-title' }, t('officialDocs')),
    h('p', { class: 'note' }, t('officialDocsBody')),
    h('p', null, h('a', { href: CSG.officialViewer, target: '_blank', rel: 'noopener' }, t('openOfficial'))),
    h('p', { class: 'disclaimer' }, t('disclaimerShort'), ' ', h('button', { type: 'button', class: 'link', 'data-page': 'disclaimer' }, t('footerDisclaimer'))),
  );
  if (p.context) fillContext(p);
  fillRefCards(p.lat, p.lon);
  if (p.rings.length) fillWater(p);
}

// Surface water seen on the parcel; the newest selection wins if the user moves on.
let waterJob = null;
function fillWater(p) {
  waterJob?.abort();
  const job = (waterJob = new AbortController());
  const done = (...content) => {
    const el = $('#f-water');
    if (!el || job !== waterJob) return;
    el.classList.remove('skeleton');
    fill(el, ...content);
  };
  parcelWater(p.rings, { signal: job.signal }).then((st) => {
    // 30 m cells: areas to the nearest 10 m² or hundredth of a hectare, no finer.
    const area = (m2) => (m2 >= 10000 ? `${fmtNum(m2 / 10000, 2)}\u00a0ha` : `${fmtNum(Math.round(m2 / 10) * 10, 0)}\u00a0m²`);
    const pct = st.share * 100;
    p.waterText = st.waterCells
      ? t('waterSeenValue', { area: area(st.waterArea), pct: fmtNum(pct, pct < 10 ? 1 : 0), max: st.maxOccurrence })
        + (st.oftenCells ? t('waterOften', { area: area(st.waterArea * (st.oftenCells / st.waterCells)) }) : '')
      : t('waterNone');
    done(p.waterText, h('span', { class: 'note water-note' }, ` ${t('waterNote')}`));
    report.update(p);
  }).catch(() => {
    if (job.signal.aborted) return;
    p.waterText = t('loadFailed');
    done(p.waterText);
    report.update(p);
  });
}

function fillContext(p) {
  const c = p.context;
  if (c.munic !== undefined) {
    const set = (id, v) => { const el = $(id); if (el) { el.textContent = v || '–'; el.classList.remove('skeleton'); } };
    set('#f-local', c.munic ? `${c.munic.MUNICNAME}${c.munic.CAT_B ? ` (${c.munic.CAT_B})` : ''}` : null);
    set('#f-district', c.munic ? `${c.munic.DISTRICT_N}${c.munic.DISTRICT ? ` (${c.munic.DISTRICT})` : ''}` : null);
    if (c.munic?.PROVINCE_NAME) set('#f-province', c.munic.PROVINCE_NAME);
  }
  const sv = $('#servitudes');
  if (sv && c.servitudes !== undefined) {
    if (c.servitudes === null) fill(sv, h('p', { class: 'note' }, t('loadFailed')));
    else if (!c.servitudes.length) fill(sv, h('p', { class: 'note' }, t('servitudesNone')));
    else {
      fill(sv, 
        h('table', { class: 'data' },
          h('thead', null, h('tr', null, h('th', null, t('sgNumber')), h('th', null, t('servitudeType')))),
          h('tbody', null, c.servitudes.map((s) => h('tr', null, h('td', { class: 'mono' }, s.TAG_VALUE || '–'), h('td', null, s.kind))))),
        h('p', { class: 'note' }, t('servitudesNote')),
      );
    }
  }
  report.update(p);
  const also = $('#also-here');
  if (also && c.others?.length) {
    fill(also, 
      sectionHead(t('alsoHere'), () => [...also.querySelectorAll('.result')].map((b) => [b.querySelector('.t').textContent, b.querySelector('.s').textContent])),
      c.others.map((o) => h('button', { type: 'button', class: 'result', onclick: () => selectFeature(o.layer, o.attributes.OBJECTID, { zoom: true }) },
        h('span', { class: 't' }, describeParcel(o.attributes, o.layer, getLang()).title),
        h('span', { class: 's' }, [t(describeParcel(o.attributes, o.layer).kindKey), o.attributes.ID].filter(Boolean).join(' · ')))),
    );
  }
}

async function loadContext(p, signal) {
  p.context = p.context || {};
  const servLayers = [[LYR.SERVITUDE_AREA, 'Area'], [LYR.SERVITUDE_LINE, 'Line']];
  const jobs = [
    queryAtPoint(LYR.LOCAL_MUNIC, p.lat, p.lon, { geometry: false, opts: { signal } })
      .then((r) => { p.context.munic = r.features?.[0]?.attributes || null; })
      .catch(() => { p.context.munic = null; }),
    p.rings.length
      ? Promise.all(servLayers.map(([layer, kind]) =>
          queryByPolygon(layer, p.rings, { outFields: 'EASE_TYPE,TAG_VALUE,COMMENTS', resultRecordCount: 100 }, { signal })
            .then((r) => (r.features || []).map((f) => ({ ...f.attributes, kind: `${f.attributes.EASE_TYPE || ''} (${kind.toLowerCase()})`.trim() })))))
          .then((lists) => {
            const seen = new Set();
            p.context.servitudes = lists.flat().filter((s) => { const k = `${s.TAG_VALUE}|${s.kind}`; if (seen.has(k)) return false; seen.add(k); return true; });
          })
          .catch(() => { p.context.servitudes = null; })
      : Promise.resolve((p.context.servitudes = [])),
  ];
  if (!p.context.others) {
    jobs.push(
      Promise.allSettled(PARCEL_LAYERS.filter((l) => l !== p.layer).map((l) => queryAtPoint(l, p.lat, p.lon, { geometry: false, opts: { signal } }).then((r) => (r.features || []).map((f) => ({ layer: l, attributes: f.attributes })))))
        .then((rs) => { p.context.others = rs.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value).slice(0, 6); }),
    );
  }
  // Fill each part as it arrives rather than waiting for the slowest query.
  await Promise.all(jobs.map((j) => j.then(() => { if (state.selected === p && !signal.aborted) fillContext(p); })));
}

function toggleSaved(p, btn) {
  if (saved.has(p.key)) saved.remove(p.key);
  else saved.add({ key: p.key, id: p.attributes.ID || null, title: p.title, lat: p.lat, lon: p.lon, layer: p.layer, objectId: p.attributes.OBJECTID });
  const now = saved.has(p.key);
  btn.setAttribute('aria-pressed', String(now));
  fill(btn, icon(now ? 'i-star-fill' : 'i-star'), h('span', null, now ? t('saved') : t('save')));
  renderSavedPane();
}

async function share(p) {
  const url = shareUrl();
  if (navigator.share && isMobile()) {
    try { await navigator.share({ title: p.title, text: `${p.title}${p.attributes.ID ? ` (SG ${p.attributes.ID})` : ''}`, url }); return; } catch { /* cancelled */ }
  }
  copyText(url, t('linkCopied'));
}

function printReport() {
  setTab('property');
  $$('#pane-property details').forEach((d) => { d.dataset.wasOpen = d.open ? '1' : ''; d.open = true; });
  map.invalidateSize();
  setTimeout(() => window.print(), 150);
}
window.addEventListener('afterprint', () => {
  $$('#pane-property details').forEach((d) => { if (d.dataset.wasOpen !== undefined) d.open = d.dataset.wasOpen === '1'; });
});
// The printed map is a different size from the one on screen, whether Print or Ctrl+P started it:
// Leaflet is told, so it draws the same centre at the new size, and again on the way back.
window.matchMedia('print').addEventListener?.('change', () => map.invalidateSize({ animate: false }));

// ---------------------------------------------------------------- selection and highlight

function drawHighlight(p) {
  highlight.clearLayers();
  labels.clearLayers();
  if (!p.rings.length) return;
  const geo = ringsToGeoJSON(p.rings);
  const halo = LF.geoJSON(geo, { pane: 'highlight', interactive: false, style: { color: '#ffffff', weight: 8, opacity: 0.85, fill: false } });
  const line = LF.geoJSON(geo, { pane: 'highlight', interactive: false, style: { color: '#e0115f', weight: 4, opacity: 1, fillColor: '#e0115f', fillOpacity: 0.1 } });
  highlight.addLayer(halo).addLayer(line);
  drawVertexLabels();
}

function drawVertexLabels() {
  labels.clearLayers();
  const p = state.selected;
  if (!p || !state.vertexLabels || !p.rings.length) return;
  for (const v of boundarySchedule(p.rings[0]).vertices) {
    LF.marker([v.lat, v.lon], { interactive: false, keyboard: false, pane: 'highlight', icon: LF.divIcon({ className: '', html: `<span class="vertex-label">${v.label}</span>`, iconSize: null, iconAnchor: [-4, 18] }) }).addTo(labels);
  }
}

function zoomToSelected() {
  const p = state.selected;
  if (!p) return;
  if (p.rings.length) map.fitBounds(highlight.getBounds(), fitOptions(19));
  else map.setView([p.lat, p.lon], 17);
}

function pulseAt(latlng) {
  marks.clearLayers();
  LF.marker(latlng, { interactive: false, keyboard: false, icon: LF.divIcon({ className: '', html: '<div class="pulse"></div>', iconSize: null }) }).addTo(marks);
}

function selectParcel(layer, feature, { zoom = true, others, parts = null, history: hist = 'push' } = {}) {
  identifyCtl?.abort();
  identifyCtl = new AbortController();
  const a = feature.attributes;
  const rings = feature.geometry?.rings || [];
  const desc = describeParcel(a, layer, getLang());
  const centre = Number.isFinite(a.TAG_X) && Number.isFinite(a.TAG_Y) && a.TAG_X !== 0 ? [a.TAG_X, a.TAG_Y] : rings.length ? centroidOfRing(rings[0]) : [0, 0];
  const p = {
    layer, attributes: a, rings, desc, title: desc.title,
    lon: centre[0], lat: centre[1],
    key: a.ID || `${layer}:${a.OBJECTID}`,
    context: others ? { others } : null,
    parts,
  };
  state.selected = p;
  marks.clearLayers();
  drawHighlight(p);
  renderProperty(p);
  showPanel('property');
  if (zoom) zoomToSelected();
  writeHash({ push: hist === 'push' });
  // A parcel chosen on the map leaves focus there, so the arrow and zoom keys go on moving the map;
  // a screen reader hears the title instead.
  if ($('#map').contains(document.activeElement)) announce(p.title);
  else $('#prop-title')?.focus({ preventScroll: true });
  loadContext(p, identifyCtl.signal).catch(() => {});
  return p;
}

async function selectFeature(layer, objectId, opts = {}) {
  const pane = $('#pane-property');
  showPanel('property');
  fill(pane, h('p', { class: 'skeleton', role: 'status' }, t('loading')));
  try {
    const r = await queryWhere(layer, `OBJECTID = ${objectId | 0}`, { geometry: true, count: 1 });
    const f = r.features?.[0];
    if (!f) throw new Error('not found');
    return selectParcel(layer, f, opts);
  } catch {
    fill(pane, h('p', { class: 'note' }, t('loadFailed')));
    return null;
  }
}

/** What is at this point? Picks the smallest parcel; the rest are listed as "also here". */
async function identifyAt(latlng, { zoom = false, preferLayer = null, history: hist = 'push' } = {}) {
  identifyCtl?.abort();
  identifyCtl = new AbortController();
  const signal = identifyCtl.signal;
  const { lat, lng } = latlng;
  pulseAt(latlng);
  showPanel('property');
  fill($('#pane-property'), h('p', { class: 'skeleton', role: 'status' }, t('searching')));
  const rs = await Promise.allSettled(PARCEL_LAYERS.map((l) => queryAtPoint(l, lat, lng, { geometry: false, opts: { signal } }).then((r) => (r.features || []).map((f) => ({ layer: l, attributes: f.attributes })))));
  if (signal.aborted) return;
  if (rs.every((r) => r.status === 'rejected')) {
    setServiceState(false);
    fill($('#pane-property'), h('p', { class: 'note' }, t('serviceOffline')), h('button', { type: 'button', class: 'btn', onclick: () => identifyAt(latlng, { zoom, preferLayer }) }, t('retry')));
    return;
  }
  setServiceState(true);
  const hits = rs.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value);
  if (!hits.length) {
    if ($('#map').contains(document.activeElement)) announce(t('pointInfo'));
    return renderPointInfo(lat, lng, signal);
  }
  const rank = (x) => (preferLayer !== null && x.layer === preferLayer ? -1 : 0);
  hits.sort((x, y) => rank(x) - rank(y) || (x.attributes.GEOM_AREA ?? Infinity) - (y.attributes.GEOM_AREA ?? Infinity) || PARCEL_LAYERS.indexOf(x.layer) - PARCEL_LAYERS.indexOf(y.layer));
  const [best, ...others] = hits;
  await selectFeature(best.layer, best.attributes.OBJECTID, { zoom, others, history: hist });
}

async function renderPointInfo(lat, lon, signal) {
  state.selected = null;
  state.subjectKzn = null;
  highlight.clearLayers();
  labels.clearLayers();
  const lo = toLo(lat, lon);
  const utm = toUtm(lat, lon);
  const pane = $('#pane-property');
  const pos = positionSheet(lat, lon, lo, utm);
  // A spot with no parcel (communal land, a road, the sea) still gets a site report.
  const spot = { lat, lon, rings: [], context: {}, title: t('pointInfo') };
  const rows = {
    lo: factRow(t('loCoordsLabel'), `Lo${lo.lo} Y ${fmtNum(lo.y, 2)} · X ${fmtNum(lo.x, 2)}`, { copy: `Lo${lo.lo} Y ${lo.y.toFixed(2)} X ${lo.x.toFixed(2)}`, mono: true, sheet: pos.lo }),
    local: factRow(t('localMunic'), h('span', { id: 'f-local', class: 'skeleton' }, t('loading'))),
    province: factRow(t('province'), h('span', { id: 'f-province' }, '–')),
  };
  const loc = h('dl', { class: 'facts' },
    factRow(t('decimalDeg'), `${fmtNum(lat, 6)}; ${fmtNum(lon, 6)}`, { copy: `${lat.toFixed(6)}, ${lon.toFixed(6)}`, mono: true, sheet: pos.deg }),
    factRow(t('dms'), `${fmtDms(lat, 'N', 'S')} ${fmtDms(lon, 'E', 'W')}`, { mono: true }),
    rows.lo,
    factRow(t('utm', { zone: utm.zone, hemi: utm.hemi }), `E ${fmtNum(utm.e, 1)} · N ${fmtNum(utm.n, 1)}`, { mono: true, sheet: pos.utm }),
    rows.local,
    rows.province,
  );
  fill(pane, h('h2', { tabindex: '-1', id: 'prop-title' }, t('pointInfo')), h('p', { class: 'note' }, t('noParcelHere')), loc,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn', id: 'add-placemark', onclick: () => session.addPoint(lat, lon) }, icon('i-draw'), t('sessAddPoint')),
      copyMenu([
        ['qcSummary', () => summaryText(t('pointInfo'), [...shownFacts(pane), ...extraFacts(pane)], copySource())],
        ['qcSheetRow', () => sheetRow(sheetFacts(pane))],
        ['qcLink', () => shareUrl(), t('linkCopied')],
      ])),
    report.element(spot),
    refHere());
  fillRefCards(lat, lon);
  try {
    const r = await queryAtPoint(LYR.LOCAL_MUNIC, lat, lon, { geometry: false, opts: { signal } });
    const m = r.features?.[0]?.attributes;
    $('#f-local').textContent = m ? `${m.MUNICNAME} (${m.CAT_B})` : t('outsideSa');
    $('#f-local').classList.remove('skeleton');
    if (m) $('#f-province').textContent = m.PROVINCE_NAME;
    spot.context.munic = m || null;
    if (!m) await showCountry(loc, rows, lat, lon);
  } catch {
    spot.context.munic = null;
  }
  report.update(spot);
}

/**
 * Outside South Africa's municipalities: the country, region and district from the SADC
 * boundaries (read whether or not those layers are on), and no Lo row, since Lo is South
 * Africa's grid and a neighbour's legal grid is on another datum.
 */
async function showCountry(dl, rows, lat, lon) {
  const sadc = refs.find((r) => r.id === 'sadc');
  const [regions, districts] = await Promise.all([sadc.at('regions', lat, lon), sadc.at('districts', lat, lon)]);
  if (!dl.isConnected) return;
  const area = (hits) => hits?.find((x) => x.distance === undefined)?.feature.properties;
  const region = area(regions);
  const district = area(districts);
  const named = (p) => (p ? `${p.name}${p['P-code'] ? ` (${p['P-code']})` : ''}` : '–');
  const country = region?.Country || district?.Country || (regions ? t('outsideSadc') : '–');
  const fresh = [
    ...factRow(t('country'), country),
    ...(region || district ? factRow(t('regionProvince'), named(region)) : []),
    ...(district ? factRow(t('districtLabel'), named(district)) : []),
    ...factRow(t('datumLabel'), 'WGS 84', { info: t('datumOutsideSa') }),
  ];
  rows.local[0].before(...fresh);
  for (const e of [...rows.lo, ...rows.local, ...rows.province]) e.remove();
}

map.on('click', (e) => {
  if (measure.active || session.drawing) return;
  identifyAt(e.latlng);
});

// ---------------------------------------------------------------- search

const input = $('#search-input');
const list = $('#suggestions');
let options = [];
let active = -1;

function syncClear() { $('#search-clear').hidden = !input.value; }
$('#search-clear').addEventListener('click', () => { input.value = ''; syncClear(); input.focus(); renderSuggestions([]); });

function renderSuggestions(groups) {
  if (document.activeElement !== input) { closeSuggestions(); return; }
  fill(list);
  options = [];
  active = -1;
  input.removeAttribute('aria-activedescendant');
  for (const g of groups) {
    if (!g.items.length) continue;
    if (g.title) list.append(h('li', { class: 'group', role: 'presentation' }, g.title));
    for (const it of g.items) {
      if (it.hint) { list.append(h('li', { class: 'hint', role: 'presentation' }, it.label)); continue; }
      const li = h('li', { role: 'option', id: `opt-${options.length}`, 'aria-selected': 'false' },
        h('span', null, it.label, it.sub ? h('span', { class: 'sub' }, ` · ${it.sub}`) : null));
      li.addEventListener('mousedown', (e) => e.preventDefault());
      li.addEventListener('click', () => { closeSuggestions(); it.action(); });
      options.push({ el: li, action: it.action });
      list.append(li);
    }
  }
  const open = list.children.length > 0;
  list.hidden = !open;
  input.setAttribute('aria-expanded', String(open));
}

function closeSuggestions() {
  suggestCtl?.abort();
  list.hidden = true;
  input.setAttribute('aria-expanded', 'false');
}

function moveActive(d) {
  if (!options.length) return;
  if (active >= 0) options[active].el.setAttribute('aria-selected', 'false');
  active = (active + d + options.length) % options.length;
  const el = options[active].el;
  el.setAttribute('aria-selected', 'true');
  el.scrollIntoView({ block: 'nearest' });
  input.setAttribute('aria-activedescendant', el.id);
}

const GEOCODER_LAYER = { erf: LYR.ERVEN, farm: LYR.PARENT_FARM, portion: LYR.FARM_PORTION, holding: LYR.HOLDING };
const GEOCODER_KIND = { erf: 'kindErf', farm: 'kindFarm', portion: 'kindFarmPortion', holding: 'kindHolding', sg: 'sgCode' };

async function chooseCsgSuggestion(s) {
  input.value = s.text;
  syncClear();
  recent.add(s.text);
  if (s.geocoder === 'sg') return runSearch(s.text.split(',')[0]);
  const geocoder = CSG.geocoders.find((g) => g.id === s.geocoder);
  try {
    const c = await findCandidate(geocoder, s.text, s.magicKey);
    if (!c) return toast(t('noResults'));
    const latlng = LF.latLng(c.location.y, c.location.x);
    map.setView(latlng, Math.max(map.getZoom(), s.geocoder === 'farm' ? 14 : 17));
    identifyAt(latlng, { zoom: true, preferLayer: GEOCODER_LAYER[s.geocoder] ?? null });
  } catch {
    toast(t('loadFailed'));
  }
}

const updateSuggestions = debounce(async () => {
  const q = input.value.trim();
  suggestCtl?.abort();
  if (!q) {
    const rec = recent.all();
    renderSuggestions(rec.length ? [{ title: t('recentSearches'), items: rec.map((r) => ({ label: r, action: () => { input.value = r; syncClear(); runSearch(r); } })) }] : []);
    return;
  }
  const intents = parseQuery(q, { loZone: loZone(map.getCenter().lng) });
  const local = intents.filter((i) => i.kind !== 'hint').slice(0, 3).map((i) => ({ label: t('suggestSearch', { q: describeIntent(i, getLang()) }), action: () => runSearch(q) }));
  const hints = intents.filter((i) => i.kind === 'hint').map((i) => ({ hint: true, label: t(i.key, i.vars) }));
  const placeItem = { label: t('suggestPlaces', { q }), action: () => runPlaceSearch(q) };
  const base = [{ items: [...local, ...hints] }];
  renderSuggestions([...base, { items: [placeItem] }]);
  if (q.length < 3 || intents.some((i) => i.kind === 'sg' || i.kind === 'point')) return;
  suggestCtl = new AbortController();
  const signal = suggestCtl.signal;
  const rs = await Promise.allSettled(CSG.geocoders.map((g) => suggest(g, q, { signal })));
  if (signal.aborted) return;
  // The CSG suggesters match the number and treat the name loosely: "648 Hilton" brings farm 648 in
  // Albany, Bethlehem and Boshof. Suggestions without the typed name are left out; the rest are
  // ordered by how many of its words they carry.
  const words = nameWords(intents);
  const remote = rs.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value)
    .map((s, i) => ({ s, i, k: words.filter((w) => s.text.toUpperCase().includes(w)).length }))
    .filter((x) => !words.length || x.k > 0)
    .sort((a, b) => b.k - a.k || a.i - b.i)
    .slice(0, 12)
    .map(({ s }) => ({ label: s.text, sub: t(GEOCODER_KIND[s.geocoder]), action: () => chooseCsgSuggestion(s) }));
  renderSuggestions([...base, { title: t('groupCsg'), items: remote }, { items: [placeItem] }]);
}, 250);

input.addEventListener('input', () => { syncClear(); updateSuggestions(); });
input.addEventListener('focus', () => { if (!input.value) updateSuggestions(); });
input.addEventListener('blur', () => setTimeout(closeSuggestions, 150));
input.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); if (list.hidden) updateSuggestions(); else moveActive(1); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); moveActive(-1); }
  else if (e.key === 'Escape') { closeSuggestions(); }
  else if (e.key === 'Enter' && active >= 0 && !list.hidden) { e.preventDefault(); const o = options[active]; closeSuggestions(); o.action(); }
});
$('#search-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = input.value.trim();
  if (q) runSearch(q);
});

function parcelItem(layer, attributes) {
  // Worded when drawn, so a list on screen follows a change of language.
  const d = () => describeParcel(attributes, layer, getLang());
  let biggest = attributes.GEOM_AREA;
  const item = {
    get title() { return d().title; },
    get sub() {
      const x = d();
      // Many erven carry an area worked out in degrees (see degreeAreaStretch), which the list cannot
      // check without the boundary, so it shows areas for the other kinds only.
      const area = layer !== LYR.ERVEN && Number.isFinite(item.area) ? fmtArea(item.area) : null;
      const parts = item.parts > 1 ? t('nParts', { n: item.parts }) : null;
      return [t(x.kindKey), x.divisionIsCode ? x.division : titleCase(x.division), x.province, area, parts].filter(Boolean).join(' · ');
    },
    layer, id: attributes.ID || null, oid: attributes.OBJECTID, oids: [attributes.OBJECTID], parts: 1, area: attributes.GEOM_AREA,
    select: () => selectFeature(layer, item.oid, { zoom: true, parts: item.parts > 1 ? { n: item.parts, area: item.area } : null }),
    /** Another polygon with the same SG code: the row stands for all of them and opens the largest. */
    merge(a) {
      item.parts++;
      item.oids.push(a.OBJECTID);
      item.area = Number.isFinite(item.area) && Number.isFinite(a.GEOM_AREA) ? item.area + a.GEOM_AREA : null;
      if (!(a.GEOM_AREA <= biggest)) { biggest = a.GEOM_AREA; item.oid = a.OBJECTID; }
    },
  };
  return item;
}

/**
 * Adds a search hit to a list and returns its row. The CSG keeps some farms as several polygons
 * that share one SG code (farm 878 FT has seven); they make one row, so the count is of properties.
 */
function addParcel(list, layer, attributes) {
  const same = attributes.ID ? list.find((it) => it.layer === layer && it.id === attributes.ID) : null;
  if (same) { same.merge(attributes); return same; }
  const it = parcelItem(layer, attributes);
  list.push(it);
  return it;
}

// The CSG answers a search 50 rows at a time per layer. A list that stops there says so, gives the full
// count where the CSG can count it, and offers the next 50.
const PAGE = 50;

async function countTotals(res, signal) {
  for (const g of res.groups.filter((x) => x.paged?.length)) {
    const counts = await Promise.all(g.paged.map((pg) => countWhere(pg.x.layer, pg.x.where, { signal }).catch(() => null)));
    if (signal.aborted) return;
    // The CSG counts polygons. Parts already merged into a row are taken off; parts still to come are not
    // known, so a farm in several parts on a later page can make the total a few too high.
    if (counts.every(Number.isFinite)) g.total = g.items.length + counts.reduce((a, c, i) => a + c - g.paged[i].offset, 0);
  }
  if (state.lastResults === res) renderResults(res);
}

async function showMore(res, g) {
  const signal = searchCtl?.signal;
  g.loadingMore = true;
  renderResults(res);
  const rs = await Promise.allSettled(g.paged.map((pg) => queryWhere(pg.x.layer, pg.x.where, { orderBy: pg.x.orderBy, count: PAGE, offset: pg.offset, opts: { signal } })));
  if (signal?.aborted) return;
  const added = new Set();
  rs.forEach((r, i) => {
    const pg = g.paged[i];
    if (r.status !== 'fulfilled') return;
    const feats = r.value.features || [];
    for (const f of feats) added.add(addParcel(g.items, pg.x.layer, f.attributes));
    pg.offset += feats.length;
    pg.done = !r.value.exceededTransferLimit || !feats.length;
  });
  g.paged = g.paged.filter((pg) => !pg.done);
  g.loadingMore = false;
  renderResults(res);
  showResultsOnMap(res, [...added], signal, { fit: false });
}

const viewKey = () => { const c = map.getCenter(); return `${map.getZoom()}/${c.lat.toFixed(6)}/${c.lng.toFixed(6)}`; };

/** Marks the listed parcels and farms on the map and, if asked, frames them. */
async function showResultsOnMap(res, items, signal, { fit = true } = {}) {
  const byLayer = new Map();
  for (const it of items) {
    if (it.layer === undefined || !Number.isFinite(it.oid)) continue;
    if (!byLayer.has(it.layer)) byLayer.set(it.layer, new Map());
    for (const oid of it.oids || [it.oid]) byLayer.get(it.layer).set(oid, it);
  }
  const bounds = LF.latLngBounds([]);
  for (const it of items) if (it.latlng) bounds.extend(it.latlng);
  const jobs = [];
  for (const [layer, its] of byLayer) {
    const ids = [...its.keys()];
    for (let i = 0; i < ids.length; i += 100) jobs.push(outlinesOf(layer, ids.slice(i, i + 100), { signal }).then((json) => ({ its, json })));
  }
  const rs = await Promise.allSettled(jobs);
  if (signal?.aborted || state.lastResults !== res) return;
  for (const r of rs) {
    if (r.status !== 'fulfilled') continue;
    for (const f of r.value.json.features || []) {
      const it = r.value.its.get(f.attributes.OBJECTID);
      const b = LF.latLngBounds([]);
      for (const ring of f.geometry?.rings || []) for (const [x, y] of ring) b.extend([y, x]);
      if (!it || !b.isValid()) continue;
      bounds.extend(b);
      LF.circleMarker(b.getCenter(), { pane: 'highlight', radius: 6, color: '#ffffff', weight: 2, fillColor: '#e0115f', fillOpacity: 0.9 })
        .bindTooltip(() => h('span', null, it.title), { direction: 'top', offset: [0, -6] })
        .on('click', () => it.select())
        .addTo(resultMarks);
    }
  }
  for (const it of items) {
    if (!it.latlng) continue;
    LF.circleMarker(it.latlng, { pane: 'highlight', radius: 6, color: '#ffffff', weight: 2, fillColor: '#e0115f', fillOpacity: 0.9 })
      .bindTooltip(() => h('span', null, it.title), { direction: 'top', offset: [0, -6] }).on('click', () => it.select()).addTo(resultMarks);
  }
  if (!bounds.isValid()) return;
  res.bounds = res.bounds ? res.bounds.extend(bounds) : bounds;
  if (fit && state.lastResults === res && state.selected === res.sel && viewKey() === res.view) map.fitBounds(bounds, fitOptions(16));
}

function renderResults(res) {
  state.lastResults = res;
  const pane = $('#pane-results');
  const total = res.groups.reduce((s, g) => s + g.items.length, 0);
  const capped = res.groups.some((g) => g.paged?.length || g.more);
  const known = res.groups.every((g) => !g.paged?.length || Number.isFinite(g.total));
  const all = res.groups.reduce((s, g) => s + (g.paged?.length ? g.total || 0 : g.items.length), 0);
  const tab = $('#tab-results span');
  fill(tab, t('tabResults'), total ? h('span', { class: 'count' }, total > 99 ? '99+' : capped ? `${total}+` : total) : null);
  fill(pane, 
    h('h2', { class: 'section-title', style: 'margin-top:0' }, t('resultsFor', { q: `“${res.query}”` })),
    res.intent ? h('p', { class: 'note' }, t('interpretedAs', { v: describeIntent(res.intent, getLang()) })) : null,
    res.loading ? h('p', { class: 'skeleton', role: 'status', id: 'search-status' }, searchingText(res)) : null,
    !res.loading && !total && res.stopped ? [
      h('p', { role: 'status' }, t(res.stopped === 'timeout' ? 'searchTimedOut' : 'searchFailed')),
      h('button', { type: 'button', class: 'btn small', onclick: () => runSearch(res.query) }, t('retry'))] : null,
    !res.loading && !total && !res.stopped ? [h('p', { role: 'status' }, t('noResults')), h('p', { class: 'note' }, t('noResultsTips')), exampleButtons()] : null,
    !res.loading && total && !capped ? h('p', { class: 'note', role: 'status' }, t('resultsCount', { n: total })) : null,
    !res.loading && total && capped ? h('p', { class: 'note warn-note', role: 'status' },
      known && all > total ? t('resultsCountOf', { n: fmtNum(total, 0), all: fmtNum(all, 0) }) : t('resultsCountPlus', { n: fmtNum(total, 0) })) : null,
    res.groups.filter((g) => g.items.length).map((g) => h('div', { class: 'result-group' },
      h('h3', null, t(g.titleKey)),
      g.items.map((it) => h('button', { type: 'button', class: 'result', onclick: it.select }, h('span', { class: 't' }, it.title), it.sub ? h('span', { class: 's' }, it.sub) : null)),
      g.more ? h('p', { class: 'note' }, t('resultsMore', { n: g.items.length })) : null,
      g.paged?.length ? h('button', { type: 'button', class: 'btn small', disabled: g.loadingMore || null, onclick: () => showMore(res, g) },
        g.loadingMore ? t('loading') : t('resultsShowMore', { n: PAGE })) : null,
    )),
  );
}

// The CSG can take 20 s or more on farm queries. The wait is shown as it grows,
// and a search that has not finished by the limit stops with a Retry button.
const SEARCH_SLOW_S = 10;
const SEARCH_LIMIT_S = 45;
let searchTick = null;

function searchingText(res) {
  const s = res.started ? Math.floor((Date.now() - res.started) / 1000) : 0;
  if (s >= SEARCH_SLOW_S) return t('searchingSlow', { s });
  if (s >= 3) return t('searchingFor', { s });
  return t('searching');
}

function watchSearch(res, ctl) {
  clearInterval(searchTick);
  res.started = Date.now();
  searchTick = setInterval(() => {
    if (ctl.signal.aborted || !res.loading) { clearInterval(searchTick); return; }
    const el = document.getElementById('search-status');
    if (el) el.textContent = searchingText(res);
    if (Date.now() - res.started >= SEARCH_LIMIT_S * 1000) {
      clearInterval(searchTick);
      res.loading = false;
      res.stopped = 'timeout';
      renderResults(res);
      ctl.abort();
    }
  }, 1000);
}

async function runSgSearch(code, signal) {
  const qs = buildQueries({ kind: 'sg', code });
  const rs = await Promise.allSettled(qs.map((q) => queryWhere(q.layer, q.where, { geometry: true, count: 5, opts: { signal } }).then((r) => (r.features || []).map((f) => ({ layer: q.layer, feature: f })))));
  return rs.filter((r) => r.status === 'fulfilled').flatMap((r) => r.value);
}

async function runPlaceSearch(q) {
  closeSuggestions();
  searchCtl?.abort();
  searchCtl = new AbortController();
  const res = { query: q, groups: [{ titleKey: 'groupPlaces', items: [] }], loading: true, sel: state.selected, view: viewKey() };
  showPanel('results');
  renderResults(res);
  res.groups[0].items = await placeItems(q, searchCtl.signal);
  res.loading = false;
  resultMarks.clearLayers();
  renderResults(res);
  showResultsOnMap(res, res.groups[0].items, searchCtl.signal);
}

// Nominatim is a volunteer service; when it fails, Bheka's own list of towns and suburbs answers instead.
const nominatimDown = createBreaker();
const placeFiles = new Map();
/** A place file, read and prepared once; a failed read is tried again next time. */
function placeFile(url, prepare = preparePlaces) {
  if (!placeFiles.has(url)) {
    placeFiles.set(url, fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url}: ${r.status}`);
      return r.json();
    }).then(prepare).catch((e) => { placeFiles.delete(url); throw e; }));
  }
  return placeFiles.get(url);
}
async function loadLocalPlaces(q) {
  const za = await placeFile(PLACES_URL);
  // The other SADC states: every state's towns, and the full list for the country in view or named.
  // They are extra: if they fail, South Africa's list still answers.
  const more = await placeFile(SADC_PLACES, (cat) => cat).then((cat) => {
    const c = map.getCenter();
    const files = [cat.towns, ...countriesFor(cat, q, { lat: c.lat, lon: c.lng }).map((code) => `${code}.json`)];
    return Promise.allSettled(files.map((f) => placeFile(sadcPlacesUrl(f))));
  }).then((got) => got.filter((x) => x.status === 'fulfilled').map((x) => x.value)).catch(() => []);
  return combinePlaces([za, ...more]);
}
const PLACE_ZOOM = { city: 12, town: 13, village: 14, hamlet: 15, locality: 15 };

async function placeItems(q, signal) {
  if (!nominatimDown.open) {
    try {
      return await nominatimItems(q, signal);
    } catch {
      if (signal.aborted) return [];
      nominatimDown.fail();
    }
  }
  setNotice('places', { text: () => t('placesFallback'), retry: () => { nominatimDown.reset(); setNotice('places', null); } });
  try {
    const found = searchPlaces(await loadLocalPlaces(q), q);
    return found.map((p) => {
      const latlng = LF.latLng(p.lat, p.lon);
      return { title: p.name, sub: [t(`placeKind_${p.kind}`), p.context].filter(Boolean).join(' · '), latlng, select: () => map.setView(latlng, PLACE_ZOOM[p.kind] ?? 16) };
    });
  } catch {
    return [];
  }
}

const SADC_CODES = 'za,ao,bw,km,cd,sz,ls,mg,mw,mu,mz,na,sc,tz,zm,zw';

async function nominatimItems(q, signal) {
  // The 16 SADC states, with places in view ranked first: Bheka's layers and cards cover all of them.
  const b = map.getBounds();
  const viewbox = [b.getWest(), b.getNorth(), b.getEast(), b.getSouth()].map((v) => v.toFixed(4)).join(',');
  const url = `${NOMINATIM}?${new URLSearchParams({ q, format: 'jsonv2', countrycodes: SADC_CODES, viewbox, limit: '6' })}`;
  const r = await fetch(url, { signal: withTimeout(signal, 8000), credentials: 'omit' });
  if (!r.ok) throw new Error(`Nominatim ${r.status}`);
  const json = await r.json();
  setNotice('places', null);
  return json.map((p) => ({
    title: p.name || p.display_name.split(',')[0],
    sub: p.display_name,
    latlng: LF.latLng(Number(p.lat), Number(p.lon)),
    select: () => {
      const bb = p.boundingbox?.map(Number);
      const latlng = LF.latLng(Number(p.lat), Number(p.lon));
      if (bb && bb.length === 4 && (bb[1] - bb[0] > 0.002 || bb[3] - bb[2] > 0.002)) map.fitBounds([[bb[0], bb[2]], [bb[1], bb[3]]], fitOptions(17));
      else { map.setView(latlng, 18); identifyAt(latlng); }
    },
  }));
}

async function runSearch(q) {
  closeSuggestions();
  input.blur();
  recent.add(q);
  searchCtl?.abort();
  searchCtl = new AbortController();
  resultMarks.clearLayers();
  const signal = searchCtl.signal;
  const intents = parseQuery(q, { loZone: loZone(map.getCenter().lng) });
  if (!intents.length) return;
  const first = intents[0];

  if (first.kind === 'hint') {
    renderResults({ query: q, intent: null, groups: [], loading: false });
    showPanel('results');
    toast(t(first.key, first.vars));
    return;
  }
  if (first.kind === 'point') {
    const latlng = LF.latLng(first.lat, first.lon);
    const go = () => { map.setView(latlng, Math.max(17, map.getZoom())); identifyAt(latlng); };
    const where = `${fmtDms(first.lat, 'N', 'S')} ${fmtDms(first.lon, 'E', 'W')}`;
    // The Results tab shows the point too, so its count never speaks for an earlier search.
    renderResults({ query: q, intent: first, loading: false, groups: [{ titleKey: 'groupPoint', items: [{ title: where, sub: first.lo ? `Lo${first.lo.cm} Y ${fmtNum(first.lo.y, 2)} · X ${fmtNum(first.lo.x, 2)}` : first.utm ? `UTM ${first.utm.zone}${first.utm.hemi} E ${fmtNum(first.utm.e, 1)} · N ${fmtNum(first.utm.n, 1)}` : null, select: go }] }] });
    go();
    toast(first.zoneAssumed ? t('loZoneAssumed', { lo: first.lo.cm, v: where }) : t('interpretedAs', { v: where }));
    return;
  }

  // The parcel and view when the search started: results are framed unless the user has picked
  // another parcel or moved the map while the outlines were loading.
  const res = { query: q, intent: first, groups: [], loading: true, sel: state.selected, view: viewKey() };
  showPanel('results');
  renderResults(res);
  watchSearch(res, searchCtl);

  if (first.kind === 'sg') {
    const hits = await runSgSearch(first.code, signal).catch(() => []);
    if (signal.aborted) return;
    if (hits.length === 1) { selectParcel(hits[0].layer, hits[0].feature); res.loading = false; res.groups = [{ titleKey: 'groupParcels', items: [parcelItem(hits[0].layer, hits[0].feature.attributes)] }]; renderResults(res); return; }
    res.groups = [{ titleKey: 'groupParcels', items: hits.map((x) => ({ ...parcelItem(x.layer, x.feature.attributes), select: () => selectParcel(x.layer, x.feature) })) }];
    res.loading = false;
    renderResults(res);
    return;
  }

  const parcels = [], townships = [], farms = [];
  const paged = []; // result sets that stopped at a page: { x, into, offset }
  let townMore = false;
  let failed = 0;
  const seenTown = new Set();
  for (const intent of intents) {
    const qs = buildQueries(intent);
    const rs = await Promise.allSettled(qs.map((x) => queryWhere(x.layer, x.where, { orderBy: x.orderBy, count: PAGE, opts: { signal } }).then((r) => ({ q: x, r }))));
    if (signal.aborted) return;
    for (const r of rs) {
      if (r.status !== 'fulfilled') { failed++; continue; }
      const { q: x, r: json } = r.value;
      const feats = json.features || [];
      if (json.exceededTransferLimit) {
        if (x.township) townMore = true;
        else paged.push({ x, into: intent.kind === 'name' ? farms : parcels, offset: feats.length });
      }
      for (const f of feats) {
        if (x.township) {
          const code = f.attributes.TOWN_CODE;
          if (seenTown.has(code)) continue;
          seenTown.add(code);
          townships.push({
            title: titleCase(f.attributes.TAG_VALUE),
            sub: `${t('kindTownship')} · ${code}`,
            select: async () => {
              try {
                const e = await extentOf(LYR.TOWNSHIP, `TOWN_CODE = '${String(code).replace(/[^A-Z0-9]/gi, '')}'`);
                const x2 = e.extent;
                map.fitBounds([[x2.ymin, x2.xmin], [x2.ymax, x2.xmax]], fitOptions(17));
                if (isMobile()) setSheet('peek');
              } catch { toast(t('loadFailed')); }
            },
          });
        } else {
          addParcel(intent.kind === 'name' ? farms : parcels, x.layer, f.attributes);
        }
      }
    }
    if (intent.kind !== 'name' && parcels.length) break;
  }

  let places = [];
  if (!parcels.length && !townships.length && !farms.length) {
    // Fall back to the CSG's own locators, then to OpenStreetMap places.
    const cands = await Promise.allSettled(CSG.geocoders.filter((g) => g.id !== 'sg').map((g) => findCandidate(g, q, null, { signal }).then((c) => (c && c.score >= 90 ? { g, c } : null))));
    if (signal.aborted) return;
    for (const r of cands) {
      if (r.status !== 'fulfilled' || !r.value) continue;
      const { g, c } = r.value;
      parcels.push({
        title: c.address,
        sub: t(GEOCODER_KIND[g.id]),
        select: () => { const ll = LF.latLng(c.location.y, c.location.x); map.setView(ll, 17); identifyAt(ll, { zoom: true, preferLayer: GEOCODER_LAYER[g.id] ?? null }); },
      });
    }
    places = await placeItems(q, signal);
    if (signal.aborted) return;
  }

  res.loading = false;
  // No match only means something when the CSG answered every query.
  if (failed) res.stopped = 'failed';
  res.groups = [
    { titleKey: 'groupParcels', items: parcels, paged: paged.filter((pg) => pg.into === parcels) },
    { titleKey: 'groupTownships', items: townships, more: townMore },
    { titleKey: 'groupFarms', items: farms, paged: paged.filter((pg) => pg.into === farms) },
    { titleKey: 'groupPlaces', items: places },
  ];
  resultMarks.clearLayers();
  renderResults(res);
  const total = parcels.length + townships.length + farms.length + places.length;
  if (total === 1) { (parcels[0] || townships[0] || farms[0] || places[0]).select(); return; }
  if (paged.length) countTotals(res, signal);
  showResultsOnMap(res, [...parcels, ...farms, ...places], signal);
}

// ---------------------------------------------------------------- layers pane

function scaleAt(zoom) {
  return 591657527.591555 / 2 ** zoom;
}

const DEFAULT_LAYERS = LAYER_GROUPS.flatMap((g) => g.layers.filter((l) => l.on).map((l) => l.id));
const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function layersOnCount() {
  return LAYER_GROUPS.reduce((n, g) => n + g.layers.filter((l) => state.layersOn.has(l.id)).length, 0)
    + (state.water ? 1 : 0) + refs.reduce((n, r) => n + r.state.on.size, 0);
}

function layersAtDefault() {
  return !state.water && refs.every((r) => !r.state.on.size)
    && DEFAULT_LAYERS.every((id) => state.layersOn.has(id))
    && LAYER_GROUPS.every((g) => g.layers.every((l) => l.on || !state.layersOn.has(l.id)));
}

function layersStatus() {
  return h('p', { class: 'layer-count', id: 'layers-status' }, t('layersOnCount', { n: fmtNum(layersOnCount(), 0) }),
    layersAtDefault() ? null : [' · ', h('button', { type: 'button', class: 'link-btn', id: 'layers-reset', onclick: resetLayers }, t('layersReset'))]);
}

/** Puts the count and the Reset link in step without redrawing the pane, so focus stays on the tick box. */
function updateLayersStatus() {
  const el = $('#layers-status');
  if (!el) return;
  const fresh = layersStatus();
  if (fresh.textContent !== el.textContent) el.replaceWith(fresh);
}

function resetLayers() {
  state.layersOn = new Set(DEFAULT_LAYERS);
  settings.set('layers', [...state.layersOn]);
  csgLayer.redraw();
  if (state.water) setWater(false);
  for (const r of refs) for (const id of [...r.state.on]) r.setOn(id, false);
  state.layerFilter = '';
  // The usual layers are no task's layers.
  setPresetState(null, null);
  renderLayersPane();
  proc.renderLegend();
  report.refresh();
  announce(t('layersResetDone'));
}

// ---------------------------------------------------------------- tasks ("What do you want to do?")

function setPresetState(id, region) {
  state.preset = id;
  state.presetRegion = region;
  settings.set('preset', id);
  settings.set('presetRegion', region);
  for (const b of $$('.preset')) b.setAttribute('aria-pressed', String(b.dataset.preset === id));
}

/** Switch a reference set's layers to exactly these. */
async function refsTo(r, ids) {
  try { await r.ensureCatalogue(); } catch { return; }
  const want = new Set(ids.filter((id) => r.meta(id)));
  for (const id of [...r.state.on]) if (!want.has(id)) r.setOn(id, false);
  for (const id of want) if (!r.state.on.has(id)) r.setOn(id, true);
}

/**
 * One tap: the CSG, water, reference and tender layers the task needs, and the site report on
 * the card. KZN and national reference layers follow the property on the card and the view.
 */
function applyPreset(id) {
  const pr = presetById(id);
  if (!pr) return;
  const view = currentViewRegion();
  const subject = state.subjectKzn === true ? 'kzn' : state.subjectKzn === false ? 'sa' : null;
  const region = !subject ? view : !view || view === subject ? subject : 'both';
  setPresetState(id, region);
  state.layersOn = new Set(pr.csg);
  settings.set('layers', [...state.layersOn]);
  csgLayer.redraw();
  if (state.water !== pr.water) setWater(pr.water);
  proc.setLayers(pr.proc);
  const want = presetRefs(pr, region);
  Promise.all(refs.map((r) => refsTo(r, want[r.id] || []))).then(() => updateLayersStatus());
  if (!$('#pane-layers').hidden) renderLayersPane(); else updateLayersStatus();
  proc.renderLegend();
  const onCard = !!document.getElementById('site-report');
  report.refresh();
  if (!onCard) {
    toast(`${t('presetApplied', { name: t(`preset_${id}`) })} ${t(region ? 'presetTapHint' : 'presetZoomHint')}`, 6000);
    if (isMobile()) setSheet('peek');
  }
  announce(t('presetApplied', { name: t(`preset_${id}`) }));
}

function currentViewRegion() {
  const b = map.getBounds();
  return viewRegion([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
}

/** Switch on a task's KZN or national layers for a region, leaving the rest as they are. */
function addPresetRefs(pr, region) {
  const want = presetRefs(pr, region);
  for (const r of refs) {
    if (r.id === 'sadc') continue;
    for (const id of want[r.id] || []) if (!r.state.on.has(id)) r.ensureCatalogue().then(() => { if (r.meta(id) && !r.state.on.has(id)) r.setOn(id, true); updateLayersStatus(); }).catch(() => {});
  }
}

// A task chosen at a wide view loads its facility layers once the map is zoomed in, and a
// task's layers follow the map into the other region (KwaZulu-Natal or the rest of the country).
map.on('moveend', () => {
  const pr = presetById(state.preset);
  if (!pr || state.presetRegion === 'both') return;
  const region = currentViewRegion();
  if (!region || region === state.presetRegion) return;
  setPresetState(state.preset, state.presetRegion ? 'both' : region);
  addPresetRefs(pr, region);
});

function clearPreset() {
  setPresetState(null, null);
  report.refresh();
}

/** A property in the other region: swap the task's KZN and national layers, leaving the user's own choices. */
function syncPresetRegion(inKzn) {
  state.subjectKzn = inKzn;
  const pr = presetById(state.preset);
  const region = inKzn ? 'kzn' : 'sa';
  if (!pr || state.presetRegion === 'both' || state.presetRegion === region) return;
  if (state.presetRegion) {
    const other = inKzn ? 'sa' : 'kzn';
    const r = refs.find((x) => x.id === other);
    for (const id of presetRefs(pr, other)[other]) if (r.state.on.has(id)) r.setOn(id, false);
  }
  setPresetState(state.preset, region);
  addPresetRefs(pr, region);
  updateLayersStatus();
}

/** Shows only the layer rows, themes and groups whose names hold the filter text; a matching group or theme shows all its rows. */
function applyLayerFilter() {
  const pane = $('#pane-layers');
  const q = fold(state.layerFilter).trim();
  let shown = 0;
  for (const fs of pane.querySelectorAll('fieldset.layer-group')) {
    const groupHit = !q || fold(fs.querySelector('legend')?.textContent).includes(q);
    let n = 0;
    const show = (row, hit) => { row.hidden = !hit; if (hit) n += 1; };
    const themes = [...fs.querySelectorAll('details.kzn-theme')];
    for (const d of themes) {
      const themeHit = groupHit || fold(d.querySelector('summary')?.textContent).includes(q);
      const before = n;
      for (const r of d.querySelectorAll('.layer-row')) show(r, themeHit || fold(r.textContent).includes(q));
      d.hidden = n === before && !!q;
      // Opened for the filter only, and closed again when it is cleared.
      if (q && n > before && !d.open) { d.dataset.filterOpened = '1'; d.open = true; }
      if (!q && d.dataset.filterOpened) { delete d.dataset.filterOpened; d.open = false; }
    }
    for (const r of fs.querySelectorAll('.layer-row')) if (!r.closest('details.kzn-theme')) show(r, groupHit || fold(r.textContent).includes(q));
    for (const p of fs.querySelectorAll(':scope > .note, :scope > .range-row, :scope > .basemaps, :scope > .actions')) p.hidden = !!q && !groupHit;
    fs.hidden = !!q && !n && !groupHit;
    shown += n;
  }
  const none = $('#layer-filter-none');
  if (none) none.hidden = !q || shown > 0;
}

function renderLayersPane() {
  const pane = $('#pane-layers');
  const scale = scaleAt(map.getZoom());
  fill(pane,
    h('div', { class: 'layer-tools' },
      h('label', { class: 'field' }, h('span', { class: 'sr-only' }, t('layerFilter')),
        h('input', { type: 'search', id: 'layer-filter', value: state.layerFilter || '', placeholder: t('layerFilterHint'), 'aria-label': t('layerFilter'), autocomplete: 'off',
          oninput: (e) => { state.layerFilter = e.target.value; applyLayerFilter(); } })),
      layersStatus(),
      h('p', { class: 'note', id: 'layer-filter-none', hidden: true }, t('layerFilterNone')),
    ),
    h('fieldset', { class: 'layer-group presets-group' },
      h('legend', null, t('presetsTitle')),
      presetButtons(state.preset, applyPreset)),
    h('fieldset', { class: 'layer-group' },
      h('legend', null, t('layersBasemap')),
      h('div', { class: 'basemaps' }, BASEMAPS.map((b) => h('label', null,
        h('input', { type: 'radio', name: 'basemap', value: b.id, checked: state.basemap === b.id || null, onchange: () => { setBasemap(b.id); writeHash(); } }),
        t(b.key)))),
      h('div', { class: 'range-row' },
        h('label', { for: 'opacity' }, t('cadastreOpacity')),
        h('input', { type: 'range', id: 'opacity', min: '0.2', max: '1', step: '0.1', value: String(state.opacity), oninput: (e) => { state.opacity = Number(e.target.value); csgLayer.setOpacity(state.opacity); settings.set('opacity', state.opacity); } })),
    ),
    h('fieldset', { class: 'layer-group' },
      h('legend', null, t('grpWater')),
      h('label', { class: 'layer-row' },
        h('input', { type: 'checkbox', id: 'water-layer', checked: state.water || null, onchange: (e) => { setWater(e.target.checked); updateLayersStatus(); } }),
        h('span', { class: 'swatch water', 'aria-hidden': 'true' }),
        h('span', null, t('lyrSurfaceWater'))),
      h('p', { class: 'note' }, t('waterLayerNote')),
    ),
    LAYER_GROUPS.map((g) => h('fieldset', { class: 'layer-group' },
      h('legend', null, t(g.key)),
      g.layers.map((l) => h('label', { class: 'layer-row' },
        h('input', { type: 'checkbox', checked: state.layersOn.has(l.id) || null, onchange: (e) => {
          if (e.target.checked) state.layersOn.add(l.id); else state.layersOn.delete(l.id);
          settings.set('layers', [...state.layersOn]);
          csgLayer.redraw();
          proc.renderLegend();
          updateLayersStatus();
        } }),
        h('span', { class: `swatch${l.hatch ? ' hatch' : ''}${l.dash ? ' dash' : ''}${l.point ? ' point' : ''}`, style: `color:${l.color}`, 'aria-hidden': 'true' }),
        h('span', null, t(l.key)),
        l.minScale && scale > l.minScale ? h('span', { class: 'scale-note' }, t('zoomInToSee')) : null,
      )),
    )),
    refs.map((r) => r.section()),
  );
  applyLayerFilter();
}
map.on('zoomend', () => { if (!$('#pane-layers').hidden) renderLayersPane(); });
// The reference sets redraw their own sections (a layer loads, a theme opens): keep the filter and the count in step.
new MutationObserver((recs) => {
  if ($('#pane-layers').hidden || recs.every((r) => r.target.closest?.('.layer-tools'))) return;
  updateLayersStatus();
  if (state.layerFilter) applyLayerFilter();
}).observe($('#pane-layers'), { childList: true, subtree: true });
$('#tab-layers').addEventListener('click', renderLayersPane);

// ---------------------------------------------------------------- saved pane

function renderSavedPane() {
  const pane = $('#pane-saved');
  const items = saved.all();
  if (!items.length) {
    fill(pane, h('p', { class: 'note' }, t('savedEmpty')));
    return;
  }
  fill(pane, 
    items.map((it) => h('div', { class: 'saved-item' },
      h('button', { type: 'button', class: 'result', onclick: () => openSaved(it) },
        h('span', { class: 't' }, it.title),
        h('span', { class: 's' }, [it.id, fmtDate(it.savedAt)].filter(Boolean).join(' · '))),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('remove')}: ${it.title}`, title: t('remove'), onclick: () => { saved.remove(it.key); renderSavedPane(); if (state.selected?.key === it.key) renderProperty(state.selected); } }, icon('i-x')),
    )),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn', onclick: () => download('saved-properties.csv', savedToCSV(items), 'text/csv') }, icon('i-download'), t('exportSaved')),
      h('button', { type: 'button', class: 'btn', onclick: () => { if (confirm(t('confirmClear'))) { saved.clear(); renderSavedPane(); } } }, t('clearSaved')),
    ),
  );
}

async function openSaved(it) {
  if (it.id) {
    const hits = await runSgSearch(it.id).catch(() => []);
    if (hits.length) return selectParcel(hits[0].layer, hits[0].feature);
  }
  if (it.layer !== undefined && it.objectId) return selectFeature(it.layer, it.objectId, { zoom: true });
  map.setView([it.lat, it.lon], 17);
  identifyAt(LF.latLng(it.lat, it.lon));
}

// ---------------------------------------------------------------- help pane

let installPrompt = null;
const device = detectPlatform({ ua: navigator.userAgent, platform: navigator.platform, maxTouchPoints: navigator.maxTouchPoints });
const installBtn = $('#install-btn');
function updateInstall() {
  installBtn.hidden = isStandalone(window) || !(installPrompt || canInstall(device));
}
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; updateInstall(); renderHelpPane(); });
window.addEventListener('appinstalled', () => { installPrompt = null; updateInstall(); toast(t('installDone')); });
async function install() {
  if (!installPrompt) { openPage('install'); return; }
  const p = installPrompt;
  installPrompt = null;
  await p.prompt();
  updateInstall();
  renderHelpPane();
}
installBtn.addEventListener('click', install);

/** The install page: this device's steps first, and a direct button where the browser offers one. */
function fillInstall(body) {
  const list = body.querySelector('.install-list');
  const mine = list?.querySelector(`[data-os="${device.os}"]`);
  if (mine) { mine.classList.add('here'); list.prepend(mine); }
  const now = body.querySelector('#install-now');
  if (isStandalone(window)) fill(now, h('p', { class: 'note' }, t('installDone')));
  else if (installPrompt) fill(now, h('p', null, h('button', { type: 'button', class: 'btn primary', id: 'install-now-btn', onclick: () => { dialog.close(); install(); } }, icon('i-install'), t('installApp'))));
}

// Files opened with the installed app (manifest file_handlers) go into My map.
if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async (params) => {
    if (!params.files?.length) return;
    const files = await Promise.all(params.files.map((f) => f.getFile()));
    showPanel('session');
    session.importFiles(files);
  });
}

function renderHelpPane() {
  const pane = $('#pane-help');
  const ex = (label, text) => h('li', null, h('strong', null, label), ' – ', h('button', { type: 'button', class: 'link', onclick: () => { input.value = text; syncClear(); runSearch(text); } }, text));
  fill(pane, 
    h('div', { class: 'prose' },
      getLang() !== 'en' ? h('p', { class: 'note' }, t('englishOnly')) : null,
      h('h3', null, 'Searching'),
      h('ul', null,
        ex('Erf and township', 'Erf 648 Hilton'),
        ex('Portion or remainder of an erf', 'RE/648 Hilton'),
        ex('Farm portion with registration division', 'Portion 2 of farm 878 FT'),
        ex('Farm by name', 'Elands Kop'),
        ex('21-digit SG code', 'N0FT01400000064800000'),
        ex('Latitude, longitude', '-29.5550, 30.3050'),
        ex('Degrees, minutes, seconds', `29°33'18"S 30°18'18"E`),
        ex('Lo coordinates', 'Lo31 Y 67360.91 X 3270981.73'),
      ),
      h('p', null, 'Suggestions from the CSG\'s own search appear as you type. Street addresses and place names are searched in OpenStreetMap when you choose "Search places and addresses".'),
      h('h3', null, 'On the map'),
      h('ul', null,
        h('li', null, 'Tap or click a property to see its details. Erven appear from about 1:30 000, farm portions from 1:1 000 000.'),
        h('li', null, '"My location" finds the property you are standing on. "Measure" gives distances and areas.'),
        h('li', null, 'My map holds placemarks, paths, polygons and circles you draw, properties you add and files you import (KML, KMZ, GeoJSON, GPX, CSV). It measures lengths, areas and elevation profiles and exports to KML, GeoJSON, GPX, DXF and CSV. Nothing is stored: export before you close the tab.'),
        h('li', null, 'A quick project in My map demarcates an area (0,1 ha to 2 500 ha), generates contours from 40 m to 1 m, loads the parcels inside it and exports only what lies inside the area. The contours come from SRTM heights and are indicative only.'),
        h('li', null, 'Switch layers and the base map in the Layers tab. Servitudes, beacons, trig beacons, mineral rights and sectional schemes are available.'),
      ),
      h('h3', null, 'Questions'),
      h('details', null, h('summary', null, 'What is an SG code?'), h('div', { class: 'inner' }, h('p', null, 'The 21-character code the Surveyor-General gives each land parcel: office letter, registration division (3), township (4, zeros for farms), parcel number (8) and portion (5). Quote it when you ask the SG office or Deeds Office for records.'))),
      h('details', null, h('summary', null, 'Why does the boundary not line up with the photo?'), h('div', { class: 'inner' }, h('p', null, 'Much of the digital cadastre was digitised from compilation sheets, and aerial photos have their own errors. Differences of a few metres are common, more in rural areas. Only the SG diagram and a land surveyor can settle where a boundary is.'))),
      h('details', null, h('summary', null, 'Who owns this property? What is it zoned?'), h('div', { class: 'inner' }, h('p', null, 'Ownership is held by the Deeds Office, not the Surveyor-General, so it is not shown here. Zoning and municipal valuations come from the municipality named in the property details.'))),
      h('details', null, h('summary', null, 'How do I use the DXF in CAD?'), h('div', { class: 'inner' }, h('p', null, 'The DXF is in metres in the Lo zone shown, drawn as x = −Y and y = −X so north is up. Corner letters match the boundary schedule.'))),
      h('h3', null, 'Guides'),
      h('p', null, h('a', { href: 'guides/' }, 'Guides to erven, farms, SG codes and Lo coordinates'), ' · ', h('a', { href: 'municipalities/' }, 'Municipalities by province')),
      h('h3', null, 'Keyboard'),
      h('p', null, t('helpKeys')),
      h('h3', null, t('installApp')),
      isStandalone(window) ? h('p', null, t('installDone'))
        : h('p', null, installPrompt ? h('button', { type: 'button', class: 'btn primary', onclick: install }, icon('i-install'), t('installApp')) : null, ' ',
          h('button', { type: 'button', class: 'link', 'data-page': 'install' }, t('installHow'))),
      h('div', { class: 'mobile-footer' },
        h('h3', null, t('aboutSite')),
        h('p', { class: 'credits' }),
        h('p', null, ['about', 'data', 'privacy', 'accessibility', 'disclaimer'].map((pg, i) => [i ? ' · ' : '', h('button', { type: 'button', class: 'link', 'data-page': pg }, t({ about: 'footerAbout', data: 'footerData', privacy: 'footerPrivacy', accessibility: 'footerAccess', disclaimer: 'footerDisclaimer' }[pg]))])),
      ),
    ),
  );
  renderCredits();
}

// ---------------------------------------------------------------- map tools

$('#btn-centre').addEventListener('click', () => identifyAt(map.getCenter()));
$('#map').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.id === 'map') { e.preventDefault(); identifyAt(map.getCenter()); }
});
$('#map').addEventListener('focus', () => $('.map-wrap').classList.add('show-crosshair'));
$('#map').addEventListener('blur', () => $('.map-wrap').classList.remove('show-crosshair'));

let locCircle = null;
$('#btn-locate').addEventListener('click', () => {
  if (!navigator.geolocation) return toast(t('locateFailed'));
  toast(t('locating'));
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const ll = LF.latLng(pos.coords.latitude, pos.coords.longitude);
      if (locCircle) map.removeLayer(locCircle);
      locCircle = LF.circle(ll, { radius: pos.coords.accuracy, color: '#1a73e8', weight: 1, fillOpacity: 0.08, interactive: false }).addTo(map);
      map.setView(ll, 18);
      identifyAt(ll);
    },
    () => toast(t('locateFailed')),
    { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
  );
});

const measureBtn = $('#btn-measure');
function setMeasure(on) {
  if (on) session.cancelDraw();
  if (on) measure.start(); else measure.stop();
  measureBtn.setAttribute('aria-pressed', String(on));
  $('#measure-box').hidden = !on;
  if (on && isMobile()) setSheet('peek');
}
measureBtn.addEventListener('click', () => setMeasure(!measure.active));
$('#measure-undo').addEventListener('click', () => measure.undo());
$('#measure-clear').addEventListener('click', () => measure.clear());
// Copies the readout and the points in Lo, so a measured line can go straight into a report or a spreadsheet.
$('#measure-copy').addEventListener('click', () => {
  const { points } = measure.shape;
  if (!points.length) return;
  const lo = toLo(points[0].lat, points[0].lng).lo;
  const rows = points.map((p, i) => { const c = toLo(p.lat, p.lng, lo); return [i + 1, sheetNum(c.y), sheetNum(c.x)].join('\t'); });
  copyText([plain($('#measure-box .measure-result').textContent), `#\tY (Lo${lo})\tX (Lo${lo})`, ...rows].join('\n'), t('copiedWhat', { what: t('measure') }));
});
$('#measure-done').addEventListener('click', () => setMeasure(false));
$('#measure-save').addEventListener('click', () => {
  const { points, closed } = measure.shape;
  const f = session.addMeasured(points, closed);
  if (f) setMeasure(false);
});

const fsBtn = $('#btn-fullscreen');
if (!document.fullscreenEnabled) fsBtn.hidden = true;
fsBtn.addEventListener('click', () => {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen().catch(() => {});
});

// Pointer coordinates (desktop).
const coordsEl = $('#coords');
let coordsFrame = 0;
map.on('mousemove', (e) => {
  if (coordsFrame) return;
  coordsFrame = requestAnimationFrame(() => {
    coordsFrame = 0;
    const { lat, lng } = e.latlng;
    if (lat > -36 && lat < -21 && lng > 15 && lng < 34) {
      const lo = toLo(lat, lng);
      coordsEl.textContent = `${fmtNum(lat, 5)}; ${fmtNum(lng, 5)}  ·  Lo${lo.lo} Y ${fmtNum(lo.y, 0)} X ${fmtNum(lo.x, 0)}`;
    } else coordsEl.textContent = '';
  });
});
map.on('mouseout', () => { coordsEl.textContent = ''; });

// ---------------------------------------------------------------- global keys

document.addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  if (e.key === '/' && !typing) { e.preventDefault(); input.focus(); input.select(); }
  if (e.key === 'Escape') {
    if (measure.active) setMeasure(false);
    closeMenus();
  }
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.menu')) closeMenus();
});

// ---------------------------------------------------------------- start

function start() {
  const hash = readHash();
  if (hash.basemap && BASEMAPS.some((b) => b.id === hash.basemap)) setBasemap(hash.basemap);
  const last = validView(settings.get('view', null));
  if (hash.view) map.setView([hash.view.lat, hash.view.lon], hash.view.zoom);
  else if (last) map.setView([last.lat, last.lon], last.zoom);
  else map.fitBounds(SA_BOUNDS);

  renderWelcome();
  renderLayersPane();
  renderSavedPane();
  renderHelpPane();
  updateInstall();
  setSheet('peek');
  checkService();
  proc.restore();
  proc.renderLegend();
  refs.forEach((r) => r.restore());
  applyHash(hash, { initial: true });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

start();

// Exposed for automated browser tests only.
window.__slpf = { map, state, runSearch, identifyAt, proc, kzn, refs, session };
