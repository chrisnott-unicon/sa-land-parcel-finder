# SA Land Parcel Finder

A free, unofficial public website for finding South African land parcels (erven, farm portions, holdings, parent farms, public places and state land). It reads the boundaries and attributes directly from the Chief Surveyor-General's public Property Viewer map service.

It is a static site with no server, no database, no sign-in and no tracking. It is built to be hosted on GitHub Pages.

> **Unofficial.** This site is not affiliated with the Department of Land Reform and Rural Development (DLRRD) or the Chief Surveyor-General (CSG). Boundaries are digital and indicative. The approved diagram or general plan held at the Surveyor-General's office is the legal record.

## Features

**Search**
- **Erf:** "Erf 648 Hilton", "648 Hilton", "Portion 1 of Erf 648 Hilton", "RE/648 Hilton".
- **Farm:** "Portion 2 of farm 878 FT", "Farm 878 FT", "Stocklands", "RE/8/950".
- **Agricultural holdings, townships and farm names.**
- **SG code:** 21-digit code (N0FT01400000064800000) or 26-character parcel key.
- **Coordinates:**
  - decimal ("-29.5549, 30.3049")
  - degrees, minutes and seconds
  - Lo system ("Lo31 Y 61536.9 X 3269652.31")
- **Place names**, via OpenStreetMap Nominatim, only when the user asks for a place search.
- Typeahead suggestions from the CSG geocoders and recent searches.

**Map**
- Click or tap any parcel to identify it. The smallest parcel under the pointer wins, so an erf is chosen before the farm it lies in.
- CSG layers:
  - parcels, registered/surveyed status and sectional title schemes
  - servitudes, beacons, trig beacons, general plans, leases and mineral rights
  - provinces, districts and municipalities
- Basemaps: street map, aerial imagery, topographic map or none.
- Layer opacity control.
- Locate me; identify at the map centre; distance and area measuring on the ellipsoid; full screen.
- Live coordinate read-out.

**Property card**
- A plain-language title ("Remainder of Erf 648 Hilton", "Portion 2 of the Farm Stocklands and Oatlands No. 878").
- Facts:
  - SG code
  - recorded area and the area of the drawn boundary, with a warning when they differ by more than 1 %
  - perimeter
  - township or farm, registration division, local and district municipality and province
  - sectional scheme details
  - the dates the CSG last changed and loaded the record
- Position as decimal degrees, DMS, Lo (Gauss Conform, WGS84/Hartebeesthoek94) and UTM.
- Servitudes over the parcel, and other parcels at the same point.
- A boundary schedule: every side with its direction (SA convention, measured from grid south), grid length and ground length, and numbered corners that can be shown on the map.
- All raw CSG attributes.
- Downloads:
  - KML (Google Earth)
  - GeoJSON
  - DXF R12 in Lo coordinates for CAD
  - CSV of corners and sides
- Share link, print/PDF report, directions, and save to the device.

**Public procurement (Tenders tab)**
- **Construction awards:** 4 832 awards published on eTenders since 1 Dec 2023, worth R 273 447 392 440,92.
  - Shown as clustered points. Each cluster label gives the count and total value.
  - Point colour shows the enterprise type: EME, QSE, generic or not stated.
  - A red ring marks a supplier now on the restricted list. A dashed outline marks a value that is probably a capture error.
- **Award popups:** tender number, description, client, supplier, value as R 1 234 567,89 and date as 24 Nov 2026.
  - Every popup says how the point was placed.
  - It also warns about restricted suppliers, probable capture errors, repeated lines, future dates and towns outside the tender's province.
- **Municipal shading**, switchable between:
  - value of own construction awards
  - largest-supplier share
  - irregular expenditure 2023/24
  - audit outcome
- **Municipality panel:** click a municipality to see its audit outcome, its own awards, a three-year irregular expenditure chart, the suppliers it has restricted and a link to Municipal Money.
- **Filters:** province, municipality, client, supplier, value range, date range, enterprise type and restricted suppliers only.
  - The summary gives totals, the EME share and the largest supplier.
  - It also lists the 15 largest awards, and the filtered awards can be downloaded as CSV.
- **Restricted suppliers:** the National Treasury register, searchable, with companies only.
- **Data notes:** awards that could not be placed are listed with their value and offered as a CSV.

**For everyone**
- The layout adapts to phone, tablet, desktop and print. On phones the panel becomes a bottom sheet.
- Light and dark themes, following the device by default.
- Languages:
  - English
  - Afrikaans
  - isiZulu, partial: untranslated text falls back to English
- Accessibility to WCAG 2.2 AA as the aim:
  - keyboard operation throughout
  - screen-reader labels, live regions and visible focus
  - reduced-motion support
- Installable as an app (PWA). The interface itself works offline; the data always comes live from the CSG.
- Privacy: no cookies, no analytics and no accounts. Saved properties stay in the browser's local storage.

## How it works

The browser calls the CSG ArcGIS REST service directly. The service allows cross-origin requests, so no proxy server is needed.

