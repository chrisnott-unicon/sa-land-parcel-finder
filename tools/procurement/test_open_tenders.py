"""Unit tests for open_tenders.py that need no network. Run: python3 -m unittest discover -s tools/procurement"""
import copy, datetime as dt, json, os, tempfile, unittest
from unittest import mock

import open_tenders as ot
import rules
import update

try:
    import shapely  # noqa: F401
    HAVE_SHAPELY = True
except ImportError:
    HAVE_SHAPELY = False

UTC = dt.timezone.utc

# GT/GDARD/061/2026 as the eTenders feed gave it on 11 Dec 2026. The contact person, e-mail, telephone, fax,
# capturing user and document uploader are replaced by made-up values, so the tests can check none comes through.
SAMPLE = {
    "id": 181584, "tender_No": "GT/GDARD/061/2026",
    "description": "THE ESTABLISHMENT OF A PANEL OF PRE-QUALIFIED CIDB GRADING 2 TO 6 CONTRACTORS FOR THE IMPLEMENTATION OF "
                   "VARIOUS INFRASTRUCTURE PROJECTS FOR THE GAUTENG DEPARTMENT OF AGRICULTURE AND RURAL DEVELOPMENT (GDARD) "
                   "FOR A PERIOD OF THREE (3) YEARS",
    "category": "Services: Building", "type": "Request for Bid(Open-Tender)",
    "organ_of_State": "Gauteng - Agriculture and Rural Development", "status": "Published", "clustersID": 0,
    "closing_Date": "2027-01-29T11:00:00", "date_Published": "2026-12-11T00:00:00",
    "compulsory_briefing_session": "2027-01-15T10:00:00", "briefingVenue": "Microsoft Teams",
    "streetname": "Umnotho House, 56 Eloff Street", "surburb": "Marshalltown", "town": "Johannesburg", "code": "2107",
    "conditions": "N/A", "contactPerson": "A Person", "email": "a.person@example.org", "telephone": "012 345 6789",
    "fax": "012 345 6780", "username": "a.person@example.org", "briefingSession": True, "briefingCompulsory": True,
    "validity": 180, "provincesID": 8, "provinces": {"provincesID": 8, "name": "Gauteng"}, "province": "Gauteng",
    "categoriesID": 78, "departmentsID": 198,
    "departments": {"departmentsID": 198, "name": "Gauteng - Agriculture and Rural Development"},
    "department": "Gauteng - Agriculture and Rural Development", "categories": {"categoriesID": 78, "name": "Services: Building"},
    "biddersListDocument": None, "biddersListDocumentGuid": None, "eSubmission": False, "twoEnvelopeSubmission": False,
    "preferencePointsSystem": None,
    "supportDocument": [{"supportDocumentID": "0a63df58-7067-42af-9bf2-ed341aa4da29", "fileName": "GT GDARD 061 SECTION 1 2026.pdf",
                         "extension": ".pdf", "tendersID": 181584, "active": True, "updatedBy": "uploader@example.org",
                         "dateModified": "2026-12-08T10:09:14.6152805"}],
    "biddersListDocuments": None, "isModified": None, "questionsAndAnswers": None, "esubRequiredDocuments": None,
    "discussions": None, "discussion": None, "awards": None, "bidders": [], "cancelled": None, "closed": None,
    "clusters": None, "releaseId": 0, "ocid": None, "sysStartTime": "0001-01-01T00:00:00", "sysEndTime": "0001-01-01T00:00:00",
    "actions": {"authorized": False, "tender_No": "GT/GDARD/061/2026", "notification": False, "bookmark": False},
    "delivery": "Umnotho House, 56 Eloff Street-Marshalltown-Johannesburg-2107",
}
PRIVATE = ['A Person', 'a.person', 'example.org', '345 678', 'uploader', 'Eloff', 'Marshalltown']


