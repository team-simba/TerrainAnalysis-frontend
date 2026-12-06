import type { CommitResult, Dataset, Feature, Health, ImportOptions, Layer, LayerScope, LayerStyle, LonLat, Measurement, Preview, SimulationArea, UploadResult } from "./types";
import type {
  Answer,
  AnswerStatus,
  AnswerValue,
  Attempt,
  AttemptSummary,
  Exercise,
  ExerciseVersion,
  IntroVideoInfo,
  Results,
  VerifyResult,
} from "../exercises/types";

/** The API on the same server (desktop program, local network). A UI hosted elsewhere (e.g. Vercel) is built with
 *  VITE_API_BASE = the server's address, e.g. https://terrain-api.onrender.com */
const API_ORIGIN = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE ?? "").replace(/\/+$/, "");
export const API_BASE = `${API_ORIGIN}/api/v1`;
/** Example workbook in the import format; with an area it uses that area's boundary (lands on the same terrain). */
export const importTemplateUrl = (areaId?: string | null) =>
  `${API_BASE}/imports/template${areaId ? `?area_id=${encodeURIComponent(areaId)}` : ""}`;

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

/** The help box ("?"): written by the instructor (``/admin/help``), read by everyone. */
export type HelpFileKind = "presentation" | "video";
export interface HelpFileInfo {
  name: string;
  content_type: string;
  size: number;
}
export interface HelpContent {
  title: string;
  text: string;
  contact: string;
  presentation: HelpFileInfo | null;
  video: HelpFileInfo | null;
}

/** Instructor session token (set by the admin login); sent only to this local backend. */
let adminToken: string | null = null;
export function setAdminToken(token: string | null) {
  adminToken = token;
}

/**
 * This browser's device id: the drawings and layers a user makes belong to the device they were made on (the server
 * shows them to that device only – D-069). Random, kept in this browser; never anything personal.
 */
