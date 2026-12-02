import turfArea from '@turf/area';
import turfLength from '@turf/length';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import type { DesignItem, Geometry } from './types';

const SQFT_PER_SQM = 10.7639104;
const FT_PER_KM = 3280.8399;
export const M_PER_FT = 0.3048;

export function measurePolygon(coords: number[][][]) {
  const poly = { type: 'Polygon' as const, coordinates: coords };
  const area = turfArea(poly) * SQFT_PER_SQM;
  const ring = { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords[0] } };
  const perim = turfLength(ring, { units: 'kilometers' }) * FT_PER_KM;
  return { area_sqft: Math.round(area * 10) / 10, perimeter_ft: Math.round(perim * 10) / 10 };
}

export function measureLine(coords: number[][]) {
  const f = { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: coords } };
  return { area_sqft: null, perimeter_ft: Math.round(turfLength(f, { units: 'kilometers' }) * FT_PER_KM * 10) / 10 };
}

export type ZoneTap = { ll: [number, number]; curve: boolean; head: boolean };

/**
 * Lay out a sprinkler zone. Every tap marked as a head gets a head exactly where it was tapped.
 * Between two heads, more heads are placed at exactly the set spacing, measured along the path
 * (straight or curved). Whatever is left over stays as the short gap next to the last head.
 */
export function zoneLayout(taps: ZoneTap[], spacingFt: number) {
  if (taps.length === 0) return { path: [] as number[][], heads: [] as number[][], lengthFt: 0 };
  const lat0 = taps[0].ll[1], lng0 = taps[0].ll[0];
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
  const toXY = (p: number[]) => [(p[0] - lng0) * kx, (p[1] - lat0) * ky];
  const toLL = (x: number, y: number) => [x / kx + lng0, y / ky + lat0];
  const P = taps.map((t) => toXY(t.ll));

  // Sample each tap-to-tap piece. Curved pieces use a smooth spline through the taps.
  const pieces: number[][][] = [];
  for (let i = 1; i < P.length; i++) {
    if (!taps[i].curve) { pieces.push([P[i - 1], P[i]]); continue; }
    const p0 = P[Math.max(0, i - 2)], p1 = P[i - 1], p2 = P[i], p3 = P[Math.min(P.length - 1, i + 1)];
    const pts: number[][] = [];
    const N = 20;
    for (let k = 0; k <= N; k++) {
      const t = k / N, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) =>
        0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      pts.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1])]);
    }
    pieces.push(pts);
  }

  // Full path with the distance travelled at every sample
  const path: number[][] = [P[0]];
  const dist: number[] = [0];
  const tapAt: number[] = [0]; // index in path of each tap
  for (const pc of pieces) {
    for (let k = 1; k < pc.length; k++) {
      const prev = path[path.length - 1];
      path.push(pc[k]);
      dist.push(dist[dist.length - 1] + Math.hypot(pc[k][0] - prev[0], pc[k][1] - prev[1]) / M_PER_FT);
    }
    tapAt.push(path.length - 1);
  }
  const at = (s: number) => {
    let j = 1;
    while (j < dist.length - 1 && dist[j] < s) j++;
    const d0 = dist[j - 1], d1 = dist[j];
    const f = d1 > d0 ? (s - d0) / (d1 - d0) : 0;
    return toLL(path[j - 1][0] + (path[j][0] - path[j - 1][0]) * f, path[j - 1][1] + (path[j][1] - path[j - 1][1]) * f);
  };

  const headTaps = taps.map((t, i) => (i === 0 || i === taps.length - 1 || t.head ? i : -1)).filter((i) => i >= 0);
  const heads: number[][] = [];
  for (let h = 0; h < headTaps.length; h++) {
    const s0 = dist[tapAt[headTaps[h]]];
    heads.push([...taps[headTaps[h]].ll]);
    if (h === headTaps.length - 1 || spacingFt <= 0) continue;
    const s1 = dist[tapAt[headTaps[h + 1]]];
    for (let s = s0 + spacingFt; s < s1 - 1; s += spacingFt) heads.push(at(s));
  }
  return { path: path.map(([x, y]) => toLL(x, y)), heads, lengthFt: dist[dist.length - 1] };
}

/** Make sure the outer ring is closed, as GeoJSON requires. */
export function closeRing(coords: number[][][]): number[][][] {
  return coords.map((ring) => {
    if (!ring.length) return ring;
    const [a, b] = [ring[0], ring[ring.length - 1]];
    return a[0] === b[0] && a[1] === b[1] ? ring : [...ring, a];
  });
}

