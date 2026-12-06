/**
 * Exam editor model (pure, no React / no network): an editable draft of an exam and its questions, the
 * mapping to the backend exercise definition (questions + grading), the reverse mapping for editing an
 * existing exam, and client-side completeness checks. Thresholds are never defaulted – the author sets them.
 */
import type { Exercise, ExerciseVersion, Question, QuestionType } from "../exercises/types";
import { partsToWkt, wktParts } from "../map/wkt";

export type Scoring = "graded" | "pass_fail";

export interface OptionDraft {
  id: string;
  label: string;
}

export interface QuestionDraft {
  key: string;
  type: QuestionType;
  title: string;
  prompt: string;
  instructions: string;
  points: string;
  // multiple choice / classification
  options: OptionDraft[];
  correctOptionIds: string[];
  // open question
  openMode: "manual" | "normalized";
  accepted: string;
  /** objects of the area shown with the question (the question asks about them) */
  givenFeatureIds: string[];
  /** line_point_questions: a question with its own options on each point of the line */
  pointQuestions: PointQuestionDraft[];
  /** draw_mixed: closeness thresholds per kind (graded) – metres for points / lines, % IoU for polygons */
  /** draw_mixed: required accuracy per kind – metres for points / lines, % overlap for polygons */
  mixed: { points: string; lines: string; polys: string };
  // geometry answers
  /** the answer consists of several points / lines / polygons (reference = MULTI* WKT) */
  multiple: boolean;
  referenceWkt: string | null;
  referenceSource: string;
  scoring: Scoring;
  /** graded: full-points threshold (m, or IoU in % for polygons) */
  full: string;
  /** graded: zero-points threshold (m, or IoU in %) */
  zero: string;
  /** pass/fail: tolerance (m for points, IoU % for polygons) */
  tolerance: string;
  /** pass/fail lines: corridor width (m) and minimal coverage (%) */
  bufferM: string;
  minCoverage: string;
  // objects the question refers to
  lineFeatureId: string | null;
  pointFeatureIds: string[];
  linePointIds: string[];
  classifyCorrect: Record<string, string>;
  classifyScoring: "all_or_nothing" | "per_point";
  // numeric
  unit: "m" | "percent" | "degrees";
  correctValue: string;
  toleranceAbs: string;
}

export interface PointQuestionDraft {
  pointId: string;
  prompt: string;
  options: OptionDraft[];
  correct: string;
}

export interface ExamDraft {
  id: string | null;
  name: string;
  description: string;
  areaId: string;
  status: "DRAFT" | "PUBLISHED";
  resultsPolicy: "immediate" | "after_release";
  /** trainees may use the measuring tool */
  allowMeasure: boolean;
  questions: QuestionDraft[];
}

export const GEOMETRY_TYPES: QuestionType[] = ["select_point", "point_on_line", "draw_line", "draw_polygon"];
export const isGeometryType = (t: QuestionType) => GEOMETRY_TYPES.includes(t);

/** Geometry type the reference answer must have. */
export const REFERENCE_GEOMETRY: Partial<Record<QuestionType, "Point" | "LineString" | "Polygon">> = {
  select_point: "Point",
  point_on_line: "Point",
  draw_line: "LineString",
  draw_polygon: "Polygon",
};

/** Units of the closeness thresholds shown to the author. */
export function thresholdUnit(t: QuestionType): { label: string; higherIsBetter: boolean; metric: string } {
  if (t === "draw_polygon") return { label: "% חפיפה (IoU)", higherIsBetter: true, metric: "חפיפה בין השטחים" };
  if (t === "draw_line") return { label: "מטר (סטייה ממוצעת)", higherIsBetter: false, metric: "סטייה ממוצעת בין הקווים" };
  return { label: "מטר (מרחק)", higherIsBetter: false, metric: "מרחק מהנקודה הצפויה" };
}

export function nextKey(existing: { key: string }[]): string {
  const used = new Set(existing.map((q) => q.key));
  for (let i = existing.length + 1; ; i++) if (!used.has(`q${i}`)) return `q${i}`;
}

