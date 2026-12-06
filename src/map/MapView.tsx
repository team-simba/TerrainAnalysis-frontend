import { addMeasurePoint } from "../tools/MeasureTool";
import { useEffect, useRef } from "react";
import { MapController } from "./MapController";
import { setMap } from "./mapInstance";
import { installWheelTilt } from "./wheelTilt";
import { inVisibleLayer } from "../state/layers";
import { inModeScope, isFeatureVisible, useApp } from "../state/appStore";
import { teleportTo } from "../tools/TeleportTool";
import {
  drag,
  handleDrawClick,
  handleDrawCursor,
  handleDrawDoubleClick,
  handleDrawRightClick,
} from "../tools/drawing/interaction";
import type { BBox } from "../api/types";
import type { DrawingState } from "../tools/drawing/DrawingEngine";

function drawingView(d: DrawingState | null) {
  if (!d || d.mode === "idle") return { kind: null, vertices: [], cursor: null, editing: false, editingFeatureId: null };
  if (d.mode === "editing")
    return { kind: d.editing!.kind, vertices: d.vertices, cursor: null, editing: true, editingFeatureId: d.editing!.featureId };
  const kind = d.tool === "LineString" || d.tool === "Polygon" ? d.tool : null;
  return { kind, vertices: d.vertices, cursor: d.cursor, editing: false, editingFeatureId: null };
}

/** Mounts the Cesium viewer and keeps it in sync with the store. No business logic here. */
/** The real data the opening view stays inside: the raster imagery's coverage (none for DEMO / shaded relief). */
function dataOf(s: { dataset: { imagery_kind: string; coverage_bbox: number[] | null } | null; activeArea: { bbox: BBox } | null }): BBox | null {
  if (s.dataset?.imagery_kind !== "raster" || !s.activeArea) return null;
  return s.activeArea.bbox;
}

/** Where the map opens: the area's home view (seed) or the whole area. */
function homeOf(a: { bbox: BBox; home_bbox?: number[] | null }): BBox {
  return (a.home_bbox && a.home_bbox.length === 4 ? a.home_bbox : a.bbox) as BBox;
}

const NONE = new Set<string>();

export function MapView() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current!;
    const map = new MapController(el, {
      onClick: (hit) => {
        const st = useApp.getState();
        if (st.morphing) return;
        if (st.activeTool === "draw" || st.drawing?.mode === "editing") {
          if (handleDrawClick(hit)) return;
        }
        if (st.activeTool === "measure" && hit.position) return void addMeasurePoint(hit.position);
        if (st.activeTool === "teleport-pick" && hit.position) {
          st.setTool("none");
          void teleportTo(map, hit.position, "oblique");
          return;
        }
        if (hit.toggle && hit.featureId && st.mode !== "exam") {
          st.toggleMultiSelect(hit.featureId);
          if (useApp.getState().multiSelectedIds.length >= 2 && st.panel !== "objects") st.setPanel("objects");
        }
        else st.selectFeature(hit.featureId);
      },
      onDoubleClick: (hit) => {
        const st = useApp.getState();
        if (st.morphing) return;
        if (handleDrawDoubleClick()) return;
        // Google-Earth-like: double-click flies towards the point (orbit mode, no active tool).
        if (st.activeTool === "none" && hit.position) map.flyToPoint(hit.position);
      },
      onRightClick: (hit) => {
        if (!useApp.getState().morphing) handleDrawRightClick(hit);
      },
      onDragStart: drag.start,
      onDrag: drag.move,
      onDragEnd: drag.end,
      onCursor: (c) => {
        useApp.getState().setCursor(c);
        handleDrawCursor(c);
      },
      onScale: (s) => useApp.getState().setScale(s),
      onCamera: (camera) => useApp.setState({ camera }),
      onTiles: (pending) => useApp.setState({ tilesPending: pending }),
      onFly: (fly) => useApp.setState({ fly }),
      onTerrainError: (m) => useApp.getState().notify("error", m),
    });
    setMap(map);
    const removeWheelTilt = installWheelTilt(map);
    (window as unknown as { __map: MapController }).__map = map; // e2e/debug hook

    const sync = (s = useApp.getState(), prev?: ReturnType<typeof useApp.getState>) => {
      // every entry into a mode starts from the default view: 2D over the whole area
      if (prev && s.mode !== prev.mode && s.mode !== "home" && s.activeArea) map.resetView(homeOf(s.activeArea), dataOf(s));
      if (!prev || s.activeArea !== prev.activeArea || s.dataset !== prev.dataset) {
        map.setDataset(s.dataset, s.activeArea?.coverage_bbox ?? null);
        map.setZoomOutLimit(s.activeArea?.bbox ?? null);
        if (s.activeArea && s.activeArea.id !== prev?.activeArea?.id) map.resetView(homeOf(s.activeArea), dataOf(s));
      }
      if (
        !prev ||
        s.features !== prev.features ||
        s.activeAttemptId !== prev.activeAttemptId ||
        s.hiddenFeatureIds !== prev.hiddenFeatureIds ||
        s.examVisibleIds !== prev.examVisibleIds ||
        s.adminScope !== prev.adminScope ||
        s.examQuestionKey !== prev.examQuestionKey ||
        s.mode !== prev.mode ||
        s.hiddenLayerIds !== prev.hiddenLayerIds ||
        s.layers !== prev.layers
      ) {
        // in an exam the map shows only what the open question names (none open: only the trainee's own answers)
        const examOnly = s.mode === "exam" ? (s.examVisibleIds ?? NONE) : s.examVisibleIds;
        map.showFeatures(
          s.features.filter(
            (f) =>
              inModeScope(f, s.mode, s.adminScope) &&
              isFeatureVisible(f, s.activeAttemptId, s.hiddenFeatureIds, examOnly, s.examQuestionKey) &&
              (!!examOnly || f.role === "student_answer" || inVisibleLayer(f, s.hiddenLayerIds, s.layers)),
          ),
        );
      }
      if (!prev || s.layers !== prev.layers)
        map.setLayerStyles(Object.fromEntries(s.layers.map((l) => [l.id, l.style])));
      if (
        !prev ||
        s.selectedFeatureId !== prev.selectedFeatureId ||
        s.multiSelectedIds !== prev.multiSelectedIds ||
        s.highlightIds !== prev.highlightIds ||
        s.features !== prev.features
      ) {
        const sel = s.multiSelectedIds.length ? s.multiSelectedIds : s.selectedFeatureId ? [s.selectedFeatureId] : [];
        map.setSelection([...new Set([...sel, ...s.highlightIds])]);
      }
      if (!prev || s.measure.lines !== prev.measure.lines) map.setMeasureLines(s.measure.lines);
      if (prev && s.teleport !== prev.teleport && !s.teleport) map.setTeleportMarker(null);
      if (!prev || s.referenceOverlay !== prev.referenceOverlay) map.setOverlay(s.referenceOverlay);
      if (!prev || s.drawing !== prev.drawing || s.features !== prev.features) map.setDrawing(drawingView(s.drawing));
    };
    sync();
    const unsub = useApp.subscribe((s, prev) => sync(s, prev));
    return () => {
      unsub();
      removeWheelTilt();
      setMap(null);
      map.destroy();
    };
  }, []);

  return <div ref={ref} className="absolute inset-0" data-testid="map" />;
}