def rec(id, desc='CONSTRUCTION OF A COMMUNITY HALL', closing='2027-01-29T11:00:00', **kw):
    x = copy.deepcopy(SAMPLE)
    x.update({'id': id, 'tender_No': f'T{id}', 'description': desc, 'closing_Date': closing, **kw})
    return x


class FakePlaces:
    """Places everything in one municipality, so the build tests need no boundaries."""
    name = {'AAA': 'Alpha'}

    def place(self, town, prov, client, suburb=None, desc=None):
        return (None if town == 'Nowhere' else
                (-25.5, 28.5, 'AAA', 'Tender town on eTenders (GeoNames); often the client office, not the site', 'town', None))


NOW = dt.datetime(2026, 12, 11, 16, 0, tzinfo=ot.SAST)


def read(path):
    with open(path, encoding='utf-8') as fh:
        return fh.read()


class Parse(unittest.TestCase):
    def test_saved_record(self):
        r = ot.parse(SAMPLE)
        self.assertEqual(r['tender_id'], 181584)
        self.assertEqual(r['tender_no'], 'GT/GDARD/061/2026')
        self.assertEqual(r['category'], 'Services: Building')
        self.assertEqual(r['method'], 'Request for Bid(Open-Tender)')
        self.assertEqual(r['client'], 'Gauteng - Agriculture and Rural Development')
        self.assertEqual((r['province'], r['town'], r['published']), ('Gauteng', 'Johannesburg', '2026-12-11'))
        self.assertEqual(ot.iso(r['closing']), '2027-01-29T11:00:00+02:00')
        self.assertEqual(r['briefing'], {'date': '2027-01-15T10:00:00+02:00', 'compulsory': True, 'venue': 'Microsoft Teams'})
        self.assertEqual(r['etenders_url'], 'https://www.etenders.gov.za/home/Download?blobName=0a63df58-7067-42af-9bf2-ed341aa4da29.pdf'
                                            '&downloadedFileName=GT%20GDARD%20061%20SECTION%201%202026.pdf')
        self.assertEqual(r['documents'], 1)

    def test_contact_details_and_delivery_address_are_never_read(self):
        text = json.dumps(ot.parse(SAMPLE), default=str)
        for s in PRIVATE:
            self.assertNotIn(s, text)

    def test_times_are_sast_whatever_the_label(self):
        self.assertEqual(ot.sast('2026-12-11T23:30:00'), dt.datetime(2026, 12, 11, 21, 30, tzinfo=UTC))
        self.assertEqual(ot.sast('2026-12-11T23:30:00Z'), ot.sast('2026-12-11T23:30:00'))    # OCDS labels SAST times "Z"
        self.assertEqual(ot.sast('2026-12-08T10:09:14.6152805'), dt.datetime(2026, 12, 8, 10, 9, 14, tzinfo=ot.SAST))
        for s in (None, '', 'TBA', '0001-01-01T00:00:00'):
            self.assertIsNone(ot.sast(s))

    def test_briefing(self):
        self.assertIsNone(ot.parse(rec(1, briefingSession=False, compulsory_briefing_session=None))['briefing'])
        b = ot.parse(rec(1, briefingSession=True, briefingCompulsory=False, compulsory_briefing_session=None, briefingVenue='N/A'))['briefing']
        self.assertEqual(b, {'date': None, 'compulsory': False, 'venue': None})

    def test_cidb_grade_from_description_else_special_conditions(self):
        self.assertEqual(ot.parse(rec(1, desc='ROADS (GRADE 7CE OR HIGHER)', conditions='4CE or Higher'))['cidb_grade'], 7)
        self.assertEqual(ot.parse(rec(1, conditions='Only tenderers who are a CIDB contractor grading of 7 CE and higher'))['cidb_grade'], 7)
        self.assertIsNone(ot.parse(rec(1, conditions='N/A'))['cidb_grade'])

    def test_link_is_an_etenders_document_or_the_tenders_page(self):
        self.assertEqual(ot.parse(rec(1, supportDocument=[]))['etenders_url'], 'https://www.etenders.gov.za/Home/opportunities?id=1')
        docs = [{'supportDocumentID': '../x', 'extension': '.pdf', 'fileName': 'a.pdf'},
                {**SAMPLE['supportDocument'][0], 'active': False},
                {'supportDocumentID': '11111111-2222-3333-4444-555555555555', 'extension': '.zip', 'fileName': 'Bid #2.zip'}]
        r = ot.parse(rec(1, supportDocument=docs))
        self.assertEqual(r['etenders_url'], 'https://www.etenders.gov.za/home/Download?blobName=11111111-2222-3333-4444-555555555555.zip'
                                            '&downloadedFileName=Bid%20%232.zip')
        self.assertEqual(r['documents'], 2)


