import { describe, expect, it } from "vitest";
import type { Question } from "../exercises/types";
import { configOf, examProblems, exerciseIn, gradingOf, metricText, newExam, newPointQuestion, newQuestion, questionDraft, questionProblems, withReferencePart } from "./examDraft";

describe("exam draft", () => {
  it("never invents an accuracy: a geometry question without one cannot be saved", () => {
    const q = newQuestion("draw_polygon", []);
    q.title = "t";
    q.prompt = "p";
    q.referenceWkt = "POLYGON((0 0,1 0,1 1,0 0))";
    expect(questionProblems(q)).toContain("יש להגדיר את הדיוק הנדרש לתשובה נכונה");
    q.tolerance = "120";
    expect(questionProblems(q)).toContain("אחוז החפיפה חייב להיות עד 100");
    q.tolerance = "80";
    expect(questionProblems(q)).toEqual([]);
    expect(gradingOf(q)).toEqual({ reference_wkt: q.referenceWkt, min_iou: 0.8 });
  });

  it("lines: accuracy = the allowed mean deviation", () => {
    const q = newQuestion("draw_line", []);
    Object.assign(q, { title: "t", prompt: "p", referenceWkt: "LINESTRING(0 0, 1 1)", tolerance: "15" });
    expect(questionProblems(q)).toEqual([]);
    expect(gradingOf(q)).toEqual({ reference_wkt: q.referenceWkt, max_deviation_m: 15 });
  });

  it("maps point questions to accepted_point and back; every question is worth the same", () => {
    const q = newQuestion("point_on_line", []);
    Object.assign(q, { title: "t", prompt: "p", referenceWkt: "POINT(35.1 32.6)", tolerance: "10", lineFeatureId: "L" });
    expect(questionProblems(q)).toEqual([]);
    const payload = exerciseIn({ ...newExam("A"), name: "מבחן", questions: [q] });
    expect(payload.questions[0]).toMatchObject({
      key: "q1",
      type: "point_on_line",
      points: 1,
      line_feature_id: "L",
      grading: { accepted_point: { lon: 35.1, lat: 32.6 }, tolerance_m: 10 },
    });
    const back = questionDraft({
      id: "x", key: "q1", position: 0, type: "point_on_line", title: "t", prompt: "p", instructions: "", points: 1,
      config: { options: [], point_feature_ids: [], line_feature_id: "L", line_point_ids: [], allow_student_line_points: false, max_student_line_points: null, unit: null, measurement_kind: null, target: null },
      grading: payload.questions[0].grading,
    } as Question);
    expect([back.referenceWkt, back.tolerance, back.lineFeatureId]).toEqual(["POINT(35.1 32.6)", "10", "L"]);
  });

  it("multiple choice needs a marked correct answer", () => {
    const q = newQuestion("dropdown", []);
    Object.assign(q, { title: "t", prompt: "p" });
    q.options[0].label = "א";
    q.options[1].label = "ב";
    expect(questionProblems(q)).toContain("יש לסמן את התשובה הנכונה");
    q.correctOptionIds = [q.options[1].id];
    expect(questionProblems(q)).toEqual([]);
  });

  it("reports exam-level problems with question numbers", () => {
    const d = newExam("A");
    d.questions.push(newQuestion("open_text", []));
    expect(examProblems(d)).toEqual(["חסר שם למבחן", "שאלה 1: חסרה כותרת", "שאלה 1: חסר נוסח שאלה"]);
  });

  it("formats closeness metrics", () => {
    expect(metricText({ metric: "iou", metric_value: 0.734 })).toBe("חפיפה 73.4%");
    expect(metricText({ metric: "mean_deviation_m", metric_value: 12.34 })).toBe("סטייה ממוצעת 12.3 מ'");
    expect(metricText({ distance_m: 5 })).toBe("מרחק 5.0 מ'");
  });
});

describe("new question features", () => {
  it("mixed answer: reference collection + per-kind thresholds", () => {
    let q = newQuestion("draw_mixed", []);
    q = { ...q, title: "t", prompt: "p" };
    q = { ...q, referenceWkt: withReferencePart(q, "POINT(1 2)") };
    q = { ...q, referenceWkt: withReferencePart(q, "POLYGON((0 0, 1 0, 1 1, 0 0))") };
    expect(q.referenceWkt).toMatch(/^GEOMETRYCOLLECTION/);
    expect(questionProblems(q).join()).toMatch(/נקודות/);
    q = { ...q, mixed: { ...q.mixed, points: "10", polys: "80" } };
    expect(questionProblems(q)).toEqual([]);
    expect(gradingOf(q)).toMatchObject({ points_tolerance_m: 10, polygons_min_iou: 0.8 });
  });

  it("a question per point on the line", () => {
    let q = newQuestion("line_point_questions", []);
    q = { ...q, title: "t", prompt: "p", lineFeatureId: "L", pointQuestions: [newPointQuestion("P1")] };
    expect(questionProblems(q).length).toBeGreaterThan(0);
    const pq = q.pointQuestions[0];
    q = {
      ...q,
      pointQuestions: [{ ...pq, prompt: "?", options: pq.options.map((o, k) => ({ ...o, label: `x${k}` })), correct: pq.options[1].id }],
      givenFeatureIds: ["G1"],
    };
    expect(questionProblems(q)).toEqual([]);
    expect(configOf(q)).toMatchObject({ line_feature_id: "L", given_feature_ids: ["G1"], point_questions: [{ point_id: "P1", prompt: "?" }] });
    expect(gradingOf(q)).toEqual({ correct: { P1: pq.options[1].id }, scoring: "per_point" });
  });
});
