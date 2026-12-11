# Procurement data pipeline

This folder builds the files in `data/procurement/` that the Tenders tab reads. `BRIEF.md` is the original build brief that came with the 6 Dec 2026 data.

The website does not run any of this. It only reads the published JSON files.

## Sources

All sources are public.

| File in `src/` | Source | Refresh |
|---|---|---|
| `st2.json` | eTenders awarded tenders in the construction categories, `https://www.etenders.gov.za/Home/TenderFilter/?status=2&category=…`. Contact names, phone numbers and e-mail addresses are dropped. | daily (recent tenders), weekly (all) |
| `restricted.json` | National Treasury OCPO Restricted Suppliers report, parsed by `parse_restricted.py`. Companies only: the report also lists people by ID number, and those are never stored. | weekly |
| `munis.json`, `irr.json`, `ao.json` | Municipal Money API (municipaldata.treasury.gov.za): cubes `municipalities`, `uifwexp` (item `irregular`) and `audit_opinions` | quarterly |
| `nom.json` | Nominatim (OpenStreetMap, ODbL) cache for towns GeoNames misses. A town Nominatim cannot find is cached as `null`; delete the entry to try it again. | daily, new towns only |
| `mun.geojson` | geoBoundaries ZAF ADM3, MDB 2020 boundaries (CC BY 3.0 IGO) | by hand, when the MDB redraws |
| `ZA.txt` | GeoNames postal places (CC BY 4.0) | by hand, yearly |

**Construction categories.** `update.py` reads the eTenders category list and keeps the categories that match the `CAT` rule in `build_layers.py`: Civil engineering, Construction, Construction of buildings, Services: Building, Services: Civil, Services: Electrical, and Specialised construction activities. If eTenders adds or renames a matching category, the run summary says so.

**Construction scope.** These categories also hold work that is not construction. `rules.py` leaves out an award line when, in this order:
- the description is professional or other services: consultants, engineers or architects appointed, construction monitoring or supervision, catering, cleaning, security and the like (`EXCL`);
- it is supply and delivery only: goods, materials or spares, with no installation, erection, construction, repair or other work named;
- it is radar equipment, unless a tower or other construction is named;
- it is maintenance or repair of transformers, switchgear or locomotives, with no construction, building or civil work named;
- the supplier's name contains "consult" and the description names no construction at all. Many firms called "consulting" build, so their name alone is not enough: on TCTA's MCWAP-2A, Entsika Consulting Services is Sinohydro's joint-venture partner, and the two award lines add up to the R 17,2 bn contract.

Every line left out is listed with its rule in `data/procurement/excluded_awards.csv`, and `meta.json` gives the count and value in `awards_excluded_not_construction`, `awards_value_excluded_not_construction` and `awards_excluded_by_rule`.

**Checks on awards.**
- `value_check` marks a value that is probably a capture error. Such a line stays in the layer but is left out of the municipal totals. It is set when:
  - the description asks for a CIDB grade ("8 GB or higher", "7CE", "grade 6") and the value is more than 5 times that grade's upper limit. The limits are in `CIDB_GRADE_LIMIT` in `rules.py`, believed to be those of the 2019 adjustment (Government Gazette 42561) and still to be checked against the gazette. The margin allows for VAT, escalation and term contracts, which reach 3 to 5,4 times the limit (the 5,4 one is flagged); the capture errors found were 38 to 88 times it;
  - or the value is R 1 bn or more for a school, clinic, hall, house, toilets, library, community centre, road repair or similar small asset;
  - or the value is R 1 bn or more for repair, refurbishment, maintenance or renovation work, or for a numbered site.
- `date_check` marks an award date after the build date, or more than a year before the tender closed.
- `enterprise_type` is the type as published, trimmed. The municipal EME share classes it with `etype` in `rules.py`: EME if it contains the word "eme", "exempted micro" or "emerging"; else QSE if it contains "qse" or "qualifying small"; else GEN if it starts with "gen" or "large", or contains "generic" or the word "lme"; else Other.
- Supplier names are upper case with brackets balanced: eTenders wraps many names in brackets and cuts some off inside one.
- `RENAME` in `build_layers.py` gives current names where Municipal Money still has an old one (NW383 Mahikeng).

