/** Minimal WKT → GeoJSON parser for display overlays (POINT, LINESTRING, POLYGON). Display only. */
import type { GeoJsonGeometry, Position } from "../api/types";

const pair = (s: string): Position => {
  const [x, y] = s.trim().split(/\s+/).map(Number);
  if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error("bad coordinate");
  return [x, y];
};

export function parseWkt(wkt: string): GeoJsonGeometry | null {
  const m = wkt.trim().match(/^(POINT|LINESTRING|POLYGON)\s*\((.*)\)$/is);
  if (!m) return null;
  const type = m[1].toUpperCase();
  const body = m[2].trim();
  try {
    if (type === "POINT") return { type: "Point", coordinates: pair(body) };
    if (type === "LINESTRING") return { type: "LineString", coordinates: body.split(",").map(pair) };
    const rings = body.match(/\(([^()]*)\)/g)?.map((r) => r.slice(1, -1).split(",").map(pair));
    return rings?.length ? { type: "Polygon", coordinates: rings } : null;
  } catch {
    return null;
  }
}

/** Split a top-level WKT list "(a), (b)" into its parenthesised items (without the outer parentheses). */
function topLevelItems(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "(") {
      if (depth === 0) start = i + 1;
      depth++;
    } else if (c === ")") {
      depth--;
      if (depth === 0 && start >= 0) out.push(body.slice(start, i));
    }
  }
  return out;
}

/**
 * WKT → its single parts (POINT / LINESTRING / POLYGON). MULTI* geometries (an answer made of several objects)
 * become one entry per part. Display only.
 */
export function wktParts(wkt: string): GeoJsonGeometry[] {
  const gc = wkt.trim().match(/^GEOMETRYCOLLECTION\s*\((.*)\)$/is);
  if (gc) return splitCollection(gc[1]).flatMap((w) => wktParts(w));
  const m = wkt.trim().match(/^(MULTIPOINT|MULTILINESTRING|MULTIPOLYGON)\s*\((.*)\)$/is);
  if (!m) {
    const g = parseWkt(wkt);
    return g ? [g] : [];
  }
  const type = m[1].toUpperCase();
  const body = m[2].trim();
  try {
    if (type === "MULTIPOINT") {
      // both "MULTIPOINT((1 2), (3 4))" and "MULTIPOINT(1 2, 3 4)"
      const items = body.includes("(") ? topLevelItems(body) : body.split(",");
      return items.map((s) => ({ type: "Point", coordinates: pair(s) }) as GeoJsonGeometry);
    }
    if (type === "MULTILINESTRING")
      return topLevelItems(body).map((s) => ({ type: "LineString", coordinates: s.split(",").map(pair) }) as GeoJsonGeometry);
    return topLevelItems(body)
      .map((p) => parseWkt(`POLYGON(${p})`))
      .filter((g): g is GeoJsonGeometry => !!g);
  } catch {
    return [];
  }
}

/** Members of a GEOMETRYCOLLECTION body: "POINT (1 2), LINESTRING (…)" → ["POINT (1 2)", "LINESTRING (…)"]. */
function splitCollection(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (c === "(") depth++;
    else if (c === ")") depth--;
    else if (c === "," && depth === 0) {
      out.push(body.slice(start, i).trim());
      start = i + 1;
    }
  }
  if (body.slice(start).trim()) out.push(body.slice(start).trim());
  return out;
}

const coords = (p: Position) => `${p[0]} ${p[1]}`;

/** Single parts of one kind → WKT (one part as itself, several as MULTI*). */
export function partsToWkt(parts: GeoJsonGeometry[]): string | null {
  if (!parts.length) return null;
  const ring = (r: Position[]) => `(${r.map(coords).join(", ")})`;
  const one = (g: GeoJsonGeometry): string =>
    g.type === "Point"
      ? `(${coords(g.coordinates)})`
      : g.type === "LineString"
        ? ring(g.coordinates)
        : g.type === "Polygon"
          ? `(${g.coordinates.map(ring).join(", ")})`
          : "";
  const t = parts[0].type;
  if (parts.some((p) => p.type !== t))
    // several kinds (mixed answer): a collection of single parts
    return `GEOMETRYCOLLECTION(${parts.map((p) => `${p.type.toUpperCase()}${one(p)}`).join(", ")})`;
  if (parts.length === 1) return `${t.toUpperCase()}${one(parts[0])}`;
  return `MULTI${t.toUpperCase()}(${parts.map(one).join(", ")})`;
}
