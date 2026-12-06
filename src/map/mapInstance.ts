import type { MapController } from "./MapController";

let current: MapController | null = null;

export const setMap = (m: MapController | null) => {
  current = m;
};
export const getMap = () => current;
