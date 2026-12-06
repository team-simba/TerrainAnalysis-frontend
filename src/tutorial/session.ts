/** Tutorial mode state: current lesson, completed lessons, practice drawings and their cleanup. No React. */
import { create } from "zustand";
import { useApp } from "../state/appStore";
import type { LayerStyle } from "../api/types";
import { removeLayer, setLayerStyle } from "../state/layers";
import { drawingEngine } from "../tools/drawing/instance";
import { stopTool } from "../tools/drawing/interaction";
import { baseline, LESSONS, type Baseline } from "./lessons";
import { playAllDone, playLesson, playSuccess } from "./sounds";

interface TutorialState {
  index: number;
  done: Record<string, boolean>;
  base: Baseline | null;
  /** layers that existed before the tutorial: layers created while practising are removed on exit, and styles
   *  changed while practising are put back */
  layersBefore: { id: string; style: LayerStyle }[];
}

export const useTutorial = create<TutorialState>(() => ({ index: 0, done: {}, base: null, layersBefore: [] }));

/** When the open lesson started: its check waits until the camera settles (the map flies to the area on entry). */
let openedAt = 0;
const SETTLE_MS = 2000;
/** After a task succeeds, the "הושלם!" strip stays this long before the lesson window comes back. */
export const RETURN_MS = 1200;
let returnTimer: ReturnType<typeof setTimeout> | null = null;

function cancelReturn() {
  if (returnTimer) clearTimeout(returnTimer);
  returnTimer = null;
}

/** A finished task brings the trainee back to the tutorial window (the next lesson is one click away there). */
function returnToLesson(index: number) {
  cancelReturn();
  returnTimer = setTimeout(() => {
    returnTimer = null;
    const s = useApp.getState();
    if (s.mode !== "tutorial" || useTutorial.getState().index !== index) return;
    stopTool(); // the practice is over: no tool keeps collecting clicks behind the lesson
    if (s.activeTool !== "none") s.setTool("none");
    if (useApp.getState().panel !== "tutorial") useApp.getState().setPanel("tutorial");
  }, RETURN_MS);
}

function openLesson(i: number) {
  const lesson = LESSONS[i];
  if (!lesson) return;
  cancelReturn();
  stopTool();
  openedAt = performance.now();
  useTutorial.setState({ index: i, base: baseline(useApp.getState(), useTutorial.getState().layersBefore.map((l) => l.id)) });
  // the lesson stays on screen until the trainee chooses "לביצוע התרגול" (lesson.go)
  useApp.getState().setPanel("tutorial");
  playLesson();
}

/** Enter tutorial mode on the open area; practice drawings are marked and removed on exit. */
export function startTutorial() {
  const st = useApp.getState();
  st.setMode("tutorial"); // the drawing engine marks practice drawings while in this mode (tools/drawing/instance.ts)
  useTutorial.setState({ done: {}, layersBefore: st.layers.map((l) => ({ id: l.id, style: l.style })) });
  openLesson(0);
}

export function goToLesson(i: number) {
  openLesson(Math.max(0, Math.min(LESSONS.length - 1, i)));
}

/** Practice drawings of the tutorial are deleted when leaving it (they never stay in the area). */
export async function endTutorial() {
  cancelReturn();
  stopTool();
  const practice = useApp.getState().features.filter((f) => f.properties?.tutorial);
  for (const f of practice) {
    // children (line points) go with their parent
    if (useApp.getState().features.some((x) => x.id === f.id)) await drawingEngine.remove(f);
  }
  drawingEngine.clearHistory();
  const before = new Map(useTutorial.getState().layersBefore.map((l) => [l.id, l.style]));
  for (const l of useApp.getState().layers) {
    const style = before.get(l.id);
    if (!style) await removeLayer(l.id);
    else if (JSON.stringify(style) !== JSON.stringify(l.style)) await setLayerStyle(l.id, style);
  }
  useApp.setState({ drawContext: null });
  useTutorial.setState({ base: null });
}

// Mark a lesson as done the moment its task is achieved.
useApp.subscribe((s) => {
  if (s.mode !== "tutorial") return;
  const { index, base, done } = useTutorial.getState();
  const lesson = LESSONS[index];
  if (!lesson || !base || done[lesson.id]) return;
  if (s.camera && (base.height === null || performance.now() - openedAt < SETTLE_MS)) {
    // the map is still reporting its first position / finishing its own flight: measure from where it settles,
    // so only the trainee's own movement completes the task
    if (base.height !== s.camera.height || base.lon !== s.camera.lon || base.lat !== s.camera.lat)
      useTutorial.setState({ base: { ...base, height: s.camera.height, lon: s.camera.lon, lat: s.camera.lat } });
    return;
  }
  if (lesson.done(s, base)) {
    const next = { ...done, [lesson.id]: true };
    useTutorial.setState({ done: next });
    if (LESSONS.every((l) => next[l.id])) playAllDone();
    else playSuccess();
    returnToLesson(index);
  }
});