/** Find the named area a point sits in, so a shrub in "Back bed" is grouped under Back bed. */
export function containingArea(item: DesignItem, areas: DesignItem[]): DesignItem | null {
  if (item.geometry.type !== 'Point') return null;
  let best: DesignItem | null = null;
  for (const a of areas) {
    if (a.geometry.type !== 'Polygon' || a.item_type === 'property') continue;
    if (booleanPointInPolygon(item.geometry.coordinates as [number, number], a.geometry)) {
      // Prefer the smallest area that contains it (a bed inside a lawn)
      if (!best || (a.area_sqft ?? Infinity) < (best.area_sqft ?? Infinity)) best = a;
    }
  }
  return best;
}

/* ---------- web mercator, for drawing the design onto a PDF page ---------- */

export function lngLatToWorld(lng: number, lat: number) {
  const x = (lng + 180) / 360;
  const s = Math.sin((lat * Math.PI) / 180);
  const y = 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  return { x: x * 256, y: y * 256 }; // pixels at zoom 0
}

export type Bounds = { minX: number; minY: number; maxX: number; maxY: number };

export function geometryWorldBounds(geoms: Geometry[], padFrac = 0.12): Bounds | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const add = (lng: number, lat: number) => {
    const p = lngLatToWorld(lng, lat);
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  };
  for (const g of geoms) {
    if (g.type === 'Point') add(g.coordinates[0], g.coordinates[1]);
    else if (g.type === 'LineString') g.coordinates.forEach((c) => add(c[0], c[1]));
    else g.coordinates[0].forEach((c) => add(c[0], c[1]));
  }
  if (!isFinite(minX)) return null;
  const w = Math.max(maxX - minX, 1e-6), h = Math.max(maxY - minY, 1e-6);
  return { minX: minX - w * padFrac, maxX: maxX + w * padFrac, minY: minY - h * padFrac, maxY: maxY + h * padFrac };
}

/** Fit world bounds into a box, returning a projector and the tiles needed underneath. */
export function fitView(b: Bounds, boxW: number, boxH: number, maxTileZoom = 19) {
  const bw = b.maxX - b.minX, bh = b.maxY - b.minY;
  const scale = Math.min(boxW / bw, boxH / bh); // box units per zoom-0 pixel
  const cx = (b.minX + b.maxX) / 2, cy = (b.minY + b.maxY) / 2;
  const project = (lng: number, lat: number) => {
    const p = lngLatToWorld(lng, lat);
    return { x: boxW / 2 + (p.x - cx) * scale, y: boxH / 2 + (p.y - cy) * scale };
  };
  // Zoom where one tile pixel is about one box unit, doubled for print sharpness
  const z = Math.max(0, Math.min(maxTileZoom, Math.round(Math.log2(scale * 2))));
  const tileWorld = 256 / 2 ** z; // size of one tile in zoom-0 pixels
  const left = cx - boxW / 2 / scale, top = cy - boxH / 2 / scale;
  const right = cx + boxW / 2 / scale, bottom = cy + boxH / 2 / scale;
  const tiles: { url: string; x: number; y: number; size: number }[] = [];
  const n = 2 ** z;
  for (let tx = Math.floor(left / tileWorld); tx <= Math.floor(right / tileWorld); tx++) {
    for (let ty = Math.floor(top / tileWorld); ty <= Math.floor(bottom / tileWorld); ty++) {
      if (ty < 0 || ty >= n) continue;
      tiles.push({
        url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${((tx % n) + n) % n}`,
        x: boxW / 2 + (tx * tileWorld - cx) * scale,
        y: boxH / 2 + (ty * tileWorld - cy) * scale,
        size: tileWorld * scale,
      });
    }
  }
  // feet per box unit at the center, for drawing canopy circles to scale
  const latC = (Math.atan(Math.sinh(Math.PI * (1 - (2 * cy) / 256))) * 180) / Math.PI;
  const metersPerWorldPx = (40075016.686 * Math.cos((latC * Math.PI) / 180)) / 256;
  const unitsPerFoot = (scale / metersPerWorldPx) * M_PER_FT;
  return { project, tiles, unitsPerFoot };
}

export const SATELLITE_URL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
export const SATELLITE_ATTRIBUTION =
  'Imagery &copy; Esri, Maxar, Earthstar Geographics, and the GIS User Community';
