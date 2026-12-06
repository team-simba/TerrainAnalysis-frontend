import { beforeEach, describe, expect, it } from "vitest";
import type { Feature, GeoJsonGeometry, Position } from "../../api/types";
import { DrawingEngine, type CreateInput, type PatchInput, type Persistence } from "./DrawingEngine";
import { ringSelfIntersects, toWkt, validateDraft } from "./geometry";

/** In-memory backend: parses the tiny WKT subset the engine emits. */
function parseWkt(wkt: string): GeoJsonGeometry {
  const nums = (s: string): Position[] => s.split(",").map((p) => p.trim().split(/\s+/).map(Number) as Position);
  if (wkt.startsWith("POINT")) return { type: "Point", coordinates: nums(wkt.slice(6, -1))[0] };
  if (wkt.startsWith("LINESTRING")) return { type: "LineString", coordinates: nums(wkt.slice(11, -1)) };
  return { type: "Polygon", coordinates: [nums(wkt.slice(9, -2))] };
}

class FakePersistence implements Persistence {
  db = new Map<string, Feature>();
  calls: string[] = [];
  failNext = false;
  async create(i: CreateInput): Promise<Feature> {
    this.calls.push(`create:${i.id}`);
    if (this.failNext) {
      this.failNext = false;
      throw new Error("boom");
    }
    if (this.db.has(i.id)) throw new Error("id exists");
    const g = parseWkt(i.wkt);
    const f = {
      id: i.id,
      role: i.role,
      label: i.label,
      geometry_type: g.type,
      original_wkt: i.wkt,
      source_crs: "EPSG:4326",
      geometry_wkt: i.wkt,
      geometry_geojson: g,
      validity: "VALID",
      validation_messages: [],
      containment: "UNKNOWN",
      parent_feature_id: i.parent_feature_id,
      simulation_area_id: i.simulation_area_id,
      dataset_id: null,
      import_batch_id: i.restore?.import_batch_id ?? null,
      source_sheet: i.restore?.source_sheet ?? null,
      source_row: i.restore?.source_row ?? null,
      properties: i.properties,
      revision: 1,
      created_at: "",
      updated_at: "",
    } as Feature;
    this.db.set(f.id, f);
    return f;
  }
  async update(id: string, p: PatchInput): Promise<Feature> {
    this.calls.push(`update:${id}`);
    const f = this.db.get(id)!;
    const next = { ...f, revision: f.revision + 1 };
    if (p.label) next.label = p.label;
    if (p.properties) next.properties = p.properties;
    if (p.wkt) {
      next.geometry_wkt = p.wkt;
      next.geometry_geojson = parseWkt(p.wkt);
    }
    this.db.set(id, next);
    return next;
  }
  async remove(id: string): Promise<void> {
    this.calls.push(`remove:${id}`);
    const drop = (x: string) => {
      for (const c of [...this.db.values()].filter((c) => c.parent_feature_id === x)) drop(c.id);
      this.db.delete(x);
    };
    if (!this.db.has(id)) throw new Error("not found");
    drop(id);
  }
}

let db: FakePersistence;
let features: Map<string, Feature>;
let engine: DrawingEngine;

beforeEach(() => {
  db = new FakePersistence();
  features = new Map();
  engine = new DrawingEngine(db, {
    onUpsert: (f) => features.set(f.id, f),
    onRemove: (id) => features.delete(id),
    getFeatures: () => [...features.values()],
  });
});

describe("geometry helpers", () => {
  it("emits full-precision WKT and closes polygons", () => {
    const v: Position[] = [
      [0.0212345678901234, 0.0298765432109876],
      [0.1, 0.2],
      [0.3, 0.1],
    ];
    expect(toWkt("LineString", v)).toBe("LINESTRING(0.0212345678901234 0.0298765432109876, 0.1 0.2, 0.3 0.1)");
    expect(toWkt("Polygon", v)).toBe("POLYGON((0.0212345678901234 0.0298765432109876, 0.1 0.2, 0.3 0.1, 0.0212345678901234 0.0298765432109876))");
  });
  it("detects self-intersecting polygons and allows them", () => {
    const bowtie: Position[] = [
      [0, 0],
      [1, 1],
      [1, 0],
      [0, 1],
    ];
    expect(ringSelfIntersects(bowtie)).toBe(true);
    expect(validateDraft("Polygon", bowtie)).toBeNull(); // allowed (D-043), kept as drawn
    expect(validateDraft("Polygon", [[0, 0], [1, 0], [1, 1]])).toBeNull();
    expect(validateDraft("Polygon", [[0, 0], [1, 0]])).not.toBeNull();
    expect(validateDraft("LineString", [[0, 0], [0, 0]])).not.toBeNull();
  });
});

