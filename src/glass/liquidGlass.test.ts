import { describe, expect, it } from "vitest";
import { isSoftwareRenderer, lensParams, stripLens } from "./liquidGlass";

describe("liquid glass engine", () => {
  it("keeps the stylesheet material and drops only the shared lens", () => {
    expect(stripLens('url("#lg-lens-card") blur(18px) saturate(1.7) brightness(0.88)')).toBe("blur(18px) saturate(1.7) brightness(0.88)");
    expect(stripLens("blur(3px)")).toBe("blur(3px)");
  });

  it("scales the refracting rim with the element and honours CSS overrides", () => {
    expect(lensParams(40, 40, null, null)).toEqual({ bezel: 10, strength: 14 });
    expect(lensParams(380, 900, null, null)).toEqual({ bezel: 48, strength: 60 });
    const mid = lensParams(200, 120, null, null);
    expect(mid).toEqual({ bezel: 31, strength: 42 });
    expect(lensParams(200, 120, 12, 30)).toEqual({ bezel: 12, strength: 30 });
  });

  it("switches refraction off on software renderers", () => {
    expect(isSoftwareRenderer("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)")).toBe(true);
    expect(isSoftwareRenderer("ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)")).toBe(true);
    expect(isSoftwareRenderer("ANGLE (Intel, Intel(R) Graphics (0x0000A7AA) Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe(false);
  });
});
