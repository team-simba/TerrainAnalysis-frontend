import type { Containment, DatasetStatus, Severity } from "../api/types";

export const CONTAINMENT_LABEL: Record<Containment, string> = {
  INSIDE: "בתוך התיחום",
  TOUCHES_BOUNDARY: "נוגע בתיחום",
  PARTIALLY_OUTSIDE: "חורג חלקית",
  OUTSIDE: "מחוץ לתיחום",
  UNKNOWN: "ללא תיחום / לא ידוע",
};

export const CONTAINMENT_CLASS: Record<Containment, string> = {
  INSIDE: "bg-sky-400/12 text-sky-200",
  TOUCHES_BOUNDARY: "bg-amber-400/15 text-amber-200",
  PARTIALLY_OUTSIDE: "bg-orange-400/15 text-orange-200",
  OUTSIDE: "bg-rose-400/15 text-rose-200",
  UNKNOWN: "bg-white/[0.07] text-slate-300",
};

export const STATUS_LABEL: Record<DatasetStatus | "NO_DATASET", string> = {
  DEMO: "DEMO – נתונים סינתטיים",
  UNVERIFIED: "לא מאומת",
  VERIFIED: "מאומת",
  NO_DATASET: "אין מאגר נתונים",
};

/** Neutral glass badge; the status colour is only a small dot (pure-glass UI, no coloured patches). */
const dot = "bg-white/[0.1] text-white/90 ring-1 ring-inset ring-white/15 before:size-1.5 before:rounded-full before:content-['']";
export const STATUS_CLASS: Record<DatasetStatus | "NO_DATASET", string> = {
  DEMO: `${dot} before:bg-fuchsia-300`,
  UNVERIFIED: `${dot} before:bg-amber-300`,
  VERIFIED: `${dot} before:bg-emerald-300`,
  NO_DATASET: `${dot} before:bg-rose-300`,
};

export const SEVERITY_CLASS: Record<Severity, string> = {
  error: "text-rose-300",
  warning: "text-amber-300",
  info: "text-sky-300",
};

export const GEOMETRY_LABEL: Record<string, string> = {
  Point: "נקודה",
  MultiPoint: "רב-נקודה",
  LineString: "קו",
  MultiLineString: "רב-קו",
  Polygon: "פוליגון",
  MultiPolygon: "רב-פוליגון",
};
