/** App-wide DrawingEngine bound to the backend API and the store. */
import { api } from "../../api/client";
import { useApp } from "../../state/appStore";
import type { Feature } from "../../api/types";
import { DrawingEngine, type CreateInput, type PatchInput } from "./DrawingEngine";

export type FeatureEvent = { type: "upsert"; feature: Feature; created: boolean } | { type: "remove"; id: string };
/** Subscribers (e.g. the exercise session) are told about every feature change made by the engine. */
export const featureEvents = new Set<(e: FeatureEvent) => void>();
const emit = (e: FeatureEvent) => featureEvents.forEach((l) => l(e));

export const drawingEngine = new DrawingEngine(
  {
    create: (i: CreateInput) => api.createFeature({ ...i, source_crs: "EPSG:4326" }),
    update: (id: string, p: PatchInput) => api.patchFeature(id, { ...p }),
    remove: (id: string) => api.deleteFeature(id),
  },
  {
    onUpsert: (f) => {
      const created = !useApp.getState().features.some((x) => x.id === f.id);
      useApp.getState().upsertFeature(f);
      emit({ type: "upsert", feature: f, created });
      if (f.role === "simulation_boundary") void useApp.getState().refreshActiveArea();
    },
    onRemove: (id) => {
      const wasBoundary = useApp.getState().features.find((x) => x.id === id)?.role === "simulation_boundary";
      useApp.getState().removeFeature(id);
      emit({ type: "remove", id });
      if (wasBoundary) void useApp.getState().refreshActiveArea();
    },
    getFeatures: () => useApp.getState().features,
  },
  () => {
    const st = useApp.getState();
    if (st.drawContext) return st.drawContext;
    if (st.mode === "tutorial")
      // practice drawings: marked, and removed when the trainee leaves the tutorial
      return {
        areaId: st.activeArea?.id ?? null,
        role: "annotation",
        // practice drawings go to the active layer like real ones (so layers / styles can be practised on them)
        properties: { tutorial: true, ...(st.activeLayerId ? { layer_id: st.activeLayerId } : {}) },
        labelPrefix: "תרגול",
      };
    return {
      areaId: st.activeArea?.id ?? null,
      role: "annotation",
      properties: st.activeLayerId ? { layer_id: st.activeLayerId } : undefined,
    };
  },
);

useApp.setState({ drawing: drawingEngine.state });
let prevStatus = drawingEngine.state.saveStatus;
drawingEngine.subscribe((s) => {
  useApp.setState({ drawing: s });
  if (s.saveStatus === "error" && prevStatus !== "error" && s.lastError) {
    useApp.getState().notify("error", `שמירה נכשלה: ${s.lastError}`);
  }
  prevStatus = s.saveStatus;
});

// A different simulation area invalidates the undo history.
let lastArea: string | null = null;
useApp.subscribe((s) => {
  const id = s.activeArea?.id ?? null;
  if (id !== lastArea) {
    lastArea = id;
    drawingEngine.clearHistory();
  }
});
