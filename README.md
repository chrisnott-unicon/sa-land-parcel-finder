# Bheka

*Bheka* is isiZulu for “look”. A free, unofficial public website for finding South African land parcels (erven, farm portions, holdings, parent farms, public places and state land). It reads the boundaries and attributes directly from the Chief Surveyor-General's public Property Viewer map service. It is run by Unicon Africa (Pty) Ltd (registration number 2026/802982/07).

It is a static site with no server, no database, no sign-in and no tracking. It is built to be hosted on GitHub Pages. What a visitor draws stays in their browser tab until they export it.

> **Unofficial.** This site is not affiliated with the Department of Land Reform and Rural Development (DLRRD) or the Chief Surveyor-General (CSG). Boundaries are digital and indicative. The approved diagram or general plan held at the Surveyor-General's office is the legal record.

## Features

**Search**
- **Erf:** "Erf 648 Hilton", "648 Hilton", "Portion 1 of Erf 648 Hilton", "RE/648 Hilton".
- **Farm:** "Portion 2 of farm 878 FT", "Farm 878 FT", "Stocklands", "RE/8/950".
- **Agricultural holdings, townships and farm names.**
- **SG code:** 21-digit code (N0FT01400000064800000) or 26-character parcel key.
- **Coordinates:**
  - decimal ("-29.5549, 30.3049"), with a GPS height after it left out ("-29.5549, 30.3049, 1100")
  - degrees, minutes and seconds
  - Lo system ("Lo31 Y 67360.91 X 3270981.73")
  - UTM as the card shows it ("UTM 36S E 238 866,8 N 6 727 497,3") or shorter ("36S 238867 6727497"); S is the southern hemisphere, and a band letter (J, H, K) also works
  - decimal, DMS and UTM pairs in the other 15 SADC states open the spot too ("-12.81, 28.21" is Kitwe). A positive latitude with no hemisphere is taken as south, except where it lands in a member state as typed (northern DR Congo lies north of the equator). The states are checked as boxes rounded out from the COD-AB boundaries, so a point just over a border (Nairobi, inside Tanzania's box) opens and its card says it is outside the SADC states
  - a pair outside the SADC states ("51.5, -0.12") is reported as such, not searched as text
- **Place names**, via OpenStreetMap Nominatim, only when the user asks for a place search. Nominatim searches the 16 SADC states, and places in the map view rank first. When Nominatim fails, Bheka searches its own lists instead: 7 818 South African towns and suburbs; 1 984 cities and towns in the other 15 states; and the 70 998 places of those states one country at a time, read only for the country the map is centred on or a country named in the search ("Chichele, Zambia"). Results show the place kind, district, province and, outside South Africa, the country.
- Typeahead suggestions from the CSG geocoders and recent searches. A CSG suggestion that does not carry the typed township or farm name is left out ("648 Hilton" no longer offers farm 648 in Albany).
- Results are marked on the map and the map moves to show them, also when a parcel was open before the search. A single match opens directly. A card opened from a list has a "Back to results" link that shows the list and frames the results again.
- The CSG returns 50 rows a layer at a time. A longer list says so ("Showing 52 of 512"), gives the full count where the CSG can count it, and offers the next 50.
- The CSG keeps some farms as several polygons with one SG code. They are one result row ("878 FT": 43 portions and the farm in 7 polygons make 44 rows, not 50), which opens the largest polygon; the card gives the number of polygons and their total area.

**Map**
- Click or tap any parcel to identify it. The smallest parcel under the pointer wins, so an erf is chosen before the farm it lies in.
- CSG layers:
  - parcels, registered/surveyed status and sectional title schemes
  - servitudes, beacons, trig beacons, general plans, leases and mineral rights
  - provinces, districts and municipalities
- Basemaps: street map, aerial imagery, topographic map or none.
- Layer opacity control.
- The Layers tab has a filter box (a matching group or theme shows all its layers), a count of the layers on and a Reset that puts the CSG layers back to how they start and switches the surface water and reference layers off.
- A Legend in the map corner, closed at first, keys the property lines that are on and drawn at the current scale, and explains labels such as 1/648 and RE/648. Tender layers add their keys below.
- Tender layers start off. Opening the Tenders tab shows them for that visit; only a box the user ticks or clears is remembered.
- Surface water overlay: how often open water was seen on Landsat images from 1984 to 2021 (JRC Global Surface Water), red for seldom to blue for always. Not a flood line.
- Locate me; identify at the map centre; distance and area measuring on the ellipsoid; full screen.
- Live coordinate read-out.

**Property card**
- A plain-language title ("Remainder of Erf 648 Hilton", "Portion 2 of the Farm Stocklands and Oatlands No. 878").
- The key facts come first, above the buttons: SG code, area and local municipality. Zoom to, Save and Share are buttons; the copy items sit under Copy ▾ and the downloads, print, Add to my map, Start a project here and directions under Export ▾.
- Facts:
  - SG code
  - one area, worked out from the drawn boundary, with an (i) note; the CSG's stored figure is in All CSG attributes beside GEOM_AREA. A warning shows only when the two differ by more than 1 % for a reason other than the CSG having worked the area out in degrees
  - perimeter
  - surface water seen on the parcel from 1984 to 2021: area, share and how often
  - township or farm, registration division, local and district municipality and province
  - sectional scheme details
  - the dates the CSG last changed and loaded the record
- Position as decimal degrees, DMS, Lo (Gauss Conform, WGS84/Hartebeesthoek94) and UTM.
- Servitudes over the parcel, and other parcels at the same point.
- A boundary schedule: every side with its direction (SA convention, measured from grid south), grid length and ground length, and numbered corners that can be shown on the map.
- All raw CSG attributes.
- Copy ▾: the description, SG code, a labelled summary with its source, a spreadsheet row, the boundary corners in Lo Y, X, the sides and the link. The spreadsheet row is tab-separated, with plain numbers (decimal comma, no thousands separator, no units) and the unit in the column heading; latitude and longitude, Lo Y and X, and UTM E and N each get their own column. A spreadsheet set to a decimal point reads the decimal-comma numbers as text. Every fact row has its own copy button; the measure tool, award and project-site popups copy theirs too.
- Downloads:
  - KML (Google Earth)
  - GeoJSON
  - DXF R12 in Lo coordinates for CAD
  - CSV of corners and sides
- Share link, print/PDF report, directions, and save to the device. The link is rebuilt from the view and the selected parcel, so nothing else in the address bar is copied. The printed report has the map above the card. A link pasted into an open tab opens its parcel, and Back and Forward step through the parcels opened.

**What do you want to do? (tasks and site report)**
- Five one-tap tasks on the welcome panel, at the top of the Layers tab and on every property card: check a property before buying or renting; build or extend; farming and land reform; find work and tenders near me; community planning. No AI: the tasks and report use fixed wording in English, Afrikaans and isiZulu, filled from Bheka's own layers.
- A task sets the CSG, surface water, reference and tender layers it needs (Layers › Reset puts back the usual ones). KwaZulu-Natal layers are used inside KwaZulu-Natal and the national layers elsewhere; at a national or provincial view the facility layers wait until the map is zoomed in or a property is open, so one tap never loads a whole province of points.
- The card then gives a site report for the task: municipality with its switchboard and website, audit outcome, ward, servitudes, surface water, Eskom lines within 250 m, the nearest road within 250 m, land reform parcels, the nearest school, public clinic or hospital, police station, ECD centre, SASSA pay point, post office, packhouse, agri-hub or substation (straight-line, within 30 km, each linked to its popup), and open tenders placed within 50 km. A map point with no parcel gets a report too.
- Each report says what Bheka does not hold and where to get it: zoning, title and bonds, valuation, building plans (SANS 10400), flood lines, land claims, electricity supply, ground conditions, heritage, water use, soils, CSD and CIDB registration, ECD registration.
- The report says where Bheka has no source: ECD centres, packhouses, agri-hubs and land reform parcels are for KwaZulu-Natal only; SASSA pay points, post offices, sub-transmission lines and substations have no KwaZulu-Natal source; 11 kV and 22 kV lines are not in Bheka anywhere. Near the KwaZulu-Natal border both sides are searched, where both have the facility.
- **Outside South Africa** (the other 15 SADC states), the card names the country, province or region and district from the COD-AB boundaries, with their P-codes, and gives the datum as WGS 84. It shows no Lo coordinates, since Lo is South Africa's grid: national survey grids such as Arc 1950 (Zambia, Zimbabwe), Schwarzeck (Namibia) and Arc 1960 (Tanzania) put the same coordinates about 100 to 250 m from the WGS 84 position (three-parameter shifts from NIMA TR8350.2, calculated at Kitwe 163 m, Harare 129 m, Windhoek 98 m and Dar es Salaam 255 m). Each task's report uses the SADC layers there: the nearest city or town, clinic or hospital (pharmacies, dentists and opticians in Mozambique's OpenStreetMap layer do not count), airfield, railway station, large dam, mine and power station, power lines and main roads. Its "not in Bheka" list names that country, and its national electricity utility for a connection. `docs/SADC_SOURCES.md` lists the utilities for checking, the datum workings, a check of all 15 states at their capitals on 13 Dec 2026, feature counts by state, the gaps found, and a register of the land, survey, mining, procurement and contractor bodies in each state, marked as seen in a search or needing checking.
- Copy report gives the report as plain text with the date, the data dates and the disclaimer.

**Public procurement (Tenders tab)**
- **Construction awards:** awards published on eTenders since 1 Dec 2023. On 11 Dec 2026 the map placed 4 279 awards worth R 231 660 454 854,76. 8 of those values, worth R 27 409 820 281,64, are flagged as probable capture errors and left out of the totals, shading and largest awards, which leaves R 204 250 634 573,12.
  - Shown as clustered points. Each cluster label gives the count and total value.
  - Point colour shows the enterprise type: EME, QSE, generic or not stated.
  - A red ring marks a supplier now on the restricted list. A dashed outline at the smallest size marks a value that is probably a capture error.
  - Lines that are not construction work (professional services, supply only, radar, transformer or locomotive maintenance) are left out and listed in `data/procurement/excluded_awards.csv`; the Tenders tab gives the count and value by rule.
- **Award popups:** tender number, description, client, supplier, value as R 1 234 567,89 and date as 24 Nov 2026.
  - Every popup says how the point was placed.
  - It also warns about restricted suppliers, probable capture errors, repeated lines, future dates and towns outside the tender's province.
- **Municipal shading**, switchable between:
  - value of own construction awards
  - largest-supplier share
  - irregular expenditure 2023/24
  - audit outcome
- **Municipality panel:** click a municipality to see its audit outcome, its own awards, a three-year irregular expenditure chart, the suppliers it has restricted and a link to Municipal Money.
  - **Infrastructure finance:** capital budget against spending by year, capital spending by function, conditional infrastructure grants (allocation, spent, unspent), repairs and maintenance against the 8 % of PPE norm (MFMA Circular 71), and the municipal switchboard and website, with a copy button.
- **Shared town points:** where awards, open tenders and project sites sit on the same town point, their symbols line up side by side, with the award on the point. When a cluster fans out, the other layers' symbols on that point fade until it closes.
- **Open tenders:** construction tenders open for bids on eTenders, refreshed daily. Pins are coloured by days to closing; the list filters by text, province, closing window and CIDB grade, and the shown tenders download as CSV. Each popup copies the details, tender number or closing date. The list and popups give the closing time, and a tender drops off an open page once it closes. Services that are not building work are left out: professional services (condition assessments, studies, valuations, design proposals), operations (cargo handling, leases, office accommodation) and equipment maintenance (generators, UPS, lifts, air-conditioning, CCTV). Contact names, e-mail addresses and phone numbers are never read or published.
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
- 39 798 features in 35 layers under 10 themes, from the KZN GIS set compiled on 6 Dec 2026:
  - boundaries: province, districts, local municipalities, 2026 wards, magisterial districts
  - provincial roads by class (N, P, D, L, G), railways, ports, airfields, aerodromes, taxi ranks, DoT facilities, bridges
  - dams, estuaries, formal and informal protected areas
  - schools, special schools, universities, TVET campuses, ECD centres
  - hospitals, clinics, police, fire stations, courts
  - provincial offices, the DPWI property register, MIG projects, packhouses, dairies, agri-hubs, FPSUs, land reform parcels
- Each layer loads when switched on and stays on next visit. Its count and data date show beside it.
  - The date is the edition the source names (Q3 2023, 2021/22). Where the source names none, it is the date the source service last changed its data, or the date of its newest record (renewable energy applications by date received, protected areas by date declared). Otherwise it reads "Source date not published". Popups add the date Bheka copied the layer.
  - A layer name that two sets share says which area each covers: "(KwaZulu-Natal)", "(outside KwaZulu-Natal)" or "(SADC)".
- Points are lettered symbols on the theme colour, with a popup of their attributes. All point layers of all sets share one cluster group, so overlapping layers merge into one cluster instead of each drawing its own; a cluster takes its layer's colour, or grey when it mixes layers.
- A layer switched off drops its data at once; switching it on again loads it afresh (from the browser's cache when nothing has changed).
- Lines and areas take no clicks, so a click still finds the parcel. The property card then lists the areas at that spot and, per line layer, the nearest line within 250 m; each row opens the feature's attributes.
- Lines thin out when zoomed out; dark outlines lighten in the dark theme.

**National reference layers and the SADC region (Layers tab)**
- **National set**: 66 780 features in 26 layers under 8 themes. The national GIS set compiled on 6 Dec 2026 covers the eight provinces outside KwaZulu-Natal (Eastern Cape, Free State, Gauteng, Limpopo, Mpumalanga, North West, Northern Cape, Western Cape). The eight layers that come from national services (Eskom lines and substations, GCCA, REEA, post offices, SASSA pay points, 1:50 000 dams) cover KwaZulu-Natal too: `tools/sa/kzn_fill.py` reads those services over KZN and `tools/sa/build.py sa <folder> --kzn <fill>` adds the 2 419 features found there as the part `kzn`, less 12 lines and dams a neighbouring province's files already hold:
  - boundaries: provinces, districts, local municipalities, 2026 wards, education districts
  - OpenStreetMap main roads by class and tertiary roads; railways, stations, airfields, ports
  - major dams (1:500 000), dams of 2 ha and more (1:50 000), protected areas (SAPAD)
  - Eskom transmission (220–765 kV) and sub-transmission (44–132 kV) lines by voltage, transmission substations, GCCA 2022 grid capacity, power stations, renewable energy EIA applications
  - schools (DBE masterlist Q2 2025); public health facilities, police stations, post offices, SASSA pay points; mines
- **SADC region** (16 member states): 45 580 features in 16 layers: member states, provinces and regions, districts and towns; main roads; railways, stations, airports and ports; power stations, large dams, Eskom transmission lines for all of South Africa and power lines in the other states; mines; public health facilities. Four layers are read from their sources rather than the compiled files, and one is corrected:
  - provinces and regions (209) and districts (1 492, a new layer; South Africa's are in the national and KZN sets): OCHA's COD-AB boundaries on HDX, read 12 Dec 2026, in place of Natural Earth's, which still had DR Congo's 11 provinces of before 2015 (there are 26). Each feature carries its p-code, the date its boundaries took effect and the national source (`tools/sa/sadc_codab.py`). The member-state outlines stay Natural Earth's, so a state border and a region border can be drawn a little apart;
  - power lines outside South Africa (3 087, a new layer): OpenStreetMap `power=line` ways from the Overture release 2026-11-18.0, banded by their highest tagged voltage; 715 have no voltage tagged. Each line belongs to the state that holds most of its length (`tools/sa/sadc_powerlines.py`, which reads only the parts of the Overture files that cover the region). The World Bank's 2017 Africa grid map is the other open source, but it is older and its file host cannot be reached from the build machine;
  - airfields: read from OurAirports on 12 Dec 2026 (2 105, of which Namibia 294) in place of the compiled file's copy, which had lost Namibia because its compiler read OurAirports' country code "NA" as "not available" (`tools/sa/sadc_airfields.py`, then `build.py sadc <folder> --replace airfields=<file>`);
  - health facilities (corrected): 78 were filed under a neighbouring state, among them all 11 "Mozambique" and 15 "South Africa" records. The country and region now come from the Maina et al. service's own fields (`tools/sa/maina_countries.py` writes `tools/sa/sadc_corrections.json`, which the build applies and checks).
- Point layers are split by province or country (`data/sa/<layer>/<province>.json`, `data/sadc/<layer>/<iso3>.json`) and load for the area in view. Wards, tertiary roads and the 1:50 000 dams wait for zoom 9.
- Line and area layers in all three sets are tiled by `tools/tiles/tile.py` into three levels, and only the files for the area in view load:
  - **a**, below zoom 9: one file per province or country, simplified to about 200 m, features of a style merged, only the style attribute kept;
  - **b**, zoom 9 to 11: a grid of 1° to 8° cells, simplified to about 30 m, merged the same way;
  - **c**, from zoom 12: a grid of 0,25° to 8° cells at full detail with all attributes. The property card reads these cells.
  - Each layer's grid is the coarsest whose files stay under 100 kB for 95 % and 300 kB at most, or the finest where none does; the largest file is 311 kB (KZN railways, full detail). Features are clipped at cell edges, and area outlines skip the cut edges so no seams show.
  - Coordinates are stored as integers: the first point, then the differences.
  - The app keeps up to 24 files per layer that have left the view, so panning back draws them at once, cancels downloads that have scrolled out of view, and keeps the old level on screen until the new one has loaded.
  - File addresses carry the set's version (`?v=` and a hash of the set), so the service worker keeps each file in a separate cache (up to 1 500 files, the oldest dropped first) and serves it without a network request until the set is rebuilt.
- They work as the KZN layers do: lettered points with popups, lines and areas that take no clicks, and the property card listing what is at the spot, in its own section per set. Values every feature of a layer shares (a note, a data date, a citation) are kept once in the catalogue and shown in each popup.

**My map (professional tools)**
- **Draw:** placemarks, paths, polygons and circles, with a name, notes and a colour each. Click to add points; a click on the first corner (or within 10 pixels of it) closes a polygon, Enter or a double-click finishes, Backspace undoes, Esc cancels. "Point at centre" places a placemark without a mouse. Circles take a radius up to 100 km; the ring stays within 0,01 % of it. Untitled features are numbered by kind ("Path 2") in the list and in exports.
- **Delete:** one click, with *Undo* until the next feature is added or deleted.
- **Edit:** drag a vertex to move it, drag a midpoint to add one, right-click a vertex to remove it, drag a circle's edge handle to change its radius. Shapes over 500 vertices are not editable.
- **Measure:**
  - placemark: decimal degrees, degrees-minutes-seconds, Lo, UTM and, on request, elevation
  - path: ellipsoid length, each segment's length and grid bearing, and an elevation profile (100 samples) with lowest, highest, climb and descent, a hover readout and a CSV download
  - polygon: area on the ellipsoid and on the Lo grid, and perimeter
  - circle: radius, area and circumference
- **Collect:** "Add to my map" on a property card copies the parcel; "Save to my map" keeps a ruler measurement; a map point's card adds a placemark.
- **Import:** KML, KMZ, GeoJSON, GPX and CSV with latitude and longitude columns (comma or semicolon, decimal comma, English or Afrikaans headers). Up to 20 MB and 5 000 features a file. Files are read in the browser. Names are shown as plain text. Coordinates outside −180…180 and −90…90 are left out, and the message says how many. KML and GeoJSON files from this site come back with their colours, notes and circles (KML colours from the placemark's style, GeoJSON from `stroke`, `marker-color` or `fill`); GPX and CSV carry neither colour nor circles.
- **Export:** KML, GeoJSON, GPX (waypoints and tracks), DXF R12 in Lo with true circles, and CSV with one row per vertex in Lo. Files are named `bheka-my-map-YYYY-MM-DD`. KML placemarks carry their notes and, for circles, the centre and radius as `ExtendedData`; GeoJSON circles carry `radius_m`, `centre_lon` and `centre_lat`.
- **No storage:** drawings live in memory only. The browser warns before the tab closes with unexported changes.

**Quick project (My map)**
- **Place in My map:** the drawing tools come first; the project offer sits folded below them until opened. An open project moves to the top.
- **Area:** draw it, use a drawn polygon or circle, or press *Start a project here* on a property card. Limits: 0,1 ha (1 000 m²) to 2 500 ha, and at most 20 km across the bounding box. Outside them the area is refused with the reason, and a drawing stays open to correct.
- **Contours:** 40, 20, 10, 5, 2 or 1 m, every fifth an index contour. Heights come from Terrain Tiles (SRTM over South Africa), fetched by the browser at zoom 15 (about 4,2 m a pixel at Hilton) for areas up to 1,5 km across, otherwise zoom 14 or coarser, never more than 40 tiles. Traced with marching squares (saddles split by the cell average), simplified to 0,2 pixel and cut at the boundary. Tiles are kept for the visit, so another interval needs no new downloads.
- **Heights CSV:** a grid of points inside the area (at most 50 000) with Lo Y, Lo X, Z, latitude and longitude.
- **Parcels:** erven, holdings, farm portions, public places and state land touching the area, from the CSG, at most 2 000, cut at the boundary.
- **Exports hold only the area:** while a project is open, every format exports the boundary, the contours and parcels that are shown, and the user's shapes cut at the boundary (points outside are left out). DXF gets layers `PROJECT_AREA`, `CONTOUR_MINOR`, `CONTOUR_MAJOR` (3D polylines at their heights), `CONTOUR_LABELS`, `PARCELS` and `PARCEL_LABELS`; KML gets folders; GeoJSON gets a `layer` property. Files are named `bheka-project-YYYY-MM-DD`.
- **Load:** GitHub Pages serves only the site's files. The work runs in the visitor's browser, with caps on tiles (40), contour segments (2 000 000), contour vertices (300 000), height points (50 000) and parcels (2 000) so that one project stays light on AWS, the CSG and the device.
- **Clipping:** our own Greiner–Hormann polygon clipper and line clipper in `js/project-data.js`, with tests for overlap, containment, shared edges, holes and concave areas that split into several pieces. No third-party clipping code.

**Install as an app**
- Manifest with an id, shortcuts (My map, Tenders), wide and narrow screenshots, file handlers for KML, KMZ, GPX, GeoJSON and CSV (opened into My map through `launchQueue`), and a 180 px opaque Apple touch icon.
- The install button in the header uses the browser's own prompt where there is one (Edge, Chrome, Samsung Internet), and otherwise opens the steps for the visitor's platform: Safari *Add to Dock* on macOS Sonoma 14+, *Share › Add to Home Screen* on iPhone and iPad, the address-bar icon in Edge and Chrome on Windows. It hides when Bheka already runs as an app, and on desktop Firefox, which cannot install web apps.

**Search pages**
- Built at deploy time by `tools/seo/build.mjs` from the site's own data: 1 153 static pages, about 14 MB.
  - 8 guides: finding an erf, the SG code, Lo coordinates, farm portions, measuring and exporting, the tenders map, contours for a site, and installing the app
  - a page per province (9) and municipality (213): audit outcome, irregular expenditure, eTenders awards placed there with the 15 largest listed, and a link that opens the map on it
  - in KwaZulu-Natal, a page per 2026 ward (921) listing the schools, clinics, police stations, MIG projects and other facilities inside it. ECD centres, taxi ranks and bridges are counted, not named.
- Each page has a canonical link, a description, Open Graph tags and schema.org data (BreadcrumbList, TechArticle, AdministrativeArea). The map page gets WebSite and WebApplication data.
- `sitemap.xml`, `robots.txt` and `404.html` are generated with the site's own address.
- The pages have no scripts. Wards are filed under the MDB's municipality field, because the source's own municipality tag is wrong for 3 wards.

**For everyone**
- The layout adapts to phone, tablet, desktop and print. On phones the panel becomes a bottom sheet.
- Light and dark themes, following the device by default.
- Languages:
  - English
  - Afrikaans
  - isiZulu, partial: untranslated text falls back to English
  - parcel descriptions follow the language in the card, copies and downloads: "Restant van Erf 648 Hilton", "Insalela ye-Erf 648 Hilton".
  - where the tab labels do not fit (isiZulu, narrow phones), the tab bar scrolls, with a fade and an arrow at the cut edge.
- Accessibility to WCAG 2.2 AA as the aim:
  - keyboard operation throughout
  - screen-reader labels, live regions and visible focus
  - reduced-motion support
- Installable as an app (PWA) on Windows, macOS, ChromeOS, Linux, iPhone, iPad and Android. The interface itself works offline; the data always comes live from the CSG.
- Privacy: no cookies, no analytics and no accounts. Saved properties stay in the browser's local storage; drawings stay in memory.

## How it works

The browser calls the CSG ArcGIS REST service directly. The service allows cross-origin requests, so no proxy server is needed.

| Purpose | Source |
|---|---|
| Parcels, servitudes, admin boundaries | `https://csggis.dlrrd.gov.za/server/rest/services/Property_Viewer/MapServer` (query and export) |
| Typeahead and SG code lookup | CSG geocoders under `https://csggis.dlrrd.gov.za/server/rest/services/PropertyViewer/` |
| Data date and counts | CSG portal item `db1a5440826e4b87a636efcbc80fbbba` |
| Place search (on request only) | OpenStreetMap Nominatim, limited to the 16 SADC states. When it fails or takes over 8 s: `data/places/za.json`, and for the other 15 states `data/places/sadc/` (one file per state, `towns.json` and `index.json`; 2,8 MB in all, loaded per country), built by `tools/places/build.py` from the Overture Maps divisions release 2026-11-18.0 (OpenStreetMap places, ODbL). Not refreshed automatically. |
| Contours and heights (project only) | Terrain Tiles on the Registry of Open Data on AWS, `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png` (Terrarium PNG, height = R × 256 + G + B ÷ 256 − 32 768 m). Over South Africa the tiles carry SRTM, courtesy of the U.S. Geological Survey (public domain). |
| Parcels in a project area (on request only) | The same CSG MapServer, one polygon query per parcel layer with only the fields that layer has |
| Elevations (on request only) | Open-Meteo Elevation API, `https://api.open-meteo.com/v1/elevation`, serving Copernicus DEM GLO-90; up to 100 points a request. Spot heights and path profiles use it; contours use Terrain Tiles, because they need a full grid of heights over the area. The two models can differ by several metres, and the panes say so. When Open-Meteo fails or takes over 10 s, heights come from the Terrain Tiles (zoom 14 or coarser, nearest pixel), and the pane says so. |
| Surface water (layer and card) | JRC Global Surface Water occurrence tiles 2021, `https://storage.googleapis.com/global-surface-water/tiles2021/occurrence/{z}/{x}/{y}.png`, to zoom 13. The card reads the tiles over the parcel in the browser (CORS open): alpha ÷ 2,55 ≈ per cent of observations with water; at most 9 tiles, a coarser zoom for large farms. |
| Basemaps | OpenStreetMap, Esri World Imagery, OpenTopoMap. When one stops loading, the map switches to another (see below). |
| Project sites (Tenders tab) | `data/tender_sites/`, built by `tools/tender_sites/build.py` from a bundle of coordinates read from the tender documents. Not refreshed automatically. |
| Other provinces and SADC layers (Layers tab) | `data/sa/` and `data/sadc/`, built by `tools/sa/build.py` (which then runs the tiler, `tools/tiles/tile.py`) from the 64 province theme KMZ files and the 9 SADC files of the national GIS set compiled on 6 Dec 2026 (sources listed under risks, item 9). Not refreshed automatically. |
| KwaZulu-Natal layers (Layers tab) | `data/kzn/`, built by `tools/kzn/build.py` (which then runs the tiler) from the 10 theme KMZ files of the KZN GIS set (sources: KZN provincial GIS `https://gis.kznpidh.gov.za/hosting/rest/services`, Municipal Demarcation Board, OpenStreetMap railways, OurAirports). Not refreshed automatically. |
| Procurement (Tenders tab) | `data/procurement/`, built from eTenders, the National Treasury Restricted Suppliers report and Municipal Money. Boundaries come from MDB via geoBoundaries (CC BY 3.0 IGO); towns from GeoNames (CC BY 4.0) and Nominatim (ODbL). See `tools/procurement/README.md`. |

**Cadastre image**
- The CSG layers come as one map image per view. A layer tick waits 300 ms for further ticks, and a pan or zoom 120 ms, before asking; each new request cancels the one before, so only the last view is drawn. A "Loading boundaries…" sign shows when an image takes longer than 0,4 s.

**Calculations**
- Areas and lengths are computed on the Lo grid. The site matches the CSG's own area field to the square metre on clean parcels.
- Many erven carry a GEOM_AREA worked out in square degrees and multiplied by (111 319,49 m)², which overstates it by (111 319,49 m)² ÷ (east-west × north-south length of a degree) at the parcel's latitude: 1,118 at Johannesburg, 1,154 at Pietermaritzburg, 1,208 at Cape Town. Of 568 parcels sampled in 12 towns (Dec 2026), 506 had the right area, 59 were stretched by this factor and 3 were neither; a second sample of 562 stretched erven matched the factor to within 0,03 %. The card then labels the figure as worked out in degrees and gives no boundary warning (`areaCheck` in `js/parcel.js`); the results list shows no area for erven.
- The Lo projection was checked against trig beacons in the Hilton area to within 1 mm.
- Direct distances and measured areas use the WGS84 ellipsoid (Vincenty).

**Stack**
- Plain HTML, CSS and JavaScript ES modules, with no build step.
- The libraries are Leaflet 1.9.4 (BSD-2-Clause) and Leaflet.markercluster 1.5.3 (MIT), kept in `vendor/`.

## Before going public: risks to resolve

1. **Data licence.**
   - The CSG publishes this service with a disclaimer but no open-data licence.
   - Get written permission from DLRRD / the Chief Surveyor-General before promoting the site.
   - The site credits the CSG in the footer below the map (at the end of the Help tab on a phone) and in the Data page.
   - **Credits:** the map corner carries only the basemap credit (OpenStreetMap, OpenTopoMap or Esri) and OpenStreetMap's when a layer derived from it is on, since those licences expect it on the map. The sources of every other layer on the map are one click away in the footer (Other sources (n), which lists each once), and in full on the Data page; on a phone they are listed at the end of the Help tab. CC BY 4.0 allows attribution "in any reasonable manner based on the medium", including a link to a page that lists it (s 3(a)(2)).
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
   - **Location:** a record sits at a place its description names when one can be found reliably: 443 of the 4 279 placed award lines and 17 of the 211 placed open tenders on 11 Dec 2026 (rules in `tools/procurement/README.md`, Placement). The others sit at the tender's town, which is often the client's office.
   - **Capture errors:** some values and dates are capture errors. On 11 Dec 2026:
     - 8 placed awards worth R 27 409 820 281,64 are flagged as probable value errors (far above the CIDB grade the tender asks for, or R 1 bn or more for repairs or a small asset such as a school). The site leaves them out of every total;
     - 5 placed awards carry a doubtful date.
   - **Not construction:** 1 108 award lines worth R 36 234 815 203,91 are left out by the scope rules in `tools/procurement/rules.py`: professional services and studies, supply only, radar equipment, operations such as office leases, equipment maintenance (generators, lifts, air-conditioning, CCTV) and consulting firms that name no construction. Open tenders use the same rules.
   - **CIDB grade limits** in `rules.py` are not yet checked against the gazette.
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
     - **Land reform parcels (2 455):** each carries its SG key, so a deeds search names the owner, often the beneficiary.
     - School and office landlines.
   - **Currency:** dates differ by layer: roads 2022, bridges 2020, schools Q3 2023, ECD 2021/22, land reform to Oct 2022, MIG register c. 2017–2023 (status and costs as captured then). Road class G is a DoT code whose meaning is not published; streets without a class are not in the road layer.
   - **Cleaning:** 3 of the 39 802 source features lie more than 50 km outside the province and are dropped (a "Tom Tom Head Office" bridge record near Centurion, a "Vaal River Stone Bridge" 58 km out, and an Msunduzi sanitation project plotted in Johannesburg). Records at Matatiele and Cedarville, outside KZN since 2006, are 15–34 km out and stay. 1 397 MIG descriptions are cut at 700 characters. One land reform parcel ("REM/1331") has no area at the published precision and is dropped by the tiler.
   - **Size:** 23,4 MB in `data/kzn/` in 485 files (about 5,0 MB compressed). Roads and wards were single files of 7,1 MB and 4,9 MB; tiled, a view at zoom 12 downloads 22 kB and 42 kB compressed. The largest files are now the schools (3,0 MB, 285 kB compressed) and ECD centres, point layers that load whole.
9. **Other provinces and SADC layers.**
   - **Decision:** kept in full on the same basis as the KZN layers (item 8): public information, corrected or removed if the holder asks.
   - **Sources and licences:**
     - stated licences: OpenStreetMap roads, railways, stations, ports, Mozambique health facilities and SADC power lines (ODbL: attribution and share-alike on the derived files); OCHA COD-AB regions and districts (CC BY-IGO 3.0: attribution to OCHA and the national source, which each feature names); WRI Global Power Plant Database v1.3 (CC BY 4.0); OurAirports, Natural Earth and USGS mines (public domain); the World Port Index is a US NGA publication;
     - no licence stated: the MDB via DFFE, DWS, DFFE SAPAD and REEA, Eskom via the University of Pretoria, Eskom GCCA 2022, the DBE EMIS masterlist, and the police, post office, SASSA and education district layers via Esri South Africa;
     - to check: the World Bank / ESMAP dams database on energydata.info (the World Bank catalogue lists a similar dataset as CC BY 4.0, not confirmed for this one), and the Maina et al. 2019 facility list (the article in *Scientific Data* is CC BY 4.0; the dataset's own licence not confirmed).
   - **Coverage gap:** KwaZulu-Natal is not in the national structure. Over KZN the SADC set supplies Eskom transmission lines, power stations, large dams and mines; Eskom sub-transmission lines, substations, GCCA capacity, REEA applications, post offices, SASSA pay points and the 1:50 000 dams have no KZN layer. The Layers tab says so.
   - **Personal information:**
     - School telephone numbers lost their leading 0 in the source. The build restores it on landlines (area codes 010–058) and removes 7 575 numbers that read as mobiles or are not landlines, and 5 752 "99" placeholders. School and office landlines stay.
     - Principal names and e-mail addresses and REEA applicant names were removed before the set was compiled; the build finds no further mobile numbers or e-mail addresses and stops if one is left.
     - SASSA pay points (1 385) mark where grants are paid, with beneficiary counts; they are public sites, not homes, but the counts show where cash is paid out.
   - **Currency:** health facilities 2019 (check status), power stations 2021 (later REIPPPP plants missing), GCCA 2022 (field names as published), schools Q2 2025, OSM 3 Dec 2026, SADC airfields and COD-AB 12 Dec 2026 (the boundaries themselves date from 2018 to 2026 by state: "Valid from" on each), SADC power lines Overture 2026-11-18.0. REEA polygons are application sites, not built plants.
   - **Cleaning:** 120 islands in the 1:500 000 dam layer are dropped so they are not drawn as water. Dams in the 1:50 000 layer whose "name" is a DWS feature number get no name; the number stays as "DWS no". One SADC health facility plotted 1 565 km from any member state is dropped. Features with no name carry their layer's name in the source; those names are removed (117 Mozambique health facilities, 68 railway stations and 3 Eskom lines, where the layer's name had a note in brackets that the feature's did not). 78 SADC health facilities take the country and region the source service gives them; 77 lie within about 5 km of that country's border, but Alto Zaza Health Post, filed by the source under Angola, is plotted 18 km inside DR Congo, so its position needs checking. Province features are checked against 50 km outside their province, SADC features against 400 km outside the member states (the Seychelles outer islands and Saint Brandon, Mauritius, lie beyond the Natural Earth outline). Rounding to the published precision can shrink a tiny island or hole to a line; such rings are dropped (two Tanzanian districts had one each). Lines and areas are simplified to about 2 m (provinces) and 10 m (SADC).
   - **Size:** 55,8 MB in `data/sa/` and 58,0 MB in `data/sadc/` (about 15,5 MB and 16,8 MB compressed), in 6 349 files. The COD-AB boundaries account for 34 MB of `data/sadc/`; a view of the whole region at the overview level downloads 1,8 MB of districts (about 0,5 MB compressed). The largest are point files that load whole for their province or country: the DR Congo health facilities (4,3 MB) and the Eastern Cape schools (2,9 MB). A visitor downloads only the layers switched on, for the area in view. The whole site stays well under GitHub Pages' 1 GB limit.
10. **Elevation service.**
   - Open-Meteo's free API is for non-commercial use, with attribution, and has daily limits ([terms](https://open-meteo.com/en/terms)). Bheka is free and carries no advertising, so it qualifies today. Advertising, paid features or heavy traffic would need Open-Meteo's paid plan or a self-hosted DEM.
   - GLO-90 is a 90 m surface model: it smooths cuttings, embankments and small valleys and includes tree and building heights in places. The Data page says it is for planning only.
11. **Search visibility.**
    - Nothing is indexed while the repository is private.
    - On a GitHub project site (`<account>.github.io/sa-land-parcel-finder/`), `robots.txt` sits below the host root, where crawlers do not read it. The sitemap still works once submitted in Google Search Console. A custom domain (for example `bheka.co.za`, availability not checked) puts `robots.txt` at the root and builds the brand.
    - Google no longer shows the sitelinks search box (Nov 2024) and limits FAQ rich results to government and health sites, so neither is used.
    - Verifying the site in Google Search Console and Bing Webmaster Tools, and submitting `sitemap.xml`, are owner steps.
    - Municipality and ward pages are built from the same data as the map and change when it is refreshed; facts on them are only as current as the data date shown.
12. **Name.** "Bheka" was checked against SA map and property services by web search on 6 Dec 2026 and no conflict was found. The CIPC trade mark register was not searched.
13. **Contours from SRTM.**
    - SRTM was flown in February 2000 on a grid of about 30 m. Its heights have errors of several metres, more on steep slopes, follow tree and roof tops in places, and miss everything built since 2000. 1 m and 2 m contours from it look precise and are not: they show the shape of the ground, not its levels. The pane, the Data page and the guide say so, and the DXF's INFO lines say "indicative only, not survey".
    - Heights are on the EGM96 geoid, close to but not tied to the SA Land Levelling Datum.
    - Terrain Tiles are open data on AWS with no stated request limit, paid for by AWS's open data programme. A popular site should still not lean on it without limits; the 40-tile cap keeps one project under about 4 MB.
14. **Bulk parcel export.** A project can export up to 2 000 parcel boundaries at once. That is heavier use of the CSG service, and of data without an open licence (risk 1), than looking up one property. Lower `MAX_PARCELS` in `js/project-data.js`, or drop the parcel export, if DLRRD objects.
15. **App stores.** Installing from the browser needs no store. Listing in the stores is optional and is an owner decision:
    - **Microsoft Store:** package with PWABuilder (pwabuilder.com). Individual developer registration has been free since September 2025.
    - **Google Play:** a Trusted Web Activity built with PWABuilder or Bubblewrap. Needs a Play developer account (US$25 once) and `/.well-known/assetlinks.json` at the root of the domain, which a GitHub project site (`<account>.github.io/sa-land-parcel-finder/`) cannot serve. A custom domain is needed first.
    - **Apple App Store:** a wrapped web app needs an Apple Developer account (US$99 a year) and may be rejected under App Review Guideline 4.2 (minimum functionality) if it adds nothing to the website. Add to Home Screen gives iPhone and iPad users the app without the store.
    - **Mac:** Safari's *Add to Dock* (macOS Sonoma 14+) makes a real app in the user's own Applications folder; no Mac App Store listing is needed.
16. **No warranty.** The Disclaimer page says so. Do not let users rely on it for transfers, building plans or boundary disputes. They should use a land surveyor and the SG diagram for those.

## Go live on GitHub Pages

The repository was created **private**. GitHub Pages on a free account only publishes public repositories.

1. **Settings → General → Danger zone → Change visibility → Public.**
2. **Settings → Pages → Build and deployment → Source: GitHub Actions.**
3. **Actions → Deploy to GitHub Pages → Run workflow**, or push any commit to `main`.

The site will then be at `https://<account>.github.io/sa-land-parcel-finder/`.

If GitHub fails to hand the built site to Pages ("Fetching artifact metadata failed"), the workflow tries again after 30 s and 90 s in the same run. Do not use "Re-run failed jobs" for this: it stores a second copy of the site and the deploy then refuses both. Run the workflow again instead.

**Search pages**
- The deploy workflow builds them after assembling the site, using the address GitHub Pages reports (`actions/configure-pages`), so canonical links and the sitemap follow a custom domain automatically.
- After the first deploy, add the site to Google Search Console and Bing Webmaster Tools and submit `<site>/sitemap.xml`.

**Custom domain**
- Add it under Settings → Pages. Recommended for search: see risk 11.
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

Unit tests cover the items below. They also check the published procurement files (totals to the cent, municipal codes, no ID numbers) and the project-site files (counts reconcile, every point in a South African municipality, no links, e-mail addresses, names or phone numbers), the KwaZulu-Natal layers (counts reconcile with the source, no mobile numbers or e-mail addresses, every feature in the province, styles, and what the property card finds at a Durban point), and the other provinces and SADC layers (counts reconcile with the source files and across parts, no mobile numbers or e-mail addresses, school landlines well formed, every feature inside its part and province, only the parts in view load, and what the card finds in Johannesburg), and the tiled layers (every listed file exists at its listed size, every feature is at full detail, cells hold only what lies in them, the drawing levels keep only the style, and coordinates decode).
- projection against trig beacons, areas, directions and formatting
- the search parser and SQL escaping
- parcel descriptions and exports
- My map: measurements against the geodesic functions, circle rings, elevation sampling and profile totals, every export format, and the GeoJSON, CSV and KMZ readers
- the project: area limits, ArcGIS ring order, line and polygon clipping (holes, concave areas, shared edges), tile maths, Terrarium decoding, marching squares (planes, cones, saddles, gaps), simplifying, contours inside an area, the heights CSV and every project export
- the app: platform detection for the install steps, the manifest (icons, screenshots and their sizes, shortcuts, file handlers), the Apple touch icon, the CSP and the service worker's file list
- the search pages: one page per guide, province, municipality and ward, unique titles, descriptions of 70 to 160 characters, canonical links, valid structured data, every internal link resolving, and no ECD centre named

To build the search pages locally into a copy of the site:

```bash
mkdir -p /tmp/site && cp -r index.html sw.js manifest.webmanifest css js icons vendor data LICENSE /tmp/site/
node tools/seo/build.mjs /tmp/site http://127.0.0.1:8081/
python3 -m http.server 8081 --directory /tmp/site
```

The share image `icons/og.png` (1 200 × 630) is a screenshot of `tools/seo/og.html`.

```bash
node tests/e2e.cjs http://127.0.0.1:8080/ shots
```

The browser tests need Playwright and Chromium. A shorter set, about two minutes, covers print to PDF, My location (allowed and refused), the CSG being down and coming back, offline use from the service worker (only against an https address), and the page fitting iPhone SE, iPhone 13, Pixel 7 and iPad Mini screens in every tab:

```bash
node tests/checks.cjs http://127.0.0.1:8080/ shots-checks
```

- They run against the live CSG service on desktop, iPhone and iPad viewports and save screenshots to `shots/`.
- They check that the tiled layers load the right level and only the cells in view (the KZN overview at zoom 8, wards near Johannesburg at zoom 15, SADC main roads near Gaborone at zoom 9).
- Basemap tiles, elevations and terrain tiles are stubbed. The terrain stub is a made-up hillside encoded as Terrarium PNGs by the test itself, so the project step checks the contour count, the clipped export and that a second interval loads no new tiles.

GitHub Actions runs the unit tests on every push.

The builds below tile the line and area layers when they finish. To tile a flat set again by hand: `python3 tools/tiles/tile.py data/<set> <decimals>` (5 for kzn and sa, 4 for sadc).

To rebuild the KwaZulu-Natal layers from the theme files (needs shapely):

```bash
python3 tools/kzn/build.py "<folder with the 10 KZN GIS .kmz files>"
python3 -m unittest discover -s tools/kzn
```

To rebuild the other provinces and SADC layers (needs shapely):

```bash
python3 tools/sa/build.py sa "<folder with the 64 province .kmz files>"
python3 tools/sa/sadc_airfields.py "<folder with OurAirports airports.csv, runways.csv, regions.csv>" airfields.geojson 2026-12-12
python3 tools/sa/build.py sadc "<folder with the 9 SADC .kmz files>" uncorrected --no-corrections
python3 tools/sa/maina_countries.py uncorrected --date 2026-12-12
python3 -I tools/sa/sadc_codab.py "<download folder>" codab 2026-12-12
python3 -I tools/sa/sadc_powerlines.py 2026-11-18.0 codab/regions.geojson powerlines.geojson "<cache folder>"
python3 tools/sa/build.py sadc "<folder with the 9 SADC .kmz files>" --replace airfields=airfields.geojson --replace regions=codab/regions.geojson --replace districts=codab/districts.geojson --replace power-lines=powerlines.geojson
python3 -m unittest discover -s tools/sa
python3 -m unittest discover -s tools/tiles
```

To rebuild the place lists from an Overture divisions file (needs pyarrow):

```bash
python3 -I tools/places/build.py "<division.parquet>" 2026-11-18.0
python3 -I tools/places/build.py "<division.parquet>" 2026-11-18.0 --sadc
```

## When a source is down

| Source down | What Bheka does |
|---|---|
| CSG map service | The banner says boundaries and parcel search may not work, and that the Layers tab, tenders and My map still work. Retry asks again. No copy of the cadastre is held yet. |
| A base map | After 6 tiles fail within 15 s with none loading, the map switches: Streets → Topographic → Satellite, Satellite → Streets → Topographic, Topographic → Streets → Satellite, then none. The banner names both maps; Retry goes back to the chosen one. The link and the saved setting keep the user's choice. Offline, nothing switches. |
| Nominatim | Place search uses `data/places/za.json` and the SADC place files for 5 minutes, and the banner says so. Results show the place kind, district and province, and the country outside South Africa. |
| Open-Meteo | Heights come from the Terrain Tiles, with a note in the pane. |
| Terrain Tiles, JRC water | Contours and the water reading fail with a message. No fallback yet. |

The fallback logic is in `js/fallback.js` (unit-tested in `tests/fallback.test.mjs`); `tests/checks.cjs` runs each outage in a browser.

**Health check.** `.github/workflows/health.yml` runs `tools/health/check.mjs` every hour at minute 23. It asks each of 10 sources (CSG, the three base maps, Nominatim, Terrain Tiles, Open-Meteo, JRC water, Municipal Money and the site itself) for one small thing, and checks again 30 s later if one fails. A source that fails both times gets an issue labelled `source-down`, which GitHub notifies the repository owner of; one issue per source, closed with a comment when the source answers again. eTenders and the Restricted Suppliers report are not checked hourly: from GitHub's runners most new connections to eTenders time out at first (the first run, 12 Dec 2026, flagged both falsely), and the procurement refresh reports them instead: a daily refresh that cannot connect to eTenders keeps its own `source-down` issue open (see Failures below), and any other failure of the refresh fails the run and e-mails. The run stays green either way. Locally: `node tools/health/check.mjs` prints the table without touching GitHub.

## Procurement data refresh

`.github/workflows/refresh-procurement.yml` keeps `data/procurement/` current. Details are in `tools/procurement/README.md`.

| Job | When (SAST) | Source |
|---|---|---|
| daily | 02:00 | eTenders awarded tenders and open tenders, construction categories |
| weekly | Mondays 03:30 | National Treasury Restricted Suppliers report, plus a full eTenders sweep |
| quarterly | 7 Jan, Apr, Jul, Oct 04:15 | Municipal Money cubes `municipalities`, `uifwexp`, `audit_opinions`, plus `capital_v2`, `grants_v2`, `repmaint_v2` and `financial_position_v2` for the infrastructure figures |

- **Commits:** it commits only when the published layers change, adds a row to `data/update_log.csv` and sets the "Data updated" date shown on the map.
- **Failures:** if a source fails or returns nothing, the run fails and the layers stay as they were. GitHub e-mails the failure to whoever last changed the schedule in the workflow file. The one exception is a daily run that cannot connect to eTenders at all (eTenders refused GitHub's runners on 12 and 13 Dec 2026): it passes, keeps the layers as they were and keeps one issue labelled `source-down` open, which closes itself when a daily run reaches eTenders again. While the issue stays open the run fails once a week, on the 7th, 14th, ... day, as a reminder that the awards are getting old. The weekly, quarterly and backfill jobs still fail when eTenders is down.
- **Manual run:** Actions → Refresh procurement data → Run workflow, and pick the job. `backfill` rebuilds `tools/procurement/src/st2.json` from a full sweep.
- **Actions minutes:** while the repository is private, the runs use the account's Actions minutes. Measured on GitHub on 6 Dec 2026: a weekly run took 13 min 07 s (75 pages at 10 s a page), and a daily run of 8 pages took 2 min 40 s. A 28-page daily run should take about 6 minutes. GitHub rounds each run up to the minute, so the jobs use about 245 minutes a month (30,4 × 6 + 4,35 × 14), against 2 000 free minutes on GitHub Free; check your plan. Public repositories use no minutes.

## Licence

- **Code:** MIT. See `LICENSE`.
- **Leaflet:** BSD-2-Clause. See `vendor/leaflet/LICENSE`.
- **Leaflet.markercluster:** MIT. See `vendor/leaflet.markercluster/LICENSE`.
- **Procurement and municipal data:** National Treasury. The eTenders site states no licence; its OCDS feed is published under the PDDL 1.0. Boundaries CC BY 3.0 IGO, GeoNames CC BY 4.0, OpenStreetMap ODbL.
- **Project sites:** coordinates as published in public-sector tender documents; the documents state no licence.
- **KwaZulu-Natal layers:** KZN provincial GIS and Municipal Demarcation Board (no licence stated); railways © OpenStreetMap contributors (ODbL); airfields OurAirports (public domain).
- **Place indexes (`data/places/za.json`, `data/places/sadc/`):** © OpenStreetMap contributors (ODbL), via the Overture Maps Foundation. Share-alike applies to the files.
- **Other provinces and SADC layers:** as listed under risks, item 9; OpenStreetMap-derived files © OpenStreetMap contributors (ODbL); WRI power stations CC BY 4.0; SADC regions and districts © OCHA and the national sources named on each feature (CC BY-IGO 3.0).
- **Build tools (not part of the site):** shapely (BSD-3-Clause), pyarrow (Apache-2.0), and poppler's `pdftotext` (GPL), which the workflow installs and runs as a separate program.
- **Cadastral data:** © Chief Surveyor-General, DLRRD. It is not covered by this licence.
- **Map tiles:** © their respective providers.
- **Surface water:** Source: EC JRC/Google (Pekel et al. 2016, Nature 540: 418–422); produced under the Copernicus Programme, free of charge and without restriction of use.
- **Elevations:** Open-Meteo (CC BY 4.0); Copernicus DEM GLO-90 © DLR e.V. 2010–2014 and © Airbus Defence and Space GmbH 2014–2018, provided under COPERNICUS by the European Union and ESA.
