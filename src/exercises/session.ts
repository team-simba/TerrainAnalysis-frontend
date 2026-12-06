/**
 * Exercise session: attempts, answer drafts, autosave, confirmation, navigation and
 * per-question tool activation. No React here; components only call these functions.
 */
import { create } from "zustand";
import { api, ApiError } from "../api/client";
import type { Feature } from "../api/types";
import { getMap } from "../map/mapInstance";
import { useApp } from "../state/appStore";
import { featureEvents, drawingEngine } from "../tools/drawing/instance";
import { startTool, stopTool } from "../tools/drawing/interaction";
import { teleportTo } from "../tools/TeleportTool";
import type { AnswerStatus, AnswerValue, Attempt, AttemptSummary, Exercise, Question, Results, VerifyResult } from "./types";
import { wktParts } from "../map/wkt";

export const AUTOSAVE_MS = 800;

export interface Draft {
  value: AnswerValue;
  status: AnswerStatus | "EMPTY";
  revision: number;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  savedAt: number | null;
}

interface ExerciseState {
  areaId: string | null;
  exercises: Exercise[];
  attemptsByExercise: Record<string, AttemptSummary[]>;
  attempt: Attempt | null;
  index: number;
  drafts: Record<string, Draft>;
  /** Question key whose drawing tool is active (new features become student answers). */
  drawFor: string | null;
  loading: boolean;
  error: string | null;
  /** Results of a submitted attempt (results view). */
  results: Results | null;
  verify: VerifyResult | null;
  submitting: boolean;
  /** exam whose intro video is playing (shown once, when a new attempt starts) */
  introVideoFor: string | null;
}

export const useExercise = create<ExerciseState>(() => ({
  areaId: null,
  exercises: [],
  attemptsByExercise: {},
  attempt: null,
  index: 0,
  drafts: {},
  drawFor: null,
  loading: false,
  error: null,
  results: null,
  verify: null,
  submitting: false,
  introVideoFor: null,
}));

const get = () => useExercise.getState();
const set = (p: Partial<ExerciseState>) => useExercise.setState(p);
const storageKey = (areaId: string) => `ta.attempt.${areaId}`;
const msg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

function safeStorage<T>(fn: () => T): T | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

// --- loading -------------------------------------------------------------------------

export async function loadForArea(areaId: string | null): Promise<void> {
  leaveAttempt({ keepStored: true });
  set({ areaId, exercises: [], attemptsByExercise: {}, error: null });
  if (!areaId) return;
  set({ loading: true });
  try {
    const exercises = await api.listExercises(areaId);
    const lists = await Promise.all(exercises.map((e) => api.listAttempts(e.id)));
    const attemptsByExercise = Object.fromEntries(exercises.map((e, i) => [e.id, lists[i]]));
    set({ exercises, attemptsByExercise, loading: false });
    // No automatic resume: a trainee re-enters an open exam from the start screen with the same personal number.
  } catch (e) {
    set({ loading: false, error: msg(e) });
  }
}

/** Show an attempt the server returned (started or resumed). */
export function showAttempt(at: Attempt) {
  openAttempt(at);
}

/** Start an exam – or continue the open attempt of the same personal number (the server decides). */
export async function startAttempt(exerciseId: string, participant: string, number = "", password?: string): Promise<Attempt | null> {
  try {
    const at = await api.startAttempt(exerciseId, participant, number, password);
    openAttempt(at);
    return at;
  } catch (e) {
    useApp.getState().notify("error", msg(e));
    return null;
  }
}

export async function resumeAttempt(attemptId: string): Promise<boolean> {
  try {
    openAttempt(await api.getAttempt(attemptId));
    return true;
  } catch (e) {
    useApp.getState().notify("error", msg(e));
    return false;
  }
}

function openAttempt(at: Attempt) {
  if (at.status === "SUBMITTED") {
    void openResults(at.id);
    return;
  }
  const drafts: Record<string, Draft> = {};
  for (const q of at.exercise_version.questions) {
    const a = at.answers.find((x) => x.question_id === q.id);
    drafts[q.id] = a
      ? { value: a.value, status: a.status, revision: a.revision, dirty: false, saving: false, error: null, savedAt: Date.parse(a.updated_at) }
      : { value: {}, status: "EMPTY", revision: 0, dirty: false, saving: false, error: null, savedAt: null };
  }
  const firstOpen = at.exercise_version.questions.findIndex((q) => drafts[q.id].status !== "CONFIRMED");
  queueMicrotask(highlightGiven);
  set({ attempt: at, drafts, index: firstOpen >= 0 ? firstOpen : 0, drawFor: null });
  useApp.setState({ activeAttemptId: at.id });
  showQuestionOnMap();
  const areaId = get().areaId;
  if (areaId) safeStorage(() => localStorage.setItem(storageKey(areaId), at.id));
}

