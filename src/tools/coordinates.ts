/**
 * Coordinate entry parsing. The axis order is ALWAYS explicit in the UI:
 * - "wgs84-latlon": "lat, lon" in decimal degrees (EPSG:4326)
 * - "utm":          "[zone] E N" in metres (UTM, WGS84). The zone is explicit: typed ("36N 712345 3612345";
 *                   MGRS band letters C–M = south, N–X = north) or, when omitted, the zone of the open area – shown in
 *                   the field's placeholder. Transformed by the backend (EPSG:326zz / 327zz).
 * Nothing is guessed: an ambiguous or out-of-range input is rejected.
 */

export type CoordinateFormat = "wgs84-latlon" | "utm";

export const COORDINATE_FORMATS: { id: CoordinateFormat; label: string; crs: string; placeholder: string }[] = [
  { id: "wgs84-latlon", label: "WGS84 – רוחב, אורך", crs: "EPSG:4326", placeholder: "32.680000, 35.120000" },
  { id: "utm", label: "UTM – אזור, E, N (מטרים)", crs: "UTM", placeholder: "36N 712345 3612345" },
];

export interface UtmZone {
  zone: number;
  north: boolean;
}

/** UTM zone containing a lon/lat (standard 6° zones). */
export function utmZoneOf(lon: number, lat: number): UtmZone {
  return { zone: Math.min(60, Math.max(1, Math.floor((lon + 180) / 6) + 1)), north: lat >= 0 };
}

export const utmEpsg = (z: UtmZone) => `EPSG:${z.north ? 326 : 327}${String(z.zone).padStart(2, "0")}`;
export const utmLabel = (z: UtmZone) => `${z.zone}${z.north ? "N" : "S"}`;

export type UtmResult = { ok: true; crs: string; zone: UtmZone; e: number; n: number } | { ok: false; error: string };

/** Parse "[zone] E N" – e.g. "36N 712345 3612345", "36R 712345, 3612345", or "712345 3612345" with ``fallback``. */
export function parseUtm(text: string, fallback: UtmZone | null): UtmResult {
  const parts = text.trim().split(/[\s,;]+/).filter(Boolean);
  let zone = fallback;
  if (parts.length === 3) {
    const m = parts[0].match(/^(\d{1,2})([A-Za-z])?$/);
    if (!m) return { ok: false, error: "אזור UTM לא תקין (לדוגמה 36N)" };
    const z = Number(m[1]);
    if (z < 1 || z > 60) return { ok: false, error: "אזור UTM חייב להיות בין 1 ל-60" };
    const band = (m[2] ?? "N").toUpperCase();
    if (!"CDEFGHJKLMNPQRSTUVWX".includes(band) && band !== "S") return { ok: false, error: "אות אזור UTM לא תקינה" };
    // "S" alone means south hemisphere; MGRS bands C–M are south, N–X north
    const north = band === "S" ? false : band >= "N";
    zone = { zone: z, north };
    parts.shift();
  } else if (parts.length !== 2) {
    return { ok: false, error: "יש להזין אזור, E ו-N (לדוגמה 36N 712345 3612345)" };
  }
  if (!zone) return { ok: false, error: "יש לציין אזור UTM (לדוגמה 36N)" };
  const [e, n] = parts.map(Number);
  if (!Number.isFinite(e) || !Number.isFinite(n)) return { ok: false, error: "ערך לא מספרי" };
  if (e < 100_000 || e > 900_000) return { ok: false, error: "E (מזרח) ב-UTM חייב להיות בין 100,000 ל-900,000 מ'" };
  if (n < 0 || n > 10_000_000) return { ok: false, error: "N (צפון) ב-UTM חייב להיות בין 0 ל-10,000,000 מ'" };
  return { ok: true, crs: utmEpsg(zone), zone, e, n };
}

export type ParseResult = { ok: true; a: number; b: number } | { ok: false; error: string };

export function parsePair(text: string): ParseResult {
  const parts = text
    .trim()
    .split(/[\s,;]+/)
    .filter(Boolean);
  if (parts.length !== 2) return { ok: false, error: "יש להזין בדיוק שני ערכים מספריים" };
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n))) return { ok: false, error: "ערך לא מספרי" };
  return { ok: true, a: nums[0], b: nums[1] };
}

export type LonLatResult = { ok: true; lon: number; lat: number } | { ok: false; error: string };

/** Parse WGS84 "lat, lon". */
export function parseLatLon(text: string): LonLatResult {
  const r = parsePair(text);
  if (!r.ok) return r;
  const lat = r.a;
  const lon = r.b;
  if (lat < -90 || lat > 90) return { ok: false, error: "קו רוחב חייב להיות בין ‎-90‎ ל-90" };
  if (lon < -180 || lon > 180) return { ok: false, error: "קו אורך חייב להיות בין ‎-180‎ ל-180" };
  return { ok: true, lon, lat };
}

export function formatLatLon(lon: number, lat: number, digits = 6): string {
  return `${lat.toFixed(digits)}, ${lon.toFixed(digits)}`;
}

export function formatDistance(m: number): string {
  if (!Number.isFinite(m)) return "—";
  return m >= 1000 ? `${(m / 1000).toFixed(3)} ק״מ` : `${m.toFixed(2)} מ׳`;
}