let optSeq = 0;
export const newOptionId = () => `o${Date.now().toString(36)}${(optSeq++).toString(36)}`;

export function newQuestion(type: QuestionType, existing: { key: string }[]): QuestionDraft {
  const twoOptions = type === "dropdown" || type === "classify_points" || type === "classify_line_points";
  return {
    key: nextKey(existing),
    type,
    title: "",
    prompt: "",
    instructions: "",
    points: "1",
    options: twoOptions ? [{ id: newOptionId(), label: "" }, { id: newOptionId(), label: "" }] : [],
    correctOptionIds: [],
    openMode: "manual",
    accepted: "",
    multiple: false,
    givenFeatureIds: [],
    pointQuestions: [],
    mixed: { points: "", lines: "", polys: "" },
    referenceWkt: null,
    referenceSource: "",
    scoring: "pass_fail",
    full: "",
    zero: "",
    tolerance: "",
    bufferM: "",
    minCoverage: "",
    lineFeatureId: null,
    pointFeatureIds: [],
    linePointIds: [],
    classifyCorrect: {},
    classifyScoring: "per_point",
    unit: "m",
    correctValue: "",
    toleranceAbs: "",
  };
}

export function newExam(areaId: string): ExamDraft {
  return { id: null, name: "", description: "", areaId, status: "DRAFT", resultsPolicy: "after_release", allowMeasure: true, questions: [] };
}

const num = (s: string): number | null => {
  if (s.trim() === "") return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};

/** Question types whose answer may consist of several objects. */
export const MULTI_TYPES: QuestionType[] = ["select_point", "draw_line", "draw_polygon", "point_on_line"];

const MIXED_KINDS = [
  { kind: "Point", field: "points", label: "נקודות", text: "נכונה אם המרחק מהמיקום הצפוי עד", unit: "מטר" },
  { kind: "LineString", field: "lines", label: "קווים", text: "נכון אם הסטייה הממוצעת מהקו הצפוי עד", unit: "מטר" },
  { kind: "Polygon", field: "polys", label: "פוליגונים", text: "נכון אם החפיפה עם השטח הצפוי לפחות", unit: "%" },
] as const;
export { MIXED_KINDS };

export function newPointQuestion(pointId: string): PointQuestionDraft {
  return { pointId, prompt: "", options: [{ id: newOptionId(), label: "" }, { id: newOptionId(), label: "" }], correct: "" };
}

/** Add one drawn / chosen part to the expected answer (several objects → MULTI* WKT). */
export function withReferencePart(q: QuestionDraft, wkt: string): string {
  if (!(q.multiple || q.type === "draw_mixed") || !q.referenceWkt) return wkt;
  return partsToWkt([...wktParts(q.referenceWkt), ...wktParts(wkt)]) ?? wkt;
}

export function referencePartCount(q: QuestionDraft): number {
  return q.referenceWkt ? wktParts(q.referenceWkt).length : 0;
}

