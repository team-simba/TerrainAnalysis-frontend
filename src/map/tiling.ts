import type { BBox } from "../api/types";

/** Bounds [west, south, east, north] of a Cesium GeographicTilingScheme tile (2×1 at level 0). */
export function geographicTileBounds(z: number, x: number, y: number): BBox {
  const size = 180 / 2 ** z;
  const west = -180 + x * size;
  const north = 90 - y * size;
  return [west, north - size, west + size, north];
}

export function bboxIntersects(a: BBox, b: BBox): boolean {
  return !(a[2] < b[0] || a[0] > b[2] || a[3] < b[1] || a[1] > b[3]);
}

export function bboxContains(b: BBox, lon: number, lat: number): boolean {
  return lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3];
}
