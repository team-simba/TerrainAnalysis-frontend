import { create } from "zustand";
import { api, ApiError } from "../api/client";
import type { ProfileData } from "../tools/slopeClasses";
import type { Dataset, Feature, GeoJsonGeometry, Health, Layer, LonLat, Measurement, SimulationArea } from "../api/types";
import type { DrawContext, DrawingState } from "../tools/drawing/DrawingEngine";

export type ViewMode = "2D" | "3D";
export type PanelId = "exercise" | "admin" | "objects" | "measure" | "tutorial";
/** home = start screen; free = free terrain analysis; exam = trainee taking an exam; admin = instructor;
 *  tutorial = guided lessons on every tool. */
export type AppMode = "home" | "free" | "exam" | "admin" | "tutorial";
export type NavMode = "orbit" | "fly";
export interface CameraInfo {
  heading: number;
  pitch: number;
  height: number;
  lon: number;
  lat: number;
}
export interface FlyInfo {
  speed: number;
  speedFactor: number;
  agl: number | null;
}
export type ActiveTool = "none" | "measure" | "teleport-pick" | "draw";
export type CameraPreset = "oblique" | "near-ground";

export interface Notice {
  id: number;
  kind: "info" | "success" | "warning" | "error";
  text: string;
}

export interface TeleportState {
  target: LonLat;
  preset: CameraPreset;
  elevation: number | null;
  elevationSource: "dataset" | "render-mesh-fallback" | "none";
  warnings: string[];
}

/** One measured line: its points, each point's height, and the line's distance / slope / profile. */
export interface MeasureLine {
  id: number;
  points: LonLat[];
  /** height of each point (backend, original DEM): undefined = still computing, null = failed */
  heights: (Measurement | null | undefined)[];
  results: { label: string; m: Measurement }[];
  /** Slope profile along the line (backend, original DEM); null until computed. */
  profile: ProfileData | null;
  busy: boolean;
  error: string | null;
}

/** Measurement tool: separate lines. New points go to the last line while it is open; finishing a line (or stopping
 *  the tool) closes it, and the next point starts a new line. */
export interface MeasureState {
  lines: MeasureLine[];
  open: boolean;
}

export interface AppState {
  backend: "connecting" | "ok" | "error";
  health: Health | null;
  areas: SimulationArea[];
  activeArea: SimulationArea | null;
  dataset: Dataset | null;
  features: Feature[];
  selectedFeatureId: string | null;
  /** Objects selected together (Ctrl+click on the map or in the list); empty unless 2+ are selected. */
  multiSelectedIds: string[];
  /** Objects highlighted because the open exam question is about them (its given objects). */
  highlightIds: string[];
  viewMode: ViewMode;
  morphing: boolean;
  activeTool: ActiveTool;
  cursor: { lon: number; lat: number; displayHeight: number | null } | null;
  scale: { meters: number; pixels: number } | null;
  teleport: TeleportState | null;
  measure: MeasureState;
  /** earlier / undone states of the measurement (undo / redo of points, lines, "קו חדש", clearing) */
  measureUndo: MeasureState[];
  measureRedo: MeasureState[];
  importOpen: boolean;
  datasetsOpen: boolean;
  notices: Notice[];
  drawing: DrawingState | null;
  /** Context for new drawn features (null = plain annotations). */
  drawContext: DrawContext | null;
  /** Attempt whose student-answer features are shown. */
  activeAttemptId: string | null;
  /** Reference answer geometries shown after grading (display only). */
  referenceOverlay: GeoJsonGeometry[] | null;
  panel: PanelId | null;
  mode: AppMode;
  setMode: (m: AppMode) => void;
  /** Exam mode: only these objects (the exam's own) are shown, plus the trainee's answers. null = no filter. */
  examVisibleIds: Set<string> | null;
  /** instructor mode: the exam material on the map is only that of the exam being edited / reviewed */
  adminScope: AdminScope | null;
  /** exam: the open question – only its answers are drawn */
  examQuestionKey: string | null;
  /**
   * Clean view: ids of markings that existed when the area was opened at start-up and are hidden
   * (boundary line included). null = everything is shown. New markings are always shown.
   */
  hiddenFeatureIds: Set<string> | null;
  /** layers of the open area (state/layers.ts) */
  layers: Layer[];
  /** layers hidden in this browser (NO_LAYER = objects without a layer) */
  hiddenLayerIds: Set<string>;
  /** the layer new drawings are added to */
  activeLayerId: string | null;
  showHiddenMarkings: () => void;
  camera: CameraInfo | null;
  /** map tiles still loading (0 = the view is at its best available resolution) */
  tilesPending: number;
  /** phone layout: the side panel is a bottom sheet – tall (true) or half height so the map stays usable */
  sheetExpanded: boolean;
  fly: FlyInfo | null;
  setPanel: (p: PanelId | null) => void;

