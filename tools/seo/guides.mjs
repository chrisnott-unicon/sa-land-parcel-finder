// Guide pages: plain explanations of the questions people search for, each
// leading into the map. {rel} is replaced with the path back to the site root.

export const GUIDES_UPDATED = '2026-12-06';

export const GUIDES = [
  {
    slug: 'find-an-erf',
    title: 'How to find an erf and its boundaries in South Africa',
    description: 'Find any erf by number and township: its SG code, recorded area, boundary, servitudes and Lo coordinates, free and without signing in.',
    body: `
<p>An <strong>erf</strong> is a piece of land in a proclaimed township. It is identified by its erf number and the township's name, for example <em>Erf 648 Hilton</em>. When an erf is subdivided, the new pieces are <strong>portions</strong> (<em>Portion 1 of Erf 648 Hilton</em>) and what is left is the <strong>remainder</strong> (<em>RE/648 Hilton</em>).</p>
<h2>Find an erf on the map</h2>
<ol>
<li>Open <a href="{rel}">the Bheka map</a> and type the erf number and township, for example <code>648 Hilton</code> or <code>Erf 648 Hilton</code>.</li>
<li>Pick the erf from the list. Both the remainder and any portions are listed.</li>
<li>The property card shows the 21-digit SG code, the recorded area, the area of the drawn boundary, the municipality, servitudes and the corner coordinates.</li>
</ol>
<p>You can also tap the map to identify the property under your finger, or use your location to see the property you are standing on.</p>
<h2>What the boundary on the map is, and is not</h2>
<p>The boundaries come from the Chief Surveyor-General's digital cadastre. They are indicative. The legal record of a boundary is the <strong>SG diagram</strong> or <strong>general plan</strong> filed at the Surveyor-General's office, and ownership is recorded in the title deed at the Deeds Office. For a transfer, a building plan or a boundary dispute, use a land surveyor and the SG diagram.</p>
<h2>Keep what you found</h2>
<p>Download the boundary as KML (Google Earth), GeoJSON, DXF in Lo coordinates or CSV, or press <em>Add to my map</em> to collect several properties and export them together. See <a href="{rel}guides/measure-and-export/">measuring and exporting</a>.</p>`,
    related: ['sg-code', 'farm-portions', 'lo-coordinates'],
  },
  {
    slug: 'sg-code',
    title: 'The 21-digit SG code explained',
    description: 'What each part of a South African 21-digit SG code means, with an example, and how to look up a property by its SG code.',
    body: `
<p>Every surveyed land parcel in South Africa has a <strong>21-digit SG code</strong> (sometimes called the SG key or parcel key). It is printed on SG diagrams and used by municipalities, conveyancers and the Deeds Office to identify a parcel without ambiguity.</p>
<h2>The parts of the code</h2>
<p>Take <code>N0FT01400000064800000</code>, the remainder of Erf 648 Hilton:</p>
<table>
<thead><tr><th>Characters</th><th>Example</th><th>Meaning</th></tr></thead>
<tbody>
<tr><td>1</td><td><code>N</code></td><td>The Surveyor-General's office region</td></tr>
<tr><td>2–4</td><td><code>0FT</code></td><td>The registration division</td></tr>
<tr><td>5–8</td><td><code>0140</code></td><td>The township (<code>0000</code> for farm land)</td></tr>
<tr><td>9–16</td><td><code>00000648</code></td><td>The erf or farm number</td></tr>
<tr><td>17–21</td><td><code>00000</code></td><td>The portion number (<code>00000</code> for the parcel itself or its remainder)</td></tr>
</tbody>
</table>
<h2>Look up a property by its SG code</h2>
<p>Paste the code into the search box on <a href="{rel}">the Bheka map</a>. A complete code takes you straight to the parcel. The property card shows the code with a copy button, so you can also go the other way: find the property by erf number or on the map, then copy its code.</p>
<p>The SG code identifies the parcel, not the owner. Ownership is recorded at the Deeds Office.</p>`,
    related: ['find-an-erf', 'farm-portions'],
  },
  {
    slug: 'lo-coordinates',
    title: 'Lo coordinates (Gauss Conform) explained',
    description: 'How South Africa\'s Lo coordinate system works: zones, Y and X, the Hartebeesthoek94 datum, and converting Lo to latitude and longitude.',
    body: `
<p>South African surveys, SG diagrams and engineering drawings give positions as <strong>Lo coordinates</strong>, from the Gauss Conform projection, a transverse Mercator projection with a scale factor of 1 on its central meridian.</p>
<h2>Zones</h2>
<p>The country is divided into zones 2° of longitude wide, each named after its central meridian: Lo17, Lo19 and so on to Lo33, always an odd number of degrees east. Most of KwaZulu-Natal falls in Lo31; Gauteng in Lo27 and Lo29; Cape Town in Lo19. A coordinate is only meaningful with its zone: the same Y and X in the wrong zone lands about 200 km away.</p>
<h2>Y and X</h2>
<ul>
<li><strong>Y</strong> is the distance in metres west of the central meridian. It is negative east of the meridian.</li>
<li><strong>X</strong> is the distance in metres south of the equator.</li>
</ul>
<p>This is the opposite of the usual east and north. Directions on SG diagrams are measured clockwise from grid south (the +X axis).</p>
<h2>Datum</h2>
<p>Since 1999 Lo coordinates use the <strong>Hartebeesthoek94</strong> datum, on the WGS84 ellipsoid, within a metre of GPS (WGS84) positions. Older plans may use the Cape datum on the Clarke 1880 ellipsoid; those coordinates differ by up to about 300 m and need converting before use.</p>
<h2>Convert Lo to latitude and longitude</h2>
<p>Type the coordinate into the search box on <a href="{rel}">the Bheka map</a>, for example <code>Lo31 Y 67360.91 X 3270981.73</code>. The map goes to the point and shows it in decimal degrees, degrees-minutes-seconds and UTM. Tap any point to see its Lo coordinates; the parcel card lists every corner in Lo, and the DXF download is drawn in Lo for CAD.</p>`,
    related: ['measure-and-export', 'sg-code'],
  },
  {
    slug: 'farm-portions',
    title: 'Farm names, numbers and portions',
    description: 'How South African farms are identified by name, number and registration division, what a portion and a remainder are, and how to find one on the map.',
    body: `
<p>Farm land outside townships is identified by the farm's <strong>number</strong> and <strong>registration division</strong>, and usually its name, for example <em>farm 878 FT</em>. When a farm is subdivided, each piece is a <strong>portion</strong> (<em>Portion 2 of farm 878 FT</em>) and what remains is the <strong>remainder</strong> (<em>RE/878</em>). Portions can be subdivided again, giving codes like <em>RE/8/950</em>.</p>
<h2>Find a farm or portion</h2>
<ul>
<li>By number and division: <code>Farm 878 FT</code> or <code>Portion 2 of farm 878 FT</code>.</li>
<li>By name: type the farm's name; matching farms are listed with their divisions.</li>
<li>By SG code: paste the 21-digit code (see <a href="{rel}guides/sg-code/">the SG code explained</a>).</li>
</ul>
<p>Open <a href="{rel}">the Bheka map</a> and use the search box. The property card gives the recorded area in hectares, the area of the drawn boundary, the servitudes registered against the parcel and the corner coordinates.</p>
<h2>Agricultural holdings</h2>
<p>Agricultural holdings are small farm-like parcels laid out in a holdings scheme, numbered within the scheme and named after it. Search for them by holding number and scheme name, the same way as erven.</p>
<p>As with erven, the map is indicative: the SG diagram is the legal record of the boundary.</p>`,
    related: ['find-an-erf', 'sg-code'],
  },
  {
    slug: 'measure-and-export',
    title: 'Measure areas and distances, draw on the map and export to KML, DXF or GPX',
    description: 'Draw placemarks, paths, polygons and circles on a South African property map, measure areas and elevation, and export to Google Earth, CAD or GPS. No sign-in.',
    body: `
<p>The <strong>My map</strong> tab on <a href="{rel}">the Bheka map</a> holds the professional tools: drawing, measuring, importing and exporting. Nothing is stored or sent anywhere; your drawings stay in the browser tab until you export them.</p>
<h2>Draw and measure</h2>
<ul>
<li><strong>Placemark</strong>: a point with a name and notes, with its position in decimal degrees, degrees-minutes-seconds, Lo and UTM, and its elevation on request.</li>
<li><strong>Path</strong>: length on the ellipsoid, each segment's length and grid bearing, and an elevation profile with the total climb and descent.</li>
<li><strong>Polygon</strong>: area on the ellipsoid and on the Lo grid (the convention of SG diagrams), and perimeter.</li>
<li><strong>Circle</strong>: radius, area and circumference, for buffers and setbacks.</li>
</ul>
<p>Shapes can be edited afterwards: drag a point to move it, drag a midpoint to add one, or right-click a point to remove it. The ruler tool gives a quick measurement that can be saved to My map.</p>
<h2>Collect properties</h2>
<p>On any property card, <em>Add to my map</em> copies the parcel boundary into My map, so you can gather several erven or farm portions and export them as one file.</p>
<h2>Import and export</h2>
<table>
<thead><tr><th>Format</th><th>Use it for</th></tr></thead>
<tbody>
<tr><td>KML</td><td>Google Earth and most mapping apps</td></tr>
<tr><td>GeoJSON</td><td>GIS software such as QGIS</td></tr>
<tr><td>GPX</td><td>GPS devices and field apps</td></tr>
<tr><td>DXF (Lo)</td><td>CAD, drawn in Lo coordinates with north up</td></tr>
<tr><td>CSV</td><td>Spreadsheets: every point with latitude, longitude and Lo Y and X</td></tr>
</tbody>
</table>
<p>You can import KML, KMZ, GeoJSON, GPX and CSV files with latitude and longitude columns, then measure, edit and export them again.</p>
<p>Elevations come from the Copernicus 90 m elevation model via Open-Meteo. They suit planning and rough earthworks, not design levels.</p>`,
    related: ['lo-coordinates', 'find-an-erf'],
  },
  {
    slug: 'construction-tenders-map',
    title: 'Map of construction tenders awarded in South Africa',
    description: 'Construction tenders awarded by government since December 2023, mapped by municipality, with values, suppliers, enterprise type and restricted suppliers.',
    body: `
<p>The <strong>Tenders</strong> tab on <a href="{rel}">the Bheka map</a> shows construction contracts awarded by organs of state and published on the National Treasury's eTenders portal, dated from 1 Dec 2023, with each municipality's audit outcome and irregular expenditure from Municipal Money.</p>
<h2>What you can see</h2>
<ul>
<li>Each award at the tender's town, sized by value, with the tender number, client, supplier, value, date and enterprise type (EME, QSE or generic).</li>
<li>Municipalities shaded by the value of their own construction awards, with their audit outcome and irregular expenditure.</li>
<li>Suppliers on the National Treasury's register of restricted suppliers.</li>
<li>Where tendered projects are to be built, read from coordinates in the tender documents.</li>
</ul>
<p>Every municipality has its own page with these figures: start at <a href="{rel}municipalities/">municipalities by province</a>.</p>
<h2>Read with care</h2>
<p>An award's town is often the client's office, not the site. Only about a quarter of municipalities publish construction awards on eTenders; the rest use their own portals, so a municipality with none shown has not necessarily spent nothing. A restriction or a concentration of awards is not a finding of wrongdoing.</p>`,
    related: ['find-an-erf'],
  },
  {
    slug: 'contours-for-a-site',
    title: 'Free contours for a site in South Africa, from 40 m to 1 m',
    description: 'Draw a project area or start from a property, generate contours at 40, 20, 10, 5, 2 or 1 m and export them as 3D DXF, KML or GeoJSON, free.',
    body: `
<p>A <strong>quick project</strong> on <a href="{rel}">the Bheka map</a> gives early contours for a site without a survey: useful for a first layout, a feasibility check or a site visit. Open the <strong>My map</strong> tab, or open a property and choose <em>Start a project here</em>.</p>
<h2>Steps</h2>
<ol>
<li>Set the project area: use the property's boundary, draw the area, or use a polygon or circle you drew. An area must be 0,1&nbsp;ha to 2&nbsp;500&nbsp;ha and at most 20&nbsp;km across.</li>
<li>Choose the contour interval: 40, 20, 10, 5, 2 or 1&nbsp;m, and press <em>Generate contours</em>. Every fifth contour is an index contour.</li>
<li>Press <em>Load parcels</em> to add the registered parcels inside the area.</li>
<li>Export. A project exports only what lies inside its area: the boundary, the contours and parcels, and your own shapes cut at the boundary. The DXF is in Lo coordinates with each contour a 3D polyline at its height; there is also a heights CSV.</li>
</ol>
<h2>How accurate are the contours?</h2>
<p>The heights are SRTM data, courtesy of the U.S. Geological Survey, served as Terrain Tiles on the Registry of Open Data on AWS. SRTM was flown in February 2000 on a grid of about 30&nbsp;m. Its heights have errors of several metres and in places follow trees and roofs, and nothing built since 2000 is in it. Contours at 1&nbsp;m or 2&nbsp;m show the shape of the ground, not its true levels.</p>
<p>Use them for planning and early layouts only. Levels, stormwater, earthworks quantities and building plans need a survey by a land surveyor.</p>`,
    related: ['measure-and-export', 'lo-coordinates', 'find-an-erf'],
  },
  {
    slug: 'install-app',
    title: 'Install Bheka as an app on Windows, Mac, iPhone and Android',
    description: 'Install the free Bheka property map as an app from your browser on Windows, MacBook, iPhone, iPad and Android, without an app store or an account.',
    body: `
<p>Bheka is a web app. Your browser can install it with its own icon and window, without an app store and without signing in. It takes little space and updates itself.</p>
<h2>Windows</h2>
<p>Open <a href="{rel}">Bheka</a> in Microsoft Edge or Google Chrome and select the install icon at the right of the address bar, or find Install in the browser's menu (in Edge, under Apps). Bheka then opens from the Start menu and the taskbar.</p>
<h2>Mac</h2>
<p>In Safari on macOS Sonoma 14 or later, choose <em>File › Add to Dock</em>. In Chrome or Edge, use the install icon in the address bar.</p>
<h2>iPhone and iPad</h2>
<p>In Safari, tap <em>Share</em>, then <em>Add to Home Screen</em>, then <em>Add</em>. Since iOS 16.4, Chrome and Edge offer the same in their Share menu.</p>
<h2>Android</h2>
<p>In Chrome, tap the menu (⋮), then <em>Install app</em> or <em>Add to Home screen</em>.</p>
<h2>What the app adds</h2>
<p>Its own window without the browser's bars, shortcuts to My map and Tenders, and, in Edge and Chrome on a computer, KML, KMZ, GPX, GeoJSON and CSV files that open straight into My map. Map data still needs the internet. Firefox on a computer does not install web apps.</p>`,
    related: ['find-an-erf', 'measure-and-export'],
  },
];