/** The objects one question refers to – during the exam the map shows only these (plus its own answers). */
export function questionObjectIds(q: Question): Set<string> {
  const ids = new Set<string>();
  q.config.point_feature_ids?.forEach((id) => ids.add(id));
  q.config.line_point_ids?.forEach((id) => ids.add(id));
  q.config.given_feature_ids?.forEach((id) => ids.add(id));
  q.config.point_questions?.forEach((p) => ids.add(p.point_id));
  if (q.config.line_feature_id) ids.add(q.config.line_feature_id);
  return ids;
}

/** Exam map = the open question only: its objects and the trainee's answers to it. */
export function showQuestionOnMap() {
  if (useApp.getState().mode !== "exam") return;
  const q = currentQuestion();
  useApp.setState({ examVisibleIds: q ? questionObjectIds(q) : new Set(), examQuestionKey: q?.key ?? null });
}

/** Objects a trainee sees during an exam: the boundary and the objects the questions refer to (never answers). */
export function examObjectIds(v: Attempt["exercise_version"]): Set<string> {
  const ids = new Set<string>(v.reference_feature_ids);
  for (const q of v.questions) {
    q.config.point_feature_ids?.forEach((id) => ids.add(id));
    q.config.line_point_ids?.forEach((id) => ids.add(id));
    q.config.given_feature_ids?.forEach((id) => ids.add(id));
    q.config.point_questions?.forEach((p) => ids.add(p.point_id));
    if (q.config.line_feature_id) ids.add(q.config.line_feature_id);
  }
  for (const f of useApp.getState().features) if (f.role === "simulation_boundary") ids.add(f.id);
  return ids;
}

export function leaveAttempt(opts: { keepStored?: boolean } = {}) {
  const { attempt, areaId } = get();
  useApp.setState({ highlightIds: [] });
  if (attempt) void flushAll();
  stopAnswerTool();
  if (!opts.keepStored && areaId) safeStorage(() => localStorage.removeItem(storageKey(areaId)));
  set({ attempt: null, drafts: {}, index: 0, drawFor: null, results: null, verify: null });
  useApp.setState({ activeAttemptId: null, referenceOverlay: null });
  if (areaId && attempt && !opts.keepStored) void refreshAttempts(attempt.exercise_id);
}

async function refreshAttempts(exerciseId: string) {
  try {
    const list = await api.listAttempts(exerciseId);
    set({ attemptsByExercise: { ...get().attemptsByExercise, [exerciseId]: list } });
  } catch {
    /* list refresh is best effort */
  }
}

// --- navigation ----------------------------------------------------------------------

export function questions(): Question[] {
  return get().attempt?.exercise_version.questions ?? [];
}

export function currentQuestion(): Question | null {
  return questions()[get().index] ?? null;
}

/** A question can be opened once every question before it has a confirmed answer (going back is always allowed). */
export function canGoTo(index: number): boolean {
  const { drafts } = get();
  return questions()
    .slice(0, index)
    .every((q) => drafts[q.id]?.status === "CONFIRMED");
}

export function goTo(index: number) {
  const qs = questions();
  if (index < 0 || index >= qs.length) return;
  if (index > get().index && !canGoTo(index)) return;
  const cur = currentQuestion();
  if (cur) void flush(cur.id);
  stopAnswerTool();
  // the measuring tool belongs to the question it was started from
  if (useApp.getState().activeTool === "measure") useApp.getState().setTool("none");
  set({ index });
  highlightGiven();
  showQuestionOnMap();
}

/** The open question's given objects are highlighted on the map (the question is about them). */
export function highlightGiven() {
  const q = currentQuestion();
  const ids = q ? [...(q.config.given_feature_ids ?? []), ...(q.config.point_questions ?? []).map((p) => p.point_id)] : [];
  useApp.setState({ highlightIds: ids });
}