  init: () => Promise<void>;
  reloadAreas: (openId?: string) => Promise<void>;
  /** Re-read the open area and its objects (boundary edited/deleted → extent and containment changed). */
  refreshActiveArea: () => Promise<void>;
  setActiveArea: (area: SimulationArea, opts?: { clean?: boolean; keepHidden?: boolean }) => Promise<void>;
  activateArea: (id: string, opts?: { clean?: boolean }) => Promise<void>;
  selectFeature: (id: string | null) => void;
  /** Ctrl+click: add / remove an object from the multi-selection. */
  toggleMultiSelect: (id: string) => void;
  clearMultiSelect: () => void;
  setViewMode: (m: ViewMode) => void;
  setMorphing: (b: boolean) => void;
  setTool: (t: ActiveTool) => void;
  setCursor: (c: AppState["cursor"]) => void;
  setScale: (s: AppState["scale"]) => void;
  setTeleport: (t: TeleportState | null) => void;
  /** Adds a point (to the open line, or a new one); returns the line id and the point's index. */
  addMeasurePoint: (p: LonLat) => { lineId: number; index: number };
  /** Close the current line: the next point starts a new, separate line. */
  finishMeasureLine: () => void;
  removeMeasureLine: (id: number) => void;
  clearMeasure: () => void;
  /** Undo / redo the last measurement change; false when there is nothing to undo / redo. */
  undoMeasure: () => boolean;
  redoMeasure: () => boolean;
  updateMeasureLine: (id: number, f: (l: MeasureLine) => Partial<MeasureLine>) => void;
  setImportOpen: (b: boolean) => void;
  setDatasetsOpen: (b: boolean) => void;
  notify: (kind: Notice["kind"], text: string) => void;
  dismiss: (id: number) => void;
  upsertFeature: (f: Feature) => void;
  removeFeature: (id: string) => void;
}

const PANEL_KEY = "ta.panel";
function loadPanel(): PanelId | null {
  try {
    const v = localStorage.getItem(PANEL_KEY);
    if (v === "none") return null;
    if (v === "objects" || v === "measure") return v;
  } catch {
    /* storage unavailable */
  }
  return null;
}

let noticeSeq = 1;
let initRunning = false;
const emptyMeasure: MeasureState = { lines: [], open: false };
let measureLineSeq = 1;
const MEASURE_HISTORY = 200;

/** A measurement change that undo can take back (height / result arrivals are not changes of their own). */
function recorded(st: AppState, measure: MeasureState): Partial<AppState> {
  return { measure, measureUndo: [...st.measureUndo, st.measure].slice(-MEASURE_HISTORY), measureRedo: [] };
}

/** A state brought back by undo / redo: no calculation is running for it, and with the tool off no line is open. */
function restored(m: MeasureState, st: AppState): MeasureState {
  return {
    lines: m.lines.map((l) => (l.busy ? { ...l, busy: false } : l)),
    open: m.open && st.activeTool === "measure",
  };
}