class Dates(unittest.TestCase):
    def open_ids(self, listed, now):
        return [f['properties']['tender_id'] for f in ot.build(listed, now, FakePlaces())[0]['features']]

    def test_closing_is_compared_in_sast_across_midnight(self):
        listed = [rec(1, closing='2026-12-11T23:30:00'), rec(2, closing='2026-12-12T00:00:00'), rec(3, closing='2026-12-12T11:00:00')]
        # 23:00 SAST on the 11th: all open
        self.assertEqual(self.open_ids(listed, dt.datetime(2026, 12, 11, 21, 0, tzinfo=UTC)), [1, 2, 3])
        # 23:59:59 SAST: still before midnight
        self.assertEqual(self.open_ids(listed, dt.datetime(2026, 12, 11, 21, 59, 59, tzinfo=UTC)), [2, 3])
        # 22:00 UTC is still the 11th in UTC but already midnight in SAST: a tender closing at midnight has closed
        self.assertEqual(self.open_ids(listed, dt.datetime(2026, 12, 11, 22, 0, tzinfo=UTC)), [3])
        # the daily run at 02:00 SAST keeps a tender closing at 11:00 that day
        self.assertEqual(self.open_ids(listed, dt.datetime(2026, 12, 12, 2, 0, tzinfo=ot.SAST)), [3])

    def test_undated_and_past_tenders_are_counted_not_published(self):
        listed = [rec(1, closing=None), rec(2, closing='2026-12-01T11:00:00'), rec(3), rec(4, closing='2026-12-20T12:00:00')]
        layer = ot.build(listed, NOW, FakePlaces())[0]
        self.assertEqual([f['properties']['tender_id'] for f in layer['features']], [4, 3])      # by closing time
        m = layer['meta']
        self.assertEqual((m['listed'], m['listed_not_open'], m['open']), (4, 2, 2))
        self.assertEqual((m['closing_earliest'], m['closing_latest']), ('2026-12-20T12:00:00+02:00', '2027-01-29T11:00:00+02:00'))
        self.assertEqual(m['built'], '2026-12-11T16:00:00+02:00')


