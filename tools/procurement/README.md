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

## Placement

The eTenders town is usually the client's office. SANRAL's N3 upgrade at Hammarsdale (N.003-020-2023/1) was plotted at its Pietermaritzburg office. `build_layers.py` (awards) and `open_tenders.py` (open tenders) therefore place a record in this order:
1. At a place the description names, found by `places.py`. Both scripts use this one file.
2. At a point inside the client municipality, when the client is a municipality and the town falls elsewhere or cannot be placed.
3. At the tender town: GeoNames (`ZA.txt`), then `nom.json`. The first candidate inside a municipality of the tender's province wins. Otherwise the first candidate inside any municipality is used, marked `town (province differs from tender - check)`.

**Places in the description** (`places.py`)
- Candidates are GeoNames postal places and the settlements in `nom.json`. A `nom.json` entry counts only if its OpenStreetMap kind is a settlement (city, town, village, hamlet, suburb, quarter, neighbourhood, locality, residential, railway) and its name is the cached name. The cached "CAPE" (Cape Town) and "MKHUZE" (a road in eThekwini) therefore do not count.
- Names are matched as whole words, ignoring case and accents. The longest name at each position wins, and names have 4 letters or more.
- Never counted:
  - province names, district names, and municipal names that are not a place's name ("Msukaligwa", "City of Cape Town");
  - `STOP`: Central, Industria, Station, North, South, East, West, Rugby, Highveld, Bedford (Bedford Orthopaedic Unit, Mthatha) and Dube (Dube TradePort, and schools named after John Dube);
  - a name after a `PREFIX` word: New, Port, Fort, Mount, Mt, East, West, North, South, Upper, Lower, Great, Greater, Little, Old, Kwa, Lake, Farm or Under. "New Hanover" is not Hanover, and "under cost centre Newcastle" names an office;
  - a name before a `SUFFIX` word: Street, Road, Avenue, Drive, Lane, Crescent, Boulevard, Park, TradePort, River, Corridor, Regional, Cost (centre), Local, Municipality, Metro, District, Region, Province, Cluster or Circuit, with their short forms and plurals;
  - a name in a list that ends in Municipalities, Districts or Regions ("eMalahleni, Emakhazeni & Steve Tshwete Municipalities");
  - the ends of a PRASA corridor ("Corridor 10 Roodepoort to Industria").
- **Guard.** The place must lie in a municipality of the tender's province. If the client is a municipality, the place must lie in it. Otherwise, if the description names municipalities ("… Local Municipality", "City of …"), it must lie in one of them.
- A name is skipped:
  - when its points that pass the guard are more than 10 km apart. This applies to Cape Town, Durban, Pretoria and other large places, and to Simon's Town;
  - when GeoNames has more of its points in other provinces than in the tender's. One of GeoNames' Durban points is in Johannesburg.
- `WRONG` drops GeoNames points that a check of the 11 Dec 2026 matches found far from their place: Amersfoort, Joubertina, Kareedouw, Elandsfontein, Dundonald, Mkhuhlu and Kabokweni.
- Nothing changes if the only places left are the tender town, or places within 5 km of where the town is plotted.
- Several places within 50 km of each other are plotted between them. Otherwise the record is plotted at the first place named.
- **Output.**
  - `location_precision` is "place in description".
  - `location_basis` reads, for example, "Place named in the description (GeoNames): Hammarsdale", "Places named in the description (GeoNames): Edenburg, Reddersburg; plotted between them" or "…; plotted at the first".
  - `place` holds the places' names joined by ", ". It is null for records placed another way.
  - `municipality_code` and `municipality` follow the point. `town` stays as published.
  - `client_municipality_code` and the municipal totals do not change.
- **11 Dec 2026.**
  - 443 of 4 279 placed award lines (427 tenders) were placed this way. 26 of them were awards whose town could not be placed.
  - 17 of 211 placed open tenders were placed this way. eTenders could not be reached from the build machine that day, so the published open tenders were re-placed from their published fields (see Open tenders, Placement).
