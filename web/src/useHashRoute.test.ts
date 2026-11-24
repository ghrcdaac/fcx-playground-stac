import { describe, expect, it } from "vitest";

import { formatHash, parseHash } from "./useHashRoute";

describe("hash routes", () => {
  it("round-trips home, a dataset and a flight", () => {
    for (const route of [{}, { collectionId: "olympex-crs" }, { collectionId: "olympex-crs", itemId: "olympex-crs-20151203" }]) {
      expect(parseHash(formatHash(route))).toEqual({ collectionId: undefined, itemId: undefined, ...route });
    }
  });

  it("reads hashes with or without the leading slash, and empty ones", () => {
    expect(parseHash("#goesrplt-crs/goesrplt-crs-20170517")).toEqual({
      collectionId: "goesrplt-crs",
      itemId: "goesrplt-crs-20170517",
    });
    expect(parseHash("")).toEqual({ collectionId: undefined, itemId: undefined });
    expect(formatHash({})).toBe("#/");
  });

  it("encodes ids that contain URL-unsafe characters", () => {
    const route = { collectionId: "a b", itemId: "c/d" };
    expect(formatHash(route)).toBe("#/a%20b/c%2Fd");
    expect(parseHash(formatHash(route))).toEqual(route);
  });
});
