// Endpoints and layer catalogue. Everything here was read from the public
// CSG Property Viewer configuration on csggis.dlrrd.gov.za (Dec 2026).

const CSG_ROOT = 'https://csggis.dlrrd.gov.za/server/rest/services';

export const CSG = {
  mapServer: `${CSG_ROOT}/Property_Viewer/MapServer`,
  portalItem: 'https://csggis.dlrrd.gov.za/portal/sharing/rest/content/items',
  nationalMetadataItem: 'db1a5440826e4b87a636efcbc80fbbba',
  officialViewer:
    'https://csggis.dlrrd.gov.za/portal/apps/experiencebuilder/experience/?id=a9a8f908e82c443b9cb7bede69f5985e',
  geocoders: [
    { id: 'sg', url: `${CSG_ROOT}/PropertyViewer/SG_Codes/GeocodeServer` },
    { id: 'erf', url: `${CSG_ROOT}/PropertyViewer/Erven/GeocodeServer` },
    { id: 'farm', url: `${CSG_ROOT}/PropertyViewer/Parent_Farm/GeocodeServer` },
    { id: 'portion', url: `${CSG_ROOT}/FarmPortion/GeocodeServer` },
    { id: 'holding', url: `${CSG_ROOT}/PropertyViewer/Holdings/GeocodeServer` },
  ],
};

export const NOMINATIM = 'https://nominatim.openstreetmap.org/search';

// Layer ids in the CSG Property_Viewer MapServer.
export const LYR = {
  ERVEN: 2,
  FARM_PORTION: 3,
  HOLDING: 4,
  PARENT_FARM: 5,
  TOWNSHIP: 1,
  PUBLIC_PLACE: 22,
  STREET: 42,
  STATE_LAND: 9,
  SERVITUDE_LINE: 12,
  SERVITUDE_AREA: 13,
  LOCAL_MUNIC: 40,
  DISTRICT_MUNIC: 15,
  PROVINCE: 14,
};

// Drawing order of the Property_Viewer MapServer, top first. A dynamicLayers request draws its layers
// in array order, so it must follow the service's own order.
export const CSG_DRAW_ORDER = [0, 604, 202, 2, 603, 601, 4, 602, 505, 3, 5, 14, 600, 15, 40, 1, 22, 704, 25, 702, 7, 8, 10, 46, 12, 13, 47, 45, 43, 9, 44, 42, 19, 700];

// Layers that represent a land parcel, in the order a click should prefer
// them when two have the same area.
export const PARCEL_LAYERS = [LYR.ERVEN, LYR.HOLDING, LYR.FARM_PORTION, LYR.PUBLIC_PLACE, LYR.STREET, LYR.STATE_LAND, LYR.PARENT_FARM];

// Layer panel. Colours are the CSG service's own symbols, so the legend
// matches the map image. minScale 0 means always drawn.
export const LAYER_GROUPS = [
  {
    key: 'grpParcels',
    layers: [
      { id: 2, key: 'lyrErven', color: '#00c800', minScale: 30000, on: true },
      { id: 4, key: 'lyrHoldings', color: '#ff9900', minScale: 50000, on: true },
      { id: 3, key: 'lyrFarmPortions', color: '#cc9964', minScale: 1000000, on: true },
      { id: 5, key: 'lyrParentFarms', color: '#cccc00', minScale: 1000000, on: true, width: 2 },
      { id: 22, key: 'lyrPublicPlaces', color: '#a900e6', minScale: 30000, on: true },
      { id: 42, key: 'lyrStreets', color: '#808080', minScale: 30000, on: true },
      { id: 9, key: 'lyrStateLand', color: '#ffcc00', minScale: 1000000, on: false },
    ],
  },
  {
    key: 'grpStatus',
    layers: [
      { id: 202, key: 'lyrErvenReg', color: '#aaff00', minScale: 30000, on: false },
      { id: 505, key: 'lyrPortionsReg', color: '#98e600', minScale: 1000000, on: false },
      { id: 601, key: 'lyrHoldingsReg', color: '#98e600', minScale: 50000, on: false },
      { id: 604, key: 'lyrErvenSS', color: '#ff5500', minScale: 30000, on: false, hatch: true },
      { id: 602, key: 'lyrPortionsSS', color: '#ff5500', minScale: 1000000, on: false, hatch: true },
      { id: 603, key: 'lyrHoldingsSS', color: '#ff5500', minScale: 50000, on: false, hatch: true },
    ],
  },
  {
    key: 'grpRights',
    layers: [
      { id: 12, key: 'lyrServLines', color: '#ffcc66', minScale: 1000000, on: true, dash: true },
      { id: 13, key: 'lyrServAreas', color: '#ffcc66', minScale: 1000000, on: true },
      { id: 8, key: 'lyrLease', color: '#0000ff', minScale: 1000000, on: false },
      { id: 10, key: 'lyrMineral', color: '#73b2ff', minScale: 1000000, on: false },
      { id: 7, key: 'lyrGeneralPlans', color: '#00e5e5', minScale: 1000000, on: false },
      { id: 25, key: 'lyrBeacons', color: '#009966', minScale: 500000, on: false, point: true },
      { id: 702, key: 'lyrTrig', color: '#000000', minScale: 500000, on: false, point: true },
    ],
  },
  {
    key: 'grpAdmin',
    layers: [
      { id: 1, key: 'lyrTownships', color: '#9c9c9c', minScale: 100000, on: true },
      { id: 40, key: 'lyrLocalMunic', color: '#ff00ff', minScale: 0, on: false, width: 2 },
      { id: 15, key: 'lyrDistrictMunic', color: '#008000', minScale: 0, on: false, width: 2 },
      { id: 14, key: 'lyrProvinces', color: '#ff5500', minScale: 0, on: true, width: 2 },
      { id: 43, key: 'lyrProclamation', color: '#cc00cc', minScale: 1000000, on: false },
      { id: 47, key: 'lyrAdminReg', color: '#e69800', minScale: 0, on: false },
    ],
  },
];

// The map corner carries only the credits the basemap and OpenStreetMap licences ask for
// on the map itself; every other source is credited in the footer (`credit` option).
export const OSM_CREDIT = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

export const BASEMAPS = [
  {
    id: 'streets',
    key: 'bmStreets',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxNativeZoom: 19,
    osm: true,
  },
  {
    id: 'imagery',
    key: 'bmImagery',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    maxNativeZoom: 19,
    attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics and the GIS user community',
  },
  {
    id: 'topo',
    key: 'bmTopo',
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    subdomains: 'abc',
    maxNativeZoom: 17,
    osm: true,
    attribution: 'SRTM | Style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)',
  },
  { id: 'none', key: 'bmNone', url: null },
];

export const CSG_CREDIT = '<a href="https://csggis.dlrrd.gov.za/portal/" rel="noopener">Chief Surveyor-General, DLRRD</a>';

// Republic of South Africa, used for the initial view and to sanity-check
// coordinates typed into the search box.
export const SA_BOUNDS = [[-35.2, 16.2], [-22.0, 33.2]];
export const REQUEST_TIMEOUT_MS = 25000;