export const useApp = create<AppState>((set, get) => ({
  backend: "connecting",
  health: null,
  areas: [],
  activeArea: null,
  dataset: null,
  features: [],
  selectedFeatureId: null,
  multiSelectedIds: [],
  highlightIds: [],
  viewMode: "2D",
  morphing: false,
  activeTool: "none",
  cursor: null,
  scale: null,
  teleport: null,
  measure: emptyMeasure,
  measureUndo: [],
  measureRedo: [],
  importOpen: false,
  datasetsOpen: false,
  notices: [],
  drawing: null,
  drawContext: null,
  hiddenFeatureIds: null,
  mode: "home",
  setMode: (mode) => {
    const panel =
      mode === "exam"
        ? "exercise"
        : mode === "admin"
          ? "admin"
          : mode === "tutorial"
            ? "tutorial"
            : mode === "free"
              ? ["exercise", "admin", "tutorial"].includes(get().panel ?? "")
                ? null
                : get().panel
              : get().panel;
    const changed = mode !== get().mode;
    set({
      mode,
      panel,
      ...(changed
        ? {
            selectedFeatureId: null,
            multiSelectedIds: [],
            highlightIds: [],
            measure: emptyMeasure,
            measureUndo: [],
            measureRedo: [],
            viewMode: "2D" as const,
            // a teleport target belongs to the mode it was picked in
            teleport: null,
          }
        : {}),
      examVisibleIds: mode === "exam" ? get().examVisibleIds : null,
      examQuestionKey: mode === "exam" ? get().examQuestionKey : null,
      activeTool: "none",
      // the instructor always sees every object (incl. trainees' answers); free analysis keeps the clean view
      ...(mode === "admin" ? { hiddenFeatureIds: null } : {}),
    });
  },
  examVisibleIds: null,
  adminScope: null,
  examQuestionKey: null,
  showHiddenMarkings: () => set({ hiddenFeatureIds: null }),
  layers: [],
  hiddenLayerIds: new Set<string>(),
  activeLayerId: null,
  activeAttemptId: null,
  referenceOverlay: null,
  panel: loadPanel(),
  camera: null,
  tilesPending: 0,
  sheetExpanded: false,
  fly: null,
  setPanel: (panel) => {
    // the measuring tool works only while its window is open (in an exam it is also shown inside the question):
    // closing the window stops it, so the map never collects points without a visible tool
    const st = get();
    const keepMeasure = panel === "measure" || (st.mode === "exam" && panel === "exercise");
    set(
      st.activeTool === "measure" && !keepMeasure
        ? { panel, activeTool: "none", measure: { ...st.measure, open: false } }
        : { panel },
    );
    try {
      localStorage.setItem(PANEL_KEY, panel ?? "none");
    } catch {
      /* per-viewer convenience only */
    }
  },

  init: async () => {
    // Retries until the local backend answers (it may still be starting up).
    if (initRunning) return;
    initRunning = true;
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const health = await api.health();
          set({ backend: "ok", health });
          break;
        } catch (e) {
          if (attempt === 2) {
            set({ backend: "error" });
            get().notify("error", e instanceof ApiError ? e.message : String(e));
          }
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
      await get().reloadAreas();
    } catch (e) {
      get().notify("error", e instanceof ApiError ? e.message : String(e));
    } finally {
      initRunning = false;
    }
  },

  /**
   * Refresh the area list. `openId` opens that area with all its markings (e.g. right after an import).
   * At start-up the last used area is opened CLEAN: terrain and imagery only, previous markings hidden.
   */
  reloadAreas: async (openId?: string) => {
    const areas = await api.listAreas();
    set({ areas });
    if (openId) return get().activateArea(openId);
    const current = get().activeArea;
    if (current) {
      const refreshed = areas.find((a) => a.id === current.id) ?? null;
      if (refreshed) await get().setActiveArea(refreshed, { keepHidden: true });
      else set({ activeArea: null, dataset: null, features: [], hiddenFeatureIds: null });
      return;
    }
    const last = areas.find((a) => a.is_active) ?? null;
    if (last) await get().setActiveArea(last, { clean: true });
    else set({ activeArea: null, dataset: null, features: [], hiddenFeatureIds: null });
  },

  refreshActiveArea: async () => {
    const current = get().activeArea;
    if (!current) return;
    const [areas, features] = await Promise.all([api.listAreas(), api.areaFeatures(current.id)]);
    const area = areas.find((a) => a.id === current.id) ?? null;
    if (!area) return;
    const dataset =
      area.dataset_id === get().dataset?.id ? get().dataset : area.dataset_id ? await api.getDataset(area.dataset_id) : null;
    set({ areas, activeArea: area, features, dataset });
  },

  setActiveArea: async (area, opts = {}) => {
    const [features, dataset] = await Promise.all([
      api.areaFeatures(area.id),
      area.dataset_id ? api.getDataset(area.dataset_id) : Promise.resolve(null),
    ]);
    const hiddenFeatureIds = opts.clean
      ? new Set(features.map((f) => f.id))
      : opts.keepHidden
        ? get().hiddenFeatureIds
        : null;
    set({
      activeArea: area,
      features,
      dataset,
      hiddenFeatureIds,
      selectedFeatureId: null,
      teleport: null,
      measure: emptyMeasure,
      measureUndo: [],
      measureRedo: [],
    });
    if (opts.clean || opts.keepHidden) {
      if (!dataset) get().notify("warning", "לא הותקנו נתוני גובה ותצלום אמיתיים לאזור זה – השטח מוצג ללא תבליט");
      return;
    }
    const warnings = features.filter((f) => f.role !== "simulation_boundary" && f.containment !== "INSIDE");
    if (warnings.length) get().notify("warning", `${warnings.length} אובייקטים אינם נמצאים במלואם בתוך התיחום`);
    if (!dataset) get().notify("warning", "לא הותקנו נתוני גובה ותצלום אמיתיים לאזור זה – השטח מוצג ללא תבליט");
  },

  activateArea: async (id, opts = {}) => {
    const area = await api.activateArea(id);
    set({ areas: get().areas.map((a) => ({ ...a, is_active: a.id === id })) });
    await get().setActiveArea(area, opts);
  },

  selectFeature: (id) => set({ selectedFeatureId: id, multiSelectedIds: [] }),
  toggleMultiSelect: (id) => {
    const st = get();
    const current = st.multiSelectedIds.length ? st.multiSelectedIds : st.selectedFeatureId ? [st.selectedFeatureId] : [];
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    if (next.length >= 2) set({ multiSelectedIds: next, selectedFeatureId: null });
    else set({ multiSelectedIds: [], selectedFeatureId: next[0] ?? null });
  },
  clearMultiSelect: () => set({ multiSelectedIds: [] }),
  setViewMode: (viewMode) => set({ viewMode }),
  setMorphing: (morphing) => set({ morphing }),
  // stopping the measurement tool closes the current line: measuring again starts a new one
  setTool: (activeTool) =>
    set(activeTool === "measure" || !get().measure.open ? { activeTool } : { activeTool, measure: { ...get().measure, open: false } }),
  setCursor: (cursor) => set({ cursor }),
  setScale: (scale) => set({ scale }),
  setTeleport: (teleport) => set({ teleport }),
  addMeasurePoint: (p) => {
    const m = get().measure;
    const last = m.lines[m.lines.length - 1];
    if (m.open && last) {
      // a changed line: its distance / slope are recomputed on request
      const line = { ...last, points: [...last.points, p], heights: [...last.heights, undefined], results: [], profile: null, error: null };
      set(recorded(get(), { open: true, lines: [...m.lines.slice(0, -1), line] }));
      return { lineId: line.id, index: line.points.length - 1 };
    }
    const line: MeasureLine = { id: measureLineSeq++, points: [p], heights: [undefined], results: [], profile: null, busy: false, error: null };
    set(recorded(get(), { open: true, lines: [...m.lines, line] }));
    return { lineId: line.id, index: 0 };
  },
  finishMeasureLine: () => set(recorded(get(), { ...get().measure, open: false })),
  removeMeasureLine: (id) => {
    const m = get().measure;
    const lines = m.lines.filter((l) => l.id !== id);
    set(recorded(get(), { lines, open: m.open && m.lines[m.lines.length - 1]?.id !== id && lines.length > 0 }));
  },
  clearMeasure: () => {
    if (get().measure.lines.length) set(recorded(get(), emptyMeasure));
  },
  undoMeasure: () => {
    const st = get();
    const prev = st.measureUndo[st.measureUndo.length - 1];
    if (!prev) return false;
    set({ measure: restored(prev, st), measureUndo: st.measureUndo.slice(0, -1), measureRedo: [...st.measureRedo, st.measure] });
    return true;
  },
  redoMeasure: () => {
    const st = get();
    const next = st.measureRedo[st.measureRedo.length - 1];
    if (!next) return false;
    set({ measure: restored(next, st), measureRedo: st.measureRedo.slice(0, -1), measureUndo: [...st.measureUndo, st.measure] });
    return true;
  },
  updateMeasureLine: (id, f) =>
    set({ measure: { ...get().measure, lines: get().measure.lines.map((l) => (l.id === id ? { ...l, ...f(l) } : l)) } }),
  setImportOpen: (importOpen) => set({ importOpen }),
  setDatasetsOpen: (datasetsOpen) => set({ datasetsOpen }),
  notify: (kind, text) => {
    const id = noticeSeq++;
    set({ notices: [...get().notices, { id, kind, text }].slice(-5) });
    if (kind !== "error") setTimeout(() => get().dismiss(id), 6000);
  },
  dismiss: (id) => set({ notices: get().notices.filter((n) => n.id !== id) }),
  upsertFeature: (f) => {
    const list = get().features;
    const i = list.findIndex((x) => x.id === f.id);
    set({ features: i >= 0 ? list.map((x) => (x.id === f.id ? f : x)) : [...list, f] });
  },
  removeFeature: (id) =>
    set({
      features: get().features.filter((x) => x.id !== id),
      selectedFeatureId: get().selectedFeatureId === id ? null : get().selectedFeatureId,
      multiSelectedIds: get().multiSelectedIds.filter((x) => x !== id),
    }),
}));

