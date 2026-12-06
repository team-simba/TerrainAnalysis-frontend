import { describe, expect, it } from "vitest";
import { contourLevel, contours, syntheticField } from "./contours";

describe("decorative contours", () => {
  it("traces a circle of a radial field at the right radius", () => {
    const cone = (x: number, y: number) => 1 - Math.hypot(x - 0.5, y - 0.5);
    const { d, segments } = contourLevel(cone, 0.75, 100, 100, 50, 50); // radius 0.25 → 25 units
    expect(segments).toBeGreaterThan(40);
    const pts = [...d.matchAll(/[ML]([\d.]+) ([\d.]+)/g)].map((m) => Math.hypot(Number(m[1]) - 50, Number(m[2]) - 50));
    for (const r of pts) expect(Math.abs(r - 25)).toBeLessThan(0.6);
  });

  it("is deterministic and marks every 5th level as an index contour", () => {
    const a = contours(syntheticField, 160, 100, 40, 25, [0, 0.1, 0.2, 0.3, 0.4, 0.5]);
    const b = contours(syntheticField, 160, 100, 40, 25, [0, 0.1, 0.2, 0.3, 0.4, 0.5]);
    expect(a).toEqual(b);
    expect(a.map((l) => l.index)).toEqual([true, false, false, false, false, true]);
    expect(a.some((l) => l.d.length > 0)).toBe(true);
  });
});