## Scheduled refresh

`.github/workflows/refresh-procurement.yml` runs `update.py`. Times are SAST; GitHub may start a scheduled run late when it is busy.

| Job | When | What it does |
|---|---|---|
| daily | 02:00 every day | Fetches awarded construction tenders published in the last 900 days (about 28 pages of 100), merges them into `st2.json`, geocodes new towns and rebuilds. |
| weekly | 03:30 on Mondays | Downloads the Restricted Suppliers report and compares it with `restricted.json`, ignoring row numbers. Also sweeps every awarded construction tender, so late awards on older tenders are caught. Rebuilds. |

**Why the daily job reads 900 days back**
- Awards are slow. Of the construction award lines since Jan 2024, half came 177 days or more after the tender closed, and 99 % within 718 days.
- eTenders lists awarded tenders by publication date and ignores requests to sort by award date. A new award on an old tender can therefore be anywhere in the list.
- So the daily job reads 900 days back and catches about 99 % of new awards the next morning. The Monday sweep catches the rest, at most 7 days late.

**Connections from GitHub**
- From GitHub's runners most new connections to eTenders time out after about 2,5 minutes (6 Dec 2026). A fetcher that opens a connection per page spent 36 minutes on 28 pages.
- `update.py` therefore keeps one connection open per host, connects with a 30 s limit and retries after 5–60 s.
- With that, a daily run with 8 pages took 2 min 40 s on GitHub, and a weekly run with all 75 pages took 13 min 07 s (10 s a page, no retries).

**Merging**
- A fresh eTenders record replaces the stored record with the same eTenders id.
- Award lines that eTenders marks as deleted are left out. Organs of state delete a line when they correct an award.
- Award lines are then de-duplicated on tender number + supplier + value, keeping the earliest award date.
- The run summary gives the number of lines dropped.

**Geocoding**
- Towns that neither GeoNames nor `nom.json` knows are sent to Nominatim, one request a second, up to 300 a run.
- The User-Agent names the project and the repository URL. It does not include anyone's e-mail address.

**Commit rule**
- The run rebuilds into a temporary folder and compares `awards.json`, `municipalities.json`, `restricted.json`, `unplaced_awards.csv` and `excluded_awards.csv` with the published files.
- Only if one of them changed does it:
  - copy the layers and the changed inputs in;
  - set `meta.json` `updated`;
  - add a row to `data/update_log.csv`;
  - run the tests, commit and push.
- The run then starts the Pages deployment, because a push made by the workflow does not start other workflows.

**Log**
- `data/update_log.csv` has one row per run that changed the layers. Its columns are date, job, tenders_fetched, added, removed, date_check, value_check, unplaced, awards_placed, awards_value_placed and restricted_companies.
- `added` and `removed` compare award lines (placed and unplaced) with the previous build, by tender number + supplier + value.
- `date_check` and `value_check` count the award lines with those flags (see Checks on awards).
- Every run, changed or not, writes the same figures to the run's summary page in Actions.

**Failures**
- `update.py` exits non-zero, and the run fails, when:
  - a source fails after four tries, or returns nothing (exit 2);
  - the new build would lose more than 10 % of placed awards, more than 5 municipalities or half the restricted companies (exit 3);
  - the build fails (exit 4).
- Nothing is written, so the published layers stay as they were.
- GitHub e-mails failed scheduled runs to the person who last changed the schedule in the workflow file. Check that this reaches you: Settings → Notifications → Actions on github.com.
- A Nominatim failure does not fail the run. Those towns stay unplaced until the next run.