- **Review.**
  - Every accepted name was checked against its point, and the relocated awards were read in full while the rules were set.
  - A fresh random sample of 60 relocated award tenders had no wrong placement. All 17 open tenders were read too.
  - Records with several sites, and roads between two places, sit at one of the places or between them.
  - A few GeoNames postal points sit some kilometres from the centre of their place, for example Boitekong, Ndabakazi and Letaba.
- Tenders whose province is "National" are never moved, because no municipality passes the province guard. On 11 Dec 2026, 41 of the 128 National award lines named a place.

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

## Open tenders

`open_tenders.py` publishes the construction tenders that are open for bids. The daily job runs it after the award refresh.

| File in `data/procurement/` | Content |
|---|---|
| `open_tenders.json` | GeoJSON points, one per open tender that could be placed. Its `meta` member holds the counts. |
| `open_tenders_unplaced.csv` | Open tenders that could not be placed: `tender_no, client, province, town, category, closing, description`. |
| `open_tenders_excluded.csv` | Open tenders in the construction categories left out by the scope rules: the same columns plus `rule`. |

**Source**
- The award refresh's feed, with status 1 instead of 2: `https://www.etenders.gov.za/Home/TenderFilter/?status=1&category=…`. Status 1 is the list of tenders eTenders shows as advertised (`status` "Published"). The client, retries, User-Agent and construction categories are `update.py`'s.
- The list is short, so every run reads it whole: 299 tenders in 3 pages of 100 on 11 Dec 2026, in about 10 s. No date window is needed.
- A tender is open when its `closing_Date` is after the time of the run, in SAST. eTenders gives local times with no offset, and the build reads them as SAST (UTC+2). A tender closing at 23:30 on 11 Dec has therefore closed for a run at 00:30 SAST on 12 Dec, although that is still 11 Dec in UTC.
- The run at 02:00 SAST keeps a tender that closes at 11:00 that day. The map should hide a tender once its `closing` has passed.
- Every run builds the files afresh, so tenders that have closed drop out.

**Fields** (eTenders feed, status 1, 11 Dec 2026)

| eTenders field | Published as |
|---|---|
| `id` | `tender_id`. The OCDS ocid is `ocds-9t57fa-` followed by this number. |
| `tender_No` | `tender_no` |
| `description` | `description`, with e-mail addresses and phone numbers removed |
| `category` | `category` |
| `type` | `method`: Request for Bid(Open-Tender), Request for Quotation, Request for Proposal, … |
| `organ_of_State` | `client` |
| `province`, `town` | `province`, `town` (`town` with e-mail addresses and phone numbers removed) |
| `date_Published` | `published` (date) |
| `closing_Date` | `closing`, ISO 8601 with `+02:00` |
| `briefingSession`, `briefingCompulsory`, `compulsory_briefing_session`, `briefingVenue` | `briefing`: `{date, compulsory, venue}`, or `null` when there is no briefing session. Despite its name, `compulsory_briefing_session` holds the date of any briefing. |
| `description`, else `conditions` | `cidb_grade`, by `rules.cidb_grade`. On 11 Dec 2026, 34 of 299 notices gave the grade in the description and 39 more only in their special conditions. `conditions` itself is not published. |
| `supportDocument[]` | `etenders_url`: the eTenders download link of the first active document, in the form the OCDS API uses (`https://www.etenders.gov.za/home/Download?blobName=…`). eTenders has no page per tender, so a tender with no documents links to the list of open tenders. `documents`: the number of active documents. |
| `surburb` (sic), the suburb of the bid delivery address | Not published. Used only to place a tender whose town cannot be placed. |

- **Not given by eTenders:**
  - **Value.** The feed has no amount for advertised tenders, and the OCDS API gives `tender.value.amount` 0 in all 1 040 releases read. The layer has no value field.
  - **Title.** There is only the description; OCDS `tender.title` is the tender number.
- **Never read:**
  - `contactPerson`, `email`, `telephone`, `fax` and `username`;
  - the uploader of each document, `supportDocument[].updatedBy`;
  - the street address and postal code of the bid delivery address.

