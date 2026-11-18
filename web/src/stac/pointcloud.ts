// Turning STAC metadata into rendering decisions: which asset to draw, how to color it,
// and which time span to play. Everything here is plain data, so it is easy to test.

import { endOf, startOf } from "./client";
import type { Asset, Item } from "./types";

export const POINTCLOUD_EXTENSION = "https://stac-extensions.github.io/pointcloud/";

export function isPointCloud(item: Item): boolean {
  return (item.stac_extensions ?? []).some((uri) => uri.startsWith(POINTCLOUD_EXTENSION));
}

/**
 * The asset a 3D viewer can draw. STAC has no registered media type for 3D Tiles yet,
 * so we look for a "visual" asset marked as 3D Tiles, or one named tileset.json.
 */
export function findTilesetAsset(item: Item): [key: string, asset: Asset] | undefined {
  const entries = Object.entries(item.assets);
  return (
    entries.find(([, a]) => a["fcx:format"] === "3d-tiles") ??
    entries.find(([, a]) => a.roles?.includes("visual") && /tileset\.json($|\?)/.test(a.href)) ??
    entries.find(([, a]) => /tileset\.json($|\?)/.test(a.href))
  );
}

/** The aircraft track (CZML) and, if published, a 3D model of the aircraft (glTF). */
export function findFlightAssets(item: Item): { track?: Asset; model?: Asset } {
  const assets = Object.values(item.assets);
  return {
    track: assets.find((a) => a["fcx:format"] === "czml" || /\.czml($|\?)/.test(a.href)),
    model: assets.find((a) => a.type === "model/gltf+json" || a.type === "model/gltf-binary"),
  };
}

export interface ColorRange {
  property: string;
  unit?: string;
  min: number; // bottom of the color ramp
  max: number; // top of the color ramp
  dataMin: number; // full data range, for slider bounds
  dataMax: number;
  average: number; // a starting point for hiding weak, noisy returns
}

/**
 * A color range from the item's pc:statistics: mean +/- 2 standard deviations, clipped to
 * the data's min/max. This is the payoff of putting statistics in STAC: the viewer can
 * choose a sensible color scale without reading a single point.
 */
export function colorRange(item: Item): ColorRange | undefined {
  const property = item.properties["fcx:color_property"];
  if (typeof property !== "string") return undefined;
  const stat = item.properties["pc:statistics"]?.find((s) => s.name === property);
  if (!stat || stat.minimum === undefined || stat.maximum === undefined) return undefined;
  const { minimum, maximum } = stat;
  const spread = (stat.stddev ?? 0) * 2;
  const mean = stat.average ?? (minimum + maximum) / 2;
  const unit = item.properties["fcx:color_unit"];
  return {
    property,
    unit: typeof unit === "string" ? unit : undefined,
    min: spread ? Math.max(minimum, mean - spread) : minimum,
    max: spread ? Math.min(maximum, mean + spread) : maximum,
    dataMin: minimum,
    dataMax: maximum,
    average: mean,
  };
}

/** A Cesium 3D Tiles style expression mapping a property to a blue-to-red ramp. */
export function colorExpression(range: ColorRange): string {
  const span = range.max - range.min || 1;
  const t = `clamp((\${${range.property}} - ${range.min}) / ${span}, 0.0, 1.0)`;
  return `hsl((1.0 - ${t}) * 0.66, 1.0, 0.5)`;
}

export interface TimeSpan {
  start: Date;
  end: Date;
  epoch?: Date; // per-point time values are seconds since this instant
  property?: string;
}

export function timeSpan(item: Item): TimeSpan | undefined {
  const start = startOf(item);
  const end = endOf(item);
  if (!start || !end) return undefined;
  const epoch = item.properties["fcx:epoch"];
  const property = item.properties["fcx:time_property"];
  return {
    start: new Date(start),
    end: new Date(end),
    epoch: typeof epoch === "string" ? new Date(epoch) : undefined,
    property: typeof property === "string" ? property : undefined,
  };
}

export function formatCount(n: number | undefined): string {
  if (n === undefined) return "unknown";
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} million`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(0)} thousand`;
  return String(n);
}
