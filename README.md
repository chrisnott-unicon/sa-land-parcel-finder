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
- **Construction awards:** awards published on eTenders since 1 Dec 2023. On 6 Dec 2026 the map placed 4 494 awards worth R 242 086 921 049,42.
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
- **Project sites from tender documents:** where 309 public-sector construction tenders are to be built, read from their own drawings, specifications, site notices and reports (compiled 6 Dec 2026).
  - 145 projects are located from coordinates in their documents, with 1 243 points; 148 are placed approximately at a place name; 16 are not located.
  - Zoomed out, each project is a diamond; an approximate one is hollow. From zoom 11, each located project's points show as squares, coloured by type: setting-out and survey control, chainages and bridges, water works, and buildings and power. Site, meeting and unclassified points are hollow.
  - Popups give the coordinate as published, the coordinate system, a confidence grade and the source document and page. They warn when the Lo zone was inferred, the reading is low-confidence or from a scanned page, or the points fall outside the tender's province.
  - The project list can be searched and filtered by type of work. Points (CSV, GeoJSON) and all 309 projects with their status (CSV) can be downloaded.

**KwaZulu-Natal reference layers (Layers tab)**
- 39 799 features in 35 layers under 10 themes, from the KZN GIS set compiled on 6 Dec 2026:
  - boundaries: province, districts, local municipalities, 2026 wards, magisterial districts
  - provincial roads by class (N, P, D, L, G), railways, ports, airfields, aerodromes, taxi ranks, DoT facilities, bridges
  - dams, estuaries, formal and informal protected areas
  - schools, special schools, universities, TVET campuses, ECD centres
  - hospitals, clinics, police, fire stations, courts
  - provincial offices, the DPWI property register, MIG projects, packhouses, dairies, agri-hubs, FPSUs, land reform parcels
- Each layer loads when switched on and stays on next visit. Its count and data date show beside it.
- Points are lettered symbols on the theme colour, clustered when zoomed out, with a popup of their attributes.
- Lines and areas take no clicks, so a click still finds the parcel. The property card then lists the areas at that spot and, per line layer, the nearest line within 250 m; each row opens the feature's attributes.
- Lines thin out when zoomed out; dark outlines lighten in the dark theme.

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
| Project sites (Tenders tab) | `data/tender_sites/`, built by `tools/tender_sites/build.py` from a bundle of coordinates read from the tender documents. Not refreshed automatically. |
| KwaZulu-Natal layers (Layers tab) | `data/kzn/`, built by `tools/kzn/build.py` from the 10 theme KMZ files of the KZN GIS set (sources: KZN provincial GIS `https://gis.kznpidh.gov.za/hosting/rest/services`, Municipal Demarcation Board, OpenStreetMap railways, OurAirports). Not refreshed automatically. |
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
   - **Capture errors:** some values and dates are capture errors. On 6 Dec 2026:
     - 6 placed awards worth R 20 223 884 229,22 are flagged as probable value errors;
     - 6 carry a doubtful date, one of them after 6 Dec 2026.
   - **Left out:** award lines that eTenders marks as deleted, and lines that repeat the tender number, supplier and value of an earlier line.
   - Naming companies as restricted carries reputational risk. Keep the disclaimer prominent.
   - The data is refreshed by a scheduled GitHub Action (see below). The map shows the date of the last change.
7. **Project sites from tender documents.**
   - **What the layer reveals:** the layer shows which 309 tenders were in the library it was compiled from. Decide whether that is acceptable before the repository goes public.
   - **Removed before publishing:** the bundle linked every project to a folder on a private shared drive and named the source files there. The folder links and folder ids are dropped; projects get a hashed id instead. Two point labels held a contact's name, one with a cell number, and are cut back to the point type. The build stops if a link, e-mail address or phone number is left, and the unit tests check the published files again.
   - **Accuracy:** points are as published. 213 points were Lo coordinates whose zone the documents did not state; the zone was inferred from the province, and a wrong zone moves a point about 200 km. 41 points are graded low confidence. Setting-out tables printed in columns can pair a Y with the wrong X. For display and planning only, not for setting out.
   - **Bundle check:** the bundle's notes say 14 projects carry a province flag; its data carries 13 (12 with every point outside the stated province, 1 with some).
