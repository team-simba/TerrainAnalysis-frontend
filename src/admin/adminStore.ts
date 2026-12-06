/**
 * Instructor mode state: exam list, the exam being edited, map sketching (reference answers and trial
 * answers), closeness trials and results. No React here; components only call these functions.
 */
import { create } from "zustand";
import { api, ApiError, type AdminAttemptRow, type GradeResult, type TrialRow } from "../api/client";
import type { Exercise } from "../exercises/types";
import type { Feature } from "../api/types";
import { examObjectIds, openResults } from "../exercises/session";
import { wktParts } from "../map/wkt";
import { useApp } from "../state/appStore";
import { featureEvents, drawingEngine } from "../tools/drawing/instance";
import { startTool, stopTool } from "../tools/drawing/interaction";
import {
  configOf,
  examDraft,
  examProblems,
  exerciseIn,
  gradingOf,
  newExam,
  newQuestion,
  questionProblems,
  withReferencePart,
  type ExamDraft,
  type QuestionDraft,
} from "./examDraft";
import type { QuestionType } from "../exercises/types";

export type AdminView = "list" | "edit" | "results";
export type SketchPurpose = "reference" | "trial" | "object";
export type SketchKind = "Point" | "LineString" | "Polygon" | "LinePoint";

export interface TrialAttempt {
  wkt: string;
  result: GradeResult | null;
  error: string | null;
}

interface AdminState {
  view: AdminView;
  exams: Exercise[];
  loading: boolean;
  draft: ExamDraft | null;
  /** index of the question open in the editor */
  open: number | null;
  saving: boolean;
  problems: string[];
  serverProblems: string[];
  /** active map sketch (question key + purpose) */
  sketch: { key: string; purpose: SketchPurpose; kind?: SketchKind } | null;
  /** trial answers drawn by the instructor, per question key */
  trials: Record<string, TrialAttempt[]>;
  /** submitted answers re-graded with the draft thresholds, per question key */
  submissionTrials: Record<string, TrialRow[] | undefined>;
  resultsExam: Exercise | null;
  attempts: AdminAttemptRow[];
}

export const useAdmin = create<AdminState>(() => ({
  view: "list",
  exams: [],
  loading: false,
  draft: null,
  open: null,
  saving: false,
  problems: [],
  serverProblems: [],
  sketch: null,
  trials: {},
  submissionTrials: {},
  resultsExam: null,
  attempts: [],
}));

const get = () => useAdmin.getState();
const set = (p: Partial<AdminState>) => useAdmin.setState(p);
const msg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));
const notify = (kind: "success" | "error" | "info" | "warning", text: string) => useApp.getState().notify(kind, text);

// --- list -----------------------------------------------------------------------------------------

export async function loadExams(): Promise<void> {
  const area = useApp.getState().activeArea;
  if (!area) return set({ exams: [] });
  set({ loading: true });
  try {
    set({ exams: await api.listExercises(area.id), loading: false });
  } catch (e) {
    set({ loading: false });
    notify("error", msg(e));
  }
}

export async function patchExam(
  e: Exercise,
  body: { status?: string; results_policy?: string; results_released?: boolean; access_password?: string },
): Promise<boolean> {
  try {
    const updated = await api.adminPatchExercise(e.id, body);
    set({
      exams: body.status === "ARCHIVED" ? get().exams.filter((x) => x.id !== e.id) : get().exams.map((x) => (x.id === e.id ? updated : x)),
      resultsExam: get().resultsExam?.id === e.id ? updated : get().resultsExam,
    });
    return true;
  } catch (err) {
    notify("error", msg(err));
    return false;
  }
}

/**
 * A copy of an exam to reuse as a template: the same questions in the same order, with their texts and settings
 * (the answers can then be set anew per question). It starts as a draft, closed to trainees – no submissions,
 * results, password or intro video are copied. Question objects on the map are shared with the original.
 */
export async function duplicateExam(e: Exercise): Promise<void> {
  try {
    await createCopy(examDraft(await api.getExercise(e.id, true)));
  } catch (err) {
    notify("error", msg(err));
  }
}

/** "שכפול" inside the editor: a copy of the exam as it is on screen now (unsaved changes included). */
export async function duplicateDraft(): Promise<void> {
  const d = get().draft;
  if (!d) return;
  const problems = examProblems(d);
  set({ problems, serverProblems: [] });
  if (problems.length) return notify("warning", "יש להשלים את המבחן לפני השכפול (פירוט למטה)");
  try {
    await createCopy(d);
  } catch (err) {
    notify("error", msg(err));
  }
}