describe("DrawingEngine", () => {
  it("places points immediately with stable ids and undo/redo", async () => {
    engine.activate("Point");
    const p = await engine.addVertex([0.5, 0.25]);
    expect(p).not.toBeNull();
    expect(features.get(p!.id)!.geometry_geojson).toEqual({ type: "Point", coordinates: [0.5, 0.25] });
    await engine.undo();
    expect(features.has(p!.id)).toBe(false);
    expect(engine.state.canRedo).toBe(true);
    await engine.redo();
    expect(features.get(p!.id)!.id).toBe(p!.id); // same id restored
  });

  it("draws a line with a dynamic number of vertices; undo while drawing removes a vertex", async () => {
    engine.activate("LineString");
    for (let i = 0; i < 25; i++) await engine.addVertex([i * 0.001, (i % 2) * 0.001]);
    expect(engine.state.vertices).toHaveLength(25);
    await engine.undo();
    expect(engine.state.vertices).toHaveLength(24);
    const f = await engine.finish();
    expect(f!.geometry_geojson!.type).toBe("LineString");
    expect((f!.geometry_geojson as { coordinates: Position[] }).coordinates).toHaveLength(24);
    expect(engine.state.vertices).toHaveLength(0);
    expect(engine.state.mode).toBe("drawing"); // tool stays active
  });

  it("double-click finish drops the duplicate vertex", async () => {
    engine.activate("LineString");
    await engine.addVertex([0, 0]);
    await engine.addVertex([1, 1]);
    await engine.addVertex([1, 1]); // second click of the double-click
    const f = await engine.finish({ dropLast: true });
    expect((f!.geometry_geojson as { coordinates: Position[] }).coordinates).toEqual([
      [0, 0],
      [1, 1],
    ]);
  });

  it("saves a self-intersecting polygon as drawn (D-043)", async () => {
    engine.activate("Polygon");
    for (const v of [[0, 0], [1, 1], [1, 0], [0, 1]] as Position[]) await engine.addVertex(v);
    const f = await engine.finish();
    expect(f).not.toBeNull();
    expect(engine.state.draftError).toBeNull();
    expect(f!.geometry_wkt).toBe("POLYGON((0 0, 1 1, 1 0, 0 1, 0 0))");
  });

  it("edits vertices (move/insert/remove) as one undoable command", async () => {
    engine.activate("Polygon");
    for (const v of [[0, 0], [1, 0], [1, 1]] as Position[]) await engine.addVertex(v);
    const f = (await engine.finish())!;
    engine.deactivate();
    expect(engine.beginEdit(features.get(f.id)!)).toBe(true);
    engine.moveVertex(2, [2, 2]);
    engine.insertVertex(2, [0.5, 1.5]); // after index 2
    engine.removeVertex(0);
    expect(engine.state.vertices).toEqual([
      [1, 0],
      [2, 2],
      [0.5, 1.5],
    ]);
    await engine.commitEdit();
    expect(features.get(f.id)!.geometry_wkt).toBe("POLYGON((1 0, 2 2, 0.5 1.5, 1 0))");
    await engine.undo();
    expect(features.get(f.id)!.geometry_wkt).toBe("POLYGON((0 0, 1 0, 1 1, 0 0))");
    await engine.redo();
    expect(features.get(f.id)!.geometry_wkt).toBe("POLYGON((1 0, 2 2, 0.5 1.5, 1 0))");
  });

  it("enforces minimum vertex counts while editing", async () => {
    engine.activate("LineString");
    await engine.addVertex([0, 0]);
    await engine.addVertex([1, 0]);
    const f = (await engine.finish())!;
    engine.beginEdit(features.get(f.id)!);
    engine.removeVertex(0);
    expect(engine.state.vertices).toHaveLength(2);
    expect(engine.state.draftError).toMatch(/לפחות 2/);
  });

  it("imported features and the boundary can be edited and deleted; undo restores provenance", async () => {
    const ref = await db.create({
      id: "r".repeat(32), role: "reference", label: "r", wkt: "POINT(0 0)", simulation_area_id: null,
      parent_feature_id: null, properties: {},
      restore: { original_wkt: "POINT(0 0)", source_crs: "EPSG:4326", import_batch_id: "b1", source_sheet: "s", source_row: 7 },
    });
    features.set(ref.id, ref);
    expect(engine.canEdit(ref)).toBe(true);
    expect(await engine.remove(ref)).toBe(true);
    expect(db.db.has(ref.id)).toBe(false);
    await engine.undo();
    const back = db.db.get(ref.id)!;
    expect([back.import_batch_id, back.source_sheet, back.source_row]).toEqual(["b1", "s", 7]);

    const boundary = await db.create({
      id: "b".repeat(32), role: "simulation_boundary", label: "תיחום", wkt: "POLYGON((0 0,1 0,1 1,0 0))",
      simulation_area_id: null, parent_feature_id: null, properties: {},
    });
    expect(engine.canEdit(boundary)).toBe(true);
    expect(engine.canEdit({ ...boundary, properties: { locked: true } })).toBe(false);
  });

  it("delete of a line restores its line points with the same ids on undo", async () => {
    engine.activate("LineString");
    await engine.addVertex([0, 0]);
    await engine.addVertex([1, 0]);
    const line = (await engine.finish())!;
    engine.activate("LinePoint");
    engine.setLineTarget(line.id);
    const lp1 = (await engine.addVertex([0.25, 0]))!;
    const lp2 = (await engine.addVertex([0.75, 0]))!;
    expect(lp1.parent_feature_id).toBe(line.id);
    expect(lp1.properties.kind).toBe("line_point");
    expect(await engine.remove(features.get(line.id)!)).toBe(true);
    expect([...features.keys()]).toEqual([]);
    await engine.undo();
    expect(new Set(features.keys())).toEqual(new Set([line.id, lp1.id, lp2.id]));
    expect(features.get(lp2.id)!.parent_feature_id).toBe(line.id);
  });

  it("a line moves to another layer with its points; a line point never moves alone", async () => {
    engine.activate("LineString");
    await engine.addVertex([0, 0]);
    await engine.addVertex([1, 0]);
    const line = (await engine.finish())!;
    engine.activate("LinePoint");
    engine.setLineTarget(line.id);
    const lp = (await engine.addVertex([0.5, 0]))!;
    engine.deactivate();
    await engine.setLayer(features.get(line.id)!, "L2", "ב");
    expect(features.get(line.id)!.properties.layer_id).toBe("L2");
    expect(features.get(lp.id)!.properties.layer_id).toBe("L2");
    await engine.undo(); // one command: both back
    expect(features.get(lp.id)!.properties.layer_id).toBeUndefined();
    expect(await engine.setLayerMany([features.get(lp.id)!], "L3", "ג")).toBe(false);
    expect(features.get(lp.id)!.properties.layer_id).toBeUndefined();
  });

  it("line point tool requires a target line", async () => {
    engine.activate("LinePoint");
    expect(await engine.addVertex([0, 0])).toBeNull();
    expect(engine.state.draftError).toMatch(/קו/);
  });

  it("failed save is reported and not pushed on the undo stack", async () => {
    engine.activate("Point");
    db.failNext = true;
    expect(await engine.addVertex([0, 0])).toBeNull();
    expect(engine.state.saveStatus).toBe("error");
    expect(engine.state.lastError).toBe("boom");
    expect(engine.state.canUndo).toBe(false);
  });

  it("rapid consecutive placements are queued, never dropped", async () => {
    engine.activate("Point");
    const results = await Promise.all([engine.addVertex([0, 0]), engine.addVertex([1, 1]), engine.addVertex([2, 2])]);
    expect(results.every(Boolean)).toBe(true);
    expect(features.size).toBe(3);
    await Promise.all([engine.undo(), engine.undo()]);
    expect(features.size).toBe(1);
  });

  it("rename is undoable", async () => {
    engine.activate("Point");
    const p = (await engine.addVertex([0, 0]))!;
    await engine.rename(features.get(p.id)!, "מגדל");
    expect(features.get(p.id)!.label).toBe("מגדל");
    await engine.undo();
    expect(features.get(p.id)!.label).toBe(p.label);
  });
});

describe("several objects at once", () => {
  async function three() {
    const out: Feature[] = [];
    for (const p of [[0, 0], [1, 1], [2, 2]] as Position[]) {
      engine.activate("Point");
      await engine.addVertex(p);
    }
    engine.deactivate();
    out.push(...features.values());
    return out;
  }

  it("deletes several objects as one undoable command", async () => {
    const fs = await three();
    expect(await engine.removeMany(fs.slice(0, 2))).toBe(true);
    expect(features.size).toBe(1);
    await engine.undo();
    expect([...features.keys()].sort()).toEqual(fs.map((f) => f.id).sort()); // same ids back
    await engine.redo();
    expect(features.size).toBe(1);
  });

  it("moves several objects to a layer as one undoable command", async () => {
    const fs = await three();
    expect(await engine.setLayerMany(fs, "L1", "דרכים")).toBe(true);
    expect([...features.values()].every((f) => f.properties.layer_id === "L1")).toBe(true);
    await engine.undo();
    expect([...features.values()].some((f) => f.properties.layer_id === "L1")).toBe(false);
  });
});
