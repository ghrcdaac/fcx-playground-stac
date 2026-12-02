import { describe, expect, it } from "vitest";

import type { Item } from "../stac/types";
import { sortBySpan, timeSpanLabel } from "./SearchView";

const item = (id: string, start: string, end?: string): Item => ({
  type: "Feature",
  stac_version: "1.0.0",
  id,
  links: [],
  assets: {},
  geometry: null,
  properties: { datetime: start, start_datetime: start, end_datetime: end },
});

describe("archive search results", () => {
  const climate = item("tlsglhmam_6.1.nc", "1978-01-01T00:00:00.000Z", "2026-12-31T23:59:59.000Z");
  const monthly = item("tlsmonamg.2026_6.1.nc", "2026-01-01T00:00:00.000Z", "2026-12-31T23:59:59.000Z");
  const flight = item("olympex_CRS_20151203.nc", "2015-12-03T14:28:56Z", "2015-12-03T14:58:50Z");

  it("shows the whole time span, so long records explain themselves", () => {
    expect(timeSpanLabel(climate)).toBe("Jan 1, 1978 to Dec 31, 2026");
    expect(timeSpanLabel(flight)).toBe("Dec 3, 2015, 14:28:56 to 14:58:50 UTC");
  });

  it("lists the shortest spans first", () => {
    expect(sortBySpan([climate, monthly, flight]).map((i) => i.id)).toEqual([flight.id, monthly.id, climate.id]);
  });
});