async function createCopy(d: ExamDraft): Promise<void> {
  const copy = { ...d, id: null, name: `${d.name} (עותק)`.slice(0, 255), status: "DRAFT" as const };
  const saved = await api.createExercise(exerciseIn(copy));
  notify("success", `נוצר עותק "${saved.name}" – טיוטה, סגור לחניכים`);
  await loadExams();
  await editExam(saved);
}

// --- editor ---------------------------------------------------------------------------------------

// --- which exam's material is on the map -------------------------------------------------------------

/** Objects drawn while editing an exam carry its tag (``exam_ref``): the exam id, or a temporary one for a new exam. */
let examToken: string | null = null;
/** Objects referenced by the exam under review (results view). */
let reviewIds = new Set<string>();

function draftIds(d: ExamDraft | null): Set<string> {
  const ids = new Set<string>();
  for (const q of d?.questions ?? []) {
    if (q.lineFeatureId) ids.add(q.lineFeatureId);
    q.pointFeatureIds.forEach((id) => ids.add(id));
    q.linePointIds.forEach((id) => ids.add(id));
    q.givenFeatureIds.forEach((id) => ids.add(id));
    q.pointQuestions.forEach((p) => ids.add(p.pointId));
  }
  return ids;
}

function syncAdminScope() {
  const { view, draft } = get();
  const scope =
    view === "edit" ? { token: examToken, ids: draftIds(draft) } : view === "results" ? { token: null, ids: reviewIds } : null;
  useApp.setState({ adminScope: scope });
}
useAdmin.subscribe((s, prev) => {
  if (s.view !== prev.view || s.draft !== prev.draft || s.resultsExam !== prev.resultsExam) syncAdminScope();
});

export function startNewExam() {
  const area = useApp.getState().activeArea;
  if (!area) return;
  examToken = `new-${Date.now().toString(36)}`;
  set({ view: "edit", draft: newExam(area.id), open: null, problems: [], serverProblems: [], trials: {}, submissionTrials: {} });
}

export async function editExam(e: Exercise) {
  try {
    const full = await api.getExercise(e.id, true);
    examToken = e.id;
    set({ view: "edit", draft: examDraft(full), open: null, problems: [], serverProblems: [], trials: {}, submissionTrials: {} });
  } catch (err) {
    notify("error", msg(err));
  }
}

export function closeEditor() {
  cancelSketch();
  useApp.setState({ referenceOverlay: null });
  set({ view: "list", draft: null, open: null, problems: [], serverProblems: [] });
  void loadExams();
}

export function updateExam(p: Partial<ExamDraft>) {
  const d = get().draft;
  if (d) set({ draft: { ...d, ...p } });
}

export function updateQuestion(i: number, p: Partial<QuestionDraft>) {
  const d = get().draft;
  if (!d) return;
  const questions = d.questions.map((q, j) => (j === i ? { ...q, ...p } : q));
  set({ draft: { ...d, questions } });
  if ("referenceWkt" in p) showQuestionOnMap(i);
}

export function addQuestion(type: QuestionType) {
  const d = get().draft;
  if (!d) return;
  const questions = [...d.questions, newQuestion(type, d.questions)];
  set({ draft: { ...d, questions }, open: questions.length - 1 });
  showQuestionOnMap(questions.length - 1);
}

export function removeQuestion(i: number) {
  const d = get().draft;
  if (!d) return;
  set({ draft: { ...d, questions: d.questions.filter((_, j) => j !== i) }, open: null });
  useApp.setState({ referenceOverlay: null });
}

export function moveQuestion(i: number, delta: -1 | 1) {
  const d = get().draft;
  if (!d) return;
  const j = i + delta;
  if (j < 0 || j >= d.questions.length) return;
  const qs = [...d.questions];
  [qs[i], qs[j]] = [qs[j], qs[i]];
  set({ draft: { ...d, questions: qs }, open: get().open === i ? j : get().open });
}

export function openQuestion(i: number | null) {
  cancelSketch();
  set({ open: get().open === i ? null : i });
  if (i !== null && get().open === i) showQuestionOnMap(i);
  else useApp.setState({ referenceOverlay: null });
}

