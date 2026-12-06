/**
 * Routes map input to the DrawingEngine (kept outside React components).
 */
import type { Feature, LonLat, Position } from "../../api/types";
import type { HandleHit, MapHit } from "../../map/MapController";
import { inModeScope, useApp } from "../../state/appStore";
import { inVisibleLayer, layerOf } from "../../state/layers";
import { nearestOnPolyline } from "./geometry";
import { drawingEngine as engine } from "./instance";
import type { ToolKind } from "./DrawingEngine";
import { redoMeasure, undoMeasure } from "../MeasureTool";

const HIT_PX = 14;
const pos = (p: LonLat): Position => [p.lon, p.lat];

export function snapToleranceM(metersPerPixel: number | null): number {
  const m = (metersPerPixel ?? 1) * HIT_PX;
  return Math.min(1000, Math.max(0.5, m));
}

/** Closest line feature to a map position within the pixel tolerance. */
export function findLineNear(features: Feature[], p: Position, toleranceM: number): Feature | null {
  let best: { f: Feature; d: number } | null = null;
  for (const f of features) {
    if (f.geometry_geojson?.type !== "LineString") continue;
    const { distM } = nearestOnPolyline(f.geometry_geojson.coordinates, p);
    if (distM <= toleranceM && (!best || distM < best.d)) best = { f, d: distM };
  }
  return best?.f ?? null;
}

export function startTool(tool: ToolKind) {
  const st = useApp.getState();
  st.setTool("draw");
  engine.activate(tool);
  if (tool === "LinePoint") {
    const sel = st.features.find((f) => f.id === st.selectedFeatureId);
    if (sel?.geometry_geojson?.type === "LineString") engine.setLineTarget(sel.id);
  }
}

export function stopTool() {
  engine.deactivate();
  useApp.setState({ drawContext: null });
  if (useApp.getState().activeTool === "draw") useApp.getState().setTool("none");
}

/** Returns true when the click was consumed by the drawing tools. */
export function handleDrawClick(hit: MapHit): boolean {
  const s = engine.state;
  if (s.mode === "editing") {
    if (hit.handle?.type === "m" && hit.position) {
      engine.insertVertex(hit.handle.index, pos(hit.position));
    }
    return true; // clicks never change selection while editing
  }
  if (s.mode !== "drawing" || !hit.position) return s.mode === "drawing";
  const p = pos(hit.position);
  if (s.tool === "LinePoint") {
    const st = useApp.getState();
    // only lines shown in this mode, in visible layers – and in the layer the new point goes to
    const shown = st.features.filter((f) => inModeScope(f, st.mode, st.adminScope) && inVisibleLayer(f, st.hiddenLayerIds, st.layers));
    const layer = engine.currentContext().properties?.layer_id;
    const sameLayer = (f: Feature) => typeof layer !== "string" || layerOf(f) === layer;
    const tol = snapToleranceM(hit.metersPerPixel);
    const picked = hit.featureId ? shown.find((f) => f.id === hit.featureId) : null;
    const line =
      picked?.geometry_geojson?.type === "LineString" && sameLayer(picked) ? picked : findLineNear(shown.filter(sameLayer), p, tol);
    if (!line) {
      const other = picked?.geometry_geojson?.type === "LineString" ? picked : findLineNear(shown, p, tol);
      const name = st.layers.find((l) => l.id === layer)?.name;
      st.notify(
        "warning",
        other
          ? `הקו "${other.label}" נמצא בשכבה אחרת – נקודה על קו נוספת רק לקו בשכבה הפעילה${name ? ` ("${name}")` : ""}`
          : "לחצו סמוך לקו כדי להוסיף עליו נקודה",
      );
      return true;
    }
    engine.setLineTarget(line.id);
    void engine.addVertex(p, { lineId: line.id, snapToleranceM: tol });
    return true;
  }
  void engine.addVertex(p);
  return true;
}

export function handleDrawDoubleClick(): boolean {
  const s = engine.state;
  if (s.mode !== "drawing" || (s.tool !== "LineString" && s.tool !== "Polygon")) return false;
  void engine.finish({ dropLast: true });
  return true;
}

export function handleDrawRightClick(hit: MapHit): boolean {
  const s = engine.state;
  if (s.mode === "editing" && hit.handle?.type === "v") {
    engine.removeVertex(hit.handle.index);
    return true;
  }
  if (s.mode === "drawing") {
    engine.removeLastVertex();
    return true;
  }
  return false;
}

export const drag = {
  start: (h: NonNullable<HandleHit>) => engine.state.mode === "editing" && h.type === "v",
  move: (i: number, p: LonLat) => engine.moveVertex(i, pos(p)),
  end: () => undefined,
};

export function handleDrawCursor(p: LonLat | null) {
  if (engine.state.mode === "drawing") engine.moveCursor(p ? pos(p) : null);
}

/** Keyboard shortcuts. Returns true if handled. */
export function handleDrawKey(e: KeyboardEvent): boolean {
  const target = e.target as HTMLElement | null;
  const typing = !!target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.tagName === "SELECT");
  const s = engine.state;
  const mod = e.ctrlKey || e.metaKey;
  // while the measuring tool is on, undo / redo act on the measurement, not on the drawings
  const measuring = useApp.getState().activeTool === "measure";
  if (mod && !typing && (e.key === "z" || e.key === "Z") && !e.shiftKey) {
    if (measuring) undoMeasure();
    else void engine.undo();
    return true;
  }
  if (mod && !typing && (e.key === "y" || e.key === "Y" || ((e.key === "z" || e.key === "Z") && e.shiftKey))) {
    if (measuring) redoMeasure();
    else void engine.redo();
    return true;
  }
  if (typing) return false;
  if (e.key === "Escape") {
    if (s.mode === "editing") engine.cancelEdit();
    else if (s.mode === "drawing" && s.vertices.length) engine.cancelDraft();
    else if (s.mode === "drawing") stopTool();
    else return false;
    return true;
  }
  if (e.key === "Enter") {
    if (s.mode === "editing") void engine.commitEdit({ snapToleranceM: 1000 });
    else if (s.mode === "drawing") void engine.finish();
    else return false;
    return true;
  }
  if (e.key === "Backspace" && s.mode === "drawing") {
    engine.removeLastVertex();
    return true;
  }
  return false;
}
