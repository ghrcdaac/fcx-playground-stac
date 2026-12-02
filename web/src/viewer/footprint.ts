// Deciding how to draw a STAC footprint safely.
//
// Cesium draws GeoJSON polygon edges as rhumb lines (constant heading). Close to a pole a
// rhumb line is undefined, and one such edge throws inside Cesium's worker and stops all
// rendering. Archive items often have near-global footprints (for example 88.75°S to
// 88.75°N), so those are drawn as a plain latitude/longitude rectangle instead, kept
// inside ±85°.

const MAX_LAT = 80; // beyond this, outline as a rectangle
const MAX_LON_SPAN = 180; // wider than half the globe: a rectangle reads better too
const CLAMP_LAT = 85;

export type FootprintShape =
  | { kind: "geojson"; geometry: GeoJSON.Geometry }
  | { kind: "rectangle"; west: number; south: number; east: number; north: number };

/** The [west, south, east, north] of every position in a geometry. */
export function geometryBounds(geometry: GeoJSON.Geometry): [number, number, number, number] | undefined {
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  const visit = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number" && typeof c[1] === "number") {
      west = Math.min(west, c[0]);
      east = Math.max(east, c[0]);
      south = Math.min(south, c[1]);
      north = Math.max(north, c[1]);
    } else if (Array.isArray(c)) {
      c.forEach(visit);
    }
  };
  if (geometry.type === "GeometryCollection") geometry.geometries.forEach((g) => visit("coordinates" in g ? g.coordinates : []));
  else visit(geometry.coordinates);
  return Number.isFinite(west) ? [west, south, east, north] : undefined;
}

export function footprintShape(geometry: GeoJSON.Geometry): FootprintShape | undefined {
  const bounds = geometryBounds(geometry);
  if (!bounds) return undefined;
  const [west, south, east, north] = bounds;
  const polar = Math.max(Math.abs(south), Math.abs(north)) > MAX_LAT;
  const wide = east - west > MAX_LON_SPAN;
  if (!polar && !wide) return { kind: "geojson", geometry };
  const clamp = (lat: number) => Math.max(-CLAMP_LAT, Math.min(CLAMP_LAT, lat));
  return { kind: "rectangle", west, south: clamp(south), east, north: clamp(north) };
}