class Scope(unittest.TestCase):
    def test_same_category_and_scope_rules_as_the_awards(self):
        listed = [rec(1, desc='CONSTRUCTION OF A COMMUNITY HALL'),
                  rec(2, desc='SUPPLY AND DELIVERY OF CEMENT'),
                  rec(3, desc='SUPPLY, DELIVERY AND INSTALLATION OF HIGH MAST LIGHTS'),
                  rec(4, desc='APPOINTMENT OF CONSULTING ENGINEERS FOR A RESERVOIR'),
                  rec(5, desc='MAINTENANCE OF WEATHER RADAR EQUIPMENT'),
                  rec(6, desc='SERVICING OF TRANSFORMERS AT A SUBSTATION'),
                  rec(7, desc='CONSTRUCTION OF A CLINIC', category='Services: Professional')]
        layer, unplaced, excluded = ot.build(listed, NOW, FakePlaces())
        self.assertEqual(sorted(f['properties']['tender_id'] for f in layer['features']), [1, 3])
        self.assertEqual({e['tender_no']: e['rule'] for e in excluded},
                         {'T2': 'supply and delivery only', 'T4': 'professional or other services',
                          'T5': 'radar equipment', 'T6': 'equipment maintenance'})
        m = layer['meta']
        self.assertEqual((m['open'], m['excluded'], m['listed_other_category'], m['listed']), (2, 4, 1, 7))
        self.assertEqual(m['excluded_by_rule']['supply and delivery only'], 1)
        self.assertEqual(m['excluded_by_rule']['consulting firm, no construction named'], 0)
        self.assertEqual(list(excluded[0]), ot.EXCLUDED_COLS)

    def test_open_tenders_also_leave_out_services_that_are_not_building_work(self):
        out = {
            'PROVISION OF THE TRANSPORTATION AND CARGO HANDLING SERVICES OF MANGANESE ORE (TRAIN OFF-LOADING)': 'operations, not construction',
            'Execution of Bridge Condition Assessments on the North West Provincial Road Network': 'professional or other services',
            'Annual service to the 640kVA custom built-up generator Site briefing on request': 'equipment maintenance',
            'Re-Advertised RFQ for Service Maintenance of the Uninterruptible Power Supply (UPS) for four (4 ) Years': 'equipment maintenance',
            'PROVISION OF PROPOSALS FOR THE DESIGN AND INSTALLATION OF A PACKAGED WASTEWATER TREATMENT PLANT': 'professional or other services',
            'KBP PROPERTY VALUATION SERVICES': 'professional or other services',
            'MONTHLY PREVENTATIVE MAINTENANCE, SERVICING AND 24-HOUR EMERGENCY CALL-OUT OF LIFTS': 'equipment maintenance',
            'ACQUISITION OF OFFICE ACCOMMODATION OF 463.80M2 AND 12 PARKING BAYS': 'operations, not construction',
        }
        for desc, rule in out.items():
            self.assertEqual(rules.open_out_of_scope(desc), rule, desc)
        for desc in ['Matimba Power Station – Upgrading of Emergency Ash Offloading Facility.',
                     'Harding and Highflats Magistrate Court: Installation of Generators.',
                     'PROVISION OF ROUTINE ROAD MAINTENANCE CONSTRUCTION SERVICES FOR THE PROJECTS IN THE NORTHERN CAPE PROVINCE',
                     'THE PERIODIC MAINTENANCE OF THE NATIONAL ROUTE N6, SECTION 7',
                     'STRUCTURAL MAINTENANCE OF THE CLOAK ROOM BEHIND AUDITORIUM BUILDING',
                     'REPAIRS AND MAINTENANCE OF MUNICIPAL OFFICES',
                     'Request for Proposals: upgrade the HVAC system, replace the Building Management System']:
            self.assertIsNone(rules.open_out_of_scope(desc), desc)
        # Awards use the same rules.
        self.assertEqual(rules.out_of_scope('Annual service to the 640kVA custom built-up generator', ''), 'equipment maintenance')

    def test_studies_design_and_plant_rules_keep_building_work_in(self):
        # Award lines the first draft of these rules took out by mistake.
        for desc in ['REQUEST FOR PROPOSAL FOR THE DESIGN AND BUILD OF A MULTI-STOREY PARKADE FOR THE 96 RISSIK STREET BUILDING',
                     'Request for proposals for the design and construction of TradeZone ii warehouse 2 top structure (turnkey project)',
                     'THE APPOINTMENT A CONTRACTOR FOR THE INSTALLATION OF BULK WATER & SEWAGE CONNECTION FOR DRIFTSANDS RELOCATION, INCLUDING RELEVANT STUDIES',
                     'Supply, service, install and repair Electrical services and electrical consumables at the Sasolburg sites: Engineering studies campus',
                     'ELECTRICAL, MECHANICAL MAINTENANCE AND REFURBISHMENT OF WATER AND SEWER PUMP STATIONS AND WASTEWATER TREATMENT WORKS',
                     'Condition assessment and rehabilitation of bridges on the R61']:
            self.assertIsNone(rules.out_of_scope(desc, ''), desc)
        for desc, rule in {
            'Appointment of a service provider to conduct visual condition assessments of 3000 kms of paved roads in accordance with TMH9': 'professional or other services',
            'RENTABLE OFFICE ACCOMMODATION FOR THE GAUTENG PARTNERSHIP FUND HEAD OFFICE FOR A PERIOD OF THREE (3) YEARS': 'operations, not construction',
            'PRETORIA: MAINTENANCE, REPAIRS AND REFURBISHMENT OF LIFTS AT VARIOUS GOVERNMENT BUILDINGS FOLLOW ON CONTRACT': 'equipment maintenance',
            'THE APPOINTMENT OF A SERVICE PROVIDER/S TO RENDER MECHANICAL MAINTENANCE SUPPORTING SERVICES TO ERWAT': 'equipment maintenance',
        }.items():
            self.assertEqual(rules.out_of_scope(desc, ''), rule, desc)


