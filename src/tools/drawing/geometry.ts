/**
 * Pure geometry helpers for the drawing tools (no Cesium).
 * Validation here is only for immediate feedback; the backend re-validates authoritatively.
 */
import type { Position } from "../../api/types";

export type DrawKind = "Point" | "LineString" | "Polygon";

/** Shortest round-trip decimal representation: no precision is lost in WKT. */
const num = (n: number) => {
  if (!Number.isFinite(n)) throw new Error("non-finite coordinate");
  return String(n);
};
const pos = (p: Position) => `${num(p[0])} ${num(p[1])}`;

/** WKT for a drawn geometry. Polygon vertices are the open ring; the closing vertex is appended here. */
export function toWkt(kind: DrawKind, vertices: Position[]): string {
  if (kind === "Point") return `POINT(${pos(vertices[0])})`;
  if (kind === "LineString") return `LINESTRING(${vertices.map(pos).join(", ")})`;
  const ring = [...vertices, vertices[0]];
  return `POLYGON((${ring.map(pos).join(", ")}))`;
}

/** Open vertex list of a GeoJSON geometry that the drawing tools can edit (null = not editable). */
export function editableVertices(g: { type: string; coordinates: unknown }): { kind: DrawKind; vertices: Position[] } | null {
  if (g.type === "Point") return { kind: "Point", vertices: [g.coordinates as Position] };
  if (g.type === "LineString") return { kind: "LineString", vertices: [...(g.coordinates as Position[])] };
  if (g.type === "Polygon") {
    const rings = g.coordinates as Position[][];
    if (rings.length !== 1) return null; // holes: edited only through import for now
    return { kind: "Polygon", vertices: rings[0].slice(0, -1) };
  }
  return null;
}

const same = (a: Position, b: Position) => a[0] === b[0] && a[1] === b[1];

function orient(a: Position, b: Position, c: Position) {
  const v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  return v > 0 ? 1 : v < 0 ? -1 : 0;
}

function onSegment(a: Position, b: Position, p: Position) {
  return (
    Math.min(a[0], b[0]) <= p[0] && p[0] <= Math.max(a[0], b[0]) && Math.min(a[1], b[1]) <= p[1] && p[1] <= Math.max(a[1], b[1])
  );
}

export function segmentsIntersect(a: Position, b: Position, c: Position, d: Position): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a, b, c)) return true;
  if (o2 === 0 && onSegment(a, b, d)) return true;
  if (o3 === 0 && onSegment(c, d, a)) return true;
  if (o4 === 0 && onSegment(c, d, b)) return true;
  return false;
}

/** True when the closed ring (open vertex list) has non-adjacent edges that intersect. */
export function ringSelfIntersects(vertices: Position[]): boolean {
  const n = vertices.length;
  for (let i = 0; i < n; i++) {
    const a = vertices[i];
    const b = vertices[(i + 1) % n];
    for (let j = i + 1; j < n; j++) {
      if (j === i || (j + 1) % n === i || j === (i + 1) % n) continue; // adjacent edges share a vertex
      if (segmentsIntersect(a, b, vertices[j], vertices[(j + 1) % n])) return true;
    }
  }
  return false;
}

export function ringArea(vertices: Position[]): number {
  let s = 0;
  for (let i = 0; i < vertices.length; i++) {
    const [x1, y1] = vertices[i];
    const [x2, y2] = vertices[(i + 1) % vertices.length];
    s += x1 * y2 - x2 * y1;
  }
  return Math.abs(s) / 2;
}

function distinct(vertices: Position[]) {
  return vertices.filter((v, i) => i === 0 || !same(v, vertices[i - 1]));
}

/** Hebrew error message for an invalid draft, or null when it may be submitted. */
export function validateDraft(kind: DrawKind, vertices: Position[]): string | null {
  const v = distinct(vertices);
  if (kind === "Point") return v.length === 1 ? null : "נדרשת נקודה אחת";
  if (kind === "LineString") return v.length >= 2 ? null : "קו דורש לפחות שני קודקודים שונים";
  const ring = v.length > 1 && same(v[0], v[v.length - 1]) ? v.slice(0, -1) : v;
  if (ring.length < 3) return "פוליגון דורש לפחות שלושה קודקודים שונים";
  // a self-intersecting polygon (bow-tie) is allowed and kept as drawn; its signed area may be zero, so the
  // zero-area check only applies to simple rings
  if (!ringSelfIntersects(ring) && ringArea(ring) === 0) return "לפוליגון שטח אפס";
  return null;
}

export function minVertices(kind: DrawKind) {
  return kind === "Point" ? 1 : kind === "LineString" ? 2 : 3;
}

/** Approximate metres between two lon/lat points (preview/hit-testing only; never a measurement). */
export function approxDistanceM(a: Position, b: Position): number {
  const R = 6378137;
  const lat = ((a[1] + b[1]) / 2) * (Math.PI / 180);
  const dx = (b[0] - a[0]) * (Math.PI / 180) * Math.cos(lat) * R;
  const dy = (b[1] - a[1]) * (Math.PI / 180) * R;
  return Math.hypot(dx, dy);
}

/** Nearest position on a polyline (local equirectangular approximation, preview only). */
export function nearestOnPolyline(line: Position[], p: Position): { point: Position; distM: number; segment: number } {
  const k = Math.cos((p[1] * Math.PI) / 180);
  let best = { point: line[0], distM: Infinity, segment: 0 };
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, ay] = line[i];
    const [bx, by] = line[i + 1];
    const dx = (bx - ax) * k;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (((p[0] - ax) * k) * dx + (p[1] - ay) * dy) / len2));
    const q: Position = [ax + (bx - ax) * t, ay + (by - ay) * t];
    const d = approxDistanceM(p, q);
    if (d < best.distM) best = { point: q, distM: d, segment: i };
  }
  return best;
}

export function midpoint(a: Position, b: Position): Position {
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}