**Construction only**
- The feed is filtered on the server by the same construction categories as the awards. The build checks each record against `CAT` again; `meta.listed_other_category` counts any that fail.
- `rules.out_of_scope` is applied to the description. There is no supplier yet, so the consulting-firm rule never applies.
- The rules were written for award lines, and "panel of" counts as professional or other services. On 11 Dec 2026, 21 of the 44 open tenders left out were panels of contractors for building, civil, electrical or maintenance work. They are listed in `open_tenders_excluded.csv`.

**Placement**
- As for awards (see Placement above), with the same `places.py`:
  - A place the description names comes first.
  - Then a client that is a municipality is placed at that municipality, when the town falls elsewhere or cannot be placed.
  - Then the town is looked up in GeoNames (`ZA.txt`), then in `nom.json`. The first candidate inside a municipality of the tender's province wins. Otherwise the first candidate inside any municipality is used, marked `town (province differs from tender - check)`. Tenders whose province is "National" get this mark, as awards do.
- A town that cannot be placed falls back to the suburb of the bid delivery address, but only inside the tender's province, because suburb names such as "CBD" recur across the country. These tenders have `location_precision` "suburb". A place in the description beats the suburb too.
- **11 Dec 2026.** eTenders reset every connection from the build machine, so the feed could not be fetched again. The published tenders were placed again from their published town, province, client and description.
  - Without the description, the rule gave back every published point.
  - A tender placed at its delivery suburb keeps that point unless its description names a place, because the suburb is not published.
  - The 23 unplaced tenders could not be rebuilt as features from the CSV. On the next fetch, 2 of them will be placed by their description: Engcobo and Mthatha.
- The boundaries are the published `municipalities.json`. Points are tested with `shapely`, as in the award build.
- **Nominatim.** In the daily job, towns that neither GeoNames nor `nom.json` knows go to Nominatim through `update.py`'s geocoder, which caches them in `nom.json`. Towns without three letters in a row, such as "N/A", are not sent. `--no-nominatim` places from the caches only.
- Tenders that cannot be placed go to `open_tenders_unplaced.csv`, not to the GeoJSON.

**`open_tenders.json`**
- Feature properties:
  - `tender_id`, `tender_no`, `description`, `category`, `method`, `client`, `province`, `town`;
  - `published`, `closing`, `briefing`, `cidb_grade`, `etenders_url`, `documents`;
  - `municipality_code`, `municipality`, `location_basis`, `location_precision` and `place`, as for awards.
- `meta` members:
  - `built`: the time of the run that last changed the files, ISO 8601 SAST;
  - `source`;
  - `listed`, `listed_other_category` and `listed_not_open` (past closing or undated);
  - `open` (= `placed` + `unplaced`), `placed`, `unplaced`;
  - `excluded`, and `excluded_by_rule` with a count for each rule;
  - `closing_earliest`, `closing_latest`;
  - `briefing_venues_withheld`.
- Features are sorted by closing time. The file is compact JSON, like the other layers.

**Privacy**
- Descriptions, towns and briefing venues lose e-mail addresses and phone numbers. A briefing venue that names a person, such as "Ms …" or "MR …", is dropped and counted in `briefing_venues_withheld`. A place named after a person ("1 Dr Lategan Road") or "MS Teams" is kept.
- The build stops and writes nothing if any field of the three files still holds an e-mail address or a phone number, if a contact field appears, if a briefing venue names a person, or if `etenders_url` is not on `www.etenders.gov.za`. The error names the file and the feature or row, not the value.
- The phone pattern skips numbers joined to a word, "/" or "-". SANRAL contract numbers such as N.012-016-2026/1 therefore pass, while "082 123 4567", "+27 82 123 4567" and "(031) 266 8382" are caught.
- `test_open_tenders.py` checks the parser against a saved record whose contact fields were replaced by made-up values, and checks that none of them comes through.

**Daily refresh and failures**
- `update.py daily` calls `refresh_open_tenders` after the award layers have been compared and copied.
- The files are replaced only when the tenders differ from the published ones. A run that finds the same tenders leaves the files and their `built` time alone.
- The files it changes join the run's list of changed layers. The workflow therefore tests, commits and redeploys even when no award layer changed; its `git add data/procurement …` includes the new files. A town that Nominatim geocoded is written to `src/nom.json` and committed with them.
- `meta.json` `updated` and `data/update_log.csv` describe the awards, and the open tenders leave them alone.
- **Failures.** If the open-tender step fails (fetch, build or privacy check), the run summary notes it, its published files stay as they were and the award refresh carries on. If eTenders is down, the award fetch fails first and the run commits nothing.
- Run on its own, `python3 open_tenders.py [--no-nominatim]` exits 2 if the source fails and 4 if the build or the privacy check fails.