function pointOf(wkt: string | null): { lon: number; lat: number } | null {
  const m = wkt?.match(/^\s*POINT\s*Z?\s*\(\s*([-\d.eE+]+)\s+([-\d.eE+]+)/i);
  return m ? { lon: Number(m[1]), lat: Number(m[2]) } : null;
}

/** Problems that block saving (Hebrew, one per line). */
export function questionProblems(q: QuestionDraft): string[] {
  const p: string[] = [];
  if (!q.title.trim()) p.push("חסרה כותרת");
  if (!q.prompt.trim()) p.push("חסר נוסח שאלה");
  if (q.type === "dropdown") {
    if (q.options.length < 2 || q.options.some((o) => !o.label.trim())) p.push("נדרשות לפחות שתי תשובות עם טקסט");
    if (!q.correctOptionIds.length) p.push("יש לסמן את התשובה הנכונה");
  }
  if (q.type === "open_text" && q.openMode === "normalized" && !q.accepted.split("\n").some((l) => l.trim()))
    p.push("יש להזין לפחות תשובה מקובלת אחת (או לבחור בדיקה ידנית)");
  if (isGeometryType(q.type)) {
    if (!q.referenceWkt) p.push("חסרה תשובה צפויה (מאקסל, משרטוט או מאובייקט קיים)");
    if (q.type === "point_on_line" && !q.lineFeatureId) p.push("יש לבחור את הקו");
    const t = num(q.tolerance);
    if (t === null || !(t > 0)) p.push("יש להגדיר את הדיוק הנדרש לתשובה נכונה");
    else if (q.type === "draw_polygon" && t > 100) p.push("אחוז החפיפה חייב להיות עד 100");
  }
  if (q.type === "classify_points" || q.type === "classify_line_points") {
    if (q.options.length < 2 || q.options.some((o) => !o.label.trim())) p.push("נדרשות לפחות שתי קטגוריות עם שם");
    const ids = q.type === "classify_points" ? q.pointFeatureIds : q.linePointIds;
    if (q.type === "classify_line_points" && !q.lineFeatureId) p.push("יש לבחור קו");
    if (!ids.length) p.push("יש לבחור נקודות לסיווג");
    if (ids.some((id) => !q.classifyCorrect[id])) p.push("יש לקבוע סיווג נכון לכל נקודה");
  }
  if (q.type === "draw_mixed") {
    if (!q.referenceWkt) p.push("חסרה תשובה צפויה (שרטוט, אובייקט קיים או Excel)");
    const kinds = new Set(q.referenceWkt ? wktParts(q.referenceWkt).map((g) => g.type) : []);
    for (const k of MIXED_KINDS) {
      if (!kinds.has(k.kind)) continue;
      const v = num(q.mixed[k.field]);
      if (v === null || !(v > 0)) p.push(`יש להגדיר את הדיוק הנדרש ל${k.label}`);
      else if (k.kind === "Polygon" && v > 100) p.push("אחוז החפיפה חייב להיות עד 100");
    }
  }
  if (q.type === "line_point_questions") {
    if (!q.lineFeatureId) p.push("יש לבחור קו");
    if (!q.pointQuestions.length) p.push("יש להוסיף לפחות נקודה אחת על הקו עם שאלה");
    q.pointQuestions.forEach((pq, k) => {
      if (!pq.prompt.trim()) p.push(`נקודה ${k + 1}: חסר נוסח שאלה`);
      if (pq.options.length < 2 || pq.options.some((o) => !o.label.trim())) p.push(`נקודה ${k + 1}: נדרשות לפחות שתי תשובות עם טקסט`);
      if (!pq.correct) p.push(`נקודה ${k + 1}: יש לסמן את התשובה הנכונה`);
    });
  }
  if (q.type === "numeric_measurement") {
    if (num(q.correctValue) === null) p.push("חסר ערך נכון");
    if (!(num(q.toleranceAbs)! >= 0) || q.toleranceAbs.trim() === "") p.push("חסרה סבילות");
  }
  return p;
}

export function examProblems(d: ExamDraft): string[] {
  const p: string[] = [];
  if (!d.name.trim()) p.push("חסר שם למבחן");
  if (!d.questions.length) p.push("אין שאלות במבחן");
  d.questions.forEach((q, i) => questionProblems(q).forEach((m) => p.push(`שאלה ${i + 1}: ${m}`)));
  return p;
}

/** Grading definition for the backend (assumes questionProblems(q) is empty). */
export function gradingOf(q: QuestionDraft): Record<string, unknown> {
  const n = (s: string) => Number(s);
  switch (q.type) {
    case "dropdown":
      return { correct_option_ids: q.correctOptionIds };
    case "open_text":
      return q.openMode === "manual"
        ? { mode: "manual" }
        : { mode: "normalized", accepted: q.accepted.split("\n").map((l) => l.trim()).filter(Boolean) };
    case "select_point":
    case "point_on_line": {
      const pts = q.referenceWkt ? wktParts(q.referenceWkt) : [];
      const ref =
        q.multiple
          ? { accepted_points: pts.map((g) => (g.type === "Point" ? { lon: g.coordinates[0], lat: g.coordinates[1] } : null)) }
          : { accepted_point: pointOf(q.referenceWkt) };
      return { ...ref, tolerance_m: n(q.tolerance) };
    }
    case "draw_line":
      return { reference_wkt: q.referenceWkt, max_deviation_m: n(q.tolerance) };
    case "draw_polygon":
      return { reference_wkt: q.referenceWkt, min_iou: n(q.tolerance) / 100 };
    case "classify_points":
    case "classify_line_points": {
      const ids = q.type === "classify_points" ? q.pointFeatureIds : q.linePointIds;
      return { correct: Object.fromEntries(ids.map((id) => [id, q.classifyCorrect[id]])), scoring: "per_point" };
    }
    case "numeric_measurement":
      return { correct_value: n(q.correctValue), tolerance_abs: n(q.toleranceAbs) };
    case "draw_mixed": {
      const g: Record<string, unknown> = { reference_wkt: q.referenceWkt };
      const m = q.mixed;
      if (m.points.trim()) g.points_tolerance_m = n(m.points);
      if (m.lines.trim()) g.lines_max_deviation_m = n(m.lines);
      if (m.polys.trim()) g.polygons_min_iou = n(m.polys) / 100;
      return g;
    }
    case "line_point_questions":
      return { correct: Object.fromEntries(q.pointQuestions.map((p) => [p.pointId, p.correct])), scoring: "per_point" };
  }
}

export function configOf(q: QuestionDraft): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  if (q.type === "dropdown" || q.type === "classify_points" || q.type === "classify_line_points")
    c.options = q.options.map((o) => ({ id: o.id, label: o.label.trim() }));
  if (q.type === "point_on_line" || q.type === "classify_line_points") c.line_feature_id = q.lineFeatureId;
  if (q.type === "classify_points") c.point_feature_ids = q.pointFeatureIds;
  if (q.type === "classify_line_points") c.line_point_ids = q.linePointIds;
  if (q.type === "numeric_measurement") c.unit = q.unit;
  if (MULTI_TYPES.includes(q.type) && q.multiple) c.multiple = true;
  if (q.givenFeatureIds.length) c.given_feature_ids = q.givenFeatureIds;
  if (q.type === "line_point_questions") {
    c.line_feature_id = q.lineFeatureId;
    c.point_questions = q.pointQuestions.map((p) => ({
      point_id: p.pointId,
      prompt: p.prompt.trim(),
      options: p.options.map((o) => ({ id: o.id, label: o.label.trim() })),
    }));
  }
  return c;
}

