import { describe, expect, it } from "vitest";
import type { Feature, Layer } from "../api/types";
import { inVisibleLayer, layerOf, NO_LAYER } from "./layers";

const f = (layer_id?: string) => ({ id: "x", properties: layer_id ? { layer_id } : {} }) as unknown as Feature;
const L = (id: string) => ({ id, name: id }) as Layer;

describe("layer visibility", () => {
  it("hides objects of hidden layers only", () => {
    const layers = [L("a"), L("b")];
    expect(layerOf(f())).toBe(NO_LAYER);
    expect(inVisibleLayer(f("a"), new Set(), layers)).toBe(true);
    expect(inVisibleLayer(f("a"), new Set(["a"]), layers)).toBe(false);
    expect(inVisibleLayer(f("b"), new Set(["a"]), layers)).toBe(true);
    expect(inVisibleLayer(f(), new Set([NO_LAYER]), layers)).toBe(false);
  });
  it("treats an object of a deleted layer as having no layer", () => {
    expect(inVisibleLayer(f("gone"), new Set([NO_LAYER]), [L("a")])).toBe(false);
    expect(inVisibleLayer(f("gone"), new Set(["a"]), [L("a")])).toBe(true);
  });
});
