/**
 * Display classes for slope colouring of a measured profile.
 * These are visual bands only – the slope values themselves come from the backend (original DEM).
 */
export interface SlopeClass {
  id: string;
  label: string;
  /** Upper bound (exclusive) of |slope| in percent; Infinity for the last class. */
  maxPercent: number;
  color: string;
}

export const SLOPE_CLASSES: SlopeClass[] = [
  { id: "flat", label: "0–5%", maxPercent: 5, color: "#4ade80" },
  { id: "gentle", label: "5–10%", maxPercent: 10, color: "#c4e45c" },
  { id: "moderate", label: "10–20%", maxPercent: 20, color: "#facc15" },
  { id: "steep", label: "20–35%", maxPercent: 35, color: "#fb923c" },
  { id: "very-steep", label: "מעל 35%", maxPercent: Infinity, color: "#ef4444" },
];

export function slopeClassIndex(slopePercent: number): number {
  const a = Math.abs(slopePercent);
  const i = SLOPE_CLASSES.findIndex((c) => a < c.maxPercent);
  return i === -1 ? SLOPE_CLASSES.length - 1 : i;
}

export interface ProfileSample {
  d: number;
  lon: number;
  lat: number;
  h: number;
}

export interface ProfileData {
  samples: ProfileSample[];
  slopes: number[];
  maxAbs: number;
  meanAbs: number;
  lengthM: number;
  stepM: number;
  minH: number;
  maxH: number;
}

/** Parse the backend `/measure/profile` details payload (throws if malformed). */
export function parseProfile(details: Record<string, unknown>): ProfileData {
  const samples = details.samples as ProfileSample[] | undefined;
  const slopes = details.segment_slopes_percent as number[] | undefined;
  if (!Array.isArray(samples) || !Array.isArray(slopes) || slopes.length !== Math.max(0, samples.length - 1))
    throw new Error("פרופיל לא תקין מהשרת");
  return {
    samples,
    slopes,
    maxAbs: Number(details.max_abs_slope_percent),
    meanAbs: Number(details.mean_abs_slope_percent),
    lengthM: Number(details.length_m),
    stepM: Number(details.sample_step_m),
    minH: Number(details.min_elevation_m),
    maxH: Number(details.max_elevation_m),
  };
}

/** Consecutive runs of samples with the same slope class (runs share their boundary sample). */
export interface SlopeRun {
  classIndex: number;
  /** Indices into samples, inclusive. */
  from: number;
  to: number;
}

export function slopeRuns(slopes: number[]): SlopeRun[] {
  const runs: SlopeRun[] = [];
  slopes.forEach((s, i) => {
    const c = slopeClassIndex(s);
    const last = runs[runs.length - 1];
    if (last && last.classIndex === c) last.to = i + 1;
    else runs.push({ classIndex: c, from: i, to: i + 1 });
  });
  return runs;
}

/** Share of the profile length in each class (0..1), by horizontal distance. */
export function classShares(p: ProfileData): number[] {
  const shares = SLOPE_CLASSES.map(() => 0);
  const total = p.samples.length > 1 ? p.samples[p.samples.length - 1].d - p.samples[0].d : 0;
  if (total <= 0) return shares;
  p.slopes.forEach((s, i) => {
    shares[slopeClassIndex(s)] += (p.samples[i + 1].d - p.samples[i].d) / total;
  });
  return shares;
}
