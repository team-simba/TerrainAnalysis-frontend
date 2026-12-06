/**
 * Measurement workflow: points are collected on the map, values come from the backend only.
 *
 * Every point gets its height at once (original DEM). Points form separate lines: a line stays open until it is
 * finished ("קו חדש") or the tool is stopped; the next point then starts a new line. Distance, slope and the slope
 * profile are computed per line.
 */
import { api, ApiError } from "../api/client";
import type { LonLat, Measurement } from "../api/types";
import { useApp } from "../state/appStore";
import { parseProfile, type ProfileData } from "./slopeClasses";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

/** A click on the map with the measurement tool: add the point and fetch its height. */
export async function addMeasurePoint(p: LonLat): Promise<void> {
  const { lineId, index } = useApp.getState().addMeasurePoint(p);
  await fetchHeight(lineId, index, p);
}

/** Points whose height is being fetched now. */
const pending = new WeakSet<LonLat>();

async function fetchHeight(lineId: number, index: number, p: LonLat): Promise<void> {
  if (pending.has(p)) return;
  pending.add(p);
  const st = useApp.getState();
  let height: Measurement | null = null;
  try {
    height = await api.elevation(p, st.activeArea?.id);
  } catch (e) {
    st.notify("error", `גובה בנקודה: ${msg(e)}`);
  } finally {
    pending.delete(p);
  }
  // the point may have been removed meanwhile (line deleted / cleared / undone)
  useApp.getState().updateMeasureLine(lineId, (l) =>
    l.points[index] === p ? { heights: l.heights.map((h, i) => (i === index ? height : h)) } : {},
  );
}

/** Undo the last measurement change (a point, "קו חדש", deleting a line, clearing). Ctrl+Z while measuring. */
export function undoMeasure(): boolean {
  const ok = useApp.getState().undoMeasure();
  if (ok) refillHeights();
  return ok;
}

export function redoMeasure(): boolean {
  const ok = useApp.getState().redoMeasure();
  if (ok) refillHeights();
  return ok;
}

/** A point brought back by undo / redo whose height answer arrived while it was gone gets it again. */
function refillHeights() {
  for (const line of useApp.getState().measure.lines)
    line.points.forEach((p, i) => {
      if (line.heights[i] === undefined) void fetchHeight(line.id, i, p);
    });
}

/** Distance, average slope and slope profile of one line (two points or more). */
export async function measureLine(lineId: number): Promise<void> {
  const st = useApp.getState();
  const line = st.measure.lines.find((l) => l.id === lineId);
  if (!line || line.points.length < 2) return;
  const pts = line.points;
  const areaId = st.activeArea?.id;
  st.updateMeasureLine(lineId, () => ({ busy: true, error: null, results: [], profile: null }));
  const results: { label: string; m: Measurement }[] = [];
  const errors: string[] = [];
  let profile: ProfileData | null = null;
  const attempt = async (label: string, fn: () => Promise<Measurement>) => {
    try {
      results.push({ label, m: await fn() });
    } catch (e) {
      errors.push(`${label}: ${msg(e)}`);
    }
  };
  await attempt("מרחק בין הנקודות", () => api.distance(pts, "surface", areaId));
  await attempt("שיפוע ממוצע (נקודה ראשונה ← אחרונה)", () => api.slope(pts[0], pts[pts.length - 1], areaId));
  try {
    profile = parseProfile((await api.profile(pts, areaId)).details);
  } catch (e) {
    errors.push(`פרופיל שיפועים: ${msg(e)}`);
  }
  // ignore a stale answer if the line changed meanwhile
  useApp.getState().updateMeasureLine(lineId, (l) =>
    l.points !== pts ? { busy: false } : { busy: false, results, profile, error: errors.length ? errors.join("\n") : null },
  );
}
