import { describe, expect, it } from "vitest";
import { parseWkt, partsToWkt, wktParts } from "./wkt";

describe("parseWkt", () => {
  it("parses shapely-formatted WKT", () => {
    expect(parseWkt("POINT (0.025 0.03)")).toEqual({ type: "Point", coordinates: [0.025, 0.03] });
    expect(parseWkt("LINESTRING (0 0, 1 1)")).toEqual({ type: "LineString", coordinates: [[0, 0], [1, 1]] });
    expect(parseWkt("POLYGON ((0 0, 1 0, 1 1, 0 0), (0.2 0.2, 0.3 0.2, 0.3 0.3, 0.2 0.2))")?.coordinates).toHaveLength(2);
  });
  it("returns null for unsupported or malformed input", () => {
    expect(parseWkt("MULTIPOINT ((0 0))")).toBeNull();
    expect(parseWkt("POINT (a b)")).toBeNull();
  });
});

describe("wktParts / partsToWkt (answers made of several objects)", () => {
  it("splits MULTI* into single parts and back", () => {
    expect(wktParts("MULTIPOINT ((1 2), (3 4))")).toEqual([
      { type: "Point", coordinates: [1, 2] },
      { type: "Point", coordinates: [3, 4] },
    ]);
    expect(wktParts("MULTIPOINT(1 2, 3 4)")).toHaveLength(2);
    const lines = wktParts("MULTILINESTRING ((0 0, 1 1), (2 2, 3 3))");
    expect(lines.map((g) => g.type)).toEqual(["LineString", "LineString"]);
    const polys = wktParts("MULTIPOLYGON (((0 0, 1 0, 1 1, 0 0)), ((2 2, 3 2, 3 3, 2 2)))");
    expect(polys).toHaveLength(2);
    expect(partsToWkt(polys)).toBe("MULTIPOLYGON(((0 0, 1 0, 1 1, 0 0)), ((2 2, 3 2, 3 3, 2 2)))");
    expect(partsToWkt(lines.slice(0, 1))).toBe("LINESTRING(0 0, 1 1)");
    expect(partsToWkt(wktParts("POINT(5 6)"))).toBe("POINT(5 6)");
    expect(partsToWkt([])).toBeNull();
  });
});

describe("mixed answers (GEOMETRYCOLLECTION)", () => {
  it("round-trips parts of different kinds", () => {
    const w = "GEOMETRYCOLLECTION (POINT (1 2), LINESTRING (0 0, 1 1), POLYGON ((0 0, 1 0, 1 1, 0 0)))";
    const parts = wktParts(w);
    expect(parts.map((p) => p.type)).toEqual(["Point", "LineString", "Polygon"]);
    expect(partsToWkt(parts)).toBe("GEOMETRYCOLLECTION(POINT(1 2), LINESTRING(0 0, 1 1), POLYGON((0 0, 1 0, 1 1, 0 0)))");
  });
});