/** Fly to the open question's given objects. */
export function showGiven(q: Question) {
  const ids = new Set(q.config.given_feature_ids ?? []);
  const fs = useApp.getState().features.filter((f) => ids.has(f.id) && f.geometry_geojson);
  const pts = fs.flatMap((f) => wktParts(f.geometry_wkt ?? "").flatMap((g) => flatCoords(g)));
  if (!pts.length) return;
  const lons = pts.map((p) => p[0]);
  const lats = pts.map((p) => p[1]);
  const pad = 0.004;
  getMap()?.frameBBox([Math.min(...lons) - pad, Math.min(...lats) - pad, Math.max(...lons) + pad, Math.max(...lats) + pad], 0.15, 0.8);
}

function flatCoords(g: import("../api/types").GeoJsonGeometry): import("../api/types").Position[] {
  switch (g.type) {
    case "Point":
      return [g.coordinates];
    case "LineString":
    case "MultiPoint":
      return g.coordinates;
    case "Polygon":
    case "MultiLineString":
      return g.coordinates.flat();
    case "MultiPolygon":
      return g.coordinates.flat(2);
  }
}

// --- drafts & autosave ----------------------------------------------------------------

const timers = new Map<string, ReturnType<typeof setTimeout>>();
const chains = new Map<string, Promise<boolean>>();

function patchDraft(qid: string, p: Partial<Draft>) {
  const d = get().drafts[qid];
  if (d) set({ drafts: { ...get().drafts, [qid]: { ...d, ...p } } });
}

export function isLocked(qid: string): boolean {
  return get().drafts[qid]?.status === "CONFIRMED" || get().attempt?.status !== "IN_PROGRESS";
}

/** Update a draft answer and schedule an autosave. Confirmed answers must be reopened first. */
export function setDraftValue(qid: string, value: AnswerValue) {
  if (isLocked(qid)) return;
  patchDraft(qid, { value, dirty: true, error: null, status: get().drafts[qid].status === "EMPTY" ? "EMPTY" : "DRAFT" });
  clearTimeout(timers.get(qid));
  timers.set(qid, setTimeout(() => void save(qid, "DRAFT"), AUTOSAVE_MS));
}

function save(qid: string, status: AnswerStatus): Promise<boolean> {
  clearTimeout(timers.get(qid));
  timers.delete(qid);
  const prev = chains.get(qid) ?? Promise.resolve(true);
  const next = prev.then(async () => {
    const at = get().attempt;
    const d = get().drafts[qid];
    if (!at || !d) return false;
    const sent = d.value;
    patchDraft(qid, { saving: true });
    try {
      const a = await api.putAnswer(at.id, qid, sent, status, d.revision);
      const now = get().drafts[qid];
      const changed = now && now.value !== sent;
      patchDraft(qid, {
        revision: a.revision,
        status: changed ? "DRAFT" : a.status,
        dirty: !!changed,
        saving: false,
        error: null,
        savedAt: Date.now(),
      });
      if (changed) timers.set(qid, setTimeout(() => void save(qid, "DRAFT"), AUTOSAVE_MS));
      return true;
    } catch (e) {
      patchDraft(qid, { saving: false, error: msg(e) });
      return false;
    }
  });
  chains.set(qid, next);
  return next;
}

export function flush(qid: string): Promise<boolean> {
  const d = get().drafts[qid];
  if (d?.dirty) return save(qid, d.status === "CONFIRMED" ? "CONFIRMED" : "DRAFT");
  return chains.get(qid) ?? Promise.resolve(true);
}

export async function flushAll(): Promise<void> {
  await Promise.all(Object.keys(get().drafts).map((qid) => flush(qid)));
}

/** Explicit confirmation (server validates completeness). */
export async function confirm(qid: string): Promise<boolean> {
  await chains.get(qid);
  stopAnswerTool();
  return save(qid, "CONFIRMED");
}

/** "אישור תשובה": confirm, then go on to the next question (after the last one the trainee submits). */
export async function confirmAndNext(qid: string): Promise<boolean> {
  const ok = await confirm(qid);
  const qs = questions();
  const i = qs.findIndex((q) => q.id === qid);
  if (ok && i >= 0 && i < qs.length - 1 && get().index === i) goTo(i + 1);
  return ok;
}

