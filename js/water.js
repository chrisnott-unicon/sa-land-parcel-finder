// Surface water from the JRC Global Surface Water occurrence map (Pekel et al. 2016,
// Nature 540: 418–422): how often open water was seen on 30 m Landsat images from
// 1984 to 2021. Produced under the Copernicus Programme and free of charge without
// restriction of use; the data users' guide asks for the credit "Source: EC JRC/Google".

export const GSW = {
  url: 'https://storage.googleapis.com/global-surface-water/tiles2021/occurrence/{z}/{x}/{y}.png',
  // The tile set stops at zoom 13 (about 17 m a pixel over South Africa), finer than the 30 m data.
  maxZoom: 13,
  info: 'https://global-surface-water.appspot.com/',
};
export const GSW_CREDIT = `<a href="${GSW.info}" rel="noopener">EC JRC/Google</a>`;

const TILE = 256;
const EARTH = 2 * Math.PI * 6378137;

/** Web Mercator pixel coordinates of a point at zoom z. */
export function lonLatToPixel(lon, lat, z) {
  const size = TILE * 2 ** z;
  const sin = Math.sin((lat * Math.PI) / 180);
  return [((lon + 180) / 360) * size, (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size];
}

/** Ground size in metres of one tile pixel at a latitude and zoom. */
export const pixelSize = (lat, z) => (EARTH * Math.cos((lat * Math.PI) / 180)) / (TILE * 2 ** z);

/** Bounding box [west, south, east, north] of [lon, lat] rings. */
export function ringsBox(rings) {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  for (const r of rings) for (const [lon, lat] of r) {
    if (lon < w) w = lon; if (lon > e) e = lon; if (lat < s) s = lat; if (lat > n) n = lat;
  }
  return [w, s, e, n];
}

/**
 * The tiles that cover a box, at the deepest zoom up to the tile set's own maximum
 * that needs no more than maxTiles of them, so a large farm costs a few requests.
 */
export function tilesFor([w, s, e, n], maxTiles = 9) {
  for (let z = GSW.maxZoom; z >= 0; z--) {
    const [x0, y0] = lonLatToPixel(w, n, z);
    const [x1, y1] = lonLatToPixel(e, s, z);
    const tx0 = Math.floor(x0 / TILE), tx1 = Math.floor(x1 / TILE);
    const ty0 = Math.floor(y0 / TILE), ty1 = Math.floor(y1 / TILE);
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > maxTiles && z > 0) continue;
    const tiles = [];
    for (let y = ty0; y <= ty1; y++) for (let x = tx0; x <= tx1; x++) tiles.push({ z, x, y });
    return { z, tiles };
  }
  return { z: 0, tiles: [{ z: 0, x: 0, y: 0 }] };
}

export const tileUrl = ({ z, x, y }) => GSW.url.replace('{z}', z).replace('{x}', x).replace('{y}', y);

// The tiles shade each pixel from red (water seldom seen) to blue (always seen), with
// opacity rising with it; alpha is about 2,55 times the per cent of observations.
export const occurrence = (alpha) => Math.min(100, Math.round(alpha / 2.55));

function inside(px, py, rings) {
  let c = false;
  for (const r of rings) {
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      const [xi, yi] = r[i], [xj, yj] = r[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) c = !c;
    }
  }
  return c;
}

/**
 * Reads the parcel's tile pixels at zoom z: alphaAt(gx, gy) gives the alpha of the
 * pixel at global pixel coordinates. A pixel counts when its centre is inside the
 * parcel; holes and separate parts follow the even-odd rule. A parcel smaller than
 * one pixel is read at the pixel under its middle.
 */
export function waterStats(rings, z, alphaAt) {
  const px = rings.map((r) => r.map(([lon, lat]) => lonLatToPixel(lon, lat, z)));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const r of px) for (const [x, y] of r) {
    if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  let cells = 0, water = 0, often = 0, max = 0;
  const read = (gx, gy) => {
    const occ = occurrence(alphaAt(gx, gy));
    cells++;
    if (occ > 0) water++;
    if (occ >= 50) often++;
    if (occ > max) max = occ;
  };
  for (let gy = Math.floor(y0); gy < Math.ceil(y1); gy++) {
    for (let gx = Math.floor(x0); gx < Math.ceil(x1); gx++) {
      if (inside(gx + 0.5, gy + 0.5, px)) read(gx, gy);
    }
  }
  if (!cells) read(Math.floor((x0 + x1) / 2), Math.floor((y0 + y1) / 2));
  const [, s, , n] = ringsBox(rings);
  const cell = pixelSize((s + n) / 2, z) ** 2;
  return { z, cells, waterCells: water, oftenCells: often, maxOccurrence: max, waterArea: water * cell, share: water / cells };
}

/** Fetches and decodes the tiles over a parcel and reads its surface water. */
export async function parcelWater(rings, { signal } = {}) {
  const { z, tiles } = tilesFor(ringsBox(rings));
  const data = new Map();
  await Promise.all(tiles.map(async (tile) => {
    const res = await fetch(tileUrl(tile), { signal, mode: 'cors' });
    // Tiles outside the data's extent are missing; there is no water to report there.
    if (res.status === 404) return;
    if (!res.ok) throw new Error(`Surface water tile ${res.status}`);
    const bmp = await createImageBitmap(await res.blob());
    const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(TILE, TILE) : Object.assign(document.createElement('canvas'), { width: TILE, height: TILE });
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0, TILE, TILE);
    data.set(`${tile.x}/${tile.y}`, ctx.getImageData(0, 0, TILE, TILE).data);
  }));
  return waterStats(rings, z, (gx, gy) => {
    const tx = Math.floor(gx / TILE), ty = Math.floor(gy / TILE);
    const d = data.get(`${tx}/${ty}`);
    return d ? d[((gy - ty * TILE) * TILE + (gx - tx * TILE)) * 4 + 3] : 0;
  });
}