/** Reference answer (and the last trial answer) of a question on the map. */
export function showQuestionOnMap(i: number, extraWkt?: string | null) {
  const q = get().draft?.questions[i];
  const geoms = [q?.referenceWkt, extraWkt ?? get().trials[q?.key ?? ""]?.at(-1)?.wkt]
    .flatMap((w) => (w ? wktParts(w) : []));
  useApp.setState({ referenceOverlay: geoms.length ? geoms : null });
}

export async function saveExam(): Promise<boolean> {
  const d = get().draft;
  if (!d) return false;
  const problems = examProblems(d);
  set({ problems, serverProblems: [] });
  if (problems.length) return false;
  set({ saving: true });
  try {
    const body = exerciseIn(d);
    const saved = d.id ? await api.newExerciseVersion(d.id, body) : await api.createExercise(body);
    set({ draft: { ...d, id: saved.id }, saving: false });
    notify("success", d.id ? `נשמרה גרסה ${saved.current_version} של המבחן` : "המבחן נוצר");
    return true;
  } catch (e) {
    const details = e instanceof ApiError && Array.isArray(e.details) ? (e.details as unknown[]).map(String) : [];
    set({ saving: false, serverProblems: details.length ? details : [msg(e)] });
    return false;
  }
}

// --- sketching on the map (reference answers and trial answers) ------------------------------------

const TOOL: Record<string, "Point" | "LineString" | "Polygon" | "LinePoint"> = {
  select_point: "Point",
  point_on_line: "LinePoint",
  draw_line: "LineString",
  draw_polygon: "Polygon",
};

export function startSketch(i: number, purpose: SketchPurpose, kind?: SketchKind) {
  const q = get().draft?.questions[i];
  const area = useApp.getState().activeArea;
  const tool = kind ?? TOOL[q?.type ?? ""];
  if (!q || !area || !tool) return;
  if (q.type === "point_on_line" && !q.lineFeatureId) return notify("warning", "בחרו קודם את הקו של השאלה");
  cancelSketch();
  set({ sketch: { key: q.key, purpose, kind } });
  useApp.setState({
    drawContext: { areaId: area.id, role: "annotation", properties: { admin_sketch: purpose, exam_ref: examToken }, labelPrefix: "שרטוט מדריך" },
  });
  startTool(tool);
  if (tool === "LinePoint" && q.lineFeatureId) drawingEngine.setLineTarget(q.lineFeatureId);
}

/** Callback of the object being drawn for a question (given object, a new line, points on the line). */
let objectDone: ((f: Feature) => void) | null = null;

/**
 * Draw an object that the question uses (e.g. a given polygon, the line, points on the line). Unlike reference
 * sketches the object STAYS in the area as a reference object (it is what the trainee sees).
 */
export function startObjectSketch(i: number, kind: SketchKind, label: string, onDone: (f: Feature) => void, lineId?: string | null) {
  const q = get().draft?.questions[i];
  const area = useApp.getState().activeArea;
  if (!q || !area) return;
  if (kind === "LinePoint" && !lineId) return notify("warning", "בחרו קודם את הקו");
  cancelSketch();
  objectDone = onDone;
  set({ sketch: { key: q.key, purpose: "object", kind } });
  useApp.setState({
    drawContext: { areaId: area.id, role: "reference", properties: { question_object: true, exam_ref: examToken }, labelPrefix: label },
  });
  startTool(kind);
  if (kind === "LinePoint" && lineId) drawingEngine.setLineTarget(lineId);
}

export function cancelSketch() {
  if (get().sketch) {
    stopTool();
    set({ sketch: null });
    useApp.setState({ drawContext: null });
  }
}

// A finished object sketch stays in the area and is handed to the question.
featureEvents.add((ev) => {
  const sk = get().sketch;
  if (!sk || sk.purpose !== "object" || ev.type !== "upsert" || !ev.created || !ev.feature.properties?.question_object) return;
  stopTool();
  set({ sketch: null });
  useApp.setState({ drawContext: null });
  const done = objectDone;
  objectDone = null;
  done?.(ev.feature);
});

// A finished sketch is captured as WKT and the temporary map object is removed again.
featureEvents.add((ev) => {
  const sk = get().sketch;
  if (!sk || ev.type !== "upsert" || !ev.created || !ev.feature.properties?.admin_sketch) return;
  const wkt = ev.feature.geometry_wkt;
  const d = get().draft;
  const i = d?.questions.findIndex((q) => q.key === sk.key) ?? -1;
  stopTool();
  set({ sketch: null });
  useApp.setState({ drawContext: null });
  void drawingEngine.remove(ev.feature);
  if (!wkt || i < 0) return;
  if (sk.purpose === "reference") {
    const q = d!.questions[i];
    updateQuestion(i, { referenceWkt: withReferencePart(q, wkt), referenceSource: "שורטט על המפה" });
  }
  else void runTrial(i, wkt);
});