/** Re-open a confirmed answer for editing. */
export async function reopen(qid: string): Promise<boolean> {
  if (get().attempt?.status !== "IN_PROGRESS") return false;
  return save(qid, "DRAFT");
}

export function progress() {
  const qs = questions();
  const drafts = get().drafts;
  return {
    total: qs.length,
    confirmed: qs.filter((q) => drafts[q.id]?.status === "CONFIRMED").length,
    started: qs.filter((q) => drafts[q.id] && drafts[q.id].status !== "EMPTY").length,
  };
}

// --- tools -----------------------------------------------------------------------------

export function studentFeatures(q: Question): Feature[] {
  const at = get().attempt;
  if (!at) return [];
  return useApp
    .getState()
    .features.filter((f) => f.role === "student_answer" && f.properties.attempt_id === at.id && f.properties.question_key === q.key);
}

export function classifiablePoints(q: Question): Feature[] {
  const all = useApp.getState().features;
  if (q.type === "classify_points") return q.config.point_feature_ids.map((id) => all.find((f) => f.id === id)).filter(Boolean) as Feature[];
  const predefined = q.config.line_point_ids.map((id) => all.find((f) => f.id === id)).filter(Boolean) as Feature[];
  const extra = q.config.allow_student_line_points ? studentFeatures(q).filter((f) => f.parent_feature_id === q.config.line_feature_id) : [];
  return [...predefined, ...extra].sort((a, b) => Number(a.properties.distance_along_m ?? 0) - Number(b.properties.distance_along_m ?? 0));
}

const TOOL_FOR: Partial<Record<Question["type"], "Point" | "LineString" | "Polygon" | "LinePoint">> = {
  select_point: "Point",
  point_on_line: "LinePoint",
  draw_line: "LineString",
  draw_polygon: "Polygon",
  classify_line_points: "LinePoint",
};

/** Activate the tool required by the question (spec §11.2). ``kind`` picks the tool of a mixed question. */
export function activateQuestionTool(q: Question, kind?: "Point" | "LineString" | "Polygon") {
  const at = get().attempt;
  if (!at || isLocked(q.id)) return;
  if (q.type === "numeric_measurement") {
    stopAnswerTool();
    useApp.getState().setTool("measure");
    return;
  }
  const tool = q.type === "draw_mixed" ? kind : TOOL_FOR[q.type];
  if (!tool) return;
  if (tool === "LinePoint" && q.type === "classify_line_points") {
    const max = q.config.max_student_line_points;
    if (max && studentFeatures(q).length >= max) {
      useApp.getState().notify("warning", `ניתן להוסיף עד ${max} נקודות לשאלה זו`);
      return;
    }
  }
  set({ drawFor: q.key });
  useApp.setState({
    drawContext: {
      areaId: useApp.getState().activeArea?.id ?? null,
      role: "student_answer",
      properties: { attempt_id: at.id, question_key: q.key },
      labelPrefix: "תשובה",
    },
  });
  startTool(tool);
  if (tool === "LinePoint" && q.config.line_feature_id) drawingEngine.setLineTarget(q.config.line_feature_id);
}

export function stopAnswerTool() {
  if (get().drawFor) {
    stopTool();
    set({ drawFor: null });
  }
  useApp.setState({ drawContext: null });
}

export function teleportToTarget(q: Question) {
  const t = q.config.target;
  const map = getMap();
  if (t && map) void teleportTo(map, { lon: t.lon, lat: t.lat }, "oblique");
}

/** Copy a backend measurement value into a numeric answer (with its provenance). */
export function useMeasurementAsAnswer(q: Question, value: number, unit: string, source: Record<string, unknown>) {
  if (q.type !== "numeric_measurement" || unit !== q.config.unit) return false;
  setDraftValue(q.id, { value, unit, source });
  return true;
}

// --- submission & results (M8) ---------------------------------------------------------

export function unconfirmedQuestions(): Question[] {
  const drafts = get().drafts;
  return questions().filter((q) => drafts[q.id]?.status !== "CONFIRMED");
}