class Privacy(unittest.TestCase):
    def test_free_text_is_scrubbed(self):
        r = ot.parse(rec(1, desc='ROAD REPAIRS. Queries: a.person@example.org or 082 123 4567, (031) 266 8382',
                         town='Durban (Tel 031-123 4567)'))
        self.assertEqual(r['description'], 'ROAD REPAIRS. Queries: [e-mail address removed] or [number removed], [number removed]')
        self.assertEqual(r['town'], 'Durban (Tel [number removed])')

    def test_contract_numbers_are_not_phone_numbers(self):
        d = 'N.012-016-2026/1 - RESURFACING OF NATIONAL ROUTE N12 SECTION 16'
        self.assertEqual(ot.parse(rec(1, desc=d))['description'], d)
        self.assertEqual(ot.parse(rec(1, tender_No='SANRAL R.063-160-2016/1'))['tender_no'], 'SANRAL R.063-160-2016/1')

    def test_venue_with_a_name_is_withheld(self):
        venue = lambda v: ot.parse(rec(1, briefingVenue=v))['briefing']['venue']
        self.assertIsNone(venue('Ms Thandi'))
        self.assertIsNone(venue('Boardroom, ask MR NKOSI at the gate'))
        self.assertEqual(venue('1 Dr Pixley Ka Isaka Seme Road, Groenkloof, Pretoria'), '1 Dr Pixley Ka Isaka Seme Road, Groenkloof, Pretoria')
        self.assertEqual(venue('Ms Teams'), 'Ms Teams')
        self.assertEqual(venue('Virtual - send a request to a.person@example.org'), 'Virtual - send a request to [e-mail address removed]')
        layer = ot.build([rec(1, briefingVenue='Ms Thandi'), rec(2)], NOW, FakePlaces())[0]
        self.assertEqual(layer['meta']['briefing_venues_withheld'], 1)

    def test_guard_passes_a_clean_build_and_the_published_text_has_nothing_private(self):
        listed = [SAMPLE, rec(1, desc='ROAD REPAIRS, queries to a.person@example.org'), rec(2, town='Nowhere')]
        layer, unplaced, excluded = ot.build(listed, NOW, FakePlaces())
        ot.guard(layer, unplaced, excluded)
        text = json.dumps([layer, unplaced, excluded])
        for s in PRIVATE:
            self.assertNotIn(s, text)

    def test_guard_stops_on_anything_left(self):
        build = lambda: ot.build([rec(1), rec(2, town='Nowhere')], NOW, FakePlaces())
        cases = [
            lambda l, u, e: l['features'][0]['properties'].update(client='Ask a.person@example.org'),
            lambda l, u, e: l['features'][0]['properties'].update(tender_no='082 123 4567'),
            lambda l, u, e: u[0].update(client='+27 82 123 4567'),
            lambda l, u, e: l['features'][0]['properties'].update(contactPerson=None),
            lambda l, u, e: l['features'][0]['properties']['briefing'].update(venue='Mrs Dlamini'),
            lambda l, u, e: l['features'][0]['properties'].update(etenders_url='https://example.org/tender'),
        ]
        for spoil in cases:
            l, u, e = build()
            spoil(l, u, e)
            with self.assertRaises(ot.BuildError) as cm:
                ot.guard(l, u, e)
            for s in ('example.org/', 'a.person', '123 4567', 'Dlamini'):
                self.assertNotIn(s, str(cm.exception))


