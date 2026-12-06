import { describe, expect, it } from "vitest";
import { roundedRectField } from "./LiquidGlass";

describe("liquid glass lens geometry", () => {
  it("depth is positive inside, ~0 at the rim, normals point outward", () => {
    const c = roundedRectField(100, 50, 200, 100, 20);
    expect(c.d).toBeCloseTo(50, 5);
    const left = roundedRectField(1, 50, 200, 100, 20);
    expect(left.d).toBeCloseTo(1, 5);
    expect(left.nx).toBeCloseTo(-1, 5);
    const top = roundedRectField(100, 2, 200, 100, 20);
    expect(top.ny).toBeCloseTo(-1, 5);
    const corner = roundedRectField(5, 5, 200, 100, 20); // near the rounded corner
    expect(corner.nx).toBeLessThan(0);
    expect(corner.ny).toBeLessThan(0);
    expect(roundedRectField(-3, 50, 200, 100, 20).d).toBeLessThan(0); // outside
  });
});