/** Student-answer features are only visible inside their own attempt. */
export function isFeatureVisible(
  f: Feature,
  attemptId: string | null,
  hidden: Set<string> | null = null,
  examOnly: Set<string> | null = null,
  questionKey: string | null = null,
): boolean {
  if (examOnly) {
    if (f.role === "student_answer")
      return !!attemptId && f.properties?.attempt_id === attemptId && (!questionKey || f.properties?.question_key === questionKey);
    return examOnly.has(f.id);
  }
  if (hidden?.has(f.id)) return false;
  return f.role !== "student_answer" || (!!attemptId && f.properties?.attempt_id === attemptId);
}

/**
 * Which objects belong to a mode, so every mode opens on its own clean map: exam material (question objects,
 * instructor sketches, trainees' answers) only for the instructor (the exam itself shows its own objects); free
 * analysis drawings not in instructor mode; practice drawings only in the tutorial. The boundary and imported
 * data are shared by all modes.
 */
/** Exam material shown in instructor mode: objects the open exam refers to, plus objects drawn for it (``exam_ref``). */
export interface AdminScope {
  token: string | null;
  ids: Set<string>;
}

/**
 * ``admin`` (instructor mode, map and lists): only the exam material of the exam being edited / reviewed
 * (null = no exam open → none). Left out, every exam's material counts (pick lists of the question editor).
 */