@unittest.skipUnless(HAVE_SHAPELY, 'shapely is needed to place points, as for the awards')
class Placement(unittest.TestCase):
    def setUp(self):
        sq = lambda x0, y0: {'type': 'Polygon', 'coordinates': [[[x0, y0], [x0 + 1, y0], [x0 + 1, y0 + 1], [x0, y0 + 1], [x0, y0]]]}
        munis = {'type': 'FeatureCollection', 'features': [
            {'type': 'Feature', 'geometry': sq(28, -26), 'properties': {'code': 'AAA', 'name': 'Alpha', 'province': 'Gauteng'}},
            {'type': 'Feature', 'geometry': sq(29, -26), 'properties': {'code': 'BBB', 'name': 'Beta', 'province': 'Limpopo'}}]}
        gn = {'ALPHAVILLE': [(-25.5, 28.5)], 'TWINTOWN': [(-25.5, 29.5), (-25.6, 28.6)], 'BORDERTOWN': [(-25.5, 29.5)],
              'SEA': [(-34.0, 18.0)], 'HILLTOWN': [(-25.2, 28.2)], 'LOWVILLE': [(-25.2, 29.2)]}
        nom = {'NOMTOWN': [-25.4, 28.4, 'Nomtown', 'town'], 'MISSING': None}
        self.p = ot.Places(munis, {'AAA': 'Old Alpha', 'BBB': 'Beta'}, gn, nom)

    def test_town_in_the_tender_province(self):
        self.assertEqual(self.p.place('Alphaville ', 'Gauteng', 'Dept of Works'),
                         (-25.5, 28.5, 'AAA', 'Tender town on eTenders (GeoNames); often the client office, not the site', 'town', None))
        self.assertEqual(self.p.place('TWINTOWN', 'Gauteng', 'X')[:3], (-25.6, 28.6, 'AAA'))       # the candidate in the province
        self.assertEqual(self.p.place('Nomtown', 'Gauteng', 'X')[3],
                         'Tender town on eTenders (OpenStreetMap); often the client office, not the site')

    def test_town_in_another_province_is_flagged(self):
        self.assertEqual(self.p.place('Bordertown', 'Gauteng', 'X')[2:], ('BBB', 'Tender town on eTenders (GeoNames); often the client '
                                                                          'office, not the site', 'town (province differs from tender - check)', None))

    def test_client_municipality(self):
        la, lo, code, basis, prec, place = self.p.place('Alphaville', 'Gauteng', 'Beta Local Municipality')
        self.assertEqual((code, basis, prec), ('BBB', 'Client municipality', 'municipality (approximate point)'))
        self.assertTrue(29 < lo < 30 and -26 < la < -25)
        self.assertEqual(self.p.place('Nowhere', 'Gauteng', 'Old Alpha Municipality')[2], 'AAA')     # the Municipal Money name
        self.assertIsNone(self.p.place('Nowhere', 'Gauteng', 'Beta District Municipality'))          # districts are not placed

    def test_delivery_suburb_only_inside_the_province(self):
        self.assertEqual(self.p.place('N/A', 'Gauteng', 'X', suburb='Alphaville')[2:],
                         ('AAA', 'Suburb of the bid delivery address on eTenders (GeoNames); often the client office, not the site', 'suburb', None))
        self.assertIsNone(self.p.place('N/A', 'Gauteng', 'X', suburb='Bordertown'))
        self.assertEqual(self.p.place('Alphaville', 'Gauteng', 'X', suburb='Twintown')[3][:11], 'Tender town')

    def test_place_in_the_description_comes_first(self):
        hill = (-25.2, 28.2, 'AAA', 'Place named in the description (GeoNames): Hilltown', 'place in description', 'Hilltown')
        self.assertEqual(self.p.place('Alphaville', 'Gauteng', 'X', desc='Upgrade of Hilltown clinic'), hill)
        self.assertEqual(self.p.place('Nowhere', 'Gauteng', 'X', desc='Upgrade of Hilltown clinic'), hill)
        # over a town in another province, and over the delivery suburb
        self.assertEqual(self.p.place('Bordertown', 'Gauteng', 'X', desc='Hilltown clinic'), hill)
        self.assertEqual(self.p.place('N/A', 'Gauteng', 'X', suburb='Alphaville', desc='Hilltown clinic'), hill)
        # a description that names only the town, or a place in another province, changes nothing
        self.assertEqual(self.p.place('Alphaville', 'Gauteng', 'X', desc='ALPHAVILLE HALL')[4:], ('town', None))
        self.assertEqual(self.p.place('Alphaville', 'Gauteng', 'X', desc='Lowville hall')[4:], ('town', None))

    def test_place_in_the_description_inside_the_client_municipality(self):
        # inside the client municipality: beats the municipality's representative point
        self.assertEqual(self.p.place('Alphaville', 'Limpopo', 'Beta Local Municipality', desc='Roads in Lowville'),
                         (-25.2, 29.2, 'BBB', 'Place named in the description (GeoNames): Lowville', 'place in description', 'Lowville'))
        # outside it: not used
        self.assertEqual(self.p.place('Alphaville', 'Gauteng', 'Beta Local Municipality', desc='Roads in Hilltown')[3:],
                         ('Client municipality', 'municipality (approximate point)', None))

    def test_build_publishes_the_place(self):
        layer = ot.build([rec(1, town='Alphaville', province='Gauteng', desc='CONSTRUCTION OF A COMMUNITY HALL IN HILLTOWN'),
                          rec(2, town='Alphaville', province='Gauteng')], NOW, self.p)[0]
        props = [f['properties'] for f in layer['features']]
        self.assertEqual([(p['place'], p['location_precision'], p['municipality']) for p in props],
                         [('Hilltown', 'place in description', 'Alpha'), (None, 'town', 'Alpha')])
        self.assertEqual(props[0]['town'], 'Alphaville')
        self.assertEqual(layer['features'][0]['geometry'], {'type': 'Point', 'coordinates': [28.2, -25.2]})

    def test_unplaced(self):
        for town in ('Missing', 'Sea', '', None):
            self.assertIsNone(self.p.place(town, 'Gauteng', 'X'))
        layer, unplaced, _ = ot.build([rec(1, town='Alphaville', surburb=None, province='Gauteng'),
                                       rec(2, town='Missing', surburb='Nowhere', province='Gauteng')], NOW, self.p)
        self.assertEqual(layer['features'][0]['geometry'], {'type': 'Point', 'coordinates': [28.5, -25.5]})
        self.assertEqual(layer['features'][0]['properties']['municipality'], 'Alpha')
        self.assertEqual(unplaced, [{'tender_no': 'T2', 'client': SAMPLE['organ_of_State'], 'province': 'Gauteng', 'town': 'Missing',
                                     'category': 'Services: Building', 'closing': '2027-01-29T11:00:00+02:00',
                                     'description': 'CONSTRUCTION OF A COMMUNITY HALL'}])
        self.assertEqual((layer['meta']['placed'], layer['meta']['unplaced']), (1, 1))


