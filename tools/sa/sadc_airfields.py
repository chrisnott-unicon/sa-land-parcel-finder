"""Airports and airfields of the 16 SADC states, straight from OurAirports, for build.py --replace.

The SADC theme file's airfield layer lost Namibia: its compiler read OurAirports with a tool that
takes the country code "NA" for "not available", so 294 Namibian airfields went missing and three
border airfields of Angola and South Africa were filed under Namibia instead. This reads the CSV
files as text, so "NA" stays Namibia.

Input: a folder with OurAirports' airports.csv, runways.csv and regions.csv (public domain), from
  https://github.com/davidmegginson/ourairports-data (a mirror of https://ourairports.com/data/).
Output: a GeoJSON FeatureCollection with the attributes the SADC layer already uses, and the
download date. Kept: large, medium and small airports and seaplane bases. Left out: closed
airfields and heliports, as in the theme file.

Run: python3 tools/sa/sadc_airfields.py <folder> <out.geojson> <download date, YYYY-MM-DD>
"""
import csv, datetime, json, os, sys

# OurAirports country code -> the name the SADC layers use for that member state.
COUNTRIES = {
    'AO': 'Angola', 'BW': 'Botswana', 'KM': 'Comoros', 'CD': 'DR Congo', 'SZ': 'Eswatini', 'LS': 'Lesotho',
    'MG': 'Madagascar', 'MW': 'Malawi', 'MU': 'Mauritius', 'MZ': 'Mozambique', 'NA': 'Namibia', 'SC': 'Seychelles',
    'ZA': 'South Africa', 'TZ': 'Tanzania', 'ZM': 'Zambia', 'ZW': 'Zimbabwe',
}
TYPES = {'large_airport': 'Large airport', 'medium_airport': 'Medium airport', 'small_airport': 'Small airfield', 'seaplane_base': 'Seaplane base'}
FT = 0.3048


def number(v):
    """Whole metres with a space between thousands, as the other layers write them."""
    return f'{round(v):,}'.replace(',', ' ')


def region_name(name):
    """'Central Province' -> 'Central', 'Zambezi Region' -> 'Zambezi'; the layers name regions without the word."""
    for suffix in (' Province', ' Region'):
        if name.endswith(suffix):
            return name[:-len(suffix)]
    return name


def read(folder):
    def rows(name):
        # newline='' and no NA handling: every value stays the text the file holds.
        with open(os.path.join(folder, name), encoding='utf-8', newline='') as fh:
            return list(csv.DictReader(fh))
    regions = {r['code']: r['name'] for r in rows('regions.csv')}
    longest = {}
    for r in rows('runways.csv'):
        try:
            length = float(r['length_ft'])
        except ValueError:
            continue
        if r['closed'] == '1' or length <= 0:
            continue
        if length > longest.get(r['airport_ref'], (0, ''))[0]:
            longest[r['airport_ref']] = (length, r['surface'].strip())
    features = []
    for a in rows('airports.csv'):
        country = COUNTRIES.get(a['iso_country'])
        kind = TYPES.get(a['type'])
        if not country or not kind:
            continue
        p = {'name': a['name'].strip(), 'Type': kind}
        if a['icao_code']:
            p['ICAO'] = a['icao_code']
        if a['iata_code']:
            p['IATA'] = a['iata_code']
        p['Ident'] = a['ident']
        if a['elevation_ft']:
            p['Elevation (m)'] = number(float(a['elevation_ft']) * FT)
        if a['id'] in longest:
            length, surface = longest[a['id']]
            p['Longest runway (m)'] = number(length * FT)
            if surface:
                p['Runway surface'] = surface
        p['Scheduled service'] = a['scheduled_service'] or 'no'
        if a['municipality'].strip():
            p['Town'] = a['municipality'].strip()
        if a['iso_region'] in regions:
            p['Region / province'] = region_name(regions[a['iso_region']])
        p['Country'] = country
        features.append({'type': 'Feature', 'geometry': {'type': 'Point', 'coordinates': [float(a['longitude_deg']), float(a['latitude_deg'])]}, 'properties': p})
    return features


def main(argv):
    if len(argv) != 3:
        sys.exit(__doc__)
    folder, out, date = argv
    features = read(folder)
    d = datetime.date.fromisoformat(date)
    doc = {
        'type': 'FeatureCollection',
        'source_name': 'Airports and airfields (OurAirports)',
        'source_url': 'https://ourairports.com/data/',
        'date': f'OurAirports, {d.day} {d:%b} {d.year}',
        'features': features,
    }
    with open(out, 'w', encoding='utf-8') as fh:
        json.dump(doc, fh, ensure_ascii=False)
    by = {}
    for f in features:
        by[f['properties']['Country']] = by.get(f['properties']['Country'], 0) + 1
    print(len(features), 'airfields:', ', '.join(f'{k} {v}' for k, v in sorted(by.items())))


if __name__ == '__main__':
    main(sys.argv[1:])
