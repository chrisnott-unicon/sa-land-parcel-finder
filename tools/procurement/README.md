# Procurement data pipeline

This folder builds the files in `data/procurement/` that the Tenders tab reads. `BRIEF.md` is the original build brief that came with the 6 Dec 2026 data.

The website does not run any of this. It only reads the published JSON files.

## Sources

All sources are public.

| File in `src/` | Source | Refresh |
|---|---|---|
| `st2.json` (not stored; shape in `st2_sample.json`) | eTenders awarded tenders, `https://www.etenders.gov.za/Home/PaginatedTenderOpportunities?status=2` | weekly |
| `restricted.json` | National Treasury OCPO Restricted Suppliers report, parsed by `parse_restricted.py` | weekly |
| `munis.json`, `irr.json`, `ao.json` | Municipal Money API (municipaldata.treasury.gov.za): municipalities, irregular expenditure, audit opinions | quarterly |
| `mun.geojson` | geoBoundaries ZAF ADM3, MDB 2020 boundaries (CC BY 3.0 IGO) | when the MDB redraws |
| `ZA.txt` | GeoNames postal places (CC BY 4.0) | yearly |
| `nom.json` | Nominatim (OpenStreetMap, ODbL) cache for towns GeoNames misses | as new towns appear |

## Rebuild

Needs Python 3 with `shapely`, and `pdftotext` from poppler.

```bash
curl -sL https://ocpo.treasury.gov.za/RestrictedSupplier/RestrictedSuppliersReport.pdf -o rs.pdf
```

```bash
pdftotext -layout rs.pdf rs.txt && python3 parse_restricted.py rs.txt src/restricted.json
```

Download the eTenders awarded list into `src/st2.json`, in the record shape of `src/st2_sample.json`.

```bash
python3 build_layers.py src out
```

```bash
python3 publish.py out src ../../data/procurement
```

```bash
cd ../.. && npm test
```

**What `npm test` checks in the published files:**
- counts and the rand total against `meta.json`, to the cent
- every award sits in a known municipality inside South Africa
- no defunct municipal codes and no stale audit years
- no ID numbers in the restricted register

## Changes made on 6 Dec 2026

**Municipality matching**
- `build_layers.py` matched two boundaries by name to municipalities that were disestablished in 2016:
  - "Mbombela" went to MP322 instead of City of Mbombela, MP326.
  - "Naledi" went to Free State FS164 instead of Naledi, North West, NW392.
- Those two areas therefore showed 2014/15 audit results and the wrong province.
- The name table now maps both to the current codes, and the build warns when a matched municipality's latest audit is more than three years old.
- `publish.py` applied the same correction to the 6 Dec 2026 layers. Their `meta.json` lists it.

**Output files**
- `publish.py` writes `.json` names so GitHub Pages compresses the files.
- It rounds coordinates to 5 decimals, about 1 m.

## Not done yet

- **Scheduled refresh.** There is no weekly refresh job. eTenders, OCPO and Municipal Money could not be reached from the build environment, so a scheduled GitHub Action could not be tested.
- **Geocoding.** Placing awards at the tender town is the weakest part of the data. Geocoding the place names in tender descriptions would improve it.