**Why not the eTenders OCDS API?**
- The OCDS API at `ocds-api.etenders.gov.za` was tested on 6 Dec 2026. It cannot supply the award layer:
  - **Wrong date.** Its `dateFrom`/`dateTo` filter is the tender's publication date, not the award date. A three-day window holds only newly advertised tenders. In 1 098 releases from 2–9 Nov and 3–5 Dec 2026, none carried an award.
  - **Missing fields.** Its releases have no eTenders category, province or town, and its awards have no date. The construction filter and the geocoding need those fields.
  - **Server errors.**
    - PageSize 1000 and 500 return HTTP 500.
    - About 1 record in 8 fails even at PageSize 1: 113 of 900 offsets in 2–9 Nov.
    - 4 of 12 awarded tenders tested failed on the single-release endpoint.
- The eTenders site feed is the source `st2.json` was built from. It has all of these fields and filters by category on the server.

## Rebuild by hand

Needs Python 3 with `shapely`, and `pdftotext` from poppler.

```bash
python3 update.py weekly
```

The steps it runs, if you need them one by one:

```bash
curl -sL https://ocpo.treasury.gov.za/RestrictedSupplier/RestrictedSuppliersReport.pdf -o rs.pdf
```

```bash
pdftotext -layout rs.pdf rs.txt && python3 parse_restricted.py rs.txt rs.json
```

`parse_restricted.py` writes companies only, and stops with an error, writing nothing, if any row looks run together with another:
- pdftotext shifts the columns from page to page and wraps long cells, so a row is found by the line with its number and both dates, and its wrapped lines by blank lines between rows or, failing those, by the next row number;
- the parse fails if the row numbers do not run 1, 2, 3, … without a gap, if cells are centred in their rows with no blank lines between rows (a wrapped line could then belong to either row), or if a page has numbers but no row could be read;
- a row fails if it has a date in its name, reason or Restricted By text, page header or footer text, text left of the names, a person's name (`SURNAME, F`), or a name ending in a stray piece of a registration number (` 20`, ` 19` or ` 201`). Numbered names such as `Ensemble Trading 2053 CC` pass.
- `test_parse_restricted.py` holds small text samples of these layouts. The parser was written while the report could not be downloaded, so it has not yet been run on the real report.

If it fails, read the rows it names in `rs.txt` and fix the parser; do not publish the register by hand. Save its output as `src/restricted.json`.

```bash
python3 build_layers.py src out
```

```bash
python3 publish.py out src ../../data/procurement
```

```bash
cd ../.. && npm test && python3 -m unittest discover -s tools/procurement
```

**What `npm test` checks in the published files:**
- counts and the rand total against `meta.json`, to the cent
- every award sits in a known municipality inside South Africa
- no defunct municipal codes, and no audit year more than one year behind the latest
- no ID numbers in the restricted register
- the format of `meta.json` dates and `data/update_log.csv`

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

**Backfill**
- `st2.json` was created on 6 Dec 2026 by a full sweep: 7 486 of the 7 487 awarded construction tenders that eTenders listed.
- The rebuilt layers differ from the 6 Dec layers built from the original snapshot:

| | Award lines | Value |
|---|---:|---:|
| 6 Dec layers (placed and unplaced) | 5 047 | R 286 101 143 545,90 |
| less lines repeating tender number + supplier + value | −99 | −R 11 991 205 631,48 |
| less lines eTenders now marks as deleted | −252 | −R 19 476 999 943,40 |
| less repeats whose first line is dated before 1 Dec 2023 | −2 | −R 5 774 981,00 |
| less a tender no longer found by its number | −1 | −R 249 999,00 |
| plus a line not in the snapshot (RFP13/26, 20 Oct 2026) | +1 | +R 7 812 000,00 |
| **Rebuilt layers** | **4 694** | **R 254 634 724 991,02** |

- Of the rebuilt lines, 4 494 worth R 242 086 921 049,42 are placed and 200 worth R 12 547 803 941,60 are unplaced.
- The deleted lines were checked one by one against eTenders on 6 Dec 2026.
- Most deleted lines were wrong captures that the organ of state replaced. For example, ZNTL03564W had two deleted lines of R 5 581 248,00 and one live line.

## Not done yet

- **Geocoding.** Placing awards at the tender town is the weakest part of the data. Geocoding the place names in tender descriptions would improve it.
- **Boundaries and GeoNames** are refreshed by hand.
