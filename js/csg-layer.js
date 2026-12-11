// Leaflet layer that draws the CSG map service as one server-rendered image
// for the current view, so symbols match the official viewer (township labels: see exportImageUrl).

import { exportImageUrl } from './arcgis.js';

export function createCsgLayer({ getLayers, opacity = 0.9, pane = 'csg', onLoad, onError }) {
  const LF = window.L;
  const CsgLayer = LF.Layer.extend({
    onAdd(map) {
      this._map = map;
      this._seq = 0;
      this._opacity = opacity;
      map.on('moveend resize', this._schedule, this);
      this._update();
    },
    onRemove(map) {
      map.off('moveend resize', this._schedule, this);
      clearTimeout(this._timer);
      if (this._overlay) map.removeLayer(this._overlay);
      this._overlay = null;
    },
    setOpacity(o) {
      this._opacity = o;
      if (this._overlay) this._overlay.setOpacity(o);
    },
    redraw() {
      this._update();
    },
    _schedule() {
      clearTimeout(this._timer);
      this._timer = setTimeout(() => this._update(), 120);
    },
    _update() {
      const map = this._map;
      if (!map) return;
      const layers = getLayers();
      const seq = ++this._seq;
      if (!layers.length) {
        if (this._overlay) map.removeLayer(this._overlay);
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
      const load = (plain) => {
        const img = new Image();
        img.alt = '';
        img.decoding = 'async';
        img.onload = () => {
          if (seq !== this._seq || !this._map) return;
          const overlay = LF.imageOverlay(img, bounds, { opacity: this._opacity, pane, interactive: false });
          overlay.addTo(map);
          const old = this._overlay;
          this._overlay = overlay;
          if (old) setTimeout(() => map.removeLayer(old), 150);
          onLoad?.();
        };
        img.onerror = () => {
          if (seq !== this._seq) return;
          // A request with drawing options can be refused where the plain one is not.
          if (!plain) load(true);
          else onError?.();
        };
        img.src = exportImageUrl({ ...params, plain });
      };
      load(false);
    },
  });
  return new CsgLayer();
}