| Purpose | Source |
|---|---|
| Parcels, servitudes, admin boundaries | `https://csggis.dlrrd.gov.za/server/rest/services/Property_Viewer/MapServer` (query and export) |
| Typeahead and SG code lookup | CSG geocoders under `https://csggis.dlrrd.gov.za/server/rest/services/PropertyViewer/` |
| Data date and counts | CSG portal item `db1a5440826e4b87a636efcbc80fbbba` |
| Place search (on request only) | OpenStreetMap Nominatim |
| Basemaps | OpenStreetMap, Esri World Imagery, OpenTopoMap |
| Procurement (Tenders tab) | `data/procurement/`, built from eTenders, the National Treasury Restricted Suppliers report and Municipal Money. Boundaries come from MDB via geoBoundaries (CC BY 3.0 IGO); towns from GeoNames (CC BY 4.0) and Nominatim (ODbL). See `tools/procurement/README.md`. |

**Calculations**
- Areas and lengths are computed on the Lo grid. The site matches the CSG's own area field to the square metre on clean parcels.
- The Lo projection was checked against trig beacons in the Hilton area to within 1 mm.
- Direct distances and measured areas use the WGS84 ellipsoid (Vincenty).

**Stack**
- Plain HTML, CSS and JavaScript ES modules, with no build step.
- The libraries are Leaflet 1.9.4 (BSD-2-Clause) and Leaflet.markercluster 1.5.3 (MIT), kept in `vendor/`.

## Before going public: risks to resolve

1. **Data licence.**
   - The CSG publishes this service with a disclaimer but no open-data licence.
   - Get written permission from DLRRD / the Chief Surveyor-General before promoting the site.
   - The site credits the CSG on every map and in the Data page.
2. **Third-party usage policies.**
   - The OpenStreetMap tile and Nominatim servers, OpenTopoMap and Esri World Imagery each have fair-use terms.
   - At high traffic, move to a paid or self-hosted tile and geocoding provider. Change `BASEMAPS` and `NOMINATIM` in `js/config.js`.
3. **CSG service load.**
   - Every visitor queries the government server directly.
   - If the site becomes popular, agree this with DLRRD, or add a caching proxy.
4. **Translations.** The Afrikaans and isiZulu text was machine-assisted and needs review by native speakers.
5. **Data interpretation.**
   - `LSTATUS` R is shown as "Registered", which is confirmed by the service's own layer names.
   - S is shown as "Surveyed", which is inferred from the layer descriptions.
   - `WSTATUS` is not decoded.
   - In a sample of 120 parcels, 14 had a drawn boundary that differs from the recorded area by more than 1 %. The site flags these.
6. **Procurement data.**
   - It is published government data shown as received.
   - **Matching:** awards are matched to the restricted list by company name only, not registration number.
   - **Location:** award points sit at the tender's town, which is often the client's office.
   - **Capture errors:** some values are capture errors. 7 are flagged, worth R 29 714 062 406,22, and 94 lines worth R 11 981 377 564,98 repeat an earlier line. 18 lines carry award dates after 6 Dec 2026.
   - Naming companies as restricted carries reputational risk. Keep the disclaimer prominent.
   - The data is a snapshot of 6 Dec 2026. No automatic refresh is set up yet.
7. **No warranty.** The Disclaimer page says so. Do not let users rely on it for transfers, building plans or boundary disputes. They should use a land surveyor and the SG diagram for those.

## Go live on GitHub Pages

The repository was created **private**. GitHub Pages on a free account only publishes public repositories.

1. **Settings → General → Danger zone → Change visibility → Public.**
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. **Actions → Deploy to GitHub Pages → Run workflow**, or push any commit to `main`.

The site will then be at `https://<account>.github.io/sa-land-parcel-finder/`.

**Custom domain**
- Add it under Settings → Pages.
- No code change is needed, because all paths are relative.

**Content Security Policy**
- The CSP in `index.html` lists every external host.
- Add any new tile or data host there too.

## Develop and test

```bash
python3 -m http.server 8080
```

Then open http://127.0.0.1:8080/.

```bash
npm test
```

Unit tests cover the items below. They also check the published procurement files: totals to the cent, municipal codes, and no ID numbers.
- projection against trig beacons, areas, directions and formatting
- the search parser and SQL escaping
- parcel descriptions and exports

```bash
node tests/e2e.cjs http://127.0.0.1:8080/ shots
```

The browser tests need Playwright and Chromium.
- They run against the live CSG service on desktop, iPhone and iPad viewports and save screenshots to `shots/`.
- Basemap tiles are stubbed.

GitHub Actions runs the unit tests on every push.

## Licence

- **Code:** MIT. See `LICENSE`.
- **Leaflet:** BSD-2-Clause. See `vendor/leaflet/LICENSE`.
- **Leaflet.markercluster:** MIT. See `vendor/leaflet.markercluster/LICENSE`.
- **Procurement and municipal data:** National Treasury. Boundaries CC BY 3.0 IGO, GeoNames CC BY 4.0, OpenStreetMap ODbL.
- **Cadastral data:** © Chief Surveyor-General, DLRRD. It is not covered by this licence.
- **Map tiles:** © their respective providers.