const CLIENT_KEY = "ta.client";
function newClientId(): string {
  // randomUUID exists only on https / localhost; a phone opening the server by its LAN address (http) has only
  // getRandomValues
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}
let clientId: string | null = null;
export function deviceId(): string {
  if (clientId) return clientId;
  try {
    clientId = localStorage.getItem(CLIENT_KEY);
    if (!clientId || !/^[A-Za-z0-9-]{8,64}$/.test(clientId)) {
      clientId = newClientId();
      localStorage.setItem(CLIENT_KEY, clientId);
    }
  } catch {
    clientId = clientId ?? newClientId(); // storage unavailable: this visit only
  }
  return clientId;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  const headers = new Headers(init?.headers);
  if (adminToken) headers.set("X-Admin-Token", adminToken);
  headers.set("X-TA-Client", deviceId());
  try {
    res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(0, "backend_unreachable", "השרת המקומי אינו זמין. ודאו שהשירות פועל");
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body?.error;
    throw new ApiError(res.status, err?.code ?? "http_error", err?.message ?? `שגיאת שרת (${res.status})`, err?.details);
  }
  return body as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  health: () => request<Health>("/health"),
  listAreas: () => request<SimulationArea[]>("/simulation-areas"),
  activateArea: (id: string) => request<SimulationArea>(`/simulation-areas/${id}/activate`, { method: "POST" }),
  areaFeatures: (id: string) => request<Feature[]>(`/simulation-areas/${id}/features`),
  listDatasets: () => request<Dataset[]>("/datasets"),
  getDataset: (id: string) => request<Dataset>(`/datasets/${id}`),
  scanDatasets: () => request<{ registered: Dataset[]; errors: { folder: string; message: string }[] }>("/datasets/scan", { method: "POST" }),
  upload: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<UploadResult>("/imports/upload", { method: "POST", body: fd });
  },
  preview: (opts: ImportOptions) => request<Preview>("/imports/preview", json("POST", opts)),
  commit: (opts: ImportOptions & { area_name?: string | null; coverage_buffer_m?: number | null }) =>
    request<CommitResult>("/imports/commit", json("POST", opts)),
  createFeature: (body: Record<string, unknown>) => request<Feature>("/features", json("POST", body)),
  patchFeature: (id: string, body: Record<string, unknown>) => request<Feature>(`/features/${id}`, json("PATCH", body)),
  deleteFeature: (id: string) => request<void>(`/features/${id}`, { method: "DELETE" }),
  /** ``personal``: this device's layers; ``shared``: the instructor's layers for exam material. */
  listLayers: (areaId: string, scope: LayerScope = "personal") =>
    request<Layer[]>(`/simulation-areas/${areaId}/layers?scope=${scope}`),
  createLayer: (areaId: string, name: string, scope: LayerScope = "personal") =>
    request<Layer>(`/simulation-areas/${areaId}/layers?scope=${scope}`, json("POST", { name })),
  patchLayer: (id: string, body: { name?: string; position?: number; style?: LayerStyle }) => request<Layer>(`/layers/${id}`, json("PATCH", body)),
  /** Deletes a layer; its objects move to ``moveTo`` (server default: the first other layer). */
  deleteLayer: (id: string, moveTo?: string) =>
    request<void>(`/layers/${id}${moveTo ? `?move_to=${encodeURIComponent(moveTo)}` : ""}`, { method: "DELETE" }),
  getHelp: () => request<HelpContent>("/help"),
  adminPutHelp: (body: { title: string; text: string; contact: string }) => request<HelpContent>("/admin/help", json("PUT", body)),
  adminUploadHelpFile: (kind: HelpFileKind, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<HelpContent>(`/admin/help/files/${kind}`, { method: "POST", body: fd });
  },
  adminDeleteHelpFile: (kind: HelpFileKind) => request<HelpContent>(`/admin/help/files/${kind}`, { method: "DELETE" }),
  helpFileUrl: (kind: HelpFileKind) => `${API_BASE}/help/files/${kind}`,
  introVideoUrl: (exerciseId: string) => `${API_BASE}/exercises/${exerciseId}/intro-video`,
  uploadIntroVideo: (exerciseId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<IntroVideoInfo>(`/admin/exercises/${exerciseId}/intro-video`, { method: "POST", body: fd });
  },
  deleteIntroVideo: (exerciseId: string) => request<void>(`/admin/exercises/${exerciseId}/intro-video`, { method: "DELETE" }),
  listExercises: (areaId: string) => request<Exercise[]>(`/exercises?simulation_area_id=${encodeURIComponent(areaId)}`),
  getExercise: (id: string, includeGrading = false) =>
    request<Exercise & { version: ExerciseVersion }>(`/exercises/${id}${includeGrading ? "?include_grading=true" : ""}`),
  newExerciseVersion: (id: string, body: unknown) =>
    request<Exercise & { version: ExerciseVersion }>(`/exercises/${id}/versions`, json("POST", body)),
  // instructor (admin) mode
  adminStatus: () => request<{ configured: boolean; authenticated: boolean }>("/admin/auth/status"),
  adminSetup: (password: string) => request<{ token: string }>("/admin/auth/setup", json("POST", { password })),
  adminLogin: (password: string) => request<{ token: string }>("/admin/auth/login", json("POST", { password })),
  adminLogout: () => request<{ ok: boolean }>("/admin/auth/logout", { method: "POST" }),
  adminChangePassword: (current: string, next: string) =>
    request<{ ok: boolean; token: string }>("/admin/auth/change", json("POST", { current, new: next })),
  adminPatchExercise: (
    id: string,
    body: { status?: string; results_policy?: string; results_released?: boolean; access_password?: string },
  ) =>
    request<Exercise>(`/admin/exercises/${id}`, json("PATCH", body)),
  adminDeleteAttempt: (attemptId: string) => request<void>(`/admin/attempts/${encodeURIComponent(attemptId)}`, { method: "DELETE" }),
  adminAttempts: (exerciseId: string) => request<AdminAttemptRow[]>(`/admin/attempts?exercise_id=${encodeURIComponent(exerciseId)}`),
  adminReferenceRows: (body: RowsRequest) => request<GeometryRow[]>("/admin/references/rows", json("POST", body)),
  adminImportFeatures: (areaId: string, body: RowsRequest) =>
    request<Feature[]>(`/admin/areas/${areaId}/features/import`, json("POST", body)),
  adminGradingPreview: (body: { type: string; config: unknown; grading: unknown; points: number; answer_wkt: string }) =>
    request<GradeResult>("/admin/grading/preview", json("POST", body)),
  adminTrial: (exerciseId: string, body: { question_key: string; grading: unknown; points?: number }) =>
    request<{ question_key: string; rows: TrialRow[] }>(`/admin/exercises/${exerciseId}/trial`, json("POST", body)),
  createExercise: (body: unknown) => request<Exercise & { version: ExerciseVersion }>("/exercises", json("POST", body)),
  listAttempts: (exerciseId: string) => request<AttemptSummary[]>(`/attempts?exercise_id=${encodeURIComponent(exerciseId)}`),
  /** Starts an exam, or resumes the open attempt of the same personal number (``resumed``). */
  startAttempt: (exercise_id: string, participant_name: string, participant_number = "", password?: string) =>
    request<Attempt>("/attempts", json("POST", { exercise_id, participant_name, participant_number, password: password || null })),
  getAttempt: (id: string) => request<Attempt>(`/attempts/${id}`),
  putAnswer: (attemptId: string, questionId: string, value: AnswerValue, status: AnswerStatus, expected_revision?: number) =>
    request<Answer>(`/attempts/${attemptId}/answers/${questionId}`, json("PUT", { value, status, expected_revision })),
  submitAttempt: (id: string, allow_unconfirmed: boolean) =>
    request<Results>(`/attempts/${id}/submit`, json("POST", { allow_unconfirmed })),
  getResults: (id: string) => request<Results>(`/attempts/${id}/results`),
  reviewResult: (id: string, questionId: string, score: number, comment: string, reviewer: string) =>
    request<Results>(`/attempts/${id}/results/${questionId}/review`, json("POST", { score, comment, reviewer })),
  verifyResults: (id: string) => request<VerifyResult>(`/attempts/${id}/results/verify`, { method: "POST" }),
  demoSetup: () => request<CommitResult>("/demo/setup", { method: "POST" }),
  transform: (source_crs: string, target_crs: string, coordinates: [number, number][]) =>
    request<{ coordinates: [number, number][] }>("/geo/transform", json("POST", { source_crs, target_crs, coordinates })),
  elevation: (point: LonLat, simulation_area_id?: string) =>
    request<Measurement>("/measure/elevation", json("POST", { point, simulation_area_id })),
  distance: (points: LonLat[], mode: "horizontal" | "straight_3d" | "surface", simulation_area_id?: string) =>
    request<Measurement>("/measure/distance", json("POST", { points, mode, simulation_area_id })),
  profile: (points: LonLat[], simulation_area_id?: string) =>
    request<Measurement>("/measure/profile", json("POST", { points, mode: "surface", simulation_area_id })),
  slope: (a: LonLat, b: LonLat, simulation_area_id?: string) =>
    request<Measurement>("/measure/slope", json("POST", { a, b, simulation_area_id })),
};

