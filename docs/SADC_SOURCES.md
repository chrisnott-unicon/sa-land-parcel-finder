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