class Publish(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.site = os.path.join(self.tmp.name, 'site')
        os.makedirs(self.site)

    def tearDown(self):
        self.tmp.cleanup()

    def built(self, now, listed=None):
        out = os.path.join(self.tmp.name, now.strftime('%H%M%S'))
        ot.write(out, *ot.build(listed or [rec(1), rec(2, town='Nowhere'), rec(3, desc='SUPPLY AND DELIVERY OF PIPES')], now, FakePlaces()))
        return out

    def test_a_rebuild_of_the_same_tenders_is_not_a_change(self):
        a = self.built(NOW)
        self.assertFalse(ot.same(a, self.site))                                  # nothing published yet
        for f in ot.FILES:
            os.replace(os.path.join(a, f), os.path.join(self.site, f))
        self.assertTrue(ot.same(self.built(NOW + dt.timedelta(hours=1)), self.site))
        self.assertFalse(ot.same(self.built(NOW + dt.timedelta(hours=2), [rec(1)]), self.site))

    def test_files_are_compact_json_and_csv(self):
        out = self.built(NOW)
        text = read(os.path.join(out, 'open_tenders.json'))
        self.assertNotIn('\n', text)
        self.assertEqual(json.loads(text)['meta']['placed'], 1)
        self.assertEqual(read(os.path.join(out, 'open_tenders_unplaced.csv')).splitlines()[0],
                         ','.join(ot.UNPLACED_COLS))
        self.assertEqual(len(read(os.path.join(out, 'open_tenders_excluded.csv')).splitlines()), 2)


class DailyHook(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.site = os.path.join(self.tmp.name, 'site')
        os.makedirs(self.site)
        self.old = os.path.join(self.site, 'open_tenders.json')
        with open(self.old, 'w') as fh:
            fh.write('{"previous": true}')
        patches = [mock.patch.object(update, 'SITE', self.site), mock.patch.object(update, 'PAUSE', 0),
                   mock.patch.object(update, 'construction_categories', return_value=dict(update.KNOWN_CATEGORIES)),
                   mock.patch.object(update, 'geocode_new_towns', return_value=0), mock.patch.object(update, 'NOTES', [])]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)

    def tearDown(self):
        self.tmp.cleanup()

    def test_a_failed_fetch_is_noted_and_keeps_the_previous_file(self):
        with mock.patch.object(update, 'get_json', side_effect=update.SourceError('eTenders timed out')), \
             mock.patch('builtins.print'):
            self.assertEqual(update.refresh_open_tenders(self.tmp.name), ([], []))
        self.assertEqual(read(self.old), '{"previous": true}')
        self.assertIn('open tenders not refreshed', update.NOTES[-1])

    def test_any_other_failure_is_noted_too(self):
        with mock.patch.object(ot, 'build', side_effect=KeyError('closing_Date')), \
             mock.patch.object(update, 'get_json', return_value={'data': [rec(1)], 'recordsFiltered': 1}), mock.patch('builtins.print'):
            self.assertEqual(update.refresh_open_tenders(self.tmp.name), ([], []))
        self.assertEqual(read(self.old), '{"previous": true}')

    @unittest.skipUnless(HAVE_SHAPELY, 'shapely is needed to place points, as for the awards')
    def test_pages_are_read_whole_and_published(self):
        listed = [rec(i, town='Johannesburg', province='Gauteng') for i in range(1, 6)]
        pages = lambda url, params, **kw: {'data': listed[params['start']:params['start'] + 2], 'recordsFiltered': 5}
        with mock.patch.object(update, 'PAGE', 2), mock.patch.object(update, 'get_json', side_effect=pages) as get, \
             mock.patch('builtins.print'):
            self.assertEqual(ot.refresh(self.tmp.name, nominatim=False, now=NOW), (ot.FILES, []))
            self.assertEqual([c.args[1]['start'] for c in get.call_args_list], [0, 2, 4])
            self.assertEqual(get.call_args_list[0].args[1]['status'], 1)
            layer = json.loads(read(self.old))
            self.assertEqual(layer['meta']['placed'], 5)
            self.assertEqual({f['properties']['municipality_code'] for f in layer['features']}, {'JHB'})
            self.assertEqual(ot.refresh(self.tmp.name, nominatim=False, now=NOW + dt.timedelta(hours=1)), ([], []))


if __name__ == '__main__':
    unittest.main()