**Why not the OCDS API for open tenders?** It was tested again on 11 Dec 2026.
- **Endpoints:** `GET https://ocds-api.etenders.gov.za/api/OCDSReleases?PageNumber=&PageSize=&dateFrom=&dateTo=`, filtered by publication date, and `/api/OCDSReleases/release/{ocid}`.
- **Fields in every release:**
  - top level: `ocid` (`ocds-9t57fa-<eTenders id>`), `id`, `date` (publication), `tag` (`["compiled"]`), `initiationType`, `language`, `buyer {id, name}`, and `parties`, `awards` and `contracts`, which are empty for advertised tenders;
  - `planning {rationale, budget.description, documents}`;
  - `tender`: `id`, `title` (the tender number), `description`, `status`, `mainProcurementCategory`, `additionalProcurementCategories`, `value {amount, currency}`, `tenderPeriod {startDate, endDate}`, `tenderers` (empty), `procuringEntity {id, name}`, `procurementMethod`, `procurementMethodDetails`;
  - `tender.documents[]`: `id`, `documentType`, `title`, `description`, `url`, `datePublished`, `dateModified`, `format`, `language`.
- **Missing for this layer:**
  - `tender.status` is "" in all 1 040 releases read (940 published 1–11 Dec and 100 published Oct–Nov 2026), so "active" cannot be read.
  - There is no eTenders category. `mainProcurementCategory` is works, services, goods or "", and does not match: 44 of the 107 open construction tenders found were "services".
  - There is no province, town, delivery address or briefing. `parties` is empty, so the releases carry no contact points either.
  - `tender.value.amount` is 0.
- **Times:** `tenderPeriod.endDate` equals the feed's `closing_Date` for all 107 tenders compared, but ends in "Z". The times are SAST, not UTC.
- **Window:** the oldest open construction tender on 11 Dec 2026 was published on 3 Aug 2026, with a one-year bid period. A window would need at least 130 days, about 13 000 releases at about 100 a day.
- **Errors:**
  - Reading 1–11 Dec 2026 in pages of 100 took 41 requests. 7 of 12 pages failed with HTTP 500, and 8 of their 28 quarter-pages of 25 failed again.
  - Up to 200 of about 1 140 releases were lost. 8 of the 115 open construction tenders published in that window were among them.
  - 2 of 4 open tenders failed on the single-release endpoint.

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

## Municipal infrastructure finance: `muni_finance.json`

`muni_finance.py` writes `data/procurement/muni_finance.json`: capital spending, conditional grants, repairs and maintenance, and contact details for every municipality, from the Municipal Money API (`municipaldata.treasury.gov.za/api/cubes`). It covers 257 municipalities, keyed by demarcation code: the 8 metros and 205 local municipalities on the map, and the 44 districts. The site does not read it yet.

**Refresh.** The quarterly job in `update.py` runs it after fetching the other cubes. It is written only when something other than the build date changed, and then the workflow commits it with the layers. If it fails, for any reason, the run notes it in the summary, keeps the published file and carries on; the exit code does not change. By hand:

```bash
python3 muni_finance.py
```

**Sources and fields.** Years and amount types are read from the cubes, not from the calendar. On 11 Dec 2026 they were:

| Field | Cube | What |
|---|---|---|
| `capital` | `capital_v2` | Per year: `original` (ORGB), `adjusted` (ADJB), `actual` (AUDA) or `actual_ytd` (monthly ACT summed, with `ytd_to` the last month reported), and `spent_pct_adjusted`, or `spent_pct_original` where the cube has no adjusted budget. Capital types new + renewal + upgrading, as in the A5 total; the cube's depreciation and repairs types are left out. Years: 2023/24, the latest audited year with adjusted budgets; 2024/25, the latest audited year, which has no adjusted budgets in the cube; and 2026/27, the budget year, to Sep 2026. |
| `capital_by_function` | `capital_v2` | The audited actual by function class: the subcategory of the cube's function table, such as Road transport, Water management, Waste water management, Energy sources, Housing. `capital_v2` gives only the function code; the classes come from `incexp_v2`, which uses the same table. 2024/25, or 2023/24 where 2024/25 is flagged. The asset-class items have no grouping in the cube, so they are not used. |
| `grants` | `grants_v2` | Per grant, by the cube's code: `allocation` (ADJB), `transferred` (TRFR), `spent` (ACT, 12 months) and `unspent_pct` = (transferred − spent) / transferred. 2025/26, the latest year with all 12 months; 2024/25 is missing from the cube. The equitable share is left out. Names are in `meta.grant_names`. |
| `repairs` | `repmaint_v2`, `financial_position_v2` | The audited amount in the municipality's latest audited year (2024/25 for 246), and `pct_of_ppe` against audited PPE (item 0230) of the same year. Not Treasury's 8 % norm, which also counts investment property. |
| `contact` | `municipalities` | Switchboard, website, street and postal address. |
| `name`, `category` | `municipalities` | A metro, B local, C district. |

`meta` gives the build date, the source URLs, the years and amount-type labels used, the checks and the notes.

**Checks.** Values are published as received. A value that cannot be right gets a `check` with the reason, and no percentage is worked out from it; `meta.notes` lists them.
- Capital: an actual below zero, or more than 3 times its budget, is flagged. eThekwini's 2024/25 audited capital is R 149 bn against a R 7,7 bn budget, more than twice its whole PPE, so it cannot be a year's spending. 36 of the 2023/24 and 27 of the 2024/25 audited totals are more than 3 times the budget; with the negative ones, 90 year rows were flagged.
- Capital by function: the classes must add up to the capital total within R 1, or the split is left out. All 229 did.
- Grants: spending above the transfer by more than R 1, spending with no transfer in the cube, and negative values are flagged: 347 grant lines. Spending above the transfer can include roll-overs from earlier years. USDG and UDFG, among others, have no transfers in the cube for any municipality.
- Repairs: `pct_of_ppe` is given only when audited PPE is between half and twice the budgeted year-end PPE. For some municipalities and years the cube holds the year's movement in PPE instead of the balance; eThekwini's 2023/24 audited PPE is R 4,0 bn against R 62,3 bn budgeted. 228 of 253 have the share. As a cross-check, `repmaint_v2` agrees with `capital_v2`'s own repairs type within 1 % for 247 of 252.

**Privacy.** Contact details come from the `municipalities` cube only. The `officials` cube, which names staff, is not used.
- Switchboard numbers that match the mobile pattern 06x, 07x or 08x are not published. That withheld two numbers, both 086 and 087 lines (DC2, EC136).
- Websites with an obvious capture error are repaired and listed in the notes, for example `http://http://…` and `http://koukamma@koukamma.gov.za`.
- The build fails, writing nothing, if any output text holds an e-mail address whose mailbox is not a generic office word such as `info`, or a number that matches the mobile pattern.

**Terms.** The API documentation (`municipaldata.treasury.gov.za/docs`) says use is subject to National Treasury's Terms of Use and that, "subject to certain limitations", the data may be used "freely and flexibly, for both commercial and non-commercial purposes, at no cost". The full terms at `municipalmoney.gov.za/terms` could not be read on 11 Dec 2026, so the limitations have not been checked. Credit: Municipal Money, National Treasury.

## Not done yet

- **Geocoding.** Most records still sit at the tender town, which is the weakest part of the data. The description rule (see Placement) does not reach:
  - "National" tenders;
  - large places whose GeoNames points are far apart, such as Cape Town, Durban and Pretoria;
  - sites named only by a street, school or farm.
  The town lookup itself still uses every GeoNames point, including the stray ones. For example, a tender town "Durban" with province Gauteng is placed at GeoNames' Johannesburg point for a Durban postcode.
- **Boundaries and GeoNames** are refreshed by hand.