export function questionIn(q: QuestionDraft) {
  return {
    key: q.key,
    type: q.type,
    title: q.title.trim(),
    prompt: q.prompt.trim(),
    instructions: q.instructions.trim(),
    points: 1, // every question is worth the same (the score is a share of the questions)
    ...configOf(q),
    grading: gradingOf(q),
  };
}

export function exerciseIn(d: ExamDraft) {
  return {
    name: d.name.trim(),
    description: d.description.trim(),
    simulation_area_id: d.areaId,
    status: d.status,
    results_policy: d.resultsPolicy,
    allow_measure: d.allowMeasure,
    questions: d.questions.map(questionIn),
  };
}

// --- existing exam → draft ----------------------------------------------------------------------

const s = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? String(v) : "");
const pct = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? String(Math.round(v * 1000) / 10) : "");

export function questionDraft(q: Question): QuestionDraft {
  const g = (q.grading ?? {}) as Record<string, unknown>;
  const base = newQuestion(q.type, []);
  const d: QuestionDraft = {
    ...base,
    key: q.key,
    title: q.title,
    prompt: q.prompt,
    instructions: q.instructions,
    points: String(q.points),
    options: q.config.options?.map((o) => ({ ...o })) ?? [],
    lineFeatureId: q.config.line_feature_id ?? null,
    pointFeatureIds: [...(q.config.point_feature_ids ?? [])],
    linePointIds: [...(q.config.line_point_ids ?? [])],
    unit: (q.config.unit ?? "m") as QuestionDraft["unit"],
    multiple: !!q.config.multiple,
    givenFeatureIds: [...(q.config.given_feature_ids ?? [])],
  };
  if (q.type === "line_point_questions") {
    const correct = (g.correct as Record<string, string>) ?? {};
    d.pointQuestions = (q.config.point_questions ?? []).map((p) => ({
      pointId: p.point_id,
      prompt: p.prompt,
      options: p.options.map((o) => ({ ...o })),
      correct: correct[p.point_id] ?? "",
    }));
    d.classifyScoring = (g.scoring as QuestionDraft["classifyScoring"]) ?? "all_or_nothing";
  }
  if (q.type === "draw_mixed") {
    d.referenceWkt = (g.reference_wkt as string) ?? null;
    d.referenceSource = d.referenceWkt ? "נשמר במבחן" : "";
    d.mixed = { points: s(g.points_tolerance_m), lines: s(g.lines_max_deviation_m), polys: pct(g.polygons_min_iou) };
  }
  switch (q.type) {
    case "dropdown":
      d.correctOptionIds = (g.correct_option_ids as string[]) ?? (g.correct_option_id ? [g.correct_option_id as string] : []);
      break;
    case "open_text":
      d.openMode = g.mode === "manual" || !g.mode ? "manual" : "normalized";
      d.accepted = ((g.accepted as string[]) ?? []).join("\n");
      break;
    case "select_point":
    case "point_on_line": {
      const p = g.accepted_point as { lon: number; lat: number } | undefined;
      const many = g.accepted_points as { lon: number; lat: number }[] | undefined;
      d.referenceWkt = many?.length
        ? partsToWkt(many.map((x) => ({ type: "Point", coordinates: [x.lon, x.lat] })))
        : p
          ? `POINT(${p.lon} ${p.lat})`
          : null;
      d.referenceSource = d.referenceWkt ? "נשמר במבחן" : "";
      d.tolerance = s(g.tolerance_m);
      break;
    }
    case "draw_line":
      d.referenceWkt = (g.reference_wkt as string) ?? null;
      d.referenceSource = d.referenceWkt ? "נשמר במבחן" : "";
      d.tolerance = s(g.max_deviation_m);
      break;
    case "draw_polygon":
      d.referenceWkt = (g.reference_wkt as string) ?? null;
      d.referenceSource = d.referenceWkt ? "נשמר במבחן" : "";
      d.tolerance = pct(g.min_iou);
      break;
    case "classify_points":
    case "classify_line_points":
      d.classifyCorrect = { ...((g.correct as Record<string, string>) ?? {}) };
      d.classifyScoring = (g.scoring as QuestionDraft["classifyScoring"]) ?? "all_or_nothing";
      break;
    case "numeric_measurement":
      d.correctValue = s(g.correct_value);
      d.toleranceAbs = s(g.tolerance_abs);
      break;
  }
  return d;
}

export function examDraft(e: Exercise & { version: ExerciseVersion }): ExamDraft {
  return {
    id: e.id,
    name: e.name,
    description: e.description,
    areaId: e.simulation_area_id,
    status: e.status === "PUBLISHED" ? "PUBLISHED" : "DRAFT",
    resultsPolicy: e.results_policy,
    allowMeasure: e.version.allow_measure !== false,
    questions: e.version.questions.map(questionDraft),
  };
}

/** Human readable closeness metric of a grading result (for the tuning tool). */
export function metricText(details: Record<string, unknown>): string {
  const v = details.metric_value;
  if (typeof v !== "number") {
    if (typeof details.distance_m === "number") return `מרחק ${details.distance_m.toFixed(1)} מ'`;
    if (typeof details.iou === "number") return `חפיפה ${(details.iou * 100).toFixed(1)}%`;
    if (typeof details.coverage === "number") return `כיסוי ${(details.coverage * 100).toFixed(1)}%`;
    return "—";
  }
  if (details.metric === "iou") return `חפיפה ${(v * 100).toFixed(1)}%`;
  if (details.metric === "mean_deviation_m") return `סטייה ממוצעת ${v.toFixed(1)} מ'`;
  return `מרחק ${v.toFixed(1)} מ'`;
}
