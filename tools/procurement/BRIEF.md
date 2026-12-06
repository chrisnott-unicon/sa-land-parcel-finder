# Procurement map layers: construction only

Built on 6 Dec 2026 by `build_layers.py`. All layers are GeoJSON in EPSG:4326, with one feature per row. Paste this file into the Claude Code chat as the build brief.

## What is public from CSD

The Central Supplier Database (CSD) is open only to organs of state and to each supplier for its own record. Supplier addresses, directors, B-BBEE certificates and tax status cannot be published.

These layers use the public outputs that CSD feeds:

| Layer | Source | CSD link |
|---|---|---|
| `awards_construction.geojson` | eTenders awarded tenders, construction categories, awards made since 1 Dec 2023 | Every winner must be registered on CSD. Enterprise type (EME or QSE) is taken from the award notice. |
| `restricted_suppliers.geojson` | National Treasury Restricted Suppliers report, generated 15 Sep 2026 | The register is kept in CSD and blocks registration. |
| `municipalities.geojson` | MDB 2020 boundaries, Municipal Money and eTenders | Each municipality's own construction awards, irregular expenditure and audit outcome. |

The Register for Tender Defaulters is currently empty, so it has no layer.

## Layer schemas

### awards_construction (points, 4 832 features)

| Field | Content |
|---|---|
| `tender_no`, `description`, `category`, `client`, `province`, `town` | As published on eTenders |
| `award_date`, `award_value` | ZAR, VAT as published |
| `supplier`, `enterprise_type` | Winning company; EME or QSE as declared |
| `csd_restricted`, `csd_restriction` | `csd_restriction` holds `{reason, from, to, by, active, restricted_after_award}` |
| `value_check` | `true` when the published value is at least R1 bn on repair or maintenance scope, which is likely a capture error |
| `municipality`, `municipality_code` | The MDB municipality that the point falls in |
| `location_basis`, `location_precision` | Read the caveat below |

**Location caveat.** The eTenders "town" field is often the client's office, not the site. For example, TCTA's Lesotho Highlands award plots in Tshwane.
- 409 points fall in a different province from the one on the tender. These are marked `location_precision: "town (province differs from tender - check)"`.
- 215 awards could not be placed. They are listed in `unplaced_awards.csv` and are worth R12,65 bn.
- Show `location_basis` in every popup.

### municipalities (polygons, 213 features)

| Field | Content |
|---|---|
| `code`, `name`, `province`, `category` | Metro or local municipality |
| `own_awards_count`, `own_awards_value` | Construction awards made by the municipality itself and published on eTenders |
| `own_awards_eme_share_pct` | Share of that value won by EMEs |
| `own_awards_top_supplier`, `own_awards_top_supplier_share_pct` | Largest supplier and its share of that value |
| `own_awards_to_restricted_suppliers` | Number of the municipality's awards won by a supplier now on the restricted list |
| `irregular_expenditure` | `{ "2021/22": R, "2022/23": R, "2023/24": R }`, taken from audited annual financial statements |
| `audit_outcome`, `audit_year` | Latest audit outcome |
| `suppliers_restricted_by_municipality` | Number of suppliers this municipality has restricted |
| `municipal_money_url` | Link to the profile |

Only 57 of the 213 municipalities publish construction awards on eTenders. Most award through their own portals, so a zero means "not on eTenders", not "no spend". Say this in the legend.

### restricted_suppliers (points, 165 companies)

- Fields: `supplier`, `registration_no`, `reason`, `from`, `to`, `restricted_by`, `active` and `location_basis`.
- Natural persons and ID numbers are removed (POPIA).
- 54 entries are placed at the restricting municipality.
- The other 111 have `geometry: null` because a national or provincial body restricted them. Show those in a table, not on the map.

## Presentation spec

- **Awards layer:** cluster the points, with cluster labels showing count and total value. Size each point by `sqrt(award_value)` and colour it by `enterprise_type`.
  - Draw a red ring where `csd_restricted` is true.
  - Use a dashed outline where `value_check` is true.
- **Awards popup:** show the tender number, description, client, supplier (EME or QSE), value formatted as `R 1 234 567,89`, award date as `24 Nov 2026`, and `location_basis`.
  - If the supplier is restricted, add: "Supplier restricted by <by> from <from> (reason). Restricted after this award."
- **Municipal choropleth:** let the user switch the shading between:
  - own awards value;
  - top-supplier share;
  - irregular expenditure 2023/24;
  - audit outcome (categorical: clean, unqualified with findings, qualified, adverse or disclaimer, outstanding).
- **Filters:** province, municipality, client, supplier search, value range, date range, EME or QSE, and "restricted suppliers only".
- **Side panel:** when a municipality is clicked, show its own awards table, a three-year irregular expenditure bar chart, the audit outcome, and the suppliers it has restricted.
- **Footer credits:** eTenders (National Treasury); Restricted Suppliers report (National Treasury OCPO); Municipal Money (National Treasury); boundaries from MDB via OCHA and geoBoundaries (CC BY 3.0 IGO); GeoNames (CC BY 4.0); © OpenStreetMap contributors (ODbL).
- **Disclaimer on the site:** "Published government data shown as received. A restriction or a concentration of awards is not a finding of wrongdoing."

## Keeping it current

1. Run a weekly job (cron or GitHub Action) that:
   - pulls `PaginatedTenderOpportunities?status=2` from eTenders into `st2.json`, using the record shape in `src/st2_sample.json` (`awards: [{company, amt, date, etype}]`);
   - re-downloads the Restricted Suppliers PDF and parses it into `restricted.json` (parser in `parse_restricted.py`);
   - refreshes the Municipal Money cubes `uifwexp`, `audit_opinions` and `municipalities` every quarter;
   - runs `python3 build_layers.py <src> <out>`.
2. Geocoding:
   - New towns: fill `nom.json` from Nominatim at no more than 1 request a second, with a descriptive User-Agent.
   - Better: geocode place names in the tender descriptions, or add the site coordinates from your own benchmark library.
3. Serving: convert to vector tiles (tippecanoe → PMTiles) if the awards layer grows past roughly 20 000 points.