export function inModeScope(f: Feature, mode: AppMode, admin?: AdminScope | null): boolean {
  // the fixed area's boundary cannot be changed or deleted: it stays on the server (containment) but is not drawn
  if (f.role === "simulation_boundary") return f.properties?.source !== "fixed_area_seed";
  const tutorial = !!f.properties?.tutorial;
  const exam = f.role === "student_answer" || !!f.properties?.question_object || !!f.properties?.admin_sketch;
  const shared = f.role === "reference" && !exam;
  switch (mode) {
    case "free":
      return !exam && !tutorial;
    case "tutorial":
      return tutorial || shared;
    case "admin":
      if (shared) return true;
      if (!exam) return false;
      if (admin === undefined || f.role === "student_answer") return true; // answers: only the reviewed attempt's
      return !!admin && (admin.ids.has(f.id) || (!!admin.token && f.properties?.exam_ref === admin.token));
    case "exam":
      // an exam shows the boundary / imported data, its question objects and the trainee's own answers – never free
      // analysis or tutorial drawings, nor instructor sketches (each question narrows this further: examVisibleIds)
      return shared || f.role === "student_answer" || !!f.properties?.question_object;
    default:
      return false;
  }
}

/** A fixed simulation area exists: no importing new areas, no switching, no changing its boundary (server-enforced). */
export const selectAreasLocked = (s: { areas: SimulationArea[] }) => s.areas.some((a) => a.is_fixed);
