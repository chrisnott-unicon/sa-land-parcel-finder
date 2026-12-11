// Leaflet layer that draws the CSG map service as one server-rendered image
// for the current view, so symbols match the official viewer (township labels: see exportImageUrl).
// One image is asked for at a time: a newer view or layer choice cancels the request before it, since
// the server answers each in 2 to 10 s and a queue of stale images would hold the map on the old one.

import { exportImageUrl } from './arcgis.js';

// Wait this long after the last move, or the last layer switched, before asking for an image.
const MOVE_WAIT_MS = 120;
const SWITCH_WAIT_MS = 300;

export function createCsgLayer({ getLayers, opacity = 0.9, pane = 'csg', onLoad, onError, onBusy }) {
  const LF = window.L;
  const CsgLayer = LF.Layer.extend({
    onAdd(map) {
      this._map = map;
      this._seq = 0;
      this._opacity = opacity;
      map.on('moveend resize', this._onMove, this);
      this._update();
    },
    onRemove(map) {
      map.off('moveend resize', this._onMove, this);
      clearTimeout(this._timer);
      this._cancel();
      this._drop(this._overlay, 0);
      this._overlay = null;
    },
    setOpacity(o) {
      this._opacity = o;
      if (this._overlay) this._overlay.setOpacity(o);
    },
    /** Draw again once the layer switches settle; now: at once (retry, back online). */
    redraw({ now = false } = {}) {
      if (now) { clearTimeout(this._timer); this._update(); } else this._schedule(SWITCH_WAIT_MS);
    },
    _onMove() {
      this._schedule(MOVE_WAIT_MS);
    },
    _schedule(ms) {
      clearTimeout(this._timer);
      this._timer = setTimeout(() => this._update(), ms);
    },
    _cancel() {
      if (this._ctl) { this._ctl.abort(); this._ctl = null; onBusy?.(false); }
    },
    _drop(overlay, delay) {
      if (!overlay) return;
      setTimeout(() => {
        this._map?.removeLayer(overlay);
        URL.revokeObjectURL(overlay._csgUrl);
      }, delay);
    },
    _update() {
      const map = this._map;
      if (!map) return;
      const layers = getLayers();
      const seq = ++this._seq;
      this._cancel();
      if (!layers.length) {
        this._drop(this._overlay, 0);
        this._overlay = null;
        return;
      }
      const bounds = map.getBounds();
      const size = map.getSize();
      if (!size.x || !size.y) return;
      const crs = map.options.crs;
      const sw = crs.project(bounds.getSouthWest());
      const ne = crs.project(bounds.getNorthEast());
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      const params = {
        bbox: [sw.x, sw.y, ne.x, ne.y],
        width: Math.round(size.x * ratio),
        height: Math.round(size.y * ratio),
        dpi: Math.round(96 * ratio),
        layers,
      };
      const ctl = new AbortController();
      this._ctl = ctl;
      onBusy?.(true);
      const load = async (plain) => {
        const src = exportImageUrl({ ...params, plain });
        let url = null;
        try {
          const r = await fetch(src, { credentials: 'omit', signal: ctl.signal });
          const blob = r.ok ? await r.blob() : null;
          // The service reports a refused request as JSON, not as an HTTP error.
          if (!blob || !blob.type.startsWith('image/')) throw new Error(`CSG export: HTTP ${r.status} ${blob?.type || ''}`);
          url = URL.createObjectURL(blob);
          const img = new Image();
          img.alt = '';
          img.dataset.src = src;
          img.src = url;
          await img.decode();
          if (seq !== this._seq || !this._map) { URL.revokeObjectURL(url); return; }
          const overlay = LF.imageOverlay(img, bounds, { opacity: this._opacity, pane, interactive: false });
          overlay._csgUrl = url;
          overlay.addTo(map);
          this._drop(this._overlay, 150);
          this._overlay = overlay;
          this._ctl = null;
          onBusy?.(false);
          onLoad?.();
        } catch (e) {
          if (url) URL.revokeObjectURL(url);
          if (e.name === 'AbortError' || seq !== this._seq) return;
          // A request with drawing options can be refused where the plain one is not.
          if (!plain) { load(true); return; }
          this._ctl = null;
          onBusy?.(false);
          onError?.();
        }
      };
      load(false);
    },
  });
  return new CsgLayer();
}
