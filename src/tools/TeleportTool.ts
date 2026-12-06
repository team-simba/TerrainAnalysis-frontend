/**
 * TeleportTool – the workflow of spec §6, independent of React.
 *  1. read/validate target  2. coverage check  3. authoritative elevation (backend)
 *  4. switch to 3D and wait for the morph  5. position camera above terrain  6. highlight
 */
import { api, ApiError } from "../api/client";
import type { LonLat } from "../api/types";
import { bboxContains } from "../map/tiling";
import type { MapController } from "../map/MapController";
import { useApp, type CameraPreset, type TeleportState } from "../state/appStore";

export async function teleportTo(map: MapController, target: LonLat, preset: CameraPreset): Promise<TeleportState | null> {
  const st = useApp.getState();
  if (st.morphing) return null;
  const warnings: string[] = [];
  if (!Number.isFinite(target.lon) || !Number.isFinite(target.lat) || Math.abs(target.lat) > 90 || Math.abs(target.lon) > 180) {
    st.notify("error", "קואורדינטת יעד לא תקינה");
    return null;
  }
  const area = st.activeArea;
  if (area && !bboxContains(area.coverage_bbox, target.lon, target.lat)) {
    warnings.push("היעד מחוץ לאזור הכיסוי של אזור הסימולציה");
  }

  let elevation: number | null = null;
  let elevationSource: TeleportState["elevationSource"] = "none";
  try {
    const m = await api.elevation(target, area?.id);
    elevation = m.value;
    elevationSource = "dataset";
    warnings.push(...m.warnings);
  } catch (e) {
    const msg = e instanceof ApiError ? e.message : String(e);
    warnings.push(`גובה מוסמך אינו זמין: ${msg}`);
  }

  st.setMorphing(true);
  try {
    if (map.mode !== "3D") {
      map.enter3D(); // the teleport flight itself moves the camera into the oblique view – one smooth movement
      useApp.getState().setViewMode("3D");
    }
    if (elevation === null) {
      const rendered = map.renderedHeight(target.lon, target.lat);
      if (rendered !== null && useApp.getState().dataset) {
        elevation = rendered;
        elevationSource = "render-mesh-fallback";
        warnings.push("נעשה שימוש בגובה רשת התצוגה (לא מוסמך) למיקום המצלמה בלבד");
      } else {
        elevation = 0;
        warnings.push("אין נתוני גובה – המצלמה ממוקמת ביחס לאליפסואיד (גובה 0)");
      }
    }
    await map.teleport(target, elevation, preset);
    // Clearance check against the authoritative DEM at the final camera position.
    const cam = map.cameraLonLat();
    let camGround: number | null = null;
    try {
      camGround = (await api.elevation(cam, area?.id)).value;
    } catch {
      /* outside coverage / no dataset: fall back to rendered surface */
    }
    if (map.keepCameraAboveTerrain(preset === "oblique" ? 30 : 4, camGround)) {
      warnings.push("גובה המצלמה הוגבה כדי לשמור מרווח מעל פני השטח");
    }
  } finally {
    useApp.getState().setMorphing(false);
  }
  const state: TeleportState = { target, preset, elevation, elevationSource, warnings };
  useApp.getState().setTeleport(state);
  return state;
}

export async function setViewMode(map: MapController, mode: "2D" | "3D"): Promise<void> {
  const st = useApp.getState();
  if (st.morphing || map.mode === mode) return;
  st.setMorphing(true);
  try {
    await map.morphTo(mode);
    st.setViewMode(mode);
  } finally {
    useApp.getState().setMorphing(false);
  }
}
