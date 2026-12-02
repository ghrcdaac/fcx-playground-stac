import { describe, expect, it } from "vitest";

import { footprintShape, geometryBounds } from "./footprint";

const box = (w: number, s: number, e: number, n: number): GeoJSON.Polygon => ({
  type: "Polygon",
  coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]],
});

describe("footprintShape", () => {
  it("keeps ordinary footprints as drawn GeoJSON", () => {
    expect(footprintShape(box(-125, 47, -122, 48.5))?.kind).toBe("geojson");
  });

  it("turns a near-global archive footprint into a rectangle kept off the poles", () => {
    // The CMR footprint that crashed Cesium: 88.75°S to 88.75°N, almost all longitudes.
    expect(footprintShape(box(-178.75, -88.75, 178.75, 88.75))).toEqual({
      kind: "rectangle",
      west: -178.75,
      south: -85,
      east: 178.75,
      north: 85,
    });
  });

  it("treats a small polar footprint as a rectangle too", () => {
    expect(footprintShape(box(10, 82, 20, 89))).toMatchObject({ kind: "rectangle", north: 85 });
  });

  it("reads bounds through MultiPolygons", () => {
    const multi: GeoJSON.MultiPolygon = { type: "MultiPolygon", coordinates: [box(0, 0, 1, 1).coordinates, box(5, -2, 6, 3).coordinates] };
    expect(geometryBounds(multi)).toEqual([0, -2, 6, 3]);
  });
});
