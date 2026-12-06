import { describe, expect, it } from "vitest";
import { classShares, parseProfile, slopeClassIndex, slopeRuns } from "./slopeClasses";

describe("slope classes", () => {
  it("classifies by absolute slope with exclusive upper bounds", () => {
    expect(slopeClassIndex(0)).toBe(0);
    expect(slopeClassIndex(-4.99)).toBe(0);
    expect(slopeClassIndex(5)).toBe(1);
    expect(slopeClassIndex(-19)).toBe(2);
    expect(slopeClassIndex(34.9)).toBe(3);
    expect(slopeClassIndex(80)).toBe(4);
  });

  it("groups consecutive intervals into runs sharing boundary samples", () => {
    expect(slopeRuns([1, 2, 12, 15, -3])).toEqual([
      { classIndex: 0, from: 0, to: 2 },
      { classIndex: 2, from: 2, to: 4 },
      { classIndex: 0, from: 4, to: 5 },
    ]);
    expect(slopeRuns([])).toEqual([]);
  });

  it("parses backend details and computes length shares", () => {
    const p = parseProfile({
      samples: [
        { d: 0, lon: 0, lat: 0, h: 0 },
        { d: 100, lon: 0, lat: 0, h: 1 },
        { d: 400, lon: 0, lat: 0, h: 121 },
      ],
      segment_slopes_percent: [1, 40],
      max_abs_slope_percent: 40,
      mean_abs_slope_percent: 20.5,
      length_m: 400,
      sample_step_m: 30,
      min_elevation_m: 0,
      max_elevation_m: 121,
    });
    const s = classShares(p);
    expect(s[0]).toBeCloseTo(0.25);
    expect(s[4]).toBeCloseTo(0.75);
    expect(() => parseProfile({ samples: [], segment_slopes_percent: [1] })).toThrow();
  });
});