/** Tile URLs carry the dataset version so a re-registered dataset never shows stale cached tiles. */
export const tileUrls = {
  terrain: (datasetId: string, version: string, z: number, x: number, y: number, size: number) =>
    `${API_BASE}/datasets/${encodeURIComponent(datasetId)}/terrain/${z}/${x}/${y}?size=${size}&v=${encodeURIComponent(version)}`,
  /** blurred surround around the imagery (display only) */
  surround: (datasetId: string, version: string) =>
    `${API_BASE}/datasets/${encodeURIComponent(datasetId)}/surround.jpg?v=${encodeURIComponent(version)}`,
  imageryTemplate: (datasetId: string, version: string) =>
    `${API_BASE}/datasets/${encodeURIComponent(datasetId)}/imagery/{z}/{x}/{y}.png?v=${encodeURIComponent(version)}`,
};

// --- instructor-mode payloads --------------------------------------------------------------

export interface AdminAttemptRow {
  id: string;
  exercise_id: string;
  version: number;
  participant_name: string;
  participant_number: string;
  status: "IN_PROGRESS" | "SUBMITTED";
  started_at: string;
  submitted_at: string | null;
  score: number | null;
  max_score: number | null;
  grading_status: string | null;
}

export interface RowsRequest {
  token: string;
  sheet?: string | null;
  name_column?: string;
  geometry_column?: string;
  header_rows?: number | null;
  source_crs: string;
  crs_confirmed: boolean;
}

export interface GeometryRow {
  row_number: number;
  name: string;
  original_wkt: string;
  geometry_type: string | null;
  wkt: string | null;
  geojson: import("./types").GeoJsonGeometry | null;
  validity: "VALID" | "INVALID";
  issues: { code: string; severity: string; message: string }[];
}

export interface GradeResult {
  status: string;
  score: number;
  max_score: number;
  method: string;
  details: Record<string, unknown>;
  message: string;
}

export interface TrialRow {
  attempt_id: string;
  participant_name: string;
  participant_number: string;
  trial: GradeResult;
  stored_score: number | null;
  answer_wkt: string | null;
}