/** Submit the attempt. Without ``allowUnconfirmed`` the server refuses if any answer is unconfirmed. */
export async function submit(allowUnconfirmed: boolean): Promise<boolean> {
  const at = get().attempt;
  if (!at || get().submitting) return false;
  set({ submitting: true });
  try {
    stopAnswerTool();
    await flushAll();
    const results = await api.submitAttempt(at.id, allowUnconfirmed);
    // Reload features so the locked flag on answer geometries is visible.
    const area = useApp.getState().activeArea;
    if (area) useApp.setState({ features: await api.areaFeatures(area.id) });
    showResults(results);
    void refreshAttempts(at.exercise_id);
    return true;
  } catch (e) {
    useApp.getState().notify("error", msg(e));
    return false;
  } finally {
    set({ submitting: false });
  }
}

export async function openResults(attemptId: string): Promise<boolean> {
  try {
    showResults(await api.getResults(attemptId));
    return true;
  } catch (e) {
    useApp.getState().notify("error", msg(e));
    return false;
  }
}

function showResults(results: Results) {
  set({ attempt: null, drafts: {}, drawFor: null, results, verify: null });
  useApp.setState({ activeAttemptId: results.attempt.id });
  const areaId = get().areaId;
  if (areaId) safeStorage(() => localStorage.removeItem(storageKey(areaId)));
}

export async function reviewQuestion(questionId: string, score: number, comment: string, reviewer: string): Promise<boolean> {
  const r = get().results;
  if (!r) return false;
  try {
    set({ results: await api.reviewResult(r.attempt.id, questionId, score, comment, reviewer), verify: null });
    return true;
  } catch (e) {
    useApp.getState().notify("error", msg(e));
    return false;
  }
}

export async function verifyResults(): Promise<void> {
  const r = get().results;
  if (!r) return;
  try {
    set({ verify: await api.verifyResults(r.attempt.id) });
  } catch (e) {
    useApp.getState().notify("error", msg(e));
  }
}

export function closeResults() {
  set({ results: null, verify: null });
  useApp.setState({ activeAttemptId: null, referenceOverlay: null });
}

/** Show the reference (accepted) geometry of a graded question on the map. */
export function showReference(wkt: string | null) {
  const parts = wkt ? wktParts(wkt) : [];
  useApp.setState({ referenceOverlay: parts.length ? parts : null });
}

// --- feature events from the drawing engine -------------------------------------------

featureEvents.add((ev) => {
  const { attempt, drawFor } = get();
  if (!attempt) return;
  const q = questions().find((x) => x.key === drawFor);
  if (ev.type === "upsert" && ev.created && q && ev.feature.properties.question_key === q.key && ev.feature.properties.attempt_id === attempt.id) {
    if ((q.type in TOOL_FOR || q.type === "draw_mixed") && q.type !== "classify_line_points") {
      if (q.config.multiple || q.type === "draw_mixed") {
        // several objects: keep the tool on so the trainee can add the next one
        const ids = get().drafts[q.id]?.value.feature_ids ?? [];
        setDraftValue(q.id, { feature_ids: [...ids.filter((x) => x !== ev.feature.id), ev.feature.id] });
      } else {
        // one object only: a new drawing replaces the previous one (undoable, like any delete)
        const previous = studentFeatures(q).filter((f) => f.id !== ev.feature.id && f.properties?.kind !== "line_point");
        setDraftValue(q.id, { feature_id: ev.feature.id });
        stopAnswerTool();
        for (const f of previous) void drawingEngine.remove(f);
      }
    } else if (q.type === "classify_line_points") {
      const max = q.config.max_student_line_points;
      if (max && studentFeatures(q).length >= max) stopAnswerTool();
    }
  }
  if (ev.type === "remove") {
    for (const qq of questions()) {
      const d = get().drafts[qq.id];
      if (!d || isLocked(qq.id)) continue;
      if (d.value.feature_id === ev.id) setDraftValue(qq.id, {});
      if (d.value.feature_ids?.includes(ev.id)) setDraftValue(qq.id, { feature_ids: d.value.feature_ids.filter((x) => x !== ev.id) });
      if (d.value.classifications && ev.id in d.value.classifications) {
        const c = { ...d.value.classifications };
        delete c[ev.id];
        setDraftValue(qq.id, { classifications: c });
      }
    }
  }
});

// Reload exercises whenever the active simulation area changes.
let lastArea: string | null = useApp.getState().activeArea?.id ?? null;
useApp.subscribe((s) => {
  const id = s.activeArea?.id ?? null;
  if (id !== lastArea) {
    lastArea = id;
    void loadForArea(id);
  }
});
