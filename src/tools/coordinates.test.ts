import { describe, expect, it } from "vitest";
import { formatDistance, parseLatLon, parsePair, parseUtm, utmLabel, utmZoneOf } from "./coordinates";
import { bboxContains, bboxIntersects, geographicTileBounds } from "../map/tiling";

describe("coordinate parsing", () => {
  it("parses lat, lon explicitly", () => {
    expect(parseLatLon("32.68, 35.12")).toEqual({ ok: true, lat: 32.68, lon: 35.12 });
    expect(parseLatLon("  32.68   35.12 ")).toEqual({ ok: true, lat: 32.68, lon: 35.12 });
  });
  it("rejects out of range and malformed input", () => {
    expect(parseLatLon("95, 35").ok).toBe(false);
    expect(parseLatLon("32, 190").ok).toBe(false);
    expect(parseLatLon("32").ok).toBe(false);
    expect(parseLatLon("a, b").ok).toBe(false);
    expect(parsePair("1, 2, 3").ok).toBe(false);
  });
  it("formats distances", () => {
    expect(formatDistance(12.345)).toBe("12.35 מ׳");
    expect(formatDistance(1234.6)).toBe("1.235 ק״מ");
  });
});

describe("geographic tiling", () => {
  it("matches Cesium GeographicTilingScheme level 0 (2x1)", () => {
    expect(geographicTileBounds(0, 0, 0)).toEqual([-180, -90, 0, 90]);
    expect(geographicTileBounds(0, 1, 0)).toEqual([0, -90, 180, 90]);
    expect(geographicTileBounds(1, 3, 1)).toEqual([90, -90, 180, 0]);
  });
  it("bbox helpers", () => {
    expect(bboxIntersects([0, 0, 1, 1], [0.5, 0.5, 2, 2])).toBe(true);
    expect(bboxIntersects([0, 0, 1, 1], [1.5, 1.5, 2, 2])).toBe(false);
    expect(bboxContains([0, 0, 1, 1], 0.5, 0.5)).toBe(true);
  });
});

describe("UTM entry (zone always explicit)", () => {
  it("parses the zone, its hemisphere and E/N", () => {
    const r = parseUtm("36N 712345 3612345", null);
    expect(r).toEqual({ ok: true, crs: "EPSG:32636", zone: { zone: 36, north: true }, e: 712345, n: 3612345 });
    const band = parseUtm("36R 712345, 3612345", null); // MGRS latitude band R = north
    expect(band.ok && band.crs).toBe("EPSG:32636");
    const south = parseUtm("33S 500000 6000000", null);
    expect(south.ok && south.crs).toBe("EPSG:32733");
  });
  it("uses the open area's zone when the zone is omitted, and rejects bad input", () => {
    const zone = utmZoneOf(35.0, 32.6);
    expect(utmLabel(zone)).toBe("36N");
    const r = parseUtm("712345 3612345", zone);
    expect(r.ok && r.crs).toBe("EPSG:32636");
    expect(parseUtm("712345 3612345", null).ok).toBe(false);
    expect(parseUtm("61N 500000 3600000", null).ok).toBe(false);
    expect(parseUtm("36N 5000 3600000", null).ok).toBe(false);
    expect(parseUtm("36N abc 3600000", null).ok).toBe(false);
  });
});
