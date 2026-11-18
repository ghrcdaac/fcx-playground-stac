import { describe, expect, it } from "vitest";

import { linksByRel, resolveHref, startOf } from "./client";
import { colorExpression, colorRange, findTilesetAsset, formatCount, isPointCloud, timeSpan } from "./pointcloud";
import type { Item, Loaded } from "./types";

function item(overrides: Partial<Item> = {}, properties: Partial<Item["properties"]> = {}): Loaded<Item> {
  return {
    type: "Feature",
    stac_version: "1.1.0",
    stac_extensions: ["https://stac-extensions.github.io/pointcloud/v1.0.0/schema.json"],
    id: "demo-20170517",
    geometry: null,
    links: [
      { rel: "derived_from", href: "https://api.example/items/granule-1" },
      { rel: "collection", href: "../collection.json" },
    ],
    assets: {
      tileset: { href: "https://data.example/crs/tileset.json", roles: ["visual"], "fcx:format": "3d-tiles" },
      thumbnail: { href: "thumb.png", roles: ["thumbnail"] },
    },
    properties: {
      datetime: null,
      start_datetime: "2017-05-17T02:23:00Z",
      end_datetime: "2017-05-17T07:40:00Z",
      "fcx:color_property": "value",
      "fcx:color_unit": "dBZ",
      "fcx:time_property": "time",
      "fcx:epoch": "2017-05-17T02:28:33Z",
      "pc:statistics": [{ name: "value", minimum: -40, maximum: 60, average: 0, stddev: 10 }],
      ...properties,
    },
    selfHref: "https://cat.example/goes/demo/demo.json",
    ...overrides,
  };
}

describe("links", () => {
  it("resolves relative hrefs against the file that contains them", () => {
    expect(resolveHref("../collection.json", "https://cat.example/goes/demo/demo.json")).toBe(
      "https://cat.example/goes/collection.json",
    );
    expect(linksByRel(item(), "collection")[0]?.href).toBe("https://cat.example/goes/collection.json");
    expect(linksByRel(item(), "derived_from")).toHaveLength(1);
  });
});

describe("point cloud metadata", () => {
  it("detects the pointcloud extension", () => {
    expect(isPointCloud(item())).toBe(true);
    expect(isPointCloud(item({ stac_extensions: [] }))).toBe(false);
  });

  it("finds the 3D Tiles asset by marker, role, or file name", () => {
    expect(findTilesetAsset(item())?.[0]).toBe("tileset");
    const byName = item({ assets: { pc: { href: "https://x/tileset.json" } } });
    expect(findTilesetAsset(byName)?.[0]).toBe("pc");
    expect(findTilesetAsset(item({ assets: { data: { href: "https://x/file.nc", roles: ["data"] } } }))).toBeUndefined();
  });

  it("derives a color range of mean +/- 2 sigma, clipped to the data", () => {
    expect(colorRange(item())).toMatchObject({ property: "value", unit: "dBZ", min: -20, max: 20, dataMin: -40, dataMax: 60 });
    const wide = item({}, { "pc:statistics": [{ name: "value", minimum: -5, maximum: 5, average: 0, stddev: 10 }] });
    expect(colorRange(wide)).toMatchObject({ min: -5, max: 5 });
  });

  it("has no color range when colors are baked into the points", () => {
    expect(colorRange(item({}, { "fcx:color_property": null }))).toBeUndefined();
  });

  it("builds a Cesium style expression for the color property", () => {
    const expr = colorExpression(colorRange(item())!);
    expect(expr).toContain("${value}");
    expect(expr).toMatch(/^hsl\(/);
  });

  it("reads the flight time span and per-point time settings", () => {
    const span = timeSpan(item())!;
    expect(span.start.toISOString()).toBe("2017-05-17T02:23:00.000Z");
    expect(span.epoch?.toISOString()).toBe("2017-05-17T02:28:33.000Z");
    expect(span.property).toBe("time");
    expect(startOf(item())).toBe("2017-05-17T02:23:00Z");
  });

  it("formats point counts for people", () => {
    expect(formatCount(8_964_572)).toBe("9.0 million");
    expect(formatCount(375_063)).toBe("375 thousand");
    expect(formatCount(undefined)).toBe("unknown");
  });
});
