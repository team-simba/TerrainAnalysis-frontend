import type { MapController } from "./MapController";
import { useApp } from "../state/appStore";

const START_PX = 6;

/**
 * Middle-button (wheel) drag in 2D: the view becomes 3D at once and the same drag tilts / rotates it, exactly like a
 * middle-drag in 3D – one continuous movement. Returns a function that removes the listeners.
 */
export function installWheelTilt(map: MapController): () => void {
  const canvas = map.canvas;
  let held = false;
  let start: { x: number; y: number } | null = null;
  let orbiting = false;

  const down = (e: PointerEvent) => {
    if (e.button !== 1) return;
    held = true;
    if (map.mode === "2D" && !useApp.getState().morphing && useApp.getState().activeArea) {
      start = { x: e.clientX, y: e.clientY };
      e.preventDefault(); // no autoscroll cursor
    }
  };
  const move = (e: PointerEvent) => {
    if (orbiting) {
      map.orbitBy(e.movementX, e.movementY);
      return;
    }
    if (!start || !held) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < START_PX) return;
    const from = start;
    start = null;
    orbiting = map.beginOrbit();
    if (!orbiting) return;
    useApp.getState().setViewMode("3D");
    map.orbitBy(e.clientX - from.x, e.clientY - from.y); // the movement so far, so nothing is lost
  };
  const up = (e: PointerEvent) => {
    if (e.button !== 1) return;
    held = false;
    start = null;
    if (orbiting) map.endOrbit();
    orbiting = false;
  };
  canvas.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  return () => {
    canvas.removeEventListener("pointerdown", down);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
}