8. **KwaZulu-Natal layers.**
   - **Decision (6 Dec 2026, owner):** all 35 layers are kept, ECD centres and land reform parcels included, as public information from government departments shown in a free public service. A layer is corrected or removed if the department that holds it asks; the Data page says so.
   - **Licence:** the KZN provincial GIS services and the MDB state no licence. South African copyright law allows fair dealing (Copyright Act 98 of 1978, s 12), not a general fair use, so a department could still ask for a layer to come down. The railway file is derived from OpenStreetMap, so ODbL attribution and share-alike apply to it. OurAirports is public domain.
   - **Personal information:** the set had already dropped ECD contact people and land reform beneficiary names. The build removes a further 3 449 mobile numbers and e-mail addresses and stops if one is left; the unit tests check the published files again. Still published:
     - **ECD centres (7 969):** many run from a home, so a point can mark a private house. This is a POPIA question, separate from copyright.
     - **Land reform parcels (2 456):** each carries its SG key, so a deeds search names the owner, often the beneficiary.
     - School and office landlines.
   - **Currency:** dates differ by layer: roads 2022, bridges 2020, schools Q3 2023, ECD 2021/22, land reform to Oct 2022, MIG register c. 2017–2023 (status and costs as captured then). Road class G is a DoT code whose meaning is not published; streets without a class are not in the road layer.
   - **Cleaning:** 3 of the 39 802 source features lie more than 50 km outside the province and are dropped (a "Tom Tom Head Office" bridge record near Centurion, a "Vaal River Stone Bridge" 58 km out, and an Msunduzi sanitation project plotted in Johannesburg). Records at Matatiele and Cedarville, outside KZN since 2006, are 15–34 km out and stay. 1 397 MIG descriptions are cut at 700 characters.
   - **Size:** 29,0 MB in `data/kzn/` (about 5,5 MB compressed). The largest files are roads (7,1 MB) and wards (4,9 MB); each loads only when its layer is switched on.
9. **No warranty.** The Disclaimer page says so. Do not let users rely on it for transfers, building plans or boundary disputes. They should use a land surveyor and the SG diagram for those.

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

Unit tests cover the items below. They also check the published procurement files (totals to the cent, municipal codes, no ID numbers) and the project-site files (counts reconcile, every point in a South African municipality, no links, e-mail addresses, names or phone numbers), and the KwaZulu-Natal layers (counts reconcile with the source, no mobile numbers or e-mail addresses, every feature in the province, styles, and what the property card finds at a Durban point).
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

To rebuild the KwaZulu-Natal layers from the theme files (needs shapely):

```bash
python3 tools/kzn/build.py "<folder with the 10 KZN GIS .kmz files>"
python3 -m unittest discover -s tools/kzn
```

## Procurement data refresh

`.github/workflows/refresh-procurement.yml` keeps `data/procurement/` current. Details are in `tools/procurement/README.md`.

| Job | When (SAST) | Source |
|---|---|---|
| daily | 02:00 | eTenders awarded tenders, construction categories |
| weekly | Mondays 03:30 | National Treasury Restricted Suppliers report, plus a full eTenders sweep |
| quarterly | 7 Jan, Apr, Jul, Oct 04:15 | Municipal Money cubes `municipalities`, `uifwexp`, `audit_opinions` |

- **Commits:** it commits only when the published layers change, adds a row to `data/update_log.csv` and sets the "Data updated" date shown on the map.
- **Failures:** if a source fails or returns nothing, the run fails and the layers stay as they were. GitHub e-mails the failure to whoever last changed the schedule in the workflow file.
- **Manual run:** Actions → Refresh procurement data → Run workflow, and pick the job. `backfill` rebuilds `tools/procurement/src/st2.json` from a full sweep.
- **Actions minutes:** while the repository is private, the runs use the account's Actions minutes. Measured on GitHub on 6 Dec 2026: a weekly run took 13 min 07 s (75 pages at 10 s a page), and a daily run of 8 pages took 2 min 40 s. A 28-page daily run should take about 6 minutes. GitHub rounds each run up to the minute, so the jobs use about 245 minutes a month (30,4 × 6 + 4,35 × 14), against 2 000 free minutes on GitHub Free; check your plan. Public repositories use no minutes.

## Licence

- **Code:** MIT. See `LICENSE`.
- **Leaflet:** BSD-2-Clause. See `vendor/leaflet/LICENSE`.
- **Leaflet.markercluster:** MIT. See `vendor/leaflet.markercluster/LICENSE`.
- **Procurement and municipal data:** National Treasury. The eTenders site states no licence; its OCDS feed is published under the PDDL 1.0. Boundaries CC BY 3.0 IGO, GeoNames CC BY 4.0, OpenStreetMap ODbL.
- **Project sites:** coordinates as published in public-sector tender documents; the documents state no licence.
- **KwaZulu-Natal layers:** KZN provincial GIS and Municipal Demarcation Board (no licence stated); railways © OpenStreetMap contributors (ODbL); airfields OurAirports (public domain).
- **Build tools (not part of the site):** shapely (BSD-3-Clause), and poppler's `pdftotext` (GPL), which the workflow installs and runs as a separate program.
- **Cadastral data:** © Chief Surveyor-General, DLRRD. It is not covered by this licence.
- **Map tiles:** © their respective providers.