// --- closeness tuning ------------------------------------------------------------------------------

export async function runTrial(i: number, wkt: string): Promise<void> {
  const q = get().draft?.questions[i];
  if (!q) return;
  const blocking = questionProblems(q).filter((p) => !p.startsWith("חסרה כותרת") && !p.startsWith("חסר נוסח"));
  const list = get().trials[q.key] ?? [];
  if (blocking.length) {
    set({ trials: { ...get().trials, [q.key]: [...list, { wkt, result: null, error: blocking.join(" · ") }] } });
    showQuestionOnMap(i, wkt);
    return;
  }
  try {
    const result = await api.adminGradingPreview({ type: q.type, config: configOf(q), grading: gradingOf(q), points: Number(q.points), answer_wkt: wkt });
    set({ trials: { ...get().trials, [q.key]: [...list, { wkt, result, error: null }] } });
  } catch (e) {
    set({ trials: { ...get().trials, [q.key]: [...list, { wkt, result: null, error: msg(e) }] } });
  }
  showQuestionOnMap(i, wkt);
}

/** Re-score all trial answers of a question with the current thresholds. */
export async function rescoreTrials(i: number): Promise<void> {
  const q = get().draft?.questions[i];
  if (!q) return;
  const old = get().trials[q.key] ?? [];
  set({ trials: { ...get().trials, [q.key]: [] } });
  for (const t of old) await runTrial(i, t.wkt);
}

export function clearTrials(key: string) {
  const t = { ...get().trials };
  delete t[key];
  set({ trials: t });
}

/** How submitted answers would score with the current (unsaved) thresholds – read-only. */
export async function trialOnSubmissions(i: number): Promise<void> {
  const d = get().draft;
  const q = d?.questions[i];
  if (!d?.id || !q) return;
  const problems = questionProblems(q);
  if (problems.length) return notify("warning", problems.join(" · "));
  try {
    const r = await api.adminTrial(d.id, { question_key: q.key, grading: gradingOf(q), points: Number(q.points) });
    set({ submissionTrials: { ...get().submissionTrials, [q.key]: r.rows } });
    if (!r.rows.length) notify("info", "אין עדיין הגשות לשאלה זו");
  } catch (e) {
    notify("error", msg(e));
  }
}

// --- results ---------------------------------------------------------------------------------------

export async function openExamResults(e: Exercise) {
  try {
    const [attempts, full] = await Promise.all([api.adminAttempts(e.id), api.getExercise(e.id)]);
    reviewIds = examObjectIds(full.version);
    set({ view: "results", resultsExam: e, attempts });
  } catch (err) {
    notify("error", msg(err));
  }
}

export async function refreshAttempts() {
  const e = get().resultsExam;
  if (e) set({ attempts: await api.adminAttempts(e.id) });
}

/** Delete one trainee's attempt with its answers, results and drawn answers (the server keeps a safety backup). */
export async function deleteAttempt(attemptId: string): Promise<boolean> {
  try {
    await api.adminDeleteAttempt(attemptId);
    const area = useApp.getState().activeArea;
    if (area) {
      const ids = new Set((await api.areaFeatures(area.id)).map((f) => f.id));
      useApp.setState((s) => ({ features: s.features.filter((f) => ids.has(f.id)) }));
    }
    await refreshAttempts();
    notify("success", "תוצאת המבחן נמחקה");
    return true;
  } catch (e) {
    notify("error", msg(e));
    return false;
  }
}

export async function openAttemptResults(attemptId: string) {
  await openResults(attemptId);
}

export function backToList() {
  set({ view: "list", resultsExam: null, attempts: [] });
  useApp.setState({ referenceOverlay: null });
  void loadExams();
}

/** Leaving instructor mode: next sign-in starts from the exam list with nothing half-edited on screen. */
export function resetAdmin() {
  cancelSketch();
  set({ view: "list", draft: null, open: null, problems: [], serverProblems: [], trials: {}, submissionTrials: {}, resultsExam: null, attempts: [] });
}
