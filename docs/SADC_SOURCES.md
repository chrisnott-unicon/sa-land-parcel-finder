# SADC sources register

What Bheka tells users about the 15 SADC states other than South Africa, and what each statement rests on. Every row marked **needs checking** has not been confirmed against the body's own publication. Check it before relying on it.

## Electricity utilities (site report, "not in Bheka")

Source: `UTILITY` in `js/presets.js`. Names are as known in Dec 2026 and have not been checked against each utility's site. Utilities are restructured from time to time.

| State | Named in the report | Status |
|---|---|---|
| Angola | ENDE (Empresa Nacional de Distribuição de Electricidade) | needs checking |
| Botswana | Botswana Power Corporation (BPC) | needs checking |
| Comoros | SONELEC (Société Nationale d'Électricité des Comores) | needs checking |
| DR Congo | SNEL (Société Nationale d'Électricité) or a licensed private supplier | needs checking |
| Eswatini | Eswatini Electricity Company (EEC) | needs checking |
| Lesotho | Lesotho Electricity Company (LEC) | needs checking |
| Madagascar | JIRAMA (Jiro sy Rano Malagasy) | needs checking |
| Malawi | ESCOM (Electricity Supply Corporation of Malawi) | needs checking |
| Mauritius | Central Electricity Board (CEB) | needs checking |
| Mozambique | Electricidade de Moçambique (EDM) | needs checking |
| Namibia | NamPower, the regional electricity distributor or the town council | needs checking |
| Seychelles | Public Utilities Corporation (PUC) | needs checking |
| Tanzania | TANESCO (Tanzania Electric Supply Company) | needs checking |
| Zambia | ZESCO, or Copperbelt Energy Corporation on parts of the Copperbelt | needs checking |
| Zimbabwe | ZETDC (Zimbabwe Electricity Transmission and Distribution Company) | needs checking |

## Datums (property card note)

The card says national grids put the same coordinates about 100 to 250 m from the WGS 84 position. The figures were calculated by converting a WGS 84 point to geocentric coordinates, applying the published three-parameter shift to the local datum, and measuring the ground distance between the two readings of the same numbers.

| Place | Datum (ellipsoid) | Shift to WGS 84 (dX, dY, dZ m) | Offset |
|---|---|---|---|
| Kitwe | Arc 1950, Zambia (Clarke 1880 Arc) | −147, −74, −283 | 163 m |
| Lusaka | Arc 1950, Zambia | −147, −74, −283 | 139 m |
| Harare | Arc 1950, Zimbabwe | −142, −96, −293 | 129 m |
| Lilongwe | Arc 1950, Malawi | −161, −73, −317 | 190 m |
| Windhoek | Schwarzeck (Bessel 1841 Namibia) | 616, 97, −251 | 98 m |
| Oshakati | Schwarzeck | 616, 97, −251 | 115 m |
| Dar es Salaam | Arc 1960, Tanzania (Clarke 1880 RGS) | −175, −23, −303 | 255 m |
| Gaborone | Cape (Clarke 1880 Arc) | −136, −108, −292 | 81 m |

Shifts from NIMA TR8350.2 (3rd ed., amendment 2, 2000), appendix B. Three-parameter shifts are accurate to a few metres at best. Some states have since adopted ITRF-based datums close to WGS 84, so the national survey office decides which datum applies to a legal coordinate.

## Check of 13 Dec 2026, state by state

At each capital, the coordinates were typed into search (Nominatim blocked, so place search used Bheka's own lists). Every state passed: the card named the right country, region and district, showed no Lo row and gave the datum as WGS 84, both site reports answered from SADC layers, and place search found the capital. No script errors.

| State | Capital | Region · district on the card | Nearest clinic or hospital | Nearest power station (build report) | Place search found |
|---|---|---|---|---|---|
| Angola | Luanda | Luanda (AGO.013) · Maianga (AGO.013.009) | Hospital Do Prenda, 1,5 km | Cazenga, 0 m (plotted at a town centre) | Luanda, Angola |
| Botswana | Gaborone | Gaborone (BWA.001) · Gaborone (BWA.001.001) | Broadhurst 11 Clinic, 580 m | none within 100 km | Gaborone, Botswana |
| Comoros | Moroni | Grande Comore (COM.002) · Moroni-Bambao (COM.002.007) | El-Maarouf Centre Hospitalier National, 800 m | none within 100 km | Moroni, Comoros |
| DR Congo | Kinshasa | Kinshasa (COD.001) · Kinshasa (COD.001.001) | Municipal De L'E Dispensaire, 40 m | Zongo 1, 68 km | Kinshasa, DR Congo |
| Eswatini | Mbabane | Hhohho (SWZ.001) · Mbabane East (SWZ.001.006) | Baylors Clinic, 1,5 km | Lupohlo, 8,1 km | Mbabane, Eswatini |
| Lesotho | Maseru | Maseru (LSO.001) · Maseru (LSO.001.012) | Maseru SDA Health Centre, 1,6 km | none within 100 km | Maseru, Lesotho |
| Madagascar | Antananarivo | Analamanga (MDG.001) · 6e Arrondissement (MDG.001.013) | Antanimena Health Centre, 1,0 km | Mandroseza, 4,4 km | Antananarivo, Madagascar |
| Malawi | Lilongwe | Central (MWI.002) · Lilongwe City (MWI.002.005) | Adventist Health Centre Area 14, 1,1 km | none within 100 km | Lilongwe, Malawi |
| Mauritius | Port Louis | Port Louis (MUS.001) · no districts in COD-AB | Dr. Goodman Area Health Centre, 420 m | St Louis, 1,0 km | Port Louis, Mauritius |
| Mozambique | Maputo | Cidade de Maputo (MOZ.011) · KaMpfumo (MOZ.011.001) | Centro de Saúde de Mexaquene, 1,1 km | Simunye Mill (Eswatini), 70 km | Maputo, Mozambique |
| Namibia | Windhoek | Khomas (NAM.006) · Windhoek West (NAM.006.010) | Windhoek Central Hospital, 1,0 km | Namibia Breweries, 4,3 km | Windhoek, Namibia |
| Seychelles | Victoria | Mahe (SYC.001) · Central 1 Mahe (SYC.001.001) | English River Health Centre, 750 m | none within 100 km | Victoria, Seychelles |
| Tanzania | Dodoma | Dodoma (TZA.001) · Dodoma Urban (TZA.001.005) | Village of Hope Health Centre, 820 m | none within 100 km | Dodoma, Tanzania |
| Zambia | Lusaka | Lusaka (ZMB.005) · Lusaka (ZMB.005.006) | Ngwerere Main Rural Health Centre, 2,0 km | Lusaka, 5,2 km | Lusaka, Zambia |
| Zimbabwe | Harare | Harare (ZWE.010) · Harare (ZWE.010.001) | Bank Street Clinic, 1,6 km | none within 100 km | Harare, Zimbabwe |

Fixed during the check:

- Mozambique's OpenStreetMap health layer gave 117 unnamed facilities the layer's own name, and 68 OpenStreetMap railway stations and 3 Eskom lines had the same fault. These are now unnamed, and the report says "Unnamed in the source".
- The same layer holds pharmacies, dentists and an optician. The report's nearest clinic or hospital now counts only facilities tagged as a clinic, hospital, health post or doctor. At Maputo the first check found a pharmacy at 180 m, and then an optician; it now finds Centro de Saúde de Mexaquene at 1,1 km. Outside South Africa the row reads "Nearest clinic or hospital", since OpenStreetMap does not say whether a facility is public.
- Distances of 995 to 999 m read "1 000 m"; they now read "1,0 km".

## Coverage by state

Feature counts in Bheka's SADC layers. Health facilities are Maina et al. (2019), plus OpenStreetMap for Mozambique. Power lines are OpenStreetMap lines assigned to the state holding most of their length. Search places are the per-country place lists.

| State | Regions | Districts | Towns | Health facilities | Airfields | Rail stations | Ports | Power stations | Power lines | Large dams | Mines | Search places |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Angola | 21 | 326 | 48 | 1 435 | 112 | 167 | 13 | 17 | 265 | 19 | 56 | 3 891 |
| Botswana | 17 | 28 | 20 | 600 | 127 | 11 | 0 | 2 | 234 | 14 | 35 | 604 |
| Comoros | 3 | 17 | 1 | 64 | 3 | 0 | 3 | 0 | 0 | 0 | 0 | 346 |
| DR Congo | 26 | 165 | 88 | 14 586 | 269 | 255 | 3 | 13 | 378 | 30 | 169 | 17 715 |
| Eswatini | 4 | 59 | 7 | 132 | 15 | 9 | 0 | 6 | 64 | 10 | 6 | 469 |
| Lesotho | 10 | 78 | 8 | 107 | 34 | 1 | 0 | 1 | 62 | 8 | 14 | 6 399 |
| Madagascar | 24 | 120 | 28 | 2 664 | 94 | 55 | 13 | 12 | 41 | 11 | 53 | 20 608 |
| Malawi | 3 | 32 | 20 | 639 | 27 | 25 | 0 | 5 | 115 | 11 | 24 | 2 463 |
| Mauritius | 12 | 0 | 2 | 166 | 6 | 20 | 2 | 23 | 17 | 9 | 7 | 736 |
| Mozambique | 11 | 161 | 34 | 1 208 | 95 | 117 | 11 | 3 | 324 | 16 | 39 | 2 194 |
| Namibia | 14 | 121 | 28 | 359 | 294 | 87 | 2 | 12 | 373 | 23 | 44 | 1 074 |
| Seychelles | 4 | 8 | 1 | 18 | 17 | 0 | 1 | 0 | 1 | 0 | 3 | 36 |
| Tanzania | 31 | 170 | 59 | 6 449 | 206 | 191 | 8 | 11 | 248 | 17 | 69 | 12 053 |
| Zambia | 10 | 116 | 34 | 1 260 | 123 | 68 | 0 | 15 | 656 | 11 | 83 | 1 509 |
| Zimbabwe | 10 | 91 | 20 | 1 204 | 147 | 84 | 0 | 2 | 309 | 153 | 125 | 901 |
| **Total** | 200 | 1 492 | 398 | 30 891 | 1 569 | 1 090 | 56 | 122 | 3 087 | 332 | 727 | 70 998 |

## Gaps found

- **Power stations** come from the WRI Global Power Plant Database v1.3 (2021). Some plotted positions are town centres (Cazenga, Luanda, at 0 m), and stations are missing in places: the check found none within 100 km of Harare or Maputo, though both cities have thermal stations (needs checking against each utility's list). Comoros and Seychelles have none in the data.
- **Power lines** are OpenStreetMap only. 715 of 3 087 carry no voltage, local distribution lines are mostly missing, and Comoros has none. No capital had a mapped line within 250 m of its centre.
- **Main roads** hold OpenStreetMap trunk and primary roads only. Five capital centres (Mbabane, Antananarivo, Lilongwe, Maputo, Dodoma) had none within 250 m.
- **Health facilities** for the 14 states other than Mozambique are Maina et al. (2019), public facilities only, and some names are cut short in the source ("Municipal De L'E Dispensaire"). Alto Zaza Health Post (filed under Angola) is plotted 18 km inside DR Congo.
- **Districts:** COD-AB has none for Mauritius.
- **Not in Bheka for any of the 15 states:** land parcels and title, zoning, mining licences, public tenders and flood lines. The site report says where to ask about title, planning, boundaries, electricity, water use, environmental approval, tenders and contractor registration; mining licences are listed in the register below only.

## National bodies (register)

Who holds what Bheka does not. "Seen" means the body and its system were found in a web search on 13 Dec 2026; the portal itself was not opened from the build machine, so check that it works before relying on it. Everything else is from general knowledge and **needs checking**.

### Zambia

| Item | Body or system | Status |
|---|---|---|
| Land title | Ministry of Lands and Natural Resources; the Zambia Integrated Land Administration System (ZILAS) replaced ZILMIS in May 2023 | Seen: [Lusaka Times, 5 Jun 2023](https://www.lusakatimes.com/2023/06/05/over-one-million-title-deeds-processed-through-zambias-new-land-administration-system); title search procedure needs checking |
| Survey | Surveyor General, Ministry of Lands and Natural Resources | needs checking |
| Mining licences | Ministry of Mines and Minerals Development, Mining Cadastre; map portal portals.landfolio.com/Zambia and transactional portal portal.miningcadastre.com, reactivated June 2025 after reported failures | Seen: [zamportal.gov.zm](https://zamportal.gov.zm/?p=1077), [Mining Weekly, 12 Jun 2025](https://www.miningweekly.com/article/zambias-south-africa-based-cadastre-system-developer-re-engaged-ministry-confirms-2025-06-12) |
| Public tenders | Zambia Public Procurement Authority (ZPPA) e-GP, eprocure.zppa.org.zm; mandatory under s 16(1) of the Public Procurement Act No. 8 of 2020 | Seen: [Lusaka Times, 20 Dec 2021](https://www.lusakatimes.com/2021/12/20/zambia-public-procurement-authority-orders-the-use-of-e-gp-system-for-all-procurement/), [ECZ tender notice, Mar 2026](https://www.elections.org.zm/?p=5527) |
| Contractor registration | National Council for Construction (NCC) | needs checking |
| Electricity | ZESCO; Copperbelt Energy Corporation on parts of the Copperbelt | needs checking |

### Tanzania

| Item | Body or system | Status |
|---|---|---|
| Public tenders | Public Procurement Regulatory Authority (PPRA); National e-Procurement System of Tanzania (NeST), nest.go.tz, used for all public procurement from 1 Oct 2023 | Seen: [PPRA](https://www.ppra.go.tz/news/ppra-unveils-new-public-e-procurement-system) |
| Land title | Ministry of Lands, Housing and Human Settlements Development; Registrar of Titles | needs checking |
| Mining licences | Mining Commission, online mining cadastre | needs checking |
| Contractor registration | Contractors Registration Board (CRB) | needs checking |

### Zimbabwe

| Item | Body or system | Status |
|---|---|---|
| Public tenders | Procurement Regulatory Authority of Zimbabwe (PRAZ) electronic Government Procurement (eGP), egp.praz.org.zw; declared mandatory for all public entities; offline for an upgrade 28 to 30 May 2026 | Seen: [Sunday News](https://www.sundaynews.co.zw/zimbabwes-new-e-government-procurement-system-revolutionises-public-procurement-process/), [NewsDay](https://www.newsday.co.zw/local/article/200051770/e-govt-procurement-now-mandatory-praz-declares) |
| Land title | Deeds Registry; Surveyor-General | needs checking |
| Mining licences | Ministry of Mines and Mining Development | needs checking |

### Namibia

| Item | Body or system | Status |
|---|---|---|
| Mining licences | Ministry of Industries, Mines and Energy, Cadastre Map Portal (mme.gov.na, Landfolio); licence-holder lists published as PDFs, latest seen 9 Oct 2025 | Seen: [MIME Department of Mines](https://www.mme.gov.na/mines/) |
| Land title and survey | Deeds Registry; Office of the Surveyor-General | needs checking |
| Public tenders | Central Procurement Board of Namibia | needs checking |

### Malawi

| Item | Body or system | Status |
|---|---|---|
| Public tenders | Public Procurement and Disposal of Assets Authority (PPDA); Malawi National Electronic Procurement System (MANePS), rolled out 2025 to 2026 | Seen: [AllAfrica, 13 Apr 2026](https://allafrica.com/stories/202604130268.html) |
| Land title and survey | Ministry of Lands; Registrar of Lands; Surveyor General | needs checking |
| Contractor registration | National Construction Industry Council (NCIC) | needs checking |

### Botswana

| Item | Body or system | Status |
|---|---|---|
| Contractor registration | Public Procurement Regulatory Authority (PPRA), registration by code and grade on its Integrated Procurement Management System (IPMS) | Seen: [gov.bw](https://www.gov.bw/construction/registration-consultants-inclusion-direct-allocation-system-das-database?page=0), [BQA tender, May 2026](https://www.bqa.org.bw/sites/default/files/2026-05/Tender%20No.%20BQA%20PR003_2026-2027%20%26%20BQA%20PR008_2026-2027%20.pdf) |
| Land | Deeds Registry; Department of Surveys and Mapping; land boards for tribal land | needs checking |
| Mining licences | Department of Mines, public mining cadastre map | needs checking |

### The other nine states (all needs checking)

| State | Land title and survey | Mining licences | Public tenders |
|---|---|---|---|
| Angola | Instituto Geográfico e Cadastral de Angola (IGCA) | Agência Nacional de Recursos Minerais (ANRM) | Serviço Nacional da Contratação Pública (SNCP) |
| Comoros | Service des Domaines | – | Autorité de Régulation des Marchés Publics (ARMP) |
| DR Congo | Ministère des Affaires Foncières; Conservation des titres immobiliers | Cadastre Minier (CAMI) | Autorité de Régulation des Marchés Publics (ARMP); DGCMP |
| Eswatini | Deeds Registry; Surveyor General | Mineral Management Board; Department of Geological Survey and Mines | Eswatini Public Procurement Regulatory Agency (ESPPRA) |
| Lesotho | Land Administration Authority (LAA) | Ministry of Natural Resources, Department of Mines | Ministry of Finance, procurement |
| Madagascar | Direction des Domaines et des Services Fonciers; local land offices (guichets fonciers) | Bureau du Cadastre Minier de Madagascar (BCMM) | Autorité de Régulation des Marchés Publics (ARMP) |
| Mauritius | Registrar-General; Ministry of Housing and Land Use Planning | – | Procurement Policy Office; e-Procurement System |
| Mozambique | Direcção Nacional de Terras; DUAT land-use rights | Instituto Nacional de Minas (INAMI) | Unidade Funcional de Supervisão das Aquisições (UFSA) |
| Seychelles | Land Registry; Ministry of Lands and Housing | – | Procurement Oversight Unit; National Tender Board |
