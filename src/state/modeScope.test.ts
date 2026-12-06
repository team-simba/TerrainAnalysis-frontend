import { describe, expect, it } from "vitest";
import type { Feature } from "../api/types";
import { inModeScope } from "./appStore";

const f = (id: string, role: string, properties: Record<string, unknown> = {}) => ({ id, role, properties }) as unknown as Feature;

const imported = f("imp", "reference");
const mine = f("mine", "annotation");
const practice = f("prac", "annotation", { tutorial: true });
const qObjA = f("qa", "reference", { question_object: true, exam_ref: "examA" });
const qObjB = f("qb", "reference", { question_object: true, exam_ref: "examB" });
const sketchA = f("sa", "annotation", { admin_sketch: "reference", exam_ref: "examA" });
const answer = f("ans", "student_answer", { attempt_id: "att" });
const all = [imported, mine, practice, qObjA, qObjB, sketchA, answer];
const shown = (mode: Parameters<typeof inModeScope>[1], admin?: Parameters<typeof inModeScope>[2]) =>
  all.filter((x) => inModeScope(x, mode, admin)).map((x) => x.id);

describe("which objects each mode shows", () => {
  it("free analysis: imported data and the user's own drawings – no exam material, no practice", () => {
    expect(shown("free")).toEqual(["imp", "mine"]);
  });
  it("tutorial: imported data and practice drawings only", () => {
    expect(shown("tutorial")).toEqual(["imp", "prac"]);
  });
  it("exam: no free / practice drawings, no instructor sketches", () => {
    expect(shown("exam")).toEqual(["imp", "qa", "qb", "ans"]); // each question narrows it further (examVisibleIds)
  });
  it("instructor: only the material of the exam being edited", () => {
    expect(shown("admin", null)).toEqual(["imp", "ans"]); // exam list: no exam's objects (answers: reviewed attempt only)
    expect(shown("admin", { token: "examA", ids: new Set() })).toEqual(["imp", "qa", "sa", "ans"]);
    expect(shown("admin", { token: null, ids: new Set(["qb"]) })).toEqual(["imp", "qb", "ans"]);
  });
  it("start screen: nothing", () => {
    expect(shown("home")).toEqual([]);
  });
});

describe("inModeScope – every mode opens on its own map", () => {
  const f = (role: string, properties: Record<string, unknown> = {}) => ({ id: "x", role, properties }) as unknown as Feature;
  const boundary = f("simulation_boundary");
  const imported = f("reference");
  const question = f("reference", { question_object: true });
  const sketch = f("annotation", { admin_sketch: "answer" });
  const answer = f("student_answer", { attempt_id: "a" });
  const free = f("annotation", { layer_id: "l" });
  const practice = f("annotation", { tutorial: true });

  it("free analysis shows no exam material and no practice drawings", () => {
    expect([boundary, imported, free].every((x) => inModeScope(x, "free"))).toBe(true);
    expect([question, sketch, answer, practice].some((x) => inModeScope(x, "free"))).toBe(false);
  });
  it("instructor mode shows exam material but not free-analysis drawings", () => {
    expect([boundary, imported, question, sketch, answer].every((x) => inModeScope(x, "admin"))).toBe(true);
    expect([free, practice].some((x) => inModeScope(x, "admin"))).toBe(false);
  });
  it("the fixed area's boundary (locked) is not drawn in any mode", () => {
    const fixed = f("simulation_boundary", { source: "fixed_area_seed" });
    expect((["free", "admin", "tutorial", "exam"] as const).some((m) => inModeScope(fixed, m))).toBe(false);
  });
  it("the tutorial shows only its practice drawings (plus the boundary and imported data)", () => {
    expect([boundary, imported, practice].every((x) => inModeScope(x, "tutorial"))).toBe(true);
    expect([free, question, sketch, answer].some((x) => inModeScope(x, "tutorial"))).toBe(false);
  });
});
